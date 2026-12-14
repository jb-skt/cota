#!/usr/bin/env python3
"""Refugios y cabañas de montaña del piloto de travesía, de OpenStreetMap.

Qué entra (etiquetas de OSM, tal cual):
  · tourism=alpine_hut       → «guardado»: refugio con guarda (en temporada)
  · tourism=wilderness_hut   → «libre»: refugio sin guarda, abierto o no
  · amenity=shelter + shelter_type=basic_hut|lean_to → «cabaña»: abrigo básico

Sólo los que tienen nombre, o los refugios libres sin nombre (en el monte
sirven igual). De cada uno, lo que diga OSM: altitud, plazas, gestor, web,
teléfono, reserva y horario. Nada más: COTA no sabe si hoy está abierto, si
hay guarda ni si quedan plazas, y la web lo dice.

Overpass se cae a menudo (CLAUDE.md, «Trampas»): la respuesta cruda se
guarda en datos_internos/travesia_refugios_osm.json (versionada) y, si
Overpass no contesta, se rehace la salida desde ahí.

Salida: web/datos/travesia_refugios.json (sólo lo que cae dentro del
relieve del piloto, web/datos/travesia.json → caja).

Uso: [COTA_TRAVESIA=tena] .venv/bin/python -m construccion.travesia_refugios [--sin-red]
"""
import json
import ssl
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import certifi

from construccion.travesia_zona import Z
from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
CRUDO = Z["refugios_crudo"]
TRAVESIA = Z["web"] / "travesia.json"
SALIDA = Z["web"] / "travesia_refugios.json"
# Overpass se cae a menudo: se prueban tres espejos, varias veces. Desde el
# 2026-12-14 overpass-api.de tiene vetado este equipo y contesta 200 con un
# JSON de error («permanently banned»): no se le pide nada.
OVERPASS = ["https://maps.mail.ru/osm/tools/overpass/api/interpreter",
            "https://overpass.kumi.systems/api/interpreter",
            "https://overpass.private.coffee/api/interpreter"]
# Overpass contesta 406 a quien no se identifica.
AGENTE = "COTA-construccion/1.0 (https://github.com/jb-skt/cota)"
# Como osm_paisaje.py: los certificados de certifi, no los del sistema.
CTX = ssl.create_default_context(cafile=certifi.where())

TIPOS = {"alpine_hut": "guardado", "wilderness_hut": "libre", "basic_hut": "cabana", "lean_to": "cabana"}


def consulta(caja):
    s, o, n, e = caja["lat_min"], caja["lon_min"], caja["lat_max"], caja["lon_max"]
    q = f"""[out:json][timeout:60];
(
  nwr["tourism"~"^(alpine_hut|wilderness_hut)$"]({s},{o},{n},{e});
  nwr["amenity"="shelter"]["shelter_type"~"^(basic_hut|lean_to)$"]({s},{o},{n},{e});
);
out center tags;"""
    return consulta_overpass(q), q


def consulta_overpass(q):
    """La respuesta de Overpass a `q`, probando los espejos. Una respuesta sin
    `elements` (un veto, un error en JSON) es un fallo, no una zona vacía."""
    import time
    ultimo = None
    for vuelta in range(6):
        for url in OVERPASS:
            pet = urllib.request.Request(url, data=urllib.parse.urlencode({"data": q}).encode(),
                                         headers={"User-Agent": AGENTE, "Accept": "application/json"})
            try:
                with urllib.request.urlopen(pet, timeout=180, context=CTX) as r:
                    doc = json.load(r)
                if "elements" not in doc:
                    raise RuntimeError(f"respuesta sin elementos: {str(doc)[:160]}")
                return doc
            except Exception as e:      # noqa: BLE001 — se prueba el siguiente
                ultimo = e
                print(f"  {url}: {e}")
        time.sleep(15 * (vuelta + 1))
    raise ultimo


def numero(v):
    """«2015.8», «2.221 m», «23»… → número, o None si no lo es."""
    if v is None:
        return None
    try:
        return float(str(v).replace("m", "").replace(",", ".").strip())
    except ValueError:
        return None


def refugio(el):
    t = el.get("tags", {})
    tipo = TIPOS.get(t.get("tourism")) or TIPOS.get(t.get("shelter_type"))
    nombre = t.get("name")
    if not tipo or (not nombre and tipo != "libre"):
        return None
    lat = el.get("lat", el.get("center", {}).get("lat"))
    lon = el.get("lon", el.get("center", {}).get("lon"))
    if lat is None or lon is None:
        return None
    plazas = numero(t.get("capacity") or t.get("beds"))
    ele = numero(t.get("ele"))
    return {
        "id": f"{el['type']}/{el['id']}",
        "nombre": nombre,
        "tipo": tipo,
        "lat": round(lat, 6), "lon": round(lon, 6),
        "ele": round(ele) if ele is not None else None,
        "plazas": int(plazas) if plazas is not None else None,
        "gestor": t.get("operator"),
        "web": t.get("website") or t.get("contact:website") or t.get("url"),
        "telefono": t.get("phone") or t.get("contact:phone"),
        "reserva": t.get("reservation"),
        "horario": t.get("opening_hours"),
        "osm": f"https://www.openstreetmap.org/{el['type']}/{el['id']}",
    }


def main():
    caja = json.loads(TRAVESIA.read_text())["caja"]
    if "--sin-red" in sys.argv:
        crudo = json.loads(CRUDO.read_text())
    else:
        try:
            datos, q = consulta(caja)
            crudo = {"fuente": "OpenStreetMap (ODbL) vía Overpass", "consulta": q,
                     "generado_en": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                     "elementos": datos["elements"]}
            escribe_json(CRUDO, crudo)
        except Exception as e:      # noqa: BLE001 — sin Overpass, lo guardado
            if not CRUDO.exists():
                raise SystemExit(f"Overpass no responde ({e}) y no hay copia en {CRUDO.name}")
            print(f"Overpass no responde ({e}); se usa {CRUDO.name}")
            crudo = json.loads(CRUDO.read_text())
    dentro = lambda r: caja["lat_min"] <= r["lat"] <= caja["lat_max"] and caja["lon_min"] <= r["lon"] <= caja["lon_max"]
    refugios = sorted((r for r in map(refugio, crudo["elementos"]) if r and dentro(r)),
                      key=lambda r: ({"guardado": 0, "libre": 1, "cabana": 2}[r["tipo"]], r["nombre"] or "~", r["id"]))
    escribe_json(SALIDA, {
        "fuente": "OpenStreetMap (ODbL)",
        "consultado_en": crudo["generado_en"],
        "nota": "Datos de OpenStreetMap tal cual. COTA no sabe si un refugio está abierto, si hay guarda "
                "ni si quedan plazas: hay que consultarlo con el refugio antes de salir.",
        "refugios": refugios,
    })
    n = {t: sum(1 for r in refugios if r["tipo"] == t) for t in ("guardado", "libre", "cabana")}
    print(f"{len(refugios)} refugios: {n['guardado']} guardados, {n['libre']} libres, {n['cabana']} cabañas")


if __name__ == "__main__":
    main()
