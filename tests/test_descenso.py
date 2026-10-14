"""Pruebas del descenso por altitud.

Sin red: todos los perfiles son fixtures. El perfil «real» procede de una
descarga verdadera de GFS sobre el Pirineo (pasada 2026-10-14 00Z, +12 h) y
está anotado como tal.
"""
from __future__ import annotations

import unittest
from datetime import datetime, timezone

from cota.contrato import Prevision, UNIDADES
from cota.descenso import (GRADIENTE_RESERVA, Gradiente, desciende,
                           gradiente_local, resumen, temperatura_en_cota)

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


if __name__ == "__main__":
    unittest.main(verbosity=2)
