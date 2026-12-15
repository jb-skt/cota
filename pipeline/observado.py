#!/usr/bin/env python3
"""Lo observado en las últimas 72 h, para ver en la web qué ha pasado.

La tabla de la previsión se puede desplazar hacia atrás y enseña los tres
días anteriores. Ahí no va previsión: va lo que **midió** la XEMA (Meteocat)
en **Bonaigua (Z1, 2.262 m)**, el único termómetro de la red dentro de la
estación. Es un punto y una altitud concretos, no la cota que se mira en la
tabla, y así se rotula en la web: no se baja de cota ni se mezcla con el
consenso, porque entonces dejaría de ser observación.

Qué se publica, por hora (UTC en `horas_utc`, Madrid en `horas`):

- temperatura del aire (°C), la lectura de la hora en punto;
- viento medio y racha (km/h) llevados a 10 m con el perfil logarítmico de
  `medicion/modelos.py`, como en la tasa de acierto; dirección del mismo
  mástil;
- precipitación (mm) de la hora: la suma de las dos medias horas que acaban
  en ella (la de la hora en punto y la anterior), la misma convención que
  `medicion/acierto.py`; si falta una de las dos, no hay dato;
- espesor de nieve acumulada (cm), si la estación lo publica; y, aparte,
  `nieve_en_suelo()`: la mediana de las últimas horas, si alcanza para
  esquiar (lo que decide si la web puede hablar de «día de esquí») y cuánto
  ha subido o bajado en las últimas 48 h.

Lo que la XEMA no mide (cielo, visibilidad, cota de nieve) no se publica: la
web dice «sin datos». Si la descarga falla, las series van vacías (todo
`None`) con el motivo en `error`, y la previsión se publica igual.

Uso (lo llama `pipeline.export_prevision`; suelto, para probar):
  .venv/bin/python -m pipeline.observado
"""
from __future__ import annotations

import json
import statistics
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from medicion.modelos import altura_mastil, normaliza_viento
from medicion.obs_xema import ESTACIONES, a_tabla, descarga_estacion

ZONA = ZoneInfo("Europe/Madrid")
HORAS = 72                    # hacia atrás desde la hora en curso, que también va
ESTACION = "Z1"               # Bonaigua: la única de la XEMA dentro de la estación
SERIES = ("temperatura", "viento", "rachas", "direccion", "precipitacion", "nieveSuelo")
VARIABLES_OBS = {"32": "temp_c", "35": "precip_mm", "38": "nieve_suelo_cm",
                 "30": "viento10_ms", "50": "racha10_ms", "31": "dir10",
                 "48": "viento6_ms", "53": "racha6_ms", "49": "dir6",
                 "46": "viento2_ms", "56": "racha2_ms", "47": "dir2"}


def _clave(t: datetime) -> str:
    return t.strftime("%Y-%m-%dT%H:%M")


def _r(x, nd=1):
    return None if x is None else round(x, nd)


def hora_observada(tabla: dict, t: datetime) -> dict:
    """Los valores publicados para la hora `t` (UTC) desde la tabla de la XEMA
    ({'AAAA-MM-DDTHH:MM' UTC: {variable: valor}}). Lo que falta, None."""
    fila = tabla.get(_clave(t), {})
    h, media, racha = altura_mastil(fila)
    kmh = lambda ms: None if ms is None else normaliza_viento(ms, h) * 3.6
    mitades = [tabla.get(_clave(t - timedelta(minutes=30 * k)), {}).get("precip_mm")
               for k in range(2)]
    return {
        "temperatura": _r(fila.get("temp_c")),
        "viento": _r(kmh(fila.get(media))) if h else None,
        "rachas": _r(kmh(fila.get(racha))) if h else None,
        "direccion": _r(fila.get(f"dir{h}"), 0) if h else None,
        "precipitacion": None if None in mitades else _r(sum(mitades), 2),
        "nieveSuelo": _r(fila.get("nieve_suelo_cm"), 0),
    }


def bloque(tabla: dict | None, fin: datetime, error: str | None = None) -> dict:
    """Las horas en punto de `fin` − 72 h a `fin` (UTC; 73 en total) como
    bloque `observado` de prevision.json. Una de más a propósito: quien mire
    la web en la misma hora en que se generó necesita las 72 anteriores a
    esa hora, y quien la mire más tarde, las 72 anteriores a la suya."""
    fin = fin.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
    instantes = [fin - timedelta(hours=HORAS - k) for k in range(HORAS + 1)]
    series = {k: [None] * len(instantes) for k in SERIES}
    for i, t in enumerate(instantes):
        for k, v in hora_observada(tabla or {}, t).items():
            series[k][i] = v
    e = ESTACIONES[ESTACION]
    fuera = {
        "fuente": "Meteocat · XEMA (dades obertes de la Generalitat de Catalunya)",
        "estacion": {"codigo": ESTACION, "nombre": e["nombre"], "m": e["alt"],
                     "lat": e["lat"], "lon": e["lon"]},
        "horas": [t.astimezone(ZONA).strftime("%Y-%m-%dT%H:%M") for t in instantes],
        "horas_utc": [t.strftime("%Y-%m-%dT%H:%M:%SZ") for t in instantes],
        "metodo": ("Medido en la estación, sin bajar de cota ni combinar con modelos. "
                   "Temperatura en la hora en punto; viento y racha llevados a 10 m "
                   "con perfil logarítmico; precipitación, suma de las dos medias "
                   "horas que acaban en la hora. Cielo, visibilidad y cota de nieve "
                   "no se miden: sin datos."),
        "series": series,
    }
    if error:
        fuera["error"] = error
    return fuera


# --------------------------------------------------------- nieve acumulada
#
# Si no hay nieve, la web no puede decir que es buen día de esquí. El espesor
# lo mide el sensor de nieve de Bonaigua, dentro de la estación. Es nieve
# NATURAL en un punto, no el espesor de las pistas, que con nieve artificial
# puede ser otro: eso sólo lo da el parte de la estación (D-05).
#
# El sensor tiene ruido: del 3 al 15 de octubre de 2026, sin nieve, marcó 0 cm
# de mediana, 7 cm en el percentil 95 y algún pico suelto de 58 cm. Por eso se
# usa la mediana de las últimas horas, no la última lectura.
VENTANA_SUELO_H = 12          # horas hacia atrás que entran en la mediana
MIN_LECTURAS_SUELO = 3        # con menos, «sin datos»
# MEDIDO: por debajo de esto el sensor de Bonaigua marca ruido, no nieve.
SIN_NIEVE_CM = 10
# CONVENCIÓN de COTA, no medición: con menos nieve natural asoman piedras y
# sólo se esquía donde la estación haya fabricado nieve.
ESQUIABLE_CM = 30
# Cuánto ha cambiado el espesor: la mediana de ahora frente a la de las
# VENTANA_SUELO_H horas que acababan CAMBIO_H horas antes (las dos con la
# misma ventana, para que el ruido no cuente como nevada). Es la subida del
# sensor, no lo nevado: la nieve nueva se compacta y el viento la barre, así
# que el espesor sube menos de lo que cae (COTA_MOUNTAIN_MODEL, «El resultado
# es negativo»). 48 h lo eligió Javier (2026-12-14).
CAMBIO_H = 48


def nieve_en_suelo(b: dict) -> dict:
    """Espesor de nieve acumulada a partir del bloque `observado`: mediana
    de las lecturas de las últimas VENTANA_SUELO_H horas y qué quiere decir
    para esquiar (sin_nieve | poca | hay | sin_datos)."""
    serie = b["series"]["nieveSuelo"][-VENTANA_SUELO_H:]
    horas = b["horas"][-VENTANA_SUELO_H:]
    con = [(h, v) for h, v in zip(horas, serie) if v is not None]
    fuera = {"estacion": b["estacion"], "fuente": b["fuente"],
             "umbrales_cm": {"sin_nieve": SIN_NIEVE_CM, "esquiable": ESQUIABLE_CM},
             "metodo": (f"Mediana de las lecturas de las últimas {VENTANA_SUELO_H} h del "
                        f"sensor de nieve de {b['estacion']['nombre']}. Nieve natural en un "
                        "punto: no es el espesor de las pistas ni el parte de la estación. "
                        f"Por debajo de {SIN_NIEVE_CM} cm el sensor marca ruido (medido); "
                        f"{ESQUIABLE_CM} cm para esquiar es convención de COTA. "
                        f"El cambio en {CAMBIO_H} h compara esa mediana con la de las "
                        f"{VENTANA_SUELO_H} h que acababan {CAMBIO_H} h antes; la nieve "
                        "nueva se compacta, así que el espesor sube menos de lo que cae."),
             "lecturas": len(con)}
    if len(con) < MIN_LECTURAS_SUELO:
        return {**fuera, "cm": None, "estado": "sin_datos", "hasta": None}
    mediana = statistics.median(v for _, v in con)
    cm = round(mediana)
    estado = ("sin_nieve" if cm < SIN_NIEVE_CM else
              "poca" if cm < ESQUIABLE_CM else "hay")
    return {**fuera, "cm": cm, "estado": estado, "hasta": con[-1][0],
            "cambio_48h_cm": cambio_espesor(b, mediana)}


def cambio_espesor(b: dict, mediana_ahora: float) -> int | None:
    """Centímetros que ha subido (o bajado, negativo) el espesor medido en
    las últimas CAMBIO_H horas; None si hace CAMBIO_H horas no hay lecturas
    suficientes o si entonces y ahora el sensor sólo marca ruido."""
    serie = b["series"]["nieveSuelo"]
    antes = [v for v in serie[-(CAMBIO_H + VENTANA_SUELO_H):-CAMBIO_H] if v is not None]
    if len(serie) < CAMBIO_H + VENTANA_SUELO_H or len(antes) < MIN_LECTURAS_SUELO:
        return None
    mediana_antes = statistics.median(antes)
    if max(mediana_ahora, mediana_antes) < SIN_NIEVE_CM:
        return None           # las dos en el ruido del sensor: no es nieve
    return round(mediana_ahora - mediana_antes)


def observado(fin: datetime) -> dict:
    """Descarga y arma el bloque. Nunca lanza: sin observación la previsión
    se publica igual y la web dice «sin datos»."""
    desde = (fin - timedelta(hours=HORAS + 1)).date().isoformat()
    hasta = (fin + timedelta(days=1)).date().isoformat()
    try:
        tabla = a_tabla(descarga_estacion(ESTACION, desde, hasta, VARIABLES_OBS))
    except Exception as e:  # noqa: BLE001 - cualquier fallo de red deja «sin datos»
        return bloque(None, fin, error=f"no se ha podido descargar la XEMA: {e}")
    return bloque(tabla, fin)


if __name__ == "__main__":
    b = observado(datetime.now(timezone.utc))
    con = {k: sum(v is not None for v in s) for k, s in b["series"].items()}
    print(json.dumps({"error": b.get("error"), "horas": [b["horas"][0], b["horas"][-1]],
                      "con_dato": con}, ensure_ascii=False))
