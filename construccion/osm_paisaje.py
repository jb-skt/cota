#!/usr/bin/env python3
"""Descarga de OpenStreetMap lo que falta para que el panorama parezca un
mapa de estación y no un modelo de terreno pelado: bosque y edificios.

  datos_internos/bosque.json     polígonos de bosque y arbolado
  datos_internos/edificios.json  centroides de edificio, agrupados por núcleo

Overpass se cae a menudo; se prueban varios espejos. Lo descargado se
cachea en cache/osm/ para no volver a pedirlo.

Uso: .venv/bin/python -m construccion.osm_paisaje
"""
import json
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import certifi
from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
DIR_DATOS = RAIZ / "web" / "datos"
DIR_INTERNOS = RAIZ / "datos_internos"   # no se publica: ver datos_internos/LEEME.md
CACHE = RAIZ / "cache" / "osm"
CTX = ssl.create_default_context(cafile=certifi.where())

BBOX = (42.62, 0.90, 42.78, 1.06)   # sur, oeste, norte, este
ESPEJOS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

CONSULTAS = {
    "bosque": """[out:json][timeout:240];
(
  way["landuse"="forest"]({s},{o},{n},{e});
  way["natural"="wood"]({s},{o},{n},{e});
);
out geom;""",
    # Los edificios se piden sólo sobre el dominio esquiable: con el bbox
    # entero Overpass devolvía 504 en los tres espejos.
    "edificios": """[out:json][timeout:240];
(
  way["building"](42.645,0.920,42.755,1.015);
);
out center;""",
}


def consulta(nombre, texto):
    destino = CACHE / f"{nombre}.json"
    if destino.exists():
        print(f"  {nombre}: en caché")
        return json.loads(destino.read_text())
    s, o, n, e = BBOX
    cuerpo = texto.format(s=s, o=o, n=n, e=e)
    for espejo in ESPEJOS:
        try:
            print(f"  {nombre}: pidiendo a {urllib.parse.urlparse(espejo).netloc}…")
            datos = urllib.parse.urlencode({"data": cuerpo}).encode()
            pet = urllib.request.Request(espejo, data=datos,
                                         headers={"User-Agent": "cotan/0.2"})
            with urllib.request.urlopen(pet, timeout=260, context=CTX) as r:
                doc = json.loads(r.read())
            CACHE.mkdir(exist_ok=True)
            escribe_json(destino, doc, marca=False)
            print(f"  {nombre}: {len(doc.get('elements', []))} elementos")
            return doc
        except Exception as err:
            print(f"    falló: {err}")
            time.sleep(4)
    raise SystemExit(f"ningún espejo de Overpass respondió para {nombre}")


def main():
    DIR_DATOS.mkdir(parents=True, exist_ok=True)

    bosque = consulta("bosque", CONSULTAS["bosque"])
    poligonos = []
    for el in bosque.get("elements", []):
        geo = el.get("geometry")
        if not geo or len(geo) < 4:
            continue
        poligonos.append([[round(p["lon"], 5), round(p["lat"], 5)] for p in geo])
    escribe_json(DIR_INTERNOS / "bosque.json",
                 {"fuente": "OpenStreetMap (ODbL)", "poligonos": poligonos},
                 separators=(",", ":"))
    print(f"Bosque: {len(poligonos)} polígonos "
          f"-> {(DIR_INTERNOS/'bosque.json').stat().st_size/1024:.0f} KB")

    edif = consulta("edificios", CONSULTAS["edificios"])
    puntos = []
    for el in edif.get("elements", []):
        c = el.get("center")
        if not c:
            continue
        puntos.append([round(c["lon"], 5), round(c["lat"], 5)])
    escribe_json(DIR_INTERNOS / "edificios.json",
                 {"fuente": "OpenStreetMap (ODbL)", "puntos": puntos},
                 separators=(",", ":"))
    print(f"Edificios: {len(puntos)} "
          f"-> {(DIR_INTERNOS/'edificios.json').stat().st_size/1024:.0f} KB")


if __name__ == "__main__":
    main()
