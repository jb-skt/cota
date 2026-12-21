#!/usr/bin/env python3
"""Piloto de esquí de travesía: cimas, caras y relieve fuera de la estación.

Para cada cima del piloto calcula sus CARAS sobre el MDT05 real:

1. **Qué es la montaña**: el macizo (lo unido a la cima a menos de 250 m
   bajo ella) y las laderas cuya subida por máxima pendiente desemboca en él,
   hasta 800 m por debajo o 2,5 km de distancia (ver `montana`).
2. **Las caras**: esa montaña se parte en cuatro por el rumbo desde la cima
   (norte, este, sur, oeste). De cada cara salen su superficie, sus cotas, su
   orientación dominante y cuánta superficie pasa de 30°, 35° y 40°.
3. **Sol**: cinco puntos por cara, de arriba abajo, con su pendiente, su
   orientación y su HORIZONTE real (72 rumbos, como en solar.py). El navegador
   calcula con eso a qué hora da el sol en cada punto, para cualquier día.

Además dibuja el mapa en planta: relieve sombreado, pendientes y una imagen
de etiquetas para saber en el navegador qué cara hay bajo el dedo.

Lo que NO hace: evaluar el riesgo de aludes ni trazar rutas. Las rutas son
las de OpenStreetMap (datos_internos/travesia_osm.json), rotuladas como tales.

Entrada: el relieve de la zona (construccion/travesia_zona.py; Val d'Aran,
cache/dem/mosaico_travesia.npz). Si falta, se descarga:
  [COTA_TRAVESIA=tena] .venv/bin/python -m construccion.travesia_zona

Uso: [COTA_TRAVESIA=tena] .venv/bin/python -m construccion.travesia
"""
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image

from construccion.solar import Terreno
from construccion.travesia_aludes import FUENTE as FUENTE_ALUDES
from construccion.travesia_zona import Z
from cota.escritura import escribe_json, guarda_imagen

RAIZ = Path(__file__).resolve().parent.parent
# Todo depende de la zona (Val d'Aran o Valle de Tena): travesia_zona.py.
MOSAICO = Z["mosaico"]
OSM = Z["osm"]
C2C = Z["c2c"]
PREVISION = Z["prevision"]
DATOS = Z["web"]

# Las primeras cimas del piloto, elegidas a mano entre las de OSM.
CIMAS_BASE = Z["cimas_base"]
# Las demás salen solas: picos de OSM con algún itinerario conocido (OSM o
# camptocamp) cuyo trazado pasa a menos de CERCA_M de la cima.
CERCA_M = 300
ANTECIMA_M = 600        # un pico más bajo a menos de esto de otro elegido es su antecima
# lat/lon con margen de RADIO_MAX al relieve. En Arán, desde el 2026-10-22
# llega al oeste de Vielha (el relieve empieza en 0,66): Tuca de Betren…
CAJA_CIMAS = Z["caja_cimas"]
MISMA_CIMA_M = 150      # una cima de camptocamp a menos de esto de un pico de OSM es ese pico
COTA_C2C_M = 50         # más diferencia con el relieve: el punto de camptocamp no está en la cumbre

DESNIVEL_MAX = 800      # m por debajo de la cima
RADIO_MAX = 2500        # m desde la cima
MACIZO = 250            # m bajo la cima que aún son «la misma montaña»
CARAS = [("norte", 0), ("este", 90), ("sur", 180), ("oeste", 270)]
MUESTRAS = 5            # puntos de sol por cara
PASO_MAPA = 3           # 1 de cada 3 filas del MDT (15 m) para el mapa


def rejilla(t, paso_y, paso_x):
    """El MDT a otra resolución, con sus metros por celda."""
    z = t.z[::paso_y, ::paso_x]
    return z, t.m_por_px_lat * paso_y, t.m_por_px_lon * paso_x


def pendiente_y_orientacion(z, my, mx):
    gy, gx = np.gradient(z, my, mx)          # gy crece hacia el SUR (fila +1)
    pend = np.degrees(np.arctan(np.hypot(gx, gy)))
    ori = (np.degrees(np.arctan2(-gx, gy)) % 360)   # 0 = norte, 90 = este
    return pend, ori


def _m(a, b):
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * math.cos(math.radians(a[0])))


def elige_cimas(picos, rutas):
    """Las cimas base más los picos con itinerario conocido hasta la cima.
    Fuera las agujas (no son objetivo de esquí) y las antecimas."""
    def ele(p):
        try:
            return float(str(p["ele"]).replace(",", "."))
        except (TypeError, ValueError):
            return None
    cand = []
    for p in picos.values():
        e = ele(p)
        # Agujas en aranés, catalán, castellano y francés (Valle de Tena).
        if e is None or p["nombre"].lower().startswith(("agull", "agulh", "aguja", "aiguille")):
            continue
        if not (CAJA_CIMAS[0] <= p["lat"] <= CAJA_CIMAS[1] and CAJA_CIMAS[2] <= p["lon"] <= CAJA_CIMAS[3]):
            continue
        if p["nombre"] in CIMAS_BASE or any(
                min(_m((p["lat"], p["lon"]), q) for q in pts) < CERCA_M for pts in rutas):
            cand.append((e, p["nombre"], (p["lat"], p["lon"])))
    elegidas = []
    for e, nombre, pos in sorted(cand, reverse=True):          # de la más alta a la más baja
        if nombre in CIMAS_BASE or all(_m(pos, q) > ANTECIMA_M for _, _, q in elegidas):
            elegidas.append((e, nombre, pos))
    return [n for _, n, _ in elegidas]


def cumbres_c2c(rutas_c2c):
    """Las cimas de los itinerarios de camptocamp, una vez cada una."""
    vistas = {}
    for r in rutas_c2c:
        for c in r.get("cumbres", []):
            vistas.setdefault(c["id"], c)
    return list(vistas.values())


def une_picos(picos, cumbres):
    """Los picos de OSM más las cimas de camptocamp que no lo son. Si una cima
    de camptocamp cae sobre un pico de OSM con otro nombre, ese nombre va como
    `alias` (Tuc des Molassi en OSM es la Tuca de Betren de las reseñas)."""
    fuera = {n: dict(p) for n, p in picos.items()}
    for c in sorted(cumbres, key=lambda c: c["id"]):
        if not c.get("nombre") or c.get("z") is None:
            continue
        cerca = min(fuera.values(), key=lambda p: _m((p["lat"], p["lon"]), (c["lat"], c["lon"])))
        if _m((cerca["lat"], cerca["lon"]), (c["lat"], c["lon"])) < MISMA_CIMA_M:
            if c["nombre"].strip().lower() != cerca["nombre"].lower() and not cerca.get("alias"):
                cerca["alias"] = c["nombre"].strip()
            continue
        nombre = c["nombre"].strip()
        if nombre in fuera:
            continue
        fuera[nombre] = {"osm": None, "c2c": c["id"], "nombre": nombre, "ele": c["z"],
                         "lat": c["lat"], "lon": c["lon"]}
    return fuera


def resenas_de(rutas_c2c, cima):
    """Los itinerarios de camptocamp que acaban en esta cima, tengan o no
    trazado GPS: el enlace a la reseña, con su licencia, ya es información."""
    fuera = []
    for r in rutas_c2c:
        if any(_m((c["lat"], c["lon"]), cima) < MISMA_CIMA_M for c in r.get("cumbres", [])):
            fuera.append({k: r[k] for k in ("id", "titulo", "url", "dificultad", "labande",
                                            "desnivel", "orientaciones")} | {"trazado": bool(r["lineas"])})
    return sorted(fuera, key=lambda r: (not r["trazado"], r["titulo"]))


def suaviza(z, veces=2):
    """Media 5x5 (unos 50 m a esta rejilla): quita los picos de ruido del MDT
    que, si no, cortarían las subidas por las crestas."""
    z = z.copy()
    for _ in range(veces):
        p = np.pad(z, 2, mode="edge")
        z = sum(p[dy:dy + z.shape[0], dx:dx + z.shape[1]] for dy in range(5) for dx in range(5)) / 25
    return z


def montana(z, cy, cx, my, mx):
    """La montaña de una cima, en dos pasos:

    1. El MACIZO: lo que está a menos de MACIZO m bajo la cima y unido a ella
       sin bajar de esa cota. Antecimas y crestas cercanas entran; la montaña
       de al lado, separada por un collado más bajo, no.
    2. Las LADERAS de debajo: las celdas desde las que, subiendo siempre por la
       máxima pendiente (relieve suavizado), se desemboca en el macizo. Así la
       cara baja hasta el valle sin invadir la cuenca de otra cima.
    Todo hasta DESNIVEL_MAX bajo la cima y RADIO_MAX de distancia."""
    r = int(RADIO_MAX / min(my, mx)) + 2
    y0, x0 = max(0, cy - r), max(0, cx - r)
    zv = z[y0:cy + r + 1, x0:cx + r + 1]
    v = suaviza(zv)
    alto, ancho = v.shape
    ly, lx = cy - y0, cx - x0
    zc = z[cy, cx]

    # 1 · macizo: crecer desde la cima por celdas por encima del umbral
    alto_ok = np.nan_to_num(zv, nan=-1) >= zc - MACIZO
    macizo = np.zeros(v.shape, bool)
    macizo[ly, lx] = True
    while True:
        p = np.pad(macizo, 1)
        crece = macizo.copy()
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                crece |= p[1 + dy:1 + dy + alto, 1 + dx:1 + dx + ancho]
        crece &= alto_ok
        if (crece == macizo).all():
            break
        macizo = crece

    # 2 · laderas: subida por máxima pendiente; el macizo absorbe
    idx = np.arange(alto * ancho).reshape(alto, ancho)
    sucesor = idx.copy()
    mejor = np.zeros(v.shape)
    p = np.pad(v, 1, mode="constant", constant_values=-np.inf)
    pi = np.pad(idx, 1, mode="edge")
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy == dx == 0:
                continue
            vecino = p[1 + dy:1 + dy + alto, 1 + dx:1 + dx + ancho]
            sube = (vecino - v) / math.hypot(dy * my, dx * mx)
            gana = sube > mejor
            mejor[gana] = sube[gana]
            sucesor[gana] = pi[1 + dy:1 + dy + alto, 1 + dx:1 + dx + ancho][gana]
    sucesor[macizo] = idx[macizo]          # quien llega al macizo, se queda
    raiz = sucesor.ravel()
    for _ in range(20):                    # saltos dobles: 2^20 pasos sobran
        raiz = raiz[raiz]
    dentro_v = macizo.ravel()[raiz].reshape(alto, ancho)

    yy, xx = np.mgrid[0:alto, 0:ancho]
    dentro_v &= np.nan_to_num(zv, nan=-1) >= zc - DESNIVEL_MAX
    dentro_v &= np.hypot((yy - ly) * my, (xx - lx) * mx) <= RADIO_MAX
    dentro = np.zeros(z.shape, bool)
    dentro[y0:y0 + alto, x0:x0 + ancho] = dentro_v
    return dentro


def cima_en_rejilla(t, z, paso_y, paso_x, lat, lon, radio=8):
    """La celda más alta cerca del punto de OSM (que no siempre cae en la cima)."""
    fy, fx = t.indice(lat, lon)
    y, x = int(round(fy / paso_y)), int(round(fx / paso_x))
    v = z[y - radio:y + radio + 1, x - radio:x + radio + 1]
    dy, dx = np.unravel_index(np.nanargmax(v), v.shape)
    return y - radio + dy, x - radio + dx


def latlon(t, y, x, paso_y, paso_x):
    lat = t.lat_max - (y * paso_y) / (t.alto - 1) * (t.lat_max - t.lat_min)
    lon = t.lon_min + (x * paso_x) / (t.ancho - 1) * (t.lon_max - t.lon_min)
    return lat, lon


def punto_cota_cercano(lat, lon):
    """El punto del motor COTA más cercano: su columna da el tiempo."""
    prev = json.loads(PREVISION.read_text())
    mejor = None
    for sid, s in prev["sectores"].items():
        for nivel, c in s["cotas"].items():
            d = math.hypot((c["lat"] - lat) * 111.32, (c["lon"] - lon) * 111.32 * math.cos(math.radians(lat)))
            if mejor is None or d < mejor[0]:
                mejor = (d, sid, nivel, c["ref"])
    return {"sector": mejor[1], "nivel": mejor[2], "ref": mejor[3], "km": round(mejor[0], 1)}


def contorno(t, m, py, px):
    """Polígonos (GeoJSON, lon/lat) de una máscara de cara, para dibujarla
    sobre el terreno en 3D. Contorno a media celda y un punto de cada tres."""
    ys, xs = np.nonzero(m)
    y0, y1, x0, x1 = ys.min() - 2, ys.max() + 3, xs.min() - 2, xs.max() + 3
    sub = m[y0:y1, x0:x1].astype(float)
    # Sólo hace falta al construir: el workflow no la instala, y los tests
    # importan este módulo.
    import contourpy
    gen = contourpy.contour_generator(z=sub, fill_type=contourpy.FillType.OuterOffset)
    puntos, cortes = gen.filled(0.5, 1.5)
    poligonos = []
    for pts, off in zip(puntos, cortes):
        anillos = []
        for a, b in zip(off[:-1], off[1:]):
            anillo = pts[a:b]
            if len(anillo) < 8:
                continue
            anillo = np.vstack([anillo[::3], anillo[:1]])
            ll = [latlon(t, y0 + yy, x0 + xx, py, px) for xx, yy in anillo]
            anillos.append([[round(lo, 5), round(la, 5)] for la, lo in ll])
        if anillos:
            poligonos.append(anillos)
    return poligonos


def media_circular(grados):
    r = np.radians(grados)
    return float(np.degrees(np.arctan2(np.sin(r).mean(), np.cos(r).mean())) % 360)


# Zonas del Butlletí de Perill d'Allaus del ICGC. El WFS da los polígonos;
# la API del boletín (que el navegador consulta en directo) las numera así.
WFS_ZONAS = ("https://geoserveis.icgc.cat/geoserver/nivoallaus/wfs?service=WFS&version=2.0.0"
             "&request=GetFeature&typeNames=nivoallaus:zonesnivoclima&outputFormat=application/json"
             "&srsName=EPSG:4326")
CACHE_ZONAS = RAIZ / "cache" / "icgc" / "zonesnivoclima.json"
ID_BPA = {"aran": 1, "ribagor": 2, "pallaresa": 3, "perafita": 4, "cadi": 5, "prepirineu": 6, "ter": 7}


def zonas_bpa():
    """Polígonos de las zonas del boletín (caché local, no versionada).
    Sólo la Val d'Aran: el ICGC no cubre Aragón. Las zonas del boletín del
    Pirineo aragonés las pone `travesia_aludes`, al acabar."""
    if Z["boletin"] != "icgc":
        return []
    if not CACHE_ZONAS.exists():
        import ssl
        import urllib.request
        import certifi
        ctx = ssl.create_default_context(cafile=certifi.where())
        with urllib.request.urlopen(WFS_ZONAS, timeout=120, context=ctx) as r:
            escribe_json(CACHE_ZONAS, json.load(r), marca=False)
    zonas = []
    for f in json.loads(CACHE_ZONAS.read_text())["features"]:
        nombre = f["properties"]["ZONA"]
        clave = nombre.lower().replace("í", "i").split()[0]
        polis = f["geometry"]["coordinates"] if f["geometry"]["type"] == "MultiPolygon" else [f["geometry"]["coordinates"]]
        id_bpa = next((v for k, v in ID_BPA.items() if clave.startswith(k)), None)
        zonas.append({"nombre": nombre, "id": id_bpa, "anillos": [p[0] for p in polis]})
    return zonas


def _dentro(lon, lat, anillo):
    dentro = False
    for (x1, y1), (x2, y2) in zip(anillo, anillo[1:] + anillo[:1]):
        if (y1 > lat) != (y2 > lat) and lon < x1 + (lat - y1) * (x2 - x1) / (y2 - y1):
            dentro = not dentro
    return dentro


def zona_de(zonas, lat, lon):
    for z in zonas:
        if any(_dentro(lon, lat, a) for a in z["anillos"]):
            return {"nombre": z["nombre"], "id_bpa": z["id"]}
    return None


def perfil_ruta(t, lineas, n_sol=8):
    """Perfil de un itinerario sobre el MDT05: puntos cada ~60 m con altitud y
    pendiente, y `n_sol` puntos repartidos por altitud con su horizonte real
    para el sol. Se orienta de abajo arriba (la subida)."""
    pts = [p for l in lineas for p in l]
    if len(pts) < 2:
        return None
    dentro = [p for p in pts if t.altura(p[0], p[1]) is not None]
    if len(dentro) < 0.8 * len(pts):
        return None                      # se sale del relieve descargado
    # puntos densos cada ~60 m
    densos = [pts[0]]
    for a, b in zip(pts, pts[1:]):
        d = math.hypot((b[0] - a[0]) * 111320, (b[1] - a[1]) * 111320 * math.cos(math.radians(a[0])))
        k = max(1, int(d // 60))
        densos += [[a[0] + (b[0] - a[0]) * i / k, a[1] + (b[1] - a[1]) * i / k] for i in range(1, k + 1)]
    zs = [t.altura(la, lo) for la, lo in densos]
    # Sin altura o sin pendiente (junto a la frontera, en el Valle de Tena) el
    # punto no cuenta. En la Val d'Aran todos la tienen.
    ok = [(p, z) for p, z in zip(densos, zs)
          if z is not None and not math.isnan(t.pendiente_orientacion(p[0], p[1])[0])]
    if len(ok) < 2:
        return None
    if ok[0][1] > ok[-1][1]:
        ok.reverse()                     # de abajo arriba
    perfil, dist = [], 0.0
    for i, (p, z) in enumerate(ok):
        if i:
            q = ok[i - 1][0]
            dist += math.hypot((p[0] - q[0]) * 111320, (p[1] - q[1]) * 111320 * math.cos(math.radians(p[0])))
        pe, _ = t.pendiente_orientacion(p[0], p[1])
        perfil.append([round(dist), round(z), round(pe)])
    # puntos de sol: los más cercanos a n_sol cotas equiespaciadas
    zmin, zmax = min(z for _, z in ok), max(z for _, z in ok)
    sol = []
    for j in range(n_sol):
        objetivo = zmin + (zmax - zmin) * (j + 0.5) / n_sol
        p, z = min(ok, key=lambda pz: abs(pz[1] - objetivo))
        pe, orr = t.pendiente_orientacion(p[0], p[1])
        sol.append({"lat": round(p[0], 5), "lon": round(p[1], 5), "z": round(z), "pend": round(pe, 1),
                    "ori": round(orr), "horizonte": [round(a) for a in t.horizonte(p[0], p[1])]})
    pend = [x[2] for x in perfil]
    return {"perfil": perfil[::2], "sol": sol, "z_baja": round(zmin), "z_alta": round(zmax),
            "largo_m": round(dist),
            "pct_30": round(100 * sum(1 for v in pend if v >= 30) / len(pend)),
            "pct_35": round(100 * sum(1 for v in pend if v >= 35) / len(pend))}


def main():
    t = Terreno(MOSAICO)
    osm = json.loads(OSM.read_text())
    rutas_c2c = json.loads(C2C.read_text())["rutas"] if C2C.exists() else []
    picos = une_picos({p["nombre"]: p for p in osm["picos"]}, cumbres_c2c(rutas_c2c))
    # Sin relieve debajo no hay caras: en el Valle de Tena, los picos del lado
    # francés (el MDT05 no llega). Los de la cresta fronteriza se quedan, con
    # las caras que caen en España. En la Val d'Aran no quita ninguno.
    picos = {n: p for n, p in picos.items() if t.altura(p["lat"], p["lon"]) is not None}

    # Rejilla de cálculo a ~10 m (5 m en latitud no aporta para esto y
    # multiplica el tiempo de la búsqueda).
    py, px = 2, 3
    z, my, mx = rejilla(t, py, px)
    pend, ori = pendiente_y_orientacion(z, my, mx)
    yy, xx = np.mgrid[0:z.shape[0], 0:z.shape[1]]

    # Rejilla del mapa (~15 m) y su imagen de etiquetas.
    zm, mym, mxm = rejilla(t, PASO_MAPA, round(PASO_MAPA * t.m_por_px_lat / t.m_por_px_lon))
    pasox_mapa = round(PASO_MAPA * t.m_por_px_lat / t.m_por_px_lon)
    # 16 bits: con las cimas de Vielha pasan de 255 caras (rojo + 256 × verde en el PNG).
    etiquetas = np.zeros(zm.shape, np.uint16)

    # Primero todas las montañas; donde dos cimas del piloto se reparten la
    # misma ladera, se la queda la más cercana.
    trazados = [[q for l in it["lineas"] for q in l] for it in osm["itinerarios"]]
    trazados += [[q for l in r["lineas"] for q in l] for r in rutas_c2c if r["lineas"]]
    # Un itinerario sin trazado GPS también dice hasta qué cima llega: la
    # cima asociada en camptocamp cuenta como punto del itinerario.
    trazados += [[(c["lat"], c["lon"])] for c in cumbres_c2c(rutas_c2c)]
    CIMAS = elige_cimas(picos, [p for p in trazados if p])
    print(f"{len(CIMAS)} cimas: {', '.join(CIMAS)}")
    centros = {n: cima_en_rejilla(t, z, py, px, picos[n]["lat"], picos[n]["lon"]) for n in CIMAS}
    # Una cima que sólo está en camptocamp y cuyo punto no cae en la cumbre
    # (el relieve se aparta de su cota más de COTA_C2C_M) no se usa: sus caras
    # serían las de otro sitio.
    fuera = [n for n in CIMAS if not picos[n].get("osm")
             and abs(float(z[centros[n]]) - float(picos[n]["ele"])) > COTA_C2C_M]
    for n in fuera:
        print(f"  fuera {n}: camptocamp dice {picos[n]['ele']} m y el relieve {float(z[centros[n]]):.0f} m")
    CIMAS = [n for n in CIMAS if n not in fuera]
    # Cada montaña se guarda recortada a su ventana (RADIO_MAX alrededor de la
    # cima): con 122 cimas en el Valle de Tena, una máscara del tamaño del
    # mapa por cima eran 1,6 GB y el Mac tiraba de disco durante horas.
    r = int(RADIO_MAX / min(my, mx)) + 2

    def recorta(n):
        cy, cx = centros[n]
        y0, x0 = max(0, cy - r), max(0, cx - r)
        return y0, x0, montana(z, cy, cx, my, mx)[y0:cy + r + 1, x0:cx + r + 1]
    montanas = {n: recorta(n) for n in CIMAS}
    # Ladera compartida: para la cima más cercana. Sólo se miden las celdas
    # comunes, y sólo entre cimas cuyas ventanas se tocan (el resultado es el
    # mismo: dos montañas lejanas no comparten ninguna celda).
    for n in CIMAS:
        y0, x0, a = montanas[n]
        for otra in CIMAS:
            if otra == n:
                continue
            oy0, ox0, b = montanas[otra]
            iy0, ix0 = max(y0, oy0), max(x0, ox0)
            iy1, ix1 = min(y0 + a.shape[0], oy0 + b.shape[0]), min(x0 + a.shape[1], ox0 + b.shape[1])
            if iy0 >= iy1 or ix0 >= ix1:
                continue
            ys, xs = np.nonzero(a[iy0 - y0:iy1 - y0, ix0 - x0:ix1 - x0] & b[iy0 - oy0:iy1 - oy0, ix0 - ox0:ix1 - ox0])
            if not len(ys):
                continue
            ys, xs = ys + iy0, xs + ix0
            (cy, cx), (oy, ox) = centros[n], centros[otra]
            quita = np.hypot((ys - oy) * my, (xs - ox) * mx) < np.hypot((ys - cy) * my, (xs - cx) * mx)
            a[ys[quita] - y0, xs[quita] - x0] = False

    zonas = zonas_bpa()
    cimas = []
    for nombre in CIMAS:
        p = picos[nombre]
        cy, cx = centros[nombre]
        zc = float(z[cy, cx])
        y0, x0, sub = montanas[nombre]
        dentro = np.zeros(z.shape, bool)
        dentro[y0:y0 + sub.shape[0], x0:x0 + sub.shape[1]] = sub
        rumbo = (np.degrees(np.arctan2((xx - cx) * mx, -(yy - cy) * my)) % 360)
        lejos = np.hypot((yy - cy) * my, (xx - cx) * mx) > 40
        lat_c, lon_c = latlon(t, cy, cx, py, px)
        caras = []
        for cara, centro in CARAS:
            dif = (rumbo - centro + 180) % 360 - 180
            # Sin pendiente (junto a la frontera, donde el relieve no sigue)
            # la celda no cuenta: en la Val d'Aran no hay ninguna así.
            m = dentro & lejos & (np.abs(dif) <= 45) & ~np.isnan(pend)
            n = int(m.sum())
            if n < 50:
                continue
            idx = len(caras)
            zs = z[m]
            ps = pend[m]
            # Muestras de sol: el centro de cinco franjas de altitud.
            cortes = np.quantile(zs, np.linspace(0, 1, MUESTRAS + 1))
            muestras = []
            for i in range(MUESTRAS):
                franja = m & (z >= cortes[i]) & (z <= cortes[i + 1])
                if not franja.any():
                    continue
                fy, fx = yy[franja].mean(), xx[franja].mean()
                # la celda de la franja más cercana a su centro
                k = np.argmin((yy[franja] - fy) ** 2 + (xx[franja] - fx) ** 2)
                y, x = int(yy[franja][k]), int(xx[franja][k])
                la, lo = latlon(t, y, x, py, px)
                pe, orr = t.pendiente_orientacion(la, lo)
                if math.isnan(pe):           # junto a la frontera: la de la rejilla
                    pe, orr = float(pend[y, x]), float(ori[y, x])
                muestras.append({"lat": round(la, 5), "lon": round(lo, 5), "z": round(float(z[y, x])),
                                 "pend": round(pe, 1), "ori": round(orr),
                                 "horizonte": [round(a) for a in t.horizonte(la, lo)]})
            caras.append({
                "id": f"{nombre}|{cara}", "cara": cara,
                "area_ha": round(n * my * mx / 1e4),
                "z_alta": round(zc), "z_baja": round(float(zs.min())),
                "orientacion": round(media_circular(ori[m])),
                "pendiente_media": round(float(ps.mean()), 1),
                "pct_30_35": round(float(((ps >= 30) & (ps < 35)).mean() * 100)),
                "pct_35_40": round(float(((ps >= 35) & (ps < 40)).mean() * 100)),
                "pct_40": round(float((ps >= 40).mean() * 100)),
                "muestras": muestras,
                "centro": [round(v, 5) for v in latlon(t, float(yy[m].mean()), float(xx[m].mean()), py, px)],
                "poligonos": contorno(t, m, py, px),
            })
            # Etiqueta en el mapa: 1 + índice global de cara.
            n_global = sum(len(c["caras"]) for c in cimas) + idx + 1
            fy_m = (yy[m] * py / PASO_MAPA).astype(int)
            fx_m = (xx[m] * px / pasox_mapa).astype(int)
            ok = (fy_m < etiquetas.shape[0]) & (fx_m < etiquetas.shape[1])
            etiquetas[fy_m[ok], fx_m[ok]] = n_global
        cimas.append({"nombre": nombre, "alias": p.get("alias"), "ele_osm": p["ele"], "z": round(zc),
                      "lat": round(lat_c, 5), "lon": round(lon_c, 5), "osm": p.get("osm"),
                      "c2c": p.get("c2c"),
                      "resenas": resenas_de(rutas_c2c, (p["lat"], p["lon"])),
                      "tiempo_de": punto_cota_cercano(lat_c, lon_c),
                      "zona_aludes": zona_de(zonas, lat_c, lon_c), "caras": caras})
        print(f"{nombre}: {round(zc)} m, {len(caras)} caras "
              + ", ".join(f"{c['cara']} {c['z_baja']}–{c['z_alta']} m {c['pct_35_40'] + c['pct_40']}% >35°"
                          for c in caras))

    # --- imágenes del mapa
    mpend, _ = pendiente_y_orientacion(zm, mym, mxm)
    # Relieve sombreado: luz del noroeste a 45°, la convención cartográfica.
    gy, gx = np.gradient(zm, mym, mxm)
    az, alt = math.radians(315), math.radians(45)
    lx, ly, lz = math.sin(az) * math.cos(alt), -math.cos(az) * math.cos(alt), math.sin(alt)
    norm = np.sqrt(gx ** 2 + gy ** 2 + 1)
    luz = np.clip((-gx * lx - gy * ly + lz) / norm, 0, 1)
    luz = np.nan_to_num(luz, nan=1.0)
    # Del hielo (#EDF4F8) al piedra (#37465B), la paleta del libro.
    claro, oscuro = np.array([237, 244, 248]), np.array([55, 70, 91])
    rgb = (oscuro + (claro - oscuro) * (0.25 + 0.75 * luz[..., None])).astype(np.uint8)
    guarda_imagen(Image.fromarray(rgb), DATOS / "travesia_relieve.jpg", "JPEG", quality=82)

    # Pendientes, la convención de los mapas de aludes (no está en el libro).
    capa = np.zeros(zm.shape + (4,), np.uint8)
    for lo_, hi_, col in [(30, 35, (245, 158, 11)), (35, 40, (239, 68, 68)), (40, 90, (124, 58, 237))]:
        capa[(mpend >= lo_) & (mpend < hi_)] = (*col, 115)
    guarda_imagen(Image.fromarray(capa, "RGBA"), DATOS / "travesia_pendientes.png", "PNG", optimize=True)
    rgb = np.zeros((*etiquetas.shape, 3), np.uint8)
    rgb[..., 0], rgb[..., 1] = etiquetas & 255, etiquetas >> 8
    guarda_imagen(Image.fromarray(rgb, "RGB"), DATOS / "travesia_caras.png", "PNG", optimize=True)

    # Itinerarios: OSM (ODbL) y camptocamp (CC BY-SA), cada uno con su fuente.
    itinerarios, vistos = [], set()
    # Los con nombre primero: una relación de OSM repite el trazado de su vía.
    for it in sorted(osm["itinerarios"], key=lambda i: i["nombre"] is None):
        clave = json.dumps(it["lineas"])
        if clave in vistos:
            continue
        vistos.add(clave)
        if it["nombre"]:
            it = {**it, "nombre": it["nombre"].removeprefix("skitour:").strip()}
        pr = perfil_ruta(t, it["lineas"])
        extra = {**pr, "zona_aludes": zona_de(zonas, pr["sol"][-1]["lat"], pr["sol"][-1]["lon"])} if pr else {}
        itinerarios.append({**it, "fuente": "OSM", "titulo": it["nombre"] or "Itinerario sin nombre", **extra})
    if C2C.exists():
        c2c = json.loads(C2C.read_text())
        for r in c2c["rutas"]:
            if not r["lineas"]:
                continue
            pr = perfil_ruta(t, r["lineas"])
            if pr is None:
                continue
            itinerarios.append({**{k: r[k] for k in ("id", "cima", "titulo", "url", "dificultad", "labande",
                                                      "exposicion", "orientaciones", "desnivel")},
                                "fuente": "camptocamp", "nombre": f"{r['cima']} · {r['titulo']}".strip(" ·"),
                                "lineas": r["lineas"],
                                "zona_aludes": zona_de(zonas, pr["sol"][-1]["lat"], pr["sol"][-1]["lon"]), **pr})
        print(f"{sum(1 for i in itinerarios if i['fuente'] == 'camptocamp')} itinerarios de camptocamp "
              f"con trazado dentro del relieve (de {len(c2c['rutas'])})")

    escribe_json(DATOS / "travesia.json", {
        "piloto": True,
        "caja": {"lat_max": t.lat_max, "lat_min": t.lat_min, "lon_min": t.lon_min, "lon_max": t.lon_max},
        "mapa": {"ancho": int(zm.shape[1]), "alto": int(zm.shape[0]),
                 "relieve": "travesia_relieve.jpg", "pendientes": "travesia_pendientes.png",
                 "caras": "travesia_caras.png"},
        "metodo": {
            "montana": f"macizo unido a la cima a menos de {MACIZO} m bajo ella, más las laderas "
                       "cuya subida por máxima pendiente (relieve suavizado ~50 m) desemboca en él; "
                       f"hasta {DESNIVEL_MAX} m por debajo y {RADIO_MAX / 1000:g} km",
            "caras": "cuatro sectores de 90° por el rumbo desde la cima",
            "sol": f"{MUESTRAS} puntos por cara con su horizonte real (72 rumbos, 8 km)",
            "pendientes": "MDT05 a ~15 m; 30–35°, 35–40° y ≥ 40°",
        },
        "fuentes": ["Relieve: IGN MDT05 (CC BY 4.0)",
                    "Cimas e itinerarios: OpenStreetMap (ODbL)",
                    "Cimas sin pico en OSM y reseñas: camptocamp.org (CC BY-SA)",
                    "Itinerarios: camptocamp.org (CC BY-SA); lo derivado de ellos, con la misma licencia",
                    {"icgc": "Zonas y boletín de aludes: ICGC (consulta en directo; licencia de la capa por confirmar)",
                     "aemet": FUENTE_ALUDES,
                     # Hasta el 2026-12-14 Andorra salía como «AEMET»: era falso.
                     "andorra": "Boletín de aludes: Servei Meteorològic d'Andorra (enlazado; COTA no lo lee)",
                     "ninguno": "Boletín de aludes: no se publica ninguno oficial para esta zona"}[Z["boletin"]]],
        "cimas": cimas,
        "itinerarios": itinerarios,
        # Pueblos, para ubicarse (OSM, place=town|village|hamlet).
        "pueblos": [{k: p[k] for k in ("nombre", "tipo", "lat", "lon")} for p in osm.get("pueblos", [])
                    if t.lat_min <= p["lat"] <= t.lat_max and t.lon_min <= p["lon"] <= t.lon_max],
    })
    print(f"Mapa {zm.shape[1]} x {zm.shape[0]} px")
    if Z["boletin"] == "aemet":
        from construccion import travesia_aludes
        travesia_aludes.main()


if __name__ == "__main__":
    main()
