#!/usr/bin/env python3
"""Pistas con su ladera y su horizonte: la base de la ruta recomendada.

La ruta del día responde a «dónde esquío a cada hora». Eso depende de dos
cosas que cambian a lo largo del día —el tiempo en cada sector (motor COTA) y
el sol en cada ladera— y de una que no: la geometría de cada pista. Este
script calcula la parte que no cambia, una sola vez, sobre el relieve real:

  · orientación y pendiente de la ladera por la que baja la pista (MDT05),
  · cotas de arriba y de abajo, y longitud,
  · el horizonte real en tres puntos de la pista (arriba, en medio, abajo):
    con él, el navegador sabe a qué hora entra y sale el sol de esa pista
    cualquier día del año, con la sombra de los picos de alrededor,
  · el remonte que la sirve (el que llega más cerca de su salida).

Reutiliza el modelo de `solar.py`, validado contra la irradiancia medida en
Bonaigua (Z1). El horizonte va cada 10° (36 direcciones) en vez de cada 5°:
para decidir «sol o sombra» a escala de hora sobra, y el fichero pesa la mitad.

Entrada:  datos_internos/pistas.geojson, web/datos/panorama.json, dem_cache/
Salida:   web/datos/pistas_sol.json

Uso:
  .venv/bin/python rutas_sol.py
"""
from __future__ import annotations

import json
import math
from collections import defaultdict
from pathlib import Path

from escritura import ahora_utc_iso, escribe_json
from solar import Terreno

RAIZ = Path(__file__).resolve().parent
PISTAS = RAIZ / "datos_internos" / "pistas.geojson"
PANORAMA = RAIZ / "web" / "datos" / "panorama.json"
DESTINO = RAIZ / "web" / "datos" / "pistas_sol.json"

N_AZIMUTES = 36
REMONTE_MAX_M = 700          # más lejos que esto, la pista no tiene remonte propio


def _m(lat1, lon1, lat2, lon2) -> float:
    dy = (lat2 - lat1) * 111320.0
    dx = (lon2 - lon1) * 111320.0 * math.cos(math.radians((lat1 + lat2) / 2))
    return math.hypot(dx, dy)


def _lineas(geom) -> list[list[tuple[float, float]]]:
    if geom["type"] == "LineString":
        return [geom["coordinates"]]
    if geom["type"] == "MultiLineString":
        return geom["coordinates"]
    return []


def main() -> None:
    terreno = Terreno()
    pano = json.loads(PANORAMA.read_text())

    # El sector y los índices del panorama se toman del propio panorama: es
    # el reparto que ya enseña la app, y así la ruta resalta exactamente las
    # mismas líneas que se ven en la montaña.
    en_pano: dict[tuple[str, str], dict] = {}
    for i, p in enumerate(pano["pistas"]):
        if not p.get("nombre"):
            continue
        k = (p["nombre"], p.get("dificultad") or "")
        e = en_pano.setdefault(k, {"sector": p["sector"], "idx": []})
        e["idx"].append(i)

    tramos: dict[tuple[str, str], list] = defaultdict(list)
    for f in json.loads(PISTAS.read_text())["features"]:
        pr = f["properties"]
        k = (pr.get("nombre") or "", pr.get("dificultad") or "")
        if k in en_pano:
            tramos[k] += _lineas(f["geometry"])

    remontes = []
    for i, r in enumerate(pano["remontes"]):
        if r.get("cima_ll") and r.get("base_ll"):
            remontes.append({"i": i, "nombre": r["nombre"], "sector": r["sector"],
                             "tipo": r.get("tipo"),
                             "base": [r["base_ll"][1], r["base_ll"][0], r["base"][2]],
                             "cima": [r["cima_ll"][1], r["cima_ll"][0], r["cima"][2]]})

    salida = []
    for (nombre, dif), lineas in sorted(tramos.items()):
        puntos = []
        largo = 0.0
        for linea in lineas:
            for a, b in zip(linea, linea[1:]):
                largo += _m(a[1], a[0], b[1], b[0])
            for lon, lat in linea:
                z = terreno.altura(lat, lon)
                if z is not None:
                    puntos.append((lat, lon, z))
        if len(puntos) < 2 or largo < 80:
            continue

        # Ladera: media vectorial de la orientación en cada vértice, pesada
        # por la pendiente. Una pista que atraviesa en diagonal sigue bajando
        # por la ladera de la montaña, y es esa la que recibe el sol.
        sx = sy = sp = 0.0
        for lat, lon, _ in puntos:
            pend, ori = terreno.pendiente_orientacion(lat, lon)
            sx += math.sin(math.radians(ori)) * pend
            sy += math.cos(math.radians(ori)) * pend
            sp += pend
        orientacion = (math.degrees(math.atan2(sx, sy)) + 360) % 360
        pendiente = sp / len(puntos)

        por_z = sorted(puntos, key=lambda p: p[2])
        muestras = []
        for p in (por_z[-1], por_z[len(por_z) // 2], por_z[0]):
            pend, ori = terreno.pendiente_orientacion(p[0], p[1])
            hz = terreno.horizonte(p[0], p[1], n_azimutes=N_AZIMUTES)
            muestras.append({"lat": round(p[0], 5), "lon": round(p[1], 5),
                             "z": round(p[2]), "pend": round(pend, 1),
                             "ori": round(ori), "hz": [round(h) for h in hz]})

        arriba = por_z[-1]
        rem = None
        if remontes:
            r = min(remontes, key=lambda r: _m(arriba[0], arriba[1], r["cima"][0], r["cima"][1])
                    + abs(arriba[2] - r["cima"][2]) * 0.5)
            if _m(arriba[0], arriba[1], r["cima"][0], r["cima"][1]) <= REMONTE_MAX_M:
                rem = r["i"]

        info = en_pano[(nombre, dif)]
        salida.append({
            "nombre": nombre, "dificultad": dif or None, "sector": info["sector"],
            "idx": info["idx"], "z_alta": round(arriba[2]), "z_baja": round(por_z[0][2]),
            "largo_m": round(largo), "orientacion": round(orientacion),
            "pendiente": round(pendiente, 1), "remonte": rem, "muestras": muestras,
        })

    doc = {
        "generado_en": ahora_utc_iso(),
        "metodo": ("Ladera y horizonte sobre el MDT05 del IGN con el modelo de "
                   "solar.py (validado contra la irradiancia medida en Bonaigua). "
                   f"Horizonte cada {360 // N_AZIMUTES}°."),
        "n_azimutes": N_AZIMUTES,
        "remontes": [{"i": r["i"], "nombre": r["nombre"], "sector": r["sector"],
                      "z_base": r["base"][2], "z_cima": r["cima"][2]} for r in remontes],
        "pistas": salida,
    }
    escribe_json(DESTINO, doc, separators=(",", ":"))
    por_sector = defaultdict(int)
    for p in salida:
        por_sector[p["sector"]] += 1
    print(f"Guardado {DESTINO.relative_to(RAIZ)} · {len(salida)} pistas "
          f"{dict(por_sector)} · {DESTINO.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
