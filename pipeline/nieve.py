#!/usr/bin/env python3
"""Estado de la nieve por zona: lo que convierte datos en una decisión.

La pregunta del esquiador no es "¿cuántos W/m² hay?", es "¿dónde estará mejor
la nieve?". Este módulo junta las tres patas que ya tenemos:

  previsión mezclada (modelos.py) + sol y sombra reales (solar.py)
  + observación de referencia (obs_xema.py)

y estima, para cada zona y hora: cuánta energía recibe la nieve, si funde, si
rehiela por la noche, cuánto se ha degradado el polvo y si el viento la ha
trabajado. De ahí sale una categoría explicable.

El modelo de fusión es un índice de temperatura mejorado con radiación
(familia Hock 1999), el estándar en glaciología para este problema:

    fusión [mm equivalente de agua/h] = FT · T⁺ + FR · (1 − albedo) · R

- FT: factor de temperatura (mm/°C/h)
- FR: factor de radiación (mm·m²/W/h)
- albedo: 0,85 con nieve recién caída, decae hacia 0,5 al envejecer

PROCEDENCIA DE LOS DOS FACTORES, y conviene leerla porque lo que decía antes
este fichero era falso:

Se calibraban contra el espesor de nieve medido en Bonaigua (Z1), y
`--exportar` los reajustaba en cada ejecución con **16 días de una sola
estación**. Daba r = 0,815, que parecía excelente.

Medido contra SEIS estaciones y 109 días útiles
(`calibrar_multiestacion()`), **los MISMOS factores dan r = 0,387**. El
0,815 era un artefacto de 16 días en un único emplazamiento, no una medida
de calidad. Es el riesgo R-1.2 del roadmap, tal como estaba previsto.

Y hay una razón de fondo por la que esa calibración no puede funcionar: **el
espesor de nieve no es la fusión.**

  · Con CERO horas-grado positivas el manto ya pierde 0,98 cm/día por
    asentamiento. El deshielo fuerte sólo añade ~0,9 cm/día encima. Es decir,
    el asentamiento es del mismo tamaño que la señal que se quiere medir.
  · El agua de fusión **recongela dentro del manto** en vez de salir, así que
    puede fundir en superficie sin que el espesor baje.

Y la prueba más clara de que el espesor no sirve para calibrar esto:
**r ≈ 0,39 con CUALQUIER juego de factores.** Medido sobre los mismos 109
días, a resolución real de media hora:

    por defecto del fichero (0,300 / 0,00450)   r 0,380  sesgo +3,24  MAE 3,59
    ajuste de una estación  (0,150 / 0,00050)   r 0,387  sesgo +0,49  MAE 1,39
    ajuste de seis          (0,049 / 0,00000)   r 0,388  sesgo +0,01  MAE 1,02

Los factores mueven el SESGO, no la correlación. Es decir: el término de
fusión apenas explica la variación del espesor, se calibre como se calibre
—un 15 % de la varianza—, porque lo que domina el espesor es el
asentamiento. Ajustar contra espesor sólo ajusta un sesgo.

Ajustando contra las seis estaciones, además, el factor de radiación sale
EXACTAMENTE cero y el de temperatura se desploma a 0,049 mm/°C/h (la
literatura da 0,15-0,30). No es que el modelo sea malo: es que el espesor es
el observable equivocado. El correcto es el equivalente en agua (SWE), y la
XEMA no lo mide.

Por eso los factores quedan **FIJADOS y declarados como NO validados**, en los
valores que la versión anterior usaba de hecho, para no recategorizar la
estación entera por el camino. Elegirlos bien es decisión de producto (D-14),
no de este fichero.

Uso:
  .venv/bin/python -m pipeline.nieve              # calibración y validación
  .venv/bin/python -m pipeline.nieve --exportar   # web/datos/nieve_zonas.json

DESDE EL 2026-11-14 (v2) la producción ya no usa el índice de temperatura:
`exportar()` calcula el estado con el balance de energía en la superficie
(cota/balance_nieve.py) y el sol de cada ladera con las nubes previstas
descontadas. El índice y su calibración se quedan aquí para poder comparar
(medicion/transformacion_nieve.py los mide uno al lado del otro).
"""
import json
import math
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
from cota.escritura import escribe_json

RAIZ = Path(__file__).resolve().parent.parent
DIR_DATOS = RAIZ / "web" / "datos"
PILOTO = "baqueira-beret"

# FACTORES DE FUSIÓN · fijados, no ajustados en cada ejecución.
#
# Son los valores que la versión anterior usaba de hecho en producción: salían
# del ajuste de 16 días en Bonaigua que `--exportar` repetía cada vez. Se
# congelan aquí por dos motivos. Primero, para que la producción no dependa de
# un reajuste silencioso sobre una muestra de 16 días. Y segundo, para no
# recategorizar la estación entera: los umbrales de `estado_nieve` están en
# mm de equivalente de agua (>4 primavera, >12 blanda), así que cambiar estos
# factores mueve el estado de todos los puntos.
#
# NO ESTÁN VALIDADOS, y no se puede validarlos con esta red: ver la cabecera
# del módulo y `calibrar_multiestacion()`. Cambiarlos es decisión de producto.
FACTOR_TEMPERATURA = 0.150    # mm/°C/h   · sin validar
FACTOR_RADIACION = 0.00050    # mm·m²/W/h · sin validar
FACTORES_VALIDADOS = False

# ASENTAMIENTO · medido, y deliberadamente NO aplicado en producción.
#
# El manto pierde 0,98 cm/día de espesor en los días con CERO horas-grado
# positivas (23 días de seis estaciones): se compacta bajo su propio peso sin
# fundir nada. Es un número real y explica por qué el espesor no sirve para
# calibrar fusión.
#
# Pero NO se suma al modelo, y la razón está medida: los factores de
# producción ya absorben esa pérdida. Con ellos y sin asentamiento el sesgo
# sobre las seis estaciones es +0,49 cm/día; añadiendo 1,0 sube a +1,49.
# Sumar los dos contaría dos veces lo mismo.
ASENTAMIENTO_MEDIDO_CM_DIA = 0.98
ASENTAMIENTO_APLICADO = False

ALBEDO_NIEVE_NUEVA = 0.85
ALBEDO_NIEVE_VIEJA = 0.50
DIAS_ENVEJECIMIENTO = 12.0

# Umbrales de viento (m/s) para transporte de nieve. Por encima del primero
# empieza a mover nieve suelta; por encima del segundo forma placa.
VIENTO_TRANSPORTE = 6.0
VIENTO_PLACA = 11.0


def albedo(dias_desde_nevada):
    """La nieve nueva refleja casi todo; al envejecer absorbe más y se funde
    más rápido aunque haga el mismo sol."""
    if dias_desde_nevada is None:
        return ALBEDO_NIEVE_VIEJA
    f = min(1.0, max(0.0, dias_desde_nevada / DIAS_ENVEJECIMIENTO))
    return ALBEDO_NIEVE_NUEVA + (ALBEDO_NIEVE_VIEJA - ALBEDO_NIEVE_NUEVA) * f


def fusion_horaria(temp_c, radiacion_wm2, dias_desde_nevada,
                   ft=None, fr=None):
    """mm de equivalente en agua fundidos en una hora."""
    ft = FACTOR_TEMPERATURA if ft is None else ft
    fr = FACTOR_RADIACION if fr is None else fr
    a = albedo(dias_desde_nevada)
    aporte_temp = ft * max(0.0, temp_c)
    aporte_rad = fr * (1 - a) * max(0.0, radiacion_wm2)
    # Sin temperatura positiva la radiación calienta pero funde poco: la nieve
    # fría absorbe energía en calentarse antes de empezar a fundir.
    if temp_c < -2:
        aporte_rad *= 0.25
    elif temp_c < 0:
        aporte_rad *= 0.6
    return aporte_temp + aporte_rad


def estado_nieve(historial):
    """Clasifica el estado a partir de lo acumulado en las últimas horas.

    `historial` es una lista de dicts por hora, de más antigua a más reciente:
      temp_c, radiacion_wm2, viento_ms, nevada_cm, dias_desde_nevada
    Devuelve categoría + los factores que la explican, para poder enseñarlos.
    """
    if not historial:
        return {"estado": "sin datos", "factores": []}

    ahora = historial[-1]
    ultimas24 = historial[-24:]
    temps = [h["temp_c"] for h in ultimas24]
    fusion_24h = sum(fusion_horaria(h["temp_c"], h["radiacion_wm2"],
                                    h["dias_desde_nevada"]) for h in ultimas24)
    horas_bajo_cero = sum(1 for t in temps if t < 0)
    nieve_24h = sum(h.get("nevada_cm", 0) or 0 for h in ultimas24)
    viento_max = max((h.get("viento_ms") or 0) for h in ultimas24)
    dias = ahora.get("dias_desde_nevada")
    rehielo = ahora["temp_c"] < -0.5 and fusion_24h > 3

    factores = []
    if nieve_24h >= 10:
        estado = "polvo"
        factores.append(f"{nieve_24h:.0f} cm de nieve nueva en 24 h")
    elif dias is not None and dias < 2 and fusion_24h < 3:
        estado = "polvo"
        factores.append(f"nevada hace {dias*24:.0f} h y apenas ha fundido")
    elif rehielo:
        estado = "dura"
        factores.append(f"fundió de día ({fusion_24h:.0f} mm) y ahora está a {ahora['temp_c']:.0f} °C")
    elif fusion_24h > 12:
        estado = "blanda"
        factores.append(f"fusión alta: {fusion_24h:.0f} mm equivalentes en 24 h")
    elif fusion_24h > 4:
        estado = "primavera"
        factores.append(f"fusión moderada: {fusion_24h:.0f} mm en 24 h")
    elif horas_bajo_cero >= 20:
        estado = "dura"
        factores.append(f"{horas_bajo_cero} h bajo cero en las últimas 24")
    else:
        estado = "transformada"
        factores.append(f"nieve de {dias:.0f} días" if dias else "nieve asentada")

    if viento_max >= VIENTO_PLACA:
        factores.append(f"viento de {viento_max*3.6:.0f} km/h: puede haber placa y zonas peladas")
    elif viento_max >= VIENTO_TRANSPORTE:
        factores.append(f"viento de {viento_max*3.6:.0f} km/h: transporte de nieve")

    return {
        "estado": estado,
        "fusion_24h_mm": round(fusion_24h, 1),
        "nieve_nueva_24h_cm": round(nieve_24h, 1),
        "horas_bajo_cero_24h": horas_bajo_cero,
        "viento_max_24h_kmh": round(viento_max * 3.6),
        "dias_desde_nevada": dias,
        "factores": factores,
    }


# =========================================================================
# Calibración contra el espesor de nieve medido en Bonaigua (XEMA Z1)
# =========================================================================
def _carga_obs(codigo="Z1"):
    import glob
    f = sorted(glob.glob(str(RAIZ / "cache" / "obs" / f"{codigo}_*-01-01_*.json")))
    if not f:
        return None
    return json.loads(Path(f[-1]).read_text())["datos"]


# Estaciones con sensor de espesor utilizable y manto durante el invierno.
# Se excluye Vielha-Elipòrt (1.029 m) porque allí casi nunca hay manto: su
# mediana de espesor es de 1 cm y el filtro de 20 cm la descartaría entera.
# Se excluye Vielha (CU) porque está desmantelada.
ESTACIONES_NIEVE = ("Z7", "Z5", "Z1", "VS", "Z6", "YT")
# Altitudes, sólo para los informes. La fuente es `obs_xema.ESTACIONES`.
ESTACIONES_NIEVE_ALT = {"Z7": 2519, "Z5": 2398, "Z1": 2262, "VS": 2245,
                        "Z6": 2226, "YT": 1691}


def _carga_varias(codigos=ESTACIONES_NIEVE):
    """{codigo: serie}. Lo que falte se omite y se dice, no se sustituye."""
    fuera = {}
    for c in codigos:
        d = _carga_obs(c)
        if d:
            fuera[c] = d
    return fuera


def _casos_de(dias):
    """Días en los que la pérdida de espesor se puede atribuir a fusión.

    Mismos tres filtros que usaba la versión de una estación, extraídos para
    que calibración y validación no puedan divergir: sin precipitación en el
    día, con manto suficiente, y sin nevada en las 72 h previas (donde manda
    el asentamiento de la nieve nueva, no la fusión).
    """
    fechas = sorted(dias)
    casos = []
    for i, d in enumerate(fechas):
        r = dias[d]
        if r["precip"] > 0.5 or r["nieve_ini"] < 20:
            continue
        if any(dias[fechas[j]]["precip"] > 2.0 for j in range(max(0, i - 3), i)):
            continue
        perdida = r["nieve_ini"] - r["nieve_fin"]
        if perdida < -2:
            continue
        casos.append((r, perdida))
    return casos


def _series_diarias(obs):
    """Agrupa por día: temperatura media, radiación media, precipitación,
    espesor de nieve al principio y al final."""
    dias = {}
    for t, v in sorted(obs.items()):
        d = t[:10]
        r = dias.setdefault(d, {"temps": [], "rad": [], "precip": 0.0,
                                "nieve": [], "horas": []})
        if "temp_c" in v:
            # Las medias horas TAL CUAL, no promediadas. La fusión es no
            # lineal en la temperatura —sólo cuenta la parte positiva— así que
            # promediar antes de aplicar el modelo no es lo mismo que aplicar
            # el modelo y sumar. Ver `_perdida_modelada_horaria`.
            r["horas"].append((v["temp_c"], v.get("irradiancia_wm2", 0.0)))
        if "temp_c" in v:
            r["temps"].append(v["temp_c"])
        if "irradiancia_wm2" in v:
            r["rad"].append(v["irradiancia_wm2"])
        if "precip_mm" in v:
            r["precip"] += v["precip_mm"]
        if "nieve_suelo_cm" in v:
            r["nieve"].append(v["nieve_suelo_cm"])
    salida = {}
    for d, r in dias.items():
        if len(r["temps"]) < 40 or len(r["nieve"]) < 40:
            continue
        # el sensor de espesor es ruidoso: mediana por tramos, no valor suelto
        n = r["nieve"]
        salida[d] = {
            "temp_media": float(np.mean(r["temps"])),
            "temp_max": float(np.max(r["temps"])),
            "rad_media": float(np.mean(r["rad"])) if r["rad"] else 0.0,
            "precip": r["precip"],
            "nieve_ini": float(np.median(n[:8])),
            "nieve_fin": float(np.median(n[-8:])),
            "horas": r["horas"],
        }
    return dict(sorted(salida.items()))


def calibrar(verbose=True):
    """Ajusta los factores contra la pérdida real de espesor.

    Lección aprendida de la primera versión: **el espesor no baja solo por
    fusión**. En el histórico hay días a −4 °C y sin sol que pierden 5-6 cm:
    es la nieve asentándose bajo su propio peso (y algo de viento). Si se
    calibra la fusión contra toda la pérdida, se le atribuye a la fusión algo
    que no hace.

    Por eso aquí: (1) se añade un término de asentamiento, (2) se descartan
    los días con nevada reciente, que son los que lo tienen disparado.
    """
    obs = _carga_obs()
    if not obs:
        print("No hay observaciones en cache/obs/. Ejecuta antes obs_xema.py")
        return None
    dias = _series_diarias(obs)

    fechas = sorted(dias)
    casos = []
    for i, d in enumerate(fechas):
        r = dias[d]
        if r["precip"] > 0.5 or r["nieve_ini"] < 20:
            continue
        # fuera los días con nevada en las 72 h previas: ahí manda el
        # asentamiento de la nieve nueva, no la fusión
        reciente = any(dias[fechas[j]]["precip"] > 2.0
                       for j in range(max(0, i - 3), i))
        if reciente:
            continue
        perdida_cm = r["nieve_ini"] - r["nieve_fin"]
        if perdida_cm < -2:
            continue
        casos.append((r, perdida_cm))

    if len(casos) < 10:
        print(f"Solo {len(casos)} días útiles para calibrar; hace falta más histórico")
        return None

    # densidad de la nieve para pasar de mm de agua a cm de espesor
    DENSIDAD = 0.35   # típico de nieve asentada: 350 kg/m3

    def error(ft, fr, asent):
        err = []
        for r, perdida_cm in casos:
            fusion_mm = sum(fusion_horaria(r["temp_media"], r["rad_media"], 6, ft, fr)
                            for _ in range(24))
            perdida_modelo = fusion_mm / 10.0 / DENSIDAD + asent
            err.append((perdida_modelo - perdida_cm) ** 2)
        return math.sqrt(float(np.mean(err)))

    mejor = (FACTOR_TEMPERATURA, FACTOR_RADIACION, 0.0,
             error(FACTOR_TEMPERATURA, FACTOR_RADIACION, 0.0))
    for ft in np.arange(0.05, 0.65, 0.025):
        for fr in np.arange(0.0005, 0.010, 0.00025):
            for asent in np.arange(0.0, 2.1, 0.1):
                e = error(ft, fr, asent)
                if e < mejor[3]:
                    mejor = (float(ft), float(fr), float(asent), e)

    if verbose:
        print(f"Calibración del modelo de fusión contra espesor medido en Bonaigua")
        print(f"  días sin precipitación usados: {len(casos)}")
        print(f"  pérdida media observada      : {np.mean([c[1] for c in casos]):.1f} cm/día")
        print(f"  partida (0.30 / 0.0045)      : error {error(0.30, 0.0045, 0.0):.2f} cm/día")
        print(f"  calibrado: temperatura {mejor[0]:.3f}, radiación {mejor[1]:.5f}, "
              f"asentamiento {mejor[2]:.1f} cm/día")
        print(f"                                 error {mejor[3]:.2f} cm/día")
    return mejor


def validar(ft, fr, asentamiento=0.0):
    """Comprueba el modelo ya calibrado en los días que NO se usaron para
    ajustar (con precipitación o poca nieve no se puede, así que se valida
    con validación cruzada dejando uno fuera)."""
    obs = _carga_obs()
    dias = _series_diarias(obs)
    DENSIDAD = 0.35
    fechas = sorted(dias)
    casos = []
    for i, d in enumerate(fechas):
        r = dias[d]
        if r["precip"] > 0.5 or r["nieve_ini"] < 20:
            continue
        if any(dias[fechas[j]]["precip"] > 2.0 for j in range(max(0, i - 3), i)):
            continue
        perd = r["nieve_ini"] - r["nieve_fin"]
        if perd >= -2:
            casos.append((r, perd))

    obs_v, mod_v = [], []
    for r, perdida in casos:
        fusion_mm = sum(fusion_horaria(r["temp_media"], r["rad_media"], 6, ft, fr)
                        for _ in range(24))
        obs_v.append(perdida)
        mod_v.append(fusion_mm / 10.0 / DENSIDAD + asentamiento)
    o, m = np.array(obs_v), np.array(mod_v)
    print(f"\nValidación sobre {len(o)} días:")
    print(f"  correlación observado/modelado : r = {np.corrcoef(o, m)[0,1]:.3f}")
    print(f"  error medio                    : {np.mean(m - o):+.2f} cm/día")
    print(f"  error absoluto medio           : {np.mean(np.abs(m - o)):.2f} cm/día")
    print(f"\n  Días de más fusión observada (los que de verdad importan):")
    for i in np.argsort(o)[-5:][::-1]:
        r = casos[i][0]
        print(f"    perdió {o[i]:4.1f} cm (modelo {m[i]:4.1f})  "
              f"T media {r['temp_media']:+5.1f} °C, radiación {r['rad_media']:3.0f} W/m²")


DENSIDAD = 0.35   # nieve asentada, ~350 kg/m3: pasa mm de agua a cm de espesor


def _perdida_modelada(r, ft, fr, asent):
    """Pérdida de espesor con la media diaria. Se conserva para poder
    comparar, pero NO es la forma correcta: ver abajo."""
    fusion_mm = sum(fusion_horaria(r["temp_media"], r["rad_media"], 6, ft, fr)
                    for _ in range(24))
    return fusion_mm / 10.0 / DENSIDAD + asent


def _perdida_modelada_horaria(r, ft, fr, asent):
    """Pérdida de espesor sumando la fusión de cada media hora MEDIDA.

    Esto corrige un fallo que invalidaba la calibración entera, y conviene
    entenderlo porque explica un sesgo de +3,25 cm/día:

    La fusión es **no lineal** en la temperatura: sólo cuenta `max(0, T)`. Con
    media diaria de −2 °C y máxima de +4 °C, aplicar el modelo a la media da
    fusión CERO, cuando ese día fundió. Y eso pasa en el **28 %** de los días
    útiles de la muestra. Medido: usar las medias horas reales sube la fusión
    modelada entre un 5 % y un 37 % según la estación.

    Lo grave era la incoherencia: la calibración ajustaba contra la media
    diaria —que subestima la fusión— y la producción (`exportar()`) aplica el
    modelo HORA A HORA. Los factores salían inflados para compensar una
    subestimación que en producción no existía, y allí sobrepredecían.
    """
    paso_h = 0.5          # la XEMA publica cada media hora
    fusion_mm = sum(fusion_horaria(t, rad, 6, ft, fr) * paso_h
                    for t, rad in r["horas"])
    return fusion_mm / 10.0 / DENSIDAD + asent


def _diseno(casos):
    """Matriz del problema lineal y objetivo, en cm/día.

    El modelo es LINEAL en sus tres parámetros:

        pérdida_cm = ft·A + fr·B + asentamiento

    donde A y B sólo dependen de las medias horas medidas. Las dos columnas se
    obtienen llamando a `fusion_horaria` con factores unidad, no replicando su
    fórmula: así no pueden divergir de lo que hace la producción el día que
    alguien toque la función.
    """
    filas, y = [], []
    for r, perdida in casos:
        a = sum(fusion_horaria(t, rad, 6, 1.0, 0.0) * 0.5 for t, rad in r["horas"])
        b = sum(fusion_horaria(t, rad, 6, 0.0, 1.0) * 0.5 for t, rad in r["horas"])
        filas.append([a / 10.0 / DENSIDAD, b / 10.0 / DENSIDAD, 1.0])
        y.append(perdida)
    return np.array(filas), np.array(y)


def _ajusta(casos, horaria=True):
    """Ajuste EXACTO con los tres parámetros obligados a ser no negativos.

    Antes era una rejilla, y tenía dos problemas. El primero: el óptimo caía
    en el borde inferior del rango de radiación (0,00050 con la rejilla
    arrancando en 0,0005), y un óptimo en el borde no es un óptimo, es una
    rejilla mal puesta. El segundo: al pasar a resolución de media hora, la
    rejilla multiplicaba por cincuenta el coste y tardaba más de diez minutos.

    Como el modelo es lineal en los tres parámetros, no hace falta rejilla.
    Con tres variables y restricción de no negatividad basta enumerar los
    ocho conjuntos activos posibles, resolver cada uno por mínimos cuadrados
    y quedarse con el mejor factible. Es exacto, instantáneo y no añade
    dependencias — el proyecto ya evita scipy en `modelos.py`.

    Negativos no se admiten porque no tienen sentido físico: un factor de
    fusión negativo sería nieve que crece con el calor.
    """
    import itertools
    if not horaria:
        # Camino antiguo, con la media diaria, sólo para poder comparar.
        mejor = None
        for ft in np.arange(0.0, 0.65, 0.025):
            for fr in np.arange(0.0, 0.010, 0.00025):
                for asent in np.arange(0.0, 2.1, 0.1):
                    err = [(_perdida_modelada(r, ft, fr, asent) - p) ** 2
                           for r, p in casos]
                    e = math.sqrt(float(np.mean(err)))
                    if mejor is None or e < mejor[3]:
                        mejor = (float(ft), float(fr), float(asent), e)
        return mejor

    X, y = _diseno(casos)
    mejor = None
    for libres in itertools.chain.from_iterable(
            itertools.combinations(range(3), k) for k in (3, 2, 1, 0)):
        coef = np.zeros(3)
        if libres:
            sub = X[:, list(libres)]
            try:
                sol, *_ = np.linalg.lstsq(sub, y, rcond=None)
            except np.linalg.LinAlgError:
                continue
            if np.any(sol < -1e-12):
                continue                 # no factible: se prueba otro conjunto
            coef[list(libres)] = np.maximum(sol, 0.0)
        rmse = float(np.sqrt(np.mean((X @ coef - y) ** 2)))
        if mejor is None or rmse < mejor[3]:
            mejor = (float(coef[0]), float(coef[1]), float(coef[2]), rmse)
    return mejor


def _metricas(casos, ft, fr, asent, horaria=True):
    modelo = _perdida_modelada_horaria if horaria else _perdida_modelada
    o = np.array([p for _, p in casos])
    m = np.array([modelo(r, ft, fr, asent) for r, _ in casos])
    r = float(np.corrcoef(o, m)[0, 1]) if len(o) > 2 and o.std() > 0 else float("nan")
    return {"n": len(o), "r": round(r, 3),
            "sesgo": round(float(np.mean(m - o)), 2),
            "mae": round(float(np.mean(np.abs(m - o))), 2),
            "rmse": round(float(np.sqrt(np.mean((m - o) ** 2))), 2)}


def calibrar_multiestacion(codigos=ESTACIONES_NIEVE, verbose=True):
    """Calibra contra VARIAS estaciones y valida dejando fuera una entera.

    Por qué esto y no la versión de una sola: el producto aplica estos
    factores a doce puntos de Baqueira donde NO hay sensor. Ajustarlos en
    Bonaigua y validarlos en Bonaigua no dice nada sobre eso. Dejar fuera una
    estación COMPLETA y medir allí sí: es la pregunta real, ¿sirven los
    factores en un sitio que el ajuste no vio?

    Dejar fuera un día, como hacía `validar()`, no vale aquí. Los días de una
    misma estación comparten manto, orientación y emplazamiento: el modelo ya
    ha visto el sitio.
    """
    series = _carga_varias(codigos)
    if len(series) < 2:
        print("Hacen falta al menos dos estaciones en cache/obs/")
        return None

    por_estacion = {c: _casos_de(_series_diarias(d)) for c, d in series.items()}
    por_estacion = {c: v for c, v in por_estacion.items() if len(v) >= 5}
    todos = [caso for v in por_estacion.values() for caso in v]
    if len(todos) < 20:
        print(f"Sólo {len(todos)} días útiles; hace falta más histórico")
        return None

    global_ = _ajusta(todos)
    informe = {"estaciones": {c: len(v) for c, v in por_estacion.items()},
               "dias_totales": len(todos),
               "ajuste_conjunto": {"temperatura": round(global_[0], 3),
                                   "radiacion": round(global_[1], 5),
                                   "asentamiento": round(global_[2], 2),
                                   "rmse": round(global_[3], 2)},
               "en_la_propia_muestra": _metricas(todos, *global_[:3])}

    # Dejar una estación fuera: se ajusta con las demás y se mide en ella.
    fuera = {}
    for c, casos_c in por_estacion.items():
        resto = [caso for k, v in por_estacion.items() if k != c for caso in v]
        if len(resto) < 15 or len(casos_c) < 5:
            continue
        ft, fr, asent, _ = _ajusta(resto)
        fuera[c] = {"ajustado_sin_ella": {"temperatura": round(ft, 3),
                                          "radiacion": round(fr, 5),
                                          "asentamiento": round(asent, 2)},
                    "medido_en_ella": _metricas(casos_c, ft, fr, asent)}
    informe["dejando_fuera_una_estacion"] = fuera

    # Y el contraste que exige R-1.2: ¿qué hacen los factores de la
    # calibración antigua, de una sola estación, sobre toda la muestra?
    informe["factores_antiguos_sobre_todo"] = _metricas(
        todos, FACTOR_TEMPERATURA, FACTOR_RADIACION, 0.6)

    if verbose:
        print(f"\nCalibración multiestación · {len(por_estacion)} estaciones, "
              f"{len(todos)} días útiles")
        for c, n in informe["estaciones"].items():
            print(f"    {c} {ESTACIONES_NIEVE_ALT.get(c, 0):5d} m  {n:3d} días")
        a = informe["ajuste_conjunto"]
        print(f"  ajuste conjunto: temperatura {a['temperatura']}, "
              f"radiación {a['radiacion']}, asentamiento {a['asentamiento']} cm/día")
        e = informe["en_la_propia_muestra"]
        print(f"  en la propia muestra: r = {e['r']}, MAE {e['mae']} cm/día "
              f"(n={e['n']})")
        print(f"\n  DEJANDO FUERA UNA ESTACIÓN ENTERA (la pregunta real):")
        print(f"  {'est':4s} {'alt':>6s} {'n':>4s} {'r':>7s} {'sesgo':>7s} {'MAE':>7s}")
        for c, v in sorted(fuera.items(),
                           key=lambda kv: -ESTACIONES_NIEVE_ALT.get(kv[0], 0)):
            m = v["medido_en_ella"]
            print(f"  {c:4s} {ESTACIONES_NIEVE_ALT.get(c, 0):6d} {m['n']:4d} "
                  f"{m['r']:7.3f} {m['sesgo']:+7.2f} {m['mae']:7.2f}")
        v = informe["factores_antiguos_sobre_todo"]
        print(f"\n  Los factores antiguos (una estación, 16 días) sobre toda la "
              f"muestra: r = {v['r']}, sesgo {v['sesgo']:+.2f}, MAE {v['mae']}")
    return informe


def exportar(estacion: str = PILOTO):
    """Estado de la nieve por zona y hora con el balance de energía en la
    superficie (cota/balance_nieve.py), sobre la previsión del motor COTA y el
    sol real de cada ladera con las nubes previstas descontadas.

    v2 (2026-11-14). Lo que cambia frente a la v1 (índice de temperatura):
    - el sol cuenta de verdad: en el índice aportaba el 8 % de la fusión
      (medido en el invierno 2026, §5.11); en el balance es la fuente
      principal, así que la orientación y la sombra mandan;
    - las nubes previstas se descuentan con la transmitancia MEDIDA (§5.10);
      antes la radiación era siempre de cielo despejado;
    - la noche cuenta: con cielo despejado la superficie se enfría por debajo
      del aire y rehiela aunque el aire esté a +1 °C; cubierta, no;
    - se calcula hora a hora en las 72 h de la previsión, desde las 00 de hoy,
      y no sólo en las 24 h siguientes a la ejecución; los días desde la
      última nevada salen de la previsión, no de un 6 fijo.
    """
    from cota import balance_nieve as BAL
    from cota.consenso import fase as fase_en
    from construccion import solar as S

    from construccion.escenario import todos
    # El sol y el panorama son del escenario de la estación (en Formigal, el
    # de su zona: datos_internos/formigal-panticosa/formigal y
    # web/datos/formigal-panticosa/formigal); la previsión y la salida, de la
    # estación.
    esc = next(e for e in todos().values() if e.estacion == estacion)
    datos = DIR_DATOS if estacion == PILOTO else DIR_DATOS / estacion
    solar = json.loads((esc.internos / "solar_zonas.json").read_text())
    # La previsión sale del motor COTA (export_prevision.py), la misma que
    # pinta la app.
    prev = json.loads((datos / "prevision.json").read_text())
    pano = json.loads((esc.salida / "panorama.json").read_text())
    sector_de = {l["nombre"]: l["sector"] for l in pano.get("lugares", [])}

    def cotas_de(z):
        """Las tres cotas del sector de la zona, ordenadas por altitud. Si la
        zona no tiene sector, el sector cuya cota media está más cerca."""
        sid = sector_de.get(z["nombre"])
        if sid not in prev["sectores"]:
            def d2(s):
                c = s["cotas"]["media"]
                return (c["lat"] - z["lat"]) ** 2 + ((c["lon"] - z["lon"]) * math.cos(math.radians(z["lat"]))) ** 2
            sid = min(prev["sectores"], key=lambda k: d2(prev["sectores"][k]))
        return sorted(prev["sectores"][sid]["cotas"].values(), key=lambda c: c["m"])

    def temperatura_en(cotas, altitud, h):
        """Interpolación lineal en altitud entre las cotas del motor, que ya
        están bajadas a su altura real con el perfil de cada modelo. Por
        encima o por debajo se prolonga la recta de las dos más próximas."""
        pts = [(c["m"], c["series"]["temperatura"][h]) for c in cotas
               if c["series"]["temperatura"][h] is not None]
        if not pts:
            return None
        if len(pts) == 1:
            return pts[0][1]
        for (z0, t0), (z1, t1) in zip(pts, pts[1:]):
            if altitud <= z1 or (z1, t1) == pts[-1]:
                return t0 + (t1 - t0) * (altitud - z0) / (z1 - z0)
        return pts[-1][1]

    def mas_cercana(cotas, altitud):
        return min(cotas, key=lambda c: abs(c["m"] - altitud))

    def serie(c, k, h):
        v = c["series"].get(k)
        return None if v is None else v[h]

    horas = prev["horas_utc"]
    ahora = datetime.now(timezone.utc)
    instantes = [datetime.fromisoformat(t.replace("Z", "+00:00")) for t in horas]
    actual = next((i for i, t in enumerate(instantes) if t >= ahora - timedelta(minutes=30)),
                  len(instantes) - 1)

    salida = {"generado_en": datetime.now(timezone.utc).isoformat(timespec="seconds"),
              "version": "2",
              "modelo": ("Estimación del estado de la superficie de la nieve: balance de energía "
                         "con el sol de cada ladera y las nubes previstas, sin validar contra "
                         "observación"),
              "metodo": (
                  "Balance de energía en la superficie, hora a hora: sol sobre la ladera "
                  "real (horizonte del MDT05) con las nubes previstas descontadas según lo "
                  "medido en siete piranómetros de la XEMA; infrarrojo del cielo (Brutsaert "
                  "y Konzelmann, con la nube baja); calor sensible y latente con el viento; "
                  "y el calor que sube del manto. Si sobra energía con la superficie a 0 °C, "
                  "funde; si falta, la superficie se enfría y rehiela. El estado sale del "
                  "ciclo: polvo (nueva sin tocar), primavera (rehelada de noche y fundiendo "
                  "en su punto), blanda (funde sin haber rehelado o ya pasada), dura "
                  "(costra de rehielo) y transformada (vieja, sin fusión reciente)."),
              "validado": False,
              "validacion": (
                  "La entrada sí está medida: temperatura del motor (error medio 1,1 °C en "
                  "31 días de otoño) y radiación con nubes (error 88 W/m² frente a 193 sin "
                  "descontarlas). El estado de la superficie no se puede validar con la XEMA: "
                  "no mide su temperatura ni el agua de la nieve, y el espesor lo gobierna el "
                  "asentamiento, no la fusión (medido en seis estaciones y 109 días: ningún "
                  "modelo de fusión, tampoco éste, explica la pérdida de espesor mejor que el "
                  "asentamiento por temperatura). Coeficientes de bibliografía; umbrales del "
                  "estado, convención de COTA. Docs: COTA_MOUNTAIN_MODEL.md §5.10–5.11."),
              "aviso": ("Estimación del estado de la nieve a partir de modelo y relieve. "
                        "No evalúa riesgo de aludes ni sustituye al parte oficial."),
              "horas_utc": horas,
              "hora_actual": horas[actual],
              "zonas": []}

    for z in solar["zonas"]:
        cotas = cotas_de(z)
        cerca = mas_cercana(cotas, z["altitud_m"])
        serie_h, previas, ultima_nevada = [], [], None
        for h, t in enumerate(instantes):
            temp = temperatura_en(cotas, z["altitud_m"], h)
            if temp is None:
                temp = previas[-1] if previas else 0.0
            t_c = serie(cerca, "temperatura", h)
            rocio_c = serie(cerca, "rocio", h)
            # misma diferencia temperatura–rocío que en la cota de referencia
            rocio = None if (rocio_c is None or t_c is None) else temp - (t_c - rocio_c)
            viento = (serie(cerca, "viento", h) or 0.0) / 3.6
            baja, media, alta = (serie(cerca, k, h) for k in ("nubosidadBaja", "nubosidadMedia", "nubosidadAlta"))
            total = serie(cerca, "nubosidad", h)
            k_nubes = S.transmitancia_nubes(total, baja, media, alta)
            # La fase se decide con la temperatura de LA ZONA, no la de la
            # cota de referencia: la cima puede nevar cuando la base llueve.
            p = serie(cerca, "precipitacion", h) or 0.0
            nevada = p * 1.0 if p >= 0.1 and fase_en(temp) == "nieve" else 0.0
            if nevada >= 0.5:
                ultima_nevada = h
            dias = None if ultima_nevada is None else (h - ultima_nevada) / 24.0
            # radiación media de la hora (la marca es el comienzo de la hora)
            rad = _radiacion_zona(z, t + timedelta(minutes=30)) * k_nubes
            t_manto = sum(previas[-24:]) / len(previas[-24:]) if previas else temp
            sup = BAL.superficie(temp, rocio, viento, rad, BAL.albedo(dias),
                                 BAL.nubosidad_efectiva(total, baja, media, alta),
                                 z["altitud_m"], t_manto)
            previas.append(temp)
            serie_h.append({**sup, "nevada_cm": nevada, "viento10_ms": viento,
                            "radiacion": rad, "k_nubes": k_nubes, "temp": temp})
        estados = BAL.clasifica(serie_h)
        est = dict(estados[actual])
        est.update({
            "nombre": z["nombre"], "altitud_m": z["altitud_m"],
            "orientacion": z["orientacion"], "pendiente": z["pendiente_grados"],
            "horas_sol_hoy": list(z["dias"].values())[0]["horas_sol"],
            "energia_sol_hoy_kwh": round(sum(x["radiacion"] for x in serie_h[:24]) / 1000, 2),
            "serie": {
                "estado": [e["estado"] for e in estados],
                "t_superficie": [round(x["t_superficie"], 1) for x in serie_h],
                "fusion_mm_h": [round(x["fusion_mm_h"], 2) for x in serie_h],
                "radiacion_wm2": [round(x["radiacion"]) for x in serie_h],
                "transmitancia_nubes": [round(x["k_nubes"], 2) for x in serie_h],
            },
        })
        salida["zonas"].append(est)
        print(f"  {z['nombre']:26s} {z['altitud_m']:4d} m  {z['orientacion']:2s}  "
              f"{est['estado']:13s} sup {est['t_superficie']:+5.1f} °C  "
              f"fusión 24 h {est['fusion_24h_mm']:5.1f} mm  sol hoy {est['energia_sol_hoy_kwh']:.1f} kWh/m²")

    destino = datos / "nieve_zonas.json"
    escribe_json(destino, salida, separators=(",", ":"))
    print(f"\nGuardado {destino}")


def _radiacion_zona(z, cuando_utc):
    """Radiación de cielo despejado en la ladera de la zona a esa hora, con su
    horizonte real. Las nubes se descuentan fuera (transmitancia medida)."""
    from construccion import solar as S
    alt, az = S.posicion_solar(cuando_utc, z["lat"], z["lon"])
    h = S.Terreno.horizonte_en(z["horizonte_grados"], az)
    ci = S.coseno_incidencia(alt, az, z["pendiente_grados"], z["orientacion_grados"])
    iluminado = alt > 0 and alt > h and ci > 0
    glob, _, _ = S.radiacion(alt, z["altitud_m"], ci, iluminado,
                             z["cielo_visible_pct"] / 100.0)
    return glob


if __name__ == "__main__":
    if "--exportar" in sys.argv:
        # YA NO se recalibra aquí. Antes `--exportar` reajustaba los factores
        # en cada ejecución contra 16 días de una sola estación, así que la
        # producción cambiaba de parámetros sin que nadie lo decidiera y según
        # qué hubiera en la caché. Los factores están fijados y declarados en
        # la cabecera del módulo.
        exportar(sys.argv[sys.argv.index("--estacion") + 1] if "--estacion" in sys.argv else PILOTO)
    elif "--multiestacion" in sys.argv:
        calibrar_multiestacion()
    else:
        print("Calibración antigua, de UNA estación. Se conserva para poder "
              "comparar, pero NO es la buena: ver --multiestacion.\n")
        r = calibrar()
        if r:
            validar(r[0], r[1], r[2])
        print()
        calibrar_multiestacion()
