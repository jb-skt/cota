"""Base común de los conectores meteorológicos.

Un conector sabe tres cosas y nada más: qué ejecuciones hay, cómo bajar lo
imprescindible de una, y cómo convertirlo al contrato común. Todo lo demás
—persistencia, reintentos, caché, orquestación— vive fuera.

Añadir un modelo nuevo es escribir una subclase. No se toca nada más.
"""
from __future__ import annotations

import math
from abc import ABC, abstractmethod
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Iterable, Sequence

from ..contrato import (Ejecucion, Prevision, ahora_utc, evalua_calidad,
                        UNIDADES)
from ..http import Cliente
from ..registro import exige_aprobada


class Conector(ABC):
    provider_id: str = ""
    model_id: str = ""
    resolucion_grados: float = 0.25
    pasadas_utc: tuple[int, ...] = (0, 6, 12, 18)
    # Cuánto tarda el organismo en publicar una pasada, aproximadamente.
    # Se usa para no pedir una ejecución que aún no puede existir.
    retardo_publicacion_h: float = 4.0

    def __init__(self, cliente: Cliente):
        self.fuente = exige_aprobada(self.provider_id)   # puerta de licencia
        self.cliente = cliente

    # ------------------------------------------------------------ metadatos
    def pasadas_candidatas(self, ahora: datetime | None = None,
                           cuantas: int = 4) -> list[datetime]:
        """Pasadas que, por reloj, ya deberían estar publicadas.

        Devuelve de la más reciente a la más antigua. Que una esté en la lista
        no significa que exista: eso lo decide `detecta_ejecucion`.
        """
        ahora = ahora or ahora_utc()
        candidatas: list[datetime] = []
        d = ahora.replace(minute=0, second=0, microsecond=0)
        for _ in range(cuantas * 24):
            if d.hour in self.pasadas_utc:
                if (ahora - d).total_seconds() / 3600.0 >= self.retardo_publicacion_h:
                    candidatas.append(d)
                    if len(candidatas) >= cuantas:
                        break
            d -= timedelta(hours=1)
        return candidatas

    @abstractmethod
    def detecta_ejecucion(self, run_time: datetime) -> Ejecucion | None:
        """¿Está publicada esta pasada? `None` si todavía no."""

    @abstractmethod
    def descarga_y_normaliza(self, ejecucion: Ejecucion,
                             puntos: Sequence[tuple[float, float]],
                             pasos_h: Sequence[int]) -> list[Prevision]:
        """Baja lo imprescindible y devuelve previsiones ya normalizadas."""

    # -------------------------------------------------------------- ayudas
    def ultima_disponible(self, cuantas: int = 4) -> Ejecucion | None:
        """Primera pasada publicada, de la más reciente hacia atrás.

        Si ninguna lo está, devuelve None sin bloquear: el orquestador
        esperará a la siguiente comprobación programada.
        """
        for t in self.pasadas_candidatas(cuantas=cuantas):
            e = self.detecta_ejecucion(t)
            if e is not None:
                return e
        return None

    def _prevision(self, ejecucion: Ejecucion, valid: datetime, lat: float,
                   lon: float, variable: str, valor: float | None,
                   referencia: str, elevacion: float | None = None) -> Prevision:
        v, calidad = evalua_calidad(variable, valor)
        return Prevision(
            provider_id=self.provider_id, model_id=self.model_id,
            run_id=ejecucion.run_id, run_time_utc=ejecucion.run_time_utc,
            valid_time_utc=valid, ingested_at_utc=ahora_utc(),
            latitude=round(lat, 5), longitude=round(lon, 5), elevation_m=elevacion,
            variable=variable, value=v, unit=UNIDADES[variable],
            quality_status=calidad, source_reference=referencia)


# --------------------------------------------------------------- rejillas

def celda_mas_cercana(lat: float, lon: float, lat0: float, lon0: float,
                      dlat: float, dlon: float, ni: int, nj: int,
                      lat_descendente: bool = True) -> tuple[int, float, float]:
    """Índice de la celda de rejilla más próxima a un punto, y su centro.

    Devuelve el índice plano tal y como lo ordena GRIB (fila a fila desde la
    primera latitud) junto a las coordenadas reales de la celda, que es lo que
    hay que guardar: fingir que el valor está exactamente en el punto pedido
    sería atribuirle una precisión que la rejilla no tiene.
    """
    paso_lat = -abs(dlat) if lat_descendente else abs(dlat)
    j = round((lat - lat0) / paso_lat)
    # La longitud se mide SIEMPRE hacia el este desde el origen, con módulo
    # 360. Sin el módulo, un recorte que cruza el meridiano cero (lon0 = 359,14
    # para pedir desde −0,86) daba un índice negativo que se recortaba a 0:
    # todos los puntos caían en la primera columna y devolvían el mismo valor.
    # Pasó, y lo detectó la demostración de las tres estaciones.
    i = round(((lon - lon0) % 360.0) / abs(dlon))
    j = max(0, min(nj - 1, j))
    i = max(0, min(ni - 1, i))
    return j * ni + i, lat0 + j * paso_lat, (lon0 + i * abs(dlon)) % 360.0


def normaliza_longitud(lon: float, base_cero_360: bool) -> float:
    """GFS publica en 0–360 y el IFS también; las estaciones vienen en
    −180–180. Convertir mal es colocar un punto en la otra punta del mundo."""
    if base_cero_360:
        return lon % 360.0
    return ((lon + 180.0) % 360.0) - 180.0


def distancia_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    R = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


# ------------------------------------------------------------- acumulados

def desacumula(series: list[tuple[int, float | None]],
               reinicia_en: int | None = None) -> list[tuple[int, float | None]]:
    """Convierte una serie acumulada desde el inicio de la pasada en
    incrementos por intervalo.

    REGLA DURA: si el acumulado baja, el intervalo se marca como no calculable
    (`None`) en vez de devolver un negativo o un cero. Un acumulado que
    decrece significa que el producto cambió de ventana o que falta un paso, y
    restar a ciegas inventa precipitación que el modelo no predijo.
    """
    salida: list[tuple[int, float | None]] = []
    previo_paso, previo_valor = None, None
    for paso, valor in sorted(series):
        if valor is None:
            salida.append((paso, None))
            previo_paso, previo_valor = paso, None
            continue
        if previo_valor is None:
            # primer paso con dato: el acumulado ES el incremento desde el run
            salida.append((paso, valor if previo_paso is None else None))
        else:
            if reinicia_en and paso % reinicia_en == 0 and previo_paso and \
                    previo_paso % reinicia_en != 0:
                salida.append((paso, None))      # cruce de ventana: no comparable
            else:
                d = valor - previo_valor
                salida.append((paso, d if d >= -1e-6 else None))
        previo_paso, previo_valor = paso, valor
    return salida


def intensidad_horaria(series: list[tuple[int, float | None]]) -> list[tuple[int, float | None]]:
    """Intensidad en mm/h de cada intervalo: incremento ÷ horas del intervalo.

    `desacumula` devuelve el incremento ENTRE PASOS, y se guardaba tal cual como
    `precipitacion_intensidad`, cuya unidad en el contrato es mm h-1. Con pasos
    de 6 h eso son mm en 6 h etiquetados como mm por hora: un factor 6. No hizo
    daño porque toda la precipitación ingerida hasta el 2026-10-14 era cero,
    pero habría multiplicado por seis cualquier lluvia del IFS a paso de 6 h.

    El primer paso con dato cuenta desde el inicio de la pasada. Un intervalo
    de cero horas (el paso 0) no tiene intensidad definida y devuelve None.
    """
    salida: list[tuple[int, float | None]] = []
    previo: int | None = None
    for paso, inc in desacumula(series):
        horas = paso - (previo if previo is not None else 0)
        previo = paso
        if inc is None or horas <= 0:
            salida.append((paso, None))
        else:
            salida.append((paso, inc / horas))
    return salida

