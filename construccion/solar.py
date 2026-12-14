#!/usr/bin/env python3
"""Modelo de sol y sombra por zona, calculado sobre el MDT05 del IGN.

Responde a la pregunta que de verdad importa al esquiador: *a esta hora, en
esta zona, ¿da el sol o está en sombra, y cuánta energía recibe la nieve?*
De ahí sale luego si la nieve estará blanda, dura o helada.

Qué hace, todo con el relieve real (nada de valores inventados):

1. **Posición del sol** (azimut y altura) con el algoritmo NOAA.
2. **Pendiente y orientación** de cada zona, de la derivada del MDT.
3. **Horizonte real**: lanza rayos sobre el MDT en 72 direcciones y mide
   cuánto tapa la montaña de alrededor. Así se distingue la sombra propia (la
   ladera mira al otro lado) de la sombra proyectada (hay un pico delante).
4. **Radiación en la ladera**: directa según el ángulo de incidencia, más
   difusa según cuánto cielo ve la zona.

Se valida contra la irradiancia solar REAL medida en la estación XEMA de
Bonaigua (Z1, 2.262 m): ver `validar()`.

Uso:
  .venv/bin/python -m construccion.solar                 # validación contra Bonaigua
  .venv/bin/python -m construccion.solar --exportar      # datos_internos/solar_zonas.json
"""
import json
import math
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
from cota.escritura import ahora_utc_iso, escribe_json

RAIZ = Path(__file__).resolve().parent.parent
MOSAICO = RAIZ / "cache" / "dem" / "mosaico.npz"
DIR_DATOS = RAIZ / "web" / "datos"

CONSTANTE_SOLAR = 1361.0  # W/m2
# Transparencia atmosferica del modelo de Meinel. El 0.7 de manual es para
# atmosfera estandar a nivel del mar; aqui se calibra contra la irradiancia
# real medida en Bonaigua a 2.262 m (ver calibrar()).
# 0,76 salía de Bonaigua en febrero de 2026. Medido el 2026-11-14 en cinco
# estaciones de la XEMA y cinco meses (medicion/radiacion.py, §5.10): 0,75
# ponderado (enero 0,76, febrero 0,755, marzo 0,749, octubre 0,729, noviembre
# 0,750). Con 0,76 el despejado salía 5–24 W/m² alto según la estación.
TRANSPARENCIA = 0.75
N_AZIMUTES = 72           # cada 5 grados
ALCANCE_HORIZONTE_M = 8000
PASOS_HORIZONTE = 90


# =========================================================================
# Posición solar (NOAA Solar Position Algorithm, versión resumida)
# =========================================================================
def posicion_solar(cuando_utc, lat, lon):
    """Devuelve (altura, azimut) en grados. Azimut 0=N, 90=E."""
    dia_juliano = (cuando_utc - datetime(2000, 1, 1, 12, tzinfo=timezone.utc)).total_seconds() / 86400.0
    siglo = dia_juliano / 36525.0

    long_media = (280.46646 + siglo * (36000.76983 + siglo * 0.0003032)) % 360
    anomalia = 357.52911 + siglo * (35999.05029 - 0.0001537 * siglo)
    excentricidad = 0.016708634 - siglo * (0.000042037 + 0.0000001267 * siglo)
    centro = (math.sin(math.radians(anomalia)) * (1.914602 - siglo * (0.004817 + 0.000014 * siglo))
              + math.sin(math.radians(2 * anomalia)) * (0.019993 - 0.000101 * siglo)
              + math.sin(math.radians(3 * anomalia)) * 0.000289)
    long_verdadera = long_media + centro
    omega = 125.04 - 1934.136 * siglo
    long_aparente = long_verdadera - 0.00569 - 0.00478 * math.sin(math.radians(omega))

    oblicuidad = (23 + (26 + ((21.448 - siglo * (46.815 + siglo * (0.00059 - siglo * 0.001813)))) / 60) / 60)
    oblicuidad_corr = oblicuidad + 0.00256 * math.cos(math.radians(omega))

    declinacion = math.degrees(math.asin(
        math.sin(math.radians(oblicuidad_corr)) * math.sin(math.radians(long_aparente))))

    y = math.tan(math.radians(oblicuidad_corr / 2)) ** 2
    ecuacion_tiempo = 4 * math.degrees(
        y * math.sin(2 * math.radians(long_media))
        - 2 * excentricidad * math.sin(math.radians(anomalia))
        + 4 * excentricidad * y * math.sin(math.radians(anomalia)) * math.cos(2 * math.radians(long_media))
        - 0.5 * y * y * math.sin(4 * math.radians(long_media))
        - 1.25 * excentricidad * excentricidad * math.sin(2 * math.radians(anomalia)))

    minutos = cuando_utc.hour * 60 + cuando_utc.minute + cuando_utc.second / 60.0
    tiempo_verdadero = (minutos + ecuacion_tiempo + 4 * lon) % 1440
    angulo_horario = tiempo_verdadero / 4 - 180 if tiempo_verdadero / 4 >= 0 else tiempo_verdadero / 4 + 180

    lat_r, dec_r, ah_r = map(math.radians, (lat, declinacion, angulo_horario))
    cos_cenit = (math.sin(lat_r) * math.sin(dec_r)
                 + math.cos(lat_r) * math.cos(dec_r) * math.cos(ah_r))
    cos_cenit = max(-1.0, min(1.0, cos_cenit))
    cenit = math.degrees(math.acos(cos_cenit))
    altura = 90 - cenit

    # Refracción atmosférica (relevante cerca del horizonte)
    if altura > -0.575:
        te = math.tan(math.radians(altura))
        if altura > 5:
            r = 58.1 / te - 0.07 / te**3 + 0.000086 / te**5
        elif altura > -0.575:
            r = 1735 + altura * (-518.2 + altura * (103.4 + altura * (-12.79 + altura * 0.711)))
        altura += r / 3600.0

    den = math.cos(lat_r) * math.sin(math.radians(cenit))
    if abs(den) < 1e-9:
        azimut = 180.0
    else:
        ca = (math.sin(lat_r) * cos_cenit - math.sin(dec_r)) / den
        ca = max(-1.0, min(1.0, ca))
        # NOAA da el ángulo medido desde el SUR: hay que llevarlo a 0 = N.
        # Hasta el 2026-11-14 aquí se hacía `360 − ángulo` por la tarde y nada
        # por la mañana, que refleja el sol de norte a sur (a mediodía decía
        # 355° en vez de 185°): las laderas sur salían en sombra y las norte al
        # sol. No se notaba en la validación porque el piranómetro de Bonaigua
        # está en plano y ahí el azimut no cuenta. Ver §5.10.
        angulo = math.degrees(math.acos(ca))
        if angulo_horario > 0:
            azimut = angulo + 180
        else:
            azimut = 540 - angulo
    return altura, azimut % 360


# =========================================================================
# Terreno
# =========================================================================
class Terreno:
    def __init__(self, ruta=MOSAICO):
        d = np.load(ruta)
        self.z = d["elev"].astype(np.float64)
        self.lat_max = float(d["lat_max"]); self.lat_min = float(d["lat_min"])
        self.lon_min = float(d["lon_min"]); self.lon_max = float(d["lon_max"])
        self.alto, self.ancho = self.z.shape
        self.m_por_px_lat = (self.lat_max - self.lat_min) * 111320.0 / self.alto
        lat_media = (self.lat_max + self.lat_min) / 2
        self.m_por_px_lon = ((self.lon_max - self.lon_min) * 111320.0
                             * math.cos(math.radians(lat_media)) / self.ancho)

    def indice(self, lat, lon):
        fy = (self.lat_max - lat) / (self.lat_max - self.lat_min) * (self.alto - 1)
        fx = (lon - self.lon_min) / (self.lon_max - self.lon_min) * (self.ancho - 1)
        return fy, fx

    def altura(self, lat, lon):
        fy, fx = self.indice(lat, lon)
        if not (0 <= fy <= self.alto - 1 and 0 <= fx <= self.ancho - 1):
            return None
        y0, x0 = int(fy), int(fx)
        y1, x1 = min(y0 + 1, self.alto - 1), min(x0 + 1, self.ancho - 1)
        dy, dx = fy - y0, fx - x0
        v = float(self.z[y0, x0] * (1 - dy) * (1 - dx) + self.z[y1, x0] * dy * (1 - dx)
                  + self.z[y0, x1] * (1 - dy) * dx + self.z[y1, x1] * dy * dx)
        # Sin dato (NaN), igual que fuera del mosaico: al norte de la frontera
        # el relieve del Valle de Tena no tiene altura (travesia_zona.py).
        return None if math.isnan(v) else v

    def pendiente_orientacion(self, lat, lon, radio_px=3):
        """Pendiente (grados) y orientación (grados, 0=N, 90=E) de la ladera."""
        fy, fx = self.indice(lat, lon)
        y, x = int(round(fy)), int(round(fx))
        y = max(radio_px, min(self.alto - radio_px - 1, y))
        x = max(radio_px, min(self.ancho - radio_px - 1, x))
        dzdx = (self.z[y, x + radio_px] - self.z[y, x - radio_px]) / (2 * radio_px * self.m_por_px_lon)
        dzdy = (self.z[y - radio_px, x] - self.z[y + radio_px, x]) / (2 * radio_px * self.m_por_px_lat)
        pendiente = math.degrees(math.atan(math.hypot(dzdx, dzdy)))
        orientacion = (math.degrees(math.atan2(-dzdx, -dzdy))) % 360
        return pendiente, orientacion

    def horizonte(self, lat, lon, n_azimutes=N_AZIMUTES):
        """Ángulo de horizonte (grados sobre la horizontal) en cada dirección.
        Es lo que produce la sombra proyectada de los picos de alrededor."""
        z0 = self.altura(lat, lon)
        if z0 is None:
            return None
        angulos = []
        for i in range(n_azimutes):
            az = 360.0 * i / n_azimutes
            azr = math.radians(az)
            dlat_m, dlon_m = math.cos(azr), math.sin(azr)
            maximo = 0.0
            for paso in range(1, PASOS_HORIZONTE + 1):
                dist = ALCANCE_HORIZONTE_M * paso / PASOS_HORIZONTE
                lat_p = lat + (dlat_m * dist) / 111320.0
                lon_p = lon + (dlon_m * dist) / (111320.0 * math.cos(math.radians(lat)))
                zp = self.altura(lat_p, lon_p)
                if zp is None:
                    continue
                ang = math.degrees(math.atan2(zp - z0, dist))
                if ang > maximo:
                    maximo = ang
            angulos.append(maximo)
        return angulos

    @staticmethod
    def horizonte_en(angulos, azimut):
        """Interpola el ángulo de horizonte para un azimut cualquiera."""
        n = len(angulos)
        pos = azimut / 360.0 * n
        i0 = int(pos) % n
        i1 = (i0 + 1) % n
        f = pos - int(pos)
        return angulos[i0] * (1 - f) + angulos[i1] * f


def factor_vista_cielo(angulos):
    """Fracción de cielo visible: 1 en campo abierto, menos en un circo.
    Controla cuánta radiación difusa llega a la zona."""
    return float(np.mean([math.cos(math.radians(a)) ** 2 for a in angulos]))


# =========================================================================
# Radiación
# =========================================================================
def radiacion(altura_sol, altitud_m, incidencia_cos, iluminado, vista_cielo):
    """Modelo de cielo despejado sobre ladera inclinada.
    Directa: Meinel con masa de aire de Kasten-Young, corregida por altitud.
    Difusa: fracción de la global, reducida por el cielo que tapa el relieve.
    Devuelve (global_en_ladera, directa, difusa) en W/m2."""
    if altura_sol <= 0:
        return 0.0, 0.0, 0.0
    cenit = 90.0 - altura_sol
    masa_aire = 1.0 / (math.cos(math.radians(cenit)) + 0.50572 * (96.07995 - cenit) ** -1.6364)
    # menos atmósfera que atravesar en altura
    masa_aire *= math.exp(-altitud_m / 8435.0)
    directa_normal = CONSTANTE_SOLAR * TRANSPARENCIA ** (masa_aire ** 0.678)
    directa = directa_normal * max(0.0, incidencia_cos) * (1.0 if iluminado else 0.0)
    difusa = 0.13 * CONSTANTE_SOLAR * math.sin(math.radians(altura_sol)) * vista_cielo
    return directa + difusa, directa, difusa


# Transmitancia de las nubes: qué fracción de la radiación de cielo despejado
# llega con la nubosidad que PREVÉN los modelos (mediana de GFS, IFS e
# ICON-EU por niveles). Ajustada el 2026-11-14 contra la irradiancia medida en
# los siete piranómetros de la XEMA, 3.999 horas de 27 días, plazo ≤ 48 h, y
# validada fuera de muestra (días pares ↔ impares): error 193 → 88 W/m²
# frente a no descontar las nubes, y 139 → 88 frente a la fórmula que usaba el
# plan del día. La nube baja es la que manda; la alta (cirros) apenas resta.
# Mide la global en plano horizontal: aplicarla igual a la directa y a la
# difusa de una ladera es aproximación. Ver medicion/radiacion.py y §5.10.
NUBES_BAJA, NUBES_MEDIA, NUBES_ALTA = 0.615, 0.072, 0.171
# Sin niveles (sólo la total): k = 1 − 0,53·N^0,5, peor (MAE 106 W/m²).
NUBES_TOTAL_A, NUBES_TOTAL_B = 0.52, 0.5


def transmitancia_nubes(total=None, baja=None, media=None, alta=None):
    """Fracción (0–1) de la radiación despejada que llega con esa nubosidad
    prevista (%). Sin ningún dato de nubes, 1: cielo despejado, y se dice."""
    if baja is not None or media is not None or alta is not None:
        k = 1.0 - (NUBES_BAJA * (baja or 0.0) + NUBES_MEDIA * (media or 0.0)
                   + NUBES_ALTA * (alta or 0.0)) / 100.0
        return min(1.0, max(0.0, k))
    if total is None:
        return 1.0
    return min(1.0, max(0.0, 1.0 - NUBES_TOTAL_A * (max(0.0, total) / 100.0) ** NUBES_TOTAL_B))


def coseno_incidencia(altura_sol, azimut_sol, pendiente, orientacion):
    """Ángulo entre el rayo solar y la normal de la ladera."""
    hs, az = math.radians(altura_sol), math.radians(azimut_sol)
    p, o = math.radians(pendiente), math.radians(orientacion)
    return (math.sin(hs) * math.cos(p)
            + math.cos(hs) * math.sin(p) * math.cos(az - o))


class ZonaSolar:
    """Todo lo que el relieve condiciona en una zona, precalculado una vez."""

    def __init__(self, terreno, nombre, lat, lon):
        self.nombre, self.lat, self.lon = nombre, lat, lon
        self.altitud = terreno.altura(lat, lon)
        self.pendiente, self.orientacion = terreno.pendiente_orientacion(lat, lon)
        self.horizonte = terreno.horizonte(lat, lon)
        self.vista_cielo = factor_vista_cielo(self.horizonte)
        self._terreno = terreno

    def instante(self, cuando_utc):
        alt, az = posicion_solar(cuando_utc, self.lat, self.lon)
        h = Terreno.horizonte_en(self.horizonte, az)
        tapado_por_relieve = alt <= h
        ci = coseno_incidencia(alt, az, self.pendiente, self.orientacion)
        de_espaldas = ci <= 0
        iluminado = (alt > 0) and not tapado_por_relieve and not de_espaldas
        glob, dir_, dif = radiacion(alt, self.altitud, ci, iluminado, self.vista_cielo)
        return {
            "altura_sol": round(alt, 2), "azimut_sol": round(az, 1),
            "horizonte": round(h, 2), "iluminado": iluminado,
            "motivo_sombra": (None if iluminado else
                              "noche" if alt <= 0 else
                              "sombra de relieve" if tapado_por_relieve else
                              "ladera de espaldas al sol"),
            "incidencia_cos": round(max(0.0, ci), 3),
            "radiacion_wm2": round(glob, 1),
            "directa_wm2": round(dir_, 1), "difusa_wm2": round(dif, 1),
        }

    def dia(self, fecha, paso_min=30):
        """Serie del día completo en hora UTC."""
        t = datetime(fecha.year, fecha.month, fecha.day, tzinfo=timezone.utc)
        salida = []
        while t.date() == fecha:
            salida.append((t, self.instante(t)))
            t += timedelta(minutes=paso_min)
        return salida

    def resumen_dia(self, fecha):
        serie = self.dia(fecha)
        horas_sol = sum(1 for _, s in serie if s["iluminado"]) * 0.5
        energia = sum(s["radiacion_wm2"] for _, s in serie) * 1800 / 1e6  # MJ/m2
        return {"horas_sol": horas_sol, "energia_mj_m2": round(energia, 2)}


# =========================================================================
# Validación contra la irradiancia REAL medida en Bonaigua (XEMA Z1)
# =========================================================================
Z1 = {"nombre": "Bonaigua (XEMA Z1)", "lat": 42.6469, "lon": 0.9849, "alt": 2262}


def _carga_obs_z1():
    import glob
    ficheros = sorted(glob.glob(str(RAIZ / "cache" / "obs" / "Z1_*.json")))
    if not ficheros:
        return None
    return json.loads(Path(ficheros[-1]).read_text())["datos"]


def validar():
    datos = _carga_obs_z1()
    if not datos:
        print("No hay observaciones de Z1 en cache/obs/. Ejecuta antes obs_xema.py")
        return
    terreno = Terreno()
    zona = ZonaSolar(terreno, Z1["nombre"], Z1["lat"], Z1["lon"])
    print(f"Zona: {zona.nombre}")
    print(f"  altitud MDT      : {zona.altitud:.0f} m  (estación: {Z1['alt']} m)")
    print(f"  pendiente        : {zona.pendiente:.1f}°")
    print(f"  orientación      : {zona.orientacion:.0f}° ({_rumbo(zona.orientacion)})")
    print(f"  horizonte medio  : {np.mean(zona.horizonte):.1f}°  "
          f"(máx {max(zona.horizonte):.1f}°)")
    print(f"  cielo visible    : {zona.vista_cielo*100:.0f} %")

    # ¿Las marcas de tiempo son UTC o locales? Se decide con los datos:
    # probamos los dos y nos quedamos con el que ajuste mejor en días claros.
    claros = _dias_claros(datos, n=12)
    print(f"\nDías despejados detectados para validar: {len(claros)}")
    for desfase in (0, -1, -2):
        err = _error_en_dias(zona, datos, claros, desfase)
        print(f"  marcas de tiempo = UTC{desfase:+d} h -> error medio "
              f"{err['sesgo']:+.0f} W/m², RMSE {err['rmse']:.0f} W/m², r={err['r']:.3f}")

    mejor = min((0, -1, -2), key=lambda d: _error_en_dias(zona, datos, claros, d)["rmse"])
    err = _error_en_dias(zona, datos, claros, mejor)
    print(f"\nMejor ajuste: UTC{mejor:+d} h  (RMSE {err['rmse']:.0f} W/m², r={err['r']:.3f}, "
          f"n={err['n']} medidas)")

    # Lo que de verdad prueba el modelo de sombras: a qué hora entra el sol
    global TRANSPARENCIA
    t_cal, rmse_cal = calibrar(zona, datos, claros)
    print(f"\nCalibración de la transparencia atmosférica contra la medida real:")
    print(f"  valor de manual 0.70 -> RMSE {err['rmse']:.0f} W/m²")
    print(f"  calibrado      {t_cal:.2f} -> RMSE {rmse_cal:.0f} W/m²")
    TRANSPARENCIA = t_cal
    err2 = _error_en_dias(zona, datos, claros, mejor)
    print(f"  con el calibrado: sesgo {err2['sesgo']:+.0f} W/m², r={err2['r']:.3f}")

    print("\nPrimera luz del día (lo que valida el horizonte del relieve):")
    for dia in claros[:5]:
        obs_h = _primera_luz_observada(datos, dia, mejor)
        mod_h = _primera_luz_modelada(zona, dia, mejor)
        if obs_h and mod_h:
            dif = (obs_h - mod_h) * 60
            sol = _entrada_sol_directo(zona, dia)
            print(f"  {dia}: medida {_hhmm(obs_h)}  modelo {_hhmm(mod_h)}  "
                  f"diferencia {dif:+.0f} min   (sol directo sobre el relieve: "
                  f"{_hhmm(sol) if sol else '--'})")


def _rumbo(grados):
    nombres = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"]
    return nombres[int((grados + 22.5) // 45) % 8]


def _hhmm(h):
    return f"{int(h):02d}:{int(round((h % 1) * 60)):02d}"


def _dias_claros(datos, n=10):
    """Días con mucha radiación y curva suave: los que sirven para validar un
    modelo de cielo despejado."""
    por_dia = {}
    for t, v in datos.items():
        if "irradiancia_wm2" in v:
            por_dia.setdefault(t[:10], []).append(v["irradiancia_wm2"])
    puntuados = []
    for dia, vals in por_dia.items():
        if len(vals) < 40:
            continue
        puntuados.append((sum(vals), dia))
    puntuados.sort(reverse=True)
    return [d for _, d in puntuados[:n]]


def _error_en_dias(zona, datos, dias, desfase_h):
    obs, mod = [], []
    for t, v in datos.items():
        if t[:10] not in dias or "irradiancia_wm2" not in v:
            continue
        cuando = datetime.fromisoformat(t).replace(tzinfo=timezone.utc) + timedelta(hours=desfase_h)
        s = zona.instante(cuando)
        if s["altura_sol"] <= 3:   # cerca del horizonte el modelo no manda
            continue
        obs.append(v["irradiancia_wm2"])
        mod.append(s["radiacion_wm2"])
    if len(obs) < 10:
        return {"sesgo": float("nan"), "rmse": float("inf"), "r": 0.0, "n": len(obs)}
    o, m = np.array(obs), np.array(mod)
    return {"sesgo": float(np.mean(m - o)), "rmse": float(np.sqrt(np.mean((m - o) ** 2))),
            "r": float(np.corrcoef(o, m)[0, 1]), "n": len(o)}


def _primera_luz_observada(datos, dia, desfase_h, umbral=60):
    horas = sorted(t for t in datos if t.startswith(dia) and "irradiancia_wm2" in datos[t])
    for t in horas:
        if datos[t]["irradiancia_wm2"] >= umbral:
            hh, mm = int(t[11:13]), int(t[14:16])
            return hh + mm / 60 + desfase_h
    return None


def _primera_luz_modelada(zona, dia, desfase_h, umbral=60):
    """Mismo criterio que en la observación: primera vez que la radiación
    modelada supera el umbral. Comparar 'sol directo' contra 'el sensor pasa
    de 60 W/m2' seria comparar cosas distintas: antes de que entre el sol
    directo ya hay difusa."""
    f = datetime.fromisoformat(dia + "T00:00:00").replace(tzinfo=timezone.utc)
    for paso in range(0, 24 * 6):
        t = f + timedelta(minutes=10 * paso)
        if zona.instante(t)["radiacion_wm2"] >= umbral:
            return t.hour + t.minute / 60
    return None


def _entrada_sol_directo(zona, dia):
    f = datetime.fromisoformat(dia + "T00:00:00").replace(tzinfo=timezone.utc)
    for paso in range(0, 24 * 6):
        t = f + timedelta(minutes=10 * paso)
        if zona.instante(t)["iluminado"]:
            return t.hour + t.minute / 60
    return None


def calibrar(zona, datos, dias):
    """Busca la transparencia que mejor reproduce la irradiancia medida."""
    global TRANSPARENCIA
    original = TRANSPARENCIA
    mejor, mejor_rmse = original, float("inf")
    for t in [0.60 + 0.01 * i for i in range(26)]:
        TRANSPARENCIA = t
        e = _error_en_dias(zona, datos, dias, 0)
        if e["rmse"] < mejor_rmse:
            mejor, mejor_rmse = t, e["rmse"]
    TRANSPARENCIA = original
    return mejor, mejor_rmse


def exportar():
    """Precalcula sol y sombra por zona para que la app no tenga que pensar."""
    from construccion.escenario import actual
    esc = actual()                       # COTA_ESCENARIO; sin ella, Baqueira
    terreno = Terreno(esc.mosaico)
    lugares = json.loads((esc.internos / "lugares.geojson").read_text())
    hoy = datetime.now(timezone.utc).date()
    salida = {"generado_en": ahora_utc_iso(),
              "fuente_relieve": "IGN MDT05 (5 m)",
              "nota": ("Sol y sombra calculados sobre el relieve real: horizonte por "
                       "lanzamiento de rayos en 72 direcciones sobre el MDT. Cielo "
                       "despejado: no descuenta nubosidad."),
              "zonas": []}
    for f in lugares["features"]:
        lon, lat = f["geometry"]["coordinates"]
        z = ZonaSolar(terreno, f["properties"]["nombre"], lat, lon)
        dias = {}
        for d in range(0, 3):
            fecha = hoy + timedelta(days=d)
            dias[str(fecha)] = z.resumen_dia(fecha)
        salida["zonas"].append({
            "nombre": z.nombre, "lat": lat, "lon": lon,
            "altitud_m": round(z.altitud), "pendiente_grados": round(z.pendiente, 1),
            "orientacion_grados": round(z.orientacion), "orientacion": _rumbo(z.orientacion),
            "cielo_visible_pct": round(z.vista_cielo * 100),
            "horizonte_grados": [round(a, 1) for a in z.horizonte],
            "dias": dias,
        })
        print(f"  {z.nombre:26s} {round(z.altitud):4d} m  "
              f"{z.pendiente:4.1f}° hacia {_rumbo(z.orientacion):2s}  "
              f"sol hoy: {dias[str(hoy)]['horas_sol']:.1f} h")
    destino = esc.internos / "solar_zonas.json"
    escribe_json(destino, salida, separators=(",", ":"))
    print(f"\nGuardado {destino} ({destino.stat().st_size/1024:.0f} KB)")


if __name__ == "__main__":
    if "--exportar" in sys.argv:
        exportar()
    else:
        validar()
