#!/usr/bin/env python3
"""Convierte las pistas y remontes cacheados de OSM a GeoJSON en lat/lon,
listos para el mapa.

`geometria.json` ya tenía estas líneas, pero proyectadas a metros locales
para el mapa esquemático anterior. MapLibre necesita coordenadas geográficas,
así que se rehacen desde los ficheros originales de Overpass.

Fuente: OpenStreetMap (ODbL), relación "Estació d'Esquí Baqueira-Beret".
Salida: datos_internos/pistas.geojson y datos_internos/remontes.geojson
(entradas de panorama.py; no se publican)

Uso: .venv/bin/python -m construccion.pistas_geojson
"""
import json
import math
from pathlib import Path
from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
DIR_DATOS = RAIZ / "web" / "datos"

# Mismo filtro que en export_mapa.py: OSM trae alguna vía suelta lejos de la
# estación que no es de Baqueira.
LAT0, LON0 = 42.70, 0.965
RADIO = 0.075

COLOR = {
    "novice": "#3fa34d", "easy": "#1f6fd1", "intermediate": "#d1322f",
    "advanced": "#1a1a1a", "expert": "#1a1a1a", "freeride": "#e2862f",
}


def dentro(lat, lon):
    return (lat - LAT0) ** 2 + (lon - LON0) ** 2 <= RADIO ** 2


def convierte(fichero, tipo):
    elementos = json.loads((RAIZ / "datos_internos" / fichero).read_text())["elements"]
    rasgos, descartados = [], 0
    for e in elementos:
        geom = e.get("geometry") or []
        if len(geom) < 2:
            continue
        lat_m = sum(p["lat"] for p in geom) / len(geom)
        lon_m = sum(p["lon"] for p in geom) / len(geom)
        if not dentro(lat_m, lon_m):
            descartados += 1
            continue
        t = e.get("tags", {})
        props = {"nombre": t.get("name", ""), "tipo": tipo}
        if tipo == "pista":
            dif = t.get("piste:difficulty")
            props["dificultad"] = dif or "desconocida"
            props["color"] = COLOR.get(dif, "#8a8278")
        else:
            props["subtipo"] = t.get("aerialway", "")
        rasgos.append({
            "type": "Feature", "properties": props,
            "geometry": {"type": "LineString",
                         "coordinates": [[round(p["lon"], 6), round(p["lat"], 6)]
                                         for p in geom]},
        })
    return rasgos, descartados


def main():
    DIR_DATOS.mkdir(parents=True, exist_ok=True)
    for fichero, tipo, salida in (("osm_pistas_raw.json", "pista", "pistas.geojson"),
                                  ("osm_remontes_raw.json", "remonte", "remontes.geojson")):
        rasgos, fuera = convierte(fichero, tipo)
        destino = RAIZ / "datos_internos" / salida
        escribe_json(destino, {"type": "FeatureCollection", "features": rasgos},
                     separators=(",", ":"))
        con_nombre = sum(1 for r in rasgos if r["properties"]["nombre"])
        print(f"  {salida}: {len(rasgos)} líneas ({con_nombre} con nombre, "
              f"{fuera} fuera del dominio), {destino.stat().st_size/1024:.0f} KB")


if __name__ == "__main__":
    main()
