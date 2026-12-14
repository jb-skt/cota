"""Las cotas que enseña la pantalla de elección (web/mundo/datos.js →
ESTACIONES[…].cotas) son las del motor: la estación de remonte más baja y la
más alta de cada estación en cota/estaciones.py, sólo de los sectores que
salen en la web (Formigal sin Panticosa). Si el motor cambia una cota, esta
prueba lo dice."""
import re
import unittest
from pathlib import Path

from cota import estaciones

DATOS_JS = Path(__file__).resolve().parent.parent / "web" / "mundo" / "datos.js"


def cotas_web():
    """{estación: ((base, alta), sectores)} leídos de datos.js."""
    texto = DATOS_JS.read_text(encoding="utf-8")
    bloque = texto[texto.index("export const ESTACIONES"):texto.index("export const PILOTO")]
    res = {}
    # Cada estación empieza en una clave de primer nivel («  'id': {» o «  id: {»).
    trozos = re.split(r"\n  '?([a-z-]+)'?: \{\n", bloque)
    for i in range(1, len(trozos), 2):
        id_, cuerpo = trozos[i], trozos[i + 1]
        c = re.search(r"cotas: \[(\d+), (\d+)\]", cuerpo)
        sectores = re.findall(r"sectores: \{([^}]*)\}", cuerpo)
        claves = set()
        for s in sectores:
            claves |= set(re.findall(r"'?([a-z-]+)'?:", s))
        res[id_] = ((int(c[1]), int(c[2])) if c else None, claves)
    return res


class CotasDeLaWeb(unittest.TestCase):
    def test_todas_las_estaciones_tienen_sus_cotas(self):
        web = cotas_web()
        catalogo = estaciones.catalogo()
        self.assertTrue(web)
        for id_, (cotas, sectores) in web.items():
            with self.subTest(estacion=id_):
                self.assertIsNotNone(cotas, f"{id_}: falta `cotas` en datos.js")
                puntos = [p for p in catalogo[id_].puntos
                          if p.altitud_m is not None
                          and any(p.id.endswith((f"-{s}-alta", f"-{s}-media", f"-{s}-baja")) for s in sectores)]
                self.assertTrue(puntos, f"{id_}: ningún punto del motor en sus sectores")
                alts = [p.altitud_m for p in puntos]
                self.assertEqual(cotas, (round(min(alts)), round(max(alts))))


if __name__ == "__main__":
    unittest.main()
