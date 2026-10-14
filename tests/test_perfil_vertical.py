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

from cota.conectores.ecmwf_ifs import (ALTURAS, G, OROGRAFIA, PERFIL,
                                       ConectorIFS, _altura_en_metros)
from cota.conectores.noaa_gfs import ConectorGFS
from cota.conectores.noaa_gfs import PERFIL as PERFIL_GFS
from cota.descenso import desciende, gradiente_local
from cota.contrato import Ejecucion, LIMITES, UNIDADES, ahora_utc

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
