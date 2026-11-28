#!/usr/bin/env python3
"""¿Corrige la última lectura de la XEMA las primeras horas? (§5.15)

Al publicar, la XEMA ya ha medido hace una hora. Si el consenso fallaba en ese
momento, ¿sigue fallando igual en las horas siguientes? Se mide con el archivo
de verificación, que guarda también los pasos de cada pasada anteriores a la
publicación:

  e0  error del consenso v1.1 (interpolado entre sus pasos de 3 h) en la
      última media hora medida, `RETRASO_H` antes de publicar
  α   cuánto de e0 queda a cada plazo (regresión sin término independiente),
      ajustado hasta el 14-nov y medido desde el 15

Dos usos: con e0 del propio termómetro (sólo vale donde hay termómetro) y con
la media de los otros termómetros de montaña (lo que se podría hacer en una
cota de la estación, donde no lo hay). De paso, el sesgo del consenso por
régimen (noche despejada y en calma, noche cubierta, día despejado, día
cubierto) en cada termómetro.

Uso:
  .venv/bin/python -m medicion.ultima_lectura     # → datos_cota/ultima_lectura.json
"""
from __future__ import annotations

import argparse
import statistics
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

from cota.consenso import temperatura_consenso
from cota.escritura import escribe_json
from medicion.obs_xema import ESTACIONES
from medicion.verificacion_consenso import (ARCHIVO, MODELOS, OBSERVADO, lee_archivo,
                                            observaciones, temperaturas)
from pipeline.export_prevision import _dt, publicado

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / "datos_cota" / "ultima_lectura.json"
CORTE = "2026-11-15"
RETRASO_H = 1.0            # la XEMA publica con 20–50 min de retraso
PLAZOS = (0, 3, 6, 9, 12, 18, 24, 36, 48, 60, 79)
VALLE = ("YN",)            # Vielha: no se usa como vecino de las cotas de montaña


def pasos(registros: list[dict]) -> dict[tuple, list[dict]]:
    """{(publicación, termómetro): pasos comunes a los tres modelos, desde 9 h
    antes de publicar hasta 78 h después, con su consenso v1.1}."""
    fuera = defaultdict(list)
    for reg in registros:
        gen = _dt(reg["generado_en"])
        for codigo, p in reg["puntos"].items():
            mods = p["modelos"]
            if not all(m in mods for m in MODELOS):
                continue
            for v in sorted(set.intersection(*(set(mods[m]) for m in MODELOS))):
                t = _dt(v)
                if not gen - timedelta(hours=9) <= t <= gen + timedelta(hours=PLAZOS[-1]):
                    continue
                pub = {m: publicado(mods[m][v], p["altitud_m"]) for m in MODELOS}
                temps = {m: pub[m]["temperatura"] for m in MODELOS}
                if any(x is None for x in temps.values()):
                    continue
                fuera[(reg["generado_en"], codigo)].append({
                    "t": t, "valida": v, "cons": temperatura_consenso(temps),
                    "nub": statistics.median([mods[m][v].get("nubosidad_total") or 0 for m in MODELOS]),
                    "viento": statistics.median([pub[m]["viento"] or 0 for m in MODELOS])})
    return fuera


def casos(por: dict[tuple, list[dict]], obs: dict) -> list[dict]:
    fuera = []
    for (gen, codigo), fs in por.items():
        g = _dt(gen)
        t0 = g - timedelta(hours=RETRASO_H)
        t0 = t0.replace(minute=0 if t0.minute < 30 else 30, second=0)
        o0 = obs.get(codigo, {}).get(t0.strftime("%Y-%m-%dT%H:%M"))
        antes = [f for f in fs if f["t"] <= t0]
        despues = [f for f in fs if f["t"] > t0]
        if o0 is None or not antes or not despues or despues[0]["t"] - antes[-1]["t"] > timedelta(hours=3):
            continue
        a, b = antes[-1], despues[0]
        w = (t0 - a["t"]) / (b["t"] - a["t"])
        e0 = a["cons"] * (1 - w) + b["cons"] * w - o0
        for f in fs:
            o = obs.get(codigo, {}).get(f["valida"][:16])
            if f["t"] < g or o is None:
                continue
            fuera.append({"gen": gen, "estacion": codigo, "dia": f["valida"][:10],
                          "hora": int(f["valida"][11:13]), "nub": f["nub"], "viento": f["viento"],
                          "plazo_h": (f["t"] - t0).total_seconds() / 3600,
                          "error": f["cons"] - o, "e0": e0})
    return fuera


def _mae(e: np.ndarray) -> float:
    return round(float(np.abs(e).mean()), 3)


def mide(cs: list[dict]) -> dict:
    E = np.array([c["error"] for c in cs])
    L = np.array([c["plazo_h"] for c in cs])
    dia = np.array([c["dia"] for c in cs])
    est = np.array([c["estacion"] for c in cs])
    propio = np.array([c["e0"] for c in cs])
    por_pub = defaultdict(dict)
    for c in cs:
        por_pub[c["gen"]][c["estacion"]] = c["e0"]
    otros = np.array([np.mean([x for k, x in por_pub[c["gen"]].items()
                               if k != c["estacion"] and k not in VALLE] or [np.nan]) for c in cs])
    k = np.clip(np.digitize(L, PLAZOS) - 1, 0, len(PLAZOS) - 2)
    aj, te = dia < CORTE, dia >= CORTE
    r = {"correlacion_e0_propio_otros": round(float(np.corrcoef(propio, np.nan_to_num(otros))[0, 1]), 2)}
    for nombre, e0 in (("propio", propio), ("otros_termometros", otros)):
        ok = ~np.isnan(e0)
        alfa = np.array([float(np.sum(E[s] * e0[s]) / np.sum(e0[s] ** 2))
                         for s in (aj & ok & (k == i) for i in range(len(PLAZOS) - 1))])
        Ec = E - np.nan_to_num(alfa[k] * e0)
        filas = {}
        for i, (a, b) in enumerate(zip(PLAZOS[:-1], PLAZOS[1:])):
            s = te & (k == i)
            filas[f"{a}-{b} h"] = {"alfa": round(float(alfa[i]), 2), "n": int(s.sum()),
                                   "mae_v11": _mae(E[s]), "mae_corregido": _mae(Ec[s])}
        s12 = te & (L < 12)
        dias = sorted(set(dia[te]))
        gana = sum(_mae(Ec[s12 & (dia == d)]) < _mae(E[s12 & (dia == d)]) for d in dias)
        r[nombre] = {"por_plazo": filas,
                     "mae_0_12h": {"v11": _mae(E[s12]), "corregido": _mae(Ec[s12])},
                     "gana_dias_0_12h": f"{gana}/{len(dias)}",
                     "por_termometro_0_12h": {e: {"v11": _mae(E[s12 & (est == e)]),
                                                  "corregido": _mae(Ec[s12 & (est == e)])}
                                              for e in sorted(set(est))}}
    # sesgo del consenso por régimen, plazos 0–78 h
    H = np.array([c["hora"] for c in cs])
    N = np.array([c["nub"] for c in cs])
    V = np.array([c["viento"] for c in cs])
    noche = (H >= 18) | (H <= 6)
    reg = {"noche_despejada_calma": noche & (N < 30) & (V < 10), "noche_cubierta": noche & (N >= 70),
           "dia_despejado": ~noche & (N < 30), "dia_cubierto": ~noche & (N >= 70)}
    r["sesgo_por_regimen"] = {e: {n: round(float(E[(est == e) & s].mean()), 2) for n, s in reg.items()}
                              for e in sorted(set(est))}
    return r


def main() -> None:
    ap = argparse.ArgumentParser(description="La última lectura de la XEMA frente a las primeras horas")
    ap.add_argument("--archivo", type=Path, default=ARCHIVO)
    ap.add_argument("--observado", type=Path, default=OBSERVADO)
    ap.add_argument("--salida", type=Path, default=SALIDA)
    args = ap.parse_args()
    ahora = datetime.now(timezone.utc)
    por = pasos(lee_archivo(args.archivo))
    desde = min(f["valida"] for fs in por.values() for f in fs)[:10]
    tablas = observaciones({c for _, c in por}, desde,
                           (ahora + timedelta(days=1)).date().isoformat(), args.observado)
    cs = casos(por, temperaturas(tablas))
    dias = sorted({c["dia"] for c in cs})
    r = {"casos": len(cs), "publicaciones": len({c["gen"] for c in cs}), "dias": len(dias),
         "desde": dias[0], "hasta": dias[-1], "corte_temporal": CORTE, "retraso_h": RETRASO_H,
         "termometros": {c: ESTACIONES[c]["nombre"] for c in sorted({c["estacion"] for c in cs})},
         "medida": mide(cs),
         "generado_en": ahora.isoformat(timespec="seconds").replace("+00:00", "Z")}
    m = r["medida"]
    print(f"{r['casos']} casos, {r['publicaciones']} publicaciones, {r['dias']} días")
    print(f"correlación de e0 propio con el de los otros: {m['correlacion_e0_propio_otros']}")
    for n in ("propio", "otros_termometros"):
        print(f"{n}: 0-12 h {m[n]['mae_0_12h']['v11']} → {m[n]['mae_0_12h']['corregido']} °C, "
              f"gana {m[n]['gana_dias_0_12h']} días")
        for p, f in m[n]["por_plazo"].items():
            print(f"   {p:8s} α {f['alfa']:+.2f}  {f['mae_v11']:.3f} → {f['mae_corregido']:.3f}  (n={f['n']})")
    escribe_json(args.salida, r, indent=1)


if __name__ == "__main__":
    main()
