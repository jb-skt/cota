"""Cliente HTTP de COTA: reintentos, backoff, rangos y caché en disco.

Un conector nunca llama a `urlopen` directamente. Pasa por aquí, y aquí se
concentra todo lo que puede salir mal con una red: cortes, 429, 503,
respuestas truncadas y descargas repetidas.
"""
from __future__ import annotations

import hashlib
import json
import os
import ssl
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

import certifi

CTX = ssl.create_default_context(cafile=certifi.where())
AGENTE = "cota-weather-engine/0.1 (+contacto: jbononato@gmail.com)"

REINTENTABLES = {408, 429, 500, 502, 503, 504}
# Códigos en los que el servidor afirma que el recurso NO ESTÁ. Cualquier otro
# fallo significa «no te lo puedo decir ahora», que no es lo mismo.
NO_PUBLICADO = {403, 404, 410}


class DescargaIncompleta(Exception):
    """El servidor dijo una longitud y entregó otra."""


class ProveedorNoDisponible(Exception):
    """Agotados los reintentos."""


@dataclass
class Metricas:
    """Lo que hay que saber para el panel de coste y volumen."""
    peticiones: int = 0
    reintentos: int = 0
    bytes: int = 0
    segundos: float = 0.0
    aciertos_cache: int = 0
    fallos: int = 0
    # El IFS descarga los campos de un paso en varios hilos con el mismo
    # cliente: sin cerrojo, dos `+=` a la vez pierden una suma.
    _cerrojo: threading.Lock = field(default_factory=threading.Lock, repr=False,
                                     compare=False)

    def suma(self, **cuanto) -> None:
        with self._cerrojo:
            for k, v in cuanto.items():
                setattr(self, k, getattr(self, k) + v)

    def resumen(self) -> dict:
        return {"peticiones": self.peticiones, "reintentos": self.reintentos,
                "bytes": self.bytes, "mb": round(self.bytes / 1_048_576, 3),
                "segundos": round(self.segundos, 2),
                "aciertos_cache": self.aciertos_cache, "fallos": self.fallos}


class Cliente:
    def __init__(self, cache_dir: Path | None = None, intentos: int = 4,
                 espera_base: float = 2.0, timeout: int = 120):
        self.cache_dir = Path(cache_dir) if cache_dir else None
        if self.cache_dir:
            self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.intentos = intentos
        self.espera_base = espera_base
        self.timeout = timeout
        self.metricas = Metricas()

    # ------------------------------------------------------------- caché
    def _ruta_cache(self, url: str, rango: tuple[int, int] | None) -> Path | None:
        if not self.cache_dir:
            return None
        clave = hashlib.sha1(f"{url}|{rango}".encode()).hexdigest()
        return self.cache_dir / f"{clave}.bin"

    # ----------------------------------------------------------- descarga
    def get(self, url: str, rango: tuple[int, int] | None = None,
            usar_cache: bool = True) -> bytes:
        """Descarga con reintentos. `rango` pide sólo esos bytes (HTTP 206).

        Evitar descargas duplicadas no es una optimización: con ficheros
        globales de 650 KB por campo, repetir una ingesta sin caché multiplica
        el coste de red por el número de ejecuciones.
        """
        destino = self._ruta_cache(url, rango)
        if usar_cache and destino and destino.exists():
            self.metricas.suma(aciertos_cache=1)
            return destino.read_bytes()

        ultimo_error: Exception | None = None
        for intento in range(self.intentos):
            t0 = time.time()
            try:
                cabeceras = {"User-Agent": AGENTE}
                if rango:
                    cabeceras["Range"] = f"bytes={rango[0]}-{rango[1]}"
                pet = urllib.request.Request(url, headers=cabeceras)
                with urllib.request.urlopen(pet, timeout=self.timeout, context=CTX) as r:
                    datos = r.read()
                    declarada = r.headers.get("Content-Length")
                self.metricas.suma(peticiones=1, bytes=len(datos),
                                   segundos=time.time() - t0)

                # Detección de fichero incompleto: si el servidor declaró un
                # tamaño y no coincide, NO se acepta. Un GRIB truncado decodifica
                # a medias y mete basura silenciosa en la base de datos.
                if declarada is not None and int(declarada) != len(datos):
                    raise DescargaIncompleta(
                        f"{url}: declarados {declarada} B, recibidos {len(datos)} B")
                if rango is not None:
                    esperados = rango[1] - rango[0] + 1
                    if len(datos) != esperados:
                        raise DescargaIncompleta(
                            f"{url}: rango de {esperados} B, recibidos {len(datos)} B")

                if destino:
                    tmp = destino.with_suffix(".parcial")
                    tmp.write_bytes(datos)
                    os.replace(tmp, destino)      # atómico
                return datos

            except urllib.error.HTTPError as e:
                self.metricas.suma(segundos=time.time() - t0)
                ultimo_error = e
                if e.code not in REINTENTABLES:
                    self.metricas.suma(fallos=1)
                    raise
            except (urllib.error.URLError, DescargaIncompleta, TimeoutError, OSError) as e:
                self.metricas.suma(segundos=time.time() - t0)
                ultimo_error = e

            if intento < self.intentos - 1:
                self.metricas.suma(reintentos=1)
                time.sleep(self._espera(ultimo_error, intento))

        self.metricas.suma(fallos=1)
        raise ProveedorNoDisponible(
            f"{url}: agotados {self.intentos} intentos. Último error: {ultimo_error}")

    def _espera(self, error: Exception | None, intento: int) -> float:
        """Cuánto esperar antes del siguiente intento.

        Un 429 es el servidor pidiendo que se baje el ritmo, no un fallo de
        red: reintentar a los 2, 4 y 8 s no le da tiempo a nada (el ECMWF
        siguió devolviendo 429 durante nueve minutos el 2026-10-15). Se
        respeta `Retry-After` si llega, y si no se espera bastante más.
        """
        if isinstance(error, urllib.error.HTTPError) and error.code == 429:
            try:
                return min(120.0, float(error.headers.get("Retry-After", "")))
            except (TypeError, ValueError):
                return self.espera_base * 5 * (2 ** intento)
        return self.espera_base * (2 ** intento)

    def existe(self, url: str) -> bool:
        """HEAD para detectar si una ejecución ya está publicada.

        Que no exista NO es un error: el modelo aún no la ha publicado y hay
        que esperar a la siguiente comprobación programada.

        Pero devuelve False SÓLO cuando el servidor afirma que no está. Antes
        se tragaba cualquier excepción, y eso confunde dos cosas distintas:
        «todavía no hay pasada» con «no te lo puedo decir ahora». Un 429 o un
        503 contados como «no hay pasada» hacen que el orquestador espere
        callado para siempre, sin que nada aparezca como fallo.

        No es hipotético: data.ecmwf.int empezó a devolver 429 sin
        `Retry-After` el 2026-10-14 y la ingesta del IFS informaba de «ninguna
        pasada publicada todavía», que es falso y manda a buscar en el sitio
        equivocado.
        """
        ultimo: Exception | None = None
        for intento in range(self.intentos):
            try:
                pet = urllib.request.Request(url, method="HEAD",
                                             headers={"User-Agent": AGENTE})
                with urllib.request.urlopen(pet, timeout=30, context=CTX) as r:
                    return 200 <= r.status < 300
            except urllib.error.HTTPError as e:
                if e.code in NO_PUBLICADO:
                    return False
                ultimo = e
                if e.code not in REINTENTABLES:
                    self.metricas.suma(fallos=1)
                    raise
            except (urllib.error.URLError, TimeoutError, OSError) as e:
                ultimo = e
            if intento < self.intentos - 1:
                self.metricas.suma(reintentos=1)
                time.sleep(self.espera_base * (2 ** intento))
        self.metricas.suma(fallos=1)
        raise ProveedorNoDisponible(
            f"{url}: no se puede saber si la pasada está publicada. "
            f"Agotados {self.intentos} intentos. Último error: {ultimo}")

    def texto(self, url: str, usar_cache: bool = True) -> str:
        return self.get(url, usar_cache=usar_cache).decode("utf-8", errors="replace")
