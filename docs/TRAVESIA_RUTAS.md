# Planifica tu travesía · plan

Plan de una sección nueva, **«Planifica tu travesía»**, aprobada por Javier
el 2026-10-30 a partir de la maqueta del lienzo «COTA: Planifica tu travesía»
(escritorio, flujo y cuatro pantallas de móvil). Inspiración: la página de
esquí de montaña desde el Balneario de Panticosa de meteopirineo.es (una
salida, rutas que parten de ella, refugios como nudos y perfil de cada ruta).

Es una **página aparte** (`web/planifica.html`), con su entrada en el menú
junto a Travesía. **Travesía se queda como está** (elegir cima y cara,
`docs/TRAVESIA.md`); las dos se enlazan entre sí. Planifica tu travesía
piensa la salida en el orden en que la decide quien sale:

1. **Salgo de** un sitio al que se llega (aparcamiento, final de carretera o
   un refugio donde se ha dormido).
2. **Paso por** paradas encadenadas: refugio, collado, lago o cima. Sólo las
   que tienen un itinerario reseñado desde la parada anterior.
3. **Llego a**: vuelta al coche, otra salida o noche en un refugio.
4. **Y mañana**: el refugio pasa a ser la salida del día 2 (hasta el día 3,
   lo que alcanza la previsión hora a hora).

En cada parada y en cada tramo, el tiempo de la hora a la que se pasa:
temperatura a esa altitud, viento, visibilidad, sol o sombra en esa ladera,
nieve nueva e indicio de placas, y el boletín de aludes de la zona. Al final,
qué día de los tres próximos tiene menos pegas para esa ruta.

**Lo que vale igual que en Travesía**: COTA no evalúa el peligro de aludes
ni traza rutas. Las paradas y los tramos salen de reseñas de camptocamp
(CC BY-SA) y de OpenStreetMap, rotuladas como tales. La página nueva lleva
el mismo aviso reforzado, el boletín del ICGC en directo, la ortofoto, las
zonas de aludes cartografiadas, las pendientes y el 3D, con el mismo código.

## Lo que ya se sabe (comprobado el 2026-10-30)

- **camptocamp ya da el grafo.** Cada itinerario de su API trae sus
  `waypoints` asociados con tipo, altitud y posición: `access` (aparcamiento
  o punto de salida), `hut` (refugio), `pass` (collado), `lake`, `summit`.
  Ejemplos: la ruta 50215 asocia `access` Pònt deth Ressèc (1.380 m) y `hut`
  Refugi dera Restanca (2.010 m); la 48436 (Montardo por la Restanca), el
  acceso, el refugio, el Coret de Oelhacrestada (2.475), el Coth de Montardo
  (2.720), la cima y un segundo acceso (Pontet de Rius, 1.660). Traen también
  `height_diff_up`, `height_diff_down` y `calculated_duration`.
  `construccion/travesia_c2c.py → _cumbres` hoy sólo guarda las `summit`.
- **Lo que ya existe se reaprovecha**: el perfil y los puntos de sol de cada
  trazado (`construccion/travesia.py → perfil_ruta`), el tiempo llevado a una
  altitud (`web/mundo/travesia.js → aAltitud`, `filasTiempo`), el indicio de
  placas (`indicioViento`), el sol con el horizonte real (`solDelDia`) y el
  boletín (`pideBoletin`, zona por `zonesnivoclima`). `travesia.js` arranca
  la página al cargarse y guarda su estado en el módulo: para usar esas
  funciones desde la página nueva hay que sacarlas a un módulo propio (fase 2).
- Agrupando por dónde empiezan los 75 trazados con perfil de
  `web/datos/travesia.json` salen pocas salidas con muchas rutas: Port de la
  Bonaigua y su aparcamiento bajo (11), Pla de Beret (7), Pònt deth Ressèc
  (5), Sant Maurici (4), Restanca (3, ya desde el refugio). Es una
  agrupación por distancia: los nombres saldrán de los `access` de
  camptocamp.
- **Límites que hay que decir**: el tiempo es el del punto COTA más cercano
  llevado a la altitud (ESTIMADO, `punto_cota_cercano`); el horario de paso
  será una convención; nadie da hoy si la carretera de acceso está abierta ni
  si el refugio tiene sitio; el estado de la nieve fuera de las zonas de la
  estación no se calcula (y dentro es estimación sin validar, r ≈ 0,39).
- `ver_mundo.js` no prueba Travesía y `tests/test_travesia.py` sólo prueba
  la elección de cimas (5 pruebas).

## Decisiones antes de empezar

| # | Decisión | Propuesta |
|---|---|---|
| D-20 | Horario de paso | 350 m/h de subida y 4 km/h en llano (se toma el mayor y se suma la mitad del menor, como las reglas de horario de montaña), bajada a 3× la subida; ritmo tranquilo 300 m/h y rápido 450. Rotulado «convención COTA». La `calculated_duration` de camptocamp se enseña al lado, como contraste |
| D-21 | ¿Puntos del motor en refugios y salidas? | Sí, en una segunda vuelta (fase 4): Restanca, Colomèrs, Saboredo, Amitges y las tres salidas grandes, con el mismo descenso por perfil vertical. Hasta entonces, el tiempo es el del punto de Baqueira más cercano, rotulado ESTIMADO, con la distancia a ese punto |
| D-22 | ¿Cómo se enlazan Travesía y Planifica tu travesía? | Travesía no cambia salvo un enlace en la ficha de cada cima, «Planificar una travesía hasta aquí», que abre la página nueva con esa cima como destino. En la página nueva, una parada que sea cima lleva «Ver sus caras en Travesía» (`travesia.html?cima=…`) |
| D-23 | ¿Se recorre un itinerario al revés? | Sí para bajar por donde se ha subido (es lo normal). Para encadenar en sentido contrario al de la reseña, sí pero rotulado «al revés de la reseña» |
| — | Pictogramas de cima, refugio y salida | No están en el libro de marca (como la luna). Hasta que lo estén, trazo 1,65 y `currentColor` como los del libro, y se dice |

## Fases

### Fase 1 · Salidas y grafo de paradas (construcción, sin tocar la web)

1. `construccion/travesia_c2c.py`: guardar **todos** los waypoints asociados
   (tipo, nombre, altitud, posición, id) y `height_diff_up/down` y
   `calculated_duration`. Volver a bajar los 261 itinerarios (una petición
   por segundo, ~5 min) y versionar `datos_internos/travesia_c2c.json`.
   `travesia.json` sale igual (lo nuevo sólo lo lee el grafo): comprobarlo.
2. `construccion/travesia_grafo.py` (nuevo) → `web/datos/travesia_grafo.json`:
   - **Nudos**: los waypoints de camptocamp, fundidos cuando son el mismo
     sitio (mismo id, o mismo tipo a menos de 150 m). Los refugios se cruzan
     con `travesia_refugios.json` de OSM para traer plazas, web y teléfono.
     Las cimas se cruzan con las de `travesia.json` para poder enlazar sus
     caras en Travesía. Una **salida** es un `access`, o un refugio (sólo
     como salida del día 2).
   - **Tramos**: cada trazado con GPS se parte por los nudos que pasan a
     menos de 150 m de él, en el orden en que aparecen a lo largo del
     trazado. Cada tramo lleva km, metros de subida y de bajada, porcentaje
     por encima de 30° y 35°, orientación dominante, puntos de sol (8 por
     tramo, como `perfil_ruta`), dificultad, enlace y licencia.
   - Los itinerarios **sin trazado** dan tramos sin geometría: se ofrecen en
     la lista (con su desnivel de camptocamp) pero no se dibujan ni tienen
     perfil.
3. Pruebas (`tests/test_travesia_grafo.py`): fusión de accesos cercanos,
   orden de los nudos sobre el trazado, tramo sin trazado, ida y vuelta.
4. **Hecho cuando**: el Pònt deth Ressèc sale con sus itinerarios, la
   Restanca enlaza con Montardo, Tumèneja, Tuc des Monges y el Lac de Mar, y
   los recuentos (salidas, refugios, tramos con y sin trazado) quedan
   apuntados en este documento.

**Hecho el 2026-10-30.** `travesia_c2c.py` guarda ahora, por itinerario,
`puntos` (todos los waypoints con su tipo), `bajada` y `duracion_h`, y la
descarga entera en `cache/c2c/crudo.json` (no versionada). Vuelta a bajar:
los mismos 261 itinerarios, 105 con trazado, y nada de lo que lee
`travesia.py` ha cambiado (comparado campo a campo), así que `travesia.json`
no se rehace. Waypoints: 272 `access`, 254 `summit`, 145 `hut`, 71 `pass`,
15 `lake`, 14 `shelter`; 241 itinerarios traen su salida. Sólo 42 traen
`calculated_duration`: no sirve de contraste general (D-20).

`construccion/travesia_grafo.py` (27 s en el Mac de 2017, resultado idéntico
entre ejecuciones): **270 nudos** (52 salidas, 42 refugios, 122 cimas, 37
collados, 3 lagos y 14 extremos sin nombre), **190 tramos con trazado** y
**156 itinerarios sin trazado**. 24 salidas tienen algún tramo con trazado;
las demás, sólo itinerarios sin GPS. 23 refugios traen plazas, web y
teléfono de OSM; 56 cimas enlazan con sus caras en Travesía. Pesa 612 KB
(`travesia.json`, 2,4 MB).

- Pònt deth Ressèc (1.380 m): 8 tramos y 9 itinerarios sin trazado. Por el
  valle se pasa por la Cabana de Rius (refugio libre de OSM, 1.650 m), que
  queda a 150 m de los trazados y a su altitud.
- Refugi dera Restanca (2.010 m, 80 plazas): 10 tramos, hacia Tossau de Mar,
  Tuc des Monges (couloir NW, S4), Tuc dera Canau de Rius (bucle del Lac de
  Mar), la Breixa de Tumeneia (la antecima N de la Tumèneja no es waypoint
  de camptocamp: el trazado acaba a menos de 500 m de la brecha) y el Coret
  de Oelhacrestada, que sigue al Coth de Montardo y a la cima.
- Port de la Bonaigua es un **collado** en camptocamp (10 tramos), no una
  salida, aunque se llega en coche. En la fase 3, un nudo en el que empiezan
  trazados se podrá ofrecer como salida, con el acceso «sin datos».

Ajustes medidos con los datos reales: los GPS suelen arrancar en el
aparcamiento de verdad, a unos cientos de metros del punto de la reseña. Por
eso los extremos se pegan a un nudo a menos de 500 m y ±60 m de altitud, y
un extremo sin nombre a menos de 600 m de una parada se recorta (antes salían
tramos de ~500 m del Pònt deth Ressèc a ninguna parte). Los extremos sin
nombre sólo unen finales de trazado: nunca son paradas intermedias.

**Lo que cambia D-23**: el sentido del trazado GPS no es el de la reseña
(cada cual graba como quiere), así que no se puede saber desde el trazado
si se va «al revés». Cada tramo se recorre en los dos sentidos y la ficha
enlaza su reseña.

`travesia_grafo.json` no se publica todavía: el test de artefactos exige que
todo lo de `web/datos/` lo pida el navegador, y eso llega en la fase 3. Hasta
entonces se genera fuera (`python -m construccion.travesia_grafo <destino>`).

### Fase 2 · Tiempo por parada y por tramo (lógica, probada en Node)

1. `web/mundo/travesia_tiempo.js` (nuevo): `aAltitud`, `solDelDia`,
   `horizonteEn`, `indicioViento` y la consulta del boletín salen de
   `travesia.js` tal cual, recibiendo la previsión como argumento en vez de
   leer el estado del módulo. `travesia.js` los importa y se comporta igual:
   se comprueba con capturas de Travesía antes y después. Es el único cambio
   en el código de Travesía y es necesario para no copiar las funciones.
2. `web/mundo/travesia_ruta.js` (nuevo), sin DOM:
   - **Horario** (D-20): hora de paso por cada nudo y por cada punto del
     perfil, con una pausa en los refugios.
   - **Tiempo** en cada parada y en cada punto del tramo a su hora y su
     altitud: temperatura, viento y rachas (las categorías de siempre, en
     palabras), visibilidad y nubosidad, precipitación y su fase.
   - **Sol o sombra** de cada tramo a la hora de paso, con sus puntos de sol.
   - **Indicio de placas** por tramo con su orientación.
   - **Pegas de la ruta**: los mismos umbrales que «Dónde y cuándo hay
     pegas» (`prevision.js → factor`), por tramo y hora, y una frase del día.
   - **¿Qué día?**: la peor pega de la ruta a la hora elegida en cada uno de
     los días 1–3.
3. Probar con la `prevision.json` publicada en una carpeta temporal (como
   dice `CLAUDE.md`): la ruta de la maqueta da horas, tiempos y pegas
   coherentes; sin datos de una variable, «sin datos», nunca cero.
4. Nieve: sólo **nieve nueva** prevista en el tramo e indicio de placas. El
   estado de la nieve (dura, polvo, transformada) que enseñaba la maqueta
   **no se pinta** fuera de la estación: exigiría llevar el modelo de nieve a
   cada tramo y está sin validar. Queda apuntado como posible fase aparte.

**Hecho el 2026-10-30.**

- `web/mundo/travesia_tiempo.js`: `aAltitud`, `solDelDia`, `tramoSol`,
  `horizonteEn`, `indicioViento`, `puntoCercano` y `pideBoletin`, copiados
  tal cual de `travesia.js`; reciben la previsión como argumento.
  `indicioViento` admite además una hora tope (la de paso por el tramo: la
  nieve con viento que cae después no cuenta). **Travesía no cambia**:
  huella (SHA-256) del panel en 57 estados (tres cimas, sus cuatro caras,
  los tres días y la primera ruta de cada cara) idéntica antes y después,
  con el módulo nuevo cargado de verdad (ojo: el navegador guarda
  `travesia.js` en caché; hay que forzar la recarga) y sin errores.
- `meteo.js → derivaCota` pasa a exportarse (antes sólo la usaba
  `normaliza`): una parada se describe con las mismas derivadas que una cota
  de la estación (viento en palabras, visibilidad, si está en la nube, tipo
  de precipitación) y se valora con `prevision.js → valoraCota`, la de «Dónde
  y cuándo hay pegas».
- `web/mundo/travesia_ruta.js`: `calculaRuta(grafo, prev, ruta)` con la ruta
  como salida + tramos con su sentido + día, hora y ritmo. Devuelve cada
  parada con su hora de llegada y de salida (15 min de pausa en un refugio
  intermedio), cada tramo con tiempo cada ~300 m, sol en sus puntos de sol a
  la hora de paso, indicio de placas y pegas, la peor pega y una frase.
  `queDia` repite la ruta en cada día con previsión hora a hora (tres).
  `siguientes(grafo, nudo)` da los tramos que salen de un nudo en los dos
  sentidos. Pegas: las de `valoraCota` (viento, niebla, lluvia, nieve…),
  «indicio de placas», «de noche» y «sin datos» (fuera de la previsión hora
  a hora: nunca se da por bueno).
- Cómo se lleva el tiempo a un punto: temperatura, punto de rocío, viento y
  rachas con `aAltitud`; nubosidad, visibilidad y nieve de la cota del
  sector más próxima en altitud; precipitación, dirección e isocero de la
  cota alta; fase, nieve por encima de la cota de nieve (como
  `travesia.js → filasTiempo`).
- Pruebas: `tests/travesia_ruta.test.mjs` (9, con `node --test`): la regla
  de horario, los dos sentidos, la hora de llegada, la pausa, una ventisca a
  la hora de paso, el indicio de placas en la cara a sotavento y no en la
  otra, «sin datos» fuera de la previsión, la noche y qué día.
- Con la previsión publicada (generada el 30-oct a las 17:51 UTC) y la ruta
  de la maqueta, saliendo el 31-oct a las 8:00: Pònt deth Ressèc 8:00,
  Cabana de Rius 9:10, Restanca 10:32, Breixa de Tumeneia 12:56 y Restanca
  13:57; sin pegas los tres días. Saliendo a las 16:00 sale «de noche»; un
  día sin previsión, «Sin previsión hora a hora…». El punto COTA más cercano
  es la base de TC Baqueira I, a 7–11 km: lo que justifica D-21.

### Fase 3 · La página

1. `web/planifica.html` + `web/mundo/planifica.js` (+ su CSS), con la
   estructura de la maqueta: lo que se elige (día, hora de salida, ritmo),
   la ruta por paradas, el mapa, el perfil con las franjas de tiempo,
   «¿Qué día?», aludes y pendientes, y «Lo que esta ruta no sabe». En el
   teléfono, los tres pasos de la maqueta en el mismo orden.
2. **Menú**: «Planifica tu travesía» detrás de «Travesía» en las cinco
   páginas (portada, Plan, Modelos, Travesía y la nueva). Fuera de Baqueira
   se oculta, como Travesía. Título de la página: `COTA: Planifica tu
   travesía`.
3. Mapa (2D y 3D): salidas, refugios y cimas como nudos; la ruta elegida en
   azul señal; desde la última parada, las siguientes posibles en
   discontinuo. El 3D reutiliza `travesia3d.js` y las teselas del relieve.
4. Estado en la URL para poder compartir una ruta
   (`?salida=…&paradas=…&dia=…&hora=…&ritmo=…`; `?destino=<cima>` cuando se
   llega desde Travesía) y la última ruta en `localStorage`.
5. En Travesía, el enlace de D-22 en la ficha de cada cima.
6. Textos según `docs/GUIA_EDITORIAL.md`: sin «·» de separador (la maqueta
   los usa y hay que quitarlos), sin lema, cada dato con su píldora
   (Previsión o Estimado) y los avisos de seguridad enteros.
7. Movimiento con los tokens de `mundo.css` (sólo `transform` y `opacity`).

**Hecho el 2026-10-30 (salvo el 3D).**

- `web/planifica.html`, `web/mundo/planifica.js` y `planifica.css`. Sin
  ruta, «¿Desde dónde sales?»: las salidas con algún tramo con trazado (las
  ocho con más tramos y «Ver las N salidas»), cada una con el tiempo a la
  hora elegida y «Acceso en invierno: sin datos», y los refugios como salida
  de quien ha dormido en ellos. Con ruta: las paradas con su hora de llegada
  y de salida, el tiempo de cada una, el tramo (km, desnivel, duración,
  dificultad, % por encima de 35°, pegas y la reseña de camptocamp) y, desde
  la última, los destinos posibles **agrupados por destino** (a la Cabana de
  Rius llegan tres reseñas: un destino con sus tres variantes), cada uno con
  la hora de llegada, el tiempo y su peor pega. Los itinerarios sin GPS
  quedan en un desplegable para leerlos. «Duermo en … y sigo mañana» abre el
  día 2 (hasta el 3) con el refugio como salida, en pestañas.
- A la derecha (debajo en el teléfono): el mapa 2D (relieve y pendientes de
  Travesía, todos los tramos apenas marcados, la ruta en azul señal, los
  siguientes en discontinuo y pulsables; sin ruta, las salidas pulsables),
  «Lo que te vas a encontrar» (perfil con las paradas y su hora, y franjas
  de sol en la ladera, viento, «¿Se ve?» y precipitación a lo largo de la
  ruta), «¿Qué día te conviene?», «Aludes y pendientes» (boletín del ICGC
  o, en los valles aragoneses, el de AEMET y el Gobierno de Aragón, de las
  zonas de la ruta, y pendientes de cada tramo) y «Lo que esta ruta no
  sabe».
- **Salidas que no son acceso**: el grafo cuenta en cuántos trazados empieza
  o acaba cada nudo (`extremo_de`). Un collado o un lago con dos o más se
  ofrece como salida («Collado donde empiezan 8 trazados»): así sale el Port
  de la Bonaigua, que encabeza la lista.
- Estado en la URL (`?ruta=<salida>|<tramo>~<sentido>,…;<salida del día 2>|…`,
  `dia`, `hora`, `ritmo`; `?destino=<cima>` desde Travesía) y la última ruta
  en `localStorage` (`cota.planifica`). Los días son los de la previsión
  desde hoy, con `prevision.js → nombreDia`.
- D-22: en Travesía, cada cima lleva «Planificar una travesía hasta aquí»
  (`planifica.html?destino=…`, que filtra las salidas desde las que se llega
  en hasta cuatro tramos), y `travesia.html?cima=…` abre esa cima; en
  Planifica, una parada que es cima de Travesía lleva «Ver sus caras en
  Travesía». Menú: «Planifica tu travesía» detrás de Travesía en las cinco
  páginas, oculto fuera de Baqueira (`main.js → pintaEstacion`).
- `travesia_grafo.json` ya se publica (612 KB) con el encuadre del mapa
  (`mapa`: caja, tamaño e imágenes de Travesía) para no cargar los 2,4 MB
  de `travesia.json`.
- Comprobado en el navegador con la previsión publicada (en una copia, sin
  tocar la del repo): la ruta de la maqueta y su día 2 desde la Restanca, el
  filtro por destino desde Travesía (Tuc de Marimanha → Plan de Beret,
  l'Orri), el menú en la portada y oculto en Formigal, escritorio a 1.440 px
  y teléfono a 375 px sin desbordes, sin errores en la consola.
- **Pendiente** (resuelto el 2026-11-15, abajo): la vista 3D. Y la previsión
  publicada no trae visibilidad en las cotas bajas: sale «Visibilidad: sin
  datos», no «buena».

### Mapa continuo y «Tu recorrido» (2026-11-15)

Lo pidió Javier el 2026-11-14 con dos fallos y una petición: el mapa se
cortaba en zonas interesantes (el relieve de Travesía es una imagen que
acaba en Sant Maurici), al elegir una salida salía el nombre duplicado (la
parada y el destino siguiente en el mismo sitio pintaban cada uno su
rótulo), y que la función fuera «muy smooth», con un recorrido que se vea y
un resumen donde, según se añaden cimas o tramos, se vea el recorrido total,
la pendiente y dónde están los puntos importantes.

- **Mapa** (`web/mundo/planifica_mapa.js`, MapLibre 4.7.1 de cdnjs como el
  3D de Travesía): base del IGN (`IGNBaseTodo`, WMTS en directo, CC BY 4.0)
  algo apagada, sin bordes; encima las pendientes de Travesía, todos los
  tramos apenas marcados, los siguientes en discontinuo y la ruta
  **coloreada por la pendiente del terreno** que pisa (< 30°, 30–35°,
  35–40°, ≥ 40°; `line-gradient` con los cambios de banda pasados a fracción
  de la longitud de la geometría), con un halo en los 200 m más empinados.
  Al añadir un tramo se dibuja de su principio a su final (~0,7 s, frenando)
  y la cámara se mueve hasta encuadrar la ruta (0,9 s); sin movimiento si el
  sistema lo pide. El relieve propio (`datos/terreno`) va siempre puesto;
  «3D» inclina la cámara 58°, mirando de la salida al punto más alto.
  Sin WebGL queda el mapa en planta de antes.
- **Rótulos**: HTML, uno por sitio (una parada repetida lleva sus números,
  «Refugi dera Restanca (3 y 5)»; un destino que ya es parada es sólo un
  anillo pulsable; varias reseñas al mismo destino, una marca). Los que
  chocan con otro más importante (paradas, puntos clave, salidas por número
  de tramos, siguientes) o con un círculo se esconden y salen al pasar por
  encima; se recalcula al mover el mapa. Pasar por una tarjeta de la lista
  resalta su marca.
- **Tu recorrido**, fijo al lado del mapa en el escritorio (arriba en el
  teléfono, con las cifras en una barra abajo mientras no se ve): distancia,
  desnivel + y −, duración (con pausas), altitud máxima y llegada, que se
  mueven a su valor nuevo al cambiar; el perfil entero coloreado por la
  pendiente del terreno, con las paradas, el punto más alto, lo más empinado
  sombreado y una franja de pegas; y los **puntos clave** en orden (paradas,
  punto más alto, lo más empinado). Pasar por el perfil (ratón, dedo o
  flechas) da km, altitud, pendiente y hora y mueve un punto por el mapa;
  pulsar un punto clave lleva el mapa allí.
- `travesia_ruta.js → recorrido(r)` y `puntoEn(rec, m)`: la ruta del día
  entera (perfil seguido, geometría con la distancia de cada tramo ajustada
  a su perfil, paradas, pegas por distancia, cifras). 3 pruebas nuevas en
  `tests/travesia_ruta.test.mjs` (12 en total).
- «Lo que te vas a encontrar» (franjas de sol, viento, visibilidad y
  precipitación) pasa debajo, a todo el ancho, sin su perfil (ya está en el
  resumen).
- Comprobado con Playwright (SwiftShader) a 1.440 y 390 px: sin errores,
  sin desbordes, rótulos sin duplicar, añadir un destino desde el mapa, el
  resaltado desde la lista, el 3D (comparado con el de Travesía en el mismo
  entorno) y `ver_mundo.js` sin fallos. Con SwiftShader el mapa tarda ~7 s
  en estar listo: mientras, «Cargando el mapa…». El navegador integrado no
  pinta MapLibre si la sesión no está en pantalla.
- La pendiente que colorea la ruta es la del terreno bajo el trazado (MDT05
  a ~15 m), no la de la huella: dice por dónde pasa terreno de aludes, no
  cuánto cuesta subir. Está en «Lo que esta ruta no sabe».

### Satélite, «Ya no subo más» y GPX (2026-11-15)

Lo pidió Javier el 2026-11-15: la imagen de satélite para ubicarse, poder
decir que ya no se sube más y que proponga por dónde bajar, y llevarse la
ruta al Garmin o similar.

- **Satélite**: la ortofoto PNOA del IGN (WMTS en directo, CC BY 4.0, la
  misma que el 3D de Travesía) es el fondo por defecto; «Mapa» vuelve al
  mapa base. La elección se guarda (`localStorage`, `cota.planifica.fondo`).
  Sobre la foto, los tramos de alrededor y los siguientes van en blanco, los
  rótulos con fondo y las pendientes más tenues.
- **Ya no subo más: volver** (`travesia_ruta.js → caminosDeVuelta`): desde
  la última parada, el camino más rápido al coche (la salida del primer día)
  y hasta dos salidas más que no suban más de 200 m, sólo por tramos
  reseñados (Dijkstra con el horario de D-20). Varias reseñas suelen
  compartir la aproximación: a igual tiempo gana la de menos dificultad
  (2 min por grado Labande sobre S1), para no volver «por el tramo de una
  canal S5». Cada opción dice duración, desnivel, km, por dónde pasa, % por
  encima de 35°, hora de llegada y su peor pega; elegirla la añade a la
  ruta. Rotulado: no es una recomendación de COTA. Ejemplo real: desde la
  Breixa de Tumeneia, al coche (Pònt deth Ressèc) 2 h 11 min por la
  Restanca y la Cabana de Rius, o al Pontet de Rius 1 h 25 min.
- **GPX** (`travesia_ruta.js → gpx`): «Descargar GPX» en «Tu recorrido»
  (y «Enviar al móvil o al reloj» donde el navegador comparte archivos).
  GPX 1.1 con el track (altitud del MDT05 en cada punto), las paradas como
  waypoints y la atribución de camptocamp (CC BY-SA, un enlace por reseña)
  más el aviso de aludes. Sin horas: las de COTA son estimadas y un reloj
  las tomaría por un ritmo objetivo. Se importa en Garmin Connect
  (Recorridos), Suunto, Coros o Wikiloc.
- **Vincular con Garmin directamente** no se ha hecho: la Courses API de
  Garmin Connect exige que Garmin apruebe COTA en su programa de
  desarrolladores y un servidor propio para el OAuth, y COTA no tiene
  servidor. **D-25, decidido por Javier el 2026-11-15: se queda el GPX**;
  no se pide el acceso a la API de Garmin.
- Pruebas: 3 nuevas en `tests/travesia_ruta.test.mjs` (15). Comprobado con
  Playwright: satélite en planta y en 3D, la vuelta añadida a la ruta, el
  GPX descargado (73 puntos, 7 paradas, 3 reseñas enlazadas), el teléfono y
  `ver_mundo.js` sin fallos.

### Fase 4 · Puntos del motor en la travesía (si se aprueba D-21)

1. Añadir a `cota/estaciones.py` un catálogo «travesía» con los refugios y
   las salidas grandes; altitud del MDT05. La ingesta ya baja todo el
   catálogo.
2. Medir el coste como con Formigal (fase 1 del paso 7 del ROADMAP).
3. Verificación: la XEMA de Lac Redon (VS, 2.245 m) queda a unos 6 km de la
   Restanca. Archivar lo que dice el motor allí para medir si los puntos
   nuevos aciertan más que llevar el de Baqueira a esa altitud.

### Fase 5 · Comprobar y publicar

1. Tests de Python y prueba en Node de `travesia_ruta.js`.
2. Un apartado nuevo en `ver_mundo.js` para Planifica tu travesía: elegir
   salida, añadir dos paradas, cambiar de día, pasar al día 2, la URL
   compartida, el teléfono y el enlace de ida y vuelta con Travesía. Otro
   apartado mínimo para Travesía (que hoy no se prueba), para cazar
   cualquier cambio al sacar las funciones de la fase 2.
3. Capturas en el navegador (escritorio y teléfono), la búsqueda de «·» de
   la guía editorial, y commit en español explicando el porqué. Push a
   `main` cuando esté verificado.

**Punto 2 hecho el 2026-12-21** (`ver_mundo.js`, 8e, 24 comprobaciones; corre en
GitHub Actions): salida y dos paradas con su hora y su tiempo, cifras del
recorrido contra la suma de sus tramos en el grafo, perfil y puntos clave, la
ruta dibujada en el mapa (píxeles con los colores de sus bandas), otro día, otro
ritmo, noche en la Restanca, la dirección compartida en otro navegador, el grado
del boletín y qué dice sin él, y de la ficha de una cima en Travesía a
Planifica. En el teléfono, con toques de verdad: un dedo mueve la página y no el
mapa, dos mueven el mapa, y «Ampliar mapa» lo abre a toda la pantalla, donde un
dedo sí lo mueve. De Travesía sólo se prueba ese enlace: su mapa y sus fichas
siguen sin apartado propio.

## Fuera de este plan

- Si la carretera de acceso está abierta en invierno: no hay fuente. Se
  enseña «Acceso en invierno: sin datos».
- Reservas de refugio: sólo el enlace a su web.
- Formigal-Panticosa: el grafo no depende de Baqueira, pero allí no hay
  Travesía ni Planifica (falta el relieve ampliado, camptocamp de esa caja y
  el boletín: el ICGC no cubre Aragón).
