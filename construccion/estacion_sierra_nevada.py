#!/usr/bin/env python3
"""Sierra Nevada (Granada): puntos de previsión y entradas del panorama.

Tercera estación. Junta en un fichero lo que Formigal reparte entre
`estacion_formigal.py` (las cotas) y `formigal_geo.py` (pistas, remontes,
cimas, bosque y edificios), porque aquí hay un solo panorama.

- Remontes, pistas, cimas, bosque, edificios y aparcamientos: OpenStreetMap
  (ODbL), consultas a Overpass del 2026-12-07 versionadas en
  `datos_internos/sierra-nevada/`. Ese mismo día OSM ya tenía los dos
  telesquís El Puente y la segunda alfombra Dauro.
- Altitud: MDT05 del IGN en el nodo de la estación de remonte, como en
  Baqueira y Formigal. Cada cota es una estación de remonte real: alta = la
  llegada más alta del sector, baja = la base más baja, media = la más
  cercana al punto medio.
- Sectores: las zonas con las que la estación publica su parte (Veleta,
  Laguna, Borreguiles, Loma Dílar, Parador y Río; sierranevada.es, «Parte de
  nieve», mirado el 2026-12-07). Parador y Río van juntas en COTA: son las dos
  bajadas a Pradollano y en Río sólo hay un telesilla, que no da tres cotas.
  La zona de cada PISTA es la de esa página (`ZONA_DE_PISTA`); la de cada
  remonte es de COTA (`SECTOR_DE`), por las pistas a las que da servicio.

Salidas (no se publican): datos_internos/sierra-nevada/{puntos,bosque,
edificios}.json y {pistas,remontes,lugares}.geojson

Uso: .venv/bin/python -m construccion.estacion_sierra_nevada
"""
from __future__ import annotations

import json
import math
import unicodedata
from pathlib import Path

from construccion import dem_descarga
from construccion.dem_lugares import Dem
from construccion.pistas_geojson import COLOR
from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
DIR = RAIZ / "datos_internos" / "sierra-nevada"
MOSAICO = RAIZ / "cache" / "dem" / "mosaico_sierra-nevada.npz"
# Pistas y 8 km alrededor: lo que mira el horizonte de construccion/solar.py.
BBOX_MDT = (36.98, 37.18, -3.52, -3.24)          # sur, norte, oeste, este

NOMBRES = {
    "laguna": "Laguna",
    "dilar": "Loma Dílar",
    "borreguiles": "Borreguiles",
    "veleta": "Veleta",
    "parador": "Parador y Río",
}

# Remonte de OSM (way) → sector. Las alfombras no dan cota: son zonas de
# debutantes junto a una base que ya está por un telesilla.
SECTOR_DE = {
    140608492: "veleta",        # Stadium: sube de Cauchiles a las Águilas
    140608502: "veleta",        # Veleta
    140608507: "veleta",        # Zayas, el más alto
    147147438: "laguna",        # Laguna
    147148042: "laguna",        # Dílar: de la Laguna a la Loma
    140608496: "borreguiles",   # Borreguiles I
    140608497: "borreguiles",   # Emile Allais
    140608505: "borreguiles",   # Alhambra
    147065675: "borreguiles",   # Alfombra Borreguiles
    147065676: "borreguiles",   # Alfombra Dauro
    1590814118: "borreguiles",  # Alfombra Dauro II
    664799176: "borreguiles",   # Alfombra El Bosque
    140616287: "dilar",         # Monachil
    147065683: "dilar",         # Emilio Reyes
    147065687: "dilar",         # Loma Dílar
    251023018: "dilar",         # Montebajo
    1590808341: "dilar",        # El Puente I
    1590808326: "dilar",        # El Puente II
    140608490: "parador",       # Al-Ándalus: de Pradollano a Borreguiles
    140614269: "parador",       # Telecabina Borreguiles
    140616286: "parador",       # Virgen de las Nieves
    140670411: "parador",       # Parador I
    140670413: "parador",       # Jara
}
# En OSM pero no en la lista de remontes de la estación (23, 2026-12-07).
FUERA = {251023073: "Alfombra Maitena", 259250345: "Alfombra Mirlo Blanco (actividades)"}

# Zona de cada pista en el parte de la estación, por su nombre de OSM sin
# acentos. Las que no están (enlaces, tramos sin nombre) van al sector del
# remonte más cercano.
ZONA_DE_PISTA = {
    "veleta": """aguila|lastron|descenso damas|descenso hombres|tubo del veleta|panoramica 1|cordon|tobogan""",
    "laguna": """dorada|puerta laguna|trucha|cuesta de las artesillas|pala de las artesillas|w|lagunillos|
        olimpica|sociedad de la nieve|los bancos|las cornisas|fraile|las campanas|monaguillo|mottaret|
        carnero|henry|collado alto|carril del collado|collado de la laguna|solana""",
    "borreguiles": """collado a borreguiles|panoramica 2|diagonal de san juan|diagonal de cauchiles|
        espolon de la alcazaba|granados|morillas|variante morillas|zacatin|rebeco|torrecillas|ardilla|
        termopilas|la playa|pala de entrenamiento|la laja|chotacabras|zorro|penones|tubo de borreguiles|
        la peseta|diagonal balsa|perdiz|amapola|paralelo|principiantes 1|principiantes 2|principiantes 3|
        principiantes 4|principiantes 5|principiantes 6|principiantes 7|principiantes 8|el bosque|slalom|
        enlace|pinata 1|pinata 2|la pena""",
    "parador": """divisoria|pandereta|maria jose rienda|variante de rienda|universiada|sol y nieve|escape|
        ventisquero cauchiles|sol y sombra|paco fernandez ochoa|variante de paco|copa del mundo|edelweiss|
        la directa|puerta elvira|puerta monaita|arco de las pesas|puerta de fajalauza|ribera del genil|
        levante|maribel|zaragatillo|el rio|ramal de jara|burladero""",
    "dilar": """visera|trampolin|cecilio|loma dilar|poniente|radiotelescopio|los topos|zaharena|
        vuelta a zaharena|penon del dilar|piornos|violetas|prado de las monjas|cantera|montebajo|villen|
        monachil|tropical|vibora|boulevard|genciana|estrella de las nieves|fuente del tesoro|
        tubo del enebro|el paso|neveros|el puente|manzanilla|cascajar|morenita|diploma|mirador|
        variante el puente|ski cross""",
}
PISTAS_SI = {"downhill", "connection", "snow_park", "playground"}
# Cimas y collados que se rotulan. Por altura saldrían seis puntas de la
# cresta del Veleta, una encima de otra.
LUGARES = ("Pico del Veleta", "Tajos de la Virgen", "Mojón del Trigo",
           "Collado de la Laguna de las Yeguas")


def _llano(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s.lower()) if not unicodedata.combining(c))


def _zonas() -> dict[str, str]:
    return {n.strip(): z for z, txt in ZONA_DE_PISTA.items() for n in txt.split("|")}


def _lee(nombre: str) -> list[dict]:
    return json.loads((DIR / f"osm_{nombre}_raw.json").read_text())["elements"]


def _linea(el, props) -> dict:
    return {"type": "Feature", "properties": props,
            "geometry": {"type": "LineString",
                         "coordinates": [[round(p["lon"], 6), round(p["lat"], 6)]
                                         for p in el["geometry"]]}}


def _guarda(nombre, rasgos) -> None:
    escribe_json(DIR / f"{nombre}.geojson", {"type": "FeatureCollection", "features": rasgos},
                 separators=(",", ":"), ensure_ascii=False)


def remontes_y_puntos(dem: Dem) -> list[dict]:
    rasgos, remontes = [], []
    for el in _lee("remontes"):
        t, geo = el["tags"], el["geometry"]
        if el["id"] in FUERA:
            continue
        sector = SECTOR_DE.get(el["id"])
        if sector is None:
            raise SystemExit(f"remonte sin sector: way/{el['id']} {t.get('name')}")
        # Desembragable: los de seis plazas, las telecabinas y lo que diga OSM.
        rapido = t.get("aerialway:detachable") == "yes" or t.get("aerialway:occupancy") == "6"
        rasgos.append(_linea(el, {"nombre": t["name"], "tipo": "remonte", "subtipo": t["aerialway"],
                                  "sector": sector, **({"rapido": True} if rapido else {})}))
        if t["aerialway"] == "magic_carpet":
            continue
        base, cima = sorted(({"lat": round(p["lat"], 5), "lon": round(p["lon"], 5),
                              "m": dem.altura(p["lat"], p["lon"])} for p in (geo[0], geo[-1])),
                            key=lambda q: q["m"])
        remontes.append({"osm": f"way/{el['id']}", "nombre": t["name"], "tipo": t["aerialway"],
                         "sector": sector, "base": base, "cima": cima})
    faltan = set(SECTOR_DE) - {el["id"] for el in _lee("remontes")}
    if faltan:
        raise SystemExit(f"remontes de SECTOR_DE que ya no están en OSM: {sorted(faltan)}")
    _guarda("remontes", rasgos)

    sectores = []
    for clave, nombre in NOMBRES.items():
        puntos = [{**r[k], "ref": f"{r['nombre']} · {que}", "osm": r["osm"]}
                  for r in remontes if r["sector"] == clave
                  for k, que in (("cima", "llegada"), ("base", "base"))]
        alta, baja = max(puntos, key=lambda q: q["m"]), min(puntos, key=lambda q: q["m"])
        objetivo = (alta["m"] + baja["m"]) / 2
        media = min((q for q in puntos if q is not alta and q is not baja),
                    key=lambda q: abs(q["m"] - objetivo))
        sectores.append({"id": clave, "nombre": nombre,
                         "remontes": sum(r["sector"] == clave for r in remontes),
                         "cotas": {"alta": alta, "media": media, "baja": baja}})
        print(f"  {nombre:14s} {baja['m']:5d} · {media['m']:5d} · {alta['m']:5d} m"
              f"  ({baja['ref']} / {media['ref']} / {alta['ref']})")
    escribe_json(DIR / "puntos.json", {
        "estacion": "sierra-nevada",
        "fuente_coordenadas": "OpenStreetMap (ODbL), estaciones de remonte",
        "fuente_altitud": "IGN MDT05 (CC BY 4.0), muestreado en el nodo de la estación",
        "fuente_sectores": ("Zonas del parte de la estación (sierranevada.es, 2026-12-07); reparto "
                            "de remontes de COTA (construccion/estacion_sierra_nevada.py → SECTOR_DE)"),
        "criterio": ("alta = la llegada más alta del sector; baja = la base más baja; "
                     "media = la estación más cercana al punto medio"),
        "fuera": [f"way/{i} {n}" for i, n in FUERA.items()],
        "sectores": sectores, "remontes": remontes,
    }, ensure_ascii=False, indent=1)
    return remontes


def pistas(remontes) -> None:
    zonas, usadas, rasgos = _zonas(), set(), []
    for el in _lee("pistas"):
        t = el.get("tags", {})
        if (el["type"] != "way" or t.get("piste:type") not in PISTAS_SI or "abandoned" in t
                or len(el.get("geometry") or []) < 2):
            continue
        nombre, dif = t.get("name", ""), t.get("piste:difficulty")
        sector = zonas.get(_llano(nombre))
        if sector:
            usadas.add(_llano(nombre))
        else:
            la = sum(p["lat"] for p in el["geometry"]) / len(el["geometry"])
            lo = sum(p["lon"] for p in el["geometry"]) / len(el["geometry"])
            sector = min(((math.hypot((q["lon"] - lo) * math.cos(math.radians(la)), q["lat"] - la), r["sector"])
                          for r in remontes for q in (r["base"], r["cima"])))[1]
            if nombre:
                print(f"    sin zona en el parte: {nombre} → {sector}")
        # «Enlace» no es el nombre de una pista.
        rasgos.append(_linea(el, {"nombre": "" if nombre == "Enlace" else nombre, "tipo": "pista",
                                  "dificultad": dif or "desconocida",
                                  "color": COLOR.get(dif, "#8a8278"), "sector": sector}))
    if sobran := set(zonas) - usadas:
        raise SystemExit(f"pistas de ZONA_DE_PISTA que no están en OSM: {sorted(sobran)}")
    _guarda("pistas", rasgos)
    print(f"  {len(rasgos)} tramos de pista, {len({r['properties']['nombre'] for r in rasgos} - {''})} con nombre")


def lugares(dem: Dem) -> None:
    # Una zona por sector, en su cota media: ahí se estima el estado de la
    # nieve (pipeline/nieve.py). Van antes que las cimas porque la ficha del
    # sector enseña la primera zona que encuentra, y se esquía en la pista, no
    # en el pico. `tipo: cota` no se rotula en el mapa.
    rasgos = [{"type": "Feature",
               "properties": {"nombre": s["nombre"], "tipo": "cota", "ele": c["m"], "sector": s["id"],
                              "osm": c["osm"], "fuente_pos": "OpenStreetMap (estación de remonte)",
                              "fuente_ele": "IGN MDT05"},
               "geometry": {"type": "Point", "coordinates": [c["lon"], c["lat"]]}}
              for s in json.loads((DIR / "puntos.json").read_text())["sectores"]
              for c in (s["cotas"]["media"],)]
    for el in _lee("cimas"):
        t = el["tags"]
        if t["name"] not in LUGARES:
            continue
        cima = t.get("natural") == "peak"
        z = dem.cima_local(el["lat"], el["lon"]) if cima else dem.altura(el["lat"], el["lon"])
        rasgos.append({"type": "Feature",
                       "properties": {"nombre": t["name"], "tipo": "cima" if cima else "puerto", "ele": z,
                                      "osm": f"node/{el['id']}", "fuente_pos": "OpenStreetMap",
                                      "fuente_ele": "IGN MDT05"},
                       "geometry": {"type": "Point", "coordinates": [el["lon"], el["lat"]]}})
        print(f"  {t['name']}: {z} m (OSM {t.get('ele')})")
    _guarda("lugares", rasgos)


def paisaje() -> None:
    poligonos = [[[round(q["lon"], 5), round(q["lat"], 5)] for q in el["geometry"]]
                 for el in _lee("bosque") if len(el.get("geometry") or []) >= 4]
    escribe_json(DIR / "bosque.json", {"fuente": "OpenStreetMap (ODbL)", "poligonos": poligonos},
                 separators=(",", ":"))
    puntos = [[round(el["center"]["lon"], 5), round(el["center"]["lat"], 5)] for el in _lee("edificios")]
    escribe_json(DIR / "edificios.json", {"fuente": "OpenStreetMap (ODbL)", "puntos": puntos},
                 separators=(",", ":"))
    print(f"  paisaje: {len(poligonos)} polígonos de bosque, {len(puntos)} edificios")


def main() -> None:
    if not MOSAICO.exists():
        s, n, o, e = BBOX_MDT
        dem_descarga.main(s, n, o, e, salida=MOSAICO.name)
    dem = Dem(MOSAICO)
    pistas(remontes_y_puntos(dem))
    lugares(dem)
    paisaje()


if __name__ == "__main__":
    main()
