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

Entrada:  pistas.geojson, remontes.geojson, bosque.json, panorama.json y el
          mosaico del MDT05 del escenario (construccion/escenario.py)
Salida:   pistas_sol.json, junto al panorama (Baqueira: web/datos/)

Uso:
  .venv/bin/python -m construccion.rutas_sol
  COTA_ESCENARIO=sierra-nevada .venv/bin/python -m construccion.rutas_sol
"""
from __future__ import annotations

import json
import math
from collections import defaultdict
from pathlib import Path

from cota.escritura import ahora_utc_iso, escribe_json
from construccion.escenario import actual
from construccion.solar import Terreno

RAIZ = Path(__file__).resolve().parent.parent
ESC = actual()
PISTAS = ESC.internos / "pistas.geojson"
REMONTES = ESC.internos / "remontes.geojson"
BOSQUE = ESC.bosque
PANORAMA = ESC.salida / "panorama.json"
DESTINO = ESC.salida / "pistas_sol.json"

N_AZIMUTES = 36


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


def _densifica(linea, paso_m=25.0):
    """Puntos cada ~25 m a lo largo de la línea: para ver dónde se tocan dos
    pistas no basta con sus vértices, que en OSM pueden estar a 200 m."""
    fuera = []
    for (lon1, lat1), (lon2, lat2) in zip(linea, linea[1:]):
        n = max(1, int(_m(lat1, lon1, lat2, lon2) / paso_m))
        for k in range(n):
            f = k / n
            fuera.append((lat1 + (lat2 - lat1) * f, lon1 + (lon2 - lon1) * f))
    fuera.append((linea[-1][1], linea[-1][0]))
    return fuera


def _dentro(lat, lon, anillo) -> bool:
    dentro = False
    j = len(anillo) - 1
    for i in range(len(anillo)):
        xi, yi = anillo[i]; xj, yj = anillo[j]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi + 1e-12) + xi:
            dentro = not dentro
        j = i
    return dentro


# Umbrales del grafo. Una pista «sale» de un remonte si empieza cerca de su
# llegada y no por encima de ella; «llega» si termina cerca de su base; y una
# pista «sigue» en otra si su final (o su arranque) toca la otra en un punto
# desde el que se puede seguir bajando.
SALE_M = 250
LLEGA_M = 250
TOCA_M = 60
ENLACE_M = 450


def grafo(terreno, pano):
    import numpy as np
    feats = json.loads(PISTAS.read_text())["features"]
    rfeats = json.loads(REMONTES.read_text())["features"]
    pano_pista = defaultdict(list)
    for i, p in enumerate(pano["pistas"]):
        pano_pista[p.get("osm")].append(i)
    pano_rem = {r.get("osm"): i for i, r in enumerate(pano["remontes"])}

    remontes = []
    for k, f in enumerate(rfeats):
        c = f["geometry"]["coordinates"]
        zs = [terreno.altura(lat, lon) for lon, lat in c]
        if any(z is None for z in zs):
            continue
        ib, ic = zs.index(min(zs)), zs.index(max(zs))
        i_pano = pano_rem.get(k)
        remontes.append({
            "id": len(remontes), "osm": k, "nombre": f["properties"].get("nombre") or "Remonte",
            "tipo": f["properties"].get("subtipo", ""),
            "pano": i_pano,
            **({"rapido": True} if f["properties"].get("rapido") else {}),
            "sector": (pano["remontes"][i_pano]["sector"] if i_pano is not None
                       else f["properties"].get("sector")),
            "base": [round(c[ib][1], 5), round(c[ib][0], 5)], "z_base": round(zs[ib]),
            "cima": [round(c[ic][1], 5), round(c[ic][0], 5)], "z_cima": round(zs[ic]),
        })
    # Remontes que no salen en el panorama (cintas, alguno fuera de encuadre):
    # sector del remonte dibujado más cercano.
    con = [r for r in remontes if r["sector"]]
    for r in remontes:
        if not r["sector"]:
            r["sector"] = min(con, key=lambda q: _m(*r["base"], *q["base"]))["sector"]

    tramos, puntos = [], []          # puntos: (lat, lon, z, id tramo)
    for k, f in enumerate(feats):
        for linea in _lineas(f["geometry"]):
            pts = [(lat, lon, terreno.altura(lat, lon)) for lat, lon in _densifica(linea)]
            pts = [p for p in pts if p[2] is not None]
            if len(pts) < 2:
                continue
            arriba = max(pts, key=lambda p: p[2]); abajo = min(pts, key=lambda p: p[2])
            largo = sum(_m(a[0], a[1], b[0], b[1]) for a, b in zip(pts, pts[1:]))
            t = {"id": len(tramos), "osm": k, "nombre": f["properties"].get("nombre") or None,
                 "dif": f["properties"].get("dificultad") or None,
                 "pano": pano_pista.get(k, []), "z_alta": round(arriba[2]),
                 "z_baja": round(abajo[2]), "largo_m": round(largo),
                 "_arriba": arriba, "_abajo": abajo}
            tramos.append(t)
            puntos += [(p[0], p[1], p[2], t["id"]) for p in pts]

    P = np.array([(p[0], p[1], p[2]) for p in puntos])
    ids = np.array([p[3] for p in puntos])
    cos = math.cos(math.radians(ESC.lat0))

    def cerca(lat, lon, radio):
        d = np.hypot((P[:, 0] - lat) * 111320.0, (P[:, 1] - lon) * 111320.0 * cos)
        return d <= radio

    for t in tramos:
        a, b = t["_arriba"], t["_abajo"]
        t["sale"] = sorted({r["id"] for r in remontes
                            if _m(a[0], a[1], *r["cima"]) <= SALE_M and a[2] <= r["z_cima"] + 40})
        t["llega"] = sorted({r["id"] for r in remontes
                             if _m(b[0], b[1], *r["base"]) <= LLEGA_M and abs(b[2] - r["z_base"]) <= 80})
        sigue = set()
        # Su final toca otra pista: se sigue por ella (unión o empalme)
        m = cerca(b[0], b[1], TOCA_M) & (ids != t["id"]) & (P[:, 2] <= b[2] + 20)
        sigue |= set(ids[m].tolist())
        t["sigue"] = sigue
    # Una pista que arranca en mitad de otra es una salida de esa otra
    for t in tramos:
        a = t["_arriba"]
        m = cerca(a[0], a[1], TOCA_M) & (ids != t["id"]) & (P[:, 2] >= a[2] - 20)
        for o in set(ids[m].tolist()):
            tramos[o]["sigue"].add(t["id"])
    # Remontes a cuya base no llega ninguna pista en OSM (TQ Baciver, TQ
    # Saumet…): se enlazan con la pista más cercana que pase por encima de la
    # base, a menos de ENLACE_M. Se marca como aproximado: el plan lo dice.
    for r in remontes:
        if any(r["id"] in t["llega"] for t in tramos):
            continue
        d = np.hypot((P[:, 0] - r["base"][0]) * 111320.0, (P[:, 1] - r["base"][1]) * 111320.0 * cos)
        ok = (d <= ENLACE_M) & (P[:, 2] >= r["z_base"] - 10)
        if ok.any():
            j = int(np.argmin(np.where(ok, d, np.inf)))
            t = tramos[int(ids[j])]
            t["llega"] = sorted(set(t["llega"]) | {r["id"]})
            r["enlace_aproximado"] = True
    for t in tramos:
        # Sólo se sigue hacia algo que baja: evita ciclos entre pistas paralelas
        t["sigue"] = sorted(o for o in t["sigue"] if tramos[o]["z_baja"] < t["z_baja"] + 5 and o != t["id"])
        del t["_arriba"], t["_abajo"]
    return remontes, tramos


def main() -> None:
    terreno = Terreno(ESC.mosaico)
    pano = json.loads(PANORAMA.read_text())
    remontes, tramos = grafo(terreno, pano)
    bosque = [an for an in json.loads(BOSQUE.read_text())["poligonos"] if len(an) > 2]
    feats = json.loads(PISTAS.read_text())["features"]

    # Pistas con nombre: lo que se recomienda. Una pista puede estar partida
    # en varios tramos de OSM; aquí se agrupan por nombre y dificultad.
    grupos: dict[tuple[str, str], list] = defaultdict(list)
    for t in tramos:
        if t["nombre"]:
            grupos[(t["nombre"], t["dif"] or "")].append(t)
    sector_rem = {r["id"]: r["sector"] for r in remontes}

    salida = []
    for (nombre, dif), ts in sorted(grupos.items()):
        lineas = [l for t in ts for l in _lineas(feats[t["osm"]]["geometry"])]
        puntos, largo = [], 0.0
        for linea in lineas:
            for a, b in zip(linea, linea[1:]):
                largo += _m(a[1], a[0], b[1], b[0])
            for lon, lat in linea:
                z = terreno.altura(lat, lon)
                if z is not None:
                    puntos.append((lat, lon, z))
        if len(puntos) < 2 or largo < 80:
            continue
        idx = sorted({i for t in ts for i in t["pano"]})
        sectores = [pano["pistas"][i]["sector"] for i in idx] + \
                   [sector_rem[r] for t in ts for r in t["sale"] + t["llega"]]
        if not sectores:
            continue
        # El más frecuente; en empate, el primero en orden alfabético. Con
        # max(set(...)) el empate lo decidía el orden del set, que cambia de
        # una ejecución a otra, y el plan del día también.
        # Si la pista trae el suyo (Sierra Nevada: la zona de la estación), es ése.
        propios = [feats[t["osm"]]["properties"].get("sector") for t in ts]
        sector = next((s for s in propios if s), None) or \
            sorted(set(sectores), key=lambda x: (-sectores.count(x), x))[0]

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

        # Bosque: qué parte de la pista va entre árboles. Resguarda del viento
        # y da relieve a la luz cuando hay niebla o luz plana.
        en_bosque = sum(any(_dentro(lat, lon, an) for an in bosque) for lat, lon, _ in puntos)

        por_z = sorted(puntos, key=lambda p: p[2])
        muestras = []
        for p in (por_z[-1], por_z[len(por_z) // 2], por_z[0]):
            pend, ori = terreno.pendiente_orientacion(p[0], p[1])
            hz = terreno.horizonte(p[0], p[1], n_azimutes=N_AZIMUTES)
            muestras.append({"lat": round(p[0], 5), "lon": round(p[1], 5),
                             "z": round(p[2]), "pend": round(pend, 1),
                             "ori": round(ori), "hz": [round(h) for h in hz]})
        salida.append({
            "nombre": nombre, "dificultad": dif or None, "sector": sector,
            "idx": idx, "tramos": [t["id"] for t in ts],
            "z_alta": round(por_z[-1][2]), "z_baja": round(por_z[0][2]),
            "largo_m": round(largo), "orientacion": round(orientacion),
            "pendiente": round(sp / len(puntos), 1),
            "bosque": round(en_bosque / len(puntos), 2),
            "remonte": next((r for t in ts for r in t["sale"]), None),
            "muestras": muestras,
        })

    doc = {
        "generado_en": ahora_utc_iso(),
        "metodo": ("Ladera y horizonte sobre el MDT05 del IGN con el modelo de "
                   "solar.py (validado contra la irradiancia medida en Bonaigua). "
                   f"Horizonte cada {360 // N_AZIMUTES}°. Grafo de pistas y remontes "
                   f"por proximidad sobre OpenStreetMap: sale ≤ {SALE_M} m de la "
                   f"llegada, llega ≤ {LLEGA_M} m de la base, empalme ≤ {TOCA_M} m."),
        "n_azimutes": N_AZIMUTES,
        "remontes": remontes,
        "tramos": tramos,
        "pistas": salida,
    }
    escribe_json(DESTINO, doc, separators=(",", ":"))
    por_sector = defaultdict(int)
    for p in salida:
        por_sector[p["sector"]] += 1
    print(f"Guardado {DESTINO.relative_to(RAIZ)} · {len(salida)} pistas "
          f"{dict(por_sector)} · {len(remontes)} remontes · {len(tramos)} tramos · "
          f"{DESTINO.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
