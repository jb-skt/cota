"""cota/meteocat.py y pipeline/meteocat.py: la predicción de Meteocat todo el
año mientras valga la clave, sin pasarse del cupo, sin alterar sus valores y
sin publicar nada hasta haber informado al SMC.

La muestra (tests/fixtures/meteocat_horaria_250254.json) es un día real de la
respuesta de /pronostic/v1/municipalHoraria/250254, consultada el 2026-10-21.
"""
import json
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from cota import meteocat as M
from cota.estaciones import puntos_comparacion
from cota.ingesta import puntos_objetivo
from pipeline import meteocat as P

MUESTRA = json.loads((Path(__file__).parent / "fixtures" /
                      "meteocat_horaria_250254.json").read_text())
EN_TEMPORADA = datetime(2026, 12, 15, 5, 10, tzinfo=timezone.utc)
FUERA = datetime(2027, 7, 15, 5, 10, tzinfo=timezone.utc)       # verano: también se consulta
CADUCADA = datetime(2027, 11, 1, 5, 10, tzinfo=timezone.utc)    # la clave vale hasta el 31-10-2027
NAUT, VIELHA = M.MUNICIPIOS


def reg(cuando: datetime) -> dict:
    return {"consultado_en": cuando.strftime("%Y-%m-%dT%H:%MZ"),
            "municipio": M.MUNICIPIO, "respuesta": MUESTRA}


class Consulta(unittest.TestCase):
    def test_todo_el_ano_mientras_vale_la_clave(self):
        """El cupo es mensual y no se acumula: lo que no se gasta se pierde."""
        for d in (date(2026, 10, 20), date(2027, 7, 15), date(2027, 12, 15) - timedelta(days=45),
                  M.CADUCA_CLAVE):
            self.assertTrue(M.se_consulta(d), d)
        self.assertFalse(M.se_consulta(M.CADUCA_CLAVE + timedelta(days=1)))


class CuandoConsultar(unittest.TestCase):
    def test_en_verano_si_y_con_la_clave_caducada_no(self):
        self.assertTrue(P.toca_consultar(FUERA, None, 100)[0])
        self.assertFalse(P.toca_consultar(CADUCADA, None, 100)[0])

    def test_espera_entre_consultas(self):
        # A mitad de mes con el cupo al ritmo normal (no sobra): espera_h manda.
        reciente = reg(EN_TEMPORADA - timedelta(hours=6))
        self.assertFalse(P.toca_consultar(EN_TEMPORADA, reciente, 50)[0])
        vieja = reg(EN_TEMPORADA - timedelta(hours=12))
        self.assertTrue(P.toca_consultar(EN_TEMPORADA, vieja, 50)[0])
        # Si sobra, basta con que la anterior sea de la actualización previa.
        self.assertTrue(P.toca_consultar(EN_TEMPORADA, reciente, 100)[0])
        self.assertFalse(P.toca_consultar(EN_TEMPORADA, reg(EN_TEMPORADA - timedelta(hours=2)), 100)[0])

    def test_la_reserva_no_se_gasta_y_sin_cupo_legible_no_se_consulta(self):
        self.assertFalse(P.toca_consultar(EN_TEMPORADA, None, NAUT.reserva)[0])
        self.assertFalse(P.toca_consultar(EN_TEMPORADA, None, None)[0])
        self.assertTrue(P.toca_consultar(EN_TEMPORADA, None, NAUT.reserva + 1)[0])
        # Vielha se corta antes que el municipio que se publica
        self.assertFalse(P.toca_consultar(EN_TEMPORADA, None, VIELHA.reserva, VIELHA)[0])
        self.assertTrue(P.toca_consultar(EN_TEMPORADA, None, VIELHA.reserva, NAUT)[0])

    def test_con_las_horas_del_workflow_un_mes_cabe_en_el_cupo(self):
        """Las cuatro actualizaciones diarias, un mes de 31 días: hay que
        quedarse lejos de las 100 consultas, también con retrasos de GitHub."""
        for retraso in (0, 25, 70):
            ultima, por_mun, n = {}, {m.codigo: 0 for m in M.MUNICIPIOS}, 0
            t0 = datetime(2026, 12, 1, tzinfo=timezone.utc)
            for d in range(31):
                for h, mi in ((5, 10), (11, 40), (17, 10), (23, 10)):
                    ahora = t0 + timedelta(days=d, hours=h, minutes=mi + retraso)
                    for m in M.MUNICIPIOS:
                        if P.toca_consultar(ahora, ultima.get(m.codigo), 100 - n, m)[0]:
                            ultima[m.codigo], n = reg(ahora), n + 1
                            por_mun[m.codigo] += 1
            with self.subTest(retraso_min=retraso):
                self.assertLessEqual(n, 100 - NAUT.reserva)    # nunca la reserva
                self.assertGreaterEqual(n, 90)                 # y casi nada se pierde
                self.assertGreaterEqual(por_mun[NAUT.codigo], 62)   # 2 al día, entero
                self.assertGreaterEqual(por_mun[VIELHA.codigo], 25)


    def test_si_va_a_sobrar_cupo_se_gasta_sin_pasarse(self):
        """Un mes que empieza a medias (como octubre de 2026, desde el 21):
        al ritmo normal sobrarían ~60 consultas, que se perderían. Se gasta
        casi todo y nunca la reserva del municipio que se publica."""
        ultima, n, t0 = {}, 6, datetime(2026, 10, 22, tzinfo=timezone.utc)
        for d in range(10):
            for h, mi in ((5, 10), (11, 40), (17, 10), (23, 10)):
                ahora = t0 + timedelta(days=d, hours=h, minutes=mi)
                for m in M.MUNICIPIOS:
                    if P.toca_consultar(ahora, ultima.get(m.codigo), 100 - n, m)[0]:
                        ultima[m.codigo], n = reg(ahora), n + 1
        self.assertGreaterEqual(n, 75)
        self.assertLessEqual(n, 100 - NAUT.reserva)

    def test_en_un_mes_entero_no_sobra(self):
        self.assertFalse(P.sobra_cupo(datetime(2026, 12, 1, 5, 10, tzinfo=timezone.utc), 100))
        self.assertTrue(P.sobra_cupo(datetime(2026, 10, 22, 5, 10, tzinfo=timezone.utc), 94))
        self.assertFalse(P.sobra_cupo(datetime(2026, 10, 22, 5, 10, tzinfo=timezone.utc), None))


class Series(unittest.TestCase):
    def test_valores_sin_alterar_y_en_utc(self):
        s = M.series(MUESTRA)
        self.assertEqual(len(s), 24)
        primera = s["2026-10-22T00:00Z"]
        self.assertEqual(primera["temp"], 3.3)
        self.assertEqual(primera["tempXafogor"], -1.4)
        self.assertEqual(primera["velVent"], 3.4)
        self.assertEqual(primera["precipitacio"], 0.0)   # viene en «valor», no en «valors»

    def test_un_hueco_es_none_y_no_cero(self):
        r = json.loads(json.dumps(MUESTRA))
        r["dies"][0]["variables"]["temp"]["valors"][0]["valor"] = ""
        self.assertIsNone(M.series(r)["2026-10-22T00:00Z"]["temp"])


class Salida(unittest.TestCase):
    AHORA = datetime(2026, 10, 22, 1, 30, tzinfo=timezone.utc)

    def test_fuera_de_temporada_tambien_se_publica(self):
        with mock.patch.object(P, "COMUNICADO_AL_SMC", date(2026, 10, 1)):
            d = P.salida(self.AHORA, reg(self.AHORA - timedelta(hours=1)), None, "x")
        self.assertEqual(d["estado"], "ok")
        self.assertNotIn("temporada", d)

    def test_sin_informar_al_smc_no_se_publica_ningun_valor(self):
        with mock.patch.object(P, "COMUNICADO_AL_SMC", None):
            d = P.salida(self.AHORA, reg(self.AHORA), None, "x")
        self.assertEqual(d["estado"], "pendiente_comunicar_smc")
        self.assertNotIn("meteocat", d)
        self.assertNotIn("horas", d)

    def test_publicado_cada_tres_horas_desde_ahora_con_cita_y_hora_de_consulta(self):
        with mock.patch.object(P, "COMUNICADO_AL_SMC", date(2026, 10, 1)):
            d = P.salida(self.AHORA, reg(self.AHORA - timedelta(hours=1)), None, "x")
        self.assertEqual(d["estado"], "ok")
        self.assertEqual(d["horas"][0], "2026-10-22T03:00:00Z")
        self.assertTrue(all(datetime.fromisoformat(h.replace("Z", "+00:00")).hour % 3 == 0
                            for h in d["horas"]))
        self.assertEqual(d["meteocat"]["temperatura"][0],
                         M.series(MUESTRA)["2026-10-22T03:00Z"]["temp"])
        self.assertIn("Meteocat", d["fuente"])
        self.assertEqual(d["consultado_en"], "2026-10-22T00:30Z")


class Archivo(unittest.TestCase):
    def test_se_lee_la_ultima_y_mismos_datos_mismos_bytes(self):
        with tempfile.TemporaryDirectory() as t:
            c = Path(t)
            a = P.guarda(reg(EN_TEMPORADA - timedelta(hours=12)), c)
            b = P.guarda(reg(EN_TEMPORADA), c)
            self.assertEqual(P.ultima(c)["consultado_en"], "2026-12-15T05:10Z")
            antes = b.read_bytes()
            P.guarda(reg(EN_TEMPORADA), c)
            self.assertEqual(b.read_bytes(), antes)
            self.assertNotEqual(a, b)


class Punto(unittest.TestCase):
    def test_el_punto_de_meteocat_se_ingiere_y_sin_ser_estacion_de_esqui(self):
        p = puntos_comparacion()[0]
        self.assertIn((round(p.lat, 5), round(p.lon, 5)), puntos_objetivo())
        self.assertNotIn((round(p.lat, 5), round(p.lon, 5)),
                         puntos_objetivo(["baqueira-beret"]))
        self.assertEqual(p.altitud_m, 1253.0)


if __name__ == "__main__":
    unittest.main()


class Medicion(unittest.TestCase):
    """medicion/verificacion_meteocat.py: mismos casos para Meteocat y COTA."""

    def test_empareja_con_la_cota_disponible_a_la_vez(self):
        from medicion import verificacion_meteocat as V
        c = datetime(2026, 10, 22, 5, 10, tzinfo=timezone.utc)
        met = [{"consultado_en": "2026-10-22T05:10Z", "valida": "2026-10-23T03:00",
                "meteocat": 4.0, "plazo_h": 21.8}]
        cota = {"2026-10-23T03:00": [(c - timedelta(hours=10), 0.0),   # demasiado vieja
                                     (c - timedelta(hours=2), 1.0),    # la que vale
                                     (c + timedelta(hours=6), 3.0)]}   # posterior: no
        cs = V.empareja(met, cota, {"2026-10-23T03:00": 2.0})
        self.assertEqual(len(cs), 1)
        self.assertEqual(cs[0]["cota"], 1.0)
        self.assertEqual(cs[0]["error_meteocat"], 2.0)
        self.assertEqual(cs[0]["error_cota"], -1.0)
        self.assertEqual(cs[0]["media"], 2.5)
        self.assertTrue(cs[0]["noche"])
        self.assertEqual(V.empareja(met, cota, {}), [])          # sin observación, nada
        r = V.resume(cs)
        self.assertEqual(r["global"]["gana_cota"], 1)
        self.assertEqual(r["dia"], {"n": 0})

    def test_vielha_es_el_municipio_medible(self):
        from medicion import verificacion_meteocat as V
        self.assertEqual(V.municipio_medible().xema, "YN")
