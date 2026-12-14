"""Escenarios de construcción: qué panorama se está cociendo y con qué datos.

Hasta la segunda estación, `panorama.py`, `relieve_render.py` y compañía
tenían Baqueira escrita en sus constantes. Ahora las leen de aquí. Se elige
con la variable de entorno COTA_ESCENARIO (como COTA_ANGULO en panorama.py);
sin ella es Baqueira, con EXACTAMENTE los valores de antes, así que lo de
Baqueira sale igual que siempre.

Formigal-Panticosa fueron dos escenarios (decidido por Javier el 2026-10-28):
los valles de Formigal y Panticosa están separados por ~7 km de valle sin
pistas. Desde el 2026-12-13 sólo queda Formigal (Javier: «nadie entra» en
Panticosa).

    COTA_ESCENARIO=formigal .venv/bin/python -m construccion.panorama
"""
from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class Escenario:
    id: str
    estacion: str                       # id de cota/estaciones.py
    lat0: float                         # origen de la proyección local
    lon0: float
    angulo: float                       # eje horizontal de la cámara (panorama.py)
    k_prof: float
    exageracion: float
    curvas: tuple[int, ...]
    raster_base_m: int                  # altitud del nivel 1 del ráster (7 m por nivel)
    mosaico: Path                       # MDT05 (construccion/dem_descarga.py)
    internos: Path                      # pistas/remontes/lugares.geojson de ESTE panorama
    bosque: Path
    edificios: Path
    salida: Path                        # dónde se publica (web/datos/…)
    campos: Path                        # campos a resolución completa (no se publica)
    # Anchura mínima del panorama en metros. Un dominio estrecho de cara a la
    # cámara (Panticosa: 1,6 km) salía más alto que ancho y con el relieve
    # exagerado por la escala; con esto se enseña el terreno real de los lados.
    ancho_min_m: float = 0.0
    # Cielo sobre la cresta más alta, en px: las tarjetas de los sectores van ahí.
    margen_cielo: int = 232
    # Altitud desde la que la lámina de invierno va nevada.
    cota_nieve_m: int = 1500
    nombres: dict[str, str] = field(default_factory=dict)
    anclas: dict[str, list[tuple[float, float]]] = field(default_factory=dict)


DIR_DEM = RAIZ / "cache" / "dem"
INTERNOS = RAIZ / "datos_internos"
FORMIGAL_INTERNOS = INTERNOS / "formigal-panticosa"

# Ámbito del escenario de Formigal: el polígono landuse=winter_sports de OSM
# (way/27163365), con ~1 km de margen. Lo usa construccion/formigal_geo.py
# para repartir pistas y remontes; Astún (al oeste de −0,478) queda fuera.
# Panticosa (way/27163382, 42.680, −0.295, 42.731, −0.247) tuvo escenario y
# panorama propios hasta el 2026-12-13: Javier los quitó de la web («nadie
# entra»). Están en la historia de git.
AMBITO = {
    "formigal": (42.740, -0.452, 42.811, -0.353),     # sur, oeste, norte, este
}


def _anclas(internos: Path, sectores: set[str]) -> dict[str, list[tuple[float, float]]]:
    """Anclas de sector = base y llegada de cada remonte, con el sector que le
    da construccion/estacion_{formigal,sierra_nevada}.py. Nada inventado: son estaciones de
    remonte de OSM."""
    ruta = internos / "puntos.json"
    if not ruta.exists():
        return {}
    anclas: dict[str, list[tuple[float, float]]] = {}
    for r in json.loads(ruta.read_text())["remontes"]:
        if r["sector"] in sectores:
            for p in (r["base"], r["cima"]):
                anclas.setdefault(r["sector"], []).append((p["lon"], p["lat"]))
    return anclas


def _baqueira() -> Escenario:
    # Valores que estaban escritos en panorama.py y relieve_render.py.
    return Escenario(
        id="baqueira", estacion="baqueira-beret",
        lat0=42.70, lon0=0.96, angulo=-80.0, k_prof=0.32, exageracion=1.60,
        curvas=(1600, 1800, 2000, 2200, 2400, 2600), raster_base_m=1180,
        mosaico=DIR_DEM / "mosaico.npz", internos=INTERNOS,
        bosque=INTERNOS / "bosque.json", edificios=INTERNOS / "edificios.json",
        salida=RAIZ / "web" / "datos", campos=DIR_DEM / "panorama_campos.npz",
        nombres={"beret": "Beret", "baciver": "Baciver",
                 "baqueira": "Baqueira", "bonaigua": "Bonaigua"},
        anclas={
            "beret": [(0.9479, 42.7117), (0.9658, 42.7249), (0.9395, 42.7247),
                      (0.9958, 42.7380), (0.9900, 42.7259), (0.9424, 42.7213),
                      (0.9664, 42.7282), (0.9813, 42.7178)],
            "baciver": [(0.9880, 42.7070), (0.9960, 42.7094), (0.9783, 42.7097),
                        (1.0208, 42.7091), (0.9782, 42.7043)],
            "baqueira": [(0.9341, 42.6997), (0.9462, 42.6982), (0.9666, 42.6919),
                         (0.9720, 42.6920), (0.9530, 42.7000), (0.9585, 42.6996),
                         (0.9757, 42.6923), (0.9474, 42.7006)],
            "bonaigua": [(0.9824, 42.6635), (0.9831, 42.6773), (0.9767, 42.6647),
                         (0.9941, 42.6801), (0.9989, 42.6542), (0.9663, 42.6833),
                         (0.9700, 42.6850), (0.9628, 42.6845)],
        })


def _formigal(id_: str, sectores: dict[str, str], lat0: float, lon0: float,
              angulo: float, curvas: tuple[int, ...], raster_base_m: int,
              ancho_min_m: float = 0.0) -> Escenario:
    return Escenario(
        id=id_, estacion="formigal-panticosa",
        lat0=lat0, lon0=lon0, angulo=angulo, k_prof=0.32, exageracion=1.60,
        curvas=curvas, raster_base_m=raster_base_m,
        mosaico=DIR_DEM / "mosaico_formigal-panticosa.npz",
        internos=FORMIGAL_INTERNOS / id_,
        bosque=FORMIGAL_INTERNOS / "bosque.json",
        edificios=FORMIGAL_INTERNOS / "edificios.json",
        salida=RAIZ / "web" / "datos" / "formigal-panticosa" / id_,
        campos=DIR_DEM / f"panorama_campos_{id_}.npz", ancho_min_m=ancho_min_m,
        nombres=sectores, anclas=_anclas(FORMIGAL_INTERNOS, set(sectores)))


def _sierra_nevada() -> Escenario:
    internos = INTERNOS / "sierra-nevada"
    nombres = {"laguna": "Laguna", "dilar": "Loma Dílar", "borreguiles": "Borreguiles",
               "veleta": "Veleta", "parador": "Parador y Río"}
    # El nivel 255 del ráster son 1785 m sobre raster_base_m: con 1700 llega a
    # 3485, por encima del Veleta (3394) y del Mulhacén (3479).
    return Escenario(
        id="sierra-nevada", estacion="sierra-nevada",
        lat0=37.075, lon0=-3.390, angulo=234.0, k_prof=0.22, exageracion=1.40, ancho_min_m=8400.0,
        margen_cielo=310,            # el Veleta sube en el centro, justo bajo las tarjetas
        curvas=(2200, 2400, 2600, 2800, 3000, 3200), raster_base_m=1700,
        mosaico=DIR_DEM / "mosaico_sierra-nevada.npz", internos=internos,
        bosque=internos / "bosque.json", edificios=internos / "edificios.json",
        salida=RAIZ / "web" / "datos" / "sierra-nevada",
        campos=DIR_DEM / "panorama_campos_sierra-nevada.npz", cota_nieve_m=2000,
        nombres=nombres, anclas=_anclas(internos, set(nombres)))


def _nueva(id_: str, nombres: dict[str, str], lat0: float, lon0: float, angulo: float,
           curvas: tuple[int, ...], raster_base_m: int, **resto) -> Escenario:
    """Las estaciones del 2026-12-13 (construccion/estacion_nueva.py): un
    panorama cada una, con sus entradas en datos_internos/<id>/."""
    internos = INTERNOS / id_
    return Escenario(
        id=id_, estacion=id_, lat0=lat0, lon0=lon0, angulo=angulo,
        k_prof=resto.pop("k_prof", 0.32), exageracion=resto.pop("exageracion", 1.60),
        curvas=curvas, raster_base_m=raster_base_m,
        mosaico=DIR_DEM / f"mosaico_{id_}.npz", internos=internos,
        bosque=internos / "bosque.json", edificios=internos / "edificios.json",
        salida=RAIZ / "web" / "datos" / id_,
        campos=DIR_DEM / f"panorama_campos_{id_}.npz",
        nombres=nombres, anclas=_anclas(internos, set(nombres)), **resto)


CERLER = {"cerler": "Cerler", "gallinero": "Cogulla y Gallinero", "ampriu": "Ampriu y Castanesa"}
ASTUN_CANDANCHU = {"tuca": "Candanchú La Tuca", "tobazo": "Candanchú El Tobazo",
                   "raca": "Astún La Raca", "sarrios": "Astún Sarrios y Truchas"}
GRANDVALIRA = {"encamp": "Encamp", "canillo": "Canillo", "tarter": "El Tarter",
               "soldeu": "Soldeu y Peretol", "grau-roig": "Grau Roig", "pas": "Pas de la Casa"}


def todos() -> dict[str, Escenario]:
    return {e.id: e for e in (
        _baqueira(),
        # Origen: centro de los remontes de cada dominio. Ángulo de cámara:
        # ver docs/PANORAMA.md → «Formigal-Panticosa» (elegido midiendo).
        _formigal("formigal", {"portalet": "Portalet", "anayet": "Anayet",
                               "izas": "Izas-Sarrios", "sextas": "Sextas · Tres Hombres"},
                  42.775, -0.405, 120.0, (1600, 1800, 2000, 2200, 2400), 1180),
        _sierra_nevada(),
        # Cámara elegida midiendo (docs/PANORAMA.md → «Grandvalira»). Ráster
        # desde 1.180 m: el nivel 255 llega a 2.965, por encima del Pic de
        # l'Estanyó (2.915), lo más alto del mosaico.
        _nueva("grandvalira", GRANDVALIRA, 42.550, 1.660, 190.0,
               (1400, 1600, 1800, 2000, 2200, 2400, 2600), 1180, k_prof=0.40, exageracion=1.40),
        # Ráster desde 1.400 m (hasta 3.185): el Aneto, al este, se satura.
        _nueva("cerler", CERLER, 42.570, 0.555, 170.0,
               (1600, 1800, 2000, 2200, 2400, 2600), 1400,
               k_prof=0.40, exageracion=1.40, ancho_min_m=10000.0),
        _nueva("astun-candanchu", ASTUN_CANDANCHU, 42.792, -0.520, 225.0,
               (1600, 1800, 2000, 2200, 2400), 1180,
               k_prof=0.48, exageracion=1.40, ancho_min_m=7000.0),
    )}


def actual() -> Escenario:
    eid = os.environ.get("COTA_ESCENARIO", "baqueira")
    esc = todos()
    if eid not in esc:
        raise SystemExit(f"COTA_ESCENARIO={eid!r} no existe. Hay: {', '.join(esc)}")
    return esc[eid]
