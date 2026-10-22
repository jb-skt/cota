"""Pruebas del descenso por altitud.

Sin red: todos los perfiles son fixtures. El perfil «real» procede de una
descarga verdadera de GFS sobre el Pirineo (pasada 2026-10-14 00Z, +12 h) y
está anotado como tal.
"""
from __future__ import annotations

import unittest
from datetime import datetime, timezone

from cota import descenso
from cota.contrato import Prevision, UNIDADES
from cota.descenso import (GRADIENTE_RESERVA, Gradiente, desciende,
                           gradiente_local, incertidumbre_total, resumen,
                           temperatura_en_cota)

UTC = timezone.utc

# Perfil medido de verdad: GFS 0,25°, pasada 2026-10-14 00Z, +12 h, Pirineo.
PERFIL_REAL = {
    "temperatura_900hPa": 19.61, "altura_900hPa": 1131.99,
    "temperatura_850hPa": 15.81, "altura_850hPa": 1617.75,
    "temperatura_700hPa": 5.39,  "altura_700hPa": 3232.09,
}


def _prev(variable, valor, **kw):
    base = dict(provider_id="noaa", model_id="gfs_0p25",
                run_id="noaa:gfs_0p25:2026-10-14T00:00:00Z",
                run_time_utc=datetime(2026, 10, 14, tzinfo=UTC),
                valid_time_utc=datetime(2026, 10, 14, 12, tzinfo=UTC),
                ingested_at_utc=datetime(2026, 10, 14, 8, tzinfo=UTC),
                latitude=42.7, longitude=0.96, elevation_m=None,
                variable=variable, value=valor, unit=UNIDADES[variable],
                quality_status="ok", source_reference="fixture://gfs")
    base.update(kw)
    return Prevision(**base)


class TestGradiente(unittest.TestCase):
    def test_perfil_real_da_gradiente_plausible(self):
        g = gradiente_local(PERFIL_REAL)
        self.assertEqual(g.metodo, "perfil_vertical_del_modelo")
        self.assertEqual(len(g.niveles), 3)
        # troposfera libre: entre -5 y -8 °C/km es lo esperable
        self.assertTrue(-8.0 < g.valor_c_km < -5.0, g.valor_c_km)
        self.assertGreater(g.incertidumbre_c_km, 0)

    def test_dos_niveles_bastan(self):
        g = gradiente_local({k: v for k, v in PERFIL_REAL.items() if "700" not in k})
        self.assertEqual(len(g.niveles), 2)
        self.assertEqual(g.metodo, "perfil_vertical_del_modelo")

    def test_sin_perfil_cae_al_estandar_y_lo_declara(self):
        g = gradiente_local({})
        self.assertEqual(g.valor_c_km, GRADIENTE_RESERVA)
        self.assertEqual(g.metodo, "estandar_atmosfera_tipo")
        self.assertIn("estándar", g.nota)

    def test_perfil_absurdo_no_se_usa(self):
        """Un nivel bajo tierra da un gradiente imposible. Se descarta en vez
        de propagar el disparate."""
        g = gradiente_local({"temperatura_900hPa": -40.0, "altura_900hPa": 1000.0,
                             "temperatura_850hPa": 30.0, "altura_850hPa": 1100.0})
        self.assertEqual(g.metodo, "estandar_atmosfera_tipo")
        self.assertIn("fuera de rango", g.nota)

    def test_detecta_inversion(self):
        g = gradiente_local({"temperatura_900hPa": 0.0, "altura_900hPa": 1000.0,
                             "temperatura_850hPa": 2.0, "altura_850hPa": 1600.0})
        self.assertTrue(g.es_inversion)
        self.assertGreater(g.valor_c_km, 0)


class TestTraslado(unittest.TestCase):
    def test_subir_enfria(self):
        g = Gradiente(-6.5, "prueba", (), 1.0)
        t, _ = temperatura_en_cota(10.0, 1000.0, 2000.0, g)
        self.assertAlmostEqual(t, 3.5, places=2)

    def test_bajar_calienta(self):
        g = Gradiente(-6.5, "prueba", (), 1.0)
        t, _ = temperatura_en_cota(10.0, 2000.0, 1000.0, g)
        self.assertAlmostEqual(t, 16.5, places=2)

    def test_sin_desnivel_no_cambia_ni_añade_incertidumbre(self):
        g = Gradiente(-6.5, "prueba", (), 2.0)
        t, incert = temperatura_en_cota(10.0, 1500.0, 1500.0, g)
        self.assertAlmostEqual(t, 10.0, places=6)
        self.assertAlmostEqual(incert, 0.0, places=6)

    def test_la_incertidumbre_crece_con_el_desnivel(self):
        """Trasladar 50 m es casi gratis; trasladar 1.200 m, no. Decirlo es
        parte del resultado."""
        g = Gradiente(-6.5, "prueba", (), 1.5)
        _, poco = temperatura_en_cota(10.0, 1500.0, 1550.0, g)
        _, mucho = temperatura_en_cota(10.0, 1500.0, 2700.0, g)
        self.assertLess(poco, 0.2)
        self.assertGreater(mucho, 1.5)
        self.assertGreater(mucho, poco * 10)


class TestDesciende(unittest.TestCase):
    def setUp(self):
        self.base = {
            "temperatura_2m": _prev("temperatura_2m", 16.85),
            "altitud_modelo_m": _prev("altitud_modelo_m", 1865.0),
        }

    def test_marca_las_derivadas_como_tales(self):
        d = desciende(self.base, PERFIL_REAL, 2468.0, "baqueira-alta")
        self.assertTrue(d)
        for p in d:
            self.assertTrue(p.es_derivada, f"{p.variable} sin método de derivación")
            self.assertEqual(p.derivation_method, "descenso_altitud_perfil_vertical")
            self.assertTrue(p.input_references, "sin referencias de entrada")
            self.assertEqual(p.elevation_m, 2468.0)

    def test_produce_temperatura_y_gradiente(self):
        vs = {p.variable for p in desciende(self.base, PERFIL_REAL, 2468.0, "x")}
        self.assertIn("temperatura_cota", vs)
        self.assertIn("gradiente_termico", vs)

    def test_la_cima_sale_mas_fria_que_la_base(self):
        alta = [p for p in desciende(self.base, PERFIL_REAL, 2599.0, "alta")
                if p.variable == "temperatura_cota"][0]
        baja = [p for p in desciende(self.base, PERFIL_REAL, 1474.0, "baja")
                if p.variable == "temperatura_cota"][0]
        self.assertLess(alta.value, baja.value)
        # ~1.100 m de desnivel con unos -6,7 °C/km: del orden de 7-8 °C
        self.assertGreater(baja.value - alta.value, 6.0)
        self.assertLess(baja.value - alta.value, 10.0)

    def test_sin_orografia_no_inventa_temperatura(self):
        """Sin saber desde qué altura se desciende, no se puede descender.
        Se devuelve el gradiente, pero NO una temperatura falsa."""
        d = desciende({"temperatura_2m": _prev("temperatura_2m", 16.85)},
                      PERFIL_REAL, 2468.0, "x")
        vs = {p.variable for p in d}
        self.assertIn("gradiente_termico", vs)
        self.assertNotIn("temperatura_cota", vs)

    def test_sin_temperatura_no_devuelve_nada(self):
        self.assertEqual(desciende({}, PERFIL_REAL, 2468.0, "x"), [])

    def test_la_explicacion_cita_el_metodo_y_la_incertidumbre(self):
        g = gradiente_local(PERFIL_REAL)
        txt = resumen(g, 16.85, 1865.0, 2468.0)
        self.assertIn("orografía del modelo", txt)
        self.assertIn("incertidumbre", txt)
        self.assertIn("900 hPa", txt)


class TestAireLibre(unittest.TestCase):
    """v1.3: una cima que sobresale del relieve del modelo se mezcla con la
    temperatura del aire libre a su altura (medicion/aire_libre.py)."""

    def test_aire_libre_interpola_entre_850_y_700(self):
        z = (PERFIL_REAL["altura_850hPa"] + PERFIL_REAL["altura_700hPa"]) / 2
        t = descenso.temperatura_aire_libre(PERFIL_REAL, z)
        self.assertAlmostEqual(t, (15.81 + 5.39) / 2, places=6)

    def test_sin_850_o_700_no_hay_aire_libre(self):
        perfil = {k: v for k, v in PERFIL_REAL.items() if "700" not in k}
        self.assertIsNone(descenso.temperatura_aire_libre(perfil, 2400.0))

    def test_el_peso_del_suelo_va_de_uno_a_cero_con_lo_que_sobresale(self):
        desde, hasta = descenso.AIRE_LIBRE_DESDE_M, descenso.AIRE_LIBRE_HASTA_M
        self.assertEqual(descenso.peso_suelo(2000.0, 1500.0), 1.0)      # valle
        self.assertEqual(descenso.peso_suelo(2000.0, 2000.0 + desde), 1.0)
        self.assertEqual(descenso.peso_suelo(2000.0, 2000.0 + hasta), 0.0)
        medio = descenso.peso_suelo(2000.0, 2000.0 + (desde + hasta) / 2)
        self.assertAlmostEqual(medio, 0.5, places=6)

    def test_en_el_valle_es_el_descenso_de_siempre(self):
        g = gradiente_local(PERFIL_REAL)
        t, _ = temperatura_en_cota(16.85, 1865.0, 1474.0, g)
        self.assertEqual(descenso.temperatura_en_punto(16.85, 1865.0, 1474.0, g, PERFIL_REAL), t)

    def test_en_una_cima_muy_por_encima_es_el_aire_libre(self):
        g = gradiente_local(PERFIL_REAL)
        alt = 1865.0 + descenso.AIRE_LIBRE_HASTA_M + 100
        t = descenso.temperatura_en_punto(16.85, 1865.0, alt, g, PERFIL_REAL)
        self.assertAlmostEqual(t, descenso.temperatura_aire_libre(PERFIL_REAL, alt), places=2)

    def test_en_medio_queda_entre_los_dos(self):
        g = gradiente_local(PERFIL_REAL)
        alt = 1865.0 + (descenso.AIRE_LIBRE_DESDE_M + descenso.AIRE_LIBRE_HASTA_M) / 2
        desc, _ = temperatura_en_cota(16.85, 1865.0, alt, g)
        libre = descenso.temperatura_aire_libre(PERFIL_REAL, alt)
        t = descenso.temperatura_en_punto(16.85, 1865.0, alt, g, PERFIL_REAL)
        self.assertAlmostEqual(t, (desc + libre) / 2, places=2)

    def test_sin_perfil_la_cima_se_queda_con_el_descenso(self):
        g = gradiente_local({})
        t, _ = temperatura_en_cota(16.85, 1865.0, 2600.0, g)
        self.assertEqual(descenso.temperatura_en_punto(16.85, 1865.0, 2600.0, g, {}), t)

    def test_la_nota_dice_cuanto_aire_libre_lleva(self):
        base = {"temperatura_2m": _prev("temperatura_2m", 16.85),
                "altitud_modelo_m": _prev("altitud_modelo_m", 1865.0)}
        nota = lambda alt: next(p.source_reference for p in
                                desciende(base, PERFIL_REAL, alt, "x")
                                if p.variable == "temperatura_cota")
        self.assertIn("100 % aire libre", nota(2600.0))
        self.assertNotIn("aire libre", nota(1474.0))


if __name__ == "__main__":
    unittest.main(verbosity=2)


class IncertidumbreMedida(unittest.TestCase):
    """La incertidumbre declarada tiene que ser la MEDIDA, no una estimación.

    Estas pruebas fijan lo que la validación contra la XEMA dejó establecido
    (`validacion_descenso.py`, 637 casos, 7 estaciones, 1.029–2.519 m). Si
    alguien baja estos números sin volver a medir, la prueba lo frena: una
    barra de error demasiado estrecha es una afirmación falsa, no un detalle.
    """

    def test_el_suelo_nunca_promete_menos_error_que_el_irreducible(self):
        """Tres estaciones a 36 m de altitud unas de otras, en valles
        distintos, difieren 0,93 °C de desviación típica. Ninguna corrección
        por cota puede explicar eso, así que la barra declarada no puede bajar
        de ahí ni con desnivel cero: sería prometer lo imposible."""
        g = Gradiente(-6.5, "x", ("850 hPa",), descenso.INCERT_GRADIENTE_MIN)
        total, _, _ = incertidumbre_total(1500.0, 1500.0, g)
        self.assertGreater(total, descenso.SUELO_IRREDUCIBLE_C)

    def test_el_suelo_del_gradiente_es_el_medido_contra_observacion(self):
        # Con tres niveles perfectamente alineados el residuo del ajuste es
        # cero, y antes eso declaraba ±0,4 °C/km. La realidad medida son
        # 1,6 °C/km: el perfil del modelo no es el gradiente del suelo.
        g = gradiente_local({
            "temperatura_900hPa": 10.0, "altura_900hPa": 1000.0,
            "temperatura_850hPa": 5.0, "altura_850hPa": 1500.0,
            "temperatura_700hPa": -5.0, "altura_700hPa": 2500.0})
        self.assertAlmostEqual(g.valor_c_km, -10.0, places=2)
        self.assertGreaterEqual(g.incertidumbre_c_km, descenso.INCERT_GRADIENTE_MIN)

    def test_con_desnivel_cero_queda_el_error_propio_del_modelo(self):
        # El traslado no añade nada, pero el valor NO es exacto: el modelo
        # traía su propio error antes de que nadie lo trasladase.
        g = Gradiente(-6.5, "x", ("850 hPa",), 1.6)
        _, añade = temperatura_en_cota(10.0, 1500.0, 1500.0, g)
        self.assertAlmostEqual(añade, 0.0, places=6)
        total, del_modelo, del_traslado = incertidumbre_total(
            1500.0, 1500.0, g)
        self.assertAlmostEqual(del_traslado, 0.0, places=6)
        self.assertAlmostEqual(total, descenso.INCERT_MODELO_2M, places=2)
        self.assertEqual(del_modelo, descenso.INCERT_MODELO_2M)

    def test_los_dos_errores_se_suman_en_cuadratura_no_linealmente(self):
        # Son independientes: sumarlos linealmente exageraría la barra.
        g = Gradiente(-6.5, "x", ("850 hPa",), 2.0)
        total, modelo, traslado = incertidumbre_total(1500.0, 2500.0, g)
        self.assertAlmostEqual(traslado, 2.0, places=2)
        self.assertAlmostEqual(total, (modelo ** 2 + 2.0 ** 2) ** 0.5, places=2)
        self.assertLess(total, modelo + traslado)
        self.assertGreater(total, max(modelo, traslado))

    def test_la_nota_publicada_separa_las_dos_fuentes_de_error(self):
        # Quien lea el dato tiene que poder distinguir el error que trae el
        # modelo del que añade COTA. Mezclarlos oculta de quién es la culpa.
        base = {"temperatura_2m": _prev("temperatura_2m", 16.85),
                "altitud_modelo_m": _prev("altitud_modelo_m", 1865.0)}
        salida = desciende(base, PERFIL_REAL, 2200.0, "test")
        nota = next(p.source_reference for p in salida
                    if p.variable == "temperatura_cota")
        self.assertIn("propia del modelo", nota)
        self.assertIn("del traslado de altitud", nota)
