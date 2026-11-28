"""Modelo COTA: qué dice COTA cuando los modelos no dicen lo mismo.

Tres pasos, y cada uno tiene detrás una medición o una regla declarada:

1. **Cada modelo se baja a la cota real** con su propio perfil vertical
   (`descenso.py`). Es la parte validada: contra 637 observaciones de la XEMA
   el error baja un 41 %, y con el mismo GFS de partida gana al descenso de
   Open-Meteo en 421 casos de 637 (docs/COTA_MOUNTAIN_MODEL.md §5.1 y §5.4).

2. **Consenso por media corregida de sesgo** (v1.1, 2026-11-14). Cada
   modelo descendido se corrige de su sesgo medio MEDIDO (`SESGO_MEDIDO`) y
   se promedian. Si aun así discrepan más de `DISCREPAN_C`, manda la mediana
   de los corregidos: así uno que se dispara no arrastra a los demás.
   Por qué cambió: la v1.0 usaba la mediana porque en octubre, con 28 casos
   y dos modelos, la media de GFS e ICON-EU empeoraba a ICON-EU solo (§5.5).
   Con 31 días y 24.738 casos de tres modelos (`medicion/mezcla_pesos.py`,
   §5.12) la media corregida gana a la mediana FUERA de la muestra que midió
   los sesgos: MAE 1,13 → 1,09 °C, acierto a ±2 °C del 85,0 al 86,2 %, mejor
   en 23 de 31 días. Los errores de los tres correlacionan 0,54–0,68, no 0,76.

3. **La discrepancia entre modelos se publica**, no se esconde. Que los tres
   digan 4 °C o que uno diga 1 y otro 7 es información para quien decide, y
   la mediana sola la borraría.

Lo que NO está validado, y se declara en el propio artefacto: el consenso de
tres modelos como conjunto. Cada miembro sí lo está; la mediana de los tres
todavía no se ha comparado con observación, porque el DWD no guarda histórico
de ICON-EU y hay que acumular pasadas.

Lógica pura: sin red ni base de datos, para poder probarla entera.
"""
from __future__ import annotations

import statistics
from dataclasses import dataclass

VERSION = "1.1"

# ----------------------------------------------------------------- acuerdo
# Dispersión de la temperatura entre modelos (máximo − mínimo, ya descendidos).
# Los umbrales salen de la incertidumbre MEDIDA de un solo modelo, ±1,8 °C
# (descenso.INCERT_MODELO_2M): por debajo de 1,5 °C los modelos están dentro
# del error de uno solo; por encima de 3,5 °C discrepan más que el doble.
COINCIDEN_C = 1.5
DISCREPAN_C = 3.5

# ------------------------------------------------------- sesgo de cada modelo
# Error medio (previsto − medido, °C) de cada modelo ya bajado a la cota, en
# los 7 termómetros de la XEMA, del 15-oct al 14-nov de 2026 (31 días, 24.738
# casos, plazos 0–120 h; verificacion/resultado.json). Medido en otoño: hay
# que revisarlo con el invierno (la verificación diaria sigue midiendo la
# mediana sin corregir al lado). Un modelo sin sesgo medido no se corrige.
SESGO_MEDIDO = {"gfs_0p25": -0.43, "ifs_oper_0p25": 0.26, "icon_eu": 0.62}

# ------------------------------------------------- banda de incertidumbre
# Semiancho (°C) de la banda que contiene lo medido COBERTURA_BANDA de las
# veces alrededor de la temperatura de COTA, por plazo (filas: hasta 24, 48,
# 78 h y más) y por desacuerdo entre los tres modelos (columnas: coinciden,
# discrepan algo, discrepan; los umbrales de la franja de acuerdo). Medida con
# el archivo de verificación, 45 días del 15-oct al 28-nov de 2026
# (`medicion/banda_consenso.py`, docs/COTA_MOUNTAIN_MODEL.md §5.15). Antes era
# la mediana de la incertidumbre de cada modelo (±2,1 °C casi siempre), que
# se validó para un modelo solo: alrededor del consenso contenía lo medido el
# 85 % de las veces y no se ensanchaba cuando los modelos discrepan.
COBERTURA_BANDA = 0.68
BANDA_PLAZOS_H = (24, 48, 78)
BANDA_DISPERSION_C = (COINCIDEN_C, DISCREPAN_C)
BANDA_MEDIDA = ((1.1, 1.4, 1.8),
                (1.2, 1.4, 1.9),
                (1.2, 1.4, 1.9),
                (1.4, 1.6, 2.2))

# ------------------------------------------------------------- precipitación
# Un modelo «ve precipitación» por encima de esto. Por debajo es ruido
# numérico del modelo, no algo que moje.
PRECIP_MIN_MM_H = 0.1

# Fase de la precipitación según la temperatura del aire EN LA COTA.
#   · El techo de +1,5 °C está MEDIDO: con la estación a +1,5 °C o más no se
#     acumuló nieve en ninguna variante probada (validacion_cota_nieve.py,
#     docs/COTA_MOUNTAIN_MODEL.md §5.6).
#   · El suelo de +0,5 °C es CONVENCIÓN operativa, no medición: la XEMA no
#     tiene sensor de tipo de precipitación y no permite fijarlo.
NIEVE_HASTA_C = 0.5
LLUVIA_DESDE_C = 1.5

# Relación nieve/agua para estimar centímetros: 10:1, la de manual para nieve
# fresca. Es una ESTIMACIÓN y así se etiqueta; la nieve húmeda cerca de 0 °C
# puede ser 5:1 y la muy fría 15:1.
NIEVE_POR_MM = 1.0        # cm de nieve por mm de agua


@dataclass(frozen=True)
class Acuerdo:
    n: int
    dispersion: float | None
    nivel: str                 # coinciden | discrepan_algo | discrepan | un_modelo | sin_datos
    texto: str


def mediana(valores: list[float]) -> float | None:
    v = [x for x in valores if x is not None]
    return statistics.median(v) if v else None


def acuerdo_temperatura(valores: list[float]) -> Acuerdo:
    v = [x for x in valores if x is not None]
    if not v:
        return Acuerdo(0, None, "sin_datos", "Sin datos de ningún modelo")
    if len(v) == 1:
        return Acuerdo(1, None, "un_modelo",
                       "Sólo un modelo tiene dato a esta hora: no hay con qué contrastar")
    d = max(v) - min(v)
    if d <= COINCIDEN_C:
        return Acuerdo(len(v), round(d, 1), "coinciden",
                       f"Los {len(v)} modelos coinciden: {_c(d)} de diferencia")
    if d <= DISCREPAN_C:
        return Acuerdo(len(v), round(d, 1), "discrepan_algo",
                       f"Los modelos discrepan algo: {_c(d)} de diferencia")
    return Acuerdo(len(v), round(d, 1), "discrepan",
                   f"Los modelos discrepan: {_c(d)} entre el más frío y el más cálido")


def _c(d: float) -> str:
    return f"{d:.1f}".replace(".", ",") + " °C"


def fase(temp_c: float | None) -> str | None:
    if temp_c is None:
        return None
    if temp_c <= NIEVE_HASTA_C:
        return "nieve"
    if temp_c < LLUVIA_DESDE_C:
        return "mixta"
    return "lluvia"


def incertidumbre_consenso(dispersion: float | None, plazo_h: float | None) -> float | None:
    """Semiancho medido de la banda (BANDA_MEDIDA) para tres modelos que se
    separan `dispersion` °C a `plazo_h` horas de la publicación."""
    if dispersion is None or plazo_h is None or plazo_h < 0:
        return None
    i = sum(plazo_h >= x for x in BANDA_PLAZOS_H)
    j = sum(dispersion > x for x in BANDA_DISPERSION_C)
    return BANDA_MEDIDA[i][j]


def temperatura_consenso(temps: dict[str, float]) -> float | None:
    """Media de los modelos corregidos de su sesgo medido; si aun así
    discrepan más de DISCREPAN_C, su mediana (§5.12)."""
    corr = [t - SESGO_MEDIDO.get(m, 0.0) for m, t in temps.items() if t is not None]
    if not corr:
        return None
    if len(corr) >= 3 and max(corr) - min(corr) > DISCREPAN_C:
        return statistics.median(corr)
    return statistics.fmean(corr)


def consenso(por_modelo: dict[str, dict[str, float | None]],
             plazo_h: float | None = None) -> dict:
    """Consenso COTA en un instante y un punto.

    `por_modelo` = {modelo: {temperatura, incertidumbre, precipitacion,
    viento, racha, nubosidad}} con lo que cada uno tenga. Los ausentes no
    cuentan: no se interpola ni se rellena. Con `plazo_h` (horas desde la
    publicación) y los tres modelos, la incertidumbre es la banda medida del
    consenso; si no, la mediana de la de cada modelo.
    """
    def col(clave):
        return {m: v.get(clave) for m, v in por_modelo.items()
                if v.get(clave) is not None}

    temps = col("temperatura")
    t = temperatura_consenso(temps)
    # El acuerdo se mide sobre lo que dice cada modelo, sin corregir: es lo
    # que la verificación ha medido con sus umbrales.
    ac = acuerdo_temperatura(list(temps.values()))
    inc = (incertidumbre_consenso(ac.dispersion, plazo_h) if ac.n >= 3 else None)
    if inc is None:
        inc = mediana(list(col("incertidumbre").values()))

    precips = col("precipitacion")
    p = mediana(list(precips.values()))
    ven = sorted(m for m, v in precips.items() if v >= PRECIP_MIN_MM_H)
    f = fase(t) if (p is not None and p >= PRECIP_MIN_MM_H) else None

    return {
        "temperatura": None if t is None else round(t, 1),
        "incertidumbre": None if inc is None else round(inc, 1),
        "acuerdo": {"n": ac.n, "dispersion": ac.dispersion,
                    "nivel": ac.nivel, "texto": ac.texto},
        "precipitacion": None if p is None else round(p, 2),
        "modelos_con_precipitacion": ven,
        "modelos_con_dato_de_precipitacion": len(precips),
        "fase": f,
        "viento": _r(mediana(list(col("viento").values()))),
        "racha": _r(mediana(list(col("racha").values()))),
        "nubosidad": _r(mediana(list(col("nubosidad").values())), 0),
        "miembros": sorted(temps),
        "metodo": ("media de los modelos corregidos de su sesgo medido"
                   + (" (mediana: discrepan)" if ac.nivel == "discrepan" else "")
                   if len(temps) >= 3 else
                   "media de los dos modelos corregidos de su sesgo medido"
                   if len(temps) == 2 else
                   "un solo modelo, corregido de su sesgo medido, sin contraste"
                   if temps else "sin datos"),
    }


def _r(v, nd=1):
    return None if v is None else round(v, nd)
