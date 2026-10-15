#!/usr/bin/env python3
"""Archivo propio de lo observado: las lecturas de la XEMA, día a día.

Por qué. La web enseña los tres días anteriores (pipeline/observado.py) y la
verificación compara lo previsto con lo medido, pero hasta ahora lo medido
se volvía a pedir al portal de datos abiertos en cada ejecución y no se
guardaba en ningún sitio. Con el archivo propio:

- el histórico es nuestro: si el portal cae, cambia o deja de servir una
  estación, lo ya leído no se pierde;
- la verificación del modelo COTA (medicion/verificacion_consenso.py) lee de
  aquí y sólo pide al portal lo que falta.

Qué guarda. Por cada día UTC, las lecturas CRUDAS de los siete termómetros
operativos de la XEMA (las de medicion/obs_xema.py): cada media hora, todas
las variables que se usan (temperatura, humedad, precipitación, irradiancia,
nieve en el suelo y el viento a la altura de cada mástil), tal como las
publica Meteocat, sin normalizar. Crudas a propósito, como el archivo de
previsiones: cualquier tratamiento futuro se puede rehacer sobre todo el
histórico.

Cuándo se lee. En cada actualización del workflow se vuelven a pedir los
últimos días (la XEMA publica con retraso y a veces completa huecos) y
cualquier día sin fichero desde que empezó el archivo de previsiones. Al
combinar, lo nuevo corrige lo viejo, pero una lectura que el portal deja de
dar no se borra: el archivo sólo crece.

Dónde. `verificacion/observado/AAAA/MM/AAAA-MM-DD.json.gz`, en la rama
`verificacion` como el resto del archivo. gzip sin fecha y claves ordenadas:
los mismos datos dan los mismos bytes y repetir no genera commit.

Uso:
  .venv/bin/python -m pipeline.archiva_observado              # los últimos días
  .venv/bin/python -m pipeline.archiva_observado --desde 2026-10-01
"""
from __future__ import annotations

import argparse
import gzip
import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from cota.escritura import escribe_bytes
from medicion.obs_xema import ESTACIONES, VARIABLES, a_tabla, descarga_estacion

RAIZ = Path(__file__).resolve().parent.parent
CARPETA = RAIZ / "verificacion" / "observado"
PREVISIONES = RAIZ / "verificacion" / "archivo"
FORMATO = 1
DIAS = 3                      # se vuelven a pedir siempre: hoy y los anteriores
OPERATIVAS = tuple(c for c, e in ESTACIONES.items() if e["estado"] != "desmantelada")


def ruta_dia(dia: date, carpeta: Path = CARPETA) -> Path:
    return carpeta / f"{dia:%Y}" / f"{dia:%m}" / f"{dia.isoformat()}.json.gz"


def lee_dia(dia: date, carpeta: Path = CARPETA) -> dict | None:
    p = ruta_dia(dia, carpeta)
    return json.loads(gzip.decompress(p.read_bytes())) if p.exists() else None


def combina(viejo: dict | None, tablas: dict[str, dict[str, dict]], dia: date) -> dict:
    """El fichero de un día con lo que ya había y lo recién leído.
    `tablas`: {codigo: {'AAAA-MM-DDTHH:MM' UTC: {variable: valor}}}, de
    cualquier ventana: aquí se queda sólo lo de `dia`. Lo nuevo manda sobre
    lo viejo en la misma lectura; lo que no viene se conserva."""
    pref = dia.isoformat()
    estaciones = {c: {**v, "lecturas": {h: dict(r) for h, r in v["lecturas"].items()}}
                  for c, v in (viejo or {}).get("estaciones", {}).items()}
    for codigo, tabla in tablas.items():
        e = ESTACIONES[codigo]
        est = estaciones.setdefault(codigo, {"nombre": e["nombre"], "altitud_m": e["alt"],
                                             "lat": e["lat"], "lon": e["lon"], "lecturas": {}})
        for t, fila in tabla.items():
            if t.startswith(pref):
                est["lecturas"].setdefault(t[11:16], {}).update(fila)
    return {
        "formato": FORMATO,
        "dia_utc": pref,
        "fuente": "Meteocat · XEMA (dades obertes de la Generalitat de Catalunya)",
        "nota": ("Lecturas semihorarias crudas, hora UTC de la lectura. Viento "
                 "a la altura de cada mástil (10, 6 o 2 m), sin normalizar."),
        "estaciones": {c: estaciones[c] for c in sorted(estaciones)},
    }


def tablas_archivadas(codigos, desde: date, hasta: date,
                      carpeta: Path = CARPETA) -> dict[str, dict[str, dict]]:
    """Lo archivado de `desde` a `hasta` (exclusivo), con la forma de
    `obs_xema.a_tabla`: {codigo: {'AAAA-MM-DDTHH:MM' UTC: {variable: valor}}}."""
    fuera: dict[str, dict[str, dict]] = {c: {} for c in codigos}
    d = desde
    while d < hasta:
        reg = lee_dia(d, carpeta)
        for c in codigos:
            for hm, fila in ((reg or {}).get("estaciones", {}).get(c, {}).get("lecturas", {})).items():
                fuera[c][f"{d.isoformat()}T{hm}"] = fila
        d += timedelta(days=1)
    return fuera


def escribe_dia(reg: dict, carpeta: Path = CARPETA) -> Path:
    destino = ruta_dia(date.fromisoformat(reg["dia_utc"]), carpeta)
    destino.parent.mkdir(parents=True, exist_ok=True)
    datos = json.dumps(reg, sort_keys=True, separators=(",", ":")).encode()
    escribe_bytes(destino, gzip.compress(datos, mtime=0))
    return destino


def dias_a_leer(hoy: date, desde: date | None, carpeta: Path = CARPETA,
                previsiones: Path = PREVISIONES) -> list[date]:
    """Los últimos DIAS siempre; antes, sólo los que no tienen fichero desde
    el primer día con previsión archivada (o `desde`, si se pide)."""
    primero = desde
    if primero is None:
        fechas = sorted(p.name[:10] for p in previsiones.glob("*/*/*.json.gz"))
        primero = date.fromisoformat(fechas[0]) - timedelta(days=DIAS) if fechas else hoy
    recientes = {hoy - timedelta(days=k) for k in range(DIAS)}
    fuera, d = [], min(primero, min(recientes))
    while d <= hoy:
        if d in recientes or not ruta_dia(d, carpeta).exists():
            fuera.append(d)
        d += timedelta(days=1)
    return fuera


def tramos(dias: list[date]) -> list[tuple[date, date]]:
    """Días seguidos en una sola consulta: [(desde, hasta_exclusivo)]."""
    out: list[list[date]] = []
    for d in sorted(dias):
        if out and d == out[-1][1]:
            out[-1][1] = d + timedelta(days=1)
        else:
            out.append([d, d + timedelta(days=1)])
    return [(a, b) for a, b in out]


def main() -> None:
    ap = argparse.ArgumentParser(description="Archivo propio de la observación XEMA")
    ap.add_argument("--desde", type=date.fromisoformat, default=None)
    ap.add_argument("--carpeta", type=Path, default=CARPETA)
    args = ap.parse_args()

    hoy = datetime.now(timezone.utc).date()
    dias = dias_a_leer(hoy, args.desde, args.carpeta)
    tablas: dict[str, dict[str, dict]] = {}
    fallos = []
    for codigo in OPERATIVAS:
        tablas[codigo] = {}
        for a, b in tramos(dias):
            try:
                tablas[codigo].update(a_tabla(descarga_estacion(codigo, a.isoformat(), b.isoformat(),
                                                                VARIABLES)))
            except Exception as e:  # noqa: BLE001 - una estación caída no tumba el resto
                fallos.append(f"{codigo} {a}–{b}: {e}")
    n_lect = 0
    for d in dias:
        reg = combina(lee_dia(d, args.carpeta), tablas, d)
        if not reg["estaciones"]:
            continue
        escribe_dia(reg, args.carpeta)
        n_lect += sum(len(e["lecturas"]) for e in reg["estaciones"].values())
    print(f"Observado XEMA archivado: {len(dias)} días ({dias[0]} → {dias[-1]}) · "
          f"{len(OPERATIVAS)} estaciones · {n_lect} lecturas en los días tocados")
    for f in fallos:
        print(f"  ::warning::sin datos de {f}")


if __name__ == "__main__":
    main()
