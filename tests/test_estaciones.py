"""Segunda estación, fase 1: Formigal-Panticosa en el motor.

Lo que tiene que ser verdad para que su previsión salga de la misma ingesta
que la de Baqueira sin tocar la de Baqueira.
"""
import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from cota.estaciones import catalogo
from cota.ingesta import puntos_objetivo
from cota.registro import FUENTES, PENDIENTE

RAIZ = Path(__file__).resolve().parent.parent


class FormigalEnElCatalogo(unittest.TestCase):

    def setUp(self):
        self.e = catalogo()["formigal-panticosa"]

    def test_cinco_valles_con_tres_cotas_medidas(self):
        self.assertEqual([s for s, _ in self.e.sectores],
                         ["sextas", "izas", "anayet", "portalet", "panticosa"])
        self.assertEqual(len(self.e.puntos), 15)
        for p in self.e.puntos:
            with self.subTest(p=p.id):
                self.assertIsNotNone(p.altitud_m)
                self.assertEqual(p.fuente_altitud, "IGN MDT05 (5 m)")
                self.assertIn("OpenStreetMap way/", p.fuente_coordenada)

    def test_alta_por_encima_de_media_y_media_de_baja(self):
        for sector, _ in self.e.sectores:
            z = {p.exposicion: p.altitud_m for p in self.e.puntos if p.sector == sector}
            with self.subTest(sector=sector):
                self.assertGreater(z["alta"], z["media"])
                self.assertGreater(z["media"], z["base"])

    def test_cotas_dentro_de_la_estacion_de_osm(self):
        # Rectángulo de los dos polígonos landuse=winter_sports de OSM
        # (way/27163365 Formigal, way/27163382 Panticosa).
        for p in self.e.puntos:
            with self.subTest(p=p.id):
                self.assertTrue(42.689 <= p.lat <= 42.801, p.lat)
                self.assertTrue(-0.440 <= p.lon <= -0.259, p.lon)

    def test_altitudes_dentro_de_lo_publicado(self):
        # La estación anuncia ~1.500–2.250 m en Formigal; Panticosa baja con
        # su telecabina hasta el pueblo (~1.150 m). Un punto fuera de esto es
        # un fallo del MDT o de la asignación, no una cota real.
        for p in self.e.puntos:
            with self.subTest(p=p.id):
                self.assertTrue(1100 <= p.altitud_m <= 2300, p.altitud_m)

    def test_la_ingesta_comun_ya_baja_sus_puntos(self):
        """Una sola ingesta para todo el Pirineo: los puntos de Formigal están
        en lo que pide `actualiza.sh` (sin `--estaciones`)."""
        objetivo = set(puntos_objetivo())
        for p in self.e.puntos:
            self.assertIn((round(p.lat, 5), round(p.lon, 5)), objetivo)

    def test_grandvalira_sigue_sin_altitud(self):
        for p in catalogo()["grandvalira"].puntos:
            self.assertIsNone(p.altitud_m)


class SierraNevadaEnElCatalogo(unittest.TestCase):

    def setUp(self):
        self.e = catalogo()["sierra-nevada"]

    def test_cinco_sectores_con_tres_cotas_medidas_y_en_orden(self):
        self.assertEqual(len(self.e.sectores), 5)
        self.assertEqual(len(self.e.puntos), 15)
        for p in self.e.puntos:
            with self.subTest(p=p.id):
                self.assertEqual(p.fuente_altitud, "IGN MDT05 (5 m)")
                self.assertIn("OpenStreetMap way/", p.fuente_coordenada)
                # La estación anuncia de 2.100 a 3.300 m.
                self.assertTrue(2090 <= p.altitud_m <= 3310, p.altitud_m)
        for sector, _ in self.e.sectores:
            z = {p.exposicion: p.altitud_m for p in self.e.puntos if p.sector == sector}
            with self.subTest(sector=sector):
                self.assertGreater(z["alta"], z["media"])
                self.assertGreater(z["media"], z["base"])

    def test_la_ingesta_comun_ya_baja_sus_puntos(self):
        objetivo = set(puntos_objetivo())
        for p in self.e.puntos:
            self.assertIn((round(p.lat, 5), round(p.lon, 5)), objetivo)

    def test_el_parte_no_se_lee_sin_permiso(self):
        """Su aviso legal pide autorización escrita: sólo se enlaza."""
        self.assertEqual(FUENTES["sierranevada_parte"].estado, PENDIENTE)
        from pipeline.export_prevision import sin_observacion
        self.assertIsNone(sin_observacion(self.e)["cm"])


class NovedadesDeBaqueira(unittest.TestCase):
    """La temporada 2026-27 encima de OSM (datos_internos/baqueira_2026_27.json)."""

    def setUp(self):
        from construccion.pistas_geojson import NOVEDADES
        self.nov = json.loads(NOVEDADES.read_text())
        crudo = json.loads((RAIZ / "datos_internos" / "osm_remontes_raw.json").read_text())
        self.osm = crudo["elements"]

    def aplica(self, elementos):
        from construccion.pistas_geojson import aplica_novedades
        return aplica_novedades(elementos, "remonte", self.nov)

    def test_el_mirador_viejo_sale_y_entra_uno_nuevo(self):
        salida = self.aplica(self.osm)
        ids = {str(e["id"]) for e in salida}
        self.assertFalse(ids & set(self.nov["quitar_remontes"]))
        nuevos = [e for e in salida if e.get("aprox")]
        self.assertEqual([e["tags"]["name"] for e in nuevos],
                         [n["nombre"] for n in self.nov["remontes"]])

    def test_si_osm_ya_trae_el_nuevo_no_se_duplica(self):
        n = self.nov["remontes"][0]
        clave, _, valor = n["hasta_osm"].partition("=")
        ya = {"id": 1, "tags": {"name": n["nombre"], clave: valor}, "geometry": []}
        salida = self.aplica(self.osm + [ya])
        iguales = [e for e in salida if e["tags"].get("name") == n["nombre"] and
                   (e.get("aprox") or e["id"] == 1)]
        self.assertEqual([e["id"] for e in iguales], [1])


class ExportacionPorEstacion(unittest.TestCase):

    def test_baqueira_no_cambia_de_sitio(self):
        from pipeline.export_prevision import DESTINO, destino_de
        self.assertEqual(destino_de("baqueira-beret"), DESTINO)
        self.assertEqual(DESTINO, RAIZ / "web" / "datos" / "prevision.json")
        self.assertEqual(destino_de("formigal-panticosa"),
                         RAIZ / "web" / "datos" / "formigal-panticosa" / "prevision.json")

    def test_sin_sensor_la_nieve_acumulada_es_sin_datos(self):
        from pipeline.export_prevision import sin_observacion
        n = sin_observacion(catalogo()["formigal-panticosa"])
        self.assertEqual(n["estado"], "sin_datos")
        self.assertIsNone(n["cm"])

    def test_la_observacion_de_formigal_esta_pendiente(self):
        self.assertEqual(FUENTES["saih_ebro"].estado, PENDIENTE)


class ComprobacionPorEstacion(unittest.TestCase):

    def doc(self, sectores):
        horas_utc = [(datetime(2026, 10, 14, 22, tzinfo=timezone.utc) + timedelta(hours=k))
                     .isoformat().replace("+00:00", "Z") for k in range(72)]
        cota = {"series": {"temperatura": [1.0] * 72, "miembros": [3] * 72}}
        return json.dumps({
            "zona_horaria": "Europe/Madrid",
            "horas": [f"2026-10-15T{k % 24:02d}:00" for k in range(72)],
            "horas_utc": horas_utc,
            "pasadas": {"GFS": "2026-10-15T12:00:00Z"},
            "sectores": {s: {"cotas": {n: cota for n in ("alta", "media", "baja")}}
                         for s in sectores}})

    def comprueba(self, sectores):
        import pipeline.comprueba_publicacion as C
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "formigal-panticosa").mkdir()
            (Path(d) / "formigal-panticosa" / "prevision.json").write_text(self.doc(sectores))
            original, C.DATOS = C.DATOS, Path(d)
            try:
                return C.fallos(datetime(2026, 10, 15, 17, 10, tzinfo=timezone.utc),
                                estacion="formigal-panticosa")
            finally:
                C.DATOS = original

    def test_cinco_sectores_se_publica(self):
        self.assertEqual(self.comprueba(["a", "b", "c", "d", "e"]), [])

    def test_le_falta_un_sector_no_se_publica(self):
        self.assertTrue(any("sectores" in m for m in self.comprueba(["a", "b", "c", "d"])))


if __name__ == "__main__":
    unittest.main()
