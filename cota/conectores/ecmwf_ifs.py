"""Conector ECMWF IFS 0,25° (Open Data).

El ECMWF publica cada pasada como un GRIB2 global por paso, acompañado de un
fichero `.index` con el desplazamiento y la longitud en bytes de cada campo.
Eso permite pedir **sólo los campos necesarios** con peticiones de rango HTTP
en vez de bajar el fichero entero, que es el requisito de «descargar
únicamente los productos necesarios».

Aun así, cada campo es global: ~650 KB por variable y paso. Es el coste de
descarga dominante del sistema y está medido en el informe.

Licencia: CC-BY-4.0 + ECMWF Terms of Use. Atribución obligatoria.
"""
from __future__ import annotations

import os
import tempfile
import json
from datetime import datetime, timedelta, timezone
from typing import Sequence

import eccodes

from ..contrato import (Ejecucion, Prevision, ahora_utc,
                        kelvin_a_celsius, fraccion_a_porcentaje,
                        componentes_a_viento)
from .base import Conector, celda_mas_cercana, desacumula

BASE = "https://data.ecmwf.int/forecasts"

# param del índice ECMWF -> variable del contrato
PARAMS = {
    "2t": "temperatura_2m",
    "2d": "punto_rocio_2m",
    "10u": None,                 # se combinan
    "10v": None,
    "tcc": "nubosidad_total",
    "tp": "precipitacion_acumulada",
}
CONVERSION = {
    "temperatura_2m": kelvin_a_celsius,
    "punto_rocio_2m": kelvin_a_celsius,
    "nubosidad_total": fraccion_a_porcentaje,
    # tp viene en metros de agua equivalente: a milímetros
    "precipitacion_acumulada": lambda m: m * 1000.0,
}


class ConectorIFS(Conector):
    provider_id = "ecmwf"
    model_id = "ifs_oper_0p25"
    resolucion_grados = 0.25
    pasadas_utc = (0, 6, 12, 18)
    retardo_publicacion_h = 7.5      # el IFS tarda más en publicarse que el GFS

    # ---------------------------------------------------------------- rutas
    def _dir(self, run_time: datetime) -> str:
        return f"{BASE}/{run_time:%Y%m%d}/{run_time:%H}z/ifs/0p25/oper"

    def _nombre(self, run_time: datetime, paso: int, ext: str) -> str:
        return f"{run_time:%Y%m%d%H}0000-{paso}h-oper-fc.{ext}"

    def url_grib(self, run_time: datetime, paso: int) -> str:
        return f"{self._dir(run_time)}/{self._nombre(run_time, paso, 'grib2')}"

    def url_index(self, run_time: datetime, paso: int) -> str:
        return f"{self._dir(run_time)}/{self._nombre(run_time, paso, 'index')}"

    # ------------------------------------------------------------ metadatos
    def detecta_ejecucion(self, run_time: datetime) -> Ejecucion | None:
        if not self.cliente.existe(self.url_index(run_time, 0)):
            return None
        return Ejecucion(
            provider_id=self.provider_id, model_id=self.model_id,
            run_time_utc=run_time, descubierta_en_utc=ahora_utc(),
            resolucion_grados=self.resolucion_grados, estado="detectada",
            nota="detectada por presencia del fichero .index del paso 0")

    # -------------------------------------------------------------- índice
    def _lee_index(self, run_time: datetime, paso: int) -> dict[str, tuple[int, int]]:
        """param -> (offset, length). Es lo que permite pedir rangos."""
        texto = self.cliente.texto(self.url_index(run_time, paso))
        mapa: dict[str, tuple[int, int]] = {}
        for linea in texto.splitlines():
            linea = linea.strip()
            if not linea:
                continue
            try:
                e = json.loads(linea)
            except json.JSONDecodeError:
                continue
            p = e.get("param")
            if p in PARAMS and e.get("levtype") == "sfc" and p not in mapa:
                mapa[p] = (int(e["_offset"]), int(e["_length"]))
        return mapa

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

        for paso in pasos_h:
            try:
                indice = self._lee_index(run, paso)
            except Exception:
                continue                       # paso no publicado: se omite
            if not indice:
                continue
            url = self.url_grib(run, paso)
            valid = run + timedelta(hours=paso)
            campos: dict[str, dict] = {}
            for param, (off, length) in indice.items():
                try:
                    bruto = self.cliente.get(url, rango=(off, off + length - 1))
                except Exception:
                    continue
                campos.update(self._decodifica(bruto))

            for lat, lon in puntos:
                datos = self._en_punto(campos, lat, lon)
                ref = f"{url} [rango por .index]"
                for corto, variable in PARAMS.items():
                    if variable is None or corto not in datos:
                        continue
                    v = datos[corto][0]
                    conv = CONVERSION.get(variable, float)
                    if variable == "precipitacion_acumulada":
                        acumulados[(lat, lon)].append((paso, conv(v)))
                        continue                     # se emite al desacumular
                    salida.append(self._prevision(
                        ejecucion, valid, lat, lon, variable, conv(v),
                        f"{ref} celda {datos[corto][1][0]:.2f},{datos[corto][1][1]:.2f}"))
                if "10u" in datos and "10v" in datos:
                    vel, dirn = componentes_a_viento(datos["10u"][0], datos["10v"][0])
                    salida.append(self._prevision(ejecucion, valid, lat, lon,
                                                  "viento_velocidad_10m", vel, ref))
                    salida.append(self._prevision(ejecucion, valid, lat, lon,
                                                  "viento_direccion_10m", dirn, ref))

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
            for paso, inc in desacumula(serie):
                if inc is None:
                    continue
                salida.append(self._prevision(
                    ejecucion, run + timedelta(hours=paso), lat, lon,
                    "precipitacion_intensidad", inc,
                    f"{self.url_grib(run, paso)} [incremento entre pasos]"))
        return salida

    # --------------------------------------------------------- decodificado
    @staticmethod
    def _decodifica(datos: bytes) -> dict[str, dict]:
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
                        campos[eccodes.codes_get(h, "shortName")] = {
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

    @staticmethod
    def _en_punto(campos: dict[str, dict], lat: float,
                  lon: float) -> dict[str, tuple[float, tuple[float, float]]]:
        """Valor de cada campo en la celda más próxima, con la celda incluida.

        El IFS abierto publica la rejilla global empezando en 90 N y 0 E, así
        que la longitud se pasa a 0–360 antes de indexar.
        """
        salida: dict[str, tuple[float, tuple[float, float]]] = {}
        lon360 = lon % 360.0
        for nombre, c in campos.items():
            idx, clat, clon = celda_mas_cercana(
                lat, lon360, c["lat0"], c["lon0"], c["dlat"], c["dlon"],
                c["ni"], c["nj"], lat_descendente=c.get("lat_desc", True))
            if idx < len(c["valores"]):
                salida[nombre] = (float(c["valores"][idx]), (clat, clon))
        return salida
