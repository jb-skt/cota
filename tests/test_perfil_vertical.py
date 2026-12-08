"""Pruebas del perfil vertical y la orografía de los dos modelos.

Sin red, pero **con datos de verdad**: los fixtures son el `.index` real de la
pasada IFS 2026-10-14 00Z (recortado a los campos relevantes y a unos cuantos
vecinos que son justo los que se pisarían si se indexara mal) y un GRIB2 real
del filtro de NOMADS con el perfil completo.

Estas pruebas existen porque el perfil vertical introduce una clase de fallo
que NO chilla: si tres campos distintos se guardan bajo la misma clave, el
gradiente sale de tres valores iguales, el ajuste da una pendiente plausible y
nadie se entera. Los fixtures se versionan porque el `.index` de una pasada
deja de servirse a los pocos días.
"""
from __future__ import annotations

import unittest
from datetime import datetime, timezone
from pathlib import Path

from cota.conectores.ecmwf_ifs import (ALTURAS, OROGRAFIA, PERFIL, ConectorIFS,
                                       _altura_en_metros)
from cota.conectores.noaa_gfs import ConectorGFS
from cota.conectores.noaa_gfs import PERFIL as PERFIL_GFS
from cota.descenso import gradiente_local
from cota.contrato import LIMITES, UNIDADES

UTC = timezone.utc
FIXTURES = Path(__file__).parent / "fixtures"
RUN = datetime(2026, 10, 14, 0, tzinfo=UTC)


class _ClienteFalso:
    """Sirve los fixtures y **falla si se pide red**, para que una prueba no
    pueda pasar por accidente descargando de verdad."""

    def __init__(self):
        self.pedidos: list[str] = []

    def texto(self, url: str, usar_cache: bool = True) -> str:
        self.pedidos.append(url)
        f = FIXTURES / ("ifs_" + url.rsplit("/", 1)[-1])
        if not f.exists():
            raise FileNotFoundError(url)
        return f.read_text()

    def get(self, *a, **k):
        raise AssertionError("una prueba ha intentado descargar de la red")

    def existe(self, url: str) -> bool:
        return True


class EspejoDelIFS(unittest.TestCase):
    """Primero el espejo oficial en AWS; si no tiene la pasada o no
    contesta, el portal del ECMWF. Y si ninguno contesta, es un fallo."""

    def conector(self, respuestas):
        from cota.http import ProveedorNoDisponible

        class Cliente(_ClienteFalso):
            def existe(self, url):
                r = next(v for k, v in respuestas.items() if url.startswith(k))
                if r == "429":
                    raise ProveedorNoDisponible(url)
                return r
        return ConectorIFS(Cliente())

    def test_usa_el_espejo_si_tiene_la_pasada(self):
        from cota.conectores.ecmwf_ifs import BASES
        c = self.conector({BASES[0]: True, BASES[1]: True, BASES[2]: True})
        self.assertIn(BASES[0], c.detecta_ejecucion(RUN).nota)
        self.assertTrue(c.url_grib(RUN, 3).startswith(BASES[0]))

    def test_sin_la_pasada_en_el_espejo_va_al_portal(self):
        from cota.conectores.ecmwf_ifs import BASES
        for espejo in (False, "429"):
            c = self.conector({BASES[0]: espejo, BASES[1]: True, BASES[2]: True})
            self.assertIsNotNone(c.detecta_ejecucion(RUN))
            self.assertTrue(c.url_index(RUN, 0).startswith(BASES[1]))

    def test_si_nadie_contesta_no_es_que_no_haya_pasada(self):
        from cota.conectores.ecmwf_ifs import BASES
        from cota.http import ProveedorNoDisponible
        c = self.conector({BASES[0]: False, BASES[1]: "429", BASES[2]: False})
        with self.assertRaises(ProveedorNoDisponible):
            c.detecta_ejecucion(RUN)
        self.assertIsNone(self.conector({BASES[0]: False, BASES[1]: False, BASES[2]: False})
                          .detecta_ejecucion(RUN))


    def test_solo_las_pasadas_que_llegan_a_360_h(self):
        # Las de 06/18Z acaban en 144 h: con ellas no hay días 7–14.
        c = ConectorIFS(_ClienteFalso())
        self.assertEqual(c.pasadas_utc, (0, 12))
        ahora = datetime(2026, 10, 15, 17, 10, tzinfo=UTC)
        self.assertEqual([t.hour for t in c.pasadas_candidatas(ahora, cuantas=2)], [0, 12])

    def test_un_campo_que_falla_en_una_replica_se_pide_a_otra(self):
        from cota.conectores.ecmwf_ifs import BASES
        from cota.http import ProveedorNoDisponible
        pedidos = []

        class Cliente(_ClienteFalso):
            def get(self, url, rango=None, usar_cache=True):
                pedidos.append(url)
                if url.startswith(BASES[0]):
                    raise ProveedorNoDisponible(url)
                return b"GRIB"
        c = ConectorIFS(Cliente())
        self.assertEqual(c._bytes_campo(RUN, 3, 0, 4), b"GRIB")
        self.assertEqual([u.split("/")[2] for u in pedidos],
                         [BASES[0].split("/")[2], BASES[1].split("/")[2]])


class IndiceDelIFS(unittest.TestCase):
    def setUp(self):
        self.c = ConectorIFS(_ClienteFalso())

    def test_distingue_los_tres_niveles_del_mismo_campo(self):
        """Es el fallo que esta prueba vigila: `t` existe en 925, 850, 700 y
        también en superficie. Con cuatro campos bajo la clave «t», el perfil
        saldría de un único valor repetido."""
        indice = self.c._lee_index(RUN, 0, set(PERFIL))
        self.assertEqual(set(indice), set(PERFIL),
                         "faltan niveles del perfil en el índice real")
        desplazamientos = {off for off, _ in indice.values()}
        self.assertEqual(len(desplazamientos), len(PERFIL),
                         "dos niveles apuntan al mismo rango de bytes")

    def test_el_ifs_publica_925_y_no_900(self):
        """No es un detalle: el GFS da 900 hPa y el IFS no. Declarar un 900
        que no existe, o interpolarlo en silencio, sería inventar el dato."""
        niveles = {lv for _, _, lv in PERFIL}
        self.assertIn("925", niveles)
        self.assertNotIn("900", niveles)
        # Y el nivel 900 no está en el índice real, ni para t ni para gh.
        indice = self.c._lee_index(RUN, 0, {("t", "pl", "900"),
                                            ("gh", "pl", "900")})
        self.assertEqual(indice, {})

    def test_la_orografia_solo_existe_en_el_paso_cero(self):
        """`z` de superficie es campo constante de la pasada. Si se buscara en
        cada paso no se encontraría y el descenso se quedaría sin orografía en
        todos los pasos menos el primero."""
        self.assertIn(OROGRAFIA, self.c._lee_index(RUN, 0, {OROGRAFIA}))
        self.assertEqual(self.c._lee_index(RUN, 6, {OROGRAFIA}), {})

    def test_la_orografia_se_pide_una_sola_vez_por_pasada(self):
        """0,9 MB por paso para un campo que no cambia."""
        self.c._orog[RUN] = {"ficticio": True}      # ya memorizada
        antes = len(self.c.cliente.pedidos)
        for _ in range(5):
            self.c._orografia(RUN)
        self.assertEqual(len(self.c.cliente.pedidos), antes)


class UnidadesDeAltura(unittest.TestCase):
    """El GRIB dice en qué unidades viene. Suponerlo cuesta un terreno a
    18.000 m y temperaturas de estratosfera sin que nada avise."""

    def test_geopotencial_se_divide_por_g(self):
        # z típico de un terreno a ~1.400 m: 1400 · 9,80665
        self.assertAlmostEqual(_altura_en_metros(13729.3, "m**2 s**-2"),
                               1399.99, places=1)

    def test_metros_geopotenciales_se_dejan_como_estan(self):
        for u in ("gpm", "m", "Gpm", None, ""):
            self.assertAlmostEqual(_altura_en_metros(1485.0, u), 1485.0)

    def test_sin_convertir_la_orografia_saldria_fuera_de_rango(self):
        """La red de seguridad, por si algún día falla lo anterior: el límite
        físico de `altitud_modelo_m` rechaza el valor sin convertir."""
        bajo, alto = LIMITES["altitud_modelo_m"]
        self.assertGreater(13729.3, alto)
        self.assertTrue(bajo <= _altura_en_metros(13729.3, "m**2 s**-2") <= alto)

    def test_todas_las_alturas_declaradas_estan_en_el_contrato(self):
        for v in ALTURAS:
            self.assertIn(v, UNIDADES, f"{v} sin unidad canónica")
            self.assertEqual(UNIDADES[v], "m")


class DecodificadorDelIFS(unittest.TestCase):
    """`_decodifica` devuelve una LISTA. Devolvía un diccionario por nombre, y
    con niveles de presión eso perdía campos en silencio."""

    @classmethod
    def setUpClass(cls):
        cls.datos = (FIXTURES / "gfs_pirineo_perfil.grib2").read_bytes()

    def test_no_pierde_mensajes_con_el_mismo_nombre(self):
        mensajes = ConectorIFS._decodifica(self.datos)
        self.assertIsInstance(mensajes, list)
        nombres = [m["nombre"] for m in mensajes]
        self.assertGreater(len(mensajes), len(set(nombres)),
                           "el fixture debe tener nombres repetidos, o no prueba nada")
        self.assertEqual(nombres.count("t"), 4)    # 925 no, pero 900/850/700 + sup.

    def test_lee_las_unidades_de_cada_mensaje(self):
        mensajes = ConectorIFS._decodifica(self.datos)
        unidades = {m["nombre"]: m["unidades"] for m in mensajes}
        self.assertEqual(unidades["t"], "K")
        self.assertEqual(unidades["gh"], "gpm")    # metros, no m² s⁻²
        self.assertAlmostEqual(_altura_en_metros(1485.0, unidades["gh"]), 1485.0)


class PerfilRealDelGFS(unittest.TestCase):
    """Integración sin red: GRIB real → previsiones → gradiente → descenso."""

    @classmethod
    def setUpClass(cls):
        datos = (FIXTURES / "gfs_pirineo_perfil.grib2").read_bytes()
        cls.campos = ConectorGFS._decodifica(datos)

    def test_los_tres_niveles_traen_temperaturas_DISTINTAS(self):
        temps = [self.campos[c]["valores"][0]
                 for c in (("t", "isobaricInhPa", 900),
                           ("t", "isobaricInhPa", 850),
                           ("t", "isobaricInhPa", 700))]
        self.assertEqual(len(set(temps)), 3,
                         f"los tres niveles dan lo mismo: {temps}")
        # y ordenadas: hace más frío arriba
        self.assertGreater(temps[0], temps[1])
        self.assertGreater(temps[1], temps[2])

    def test_las_alturas_crecen_al_bajar_la_presion(self):
        alts = [self.campos[c]["valores"][0]
                for c in (("gh", "isobaricInhPa", 900),
                          ("gh", "isobaricInhPa", 850),
                          ("gh", "isobaricInhPa", 700))]
        self.assertLess(alts[0], alts[1])
        self.assertLess(alts[1], alts[2])
        bajo, alto = LIMITES["altura_700hPa"]
        self.assertTrue(bajo <= alts[2] <= alto, f"700 hPa a {alts[2]} m")

    def test_el_gradiente_del_grib_real_es_fisicamente_creible(self):
        perfil = {}
        for nivel in (900, 850, 700):
            perfil[f"temperatura_{nivel}hPa"] = (
                self.campos[("t", "isobaricInhPa", nivel)]["valores"][0] - 273.15)
            perfil[f"altura_{nivel}hPa"] = (
                self.campos[("gh", "isobaricInhPa", nivel)]["valores"][0])
        g = gradiente_local(perfil)
        self.assertEqual(g.metodo, "perfil_vertical_del_modelo")
        self.assertEqual(len(g.niveles), 3)
        self.assertTrue(-9.0 < g.valor_c_km < -3.0, f"{g.valor_c_km} °C/km")
        # La incertidumbre nunca baja del suelo medido contra la XEMA.
        self.assertGreaterEqual(g.incertidumbre_c_km, 1.6)

    def test_el_perfil_del_gfs_y_el_del_ifs_declaran_niveles_distintos(self):
        """Los dos conectores son correctos y no coinciden. El contrato tiene
        que admitir los dos, y el gradiente ajustarse sobre los que haya."""
        del_gfs = {v for v, _ in PERFIL_GFS.values()}
        del_ifs = set(PERFIL.values())
        self.assertIn("temperatura_900hPa", del_gfs)
        self.assertIn("temperatura_925hPa", del_ifs)
        for v in del_gfs | del_ifs:
            self.assertIn(v, UNIDADES, f"{v} fuera del contrato")


if __name__ == "__main__":
    unittest.main(verbosity=2)


class InformeDeLaIngesta(unittest.TestCase):
    """«No hay pasada» y «no puedo saber si hay pasada» son dos cosas, y el
    informe de la ingesta tiene que distinguirlas. Si las mezcla, el sistema
    se queda esperando callado y el informe dice que todo va bien."""

    def _ingiere(self, ultima):
        import tempfile
        from unittest import mock
        from cota import ingesta
        from cota.almacen import Almacen
        from cota.http import Cliente

        class ConectorFalso:
            provider_id = "noaa"
            model_id = "gfs_0p25"

            def __init__(self, cliente):
                pass

            def ultima_disponible(self, cuantas=4):
                return ultima()

        with tempfile.TemporaryDirectory() as tmp:
            a = Almacen(Path(tmp) / "p.sqlite")
            try:
                with mock.patch.dict(ingesta.DISPONIBLES,
                                     {"gfs_0p25": ConectorFalso}):
                    return ingesta.ingiere(
                        "gfs_0p25", [0], estaciones=["baqueira-beret"],
                        almacen=a, cliente=Cliente(cache_dir=None),
                        verbose=False)
            finally:
                a.cerrar()

    def test_sin_pasada_publicada_se_espera_sin_marcar_fallo(self):
        informe = self._ingiere(lambda: None)
        self.assertEqual(informe["estado"], "sin_ejecucion_publicada")
        self.assertNotIn("error", informe)

    def test_proveedor_que_no_contesta_no_se_confunde_con_eso(self):
        from cota.http import ProveedorNoDisponible

        def revienta():
            raise ProveedorNoDisponible("429 Too Many Requests")

        informe = self._ingiere(revienta)
        self.assertEqual(informe["estado"], "proveedor_no_disponible")
        self.assertIn("429", informe["error"])


class ConectorDelDWD(unittest.TestCase):
    """El DWD no tiene índice ni API: la ruta del fichero ES la consulta.

    Un nombre mal construido no da error de validación, da un 404 que el
    conector trata como «paso no publicado» y se traduce en una variable que
    falta sin que nada chille. Por eso se fijan aquí, con las rutas reales
    comprobadas en el servidor el 2026-12-08 (las anteriores se cerraron el
    30 de noviembre).
    """

    P = "https://opendata.dwd.de/weather/nwp/v1/m/icon-eu/p"

    def setUp(self):
        from cota.conectores.dwd_icon_eu import ConectorICONEU
        self.c = ConectorICONEU(_ClienteFalso())
        self.run = datetime(2026, 12, 8, 12, tzinfo=UTC)

    def test_ruta_de_un_campo_de_superficie(self):
        self.assertEqual(self.c._fichero_superficie(self.run, 3, "t_2m"),
                         f"{self.P}/T_2M/r/2026-12-08T12%3A00/s/PT003H00M.grib2")
        self.assertTrue(self.c._fichero_superficie(self.run, 120, "t_2m").endswith("/PT120H00M.grib2"))

    def test_ruta_de_un_nivel_de_presion_en_pascales(self):
        self.assertEqual(self.c._fichero_nivel(self.run, 0, "fi", 850),
                         f"{self.P}/FI/lvt1/100/lv1/85000/r/2026-12-08T12%3A00/s/PT000H00M.grib2")

    def test_la_orografia_solo_esta_en_el_paso_0(self):
        self.assertEqual(self.c._fichero_orografia(self.run),
                         f"{self.P}/HSURF/r/2026-12-08T12%3A00/s/PT000H00M.grib2")

    def test_una_pasada_a_medias_no_se_da_por_publicada(self):
        for ultimo, hay in ((78, False), (120, True)):
            self.c.cliente.existe = lambda u, n=ultimo: int(u[-13:-10]) <= n
            self.assertEqual(self.c.detecta_ejecucion(self.run) is not None, hay, ultimo)

    # Una malla de cuatro celdas: Borreguiles, el Veleta, Baqueira y una lejana.
    LAT, LON = [37.07, 37.02, 42.70, 60.0], [-3.39, -3.36, 0.95, 20.0]

    def _con_campos(self, malla_de=lambda v: "A"):
        """El conector con los ficheros sustituidos por campos de cuatro celdas."""
        import re
        import numpy as np
        valores = {"CLAT": self.LAT, "CLON": self.LON, "HSURF": [2600, 3000, 1900, 0],
                   "T_2M": [270.15, 268.15, 275.15, 300.0], "HZEROCL": [-999.0, 2500, 2600, 0]}

        def campo(url):
            v = re.search(r"/p/([A-Z0-9_]+)/", url).group(1)
            if v not in valores:
                return None
            return {"nombre": v, "unidades": "m" if v == "HSURF" else "K",
                    "valores": np.array(valores[v], float), "malla": malla_de(v)}
        self.c._campo = campo
        self.c._precarga = lambda *a, **k: None
        self.c.cliente.existe = lambda u: True
        return self.c.detecta_ejecucion(self.run)

    def test_cada_punto_lee_su_celda_y_fuera_del_dominio_no_hay_dato(self):
        e = self._con_campos()
        puntos = [(37.0628, -3.3786), (42.69, 0.94), (28.3, -16.6)]
        v = {(r.latitude, r.variable): r.value
             for r in self.c.descarga_y_normaliza(e, puntos, [3])}
        self.assertAlmostEqual(v[(37.0628, "temperatura_2m")], -3.0, 2)
        self.assertEqual(v[(37.0628, "altitud_modelo_m")], 2600)
        self.assertAlmostEqual(v[(42.69, "temperatura_2m")], 2.0, 2)
        self.assertEqual(v[(42.69, "nivel_congelacion")], 2600)
        self.assertNotIn((37.0628, "nivel_congelacion"), v)      # −999: no definido
        self.assertFalse([k for k in v if k[0] == 28.3])

    def test_un_campo_en_otra_malla_para_la_ingesta(self):
        """Con otra numeración de celdas se leería el tiempo de otro sitio."""
        from cota.conectores.dwd_icon_eu import MallaDistinta
        for distinta in ("T_2M", "HSURF", "CLON"):
            with self.subTest(distinta=distinta):
                self.setUp()
                e = self._con_campos(lambda v, d=distinta: "B" if v == d else "A")
                with self.assertRaises(MallaDistinta):
                    self.c.descarga_y_normaliza(e, [(37.06, -3.38)], [3])

    def test_solo_las_pasadas_que_llegan_a_120_h(self):
        # El DWD publica ocho al día, pero las de 03, 09, 15 y 21 UTC se
        # quedan cortas y la app necesita 72 h. Se ingieren las largas.
        self.assertEqual(self.c.pasadas_utc, (0, 6, 12, 18))
        self.assertEqual(self.c.resolucion_grados, 0.0625)

    def test_el_perfil_usa_los_mismos_niveles_que_el_gfs(self):
        """ICON-EU publica también 875, 825, 800 y 775 hPa, que encajarían
        mejor con el terreno. Se usan 900/850/700 a propósito: son los del
        GFS, y así los gradientes de los dos modelos son comparables, que es
        el objeto de mezclarlos."""
        from cota.conectores.dwd_icon_eu import NIVELES
        self.assertEqual(NIVELES, (900, 850, 700))
        niveles_gfs = {lv for _, _, lv in PERFIL_GFS}
        self.assertEqual(set(NIVELES), niveles_gfs)

    def test_un_grib_truncado_no_se_toma_por_un_campo(self):
        self.c.cliente.get = lambda url, **kw: b"GRIB" + b"\x00" * 200
        self.assertIsNone(self.c._campo("http://x/truncado.grib2"))

    def test_esta_registrado_entre_los_modelos_disponibles(self):
        from cota.conectores import DISPONIBLES
        self.assertIn("icon_eu", DISPONIBLES)
        self.assertEqual(DISPONIBLES["icon_eu"].provider_id, "dwd")


class RespaldoALaPasadaAnterior(unittest.TestCase):
    """Si la última pasada falla al descargarse, se intenta la anterior: una
    previsión de hace seis horas, fechada, vale más que ninguna."""

    def test_cae_a_la_anterior_y_queda_completa(self):
        import tempfile
        from datetime import datetime, timezone
        from unittest import mock
        from cota import ingesta
        from cota.almacen import Almacen
        from cota.contrato import Ejecucion
        from cota.http import Cliente, ProveedorNoDisponible

        r12 = datetime(2026, 10, 15, 12, tzinfo=timezone.utc)
        r06 = datetime(2026, 10, 15, 6, tzinfo=timezone.utc)
        pedidas = []

        def ej(t):
            return Ejecucion(provider_id="noaa", model_id="gfs_0p25",
                             run_time_utc=t, descubierta_en_utc=t,
                             resolucion_grados=0.25)

        class Falso:
            provider_id = "noaa"
            model_id = "gfs_0p25"

            def __init__(self, cliente):
                pass

            def ultima_disponible(self, cuantas=4):
                return ej(r12)

            def pasadas_candidatas(self, cuantas=4):
                return [r12, r06]

            def detecta_ejecucion(self, t):
                return ej(t)

            def descarga_y_normaliza(self, e, puntos, pasos):
                pedidas.append(e.run_time_utc)
                if e.run_time_utc == r12:
                    raise ProveedorNoDisponible("429 Too Many Requests")
                return []

        with tempfile.TemporaryDirectory() as tmp:
            a = Almacen(Path(tmp) / "p.sqlite")
            try:
                with mock.patch.dict(ingesta.DISPONIBLES, {"gfs_0p25": Falso}):
                    inf = ingesta.ingiere("gfs_0p25", [0], estaciones=["baqueira-beret"],
                                          almacen=a, cliente=Cliente(cache_dir=None),
                                          verbose=False)
            finally:
                a.cerrar()
        self.assertEqual(pedidas, [r12, r06])
        self.assertEqual(inf["estado"], "completa")
        self.assertEqual(inf["respaldo"], "2026-10-15T06:00:00Z")
