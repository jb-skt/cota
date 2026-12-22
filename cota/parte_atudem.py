"""El parte de nieve resumido que publica ATUDEM, para las estaciones de COTA
que no tienen otro parte leído.

ATUDEM (Asociación Turística de Estaciones de Esquí y Montaña) publica en

  https://www.atudem.es/20151009/Partes-nieve.aspx

una tabla con el parte que le manda cada estación española: abierta o
cerrada, remontes, pistas y kilómetros (abiertos y totales), espesor de nieve
mínimo y máximo, tipo de nieve y observaciones. Es HTML servido por su
servidor: 200 a cualquier User-Agent y `robots.txt` sin prohibición
(comprobado el 2026-12-14). Su aviso legal (§4) pide autorización escrita
para reproducir sus contenidos; Javier decidió publicarlo igualmente el
2026-12-14 («publica sin autorización»), como las webcams de Baqueira, y
pedir el permiso a la vez (docs/AUTORIZACIONES.md). Si ATUDEM pide otra
cosa, la fuente vuelve a PENDIENTE en `cota/registro.py → atudem_parte` y no
se pide nada más.

Lo que se ha visto el 2026-12-14 (fixture tests/fixtures/atudem_partes_20261214.html):

  - Una sola hora para toda la página: «Última actualización 19:30», sin
    fecha. Es la hora a la que ATUDEM rehace la página (varias veces al día), no la
    del parte: no dice a qué hora mandó el suyo cada estación (el
    2026-12-21 pasó de 19:30 a 20:00 sin cambiar un dato de las 31). Por
    eso el parte lleva `hora_propia: False` y la web enseña la hora a la que
    COTA lo consultó. `emitido` se guarda para saber de qué día es y cuál de
    dos lecturas es la más reciente. La fecha es la
    del día en que se lee; si la hora queda por delante de la lectura, es la
    de la víspera.
  - Una fila por estación (`<tr>` cuya primera celda lleva
    `ficha_img_estado` con `title="Abierta"` o `"Cerrada"`, el nombre y la
    provincia entre paréntesis) y once celdas: remontes func./total, pistas
    ab./total, km esq./total, espesor mín./máx., tipo de nieve,
    observaciones y teléfono. Decimales con coma («26,7»).
  - «Astún - Candanchú» va en una fila, como en COTA. «Candanchú (fondo)» es
    el circuito nórdico: otra fila, que aquí no se usa.
  - El estado sale del `title`, no de los remontes: Vall de Núria daba
    «Cerrada» con 1 remonte en marcha.

Sólo funciones puras: del HTML al parte normalizado, con las mismas claves
que el de Aramón y los de `cota/partes_estacion.py`, que es lo que leen el
plan del día (`web/mundo/ruta.js → estadoPorParte`), «La estación hoy»
(`web/mundo/parte.js → resumenSimple`) y la nieve acumulada
(`cota/parte_aramon.py → nieve_suelo`).
"""
from __future__ import annotations

import html as _html
import re
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from cota.parte import _TIPO_NIEVE

URL = "https://www.atudem.es/20151009/Partes-nieve.aspx"
CITA = "Parte de nieve de ATUDEM"
ZONA = ZoneInfo("Europe/Madrid")

# Estación de COTA → nombre de su fila en ATUDEM (sin la provincia). Sólo las
# que no tienen otro parte leído: Formigal y Cerler salen del de Aramón
# (cota/parte_aramon.py) y Grandvalira no está en ATUDEM (es andorrana).
ESTACIONES = {
    "baqueira-beret": "Baqueira Beret",
    "astun-candanchu": "Astún - Candanchú",
    "sierra-nevada": "Sierra Nevada",
}

_FILA = re.compile(
    r'<tr>\s*<td>\s*<b>\s*<div id="ficha_img_estado"[^>]*title="([^"]*)"[^>]*>\s*</div>(.*?)</b>\s*</td>(.*?)</tr>',
    re.S)
_CELDA = re.compile(r"<td[^>]*>(.*?)</td>", re.S)
_ACTUALIZADO = re.compile(r"Última actualización\s*(\d{1,2}):(\d{2})")


def _texto(fragmento: str) -> str:
    return re.sub(r"\s+", " ", _html.unescape(re.sub(r"<[^>]+>", " ", fragmento))).strip()


def _numero(texto: str) -> float | None:
    m = re.fullmatch(r"\s*(-?\d+(?:[.,]\d+)?)\s*", texto or "")
    return float(m.group(1).replace(",", ".")) if m else None


def _clave(nombre: str) -> str:
    """«Astún - Candanchú (Huesca)» y «Astún-Candanchú» → «astun candanchu»."""
    sin = re.sub(r"\(.*?\)", " ", nombre).lower()
    for a, b in zip("áéíóúàèòïüç", "aeiouaeoiuc"):
        sin = sin.replace(a, b)
    return re.sub(r"[^a-z0-9]+", " ", sin).strip()


def filas(html: str) -> dict[str, dict]:
    """Todas las filas de la tabla, por la clave de su nombre."""
    out = {}
    for titulo, nombre, resto in _FILA.findall(html):
        c = [_texto(x) for x in _CELDA.findall(resto)]
        if len(c) < 10:
            continue
        nombre = _texto(nombre)
        prov = re.search(r"\(([^)]*)\)\s*$", nombre)
        t = titulo.strip().lower()
        out[_clave(nombre)] = {
            "nombre": re.sub(r"\s*\([^)]*\)\s*$", "", nombre),
            "provincia": prov.group(1) if prov else None,
            "abierta": True if t.startswith("abiert") else False if t.startswith("cerrad") else None,
            "rotulo": titulo.strip() or None,
            "remontes": _numero(c[0]), "remontes_total": _numero(c[1]),
            "pistas": _numero(c[2]), "pistas_total": _numero(c[3]),
            "km": _numero(c[4]), "km_total": _numero(c[5]),
            "espesor_min": _numero(c[6]), "espesor_max": _numero(c[7]),
            "calidad": c[8] or None, "observaciones": c[9] or None,
        }
    return out


def actualizado(html: str, consultado_en: str) -> str | None:
    """«Última actualización 19:30» → «2026-12-14T19:30» (hora de Madrid). La
    página no da fecha: la del día de la lectura, o la víspera si esa hora aún
    no ha llegado."""
    m = _ACTUALIZADO.search(html)
    if not m:
        return None
    leido = datetime.strptime(consultado_en, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).astimezone(ZONA)
    t = leido.replace(hour=int(m.group(1)), minute=int(m.group(2)), second=0, microsecond=0)
    if t > leido + timedelta(minutes=5):
        t -= timedelta(days=1)
    return t.strftime("%Y-%m-%dT%H:%M")


def _calidad(texto: str | None) -> str | None:
    """«POLVO-DURA» → «polvo, dura»; «Fresh» → «reciente»; «n-a» (no aplica) →
    None. Baqueira manda el suyo en inglés (visto el 2026-12-21): se traduce
    como en su parte (cota/parte.py) y lo desconocido se deja tal cual."""
    if not texto or texto.strip().lower() in {"n-a", "n/a", "-"}:
        return None
    return ", ".join(_TIPO_NIEVE.get(p.strip(), p.strip()) for p in texto.lower().split("-") if p.strip())


def normaliza(html: str, consultado_en: str, estacion: str) -> dict:
    """El parte de una estación de COTA (`ESTACIONES`), con las claves del de
    Aramón. Si la página ha cambiado o no trae la estación, un parte con
    error: nunca uno inventado."""
    emitido = actualizado(html, consultado_en)
    if emitido is None:
        return fallido("La página de ATUDEM no trae la hora de actualización: ha cambiado su forma.",
                       consultado_en)
    f = filas(html).get(_clave(ESTACIONES[estacion]))
    if f is None:
        return fallido(f"La tabla de ATUDEM no trae «{ESTACIONES[estacion]}».", consultado_en)
    abierta = f["abierta"]
    return {
        "estado": "ok", "fuente": CITA, "url": URL, "consultado_en": consultado_en,
        "emitido": emitido, "hora_propia": False, "abierta": abierta,
        "rotulo": "Estación abierta" if abierta else "Estación cerrada" if abierta is False else None,
        "aviso": f["observaciones"],
        "cifras": {"remontes": f["remontes"], "pistas": f["pistas"], "km": f["km"],
                   "temperatura_c": None,
                   "espesor_cm": {"min": f["espesor_min"], "max": f["espesor_max"]},
                   "calidad": _calidad(f["calidad"])},
        "totales": {"remontes": f["remontes_total"], "pistas": f["pistas_total"], "km": f["km_total"]},
        "fila": f["nombre"],
    }


def pendiente(motivo: str) -> dict:
    return {"estado": "pendiente_autorizacion", "motivo": motivo, "fuente": CITA, "url": URL}


def fallido(error: str, consultado_en: str) -> dict:
    return {"estado": "error", "error": error, "consultado_en": consultado_en, "fuente": CITA, "url": URL}
