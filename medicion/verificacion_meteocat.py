#!/usr/bin/env python3
"""¿Acierta Meteocat más que COTA? Medido en Vielha, donde hay termómetro.

Es lo que decide si la predicción de Meteocat entra en el modelo COTA y cómo.
El punto de la predicción de Naut Aran (Salardú) no tiene estación cerca; el
de Vielha e Mijaran está a 0,7 km de la XEMA Vielha-Elipòrt (YN, 1.029 m),
que ya está en el archivo de verificación de COTA. Así que se compara, en los
MISMOS casos (misma hora válida, previsiones disponibles a la vez):

  meteocat   · la temperatura de la predicción municipal de Vielha, tal cual
               (sin bajar de cota: su altitud no se conoce y está a 0,7 km)
  cota       · el consenso COTA bajado a la cota de YN, el publicado (v1.1 de
               cota/consenso.py: media corregida de sesgo, mediana si discrepan)
  media      · la media de las dos: la forma más simple de meterla en COTA

Emparejamiento: para cada consulta a Meteocat y cada hora válida posterior,
la actualización de COTA más reciente generada como mucho `HOLGURA` después
de la consulta y no más de `ANTIGUEDAD_MAX` antes. Pasos de 3 h (los de COTA).

Se separa noche y día porque es justo donde difieren: en Salardú, COTA da
1–2,6 °C menos que Meteocat de noche y casi lo mismo de día (primera muestra,
2026-10-21). En el valle eso es la inversión térmica, que COTA no puede ver
con niveles de presión por encima del terreno (D-09, D-15).

Uso:
  .venv/bin/python -m medicion.verificacion_meteocat
  .venv/bin/python -m medicion.verificacion_meteocat --salida verificacion/resultado_meteocat.json
"""
from __future__ import annotations

import argparse
import gzip
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from cota import meteocat as M
from cota.consenso import temperatura_consenso
from cota.escritura import escribe_json
from medicion.validacion_descenso import _estadistica
from medicion.verificacion_consenso import (ARCHIVO, MODELOS, casos, lee_archivo,
                                            observaciones, temperaturas)
from pipeline.archiva_observado import CARPETA as OBSERVADO
from pipeline.export_prevision import _dt

RAIZ = Path(__file__).resolve().parent.parent
ARCHIVO_METEOCAT = RAIZ / "verificacion" / "meteocat"
SALIDA = RAIZ / "datos_cota" / "verificacion_meteocat.json"

HOLGURA = timedelta(hours=1)
ANTIGUEDAD_MAX = timedelta(hours=7)
PLAZOS = ((0, 24, "0-24 h"), (24, 48, "24-48 h"), (48, 73, "48-72 h"))
NOCHE_UTC = {21, 0, 3, 6}          # 22–07 h en Madrid en invierno
VARIANTES = ("meteocat", "cota", "media")
DIAS_PARA_DECIDIR = 30


def municipio_medible() -> M.Municipio:
    return next(m for m in M.MUNICIPIOS if m.xema)


def previsiones_meteocat(carpeta: Path, ahora: datetime) -> list[dict]:
    """[{consultado_en, valida, meteocat}] de las horas ya pasadas, cada 3 h."""
    fuera = []
    for f in sorted(carpeta.glob("*/*/*.json.gz")):
        reg = json.loads(gzip.decompress(f.read_bytes()))
        c = _dt(reg["consultado_en"])
        for t_iso, v in M.series(reg["respuesta"]).items():
            t = _dt(t_iso)
            if t <= c or t > ahora or t.hour % 3 or v.get("temp") is None:
                continue
            fuera.append({"consultado_en": reg["consultado_en"],
                          "valida": t.strftime("%Y-%m-%dT%H:%M"), "meteocat": v["temp"],
                          "plazo_h": round((t - c).total_seconds() / 3600, 1)})
    return fuera


def cota_por_valida(registros: list[dict], ahora: datetime, estacion: str) -> dict:
    """{valida 'AAAA-MM-DDTHH:MM': [(generado_en, consenso publicado)]}"""
    fuera: dict[str, list] = {}
    for c in casos(registros, ahora):
        if c["estacion"] != estacion:
            continue
        t = temperatura_consenso({m: c[m] for m in MODELOS})
        fuera.setdefault(c["valida"][:16], []).append((_dt(c["generado_en"]), round(t, 2)))
    return fuera


def empareja(met: list[dict], cota: dict, obs: dict[str, float]) -> list[dict]:
    fuera = []
    for m in met:
        medido = obs.get(m["valida"])
        if medido is None:
            continue
        c = _dt(m["consultado_en"])
        candidatas = [(g, v) for g, v in cota.get(m["valida"], [])
                      if c - ANTIGUEDAD_MAX <= g <= c + HOLGURA]
        if not candidatas:
            continue
        _, v_cota = max(candidatas)
        caso = {**m, "cota": v_cota, "media": round((m["meteocat"] + v_cota) / 2, 2),
                "observado_c": medido,
                "noche": int(m["valida"][11:13]) in NOCHE_UTC}
        for v in VARIANTES:
            caso[f"error_{v}"] = round(caso[v] - medido, 2)
        fuera.append(caso)
    return fuera


def _bloque(sub: list[dict]) -> dict:
    if not sub:
        return {"n": 0}
    r = {v: _estadistica([c[f"error_{v}"] for c in sub]) for v in VARIANTES}
    r["gana_meteocat"] = sum(abs(c["error_meteocat"]) < abs(c["error_cota"]) for c in sub)
    r["gana_cota"] = sum(abs(c["error_cota"]) < abs(c["error_meteocat"]) for c in sub)
    return r


def resume(cs: list[dict]) -> dict:
    if not cs:
        return {"casos": 0, "error": "todavía no hay casos con observación"}
    dias = sorted({c["valida"][:10] for c in cs})
    return {
        "casos": len(cs), "dias": len(dias), "desde": dias[0], "hasta": dias[-1],
        "suficiente_para_decidir": len(dias) >= DIAS_PARA_DECIDIR,
        "global": _bloque(cs),
        "noche": _bloque([c for c in cs if c["noche"]]),
        "dia": _bloque([c for c in cs if not c["noche"]]),
        "por_plazo": {nom: _bloque([c for c in cs if a <= c["plazo_h"] < b])
                      for a, b, nom in PLAZOS},
    }


def informe(r: dict) -> str:
    if not r["casos"]:
        return "Meteocat frente a COTA en Vielha (YN): " + r["error"]
    lin = [f"Meteocat frente a COTA en Vielha (YN, 1.029 m): {r['casos']} casos, "
           f"{r['dias']} días ({r['desde']} → {r['hasta']})"
           + ("" if r["suficiente_para_decidir"] else
              f" · SEÑAL, no resultado: hacen falta {DIAS_PARA_DECIDIR} días")]
    for nombre in ("global", "noche", "dia", *r["por_plazo"]):
        b = r[nombre] if nombre in r else r["por_plazo"][nombre]
        if not b.get("n", 1):
            continue
        lin.append(f"  {nombre:8s} " + " · ".join(
            f"{v} MAE {b[v]['mae']:.2f} sesgo {b[v]['sesgo']:+.2f}" for v in VARIANTES)
            + f" · gana Meteocat {b['gana_meteocat']}, COTA {b['gana_cota']}")
    return "\n".join(lin)


def main() -> None:
    ap = argparse.ArgumentParser(description="Meteocat frente a COTA en Vielha")
    ap.add_argument("--archivo", type=Path, default=ARCHIVO)
    ap.add_argument("--meteocat", type=Path, default=ARCHIVO_METEOCAT)
    ap.add_argument("--observado", type=Path, default=OBSERVADO)
    ap.add_argument("--salida", type=Path, default=SALIDA)
    args = ap.parse_args()

    mun = municipio_medible()
    ahora = datetime.now(timezone.utc)
    met = previsiones_meteocat(args.meteocat / mun.codigo, ahora)
    print(f"Meteocat {mun.nombre}: {len(met)} horas previstas ya pasadas")
    r = resume([])
    if met:
        cota = cota_por_valida(lee_archivo(args.archivo), ahora, mun.xema)
        desde = min(m["valida"] for m in met)[:10]
        hasta = (ahora + timedelta(days=1)).date().isoformat()
        obs = temperaturas(observaciones({mun.xema}, desde, hasta, args.observado))
        r = resume(empareja(met, cota, obs.get(mun.xema, {})))
    r.update({"generado_en": ahora.isoformat(timespec="seconds").replace("+00:00", "Z"),
              "municipio": mun.codigo, "estacion": mun.xema,
              "nota": ("Temperatura de Meteocat sin alterar; COTA, el consenso publicado "
                       "bajada a la cota de YN. Datos de Meteocat: sólo uso "
                       "interno, no se publican desde aquí.")})
    print(informe(r))
    escribe_json(args.salida, r, indent=1)
    print(f"Resultado en {args.salida}")


if __name__ == "__main__":
    main()
