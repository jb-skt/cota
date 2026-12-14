#!/usr/bin/env python3
"""Teselas de relieve para la vista 3D de la travesía (MapLibre).

Convierte el MDT05 del IGN (cache/dem/mosaico_travesia.npz) en teselas
**Terrarium** (PNG de 256 px; altura = R·256 + G + B/256 − 32768) en la
cuadrícula web estándar, zooms 8 a 13. En el zoom 13 una tesela de 256 px
cubre ~3,6 km: ~14 m por píxel, de sobra para leer la montaña en 3D. Más
allá, MapLibre amplía la del 13.

Todo sale de nuestro relieve, sin servicios de terceros. Fuera de la caja
del piloto se repite el borde (clamp), y el mapa no deja ir más allá.

Al norte de la frontera (Valle de Tena) el MDT05 no tiene altura: se
rellena con la del borde más cercano, para que el 3D no caiga en un pozo.

Uso: [COTA_TRAVESIA=tena] .venv/bin/python -m construccion.travesia_teselas
"""
import math
from pathlib import Path

import numpy as np
from PIL import Image

from construccion.solar import Terreno
from construccion.travesia_zona import Z
from cota.escritura import guarda_imagen

RAIZ = Path(__file__).resolve().parent.parent
MOSAICO = Z["mosaico"]
DESTINO = Z["web"] / "terreno"
ZOOMS = range(8, 14)
LADO = 256


def tesela_de(lon, lat, z):
    n = 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
    return x, y


def rellena(z, paso=8):
    """Los huecos sin dato, con la altura del borde más cercano: se crece
    desde lo que sí tiene dato sobre una rejilla 8 veces más gruesa (~40 m)
    y se lleva de vuelta. Sin huecos, igual que antes."""
    hueco = np.isnan(z)
    if not hueco.any():
        return z
    g = z[::paso, ::paso].copy()
    while np.isnan(g).any():
        p = np.pad(g, 1, mode="edge")
        vecinos = np.stack([p[1 + dy:1 + dy + g.shape[0], 1 + dx:1 + dx + g.shape[1]]
                            for dy in (-1, 0, 1) for dx in (-1, 0, 1)])
        cuenta = (~np.isnan(vecinos)).sum(0)
        suma = np.nansum(vecinos, 0)
        nuevo = np.isnan(g) & (cuenta > 0)
        if not nuevo.any():
            break
        g[nuevo] = suma[nuevo] / cuenta[nuevo]
    yy, xx = np.nonzero(hueco)
    fuera = z.copy()
    fuera[yy, xx] = g[np.minimum(yy // paso, g.shape[0] - 1), np.minimum(xx // paso, g.shape[1] - 1)]
    return fuera


def main():
    t = Terreno(MOSAICO)
    z = rellena(t.z)
    z_ok = np.nan_to_num(z, nan=float(np.nanmin(t.z)))
    total = 0
    for z in ZOOMS:
        x0, y0 = tesela_de(t.lon_min, t.lat_max, z)
        x1, y1 = tesela_de(t.lon_max, t.lat_min, z)
        n = 2 ** z
        for tx in range(int(x0), int(x1) + 1):
            for ty in range(int(y0), int(y1) + 1):
                # centro de cada píxel de la tesela → lon/lat → índice del MDT
                px = (tx + (np.arange(LADO) + 0.5) / LADO) / n
                py = (ty + (np.arange(LADO) + 0.5) / LADO) / n
                lon = px * 360 - 180
                lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * py))))
                fy = (t.lat_max - lat) / (t.lat_max - t.lat_min) * (t.alto - 1)
                fx = (lon - t.lon_min) / (t.lon_max - t.lon_min) * (t.ancho - 1)
                fy = np.clip(fy, 0, t.alto - 1.001)[:, None]
                fx = np.clip(fx, 0, t.ancho - 1.001)[None, :]
                y0i, x0i = fy.astype(int), fx.astype(int)
                dy, dx = fy - y0i, fx - x0i
                h = (z_ok[y0i, x0i] * (1 - dy) * (1 - dx) + z_ok[y0i + 1, x0i] * dy * (1 - dx)
                     + z_ok[y0i, x0i + 1] * (1 - dy) * dx + z_ok[y0i + 1, x0i + 1] * dy * dx)
                v = np.clip(h + 32768, 0, 65535.99)
                r = np.floor(v / 256)
                g = np.floor(v - r * 256)
                b = np.floor((v - r * 256 - g) * 256)
                rgb = np.stack([r, g, b], axis=-1).astype(np.uint8)
                guarda_imagen(Image.fromarray(rgb, "RGB"), DESTINO / str(z) / str(tx) / f"{ty}.png",
                              "PNG", optimize=True)
                total += 1
        print(f"z{z}: x {int(x0)}–{int(x1)}, y {int(y0)}–{int(y1)}")
    peso = sum(f.stat().st_size for f in DESTINO.rglob("*.png"))
    print(f"{total} teselas, {peso / 1e6:.1f} MB en {DESTINO.relative_to(RAIZ)}")


if __name__ == "__main__":
    main()
