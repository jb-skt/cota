"""Pruebas de la posición del sol y la radiación (construccion/solar.py).

Lo que fijan, con su porqué:
- el azimut va de 0 = N a 90 = E: hasta el 2026-11-14 salía reflejado de
  norte a sur (a mediodía, 355° en vez de 185°) y las laderas sur quedaban en
  sombra. Se contrasta con la implementación del navegador
  (web/mundo/meteo.js), que estaba bien, y con la del relieve;
- que en invierno una ladera sur reciba más sol que una norte;
- la transmitancia de nubes medida (§5.10): 1 sin nubes, la nube baja resta
  más que la alta, nunca fuera de 0–1.
"""
from __future__ import annotations

import unittest
from datetime import datetime, timezone

from construccion import solar as S
from construccion import relieve_render as R

LAT, LON = 42.69, 0.98


class PosicionSolar(unittest.TestCase):
    def test_mediodia_al_sur_manana_al_este_tarde_al_oeste(self):
        manana = S.posicion_solar(datetime(2026, 11, 14, 8, tzinfo=timezone.utc), LAT, LON)[1]
        mediodia = S.posicion_solar(datetime(2026, 11, 14, 11, 40, tzinfo=timezone.utc), LAT, LON)[1]
        tarde = S.posicion_solar(datetime(2026, 11, 14, 15, tzinfo=timezone.utc), LAT, LON)[1]
        self.assertTrue(100 < manana < 150, manana)
        self.assertAlmostEqual(mediodia, 180, delta=3)
        self.assertTrue(210 < tarde < 250, tarde)

    def test_coincide_con_la_del_relieve(self):
        """Dos implementaciones independientes: no pueden decir cosas distintas."""
        for mes, hora in ((1, 9), (2, 12), (3, 15), (12, 10), (11, 13)):
            t = datetime(2026, mes, 15, hora, tzinfo=timezone.utc)
            a1, z1 = S.posicion_solar(t, LAT, LON)
            a2, z2 = R.posicion_solar(t.replace(tzinfo=None), LAT, LON)
            self.assertAlmostEqual(a1, a2, delta=0.5)
            self.assertAlmostEqual(((z1 - z2 + 180) % 360) - 180, 0, delta=0.5)

    def test_en_invierno_la_ladera_sur_recibe_mas_sol_que_la_norte(self):
        t = datetime(2026, 1, 15, 11, 40, tzinfo=timezone.utc)
        alt, az = S.posicion_solar(t, LAT, LON)
        sur = S.coseno_incidencia(alt, az, 25, 180)
        norte = S.coseno_incidencia(alt, az, 25, 0)
        plano = S.coseno_incidencia(alt, az, 0, 0)
        self.assertGreater(sur, plano)
        self.assertGreater(plano, norte)


class Nubes(unittest.TestCase):
    def test_sin_nubes_llega_todo(self):
        self.assertEqual(S.transmitancia_nubes(0, 0, 0, 0), 1.0)
        self.assertEqual(S.transmitancia_nubes(None), 1.0)

    def test_la_nube_baja_resta_mas_que_la_alta(self):
        self.assertLess(S.transmitancia_nubes(100, 100, 0, 0), S.transmitancia_nubes(100, 0, 0, 100))

    def test_siempre_entre_cero_y_uno(self):
        for n in (0, 30, 60, 100, 150):
            for k in (S.transmitancia_nubes(n), S.transmitancia_nubes(n, n, n, n)):
                self.assertGreaterEqual(k, 0.0)
                self.assertLessEqual(k, 1.0)

    def test_cubierto_de_nube_baja_deja_pasar_lo_medido(self):
        """Medido: con 90–100 % de nubosidad prevista llega un 36 % (mediana)."""
        self.assertAlmostEqual(S.transmitancia_nubes(100, 100, 0, 0), 0.38, delta=0.05)


if __name__ == "__main__":
    unittest.main()
