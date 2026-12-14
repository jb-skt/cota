"""El parte de Aramón (Formigal-Panticosa y, desde el 2026-12-14, Cerler):
lector, candado y nieve acumulada."""
from __future__ import annotations

import json
import tempfile
import unittest
from dataclasses import replace
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

from cota import parte_aramon as A
from cota.estaciones import catalogo
from cota.registro import APROBADA, FUENTES, PENDIENTE

RAIZ = Path(__file__).resolve().parent.parent
CERRADA = (RAIZ / "tests" / "fixtures" / "aramon_parte_cerrada.html").read_text(encoding="utf-8")
AHORA = datetime(2026, 11, 28, 11, 0, tzinfo=timezone.utc)


def abierta(espesor="40/120", emitido="28 de noviembre de 2026", hora="08:15"):
    """Parte INVENTADO con la estación abierta: la forma de la página abierta
    no se ha visto todavía (cota/parte_aramon.py)."""
    return (CERRADA.replace("13:32 h del 26 de noviembre de 2026", f"{hora} h del {emitido}")
                   .replace("badge--warning", "badge--success")
                   .replace("<strong>Estación cerrada</strong>", "<strong>Estación abierta</strong>")
                   .replace('item-stats__value">0/0<', f'item-stats__value">{espesor}<'))


class Lector(unittest.TestCase):

    def test_lee_el_parte_de_hoy_con_la_estacion_cerrada(self):
        p = A.lee(CERRADA)
        self.assertEqual(p["emitido"], "2026-11-26T13:32")
        self.assertIs(p["abierta"], False)
        self.assertEqual(p["rotulo"], "Estación cerrada")
        self.assertEqual(p["cifras"]["temperatura_c"], 6.0)
        self.assertEqual(p["cifras"]["espesor_cm"], {"min": 0.0, "max": 0.0})
        # Cerrada, remontes, km y pistas van vacíos: sin dato, no cero.
        for k in ("remontes", "km", "pistas"):
            self.assertIsNone(p["cifras"][k])

    def test_abierta(self):
        p = A.lee(abierta())
        self.assertIs(p["abierta"], True)
        self.assertEqual(p["cifras"]["espesor_cm"], {"min": 40.0, "max": 120.0})

    def test_sin_hora_de_emision_es_un_error_no_un_parte(self):
        p = A.normaliza(CERRADA.replace("Emitido a las", "Publicado"), "2026-11-28T11:00:00Z")
        self.assertEqual(p["estado"], "error")


class NieveAcumulada(unittest.TestCase):

    def test_cerrada_no_es_cero_cm_sino_sin_datos(self):
        n = A.nieve_suelo(A.normaliza(CERRADA, "x"), AHORA)
        self.assertEqual(n["estado"], "sin_datos")
        self.assertIsNone(n["cm"])
        self.assertEqual(n["origen"], "parte")
        self.assertIs(n["parte"]["abierta"], False)
        self.assertIn("cerrada", n["metodo"])

    def test_abierta_da_el_maximo_y_el_estado(self):
        n = A.nieve_suelo(A.normaliza(abierta(), "x"), AHORA)
        self.assertEqual((n["cm"], n["estado"]), (120, "hay"))
        self.assertEqual(n["hasta"], "2026-11-28T08:15")
        self.assertIn("40 a 120 cm", n["metodo"])
        n = A.nieve_suelo(A.normaliza(abierta("5/20"), "x"), AHORA)
        self.assertEqual((n["cm"], n["estado"]), (20, "poca"))

    def test_un_parte_de_hace_dias_no_vale_para_hoy(self):
        n = A.nieve_suelo(A.normaliza(abierta(emitido="25 de noviembre de 2026"), "x"), AHORA)
        self.assertEqual(n["estado"], "sin_datos")
        self.assertIn("antiguo", n["metodo"])

    def test_sin_parte_util_no_hay_nieve_suelo(self):
        self.assertIsNone(A.nieve_suelo(A.pendiente("x"), AHORA))
        self.assertIsNone(A.nieve_suelo(A.fallido("x", "y"), AHORA))


class Candado(unittest.TestCase):

    def test_la_fuente_esta_aprobada(self):
        self.assertEqual(FUENTES["aramon_parte"].estado, APROBADA)

    def test_pendiente_no_pide_nada(self):
        from pipeline import parte_aramon as E
        cliente = mock.Mock()
        pendiente = mock.patch.dict(FUENTES, {"aramon_parte": replace(FUENTES["aramon_parte"], estado=PENDIENTE)})
        with tempfile.TemporaryDirectory() as d, pendiente, mock.patch.object(E, "DESTINO", Path(d) / "parte.json"):
            p = E.exporta(cliente)
            self.assertEqual(p["estado"], "pendiente_autorizacion")
        cliente.texto.assert_not_called()

    def test_aprobada_lee_guarda_el_crudo_y_normaliza(self):
        from pipeline import parte_aramon as E
        aprobada = mock.patch.dict(FUENTES, {"aramon_parte": replace(FUENTES["aramon_parte"], estado=APROBADA)})
        with tempfile.TemporaryDirectory() as d, aprobada, \
                mock.patch.object(E, "DESTINO", Path(d) / "parte.json"), \
                mock.patch.object(E, "CRUDO", Path(d) / "crudo.html"):
            p = E.exporta(mock.Mock(texto=mock.Mock(return_value=CERRADA)))
            self.assertEqual(p["estado"], "ok")
            self.assertTrue((Path(d) / "crudo.html").exists())
            p = E.exporta(mock.Mock(texto=mock.Mock(side_effect=OSError("timeout"))))
            self.assertEqual(p["estado"], "error")

    def test_formigal_sin_aprobar_enlaza_el_parte(self):
        from pipeline import export_prevision as X
        pendiente = mock.patch.dict(FUENTES, {"aramon_parte": replace(FUENTES["aramon_parte"], estado=PENDIENTE)})
        with pendiente:
            n = X.nieve_formigal(catalogo()["formigal-panticosa"], AHORA)
        self.assertEqual(n["estado"], "sin_datos")
        self.assertEqual(n["parte_url"], A.URL)

    def test_formigal_aprobada_usa_el_parte(self):
        from pipeline import export_prevision as X
        aprobada = mock.patch.dict(FUENTES, {"aramon_parte": replace(FUENTES["aramon_parte"], estado=APROBADA)})
        with tempfile.TemporaryDirectory() as d, aprobada:
            f = Path(d) / "parte.json"
            f.write_text(json.dumps(A.normaliza(abierta(), "x")))
            with mock.patch.object(X, "PARTE_FORMIGAL", f):
                n = X.nieve_formigal(catalogo()["formigal-panticosa"], AHORA)
        self.assertEqual((n["origen"], n["cm"]), ("parte", 120))


class Cerler(unittest.TestCase):
    """Cerler publica su parte en la misma web de Aramón y con la misma forma."""

    def test_etiquetas_vacias_no_toman_el_parrafo_de_despues(self):
        # Así venía Cerler el 2026-12-14: el bloque de etiquetas vacío y, más
        # abajo, otro párrafo («22 km») que el lector tomaba por el rótulo.
        import re
        vacio = re.sub(r'(<div class="intro-page__tags">).*?(</div>\s*</div>)', r"\1\n</div>\n</div><p>22 km</p>",
                       abierta(), count=1, flags=re.S)
        p = A.lee(vacio)
        self.assertIsNone(p["rotulo"])
        self.assertIsNone(p["abierta"])
        self.assertEqual(p["cifras"]["espesor_cm"], {"min": 40, "max": 120})

    def test_cerler_escribe_su_parte_con_su_pagina(self):
        from pipeline import parte_aramon as E
        aprobada = mock.patch.dict(FUENTES, {"aramon_parte": replace(FUENTES["aramon_parte"], estado=APROBADA)})
        cliente = mock.Mock(texto=mock.Mock(return_value=abierta()))
        with tempfile.TemporaryDirectory() as d, aprobada, \
                mock.patch.object(E, "rutas", lambda est: (Path(d) / f"{est}.json", Path(d) / f"{est}.html")):
            p = E.exporta(cliente, estacion="cerler")
            self.assertTrue((Path(d) / "cerler.json").exists())
        self.assertEqual(cliente.texto.call_args[0][0], "https://www.aramon.com/cerler/partes/parteNieve")
        self.assertEqual((p["url"], p["fuente"]), A.PAGINAS["cerler"])

    def test_la_nieve_de_cerler_sale_de_su_parte(self):
        from pipeline import export_prevision as X
        aprobada = mock.patch.dict(FUENTES, {"aramon_parte": replace(FUENTES["aramon_parte"], estado=APROBADA)})
        url, cita = A.PAGINAS["cerler"]
        with tempfile.TemporaryDirectory() as d, aprobada, mock.patch.object(X, "RAIZ", Path(d)):
            f = Path(d) / "web" / "datos" / "cerler" / "parte.json"
            f.parent.mkdir(parents=True)
            f.write_text(json.dumps(A.normaliza(abierta(), "x", url, cita)))
            n = X.nieve_formigal(catalogo()["cerler"], AHORA)
        self.assertEqual((n["origen"], n["cm"], n["fuente"]), ("parte", 120, cita))


if __name__ == "__main__":
    unittest.main()
