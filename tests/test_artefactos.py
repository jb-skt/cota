"""Pruebas de los artefactos publicados y de cómo se escriben.

Fijan tres criterios de aceptación de la Fase 1 del roadmap:

  1.4 · todo lo que hay en `web/datos/` dice cuándo se generó, en UTC.
  1.5 · ningún script escribe un artefacto sin hacerlo de forma atómica.
  1.9 · en `web/datos/` sólo está lo que el navegador carga.

No son pruebas de un día: son las que impiden que esto se deshaga cuando
alguien añada un script nuevo y escriba con `write_text` como siempre.
"""
from __future__ import annotations

import ast
import json
import os
import tempfile
import unittest
from pathlib import Path

from cota import escritura

RAIZ = Path(__file__).resolve().parent.parent
DATOS = RAIZ / "web" / "datos"


def _artefactos_json():
    return sorted(list(DATOS.glob("**/*.json")) + list(DATOS.glob("*.geojson")))


class GeneradoEn(unittest.TestCase):
    """Tarea 1.4."""

    def test_todos_los_artefactos_dicen_cuando_se_generaron_en_utc(self):
        sin = []
        for f in _artefactos_json():
            d = json.loads(f.read_text())
            g = d.get("generado_en") if isinstance(d, dict) else None
            if not (isinstance(g, str) and g.endswith("Z")):
                sin.append(f"{f.relative_to(DATOS)}: {g!r}")
        self.assertEqual(sin, [], "artefactos sin generado_en en UTC")

    def test_ningun_artefacto_esta_truncado(self):
        """Un JSON a medias no falla al escribirse: falla al leerse, en el
        navegador, horas después. Aquí se lee cada uno."""
        for f in _artefactos_json():
            with self.subTest(f=f.name):
                json.loads(f.read_text())

    def test_no_queda_ningun_temporal_a_medias(self):
        restos = [str(p.relative_to(RAIZ)) for p in (RAIZ / "web").rglob("*.parcial")]
        self.assertEqual(restos, [])


class LaminasSinRayas(unittest.TestCase):
    """Las rayas verticales del primer plano.

    panorama.py arrancaba el horizonte de cada columna en el borde inferior de
    la imagen, así que la primera fila de terreno se estiraba hasta abajo con
    su propia orientación: cada columna, un tono. Estaba horneado en las
    láminas y se veía en la portada. Medido: en 1.040 a 1.219 de 1.760
    columnas había un tramo vertical de color constante de más de 60 px;
    tras el arreglo, entre 7 y 39 en las láminas de día. La de noche se deja
    fuera: en sombra el color es plano de verdad.
    """

    def _estiradas(self, ruta: Path, largo: int = 60, tol: float = 1.0) -> float:
        import numpy as np
        from PIL import Image
        a = np.asarray(Image.open(ruta).convert("RGBA")).astype(float)
        gris, op = a[..., :3].mean(axis=2), a[..., 3] > 200
        quieto = (np.abs(np.diff(gris, axis=0)) <= tol) & op[1:] & op[:-1]
        malas = 0
        for x in range(quieto.shape[1]):
            run = mx = 0
            for v in quieto[:, x]:
                run = run + 1 if v else 0
                mx = max(mx, run)
            malas += mx > largo
        return malas / quieto.shape[1]

    def test_ninguna_lamina_de_dia_tiene_columnas_estiradas(self):
        laminas = json.loads((DATOS / "relieve" / "laminas.json").read_text())["laminas"]
        de_dia = [l["fichero"] for l in laminas if not l["noche"]]
        for f in (de_dia[0], de_dia[len(de_dia) // 2], de_dia[-1]):
            with self.subTest(lamina=f):
                self.assertLess(self._estiradas(DATOS / "relieve" / f), 0.05)


class SoloLoQueCargaElNavegador(unittest.TestCase):
    """Tarea 1.9. `web/datos/` se publica entero en producción, así que lo que
    hay ahí es lo que cualquiera puede descargar."""

    # Lo que el navegador NO carga y aun así se publica, con su motivo. Añadir
    # algo aquí debe ser una decisión, no un descuido.
    PUBLICO_SIN_LECTOR: dict[str, str] = {
        "formigal-panticosa/prevision.json": (
            "Segunda estación, fase 1 (docs/ROADMAP.md, paso 7): la previsión "
            "se genera y se publica antes de tener página, para medir su coste y "
            "comprobarla en producción. La leerá la web de Formigal en la fase 2."),
    }

    def test_las_entradas_de_construccion_no_se_publican(self):
        for nombre in ("bosque.json", "edificios.json", "pesos_modelos.json",
                       "solar_zonas.json", "geometria.json", "pistas.geojson",
                       "remontes.geojson", "lugares.geojson"):
            with self.subTest(nombre=nombre):
                self.assertFalse((DATOS / nombre).exists(),
                                 f"{nombre} es entrada de construcción y se está publicando")
                self.assertTrue((RAIZ / "datos_internos" / nombre).exists(),
                                f"{nombre} ha desaparecido de datos_internos/")

    def test_cada_json_publicado_lo_pide_alguien(self):
        fuentes = "\n".join(
            p.read_text(errors="replace")
            for p in list((RAIZ / "web").glob("*.js")) + list((RAIZ / "web").glob("*.html"))
            + list((RAIZ / "web" / "mundo").glob("*.js")))
        huerfanos = []
        for f in DATOS.glob("**/*.json"):
            relativo = f.relative_to(DATOS).as_posix()
            if relativo in self.PUBLICO_SIN_LECTOR:
                continue
            # En una subcarpeta se busca la ruta entera: `prevision.json` de
            # otra estación no lo pide quien pide el de Baqueira.
            if (relativo if "/" in relativo else f.name) not in fuentes:
                huerfanos.append(relativo)
        for f in DATOS.glob("*.geojson"):
            if f.name not in fuentes:
                huerfanos.append(f.name)
        self.assertEqual(huerfanos, [],
                         "se publican ficheros que ningún código del navegador pide")


class EscrituraAtomica(unittest.TestCase):
    """Tarea 1.5."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_un_fallo_A_MITAD_conserva_el_fichero_anterior(self):
        """La prueba que importa: escribir parte del contenido y reventar.
        Con `write_text` directo quedaría un fichero truncado."""
        destino = self.dir / "a.json"
        escritura.escribe_json(destino, {"v": "viejo"})

        def escribe_y_revienta(tmp: Path):
            tmp.write_text('{"v": "nue')          # a medias
            raise OSError("disco lleno")

        with self.assertRaises(OSError):
            escritura._atomica(destino, escribe_y_revienta)
        self.assertEqual(json.loads(destino.read_text())["v"], "viejo")
        self.assertEqual([p.name for p in self.dir.iterdir() if p.name.startswith(".")],
                         [], "quedó un temporal a medias")

    def test_el_temporal_va_en_el_mismo_directorio(self):
        """`os.replace` sólo es atómico dentro de un mismo sistema de
        ficheros. Un temporal en /tmp podría no serlo."""
        vistos = []

        def mira(tmp: Path):
            vistos.append(tmp.parent)
            tmp.write_text("x")

        escritura._atomica(self.dir / "b.txt", mira)
        self.assertEqual(vistos, [self.dir])

    def test_marca_en_utc_y_conserva_el_instante(self):
        f = escritura.escribe_json(self.dir / "c.json",
                                   {"generado_en": "2026-10-13T01:05:36+02:00"})
        self.assertEqual(json.loads(f.read_text())["generado_en"],
                         "2026-10-12T23:05:36Z")

    def test_una_marca_sin_zona_no_se_adivina(self):
        with self.assertRaises(ValueError):
            escritura.escribe_json(self.dir / "d.json",
                                   {"generado_en": "2026-10-13T01:05:36"})

    def test_las_caches_no_se_marcan(self):
        """Una caché debe contener lo que devolvió la fuente, sin añadidos."""
        f = escritura.escribe_json(self.dir / "e.json", {"x": 1}, marca=False)
        self.assertNotIn("generado_en", json.loads(f.read_text()))

    def test_las_imagenes_salen_en_el_formato_pedido(self):
        """El temporal acaba en `.parcial`: si PIL dedujera el formato por la
        extensión, fallaría o escribiría otro."""
        from PIL import Image
        img = Image.new("RGB", (4, 4), (10, 20, 30))
        for formato, ext, firma in (("PNG", "png", b"\x89PNG"),
                                    ("WEBP", "webp", b"RIFF"),
                                    ("JPEG", "jpg", b"\xff\xd8")):
            with self.subTest(formato=formato):
                f = escritura.guarda_imagen(img, self.dir / f"i.{ext}", formato)
                self.assertTrue(f.read_bytes().startswith(firma))


class NadieEscribeDirecto(unittest.TestCase):
    """La regresión más probable: un script nuevo que escribe con
    `write_text` como siempre. Se revisa el código, no el resultado."""

    # Escrituras que NO pasan por `escritura.py`, con su motivo. Son todas
    # temporales del propio sistema o el propio módulo de escritura.
    PERMITIDAS = {
        "cota/escritura.py": "es el módulo de escritura atómica",
        "cota/http.py": "ya escribe en temporal y hace os.replace",
        "cota/conectores/noaa_gfs.py": "temporal para eccodes, se borra al salir",
        "cota/conectores/ecmwf_ifs.py": "temporal para eccodes, se borra al salir",
        "cota/conectores/dwd_icon_eu.py": "temporal para eccodes, se borra al salir",
    }

    def _escrituras(self, ruta: Path):
        arbol = ast.parse(ruta.read_text())
        for nodo in ast.walk(arbol):
            if not isinstance(nodo, ast.Call):
                continue
            f = nodo.func
            nombre = f.attr if isinstance(f, ast.Attribute) else getattr(f, "id", "")
            if nombre in ("write_text", "write_bytes"):
                yield nodo.lineno, nombre
            elif nombre == "save" and isinstance(f, ast.Attribute):
                yield nodo.lineno, "save"
            elif nombre in ("open", "fdopen") and len(nodo.args) >= 2 and \
                    isinstance(nodo.args[1], ast.Constant) and "w" in str(nodo.args[1].value):
                yield nodo.lineno, "open(w)"

    def test_el_detector_de_verdad_detecta(self):
        """Una prueba que nunca falla no prueba nada. Se le enseñan las cinco
        formas de escribir que tiene que cazar."""
        muestra = (
            "from pathlib import Path\n"
            "Path('a').write_text('x')\n"
            "Path('b').write_bytes(b'x')\n"
            "img.save('c.png')\n"
            "open('d', 'w')\n"
            "open('e', 'wb')\n"
            "open('f')\n"                     # lectura: NO debe saltar
            "escribe_json('g', {})\n")        # la buena: NO debe saltar
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "muestra.py"
            f.write_text(muestra)
            vistas = [como for _, como in self._escrituras(f)]
        self.assertEqual(vistas, ["write_text", "write_bytes", "save",
                                  "open(w)", "open(w)"])

    def test_ningun_script_escribe_sin_pasar_por_escritura(self):
        culpables = []
        carpetas = ("cota", "pipeline", "construccion", "medicion")
        for p in sorted(f for c in carpetas for f in (RAIZ / c).rglob("*.py")):
            rel = str(p.relative_to(RAIZ))
            if rel in self.PERMITIDAS:
                continue
            for linea, como in self._escrituras(p):
                culpables.append(f"{rel}:{linea} {como}")
        self.assertEqual(culpables, [],
                         "escritura directa: usa escritura.escribe_json / "
                         "escribe_texto / escribe_bytes / guarda_imagen")


if __name__ == "__main__":
    unittest.main(verbosity=2)


class PistasConSol(unittest.TestCase):
    """rutas_sol.py: la base de la ruta del día."""

    def test_cada_pista_tiene_ladera_horizonte_y_sector(self):
        import json
        doc = json.loads((DATOS / "pistas_sol.json").read_text())
        sectores = {"beret", "baciver", "baqueira", "bonaigua"}
        self.assertGreater(len(doc["pistas"]), 50)
        for p in doc["pistas"]:
            with self.subTest(pista=p["nombre"]):
                self.assertIn(p["sector"], sectores)
                self.assertGreater(p["z_alta"], p["z_baja"])
                self.assertTrue(0 <= p["orientacion"] < 360)
                self.assertEqual(len(p["muestras"]), 3)
                for m in p["muestras"]:
                    self.assertEqual(len(m["hz"]), doc["n_azimutes"])
                self.assertTrue(p["tramos"], "sin tramos: no entra en el grafo de la ruta")

    def test_el_grafo_conecta_casi_toda_la_estacion(self):
        """Desde Baqueira 1500 se tiene que poder llegar, subiendo y bajando, a
        la gran mayoría de los remontes. Si un cambio de umbrales o de OSM lo
        rompe, la ruta del día dejaría de poder cambiar de sector."""
        import json
        from collections import deque
        doc = json.loads((DATOS / "pistas_sol.json").read_text())
        T = {t["id"]: t for t in doc["tramos"]}
        sale = {}
        for t in doc["tramos"]:
            for r in t["sale"]:
                sale.setdefault(r, []).append(t["id"])
        def bases(r):
            vis, fuera, q = set(), set(), deque(sale.get(r, []))
            while q:
                t = q.popleft()
                if t in vis:
                    continue
                vis.add(t)
                fuera |= set(T[t]["llega"])
                q.extend(T[t]["sigue"])
            return fuera
        r0 = next(r["id"] for r in doc["remontes"] if r["nombre"] == "TC Baqueira I")
        vis, q = {r0}, deque([r0])
        while q:
            for x in bases(q.popleft()):
                if x not in vis:
                    vis.add(x); q.append(x)
        self.assertGreaterEqual(len(vis), 30, f"sólo {len(vis)} remontes alcanzables")
