"""Conectores meteorológicos de COTA.

Añadir un modelo = añadir una subclase de `Conector` y registrarla aquí.
Ningún otro fichero cambia.
"""
from .base import Conector
from .ecmwf_ifs import ConectorIFS
from .noaa_gfs import ConectorGFS

DISPONIBLES = {
    ConectorIFS.model_id: ConectorIFS,
    ConectorGFS.model_id: ConectorGFS,
}

__all__ = ["Conector", "ConectorIFS", "ConectorGFS", "DISPONIBLES"]
