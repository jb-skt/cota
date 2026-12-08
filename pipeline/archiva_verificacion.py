#!/usr/bin/env python3
"""Archivo de verificación: guarda lo que dijo cada modelo donde hay termómetro.

Por qué hace falta. Cada actualización arranca con la base vacía (sólo hacen
falta las últimas pasadas para publicar), así que hasta ahora NADA de lo que
COTA prevé se conservaba. Y el DWD no guarda histórico de ICON-EU: lo que no
se archiva el día que sale, se pierde. Sin archivo, el consenso de tres
modelos (D-11, D-12) y el sesgo del GFS (D-07) no se pueden medir nunca.

Qué guarda. Por cada actualización, un fichero con las pasadas que entraron
en el consenso y, para cada termómetro de la XEMA, los valores CRUDOS de cada
modelo en cada paso publicado: temperatura a 2 m, orografía, perfil vertical,
viento, rachas, precipitación… Todos los pasos ingeridos, también los del
horizonte largo (hasta 348 h, a 6 h), para poder medir el error de los días
4–14 antes de afirmar nada de ellos. Lo crudo y no lo ya bajado de cota, a
propósito: así cualquier versión futura del descenso (D-15, una corrección de
sesgo) se puede volver a medir sobre todo el archivo, no sólo desde el día en
que se programe.

Dónde. En `verificacion/archivo/AAAA/MM/AAAA-MM-DDTHHMMZ.json.gz`. En el
workflow esa carpeta es la rama `verificacion` del repositorio, que se sube
tras cada actualización; en local es una carpeta ignorada por git. El gzip se
escribe sin fecha y con claves ordenadas: el mismo contenido da los mismos
bytes, y repetir una ejecución no genera un commit nuevo.

Uso:
  .venv/bin/python -m pipeline.archiva_verificacion
"""
from __future__ import annotations

import gzip
import json
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path

from cota.descenso import VERSION as VERSION_DESCENSO
from cota.escritura import escribe_bytes
from cota.estaciones import puntos_verificacion
from pipeline.export_modelos import ultimas_pasadas
from pipeline.export_prevision import PASADA_VIEJA_H, _dt, _iso, lee

RAIZ = Path(__file__).resolve().parent.parent
BD = RAIZ / "datos_cota" / "cota.sqlite"
ARCHIVO = RAIZ / "verificacion" / "archivo"

FORMATO = 1


def registro(cx, ahora: datetime, termometros=None,
             donde: str = "los termómetros de la XEMA") -> dict:
    """Lo que se archiva de una actualización: el mismo criterio de pasadas
    que `export_prevision`, para verificar exactamente lo publicado."""
    pasadas = {m: r for m, r in ultimas_pasadas(cx).items()
               if ahora - _dt(r) <= timedelta(hours=PASADA_VIEJA_H)}
    puntos = {}
    for p in puntos_verificacion() if termometros is None else termometros:
        codigo = p.id.split("-", 1)[1]           # xema-Z1, aemet-5511
        modelos = {}
        for m, run in pasadas.items():
            pasos = lee(cx, m, run, p.lat, p.lon)
            if pasos:
                modelos[m] = {_iso(t): {k: round(v, 3) for k, v in sorted(reg.items())
                                        if v is not None}
                              for t, reg in sorted(pasos.items())}
        if modelos:
            puntos[codigo] = {"nombre": p.nombre, "lat": p.lat, "lon": p.lon,
                              "altitud_m": p.altitud_m, "modelos": modelos}
    return {
        "formato": FORMATO,
        "generado_en": _iso(ahora),
        "pasadas": pasadas,
        "version_descenso": VERSION_DESCENSO,
        "nota": ("Valores crudos de cada modelo en su celda (sin bajar de cota) "
                 f"en {donde}. Para verificar el consenso "
                 "COTA: medicion/verificacion_consenso.py."),
        "puntos": puntos,
    }


def escribe(reg: dict, carpeta: Path = ARCHIVO) -> Path:
    t = _dt(reg["generado_en"])
    destino = carpeta / f"{t:%Y}" / f"{t:%m}" / f"{t:%Y-%m-%dT%H%M}Z.json.gz"
    destino.parent.mkdir(parents=True, exist_ok=True)
    datos = json.dumps(reg, sort_keys=True, separators=(",", ":")).encode()
    # mtime=0 y sin nombre de fichero dentro: mismos datos → mismos bytes.
    escribe_bytes(destino, gzip.compress(datos, mtime=0))
    return destino


def main() -> None:
    cx = sqlite3.connect(f"file:{BD}?mode=ro", uri=True)
    ahora = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    reg = registro(cx, ahora)
    if not reg["puntos"]:
        raise SystemExit("Ningún modelo trae datos en los termómetros de la XEMA: "
                         "¿la ingesta se hizo con --estaciones? No se archiva nada.")
    destino = escribe(reg)
    n = sum(len(pm) for p in reg["puntos"].values() for pm in p["modelos"].values())
    print(f"Archivado {destino.relative_to(RAIZ)} · {len(reg['puntos'])} termómetros · "
          f"{n} pasos de modelo · {destino.stat().st_size / 1024:.0f} KB")
    for m, r in reg["pasadas"].items():
        print(f"  {m:14s} pasada {r}")


if __name__ == "__main__":
    main()
