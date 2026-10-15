#!/usr/bin/env python3
"""Validación del descenso por altitud contra observación real.

La pregunta que contesta, y es la única que importa: **¿descender la
temperatura a la cota real acerca la previsión a lo que de verdad se mide, o
sólo produce números distintos entre sí?**

Hasta ahora el descenso estaba justificado por física y verificado por
pruebas unitarias, pero no comparado con un termómetro. Esto lo compara.

Montaje
-------
Observación · red XEMA del Servei Meteorològic de Catalunya. Se consultan las
  ocho estaciones del entorno de Baqueira; en la ventana de octubre de 2026
  siete sirvieron temperatura, de Vielha-Elipòrt (1.029 m) a Espot (2.519 m):
  1.490 m de desnivel, que es el rango que el descenso tiene que resolver.
  Vielha (CU, 1.002 m) no publicó temperatura y queda fuera sola, sin
  excluirla a mano.
  Resolución semihoraria. Marcas temporales en UTC (COMPROBADO: el máximo de
  irradiancia cae a las 11:30–12:00 de la marca, y el mediodía solar en
  Bonaigua es a las 11:56 UTC; en hora local caería a las 12:30–13:00).

Modelo · NOAA GFS 0,25°, que es lo que hay con histórico accesible (NOMADS
  conserva unos 9 días). Las ocho estaciones caben en dos o tres celdas, y el
  modelo cree que el terreno de esas celdas está entre 1.300 y 1.900 m: es
  justo la degeneración que el descenso corrige.

Se comparan DOS predicciones contra la MISMA observación:

  cruda       · `temperatura_2m` tal como la publica el modelo, que es la
                temperatura a 2 m sobre la orografía del modelo.
  descendida  · `temperatura_cota`, trasladada a la altitud real de la
                estación con el gradiente del perfil vertical del modelo.

Si el descenso funciona, el error absoluto medio de la segunda tiene que ser
menor. Si no lo es, el método está mal y hay que decirlo.

Tercera medida, independiente de las dos anteriores: las ocho estaciones
permiten AJUSTAR el gradiente térmico observado (temperatura frente a
altitud, mínimos cuadrados) en cada instante. Eso se compara con el gradiente
que el modelo deduce de sus niveles de presión. Es la comprobación directa de
la hipótesis central, sin pasar por el traslado.

Uso:
  .venv/bin/python -m medicion.validacion_descenso                 # ventana por defecto
  .venv/bin/python -m medicion.validacion_descenso --dias 9 --pasos 0,3,24
"""
from __future__ import annotations

import argparse
import json
import math
import statistics
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from cota.conectores.noaa_gfs import ConectorGFS
from cota.contrato import Ejecucion, ahora_utc
from cota.descenso import (gradiente_local, incertidumbre_total,
                           temperatura_en_cota)
from cota.http import Cliente
from medicion.obs_xema import ESTACIONES, a_tabla, descarga_estacion
from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
CACHE_HTTP = RAIZ / "datos_cota" / "cache_http"
CACHE_OBS = RAIZ / "cache" / "obs"
SALIDA = RAIZ / "datos_cota" / "validacion_descenso.json"

# Horas de modelo que se piden de cada pasada. 0 y 3 son análisis y muy corto
# plazo: ahí el error de previsión es mínimo y lo que queda es casi todo error
# de representación de la altitud, que es lo que se está midiendo. 24 se
# incluye para ver si la mejora sobrevive cuando el error de previsión manda.
PASOS = (0, 3, 24)


# ----------------------------------------------------------------- utilidades

def _mae(e: list[float]) -> float:
    return sum(abs(x) for x in e) / len(e)


def _rmse(e: list[float]) -> float:
    return math.sqrt(sum(x * x for x in e) / len(e))


def _estadistica(errores: list[float]) -> dict:
    """Sesgo, error absoluto medio y error cuadrático medio."""
    return {"n": len(errores),
            "sesgo": round(statistics.fmean(errores), 2),
            "mae": round(_mae(errores), 2),
            "rmse": round(_rmse(errores), 2)}


def _recta(xs: list[float], ys: list[float]) -> tuple[float, float] | None:
    """Mínimos cuadrados. Devuelve (pendiente, corte) o None si es degenerado."""
    n = len(xs)
    if n < 3:
        return None
    sx, sy = sum(xs), sum(ys)
    sxx = sum(x * x for x in xs)
    sxy = sum(x * y for x, y in zip(xs, ys))
    den = n * sxx - sx * sx
    if abs(den) < 1e-9:
        return None
    m = (n * sxy - sx * sy) / den
    return m, (sy - m * sx) / n


# ----------------------------------------------------------------- observación

def observaciones(desde: str, hasta: str) -> dict[str, dict[str, float]]:
    """{codigo: {marca UTC 'AAAA-MM-DDTHH:MM': temperatura}}"""
    CACHE_OBS.mkdir(exist_ok=True)
    fuera: dict[str, dict[str, float]] = {}
    for codigo, info in ESTACIONES.items():
        destino = CACHE_OBS / f"{codigo}_{desde}_{hasta}.json"
        if destino.exists():
            tabla = json.loads(destino.read_text())["datos"]
            origen = "cache"
        else:
            tabla = a_tabla(descarga_estacion(codigo, desde, hasta))
            escribe_json(destino,
                         {"estacion": codigo, **info, "desde": desde, "hasta": hasta,
                          "fuente": "Meteocat XEMA via datos abiertos de la Generalitat",
                          "datos": tabla}, marca=False)
            origen = "descargado"
            time.sleep(0.8)
        fuera[codigo] = {t: r["temp_c"] for t, r in tabla.items() if "temp_c" in r}
        print(f"  {codigo} {info['nombre']:18s} {info['alt']:5d} m  "
              f"{len(fuera[codigo]):5d} temperaturas ({origen})")
    return fuera


# --------------------------------------------------------------------- modelo

def previsiones_gfs(dias: int, pasos: tuple[int, ...]) -> dict:
    """{(run_iso, valid_iso, codigo): {variable: valor}} del GFS."""
    cliente = Cliente(cache_dir=CACHE_HTTP)
    conector = ConectorGFS(cliente)
    puntos = [(e["lat"], e["lon"]) for e in ESTACIONES.values()]
    por_coord = {(round(e["lat"], 5), round(e["lon"], 5)): c
                 for c, e in ESTACIONES.items()}

    ahora = datetime.now(timezone.utc)
    ultima = ahora.replace(minute=0, second=0, microsecond=0,
                           hour=(ahora.hour // 6) * 6) - timedelta(hours=6)
    pasadas = [ultima - timedelta(hours=6 * k) for k in range(dias * 4)]

    campos: dict = {}
    fallos = 0
    for rt in pasadas:
        ej = Ejecucion(provider_id="noaa", model_id="gfs_0p25", run_time_utc=rt,
                       descubierta_en_utc=ahora_utc(), resolucion_grados=0.25,
                       estado="completa")
        previsiones = conector.descarga_y_normaliza(ej, puntos, pasos)
        if not previsiones:
            fallos += 1
            print(f"  {rt:%Y-%m-%d %HZ}  sin datos")
            continue
        nuevos = 0
        for p in previsiones:
            codigo = por_coord.get((round(p.latitude, 5), round(p.longitude, 5)))
            if codigo is None or p.value is None:
                continue
            clave = (rt, p.valid_time_utc, codigo)
            campos.setdefault(clave, {})[p.variable] = p.value
            nuevos += 1
        print(f"  {rt:%Y-%m-%d %HZ}  {nuevos:4d} valores")
    if fallos:
        print(f"  ({fallos} pasadas sin datos: NOMADS sólo conserva ~9 días)")
    return campos


# ------------------------------------------------------------------ validación

def valida(campos: dict, obs: dict) -> dict:
    """Compara cruda y descendida contra la observación."""
    casos = []
    for (rt, valid, codigo), v in sorted(campos.items(), key=lambda kv: str(kv[0])):
        t2m = v.get("temperatura_2m")
        orog = v.get("altitud_modelo_m")
        if t2m is None or orog is None:
            continue
        marca = valid.strftime("%Y-%m-%dT%H:%M")
        medido = obs.get(codigo, {}).get(marca)
        if medido is None:
            continue
        alt = float(ESTACIONES[codigo]["alt"])
        grad = gradiente_local(v)
        t_cota, _ = temperatura_en_cota(t2m, orog, alt, grad)
        incert, incert_modelo, incert_traslado = incertidumbre_total(orog, alt, grad)
        casos.append({
            "pasada": rt.strftime("%Y-%m-%dT%H:%MZ"),
            "valida": marca + "Z",
            "horizonte_h": round((valid - rt).total_seconds() / 3600),
            "estacion": codigo,
            "altitud_real_m": alt,
            "altitud_modelo_m": round(orog, 1),
            "desnivel_corregido_m": round(alt - orog, 1),
            "observado_c": medido,
            "cruda_c": round(t2m, 2),
            "descendida_c": t_cota,
            "incertidumbre_c": incert,
            "incertidumbre_modelo_c": incert_modelo,
            "incertidumbre_traslado_c": incert_traslado,
            "gradiente_modelo_c_km": grad.valor_c_km,
            "gradiente_metodo": grad.metodo,
            "error_cruda": round(t2m - medido, 2),
            "error_descendida": round(t_cota - medido, 2),
        })

    if not casos:
        return {"casos": [], "error": "sin coincidencias entre modelo y observación"}

    def bloque(sub: list[dict]) -> dict:
        return {"cruda": _estadistica([c["error_cruda"] for c in sub]),
                "descendida": _estadistica([c["error_descendida"] for c in sub])}

    resultado = {"global": bloque(casos)}

    resultado["por_estacion"] = {}
    for codigo in ESTACIONES:
        sub = [c for c in casos if c["estacion"] == codigo]
        if sub:
            resultado["por_estacion"][codigo] = {
                "nombre": ESTACIONES[codigo]["nombre"],
                "altitud_real_m": ESTACIONES[codigo]["alt"],
                "altitud_modelo_m": round(statistics.fmean(
                    c["altitud_modelo_m"] for c in sub), 1),
                "desnivel_corregido_m": round(statistics.fmean(
                    c["desnivel_corregido_m"] for c in sub), 1),
                **bloque(sub)}

    resultado["por_horizonte"] = {}
    for h in sorted({c["horizonte_h"] for c in casos}):
        sub = [c for c in casos if c["horizonte_h"] == h]
        resultado["por_horizonte"][f"+{h}h"] = bloque(sub)

    # ¿Cuántas veces acerca y cuántas aleja? El promedio puede esconder que el
    # método ayude mucho en unos sitios y estropee en otros.
    mejora = [abs(c["error_cruda"]) - abs(c["error_descendida"]) for c in casos]
    resultado["acierto"] = {
        "casos": len(casos),
        "acerca": sum(1 for m in mejora if m > 0.05),
        "aleja": sum(1 for m in mejora if m < -0.05),
        "indiferente": sum(1 for m in mejora if abs(m) <= 0.05),
        "mejora_media_c": round(statistics.fmean(mejora), 2),
    }

    # ¿Cae la observación dentro de la incertidumbre declarada? Si el método
    # declara ±2 °C y falla 4 °C la mitad de las veces, la barra es mentira.
    dentro = sum(1 for c in casos
                 if abs(c["error_descendida"]) <= max(c["incertidumbre_c"], 0.01))
    resultado["cobertura_incertidumbre"] = {
        "dentro": dentro, "de": len(casos),
        "porcentaje": round(100.0 * dentro / len(casos), 1),
        "incertidumbre_media_c": round(statistics.fmean(
            c["incertidumbre_c"] for c in casos), 2)}

    resultado["gradiente"] = compara_gradiente(casos, obs)
    resultado["casos"] = casos
    return resultado


def compara_gradiente(casos: list[dict], obs: dict) -> dict:
    """Gradiente observado entre estaciones frente al del perfil del modelo.

    Es la comprobación directa de la hipótesis: el modelo deduce el gradiente
    de sus niveles de presión (900/850/700 hPa), que están muy por encima del
    terreno. Las ocho estaciones lo miden donde de verdad se esquía.
    """
    por_instante: dict[str, dict] = {}
    for c in casos:
        por_instante.setdefault(c["valida"], {})["modelo"] = c["gradiente_modelo_c_km"]

    pares = []
    for marca, reg in por_instante.items():
        t = marca[:-1]
        alts, temps = [], []
        for codigo, info in ESTACIONES.items():
            medido = obs.get(codigo, {}).get(t)
            if medido is not None:
                alts.append(float(info["alt"]))
                temps.append(medido)
        recta = _recta(alts, temps)
        if recta is None:
            continue
        pendiente, _ = recta
        observado = pendiente * 1000.0
        pares.append({"valida": marca, "estaciones": len(alts),
                      "observado_c_km": round(observado, 2),
                      "modelo_c_km": reg["modelo"],
                      "diferencia_c_km": round(reg["modelo"] - observado, 2)})

    if not pares:
        return {"pares": []}
    dif = [p["diferencia_c_km"] for p in pares]
    obs_v = [p["observado_c_km"] for p in pares]
    mod_v = [p["modelo_c_km"] for p in pares]
    inversiones_obs = sum(1 for v in obs_v if v > 0)
    inversiones_mod = sum(1 for v in mod_v if v > 0)
    # ¿Siguen el mismo ritmo? Correlación de Pearson.
    try:
        r = statistics.correlation(obs_v, mod_v)
    except (statistics.StatisticsError, ValueError):
        r = float("nan")
    return {
        "n": len(pares),
        "observado_medio_c_km": round(statistics.fmean(obs_v), 2),
        "modelo_medio_c_km": round(statistics.fmean(mod_v), 2),
        "sesgo_c_km": round(statistics.fmean(dif), 2),
        "mae_c_km": round(_mae(dif), 2),
        "correlacion": None if r != r else round(r, 3),
        "inversiones_observadas": inversiones_obs,
        "inversiones_en_el_modelo": inversiones_mod,
        "pares": pares,
    }


# ----------------------------------------------------------------------- salida

def informe(r: dict) -> str:
    if not r.get("casos"):
        return f"SIN RESULTADO: {r.get('error')}"
    L = []
    g = r["global"]
    L.append(f"Casos comparados: {g['cruda']['n']}\n")
    L.append(f"{'':14s} {'sesgo':>8s} {'MAE':>8s} {'RMSE':>8s}")
    for nombre in ("cruda", "descendida"):
        e = g[nombre]
        L.append(f"  {nombre:12s} {e['sesgo']:8.2f} {e['mae']:8.2f} {e['rmse']:8.2f}")
    mejora = g["cruda"]["mae"] - g["descendida"]["mae"]
    pct = 100.0 * mejora / g["cruda"]["mae"] if g["cruda"]["mae"] else 0.0
    L.append(f"\n  MAE: {mejora:+.2f} °C ({pct:+.1f} %)"
             f"  {'← mejora' if mejora > 0 else '← EMPEORA'}")

    a = r["acierto"]
    L.append(f"\nAcerca en {a['acerca']} casos, aleja en {a['aleja']}, "
             f"indiferente en {a['indiferente']} "
             f"(de {a['casos']}); mejora media {a['mejora_media_c']:+.2f} °C")
    c = r["cobertura_incertidumbre"]
    L.append(f"La observación cae dentro de la incertidumbre declarada "
             f"(±{c['incertidumbre_media_c']:.2f} °C de media) en "
             f"{c['dentro']} de {c['de']} casos ({c['porcentaje']} %)")

    L.append(f"\n{'est':4s} {'nombre':18s} {'real':>6s} {'modelo':>7s} "
             f"{'Δz':>7s} {'MAE cru':>8s} {'MAE des':>8s} {'gana':>7s}")
    for codigo, e in sorted(r["por_estacion"].items(),
                            key=lambda kv: -kv[1]["altitud_real_m"]):
        d = e["cruda"]["mae"] - e["descendida"]["mae"]
        L.append(f"{codigo:4s} {e['nombre'][:18]:18s} {e['altitud_real_m']:6.0f} "
                 f"{e['altitud_modelo_m']:7.0f} {e['desnivel_corregido_m']:+7.0f} "
                 f"{e['cruda']['mae']:8.2f} {e['descendida']['mae']:8.2f} "
                 f"{d:+7.2f}")

    L.append(f"\nPor horizonte de previsión:")
    L.append(f"  {'':6s} {'n':>5s} {'MAE cru':>8s} {'MAE des':>8s} {'gana':>7s}")
    for h, e in r["por_horizonte"].items():
        d = e["cruda"]["mae"] - e["descendida"]["mae"]
        L.append(f"  {h:6s} {e['cruda']['n']:5d} {e['cruda']['mae']:8.2f} "
                 f"{e['descendida']['mae']:8.2f} {d:+7.2f}")

    gr = r["gradiente"]
    if gr.get("n"):
        L.append(f"\nGradiente térmico ({gr['n']} instantes con 3+ estaciones):")
        L.append(f"  observado entre estaciones  {gr['observado_medio_c_km']:+.2f} °C/km")
        L.append(f"  del perfil del modelo       {gr['modelo_medio_c_km']:+.2f} °C/km")
        L.append(f"  sesgo {gr['sesgo_c_km']:+.2f} · MAE {gr['mae_c_km']:.2f} °C/km"
                 f" · correlación {gr['correlacion']}")
        L.append(f"  inversiones térmicas: {gr['inversiones_observadas']} observadas, "
                 f"{gr['inversiones_en_el_modelo']} vistas por el modelo")
    return "\n".join(L)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dias", type=int, default=9,
                    help="días de pasadas GFS hacia atrás (NOMADS conserva ~9)")
    ap.add_argument("--pasos", default=",".join(str(p) for p in PASOS))
    args = ap.parse_args()
    pasos = tuple(int(p) for p in args.pasos.split(","))

    hoy = datetime.now(timezone.utc).date()
    desde = (hoy - timedelta(days=args.dias + 2)).isoformat()
    hasta = (hoy + timedelta(days=1)).isoformat()

    print(f"Observación XEMA de {desde} a {hasta}")
    obs = observaciones(desde, hasta)
    print(f"\nPasadas GFS (últimos {args.dias} días, pasos {pasos})")
    campos = previsiones_gfs(args.dias, pasos)
    print(f"\nValidando…\n")
    r = valida(campos, obs)
    print(informe(r))
    SALIDA.parent.mkdir(exist_ok=True)
    escribe_json(SALIDA, r, indent=1)
    print(f"\nDetalle caso por caso en {SALIDA.relative_to(RAIZ)} "
          f"({SALIDA.stat().st_size/1024:.0f} KB)")


if __name__ == "__main__":
    main()
