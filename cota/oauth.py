"""Gestión del token OAuth2 de Météo-France.

Por qué hace falta: el portal ofrece dos modos de autenticación. La **API Key**
dura tres años pero, en las pruebas del 2026-10-14, el gateway la acepta para
metadatos y devuelve «Synopsis backend error» al descargar datos. El token
**OAuth2** dura una hora.

Pedirle al usuario que pegue un token cada hora no es una solución. Este módulo
lo obtiene solo mediante el flujo `client_credentials` y lo renueva antes de
que caduque.

Lo que hace falta en `.env`:

    METEOFRANCE_CLIENT_ID=...
    METEOFRANCE_CLIENT_SECRET=...

Ambos están en el portal, en Applications → DefaultApplication → Production
Keys. Si no están, se cae a `METEOFRANCE_TOKEN` (la API Key) y se declara.
"""
from __future__ import annotations

import base64
import json
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass

import certifi

from .config import secreto

CTX = ssl.create_default_context(cafile=certifi.where())
TOKEN_URL = "https://portail-api.meteofrance.fr/token"
# Margen antes de la caducidad. Un token que expira a mitad de una descarga
# larga aborta la ingesta; renovar 120 s antes sale gratis.
MARGEN_S = 120


class SinCredenciales(Exception):
    """No hay ni client_credentials ni API Key configurados."""


@dataclass
class _Cache:
    token: str = ""
    expira_en: float = 0.0
    modo: str = ""


_cache = _Cache()


def _pide_token(client_id: str, client_secret: str) -> tuple[str, float]:
    """Flujo client_credentials. Devuelve (token, instante de caducidad)."""
    credencial = base64.b64encode(f"{client_id}:{client_secret}".encode()).decode()
    datos = urllib.parse.urlencode({"grant_type": "client_credentials"}).encode()
    pet = urllib.request.Request(
        TOKEN_URL, data=datos,
        headers={"Authorization": f"Basic {credencial}",
                 "Content-Type": "application/x-www-form-urlencoded"})
    with urllib.request.urlopen(pet, timeout=60, context=CTX) as r:
        d = json.loads(r.read())
    if "access_token" not in d:
        raise SinCredenciales(f"respuesta sin access_token: {list(d)}")
    return d["access_token"], time.time() + float(d.get("expires_in", 3600))


def token() -> tuple[str, str]:
    """Devuelve (token, modo). `modo` es 'oauth2' o 'apikey'.

    El modo importa: el conector tiene que saber si mandar `Authorization:
    Bearer` o la cabecera `apikey`, que no son intercambiables.
    """
    if _cache.token and time.time() < _cache.expira_en - MARGEN_S:
        return _cache.token, _cache.modo

    cid = secreto("METEOFRANCE_CLIENT_ID")
    cs = secreto("METEOFRANCE_CLIENT_SECRET")
    if cid and cs:
        tok, expira = _pide_token(cid, cs)
        _cache.token, _cache.expira_en, _cache.modo = tok, expira, "oauth2"
        return tok, "oauth2"

    api = secreto("METEOFRANCE_TOKEN")
    if api:
        # La API Key no caduca en horas; se cachea un rato por comodidad.
        _cache.token, _cache.expira_en, _cache.modo = api, time.time() + 3600, "apikey"
        return api, "apikey"

    raise SinCredenciales(
        "faltan METEOFRANCE_CLIENT_ID y METEOFRANCE_CLIENT_SECRET en .env "
        "(y tampoco hay METEOFRANCE_TOKEN)")


def cabeceras() -> dict[str, str]:
    """Cabeceras de autenticación según el modo disponible."""
    tok, modo = token()
    return {"Authorization": f"Bearer {tok}"} if modo == "oauth2" else {"apikey": tok}


def estado() -> dict[str, str]:
    """Para el panel: qué modo se usaría, sin revelar el valor."""
    cid = secreto("METEOFRANCE_CLIENT_ID")
    cs = secreto("METEOFRANCE_CLIENT_SECRET")
    api = secreto("METEOFRANCE_TOKEN")
    if cid and cs:
        return {"modo": "oauth2", "detalle": f"client_credentials, id {cid[:8]}…",
                "renovacion": "automática cada hora"}
    if api:
        return {"modo": "apikey", "detalle": f"API Key de {len(api)} caracteres",
                "renovacion": "no hace falta (3 años), pero la descarga de "
                              "datos devuelve error de backend"}
    return {"modo": "ninguno", "detalle": "sin credenciales", "renovacion": "—"}
