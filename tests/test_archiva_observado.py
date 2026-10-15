"""pipeline/archiva_observado.py: el histórico propio de lo medido en la XEMA,
y la verificación leyéndolo antes que el portal."""
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest import mock

from medicion import verificacion_consenso as V
from pipeline import archiva_observado as A

D = date(2026, 10, 15)


def dia_completo(d: date, t: float = 1.0) -> dict:
    """Una tabla de a_tabla con las 48 lecturas de un día."""
    return {f"{d.isoformat()}T{h:02d}:{m:02d}": {"temp_c": t, "precip_mm": 0.0}
            for h in range(24) for m in (0, 30)}


class Combina(unittest.TestCase):
    def test_lo_nuevo_corrige_y_lo_que_no_viene_se_conserva(self):
        viejo = A.combina(None, {"Z1": {"2026-10-15T10:00": {"temp_c": 1.0, "humedad_pct": 80.0},
                                        "2026-10-15T10:30": {"temp_c": 1.5}}}, D)
        nuevo = A.combina(viejo, {"Z1": {"2026-10-15T10:00": {"temp_c": 1.2}}}, D)
        lect = nuevo["estaciones"]["Z1"]["lecturas"]
        self.assertEqual(lect["10:00"], {"temp_c": 1.2, "humedad_pct": 80.0})
        self.assertEqual(lect["10:30"], {"temp_c": 1.5})
        # el registro viejo no se toca
        self.assertEqual(viejo["estaciones"]["Z1"]["lecturas"]["10:00"]["temp_c"], 1.0)

    def test_solo_guarda_las_lecturas_de_su_dia(self):
        reg = A.combina(None, {"Z1": {"2026-10-14T23:30": {"temp_c": 0.0},
                                      "2026-10-15T00:00": {"temp_c": 0.5}}}, D)
        self.assertEqual(list(reg["estaciones"]["Z1"]["lecturas"]), ["00:00"])
        self.assertEqual(reg["estaciones"]["Z1"]["altitud_m"], 2262)

    def test_mismos_datos_mismos_bytes_y_se_lee_lo_escrito(self):
        reg = A.combina(None, {"Z1": dia_completo(D)}, D)
        with tempfile.TemporaryDirectory() as t:
            p = A.escribe_dia(reg, Path(t))
            b1 = p.read_bytes()
            A.escribe_dia(A.combina(A.lee_dia(D, Path(t)), {}, D), Path(t))
            self.assertEqual(b1, p.read_bytes())
            tablas = A.tablas_archivadas(["Z1", "YN"], D, D + timedelta(days=1), Path(t))
        self.assertEqual(len(tablas["Z1"]), 48)
        self.assertEqual(tablas["YN"], {})
        self.assertIn("2026-10-15T13:30", tablas["Z1"])


class QueDiasSeLeen(unittest.TestCase):
    def test_los_ultimos_siempre_y_antes_solo_los_que_faltan(self):
        with tempfile.TemporaryDirectory() as t:
            obs, prev = Path(t) / "obs", Path(t) / "prev"
            (prev / "2026" / "10").mkdir(parents=True)
            (prev / "2026" / "10" / "2026-10-12T1130Z.json.gz").write_bytes(b"")
            A.escribe_dia(A.combina(None, {"Z1": dia_completo(date(2026, 10, 10))}, date(2026, 10, 10)), obs)
            A.escribe_dia(A.combina(None, {"Z1": dia_completo(date(2026, 10, 14))}, date(2026, 10, 14)), obs)
            dias = A.dias_a_leer(date(2026, 10, 15), None, obs, prev)
        # desde 3 días antes de la primera previsión archivada (el 9); el 10
        # ya está; el 14 está pero es de los últimos y se vuelve a pedir.
        self.assertEqual([d.day for d in dias], [9, 11, 12, 13, 14, 15])

    def test_dias_seguidos_en_una_sola_consulta(self):
        ds = [date(2026, 10, d) for d in (9, 11, 12, 13)]
        self.assertEqual(A.tramos(ds), [(date(2026, 10, 9), date(2026, 10, 10)),
                                        (date(2026, 10, 11), date(2026, 10, 14))])


class VerificacionLeeElArchivo(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.obs = Path(self.tmp.name)
        # el 14 completo en el archivo; el 15, sólo dos lecturas
        A.escribe_dia(A.combina(None, {"Z1": dia_completo(date(2026, 10, 14), 3.0)}, date(2026, 10, 14)), self.obs)
        A.escribe_dia(A.combina(None, {"Z1": {"2026-10-15T00:00": {"temp_c": 2.0},
                                               "2026-10-15T00:30": {"temp_c": 2.1}}}, D), self.obs)

    def tearDown(self):
        self.tmp.cleanup()

    def test_solo_pide_al_portal_lo_incompleto(self):
        portal = mock.Mock(return_value=[{"data_lectura": "2026-10-15T01:00:00.000",
                                          "codi_variable": "32", "valor_lectura": "2.5"}])
        with mock.patch.object(V, "descarga_estacion", portal), mock.patch.object(V.time, "sleep"):
            t = V.observaciones({"Z1"}, "2026-10-14", "2026-10-16", self.obs)["Z1"]
        portal.assert_called_once()
        self.assertEqual(portal.call_args.args[1:3], ("2026-10-15", "2026-10-16"))
        self.assertEqual(t["2026-10-14T12:00"]["temp_c"], 3.0)      # del archivo
        self.assertEqual(t["2026-10-15T00:30"]["temp_c"], 2.1)      # del archivo
        self.assertEqual(t["2026-10-15T01:00"]["temp_c"], 2.5)      # del portal

    def test_sin_portal_sigue_con_lo_archivado(self):
        with mock.patch.object(V, "descarga_estacion", side_effect=OSError("caído")), \
             mock.patch.object(V.time, "sleep"):
            t = V.observaciones({"Z1"}, "2026-10-14", "2026-10-16", self.obs)["Z1"]
        self.assertEqual(len(t), 50)


if __name__ == "__main__":
    unittest.main()
