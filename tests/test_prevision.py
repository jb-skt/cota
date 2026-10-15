"""export_prevision.py: cómo pasa el motor COTA de pasos de modelo a horas."""
import math
import unittest
from datetime import datetime, timedelta, timezone

from pipeline.export_prevision import a_hora, consenso_hora

T0 = datetime(2026, 10, 15, 0, tzinfo=timezone.utc)
H = lambda n: T0 + timedelta(hours=n)


class EjeHorario(unittest.TestCase):
    def setUp(self):
        self.pasos = {
            H(0): {"temperatura": 0.0, "precipitacion": None, "rachas": 20.0,
                   "visibilidad": 100.0, "u": 0.0, "v": -10.0},
            H(3): {"temperatura": 3.0, "precipitacion": 1.2, "rachas": 50.0,
                   "visibilidad": 10000.0, "u": 0.0, "v": -10.0},
        }

    def test_un_paso_publicado_se_devuelve_tal_cual(self):
        v, publicado = a_hora(self.pasos, H(3))
        self.assertTrue(publicado)
        self.assertEqual(v["temperatura"], 3.0)

    def test_la_temperatura_se_interpola_en_el_tiempo(self):
        v, publicado = a_hora(self.pasos, H(1))
        self.assertFalse(publicado)
        self.assertAlmostEqual(v["temperatura"], 1.0)

    def test_precipitacion_y_rachas_valen_para_todo_el_intervalo(self):
        # El modelo las da para (0, 3]: no se inventa una rampa dentro.
        v, _ = a_hora(self.pasos, H(1))
        self.assertEqual(v["precipitacion"], 1.2)
        self.assertEqual(v["rachas"], 50.0)

    def test_la_visibilidad_se_interpola_en_escala_logaritmica(self):
        v, _ = a_hora(self.pasos, H(1.5))
        self.assertAlmostEqual(v["visibilidad"], 1000.0, places=3)

    def test_un_hueco_de_mas_de_tres_horas_no_se_rellena(self):
        pasos = {H(0): {"temperatura": 0.0}, H(6): {"temperatura": 6.0}}
        v, _ = a_hora(pasos, H(3))
        self.assertIsNone(v.get("temperatura"))

    def test_fuera_de_la_pasada_no_hay_dato(self):
        v, _ = a_hora(self.pasos, H(5))
        self.assertIsNone(v.get("temperatura"))


class ConsensoDeUnaHora(unittest.TestCase):
    def test_visibilidad_por_mediana_logaritmica(self):
        # 200 m y 20 km: la media aritmética (10 km) escondería la niebla.
        c = consenso_hora({"a": {"temperatura": 2.0, "visibilidad": 200.0},
                           "b": {"temperatura": 2.0, "visibilidad": 20000.0}})
        self.assertAlmostEqual(c["visibilidad"], 2000.0, delta=10)

    def test_la_fase_sale_de_la_temperatura_en_la_cota(self):
        frio = consenso_hora({"a": {"temperatura": -2.0, "precipitacion": 1.0}})
        self.assertEqual(frio["fase"], "nieve")
        self.assertAlmostEqual(frio["nieve"], 1.0)
        templado = consenso_hora({"a": {"temperatura": 4.0, "precipitacion": 1.0}})
        self.assertEqual(templado["fase"], "lluvia")
        self.assertEqual(templado["nieve"], 0.0)

    def test_direccion_por_componentes_sin_salto_en_el_norte(self):
        # 350° y 10° son casi lo mismo: el promedio es el norte, no el sur.
        def comp(d, v=10.0):
            return {"u": -v * math.sin(math.radians(d)), "v": -v * math.cos(math.radians(d)),
                    "temperatura": 0.0}
        c = consenso_hora({"a": comp(350), "b": comp(10)})
        self.assertTrue(c["direccion"] >= 355 or c["direccion"] <= 5, c["direccion"])

    def test_rocio_desde_la_diferencia_del_modelo(self):
        c = consenso_hora({"a": {"temperatura": 5.0, "spread": 3.0}})
        self.assertEqual(c["rocio"], 2.0)

    def test_miembros_cuenta_los_modelos_con_temperatura(self):
        c = consenso_hora({"a": {"temperatura": 1.0}, "b": {"temperatura": 2.0},
                           "c": {"precipitacion": 0.0}})
        self.assertEqual(c["miembros"], 2)


if __name__ == "__main__":
    unittest.main()
