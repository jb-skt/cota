"""El parte resumido de ATUDEM: lector, fecha, candado y nieve acumulada.

La página guardada es la del 2026-12-14 a las 19:30 (Madrid): Baqueira y
Astún-Candanchú cerradas, Sierra Nevada abierta con 8 de 24 remontes."""
from __future__ import annotations

import json
import tempfile
import unittest
from dataclasses import replace
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

from cota import parte_atudem as A
from cota import parte_aramon as PA
from cota.registro import APROBADA, FUENTES, PENDIENTE

RAIZ = Path(__file__).resolve().parent.parent
HTML = (RAIZ / "tests" / "fixtures" / "atudem_partes_20261214.html").read_text(encoding="utf-8")
LEIDO = "2026-12-14T18:45:00Z"          # 19:45 en Madrid


class Lector(unittest.TestCase):

    def test_lee_las_tres_estaciones_de_cota(self):
        b = A.normaliza(HTML, LEIDO, "baqueira-beret")
        self.assertEqual(b["estado"], "ok")
        self.assertIs(b["abierta"], False)
        self.assertEqual(b["totales"], {"remontes": 36, "pistas": 122, "km": 171})
        ac = A.normaliza(HTML, LEIDO, "astun-candanchu")
        self.assertEqual(ac["fila"], "Astún - Candanchú")      # no «Candanchú (fondo)»
        self.assertEqual(ac["totales"]["remontes"], 40)
        sn = A.normaliza(HTML, LEIDO, "sierra-nevada")
        self.assertIs(sn["abierta"], True)
        self.assertEqual(sn["cifras"]["remontes"], 8)
        self.assertEqual(sn["totales"]["km"], 112.5)              # «112,5»
        self.assertEqual(sn["cifras"]["espesor_cm"], {"min": 20, "max": 40})
        self.assertEqual(sn["cifras"]["calidad"], "polvo")

    def test_el_estado_sale_del_titulo_no_de_los_remontes(self):
        # Vall de Núria: «Cerrada» con un remonte en marcha.
        f = A.filas(HTML)["vall de nuria"]
        self.assertIs(f["abierta"], False)
        self.assertEqual(f["remontes"], 1)

    def test_tipo_de_nieve_legible(self):
        self.assertEqual(A._calidad("POLVO-DURA"), "polvo, dura")
        self.assertEqual(A._calidad("Fresh"), "reciente")       # Baqueira, en inglés
        self.assertEqual(A._calidad("rara"), "rara")            # desconocido: tal cual
        self.assertIsNone(A._calidad("n-a"))
        self.assertIsNone(A._calidad(""))

    def test_la_hora_sin_fecha_es_de_hoy_o_de_la_vispera(self):
        self.assertEqual(A.actualizado(HTML, LEIDO), "2026-12-14T19:30")
        # Leída a las 6:10 del día siguiente, las 19:30 son de la víspera.
        self.assertEqual(A.actualizado(HTML, "2026-12-15T05:10:00Z"), "2026-12-14T19:30")

    def test_si_cambia_la_pagina_es_un_error_no_un_parte(self):
        p = A.normaliza(HTML.replace("Última actualización", "Actualizado"), LEIDO, "baqueira-beret")
        self.assertEqual(p["estado"], "error")
        p = A.normaliza(HTML.replace("Baqueira Beret", "Otra"), LEIDO, "baqueira-beret")
        self.assertEqual(p["estado"], "error")


class NieveAcumulada(unittest.TestCase):
    """La misma regla que el parte de Aramón (cota/parte_aramon.py → nieve_suelo)."""

    def test_abierta_da_el_maximo_del_parte(self):
        n = PA.nieve_suelo(A.normaliza(HTML, LEIDO, "sierra-nevada"),
                           datetime(2026, 12, 14, 19, 0, tzinfo=timezone.utc))
        self.assertEqual(n["cm"], 40)
        self.assertEqual(n["estado"], "hay")
        self.assertEqual(n["fuente"], A.CITA)
        # La hora de su página no es la del parte: se da la de la consulta.
        self.assertIn("en ATUDEM (consultado el 14 de diciembre a las 19:45)", n["metodo"])
        self.assertNotIn("19:30", n["metodo"])
        self.assertIs(n["parte"]["hora_propia"], False)

    def test_cerrada_es_sin_datos_no_cero(self):
        n = PA.nieve_suelo(A.normaliza(HTML, LEIDO, "astun-candanchu"),
                           datetime(2026, 12, 14, 19, 0, tzinfo=timezone.utc))
        self.assertEqual(n["estado"], "sin_datos")
        self.assertIsNone(n["cm"])


class Candado(unittest.TestCase):

    def test_hoy_la_fuente_esta_aprobada(self):
        # Javier, 2026-12-14: «publica sin autorización».
        self.assertEqual(FUENTES["atudem_parte"].estado, APROBADA)

    def _con(self, estado):
        return mock.patch.dict(FUENTES, {"atudem_parte": replace(FUENTES["atudem_parte"], estado=estado)})

    def test_pendiente_no_pide_nada(self):
        from pipeline import parte_atudem as E
        cliente = mock.Mock()
        with tempfile.TemporaryDirectory() as d, self._con(PENDIENTE), \
                mock.patch.object(E, "destino", lambda est: Path(d) / f"{est}.json"):
            partes = E.exporta(cliente)
        cliente.texto.assert_not_called()
        self.assertTrue(all(p["estado"] == "pendiente_autorizacion" for p in partes.values()))

    def test_aprobada_una_peticion_para_todas(self):
        from pipeline import parte_atudem as E
        cliente = mock.Mock()
        cliente.texto.return_value = HTML
        with tempfile.TemporaryDirectory() as d, self._con(APROBADA), \
                mock.patch.object(E, "destino", lambda est: Path(d) / f"{est}.json"), \
                mock.patch.object(E, "CRUDO", Path(d) / "crudo.html"):
            partes = E.exporta(cliente)
            escrito = json.loads((Path(d) / "sierra-nevada.json").read_text())
        cliente.texto.assert_called_once()
        self.assertEqual(set(partes), set(A.ESTACIONES))
        self.assertEqual(escrito["cifras"]["remontes"], 8)

    def test_sin_respuesta_lo_dice(self):
        from pipeline import parte_atudem as E
        cliente = mock.Mock()
        cliente.texto.side_effect = OSError("sin red")
        with tempfile.TemporaryDirectory() as d, self._con(APROBADA), \
                mock.patch.object(E, "destino", lambda est: Path(d) / f"{est}.json"):
            partes = E.exporta(cliente)
        self.assertTrue(all(p["estado"] == "error" for p in partes.values()))


if __name__ == "__main__":
    unittest.main()
