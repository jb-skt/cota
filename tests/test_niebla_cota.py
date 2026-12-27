"""Humedad del aire a la altura de cada cota (pipeline/export_prevision.py)."""
import unittest

from pipeline.export_prevision import consenso_hora, humedad_en_cota

REG = {"altura_900hPa": 1000.0, "humedad_900hPa": 60.0, "altura_850hPa": 1500.0, "humedad_850hPa": 80.0,
       "altura_700hPa": 3000.0, "humedad_700hPa": 110.0}


class HumedadEnCota(unittest.TestCase):
    def test_interpola_entre_niveles_y_distingue_cotas(self):
        self.assertAlmostEqual(humedad_en_cota(REG, 1250), 70.0)
        self.assertAlmostEqual(humedad_en_cota(REG, 2250), 95.0)

    def test_no_pasa_de_100(self):
        self.assertEqual(humedad_en_cota(REG, 3000), 100.0)

    def test_fuera_del_perfil_o_sin_humedad_no_hay_dato(self):
        self.assertIsNone(humedad_en_cota(REG, 900))
        self.assertIsNone(humedad_en_cota({"altura_850hPa": 1500.0, "altura_700hPa": 3000.0}, 2000))

    def test_consenso_es_la_mediana(self):
        r = consenso_hora({m: {"temperatura": -2.0, "humedadCota": h}
                           for m, h in (("gfs_0p25", 99.0), ("ifs_oper_0p25", 70.0), ("icon_eu", 90.0))})
        self.assertEqual(r["humedadCota"], 90.0)


if __name__ == "__main__":
    unittest.main()
