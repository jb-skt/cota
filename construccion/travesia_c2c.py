#!/usr/bin/env python3
"""Itinerarios de esquí de travesía de camptocamp.org para el piloto.

Camptocamp publica sus documentos colaborativos (itinerarios, cimas,
refugios) bajo **CC BY-SA**: se pueden reutilizar citando la fuente, y lo que
se derive de ellos se comparte con la misma licencia. Por eso cada itinerario
lleva su enlace y la página lo atribuye. Las SALIDAS (relatos personales de
cada usuario) no se usan: no son contenido colaborativo.

Se baja con cortesía (una petición por segundo) y se guarda en
datos_internos/travesia_c2c.json, versionado: así no se depende de la API
para reconstruir.

Uso:
  .venv/bin/python -m construccion.travesia_c2c             # descarga y guarda
  .venv/bin/python -m construccion.travesia_c2c crudo.json  # sólo convierte una descarga
"""
import json
import math
import ssl
import sys
import time
import urllib.request
from pathlib import Path

import certifi

from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
DESTINO = RAIZ / "datos_internos" / "travesia_c2c.json"
CRUDO = RAIZ / "cache" / "c2c" / "crudo.json"      # no versionado
API = "https://api.camptocamp.org"
# lon/lat, la del piloto con margen. Desde el 2026-10-22 llega al oeste de
# Vielha (0,66): los picos de alrededor de Vielha, como la Tuca de Betren.
CAJA = (0.66, 42.55, 1.15, 42.85)
# Como en dem_descarga: el almacén del sistema no valida algunas cadenas.
CTX = ssl.create_default_context(cafile=certifi.where())
CABECERA = {"User-Agent": "COTA/1.0 (meteorologia de montana para esquiadores)"}
TOLERANCIA_M = 12                           # simplificación del trazado


def a_mercator(lon, lat):
    return lon * 20037508.34 / 180, math.log(math.tan((90 + lat) * math.pi / 360)) * 20037508.34 / math.pi


def a_lonlat(x, y):
    return x / 20037508.34 * 180, math.degrees(math.atan(math.sinh(y / 20037508.34 * math.pi)))


def _get(url):
    for intento in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=CABECERA), timeout=60, context=CTX) as r:
                return json.load(r)
        except Exception as e:  # la API a veces corta: se reintenta con calma
            print(f"  fallo {url}: {e}")
            time.sleep(5 * (intento + 1))
    return None


def descarga():
    x0, y0 = a_mercator(CAJA[0], CAJA[1])
    x1, y1 = a_mercator(CAJA[2], CAJA[3])
    caja = f"{x0:.0f},{y0:.0f},{x1:.0f},{y1:.0f}"
    ids, desde = [], 0
    while True:
        d = _get(f"{API}/routes?act=skitouring&bbox={caja}&limit=100&offset={desde}")
        ids += [r["document_id"] for r in d["documents"]]
        desde += 100
        if desde >= d["total"]:
            break
        time.sleep(1)
    print(f"{len(ids)} itinerarios en la caja")
    crudo = []
    for i, rid in enumerate(ids):
        d = _get(f"{API}/routes/{rid}")
        if d:
            crudo.append(d)
        time.sleep(1)
        if i % 25 == 0:
            print(f"  {i}/{len(ids)}")
    return crudo


def _simplifica(puntos, tol):
    """Douglas-Peucker sobre metros locales."""
    if len(puntos) < 3:
        return puntos
    lat0 = math.radians(puntos[0][1])
    xy = [(p[0] * 111320 * math.cos(lat0), p[1] * 111320) for p in puntos]

    def dist(p, a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        if dx == dy == 0:
            return math.hypot(p[0] - a[0], p[1] - a[1])
        t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
        return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)

    guarda = [False] * len(puntos)
    guarda[0] = guarda[-1] = True
    pila = [(0, len(puntos) - 1)]
    while pila:
        i, j = pila.pop()
        k, dmax = None, tol
        for m in range(i + 1, j):
            d = dist(xy[m], xy[i], xy[j])
            if d > dmax:
                k, dmax = m, d
        if k is not None:
            guarda[k] = True
            pila += [(i, k), (k, j)]
    return [p for p, g in zip(puntos, guarda) if g]


def _titulo(d):
    """Título en español si lo hay; si no, catalán, francés o el primero."""
    loc = {l["lang"]: l for l in d.get("locales", [])}
    for lang in ("es", "ca", "fr", "en"):
        if lang in loc:
            return loc[lang].get("title_prefix") or "", loc[lang].get("title") or "", lang
    l = d["locales"][0] if d.get("locales") else {}
    return l.get("title_prefix") or "", l.get("title") or "", l.get("lang")


def _cumbres(d):
    """Las cimas (waypoint «summit») asociadas al itinerario, con su posición:
    dicen hasta dónde llega aunque no haya trazado GPS."""
    return [{k: v for k, v in w.items() if k != "tipo"} for w in _puntos(d) if w["tipo"] == "summit"]


def _puntos(d):
    """Todos los waypoints asociados al itinerario con su tipo: `access`
    (salida), `hut` (refugio), `pass` (collado), `lake`, `summit`… Son los
    nudos con los que Planifica tu travesía encadena itinerarios
    (construccion/travesia_grafo.py)."""
    fuera = []
    for w in (d.get("associations") or {}).get("waypoints") or []:
        geom = (w.get("geometry") or {}).get("geom")
        if not geom:
            continue
        x, y = json.loads(geom)["coordinates"][:2]
        lon, lat = a_lonlat(x, y)
        loc = {l["lang"]: l for l in w.get("locales", [])}
        nombre = next((loc[k].get("title") for k in ("es", "ca", "fr", "en") if k in loc), None) \
            or (w["locales"][0].get("title") if w.get("locales") else None)
        fuera.append({"id": w["document_id"], "tipo": w.get("waypoint_type"), "nombre": nombre,
                      "z": w.get("elevation"), "lat": round(lat, 6), "lon": round(lon, 6)})
    return fuera


def convierte(crudo):
    rutas = []
    for d in crudo:
        cima, titulo, lang = _titulo(d)
        geom = (d.get("geometry") or {}).get("geom_detail")
        lineas = []
        if geom:
            g = json.loads(geom)
            partes = g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]
            for parte in partes:
                pts = [a_lonlat(c[0], c[1]) for c in parte]
                pts = _simplifica(pts, TOLERANCIA_M)
                lineas.append([[round(lat, 5), round(lon, 5)] for lon, lat in pts])
        rutas.append({
            "id": d["document_id"], "cima": cima, "titulo": titulo, "idioma": lang,
            "url": f"https://www.camptocamp.org/routes/{d['document_id']}",
            "dificultad": d.get("ski_rating"), "labande": d.get("labande_ski_rating"),
            "exposicion": d.get("ski_exposition"),
            "orientaciones": d.get("orientations") or [],
            "z_max": d.get("elevation_max"), "z_min": d.get("elevation_min"),
            "desnivel": d.get("height_diff_up"), "bajada": d.get("height_diff_down"),
            "duracion_h": d.get("calculated_duration"), "calidad": d.get("quality"),
            "lineas": lineas,
            "cumbres": _cumbres(d),
            "puntos": _puntos(d),
        })
    rutas.sort(key=lambda r: (r["cima"], r["titulo"]))
    return rutas


def main():
    if len(sys.argv) > 1:
        crudo = json.loads(Path(sys.argv[1]).read_text())
    else:
        crudo = descarga()
        # La descarga entera, para poder convertir otra vez sin pedir nada.
        CRUDO.parent.mkdir(parents=True, exist_ok=True)
        escribe_json(CRUDO, crudo, marca=False)
    rutas = convierte(crudo)
    con = sum(1 for r in rutas if r["lineas"])
    escribe_json(DESTINO, {
        "fuente": "camptocamp.org, itinerarios colaborativos (CC BY-SA)",
        "licencia": "CC BY-SA: atribuir con enlace a cada itinerario; lo derivado, con la misma licencia",
        "caja_lonlat": CAJA, "actividad": "skitouring",
        "rutas": rutas,
    })
    print(f"{len(rutas)} itinerarios, {con} con trazado → {DESTINO.relative_to(RAIZ)}")


if __name__ == "__main__":
    main()
