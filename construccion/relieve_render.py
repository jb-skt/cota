#!/usr/bin/env python3
"""Cuece el relieve del panorama para una serie de posiciones del sol.

Por qué: el terreno no cambia. Lo que cambia es la luz. Calcularlo en el
navegador en cada repintado era caro y daba una imagen pobre; aquí se hace una
vez, con todo el detalle que haga falta, y el frontend sólo elige la lámina que
toca y le superpone niebla, nubes y precipitación.

Genera:
  web/datos/relieve/sol_HHMM.jpg   una por posición solar
  web/datos/relieve/noche.jpg      iluminación nocturna
  web/datos/relieve/laminas.json   azimut y altura solar de cada lámina

Qué lleva cada lámina:
  · sombreado por la posición REAL del sol a esa hora
  · sombreado cartográfico de apoyo, para que el relieve se lea a contraluz
  · perspectiva aérea por profundidad
  · oclusión de valle
  · bosque dibujado sobre los polígonos de OpenStreetMap
  · núcleos y edificios de OpenStreetMap

La fecha de referencia es de mitad de temporada: la trayectoria del sol cambia
a lo largo del invierno, así que la altura solar de la lámina elegida puede
diferir unos grados de la real. El azimut, que es lo que manda en qué ladera
queda en sombra, se respeta por construcción. Queda documentado en el JSON.

Uso: .venv/bin/python -m construccion.relieve_render
     COTA_ESCENARIO=formigal .venv/bin/python -m construccion.relieve_render
(mismo escenario que el panorama: construccion/escenario.py)
"""
import json
import math
from datetime import datetime, timedelta

import numpy as np
from PIL import Image, ImageDraw
from construccion.escenario import actual
from cota.escritura import ahora_utc_iso, escribe_json, guarda_imagen

ESC = actual()
DIR_DATOS = ESC.salida
DIR_LAMINAS = DIR_DATOS / "relieve"
CAMPOS = ESC.campos

LAT, LON = ESC.lat0, ESC.lon0         # origen de la proyección y del sol
FECHA_REF = datetime(2027, 2, 1)     # mitad de temporada
PASO_MIN = 20                        # una lámina cada 20 min de sol
COTA_NIEVE_BASE = 1500               # la lámina es la cara invernal
CALIDAD = 82

# Colores: ladera en sombra -> ladera al sol, para roca/bosque y para nieve
ROCA_S = np.array([44, 58, 68]); ROCA_L = np.array([152, 160, 150])
NIEVE_S = np.array([84, 119, 165]); NIEVE_L = np.array([253, 254, 255])
BRUMA_DIA = np.array([178, 203, 223])
BRUMA_NOCHE = np.array([30, 52, 80])


# ------------------------------------------------------------------ el sol

def posicion_solar(fecha, lat, lon):
    """NOAA de baja precisión. Devuelve altura y azimut en grados."""
    d = (fecha - datetime(2000, 1, 1, 12)).total_seconds() / 86400.0
    g = math.radians(357.529 + 0.98560028 * d)
    q = 280.459 + 0.98564736 * d
    L = math.radians(q + 1.915 * math.sin(g) + 0.020 * math.sin(2 * g))
    e = math.radians(23.439 - 0.00000036 * d)
    ar = math.degrees(math.atan2(math.cos(e) * math.sin(L), math.cos(L)))
    dec = math.asin(math.sin(e) * math.sin(L))
    gmst = (18.697374558 + 24.06570982441908 * d) % 24
    lst = (gmst + lon / 15) * 15
    h = math.radians(lst - ar)
    la = math.radians(lat)
    alt = math.asin(math.sin(la) * math.sin(dec) +
                    math.cos(la) * math.cos(dec) * math.cos(h))
    az = math.atan2(-math.sin(h),
                    math.tan(dec) * math.cos(la) - math.sin(la) * math.cos(h))
    return math.degrees(alt), (math.degrees(az) + 360) % 360


def sombreado(inclin, orient, alt_deg, az_deg):
    """Coseno del ángulo de incidencia. `orient` es el azimut de ASCENSO, así
    que la cara mira a orient+180: confundirlos invierte luces y sombras."""
    sa = math.radians(max(0.0, alt_deg))
    sz = math.radians(az_deg)
    cara = np.radians((np.degrees(orient) + 180.0) % 360.0) if orient.max() < 7 \
        else np.radians((orient + 180.0) % 360.0)
    v = (np.cos(inclin) * math.sin(sa) +
         np.sin(inclin) * math.cos(sa) * np.cos(sz - cara))
    return np.clip(v, 0, 1)


class Arrojadas:
    """Sombras arrojadas: qué laderas quedan a la sombra de OTRA montaña.

    El sombreado de arriba sólo mira cómo está orientada cada ladera; una
    solana al pie de una cresta salía al sol aunque la cresta le tapara el sol
    de la tarde. Aquí, desde cada píxel del dibujo se lanza un rayo hacia el
    sol sobre el MDT05 (el mosaico real, no lo que se ve en el panorama: lo
    que tapa puede estar oculto tras una loma) y se mira cuánto le falta al
    terreno para cortarlo.

    La posición de cada píxel sale de la propia proyección: la columna da el
    eje horizontal, y la fila y la altitud dan la profundidad. Se calcula a
    media resolución y se suaviza: el borde de una sombra de montaña es blando.
    Devuelve 1 = al sol, 0 = en sombra arrojada."""

    PASOS = np.geomspace(35.0, 7000.0, 34)      # metros a lo largo del rayo

    def __init__(self, pano, cotas, mascara):
        pr = pano["proyeccion"]
        d = np.load(ESC.mosaico)
        self.elev = d["elev"]
        self.lat_max, self.lat_min = float(d["lat_max"]), float(d["lat_min"])
        self.lon_min, self.lon_max = float(d["lon_min"]), float(d["lon_max"])
        self.ang = math.radians(pr["angulo_eje_horizontal"])
        s, K, E = pr["px_por_metro"], pr["acortamiento_profundidad"], pr["exageracion_vertical"]
        cos_l = math.cos(math.radians(LAT))
        # u_min, calibrado como en proyector()
        ref = pano["remontes"][0]
        este = (ref["base_ll"][0] - LON) * 111320.0 * cos_l
        norte = (ref["base_ll"][1] - LAT) * 111320.0
        u_min = este * math.cos(self.ang) + norte * math.sin(self.ang) - ref["base"][0] / s

        self.forma = cotas.shape
        self.m = mascara[::2, ::2]
        z = cotas[::2, ::2][self.m].astype(np.float64)
        ys, xs = np.nonzero(self.m)
        u = u_min + (xs * 2 + 0.5) / s
        v = pr["v_max"] - (((ys * 2 + 0.5) - pr["margen_cielo"]) / s - (pr["z_max"] - z) * E) / K
        # Ese mismo relleno hacia abajo desplaza la profundidad: +36 m es lo
        # que mejor casa el dibujo con el MDT (medido: el error cuadrático
        # medio de la altitud baja de 20,7 a 11,6 m).
        v = v + 36.0
        # (u, v) -> este, norte
        self.este = u * math.cos(self.ang) - v * math.sin(self.ang)
        self.norte = u * math.sin(self.ang) + v * math.cos(self.ang)
        self.k_lon = 1.0 / (111320.0 * cos_l)
        self.k_lat = 1.0 / 111320.0
        # El rayo sale de la altitud del MDT en ese punto, no de la del
        # píxel: el dibujo rellena cada fila de profundidad hacia abajo y la
        # altitud pintada difiere de la del terreno en ~12 m (rms), bastante
        # para que una ladera al sol se hiciera sombra a sí misma.
        h = self._altura(self.este, self.norte)
        self.z = np.where(h > -5000, h, z)

    def _altura(self, este, norte):
        alto, ancho = self.elev.shape
        fx = (LON + este * self.k_lon - self.lon_min) / (self.lon_max - self.lon_min) * (ancho - 1)
        fy = (self.lat_max - (LAT + norte * self.k_lat)) / (self.lat_max - self.lat_min) * (alto - 1)
        fuera = (fx < 0) | (fx > ancho - 1) | (fy < 0) | (fy > alto - 1)
        h = self.elev[np.clip(np.rint(fy), 0, alto - 1).astype(np.intp),
                      np.clip(np.rint(fx), 0, ancho - 1).astype(np.intp)]
        return np.where(fuera, -1e4, h)       # fuera del mosaico nada tapa

    def luz(self, alt_deg, az_deg):
        alt, az = math.radians(alt_deg), math.radians(az_deg)
        de, dn, dz = math.sin(az) * math.cos(alt), math.cos(az) * math.cos(alt), math.sin(alt)
        # holgura angular mínima entre el rayo y el terreno (rad, aprox.)
        holgura = np.full(self.z.shape, 1.0)
        for t in self.PASOS:
            h = self._altura(self.este + de * t, self.norte + dn * t)
            np.minimum(holgura, (self.z + dz * t + 6.0 - h) / t, out=holgura)
        # Al sol todo lo que tiene el rayo libre, por poco que sea: una ladera
        # con el sol rasante ya sale apagada por su propio sombreado, y
        # restarle aquí otra vez aplanaba el mediodía (p90 de 228 a 226). La
        # penumbra queda del lado de la sombra; el borde blando lo da el
        # suavizado de abajo.
        lit = np.clip(holgura / 0.012 + 1.0, 0.0, 1.0)
        media = np.ones(self.m.shape, np.float32)
        media[self.m] = lit
        img = Image.fromarray((media * 255).astype(np.uint8)).resize(
            (self.forma[1], self.forma[0]), Image.BILINEAR)
        from PIL import ImageFilter
        return np.asarray(img.filter(ImageFilter.GaussianBlur(1.6)), np.float32) / 255.0


def suaviza_x(a, r=4):
    """Mediana horizontal.

    El primer plano salía a rayas verticales. No es ruido del relieve: el
    barrido de ocultación pinta por columnas, y donde el MDT no cubre las
    filas más cercanas, cada columna empieza a pintar a una profundidad
    distinta. Eso cambia la bruma y el sombreado de columna a columna. La
    mediana lo cose sin emborronar las aristas de las crestas, que sí son
    reales."""
    if r < 1:
        return a
    pila = np.stack([np.roll(a, k, axis=1) for k in range(-r, r + 1)])
    # los bordes se dejan como están para no arrastrar el envolvente de roll
    salida = np.median(pila, axis=0)
    salida[:, :r] = a[:, :r]
    salida[:, -r:] = a[:, -r:]
    return salida


def estirado(a, mascara):
    """Lleva el sombreado a todo el rango útil. En una vista oblicua sólo se
    ven las laderas que miran al observador, así que sin esto el histograma
    se apelotona y el relieve sale plano."""
    vivos = a[mascara]
    if vivos.size < 10:
        return a
    lo, hi = np.percentile(vivos, 2), np.percentile(vivos, 98)
    if hi - lo < 1e-4:
        return a
    return np.clip((a - lo) / (hi - lo), 0, 1)


# -------------------------------------------------------------- geometría

def velo_dominio(pano, cotas, cerca=230, lejos=470):
    """Alfa que desvanece el panorama lejos del dominio esquiable.

    El relieve se extiende mucho más allá de las pistas, y esas zonas salían
    como manchas planas sin detalle que afeaban el conjunto. El mapa oficial
    de la estación hace lo mismo: se difumina en los bordes. `cerca` y `lejos`
    van en píxeles de la imagen."""
    alto, ancho = cotas.shape
    rx = 4                                   # retícula reducida para dilatar
    gw, gh = ancho // rx, alto // rx
    semilla = np.zeros((gh, gw), dtype=bool)
    for grupo in (pano["pistas"], pano["remontes"]):
        for f in grupo:
            for tramo in f["l"]:
                for x, y in tramo:
                    c, r = int(x) // rx, int(y) // rx
                    if 0 <= r < gh and 0 <= c < gw:
                        semilla[r, c] = True
    pasos = int(math.ceil(lejos / rx))
    dist = np.full((gh, gw), float(pasos), dtype=np.float32)
    dist[semilla] = 0.0
    frente = semilla.copy()
    for k in range(1, pasos + 1):
        crece = frente.copy()
        crece[1:, :] |= frente[:-1, :]
        crece[:-1, :] |= frente[1:, :]
        crece[:, 1:] |= frente[:, :-1]
        crece[:, :-1] |= frente[:, 1:]
        nuevos = crece & ~frente
        dist[nuevos] = k
        frente = crece
        if not nuevos.any():
            break
    dist *= rx
    fy = np.clip(np.arange(alto) * gh // alto, 0, gh - 1)
    fx = np.clip(np.arange(ancho) * gw // ancho, 0, gw - 1)
    d = dist[np.ix_(fy, fx)]
    a = np.clip((lejos - d) / max(1.0, lejos - cerca), 0, 1)
    return suaviza_x(a, 10) ** 1.3


def proyector(pano):
    pr = pano["proyeccion"]
    ang = math.radians(pr["angulo_eje_horizontal"])
    s, K = pr["px_por_metro"], pr["acortamiento_profundidad"]
    E, margen = pr["exageracion_vertical"], pr["margen_cielo"]
    v_min, v_max, z_max = pr["v_min"], pr["v_max"], pr["z_max"]
    # u_min se recupera del ancho y la escala
    cos_l = math.cos(math.radians(LAT))

    def u_de(lon, lat):
        este = (np.asarray(lon) - LON) * 111320.0 * cos_l
        norte = (np.asarray(lat) - LAT) * 111320.0
        u = este * math.cos(ang) + norte * math.sin(ang)
        v = -este * math.sin(ang) + norte * math.cos(ang)
        return u, v

    # el origen en x se calibra con un punto conocido del propio JSON
    ref = pano["remontes"][0]
    u_ref, _ = u_de(ref["base_ll"][0], ref["base_ll"][1])
    u_min = u_ref - ref["base"][0] / s

    def proyecta(lon, lat, z):
        u, v = u_de(lon, lat)
        x = (u - u_min) * s
        y = ((v_max - v) * K + (z_max - np.asarray(z)) * E) * s + margen
        return x, y, (v - v_min) / (v_max - v_min)

    return proyecta


def dentro(poligono, lon, lat):
    """Punto en polígono por cruce de rayos."""
    dentro_ = False
    n = len(poligono)
    j = n - 1
    for i in range(n):
        xi, yi = poligono[i]
        xj, yj = poligono[j]
        if (yi > lat) != (yj > lat):
            if lon < (xj - xi) * (lat - yi) / (yj - yi + 1e-12) + xi:
                dentro_ = not dentro_
        j = i
    return dentro_


def puntos_de_bosque(pano, cotas, proyecta, paso_m=24):
    """Siembra árboles dentro de los polígonos de bosque de OSM y se queda con
    los que de verdad se ven (su altitud coincide con la pintada en ese
    píxel)."""
    ruta = ESC.bosque
    if not ruta.exists():
        print("  sin bosque.json: no se dibuja arbolado")
        return []
    polis = json.loads(ruta.read_text())["poligonos"]
    alto, ancho = cotas.shape
    paso_lat = paso_m / 111320.0
    paso_lon = paso_m / (111320.0 * math.cos(math.radians(LAT)))
    arboles = []
    for poli in polis:
        lons = [p[0] for p in poli]; lats = [p[1] for p in poli]
        lo0, lo1 = min(lons), max(lons)
        la0, la1 = min(lats), max(lats)
        la = la0
        while la <= la1:
            lo = lo0
            while lo <= lo1:
                if dentro(poli, lo, la):
                    arboles.append((lo, la))
                lo += paso_lon
            la += paso_lat
    if not arboles:
        return []
    lo = np.array([a[0] for a in arboles]); la = np.array([a[1] for a in arboles])
    # altitud: la del terreno pintado en su propio píxel, iterando una vez
    x0, y0, _ = proyecta(lo, la, np.full(lo.shape, 1800.0))
    salida = []
    for k in range(len(lo)):
        # búsqueda de la fila cuyo terreno coincide con la proyección
        c = int(round(x0[k]))
        if c < 0 or c >= ancho:
            continue
        col = cotas[:, c]
        filas = np.nonzero(col > 0)[0]
        if filas.size == 0:
            continue
        # el árbol está donde el terreno visible de esa columna tiene su
        # altitud; se busca el cruce más alto en pantalla
        mejor, dmin = None, 1e9
        for f in filas[::3]:
            xx, yy, pp = proyecta(lo[k], la[k], col[f])
            d = abs(yy - f)
            if d < dmin:
                dmin, mejor = d, (xx, yy, pp, col[f])
        if mejor and dmin < 9 and mejor[3] > 0:
            salida.append(mejor)
    return salida


def nucleos(pano, cotas, proyecta):
    ruta = ESC.edificios
    if not ruta.exists():
        print("  sin edificios.json: no se dibujan casas")
        return []
    pts = json.loads(ruta.read_text())["puntos"]
    alto, ancho = cotas.shape
    salida = []
    for lo, la in pts:
        x0, _, _ = proyecta(lo, la, 1800.0)
        c = int(round(float(x0)))
        if c < 0 or c >= ancho:
            continue
        col = cotas[:, c]
        filas = np.nonzero(col > 0)[0]
        if filas.size == 0:
            continue
        mejor, dmin = None, 1e9
        for f in filas[::3]:
            xx, yy, pp = proyecta(lo, la, col[f])
            d = abs(yy - f)
            if d < dmin:
                dmin, mejor = d, (float(xx), float(yy), float(pp))
        if mejor and dmin < 6:
            salida.append(mejor)
    return salida


# ---------------------------------------------------------------- dibujo

def dibuja_arboles(img, arboles, luz_dir, noche):
    """Bosque, no árboles sueltos.

    La primera versión dibujaba coníferas de 7 px que se leían una a una y
    parecían pegatinas. En un mapa de estación el bosque es una MANCHA con
    textura: muchas marcas pequeñas y apretadas. Así que aquí van pequeñas,
    densas y con poco contraste entre ellas."""
    d = ImageDraw.Draw(img, "RGBA")
    for x, y, prof, _ in sorted(arboles, key=lambda a: -a[2]):
        # Cada árbol, un poco distinto (tamaño, tono y sitio), con semilla en
        # su posición: sembrados en rejilla y todos iguales se veían en filas.
        r1 = math.sin(x * 12.9898 + y * 78.233) * 43758.5453 % 1.0
        r2 = math.sin(x * 39.3468 + y * 11.135) * 24634.6345 % 1.0
        x = x + (r1 - 0.5) * 2.2
        y = y + (r2 - 0.5) * 1.4
        esc = (1.0 - 0.5 * prof) * (0.78 + 0.5 * r2)
        h = max(1.5, 4.4 * esc)
        w = h * 0.46
        if noche:
            copa = (24, 40, 56)
            sombra = (16, 28, 42)
        else:
            t = 0.4 + 0.6 * luz_dir
            v = 0.86 + 0.28 * r1
            copa = (int((34 + 24 * t) * v), int((58 + 40 * t) * v), int((44 + 26 * t) * v))
            sombra = (int(copa[0] * 0.62), int(copa[1] * 0.66), int(copa[2] * 0.74))
        a = int(216 - 96 * prof)
        d.polygon([(x, y - h), (x - w, y), (x + w, y)], fill=copa + (a,))
        # media copa en sombra: da volumen sin leerse árbol a árbol
        if h > 2.2:
            d.polygon([(x, y - h), (x, y), (x + w, y)], fill=sombra + (int(a * 0.55),))


def dibuja_casas(img, casas, noche):
    d = ImageDraw.Draw(img, "RGBA")
    for x, y, prof in sorted(casas, key=lambda c: -c[2]):
        esc = 1.0 - 0.45 * prof
        w = max(1.6, 3.6 * esc)
        h = w * 0.66
        a = int(226 - 96 * prof)
        muro = (224, 219, 212) if not noche else (66, 78, 96)
        tejado = (142, 122, 110) if not noche else (40, 50, 66)
        d.rectangle([x - w / 2, y - h, x + w / 2, y], fill=muro + (a,))
        d.polygon([(x - w * 0.6, y - h), (x + w * 0.6, y - h), (x, y - h * 1.6)],
                  fill=tejado + (a,))
    if not noche or not casas:
        return
    # De noche, el pueblo: unas dos de cada tres casas con una ventana
    # encendida (semilla por posición) y el resplandor del conjunto sobre la
    # nieve. Qué casa tiene luz no es dato: es ilustración, como el bosque.
    from PIL import ImageFilter
    halo = Image.new("RGBA", img.size, (0, 0, 0, 0))
    dh = ImageDraw.Draw(halo)
    for x, y, prof in casas:
        if math.sin(x * 12.9898 + y * 78.233) * 43758.5453 % 1.0 > 0.66:
            continue
        esc = 1.0 - 0.45 * prof
        w = max(1.6, 3.6 * esc)
        h = w * 0.66
        r = w * 2.4
        dh.ellipse([x - r, y - h * 0.5 - r * 0.6, x + r, y - h * 0.5 + r * 0.6],
                   fill=(255, 196, 120, 46))
        d.rectangle([x - w * 0.2, y - h * 0.72, x + w * 0.12, y - h * 0.28],
                    fill=(255, 214, 140, 230))
    halo = halo.filter(ImageFilter.GaussianBlur(5))
    # sólo sobre el terreno: el resplandor no pinta el cielo
    alfa = np.asarray(halo.getchannel("A"), np.float32) * (np.asarray(img.getchannel("A"), np.float32) / 255.0)
    halo.putalpha(Image.fromarray(alfa.astype(np.uint8)))
    img.alpha_composite(halo)


# ----------------------------------------------------------------- lámina

def fundido_frente(mascara, alto_fundido=46):
    """Alfa que disuelve el borde DELANTERO del terreno en bruma.

    Delante de la primera fila del MDT no hay terreno (ver panorama.py: antes
    se inventaba estirando cada columna hasta el borde, y salían rayas). Sin
    este fundido quedaría un corte seco donde termina el modelo digital. Con
    él, el primer plano se pierde en la niebla del valle, que es como se ve
    una montaña de verdad desde lejos.

    Para cada columna se mide la distancia, hacia arriba, desde su píxel de
    terreno más bajo, y el alfa sube de 0 a 1 a lo largo de `alto_fundido`
    píxeles. Se suaviza entre columnas para que el borde no sea dentado.
    """
    alto, _ = mascara.shape
    filas = np.arange(alto)[:, None]
    hay = mascara.any(axis=0)
    frente = np.where(hay, alto - 1 - np.argmax(mascara[::-1], axis=0), 0)
    # Donde el terreno llega al borde de la imagen (el primer plano de
    # panorama.py), no hay borde que disolver: lo corta el encuadre, como en
    # una foto. Se empuja el frente fuera de la imagen para no fundirlo.
    frente = np.where(frente >= alto - 4, alto + alto_fundido, frente)
    frente = suaviza_x(frente[None, :].astype(np.float32), 8)[0]
    d = frente[None, :] - filas
    return np.clip(d / alto_fundido, 0.0, 1.0) ** 1.6


def lamina(cotas, inclin, orient, prof, carto, hundido, mascara, velo,
           alt_sol, az_sol, arboles, casas, arrojadas=None):
    noche = alt_sol < -0.8
    alto, ancho = cotas.shape
    lit = None
    if noche:
        sol = np.zeros_like(cotas)
        directa = 0.0
        base, k_carto, k_sol = 0.14, 0.84, 0.0
        bruma = BRUMA_NOCHE
    else:
        sol = sombreado(inclin, orient, alt_sol, az_sol)
        # A la sombra de otra montaña llega mucho menos sol, mire adonde mire
        # la ladera. Se deja un 40 % del sombreado: la nieve de alrededor
        # devuelve luz y, con menos, las láminas de la mañana (media montaña
        # en sombra) perdían el relieve: de 70 a 52 niveles de contraste.
        sol_ladera = sol
        if arrojadas is not None:
            lit = arrojadas.luz(alt_sol, az_sol)
            sol = sol * (0.40 + 0.60 * lit)     # sólo cambia donde la ladera mira al sol
        directa = min(1.0, max(0.0, math.sin(math.radians(max(0.0, alt_sol))) * 1.7))
        base, k_carto, k_sol = 0.12, 0.70, 0.40
        bruma = BRUMA_DIA

    l = np.clip(base + k_carto * carto + k_sol * directa * sol - 0.30 * hundido, 0, 1)
    l = suaviza_x(l, 4)
    # Curva en S: el histograma del sombreado se apelotona en la zona clara
    # porque casi toda la nieve visible está bien iluminada. Esto separa los
    # tonos sin tocar los extremos. Medido: de 34 a ~70 niveles entre p10 y p90.
    l = np.clip((l - 0.5) * 1.32 + 0.56, 0, 1)
    # La sombra de otra montaña se tiene que VER, no sólo restar un poco de
    # sol: con el sol bajo la luz directa pesa poco en la fórmula de arriba
    # (el sombreado cartográfico manda, para que el relieve se lea) y las
    # láminas de primera y de última hora salían casi iguales. Entra con el
    # sol ya sobre el horizonte (5°) y nunca apaga más de un 22 %: la forma
    # del terreno se sigue leyendo dentro de la sombra.
    somb = None
    if lit is not None:
        # Sólo la sombra ARROJADA: la ladera que mira al sol y lo tiene tapado
        # por otra montaña. La que le da la espalda ya sale sin sol por su
        # orientación, y además es la que ilumina la luz cartográfica (325°):
        # oscurecerla otra vez apagaba los píxeles más claros y aplanaba el
        # mediodía (contraste p10–p90 a las 11:40: de 40,6 a 37,6).
        somb = (1.0 - lit) * np.clip(sol_ladera / 0.25, 0.0, 1.0) * min(1.0, max(0.0, alt_sol) / 5.0)
        l = l * (1.0 - 0.22 * somb)

    nev = np.clip((cotas - COTA_NIEVE_BASE + 90) / 180.0, 0, 1)
    t = np.clip((cotas - 1400) / 1250.0, 0, 1)[..., None]
    roca_s = ROCA_S + np.array([24, 26, 34]) * t
    roca_l = ROCA_L + np.array([18, 16, 24]) * t
    nev3 = nev[..., None]
    cs = roca_s + (NIEVE_S - roca_s) * nev3
    cl = roca_l + (NIEVE_L - roca_l) * nev3
    if noche:
        cs = cs * 0.26 + np.array([16, 30, 58])
        cl = cl * 0.34 + np.array([22, 40, 72])

    rgb = cs + (cl - cs) * l[..., None]
    # tinte cálido sólo donde pega el sol de verdad
    calor = (directa * sol)[..., None] * np.array([24, 13, -11])
    rgb = rgb + calor
    if somb is not None:
        # Sombra azulada (la ilumina el cielo) y, con el sol bajo, luz dorada
        # en las laderas que lo miran: lo que distingue una mañana de un
        # mediodía en la nieve.
        rgb = rgb + somb[..., None] * np.array([-12, -3, 9])
        bajo = min(1.0, max(0.0, 1.0 - alt_sol / 24.0))
        rgb = rgb + (lit * sol_ladera * bajo * nev)[..., None] * np.array([26, 10, -16])
    # perspectiva aérea
    f = np.clip(prof * 0.40, 0, 0.44)[..., None]
    rgb = rgb + (bruma - rgb) * f
    rgb = np.clip(rgb, 0, 255).astype(np.uint8)

    alfa = (np.where(mascara, 1.0, 0.0) * velo)
    rgba = np.dstack([rgb, np.clip(alfa * 255, 0, 255).astype(np.uint8)])
    img = Image.fromarray(rgba, "RGBA")
    dibuja_arboles(img, arboles, directa, noche)
    dibuja_casas(img, casas, noche)
    return img


def main():
    pano = json.loads((DIR_DATOS / "panorama.json").read_text())
    d = np.load(CAMPOS)
    cotas, orient, inclin, prof = d["cotas"], d["orient"], d["inclin"], d["prof"]
    mascara = cotas > 0
    print(f"Campos {cotas.shape[1]}x{cotas.shape[0]}, "
          f"{mascara.mean()*100:.0f} % con terreno")

    carto = estirado(sombreado(inclin, orient, 28, 325), mascara) * mascara
    carto = suaviza_x(carto, 5) * mascara
    prof = suaviza_x(prof, 6)
    # oclusión de valle: lo hundido respecto a su entorno se oscurece
    k = 23
    pad = np.pad(np.where(mascara, cotas, np.nan), k // 2, mode="edge")
    acum = np.zeros_like(cotas); cuenta = np.zeros_like(cotas)
    for i in range(0, k, 4):
        for j in range(0, k, 4):
            trozo = pad[i:i + cotas.shape[0], j:j + cotas.shape[1]]
            val = ~np.isnan(trozo)
            acum += np.where(val, np.nan_to_num(trozo), 0)
            cuenta += val
    entorno = np.where(cuenta > 0, acum / np.maximum(cuenta, 1), cotas)
    hundido = np.clip((entorno - cotas) / 90.0, 0, 1) * mascara

    proyecta = proyector(pano)
    print("Encuadrando sobre el dominio esquiable…")
    velo = velo_dominio(pano, cotas) * fundido_frente(mascara)
    print(f"  {velo[mascara].mean()*100:.0f} % de opacidad media sobre el terreno")
    print("Sembrando bosque…")
    arboles = puntos_de_bosque(pano, cotas, proyecta)
    print(f"  {len(arboles)} árboles visibles")
    print("Situando edificios…")
    casas = nucleos(pano, cotas, proyecta)
    print(f"  {len(casas)} edificios visibles")

    arrojadas = Arrojadas(pano, cotas, mascara) if ESC.mosaico.exists() else None
    if arrojadas is None:
        print("  sin mosaico del MDT: láminas sin sombras arrojadas")

    DIR_LAMINAS.mkdir(parents=True, exist_ok=True)
    for viejo in list(DIR_LAMINAS.glob("*.jpg")) + list(DIR_LAMINAS.glob("*.webp")):
        viejo.unlink()

    laminas = []
    t = FECHA_REF.replace(hour=0, minute=0)
    fin = FECHA_REF.replace(hour=23, minute=59)
    while t <= fin:
        alt, az = posicion_solar(t - timedelta(hours=1), LAT, LON)  # local -> UTC
        if alt > 0.5:
            nombre = f"sol_{t.hour:02d}{t.minute:02d}.webp"
            img = lamina(cotas, inclin, orient, prof, carto, hundido, mascara,
                         velo, alt, az, arboles, casas, arrojadas)
            guarda_imagen(img, DIR_LAMINAS / nombre, "WEBP", quality=CALIDAD, method=4)
            laminas.append({"fichero": nombre, "hora": t.strftime("%H:%M"),
                            "alt": round(alt, 2), "az": round(az, 2), "noche": False})
            print(f"  {nombre}  sol {alt:5.1f}° az {az:6.1f}°  "
                  f"{(DIR_LAMINAS/nombre).stat().st_size/1024:.0f} KB")
        t += timedelta(minutes=PASO_MIN)

    img = lamina(cotas, inclin, orient, prof, carto, hundido, mascara, velo,
                 -20, 0, arboles, casas)
    guarda_imagen(img, DIR_LAMINAS / "noche.webp", "WEBP", quality=CALIDAD, method=4)
    laminas.append({"fichero": "noche.webp", "hora": "noche",
                    "alt": -20, "az": 0, "noche": True})

    total = sum(f.stat().st_size for f in DIR_LAMINAS.glob("*.webp"))
    manifiesto = {
        "generado_en": ahora_utc_iso(),
        "ancho": int(d["ancho"]), "alto": int(d["alto"]),
        "fecha_referencia": FECHA_REF.strftime("%Y-%m-%d"),
        "paso_minutos": PASO_MIN,
        "cota_nieve_lamina_m": COTA_NIEVE_BASE,
        "formato": "WebP con alfa: el cielo, el sol y la luna se dibujan por detrás",
        "formato": "WebP con alfa: el cielo, el sol y la luna se dibujan por detrás",
        "nota": ("Cada lámina está calculada con la posición REAL del sol a esa "
                 "hora para la fecha de referencia, que es de mitad de temporada. "
                 "Se elige por azimut, que es lo que decide qué ladera queda en "
                 "sombra; la altura solar puede diferir unos grados fuera de "
                 "enero-febrero. La nieve de la lámina es la cara invernal de la "
                 "estación, con cobertura por encima de "
                 f"{COTA_NIEVE_BASE} m."),
        "fuentes": {"relieve": "IGN MDT05 (5 m)",
                    "bosque y edificios": "OpenStreetMap (ODbL)"},
        "laminas": laminas,
    }
    escribe_json(DIR_LAMINAS / "laminas.json", manifiesto, separators=(",", ":"))
    print(f"\n{len(laminas)} láminas, {total/1024/1024:.1f} MB en total "
          f"(el navegador carga una)")


if __name__ == "__main__":
    main()
