"""Conector NOAA GFS 0,25° vía el filtro GRIB2 de NOMADS.

Por qué el filtro y no OPeNDAP: **NOAA retiró OPeNDAP** (Service Change Notice
25-81), comprobado el 2026-10-14. El filtro, además, recorta por área antes de
servir, y eso lo hace extraordinariamente barato: el recorte del Pirineo con
todas las variables y el perfil vertical ocupa ~1,5 KB por paso.

Además de las variables de superficie trae dos cosas imprescindibles para el
descenso por altitud:

  · la ORIOGRAFÍA del modelo (a qué altura cree que está el terreno)
  · el PERFIL VERTICAL en 900, 850 y 700 hPa

Sin la primera no se sabe desde dónde se desciende; sin la segunda habría que
suponer un gradiente térmico en vez de medirlo.

Licencia: dominio público (obra del Gobierno de EE. UU.). Ver `registro.py`.
"""
from __future__ import annotations

import os
import tempfile
import urllib.error
import urllib.parse
from datetime import datetime, timedelta
from typing import Sequence

import eccodes

from ..contrato import (Ejecucion, Prevision, ahora_utc,
                        kelvin_a_celsius, componentes_a_viento)
from ..http import NO_PUBLICADO
from .base import Conector, celda_mas_cercana, intensidad_horaria

BASE = "https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl"
# Último paso de cada pasada del GFS (16 días): con él publicado, la pasada
# está entera.
ULTIMO_PASO = 384

# Niveles y variables que se piden al filtro.
NIVELES = ["lev_2_m_above_ground", "lev_10_m_above_ground", "lev_surface",
           "lev_entire_atmosphere", "lev_900_mb", "lev_850_mb", "lev_700_mb",
           "lev_low_cloud_layer", "lev_middle_cloud_layer", "lev_high_cloud_layer",
           "lev_0C_isotherm"]
VARIABLES = ["TMP", "DPT", "RH", "UGRD", "VGRD", "GUST", "TCDC", "HGT", "APCP",
             "VIS", "LCDC", "MCDC", "HCDC"]

# clave (shortName, typeOfLevel, level) -> variable del contrato
SUPERFICIE = {
    ("2t", "heightAboveGround", 2): ("temperatura_2m", kelvin_a_celsius),
    ("2d", "heightAboveGround", 2): ("punto_rocio_2m", kelvin_a_celsius),
    ("2r", "heightAboveGround", 2): ("humedad_relativa_2m", float),
    ("gust", "surface", 0): ("viento_racha_10m", float),
    # El GFS publica la nubosidad en % (unidades leídas del GRIB): sin
    # conversión. Llega dos veces, instantánea y promediada; manda la primera.
    ("tcc", "atmosphere", 0): ("nubosidad_total", float),
    ("lcc", "lowCloudLayer", 0): ("nubosidad_baja", float),
    ("mcc", "middleCloudLayer", 0): ("nubosidad_media", float),
    ("hcc", "highCloudLayer", 0): ("nubosidad_alta", float),
    ("vis", "surface", 0): ("visibilidad", float),
    # HGT en el isocero, en metros geopotenciales: a estas alturas la
    # diferencia con metros geométricos es de unos pocos metros.
    ("gh", "isothermZero", 0): ("nivel_congelacion", float),
    ("orog", "surface", 0): ("altitud_modelo_m", float),
}
PERFIL = {
    ("t", "isobaricInhPa", 900): ("temperatura_900hPa", kelvin_a_celsius),
    ("t", "isobaricInhPa", 850): ("temperatura_850hPa", kelvin_a_celsius),
    ("t", "isobaricInhPa", 700): ("temperatura_700hPa", kelvin_a_celsius),
    ("r", "isobaricInhPa", 900): ("humedad_900hPa", float),
    ("r", "isobaricInhPa", 850): ("humedad_850hPa", float),
    ("r", "isobaricInhPa", 700): ("humedad_700hPa", float),
    ("gh", "isobaricInhPa", 900): ("altura_900hPa", float),
    ("gh", "isobaricInhPa", 850): ("altura_850hPa", float),
    ("gh", "isobaricInhPa", 700): ("altura_700hPa", float),
}


class ConectorGFS(Conector):
    provider_id = "noaa"
    model_id = "gfs_0p25"
    resolucion_grados = 0.25
    pasadas_utc = (0, 6, 12, 18)
    retardo_publicacion_h = 4.0

    # ---------------------------------------------------------- metadatos
    def _directorio(self, run_time: datetime) -> str:
        return f"/gfs.{run_time:%Y%m%d}/{run_time:%H}/atmos"

    def _url(self, run_time: datetime, paso: int, bbox,
             niveles: Sequence[str], variables: Sequence[str]) -> str:
        sur, oeste, norte, este = bbox
        params = [
            ("file", f"gfs.t{run_time:%H}z.pgrb2.0p25.f{paso:03d}"),
            ("subregion", ""),
            ("leftlon", f"{oeste:.2f}"), ("rightlon", f"{este:.2f}"),
            ("toplat", f"{norte:.2f}"), ("bottomlat", f"{sur:.2f}"),
            ("dir", self._directorio(run_time)),
        ]
        params += [(n, "on") for n in niveles]
        params += [(f"var_{v}", "on") for v in variables]
        return BASE + "?" + urllib.parse.urlencode(params)

    def _paso_publicado(self, run_time: datetime, paso: int) -> bool:
        url = self._url(run_time, paso, (42.0, 0.0, 42.5, 0.5),
                        ["lev_2_m_above_ground"], ["TMP"])
        try:
            datos = self.cliente.get(url, usar_cache=False)
        except urllib.error.HTTPError as e:
            if e.code in NO_PUBLICADO:
                return False     # el paso no está: se espera a la siguiente
            raise                # 429, 5xx…: es un fallo y debe verse como tal
        return datos.startswith(b"GRIB")   # NOMADS devuelve HTML si no existe

    def detecta_ejecucion(self, run_time: datetime) -> Ejecucion | None:
        # NOAA sube los pasos en orden durante hora y media. Con sólo el paso 0
        # una pasada a medio subir contaba como publicada, se bajaba sin los
        # pasos largos y la web perdía los días 6–14 (2026-10-27, 22:02 UTC:
        # la 18Z llegaba a 132 h). Por eso se exige también el último paso: si
        # no está, `ultima_disponible` sigue con la pasada anterior, completa.
        if not self._paso_publicado(run_time, 0):
            return None
        if not self._paso_publicado(run_time, ULTIMO_PASO):
            return None
        return Ejecucion(
            provider_id=self.provider_id, model_id=self.model_id,
            run_time_utc=run_time, descubierta_en_utc=ahora_utc(),
            resolucion_grados=self.resolucion_grados, estado="detectada",
            nota=f"detectada mediante el filtro GRIB2 de NOMADS (pasos 0 y {ULTIMO_PASO} publicados)")

    # ------------------------------------------------------------ descarga
    def descarga_y_normaliza(self, ejecucion: Ejecucion,
                             puntos: Sequence[tuple[float, float]],
                             pasos_h: Sequence[int]) -> list[Prevision]:
        if not puntos:
            return []
        lats = [p[0] for p in puntos]
        lons = [p[1] for p in puntos]
        bbox = (min(lats) - 0.5, min(lons) - 0.5, max(lats) + 0.5, max(lons) + 0.5)
        salida: list[Prevision] = []
        acumulados: dict[tuple[float, float], list] = {}

        for paso in pasos_h:
            url = self._url(ejecucion.run_time_utc, paso, bbox, NIVELES, VARIABLES)
            try:
                datos = self.cliente.get(url)
            except Exception:
                continue                      # paso ausente: no se inventa
            if not datos.startswith(b"GRIB"):
                continue
            valid = ejecucion.run_time_utc + timedelta(hours=paso)
            campos = self._decodifica(datos)
            salida += self._a_previsiones(ejecucion, valid, campos, puntos, url)
            for lat, lon in puntos:
                v = self._en_celda(campos, ("tp_total", "surface", 0), lat, lon)
                if v is not None:
                    acumulados.setdefault((lat, lon), []).append((paso, v, url))

        # Precipitación: total desde el inicio de la pasada (kg m-2 = mm), y su
        # incremento entre pasos con la misma regla dura que el IFS: si el
        # acumulado baja, ese intervalo no se calcula en vez de inventarlo.
        run = ejecucion.run_time_utc
        for (lat, lon), serie in acumulados.items():
            urls = {paso: u for paso, _, u in serie}
            for paso, total, u in sorted(serie):
                salida.append(self._prevision(
                    ejecucion, run + timedelta(hours=paso), lat, lon,
                    "precipitacion_acumulada", total,
                    f"{u} [tp total desde la pasada, startStep=0]"))
            for paso, inc in intensidad_horaria([(p, v) for p, v, _ in serie]):
                if inc is None:
                    continue
                salida.append(self._prevision(
                    ejecucion, run + timedelta(hours=paso), lat, lon,
                    "precipitacion_intensidad", inc,
                    f"{urls[paso]} [incremento entre pasos]"))
        return salida

    @staticmethod
    def _en_celda(campos, clave, lat, lon):
        c = campos.get(clave)
        if not c:
            return None
        idx, _, _ = celda_mas_cercana(
            lat, lon % 360.0, c["lat0"], c["lon0"], c["dlat"], c["dlon"],
            c["ni"], c["nj"], lat_descendente=c["lat_desc"])
        return float(c["valores"][idx]) if idx < len(c["valores"]) else None

    # --------------------------------------------------------- decodificado
    @staticmethod
    def _decodifica(datos: bytes) -> dict[tuple, dict]:
        """Lee los mensajes GRIB2 indexando por (nombre, tipo de nivel, nivel).

        Indexar sólo por nombre no vale desde que se piden niveles de presión:
        habría tres mensajes `t` distintos y se pisarían entre sí.

        Se usa eccodes, la biblioteca oficial del ECMWF. No se escribe un
        parser GRIB a mano: es un formato con décadas de casos especiales.
        """
        campos: dict[tuple, dict] = {}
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
                        clave = (eccodes.codes_get(h, "shortName"),
                                 eccodes.codes_get(h, "typeOfLevel"),
                                 eccodes.codes_get(h, "level"))
                        # NOMADS manda DOS mensajes de precipitación por paso
                        # con la misma clave: el cubo de 6 h (p. ej. 6-9) y el
                        # total desde el inicio de la pasada (0-9). Comprobado
                        # el 2026-10-14. Se guarda sólo el total, que es el que
                        # se puede desacumular paso a paso; el cubo se ignora.
                        # Sin esto el último mensaje leído pisaba al otro y la
                        # serie mezclaba ventanas distintas sin avisar.
                        if clave[0] == "tp":
                            if eccodes.codes_get(h, "startStep") != 0:
                                continue
                            clave = ("tp_total",) + clave[1:]
                        # Y para el resto, si hay varios, manda el instantáneo:
                        # TCDC llega dos veces, una de ellas promediada.
                        elif clave in campos:
                            try:
                                if eccodes.codes_get(h, "stepType") != "instant":
                                    continue
                            except Exception:
                                pass
                        campos[clave] = {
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
                        }
                    finally:
                        eccodes.codes_release(h)
        finally:
            os.unlink(ruta)
        return campos

    def _a_previsiones(self, ejecucion, valid, campos, puntos, url) -> list[Prevision]:
        salida: list[Prevision] = []

        def leer(clave, lat, lon):
            c = campos.get(clave)
            if not c:
                return None, None
            idx, clat, clon = celda_mas_cercana(
                lat, lon % 360.0, c["lat0"], c["lon0"], c["dlat"], c["dlon"],
                c["ni"], c["nj"], lat_descendente=c["lat_desc"])
            if idx >= len(c["valores"]):
                return None, None
            return float(c["valores"][idx]), (clat, clon)

        for lat, lon in puntos:
            for clave, (variable, conv) in {**SUPERFICIE, **PERFIL}.items():
                v, celda = leer(clave, lat, lon)
                if v is None:
                    continue
                salida.append(self._prevision(
                    ejecucion, valid, lat, lon, variable, conv(v),
                    f"{url} [celda {celda[0]:.2f},{celda[1]:.2f}]"))

            # viento: de componentes U/V a velocidad y dirección meteorológica
            u, celda = leer(("10u", "heightAboveGround", 10), lat, lon)
            v_, _ = leer(("10v", "heightAboveGround", 10), lat, lon)
            if u is not None and v_ is not None:
                vel, dirn = componentes_a_viento(u, v_)
                ref = f"{url} [celda {celda[0]:.2f},{celda[1]:.2f}]"
                salida.append(self._prevision(ejecucion, valid, lat, lon,
                                              "viento_velocidad_10m", vel, ref))
                salida.append(self._prevision(ejecucion, valid, lat, lon,
                                              "viento_direccion_10m", dirn, ref))
        return salida
