"""Conector NOAA GFS 0,25° vía el filtro GRIB2 de NOMADS.

Por qué el filtro y no OPeNDAP: **NOAA retiró OPeNDAP** (Service Change Notice
25-81), comprobado el 2026-10-14. El filtro, además, permite recortar por área
antes de descargar, y eso lo hace extraordinariamente barato: el recorte del
Pirineo para una variable y un paso ocupa ~255 bytes.

Licencia: dominio público (obra del Gobierno de EE. UU.). Ver `registro.py`.
"""
from __future__ import annotations

import os
import tempfile
import urllib.parse
from datetime import datetime, timedelta, timezone
from typing import Sequence

import eccodes

from ..contrato import (Ejecucion, Prevision, ahora_utc,
                        kelvin_a_celsius, fraccion_a_porcentaje,
                        componentes_a_viento)
from .base import Conector, celda_mas_cercana, distancia_km

BASE = "https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl"

# Qué pedir al filtro, y a qué variable del contrato corresponde.
# (nivel, variable_grib) -> variable COTA
CAMPOS = {
    ("lev_2_m_above_ground", "TMP"): "temperatura_2m",
    ("lev_2_m_above_ground", "DPT"): "punto_rocio_2m",
    ("lev_2_m_above_ground", "RH"): "humedad_relativa_2m",
    ("lev_10_m_above_ground", "UGRD"): None,    # se combinan en viento
    ("lev_10_m_above_ground", "VGRD"): None,
    ("lev_surface", "GUST"): "viento_racha_10m",
    ("lev_entire_atmosphere", "TCDC"): "nubosidad_total",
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

    def _url(self, run_time: datetime, paso: int, bbox, campos) -> str:
        sur, oeste, norte, este = bbox
        params = [
            ("file", f"gfs.t{run_time:%H}z.pgrb2.0p25.f{paso:03d}"),
            ("subregion", ""),
            ("leftlon", f"{oeste:.2f}"), ("rightlon", f"{este:.2f}"),
            ("toplat", f"{norte:.2f}"), ("bottomlat", f"{sur:.2f}"),
            ("dir", self._directorio(run_time)),
        ]
        for nivel, var in campos:
            params.append((nivel, "on"))
            params.append((f"var_{var}", "on"))
        return BASE + "?" + urllib.parse.urlencode(params)

    def detecta_ejecucion(self, run_time: datetime) -> Ejecucion | None:
        """Se comprueba pidiendo el paso 0 de una sola variable y un recorte
        mínimo. Si responde, la pasada existe."""
        url = self._url(run_time, 0, (42.0, 0.0, 42.5, 0.5),
                        [("lev_2_m_above_ground", "TMP")])
        try:
            datos = self.cliente.get(url, usar_cache=False)
        except Exception:
            return None
        if not datos.startswith(b"GRIB"):
            return None          # NOMADS devuelve HTML de error si no existe
        return Ejecucion(
            provider_id=self.provider_id, model_id=self.model_id,
            run_time_utc=run_time, descubierta_en_utc=ahora_utc(),
            resolucion_grados=self.resolucion_grados, estado="detectada",
            nota="detectada mediante el filtro GRIB2 de NOMADS")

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

        for paso in pasos_h:
            url = self._url(ejecucion.run_time_utc, paso, bbox, list(CAMPOS))
            try:
                datos = self.cliente.get(url)
            except Exception:
                continue                      # paso ausente: no se inventa
            if not datos.startswith(b"GRIB"):
                continue
            valid = ejecucion.run_time_utc + timedelta(hours=paso)
            campos = self._decodifica(datos)
            salida += self._a_previsiones(ejecucion, valid, campos, puntos, url)
        return salida

    # --------------------------------------------------------- decodificado
    @staticmethod
    def _decodifica(datos: bytes) -> dict[str, dict]:
        """Lee todos los mensajes GRIB2 del buffer.

        Se usa eccodes, la biblioteca oficial del ECMWF. No se escribe un
        parser GRIB a mano: es un formato con décadas de casos especiales.
        """
        campos: dict[str, dict] = {}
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
                        corto = eccodes.codes_get(h, "shortName")
                        campos[corto] = {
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
                            "unidad": eccodes.codes_get(h, "units"),
                        }
                    finally:
                        eccodes.codes_release(h)
        finally:
            os.unlink(ruta)
        return campos

    def _a_previsiones(self, ejecucion, valid, campos, puntos, url) -> list[Prevision]:
        salida: list[Prevision] = []

        def leer(nombre, lat, lon):
            c = campos.get(nombre)
            if not c:
                return None, None
            lat0, lon0 = c["lat0"], c["lon0"]
            # El filtro de NOMADS recorta, y el recorte puede venir barrido de
            # sur a norte. El sentido se lee del mensaje, no se supone.
            idx, clat, clon = celda_mas_cercana(
                lat, lon % 360.0, lat0, lon0, c["dlat"], c["dlon"],
                c["ni"], c["nj"], lat_descendente=c["lat_desc"])
            if idx >= len(c["valores"]):
                return None, None
            return float(c["valores"][idx]), (clat, clon)

        for lat, lon in puntos:
            # --- escalares directos
            for corto, variable, conv in (
                    ("2t", "temperatura_2m", kelvin_a_celsius),
                    ("2d", "punto_rocio_2m", kelvin_a_celsius),
                    ("2r", "humedad_relativa_2m", float),
                    ("gust", "viento_racha_10m", float),
                    ("tcc", "nubosidad_total", fraccion_a_porcentaje)):
                v, celda = leer(corto, lat, lon)
                if v is None:
                    continue
                salida.append(self._prevision(
                    ejecucion, valid, lat, lon, variable, conv(v),
                    f"{url} [celda {celda[0]:.2f},{celda[1]:.2f}]"))

            # --- viento, de componentes a velocidad y dirección
            u, celda = leer("10u", lat, lon)
            v_, _ = leer("10v", lat, lon)
            if u is not None and v_ is not None:
                vel, dirn = componentes_a_viento(u, v_)
                ref = f"{url} [celda {celda[0]:.2f},{celda[1]:.2f}]"
                salida.append(self._prevision(ejecucion, valid, lat, lon,
                                              "viento_velocidad_10m", vel, ref))
                salida.append(self._prevision(ejecucion, valid, lat, lon,
                                              "viento_direccion_10m", dirn, ref))
        return salida
