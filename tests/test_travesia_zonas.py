"""construccion/travesia_zonas.py: salidas del buscador de Travesía.

Un grafo de mentira con la forma del real: una salida con un itinerario con
trazado que pasa por un refugio y acaba en una cima de Travesía, otro sin
trazado hasta otra cima, y salidas sin itinerarios dentro y fuera del mapa.
"""
import unittest

from construccion import travesia_zonas as Z

CAJA = {"lat_min": 42.58, "lat_max": 42.78, "lon_min": 0.66, "lon_max": 1.10}


def nudo(nid, tipo, lat=42.70, lon=0.90, cima=None):
    n = {"id": nid, "tipo": tipo, "nombre": f"{tipo} {nid}", "z": 1500, "lat": lat, "lon": lon}
    if cima:
        n["cima_travesia"] = cima
    return n


GRAFO = {
    "nudos": [
        nudo("s1", "salida"),
        nudo("r1", "refugio"),
        nudo("c1", "cima", cima="Tuc de Beret"),
        nudo("c2", "cima", cima="Montardo"),
        nudo("c3", "cima"),                                 # cima que Travesía no enseña
        nudo("s2", "salida"),                               # sin itinerarios, dentro del mapa
        nudo("s3", "salida", lat=42.85),                    # sin itinerarios, fuera del mapa
        nudo("s4", "salida", lon=1.12),                     # fuera del mapa, pero lleva a una cima
    ],
    "tramos": [
        {"ruta": 10, "desde": "s1", "hasta": "r1"},
        {"ruta": 10, "desde": "r1", "hasta": "c1"},
        {"ruta": 11, "desde": "r1", "hasta": "c3"},         # no toca s1
    ],
    "sin_trazado": [
        {"ruta": 20, "desde": "s1", "hasta": "c2", "pasa_por": []},
        {"ruta": 21, "desde": "s1", "hasta": "c2", "pasa_por": ["r1"]},
        {"ruta": 30, "desde": "s4", "hasta": "c1", "pasa_por": []},
    ],
}


class SalidasConCimas(unittest.TestCase):
    def setUp(self):
        self.salidas = {s["id"]: s for s in Z.salidas_con_cimas(GRAFO, CAJA)}

    def test_cimas_de_los_itinerarios_que_pasan_por_la_salida(self):
        s1 = self.salidas["s1"]
        self.assertEqual(s1["itinerarios"], 3)
        self.assertEqual(s1["cimas"], [{"nombre": "Montardo", "itinerarios": 2},
                                       {"nombre": "Tuc de Beret", "itinerarios": 1}])

    def test_un_itinerario_que_no_toca_la_salida_no_cuenta(self):
        # La ruta 11 sale del refugio: su cima no es de s1 (y además no es de Travesía).
        self.assertNotIn("c3", [c["nombre"] for c in self.salidas["s1"]["cimas"]])

    def test_salida_sin_itinerarios_dentro_del_mapa_se_queda(self):
        self.assertEqual(self.salidas["s2"]["cimas"], [])
        self.assertEqual(self.salidas["s2"]["itinerarios"], 0)

    def test_fuera_del_mapa_solo_si_lleva_a_una_cima(self):
        self.assertNotIn("s3", self.salidas)
        self.assertEqual(self.salidas["s4"]["cimas"], [{"nombre": "Tuc de Beret", "itinerarios": 1}])


if __name__ == "__main__":
    unittest.main()
