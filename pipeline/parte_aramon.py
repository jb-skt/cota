#!/usr/bin/env python3
"""El parte de nieve de Formigal-Panticosa: web/datos/formigal-panticosa/parte.json.
Desde el 2026-12-14 también el de Cerler (`--estacion cerler`, web/datos/cerler/parte.json).

Formigal no tiene sensor de nieve abierto; su nieve acumulada sale del parte
de la estación (`cota/parte_aramon.py`). Mientras la fuente esté pendiente
(`cota/registro.py → aramon_parte`) NO se pide nada: se escribe un parte.json
que lo dice y la nieve acumulada de Formigal sigue «sin datos», con el enlace
al parte oficial.

Con la fuente aprobada, en cada actualización:
  1. Pide la página del parte (HTML).
  2. Guarda el HTML crudo en `cache/parte_aramon/ultimo.html` (no versionado):
     es lo que hará falta para completar el lector con el primer parte de
     temporada.
  3. Lo normaliza y escribe `web/datos/formigal-panticosa/parte.json`, que
     `pipeline/export_prevision.py --estacion formigal-panticosa` lee después.
Si la página no responde, parte.json dice el error y la previsión se publica
igual.

Uso:
  .venv/bin/python -m pipeline.parte_aramon [--estacion cerler]
"""
from __future__ import annotations

import sys
from datetime import datetime, timezone
from pathlib import Path

from cota import parte_aramon as A
from cota.escritura import escribe_bytes, escribe_json
from cota.http import Cliente
from cota.registro import APROBADA, FUENTES

RAIZ = Path(__file__).resolve().parent.parent
DESTINO = RAIZ / "web" / "datos" / "formigal-panticosa" / "parte.json"
CRUDO = RAIZ / "cache" / "parte_aramon" / "ultimo.html"


def rutas(estacion: str) -> tuple[Path, Path]:
    """parte.json y HTML crudo de cada estación; Formigal, los de siempre."""
    if estacion == "formigal-panticosa":
        return DESTINO, CRUDO
    return (RAIZ / "web" / "datos" / estacion / "parte.json",
            RAIZ / "cache" / "parte_aramon" / f"ultimo_{estacion}.html")


def autorizada() -> bool:
    return FUENTES["aramon_parte"].estado == APROBADA


def ahora_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def exporta(cliente: Cliente | None = None, estacion: str = "formigal-panticosa") -> dict:
    url, cita = A.PAGINAS[estacion]
    destino, crudo = rutas(estacion)
    if not autorizada():
        parte = A.pendiente("La lectura del parte de Aramón está pendiente de aprobar "
                            "(cota/registro.py → aramon_parte).", url, cita)
        escribe_json(destino, parte)
        return parte
    cuando = ahora_iso()
    try:
        html = (cliente or Cliente(intentos=2, timeout=30)).texto(url, usar_cache=False)
    except Exception as e:                       # la previsión sale igual
        parte = A.fallido(f"{type(e).__name__}: {e}"[:300], cuando, url, cita)
        escribe_json(destino, parte)
        return parte
    escribe_bytes(crudo, html.encode("utf-8"))
    parte = A.normaliza(html, cuando, url, cita)
    escribe_json(destino, parte)
    return parte


def main() -> int:
    estacion = sys.argv[sys.argv.index("--estacion") + 1] if "--estacion" in sys.argv else "formigal-panticosa"
    p = exporta(estacion=estacion)
    if p["estado"] == "ok":
        esp = p["cifras"].get("espesor_cm")
        print(f"parte de {estacion}: emitido {p['emitido']} · {p['rotulo']} · "
              f"espesor {'—' if not esp else f'{esp['min']:g}/{esp['max']:g}'} cm")
    else:
        print(f"parte de {estacion}: {p['estado']} — {p.get('motivo') or p.get('error')}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
