"""export_prevision.py: cómo pasa el motor COTA de pasos de modelo a horas."""
import math
import unittest
from datetime import datetime, timedelta, timezone

from pipeline.export_prevision import (a_hora, bloque, consenso_hora, dias_punto,
                                       largo_punto, ventana)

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


class TramoLargo(unittest.TestCase):
    """Días 4–14: bloques de 6 h sólo con pasos publicados."""

    def pasos(self, cada, hasta, mm_h=1.0, temp=0.0):
        return {H(h): {"temperatura": temp + h / 100, "precipitacion": mm_h if h else None,
                       "rachas": float(h)}
                for h in range(0, hasta + 1, cada)}

    def test_la_ventana_suma_pasos_de_tres_horas(self):
        mm_h, racha = ventana(self.pasos(3, 24), H(6), H(12))
        self.assertAlmostEqual(mm_h, 1.0)
        self.assertEqual(racha, 12.0)

    def test_la_ventana_acepta_un_paso_de_seis_horas(self):
        pasos = {H(0): {"precipitacion": None}, H(6): {"precipitacion": 0.5, "rachas": 30.0}}
        mm_h, racha = ventana(pasos, H(0), H(6))
        self.assertAlmostEqual(mm_h, 0.5)
        self.assertEqual(racha, 30.0)

    def test_una_ventana_sin_cubrir_entera_no_tiene_valor(self):
        # el IFS 06/18Z acaba en 144 h: el bloque 144–150 no se estira
        self.assertEqual(ventana(self.pasos(6, 144), H(144), H(150)), (None, None))

    def test_el_bloque_exige_paso_publicado_en_su_hora(self):
        self.assertIsNone(bloque(self.pasos(6, 24), H(9)))
        self.assertIsNotNone(bloque(self.pasos(6, 24), H(12)))

    def test_precipitacion_y_nieve_en_total_del_bloque(self):
        frio = self.pasos(6, 24, mm_h=2.0, temp=-5.0)
        s = largo_punto({"gfs_0p25": frio, "ifs_oper_0p25": frio}, [H(12)])
        self.assertEqual(s["precipitacion"], [12.0])
        self.assertEqual(s["fase"], ["nieve"])
        self.assertEqual(s["nieve"], [12.0])
        self.assertEqual(s["modelos"], [["GFS", "IFS"]])

    def test_con_un_solo_modelo_no_se_publica(self):
        s = largo_punto({"gfs_0p25": self.pasos(6, 24),
                         "ifs_oper_0p25": self.pasos(6, 6)}, [H(6), H(12)])
        self.assertIsNotNone(s["temperatura"][0])
        self.assertIsNone(s["temperatura"][1])
        self.assertIsNone(s["miembros"][1])

    def test_el_rango_entre_modelos_se_declara(self):
        s = largo_punto({"a": self.pasos(6, 12, temp=-2.0),
                         "b": self.pasos(6, 12, temp=3.0)}, [H(12)])
        self.assertEqual((s["tMinModelos"][0], s["tMaxModelos"][0]), (-1.9, 3.1))
        self.assertEqual(s["temperatura"][0], 0.6)    # dos modelos: la media

    def test_el_dia_se_resume_solo_si_tiene_sus_cuatro_bloques(self):
        pasos = self.pasos(6, 48)
        instantes = [H(h) for h in range(6, 49, 6)]
        s = largo_punto({"a": pasos, "b": pasos}, instantes)
        dia_de = ["d1"] * 4 + ["d2"] * 3 + ["d3"]
        d = dias_punto(s, dia_de, ["d1", "d2"])
        self.assertEqual(d["tMax"][0], 0.2)       # redondeo del consenso
        self.assertEqual(d["tMin"][0], 0.1)
        self.assertEqual(d["precipitacion"][0], 24.0)
        self.assertIsNone(d["tMax"][1])


class ComprobacionAntesDePublicar(unittest.TestCase):
    """A las 17:10 UTC todas las pasadas son de 06Z o más tarde: de 00 a 07 h
    de hoy no hay previsión, y eso no debe impedir publicar."""

    def doc(self, vacias_al_principio):
        import json
        horas_utc = [(datetime(2026, 10, 14, 22, tzinfo=timezone.utc) + timedelta(hours=k))
                     .isoformat().replace("+00:00", "Z") for k in range(72)]
        t = [None] * vacias_al_principio + [1.0] * (72 - vacias_al_principio)
        cota = {"series": {"temperatura": t, "miembros": [3] * 72}}
        return json.dumps({
            "zona_horaria": "Europe/Madrid",
            "horas": [f"2026-10-15T{k % 24:02d}:00" for k in range(72)],
            "horas_utc": horas_utc,
            "pasadas": {"GFS": "2026-10-15T12:00:00Z"},
            "sectores": {s: {"cotas": {n: cota for n in ("alta", "media", "baja")}}
                         for s in ("a", "b", "c", "d")}})

    def comprueba(self, vacias):
        import tempfile
        from pathlib import Path
        import pipeline.comprueba_publicacion as C
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "prevision.json").write_text(self.doc(vacias))
            for f in ("modelos.json", "nieve_zonas.json"):
                (Path(d) / f).write_text("{}")
            original, C.DATOS = C.DATOS, Path(d)
            try:
                return C.fallos(datetime(2026, 10, 15, 17, 10, tzinfo=timezone.utc))
            finally:
                C.DATOS = original

    def test_las_horas_ya_pasadas_sin_dato_no_bloquean(self):
        self.assertEqual(self.comprueba(8), [])

    def test_un_hueco_en_lo_que_queda_si_bloquea(self):
        self.assertTrue(any("sin temperatura" in m for m in self.comprueba(30)))


if __name__ == "__main__":
    unittest.main()
