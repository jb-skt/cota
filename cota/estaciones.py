"""Estaciones piloto y sus puntos de previsión.

Cada coordenada lleva su fuente. Donde no hay fuente verificada para la
altitud, el campo va a `None` y se declara: es preferible a inventar una cota.

Todas tienen altitudes verificadas: sus cotas son estaciones de remonte
reales de OpenStreetMap con la altura medida sobre el MDT05 del IGN. El MDT05
cubre también Andorra (comprobado el 2026-12-13 en Grandvalira contra 61
cimas de OSM con altitud escrita: mediana −2 m, el 96,7 % a menos de 20 m).
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class Punto:
    id: str
    nombre: str
    lat: float
    lon: float
    altitud_m: float | None
    sector: str
    exposicion: str                 # base | media | alta | cresta | abrigado
    fuente_coordenada: str
    fuente_altitud: str


@dataclass(frozen=True)
class Estacion:
    id: str
    nombre: str
    pais: str
    region: str
    zona_horaria: str
    puntos: tuple[Punto, ...]
    fuente: str
    nota: str = ""
    # (id, nombre) de cada sector, en orden. Baqueira no lo necesita: sus
    # nombres salen del panorama.
    sectores: tuple[tuple[str, str], ...] = ()

    @property
    def bbox(self) -> tuple[float, float, float, float]:
        """sur, oeste, norte, este — con un margen que garantice al menos una
        celda de modelo alrededor."""
        lats = [p.lat for p in self.puntos]
        lons = [p.lon for p in self.puntos]
        return (min(lats) - 0.3, min(lons) - 0.3, max(lats) + 0.3, max(lons) + 0.3)


def _baqueira_desde_panorama() -> tuple[Punto, ...]:
    """Las cotas de Baqueira salen del panorama ya construido: son estaciones
    de remonte reales (OpenStreetMap) con altitud del MDT05 del IGN.

    Si el fichero no está, se devuelven los puntos conocidos con su altitud
    verificada, documentados aquí para no depender del pipeline gráfico.
    """
    ruta = RAIZ / "web" / "datos" / "panorama.json"
    puntos: list[Punto] = []
    if ruta.exists():
        try:
            pano = json.loads(ruta.read_text())
            for s in pano.get("sectores", []):
                for nivel in ("alta", "media", "baja"):
                    c = s["cotas"][nivel]
                    lon, lat = c["ll"]
                    puntos.append(Punto(
                        id=f"baqueira-{s['id']}-{nivel}",
                        nombre=f"{s['nombre']} · {c['ref']}",
                        lat=lat, lon=lon, altitud_m=float(c["m"]),
                        sector=s["id"],
                        exposicion={"alta": "alta", "media": "media", "baja": "base"}[nivel],
                        fuente_coordenada="OpenStreetMap (estación de remonte)",
                        fuente_altitud="IGN MDT05 (5 m)"))
        except Exception:
            puntos = []
    return tuple(puntos)


NIVEL_A_EXPOSICION = {"alta": "alta", "media": "media", "baja": "base"}


def _desde_construccion(estacion: str) -> tuple[tuple[Punto, ...], tuple[tuple[str, str], ...]]:
    """Las cotas de una estación que no es Baqueira: sus sectores × tres cotas,
    cada una una estación de remonte real de OSM con su altitud del MDT05 del IGN.

    Las calculan `construccion/estacion_formigal.py` y
    `construccion/estacion_sierra_nevada.py` y se versionan en
    `datos_internos/<estación>/puntos.json` (que no se publica). Sin el
    fichero no hay puntos: nunca una altitud inventada.
    """
    ruta = RAIZ / "datos_internos" / estacion / "puntos.json"
    if not ruta.exists():
        return (), ()
    doc = json.loads(ruta.read_text())
    puntos = tuple(
        Punto(id=f"{estacion}-{s['id']}-{nivel}",
              nombre=f"{s['nombre']} · {c['ref']}",
              lat=c["lat"], lon=c["lon"], altitud_m=float(c["m"]),
              sector=s["id"], exposicion=NIVEL_A_EXPOSICION[nivel],
              fuente_coordenada=f"OpenStreetMap {c['osm']} (estación de remonte)",
              fuente_altitud="IGN MDT05 (5 m)")
        for s in doc["sectores"] for nivel in ("alta", "media", "baja")
        for c in (s["cotas"][nivel],))
    return puntos, tuple((s["id"], s["nombre"]) for s in doc["sectores"])


_FORMIGAL_PUNTOS, _FORMIGAL_SECTORES = _desde_construccion("formigal-panticosa")
_NEVADA_PUNTOS, _NEVADA_SECTORES = _desde_construccion("sierra-nevada")
# Las del 2026-12-13 (construccion/estacion_nueva.py).
_NUEVAS = {e: _desde_construccion(e) for e in ("grandvalira", "cerler", "astun-candanchu")}


FORMIGAL = Estacion(
    id="formigal-panticosa",
    nombre="Formigal-Panticosa",
    pais="ES", region="Huesca / Pirineo aragonés",
    zona_horaria="Europe/Madrid",
    fuente="OpenStreetMap (remontes) + IGN MDT05 (altitud) + Wikipedia (valles)",
    nota=("Cinco valles (Sextas · Tres Hombres, Izas-Sarrios, Anayet, Portalet "
          "y Panticosa) con tres cotas cada uno: estaciones de remonte reales "
          "con su altura medida sobre el MDT05. El reparto de remontes por valle "
          "es de COTA (construccion/estacion_formigal.py → SECTOR_DE). Fase 1: "
          "sólo previsión; sin mini mundo ni plan del día."),
    puntos=_FORMIGAL_PUNTOS,
    sectores=_FORMIGAL_SECTORES,
)

SIERRA_NEVADA = Estacion(
    id="sierra-nevada",
    nombre="Sierra Nevada",
    pais="ES", region="Granada / Sistema Penibético",
    zona_horaria="Europe/Madrid",
    fuente="OpenStreetMap (remontes) + IGN MDT05 (altitud) + sierranevada.es (zonas)",
    nota=("Cinco sectores con tres cotas cada uno: estaciones de remonte reales "
          "con su altura medida sobre el MDT05. Los sectores son las zonas del "
          "parte de la estación, con Parador y Río juntas "
          "(construccion/estacion_sierra_nevada.py)."),
    puntos=_NEVADA_PUNTOS,
    sectores=_NEVADA_SECTORES,
)

GRANDVALIRA = Estacion(
    id="grandvalira",
    nombre="Grandvalira",
    pais="AD", region="Andorra",
    zona_horaria="Europe/Andorra",
    fuente="OpenStreetMap (remontes) + IGN MDT05 (altitud) + grandvalira.com (sectores)",
    nota=("Seis sectores con tres cotas cada uno: estaciones de remonte reales "
          "con su altura medida sobre el MDT05. Los sectores son los del parte "
          "de la estación, con Peretol dentro de Soldeu "
          "(construccion/estacion_nueva.py)."),
    puntos=_NUEVAS["grandvalira"][0],
    sectores=_NUEVAS["grandvalira"][1],
)

CERLER = Estacion(
    id="cerler", nombre="Cerler",
    pais="ES", region="Huesca / Valle de Benasque",
    zona_horaria="Europe/Madrid",
    fuente="OpenStreetMap (remontes) + IGN MDT05 (altitud)",
    nota=("Sectores con tres cotas cada uno: estaciones de remonte reales con su "
          "altura medida sobre el MDT05 (construccion/estacion_nueva.py)."),
    puntos=_NUEVAS["cerler"][0], sectores=_NUEVAS["cerler"][1],
)

# Una sola estación en COTA: forfait común y autobús lanzadera. Ningún remonte
# las une (la telecabina de OSM, way/1387991144, está sólo proyectada).
ASTUN_CANDANCHU = Estacion(
    id="astun-candanchu", nombre="Astún-Candanchú",
    pais="ES", region="Huesca / Valle del Aragón",
    zona_horaria="Europe/Madrid",
    fuente="OpenStreetMap (remontes) + IGN MDT05 (altitud)",
    nota=("Cuatro sectores con tres cotas cada uno, dos en Candanchú y dos en "
          "Astún: estaciones de remonte reales con su altura medida sobre el "
          "MDT05. Los sectores son de COTA (construccion/estacion_nueva.py)."),
    puntos=_NUEVAS["astun-candanchu"][0], sectores=_NUEVAS["astun-candanchu"][1],
)


def catalogo() -> dict[str, Estacion]:
    baq_puntos = _baqueira_desde_panorama()
    baqueira = Estacion(
        id="baqueira-beret", nombre="Baqueira Beret",
        pais="ES", region="Val d'Aran / Pirineo catalán",
        zona_horaria="Europe/Madrid",
        fuente="OpenStreetMap (geometría) + IGN MDT05 (altitud)",
        nota=("Única estación con altitudes verificadas: las 12 cotas son "
              "estaciones de remonte reales con su altura medida sobre el "
              "MDT05."),
        puntos=baq_puntos,
    )
    return {e.id: e for e in (baqueira, FORMIGAL, SIERRA_NEVADA, GRANDVALIRA,
                                CERLER, ASTUN_CANDANCHU) if e.puntos}


def puntos_verificacion() -> tuple[Punto, ...]:
    """Termómetros de la XEMA del entorno, como puntos de previsión.

    No son una estación de esquí y no salen en `catalogo()`: están para que
    cada ingesta guarde también lo que dice cada modelo JUSTO donde hay
    observación, y la previsión publicada se pueda verificar después
    (`pipeline/archiva_verificacion.py`). No encarecen la descarga: caen
    dentro del recorte del GFS y el IFS e ICON-EU bajan el campo entero.
    Altitud: la del catálogo de la XEMA, la misma de todas las validaciones.
    """
    from medicion.obs_xema import ESTACIONES       # tardío: medicion → cota
    return tuple(
        Punto(f"xema-{codigo}", f"XEMA {codigo} · {e['nombre']}",
              e["lat"], e["lon"], float(e["alt"]), "verificacion", "media",
              "catálogo XEMA (Meteocat)", "catálogo XEMA (Meteocat)")
        for codigo, e in ESTACIONES.items() if e["estado"] != "desmantelada")


def puntos_aemet() -> tuple[Punto, ...]:
    """Las estaciones de AEMET de Sierra Nevada (cota/aemet.py), para verificar.

    Aparte de `puntos_verificacion` a propósito: el archivo de la XEMA y todo
    lo que lo lee mide el acierto en el Pirineo (`pipeline/aemet.py`).
    """
    from . import aemet as A
    return tuple(Punto(f"aemet-{c}", f"AEMET {c} · {e['nombre']}", e["lat"], e["lon"],
                       float(e["alt"]), "verificacion", "alta",
                       "ficha de la estación (AEMET)", "ficha de la estación (AEMET)")
                 for c, e in A.ESTACIONES.items())


def puntos_comparacion() -> tuple[Punto, ...]:
    """Puntos donde un servicio meteorológico publica su propia predicción,
    para calcular COTA en el mismo sitio y enseñarlas juntas.

    Hoy uno: el de la predicción municipal de Meteocat para Naut Aran
    (`cota/meteocat.py`). Como los de verificación, no es una estación de
    esquí y no sale en `catalogo()`.
    """
    from . import meteocat as M
    return (Punto(f"meteocat-{M.MUNICIPIO}", f"Meteocat · {M.NOMBRE_MUNICIPIO}",
                  M.LAT, M.LON, M.ALTITUD_M, "comparacion", "base",
                  "Meteocat /referencia/v1/municipis", "IGN MDT05 en ese punto"),)

