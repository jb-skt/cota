#!/usr/bin/env python3
"""Empaqueta web/ en un unico HTML autocontenido para publicarlo como Artifact.

El Artifact se sirve como una sola pagina: no puede hacer fetch de data.json ni
de geometria.json, asi que los embebe como constantes y reutiliza el mismo
app.js (que ya mira window.DATOS_METEOSKI / window.GEOMETRIA_METEOSKI antes de
intentar el fetch). Tampoco lleva <!doctype>/<html>/<head>/<body>: eso lo pone
la plataforma al publicar.

Uso: python3 export_artifact.py   ->  artifact/meteoski.html
"""
import json
import re
from pathlib import Path
from escritura import escribe_texto

RAIZ = Path(__file__).parent
WEB = RAIZ / "web"
DESTINO = RAIZ / "artifact" / "meteoski.html"

TITULO = "MeteoSki Baqueira"
FUENTES = ('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?'
           'family=Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,600;1,9..144,500'
           '&family=Public+Sans:wght@400;500;600;700&display=swap">')


def cuerpo_de(html):
    """Se queda con lo que hay entre <body> y </body>, sin los <script>/<link>
    que apuntan a ficheros locales (van embebidos)."""
    cuerpo = re.search(r"<body>(.*)</body>", html, re.S).group(1)
    cuerpo = re.sub(r'\s*<script src="app\.js"></script>', "", cuerpo)
    return cuerpo.strip()


def main():
    html = (WEB / "index.html").read_text(encoding="utf-8")
    css = (WEB / "style.css").read_text(encoding="utf-8")
    js = (WEB / "app.js").read_text(encoding="utf-8")
    datos = json.loads((WEB / "data.json").read_text(encoding="utf-8"))
    geometria = json.loads((WEB / "geometria.json").read_text(encoding="utf-8"))

    # </script> dentro de una cadena JSON cerraria la etiqueta antes de tiempo.
    def embebido(obj):
        return json.dumps(obj, ensure_ascii=False).replace("</", "<\\/")

    salida = f"""<title>{TITULO}</title>
{FUENTES}
<style>
{css}
</style>

{cuerpo_de(html)}

<script>
window.DATOS_METEOSKI = {embebido(datos)};
window.GEOMETRIA_METEOSKI = {embebido(geometria)};
</script>
<script>
{js}
</script>
"""

    DESTINO.parent.mkdir(exist_ok=True)
    escribe_texto(DESTINO, salida)
    print(f"Guardado {DESTINO} ({DESTINO.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
