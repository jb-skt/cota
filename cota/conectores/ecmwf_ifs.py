"""Conector ECMWF IFS 0,25° (Open Data).

El ECMWF publica cada pasada como un GRIB2 global por paso, acompañado de un
fichero `.index` con el desplazamiento y la longitud en bytes de cada campo.
Eso permite pedir **sólo los campos necesarios** con peticiones de rango HTTP
en vez de bajar el fichero entero, que es el requisito de «descargar
únicamente los productos necesarios».

Aun así, cada campo es global: ~650 KB por variable y paso. No hay recorte por
área, a diferencia del filtro de NOMADS. Es el coste de descarga dominante del
sistema y está medido en el informe.

Trae también lo que hace falta para el descenso por altitud, con dos
diferencias respecto al GFS que no se pueden suponer y están comprobadas en el
.index de la pasada 2026-10-14 00Z:

  · La orografía es `z` en `levtype sfc`, y **sólo existe en el paso 0h**: es
    campo constante de la pasada. Hay que leerla de ahí y reutilizarla para
    todos los pasos.
  · `z` es GEOPOTENCIAL en m² s⁻², no altura en metros. Usarlo tal cual daría
    un terreno a 18.000 m. Se divide por g.
  · Los niveles de presión del IFS abierto son 1000, **925**, 850, 700, 600,
    500… **No hay 900 hPa**, que es el que publica el GFS. Se usa 925 y se
    declara como 925: interpolar un 900 inexistente sería inventar un dato.

Licencia: CC-BY-4.0 + ECMWF Terms of Use. Atribución obligatoria.
"""
from __future__ import annotations

import os
import urllib.error
from concurrent.futures import ThreadPoolExecutor
import tempfile
import json
from datetime import datetime, timedelta
from typing import Sequence

import eccodes

from ..contrato import (Ejecucion, Prevision, ahora_utc,
                        kelvin_a_celsius, fraccion_a_porcentaje,
                        componentes_a_viento)
from ..http import NO_PUBLICADO, ProveedorNoDisponible
from .base import Conector, celda_mas_cercana, intensidad_horaria

# Dónde se descarga, por orden. El ECMWF replica sus datos abiertos en
# Google Cloud, AWS y Azure (lo dice su página de open data) con los mismos
# ficheros. Medido el 2026-10-15 con un paso del IFS (13 rangos, 8,7 MB):
#   Google Cloud, 8 a la vez   1,5 s, sin errores
#   Google Cloud, en serie     9,5 s
#   data.ecmwf.int, en serie   5,7 s, y 429 en la hora punta (14 y 15-10)
#   AWS (ecmwf-forecasts)      503 «Slow Down» incluso en serie
# Primero Google; el portal de respaldo; AWS el último. Mismo .index byte a
# byte en los tres, así que un campo que falla en uno se pide al siguiente.
BASES = ("https://storage.googleapis.com/ecmwf-open-data",
         "https://data.ecmwf.int/forecasts",
         "https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com")
BASE = BASES[1]

# Campos de un paso que se piden a la vez. Cada campo es una petición de
# rango (~700 KB); en serie, la red se pasa el tiempo esperando: 17 s por
# paso en Actions el 2026-10-15. Sólo se paraleliza la DESCARGA: el GRIB se
# decodifica en el hilo principal, como siempre.
HILOS = 8

# Gravedad normal, la constante que usa el ECMWF para pasar de geopotencial a
# altura geopotencial. Es la definición, no una aproximación.
G = 9.80665

# (param, levtype, levelist) del índice -> variable del contrato.
# `None` = se necesita pero no se publica tal cual (las componentes del viento
# se combinan en velocidad y dirección).
SUPERFICIE = {
    ("2t", "sfc", None): "temperatura_2m",
    ("2d", "sfc", None): "punto_rocio_2m",
    ("10u", "sfc", None): None,
    ("10v", "sfc", None): None,
    ("tcc", "sfc", None): "nubosidad_total",
    # Racha máxima desde el paso anterior, en m/s. Faltaba: el IFS sí la
    # publica y la comparativa la daba por ausente.
    ("10fg", "sfc", None): "viento_racha_10m",
    ("tp", "sfc", None): "precipitacion_acumulada",
}

# Perfil vertical. 925 y no 900: es lo que publica el IFS (ver cabecera).
PERFIL = {
    ("t", "pl", "925"): "temperatura_925hPa",
    ("t", "pl", "850"): "temperatura_850hPa",
    ("t", "pl", "700"): "temperatura_700hPa",
    ("r", "pl", "925"): "humedad_925hPa",
    ("r", "pl", "850"): "humedad_850hPa",
    ("r", "pl", "700"): "humedad_700hPa",
    ("gh", "pl", "925"): "altura_925hPa",
    ("gh", "pl", "850"): "altura_850hPa",
    ("gh", "pl", "700"): "altura_700hPa",
}

# Orografía: campo constante, sólo en el paso 0h de cada pasada.
OROGRAFIA = ("z", "sfc", None)

PARAMS = {**SUPERFICIE, **PERFIL}

CONVERSION = {
    "temperatura_2m": kelvin_a_celsius,
    "punto_rocio_2m": kelvin_a_celsius,
    "nubosidad_total": fraccion_a_porcentaje,
    # tp viene en metros de agua equivalente: a milímetros
    "precipitacion_acumulada": lambda m: m * 1000.0,
    "temperatura_925hPa": kelvin_a_celsius,
    "temperatura_850hPa": kelvin_a_celsius,
    "temperatura_700hPa": kelvin_a_celsius,
}

# Las alturas NO están en esta tabla a propósito: se convierten leyendo las
# unidades que declara el propio GRIB (ver `_altura_en_metros`). `gh` suele
# venir en metros geopotenciales y `z` en m² s⁻², pero eso es una costumbre,
# no una garantía, y equivocarse da un terreno a 18.000 m.
ALTURAS = {"altura_925hPa", "altura_850hPa", "altura_700hPa", "altitud_modelo_m"}


def _unidades(h) -> str:
    """Unidades declaradas por el mensaje GRIB, o cadena vacía.

    No todas las claves existen en todos los mensajes, y eccodes lanza si se
    pide una que no está. Faltar unidades no es motivo para tirar el campo.
    """
    for clave in ("units", "parameterUnits"):
        try:
            return str(eccodes.codes_get(h, clave))
        except Exception:
            continue
    return ""


def _altura_en_metros(valor: float, unidades: str | None) -> float:
    """De lo que declare el GRIB a metros.

    Se decide por las UNIDADES del mensaje, no por el nombre del campo. Es la
    diferencia entre leer el dato y suponerlo: `z` en m² s⁻² interpretado como
    metros sitúa el terreno de Baqueira a 18.000 m y el descenso devolvería
    temperaturas de estratosfera sin que nada chillara.
    """
    u = (unidades or "").replace(" ", "").replace("*", "").lower()
    if "m2s-2" in u or "m2/s2" in u or u == "m2s2":
        return valor / G
    return valor


class ConectorIFS(Conector):
    provider_id = "ecmwf"
    model_id = "ifs_oper_0p25"
    resolucion_grados = 0.25
    # Sólo 00 y 12Z: las de 06 y 18Z acaban en 144 h y la previsión llega a
    # 14 días. Decidido por Javier el 2026-10-15: mejor un IFS hasta 6 h más
    # viejo en dos de las cuatro actualizaciones que mezclar dos pasadas o
    # que el horizonte salte entre 6 y 14 días a lo largo del día.
    pasadas_utc = (0, 12)
    retardo_publicacion_h = 7.5      # el IFS tarda más en publicarse que el GFS

    def __init__(self, *args, base: str | None = None, **kw):
        super().__init__(*args, **kw)
        self.base = base or BASES[0]
        # orografía por pasada: campo constante, se pide una vez
        self._orog: dict[datetime, dict | None] = {}

    # ---------------------------------------------------------------- rutas
    def _dir(self, run_time: datetime) -> str:
        return f"{self.base}/{run_time:%Y%m%d}/{run_time:%H}z/ifs/0p25/oper"

    def _nombre(self, run_time: datetime, paso: int, ext: str) -> str:
        return f"{run_time:%Y%m%d%H}0000-{paso}h-oper-fc.{ext}"

    def url_grib(self, run_time: datetime, paso: int) -> str:
        return f"{self._dir(run_time)}/{self._nombre(run_time, paso, 'grib2')}"

    def url_index(self, run_time: datetime, paso: int) -> str:
        return f"{self._dir(run_time)}/{self._nombre(run_time, paso, 'index')}"

    # ------------------------------------------------------------ metadatos
    def detecta_ejecucion(self, run_time: datetime) -> Ejecucion | None:
        """Primer sitio de `BASES` que tiene la pasada. Si uno no contesta se
        prueba el siguiente; sólo si ninguno contesta es un fallo."""
        no_contesta: ProveedorNoDisponible | None = None
        for base in BASES:
            self.base = base
            try:
                if not self.cliente.existe(self.url_index(run_time, 0)):
                    continue
            except ProveedorNoDisponible as e:
                no_contesta = e
                continue
            return Ejecucion(
                provider_id=self.provider_id, model_id=self.model_id,
                run_time_utc=run_time, descubierta_en_utc=ahora_utc(),
                resolucion_grados=self.resolucion_grados, estado="detectada",
                nota=f"detectada por presencia del fichero .index del paso 0 en {base}")
        self.base = BASES[0]
        if no_contesta is not None:
            raise no_contesta
        return None

    # -------------------------------------------------------------- índice
    def _lee_index(self, run_time: datetime, paso: int,
                   claves) -> dict[tuple, tuple[int, int]]:
        """(param, levtype, levelist) -> (offset, length).

        La clave es la terna completa, no sólo el nombre: en cuanto se piden
        niveles de presión hay tres campos `t` distintos y uno `t` de
        superficie. Indexar por nombre los pisaría entre sí y el perfil
        saldría con el mismo valor en los tres niveles, que es exactamente la
        clase de fallo que no chilla.
        """
        texto = self.cliente.texto(self.url_index(run_time, paso))
        mapa: dict[tuple, tuple[int, int]] = {}
        for linea in texto.splitlines():
            linea = linea.strip()
            if not linea:
                continue
            try:
                e = json.loads(linea)
            except json.JSONDecodeError:
                continue
            clave = (e.get("param"), e.get("levtype"), e.get("levelist"))
            if clave in claves and clave not in mapa:
                mapa[clave] = (int(e["_offset"]), int(e["_length"]))
        return mapa

    def _bytes_campo(self, run_time: datetime, paso: int,
                     offset: int, length: int) -> bytes | None:
        """Los bytes de un campo; None si el servidor dice que no está.

        Si la fuente elegida no contesta (reintentos agotados), se pide el
        mismo rango a las demás réplicas. Sólo si ninguna contesta, falla."""
        fuentes = [self.base] + [b for b in BASES if b != self.base]
        for k, base in enumerate(fuentes):
            url = self.url_grib(run_time, paso).replace(self.base, base, 1)
            try:
                return self.cliente.get(url, rango=(offset, offset + length - 1))
            except urllib.error.HTTPError as e:
                if e.code in NO_PUBLICADO:
                    return None      # el campo no existe: se omite y ya
                raise
            except ProveedorNoDisponible:
                if k == len(fuentes) - 1:
                    raise

    def _campo(self, run_time: datetime, paso: int,
               offset: int, length: int, bruto: bytes | None = None) -> dict | None:
        """Un rango del GRIB = un campo. Si trae otra cosa, no se usa."""
        if bruto is None:
            bruto = self._bytes_campo(run_time, paso, offset, length)
        if bruto is None:
            return None
        # ProveedorNoDisponible (429, 5xx agotados) NO se captura: una ingesta
        # a la que le faltan campos porque el servidor dejó de contestar tiene
        # que acabar como FALLIDA, no como completa con huecos. Tragárselo era
        # el mismo silencio que tenía `Cliente.existe()` con el 429.
        mensajes = self._decodifica(bruto)
        if len(mensajes) != 1:
            # El índice dice que ahí hay un campo. Si no lo hay, el índice y
            # el GRIB no concuerdan y no se adivina cuál de los dos manda.
            return None
        return mensajes[0]

    def _orografia(self, run_time: datetime) -> dict | None:
        """Orografía de la pasada. Vive SÓLO en el paso 0h: es campo
        constante, no se repite en los demás pasos (comprobado en el .index).

        Se memoriza por pasada: pedirla en cada paso serían 0,9 MB de más por
        paso para un campo que no cambia.
        """
        if run_time in self._orog:
            return self._orog[run_time]
        campo = None
        try:
            indice = self._lee_index(run_time, 0, {OROGRAFIA})
            if OROGRAFIA in indice:
                off, length = indice[OROGRAFIA]
                campo = self._campo(run_time, 0, off, length)
        except Exception:
            campo = None
        self._orog[run_time] = campo
        return campo

    # ------------------------------------------------------------ descarga
    def descarga_y_normaliza(self, ejecucion: Ejecucion,
                             puntos: Sequence[tuple[float, float]],
                             pasos_h: Sequence[int]) -> list[Prevision]:
        if not puntos:
            return []
        run = ejecucion.run_time_utc
        salida: list[Prevision] = []
        # acumulados por punto, para desacumular respetando la ventana
        acumulados: dict[tuple[float, float], list[tuple[int, float | None]]] = {
            p: [] for p in puntos}

        # La orografía es constante de la pasada y vive en el paso 0h. Si no
        # está, se sigue adelante sin ella: el resto de variables son válidas
        # y lo único que no se podrá hacer es el descenso por altitud.
        orografia = self._orografia(run)

        hilos = ThreadPoolExecutor(max_workers=HILOS)
        try:
            for paso in pasos_h:
                try:
                    indice = self._lee_index(run, paso, set(PARAMS))
                except Exception:
                    continue                       # paso no publicado: se omite
                if not indice:
                    continue
                url = self.url_grib(run, paso)
                valid = run + timedelta(hours=paso)
                # Los campos del paso se bajan a la vez y se decodifican aquí en
                # orden. `result()` relanza lo que falle (un 429 agotado sigue
                # dejando la ingesta como FALLIDA, igual que en serie).
                pedidos = {clave: hilos.submit(self._bytes_campo, run, paso, off, length)
                           for clave, (off, length) in indice.items()}
                campos: dict[tuple, dict] = {}
                for clave, pedido in pedidos.items():
                    off, length = indice[clave]
                    bruto = pedido.result()
                    campo = None if bruto is None else self._campo(run, paso, off, length, bruto)
                    if campo is not None:
                        campos[clave] = campo
                if orografia is not None:
                    campos[OROGRAFIA] = orografia

                for lat, lon in puntos:
                    datos = self._en_punto(campos, lat, lon)
                    ref = f"{url} [rango por .index]"

                    def emite(variable: str, clave: tuple, valor: float,
                              nota: str = "") -> None:
                        celda = datos[clave][1]
                        salida.append(self._prevision(
                            ejecucion, valid, lat, lon, variable, valor,
                            f"{ref}{nota} celda {celda[0]:.2f},{celda[1]:.2f}"))

                    for clave, variable in PARAMS.items():
                        if variable is None or clave not in datos:
                            continue
                        v, _, unidades = datos[clave]
                        if variable in ALTURAS:
                            emite(variable, clave, _altura_en_metros(v, unidades))
                            continue
                        conv = CONVERSION.get(variable, float)
                        if variable == "precipitacion_acumulada":
                            acumulados[(lat, lon)].append((paso, conv(v)))
                            continue                     # se emite al desacumular
                        emite(variable, clave, conv(v))

                    # Orografía: misma para todos los pasos, con la nota de que
                    # procede del paso 0 y no de este, para no dar a entender que
                    # se descargó otra vez.
                    if OROGRAFIA in datos:
                        v, celda, unidades = datos[OROGRAFIA]
                        salida.append(self._prevision(
                            ejecucion, valid, lat, lon, "altitud_modelo_m",
                            _altura_en_metros(v, unidades),
                            f"{self.url_grib(run, 0)} [z del paso 0h, campo "
                            f"constante de la pasada; {unidades or 'sin unidades'}] "
                            f"celda {celda[0]:.2f},{celda[1]:.2f}"))

                    cu, cv = ("10u", "sfc", None), ("10v", "sfc", None)
                    if cu in datos and cv in datos:
                        vel, dirn = componentes_a_viento(datos[cu][0], datos[cv][0])
                        salida.append(self._prevision(ejecucion, valid, lat, lon,
                                                      "viento_velocidad_10m", vel, ref))
                        salida.append(self._prevision(ejecucion, valid, lat, lon,
                                                      "viento_direccion_10m", dirn, ref))
        finally:
            hilos.shutdown(cancel_futures=True)

        # ---- precipitación: acumulada desde el inicio de la pasada.
        # Se convierte a intensidad por intervalo con la regla dura de no
        # restar cuando el acumulado no es comparable.
        for (lat, lon), serie in acumulados.items():
            if not serie:
                continue
            for paso, acumulado in sorted(serie):
                salida.append(self._prevision(
                    ejecucion, run + timedelta(hours=paso), lat, lon,
                    "precipitacion_acumulada", acumulado,
                    f"{self.url_grib(run, paso)} [tp acumulada desde el run]"))
            for paso, inc in intensidad_horaria(serie):
                if inc is None:
                    continue
                salida.append(self._prevision(
                    ejecucion, run + timedelta(hours=paso), lat, lon,
                    "precipitacion_intensidad", inc,
                    f"{self.url_grib(run, paso)} [incremento entre pasos]"))
        return salida

    # --------------------------------------------------------- decodificado
    @staticmethod
    def _decodifica(datos: bytes) -> list[dict]:
        """Mensajes GRIB del buffer, en orden y SIN indexar por nombre.

        Antes devolvía un diccionario por `shortName`, y con niveles de presión
        eso perdía campos en silencio. Ahora decide el llamante, que sabe por
        el .index qué pidió en cada rango.
        """
        campos: list[dict] = []
        # eccodes necesita un descriptor de fichero real: no acepta un buffer
        # en memoria. Se vuelca a un temporal y se borra al salir.
        fd, ruta = tempfile.mkstemp(suffix=".grib2")
        try:
            with os.fdopen(fd, "wb") as w:
                w.write(datos)
            with open(ruta, "rb") as f:
                while True:
                    h = eccodes.codes_grib_new_from_file(f)
                    if h is None:
                        break
                    try:
                        campos.append({
                            "nombre": eccodes.codes_get(h, "shortName"),
                            # Las unidades se LEEN: son lo que decide si una
                            # altura hay que dividir por g o no.
                            "unidades": _unidades(h),
                            "valores": eccodes.codes_get_values(h),
                            "ni": eccodes.codes_get(h, "Ni"),
                            "nj": eccodes.codes_get(h, "Nj"),
                            "lat0": eccodes.codes_get(h, "latitudeOfFirstGridPointInDegrees"),
                            "lon0": eccodes.codes_get(h, "longitudeOfFirstGridPointInDegrees"),
                            "dlat": eccodes.codes_get(h, "jDirectionIncrementInDegrees"),
                            "dlon": eccodes.codes_get(h, "iDirectionIncrementInDegrees"),
                            # Sentido de barrido en latitud: se LEE del GRIB.
                            # Suponer que siempre empieza por el norte metía
                            # los puntos dos celdas al sur en los recortes.
                            "lat_desc": eccodes.codes_get(
                                h, "latitudeOfFirstGridPointInDegrees") >
                                        eccodes.codes_get(
                                h, "latitudeOfLastGridPointInDegrees"),
                        })
                    finally:
                        eccodes.codes_release(h)
        finally:
            os.unlink(ruta)
        return campos

    @staticmethod
    def _en_punto(campos: dict[tuple, dict], lat: float,
                  lon: float) -> dict[tuple, tuple[float, tuple[float, float], str]]:
        """Valor de cada campo en la celda más próxima: (valor, celda, unidades).

        El IFS abierto publica la rejilla global empezando en 90 N y 0 E, así
        que la longitud se pasa a 0–360 antes de indexar.
        """
        salida: dict[tuple, tuple[float, tuple[float, float], str]] = {}
        lon360 = lon % 360.0
        for clave, c in campos.items():
            idx, clat, clon = celda_mas_cercana(
                lat, lon360, c["lat0"], c["lon0"], c["dlat"], c["dlon"],
                c["ni"], c["nj"], lat_descendente=c.get("lat_desc", True))
            if idx < len(c["valores"]):
                salida[clave] = (float(c["valores"][idx]), (clat, clon),
                                 c.get("unidades", ""))
        return salida
