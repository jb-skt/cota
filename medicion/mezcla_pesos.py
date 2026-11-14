#!/usr/bin/env python3
"""Mezcla de modelos con 30 días de archivo: lo que deciden D-07, D-11 y D-12.

`verificacion_consenso.py` ya dice, con 31 días y 24.528 casos, que la media
simple de los tres modelos gana a la mediana por 0,03 °C y que el GFS va
frío (−0,43 °C), el IFS templado (+0,26) y el ICON-EU cálido (+0,62). Lo que
no dice es si eso aguanta FUERA de la muestra que lo midió, que es lo único
que justifica cambiar el consenso publicado. Aquí se mide:

  cota_mediana        lo publicado hoy
  media_simple        media de los tres
  media_sin_sesgo     media de los tres, cada uno corregido de su sesgo medio
  pesos_inversos      media ponderada por 1/MSE de cada modelo
  pesos_sin_sesgo     las dos cosas

Los sesgos y los pesos se estiman SÓLO en los días de ajuste y se miden en los
otros: días impares → pares y pares → impares, y además primera quincena →
segunda (que es lo que pasará de verdad: se calibra con el pasado y se usa
después). Se mide el MAE, el acierto a ≤ 2 °C y, día a día, en cuántos de los
31 días gana cada variante a la mediana, con la media de la diferencia y su
error típico: 24.528 casos del mismo mes no son 24.528 casos independientes,
los días sí se acercan a serlo.

Precipitación: el consenso publica la mediana de las intensidades y la web
dice «precipita» con ≥ 0,1 mm/h. Con 3 h (≥ 0,2 mm, el criterio de acierto)
se miden reglas alternativas (al menos dos modelos, los tres, umbral más
alto) por detección, falsa alarma y el índice de éxito crítico (CSI), para
saber si se puede bajar el 37 % de falsas alarmas sin perder detección.

Uso:
  .venv/bin/python -m medicion.mezcla_pesos      # → datos_cota/mezcla_pesos.json
"""
from __future__ import annotations

import argparse
import statistics
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

from cota.escritura import escribe_json
from medicion.acierto import precip_observada_3h
from medicion.verificacion_consenso import (ARCHIVO, MODELOS, OBSERVADO, PLAZOS, casos,
                                            con_observacion, lee_archivo, observaciones,
                                            temperaturas)

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / "datos_cota" / "mezcla_pesos.json"
VARIANTES = ("cota_mediana", "media_simple", "media_sin_sesgo", "pesos_inversos", "pesos_sin_sesgo",
             "sin_sesgo_mediana_si_discrepan")


# ---------------------------------------------------------------- temperatura
def _parametros(cs: list[dict]) -> dict:
    """Sesgo medio y peso 1/MSE de cada modelo, estimados en `cs`."""
    sesgo, mse = {}, {}
    for m in MODELOS:
        e = np.array([c[f"error_{m}"] for c in cs])
        sesgo[m] = float(e.mean())
        mse[m] = float(np.mean((e - e.mean()) ** 2))     # varianza del error, sin el sesgo
    inv = {m: 1.0 / mse[m] for m in MODELOS}
    s = sum(inv.values())
    return {"sesgo": sesgo, "peso": {m: inv[m] / s for m in MODELOS}}


def _prediccion(c: dict, variante: str, par: dict) -> float:
    t = {m: c[m] for m in MODELOS}
    if variante == "cota_mediana":
        return statistics.median(t.values())
    if variante == "media_simple":
        return statistics.fmean(t.values())
    if variante == "media_sin_sesgo":
        return statistics.fmean(t[m] - par["sesgo"][m] for m in MODELOS)
    if variante == "pesos_inversos":
        return sum(par["peso"][m] * t[m] for m in MODELOS)
    if variante == "pesos_sin_sesgo":
        return sum(par["peso"][m] * (t[m] - par["sesgo"][m]) for m in MODELOS)
    if variante == "sin_sesgo_mediana_si_discrepan":
        # la de producción (cota/consenso.py, v1.1): media corregida de sesgo,
        # salvo que los modelos discrepen (> 3,5 °C), donde manda la mediana
        corr = [t[m] - par["sesgo"][m] for m in MODELOS]
        return statistics.median(corr) if max(corr) - min(corr) > 3.5 else statistics.fmean(corr)
    raise ValueError(variante)


def _estadistica(err: np.ndarray) -> dict:
    return {"n": int(len(err)), "sesgo": round(float(err.mean()), 2),
            "mae": round(float(np.abs(err).mean()), 2),
            "rmse": round(float(np.sqrt((err ** 2).mean())), 2),
            "acierto_2c_pct": round(float(100 * (np.abs(err) <= 2.0).mean()), 1),
            "acierto_1c_pct": round(float(100 * (np.abs(err) <= 1.0).mean()), 1)}


def _evalua(mide: list[dict], par: dict) -> dict[str, np.ndarray]:
    return {v: np.array([_prediccion(c, v, par) - c["observado_c"] for c in mide]) for v in VARIANTES}


def fuera_de_muestra(vs: list[dict]) -> dict:
    dias = sorted({c["valida"][:10] for c in vs})
    idx = {d: i for i, d in enumerate(dias)}
    mitad = len(dias) // 2
    particiones = {
        "impares_a_pares": (lambda c: idx[c["valida"][:10]] % 2 == 1, lambda c: idx[c["valida"][:10]] % 2 == 0),
        "pares_a_impares": (lambda c: idx[c["valida"][:10]] % 2 == 0, lambda c: idx[c["valida"][:10]] % 2 == 1),
        "primera_a_segunda_quincena": (lambda c: idx[c["valida"][:10]] < mitad, lambda c: idx[c["valida"][:10]] >= mitad),
    }
    fuera = {}
    errores_cruzados = {v: [] for v in VARIANTES}
    for nombre, (ajusta, mide) in particiones.items():
        a = [c for c in vs if ajusta(c)]
        m = [c for c in vs if mide(c)]
        par = _parametros(a)
        err = _evalua(m, par)
        fuera[nombre] = {"dias_ajuste": len({c["valida"][:10] for c in a}),
                         "dias_medida": len({c["valida"][:10] for c in m}),
                         "parametros": {"sesgo": {k: round(v, 2) for k, v in par["sesgo"].items()},
                                        "peso": {k: round(v, 3) for k, v in par["peso"].items()}},
                         **{v: _estadistica(e) for v, e in err.items()}}
        if nombre != "primera_a_segunda_quincena":
            for v in VARIANTES:
                errores_cruzados[v].append(err[v])
    fuera["cruzada_total"] = {v: _estadistica(np.concatenate(e)) for v, e in errores_cruzados.items()}
    return fuera


def dia_a_dia(vs: list[dict]) -> dict:
    """Con los parámetros de la validación cruzada (cada día medido con los
    parámetros ajustados en los días de la otra paridad): MAE por día de cada
    variante frente a la mediana. Media de la diferencia, error típico y en
    cuántos días gana."""
    dias = sorted({c["valida"][:10] for c in vs})
    idx = {d: i for i, d in enumerate(dias)}
    par_impar = _parametros([c for c in vs if idx[c["valida"][:10]] % 2 == 1])
    par_par = _parametros([c for c in vs if idx[c["valida"][:10]] % 2 == 0])
    por_dia = {v: [] for v in VARIANTES}
    for d in dias:
        sub = [c for c in vs if c["valida"][:10] == d]
        # los días pares se miden con lo ajustado en impares, y al revés
        par = par_impar if idx[d] % 2 == 0 else par_par
        err = _evalua(sub, par)
        for v in VARIANTES:
            por_dia[v].append(float(np.abs(err[v]).mean()))
    base = np.array(por_dia["cota_mediana"])
    fuera = {"dias": len(dias)}
    for v in VARIANTES:
        if v == "cota_mediana":
            continue
        d = base - np.array(por_dia[v])          # positivo: la variante gana
        fuera[v] = {"gana_dias": int((d > 0).sum()), "pierde_dias": int((d < 0).sum()),
                    "mejora_media_c": round(float(d.mean()), 3),
                    "error_tipico_c": round(float(d.std(ddof=1) / np.sqrt(len(d))), 3),
                    "t": round(float(d.mean() / (d.std(ddof=1) / np.sqrt(len(d)))), 2) if d.std() > 0 else None}
    fuera["mae_por_dia"] = {v: [round(x, 2) for x in por_dia[v]] for v in VARIANTES}
    fuera["fechas"] = dias
    return fuera


def por_plazo_y_estacion(vs: list[dict]) -> dict:
    """La misma validación cruzada (paridad de días), desglosada."""
    dias = sorted({c["valida"][:10] for c in vs})
    idx = {d: i for i, d in enumerate(dias)}
    par_impar = _parametros([c for c in vs if idx[c["valida"][:10]] % 2 == 1])
    par_par = _parametros([c for c in vs if idx[c["valida"][:10]] % 2 == 0])

    def errores(sub):
        pares = [c for c in sub if idx[c["valida"][:10]] % 2 == 0]
        impares = [c for c in sub if idx[c["valida"][:10]] % 2 == 1]
        e1, e2 = _evalua(pares, par_impar), _evalua(impares, par_par)
        return {v: np.concatenate([e1[v], e2[v]]) for v in VARIANTES}

    fuera = {"por_plazo": {}, "por_estacion": {}}
    for a, b, nombre in PLAZOS:
        sub = [c for c in vs if a <= c["plazo_h"] < b]
        if sub:
            fuera["por_plazo"][nombre] = {v: _estadistica(e) for v, e in errores(sub).items()}
    for codigo in sorted({c["estacion"] for c in vs}):
        sub = [c for c in vs if c["estacion"] == codigo]
        fuera["por_estacion"][codigo] = {"altitud_m": sub[0]["altitud_m"],
                                         **{v: _estadistica(e) for v, e in errores(sub).items()}}
    return fuera


def sesgo_por_altitud(vs: list[dict]) -> dict:
    """¿El sesgo de cada modelo depende de la altitud o de la hora? Si fuera
    así, una corrección global no bastaría (y se diría)."""
    fuera = {"por_estacion": {}, "por_hora_utc": {}}
    for codigo in sorted({c["estacion"] for c in vs}, key=lambda k: -next(c["altitud_m"] for c in vs if c["estacion"] == k)):
        sub = [c for c in vs if c["estacion"] == codigo]
        fuera["por_estacion"][codigo] = {"altitud_m": sub[0]["altitud_m"], "n": len(sub),
                                         **{m: round(float(np.mean([c[f"error_{m}"] for c in sub])), 2) for m in MODELOS}}
    for h in range(0, 24, 3):
        sub = [c for c in vs if int(c["valida"][11:13]) == h]
        if sub:
            fuera["por_hora_utc"][f"{h:02d}"] = {"n": len(sub),
                                                 **{m: round(float(np.mean([c[f"error_{m}"] for c in sub])), 2) for m in MODELOS}}
    return fuera


# -------------------------------------------------------------- precipitación
def reglas_precipitacion(vs: list[dict], tablas: dict) -> dict:
    """Detección, falsa alarma y CSI de varias reglas para «precipita en 3 h»."""
    filas = []
    for c in vs:
        obs = precip_observada_3h(tablas.get(c["estacion"], {}), c["valida"])
        p = [c.get(f"precip3h_{m}") for m in MODELOS]
        if obs is None or any(v is None for v in p):
            continue
        filas.append((obs >= 0.2, np.array(p)))
    if not filas:
        return {"error": "sin casos de precipitación"}
    obs = np.array([o for o, _ in filas])
    P = np.array([p for _, p in filas])
    reglas = {
        "mediana_0.2 (la web)": np.median(P, axis=1) >= 0.2,
        "mediana_0.5": np.median(P, axis=1) >= 0.5,
        "mediana_1.0": np.median(P, axis=1) >= 1.0,
        "media_0.2": P.mean(axis=1) >= 0.2,
        "media_0.5": P.mean(axis=1) >= 0.5,
        "al_menos_uno_0.2": (P >= 0.2).any(axis=1),
        "los_tres_0.2": (P >= 0.2).all(axis=1),
        "los_tres_0.5": (P >= 0.5).all(axis=1),
        "gfs_0.2": P[:, 0] >= 0.2, "ifs_0.2": P[:, 1] >= 0.2, "icon_0.2": P[:, 2] >= 0.2,
    }
    fuera = {"n": int(len(obs)), "observado_con_precipitacion": int(obs.sum()), "reglas": {}}
    for nombre, pred in reglas.items():
        a = int((pred & obs).sum()); b = int((pred & ~obs).sum()); c_ = int((~pred & obs).sum()); d = int((~pred & ~obs).sum())
        fuera["reglas"][nombre] = {
            "aciertos": a, "falsas_alarmas": b, "fallos": c_, "secos_acertados": d,
            "deteccion_pct": round(100 * a / max(1, a + c_), 1),
            "falsa_alarma_pct": round(100 * b / max(1, a + b), 1),
            "csi": round(a / max(1, a + b + c_), 3),
            "sesgo_frecuencia": round((a + b) / max(1, a + c_), 2),
        }
    return fuera


# -------------------------------------------------------------------- informe
def informe(r: dict) -> str:
    L = [f"MEZCLA DE MODELOS · {r['casos']} casos, {r['dias']} días ({r['desde']} → {r['hasta']})"]
    L.append("\nFUERA DE MUESTRA (temperatura)       sesgo    MAE   RMSE  ≤2 °C  ≤1 °C")
    for nombre, b in r["fuera_de_muestra"].items():
        L.append(f"  {nombre}")
        if "parametros" in b:
            L.append(f"    ajustado: sesgos {b['parametros']['sesgo']}  pesos {b['parametros']['peso']}")
        for v in VARIANTES:
            e = b[v]
            L.append(f"    {v:16s} {e['sesgo']:+7.2f} {e['mae']:6.2f} {e['rmse']:6.2f} {e['acierto_2c_pct']:6.1f} {e['acierto_1c_pct']:6.1f}")
    L.append(f"\nDÍA A DÍA frente a la mediana ({r['dia_a_dia']['dias']} días, parámetros cruzados)")
    for v in VARIANTES[1:]:
        d = r["dia_a_dia"][v]
        L.append(f"  {v:16s} gana {d['gana_dias']:2d} / pierde {d['pierde_dias']:2d}  mejora {d['mejora_media_c']:+.3f} ± {d['error_tipico_c']:.3f} °C  (t = {d['t']})")
    L.append("\nMAE por plazo (cruzado)   " + "  ".join(f"{v[:10]:>10s}" for v in VARIANTES))
    for p, b in r["desglose"]["por_plazo"].items():
        L.append(f"  {p:14s} " + "  ".join(f"{b[v]['mae']:10.2f}" for v in VARIANTES))
    L.append("MAE por termómetro (cruzado)")
    for c, b in sorted(r["desglose"]["por_estacion"].items(), key=lambda kv: -kv[1]["altitud_m"]):
        L.append(f"  {c:3s} {b['altitud_m']:5.0f} m " + "  ".join(f"{b[v]['mae']:10.2f}" for v in VARIANTES))
    L.append("\nSESGO de cada modelo por termómetro (¿es global o depende del sitio?)")
    for c, b in r["sesgo"]["por_estacion"].items():
        L.append(f"  {c:3s} {b['altitud_m']:5.0f} m  " + "  ".join(f"{m[:4]} {b[m]:+5.2f}" for m in MODELOS))
    L.append("SESGO por hora UTC")
    for h, b in r["sesgo"]["por_hora_utc"].items():
        L.append(f"  {h} h  " + "  ".join(f"{m[:4]} {b[m]:+5.2f}" for m in MODELOS))
    p = r["precipitacion"]
    if "reglas" in p:
        L.append(f"\nPRECIPITACIÓN en 3 h (≥ 0,2 mm) · {p['n']} casos, {p['observado_con_precipitacion']} con precipitación observada")
        L.append(f"  {'regla':22s} {'detec.':>7s} {'f.alarma':>9s} {'CSI':>6s} {'sesgo f.':>9s}")
        for nombre, e in p["reglas"].items():
            L.append(f"  {nombre:22s} {e['deteccion_pct']:7.1f} {e['falsa_alarma_pct']:9.1f} {e['csi']:6.3f} {e['sesgo_frecuencia']:9.2f}")
    return "\n".join(L)


def main() -> None:
    ap = argparse.ArgumentParser(description="Mezcla de modelos fuera de muestra")
    ap.add_argument("--archivo", type=Path, default=ARCHIVO)
    ap.add_argument("--observado", type=Path, default=OBSERVADO)
    ap.add_argument("--salida", type=Path, default=SALIDA)
    args = ap.parse_args()

    registros = lee_archivo(args.archivo)
    ahora = datetime.now(timezone.utc)
    cs = casos(registros, ahora)
    desde = min(c["valida"] for c in cs)[:10]
    hasta = (ahora + timedelta(days=1)).date().isoformat()
    tablas = observaciones({c["estacion"] for c in cs}, desde, hasta, args.observado)
    vs = con_observacion(cs, temperaturas(tablas))
    print(f"{len(vs)} casos con observación")
    dias = sorted({c["valida"][:10] for c in vs})
    r = {"casos": len(vs), "dias": len(dias), "desde": dias[0], "hasta": dias[-1],
         "variantes": list(VARIANTES),
         "fuera_de_muestra": fuera_de_muestra(vs),
         "dia_a_dia": dia_a_dia(vs),
         "desglose": por_plazo_y_estacion(vs),
         "sesgo": sesgo_por_altitud(vs),
         "precipitacion": reglas_precipitacion(vs, tablas),
         "generado_en": ahora.isoformat(timespec="seconds").replace("+00:00", "Z")}
    print()
    print(informe(r))
    escribe_json(args.salida, r, indent=1)
    print(f"\nResultado en {args.salida}")


if __name__ == "__main__":
    main()
