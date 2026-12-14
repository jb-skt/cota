#!/usr/bin/env python3
"""El parte resumido de ATUDEM (cota/parte_atudem.py): parte_atudem.json en
la carpeta de datos de cada estación que lo usa (Baqueira, Astún-Candanchú y
Sierra Nevada).

Una sola petición para todas. Va antes de export_prevision de cada estación,
que lee de aquí la nieve acumulada de las que no tienen sensor
(Astún-Candanchú y Sierra Nevada; Baqueira sigue con el de Bonaigua).

Mientras la fuente no esté APROBADA en `cota/registro.py → atudem_parte` no
se pide nada: se escribe un parte_atudem.json que lo dice. Con la fuente
aprobada, en cada actualización:
  1. Pide la tabla de ATUDEM (HTML).
  2. Guarda el HTML crudo en cache/parte_atudem/ultimo.html (no versionado),
     para rehacer el lector si la página cambia.
  3. Escribe el parte de cada estación.
Si la página no responde, cada parte_atudem.json dice el error y la
previsión se publica igual.

Uso:
  .venv/bin/python -m pipeline.parte_atudem
"""
from __future__ import annotations

import sys
from datetime import datetime, timezone
from pathlib import Path

from cota import parte_atudem as A
from cota.escritura import escribe_bytes, escribe_json
from cota.registro import APROBADA, FUENTES

RAIZ = Path(__file__).resolve().parent.parent
CRUDO = RAIZ / "cache" / "parte_atudem" / "ultimo.html"


def destino(estacion: str) -> Path:
    """Baqueira, la piloto, tiene sus datos en web/datos/; las demás, en su carpeta."""
    base = RAIZ / "web" / "datos"
    return (base if estacion == "baqueira-beret" else base / estacion) / "parte_atudem.json"


def autorizada() -> bool:
    return FUENTES["atudem_parte"].estado == APROBADA


def ahora_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def exporta(cliente=None) -> dict[str, dict]:
    if not autorizada():
        p = A.pendiente("La lectura del parte de ATUDEM está pendiente (cota/registro.py → atudem_parte).")
        partes = {e: p for e in A.ESTACIONES}
    else:
        from cota.http import Cliente
        cuando = ahora_iso()
        try:
            html = (cliente or Cliente(intentos=2, timeout=30)).texto(A.URL, usar_cache=False)
        except Exception as e:                   # la previsión sale igual
            p = A.fallido(f"{type(e).__name__}: {e}"[:300], cuando)
            partes = {est: p for est in A.ESTACIONES}
        else:
            escribe_bytes(CRUDO, html.encode("utf-8"))
            partes = {}
            for est in A.ESTACIONES:
                try:
                    partes[est] = A.normaliza(html, cuando, est)
                except Exception as e:           # la página ha cambiado: se dice, no se inventa
                    partes[est] = A.fallido(f"No se ha podido leer: {type(e).__name__}: {e}"[:300], cuando)
    for est, p in partes.items():
        escribe_json(destino(est), p)
    return partes


def main() -> int:
    for est, p in exporta().items():
        if p["estado"] == "ok":
            c, t = p["cifras"], p["totales"]
            esp = c["espesor_cm"]
            print(f"ATUDEM {est}: {p['emitido']} {p['rotulo']}, remontes {c['remontes']:g}/{t['remontes']:g}, "
                  f"espesor {esp['min']:g}-{esp['max']:g} cm")
        else:
            print(f"ATUDEM {est}: {p['estado']} ({p.get('motivo') or p.get('error')})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
