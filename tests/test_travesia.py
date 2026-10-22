"""construccion/travesia.py: cimas de OSM y de camptocamp, alias y reseñas.

Sin red ni relieve: picos e itinerarios son fixtures. La Tuca de Betren es el
caso real que lo motivó (2026-10-22): en OSM es «Tuc des Molassi» y en
camptocamp «Tuca de Betren», en el mismo punto.
"""
import unittest

from construccion import travesia as T

MOLASSI = {"osm": 577180950, "nombre": "Tuc des Molassi", "ele": "2518.4",
           "lat": 42.6449315, "lon": 0.8202636}
BETREN = {"id": 256309, "nombre": "Tuca de Betren", "z": 2518, "lat": 42.644953, "lon": 0.820247}
CORBISON = {"id": 1, "nombre": "Montcorbison", "z": 2174, "lat": 42.7090, "lon": 0.7590}


def ruta(rid, cumbres, lineas=()):
    return {"id": rid, "titulo": f"ruta {rid}", "url": f"https://www.camptocamp.org/routes/{rid}",
            "dificultad": None, "labande": None, "desnivel": 1100, "orientaciones": [],
            "lineas": list(lineas), "cumbres": cumbres}


class UnePicos(unittest.TestCase):
    def test_la_misma_cima_con_otro_nombre_es_alias_no_un_pico_nuevo(self):
        picos = T.une_picos({MOLASSI["nombre"]: MOLASSI}, [BETREN])
        self.assertEqual(list(picos), ["Tuc des Molassi"])
        self.assertEqual(picos["Tuc des Molassi"]["alias"], "Tuca de Betren")

    def test_una_cima_que_osm_no_tiene_entra_desde_camptocamp(self):
        picos = T.une_picos({MOLASSI["nombre"]: MOLASSI}, [CORBISON])
        self.assertIn("Montcorbison", picos)
        self.assertIsNone(picos["Montcorbison"]["osm"])
        self.assertEqual(picos["Montcorbison"]["c2c"], 1)

    def test_no_toca_los_picos_de_entrada(self):
        entrada = {MOLASSI["nombre"]: MOLASSI}
        T.une_picos(entrada, [BETREN])
        self.assertNotIn("alias", MOLASSI)

    def test_cada_cima_de_camptocamp_una_vez(self):
        rutas = [ruta(1, [BETREN]), ruta(2, [BETREN, CORBISON])]
        self.assertEqual(sorted(c["id"] for c in T.cumbres_c2c(rutas)), [1, 256309])


class Resenas(unittest.TestCase):
    def test_las_resenas_de_la_cima_con_y_sin_trazado(self):
        rutas = [ruta(10, [BETREN]), ruta(11, [BETREN], [[[42.64, 0.82], [42.645, 0.8202]]]),
                 ruta(12, [CORBISON])]
        r = T.resenas_de(rutas, (MOLASSI["lat"], MOLASSI["lon"]))
        self.assertEqual([x["id"] for x in r], [11, 10])          # con trazado, primero
        self.assertEqual([x["trazado"] for x in r], [True, False])


if __name__ == "__main__":
    unittest.main()
