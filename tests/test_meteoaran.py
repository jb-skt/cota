"""MeteoAran (D-24): la previsión escrita desde Vielha.

Lo que fijan, con su porqué:
- que el texto se lea entero y sin inventar: fecha de cada día, la cota de
  nieve sólo cuando el texto la da en metros (con sus rangos), y las
  temperaturas de los pueblos que cambian cada semana;
- que funcione con las dos maquetas que tiene su web (los días en <p> en las
  previsiones nuevas y en <div> en las de octubre);
- que la cota de nieve de COTA sea la misma convención que la web
  (isocero − 200 m);
- que sólo el conector le pida datos, y sólo con la fuente aprobada.
Los ejemplos son páginas reales de su web (fixtures), sin imágenes.
"""
from __future__ import annotations

import json
import unittest
from dataclasses import replace
from pathlib import Path
from unittest import mock

from cota import meteoaran as M
from cota.registro import APROBADA, FUENTES, PENDIENTE

RAIZ = Path(__file__).resolve().parent.parent
FIX = RAIZ / "tests" / "fixtures"


class Analizador(unittest.TestCase):
    def test_la_ultima_prevision(self):
        p = M.analiza((FIX / "meteoaran_prevision.html").read_text())
        self.assertEqual(len(p), 1)
        p = p[0]
        self.assertEqual(p["emitida"], "2026-11-14")
        self.assertTrue(p["titular"].startswith("Fin de semana con cielos variables"))
        self.assertEqual([d["fecha"] for d in p["dias"]], ["2026-11-14", "2026-11-15"])
        sab = p["dias"][0]
        self.assertEqual(sab["encabezado"], "Sábado 14 de noviembre")
        self.assertEqual(sab["cota_nieve"][0]["min"], 2200)
        self.assertEqual(sab["temperaturas"], [{"lugar": "Es Bòrdes", "min": 6, "max": 13},
                                               {"lugar": "Casau", "min": 5, "max": 12}])
        self.assertNotIn("°C", sab["texto"])           # las temperaturas van aparte
        self.assertNotIn("<", sab["texto"])
        # el último día no se lleva la navegación que va detrás
        self.assertNotIn("Histórico", p["dias"][-1]["texto"])
        self.assertTrue(p["dias"][-1]["texto"].endswith("jornada anterior."))

    def test_la_maqueta_antigua_y_los_rangos(self):
        p = {x["emitida"]: x for x in M.analiza((FIX / "meteoaran_historico.html").read_text())}
        d18 = p["2026-10-18"]["dias"][0]
        self.assertEqual(d18["fecha"], "2026-10-18")
        self.assertEqual([(c["min"], c["max"]) for c in d18["cota_nieve"]], [(1800, 1800), (2300, 2300)])
        d17 = p["2026-10-17"]["dias"][0]
        self.assertEqual([(c["min"], c["max"]) for c in d17["cota_nieve"]], [(1900, 2500)])

    def test_el_salto_dentro_de_la_negrita(self):
        # Así viene su página desde diciembre de 2026, con una marca invisible
        # al final del titular.
        html = ('<main><div class="text-left">08/12/2026</div><h2>Estable\ufeff</h2>'
                '<p><span><strong>Martes 8 de diciembre<br /></strong></span>Jornada estable.<br />'
                '🌡️ <strong>Bossòst</strong>: -2 °C / 9 °C</p>'
                '<p><strong>Miércoles 9 de diciembre<br /></strong>Nubes altas.</p></main>')
        p = M.analiza(html)[0]
        self.assertEqual(p["titular"], "Estable")
        self.assertEqual([(d["fecha"], d["encabezado"], d["texto"]) for d in p["dias"]],
                         [("2026-12-08", "Martes 8 de diciembre", "Jornada estable."),
                          ("2026-12-09", "Miércoles 9 de diciembre", "Nubes altas.")])
        self.assertEqual(p["dias"][0]["temperaturas"], [{"lugar": "Bossòst", "min": -2, "max": 9}])

    def test_sin_cifra_no_hay_cota(self):
        self.assertEqual(M.cotas_de_nieve("cota de nieve alta, por encima de las cumbres"), [])
        self.assertEqual(M.cotas_de_nieve("cota de nieve en los 12 metros"), [])
        self.assertEqual(M.cotas_de_nieve("la cota de nieve bajará desde los 2.300 hasta los 1.800 metros")[0]["min"], 1800)

    def test_el_cambio_de_anio(self):
        html = ('<main><div class="text-left">31/12/2026</div><h2>T</h2>'
                '<p><strong>Viernes 1 de enero</strong><br/>Nieve.</p></main>')
        self.assertEqual(M.analiza(html)[0]["dias"][0]["fecha"], "2027-01-01")

    def test_la_cota_de_nieve_de_cota_es_la_de_la_web(self):
        self.assertEqual(M.cota_nieve_cota(2500), 2300)
        js = (RAIZ / "web" / "mundo" / "meteo.js").read_text()
        self.assertIn("nivelCongelacionM - 200", js)


class Conector(unittest.TestCase):
    def test_esta_aprobada(self):
        self.assertEqual(FUENTES["meteoaran"].estado, APROBADA)

    def test_sin_aprobar_no_pide_nada(self):
        from pipeline import meteoaran as P
        cliente = mock.Mock()
        with mock.patch.dict(FUENTES, {"meteoaran": replace(FUENTES["meteoaran"], estado=PENDIENTE)}), \
             mock.patch.object(P, "escribe_json") as escribe:
            s = P.exporta(cliente)
        cliente.texto.assert_not_called()
        self.assertEqual(s["estado"], "pendiente_autorizacion")
        escribe.assert_called_once()

    def test_si_su_web_falla_lo_dice_y_no_tumba_nada(self):
        from pipeline import meteoaran as P
        cliente = mock.Mock()
        cliente.texto.side_effect = OSError("caída")
        with mock.patch.object(P, "escribe_json"):
            s = P.exporta(cliente)
        self.assertEqual(s["estado"], "error")

    def test_publica_la_prevision_con_la_cota_de_cota_al_lado(self):
        from pipeline import meteoaran as P
        cliente = mock.Mock()
        cliente.texto.return_value = (FIX / "meteoaran_prevision.html").read_text()
        doc = {"horas": ["2026-11-14T08:00", "2026-11-14T12:00", "2026-11-14T22:00"],
               "sectores": {"s": {"cotas": {"media": {"series": {"congelacion": [2400, 2600, 1000]}}}}}}
        escritos = {}
        with mock.patch.object(P, "escribe_json", side_effect=lambda r, d, **k: escritos.__setitem__(r, d)), \
             mock.patch.object(Path, "read_text", return_value=json.dumps(doc)), \
             mock.patch.object(Path, "exists", return_value=True):
            s = P.exporta(cliente)
        self.assertEqual(s["estado"], "ok")
        # sólo 8–20 h: las 22 h (isocero 1.000) no cuentan
        self.assertEqual(s["cota"]["2026-11-14"], {"min": 2200, "mediana": 2300, "max": 2400})
        self.assertIsNone(s["cota"]["2026-11-15"])

    def test_solo_el_conector_le_pide_datos(self):
        """La web lee su previsión ya procesada (datos/meteoaran.json); nadie
        más descarga de meteoaran.com."""
        permitidos = {RAIZ / "cota" / "meteoaran.py", RAIZ / "pipeline" / "meteoaran.py",
                      RAIZ / "cota" / "registro.py", RAIZ / "web" / "modelos.js"}
        codigo = [p for d in ("cota", "pipeline", "medicion", "construccion", "web")
                  for p in (RAIZ / d).rglob("*") if p.suffix in (".py", ".js", ".html")]
        culpables = [str(p.relative_to(RAIZ)) for p in codigo
                     if p not in permitidos and "meteoaran.com" in p.read_text(errors="ignore")]
        self.assertEqual(culpables, [])


if __name__ == "__main__":
    unittest.main()
