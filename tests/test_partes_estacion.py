"""Los lectores con candado de cota/partes_estacion.py y su puerta en
pipeline/partes_estacion.py: leen bien sus páginas guardadas y, mientras la
fuente esté pendiente, no piden nada."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from cota import partes_estacion as P
from cota.registro import APROBADA, FUENTES, PENDIENTE
from pipeline import partes_estacion as PE

FIX = Path(__file__).parent / "fixtures"


class Grandvalira(unittest.TestCase):
    def setUp(self):
        self.p = P.normaliza_grandvalira((FIX / "grandvalira_estat_20261214.html").read_text(), "2026-12-14T16:00:00Z")

    def test_cifras_del_dia(self):
        p = self.p
        self.assertEqual(p["estado"], "ok")
        self.assertEqual(p["emitido"], "2026-12-14T15:56")
        self.assertIs(p["abierta"], True)
        self.assertEqual(p["cifras"]["remontes"], 25)
        self.assertEqual(p["cifras"]["pistas"], 25)
        self.assertEqual(p["cifras"]["km"], 31)
        self.assertEqual(p["cifras"]["espesor_cm"], {"min": 5, "max": 50})
        self.assertEqual((p["cifras"]["temperatura_min_c"], p["cifras"]["temperatura_max_c"]), (-4, 5))
        self.assertEqual(p["totales"], {"remontes": 73, "pistas": 140, "km": 214})

    def test_sectores_en_los_de_cota(self):
        s = {x["nombre"]: x for x in self.p["sectores"]}
        self.assertEqual(set(s), {"Encamp", "Canillo", "El Tarter", "Soldeu", "Peretol", "Grau Roig", "El Pas de la Casa"})
        self.assertIs(s["Encamp"]["abierto"], False)
        self.assertEqual((s["El Tarter"]["sector"], s["El Tarter"]["remontes"], s["El Tarter"]["remontes_total"]), ("tarter", 7, 12))
        self.assertEqual(s["Peretol"]["sector"], "soldeu")
        # Los remontes abiertos por sector suman los del total.
        self.assertEqual(sum(x["remontes"] for x in self.p["sectores"]), self.p["cifras"]["remontes"])

    def test_pagina_sin_datos_no_inventa(self):
        p = P.lee_grandvalira("<html><body>Manteniment</body></html>")
        self.assertIsNone(p["emitido"])
        self.assertIsNone(p["abierta"])
        self.assertIsNone(p["cifras"]["remontes"])
        self.assertEqual(p["sectores"], [])


class Candanchu(unittest.TestCase):
    def test_fuera_de_temporada(self):
        p = P.normaliza_candanchu((FIX / "candanchu_estado_20261214.json").read_text(), "2026-12-14T16:00:00Z")
        self.assertEqual(p["emitido"], "2026-04-13T08:00")      # el parte que traía: el de abril
        self.assertIs(p["abierta"], False)
        self.assertEqual(p["apertura_prevista"], "2026-12-04")
        self.assertEqual(p["totales"], {"remontes": 22, "pistas": 57, "km": 50})
        self.assertEqual(p["aludes"]["grado"], 1)
        self.assertEqual({s["sector"] for s in p["sectores"]}, {"tuca", "tobazo"})

    def test_abierta_con_hora(self):
        d = json.loads((FIX / "candanchu_estado_20261214.json").read_text())
        d.update(estacion="abierta", fecha_parte="20.12.2026", emitido="07:45")
        d["resumen"].update(remontes_abiertos=12, espesor_min_cm=40, espesor_max_cm=90)
        p = P.lee_candanchu(json.dumps(d))
        self.assertEqual(p["emitido"], "2026-12-20T07:45")
        self.assertIs(p["abierta"], True)
        self.assertEqual(p["cifras"]["espesor_cm"], {"min": 40, "max": 90})


class Candado(unittest.TestCase):
    def test_pendiente_no_pide_nada(self):
        with tempfile.TemporaryDirectory() as tmp:
            for est, (fuente, url, f, cita, _) in PE.LECTORES.items():
                self.assertEqual(FUENTES[fuente].estado, PENDIENTE, fuente)
                destino = Path(tmp) / f"{est}.json"
                with mock.patch.dict(PE.LECTORES, {est: (fuente, url, f, cita, destino)}), \
                     mock.patch("cota.http.Cliente", side_effect=AssertionError("ha pedido sin permiso")):
                    p = PE.exporta(est)
                self.assertEqual(p["estado"], "pendiente_autorizacion")
                self.assertEqual(json.loads(destino.read_text())["estado"], "pendiente_autorizacion")

    def test_aprobada_lee_y_si_falla_lo_dice(self):
        fuente, url, f, cita, _ = PE.LECTORES["grandvalira"]
        html = (FIX / "grandvalira_estat_20261214.html").read_text()

        class Cliente:
            def __init__(self, falla=False): self.falla = falla
            def texto(self, url, usar_cache=True):
                if self.falla: raise TimeoutError("sin respuesta")
                return html
        with tempfile.TemporaryDirectory() as tmp:
            destino = Path(tmp) / "gv.json"
            with mock.patch.dict(PE.LECTORES, {"grandvalira": (fuente, url, f, cita, destino)}), \
                 mock.patch.object(PE, "autorizada", return_value=True), \
                 mock.patch.object(PE, "RAIZ", Path(tmp)):
                self.assertEqual(PE.exporta("grandvalira", Cliente())["cifras"]["remontes"], 25)
                self.assertEqual(PE.exporta("grandvalira", Cliente(falla=True))["estado"], "error")


if __name__ == "__main__":
    unittest.main()
