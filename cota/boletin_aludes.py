"""El boletín de peligro de aludes del Pirineo aragonés (AEMET y Gobierno de
Aragón): lector, sin red.

De dónde sale. AEMET y Protección Civil del Gobierno de Aragón hacen un solo
boletín. AEMET lo cuelga en PDF, donde las zonas sólo están pintadas en un
mapa; el servidor de aludes.aragon.es publica el mismo boletín en CAAMLv6, el
formato de los servicios europeos de aludes (EAWS), con cada zona por su
identificador. Aquí se lee el CAAMLv6. Comprobación de que son el mismo y qué
zona toca a cada valle: docs/TRAVESIA.md → «Boletín de aludes del Pirineo
aragonés».

Es información de seguridad, así que aquí no se deduce nada:
  - Un grado que no se entiende deja su zona «ilegible», nunca un grado vecino
    ni el del día anterior.
  - Una zona que el boletín no nombra no aparece.
  - El identificador y el nombre tienen que casar con los polígonos que usa
    COTA (la temporada 2025-26 había 15 zonas; la 2026-27 hay 20). Si no
    casan, la zona queda ilegible.
  - La vigencia la decide la web al pintar, con la hora de quien mira: este
    fichero se escribe pocas veces al día y el boletín caduca entre medias.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone

URL = "https://static-aludes.aragon.es/bulletins/latest/ES-AR_es_CAAMLv6.json"
FUENTE = "AEMET y Gobierno de Aragón"
PREFIJO = "ES-AR-"

# Escala europea de peligro de aludes, con los nombres de CAAMLv6.
GRADOS = {"low": 1, "moderate": 2, "considerable": 3, "high": 4, "very_high": 5}
SIN_GRADO = {"no_snow": "sin nieve", "no_rating": "sin valorar"}
# El boletín puede dar un grado para la primera parte del periodo y otro para
# la segunda (en primavera, casi todos los días).
PERIODOS = {"all_day": "todo", "earlier": "primero", "later": "despues"}
FRASE_MAX = 280


class Ilegible(ValueError):
    """Lo que ha llegado no es el boletín que COTA sabe leer."""


def _utc(valor) -> str:
    t = datetime.fromisoformat(str(valor).replace("Z", "+00:00"))
    if t.tzinfo is None:
        raise Ilegible(f"hora sin zona horaria: {valor!r}")
    return t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _llano(nombre: str) -> str:
    """Para comparar nombres sin que cuenten espacios ni guiones."""
    return re.sub(r"[\W_]+", "", str(nombre)).lower()


def limpia_nombre(nombre: str) -> str:
    return re.sub(r"\s+", " ", str(nombre)).strip()


def _altitud(valor):
    """Metros, o «bosque» (el límite del bosque, que CAAMLv6 admite)."""
    if valor is None:
        return None
    if valor == "treeline":
        return "bosque"
    texto = str(valor).strip()
    if not re.fullmatch(r"\d{3,4}", texto) or not 500 <= int(texto) <= 3500:
        raise Ilegible(f"altitud que no se entiende: {valor!r}")
    return int(texto)


def _grados(filas) -> list[dict]:
    """Los grados de una zona, de más a menos peligro dentro de cada parte del
    periodo."""
    if not isinstance(filas, list) or not filas:
        raise Ilegible("sin grados")
    fuera, vistos = [], set()
    for f in filas:
        valor = f.get("mainValue")
        if valor not in GRADOS and valor not in SIN_GRADO:
            raise Ilegible(f"grado que no se entiende: {valor!r}")
        periodo = PERIODOS.get(f.get("validTimePeriod") or "all_day")
        if periodo is None:
            raise Ilegible(f"periodo que no se entiende: {f.get('validTimePeriod')!r}")
        altitud = f.get("elevation") or {}
        desde, hasta = _altitud(altitud.get("lowerBound")), _altitud(altitud.get("upperBound"))
        if isinstance(desde, int) and isinstance(hasta, int) and desde >= hasta:
            raise Ilegible(f"altitudes al revés: {desde}-{hasta}")
        if (periodo, desde, hasta) in vistos:
            raise Ilegible("dos grados para la misma altitud y el mismo periodo")
        vistos.add((periodo, desde, hasta))
        fuera.append({"grado": GRADOS.get(valor), "motivo": SIN_GRADO.get(valor),
                      "desde": desde, "hasta": hasta, "periodo": periodo})
    orden = list(PERIODOS.values())
    return sorted(fuera, key=lambda g: (orden.index(g["periodo"]), -(g["grado"] or 0)))


def _frase(boletin: dict) -> str | None:
    """El titular de la actividad de aludes, tal cual, sin etiquetas."""
    actividad = boletin.get("avalancheActivity")
    texto = actividad.get("highlights") if isinstance(actividad, dict) else None
    if not isinstance(texto, str):
        return None
    texto = re.sub(r"\s+", " ", re.sub(r"<[^>]*>", " ", texto)).strip()
    if len(texto) > FRASE_MAX:
        texto = texto[:FRASE_MAX].rsplit(" ", 1)[0] + "…"
    return texto or None


def normaliza(caaml: dict, leido: str, nombres: dict[str, str]) -> dict:
    """Lo que lee la web. `nombres`: {identificador: nombre} de las zonas que
    COTA sabe situar en el mapa."""
    bloques = caaml.get("bulletins") if isinstance(caaml, dict) else None
    if not isinstance(bloques, list) or not bloques:
        raise Ilegible("no trae boletines")
    zonas: dict[str, dict] = {}
    for b in bloques:
        # Las horas y las zonas son la estructura: si fallan, no se sabe a
        # quién ni a cuándo se aplica nada, y no se publica ninguna zona.
        try:
            horas = {"emitido": _utc(b["publicationTime"]),
                     "desde": _utc(b["validTime"]["startTime"]),
                     "hasta": _utc(b["validTime"]["endTime"])}
            regiones = [(str(r["regionID"]), r.get("name")) for r in b["regions"]]
        except (KeyError, TypeError, AttributeError, ValueError) as e:
            raise Ilegible(f"horas o zonas que no se entienden: {e}") from e
        if horas["desde"] >= horas["hasta"]:
            raise Ilegible("la validez acaba antes de empezar")
        try:
            grados = _grados(b.get("dangerRatings"))
            con = [g["grado"] for g in grados if g["grado"]]
            lectura = {"grado_max": max(con) if con else None, "grados": grados, "frase": _frase(b)}
        except (Ilegible, AttributeError, TypeError) as e:
            lectura = {"ilegible": str(e)}
        for rid, nombre in regiones:
            if rid not in nombres:
                continue                       # de otro servicio, o zona nueva sin situar
            zona = {"nombre": limpia_nombre(nombres[rid]), **horas}
            if rid in zonas:
                zona["ilegible"] = "aparece dos veces en el boletín"
            elif nombre is not None and _llano(nombre) != _llano(nombres[rid]):
                zona["ilegible"] = f"el boletín la llama «{limpia_nombre(nombre)}»"
            else:
                zona.update(lectura)
            zonas[rid] = zona
    if not any("grados" in z for z in zonas.values()):
        raise Ilegible("ninguna zona conocida con grado")
    return {"estado": "ok", "fuente": FUENTE, "leido": leido,
            "emitido": max(z["emitido"] for z in zonas.values()),
            "zonas": dict(sorted(zonas.items()))}


def pendiente(motivo: str) -> dict:
    return {"estado": "pendiente", "fuente": FUENTE, "motivo": motivo}


def fallido(error: str, leido: str) -> dict:
    return {"estado": "error", "fuente": FUENTE, "leido": leido, "error": error}
