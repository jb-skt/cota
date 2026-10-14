#!/usr/bin/env python3
"""Prepara web/index.html (prototipo COTAN) para publicarlo como Artifact.

La pagina ya es autocontenida (CSS y JS en linea, datos sinteticos dentro),
asi que lo unico que hace falta es quitar <!doctype>/<html>/<head>/<body>:
eso lo pone la plataforma al publicar. El <title> y el <meta viewport> del
head tambien los pone ella, asi que el titulo se vuelve a emitir arriba.

Uso: python3 export_artifact_cotan.py  ->  artifact/cotan.html
"""
import re
from pathlib import Path
from escritura import escribe_texto

RAIZ = Path(__file__).parent
ORIGEN = RAIZ / "web" / "index.html"
DESTINO = RAIZ / "artifact" / "cotan.html"
TITULO = "COTAN Alpine Technical"


def main():
    html = ORIGEN.read_text(encoding="utf-8")
    estilo = re.search(r"<style>.*?</style>", html, re.S).group(0)
    cuerpo = re.search(r"<body>(.*)</body>", html, re.S).group(1).strip()

    DESTINO.parent.mkdir(exist_ok=True)
    escribe_texto(DESTINO, f"<title>{TITULO}</title>\n{estilo}\n{cuerpo}\n")
    print(f"Guardado {DESTINO} ({DESTINO.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
