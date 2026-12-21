#!/usr/bin/env python3
"""Acierto de COTA en Sierra Nevada, contra las dos estaciones de AEMET.

Mismo método que `verificacion_consenso` (mismo descenso a la altitud del
termómetro, sólo pasos publicados y posteriores a la actualización), con dos
diferencias:

- Cada caso usa los modelos que había. Con los tres, los tres; si falta el
  ICON-EU, GFS e IFS, que es también lo que publica la web. `modelos` dice
  cuántos casos hay de cada.
- `cota_publicada` es el consenso que publica la web (cota/consenso.py):
  media, o mediana si discrepan. Hasta el 2026-12-13 llevaba además la
  corrección de sesgo medida en el Pirineo, hoy retirada (§5.16).
  `media_simple` es la media a secas.

El viento se compara tal cual: AEMET da la media de 10 minutos y la racha
máxima de la hora anterior. Las horas con el anemómetro helado no cuentan para
el viento (`sin_helados`); la temperatura de esas horas sí.

No alimenta la web ni corrige nada. Con menos de DIAS_PARA_DECIDIR días es
una señal, no una medida.

Uso:
  .venv/bin/python -m medicion.verificacion_aemet
"""
from __future__ import annotations

import argparse
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from cota.aemet import ESTACIONES
from cota.escritura import escribe_json
from medicion.validacion_descenso import _estadistica
from medicion.verificacion_consenso import (DIAS_PARA_DECIDIR, MODELOS, MODELOS_LARGO, casos,
                                           con_observacion, lee_archivo)
from pipeline.aemet import ARCHIVO, OBSERVADO
from pipeline.archiva_observado import tablas_archivadas

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / "datos_cota" / "verificacion_aemet.json"
VARIANTES = ("gfs_0p25", "ifs_oper_0p25", "icon_eu", "cota_publicada", "cota_mediana", "media_simple")
PLAZOS = ((0, 24, "0-24 h"), (24, 48, "24-48 h"), (48, 79, "48-78 h"), (79, 349, "78-348 h"))
VIENTO = (("viento", "vv"), ("racha", "vmax"))
# Tres horas seguidas sin una sola racha, a casi 3.000 m, es hielo y no calma:
# del 17 al 21-dic-2026 las dos estaciones dieron 0 km/h durante horas o días
# enteros, con el otro anemómetro o los modelos marcando viento (§5.17).
HORAS_HELADO = 3


def sin_helados(tabla: dict[str, dict], minimo: int = HORAS_HELADO) -> dict[str, dict]:
    """La tabla de una estación sin el viento de los tramos de `minimo` horas
    seguidas o más con racha 0 (o sin racha y con viento 0 o ausente). Un hueco
    de más de una hora corta el tramo. No cambia la tabla que recibe."""
    helado, tramo, previa = set(), [], None
    for clave in sorted(tabla):
        lectura, hora = tabla[clave], datetime.fromisoformat(clave[:16])
        quieto = not lectura.get("vmax", lectura.get("vv"))
        seguida = previa is not None and hora - previa <= timedelta(hours=1)
        if not (quieto and seguida):
            if len(tramo) >= minimo:
                helado.update(tramo)
            tramo = []
        if quieto:
            tramo.append(clave)
        previa = hora
    if len(tramo) >= minimo:
        helado.update(tramo)
    return {k: {c: v for c, v in r.items() if k not in helado or c not in ("vv", "vmax")}
            for k, r in tabla.items()}


def casos_medidos(registros: list[dict], tablas: dict[str, dict[str, dict]],
                  ahora: datetime) -> list[dict]:
    """Los casos con observación, cada uno con los modelos que tenía."""
    temps = {c: {t: r["ta"] for t, r in tabla.items() if "ta" in r} for c, tabla in tablas.items()}
    fuera, vistos = [], set()
    for modelos in (MODELOS, MODELOS_LARGO):
        for c in con_observacion(casos(registros, ahora, modelos), temps, modelos):
            clave = (c["generado_en"], c["estacion"], c["valida"])
            if clave in vistos:
                continue
            vistos.add(clave)
            lectura = tablas[c["estacion"]][c["valida"][:16]]
            for var, campo in VIENTO:
                if campo in lectura and c.get(f"{var}_cota_mediana") is not None:
                    c[f"error_{var}_kmh"] = round(c[f"{var}_cota_mediana"] - lectura[campo] * 3.6, 1)
            fuera.append({**c, "modelos": len(modelos)})
    return fuera


def _bloque(cs: list[dict]) -> dict:
    r = {}
    for v in VARIANTES + tuple(f"{var}_kmh" for var, _ in VIENTO):
        errores = [c[f"error_{v}"] for c in cs if f"error_{v}" in c]
        if errores:
            r[v] = _estadistica(errores)
    return r


def resume(cs: list[dict]) -> dict:
    if not cs:
        return {"casos": 0, "error": "todavía no hay casos con observación"}
    dias = sorted({c["valida"][:10] for c in cs})
    por = lambda f: [c for c in cs if f(c)]
    return {
        "casos": len(cs), "dias": len(dias), "desde": dias[0], "hasta": dias[-1],
        "suficiente_para_decidir": len(dias) >= DIAS_PARA_DECIDIR,
        "modelos": {str(n): len(por(lambda c: c["modelos"] == n)) for n in (3, 2)},
        "global": _bloque(cs),
        "por_plazo": {nombre: _bloque(sub) for a, b, nombre in PLAZOS
                      if (sub := por(lambda c: a <= c["plazo_h"] < b))},
        "por_estacion": {e: {"nombre": d["nombre"], "altitud_m": d["alt"], **_bloque(sub)}
                         for e, d in ESTACIONES.items()
                         if (sub := por(lambda c: c["estacion"] == e))},
    }


def informe(r: dict) -> str:
    if not r["casos"]:
        return f"Sierra Nevada (AEMET): SIN RESULTADO, {r['error']}"
    L = [f"Sierra Nevada (AEMET): {r['casos']} casos, {r['dias']} días ({r['desde']} → {r['hasta']}); "
         f"con tres modelos {r['modelos']['3']}, con dos {r['modelos']['2']}"]
    if not r["suficiente_para_decidir"]:
        L.append(f"(SEÑAL, no decisión: hacen falta {DIAS_PARA_DECIDIR} días)")
    bloques = [("global", r["global"]), *r["por_plazo"].items(),
               *((f"{c} {e['altitud_m']} m", e) for c, e in r["por_estacion"].items())]
    for nombre, b in bloques:
        L.append(f"  {nombre}")
        L += [f"    {v:15s} sesgo {e['sesgo']:+6.2f}  MAE {e['mae']:5.2f}  (n={e['n']})"
              for v, e in b.items() if isinstance(e, dict)]
    return "\n".join(L)


def main() -> None:
    ap = argparse.ArgumentParser(description="Acierto de COTA en Sierra Nevada (AEMET)")
    ap.add_argument("--archivo", type=Path, default=ARCHIVO)
    ap.add_argument("--observado", type=Path, default=OBSERVADO)
    ap.add_argument("--salida", type=Path, default=SALIDA)
    args = ap.parse_args()
    ahora = datetime.now(timezone.utc)
    registros = lee_archivo(args.archivo)
    cs: list[dict] = []
    if registros:
        desde = date.fromisoformat(min(r["generado_en"] for r in registros)[:10])
        tablas = tablas_archivadas(sorted(ESTACIONES), desde, ahora.date() + timedelta(days=1),
                                   args.observado)
        tablas = {e: sin_helados(t) for e, t in tablas.items()}
        cs = casos_medidos(registros, tablas, ahora)
    r = resume(cs)
    print(informe(r))
    r["fuente"] = "AEMET"
    r["generado_en"] = ahora.isoformat(timespec="seconds").replace("+00:00", "Z")
    escribe_json(args.salida, r, indent=1)


if __name__ == "__main__":
    main()
