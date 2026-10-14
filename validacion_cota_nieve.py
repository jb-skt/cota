#!/usr/bin/env python3
"""¿A qué cota nieva de verdad? Medición del «isocero menos 200 m».

El frontend decide nieve o lluvia en cada punto con una constante:

    cotaNieve(nivelCongelacion) = nivelCongelacion - 200     (meteo.js:82)

y luego `altitudM >= cotaNieveM ? 'nieve' : 'lluvia'`. Está declarada como
estimación, con una justificación física razonable —el copo tarda un rato en
fundirse al cruzar la isoterma de cero— pero **nunca se ha medido**. Decide
el tipo de precipitación de toda la estación, así que merece un número.

Se mide con observación y nada más:

1. **Isocero observado.** En cada instante se ajusta temperatura frente a
   altitud sobre las estaciones de la XEMA y se busca la cota donde la recta
   cruza 0 °C. No es el isocero de un modelo: es dónde estaban los cero
   grados según los termómetros.
2. **¿Nevó o llovió?** En cada estación con precipitación se mira si el
   espesor de nieve en el suelo (variable 38, medida real) aumentó en las
   horas siguientes.
3. **La curva.** Se agrupan los casos por `altitud − isocero` y se calcula la
   fracción que acabó en nieve. La cota donde esa fracción cruza el 50 % es la
   constante que se está buscando.

Dos límites que conviene tener delante:

- El isocero observado sale de un ajuste entre 1.029 y 2.519 m. Si los cero
  grados están muy por encima o por debajo, la recta extrapola y el número no
  vale. Sólo se usan los instantes con el isocero dentro de un margen
  razonable del rango de estaciones.
- El espesor de nieve es un proxy. El viento redistribuye, la nieve se
  compacta, y nieve fresca sobre suelo templado puede fundirse antes de
  medirse. Eso hace que la medición SUBESTIME la nevada, nunca lo contrario:
  el umbral medido es una cota superior.

Y un aviso sobre cómo usar el resultado: esto mide la física respecto al
isocero REAL. El producto parte del isocero de un MODELO, que tiene su propio
sesgo. Aplicar esta constante al número del modelo exige medir antes ese
sesgo; es el paso siguiente, no éste.

Uso:
  .venv/bin/python validacion_cota_nieve.py
  .venv/bin/python validacion_cota_nieve.py --inviernos 2023 2024 2025
"""
from __future__ import annotations

import argparse
import json
import statistics
import time
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path

from inversion_termica import _consulta, _tramos, DIAS_POR_CONSULTA, recta, ventana
from obs_xema import ESTACIONES

RAIZ = Path(__file__).resolve().parent
CACHE = RAIZ / "obs_cache"
SALIDA = RAIZ / "datos_cota" / "validacion_cota_nieve.json"

VAR = {"32": "temp", "35": "precip", "38": "nieve"}

MIN_ESTACIONES = 4
# Margen fuera del rango de estaciones en el que el ajuste sigue siendo
# creíble. Más allá, la recta extrapola y el isocero es inventado.
ISOCERO_MIN, ISOCERO_MAX = 700.0, 2900.0
# Precipitación mínima para considerar que hay evento. Por debajo es rocío,
# escarcha o ruido del pluviómetro.
PRECIP_MIN = 0.2          # mm en la media hora
# Aumento de espesor que cuenta como nevada.
NIEVE_MIN = 0.5           # cm
# Ventana en la que se busca ese aumento tras la precipitación.
VENTANA_H = 2.0


def descarga_temporada(desde: str, hasta: str) -> dict[str, dict[str, dict]]:
    """{codigo: {marca: {temp, precip, nieve}}}, con caché por temporada."""
    CACHE.mkdir(exist_ok=True)
    destino = CACHE / f"nieve_xema_{desde}_{hasta}.json"
    if destino.exists():
        return json.loads(destino.read_text())["datos"]

    codigos = [c for c in ESTACIONES if ESTACIONES[c]["estado"] != "desmantelada"]
    datos: dict[str, dict[str, dict]] = {c: {} for c in codigos}
    t0 = time.time()
    for ini, fin in _tramos(desde, hasta, DIAS_POR_CONSULTA):
        filas = _consulta_varias(codigos, ini, fin)
        for f in filas:
            c = f.get("codi_estacio")
            nombre = VAR.get(str(f.get("codi_variable")))
            if c not in datos or nombre is None:
                continue
            try:
                datos[c].setdefault(f["data_lectura"][:16], {})[nombre] = float(
                    f["valor_lectura"])
            except (TypeError, ValueError, KeyError):
                continue
        print(f"    {ini} → {fin}  {len(filas):5d} filas  "
              f"({time.time() - t0:.0f}s)", flush=True)
    destino.write_text(json.dumps(
        {"variables": VAR, "desde": desde, "hasta": hasta,
         "fuente": "Meteocat XEMA · Generalitat de Catalunya",
         "datos": datos}, ensure_ascii=False), encoding="utf-8")
    return datos


def _consulta_varias(codigos: list[str], desde: str, hasta: str) -> list[dict]:
    """Como `_consulta` de inversion_termica pero con tres variables.

    Misma lección aplicada: todas las estaciones en la misma consulta y
    ventanas de pocos días, porque el coste lo manda el rango de fechas.
    """
    import json as _json
    import ssl as _ssl
    import urllib.parse as _up
    import urllib.request as _ur

    import certifi as _certifi

    from obs_xema import BASE, PAGINA
    ctx = _ssl.create_default_context(cafile=_certifi.where())
    q = {
        "$select": "codi_estacio,codi_variable,data_lectura,valor_lectura",
        "$where": (f"codi_estacio in({','.join(repr(c) for c in codigos)}) AND "
                   f"data_lectura >= '{desde}T00:00:00' AND "
                   f"data_lectura < '{hasta}T00:00:00' AND "
                   f"codi_variable in({','.join(repr(v) for v in VAR)})"),
        "$order": ":id",
        "$limit": PAGINA,
    }
    url = BASE + "?" + _up.urlencode(q)
    espera = 4.0
    for intento in range(5):
        try:
            with _ur.urlopen(url, timeout=240, context=ctx) as r:
                filas = _json.loads(r.read())
            break
        except Exception as e:
            if intento == 4:
                raise
            print(f"    reintento ({e}) en {espera:.0f}s", flush=True)
            time.sleep(espera)
            espera *= 1.8
    if len(filas) >= PAGINA:
        raise RuntimeError(
            f"{desde}→{hasta}: {len(filas)} filas con el límite en {PAGINA}. "
            f"Reduce DIAS_POR_CONSULTA: truncar perdería datos sin avisar.")
    time.sleep(0.3)
    return filas


def isoceros(series: dict[str, dict[str, dict]]) -> dict[str, float]:
    """{marca: cota del isocero observado}, sólo donde el ajuste es creíble."""
    marcas: set[str] = set()
    for d in series.values():
        marcas |= set(d)
    fuera: dict[str, float] = {}
    for t in marcas:
        alts, temps = [], []
        for codigo, d in series.items():
            v = d.get(t, {}).get("temp")
            if v is None:
                continue
            alts.append(float(ESTACIONES[codigo]["alt"]))
            temps.append(v)
        if len(alts) < MIN_ESTACIONES:
            continue
        pendiente, corte, _ = recta(alts, temps)
        if pendiente >= -0.001:          # inversión o perfil plano: no sirve
            continue
        z = -corte / pendiente
        if ISOCERO_MIN <= z <= ISOCERO_MAX:
            fuera[t] = round(z, 1)
    return fuera


def _marca_mas(t: str, horas: float) -> list[str]:
    """Marcas semihorarias de la ventana posterior a `t`."""
    base = datetime.fromisoformat(t)
    n = int(horas * 2)
    return [(base + timedelta(minutes=30 * k)).strftime("%Y-%m-%dT%H:%M")
            for k in range(1, n + 1)]


def eventos(series: dict, iso: dict[str, float]) -> list[dict]:
    """Un caso por estación × instante con precipitación e isocero fiable."""
    casos = []
    for codigo, d in series.items():
        alt = float(ESTACIONES[codigo]["alt"])
        for t, reg in d.items():
            p = reg.get("precip")
            if p is None or p < PRECIP_MIN:
                continue
            z = iso.get(t)
            if z is None:
                continue
            antes = reg.get("nieve")
            if antes is None:
                continue
            despues = [d[m]["nieve"] for m in _marca_mas(t, VENTANA_H)
                       if m in d and "nieve" in d[m]]
            if not despues:
                continue
            subida = max(despues) - antes
            casos.append({
                "t": t, "mes": t[5:7], "estacion": codigo, "altitud_m": alt,
                "isocero_m": z,
                "sobre_isocero_m": round(alt - z, 1),
                "precip_mm": p,
                "nieve_antes_cm": antes,
                "subida_cm": round(subida, 1),
                "nevo": subida >= NIEVE_MIN,
                "temp_c": reg.get("temp"),
            })
    return casos


def curva(casos: list[dict]) -> dict:
    """Fracción de nevada por tramo de `altitud − isocero`."""
    tramos = defaultdict(list)
    for c in casos:
        tramo = int(c["sobre_isocero_m"] // 100) * 100
        tramos[tramo].append(c["nevo"])
    filas = []
    for tramo in sorted(tramos):
        v = tramos[tramo]
        if len(v) < 10:
            continue
        filas.append({"desde_m": tramo, "hasta_m": tramo + 100, "n": len(v),
                      "nevadas": sum(v),
                      "fraccion": round(sum(v) / len(v), 3)})
    # Cruce del 50 %: se interpola entre los dos tramos que lo rodean.
    cruce = None
    for a, b in zip(filas, filas[1:]):
        if a["fraccion"] < 0.5 <= b["fraccion"]:
            fa, fb = a["fraccion"], b["fraccion"]
            ma = a["desde_m"] + 50
            mb = b["desde_m"] + 50
            cruce = round(ma + (0.5 - fa) * (mb - ma) / (fb - fa), 0)
            break
    return {"tramos": filas, "cruce_50pct_m": cruce}


def informe(r: dict) -> str:
    L = [f"Instantes con isocero observado fiable: {r['isoceros']}",
         f"Eventos de precipitación utilizables: {r['eventos']}",
         f"  de ellos con nevada medida: {r['nevadas']} "
         f"({100 * r['nevadas'] / r['eventos']:.1f} %)\n"]
    c = r["curva"]
    L.append(f"{'tramo sobre isocero':>22s} {'n':>6s} {'nevadas':>8s} {'fracción':>9s}")
    for f in c["tramos"]:
        barra = "#" * int(f["fraccion"] * 30)
        L.append(f"{f['desde_m']:+7.0f} a {f['hasta_m']:+7.0f} m "
                 f"{f['n']:6d} {f['nevadas']:8d} {f['fraccion']:9.3f}  {barra}")
    if c["cruce_50pct_m"] is not None:
        L.append(f"\n  La nevada pasa del 50 % a {c['cruce_50pct_m']:+.0f} m "
                 f"del isocero observado")
        L.append(f"  El producto usa          -200 m  (meteo.js:82)")
        d = c["cruce_50pct_m"] - (-200)
        L.append(f"  Diferencia: {d:+.0f} m")
    else:
        L.append("\n  La curva no cruza el 50 % en los tramos con muestra "
                 "suficiente: no se puede fijar la constante.")
    if r.get("por_mes"):
        L.append(f"\n{'mes':>4s} {'eventos':>8s} {'nevadas':>8s} {'cruce':>8s}")
        for mes, v in r["por_mes"].items():
            cr = f"{v['cruce_50pct_m']:+8.0f}" if v["cruce_50pct_m"] is not None else "     n/d"
            L.append(f"{mes:>4s} {v['eventos']:8d} {v['nevadas']:8d} {cr}")
    return "\n".join(L)


def main() -> None:
    ap = argparse.ArgumentParser(description="Cota de nieve medida")
    ap.add_argument("--inviernos", nargs="+", type=int,
                    default=[2021, 2022, 2023, 2024, 2025])
    args = ap.parse_args()

    series: dict[str, dict[str, dict]] = defaultdict(dict)
    for invierno in args.inviernos:
        desde, hasta = ventana(invierno)
        print(f"Temporada {invierno}-{invierno + 1}  ({desde} → {hasta})", flush=True)
        t = descarga_temporada(desde, hasta)
        for codigo, d in t.items():
            series[codigo].update(d)
        for codigo in ESTACIONES:
            if codigo in t:
                print(f"  {codigo} {ESTACIONES[codigo]['nombre']:18s} "
                      f"{len(t[codigo]):6d} marcas", flush=True)

    print("\nCalculando el isocero observado…", flush=True)
    iso = isoceros(dict(series))
    print(f"  {len(iso)} instantes fiables", flush=True)
    casos = eventos(dict(series), iso)
    print(f"  {len(casos)} eventos de precipitación\n", flush=True)

    r = {"isoceros": len(iso), "eventos": len(casos),
         "nevadas": sum(1 for c in casos if c["nevo"]),
         "curva": curva(casos)}
    r["por_mes"] = {}
    for mes in sorted({c["mes"] for c in casos}):
        sub = [c for c in casos if c["mes"] == mes]
        r["por_mes"][mes] = {"eventos": len(sub),
                             "nevadas": sum(1 for c in sub if c["nevo"]),
                             **curva(sub)}
        r["por_mes"][mes].pop("tramos", None)
    r["isocero_observado"] = {
        "mediana_m": round(statistics.median(iso.values()), 0) if iso else None,
        "min_m": round(min(iso.values()), 0) if iso else None,
        "max_m": round(max(iso.values()), 0) if iso else None,
    }
    r["parametros"] = {"precip_min_mm": PRECIP_MIN, "nieve_min_cm": NIEVE_MIN,
                       "ventana_h": VENTANA_H, "min_estaciones": MIN_ESTACIONES,
                       "isocero_rango_m": [ISOCERO_MIN, ISOCERO_MAX]}
    print(informe(r))
    SALIDA.parent.mkdir(exist_ok=True)
    SALIDA.write_text(json.dumps(r, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"\nResumen en {SALIDA.relative_to(RAIZ)}")


if __name__ == "__main__":
    main()
