"""Aplica el descenso por altitud a los puntos de una estación.

Lee del almacén lo que publicó el modelo, calcula las variables derivadas y
las vuelve a guardar MARCADAS como derivadas. En ningún momento se mezclan:
`temperatura_2m` es lo que dijo el modelo y `temperatura_cota` es lo que
calcula COTA, con su método, su versión y sus entradas.

Uso: .venv/bin/python -m cota.aplica_descenso --estacion baqueira-beret
"""
from __future__ import annotations

import argparse
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

from .almacen import Almacen
from .contrato import Prevision, a_iso
from .descenso import METODO, VERSION, desciende
from .estaciones import catalogo

RAIZ = Path(__file__).resolve().parent.parent
BD = RAIZ / "datos_cota" / "cota.sqlite"

PERFIL_VARS = ("temperatura_900hPa", "temperatura_850hPa", "temperatura_700hPa",
               "altura_900hPa", "altura_850hPa", "altura_700hPa")


def _a_prevision(f) -> Prevision:
    return Prevision(
        provider_id=f["provider_id"], model_id=f["model_id"], run_id=f["run_id"],
        run_time_utc=datetime.fromisoformat(f["run_time_utc"].replace("Z", "+00:00")),
        valid_time_utc=datetime.fromisoformat(f["valid_time_utc"].replace("Z", "+00:00")),
        ingested_at_utc=datetime.fromisoformat(f["ingested_at_utc"].replace("Z", "+00:00")),
        latitude=f["latitude"], longitude=f["longitude"], elevation_m=f["elevation_m"],
        variable=f["variable"], value=f["value"], unit=f["unit"],
        quality_status=f["quality_status"], source_reference=f["source_reference"])


def aplica(estacion_id: str, almacen: Almacen | None = None,
           verbose: bool = True, rehacer: bool = False) -> dict:
    propio = almacen is None
    almacen = almacen or Almacen(BD)
    est = catalogo()[estacion_id]
    informe = {"estacion": estacion_id, "puntos": 0, "sin_altitud": 0,
               "derivadas": 0, "nuevas": 0, "borradas": 0,
               "version": VERSION}

    if rehacer:
        # Acción explícita, nunca por defecto: la clave de identidad no
        # distingue versiones del método, así que sin borrar primero una
        # corrección se descartaría en silencio.
        informe["borradas"] = almacen.borra_derivadas(METODO)
        if verbose:
            print(f"  rehacer: {informe['borradas']} derivadas borradas "
                  f"(sólo lo calculado por COTA; la descarga del modelo queda)")

    for punto in est.puntos:
        if punto.altitud_m is None:
            informe["sin_altitud"] += 1
            if verbose:
                print(f"  {punto.nombre[:40]:42s} SIN ALTITUD VERIFICADA: no se desciende")
            continue
        informe["puntos"] += 1
        filas = almacen.consulta(lat=punto.lat, lon=punto.lon, limite=20000)
        # agrupadas por (modelo, instante de validez)
        grupos: dict[tuple, dict[str, Prevision]] = defaultdict(dict)
        for f in filas:
            if f["derivation_method"]:
                continue                      # no se desciende lo ya derivado
            grupos[(f["model_id"], f["valid_time_utc"])][f["variable"]] = _a_prevision(f)

        derivadas: list[Prevision] = []
        for (modelo, valid), base in grupos.items():
            perfil = {v: base[v].value for v in PERFIL_VARS
                      if v in base and base[v].value is not None}
            derivadas += desciende(base, perfil, punto.altitud_m, punto.id)
        informe["derivadas"] += len(derivadas)
        informe["nuevas"] += almacen.guarda(derivadas)

    if verbose:
        print(f"  {informe['puntos']} puntos con altitud · "
              f"{informe['derivadas']} derivadas v{VERSION} · "
              f"{informe['nuevas']} nuevas · "
              f"{informe['sin_altitud']} sin altitud")
    if propio:
        almacen.cerrar()
    return informe


def main() -> None:
    ap = argparse.ArgumentParser(description="Descenso por altitud de COTA")
    ap.add_argument("--estacion", default="baqueira-beret")
    ap.add_argument("--rehacer", action="store_true",
                    help="borra las derivadas de este método y las recalcula. "
                         "Necesario cuando cambia la versión del método: la "
                         "clave de identidad no distingue versiones")
    args = ap.parse_args()
    print(f"COTA · descenso por altitud v{VERSION} · {args.estacion}")
    aplica(args.estacion, rehacer=args.rehacer)


if __name__ == "__main__":
    main()
