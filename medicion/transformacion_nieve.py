#!/usr/bin/env python3
"""Transformación de la nieve: el balance de energía contra el invierno medido.

§5.7 dejó establecido que el espesor de nieve es un mal observable para la
fusión (r ≈ 0,39 con cualquier factor del índice de temperatura), porque el
asentamiento es del tamaño de la señal y el agua de fusión recongela dentro
del manto. Aquí se vuelve sobre los mismos días útiles de seis estaciones
(invierno 2026, `cache/obs`) con dos preguntas nuevas:

1. **¿Cuánto inflaba la fusión el no descontar las nubes?** La producción
   calculaba la radiación de cielo despejado. Se compara el índice con la
   radiación MEDIDA frente al mismo índice con la de cielo despejado.

2. **¿El balance de energía (cota/balance_nieve.py) explica la pérdida de
   espesor mejor que el índice de temperatura?** Mismos días, misma
   validación dejando fuera una estación entera, y con el asentamiento
   modelado de dos formas: constante (como §5.7) y proporcional al espesor
   (la nieve se compacta tanto más cuanto más manto hay).

   La pérdida diaria de espesor se modela como
       Δh = asentamiento + b · X
   con X cada uno de: horas-grado positivas, índice de temperatura con
   radiación medida, el mismo con cielo despejado, y la fusión del balance
   de energía. Se mira r, el MAE fuera de la estación y si Δh crece de forma
   monótona con X por cuartiles.

3. **Lo que sólo el balance puede ver**: cuántas noches de las que el aire
   no bajó de 0 °C rehieló la superficie, y en cuántas de las que bajó no
   rehieló por estar cubierto. No es validación (la XEMA no mide la
   superficie), es la descripción de lo que el modelo nuevo afirma, para
   contrastarla en temporada con el parte y con los esquiadores.

Entradas del balance a partir de la XEMA: temperatura y humedad (→ rocío),
viento al mástil llevado a 10 m, irradiancia medida (ya con nubes), y para
el infrarrojo la nubosidad efectiva deducida de la claridad del día
(§5.10, inversa de la transmitancia ajustada), la misma para la noche
siguiente: aproximación declarada. Bonabé no tiene anemómetro: viento de
2 m/s, declarado.

Uso:
  .venv/bin/python -m medicion.transformacion_nieve   # → datos_cota/validacion_transformacion.json
"""
from __future__ import annotations

import argparse
import itertools
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

from cota import balance_nieve as B
from cota.escritura import escribe_json
from medicion.modelos import altura_mastil, normaliza_viento
from medicion.obs_xema import ESTACIONES
from medicion.radiacion import ALTURA_MIN, PuntoSolar, k_potencia
from pipeline import nieve as N

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / "datos_cota" / "validacion_transformacion.json"
ESTACIONES_NIEVE = N.ESTACIONES_NIEVE
VIENTO_SIN_ANEMOMETRO = 2.0        # m/s a 10 m, Bonabé
# Inversa de k = 1 − a·N^b (§5.10) para deducir N de la claridad del día.
A_POT, B_POT = 0.52, 0.5


def _horas_de(obs: dict, p: PuntoSolar, altitud: float) -> dict[str, dict]:
    """Serie horaria {AAAA-MM-DDTHH: {...}} a partir de las medias horas.
    La hora H cubre (H, H+1]: lecturas H:30 y (H+1):00."""
    claros = _claridad_diaria(obs, p)
    nevadas = _dias_de_nevada(obs)
    fuera = {}
    marcas = sorted(obs)
    for m in marcas:
        if not m.endswith(":30"):
            continue
        t = datetime.fromisoformat(m).replace(tzinfo=timezone.utc)
        h0 = (t - timedelta(minutes=30)).strftime("%Y-%m-%dT%H")
        a, b = obs[m], obs.get((t + timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M"), {})
        if "temp_c" not in a:
            continue
        rad = [x["irradiancia_wm2"] for x in (a, b) if x.get("irradiancia_wm2") is not None]
        prec = sum(x.get("precip_mm") or 0.0 for x in (a, b))
        alt_mastil, kv, _ = altura_mastil(a)
        viento = (normaliza_viento(a.get(kv), alt_mastil) if alt_mastil else None)
        if viento is None:
            viento = VIENTO_SIN_ANEMOMETRO
        dia = m[:10]
        k = claros.get(dia)
        nub = 0.5 if k is None else min(1.0, max(0.0, ((1.0 - min(1.0, k)) / A_POT))) ** (1.0 / B_POT)
        rocio = (B.punto_rocio(a["temp_c"], a["humedad_pct"]) if a.get("humedad_pct") is not None else None)
        ultima = max((d for d in nevadas if d <= dia), default=None)
        dias_nev = None if ultima is None else (datetime.fromisoformat(dia) - datetime.fromisoformat(ultima)).days
        gcs, altsol = p.despejado(t)
        fuera[h0] = {"temp_c": a["temp_c"], "rocio_c": rocio, "viento10_ms": viento,
                     "radiacion_wm2": float(np.mean(rad)) if rad else 0.0,
                     "despejado_wm2": gcs, "precip_mm": prec, "nub_ef": nub,
                     "dias_desde_nevada": dias_nev, "nieve_cm": a.get("nieve_suelo_cm"),
                     "nevada_cm": prec if (prec >= 0.1 and a["temp_c"] <= 0.5) else 0.0}
    return fuera


def _claridad_diaria(obs: dict, p: PuntoSolar) -> dict[str, float]:
    por_dia: dict[str, list] = {}
    for m, v in obs.items():
        g = v.get("irradiancia_wm2")
        if g is None:
            continue
        t = datetime.fromisoformat(m).replace(tzinfo=timezone.utc) - timedelta(minutes=15)
        gcs, alt = p.despejado(t)
        if alt >= ALTURA_MIN and gcs > 50:
            por_dia.setdefault(m[:10], []).append((g, gcs))
    return {d: sum(g for g, _ in v) / sum(c for _, c in v) for d, v in por_dia.items() if len(v) >= 6}


def _dias_de_nevada(obs: dict) -> set[str]:
    """Días con ≥ 2 mm de precipitación y temperatura media ≤ 1 °C."""
    por_dia: dict[str, dict] = {}
    for m, v in obs.items():
        r = por_dia.setdefault(m[:10], {"p": 0.0, "t": []})
        r["p"] += v.get("precip_mm") or 0.0
        if "temp_c" in v:
            r["t"].append(v["temp_c"])
    return {d for d, r in por_dia.items() if r["p"] >= 2.0 and r["t"] and float(np.mean(r["t"])) <= 1.0}


def _fusion_por_dia(horas: dict, altitud: float) -> dict[str, dict]:
    """Por día: fusión del balance (mm), índice de temperatura con radiación
    medida y con cielo despejado (mm), horas-grado, y el estado horario."""
    serie = []
    claves = sorted(horas)
    previas: list[float] = []
    for h in claves:
        x = horas[h]
        alb = B.albedo(x["dias_desde_nevada"])
        t_manto = sum(previas[-24:]) / len(previas[-24:]) if previas else None
        previas.append(x["temp_c"])
        s = B.superficie(x["temp_c"], x["rocio_c"], x["viento10_ms"], x["radiacion_wm2"],
                         alb, x["nub_ef"], altitud, t_manto)
        serie.append({**s, "nevada_cm": x["nevada_cm"], "viento10_ms": x["viento10_ms"], "hora": h,
                      "hock_obs": N.fusion_horaria(x["temp_c"], x["radiacion_wm2"], x["dias_desde_nevada"]),
                      "hock_solo_sol": N.fusion_horaria(x["temp_c"], x["radiacion_wm2"], x["dias_desde_nevada"], ft=0.0),
                      "hock_despejado": N.fusion_horaria(x["temp_c"], x["despejado_wm2"], x["dias_desde_nevada"]),
                      "grados_hora": max(0.0, x["temp_c"]), "temp_c": x["temp_c"]})
    estados = B.clasifica(serie)
    por_dia: dict[str, dict] = {}
    for s, e in zip(serie, estados):
        d = por_dia.setdefault(s["hora"][:10], {"seb": 0.0, "hock_obs": 0.0, "hock_despejado": 0.0,
                                                "grados_hora": 0.0, "estados": [], "ts_min": 0.0,
                                                "t_min": 99.0, "n": 0})
        d["seb"] += s["fusion_mm_h"]
        d.setdefault("temps", []).append(s["temp_c"])
        d.setdefault("hock_solo_sol", 0.0)
        d["hock_solo_sol"] += s["hock_solo_sol"]
        if s["fusion_mm_h"] > 0:
            d["sw_fundiendo"] = d.get("sw_fundiendo", 0.0) + s["flujos"]["sw"]
            d["neto_fundiendo"] = d.get("neto_fundiendo", 0.0) + s["neto_wm2"]
        d["hock_obs"] += s["hock_obs"]
        d["hock_despejado"] += s["hock_despejado"]
        d["grados_hora"] += s["grados_hora"]
        d["estados"].append(e["estado"])
        d["ts_min"] = min(d["ts_min"], s["t_superficie"])
        d["t_min"] = min(d["t_min"], s["temp_c"])
        d["n"] += 1
    return {d: v for d, v in por_dia.items() if v["n"] >= 20}


VARIANTES = ("grados_hora", "hock_despejado", "hock_obs", "seb")


def _ajusta(X: np.ndarray, y: np.ndarray):
    """y ≈ X·coef con coef ≥ 0 (enumerando conjuntos activos)."""
    mejor = None
    k = X.shape[1]
    for libres in itertools.chain.from_iterable(itertools.combinations(range(k), r) for r in range(k, 0, -1)):
        sol, *_ = np.linalg.lstsq(X[:, list(libres)], y, rcond=None)
        if np.any(sol < -1e-12):
            continue
        coef = np.zeros(k)
        coef[list(libres)] = np.maximum(sol, 0)
        e = float(np.mean((X @ coef - y) ** 2))
        if mejor is None or e < mejor[1]:
            mejor = (coef, e)
    return mejor[0] if mejor else np.zeros(k)


def _diseno(casos, variante, forma):
    x = np.array([c[variante] for c in casos])
    h = np.array([c["h0"] for c in casos])
    y = np.array([c["perdida"] for c in casos])
    if forma == "constante":
        X = np.column_stack([np.ones_like(x), x])
    else:
        X = np.column_stack([h / 100.0, x])
    return X, y


def evalua(casos_por_estacion: dict[str, list]) -> dict:
    todos = [c for v in casos_por_estacion.values() for c in v]
    fuera = {"casos": len(todos), "por_estacion": {c: len(v) for c, v in casos_por_estacion.items()},
             "variantes": {}}
    y = np.array([c["perdida"] for c in todos])
    h0 = np.array([c["h0"] for c in todos])
    fuera["espesor_vs_perdida_r"] = round(float(np.corrcoef(h0, y)[0, 1]), 3)
    for v in VARIANTES:
        x = np.array([c[v] for c in todos])
        r = float(np.corrcoef(x, y)[0, 1]) if x.std() > 0 else float("nan")
        # correlación parcial, quitando lo que explica el espesor inicial
        res_y = y - np.polyval(np.polyfit(h0, y, 1), h0)
        res_x = x - np.polyval(np.polyfit(h0, x, 1), h0) if x.std() > 0 else x
        rp = float(np.corrcoef(res_x, res_y)[0, 1]) if res_x.std() > 0 else float("nan")
        cuartiles = []
        if x.std() > 0:
            qs = np.quantile(x, [0.25, 0.5, 0.75])
            grupos = [x <= qs[0], (x > qs[0]) & (x <= qs[1]), (x > qs[1]) & (x <= qs[2]), x > qs[2]]
            cuartiles = [{"x_medio": round(float(x[g].mean()), 2), "perdida_media_cm": round(float(y[g].mean()), 2),
                          "n": int(g.sum())} for g in grupos if g.any()]
        formas = {}
        for forma in ("constante", "proporcional"):
            X, yy = _diseno(todos, v, forma)
            coef = _ajusta(X, yy)
            dentro = X @ coef
            # dejando fuera una estación entera
            o, m = [], []
            for est, cs in casos_por_estacion.items():
                resto = [c for k, vv in casos_por_estacion.items() if k != est for c in vv]
                if len(cs) < 5 or len(resto) < 15:
                    continue
                Xa, ya = _diseno(resto, v, forma)
                Xm, ym = _diseno(cs, v, forma)
                cf = _ajusta(Xa, ya)
                o.append(ym); m.append(Xm @ cf)
            o, m = np.concatenate(o), np.concatenate(m)
            formas[forma] = {"coef": [round(float(c), 4) for c in coef],
                             "en_muestra": {"r": round(float(np.corrcoef(dentro, yy)[0, 1]), 3) if dentro.std() > 0 else None,
                                            "mae": round(float(np.mean(np.abs(dentro - yy))), 2),
                                            "rmse": round(float(np.sqrt(np.mean((dentro - yy) ** 2))), 2)},
                             "fuera_estacion": {"n": int(len(o)), "mae": round(float(np.mean(np.abs(m - o))), 2),
                                                "rmse": round(float(np.sqrt(np.mean((m - o) ** 2))), 2),
                                                "sesgo": round(float(np.mean(m - o)), 2),
                                                "r": round(float(np.corrcoef(m, o)[0, 1]), 3) if m.std() > 0 else None}}
        fuera["variantes"][v] = {"r": round(r, 3), "r_parcial_sin_espesor": round(rp, 3),
                                 "x_medio": round(float(x.mean()), 2), "cuartiles": cuartiles, "formas": formas}
    # Días que el índice decía que fundían y el balance no, y al revés
    hd = np.array([c["hock_despejado"] for c in todos]); ho = np.array([c["hock_obs"] for c in todos]); se = np.array([c["seb"] for c in todos])
    fuera["comparacion_fusion"] = {
        "hock_despejado_sobre_hock_obs": round(float(hd.sum() / max(1e-9, ho.sum())), 2),
        "seb_sobre_hock_obs": round(float(se.sum() / max(1e-9, ho.sum())), 2),
        "dias_funde_segun_hock_obs_(>2mm)": int((ho > 2).sum()),
        "dias_funde_segun_seb_(>2mm)": int((se > 2).sum()),
        "dias_funde_segun_los_dos": int(((ho > 2) & (se > 2)).sum()),
        "perdida_media_cuando_solo_hock": round(float(y[(ho > 2) & (se <= 2)].mean()), 2) if ((ho > 2) & (se <= 2)).any() else None,
        "perdida_media_cuando_solo_seb": round(float(y[(se > 2) & (ho <= 2)].mean()), 2) if ((se > 2) & (ho <= 2)).any() else None,
        "perdida_media_cuando_los_dos": round(float(y[(ho > 2) & (se > 2)].mean()), 2) if ((ho > 2) & (se > 2)).any() else None,
        "perdida_media_cuando_ninguno": round(float(y[(ho <= 2) & (se <= 2)].mean()), 2) if ((ho <= 2) & (se <= 2)).any() else None,
    }
    return fuera


def peso_del_sol(por_estacion_dias: dict[str, dict]) -> dict:
    """Cuánto de la fusión pone el sol en cada modelo, sobre todo el invierno."""
    hock = sum(v["hock_obs"] for d in por_estacion_dias.values() for v in d.values())
    sol = sum(v["hock_solo_sol"] for d in por_estacion_dias.values() for v in d.values())
    sw = sum(v.get("sw_fundiendo", 0.0) for d in por_estacion_dias.values() for v in d.values())
    neto = sum(v.get("neto_fundiendo", 0.0) for d in por_estacion_dias.values() for v in d.values())
    return {"indice_parte_del_sol_pct": round(100 * sol / max(1e-9, hock), 1),
            "balance_sol_neto_sobre_energia_neta_pct": round(100 * sw / max(1e-9, neto)),
            "nota": ("En el balance el sol neto pasa del 100 % de la energía con que funde porque el "
                     "infrarrojo neto resta: sin sol, la nieve casi nunca funde.")}


def asentamiento_termico(casos_por_estacion: dict[str, list]) -> dict:
    """¿Aporta la fusión algo una vez descontado el asentamiento? El manto se
    compacta tanto más cuanto más espesor hay y más templado está:
    Δh ≈ a·(h/100)·exp(0,08·T_media). Se le añade cada medida de fusión y se
    mide dejando fuera una estación entera."""
    todos = [c for v in casos_por_estacion.values() for c in v]
    y = np.array([c["perdida"] for c in todos])
    ase = np.array([c["h0"] / 100.0 * math.exp(0.08 * c["t_media"]) for c in todos])
    ests = [c["estacion"] for c in todos]

    def fuera(cols):
        X = np.column_stack(cols)
        o, m = [], []
        for e in sorted(set(ests)):
            tr = np.array([x != e for x in ests])
            coef = _ajusta(X[tr], y[tr])
            o.append(y[~tr]); m.append(X[~tr] @ coef)
        o, m = np.concatenate(o), np.concatenate(m)
        return {"mae": round(float(np.mean(np.abs(m - o))), 2),
                "r": round(float(np.corrcoef(m, o)[0, 1]), 3) if m.std() > 0 else None}

    col = lambda k: np.array([c[k] for c in todos])
    return {"solo_constante": fuera([np.ones_like(y)]),
            "asentamiento_termico": fuera([ase]),
            "mas_grados_hora": fuera([ase, col("grados_hora")]),
            "mas_indice": fuera([ase, col("hock_obs")]),
            "mas_balance": fuera([ase, col("seb")])}


def descripcion(por_estacion_dias: dict[str, dict]) -> dict:
    """Lo que el balance afirma del invierno: rehielos que el aire no ve,
    estados por mes."""
    fuera = {"por_estacion": {}, "estados_por_mes": {}}
    for est, dias in por_estacion_dias.items():
        n = len(dias)
        aire_sobre_cero = [d for d, v in dias.items() if v["t_min"] > 0]
        aire_bajo_cero = [d for d, v in dias.items() if v["t_min"] <= -1]
        fuera["por_estacion"][est] = {
            "dias": n,
            "noches_aire_sobre_0": len(aire_sobre_cero),
            "de_ellas_superficie_rehelada_(ts<=-0.5)": sum(1 for d in aire_sobre_cero if dias[d]["ts_min"] <= B.REHIELO_C),
            "noches_aire_bajo_-1": len(aire_bajo_cero),
            "de_ellas_superficie_NO_rehelada": sum(1 for d in aire_bajo_cero if dias[d]["ts_min"] > B.REHIELO_C),
            "ts_min_medio": round(float(np.mean([v["ts_min"] for v in dias.values()])), 1),
            "t_min_medio": round(float(np.mean([v["t_min"] for v in dias.values()])), 1),
        }
        for d, v in dias.items():
            mes = fuera["estados_por_mes"].setdefault(d[:7], {})
            for e in v["estados"]:
                mes[e] = mes.get(e, 0) + 1
    for mes, cuenta in fuera["estados_por_mes"].items():
        tot = sum(cuenta.values())
        fuera["estados_por_mes"][mes] = {e: round(100 * k / tot, 1) for e, k in sorted(cuenta.items())}
    return fuera


def informe(r: dict) -> str:
    L = [f"TRANSFORMACIÓN DE LA NIEVE · {r['evaluacion']['casos']} días útiles en {len(r['evaluacion']['por_estacion'])} estaciones "
         f"{r['evaluacion']['por_estacion']}"]
    L.append(f"  r(espesor inicial, pérdida) = {r['evaluacion']['espesor_vs_perdida_r']}")
    L.append(f"\n  {'variante':15s} {'r':>6s} {'r parcial':>9s}  {'const: r / MAE fuera':>22s}  {'propor.: r / MAE fuera':>24s}")
    for v, e in r["evaluacion"]["variantes"].items():
        fc, fp = e["formas"]["constante"], e["formas"]["proporcional"]
        L.append(f"  {v:15s} {e['r']:6.3f} {e['r_parcial_sin_espesor']:9.3f}  "
                 f"{fc['en_muestra']['r'] or 0:6.3f} / {fc['fuera_estacion']['mae']:5.2f} cm       "
                 f"{fp['en_muestra']['r'] or 0:6.3f} / {fp['fuera_estacion']['mae']:5.2f} cm")
        L.append("      cuartiles de X → pérdida media: " + "  ".join(f"{q['x_medio']:.1f}→{q['perdida_media_cm']:.2f}" for q in e["cuartiles"]))
    c = r["evaluacion"]["comparacion_fusion"]
    L.append(f"\n  Fusión con cielo despejado / con radiación medida: ×{c['hock_despejado_sobre_hock_obs']}  (lo que inflaba la producción)")
    L.append(f"  Fusión del balance / índice con radiación medida: ×{c['seb_sobre_hock_obs']}")
    L.append(f"  Días que funden (>2 mm): índice {c['dias_funde_segun_hock_obs_(>2mm)']}, balance {c['dias_funde_segun_seb_(>2mm)']}, los dos {c['dias_funde_segun_los_dos']}")
    L.append(f"  Pérdida media de espesor: sólo índice {c['perdida_media_cuando_solo_hock']}, sólo balance {c['perdida_media_cuando_solo_seb']}, "
             f"los dos {c['perdida_media_cuando_los_dos']}, ninguno {c['perdida_media_cuando_ninguno']} cm/día")
    ps = r["peso_del_sol"]
    L.append(f"\n  Peso del sol: {ps['indice_parte_del_sol_pct']} % de la fusión del índice; en el balance, el sol neto "
             f"es el {ps['balance_sol_neto_sobre_energia_neta_pct']} % de la energía neta con que funde")
    L.append("  Asentamiento térmico y fusión, dejando fuera una estación (MAE cm/día, r):")
    for k, v in r["asentamiento_termico"].items():
        L.append(f"    {k:22s} {v['mae']:5.2f}  {v['r']}")
    L.append("\n  Lo que el balance afirma (sin validar: la XEMA no mide la superficie)")
    for est, e in r["descripcion"]["por_estacion"].items():
        L.append(f"    {est} {e['dias']:3d} días · aire sin bajar de 0: {e['noches_aire_sobre_0']:3d} noches, superficie rehelada en {e['de_ellas_superficie_rehelada_(ts<=-0.5)']:3d}"
                 f" · aire ≤ −1: {e['noches_aire_bajo_-1']:3d}, NO rehelada en {e['de_ellas_superficie_NO_rehelada']:3d}"
                 f" · T_sup mín media {e['ts_min_medio']} (aire {e['t_min_medio']})")
    L.append("  Estados por mes (% de horas, todas las estaciones):")
    for mes, cuenta in r["descripcion"]["estados_por_mes"].items():
        L.append(f"    {mes}  " + "  ".join(f"{e} {p}" for e, p in cuenta.items()))
    return "\n".join(L)


def main() -> None:
    ap = argparse.ArgumentParser(description="Balance de energía contra el espesor medido")
    ap.add_argument("--salida", type=Path, default=SALIDA)
    args = ap.parse_args()
    series = N._carga_varias(ESTACIONES_NIEVE)
    from medicion.radiacion import puntos
    pts = puntos()
    casos_por_estacion, dias_por_estacion = {}, {}
    for est, obs in series.items():
        altitud = float(ESTACIONES[est]["alt"])
        horas = _horas_de(obs, pts[est], altitud)
        por_dia = _fusion_por_dia(horas, altitud)
        dias_por_estacion[est] = por_dia
        # Los mismos filtros que nieve._casos_de, pero conservando la fecha
        casos = []
        diarios = N._series_diarias(obs)
        fechas = sorted(diarios)
        for i, d in enumerate(fechas):
            rr = diarios[d]
            if rr["precip"] > 0.5 or rr["nieve_ini"] < 20:
                continue
            if any(diarios[fechas[j]]["precip"] > 2.0 for j in range(max(0, i - 3), i)):
                continue
            perd = rr["nieve_ini"] - rr["nieve_fin"]
            if perd < -2 or d not in por_dia:
                continue
            f = por_dia[d]
            casos.append({"fecha": d, "estacion": est, "perdida": perd, "h0": rr["nieve_ini"],
                          "t_media": float(np.mean(f["temps"])),
                          "grados_hora": f["grados_hora"], "hock_obs": f["hock_obs"],
                          "hock_despejado": f["hock_despejado"], "seb": f["seb"]})
        if len(casos) >= 5:
            casos_por_estacion[est] = casos
        print(f"  {est} {ESTACIONES[est]['nombre']:12s} {len(horas):5d} horas, {len(por_dia):3d} días, {len(casos):3d} útiles")
    r = {"evaluacion": evalua(casos_por_estacion),
         "peso_del_sol": peso_del_sol(dias_por_estacion),
         "asentamiento_termico": asentamiento_termico(casos_por_estacion),
         "descripcion": descripcion(dias_por_estacion),
         "criterio": ("días sin precipitación, manto ≥ 20 cm, sin nevada en 72 h (como §5.7); pérdida = mediana de "
                      "las 8 primeras lecturas − mediana de las 8 últimas; X por variante en mm (o °C·h)"),
         "nota": ("La XEMA no mide temperatura de superficie ni equivalente en agua: lo validable es la pérdida de "
                  "espesor, que mezcla asentamiento y fusión. Nubosidad para el infrarrojo deducida de la claridad "
                  "del día; Bonabé sin anemómetro (2 m/s)."),
         "generado_en": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")}
    print()
    print(informe(r))
    escribe_json(args.salida, r, indent=1)
    print(f"\nResultado en {args.salida}")


if __name__ == "__main__":
    main()
