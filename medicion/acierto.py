#!/usr/bin/env python3
"""Tasa de acierto de COTA: lo que el esquiador entiende, no sólo el MAE.

El MAE dice «se equivoca 1,1 °C de media». Javier pregunta otra cosa: ¿de
cada diez veces, cuántas acierta? Para eso hace falta decir QUÉ es acertar, y
aquí se declara como convención propia de COTA (no es una norma externa):

  Temperatura    acierto si |previsto − medido| ≤ 2 °C (y, más exigente, ≤ 1 °C)
  Viento         acierto si coincide la categoría «en cristiano» que enseña la
                 web (calma, flojo, notable, fuerte, ventisca, temporal), y
                 aparte si coincide «¿se puede esquiar?»
  Precipitación  acierto si coincide «precipita o no» en las 3 h que acaban
                 en el instante (≥ 0,2 mm en 3 h, la resolución del pluviómetro)

En un mes seco casi todos los casos de precipitación son «no y no»: el
acierto sale alto sin decir nada. Por eso se publican también las cuentas
(aciertos con precipitación, fallos, falsas alarmas) y la probabilidad de
detección. Lo mismo con el viento: si todo fue calma, acertar «calma» es fácil;
se publica el reparto de lo observado.

Observación (XEMA):
- Viento: media y racha al mástil que tenga la estación, llevados a 10 m con
  el perfil logarítmico de `medicion/modelos.py` (z0 = 0,03 m, hipótesis
  declarada allí). Racha y media, como la web, con `max(media, 0,72 · racha)`.
- Precipitación: suma de las seis lecturas semihorarias de (t − 3 h, t]. La
  lectura de las HH:MM cubre la media hora que acaba entonces (convención ya
  usada en `medicion/modelos.py`). Si falta una, no hay caso.
  El pluviómetro de alta montaña capta mal la nieve con viento: con nieve, el
  «medido» se queda corto. Se dice, no se corrige.
"""
from __future__ import annotations

from datetime import timedelta

from medicion.modelos import altura_mastil, normaliza_viento
from pipeline.export_prevision import _dt

TOLERANCIA_C = 2.0
TOLERANCIA_FINA_C = 1.0
UMBRAL_PRECIP_MM = 0.2          # en 3 h

# Las mismas fronteras que vientoEnCristiano() en web/mundo/meteo.js. Si
# cambian allí, cambian aquí (lo comprueba tests/test_acierto.py).
CATEGORIAS_VIENTO = ((10, "calma"), (25, "flojo"), (40, "moderado"),
                     (60, "fuerte"), (80, "muyfuerte"), (float("inf"), "temporal"))
NO_ESQUIABLE = {"muyfuerte", "temporal"}


def categoria_viento(kmh: float | None, racha_kmh: float | None) -> str | None:
    if kmh is None and racha_kmh is None:
        return None
    v = max(kmh or 0.0, (racha_kmh or 0.0) * 0.72)
    return next(nombre for tope, nombre in CATEGORIAS_VIENTO if v < tope)


def _indice(cat: str) -> int:
    return [n for _, n in CATEGORIAS_VIENTO].index(cat)


def _clave(t) -> str:
    return t.strftime("%Y-%m-%dT%H:%M")


def viento_observado(fila: dict | None) -> tuple[float | None, float | None]:
    """(media, racha) en km/h a 10 m, o (None, None)."""
    if not fila:
        return None, None
    h, media, racha = altura_mastil(fila)
    if h is None:
        return None, None
    kmh = lambda ms: None if ms is None else normaliza_viento(ms, h) * 3.6
    return kmh(fila.get(media)), kmh(fila.get(racha))


def precip_observada_3h(tabla: dict, valida: str) -> float | None:
    t = _dt(valida)
    lecturas = [tabla.get(_clave(t - timedelta(minutes=30 * k)), {}).get("precip_mm")
                for k in range(6)]
    if any(v is None for v in lecturas):
        return None
    return round(sum(lecturas), 2)


def anade_observacion(vs: list[dict], tablas: dict[str, dict]) -> list[dict]:
    """Añade a cada caso ya verificado en temperatura el viento y la
    precipitación medidos (None si la estación no los da)."""
    fuera = []
    for c in vs:
        tabla = tablas.get(c["estacion"], {})
        v, r = viento_observado(tabla.get(c["valida"][:16]))
        fuera.append({**c, "viento_obs": v, "racha_obs": r,
                      "precip3h_obs": precip_observada_3h(tabla, c["valida"])})
    return fuera


def _pct(a: int, n: int) -> float | None:
    return round(100 * a / n, 1) if n else None


def acierto_temperatura(vs: list[dict], variantes) -> dict:
    fuera = {}
    for v in variantes:
        errs = [abs(c[f"error_{v}"]) for c in vs]
        fuera[v] = {"n": len(errs),
                    "acierto_2c_pct": _pct(sum(e <= TOLERANCIA_C for e in errs), len(errs)),
                    "acierto_1c_pct": _pct(sum(e <= TOLERANCIA_FINA_C for e in errs), len(errs))}
    return fuera


def acierto_viento(vs: list[dict], variantes) -> dict:
    fuera, reparto = {}, {}
    for v in variantes:
        cat = ok = cerca = esq = 0
        for c in vs:
            obs = categoria_viento(c.get("viento_obs"), c.get("racha_obs"))
            prev = categoria_viento(c.get(f"viento_{v}"), c.get(f"racha_{v}"))
            if obs is None or prev is None:
                continue
            cat += 1
            ok += obs == prev
            cerca += abs(_indice(obs) - _indice(prev)) <= 1
            esq += (obs in NO_ESQUIABLE) == (prev in NO_ESQUIABLE)
            if v == "cota_mediana":
                reparto[obs] = reparto.get(obs, 0) + 1
        fuera[v] = {"n": cat, "acierto_categoria_pct": _pct(ok, cat),
                    "a_una_categoria_pct": _pct(cerca, cat),
                    "acierto_esquiable_pct": _pct(esq, cat)}
    fuera["observado_por_categoria"] = {n: reparto[n] for _, n in CATEGORIAS_VIENTO
                                        if n in reparto}
    return fuera


def acierto_precipitacion(vs: list[dict], variantes) -> dict:
    fuera = {}
    for v in variantes:
        a = f = fa = s = 0      # acierto con precip., fallo, falsa alarma, seco y seco
        for c in vs:
            obs, prev = c.get("precip3h_obs"), c.get(f"precip3h_{v}")
            if obs is None or prev is None:
                continue
            o, p = obs >= UMBRAL_PRECIP_MM, prev >= UMBRAL_PRECIP_MM
            a += o and p
            f += o and not p
            fa += p and not o
            s += not o and not p
        n = a + f + fa + s
        fuera[v] = {"n": n, "acierto_pct": _pct(a + s, n),
                    "con_precipitacion": a, "fallos": f, "falsas_alarmas": fa,
                    "secos_acertados": s,
                    "deteccion_pct": _pct(a, a + f), "falsa_alarma_pct": _pct(fa, a + fa)}
    return fuera


def resume_acierto(vs: list[dict], modelos, plazos) -> dict:
    """Tasa de acierto global y, para el consenso COTA, por plazo."""
    var_t = tuple(modelos) + ("cota_publicada", "cota_mediana", "media_simple")
    # media_simple: candidata para el viento publicado (§5.14), medida al lado
    var_vp = tuple(modelos) + ("cota_mediana", "media_simple")
    r = {
        "criterio": {
            "temperatura": f"|error| ≤ {TOLERANCIA_C:g} °C (y ≤ {TOLERANCIA_FINA_C:g} °C)",
            "viento": "misma categoría «en cristiano» que la web; y misma respuesta a «¿se puede esquiar?»",
            "precipitacion": f"coincide «precipita o no» en 3 h (≥ {str(UMBRAL_PRECIP_MM).replace('.', ',')} mm)",
            "nota": "Convención de COTA, no norma externa. Con pocos días o un mes "
                    "seco, el acierto de viento y precipitación sale alto sin decir mucho: "
                    "mirar las cuentas y el reparto de lo observado.",
        },
        "temperatura": acierto_temperatura(vs, var_t),
        "viento": acierto_viento(vs, var_vp),
        "precipitacion": acierto_precipitacion(vs, var_vp),
        "por_plazo": {},
    }
    for a, b, nombre in plazos:
        sub = [c for c in vs if a <= c["plazo_h"] < b]
        if sub:
            r["por_plazo"][nombre] = _cota(sub)
    # La serie para seguir si funciona: día a día (UTC del instante previsto).
    r["por_dia"] = {d: _cota([c for c in vs if c["valida"][:10] == d])
                    for d in sorted({c["valida"][:10] for c in vs})}
    return r


def _cota(sub: list[dict]) -> dict:
    """El acierto del consenso COTA en un subconjunto de casos."""
    # La temperatura, la publicada (v1.1 de cota/consenso.py); viento y
    # precipitación siguen siendo la mediana de los modelos.
    # «viento_media»: la media de los tres, para decidir día a día si debe
    # sustituir a la mediana en el viento publicado (§5.14).
    return {"temperatura": acierto_temperatura(sub, ("cota_publicada",))["cota_publicada"],
            "viento": acierto_viento(sub, ("cota_mediana",))["cota_mediana"],
            "viento_media": acierto_viento(sub, ("media_simple",))["media_simple"],
            "precipitacion": acierto_precipitacion(sub, ("cota_mediana",))["cota_mediana"]}


def informe_acierto(r: dict) -> str:
    def f(x):
        return "  —  " if x is None else f"{x:5.1f}"
    L = ["TASA DE ACIERTO (criterio: " + r["criterio"]["temperatura"] + ")",
         f"{'':15s} {'T±2°C':>6s} {'T±1°C':>6s} {'viento':>6s} {'esquí':>6s} {'precip':>6s}  n(T/v/p)"]
    for v, t in r["temperatura"].items():
        vi = r["viento"].get(v, {})
        p = r["precipitacion"].get(v, {})
        L.append(f"  {v:13s} {f(t['acierto_2c_pct'])}% {f(t['acierto_1c_pct'])}% "
                 f"{f(vi.get('acierto_categoria_pct'))}% {f(vi.get('acierto_esquiable_pct'))}% "
                 f"{f(p.get('acierto_pct'))}%  {t['n']}/{vi.get('n', 0)}/{p.get('n', 0)}")
    p = r["precipitacion"]["cota_mediana"]
    L.append(f"  Precipitación COTA: {p['con_precipitacion']} aciertos con precipitación, "
             f"{p['fallos']} fallos, {p['falsas_alarmas']} falsas alarmas, "
             f"{p['secos_acertados']} secos acertados")
    L.append(f"  Viento observado por categoría: {r['viento']['observado_por_categoria']}")
    L.append("  Consenso COTA por plazo (T±2°C · viento · precip.):")
    for nombre, b in r["por_plazo"].items():
        L.append(f"    {nombre:10s} {f(b['temperatura']['acierto_2c_pct'])}% · "
                 f"{f(b['viento']['acierto_categoria_pct'])}% · "
                 f"{f(b['precipitacion']['acierto_pct'])}%  (n={b['temperatura']['n']})")
    L.append("  Consenso COTA por día (T±2°C · viento · precip.):")
    for dia, b in r["por_dia"].items():
        L.append(f"    {dia} {f(b['temperatura']['acierto_2c_pct'])}% · "
                 f"{f(b['viento']['acierto_categoria_pct'])}% · "
                 f"{f(b['precipitacion']['acierto_pct'])}%  (n={b['temperatura']['n']})")
    return "\n".join(L)


def resumen_web(r: dict, dias_para_decidir: int) -> dict:
    """Lo que enseña la web (`web/datos/acierto.json`): el acierto del
    consenso COTA, el del mejor modelo solo y la serie por día. Pequeño a
    propósito; el detalle queda en `resultado.json` de la rama `verificacion`."""
    if not r.get("casos") or "acierto" not in r:
        return {"casos": 0, "dias_para_decidir": dias_para_decidir,
                "nota": "Todavía no hay previsiones archivadas con su observación."}
    a = r["acierto"]
    t, vi, p = a["temperatura"], a["viento"], a["precipitacion"]
    mejor = r["lectura"]["mejor_modelo_solo"]
    return {
        "casos": r["casos"], "dias": r["dias"], "desde": r["desde"], "hasta": r["hasta"],
        "dias_para_decidir": dias_para_decidir,
        "suficiente_para_decidir": r["suficiente_para_decidir"],
        "estaciones": len(r["por_estacion"]),
        "criterio": a["criterio"],
        "cota": {
            "temperatura": {**t["cota_publicada"], "mae_c": r["global"]["cota_publicada"]["mae"]},
            "viento": vi["cota_mediana"],
            "precipitacion": p["cota_mediana"],
        },
        "mejor_modelo_solo": {"modelo": mejor, **t[mejor],
                              "mae_c": r["global"][mejor]["mae"]},
        "modelos_temperatura_2c_pct": {m: t[m]["acierto_2c_pct"] for m in t},
        "viento_observado_por_categoria": vi["observado_por_categoria"],
        "por_dia": [{"dia": d,
                     "n": b["temperatura"]["n"],
                     "temperatura_2c_pct": b["temperatura"]["acierto_2c_pct"],
                     "viento_pct": b["viento"]["acierto_categoria_pct"],
                     "precipitacion_pct": b["precipitacion"]["acierto_pct"],
                     # sin un tramo con precipitación, el acierto no dice nada
                     "hubo_precipitacion": (b["precipitacion"]["con_precipitacion"]
                                            + b["precipitacion"]["fallos"]) > 0,
                     "falsas_alarmas": b["precipitacion"]["falsas_alarmas"]}
                    for d, b in a["por_dia"].items()],
        "fuente": "Previsión archivada en cada actualización frente a los termómetros, "
                  "anemómetros y pluviómetros de la XEMA (Meteocat).",
    }
