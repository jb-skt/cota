#!/usr/bin/env python3
"""
Prototipo de previsión por zonas para Baqueira Beret.

Pide a Open-Meteo la previsión de Météo-France (AROME/ARPEGE, "meteofrance_seamless")
para un punto de cada sector y la baja a varias cotas con un ajuste por altitud.

Solo usa la librería estándar de Python (3.8+). Uso:

    python3 baqueira_prevision.py                  # descarga y muestra 24 h
    python3 baqueira_prevision.py --horas 48 --csv prevision.csv
    python3 baqueira_prevision.py --guardar-crudo crudo.json   # guarda la respuesta
    python3 baqueira_prevision.py --entrada crudo.json         # trabaja sin conexión

IMPORTANTE: las coordenadas de los sectores son aproximadas y provisionales.
Se afinarán con el trazado de OpenSkiMap y el MDT del ICGC.
"""

import argparse
import csv
import json
import math
import sys
import urllib.parse
import urllib.request
import io
from escritura import escribe_json, escribe_texto

# --------------------------------------------------------------------------
# Configuración de zonas
# --------------------------------------------------------------------------
# Coordenadas = centroide de las estaciones (base y cima) de los remontes de cada
# sector en OpenStreetMap (relación "Estació d'Esquí Baqueira-Beret", id 2924735),
# asignados por proximidad a los 3 puntos provisionales originales. Cotas sin
# cambios respecto a la propuesta inicial; concuerdan razonablemente con el rango
# real de altitud de los remontes de cada sector (ver CLAUDE.md, "Afinado de zonas").
# Sigue siendo una aproximación: falta afinar con la geometría de las pistas y el
# MDT del ICGC.
SECTORES = {
    "Baqueira": {"lat": 42.6977, "lon": 0.9492, "cotas": [1500, 1800, 2500]},
    "Beret":    {"lat": 42.7230, "lon": 0.9712, "cotas": [1850, 2100, 2600]},
    "Bonaigua": {"lat": 42.6738, "lon": 0.9806, "cotas": [2000, 2200, 2450]},
}

# Gradiente térmico vertical (°C por cada 100 m). 0,65 es el valor estándar;
# en inversiones térmicas (frecuentes en valles en invierno) será incorrecto.
GRADIENTE_C_100M = 0.65

# Umbrales de fase de la precipitación según temperatura de bulbo húmedo (°C)
TW_NIEVE = 0.5
TW_LLUVIA = 1.5
# Relación nieve/agua (cm de nieve por mm de agua). 1 mm ≈ 1 cm es un valor típico
# para nieve "media"; con frío intenso la nieve es más ligera y rinde más.
RATIO_NIEVE_CM_POR_MM = 1.0

VARIABLES = [
    "temperature_2m",
    "relative_humidity_2m",
    "wind_speed_10m",
    "wind_gusts_10m",
    "wind_direction_10m",
    "precipitation",
    "cloud_cover",
]

URL_API = "https://api.open-meteo.com/v1/forecast"


# --------------------------------------------------------------------------
# Descarga
# --------------------------------------------------------------------------
def construir_url(horas):
    nombres = list(SECTORES)
    params = {
        "latitude": ",".join(str(SECTORES[n]["lat"]) for n in nombres),
        "longitude": ",".join(str(SECTORES[n]["lon"]) for n in nombres),
        # elevation=nan: desactiva el ajuste por altitud de Open-Meteo y devuelve
        # la altitud real de la celda del modelo, para hacer el ajuste nosotros.
        "elevation": ",".join("nan" for _ in nombres),
        "hourly": ",".join(VARIABLES),
        "models": "meteofrance_seamless",
        "forecast_hours": str(horas),
        "timezone": "Europe/Madrid",
        "wind_speed_unit": "kmh",
    }
    return URL_API + "?" + urllib.parse.urlencode(params, safe=",")


def descargar(horas):
    url = construir_url(horas)
    with urllib.request.urlopen(url, timeout=30) as r:
        datos = json.loads(r.read().decode("utf-8"))
    # Con varias coordenadas, Open-Meteo devuelve una lista (una entrada por punto)
    if isinstance(datos, dict):
        if datos.get("error"):
            raise RuntimeError(datos.get("reason", "Error de la API"))
        datos = [datos]
    return datos


# --------------------------------------------------------------------------
# Física sencilla
# --------------------------------------------------------------------------
def bulbo_humedo(t, hr):
    """Temperatura de bulbo húmedo (Stull 2011). t en °C, hr en %."""
    if t is None or hr is None:
        return None
    hr = max(5.0, min(99.0, hr))
    return (
        t * math.atan(0.151977 * math.sqrt(hr + 8.313659))
        + math.atan(t + hr)
        - math.atan(hr - 1.676331)
        + 0.00391838 * hr ** 1.5 * math.atan(0.023101 * hr)
        - 4.686035
    )


def fase(tw, precip):
    if precip is None or precip < 0.1 or tw is None:
        return "-"
    if tw <= TW_NIEVE:
        return "nieve"
    if tw >= TW_LLUVIA:
        return "lluvia"
    return "aguanieve"


def ajustar_a_cota(t_celda, z_celda, z_cota):
    if t_celda is None:
        return None
    return t_celda + GRADIENTE_C_100M * (z_celda - z_cota) / 100.0


# --------------------------------------------------------------------------
# Proceso
# --------------------------------------------------------------------------
def procesar(datos, horas):
    filas = []
    for nombre, punto in zip(SECTORES, datos):
        cfg = SECTORES[nombre]
        z_celda = punto.get("elevation")
        h = punto["hourly"]
        n = min(horas, len(h["time"]))
        for cota in cfg["cotas"]:
            for i in range(n):
                t = ajustar_a_cota(h["temperature_2m"][i], z_celda, cota)
                hr = h["relative_humidity_2m"][i]
                tw = bulbo_humedo(t, hr)
                p = h["precipitation"][i]
                f = fase(tw, p)
                nieve_cm = round(p * RATIO_NIEVE_CM_POR_MM, 1) if f == "nieve" else (
                    round(p * RATIO_NIEVE_CM_POR_MM * 0.5, 1) if f == "aguanieve" else 0.0
                )
                filas.append({
                    "sector": nombre,
                    "cota_m": cota,
                    "hora": h["time"][i],
                    "temp_c": round(t, 1) if t is not None else None,
                    "bulbo_humedo_c": round(tw, 1) if tw is not None else None,
                    "humedad_pct": hr,
                    "viento_kmh": h["wind_speed_10m"][i],
                    "rachas_kmh": h["wind_gusts_10m"][i],
                    "dir_viento": h["wind_direction_10m"][i],
                    "precip_mm": p,
                    "fase": f,
                    "nieve_cm_est": nieve_cm,
                    "nubosidad_pct": h["cloud_cover"][i],
                    # Trazabilidad: qué es dato del modelo y qué es estimación nuestra
                    "altitud_celda_modelo_m": z_celda,
                    "origen_temp": "estimado (modelo + gradiente)",
                    "origen_viento": "modelo sin ajustar a cota",
                })
    return filas


DIRS = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"]


def rumbo(grados):
    if grados is None:
        return "?"
    return DIRS[int((grados + 22.5) // 45) % 8]


def resumen(filas, datos):
    print("\nPrevisión Baqueira Beret — Météo-France vía Open-Meteo")
    print("Coordenadas de sectores aproximadas. Temperatura ajustada a cota; viento sin ajustar.\n")
    for nombre, punto in zip(SECTORES, datos):
        print(f"== {nombre}  (celda del modelo a {punto.get('elevation'):.0f} m) ==")
        print(f"   {'cota':>5}  {'T mín':>6} {'T máx':>6}  {'viento máx':>10}  {'racha máx':>9}  {'precip':>7}  {'nieve est.':>10}")
        for cota in SECTORES[nombre]["cotas"]:
            fs = [f for f in filas if f["sector"] == nombre and f["cota_m"] == cota]
            ts = [f["temp_c"] for f in fs if f["temp_c"] is not None]
            vs = [f for f in fs if f["viento_kmh"] is not None]
            vmax = max(vs, key=lambda f: f["viento_kmh"]) if vs else None
            rmax = max((f["rachas_kmh"] or 0) for f in fs) if fs else 0
            pr = sum((f["precip_mm"] or 0) for f in fs)
            nv = sum(f["nieve_cm_est"] for f in fs)
            vtxt = f"{vmax['viento_kmh']:.0f} {rumbo(vmax['dir_viento'])}" if vmax else "-"
            print(f"   {cota:>5}  {min(ts):>6.1f} {max(ts):>6.1f}  {vtxt:>10}  {rmax:>9.0f}  {pr:>5.1f}mm  {nv:>8.1f}cm")
        print()
    print(f"Horas: {filas[0]['hora']} → {filas[-1]['hora']}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--horas", type=int, default=24, help="horizonte en horas (máx. ~102)")
    ap.add_argument("--csv", help="guardar todas las filas en este CSV")
    ap.add_argument("--entrada", help="leer una respuesta guardada en vez de descargar")
    ap.add_argument("--guardar-crudo", help="guardar la respuesta de la API en este JSON")
    a = ap.parse_args()

    if a.entrada:
        with open(a.entrada, encoding="utf-8") as f:
            datos = json.load(f)
        if isinstance(datos, dict):
            datos = [datos]
    else:
        try:
            datos = descargar(a.horas)
        except Exception as e:
            sys.exit(f"No se pudo descargar la previsión: {e}")
        if a.guardar_crudo:
            escribe_json(a.guardar_crudo, datos, marca=False)

    if len(datos) != len(SECTORES):
        sys.exit(f"Se esperaban {len(SECTORES)} puntos y llegaron {len(datos)}")

    filas = procesar(datos, a.horas)
    resumen(filas, datos)

    if a.csv:
        # Se compone en memoria y se escribe de una vez: un CSV a medias es
        # peor que ninguno, porque se abre sin error y le faltan filas.
        tampon = io.StringIO(newline="")
        w = csv.DictWriter(tampon, fieldnames=list(filas[0]))
        w.writeheader()
        w.writerows(filas)
        escribe_texto(a.csv, tampon.getvalue())
        print(f"CSV guardado en {a.csv} ({len(filas)} filas)")


if __name__ == "__main__":
    main()
