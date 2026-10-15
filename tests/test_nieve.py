"""Pruebas del modelo de nieve.

Sin red: los casos son fixtures sintéticos salvo donde se diga. Lo que fijan
es lo que la medición contra seis estaciones de la XEMA dejó establecido, y
sobre todo lo que NO se puede afirmar.
"""
from __future__ import annotations

import unittest
from pathlib import Path

from pipeline import nieve
class FusionHoraria(unittest.TestCase):
    def test_sin_temperatura_positiva_no_hay_aporte_termico(self):
        f = nieve.fusion_horaria(-5.0, 0.0, 6)
        self.assertEqual(f, 0.0)

    def test_es_lineal_en_los_dos_factores(self):
        """De esto depende que `_ajusta` pueda resolverse exacto en vez de por
        rejilla. Si alguien mete una no linealidad, la prueba lo frena."""
        t, rad = 3.0, 400.0
        a = nieve.fusion_horaria(t, rad, 6, 1.0, 0.0)
        b = nieve.fusion_horaria(t, rad, 6, 0.0, 1.0)
        for ft, fr in ((0.1, 0.001), (0.3, 0.004), (0.05, 0.0)):
            self.assertAlmostEqual(nieve.fusion_horaria(t, rad, 6, ft, fr),
                                   ft * a + fr * b, places=9)

    def test_la_nieve_fria_funde_menos_con_el_mismo_sol(self):
        """La nieve bajo cero gasta energía en calentarse antes de fundir."""
        templada = nieve.fusion_horaria(0.5, 600.0, 6, 0.0, 0.001)
        fria = nieve.fusion_horaria(-5.0, 600.0, 6, 0.0, 0.001)
        self.assertGreater(templada, fria)

    def test_la_nieve_nueva_refleja_mas_y_funde_menos(self):
        nueva = nieve.fusion_horaria(3.0, 600.0, 0, 0.0, 0.001)
        vieja = nieve.fusion_horaria(3.0, 600.0, 30, 0.0, 0.001)
        self.assertLess(nueva, vieja)
        self.assertAlmostEqual(nieve.albedo(0), nieve.ALBEDO_NIEVE_NUEVA)
        self.assertAlmostEqual(nieve.albedo(99), nieve.ALBEDO_NIEVE_VIEJA)


class ProcedenciaDeLosFactores(unittest.TestCase):
    """Lo que el módulo AFIRMA sobre sus propios factores.

    El fichero declaraba que estaban «calibrados contra el espesor de nieve
    medido en Bonaigua» con r = 0,815. Medido contra seis estaciones, los
    mismos factores dan r = 0,387: aquello eran 16 días de un emplazamiento.
    Estas pruebas impiden que la afirmación vuelva a colarse.
    """

    def test_los_factores_se_declaran_NO_validados(self):
        self.assertFalse(nieve.FACTORES_VALIDADOS)

    def test_el_asentamiento_esta_medido_pero_no_se_aplica(self):
        """Sumarlo contaría dos veces lo mismo: los factores de fusión ya
        absorben esa pérdida. Medido: sin él el sesgo es +0,49 cm/día; con él,
        +1,49."""
        self.assertFalse(nieve.ASENTAMIENTO_APLICADO)
        self.assertGreater(nieve.ASENTAMIENTO_MEDIDO_CM_DIA, 0.5)

    def test_exportar_no_recalibra_en_silencio(self):
        """`--exportar` reajustaba los factores en cada ejecución con 16 días
        de una estación, así que la producción cambiaba de parámetros según lo
        que hubiera en la caché. Ahora están fijados en el módulo."""
        fuente = Path(nieve.__file__).read_text()
        bloque = fuente[fuente.index('if "--exportar" in sys.argv'):]
        self.assertNotIn("calibrar(", bloque.split("elif")[0])

    def test_la_cabecera_no_promete_calibracion(self):
        self.assertIn("NO validados", nieve.__doc__)
        self.assertIn("SWE", nieve.__doc__)


class AjusteExacto(unittest.TestCase):
    """`_ajusta` resuelve el problema lineal con los tres parámetros
    obligados a ser no negativos. Antes era una rejilla cuyo óptimo caía en
    el borde inferior del rango de radiación, que es señal de rejilla mal
    puesta, no de óptimo."""

    @staticmethod
    def _caso(temps, rad, perdida):
        return ({"horas": [(t, rad) for t in temps],
                 "temp_media": sum(temps) / len(temps),
                 "temp_max": max(temps), "rad_media": rad}, perdida)

    def test_recupera_los_factores_de_un_caso_construido(self):
        """Si los datos se generan CON el modelo, el ajuste tiene que
        devolver los parámetros de partida."""
        ft, fr, asent = 0.2, 0.002, 0.5
        casos = []
        for temps, rad in (([2.0] * 48, 300.0), ([-1.0] * 48, 500.0),
                           ([5.0] * 24 + [-2.0] * 24, 400.0),
                           ([0.5] * 48, 100.0), ([8.0] * 48, 700.0)):
            r, _ = self._caso(temps, rad, 0.0)
            casos.append((r, nieve._perdida_modelada_horaria(r, ft, fr, asent)))
        got = nieve._ajusta(casos)
        self.assertAlmostEqual(got[0], ft, places=3)
        self.assertAlmostEqual(got[1], fr, places=5)
        self.assertAlmostEqual(got[2], asent, places=3)
        self.assertLess(got[3], 1e-6)

    def test_nunca_devuelve_factores_negativos(self):
        """Un factor de fusión negativo sería nieve que crece con el calor."""
        casos = [self._caso([6.0] * 48, 600.0, 0.0),
                 self._caso([4.0] * 48, 500.0, 0.0),
                 self._caso([2.0] * 48, 300.0, 1.0),
                 self._caso([0.0] * 48, 100.0, 2.0)]
        ft, fr, asent, _ = nieve._ajusta(casos)
        for v in (ft, fr, asent):
            self.assertGreaterEqual(v, 0.0)

    def test_la_media_diaria_subestima_la_fusion(self):
        """Es el fallo que invalidaba la calibración: la fusión es no lineal
        en la temperatura, así que aplicar el modelo a la media NO es lo mismo
        que aplicarlo a cada media hora y sumar. Un día de media -2 °C con
        +6 °C de tarde funde, y por la media no funde nada."""
        # media -1,5 °C y máxima +6: el día funde, la media dice que no
        r, _ = self._caso([-6.0] * 30 + [6.0] * 18, 0.0, 0.0)
        self.assertLess(r["temp_media"], 0.0)
        por_la_media = nieve._perdida_modelada(r, 0.15, 0.0, 0.0)
        hora_a_hora = nieve._perdida_modelada_horaria(r, 0.15, 0.0, 0.0)
        self.assertEqual(por_la_media, 0.0)
        self.assertGreater(hora_a_hora, 0.0)


class EstadoNieve(unittest.TestCase):
    def test_sin_historial_lo_dice_en_vez_de_inventar(self):
        self.assertEqual(nieve.estado_nieve([])["estado"], "sin datos")

    def test_nevada_reciente_da_polvo(self):
        h = [{"temp_c": -4.0, "radiacion_wm2": 0.0, "viento_ms": 2.0,
              "nevada_cm": 1.0, "dias_desde_nevada": 0.2} for _ in range(24)]
        r = nieve.estado_nieve(h)
        self.assertEqual(r["estado"], "polvo")
        self.assertTrue(r["factores"])

    def test_el_viento_fuerte_se_declara_aunque_no_cambie_el_estado(self):
        h = [{"temp_c": -4.0, "radiacion_wm2": 0.0,
              "viento_ms": nieve.VIENTO_PLACA + 2, "nevada_cm": 1.0,
              "dias_desde_nevada": 0.2} for _ in range(24)]
        r = nieve.estado_nieve(h)
        self.assertTrue(any("placa" in f for f in r["factores"]))


if __name__ == "__main__":
    unittest.main(verbosity=2)
