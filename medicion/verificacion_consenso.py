#!/usr/bin/env python3
"""Verificación del consenso COTA contra el termómetro, con el archivo propio.

Es el paso 4 del roadmap y lo que deciden D-07, D-11 y D-12. §5.5 dejó una
primera señal con 28 casos (ICON-EU mejor que GFS; la media simple, peor que
ICON-EU solo) y una conclusión: hay que acumular pasadas. Este script mide
sobre lo que acumula `pipeline/archiva_verificacion.py` en cada actualización.

Mide la temperatura en la cota de cada termómetro de la XEMA, con el MISMO
descenso que la previsión publicada (`export_prevision.publicado`), y compara
en los mismos casos:

  gfs_0p25, ifs_oper_0p25, icon_eu   · cada modelo solo
  cota_publicada · el consenso COTA tal como se publica desde la v1.1 de
                   cota/consenso.py (media corregida de sesgo; mediana si
                   discrepan). Ojo: los sesgos se midieron con este mismo
                   archivo hasta el 14-nov-2026; desde ahí, cada día nuevo
                   está fuera de la muestra que los fijó
  cota_mediana   · el consenso de la v1.0 (mediana), para seguir comparando
  media_simple   · la media de los tres, sin pesos
  cota_sin_aire_libre · el consenso con el descenso de antes de la v1.3 (sin
                   mezclar con el aire libre en las cimas), para seguir
                   midiendo si la mezcla gana

Sólo cuentan los casos que los TRES modelos cubren en un paso publicado (cada
3 h) y posteriores a la actualización que los publicó: interpolar en el tiempo añadiría un error que no es de ningún modelo.
Una misma combinación de pasadas que aparece en varias actualizaciones cuenta
una sola vez.

Horizonte largo (días 4–14 de la web): desde 120 h no hay ICON-EU, así que se
mide aparte con los casos que tienen GFS e IFS, por plazo hasta 348 h
(`largo` en el resultado). Hasta que haya datos, la «Tendencia» no tiene
precisión que afirmar.

Además del error global, por plazo de previsión (lo que el esquiador ve hoy,
mañana y pasado), por termómetro y por acuerdo entre modelos: la web dice
«coinciden / discrepan algo / discrepan», y esto mide si el error de verdad
crece cuando lo dice. Y la correlación de errores entre modelos, que es lo que
decide si mezclar aporta.

Lo que NO se puede medir aún con esto, y conviene saberlo: D-15 (gradiente
sólo con niveles por encima del terreno del modelo). Con 925/900/850/700 hPa,
por encima de la orografía de los tres modelos en Baqueira (1.865–2.306 m)
queda SÓLO 700 hPa: con un nivel no hay gradiente. Hace falta ingerir 600 o
500 hPa.

Uso:
  .venv/bin/python -m medicion.verificacion_consenso
  .venv/bin/python -m medicion.verificacion_consenso --archivo verificacion/archivo \\
      --salida verificacion/resultado.json
"""
from __future__ import annotations

import argparse
import gzip
import json
import statistics
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from cota.consenso import acuerdo_temperatura, incertidumbre_consenso, temperatura_consenso
from cota.descenso import gradiente_local, temperatura_en_cota
from cota.escritura import escribe_json
from medicion.acierto import (anade_observacion, informe_acierto, resume_acierto,
                              resumen_web)
from medicion.obs_xema import ESTACIONES, a_tabla, descarga_estacion
from pipeline.archiva_observado import CARPETA as OBSERVADO, tablas_archivadas, tramos
from medicion.validacion_descenso import _estadistica
from pipeline.export_prevision import _dt, publicado

RAIZ = Path(__file__).resolve().parent.parent
ARCHIVO = RAIZ / "verificacion" / "archivo"
SALIDA = RAIZ / "datos_cota" / "verificacion_consenso.json"

MODELOS = ("gfs_0p25", "ifs_oper_0p25", "icon_eu")
VARIANTES = MODELOS + ("cota_publicada", "cota_mediana", "media_simple", "cota_sin_aire_libre")
PLAZOS = ((0, 24, "0-24 h"), (24, 48, "24-48 h"), (48, 79, "48-78 h"),
          (79, 121, "78-120 h"))

# Horizonte largo (días 4–14 de la web). Desde 120 h no hay ICON-EU: el
# consenso publicado es la mediana de GFS e IFS, que con dos es su media. Se
# mide aparte, en los casos que tienen esos dos, para saber cuánto vale la
# «Tendencia» antes de afirmar nada de ella.
MODELOS_LARGO = ("gfs_0p25", "ifs_oper_0p25")
VARIANTES_LARGO = MODELOS_LARGO + ("cota_publicada", "cota_mediana")
PLAZOS_LARGO = ((0, 72, "0-72 h"), (72, 120, "72-120 h"), (120, 168, "120-168 h"),
                (168, 240, "168-240 h"), (240, 349, "240-348 h"))

# Por debajo de esto el resultado se publica igual, pero rotulado: con pocos
# días un único episodio (una inversión, un frente) decide el promedio.
DIAS_PARA_DECIDIR = 30


def lee_archivo(carpeta: Path) -> list[dict]:
    return [json.loads(gzip.decompress(f.read_bytes()))
            for f in sorted(carpeta.rglob("*.json.gz"))]


def casos(registros: list[dict], ahora: datetime,
          modelos: tuple[str, ...] = MODELOS) -> list[dict]:
    """Un caso = (combinación de pasadas, termómetro, instante) con todos los
    `modelos` en un paso publicado, ya bajados a la cota del termómetro."""
    vistos, fuera = set(), []
    for reg in registros:
        gen = _dt(reg["generado_en"])
        pasadas = tuple(sorted(reg["pasadas"].items()))
        for codigo, p in reg["puntos"].items():
            mods = p["modelos"]
            if not all(m in mods for m in modelos):
                continue
            comunes = set.intersection(*(set(mods[m]) for m in modelos))
            for valida in sorted(comunes):
                t = _dt(valida)
                # Lo futuro no tiene observación todavía, y lo que ya había
                # pasado al publicar no fue previsión para nadie.
                if t > ahora or t < gen:
                    continue
                clave = (pasadas, codigo, valida)
                if clave in vistos:
                    continue
                pub = {m: publicado(mods[m][valida], p["altitud_m"]) for m in modelos}
                temps = {m: pub[m]["temperatura"] for m in modelos}
                if any(v is None for v in temps.values()):
                    continue
                solo = [_solo_descenso(mods[m][valida], p["altitud_m"]) for m in modelos]
                vistos.add(clave)
                fuera.append({
                    "generado_en": reg["generado_en"], "valida": valida,
                    "estacion": codigo, "altitud_m": p["altitud_m"],
                    "plazo_h": round((t - gen).total_seconds() / 3600, 1),
                    **{m: round(v, 2) for m, v in temps.items()},
                    "cota_sin_aire_libre": round(statistics.median(solo), 2),
                    **_viento_y_precip(mods, pub, valida, t, modelos),
                })
    return fuera


def _solo_descenso(reg: dict, altitud: float) -> float:
    """La temperatura del modelo bajada a la cota SIN la mezcla con el aire
    libre (descenso v1.2), para comparar."""
    t, _ = temperatura_en_cota(reg["temperatura_2m"], reg["altitud_modelo_m"],
                               altitud, gradiente_local(reg))
    return t


def _viento_y_precip(mods: dict, pub: dict, valida: str, t: datetime,
                     modelos: tuple[str, ...]) -> dict:
    """Viento y racha (km/h) y precipitación de las 3 h que acaban en `valida`,
    por modelo y su mediana (lo que publica la web). La intensidad de un paso
    es la media desde el paso anterior: sólo vale para (t − 3 h, t] si el
    paso anterior del modelo está justo 3 h antes; si no, no hay dato."""
    antes = (t - timedelta(hours=3)).strftime("%Y-%m-%dT%H:%M:%SZ")
    fuera = {}
    for m in modelos:
        fuera[f"viento_{m}"] = pub[m]["viento"]
        fuera[f"racha_{m}"] = pub[m]["rachas"]
        pr = pub[m]["precipitacion"]
        fuera[f"precip3h_{m}"] = (None if pr is None or antes not in mods[m]
                                  else round(pr * 3, 2))
    for var in ("viento", "racha", "precip3h"):
        vals = [fuera[f"{var}_{m}"] for m in modelos]
        fuera[f"{var}_cota_mediana"] = (None if any(v is None for v in vals)
                                        else round(statistics.median(vals), 2))
        # La media de los tres, sólo para medirla al lado (§5.14): en viento
        # los modelos difieren mucho y la mediana es casi siempre el IFS.
        fuera[f"{var}_media_simple"] = (None if any(v is None for v in vals)
                                        else round(statistics.fmean(vals), 2))
    return fuera


# Temperatura, precipitación y viento (media y racha) a las tres alturas de
# mástil que usa la XEMA: cada estación sólo publica la suya.
VARIABLES_OBS = {"32": "temp_c", "35": "precip_mm",
                 "30": "viento10_ms", "50": "racha10_ms",
                 "48": "viento6_ms", "53": "racha6_ms",
                 "46": "viento2_ms", "56": "racha2_ms"}


# Un día con al menos tantas temperaturas archivadas (de 48 semihorarias) se
# da por completo y no se vuelve a pedir al portal.
DIA_COMPLETO = 46


def observaciones(codigos: set[str], desde: str, hasta: str,
                  carpeta: Path = OBSERVADO) -> dict[str, dict[str, dict]]:
    """{codigo: {'AAAA-MM-DDTHH:MM' UTC: {variable: valor}}}. Primero el
    archivo propio (pipeline/archiva_observado.py); al portal sólo se piden
    los días que no están en él o están incompletos, que suelen ser hoy y
    ayer. Si el portal falla, se sigue con lo archivado."""
    d0, d1 = date.fromisoformat(desde), date.fromisoformat(hasta)
    archivadas = tablas_archivadas(sorted(codigos), d0, d1, carpeta)
    fuera = {}
    for codigo in sorted(codigos):
        tabla = dict(archivadas[codigo])
        faltan = []
        d = d0
        while d < d1:
            pref = d.isoformat()
            if sum(t.startswith(pref) and "temp_c" in r for t, r in tabla.items()) < DIA_COMPLETO:
                faltan.append(d)
            d += timedelta(days=1)
        del_portal = 0
        for a, b in tramos(faltan):
            try:
                nuevas = a_tabla(descarga_estacion(codigo, a.isoformat(), b.isoformat(), VARIABLES_OBS))
            except Exception as e:  # noqa: BLE001 - sin portal, lo archivado
                print(f"  ::warning::{codigo}: el portal de la XEMA no responde ({e}); sólo lo archivado")
                continue
            del_portal += len(nuevas)
            for t, fila in nuevas.items():
                tabla.setdefault(t, {}).update(fila)
        fuera[codigo] = dict(sorted(tabla.items()))
        n = lambda k: sum(k in r for r in fuera[codigo].values())
        print(f"  {codigo} {ESTACIONES[codigo]['nombre']:18s} "
              f"{n('temp_c'):5d} temperaturas {n('precip_mm'):5d} precipitaciones "
              f"({len(archivadas[codigo])} lecturas del archivo, {del_portal} del portal)")
        time.sleep(0.5 if faltan else 0)
    return fuera


def temperaturas(tablas: dict[str, dict[str, dict]]) -> dict[str, dict[str, float]]:
    return {codigo: {t: r["temp_c"] for t, r in tabla.items() if "temp_c" in r}
            for codigo, tabla in tablas.items()}


def con_observacion(cs: list[dict], obs: dict,
                    modelos: tuple[str, ...] = MODELOS) -> list[dict]:
    fuera = []
    for c in cs:
        medido = obs.get(c["estacion"], {}).get(c["valida"][:16])
        if medido is None:
            continue
        temps = [c[m] for m in modelos]
        c = {**c, "observado_c": medido,
             "cota_publicada": round(temperatura_consenso({m: c[m] for m in modelos}), 2),
             "cota_mediana": round(statistics.median(temps), 2),
             "media_simple": round(statistics.fmean(temps), 2),
             "acuerdo": acuerdo_temperatura(temps).nivel}
        for v in modelos + ("cota_publicada", "cota_mediana", "media_simple", "cota_sin_aire_libre"):
            if v in c:
                c[f"error_{v}"] = round(c[v] - medido, 2)
        fuera.append(c)
    return fuera


def _bloque(sub: list[dict]) -> dict:
    return {v: _estadistica([c[f"error_{v}"] for c in sub]) for v in VARIANTES}


def cobertura_banda(cs: list[dict]) -> dict:
    """Cuántas veces cae lo medido dentro de la banda que publica Modelos
    (`consenso.BANDA_MEDIDA`, medida para contenerlo dos de cada tres veces,
    §5.15). Los días posteriores al 28-nov son fuera de muestra."""
    def bloque(sub):
        dentro = [abs(c["error_cota_publicada"]) <= incertidumbre_consenso(
                      max(c[m] for m in MODELOS) - min(c[m] for m in MODELOS), c["plazo_h"])
                  for c in sub]
        return {"n": len(dentro),
                "cobertura_pct": round(100 * sum(dentro) / len(dentro), 1) if dentro else None}
    r = {"total": bloque(cs)}
    for a, b, nombre in PLAZOS:
        r[nombre] = bloque([c for c in cs if a <= c["plazo_h"] < b])
    r["desde_2026-11-29"] = bloque([c for c in cs if c["valida"][:10] >= "2026-11-29"])
    return r


def resume(cs: list[dict]) -> dict:
    if not cs:
        return {"casos": 0, "error": "todavía no hay casos con observación"}
    dias = sorted({c["valida"][:10] for c in cs})
    r = {
        "casos": len(cs),
        "dias": len(dias), "desde": dias[0], "hasta": dias[-1],
        "suficiente_para_decidir": len(dias) >= DIAS_PARA_DECIDIR,
        "global": _bloque(cs),
        "por_plazo": {}, "por_estacion": {}, "por_acuerdo": {},
    }
    for a, b, nombre in PLAZOS:
        sub = [c for c in cs if a <= c["plazo_h"] < b]
        if sub:
            r["por_plazo"][nombre] = _bloque(sub)
    for codigo in ESTACIONES:
        sub = [c for c in cs if c["estacion"] == codigo]
        if sub:
            r["por_estacion"][codigo] = {"nombre": ESTACIONES[codigo]["nombre"],
                                         "altitud_m": ESTACIONES[codigo]["alt"],
                                         **_bloque(sub)}
    for nivel in ("coinciden", "discrepan_algo", "discrepan"):
        sub = [c for c in cs if c["acuerdo"] == nivel]
        if sub:
            r["por_acuerdo"][nivel] = _estadistica([c["error_cota_mediana"] for c in sub])

    r["banda"] = cobertura_banda(cs)

    correl = {}
    for i, a in enumerate(MODELOS):
        for b in MODELOS[i + 1:]:
            try:
                k = statistics.correlation([c[f"error_{a}"] for c in cs],
                                           [c[f"error_{b}"] for c in cs])
                correl[f"{a}~{b}"] = round(k, 3)
            except (statistics.StatisticsError, ValueError):
                correl[f"{a}~{b}"] = None
    r["correlacion_de_errores"] = correl

    g = r["global"]
    mejor = min(MODELOS, key=lambda m: g[m]["mae"])
    r["lectura"] = {
        "mejor_modelo_solo": mejor,
        "cota_frente_al_mejor_solo_c": round(g[mejor]["mae"] - g["cota_publicada"]["mae"], 2),
        "publicada_frente_a_mediana_c": round(g["cota_mediana"]["mae"] - g["cota_publicada"]["mae"], 2),
        "mediana_frente_a_media_c": round(g["media_simple"]["mae"] - g["cota_mediana"]["mae"], 2),
        "sesgo_gfs_c": g["gfs_0p25"]["sesgo"],
        "aire_libre_frente_a_descenso_solo_c": round(
            g["cota_sin_aire_libre"]["mae"] - g["cota_mediana"]["mae"], 2),
    }
    return r


def resume_largo(cs: list[dict]) -> dict:
    """Error de GFS, IFS y su mediana por plazo, hasta 348 h."""
    if not cs:
        return {"casos": 0, "error": "todavía no hay casos con observación"}
    dias = sorted({c["valida"][:10] for c in cs})
    r = {"casos": len(cs), "dias": len(dias), "desde": dias[0], "hasta": dias[-1],
         "suficiente_para_decidir": len(dias) >= DIAS_PARA_DECIDIR,
         "modelos": list(MODELOS_LARGO), "por_plazo": {}}
    for a, b, nombre in PLAZOS_LARGO:
        sub = [c for c in cs if a <= c["plazo_h"] < b]
        if sub:
            r["por_plazo"][nombre] = {v: _estadistica([c[f"error_{v}"] for c in sub])
                                      for v in VARIANTES_LARGO}
    return r


def informe_largo(r: dict) -> str:
    if not r.get("casos"):
        return f"Horizonte largo (GFS + IFS): SIN RESULTADO: {r.get('error')}"
    L = [f"Horizonte largo (GFS + IFS): {r['casos']} casos · {r['dias']} días"]
    if not r["suficiente_para_decidir"]:
        L.append(f"(SEÑAL, no decisión: hacen falta {DIAS_PARA_DECIDIR} días)")
    L.append("MAE por plazo     " + "  ".join(f"{v[:8]:>8s}" for v in VARIANTES_LARGO))
    for nombre, b in r["por_plazo"].items():
        L.append(f"  {nombre:15s} " + "  ".join(f"{b[v]['mae']:8.2f}" for v in VARIANTES_LARGO)
                 + f"   (n={b['cota_mediana']['n']})")
    return "\n".join(L)


def informe(r: dict) -> str:
    if not r.get("casos"):
        return f"SIN RESULTADO: {r.get('error')}"
    L = [f"{r['casos']} casos · {r['dias']} días ({r['desde']} → {r['hasta']})"]
    if not r["suficiente_para_decidir"]:
        L.append(f"(SEÑAL, no decisión: hacen falta {DIAS_PARA_DECIDIR} días)")
    L.append(f"\n{'':15s} {'sesgo':>7s} {'MAE':>6s} {'RMSE':>6s}")
    for v in VARIANTES:
        e = r["global"][v]
        L.append(f"  {v:13s} {e['sesgo']:7.2f} {e['mae']:6.2f} {e['rmse']:6.2f}")
    le = r["lectura"]
    L.append(f"\n  COTA (publicada) frente al mejor modelo solo ({le['mejor_modelo_solo']}): "
             f"{le['cota_frente_al_mejor_solo_c']:+.2f} °C "
             f"{'← COTA gana' if le['cota_frente_al_mejor_solo_c'] > 0 else '← COTA NO gana'}")
    L.append(f"  Mediana frente a media simple: {le['mediana_frente_a_media_c']:+.2f} °C")
    L.append(f"  Mezcla con el aire libre frente al descenso solo: "
             f"{le['aire_libre_frente_a_descenso_solo_c']:+.2f} °C "
             f"{'← la mezcla gana' if le['aire_libre_frente_a_descenso_solo_c'] > 0 else '← la mezcla NO gana'}")
    L.append(f"  Correlación de errores: {r['correlacion_de_errores']}")
    L.append("\nMAE por plazo     " + "  ".join(f"{v[:8]:>8s}" for v in VARIANTES))
    for nombre, b in r["por_plazo"].items():
        L.append(f"  {nombre:15s} " + "  ".join(f"{b[v]['mae']:8.2f}" for v in VARIANTES)
                 + f"   (n={b['cota_mediana']['n']})")
    L.append("\nError de COTA según lo que la web dice del acuerdo entre modelos:")
    for nivel, e in r["por_acuerdo"].items():
        L.append(f"  {nivel:15s} MAE {e['mae']:.2f}  (n={e['n']})")
    bd = r.get("banda", {})
    L.append("\nBanda de Modelos (medida para el 68 %): lo medido cae dentro el "
             + "  ".join(f"{k} {v['cobertura_pct']} %" for k, v in bd.items() if v.get("n")))
    L.append("\nMAE por termómetro")
    for codigo, e in sorted(r["por_estacion"].items(), key=lambda kv: -kv[1]["altitud_m"]):
        L.append(f"  {codigo:3s} {e['nombre'][:16]:16s} {e['altitud_m']:5.0f} m  " +
                 "  ".join(f"{e[v]['mae']:6.2f}" for v in VARIANTES))
    return "\n".join(L)


def main() -> None:
    ap = argparse.ArgumentParser(description="Verificación del consenso COTA")
    ap.add_argument("--archivo", type=Path, default=ARCHIVO)
    ap.add_argument("--salida", type=Path, default=SALIDA)
    ap.add_argument("--observado", type=Path, default=OBSERVADO,
                    help="archivo propio de la XEMA (pipeline/archiva_observado.py)")
    ap.add_argument("--web", type=Path, default=None,
                    help="además, el resumen de acierto para la web (web/datos/acierto.json)")
    args = ap.parse_args()

    registros = lee_archivo(args.archivo)
    print(f"Archivo: {len(registros)} actualizaciones en {args.archivo}")
    ahora = datetime.now(timezone.utc)
    cs = casos(registros, ahora)
    cl = casos(registros, ahora, MODELOS_LARGO)
    print(f"Casos con los tres modelos y ya pasados: {len(cs)}")
    print(f"Casos con GFS e IFS (horizonte largo): {len(cl)}")
    if not cl:
        r, rl = resume([]), resume_largo([])
    else:
        # los casos de tres modelos son un subconjunto de los de GFS e IFS
        desde = min(c["valida"] for c in cl)[:10]
        hasta = (ahora + timedelta(days=1)).date().isoformat()
        print(f"Observación XEMA de {desde} a {hasta}")
        tablas = observaciones({c["estacion"] for c in cl}, desde, hasta, args.observado)
        obs = temperaturas(tablas)
        vs = con_observacion(cs, obs)
        r = resume(vs)
        if vs:
            r["acierto"] = resume_acierto(anade_observacion(vs, tablas), MODELOS, PLAZOS)
        rl = resume_largo(con_observacion(cl, obs, MODELOS_LARGO))
    r["largo"] = rl
    print()
    print(informe(r))
    if "acierto" in r:
        print()
        print(informe_acierto(r["acierto"]))
    print()
    print(informe_largo(rl))
    r["generado_en"] = ahora.isoformat(timespec="seconds").replace("+00:00", "Z")
    escribe_json(args.salida, r, indent=1)
    if args.web:
        escribe_json(args.web, {**resumen_web(r, DIAS_PARA_DECIDIR),
                                "generado_en": r["generado_en"]}, indent=1)
        print(f"Resumen para la web en {args.web}")
    print(f"\nResultado en {args.salida}")


if __name__ == "__main__":
    main()
