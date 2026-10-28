#!/usr/bin/env python3
"""El parte de Baqueira para la web: web/datos/parte.json.

Mientras la fuente esté pendiente de autorización (`cota/registro.py →
baqueira_parte`), NO se pide nada a la estación: se escribe un parte.json
que lo dice y la web enseña «sin datos». Es lo que pasa hoy.

Con la fuente aprobada, en cada actualización:
  1. Pide el resumen, las cuatro zonas y los cuatro sensores.
  2. Guarda la respuesta cruda en `cache/parte/ultimo.json` (no versionado)
     para que `--archiva` la copie al archivo de verificación.
  3. Normaliza y cruza cada pista y remonte con su trazado de OSM
     (`cota/parte.py`) y escribe `web/datos/parte.json`.
Si la estación no responde, parte.json dice el error y la previsión se
publica igual: el parte nunca tumba una actualización.

`--archiva` (paso «Archivo de verificación» del workflow, con la rama
`verificacion` montada): copia la última respuesta cruda a
`verificacion/baqueira/AAAA/MM/AAAA-MM-DDTHHMMZ.json.gz`. Es lo que permitirá
verificar el modelo contra los sensores de la estación cuando se sepa dónde
están (docs/PARTE.md).

Uso:
  .venv/bin/python -m pipeline.parte
  .venv/bin/python -m pipeline.parte --archiva
"""
from __future__ import annotations

import argparse
import gzip
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from cota import parte as P
from cota.escritura import escribe_bytes, escribe_json
from cota.http import Cliente
from cota.registro import APROBADA, FUENTES

RAIZ = Path(__file__).resolve().parent.parent
DESTINO = RAIZ / "web" / "datos" / "parte.json"
CRUDO = RAIZ / "cache" / "parte" / "ultimo.json"
ARCHIVO = RAIZ / "verificacion" / "baqueira"
MANUAL = RAIZ / "datos_internos" / "cruce_parte.json"
SOL = RAIZ / "web" / "datos" / "pistas_sol.json"
PANORAMA = RAIZ / "web" / "datos" / "panorama.json"


def autorizada() -> bool:
    return FUENTES["baqueira_parte"].estado == APROBADA


def inventario() -> dict:
    """Pistas y remontes de COTA (OSM), con nombre y sector: los del plan
    (pistas_sol.json) y los del panorama, que tiene alguno más."""
    sol = json.loads(SOL.read_text())
    pano = json.loads(PANORAMA.read_text())
    salida = {}
    for clave in ("pistas", "remontes"):
        vistos = sorted({(x["nombre"], x["sector"]) for x in sol[clave] + pano[clave] if x.get("nombre")})
        salida[clave] = [{"nombre": n, "sector": s} for n, s in vistos]
    return salida


def descarga(cliente: Cliente) -> dict:
    lee = lambda ruta: json.loads(cliente.texto(f"{P.BASE}/{ruta}", usar_cache=False))
    return {"summary": lee("spotlio/summary"),
            "zonas": {z: lee(f"spotlio/{z}") for z in P.ZONAS},
            "sensores": {u: lee(f"meteo/sensor/{u}") for u in P.SENSORES}}


def ahora_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def exporta(cliente: Cliente | None = None) -> dict:
    if not autorizada():
        parte = P.pendiente("Baqueira no ha autorizado todavía la lectura de su parte (D-05).")
        escribe_json(DESTINO, parte)
        return parte
    cuando = ahora_iso()
    try:
        crudo = descarga(cliente or Cliente(intentos=2, timeout=30))
    except Exception as e:                       # la previsión sale igual
        parte = P.fallido(f"{type(e).__name__}: {e}"[:300], cuando)
        escribe_json(DESTINO, parte)
        return parte
    escribe_json(CRUDO, {"consultado_en": cuando, "respuesta": crudo}, marca=False)
    parte = P.normaliza(crudo, inventario(), json.loads(MANUAL.read_text()), cuando)
    escribe_json(DESTINO, parte)
    return parte


def archiva() -> Path | None:
    """Copia la última respuesta cruda al archivo de verificación."""
    if not autorizada() or not CRUDO.exists() or not ARCHIVO.parent.exists():
        return None
    reg = json.loads(CRUDO.read_text())
    t = datetime.strptime(reg["consultado_en"], "%Y-%m-%dT%H:%M:%SZ")
    destino = ARCHIVO / f"{t:%Y}" / f"{t:%m}" / f"{t:%Y-%m-%dT%H%M}Z.json.gz"
    destino.parent.mkdir(parents=True, exist_ok=True)
    datos = json.dumps(reg, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()
    escribe_bytes(destino, gzip.compress(datos, mtime=0))
    return destino


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--archiva", action="store_true", help="copiar la última respuesta al archivo")
    a = ap.parse_args(argv)
    if a.archiva:
        d = archiva()
        print(f"parte archivado en {d.relative_to(RAIZ)}" if d else "parte: nada que archivar")
        return 0
    parte = exporta()
    if parte["estado"] == "ok":
        c = parte["cruce"]
        print(f"parte: {len(parte['elementos'])} elementos · pistas {c['pistas'].get('metodos')} · "
              f"remontes {c['remontes'].get('metodos')}")
    else:
        print(f"parte: {parte['estado']} — {parte.get('motivo') or parte.get('error')}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
