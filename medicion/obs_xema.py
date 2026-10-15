#!/usr/bin/env python3
"""Descarga observaciones reales de las estaciones XEMA del entorno de
Baqueira Beret y las deja en una tabla ordenada por estación y hora.

Fuente: Servei Meteorològic de Catalunya (Meteocat), red XEMA, publicada en el
portal de datos abiertos de la Generalitat (Socrata). **No necesita clave de
API** — es la misma red que la API de Meteocat, pero por la vía abierta.
  Estaciones: https://analisi.transparenciacatalunya.cat/resource/yqwd-vj5e.json
  Medidas   : https://analisi.transparenciacatalunya.cat/resource/nzvn-apee.json
  Variables : https://analisi.transparenciacatalunya.cat/resource/4fb2-n3yi.json
Licencia: datos abiertos de la Generalitat de Catalunya, atribución a Meteocat.

Histórico disponible: desde 2009 en Bonaigua (Z1), resolución semihoraria.

Uso:
  .venv/bin/python -m medicion.obs_xema                      # ventana por defecto
  .venv/bin/python -m medicion.obs_xema 2026-01-01 2026-03-01
"""
import json
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import certifi
from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
CACHE = RAIZ / "cache" / "obs"
BASE = "https://analisi.transparenciacatalunya.cat/resource/nzvn-apee.json"
CTX = ssl.create_default_context(cafile=certifi.where())

# Estaciones del entorno, de más alta a más baja. La altitud importa: el
# gradiente entre ellas es lo que permite bajar la previsión a cada cota.
#
# `desde` es cuándo empieza la SERIE PUBLICADA de temperatura, comprobada mes
# a mes contra el portal, no la fecha de alta del catálogo: en Bonabé las dos
# se llevan diez meses y pedir datos anteriores devuelve cero sin explicar por
# qué. Es lo que hizo que el análisis de cuatro inviernos no tuviera ningún
# punto entre 1.029 y 2.226 m.
ESTACIONES = {
    "Z7": {"nombre": "Espot", "lat": 42.5341, "lon": 1.0547, "alt": 2519,
           "desde": "2002-03", "estado": "operativa"},
    "Z5": {"nombre": "Certascan", "lat": 42.7003, "lon": 1.2720, "alt": 2398,
           "desde": "2000-11", "estado": "operativa"},
    "Z1": {"nombre": "Bonaigua", "lat": 42.6469, "lon": 0.9849, "alt": 2262,
           "desde": "1997-11", "estado": "operativa"},
    "VS": {"nombre": "Lac Redon", "lat": 42.6384, "lon": 0.7789, "alt": 2245,
           "desde": "1999-07", "estado": "operativa"},
    "Z6": {"nombre": "Sasseuva", "lat": 42.7701, "lon": 0.7320, "alt": 2226,
           "desde": "2001-09", "estado": "operativa"},
    # La única de media montaña, y por eso importa: tapa el hueco entre
    # 1.029 y 2.226 m. Alta en el catálogo el 2024-09-19, pero la serie de
    # temperatura NO empieza hasta mediados de julio de 2025 (comprobado:
    # cero lecturas de sep-2024 a jun-2025, 57 % en julio de 2025 y 100 %
    # desde agosto). Sigue teniendo huecos: en octubre de 2026 publicó 8 de
    # los 14 primeros días.
    "YT": {"nombre": "Bonabé", "lat": 42.7509, "lon": 1.0753, "alt": 1691,
           "desde": "2025-07", "estado": "operativa, con huecos"},
    "YN": {"nombre": "Vielha - Elipòrt", "lat": 42.6974, "lon": 0.8020,
           "alt": 1029, "desde": "2021-03", "estado": "operativa"},
    # DESMANTELADA según el catálogo de la XEMA. Se deja declarada para que
    # quede constancia de por qué no devuelve nada, en vez de borrarla y que
    # alguien la vuelva a añadir dentro de un año.
    "CU": {"nombre": "Vielha", "lat": 42.6986, "lon": 0.7940, "alt": 1002,
           "desde": "1996-02", "estado": "desmantelada"},
}

# Variables que importan para decidir dónde esquiar
# Ojo con el viento: las estaciones de montaña de la XEMA no miden todas a la
# misma altura. Bonaigua, Certascan, Sasseuva, Bonabe y Vielha-Eliport miden a
# 6 m (mastil mas bajo, por la nieve); Espot y Lac Redon a 10 m. Hay que traer
# las tres alturas y luego normalizarlas a una comun (ver vientos.py).
VARIABLES = {
    "32": "temp_c",
    "33": "humedad_pct",
    "35": "precip_mm",
    "36": "irradiancia_wm2",
    "38": "nieve_suelo_cm",
    # viento a 10 m
    "30": "viento10_ms", "50": "racha10_ms", "31": "dir10",
    # viento a 6 m
    "48": "viento6_ms", "53": "racha6_ms", "49": "dir6",
    # viento a 2 m
    "46": "viento2_ms", "56": "racha2_ms", "47": "dir2",
}

PAGINA = 15000  # paginas mas pequenas: con 50k el servidor agota el tiempo


def descarga_estacion(codigo, desde, hasta, variables=None):
    """Las variables de una estación en la ventana, paginando.

    `variables` limita la consulta a esos códigos. Pedir sólo lo que se va a
    usar no es cosmética: para analizar varios inviernos de temperatura, traer
    las trece variables multiplica por trece la descarga y el servidor agota
    el tiempo de espera.
    """
    variables = variables or VARIABLES
    filas = []
    offset = 0
    while True:
        consulta = {
            "$select": "data_lectura,codi_variable,valor_lectura",
            "$where": (f"codi_estacio='{codigo}' AND "
                       f"data_lectura >= '{desde}T00:00:00' AND "
                       f"data_lectura < '{hasta}T00:00:00' AND "
                       # codi_variable es columna de texto: hay que entrecomillar
                       f"codi_variable in({','.join(repr(v) for v in variables)})"),
            "$order": "data_lectura",
            "$limit": PAGINA,
            "$offset": offset,
        }
        url = BASE + "?" + urllib.parse.urlencode(consulta)
        espera = 3.0
        for intento in range(5):
            try:
                with urllib.request.urlopen(url, timeout=180, context=CTX) as r:
                    trozo = json.loads(r.read())
                break
            except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, OSError) as e:
                if intento == 4:
                    raise
                print(f"    reintento ({e}) en {espera:.0f}s")
                time.sleep(espera)
                espera *= 1.8
        filas.extend(trozo)
        if len(trozo) < PAGINA:
            break
        offset += PAGINA
        time.sleep(0.4)
    return filas


def a_tabla(filas):
    """De (hora, variable, valor) a {hora: {variable: valor}}."""
    por_hora = {}
    for f in filas:
        t = f["data_lectura"][:16]  # AAAA-MM-DDTHH:MM
        nombre = VARIABLES.get(str(f["codi_variable"]))
        if not nombre:
            continue
        try:
            valor = float(f["valor_lectura"])
        except (TypeError, ValueError):
            continue
        por_hora.setdefault(t, {})[nombre] = valor
    return dict(sorted(por_hora.items()))


def main():
    desde = sys.argv[1] if len(sys.argv) > 2 else "2026-01-01"
    hasta = sys.argv[2] if len(sys.argv) > 2 else "2026-04-01"
    CACHE.mkdir(exist_ok=True)
    print(f"Observaciones XEMA de {desde} a {hasta}\n")

    resumen = {}
    for codigo, info in ESTACIONES.items():
        destino = CACHE / f"{codigo}_{desde}_{hasta}.json"
        if destino.exists():
            tabla = json.loads(destino.read_text())["datos"]
            print(f"  {codigo} {info['nombre']:18s} {len(tabla):6d} horas (cache)")
        else:
            filas = descarga_estacion(codigo, desde, hasta)
            tabla = a_tabla(filas)
            escribe_json(destino,
                         {"estacion": codigo, **info, "desde": desde, "hasta": hasta,
                          "fuente": "Meteocat XEMA via datos abiertos de la Generalitat",
                          "datos": tabla}, marca=False)
            print(f"  {codigo} {info['nombre']:18s} {len(tabla):6d} horas "
                  f"({len(filas)} lecturas, {destino.stat().st_size/1024:.0f} KB)")
            time.sleep(0.8)

        # cobertura por variable: saber de qué nos podemos fiar
        conteo = {}
        for registros in tabla.values():
            for k in registros:
                conteo[k] = conteo.get(k, 0) + 1
        resumen[codigo] = {"horas": len(tabla), "variables": conteo}

    print("\nCobertura por variable (horas con dato):")
    nombres = sorted({v for r in resumen.values() for v in r["variables"]})
    print(f"  {'est':4s} {'horas':>6s} " + " ".join(f"{n[:9]:>9s}" for n in nombres))
    for codigo, r in resumen.items():
        print(f"  {codigo:4s} {r['horas']:6d} " +
              " ".join(f"{r['variables'].get(n, 0):9d}" for n in nombres))


if __name__ == "__main__":
    main()
