"""Configuración y secretos de COTA.

Lee `.env` de la raíz del proyecto. Ese fichero está en `.gitignore` y no se
versiona nunca. Si una clave falta, el conector que la necesita se declara
bloqueado en lugar de fallar a mitad de una ingesta.
"""
from __future__ import annotations

import os
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
ENV = RAIZ / ".env"


def carga_env() -> dict[str, str]:
    """Lee .env sin dependencias externas."""
    valores: dict[str, str] = {}
    if ENV.exists():
        for linea in ENV.read_text().splitlines():
            linea = linea.strip()
            if not linea or linea.startswith("#") or "=" not in linea:
                continue
            k, v = linea.split("=", 1)
            valores[k.strip()] = v.strip().strip('"').strip("'")
    valores.update({k: v for k, v in os.environ.items() if k in valores or
                    k.startswith(("METEOFRANCE_", "AEMET_", "METEOCAT_"))})
    return valores


def secreto(nombre: str) -> str | None:
    return carga_env().get(nombre) or None


def disponible(nombre: str) -> bool:
    v = secreto(nombre)
    return bool(v and len(v) > 20)


def estado_credenciales() -> dict[str, str]:
    """Para el panel de estado: qué hay configurado, sin revelar el valor."""
    salida = {}
    for clave in ("METEOFRANCE_TOKEN", "AEMET_API_KEY"):
        v = secreto(clave)
        if not v:
            salida[clave] = "ausente"
        elif clave == "METEOFRANCE_TOKEN" and v.count(".") != 2:
            salida[clave] = "incompleto: un JWT tiene 3 partes separadas por puntos"
        else:
            salida[clave] = f"configurado ({len(v)} caracteres)"
    return salida
