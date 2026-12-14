#!/usr/bin/env python3
"""Última comprobación antes de publicar la previsión en la web.

Publicar sin mirar es la forma de que una pasada rota o a medias acabe en
pantalla. Esto comprueba lo mínimo que tiene que ser verdad para que la web
diga algo útil, y si no lo es sale con error: el workflow no despliega y la
web se queda con la última versión buena, que enseña de qué hora es.

Con `--estacion` comprueba la previsión de otra estación del catálogo
(`web/datos/<estacion>/prevision.json`) con las mismas reglas.
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

DATOS = Path(__file__).resolve().parent.parent / "web" / "datos"
MIN_HORAS = 36          # la web enseña hoy y mañana como mínimo
MIN_MIEMBROS = 2        # un consenso de un solo modelo no es un consenso
PILOTO = "baqueira-beret"
# Las que publican también modelos.json y nieve_zonas.json (actualiza.sh).
COMPLETAS = (PILOTO, "sierra-nevada", "grandvalira", "astun-candanchu", "formigal-panticosa", "cerler")


def ruta_de(estacion: str = PILOTO) -> Path:
    return DATOS / "prevision.json" if estacion == PILOTO else DATOS / estacion / "prevision.json"


def sectores_esperados(estacion: str) -> int:
    if estacion == PILOTO:
        return 4
    from cota.estaciones import catalogo
    return len(catalogo()[estacion].sectores)


def fallos(ahora: datetime | None = None, estacion: str = PILOTO) -> list[str]:
    mal: list[str] = []
    p = json.loads(ruta_de(estacion).read_text())
    ahora = ahora or datetime.now(timezone.utc)
    hoy = ahora.astimezone(ZoneInfo(p["zona_horaria"])).strftime("%Y-%m-%d")

    if not p["horas"] or not p["horas"][0].startswith(hoy):
        mal.append(f"la previsión no empieza hoy ({hoy}): {p['horas'][:1]}")
    if len(p["horas"]) < MIN_HORAS:
        mal.append(f"sólo {len(p['horas'])} horas (mínimo {MIN_HORAS})")
    esperados = sectores_esperados(estacion)
    if len(p["sectores"]) != esperados:
        mal.append(f"{len(p['sectores'])} sectores en vez de {esperados}")

    # Los huecos se cuentan desde la hora en curso. Las horas de hoy que ya
    # han pasado pueden quedar antes de la primera pasada (a las 17:10 UTC
    # todas son de 06Z o más tarde, y de 00 a 07 h no hay previsión): eso no
    # es una previsión rota, y contarlo impedía publicar.
    corte = (ahora - timedelta(hours=1)).isoformat(timespec="seconds").replace("+00:00", "Z")
    desde = next((k for k, h in enumerate(p.get("horas_utc", [])) if h >= corte), 0)

    for sid, s in p["sectores"].items():
        for nivel in ("alta", "media", "baja"):
            serie = s["cotas"].get(nivel, {}).get("series", {})
            t = serie.get("temperatura", [])[desde:]
            vacias = sum(v is None for v in t)
            if not t or vacias > len(t) * 0.1:
                mal.append(f"{sid}/{nivel}: {vacias} horas sin temperatura")
            fuera = [v for v in t if v is not None and not -40 <= v <= 40]
            if fuera:
                mal.append(f"{sid}/{nivel}: temperaturas imposibles {fuera[:3]}")

    miembros = [m for s in p["sectores"].values() for c in s["cotas"].values()
                for m in c["series"]["miembros"] if m is not None]
    if miembros and sorted(miembros)[len(miembros) // 2] < MIN_MIEMBROS:
        mal.append("la mayoría de las horas tiene menos de "
                   f"{MIN_MIEMBROS} modelos en el consenso")

    # Días 4–14: lo publicado tiene que ser físico y de al menos dos modelos.
    # Que el tramo sea corto o falte no impide publicar (si cae el IFS, desde
    # acaba en 144 h): la web enseña los días que haya.
    largo = p.get("largo", {})
    for sid, s in p["sectores"].items():
        for nivel, c in s["cotas"].items():
            serie = c.get("largo", {}).get("series", {})
            for t, n in zip(serie.get("temperatura", []), serie.get("miembros", [])):
                if t is None:
                    continue
                if not -40 <= t <= 40:
                    mal.append(f"{sid}/{nivel}: tramo largo con {t} °C")
                    break
                if (n or 0) < largo.get("min_miembros", MIN_MIEMBROS):
                    mal.append(f"{sid}/{nivel}: tramo largo con {n} modelo(s)")
                    break

    for modelo, run in p["pasadas"].items():
        edad = ahora - datetime.fromisoformat(run.replace("Z", "+00:00"))
        if edad > timedelta(hours=36):
            mal.append(f"pasada de {modelo} de hace {edad}")

    # Modelos y nieve por zona: los de las estaciones completas.
    for f in (("modelos.json", "nieve_zonas.json") if estacion in COMPLETAS else ()):
        try:
            json.loads((ruta_de(estacion).parent / f).read_text())
        except (OSError, ValueError) as e:
            mal.append(f"{f} ilegible: {e}")
    return mal


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Comprueba la previsión antes de publicarla")
    ap.add_argument("--estacion", default=PILOTO)
    estacion = ap.parse_args().estacion
    m = fallos(estacion=estacion)
    if m:
        print(f"NO SE PUBLICA ({estacion}):")
        for x in m:
            print("  -", x)
        sys.exit(1)
    p = json.loads(ruta_de(estacion).read_text())
    print(f"Se puede publicar ({estacion}) · {len(p['horas'])} horas · "
          f"{len(p.get('largo', {}).get('dias', []))} días más a 6 h · pasadas {p['pasadas']}")
