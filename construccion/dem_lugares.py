#!/usr/bin/env python3
"""Genera datos_internos/lugares.geojson: puntos geograficos reales de Baqueira
Beret con su elevacion leida del MDT05 del IGN.

Coordenadas: OpenStreetMap, consultadas via Nominatim (cimas, collados y
parajes) y via las estaciones de remonte ya cacheadas en osm_remontes_raw.json
(cotas de la estacion). Ninguna coordenada esta inventada.
Elevacion: muestreada del mosaico MDT05 descargado por dem_descarga.py, NO del
valor `ele` de OSM, para que coincida con el relieve que se renderiza.

Uso: .venv/bin/python -m construccion.dem_lugares
"""
import json
from pathlib import Path

import numpy as np
from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
DIR_DATOS = RAIZ / "web" / "datos"

# Cimas y parajes con coordenadas verificadas en OpenStreetMap (Nominatim,
# consultado 2026-10-12, acotado al area de Baqueira).
LUGARES_OSM = [
    ("Tuc de Vacivèr", "cima", 42.71263, 0.99163),
    ("Tuc de la Llança", "cima", 42.68407, 0.99052),
    ("Pic de Rosari de Baciver", "cima", 42.70914, 1.02082),
    ("Port de la Bonaigua", "puerto", 42.66351, 0.98245),
    ("Pla de Beret", "paraje", 42.71116, 0.94715),
]

# Cotas de la estacion: se toman de los marcadores ya calculados en
# geometria.json (estacion de remonte real mas cercana a cada cota objetivo).
ETIQUETA_COTA = {
    ("Baqueira", "1500"): "Baqueira 1500",
    ("Baqueira", "1800"): "Baqueira 1800",
    ("Beret", "1850"): "Beret",
    ("Bonaigua", "2000"): "Bonaigua",
}


class Dem:
    def __init__(self, ruta=RAIZ / "cache" / "dem" / "mosaico.npz"):
        d = np.load(ruta)
        self.z = d["elev"]
        self.lat_max = float(d["lat_max"]); self.lat_min = float(d["lat_min"])
        self.lon_min = float(d["lon_min"]); self.lon_max = float(d["lon_max"])
        self.alto, self.ancho = self.z.shape

    def altura(self, lat, lon):
        fy = (self.lat_max - lat) / (self.lat_max - self.lat_min) * (self.alto - 1)
        fx = (lon - self.lon_min) / (self.lon_max - self.lon_min) * (self.ancho - 1)
        if not (0 <= fy <= self.alto - 1 and 0 <= fx <= self.ancho - 1):
            return None
        y0, x0 = int(fy), int(fx)
        y1, x1 = min(y0 + 1, self.alto - 1), min(x0 + 1, self.ancho - 1)
        dy, dx = fy - y0, fx - x0
        v = (self.z[y0, x0] * (1 - dy) * (1 - dx) + self.z[y1, x0] * dy * (1 - dx)
             + self.z[y0, x1] * (1 - dy) * dx + self.z[y1, x1] * dy * dx)
        return round(float(v))

    def cima_local(self, lat, lon, radio_m=120):
        """Maximo del MDT en un entorno del punto: el nodo OSM de una cima
        puede estar unas decenas de metros desplazado de la cumbre real."""
        dlat = radio_m / 111320.0
        dlon = radio_m / (111320.0 * np.cos(np.radians(lat)))
        f0 = int((self.lat_max - (lat + dlat)) / (self.lat_max - self.lat_min) * (self.alto - 1))
        f1 = int((self.lat_max - (lat - dlat)) / (self.lat_max - self.lat_min) * (self.alto - 1))
        c0 = int(((lon - dlon) - self.lon_min) / (self.lon_max - self.lon_min) * (self.ancho - 1))
        c1 = int(((lon + dlon) - self.lon_min) / (self.lon_max - self.lon_min) * (self.ancho - 1))
        f0, f1 = max(0, min(f0, f1)), min(self.alto - 1, max(f0, f1))
        c0, c1 = max(0, min(c0, c1)), min(self.ancho - 1, max(c0, c1))
        if f1 <= f0 or c1 <= c0:
            return None
        return round(float(np.nanmax(self.z[f0:f1 + 1, c0:c1 + 1])))


def main():
    dem = Dem()
    geometria = json.loads((RAIZ / "datos_internos" / "geometria.json").read_text())

    rasgos = []
    print("Cimas y parajes (coordenadas OSM, elevacion MDT05 del IGN):")
    for nombre, tipo, lat, lon in LUGARES_OSM:
        z_punto = dem.altura(lat, lon)
        z_cima = dem.cima_local(lat, lon) if tipo == "cima" else z_punto
        print(f"  {nombre:26s} {lat:.5f},{lon:.5f}  MDT={z_punto} m"
              + (f"  (max local {z_cima} m)" if tipo == "cima" else ""))
        rasgos.append({
            "type": "Feature",
            "properties": {
                "nombre": nombre, "tipo": tipo, "ele": z_cima,
                "fuente_pos": "OpenStreetMap / Nominatim",
                "fuente_ele": "IGN MDT05",
            },
            "geometry": {"type": "Point", "coordinates": [lon, lat]},
        })

    print("Cotas de estacion (posicion: estacion de remonte OSM):")
    for sector, cotas in geometria["marcadores"].items():
        for cota, info in cotas.items():
            etiqueta = ETIQUETA_COTA.get((sector, cota))
            if not etiqueta:
                continue
            lat, lon = info["lat"], info["lon"]
            z = dem.altura(lat, lon)
            print(f"  {etiqueta:26s} {lat:.5f},{lon:.5f}  MDT={z} m")
            rasgos.append({
                "type": "Feature",
                "properties": {
                    "nombre": etiqueta, "tipo": "cota", "ele": z,
                    "sector": sector, "cota_objetivo": int(cota),
                    "fuente_pos": "OpenStreetMap (estacion de remonte)",
                    "fuente_ele": "IGN MDT05",
                },
                "geometry": {"type": "Point", "coordinates": [lon, lat]},
            })

    destino = RAIZ / "datos_internos" / "lugares.geojson"
    escribe_json(destino, {"type": "FeatureCollection", "features": rasgos},
                 separators=(",", ":"))
    print(f"\nGuardado {destino}: {len(rasgos)} lugares")


if __name__ == "__main__":
    main()
