#!/usr/bin/env python3
"""Genera web/data.json: foto "ahora" por sector y cota para la pantalla v1.

Reutiliza la descarga y el procesado de baqueira_prevision.py (misma física,
mismas cotas) y se queda solo con la hora más cercana a ahora de cada cota.

Uso: python3 export_web_data.py
"""
import json
import sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).parent))
import baqueira_prevision as bp

HORAS_A_PEDIR = 6  # solo usamos la hora 0 ("ahora"); margen por si faltara


def cielo_estimado(nubosidad_pct):
    """Etiqueta de cielo a partir de la nubosidad del modelo. No es visibilidad
    observada: es una estimación, hasta que haya reportes de usuarios o datos
    de Meteocat."""
    if nubosidad_pct is None:
        return "desconocido"
    if nubosidad_pct < 30:
        return "despejado"
    if nubosidad_pct < 70:
        return "parcialmente nuboso"
    return "cubierto"


def main():
    datos = bp.descargar(HORAS_A_PEDIR)
    filas = bp.procesar(datos, HORAS_A_PEDIR)
    hora_ahora = filas[0]["hora"]

    sectores = {}
    for nombre, punto in zip(bp.SECTORES, datos):
        cotas = {}
        for cota in bp.SECTORES[nombre]["cotas"]:
            f = next(
                x for x in filas
                if x["sector"] == nombre and x["cota_m"] == cota and x["hora"] == hora_ahora
            )
            cotas[str(cota)] = {
                "hora": f["hora"],
                "temp_c": f["temp_c"],
                "humedad_pct": f["humedad_pct"],
                "viento_kmh": f["viento_kmh"],
                "rachas_kmh": f["rachas_kmh"],
                "rumbo_viento": bp.rumbo(f["dir_viento"]),
                "precip_mm": f["precip_mm"],
                "fase": f["fase"],
                "nieve_cm_est": f["nieve_cm_est"],
                "nubosidad_pct": f["nubosidad_pct"],
                "cielo_estimado": cielo_estimado(f["nubosidad_pct"]),
            }
        sectores[nombre] = {
            "altitud_celda_modelo_m": punto.get("elevation"),
            "cotas": cotas,
        }

    salida = {
        "generado_en": datetime.now(ZoneInfo("Europe/Madrid")).isoformat(timespec="seconds"),
        "hora_dato": hora_ahora,
        "fuente": "Open-Meteo (Meteofrance AROME/ARPEGE) + ajuste a cota por gradiente termico",
        "sectores": sectores,
    }

    destino = Path(__file__).parent / "web" / "data.json"
    destino.parent.mkdir(exist_ok=True)
    destino.write_text(json.dumps(salida, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Guardado {destino} ({len(sectores)} sectores, hora {hora_ahora})")


if __name__ == "__main__":
    main()
