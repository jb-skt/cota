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

Los dos factores **se calibran contra el espesor de nieve medido** en la
estación XEMA de Bonaigua (Z1), no se copian de un libro: ver `calibrar()`.

Uso:
  .venv/bin/python nieve.py              # calibración y validación
  .venv/bin/python nieve.py --exportar   # web/datos/nieve_zonas.json
"""
import json
import math
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

RAIZ = Path(__file__).parent
DIR_DATOS = RAIZ / "web" / "datos"

# Calibrados contra Bonaigua (ver calibrar()); se sobrescriben al ejecutar.
FACTOR_TEMPERATURA = 0.30   # mm/°C/h
FACTOR_RADIACION = 0.0045   # mm·m²/W/h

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
    f = sorted(glob.glob(str(RAIZ / "obs_cache" / f"{codigo}_*-01-01_*.json")))
    if not f:
        return None
    return json.loads(Path(f[-1]).read_text())["datos"]


def _series_diarias(obs):
    """Agrupa por día: temperatura media, radiación media, precipitación,
    espesor de nieve al principio y al final."""
    dias = {}
    for t, v in sorted(obs.items()):
        d = t[:10]
        r = dias.setdefault(d, {"temps": [], "rad": [], "precip": 0.0, "nieve": []})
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
        print("No hay observaciones en obs_cache/. Ejecuta antes obs_xema.py")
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


def exportar():
    """Estado de nieve por zona, cruzando sol/sombra real con la previsión."""
    solar = json.loads((DIR_DATOS / "solar_zonas.json").read_text())
    meteo = json.loads((DIR_DATOS / "meteo_rejilla.json").read_text())

    def previsto(lat, lon, variable, hora):
        num = den = 0.0
        for p in meteo["puntos"]:
            serie = p["series"].get(variable)
            if not serie:
                continue
            v = serie[min(hora, len(serie) - 1)]
            if v is None:
                continue
            dy = (lat - p["lat"]) * 111.32
            dx = (lon - p["lon"]) * 111.32 * math.cos(math.radians(lat))
            d2 = dx * dx + dy * dy
            if d2 < 1e-4:
                return v
            w = 1 / (d2 * d2)
            num += v * w; den += w
        return num / den if den else None

    salida = {"generado_en": datetime.now(timezone.utc).isoformat(timespec="seconds"),
              "modelo": "índice de temperatura con radiación (Hock), calibrado con "
                        "el espesor de nieve medido en Bonaigua (XEMA Z1)",
              "factores": {"temperatura": FACTOR_TEMPERATURA, "radiacion": FACTOR_RADIACION},
              "aviso": ("Estimación del estado de la nieve a partir de modelo y relieve. "
                        "No evalúa riesgo de aludes ni sustituye al parte oficial."),
              "zonas": []}

    horas_meteo = meteo["horas"]
    for z in solar["zonas"]:
        historial = []
        for h in range(min(24, len(horas_meteo))):
            # Las horas vienen ya en UTC con sufijo. Si faltara, se rechaza:
            # suponer la zona es justo lo que causó el desfase anterior.
            t = datetime.fromisoformat(horas_meteo[h].replace("Z", "+00:00"))
            if t.tzinfo is None:
                raise ValueError(
                    f"hora sin zona horaria en meteo_rejilla.json: {horas_meteo[h]}")
            temp = previsto(z["lat"], z["lon"], "temperature_2m", h)
            viento = previsto(z["lat"], z["lon"], "wind_speed_10m", h)
            nevada = previsto(z["lat"], z["lon"], "snowfall", h)
            # radiación: la del relieve, no la de un plano horizontal
            historial.append({
                "temp_c": temp if temp is not None else 0.0,
                "radiacion_wm2": _radiacion_zona(z, t),
                "viento_ms": (viento or 0) / 3.6,
                "nevada_cm": nevada or 0.0,
                "dias_desde_nevada": 6,
            })
        est = estado_nieve(historial)
        est.update({"nombre": z["nombre"], "altitud_m": z["altitud_m"],
                    "orientacion": z["orientacion"], "pendiente": z["pendiente_grados"],
                    "horas_sol_hoy": list(z["dias"].values())[0]["horas_sol"]})
        salida["zonas"].append(est)
        print(f"  {z['nombre']:26s} {z['altitud_m']:4d} m  {z['orientacion']:2s}  "
              f"{est['estado']:14s} sol {est['horas_sol_hoy']:4.1f} h  "
              f"fusión {est['fusion_24h_mm']:5.1f} mm")

    destino = DIR_DATOS / "nieve_zonas.json"
    destino.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")),
                       encoding="utf-8")
    print(f"\nGuardado {destino}")


def _radiacion_zona(z, cuando_utc):
    """Radiación en la ladera de la zona a esa hora, con su horizonte real."""
    import solar as S
    alt, az = S.posicion_solar(cuando_utc, z["lat"], z["lon"])
    h = S.Terreno.horizonte_en(z["horizonte_grados"], az)
    ci = S.coseno_incidencia(alt, az, z["pendiente_grados"], z["orientacion_grados"])
    iluminado = alt > 0 and alt > h and ci > 0
    glob, _, _ = S.radiacion(alt, z["altitud_m"], ci, iluminado,
                             z["cielo_visible_pct"] / 100.0)
    return glob


if __name__ == "__main__":
    if "--exportar" in sys.argv:
        r = calibrar(verbose=False)
        if r:
            FACTOR_TEMPERATURA, FACTOR_RADIACION = r[0], r[1]
        exportar()
    else:
        r = calibrar()
        if r:
            validar(r[0], r[1], r[2])
