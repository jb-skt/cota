#!/usr/bin/env python3
"""MeteoAran para la web y para el archivo: web/datos/meteoaran.json.

MeteoAran (D-24, docs/METEOARAN.md) es la previsión escrita desde Vielha.
Mientras la fuente no esté aprobada en `cota/registro.py → meteoaran`, NO se
le pide nada: se escribe un meteoaran.json que lo dice.

Con la fuente aprobada, en cada actualización (después de export_prevision):
  1. Lee su última previsión (https://meteoaran.com/es/forecast) y la
     convierte en datos con `cota/meteoaran.py`.
  2. Le pone al lado, día a día, la cota de nieve de COTA (isocero − 200 m,
     convención sin validar) de 8 a 20 h en los cuatro sectores, sacada de
     `web/datos/prevision.json`.
  3. Escribe `web/datos/meteoaran.json` y guarda la previsión en
     `cache/meteoaran/ultimo.json` para `--archiva`.
Si su web no responde, meteoaran.json dice el error y la previsión de COTA se
publica igual: MeteoAran nunca tumba una actualización.

`--archiva` (paso «Archivo de verificación» del workflow, con la rama
`verificacion` montada): copia la última previsión a
`verificacion/meteoaran/AAAA/MM/AAAA-MM-DD.json.gz` (fecha de emisión; los
mismos datos dan los mismos bytes). Es lo que lee
`medicion/verificacion_meteoaran.py`.

`--historico N`: lee las N primeras páginas de su histórico (diez previsiones
cada una) y archiva las que falten. Lo ya archivado no se toca: es lo que se
leyó ese día, y es con lo que se mide.

Uso:
  .venv/bin/python -m pipeline.meteoaran
  .venv/bin/python -m pipeline.meteoaran --archiva
  .venv/bin/python -m pipeline.meteoaran --historico 3
"""
from __future__ import annotations

import argparse
import gzip
import json
import statistics
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from cota import meteoaran as M
from cota.escritura import escribe_bytes, escribe_json
from cota.http import Cliente
from cota.registro import APROBADA, FUENTES

RAIZ = Path(__file__).resolve().parent.parent
DESTINO = RAIZ / "web" / "datos" / "meteoaran.json"
PREVISION = RAIZ / "web" / "datos" / "prevision.json"
CRUDO = RAIZ / "cache" / "meteoaran" / "ultimo.json"
ARCHIVO = RAIZ / "verificacion" / "meteoaran"
HORAS_DIA = range(8, 21)          # la cota de nieve de COTA, de 8 a 20 h locales
PAUSA_HISTORICO_S = 2.0


def autorizada() -> bool:
    return FUENTES["meteoaran"].estado == APROBADA


def ahora_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _base(estado: str, **extra) -> dict:
    f = FUENTES["meteoaran"]
    return {"estado": estado, "fuente": f.nombre, "cita": f.cita, "enlace": M.ENLACE, **extra}


def cota_de_cota(doc: dict, fecha: str) -> dict | None:
    """La cota de nieve de COTA ese día: mínimo, mediana y máximo de isocero −
    200 m de 8 a 20 h, en todas las cotas de los cuatro sectores."""
    vals = []
    for i, h in enumerate(doc.get("horas", [])):
        if h[:10] != fecha or int(h[11:13]) not in HORAS_DIA:
            continue
        for sec in doc["sectores"].values():
            for c in sec["cotas"].values():
                v = M.cota_nieve_cota((c["series"].get("congelacion") or [None] * (i + 1))[i])
                if v is not None:
                    vals.append(v)
    if not vals:
        return None
    return {"min": round(min(vals), -1), "mediana": round(statistics.median(vals), -1),
            "max": round(max(vals), -1)}


def exporta(cliente: Cliente | None = None) -> dict:
    if not autorizada():
        salida = _base("pendiente_autorizacion",
                       motivo="MeteoAran no ha autorizado todavía la lectura de su previsión (D-24).")
        escribe_json(DESTINO, salida)
        return salida
    cuando = ahora_iso()
    try:
        pagina = (cliente or Cliente(intentos=2, timeout=30)).texto(M.PREVISION, usar_cache=False)
        previsiones = M.analiza(pagina)
        if not previsiones:
            raise ValueError("la página no trae ninguna previsión reconocible")
    except Exception as e:                       # la previsión de COTA sale igual
        salida = _base("error", error=f"{type(e).__name__}: {e}"[:300], consultado_en=cuando)
        escribe_json(DESTINO, salida)
        return salida
    ultima = previsiones[0]
    escribe_json(CRUDO, {"consultado_en": cuando, "prevision": ultima}, marca=False)
    doc = json.loads(PREVISION.read_text()) if PREVISION.exists() else {}
    salida = _base(
        "ok", consultado_en=cuando, prevision=ultima,
        cota={d["fecha"]: cota_de_cota(doc, d["fecha"]) for d in ultima["dias"] if d["fecha"]},
        nota=("Texto de MeteoAran tal cual, con su permiso. La cota de nieve de COTA es su "
              "isocero menos 200 m, de 8 a 20 h en las cotas de los cuatro sectores: una "
              "convención sin validar, no una medida."))
    escribe_json(DESTINO, salida)
    return salida


def _ruta(prevision: dict) -> Path:
    e = prevision["emitida"]
    return ARCHIVO / e[:4] / e[5:7] / f"{e}.json.gz"


def _archiva_una(prevision: dict) -> Path:
    destino = _ruta(prevision)
    destino.parent.mkdir(parents=True, exist_ok=True)
    datos = json.dumps({"fuente": "MeteoAran (meteoaran.com)", "prevision": prevision},
                       sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()
    escribe_bytes(destino, gzip.compress(datos, mtime=0))
    return destino


def archiva() -> Path | None:
    """Copia la última previsión leída al archivo de verificación."""
    if not autorizada() or not CRUDO.exists() or not ARCHIVO.parent.exists():
        return None
    return _archiva_una(json.loads(CRUDO.read_text())["prevision"])


def historico(paginas: int, cliente: Cliente | None = None) -> list[Path]:
    if not autorizada() or not ARCHIVO.parent.exists():
        return []
    cliente = cliente or Cliente(intentos=2, timeout=30)
    fuera = []
    for n in range(1, paginas + 1):
        if n > 1:
            time.sleep(PAUSA_HISTORICO_S)     # sin prisa: es la web de una empresa pequeña
        for p in M.analiza(cliente.texto(M.HISTORICO.format(pagina=n), usar_cache=False)):
            if not _ruta(p).exists():
                fuera.append(_archiva_una(p))
    return fuera


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--archiva", action="store_true", help="copiar la última previsión al archivo")
    ap.add_argument("--historico", type=int, default=0, metavar="N",
                    help="archivar lo que falte de las N primeras páginas de su histórico")
    a = ap.parse_args(argv)
    if a.archiva:
        d = archiva()
        print(f"MeteoAran archivada en {d.relative_to(RAIZ)}" if d else "MeteoAran: nada que archivar")
        return 0
    if a.historico:
        hechos = historico(a.historico)
        print(f"MeteoAran: {len(hechos)} previsiones del histórico archivadas")
        return 0
    s = exporta()
    if s["estado"] == "ok":
        p = s["prevision"]
        print(f"MeteoAran: previsión del {p['emitida']}, {len(p['dias'])} días, "
              f"cota de nieve en {sum(1 for d in p['dias'] if d['cota_nieve'])}")
    else:
        print(f"MeteoAran: {s['estado']}: {s.get('motivo') or s.get('error')}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
