#!/usr/bin/env python3
"""Inversión térmica en Baqueira: cuánta hay, cuándo y qué le hace al descenso.

La validación del descenso por altitud (`validacion_descenso.py`) dejó un
agujero señalado y es el que importa: nueve días de octubre dieron sólo 3
instantes de inversión térmica, y el modelo no vio ninguno. La inversión
persistente es régimen de invierno, y es justo donde un gradiente equivocado
de signo manda la previsión al lado contrario.

Esto no necesita modelo ni red del ECMWF: la XEMA publica desde 2009. Se mide
con el termómetro y punto.

Tres preguntas, y las tres se contestan sólo con observación:

1. **¿Cuánta inversión hay?** Frecuencia por mes y por hora del día, y
   magnitud. Si en enero hay inversión el 40 % de las madrugadas, declarar un
   gradiente estándar de −6,5 °C/km en enero es equivocarse de signo el 40 %
   de las madrugadas.

2. **¿Vale una recta?** El descenso supone un gradiente único entre la
   orografía del modelo y la cota real. Con una bolsa de aire frío en el
   fondo del valle el perfil no es recto, y el residuo del ajuste lo dice. Si
   el residuo se dispara en inversión, el método tiene un límite estructural,
   no de calibración.

3. **¿Cuánto error es IRREDUCIBLE?** Bonaigua (2.262 m), Lac Redon (2.245 m)
   y Sasseuva (2.226 m) están a 36 m unas de otras, pero en valles distintos:
   un puerto de montaña, un lago de circo y la Val d'Aran. Lo que difieren
   entre ellas NO lo puede explicar ninguna corrección por altitud, por buena
   que sea. Es el suelo de precisión de cualquier modelo que sólo mire la
   cota, y nadie debería prometer menos.

   Matiz honesto: parte de esa diferencia es meteorología de verdad
   (orientación, exposición al viento, aire frío encharcado) y parte puede ser
   emplazamiento o instrumento. No se pueden separar con estos datos, así que
   el número es una COTA SUPERIOR del error irreducible, no su valor exacto.

Uso:
  .venv/bin/python -m medicion.inversion_termica                    # cinco inviernos
  .venv/bin/python -m medicion.inversion_termica --inviernos 2024 2025
"""
from __future__ import annotations

import argparse
import json
import math
import statistics
import time
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

import ssl
import urllib.parse
import urllib.request

import certifi

from medicion.obs_xema import BASE, PAGINA, ESTACIONES
from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
CACHE = RAIZ / "cache" / "obs"
SALIDA = RAIZ / "datos_cota" / "inversion_termica.json"

CTX = ssl.create_default_context(cafile=certifi.where())

VAR_TEMP = "32"                 # temperatura del aire, código de la XEMA
# Días por consulta. Medido: 7 días de las ocho estaciones tardan 19 s y 152
# días no terminan. El coste lo manda el rango de fechas, no el número de
# estaciones.
DIAS_POR_CONSULTA = 7
MIN_ESTACIONES = 4              # por debajo de 4 el ajuste no dice nada

# Estaciones prácticamente a la misma cota, en valles distintos. Lo que
# difieren mide la variabilidad que la altitud NO explica.
BANDA_ALTA = ("Z1", "VS", "Z6")          # 2.262, 2.245, 2.226 m

# La única estación de media montaña de la red, y lo que la hace decisiva:
# sin ella el ajuste va de 1.029 m a 2.226 m sin un solo punto en medio, así
# que una bolsa de aire frío de valle no se puede ni ver. Su serie de
# temperatura empieza en julio de 2025 (ver `obs_xema.ESTACIONES`), de modo
# que sólo la temporada 2025-26 en adelante permite esta comprobación.
MEDIA_MONTANA = "YT"                     # Bonabé, 1.691 m


def ventana(invierno: int) -> tuple[str, str]:
    """Temporada de esquí: 15 de noviembre a 15 de abril del año siguiente."""
    return f"{invierno}-11-15", f"{invierno + 1}-04-16"


def _tramos(desde: str, hasta: str, dias: int):
    """Trocea [desde, hasta) en ventanas de `dias`."""
    a = date.fromisoformat(desde)
    z = date.fromisoformat(hasta)
    while a < z:
        b = min(a + timedelta(days=dias), z)
        yield a.isoformat(), b.isoformat()
        a = b


def _consulta(codigos: list[str], desde: str, hasta: str) -> list[dict]:
    """Una página de lecturas de temperatura, con reintentos.

    No pagina: con ventanas de `DIAS_POR_CONSULTA` días el resultado cabe de
    sobra en `PAGINA`. Si alguna vez no cupiera, se avisa en vez de truncar en
    silencio, que es como se pierden datos sin enterarse.
    """
    consulta = {
        "$select": "codi_estacio,data_lectura,valor_lectura",
        "$where": (f"codi_estacio in({','.join(repr(c) for c in codigos)}) AND "
                   f"data_lectura >= '{desde}T00:00:00' AND "
                   f"data_lectura < '{hasta}T00:00:00' AND "
                   f"codi_variable='{VAR_TEMP}'"),
        "$order": ":id",
        "$limit": PAGINA,
    }
    url = BASE + "?" + urllib.parse.urlencode(consulta)
    espera = 4.0
    for intento in range(5):
        try:
            with urllib.request.urlopen(url, timeout=240, context=CTX) as r:
                filas = json.loads(r.read())
            break
        except Exception as e:
            if intento == 4:
                raise
            print(f"    reintento ({e}) en {espera:.0f}s", flush=True)
            time.sleep(espera)
            espera *= 1.8
    if len(filas) >= PAGINA:
        raise RuntimeError(
            f"{desde}→{hasta}: {len(filas)} filas, el límite de página es "
            f"{PAGINA}. Reduce DIAS_POR_CONSULTA: truncar aquí perdería datos "
            f"sin avisar.")
    time.sleep(0.3)
    return filas


def _ruta(codigo: str, desde: str, hasta: str) -> Path:
    """El nombre lleva `temp` a propósito: el fichero contiene SÓLO
    temperatura, y si compartiera nombre con la caché de `obs_xema.py` una
    ejecución posterior lo leería creyendo que trae las trece variables."""
    return CACHE / f"{codigo}_temp_{desde}_{hasta}.json"


def _guarda(codigo: str, desde: str, hasta: str,
            datos: dict[str, float]) -> None:
    escribe_json(_ruta(codigo, desde, hasta),
                 {"estacion": codigo, **ESTACIONES[codigo], "desde": desde,
                  "hasta": hasta, "variable": "temperatura_aire_c",
                  "fuente": "Meteocat XEMA · Generalitat de Catalunya",
                  "datos": dict(sorted(datos.items()))}, marca=False)


def descarga_temporada(desde: str, hasta: str) -> dict[str, dict[str, float]]:
    """Las ocho estaciones de una temporada, en UNA consulta por página.

    Dos decisiones, las dos medidas contra el servidor y no deducidas:

    1. **Las ocho estaciones en la misma consulta.** Una consulta por estación
       no termina: filtrando por `codi_estacio` sobre una semana, con y sin
       `$order`, las dos agotaron 300 s de espera. La misma semana pidiendo
       las ocho de golpe con `$order=:id` tardó 18,9 s. Ordenar por `:id`
       (la clave primaria) permite al servidor devolver sin ordenar nada; por
       `data_lectura` no, y además la paginación con `$offset` sobre un orden
       no único puede repetir o perder filas.

    2. **Troceado por ventanas de pocos días.** Con el mismo `$order=:id`, 7
       días de las ocho estaciones tardan 19 s y 152 días no terminan: el
       coste lo manda el rango de fechas. Veintidós consultas de 7 días salen
       mucho más baratas que una de cinco meses que nunca acaba.
    """
    CACHE.mkdir(exist_ok=True)
    faltan = [c for c in ESTACIONES if not _ruta(c, desde, hasta).exists()]
    datos: dict[str, dict[str, float]] = {}
    for c in ESTACIONES:
        if c not in faltan:
            datos[c] = json.loads(_ruta(c, desde, hasta).read_text())["datos"]
    if not faltan:
        return datos

    print(f"  descargando {len(faltan)} estaciones: {', '.join(faltan)}",
          flush=True)
    recogido: dict[str, dict[str, float]] = {c: {} for c in faltan}
    t0 = time.time()
    for ini, fin in _tramos(desde, hasta, DIAS_POR_CONSULTA):
        filas = _consulta(faltan, ini, fin)
        for f in filas:
            c = f.get("codi_estacio")
            if c not in recogido:
                continue
            try:
                recogido[c][f["data_lectura"][:16]] = float(f["valor_lectura"])
            except (TypeError, ValueError, KeyError):
                continue
        print(f"    {ini} → {fin}  {len(filas):5d} filas  "
              f"({time.time() - t0:.0f}s acumulados)", flush=True)

    for c in faltan:
        _guarda(c, desde, hasta, recogido[c])
        datos[c] = recogido[c]
    return datos


def recta(xs: list[float], ys: list[float]) -> tuple[float, float, float]:
    """Mínimos cuadrados: (pendiente, corte, RMS de los residuos)."""
    n = len(xs)
    sx, sy = sum(xs), sum(ys)
    sxx = sum(x * x for x in xs)
    sxy = sum(x * y for x, y in zip(xs, ys))
    den = n * sxx - sx * sx
    m = (n * sxy - sx * sy) / den
    b = (sy - m * sx) / n
    res = [y - (m * x + b) for x, y in zip(xs, ys)]
    return m, b, math.sqrt(sum(r * r for r in res) / n)


def analiza(series: dict[str, dict[str, float]]) -> dict:
    """Un registro por instante con suficientes estaciones."""
    marcas: set[str] = set()
    for d in series.values():
        marcas |= set(d)

    instantes = []
    for t in sorted(marcas):
        alts, temps, codigos = [], [], []
        for codigo, d in series.items():
            v = d.get(t)
            if v is None:
                continue
            alts.append(float(ESTACIONES[codigo]["alt"]))
            temps.append(v)
            codigos.append(codigo)
        if len(alts) < MIN_ESTACIONES:
            continue
        pendiente, _, rms = recta(alts, temps)
        grad = pendiente * 1000.0

        # dispersión entre estaciones de la misma cota, en valles distintos
        banda = [d[t] for c, d in series.items()
                 if c in BANDA_ALTA and t in d]
        instantes.append({
            "t": t, "mes": t[5:7], "hora": int(t[11:13]),
            "estaciones": len(alts),
            "codigos": codigos,
            "con_media_montana": MEDIA_MONTANA in codigos,
            "gradiente_c_km": round(grad, 2),
            "residuo_c": round(rms, 2),
            "banda_n": len(banda),
            "banda_rango_c": round(max(banda) - min(banda), 2) if len(banda) >= 2 else None,
            "banda_desv_c": round(statistics.stdev(banda), 2) if len(banda) >= 3 else None,
            "t_min": round(min(temps), 1), "t_max": round(max(temps), 1),
        })
    return {"instantes": instantes}


def prueba_media_montana(series: dict[str, dict[str, float]],
                         instantes: list[dict]) -> dict:
    """¿Cambia algo tener un punto a media montaña?

    Es la comprobación del matiz que quedó pendiente: con estaciones sólo a
    1.029 m y de 2.226 m para arriba, el ajuste lineal no tiene cómo ver una
    bolsa de aire frío en el valle, y el residuo pequeño podría ser un
    artefacto del muestreo y no una propiedad del perfil.

    Se compara **sobre los mismos instantes**: el ajuste con Bonabé (1.691 m)
    dentro y el mismo ajuste quitándola. Si al añadir el punto intermedio el
    residuo sube, el perfil es menos recto de lo que decían las altas solas.
    """
    con = [i for i in instantes if i.get("con_media_montana")]
    if len(con) < 50:
        return {"instantes": len(con),
                "nota": (f"sin muestra suficiente: {len(con)} instantes con "
                         f"{MEDIA_MONTANA}. Su serie empieza en "
                         f"{ESTACIONES[MEDIA_MONTANA]['desde']}.")}

    pares = []
    for i in con:
        alts, temps = [], []
        for c in i["codigos"]:
            if c == MEDIA_MONTANA:
                continue
            alts.append(float(ESTACIONES[c]["alt"]))
            temps.append(series[c][i["t"]])
        if len(alts) < MIN_ESTACIONES:
            continue
        m_sin, _, rms_sin = recta(alts, temps)
        # error del ajuste SIN el punto intermedio al predecir ese punto:
        # es la pregunta práctica, porque es lo que hace el descenso.
        _, b_sin, _ = recta(alts, temps)
        predicho = m_sin * float(ESTACIONES[MEDIA_MONTANA]["alt"]) + b_sin
        medido = series[MEDIA_MONTANA][i["t"]]
        pares.append({
            "t": i["t"], "mes": i["mes"],
            "residuo_con_c": i["residuo_c"],
            "residuo_sin_c": round(rms_sin, 2),
            "error_al_predecirla_c": round(predicho - medido, 2),
            "inversion": i["gradiente_c_km"] > 0,
        })

    if not pares:
        return {"instantes": 0, "nota": "sin pares comparables"}

    err = [p["error_al_predecirla_c"] for p in pares]
    inv = [p for p in pares if p["inversion"]]
    return {
        "instantes": len(pares),
        "residuo_medio_con_c": round(statistics.fmean(
            p["residuo_con_c"] for p in pares), 2),
        "residuo_medio_sin_c": round(statistics.fmean(
            p["residuo_sin_c"] for p in pares), 2),
        "al_predecir_1691m": {
            "sesgo": round(statistics.fmean(err), 2),
            "mae": round(statistics.fmean(abs(e) for e in err), 2),
            "rmse": round(math.sqrt(sum(e * e for e in err) / len(err)), 2),
            "p95_abs": _pcts([abs(e) for e in err])["p95"],
        },
        "al_predecir_1691m_en_inversion": {
            "n": len(inv),
            "sesgo": round(statistics.fmean(
                p["error_al_predecirla_c"] for p in inv), 2) if inv else None,
            "mae": round(statistics.fmean(
                abs(p["error_al_predecirla_c"]) for p in inv), 2) if inv else None,
        } if inv else None,
    }


def _pcts(v: list[float]) -> dict:
    s = sorted(v)
    def p(q): return round(s[min(len(s) - 1, int(q * len(s)))], 2)
    return {"p05": p(0.05), "p25": p(0.25), "mediana": p(0.50),
            "p75": p(0.75), "p95": p(0.95),
            "min": round(s[0], 2), "max": round(s[-1], 2)}


def resumen(instantes: list[dict]) -> dict:
    g = [i["gradiente_c_km"] for i in instantes]
    inv = [i for i in instantes if i["gradiente_c_km"] > 0]
    r = {
        "instantes": len(instantes),
        "gradiente": _pcts(g),
        "gradiente_medio": round(statistics.fmean(g), 2),
        "desviacion_c_km": round(statistics.stdev(g), 2),
        "inversion": {
            "casos": len(inv),
            "porcentaje": round(100.0 * len(inv) / len(instantes), 1),
            "magnitud": _pcts([i["gradiente_c_km"] for i in inv]) if inv else None,
        },
    }

    r["por_mes"] = {}
    for mes in sorted({i["mes"] for i in instantes}):
        sub = [i for i in instantes if i["mes"] == mes]
        si = [i for i in sub if i["gradiente_c_km"] > 0]
        r["por_mes"][mes] = {
            "n": len(sub),
            "gradiente_medio": round(statistics.fmean(
                i["gradiente_c_km"] for i in sub), 2),
            "desviacion_c_km": round(statistics.stdev(
                [i["gradiente_c_km"] for i in sub]), 2) if len(sub) > 1 else None,
            "inversion_pct": round(100.0 * len(si) / len(sub), 1),
            "residuo_medio_c": round(statistics.fmean(
                i["residuo_c"] for i in sub), 2),
        }

    r["por_hora"] = {}
    for h in range(0, 24, 3):
        sub = [i for i in instantes if i["hora"] == h]
        if not sub:
            continue
        si = [i for i in sub if i["gradiente_c_km"] > 0]
        r["por_hora"][f"{h:02d}Z"] = {
            "n": len(sub),
            "gradiente_medio": round(statistics.fmean(
                i["gradiente_c_km"] for i in sub), 2),
            "inversion_pct": round(100.0 * len(si) / len(sub), 1),
        }

    # ¿Vale una recta? El residuo del ajuste, con inversión y sin ella.
    normal = [i["residuo_c"] for i in instantes if i["gradiente_c_km"] <= 0]
    eninv = [i["residuo_c"] for i in inv]
    r["linealidad"] = {
        "residuo_sin_inversion_c": round(statistics.fmean(normal), 2) if normal else None,
        "residuo_en_inversion_c": round(statistics.fmean(eninv), 2) if eninv else None,
        "residuo_p95_sin_inversion_c": _pcts(normal)["p95"] if normal else None,
        "residuo_p95_en_inversion_c": _pcts(eninv)["p95"] if eninv else None,
    }

    # Error irreducible: lo que difieren estaciones de la misma cota.
    rangos = [i["banda_rango_c"] for i in instantes if i["banda_rango_c"] is not None]
    desvs = [i["banda_desv_c"] for i in instantes if i["banda_desv_c"] is not None]
    r["error_irreducible"] = {
        "n": len(rangos),
        "estaciones": [f"{c} {ESTACIONES[c]['nombre']} {ESTACIONES[c]['alt']} m"
                       for c in BANDA_ALTA],
        "rango_entre_ellas_c": _pcts(rangos) if rangos else None,
        "desviacion_c": _pcts(desvs) if desvs else None,
        "desviacion_media_c": round(statistics.fmean(desvs), 2) if desvs else None,
    }

    # Persistencia: rachas de inversión consecutiva (marcas semihorarias).
    rachas, actual = [], 0
    for i in instantes:
        if i["gradiente_c_km"] > 0:
            actual += 1
        else:
            if actual:
                rachas.append(actual)
            actual = 0
    if actual:
        rachas.append(actual)
    r["persistencia"] = {
        "rachas": len(rachas),
        "mediana_h": round(statistics.median(rachas) / 2.0, 1) if rachas else None,
        "p95_h": round(sorted(rachas)[int(0.95 * len(rachas))] / 2.0, 1) if rachas else None,
        "maxima_h": round(max(rachas) / 2.0, 1) if rachas else None,
        "nota": ("ojo: las marcas son semihorarias pero con huecos, así que "
                 "una racha larga puede incluir horas sin dato. Es cota "
                 "superior, no duración exacta."),
    }
    return r


def informe(r: dict) -> str:
    L = [f"Instantes con {MIN_ESTACIONES}+ estaciones: {r['instantes']}\n"]
    g = r["gradiente"]
    L.append(f"Gradiente observado (°C/km): mediana {g['mediana']:+.2f}, "
             f"media {r['gradiente_medio']:+.2f}, desviación {r['desviacion_c_km']:.2f}")
    L.append(f"  p05 {g['p05']:+.2f}  p25 {g['p25']:+.2f}  p75 {g['p75']:+.2f}  "
             f"p95 {g['p95']:+.2f}  ·  extremos {g['min']:+.2f} / {g['max']:+.2f}")
    inv = r["inversion"]
    L.append(f"\nINVERSIÓN TÉRMICA: {inv['casos']} de {r['instantes']} instantes "
             f"= {inv['porcentaje']} %")
    if inv["magnitud"]:
        m = inv["magnitud"]
        L.append(f"  magnitud: mediana {m['mediana']:+.2f} °C/km, "
                 f"p95 {m['p95']:+.2f}, máxima {m['max']:+.2f}")

    L.append(f"\n{'mes':>4s} {'n':>7s} {'grad':>8s} {'desv':>7s} {'inversión':>10s} {'residuo':>8s}")
    for mes, v in r["por_mes"].items():
        d = f"{v['desviacion_c_km']:7.2f}" if v["desviacion_c_km"] else " " * 7
        L.append(f"{mes:>4s} {v['n']:7d} {v['gradiente_medio']:+8.2f} {d} "
                 f"{v['inversion_pct']:9.1f}% {v['residuo_medio_c']:8.2f}")

    L.append(f"\n{'hora':>6s} {'n':>7s} {'grad':>8s} {'inversión':>10s}")
    for h, v in r["por_hora"].items():
        L.append(f"{h:>6s} {v['n']:7d} {v['gradiente_medio']:+8.2f} "
                 f"{v['inversion_pct']:9.1f}%")

    l = r["linealidad"]
    L.append(f"\n¿Vale una recta? Residuo del ajuste sobre las estaciones:")
    L.append(f"  sin inversión  media {l['residuo_sin_inversion_c']} °C  "
             f"p95 {l['residuo_p95_sin_inversion_c']} °C")
    L.append(f"  en inversión   media {l['residuo_en_inversion_c']} °C  "
             f"p95 {l['residuo_p95_en_inversion_c']} °C")

    e = r["error_irreducible"]
    if e["desviacion_c"]:
        L.append(f"\nERROR IRREDUCIBLE · estaciones a la misma cota, valles distintos:")
        for s in e["estaciones"]:
            L.append(f"  {s}")
        L.append(f"  desviación entre ellas: mediana {e['desviacion_c']['mediana']} °C, "
                 f"p95 {e['desviacion_c']['p95']} °C, media {e['desviacion_media_c']} °C")
        L.append(f"  rango (máx-mín):        mediana {e['rango_entre_ellas_c']['mediana']} °C, "
                 f"p95 {e['rango_entre_ellas_c']['p95']} °C, "
                 f"máximo {e['rango_entre_ellas_c']['max']} °C")
        L.append(f"  ({e['n']} instantes). Ninguna corrección por altitud puede "
                 f"explicar esto.")

    p = r["persistencia"]
    L.append(f"\nPersistencia de la inversión: {p['rachas']} rachas, "
             f"mediana {p['mediana_h']} h, p95 {p['p95_h']} h, máxima {p['maxima_h']} h")

    m = r.get("media_montana") or {}
    L.append(f"\n¿CAMBIA ALGO EL PUNTO DE MEDIA MONTAÑA ({MEDIA_MONTANA}, "
             f"{ESTACIONES[MEDIA_MONTANA]['alt']} m)?")
    if m.get("nota"):
        L.append(f"  {m['nota']}")
    else:
        L.append(f"  {m['instantes']} instantes comparables")
        L.append(f"  residuo del ajuste CON ella {m['residuo_medio_con_c']} °C  ·  "
                 f"SIN ella {m['residuo_medio_sin_c']} °C")
        a = m["al_predecir_1691m"]
        L.append(f"  error al PREDECIRLA desde las demás: sesgo {a['sesgo']:+.2f}, "
                 f"MAE {a['mae']:.2f}, RMSE {a['rmse']:.2f}, p95 {a['p95_abs']:.2f} °C")
        b = m.get("al_predecir_1691m_en_inversion")
        if b:
            L.append(f"  en inversión (n={b['n']}): sesgo {b['sesgo']:+.2f}, "
                     f"MAE {b['mae']:.2f} °C")
    return "\n".join(L)


def main() -> None:
    ap = argparse.ArgumentParser(description="Inversión térmica en Baqueira")
    ap.add_argument("--inviernos", nargs="+", type=int,
                    default=[2021, 2022, 2023, 2024, 2025],
                    help="año de inicio de cada temporada (nov-abr)")
    args = ap.parse_args()

    series: dict[str, dict[str, float]] = defaultdict(dict)
    for invierno in args.inviernos:
        desde, hasta = ventana(invierno)
        print(f"Temporada {invierno}-{invierno + 1}  ({desde} → {hasta})", flush=True)
        temporada = descarga_temporada(desde, hasta)
        for codigo, info in ESTACIONES.items():
            d = temporada.get(codigo, {})
            series[codigo].update(d)
            print(f"  {codigo} {info['nombre']:18s} {info['alt']:5d} m  "
                  f"{len(d):6d} lecturas", flush=True)

    print(f"\nAnalizando…\n")
    datos = analiza(dict(series))
    r = resumen(datos["instantes"])
    r["media_montana"] = prueba_media_montana(dict(series), datos["instantes"])
    r["ventanas"] = [ventana(i) for i in args.inviernos]
    r["lecturas_por_estacion"] = {c: len(d) for c, d in series.items()}
    print(informe(r))
    SALIDA.parent.mkdir(exist_ok=True)
    escribe_json(SALIDA, r, indent=1)
    print(f"\nResumen en {SALIDA.relative_to(RAIZ)}")


if __name__ == "__main__":
    main()
