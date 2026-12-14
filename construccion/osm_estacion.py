#!/usr/bin/env python3
"""Entradas de OpenStreetMap de una estación nueva, en una sola pasada.

Sierra Nevada se bajó con consultas sueltas el 2026-12-07; desde el
2026-12-13 (Grandvalira, Cerler, Astún y Candanchú) las mismas consultas viven
aquí. Cada fichero queda versionado en `datos_internos/<estación>/osm_*_raw.json`
porque Overpass se cae a menudo (R-01); si el fichero ya existe no se pide.

Uso: .venv/bin/python -m construccion.osm_estacion grandvalira [cerler …]
"""
from __future__ import annotations

import json
import ssl
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

import certifi

from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
CTX = ssl.create_default_context(cafile=certifi.where())
# overpass-api.de tiene vetadas las consultas de este equipo desde 2026-12
# («permanently banned»): no se le pide nada.
ESPEJOS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

# sur, oeste, norte, este: el dominio esquiable con un margen de ~1 km.
BBOX = {
    # De Encamp (oeste) a Pas de la Casa (este); de Grau Roig (sur) a Soldeu
    # y El Tarter (norte).
    "grandvalira": (42.505, 1.555, 42.605, 1.775),
    # Cerler, Ampriu y la cara norte del Gallinero.
    "cerler": (42.525, 0.505, 42.605, 0.625),
    # Astún-Candanchú: una sola estación desde la telecabina que las une
    # (way/1387991144). Lo versionado se pidió el 2026-12-14 en dos cajas,
    # Astún (42.795, −0.525, 42.830, −0.480) y Candanchú (42.765, −0.560,
    # 42.805, −0.510), y se juntó sin repetidos; esta es la que las cubre.
    "astun-candanchu": (42.765, -0.560, 42.830, -0.480),
}

CONSULTAS = {
    "remontes": 'way["aerialway"]({b});\nout tags geom;',
    "pistas": 'way["piste:type"]({b});\nout tags geom;',
    "cimas": '(node["natural"~"^(peak|saddle)$"]["name"]({b});'
             'node["mountain_pass"="yes"]["name"]({b}););\nout body;',
    "bosque": '(way["landuse"="forest"]({b});way["natural"="wood"]({b}););\nout geom;',
    "edificios": 'way["building"]({b});\nout center;',
    "aparcamientos": 'nwr["amenity"="parking"]({b});\nout tags center;',
}


def pide(texto: str) -> dict:
    cuerpo = urllib.parse.urlencode({"data": "[out:json][timeout:240];\n" + texto}).encode()
    for espejo in ESPEJOS * 8:
        try:
            pet = urllib.request.Request(espejo, data=cuerpo, headers={"User-Agent": "cota/0.2"})
            with urllib.request.urlopen(pet, timeout=300, context=CTX) as r:
                doc = json.loads(r.read())
            if "elements" not in doc:
                raise RuntimeError(f"respuesta sin elementos: {str(doc)[:200]}")
            return doc
        except Exception as err:          # noqa: BLE001 - se prueba el siguiente
            print(f"    {urllib.parse.urlparse(espejo).netloc} falló: {err}")
            time.sleep(20)
    raise SystemExit("ningún espejo de Overpass respondió")


def main(estacion: str) -> None:
    s, o, n, e = BBOX[estacion]
    caja = f"{s},{o},{n},{e}"
    destino = RAIZ / "datos_internos" / estacion
    destino.mkdir(parents=True, exist_ok=True)
    for nombre, texto in CONSULTAS.items():
        f = destino / f"osm_{nombre}_raw.json"
        if f.exists():
            print(f"  {estacion} {nombre}: versionado")
            continue
        doc = pide(texto.format(b=caja))
        escribe_json(f, doc, marca=False, separators=(",", ":"), ensure_ascii=False)
        print(f"  {estacion} {nombre}: {len(doc['elements'])} elementos")
        time.sleep(3)


if __name__ == "__main__":
    for est in sys.argv[1:] or BBOX:
        main(est)
