#!/usr/bin/env python3
"""Picos, itinerarios de esquí y pueblos de OpenStreetMap para Travesía.

Lo mismo que se pidió a mano para la Val d'Aran el 2026-10-15 y el
2026-10-22 (datos_internos/travesia_osm.json), ahora como script para
cualquier zona de travesía (construccion/travesia_zona.py):

  · picos: natural=peak con nombre (y su `ele`, si lo tiene)
  · itinerarios: piste:type=skitour (vías y relaciones) y route=ski
  · pueblos: place=town|village|hamlet con nombre, sólo para ubicarse, y
    neighbourhood (la urbanización de Formigal es un barrio de Sallent)

Overpass se cae a menudo: la respuesta convertida se versiona en
datos_internos/ y travesia.py lee de ahí, nunca de la red.

Uso: COTA_TRAVESIA=tena .venv/bin/python -m construccion.travesia_osm
"""
import json
from datetime import datetime, timezone

from construccion.travesia_refugios import consulta_overpass
from construccion.travesia_zona import Z
from cota.escritura import escribe_json

DESTINO = Z["osm"]


def consulta(caja):
    s, n, o, e = caja
    q = f"""[out:json][timeout:120];
(
  node["natural"="peak"]["name"]({s},{o},{n},{e});
  way["piste:type"="skitour"]({s},{o},{n},{e});
  relation["piste:type"="skitour"]({s},{o},{n},{e});
  relation["route"="ski"]({s},{o},{n},{e});
  node["place"~"^(town|village|hamlet|neighbourhood)$"]["name"]({s},{o},{n},{e});
);
out geom tags;"""
    return consulta_overpass(q), q


def _lineas(el):
    if el["type"] == "way":
        return [[[round(p["lat"], 6), round(p["lon"], 6)] for p in el.get("geometry", [])]]
    return [[[round(p["lat"], 6), round(p["lon"], 6)] for p in m.get("geometry", [])]
            for m in el.get("members", []) if m.get("type") == "way" and m.get("geometry")]


def convierte(elementos):
    picos, itinerarios, pueblos = [], [], []
    for el in elementos:
        t = el.get("tags", {})
        if el["type"] == "node" and t.get("natural") == "peak":
            picos.append({"osm": el["id"], "nombre": t["name"], "ele": t.get("ele"),
                          "lat": el["lat"], "lon": el["lon"]})
        elif el["type"] == "node" and t.get("place"):
            pueblos.append({"osm": el["id"], "nombre": t["name"], "tipo": t["place"],
                            "lat": el["lat"], "lon": el["lon"]})
        else:
            lineas = [l for l in _lineas(el) if len(l) >= 2]
            if lineas:
                itinerarios.append({"osm": el["id"], "nombre": t.get("name"),
                                    "dificultad": t.get("piste:difficulty"), "lineas": lineas})
    # Orden estable: lo que se versiona no debe cambiar si OSM no cambia.
    picos.sort(key=lambda p: (p["nombre"], p["osm"]))
    pueblos.sort(key=lambda p: (p["nombre"], p["osm"]))
    itinerarios.sort(key=lambda i: i["osm"])
    # Dos picos con el mismo nombre: travesia.py los indexa por nombre; se
    # queda el más alto (el otro suele ser una antecima o un homónimo lejano).
    unicos = {}
    for p in picos:
        try:
            e = float(str(p["ele"]).replace(",", "."))
        except (TypeError, ValueError):
            e = -1
        if p["nombre"] not in unicos or e > unicos[p["nombre"]][0]:
            unicos[p["nombre"]] = (e, p)
    picos = [p for _, p in sorted(unicos.values(), key=lambda x: (x[1]["nombre"], x[1]["osm"]))]
    return picos, itinerarios, pueblos


def main():
    lat0, lat1, lon0, lon1 = Z["dem"]
    datos, q = consulta((lat0, lat1, lon0, lon1))
    picos, itinerarios, pueblos = convierte(datos["elements"])
    escribe_json(DESTINO, {
        "fuente": f"OpenStreetMap (ODbL) vía Overpass, {Z['nombre']}",
        "caja": [lat0, lat1, lon0, lon1],
        "consulta": q,
        "picos": picos, "itinerarios": itinerarios, "pueblos": pueblos,
        "generado_en": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    })
    print(f"{len(picos)} picos, {len(itinerarios)} itinerarios, {len(pueblos)} pueblos → {DESTINO}")


if __name__ == "__main__":
    main()
