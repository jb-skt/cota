"""AEMET OpenData: observación horaria de los termómetros de Sierra Nevada.

Para qué. La XEMA sólo cubre Cataluña, así que el acierto de COTA estaba
medido en el Pirineo y en ningún sitio más. AEMET tiene dos estaciones
automáticas dentro de la zona esquiable de Sierra Nevada.

Cómo responde. En dos pasos: la consulta (con la clave en la cabecera
`api_key`) devuelve un sobre {estado, descripcion, datos, metadatos} y los
datos están en la dirección de `datos`, que es pública y no lleva clave. El
`estado` del sobre puede ser un error aunque el HTTP sea 200.

Definición de los campos: https://opendata.aemet.es/opendata/sh/55c2971b
(leída el 2026-12-08). `fint` es la hora UTC del final del periodo; `ta` es
la temperatura en ese instante; `vv`, el viento medio de los 10 minutos
anteriores, y `vmax`, la racha máxima de la hora anterior, en m/s.

Licencia: cota/registro.py → `aemet` (aprobada). Hay que citar a AEMET.
"""
from __future__ import annotations

import json
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

import certifi

from .config import carga_env
from .registro import exige_aprobada

BASE = "https://opendata.aemet.es/opendata/api"
SERVIDOR = "opendata.aemet.es"

# Posición y altitud de la ficha de cada estación en aemet.es (2026-12-08).
# La 5511 se llama Pradollano, pero está a 3.092 m y no en el pueblo.
ESTACIONES = {
    "5511": {"nombre": "Pradollano, Parque Nacional Sierra Nevada",
             "lat": 37.06444, "lon": -3.37139, "alt": 3092},
    "5516D": {"nombre": "Sierra Nevada «Radiotelescopio»",
              "lat": 37.06306, "lon": -3.38694, "alt": 2856},
}

INTENTOS = 4
ESPERA_S = 5.0
_CTX = ssl.create_default_context(cafile=certifi.where())


class SinClave(RuntimeError):
    pass


class ErrorAemet(RuntimeError):
    def __init__(self, estado: int, descripcion: str):
        super().__init__(f"AEMET responde {estado}: {descripcion}")
        self.estado = estado


def clave() -> str:
    k = carga_env().get("AEMET_API_KEY", "")
    if not k:
        raise SinClave("falta AEMET_API_KEY en .env (o en el secreto del workflow)")
    return k


def _texto(b: bytes) -> str:
    """AEMET declara ISO-8859-15, pero parte de sus recursos llega en UTF-8."""
    try:
        return b.decode("utf-8")
    except UnicodeDecodeError:
        return b.decode("iso-8859-15")


def _abre(url: str, cabeceras: dict[str, str]) -> bytes:
    req = urllib.request.Request(url, headers=cabeceras)
    with urllib.request.urlopen(req, context=_CTX, timeout=40) as r:
        return r.read()


def _json(url: str, cabeceras: dict[str, str]) -> dict | list:
    """GET con reintento si el servidor está saturado (429, 5xx) o no responde."""
    for intento in range(INTENTOS):
        ultimo = intento == INTENTOS - 1
        try:
            d = json.loads(_texto(_abre(url, cabeceras)))
            estado = d.get("estado", 200) if isinstance(d, dict) else 200
            if estado == 200:
                return d
            error = ErrorAemet(int(estado), str(d.get("descripcion", "")))
        except urllib.error.HTTPError as e:
            error = ErrorAemet(e.code, str(e.reason))
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            error = ErrorAemet(0, f"sin respuesta ({type(e).__name__})")
        except ValueError:
            error = ErrorAemet(0, "la respuesta no es JSON")
        if ultimo or not (error.estado in (0, 429) or error.estado >= 500):
            raise error
        time.sleep(ESPERA_S * 2 ** intento)
    raise AssertionError("inalcanzable")


def descarga(codigo: str) -> list[dict]:
    """Las últimas horas de una estación, tal como las da AEMET."""
    exige_aprobada("aemet")
    sobre = _json(f"{BASE}/observacion/convencional/datos/estacion/{codigo}",
                  {"api_key": clave(), "Accept": "application/json"})
    url = sobre.get("datos", "") if isinstance(sobre, dict) else ""
    partes = urllib.parse.urlsplit(url)
    if partes.scheme != "https" or partes.hostname != SERVIDOR:
        raise ErrorAemet(0, "el sobre no trae una dirección de datos de AEMET")
    filas = _json(url, {"Accept": "application/json"})       # sin la clave
    if not isinstance(filas, list):
        raise ErrorAemet(0, "los datos no son una lista de lecturas")
    return filas


def hora_utc(fint: str) -> str:
    """'AAAA-MM-DDTHH:MM' UTC. `fint` llega sin zona (es UTC) o con ella."""
    f = fint.strip().replace("Z", "+00:00")
    t = datetime.fromisoformat(f)
    if t.tzinfo is not None:
        t = t.astimezone(timezone.utc)
    return t.strftime("%Y-%m-%dT%H:%M")


def a_tabla(filas: list[dict], codigo: str) -> dict[str, dict[str, float]]:
    """{hora UTC: {campo de AEMET: valor}}, con todos los campos numéricos que
    traiga. Lo que no mide la estación no aparece: ni cero ni nulo."""
    fijos = ("idema", "lat", "lon", "alt", "ubi", "fint")
    fuera: dict[str, dict[str, float]] = {}
    for f in filas:
        if f.get("idema") != codigo or not f.get("fint"):
            continue
        valores = {k: float(v) for k, v in f.items()
                   if k not in fijos and isinstance(v, (int, float)) and not isinstance(v, bool)}
        if valores:
            fuera[hora_utc(f["fint"])] = valores
    return fuera
