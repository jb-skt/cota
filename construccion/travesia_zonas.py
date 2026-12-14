#!/usr/bin/env python3
"""Salidas de Travesía: dónde se empieza y a qué cimas llevan sus itinerarios.

El buscador de Travesía (web/travesia.html) deja escribir un lugar («Beret»,
«Vielha») y lleva a esa zona con las cimas que salen de allí. Esas cimas no
se calculan por distancia: son las de los itinerarios reseñados en
camptocamp que pasan por la salida, tal como los guarda el grafo de
«Planifica tu travesía» (construccion/travesia_grafo.py).

Para cada salida (waypoint `access` de camptocamp): los itinerarios que la
tocan (con trazado GPS o sin él) y, de los nudos de esos itinerarios, las
cimas que Travesía enseña (`cima_travesia`), con cuántos itinerarios llegan a
cada una. Se guardan las salidas dentro del mapa de Travesía y las de fuera
que llevan a alguna de sus cimas.

Lo que NO dice: si la carretera está abierta en invierno ni si se puede
aparcar. La página lo advierte.

Entradas: web/datos/travesia_grafo.json y web/datos/travesia.json (la caja).
Uso: [COTA_TRAVESIA=tena] .venv/bin/python -m construccion.travesia_zonas [destino.json]
     (por defecto travesia_zonas.json en la carpeta de la zona;
     travesia_grafo lo llama al acabar)
"""
import json
import sys
from collections import defaultdict
from pathlib import Path

from construccion.travesia_zona import Z
from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
GRAFO = Z["web"] / "travesia_grafo.json"
TRAVESIA = Z["web"] / "travesia.json"
DESTINO = Z["web"] / "travesia_zonas.json"


def nudos_por_ruta(grafo):
    """{id de itinerario: nudos por los que pasa}, con trazado o sin él."""
    por_ruta = defaultdict(set)
    for t in grafo["tramos"]:
        por_ruta[t["ruta"]].update((t["desde"], t["hasta"]))
    for s in grafo.get("sin_trazado", []):
        por_ruta[s["ruta"]].update(x for x in (s.get("desde"), s.get("hasta"), *s.get("pasa_por", [])) if x)
    return por_ruta


def en_caja(n, caja):
    return caja["lat_min"] <= n["lat"] <= caja["lat_max"] and caja["lon_min"] <= n["lon"] <= caja["lon_max"]


def salidas_con_cimas(grafo, caja):
    """Cada salida con los itinerarios que la tocan y las cimas a las que llegan."""
    nudos = {n["id"]: n for n in grafo["nudos"]}
    por_ruta = nudos_por_ruta(grafo)
    salidas = []
    for n in grafo["nudos"]:
        if n["tipo"] != "salida":
            continue
        rutas = sorted(r for r, ids in por_ruta.items() if n["id"] in ids)
        cimas = defaultdict(int)
        for r in rutas:
            for k in por_ruta[r]:
                nombre = nudos.get(k, {}).get("cima_travesia")
                if nombre:
                    cimas[nombre] += 1
        if not en_caja(n, caja) and not cimas:
            continue
        salidas.append({
            "id": n["id"], "nombre": n["nombre"], "z": n["z"],
            "lat": round(n["lat"], 5), "lon": round(n["lon"], 5),
            "itinerarios": len(rutas),
            "cimas": [{"nombre": c, "itinerarios": k}
                      for c, k in sorted(cimas.items(), key=lambda x: (-x[1], x[0]))],
        })
    salidas.sort(key=lambda s: s["nombre"])
    return salidas


def main():
    destino = Path(sys.argv[1]) if len(sys.argv) > 1 else DESTINO
    grafo = json.loads(GRAFO.read_text())
    caja = json.loads(TRAVESIA.read_text())["caja"]
    salidas = salidas_con_cimas(grafo, caja)
    escribe_json(destino, {
        "fuente": "Salidas e itinerarios de camptocamp.org (CC BY-SA), del grafo de «Planifica tu travesía»",
        "nota": "Las cimas de cada salida son las de los itinerarios reseñados que pasan por ella. "
                "COTA no sabe si el acceso está abierto ni si se puede aparcar.",
        "salidas": salidas,
    }, separators=(",", ":"))
    con = sum(1 for s in salidas if s["cimas"])
    print(f"{len(salidas)} salidas ({con} con alguna cima de Travesía) → {destino}")


if __name__ == "__main__":
    main()
