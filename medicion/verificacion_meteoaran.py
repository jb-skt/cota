#!/usr/bin/env python3
"""Cota de nieve: MeteoAran frente a COTA, con el archivo propio.

La cota de nieve es lo más débil de COTA: la XEMA no permite medirla
(COTA_MOUNTAIN_MODEL §5.6) y COTA la fija por convención, isocero − 200 m.
MeteoAran (D-24) la escribe a mano cada día. Esto NO mide quién acierta
(nadie observa la cota de nieve en la Val d'Aran): mide **cuánto se apartan**
las dos, día a día, para saber si la convención de COTA va sistemáticamente
alta o baja frente al criterio de un predictor local.

Emparejamiento, para cada previsión de MeteoAran (fecha de emisión E) y cada
día d en el que su texto da la cota en metros:
  MeteoAran  · el punto medio entre la cifra más baja y la más alta del día
               («de 2.500 hacia 1.900» → 2.200), y el rango
  COTA       · de la actualización de COTA del mismo día E más reciente antes
               de las 12 UTC (la que estaba publicada esa mañana; si no hay,
               la primera de E): isocero − 200 m en Bonaigua (Z1, dentro de la
               estación), mediana de los modelos que lo publican (GFS e
               ICON-EU; el IFS abierto no da isocero), en cada paso de 6 a 18
               UTC del día d; se da la mediana y el rango del día

Y una comprobación contra lo medido, indirecta pero independiente de las
dos. La XEMA no da la cota de nieve (§5.6), pero tiene siete estaciones de
1.029 a 2.519 m con termómetro y pluviómetro. En las medias horas de 6 a 18
UTC del día d con precipitación (≥ 0,1 mm), una estación a 0 °C o menos
recibe nieve, y una a +2 °C o más, lluvia (desde +1,5 °C no se acumuló nieve
en ningún episodio medido, §5.6; entre 0 y 2 °C no se decide). Así se acota
la cota de nieve observada: por encima de la estación más alta con lluvia y
por debajo de la más baja con nieve. Cada estimación (MeteoAran, COTA) es
«compatible» si cae dentro de esa horquilla, con 100 m de margen.

Uso:
  .venv/bin/python -m medicion.verificacion_meteoaran
  .venv/bin/python -m medicion.verificacion_meteoaran --salida verificacion/resultado_meteoaran.json \
      --web web/datos/meteoaran.json      # añade el resumen («acuerdo») a lo que pinta Modelos
"""
from __future__ import annotations

import argparse
import gzip
import json
import statistics
from datetime import datetime, timezone
from pathlib import Path

from cota import meteoaran as M
from cota.escritura import escribe_json
from medicion.obs_xema import ESTACIONES
from pipeline.archiva_observado import CARPETA as OBSERVADO, tablas_archivadas
from medicion.verificacion_consenso import ARCHIVO, lee_archivo
from pipeline.export_prevision import _dt
from pipeline.meteoaran import ARCHIVO as ARCHIVO_MA

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / "datos_cota" / "verificacion_meteoaran.json"
PUNTO = "Z1"
HORAS_UTC = range(6, 19)
PRECIP_MIN_MM = 0.1         # media hora con precipitación
NIEVE_HASTA_C = 0.0         # con precipitación, nieve segura
LLUVIA_DESDE_C = 2.0        # con precipitación, lluvia (no acumula desde +1,5, §5.6)
MARGEN_M = 100


def horquilla_observada(tablas: dict, fecha: str) -> dict | None:
    """Entre qué alturas estuvo la cota de nieve ese día según la XEMA:
    {lluvia_hasta_m, nieve_desde_m, estaciones}. None si ninguna estación
    precipitó con una fase clara."""
    fases = {}
    for codigo, tabla in tablas.items():
        votos = {"nieve": 0, "lluvia": 0}
        for marca, fila in tabla.items():
            if marca[:10] != fecha or int(marca[11:13]) not in HORAS_UTC:
                continue
            p, t = fila.get("precip_mm"), fila.get("temp_c")
            if p is None or t is None or p < PRECIP_MIN_MM:
                continue
            if t <= NIEVE_HASTA_C:
                votos["nieve"] += 1
            elif t >= LLUVIA_DESDE_C:
                votos["lluvia"] += 1
        if max(votos.values()) >= 2:
            fases[codigo] = max(votos, key=votos.get)
    if not fases:
        return None
    alt = lambda c: ESTACIONES[c]["alt"]
    lluvia = [alt(c) for c, f in fases.items() if f == "lluvia"]
    nieve = [alt(c) for c, f in fases.items() if f == "nieve"]
    return {"lluvia_hasta_m": max(lluvia) if lluvia else None,
            "nieve_desde_m": min(nieve) if nieve else None,
            "estaciones": {c: f"{f} ({alt(c)} m)" for c, f in sorted(fases.items(), key=lambda kv: alt(kv[0]))}}


def compatible(cota_m: float, h: dict | None) -> bool | None:
    """¿Cabe la cota de nieve estimada en la horquilla observada?"""
    if h is None or (h["lluvia_hasta_m"] is None and h["nieve_desde_m"] is None):
        return None
    if h["lluvia_hasta_m"] is not None and cota_m < h["lluvia_hasta_m"] - MARGEN_M:
        return False          # dice nieve donde llovía
    if h["nieve_desde_m"] is not None and cota_m > h["nieve_desde_m"] + MARGEN_M:
        return False          # dice lluvia donde nevaba
    return True


def previsiones(carpeta: Path = ARCHIVO_MA) -> list[dict]:
    return [json.loads(gzip.decompress(f.read_bytes()))["prevision"]
            for f in sorted(carpeta.rglob("*.json.gz"))]


def actualizacion_de(registros: list[dict], emitida: str) -> dict | None:
    del_dia = sorted((r for r in registros if r["generado_en"][:10] == emitida),
                     key=lambda r: r["generado_en"])
    if not del_dia:
        return None
    manana = [r for r in del_dia if int(r["generado_en"][11:13]) < 12]
    return manana[-1] if manana else del_dia[0]


def cota_dia(reg: dict, fecha: str) -> dict | None:
    mods = reg["puntos"].get(PUNTO, {}).get("modelos", {})
    por_paso: dict[str, list[float]] = {}
    for pasos in mods.values():
        for valida, v in pasos.items():
            if valida[:10] == fecha and int(valida[11:13]) in HORAS_UTC \
                    and v.get("nivel_congelacion") is not None:
                por_paso.setdefault(valida, []).append(v["nivel_congelacion"])
    vals = [M.cota_nieve_cota(statistics.median(v)) for v in por_paso.values()]
    if not vals:
        return None
    return {"mediana": round(statistics.median(vals)), "min": round(min(vals)),
            "max": round(max(vals)), "pasos": len(vals)}


def casos(prevs: list[dict], registros: list[dict], tablas: dict | None = None) -> list[dict]:
    fuera = []
    for p in prevs:
        reg = actualizacion_de(registros, p["emitida"])
        if reg is None:
            continue
        for k, d in enumerate(p["dias"]):
            if not d["fecha"] or not d["cota_nieve"]:
                continue
            c = cota_dia(reg, d["fecha"])
            if c is None:
                continue
            lo = min(x["min"] for x in d["cota_nieve"])
            hi = max(x["max"] for x in d["cota_nieve"])
            ma = (lo + hi) / 2
            h = horquilla_observada(tablas, d["fecha"]) if tablas else None
            fuera.append({"emitida": p["emitida"], "fecha": d["fecha"],
                          "observado": h,
                          "compatible_meteoaran": compatible(ma, h),
                          "compatible_cota": compatible(c["mediana"], h),
                          "dia_de_prevision": (_dt(d["fecha"] + "T00:00:00Z") - _dt(p["emitida"] + "T00:00:00Z")).days + 1,
                          "meteoaran": {"min": lo, "max": hi, "medio": ma,
                                        "frases": [x["frase"] for x in d["cota_nieve"]]},
                          "cota": c, "cota_generada_en": reg["generado_en"],
                          "diferencia_m": round(c["mediana"] - ma),
                          "dentro_del_rango_cota": c["min"] - 100 <= ma <= c["max"] + 100})
    return fuera


def _compatibles(cs: list[dict]) -> dict:
    con = [c for c in cs if c.get("compatible_cota") is not None]
    if not con:
        return {"n": 0}
    return {"n": len(con), "dias": len({c["fecha"] for c in con}),
            "meteoaran_compatible_pct": round(100 * sum(c["compatible_meteoaran"] for c in con) / len(con)),
            "cota_compatible_pct": round(100 * sum(c["compatible_cota"] for c in con) / len(con)),
            "cota_dice_lluvia_donde_nevaba": sum(1 for c in con if not c["compatible_cota"]
                                                 and c["observado"]["nieve_desde_m"] is not None
                                                 and c["cota"]["mediana"] > c["observado"]["nieve_desde_m"] + MARGEN_M),
            "meteoaran_dice_lluvia_donde_nevaba": sum(1 for c in con if not c["compatible_meteoaran"]
                                                      and c["observado"]["nieve_desde_m"] is not None
                                                      and c["meteoaran"]["medio"] > c["observado"]["nieve_desde_m"] + MARGEN_M)}


def _resumen(cs: list[dict]) -> dict:
    if not cs:
        return {"n": 0}
    d = [c["diferencia_m"] for c in cs]
    return {"n": len(cs), "dias": len({c["fecha"] for c in cs}),
            "diferencia_media_m": round(statistics.fmean(d)),
            "diferencia_mediana_m": round(statistics.median(d)),
            "diferencia_absoluta_media_m": round(statistics.fmean(abs(x) for x in d)),
            "cota_mas_alta_pct": round(100 * sum(x > 0 for x in d) / len(d)),
            "meteoaran_dentro_del_rango_de_cota_pct": round(100 * sum(c["dentro_del_rango_cota"] for c in cs) / len(cs))}


def resume(cs: list[dict]) -> dict:
    return {"global": _resumen(cs),
            "contra_lo_medido": _compatibles(cs),
            "por_dia_de_prevision": {str(k): _resumen([c for c in cs if c["dia_de_prevision"] == k])
                                     for k in sorted({c["dia_de_prevision"] for c in cs})},
            "casos": cs,
            "criterio": ("Diferencia = cota de nieve de COTA (isocero − 200 m en Bonaigua, mediana de "
                         "6 a 18 UTC) menos el punto medio de la de MeteoAran. Positiva: COTA la pone "
                         "más alta. «Dentro del rango»: el punto medio de MeteoAran cae entre la "
                         "mínima y la máxima de COTA ese día, con 100 m de margen. Mide acuerdo, no "
                         "acierto: nadie observa la cota de nieve.")}


def informe(r: dict) -> str:
    g = r["global"]
    if not g["n"]:
        return "Sin casos: no hay previsiones de MeteoAran con cota de nieve y COTA archivada el mismo día."
    L = [f"Cota de nieve, COTA frente a MeteoAran: {g['n']} casos, {g['dias']} días",
         f"  diferencia media {g['diferencia_media_m']:+d} m (mediana {g['diferencia_mediana_m']:+d}), "
         f"absoluta {g['diferencia_absoluta_media_m']} m; COTA más alta en el {g['cota_mas_alta_pct']} %; "
         f"MeteoAran dentro del rango de COTA en el {g['meteoaran_dentro_del_rango_de_cota_pct']} %"]
    for k, v in r["por_dia_de_prevision"].items():
        if v["n"]:
            L.append(f"  día {k}: n={v['n']}, diferencia media {v['diferencia_media_m']:+d} m, absoluta {v['diferencia_absoluta_media_m']} m")
    k = r["contra_lo_medido"]
    if k["n"]:
        L.append(f"  Contra la XEMA ({k['n']} casos, {k['dias']} días con fase clara): compatible MeteoAran "
                 f"{k['meteoaran_compatible_pct']} %, COTA {k['cota_compatible_pct']} %; dicen lluvia donde "
                 f"nevaba: COTA {k['cota_dice_lluvia_donde_nevaba']}, MeteoAran {k['meteoaran_dice_lluvia_donde_nevaba']}")
    for c in r["casos"]:
        h = c["observado"]
        L.append(f"      XEMA: {h['estaciones'] if h else 'sin precipitación con fase clara'}  "
                 f"→ MeteoAran {c['compatible_meteoaran']}, COTA {c['compatible_cota']}")
        L.append(f"    {c['emitida']} → {c['fecha']}  MeteoAran {c['meteoaran']['min']}–{c['meteoaran']['max']}  "
                 f"COTA {c['cota']['min']}–{c['cota']['max']} (mediana {c['cota']['mediana']})  {c['diferencia_m']:+d} m")
    return "\n".join(L)


def main() -> None:
    ap = argparse.ArgumentParser(description="Cota de nieve: MeteoAran frente a COTA")
    ap.add_argument("--archivo", type=Path, default=ARCHIVO)
    ap.add_argument("--meteoaran", type=Path, default=ARCHIVO_MA)
    ap.add_argument("--salida", type=Path, default=SALIDA)
    ap.add_argument("--observado", type=Path, default=OBSERVADO)
    ap.add_argument("--web", type=Path, default=None,
                    help="meteoaran.json de la web: se le añade el resumen como «acuerdo»")
    a = ap.parse_args()
    prevs = previsiones(a.meteoaran)
    fechas = sorted({d["fecha"] for p in prevs for d in p["dias"] if d["fecha"]})
    tablas = None
    if fechas:
        from datetime import date, timedelta
        tablas = tablas_archivadas([c for c, e in ESTACIONES.items() if e["estado"] != "desmantelada"],
                                   date.fromisoformat(fechas[0]),
                                   date.fromisoformat(fechas[-1]) + timedelta(days=1), a.observado)
    r = resume(casos(prevs, lee_archivo(a.archivo), tablas))
    r["generado_en"] = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    print(informe(r))
    escribe_json(a.salida, r, indent=1)
    print(f"\nResultado en {a.salida}")
    if a.web and a.web.exists():
        web = json.loads(a.web.read_text())
        if web.get("estado") == "ok":
            web["acuerdo"] = {"desde": min((c["fecha"] for c in r["casos"]), default=None),
                              "global": r["global"], "contra_lo_medido": r["contra_lo_medido"],
                              "criterio": r["criterio"]}
            escribe_json(a.web, web)
            print(f"Resumen añadido a {a.web}")


if __name__ == "__main__":
    main()
