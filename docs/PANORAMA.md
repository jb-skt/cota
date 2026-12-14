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

### Formigal-Panticosa: dos panoramas

Segunda estación (2026-10-28). Formigal y Panticosa son **dos panoramas**,
uno por dominio (lo decidió Javier): entre ellos hay ~7 km de valle sin pistas
y uno solo dejaba Panticosa diminuta y el centro vacío. La previsión es una,
con los cinco valles. Cada panorama es un escenario de
`construccion/escenario.py` (`COTA_ESCENARIO=formigal|panticosa`); sin
variable, Baqueira con sus valores de siempre (comprobado: mismo
`panorama.json` salvo la fecha, y PNG y láminas idénticos byte a byte).

La cámara se eligió como la de Baqueira: midiendo (`--medir`) en 24 ángulos
cuánto tapa el relieve a remontes y pistas (`registros/encuadres.log`).

| | Formigal | Panticosa |
|---|---|---|
| Eje horizontal (`angulo`) | 120° | 150° |
| Observador | al ENE (lado de Sallent), mirando al OSO | al NNE (el pueblo), mirando al SSO |
| Remontes / pistas ocultos | 4,7 % / 6,8 % | 1,0 % / 2,4 % |
| Imagen | 1760 × 1160 (1,52:1) | 1760 × 1147 (1,53:1) |
| Orden en pantalla | Sextas · Izas-Sarrios · Anayet · Portalet | Panticosa |

En Baqueira, con su cámara, quedan ocultos el 8,4 % y el 16,3 %. Panticosa
tiene sólo 1,6 km de cara a la cámara y salía más alta que ancha (0,94:1)
con el relieve exagerado por la escala: lleva un **ancho mínimo de 8 km**
(`ancho_min_m`), relleno con el terreno real de los lados. El MDT05 llega a
42,64° N para tener entera la cresta de Peña Roya detrás.

Diferencias con Baqueira, todas en las entradas, no en el método:
- Las cotas de cada sector son las del catálogo del motor
  (`cota/estaciones.py`), las mismas que la previsión, y no las que
  recalcularía el panorama sobre los remontes que se ven.
- Pistas: sólo `downhill`, `connection`, `snow_park` y `playground`. OSM
  tiene en Formigal 195 vías de esquí de travesía, que no son pistas.
- Cimas rotuladas: las de OSM dentro de la caja de pistas y remontes (+400 m).
  Con todo el ámbito el panorama de Formigal se alargaba hasta 1,19:1.
- Ráster de altitud desde 1.080 m en Panticosa (su telecabina sale a 1.146 m;
  Baqueira y Formigal, desde 1.180 m). La web lo lee de `raster.base_m`.
- Al norte de la frontera el MDT05 vale 0: el panorama de Formigal no llega
  a verlo (la cámara mira al OSO), pero el RGE ALTI francés haría falta para
  dibujar el Portalet desde el norte.

### Sierra Nevada

Tercera estación (2026-12-08), un solo panorama (`COTA_ESCENARIO=sierra-nevada`).
La cámara se eligió midiendo, como las otras.

| | Sierra Nevada |
|---|---|
| Eje horizontal (`angulo`) | 234° |
| Observador | al NO (lado de Granada), mirando al SE, al Veleta |
| Remontes / pistas ocultos | 1,4 % / 1,3 % |
| Profundidad / exageración | 0,22 / 1,40 (Baqueira: 0,32 / 1,60) |
| Ancho mínimo | 8.400 m |
| Imagen | 1760 × 1077 (1,63:1) |
| Orden de las tarjetas | Parador y Río, Veleta, Borreguiles, Loma Dílar, Laguna |

- `margen_cielo` 310 px (232 en las demás): con cinco tarjetas, el Veleta
  quedaba tapado.
- Ráster de altitud desde 1.700 m y nieve dibujada desde 2.000 m
  (`cota_nieve_m`): la estación empieza a 2.100 m.
- Sectores por la zona oficial de cada pista (`ZONA_DE_PISTA`) y por remonte
  (`SECTOR_DE`), en `construccion/estacion_sierra_nevada.py`.

### Grandvalira, Cerler y Astún-Candanchú

Las tres del 2026-12-14, un panorama cada una (`COTA_ESCENARIO=grandvalira`,
`cerler`, `astun-candanchu`; `construccion/escenario.py → _nueva`). La
cámara se eligió barriendo ángulo, profundidad y exageración con
`panorama --medir` y quedándose con la que menos remontes y pistas tapa sin
que la imagen salga demasiado alargada.

| | Grandvalira | Cerler | Astún-Candanchú |
|---|---|---|---|
| Eje horizontal (`angulo`) | 190° | 170° | 225° |
| Observador | al norte, mirando al sur | al norte, mirando al sur | al NE, mirando al SO |
| Remontes / pistas ocultos | 11,4 % / 1,0 % | 8,0 % / 3,5 % | 6,5 % / 10,6 % |
| Profundidad / exageración | 0,40 / 1,40 | 0,40 / 1,40 | 0,48 / 1,40 |
| Ancho mínimo | por defecto | 10.000 m | 7.000 m |
| Imagen | 1760 × 866 | 1760 × 1204 | 1760 × 958 |
| Orden de las tarjetas | Pas de la Casa, Grau Roig, Soldeu y Peretol, Encamp, El Tarter, Canillo | Ampriu y Castanesa, Cogulla y Gallinero, Cerler | Sarrios y Truchas, La Raca, El Tobazo, La Tuca |

- Cerler se abrió primero con 7.000 m de ancho: salía de 1760 × 1391 y
  cada lámina de relieve pesaba 330 KB (las de Baqueira, unos 100). Con
  10.000 m la imagen es más baja, tapa lo mismo (8,0 % frente a 8,3 %) y
  pesa un 15 % menos.
- Grandvalira es larga (de Encamp a Pas de la Casa hay 14 km): con 74
  remontes, el 11 % queda tapado por alguna loma; tres lo están más de un
  25 %. Los remontes de menos de 18 px no se dibujan (48 de 74 sí).
- Francia no tiene relieve en el MDT05 (al norte de Pas de la Casa y, en
  Astún-Candanchú, el Somport): se ve como un hueco al fondo, no como un
  valle.
- Sectores: los oficiales de cada estación, remonte a remonte, en
  `construccion/estacion_nueva.py → ESTACIONES[…]["sector_de"]`.

### La flecha del norte

El norte del dibujo es (cos d, k·sen d), con `d = azimut_pantalla_derecha` y
`k = acortamiento_profundidad`. Comprobado contra las coordenadas de los
remontes: Baqueira (−0,98, 0,06) y Sierra Nevada (−0,79, −0,14), frente a
(−0,98, 0,06) y (−0,81, −0,13) de la fórmula.

### El primer plano

Hasta el 2026-10-26 el dibujo terminaba en una recta (`v_min`, 240 m delante
de la primera pista) que cortaba el terreno a alturas distintas: donde caía
sobre una ladera alta, debajo quedaba vacío y la montaña parecía una maqueta
serrada. Ahora `panorama.py` pinta, sólo en los píxeles que seguían vacíos,
el terreno real que hay hasta 6 km por delante (MDT05; el mosaico llega a
0,82° E para cubrirlo). Nunca tapa nada de lo que ya se veía: es la ladera
que sigue bajando hacia el valle, cortada por el encuadre como en una foto.
Donde el terreno llega al borde, `relieve_render.py` ya no lo funde en bruma.
El bosque y los edificios de OSM no cubren todo ese primer plano (la consulta
de bosque sólo trae vías, no relaciones, y la de edificios da 504 con el área
ampliada): parte del primer plano sale sin arbolado ni casas.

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

### Las luces del relieve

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

4. **Sombras arrojadas** (2026-11-15) — qué laderas que miran al sol lo tienen
   tapado por otra montaña. Desde cada píxel se lanza un rayo hacia el sol
   sobre el MDT05 (`relieve_render.py → Arrojadas`, a media resolución). La
   sombra se pinta azulada y apaga como mucho un 22 %, para que el relieve se
   siga leyendo dentro; con el sol bajo, las laderas que lo miran cogen luz
   dorada. Sólo se oscurece la sombra arrojada: la ladera que da la espalda
   al sol ya sale sin él por su orientación y es la que ilumina la luz
   cartográfica; oscurecerla otra vez aplanaba el mediodía (medido: contraste
   p10–p90 a las 11:40 de 40,6 a 37,6; con el criterio actual, 40,4). La
   posición de cada píxel se reconstruye de la proyección con +36 m de
   profundidad (lo que mejor casa con el MDT: el dibujo rellena cada fila
   hacia abajo). Formigal y Panticosa no se han regenerado.

De noche, unas dos de cada tres casas llevan una ventana encendida y el
conjunto deja un resplandor cálido sobre la nieve. Qué casa tiene luz no es
dato: es ilustración. Los árboles varían de tamaño, tono y sitio con semilla.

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
- **Un solo reloj** (2026-11-16): la montaña va seis veces más deprisa que
  la realidad (`ACELERA`) y a esa escala cada cosa lleva su velocidad. Los
  remontes abiertos, la de línea de su tipo (la del plan del día,
  `ruta.js → velocidadLinea`: desembragable y telecabina 5 m/s, silla fija
  2,3, telesquí 3), con ida y vuelta como un cable: suben por un lado y bajan
  vacíos por el otro. De los que suben, van ocupados más o menos según lo
  lleno que esté su sector. Los esquiadores bajan a la velocidad de la
  dificultad de su pista (verde 5 m/s con virajes anchos; roja 10; negra,
  viraje corto), se reparten más por azules y rojas que por negras, uno de
  cada tres baja acompañado, alguno para a media pista y, al acabar, tarda en
  reaparecer lo que la cola y la subida. Convención de COTA.
- **Cuánta gente por sector**: la cola media estimada de sus remontes (6 min
  = a tope), por la hora del día (pico a media mañana, bajón al comer, salida
  antes del cierre) y por el tiempo que hace allí (la nota de
  `valoraSector`: con ventisca o niebla cerrada queda un tercio). A tope, un
  esquiador por cada 3,2 pistas del sector; 90 figuras como mucho.
- **La infraestructura cede al tiempo**: en un sector con precipitación,
  niebla, nube baja o alguna cota dentro de la nube, sus pistas, remontes,
  rótulos y vehículos bajan al 35 %.
- Con `prefers-reduced-motion` nada se mueve; fuera de pantalla no se anima.

---

### La atmósfera (`web/mundo/cielo.js`)

Todo lo que se pinta encima del relieve sale de un dato del motor; lo que es
convención está dicho aquí y en el código.

- **Nubes con textura**: ruido fractal (fBm) con semilla, tres formas según la
  altura (cúmulo para niebla y capa baja, estrato para la nube media, cirro
  para la alta). Lo que tiene nube encima queda en sombra: volumen, no
  borrones planos. Con semilla, la misma previsión se ve igual en cada carga.
- **Color según la luz**, con tokens del libro (Hielo, Niebla #C4D2DD,
  Acero, Piedra): blancas arriba y gris azulado en la base de día, cálidas al
  atardecer, masa oscura de noche (sólo la luna las aclara). Antes la niebla
  salía casi blanca también de noche.
- **Precipitación con viento real**: la componente del viento de la cota media
  sobre el eje de la pantalla (azimut 170°) inclina lo que cae, dividida por la
  velocidad de caída (copo ~1 m/s, aguanieve ~2,5, gota ~6,5) y por la
  exageración vertical, con tope de 1,4 px de lado por px de caída (~55°,
  convención: más inclinado se lee como ventisca). Con el mismo viento la
  nieve viaja de lado y la lluvia casi no se inclina.
- **Cómo se ve una nevada** (rehecho el 2026-10-26: los copos como discos
  blancos iguales parecían lunares pegados al cristal). Tres escalas, como en
  una foto de paisaje: de lejos, una **cortina** de grano fino que cuelga de la
  base de la nube y cae con el viento (textura con semilla en dos capas de
  distinto tamaño y velocidad, gris blanquecino para que se vea también sobre
  las laderas nevadas, pintada a un tercio de resolución y con la inclinación
  del viento ya cocida en la textura); a media distancia, copos finos con
  estela si hay viento; cerca, pocos copos grandes y desenfocados (núcleo y
  halo).
  La lluvia lleva su propia cortina de hebras. Cada cortina se recorta por
  columna con la intensidad del dato y por altura con la línea de fase.
- **Mixta por altitud** (libro §11): la fase cambia a medio camino entre la
  última cota con nieve y la primera con lluvia, según la fase que el motor da
  en cada cota (la misma que leen las fichas). Un copo que cruza esa línea cae
  como gota. Fuera del área donde precipita, la partícula se desvanece.
- **Ventisca en las crestas**: con viento efectivo ≥ 40 km/h en la cota alta
  (umbral de «Viento fuerte») y nieve suelta: nevando arriba o con ≥ 10 cm de
  nieve acumulada medida (`prevision.json → nieve_suelo`). Sin dato de nieve
  acumulada no se supone. El umbral de arrastre es convención.
- **Velo de visibilidad**: ley de Koschmieder, contraste ∝ exp(−3,912·d/V),
  con d la profundidad real del píxel y V la mejor visibilidad del sector (la
  niebla y la capa ya se pintan aparte). Por encima de 15 km no se pinta (la
  lámina ya trae su perspectiva aérea) y el tope es 0,6 de opacidad, para que
  el primer plano siga legible: convención.
- **Estrellas** con el cielo despejado: se apagan por columna donde hay nube y
  con luna se ven menos.
- **Las nubes altas viajan con el viento** de la cota alta, en su sentido en
  pantalla y más deprisa cuanto más sopla.

- **Sombras de nube que cruzan la montaña** (2026-11-15): con intervalos de
  nube y sol directo, el suelo es un mosaico de luz y sombra que viaja con el
  viento de la cota alta. Cuánta sombra hay sale de la nubosidad de cada
  sector (el umbral de la textura deja en sombra esa fracción) y hacia dónde
  va, del viento. Dónde cae cada sombra no es dato: es una textura con
  semilla, como las nubes. Sólo de día, con nubosidad entre ~12 y ~90 % y
  componente directa del sol (convención). Con el cielo cubierto sigue la
  sombra fija de siempre. Se pinta a media resolución.
- **Resplandor hacia el sol**: el cielo se aclara hacia donde está el sol (y
  se calienta con el sol bajo), en proporción a la componente directa. Con el
  cielo cubierto no hay resplandor.
- **Fundido entre momentos**: al cambiar de hora, el cielo y la atmósfera de
  antes se desvanecen sobre los nuevos en 650 ms, a la vez que la lámina del
  relieve (700 ms). Sólo si la escena se está animando a la vista; con
  `prefers-reduced-motion`, cambio directo.

- **Niebla y capa baja sin pilares**: el degradado vertical va de la cima a la
  base de cada columna (antes era uno para toda la capa y salían columnas
  claras de lados rectos), y los bordes pasan por un máximo/mínimo móvil que
  recorta las puntas donde la altitud cruza una cresta lejana.

Coste medido con `ver_mundo.js` en el escenario «Temporal»: 2,3–2,7 ms de
dibujo por fotograma (límite de la prueba: 4 ms).
