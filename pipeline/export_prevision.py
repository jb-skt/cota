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
4. **Consenso COTA** por mediana (`cota/consenso.py`): temperatura,
   precipitación y su fase en la cota, viento, rachas y nubosidad. La
   visibilidad, por mediana en escala logarítmica, que con dos modelos es la
   media geométrica: 200 m y 20 km dan 2 km, no 10 km, que escondería la
   niebla.
5. Deriva lo que ningún modelo publica tal cual, y lo declara:
   punto de rocío en la cota (temperatura en la cota menos la diferencia
   temperatura–rocío del modelo) y nieve en cm (precipitación × 10:1 si la
   fase es nieve, la mitad si es mixta).

Lo que falta en un modelo no se rellena con otro: cuenta con los que lo
tengan, y `miembros` dice cuántos son.

Uso:
  .venv/bin/python -m pipeline.export_prevision
"""
from __future__ import annotations

import json
import math
import sqlite3
import statistics
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from cota import consenso as C
from cota.descenso import gradiente_local, temperatura_en_cota
from cota.estaciones import catalogo
from cota.registro import FUENTES
from cota.escritura import escribe_json
from pipeline.export_modelos import MODELOS, PROVEEDOR, PERFIL, ultimas_pasadas

RAIZ = Path(__file__).resolve().parent.parent
BD = RAIZ / "datos_cota" / "cota.sqlite"
DESTINO = RAIZ / "web" / "datos" / "prevision.json"
PANORAMA = RAIZ / "web" / "datos" / "panorama.json"
ZONA = ZoneInfo("Europe/Madrid")

DIAS = 3                      # hoy y los dos siguientes, de 00 a 23 h locales
HUECO_MAX_H = 3               # más separación que esto no se interpola
PASADA_VIEJA_H = 36           # una pasada más antigua no entra en el consenso

VARIABLES = ("temperatura_2m", "punto_rocio_2m", "altitud_modelo_m",
             "precipitacion_intensidad", "viento_velocidad_10m",
             "viento_direccion_10m", "viento_racha_10m", "nubosidad_total",
             "nubosidad_baja", "nubosidad_media", "nubosidad_alta",
             "visibilidad", "nivel_congelacion") + PERFIL

# Cómo se lleva cada magnitud a una hora que el modelo no publicó.
LINEAL = ("temperatura", "spread", "viento", "nubosidad", "nubosidadBaja",
          "nubosidadMedia", "nubosidadAlta", "congelacion")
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


def publicado(reg: dict, altitud: float) -> dict:
    """Lo que dice un modelo en un paso publicado, ya en la cota real."""
    t2m, orog = reg.get("temperatura_2m"), reg.get("altitud_modelo_m")
    t = None
    if t2m is not None and orog is not None:
        t, _ = temperatura_en_cota(t2m, orog, altitud, gradiente_local(reg))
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
        "congelacion": _r(_med(col("congelacion")), -1),
        "miembros": len(c["miembros"]),
        "acuerdo": c["acuerdo"]["nivel"],
    }


SERIES = ("temperatura", "rocio", "viento", "rachas", "direccion", "precipitacion",
          "fase", "nieve", "nubosidad", "nubosidadBaja", "nubosidadMedia",
          "nubosidadAlta", "visibilidad", "congelacion", "miembros", "acuerdo")


def main() -> None:
    cx = sqlite3.connect(f"file:{BD}?mode=ro", uri=True)
    ahora = datetime.now(timezone.utc)
    pasadas = {m: r for m, r in ultimas_pasadas(cx).items()
               if ahora - _dt(r) <= timedelta(hours=PASADA_VIEJA_H)}
    if not pasadas:
        raise SystemExit("No hay ninguna pasada reciente en el Weather Engine: "
                         "no se publica una previsión vieja como si fuera de hoy.")

    hoy = ahora.astimezone(ZONA).replace(hour=0, minute=0, second=0, microsecond=0)
    # Con zoneinfo, sumar horas a una fecha local no cruza bien el cambio de
    # hora; se pasa por UTC, que es lo que de verdad avanza de hora en hora.
    utc0 = hoy.astimezone(timezone.utc)
    instantes = [utc0 + timedelta(hours=k) for k in range(24 * DIAS)]
    locales = [t.astimezone(ZONA) for t in instantes]

    pano = json.loads(PANORAMA.read_text())
    nombres = {s["id"]: s["nombre"] for s in pano["sectores"]}
    refs = {(s["id"], n): s["cotas"][n]["ref"] for s in pano["sectores"]
            for n in ("alta", "media", "baja")}
    nivel_de = {"alta": "alta", "media": "media", "base": "baja"}

    sectores: dict[str, dict] = {}
    ultima_con_dato = -1
    for p in catalogo()["baqueira-beret"].puntos:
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

        nivel = nivel_de[p.exposicion]
        sec = sectores.setdefault(p.sector, {"nombre": nombres.get(p.sector, p.sector),
                                             "cotas": {}})
        sec["cotas"][nivel] = {
            "m": round(p.altitud_m), "ref": refs.get((p.sector, nivel), p.nombre),
            "lat": p.lat, "lon": p.lon, "series": series,
        }

    # Se corta donde ningún modelo llega: no se publican horas vacías.
    n = ultima_con_dato + 1
    for sec in sectores.values():
        for c in sec["cotas"].values():
            c["series"] = {k: v[:n] for k, v in c["series"].items()}

    citas = [FUENTES[PROVEEDOR[m]].cita for m in MODELOS if m in pasadas]
    salida = {
        "generado_en": _iso(ahora),
        "zona_horaria": "Europe/Madrid",
        "origen": "cota",
        "horas": [t.strftime("%Y-%m-%dT%H:%M") for t in locales[:n]],
        "horas_utc": [_iso(t) for t in instantes[:n]],
        "pasadas": {MODELOS[m]["nombre"]: r for m, r in pasadas.items()},
        "atribucion": "Motor COTA · " + " · ".join(citas),
        "metodo": ("Consenso COTA: cada modelo se baja a la cota real con su perfil "
                   "vertical y se combinan por mediana. GFS cada hora; IFS e ICON-EU "
                   "cada 3 h, interpolados en el tiempo entre pasos publicados."),
        "aviso_modificacion": ("Valores modificados por COTA: bajados de cota, "
                               "interpolados en el tiempo y combinados por mediana."),
        "variables": {
            "temperatura": "Mediana de los modelos, cada uno bajado a la cota real.",
            "rocio": "Derivado: temperatura en la cota menos la diferencia temperatura–rocío mediana de los modelos.",
            "viento": "Mediana de los modelos en su celda, a 10 m. Sin ajuste por exposición.",
            "rachas": "Mediana de las rachas de los modelos.",
            "direccion": "Media vectorial de las direcciones de los modelos.",
            "precipitacion": "Mediana de la intensidad, mm/h.",
            "fase": "Según la temperatura en la cota: nieve ≤ +0,5 °C (convención), lluvia ≥ +1,5 °C (medido).",
            "nieve": "Estimación: precipitación × 10:1 con fase nieve, la mitad si es mixta. cm/h.",
            "nubosidad": "Mediana de los modelos, %.",
            "nubosidadBaja": "Mediana de GFS e ICON-EU (el IFS abierto no la publica).",
            "visibilidad": "Mediana en escala logarítmica de GFS e ICON-EU, m.",
            "congelacion": "Isocero del modelo (GFS e ICON-EU), mediana, m.",
            "miembros": "Cuántos modelos entran en el consenso a esa hora.",
        },
        "sectores": sectores,
    }
    escribe_json(DESTINO, salida, separators=(",", ":"))
    print(f"Guardado {DESTINO.relative_to(RAIZ)} · {len(sectores)} sectores · "
          f"{n} horas ({salida['horas'][0]} → {salida['horas'][-1]}) · "
          f"{DESTINO.stat().st_size / 1024:.0f} KB")
    for m, r in pasadas.items():
        print(f"  {MODELOS[m]['nombre']:8s} pasada {r}")


if __name__ == "__main__":
    main()
