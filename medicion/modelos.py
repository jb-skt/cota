#!/usr/bin/env python3
"""Puntúa los modelos meteorológicos contra la observación real y calcula
los pesos de la mezcla (ensemble) para cada variable.

La idea: en vez de elegir un modelo "porque sí", se le pregunta a los datos.
Para cada estación XEMA se descarga lo que CADA modelo predijo en ese mismo
periodo (archivo de previsiones de Open-Meteo, no el análisis a posteriori) y
se compara con lo que el sensor midió de verdad. De ahí salen sesgo, error
absoluto, RMSE y correlación por modelo y variable, y de ahí los pesos.

Fuentes:
- Observación: Meteocat XEMA vía datos abiertos (ver obs_xema.py).
- Previsiones archivadas: Open-Meteo Historical Forecast API (sin clave),
  https://historical-forecast-api.open-meteo.com — CC BY 4.0.

Uso:
  .venv/bin/python -m medicion.modelos                      # ventana por defecto
  .venv/bin/python -m medicion.modelos 2026-01-01 2026-03-31
"""
import json
import math
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import certifi
import numpy as np
from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
CACHE = RAIZ / "cache" / "modelos"
CTX = ssl.create_default_context(cafile=certifi.where())
API = "https://historical-forecast-api.open-meteo.com/v1/forecast"

MODELOS = ["meteofrance_seamless", "icon_seamless", "gfs_seamless", "ecmwf_ifs025",
           "ukmo_seamless", "gem_seamless", "jma_seamless", "knmi_seamless",
           "metno_seamless"]

# variable del modelo -> (variable observada, nombre legible)
PAREJAS = {
    "temperature_2m": ("temp_c", "temperatura"),
    "relative_humidity_2m": ("humedad_pct", "humedad"),
    "wind_speed_10m": ("viento10_norm_ms", "viento"),
    "wind_gusts_10m": ("racha10_norm_ms", "rachas"),
    "precipitation": ("precip_mm_h", "precipitación"),
    "shortwave_radiation": ("irradiancia_wm2", "radiación"),
}

# Rugosidad para pasar el viento de la altura del mástil a 10 m (perfil
# logarítmico). 0,03 m es terreno abierto de montaña; con nieve es menor, así
# que esto es conservador. Queda explícito a propósito: es una hipótesis.
Z0 = 0.03


def normaliza_viento(valor, altura_mastil):
    if valor is None:
        return None
    if altura_mastil == 10:
        return valor
    return valor * math.log(10 / Z0) / math.log(altura_mastil / Z0)


def altura_mastil(obs_hora):
    """Qué altura de mástil tiene datos en esta estación."""
    for h, clave in ((10, "viento10_ms"), (6, "viento6_ms"), (2, "viento2_ms")):
        if clave in obs_hora:
            return h, clave, clave.replace("viento", "racha")
    return None, None, None


def descarga_modelos(lat, lon, alt, desde, hasta, etiqueta):
    destino = CACHE / f"{etiqueta}_{desde}_{hasta}.json"
    if destino.exists():
        return json.loads(destino.read_text())
    params = {
        "latitude": lat, "longitude": lon, "elevation": alt,
        "start_date": desde, "end_date": hasta,
        "hourly": ",".join(PAREJAS),
        "models": ",".join(MODELOS),
        "timezone": "UTC", "wind_speed_unit": "ms",
    }
    url = API + "?" + urllib.parse.urlencode(params, safe=",")
    espera = 5.0
    for intento in range(6):
        try:
            with urllib.request.urlopen(url, timeout=240, context=CTX) as r:
                datos = json.loads(r.read())
            break
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, OSError) as e:
            if intento == 5:
                raise
            print(f"    reintento ({e}) en {espera:.0f}s")
            time.sleep(espera)
            espera *= 1.8
    CACHE.mkdir(exist_ok=True)
    escribe_json(destino, datos, marca=False)
    time.sleep(1.5)
    return datos


def observacion_horaria(obs):
    """Pasa la observación semihoraria a horaria, con las unidades del modelo.
    Precipitación: suma de la hora. Resto: valor en punto de hora."""
    horas = {}
    for t, v in obs.items():
        if not t.endswith(":00"):
            continue
        horas[t] = dict(v)
    # precipitación acumulada de la hora = :30 anterior + :00
    for t in list(horas):
        media = t[:14] + "30"
        anterior_media = obs.get(_hora_menos(t))
        suma = horas[t].get("precip_mm")
        if suma is not None and anterior_media and "precip_mm" in anterior_media:
            suma = suma + anterior_media["precip_mm"]
        horas[t]["precip_mm_h"] = suma
    return horas


def _hora_menos(t):
    """La marca :30 de la media hora anterior."""
    from datetime import datetime, timedelta
    d = datetime.fromisoformat(t) - timedelta(minutes=30)
    return d.strftime("%Y-%m-%dT%H:%M")


def evalua(estacion, obs_bruta, datos_modelo):
    obs = observacion_horaria(obs_bruta)
    h = datos_modelo["hourly"]
    tiempos = h["time"]

    # viento observado normalizado a 10 m
    alt_m, clave_v, clave_r = altura_mastil(next(iter(obs.values()), {}))
    for t, v in obs.items():
        if alt_m:
            if clave_v in v:
                v["viento10_norm_ms"] = normaliza_viento(v[clave_v], alt_m)
            if clave_r in v:
                v["racha10_norm_ms"] = normaliza_viento(v[clave_r], alt_m)

    resultados, pares_todos = {}, {}
    for var_modelo, (var_obs, _) in PAREJAS.items():
        for modelo in MODELOS:
            serie = h.get(f"{var_modelo}_{modelo}")
            if not serie:
                continue
            pares, pares_con_hora = [], []
            for i, t in enumerate(tiempos):
                o = obs.get(t[:16], {}).get(var_obs)
                m = serie[i]
                if o is None or m is None:
                    continue
                pares.append((o, m))
                pares_con_hora.append((t[:16], (o, m)))
            if len(pares) < 100:
                continue
            pares_todos.setdefault(var_modelo, {})[modelo] = {
                f"{estacion}|{t}": par for (t, par) in pares_con_hora}
            o = np.array([p[0] for p in pares]); m = np.array([p[1] for p in pares])
            resultados.setdefault(var_modelo, {})[modelo] = {
                "n": len(pares),
                "sesgo": float(np.mean(m - o)),
                "mae": float(np.mean(np.abs(m - o))),
                "rmse": float(np.sqrt(np.mean((m - o) ** 2))),
                "r": float(np.corrcoef(o, m)[0, 1]) if np.std(o) > 0 and np.std(m) > 0 else 0.0,
            }
    return resultados, pares_todos, alt_m


def pesos_desde_error(puntuaciones):
    """Peso proporcional a 1/RMSE²: los modelos que fallan menos pesan más.
    Es la ponderación clásica por varianza inversa."""
    inv = {mod: 1.0 / max(p["rmse"], 1e-6) ** 2 for mod, p in puntuaciones.items()}
    total = sum(inv.values())
    return {mod: v / total for mod, v in sorted(inv.items(), key=lambda x: -x[1])}


def corrige_sesgo(pares_por_modelo):
    """Quita a cada modelo su sesgo medio EN CADA ESTACIÓN (corrección tipo
    MOS). El sesgo es la parte del error que es sistemática y, por tanto,
    corregible; lo que queda es el error real del modelo."""
    corregidos = {}
    for modelo, pares in pares_por_modelo.items():
        por_estacion = {}
        for clave, (o, m) in pares.items():
            por_estacion.setdefault(clave.split("|")[0], []).append(m - o)
        sesgos = {e: float(np.mean(d)) for e, d in por_estacion.items()}
        corregidos[modelo] = {
            clave: (o, m - sesgos[clave.split("|")[0]])
            for clave, (o, m) in pares.items()
        }
    return corregidos


def rmse_de(pares):
    o = np.array([v[0] for v in pares.values()])
    m = np.array([v[1] for v in pares.values()])
    return float(np.sqrt(np.mean((m - o) ** 2)))


def _proyecta_simplex(v):
    """Proyecta un vector sobre {w >= 0, suma(w) = 1}."""
    u = np.sort(v)[::-1]
    acum = np.cumsum(u)
    rho = np.nonzero(u * np.arange(1, len(v) + 1) > (acum - 1))[0][-1]
    theta = (acum[rho] - 1) / (rho + 1.0)
    return np.maximum(v - theta, 0)


def pesos_optimos(pares_por_modelo, iteraciones=600):
    """Pesos que de verdad minimizan el error de la mezcla.

    Ponderar por 1/error² da por hecho que los modelos se equivocan de forma
    independiente, y no es el caso: comparten física y condiciones iniciales,
    así que fallan a la vez. Aquí se ajustan los pesos por mínimos cuadrados
    sobre las horas en que todos tienen dato, restringidos a ser positivos y
    sumar 1 (descenso por gradiente proyectado, sin dependencias nuevas)."""
    modelos = sorted(pares_por_modelo)
    if len(modelos) < 2:
        return None, None, 0
    comunes = set(pares_por_modelo[modelos[0]])
    for m in modelos[1:]:
        comunes &= set(pares_por_modelo[m])
    if len(comunes) < 200:
        return None, None, 0
    comunes = sorted(comunes)
    y = np.array([pares_por_modelo[modelos[0]][c][0] for c in comunes])
    X = np.column_stack([[pares_por_modelo[m][c][1] for c in comunes] for m in modelos])

    w = np.ones(len(modelos)) / len(modelos)
    paso = 1.0 / (np.linalg.norm(X, 2) ** 2 / len(y))
    for _ in range(iteraciones):
        grad = 2 * X.T @ (X @ w - y) / len(y)
        w = _proyecta_simplex(w - paso * grad)
    rmse = float(np.sqrt(np.mean((X @ w - y) ** 2)))
    return dict(zip(modelos, (float(x) for x in w))), rmse, len(comunes)


def mezcla(pares_por_modelo, pesos):
    """RMSE de la mezcla ponderada, usando solo las horas en las que todos los
    modelos tienen dato (si no, se compararían cosas distintas)."""
    modelos = [m for m in pesos if m in pares_por_modelo]
    if len(modelos) < 2:
        return None, 0
    comunes = set(pares_por_modelo[modelos[0]])
    for m in modelos[1:]:
        comunes &= set(pares_por_modelo[m])
    if len(comunes) < 100:
        return None, 0
    comunes = sorted(comunes)
    obs = np.array([pares_por_modelo[modelos[0]][c][0] for c in comunes])
    pred = np.zeros(len(comunes))
    for m in modelos:
        pred += pesos[m] * np.array([pares_por_modelo[m][c][1] for c in comunes])
    return float(np.sqrt(np.mean((pred - obs) ** 2))), len(comunes)


def main():
    desde = sys.argv[1] if len(sys.argv) > 2 else "2026-01-01"
    hasta = sys.argv[2] if len(sys.argv) > 2 else "2026-03-31"
    sys.path.insert(0, str(RAIZ))
    from medicion.obs_xema import ESTACIONES

    print(f"Puntuando {len(MODELOS)} modelos contra observación real, {desde} a {hasta}\n")

    acumulado = {}   # variable -> modelo -> lista de (rmse, n)
    pares_global = {}
    for codigo, info in ESTACIONES.items():
        fichero = RAIZ / "cache" / "obs" / f"{codigo}_{desde[:4]}-01-01_{desde[:4]}-04-01.json"
        if not fichero.exists():
            continue
        obs = json.loads(fichero.read_text())["datos"]
        if not obs:
            print(f"  {codigo} {info['nombre']}: sin observación, se omite")
            continue
        datos = descarga_modelos(info["lat"], info["lon"], info["alt"], desde, hasta, codigo)
        res, pares, alt_m = evalua(codigo, obs, datos)
        n_var = len(res)
        print(f"  {codigo} {info['nombre']:18s} {info['alt']:4d} m · viento a {alt_m} m · "
              f"{n_var} variables comparadas")
        for var, por_modelo in res.items():
            for modelo, p in por_modelo.items():
                acumulado.setdefault(var, {}).setdefault(modelo, []).append((p["rmse"], p["n"], p["sesgo"], p["r"]))
        for var, por_modelo in pares.items():
            for modelo, dic in por_modelo.items():
                pares_global.setdefault(var, {}).setdefault(modelo, {}).update(dic)

    print("\n" + "=" * 78)
    salida = {"periodo": [desde, hasta], "modelos": MODELOS,
              "fuente_obs": "Meteocat XEMA (datos abiertos)",
              "fuente_modelos": "Open-Meteo Historical Forecast API",
              "nota_viento": f"observación normalizada a 10 m con perfil logarítmico, z0={Z0} m",
              "variables": {}}

    for var, (var_obs, legible) in PAREJAS.items():
        if var not in acumulado:
            continue
        resumen = {}
        for modelo, lista in acumulado[var].items():
            n_total = sum(x[1] for x in lista)
            rmse = math.sqrt(sum(x[0] ** 2 * x[1] for x in lista) / n_total)
            sesgo = sum(x[2] * x[1] for x in lista) / n_total
            r = sum(x[3] * x[1] for x in lista) / n_total
            resumen[modelo] = {"rmse": rmse, "sesgo": sesgo, "r": r, "n": n_total}
        # La parte sistematica del error se corrige; los pesos deben salir
        # de lo que queda despues de corregirla.
        corregidos = corrige_sesgo(pares_global.get(var, {}))
        rmse_corr = {m: rmse_de(pr) for m, pr in corregidos.items() if pr}
        for m in resumen:
            resumen[m]["rmse_sin_sesgo"] = rmse_corr.get(m)
        base = {m: {"rmse": rmse_corr[m]} for m in rmse_corr} or resumen
        pesos = pesos_desde_error(base)
        orden = sorted(resumen.items(), key=lambda x: x[1].get("rmse_sin_sesgo") or x[1]["rmse"])

        unidad = {"temperatura": "°C", "humedad": "%", "viento": "m/s",
                  "rachas": "m/s", "precipitación": "mm/h", "radiación": "W/m²"}[legible]
        print(f"\n{legible.upper()} ({unidad}) · {orden[0][1]['n']} horas comparadas")
        print(f"  {'modelo':26s} {'RMSE':>7s} {'sesgo':>7s} {'RMSEc':>7s} {'r':>6s} {'peso':>6s}")
        for modelo, p in orden:
            rc = p.get("rmse_sin_sesgo")
            print(f"  {modelo:26s} {p['rmse']:7.2f} {p['sesgo']:+7.2f} "
                  f"{(f'{rc:7.2f}' if rc else '      -')} {p['r']:6.3f} "
                  f"{pesos.get(modelo, 0)*100:5.1f}%")
        mejor = orden[0][1].get("rmse_sin_sesgo") or orden[0][1]["rmse"]
        rmse_inv, n_comunes = mezcla(corregidos, pesos)
        w_opt, rmse_opt, n_opt = pesos_optimos(corregidos)
        if rmse_inv:
            print(f"  {'mezcla por 1/error²':26s} {'':7s} {'':7s} {rmse_inv:7.2f} "
                  f"{'':6s}  {(mejor-rmse_inv)/mejor*100:+5.1f}%")
        if rmse_opt:
            print(f"  {'MEZCLA ÓPTIMA':26s} {'':7s} {'':7s} {rmse_opt:7.2f} "
                  f"{'':6s}  {(mejor-rmse_opt)/mejor*100:+5.1f}% frente al mejor solo")
            relevantes = {m: round(x, 3) for m, x in sorted(w_opt.items(), key=lambda x: -x[1]) if x > 0.02}
            print(f"     pesos: " + ", ".join(f"{m.replace('_seamless','')} {x*100:.0f}%"
                                              for m, x in relevantes.items()))
            pesos = w_opt
            rmse_mezcla = rmse_opt
        else:
            rmse_mezcla = rmse_inv
        salida["variables"][var] = {
            "unidad": unidad, "ranking": [m for m, _ in orden],
            "metricas": resumen, "pesos": pesos,
            "rmse_mezcla": rmse_mezcla,
        }

    destino = RAIZ / "datos_internos" / "pesos_modelos.json"
    escribe_json(destino, salida, indent=1)
    print(f"\nGuardado {destino}")


if __name__ == "__main__":
    main()
