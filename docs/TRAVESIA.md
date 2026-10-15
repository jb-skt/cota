# Travesía · piloto

Página pública (`web/travesia.html`, enlazada desde el menú como «Travesía»;
antes de 2026-10-15 era oculta, con `noindex`). Elige cima y cara; para cada cara, relieve, sol,
tiempo estimado e itinerario de OSM si lo hay.

**COTA no evalúa el riesgo de aludes ni traza rutas.** La página enlaza el
boletín oficial: Centre de Lauegi d'Aran (https://lauegi.report/) e ICGC
(https://bpa.icgc.cat/).

## Cómo se construye

```bash
# relieve ampliado (trozos de 0,04° compartidos con la caché de la estación)
.venv/bin/python -c "from construccion import dem_descarga as d; d.main(42.58, 42.78, 0.82, 1.10, 'mosaico_travesia.npz')"
.venv/bin/python -m construccion.travesia   # → web/datos/travesia.json y tres imágenes
```

- **Cimas** (38): las cinco del principio (`CIMAS_BASE`: Montardo, Tuc de
  Marimanha, Tuc de Bonabé, Pui de la Bonaigua, Pic de Saboredo) más los picos
  de OSM con algún itinerario conocido (OSM o camptocamp) que pasa a menos de
  300 m de la cima. Fuera las agujas y las antecimas (un pico más bajo a menos
  de 600 m de otro elegido). Ver `elige_cimas`.
- **Pueblos** (20 dentro del relieve): OSM `place=town|village|hamlet`, sólo
  para ubicarse, rotulados en 2D y 3D más discretos que las cimas.
- **Montaña** de una cima: el macizo unido a ella a menos de 250 m por debajo,
  más las laderas cuya subida por máxima pendiente (relieve suavizado ~50 m)
  desemboca en él; hasta 800 m bajo la cima y 2,5 km. Donde dos cimas del
  piloto se reparten una ladera, se la queda la más cercana. Probado antes:
  «todo lo que se alcanza bajando» se comía los valles (los repechos de 3 m
  se suman) y «sólo la cuenca de subida» se cortaba en cada piquito de cresta.
- **Caras**: cuatro sectores de 90° por el rumbo desde la cima.
- **Pendientes**: 30–35°, 35–40° y ≥ 40° a ~15 m, con los colores habituales
  de los mapas de aludes (no están en el libro de marca).
- **Sol**: 5 puntos por cara con su horizonte real (72 rumbos, 8 km, como
  `solar.py`); el navegador calcula sol/sombra cada 15 min para el día elegido.
  Cielo despejado: las nubes van en la tabla del tiempo.
- **Tiempo**: ESTIMADO. Columna del punto COTA más cercano llevada a la altitud
  de la cima y de la base con el gradiente de sus tres cotas (acotado a
  ±1,2 °C/100 m). No es una previsión hecha para esa cima; para eso habría que
  añadir puntos al motor.
- **Indicio de placas**: nieve con viento ≥ 30 km/h antes del día elegido y la
  cara a sotavento (±67°). Rotulado como indicio, nunca como evaluación.
- **Itinerarios**: sólo los de OpenStreetMap (hoy, Montardo y Tuc de Closos),
  rotulados «OSM, sin revisar por COTA».

## Itinerarios y boletín (2.ª vuelta, 2026-10-15)

- **camptocamp.org** (`construccion/travesia_c2c.py` → `datos_internos/travesia_c2c.json`):
  229 itinerarios de esquí de travesía en la caja 42,55–42,85 N / 0,78–1,15 E,
  96 con trazado GPS; 60 caen dentro del relieve del piloto. Licencia CC BY-SA
  (contenido colaborativo): cada uno con enlace a su reseña; lo derivado, con
  la misma licencia. Las SALIDAS personales no se usan.
- **OpenStreetMap**: 2 trazados (Montardo y Tuc de Closos).
- Otras fuentes miradas y descartadas: Wikiloc (sus condiciones no permiten
  extraer datos), guías comerciales (con derechos).
- Para cada trazado: perfil sobre el MDT05 cada ~60 m con la pendiente del
  terreno, y 8 puntos de sol con su horizonte real.
- **Boletín de peligro de aludes**: la API pública del ICGC
  (`bpa.icgc.cat/api/apiext/butlletiglobal`, con CORS) se consulta en directo
  desde el navegador. La zona de cada cima y ruta sale de los polígonos
  `zonesnivoclima` del WFS del ICGC (caché en `cache/icgc/`). Fuera de
  temporada no hay grado, y la página lo dice: «sin boletín no es peligro bajo».
  Lauegi (servicio oficial de Arán) no expone datos legibles que se hayan
  encontrado: sólo el enlace.
- **Zonas de aludes cartografiadas (ICGC)**: capa `zonesallaus_color` del WMS
  del ICGC, pedida en directo al encenderla. Licencia de la capa por confirmar
  (la del ICGC suele ser CC BY 4.0).

## Vista 3D (prototipo, 2026-10-15)

`web/mundo/travesia3d.js`, con MapLibre GL 4.7.1 (cdnjs, sin clave). Es la
vista por defecto si el navegador tiene WebGL; si no, queda el mapa 2D.

- **Relieve propio**: `construccion/travesia_teselas.py` convierte el MDT05 en
  teselas Terrarium (zooms 8–13, ~14 m/píxel en el 13; 90 teselas, 7 MB en
  `web/datos/terreno/`). Ningún servicio de terceros para el terreno.
- **Encima**: el mismo sombreado (paleta del libro) y pendientes que el 2D;
  caras como polígonos (contornos de la máscara, `contourpy`) e itinerarios,
  apoyados sobre el terreno. Opcionales y en directo: ortofoto PNOA (IGN,
  CC BY 4.0) y zonas de aludes cartografiadas (ICGC).
- **Cámara**: al elegir una cara se coloca delante de ella mirándola de
  frente (rumbo = orientación de la cara + 180°, inclinación 64°), centrada en
  el centro de la cara. Con una ruta, encuadra el trazado mirando la ladera
  por la que sube (orientación media de sus puntos de sol + 180°).
- Sin exageración vertical (1×): las pendientes se ven como son.
- Pendiente de prototipo: sombras proyectadas dibujadas (el sol se calcula,
  pero no se pinta sobre el 3D), rótulos de cimas que no sean del piloto.

Rehacer: `python -m construccion.travesia_teselas` y `python -m construccion.travesia`.
