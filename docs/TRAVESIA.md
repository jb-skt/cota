# Travesía · piloto

Página oculta (`web/travesia.html`, `noindex`, sin enlace en el menú): no es
para el público general. Elige cima y cara; para cada cara, relieve, sol,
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

- **Cimas**: Montardo, Tuc de Marimanha, Tuc de Bonabé, Pui de la Bonaigua y
  Pic de Saboredo, elegidas por COTA entre las de OSM (> 2.600 m, a menos de
  ~11 km). Pendientes de validar por Javier. Lista en `CIMAS`.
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
