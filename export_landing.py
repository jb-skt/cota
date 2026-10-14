#!/usr/bin/env python3
"""Prepara el mapa plano de la landing: un panorámica de la estación al estilo
de los mapas de pistas, pero con geometría y relieve reales.

Genera:
  web/datos/relieve_landing.png  relieve sombreado del dominio esquiable,
                                 estilizado (no fotorrealista), 1 sola imagen
  web/datos/landing_mapa.json    pistas, remontes, cimas y cotas ya proyectados
                                 a píxeles de esa imagen, listos para dibujar

Todo sale de lo que ya tenemos: MDT05 del IGN y geometría de OpenStreetMap.
El frontend no proyecta nada: recibe píxeles y pinta.

Uso: .venv/bin/python export_landing.py
"""
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

RAIZ = Path(__file__).parent
DIR_DATOS = RAIZ / "web" / "datos"
MOSAICO = RAIZ / "dem_cache" / "mosaico.npz"

# Encuadre ajustado a la extension real de pistas y remontes (calculada desde
# los GeoJSON) mas un margen de 0,004 grados: sin terreno vacio de relleno.
LAT_MIN, LAT_MAX = 42.645, 42.750
LON_MIN, LON_MAX = 0.929, 1.008
ANCHO_PX = 1800  # el alto se deduce para no deformar


def tinte(z, zmin, zmax):
    """Paleta de mapa de montaña: valle verde-azulado, media gris, cima nieve.
    Estilizada a propósito — no pretende parecer una foto."""
    paradas = [
        (0.00, (56, 78, 82)),
        (0.22, (84, 108, 110)),
        (0.45, (124, 146, 148)),
        (0.66, (168, 185, 190)),
        (0.84, (214, 224, 230)),
        (1.00, (246, 250, 253)),
    ]
    t = (z - zmin) / max(1e-6, zmax - zmin)
    t = min(1.0, max(0.0, t))
    for (t0, c0), (t1, c1) in zip(paradas, paradas[1:]):
        if t <= t1:
            f = (t - t0) / (t1 - t0)
            return tuple(c0[k] + (c1[k] - c0[k]) * f for k in range(3))
    return paradas[-1][1]


def main():
    d = np.load(MOSAICO)
    elev = d["elev"].astype(np.float64)
    lat_max, lat_min = float(d["lat_max"]), float(d["lat_min"])
    lon_min, lon_max = float(d["lon_min"]), float(d["lon_max"])
    alto_src, ancho_src = elev.shape

    # recorte al encuadre de la landing
    def fila(lat): return (lat_max - lat) / (lat_max - lat_min) * (alto_src - 1)
    def col(lon): return (lon - lon_min) / (lon_max - lon_min) * (ancho_src - 1)

    f0, f1 = int(fila(LAT_MAX)), int(fila(LAT_MIN))
    c0, c1 = int(col(LON_MIN)), int(col(LON_MAX))
    recorte = elev[f0:f1, c0:c1]
    print(f"Recorte del MDT: {recorte.shape[1]}x{recorte.shape[0]} px "
          f"({recorte.min():.0f}-{recorte.max():.0f} m)")

    # proporción real en metros (la longitud se acorta con el coseno de la latitud)
    lat_media = (LAT_MIN + LAT_MAX) / 2
    m_lat = (LAT_MAX - LAT_MIN) * 111320.0
    m_lon = (LON_MAX - LON_MIN) * 111320.0 * math.cos(math.radians(lat_media))
    alto_px = int(round(ANCHO_PX * m_lat / m_lon))
    print(f"Imagen: {ANCHO_PX}x{alto_px} px para {m_lon/1000:.1f}x{m_lat/1000:.1f} km")

    # remuestreo al tamaño de salida
    ys = np.linspace(0, recorte.shape[0] - 1, alto_px)
    xs = np.linspace(0, recorte.shape[1] - 1, ANCHO_PX)
    y0 = np.floor(ys).astype(int); x0 = np.floor(xs).astype(int)
    y1 = np.minimum(y0 + 1, recorte.shape[0] - 1)
    x1 = np.minimum(x0 + 1, recorte.shape[1] - 1)
    dy = (ys - y0)[:, None]; dx = (xs - x0)[None, :]
    z = (recorte[np.ix_(y0, x0)] * (1 - dy) * (1 - dx) + recorte[np.ix_(y1, x0)] * dy * (1 - dx)
         + recorte[np.ix_(y0, x1)] * (1 - dy) * dx + recorte[np.ix_(y1, x1)] * dy * dx)

    # suavizado: en un mapa ilustrado interesa la forma, no cada roca
    pad = np.pad(z, 2, mode="edge")
    z = sum(pad[i:i + alto_px, j:j + ANCHO_PX] for i in range(5) for j in range(5)) / 25.0

    # sombreado con dos luces: una principal del NO y un relleno frío opuesto,
    # que es lo que da el aire de lámina pintada en vez de captura de satélite
    paso_x = m_lon / ANCHO_PX
    paso_y = m_lat / alto_px
    gy, gx = np.gradient(z, paso_y, paso_x)
    pendiente = np.arctan(np.hypot(gx, gy))
    aspecto = np.arctan2(gy, -gx)

    def luz(azimut_deg, altura_deg):
        az = math.radians(azimut_deg); al = math.radians(altura_deg)
        return np.clip(np.sin(al) * np.cos(pendiente) +
                       np.cos(al) * np.sin(pendiente) * np.cos(az - aspecto), 0, 1)

    principal = luz(315, 45)
    relleno = luz(135, 60)
    sombra = 0.80 * principal + 0.20 * relleno

    zmin, zmax = float(np.percentile(z, 1)), float(np.percentile(z, 99))
    base = np.zeros((alto_px, ANCHO_PX, 3), dtype=np.float64)
    niveles = np.linspace(zmin, zmax, 48)
    colores = np.array([tinte(v, zmin, zmax) for v in niveles])
    idx = np.clip(((z - zmin) / max(1e-6, zmax - zmin) * 47), 0, 47).astype(int)
    base = colores[idx]

    # Oclusion simple: lo que esta hundido respecto a su entorno se oscurece.
    # Es lo que da profundidad a los circos y a los fondos de valle.
    k = 61
    pad = np.pad(z, k // 2, mode="edge")
    acum = np.zeros_like(z)
    for i in range(0, k, 6):
        for j in range(0, k, 6):
            acum += pad[i:i + alto_px, j:j + ANCHO_PX]
    entorno = acum / ((len(range(0, k, 6))) ** 2)
    hundido = np.clip((entorno - z) / 60.0, 0, 1)

    brillo = np.clip(0.34 + 1.00 * sombra - 0.22 * hundido, 0.12, 1.25)[:, :, None]
    rgb = np.clip(base * brillo, 0, 255).astype(np.uint8)
    img = Image.fromarray(rgb, "RGB").filter(ImageFilter.SMOOTH)
    DIR_DATOS.mkdir(parents=True, exist_ok=True)
    # JPEG, no PNG: esto es una imagen continua tipo foto y en PNG pesa 10x.
    # En una portada ese peso se paga en el primer pintado.
    destino_png = DIR_DATOS / "relieve_landing.jpg"
    img.save(destino_png, "JPEG", quality=84, optimize=True, progressive=True)
    print(f"Relieve: {destino_png} ({destino_png.stat().st_size/1024:.0f} KB)")

    # ---- geometría proyectada a píxeles de ESA imagen ----
    def a_px(lon, lat):
        x = (lon - LON_MIN) / (LON_MAX - LON_MIN) * ANCHO_PX
        y = (LAT_MAX - lat) / (LAT_MAX - LAT_MIN) * alto_px
        return [round(x, 1), round(y, 1)]

    def dentro(puntos):
        return any(0 <= p[0] <= ANCHO_PX and 0 <= p[1] <= alto_px for p in puntos)

    salida = {
        "ancho": ANCHO_PX, "alto": alto_px,
        "area": {"lat_min": LAT_MIN, "lat_max": LAT_MAX,
                 "lon_min": LON_MIN, "lon_max": LON_MAX},
        "km": {"ancho": round(m_lon / 1000, 2), "alto": round(m_lat / 1000, 2)},
        "fuentes": {"relieve": "IGN MDT05 (5 m)", "pistas_remontes": "OpenStreetMap (ODbL)"},
        "pistas": [], "remontes": [], "lugares": [],
    }

    pistas = json.loads((DIR_DATOS / "pistas.geojson").read_text())
    for f in pistas["features"]:
        pts = [a_px(lo, la) for lo, la in f["geometry"]["coordinates"]]
        if not dentro(pts):
            continue
        salida["pistas"].append({
            "nombre": f["properties"]["nombre"],
            "dificultad": f["properties"]["dificultad"],
            "color": f["properties"]["color"],
            "puntos": pts,
        })

    remontes = json.loads((DIR_DATOS / "remontes.geojson").read_text())
    for f in remontes["features"]:
        pts = [a_px(lo, la) for lo, la in f["geometry"]["coordinates"]]
        if not dentro(pts):
            continue
        # el primer punto es la base si está más abajo
        salida["remontes"].append({
            "nombre": f["properties"]["nombre"],
            "subtipo": f["properties"].get("subtipo", ""),
            "puntos": pts,
        })

    lugares = json.loads((DIR_DATOS / "lugares.geojson").read_text())
    for f in lugares["features"]:
        lo, la = f["geometry"]["coordinates"]
        p = a_px(lo, la)
        if not (0 <= p[0] <= ANCHO_PX and 0 <= p[1] <= alto_px):
            continue
        salida["lugares"].append({
            "nombre": f["properties"]["nombre"], "tipo": f["properties"]["tipo"],
            "ele": f["properties"]["ele"], "punto": p,
        })

    destino = DIR_DATOS / "landing_mapa.json"
    destino.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")),
                       encoding="utf-8")
    print(f"Geometría: {len(salida['pistas'])} pistas, {len(salida['remontes'])} remontes, "
          f"{len(salida['lugares'])} lugares -> {destino.stat().st_size/1024:.0f} KB")


if __name__ == "__main__":
    main()
