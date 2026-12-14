"""Los partes de nieve de las estaciones que aún no han dado permiso, leídos
de su web: escritos y probados, pero con candado.

Javier, 2026-12-14: «toda la información que te falte, escribe algún código
que te permita leer automáticamente el parte de la estación para que haya
siempre información». Se escriben los lectores, pero ninguno pide nada
mientras su fuente siga PENDIENTE en `cota/registro.py`: los avisos legales
de estas estaciones prohíben reproducir sus contenidos sin autorización
(`pipeline/partes_estacion.py` lo comprueba antes de cada petición; las
cartas para pedirla están en docs/AUTORIZACIONES.md).

Cada lector es una función pura: del texto de la página al parte
normalizado, con las mismas claves que el de Aramón (`cota/parte_aramon.py`),
que es lo que lee el plan del día (`web/mundo/ruta.js → estadoPorParte`):

    estado, fuente, url, consultado_en, emitido (hora de Madrid, ISO sin zona),
    abierta (True/False/None), rotulo, aviso,
    cifras: remontes, pistas, km, temperatura_c, espesor_cm {min, max},
    totales: remontes, pistas, km           (lo que tiene la estación)
    sectores: [{nombre, sector (el de COTA), abierto, remontes, ...}]

Lo que se ha visto de cada web, el 2026-12-14:

  Grandvalira   https://www.grandvalira.com/ca/estacio/estat-de-pistes
                HTML servido desde su servidor (Drupal), `robots.txt` sin
                prohibición para esa ruta. «Darrera actualització: dl.,
                14/12/2026 - 15:56»; barras de progreso de pistas e
                instal·lacions (global y por sector) y la franja «Live» con
                gruixos de neu mín./màx. Fixture: tests/fixtures/grandvalira_estat_20261214.html
  Candanchú     https://candanchu.com/data/estado.json
                JSON que la propia web anuncia en /llms.txt («el parte del día
                en JSON … Es la misma fuente que pinta el parte») y que su
                `robots.txt` no cierra. Su aviso legal sí: «Queda prohibida su
                reproducción sin autorización escrita previa». Ese día traía
                aún el parte del 13.04.2026 (fuera de temporada).
                Fixture: tests/fixtures/candanchu_estado_20261214.json
  Astún         Sin lector. Su parte lo pinta en el navegador un widget que
                pide xmlpartes.astun.com con una clave de acceso escrita en su
                JavaScript: no es una página pública ni se usa sin permiso.
                Hay que pedir a Astún por dónde leerlo.
  Sierra Nevada Sin lector. La página del parte llega sin valores; los pide el
                navegador a umb.sierranevada.es, cuyo `robots.txt` lo prohíbe
                todo salvo /media/. Hay que pedir a Cetursa por dónde leerlo.
  Baqueira      Tiene el suyo, más completo: cota/parte.py.
"""
from __future__ import annotations

import html as _html
import json
import re

# ------------------------------------------------------------- comunes

def pendiente(motivo: str, url: str, cita: str) -> dict:
    return {"estado": "pendiente_autorizacion", "motivo": motivo, "fuente": cita, "url": url}


def fallido(error: str, consultado_en: str, url: str, cita: str) -> dict:
    return {"estado": "error", "error": error, "consultado_en": consultado_en,
            "fuente": cita, "url": url}


def _numero(texto) -> float | None:
    if texto is None:
        return None
    m = re.search(r"-?\d+(?:[.,]\d+)?", str(texto))
    return float(m.group().replace(",", ".")) if m else None


def _abierta(remontes: float | None) -> bool | None:
    """Abierta si funciona algún remonte; cerrada si funcionan cero. Sin la
    cifra, no se sabe."""
    if remontes is None:
        return None
    return remontes > 0


# --------------------------------------------------------- Grandvalira

GRANDVALIRA_URL = "https://www.grandvalira.com/ca/estacio/estat-de-pistes"
GRANDVALIRA_CITA = "Estat de pistes de Grandvalira"

# Los sectores de su web (el sufijo de los id de las barras) en los de COTA
# (web/mundo/datos.js). Peretol va con Soldeu, como en COTA.
SECTORES_GRANDVALIRA = {
    "encamp": "encamp", "canillo": "canillo", "el-tarter": "tarter", "soldeu": "soldeu",
    "peretol": "soldeu", "grau-roig": "grau-roig", "el-pas-de-la-casa": "pas",
}
_ESTADO_SECTOR = {"obert": True, "parcialment obert": True, "tancat": False}


def _barra(html: str, ident: str) -> tuple[float, float] | None:
    m = re.search(rf'<progress id="{re.escape(ident)}"[^>]*max="(\d+)" value="(\d+)"', html)
    return (float(m.group(2)), float(m.group(1))) if m else None


def _insignia(html: str, etiqueta: str) -> str | None:
    """El texto de una insignia por su etiqueta («Quilòmetres esquiables» → «31/214»)."""
    m = re.search(rf'badge__label">{re.escape(etiqueta)}</span>.*?badge__internal-text">([^<]*)<',
                  html, flags=re.S)
    return m.group(1).strip() if m else None


def lee_grandvalira(html: str) -> dict:
    """Del HTML de «Estat de pistes» a las cifras del parte."""
    html = re.sub(r"<svg.*?</svg>", "", html, flags=re.S)     # los iconos van entre etiqueta y valor
    emitido = None
    m = re.search(r"Darrera actualització:[^,<]*,\s*(\d{2})/(\d{2})/(\d{4})\s*-\s*(\d{1,2}):(\d{2})", html)
    if m:
        d, mes, a, h, mi = m.groups()
        emitido = f"{a}-{mes}-{d}T{int(h):02d}:{mi}"
    pistas = _barra(html, "slopes-progress")
    remontes = _barra(html, "facilities-progress")
    km = _insignia(html, "Quilòmetres esquiables")
    km_ab, km_tot = (None, None)
    if km and "/" in km:
        km_ab, km_tot = (_numero(x) for x in km.split("/", 1))
    # Gruixos: la franja «Live» (Mín./Màx. en cm) o la insignia «5-50».
    gruix = _insignia(html, "Gruixos de neu (cm)")
    esp = None
    if gruix and "-" in gruix.strip("-"):
        a, b = re.split(r"\s*-\s*", gruix.strip(), maxsplit=1)
        esp = {"min": _numero(a), "max": _numero(b)}
    temps = re.search(r'live-widget__link--temperatures.*?"value">([^<]*)<.*?"value">([^<]*)<', html, flags=re.S)
    sectores = []
    for m in re.finditer(r'badge__label">([^<]+)</span>\s*<span class="badge__icon[^"]*"[^>]*aria-label="([^"]+)">\s*'
                         r'<span class="badge__internal-text">([^<]+)</span>', html):
        nombre, aria, estado = m.groups()
        if nombre != aria:          # las insignias de sector repiten su nombre en aria-label
            continue
        clave = re.sub(r"[^a-z]+", "-", nombre.lower().replace("à", "a").replace("è", "e")).strip("-")
        if clave not in SECTORES_GRANDVALIRA:
            continue
        r = _barra(html, f"facilities-progress_{clave}")
        p = _barra(html, f"slopes-progress_{clave}")
        sectores.append({
            "nombre": nombre, "sector": SECTORES_GRANDVALIRA[clave],
            "abierto": _ESTADO_SECTOR.get(estado.strip().lower()), "rotulo": estado.strip(),
            "remontes": r[0] if r else None, "remontes_total": r[1] if r else None,
            "pistas": p[0] if p else None, "pistas_total": p[1] if p else None,
        })
    rem = remontes[0] if remontes else None
    return {
        "emitido": emitido, "abierta": _abierta(rem), "rotulo": None, "aviso": None,
        "cifras": {"remontes": rem, "pistas": pistas[0] if pistas else None, "km": km_ab,
                   "temperatura_c": None, "espesor_cm": esp,
                   "temperatura_min_c": _numero(temps.group(1)) if temps else None,
                   "temperatura_max_c": _numero(temps.group(2)) if temps else None},
        "totales": {"remontes": remontes[1] if remontes else None,
                    "pistas": pistas[1] if pistas else None, "km": km_tot},
        "sectores": sectores,
    }


def normaliza_grandvalira(html: str, consultado_en: str) -> dict:
    return {"estado": "ok", "fuente": GRANDVALIRA_CITA, "url": GRANDVALIRA_URL,
            "consultado_en": consultado_en, **lee_grandvalira(html)}


# ----------------------------------------------------------- Candanchú

CANDANCHU_URL = "https://candanchu.com/data/estado.json"
CANDANCHU_PAGINA = "https://candanchu.com/es/parte-de-nieve"
CANDANCHU_CITA = "Parte de nieve de Candanchú"

# Sus sectores en los de COTA (web/mundo/datos.js → astun-candanchu).
SECTORES_CANDANCHU = {
    "Tobazo Bajo y Pista Grande": "tuca", "Rinconada": "tuca", "Tuca Blanca": "tuca", "Tobazo": "tobazo",
}


def _fecha_es(texto: str) -> str | None:
    """«13.04.2026» → «2026-04-13»."""
    m = re.fullmatch(r"\s*(\d{1,2})[./](\d{1,2})[./](\d{4})\s*", texto or "")
    return f"{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}" if m else None


def lee_candanchu(texto: str) -> dict:
    d = json.loads(texto)
    r = d.get("resumen") or {}
    dia = _fecha_es(d.get("fecha_parte", ""))
    hora = re.search(r"(\d{1,2}):(\d{2})", d.get("emitido") or "")
    # Sin hora, la del parte de cada mañana que anuncia la web (8:00).
    emitido = f"{dia}T{int(hora.group(1)):02d}:{hora.group(2)}" if dia and hora else (f"{dia}T08:00" if dia else None)
    rem = _numero(r.get("remontes_abiertos"))
    estado = (d.get("estacion") or "").strip().lower()
    abierta = False if estado.startswith("cerrad") else (True if estado.startswith("abiert") else _abierta(rem))
    aludes = d.get("aludes") or {}
    return {
        "emitido": emitido, "abierta": abierta,
        "rotulo": "Estación cerrada" if abierta is False else None,
        "aviso": _html.unescape(d.get("cierre_mensaje") or "").strip() or None,
        "apertura_prevista": _fecha_es(d.get("apertura_prevista", "")),
        "cifras": {"remontes": rem, "pistas": _numero(r.get("pistas_abiertas")),
                   "km": _numero(r.get("km_esquiables")),
                   "temperatura_c": _numero(r.get("temperatura_base")),
                   "temperatura_cima_c": _numero(r.get("temperatura_cima")),
                   "espesor_cm": {"min": _numero(r.get("espesor_min_cm")), "max": _numero(r.get("espesor_max_cm"))},
                   "nieve_24h_cm": _numero(r.get("nieve_ult24_cm"))},
        "totales": {"remontes": _numero(r.get("remontes_totales")), "pistas": _numero(r.get("pistas_totales")),
                    "km": _numero(r.get("km_totales"))},
        "aludes": {"grado": aludes.get("nivel"), "texto": aludes.get("texto"), "detalle": aludes.get("detalle")} if aludes else None,
        "sectores": [{"nombre": n, "sector": SECTORES_CANDANCHU.get(n), "cota_m": z, "espesor_cm": _numero(cm),
                      "calidad": cal, "abierto": bool(ab)}
                     for n, z, cm, cal, ab in (d.get("nieve_cotas") or [])],
    }


def normaliza_candanchu(texto: str, consultado_en: str) -> dict:
    return {"estado": "ok", "fuente": CANDANCHU_CITA, "url": CANDANCHU_PAGINA,
            "consultado_en": consultado_en, **lee_candanchu(texto)}
