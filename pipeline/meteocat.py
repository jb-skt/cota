#!/usr/bin/env python3
"""Predicción de Meteocat frente a COTA en el mismo punto: web/datos/meteocat.json.

Qué hace en cada actualización:
  1. Todo el año, mientras valga la clave (`cota/meteocat.py →
     se_consulta`): el cupo mensual no se acumula y lo que no se gasta se
     pierde.
  2. Consulta cada municipio de `cota/meteocat.py → MUNICIPIOS` sólo
     si su última respuesta tiene `espera_h` horas o más y al cupo mensual le
     quedan más de su `reserva`. Con las cuatro actualizaciones del workflow
     (05:10, 09:35, 11:40, 17:10, 23:10 UTC): Naut Aran 2 al día y Vielha 1, 93 en
     un mes de 31 días, de las 100 del cupo. Si a ese ritmo fuera a sobrar
     cupo a fin de mes (`sobra_cupo`), se consulta en cada actualización.
     Mirar el cupo no gasta consulta.
  3. Guarda cada respuesta tal cual en `verificacion/meteocat/<municipio>/
     AAAA/MM/` (la rama `verificacion`, privada): es lo que hace falta para
     medir si Meteocat acierta, y lo que permite no repetir consulta.
  4. Escribe para la web la última predicción guardada al lado de lo que dice
     COTA en el mismo punto (1.253 m, junto a Salardú), cada 3 h.

Los valores de Meteocat se publican sin alterar (lo exigen sus condiciones),
con la cita y la hora de la consulta. Mientras `COMUNICADO_AL_SMC` sea None no
se publica ningún valor: las condiciones de la clave piden informar al SMC de
la publicación, y eso lo hace Javier.

Se ejecuta en el paso «Archivo de verificación» del workflow, con la rama
`verificacion` ya montada; si falla, la publicación sigue sin Meteocat.

Uso:
  .venv/bin/python -m pipeline.meteocat
"""
from __future__ import annotations

import gzip
import json
import sqlite3
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from cota import consenso as C
from cota import meteocat as M
from cota.escritura import escribe_bytes, escribe_json
from cota.estaciones import puntos_comparacion
from cota.registro import FUENTES
from pipeline.export_modelos import baja_a_la_cota, filas, ultimas_pasadas, _kmh, _r
from pipeline.export_prevision import PASADA_VIEJA_H, _dt, _iso

RAIZ = Path(__file__).resolve().parent.parent
BD = RAIZ / "datos_cota" / "cota.sqlite"
ARCHIVO = RAIZ / "verificacion" / "meteocat"
DESTINO = RAIZ / "web" / "datos" / "meteocat.json"

PASO_H = 3             # el paso común de los tres modelos
HORIZONTE_H = 48

# Fecha en que Javier informó al SMC de la publicación (condición de la
# clave). Hasta entonces la web dice que está pendiente y no enseña valores.
COMUNICADO_AL_SMC: date | None = date(2026, 10, 21)   # correo de Javier al SMC


# ------------------------------------------------------------------ archivo
def ultima(carpeta: Path) -> dict | None:
    """La última respuesta guardada en la carpeta de un municipio."""
    ficheros = sorted(carpeta.glob("*/*/*.json.gz"))
    if not ficheros:
        return None
    return json.loads(gzip.decompress(ficheros[-1].read_bytes()))


def guarda(reg: dict, carpeta: Path) -> Path:
    t = _dt(reg["consultado_en"])
    destino = carpeta / f"{t:%Y}" / f"{t:%m}" / f"{t:%Y-%m-%dT%H%M}Z.json.gz"
    destino.parent.mkdir(parents=True, exist_ok=True)
    datos = json.dumps(reg, sort_keys=True, ensure_ascii=False,
                       separators=(",", ":")).encode()
    escribe_bytes(destino, gzip.compress(datos, mtime=0))
    return destino


# Cuando sobra cupo, una consulta por actualización (el workflow corre cada
# ~6 h): basta con que la anterior tenga 5 h.
ESPERA_SI_SOBRA_H = 5


def sobra_cupo(ahora: datetime, restantes: int | None) -> bool:
    """¿Quedará cupo sin gastar a fin de mes al ritmo normal (`espera_h`)?
    Pasa en un mes que empezó a medias o tras consultas fallidas. El cupo es
    mensual y no se acumula: lo que sobre se pierde, así que entonces se
    consulta en cada actualización. Al gastarse, la cuenta vuelve sola al
    ritmo normal; la reserva de cada municipio sigue mandando."""
    if restantes is None:
        return False
    fin = (ahora.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
           + timedelta(days=32)).replace(day=1)
    horas = (fin - ahora).total_seconds() / 3600
    previstas = sum(horas / m.espera_h for m in M.MUNICIPIOS)
    return restantes - M.MUNICIPIOS[0].reserva > previstas


def toca_consultar(ahora: datetime, ultima_reg: dict | None, restantes: int | None,
                   mun: M.Municipio = M.MUNICIPIOS[0]) -> tuple[bool, str]:
    if not M.se_consulta(ahora.date()):
        return False, f"la clave caducó el {M.CADUCA_CLAVE}"
    if ultima_reg is not None:
        edad = ahora - _dt(ultima_reg["consultado_en"])
        espera = ESPERA_SI_SOBRA_H if sobra_cupo(ahora, restantes) else mun.espera_h
        if edad < timedelta(hours=espera):
            return False, f"la última consulta tiene {edad.total_seconds() / 3600:.1f} h"
    if restantes is None:
        return False, "no se ha podido leer el cupo"
    if restantes <= mun.reserva:
        return False, f"quedan {restantes} consultas este mes (reserva {mun.reserva})"
    return True, f"quedan {restantes} consultas este mes"


# -------------------------------------------------------------------- COTA
def cota_en(horas: list[datetime], cx) -> dict[str, list]:
    """Consenso COTA en el punto de Meteocat, con el mismo criterio de
    pasadas que lo publicado (export_prevision)."""
    p = puntos_comparacion()[0]
    ahora = datetime.now(timezone.utc)
    pasadas = {m: r for m, r in ultimas_pasadas(cx).items()
               if ahora - _dt(r) <= timedelta(hours=PASADA_VIEJA_H)}
    por_modelo = {m: {_dt(k): v for k, v in filas(cx, m, r, p.lat, p.lon).items()}
                  for m, r in pasadas.items()}
    s = {k: [] for k in ("temperatura", "precipitacion", "fase", "viento", "miembros")}
    for h in horas:
        fila = {}
        for m, datos in por_modelo.items():
            reg = datos.get(h)
            if not reg:
                continue
            t, inc, _, _ = baja_a_la_cota(reg, p.altitud_m)
            fila[m] = {"temperatura": None if t is None else round(t, 1),
                       "incertidumbre": None if inc is None else round(inc, 1),
                       "precipitacion": _r(reg.get("precipitacion_intensidad"), 2),
                       "viento": _r(_kmh(reg.get("viento_velocidad_10m"))),
                       "racha": _r(_kmh(reg.get("viento_racha_10m"))),
                       "nubosidad": _r(reg.get("nubosidad_total"), 0)}
        c = C.consenso(fila)
        for k in s:
            s[k].append(c[k])
    s["pasadas"] = pasadas
    return s


# ------------------------------------------------------------------ salida
def salida(ahora: datetime, reg: dict | None, cota: dict | None,
           motivo: str, error: str | None = None) -> dict:
    p = puntos_comparacion()[0]
    f = FUENTES["meteocat_api"]
    base = {
        "generado_en": _iso(ahora),
        "punto": {"nombre": f"Salardú (valle de {M.NOMBRE_MUNICIPIO})",
                  "municipio": M.MUNICIPIO, "lat": p.lat, "lon": p.lon,
                  "altitud_m": round(p.altitud_m), "fuente_altitud": p.fuente_altitud},
        "fuente": f.cita,
        "motivo": motivo,
        "error": error,
    }
    if COMUNICADO_AL_SMC is None:
        return {**base, "estado": "pendiente_comunicar_smc"}
    if reg is None:
        return {**base, "estado": "sin_datos"}
    sm = M.series(reg["respuesta"])
    desde = ahora.replace(minute=0, second=0, microsecond=0)
    desde += timedelta(hours=-desde.hour % PASO_H)
    horas = [desde + timedelta(hours=i) for i in range(0, HORIZONTE_H + 1, PASO_H)]
    horas = [h for h in horas if h.strftime("%Y-%m-%dT%H:%MZ") in sm]
    if not horas:
        return {**base, "estado": "sin_datos", "consultado_en": reg["consultado_en"]}
    met = {k: [sm[h.strftime("%Y-%m-%dT%H:%MZ")].get(v) for h in horas]
           for k, v in (("temperatura", "temp"), ("sensacion", "tempXafogor"),
                        ("precipitacion", "precipitacio"), ("viento", "velVent"),
                        ("humedad", "humitat"))}
    return {**base, "estado": "ok", "consultado_en": reg["consultado_en"],
            "horas": [_iso(h) for h in horas], "meteocat": met,
            "cota": cota, "comunicado_al_smc": COMUNICADO_AL_SMC.isoformat(),
            "unidades": {"temperatura": "°C", "precipitacion": "mm/h", "viento": "km/h",
                         "humedad": "%"},
            "aviso": ("Valores de Meteocat sin alterar, tal como los publica para el "
                      "municipio. COTA calcula el mismo punto con su motor; la "
                      "predicción de Meteocat no entra en el consenso.")}


def main() -> None:
    ahora = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    publicado = M.MUNICIPIOS[0]
    reg, motivo, error = (ultima(ARCHIVO / publicado.codigo),
                          f"la clave caducó el {M.CADUCA_CLAVE}: no se consulta", None)
    if M.se_consulta(ahora.date()):
        try:
            restantes = M.consultas_restantes()
        except Exception as e:
            restantes, error = None, f"{type(e).__name__}: {e}"
            print(f"::warning::Meteocat (cupo): {error}", file=sys.stderr)
        for mun in M.MUNICIPIOS:
            carpeta = ARCHIVO / mun.codigo
            ult = ultima(carpeta)
            hacer, por_que = toca_consultar(ahora, ult, restantes, mun)
            if hacer:
                try:
                    ult = M.descarga_horaria(mun.codigo)
                    destino = guarda(ult, carpeta)
                    restantes -= 1
                    print(f"Meteocat {mun.nombre}: guardado {destino.relative_to(RAIZ)}")
                except Exception as e:      # la web sigue con la última guardada
                    por_que, error = "la consulta ha fallado", f"{type(e).__name__}: {e}"
                    print(f"::warning::Meteocat {mun.nombre}: {error}", file=sys.stderr)
            else:
                print(f"Meteocat {mun.nombre}: no se consulta ({por_que})")
            if mun is publicado:
                reg, motivo = ult, por_que
    doc = salida(ahora, reg, None, motivo, error)
    if doc["estado"] == "ok" and BD.exists():
        cx = sqlite3.connect(f"file:{BD}?mode=ro", uri=True)
        doc["cota"] = cota_en([_dt(h) for h in doc["horas"]], cx)
    escribe_json(DESTINO, doc, separators=(",", ":"))
    print(f"Meteocat: {doc['estado']} · {motivo}")
    if ahora.date() >= M.AVISO_CADUCIDAD:
        print(f"::warning::La clave de Meteocat caduca el {M.CADUCA_CLAVE}: "
              "contesta al correo de renovación del SMC.", file=sys.stderr)


if __name__ == "__main__":
    main()
