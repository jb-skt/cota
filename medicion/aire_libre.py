#!/usr/bin/env python3
"""Aire libre en las cimas: ¿mezclar el descenso con la temperatura del aire
libre acerca la previsión al termómetro?

La pista salió de la verificación diaria (`verificacion_consenso.py`): con
ocho días de octubre de 2026, el error del consenso en las cimas de la XEMA
no era un sesgo fijo sino un ciclo diario. Demasiado frío de madrugada (−1,5
°C a las 06 UTC) y demasiado cálido a mediodía (+1,1 °C a las 12 UTC). Es lo
que se espera si el descenso le pega a la cima el ciclo del SUELO del modelo,
que es una media de valles y laderas, cuando la cima vive en el aire libre.

Hipótesis: cuanto más sobresale el punto del relieve del modelo, más se
parece su temperatura a la del aire libre a esa altura (interpolada entre
850 y 700 hPa del propio modelo). `cota/descenso.py → temperatura_en_punto`
lo aplica con una rampa: descenso puro hasta AIRE_LIBRE_DESDE_M por encima
del relieve del modelo, aire libre puro desde AIRE_LIBRE_HASTA_M.

Se mide en dos muestras independientes:

1. **Invierno 2025-26** (diciembre a marzo, la temporada del producto).
   Modelos: GFS, IFS 0,25° e ICON-EU del archivo de previsiones de
   Open-Meteo (Historical Forecast API, CC BY 4.0, registrado como
   SOLO_DESARROLLO: sirve para medir, no para publicar). Se pide la
   temperatura a 2 m SIN rebajar de cota (`elevation=nan`) y los niveles de
   presión, y se le aplica el MISMO descenso del motor.

   La orografía de cada modelo no la da la API, pero se deduce: con
   `elevation=<altitud>` Open-Meteo rebaja la temperatura a 6,5 °C/km desde
   la altura de la celda, así que (T_nan − T_altitud) / 0,0065 es el desnivel
   y la celda está a altitud − desnivel. Se toma la mediana de todas las horas.
   Para ICON-EU e IFS sale a menos de 30 m de la que da el propio modelo en
   el archivo de verificación; el GFS de Open-Meteo es el de 0,11° y su celda
   no coincide con la del GFS 0,25° del motor.

   Plazo: lo que guarda ese archivo es el primer tramo de cada pasada, así
   que mide la física del método, no el error a tres días.

2. **Octubre de 2026**: el archivo propio de verificación (rama
   `verificacion`), con los modelos tal como los ingiere el motor, a todos los
   plazos hasta 120 h. Con `--archivo` y `--observado`.

En las dos se compara, en los mismos casos:

  descenso        · el método hasta la v1.2 (sólo descenso), mediana
  aire_libre      · el método v1.3 (descenso + aire libre en las cimas), mediana
  y las dos con la media en vez de la mediana, como referencia.

Y la sensibilidad a los dos umbrales de la rampa, en las dos muestras: los
umbrales vigentes son un término medio entre los mejores de cada una.

Uso:
  .venv/bin/python -m medicion.aire_libre
  .venv/bin/python -m medicion.aire_libre --archivo verificacion/archivo \\
      --observado verificacion/observado
"""
from __future__ import annotations

import argparse
import json
import ssl
import statistics
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

import certifi

from cota import descenso as D
from cota.escritura import escribe_json
from medicion.inversion_termica import descarga_temporada
from medicion.obs_xema import ESTACIONES
from medicion.validacion_descenso import _estadistica

RAIZ = Path(__file__).resolve().parent.parent
CACHE = RAIZ / "cache" / "modelos"
SALIDA = RAIZ / "datos_cota" / "aire_libre.json"
CTX = ssl.create_default_context(cafile=certifi.where())
API = "https://historical-forecast-api.open-meteo.com/v1/forecast"

ESTACIONES_T = ("Z7", "Z5", "Z1", "VS", "Z6", "YT", "YN")
INVIERNO = ("2025-12-01", "2026-03-31")
TEMPORADA_OBS = ("2025-11-15", "2026-04-16")   # la caché de inversion_termica
MODELOS_OM = {"gfs_global": "gfs", "ecmwf_ifs025": "ifs", "icon_eu": "icon"}
MODELOS_ARCHIVO = ("gfs_0p25", "ifs_oper_0p25", "icon_eu")
NIVELES = ("925", "900", "850", "700")
GRADIENTE_OPEN_METEO = 6.5 / 1000          # °C/m, el que usa para rebajar

# Rampas que se prueban: (desde, hasta) en metros sobre el relieve del modelo.
RAMPAS = [(100, 400), (200, 300), (200, 500), (200, 600), (250, 500),
          (300, 500), (300, 600)]


# ------------------------------------------------------------------ invierno
def _descarga(codigo: str, elevacion: str) -> dict:
    destino = CACHE / f"aire_libre_{codigo}_{elevacion}_{INVIERNO[0]}_{INVIERNO[1]}.json"
    if destino.exists():
        return json.loads(destino.read_text())
    e = ESTACIONES[codigo]
    horaria = ["temperature_2m"]
    if elevacion == "nan":
        horaria += [f"temperature_{n}hPa" for n in NIVELES]
        horaria += [f"geopotential_height_{n}hPa" for n in NIVELES]
    params = {"latitude": e["lat"], "longitude": e["lon"], "elevation": elevacion,
              "start_date": INVIERNO[0], "end_date": INVIERNO[1],
              "hourly": ",".join(horaria), "models": ",".join(MODELOS_OM),
              "timezone": "UTC"}
    url = API + "?" + urllib.parse.urlencode(params, safe=",")
    espera = 5.0
    for intento in range(6):
        try:
            with urllib.request.urlopen(url, timeout=240, context=CTX) as r:
                datos = json.loads(r.read())
            break
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, OSError) as ex:
            if intento == 5:
                raise
            print(f"    reintento ({ex}) en {espera:.0f}s")
            time.sleep(espera)
            espera *= 1.8
    CACHE.mkdir(parents=True, exist_ok=True)
    escribe_json(destino, datos, marca=False)
    time.sleep(1.5)
    return datos


def casos_invierno() -> tuple[list[dict], dict]:
    """Un caso por estación y hora con observación: por modelo, el descenso,
    el aire libre en la cota y la orografía deducida."""
    obs = descarga_temporada(*TEMPORADA_OBS)
    fuera, orografias = [], {}
    for codigo in ESTACIONES_T:
        alt = float(ESTACIONES[codigo]["alt"])
        crudo = _descarga(codigo, "nan")["hourly"]
        rebajado = _descarga(codigo, f"{alt:.0f}")["hourly"]
        orog = {}
        for m in MODELOS_OM:
            d = [(a - b) / GRADIENTE_OPEN_METEO for a, b in
                 zip(crudo[f"temperature_2m_{m}"], rebajado[f"temperature_2m_{m}"])
                 if a is not None and b is not None]
            orog[m] = alt - statistics.median(d)
        orografias[codigo] = {MODELOS_OM[m]: round(z) for m, z in orog.items()}
        vacio = [None] * len(crudo["time"])
        for i, t in enumerate(crudo["time"]):
            o = obs.get(codigo, {}).get(t)
            if o is None:
                continue
            caso = {"estacion": codigo, "altitud_m": alt, "valida": t, "observado_c": o}
            for m, k in MODELOS_OM.items():
                perfil = {}
                for n in NIVELES:
                    T = crudo.get(f"temperature_{n}hPa_{m}", vacio)[i]
                    Z = crudo.get(f"geopotential_height_{n}hPa_{m}", vacio)[i]
                    if T is not None and Z is not None:
                        perfil[f"temperatura_{n}hPa"], perfil[f"altura_{n}hPa"] = T, Z
                t2m = crudo[f"temperature_2m_{m}"][i]
                if t2m is None:
                    break
                caso[k] = _miembro(t2m, orog[m], alt, perfil)
                if caso[k] is None:
                    break
            else:
                fuera.append(caso)
    return fuera, orografias


def _miembro(t2m: float, orog: float, alt: float, perfil: dict) -> dict | None:
    libre = D.temperatura_aire_libre(perfil, alt)
    if libre is None:
        return None
    desc, _ = D.temperatura_en_cota(t2m, orog, alt, D.gradiente_local(perfil))
    return {"descenso": desc, "libre": round(libre, 2), "dz": round(alt - orog)}


# ------------------------------------------------------------------- octubre
def casos_octubre(archivo: Path, observado: Path) -> list[dict]:
    """Los casos de la verificación diaria, con los mismos campos."""
    from medicion.verificacion_consenso import (lee_archivo, observaciones,
                                                temperaturas)
    from pipeline.export_prevision import _dt
    registros = lee_archivo(archivo)
    ahora = datetime.now(timezone.utc)
    vistos, crudos = set(), []
    for reg in registros:
        gen = _dt(reg["generado_en"])
        pasadas = tuple(sorted(reg["pasadas"].items()))
        for codigo, p in reg["puntos"].items():
            mods = p["modelos"]
            if not all(m in mods for m in MODELOS_ARCHIVO):
                continue
            for valida in sorted(set.intersection(*(set(mods[m]) for m in MODELOS_ARCHIVO))):
                t = _dt(valida)
                if t > ahora or t < gen or (pasadas, codigo, valida) in vistos:
                    continue
                miembros = {}
                for m in MODELOS_ARCHIVO:
                    r = mods[m][valida]
                    if r.get("temperatura_2m") is None or r.get("altitud_modelo_m") is None:
                        break
                    mi = _miembro(r["temperatura_2m"], r["altitud_modelo_m"], p["altitud_m"], r)
                    if mi is None:
                        break
                    miembros[m] = mi
                else:
                    vistos.add((pasadas, codigo, valida))
                    crudos.append({"estacion": codigo, "altitud_m": p["altitud_m"],
                                   "valida": valida, **miembros})
    if not crudos:
        return []
    desde = min(c["valida"] for c in crudos)[:10]
    hasta = (ahora + timedelta(days=1)).date().isoformat()
    obs = temperaturas(observaciones({c["estacion"] for c in crudos}, desde, hasta, observado))
    fuera = []
    for c in crudos:
        o = obs.get(c["estacion"], {}).get(c["valida"][:16])
        if o is not None:
            fuera.append({**c, "observado_c": o})
    return fuera


# ------------------------------------------------------------------- medida
def _peso(dz: float, desde: float, hasta: float) -> float:
    if dz <= desde:
        return 1.0
    if dz >= hasta:
        return 0.0
    return 1.0 - (dz - desde) / (hasta - desde)


def prediccion(caso: dict, miembros: tuple[str, ...], rampa: tuple[float, float] | None,
               mediana: bool = True) -> float:
    v = []
    for k in miembros:
        mi = caso[k]
        w = 1.0 if rampa is None else _peso(mi["dz"], *rampa)
        v.append(w * mi["descenso"] + (1 - w) * mi["libre"])
    return statistics.median(v) if mediana else statistics.fmean(v)


def mide(cs: list[dict], miembros: tuple[str, ...]) -> dict:
    vigente = (D.AIRE_LIBRE_DESDE_M, D.AIRE_LIBRE_HASTA_M)
    variantes = {"descenso": (None, True), "aire_libre": (vigente, True),
                 "descenso_media": (None, False), "aire_libre_media": (vigente, False)}

    def bloque(sub):
        fuera = {}
        for nombre, (rampa, med) in variantes.items():
            e = [prediccion(c, miembros, rampa, med) - c["observado_c"] for c in sub]
            fuera[nombre] = {**_estadistica(e),
                             "acierto_2c_pct": round(100 * sum(abs(x) <= 2 for x in e) / len(e), 1)}
        return fuera

    r = {"casos": len(cs), "desde": min(c["valida"] for c in cs)[:10],
         "hasta": max(c["valida"] for c in cs)[:10],
         "rampa_vigente_m": list(vigente), "global": bloque(cs),
         "por_estacion": {}, "por_mes": {}, "sesgo_por_hora_cimas": {}, "sensibilidad": []}
    for codigo in ESTACIONES_T:
        sub = [c for c in cs if c["estacion"] == codigo]
        if sub:
            r["por_estacion"][codigo] = {
                "nombre": ESTACIONES[codigo]["nombre"], "altitud_m": sub[0]["altitud_m"],
                "sobre_el_relieve_m": {k: sub[0][k]["dz"] for k in miembros},
                **bloque(sub)}
    for mes in sorted({c["valida"][:7] for c in cs}):
        r["por_mes"][mes] = bloque([c for c in cs if c["valida"].startswith(mes)])
    # cimas: las estaciones por encima de 2.200 m
    horas = defaultdict(lambda: ([], []))
    for c in cs:
        if c["altitud_m"] > 2200:
            h = int(c["valida"][11:13]) // 3 * 3
            horas[h][0].append(prediccion(c, miembros, None) - c["observado_c"])
            horas[h][1].append(prediccion(c, miembros, vigente) - c["observado_c"])
    for h, (a, b) in sorted(horas.items()):
        r["sesgo_por_hora_cimas"][f"{h:02d} UTC"] = {
            "n": len(a), "descenso": round(statistics.fmean(a), 2),
            "aire_libre": round(statistics.fmean(b), 2)}
    for rampa in RAMPAS:
        mae = lambda med: round(statistics.fmean(
            abs(prediccion(c, miembros, rampa, med) - c["observado_c"]) for c in cs), 3)
        r["sensibilidad"].append({"desde_m": rampa[0], "hasta_m": rampa[1],
                                  "mae_mediana": mae(True), "mae_media": mae(False)})
    g = r["global"]
    r["mejora_pct"] = round(100 * (g["descenso"]["mae"] - g["aire_libre"]["mae"])
                            / g["descenso"]["mae"])
    return r


def informe(nombre: str, r: dict) -> str:
    L = [f"\n{nombre}: {r['casos']} casos ({r['desde']} → {r['hasta']}), "
         f"rampa {r['rampa_vigente_m'][0]:.0f}–{r['rampa_vigente_m'][1]:.0f} m"]
    L.append(f"  {'':18s}{'sesgo':>7s}{'MAE':>7s}{'RMSE':>7s}{'±2 °C':>8s}")
    for v, e in r["global"].items():
        L.append(f"  {v:18s}{e['sesgo']:7.2f}{e['mae']:7.2f}{e['rmse']:7.2f}{e['acierto_2c_pct']:7.1f}%")
    L.append(f"  → la mezcla con el aire libre baja el error un {r['mejora_pct']} %")
    L.append("  MAE por termómetro (descenso → aire libre):")
    for codigo, e in r["por_estacion"].items():
        L.append(f"    {codigo} {e['nombre'][:16]:16s} {e['altitud_m']:5.0f} m  "
                 f"{e['descenso']['mae']:.2f} → {e['aire_libre']['mae']:.2f}   "
                 f"sobre el relieve: {e['sobre_el_relieve_m']}")
    L.append("  Sesgo en las cimas por hora (descenso | aire libre): " + "  ".join(
        f"{h[:2]}h {v['descenso']:+.1f}|{v['aire_libre']:+.1f}"
        for h, v in r["sesgo_por_hora_cimas"].items()))
    L.append("  Sensibilidad (MAE mediana / media): " + "  ".join(
        f"{s['desde_m']}–{s['hasta_m']}: {s['mae_mediana']:.2f}/{s['mae_media']:.2f}"
        for s in r["sensibilidad"]))
    return "\n".join(L)


def main() -> None:
    ap = argparse.ArgumentParser(description="Aire libre en las cimas")
    ap.add_argument("--archivo", type=Path, default=None,
                    help="archivo de verificación (rama `verificacion`) para octubre")
    ap.add_argument("--observado", type=Path, default=None)
    ap.add_argument("--salida", type=Path, default=SALIDA)
    args = ap.parse_args()

    resultado = {"metodo": f"descenso v{D.VERSION} · cota/descenso.py → temperatura_en_punto"}
    cs, orog = casos_invierno()
    resultado["invierno_2025_26"] = {
        "fuente_modelos": "Open-Meteo Historical Forecast API (gfs_global, ecmwf_ifs025, icon_eu)",
        "fuente_observacion": "Meteocat XEMA",
        "orografia_deducida_m": orog, **mide(cs, ("gfs", "ifs", "icon"))}
    print(informe("INVIERNO 2025-26", resultado["invierno_2025_26"]))
    if args.archivo:
        from pipeline.archiva_observado import CARPETA
        co = casos_octubre(args.archivo, args.observado or CARPETA)
        if co:
            resultado["octubre_2026"] = {
                "fuente_modelos": "archivo propio de verificación (rama verificacion)",
                **mide(co, MODELOS_ARCHIVO)}
            print(informe("OCTUBRE 2026 (archivo propio)", resultado["octubre_2026"]))
    escribe_json(args.salida, resultado, indent=1)
    print(f"\nResultado en {args.salida}")


if __name__ == "__main__":
    main()
