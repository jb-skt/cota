"""Conector DWD ICON-EU 0,0625° (~7 km).

Por qué este modelo y por qué ahora: la comparación con Open-Meteo
(`comparativa_pipelines.py`) midió que **mezclar modelos vale 0,89 °C de MAE
y mejorar el descenso 0,53**. El conjunto vale más que el método. ICON-EU es
el siguiente modelo disponible con licencia de producción —CC-BY-4.0, ver
`registro.py`— y es **cuatro veces más fino** que GFS o IFS: su celda mide
7 km en vez de 28, con lo que la orografía del modelo ya se parece bastante
más a la montaña real y el descenso tiene menos trabajo que hacer.

Tres diferencias con los otros dos conectores, todas comprobadas en el
servidor y ninguna supuesta:

  · **Un fichero por campo, paso y nivel**, comprimido con bz2. No hay
    `.index` con rangos de bytes como el ECMWF ni recorte por área como
    NOMADS: se baja el campo europeo entero, ~1 MB comprimido. Es el precio
    de los 7 km.
  · **`hsurf` es campo invariante** y se publica una sola vez por pasada, en
    su propio directorio. Se lee de ahí y se memoriza.
  · **Ocho pasadas al día** (00/03/06/09/12/15/18/21 UTC) en vez de cuatro.
    Más oportunidades de refrescar.

Y un límite que condiciona cómo se puede validar: el servidor conserva sólo
la ÚLTIMA pasada de cada hora. **No hay histórico.** Con el GFS se pudieron
validar nueve días hacia atrás; aquí hay que acumular desde hoy.

Licencia: CC-BY-4.0 según el aviso legal del DWD, más la obligación legal de
nombrar la fuente del DWD-Gesetz §7. Ver `registro.py`.
"""
from __future__ import annotations

import bz2
import os
import re
import tempfile
import urllib.error
from datetime import datetime, timedelta
from typing import Sequence

import eccodes

from ..contrato import (Ejecucion, Prevision, ahora_utc,
                        kelvin_a_celsius, componentes_a_viento)
from ..http import NO_PUBLICADO
from .base import Conector, celda_mas_cercana, intensidad_horaria

BASE = "https://opendata.dwd.de/weather/nwp/icon-eu/grib"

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
    "vis": ("visibilidad", float),
    # HZEROCL: metros sobre el nivel del mar. Donde el modelo no encuentra
    # isocero publica 0; eso no es un isocero a nivel del mar sobre el
    # Pirineo, es «no definido», y se descarta (la conversión devuelve None).
    "hzerocl": ("nivel_congelacion", lambda v: v if v > 0 else None),
    "pmsl": ("presion_nivel_mar", float),
}
VIENTO = ("u_10m", "v_10m")
OROGRAFIA = "hsurf"
# Precipitación total acumulada DESDE EL INICIO de la pasada (kg m-2 = mm).
# Se desacumula entre pasos con la regla dura de `desacumula`.
PRECIPITACION = "tot_prec"

# Subconjunto que usa la app: lo que pinta la montaña y la previsión, y nada
# más (fuera presión y humedad, que no se enseñan). Cada campo es europeo y
# pesa ~1 MB comprimido sin recorte posible, así que cada campo que se quita
# es un mega menos por paso.
SUPERFICIE_MINIMA = ("t_2m", "td_2m", "clct", "clcl", "clcm", "clch",
                     "vmax_10m", "vis", "hzerocl")


def _altura_en_metros(valor: float, unidades: str | None) -> float:
    """De lo que declare el GRIB a metros. Se lee, no se supone."""
    u = (unidades or "").replace(" ", "").replace("*", "").lower()
    if "m2s-2" in u or "m2/s2" in u or u == "m2s2":
        return valor / G
    return valor


class ConectorICONEU(Conector):
    provider_id = "dwd"
    model_id = "icon_eu"
    resolucion_grados = 0.0625
    # El DWD publica ocho pasadas, pero sólo las de 00, 06, 12 y 18 UTC llegan
    # a 120 h; las intermedias se quedan cortas (la de 03Z del 2026-10-15
    # acababa a +48 h). La app enseña 72 h, así que se ingieren las largas:
    # con una corta, el consenso perdía a ICON-EU a mitad de la previsión.
    pasadas_utc = (0, 6, 12, 18)
    # Medido en los listados del servidor: la pasada 00Z aparece completa
    # hacia las 02:45 UTC. Se deja margen.
    retardo_publicacion_h = 3.5

    def __init__(self, cliente, superficie: tuple[str, ...] | None = None):
        """`superficie` restringe las variables de un nivel a pedir. Por
        defecto, todas. El perfil, el viento, la orografía y la precipitación
        se piden siempre: sin ellos no hay descenso ni comparativa."""
        super().__init__(cliente)
        self._orog: dict[datetime, dict | None] = {}
        self._superficie = {k: v for k, v in SUPERFICIE.items()
                            if superficie is None or k in superficie}

    # ---------------------------------------------------------------- rutas
    def _dir(self, run_time: datetime, variable: str) -> str:
        return f"{BASE}/{run_time:%H}/{variable}/"

    def _fichero_superficie(self, run_time: datetime, paso: int,
                            variable: str) -> str:
        return (f"{self._dir(run_time, variable)}"
                f"icon-eu_europe_regular-lat-lon_single-level_"
                f"{run_time:%Y%m%d%H}_{paso:03d}_{variable.upper()}.grib2.bz2")

    def _fichero_nivel(self, run_time: datetime, paso: int, variable: str,
                       nivel: int) -> str:
        return (f"{self._dir(run_time, variable)}"
                f"icon-eu_europe_regular-lat-lon_pressure-level_"
                f"{run_time:%Y%m%d%H}_{paso:03d}_{nivel}_{variable.upper()}"
                f".grib2.bz2")

    def _fichero_orografia(self, run_time: datetime) -> str:
        return (f"{self._dir(run_time, OROGRAFIA)}"
                f"icon-eu_europe_regular-lat-lon_time-invariant_"
                f"{run_time:%Y%m%d%H}_{OROGRAFIA.upper()}.grib2.bz2")

    # ------------------------------------------------------------ metadatos
    def detecta_ejecucion(self, run_time: datetime) -> Ejecucion | None:
        """¿Está publicada esta pasada?

        El directorio de cada hora se SOBRESCRIBE con la pasada más reciente
        de esa hora, así que no basta con que exista: hay que comprobar que el
        fichero lleva la fecha pedida. Sin esto se tomaría la pasada de ayer
        por la de hoy sin que nada avisara.
        """
        if not self.cliente.existe(self._fichero_superficie(run_time, 0, "t_2m")):
            return None
        return Ejecucion(
            provider_id=self.provider_id, model_id=self.model_id,
            run_time_utc=run_time, descubierta_en_utc=ahora_utc(),
            resolucion_grados=self.resolucion_grados, estado="detectada",
            nota="detectada por presencia del fichero t_2m del paso 0")

    # ------------------------------------------------------------- descarga
    def _campo(self, url: str) -> dict | None:
        """Un fichero del DWD = un campo. Se descomprime y se decodifica."""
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
        try:
            datos = bz2.decompress(crudo)
        except (OSError, ValueError, EOFError):
            # Un bz2 truncado no es un campo: no se adivina su contenido.
            return None
        mensajes = self._decodifica(datos)
        return mensajes[0] if len(mensajes) == 1 else None

    def _precarga(self, run: datetime, pasos_h: Sequence[int],
                  hilos: int = 8) -> None:
        """Descarga en paralelo todos los ficheros de la pasada a la caché.

        Son ~18 ficheros de ~1 MB por paso y el servidor del DWD los sirve de
        uno en uno: desde un servidor en EE. UU. (GitHub Actions) la descarga
        secuencial tardaba 13 minutos. Aquí sólo se llena la caché; los
        errores se ignoran a propósito, porque la pasada normal vuelve a
        pedir cada fichero y es ella la que decide qué es un fallo.
        """
        from concurrent.futures import ThreadPoolExecutor
        if not self.cliente.cache_dir:
            return
        urls = [self._fichero_orografia(run)]
        for paso in pasos_h:
            for variable in list(self._superficie) + list(VIENTO) + [PRECIPITACION]:
                urls.append(self._fichero_superficie(run, paso, variable))
            for nivel in NIVELES:
                for variable in ("t", "fi"):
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
        orografia = self._orografia(run)
        acumulados: dict[tuple[float, float], list] = {}

        for paso in pasos_h:
            valid = run + timedelta(hours=paso)
            campos: dict[str, dict] = {}

            for variable in list(self._superficie) + list(VIENTO) + [PRECIPITACION]:
                c = self._campo(self._fichero_superficie(run, paso, variable))
                if c is not None:
                    campos[variable] = c
            for nivel in NIVELES:
                for variable, destino in (("t", f"temperatura_{nivel}hPa"),
                                          ("fi", f"altura_{nivel}hPa")):
                    c = self._campo(self._fichero_nivel(run, paso, variable, nivel))
                    if c is not None:
                        campos[destino] = c
            if not campos:
                continue                     # paso no publicado: se omite

            for lat, lon in puntos:
                def leer(clave: str):
                    c = campos.get(clave)
                    if not c:
                        return None, None, None
                    idx, clat, clon = celda_mas_cercana(
                        lat, lon, c["lat0"], c["lon0"], c["dlat"], c["dlon"],
                        c["ni"], c["nj"], lat_descendente=c["lat_desc"])
                    if idx >= len(c["valores"]):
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
                                          (f"altura_{nivel}hPa", "fi")):
                        v, celda, unidades = leer(clave)
                        if v is None:
                            continue
                        valor = (kelvin_a_celsius(v) if nombre == "t"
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
                    idx, clat, clon = celda_mas_cercana(
                        lat, lon, orografia["lat0"], orografia["lon0"],
                        orografia["dlat"], orografia["dlon"],
                        orografia["ni"], orografia["nj"],
                        lat_descendente=orografia["lat_desc"])
                    if idx < len(orografia["valores"]):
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
        """Mensajes GRIB del buffer, con sus unidades y su rejilla."""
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
                        lat0 = eccodes.codes_get(
                            h, "latitudeOfFirstGridPointInDegrees")
                        latn = eccodes.codes_get(
                            h, "latitudeOfLastGridPointInDegrees")
                        campos.append({
                            "nombre": eccodes.codes_get(h, "shortName"),
                            "unidades": unidades,
                            "valores": eccodes.codes_get_values(h),
                            "ni": eccodes.codes_get(h, "Ni"),
                            "nj": eccodes.codes_get(h, "Nj"),
                            "lat0": lat0,
                            "lon0": eccodes.codes_get(
                                h, "longitudeOfFirstGridPointInDegrees"),
                            "dlat": eccodes.codes_get(
                                h, "jDirectionIncrementInDegrees"),
                            "dlon": eccodes.codes_get(
                                h, "iDirectionIncrementInDegrees"),
                            "lat_desc": lat0 > latn,
                        })
                    finally:
                        eccodes.codes_release(h)
        finally:
            os.unlink(ruta)
        return campos
