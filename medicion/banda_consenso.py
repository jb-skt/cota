#!/usr/bin/env python3
"""La banda de incertidumbre del consenso, medida sobre el archivo (§5.15)

Hasta el 2026-11-28 la banda de Modelos era la mediana de la incertidumbre de
cada modelo (`descenso.incertidumbre_total`: ±1,8 °C del modelo y el traslado
de cota, unos ±2,1 °C). Se validó con 637 casos de un solo modelo (GFS bajado a
la cota, error medio 1,66 °C): contenía lo medido el 70 % de las veces. Pero
la banda se dibuja alrededor del CONSENSO, que falla menos (1,15 °C), así que
le venía ancha, y no se ensanchaba cuando los modelos discrepan.

Aquí se mide, con el archivo de verificación, la banda que contiene lo medido
dos de cada tres veces (cuantil 68 % del error absoluto del consenso v1.1),
por plazo y por desacuerdo entre los modelos (los mismos umbrales que la
franja de acuerdo: 1,5 y 3,5 °C). La tabla que sale con todo el archivo es
`consenso.BANDA_MEDIDA`. Tres validaciones fuera de la muestra que fija la
tabla, como en §5.14: temporal (ajuste hasta el 14-nov), rodante (cada día con
los anteriores) y un termómetro fuera.

Uso:
  .venv/bin/python -m medicion.banda_consenso     # → datos_cota/banda_consenso.json
"""
from __future__ import annotations

import argparse
import statistics
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

from cota.consenso import BANDA_DISPERSION_C, BANDA_PLAZOS_H, COBERTURA_BANDA
from cota.descenso import gradiente_local, incertidumbre_total
from cota.escritura import escribe_json
from medicion.verificacion_consenso import (ARCHIVO, MODELOS, OBSERVADO, casos, con_observacion,
                                            lee_archivo, observaciones, temperaturas)

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / "datos_cota" / "banda_consenso.json"
CORTE = "2026-11-15"
MIN_CASOS_CELDA = 50
PLAZOS = (0,) + BANDA_PLAZOS_H + (121,)
DISPERSION = (0.0,) + BANDA_DISPERSION_C + (float("inf"),)


def banda_anterior(registros: list[dict]) -> dict[tuple, float]:
    """La banda que se publicaba: mediana de la incertidumbre de cada modelo."""
    fuera = {}
    for reg in registros:
        for codigo, p in reg["puntos"].items():
            mods = p["modelos"]
            if not all(m in mods for m in MODELOS):
                continue
            for valida in set.intersection(*(set(mods[m]) for m in MODELOS)):
                incs = []
                for m in MODELOS:
                    r = mods[m][valida]
                    if r.get("altitud_modelo_m") is None:
                        break
                    incs.append(incertidumbre_total(r["altitud_modelo_m"], p["altitud_m"],
                                                    gradiente_local(r))[0])
                if len(incs) == len(MODELOS):
                    fuera[(reg["generado_en"], codigo, valida)] = statistics.median(incs)
    return fuera


class Banda:
    def __init__(self, vs: list[dict], anterior: dict[tuple, float]):
        self.A = np.array([abs(c["error_cota_publicada"]) for c in vs])
        self.P = np.array([c["plazo_h"] for c in vs])
        self.S = np.array([max(c[m] for m in MODELOS) - min(c[m] for m in MODELOS) for c in vs])
        self.EST = np.array([c["estacion"] for c in vs])
        self.dias = sorted({c["valida"][:10] for c in vs})
        self.D = np.array([self.dias.index(c["valida"][:10]) for c in vs])
        self.ANT = np.array([anterior.get((c["generado_en"], c["estacion"], c["valida"]), np.nan)
                             for c in vs])
        self.i = np.clip(np.digitize(self.P, PLAZOS) - 1, 0, len(PLAZOS) - 2)
        self.j = np.clip(np.digitize(self.S, DISPERSION) - 1, 0, len(DISPERSION) - 2)

    def tabla(self, m: np.ndarray) -> np.ndarray:
        """Cuantil COBERTURA_BANDA de |error| por plazo × dispersión; una celda
        con pocos casos toma el de su plazo entero."""
        T = np.zeros((len(PLAZOS) - 1, len(DISPERSION) - 1))
        for i in range(T.shape[0]):
            fila = m & (self.i == i)
            for j in range(T.shape[1]):
                s = fila & (self.j == j)
                T[i, j] = np.quantile(self.A[s if s.sum() >= MIN_CASOS_CELDA else fila],
                                      COBERTURA_BANDA)
        return T

    def cobertura(self, T: np.ndarray, s: np.ndarray) -> dict:
        b = T[self.i[s], self.j[s]]
        return {"n": int(s.sum()), "cobertura_pct": round(float(100 * (self.A[s] <= b).mean()), 1),
                "semiancho_medio_c": round(float(b.mean()), 2)}

    def anterior(self, s: np.ndarray) -> dict:
        s = s & ~np.isnan(self.ANT)
        return {"n": int(s.sum()),
                "cobertura_pct": round(float(100 * (self.A[s] <= self.ANT[s]).mean()), 1),
                "semiancho_medio_c": round(float(self.ANT[s].mean()), 2)}

    def desglose(self, T: np.ndarray, s: np.ndarray) -> dict:
        r = {"total": {"nueva": self.cobertura(T, s), "anterior": self.anterior(s)}}
        for i, (a, b) in enumerate(zip(PLAZOS[:-1], PLAZOS[1:])):
            q = s & (self.i == i)
            r[f"plazo {a}-{b} h"] = {"nueva": self.cobertura(T, q), "anterior": self.anterior(q)}
        for j, nivel in enumerate(("coinciden", "discrepan_algo", "discrepan")):
            q = s & (self.j == j)
            r[nivel] = {"nueva": self.cobertura(T, q), "anterior": self.anterior(q)}
        return r

    def mide(self) -> dict:
        todo = np.ones(len(self.A), bool)
        corte = self.dias.index(CORTE)
        T = self.tabla(todo)
        r = {"tabla_c": [[round(float(x), 1) for x in fila] for fila in T],
             "filas_plazo_h": [f"{a}-{b}" for a, b in zip(PLAZOS[:-1], PLAZOS[1:])],
             "columnas_dispersion_c": [f"{a}-{b}" for a, b in zip(DISPERSION[:-1], DISPERSION[1:])],
             "en_muestra": self.desglose(T, todo)}
        r["temporal"] = self.desglose(self.tabla(self.D < corte), self.D >= corte)
        # rodante: cada día con la tabla de los anteriores (desde el 15.º)
        cub, dias = [], {}
        for d in range(14, len(self.dias)):
            Td, s = self.tabla(self.D < d), self.D == d
            b = Td[self.i[s], self.j[s]]
            cub.append(self.A[s] <= b)
            dias[self.dias[d]] = round(float(100 * cub[-1].mean()))
        cub = np.concatenate(cub)
        r["rodante"] = {"n": int(len(cub)), "cobertura_pct": round(float(100 * cub.mean()), 1),
                        "por_dia_pct": dias}
        r["un_termometro_fuera"] = {}
        for e in sorted(set(self.EST)):
            s = self.EST == e
            r["un_termometro_fuera"][e] = {"nueva": self.cobertura(self.tabla(~s), s),
                                           "anterior": self.anterior(s)}
        return r


def informe(r: dict) -> str:
    m = r["medida"]
    L = [f"Banda del consenso: {r['casos']} casos, {r['dias']} días ({r['desde']} a {r['hasta']}), "
         f"objetivo {100 * COBERTURA_BANDA:.0f} % dentro",
         "Tabla (°C, filas plazo, columnas dispersión entre modelos):"]
    for f, fila in zip(m["filas_plazo_h"], m["tabla_c"]):
        L.append(f"  {f:>7s} h  " + "  ".join(f"±{x:.1f}" for x in fila))
    for k in ("en_muestra", "temporal"):
        L.append(f"{k}:")
        for g, v in m[k].items():
            L.append(f"  {g:16s} nueva {v['nueva']['cobertura_pct']:5.1f} % (±{v['nueva']['semiancho_medio_c']:.2f})"
                     f"   anterior {v['anterior']['cobertura_pct']:5.1f} % (±{v['anterior']['semiancho_medio_c']:.2f})")
    L.append(f"rodante: {m['rodante']['cobertura_pct']} % ({m['rodante']['n']} casos)")
    L.append("un termómetro fuera: " + ", ".join(
        f"{e} {v['nueva']['cobertura_pct']:.0f} % (antes {v['anterior']['cobertura_pct']:.0f})"
        for e, v in m["un_termometro_fuera"].items()))
    return "\n".join(L)


def main() -> None:
    ap = argparse.ArgumentParser(description="Banda de incertidumbre del consenso, medida")
    ap.add_argument("--archivo", type=Path, default=ARCHIVO)
    ap.add_argument("--observado", type=Path, default=OBSERVADO)
    ap.add_argument("--salida", type=Path, default=SALIDA)
    args = ap.parse_args()
    ahora = datetime.now(timezone.utc)
    regs = lee_archivo(args.archivo)
    cs = [c for c in casos(regs, ahora) if c["plazo_h"] < PLAZOS[-1]]
    desde = min(c["valida"] for c in cs)[:10]
    tablas = observaciones({c["estacion"] for c in cs}, desde,
                           (ahora + timedelta(days=1)).date().isoformat(), args.observado)
    vs = con_observacion(cs, temperaturas(tablas))
    b = Banda(vs, banda_anterior(regs))
    r = {"casos": len(vs), "dias": len(b.dias), "desde": b.dias[0], "hasta": b.dias[-1],
         "corte_temporal": CORTE, "objetivo_cobertura": COBERTURA_BANDA,
         "medida": b.mide(),
         "generado_en": ahora.isoformat(timespec="seconds").replace("+00:00", "Z")}
    print(informe(r))
    escribe_json(args.salida, r, indent=1)


if __name__ == "__main__":
    main()
