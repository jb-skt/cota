"""pipeline/observado.py: las 72 h medidas que la web enseña hacia atrás."""
import math
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

from medicion.modelos import Z0
from pipeline import observado as O

FIN = datetime(2026, 10, 15, 12, 40, tzinfo=timezone.utc)
CLAVE = lambda t: t.strftime("%Y-%m-%dT%H:%M")


class BloqueObservado(unittest.TestCase):
    def setUp(self):
        t12 = FIN.replace(minute=0)
        self.tabla = {
            CLAVE(t12): {"temp_c": -2.34, "viento6_ms": 5.0, "racha6_ms": 10.0,
                         "dir6": 271.0, "precip_mm": 0.4, "nieve_suelo_cm": 12.0},
            CLAVE(t12 - timedelta(minutes=30)): {"temp_c": -2.0, "precip_mm": 0.3},
            # A las 11 falta la media hora de las 10:30: la hora no tiene total.
            CLAVE(t12 - timedelta(hours=1)): {"temp_c": -1.0, "precip_mm": 0.2},
        }
        self.b = O.bloque(self.tabla, FIN)

    def test_son_las_72_horas_anteriores_mas_la_hora_en_curso(self):
        self.assertEqual(len(self.b["horas_utc"]), 73)
        self.assertEqual(self.b["horas_utc"][-1], "2026-10-15T12:00:00Z")
        self.assertEqual(self.b["horas_utc"][0], "2026-10-12T12:00:00Z")
        # Madrid, con el horario de verano de octubre (UTC+2).
        self.assertEqual(self.b["horas"][-1], "2026-10-15T14:00")
        for s in self.b["series"].values():
            self.assertEqual(len(s), 73)

    def test_lo_medido_va_tal_cual_y_el_viento_a_10_m(self):
        s = self.b["series"]
        self.assertEqual(s["temperatura"][-1], -2.3)
        f = math.log(10 / Z0) / math.log(6 / Z0)
        self.assertAlmostEqual(s["viento"][-1], round(5.0 * f * 3.6, 1))
        self.assertAlmostEqual(s["rachas"][-1], round(10.0 * f * 3.6, 1))
        self.assertEqual(s["direccion"][-1], 271)
        self.assertEqual(s["nieveSuelo"][-1], 12)

    def test_la_precipitacion_suma_las_dos_medias_horas(self):
        self.assertEqual(self.b["series"]["precipitacion"][-1], 0.7)

    def test_si_falta_una_media_hora_no_se_inventa_el_total(self):
        self.assertIsNone(self.b["series"]["precipitacion"][-2])
        self.assertEqual(self.b["series"]["temperatura"][-2], -1.0)

    def test_sin_lectura_es_sin_datos_no_cero(self):
        s = self.b["series"]
        for k in O.SERIES:
            self.assertIsNone(s[k][0], k)

    def test_dice_de_donde_sale(self):
        self.assertEqual(self.b["estacion"]["codigo"], "Z1")
        self.assertEqual(self.b["estacion"]["m"], 2262)
        self.assertIn("XEMA", self.b["fuente"])
        self.assertNotIn("error", self.b)

    def test_si_la_xema_falla_se_publica_vacio_con_el_motivo(self):
        with mock.patch.object(O, "descarga_estacion", side_effect=OSError("caída")):
            b = O.observado(FIN)
        self.assertIn("caída", b["error"])
        self.assertEqual(len(b["horas"]), 73)
        self.assertTrue(all(v is None for s in b["series"].values() for v in s))


class NieveEnSuelo(unittest.TestCase):
    """Sin nieve, la web no puede hablar de día de esquí."""

    def _con(self, lecturas: list[float | None]) -> dict:
        t12 = FIN.replace(minute=0)
        tabla = {CLAVE(t12 - timedelta(hours=k)): {"nieve_suelo_cm": v}
                 for k, v in enumerate(reversed(lecturas)) if v is not None}
        return O.nieve_en_suelo(O.bloque(tabla, FIN))

    def test_sin_nieve(self):
        r = self._con([0, 1, 0, 2, 0, 0])
        self.assertEqual((r["estado"], r["cm"]), ("sin_nieve", 0))

    def test_un_pico_suelto_del_sensor_no_es_nieve(self):
        # Medido en Bonaigua en octubre, sin nieve: algún pico de 58 cm.
        self.assertEqual(self._con([0, 0, 58, 0, 1, 0])["estado"], "sin_nieve")

    def test_poca_y_suficiente(self):
        self.assertEqual(self._con([18, 20, 19])["estado"], "poca")
        self.assertEqual(self._con([56, 56, 57])["estado"], "hay")

    def test_sin_lecturas_es_sin_datos_no_sin_nieve(self):
        r = self._con([None, None, 5])
        self.assertEqual((r["estado"], r["cm"]), ("sin_datos", None))

    def test_solo_cuentan_las_ultimas_horas(self):
        viejas = [80] * 20 + [None] * (O.VENTANA_SUELO_H - 3) + [0, 0, 0]
        self.assertEqual(self._con(viejas)["estado"], "sin_nieve")

    def test_cambio_en_48_h_con_la_mediana_de_antes_y_la_de_ahora(self):
        # Hace 48 h, 11 cm con un pico suelto; ahora, 14: ha subido 3.
        antes = [11, 11, 30, 11, 12, 11, 11, 11, 12, 11, 11, 11]
        ahora = [14, 13, 14, 15, 14, 14, 13, 14, 14, 14, 15, 14]
        r = self._con(antes + [None] * (O.CAMBIO_H - O.VENTANA_SUELO_H) + ahora)
        self.assertEqual(r["cambio_48h_cm"], 3)

    def test_si_baja_el_cambio_es_negativo(self):
        r = self._con([20] * O.VENTANA_SUELO_H + [None] * (O.CAMBIO_H - O.VENTANA_SUELO_H)
                      + [17] * O.VENTANA_SUELO_H)
        self.assertEqual(r["cambio_48h_cm"], -3)

    def test_sin_lecturas_de_hace_48_h_no_hay_cambio(self):
        r = self._con([None] * O.CAMBIO_H + [14] * O.VENTANA_SUELO_H)
        self.assertEqual(r["cm"], 14)
        self.assertIsNone(r["cambio_48h_cm"])

    def test_el_ruido_del_sensor_sin_nieve_no_es_una_subida(self):
        r = self._con([0] * O.CAMBIO_H + [4] * O.VENTANA_SUELO_H)
        self.assertEqual((r["estado"], r["cambio_48h_cm"]), ("sin_nieve", None))

    def test_dice_que_es_nieve_natural_en_un_punto(self):
        r = self._con([0, 0, 0])
        self.assertEqual(r["estacion"]["nombre"], "Bonaigua")
        self.assertIn("no es el espesor de las pistas", r["metodo"])


if __name__ == "__main__":
    unittest.main()
