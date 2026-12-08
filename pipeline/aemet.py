#!/usr/bin/env python3
"""Archivo de Sierra Nevada: lo que previó cada modelo y lo que midió AEMET.

Es lo mismo que `archiva_verificacion` y `archiva_observado` hacen con la
XEMA, para las dos estaciones de AEMET de la zona esquiable (cota/aemet.py).
Va en carpetas aparte, `verificacion/aemet/{archivo,observado}`: el acierto
que publica la web es el del Pirineo y no se mezcla con éste.

La previsión se archiva siempre, también sin clave: lo que no se guarda el
día que sale se pierde. La observación necesita AEMET_API_KEY. La consulta
sólo da las últimas horas, por eso se lee en cada actualización.

Uso:
  .venv/bin/python -m pipeline.aemet
"""
from __future__ import annotations

import sqlite3
from datetime import date, datetime, timezone
from pathlib import Path

from cota import aemet as A
from cota.estaciones import puntos_aemet
from pipeline.archiva_observado import escribe_dia, lee_dia
from pipeline.archiva_verificacion import BD, escribe, registro

RAIZ = Path(__file__).resolve().parent.parent
ARCHIVO = RAIZ / "verificacion" / "aemet" / "archivo"
OBSERVADO = RAIZ / "verificacion" / "aemet" / "observado"


def combina(viejo: dict | None, tablas: dict[str, dict[str, dict]], dia: str) -> dict:
    """El fichero de un día: lo nuevo corrige lo viejo en la misma hora y lo
    que AEMET deja de dar se conserva."""
    estaciones = {c: {**v, "lecturas": {h: dict(r) for h, r in v["lecturas"].items()}}
                  for c, v in (viejo or {}).get("estaciones", {}).items()}
    for codigo, tabla in tablas.items():
        del_dia = {t[11:16]: fila for t, fila in tabla.items() if t.startswith(dia)}
        if not del_dia:
            continue
        e = A.ESTACIONES[codigo]
        est = estaciones.setdefault(codigo, {"nombre": e["nombre"], "altitud_m": e["alt"],
                                             "lat": e["lat"], "lon": e["lon"], "lecturas": {}})
        for hm, fila in del_dia.items():
            est["lecturas"].setdefault(hm, {}).update(fila)
    return {
        "formato": 1, "dia_utc": dia, "fuente": "AEMET",
        "nota": ("Lecturas horarias crudas de AEMET OpenData, con sus nombres de "
                 "campo y la hora UTC del final del periodo. Viento en m/s."),
        "estaciones": {c: estaciones[c] for c in sorted(estaciones)},
    }


def archiva_prevision(ahora: datetime, carpeta: Path = ARCHIVO, bd: Path = BD) -> Path | None:
    cx = sqlite3.connect(f"file:{bd}?mode=ro", uri=True)
    try:
        reg = registro(cx, ahora, puntos_aemet(), "las estaciones de AEMET de Sierra Nevada")
    finally:
        cx.close()
    return escribe(reg, carpeta) if reg["puntos"] else None


def archiva_observacion(carpeta: Path = OBSERVADO) -> tuple[int, list[str]]:
    """(lecturas leídas, fallos). Una estación caída no tumba a la otra."""
    tablas, fallos = {}, []
    for codigo in A.ESTACIONES:
        try:
            tablas[codigo] = A.a_tabla(A.descarga(codigo), codigo)
            if not tablas[codigo]:
                fallos.append(f"{codigo}: respuesta sin lecturas")
        except A.ErrorAemet as e:
            fallos.append(f"{codigo}: {e}")
    for dia in sorted({t[:10] for tabla in tablas.values() for t in tabla}):
        escribe_dia(combina(lee_dia(date.fromisoformat(dia), carpeta), tablas, dia), carpeta)
    return sum(len(t) for t in tablas.values()), fallos


def main() -> None:
    ahora = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    destino = archiva_prevision(ahora)
    if destino:
        print(f"Previsión de Sierra Nevada archivada en {destino.relative_to(RAIZ)}")
    else:
        print("::warning::Ningún modelo trae datos en las estaciones de AEMET: no se archiva previsión.")
    try:
        A.clave()
    except A.SinClave as e:
        print(f"::notice::Observación de AEMET sin leer: {e}")
        return
    n, fallos = archiva_observacion()
    print(f"Observado AEMET: {n} lecturas horarias de {len(A.ESTACIONES)} estaciones")
    for f in fallos:
        print(f"::warning::AEMET {f}")


if __name__ == "__main__":
    main()
