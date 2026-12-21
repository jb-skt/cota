#!/usr/bin/env python3
"""El boletín de aludes del Pirineo aragonés (cota/boletin_aludes.py):
web/datos/aludes_aragon.json, para Travesía y Planifica del Valle de Tena, el
Valle de Benasque y el Valle del Aragón.

Una petición por actualización. Mientras la fuente no esté APROBADA en
`cota/registro.py → aludes_aragon` no se pide nada: se escribe un fichero que
lo dice y la web enlaza el boletín oficial.

Si el servidor falla o el boletín no se entiende, el fichero dice el error,
sin grados: nunca se conserva el boletín anterior como si fuera el de hoy. La
previsión se publica igual.

Uso:
  .venv/bin/python -m pipeline.boletin_aludes
"""
from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from cota import boletin_aludes as B
from cota.escritura import escribe_json
from cota.registro import APROBADA, FUENTES

RAIZ = Path(__file__).resolve().parent.parent
DESTINO = RAIZ / "web" / "datos" / "aludes_aragon.json"
ZONAS = RAIZ / "datos_internos" / "aludes_zonas_aragon.geojson"


def nombres() -> dict[str, str]:
    """Las zonas que COTA sabe situar (polígonos de EAWS)."""
    return {f["properties"]["id"]: f["properties"]["nombre"]
            for f in json.loads(ZONAS.read_text(encoding="utf-8"))["features"]}


def lee(cliente=None) -> dict:
    if FUENTES["aludes_aragon"].estado != APROBADA:
        return B.pendiente("La lectura del boletín está pendiente de permiso "
                           "(cota/registro.py → aludes_aragon).")
    from cota.http import Cliente
    cuando = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    try:
        texto = (cliente or Cliente(intentos=3, timeout=30)).texto(B.URL, usar_cache=False)
        return B.normaliza(json.loads(texto), cuando, nombres())
    except Exception as e:                       # la previsión sale igual
        return B.fallido(f"{type(e).__name__}: {e}"[:300], cuando)


def main() -> int:
    d = lee()
    escribe_json(DESTINO, d)
    if d["estado"] == "ok":
        con = [z["grado_max"] for z in d["zonas"].values() if z.get("grado_max")]
        malas = [i for i, z in d["zonas"].items() if "ilegible" in z]
        print(f"Boletín de aludes: emitido {d['emitido']}, {len(con)} zonas con grado "
              f"(de {min(con)} a {max(con)})" + (f"; ilegibles: {', '.join(malas)}" if malas else "")
              if con else f"Boletín de aludes: emitido {d['emitido']}, sin grados")
        if malas:
            print(f"::warning::El boletín de aludes trae zonas que no se han podido leer: {', '.join(malas)}")
    else:
        print(f"Boletín de aludes: {d['estado']} ({d.get('motivo') or d.get('error')})")
        if d["estado"] == "error":
            print("::warning::El boletín de aludes no se ha podido leer; la web enlaza el oficial.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
