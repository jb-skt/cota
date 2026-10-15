#!/usr/bin/env python3
"""¿Qué pipeline acierta más: Open-Meteo o el descenso propio de COTA?

Por qué hizo falta esta comparación (2026-10-14): **el frontend no se
alimentaba del Weather Engine**. El mini mundo leía `web/datos/cotas.json`,
generado con Open-Meteo por `meteo_cotas.py`, y el Weather Engine (`cota/`)
vivía en paralelo. Desde el 2026-10-15 la portada lee `prevision.json`, que
sale del motor COTA (`export_prevision.py`), y `meteo_cotas.py` ya no existe.
Este script se conserva como medición: reproduce aquel pipeline para poder
seguir comparándolo.

Así que la pregunta «pongamos la banda de incertidumbre en pantalla» no se
puede contestar sin contestar antes esta otra: **cuál de los dos descensos es
mejor**. Poner una barra de ±2,4 °C sobre un número de Open-Meteo sería
declarar una incertidumbre medida para OTRO pipeline, que es precisamente
inventarla.

Se comparan CUATRO predicciones contra la MISMA observación de la XEMA, en
los MISMOS instantes y los mismos siete puntos:

  gfs_crudo       · el valor que publica el GFS en su celda, sin corregir.
  cota            · GFS descendido a la altitud real con el perfil vertical
                    del propio modelo (cota/descenso.py).
  open_meteo_gfs  · el MISMO GFS, descendido por Open-Meteo a la misma
                    altitud. Es la comparación limpia del descenso: mismo
                    modelo de partida, mismo punto, distinto método.
  open_meteo      · la mezcla ponderada de seis modelos que usa el producto
                    hoy, también a la altitud real. Incluye AROME a 1,5 km.

Sin la tercera columna la comparación engaña, y conviene decirlo porque es
fácil sacar la conclusión contraria: la mezcla de seis gana a COTA, pero no
por descender mejor, sino por ser una mezcla. Separar las dos cosas es todo
el objeto de este script.

Nota de licencia: Open-Meteo está registrado como SOLO_DESARROLLO en
`cota/registro.py` y no es dependencia de producción. Medirlo para decidir si
se sustituye es exactamente uso de desarrollo.

Uso:
  .venv/bin/python -m medicion.comparativa_pipelines
"""
from __future__ import annotations

import json
import ssl
import statistics
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

import certifi

from cota.descenso import gradiente_local, temperatura_en_cota
from medicion.obs_xema import ESTACIONES
from cota.escritura import escribe_json
from medicion.validacion_descenso import (PASOS, _estadistica, observaciones,
                                 previsiones_gfs)

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / "datos_cota" / "comparativa_pipelines.json"
CACHE = RAIZ / "cache" / "obs"
CTX = ssl.create_default_context(cafile=certifi.where())

API = "https://api.open-meteo.com/v1/forecast"
# Los mismos modelos y los mismos pesos que usa el producto. No se elige una
# combinación favorable para la comparación: se mide lo que hay en pantalla.
MODELOS = ["meteofrance_seamless", "icon_seamless", "knmi_seamless",
           "gem_seamless", "gfs_seamless", "ukmo_seamless"]
PESOS = RAIZ / "datos_internos" / "pesos_modelos.json"


def pide(params: dict, intentos: int = 4) -> dict:
    url = API + "?" + urllib.parse.urlencode(params, safe=",")
    for i in range(intentos):
        try:
            pet = urllib.request.Request(url, headers={"User-Agent": "cota/0.1"})
            with urllib.request.urlopen(pet, timeout=180, context=CTX) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code in (429, 503) and i < intentos - 1:
                espera = 8 * (i + 1)
                print(f"  {e.code}, reintento en {espera}s", flush=True)
                time.sleep(espera)
                continue
            raise
        except Exception:
            if i < intentos - 1:
                time.sleep(6)
                continue
            raise
    raise RuntimeError("inalcanzable")


def open_meteo(dias_atras: int, modelos: list[str] | None = None,
               etiqueta: str = "mezcla") -> dict[str, dict[str, float]]:
    """{codigo: {marca UTC: temperatura}} a la altitud REAL.

    `elevation` es la clave de la comparación: se le dice a Open-Meteo la
    altitud verdadera del punto y él desciende su propia previsión. Es
    exactamente lo que hacía `meteo_cotas.py` para el producto.

    Con `modelos=["gfs_seamless"]` se pide un modelo solo, y entonces la
    comparación con COTA es limpia: el mismo GFS descendido de dos maneras.
    """
    modelos = modelos or MODELOS
    destino = CACHE / f"openmeteo_xema_{etiqueta}_{dias_atras}d.json"
    if destino.exists():
        return json.loads(destino.read_text())["datos"]

    codigos = [c for c in ESTACIONES if ESTACIONES[c]["estado"] != "desmantelada"]
    base = {
        "latitude": ",".join(f"{ESTACIONES[c]['lat']:.4f}" for c in codigos),
        "longitude": ",".join(f"{ESTACIONES[c]['lon']:.4f}" for c in codigos),
        "elevation": ",".join(str(ESTACIONES[c]["alt"]) for c in codigos),
        "hourly": "temperature_2m",
        "timezone": "UTC",
        "past_days": min(92, dias_atras + 2),
        "forecast_days": 1,
    }
    respuesta = pide({**base, "models": ",".join(modelos)})
    if isinstance(respuesta, dict):
        respuesta = [respuesta]

    if len(modelos) == 1:
        usados = {modelos[0]: 1.0}
    else:
        pesos_doc = json.loads(PESOS.read_text())
        pesos = pesos_doc["variables"]["temperature_2m"]["pesos"]
        usados = {m: pesos.get(m, 0.0) for m in modelos if pesos.get(m, 0.0) > 0}
        if not usados:
            raise RuntimeError("sin pesos para temperature_2m")

    datos: dict[str, dict[str, float]] = {}
    for codigo, punto in zip(codigos, respuesta):
        h = punto["hourly"]
        horas = h["time"]
        series = {m: h.get(f"temperature_2m_{m}") or h.get("temperature_2m")
                  for m in usados}
        series = {m: s for m, s in series.items() if s}
        serie: dict[str, float] = {}
        for i, t in enumerate(horas):
            acum = peso = 0.0
            for m, s in series.items():
                v = s[i] if i < len(s) else None
                if v is not None:
                    acum += v * usados[m]
                    peso += usados[m]
            if peso > 0:
                # Open-Meteo devuelve 'AAAA-MM-DDTHH:MM' sin sufijo pese a
                # pedir UTC. Se normaliza a la misma marca que la XEMA.
                serie[t[:16]] = round(acum / peso, 2)
        datos[codigo] = serie
        print(f"  {codigo} {ESTACIONES[codigo]['nombre']:18s} "
              f"{ESTACIONES[codigo]['alt']:5d} m  {len(serie):5d} horas  "
              f"(elev. que usó: {punto.get('elevation')})", flush=True)

    escribe_json(destino,
                 {"fuente": f"Open-Meteo (SOLO_DESARROLLO), {etiqueta}",
                  "modelos": list(usados), "pesos": usados,
                  "nota": "elevation = altitud real de cada estación de la XEMA",
                  "datos": datos}, marca=False)
    return datos


def compara(campos: dict, obs: dict, om: dict, om_gfs: dict) -> dict:
    casos = []
    for (rt, valid, codigo), v in campos.items():
        t2m = v.get("temperatura_2m")
        orog = v.get("altitud_modelo_m")
        if t2m is None or orog is None:
            continue
        marca = valid.strftime("%Y-%m-%dT%H:%M")
        medido = obs.get(codigo, {}).get(marca)
        del_om = om.get(codigo, {}).get(marca)
        del_om_gfs = om_gfs.get(codigo, {}).get(marca)
        if medido is None or del_om is None or del_om_gfs is None:
            continue          # sólo instantes que los CUATRO pueden predecir
        alt = float(ESTACIONES[codigo]["alt"])
        grad = gradiente_local(v)
        t_cota, _ = temperatura_en_cota(t2m, orog, alt, grad)
        casos.append({
            "valida": marca + "Z",
            "horizonte_h": round((valid - rt).total_seconds() / 3600),
            "estacion": codigo, "altitud_m": alt,
            "observado_c": medido,
            "error_gfs_crudo": round(t2m - medido, 2),
            "error_cota": round(t_cota - medido, 2),
            "error_open_meteo_gfs": round(del_om_gfs - medido, 2),
            "error_open_meteo": round(del_om - medido, 2),
        })

    if not casos:
        return {"casos": [], "error": "sin instantes comunes a los tres"}

    claves = {"gfs_crudo": "error_gfs_crudo", "cota": "error_cota",
              "open_meteo_gfs": "error_open_meteo_gfs",
              "open_meteo": "error_open_meteo"}

    def bloque(sub):
        return {n: _estadistica([c[k] for c in sub]) for n, k in claves.items()}

    r = {"global": bloque(casos)}
    r["por_estacion"] = {}
    for codigo in ESTACIONES:
        sub = [c for c in casos if c["estacion"] == codigo]
        if sub:
            r["por_estacion"][codigo] = {
                "nombre": ESTACIONES[codigo]["nombre"],
                "altitud_m": ESTACIONES[codigo]["alt"], **bloque(sub)}
    r["por_horizonte"] = {}
    for h in sorted({c["horizonte_h"] for c in casos}):
        r["por_horizonte"][f"+{h}h"] = bloque([c for c in casos
                                               if c["horizonte_h"] == h])

    # Enfrentamientos directos. Dos, y el que importa es el segundo.
    def duelo(a: str, b: str) -> dict:
        ga = sum(1 for c in casos if abs(c[a]) < abs(c[b]) - 0.05)
        gb = sum(1 for c in casos if abs(c[b]) < abs(c[a]) - 0.05)
        return {"casos": len(casos), "gana_a": ga, "gana_b": gb,
                "empate": len(casos) - ga - gb,
                "diferencia_media_c": round(statistics.fmean(
                    abs(c[a]) - abs(c[b]) for c in casos), 2)}

    r["cara_a_cara"] = {
        "cota_vs_mezcla": duelo("error_cota", "error_open_meteo"),
        "cota_vs_mismo_modelo": duelo("error_cota", "error_open_meteo_gfs"),
    }
    # Error ALEATORIO: quitado el sesgo de cada uno, qué queda. Un sesgo se
    # corrige con una constante; la dispersión, no.
    r["sin_sesgo"] = {}
    for n, k in claves.items():
        e = [c[k] for c in casos]
        m = statistics.fmean(e)
        r["sin_sesgo"][n] = round(statistics.fmean(abs(x - m) for x in e), 2)
    r["casos"] = casos
    return r


def informe(r: dict) -> str:
    if not r.get("casos"):
        return f"SIN RESULTADO: {r.get('error')}"
    orden = ("gfs_crudo", "cota", "open_meteo_gfs", "open_meteo")
    L = [f"Instantes comunes a los cuatro pipelines: {len(r['casos'])}\n"]
    L.append(f"{'pipeline':18s} {'sesgo':>8s} {'MAE':>8s} {'RMSE':>8s} {'sin sesgo':>10s}")
    for n in orden:
        e = r["global"][n]
        L.append(f"  {n:16s} {e['sesgo']:8.2f} {e['mae']:8.2f} {e['rmse']:8.2f} "
                 f"{r['sin_sesgo'][n]:10.2f}")

    d = r["cara_a_cara"]["cota_vs_mismo_modelo"]
    L.append(f"\nMISMO MODELO, DISTINTO DESCENSO (la comparación limpia):")
    L.append(f"  COTA gana {d['gana_a']}, Open-Meteo gana {d['gana_b']}, "
             f"empate {d['empate']} · diferencia media "
             f"{d['diferencia_media_c']:+.2f} °C → mejor "
             f"{'COTA' if d['diferencia_media_c'] < 0 else 'Open-Meteo'}")
    m = r["cara_a_cara"]["cota_vs_mezcla"]
    L.append(f"\nCOTA (1 modelo) contra la mezcla de 6:")
    L.append(f"  COTA gana {m['gana_a']}, la mezcla gana {m['gana_b']}, "
             f"empate {m['empate']} · diferencia media "
             f"{m['diferencia_media_c']:+.2f} °C → mejor "
             f"{'COTA' if m['diferencia_media_c'] < 0 else 'la mezcla'}")

    L.append(f"\n{'est':4s} {'nombre':18s} {'alt':>6s} {'crudo':>7s} "
             f"{'COTA':>7s} {'OM-gfs':>7s} {'OM-mez':>7s}")
    for codigo, e in sorted(r["por_estacion"].items(),
                            key=lambda kv: -kv[1]["altitud_m"]):
        L.append(f"{codigo:4s} {e['nombre'][:18]:18s} {e['altitud_m']:6.0f} "
                 f"{e['gfs_crudo']['mae']:7.2f} {e['cota']['mae']:7.2f} "
                 f"{e['open_meteo_gfs']['mae']:7.2f} {e['open_meteo']['mae']:7.2f}")

    L.append(f"\n{'horizonte':>10s} {'n':>5s} {'crudo':>7s} {'COTA':>7s} "
             f"{'OM-gfs':>7s} {'OM-mez':>7s}")
    for h, e in r["por_horizonte"].items():
        L.append(f"{h:>10s} {e['cota']['n']:5d} {e['gfs_crudo']['mae']:7.2f} "
                 f"{e['cota']['mae']:7.2f} {e['open_meteo_gfs']['mae']:7.2f} "
                 f"{e['open_meteo']['mae']:7.2f}")
    return "\n".join(L)


def main() -> None:
    dias = 9
    hoy = datetime.now(timezone.utc).date()
    desde = (hoy - timedelta(days=dias + 2)).isoformat()
    hasta = (hoy + timedelta(days=1)).isoformat()

    print(f"Observación XEMA de {desde} a {hasta}")
    obs = observaciones(desde, hasta)
    print(f"\nOpen-Meteo, mezcla de {len(MODELOS)} modelos, a la altitud real")
    om = open_meteo(dias, etiqueta="mezcla")
    print(f"\nOpen-Meteo, SÓLO GFS, a la altitud real (el descenso limpio)")
    om_gfs = open_meteo(dias, modelos=["gfs_seamless"], etiqueta="gfs")
    print(f"\nPasadas GFS (últimos {dias} días, pasos {PASOS})")
    campos = previsiones_gfs(dias, PASOS)
    print("\nComparando…\n")
    r = compara(campos, obs, om, om_gfs)
    print(informe(r))
    SALIDA.parent.mkdir(exist_ok=True)
    escribe_json(SALIDA, r, indent=1)
    print(f"\nDetalle en {SALIDA.relative_to(RAIZ)}")


if __name__ == "__main__":
    main()
