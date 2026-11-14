"""El parte oficial de Baqueira Beret: apertura de pistas, remontes, accesos y
aparcamientos, y lo que dicen sus cuatro sensores.

ESTADO: preparado, SIN CONECTAR. La fuente está en `cota/registro.py →
baqueira_parte` como pendiente: el aviso legal de la estación (§5) no da
licencia para reproducir su parte sin autorización expresa (D-05). Mientras
no esté aprobada, `pipeline/parte.py` no hace ninguna petición y la web dice
«sin datos». Lo que hay que hacer el día que llegue la autorización está en
`docs/PARTE.md`.

Qué publica la estación (leído en su web el 2026-10-27, como visitante):
  /bb-content/headless/spotlio/summary            totales de toda la estación
  /bb-content/headless/spotlio/<Zona>             Baqueira, Beret, Baciver,
                                                  Bonaigua: cada pista, remonte,
                                                  acceso y aparcamiento con su estado
  /bb-content/headless/meteo/sensor/<uuid>        un sensor por zona

Fuera de su web responde 200 a un navegador y 403 a cualquier otro
User-Agent (comprobado el 2026-11-14), sin CORS: un filtro de robots. No se
finge ser un navegador para saltárselo; hace falta que la autorización
incluya una vía de acceso (clave, IP permitida o el fichero que nos pasen).
Desde el 2026-11-14 su web enseña por sector «Parte de viento» (viento,
dirección, visibilidad) y «Parte de nieve» (tipo, espesor, nieve nueva,
relieve), y cada pista con su pisado; Baqueira tiene dos sensores (1800 y 2500).

Aquí sólo hay funciones puras: del JSON crudo de la estación al parte
normalizado que lee la web (`web/datos/parte.json`), con cada elemento
cruzado con su trazado de OpenStreetMap y los sensores filtrados. Las
pruebas (`tests/test_parte.py`) usan una muestra INVENTADA con la misma forma.
"""
from __future__ import annotations

import re
import unicodedata
from datetime import datetime, timezone

BASE = "https://www.baqueira.es/bb-content/headless"

# Zonas del parte → sectores de COTA (panorama.json → sectores).
ZONAS = {"Baqueira": "baqueira", "Beret": "beret", "Baciver": "baciver", "Bonaigua": "bonaigua"}

# Un sensor por zona, con el uuid que pide su web. El nombre es el que da la
# estación. La ALTITUD y la posición no las publica (sólo «Baqueira 1800» lo
# sugiere): hay que pedírselas para poder verificar el modelo contra ellos.
# Baqueira tiene dos, «1800» y «2500» (el segundo lo carga su web al pulsar
# «2500», visto el 2026-11-14): el primero de cada sector es el principal.
SENSORES = {
    "240d9920-da4d-11eb-b19b-6d4a576cf746": {"nombre": "Baqueira 1800", "sector": "baqueira", "cota": "base"},
    "ca2f6b00-db4e-11ec-8ebf-854f0aeacadc": {"nombre": "Baqueira 2500", "sector": "baqueira", "cota": "alta"},
    "a7a77350-722c-11ed-a14f-db76d78fe0ec": {"nombre": "Beret", "sector": "beret", "cota": None},
    "4bcafe10-722e-11ed-a14f-db76d78fe0ec": {"nombre": "Baciver", "sector": "baciver", "cota": None},
    "93737320-7dcc-11ec-8c26-dd3a7df2addb": {"nombre": "Bonaigua", "sector": "bonaigua", "cota": None},
}

GRUPOS = {"pistas": "pista", "remontes": "remonte", "accesos": "acceso", "parkings": "aparcamiento"}

# Estados del libro de marca, cap. 9. Lo que la estación no dice de forma
# reconocible es «sin datos»: no se infiere la disponibilidad.
ABIERTO, CERRADO, ESPERA, SIN_DATOS = "abierto", "cerrado", "espera", "sin_datos"
_ESTADOS = {
    "open": ABIERTO, "opened": ABIERTO, "abierto": ABIERTO, "abierta": ABIERTO,
    "close": CERRADO, "closed": CERRADO, "cerrado": CERRADO, "cerrada": CERRADO,
    "standby": ESPERA, "stand-by": ESPERA, "waiting": ESPERA, "wait": ESPERA,
    "delayed": ESPERA, "forecast": ESPERA, "scheduled": ESPERA, "pending": ESPERA,
}

# Dificultad de la estación → la de OSM que usa COTA (ui.js → DIF). OSM sigue
# en Europa la escala europea: novice verde, easy azul, intermediate roja,
# advanced negra (comprobado en Baqueira: «Pla de Baqueira Azul» es `easy`,
# Luis Arias `advanced`). La «doble negra» va a `expert`.
_DIFICULTAD = {
    "pista verde": "novice", "pista azul": "easy", "pista roja": "intermediate",
    "pista negra": "advanced", "pista doble negra": "expert", "itinerario": "freeride",
    "j": "nordic",                      # «Circuito de Fondo»
}

# Tipo de remonte por la sigla del nombre: es la que usan los planos de
# Baqueira (libro de marca, cap. 8). El `subtype` de la estación no sirve: da
# «cable_car» para los telesquís (TQ).
_SIGLAS = [("TSD", "telesilla desembragable"), ("TCD", "TCD"), ("TC", "telecabina"),
           ("TS", "telesilla"), ("TQ", "telesquí"), ("CT", "cinta")]

_PISADO = {"groomed": "pisada", "not-groomed": "sin pisar", "partially-groomed": "pisada en parte"}

# Lo que la estación escribe en inglés en sus campos de texto. Sin confirmar
# con ella: lo que no está aquí se publica tal cual, sin traducir.
_TIPO_NIEVE = {"powder": "polvo", "fresh": "reciente", "hard": "dura", "packed": "compactada",
               "spring": "primavera", "wet": "húmeda", "crust": "costra", "windblown": "venteada",
               "icy": "helada", "ice": "helada", "artificial": "producida"}
_VIENTO = {"calm": "calma", "light": "flojo", "moderate": "moderado", "strong": "fuerte",
           "very_strong": "muy fuerte", "very strong": "muy fuerte"}
# Visibilidad y relieve (cómo se distingue el terreno: luz plana o contraste).
# La estación sólo ha enseñado «TOTAL» hasta ahora (2026-11-14); los demás
# escalones son suposiciones y se publican tal cual si no están aquí.
_GRADO = {"total": "total", "good": "buena", "buena": "buena", "medium": "media", "media": "media",
          "regular": "media", "poor": "escasa", "low": "escasa", "escasa": "escasa", "reducida": "escasa",
          "none": "nula", "nula": "nula", "null": "nula"}

# Rangos físicos: fuera de ellos la lectura es un código de error del sensor
# (el 27-10-2026 Bonaigua daba −6.388,8 °C y 255 % de humedad).
RANGO = {"temperatura": (-40.0, 40.0), "humedad": (0.0, 100.0), "cm": (0.0, 1500.0)}

# Lecturas crudas que, si coinciden en dos sensores, delatan que no son dos
# medidas (el 27-10-2026 «Baqueira 1800» y «Beret» daban lo mismo en todo).
_HUELLA = ("temperature", "humidity", "lux", "rain", "wind_dir", "wind_speed", "rssi")


# ------------------------------------------------------------- utilidades
def norm(texto: str) -> str:
    """Nombre comparable: sin acentos, minúsculas, sin signos."""
    t = unicodedata.normalize("NFKD", texto or "").encode("ascii", "ignore").decode().lower()
    return " ".join(re.sub(r"[^a-z0-9 ]", " ", t).split())


def _num(v) -> float | None:
    if v is None or v == "":
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _en_rango(v: float | None, clave: str) -> float | None:
    lo, hi = RANGO[clave]
    return v if v is not None and lo <= v <= hi else None


def estado(valor) -> str:
    return _ESTADOS.get(str(valor or "").strip().lower(), SIN_DATOS)


def tipo_remonte(nombre: str) -> str:
    for sigla, tipo in _SIGLAS:
        if nombre.upper().startswith(sigla + " "):
            return tipo
    return "remonte"


def _distancia(a: str, b: str) -> int:
    """Levenshtein, para las grafías que cambian una letra (Cabirol/Cabrirol)."""
    if len(a) < len(b):
        a, b = b, a
    ant = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        act = [i]
        for j, cb in enumerate(b, 1):
            act.append(min(ant[j] + 1, act[j - 1] + 1, ant[j - 1] + (ca != cb)))
        ant = act
    return ant[-1]


# ------------------------------------------------------------------ cruce
def candidatos(nombre: str, tipo: str) -> list[str]:
    """Variantes del nombre que pueden estar en OSM. La estación numera
    («Muntanyó 1», «Muntanyó 2») donde OSM pone el nombre solo y «BIS»."""
    n = norm(nombre)
    if tipo == "remonte":
        return [n]
    m = re.fullmatch(r"(.*) ([12])", n)
    if not m:
        return [n]
    base, k = m.groups()
    return [n, base] if k == "1" else [n, f"{base} bis"]


def _sale(objetos: list[dict], sector: str, metodo: str) -> dict:
    # Un nombre puede estar en dos sectores (Ta Argulls): manda el suyo.
    mismos = [o for o in objetos if o["sector"] == sector]
    vistos = sorted({(o["nombre"], o["sector"]) for o in (mismos or objetos)})
    return {"osm": [{"nombre": n, "sector": s} for n, s in vistos], "metodo": metodo}


def _seguro(nombre: str, tipo: str, sector: str, por_nombre: dict, manual: dict) -> dict | None:
    """Primera pasada: lo que se cruza sin dudar."""
    clave = norm(nombre)
    if clave in manual:
        objetos = [o for n in manual[clave] for o in por_nombre.get(norm(n), [])]
        return _sale(objetos, sector, "manual") if manual[clave] else {"osm": [], "metodo": "sin_trazado"}
    for k, c in enumerate(candidatos(nombre, tipo)):
        if c in por_nombre:
            return _sale(por_nombre[c], sector, "exacto" if k == 0 else "variante")
    romanos = [o for n, l in por_nombre.items() for o in l
               if re.fullmatch(re.escape(clave) + r" (i|ii|iii|iv)", n)]
    return _sale(romanos, sector, "variante") if romanos else None


def _parecido(nombre: str, tipo: str, sector: str, libres: dict) -> dict | None:
    """Segunda pasada: una o dos letras de diferencia (Cabirol/Cabrirol), sólo
    contra trazados que nadie ha reclamado, del mismo sector, con los mismos
    números y, en remontes, la misma sigla. Sin esas condiciones «Lebre 2»
    acababa en «Lebre» y el TCD Cap del Port en el TS Cap del Port."""
    clave = norm(nombre)
    if len(clave) < 6:
        return None
    digitos = re.findall(r"\d+", clave)
    sigla = clave.split()[0]
    cerca = sorted((_distancia(clave, n), n) for n, l in libres.items()
                   if any(o["sector"] == sector for o in l)
                   and re.findall(r"\d+", n) == digitos
                   and (tipo != "remonte" or n.split()[0] == sigla))
    if cerca and cerca[0][0] <= 2 and (len(cerca) == 1 or cerca[1][0] > cerca[0][0]):
        return _sale(libres[cerca[0][1]], sector, "parecido")
    return None


def cruza_grupo(elementos: list[dict], tipo: str, osm: list[dict], manual: dict) -> list[dict]:
    """Trazados de OSM de cada elemento del parte de un tipo.

    elementos: [{"nombre", "sector"}] del parte, en su orden.
    osm: [{"nombre", "sector"}] del inventario de COTA (pistas o remontes).
    manual: excepciones comprobadas a mano (`datos_internos/cruce_parte.json`),
    por nombre normalizado: lista de nombres OSM, o [] si no tiene trazado.

    Orden: excepción manual; nombre igual (mejor en el mismo sector); variante
    numerada («Muntanyó 2» = «Muntanyó BIS»); el nombre con números romanos
    (TC Baqueira = TC Baqueira I y II); y, en una segunda pasada, una o dos
    letras de diferencia. Si nada encaja, «sin cruzar»: el elemento sale en la
    lista y cuenta en los totales, pero no se dibuja ni entra en el plan.
    """
    por_nombre: dict[str, list[dict]] = {}
    for o in osm:
        por_nombre.setdefault(norm(o["nombre"]), []).append(o)
    salida = [_seguro(e["nombre"], tipo, e["sector"], por_nombre, manual) for e in elementos]
    usados = {norm(o["nombre"]) for r in salida if r for o in r["osm"]}
    libres = {n: l for n, l in por_nombre.items() if n not in usados}
    for k, e in enumerate(elementos):
        if salida[k] is None:
            salida[k] = (_parecido(e["nombre"], tipo, e["sector"], libres)
                         or {"osm": [], "metodo": "sin_cruzar"})
            for o in salida[k]["osm"]:
                libres.pop(norm(o["nombre"]), None)
    return salida


# --------------------------------------------------------------- sensores
def sensores(crudos: dict[str, dict]) -> dict[str, dict]:
    """Lo que se puede publicar de cada sensor, por sector, con sus avisos.
    Devuelve {sector: [sensor, …]}: Baqueira tiene dos (1800 y 2500).

    Se publican los campos que la estación enseña en su web (los
    `spotlio_*`, el viento en palabras, la visibilidad y la nieve). Las
    lecturas crudas del aparato sólo se usan para detectar fallos: fuera de
    rango o idénticas a las de otro sensor. Qué es cada campo y de dónde sale
    hay que confirmarlo con la estación (docs/PARTE.md).
    """
    huellas: dict[tuple, list[str]] = {}
    for uuid, c in crudos.items():
        s = c.get("sensor") or {}
        huellas.setdefault(tuple(str(s.get(k)) for k in _HUELLA), []).append(uuid)
    salida = {}
    for uuid, c in crudos.items():
        meta = SENSORES.get(uuid)
        s = c.get("sensor") or {}
        if not meta or not s:
            continue
        avisos = []
        t_cruda = _num(s.get("temperature"))
        if t_cruda is not None and _en_rango(t_cruda, "temperatura") is None:
            avisos.append(f"temperatura del aparato fuera de rango ({t_cruda:g} °C)")
        h_cruda = _num(s.get("humidity"))
        if h_cruda is not None and _en_rango(h_cruda, "humedad") is None:
            avisos.append(f"humedad del aparato fuera de rango ({h_cruda:g} %)")
        gemelos = [SENSORES[u]["nombre"] for u in huellas[tuple(str(s.get(k)) for k in _HUELLA)]
                   if u != uuid and u in SENSORES]
        if gemelos:
            avisos.append(f"lecturas del aparato idénticas a las de {', '.join(gemelos)}")
        tipo = str(s.get("snowType") or "").strip().lower()
        viento = str(s.get("wind_intensity") or "").strip().lower()
        grado = lambda k: (_GRADO.get(str(s.get(k)).strip().lower(), str(s.get(k)).strip().lower())
                           if s.get(k) else None)
        riesgo = _num(s.get("avalancheRisk"))
        cuando = _num(s.get("last_update"))
        salida.setdefault(meta["sector"], []).append({
            "sensor": meta["nombre"],
            "cota": meta.get("cota"),
            "actualizado": _iso(cuando) if cuando else None,
            # Lo que enseña la web de la estación (origen por confirmar).
            "temperatura": _en_rango(_num(s.get("spotlio_temperature")), "temperatura"),
            "humedad": _en_rango(_num(s.get("spotlio_humidity")), "humedad"),
            "viento": _VIENTO.get(viento),
            "viento_dir": (s.get("spotlio_wind_dir") or None),
            "visibilidad": grado("visibility"),
            "relieve": grado("relief"),
            "nieve": {
                "espesor_cm": _en_rango(_num(s.get("snowThickness")), "cm"),
                "base_cm": _en_rango(_num(s.get("snowBaseThickness")), "cm"),
                "nueva_cm": _en_rango(_num(s.get("snowNew")), "cm"),
                "tipo": _TIPO_NIEVE.get(tipo, tipo or None),
            },
            # 0 es «sin dato» (fuera de temporada); la escala europea va de 1 a 5.
            "riesgo_aludes": int(riesgo) if riesgo and 1 <= riesgo <= 5 else None,
            "avisos": avisos,
            # Con fallos en el aparato, sus cifras no sirven para verificar.
            "apto_verificacion": not avisos,
        })
    # Por sector, en el orden de SENSORES: el primero es el principal.
    orden = {u: i for i, u in enumerate(SENSORES)}
    for lista in salida.values():
        lista.sort(key=lambda x: orden[next(u for u, m in SENSORES.items() if m["nombre"] == x["sensor"])])
    return salida


def _iso(segundos: float) -> str:
    return datetime.fromtimestamp(segundos, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# -------------------------------------------------------------- normaliza
def normaliza(crudo: dict, inventario: dict, manual: dict, consultado_en: str) -> dict:
    """Del parte crudo al que lee la web.

    crudo: {"summary": …, "zonas": {"Baqueira": …}, "sensores": {uuid: …}}
    inventario: {"pistas": [{"nombre","sector"}], "remontes": [...]} de OSM.
    manual: `datos_internos/cruce_parte.json`.
    """
    elementos, cruce = [], {"pistas": {}, "remontes": {}}
    sectores = {}
    for zona, cuerpo in (crudo.get("zonas") or {}).items():
        sector = ZONAS.get(zona)
        if not sector:
            continue
        grupos = (cuerpo or {}).get("groups") or {}
        cuenta = {}
        for grupo, tipo in GRUPOS.items():
            items = (grupos.get(grupo) or {}).get("items") or []
            est = [estado(it.get("status")) for it in items]
            cuenta[grupo] = {"abiertos": est.count(ABIERTO), "total": len(items)}
            if grupo == "pistas":
                # Pisadas entre las abiertas: lo que de verdad se esquía acondicionado.
                cuenta[grupo]["pisadas"] = sum(1 for it, e in zip(items, est)
                                               if e == ABIERTO and it.get("tread") == "groomed")
            for it, e in zip(items, est):
                el = {"id": it.get("id"), "tipo": tipo, "nombre": it.get("name") or "",
                      "sector": sector, "estado": e}
                if e == SIN_DATOS and it.get("status"):
                    el["estado_fuente"] = str(it.get("status"))
                if tipo == "pista":
                    sub = norm(it.get("subtype") or "")
                    el["dificultad"] = _DIFICULTAD.get(sub)
                    el["dificultad_fuente"] = it.get("subtype")
                    el["pisado"] = _PISADO.get(it.get("tread") or "")
                elif tipo == "remonte":
                    el["clase"] = tipo_remonte(el["nombre"])
                elif tipo == "acceso":
                    el["cadenas"] = bool(it.get("chains"))
                if tipo == "aparcamiento":
                    el["entrada"] = (manual.get("aparcamientos") or {}).get(norm(el["nombre"]))
                elementos.append(el)
        sectores[sector] = {"pistas": cuenta["pistas"], "remontes": cuenta["remontes"],
                            "accesos": cuenta["accesos"], "aparcamientos": cuenta["parkings"]}

    for grupo, tipo in (("pistas", "pista"), ("remontes", "remonte")):
        lista = [e for e in elementos if e["tipo"] == tipo]
        for e, c in zip(lista, cruza_grupo(lista, tipo, inventario[grupo], manual.get(grupo, {}))):
            e["osm"] = c["osm"]
            e["cruce"] = c["metodo"]
            metodos = cruce[grupo].setdefault("metodos", {})
            metodos[c["metodo"]] = metodos.get(c["metodo"], 0) + 1
        # Un trazado con dos elementos del parte («Ta Argulls 1» y «2» sobre
        # el mismo de OSM): la web lo da por abierto si lo está alguno.
        cuenta_osm: dict[tuple, int] = {}
        for e in lista:
            for o in e["osm"]:
                cuenta_osm[(o["nombre"], o["sector"])] = cuenta_osm.get((o["nombre"], o["sector"]), 0) + 1
        cruce[grupo]["compartidos"] = sorted(f"{n} ({s})" for (n, s), k in cuenta_osm.items() if k > 1)
        cruce[grupo]["sin_cruzar"] = sorted(e["nombre"] for e in lista if e["cruce"] == "sin_cruzar")

    tot = (crudo.get("summary") or {}).get("totals") or {}
    par = lambda k: ({"abiertos": _num(tot[k].get("open")), "total": _num(tot[k].get("total"))}
                     if isinstance(tot.get(k), dict) else None)
    sens = sensores(crudo.get("sensores") or {})
    for sector, lista in sens.items():
        # `sensor`: el principal (compatibilidad); `sensores`: todos los del sector.
        sectores.setdefault(sector, {})["sensor"] = lista[0]
        sectores[sector]["sensores"] = lista
    actualizados = sorted(s["actualizado"] for lista in sens.values() for s in lista if s["actualizado"])
    return {
        "estado": "ok",
        "consultado_en": consultado_en,
        # La hora que da la estación (la de su última sincronización).
        "actualizado_fuente": actualizados[-1] if actualizados else None,
        "cita": "Parte oficial de Baqueira Beret",
        "resumen": {"km": par("kilometros"), "km_pisados": par("kilometrosPisados"),
                    "pistas": par("pistas"), "remontes": par("remontes"),
                    "accesos": par("accesos"), "aparcamientos": par("parkings")},
        "sectores": sectores,
        "elementos": elementos,
        "cruce": cruce,
    }


def pendiente(motivo: str) -> dict:
    """Lo que se publica mientras no hay parte: la web lo dice tal cual."""
    return {"estado": "pendiente_autorizacion", "motivo": motivo, "elementos": [], "sectores": {}}


def fallido(error: str, consultado_en: str) -> dict:
    return {"estado": "error", "error": error, "consultado_en": consultado_en,
            "elementos": [], "sectores": {}}
