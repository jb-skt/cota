"""MeteoAran: la previsión escrita desde Vielha, leída de su web.

MeteoAran (https://meteoaran.com, Maladeta Studio) publica cada día una
previsión redactada por un predictor de la Val d'Aran para hoy y mañana:
titular, un párrafo por día con el cielo, la precipitación, la **cota de
nieve** y el viento, y la mínima/máxima en Es Bòrdes y Casau. Autorizada
el 2026-11-14 (D-24, docs/METEOARAN.md).

No tiene API: la página sirve la previsión en el HTML, sin JavaScript. Este
módulo la convierte en datos. El texto se conserva tal cual (es lo que se
enseña, citado); de él se sacan sólo dos cosas que se pueden medir:

- la cota de nieve, cada vez que el texto la da en metros («una cota de
  nieve situada en los 2.200 metros», «entre 1.800 y 2.000 metros»), o «la
  cota» a secas si ese día no la nombra de otra manera;
- las temperaturas de cada pueblo («Es Bòrdes: 6 °C / 13 °C»).

Si el texto no las da, no se inventan: van vacías.

Las mismas reglas valen para la última previsión (/es/forecast) y para las
páginas del histórico (/es/forecast/archive?page=N, diez por página).

Lógica pura: sin red ni ficheros, para poder probarla entera.
"""
from __future__ import annotations

import html as _html
import re
from datetime import date

BASE = "https://meteoaran.com"
PREVISION = f"{BASE}/es/forecast"
HISTORICO = f"{BASE}/es/forecast/archive?page={{pagina}}"
ENLACE = "https://www.meteoaran.com/es/forecast"

MESES = {m: i for i, m in enumerate(
    ("enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
     "septiembre", "octubre", "noviembre", "diciembre"), start=1)}
DIA_SEMANA = r"(?:lunes|martes|miércoles|miercoles|jueves|viernes|sábado|sabado|domingo)"

_BLOQUE = re.compile(r'<div class="text-left">(\d{2})/(\d{2})/(\d{4})</div>')
# El titular va en <h2> en el histórico y, desde diciembre de 2026, en <h1> en
# la última previsión.
_TITULAR = re.compile(r"<h([12])\b[^>]*>(.*?)</h\1>", re.S)
# Cada día empieza por su encabezado en negrita («Domingo 18 de octubre»). Se
# corta por ahí y no por párrafos: las previsiones antiguas envuelven el día
# en <div> y las nuevas en <p>. El salto de línea va detrás de la negrita o,
# desde diciembre de 2026, dentro («<strong>Martes 8 de diciembre<br /></strong>»).
# Se escribe a mano y varía: «Lunes 7 diciembre», «Sábado 12 de diciembre:» y,
# en noviembre, «Lunes 16» o sin negrita. Por eso vale también, con negrita o
# sin ella, la línea que sólo dice un día; «el <strong>domingo 20</strong> y
# durante…», dentro de una frase, no.
# La negrita puede partirse en medio («Lunes 16 </strong><strong>noviembre»).
_HUECO = r"(?:\s|&nbsp;|</?(?:strong|span)\b[^>]*>)*"
_SEP = _HUECO[:-1] + "+"
_FECHA_DIA = rf"{DIA_SEMANA}{_SEP}(\d{{1,2}})(?:{_SEP}(?:de{_SEP})?({'|'.join(MESES)}))"
_ENCABEZADO = re.compile(
    rf"<strong>\s*{_FECHA_DIA}\s*:?(?:\s|&nbsp;|<br\s*/?>)*</strong>"
    rf"|(?:<p\b[^>]*>|<div\b[^>]*>|<br\s*/?>){_HUECO}{_FECHA_DIA}?\s*:?{_HUECO}(?:<br\s*/?>|</p>|</div>)", re.I)
# Sobre el texto ya sin etiquetas, una línea por pueblo: la negrita cambia de
# sitio de un día a otro (el nombre, la línea entera, partida en varios <span>).
_TEMPERATURA = re.compile(
    r"^[^\w]*([^\d:]+?)\s*:?\s*(-?\d+)\s*°\s*C?\s*/\s*(-?\d+)\s*°\s*C?\W*$")
_COTA = re.compile(r"cota de nieve(.{0,90}?)\bm(?:etros)?\b", re.I | re.S)
# «Nevadas con la cota bajando de 1.300 a 1.100 m»: desde el 2026-12-20 hay
# días que no escriben «cota de nieve» ni una vez. Sin salir de la frase, y sin
# «en cota 2.500 m» ni «cota alta», que son altitudes de la montaña.
_COTA_SOLA = re.compile(
    r"(?<!en )\bcota\b(?! (?:alta\b|media\b|baja\b|\d))((?:(?!\.\s|;).){0,90}?)\bm(?:etros)?\b", re.I | re.S)
_METROS = re.compile(r"\b(\d{1,2}\.\d{3}|\d{3,4})\b")


def _fila(m: re.Match) -> str:
    celdas = re.findall(r"<t[dh]\b[^>]*>(.*?)</t[dh]>", m.group(0), re.S | re.I)
    return "\n" + ", ".join(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", c)).strip() for c in celdas) + "\n"


def _texto(fragmento: str) -> str:
    """HTML a texto plano: saltos donde había <br>, espacios normalizados."""
    # Las tablas (los espesores por estación), una línea por fila.
    t = re.sub(r"<tr\b.*?</tr>", _fila, fragmento, flags=re.S | re.I)
    t = re.sub(r"<br\s*/?>|</p>", "\n", t)
    t = re.sub(r"<[^>]+>", "", t)
    t = _html.unescape(t).replace("\xa0", " ").replace("\ufeff", "")
    lineas = [re.sub(r"[ \t]+", " ", x).strip() for x in t.split("\n")]
    return "\n".join(x for x in lineas if x)


def cotas_de_nieve(texto: str, patron: re.Pattern = _COTA) -> list[dict]:
    """Cada mención de la cota de nieve con cifra, en metros. Una sola cifra
    da min = max; un rango («entre 1.800 y 2.000», «de 1.800 a 1.500») da los
    dos extremos. Sólo cifras de 300 a 3.500 m: lo demás no es una cota."""
    fuera = []
    for m in patron.finditer(texto):
        cifras = [int(x.replace(".", "")) for x in _METROS.findall(m.group(1))]
        cifras = [c for c in cifras if 300 <= c <= 3500]
        if cifras:
            fuera.append({"min": min(cifras), "max": max(cifras),
                          "frase": re.sub(r"\s+", " ", m.group(0)).strip()})
    return fuera


def _fecha(encabezado: re.Match, emitida: date) -> str | None:
    dia = int(encabezado.group(1) or encabezado.group(3))
    nombre = encabezado.group(2) or encabezado.group(4)
    # Sin mes («Lunes 16»), el de la emisión, o el siguiente si ese día ya pasó.
    mes = MESES[nombre.lower()] if nombre else emitida.month if dia >= emitida.day else emitida.month % 12 + 1
    anio = emitida.year + (1 if (emitida.month == 12 and mes == 1) else 0)
    try:
        return date(anio, mes, dia).isoformat()
    except ValueError:
        return None


_FIN_DIA = re.compile(r"<a\b|<ins\b|<button\b|</main>", re.I)
_SCRIPT = re.compile(r"<script\b.*?</script>", re.S | re.I)


def _dia(enc: re.Match, trozo: str, emitida: date) -> dict:
    """Un día: `trozo` va desde el final de su encabezado hasta el siguiente.
    El último acaba en el primer enlace o anuncio que viene detrás («Histórico»,
    «Mapa», «Webcams»): la previsión no lleva enlaces dentro."""
    fin = _FIN_DIA.search(trozo)
    trozo = trozo if fin is None else trozo[:fin.start()]
    # Las líneas de temperatura van aparte, con su número; el resto es el cuerpo.
    temperaturas, lineas, propias = [], [], []
    for x in _texto(trozo).split("\n"):
        t = _TEMPERATURA.match(x)
        if t and (":" in x or "🌡" in x):
            temperaturas.append({"lugar": t.group(1), "min": int(t.group(2)), "max": int(t.group(3))})
        else:
            lineas.append(x)
            if not temperaturas:      # detrás de ellas hablan de otros días («a partir del domingo…»)
                propias.append(x)
    cuerpo = "\n".join(lineas).strip()
    return {"fecha": _fecha(enc, emitida),
            "encabezado": _texto(enc.group(0)).rstrip(" :"),
            "texto": cuerpo,
            "cota_nieve": cotas_de_nieve(cuerpo) or cotas_de_nieve("\n".join(propias), _COTA_SOLA),
            "temperaturas": temperaturas}


def analiza(pagina: str) -> list[dict]:
    """Todas las previsiones de una página, de la más reciente a la más
    antigua: [{emitida, titular, dias: [...]}].

    No se corta por <main>: desde el 2026-12-20 su web lo manda con un
    esqueleto de carga y la previsión llega después de </main>, en un
    <div hidden> que el navegador recoloca. Cada previsión se reconoce por su
    fecha, esté donde esté; los <script> se quitan porque repiten el texto."""
    pagina = _SCRIPT.sub("", pagina)
    marcas = list(_BLOQUE.finditer(pagina))
    fuera = []
    for k, m in enumerate(marcas):
        trozo = pagina[m.end(): marcas[k + 1].start() if k + 1 < len(marcas) else len(pagina)]
        emitida = date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
        encs = list(_ENCABEZADO.finditer(trozo))
        tit = _TITULAR.search(trozo[:encs[0].start()]) if encs else None
        dias = [_dia(e, trozo[e.end(): encs[j + 1].start() if j + 1 < len(encs) else len(trozo)], emitida)
                for j, e in enumerate(encs)]
        if not dias:
            continue
        fuera.append({"emitida": emitida.isoformat(),
                      "titular": _texto(tit.group(2)) if tit else None,
                      "dias": dias})
    return fuera


def cota_nieve_cota(congelacion_m: float | None) -> float | None:
    """La cota de nieve de COTA: isocero − 200 m. Convención, sin validar
    (COTA_MOUNTAIN_MODEL §5.6); la misma que `cotaNieve` de web/mundo/meteo.js."""
    return None if congelacion_m is None else congelacion_m - 200
