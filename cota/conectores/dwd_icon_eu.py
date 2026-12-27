"""Conector DWD ICON-EU (~6,5 km, malla nativa).

Por qué este modelo y por qué ahora: la comparación con Open-Meteo
(`comparativa_pipelines.py`) midió que **mezclar modelos vale 0,89 °C de MAE
y mejorar el descenso 0,53**. El conjunto vale más que el método. ICON-EU es
el siguiente modelo disponible con licencia de producción —CC-BY-4.0, ver
`registro.py`— y es **cuatro veces más fino** que GFS o IFS: su celda mide
7 km en vez de 28, con lo que la orografía del modelo ya se parece bastante
más a la montaña real y el descenso tiene menos trabajo que hacer.

Diferencias con los otros dos conectores, comprobadas en el servidor:

  · **Un fichero por campo, paso y nivel**, de ~1 MB. No hay `.index` con
    rangos de bytes como el ECMWF ni recorte por área como NOMADS: se baja el
    campo europeo entero.
  · **Malla nativa de triángulos** desde el 30 de noviembre de 2026. Hasta
    entonces el DWD publicaba también una rejilla regular de 0,0625°, que es la
    que leía COTA; la retiró junto con las rutas antiguas y la visibilidad
    (aviso: https://www.dwd.de/DE/leistungen/opendata/neuigkeiten/opendata_september2026_1.html).
    Los valores vienen en una lista de 768.608 celdas sin coordenadas: la
    posición de cada una está en los campos CLAT y CLON de la misma pasada.
    Cada campo lleva el identificador de su malla y se comprueba que sea el de
    CLAT y CLON: con otra numeración se leería el tiempo de otro sitio.
  · **`HSURF`, `CLAT` y `CLON` son invariantes** y sólo están en el paso 0.
  · **Ocho pasadas al día** (00/03/06/09/12/15/18/21 UTC) en vez de cuatro.

Y un límite que condiciona cómo se puede validar: el servidor conserva sólo
el último día. **No hay histórico**: hay que acumular.

Licencia: CC-BY-4.0 según el aviso legal del DWD, más la obligación legal de
nombrar la fuente del DWD-Gesetz §7. Ver `registro.py`.
"""
from __future__ import annotations

import os
import tempfile
import urllib.error
from datetime import datetime, timedelta
from typing import Sequence

import eccodes
import numpy as np

from ..contrato import (Ejecucion, Prevision, ahora_utc,
                        kelvin_a_celsius, componentes_a_viento)
from ..http import NO_PUBLICADO
from .base import Conector, distancia_km, intensidad_horaria

BASE = "https://opendata.dwd.de/weather/nwp/v1/m/icon-eu/p"

# Último paso de las pasadas largas: si está, la pasada está entera.
ULTIMO_PASO = 120
# Una celda mide ~6,5 km: si la más cercana está más lejos que esto, el punto
# cae fuera del dominio y no hay dato.
DISTANCIA_MAX_KM = 10.0

# Gravedad normal: `fi` es geopotencial en m² s⁻², no altura en metros.
# Confundirlos sitúa el nivel de 850 hPa a 14.700 m. Se decide por las
# unidades que declara el GRIB, como en el conector del IFS.
G = 9.80665

# Niveles de presión del perfil. ICON-EU publica también 875, 825, 800 y 775,
# que encajarían mejor con un terreno de 1.400 a 2.600 m, pero se usan
# 900/850/700 a propósito: son los MISMOS que el GFS, y así los gradientes de
# los dos modelos son comparables entre sí, que es el objeto de mezclarlos.
# Añadir los intermedios exigiría ampliar el contrato y se deja para cuando
# haya medición que lo justifique.
NIVELES = (900, 850, 700)

# Variables de un solo nivel: directorio del servidor -> variable del contrato
SUPERFICIE = {
    "t_2m": ("temperatura_2m", kelvin_a_celsius),
    "td_2m": ("punto_rocio_2m", kelvin_a_celsius),
    "relhum_2m": ("humedad_relativa_2m", float),
    # ICON-EU publica la nubosidad en % (unidades leídas del GRIB).
    "clct": ("nubosidad_total", float),
    "clcl": ("nubosidad_baja", float),
    "clcm": ("nubosidad_media", float),
    "clch": ("nubosidad_alta", float),
    "vmax_10m": ("viento_racha_10m", float),
    # HZEROCL: metros sobre el nivel del mar. Donde el modelo no encuentra
    # isocero publica −999 (0 en la rejilla antigua); eso no es un isocero a nivel del mar sobre el
    # Pirineo, es «no definido», y se descarta (la conversión devuelve None).
    "hzerocl": ("nivel_congelacion", lambda v: v if v > 0 else None),
    "pmsl": ("presion_nivel_mar", float),
}
VIENTO = ("u_10m", "v_10m")
OROGRAFIA = "hsurf"
# Precipitación total acumulada DESDE EL INICIO de la pasada (kg m-2 = mm).
# Se desacumula entre pasos con la regla dura de `desacumula`.
PRECIPITACION = "tot_prec"
MALLA = ("clat", "clon")           # centro de cada celda, en grados

# Subconjunto que usa la app: lo que pinta la montaña y la previsión, y nada
# más (fuera presión y humedad, que no se enseñan). Cada campo es europeo y
# pesa ~1 MB sin recorte posible, así que cada campo que se quita
# es un mega menos por paso.
SUPERFICIE_MINIMA = ("t_2m", "td_2m", "clct", "clcl", "clcm", "clch",
                     "vmax_10m", "hzerocl")


def _altura_en_metros(valor: float, unidades: str | None) -> float:
    """De lo que declare el GRIB a metros. Se lee, no se supone."""
    u = (unidades or "").replace(" ", "").replace("*", "").lower()
    if "m2s-2" in u or "m2/s2" in u or u == "m2s2":
        return valor / G
    return valor


class MallaDistinta(RuntimeError):
    """Un campo no está en la malla de CLAT y CLON, o no hay malla."""


class ConectorICONEU(Conector):
    provider_id = "dwd"
    model_id = "icon_eu"
    resolucion_grados = 0.0625
    # El DWD publica ocho pasadas, pero sólo las de 00, 06, 12 y 18 UTC llegan
    # a 120 h; las intermedias se quedan cortas (la de 03Z del 2026-10-15
    # acababa a +48 h). La app enseña 72 h, así que se ingieren las largas:
    # con una corta, el consenso perdía a ICON-EU a mitad de la previsión.
    pasadas_utc = (0, 6, 12, 18)
    # Medido en los listados del servidor: la de 12Z del 2026-12-08 acabó de
    # publicarse a las 15:11 UTC. Se deja margen.
    retardo_publicacion_h = 3.5

    def __init__(self, cliente, superficie: tuple[str, ...] | None = None):
        """`superficie` restringe las variables de un nivel a pedir. Por
        defecto, todas. El perfil, el viento, la orografía y la precipitación
        se piden siempre: sin ellos no hay descenso ni comparativa."""
        super().__init__(cliente)
        self._orog: dict[datetime, dict | None] = {}
        self._mallas: dict[datetime, dict] = {}
        self._superficie = {k: v for k, v in SUPERFICIE.items()
                            if superficie is None or k in superficie}

    # ---------------------------------------------------------------- rutas
    @staticmethod
    def _pasada(run_time: datetime) -> str:
        return f"r/{run_time:%Y-%m-%dT%H}%3A{run_time:%M}/s"

    def _dir(self, run_time: datetime, variable: str) -> str:
        return f"{BASE}/{variable.upper()}/{self._pasada(run_time)}/"

    def _fichero_superficie(self, run_time: datetime, paso: int,
                            variable: str) -> str:
        return f"{self._dir(run_time, variable)}PT{paso:03d}H00M.grib2"

    def _fichero_nivel(self, run_time: datetime, paso: int, variable: str,
                       nivel: int) -> str:
        # lvt1/100 es «superficie isobárica» y lv1 va en pascales.
        return (f"{BASE}/{variable.upper()}/lvt1/100/lv1/{nivel * 100}/"
                f"{self._pasada(run_time)}/PT{paso:03d}H00M.grib2")

    def _fichero_orografia(self, run_time: datetime) -> str:
        return self._fichero_superficie(run_time, 0, OROGRAFIA)

    # ------------------------------------------------------------ metadatos
    def detecta_ejecucion(self, run_time: datetime) -> Ejecucion | None:
        """¿Está publicada entera esta pasada?

        Se mira el último paso, que es el último en subir: con el paso 0 una
        pasada a medias se daba por buena. El servidor guarda las anteriores,
        así que si falta se toma la previa.
        """
        if not self.cliente.existe(self._fichero_superficie(run_time, ULTIMO_PASO, "t_2m")):
            return None
        return Ejecucion(
            provider_id=self.provider_id, model_id=self.model_id,
            run_time_utc=run_time, descubierta_en_utc=ahora_utc(),
            resolucion_grados=self.resolucion_grados, estado="detectada",
            nota=f"detectada por presencia del fichero T_2M del paso {ULTIMO_PASO}")

    # ------------------------------------------------------------- descarga
    def _campo(self, url: str) -> dict | None:
        """Un fichero del DWD = un campo."""
        try:
            crudo = self.cliente.get(url)
        except urllib.error.HTTPError as e:
            if e.code in NO_PUBLICADO:
                return None          # el campo no existe: se omite y ya
            raise
        # ProveedorNoDisponible (429, 5xx agotados) NO se captura: una ingesta
        # a la que le faltan campos porque el servidor dejó de contestar tiene
        # que acabar como FALLIDA, no como completa con huecos. Tragárselo era
        # el mismo silencio que tenía `Cliente.existe()` con el 429.
        # Un GRIB acaba en «7777»: a medias no es un campo y no se adivina.
        if not crudo.startswith(b"GRIB") or not crudo.endswith(b"7777"):
            return None
        mensajes = self._decodifica(crudo)
        return mensajes[0] if len(mensajes) == 1 else None

    def _malla(self, run_time: datetime) -> dict:
        """Posición de cada celda. Sin ella no se sabe qué valor es de dónde,
        así que si falta la ingesta falla: no hay sustituto."""
        if run_time not in self._mallas:
            lat, lon = (self._campo(self._fichero_superficie(run_time, 0, v)) for v in MALLA)
            if lat is None or lon is None or lat["malla"] != lon["malla"] \
                    or len(lat["valores"]) != len(lon["valores"]):
                raise MallaDistinta("ICON-EU: CLAT y CLON no están o no casan")
            self._mallas[run_time] = {"id": lat["malla"], "lat": lat["valores"], "lon": lon["valores"]}
        return self._mallas[run_time]

    @staticmethod
    def _celda(malla: dict, lat: float, lon: float) -> tuple[int, float, float] | None:
        """(índice, lat, lon) de la celda cuyo centro está más cerca del punto."""
        dlon = (malla["lon"] - lon + 180.0) % 360.0 - 180.0
        d2 = (malla["lat"] - lat) ** 2 + (dlon * np.cos(np.radians(lat))) ** 2
        i = int(np.argmin(d2))
        clat, clon = float(malla["lat"][i]), float(malla["lon"][i])
        return (i, clat, clon) if distancia_km(lat, lon, clat, clon) <= DISTANCIA_MAX_KM else None

    @staticmethod
    def _comprueba(campo: dict, malla: dict) -> dict:
        if campo["malla"] != malla["id"] or len(campo["valores"]) != len(malla["lat"]):
            raise MallaDistinta(f"ICON-EU: {campo['nombre']} viene en otra malla que CLAT y CLON")
        return campo

    def _precarga(self, run: datetime, pasos_h: Sequence[int],
                  hilos: int = 8) -> None:
        """Descarga en paralelo todos los ficheros de la pasada a la caché.

        Son ~17 ficheros de ~1 MB por paso y el servidor del DWD los sirve de
        uno en uno: desde un servidor en EE. UU. (GitHub Actions) la descarga
        secuencial tardaba 13 minutos. Aquí sólo se llena la caché; los
        errores se ignoran a propósito, porque la pasada normal vuelve a
        pedir cada fichero y es ella la que decide qué es un fallo.
        """
        from concurrent.futures import ThreadPoolExecutor
        if not self.cliente.cache_dir:
            return
        urls = [self._fichero_superficie(run, 0, v) for v in (OROGRAFIA, *MALLA)]
        for paso in pasos_h:
            for variable in list(self._superficie) + list(VIENTO) + [PRECIPITACION]:
                urls.append(self._fichero_superficie(run, paso, variable))
            for nivel in NIVELES:
                for variable in ("t", "fi", "relhum"):
                    urls.append(self._fichero_nivel(run, paso, variable, nivel))

        def uno(url):
            try:
                self.cliente.get(url)
            except Exception:
                pass

        with ThreadPoolExecutor(max_workers=hilos) as pool:
            list(pool.map(uno, urls))

    def _orografia(self, run_time: datetime) -> dict | None:
        """Campo invariante: una vez por pasada, no por paso."""
        if run_time not in self._orog:
            self._orog[run_time] = self._campo(self._fichero_orografia(run_time))
        return self._orog[run_time]

    def descarga_y_normaliza(self, ejecucion: Ejecucion,
                             puntos: Sequence[tuple[float, float]],
                             pasos_h: Sequence[int]) -> list[Prevision]:
        if not puntos:
            return []
        run = ejecucion.run_time_utc
        salida: list[Prevision] = []
        self._precarga(run, pasos_h)
        malla = self._malla(run)
        orografia = self._orografia(run)
        if orografia is not None:
            self._comprueba(orografia, malla)
        celdas = {p: self._celda(malla, *p) for p in puntos}
        acumulados: dict[tuple[float, float], list] = {}

        for paso in pasos_h:
            valid = run + timedelta(hours=paso)
            campos: dict[str, dict] = {}

            for variable in list(self._superficie) + list(VIENTO) + [PRECIPITACION]:
                c = self._campo(self._fichero_superficie(run, paso, variable))
                if c is not None:
                    campos[variable] = self._comprueba(c, malla)
            for nivel in NIVELES:
                for variable, destino in (("t", f"temperatura_{nivel}hPa"),
                                          ("fi", f"altura_{nivel}hPa"),
                                          ("relhum", f"humedad_{nivel}hPa")):
                    c = self._campo(self._fichero_nivel(run, paso, variable, nivel))
                    if c is not None:
                        campos[destino] = self._comprueba(c, malla)
            if not campos:
                continue                     # paso no publicado: se omite

            for lat, lon in puntos:
                if celdas[(lat, lon)] is None:
                    continue                 # fuera del dominio
                idx, clat, clon = celdas[(lat, lon)]

                def leer(clave: str):
                    c = campos.get(clave)
                    if not c or not np.isfinite(c["valores"][idx]):
                        return None, None, None
                    return (float(c["valores"][idx]), (clat, clon),
                            c.get("unidades", ""))

                def ref(nombre: str, celda) -> str:
                    return (f"{self._dir(run, nombre)} [campo europeo completo] "
                            f"celda {celda[0]:.3f},{celda[1]:.3f}")

                v, _, _ = leer(PRECIPITACION)
                if v is not None:
                    acumulados.setdefault((lat, lon), []).append((paso, v))

                for variable, (destino, conv) in self._superficie.items():
                    v, celda, _ = leer(variable)
                    if v is None or conv(v) is None:
                        continue             # ausente o «no definido» (isocero)
                    salida.append(self._prevision(
                        ejecucion, valid, lat, lon, destino, conv(v),
                        ref(variable, celda)))

                for nivel in NIVELES:
                    for clave, nombre in ((f"temperatura_{nivel}hPa", "t"),
                                          (f"altura_{nivel}hPa", "fi"),
                                          (f"humedad_{nivel}hPa", "relhum")):
                        v, celda, unidades = leer(clave)
                        if v is None:
                            continue
                        valor = (kelvin_a_celsius(v) if nombre == "t"
                                 else v if nombre == "relhum"
                                 else _altura_en_metros(v, unidades))
                        salida.append(self._prevision(
                            ejecucion, valid, lat, lon, clave, valor,
                            ref(nombre, celda)))

                u, celda, _ = leer("u_10m")
                v_, _, _ = leer("v_10m")
                if u is not None and v_ is not None:
                    vel, dirn = componentes_a_viento(u, v_)
                    r = ref("u_10m/v_10m", celda)
                    salida.append(self._prevision(ejecucion, valid, lat, lon,
                                                  "viento_velocidad_10m", vel, r))
                    salida.append(self._prevision(ejecucion, valid, lat, lon,
                                                  "viento_direccion_10m", dirn, r))

                if orografia is not None:
                    salida.append(self._prevision(
                        ejecucion, valid, lat, lon, "altitud_modelo_m",
                        _altura_en_metros(float(orografia["valores"][idx]),
                                          orografia.get("unidades", "")),
                        f"{self._fichero_orografia(run)} [campo invariante "
                        f"de la pasada] celda {clat:.3f},{clon:.3f}"))

        for (lat, lon), serie in acumulados.items():
            for paso, total in sorted(serie):
                salida.append(self._prevision(
                    ejecucion, run + timedelta(hours=paso), lat, lon,
                    "precipitacion_acumulada", total,
                    f"{self._dir(run, PRECIPITACION)} [total desde la pasada]"))
            for paso, inc in intensidad_horaria(serie):
                if inc is None:
                    continue
                salida.append(self._prevision(
                    ejecucion, run + timedelta(hours=paso), lat, lon,
                    "precipitacion_intensidad", inc,
                    f"{self._dir(run, PRECIPITACION)} [incremento entre pasos]"))
        return salida

    # --------------------------------------------------------- decodificado
    @staticmethod
    def _decodifica(datos: bytes) -> list[dict]:
        """Mensajes GRIB del buffer, con sus unidades y el identificador de malla."""
        campos: list[dict] = []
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
                        unidades = ""
                        for clave in ("units", "parameterUnits"):
                            try:
                                unidades = str(eccodes.codes_get(h, clave))
                                break
                            except Exception:
                                continue
                        campos.append({
                            "nombre": eccodes.codes_get(h, "shortName"),
                            "unidades": unidades,
                            "valores": eccodes.codes_get_values(h),
                            "malla": str(eccodes.codes_get(h, "uuidOfHGrid")),
                        })
                    finally:
                        eccodes.codes_release(h)
        finally:
            os.unlink(ruta)
        return campos
