#!/usr/bin/env python3
"""Entradas geográficas de los dos panoramas de Formigal-Panticosa.

Lo mismo que `pistas_geojson.py` y `dem_lugares.py` hacen para Baqueira, para
cada escenario de `construccion/escenario.py` («formigal» y «panticosa»):

  datos_internos/formigal-panticosa/<escenario>/pistas.geojson
  datos_internos/formigal-panticosa/<escenario>/remontes.geojson
  datos_internos/formigal-panticosa/<escenario>/lugares.geojson

- Pistas y remontes: OpenStreetMap (ODbL), de los ficheros de Overpass
  versionados en `datos_internos/formigal-panticosa/`. Cada vía entra en el
  escenario cuyo ámbito (`escenario.AMBITO`) contiene su punto medio.
  Pistas: sólo `piste:type` downhill, connection, snow_park y playground. En
  OSM Formigal tiene además 195 vías de esquí de travesía (Baqueira, 2): no
  son pistas de la estación y taparían el dibujo.
- Bosque y edificios (`bosque.json`, `edificios.json`, mismo formato que
  `osm_paisaje.py`, para `relieve_render.py`), de las consultas a Overpass
  guardadas en `osm_bosque/` (cuatro trozos: la consulta entera daba 504) y
  `osm_edificios_*.json`. Como en Baqueira, sólo vías, no relaciones.
- Lugares: cimas y collados con nombre de OSM dentro de la caja de las
  pistas y remontes del escenario (más MARGEN_LUGARES), con la altitud del
  MDT05 (máximo local, como en Baqueira), las más altas. Fuera de esa caja
  alargaban el panorama en profundidad sin aportar: con todo el ámbito, el de
  Formigal pasaba de 1,59:1 a 1,19:1.

Uso: .venv/bin/python -m construccion.formigal_geo
"""
from __future__ import annotations

import json
from pathlib import Path

from construccion.dem_lugares import Dem
from construccion.escenario import AMBITO, FORMIGAL_INTERNOS, todos
from construccion.pistas_geojson import COLOR
from cota.escritura import escribe_json

PISTAS_SI = {"downhill", "connection", "snow_park", "playground"}
REMONTES_NO = {"zip_line", "station", "goods"}
CIMAS_POR_ESCENARIO = 6
MARGEN_LUGARES = 0.004          # grados (~400 m) alrededor de pistas y remontes
COLLADOS_POR_ESCENARIO = 2


def _ambito_de(lat: float, lon: float) -> str | None:
    for eid, (s, o, n, e) in AMBITO.items():
        if s <= lat <= n and o <= lon <= e:
            return eid
    return None


def _lineas(elementos, tipo):
    por_escenario: dict[str, list] = {eid: [] for eid in AMBITO}
    fuera = 0
    for el in elementos:
        geo = el.get("geometry") or []
        t = el.get("tags", {})
        if len(geo) < 2:
            continue
        if tipo == "pista" and t.get("piste:type") not in PISTAS_SI:
            continue
        if tipo == "remonte" and t.get("aerialway") in REMONTES_NO:
            continue
        eid = _ambito_de(sum(p["lat"] for p in geo) / len(geo),
                         sum(p["lon"] for p in geo) / len(geo))
        if eid is None:
            fuera += 1
            continue
        props = {"nombre": t.get("name", ""), "tipo": tipo}
        if tipo == "pista":
            dif = t.get("piste:difficulty")
            props["dificultad"] = dif or "desconocida"
            props["color"] = COLOR.get(dif, "#8a8278")
        else:
            props["subtipo"] = t.get("aerialway", "")
        por_escenario[eid].append({
            "type": "Feature", "properties": props,
            "geometry": {"type": "LineString",
                         "coordinates": [[round(p["lon"], 6), round(p["lat"], 6)]
                                         for p in geo]}})
    return por_escenario, fuera


def _caja(*colecciones) -> tuple[float, float, float, float]:
    pts = [c for col in colecciones for f in col for c in f["geometry"]["coordinates"]]
    return (min(p[1] for p in pts) - MARGEN_LUGARES, min(p[0] for p in pts) - MARGEN_LUGARES,
            max(p[1] for p in pts) + MARGEN_LUGARES, max(p[0] for p in pts) + MARGEN_LUGARES)


def _lugares(cimas, dem: Dem, cajas: dict[str, tuple]) -> dict[str, list]:
    por_escenario: dict[str, list] = {eid: [] for eid in AMBITO}
    for el in cimas:
        t = el.get("tags", {})
        eid = _ambito_de(el["lat"], el["lon"])
        if eid is None or not t.get("name"):
            continue
        s, o, n, e = cajas[eid]
        if not (s <= el["lat"] <= n and o <= el["lon"] <= e):
            continue
        tipo = "cima" if t.get("natural") == "peak" else "puerto"
        z = dem.cima_local(el["lat"], el["lon"]) if tipo == "cima" else dem.altura(el["lat"], el["lon"])
        if z is None or z <= 0:                  # al norte de la frontera el MDT05 vale 0
            continue
        por_escenario[eid].append({
            "type": "Feature",
            "properties": {"nombre": t["name"], "tipo": tipo, "ele": z,
                           "osm": f"node/{el['id']}",
                           "fuente_pos": "OpenStreetMap", "fuente_ele": "IGN MDT05"},
            "geometry": {"type": "Point", "coordinates": [el["lon"], el["lat"]]}})
    for eid, lista in por_escenario.items():
        cimas_ = sorted((f for f in lista if f["properties"]["tipo"] == "cima"),
                        key=lambda f: -f["properties"]["ele"])[:CIMAS_POR_ESCENARIO]
        collados = sorted((f for f in lista if f["properties"]["tipo"] == "puerto"),
                          key=lambda f: -f["properties"]["ele"])[:COLLADOS_POR_ESCENARIO]
        por_escenario[eid] = cimas_ + collados
    return por_escenario


def paisaje() -> None:
    """bosque.json y edificios.json comunes a los dos escenarios."""
    vistos, poligonos = set(), []
    for f in sorted((FORMIGAL_INTERNOS / "osm_bosque").glob("*.json")):
        for el in json.loads(f.read_text()).get("elements", []):
            geo = el.get("geometry")
            if el["id"] in vistos or not geo or len(geo) < 4:
                continue
            vistos.add(el["id"])
            poligonos.append([[round(q["lon"], 5), round(q["lat"], 5)] for q in geo])
    if poligonos:
        escribe_json(FORMIGAL_INTERNOS / "bosque.json",
                     {"fuente": "OpenStreetMap (ODbL)", "poligonos": poligonos},
                     separators=(",", ":"))
    puntos = []
    for f in sorted(FORMIGAL_INTERNOS.glob("osm_edificios_*.json")):
        for el in json.loads(f.read_text()).get("elements", []):
            if c := el.get("center"):
                puntos.append([round(c["lon"], 5), round(c["lat"], 5)])
    if puntos:
        escribe_json(FORMIGAL_INTERNOS / "edificios.json",
                     {"fuente": "OpenStreetMap (ODbL)", "puntos": puntos},
                     separators=(",", ":"))
    print(f"  paisaje: {len(poligonos)} polígonos de bosque, {len(puntos)} edificios")


def main() -> None:
    paisaje()
    leer = lambda n: json.loads((FORMIGAL_INTERNOS / n).read_text())["elements"]
    esc = todos()
    pistas, p_fuera = _lineas(leer("osm_pistas_raw.json"), "pista")
    remontes, r_fuera = _lineas(leer("osm_remontes_raw.json"), "remonte")
    if (FORMIGAL_INTERNOS / "osm_cimas_raw.json").exists():
        cajas = {eid: _caja(pistas[eid], remontes[eid]) for eid in AMBITO}
        lugares = _lugares(leer("osm_cimas_raw.json"), Dem(esc["formigal"].mosaico), cajas)
    else:
        print("  AVISO: falta osm_cimas_raw.json: los panoramas salen sin cimas")
        lugares = {eid: [] for eid in AMBITO}
    for eid in AMBITO:
        destino = esc[eid].internos
        destino.mkdir(parents=True, exist_ok=True)
        for nombre, rasgos in (("pistas", pistas[eid]), ("remontes", remontes[eid]),
                               ("lugares", lugares[eid])):
            escribe_json(destino / f"{nombre}.geojson",
                         {"type": "FeatureCollection", "features": rasgos},
                         separators=(",", ":"), ensure_ascii=False)
        print(f"  {eid:9s} {len(pistas[eid]):3d} pistas · {len(remontes[eid]):2d} remontes · "
              + ", ".join(f"{f['properties']['nombre']} {f['properties']['ele']} m"
                          for f in lugares[eid]))
    print(f"  fuera de los dos ámbitos: {p_fuera} pistas, {r_fuera} remontes")


if __name__ == "__main__":
    main()
