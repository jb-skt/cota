#!/usr/bin/env python3
"""Exporta la previsión de la app desde el motor COTA: web/datos/prevision.json.

Es la ÚNICA fuente meteorológica de la landing: el panorama, el resumen del
día, la tabla por horas y las fichas leen este fichero. Sustituye a
`cotas.json`, que salía de Open-Meteo. El formato por sector y cota es el
mismo que pinta la app, así que el panorama y las fichas siguen leyendo un
único objeto y no pueden contradecirse.

Qué hace, en orden, para cada uno de los doce puntos de Baqueira:

1. Toma la última pasada completa de GFS, IFS e ICON-EU del Weather Engine
   (`datos_cota/cota.sqlite`).
2. **Baja la temperatura de cada modelo a la cota real** con su propio perfil
   vertical (`cota/descenso.py`, validado contra la XEMA).
3. Lleva cada modelo a un eje **horario**. El GFS se ingiere cada hora; el IFS
   y el ICON-EU cada 3 h, y entre dos pasos publicados se interpola en el
   tiempo (lineal; la dirección del viento por componentes; la visibilidad en
   escala logarítmica). La precipitación y las rachas NO se interpolan: el
   modelo las da para el intervalo entre pasos, y ese valor vale para cada
   hora del intervalo. Nunca se rellena un hueco de más de 3 h.
4. **Consenso COTA** (`cota/consenso.py`): la temperatura, media de los
   modelos (mediana si discrepan); por mediana
   precipitación y su fase en la cota, viento, rachas y nubosidad. La
   visibilidad, por mediana en escala logarítmica, que con dos modelos es la
   media geométrica: 200 m y 20 km dan 2 km, no 10 km, que escondería la
   niebla.
5. Deriva lo que ningún modelo publica tal cual, y lo declara:
   punto de rocío en la cota (temperatura en la cota menos la diferencia
   temperatura–rocío del modelo) y nieve en cm (precipitación × 10:1 si la
   fase es nieve, la mitad si es mixta).

Aparte, en `observado`, las 72 h anteriores medidas en la XEMA de Bonaigua
(`pipeline/observado.py`): es lo que la web enseña al desplazar la tabla
hacia atrás, rotulado «Observado» y nunca mezclado con la previsión.

Lo que falta en un modelo no se rellena con otro: cuenta con los que lo
tengan, y `miembros` dice cuántos son.

Otras estaciones del catálogo (`cota/estaciones.py`) con `--estacion`: la
misma previsión, en `web/datos/<estacion>/prevision.json` (la lee la portada
con `?estacion=`; no se publicó hasta tener página). Sus nombres y
referencias salen del catálogo y no del panorama, y sin estación de
observación abierta no hay `observado` y la nieve acumulada es «sin datos»
(nunca se toma la de otra estación). La ingesta es una sola para todas: los
modelos ya bajan todos los puntos del catálogo (`cota/ingesta.py`).

Uso:
  .venv/bin/python -m pipeline.export_prevision
  .venv/bin/python -m pipeline.export_prevision --estacion formigal-panticosa
"""
from __future__ import annotations

import argparse
import json
import math
import sqlite3
import statistics
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from cota import consenso as C
from cota.descenso import gradiente_local, temperatura_en_punto
from cota.estaciones import catalogo
from cota import parte_aramon as PA
from cota import parte_atudem as PT
from cota.registro import APROBADA, FUENTES
from cota.escritura import escribe_json
from pipeline.export_modelos import MODELOS, PROVEEDOR, PERFIL, ultimas_pasadas
from pipeline.observado import nieve_en_suelo, observado

RAIZ = Path(__file__).resolve().parent.parent
BD = RAIZ / "datos_cota" / "cota.sqlite"
DESTINO = RAIZ / "web" / "datos" / "prevision.json"
PANORAMA = RAIZ / "web" / "datos" / "panorama.json"
PILOTO = "baqueira-beret"     # la de la web: sus nombres salen del panorama

DIAS = 3                      # hoy y los dos siguientes, de 00 a 23 h locales
DIAS_LARGO = 14               # con los días 4–14 a paso de 6 h (ver `largo`)
PASO_LARGO_H = 6
DIA_TENDENCIA = 8             # desde el día 8 la web lo rotula «Tendencia»
MIN_MIEMBROS_LARGO = 2        # con un solo modelo no se publica: no es consenso
HUECO_MAX_H = 3               # más separación que esto no se interpola
PASADA_VIEJA_H = 36           # una pasada más antigua no entra en el consenso

from cota.descenso import NIVELES_PERFIL  # noqa: E402
HUMEDAD = tuple(f"humedad_{n}hPa" for n in NIVELES_PERFIL)

VARIABLES = ("temperatura_2m", "punto_rocio_2m", "altitud_modelo_m",
             "precipitacion_intensidad", "viento_velocidad_10m",
             "viento_direccion_10m", "viento_racha_10m", "nubosidad_total",
             "nubosidad_baja", "nubosidad_media", "nubosidad_alta",
             "visibilidad", "nivel_congelacion") + PERFIL + HUMEDAD

# Cómo se lleva cada magnitud a una hora que el modelo no publicó.
LINEAL = ("temperatura", "spread", "viento", "nubosidad", "nubosidadBaja",
          "nubosidadMedia", "nubosidadAlta", "congelacion", "humedadCota")
LOGARITMICA = ("visibilidad",)
POR_INTERVALO = ("precipitacion", "rachas")      # vale para todo el intervalo


def _dt(iso: str) -> datetime:
    return datetime.fromisoformat(iso.replace("Z", "+00:00"))


def _iso(d: datetime) -> str:
    return d.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def lee(cx, modelo: str, run: str, lat: float, lon: float) -> dict[datetime, dict]:
    """{instante: {variable: valor}} de una pasada en un punto."""
    q = f"""select valid_time_utc, variable, value from previsiones
            where model_id=? and run_time_utc=? and derivation_method is null
              and abs(latitude-?)<1e-4 and abs(longitude-?)<1e-4
              and quality_status in ('ok','sospechoso')
              and variable in ({','.join('?' * len(VARIABLES))})"""
    fuera: dict[datetime, dict] = defaultdict(dict)
    for v, var, val in cx.execute(q, (modelo, run, lat, lon, *VARIABLES)):
        fuera[_dt(v)][var] = val
    return fuera


def humedad_en_cota(reg: dict, altitud: float) -> float | None:
    """Humedad del aire (%) a la altura de la cota, interpolada entre los dos
    niveles de presión que la rodean. Fuera del perfil no se estira."""
    niveles = sorted((reg[f"altura_{n}hPa"], reg[f"humedad_{n}hPa"]) for n in NIVELES_PERFIL
                     if reg.get(f"altura_{n}hPa") is not None and reg.get(f"humedad_{n}hPa") is not None)
    for (z0, h0), (z1, h1) in zip(niveles, niveles[1:]):
        if z0 <= altitud <= z1:
            return min(100.0, h0 + (h1 - h0) * (altitud - z0) / (z1 - z0))
    return None


def publicado(reg: dict, altitud: float) -> dict:
    """Lo que dice un modelo en un paso publicado, ya en la cota real."""
    t2m, orog = reg.get("temperatura_2m"), reg.get("altitud_modelo_m")
    t = None
    if t2m is not None and orog is not None:
        t = temperatura_en_punto(t2m, orog, altitud, gradiente_local(reg), reg)
    td = reg.get("punto_rocio_2m")
    kmh = lambda ms: None if ms is None else ms * 3.6
    d = reg.get("viento_direccion_10m")
    v = kmh(reg.get("viento_velocidad_10m"))
    u_ = vv = None
    if d is not None and v is not None:
        # componentes «hacia dónde va» para poder promediar sin el salto 359→0
        u_ = -v * math.sin(math.radians(d))
        vv = -v * math.cos(math.radians(d))
    return {
        "temperatura": t,
        "spread": None if (t2m is None or td is None) else max(0.0, t2m - td),
        "viento": v, "u": u_, "v": vv,
        "rachas": kmh(reg.get("viento_racha_10m")),
        "precipitacion": reg.get("precipitacion_intensidad"),
        "nubosidad": reg.get("nubosidad_total"),
        "nubosidadBaja": reg.get("nubosidad_baja"),
        "nubosidadMedia": reg.get("nubosidad_media"),
        "nubosidadAlta": reg.get("nubosidad_alta"),
        "visibilidad": reg.get("visibilidad"),
        "humedadCota": humedad_en_cota(reg, altitud),
        "congelacion": reg.get("nivel_congelacion"),
    }


def a_hora(pasos: dict[datetime, dict], h: datetime) -> tuple[dict, bool]:
    """Valores del modelo a la hora h y si son publicados (False = interpolados)."""
    if h in pasos:
        return pasos[h], True
    antes = max((t for t in pasos if t < h), default=None)
    despues = min((t for t in pasos if t > h), default=None)
    fuera: dict = {}
    if despues is not None and (antes is None or despues - antes <= timedelta(hours=HUECO_MAX_H)):
        # Por intervalo: el valor publicado en `despues` cubre (antes, despues].
        if antes is not None:
            for k in POR_INTERVALO:
                fuera[k] = pasos[despues].get(k)
    if antes is None or despues is None or despues - antes > timedelta(hours=HUECO_MAX_H):
        return fuera, False
    f = (h - antes) / (despues - antes)
    a, b = pasos[antes], pasos[despues]

    def lin(k):
        if a.get(k) is None or b.get(k) is None:
            return None
        return a[k] + (b[k] - a[k]) * f

    for k in LINEAL + ("u", "v"):
        fuera[k] = lin(k)
    for k in LOGARITMICA:
        if a.get(k) and b.get(k):
            fuera[k] = math.exp(math.log(a[k]) + (math.log(b[k]) - math.log(a[k])) * f)
    return fuera, False


def _med(vals):
    v = [x for x in vals if x is not None]
    return statistics.median(v) if v else None


def _med_log(vals):
    v = [x for x in vals if x is not None and x > 0]
    return math.exp(statistics.median(math.log(x) for x in v)) if v else None


def _r(x, nd=1):
    return None if x is None else round(x, nd)


def consenso_hora(por_modelo: dict[str, dict]) -> dict:
    """Consenso COTA de una hora en un punto."""
    c = C.consenso({m: {"temperatura": v.get("temperatura"),
                        "precipitacion": v.get("precipitacion"),
                        "viento": v.get("viento"), "racha": v.get("rachas"),
                        "nubosidad": v.get("nubosidad")}
                    for m, v in por_modelo.items()})
    col = lambda k: [v.get(k) for v in por_modelo.values()]
    t = c["temperatura"]
    spread = _med(col("spread"))
    us, vs = [x for x in col("u") if x is not None], [x for x in col("v") if x is not None]
    direccion = None
    if us and vs:
        mu, mv = sum(us) / len(us), sum(vs) / len(vs)
        if math.hypot(mu, mv) > 0.1:
            direccion = (math.degrees(math.atan2(-mu, -mv)) + 360) % 360
    p = c["precipitacion"]
    nieve = None
    if p is not None:
        nieve = 0.0
        if c["fase"] == "nieve":
            nieve = p * C.NIEVE_POR_MM
        elif c["fase"] == "mixta":
            nieve = p * C.NIEVE_POR_MM * 0.5
    return {
        "temperatura": t,
        "rocio": None if (t is None or spread is None) else round(t - spread, 1),
        "viento": c["viento"], "rachas": c["racha"],
        "direccion": _r(direccion, 0),
        "precipitacion": p, "fase": c["fase"], "nieve": _r(nieve, 2),
        "nubosidad": c["nubosidad"],
        "nubosidadBaja": _r(_med(col("nubosidadBaja")), 0),
        "nubosidadMedia": _r(_med(col("nubosidadMedia")), 0),
        "nubosidadAlta": _r(_med(col("nubosidadAlta")), 0),
        "visibilidad": _r(_med_log(col("visibilidad")), -1),
        "humedadCota": _r(_med(col("humedadCota")), 0),
        "congelacion": _r(_med(col("congelacion")), -1),
        "miembros": len(c["miembros"]),
        "acuerdo": c["acuerdo"]["nivel"],
        "modelos": [MODELOS[m]["nombre"] for m in c["miembros"] if m in MODELOS],
        "tMinModelos": _r(min(x for x in col("temperatura") if x is not None), 1)
                       if t is not None else None,
        "tMaxModelos": _r(max(x for x in col("temperatura") if x is not None), 1)
                       if t is not None else None,
    }


def ventana(pasos: dict[datetime, dict], a: datetime, b: datetime) -> tuple[float | None, float | None]:
    """Precipitación media (mm/h) y racha máxima de un modelo en (a, b].

    Sólo con pasos publicados: el valor de un paso cubre el intervalo desde el
    paso anterior. Si los pasos no cubren la ventana entera (el ICON-EU
    acaba en 120 h), no hay valor: no se estira.
    """
    total, cubierto, racha, precip_ok = 0.0, 0.0, None, True
    previo = None
    for t in sorted(pasos):
        if previo is not None:
            lo, hi = max(previo, a), min(t, b)
            if hi > lo:
                horas = (hi - lo).total_seconds() / 3600
                cubierto += horas
                p = pasos[t].get("precipitacion")
                if p is None:
                    precip_ok = False
                else:
                    total += p * horas
                r = pasos[t].get("rachas")
                if r is not None:
                    racha = r if racha is None else max(racha, r)
        previo = t
    largo_h = (b - a).total_seconds() / 3600
    if cubierto < largo_h - 1e-6:
        return None, None
    return (total / largo_h if precip_ok else None), racha


def bloque(pasos: dict[datetime, dict], t: datetime) -> dict | None:
    """Lo que dice un modelo en el bloque de 6 h que acaba en t: lo
    instantáneo en t (paso publicado, sin interpolar) y la precipitación y la
    racha de la ventana entera."""
    if t not in pasos:
        return None
    vals = dict(pasos[t])
    vals["precipitacion"], vals["rachas"] = ventana(
        pasos, t - timedelta(hours=PASO_LARGO_H), t)
    return vals


SERIES_LARGO = ("temperatura", "tMinModelos", "tMaxModelos", "viento", "rachas",
                "direccion", "precipitacion", "fase", "nieve", "nubosidad",
                "nubosidadBaja", "visibilidad", "humedadCota", "congelacion", "miembros",
                "acuerdo", "modelos")


def largo_punto(por_modelo: dict[str, dict], instantes: list[datetime]) -> dict:
    """Series de 6 h de un punto (días 4–14). Precipitación y nieve, en total
    del bloque (mm y cm en 6 h), no por hora."""
    series = {k: [None] * len(instantes) for k in SERIES_LARGO}
    for i, t in enumerate(instantes):
        b = {m: v for m, pasos in por_modelo.items()
             if (v := bloque(pasos, t)) is not None and v.get("temperatura") is not None}
        if len(b) < MIN_MIEMBROS_LARGO:
            continue
        c = consenso_hora(b)
        for k in SERIES_LARGO:
            series[k][i] = c[k]
        for k in ("precipitacion", "nieve"):
            if c[k] is not None:
                series[k][i] = round(c[k] * PASO_LARGO_H, 1)
    return series


def dias_punto(series: dict, dia_de: list[str], fechas: list[str]) -> dict:
    """Resumen por día de las series de 6 h: lo que pinta la «Tendencia».

    Un día sólo se resume si tiene sus cuatro bloques. Máxima y mínima salen
    de cuatro valores cada 6 h: los extremos reales pueden ser más marcados.
    """
    fuera = {k: [] for k in ("tMax", "tMin", "tMinModelos", "tMaxModelos",
                             "precipitacion", "nieve", "viento", "rachas",
                             "nubosidad", "congelacion", "miembros", "acuerdo",
                             "modelos")}
    orden = {"coinciden": 0, "discrepan_algo": 1, "discrepan": 2}
    for f in fechas:
        idx = [i for i, d in enumerate(dia_de) if d == f]
        t = [series["temperatura"][i] for i in idx]
        if len(idx) < 4 or any(v is None for v in t):
            for k in fuera:
                fuera[k].append(None)
            continue
        col = lambda k: [series[k][i] for i in idx if series[k][i] is not None]
        suma = lambda k: (round(sum(col(k)), 1)
                          if len(col(k)) == len(idx) else None)
        maximo = lambda k: max(col(k)) if col(k) else None
        acuerdos = col("acuerdo")
        fuera["tMax"].append(max(t))
        fuera["tMin"].append(min(t))
        fuera["tMinModelos"].append(min(col("tMinModelos")))
        fuera["tMaxModelos"].append(max(col("tMaxModelos")))
        fuera["precipitacion"].append(suma("precipitacion"))
        fuera["nieve"].append(suma("nieve"))
        fuera["viento"].append(maximo("viento"))
        fuera["rachas"].append(maximo("rachas"))
        fuera["nubosidad"].append(_r(statistics.fmean(col("nubosidad")), 0)
                                  if col("nubosidad") else None)
        fuera["congelacion"].append(_r(statistics.median(col("congelacion")), -1)
                                    if col("congelacion") else None)
        fuera["miembros"].append(min(col("miembros")))
        fuera["acuerdo"].append(max(acuerdos, key=orden.get) if acuerdos else None)
        fuera["modelos"].append(sorted({m for i in idx for m in series["modelos"][i]}))
    return fuera


SERIES = ("temperatura", "rocio", "viento", "rachas", "direccion", "precipitacion",
          "fase", "nieve", "nubosidad", "nubosidadBaja", "nubosidadMedia",
          "nubosidadAlta", "visibilidad", "humedadCota", "congelacion", "miembros", "acuerdo")


def destino_de(estacion: str) -> Path:
    """La piloto sigue en `web/datos/prevision.json`; las demás, cada una en su
    carpeta de `web/datos/` (web/mundo/datos.js → ESTACIONES)."""
    return DESTINO if estacion == PILOTO else RAIZ / "web" / "datos" / estacion / "prevision.json"


# El parte oficial de cada estación sin sensor abierto: la web lo enlaza
# cuando COTA no puede dar el espesor (prevision.js → sueloDelDia).
PARTES_OFICIALES = {"formigal-panticosa": PA.URL,
                    "sierra-nevada": FUENTES["sierranevada_parte"].url_base,
                    "cerler": PA.PAGINAS["cerler"][0],
                    "grandvalira": FUENTES["grandvalira_parte"].url_base,
                    "astun-candanchu": FUENTES["astuncandanchu_parte"].url_base}


def sin_observacion(estacion) -> dict:
    """`nieve_suelo` de una estación sin sensor de nieve abierto: «sin datos».
    Mismas claves que `pipeline/observado.py → nieve_en_suelo`, más
    `parte_url`: el parte oficial, que sí da el espesor."""
    url = PARTES_OFICIALES.get(estacion.id)
    return {"estacion": None, "fuente": None, "umbrales_cm": None,
            "metodo": (f"{estacion.nombre} no tiene todavía una estación de observación "
                       "abierta que COTA pueda usar (cota/registro.py)."
                       + (" El espesor lo da el parte de la estación." if url else
                          " Sin sensor no se da espesor de nieve acumulada.")),
            "lecturas": 0, "cm": None, "estado": "sin_datos", "hasta": None,
            "parte_url": url}


PARTE_FORMIGAL = RAIZ / "web" / "datos" / "formigal-panticosa" / "parte.json"


def nieve_aramon(estacion, ahora: datetime) -> dict:
    """La nieve acumulada de las estaciones de Aramón (Formigal y, desde el
    2026-12-14, Cerler): del parte de la estación si la fuente está aprobada y el
    parte sirve (pipeline/parte_aramon.py lo escribe antes); si no, «sin
    datos» con el enlace al parte."""
    ruta = PARTE_FORMIGAL if estacion.id == "formigal-panticosa" else RAIZ / "web" / "datos" / estacion.id / "parte.json"
    if FUENTES["aramon_parte"].estado == APROBADA and ruta.exists():
        try:
            n = PA.nieve_suelo(json.loads(ruta.read_text()), ahora)
        except (ValueError, KeyError) as e:
            print(f"  parte de {estacion.nombre} ilegible: {e}")
            n = None
        if n:
            return n
    return sin_observacion(estacion)


def nieve_atudem(estacion, ahora: datetime) -> dict:
    """La nieve acumulada de las estaciones sin sensor ni parte propio leído
    (Astún-Candanchú y Sierra Nevada): del parte que publica ATUDEM
    (pipeline/parte_atudem.py lo escribe antes), con las mismas reglas que el
    de Aramón: cerrada o parte de más de 30 h, «sin datos». Si no sirve, «sin
    datos» con el enlace al parte de la estación."""
    ruta = RAIZ / "web" / "datos" / estacion.id / "parte_atudem.json"
    if FUENTES["atudem_parte"].estado == APROBADA and ruta.exists():
        try:
            n = PA.nieve_suelo(json.loads(ruta.read_text()), ahora)
        except (ValueError, KeyError) as e:
            print(f"  parte de ATUDEM de {estacion.nombre} ilegible: {e}")
            n = None
        if n:
            return n
    return sin_observacion(estacion)


def main(estacion: str = PILOTO) -> None:
    est = catalogo()[estacion]
    destino = destino_de(estacion)
    if not any(p.altitud_m is not None for p in est.puntos):
        raise SystemExit(f"{est.nombre} no tiene ningún punto con altitud verificada: "
                         "sin la cota real no hay previsión que publicar.")
    zona = ZoneInfo(est.zona_horaria)
    cx = sqlite3.connect(f"file:{BD}?mode=ro", uri=True)
    ahora = datetime.now(timezone.utc)
    pasadas = {m: r for m, r in ultimas_pasadas(cx).items()
               if ahora - _dt(r) <= timedelta(hours=PASADA_VIEJA_H)}
    if not pasadas:
        raise SystemExit("No hay ninguna pasada reciente en el Weather Engine: "
                         "no se publica una previsión vieja como si fuera de hoy.")

    hoy = ahora.astimezone(zona).replace(hour=0, minute=0, second=0, microsecond=0)
    # Con zoneinfo, sumar horas a una fecha local no cruza bien el cambio de
    # hora; se pasa por UTC, que es lo que de verdad avanza de hora en hora.
    utc0 = hoy.astimezone(timezone.utc)
    instantes = [utc0 + timedelta(hours=k) for k in range(24 * DIAS)]
    locales = [t.astimezone(zona) for t in instantes]

    # Días 4–14: bloques de 6 h que acaban a las 00, 06, 12 y 18 UTC, que es
    # donde los tres modelos tienen paso publicado. Cada bloque cuenta para el
    # día local de su punto medio.
    fechas_largo = [(hoy + timedelta(days=d)).date().isoformat()
                    for d in range(DIAS, DIAS_LARGO)]
    t6 = utc0.replace(hour=utc0.hour - utc0.hour % PASO_LARGO_H) + timedelta(hours=PASO_LARGO_H)
    instantes6, dia_de = [], []
    while True:
        dia = (t6 - timedelta(hours=PASO_LARGO_H / 2)).astimezone(zona).date().isoformat()
        if dia > fechas_largo[-1]:
            break
        if dia >= fechas_largo[0]:
            instantes6.append(t6)
            dia_de.append(dia)
        t6 += timedelta(hours=PASO_LARGO_H)
    ultimo_largo = -1

    nivel_de = {"alta": "alta", "media": "media", "base": "baja"}
    if estacion == PILOTO:
        pano = json.loads(PANORAMA.read_text())
        nombres = {s["id"]: s["nombre"] for s in pano["sectores"]}
        refs = {(s["id"], n): s["cotas"][n]["ref"] for s in pano["sectores"]
                for n in ("alta", "media", "baja")}
    else:
        nombres = dict(est.sectores)
        refs = {(p.sector, nivel_de[p.exposicion]):
                p.nombre.removeprefix(f"{nombres.get(p.sector, '')} · ")
                for p in est.puntos}

    sectores: dict[str, dict] = {}
    ultima_con_dato = -1
    for p in est.puntos:
        if p.altitud_m is None:
            continue
        por_modelo = {}
        for m, run in pasadas.items():
            crudo = lee(cx, m, run, p.lat, p.lon)
            por_modelo[m] = {t: publicado(reg, p.altitud_m) for t, reg in crudo.items()}

        series = {k: [None] * len(instantes) for k in SERIES}
        for i, h in enumerate(instantes):
            hora = {}
            for m, pasos in por_modelo.items():
                vals, _ = a_hora(pasos, h)
                if vals.get("temperatura") is not None or vals.get("precipitacion") is not None:
                    hora[m] = vals
            if not hora:
                continue
            c = consenso_hora(hora)
            if c["temperatura"] is not None:
                ultima_con_dato = max(ultima_con_dato, i)
            for k in SERIES:
                series[k][i] = c[k]

        largo = largo_punto(por_modelo, instantes6)
        con_dato = [i for i, v in enumerate(largo["temperatura"]) if v is not None]
        if con_dato:
            ultimo_largo = max(ultimo_largo, con_dato[-1])

        nivel = nivel_de[p.exposicion]
        sec = sectores.setdefault(p.sector, {"nombre": nombres.get(p.sector, p.sector),
                                             "cotas": {}})
        sec["cotas"][nivel] = {
            "m": round(p.altitud_m), "ref": refs.get((p.sector, nivel), p.nombre),
            "lat": p.lat, "lon": p.lon, "series": series,
            "largo": {"series": largo, "dias": dias_punto(largo, dia_de, fechas_largo)},
        }

    # Se corta donde ningún modelo llega: no se publican horas vacías.
    n = ultima_con_dato + 1
    for sec in sectores.values():
        for c in sec["cotas"].values():
            c["series"] = {k: v[:n] for k, v in c["series"].items()}

    # Igual en el tramo largo: se corta en el último bloque con consenso, y
    # los días sin resumen completo al final no se publican.
    n6 = ultimo_largo + 1
    dias_con = [f for k, f in enumerate(fechas_largo)
                if any(c["largo"]["dias"]["tMax"][k] is not None
                       for sec in sectores.values() for c in sec["cotas"].values())]
    nd = fechas_largo.index(dias_con[-1]) + 1 if dias_con else 0
    for sec in sectores.values():
        for c in sec["cotas"].values():
            c["largo"]["series"] = {k: v[:n6] for k, v in c["largo"]["series"].items()}
            c["largo"]["dias"] = {k: v[:nd] for k, v in c["largo"]["dias"].items()}

    citas = [FUENTES[PROVEEDOR[m]].cita for m in MODELOS if m in pasadas]
    salida = {
        "generado_en": _iso(ahora),
        "zona_horaria": est.zona_horaria,
        "origen": "cota",
        "horas": [t.strftime("%Y-%m-%dT%H:%M") for t in locales[:n]],
        "horas_utc": [_iso(t) for t in instantes[:n]],
        "pasadas": {MODELOS[m]["nombre"]: r for m, r in pasadas.items()},
        # Se muestra tal cual en el pie de la portada: sin «·» (docs/GUIA_EDITORIAL.md).
        "atribucion": "Motor COTA con datos de " + "; ".join(c.replace(" · ", ", ") for c in citas),
        "metodo": ("Consenso COTA: cada modelo se baja a la cota real con su perfil "
                   "vertical y se combinan. GFS cada hora; IFS e ICON-EU "
                   "cada 3 h, interpolados en el tiempo entre pasos publicados."),
        "aviso_modificacion": ("Valores modificados por COTA: bajados de cota, "
                               "interpolados en el tiempo y combinados."),
        "variables": {
            "temperatura": "Media de los modelos, cada uno bajado a la cota real; si discrepan más de 3,5 °C, su mediana.",
            "rocio": "Derivado: temperatura en la cota menos la diferencia temperatura–rocío mediana de los modelos.",
            "viento": "Mediana de los modelos en su celda, a 10 m. Sin ajuste por exposición.",
            "rachas": "Mediana de las rachas de los modelos.",
            "direccion": "Media vectorial de las direcciones de los modelos.",
            "precipitacion": "Mediana de la intensidad, mm/h.",
            "fase": "Según la temperatura en la cota: nieve ≤ +0,5 °C (convención), lluvia ≥ +1,5 °C (medido).",
            "nieve": "Estimación: precipitación × 10:1 con fase nieve, la mitad si es mixta. cm/h.",
            "nubosidad": "Mediana de los modelos, %.",
            "nubosidadBaja": "Mediana de GFS e ICON-EU (el IFS abierto no la publica).",
            "visibilidad": "La del GFS, m (ni el IFS abierto ni el ICON-EU la publican).",
            "humedadCota": ("Humedad del aire a la altura de la cota, %: mediana de los modelos, "
                            "interpolada entre niveles de presión. Desde 89 % la cota se da por "
                            "dentro de la nube (datos_cota/niebla_cota.json)."),
            "congelacion": "Isocero del modelo (GFS e ICON-EU), mediana, m.",
            "miembros": "Cuántos modelos entran en el consenso a esa hora.",
        },
        "largo": {
            "paso_h": PASO_LARGO_H,
            "horas": [t.astimezone(zona).strftime("%Y-%m-%dT%H:%M") for t in instantes6[:n6]],
            "horas_utc": [_iso(t) for t in instantes6[:n6]],
            "dia": dia_de[:n6],
            "dias": fechas_largo[:nd],
            "tramo_dia": ["tendencia" if DIAS + 1 + k >= DIA_TENDENCIA else "6h"
                          for k in range(nd)],
            "dia_tendencia": DIA_TENDENCIA,
            "primer_dia": DIAS + 1,
            "min_miembros": MIN_MIEMBROS_LARGO,
            "metodo": ("Días 4 a 14. Bloques de 6 h que acaban a las 00, 06, 12 y 18 UTC "
                       "(la hora de `horas` es el final del bloque). Lo instantáneo "
                       "(temperatura, viento, nubes, visibilidad, isocero) es el paso "
                       "publicado de cada modelo, sin interpolar; precipitación y nieve "
                       "son el total del bloque, y la racha la máxima. Mismo descenso a "
                       "la cota y el mismo consenso que las horas. Un bloque con menos de "
                       f"{MIN_MIEMBROS_LARGO} modelos no se publica. ICON-EU llega a 120 h; "
                       "desde ahí sólo quedan GFS e IFS, y el consenso es su media "
                       "corregida de sesgo, con errores correlacionados: por eso se rotula y se da el "
                       "rango entre modelos. Del IFS sólo se usan las pasadas 00 y 12Z, las "
                       "que llegan a 360 h."),
            "tendencia": (f"Desde el día {DIA_TENDENCIA}: resumen por día de los cuatro "
                          "bloques. Máxima y mínima de cuatro valores cada 6 h (los "
                          "extremos reales pueden ser más marcados). Sin precisión "
                          "medida todavía: ver verificación."),
            "variables": {
                "precipitacion": "mm en el bloque de 6 h (en `dias`, en el día).",
                "nieve": "cm en el bloque (estimación 10:1 como en las horas).",
                "tMinModelos": "La temperatura más baja de los modelos que entran.",
                "tMaxModelos": "La más alta: el rango es la discrepancia entre modelos.",
                "miembros": "Cuántos modelos entran; `modelos`, cuáles.",
            },
        },
        "sectores": sectores,
    }
    if estacion == PILOTO:
        # La XEMA de Bonaigua es de Baqueira: a otra estación no se le presta.
        salida["observado"] = observado(ahora)
        # Sin nieve no hay «día de esquí»: la web lo lee de aquí (prevision.js).
        salida["nieve_suelo"] = nieve_en_suelo(salida["observado"])
    else:
        salida = {"estacion": {"id": est.id, "nombre": est.nombre,
                               "fuente": est.fuente}, **salida}
        salida["observado"] = None
        salida["nieve_suelo"] = (nieve_aramon(est, ahora) if est.id in PA.PAGINAS
                                 else nieve_atudem(est, ahora) if est.id in PT.ESTACIONES
                                 else sin_observacion(est))
    escribe_json(destino, salida, separators=(",", ":"))
    print(f"Guardado {destino.relative_to(RAIZ)} · {len(sectores)} sectores · "
          f"{n} horas ({salida['horas'][0]} → {salida['horas'][-1]}) · "
          f"{destino.stat().st_size / 1024:.0f} KB")
    print(f"  tramo largo: {n6} bloques de {PASO_LARGO_H} h · {nd} días "
          f"({', '.join(salida['largo']['dias'][:1] + salida['largo']['dias'][-1:])})")
    obs = salida["observado"]
    if obs is None:
        print("  observado: sin estación de observación abierta")
    else:
        print(f"  observado: XEMA {obs['estacion']['nombre']} · "
              f"{sum(v is not None for v in obs['series']['temperatura'])} de "
              f"{len(obs['horas'])} horas con temperatura"
              + (f" · {obs['error']}" if obs.get("error") else ""))
    ns = salida["nieve_suelo"]
    print(f"  nieve acumulada: {ns['estado']} · "
          f"{'—' if ns['cm'] is None else ns['cm']} cm ({ns['lecturas']} lecturas)")
    for m, r in pasadas.items():
        print(f"  {MODELOS[m]['nombre']:8s} pasada {r}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Exporta la previsión de una estación")
    ap.add_argument("--estacion", default=PILOTO,
                    help=f"id de cota/estaciones.py (por defecto {PILOTO})")
    main(ap.parse_args().estacion)
