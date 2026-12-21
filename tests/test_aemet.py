"""Termómetros de AEMET en Sierra Nevada: lector, archivo y acierto.

Las respuestas siguen el formato de la especificación de AEMET; no son una
respuesta real guardada.
"""
import io
import json
import tempfile
import unittest
import urllib.error
from datetime import date, datetime, timezone
from pathlib import Path
from unittest import mock

from cota import aemet as A
from cota.estaciones import puntos_aemet, puntos_verificacion
from cota.ingesta import puntos_objetivo
from medicion.verificacion_aemet import casos_medidos, resume, sin_helados
from pipeline import aemet as P
from pipeline.archiva_observado import lee_dia, tablas_archivadas
from tests.test_verificacion import paso

DATOS = "https://opendata.aemet.es/opendata/sh/abc123"
SOBRE = {"estado": 200, "descripcion": "exito", "datos": DATOS, "metadatos": DATOS}
FILA = {"idema": "5516D", "lon": -3.38, "lat": 37.06, "alt": 2856.0, "ubi": "SIERRA NEVADA",
        "fint": "2026-12-07T12:00:00", "ta": -2.3, "vv": 4.0, "vmax": 7.2, "hr": 73.0}


class Servidor:
    """Sustituye a `_abre`: respuestas por orden y lo que se pidió."""

    def __init__(self, *respuestas):
        self.respuestas, self.pedidas = list(respuestas), []

    def __call__(self, url, cabeceras):
        self.pedidas.append((url, cabeceras))
        r = self.respuestas.pop(0)
        if isinstance(r, Exception):
            raise r
        return r if isinstance(r, bytes) else json.dumps(r).encode()


def con(servidor, clave="clave-de-prueba"):
    return (mock.patch.object(A, "_abre", servidor), mock.patch.object(A.time, "sleep"),
            mock.patch.object(A, "carga_env", lambda: {"AEMET_API_KEY": clave} if clave else {}))


class Base(unittest.TestCase):
    def usa(self, servidor, **k):
        for p in con(servidor, **k):
            p.start()
            self.addCleanup(p.stop)
        return servidor


class Lector(Base):
    def test_la_clave_solo_va_en_la_cabecera_de_la_primera_consulta(self):
        s = self.usa(Servidor(SOBRE, [FILA]))
        self.assertEqual(A.descarga("5516D"), [FILA])
        (u1, c1), (u2, c2) = s.pedidas
        self.assertTrue(u1.endswith("/observacion/convencional/datos/estacion/5516D"))
        self.assertEqual(c1["api_key"], "clave-de-prueba")
        self.assertNotIn("clave-de-prueba", u1 + u2)
        self.assertNotIn("api_key", c2)

    def test_un_error_dentro_de_un_http_200_es_un_error_y_no_se_repite(self):
        s = self.usa(Servidor({"estado": 401, "descripcion": "API key invalido"}))
        with self.assertRaises(A.ErrorAemet) as e:
            A.descarga("5516D")
        self.assertEqual(e.exception.estado, 401)
        self.assertNotIn("clave-de-prueba", str(e.exception))
        self.assertEqual(len(s.pedidas), 1)

    def test_saturado_se_reintenta(self):
        e429 = urllib.error.HTTPError("u", 429, "Too Many Requests", {}, io.BytesIO())
        self.usa(Servidor(e429, {"estado": 429, "descripcion": "límite"}, SOBRE, [FILA]))
        self.assertEqual(len(A.descarga("5516D")), 1)

    def test_no_se_sigue_una_direccion_que_no_es_de_aemet(self):
        for mala in ("https://example.com/x", "http://opendata.aemet.es/x", ""):
            with self.subTest(mala=mala):
                s = Servidor({**SOBRE, "datos": mala})
                with mock.patch.object(A, "_abre", s), self.assertRaises(A.ErrorAemet), \
                        mock.patch.object(A, "carga_env", lambda: {"AEMET_API_KEY": "x"}):
                    A.descarga("5516D")
                self.assertEqual(len(s.pedidas), 1)

    def test_las_dos_codificaciones(self):
        self.assertEqual(A._texto("Cañar".encode("utf-8")), "Cañar")
        self.assertEqual(A._texto("Cañar".encode("iso-8859-15")), "Cañar")

    def test_hora_utc_con_y_sin_zona(self):
        for f in ("2026-12-07T12:00:00", "2026-12-07T12:00:00+0000", "2026-12-07T12:00:00Z",
                  "2026-12-07T13:00:00+01:00"):
            self.assertEqual(A.hora_utc(f), "2026-12-07T12:00", f)

    def test_lo_que_no_se_mide_no_aparece(self):
        t = A.a_tabla([{**FILA, "prec": None}, {**FILA, "idema": "5511"}], "5516D")
        self.assertEqual(t, {"2026-12-07T12:00": {"ta": -2.3, "vv": 4.0, "vmax": 7.2, "hr": 73.0}})


class Puntos(unittest.TestCase):
    def test_entran_en_la_ingesta_y_no_en_el_archivo_del_pirineo(self):
        objetivo = set(puntos_objetivo())
        self.assertEqual([p.id for p in puntos_aemet()], ["aemet-5511", "aemet-5516D"])
        for p in puntos_aemet():
            self.assertIn((round(p.lat, 5), round(p.lon, 5)), objetivo)
        self.assertFalse({p.id for p in puntos_aemet()} & {p.id for p in puntos_verificacion()})


class Archivo(Base):
    def test_lo_nuevo_corrige_y_lo_que_ya_no_viene_se_conserva(self):
        otra = {**FILA, "fint": "2026-12-07T11:00:00", "ta": -3.0}
        vacio = []
        with tempfile.TemporaryDirectory() as d:
            # Dos actualizaciones: 5511 sin lecturas en las dos.
            self.usa(Servidor(SOBRE, vacio, SOBRE, [otra, FILA], SOBRE, vacio, SOBRE, [{**FILA, "ta": -2.5}]))
            n, fallos = P.archiva_observacion(Path(d))
            self.assertEqual((n, len(fallos)), (2, 1))
            P.archiva_observacion(Path(d))
            lecturas = lee_dia(date(2026, 12, 7), Path(d))["estaciones"]["5516D"]["lecturas"]
        self.assertEqual({h: r["ta"] for h, r in lecturas.items()}, {"11:00": -3.0, "12:00": -2.5})

    def test_una_estacion_caida_no_tumba_a_la_otra(self):
        with tempfile.TemporaryDirectory() as d:
            self.usa(Servidor({"estado": 404, "descripcion": "No hay datos"}, SOBRE, [FILA]))
            n, fallos = P.archiva_observacion(Path(d))
            self.assertEqual(n, 1)
            self.assertIn("5511", fallos[0])
            t = tablas_archivadas(["5511", "5516D"], date(2026, 12, 7), date(2026, 12, 8), Path(d))
        self.assertEqual(t["5511"], {})
        self.assertEqual(t["5516D"]["2026-12-07T12:00"]["ta"], -2.3)

    def test_sin_clave_se_archiva_la_prevision_y_no_se_pide_nada(self):
        s = self.usa(Servidor(), clave=None)
        with mock.patch.object(P, "archiva_prevision", return_value=None) as prevision, \
                mock.patch("builtins.print"):
            P.main()
        prevision.assert_called_once()
        self.assertEqual(s.pedidas, [])


class Acierto(unittest.TestCase):
    AHORA = datetime(2026, 12, 8, tzinfo=timezone.utc)

    def registro(self, modelos):
        horas = ("2026-12-07T12:00:00Z", "2026-12-07T15:00:00Z")
        p = lambda t: {**paso(t, orog=2856.0), "viento_velocidad_10m": 5.0, "viento_racha_10m": 5.2}
        return {"generado_en": "2026-12-07T06:00:00Z", "pasadas": {m: "2026-12-07T00:00:00Z" for m in modelos},
                "puntos": {"5516D": {"altitud_m": 2856.0,
                                     "modelos": {m: {h: p(t) for h in horas} for m, t in modelos.items()}}}}

    def test_sin_icon_se_mide_con_dos_y_con_icon_no_se_cuenta_doble(self):
        tablas = {"5511": {}, "5516D": {"2026-12-07T12:00": {"ta": -2.3, "vv": 4.0, "vmax": 7.2}}}
        dos, tres = {"gfs_0p25": -3.0, "ifs_oper_0p25": -2.0}, {"icon_eu": -2.5}
        for modelos, n in ((dos, 2), ({**dos, **tres}, 3)):
            with self.subTest(n=n):
                cs = casos_medidos([self.registro(modelos)], tablas, self.AHORA)
                self.assertEqual([c["modelos"] for c in cs], [n])
                self.assertEqual(cs[0]["error_viento_kmh"], 3.6)       # 18 − 14,4
                self.assertEqual(cs[0]["error_racha_kmh"], -7.2)       # 18,72 − 25,92
        r = resume(cs)
        self.assertFalse(r["suficiente_para_decidir"])
        self.assertEqual(list(r["por_estacion"]), ["5516D"])

    def test_sin_observacion_no_hay_cifra(self):
        self.assertEqual(casos_medidos([], {}, self.AHORA), [])
        self.assertEqual(resume([])["casos"], 0)


class AnemometroHelado(unittest.TestCase):
    """§5.17: tres horas seguidas sin una racha, a 3.000 m, es hielo."""

    @staticmethod
    def tabla(rachas, desde=0):
        return {f"2026-12-20T{desde + i:02d}:00": {"ta": -8.0, "vv": (r or 0) / 2, **({} if r is None else {"vmax": r})}
                for i, r in enumerate(rachas)}

    def con_viento(self, tabla):
        return [k[11:13] for k, r in sorted(sin_helados(tabla).items()) if "vv" in r or "vmax" in r]

    def test_quita_el_viento_del_tramo_y_deja_la_temperatura(self):
        t = self.tabla([9.0, 0.0, 0.0, 0.0, 7.0])
        self.assertEqual(self.con_viento(t), ["00", "04"])
        self.assertTrue(all(r["ta"] == -8.0 for r in sin_helados(t).values()))
        self.assertIn("vmax", t["2026-12-20T02:00"], "no cambia la tabla que recibe")

    def test_dos_horas_en_calma_se_quedan(self):
        self.assertEqual(len(self.con_viento(self.tabla([5.0, 0.0, 0.0, 5.0]))), 4)

    def test_sin_racha_y_con_viento_cero_tambien_es_hielo(self):
        self.assertEqual(self.con_viento(self.tabla([None, None, None, 6.0])), ["03"])

    def test_un_hueco_de_lecturas_corta_el_tramo(self):
        t = {**self.tabla([0.0, 0.0]), **self.tabla([0.0, 0.0], desde=6)}
        self.assertEqual(len(self.con_viento(t)), 4)

    def test_el_tramo_llega_hasta_la_ultima_lectura(self):
        self.assertEqual(self.con_viento(self.tabla([4.0, 0.0, 0.0, 0.0])), ["00"])


if __name__ == "__main__":
    unittest.main()
