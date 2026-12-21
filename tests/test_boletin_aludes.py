"""El boletín de aludes del Pirineo aragonés: lector, candado, conector y zonas.

La muestra es el boletín real del 2026-12-22 (horas, grados y zonas; los
textos libres, sustituidos): 4 al oeste por encima de 2.200 m, 3 en el centro y
2 en el sureste, donde está Cerler."""
from __future__ import annotations

import copy
import json
import unittest
from dataclasses import replace
from pathlib import Path
from unittest import mock

from construccion import travesia_aludes as T
from cota import boletin_aludes as B
from cota.registro import APROBADA, FUENTES, PENDIENTE
from pipeline import boletin_aludes as P

RAIZ = Path(__file__).resolve().parent.parent
MUESTRA = json.loads((RAIZ / "tests" / "fixtures" / "aludes_aragon_20261222.json").read_text(encoding="utf-8"))
LEIDO = "2026-12-21T17:20:00Z"
NOMBRES = P.nombres()


class Lector(unittest.TestCase):
    def setUp(self):
        self.d = copy.deepcopy(MUESTRA)

    def lee(self):
        return B.normaliza(self.d, LEIDO, NOMBRES)

    def test_lee_las_veinte_zonas_con_su_grado(self):
        r = self.lee()
        self.assertEqual(r["estado"], "ok")
        self.assertEqual(sorted(r["zonas"]), [f"ES-AR-{i:02d}" for i in range(1, 21)])
        self.assertFalse([z for z in r["zonas"].values() if "ilegible" in z])
        anayet, cerler = r["zonas"]["ES-AR-04"], r["zonas"]["ES-AR-19"]
        self.assertEqual((anayet["nombre"], anayet["grado_max"]), ("Canal Roya-Portalet", 4))
        self.assertEqual((cerler["nombre"], cerler["grado_max"]), ("Cerler-Castanesa", 2))
        self.assertEqual(anayet["grados"], [
            {"grado": 4, "motivo": None, "desde": 2200, "hasta": None, "periodo": "todo"},
            {"grado": 3, "motivo": None, "desde": None, "hasta": 2200, "periodo": "todo"}])

    def test_emision_y_validez_en_utc(self):
        z = self.lee()["zonas"]["ES-AR-04"]
        self.assertEqual((z["emitido"], z["desde"], z["hasta"]),
                         ("2026-12-21T16:00:00Z", "2026-12-21T16:00:00Z", "2026-12-22T16:00:00Z"))
        self.d["bulletins"][0]["validTime"]["endTime"] = "2026-12-22T17:00:00+01:00"
        self.assertEqual(self.lee()["zonas"]["ES-AR-04"]["hasta"], "2026-12-22T16:00:00Z")

    def test_el_titular_llega_sin_etiquetas(self):
        self.assertEqual(self.lee()["zonas"]["ES-AR-04"]["frase"], "Titular de prueba.")

    def test_manana_y_tarde_no_se_mezclan(self):
        self.d["bulletins"][0]["dangerRatings"] = [
            {"mainValue": "high", "elevation": {"lowerBound": "2400"}, "validTimePeriod": "later"},
            {"mainValue": "moderate", "validTimePeriod": "earlier"},
            {"mainValue": "considerable", "elevation": {"upperBound": "2400"}, "validTimePeriod": "later"}]
        z = self.lee()["zonas"]["ES-AR-04"]
        self.assertEqual([(g["periodo"], g["grado"]) for g in z["grados"]],
                         [("primero", 2), ("despues", 4), ("despues", 3)])
        self.assertEqual(z["grado_max"], 4)

    def test_sin_nieve_no_es_grado_uno(self):
        self.d["bulletins"][0]["dangerRatings"] = [{"mainValue": "no_snow", "validTimePeriod": "all_day"}]
        z = self.lee()["zonas"]["ES-AR-04"]
        self.assertIsNone(z["grado_max"])
        self.assertEqual(z["grados"][0]["motivo"], "sin nieve")

    def test_un_grado_que_no_se_entiende_deja_su_zona_ilegible_y_sin_grado(self):
        malos = {
            "valor nuevo": [{"mainValue": "extreme"}],
            "sin valor": [{}],
            "sin grados": [],
            "ausente": None,
            "altitud": [{"mainValue": "high", "elevation": {"lowerBound": "alta montaña"}}],
            "altitud absurda": [{"mainValue": "high", "elevation": {"lowerBound": "22000"}}],
            "al revés": [{"mainValue": "high", "elevation": {"lowerBound": "2400", "upperBound": "2000"}}],
            "periodo": [{"mainValue": "high", "validTimePeriod": "night"}],
            "contradicción": [{"mainValue": "high"}, {"mainValue": "low"}],
            "no es una lista de grados": ["high"],
        }
        for caso, filas in malos.items():
            with self.subTest(caso):
                self.d["bulletins"][0]["dangerRatings"] = filas
                r = self.lee()
                z = r["zonas"]["ES-AR-04"]
                self.assertIn("ilegible", z)
                self.assertNotIn("grado_max", z)
                self.assertNotIn("grados", z)
                self.assertEqual(r["zonas"]["ES-AR-19"]["grado_max"], 2)      # las demás, igual

    def test_zona_con_otro_nombre_o_repetida_no_se_usa(self):
        self.d["bulletins"][0]["regions"] = [{"regionID": "ES-AR-04", "name": "Ordesa"},
                                             {"regionID": "ES-AR-19", "name": "Cerler-Castanesa"}]
        z = self.lee()["zonas"]
        self.assertIn("Ordesa", z["ES-AR-04"]["ilegible"])
        self.assertIn("dos veces", z["ES-AR-19"]["ilegible"])
        self.assertNotIn("grados", z["ES-AR-19"])

    def test_la_zona_que_no_viene_no_aparece(self):
        del self.d["bulletins"][2]
        self.assertNotIn("ES-AR-19", self.lee()["zonas"])

    def test_zonas_de_otro_servicio_no_entran(self):
        self.d["bulletins"][0]["regions"].append({"regionID": "ES-CT-RF", "name": "Ribagorçana"})
        self.assertEqual(len(self.lee()["zonas"]), 20)

    def test_sin_estructura_no_se_publica_nada(self):
        def sin_zona_horaria(d): d["bulletins"][1]["validTime"]["endTime"] = "2026-12-22T17:00:00"
        def sin_validez(d): del d["bulletins"][1]["validTime"]
        def al_reves(d): d["bulletins"][1]["validTime"]["endTime"] = "2026-12-20T16:00:00Z"
        def sin_regiones(d): del d["bulletins"][1]["regions"]
        def vacio(d): d["bulletins"] = []
        for rompe in (sin_zona_horaria, sin_validez, al_reves, sin_regiones, vacio):
            with self.subTest(rompe.__name__):
                d = copy.deepcopy(MUESTRA)
                rompe(d)
                with self.assertRaises(B.Ilegible):
                    B.normaliza(d, LEIDO, NOMBRES)
        for d in ({}, [], None, {"bulletins": "no"}):
            with self.assertRaises(B.Ilegible):
                B.normaliza(d, LEIDO, NOMBRES)


class Cliente:
    def __init__(self, respuesta):
        self.respuesta, self.pedidas = respuesta, []

    def texto(self, url, usar_cache=True):
        self.pedidas.append((url, usar_cache))
        if isinstance(self.respuesta, Exception):
            raise self.respuesta
        return self.respuesta


def con_estado(estado):
    return mock.patch.dict(FUENTES, {"aludes_aragon": replace(FUENTES["aludes_aragon"], estado=estado)})


class Conector(unittest.TestCase):
    def test_con_candado_no_pide_nada(self):
        c = Cliente(json.dumps(MUESTRA))
        with con_estado(PENDIENTE):
            d = P.lee(c)
        self.assertEqual((d["estado"], c.pedidas), ("pendiente", []))
        self.assertNotIn("zonas", d)

    def test_aprobada_lee_una_vez_y_sin_cache(self):
        c = Cliente(json.dumps(MUESTRA))
        with con_estado(APROBADA):
            d = P.lee(c)
        self.assertEqual(d["estado"], "ok")
        self.assertEqual(c.pedidas, [(B.URL, False)])

    def test_si_falla_lo_dice_sin_grados_y_no_rompe(self):
        for respuesta in (TimeoutError("tarde"), "<html>Página no encontrada</html>", "{}", ""):
            with self.subTest(repr(respuesta)[:30]), con_estado(APROBADA):
                d = P.lee(Cliente(respuesta))
                self.assertEqual(d["estado"], "error")
                self.assertTrue(d["error"])
                self.assertNotIn("zonas", d)

    def test_actualiza_no_se_para_si_falla(self):
        linea = next(li for li in (RAIZ / "actualiza.sh").read_text(encoding="utf-8").splitlines()
                     if "pipeline.boletin_aludes" in li and "PY" in li)
        self.assertIn("||", linea)
        self.assertIn("rm -f web/datos/aludes_aragon.json", linea)


class Zonas(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.zonas = T.carga()
        cls.datos = {e: json.loads((RAIZ / "web" / "datos" / e / "travesia" / "travesia.json").read_text(encoding="utf-8"))
                     for e in ("formigal-panticosa", "cerler", "astun-candanchu")}

    def cima(self, est, nombre):
        return next(c for c in self.datos[est]["cimas"] if nombre in (c["nombre"], c.get("alias")))

    def ids(self, est, nombre):
        return [z["id"] for z in self.cima(est, nombre)["aludes"]["zonas"]]

    def test_las_veinte_zonas_de_eaws(self):
        self.assertEqual([z["id"] for z in self.zonas], [f"ES-AR-{i:02d}" for i in range(1, 21)])

    def test_las_cimas_de_cada_valle_caen_en_su_zona(self):
        self.assertEqual(self.ids("formigal-panticosa", "Pico de Anayet"), ["ES-AR-04"])   # Canal Roya-Portalet
        self.assertEqual(self.ids("cerler", "Pico de Castanesa"), ["ES-AR-19"])            # Cerler-Castanesa
        self.assertEqual(self.ids("astun-candanchu", "Tuca Blanca"), ["ES-AR-03"])         # Aspe-Somport
        # El Aneto está en la divisoria: norte de Maladeta y Vallibierna.
        self.assertEqual(self.ids("cerler", "Aneto"), ["ES-AR-17", "ES-AR-18"])

    def test_francia_queda_fuera_y_no_se_asigna_a_la_vecina(self):
        a = self.cima("formigal-panticosa", "Pic d'Artouste")["aludes"]
        self.assertEqual((a["zonas"], a["fuera_pct"]), ([], 100))

    def test_lo_publicado_es_lo_que_calcula_el_script(self):
        for est, d in self.datos.items():
            grafo = json.loads((RAIZ / "web" / "datos" / est / "travesia" / "travesia_grafo.json").read_text(encoding="utf-8"))
            for c in d["cimas"]:
                self.assertEqual(c["aludes"], T.de_cima(self.zonas, c), (est, c["nombre"]))
            for t in grafo["tramos"]:
                self.assertEqual(t["aludes"], T.de_trazado(self.zonas, [t["linea"]]), (est, t["id"]))
            for i in d["itinerarios"]:
                self.assertLessEqual({z["id"] for z in i["aludes"]["zonas"]}, set(NOMBRES))
            self.assertIn(T.FUENTE, d["fuentes"])

    def test_un_trazado_guarda_todas_las_zonas_que_pisa(self):
        # De la Tuca Blanca al Anayet: Aspe-Somport, Canal Roya y lo que haya en medio.
        a, b = self.cima("astun-candanchu", "Tuca Blanca"), self.cima("formigal-panticosa", "Pico de Anayet")
        r = T.de_trazado(self.zonas, [[[a["lat"], a["lon"]], [b["lat"], b["lon"]]]])
        ids = [z["id"] for z in r["zonas"]]
        self.assertIn("ES-AR-03", ids)
        self.assertIn("ES-AR-04", ids)


if __name__ == "__main__":
    unittest.main()
