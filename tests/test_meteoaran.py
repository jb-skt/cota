"""MeteoAran (D-24): la previsión escrita desde Vielha.

Lo que fijan, con su porqué:
- que el texto se lea entero y sin inventar: fecha de cada día, la cota de
  nieve sólo cuando el texto la da en metros (con sus rangos), y las
  temperaturas de los pueblos que cambian cada semana;
- que funcione con todas las maquetas que ha tenido su web (los días en <div>
  en octubre, en <p> desde noviembre, el <br> dentro de la negrita y, desde el
  2026-12-20, la previsión detrás de </main>);
- que la cota de nieve de COTA sea la misma convención que la web
  (isocero − 200 m);
- que sólo el conector le pida datos, y sólo con la fuente aprobada.
Los ejemplos son páginas reales de su web (fixtures), sin imágenes.
"""
from __future__ import annotations

import json
import tempfile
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

    # Lo que manda su web desde el 2026-12-20, recortado: <main> sólo trae el
    # esqueleto de carga; la previsión llega después en un <div hidden> y se
    # repite, escapada, en un <script>.
    DIFERIDA = (
        '<main id="main"><!--$?--><template id="B:0"></template><div aria-busy="true"></div><!--/$--></main>'
        '<footer><h2 class="sr-only">Pie</h2><a href="/privacy">Privacidad</a></footer>'
        '<div hidden id="S:0">%s<a href="forecast/archive">Histórico</a></div>'
        '<script>$RC("B:0","S:0")</script>'
        '<script>self.__next_f.push([1,"\\u003cstrong\\u003eLunes 21 de diciembre\\u003c/strong\\u003e"])</script>')
    DIA_21 = (
        '<div class="text-left">21/12/2026</div><div>Más reciente</div>'
        '<%(h)s class="font-bold" data-speakable="true">Lunes de tregua\ufeff</%(h)s><div>\n<div>\n'
        '<p><strong>Lunes 21 de diciembre</strong><br />Nevadas débiles con la cota subiendo de 800 a 1.200 m '
        'y 5 cm a 2.500 m.<br />🌡️ <strong>Gausac</strong>: 0 °C / 5 °C<br /><span>🌡️ </span>'
        '<strong>Bagergue</strong><span>: -1 °C / 3 °C</span></p>\n</div>\n<div>\n'
        '<p><strong>Martes 22 de diciembre</strong><br />Temporal, con la cota de nieve en 700 m.<br />'
        '<strong>🌡️ Gausac: 0° / 4°<br />🌡️ Bagergue: -2° / 1° </strong></p>\n<p>Acumulados:</p>\n'
        '<table><tbody>\n<tr>\n<td>\n<div>\n<p><strong>Colomèrs</strong></p>\n</div>\n</td>\n'
        '<td><p>46 cm</p></td>\n</tr></tbody></table></div></div>')

    def test_la_prevision_llega_detras_de_main(self):
        # La última previsión lleva el titular en <h1>; el histórico, en <h2>.
        for h in ("h1", "h2"):
            with self.subTest(h):
                p = M.analiza(self.DIFERIDA % (self.DIA_21 % {"h": h}))
                self.assertEqual(len(p), 1)
                self.assertEqual((p[0]["emitida"], p[0]["titular"]), ("2026-12-21", "Lunes de tregua"))
                lun, mar = p[0]["dias"]
                self.assertEqual((lun["fecha"], mar["fecha"]), ("2026-12-21", "2026-12-22"))
                self.assertEqual(lun["texto"], "Nevadas débiles con la cota subiendo de 800 a 1.200 m y 5 cm a 2.500 m.")
                # La tabla, una línea por fila, y sin la navegación de detrás.
                self.assertEqual(mar["texto"], "Temporal, con la cota de nieve en 700 m.\nAcumulados:\nColomèrs, 46 cm")

    def test_las_temperaturas_con_la_negrita_en_cualquier_sitio(self):
        lun, mar = M.analiza(self.DIFERIDA % (self.DIA_21 % {"h": "h1"}))[0]["dias"]
        self.assertEqual(lun["temperaturas"], [{"lugar": "Gausac", "min": 0, "max": 5},
                                               {"lugar": "Bagergue", "min": -1, "max": 3}])
        self.assertEqual(mar["temperaturas"], [{"lugar": "Gausac", "min": 0, "max": 4},
                                               {"lugar": "Bagergue", "min": -2, "max": 1}])

    def test_el_encabezado_sin_de_o_con_dos_puntos(self):
        # Así vinieron los días 7, 12 y 14 de diciembre y el 15 de noviembre.
        for enc in ("Lunes 7 diciembre</strong><strong><br /></strong>", "Lunes 7 de diciembre:</strong><br />",
                    "Lunes 7 </strong><strong>diciembre<br /></strong>"):
            with self.subTest(enc):
                d = M.analiza('<main><div class="text-left">07/12/2026</div><h2>T</h2>'
                              f'<p><strong>{enc}Soleado.</p></main>')[0]["dias"]
                self.assertEqual([(x["fecha"], x["texto"]) for x in d], [("2026-12-07", "Soleado.")])
                self.assertFalse(d[0]["encabezado"].endswith(":"))

    def test_el_encabezado_sin_mes_o_sin_negrita(self):
        # 16 y 21 de noviembre; un día en negrita dentro de una frase no abre otro.
        p = M.analiza('<main><div class="text-left">30/11/2026</div><h2>T</h2><div>'
                      '<p><strong>Lunes 30</strong> <br />Claros.<br />🌡️ Gausac 3°/15°C<br />🌡️ Unha -2°/14°C.</p>'
                      '<p><strong>Martes 1<br /></strong>Nubes hasta el <strong>jueves 3</strong> y después sol.</p>'
                      '<p>Miércoles 2 de diciembre</p><p>Lluvia.</p></div></main>')[0]
        self.assertEqual([(d["fecha"], d["encabezado"], d["texto"]) for d in p["dias"]],
                         [("2026-11-30", "Lunes 30", "Claros."),
                          ("2026-12-01", "Martes 1", "Nubes hasta el jueves 3 y después sol."),
                          ("2026-12-02", "Miércoles 2 de diciembre", "Lluvia.")])
        self.assertEqual(p["dias"][0]["temperaturas"], [{"lugar": "Gausac", "min": 3, "max": 15},
                                                        {"lugar": "Unha", "min": -2, "max": 14}])

    def test_la_cota_a_secas_solo_si_falta_la_cota_de_nieve(self):
        def cotas(cuerpo):
            d = M.analiza('<main><div class="text-left">17/12/2026</div><h2>T</h2>'
                          f'<p><strong>Viernes 18 de diciembre</strong><br />{cuerpo}</p></main>')[0]["dias"][0]
            return [(c["min"], c["max"]) for c in d["cota_nieve"]]
        self.assertEqual(cotas("Nevadas con la cota bajando de 1.300 a 1.100 m y 15 cm por encima de 2.200 m."), [(1100, 1300)])
        self.assertEqual(cotas("La cota de nieve en 1.200 m. Por la noche, la cota en 800 m."), [(1200, 1200)])
        # Una altitud de la montaña no es la cota de nieve.
        self.assertEqual(cotas("Diez centímetros en cota 2.500 m y viento en cota alta, a 2.300 m."), [])
        # Detrás de las temperaturas hablan de otros días.
        self.assertEqual(cotas("Soleado.<br />Canejan: 1 °C / 7 °C<br />El domingo, con la cota en 1.100 m."), [])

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

    def test_el_historico_rellena_sin_tocar_lo_archivado(self):
        from pipeline import meteoaran as P
        cliente = mock.Mock()
        cliente.texto.return_value = (FIX / "meteoaran_historico.html").read_text()
        with tempfile.TemporaryDirectory() as d, mock.patch.object(P, "ARCHIVO", Path(d) / "meteoaran"):
            ya = Path(d) / "meteoaran/2026/10/2026-10-18.json.gz"
            ya.parent.mkdir(parents=True)
            ya.write_bytes(b"lo de aquel dia")
            self.assertEqual([x.name for x in P.historico(1, cliente)], ["2026-10-17.json.gz"])
            self.assertEqual(ya.read_bytes(), b"lo de aquel dia")
            self.assertEqual(P.historico(1, cliente), [])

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
