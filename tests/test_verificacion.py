"""Archivo de verificación y verificación del consenso contra la XEMA."""
import gzip
import json
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

from cota.estaciones import puntos_verificacion
from cota.ingesta import puntos_objetivo
from medicion.verificacion_consenso import (MODELOS_LARGO, casos, con_observacion,
                                           resume, resume_largo)
from pipeline.archiva_verificacion import escribe

AHORA = datetime(2026, 10, 15, 12, tzinfo=timezone.utc)


def paso(t2m, orog=2000.0):
    # Perfil con −6 °C/km: 850 hPa a 1.500 m y 700 hPa a 3.000 m.
    return {"temperatura_2m": t2m, "altitud_modelo_m": orog,
            "temperatura_850hPa": t2m + 3.0, "altura_850hPa": 1500.0,
            "temperatura_700hPa": t2m - 6.0, "altura_700hPa": 3000.0}


def registro(temps_por_modelo, generado="2026-10-15T06:00:00Z", alt=2000.0,
             pasadas=None):
    """temps_por_modelo = {modelo: {valida: t2m}}"""
    return {
        "generado_en": generado,
        "pasadas": pasadas or {m: "2026-10-15T00:00:00Z" for m in temps_por_modelo},
        "puntos": {"Z1": {"altitud_m": alt, "modelos": {
            m: {v: paso(t) for v, t in vs.items()}
            for m, vs in temps_por_modelo.items()}}},
    }


TRES = {"gfs_0p25": {"2026-10-15T06:00:00Z": 1.0, "2026-10-15T09:00:00Z": 2.0,
                     "2026-10-15T15:00:00Z": 9.0},
        "ifs_oper_0p25": {"2026-10-15T06:00:00Z": 2.0, "2026-10-15T09:00:00Z": 3.0,
                          "2026-10-15T15:00:00Z": 9.0},
        "icon_eu": {"2026-10-15T06:00:00Z": 6.0, "2026-10-15T09:00:00Z": 3.5,
                    "2026-10-15T15:00:00Z": 9.0}}


class PuntosDeVerificacion(unittest.TestCase):
    def test_son_los_termometros_operativos_de_la_xema(self):
        ids = {p.id for p in puntos_verificacion()}
        self.assertIn("xema-Z1", ids)                 # Bonaigua
        self.assertNotIn("xema-CU", ids)              # desmantelada
        self.assertTrue(all(p.altitud_m for p in puntos_verificacion()))

    def test_la_ingesta_completa_los_incluye_y_la_de_una_estacion_no(self):
        z1 = next(p for p in puntos_verificacion() if p.id == "xema-Z1")
        clave = (round(z1.lat, 5), round(z1.lon, 5))
        self.assertIn(clave, puntos_objetivo())
        self.assertNotIn(clave, puntos_objetivo(["formigal-panticosa"]))


class Archivo(unittest.TestCase):
    def test_mismo_contenido_mismos_bytes(self):
        # Si no, cada ejecución repetida generaría un commit en la rama.
        reg = registro(TRES)
        with tempfile.TemporaryDirectory() as d:
            a = escribe(reg, Path(d)).read_bytes()
            ruta = escribe(reg, Path(d))
            self.assertEqual(a, ruta.read_bytes())
            self.assertEqual(ruta.name, "2026-10-15T0600Z.json.gz")
            self.assertEqual(json.loads(gzip.decompress(a))["pasadas"], reg["pasadas"])


class Verificacion(unittest.TestCase):
    def test_solo_instantes_pasados_con_los_tres_modelos(self):
        cs = casos([registro(TRES)], AHORA)
        self.assertEqual([c["valida"] for c in cs],
                         ["2026-10-15T06:00:00Z", "2026-10-15T09:00:00Z"])
        self.assertEqual(cs[1]["plazo_h"], 3.0)

    def test_lo_ya_pasado_al_publicar_no_es_prevision(self):
        cs = casos([registro(TRES, generado="2026-10-15T07:00:00Z")], AHORA)
        self.assertEqual([c["valida"] for c in cs], ["2026-10-15T09:00:00Z"])

    def test_falta_un_modelo_no_hay_caso(self):
        dos = {m: v for m, v in TRES.items() if m != "ifs_oper_0p25"}
        self.assertEqual(casos([registro(dos)], AHORA), [])

    def test_las_mismas_pasadas_en_dos_actualizaciones_cuentan_una_vez(self):
        r1 = registro(TRES, generado="2026-10-15T06:00:00Z")
        r2 = registro(TRES, generado="2026-10-15T07:00:00Z")
        self.assertEqual(len(casos([r1, r2], AHORA)), 2)

    def test_se_baja_a_la_cota_del_termometro(self):
        # Termómetro 500 m por encima del terreno del modelo, −6 °C/km → −3 °C
        cs = casos([registro(TRES, alt=2500.0)], AHORA)
        self.assertAlmostEqual(cs[0]["gfs_0p25"], 1.0 - 3.0, places=2)

    def test_mediana_media_acuerdo_y_errores(self):
        cs = casos([registro(TRES)], AHORA)
        obs = {"Z1": {"2026-10-15T06:00": 2.0, "2026-10-15T09:00": 3.0}}
        vs = con_observacion(cs, obs)
        c = vs[0]                      # modelos 1, 2, 6
        self.assertEqual(c["cota_mediana"], 2.0)
        self.assertEqual(c["media_simple"], 3.0)
        self.assertEqual(c["error_icon_eu"], 4.0)
        self.assertEqual(c["acuerdo"], "discrepan")      # 5 °C de diferencia
        self.assertEqual(vs[1]["acuerdo"], "coinciden")  # 1,5 °C

        r = resume(vs)
        self.assertEqual(r["casos"], 2)
        self.assertFalse(r["suficiente_para_decidir"])
        self.assertEqual(r["global"]["cota_mediana"]["mae"], 0.0)
        self.assertEqual(r["lectura"]["mejor_modelo_solo"], "ifs_oper_0p25")
        self.assertIn("0-24 h", r["por_plazo"])

    def test_sin_observacion_no_hay_caso(self):
        self.assertEqual(con_observacion(casos([registro(TRES)], AHORA), {}), [])
        self.assertEqual(resume([])["casos"], 0)


class HorizonteLargo(unittest.TestCase):
    """Días 4–14: sólo GFS e IFS. Se miden aparte, por plazo largo."""

    def test_sin_icon_eu_hay_caso_de_dos_modelos_y_no_de_tres(self):
        gen = "2026-10-08T06:00:00Z"            # publicado hace una semana
        dos = {"gfs_0p25": {"2026-10-15T06:00:00Z": 1.0},
               "ifs_oper_0p25": {"2026-10-15T06:00:00Z": 3.0}}
        reg = registro(dos, generado=gen)
        self.assertEqual(casos([reg], AHORA), [])
        cl = casos([reg], AHORA, MODELOS_LARGO)
        self.assertEqual(cl[0]["plazo_h"], 168.0)
        vs = con_observacion(cl, {"Z1": {"2026-10-15T06:00": 1.0}}, MODELOS_LARGO)
        self.assertEqual(vs[0]["cota_mediana"], 2.0)      # con dos, la media
        r = resume_largo(vs)
        self.assertEqual(r["por_plazo"]["168-240 h"]["cota_mediana"]["mae"], 1.0)
        self.assertEqual(r["por_plazo"]["168-240 h"]["gfs_0p25"]["mae"], 0.0)
        self.assertFalse(r["suficiente_para_decidir"])

    def test_sin_casos_lo_dice(self):
        self.assertEqual(resume_largo([])["casos"], 0)


if __name__ == "__main__":
    unittest.main()
