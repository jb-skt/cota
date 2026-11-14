#!/usr/bin/env python3
"""Radiación solar medida contra modelada: la entrada del modelo de nieve.

El estado de la nieve (pipeline/nieve.py) y el plan del día (ruta.js) parten
de cuánta energía solar llega a cada ladera. Hasta ahora eso se calculaba con
un modelo de cielo despejado (construccion/solar.py) calibrado con un mes de
UNA estación, y el modelo de nieve ni siquiera descontaba las nubes: un día
cubierto fundía igual que uno despejado. Este script mide las dos cosas contra
la irradiancia REAL de los piranómetros de la XEMA:

1. **Cielo despejado, en varias estaciones y meses.** ¿La transparencia
   atmosférica 0,76 (calibrada en Bonaigua en febrero) vale en otras
   estaciones y en otoño? Se mide en los días despejados de cada una.

2. **Transmitancia de nubes.** Lo que de verdad hace falta en producción es
   pasar de la nubosidad PREVISTA por los modelos a la radiación que llega.
   Se emparejan las previsiones archivadas de GFS, IFS e ICON-EU en los siete
   termómetros (rama `verificacion`) con la irradiancia medida a esa hora y
   se ajusta k = G_medida / G_despejada en función de la nubosidad prevista.
   Se comparan, en W/m² y en energía diaria:
     · despejado        k = 1 (lo que hacía nieve.py)
     · ruta_js          k = 1 − min(0,92, N^1,3)  (lo que hacía ruta.js, sin medir)
     · kasten_czeplak   k = 1 − 0,75·N^3,4 (fórmula clásica para nubosidad observada)
     · potencia         k = 1 − a·N^b, ajustada aquí
     · niveles          k = 1 − (a·N_baja + b·N_media + c·N_alta), ajustada aquí
   y se validan FUERA de muestra: ajustar en los días impares y medir en los
   pares, y al revés. El error incluye el de la propia previsión de nubes, que
   es el que sufre el producto.

Limitaciones, para no afirmar de más:
  · El MDT05 sólo cubre Baqueira: en Bonaigua el horizonte es el real; en
    las otras seis estaciones se toma plano y se descartan las horas con el
    sol a menos de 12° para que el relieve pese poco.
  · El piranómetro está horizontal: todo se compara en plano horizontal. Cómo
    se reparte luego entre directa y difusa sobre una ladera inclinada no se
    puede medir con esta red, y así se declara en solar.py.
  · Las marcas de tiempo de la XEMA son UTC y la lectura cubre la media hora
    que acaba en la marca (comprobado: el desfase 0 da el mejor ajuste en los
    días despejados; −15 y −30 min lo empeoran).

Uso:
  .venv/bin/python -m medicion.radiacion            # → datos_cota/validacion_radiacion.json
  .venv/bin/python -m medicion.radiacion --sin-invierno   # sólo el archivo propio
"""
from __future__ import annotations

import argparse
import glob
import gzip
import json
import math
import statistics
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np

from construccion import solar as S
from cota.escritura import escribe_json
from medicion.obs_xema import ESTACIONES
from pipeline.archiva_observado import CARPETA as OBSERVADO, tablas_archivadas
from pipeline.export_prevision import _dt

RAIZ = Path(__file__).resolve().parent.parent
ARCHIVO = RAIZ / "verificacion" / "archivo"
SALIDA = RAIZ / "datos_cota" / "validacion_radiacion.json"
INVIERNO = RAIZ / "cache" / "obs"

MODELOS = ("gfs_0p25", "ifs_oper_0p25", "icon_eu")
ALTURA_MIN = 12.0          # grados de altura solar: por debajo manda el horizonte
PLAZO_MAX_H = 48           # lo que mira el esquiador al planear
K_DIA_DESPEJADO = 0.92     # índice de claridad diario para dar un día por despejado
FRACCION_SUAVE = 0.85      # y la fracción de medias horas con k entre 0,8 y 1,25
OPERATIVAS = tuple(c for c, e in ESTACIONES.items() if e["estado"] != "desmantelada")


# ----------------------------------------------------------------- terreno
class PuntoSolar:
    """Lo que `solar.ZonaSolar` sabe de un punto, pero en plano horizontal y
    con horizonte plano donde el MDT no llega (y se dice)."""

    def __init__(self, codigo: str, terreno: S.Terreno | None):
        e = ESTACIONES[codigo]
        self.codigo, self.lat, self.lon, self.altitud = codigo, e["lat"], e["lon"], float(e["alt"])
        self.horizonte = None
        if terreno is not None and terreno.altura(self.lat, self.lon) is not None:
            self.horizonte = terreno.horizonte(self.lat, self.lon)
        self.relieve_real = self.horizonte is not None
        if self.horizonte is None:
            self.horizonte = [0.0] * S.N_AZIMUTES
        self.vista_cielo = S.factor_vista_cielo(self.horizonte)

    def despejado(self, cuando_utc: datetime) -> tuple[float, float]:
        """(G despejada en plano horizontal W/m², altura del sol en grados)."""
        alt, az = S.posicion_solar(cuando_utc, self.lat, self.lon)
        if alt <= 0:
            return 0.0, alt
        h = S.Terreno.horizonte_en(self.horizonte, az)
        ci = math.sin(math.radians(alt))          # plano horizontal
        glob, _, _ = S.radiacion(alt, self.altitud, ci, alt > h, self.vista_cielo)
        return glob, alt


def puntos() -> dict[str, PuntoSolar]:
    try:
        terreno = S.Terreno()
    except FileNotFoundError:
        terreno = None
    return {c: PuntoSolar(c, terreno) for c in OPERATIVAS}


# ------------------------------------------------------------- observación
def _lee_invierno(codigo: str) -> dict[str, dict]:
    f = sorted(glob.glob(str(INVIERNO / f"{codigo}_*-01-01_*-04-01.json")))
    if not f:
        return {}
    return json.loads(Path(f[-1]).read_text())["datos"]


def observaciones(con_invierno: bool = True) -> dict[str, dict[str, dict]]:
    """{codigo: {'AAAA-MM-DDTHH:MM': {...}}}: el archivo propio (rama
    verificacion) y, si se pide, el invierno 2026 de la caché."""
    fechas = sorted(p.name[:10] for p in OBSERVADO.glob("*/*/*.json.gz"))
    tablas = {c: {} for c in OPERATIVAS}
    if fechas:
        d0, d1 = date.fromisoformat(fechas[0]), date.fromisoformat(fechas[-1]) + timedelta(days=1)
        for c, t in tablas_archivadas(list(OPERATIVAS), d0, d1).items():
            tablas[c].update(t)
    if con_invierno:
        for c in OPERATIVAS:
            for t, fila in _lee_invierno(c).items():
                tablas[c].setdefault(t, {}).update(fila)
    return {c: dict(sorted(t.items())) for c, t in tablas.items()}


def _irradiancia_hora(tabla: dict, t: datetime) -> float | None:
    """Irradiancia media de la hora centrada en `t`: la lectura de las HH:MM
    cubre la media hora que acaba entonces, así que (t, t+30 min) cubren
    (t − 30 min, t + 30 min)."""
    a = tabla.get(t.strftime("%Y-%m-%dT%H:%M"), {}).get("irradiancia_wm2")
    b = tabla.get((t + timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M"), {}).get("irradiancia_wm2")
    if a is None or b is None:
        return None
    return (a + b) / 2.0


def _despejada_hora(p: PuntoSolar, t: datetime) -> tuple[float, float]:
    """G despejada media de la misma hora (dos medias horas) y altura mínima."""
    g1, a1 = p.despejado(t - timedelta(minutes=15))
    g2, a2 = p.despejado(t + timedelta(minutes=15))
    return (g1 + g2) / 2.0, min(a1, a2)


# ------------------------------------------------- 1 · cielo despejado
def dias_despejados(tabla: dict, p: PuntoSolar) -> dict[str, dict]:
    """Por día: índice de claridad (Σ medido / Σ despejado) y si el día vale
    como despejado. Sólo con el sol alto."""
    por_dia: dict[str, list[tuple[float, float]]] = {}
    for marca, fila in tabla.items():
        g = fila.get("irradiancia_wm2")
        if g is None:
            continue
        t = datetime.fromisoformat(marca).replace(tzinfo=timezone.utc) - timedelta(minutes=15)
        gcs, alt = p.despejado(t)
        if alt < ALTURA_MIN:
            continue
        por_dia.setdefault(marca[:10], []).append((g, gcs))
    fuera = {}
    for dia, pares in por_dia.items():
        if len(pares) < 8:
            continue
        so, sm = sum(g for g, _ in pares), sum(m for _, m in pares)
        if sm <= 0:
            continue
        ks = [g / m for g, m in pares if m > 50]
        suave = sum(1 for k in ks if 0.8 <= k <= 1.25) / max(1, len(ks))
        fuera[dia] = {"k": so / sm, "suave": suave, "n": len(pares),
                      "despejado": so / sm >= K_DIA_DESPEJADO and suave >= FRACCION_SUAVE}
    return fuera


def _ajusta_transparencia(tabla: dict, p: PuntoSolar, dias: set[str]) -> dict:
    """La transparencia de Meinel que mejor reproduce los días despejados."""
    pares = []
    for marca, fila in tabla.items():
        if marca[:10] not in dias or fila.get("irradiancia_wm2") is None:
            continue
        t = datetime.fromisoformat(marca).replace(tzinfo=timezone.utc) - timedelta(minutes=15)
        alt, az = S.posicion_solar(t, p.lat, p.lon)
        if alt < ALTURA_MIN or alt <= S.Terreno.horizonte_en(p.horizonte, az):
            continue
        pares.append((fila["irradiancia_wm2"], alt))
    if len(pares) < 20:
        return {"n": len(pares)}
    obs = np.array([g for g, _ in pares])
    alts = np.array([a for _, a in pares])
    cenit = 90.0 - alts
    masa = 1.0 / (np.cos(np.radians(cenit)) + 0.50572 * (96.07995 - cenit) ** -1.6364)
    masa *= math.exp(-p.altitud / 8435.0)
    difusa = 0.13 * S.CONSTANTE_SOLAR * np.sin(np.radians(alts)) * p.vista_cielo

    def modelo(tr):
        return S.CONSTANTE_SOLAR * tr ** (masa ** 0.678) * np.sin(np.radians(alts)) + difusa

    actual = modelo(S.TRANSPARENCIA)
    mejor = min((0.60 + 0.01 * i for i in range(36)),
                key=lambda tr: float(np.mean((modelo(tr) - obs) ** 2)))
    cal = modelo(mejor)
    return {"n": len(pares), "dias": len(dias),
            "transparencia_actual": S.TRANSPARENCIA,
            "sesgo_actual_wm2": round(float(np.mean(actual - obs)), 1),
            "rmse_actual_wm2": round(float(np.sqrt(np.mean((actual - obs) ** 2))), 1),
            "transparencia_ajustada": round(mejor, 2),
            "sesgo_ajustado_wm2": round(float(np.mean(cal - obs)), 1),
            "rmse_ajustado_wm2": round(float(np.sqrt(np.mean((cal - obs) ** 2))), 1),
            "r": round(float(np.corrcoef(actual, obs)[0, 1]), 3)}


def cielo_despejado(tablas: dict, pts: dict[str, PuntoSolar]) -> dict:
    fuera = {"criterio": (f"día despejado: Σmedido/Σdespejado ≥ {K_DIA_DESPEJADO} y ≥ "
                          f"{FRACCION_SUAVE:.0%} de las medias horas con k entre 0,8 y 1,25; "
                          f"sol a ≥ {ALTURA_MIN:.0f}°"),
             "por_estacion": {}, "por_mes": {}}
    por_mes: dict[str, dict[str, set]] = {}
    for c, p in pts.items():
        dias = dias_despejados(tablas[c], p)
        claros = {d for d, v in dias.items() if v["despejado"]}
        fuera["por_estacion"][c] = {
            "nombre": ESTACIONES[c]["nombre"], "altitud_m": p.altitud,
            "relieve": "MDT05" if p.relieve_real else "horizonte plano (fuera del MDT)",
            "dias_con_datos": len(dias), "dias_despejados": sorted(claros),
            **_ajusta_transparencia(tablas[c], p, claros)}
        for d in claros:
            por_mes.setdefault(d[:7], {}).setdefault(c, set()).add(d)
    for mes, por_c in sorted(por_mes.items()):
        # la transparencia del mes, con todas las estaciones juntas
        pares_tr = []
        for c, dias in por_c.items():
            r = _ajusta_transparencia(tablas[c], pts[c], dias)
            if r.get("n", 0) >= 20:
                pares_tr.append((r["transparencia_ajustada"], r["n"], r["sesgo_actual_wm2"]))
        if pares_tr:
            n = sum(k for _, k, _ in pares_tr)
            fuera["por_mes"][mes] = {
                "dias_despejados": sum(len(v) for v in por_c.values()),
                "estaciones": len(por_c), "n": n,
                "transparencia_media_ponderada": round(sum(t * k for t, k, _ in pares_tr) / n, 3),
                "sesgo_actual_wm2": round(sum(s * k for _, k, s in pares_tr) / n, 1)}
    return fuera


# ------------------------------------------------- 2 · transmitancia de nubes
def _mediana(vals):
    v = [x for x in vals if x is not None]
    return statistics.median(v) if v else None


def casos_nubes(registros: list[dict], tablas: dict, pts: dict[str, PuntoSolar],
                ahora: datetime) -> list[dict]:
    """Un caso = (pasadas, estación, instante) con los tres modelos en un paso
    publicado, plazo ≤ 48 h, sol a ≥ 12° y irradiancia medida esa hora."""
    vistos, fuera = set(), []
    for reg in registros:
        gen = _dt(reg["generado_en"])
        pasadas = tuple(sorted(reg["pasadas"].items()))
        for codigo, pnt in reg["puntos"].items():
            if codigo not in pts:
                continue
            mods = pnt["modelos"]
            if not all(m in mods for m in MODELOS):
                continue
            comunes = set.intersection(*(set(mods[m]) for m in MODELOS))
            for valida in sorted(comunes):
                t = _dt(valida)
                plazo = (t - gen).total_seconds() / 3600
                if t > ahora or t < gen or plazo > PLAZO_MAX_H:
                    continue
                clave = (pasadas, codigo, valida)
                if clave in vistos:
                    continue
                gcs, alt = _despejada_hora(pts[codigo], t)
                if alt < ALTURA_MIN or gcs < 50:
                    continue
                g = _irradiancia_hora(tablas[codigo], t)
                if g is None:
                    continue
                tot = {m: mods[m][valida].get("nubosidad_total") for m in MODELOS}
                if any(v is None for v in tot.values()):
                    continue
                vistos.add(clave)
                niveles = {k: _mediana([mods[m][valida].get(f"nubosidad_{k}") for m in MODELOS])
                           for k in ("baja", "media", "alta")}
                fuera.append({
                    "estacion": codigo, "valida": valida, "plazo_h": round(plazo, 1),
                    "generado_en": reg["generado_en"],
                    "altura_sol": round(alt, 1), "g_obs": round(g, 1), "g_despejada": round(gcs, 1),
                    "k_obs": round(min(1.3, g / gcs), 3),
                    "nub_mediana": statistics.median(tot.values()),
                    **{f"nub_{m}": tot[m] for m in MODELOS},
                    **{f"nub_{k}": v for k, v in niveles.items()},
                })
    return fuera


# Las funciones candidatas, con N en fracción (0–1).
def k_despejado(N, *_):
    return np.ones_like(N)


def k_ruta_js(N, *_):
    return 1.0 - np.minimum(0.92, N ** 1.3)


def k_kasten(N, *_):
    return 1.0 - 0.75 * N ** 3.4


def k_potencia(N, a, b):
    return np.clip(1.0 - a * N ** b, 0.0, 1.0)


def k_niveles(Nb, Nm, Nh, a, b, c):
    return np.clip(1.0 - (a * Nb + b * Nm + c * Nh), 0.0, 1.0)


def _ajusta_potencia(N, k, peso):
    """Rejilla fina sobre (a, b) minimizando el error en W/m² (peso = G
    despejada: una hora de mediodía pesa lo que vale)."""
    mejor = None
    for a in np.arange(0.40, 1.001, 0.01):
        for b in np.arange(0.4, 5.01, 0.1):
            e = float(np.mean(((k_potencia(N, a, b) - k) * peso) ** 2))
            if mejor is None or e < mejor[2]:
                mejor = (round(float(a), 2), round(float(b), 1), e)
    return mejor[0], mejor[1]


def _ajusta_niveles(Nb, Nm, Nh, k, peso):
    """Mínimos cuadrados ponderados, coeficientes no negativos (enumerando
    los conjuntos activos, como en nieve._ajusta)."""
    import itertools
    X = np.column_stack([Nb, Nm, Nh]) * peso[:, None]
    y = (1.0 - k) * peso
    mejor = None
    for libres in itertools.chain.from_iterable(itertools.combinations(range(3), r) for r in (3, 2, 1)):
        sol, *_ = np.linalg.lstsq(X[:, list(libres)], y, rcond=None)
        if np.any(sol < 0):
            continue
        coef = np.zeros(3)
        coef[list(libres)] = sol
        e = float(np.mean((X @ coef - y) ** 2))
        if mejor is None or e < mejor[1]:
            mejor = (coef, e)
    if mejor is None:
        return 0.0, 0.0, 0.0
    return tuple(round(float(v), 3) for v in mejor[0])


def _metricas(g_obs, g_mod) -> dict:
    d = g_mod - g_obs
    return {"n": int(len(d)), "sesgo_wm2": round(float(np.mean(d)), 1),
            "mae_wm2": round(float(np.mean(np.abs(d))), 1),
            "rmse_wm2": round(float(np.sqrt(np.mean(d ** 2))), 1),
            "r": round(float(np.corrcoef(g_obs, g_mod)[0, 1]), 3) if len(d) > 2 else None}


def _energia_diaria(cs: list[dict], k_de) -> dict:
    """Error de la energía por día, estación y previsión (kWh/m², sumando las
    horas con caso de esa misma previsión): lo que integra el modelo de nieve.
    Agrupa por actualización: la misma hora la prevén varias pasadas y sumarlas
    juntas inflaría la energía."""
    por: dict[tuple, list] = {}
    for c, k in zip(cs, k_de):
        por.setdefault((c["estacion"], c["valida"][:10], c["generado_en"]), []).append(
            (c["g_obs"], c["g_despejada"] * k))
    # Los tres modelos coinciden cada 3 h: cada caso vale por 3 h. Sólo días
    # con al menos tres pasos con el sol alto (9, 12 y 15 UTC en invierno).
    por = {k: v for k, v in por.items() if len(v) >= 3}
    obs = np.array([3 * sum(o for o, _ in v) / 1000 for v in por.values()])
    mod = np.array([3 * sum(m for _, m in v) / 1000 for v in por.values()])
    return {"dias_estacion_prevision": len(por), "sesgo_kwh": round(float(np.mean(mod - obs)), 2),
            "mae_kwh": round(float(np.mean(np.abs(mod - obs))), 2),
            "obs_media_kwh": round(float(np.mean(obs)), 2)}


def _arrays(cs: list[dict]):
    N = np.array([c["nub_mediana"] for c in cs]) / 100.0
    Nb = np.array([c["nub_baja"] if c["nub_baja"] is not None else 0.0 for c in cs]) / 100.0
    Nm = np.array([c["nub_media"] if c["nub_media"] is not None else 0.0 for c in cs]) / 100.0
    Nh = np.array([c["nub_alta"] if c["nub_alta"] is not None else 0.0 for c in cs]) / 100.0
    k = np.array([c["k_obs"] for c in cs])
    g = np.array([c["g_obs"] for c in cs])
    gcs = np.array([c["g_despejada"] for c in cs])
    return N, Nb, Nm, Nh, k, g, gcs


def transmitancia(cs: list[dict]) -> dict:
    if len(cs) < 100:
        return {"casos": len(cs), "error": "pocos casos emparejados"}
    N, Nb, Nm, Nh, k, g, gcs = _arrays(cs)
    dias = sorted({c["valida"][:10] for c in cs})

    # Lo que se ve a simple vista: k medio por tramo de nubosidad prevista
    tramos = []
    for lo in range(0, 100, 10):
        m = (N * 100 >= lo) & (N * 100 < lo + 10 + (1 if lo == 90 else 0))
        if m.sum() >= 5:
            tramos.append({"nubosidad": f"{lo}-{lo + 10} %", "n": int(m.sum()),
                           "k_medio": round(float(k[m].mean()), 3),
                           "k_mediana": round(float(np.median(k[m])), 3),
                           "k_desv": round(float(k[m].std()), 3)})

    # Validación cruzada por días: impares ajustan, pares miden; y al revés
    dia_idx = {d: i for i, d in enumerate(dias)}
    par = np.array([dia_idx[c["valida"][:10]] % 2 == 0 for c in cs])
    fuera_muestra = {v: ([], []) for v in ("despejado", "ruta_js", "kasten_czeplak", "potencia", "niveles")}
    ajustes = []
    for ajusta_en in (par, ~par):
        mide_en = ~ajusta_en
        a, b = _ajusta_potencia(N[ajusta_en], k[ajusta_en], gcs[ajusta_en])
        ca, cb, cc = _ajusta_niveles(Nb[ajusta_en], Nm[ajusta_en], Nh[ajusta_en], k[ajusta_en], gcs[ajusta_en])
        ajustes.append({"potencia": [a, b], "niveles": [ca, cb, cc], "n_ajuste": int(ajusta_en.sum())})
        for nombre, kk in (("despejado", k_despejado(N)), ("ruta_js", k_ruta_js(N)),
                           ("kasten_czeplak", k_kasten(N)), ("potencia", k_potencia(N, a, b)),
                           ("niveles", k_niveles(Nb, Nm, Nh, ca, cb, cc))):
            fuera_muestra[nombre][0].append(g[mide_en])
            fuera_muestra[nombre][1].append((gcs * kk)[mide_en])
    validacion = {v: _metricas(np.concatenate(o), np.concatenate(m)) for v, (o, m) in fuera_muestra.items()}

    # Ajuste final con todo, que es el que se propone para producción
    a, b = _ajusta_potencia(N, k, gcs)
    ca, cb, cc = _ajusta_niveles(Nb, Nm, Nh, k, gcs)
    finales = {"despejado": k_despejado(N), "ruta_js": k_ruta_js(N), "kasten_czeplak": k_kasten(N),
               "potencia": k_potencia(N, a, b), "niveles": k_niveles(Nb, Nm, Nh, ca, cb, cc)}
    en_muestra = {v: _metricas(g, gcs * kk) for v, kk in finales.items()}
    energia = {v: _energia_diaria(cs, kk) for v, kk in finales.items()}

    # ¿Qué modelo prevé mejor las nubes? La misma función, con la nubosidad de cada uno.
    por_modelo = {}
    for m in MODELOS:
        Nm_ = np.array([c[f"nub_{m}"] for c in cs]) / 100.0
        por_modelo[m] = _metricas(g, gcs * k_potencia(Nm_, a, b))
    por_modelo["cota_mediana"] = en_muestra["potencia"]

    por_estacion = {}
    for c_ in OPERATIVAS:
        m = np.array([c["estacion"] == c_ for c in cs])
        if m.sum() >= 30:
            por_estacion[c_] = {"nombre": ESTACIONES[c_]["nombre"], "n": int(m.sum()),
                                "despejado": _metricas(g[m], gcs[m]),
                                "potencia": _metricas(g[m], (gcs * finales["potencia"])[m])}
    por_plazo = {}
    for lo, hi in ((0, 24), (24, 48.01)):
        m = np.array([lo <= c["plazo_h"] < hi for c in cs])
        if m.sum() >= 30:
            por_plazo[f"{lo}-{int(hi)} h"] = {"n": int(m.sum()),
                                              "despejado": _metricas(g[m], gcs[m]),
                                              "potencia": _metricas(g[m], (gcs * finales["potencia"])[m])}

    # Fallos que importan al esquiador: previsto despejado y llegó la mitad
    # de la luz, o previsto cubierto y salió el sol.
    desp = N < 0.2
    cub = N > 0.8
    sorpresas = {
        "previsto_despejado_n": int(desp.sum()),
        "previsto_despejado_pero_k_menor_0_5_pct": round(float(100 * (k[desp] < 0.5).mean()), 1) if desp.any() else None,
        "previsto_cubierto_n": int(cub.sum()),
        "previsto_cubierto_pero_k_mayor_0_7_pct": round(float(100 * (k[cub] > 0.7).mean()), 1) if cub.any() else None,
    }

    return {
        "casos": len(cs), "dias": len(dias), "desde": dias[0], "hasta": dias[-1],
        "estaciones": sorted({c["estacion"] for c in cs}),
        "criterio": (f"tres modelos en el mismo paso, plazo ≤ {PLAZO_MAX_H} h, sol ≥ {ALTURA_MIN:.0f}°, "
                     "nubosidad = mediana de los tres (lo que publica la web); k = medido/despejado "
                     "en plano horizontal"),
        "k_por_tramo_de_nubosidad": tramos,
        "ajustes_cruzados": ajustes,
        "fuera_de_muestra": validacion,
        "ajuste_final": {"potencia": {"a": a, "b": b, "formula": "k = 1 − a·N^b, N en fracción"},
                         "niveles": {"baja": ca, "media": cb, "alta": cc,
                                     "formula": "k = 1 − (a·N_baja + b·N_media + c·N_alta)"}},
        "en_muestra": en_muestra,
        "energia_diaria": energia,
        "por_modelo_de_nubes": por_modelo,
        "por_estacion": por_estacion,
        "por_plazo": por_plazo,
        "sorpresas": sorpresas,
    }


# ------------------------------------------------------------------ informe
def informe(r: dict) -> str:
    L = ["CIELO DESPEJADO · transparencia de Meinel por estación (días despejados)"]
    for c, e in r["cielo_despejado"]["por_estacion"].items():
        if e.get("n", 0) >= 20:
            L.append(f"  {c:3s} {e['nombre'][:14]:14s} {e['altitud_m']:5.0f} m  {len(e['dias_despejados']):3d} días  "
                     f"actual {e['transparencia_actual']:.2f} sesgo {e['sesgo_actual_wm2']:+6.1f} rmse {e['rmse_actual_wm2']:5.1f}"
                     f"  → ajustada {e['transparencia_ajustada']:.2f} sesgo {e['sesgo_ajustado_wm2']:+6.1f} rmse {e['rmse_ajustado_wm2']:5.1f}"
                     f"   [{e['relieve']}]")
        else:
            L.append(f"  {c:3s} {e['nombre'][:14]:14s} sin días despejados suficientes ({e['dias_con_datos']} días con datos)")
    L.append("  por mes:")
    for mes, v in r["cielo_despejado"]["por_mes"].items():
        L.append(f"    {mes}  {v['dias_despejados']:3d} días·estación  transparencia {v['transparencia_media_ponderada']:.3f}  "
                 f"sesgo actual {v['sesgo_actual_wm2']:+.1f} W/m²")
    t = r["transmitancia"]
    if "error" in t:
        L.append(f"\nTRANSMITANCIA DE NUBES: {t['error']} ({t['casos']})")
        return "\n".join(L)
    L.append(f"\nTRANSMITANCIA DE NUBES · {t['casos']} casos, {t['dias']} días ({t['desde']} → {t['hasta']})")
    L.append("  k medido por tramo de nubosidad prevista (mediana de los modelos):")
    for b in t["k_por_tramo_de_nubosidad"]:
        L.append(f"    {b['nubosidad']:>9s}  n={b['n']:4d}  k medio {b['k_medio']:.2f}  mediana {b['k_mediana']:.2f}  ±{b['k_desv']:.2f}")
    L.append("  FUERA DE MUESTRA (días pares↔impares)      sesgo    MAE   RMSE     r")
    for v, e in t["fuera_de_muestra"].items():
        L.append(f"    {v:16s} {e['sesgo_wm2']:+8.1f} {e['mae_wm2']:6.1f} {e['rmse_wm2']:6.1f} {e['r']:6.3f}")
    af = t["ajuste_final"]
    L.append(f"  ajuste final: potencia a={af['potencia']['a']} b={af['potencia']['b']};  "
             f"niveles baja={af['niveles']['baja']} media={af['niveles']['media']} alta={af['niveles']['alta']}")
    L.append("  energía del día con el sol alto (kWh/m², por día, estación y previsión):")
    for v, e in t["energia_diaria"].items():
        L.append(f"    {v:16s} sesgo {e['sesgo_kwh']:+5.2f}  MAE {e['mae_kwh']:4.2f}   (medida media {e['obs_media_kwh']:.2f})")
    L.append("  con la nubosidad de cada modelo (misma función):")
    for m, e in t["por_modelo_de_nubes"].items():
        L.append(f"    {m:16s} MAE {e['mae_wm2']:6.1f}  sesgo {e['sesgo_wm2']:+6.1f}")
    L.append("  por estación (MAE despejado → potencia):")
    for c, e in t["por_estacion"].items():
        L.append(f"    {c:3s} {e['nombre'][:14]:14s} n={e['n']:4d}  {e['despejado']['mae_wm2']:6.1f} → {e['potencia']['mae_wm2']:6.1f}")
    for p, e in t["por_plazo"].items():
        L.append(f"  plazo {p:9s} n={e['n']:4d}  MAE despejado {e['despejado']['mae_wm2']:6.1f} → potencia {e['potencia']['mae_wm2']:6.1f}")
    s = t["sorpresas"]
    L.append(f"  sorpresas: previsto despejado (N<20 %) n={s['previsto_despejado_n']}, llegó menos de la mitad de la luz "
             f"el {s['previsto_despejado_pero_k_menor_0_5_pct']} %; previsto cubierto (N>80 %) n={s['previsto_cubierto_n']}, "
             f"llegó más del 70 % el {s['previsto_cubierto_pero_k_mayor_0_7_pct']} %")
    return "\n".join(L)


def main() -> None:
    ap = argparse.ArgumentParser(description="Radiación medida contra modelada")
    ap.add_argument("--archivo", type=Path, default=ARCHIVO)
    ap.add_argument("--salida", type=Path, default=SALIDA)
    ap.add_argument("--sin-invierno", action="store_true",
                    help="no añadir el invierno 2026 de cache/obs al cielo despejado")
    args = ap.parse_args()

    pts = puntos()
    print("Puntos:", ", ".join(f"{c}{'' if p.relieve_real else '*'}" for c, p in pts.items()),
          " (* horizonte plano: fuera del MDT05)")
    tablas = observaciones(con_invierno=not args.sin_invierno)
    for c, t in tablas.items():
        n = sum(1 for v in t.values() if v.get("irradiancia_wm2") is not None)
        print(f"  {c} {ESTACIONES[c]['nombre']:18s} {n:6d} lecturas de irradiancia")

    registros = [json.loads(gzip.decompress(f.read_bytes())) for f in sorted(args.archivo.rglob("*.json.gz"))]
    print(f"Archivo de previsiones: {len(registros)} actualizaciones")
    ahora = datetime.now(timezone.utc)
    cs = casos_nubes(registros, tablas, pts, ahora)
    print(f"Casos nubosidad prevista ↔ irradiancia medida: {len(cs)}")

    r = {"cielo_despejado": cielo_despejado(tablas, pts),
         "transmitancia": transmitancia(cs),
         "nota": ("Validación en plano horizontal. El reparto directa/difusa sobre la ladera "
                  "no se puede medir con esta red."),
         "generado_en": ahora.isoformat(timespec="seconds").replace("+00:00", "Z")}
    print()
    print(informe(r))
    escribe_json(args.salida, r, indent=1)
    print(f"\nResultado en {args.salida}")


if __name__ == "__main__":
    main()
