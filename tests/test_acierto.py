"""Tasa de acierto de COTA (medicion/acierto.py)."""
import re
import unittest
from pathlib import Path

from medicion.acierto import (CATEGORIAS_VIENTO, acierto_precipitacion,
                              acierto_temperatura, acierto_viento, anade_observacion,
                              categoria_viento, precip_observada_3h, resume_acierto,
                              resumen_web)
from medicion.verificacion_consenso import PLAZOS, casos, con_observacion, resume
from tests.test_verificacion import AHORA, TRES, registro

RAIZ = Path(__file__).resolve().parent.parent


class Viento(unittest.TestCase):
    def test_mismas_fronteras_que_la_web(self):
        """Si alguien cambia vientoEnCristiano() en la web, la verificación
        mediría otra cosa que la que ve el esquiador."""
        js = (RAIZ / "web" / "mundo" / "meteo.js").read_text()
        cuerpo = js[js.index("export function vientoEnCristiano"):]
        cuerpo = cuerpo[:cuerpo.index("\n}")]
        web = [(float(n), i) for n, i in re.findall(r"v < (\d+)\) return \{ id: '(\w+)'", cuerpo)]
        self.assertEqual(web, [(float(t), n) for t, n in CATEGORIAS_VIENTO[:-1]])
        self.assertIn("0.72", cuerpo)

    def test_la_racha_cuenta_como_en_la_web(self):
        self.assertEqual(categoria_viento(5, None), "calma")
        self.assertEqual(categoria_viento(5, 50), "moderado")   # 50 · 0,72 = 36
        self.assertEqual(categoria_viento(85, None), "temporal")
        self.assertIsNone(categoria_viento(None, None))


class Precipitacion(unittest.TestCase):
    def test_suma_las_seis_medias_horas_que_acaban_en_el_instante(self):
        tabla = {f"2026-10-15T{h}": {"precip_mm": 0.2}
                 for h in ("06:30", "07:00", "07:30", "08:00", "08:30", "09:00")}
        tabla["06:00"] = {"precip_mm": 5.0}            # fuera de la ventana
        self.assertEqual(precip_observada_3h(tabla, "2026-10-15T09:00:00Z"), 1.2)

    def test_si_falta_una_lectura_no_hay_dato(self):
        tabla = {f"2026-10-15T{h}": {"precip_mm": 0.0}
                 for h in ("06:30", "07:00", "07:30", "08:00", "09:00")}
        self.assertIsNone(precip_observada_3h(tabla, "2026-10-15T09:00:00Z"))

    def test_cuentas(self):
        vs = [{"precip3h_obs": o, "precip3h_cota_mediana": p}
              for o, p in ((1.0, 2.0), (1.0, 0.0), (0.0, 0.5), (0.0, 0.0), (None, 1.0))]
        r = acierto_precipitacion(vs, ("cota_mediana",))["cota_mediana"]
        self.assertEqual((r["n"], r["con_precipitacion"], r["fallos"],
                          r["falsas_alarmas"], r["secos_acertados"]), (4, 1, 1, 1, 1))
        self.assertEqual(r["acierto_pct"], 50.0)
        self.assertEqual(r["deteccion_pct"], 50.0)


class Temperatura(unittest.TestCase):
    def test_dos_grados_y_uno(self):
        vs = [{"error_cota_mediana": e} for e in (0.5, -1.5, 2.0, 3.0)]
        r = acierto_temperatura(vs, ("cota_mediana",))["cota_mediana"]
        self.assertEqual(r["acierto_2c_pct"], 75.0)
        self.assertEqual(r["acierto_1c_pct"], 25.0)


class DeLaPrevisionArchivada(unittest.TestCase):
    def _registro(self):
        reg = registro(TRES)
        for m, pasos in reg["puntos"]["Z1"]["modelos"].items():
            for v, p in pasos.items():
                p.update({"viento_velocidad_10m": 2.0, "viento_racha_10m": 4.0,
                          "viento_direccion_10m": 180.0,
                          "precipitacion_intensidad": 0.5})
        return reg

    def test_precipitacion_solo_si_el_paso_anterior_esta_a_3_h(self):
        cs = casos([self._registro()], AHORA)
        por_hora = {c["valida"]: c for c in cs}
        # 06Z no tiene paso a las 03Z; 09Z sí tiene el de 06Z
        self.assertIsNone(por_hora["2026-10-15T06:00:00Z"]["precip3h_cota_mediana"])
        self.assertEqual(por_hora["2026-10-15T09:00:00Z"]["precip3h_cota_mediana"], 1.5)
        self.assertAlmostEqual(por_hora["2026-10-15T09:00:00Z"]["viento_cota_mediana"], 7.2)
        self.assertAlmostEqual(por_hora["2026-10-15T09:00:00Z"]["viento_media_simple"], 7.2)

    def test_de_punta_a_punta(self):
        cs = casos([self._registro()], AHORA)
        vs = con_observacion(cs, {"Z1": {"2026-10-15T06:00": 2.0, "2026-10-15T09:00": 3.0}})
        lectura = {"precip_mm": 0.5, "viento6_ms": 2.0, "racha6_ms": 3.0}
        tablas = {"Z1": {f"2026-10-15T{h}": dict(lectura) for h in
                         ("06:00", "06:30", "07:00", "07:30", "08:00", "08:30", "09:00")}}
        con = anade_observacion(vs, tablas)
        self.assertEqual(con[1]["precip3h_obs"], 3.0)
        self.assertGreater(con[1]["viento_obs"], 2.0 * 3.6)        # 6 m → 10 m
        a = resume_acierto(con, ("gfs_0p25", "ifs_oper_0p25", "icon_eu"), PLAZOS)
        self.assertEqual(a["precipitacion"]["cota_mediana"]["con_precipitacion"], 1)
        self.assertEqual(list(a["por_dia"]), ["2026-10-15"])
        self.assertIn("media_simple", a["viento"])
        self.assertIn("viento_media", a["por_dia"]["2026-10-15"])
        self.assertIn("calma", acierto_viento(con, ("cota_mediana",))["observado_por_categoria"])

        r = resume(vs)
        r["acierto"] = a
        w = resumen_web(r, 30)
        self.assertEqual(w["casos"], 2)
        self.assertFalse(w["suficiente_para_decidir"])
        self.assertTrue(w["por_dia"][0]["hubo_precipitacion"])

    def test_sin_casos_la_web_lo_dice(self):
        self.assertEqual(resumen_web({"casos": 0}, 30)["casos"], 0)


if __name__ == "__main__":
    unittest.main()
