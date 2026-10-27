"""Pruebas del Weather Engine de COTA.

Todo lo que toca red usa dobles de prueba. Los datos de producción
(`datos_cota/cota.sqlite`) no se tocan: cada prueba abre su propia base en un
directorio temporal.

    .venv/bin/python -m unittest discover -s tests -v
"""
from __future__ import annotations

import json
import tempfile
import unittest
import urllib.error
from datetime import datetime, timedelta, timezone
from pathlib import Path

from cota import contrato, registro
from cota.almacen import Almacen
from cota.conectores.base import (celda_mas_cercana, desacumula, distancia_km,
                                  normaliza_longitud)
from cota.contrato import (Ejecucion, Prevision, a_iso, componentes_a_viento,
                           evalua_calidad, fraccion_a_porcentaje,
                           kelvin_a_celsius, UNIDADES, LIMITES)
from cota.http import Cliente, DescargaIncompleta, ProveedorNoDisponible

UTC = timezone.utc


def _ejecucion(h=0) -> Ejecucion:
    return Ejecucion(provider_id="noaa", model_id="gfs_0p25",
                     run_time_utc=datetime(2026, 1, 15, h, tzinfo=UTC),
                     descubierta_en_utc=datetime(2026, 1, 15, h + 4, tzinfo=UTC),
                     resolucion_grados=0.25)


def _prevision(**kw) -> Prevision:
    base = dict(provider_id="noaa", model_id="gfs_0p25",
                run_id=_ejecucion().run_id,
                run_time_utc=datetime(2026, 1, 15, tzinfo=UTC),
                valid_time_utc=datetime(2026, 1, 15, 6, tzinfo=UTC),
                ingested_at_utc=datetime(2026, 1, 15, 5, tzinfo=UTC),
                latitude=42.7, longitude=0.96, elevation_m=1500.0,
                variable="temperatura_2m", value=-4.0, unit="degC",
                quality_status="ok", source_reference="prueba://fixture")
    base.update(kw)
    return Prevision(**base)


# --------------------------------------------------------------- unidades
class TestUnidades(unittest.TestCase):
    def test_kelvin_a_celsius(self):
        self.assertAlmostEqual(kelvin_a_celsius(273.15), 0.0, places=6)
        self.assertAlmostEqual(kelvin_a_celsius(263.15), -10.0, places=6)

    def test_nubosidad_fraccion_se_escala_siempre(self):
        self.assertEqual(fraccion_a_porcentaje(0.5), 50.0)
        self.assertEqual(fraccion_a_porcentaje(1.0), 100.0)
        self.assertEqual(fraccion_a_porcentaje(0.006), 0.6)

    def test_gfs_e_icon_no_reescalan_un_porcentaje_pequeno(self):
        # El fallo que había: 0,6 % de nube baja en GFS o ICON-EU acababa en
        # 60 % porque la escala se adivinaba por el valor. Estos dos modelos
        # publican en %, comprobado en el GRIB; su conversión es la identidad.
        from cota.conectores import noaa_gfs, dwd_icon_eu
        for clave in (("tcc", "atmosphere", 0), ("lcc", "lowCloudLayer", 0)):
            self.assertEqual(noaa_gfs.SUPERFICIE[clave][1](0.6), 0.6)
        for nombre in ("clct", "clcl", "clcm", "clch"):
            self.assertEqual(dwd_icon_eu.SUPERFICIE[nombre][1](0.6), 0.6)

    def test_isocero_no_definido_de_icon_se_descarta(self):
        from cota.conectores import dwd_icon_eu
        conv = dwd_icon_eu.SUPERFICIE["hzerocl"][1]
        self.assertIsNone(conv(0.0))
        self.assertEqual(conv(2950.0), 2950.0)

    def test_variables_nuevas_tienen_unidad_y_rango(self):
        for v in ("visibilidad", "nivel_congelacion", "nubosidad_baja"):
            self.assertIn(v, UNIDADES)
            self.assertIn(v, LIMITES)

    def test_viento_direccion_es_meteorologica(self):
        """Viento del norte: el aire viene del norte, luego v es negativa."""
        vel, d = componentes_a_viento(0.0, -5.0)
        self.assertAlmostEqual(vel, 5.0, places=6)
        self.assertAlmostEqual(d, 0.0, places=4)
        # viento del oeste: u positiva (va hacia el este)
        vel, d = componentes_a_viento(5.0, 0.0)
        self.assertAlmostEqual(d, 270.0, places=4)

    def test_todas_las_variables_tienen_unidad(self):
        for v in contrato.LIMITES:
            self.assertIn(v, contrato.UNIDADES, f"{v} sin unidad canónica")


# ----------------------------------------------------------------- fechas
class TestFechas(unittest.TestCase):
    def test_iso_exige_zona_horaria(self):
        """El proyecto ya tuvo un fallo por guardar horas locales sin marcar."""
        with self.assertRaises(ValueError):
            a_iso(datetime(2026, 1, 15, 12))

    def test_iso_normaliza_a_utc_con_sufijo(self):
        d = datetime(2026, 1, 15, 13, tzinfo=timezone(timedelta(hours=1)))
        self.assertEqual(a_iso(d), "2026-01-15T12:00:00Z")

    def test_horizonte(self):
        p = _prevision(valid_time_utc=datetime(2026, 1, 15, 18, tzinfo=UTC))
        self.assertEqual(p.horizonte_h, 18.0)


# ------------------------------------------------------------- acumulados
class TestAcumulados(unittest.TestCase):
    def test_incrementos_normales(self):
        r = dict(desacumula([(0, 0.0), (3, 2.0), (6, 5.0)]))
        self.assertEqual(r[3], 2.0)
        self.assertEqual(r[6], 3.0)

    def test_acumulado_decreciente_no_se_resta(self):
        """Si el acumulado baja, el producto cambió de ventana o falta un
        paso. Restar inventaría precipitación negativa o un cero falso."""
        r = dict(desacumula([(0, 0.0), (3, 5.0), (6, 2.0)]))
        self.assertIsNone(r[6])

    def test_ausente_se_propaga_sin_contaminar(self):
        r = dict(desacumula([(0, 0.0), (3, None), (6, 4.0)]))
        self.assertIsNone(r[3])
        self.assertIsNone(r[6], "tras un hueco no se puede calcular el incremento")

    def test_cruce_de_ventana(self):
        r = dict(desacumula([(3, 1.0), (6, 3.0)], reinicia_en=6))
        self.assertIsNone(r[6], "cruzar la ventana de acumulado no es comparable")


# ------------------------------------------------------------ coordenadas
class TestCoordenadas(unittest.TestCase):
    def test_celda_mas_cercana(self):
        # rejilla 0,25° empezando en 43 N, 0 E, descendente en latitud
        idx, clat, clon = celda_mas_cercana(42.70, 0.96, 43.0, 0.0, 0.25, 0.25,
                                            ni=11, nj=5)
        self.assertAlmostEqual(clat, 42.75, places=4)
        self.assertAlmostEqual(clon, 1.0, places=4)
        self.assertEqual(idx, 1 * 11 + 4)

    def test_celda_se_recorta_a_la_rejilla(self):
        idx, *_ = celda_mas_cercana(90.0, 359.0, 43.0, 0.0, 0.25, 0.25, 11, 5)
        self.assertLess(idx, 11 * 5)

    def test_celda_cruzando_el_meridiano_cero(self):
        """Recorte que empieza en 359,14 E (es decir, −0,86) y cruza el 0.

        Sin módulo 360 el índice salía negativo, se recortaba a 0 y TODOS los
        puntos devolvían el valor de la primera columna. Lo destapó la
        demostración de las tres estaciones: Baqueira y Grandvalira daban la
        misma temperatura al grado."""
        # rejilla de 13 columnas desde 359,25 E hacia el este, paso 0,25°
        idx_baq, _, clon_baq = celda_mas_cercana(42.70, 0.96, 43.0, 359.25,
                                                 0.25, 0.25, ni=13, nj=5)
        idx_and, _, clon_and = celda_mas_cercana(42.54, 1.73, 43.0, 359.25,
                                                 0.25, 0.25, ni=13, nj=5)
        self.assertNotEqual(idx_baq, idx_and,
                            "dos estaciones a 60 km no pueden caer en la misma celda")
        self.assertAlmostEqual(clon_baq, 1.0, places=2)
        self.assertAlmostEqual(clon_and, 1.75, places=2)

    def test_normaliza_longitud(self):
        self.assertAlmostEqual(normaliza_longitud(-0.36, True), 359.64, places=2)
        self.assertAlmostEqual(normaliza_longitud(359.64, False), -0.36, places=2)

    def test_distancia(self):
        self.assertLess(distancia_km(42.70, 0.96, 42.75, 1.00), 7.0)


# --------------------------------------------------------------- calidad
class TestCalidad(unittest.TestCase):
    def test_valor_normal(self):
        v, c = evalua_calidad("temperatura_2m", -4.0)
        self.assertEqual(c, contrato.CALIDAD_OK)

    def test_valor_imposible_se_marca_no_se_corrige(self):
        v, c = evalua_calidad("temperatura_2m", -200.0)
        self.assertEqual(c, contrato.CALIDAD_FUERA_RANGO)
        self.assertEqual(v, -200.0, "el valor se conserva para poder auditarlo")

    def test_ausente(self):
        self.assertEqual(evalua_calidad("temperatura_2m", None)[1],
                         contrato.CALIDAD_AUSENTE)
        self.assertEqual(evalua_calidad("temperatura_2m", float("nan"))[1],
                         contrato.CALIDAD_AUSENTE)

    def test_humedad_negativa(self):
        self.assertEqual(evalua_calidad("humedad_relativa_2m", -5.0)[1],
                         contrato.CALIDAD_FUERA_RANGO)


# ------------------------------------------------------------- persistencia
class TestAlmacen(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.a = Almacen(Path(self.tmp.name) / "prueba.sqlite")
        self.a.registra_ejecucion(_ejecucion())

    def tearDown(self):
        self.a.cerrar()
        self.tmp.cleanup()

    def test_guarda_y_consulta(self):
        self.assertEqual(self.a.guarda([_prevision()]), 1)
        filas = self.a.consulta(variable="temperatura_2m")
        self.assertEqual(len(filas), 1)
        self.assertAlmostEqual(filas[0]["value"], -4.0)

    def test_idempotencia(self):
        """Ejecutar dos veces el mismo trabajo no duplica nada."""
        p = _prevision()
        self.assertEqual(self.a.guarda([p]), 1)
        self.assertEqual(self.a.guarda([p]), 0)
        self.assertEqual(self.a.guarda([p, p, p]), 0)
        self.assertEqual(len(self.a.consulta()), 1)

    def test_ejecuciones_no_se_pisan(self):
        """Dos pasadas distintas conviven: es lo que permitirá medir el error
        histórico de cada modelo."""
        self.a.registra_ejecucion(_ejecucion(6))
        self.a.guarda([_prevision(), _prevision(run_id=_ejecucion(6).run_id,
                                                run_time_utc=datetime(2026, 1, 15, 6, tzinfo=UTC))])
        self.assertEqual(len(self.a.consulta()), 2)
        self.assertEqual(len(self.a.ejecuciones()), 2)

    def test_fuera_de_rango_se_excluye_por_defecto(self):
        self.a.guarda([_prevision(value=-200.0, quality_status="fuera_rango")])
        self.assertEqual(len(self.a.consulta(solo_validas=True)), 0)
        self.assertEqual(len(self.a.consulta(solo_validas=False)), 1)

    def test_derivada_se_distingue_del_dato_de_modelo(self):
        self.a.guarda([_prevision(
            variable="precipitacion_intensidad", value=1.2,
            derivation_method="desacumulacion", derivation_version="1.0",
            input_references=("prueba://a", "prueba://b"))])
        f = self.a.consulta(variable="precipitacion_intensidad")[0]
        self.assertEqual(f["derivation_method"], "desacumulacion")
        self.assertEqual(json.loads(f["input_references"]), ["prueba://a", "prueba://b"])

    def test_rehacer_derivadas_no_toca_lo_que_publico_el_modelo(self):
        """Rehacer un cálculo de COTA no puede costar una descarga.

        La clave de identidad incluye el método pero NO la versión, así que
        corregir un método exige borrar antes. Borrar la pasada entera se
        llevaría por delante lo que bajó del modelo, que no tiene culpa.
        """
        del_modelo = _prevision()
        derivada = _prevision(variable="temperatura_cota", value=-9.5,
                              derivation_method="descenso_altitud_perfil_vertical",
                              derivation_version="1.0",
                              input_references=("prueba://a",))
        otra = _prevision(variable="precipitacion_intensidad", value=1.2,
                          derivation_method="desacumulacion",
                          derivation_version="1.0")
        self.assertEqual(self.a.guarda([del_modelo, derivada, otra]), 3)

        borradas = self.a.borra_derivadas("descenso_altitud_perfil_vertical")
        self.assertEqual(borradas, 1)
        quedan = {f["variable"] for f in self.a.consulta()}
        self.assertIn("temperatura_2m", quedan)          # el modelo, intacto
        self.assertIn("precipitacion_intensidad", quedan)  # otro método, intacto
        self.assertNotIn("temperatura_cota", quedan)

        # Y ahora la versión nueva SÍ entra, que es el punto de todo esto.
        nueva = _prevision(variable="temperatura_cota", value=-9.5,
                           derivation_method="descenso_altitud_perfil_vertical",
                           derivation_version="1.1",
                           input_references=("prueba://a",))
        self.assertEqual(self.a.guarda([nueva]), 1)
        f = self.a.consulta(variable="temperatura_cota")[0]
        self.assertEqual(f["derivation_version"], "1.1")

    def test_sin_borrar_antes_una_version_nueva_se_descarta_en_silencio(self):
        """Esto es el fallo que `borra_derivadas` existe para evitar, y se deja
        fijado en una prueba para que nadie lo redescubra a mano."""
        v10 = _prevision(variable="temperatura_cota", value=-9.5,
                         derivation_method="descenso_altitud_perfil_vertical",
                         derivation_version="1.0")
        v11 = _prevision(variable="temperatura_cota", value=-9.5,
                         derivation_method="descenso_altitud_perfil_vertical",
                         derivation_version="1.1")
        self.assertEqual(v10.clave, v11.clave)      # misma identidad
        self.assertEqual(self.a.guarda([v10]), 1)
        self.assertEqual(self.a.guarda([v11]), 0)   # descartada en silencio
        self.assertEqual(
            self.a.consulta(variable="temperatura_cota")[0]["derivation_version"],
            "1.0")

    def test_retencion_protege_la_ultima_ejecucion(self):
        vieja = Ejecucion(provider_id="noaa", model_id="gfs_0p25",
                          run_time_utc=datetime(2025, 1, 1, tzinfo=UTC),
                          descubierta_en_utc=datetime(2025, 1, 1, tzinfo=UTC),
                          resolucion_grados=0.25, estado="completa")
        self.a.registra_ejecucion(vieja)
        self.a.marca_estado(_ejecucion().run_id, "completa")
        self.a.guarda([_prevision(run_id=vieja.run_id,
                                  run_time_utc=vieja.run_time_utc,
                                  valid_time_utc=datetime(2025, 1, 1, 6, tzinfo=UTC))])
        r = self.a.aplica_retencion(dias_previsiones=30)
        self.assertGreaterEqual(r["previsiones_borradas"], 1)
        self.assertIsNotNone(self.a.ultima_ejecucion("gfs_0p25"))


# ---------------------------------------------------------------- red
class _RespuestaFalsa:
    def __init__(self, datos: bytes, longitud: str | None = None, status=200):
        self._d = datos
        self.headers = {"Content-Length": longitud} if longitud else {}
        self.status = status

    def read(self):
        return self._d

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class TestCliente(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.tmp.cleanup()

    def test_cache_evita_la_segunda_descarga(self):
        c = Cliente(cache_dir=Path(self.tmp.name))
        llamadas = []

        def falsa(pet, timeout=None, context=None):
            llamadas.append(pet.full_url)
            return _RespuestaFalsa(b"GRIB-datos")

        import urllib.request
        original = urllib.request.urlopen
        urllib.request.urlopen = falsa
        try:
            self.assertEqual(c.get("http://x/a"), b"GRIB-datos")
            self.assertEqual(c.get("http://x/a"), b"GRIB-datos")
        finally:
            urllib.request.urlopen = original
        self.assertEqual(len(llamadas), 1, "la segunda debe salir de la caché")
        self.assertEqual(c.metricas.aciertos_cache, 1)

    def test_reintenta_ante_503_y_acaba_fallando(self):
        c = Cliente(cache_dir=None, intentos=3, espera_base=0.0)
        intentos = []

        def falsa(pet, timeout=None, context=None):
            intentos.append(1)
            raise urllib.error.HTTPError(pet.full_url, 503, "no disponible", {}, None)

        import urllib.request
        original = urllib.request.urlopen
        urllib.request.urlopen = falsa
        try:
            with self.assertRaises(ProveedorNoDisponible):
                c.get("http://x/b")
        finally:
            urllib.request.urlopen = original
        self.assertEqual(len(intentos), 3)
        self.assertEqual(c.metricas.reintentos, 2)

    def test_no_reintenta_un_404(self):
        c = Cliente(cache_dir=None, intentos=4, espera_base=0.0)
        intentos = []

        def falsa(pet, timeout=None, context=None):
            intentos.append(1)
            raise urllib.error.HTTPError(pet.full_url, 404, "no existe", {}, None)

        import urllib.request
        original = urllib.request.urlopen
        urllib.request.urlopen = falsa
        try:
            with self.assertRaises(urllib.error.HTTPError):
                c.get("http://x/c")
        finally:
            urllib.request.urlopen = original
        self.assertEqual(len(intentos), 1, "un 404 no se reintenta")

    def test_un_404_al_comprobar_si_hay_pasada_significa_que_no_hay(self):
        c = Cliente(cache_dir=None, intentos=4, espera_base=0.0)
        intentos = []

        def falsa(pet, timeout=None, context=None):
            intentos.append(1)
            raise urllib.error.HTTPError(pet.full_url, 404, "no existe", {}, None)

        import urllib.request
        original = urllib.request.urlopen
        urllib.request.urlopen = falsa
        try:
            self.assertFalse(c.existe("http://x/aun-no"))
        finally:
            urllib.request.urlopen = original
        self.assertEqual(len(intentos), 1, "un 404 no se reintenta")

    def test_un_429_al_comprobar_NO_significa_que_no_haya_pasada(self):
        """El fallo que esto vigila es de los que no se ven: tragarse un 429
        como «todavía no publicada» deja la ingesta esperando callada mientras
        el informe dice que todo va bien. Pasó con data.ecmwf.int el
        2026-10-14, que devolvía 429 sin `Retry-After`."""
        c = Cliente(cache_dir=None, intentos=3, espera_base=0.0)
        intentos = []

        def falsa(pet, timeout=None, context=None):
            intentos.append(1)
            raise urllib.error.HTTPError(pet.full_url, 429,
                                         "Too Many Requests", {}, None)

        import urllib.request
        original = urllib.request.urlopen
        urllib.request.urlopen = falsa
        try:
            with self.assertRaises(ProveedorNoDisponible):
                c.existe("http://x/limitado")
        finally:
            urllib.request.urlopen = original
        self.assertEqual(len(intentos), 3, "un 429 sí se reintenta")

    def test_una_pasada_publicada_se_detecta_con_HEAD(self):
        c = Cliente(cache_dir=None, intentos=1, espera_base=0.0)
        metodos = []

        def falsa(pet, timeout=None, context=None):
            metodos.append(pet.get_method())
            return _RespuestaFalsa(b"", status=200)

        import urllib.request
        original = urllib.request.urlopen
        urllib.request.urlopen = falsa
        try:
            self.assertTrue(c.existe("http://x/publicada"))
        finally:
            urllib.request.urlopen = original
        self.assertEqual(metodos, ["HEAD"], "no debe descargar el fichero")

    def test_detecta_fichero_incompleto(self):
        c = Cliente(cache_dir=None, intentos=1, espera_base=0.0)

        def falsa(pet, timeout=None, context=None):
            return _RespuestaFalsa(b"corto", longitud="9999")

        import urllib.request
        original = urllib.request.urlopen
        urllib.request.urlopen = falsa
        try:
            with self.assertRaises(ProveedorNoDisponible):
                c.get("http://x/d")
        finally:
            urllib.request.urlopen = original


# -------------------------------------------------------------- registro
class TestRegistroFuentes(unittest.TestCase):
    def test_solo_se_ingiere_de_fuentes_aprobadas(self):
        with self.assertRaises(PermissionError):
            registro.exige_aprobada("meteofrance")
        with self.assertRaises(PermissionError):
            registro.exige_aprobada("open_meteo")

    def test_dwd_aprobada_con_el_texto_de_su_aviso_legal(self):
        """El DWD estuvo PENDIENTE porque no se había leído su licencia, y una
        vez se leyó un PDF equivocado: sus condiciones COMERCIALES de servicios
        de geodatos, que exigen acuerdo de pago. Esta prueba fija que lo que
        respalda la aprobación es el aviso legal del servidor abierto."""
        f = registro.FUENTES["dwd"]
        self.assertEqual(f.estado, registro.APROBADA)
        self.assertIn("CC BY 4.0", f.evidencia)
        self.assertIn("legal_notice", f.evidencia)
        self.assertIn("comercial", f.redistribucion.lower())
        # Y que la nota conserve el aviso de no confundir las dos licencias.
        self.assertIn("SERVICIOS de geodatos", f.notas)
        registro.exige_aprobada("dwd")           # no debe lanzar

    def test_la_atribucion_del_dwd_recoge_la_obligacion_legal(self):
        """No es sólo la licencia: el DWD-Gesetz §7 obliga a nombrar la fuente
        con independencia de ella. Si alguien recorta la atribución pensando
        que CC-BY basta, se deja fuera una obligación legal."""
        a = registro.FUENTES["dwd"].atribucion_requerida
        self.assertIn("Deutscher Wetterdienst", a)
        self.assertIn("DWD-Gesetz", a)
        self.assertIn("derivation_method", a)   # el aviso de dato modificado

    def test_snowsure_rechazada(self):
        self.assertEqual(registro.FUENTES["snowsure"].estado, registro.RECHAZADA)
        with self.assertRaises(PermissionError):
            registro.exige_aprobada("snowsure")

    def test_open_meteo_no_es_de_produccion(self):
        self.assertEqual(registro.FUENTES["open_meteo"].estado,
                         registro.SOLO_DESARROLLO)
        with self.assertRaises(PermissionError):
            registro.exige_aprobada("open_meteo")

    def test_aprobadas_tienen_evidencia_y_fecha(self):
        for f in registro.aprobadas():
            self.assertNotEqual(f.verificado_en, "—", f"{f.provider_id} sin fecha")
            self.assertGreater(len(f.evidencia), 40, f"{f.provider_id} sin evidencia")

    def test_cada_fuente_de_modelo_tiene_cita_para_el_usuario(self):
        """La cita es el texto que ve el usuario, no la descripción de la
        obligación. La app llegó a pintar «Obligatoria por DOS vías
        independientes» como cita del DWD."""
        for f in registro.aprobadas():
            if not f.modelos:
                continue
            with self.subTest(fuente=f.provider_id):
                self.assertTrue(f.cita, f"{f.provider_id} sin cita")
                for palabra in ("Obligatoria", "Citar", "Por determinar"):
                    self.assertNotIn(palabra, f.cita)

    def test_meteocat_es_observacion_y_no_modelo(self):
        """La XEMA es el termómetro contra el que se valida, no un modelo.
        Confundirlas haría que apareciese como previsión en la API."""
        f = registro.FUENTES["meteocat"]
        self.assertEqual(f.estado, registro.APROBADA)
        self.assertEqual(f.modelos, ())
        registro.exige_aprobada("meteocat")        # no debe lanzar

    def test_la_atribucion_de_meteocat_exige_la_fecha_de_actualizacion(self):
        """Es una condición LITERAL de la licencia de la Generalitat, y la más
        fácil de olvidar: citar la fuente no basta, hay que decir de cuándo es
        el dato. Si alguien recorta la atribución, esta prueba lo frena."""
        a = registro.FUENTES["meteocat"].atribucion_requerida
        self.assertIn("Generalitat de Catalunya", a)
        self.assertIn("ÚLTIMA ACTUALIZACIÓN", a)
        self.assertIn("desnaturalizar", a)

    def test_ninguna_fuente_aprobada_promete_mas_de_lo_que_dice_su_evidencia(self):
        """Si una fuente declara redistribución comercial, su evidencia tiene
        que contener el texto que lo autoriza. El registro existe para no
        tener que confiar en la memoria de nadie."""
        # La evidencia está en el idioma del original: ECMWF dice
        # «commercially», AEMET «fines comerciales».
        respaldo = ("comercial", "commercial", "dominio público",
                    "public domain")
        for f in registro.aprobadas():
            if "comercial" not in f.redistribucion.lower():
                continue
            if "no excluye el uso comercial" in f.redistribucion.lower():
                # Declara el matiz en vez de afirmarlo: eso es lo correcto,
                # pero entonces la nota tiene que explicar qué falta.
                self.assertIn("MATIZ DE LICENCIA", f.notas,
                              f"{f.provider_id} deja el uso comercial en el aire "
                              f"sin explicar el matiz en las notas")
                continue
            texto = (f.evidencia + " " + f.licencia).lower()
            self.assertTrue(
                any(r in texto for r in respaldo),
                f"{f.provider_id} afirma uso comercial sin texto que lo "
                f"respalde en la evidencia ni en la licencia")


# ------------------------------------------------------------------- API
class TestAPI(unittest.TestCase):
    """Se prueba el manejador directamente, sin levantar el servidor."""

    def setUp(self):
        from cota import api
        self.tmp = tempfile.TemporaryDirectory()
        self.bd = Path(self.tmp.name) / "api.sqlite"
        a = Almacen(self.bd)
        a.registra_ejecucion(_ejecucion())
        a.marca_estado(_ejecucion().run_id, "completa")
        a.guarda([_prevision(latitude=42.7, longitude=0.96)])
        a.cerrar()
        api._CACHE.clear()
        self.api = api
        self.manejador = api.Manejador.__new__(api.Manejador)
        self.manejador.almacen = Almacen(self.bd)

    def tearDown(self):
        self.manejador.almacen.cerrar()
        self.tmp.cleanup()

    def test_fuentes_expone_licencias(self):
        r = self.manejador._fuentes()
        ids = {f["provider_id"]: f for f in r["fuentes"]}
        self.assertEqual(ids["ecmwf"]["estado"], "aprobada")
        self.assertIn("CC-BY", ids["ecmwf"]["licencia"])
        self.assertEqual(ids["snowsure"]["estado"], "rechazada")

    def test_estaciones_declaran_su_fuente(self):
        r = self.manejador._estaciones()
        self.assertEqual(len(r["estaciones"]), 3)
        for e in r["estaciones"]:
            self.assertTrue(e["fuente"], f"{e['id']} sin fuente declarada")

    def test_altitud_sin_verificar_es_nula_no_inventada(self):
        r = self.manejador._estacion("grandvalira")
        for p in r["puntos"]:
            self.assertIsNone(p["altitud_m"])
            self.assertEqual(p["fuente_altitud"], "sin verificar")

    def test_previsiones_incluyen_metadatos_de_procedencia(self):
        r = self.manejador._previsiones({"lat": "42.7", "lon": "0.96"})
        self.assertEqual(r["total"], 1)
        p = r["previsiones"][0]
        for campo in ("run_id", "run_time_utc", "valid_time_utc", "unit",
                      "source_reference", "quality_status", "horizonte_h", "origen"):
            self.assertIn(campo, p)
        self.assertEqual(p["origen"], "modelo")
        self.assertIn("antiguedad_horas", r["metadatos"])
        self.assertIn("atribucion", r["metadatos"])

    def test_solo_se_atribuye_lo_que_aporta_datos_a_la_respuesta(self):
        """La atribución dice de dónde sale cada número. Si cita el catálogo
        entero, deja de decirlo: Meteocat está aprobada y se usa para validar,
        no para prever, y aparecía en respuestas sin un solo dato suyo."""
        r = self.manejador._previsiones({"lat": "42.7", "lon": "0.96"})
        proveedores = {p["provider_id"] for p in r["previsiones"]}
        self.assertEqual(proveedores, {"noaa"})
        atrib = " ".join(r["metadatos"]["atribucion"])
        self.assertIn("NOAA", atrib)
        self.assertNotIn("Meteocat", atrib)
        self.assertNotIn("AEMET", atrib)
        self.assertEqual(len(r["metadatos"]["atribucion"]), 1)

    def test_marca_caducado_cuando_el_dato_es_viejo(self):
        a = Almacen(self.bd)
        a.cx.execute("UPDATE previsiones SET ingested_at_utc='2020-01-01T00:00:00Z'")
        a.cerrar()
        self.api._CACHE.clear()
        r = self.manejador._previsiones({"lat": "42.7", "lon": "0.96"})
        self.assertTrue(r["metadatos"]["caducado"])
        self.assertGreater(r["metadatos"]["antiguedad_horas"], 1000)

    def test_cache_de_respuestas(self):
        q = {"lat": "42.7", "lon": "0.96"}
        self.assertEqual(self.manejador._previsiones(q)["cache"], "fallo")
        self.assertEqual(self.manejador._previsiones(q)["cache"], "acierto")

    def test_estacion_desconocida(self):
        with self.assertRaises(KeyError):
            self.manejador._estacion("no-existe")


# ----------------------------------------------------- conector sin red
class TestConectorMetadatos(unittest.TestCase):
    def test_pasadas_candidatas_respetan_el_retardo(self):
        from cota.conectores.noaa_gfs import ConectorGFS
        c = ConectorGFS.__new__(ConectorGFS)          # sin __init__: no toca red

        # A las 05:30 UTC la pasada 00Z lleva 5,5 h publicada: con 4 h de
        # retardo declarado, ya es candidata.
        cand = ConectorGFS.pasadas_candidatas(
            c, ahora=datetime(2026, 1, 15, 5, 30, tzinfo=UTC), cuantas=2)
        self.assertEqual(cand[0], datetime(2026, 1, 15, 0, tzinfo=UTC))
        self.assertEqual(cand[1], datetime(2026, 1, 14, 18, tzinfo=UTC))

        # A las 03:00 UTC sólo han pasado 3 h: la 00Z todavía no se pide, y se
        # retrocede a la 18Z del día anterior. Es lo que evita machacar al
        # proveedor con peticiones a ficheros que aún no existen.
        cand = ConectorGFS.pasadas_candidatas(
            c, ahora=datetime(2026, 1, 15, 3, 0, tzinfo=UTC), cuantas=2)
        self.assertEqual(cand[0], datetime(2026, 1, 14, 18, tzinfo=UTC))
        self.assertTrue(all(h.hour in (0, 6, 12, 18) for h in cand))
        self.assertTrue(all(h.tzinfo is not None for h in cand))

    def test_gfs_a_medio_subir_no_cuenta_y_se_usa_la_anterior(self):
        # Lo que pasó el 2026-10-27 a las 22:02 UTC: la 18Z tenía el paso 0
        # pero no los largos. No debe detectarse; la 12Z, entera, sí.
        from cota.conectores.noaa_gfs import ConectorGFS, ULTIMO_PASO
        c = ConectorGFS.__new__(ConectorGFS)          # sin __init__: no toca red
        publicados = {("18", 0), ("12", 0), ("12", ULTIMO_PASO)}

        class ClienteFalso:
            def get(self, url, usar_cache=True):
                paso = int(url.split(".f")[1][:3])
                hora = url.split("gfs.t")[1][:2]
                if (hora, paso) in publicados:
                    return b"GRIB..."
                raise urllib.error.HTTPError(url, 404, "no", None, None)

        c.cliente = ClienteFalso()
        self.assertIsNone(c.detecta_ejecucion(datetime(2026, 10, 27, 18, tzinfo=UTC)))
        e = c.detecta_ejecucion(datetime(2026, 10, 27, 12, tzinfo=UTC))
        self.assertIsNotNone(e)
        self.assertEqual(e.run_time_utc, datetime(2026, 10, 27, 12, tzinfo=UTC))
        # Y la búsqueda de la última disponible salta la 18Z.
        c.pasadas_candidatas = lambda cuantas=4: [datetime(2026, 10, 27, h, tzinfo=UTC) for h in (18, 12)]
        self.assertEqual(c.ultima_disponible().run_time_utc, datetime(2026, 10, 27, 12, tzinfo=UTC))

    def test_ifs_tiene_mas_retardo_que_gfs(self):
        from cota.conectores.ecmwf_ifs import ConectorIFS
        from cota.conectores.noaa_gfs import ConectorGFS
        self.assertGreater(ConectorIFS.retardo_publicacion_h,
                           ConectorGFS.retardo_publicacion_h)

    def test_run_id_estable_y_legible(self):
        e = _ejecucion()
        self.assertEqual(e.run_id, "noaa:gfs_0p25:2026-01-15T00:00:00Z")
        self.assertEqual(e.run_id, _ejecucion().run_id)


if __name__ == "__main__":
    unittest.main(verbosity=2)


# ------------------------------------------------------- OAuth2 Météo-France
class TestOAuthMeteoFrance(unittest.TestCase):
    """El modo de autenticación no es cosmético: `Authorization: Bearer` y la
    cabecera `apikey` no son intercambiables, y mandar el que no toca devuelve
    401. Comprobado contra el servicio real el 2026-10-14."""

    def setUp(self):
        from cota import oauth
        self.oauth = oauth
        oauth._cache.token = ""
        oauth._cache.expira_en = 0.0

    def test_cabecera_bearer_en_modo_oauth2(self):
        self.oauth._cache.token = "tk"
        self.oauth._cache.expira_en = 1e12
        self.oauth._cache.modo = "oauth2"
        self.assertEqual(self.oauth.cabeceras(), {"Authorization": "Bearer tk"})

    def test_cabecera_apikey_en_modo_apikey(self):
        self.oauth._cache.token = "tk"
        self.oauth._cache.expira_en = 1e12
        self.oauth._cache.modo = "apikey"
        self.assertEqual(self.oauth.cabeceras(), {"apikey": "tk"})

    def test_renueva_cuando_queda_menos_del_margen(self):
        import time as _t
        self.oauth._cache.token = "viejo"
        self.oauth._cache.modo = "oauth2"
        # caduca dentro de 30 s: por debajo del margen de 120 s
        self.oauth._cache.expira_en = _t.time() + 30
        pedidos = []

        def falso(credencial):
            pedidos.append(credencial)
            return "nuevo", _t.time() + 3600

        original = self.oauth._pide_token
        sec_original = self.oauth.secreto
        self.oauth._pide_token = falso
        self.oauth.secreto = lambda k: (
            "YmFzZTY0ZGVsYXBw" if k == "METEOFRANCE_APPLICATION_ID" else None)
        try:
            tok, modo = self.oauth.token()
        finally:
            self.oauth._pide_token = original
            self.oauth.secreto = sec_original
        self.assertEqual(tok, "nuevo")
        self.assertEqual(modo, "oauth2")
        self.assertEqual(len(pedidos), 1)
        self.assertEqual(pedidos[0], "YmFzZTY0ZGVsYXBw")

    def test_acepta_las_dos_formas_de_credencial(self):
        """Météo-France documenta un único APPLICATION_ID ya codificado, pero
        el portal también muestra client_id y secret por separado. Se admiten
        las dos y se produce el mismo valor Basic."""
        import base64 as _b
        sec_original = self.oauth.secreto
        try:
            self.oauth.secreto = lambda k: {"METEOFRANCE_CLIENT_ID": "id",
                                            "METEOFRANCE_CLIENT_SECRET": "sec"}.get(k)
            desde_partes = self.oauth._credencial_basic()
            self.oauth.secreto = lambda k: (
                _b.b64encode(b"id:sec").decode()
                if k == "METEOFRANCE_APPLICATION_ID" else None)
            entero = self.oauth._credencial_basic()
        finally:
            self.oauth.secreto = sec_original
        self.assertEqual(desde_partes, entero)
        self.assertEqual(_b.b64decode(entero).decode(), "id:sec")

    def test_sin_credenciales_falla_claro(self):
        original = self.oauth.secreto
        self.oauth.secreto = lambda k: None
        try:
            with self.assertRaises(self.oauth.SinCredenciales):
                self.oauth.token()
        finally:
            self.oauth.secreto = original
