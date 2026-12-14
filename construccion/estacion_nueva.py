#!/usr/bin/env python3
"""Estaciones añadidas el 2026-12-14: Grandvalira, Cerler y Astún-Candanchú.

Hace para cada una lo mismo que `estacion_sierra_nevada.py` para Sierra
Nevada (puntos de previsión y entradas del panorama), con una tabla por
estación en vez de un fichero por estación. Sierra Nevada no se toca.

- Remontes, pistas, cimas, bosque y edificios: OpenStreetMap
  (ODbL), bajados con `construccion/osm_estacion.py` y versionados en
  `datos_internos/<estación>/osm_*_raw.json`.
- Altitud: MDT05 del IGN en el nodo de la estación de remonte. El MDT05 cubre
  también Andorra (comprobado el 2026-12-13 contra las cimas con altitud en
  OSM: ver `comprueba_relieve`); al norte de la frontera francesa vale 0 y se
  guarda como «sin dato».
- Cada cota es una estación de remonte real: alta = la llegada más alta del
  sector, baja = la base más baja, media = la más cercana al punto medio.
- Sectores: los que publica la estación en su parte. El reparto de cada
  remonte de OSM está escrito a mano (`SECTOR_DE`) y comprobado contra la
  lista oficial; si un remonte de OSM no tiene sector, el script se para.
  Cada pista va al sector que más se repite entre los remontes más cercanos
  a su principio, su mitad y su final.

Salidas (no se publican): datos_internos/<estación>/{puntos,bosque,
edificios}.json y {pistas,remontes,lugares}.geojson

Astún y Candanchú van juntas (comparten forfait y un autobús lanzadera
gratuito las une), pero ningún remonte las une: la telecabina Astún-Candanchú
de OSM (way/1387991144) está sólo proyectada (`proposed=yes`) y se queda
fuera. Los remontes proyectados o en obras de OSM nunca entran: el script se
para si encuentra uno que no esté en `fuera`.

Cerler y Astún-Candanchú no publican sus sectores en un parte que COTA haya
leído: sus sectores son de COTA y llevan el nombre de un paraje o un remonte
real de OSM (se dice en `fuente_sectores`).

Uso: .venv/bin/python -m construccion.estacion_nueva grandvalira [cerler …]
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np

from construccion import dem_descarga
from construccion.dem_lugares import Dem
from construccion.pistas_geojson import COLOR
from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
PISTAS_SI = {"downhill", "connection", "snow_park", "playground"}
SIN_COTA = {"magic_carpet", "rope_tow", "zip_line", "goods", "station"}

ESTACIONES = {
    # ── Grandvalira ────────────────────────────────────────────────────────
    # Sectores y remontes: grandvalira.com/ca/estat-de-pistes, leído el
    # 2026-12-13 a las 11:09 (73 instalaciones en siete sectores). Peretol
    # (dos telesquís) va con Soldeu en COTA: dos remontes no dan tres cotas
    # distintas y la estación lo cuenta aparte sólo en el parte.
    "grandvalira": {
        "nombre": "Grandvalira",
        # Pistas y 8 km alrededor (horizonte de construccion/solar.py).
        "bbox_mdt": (42.44, 42.66, 1.48, 1.84),
        "nombres": {
            "encamp": "Encamp",
            "canillo": "Canillo",
            "tarter": "El Tarter",
            "soldeu": "Soldeu y Peretol",
            "grau-roig": "Grau Roig",
            "pas": "Pas de la Casa",
        },
        "sector_de": {
            # Encamp
            52172905: "encamp",     # Funicamp (tramo 1)
            1521957145: "encamp",   # Funicamp (tramo 2)
            48957257: "soldeu",     # TSD6 Pla de les Pedres (OSM: «… Encamp»): sale de Peretol
            52163683: "encamp",     # TSF4 Enradort
            52163739: "encamp",     # TSF4 Colibrí
            261583958: "encamp",    # TK Cortals
            271448756: "encamp",    # TK Cortals II
            751010281: "encamp",    # TK Cortals III
            # Canillo
            6563683: "canillo",     # Canillo (telecabina)
            52163710: "canillo",    # TSF4 Júnior Canillo
            52163704: "canillo",    # TSD4 Portella
            1228587486: "canillo",  # TSF4 Seig
            52163736: "canillo",    # TSF4 Clots
            143323575: "canillo",   # TK Encampadana
            261571997: "canillo",   # TK Forn
            261570609: "canillo",   # Tapís Tubbing
            261570612: "canillo",   # Tapís Jardí Forn
            # El Tarter
            52110420: "tarter",     # TC10 Tarter
            52110421: "tarter",     # TSD4 Tarter
            52171944: "tarter",     # TSF2 Riba
            261573063: "tarter",    # TK Riba
            52171943: "tarter",     # TSF4 Pi de Migdia
            48928229: "tarter",     # TSD6 Llosada
            52163714: "tarter",     # TK Llosada
            48928228: "tarter",     # TSD6 Tosa Espiolets
            52171940: "tarter",     # TK Font Roges
            1450694403: "tarter",   # TK Refugi
            261573292: "tarter",    # Tapís Jardí Riba
            261573057: "tarter",    # Tapís Escola Riba
            # Soldeu (y Peretol)
            6561468: "soldeu",      # Soldeu (telecabina)
            48928232: "soldeu",     # TSD6 Soldeu
            48928227: "soldeu",     # TSD6 Solana
            627105209: "soldeu",    # TSF4 Planell de la Font
            48928230: "soldeu",     # TSF4 Assaladors
            48928231: "soldeu",     # TSF4 Solanelles
            48957256: "soldeu",     # TSD6 Pla de les Pedres (OSM: «… Soldeu»)
            52171935: "soldeu",     # TK Espiolets
            48957258: "soldeu",     # TK Escola
            48928236: "soldeu",     # TK Bassots
            758157003: "soldeu",    # TK Gall de Bosc
            758578470: "soldeu",    # TLC Gall de Bosc
            143323580: "soldeu",    # TLC Solana
            261576607: "soldeu",    # Tapís Jardí Espiolets
            758157002: "soldeu",    # cinta sin nombre en Espiolets
            627107062: "soldeu",    # cinta sin nombre en Espiolets
            261577226: "soldeu",    # TK Peretol
            758795067: "soldeu",    # TK Bordes
            # Grau Roig
            48957247: "grau-roig",  # TSD4 Cubil
            48957249: "grau-roig",  # TSD6 Pic Blanc
            48957248: "grau-roig",  # TSD6 Coma Blanca
            52174960: "grau-roig",  # TSF4 Xavi
            52174956: "grau-roig",  # TSD4 Les Antenes
            48957246: "grau-roig",  # TSF4 Llac del Cubil
            143323576: "grau-roig", # TK Llac del Cubil
            52174958: "grau-roig",  # TK Montmalús
            52174959: "grau-roig",  # TK Clot
            52174952: "grau-roig",  # TK Coma III
            758152301: "grau-roig", # TK Moretó
            143428585: "grau-roig", # TK Pessons
            261581918: "grau-roig", # TK Pessons II
            758152303: "grau-roig", # TK Valira
            261581917: "grau-roig", # Tapís Jardí
            816758671: "grau-roig", # cinta sin nombre
            # Pas de la Casa
            52174946: "pas",        # TSD4 Pas de la Casa
            52174950: "pas",        # TSD6 Font Negre
            52174944: "pas",        # TSF4 Solana
            52174963: "pas",        # TSF4 Costa Rodona
            52174965: "pas",        # TSF2 Coll dels Isards
            748996375: "pas",       # TC10 Els Pioners
            749555979: "pas",       # TK Pic Negre
            758768522: "pas",       # TK Les Abelletes
            758577832: "pas",       # TLC Riberal
            261583308: "pas",       # Tapís Les Abelletes
            261583307: "pas",       # Tapís Les Abelletes
        },
        # En OSM pero no en la lista oficial del 2026-12-13.
        "fuera": {
            48928234: "TK Bosc (no está en la lista de la estación)",
            361307158: "Canaro (no está en la lista de la estación)",
            361512690: "Canaro 2 (no está en la lista de la estación)",
            749009669: "TK Pic Negre, trazado antiguo (disused)",
            88216631: "Dôme de la Mine (Francia, fuera de Grandvalira)",
        },
        "lugares": ("Port d'Envalira", "Pic d'Encampadana", "Tossa dels Espiolets",
                    "Pic Blanc", "Pessons"),
    },

    # ── Cerler ─────────────────────────────────────────────────────────────
    "cerler": {
        "nombre": "Cerler",
        "bbox_mdt": (42.47, 42.68, 0.42, 0.71),
        "fuente_sectores": ("Sectores de COTA por zonas de remontes, con el nombre del "
                            "núcleo o del paraje de OSM (construccion/estacion_nueva.py)"),
        "nombres": {
            "cerler": "Cerler",
            "gallinero": "Cogulla y Gallinero",
            "ampriu": "Ampriu y Castanesa",
        },
        "sector_de": {
            1503685096: "cerler",     # Telecabina Benasque-Cerler (acceso, sin cota)
            19138503: "cerler",       # El Molino: del pueblo a la cota 2000
            19138365: "cerler",       # Robellons
            27153750: "cerler",       # Puentet
            259643714: "cerler",      # Cinta Ansils
            27153584: "gallinero",    # Rincón del Cielo
            19138392: "gallinero",    # Cogulla
            19138537: "gallinero",    # Sarrau
            19200708: "gallinero",    # Gallinero
            259649617: "gallinero",   # Terrain Park
            259644183: "gallinero",   # Cinta Rabachol
            259644184: "gallinero",   # Cinta Caragol
            23322452: "ampriu",       # Ampriu
            24307927: "ampriu",       # Batisielles
            259653020: "ampriu",      # Ampriu I
            259653022: "ampriu",      # Ampriu II
            19138545: "ampriu",       # Basibé: de Ampriu a la cresta de Castanesa
            991503599: "ampriu",      # Castanesa
            259652027: "ampriu",      # Cinta Turberes
            259652028: "ampriu",      # Cinta Infantil
            1516572300: "ampriu",     # cinta sin nombre en Ampriu
        },
        # Sale de Benasque (~1.140 m), donde no se esquía: no da cota.
        "sin_cota": {1503685096},
        "fuera": {},
        # Para la nieve por zona: las cimas de cada lado del dominio.
        "lugares": ("Punta Gallinero", "La Cogulla", "Tuca de Baciver", "Pico Sarllé"),
    },
    # ── Astún-Candanchú ────────────────────────────────────────────────────
    "astun-candanchu": {
        "nombre": "Astún-Candanchú",
        "bbox_mdt": (42.70, 42.89, -0.65, -0.38),
        "fuente_sectores": ("Sectores de COTA: Candanchú en dos (La Tuca al oeste, El Tobazo "
                            "al este) y Astún en dos (La Raca y Sarrios-Truchas), con nombres "
                            "de parajes y remontes de OSM (construccion/estacion_nueva.py)"),
        "nombres": {
            "tuca": "Candanchú La Tuca",
            "tobazo": "Candanchú El Tobazo",
            "raca": "Astún La Raca",
            "sarrios": "Astún Sarrios y Truchas",
        },
        "sector_de": {
            # Candanchú, La Tuca y la base del pueblo
            198747237: "tuca",        # Tortiellas
            259141590: "tuca",        # Nido
            198748075: "tuca",        # Zapatilla
            259141622: "tuca",        # Tuca Blanca
            198748073: "tuca",        # Tuca
            198748074: "tuca",        # Rey Juan Carlos
            259141577: "tuca",        # Debutantes II
            259141574: "tuca",        # Debutantes I
            259141578: "tuca",        # Debutantes III
            198747235: "tuca",        # Príncipe de Asturias I
            198747233: "tuca",        # Príncipe de Asturias II
            259141598: "tuca",        # Pista Grande II
            259141596: "tuca",        # Pista Grande I
            259141610: "tuca",        # Slalom
            259141568: "tuca",        # Cinta 4
            259141567: "tuca",        # Cinta 2
            259141566: "tuca",        # Cinta 1
            # Candanchú, El Tobazo
            198747239: "tobazo",      # Puente
            259141561: "tobazo",      # Aralar
            198747242: "tobazo",      # Alto Aragón
            1236889112: "tobazo",     # Navarros
            198747243: "tobazo",      # Reina Sofía
            198747240: "tobazo",      # Tobazo
            1219503566: "tobazo",     # Cinta 3
            # Astún, La Raca y la base
            231104139: "raca",        # Manantiales
            198741405: "raca",        # Pastores
            1561316064: "raca",       # Balsas
            198741008: "raca",        # Cima Raca
            198741406: "raca",        # Slalom II
            198741407: "raca",        # Slalom I
            198741578: "raca",        # Prado Blanco II
            198741576: "raca",        # Prado Blanco I
            259929410: "raca",        # Cinta Anayet
            259929119: "raca",        # Cinta Collarada
            259928812: "raca",        # Cinta Ballón
            1074007005: "raca",       # cinta sin nombre
            # Astún, Sarrios y Truchas
            198741577: "sarrios",     # Truchas
            198741408: "sarrios",     # Águila
            259144824: "sarrios",     # Sarrios I
            259144825: "sarrios",     # Sarrios II
            198741701: "sarrios",     # Canal Roya
        },
        # Sólo proyectada (OSM proposed=yes, 2026-12-14): ni se dibuja ni la
        # usa el plan del día.
        "fuera": {1387991144: "Telecabina Astún-Candanchú (proyectada, OSM proposed=yes)"},
        "lugares": ("Tuca Blanca", "La Zapatilla", "Pico d'Astún", "Somport"),
    },
}


class Estacion:
    def __init__(self, eid: str):
        self.id = eid
        self.c = ESTACIONES[eid]
        self.dir = RAIZ / "datos_internos" / eid
        self.mosaico = RAIZ / "cache" / "dem" / f"mosaico_{eid}.npz"

    def lee(self, nombre: str) -> list[dict]:
        return json.loads((self.dir / f"osm_{nombre}_raw.json").read_text())["elements"]

    def guarda(self, nombre, rasgos) -> None:
        escribe_json(self.dir / f"{nombre}.geojson", {"type": "FeatureCollection", "features": rasgos},
                     separators=(",", ":"), ensure_ascii=False)


def _linea(el, props) -> dict:
    return {"type": "Feature", "properties": props,
            "geometry": {"type": "LineString",
                         "coordinates": [[round(p["lon"], 6), round(p["lat"], 6)]
                                         for p in el["geometry"]]}}


def relieve(est: Estacion) -> Dem:
    """El MDT05 de la estación. Lo que cae fuera de España y Andorra (Francia)
    el servicio lo devuelve a 0 m: se guarda como «sin dato» para que la
    frontera no sea un cortado de 2.000 m."""
    if not est.mosaico.exists():
        s, n, o, e = est.c["bbox_mdt"]
        dem_descarga.main(s, n, o, e, salida=est.mosaico.name)
    d = dict(np.load(est.mosaico))
    fuera = ~np.isnan(d["elev"]) & (d["elev"] <= 0)
    if fuera.any():
        d["elev"][fuera] = np.nan
        np.savez_compressed(est.mosaico, **d)
        print(f"  relieve: {int(fuera.sum())} celdas a 0 m pasan a «sin dato» (Francia)")
    return Dem(est.mosaico)


def comprueba_relieve(est: Estacion, dem: Dem) -> dict:
    """Cimas de OSM con altitud escrita frente al máximo del MDT05 a 120 m.
    No corrige nada: es la prueba de que el relieve vale en esta zona."""
    difs = []
    for el in est.lee("cimas"):
        t = el.get("tags", {})
        if t.get("natural") != "peak" or "ele" not in t:
            continue
        try:
            ele = float(t["ele"].replace(",", ".").split()[0])
        except ValueError:
            continue
        z = dem.cima_local(el["lat"], el["lon"])
        if z is not None and not math.isnan(z):
            difs.append((z - ele, t.get("name", "")))
    if not difs:
        return {"cimas": 0}
    d = np.array([x for x, _ in difs])
    res = {"cimas": len(d), "mediana_m": round(float(np.median(d)), 1),
           "media_abs_m": round(float(np.mean(np.abs(d))), 1),
           "a_20m_pct": round(float(np.mean(np.abs(d) <= 20) * 100), 1)}
    print(f"  relieve frente a OSM: {res}")
    for x, n in sorted(difs, key=lambda q: -abs(q[0]))[:3]:
        print(f"    peor: {n} {x:+.0f} m")
    return res


def remontes_y_puntos(est: Estacion, dem: Dem, prueba: dict) -> list[dict]:
    sector_de, fuera, nombres = est.c["sector_de"], est.c["fuera"], est.c["nombres"]
    rasgos, remontes = [], []
    vistos = set()
    for el in est.lee("remontes"):
        t, geo = el.get("tags", {}), el.get("geometry") or []
        if el["type"] != "way" or t.get("aerialway") == "station" or len(geo) < 2:
            continue
        vistos.add(el["id"])
        if el["id"] in fuera:
            continue
        if t.get("proposed") or t.get("construction") or "proposed:aerialway" in t:
            raise SystemExit(f"remonte proyectado o en obras: way/{el['id']} {t.get('name')}; "
                             "ponlo en «fuera» con el motivo")
        sector = sector_de.get(el["id"])
        if sector is None:
            raise SystemExit(f"remonte sin sector: way/{el['id']} {t.get('name')} {t.get('aerialway')}")
        rapido = t.get("aerialway:detachable") == "yes" or t.get("aerialway:occupancy") in ("6", "8", "10")
        nombre = t.get("name") or {"magic_carpet": "Cinta", "rope_tow": "Remonte de cuerda"}.get(t["aerialway"], "Remonte")
        rasgos.append(_linea(el, {"nombre": nombre, "tipo": "remonte", "subtipo": t["aerialway"],
                                  "sector": sector, **({"rapido": True} if rapido else {})}))
        if t["aerialway"] in SIN_COTA or el["id"] in est.c.get("sin_cota", ()):
            continue
        base, cima = sorted(({"lat": round(p["lat"], 5), "lon": round(p["lon"], 5),
                              "m": dem.altura(p["lat"], p["lon"])} for p in (geo[0], geo[-1])),
                            key=lambda q: q["m"])
        remontes.append({"osm": f"way/{el['id']}", "nombre": nombre, "tipo": t["aerialway"],
                         "sector": sector, "base": base, "cima": cima})
    if faltan := set(sector_de) - vistos:
        raise SystemExit(f"remontes de SECTOR_DE que ya no están en OSM: {sorted(faltan)}")
    est.guarda("remontes", rasgos)

    sectores = []
    for clave, nombre in nombres.items():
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
        print(f"  {nombre:18s} {baja['m']:5d} · {media['m']:5d} · {alta['m']:5d} m"
              f"  ({baja['ref']} / {media['ref']} / {alta['ref']})")
    escribe_json(est.dir / "puntos.json", {
        "estacion": est.id,
        "fuente_coordenadas": "OpenStreetMap (ODbL), estaciones de remonte",
        "fuente_altitud": "IGN MDT05 (CC BY 4.0), muestreado en el nodo de la estación",
        "fuente_sectores": est.c.get("fuente_sectores", "Sectores del parte de la estación; reparto "
                                     "de remontes de COTA (construccion/estacion_nueva.py → sector_de)"),
        "criterio": ("alta = la llegada más alta del sector; baja = la base más baja; "
                     "media = la estación más cercana al punto medio"),
        "relieve_frente_a_osm": prueba,
        "fuera": [f"way/{i} {n}" for i, n in est.c["fuera"].items()],
        "sectores": sectores, "remontes": remontes,
    }, ensure_ascii=False, indent=1)
    return remontes


def _dist_a_linea(lon, lat, coords, coslat) -> float:
    best = 1e9
    for (x0, y0), (x1, y1) in zip(coords, coords[1:]):
        ax, ay = (x0 - lon) * coslat, y0 - lat
        bx, by = (x1 - lon) * coslat, y1 - lat
        dx, dy = bx - ax, by - ay
        L = dx * dx + dy * dy
        u = 0.0 if L == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / L))
        best = min(best, math.hypot(ax + u * dx, ay + u * dy))
    return best


def pistas(est: Estacion) -> None:
    rem = json.loads((est.dir / "remontes.geojson").read_text())["features"]
    lineas = [(f["geometry"]["coordinates"], f["properties"]["sector"]) for f in rem]
    rasgos = []
    for el in est.lee("pistas"):
        t = el.get("tags", {})
        geo = el.get("geometry") or []
        if (el["type"] != "way" or t.get("piste:type") not in PISTAS_SI or "abandoned" in t
                or "disused" in t or len(geo) < 2):
            continue
        nombre, dif = t.get("name") or t.get("piste:name") or "", t.get("piste:difficulty")
        # Vota el remonte más cercano al principio, a la mitad y al final de
        # la pista; si los tres difieren, gana el del principio.
        coslat = math.cos(math.radians(geo[0]["lat"]))
        votos = {}
        for p in (geo[0], geo[len(geo) // 2], geo[-1]):
            _, s = min((_dist_a_linea(p["lon"], p["lat"], c, coslat), s) for c, s in lineas)
            votos[s] = votos.get(s, 0) + 1
        sector = max(votos, key=lambda s: votos[s])
        rasgos.append(_linea(el, {"nombre": nombre, "tipo": "pista",
                                  "dificultad": dif or "desconocida",
                                  "color": COLOR.get(dif, "#8a8278"), "sector": sector}))
    est.guarda("pistas", rasgos)
    print(f"  {len(rasgos)} tramos de pista, {len({r['properties']['nombre'] for r in rasgos} - {''})} con nombre")


def lugares(est: Estacion, dem: Dem) -> None:
    # Una zona por sector, en su cota media (pipeline/nieve.py), antes que
    # las cimas: la ficha del sector enseña la primera que encuentra.
    rasgos = [{"type": "Feature",
               "properties": {"nombre": s["nombre"], "tipo": "cota", "ele": c["m"], "sector": s["id"],
                              "osm": c["osm"], "fuente_pos": "OpenStreetMap (estación de remonte)",
                              "fuente_ele": "IGN MDT05"},
               "geometry": {"type": "Point", "coordinates": [c["lon"], c["lat"]]}}
              for s in json.loads((est.dir / "puntos.json").read_text())["sectores"]
              for c in (s["cotas"]["media"],)]
    quiero = est.c["lugares"]
    for el in est.lee("cimas"):
        t = el.get("tags", {})
        if t.get("name") not in quiero:
            continue
        cima = t.get("natural") == "peak"
        z = dem.cima_local(el["lat"], el["lon"]) if cima else dem.altura(el["lat"], el["lon"])
        rasgos.append({"type": "Feature",
                       "properties": {"nombre": t["name"], "tipo": "cima" if cima else "puerto", "ele": z,
                                      "osm": f"node/{el['id']}", "fuente_pos": "OpenStreetMap",
                                      "fuente_ele": "IGN MDT05"},
                       "geometry": {"type": "Point", "coordinates": [el["lon"], el["lat"]]}})
        print(f"  {t['name']}: {z} m (OSM {t.get('ele')})")
    est.guarda("lugares", rasgos)


def paisaje(est: Estacion) -> None:
    poligonos = [[[round(q["lon"], 5), round(q["lat"], 5)] for q in el["geometry"]]
                 for el in est.lee("bosque") if len(el.get("geometry") or []) >= 4]
    escribe_json(est.dir / "bosque.json", {"fuente": "OpenStreetMap (ODbL)", "poligonos": poligonos},
                 separators=(",", ":"))
    puntos = [[round(el["center"]["lon"], 5), round(el["center"]["lat"], 5)]
              for el in est.lee("edificios") if "center" in el]
    escribe_json(est.dir / "edificios.json", {"fuente": "OpenStreetMap (ODbL)", "puntos": puntos},
                 separators=(",", ":"))
    print(f"  paisaje: {len(poligonos)} polígonos de bosque, {len(puntos)} edificios")


def main(eid: str) -> None:
    est = Estacion(eid)
    print(f"{est.c['nombre']}:")
    dem = relieve(est)
    prueba = comprueba_relieve(est, dem)
    remontes_y_puntos(est, dem, prueba)
    pistas(est)
    lugares(est, dem)
    paisaje(est)


if __name__ == "__main__":
    for e in sys.argv[1:] or ESTACIONES:
        main(e)
