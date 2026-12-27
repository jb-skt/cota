"""Contrato común de datos de COTA.

Todo lo que entra al sistema, venga del modelo que venga, sale de aquí con la
misma forma. Es lo que permite añadir un modelo nuevo sin reescribir nada.

Dos tipos de registro, deliberadamente separados:

  Prevision  · valor que PUBLICA un modelo. Se guarda tal cual lo dio, en su
               unidad normalizada, sin tocarlo.
  Derivada   · valor que CALCULA COTA. Lleva siempre el método, su versión y
               las referencias de entrada, para poder rehacer el cálculo o
               desautorizarlo si el método resulta estar mal.

Nunca se mezclan. Si alguien consulta la API y ve un valor, puede saber si lo
dijo el ECMWF o lo dedujimos nosotros.
"""
from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import datetime, timezone

# --------------------------------------------------------------- unidades
#
# Unidad canónica por variable. La conversión ocurre UNA vez, en el conector,
# y a partir de ahí nadie vuelve a preguntarse en qué unidad está un número.

UNIDADES = {
    "temperatura_2m": "degC",
    "punto_rocio_2m": "degC",
    "humedad_relativa_2m": "percent",
    "viento_velocidad_10m": "m s-1",
    "viento_direccion_10m": "degrees_true",
    "viento_racha_10m": "m s-1",
    "precipitacion_acumulada": "mm",
    "precipitacion_intensidad": "mm h-1",
    "nieve_acumulada": "mm",          # equivalente en agua
    "nubosidad_total": "percent",
    "nubosidad_baja": "percent",
    "nubosidad_media": "percent",
    "nubosidad_alta": "percent",
    "presion_nivel_mar": "Pa",
    # Visibilidad horizontal en superficie. La publican GFS e ICON-EU; el IFS
    # abierto no. Es la que separa «nuboso» de «dentro de la niebla».
    "visibilidad": "m",
    # Altura del isocero sobre el nivel del mar, tal como la calcula el propio
    # modelo con su perfil completo (GFS: HGT en «0C isotherm»; ICON: HZEROCL).
    "nivel_congelacion": "m",
    "altura_geopotencial": "m",
    # Orografía del propio modelo: a qué altura cree el modelo que está el
    # terreno en esa celda. Sin esto no se puede descender a la cota real.
    "altitud_modelo_m": "m",
    # Perfil vertical, para calcular el gradiente térmico real en vez de
    # suponer uno estándar.
    #
    # Hay 925 Y 900 porque los modelos no publican los mismos niveles: el GFS
    # da 900 hPa y el IFS abierto no, sus niveles son 1000, 925, 850, 700…
    # Inventar un 900 interpolado desde 925 sería fabricar un dato que el
    # modelo no dijo. Cada uno declara el nivel que publica y el gradiente se
    # ajusta sobre los que haya.
    "temperatura_925hPa": "degC",
    "temperatura_900hPa": "degC",
    "temperatura_850hPa": "degC",
    "temperatura_700hPa": "degC",
    # Humedad relativa de los mismos niveles: dice si la cota está en la nube.
    "humedad_925hPa": "percent",
    "humedad_900hPa": "percent",
    "humedad_850hPa": "percent",
    "humedad_700hPa": "percent",
    "altura_925hPa": "m",
    "altura_900hPa": "m",
    "altura_850hPa": "m",
    "altura_700hPa": "m",
    # Derivadas por COTA
    "temperatura_cota": "degC",
    "gradiente_termico": "degC km-1",
}

# Límites físicos razonables. Un valor fuera de rango no se corrige en
# silencio: se marca como sospechoso y se registra por qué.
LIMITES = {
    "temperatura_2m": (-90.0, 60.0),
    "punto_rocio_2m": (-95.0, 45.0),
    "humedad_relativa_2m": (0.0, 100.0),
    "viento_velocidad_10m": (0.0, 120.0),
    "viento_direccion_10m": (0.0, 360.0),
    "viento_racha_10m": (0.0, 150.0),
    "precipitacion_acumulada": (0.0, 2000.0),
    "precipitacion_intensidad": (0.0, 400.0),
    "nieve_acumulada": (0.0, 2000.0),
    "nubosidad_total": (0.0, 100.0),
    "nubosidad_baja": (0.0, 100.0),
    "nubosidad_media": (0.0, 100.0),
    "nubosidad_alta": (0.0, 100.0),
    "presion_nivel_mar": (80000.0, 110000.0),
    "visibilidad": (0.0, 200000.0),
    "nivel_congelacion": (0.0, 8000.0),
    "altura_geopotencial": (-500.0, 9000.0),
    "altitud_modelo_m": (-500.0, 9000.0),
    "temperatura_925hPa": (-60.0, 50.0),
    "temperatura_900hPa": (-60.0, 50.0),
    "temperatura_850hPa": (-60.0, 45.0),
    "temperatura_700hPa": (-70.0, 35.0),
    # El aire sobresaturado respecto al hielo pasa de 100 sin ser un error.
    "humedad_925hPa": (0.0, 130.0),
    "humedad_900hPa": (0.0, 130.0),
    "humedad_850hPa": (0.0, 130.0),
    "humedad_700hPa": (0.0, 130.0),
    "altura_925hPa": (0.0, 2500.0),
    "altura_900hPa": (0.0, 3000.0),
    "altura_850hPa": (200.0, 4000.0),
    "altura_700hPa": (1500.0, 6000.0),
    "temperatura_cota": (-90.0, 60.0),
    # Un gradiente positivo es inversión térmica: existe y es frecuente en
    # valles pirenaicos, así que el rango lo admite.
    "gradiente_termico": (-15.0, 10.0),
}

# Estados de calidad posibles. `sospechoso` NO se descarta: se guarda marcado,
# porque un valor raro puede ser un error nuestro o un temporal de verdad.
CALIDAD_OK = "ok"
CALIDAD_SOSPECHOSO = "sospechoso"
CALIDAD_FUERA_RANGO = "fuera_rango"
CALIDAD_AUSENTE = "ausente"


def ahora_utc() -> datetime:
    return datetime.now(timezone.utc)


def a_iso(d: datetime) -> str:
    """Siempre UTC y siempre con sufijo. El proyecto ya tuvo un fallo por
    guardar horas locales sin marcar; no se repite."""
    if d.tzinfo is None:
        raise ValueError("fecha sin zona horaria: el contrato exige UTC explícito")
    return d.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


@dataclass(frozen=True)
class Ejecucion:
    """Una pasada de un modelo. Lo que en inglés se llama *run*."""
    provider_id: str          # "ecmwf", "noaa"
    model_id: str             # "ifs_oper_0p25", "gfs_0p25"
    run_time_utc: datetime    # instante de la pasada (00Z, 06Z…)
    descubierta_en_utc: datetime
    resolucion_grados: float
    estado: str = "detectada"   # detectada | descargando | completa | fallida
    pasos_disponibles: tuple[int, ...] = ()
    nota: str = ""

    @property
    def run_id(self) -> str:
        """Identificador estable y reproducible de la ejecución."""
        return f"{self.provider_id}:{self.model_id}:{a_iso(self.run_time_utc)}"


@dataclass(frozen=True)
class Prevision:
    """Un valor previsto por un modelo en un punto y un instante."""
    provider_id: str
    model_id: str
    run_id: str
    run_time_utc: datetime
    valid_time_utc: datetime
    ingested_at_utc: datetime
    latitude: float
    longitude: float
    elevation_m: float | None
    variable: str
    value: float | None
    unit: str
    quality_status: str
    source_reference: str          # URL o ruta exacta del producto de origen
    # Sólo para variables derivadas por COTA:
    derivation_method: str | None = None
    derivation_version: str | None = None
    input_references: tuple[str, ...] = ()

    @property
    def es_derivada(self) -> bool:
        return self.derivation_method is not None

    @property
    def horizonte_h(self) -> float:
        return (self.valid_time_utc - self.run_time_utc).total_seconds() / 3600.0

    @property
    def clave(self) -> str:
        """Clave de identidad. Dos filas con la misma clave son el mismo dato:
        es lo que hace la ingesta idempotente."""
        crudo = (f"{self.run_id}|{a_iso(self.valid_time_utc)}|{self.variable}|"
                 f"{self.latitude:.5f}|{self.longitude:.5f}|"
                 f"{self.derivation_method or ''}")
        return hashlib.sha1(crudo.encode()).hexdigest()

def evalua_calidad(variable: str, valor: float | None) -> tuple[float | None, str]:
    """Control de rango físico.

    No corrige: clasifica. Un −200 °C se guarda como fuera de rango y se
    excluye de los cálculos, pero queda registrado. Inventar un valor
    plausible en su lugar sería peor que no tener dato.
    """
    if valor is None:
        return None, CALIDAD_AUSENTE
    try:
        v = float(valor)
    except (TypeError, ValueError):
        return None, CALIDAD_AUSENTE
    if v != v:                                   # NaN
        return None, CALIDAD_AUSENTE
    lim = LIMITES.get(variable)
    if lim is None:
        return v, CALIDAD_OK
    bajo, alto = lim
    if v < bajo or v > alto:
        return v, CALIDAD_FUERA_RANGO
    # margen de aviso: cerca del límite, pero no imposible
    rango = alto - bajo
    if v < bajo + rango * 0.001 or v > alto - rango * 0.001:
        return v, CALIDAD_SOSPECHOSO
    return v, CALIDAD_OK


# ------------------------------------------------------- conversiones base

def kelvin_a_celsius(k: float) -> float:
    return k - 273.15


def fraccion_a_porcentaje(f: float) -> float:
    """De fracción 0–1 a porcentaje. SÓLO para modelos que publican fracción
    (el IFS: `tcc` en «(0 - 1)»).

    Antes adivinaba la escala por el valor: «si está entre 0 y 1, es
    fracción». GFS e ICON-EU publican en % (comprobado en el GRIB el
    2026-10-15), así que un 0,6 % de nube baja se convertía en un 60 % y
    pintaba niebla donde no había nada. La escala la dice cada conector, que
    es quien sabe qué publica su modelo."""
    return f * 100.0


def componentes_a_viento(u: float, v: float) -> tuple[float, float]:
    """De componentes U/V a velocidad y dirección METEOROLÓGICA
    (de dónde viene el viento, no hacia dónde va). Confundirlas es un
    clásico: 180° de error."""
    import math
    velocidad = math.hypot(u, v)
    direccion = (math.degrees(math.atan2(-u, -v)) + 360.0) % 360.0
    return velocidad, direccion
