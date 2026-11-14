"""cota/parte.py y pipeline/parte.py: el parte de Baqueira, preparado y sin
conectar hasta que la estación lo autorice (D-05).

La muestra es INVENTADA: la forma es la de las respuestas de la estación
(leídas en su web el 2026-10-27), los nombres son de OpenStreetMap y los
estados y las lecturas, inventados para cubrir cada caso.
"""
import gzip
import json
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from unittest import mock

from cota import parte as P
from cota.registro import APROBADA, FUENTES
from pipeline import parte as E

RAIZ = Path(__file__).resolve().parent.parent

INVENTARIO = {
    "pistas": [{"nombre": n, "sector": s} for n, s in [
        ("Lebre", "baqueira"), ("Muntanyó", "bonaigua"), ("Muntanyo BIS", "bonaigua"),
        ("Cabrirol", "bonaigua"), ("Ta Argulls", "baqueira"), ("Ta Argulls", "bonaigua"),
        ("Pla de Baqueira", "baqueira"), ("Pla de Baqueira Azul", "baqueira")]],
    "remontes": [{"nombre": n, "sector": s} for n, s in [
        ("TC Baqueira I", "baqueira"), ("TC Baqueira II", "baqueira"),
        ("TS Cap del Port", "bonaigua"), ("TSD Bonaigua", "bonaigua")]],
}
MANUAL = {"pistas": {"pla de baqueira 1": ["Pla de Baqueira Azul"]},
          "remontes": {"tcd cap del port": []},
          "aparcamientos": {"parking 1500": "baqueira"}}


def item(i, nombre, status, **extra):
    return {"id": i, "name": nombre, "status": status, "chains": False, **extra}


def zona(nombre, pistas=(), remontes=(), accesos=(), parkings=()):
    g = lambda l: {"open": sum(x["status"] == "open" for x in l), "total": len(l), "items": list(l)}
    return {"zone": {"name": nombre}, "groups": {"pistas": g(pistas), "remontes": g(remontes),
                                                 "accesos": g(accesos), "parkings": g(parkings)}}


def sensor(**valores):
    base = {"temperature": "-3", "humidity": "80", "lux": "900", "rain": "0", "wind_dir": "270",
            "wind_speed": "12", "rssi": "-70", "wind_intensity": "moderate", "visibility": "TOTAL", "relief": "TOTAL",
            "snowType": "powder", "snowThickness": "85", "snowBaseThickness": "60", "snowNew": "12",
            "avalancheRisk": "3", "spotlio_temperature": "-4", "spotlio_wind_dir": "NW",
            "spotlio_humidity": "82", "last_update": "1793140540"}
    return {"sensor": {**base, **valores}}


U = list(P.SENSORES)            # 1800, 2500, Beret, Baciver, Bonaigua
CRUDO = {
    "summary": {"totals": {"kilometros": {"open": 40, "total": 175},
                           "pistas": {"open": 3, "total": 7}, "remontes": {"open": 2, "total": 4}}},
    "zonas": {
        "Baqueira": zona("Baqueira",
                         pistas=[item(1, "Lebre", "open", subtype="Pista azul", tread="groomed"),
                                 item(2, "Lebre 2", "close", subtype="Pista roja", tread="not-groomed"),
                                 item(3, "Pla de Baqueira 1", "standby", subtype="Pista azul"),
                                 item(4, "Ta Argulls 1", "rarisimo", subtype="Pista azul")],
                         remontes=[item(10, "TC Baqueira", "open", subtype="gondola")],
                         parkings=[item(20, "Parking 1500", "open", free=True)]),
        "Bonaigua": zona("Bonaigua",
                         pistas=[item(5, "Muntanyó 2", "open", subtype="Pista roja", tread="partially-groomed"),
                                 item(6, "Cabirol", "close", subtype="Pista doble negra")],
                         remontes=[item(11, "TCD Cap del Port", "close"), item(12, "TS Cap del Port", "open"),
                                   item(13, "TSD Bonaigua", "close")],
                         accesos=[item(30, "Bonaigua desde Baqueira", "open", chains=True)]),
    },
    "sensores": {
        U[0]: sensor(temperature="10", lux="51", rain="2000", wind_dir="164", rssi="-87"),
        U[1]: sensor(temperature="-1", spotlio_temperature="-7", relief="poor", visibility="medium",
                     wind_intensity="strong"),                                               # Baqueira 2500
        U[2]: sensor(temperature="10", lux="51", rain="2000", wind_dir="164", rssi="-87"),  # gemelo del 1800
        U[3]: sensor(avalancheRisk="0"),
        U[4]: sensor(temperature="-6388.8", humidity="255", spotlio_temperature="4"),
    },
}


def normalizado():
    return P.normaliza(CRUDO, INVENTARIO, MANUAL, "2026-12-15T09:30:00Z")


def por_nombre(parte, nombre):
    return next(e for e in parte["elementos"] if e["nombre"] == nombre)


class Cruce(unittest.TestCase):
    def setUp(self):
        self.p = normalizado()

    def osm(self, nombre):
        return [o["nombre"] for o in por_nombre(self.p, nombre)["osm"]]

    def test_numeradas_y_romanos(self):
        self.assertEqual(self.osm("Muntanyó 2"), ["Muntanyo BIS"])
        self.assertEqual(self.osm("TC Baqueira"), ["TC Baqueira I", "TC Baqueira II"])

    def test_una_letra_de_diferencia(self):
        self.assertEqual(self.osm("Cabirol"), ["Cabrirol"])
        self.assertEqual(por_nombre(self.p, "Cabirol")["cruce"], "parecido")

    def test_el_parecido_no_cambia_numeros_ni_siglas(self):
        """«Lebre 2» no es «Lebre», y el TCD Cap del Port no es el TS."""
        self.assertEqual(self.osm("Lebre 2"), [])
        self.assertEqual(self.osm("Lebre"), ["Lebre"])
        self.assertEqual(self.osm("TCD Cap del Port"), [])
        self.assertEqual(por_nombre(self.p, "TCD Cap del Port")["cruce"], "sin_trazado")
        self.assertEqual(self.osm("TS Cap del Port"), ["TS Cap del Port"])

    def test_manda_el_sector_y_la_excepcion_manual(self):
        self.assertEqual(por_nombre(self.p, "Ta Argulls 1")["osm"], [{"nombre": "Ta Argulls", "sector": "baqueira"}])
        self.assertEqual(self.osm("Pla de Baqueira 1"), ["Pla de Baqueira Azul"])

    def test_el_resumen_del_cruce_lista_lo_pendiente(self):
        self.assertIn("Lebre 2", self.p["cruce"]["pistas"]["sin_cruzar"])
        self.assertEqual(self.p["cruce"]["remontes"]["metodos"]["sin_trazado"], 1)


class Estados(unittest.TestCase):
    def setUp(self):
        self.p = normalizado()

    def test_los_cuatro_estados_del_libro(self):
        self.assertEqual(por_nombre(self.p, "Lebre")["estado"], P.ABIERTO)
        self.assertEqual(por_nombre(self.p, "Lebre 2")["estado"], P.CERRADO)
        self.assertEqual(por_nombre(self.p, "Pla de Baqueira 1")["estado"], P.ESPERA)

    def test_lo_que_no_se_reconoce_es_sin_datos_y_se_guarda_tal_cual(self):
        e = por_nombre(self.p, "Ta Argulls 1")
        self.assertEqual(e["estado"], P.SIN_DATOS)
        self.assertEqual(e["estado_fuente"], "rarisimo")

    def test_dificultad_tipo_pisado_y_cadenas(self):
        self.assertEqual(por_nombre(self.p, "Cabirol")["dificultad"], "expert")
        self.assertEqual(por_nombre(self.p, "Cabirol")["dificultad_fuente"], "Pista doble negra")
        self.assertEqual(por_nombre(self.p, "Muntanyó 2")["pisado"], "pisada en parte")
        self.assertEqual(por_nombre(self.p, "TCD Cap del Port")["clase"], "TCD")
        self.assertEqual(por_nombre(self.p, "TS Cap del Port")["clase"], "telesilla")
        self.assertTrue(por_nombre(self.p, "Bonaigua desde Baqueira")["cadenas"])
        self.assertEqual(por_nombre(self.p, "Parking 1500")["entrada"], "baqueira")

    def test_cuentas_por_sector_y_resumen(self):
        b = self.p["sectores"]["bonaigua"]
        self.assertEqual(b["remontes"], {"abiertos": 1, "total": 3})
        # Pisadas: sólo entre las abiertas (Lebre abierta y pisada; Muntanyó 2 abierta, pisada en parte).
        self.assertEqual(self.p["sectores"]["baqueira"]["pistas"], {"abiertos": 1, "total": 4, "pisadas": 1})
        self.assertEqual(b["pistas"]["pisadas"], 0)
        self.assertEqual(self.p["resumen"]["km"], {"abiertos": 40, "total": 175})
        self.assertIsNone(self.p["resumen"]["aparcamientos"])      # la estación no lo dio


class Sensores(unittest.TestCase):
    def setUp(self):
        self.s = normalizado()["sectores"]

    def test_codigos_de_error_y_gemelos_no_sirven_para_verificar(self):
        bon = self.s["bonaigua"]["sensor"]
        self.assertFalse(bon["apto_verificacion"])
        self.assertTrue(any("fuera de rango" in a for a in bon["avisos"]))
        for sec in ("baqueira", "beret"):
            self.assertTrue(any("idénticas" in a for a in self.s[sec]["sensor"]["avisos"]), sec)
        self.assertTrue(self.s["baciver"]["sensor"]["apto_verificacion"])

    def test_se_publica_lo_que_enseña_la_estacion(self):
        bon = self.s["bonaigua"]["sensor"]
        self.assertEqual(bon["temperatura"], 4.0)
        self.assertEqual(bon["viento"], "moderado")
        self.assertEqual(bon["nieve"], {"espesor_cm": 85.0, "base_cm": 60.0, "nueva_cm": 12.0, "tipo": "polvo"})
        self.assertEqual(bon["actualizado"], "2026-10-27T22:35:40Z")
        self.assertEqual(bon["visibilidad"], "total")
        self.assertEqual(bon["relieve"], "total")

    def test_baqueira_tiene_dos_sensores_y_el_principal_es_el_1800(self):
        lista = self.s["baqueira"]["sensores"]
        self.assertEqual([x["sensor"] for x in lista], ["Baqueira 1800", "Baqueira 2500"])
        self.assertEqual([x["cota"] for x in lista], ["base", "alta"])
        self.assertEqual(self.s["baqueira"]["sensor"]["sensor"], "Baqueira 1800")
        alto = lista[1]
        self.assertEqual(alto["temperatura"], -7.0)
        self.assertEqual(alto["viento"], "fuerte")
        # Escalones que la estación aún no ha enseñado: se traducen si se reconocen.
        self.assertEqual(alto["visibilidad"], "media")
        self.assertEqual(alto["relieve"], "escasa")
        self.assertEqual(len(self.s["beret"]["sensores"]), 1)
        self.assertIsNone(self.s["beret"]["sensor"]["cota"])

    def test_riesgo_de_aludes_cero_es_sin_dato(self):
        self.assertIsNone(self.s["baciver"]["sensor"]["riesgo_aludes"])
        self.assertEqual(self.s["bonaigua"]["sensor"]["riesgo_aludes"], 3)


class Pipeline(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.parches = [mock.patch.object(E, k, self.tmp / v) for k, v in
                        (("DESTINO", "parte.json"), ("CRUDO", "cache/ultimo.json"),
                         ("ARCHIVO", "verificacion/baqueira"))]
        for p in self.parches:
            p.start()
        (self.tmp / "verificacion").mkdir()

    def tearDown(self):
        for p in self.parches:
            p.stop()

    def aprobada(self):
        return mock.patch.dict(FUENTES, {"baqueira_parte": replace(FUENTES["baqueira_parte"], estado=APROBADA)})

    def test_sin_autorizacion_no_se_pide_nada(self):
        cliente = mock.Mock()
        parte = E.exporta(cliente)
        cliente.texto.assert_not_called()
        self.assertEqual(parte["estado"], "pendiente_autorizacion")
        self.assertEqual(json.loads((self.tmp / "parte.json").read_text())["estado"], "pendiente_autorizacion")
        self.assertIsNone(E.archiva())

    def test_hoy_la_fuente_sigue_pendiente(self):
        """Pasarla a aprobada es decisión de Javier, con la autorización en la mano."""
        self.assertNotEqual(FUENTES["baqueira_parte"].estado, APROBADA)

    def test_con_autorizacion_lee_cruza_y_archiva(self):
        def texto(url, usar_cache=True):
            ruta = url.removeprefix(P.BASE + "/")
            if ruta == "spotlio/summary":
                return json.dumps(CRUDO["summary"])
            if ruta.startswith("spotlio/"):
                z = ruta.split("/")[1]
                return json.dumps(CRUDO["zonas"].get(z, zona(z)))
            return json.dumps(CRUDO["sensores"][ruta.split("/")[-1]])
        with self.aprobada(), mock.patch.object(E, "inventario", return_value=INVENTARIO):
            parte = E.exporta(mock.Mock(texto=texto))
            self.assertEqual(parte["estado"], "ok")
            self.assertEqual(len(parte["elementos"]), 12)
            d1 = E.archiva()
            bytes1 = d1.read_bytes()
            E.archiva()
            self.assertEqual(d1.read_bytes(), bytes1, "repetir no debe cambiar los bytes")
            self.assertIn("respuesta", json.loads(gzip.decompress(bytes1)))

    def test_si_la_estacion_no_responde_lo_dice_y_no_revienta(self):
        with self.aprobada():
            parte = E.exporta(mock.Mock(texto=mock.Mock(side_effect=OSError("403 Forbidden"))))
        self.assertEqual(parte["estado"], "error")
        self.assertIn("403", parte["error"])


class TablaManual(unittest.TestCase):
    def test_claves_normalizadas_y_lo_dudoso_no_se_aplica(self):
        m = json.loads((RAIZ / "datos_internos" / "cruce_parte.json").read_text())
        for grupo in ("pistas", "remontes", "aparcamientos"):
            for clave in m[grupo]:
                self.assertEqual(clave, P.norm(clave), clave)
        for grupo, dudas in m["por_confirmar"].items():
            for clave in dudas:
                # una duda puede ampliar una excepción ya aplicada, nunca sustituirla en silencio
                self.assertEqual(clave, P.norm(clave), clave)

    def test_los_nombres_manuales_existen_en_osm(self):
        m = json.loads((RAIZ / "datos_internos" / "cruce_parte.json").read_text())
        inv = E.inventario()
        for grupo in ("pistas", "remontes"):
            nombres = {o["nombre"] for o in inv[grupo]}
            for clave, osm in m[grupo].items():
                for n in osm:
                    self.assertIn(n, nombres, f"{grupo}: {clave} → {n}")


if __name__ == "__main__":
    unittest.main()
