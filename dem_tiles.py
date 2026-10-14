#!/usr/bin/env python3
"""Convierte el mosaico del MDT05 del IGN en recursos listos para MapLibre:

1. Teselas raster-dem (codificacion Terrain-RGB de Mapbox) en
   web/tiles/dem/{z}/{x}/{y}.png  -> relieve 3D y sombreado (hillshade)
2. Curvas de nivel reales derivadas del MISMO modelo, en
   web/datos/curvas.geojson  (maestras cada 100 m, normales cada 20 m)
3. web/datos/dem_meta.json con la trazabilidad (fuente, area, resolucion)

Todo se calcula en local a partir de dem_cache/mosaico.npz; no hay ninguna
llamada a servicios externos ni ninguna geometria inventada.

Uso: .venv/bin/python dem_tiles.py
"""
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image

RAIZ = Path(__file__).parent
MOSAICO = RAIZ / "dem_cache" / "mosaico.npz"
DIR_TILES = RAIZ / "web" / "tiles" / "dem"
DIR_DATOS = RAIZ / "web" / "datos"

TAM = 256
Z_MIN, Z_MAX = 10, 14  # a z14 la tesela da ~7 m/px, acorde al MDT05 (5 m)

EQUIDISTANCIA_NORMAL = 20    # m
EQUIDISTANCIA_MAESTRA = 100  # m


# -------------------------------------------------------------------------
# Web Mercator
# -------------------------------------------------------------------------
def lonlat_a_tile(lon, lat, z):
    n = 2 ** z
    x = (lon + 180.0) / 360.0 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y


def tile_a_lonlat(x, y, z):
    n = 2 ** z
    lon = x / n * 360.0 - 180.0
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))
    return lon, lat


class Dem:
    def __init__(self, ruta):
        d = np.load(ruta)
        self.z = d["elev"]
        self.lat_max = float(d["lat_max"]); self.lat_min = float(d["lat_min"])
        self.lon_min = float(d["lon_min"]); self.lon_max = float(d["lon_max"])
        self.alto, self.ancho = self.z.shape
        # Rellena huecos con la media para que la codificacion no se rompa
        if np.isnan(self.z).any():
            self.z = np.where(np.isnan(self.z), np.nanmean(self.z), self.z)
        # El MDT05 viene en metros enteros: esos escalones de 1 m se ven como
        # terrazas al sombrear el relieve en 3D. Un suavizado 3x3 los quita
        # sin tocar la forma real del terreno (5 m de paso, 1 m de ruido).
        pad = np.pad(self.z, 1, mode="edge")
        self.z = sum(pad[i:i + self.alto, j:j + self.ancho]
                     for i in range(3) for j in range(3)) / 9.0

    def muestrea(self, lats, lons):
        """Bilineal vectorizado. Fuera del area devuelve NaN."""
        fy = (self.lat_max - lats) / (self.lat_max - self.lat_min) * (self.alto - 1)
        fx = (lons - self.lon_min) / (self.lon_max - self.lon_min) * (self.ancho - 1)
        dentro = (fy >= 0) & (fy <= self.alto - 1) & (fx >= 0) & (fx <= self.ancho - 1)
        fy = np.clip(fy, 0, self.alto - 1); fx = np.clip(fx, 0, self.ancho - 1)
        y0 = np.floor(fy).astype(int); x0 = np.floor(fx).astype(int)
        y1 = np.minimum(y0 + 1, self.alto - 1); x1 = np.minimum(x0 + 1, self.ancho - 1)
        dy = fy - y0; dx = fx - x0
        v = (self.z[y0, x0] * (1 - dy) * (1 - dx) + self.z[y1, x0] * dy * (1 - dx)
             + self.z[y0, x1] * (1 - dy) * dx + self.z[y1, x1] * dy * dx)
        return np.where(dentro, v, np.nan)


def codifica_terrain_rgb(alturas):
    """Terrain-RGB de Mapbox: altura = -10000 + (R*65536 + G*256 + B) * 0.1"""
    v = np.rint((alturas + 10000.0) * 10.0).astype(np.int64)
    v = np.clip(v, 0, 256 ** 3 - 1)
    rgb = np.empty(alturas.shape + (3,), dtype=np.uint8)
    rgb[..., 0] = (v >> 16) & 255
    rgb[..., 1] = (v >> 8) & 255
    rgb[..., 2] = v & 255
    return rgb


def genera_tiles(dem):
    total = 0
    bytes_total = 0
    for z in range(Z_MIN, Z_MAX + 1):
        x0f, y0f = lonlat_a_tile(dem.lon_min, dem.lat_max, z)
        x1f, y1f = lonlat_a_tile(dem.lon_max, dem.lat_min, z)
        for tx in range(int(x0f), int(x1f) + 1):
            for ty in range(int(y0f), int(y1f) + 1):
                # malla de centros de pixel de la tesela -> lon/lat
                px = (np.arange(TAM) + 0.5) / TAM + tx
                py = (np.arange(TAM) + 0.5) / TAM + ty
                lon = px / 2 ** z * 360.0 - 180.0
                lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * py / 2 ** z))))
                LON, LAT = np.meshgrid(lon, lat)
                alturas = dem.muestrea(LAT, LON)
                if np.isnan(alturas).all():
                    continue
                # fuera del DEM: nivel del mar, para que MapLibre no vea huecos
                alturas = np.nan_to_num(alturas, nan=0.0)
                destino = DIR_TILES / str(z) / str(tx) / f"{ty}.png"
                destino.parent.mkdir(parents=True, exist_ok=True)
                Image.fromarray(codifica_terrain_rgb(alturas), "RGB").save(
                    destino, "PNG", optimize=True)
                total += 1
                bytes_total += destino.stat().st_size
        print(f"  z{z}: {total} teselas acumuladas")
    return total, bytes_total


def simplifica(puntos, tolerancia):
    """Douglas-Peucker iterativo. Mantiene la forma de la curva con muchos
    menos vertices que filtrar por distancia; es lo que hace que el GeoJSON
    baje de megas a kilobytes sin que se note en pantalla."""
    if len(puntos) < 3:
        return puntos
    conservar = [False] * len(puntos)
    conservar[0] = conservar[-1] = True
    pila = [(0, len(puntos) - 1)]
    while pila:
        ini, fin = pila.pop()
        if fin <= ini + 1:
            continue
        x0, y0 = puntos[ini]; x1, y1 = puntos[fin]
        dx, dy = x1 - x0, y1 - y0
        norma = math.hypot(dx, dy)
        peor, idx = 0.0, -1
        for i in range(ini + 1, fin):
            x, y = puntos[i]
            if norma == 0:
                d = math.hypot(x - x0, y - y0)
            else:
                d = abs(dy * x - dx * y + x1 * y0 - y1 * x0) / norma
            if d > peor:
                peor, idx = d, i
        if peor > tolerancia:
            conservar[idx] = True
            pila.append((ini, idx)); pila.append((idx, fin))
    return [p for p, c in zip(puntos, conservar) if c]


def genera_curvas(dem):
    """Curvas de nivel reales por marching squares sobre el propio MDT."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    # Submuestreo suave: a 5 m el contorno sale con mucho ruido y pesa de mas.
    paso = 3
    z = dem.z[::paso, ::paso]
    lats = np.linspace(dem.lat_max, dem.lat_min, z.shape[0])
    lons = np.linspace(dem.lon_min, dem.lon_max, z.shape[1])
    # Suavizado ligero (media 3x3) para quitar escalones del raster
    k = np.ones((3, 3)) / 9.0
    pad = np.pad(z, 1, mode="edge")
    suave = sum(pad[i:i + z.shape[0], j:j + z.shape[1]] * k[i, j]
                for i in range(3) for j in range(3))

    zmin = math.floor(np.nanmin(suave) / EQUIDISTANCIA_NORMAL) * EQUIDISTANCIA_NORMAL
    zmax = math.ceil(np.nanmax(suave) / EQUIDISTANCIA_NORMAL) * EQUIDISTANCIA_NORMAL
    niveles = list(range(int(zmin), int(zmax) + 1, EQUIDISTANCIA_NORMAL))

    fig = plt.figure()
    cs = plt.contour(lons, lats, suave, levels=niveles)
    plt.close(fig)

    # Tolerancias en grados (~0.00009 deg = 10 m de latitud). Las maestras se
    # ven siempre, asi que van mas finas; las normales solo con zoom alto.
    TOL_MAESTRA, TOL_NORMAL = 0.00007, 0.00013
    MIN_VERTICES = 6  # descarta restos de curva de 2-3 puntos

    maestras, normales = [], []
    for nivel, path_col in zip(cs.levels, cs.get_paths()):
        es_maestra = int(nivel) % EQUIDISTANCIA_MAESTRA == 0
        tol = TOL_MAESTRA if es_maestra else TOL_NORMAL
        for vertices in path_col.to_polygons(closed_only=False):
            if len(vertices) < MIN_VERTICES:
                continue
            puntos = simplifica([(float(x), float(y)) for x, y in vertices], tol)
            if len(puntos) < 3:
                continue
            rasgo = {
                "type": "Feature",
                "properties": {"ele": int(nivel)},
                "geometry": {
                    "type": "LineString",
                    "coordinates": [[round(x, 5), round(y, 5)] for x, y in puntos],
                },
            }
            (maestras if es_maestra else normales).append(rasgo)

    DIR_DATOS.mkdir(parents=True, exist_ok=True)
    salidas = {}
    for nombre, rasgos in (("curvas_maestras", maestras), ("curvas_normales", normales)):
        destino = DIR_DATOS / f"{nombre}.geojson"
        destino.write_text(
            json.dumps({"type": "FeatureCollection", "features": rasgos},
                       separators=(",", ":")), encoding="utf-8")
        n_vert = sum(len(f["geometry"]["coordinates"]) for f in rasgos)
        salidas[nombre] = destino.stat().st_size
        print(f"  {nombre}: {len(rasgos)} lineas, {n_vert} vertices, "
              f"{destino.stat().st_size/1024:.0f} KB")
    return len(maestras) + len(normales), niveles


def main():
    dem = Dem(MOSAICO)
    print(f"MDT05 {dem.ancho}x{dem.alto} px | lat {dem.lat_min}-{dem.lat_max} "
          f"| lon {dem.lon_min}-{dem.lon_max} | {dem.z.min():.0f}-{dem.z.max():.0f} m")

    print("Generando teselas Terrain-RGB...")
    n_tiles, peso = genera_tiles(dem)
    print(f"  {n_tiles} teselas, {peso/1e6:.1f} MB en total")

    print("Generando curvas de nivel desde el mismo MDT...")
    n_curvas, niveles = genera_curvas(dem)

    meta = {
        "fuente": "Instituto Geografico Nacional de Espana (IGN/CNIG) - MDT05",
        "servicio": "WCS INSPIRE https://servicios.idee.es/wcs-inspire/mdt",
        "cobertura": "Elevacion4258_5",
        "resolucion_m": 5,
        "crs_origen": "EPSG:4258 (ETRS89 geografico)",
        "atribucion": "© Instituto Geográfico Nacional de España",
        "area": {"lat_min": dem.lat_min, "lat_max": dem.lat_max,
                 "lon_min": dem.lon_min, "lon_max": dem.lon_max},
        "elevacion_min_m": float(dem.z.min()),
        "elevacion_max_m": float(dem.z.max()),
        "teselas": {"formato": "Terrain-RGB (mapbox)", "tam": TAM,
                    "zoom_min": Z_MIN, "zoom_max": Z_MAX, "n": n_tiles},
        "curvas": {"equidistancia_m": EQUIDISTANCIA_NORMAL,
                   "maestra_m": EQUIDISTANCIA_MAESTRA, "n_lineas": n_curvas,
                   "origen": "calculadas sobre este mismo MDT05"},
    }
    (DIR_DATOS / "dem_meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Metadatos en {DIR_DATOS/'dem_meta.json'}")


if __name__ == "__main__":
    main()
