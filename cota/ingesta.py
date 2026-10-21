"""Orquestador de ingesta de COTA.

Un trabajo de ingesta = un modelo × una pasada × los puntos de las estaciones.
Es idempotente: repetirlo no duplica filas ni vuelve a descargar lo cacheado.

Qué hace cuando algo va mal, que es lo que de verdad importa:

- **Pasada no publicada todavía:** no es un error. Se registra y se espera a la
  siguiente comprobación programada. No bloquea nada.
- **Proveedor que no contesta al comprobar si hay pasada:** NO se cuenta como
  «todavía no publicada». Son cosas distintas y confundirlas deja la ingesta
  esperando callada mientras el informe dice que todo va bien. Se informa como
  `proveedor_no_disponible`. Pasó de verdad: data.ecmwf.int devolviendo 429.
- **Proveedor caído:** se agotan los reintentos con espera exponencial y se
  marca el trabajo como fallido. La última previsión válida sigue en la base y
  la API la sirve declarando su antigüedad.
- **Fichero incompleto:** el cliente HTTP lo detecta por longitud y lo trata
  como fallo de descarga, no como dato.
- **Variable ausente:** se omite esa variable. Las demás se guardan.
- **Valor fuera de rango físico:** se guarda marcado y se excluye de las
  consultas por defecto.
- **Proceso reiniciado a media ingesta:** las filas ya escritas están
  confirmadas y la clave determinista evita duplicarlas al reintentar.

Uso:
    .venv/bin/python -m cota.ingesta --modelos gfs_0p25 --pasos 0,3,6
"""
from __future__ import annotations

import argparse
import time
from datetime import datetime, timezone
from pathlib import Path

from .almacen import Almacen
from .conectores import DISPONIBLES
from .contrato import a_iso, ahora_utc
from .estaciones import catalogo, puntos_comparacion, puntos_verificacion
from .http import Cliente
from .registro import FUENTES, exige_aprobada

RAIZ = Path(__file__).resolve().parent.parent
BD = RAIZ / "datos_cota" / "cota.sqlite"
CACHE = RAIZ / "datos_cota" / "cache_http"


def puntos_objetivo(estaciones: list[str] | None = None) -> list[tuple[float, float]]:
    """Coordenadas únicas de todos los puntos de las estaciones pedidas.

    Sin estaciones pedidas (lo que hace `actualiza.sh`) entran también los
    termómetros de la XEMA, sin los que la previsión no se podría verificar,
    y el punto de la predicción de Meteocat, para comparar COTA en el mismo
    sitio.
    """
    cat = catalogo()
    ids = estaciones or list(cat)
    puntos = [p for eid in ids for p in cat[eid].puntos]
    if not estaciones:
        puntos += puntos_verificacion() + puntos_comparacion()
    vistos: dict[tuple[float, float], None] = {}
    for p in puntos:
        vistos[(round(p.lat, 5), round(p.lon, 5))] = None
    return list(vistos)


def ingiere(model_id: str, pasos_h: list[int], estaciones: list[str] | None = None,
            almacen: Almacen | None = None, cliente: Cliente | None = None,
            verbose: bool = True, rehacer: bool = False,
            opciones: dict | None = None) -> dict:
    """Ingiere la última pasada disponible de un modelo.

    `opciones` se pasa tal cual al constructor del conector. Hoy sólo la usa
    ICON-EU, para pedir el subconjunto mínimo de variables: cada campo suyo es
    europeo y pesa ~1 MB sin recorte posible.
    """
    propio = almacen is None
    almacen = almacen or Almacen(BD)
    cliente = cliente or Cliente(cache_dir=CACHE)
    clase = DISPONIBLES.get(model_id)
    if clase is None:
        raise KeyError(f"modelo desconocido: {model_id}. Disponibles: {list(DISPONIBLES)}")

    informe = {"model_id": model_id, "estado": "", "run_id": None,
               "filas_nuevas": 0, "segundos": 0.0, "red": {}}
    t0 = time.time()
    try:
        conector = clase(cliente, **(opciones or {}))   # exige licencia aprobada
    except PermissionError as e:
        informe["estado"] = "bloqueado_por_licencia"
        informe["error"] = str(e)
        if propio:
            almacen.cerrar()
        return informe

    # Tres desenlaces distintos, y mezclarlos sería mentir en el informe:
    # la pasada no está todavía (se espera), el proveedor no contesta (es un
    # fallo y tiene que verse), o hay pasada y se descarga.
    try:
        ejecucion = conector.ultima_disponible()
    except Exception as e:
        informe["estado"] = "proveedor_no_disponible"
        informe["error"] = str(e)
        informe["segundos"] = round(time.time() - t0, 2)
        informe["red"] = cliente.metricas.resumen()
        if verbose:
            print(f"  {model_id}: el proveedor no contesta, así que NO se sabe "
                  f"si hay pasada publicada — {e}")
        if propio:
            almacen.cerrar()
        return informe

    if ejecucion is None:
        informe["estado"] = "sin_ejecucion_publicada"
        informe["segundos"] = round(time.time() - t0, 2)
        if verbose:
            print(f"  {model_id}: ninguna pasada publicada todavía. "
                  f"Se esperará a la siguiente comprobación.")
        if propio:
            almacen.cerrar()
        return informe

    # Si la última pasada falla al descargarse (pasó el 2026-10-15: el ECMWF
    # devolvía 429 en la hora punta de la 00Z), se intenta UNA vez con la
    # pasada anterior. Es mejor una previsión de hace seis horas, que la app
    # fecha, que ninguna. Nunca se mezclan dos pasadas en una ejecución.
    intentadas = 0
    while ejecucion is not None and intentadas < 2:
        intentadas += 1
        if _descarga(conector, ejecucion, almacen, cliente, informe, pasos_h,
                     estaciones, rehacer, verbose, t0):
            break
        anteriores = [t for t in conector.pasadas_candidatas(cuantas=6)
                      if t < ejecucion.run_time_utc]
        ejecucion = None
        for t in anteriores[:2]:
            try:
                ejecucion = conector.detecta_ejecucion(t)
            except Exception:
                ejecucion = None
            if ejecucion is not None:
                if verbose:
                    print(f"  {model_id}: se intenta la pasada anterior, "
                          f"{a_iso(t)}")
                informe["respaldo"] = a_iso(t)
                break

    informe["segundos"] = round(time.time() - t0, 2)
    informe["red"] = cliente.metricas.resumen()
    if propio:
        almacen.cerrar()
    return informe


def _descarga(conector, ejecucion, almacen, cliente, informe, pasos_h,
              estaciones, rehacer, verbose, t0) -> bool:
    """Descarga y guarda una pasada. True si queda completa."""
    model_id = informe["model_id"]
    run_id = almacen.registra_ejecucion(ejecucion)
    informe["run_id"] = run_id
    trabajo = almacen.abre_trabajo(run_id)
    if verbose:
        print(f"  {model_id}: pasada {a_iso(ejecucion.run_time_utc)}  pasos {pasos_h}")
    try:
        almacen.marca_estado(run_id, "descargando")
        if rehacer:
            borradas = almacen.borra_run(run_id)
            informe["reprocesado"] = borradas
            if verbose and borradas:
                print(f"  {model_id}: reproceso, {borradas} filas anteriores retiradas")
        previsiones = conector.descarga_y_normaliza(
            ejecucion, puntos_objetivo(estaciones), pasos_h)
        nuevas = almacen.guarda(previsiones)
        almacen.marca_estado(run_id, "completa",
                             f"{len(previsiones)} previsiones normalizadas")
        informe.update(estado="completa", filas_nuevas=nuevas,
                       filas_totales=len(previsiones), error=None)
        almacen.cierra_trabajo(trabajo, "completa", nuevas,
                               cliente.metricas.bytes, time.time() - t0)
        return True
    except Exception as e:
        almacen.marca_estado(run_id, "fallida", str(e)[:400])
        almacen.cierra_trabajo(trabajo, "fallida", 0, cliente.metricas.bytes,
                               time.time() - t0, str(e)[:400])
        informe.update(estado="fallida", error=str(e))
        if verbose:
            print(f"  {model_id}: FALLO — {e}")
        return False


def main() -> None:
    ap = argparse.ArgumentParser(description="Ingesta meteorológica de COTA")
    ap.add_argument("--modelos", default=",".join(DISPONIBLES),
                    help="lista separada por comas")
    ap.add_argument("--pasos", default="0,3,6,9,12",
                    help="horizontes en horas, separados por comas")
    ap.add_argument("--estaciones", default="",
                    help="ids de estación; vacío = todas")
    ap.add_argument("--rehacer", action="store_true",
                    help="reprocesa la pasada: borra sus filas antes de insertar")
    ap.add_argument("--retencion", action="store_true",
                    help="aplicar política de retención al terminar")
    ap.add_argument("--minimo", action="store_true",
                    help="ICON-EU: sólo lo que usa la app (sin presión ni "
                         "humedad): un par de MB menos por paso")
    args = ap.parse_args()

    pasos = [int(p) for p in args.pasos.split(",") if p.strip()]
    estaciones = [e for e in args.estaciones.split(",") if e.strip()] or None
    almacen = Almacen(BD)

    print(f"COTA · ingesta {a_iso(ahora_utc())}")
    print(f"Fuentes aprobadas: {[f.provider_id for f in FUENTES.values() if f.estado=='aprobada']}")
    informes = []
    for model_id in [m.strip() for m in args.modelos.split(",") if m.strip()]:
        cliente = Cliente(cache_dir=CACHE)
        opciones = None
        if args.minimo and model_id == "icon_eu":
            from .conectores.dwd_icon_eu import SUPERFICIE_MINIMA
            opciones = {"superficie": SUPERFICIE_MINIMA}
        informes.append(ingiere(model_id, pasos, estaciones, almacen, cliente,
                                rehacer=args.rehacer, opciones=opciones))

    print("\nResumen:")
    for i in informes:
        red = i.get("red", {})
        print(f"  {i['model_id']:16s} {i['estado']:26s} "
              f"nuevas={i['filas_nuevas']:5d} "
              f"{red.get('mb', 0):.2f} MB  {i['segundos']:.1f} s")
    if args.retencion:
        print("\nRetención:", almacen.aplica_retencion())
    print("\nAlmacén:", almacen.estadisticas())
    almacen.cerrar()


if __name__ == "__main__":
    main()
