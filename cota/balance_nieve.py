"""Balance de energía en la superficie de la nieve: lo que la transforma.

Lo que el esquiador nota —polvo, costra rehelada, nieve primavera en su punto,
nieve pesada— lo decide la SUPERFICIE del manto, y la superficie la gobierna
un balance de energía, no sólo la temperatura del aire. Dos ejemplos que un
índice de temperatura (lo que había en `pipeline/nieve.py`) no puede ver:

- Una noche despejada con el aire a +2 °C rehiela la superficie: la nieve
  emite más radiación infrarroja de la que recibe del cielo (del orden de
  60–90 W/m² netos) y se enfría varios grados por debajo del aire. A la
  mañana siguiente hay costra, que con el sol da nieve primavera.
- Una noche cubierta a −1 °C apenas rehiela: las nubes devuelven el
  infrarrojo. La nieve que fundió por la tarde amanece blanda y pesada.

Este módulo calcula ese balance hora a hora con lo que el motor COTA ya
prevé en cada cota (temperatura, punto de rocío, viento, nubosidad por
niveles) y la radiación solar sobre la ladera real (construccion/solar.py,
ya con las nubes descontadas):

    Q = SW·(1 − albedo) + LW_cielo − LW_nieve + H + LE          [W/m²]

- SW: radiación solar global en la ladera.
- LW_cielo = ε_cielo·σ·T_aire⁴ con la emisividad de Brutsaert (1975) para
  cielo despejado, ε = 1,24·(e/T)^(1/7), y la corrección de nubes de
  Konzelmann et al. (1994): ε = ε_desp·(1 − N²) + 0,952·N². N es la
  nubosidad efectiva para el infrarrojo, dominada por la nube baja.
- LW_nieve = 0,98·σ·T_sup⁴.
- H (sensible) y LE (latente): fórmulas de transferencia con coeficiente
  neutro 0,002 a 2 m sobre nieve (Hock 2005, Walter et al. 2005). Sin
  corrección de estabilidad: se declara.

Si Q(T_sup = 0 °C) > 0 la superficie está a 0 °C y funde: fusión = Q / L_f
(1 mm de agua por cada 334 kJ/m²; 300 W/m² son 3,2 mm/h). Si no, la
superficie se enfría hasta la temperatura T_sup < 0 que anula el balance:
esa temperatura es la que dice si hay rehielo y cuánto.

Lo que NO hace, a propósito: no calcula el perfil interior del manto ni el
agua que percola; no evalúa aludes; no sustituye al parte. Los coeficientes
son los de la bibliografía, no están ajustados a la XEMA (que no mide
temperatura de superficie ni equivalente en agua). Lo que sí está medido es
la entrada: temperatura (docs/COTA_MOUNTAIN_MODEL.md §5.1–5.9) y radiación
con nubes (§5.10). La validación del conjunto contra la pérdida de espesor
está en `medicion/transformacion_nieve.py` (§5.11).

Lógica pura: sin red ni ficheros, para poder probarla entera.
"""
from __future__ import annotations

import math

VERSION = "1.0"

SIGMA = 5.670374e-8          # W/m²/K⁴
EMISIVIDAD_NIEVE = 0.98
EMISIVIDAD_NUBE = 0.952      # Konzelmann et al. 1994, cielo cubierto
EXPONENTE_NUBES_LW = 2.0
COEF_SENSIBLE = 0.0020       # transferencia neutra a 2 m sobre nieve
COEF_LATENTE = 0.0020
CP_AIRE = 1005.0             # J/kg/K
L_FUSION = 334_000.0         # J/kg
L_SUBLIMACION = 2.834e6      # J/kg (superficie bajo cero)
L_VAPORIZACION = 2.501e6     # J/kg (superficie fundiendo)
VIENTO_MINIMO = 0.5          # m/s: siempre hay algo de intercambio turbulento
# Calor que sube del interior del manto hacia una superficie más fría:
# conductividad de la nieve asentada (~0,3 W/m/K) entre la profundidad que
# alcanza la onda diaria (~0,2 m). 1,5 W/m²/K, de bibliografía, sin ajustar.
CONDUCCION_MANTO = 1.5       # W/m²/K
KELVIN = 273.15
# Perfil logarítmico de medicion/modelos.py (z0 = 0,03 m): del viento a 10 m
# que publica el motor al de 2 m que usan las fórmulas de transferencia.
VIENTO_10_A_2 = math.log(2 / 0.03) / math.log(10 / 0.03)

# Albedo: 0,85 la nieve recién caída, baja hacia 0,60 en diez días; pista
# pisada de edad desconocida, 0,65. Valores de bibliografía (Gardner y Sharp
# 2010, Hock 2005); la XEMA no mide radiación reflejada.
ALBEDO_NUEVA, ALBEDO_VIEJA, ALBEDO_DESCONOCIDA = 0.85, 0.60, 0.65
DIAS_ENVEJECIMIENTO = 10.0

# Umbrales del estado (convención COTA, declarada, sin validar: la XEMA no
# mide la superficie). Ver `clasifica`.
FUNDE_MM_H = 0.3             # desde aquí «está fundiendo»
REHIELO_C = -0.5             # superficie a esto o menos: rehelada
HORAS_REHIELO = 2            # y durante al menos tantas horas seguidas
PRIMAVERA_MAX_MM = 8.0       # fusión del ciclo que separa «en su punto» de pesada
FUSION_RECIENTE_MM = 2.0     # en 24 h: la nieve ha estado húmeda
CORTEZA_HORAS = 72           # una costra de rehielo dura días si no vuelve a fundir
POLVO_HORAS = 48             # nieve nueva que no ha fundido ni venteado
POLVO_FUSION_MM = 1.5
POLVO_CM_24H = 10.0
VIENTO_TRANSPORTE = 6.0      # m/s, como en nieve.py
VIENTO_PLACA = 11.0


def albedo(dias_desde_nevada: float | None) -> float:
    if dias_desde_nevada is None:
        return ALBEDO_DESCONOCIDA
    f = min(1.0, max(0.0, dias_desde_nevada / DIAS_ENVEJECIMIENTO))
    return ALBEDO_NUEVA + (ALBEDO_VIEJA - ALBEDO_NUEVA) * f


# ------------------------------------------------------------- termodinámica
def presion_vapor_saturacion(t_c: float, sobre_hielo: bool = False) -> float:
    """hPa (Magnus, fórmulas de la OMM)."""
    if sobre_hielo:
        return 6.112 * math.exp(22.46 * t_c / (272.62 + t_c))
    return 6.112 * math.exp(17.62 * t_c / (243.12 + t_c))


def punto_rocio(t_c: float, humedad_pct: float) -> float:
    hr = min(100.0, max(1.0, humedad_pct)) / 100.0
    g = math.log(hr) + 17.62 * t_c / (243.12 + t_c)
    return 243.12 * g / (17.62 - g)


def presion_aire(altitud_m: float) -> float:
    """hPa, atmósfera tipo."""
    return 1013.25 * math.exp(-altitud_m / 8435.0)


def densidad_aire(altitud_m: float, t_c: float) -> float:
    return presion_aire(altitud_m) * 100.0 / (287.05 * (t_c + KELVIN))


def nubosidad_efectiva(total, baja=None, media=None, alta=None) -> float:
    """Nubosidad que cuenta para el infrarrojo, en fracción 0–1. La nube baja
    (cálida, densa) emite casi como un cuerpo negro; la alta (cirros, fríos y
    finos) apenas. Pesos 1 / 0,7 / 0,3: convención, declarada. Sin niveles
    se usa la total."""
    if baja is None and media is None and alta is None:
        return min(1.0, max(0.0, (total or 0.0) / 100.0))
    b = min(1.0, max(0.0, (baja or 0.0) / 100.0))
    m = min(1.0, max(0.0, (media or 0.0) / 100.0))
    a = min(1.0, max(0.0, (alta or 0.0) / 100.0))
    return 1.0 - (1.0 - b) * (1.0 - 0.7 * m) * (1.0 - 0.3 * a)


def emisividad_cielo(t_aire_c: float, e_aire_hpa: float, nub_ef: float) -> float:
    t_k = t_aire_c + KELVIN
    despejado = 1.24 * (max(0.1, e_aire_hpa) / t_k) ** (1.0 / 7.0)
    n = min(1.0, max(0.0, nub_ef)) ** EXPONENTE_NUBES_LW
    return min(1.0, despejado * (1.0 - n) + EMISIVIDAD_NUBE * n)


# ------------------------------------------------------------------- flujos
def flujos(temp_c: float, rocio_c: float, viento10_ms: float, radiacion_wm2: float,
           albedo: float, nub_ef: float, altitud_m: float, t_superficie_c: float,
           t_manto_c: float | None = None) -> dict:
    """Los cinco términos del balance (W/m², positivo hacia la nieve) con la
    superficie a `t_superficie_c`."""
    t_a, t_s = temp_c + KELVIN, t_superficie_c + KELVIN
    e_a = presion_vapor_saturacion(rocio_c)
    funde = t_superficie_c >= 0.0
    e_s = presion_vapor_saturacion(t_superficie_c, sobre_hielo=not funde)
    u2 = max(VIENTO_MINIMO, (viento10_ms or 0.0) * VIENTO_10_A_2)
    rho = densidad_aire(altitud_m, temp_c)
    p = presion_aire(altitud_m)
    sw = max(0.0, radiacion_wm2 or 0.0) * (1.0 - albedo)
    lw_in = emisividad_cielo(temp_c, e_a, nub_ef) * SIGMA * t_a ** 4
    lw_out = EMISIVIDAD_NIEVE * SIGMA * t_s ** 4
    sensible = rho * CP_AIRE * COEF_SENSIBLE * u2 * (t_a - t_s)
    L = L_VAPORIZACION if funde else L_SUBLIMACION
    latente = rho * L * COEF_LATENTE * u2 * 0.622 * (e_a - e_s) / p
    manto = 0.0 if t_manto_c is None else CONDUCCION_MANTO * (min(0.0, t_manto_c) - t_superficie_c)
    neto = sw + lw_in - lw_out + sensible + latente + manto
    return {"sw": sw, "lw_in": lw_in, "lw_out": lw_out, "sensible": sensible,
            "latente": latente, "manto": manto, "neto": neto}


def superficie(temp_c: float, rocio_c: float | None, viento10_ms: float | None,
               radiacion_wm2: float, albedo: float, nub_ef: float, altitud_m: float,
               t_manto_c: float | None = None) -> dict:
    """Estado de la superficie en una hora: su temperatura, si funde y cuánto.

    Si con la superficie a 0 °C sobra energía, está fundiendo y el sobrante
    es fusión. Si falta, la superficie se enfría hasta la temperatura que
    equilibra el balance (bisección: el balance es monótono en T_sup).
    `t_manto_c`: temperatura del manto a unos 20 cm (la media del aire de
    las 24 h anteriores, topada en 0 °C, es una buena aproximación).
    """
    if rocio_c is None:
        rocio_c = temp_c - 2.0          # sin rocío: aire algo seco, declarado
    f0 = flujos(temp_c, rocio_c, viento10_ms, radiacion_wm2, albedo, nub_ef, altitud_m, 0.0, t_manto_c)
    if f0["neto"] > 0.0:
        return {"t_superficie": 0.0, "fusion_mm_h": f0["neto"] * 3600.0 / L_FUSION,
                "neto_wm2": f0["neto"], "flujos": f0}
    lo, hi = min(temp_c, 0.0) - 30.0, 0.0
    for _ in range(40):
        mid = 0.5 * (lo + hi)
        if flujos(temp_c, rocio_c, viento10_ms, radiacion_wm2, albedo, nub_ef, altitud_m, mid, t_manto_c)["neto"] > 0:
            lo = mid
        else:
            hi = mid
    ts = 0.5 * (lo + hi)
    fs = flujos(temp_c, rocio_c, viento10_ms, radiacion_wm2, albedo, nub_ef, altitud_m, ts, t_manto_c)
    return {"t_superficie": ts, "fusion_mm_h": 0.0, "neto_wm2": fs["neto"], "flujos": fs}


# ------------------------------------------------------------------- estado
def clasifica(horas: list[dict]) -> list[dict]:
    """Estado de la superficie hora a hora.

    `horas`, de la más antigua a la más reciente, cada una con lo que devuelve
    `superficie()` (t_superficie, fusion_mm_h) más nevada_cm y viento10_ms.
    Devuelve, por hora, el estado y lo que lo explica. Estados (los de la
    web): polvo, primavera, blanda, dura, transformada.

    La máquina de estados sigue el ciclo real de la nieve: funde → (noche)
    rehiela o no → vuelve a fundir. «Primavera» es fundir sobre una superficie
    que rehieló la noche anterior y antes de que la fusión del ciclo pase de
    PRIMAVERA_MAX_MM; «blanda» es fundir sin rehielo previo o ya pasada;
    «dura» es la rehelada; «transformada» es la nieve vieja que ni funde ni
    acaba de caer; «polvo», la nueva que nada ha tocado todavía.
    """
    fuera = []
    desde_nevada_h = None          # horas desde la última nevada que cuenta
    fusion_desde_nevada = 0.0
    viento_max_desde_nevada = 0.0
    ultima_fusion_h = None         # índice de la última hora fundiendo
    ts_min_desde_fusion = 0.0      # mínimo de T_sup desde la última fusión
    horas_rehelada = 0             # seguidas con T_sup ≤ REHIELO_C
    rehielo_previo = False         # ¿la superficie rehieló antes de este ciclo?
    fusion_ciclo = 0.0
    for i, h in enumerate(horas):
        nevada = h.get("nevada_cm") or 0.0
        ts = h["t_superficie"]
        fus = h["fusion_mm_h"]
        viento = h.get("viento10_ms") or 0.0
        if nevada >= 1.0:
            desde_nevada_h = 0
            fusion_desde_nevada = 0.0
            viento_max_desde_nevada = 0.0
        elif desde_nevada_h is not None:
            desde_nevada_h += 1
        if desde_nevada_h is not None:
            fusion_desde_nevada += fus
            viento_max_desde_nevada = max(viento_max_desde_nevada, viento)

        horas_rehelada = horas_rehelada + 1 if ts <= REHIELO_C else 0
        fundiendo = fus >= FUNDE_MM_H
        if fundiendo:
            if ultima_fusion_h is None or i - ultima_fusion_h > 3:
                # Ciclo nuevo: ¿rehieló la superficie desde la última fusión?
                rehielo_previo = ultima_fusion_h is not None and ts_min_desde_fusion <= REHIELO_C
                fusion_ciclo = 0.0
            fusion_ciclo += fus
            ultima_fusion_h = i
            ts_min_desde_fusion = 0.0
        else:
            ts_min_desde_fusion = min(ts_min_desde_fusion, ts)

        ventana = horas[max(0, i - 23):i + 1]
        nieve_24h = sum((x.get("nevada_cm") or 0.0) for x in ventana)
        fusion_24h = sum(x["fusion_mm_h"] for x in ventana)
        fusion_corteza = sum(x["fusion_mm_h"] for x in horas[max(0, i - CORTEZA_HORAS + 1):i + 1])
        viento_max_24h = max((x.get("viento10_ms") or 0.0) for x in ventana)
        rehelada = horas_rehelada >= HORAS_REHIELO

        factores = []
        if nieve_24h >= POLVO_CM_24H:
            estado = "polvo"
            factores.append(f"{nieve_24h:.0f} cm de nieve nueva en 24 h")
        elif (desde_nevada_h is not None and desde_nevada_h <= POLVO_HORAS
              and fusion_desde_nevada < POLVO_FUSION_MM
              and viento_max_desde_nevada < VIENTO_TRANSPORTE):
            estado = "polvo"
            factores.append(f"nevada hace {desde_nevada_h} h y no ha fundido ni venteado")
        elif fundiendo:
            if rehielo_previo and fusion_ciclo <= PRIMAVERA_MAX_MM:
                estado = "primavera"
                factores.append(f"rehelada esta noche y fundiendo ahora ({fus:.1f} mm/h): en su punto")
            else:
                estado = "blanda"
                factores.append("fundiendo sin haber rehelado antes: pesada" if not rehielo_previo
                                else f"lleva {fusion_ciclo:.0f} mm fundidos en este ciclo: ya pesada")
        elif rehelada and fusion_corteza >= FUSION_RECIENTE_MM:
            # Fundió en los últimos días y el agua se ha vuelto a helar: costra.
            # La nieve fría que no ha fundido no es «dura»: no tiene costra.
            estado = "dura"
            factores.append(f"fundió ({fusion_corteza:.0f} mm en {CORTEZA_HORAS} h) y la superficie "
                            f"está a {ts:.1f} °C: costra de rehielo")
        elif not rehelada and fusion_24h >= FUSION_RECIENTE_MM:
            estado = "blanda"
            factores.append(f"húmeda: fundió {fusion_24h:.0f} mm en 24 h y aún no ha rehelado")
        else:
            estado = "transformada"
            factores.append("nieve asentada, sin fusión en las últimas 24 h"
                            if desde_nevada_h is None else f"nieve de {desde_nevada_h / 24:.0f} días, sin fusión reciente")
        if viento_max_24h >= VIENTO_PLACA:
            factores.append(f"viento de {viento_max_24h * 3.6:.0f} km/h: puede haber placa y zonas peladas")
        elif viento_max_24h >= VIENTO_TRANSPORTE and nieve_24h >= 1.0:
            factores.append(f"viento de {viento_max_24h * 3.6:.0f} km/h: transporte de nieve nueva")

        fuera.append({"estado": estado, "factores": factores,
                      "t_superficie": round(ts, 1), "fusion_mm_h": round(fus, 2),
                      "fusion_24h_mm": round(fusion_24h, 1), "nieve_nueva_24h_cm": round(nieve_24h, 1),
                      "rehelada": bool(rehelada), "rehielo_previo": bool(rehielo_previo) if fundiendo else None,
                      "viento_max_24h_kmh": round(viento_max_24h * 3.6)})
    return fuera
