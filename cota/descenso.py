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
# 1.1 · la incertidumbre declarada pasa a estar MEDIDA contra observación real
#       en vez de estimada. Ver `validacion_descenso.py`.
# 1.2 · el suelo del gradiente sube de 1,6 a 2,0 °C/km al medir cuatro
#       temporadas de invierno, que es la estación del producto. Ver
#       `inversion_termica.py` y docs/COTA_MOUNTAIN_MODEL.md §5.
VERSION = "1.2"

# Gradiente de reserva cuando no hay perfil. Es el estándar de atmósfera
# tipo. Se usa SÓLO si faltan los niveles de presión, y se declara.
GRADIENTE_RESERVA = -6.5          # °C/km
GRADIENTE_RESERVA_INCERT = 2.5    # °C/km: en montaña la dispersión real es alta

# Límites físicos del gradiente admisible. Fuera de esto, el perfil no es
# creíble (suele indicar niveles bajo tierra) y se cae al de reserva.
GRADIENTE_MIN, GRADIENTE_MAX = -12.0, 4.0

# Niveles de presión que se buscan en el perfil, de abajo arriba. No todos los
# modelos publican los mismos: el GFS da 900 hPa, el IFS abierto 925.
NIVELES_PERFIL = ("925", "900", "850", "700")

# ---------------------------------------------------- incertidumbre MEDIDA
#
# Estos dos números no son estimaciones: salen de comparar 637 previsiones
# del GFS contra las observaciones de siete estaciones de la XEMA entre
# 1.029 y 2.519 m, del 5 al 14 de octubre de 2026 (`validacion_descenso.py`).
#
# INCERT_GRADIENTE_MIN · el perfil vertical del modelo reproduce bien el
#   ritmo del gradiente real (correlación 0,69; capta el ciclo diurno), pero
#   con una diferencia típica de 1,59 °C/km frente al gradiente observado
#   entre estaciones (percentil 68 de |modelo − observado|). El suelo
#   anterior, 0,4 °C/km, salía del residuo del ajuste de tres niveles y era
#   demasiado optimista: declaraba una precisión que no existe.
#
#   Vale 2,0 y no 1,6 por una razón medida: los 1,59 son de octubre, y COTA
#   es un producto de invierno. `inversion_termica.py` midió CINCO temporadas
#   completas (36.479 instantes, nov-abr de 2021-22 a 2025-26) y la dispersión
#   del gradiente observado pasa de 2,45 °C/km en octubre a 3,06 en invierno,
#   un factor 1,25. Aplicado al suelo da 1,59 × 1,25 ≈ 2,0.
#
#   ESTO ES UNA EXTRAPOLACIÓN, y conviene que se sepa: supone que el error de
#   representatividad del perfil crece en proporción a la dispersión del
#   gradiente real. No está medido en invierno, porque medirlo exige datos de
#   modelo de invierno y NOMADS sólo conserva nueve días. Comprobado que no
#   infla la barra donde sí hay medición: en octubre la cobertura pasa del
#   67,5 % al 69,7 %, que sigue siendo una desviación típica. Declarar algo
#   de más es el lado seguro del error; ya nos pasó al contrario.
#
# INCERT_MODELO_2M · con desnivel CERO el error no se anula. El GFS tiene su
#   propio error de temperatura a 2 m en este terreno, y la validación lo mide
#   en 1,8 °C. No lo causa el descenso ni el descenso lo puede arreglar, pero
#   forma parte de la incertidumbre del valor publicado y hay que declararlo.
#
#   De esos 1,8 °C, 0,95 son variabilidad espacial IRREDUCIBLE: es lo que
#   difieren entre sí Bonaigua, Lac Redon y Sasseuva, que están a 36 m de
#   altitud unas de otras pero en valles distintos. Ninguna corrección por
#   cota puede explicar eso. Quedan ~1,53 °C de error del modelo propiamente
#   dicho. Los dos números se midieron en temporadas distintas, así que la
#   descomposición es orientativa.
INCERT_GRADIENTE_MIN = 2.0        # °C/km
INCERT_MODELO_2M = 1.8            # °C

# Suelo de precisión de cualquier modelo que sólo mire la altitud, medido
# sobre 36.479 instantes de cinco temporadas: desviación típica media entre
# tres estaciones separadas 36 m en vertical y kilómetros en horizontal. Es el
# 57 % del MAE que el descenso ya consigue (1,66 °C), así que más de la mitad
# del error que queda NO se arregla afinando el gradiente. No entra en el
# cálculo: está aquí para que nadie prometa una precisión por debajo de esto.
SUELO_IRREDUCIBLE_C = 0.95

# Techo del método, y es el número más duro de todos. Con SÓLO observación y
# sin modelo de por medio: predecir la temperatura de Bonabé (1.691 m) desde
# las demás estaciones, por ajuste lineal en altitud, falla 1,26 °C de media
# (RMSE 1,64; p95 3,38) sobre 7.276 instantes de la temporada 2025-26.
#
# Eso es lo que cuesta la hipótesis «altitud y nada más» en un punto donde no
# hay termómetro, que es exactamente la situación del producto. El descenso
# mide 1,66 °C de MAE CON el error del modelo incluido: está a 0,4 °C de lo
# que conseguiría un modelo perfecto con este mismo método. Afinar el modelo
# puede ganar esos 0,4; bajar de 1,26 pide otra cosa.
TECHO_SOLO_ALTITUD_C = 1.26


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

    `perfil` admite temperatura_925hPa/900hPa/850hPa/700hPa y altura_925hPa/…
    Se usan los niveles que haya: el GFS publica 900 hPa y el IFS 925, y
    ninguno de los dos se traduce al otro.

    Se ajusta una recta por mínimos cuadrados sobre los niveles que haya. Con
    dos niveles es una simple pendiente; con tres, el ajuste amortigua el
    ruido y además da una medida de dispersión que sirve de incertidumbre.
    """
    puntos: list[tuple[float, float]] = []
    usados: list[str] = []
    for nivel in NIVELES_PERFIL:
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
        incert = max(INCERT_GRADIENTE_MIN, rms * 2.0)
    else:
        incert = INCERT_GRADIENTE_MIN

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
    """Temperatura trasladada a la cota real, y la incertidumbre QUE AÑADE
    el traslado.

    Crece con el desnivel corregido: trasladar 50 m es casi gratis; trasladar
    1.200 m acumula error de verdad, y hay que decirlo. Con desnivel cero no
    añade nada, porque no se ha trasladado nada.

    Ojo: esto NO es la incertidumbre del valor publicado. El modelo ya traía
    la suya antes de que nadie lo trasladase. Para la cifra completa, que es
    la que debe llegar al usuario, está `incertidumbre_total`.
    """
    dz_km = (altitud_real_m - altitud_modelo_m) / 1000.0
    t = t_modelo_c + grad.valor_c_km * dz_km
    incert = abs(dz_km) * grad.incertidumbre_c_km
    return round(t, 2), round(incert, 2)


def incertidumbre_total(altitud_modelo_m: float, altitud_real_m: float,
                        grad: Gradiente) -> tuple[float, float, float]:
    """Incertidumbre del valor publicado: (total, parte del modelo, parte del
    traslado).

    Se suman en cuadratura porque son errores independientes: que el GFS se
    equivoque medio grado en su celda no tiene nada que ver con que el
    gradiente del perfil no sea el del suelo.

    Validado: con estos dos términos, la observación real cae dentro de la
    barra en el 66 % de los 637 casos medidos, que es lo que corresponde a una
    desviación típica. Con el suelo anterior caía en el 21 %.
    """
    dz_km = (altitud_real_m - altitud_modelo_m) / 1000.0
    traslado = abs(dz_km) * grad.incertidumbre_c_km
    total = (INCERT_MODELO_2M ** 2 + traslado ** 2) ** 0.5
    return round(total, 2), INCERT_MODELO_2M, round(traslado, 2)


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
        t, _ = temperatura_en_cota(t2m.value, orog.value, altitud_real_m, grad)
        total, del_modelo, del_traslado = incertidumbre_total(
            orog.value, altitud_real_m, grad)
        salida.append(derivada(
            "temperatura_cota", t,
            f"de {t2m.value:.2f} °C en la orografía del modelo ({orog.value:.0f} m) "
            f"a {altitud_real_m:.0f} m con {grad.valor_c_km:.2f} °C/km; "
            f"incertidumbre ±{total:.2f} °C "
            f"(±{del_modelo:.1f} propia del modelo a 2 m, "
            f"±{del_traslado:.2f} del traslado de altitud)"))
    return salida


def resumen(grad: Gradiente, t_modelo: float, z_modelo: float,
            z_real: float) -> str:
    """Explicación en una frase de cómo se obtuvo el valor, para la API."""
    t, _ = temperatura_en_cota(t_modelo, z_modelo, z_real, grad)
    incert, _, _ = incertidumbre_total(z_modelo, z_real, grad)
    tipo = "inversión térmica" if grad.es_inversion else "gradiente normal"
    return (f"{t:.1f} °C a {z_real:.0f} m · partiendo de {t_modelo:.1f} °C en la "
            f"orografía del modelo ({z_modelo:.0f} m), {tipo} de "
            f"{grad.valor_c_km:.2f} °C/km obtenido por {grad.metodo}"
            f"{' (' + ', '.join(grad.niveles) + ')' if grad.niveles else ''} · "
            f"incertidumbre ±{incert:.1f} °C")
