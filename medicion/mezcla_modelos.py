#!/usr/bin/env python3
"""¿Mezclar modelos mejora de verdad? GFS + ICON-EU contra el termómetro.

Es el experimento de D-11. `comparativa_pipelines.py` midió que mezclar seis
modelos vale 0,89 °C de MAE y mejorar el descenso 0,53: **el conjunto vale
más que el método**. Esto comprueba si eso se cumple con los dos modelos que
COTA puede usar hoy con licencia de producción.

Se comparan contra la MISMA observación de la XEMA, en los mismos instantes y
los mismos puntos:

  gfs           · GFS 0,25° descendido con su propio perfil vertical.
  icon_eu       · ICON-EU 0,0625° (~7 km) descendido con el suyo.
  media         · la media simple de los dos.

**Media simple y no pesos ajustados, a propósito.** Ajustar pesos con la
misma muestra con que se mide sería sobreajustar, y con esta muestra —que es
pequeña, ver abajo— el resultado no significaría nada. La media no tiene
parámetros: si mejora, mejora.

LÍMITE DE LA MUESTRA, y hay que tenerlo delante al leer el resultado: el
servidor del DWD conserva sólo la última pasada de cada hora, así que **no hay
histórico de ICON-EU**. Mientras el GFS permitió validar nueve días hacia
atrás, aquí sólo se puede usar lo de hoy. El resultado es una PRIMERA SEÑAL,
no una validación; para eso hay que acumular pasadas día a día.

Coste: no hay recorte por área ni rangos de bytes, y cada campo es europeo.
Se bajan sólo los siete ficheros que la temperatura necesita (t_2m, y t y fi
en 900/850/700 hPa) más la orografía una vez, en lugar de los dieciocho que
baja el conector completo. Para eso se usan sus métodos internos: es un
script de medición, y no tiene sentido ampliar la interfaz del conector para
un experimento.

Uso:
  .venv/bin/python -m medicion.mezcla_modelos
  .venv/bin/python -m medicion.mezcla_modelos --pasadas 00,12 --pasos 0,3,6,9,12,15,18
"""
from __future__ import annotations

import argparse
import json
import math
import statistics
from datetime import datetime, timedelta, timezone
from pathlib import Path

from cota.conectores.dwd_icon_eu import NIVELES, ConectorICONEU, _altura_en_metros
from cota.contrato import kelvin_a_celsius
from cota.descenso import gradiente_local, temperatura_en_cota
from cota.http import Cliente
from medicion.obs_xema import ESTACIONES
from medicion.validacion_descenso import _estadistica, observaciones, previsiones_gfs
from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / "datos_cota" / "mezcla_modelos.json"
CACHE_HTTP = RAIZ / "datos_cota" / "cache_http"


def icon_eu(pasadas: list[int], pasos: list[int]) -> dict:
    """{(run, valid, codigo): {variable: valor}} de ICON-EU.

    Sólo los campos que la temperatura necesita. La orografía es invariante y
    se pide una vez por pasada.
    """
    cliente = Cliente(cache_dir=CACHE_HTTP)
    c = ConectorICONEU(cliente)
    hoy = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    salida: dict = {}

    for hora in pasadas:
        run = hoy.replace(hour=hora)
        if run > hoy:
            run -= timedelta(days=1)
        orog = c._orografia(run)
        if orog is None:
            print(f"  {run:%Y-%m-%d %HZ}  sin orografía: se omite la pasada",
                  flush=True)
            continue

        for paso in pasos:
            valid = run + timedelta(hours=paso)
            if valid > hoy:
                continue                 # no hay observación del futuro
            campos = {}
            t2m = c._campo(c._fichero_superficie(run, paso, "t_2m"))
            if t2m is None:
                continue
            campos["t_2m"] = t2m
            for nivel in NIVELES:
                for var, destino in (("t", f"temperatura_{nivel}hPa"),
                                     ("fi", f"altura_{nivel}hPa")):
                    campo = c._campo(c._fichero_nivel(run, paso, var, nivel))
                    if campo is not None:
                        campos[destino] = campo

            n = 0
            for codigo, info in ESTACIONES.items():
                if info["estado"] == "desmantelada":
                    continue
                lat, lon = info["lat"], info["lon"]

                def leer(campo):
                    from cota.conectores.base import celda_mas_cercana
                    idx, clat, clon = celda_mas_cercana(
                        lat, lon, campo["lat0"], campo["lon0"], campo["dlat"],
                        campo["dlon"], campo["ni"], campo["nj"],
                        lat_descendente=campo["lat_desc"])
                    if idx >= len(campo["valores"]):
                        return None, ""
                    return float(campo["valores"][idx]), campo.get("unidades", "")

                v, _ = leer(campos["t_2m"])
                z, uz = leer(orog)
                if v is None or z is None:
                    continue
                reg = {"temperatura_2m": kelvin_a_celsius(v),
                       "altitud_modelo_m": _altura_en_metros(z, uz)}
                for nivel in NIVELES:
                    ct = campos.get(f"temperatura_{nivel}hPa")
                    cf = campos.get(f"altura_{nivel}hPa")
                    if ct is not None:
                        vt, _ = leer(ct)
                        if vt is not None:
                            reg[f"temperatura_{nivel}hPa"] = kelvin_a_celsius(vt)
                    if cf is not None:
                        vf, uf = leer(cf)
                        if vf is not None:
                            reg[f"altura_{nivel}hPa"] = _altura_en_metros(vf, uf)
                salida[(run, valid, codigo)] = reg
                n += 1
            print(f"  {run:%Y-%m-%d %HZ} +{paso:02d}h  {n} puntos  "
                  f"({cliente.metricas.bytes / 1_048_576:.0f} MB acumulados)", flush=True)
    print(f"  red ICON-EU: {cliente.metricas.resumen()}")
    return salida


def _desciende(reg: dict, alt: float) -> float | None:
    t2m = reg.get("temperatura_2m")
    orog = reg.get("altitud_modelo_m")
    if t2m is None or orog is None:
        return None
    t, _ = temperatura_en_cota(t2m, orog, alt, gradiente_local(reg))
    return t


def compara(gfs: dict, icon: dict, obs: dict) -> dict:
    """Sólo instantes que los DOS modelos cubren y la XEMA midió."""
    # Las pasadas de los dos modelos no coinciden, así que se empareja por
    # instante de VALIDEZ y punto, que es lo que el usuario ve. Si hay varias
    # pasadas para el mismo instante se queda la más reciente: es lo que
    # haría el producto.
    def por_validez(campos):
        mejor = {}
        for (run, valid, codigo), reg in campos.items():
            clave = (valid, codigo)
            if clave not in mejor or run > mejor[clave][0]:
                mejor[clave] = (run, reg)
        return mejor

    g, i = por_validez(gfs), por_validez(icon)
    casos = []
    for clave in sorted(set(g) & set(i), key=lambda k: (str(k[0]), k[1])):
        valid, codigo = clave
        marca = valid.strftime("%Y-%m-%dT%H:%M")
        medido = obs.get(codigo, {}).get(marca)
        if medido is None:
            continue
        alt = float(ESTACIONES[codigo]["alt"])
        tg = _desciende(g[clave][1], alt)
        ti = _desciende(i[clave][1], alt)
        if tg is None or ti is None:
            continue
        media = round((tg + ti) / 2.0, 2)
        casos.append({
            "valida": marca + "Z", "estacion": codigo, "altitud_m": alt,
            "observado_c": medido,
            "gfs_c": tg, "icon_eu_c": ti, "media_c": media,
            "orografia_gfs_m": round(g[clave][1]["altitud_modelo_m"], 1),
            "orografia_icon_m": round(i[clave][1]["altitud_modelo_m"], 1),
            "error_gfs": round(tg - medido, 2),
            "error_icon_eu": round(ti - medido, 2),
            "error_media": round(media - medido, 2),
        })

    if not casos:
        return {"casos": [], "error": "sin instantes comunes a los dos modelos"}

    claves = {"gfs": "error_gfs", "icon_eu": "error_icon_eu",
              "media": "error_media"}

    def bloque(sub):
        return {n: _estadistica([c[k] for c in sub]) for n, k in claves.items()}

    r = {"global": bloque(casos)}
    r["por_estacion"] = {}
    for codigo in ESTACIONES:
        sub = [c for c in casos if c["estacion"] == codigo]
        if sub:
            r["por_estacion"][codigo] = {
                "nombre": ESTACIONES[codigo]["nombre"],
                "altitud_m": ESTACIONES[codigo]["alt"],
                "orografia_gfs_m": sub[0]["orografia_gfs_m"],
                "orografia_icon_m": sub[0]["orografia_icon_m"],
                **bloque(sub)}

    # ¿Cuánto se parecen los dos modelos? Si dijeran lo mismo, mezclar no
    # podría aportar nada: la ganancia de un conjunto viene de que sus
    # miembros se equivocan de formas DISTINTAS.
    dif = [c["icon_eu_c"] - c["gfs_c"] for c in casos]
    try:
        correl = statistics.correlation([c["error_gfs"] for c in casos],
                                        [c["error_icon_eu"] for c in casos])
    except (statistics.StatisticsError, ValueError):
        correl = float("nan")
    r["discrepancia"] = {
        "diferencia_media_c": round(statistics.fmean(dif), 2),
        "diferencia_absoluta_media_c": round(
            statistics.fmean(abs(d) for d in dif), 2),
        "desviacion_c": round(statistics.stdev(dif), 2) if len(dif) > 1 else None,
        "correlacion_de_errores": None if correl != correl else round(correl, 3),
    }
    r["casos"] = casos
    return r


def informe(r: dict) -> str:
    if not r.get("casos"):
        return f"SIN RESULTADO: {r.get('error')}"
    L = [f"Instantes comunes a los dos modelos: {len(r['casos'])}",
         "(PRIMERA SEÑAL, no validación: el DWD no guarda histórico)\n"]
    L.append(f"{'':12s} {'sesgo':>8s} {'MAE':>8s} {'RMSE':>8s}")
    for n in ("gfs", "icon_eu", "media"):
        e = r["global"][n]
        L.append(f"  {n:10s} {e['sesgo']:8.2f} {e['mae']:8.2f} {e['rmse']:8.2f}")
    mejor_solo = min(r["global"]["gfs"]["mae"], r["global"]["icon_eu"]["mae"])
    gana = mejor_solo - r["global"]["media"]["mae"]
    L.append(f"\n  La media frente al MEJOR de los dos por separado: "
             f"{gana:+.2f} °C  {'← mezclar GANA' if gana > 0 else '← mezclar NO aporta'}")

    d = r["discrepancia"]
    L.append(f"\n¿Se parecen los dos modelos? ICON-EU menos GFS: "
             f"{d['diferencia_media_c']:+.2f} °C de media, "
             f"{d['diferencia_absoluta_media_c']:.2f} en valor absoluto, "
             f"desviación {d['desviacion_c']}")
    L.append(f"  correlación de sus errores: {d['correlacion_de_errores']}  "
             f"(cuanto más baja, más aporta mezclar)")

    L.append(f"\n{'est':4s} {'nombre':18s} {'alt':>6s} {'orog GFS':>9s} "
             f"{'orog ICON':>10s} {'GFS':>6s} {'ICON':>6s} {'media':>6s}")
    for codigo, e in sorted(r["por_estacion"].items(),
                            key=lambda kv: -kv[1]["altitud_m"]):
        L.append(f"{codigo:4s} {e['nombre'][:18]:18s} {e['altitud_m']:6.0f} "
                 f"{e['orografia_gfs_m']:9.0f} {e['orografia_icon_m']:10.0f} "
                 f"{e['gfs']['mae']:6.2f} {e['icon_eu']['mae']:6.2f} "
                 f"{e['media']['mae']:6.2f}")
    return "\n".join(L)


def main() -> None:
    ap = argparse.ArgumentParser(description="Mezcla de modelos de COTA")
    ap.add_argument("--pasadas", default="00,12",
                    help="horas de pasada de ICON-EU a usar")
    ap.add_argument("--pasos", default="0,3,6,9,12,15,18")
    args = ap.parse_args()
    pasadas = [int(x) for x in args.pasadas.split(",")]
    pasos = [int(x) for x in args.pasos.split(",")]

    hoy = datetime.now(timezone.utc).date()
    desde = (hoy - timedelta(days=11)).isoformat()
    hasta = (hoy + timedelta(days=1)).isoformat()
    print(f"Observación XEMA de {desde} a {hasta}")
    obs = observaciones(desde, hasta)

    print(f"\nICON-EU · pasadas {pasadas}, pasos {pasos}")
    icon = icon_eu(pasadas, pasos)

    print(f"\nGFS · últimos 2 días")
    gfs = previsiones_gfs(2, tuple(range(0, 25, 3)))

    print("\nComparando…\n")
    r = compara(gfs, icon, obs)
    print(informe(r))
    SALIDA.parent.mkdir(exist_ok=True)
    escribe_json(SALIDA, r, indent=1)
    print(f"\nDetalle en {SALIDA.relative_to(RAIZ)}")


if __name__ == "__main__":
    main()
