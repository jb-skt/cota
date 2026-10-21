"""Conector de la API de Meteocat (api.meteo.cat): predicción municipal horaria.

Qué trae. La predicción horaria que el Servei Meteorològic de Catalunya
publica para el municipio de Naut Aran (código 250254, donde está Baqueira):
3 días, hora a hora, en UTC, para UN punto, el del municipio (42,7067 N
0,9012 E, junto a Salardú, a 1.253 m en el MDT05). Temperatura, sensación
térmica, precipitación, estado del cielo, viento y humedad. Es una
predicción ELABORADA, no un modelo con perfil vertical: no entra en la
mediana de COTA, se enseña al lado para compararla (igual que se decidió con
AEMET).

Cupos de la clave (comprobados el 2026-10-21 en /quotes/v1/consum-actual, que
no gasta consulta): predicción 100 al mes, XEMA 750, XDDE 250, «Quota» 300 y
«Referència Bàsic» 2000. Son MENSUALES y no se acumulan. La clave vale hasta
el 31-10-2027.

Sólo en temporada de esquí (y en el periodo de `PRUEBAS`): fuera de ellos
no se hace ninguna consulta. Las fechas son las que da Javier para cada invierno; un invierno sin
fechas no consulta nada (no se suponen).

La clave va en `.env` como METEOCAT_API_KEY (en el workflow, el secreto del
mismo nombre). Nunca se escribe en ningún registro ni salida.
"""
from __future__ import annotations

import json
import ssl
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import date, datetime, timezone

import certifi

from .config import carga_env

BASE = "https://api.meteo.cat"
MUNICIPIO = "250254"                 # Naut Aran (Val d'Aran)
NOMBRE_MUNICIPIO = "Naut Aran"
# Coordenadas tal cual las da /referencia/v1/municipis para Naut Aran. La
# altitud NO la da Meteocat: es la del MDT05 en ese punto.
LAT, LON = 42.706712130577394, 0.901170238562598
ALTITUD_M = 1253.0
CADUCA_CLAVE = date(2027, 10, 31)
AVISO_CADUCIDAD = date(2027, 9, 1)     # desde aquí la actualización avisa

# Temporadas de esquí de Baqueira Beret, inclusive. Las fija Javier.
TEMPORADAS: tuple[tuple[date, date], ...] = (
    (date(2026, 11, 28), date(2027, 4, 4)),
)

# Antes de la primera temporada se consulta igual, para probar el conector y
# acumular archivo con el que medir (lo pidió Javier el 2026-10-21). En
# pruebas no se publica nada: la web sigue «fuera de temporada».
PRUEBAS: tuple[tuple[date, date], ...] = (
    (date(2026, 10, 21), date(2026, 11, 27)),
)


@dataclass(frozen=True)
class Municipio:
    codigo: str
    nombre: str
    lat: float                 # las de /referencia/v1/municipis, tal cual
    lon: float
    espera_h: int              # horas mínimas entre consultas
    reserva: int               # no se consulta si al mes le quedan estas o menos
    xema: str | None           # estación XEMA junto al punto, si la hay
    nota: str


# Por orden de prioridad: el primero es el que se publica. Cupo: Naut Aran 2
# al día y Vielha 1 son 93 en un mes de 31 días, de 100; Vielha se corta
# antes (reserva mayor) para no dejar sin datos al que se publica.
MUNICIPIOS: tuple[Municipio, ...] = (
    Municipio(MUNICIPIO, NOMBRE_MUNICIPIO, LAT, LON, 10, 5, None,
              "El de Baqueira. Punto junto a Salardú, 1.253 m en el MDT05. "
              "Ninguna estación XEMA cerca: no se puede verificar directamente."),
    Municipio("252430", "Vielha e Mijaran", 42.701969969775746, 0.7956508510111076,
              20, 15, "YN",
              "Para MEDIR: el punto está a 0,7 km de la XEMA Vielha-Elipòrt "
              "(YN, 1.029 m), que COTA ya archiva para verificar. Su altitud "
              "no se conoce (cae fuera del recorte del MDT05)."),
)

PLAN_PREDICCION = "Predicció_100"
VARIABLES = ("temp", "tempXafogor", "precipitacio", "estatCel", "velVent",
             "dirVent", "humitat")

_CTX = ssl.create_default_context(cafile=certifi.where())


class SinClave(RuntimeError):
    pass


def temporada(d: date) -> tuple[date, date] | None:
    """La temporada que contiene `d`, o None."""
    for ini, fin in TEMPORADAS:
        if ini <= d <= fin:
            return ini, fin
    return None


def se_consulta(d: date) -> bool:
    """En temporada o en el periodo de pruebas."""
    return temporada(d) is not None or any(i <= d <= f for i, f in PRUEBAS)


def siguiente_temporada(d: date) -> tuple[date, date] | None:
    futuras = [t for t in TEMPORADAS if t[0] > d]
    return min(futuras) if futuras else None


def clave() -> str:
    k = carga_env().get("METEOCAT_API_KEY", "")
    if not k:
        raise SinClave("falta METEOCAT_API_KEY en .env (o en el secreto del workflow)")
    return k


def _get(ruta: str, timeout: int = 30) -> tuple[dict | list, datetime]:
    req = urllib.request.Request(BASE + ruta, headers={"X-Api-Key": clave()})
    with urllib.request.urlopen(req, context=_CTX, timeout=timeout) as r:
        return json.load(r), datetime.now(timezone.utc)


def consultas_restantes(plan: str = PLAN_PREDICCION) -> int | None:
    """Lo que queda del cupo mensual de `plan`. Esta consulta no gasta cupo."""
    datos, _ = _get("/quotes/v1/consum-actual")
    for p in datos.get("plans", []):
        if p.get("nom") == plan:
            return int(p["consultesRestants"])
    return None


def descarga_horaria(municipio: str = MUNICIPIO) -> dict:
    """Una consulta de predicción (gasta 1 del cupo). Devuelve la respuesta
    tal cual, con el instante de la consulta: Meteocat no da hora de emisión."""
    datos, cuando = _get(f"/pronostic/v1/municipalHoraria/{municipio}")
    return {"consultado_en": cuando.strftime("%Y-%m-%dT%H:%MZ"),
            "municipio": municipio, "respuesta": datos}


def _num(v):
    if v is None or v == "":
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def series(respuesta: dict) -> dict[str, dict[str, float | None]]:
    """{hora UTC 'AAAA-MM-DDTHH:00Z': {variable: valor}} sin alterar los valores.

    Meteocat da los números como texto («3.3»); se pasan a número tal cual,
    sin redondear. `precipitacio` viene en `valor` y no en `valors`.
    """
    fuera: dict[str, dict[str, float | None]] = {}
    for dia in respuesta.get("dies", []):
        for var, cont in dia.get("variables", {}).items():
            if var not in VARIABLES:
                continue
            for x in cont.get("valors") or cont.get("valor") or []:
                t = x.get("data")
                if t:
                    fuera.setdefault(t, {})[var] = _num(x.get("valor"))
    return dict(sorted(fuera.items()))
