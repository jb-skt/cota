#!/usr/bin/env python3
"""Construye el panorama de COTAN: la estación entera vista "de frente",
dibujada con líneas, a partir del relieve real.

QUÉ HACE
--------
Proyecta el MDT05 del IGN con una **proyección oblicua paralela** (sin fuga de
perspectiva) y resuelve la ocultación: lo que queda detrás de una cresta no se
dibuja. De ahí salen:

  web/datos/panorama.json       líneas de perfil, curvas de nivel, remontes,
                                pistas, cimas, sectores y parámetros de la
                                proyección, todo ya en píxeles del viewBox
  web/datos/panorama_cotas.bin  altitud del terreno visible en cada píxel
                                (uint8; 0 = cielo). Es lo que permite al motor
                                meteorológico dibujar la niebla a su altura
                                real en vez de a ojo.

POR QUÉ ESTA PROYECCIÓN
-----------------------
Con una cámara en perspectiva situada al sur, a 10 km, los picos de 2.500 m
quedan a 0,6° de elevación: la estación sale aplastada y hay que exagerar
igual, con el añadido de la distorsión angular. La paralela da el mismo efecto
de "estar enfrente", conserva el orden geográfico en el eje horizontal y hace
trivial la ocultación. La exageración vertical está documentada abajo.

El eje horizontal NO es la longitud: es una dirección de brújula (ver ANGULO).
Es la única forma de que Beret quede a la izquierda y Bonaiguala a la derecha
con geografía real, porque en longitud pura el orden sería Baqueira, Beret,
Bonaigua, Baciver. Se documenta como lo que es: una rotación, no un invento.

Uso: .venv/bin/python -m construccion.panorama
     COTA_ESCENARIO=formigal .venv/bin/python -m construccion.panorama
(el escenario —estación, cámara, entradas y salidas— sale de
construccion/escenario.py; sin variable, Baqueira)
"""
import json
import math
import os
import sys
from pathlib import Path

import numpy as np
from construccion.escenario import actual
from cota.escritura import ahora_utc_iso, escribe_json, guarda_imagen

ESC = actual()
RAIZ = Path(__file__).resolve().parent.parent
DIR_DATOS = ESC.salida
DIR_INTERNOS = ESC.internos              # entradas de construcción, no se publican
MOSAICO = ESC.mosaico

# ---------------------------------------------------------------- proyección
LAT0, LON0 = ESC.lat0, ESC.lon0    # origen local (Baqueira: 42,70 / 0,96)
# Rotación del eje horizontal. -80° sitúa el "derecha" de la pantalla casi al
# sur (azimut 170°), es decir: observador al oeste mirando al este, con Beret
# al norte (izquierda) y Bonaigua al sur (derecha). Verificado abajo con el
# orden real de los sectores.
# Los tres parámetros de cámara admiten variable de entorno para poder MEDIR
# otros encuadres sin tocar el código (ver `--medir`). Sin variables, se usan
# los de aquí.
#
# ENCUADRE ELEGIDO MIDIENDO (2026-10-15, `--medir`). El anterior, 0,19 / 2,05,
# miraba demasiado de lado: las crestas tapaban el 22 % de la longitud de los
# remontes y el 33 % de la de las pistas, y 11 de los 36 remontes tenían más de
# un cuarto oculto. Barridos 24 encuadres; con 0,32 / 1,60 —un poco más
# cenital y algo menos de exageración, sin llegar a vista de plano— quedan
# ocultos el 8,4 % de los remontes y el 16,3 % de las pistas (3 remontes con
# más de un cuarto oculto). Coste: la imagen es un 10 % más alta (proporción
# 1,93 en vez de 2,13) y el relieve un 22 % menos dramático. Más allá de esto
# la montaña empieza a parecer un plano, que no es lo que se busca.
ANGULO = float(os.environ.get("COTA_ANGULO", ESC.angulo))
K_PROF = float(os.environ.get("COTA_K_PROF", ESC.k_prof))   # acortamiento de la profundidad (oblicua)
EXAGERACION = float(os.environ.get("COTA_EXAG", ESC.exageracion))  # exageración vertical, documentada
ANCHO = 1760                       # px del viewBox
MARGEN_CIELO = ESC.margen_cielo    # px de cielo sobre la cresta más alta

PASO_PROF = 14.0                   # m entre muestras en profundidad
# Terreno por delante del corte del primer plano. Sólo rellena lo que el
# corte dejaba vacío (ver «primer plano» en main): nunca tapa la estación.
PRIMER_PLANO_M = 6000.0
CADA_PERFIL = 7                    # 1 de cada N filas se dibuja como perfil
CURVAS = list(ESC.curvas)
RASTER_BASE_M = ESC.raster_base_m  # altitud del nivel 1 del ráster (Baqueira: 1180)
RASTER_ANCHO = 1040                 # retícula de superficie para el frontend

# Anclas por sector: infraestructura real (bases y cabeceras de remonte,
# collados). La asignación es por ancla más próxima; OSM no trae el sector.
# Las de cada estación están en construccion/escenario.py.
ANCLAS = ESC.anclas
NOMBRES = ESC.nombres


def a_metros(lon, lat):
    este = (np.asarray(lon) - LON0) * 111320.0 * math.cos(math.radians(LAT0))
    norte = (np.asarray(lat) - LAT0) * 111320.0
    return este, norte


def rota(este, norte):
    t = math.radians(ANGULO)
    u = este * math.cos(t) + norte * math.sin(t)
    v = -este * math.sin(t) + norte * math.cos(t)
    return u, v


def sector_de(lon, lat):
    mejor, dmin = None, 1e18
    for clave, puntos in ANCLAS.items():
        for plon, plat in puntos:
            d = ((lon - plon) * 0.737) ** 2 + (lat - plat) ** 2
            if d < dmin:
                dmin, mejor = d, clave
    return mejor


def sector_del(f, lon, lat):
    """El sector que ya trae el elemento (Sierra Nevada: el de la propia
    estación) o, si no trae, el del ancla más próxima."""
    return f["properties"].get("sector") or sector_de(lon, lat)


def simplifica(puntos, tol):
    """Douglas-Peucker sobre coordenadas de pantalla."""
    if len(puntos) < 3:
        return puntos
    x0, y0 = puntos[0]
    x1, y1 = puntos[-1]
    dx, dy = x1 - x0, y1 - y0
    norma = math.hypot(dx, dy)
    peor, idx = 0.0, 0
    for i in range(1, len(puntos) - 1):
        px, py = puntos[i]
        if norma < 1e-9:
            d = math.hypot(px - x0, py - y0)
        else:
            d = abs(dy * px - dx * py + x1 * y0 - y1 * x0) / norma
        if d > peor:
            peor, idx = d, i
    if peor <= tol:
        return [puntos[0], puntos[-1]]
    return simplifica(puntos[:idx + 1], tol)[:-1] + simplifica(puntos[idx:], tol)


def _densifica(coords, paso_m=10.0):
    """Puntos cada `paso_m` metros a lo largo de una línea (lon, lat)."""
    salida = [coords[0]]
    for (lo0, la0), (lo1, la1) in zip(coords, coords[1:]):
        e0, n0 = a_metros(lo0, la0)
        e1, n1 = a_metros(lo1, la1)
        k = max(1, int(math.hypot(e1 - e0, n1 - n0) // paso_m))
        for j in range(1, k + 1):
            t = j / k
            salida.append([lo0 + (lo1 - lo0) * t, la0 + (la1 - la0) * t])
    return salida


def _aprox(f) -> dict:
    """Trazado que no es de OSM (pistas_geojson.py → NOVEDADES): la web lo dice."""
    return {"aprox": True} if f["properties"].get("aprox") else {}


def mide_encuadre(remontes, pistas, proyecta, visible, vs, us, alto_img, relieve_px):
    """Cuánto tapa el relieve a lo que el esquiador busca, con este encuadre.

    No escribe nada: imprime una línea JSON. Sirve para elegir el ángulo de
    cámara midiendo y no a ojo. Se mide por LONGITUD (puntos cada 10 m), no
    por vértices de OpenStreetMap, que están repartidos sin regularidad.
    """
    def oculto(feats):
        tot = ocu = 0
        muy = 0
        for f in feats:
            pts = _densifica(f["geometry"]["coordinates"])
            _, y, _, vis = proyecta(pts)
            ok = ~np.isnan(y)
            n = int(ok.sum())
            if not n:
                continue
            h = int((~vis[ok]).sum())
            tot += n; ocu += h
            muy += (h / n) > 0.25
        return 100.0 * ocu / max(1, tot), muy, len(feats)

    r_pct, r_muy, r_n = oculto(remontes)
    p_pct, p_muy, p_n = oculto(pistas)
    print(json.dumps({
        "angulo": ANGULO, "k_prof": K_PROF, "exageracion": EXAGERACION,
        "remontes_ocultos_pct": round(r_pct, 1), "remontes_mas_25pct": r_muy, "remontes": r_n,
        "pistas_ocultas_pct": round(p_pct, 1), "pistas_mas_25pct": p_muy, "pistas": p_n,
        "terreno_visible_pct": round(100.0 * float(visible.mean()), 1),
        "alto_px": alto_img, "proporcion": round(ANCHO / alto_img, 2),
        "relieve_px": round(float(relieve_px)),
    }))


def main():
    d = np.load(MOSAICO)
    elev = d["elev"].astype(np.float32)
    dem_lat_max, dem_lat_min = float(d["lat_max"]), float(d["lat_min"])
    dem_lon_min, dem_lon_max = float(d["lon_min"]), float(d["lon_max"])
    dem_alto, dem_ancho = elev.shape

    # Entradas de construcción: viven en datos_internos/, no se publican.
    pistas = json.loads((DIR_INTERNOS / "pistas.geojson").read_text())["features"]
    remontes = json.loads((DIR_INTERNOS / "remontes.geojson").read_text())["features"]
    lugares = json.loads((DIR_INTERNOS / "lugares.geojson").read_text())["features"]

    # ---- extensión del dominio esquiable, en coordenadas rotadas -----------
    todos = []
    for f in pistas + remontes:
        todos.extend(f["geometry"]["coordinates"])
    for f in lugares:
        todos.append(f["geometry"]["coordinates"])
    lons = np.array([p[0] for p in todos])
    lats = np.array([p[1] for p in todos])
    e, n = a_metros(lons, lats)
    u_geo, v_geo = rota(e, n)
    u_min, u_max = float(u_geo.min()) - 420, float(u_geo.max()) + 420
    ancho_min = float(os.environ.get("COTA_ANCHO_MIN", ESC.ancho_min_m))
    if u_max - u_min < ancho_min:                # dominio estrecho: más terreno a los lados
        falta = (ancho_min - (u_max - u_min)) / 2
        u_min, u_max = u_min - falta, u_max + falta
    # El margen cercano se recorta: el fondo del valle de Aran en primer plano
    # ocupaba un cuarto de la imagen sin aportar nada.
    v_min, v_max = float(v_geo.min()) - 240, float(v_geo.max()) + 1100

    escala = ANCHO / (u_max - u_min)          # px por metro horizontal
    prof_px = (v_max - v_min) * K_PROF * escala

    def muestrea(lon, lat):
        """Altitud del MDT por bilineal. NaN fuera de cobertura."""
        fy = (dem_lat_max - np.asarray(lat)) / (dem_lat_max - dem_lat_min) * (dem_alto - 1)
        fx = (np.asarray(lon) - dem_lon_min) / (dem_lon_max - dem_lon_min) * (dem_ancho - 1)
        fuera = (fy < 0) | (fy > dem_alto - 1) | (fx < 0) | (fx > dem_ancho - 1)
        fy = np.clip(fy, 0, dem_alto - 1.001)
        fx = np.clip(fx, 0, dem_ancho - 1.001)
        y0 = fy.astype(np.int32); x0 = fx.astype(np.int32)
        ty = (fy - y0)[..., None] if np.ndim(fy) > 1 else (fy - y0)
        tx = (fx - x0)[..., None] if np.ndim(fx) > 1 else (fx - x0)
        ty = fy - y0; tx = fx - x0
        z = (elev[y0, x0] * (1 - ty) * (1 - tx) + elev[y0 + 1, x0] * ty * (1 - tx)
             + elev[y0, x0 + 1] * (1 - ty) * tx + elev[y0 + 1, x0 + 1] * ty * tx)
        return np.where(fuera, np.nan, z)

    # ---- retícula de muestreo en el plano rotado ---------------------------
    n_prof = int((v_max - v_min) / PASO_PROF)
    us = np.linspace(u_min, u_max, ANCHO)
    vs = np.linspace(v_min, v_max, n_prof)
    t = math.radians(ANGULO)
    UU, VV = np.meshgrid(us, vs)
    este = UU * math.cos(t) - VV * math.sin(t)
    norte = UU * math.sin(t) + VV * math.cos(t)
    rej_lon = LON0 + este / (111320.0 * math.cos(math.radians(LAT0)))
    rej_lat = LAT0 + norte / 111320.0
    Z = muestrea(rej_lon, rej_lat)
    # Suavizado ligero 3x3. A 5 m de resolucion el MDT trae rugosidad que, al
    # proyectarla, aparece como rayas verticales en el primer plano: columnas
    # contiguas pintan bandas a alturas ligeramente distintas. Aqui interesa
    # la forma del terreno, no cada roca.
    pad = np.pad(Z, 1, mode="edge")
    with np.errstate(invalid="ignore"):
        Z = np.nanmean(np.stack([pad[i:i + Z.shape[0], j:j + Z.shape[1]]
                                 for i in range(3) for j in range(3)]), axis=0)
    z_valido = Z[~np.isnan(Z)]
    z_min, z_max = float(np.nanpercentile(Z, 0.2)), float(np.nanmax(Z))
    print(f"Retícula {ANCHO}x{n_prof}  altitud {z_valido.min():.0f}-{z_valido.max():.0f} m")

    # ---- proyección a pantalla --------------------------------------------
    # Y crece hacia abajo. Más lejos (v grande) y más alto (z grande) suben.
    def a_y(v, z):
        return ((v_max - v) * K_PROF + (z_max - z) * EXAGERACION) * escala + MARGEN_CIELO

    alto_img = int(math.ceil(a_y(v_min, z_min))) + 14
    print(f"Imagen {ANCHO}x{alto_img} px  (relación {ANCHO/alto_img:.2f}:1)  "
          f"profundidad {prof_px:.0f} px  relieve {(z_max-z_min)*EXAGERACION*escala:.0f} px")

    YS = a_y(VV, Z)

    # ---- barrido de cerca a lejos: horizonte flotante ----------------------
    # Un punto lejano solo es visible si queda por encima de todo lo que haya
    # delante en su misma columna. Es el algoritmo clásico de ocultación de
    # líneas; aquí además pinta la altitud del terreno visible.
    horizonte = np.full(ANCHO, float(alto_img))
    visible = np.zeros((n_prof, ANCHO), dtype=bool)
    # Se pinta a resolución COMPLETA de imagen. El PNG que se lleva el
    # navegador sale de reducir esto; la versión grande la usa
    # relieve_render.py para cocer el terreno por posiciones del sol.
    cotas = np.zeros((alto_img, ANCHO), dtype=np.float32)
    prof = np.zeros((alto_img, ANCHO), dtype=np.float32)
    horizonte_filas = np.empty((n_prof, ANCHO), dtype=np.float32)

    # Pendiente y orientación de cada ladera, calculadas sobre el MDT en el
    # plano rotado y devueltas a azimut de brújula. Es lo que permite calcular
    # sol y sombra en el navegador para cualquier posición del sol, en vez de
    # dejar el sombreado cocido en una imagen.
    paso_u = (u_max - u_min) / (ANCHO - 1)
    paso_v = (v_max - v_min) / (n_prof - 1)
    dz_dv, dz_du = np.gradient(np.nan_to_num(Z, nan=0.0), paso_v, paso_u)
    pendiente = np.arctan(np.hypot(dz_du, dz_dv))
    # dirección de máxima pendiente ascendente en (u,v) -> este/norte -> azimut
    tt = math.radians(ANGULO)
    g_este = dz_du * math.cos(tt) - dz_dv * math.sin(tt)
    g_norte = dz_du * math.sin(tt) + dz_dv * math.cos(tt)
    azimut = (np.degrees(np.arctan2(g_este, g_norte)) + 360.0) % 360.0
    orient = np.zeros((alto_img, ANCHO), dtype=np.float32)
    inclin = np.zeros((alto_img, ANCHO), dtype=np.float32)

    cols = np.arange(ANCHO)
    # Columnas en las que todavía no se ha pintado nada. El horizonte arranca
    # en el borde inferior de la imagen, así que la PRIMERA fila de terreno de
    # cada columna «descubría» todo lo que tenía debajo y lo rellenaba con su
    # propia altitud, orientación y pendiente hasta el borde. Cada columna
    # estiraba así su primera muestra, y como cada una tenía una orientación
    # distinta salía sombreada distinta: eran las rayas verticales del primer
    # plano, horneadas en las láminas. Delante del primer terreno muestreado
    # no hay terreno, y no se inventa: queda vacío y la lámina se funde allí.
    virgen = np.ones(ANCHO, dtype=bool)
    GROSOR_FRENTE = 2                            # px que ocupa la primera fila
    for i in range(n_prof):                      # i=0 es lo más cercano
        horizonte_filas[i] = horizonte
        y = YS[i]
        ok = ~np.isnan(y) & (y < horizonte - 1e-6)
        if ok.any():
            # pinta la banda que este frente de terreno acaba de descubrir
            rx = cols[ok]
            y0 = np.maximum(0, y[ok].astype(np.int32))
            y1 = np.minimum(alto_img, np.ceil(horizonte[ok]).astype(np.int32))
            primera = virgen[ok]
            y1 = np.where(primera, np.minimum(y1, y0 + GROSOR_FRENTE), y1)
            virgen[ok] = False
            zz = Z[i][ok]
            az = azimut[i][ok]
            pe = pendiente[i][ok]
            pv = (vs[i] - v_min) / (v_max - v_min)
            for c, a, b, alt, o, s in zip(rx, y0, y1, zz, az, pe):
                if b > a:
                    cotas[a:b, c] = alt
                    orient[a:b, c] = o
                    inclin[a:b, c] = s
                    prof[a:b, c] = pv
            horizonte[ok] = y[ok]
            visible[i] = ok

    silueta_y = horizonte.copy()

    # ---- primer plano: lo que hay delante del corte -----------------------
    # El corte en v_min es una recta que atraviesa el terreno a alturas
    # distintas: donde caía sobre una ladera alta, debajo quedaba vacío y la
    # montaña parecía una maqueta serrada. Ahí se pinta el terreno REAL que
    # hay delante (MDT05, hasta PRIMER_PLANO_M más cerca), con su propia
    # ocultación, pero sólo en los píxeles que seguían vacíos: no tapa nada
    # de lo que ya se veía. Es lo que haría una foto: la ladera sigue
    # bajando hacia el valle y el encuadre la corta.
    n_ext = int(PRIMER_PLANO_M / PASO_PROF)
    vs_e = np.linspace(v_min - PRIMER_PLANO_M, v_min - PASO_PROF, n_ext)   # 0 = lo más cercano
    UUe, VVe = np.meshgrid(us, vs_e)
    este_e = UUe * math.cos(t) - VVe * math.sin(t)
    norte_e = UUe * math.sin(t) + VVe * math.cos(t)
    Ze = muestrea(LON0 + este_e / (111320.0 * math.cos(math.radians(LAT0))),
                  LAT0 + norte_e / 111320.0)
    pad = np.pad(Ze, 1, mode="edge")
    with np.errstate(invalid="ignore"):
        Ze = np.nanmean(np.stack([pad[i:i + Ze.shape[0], j:j + Ze.shape[1]]
                                  for i in range(3) for j in range(3)]), axis=0)
    dzv_e, dzu_e = np.gradient(np.nan_to_num(Ze, nan=0.0), paso_v, paso_u)
    pend_e = np.arctan(np.hypot(dzu_e, dzv_e))
    az_e = (np.degrees(np.arctan2(dzu_e * math.cos(tt) - dzv_e * math.sin(tt),
                                  dzu_e * math.sin(tt) + dzv_e * math.cos(tt))) + 360.0) % 360.0
    YSe = a_y(VVe, Ze)
    vacio = cotas <= 0
    hor_e = np.full(ANCHO, float(alto_img))
    # Sólo se limita a GROSOR_FRENTE la primera fila sin NADA de terreno
    # delante (fuera del MDT). Si delante hay terreno, aunque caiga por debajo
    # del encuadre, la ladera sigue hasta el borde y se rellena entera; si no,
    # quedaban rayas vacías entre filas.
    delante = np.zeros(ANCHO, dtype=bool)
    rellenos = 0
    for i in range(n_ext):
        y = YSe[i]
        hay = ~np.isnan(y)
        ok = hay & (y < hor_e - 1e-6)
        if not ok.any():
            delante |= hay
            continue
        rx = cols[ok]
        y0 = np.maximum(0, y[ok].astype(np.int32))
        y1 = np.minimum(alto_img, np.ceil(hor_e[ok]).astype(np.int32))
        y1 = np.where(delante[ok], y1, np.minimum(y1, y0 + GROSOR_FRENTE))
        delante |= hay
        for c, a, b, alt, o, s in zip(rx, y0, y1, Ze[i][ok], az_e[i][ok], pend_e[i][ok]):
            if b <= a:
                continue
            m = vacio[a:b, c]
            if not m.any():
                continue
            filas = np.arange(a, b)[m]
            cotas[filas, c] = alt
            orient[filas, c] = o
            inclin[filas, c] = s
            prof[filas, c] = 0.0                 # delante de todo
            vacio[filas, c] = False
            rellenos += len(filas)
        hor_e[ok] = y[ok]
    # Costuras: en las caras empinadas, la última fila del corte pinta
    # GROSOR_FRENTE px y la primera del primer plano cae unos píxeles más
    # abajo; entre las dos quedaba una raya vacía. Es la misma cara, que
    # sigue: se prolonga hacia abajo, sólo en huecos de hasta 12 px con
    # terreno encima y debajo.
    costuras = 0
    for c in range(ANCHO):
        llenas = np.nonzero(~vacio[:, c])[0]
        if llenas.size < 2:
            continue
        saltos = np.nonzero(np.diff(llenas) > 1)[0]
        for k in saltos:
            a, b = llenas[k], llenas[k + 1]
            if b - a - 1 <= 12:
                cotas[a + 1:b, c] = cotas[a, c]
                orient[a + 1:b, c] = orient[a, c]
                inclin[a + 1:b, c] = inclin[a, c]
                prof[a + 1:b, c] = prof[a, c]
                vacio[a + 1:b, c] = False
                costuras += b - a - 1
    print(f"Primer plano: {rellenos} píxeles rellenados con el terreno de delante "
          f"y {costuras} de costura "
          f"({PRIMER_PLANO_M/1000:.1f} km); quedan vacíos {int(vacio[int(alto_img*0.55):].sum())} "
          f"en la mitad inferior")

    # Versión reducida para el navegador (geometría de la niebla y consultas
    # por píxel); la grande se queda para cocer el terreno.
    raster_alto = int(round(RASTER_ANCHO * alto_img / ANCHO))
    esc_rx = RASTER_ANCHO / ANCHO
    esc_ry = raster_alto / alto_img
    fy = np.clip((np.arange(raster_alto) / esc_ry).astype(int), 0, alto_img - 1)
    fx = np.clip((np.arange(RASTER_ANCHO) / esc_rx).astype(int), 0, ANCHO - 1)
    cotas_r = cotas[np.ix_(fy, fx)]
    orient_r = orient[np.ix_(fy, fx)]
    inclin_r = inclin[np.ix_(fy, fx)]

    campos = ESC.campos
    np.savez_compressed(campos, cotas=cotas, orient=orient, inclin=inclin,
                        prof=prof, ancho=ANCHO, alto=alto_img)
    print(f"Campos a resolución completa: {campos.name} "
          f"({campos.stat().st_size/1024/1024:.1f} MB, no se publica)")

    # ---- líneas de perfil --------------------------------------------------
    def tramos(mascara, ys, tol_salto=26.0):
        """Trozos contiguos visibles de una fila, ya simplificados."""
        salida = []
        actual = []
        for c in range(ANCHO):
            if mascara[c] and not math.isnan(ys[c]):
                if actual and abs(ys[c] - actual[-1][1]) > tol_salto:
                    if len(actual) > 2:
                        salida.append(actual)
                    actual = []
                actual.append((c, float(ys[c])))
            else:
                if len(actual) > 2:
                    salida.append(actual)
                actual = []
        if len(actual) > 2:
            salida.append(actual)
        return [[[round(x, 1), round(y, 1)] for x, y in simplifica(s, 0.6)]
                for s in salida if len(s) > 2]

    perfiles = []
    for i in range(0, n_prof, CADA_PERFIL):
        t_ = tramos(visible[i], YS[i])
        if t_:
            # 0 = primer plano, 1 = fondo. El frontend lo usa para la bruma.
            perfiles.append({"p": round(i / max(1, n_prof - 1), 3), "l": t_})
    print(f"Perfiles: {len(perfiles)} filas, "
          f"{sum(len(p['l']) for p in perfiles)} tramos")

    # ---- cresta (la silueta contra el cielo) -------------------------------
    cresta = [[c, round(float(silueta_y[c]), 1)] for c in range(ANCHO)
              if silueta_y[c] < alto_img - 1]
    cresta = [[round(x, 1), y] for x, y in simplifica(cresta, 0.5)]

    # ---- curvas de nivel sobre la superficie visible -----------------------
    # Se trazan sobre el ráster de altitudes: así solo aparecen donde el
    # terreno se ve, y se cortan solas al pasar tras una cresta.
    curvas = []
    for h in CURVAS:
        cruces = []
        for c in range(RASTER_ANCHO):
            col = cotas_r[:, c]
            dentro = col > 0
            ys_ = []
            for r in range(1, raster_alto):
                if dentro[r] and dentro[r - 1]:
                    a, b = col[r - 1], col[r]
                    if (a - h) * (b - h) < 0:
                        ys_.append(r - 1 + (h - a) / (b - a))
            cruces.append(ys_)
        # enlaza columnas contiguas por proximidad
        lineas, abiertas = [], []
        for c in range(RASTER_ANCHO):
            nuevas = []
            libres = list(cruces[c])
            for linea in abiertas:
                if not libres:
                    if len(linea) > 3:
                        lineas.append(linea)
                    continue
                yl = linea[-1][1]
                j = min(range(len(libres)), key=lambda k: abs(libres[k] - yl))
                if abs(libres[j] - yl) < 3.0:
                    linea.append((c, libres.pop(j)))
                    nuevas.append(linea)
                elif len(linea) > 3:
                    lineas.append(linea)
            for y in libres:
                nuevas.append([(c, y)])
            abiertas = nuevas
        lineas.extend([l for l in abiertas if len(l) > 3])
        trazos = []
        for l in lineas:
            pts = [(float(x) / esc_rx, float(y) / esc_ry) for x, y in l]
            if len(pts) > 3:
                trazos.append([[round(x, 1), round(y, 1)]
                               for x, y in simplifica(pts, 1.0)])
        if trazos:
            curvas.append({"h": h, "l": trazos})
    print(f"Curvas de nivel: {sum(len(c['l']) for c in curvas)} trazos "
          f"en {len(curvas)} cotas")

    # ---- proyección de la geometría ---------------------------------------
    def proyecta(coords):
        lon = np.array([p[0] for p in coords])
        lat = np.array([p[1] for p in coords])
        z = muestrea(lon, lat)
        e_, n_ = a_metros(lon, lat)
        u_, v_ = rota(e_, n_)
        x = (u_ - u_min) * escala
        y = a_y(v_, z)
        # ¿lo tapa una cresta? se compara con el horizonte a su profundidad
        iv = np.clip(((v_ - v_min) / (v_max - v_min) * (n_prof - 1)).astype(int),
                     0, n_prof - 1)
        ic = np.clip(x.astype(int), 0, ANCHO - 1)
        oculto = y > horizonte_filas[iv, ic] + 2.5
        return x, y, z, ~oculto

    def partes(coords, tol):
        x, y, z, vis = proyecta(coords)
        salida, actual = [], []
        for i in range(len(x)):
            if vis[i] and not math.isnan(y[i]) and -60 < x[i] < ANCHO + 60:
                actual.append((float(x[i]), float(y[i])))
            else:
                if len(actual) > 1:
                    salida.append(actual)
                actual = []
        if len(actual) > 1:
            salida.append(actual)
        return [[[round(a, 1), round(b, 1)] for a, b in simplifica(s, tol)]
                for s in salida], x, y, z

    # "osm": posición del elemento en el GeoJSON. Es lo que permite a
    # rutas_sol.py unir el grafo de remontes y pistas con las líneas que se
    # dibujan aquí, sin emparejar por nombre (hay 80 pistas sin nombre).
    sal_remontes = []
    for k_osm, f in enumerate(remontes):
        c = f["geometry"]["coordinates"]
        segs, x, y, z = partes(c, 0.8)
        largo = math.hypot(x[-1] - x[0], y[-1] - y[0])
        if largo < 18:
            continue                       # cintas de la guardería: no aportan
        lon_m = float(np.mean([p[0] for p in c]))
        lat_m = float(np.mean([p[1] for p in c]))
        i_base = int(np.nanargmin(z)); i_cima = int(np.nanargmax(z))
        sal_remontes.append({
            "osm": k_osm,
            "nombre": f["properties"]["nombre"],
            "tipo": f["properties"].get("subtipo", ""),
            **({"rapido": True} if f["properties"].get("rapido") else {}),
            "sector": sector_del(f, lon_m, lat_m),
            "l": segs,
            "base": [round(float(x[i_base]), 1), round(float(y[i_base]), 1),
                     int(round(float(z[i_base])))],
            "cima": [round(float(x[i_cima]), 1), round(float(y[i_cima]), 1),
                     int(round(float(z[i_cima])))],
            "base_ll": [round(c[i_base][0], 5), round(c[i_base][1], 5)],
            "cima_ll": [round(c[i_cima][0], 5), round(c[i_cima][1], 5)],
            **_aprox(f),
        })
    print(f"Remontes proyectados: {len(sal_remontes)} de {len(remontes)}")

    sal_pistas = []
    for k_osm, f in enumerate(pistas):
        c = f["geometry"]["coordinates"]
        segs, x, y, z = partes(c, 1.4)
        segs = [s for s in segs if len(s) > 1]
        if not segs:
            continue
        lon_m = float(np.mean([p[0] for p in c]))
        lat_m = float(np.mean([p[1] for p in c]))
        sal_pistas.append({"osm": k_osm, "nombre": f["properties"]["nombre"],
                           "dificultad": f["properties"]["dificultad"],
                           "sector": sector_del(f, lon_m, lat_m), "l": segs, **_aprox(f)})
    print(f"Pistas proyectadas: {len(sal_pistas)} de {len(pistas)}")

    if "--medir" in sys.argv:
        mide_encuadre(remontes, pistas, proyecta, visible, vs, us, alto_img,
                      (z_max - z_min) * EXAGERACION * escala)
        return

    sal_lugares = []
    for f in lugares:
        lon, lat = f["geometry"]["coordinates"]
        x, y, z, vis = proyecta([[lon, lat]])
        sal_lugares.append({
            "nombre": f["properties"]["nombre"],
            "tipo": f["properties"]["tipo"],
            "ele": f["properties"]["ele"],
            "sector": (f["properties"].get("sector") if f["properties"].get("sector") in NOMBRES
                       else sector_de(lon, lat)),
            "p": [round(float(x[0]), 1), round(float(y[0]), 1)],
            "visible": bool(vis[0]),
        })

    # ---- sectores: franja horizontal y cotas de referencia -----------------
    sectores = []
    for clave, nombre in NOMBRES.items():
        xs = []
        for r in sal_remontes:
            if r["sector"] == clave:
                xs += [r["base"][0], r["cima"][0]]
        for p in sal_pistas:
            if p["sector"] == clave:
                xs += [q[0] for s in p["l"] for q in s]
        if not xs:
            continue
        xs = np.array(xs)
        # se recorta al 2-98% para que una pista suelta no estire la franja
        x0, x1 = float(np.percentile(xs, 2)), float(np.percentile(xs, 98))
        # Cotas de referencia: siempre una estación de remonte real, con sus
        # coordenadas, nunca un promedio sin lugar. Alta = la llegada más alta,
        # baja = la base más baja, media = la estación cuya altitud queda más
        # cerca del punto medio entre ambas.
        cotas_sec = {}
        puntos = []
        for r in sal_remontes:
            if r["sector"] != clave:
                continue
            puntos.append({"m": r["cima"][2], "ref": f"{r['nombre']} · llegada",
                           "p": r["cima"][:2], "ll": r["cima_ll"]})
            puntos.append({"m": r["base"][2], "ref": f"{r['nombre']} · base",
                           "p": r["base"][:2], "ll": r["base_ll"]})
        if puntos:
            alta = max(puntos, key=lambda q: q["m"])
            baja = min(puntos, key=lambda q: q["m"])
            objetivo = (alta["m"] + baja["m"]) / 2
            medio = min((q for q in puntos if q is not alta and q is not baja),
                        key=lambda q: abs(q["m"] - objetivo), default=alta)
            cotas_sec = {"alta": alta, "media": medio, "baja": baja}
        if ESC.id != "baqueira":
            # Fuera de Baqueira las cotas ya están en el catálogo del motor
            # (cota/estaciones.py, con el mismo criterio sobre TODOS los
            # remontes): se usan ésas, para que el panorama y la previsión
            # hablen de los mismos puntos.
            from cota.estaciones import NIVEL_A_EXPOSICION, catalogo
            for nivel, expo in NIVEL_A_EXPOSICION.items():
                p = next((q for q in catalogo()[ESC.estacion].puntos
                          if q.sector == clave and q.exposicion == expo), None)
                if p is None:
                    continue
                x, y, _, _ = proyecta([[p.lon, p.lat]])
                cotas_sec[nivel] = {"m": round(p.altitud_m),
                                    "ref": p.nombre.removeprefix(f"{nombre} · "),
                                    "p": [round(float(x[0]), 1), round(float(y[0]), 1)],
                                    "ll": [p.lon, p.lat]}
        sectores.append({
            "id": clave, "nombre": nombre,
            "x0": round(x0, 1), "x1": round(x1, 1),
            "cx": round(float(np.median(xs)), 1),
            "cotas": cotas_sec,
            "remontes": sum(1 for r in sal_remontes if r["sector"] == clave),
            "pistas": sum(1 for p in sal_pistas if p["sector"] == clave),
        })
    sectores.sort(key=lambda s: s["cx"])
    # Franjas de interacción sin solape: los dominios se solapan de verdad en
    # pantalla (Baciver cae sobre Baqueira), pero para el ratón y el teclado
    # hace falta un reparto limpio. Frontera = punto medio entre centroides.
    for i, s in enumerate(sectores):
        izq = 0.0 if i == 0 else (sectores[i - 1]["cx"] + s["cx"]) / 2
        der = float(ANCHO) if i == len(sectores) - 1 else (s["cx"] + sectores[i + 1]["cx"]) / 2
        s["bx0"], s["bx1"] = round(izq, 1), round(der, 1)
    print("\nOrden en pantalla (izquierda -> derecha):")
    for s in sectores:
        c = s["cotas"]
        print(f"  {s['nombre']:9s} x {s['x0']:6.0f}-{s['x1']:6.0f}  "
              f"{s['remontes']:2d} remontes  {s['pistas']:3d} pistas  "
              f"cotas {c['baja']['m']}-{c['media']['m']}-{c['alta']['m']} m")

    # ---- salida ------------------------------------------------------------
    DIR_DATOS.mkdir(parents=True, exist_ok=True)
    # Ráster de superficie, en un PNG de 3 canales:
    #   R = altitud (RASTER_BASE_M + 7 m por nivel; 0 = cielo)
    #   G = orientación de la ladera (azimut de brújula, 1,41° por nivel)
    #   B = pendiente (0,35° por nivel)
    # El frontend lo lee una vez con getImageData y con eso calcula niebla a su
    # altura real, cota de nieve, sol y sombra.
    from PIL import Image
    rgb = np.zeros((raster_alto, RASTER_ANCHO, 3), dtype=np.uint8)
    rgb[:, :, 0] = np.where(cotas_r > 0,
                            np.clip((cotas_r - float(RASTER_BASE_M)) / 7.0, 1, 255), 0).astype(np.uint8)
    rgb[:, :, 1] = np.clip(orient_r / 360.0 * 255.0, 0, 255).astype(np.uint8)
    rgb[:, :, 2] = np.clip(np.degrees(inclin_r) / 90.0 * 255.0, 0, 255).astype(np.uint8)
    destino_png = DIR_DATOS / "panorama_superficie.png"
    guarda_imagen(Image.fromarray(rgb, "RGB"), destino_png, "PNG", optimize=True)
    print(f"\nRáster de superficie: {RASTER_ANCHO}x{raster_alto} "
          f"({destino_png.stat().st_size/1024:.0f} KB)")

    salida = {
        "generado_en": ahora_utc_iso(),
        "ancho": ANCHO, "alto": alto_img,
        "proyeccion": {
            "tipo": "oblicua paralela (sin perspectiva)",
            "angulo_eje_horizontal": ANGULO,
            "azimut_pantalla_derecha": round((math.degrees(math.atan2(
                math.cos(math.radians(ANGULO)), math.sin(math.radians(ANGULO)))) + 360) % 360, 1),
            "acortamiento_profundidad": K_PROF,
            "exageracion_vertical": EXAGERACION,
            "px_por_metro": round(escala, 5),
            "z_min": round(z_min, 1), "z_max": round(z_max, 1),
            "v_min": round(v_min, 2), "v_max": round(v_max, 2),
            "margen_cielo": MARGEN_CIELO,
            "nota": (("El eje horizontal es una dirección de brújula, no la "
                      "longitud: es lo que coloca Beret a la izquierda y "
                      "Bonaigua a la derecha con geometría real. La altura está "
                      f"exagerada {EXAGERACION}x respecto a la escala horizontal.")
                     if ESC.id == "baqueira" else
                     ("El eje horizontal es una dirección de brújula, no la "
                      "longitud (docs/PANORAMA.md). La altura está "
                      f"exagerada {EXAGERACION}x respecto a la escala horizontal.")),
        },
        "raster": {"ancho": RASTER_ANCHO, "alto": raster_alto,
                   "base_m": RASTER_BASE_M, "paso_m": 7,
                   "fichero": "panorama_superficie.png",
                   "canales": {"R": "altitud", "G": "orientacion_azimut",
                               "B": "pendiente_grados"}},
        "fuentes": {
            "relieve": "Instituto Geográfico Nacional · MDT05 (5 m)",
            "pistas_remontes": "OpenStreetMap (ODbL)",
            "altitudes": "IGN MDT05",
        },
        "cresta": cresta,
        "perfiles": perfiles,
        "curvas": curvas,
        "remontes": sal_remontes,
        "pistas": sal_pistas,
        "lugares": sal_lugares,
        "sectores": sectores,
    }
    destino = DIR_DATOS / "panorama.json"
    escribe_json(destino, salida, separators=(",", ":"))
    print(f"Geometría: {destino} ({destino.stat().st_size/1024:.0f} KB)")


if __name__ == "__main__":
    sys.setrecursionlimit(10000)
    main()
