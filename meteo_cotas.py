#!/usr/bin/env python3
"""Previsión horaria en las 12 cotas de referencia de la estación.

Cuatro sectores (Beret, Baciver, Baqueira, Bonaigua) × tres cotas (alta, media,
baja). Cada cota es una estación de remonte real, con sus coordenadas y con la
altitud medida sobre el MDT05; salen de `panorama.py`, que es la única fuente
de verdad geográfica del proyecto.

MEZCLA DE MODELOS
-----------------
No se elige un modelo "por si acaso". Para temperatura, humedad, viento,
rachas, precipitación y radiación se aplican los pesos óptimos calculados en
`modelos.py` por mínimos cuadrados contra 15.109 horas de observación de la
XEMA. Para esas variables la mezcla bate al mejor modelo individual (p. ej.
temperatura: RMSE 1,54 °C frente a 1,86 del mejor suelto).

Las capas de nubosidad, el nivel de congelación y el punto de rocío salen de
meteofrance_seamless (AROME HD, 1,5 km), que es el de mayor resolución sobre el
Pirineo. La visibilidad sale de best_match: Météo-France la devuelve nula.
Cada variable lleva escrito de dónde viene.

Uso: .venv/bin/python meteo_cotas.py
"""
import json
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import certifi

RAIZ = Path(__file__).parent
DIR_DATOS = RAIZ / "web" / "datos"
CTX = ssl.create_default_context(cafile=certifi.where())
API = "https://api.open-meteo.com/v1/forecast"
DIAS = 3

# Variables con pesos medidos (modelos.py) -> mezcla ponderada
VAR_MEZCLA = ["temperature_2m", "relative_humidity_2m", "wind_speed_10m",
              "wind_gusts_10m", "precipitation", "shortwave_radiation"]
# Variables de una sola fuente, con la fuente declarada
VAR_AROME = ["cloud_cover", "cloud_cover_low", "cloud_cover_mid",
             "cloud_cover_high", "dew_point_2m",
             "snowfall", "wind_direction_10m", "weather_code"]
VAR_BEST = ["visibility", "is_day", "freezing_level_height"]

MODELOS = ["meteofrance_seamless", "icon_seamless", "knmi_seamless",
           "gem_seamless", "gfs_seamless", "ukmo_seamless"]


def pide(params, intentos=4):
    url = API + "?" + urllib.parse.urlencode(params, safe=",")
    for i in range(intentos):
        try:
            pet = urllib.request.Request(url, headers={"User-Agent": "cotan/0.2"})
            with urllib.request.urlopen(pet, timeout=120, context=CTX) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code in (429, 503) and i < intentos - 1:
                espera = 8 * (i + 1)
                print(f"  {e.code}, reintento en {espera}s")
                time.sleep(espera)
                continue
            raise
        except Exception:
            if i < intentos - 1:
                time.sleep(6)
                continue
            raise


def main():
    pano = json.loads((DIR_DATOS / "panorama.json").read_text())
    pesos_doc = json.loads((DIR_DATOS / "pesos_modelos.json").read_text())

    puntos = []
    for s in pano["sectores"]:
        for cota in ("alta", "media", "baja"):
            c = s["cotas"][cota]
            puntos.append({"sector": s["id"], "sector_nombre": s["nombre"],
                           "cota": cota, "m": c["m"], "ref": c["ref"],
                           "lon": c["ll"][0], "lat": c["ll"][1]})
    print(f"{len(puntos)} puntos de referencia")

    lats = ",".join(f"{p['lat']:.5f}" for p in puntos)
    lons = ",".join(f"{p['lon']:.5f}" for p in puntos)
    eles = ",".join(str(p["m"]) for p in puntos)
    base = {"latitude": lats, "longitude": lons, "elevation": eles,
            "timezone": "Europe/Madrid", "forecast_days": DIAS}

    print("1/3 modelos ponderados…")
    ra = pide({**base, "hourly": ",".join(VAR_MEZCLA),
               "models": ",".join(MODELOS)})
    print("2/3 AROME HD (nubosidad por niveles, congelación)…")
    rb = pide({**base, "hourly": ",".join(VAR_AROME),
               "models": "meteofrance_seamless"})
    print("3/3 best_match (visibilidad)…")
    rc = pide({**base, "hourly": ",".join(VAR_BEST), "models": "best_match"})

    if isinstance(ra, dict):
        ra, rb, rc = [ra], [rb], [rc]

    horas = ra[0]["hourly"]["time"]
    n = len(horas)

    def mezcla(h, var):
        """Media ponderada entre modelos con los pesos medidos, renormalizados
        sobre los modelos que realmente han devuelto datos en cada hora."""
        pesos = pesos_doc["variables"].get(var, {}).get("pesos")
        if not pesos:
            serie = h.get(f"{var}_{MODELOS[0]}") or h.get(var)
            return [None if v is None else round(v, 2) for v in serie], \
                   {"metodo": "modelo único", "modelo": MODELOS[0]}
        usados = {m: pesos.get(m, 0.0) for m in MODELOS if pesos.get(m, 0.0) > 0}
        series = {m: h.get(f"{var}_{m}") for m in usados}
        series = {m: s for m, s in series.items() if s}
        if not series:
            return [None] * n, {"metodo": "sin datos"}
        salida = []
        for i in range(n):
            acum, peso = 0.0, 0.0
            for m, s in series.items():
                v = s[i] if i < len(s) else None
                if v is not None:
                    acum += v * usados[m]
                    peso += usados[m]
            salida.append(round(acum / peso, 2) if peso > 0 else None)
        rep = {m: round(usados[m] / sum(usados[m] for m in series), 3)
               for m in series}
        return salida, {"metodo": "mezcla ponderada por mínimos cuadrados",
                        "pesos": rep,
                        "rmse_mezcla": round(
                            pesos_doc["variables"][var].get("rmse_mezcla", 0), 3)}

    sectores = {}
    for i, p in enumerate(puntos):
        ha, hb, hc = ra[i]["hourly"], rb[i]["hourly"], rc[i]["hourly"]
        series, fuentes = {}, {}
        for var in VAR_MEZCLA:
            series[var], fuentes[var] = mezcla(ha, var)
        for var in VAR_AROME:
            s = hb.get(f"{var}_meteofrance_seamless") or hb.get(var)
            series[var] = s
            fuentes[var] = {"metodo": "modelo único",
                            "modelo": "meteofrance_seamless (AROME HD 1,5 km)"}
        for var in VAR_BEST:
            s = hc.get(f"{var}_best_match") or hc.get(var)
            series[var] = s
            fuentes[var] = {"metodo": "modelo único", "modelo": "best_match"}

        sec = sectores.setdefault(p["sector"], {"nombre": p["sector_nombre"],
                                                "cotas": {}})
        sec["cotas"][p["cota"]] = {
            "m": p["m"], "ref": p["ref"], "lat": p["lat"], "lon": p["lon"],
            "elevacion_modelo_m": ra[i].get("elevation"),
            "series": series, "fuentes": fuentes,
        }
        disp = sum(1 for v in series.values() if v and any(x is not None for x in v))
        print(f"  {p['sector_nombre']:9s} {p['cota']:6s} {p['m']:5d} m  "
              f"{disp}/{len(series)} variables")

    salida = {
        "generado_en": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        "zona_horaria": "Europe/Madrid",
        "origen": "prevision",
        "horas": horas,
        "atribucion": "Open-Meteo.com (CC BY 4.0) · Météo-France AROME HD, DWD ICON, KNMI, ECCC GEM, NOAA GFS, UK Met Office",
        "metodo": ("Temperatura, humedad, viento, rachas, precipitación y radiación: "
                   "mezcla ponderada de modelos con pesos obtenidos por mínimos "
                   "cuadrados contra 15.109 h de observación de la XEMA (modelos.py). "
                   "Nubosidad por niveles y punto de rocío: AROME HD 1,5 km. "
                   "Visibilidad y nivel de congelación: best_match (AROME los devuelve nulos)."),
        "aviso": ("Previsión de modelo, no observación. La altitud de cada punto es la "
                  "real del MDT05; Open-Meteo desciende el valor a esa altitud."),
        "sectores": sectores,
    }
    destino = DIR_DATOS / "cotas.json"
    destino.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")),
                       encoding="utf-8")
    print(f"\n{len(horas)} horas · {destino} ({destino.stat().st_size/1024:.0f} KB)")


if __name__ == "__main__":
    main()
