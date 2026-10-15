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

Entrada: cache/dem/mosaico_travesia.npz. Si falta, se descarga:
  .venv/bin/python -c "from construccion import dem_descarga as d; \\
      d.main(42.58, 42.78, 0.82, 1.10, 'mosaico_travesia.npz')"

Uso: .venv/bin/python -m construccion.travesia
"""
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image

from construccion.solar import Terreno
from cota.escritura import escribe_json, guarda_imagen

RAIZ = Path(__file__).resolve().parent.parent
MOSAICO = RAIZ / "cache" / "dem" / "mosaico_travesia.npz"
OSM = RAIZ / "datos_internos" / "travesia_osm.json"
PREVISION = RAIZ / "web" / "datos" / "prevision.json"
DATOS = RAIZ / "web" / "datos"

# Cimas del piloto, elegidas por COTA entre las de OSM (más de 2.600 m, a
# menos de ~11 km de Baqueira y con caras variadas). Javier las valida.
CIMAS = ["Montardo", "Tuc de Marimanha", "Tuc de Bonabé", "Pui de la Bonaigua", "Pic de Saboredo"]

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


def media_circular(grados):
    r = np.radians(grados)
    return float(np.degrees(np.arctan2(np.sin(r).mean(), np.cos(r).mean())) % 360)


def main():
    t = Terreno(MOSAICO)
    osm = json.loads(OSM.read_text())
    picos = {p["nombre"]: p for p in osm["picos"]}

    # Rejilla de cálculo a ~10 m (5 m en latitud no aporta para esto y
    # multiplica el tiempo de la búsqueda).
    py, px = 2, 3
    z, my, mx = rejilla(t, py, px)
    pend, ori = pendiente_y_orientacion(z, my, mx)
    yy, xx = np.mgrid[0:z.shape[0], 0:z.shape[1]]

    # Rejilla del mapa (~15 m) y su imagen de etiquetas.
    zm, mym, mxm = rejilla(t, PASO_MAPA, round(PASO_MAPA * t.m_por_px_lat / t.m_por_px_lon))
    pasox_mapa = round(PASO_MAPA * t.m_por_px_lat / t.m_por_px_lon)
    etiquetas = np.zeros(zm.shape, np.uint8)

    # Primero todas las montañas; donde dos cimas del piloto se reparten la
    # misma ladera, se la queda la más cercana.
    centros = {n: cima_en_rejilla(t, z, py, px, picos[n]["lat"], picos[n]["lon"]) for n in CIMAS}
    montanas = {n: montana(z, *centros[n], my, mx) for n in CIMAS}
    distancia = {n: np.hypot((yy - cy) * my, (xx - cx) * mx) for n, (cy, cx) in centros.items()}
    for n in CIMAS:
        for otra in CIMAS:
            if otra != n:
                montanas[n] &= ~(montanas[otra] & (distancia[otra] < distancia[n]))

    cimas = []
    for nombre in CIMAS:
        p = picos[nombre]
        cy, cx = centros[nombre]
        zc = float(z[cy, cx])
        dentro = montanas[nombre]
        rumbo = (np.degrees(np.arctan2((xx - cx) * mx, -(yy - cy) * my)) % 360)
        lejos = np.hypot((yy - cy) * my, (xx - cx) * mx) > 40
        lat_c, lon_c = latlon(t, cy, cx, py, px)
        caras = []
        for cara, centro in CARAS:
            dif = (rumbo - centro + 180) % 360 - 180
            m = dentro & lejos & (np.abs(dif) <= 45)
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
                muestras.append({"lat": round(la, 5), "lon": round(lo, 5), "z": round(float(z[y, x])),
                                 "pend": round(pe, 1), "ori": round(orr),
                                 "horizonte": [round(a, 1) for a in t.horizonte(la, lo)]})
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
            })
            # Etiqueta en el mapa: 1 + índice global de cara.
            n_global = sum(len(c["caras"]) for c in cimas) + idx + 1
            fy_m = (yy[m] * py / PASO_MAPA).astype(int)
            fx_m = (xx[m] * px / pasox_mapa).astype(int)
            ok = (fy_m < etiquetas.shape[0]) & (fx_m < etiquetas.shape[1])
            etiquetas[fy_m[ok], fx_m[ok]] = n_global
        cimas.append({"nombre": nombre, "ele_osm": p["ele"], "z": round(zc),
                      "lat": round(lat_c, 5), "lon": round(lon_c, 5), "osm": p["osm"],
                      "tiempo_de": punto_cota_cercano(lat_c, lon_c), "caras": caras})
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
    guarda_imagen(Image.fromarray(etiquetas, "L"), DATOS / "travesia_caras.png", "PNG", optimize=True)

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
                    "Cimas e itinerarios: OpenStreetMap (ODbL)"],
        "cimas": cimas,
        "itinerarios": osm["itinerarios"],
    })
    print(f"Mapa {zm.shape[1]} x {zm.shape[0]} px")


if __name__ == "__main__":
    main()
