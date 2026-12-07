#!/usr/bin/env python3
"""Exporta la comparativa de modelos para la app: web/datos/modelos.json.

Qué dice cada modelo en cada punto de la estación (los doce de Baqueira; con
`--estacion`, los de otra, en web/datos/<estación>/modelos.json) y qué dice COTA. Lo lee del Weather Engine (datos_cota/cota.sqlite), NO de Open-Meteo:
esta vista es justo la que enseña la inteligencia propia, así que tiene que
salir del motor propio.

Por cada modelo se toma su última pasada COMPLETA. Cada modelo se baja a la
cota real con su propio perfil vertical (cota/descenso.py) y COTA hace el
consenso (cota/consenso.py). No se interpola en el tiempo: un modelo que no
tiene dato a una hora aparece vacío a esa hora, no relleno.

Las cifras de validación que enseña la app se leen de los ficheros de
evidencia versionados (datos_cota/*.json), no se escriben a mano: si la
validación cambia, la app cambia.

Uso:
  .venv/bin/python -m pipeline.export_modelos
  .venv/bin/python -m pipeline.export_modelos --estacion sierra-nevada
"""
from __future__ import annotations

import argparse
import json
import sqlite3
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

from cota import consenso as C
from cota.descenso import (gradiente_local, incertidumbre_total,
                           temperatura_en_punto)
from cota.estaciones import catalogo
from cota.registro import FUENTES
from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
BD = RAIZ / "datos_cota" / "cota.sqlite"
DESTINO = RAIZ / "web" / "datos" / "modelos.json"
PILOTO = "baqueira-beret"
EVIDENCIA = RAIZ / "datos_cota"

PASO_H = 3
HORIZONTE_H = 72

# Lo que la app enseña de cada modelo. Resolución y celda son de la rejilla
# que se descarga, no del modelo en general.
MODELOS = {
    "gfs_0p25": {"nombre": "GFS", "organismo": "NOAA (EE. UU.)",
                 "resolucion_km": 28, "rejilla": "0,25°"},
    "ifs_oper_0p25": {"nombre": "IFS", "organismo": "ECMWF (Europa)",
                      "resolucion_km": 28, "rejilla": "0,25°"},
    "icon_eu": {"nombre": "ICON-EU", "organismo": "DWD (Alemania)",
                "resolucion_km": 7, "rejilla": "0,0625°"},
}
PROVEEDOR = {"gfs_0p25": "noaa", "ifs_oper_0p25": "ecmwf", "icon_eu": "dwd"}

PERFIL = ("temperatura_925hPa", "temperatura_900hPa", "temperatura_850hPa",
          "temperatura_700hPa", "altura_925hPa", "altura_900hPa",
          "altura_850hPa", "altura_700hPa")
CRUDAS = ("temperatura_2m", "altitud_modelo_m", "precipitacion_intensidad",
          "viento_velocidad_10m", "viento_racha_10m", "nubosidad_total") + PERFIL


def _dt(iso: str) -> datetime:
    return datetime.fromisoformat(iso.replace("Z", "+00:00"))


def _iso(d: datetime) -> str:
    return d.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def ultimas_pasadas(cx) -> dict[str, str]:
    """Última pasada COMPLETA de cada modelo con temperatura en Baqueira.

    Sólo cuentan las pasadas que el conector declara (`pasadas_utc`). ICON-EU
    publica también pasadas intermedias que se quedan a +48 h; si alguna
    quedó en la base, era la más reciente y cortaba la previsión a la mitad.
    """
    from cota.conectores import DISPONIBLES
    fuera = {}
    for m in MODELOS:
        horas = getattr(DISPONIBLES.get(m), "pasadas_utc", None)
        for (r,) in cx.execute("""
            select e.run_time_utc from ejecuciones e
            where e.model_id=? and e.estado='completa'
              and exists (select 1 from previsiones p where p.run_id=e.run_id
                          and p.variable='temperatura_2m')
            order by e.run_time_utc desc""", (m,)):
            if horas is None or _dt(r).hour in horas:
                fuera[m] = r
                break
    return fuera


def filas(cx, modelo: str, run: str, lat: float, lon: float) -> dict:
    """{valid_time: {variable: valor}} de una pasada en un punto."""
    q = f"""select valid_time_utc, variable, value from previsiones
            where model_id=? and run_time_utc=? and derivation_method is null
              and abs(latitude-?)<1e-4 and abs(longitude-?)<1e-4
              and quality_status in ('ok','sospechoso')
              and variable in ({','.join('?' * len(CRUDAS))})"""
    fuera: dict[str, dict] = defaultdict(dict)
    for v, var, val in cx.execute(q, (modelo, run, lat, lon, *CRUDAS)):
        fuera[v][var] = val
    return fuera


def baja_a_la_cota(reg: dict, altitud: float):
    """(temperatura en la cota, incertidumbre, gradiente, orografía) o Nones."""
    t2m, orog = reg.get("temperatura_2m"), reg.get("altitud_modelo_m")
    if t2m is None or orog is None:
        return None, None, None, orog
    g = gradiente_local(reg)
    t = temperatura_en_punto(t2m, orog, altitud, g, reg)
    total, _, _ = incertidumbre_total(orog, altitud, g)
    return t, total, g.valor_c_km, orog


def eje(pasadas: dict[str, str], ahora: datetime) -> list[datetime]:
    """Eje de 3 h desde la hora en curso hasta donde llegue algún modelo."""
    inicio = ahora.replace(minute=0, second=0, microsecond=0)
    inicio -= timedelta(hours=inicio.hour % PASO_H)
    fin = max(_dt(r) for r in pasadas.values()) + timedelta(hours=HORIZONTE_H)
    fuera, t = [], inicio
    while t <= fin:
        fuera.append(t)
        t += timedelta(hours=PASO_H)
    return fuera


def _cobertura_actual(casos: list[dict]) -> float:
    """Cobertura de la banda TAL COMO SE DECLARA HOY, sobre los mismos casos.

    La validación se hizo con la versión 1.1 del descenso (suelo del gradiente
    de 1,6 °C/km). La 1.2 lo subió a 2,0 al medir cuatro inviernos, así que la
    banda que enseña la app es más ancha que la validada. Enseñar el 67,5 % de
    entonces sería atribuir a la banda de hoy una cifra de otra. Se recalcula
    con la fórmula vigente sobre los mismos 637 casos, sin tocar la evidencia.
    """
    import math
    from cota.descenso import INCERT_GRADIENTE_MIN, INCERT_MODELO_2M
    dentro = 0
    for c in casos:
        dz = abs(c["desnivel_corregido_m"]) / 1000.0
        antes = c["incertidumbre_traslado_c"] / dz if dz else INCERT_GRADIENTE_MIN
        g = max(INCERT_GRADIENTE_MIN, antes)
        if abs(c["error_descendida"]) <= math.hypot(INCERT_MODELO_2M, dz * g):
            dentro += 1
    return round(100.0 * dentro / len(casos), 1)


def validacion() -> dict:
    """Las cifras que la app enseña, leídas de la evidencia versionada."""
    fuera: dict = {}
    try:
        v = json.loads((EVIDENCIA / "validacion_descenso.json").read_text())
        g = v["global"]
        fuera["descenso"] = {
            "casos": g["cruda"]["n"],
            "mae_crudo_c": g["cruda"]["mae"],
            "mae_cota_c": g["descendida"]["mae"],
            "mejora_pct": round(100 * (g["cruda"]["mae"] - g["descendida"]["mae"])
                                / g["cruda"]["mae"]),
            "estaciones": len(v["por_estacion"]),
            "cobertura_banda_pct": _cobertura_actual(v["casos"]),
        }
    except (OSError, KeyError, ValueError):
        pass
    try:
        # La banda que se dibuja: la del consenso, medida sobre el archivo
        # (§5.15). Se enseña la cobertura rodante (cada día con la tabla de
        # los anteriores), que es fuera de muestra.
        b = json.loads((EVIDENCIA / "banda_consenso.json").read_text())
        fuera["banda"] = {
            "casos": b["medida"]["rodante"]["n"], "dias": b["dias"],
            "cobertura_pct": b["medida"]["rodante"]["cobertura_pct"],
            "objetivo_pct": round(100 * b["objetivo_cobertura"]),
            "semiancho_min_c": min(min(f) for f in b["medida"]["tabla_c"]),
            "semiancho_max_c": max(max(f) for f in b["medida"]["tabla_c"]),
        }
    except (OSError, KeyError, ValueError):
        pass
    try:
        c = json.loads((EVIDENCIA / "comparativa_pipelines.json").read_text())
        d = c["cara_a_cara"]["cota_vs_mismo_modelo"]
        fuera["frente_a_open_meteo"] = {
            "casos": d["casos"], "gana_cota": d["gana_a"],
            "gana_open_meteo": d["gana_b"],
            "mae_cota_c": c["global"]["cota"]["mae"],
            "mae_open_meteo_mismo_modelo_c": c["global"]["open_meteo_gfs"]["mae"],
            "mae_open_meteo_mezcla_c": c["global"]["open_meteo"]["mae"],
        }
    except (OSError, KeyError, ValueError):
        pass
    return fuera


def main(estacion: str = PILOTO) -> None:
    est = catalogo()[estacion]
    destino = DESTINO if estacion == PILOTO else DESTINO.parent / estacion / DESTINO.name
    cx = sqlite3.connect(f"file:{BD}?mode=ro", uri=True)
    pasadas = ultimas_pasadas(cx)
    if not pasadas:
        raise SystemExit("No hay ninguna pasada completa en el Weather Engine.")
    ahora = datetime.now(timezone.utc)
    horas = eje(pasadas, ahora)
    claves_h = [_iso(h) for h in horas]

    puntos = []
    for p in est.puntos:
        if p.altitud_m is None:
            continue
        series: dict[str, dict[str, list]] = {}
        orografia, gradiente = {}, {}
        por_hora_modelo: dict[str, dict[str, dict]] = defaultdict(dict)

        for m, run in pasadas.items():
            datos = filas(cx, m, run, p.lat, p.lon)
            s = {k: [None] * len(horas) for k in
                 ("temperatura", "incertidumbre", "precipitacion", "viento",
                  "racha", "nubosidad")}
            for i, h in enumerate(claves_h):
                reg = datos.get(h)
                if not reg:
                    continue
                t, inc, g, orog = baja_a_la_cota(reg, p.altitud_m)
                if orog is not None:
                    orografia[m] = round(orog)
                if g is not None:
                    gradiente.setdefault(m, g)
                fila = {
                    "temperatura": None if t is None else round(t, 1),
                    "incertidumbre": None if inc is None else round(inc, 1),
                    "precipitacion": _r(reg.get("precipitacion_intensidad"), 2),
                    # m/s -> km/h, que es lo que se lee en una estación
                    "viento": _r(_kmh(reg.get("viento_velocidad_10m"))),
                    "racha": _r(_kmh(reg.get("viento_racha_10m"))),
                    "nubosidad": _r(reg.get("nubosidad_total"), 0),
                }
                for k, v in fila.items():
                    s[k][i] = v
                por_hora_modelo[h][m] = fila
            series[m] = s

        cota = {k: [None] * len(horas) for k in
                ("temperatura", "incertidumbre", "precipitacion", "fase",
                 "acuerdo", "dispersion", "texto_acuerdo",
                 "modelos_con_precipitacion", "viento", "racha", "nubosidad",
                 "miembros")}
        for i, h in enumerate(claves_h):
            # la banda medida depende del plazo desde la publicación (§5.15)
            c = C.consenso(por_hora_modelo.get(h, {}),
                           plazo_h=max(0.0, (horas[i] - ahora).total_seconds() / 3600))
            cota["temperatura"][i] = c["temperatura"]
            cota["incertidumbre"][i] = c["incertidumbre"]
            cota["precipitacion"][i] = c["precipitacion"]
            cota["fase"][i] = c["fase"]
            cota["acuerdo"][i] = c["acuerdo"]["nivel"]
            cota["dispersion"][i] = c["acuerdo"]["dispersion"]
            cota["texto_acuerdo"][i] = c["acuerdo"]["texto"]
            cota["modelos_con_precipitacion"][i] = c["modelos_con_precipitacion"]
            cota["viento"][i] = c["viento"]
            cota["racha"][i] = c["racha"]
            cota["nubosidad"][i] = c["nubosidad"]
            cota["miembros"][i] = c["miembros"]
        series["cota"] = cota

        puntos.append({
            "id": p.id, "nombre": p.nombre, "sector": p.sector,
            "exposicion": p.exposicion, "altitud_m": round(p.altitud_m),
            "orografia_modelo_m": orografia,
            "gradiente_c_km": gradiente,
            "series": series,
        })

    modelos = {}
    for m, run in pasadas.items():
        f = FUENTES[PROVEEDOR[m]]
        modelos[m] = {**MODELOS[m], "pasada": run,
                      "atribucion": f.cita, "licencia": f.licencia}

    salida = {
        "zona_horaria_presentacion": "Europe/Madrid",
        "naturaleza": "previsto",
        "horas": claves_h,
        "paso_h": PASO_H,
        "modelos": modelos,
        "orden_modelos": [m for m in MODELOS if m in pasadas],
        "puntos": puntos,
        "unidades": {"temperatura": "°C", "precipitacion": "mm/h",
                     "viento": "km/h", "racha": "km/h", "nubosidad": "%"},
        "consenso": {
            "version": C.VERSION,
            "pasos": [
                "Cada modelo se baja a la cota real con su propio perfil vertical; "
                "en las cimas que sobresalen de su relieve, con la temperatura del aire libre.",
                "COTA corrige a cada modelo su sesgo medido y promedia; si discrepan mucho, toma la mediana para que el que se aparta no arrastre la cifra.",
                "La diferencia entre modelos se enseña, no se esconde.",
            ],
            "umbrales": {"coinciden_c": C.COINCIDEN_C, "discrepan_c": C.DISCREPAN_C,
                         "precipitacion_min_mm_h": C.PRECIP_MIN_MM_H,
                         "nieve_hasta_c": C.NIEVE_HASTA_C,
                         "lluvia_desde_c": C.LLUVIA_DESDE_C},
        },
        "validacion": validacion(),
        # CC BY 4.0 (ECMWF, DWD) y el DWD-Gesetz §7 piden decir que el dato se
        # ha modificado. COTA lo modifica: lo baja de cota y lo combina.
        "aviso_modificacion": ("Valores modificados por COTA: cada modelo se baja "
                               "a la cota real con su perfil vertical (en las cimas, "
                               "mezclado con el aire libre), se corrige de su sesgo medido y se combinan."),
        "avisos": [
            "El consenso de los tres modelos se ha medido con 31 días de otoño "
            "(15 de octubre a 14 de noviembre de 2026) en siete termómetros de la XEMA: "
            "error medio de 1,1 °C. Falta medirlo en pleno invierno.",
            *([] if estacion == PILOTO else [
                f"Esa medida es del Pirineo. En {est.nombre} COTA no tiene todavía un "
                "termómetro abierto con el que comparar: aquí el error puede ser otro."]),
            "El viento es el del modelo en su celda: no se ajusta por cota ni "
            "por exposición, porque no hay base medida para hacerlo.",
            "La fase de la precipitación sale de la temperatura en la cota. El "
            "umbral de lluvia (+1,5 °C) está medido; el de nieve (+0,5 °C) es "
            "convención, porque la XEMA no mide el tipo de precipitación.",
            "Las pasadas de cada modelo son de horas distintas; la app enseña "
            "la antigüedad de cada una.",
        ],
    }
    escribe_json(destino, salida, separators=(",", ":"))
    n = sum(1 for p in puntos for v in p["series"]["cota"]["temperatura"] if v is not None)
    print(f"Guardado {destino.relative_to(RAIZ)} · {len(puntos)} puntos · "
          f"{len(horas)} horas · {len(pasadas)} modelos · {n} valores COTA · "
          f"{destino.stat().st_size/1024:.0f} KB")
    for m, run in pasadas.items():
        print(f"  {MODELOS[m]['nombre']:8s} pasada {run}")


def _kmh(ms):
    return None if ms is None else ms * 3.6


def _r(v, nd=1):
    return None if v is None else round(v, nd)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Exporta la comparativa de modelos de una estación")
    ap.add_argument("--estacion", default=PILOTO)
    main(ap.parse_args().estacion)
