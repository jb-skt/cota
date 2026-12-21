#!/usr/bin/env python3
"""Qué zonas del boletín de aludes del Pirineo aragonés toca cada cima, cada
itinerario y cada tramo de Travesía y Planifica.

Los polígonos son los de EAWS, la asociación de los servicios europeos de
aludes (`ES-AR`, 20 zonas, vigentes desde 2026), los mismos con los que se
emite el boletín: https://gitlab.com/eaws/eaws-regions, CC0. Copia en
datos_internos/aludes_zonas_aragon.geojson.

Un valle no es una zona: las cimas del de Tena tocan ocho. Y muchas montañas
están justo en la divisoria entre dos, que el mismo día pueden tener grados
distintos. Por eso no se elige una: se guardan todas las que toca.
  - Cima: las que contienen la cumbre o quedan a menos de BORDE_M de ella, y
    aquellas donde cae algún punto de sus caras.
  - Itinerario o tramo: todas las que pisa el trazado.
Lo que cae en Francia o en el fondo de un valle sin zona no se asigna a la más
cercana: queda fuera y se guarda en qué proporción (`fuera_pct`).

Escribe el campo `aludes` en travesia.json y travesia_grafo.json de la zona.
`travesia` y `travesia_grafo` lo llaman al acabar; suelto, sólo cambia ese
campo y no hace falta el relieve:

  for z in tena benasque aragon; do
    COTA_TRAVESIA=$z .venv/bin/python -m construccion.travesia_aludes
  done
"""
from __future__ import annotations

import json
import math

from construccion.travesia_zona import RAIZ, Z
from cota.escritura import escribe_json

POLIGONOS = RAIZ / "datos_internos" / "aludes_zonas_aragon.geojson"
BORDE_M = 150      # convención COTA: la cumbre está «en la divisoria» de dos zonas
PASO_M = 100       # cada cuánto se mira un trazado
M_LAT = 110_574
FUENTE = "Boletín de aludes: AEMET y Gobierno de Aragón; zonas del boletín: EAWS (CC0)"


def carga() -> list[dict]:
    zonas = []
    for f in json.loads(POLIGONOS.read_text(encoding="utf-8"))["features"]:
        poligonos = f["geometry"]["coordinates"]
        lons, lats = zip(*(p for q in poligonos for p in q[0]))
        zonas.append({"id": f["properties"]["id"], "nombre": f["properties"]["nombre"], "poligonos": poligonos,
                      "caja": (min(lats), max(lats), min(lons), max(lons))})
    return zonas


def _dentro(lat, lon, anillo) -> bool:
    dentro = False
    for (x1, y1), (x2, y2) in zip(anillo, anillo[1:] + anillo[:1]):
        if (y1 > lat) != (y2 > lat) and lon < x1 + (lat - y1) * (x2 - x1) / (y2 - y1):
            dentro = not dentro
    return dentro


def contiene(zona, lat, lon) -> bool:
    a, b, c, d = zona["caja"]
    return a <= lat <= b and c <= lon <= d and any(
        _dentro(lat, lon, p[0]) and not any(_dentro(lat, lon, h) for h in p[1:])
        for p in zona["poligonos"])


def distancia(zona, lat, lon) -> float:
    """Metros hasta el borde de la zona."""
    m_lon = 111_320 * math.cos(math.radians(lat))
    mejor = math.inf
    for p in zona["poligonos"]:
        for anillo in p:
            for (x1, y1), (x2, y2) in zip(anillo, anillo[1:] + anillo[:1]):
                ax, ay = (x1 - lon) * m_lon, (y1 - lat) * M_LAT
                dx, dy = (x2 - x1) * m_lon, (y2 - y1) * M_LAT
                largo = dx * dx + dy * dy
                t = 0 if largo == 0 else max(0, min(1, -(ax * dx + ay * dy) / largo))
                mejor = min(mejor, math.hypot(ax + t * dx, ay + t * dy))
    return mejor


def densifica(linea) -> list[tuple[float, float]]:
    """Puntos (lat, lon) cada PASO_M como mucho."""
    fuera = [tuple(linea[0][:2])]
    for (a, b), (c, d) in zip((p[:2] for p in linea), (p[:2] for p in linea[1:])):
        largo = math.hypot((c - a) * M_LAT, (d - b) * 111_320 * math.cos(math.radians(a)))
        n = max(1, math.ceil(largo / PASO_M))
        fuera += [(a + (c - a) * k / n, b + (d - b) * k / n) for k in range(1, n + 1)]
    return fuera


def _resultado(zonas, ids, puntos_fuera, total) -> dict:
    return {"zonas": [{"id": z["id"], "nombre": z["nombre"]} for z in zonas if z["id"] in ids],
            "fuera_pct": round(100 * puntos_fuera / total) if total else 0}


def de_cima(zonas, cima) -> dict:
    cumbre = (cima["lat"], cima["lon"])
    ids = {z["id"] for z in zonas if contiene(z, *cumbre) or distancia(z, *cumbre) <= BORDE_M}
    puntos = [(m["lat"], m["lon"]) for c in cima["caras"] for m in c["muestras"]]
    fuera = 0
    for p in puntos:
        en = {z["id"] for z in zonas if contiene(z, *p)}
        ids |= en
        fuera += not en
    return _resultado(zonas, ids, fuera, len(puntos))


def de_trazado(zonas, lineas) -> dict:
    ids, fuera, total = set(), 0, 0
    for linea in lineas:
        for p in densifica(linea):
            en = {z["id"] for z in zonas if contiene(z, *p)}
            ids |= en
            fuera += not en
            total += 1
    return _resultado(zonas, ids, fuera, total)


def aplica_travesia(datos, zonas) -> dict:
    for c in datos["cimas"]:
        c["aludes"] = de_cima(zonas, c)
    for i in datos["itinerarios"]:
        i["aludes"] = de_trazado(zonas, i["lineas"])
    datos["fuentes"] = [FUENTE if f.startswith("Boletín de aludes:") else f for f in datos["fuentes"]]
    return datos


def aplica_grafo(datos, zonas) -> dict:
    for t in datos["tramos"]:
        t["aludes"] = de_trazado(zonas, [t["linea"]])
    return datos


def main() -> int:
    if Z["boletin"] != "aemet":
        print(f"{Z['nombre']}: su boletín no usa estas zonas")
        return 0
    zonas = carga()
    for nombre, aplica, opciones in (("travesia.json", aplica_travesia, {}),
                                     ("travesia_grafo.json", aplica_grafo, {"separators": (",", ":")})):
        ruta = Z["web"] / nombre
        if not ruta.exists():
            continue
        d = aplica(json.loads(ruta.read_text(encoding="utf-8")), zonas)
        escribe_json(ruta, d, **opciones)
        cosas = d.get("cimas") or d["tramos"]
        print(f"{Z['nombre']}, {nombre}: {sum(len(c['aludes']['zonas']) == 1 for c in cosas)} con una zona, "
              f"{sum(len(c['aludes']['zonas']) > 1 for c in cosas)} con varias, "
              f"{sum(not c['aludes']['zonas'] for c in cosas)} fuera, de {len(cosas)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
