#!/usr/bin/env python3
"""Niebla por cota: ¿qué dice mejor si una cota está dentro de la nube?

Hasta ahora la niebla salía de la visibilidad del GFS, un solo valor por celda
de 0,25°: el mismo en todos los sectores y cotas. La alternativa es la humedad
del aire a la altura de cada cota, interpolada entre los niveles de presión de
cada modelo.

La XEMA no mide visibilidad. El indicio de estar en la nube es su humedad:
a menos de `MARGEN` puntos del tope de cada sensor (su percentil 99,5: unos
saturan en 100 y otros en 96). Es un sustituto, no una medida de la niebla: una nevada sin
nube a ras de suelo también satura el sensor. Sirve para comparar métodos entre
sí, no para prometer un acierto en metros de visibilidad.

Modelos: archivo de previsiones de Open-Meteo (SOLO_DESARROLLO: mide, no se
publica), primer tramo de cada pasada. Horas de 8 a 16 UTC, diciembre a marzo
de 2025-26. El umbral se elige en diciembre y enero y se puntúa en febrero y
marzo: el de más CSI (aciertos entre aciertos, fallos y falsos avisos).

Uso: .venv/bin/python -m medicion.niebla_cota
"""
from __future__ import annotations

import json
import statistics
import time
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path

from cota.escritura import escribe_json

from .obs_xema import CTX, ESTACIONES, descarga_estacion

RAIZ = Path(__file__).resolve().parent.parent
CACHE = RAIZ / "cache" / "niebla"
SALIDA = RAIZ / "datos_cota" / "niebla_cota.json"
DESDE, HASTA = "2025-12-01", "2026-03-31"
CORTE = datetime(2026, 2, 1)
MARGEN = 2.0
VIS_NUBE = 1200.0                 # el umbral de la web (meteo.js → derivaCota)
# Los mismos niveles que baja el motor.
NIVELES = {"icon_eu": (900, 850, 700), "gfs_global": (900, 850, 700),
           "ecmwf_ifs025": (925, 850, 700)}


def _baja(url, destino):
    if destino.exists():
        return json.loads(destino.read_text())
    for k in range(4):
        try:
            with urllib.request.urlopen(url, timeout=180, context=CTX) as r:
                d = json.loads(r.read())
            break
        except OSError:
            if k == 3:
                raise
            time.sleep(8 * (k + 1))
    escribe_json(destino, d, marca=False)
    return d


def modelo(cod, e, m):
    vs = [f"{v}_{n}hPa" for n in NIVELES[m] for v in ("relative_humidity", "geopotential_height")]
    if m == "gfs_global":
        vs.append("visibility")
    q = urllib.parse.urlencode({"latitude": e["lat"], "longitude": e["lon"], "start_date": DESDE,
                                "end_date": HASTA, "models": m, "hourly": ",".join(vs), "timezone": "UTC"})
    return _baja(f"https://historical-forecast-api.open-meteo.com/v1/forecast?{q}", CACHE / f"{m}_{cod}.json")["hourly"]


def humedad_en(h, i, m, z):
    pr = sorted((h[f"geopotential_height_{n}hPa"][i], h[f"relative_humidity_{n}hPa"][i]) for n in NIVELES[m]
                if h[f"geopotential_height_{n}hPa"][i] is not None and h[f"relative_humidity_{n}hPa"][i] is not None)
    for (a, ra), (b, rb) in zip(pr, pr[1:]):
        if a <= z <= b:
            return ra + (rb - ra) * (z - a) / (b - a)
    return None


def observada(cod):
    f = CACHE / f"obs_{cod}.json"
    if not f.exists():
        escribe_json(f, descarga_estacion(cod, DESDE, "2026-04-01", {"33": "humedad_pct"}), marca=False)
    return {x["data_lectura"][:16]: float(x["valor_lectura"]) for x in json.loads(f.read_text())}


def auc(pares):
    """Probabilidad de que una hora en la nube puntúe más que una sin ella."""
    o = sorted(pares)
    n1 = sum(y for _, y in o)
    n0 = len(o) - n1
    if not n1 or not n0:
        return None
    suma, k = 0.0, 0
    while k < len(o):
        j = k
        while j < len(o) and o[j][0] == o[k][0]:
            j += 1
        suma += (k + j + 1) / 2 * sum(y for _, y in o[k:j])
        k = j
    return (suma - n1 * (n1 + 1) / 2) / (n1 * n0)


def tabla(pares, u):
    a = sum(1 for x, y in pares if x >= u and y); b = sum(1 for x, y in pares if x >= u and not y)
    c = sum(1 for x, y in pares if x < u and y); d = len(pares) - a - b - c
    pod, pofd = a / (a + c), b / (b + d)
    return {"detecta": round(pod, 3), "falsas_entre_horas_sin_nube": round(pofd, 3),
            "falsas_entre_avisos": round(b / (a + b), 3) if a + b else None, "pss": round(pod - pofd, 3), "csi": round(a / (a + b + c), 3),
            "sesgo": round((a + b) / (a + c), 2)}


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    casos = []
    for cod, e in ESTACIONES.items():
        if "operativa" not in e["estado"] or e["alt"] < 1400:
            continue
        obs = observada(cod)
        tope = sorted(obs.values())[int(len(obs) * 0.995)]
        print(cod, "tope del sensor", tope)
        hs = {m: modelo(cod, e, m) for m in NIVELES}
        for i, t in enumerate(hs["icon_eu"]["time"]):
            d = datetime.fromisoformat(t)
            if not 8 <= d.hour <= 16 or t[:16] not in obs:
                continue
            r = {m: humedad_en(h, i, m, e["alt"]) for m, h in hs.items()}
            v = hs["gfs_global"]["visibility"][i]
            if v is None or any(x is None for x in r.values()):
                continue
            casos.append({"d": d, "cod": cod, "y": obs[t[:16]] >= tope - MARGEN, "vis_gfs": -v, **r,
                          "mediana_hr": statistics.median(r.values()), "media_hr": statistics.mean(r.values())})
    dev, val = [c for c in casos if c["d"] < CORTE], [c for c in casos if c["d"] >= CORTE]
    res = {"casos_eleccion": len(dev), "casos_prueba": len(val),
           "en_nube_prueba": round(sum(c["y"] for c in val) / len(val), 3), "metodos": {}, "por_estacion": {}}
    for m in ("vis_gfs", *NIVELES, "mediana_hr", "media_hr"):
        pd, pv = [(c[m], c["y"]) for c in dev], [(c[m], c["y"]) for c in val]
        u = -VIS_NUBE if m == "vis_gfs" else max(range(60, 100), key=lambda u: tabla(pd, u)["csi"])
        res["metodos"][m] = {"umbral": abs(u), "auc": round(auc(pv), 3), **tabla(pv, u)}
        print(m, res["metodos"][m])
    vs = [(c["vis_gfs"], c["y"]) for c in dev]
    u = max((-x for x in range(20, 5000, 20)), key=lambda u: tabla(vs, u)["csi"])
    pv = [(c["vis_gfs"], c["y"]) for c in val]
    res["metodos"]["vis_gfs_umbral_elegido"] = {"umbral": -u, **tabla(pv, u)}
    print("vis_gfs_umbral_elegido", res["metodos"]["vis_gfs_umbral_elegido"])
    um = res["metodos"]["mediana_hr"]["umbral"]
    for cod in ("Z1",):
        e = [c for c in val if c["cod"] == cod]
        res["bonaigua"] = {"vis_gfs": tabla([(c["vis_gfs"], c["y"]) for c in e], -VIS_NUBE),
                           "mediana_hr": tabla([(c["mediana_hr"], c["y"]) for c in e], um)}
        print("bonaigua", res["bonaigua"])
    for cod in sorted({c["cod"] for c in val}):
        e = [c for c in val if c["cod"] == cod]
        res["por_estacion"][cod] = {"altitud": ESTACIONES[cod]["alt"], "n": len(e), "en_nube": sum(c["y"] for c in e),
            **{m: (lambda a: a and round(a, 3))(auc([(c[m], c["y"]) for c in e])) for m in ("vis_gfs", *NIVELES, "mediana_hr", "media_hr")}}
        print(cod, res["por_estacion"][cod])
    # A la misma hora, una estación en la nube y otra no: ¿cuál señala cada
    # método? Es la pregunta de «por sector y cota». 0,5 es no distinguir.
    horas = {}
    for c in val:
        horas.setdefault(c["d"], []).append(c)
    pares = [(a, b) for l in horas.values() for a in l for b in l if a["y"] and not b["y"]]
    res["misma_hora"] = {"pares": len(pares), **{m: round(sum(1.0 if a[m] > b[m] else 0.5 if a[m] == b[m] else 0.0
                         for a, b in pares) / len(pares), 3) for m in ("vis_gfs", *NIVELES, "mediana_hr")}}
    print("misma hora", res["misma_hora"])
    print({k: v for k, v in res.items() if not isinstance(v, dict)})
    escribe_json(SALIDA, res, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
