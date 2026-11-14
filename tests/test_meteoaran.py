"""MeteoAran (D-24): enlazada y sin conectar hasta que la autoricen.

La web reserva todos los derechos y no tiene licencia ni API pública. Estas
pruebas impiden que alguien empiece a leerla sin autorización: mientras esté
PENDIENTE, ningún código del pipeline ni de la web le pide datos.
"""
from __future__ import annotations

import unittest
from pathlib import Path

from cota.registro import FUENTES, PENDIENTE

RAIZ = Path(__file__).resolve().parent.parent


class MeteoAran(unittest.TestCase):
    def test_esta_registrada_como_pendiente(self):
        f = FUENTES["meteoaran"]
        self.assertEqual(f.estado, PENDIENTE)
        self.assertIn("derechos reservados", f.licencia)

    def test_nadie_le_pide_datos_mientras_este_pendiente(self):
        """Sólo pueden nombrarla el registro y el enlace de Modelos."""
        permitidos = {RAIZ / "cota" / "registro.py", RAIZ / "web" / "modelos.js"}
        codigo = [p for d in ("cota", "pipeline", "medicion", "construccion", "web")
                  for p in (RAIZ / d).rglob("*") if p.suffix in (".py", ".js", ".html")]
        culpables = [str(p.relative_to(RAIZ)) for p in codigo
                     if p not in permitidos and "meteoaran" in p.read_text(errors="ignore").lower()]
        self.assertEqual(culpables, [])
        js = (RAIZ / "web" / "modelos.js").read_text()
        trozo = js[js.index("function meteoaran()"):js.index("const VIENTO_CAT")]
        self.assertNotIn("fetch(", trozo)


if __name__ == "__main__":
    unittest.main()
