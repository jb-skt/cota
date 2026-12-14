"""Zonas de travesía (Val d'Aran, Valle de Tena y Andorra): qué se lee y qué
se escribe.

Sin COTA_TRAVESIA todo sigue siendo la Val d'Aran con los ficheros de
siempre; el Valle de Tena escribe en la carpeta de Formigal. Al norte de la
frontera el MDT05 vale 0: se guarda como «sin dato» y el relieve no se lo
inventa.
"""
import math
import os
import tempfile
import unittest
from pathlib import Path

import numpy as np

from construccion import travesia_zona as TZ
from construccion.travesia_osm import convierte
from construccion.travesia_teselas import rellena


class Zonas(unittest.TestCase):
    def test_sin_variable_es_la_val_d_aran_de_siempre(self):
        if "COTA_TRAVESIA" in os.environ:
            self.skipTest("COTA_TRAVESIA puesta en el entorno")
        self.assertEqual(TZ.ID, "aran")
        self.assertEqual(TZ.Z["web"], TZ.RAIZ / "web" / "datos")
        self.assertEqual(TZ.Z["mosaico"].name, "mosaico_travesia.npz")
        self.assertEqual(TZ.Z["boletin"], "icgc")

    def test_tena_escribe_en_la_carpeta_de_formigal(self):
        t = TZ.ZONAS["tena"]
        self.assertEqual(t["web"], TZ.RAIZ / "web" / "datos" / "formigal-panticosa" / "travesia")
        self.assertEqual(t["prevision"].parent.name, "formigal-panticosa")
        self.assertEqual(t["boletin"], "aemet")
        # Nada de la Val d'Aran se pisa.
        for clave in ("mosaico", "osm", "c2c", "c2c_crudo", "refugios_crudo", "web"):
            self.assertNotEqual(t[clave], TZ.ZONAS["aran"][clave], clave)

    def test_andorra_escribe_en_la_carpeta_de_grandvalira(self):
        a = TZ.ZONAS["andorra"]
        self.assertEqual(a["web"], TZ.RAIZ / "web" / "datos" / "grandvalira" / "travesia")
        self.assertEqual(a["prevision"].parent.name, "grandvalira")
        self.assertEqual(a["boletin"], "andorra")
        for otra in ("aran", "tena"):
            for clave in ("mosaico", "osm", "c2c", "c2c_crudo", "refugios_crudo", "web"):
                self.assertNotEqual(a[clave], TZ.ZONAS[otra][clave], (otra, clave))

    def test_aragon_escribe_en_la_carpeta_de_astun_candanchu(self):
        a = TZ.ZONAS["aragon"]
        self.assertEqual(a["web"], TZ.RAIZ / "web" / "datos" / "astun-candanchu" / "travesia")
        self.assertEqual(a["prevision"].parent.name, "astun-candanchu")
        self.assertEqual(a["boletin"], "aemet")
        for otra in ("aran", "tena", "andorra"):
            for clave in ("mosaico", "osm", "c2c", "c2c_crudo", "refugios_crudo", "web"):
                self.assertNotEqual(a[clave], TZ.ZONAS[otra][clave], (otra, clave))

    def test_benasque_y_nevada_escriben_en_su_estacion(self):
        for zona, est, bol in (("benasque", "cerler", "aemet"), ("nevada", "sierra-nevada", "ninguno")):
            z = TZ.ZONAS[zona]
            self.assertEqual(z["web"], TZ.RAIZ / "web" / "datos" / est / "travesia")
            self.assertEqual(z["prevision"].parent.name, est)
            self.assertEqual(z["boletin"], bol)
            for otra in TZ.ZONAS:
                if otra == zona:
                    continue
                for clave in ("mosaico", "osm", "c2c", "c2c_crudo", "refugios_crudo", "web"):
                    self.assertNotEqual(z[clave], TZ.ZONAS[otra][clave], (zona, otra, clave))

    def test_los_boletines_son_de_la_lista(self):
        for nombre, z in TZ.ZONAS.items():
            self.assertIn(z["boletin"], ("icgc", "aemet", "andorra", "ninguno"), nombre)

    def test_las_cajas_caen_dentro_del_relieve(self):
        for nombre, z in TZ.ZONAS.items():
            lat0, lat1, lon0, lon1 = z["dem"]
            s, n, o, e = z["caja_cimas"]
            self.assertTrue(lat0 < s < n < lat1 and lon0 < o < e < lon1, nombre)


class Frontera(unittest.TestCase):
    def test_el_cero_de_francia_pasa_a_sin_dato(self):
        with tempfile.TemporaryDirectory() as d:
            ruta = Path(d) / "m.npz"
            z = np.array([[0, 0, 2100], [1500, 1800, 2200]], np.float32)
            np.savez_compressed(ruta, elev=z, lat_max=1.0, lat_min=0.0, lon_min=0.0, lon_max=1.0,
                                paso_lat=0.5, paso_lon=0.3)
            self.assertEqual(TZ.sin_francia(ruta), 2)
            e = np.load(ruta)["elev"]
            self.assertTrue(np.isnan(e[0, :2]).all())
            self.assertEqual(float(e[0, 2]), 2100.0)
            self.assertEqual(TZ.sin_francia(ruta), 0)       # la segunda vez no cambia nada

    def test_la_altura_sin_dato_es_none(self):
        from construccion.solar import Terreno
        with tempfile.TemporaryDirectory() as d:
            ruta = Path(d) / "m.npz"
            z = np.full((10, 10), 2000.0, np.float32)
            z[:, :5] = np.nan
            np.savez_compressed(ruta, elev=z, lat_max=1.0, lat_min=0.0, lon_min=0.0, lon_max=1.0,
                                paso_lat=0.1, paso_lon=0.1)
            t = Terreno(ruta)
            self.assertIsNone(t.altura(0.5, 0.1))
            self.assertAlmostEqual(t.altura(0.5, 0.9), 2000.0)

    def test_las_teselas_rellenan_con_el_borde(self):
        z = np.full((40, 40), np.nan)
        z[:, 20:] = 2500.0
        r = rellena(z, paso=4)
        self.assertFalse(np.isnan(r).any())
        self.assertTrue(np.allclose(r, 2500.0))
        sin_huecos = np.arange(16.0).reshape(4, 4)
        self.assertIs(rellena(sin_huecos), sin_huecos)


class Osm(unittest.TestCase):
    def test_picos_itinerarios_y_pueblos(self):
        els = [
            {"type": "node", "id": 2, "lat": 42.78, "lon": -0.45, "tags": {"natural": "peak", "name": "Anayet", "ele": "2574"}},
            {"type": "node", "id": 1, "lat": 42.70, "lon": -0.30, "tags": {"natural": "peak", "name": "Anayet", "ele": "1900"}},
            {"type": "node", "id": 3, "lat": 42.79, "lon": -0.40, "tags": {"place": "neighbourhood", "name": "Formigal"}},
            {"type": "way", "id": 9, "tags": {"piste:type": "skitour", "name": "Vértice de Anayet"},
             "geometry": [{"lat": 42.77, "lon": -0.44}, {"lat": 42.78, "lon": -0.45}]},
            {"type": "relation", "id": 8, "tags": {"route": "ski"},
             "members": [{"type": "way", "geometry": [{"lat": 42.70, "lon": -0.20}, {"lat": 42.71, "lon": -0.21}]},
                         {"type": "node", "lat": 42.7, "lon": -0.2}]},
        ]
        picos, its, pueblos = convierte(els)
        # Dos picos con el mismo nombre: el más alto.
        self.assertEqual([(p["nombre"], p["osm"]) for p in picos], [("Anayet", 2)])
        self.assertEqual([p["nombre"] for p in pueblos], ["Formigal"])
        self.assertEqual([i["osm"] for i in its], [8, 9])
        self.assertEqual(its[1]["lineas"], [[[42.77, -0.44], [42.78, -0.45]]])
        self.assertTrue(all(not math.isnan(c) for i in its for l in i["lineas"] for p in l for c in p))


if __name__ == "__main__":
    unittest.main()
