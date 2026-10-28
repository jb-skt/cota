#!/usr/bin/env python3
"""Puntos de previsión de Formigal-Panticosa: sector, cota y su altitud real.

Segunda estación, fase 1 (docs/ROADMAP.md, paso 7): sólo lo que necesita el
motor para dar la previsión por sector y cota. Sin panorama, sin pistas y sin
plan del día.

Mismo criterio que Baqueira (`construccion/panorama.py`): cada cota es una
estación de remonte real, con sus coordenadas, nunca un promedio sin lugar.
Alta = la llegada más alta del sector, baja = la base más baja, media = la
estación cuya altitud queda más cerca del punto medio entre ambas.

- Remontes: OpenStreetMap (ODbL), consulta a Overpass guardada en
  `datos_internos/formigal-panticosa/osm_remontes_raw.json` (Overpass se cae a
  menudo; con el fichero versionado no hace falta volver a pedirlo).
- Altitud: MDT05 del IGN muestreado en el nodo de la estación de remonte
  (`construccion/dem_descarga.py`, mosaico propio de este ámbito), NO el `ele`
  de OSM, igual que en Baqueira.
- Sectores: los cinco valles que nombra la estación (Wikipedia, «Formigal
  Ski Resort», consultada el 2026-10-27: Tres Hombres (Sextas), Izas-Sarrios,
  Anayet, El Portalet y Panticosa). OSM no los tiene como áreas: el reparto de
  cada remonte a su valle es de COTA y va remonte a remonte en `SECTOR_DE`,
  con su identificador OSM, para que se pueda revisar.

Salida: `datos_internos/formigal-panticosa/puntos.json`, que lee
`cota/estaciones.py`.

Uso: .venv/bin/python -m construccion.estacion_formigal
"""
from __future__ import annotations

import json
import math
import ssl
import time
import urllib.parse
import urllib.request
from pathlib import Path

import certifi

from construccion import dem_descarga
from construccion.dem_lugares import Dem
from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
DIR = RAIZ / "datos_internos" / "formigal-panticosa"
CRUDO = DIR / "osm_remontes_raw.json"
DESTINO = DIR / "puntos.json"
MOSAICO = "mosaico_formigal-panticosa.npz"
CTX = ssl.create_default_context(cafile=certifi.where())

# Ámbito: los dos polígonos landuse=winter_sports de OSM («Estación de Esquí
# Aramón Formigal», way/27163365, y «… Aramón Panticosa», way/27163382) con
# margen. Al oeste llega a Astún (relation/3479356), que se descarta en
# SECTOR_DE: un remonte sin sector no entra.
BBOX = (42.68, -0.48, 42.84, -0.20)        # sur, oeste, norte, este
# El MDT llega 4 km más al sur: detrás de Panticosa, vista desde el pueblo,
# está la cresta de Peña Roya (42,68), que el panorama necesita entera.
BBOX_MDT = (42.64, -0.48, 42.84, -0.20)
ESPEJOS = [
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
CONSULTA = """[out:json][timeout:180];
way["aerialway"]({s},{o},{n},{e});
out tags geom;"""

NOMBRES = {
    "sextas": "Sextas · Tres Hombres",
    "izas": "Izas-Sarrios",
    "anayet": "Anayet",
    "portalet": "Portalet",
    "panticosa": "Panticosa",
}

# Remonte de OSM (way) → valle. Revisado sobre el mapa de OSM el 2026-10-27
# con los parajes de OSM de cada valle (El Cantal, Los Sarrios, La Lanuza,
# Pico Royo, el Paco de Culivillas, El Batallero, Frontera del Portalet,
# Petrosos, El Fonil, Selva Verde). Las cintas (magic_carpet) no cuentan: son
# zonas de debutantes junto a una base que ya está por un telesilla.
SECTOR_DE = {
    # Sextas: del núcleo de Formigal (~1.500 m) a las crestas de Tres Hombres
    37898416: "sextas",     # TSD Sallent
    32515060: "sextas",     # Furco
    22552226: "sextas",     # Crestas
    22952034: "sextas",     # Tramacastilla
    1131034253: "sextas",   # Tramacastilla (tramo)
    1131034254: "sextas",   # Tramacastilla (tramo)
    # Izas-Sarrios: el núcleo de El Cantal y el valle de Izas
    22552461: "izas",       # Cantal
    22552830: "izas",       # Collado (de El Cantal al collado de Anayet)
    22952031: "izas",       # Sarrios
    895734470: "izas",      # Lanuza
    32514271: "izas",       # Telesquí Cubilares
    22560358: "izas",       # Escarra
    22821087: "izas",       # Huegas
    991481068: "izas",      # Pico Royo
    # Anayet
    22555292: "anayet",     # Anayet
    22555892: "anayet",     # Garmet
    28458963: "anayet",     # Culivillas
    # Portalet
    22556232: "portalet",   # Batallero
    22560208: "portalet",   # Espelunciecha
    405475161: "portalet",  # Ratrack
    # Panticosa
    23494302: "panticosa",  # Telecabina Panticosa
    23494306: "panticosa",  # Petrosos
    23494325: "panticosa",  # Fobas
    23494326: "panticosa",  # Fobas II
    23494330: "panticosa",  # Mandilar
    23494347: "panticosa",  # Sabocos
    23494348: "panticosa",  # Javier Escartín
    23494349: "panticosa",  # Corona de Aragón
    23494350: "panticosa",  # O'Fonil
    23494351: "panticosa",  # Ibón de Sabocos
}
NO_CUENTAN = {"magic_carpet", "zip_line", "station", "goods"}


def consulta_overpass() -> dict:
    if CRUDO.exists():
        print(f"  remontes: {CRUDO.relative_to(RAIZ)} (versionado)")
        return json.loads(CRUDO.read_text())
    s, o, n, e = BBOX
    cuerpo = urllib.parse.urlencode({"data": CONSULTA.format(s=s, o=o, n=n, e=e)}).encode()
    for espejo in ESPEJOS:
        try:
            print(f"  remontes: pidiendo a {urllib.parse.urlparse(espejo).netloc}…")
            pet = urllib.request.Request(espejo, data=cuerpo,
                                         headers={"User-Agent": "cota/0.2"})
            with urllib.request.urlopen(pet, timeout=240, context=CTX) as r:
                doc = json.loads(r.read())
            escribe_json(CRUDO, doc, marca=False)
            return doc
        except Exception as err:          # noqa: BLE001 - se prueba el siguiente
            print(f"    falló: {err}")
            time.sleep(4)
    raise SystemExit("ningún espejo de Overpass respondió")


def main() -> None:
    DIR.mkdir(parents=True, exist_ok=True)
    doc = consulta_overpass()
    if not (RAIZ / "cache" / "dem" / MOSAICO).exists():
        s, o, n, e = BBOX_MDT
        dem_descarga.main(s, n, o, e, salida=MOSAICO)
    dem = Dem(RAIZ / "cache" / "dem" / MOSAICO)

    remontes, sin_sector = [], []
    for el in doc["elements"]:
        t = el.get("tags", {})
        geo = el.get("geometry") or []
        if t.get("aerialway") in NO_CUENTAN or len(geo) < 2:
            continue
        sector = SECTOR_DE.get(el["id"])
        if sector is None:
            sin_sector.append(f"way/{el['id']} {t.get('aerialway')} {t.get('name')}")
            continue
        extremos = []
        for nodo in (geo[0], geo[-1]):
            z = dem.altura(nodo["lat"], nodo["lon"])
            # Al otro lado de la frontera el MDT05 no tiene dato y vale 0.
            if z is None or not math.isfinite(z) or z <= 0:
                raise SystemExit(f"way/{el['id']} {t.get('name')}: el MDT05 no "
                                 f"tiene altitud en {nodo['lat']},{nodo['lon']}")
            extremos.append({"lat": round(nodo["lat"], 5), "lon": round(nodo["lon"], 5),
                             "m": z})
        base, cima = sorted(extremos, key=lambda q: q["m"])
        remontes.append({"osm": f"way/{el['id']}", "nombre": t.get("name") or "sin nombre",
                         "tipo": t.get("aerialway"), "sector": sector,
                         "ele_osm": t.get("ele"), "base": base, "cima": cima})
    faltan = set(SECTOR_DE) - {int(r["osm"].split("/")[1]) for r in remontes}
    if faltan:
        raise SystemExit(f"remontes de SECTOR_DE que ya no están en OSM: {sorted(faltan)}")

    sectores = []
    for clave, nombre in NOMBRES.items():
        puntos = []
        for r in remontes:
            if r["sector"] != clave:
                continue
            puntos.append({**r["cima"], "ref": f"{r['nombre']} · llegada", "osm": r["osm"]})
            puntos.append({**r["base"], "ref": f"{r['nombre']} · base", "osm": r["osm"]})
        alta = max(puntos, key=lambda q: q["m"])
        baja = min(puntos, key=lambda q: q["m"])
        objetivo = (alta["m"] + baja["m"]) / 2
        media = min((q for q in puntos if q is not alta and q is not baja),
                    key=lambda q: abs(q["m"] - objetivo), default=alta)
        sectores.append({"id": clave, "nombre": nombre,
                         "remontes": sum(r["sector"] == clave for r in remontes),
                         "cotas": {"alta": alta, "media": media, "baja": baja}})
        print(f"  {nombre:22s} {baja['m']:5d} · {media['m']:5d} · {alta['m']:5d} m"
              f"  ({baja['ref']} / {media['ref']} / {alta['ref']})")

    escribe_json(DESTINO, {
        "estacion": "formigal-panticosa",
        "fuente_coordenadas": "OpenStreetMap (ODbL), estaciones de remonte",
        "fuente_altitud": "IGN MDT05 (CC BY 4.0), muestreado en el nodo de la estación",
        "fuente_sectores": ("Wikipedia, «Formigal Ski Resort» (2026-10-27): los cinco "
                            "valles; reparto de remontes de COTA (construccion/"
                            "estacion_formigal.py → SECTOR_DE)"),
        "criterio": ("alta = la llegada más alta del sector; baja = la base más baja; "
                     "media = la estación más cercana al punto medio"),
        "fuera": sin_sector,
        "sectores": sectores,
        "remontes": remontes,
    }, ensure_ascii=False, indent=1)
    print(f"Guardado {DESTINO.relative_to(RAIZ)}: {len(sectores)} sectores, "
          f"{len(remontes)} remontes; fuera de la estación: {len(sin_sector)}")
    for x in sin_sector:
        print(f"    fuera: {x}")


if __name__ == "__main__":
    main()
