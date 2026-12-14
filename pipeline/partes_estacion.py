#!/usr/bin/env python3
"""Los partes de las estaciones que aún no han dado permiso (cota/partes_estacion.py).

Cada lector tiene candado: antes de pedir nada mira su fuente en
`cota/registro.py`. Mientras esté PENDIENTE no hace ninguna petición y
escribe un parte.json que lo dice («pendiente_autorizacion»); el plan del
día, entonces, se guía por las fechas de temporada (web/mundo/ruta.js).
El día que la estación conteste que sí, basta con pasar su fuente a
APROBADA en el registro (con la evidencia) y poner `parteSimple: true` en
su entrada de web/mundo/datos.js: el lector ya está escrito y probado
(tests/test_partes_estacion.py).

Con la fuente aprobada, en cada actualización: pide la página, guarda el
crudo en cache/partes_estacion/ (no versionado) para rehacer el lector si
la web cambia, y escribe el parte normalizado. Si la página no responde,
parte.json dice el error y la previsión se publica igual.

Uso:
  .venv/bin/python -m pipeline.partes_estacion [--estacion grandvalira]
"""
from __future__ import annotations

import sys
from datetime import datetime, timezone
from pathlib import Path

from cota import partes_estacion as P
from cota.escritura import escribe_bytes, escribe_json
from cota.registro import APROBADA, FUENTES

RAIZ = Path(__file__).resolve().parent.parent

# estación → (fuente del registro, URL que se pide, función, cita, parte.json)
LECTORES = {
    "grandvalira": ("grandvalira_parte", P.GRANDVALIRA_URL, P.normaliza_grandvalira, P.GRANDVALIRA_CITA,
                    RAIZ / "web" / "datos" / "grandvalira" / "parte.json"),
    # Sólo Candanchú: Astún no tiene página que se pueda leer (cota/partes_estacion.py).
    "candanchu": ("astuncandanchu_parte", P.CANDANCHU_URL, P.normaliza_candanchu, P.CANDANCHU_CITA,
                  RAIZ / "web" / "datos" / "astun-candanchu" / "parte.json"),
}


def autorizada(fuente: str) -> bool:
    return FUENTES[fuente].estado == APROBADA


def ahora_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def exporta(estacion: str, cliente=None) -> dict:
    fuente, url, normaliza, cita, destino = LECTORES[estacion]
    if not autorizada(fuente):
        # El candado: ninguna petición sin permiso.
        parte = P.pendiente(f"La estación no ha autorizado todavía la lectura de su parte "
                            f"(cota/registro.py → {fuente}; carta en docs/AUTORIZACIONES.md).", url, cita)
        escribe_json(destino, parte)
        return parte
    from cota.http import Cliente
    cuando = ahora_iso()
    try:
        texto = (cliente or Cliente(intentos=2, timeout=30)).texto(url, usar_cache=False)
    except Exception as e:                       # la previsión sale igual
        parte = P.fallido(f"{type(e).__name__}: {e}"[:300], cuando, url, cita)
        escribe_json(destino, parte)
        return parte
    escribe_bytes(RAIZ / "cache" / "partes_estacion" / f"{estacion}{Path(url).suffix or '.html'}", texto.encode("utf-8"))
    try:
        parte = normaliza(texto, cuando)
    except Exception as e:                       # la web ha cambiado: se dice, no se inventa
        parte = P.fallido(f"No se ha podido leer: {type(e).__name__}: {e}"[:300], cuando, url, cita)
    escribe_json(destino, parte)
    return parte


def main() -> int:
    elegidas = [sys.argv[sys.argv.index("--estacion") + 1]] if "--estacion" in sys.argv else list(LECTORES)
    for est in elegidas:
        p = exporta(est)
        if p["estado"] == "ok":
            c = p["cifras"]
            print(f"parte de {est}: emitido {p['emitido']} · remontes {c.get('remontes')} · espesor {c.get('espesor_cm')}")
        else:
            print(f"parte de {est}: {p['estado']} — {p.get('motivo') or p.get('error')}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
