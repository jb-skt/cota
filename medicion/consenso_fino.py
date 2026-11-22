#!/usr/bin/env python3
"""Con 39 días de archivo: ¿se puede afinar el consenso? (§5.14)

Temperatura. La v1.1 (cota/consenso.py) corrige a cada modelo de un sesgo
GLOBAL. Aquí se mide, fuera de la muestra que fija los parámetros, si gana una
corrección más fina que sí se pueda usar en las cotas de la estación (donde no
hay termómetro): por franja de 3 h UTC, lineal en la altitud, las dos, por
plazo, o con una ventana reciente (14 o 21 días). Todas con «mediana si
discrepan > 3,5 °C», como producción. Tres validaciones:

  temporal  ajuste hasta el 14-nov, medida desde el 15 (la v1.1 se fijó el 14)
  rodante   cada día, desde el 15.º, con lo ajustado en los anteriores
  loso      un termómetro fuera (y la paridad de días): lo que pasaría en una
            cota sin termómetro

Viento. La web publica la mediana de los tres modelos, con «max(media,
0,72 · racha)» en las categorías «en cristiano». Se mide la media de los
tres, factores por modelo, regresión, cuantiles y el máximo, con las mismas
validaciones (sin la rodante para los factores), y qué preveían los modelos
cuando se observó ventisca (≥ 60 km/h).

Uso:
  .venv/bin/python -m medicion.consenso_fino     # → datos_cota/consenso_fino.json
"""
from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

from cota.escritura import escribe_json
from medicion.acierto import CATEGORIAS_VIENTO, anade_observacion
from medicion.verificacion_consenso import (ARCHIVO, MODELOS, OBSERVADO, casos, con_observacion,
                                            lee_archivo, observaciones, temperaturas)

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / "datos_cota" / "consenso_fino.json"
CORTE = "2026-11-15"          # primer día fuera de la muestra que fijó la v1.1
DISCREPAN_C = 3.5
A0 = 2000.0
VAR_T = ("mediana", "v11", "hora", "alt", "hora_alt", "plazo", "reciente14", "hora_r21")
VENTANA = {"reciente14": 14, "hora_r21": 21}
TOPES_VIENTO = np.array([t for t, _ in CATEGORIAS_VIENTO[:-1]])
NO_ESQUIABLE = 4              # índice de «muyfuerte» (Ventisca)


def _est(e: np.ndarray) -> dict:
    return {"n": int(len(e)), "sesgo": round(float(e.mean()), 3),
            "mae": round(float(np.abs(e).mean()), 3),
            "acierto_2c_pct": round(float(100 * (np.abs(e) <= 2).mean()), 1),
            "acierto_1c_pct": round(float(100 * (np.abs(e) <= 1).mean()), 1)}


# ---------------------------------------------------------------- temperatura
class Temperatura:
    def __init__(self, vs: list[dict]):
        m = list(MODELOS)
        self.T = np.array([[c[x] for x in m] for c in vs])
        self.E = np.array([[c[f"error_{x}"] for x in m] for c in vs])
        self.O = np.array([c["observado_c"] for c in vs])
        self.H = np.array([int(c["valida"][11:13]) // 3 for c in vs])
        self.A = np.array([c["altitud_m"] for c in vs], float)
        self.PB = np.digitize(np.array([c["plazo_h"] for c in vs], float), [24, 48, 78])
        self.EST = np.array([c["estacion"] for c in vs])
        self.dias = sorted({c["valida"][:10] for c in vs})
        self.D = np.array([self.dias.index(c["valida"][:10]) for c in vs])

    def _sesgo(self, idx: np.ndarray, var: str):
        e, H, A, PB = self.E[idx], self.H, self.A, self.PB
        if var in ("v11", "reciente14"):
            b = e.mean(0)
            return lambda s: np.tile(b, (len(s), 1))
        if var in ("hora", "hora_r21"):
            tab = np.array([e[H[idx] == h].mean(0) if (H[idx] == h).any() else e.mean(0)
                            for h in range(8)])
            return lambda s: tab[H[s]]
        if var == "plazo":
            tab = np.array([e[PB[idx] == k].mean(0) for k in range(4)])
            return lambda s: tab[PB[s]]
        x = A[idx] - A0
        coef = np.linalg.lstsq(np.column_stack([np.ones_like(x), x]), e, rcond=None)[0]
        if var == "alt":
            return lambda s: coef[0] + np.outer(A[s] - A0, coef[1])
        resid = e - np.outer(x, coef[1])
        tab = np.array([resid[H[idx] == h].mean(0) for h in range(8)])
        return lambda s: tab[H[s]] + np.outer(A[s] - A0, coef[1])

    def errores(self, ajuste: np.ndarray, medida: np.ndarray, var: str) -> np.ndarray:
        s = np.where(medida)[0]
        if var == "mediana":
            return np.median(self.T[s], 1) - self.O[s]
        aj = ajuste.copy()
        if var in VENTANA:
            aj &= self.D >= self.D[s].min() - VENTANA[var]
        corr = self.T[s] - self._sesgo(np.where(aj)[0], var)(s)
        rango = corr.max(1) - corr.min(1)
        return np.where(rango > DISCREPAN_C, np.median(corr, 1), corr.mean(1)) - self.O[s]

    def mide(self) -> dict:
        D, EST = self.D, self.EST
        corte = self.dias.index(CORTE)
        r = {"temporal": {v: _est(self.errores(D < corte, D >= corte, v)) for v in VAR_T}}
        pdia = {v: [float(np.abs(self.errores(D < corte, D == d, v)).mean()) for d in range(corte, len(self.dias))]
                for v in VAR_T}
        r["temporal_gana_a_v11_dias"] = {v: f"{sum(a < b for a, b in zip(pdia[v], pdia['v11']))}/{len(pdia[v])}"
                                        for v in VAR_T}
        rod, rodd = {v: [] for v in VAR_T}, {v: [] for v in VAR_T}
        for d in range(14, len(self.dias)):
            for v in VAR_T:
                e = self.errores(D < d, D == d, v)
                rod[v].append(e)
                rodd[v].append(float(np.abs(e).mean()))
        r["rodante"] = {v: _est(np.concatenate(rod[v])) for v in VAR_T}
        base = np.array(rodd["v11"])
        r["rodante_frente_a_v11"] = {}
        for v in VAR_T:
            dd = base - np.array(rodd[v])          # positivo: la variante gana a la v1.1
            r["rodante_frente_a_v11"][v] = {
                "gana": int((dd > 0).sum()), "pierde": int((dd < 0).sum()),
                "mejora_c": round(float(dd.mean()), 3),
                "error_tipico_c": round(float(dd.std(ddof=1) / np.sqrt(len(dd))), 3) if dd.std() > 0 else 0.0}
        loso = {v: [] for v in VAR_T}
        for est in sorted(set(EST)):
            for p in (0, 1):
                for v in VAR_T:
                    loso[v].append(self.errores((EST != est) & (D % 2 == p), (EST == est) & (D % 2 != p), v))
        r["un_termometro_fuera"] = {v: _est(np.concatenate(loso[v])) for v in VAR_T}
        m = list(MODELOS)
        r["sesgo_todo"] = dict(zip(m, np.round(self.E.mean(0), 3).tolist()))
        r["sesgo_primeros_14_dias"] = dict(zip(m, np.round(self.E[D < 14].mean(0), 3).tolist()))
        r["sesgo_ultimos_14_dias"] = dict(zip(m, np.round(self.E[D >= len(self.dias) - 14].mean(0), 3).tolist()))
        return r


# --------------------------------------------------------------------- viento
def _cat(x: np.ndarray) -> np.ndarray:
    return np.digitize(x, TOPES_VIENTO)


def _evalua_viento(pred: np.ndarray, obs: np.ndarray) -> dict:
    co, cp = _cat(obs), _cat(pred)
    no_o, no_p = co >= NO_ESQUIABLE, cp >= NO_ESQUIABLE
    return {"n": int(len(obs)),
            "acierto_categoria_pct": round(float(100 * (co == cp).mean()), 1),
            "a_una_categoria_pct": round(float(100 * (abs(co - cp) <= 1).mean()), 1),
            "mae_kmh": round(float(np.abs(pred - obs).mean()), 2),
            "sesgo_kmh": round(float((pred - obs).mean()), 2),
            "ventisca_observada": int(no_o.sum()), "ventisca_detectada": int((no_o & no_p).sum()),
            "ventisca_falsas_alarmas": int((~no_o & no_p).sum())}


class Viento:
    def __init__(self, vs: list[dict]):
        ef = lambda v, r: None if v is None and r is None else max(v or 0.0, (r or 0.0) * 0.72)
        filas = []
        for c in vs:
            o = ef(c["viento_obs"], c["racha_obs"])
            ps = [ef(c.get(f"viento_{m}"), c.get(f"racha_{m}")) for m in MODELOS]
            if o is None or any(p is None for p in ps):
                continue
            filas.append((c["estacion"], c["altitud_m"], c["valida"][:10], o, *ps,
                          ef(c["viento_cota_mediana"], c["racha_cota_mediana"])))
        self.est = np.array([f[0] for f in filas])
        self.alt = np.array([f[1] for f in filas])
        self.dia = np.array([f[2] for f in filas])
        self.O = np.array([f[3] for f in filas])
        self.P = np.array([f[4:7] for f in filas])
        self.MED = np.array([f[7] for f in filas])

    def _variantes(self, aj: np.ndarray, me: np.ndarray) -> dict:
        O, P, MED = self.O, self.P, self.MED
        k = O[aj].sum() / MED[aj].sum()
        km = O[aj].sum(0) / P[aj].sum(0)
        b, a = np.polyfit(MED[aj], O[aj], 1)
        qs = np.linspace(0, 100, 101)
        return {"mediana": MED[me], "media": P[me].mean(1),
                "mediana_por_factor": MED[me] * k,
                "media_factor_por_modelo": (P[me] * km).mean(1),
                "mediana_lineal": np.maximum(a + b * MED[me], 0),
                "cuantil_a_cuantil": np.interp(MED[me], np.percentile(MED[aj], qs), np.percentile(O[aj], qs)),
                "maximo_de_modelos": P[me].max(1)}

    def mide(self) -> dict:
        O, est, dia = self.O, self.est, self.dia
        r = {"casos": int(len(O)),
             "media_kmh": {"observado": round(float(O.mean()), 1), "mediana_publicada": round(float(self.MED.mean()), 1),
                           **{m: round(float(x), 1) for m, x in zip(MODELOS, self.P.mean(0))}},
             "observado_por_categoria": np.bincount(_cat(O), minlength=6).tolist(),
             "mediana_por_categoria": np.bincount(_cat(self.MED), minlength=6).tolist()}
        r["por_termometro"] = {str(e): {"altitud_m": int(self.alt[est == e][0]),
                                   "observado_kmh": round(float(O[est == e].mean()), 1),
                                   "mediana_kmh": round(float(self.MED[est == e].mean()), 1)}
                               for e in sorted(set(est))}
        aj, me = dia < CORTE, dia >= CORTE
        r["temporal"] = {v: _evalua_viento(p, O[me]) for v, p in self._variantes(aj, me).items()}
        acc: dict[str, list] = {}
        for e in sorted(set(est)):
            for v, p in self._variantes(est != e, est == e).items():
                acc.setdefault(v, [[], []])
                acc[v][0].append(p)
                acc[v][1].append(O[est == e])
        r["un_termometro_fuera"] = {v: _evalua_viento(np.concatenate(p), np.concatenate(o))
                                    for v, (p, o) in acc.items()}
        # día a día, media frente a mediana (sin parámetros: no hace falta ajuste)
        dif = []
        for d in sorted(set(dia)):
            s = dia == d
            co = _cat(O[s])
            dif.append(100 * ((_cat(self.P[s].mean(1)) == co).mean() - (_cat(self.MED[s]) == co).mean()))
        dif = np.array(dif)
        r["media_frente_a_mediana_por_dia"] = {
            "dias": int(len(dif)), "gana": int((dif > 0).sum()), "pierde": int((dif < 0).sum()),
            "mejora_puntos": round(float(dif.mean()), 2),
            "error_tipico_puntos": round(float(dif.std(ddof=1) / np.sqrt(len(dif))), 2)}
        s = O >= 60
        r["ventisca"] = {"casos_observados": int(s.sum()),
                         "por_termometro": {str(e): int((s & (est == e)).sum()) for e in sorted(set(est)) if (s & (est == e)).any()},
                         "observado_medio_kmh": round(float(O[s].mean()), 1) if s.any() else None,
                         "previsto_medio_kmh": {m: round(float(x), 1) for m, x in zip(MODELOS, self.P[s].mean(0))} if s.any() else None,
                         "algun_modelo_ge_60": int((self.P[s].max(1) >= 60).sum()),
                         "algun_modelo_ge_40": int((self.P[s].max(1) >= 40).sum())}
        return r


def informe(r: dict) -> str:
    L = [f"{r['casos']} casos de temperatura, {r['dias']} días ({r['desde']} → {r['hasta']})"]
    t = r["temperatura"]
    for nombre in ("temporal", "rodante", "un_termometro_fuera"):
        L.append(f"TEMPERATURA · {nombre}")
        for v, s in t[nombre].items():
            L.append(f"  {v:11s} MAE {s['mae']:.3f}  sesgo {s['sesgo']:+.2f}  ±2 {s['acierto_2c_pct']:5.1f}")
    L.append("  rodante frente a v1.1: " + ", ".join(
        f"{v} {x['gana']}-{x['pierde']} {x['mejora_c']:+.3f}±{x['error_tipico_c']}" for v, x in t["rodante_frente_a_v11"].items()))
    w = r["viento"]
    for nombre in ("temporal", "un_termometro_fuera"):
        L.append(f"VIENTO · {nombre}")
        for v, s in w[nombre].items():
            L.append(f"  {v:24s} categoría {s['acierto_categoria_pct']:5.1f}  MAE {s['mae_kmh']:5.2f} km/h  "
                     f"ventisca {s['ventisca_detectada']}/{s['ventisca_observada']} (+{s['ventisca_falsas_alarmas']} falsas)")
    L.append(f"  media frente a mediana por día: {w['media_frente_a_mediana_por_dia']}")
    L.append(f"  ventisca: {w['ventisca']}")
    return "\n".join(L)


def main() -> None:
    ap = argparse.ArgumentParser(description="Consenso afinado: temperatura y viento fuera de muestra")
    ap.add_argument("--archivo", type=Path, default=ARCHIVO)
    ap.add_argument("--observado", type=Path, default=OBSERVADO)
    ap.add_argument("--salida", type=Path, default=SALIDA)
    args = ap.parse_args()
    ahora = datetime.now(timezone.utc)
    cs = casos(lee_archivo(args.archivo), ahora)
    desde = min(c["valida"] for c in cs)[:10]
    tablas = observaciones({c["estacion"] for c in cs}, desde,
                           (ahora + timedelta(days=1)).date().isoformat(), args.observado)
    vs = con_observacion(cs, temperaturas(tablas))
    tm = Temperatura(vs)
    r = {"casos": len(vs), "dias": len(tm.dias), "desde": tm.dias[0], "hasta": tm.dias[-1],
         "corte_temporal": CORTE,
         "temperatura": tm.mide(),
         "viento": Viento(anade_observacion(vs, tablas)).mide(),
         "generado_en": ahora.isoformat(timespec="seconds").replace("+00:00", "Z")}
    print(informe(r))
    escribe_json(args.salida, r, indent=1)


if __name__ == "__main__":
    main()
