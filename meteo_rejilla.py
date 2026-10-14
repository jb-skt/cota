#!/usr/bin/env python3
"""Descarga una rejilla de prevision real sobre el area de Baqueira Beret.

Fuente: Open-Meteo (https://open-meteo.com), modelo `meteofrance_seamless`
(AROME HD ~1,5 km + ARPEGE) para las variables de montana, y `best_match`
solo para visibilidad, porque Meteo-France no la publica (comprobado: devuelve
null). Sin clave de API. Licencia CC BY 4.0, atribucion "Open-Meteo.com".

Una sola peticion por modelo con todos los puntos de la rejilla: el servicio
limita por numero de peticiones, no por numero de coordenadas.

Salida: web/datos/meteo_rejilla.json con la rejilla, las series horarias y la
trazabilidad (modelo, hora de emision, unidades, altitud usada en cada punto).

Uso: .venv/bin/python meteo_rejilla.py
"""
import json
import ssl
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import certifi

RAIZ = Path(__file__).parent
DESTINO = RAIZ / "web" / "datos" / "meteo_rejilla.json"
CTX = ssl.create_default_context(cafile=certifi.where())

# Rejilla sobre el area del MDT (lat 42.62-42.78 / lon 0.90-1.06).
# 5x5 = 25 puntos ~ 4 km de separacion: suficiente para una capa de contexto
# y honesto con la resolucion real del modelo (AROME ~1,5 km).
LATS = [42.635, 42.670, 42.705, 42.740, 42.775]
LONS = [0.925, 0.960, 0.995, 1.030, 1.055]
HORAS = 48

VARIABLES = ["temperature_2m", "wind_speed_10m", "wind_gusts_10m",
             "wind_direction_10m", "snowfall", "precipitation", "cloud_cover"]


def pide(variables, modelo):
    puntos = [(la, lo) for la in LATS for lo in LONS]
    params = {
        "latitude": ",".join(f"{la}" for la, _ in puntos),
        "longitude": ",".join(f"{lo}" for _, lo in puntos),
        "hourly": ",".join(variables),
        "forecast_hours": str(HORAS),
        # UTC explícito. Antes se pedía Europe/Madrid y las horas salían
        # locales SIN sufijo; nieve.py las etiquetaba como UTC y la posición
        # del sol quedaba 1 h desplazada en invierno y 2 h en verano.
        "timezone": "UTC",
        "wind_speed_unit": "kmh",
    }
    if modelo:
        params["models"] = modelo
    url = "https://api.open-meteo.com/v1/forecast?" + urllib.parse.urlencode(params, safe=",")
    with urllib.request.urlopen(url, timeout=90, context=CTX) as r:
        datos = json.loads(r.read())
    return datos if isinstance(datos, list) else [datos]


def main():
    print(f"Rejilla {len(LATS)}x{len(LONS)} = {len(LATS)*len(LONS)} puntos, {HORAS} h")
    principal = pide(VARIABLES, "meteofrance_seamless")
    print(f"  meteofrance_seamless: {len(principal)} puntos")
    visib = pide(["visibility"], None)  # best_match: Meteo-France no da visibilidad
    print(f"  best_match (visibilidad): {len(visib)} puntos")

    puntos = []
    for i, (p, v) in enumerate(zip(principal, visib)):
        h = p["hourly"]
        punto = {
            "lat": p["latitude"], "lon": p["longitude"],
            "elevacion_modelo_m": p.get("elevation"),
            "series": {k: h[k] for k in VARIABLES},
        }
        vis = v["hourly"].get("visibility")
        if vis and any(x is not None for x in vis):
            punto["series"]["visibility"] = vis
        puntos.append(punto)

    hay_visibilidad = any("visibility" in p["series"] for p in puntos)
    # Open-Meteo devuelve las horas sin sufijo aunque se le pida UTC. Se marcan
    # explícitamente: una hora sin zona es justo lo que provocó el desfase
    # solar del modelo de nieve.
    horas = [h if h.endswith("Z") else h + "Z"
             for h in principal[0]["hourly"]["time"]]

    salida = {
        "generado_en": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        "zona_horaria_datos": "UTC",
        "zona_horaria_visualizacion": "Europe/Madrid",
        "horas": horas,
        "modelo": "meteofrance_seamless (AROME HD + ARPEGE) via Open-Meteo",
        "modelo_visibilidad": "best_match via Open-Meteo" if hay_visibilidad else None,
        "atribucion": "Open-Meteo.com (CC BY 4.0) · Météo-France",
        "unidades": {"temperature_2m": "°C", "wind_speed_10m": "km/h",
                     "wind_gusts_10m": "km/h", "wind_direction_10m": "°",
                     "snowfall": "cm", "precipitation": "mm",
                     "cloud_cover": "%", "visibility": "m"},
        "nota": ("Valores por punto de rejilla, descendidos por Open-Meteo a la "
                 "altitud de su propio modelo digital en cada punto. La "
                 "interpolacion entre puntos que dibuja el mapa es una "
                 "representacion visual, no una salida del modelo."),
        "rejilla": {"lats": LATS, "lons": LONS},
        "puntos": puntos,
    }
    DESTINO.parent.mkdir(parents=True, exist_ok=True)
    DESTINO.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")),
                       encoding="utf-8")
    print(f"Visibilidad disponible: {'si' if hay_visibilidad else 'NO'}")
    print(f"Guardado {DESTINO} ({DESTINO.stat().st_size/1024:.0f} KB), "
          f"desde {salida['horas'][0]} hasta {salida['horas'][-1]}")


if __name__ == "__main__":
    main()
