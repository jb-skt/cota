"""Descenso por altitud: de la celda del modelo a la cota real.

El problema que resuelve, y conviene tenerlo presente: a 0,25° una celda mide
unos 28 × 20 km. **Todo el dominio esquiable de Baqueira cabe dentro de una
sola celda**, y el modelo además cree que el terreno de esa celda está a
~1.395 m, cuando la base real está a 1.474 m y las cimas a 2.600 m. Sin
corregir eso, los doce puntos de la estación devuelven el mismo número.

Qué hace este módulo:

1. Calcula el **gradiente térmico real** a partir del perfil vertical del
   propio modelo (niveles de 900, 850 y 700 hPa), en vez de suponer los
   6,5 °C/km del manual.
2. Traslada la temperatura desde la orografía del modelo hasta la altitud
   real del punto.
3. Declara el método, su versión, las entradas y **la incertidumbre**.

Qué NO hace, y es deliberado:

- No inventa diferencias por orientación ni por exposición al viento. El
  modelo no tiene resolución para justificarlas y fabricarlas sería simular
  una precisión inexistente.
- No descende precipitación ni nubosidad. Un gradiente térmico está
  respaldado por física sencilla y verificable; repartir precipitación por
  ladera, no.
"""
from __future__ import annotations

from dataclasses import dataclass

from .contrato import (Prevision, ahora_utc, evalua_calidad, UNIDADES)

METODO = "descenso_altitud_perfil_vertical"
VERSION = "1.0"

# Gradiente de reserva cuando no hay perfil. Es el estándar de atmósfera
# tipo. Se usa SÓLO si faltan los niveles de presión, y se declara.
GRADIENTE_RESERVA = -6.5          # °C/km
GRADIENTE_RESERVA_INCERT = 2.5    # °C/km: en montaña la dispersión real es alta

# Límites físicos del gradiente admisible. Fuera de esto, el perfil no es
# creíble (suele indicar niveles bajo tierra) y se cae al de reserva.
GRADIENTE_MIN, GRADIENTE_MAX = -12.0, 4.0


@dataclass(frozen=True)
class Gradiente:
    """Gradiente térmico con su procedencia y su incertidumbre."""
    valor_c_km: float           # negativo = la temperatura baja con la altura
    metodo: str
    niveles: tuple[str, ...]
    incertidumbre_c_km: float
    nota: str = ""

    @property
    def es_inversion(self) -> bool:
        return self.valor_c_km > 0


def gradiente_local(perfil: dict[str, float]) -> Gradiente:
    """Gradiente a partir de los niveles de presión disponibles.

    `perfil` admite temperatura_900hPa/850hPa/700hPa y altura_900hPa/…

    Se ajusta una recta por mínimos cuadrados sobre los niveles que haya. Con
    dos niveles es una simple pendiente; con tres, el ajuste amortigua el
    ruido y además da una medida de dispersión que sirve de incertidumbre.
    """
    puntos: list[tuple[float, float]] = []
    usados: list[str] = []
    for nivel in ("900", "850", "700"):
        t = perfil.get(f"temperatura_{nivel}hPa")
        z = perfil.get(f"altura_{nivel}hPa")
        if t is not None and z is not None:
            puntos.append((float(z), float(t)))
            usados.append(f"{nivel} hPa")

    if len(puntos) < 2:
        return Gradiente(GRADIENTE_RESERVA, "estandar_atmosfera_tipo", (),
                         GRADIENTE_RESERVA_INCERT,
                         "sin perfil vertical: se usa el gradiente estándar")

    n = len(puntos)
    sz = sum(z for z, _ in puntos)
    st = sum(t for _, t in puntos)
    szz = sum(z * z for z, _ in puntos)
    szt = sum(z * t for z, t in puntos)
    den = n * szz - sz * sz
    if abs(den) < 1e-9:
        return Gradiente(GRADIENTE_RESERVA, "estandar_atmosfera_tipo", (),
                         GRADIENTE_RESERVA_INCERT, "perfil degenerado")

    pendiente = (n * szt - sz * st) / den          # °C por metro
    grad = pendiente * 1000.0                      # °C por km

    # Dispersión de los residuos: con tres niveles da una incertidumbre real;
    # con dos el ajuste es exacto y se declara un mínimo honesto.
    corte = (st - pendiente * sz) / n
    resid = [t - (pendiente * z + corte) for z, t in puntos]
    if n > 2:
        rms = (sum(r * r for r in resid) / (n - 2)) ** 0.5
        incert = max(0.4, rms * 2.0)
    else:
        incert = 1.2

    if not (GRADIENTE_MIN <= grad <= GRADIENTE_MAX):
        return Gradiente(GRADIENTE_RESERVA, "estandar_atmosfera_tipo", tuple(usados),
                         GRADIENTE_RESERVA_INCERT,
                         f"gradiente calculado fuera de rango ({grad:.1f} °C/km); "
                         "probablemente el nivel queda bajo tierra")

    return Gradiente(round(grad, 3), "perfil_vertical_del_modelo", tuple(usados),
                     round(incert, 2),
                     f"ajuste por mínimos cuadrados sobre {n} niveles")


def temperatura_en_cota(t_modelo_c: float, altitud_modelo_m: float,
                        altitud_real_m: float, grad: Gradiente) -> tuple[float, float]:
    """Temperatura trasladada a la cota real, y su incertidumbre.

    La incertidumbre crece con el desnivel corregido: trasladar 50 m es casi
    gratis; trasladar 1.200 m acumula error de verdad, y hay que decirlo.
    """
    dz_km = (altitud_real_m - altitud_modelo_m) / 1000.0
    t = t_modelo_c + grad.valor_c_km * dz_km
    incert = abs(dz_km) * grad.incertidumbre_c_km
    return round(t, 2), round(incert, 2)


def desciende(base: dict[str, Prevision], perfil: dict[str, float],
              altitud_real_m: float, punto_id: str) -> list[Prevision]:
    """Genera las variables DERIVADAS para un punto a su altitud real.

    Devuelve previsiones marcadas con `derivation_method`, de modo que nunca
    puedan confundirse con lo que publicó el modelo.
    """
    t2m = base.get("temperatura_2m")
    orog = base.get("altitud_modelo_m")
    if t2m is None or t2m.value is None:
        return []

    grad = gradiente_local(perfil)
    salida: list[Prevision] = []
    refs = tuple(sorted({p.source_reference for p in base.values() if p}))

    def derivada(variable: str, valor: float, nota: str) -> Prevision:
        v, calidad = evalua_calidad(variable, valor)
        return Prevision(
            provider_id=t2m.provider_id, model_id=t2m.model_id, run_id=t2m.run_id,
            run_time_utc=t2m.run_time_utc, valid_time_utc=t2m.valid_time_utc,
            ingested_at_utc=ahora_utc(), latitude=t2m.latitude,
            longitude=t2m.longitude, elevation_m=altitud_real_m,
            variable=variable, value=v, unit=UNIDADES[variable],
            quality_status=calidad,
            source_reference=f"COTA · {punto_id} · {nota}",
            derivation_method=METODO, derivation_version=VERSION,
            input_references=refs)

    salida.append(derivada("gradiente_termico", grad.valor_c_km,
                           f"{grad.metodo} sobre {', '.join(grad.niveles) or 'sin niveles'}; "
                           f"incertidumbre ±{grad.incertidumbre_c_km} °C/km"))

    if orog is not None and orog.value is not None:
        t, incert = temperatura_en_cota(t2m.value, orog.value, altitud_real_m, grad)
        salida.append(derivada(
            "temperatura_cota", t,
            f"de {t2m.value:.2f} °C en la orografía del modelo ({orog.value:.0f} m) "
            f"a {altitud_real_m:.0f} m con {grad.valor_c_km:.2f} °C/km; "
            f"incertidumbre ±{incert:.2f} °C"))
    return salida


def resumen(grad: Gradiente, t_modelo: float, z_modelo: float,
            z_real: float) -> str:
    """Explicación en una frase de cómo se obtuvo el valor, para la API."""
    t, incert = temperatura_en_cota(t_modelo, z_modelo, z_real, grad)
    tipo = "inversión térmica" if grad.es_inversion else "gradiente normal"
    return (f"{t:.1f} °C a {z_real:.0f} m · partiendo de {t_modelo:.1f} °C en la "
            f"orografía del modelo ({z_modelo:.0f} m), {tipo} de "
            f"{grad.valor_c_km:.2f} °C/km obtenido por {grad.metodo}"
            f"{' (' + ', '.join(grad.niveles) + ')' if grad.niveles else ''} · "
            f"incertidumbre ±{incert:.1f} °C")
