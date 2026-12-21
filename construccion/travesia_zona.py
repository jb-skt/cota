#!/usr/bin/env python3
"""Zonas de travesía: qué relieve, qué itinerarios y dónde se publica.

Travesía y «Planifica tu travesía» nacieron para la Val d'Aran (alrededor de
Baqueira). Desde el 2026-12-13 hay una segunda zona, el **Valle de Tena**,
la de Formigal (lo pidió Javier), y desde el 2026-12-14 otras dos,
**Andorra** alrededor de Grandvalira y el **Valle del Aragón** alrededor de
Astún-Candanchú, y luego el **Valle de Benasque** (Cerler) y **Sierra
Nevada**. Los scripts de construcción
(`travesia_c2c`, `travesia_osm`, `travesia`, `travesia_refugios`,
`travesia_teselas`, `travesia_grafo`, `travesia_zonas`) son los mismos para
todas; esta tabla dice de dónde lee y dónde escribe cada una.

Se elige con la variable `COTA_TRAVESIA` (como `COTA_ESCENARIO` en el
panorama). Sin ella, la Val d'Aran, con los ficheros de siempre: su salida
no cambia.

  COTA_TRAVESIA=tena .venv/bin/python -m construccion.travesia

La web encuentra cada zona por la estación (`web/mundo/datos.js →
ESTACIONES[…].travesia`).
"""
import os
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DEM = RAIZ / "cache" / "dem"

ZONAS = {
    "aran": {
        "nombre": "Val d'Aran",
        "mosaico": DEM / "mosaico_travesia.npz",
        # lat_min, lat_max, lon_min, lon_max (dem_descarga.main)
        "dem": (42.58, 42.78, 0.66, 1.10),
        # lon/lat (camptocamp). Desde el 2026-10-22 llega al oeste de Vielha.
        "caja_c2c": (0.66, 42.55, 1.15, 42.85),
        # lat/lon con margen de RADIO_MAX al relieve.
        "caja_cimas": (42.60, 42.76, 0.70, 1.07),
        "cimas_base": ["Montardo", "Tuc de Marimanha", "Tuc de Bonabé", "Pui de la Bonaigua", "Pic de Saboredo"],
        "osm": RAIZ / "datos_internos" / "travesia_osm.json",
        "c2c": RAIZ / "datos_internos" / "travesia_c2c.json",
        "c2c_crudo": RAIZ / "cache" / "c2c" / "crudo.json",
        "refugios_crudo": RAIZ / "datos_internos" / "travesia_refugios_osm.json",
        "web": RAIZ / "web" / "datos",
        "prevision": RAIZ / "web" / "datos" / "prevision.json",
        # Boletín de aludes: el ICGC, con zonas y grado leídos en directo.
        "boletin": "icgc",
    },
    "tena": {
        "nombre": "Valle de Tena",
        "mosaico": DEM / "mosaico_travesia_tena.npz",
        # Del Anayet y la Canal Roya (oeste) a Tendeñera y el Balneario de
        # Panticosa (este); de Biescas (sur) a la frontera. Al norte de la
        # frontera el MDT05 vale 0: se guarda como «sin dato» (ver
        # `sin_francia`), y lo que cae allí no tiene relieve ni sol.
        "dem": (42.62, 42.88, -0.52, -0.12),
        "caja_c2c": (-0.56, 42.58, -0.08, 42.92),
        "caja_cimas": (42.645, 42.86, -0.49, -0.15),
        # Las que se enseñan aunque no tengan itinerario reseñado cerca de la
        # cima. Se rellenan con el nombre exacto de OSM.
        "cimas_base": [],
        "osm": RAIZ / "datos_internos" / "tena" / "travesia_osm.json",
        "c2c": RAIZ / "datos_internos" / "tena" / "travesia_c2c.json",
        "c2c_crudo": RAIZ / "cache" / "c2c" / "crudo_tena.json",
        "refugios_crudo": RAIZ / "datos_internos" / "tena" / "travesia_refugios_osm.json",
        "web": RAIZ / "web" / "datos" / "formigal-panticosa" / "travesia",
        "prevision": RAIZ / "web" / "datos" / "formigal-panticosa" / "prevision.json",
        # AEMET y el Gobierno de Aragón: sus zonas las pone travesia_aludes; el
        # grado lo lee pipeline/boletin_aludes.py en cada actualización.
        "boletin": "aemet",
    },
    # Andorra alrededor de Grandvalira (2026-12-14, lo pidió Javier: «con todo,
    # hasta con la parte de Travesía»). Del Coll d'Ordino y Encamp (oeste) a
    # la frontera francesa de Pas de la Casa y Envalira (este); del Madriu
    # (sur) a Incles y Juclar (norte). El MDT05 del IGN cubre Andorra
    # (comprobado contra 61 cimas de OSM, construccion/estacion_nueva.py);
    # Francia, al norte y al este, queda «sin dato» como en Tena.
    "andorra": {
        "nombre": "Andorra (Grandvalira)",
        "mosaico": DEM / "mosaico_travesia_andorra.npz",
        "dem": (42.47, 42.65, 1.50, 1.80),
        "caja_c2c": (1.50, 42.45, 1.82, 42.67),
        "caja_cimas": (42.49, 42.63, 1.53, 1.77),
        "cimas_base": [],
        "osm": RAIZ / "datos_internos" / "andorra" / "travesia_osm.json",
        "c2c": RAIZ / "datos_internos" / "andorra" / "travesia_c2c.json",
        "c2c_crudo": RAIZ / "cache" / "c2c" / "crudo_andorra.json",
        "refugios_crudo": RAIZ / "datos_internos" / "andorra" / "travesia_refugios_osm.json",
        "web": RAIZ / "web" / "datos" / "grandvalira" / "travesia",
        "prevision": RAIZ / "web" / "datos" / "grandvalira" / "prevision.json",
        # El Servei Meteorològic d'Andorra publica el boletín de aludes en
        # meteo.ad; COTA no lo lee: la web lo enlaza.
        "boletin": "andorra",
    },
    # Valle del Aragón alrededor de Astún y Candanchú (2026-12-14, lo pidió
    # Javier: «haz el completo de webcams, plan del día y travesía»). Del valle
    # de Aísa y el Bisaurín (oeste) a la Canal Roya (este, donde empieza Tena);
    # de Villanúa y Collarada (sur) a la frontera del Somport. Francia, al
    # norte, queda «sin dato» como en Tena.
    "aragon": {
        "nombre": "Valle del Aragón (Astún-Candanchú)",
        "mosaico": DEM / "mosaico_travesia_aragon.npz",
        "dem": (42.64, 42.84, -0.70, -0.42),
        "caja_c2c": (-0.72, 42.62, -0.40, 42.86),
        "caja_cimas": (42.66, 42.82, -0.68, -0.44),
        "cimas_base": [],
        "osm": RAIZ / "datos_internos" / "aragon" / "travesia_osm.json",
        "c2c": RAIZ / "datos_internos" / "aragon" / "travesia_c2c.json",
        "c2c_crudo": RAIZ / "cache" / "c2c" / "crudo_aragon.json",
        "refugios_crudo": RAIZ / "datos_internos" / "aragon" / "travesia_refugios_osm.json",
        "web": RAIZ / "web" / "datos" / "astun-candanchu" / "travesia",
        "prevision": RAIZ / "web" / "datos" / "astun-candanchu" / "prevision.json",
        "boletin": "aemet",
    },
    # Valle de Benasque alrededor de Cerler (2026-12-14, lo pidió Javier:
    # todas las estaciones completas). Del Posets (oeste) a la Maladeta y el
    # Aneto (este); de Castejón de Sos (sur) a la frontera. Francia, al norte,
    # «sin dato».
    "benasque": {
        "nombre": "Valle de Benasque (Cerler)",
        "mosaico": DEM / "mosaico_travesia_benasque.npz",
        "dem": (42.50, 42.72, 0.40, 0.72),
        "caja_c2c": (0.38, 42.48, 0.74, 42.74),
        "caja_cimas": (42.52, 42.70, 0.42, 0.70),
        "cimas_base": [],
        "osm": RAIZ / "datos_internos" / "benasque" / "travesia_osm.json",
        "c2c": RAIZ / "datos_internos" / "benasque" / "travesia_c2c.json",
        "c2c_crudo": RAIZ / "cache" / "c2c" / "crudo_benasque.json",
        "refugios_crudo": RAIZ / "datos_internos" / "benasque" / "travesia_refugios_osm.json",
        "web": RAIZ / "web" / "datos" / "cerler" / "travesia",
        "prevision": RAIZ / "web" / "datos" / "cerler" / "prevision.json",
        "boletin": "aemet",
    },
    # Sierra Nevada (2026-12-14): del Caballo y el Tajo de los Machos (oeste) a
    # la Alcazaba y el Puntal de Vacares (este), con el Veleta y el Mulhacén.
    # Para Sierra Nevada no se publica boletín de aludes oficial: AEMET sólo
    # los emite para el Pirineo, Guadarrama, Picos de Europa y el Cordel
    # (aemet.es, leído el 2026-12-14).
    "nevada": {
        "nombre": "Sierra Nevada",
        "mosaico": DEM / "mosaico_travesia_nevada.npz",
        "dem": (36.98, 37.14, -3.50, -3.20),
        "caja_c2c": (-3.52, 36.96, -3.18, 37.16),
        "caja_cimas": (37.00, 37.12, -3.48, -3.22),
        "cimas_base": [],
        "osm": RAIZ / "datos_internos" / "nevada" / "travesia_osm.json",
        "c2c": RAIZ / "datos_internos" / "nevada" / "travesia_c2c.json",
        "c2c_crudo": RAIZ / "cache" / "c2c" / "crudo_nevada.json",
        "refugios_crudo": RAIZ / "datos_internos" / "nevada" / "travesia_refugios_osm.json",
        "web": RAIZ / "web" / "datos" / "sierra-nevada" / "travesia",
        "prevision": RAIZ / "web" / "datos" / "sierra-nevada" / "prevision.json",
        "boletin": "ninguno",
    },
}

ID = os.environ.get("COTA_TRAVESIA", "aran")
if ID not in ZONAS:
    raise SystemExit(f"COTA_TRAVESIA={ID!r}: zonas conocidas {', '.join(ZONAS)}")
Z = ZONAS[ID]


def sin_francia(ruta):
    """Al norte de la frontera el WCS del IGN devuelve 0 m: en el mosaico se
    pasa a «sin dato» (NaN). Si no, la frontera sería un cortado de 2.000 m
    y las pendientes y los horizontes de las cimas de la cresta, falsos."""
    import numpy as np
    d = dict(np.load(ruta))
    z = d["elev"]
    fuera = ~np.isnan(z) & (z <= 0)
    if fuera.any():
        z[fuera] = np.nan
        np.savez_compressed(ruta, **d)
    return int(fuera.sum())


def descarga_relieve():
    """El MDT05 de la zona, en trozos de 0,04° compartidos con la caché."""
    from construccion import dem_descarga
    lat0, lat1, lon0, lon1 = Z["dem"]
    dem_descarga.main(lat0, lat1, lon0, lon1, Z["mosaico"].name)
    n = sin_francia(Z["mosaico"])
    print(f"{n} celdas sin dato (fuera de España)")


if __name__ == "__main__":
    descarga_relieve()
