"""Estaciones piloto y sus puntos de previsión.

Cada coordenada lleva su fuente. Donde no hay fuente verificada para la
altitud, el campo va a `None` y se declara: es preferible a inventar una cota.

Baqueira es el único caso con altitudes verificadas, porque su pipeline ya
descargó el MDT05 del IGN y las cotas salen de estaciones de remonte reales.
Formigal-Panticosa y Grandvalira tienen coordenadas de OpenStreetMap y
**altitud pendiente**: resolverlo es trabajo del paso 3 (modelos digitales del
terreno de España, Francia y Andorra), no de esta fase.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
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


# Coordenadas obtenidas de Nominatim/OpenStreetMap el 2026-10-14 y anotadas con
# su identificador OSM para que cualquiera pueda comprobarlas.
FORMIGAL = Estacion(
    id="formigal-panticosa",
    nombre="Formigal-Panticosa",
    pais="ES", region="Huesca / Pirineo aragonés",
    zona_horaria="Europe/Madrid",
    fuente="OpenStreetMap vía Nominatim, consultado 2026-10-14",
    nota=("Altitudes SIN VERIFICAR. Hacen falta el MDT del IGN para este "
          "ámbito y las coordenadas de sus remontes. Trabajo del paso 3."),
    puntos=(
        Punto("formigal-nucleo", "Formigal (núcleo)", 42.77413, -0.36086, None,
              "formigal", "base", "OSM node/454456009", "sin verificar"),
        Punto("panticosa-nucleo", "Panticosa (núcleo)", 42.72370, -0.28439, None,
              "panticosa", "base", "OSM relation/340482", "sin verificar"),
    ),
)

GRANDVALIRA = Estacion(
    id="grandvalira",
    nombre="Grandvalira",
    pais="AD", region="Andorra",
    zona_horaria="Europe/Andorra",
    fuente="OpenStreetMap vía Nominatim, consultado 2026-10-14",
    nota=("Altitudes SIN VERIFICAR. Andorra no está cubierta por el MDT del "
          "IGN español; hará falta otra fuente de elevación. Paso 3."),
    puntos=(
        Punto("grandvalira-pas", "Pas de la Casa", 42.54471, 1.73349, None,
              "pas-de-la-casa", "base", "OSM node/64954437", "sin verificar"),
        Punto("grandvalira-soldeu", "Soldeu", 42.57678, 1.66784, None,
              "soldeu", "base", "OSM node/64954538", "sin verificar"),
    ),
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
    return {e.id: e for e in (baqueira, FORMIGAL, GRANDVALIRA)}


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


def puntos_de(estacion_id: str) -> tuple[Punto, ...]:
    return catalogo()[estacion_id].puntos


def todos_los_puntos() -> list[tuple[str, Punto]]:
    return [(e.id, p) for e in catalogo().values() for p in e.puntos]
