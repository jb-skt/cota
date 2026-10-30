"""construccion/travesia_grafo.py: nudos y tramos de «Planifica tu travesía».

Sin red ni MDT: un relieve de mentira que sube hacia el norte (30 m por cada
100 m) y waypoints como los que da camptocamp. El caso que lo motivó es el
real del Pònt deth Ressèc (2026-10-30): la reseña 50215 asocia el acceso y el
Refugi dera Restanca, y la 48436 sigue de la Restanca al Montardo.
"""
import unittest

from construccion import travesia_grafo as G

LAT0, LON0 = 42.60, 0.80
M_LAT = 1 / 111320                      # grados de latitud por metro


class Relieve:
    """Sube 0,3 m por metro hacia el norte desde 1.400 m; sin horizonte."""

    def altura(self, lat, lon):
        return 1400 + (lat - LAT0) / M_LAT * 0.3

    def pendiente_orientacion(self, lat, lon):
        return 17.0, 180.0              # mira al sur

    def horizonte(self, lat, lon, n_azimutes=72):
        return [0] * n_azimutes


R = Relieve()


def al_norte(m, este_m=0):
    """Punto a `m` metros al norte (y `este_m` al este) del origen."""
    return LAT0 + m * M_LAT, LON0 + este_m * M_LAT / 0.7361


def wp(wid, tipo, m, este_m=0, nombre=None):
    lat, lon = al_norte(m, este_m)
    return {"id": wid, "tipo": tipo, "nombre": nombre or f"{tipo} {wid}", "z": round(R.altura(lat, lon)),
            "lat": lat, "lon": lon}


def linea(desde_m, hasta_m, paso=100):
    return [list(al_norte(m)) for m in range(desde_m, hasta_m + 1, paso)]


def ruta(rid, puntos, lineas=(), desnivel=None):
    return {"id": rid, "titulo": f"ruta {rid}", "cima": "", "url": f"https://www.camptocamp.org/routes/{rid}",
            "dificultad": None, "labande": "S2", "desnivel": desnivel, "puntos": puntos, "lineas": list(lineas)}


class Nudos(unittest.TestCase):
    def test_dos_accesos_juntos_son_una_salida_y_un_refugio_cerca_no_se_funde_con_ella(self):
        rutas = [ruta(1, [wp(10, "access", 0), wp(20, "hut", 80)]),
                 ruta(2, [wp(11, "access", 60)])]
        nudos, por_c2c = G.nudos_de(rutas, [], [])
        self.assertEqual(sorted(n["tipo"] for n in nudos), ["refugio", "salida"])
        self.assertIs(por_c2c[10], por_c2c[11])
        self.assertEqual(por_c2c[10]["c2c"], [10, 11])

    def test_el_refugio_de_osm_trae_plazas_y_web_al_de_camptocamp(self):
        lat, lon = al_norte(2000, 60)
        osm = {"id": "node/1", "nombre": "Refugi dera Restanca", "tipo": "guardado", "lat": lat, "lon": lon,
               "ele": 2010, "plazas": 80, "web": "https://example.org", "telefono": None, "osm": "x"}
        nudos, _ = G.nudos_de([ruta(1, [wp(20, "hut", 2000, nombre="Refugi dera Restanca")])], [osm], [])
        self.assertEqual(len(nudos), 1)
        self.assertEqual(nudos[0]["refugio"]["plazas"], 80)

    def test_la_cima_lleva_el_nombre_con_el_que_travesia_ensena_sus_caras(self):
        lat, lon = al_norte(3000)
        nudos, _ = G.nudos_de([ruta(1, [wp(30, "summit", 3000, nombre="Pic de Montardo")])], [],
                              [{"nombre": "Montardo", "lat": lat, "lon": lon + 0.0005}])
        self.assertEqual(nudos[0]["cima_travesia"], "Montardo")


class Paradas(unittest.TestCase):
    def test_en_el_orden_del_trazado_y_sin_la_cima_que_queda_por_encima(self):
        rutas = [ruta(1, [wp(10, "access", 0), wp(20, "hut", 1500)]),
                 ruta(2, [wp(30, "summit", 2500, 100)]),      # al lado del trazado…
                 ruta(3, [wp(40, "pass", 1000, 50)])]
        nudos, por_c2c = G.nudos_de(rutas, [], [])
        por_c2c[30]["z"] += 300                                # … pero 300 m más alta
        densos = G.densifica(linea(0, 3000))
        paradas = G.paradas_en(densos, nudos, R.altura, propios=[por_c2c[10], por_c2c[20]])
        tipos = [n["tipo"] if n else None for _, n in paradas]
        self.assertEqual(tipos, ["salida", "collado", "refugio", None])

    def test_el_trazado_que_empieza_unos_metros_antes_de_la_salida_empieza_en_ella(self):
        # Como el 52454 real: el GPS arranca ~420 m antes del Pònt deth Ressèc.
        rutas = [ruta(1, [wp(10, "access", 1000), wp(20, "hut", 2500)])]
        nudos, por_c2c = G.nudos_de(rutas, [], [])
        densos = G.densifica(linea(500, 2500))
        paradas = [n for _, n in G.paradas_en(densos, nudos, R.altura, propios=[por_c2c[10], por_c2c[20]])]
        self.assertEqual(paradas, [por_c2c[10], por_c2c[20]])

    def test_un_nudo_propio_cuenta_aunque_la_altitud_no_cuadre(self):
        rutas = [ruta(1, [wp(10, "access", 0), wp(20, "hut", 1500)])]
        nudos, por_c2c = G.nudos_de(rutas, [], [])
        por_c2c[20]["z"] += 200
        densos = G.densifica(linea(0, 2000))
        sin = [n for _, n in G.paradas_en(densos, nudos, R.altura)]
        con = [n for _, n in G.paradas_en(densos, nudos, R.altura, propios=[por_c2c[20]])]
        self.assertNotIn(por_c2c[20], sin)
        self.assertIn(por_c2c[20], con)


class Construye(unittest.TestCase):
    def setUp(self):
        self.rutas = [
            # Pònt deth Ressèc → Restanca → Montardo, con GPS
            ruta(48436, [wp(10, "access", 0), wp(20, "hut", 1500), wp(30, "summit", 3000)], [linea(0, 3000)]),
            # Pònt deth Ressèc → Restanca, con GPS, desde el mismo aparcamiento
            ruta(50215, [wp(11, "access", 40), wp(20, "hut", 1500)], [linea(0, 1500)]),
            # sin GPS: de la Restanca a una cima
            ruta(9, [wp(20, "hut", 1500), wp(31, "summit", 2600, 900)], desnivel=330),
        ]

    def test_los_tramos_van_de_nudo_a_nudo(self):
        nudos, tramos, _ = G.construye(self.rutas, [], [], R, [])
        por_id = {n["id"]: n for n in nudos}
        pares = sorted((t["ruta"], por_id[t["desde"]]["tipo"], por_id[t["hasta"]]["tipo"]) for t in tramos)
        self.assertEqual(pares, [(48436, "refugio", "cima"), (48436, "salida", "refugio"),
                                 (50215, "salida", "refugio")])

    def test_la_salida_es_una_sola_y_dice_cuantos_tramos_salen_de_ella(self):
        nudos, _, _ = G.construye(self.rutas, [], [], R, [])
        salidas = [n for n in nudos if n["tipo"] == "salida"]
        self.assertEqual(len(salidas), 1)
        self.assertEqual(salidas[0]["tramos"], 2)

    def test_el_perfil_sube_lo_que_sube_el_relieve(self):
        _, tramos, _ = G.construye(self.rutas, [], [], R, [])
        t = next(t for t in tramos if t["ruta"] == 50215)
        self.assertAlmostEqual(t["sube_m"], 450, delta=15)  # 1.500 m al norte × 0,3
        self.assertEqual(t["baja_m"], 0)
        self.assertEqual(t["orientacion"], 180)

    def test_sin_trazado_va_de_su_salida_a_su_punto_mas_alto(self):
        _, _, sin = G.construye(self.rutas, [], [], R, [])
        self.assertEqual(len(sin), 1)
        self.assertEqual((sin[0]["ruta"], sin[0]["desde"], sin[0]["hasta"], sin[0]["desnivel"]),
                         (9, None, "c2c-31", 330))

    def test_el_resultado_no_cambia_entre_ejecuciones(self):
        a = G.construye(self.rutas, [], [], R, [])
        b = G.construye(self.rutas, [], [], R, [])
        self.assertEqual(a, b)


if __name__ == "__main__":
    unittest.main()
