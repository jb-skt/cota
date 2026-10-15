#!/usr/bin/env python3
"""Genera datos_internos/geometria.json: red de pistas+remontes de Baqueira-Beret en
coordenadas locales (metros), un relieve sombreado (hillshading sobre tinte
por altitud) y un punto de anclaje real por sector+cota para las tarjetas del
mapa interactivo.

Fuentes: relacion OSM "Estacio d'Esqui Baqueira-Beret" (id 2924735) --
remontes (aerialway=*) y pistas (piste:type=*) descargados via Overpass y
cacheados en osm_remontes_raw.json / osm_pistas_raw.json (el servidor publico
de Overpass esta a veces saturado; si hace falta refrescar, borrar el cache y
re-ejecutar con conexion -- probar tambien espejos como
maps.mail.ru/osm/tools/overpass/api/interpreter si overpass-api.de da "too
busy"). Elevacion: API de Open-Meteo (MDT Copernicus).

Uso: .venv/bin/python -m construccion.export_mapa
"""
import base64
import io
import json
import math
import struct
import sys
import urllib.parse
import urllib.request
import ssl
import zlib
from pathlib import Path

from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
# Sectores y su punto central, usados para repartir pistas y remontes. Antes se
# importaban de baqueira_prevision.py, el script de previsión de la app vieja,
# que ya no existe.
SECTORES = {
    "Baqueira": {"lat": 42.6977, "lon": 0.9492, "cotas": [1500, 1800, 2500]},
    "Beret":    {"lat": 42.7230, "lon": 0.9712, "cotas": [1850, 2100, 2600]},
    "Bonaigua": {"lat": 42.6738, "lon": 0.9806, "cotas": [2000, 2200, 2450]},
}

CACHE_REMONTES = RAIZ / "datos_internos" / "osm_remontes_raw.json"
CACHE_PISTAS = RAIZ / "datos_internos" / "osm_pistas_raw.json"

# Origen de la proyeccion local: aproximadamente el centro del dominio.
LAT0 = 42.70
LON0 = 0.965
M_POR_GRADO_LAT = 111_320.0
M_POR_GRADO_LON = 111_320.0 * math.cos(math.radians(LAT0))

# Colores estandar de dificultad de pista (convencion europea / OSM piste:difficulty)
COLOR_DIFICULTAD = {
    "novice": "#3fa34d",       # verde
    "easy": "#1f6fd1",         # azul
    "intermediate": "#d1322f", # rojo
    "advanced": "#1a1a1a",     # negro
    "expert": "#1a1a1a",
    "freeride": "#e2862f",     # naranja (fuera pista / backcountry)
    None: "#8a8278",
}


def proyectar(lat, lon):
    x = (lon - LON0) * M_POR_GRADO_LON
    y = -(lat - LAT0) * M_POR_GRADO_LAT  # y crece hacia el sur en pantalla
    return x, y


def cargar(cache, etiqueta):
    if not cache.exists():
        sys.exit(f"Falta {cache}. Ejecuta primero la descarga de Overpass (ver CLAUDE.md) para {etiqueta}.")
    return json.loads(cache.read_text())["elements"]


# Radio de exclusion (grados, aprox 3.8 km) desde el centro del dominio: OSM
# trae alguna via piste:type/aerialway suelta sin nombre que no es de
# Baqueira-Beret (cayo dentro de la caja de busqueda de Overpass por
# casualidad) y desencuadra el mapa entero. Es un filtro de calidad de datos,
# no una decision de diseño -- si en el futuro se ve un remonte/pista real
# recortado por esto, hay que agrandar el radio o filtrar via diferente.
RADIO_EXCLUSION_GRADOS = 0.075


def dentro_del_dominio(lat_mid, lon_mid):
    return (lat_mid - LAT0) ** 2 + (lon_mid - LON0) ** 2 <= RADIO_EXCLUSION_GRADOS ** 2


def asignar_sector(lat_mid, lon_mid):
    mejor, mejor_d2 = None, None
    for nombre, cfg in SECTORES.items():
        d2 = (lat_mid - cfg["lat"]) ** 2 + (lon_mid - cfg["lon"]) ** 2
        if mejor_d2 is None or d2 < mejor_d2:
            mejor, mejor_d2 = nombre, d2
    return mejor


CACHE_ELEV = RAIZ / "cache" / "elev.json"


def _cargar_cache_elev():
    if CACHE_ELEV.exists():
        bruto = json.loads(CACHE_ELEV.read_text())
        return {tuple(map(float, k.split(","))): v for k, v in bruto.items()}
    return {}


def _guardar_cache_elev(cache):
    bruto = {f"{lat},{lon}": v for (lat, lon), v in cache.items()}
    escribe_json(CACHE_ELEV, bruto, marca=False)


def elevaciones(puntos, ctx):
    """Pide elevacion real (MDT Copernicus via Open-Meteo) para una lista de (lat,lon).
    Cachea en disco (elev_cache.json) porque con miles de puntos Open-Meteo
    tarda y rate-limitea (429) -- reejecutar el script para retocar colores no
    debe volver a pedirlo todo. Con reintento y pausa entre lotes para lo que
    sí sea nuevo."""
    import time
    cache = _cargar_cache_elev()
    resultado = {}
    faltan = [p for p in puntos if p not in cache]
    for p in puntos:
        if p in cache:
            resultado[p] = cache[p]
    if not faltan:
        print(f"  elevacion: {len(puntos)}/{len(puntos)} (cache)")
        return resultado

    CHUNK = 90
    for i in range(0, len(faltan), CHUNK):
        trozo = faltan[i:i + CHUNK]
        lats = ",".join(f"{p[0]:.6f}" for p in trozo)
        lons = ",".join(f"{p[1]:.6f}" for p in trozo)
        url = "https://api.open-meteo.com/v1/elevation?" + urllib.parse.urlencode(
            {"latitude": lats, "longitude": lons}
        )
        espera = 5.0
        for intento in range(9):
            try:
                with urllib.request.urlopen(url, timeout=30, context=ctx) as r:
                    elevs = json.loads(r.read())["elevation"]
                break
            except urllib.error.HTTPError as ex:
                if ex.code in (429, 502, 503, 504) and intento < 8:
                    print(f"    {ex.code}, esperando {espera:.0f}s...")
                    time.sleep(espera)
                    espera *= 1.8
                    continue
                raise
        for p, e in zip(trozo, elevs):
            resultado[p] = e
            cache[p] = e
        print(f"  elevacion {len(resultado)}/{len(puntos)} ({min(i + CHUNK, len(faltan))}/{len(faltan)} nuevos)")
        _guardar_cache_elev(cache)
        time.sleep(4.0)
    return resultado


# --------------------------------------------------------------------------
# Relieve: rejilla de elevacion real -> tinte hipsometrico + hillshading ->
# PNG (sin dependencias: solo zlib de la libreria estandar).
# --------------------------------------------------------------------------
def tinte_hipsometrico(z):
    # Calibrado al rango real de la estacion (~1475-2610 m), no a una montaña
    # generica -- si no, casi todo cae en el extremo claro del degradado.
    paradas = [
        (1450, (58, 68, 58)),
        (1700, (87, 97, 86)),
        (1950, (122, 130, 119)),
        (2150, (159, 165, 157)),
        (2350, (197, 201, 199)),
        (2500, (226, 229, 231)),
        (2650, (248, 249, 251)),
    ]
    if z <= paradas[0][0]:
        return paradas[0][1]
    if z >= paradas[-1][0]:
        return paradas[-1][1]
    for (z0, c0), (z1, c1) in zip(paradas, paradas[1:]):
        if z0 <= z <= z1:
            f = (z - z0) / (z1 - z0)
            return tuple(round(c0[k] + (c1[k] - c0[k]) * f) for k in range(3))
    return paradas[-1][1]


def generar_relieve_png(bbox, ctx, cols=11, filas=20):
    """Rejilla regular sobre el bbox, pide elevacion real, calcula hillshading
    (iluminacion desde el NO, como en un mapa topografico clasico) y lo
    combina con el tinte por altitud. Devuelve bytes PNG."""
    x0, x1, y0, y1 = bbox["x_min"], bbox["x_max"], bbox["y_min"], bbox["y_max"]

    def inv_proyectar(x, y):
        lon = x / M_POR_GRADO_LON + LON0
        lat = -y / M_POR_GRADO_LAT + LAT0
        return lat, lon

    puntos = []
    for j in range(filas):
        y = y0 + (y1 - y0) * j / (filas - 1)
        for i in range(cols):
            x = x0 + (x1 - x0) * i / (cols - 1)
            lat, lon = inv_proyectar(x, y)
            puntos.append((round(lat, 5), round(lon, 5)))

    print(f"Relieve: rejilla {cols}x{filas} ({len(puntos)} puntos) -> pidiendo elevacion...")
    grid_elev = elevaciones(sorted(set(puntos)), ctx)
    campo = [[grid_elev[puntos[j * cols + i]] for i in range(cols)] for j in range(filas)]

    dx = (x1 - x0) / (cols - 1)
    dy = (y1 - y0) / (filas - 1)
    azimut = math.radians(315)   # luz desde el noroeste
    altitud_sol = math.radians(45)
    zenit = math.pi / 2 - altitud_sol

    pixeles = []
    for j in range(filas):
        fila_px = []
        for i in range(cols):
            iz = max(0, i - 1)
            ic = min(cols - 1, i + 1)
            jz = max(0, j - 1)
            jc = min(filas - 1, j + 1)
            dzdx = (campo[j][ic] - campo[j][iz]) / max(1e-6, (ic - iz) * dx)
            dzdy = (campo[jc][i] - campo[jz][i]) / max(1e-6, (jc - jz) * dy)
            pendiente = math.atan(math.hypot(dzdx, dzdy))
            aspecto = math.atan2(dzdy, -dzdx)
            sombra = (math.cos(zenit) * math.cos(pendiente) +
                      math.sin(zenit) * math.sin(pendiente) * math.cos(azimut - aspecto))
            sombra = max(0.0, min(1.0, sombra))
            brillo = 0.32 + 1.0 * sombra  # mas contraste: laderas a la sombra bien oscuras

            base = tinte_hipsometrico(campo[j][i])
            rgb = tuple(max(0, min(255, round(c * brillo))) for c in base)
            fila_px.append(rgb)
        pixeles.append(fila_px)

    return png_rgb(cols, filas, pixeles)


def png_rgb(width, height, pixeles):
    """Codificador PNG minimo (RGB de 8 bits, sin filtros), solo con zlib."""
    def chunk(tag, data):
        return (struct.pack("!I", len(data)) + tag + data +
                struct.pack("!I", zlib.crc32(tag + data) & 0xffffffff))

    raw = bytearray()
    for fila in pixeles:
        raw.append(0)
        for (r, g, b) in fila:
            raw += bytes((r, g, b))

    buf = io.BytesIO()
    buf.write(b"\x89PNG\r\n\x1a\n")
    buf.write(chunk(b"IHDR", struct.pack("!IIBBBBB", width, height, 8, 2, 0, 0, 0)))
    buf.write(chunk(b"IDAT", zlib.compress(bytes(raw), 9)))
    buf.write(chunk(b"IEND", b""))
    return buf.getvalue()


def main():
    ctx = ssl.create_default_context(cafile=__import__("certifi").where())

    remontes = cargar(CACHE_REMONTES, "remontes")
    pistas = cargar(CACHE_PISTAS, "pistas") if CACHE_PISTAS.exists() else []
    if not pistas:
        print("Aviso: sin osm_pistas_raw.json -- el mapa solo tendra remontes.")

    lineas = []
    # Solo hace falta elevacion real de los extremos de remonte (para los
    # marcadores de cota); las pistas se colorean por dificultad, no por
    # altitud, asi que no hace falta pedir elevacion de sus miles de vertices.
    puntos_remontes = set()

    descartadas = []
    for e in remontes:
        geom = e.get("geometry", [])
        if not geom:
            continue
        t = e.get("tags", {})
        lat_mid = sum(p["lat"] for p in geom) / len(geom)
        lon_mid = sum(p["lon"] for p in geom) / len(geom)
        if not dentro_del_dominio(lat_mid, lon_mid):
            descartadas.append(("remonte", t.get("name"), lat_mid, lon_mid))
            continue
        sector = asignar_sector(lat_mid, lon_mid)
        pts = [(round(p["lat"], 6), round(p["lon"], 6)) for p in geom]
        puntos_remontes.update(pts)
        lineas.append({
            "tipo": "remonte",
            "subtipo": t.get("aerialway"),
            "nombre": t.get("name", ""),
            "sector": sector,
            "puntos_latlon": pts,
        })

    for e in pistas:
        geom = e.get("geometry", [])
        if not geom:
            continue
        t = e.get("tags", {})
        lat_mid = sum(p["lat"] for p in geom) / len(geom)
        lon_mid = sum(p["lon"] for p in geom) / len(geom)
        if not dentro_del_dominio(lat_mid, lon_mid):
            descartadas.append(("pista", t.get("name"), lat_mid, lon_mid))
            continue
        sector = asignar_sector(lat_mid, lon_mid)
        pts = [(round(p["lat"], 6), round(p["lon"], 6)) for p in geom]
        dificultad = t.get("piste:difficulty")
        lineas.append({
            "tipo": "pista",
            "subtipo": dificultad,
            "color": COLOR_DIFICULTAD.get(dificultad, COLOR_DIFICULTAD[None]),
            "nombre": t.get("name", ""),
            "sector": sector,
            "puntos_latlon": pts,
        })

    if descartadas:
        print(f"Descartadas {len(descartadas)} vias fuera del dominio (probable error de OSM):")
        for tipo, nombre, lat, lon in descartadas:
            print(f"  {tipo} {nombre!r} en {lat:.4f},{lon:.4f}")

    print(f"{len(lineas)} lineas ({len(remontes)} remontes + {len(pistas)} pistas); "
          f"pidiendo elevacion de {len(puntos_remontes)} extremos de remonte...")
    elev = elevaciones(sorted(puntos_remontes), ctx)

    for linea in lineas:
        linea["puntos"] = [list(proyectar(lat, lon)) for lat, lon in linea["puntos_latlon"]]
        del linea["puntos_latlon"]

    # Marcador por sector+cota: el extremo de remonte de ese sector cuya
    # elevacion real este mas cerca de la cota objetivo.
    extremos_por_sector = {s: [] for s in SECTORES}
    for e in remontes:
        geom = e.get("geometry", [])
        if not geom:
            continue
        lat_mid = sum(p["lat"] for p in geom) / len(geom)
        lon_mid = sum(p["lon"] for p in geom) / len(geom)
        sector = asignar_sector(lat_mid, lon_mid)
        for p in (geom[0], geom[-1]):
            key = (round(p["lat"], 6), round(p["lon"], 6))
            extremos_por_sector[sector].append(key)

    marcadores = {}
    for sector, cfg in SECTORES.items():
        marcadores[sector] = {}
        candidatos = extremos_por_sector[sector]
        for cota in cfg["cotas"]:
            mejor = min(candidatos, key=lambda p: abs(elev[p] - cota))
            lat, lon = mejor
            x, y = proyectar(lat, lon)
            marcadores[sector][str(cota)] = {
                "lat": lat, "lon": lon, "x": x, "y": y,
                "elev_estacion_mas_cercana_m": round(elev[mejor], 1),
            }

    xs = [x for linea in lineas for x, y in linea["puntos"]]
    ys = [y for linea in lineas for x, y in linea["puntos"]]
    bbox = {"x_min": min(xs), "x_max": max(xs), "y_min": min(ys), "y_max": max(ys)}

    relieve_data_uri = None
    if "--sin-relieve" not in sys.argv:
        png_bytes = generar_relieve_png(bbox, ctx)
        relieve_data_uri = "data:image/png;base64," + base64.b64encode(png_bytes).decode("ascii")
        print(f"Relieve PNG: {len(png_bytes)} bytes crudos -> {len(relieve_data_uri)} caracteres en base64")
    else:
        # Reutiliza el relieve del geometria.json anterior si existe, para no
        # dejar el mapa sin fondo mientras Open-Meteo nos limita.
        anterior = RAIZ / "datos_internos" / "geometria.json"
        if anterior.exists():
            try:
                relieve_data_uri = json.loads(anterior.read_text()).get("relieve_png_base64")
                print("Relieve: reutilizado el de la version anterior de geometria.json")
            except Exception:
                pass

    salida = {
        "proyeccion": {
            "lat0": LAT0, "lon0": LON0,
            "m_por_grado_lat": M_POR_GRADO_LAT, "m_por_grado_lon": M_POR_GRADO_LON,
            "nota": "x,y en metros locales (equirectangular). y crece hacia el sur.",
        },
        "bbox": bbox,
        "relieve_png_base64": relieve_data_uri,
        "lineas": lineas,
        "marcadores": marcadores,
        "fuente": "OpenStreetMap / relacion 2924735 (ODbL); relieve generado a partir de elevacion de Open-Meteo (MDT Copernicus), no es el MDT oficial del ICGC.",
    }

    destino = RAIZ / "datos_internos" / "geometria.json"
    escribe_json(destino, salida)
    print(f"Guardado {destino}: {len(lineas)} lineas, {sum(len(m) for m in marcadores.values())} marcadores, "
          f"{destino.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
