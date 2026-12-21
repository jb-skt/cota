"""El parte de nieve de Formigal-Panticosa (Aramón), leído de su web.

Formigal-Panticosa no tiene un sensor de nieve abierto que COTA pueda leer
(`cota/registro.py → saih_ebro`, pendiente), pero la estación publica su
parte en

  https://www.aramon.com/formigal-panticosa/partes/parteNieve

como HTML servido desde el propio servidor (sin JSON detrás): 200 a
cualquier User-Agent y `robots.txt` con `Allow: /` (comprobado el
2026-11-28). Visto ese día, con la estación cerrada, la página trae:

  - «Emitido a las 13:32 h del 26 de noviembre de 2026»
  - una etiqueta con el estado: «Estación cerrada · Estamos preparando la
    temporada 2026-2027» (`intro-page__tags`)
  - la franja «Live» con cinco cifras (`item-stats__value` encima de
    `item-stats__label`): Remontes Abiertos, Kilómetros esquiables, Pistas
    abiertas, Temperatura («6,0») y Espesor de nieve («0/0», mínimo/máximo).
    Con la estación cerrada, las tres primeras van vacías.

Lo que ponga la página con la estación abierta (por sector, por pista) no se
ha visto todavía: la web se rehízo en noviembre de 2026 y el archivo de
Internet no guarda ningún parte de temporada. Por eso aquí sólo se lee lo de
arriba, y `pipeline/parte_aramon.py` guarda el HTML crudo para completar el
lector con el primer parte de temporada (apertura anunciada el 5 de
diciembre de 2026).

Sólo funciones puras: del HTML al parte normalizado y del parte a
`nieve_suelo` (las mismas claves que `pipeline/observado.py → nieve_en_suelo`).
"""
from __future__ import annotations

import html as _html
import re
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

URL = "https://www.aramon.com/formigal-panticosa/partes/parteNieve"
ZONA = ZoneInfo("Europe/Madrid")
CITA = "Parte de nieve de Formigal-Panticosa (Aramón)"

# Cerler es también de Aramón y su parte sale en la misma web con la misma
# forma (visto el 2026-12-14: «Emitido a las 8:09 h del 14 de diciembre de
# 2026», franja «Live» con Espesor de nieve «25/30»). Misma fuente aprobada
# (`cota/registro.py → aramon_parte`), otra página.
PAGINAS = {
    "formigal-panticosa": (URL, CITA),
    "cerler": ("https://www.aramon.com/cerler/partes/parteNieve", "Parte de nieve de Cerler (Aramón)"),
}

# Los mismos umbrales que el sensor de Bonaigua (pipeline/observado.py): por
# debajo de 10 cm, sin nieve; 30 cm para esquiar es convención de COTA.
UMBRALES_CM = {"sin_nieve": 10, "esquiable": 30}

# Con la estación abierta, un parte de más de 30 h ya no es el de hoy.
VIGENCIA_ABIERTA_H = 30

MESES = {m: i + 1 for i, m in enumerate(
    ("enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
     "septiembre", "octubre", "noviembre", "diciembre"))}

# Etiqueta de la web → clave del parte.
CIFRAS = {
    "remontes abiertos": "remontes",
    "kilómetros esquiables": "km",
    "pistas abiertas": "pistas",
    "temperatura": "temperatura_c",
    "espesor de nieve": "espesor_cm",
}

_EMITIDO = re.compile(
    r"Emitido a las (\d{1,2}):(\d{2})\s*h del (\d{1,2}) de ([a-záéíóú]+) de (\d{4})", re.I)
# El párrafo DENTRO del bloque de etiquetas. Con la estación abierta el bloque
# va vacío (Cerler, 2026-12-14) y buscar el primer <p> de después daba «22 km».
_TAGS = re.compile(r'class="intro-page__tags"[^>]*>(?:(?!</div>).)*?<p[^>]*>(.*?)</p>', re.S)
_CIFRA = re.compile(
    r'class="item-stats__value">(.*?)</p>.*?class="item-stats__label">(.*?)</p>', re.S)


def _texto(fragmento: str) -> str:
    sin = re.sub(r"<[^>]+>", " ", fragmento)
    return re.sub(r"\s+", " ", _html.unescape(sin)).strip()


def _numero(texto: str) -> float | None:
    t = texto.replace(",", ".").strip()
    try:
        return float(t)
    except ValueError:
        return None


def _par(texto: str) -> dict | None:
    """«12/40» → {"a": 12, "b": 40}. Vacío o sin barra: None."""
    m = re.fullmatch(r"\s*(-?[\d.,]+)\s*/\s*(-?[\d.,]+)\s*", texto or "")
    if not m:
        return None
    a, b = _numero(m.group(1)), _numero(m.group(2))
    return None if a is None or b is None else {"a": a, "b": b}


def emitido(texto: str) -> str | None:
    """«Emitido a las 13:32 h del 26 de noviembre de 2026» → «2026-11-26T13:32»
    (hora local de la estación)."""
    m = _EMITIDO.search(texto)
    if not m or m.group(4).lower() not in MESES:
        return None
    hh, mi, dd, mes, aa = int(m.group(1)), int(m.group(2)), int(m.group(3)), MESES[m.group(4).lower()], int(m.group(5))
    return datetime(aa, mes, dd, hh, mi).strftime("%Y-%m-%dT%H:%M")


def lee(html: str) -> dict:
    """El parte tal como lo enseña la web, sin interpretar más de lo visto."""
    texto = _texto(html)
    tag = _TAGS.search(html)
    aviso = _texto(tag.group(1)) if tag else None
    fuerte = re.search(r"<strong>(.*?)</strong>", tag.group(1), re.S) if tag else None
    rotulo = _texto(fuerte.group(1)) if fuerte else aviso
    r = (rotulo or "").lower()
    abierta = None if not r else (False if "cerrad" in r else True if "abiert" in r else None)

    crudo = {}
    for valor, etiqueta in _CIFRA.findall(html):
        k = CIFRAS.get(_texto(etiqueta).lower())
        if k and k not in crudo:                 # la franja sale una vez
            crudo[k] = _texto(valor)
    cifras = {}
    for k, v in crudo.items():
        if k == "temperatura_c":
            cifras[k] = _numero(v)
        elif k == "espesor_cm":
            p = _par(v)
            cifras[k] = None if p is None else {"min": p["a"], "max": p["b"]}
        else:
            p = _par(v)
            cifras[k] = (None if p is None else {"abiertos": p["a"], "total": p["b"]}) if "/" in v else _numero(v)

    return {"emitido": emitido(texto), "abierta": abierta, "rotulo": rotulo,
            "aviso": aviso, "cifras": cifras, "crudo": crudo}


def normaliza(html: str, consultado_en: str, url: str = URL, cita: str = CITA) -> dict:
    """`web/datos/<estación>/parte.json`."""
    p = lee(html)
    if p["emitido"] is None:
        return fallido("La página no trae la hora de emisión del parte: ha cambiado su forma.",
                       consultado_en, url, cita)
    return {"estado": "ok", "fuente": cita, "url": url, "consultado_en": consultado_en, **p}


def pendiente(motivo: str, url: str = URL, cita: str = CITA) -> dict:
    return {"estado": "pendiente_autorizacion", "motivo": motivo, "fuente": cita, "url": url}


def fallido(error: str, consultado_en: str, url: str = URL, cita: str = CITA) -> dict:
    return {"estado": "error", "error": error, "consultado_en": consultado_en,
            "fuente": cita, "url": url}


def _fecha_legible(iso: str) -> str:
    t = datetime.strptime(iso, "%Y-%m-%dT%H:%M")
    mes = next(m for m, i in MESES.items() if i == t.month)
    return f"{t.day} de {mes} a las {t:%H:%M}"


def _cuando(parte: dict) -> str:
    """«del 26 de noviembre a las 13:32». Si la fuente no da la hora del parte
    (ATUDEM, `hora_propia: False`), la de la consulta y dicho así."""
    if parte.get("hora_propia") is not False:
        return f"del {_fecha_legible(parte['emitido'])}"
    t = datetime.strptime(parte["consultado_en"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).astimezone(ZONA)
    return f"en ATUDEM (consultado el {_fecha_legible(t.strftime('%Y-%m-%dT%H:%M'))})"


def nieve_suelo(parte: dict, ahora: datetime) -> dict | None:
    """`nieve_suelo` de prevision.json sacado del parte, o None si el parte no
    sirve (pendiente, con error o sin hora). Mismas claves que
    `pipeline/observado.py → nieve_en_suelo` y además `origen: "parte"` y
    `parte` (lo que la web necesita para decir de dónde sale).

    - Abierta y con espesor: `cm` es el máximo del parte (el mínimo va en
      `parte.espesor_cm`), y el estado sale de los umbrales.
    - Cerrada: el espesor de una estación cerrada no es una medida (marca
      «0/0» mientras preparan la temporada), así que «sin datos», diciendo
      que la estación está cerrada según su parte.
    - Abierta con un parte de más de 30 h: «sin datos», parte antiguo.
    """
    if not parte or parte.get("estado") != "ok" or not parte.get("emitido"):
        return None
    em = parte["emitido"]
    esp = (parte.get("cifras") or {}).get("espesor_cm")
    base = {"estacion": None, "origen": "parte", "fuente": parte.get("fuente", CITA), "umbrales_cm": UMBRALES_CM,
            "lecturas": 1, "hasta": em,
            "parte": {"url": parte.get("url", URL), "emitido": em, "abierta": parte.get("abierta"),
                      "rotulo": parte.get("rotulo"), "espesor_cm": esp}}
    if parte.get("hora_propia") is False:
        base["parte"] |= {"hora_propia": False, "consultado_en": parte["consultado_en"]}
    cuando = _cuando(parte)
    edad_h = (ahora.astimezone(ZONA).replace(tzinfo=None)
              - datetime.strptime(em, "%Y-%m-%dT%H:%M")).total_seconds() / 3600

    if parte.get("abierta") is False:
        return {**base, "cm": None, "estado": "sin_datos",
                "metodo": (f"Según su parte {cuando}, la estación está cerrada: "
                           "con la estación cerrada el parte no da espesor de nieve.")}
    if edad_h > VIGENCIA_ABIERTA_H:
        return {**base, "cm": None, "estado": "sin_datos",
                "metodo": f"El último parte de la estación {cuando} es demasiado antiguo para hoy."}
    if not esp or esp.get("max") is None:
        return {**base, "cm": None, "estado": "sin_datos",
                "metodo": f"El parte {cuando} no da espesor de nieve."}
    cm = round(esp["max"])
    estado = "sin_nieve" if cm < UMBRALES_CM["sin_nieve"] else "poca" if cm < UMBRALES_CM["esquiable"] else "hay"
    rango = f"{round(esp['min'])} a {cm} cm" if esp.get("min") is not None and esp["min"] != esp["max"] else f"{cm} cm"
    return {**base, "cm": cm, "estado": estado,
            "metodo": (f"Espesor de nieve del parte de la estación {cuando}: {rango} "
                       "en pistas (se toma el máximo). Lo da la estación, no un sensor; "
                       f"{UMBRALES_CM['esquiable']} cm para esquiar es convención de COTA.")}
