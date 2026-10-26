#!/usr/bin/env python3
"""Descarga el MDT05 oficial del IGN para el area de Baqueira Beret.

Fuente: servicio WCS INSPIRE del Instituto Geografico Nacional (CNIG),
cobertura `Elevacion4258_5` = Modelo Digital del Terreno de paso de malla 5 m,
ETRS89 geografico (EPSG:4258/4326), resolucion 0.000045 deg ~ 5 m.
  https://servicios.idee.es/wcs-inspire/mdt
Licencia IGN/CNIG: uso libre con atribucion (CC BY 4.0 equivalente),
"(c) Instituto Geografico Nacional de Espana".

Descarga por trozos para no pedir un raster gigante de una vez, cachea cada
trozo en cache/dem/ (no se vuelve a pedir si ya existe) y monta un mosaico
unico en cache/dem/mosaico.npz junto con su georreferenciacion.

Uso: .venv/bin/python -m construccion.dem_descarga
"""
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import certifi
import numpy as np
from PIL import Image
from cota.escritura import escribe_bytes

# El almacen de certificados del sistema no valida la cadena del IGN en este
# equipo; con el paquete certifi si valida.
CTX = ssl.create_default_context(cafile=certifi.where())

RAIZ = Path(__file__).resolve().parent.parent
CACHE = RAIZ / "cache" / "dem"
WCS = "https://servicios.idee.es/wcs-inspire/mdt"
COBERTURA = "Elevacion4258_5"
PASO_DEG = 0.000045  # resolucion nominal del MDT05 en grados

# Area de interes: dominio esquiable de Baqueira Beret mas margen de contexto
# (crestas y valles del entorno). Comprobado contra la geometria de pistas y
# remontes de OSM, que ocupa lat 42.65-42.74 / lon 0.934-1.000.
# Desde el 2026-10-26 llega a 0.82 por el oeste: es el primer plano del
# panorama (construccion/panorama.py -> PRIMER_PLANO_M), que antes quedaba
# cortado en seco.
LAT_MIN, LAT_MAX = 42.62, 42.78
LON_MIN, LON_MAX = 0.82, 1.04
TROZO = 0.04  # grados por peticion (~888 px de lado)


def rejilla(v0, v1, paso):
    """Bordes de los trozos. Redondea hacia arriba para cubrir siempre el area
    pedida; el area REAL cubierta es la que devuelve esta funcion, no la
    pedida, y es la que hay que usar para georreferenciar el mosaico."""
    n = int(np.ceil(round((v1 - v0) / paso, 6)))
    return [round(v0 + i * paso, 6) for i in range(n + 1)]


def descargar_trozo(lat0, lat1, lon0, lon1, destino):
    if destino.exists() and destino.stat().st_size > 1000:
        return False
    url = WCS + "?" + urllib.parse.urlencode({
        "service": "WCS", "version": "2.0.1", "request": "GetCoverage",
        "coverageId": COBERTURA, "format": "image/tiff",
    }) + f"&subset=lat({lat0},{lat1})&subset=long({lon0},{lon1})"
    espera = 4.0
    for intento in range(6):
        try:
            with urllib.request.urlopen(url, timeout=180, context=CTX) as r:
                datos = r.read()
            if len(datos) < 1000:
                raise RuntimeError(f"respuesta demasiado corta ({len(datos)} bytes): {datos[:200]!r}")
            escribe_bytes(destino, datos)
            return True
        except (urllib.error.HTTPError, urllib.error.URLError, RuntimeError) as e:
            if intento == 5:
                raise
            print(f"    fallo ({e}); reintento en {espera:.0f}s")
            time.sleep(espera)
            espera *= 1.7
    return False


def main(lat_min=LAT_MIN, lat_max=LAT_MAX, lon_min=LON_MIN, lon_max=LON_MAX,
         salida="mosaico.npz"):
    """Por defecto, el area de la estacion. La travesia (construccion/
    travesia.py) pide otra mas grande con su propio mosaico; los trozos
    comparten cache porque la rejilla de 0.04 grados cae en los mismos sitios."""
    CACHE.mkdir(exist_ok=True)
    lats = rejilla(lat_min, lat_max, TROZO)
    lons = rejilla(lon_min, lon_max, TROZO)
    print(f"Area {lat_min}-{lat_max} lat / {lon_min}-{lon_max} lon "
          f"-> {len(lats)-1} x {len(lons)-1} trozos de {TROZO} grados")

    filas = []
    for i in range(len(lats) - 1, 0, -1):  # de norte a sur: fila 0 = lat mayor
        lat1, lat0 = lats[i], lats[i - 1]
        trozos_fila = []
        for j in range(len(lons) - 1):
            lon0, lon1 = lons[j], lons[j + 1]
            nombre = CACHE / f"mdt05_{lat0:.3f}_{lon0:.3f}.tif"
            nuevo = descargar_trozo(lat0, lat1, lon0, lon1, nombre)
            arr = np.array(Image.open(nombre)).astype(np.float32)
            trozos_fila.append(arr)
            print(f"  {nombre.name}: {arr.shape} {arr.min():.0f}-{arr.max():.0f} m"
                  f"{' (descargado)' if nuevo else ' (cache)'}")
            if nuevo:
                time.sleep(1.0)  # cortesia con el servicio publico
        # recorta todas las filas al mismo alto/ancho minimo por seguridad
        alto = min(a.shape[0] for a in trozos_fila)
        trozos_fila = [a[:alto] for a in trozos_fila]
        filas.append(np.hstack(trozos_fila))

    ancho = min(f.shape[1] for f in filas)
    mosaico = np.vstack([f[:, :ancho] for f in filas])

    # Georreferenciacion a partir del area REALMENTE cubierta por los trozos
    # (puede pasarse del area pedida al redondear), no del area pedida.
    lat_max_real, lat_min_real = lats[-1], lats[0]
    lon_min_real, lon_max_real = lons[0], lons[-1]
    alto_px, ancho_px = mosaico.shape
    paso_lat = (lat_max_real - lat_min_real) / alto_px
    paso_lon = (lon_max_real - lon_min_real) / ancho_px

    # Sin dato del IGN: valores muy negativos
    mosaico[mosaico < -1000] = np.nan

    np.savez_compressed(
        CACHE / salida,
        elev=mosaico.astype(np.float32),
        lat_max=lat_max_real, lat_min=lat_min_real,
        lon_min=lon_min_real, lon_max=lon_max_real,
        paso_lat=paso_lat, paso_lon=paso_lon,
    )
    print(f"Area real cubierta: lat {lat_min_real}-{lat_max_real} / lon {lon_min_real}-{lon_max_real}")
    print(f"\nMosaico {ancho_px} x {alto_px} px "
          f"({np.nanmin(mosaico):.0f}-{np.nanmax(mosaico):.0f} m), "
          f"paso {paso_lat*111320:.1f} m lat / {paso_lon*111320*np.cos(np.radians(42.7)):.1f} m lon")
    print(f"Guardado {CACHE/salida} ({(CACHE/salida).stat().st_size/1e6:.1f} MB)")


if __name__ == "__main__":
    main()
