#!/usr/bin/env python3
"""Grafo de salidas y paradas para «Planifica tu travesía».

Quien planifica una travesía elige desde dónde sale (un aparcamiento o un
refugio) y por dónde pasa (refugio, collado, lago, cima). Este script saca
esas piezas de lo que ya está reseñado, sin trazar nada nuevo:

1. **Nudos**: los waypoints que camptocamp asocia a cada itinerario
   (`access` = salida, `hut` y similares = refugio, `pass` = collado,
   `lake`, `summit`), más los refugios de OpenStreetMap. Lo que es el mismo
   sitio (mismo id, o mismo tipo a menos de `MISMO_SITIO_M`) es un solo nudo.
   Los refugios traen plazas, web y teléfono de OSM; las cimas, el nombre con
   el que Travesía (travesia.json) enseña sus caras.
2. **Tramos**: cada trazado GPS se parte por los nudos que pasan a menos de
   `CERCA_M` de él y a su altitud (±`DZ_M`), en el orden en que aparecen a
   lo largo del trazado. Cada tramo lleva su perfil sobre el MDT05 (cada
   ~60 m), lo que sube y baja, las pendientes, la orientación dominante,
   puntos de sol con su horizonte real y la zona del boletín de aludes.
   El sentido del tramo es el del trazado GPS, que no dice nada de por dónde
   se sube: el navegador lo recorre en los dos sentidos.
3. **Sin trazado**: los itinerarios sin GPS no se pueden partir ni dibujar;
   quedan como un tramo sin geometría de su salida a su punto más alto, con
   el desnivel de la reseña.

Lo que NO hace: evaluar el riesgo de aludes, ni proponer rutas. El
navegador sólo encadena tramos que alguien ha reseñado.

Entradas: datos_internos/travesia_c2c.json (construccion/travesia_c2c.py),
web/datos/travesia_refugios.json, web/datos/travesia.json y el relieve
cache/dem/mosaico_travesia.npz.

Uso: [COTA_TRAVESIA=tena] .venv/bin/python -m construccion.travesia_grafo [destino.json]
     (por defecto travesia_grafo.json en la carpeta de la zona; Val d'Aran,
     web/datos/)
"""
import json
import math
import sys
from pathlib import Path

from construccion.solar import Terreno
from construccion.travesia import MOSAICO, media_circular, zona_de, zonas_bpa
from construccion.travesia_c2c import _simplifica
from construccion.travesia_zona import Z
from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
C2C = Z["c2c"]
REFUGIOS = Z["web"] / "travesia_refugios.json"
TRAVESIA = Z["web"] / "travesia.json"
DESTINO = Z["web"] / "travesia_grafo.json"

# Tipos de waypoint de camptocamp → tipo de nudo. Los demás no son paradas.
TIPOS = {"access": "salida", "hut": "refugio", "shelter": "refugio", "bivouac": "refugio",
         "gite": "refugio", "pass": "collado", "summit": "cima", "lake": "lago"}
# Cuando dos paradas candidatas quedan demasiado juntas, se queda la de más
# prioridad: el refugio es donde se para; un extremo sin nombre, lo último.
PRIORIDAD = {"refugio": 5, "cima": 4, "collado": 3, "salida": 3, "lago": 2, "extremo": 0}

MISMO_SITIO_M = 150     # dos waypoints del mismo tipo a menos de esto son el mismo sitio
CERCA_M = 150           # un nudo a menos de esto del trazado es una parada de ese trazado
DZ_M = 80               # … si además el trazado pasa a su altitud (no por debajo de la cima)
EXTREMO_M = 500         # el principio y el final del trazado se pegan a un nudo a esta distancia…
DZ_EXTREMO_M = 60       # … y a esta diferencia de altitud (el GPS suele arrancar en el aparcamiento
                        # de verdad, unos cientos de metros del punto de la reseña)
SEPARACION_M = 150      # menos que esto a lo largo del trazado no es otro tramo
RECORTE_M = 600         # un extremo sin nudo a menos de esto de una parada se recorta
N_SOL_M = 600           # un punto de sol por cada tanto de tramo (de 2 a 6)
AZIMUTES = 36           # horizonte cada 10°: el navegador interpola (travesia.js → horizonteEn)
PASO_M = 20             # densificado del trazado para medir posiciones
PASO_PERFIL_M = 60
TOLERANCIA_M = 12       # simplificación de la geometría que se publica


def metros(a, b):
    """Distancia en metros entre dos (lat, lon), en plano local."""
    return math.hypot((b[0] - a[0]) * 111320, (b[1] - a[1]) * 111320 * math.cos(math.radians(a[0])))


# ------------------------------------------------------------------ nudos

def nudos_de(rutas, refugios_osm, cimas_travesia):
    """Los nudos del grafo y, para cada waypoint de camptocamp, a qué nudo va
    (`por_c2c`). Orden estable: por tipo y por id, nunca por un `set`."""
    crudos = []
    for r in rutas:
        for p in r.get("puntos") or []:
            tipo = TIPOS.get(p.get("tipo"))
            if tipo:
                crudos.append({"id": f"c2c-{p['id']}", "c2c": p["id"], "tipo": tipo, "nombre": p.get("nombre"),
                               "z": p.get("z"), "lat": p["lat"], "lon": p["lon"]})
    for o in refugios_osm:
        if o.get("lat") is None:
            continue
        crudos.append({"id": "osm-" + o["id"].replace("/", "-"), "osm": o, "tipo": "refugio",
                       "nombre": o.get("nombre"), "z": o.get("ele"), "lat": o["lat"], "lon": o["lon"]})
    # camptocamp primero (es quien asocia los itinerarios), OSM después.
    crudos.sort(key=lambda n: (0 if "c2c" in n else 1, n["tipo"], str(n.get("c2c") or n["id"])))

    nudos, por_c2c, por_id = [], {}, {}
    for c in crudos:
        if c["id"] in por_id:
            destino = por_id[c["id"]]
        else:
            destino = next((n for n in nudos if n["tipo"] == c["tipo"]
                            and metros((n["lat"], n["lon"]), (c["lat"], c["lon"])) < MISMO_SITIO_M), None)
        if destino is None:
            destino = {k: c[k] for k in ("id", "tipo", "nombre", "z", "lat", "lon")}
            destino["c2c"] = []
            nudos.append(destino)
        por_id[c["id"]] = destino
        if "c2c" in c:
            if c["c2c"] not in destino["c2c"]:
                destino["c2c"].append(c["c2c"])
            por_c2c[c["c2c"]] = destino
        if not destino.get("nombre") and c.get("nombre"):
            destino["nombre"] = c["nombre"]
        if destino.get("z") is None and c.get("z") is not None:
            destino["z"] = c["z"]
        if "osm" in c and "refugio" not in destino:
            o = c["osm"]
            destino["refugio"] = {"tipo_osm": o.get("tipo"), "plazas": o.get("plazas"), "web": o.get("web"),
                                  "telefono": o.get("telefono"), "osm": o.get("osm")}
    for n in nudos:
        if n["tipo"] == "cima":
            cerca = [c for c in cimas_travesia if metros((n["lat"], n["lon"]), (c["lat"], c["lon"])) < 200]
            if cerca:
                n["cima_travesia"] = min(cerca, key=lambda c: metros((n["lat"], n["lon"]), (c["lat"], c["lon"])))["nombre"]
    return nudos, por_c2c


# ------------------------------------------------------------------ trazados

def densifica(linea):
    """Puntos cada ~PASO_M con su distancia acumulada: [(lat, lon, d)]."""
    fuera = [(linea[0][0], linea[0][1], 0.0)]
    for a, b in zip(linea, linea[1:]):
        d = metros(a, b)
        k = max(1, int(d // PASO_M))
        for i in range(1, k + 1):
            fuera.append((a[0] + (b[0] - a[0]) * i / k, a[1] + (b[1] - a[1]) * i / k, fuera[-1][2] + d / k))
    return fuera


def _mas_cercano(densos, lat, lon):
    i = min(range(len(densos)), key=lambda j: metros((densos[j][0], densos[j][1]), (lat, lon)))
    return i, metros((densos[i][0], densos[i][1]), (lat, lon))


def paradas_en(densos, nudos, altura, propios=()):
    """Las paradas de un trazado densificado, en orden: [(índice, nudo)].

    Un nudo es parada si el trazado pasa a menos de CERCA_M y a su altitud
    (±DZ_M). Los extremos del trazado se pegan al nudo más cercano a menos de
    EXTREMO_M; si no hay ninguno, son un extremo sin nombre (None). Entre dos
    paradas hay al menos SEPARACION_M de trazado: si no, se queda la de más
    prioridad. `propios` son los nudos que la reseña asocia: para ellos la
    altitud no se exige (camptocamp ya dice que el itinerario pasa por ahí)."""
    lats = [p[0] for p in densos]
    lons = [p[1] for p in densos]
    margen = CERCA_M / 111320 * 1.5
    caja = (min(lats) - margen, max(lats) + margen, min(lons) - margen * 1.4, max(lons) + margen * 1.4)
    propios = {id(n) for n in propios}

    candidatos = []
    for n in nudos:
        if n["tipo"] == "extremo":
            continue                     # sin nombre: sólo une finales de trazado, no es una parada
        if not (caja[0] <= n["lat"] <= caja[1] and caja[2] <= n["lon"] <= caja[3]):
            continue
        i, d = _mas_cercano(densos, n["lat"], n["lon"])
        if d > CERCA_M:
            continue
        if id(n) not in propios:
            zt = altura(densos[i][0], densos[i][1])
            zn = n.get("z") if n.get("z") is not None else altura(n["lat"], n["lon"])
            if zt is None or zn is None or abs(zt - zn) > DZ_M:
                continue
        candidatos.append((i, n))

    def extremo(i):
        cerca = []
        zt = altura(densos[i][0], densos[i][1])
        for n in nudos:
            d = metros((densos[i][0], densos[i][1]), (n["lat"], n["lon"]))
            if d >= EXTREMO_M:
                continue
            if d >= CERCA_M and (zt is None or n.get("z") is None or abs(zt - n["z"]) > DZ_EXTREMO_M):
                continue
            cerca.append((d, -PRIORIDAD[n["tipo"]], n["id"], n))
        return min(cerca)[3] if cerca else None

    ultimo = len(densos) - 1
    elegidos = [(0, extremo(0)), (ultimo, extremo(ultimo))]
    for i, n in sorted(candidatos, key=lambda c: (-PRIORIDAD[c[1]["tipo"]], c[0], c[1]["id"])):
        if any(m is n and abs(densos[i][2] - densos[j][2]) < 3 * SEPARACION_M for j, m in elegidos):
            continue                     # el mismo nudo, otra vez al lado
        if all(abs(densos[i][2] - densos[j][2]) >= SEPARACION_M for j, _ in elegidos):
            elegidos.append((i, n))
    elegidos.sort(key=lambda e: e[0])
    # Un extremo sin nudo pegado a una parada no es un tramo: el trazado
    # empieza unos metros antes del aparcamiento o acaba unos metros después.
    sin_nombre = lambda n: n is None or n["tipo"] == "extremo"
    if len(elegidos) > 2 and sin_nombre(elegidos[0][1]) and densos[elegidos[1][0]][2] < RECORTE_M:
        elegidos.pop(0)
    if len(elegidos) > 2 and sin_nombre(elegidos[-1][1]) and \
            densos[-1][2] - densos[elegidos[-2][0]][2] < RECORTE_M:
        elegidos.pop()
    return elegidos


def perfil_tramo(t, puntos):
    """Perfil de un tramo en su sentido: [[m, z, pendiente]] cada ~60 m,
    metros de subida y de bajada, pendientes, orientación y puntos de sol."""
    muestras, dist, previo = [], 0.0, None
    for lat, lon, _ in puntos:
        if previo is not None:
            dist += metros(previo, (lat, lon))
        previo = (lat, lon)
        if muestras and dist - muestras[-1][0] < PASO_PERFIL_M and (lat, lon) != puntos[-1][:2]:
            continue
        z = t.altura(lat, lon)
        if z is None:
            return None                  # se sale del relieve descargado
        pe, ori = t.pendiente_orientacion(lat, lon)
        if math.isnan(pe):
            continue                     # junto a la frontera (Valle de Tena): sin pendiente
        muestras.append((dist, z, pe, ori, lat, lon))
    if len(muestras) < 2:
        return None
    sube = sum(max(0.0, b[1] - a[1]) for a, b in zip(muestras, muestras[1:]))
    baja = sum(max(0.0, a[1] - b[1]) for a, b in zip(muestras, muestras[1:]))
    pend = [m[2] for m in muestras]
    inclinadas = [m[3] for m in muestras if m[2] >= 15]
    n_sol = max(2, min(6, round(dist / N_SOL_M)))
    sol = []
    for j in range(n_sol):
        objetivo = dist * (j + 0.5) / n_sol
        m = min(muestras, key=lambda x: abs(x[0] - objetivo))
        sol.append({"lat": round(m[4], 5), "lon": round(m[5], 5), "z": round(m[1]), "pend": round(m[2], 1),
                    "ori": round(m[3]), "m": round(m[0]),
                    "horizonte": [round(a) for a in t.horizonte(m[4], m[5], AZIMUTES)]})
    return {"perfil": [[round(m[0]), round(m[1]), round(m[2])] for m in muestras],
            "largo_m": round(dist), "sube_m": round(sube), "baja_m": round(baja),
            "pct_30": round(100 * sum(1 for v in pend if v >= 30) / len(pend)),
            "pct_35": round(100 * sum(1 for v in pend if v >= 35) / len(pend)),
            "orientacion": round(media_circular(inclinadas)) if len(inclinadas) >= 3 else None,
            "sol": sol}


def _geometria(puntos):
    lonlat = [(p[1], p[0]) for p in puntos]
    return [[round(lat, 5), round(lon, 5)] for lon, lat in _simplifica(lonlat, TOLERANCIA_M)]


# ------------------------------------------------------------------ montaje

def _ficha(r):
    return {"ruta": r["id"], "titulo": r.get("titulo"), "cima_resena": r.get("cima"), "url": r.get("url"),
            "dificultad": r.get("dificultad"), "labande": r.get("labande")}


def construye(rutas, refugios_osm, cimas_travesia, t, zonas):
    nudos, por_c2c = nudos_de(rutas, refugios_osm, cimas_travesia)
    extremos = []                        # nudos sin nombre en los extremos de los trazados
    tramos, sin_trazado, vistos = [], [], set()
    inicios = {}                         # en cuántos trazados empieza o acaba cada nudo

    for r in rutas:
        propios = [por_c2c[p["id"]] for p in r.get("puntos") or [] if p["id"] in por_c2c]
        lineas = [l for l in r.get("lineas") or [] if len(l) >= 2]
        if not lineas:
            if propios:
                alto = max(propios, key=lambda n: (n.get("z") or 0))
                salidas = [n for n in propios if n["tipo"] == "salida"]
                sin_trazado.append({**_ficha(r), "desde": salidas[0]["id"] if salidas else None,
                                    "hasta": alto["id"], "desnivel": r.get("desnivel"),
                                    "pasa_por": [n["id"] for n in propios
                                                 if n is not alto and n["tipo"] != "salida"]})
            continue
        for k, linea in enumerate(lineas):
            clave = json.dumps(linea)
            if clave in vistos:
                continue
            vistos.add(clave)
            densos = densifica(linea)
            if densos[-1][2] < 2 * SEPARACION_M:
                continue
            todos = nudos + extremos
            paradas = paradas_en(densos, todos, t.altura, propios)
            # Extremos sin nudo: un nudo «extremo» sin nombre, compartido si
            # otro trazado acaba en el mismo sitio.
            for j, (i, n) in enumerate(paradas):
                if n is None:
                    lat, lon = densos[i][0], densos[i][1]
                    n = next((e for e in extremos if metros((e["lat"], e["lon"]), (lat, lon)) < MISMO_SITIO_M), None)
                    if n is None:
                        z = t.altura(lat, lon)
                        n = {"id": f"fin-{r['id']}-{k}-{j}", "tipo": "extremo", "nombre": None,
                             "z": round(z) if z is not None else None,
                             "lat": round(lat, 6), "lon": round(lon, 6), "c2c": []}
                        extremos.append(n)
                    paradas[j] = (i, n)
            for _, n in (paradas[0], paradas[-1]):
                inicios[n["id"]] = inicios.get(n["id"], 0) + 1
            for (i, a), (j, b) in zip(paradas, paradas[1:]):
                if a is b and densos[j][2] - densos[i][2] < 3 * SEPARACION_M:
                    continue
                trozo = densos[i:j + 1]
                pr = perfil_tramo(t, trozo)
                if pr is None:
                    continue
                alto = max(pr["sol"], key=lambda s: s["z"])
                tramos.append({"id": f"{r['id']}-{k}-{len([x for x in tramos if x['ruta'] == r['id']])}",
                               **_ficha(r), "desde": a["id"], "hasta": b["id"],
                               "linea": _geometria(trozo), **pr,
                               "zona_aludes": zona_de(zonas, alto["lat"], alto["lon"])})

    usados = {x for tr in tramos for x in (tr["desde"], tr["hasta"])} | \
             {x for s in sin_trazado for x in [s["desde"], s["hasta"], *s["pasa_por"]] if x}
    todos = [n for n in nudos + extremos if n["id"] in usados]
    for n in todos:
        n["tramos"] = sum(1 for tr in tramos if n["id"] in (tr["desde"], tr["hasta"]))
        # Un collado de carretera (Port de la Bonaigua) es donde empiezan los
        # trazados aunque camptocamp no lo llame acceso: la página lo ofrece
        # como salida si empiezan o acaban en él dos o más.
        n["extremo_de"] = inicios.get(n["id"], 0)
        if n.get("z") is not None:
            n["z"] = round(n["z"])
    return todos, tramos, sin_trazado


def main():
    destino = Path(sys.argv[1]) if len(sys.argv) > 1 else DESTINO
    c2c = json.loads(C2C.read_text())
    refugios = json.loads(REFUGIOS.read_text())["refugios"]
    travesia = json.loads(TRAVESIA.read_text())
    cimas = travesia["cimas"]
    nudos, tramos, sin_trazado = construye(c2c["rutas"], refugios, cimas, Terreno(MOSAICO), zonas_bpa())
    escribe_json(destino, {
        "fuente": "Itinerarios de camptocamp.org (CC BY-SA) y refugios de OpenStreetMap (ODbL); "
                  "perfil, pendientes y sol sobre el MDT05 del IGN (CC BY 4.0)",
        "licencia": "Lo derivado de camptocamp, CC BY-SA: cada tramo enlaza su reseña",
        "metodo": {"cerca_m": CERCA_M, "dz_m": DZ_M, "extremo_m": EXTREMO_M, "separacion_m": SEPARACION_M,
                   "mismo_sitio_m": MISMO_SITIO_M,
                   "nota": "Los tramos son trozos de itinerarios reseñados entre dos nudos. COTA no traza "
                           "rutas ni evalúa el peligro de aludes."},
        # El mismo relieve en planta que Travesía, para no cargar travesia.json.
        "mapa": {"caja": travesia["caja"], **{k: travesia["mapa"][k] for k in ("ancho", "alto", "relieve", "pendientes")}},
        "nudos": nudos, "tramos": tramos, "sin_trazado": sin_trazado,
    }, separators=(",", ":"))
    por_tipo = {}
    for n in nudos:
        por_tipo[n["tipo"]] = por_tipo.get(n["tipo"], 0) + 1
    print(f"{len(nudos)} nudos {por_tipo}, {len(tramos)} tramos con trazado, "
          f"{len(sin_trazado)} itinerarios sin trazado → {destino}")
    # Las salidas del buscador de Travesía salen de este grafo: se rehacen con él.
    if destino == DESTINO:
        from construccion import travesia_zonas
        travesia_zonas.main()
        if Z["boletin"] == "aemet":
            from construccion import travesia_aludes
            travesia_aludes.main()


if __name__ == "__main__":
    main()
