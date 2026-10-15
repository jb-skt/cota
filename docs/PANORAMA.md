# Panorama · por qué se ve así

### Proyección oblicua paralela

No es una vista de satélite, ni una cámara en perspectiva. Es una **proyección
oblicua paralela** sobre el MDT05 del IGN, con ocultación de líneas: lo que
queda detrás de una cresta no se dibuja.

La alternativa —una cámara real al sur, a 10 km— deja los picos de 2.500 m a
0,6° de elevación: la estación sale aplastada y hay que exagerar igual, con el
añadido de la distorsión angular. La paralela da el mismo efecto de "estar
enfrente", y hace trivial la ocultación.

| Parámetro | Valor | Qué significa |
|---|---|---|
| Eje horizontal | azimut 170° | Casi el sur. Observador al oeste mirando al este |
| Acortamiento en profundidad | 0,32 | Cuánto se comprime el eje que se aleja (más alto = más cenital) |
| Exageración vertical | 1,60× | Respecto a la escala horizontal |
| Imagen | 1760 × 910 px | 1,93:1 |

**El eje horizontal no es la longitud.** Es una dirección de brújula. Es la
única forma de que Beret quede a la izquierda y Bonaigua a la derecha con
geometría real: en longitud pura el orden sería Baqueira, Beret, Bonaigua,
Baciver. La rotación está documentada y verificada por una prueba automática
(`ver_mundo.js`, apartado 1), no ajustada a ojo.

Orden resultante en pantalla, que coincide con el del plano oficial:

```
Beret · Baciver · Baqueira · Bonaigua
```

### Una montaña, muchos estados de luz

El relieve **no se pinta en el navegador**. `construccion/relieve_render.py` lo cuece una
vez por cada posición del sol —31 láminas, una cada 20 minutos de luz más una
nocturna— y el frontend elige la que toca y funde de una a otra en 700 ms.

Es el principio de los fondos dinámicos de macOS, y conviene decir qué **no**
es: no son treinta imágenes distintas de treinta condiciones meteorológicas.
Es **la misma montaña**, con la misma silueta y los mismos remontes, bajo
treinta luces. Una prueba automática lo comprueba: a lo largo de nueve horas
del día la silueta no cambia ni un punto.

Todo el tiempo —nubes, niebla, precipitación, sombra de nube, sol y luna— son
capas compuestas encima, y se combinan libremente sobre cualquier lámina.

La lámina se elige por **azimut solar**, que es lo que decide qué ladera queda
en sombra. La fecha de referencia es de mitad de temporada, así que fuera de
enero-febrero la altura del sol puede diferir unos grados. Está escrito en
`laminas.json` y documentado aquí: es una aproximación, no una coincidencia
exacta.

Cada lámina pesa entre 75 y 120 KB y el navegador carga una.

### Las tres luces

El relieve se pinta con tres términos distintos, y conviene no confundirlos:

1. **Sombreado cartográfico** — luz de convención desde el 325° a 28° de
   altura, fija. *No es luz real.* Es lo que hace legible la forma del terreno
   a cualquier hora. Se eligió baja y casi perpendicular a la mirada porque en
   una vista oblicua sólo se ven las laderas que miran al observador: con la
   luz cenital clásica de 45° todas quedaban iluminadas por igual y el relieve
   salía plano (medido: el 50 % de los píxeles caía en 24 niveles de gris).
   El resultado se estira entre sus percentiles 2 y 98.
2. **Sol real** — posición calculada para 42,70° N 0,96° E según fecha y hora.
   Añade el claroscuro del momento y un tinte cálido donde pega.
3. **Perspectiva aérea** — lo lejano se funde con el color de la bruma. La
   profundidad de cada píxel no se exporta: se despeja de la propia ecuación
   de la proyección, porque del ráster ya se conoce la altitud.

A eso se suman la **oclusión de valle** (lo hundido respecto a su entorno se
oscurece, que es lo que da cuerpo a los circos), el **bosque** sembrado sobre
los polígonos de OpenStreetMap y los **edificios**, también de OSM, situados a
la altitud real del terreno en su punto.

### El ráster de superficie

`web/datos/panorama_superficie.png` (1040 × 490) guarda, por píxel del dibujo:

| Canal | Contenido |
|---|---|
| R | altitud del terreno visible (1180 m + 7 m por nivel; 0 = cielo) |
| G | azimut de máxima pendiente **ascendente** |
| B | pendiente en grados |

Ojo con G: la orientación de la ladera (lo que mira) es ese azimut **más
180°**. Usar uno por otro invierte luces y sombras; pasó.

Con ese ráster el navegador responde a lo que necesita el motor meteorológico:
a qué altura del dibujo cae una cota, qué altitud hay en cada píxel y cuánta
luz recibe cada ladera. Por eso la niebla se dibuja a su altura real y puede
dejar las cumbres fuera.

---

### La vida de la estación (`web/mundo/vida.js`)

Encima del relieve, en un SVG propio (`#muVida`) para que el del relieve no se
vuelva a rasterizar en cada fotograma, y por debajo de la atmósfera: el tiempo
manda y la infraestructura no compite con él.

- **Remontes**: una recta de estación a estación (antes seguían el terreno nodo
  a nodo y el cable se hundía en las vaguadas). De 2 a 5 vehículos por remonte
  según su longitud, con el pictograma del libro (§05: silla, cabina, percha),
  repartidos de forma irregular con semilla por nombre. Libro §15: sólo se
  animan con parte «abierto» confirmado; hoy no hay parte, así que están quietos
  y la nota de la escena lo dice.
- **Esquiadores = afluencia ESTIMADA**: salen de la misma estimación de colas
  del plan del día (`afluencia.js`), para la hora del «Momento». Carga del
  sector = media de minutos de cola / 6 (entre 0,15 y 1); esquiadores =
  carga × pistas del sector / 5. Sólo en la temporada supuesta (1 dic – 12 abr,
  convención en `afluencia.js → TEMPORADA`) y en el horario supuesto
  (9:00–17:00, el de `ruta.js`). Siempre bajan: la línea de la pista se filtra
  para que la y del dibujo sólo crezca y se suaviza con Chaikin; los virajes
  son un vaivén horizontal. No indican pistas abiertas, y la nota lo dice.
- **La infraestructura cede al tiempo**: en un sector con precipitación,
  niebla, nube baja o alguna cota dentro de la nube, sus pistas, remontes,
  rótulos y vehículos bajan al 35 %.
- Con `prefers-reduced-motion` nada se mueve; fuera de pantalla no se anima.
