#!/usr/bin/env python3
"""Lee las webcams de Baqueira y estima la ocupación por zona.

Fuente: cámaras publicadas por la propia estación en
`baqueira-static.s3.eu-south-2.amazonaws.com/webcams/miniaturas/`, nombradas
por zona (Baqueira, Beret, Bonaigua). Se comprobó que se actualizan: la
cabecera `Last-Modified` cambia a lo largo del día.

Qué mide, y con qué honestidad:

1. **Cobertura de nieve** (`nieve_pct`) — fracción de la imagen que es blanca
   y poco saturada. Esto SÍ es comprobable hoy mismo mirando la foto.
2. **Índice de actividad** (`actividad`) — densidad de manchas oscuras del
   tamaño de una persona sobre zonas nevadas. Es un **índice de densidad, no
   un recuento de personas**, y está **sin calibrar**: hoy (octubre) no hay ni
   nieve ni esquiadores, así que no se puede validar. Cuando abra la estación
   habrá que contrastarlo con una cuenta manual sobre varias fotos.

Mientras no haya nieve, el fichero de salida lo dice (`temporada: false`) y la
landing no debe presentar ocupación como si fuera un dato.

Uso: .venv/bin/python webcams.py
"""
import json
import ssl
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import certifi
import numpy as np
from PIL import Image

RAIZ = Path(__file__).parent
DIR_DATOS = RAIZ / "web" / "datos"
CACHE = RAIZ / "webcam_cache"
CTX = ssl.create_default_context(cafile=certifi.where())
BASE = "https://baqueira-static.s3.eu-south-2.amazonaws.com/webcams/miniaturas/"

CAMARAS = [
    {"zona": "Baqueira", "cota": 1500, "fichero": "2-Baqueira-baqueira_1500_pos4-large.jpg"},
    {"zona": "Baqueira", "cota": 2500, "fichero": "1-Baqueira-baqueira2500_pos1-large.jpg"},
    {"zona": "Beret", "cota": 2245, "fichero": "1-Beret-beret_blanhiblar_2245_pos1-large.jpg"},
    {"zona": "Beret", "cota": 1850, "fichero": "2-Beret-orri_pos18-large.jpg"},
    {"zona": "Bonaigua", "cota": 1900, "fichero": "2-Bonaigua-peulla_1900_pos1-large.jpg"},
]

ANCHO_ANALISIS = 900
NIEVE_MINIMA_PCT = 15  # por debajo de esto no hay temporada que medir


def descarga(fichero):
    url = BASE + fichero
    peticion = urllib.request.Request(url, headers={"User-Agent": "cotan-prototipo/0.1"})
    with urllib.request.urlopen(peticion, timeout=90, context=CTX) as r:
        datos = r.read()
        modificada = r.headers.get("Last-Modified")
    CACHE.mkdir(exist_ok=True)
    (CACHE / fichero).write_bytes(datos)
    return CACHE / fichero, modificada


def analiza(ruta):
    im = Image.open(ruta).convert("RGB")
    im.thumbnail((ANCHO_ANALISIS, ANCHO_ANALISIS))
    a = np.asarray(im).astype(np.float32) / 255.0
    alto, ancho, _ = a.shape

    # El cielo ocupa la franja superior en estas cámaras: fuera del análisis.
    a = a[int(alto * 0.30):, :, :]
    alto = a.shape[0]

    maximo = a.max(axis=2)
    minimo = a.min(axis=2)
    saturacion = np.where(maximo > 0, (maximo - minimo) / np.maximum(maximo, 1e-6), 0)
    brillo = a.mean(axis=2)

    # Nieve: brillante y sin color
    nieve = (brillo > 0.72) & (saturacion < 0.14)
    nieve_pct = float(nieve.mean() * 100)

    # Actividad: manchas oscuras rodeadas de nieve. Se mide por celdas, porque
    # contar personas una a una con esta resolución sería fingir precisión.
    celda = 10
    filas, cols = alto // celda, ancho // celda
    rec_oscuro = (brillo < 0.45).astype(np.float32)[:filas * celda, :cols * celda]
    rec_nieve = nieve.astype(np.float32)[:filas * celda, :cols * celda]
    osc = rec_oscuro.reshape(filas, celda, cols, celda).mean(axis=(1, 3))
    nie = rec_nieve.reshape(filas, celda, cols, celda).mean(axis=(1, 3))
    # celda candidata: algo de oscuro dentro de un entorno mayoritariamente nevado
    candidatas = (osc > 0.08) & (osc < 0.6) & (nie > 0.35)
    actividad = float(candidatas.sum())
    celdas_nieve = float((nie > 0.5).sum())

    return {
        "nieve_pct": round(nieve_pct, 1),
        "celdas_actividad": int(actividad),
        "celdas_nieve": int(celdas_nieve),
        "densidad": round(actividad / celdas_nieve, 4) if celdas_nieve > 30 else None,
    }


def main():
    lecturas = []
    for cam in CAMARAS:
        try:
            ruta, modificada = descarga(cam["fichero"])
            m = analiza(ruta)
        except Exception as e:
            print(f"  {cam['zona']:9s} {cam['cota']:4d} m  ERROR: {e}")
            continue
        lecturas.append({**cam, **m, "captura": modificada})
        print(f"  {cam['zona']:9s} {cam['cota']:4d} m  nieve {m['nieve_pct']:5.1f}%  "
              f"celdas con actividad {m['celdas_actividad']:4d}  "
              f"densidad {m['densidad'] if m['densidad'] is not None else '—'}")

    nieve_media = np.mean([l["nieve_pct"] for l in lecturas]) if lecturas else 0.0
    temporada = bool(nieve_media >= NIEVE_MINIMA_PCT)

    zonas = {}
    for l in lecturas:
        z = zonas.setdefault(l["zona"], {"lecturas": [], "nieve_pct": 0.0, "densidad": None})
        z["lecturas"].append({"cota": l["cota"], "nieve_pct": l["nieve_pct"],
                              "densidad": l["densidad"], "captura": l["captura"]})
    for z, v in zonas.items():
        v["nieve_pct"] = round(float(np.mean([x["nieve_pct"] for x in v["lecturas"]])), 1)
        dens = [x["densidad"] for x in v["lecturas"] if x["densidad"] is not None]
        v["densidad"] = round(float(np.mean(dens)), 4) if dens and temporada else None
        # Nivel sólo cuando hay temporada; si no, no hay nada que graduar.
        if not temporada or v["densidad"] is None:
            v["nivel"] = None
        else:
            d = v["densidad"]
            v["nivel"] = 0 if d < 0.02 else 1 if d < 0.05 else 2 if d < 0.10 else 3

    salida = {
        "generado_en": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        "fuente": "Webcams públicas de Baqueira Beret",
        "temporada": temporada,
        "nieve_media_pct": round(float(nieve_media), 1),
        "metodo": ("Cobertura de nieve: píxeles brillantes y poco saturados (comprobable "
                   "mirando la foto). Actividad: densidad de manchas oscuras sobre nieve; "
                   "es un índice, no un recuento de personas."),
        "aviso": ("El índice de actividad está SIN CALIBRAR: en octubre no hay nieve ni "
                  "esquiadores con los que contrastarlo. No presentarlo como ocupación real "
                  "hasta validarlo contra conteos manuales con la estación abierta."),
        "zonas": zonas,
    }
    DIR_DATOS.mkdir(parents=True, exist_ok=True)
    (DIR_DATOS / "ocupacion.json").write_text(
        json.dumps(salida, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"\nNieve media {nieve_media:.1f}% -> temporada: {'sí' if temporada else 'NO'}")
    print(f"Guardado {DIR_DATOS/'ocupacion.json'}")


if __name__ == "__main__":
    main()
