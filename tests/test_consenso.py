"""Pruebas del modelo COTA (cota/consenso.py) y de la precipitación.

Lo que fijan, con su porqué:
- que el consenso sea la media corregida de sesgo y la mediana cuando los
  modelos discrepan: medido fuera de muestra con 31 días
  (docs/COTA_MOUNTAIN_MODEL.md §5.12);
- que el desacuerdo se publique, con umbrales atados al error medido;
- que la fase de la precipitación respete el umbral MEDIDO de +1,5 °C;
- que la intensidad sea de verdad mm/h y no mm por intervalo, que es el error
  de unidades (factor 6 en el IFS) que se encontró al montar la comparativa.
"""
from __future__ import annotations

import unittest
import unittest.mock

from cota import consenso as C
from cota.conectores.base import intensidad_horaria


class Consenso(unittest.TestCase):
    def test_si_discrepan_manda_la_mediana(self):
        """Un modelo que se dispara no arrastra a los otros dos."""
        r = C.consenso({"a": {"temperatura": 3.0}, "b": {"temperatura": 4.0},
                        "c": {"temperatura": 9.0}})
        self.assertEqual(r["temperatura"], 4.0)        # la media daría 5,3
        self.assertIn("mediana", r["metodo"])

    def test_si_coinciden_es_la_media(self):
        r = C.consenso({"gfs_0p25": {"temperatura": 3.0}, "ifs_oper_0p25": {"temperatura": 4.0},
                        "icon_eu": {"temperatura": 4.6}})
        self.assertAlmostEqual(r["temperatura"], round((3.0 + 4.0 + 4.6) / 3, 1))
        self.assertEqual(r["metodo"], "media de los modelos")

    def test_sin_correccion_de_sesgo(self):
        """§5.16: corregir el sesgo medido en otoño empeoraba fuera de muestra.
        Si se vuelve a meter uno, que sea pequeño y con su medición."""
        self.assertEqual(C.SESGO_MEDIDO, {})
        self.assertEqual(C.VERSION, "1.2")

    def test_un_sesgo_se_resta_si_lo_hay(self):
        with unittest.mock.patch.dict(C.SESGO_MEDIDO, {"gfs_0p25": -0.5}):
            self.assertAlmostEqual(C.temperatura_consenso({"gfs_0p25": 3.0, "ifs_oper_0p25": 4.0}), 3.75)

    def test_modelo_sin_sesgo_medido_no_se_corrige(self):
        r = C.consenso({"a": {"temperatura": 3.0}, "b": {"temperatura": 5.0}})
        self.assertEqual(r["temperatura"], 4.0)
        self.assertIn("media de los dos", r["metodo"])

    def test_un_solo_modelo_se_declara_sin_contraste(self):
        r = C.consenso({"a": {"temperatura": 3.0}, "b": {}})
        self.assertEqual(r["acuerdo"]["nivel"], "un_modelo")
        self.assertIn("sin contraste", r["metodo"])

    def test_sin_datos_no_inventa(self):
        r = C.consenso({"a": {}, "b": {}})
        self.assertIsNone(r["temperatura"])
        self.assertEqual(r["acuerdo"]["nivel"], "sin_datos")

    def test_banda_medida_se_ensancha_con_el_plazo_y_el_desacuerdo(self):
        """§5.15: la banda del consenso es la medida, no la de un modelo solo."""
        b = C.incertidumbre_consenso
        self.assertEqual(b(1.0, 3), C.BANDA_MEDIDA[0][0])
        self.assertEqual(b(2.0, 30), C.BANDA_MEDIDA[1][1])
        self.assertEqual(b(5.0, 100), C.BANDA_MEDIDA[3][2])
        self.assertLess(b(1.0, 3), b(5.0, 3))
        self.assertLessEqual(b(1.0, 3), b(1.0, 100))
        self.assertIsNone(b(1.0, None))
        self.assertIsNone(b(1.0, -1))

    def test_consenso_usa_la_banda_medida_con_tres_modelos_y_plazo(self):
        tres = {"a": {"temperatura": 3.0, "incertidumbre": 2.1},
                "b": {"temperatura": 4.0, "incertidumbre": 2.1},
                "c": {"temperatura": 4.5, "incertidumbre": 2.1}}
        self.assertEqual(C.consenso(tres, plazo_h=6)["incertidumbre"], C.BANDA_MEDIDA[0][0])
        # sin plazo, o con dos modelos, la de cada modelo como antes
        self.assertEqual(C.consenso(tres)["incertidumbre"], 2.1)
        dos = {k: v for k, v in tres.items() if k != "c"}
        self.assertEqual(C.consenso(dos, plazo_h=6)["incertidumbre"], 2.1)

    def test_umbrales_de_acuerdo(self):
        self.assertEqual(C.acuerdo_temperatura([4.0, 5.0, 5.5]).nivel, "coinciden")
        self.assertEqual(C.acuerdo_temperatura([4.0, 6.0, 7.0]).nivel, "discrepan_algo")
        self.assertEqual(C.acuerdo_temperatura([1.0, 4.0, 8.0]).nivel, "discrepan")

    def test_los_umbrales_estan_atados_al_error_medido(self):
        """«Coinciden» no puede ser más estricto que el error de UN modelo,
        ni «discrepan» más laxo que el doble: si alguien los cambia sin volver
        a medir, se rompe."""
        from cota.descenso import INCERT_MODELO_2M
        self.assertLessEqual(C.COINCIDEN_C, INCERT_MODELO_2M)
        self.assertLessEqual(C.DISCREPAN_C, 2 * INCERT_MODELO_2M)

    def test_el_desacuerdo_se_publica_con_su_cifra(self):
        r = C.consenso({"a": {"temperatura": 1.0}, "b": {"temperatura": 8.0},
                        "c": {"temperatura": 4.0}})
        self.assertEqual(r["acuerdo"]["dispersion"], 7.0)
        self.assertIn("7,0 °C", r["acuerdo"]["texto"])


class Precipitacion(unittest.TestCase):
    def test_fase_respeta_el_umbral_medido(self):
        self.assertEqual(C.fase(-3.0), "nieve")
        self.assertEqual(C.fase(0.5), "nieve")
        self.assertEqual(C.fase(1.0), "mixta")
        # +1,5 °C es MEDIDO: por encima no se acumuló nieve en cinco inviernos
        self.assertEqual(C.LLUVIA_DESDE_C, 1.5)
        self.assertEqual(C.fase(1.5), "lluvia")
        self.assertIsNone(C.fase(None))

    def test_sin_precipitacion_no_hay_fase(self):
        r = C.consenso({"a": {"temperatura": -5.0, "precipitacion": 0.0},
                        "b": {"temperatura": -5.0, "precipitacion": 0.05}})
        self.assertIsNone(r["fase"])
        self.assertEqual(r["modelos_con_precipitacion"], [])

    def test_cuenta_los_modelos_que_la_ven(self):
        r = C.consenso({"a": {"temperatura": -2.0, "precipitacion": 0.0},
                        "b": {"temperatura": -2.0, "precipitacion": 0.6},
                        "c": {"temperatura": -2.0, "precipitacion": 1.2}})
        self.assertEqual(r["modelos_con_precipitacion"], ["b", "c"])
        self.assertEqual(r["precipitacion"], 0.6)
        self.assertEqual(r["fase"], "nieve")

    def test_la_intensidad_es_por_hora_no_por_intervalo(self):
        """6 mm en 6 h son 1 mm/h. Se guardaban como «6 mm/h»."""
        self.assertEqual(intensidad_horaria([(0, 0.0), (6, 6.0), (12, 12.0)]),
                         [(0, None), (6, 1.0), (12, 1.0)])
        self.assertEqual(intensidad_horaria([(0, 0.0), (3, 1.5), (9, 4.5)]),
                         [(0, None), (3, 0.5), (9, 0.5)])

    def test_un_acumulado_que_baja_no_se_convierte_en_intensidad(self):
        self.assertEqual(intensidad_horaria([(0, 0.0), (3, 1.5), (6, 1.2)])[2], (6, None))


class DobleMensajeDelGFS(unittest.TestCase):
    """NOMADS manda dos mensajes de precipitación por paso con la misma
    clave: el cubo de 6 h y el total desde la pasada. El decodificador debe
    quedarse con el total y no dejar que uno pise al otro."""

    def test_se_queda_con_el_total_desde_la_pasada(self):
        import eccodes
        from cota.conectores.noaa_gfs import ConectorGFS
        datos = b""
        for inicio, fin, valor in ((6, 9, 0.5), (0, 9, 3.0)):
            h = eccodes.codes_grib_new_from_samples("GRIB2")
            try:
                # Centro NCEP, como el fichero real de NOMADS: sin él eccodes
                # no reconoce APCP como «tp» y la prueba no probaría nada.
                eccodes.codes_set(h, "centre", "kwbc")
                eccodes.codes_set(h, "discipline", 0)
                eccodes.codes_set(h, "parameterCategory", 1)
                eccodes.codes_set(h, "parameterNumber", 8)        # APCP
                eccodes.codes_set(h, "typeOfFirstFixedSurface", 1)
                eccodes.codes_set(h, "productDefinitionTemplateNumber", 8)
                eccodes.codes_set(h, "stepType", "accum")
                eccodes.codes_set(h, "startStep", inicio)
                eccodes.codes_set(h, "endStep", fin)
                eccodes.codes_set_values(h, [valor] * eccodes.codes_get(h, "numberOfValues"))
                datos += eccodes.codes_get_message(h)
            finally:
                eccodes.codes_release(h)
        campos = ConectorGFS._decodifica(datos)
        self.assertIn(("tp_total", "surface", 0), campos)
        self.assertEqual(float(campos[("tp_total", "surface", 0)]["valores"][0]), 3.0)
        self.assertNotIn(("tp", "surface", 0), campos)


if __name__ == "__main__":
    unittest.main(verbosity=2)
