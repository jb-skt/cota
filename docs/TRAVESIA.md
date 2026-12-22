# Travesía · piloto

Enlaces con «Planifica tu travesía» (`docs/TRAVESIA_RUTAS.md`): cada cima
lleva «Planificar una travesía hasta aquí», y `travesia.html?cima=<nombre>`
abre esa cima.

Página pública (`web/travesia.html`, enlazada desde el menú como «Travesía»;
antes de 2026-10-15 era oculta, con `noindex`). Elige cima y cara; para cada cara, relieve, sol,
tiempo estimado e itinerario de OSM si lo hay.

**COTA no evalúa el riesgo de aludes ni traza rutas.** La página enlaza el
boletín oficial: Centre de Lauegi d'Aran (https://lauegi.report/) e ICGC
(https://bpa.icgc.cat/). El de los valles aragoneses, en «Boletín de aludes
del Pirineo aragonés».

## Buscador (2026-11-17)

El campo de encima del mapa busca cimas (por su nombre o su alias), refugios
y lugares, sin acentos y a medio escribir (`web/mundo/travesia_busca.js`).
Los lugares son las **salidas** de los itinerarios de camptocamp (sus
waypoints `access`, donde se suele dejar el coche) y los **pueblos** de OSM.
Elegir un lugar abre su zona: las salidas cercanas (a 2,6 km de una salida,
a 4 km de un pueblo) y, por cada una, las cimas de este mapa a las que llega
algún itinerario reseñado que pasa por ella. Sin itinerarios, las cimas a
menos de 5 km en línea recta, rotuladas así. Radios: convención COTA.

Las salidas y sus cimas salen del grafo de Planifica:

```bash
.venv/bin/python -m construccion.travesia_zonas   # → web/datos/travesia_zonas.json
```

(`travesia_grafo` lo llama al acabar.) COTA no sabe si la carretera está
abierta en invierno ni si se puede aparcar.

## Cómo se construye

```bash
# relieve ampliado (trozos de 0,04° compartidos con la caché de la estación)
.venv/bin/python -c "from construccion import dem_descarga as d; d.main(42.58, 42.78, 0.66, 1.10, 'mosaico_travesia.npz')"
.venv/bin/python -m construccion.travesia   # → web/datos/travesia.json y tres imágenes
```

- **Cimas**: las cinco del principio (`CIMAS_BASE`: Montardo, Tuc de
  Marimanha, Tuc de Bonabé, Pui de la Bonaigua, Pic de Saboredo) más los picos
  con algún itinerario conocido que llega a menos de 300 m de la cima: un
  trazado de OSM o camptocamp, o una reseña de camptocamp cuya cima asociada
  está ahí aunque no tenga GPS. Fuera las agujas y las antecimas (un pico más
  bajo a menos de 600 m de otro elegido). Ver `elige_cimas`.
- **Alrededor de Vielha** (desde el 2026-10-22, pedido por Javier): el relieve
  empieza en 0,66 E (antes 0,82) y las cimas en 0,70 E. 64 cimas (antes 38),
  256 caras: la imagen de caras pasa a 16 bits (rojo + 256 × verde). OSM se
  amplió al oeste de 0,78 E con la misma consulta (picos, itinerarios y
  pueblos; Vielha incluida). Las cimas que OSM no tiene salen de camptocamp
  (`une_picos`); si su punto no cae en la cumbre (más de 50 m de diferencia
  con el relieve) no se usan. Si una cima de camptocamp cae a menos de 150 m
  de un pico de OSM con otro nombre, ese nombre se enseña al lado: «Tuc des
  Molassi (Tuca de Betren)», la cima de la antigua estación de La Tuca.
- **Reseñas de la cima**: los itinerarios de camptocamp que acaban en ella,
  con enlace y si tienen o no trazado GPS (`resenas_de`).
  Desde el 2026-10-30 `travesia_c2c.py` guarda también todos los waypoints
  asociados (salidas, refugios, collados, lagos) para el grafo de
  «Planifica tu travesía» (`docs/TRAVESIA_RUTAS.md`); `travesia.py` no los usa.
- **Pueblos** (40 dentro del relieve): OSM `place=town|village|hamlet`, sólo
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
  261 itinerarios de esquí de travesía en la caja 42,55–42,85 N / 0,66–1,15 E
  (2026-10-22), 105 con trazado GPS; de cada uno se guarda también su cima
  asociada con su posición (`cumbres`). Licencia CC BY-SA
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
  teselas Terrarium (zooms 8–13, ~14 m/píxel en el 13; 126 teselas, 11 MB en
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

## Valle de Tena (Formigal, 2026-12-13)

Lo pidió Javier: «el pack de travesía para el Valle de Tena, para
Formigal». Travesía y Planifica tu travesía son las mismas páginas; la zona
la da la estación (`web/mundo/datos.js → ESTACIONES[…].travesia`,
`web/mundo/travesia_zona.js`): con Formigal elegido, o con
`?estacion=formigal-panticosa`, se carga el Valle de Tena. El menú de
Formigal enseña Travesía; los enlaces entre las dos páginas y los de
compartir una ruta llevan la estación.

Se construye con los mismos scripts y `COTA_TRAVESIA=tena`
(`construccion/travesia_zona.py`; sin la variable, la Val d'Aran de
siempre, con los mismos ficheros):

```bash
export COTA_TRAVESIA=tena
.venv/bin/python -m construccion.travesia_zona       # MDT05 42,62–42,90 N / 0,52–0,12 O
.venv/bin/python -m construccion.travesia_osm        # picos, itinerarios y pueblos (Overpass)
.venv/bin/python -m construccion.travesia_c2c        # itinerarios de camptocamp (~5 min)
.venv/bin/python -m construccion.travesia            # cimas y caras (~8 min en el Mac)
.venv/bin/python -m construccion.travesia_teselas    # relieve 3D
.venv/bin/python -m construccion.travesia_refugios
.venv/bin/python -m construccion.travesia_grafo      # Planifica y las salidas del buscador
```

Todo va a `web/datos/formigal-panticosa/travesia/` (17 MB, 11 de ellos de
teselas); las entradas, a `datos_internos/tena/`.

- **Lo que hay** (2026-12-14): 122 cimas con itinerario conocido
  (Anayet, Balaitús, Garmo Negro, Picos del Infierno, Collarada, Telera,
  Tendeñera…), 281 itinerarios en el mapa (242 de OSM y 39 de camptocamp
  con trazado dentro del relieve, de 297 reseñas), 80 refugios de OSM (18
  guardados, 50 libres, 12 cabañas), y para Planifica 255 nudos, 113 tramos
  con trazado y 25 salidas (Formigal zona Anayet, Portalet, Baños de
  Panticosa…). Se abre en el Pico de Anayet.
- **La frontera.** Al norte el MDT05 vale 0: el mosaico lo guarda como «sin
  dato» (`travesia_zona.sin_francia`). Los picos franceses no entran; los
  de la cresta (Balaitús, Frondellas) tienen las caras que caen en España.
  El sol no ve el relieve francés (su horizonte se queda corto en las caras
  norte de la cresta). Las teselas 3D rellenan Francia con la altura del
  borde más cercano: allí el 3D no es el relieve real. Los itinerarios que
  salen de Francia (Cauterets, Gabas, Portalet francés) se cortan o no
  tienen perfil; sus salidas salen igual en el buscador.
- **Tiempo**: el punto COTA más cercano de Formigal, con su distancia, como
  en Arán. Las cimas de Panticosa y el Balneario usan el sector Panticosa
  del motor (sigue en `prevision.json` aunque la zona se quitara de la web
  el mismo día); el Balaitús queda a 9,8 km del punto más cercano.
- **Boletín de aludes**: el del Pirineo aragonés, por zonas del boletín (más
  abajo, «Boletín de aludes del Pirineo aragonés»). La capa de zonas de
  aludes del ICGC no se ofrece (no cubre Aragón).
- Nombres: los de OSM, a menudo en aragonés («Punda dero Garmo Negro»), con
  el de camptocamp al lado («Garmo Negro»); el buscador encuentra los dos.

## Boletín de aludes del Pirineo aragonés (2026-12-21)

Para los tres valles con `boletin: 'aemet'`: Tena, Benasque y Aragón. COTA
pasa de enlazarlo a leerlo en cada actualización. **Activado el 2026-12-22**
por decisión de Javier, sin esperar al permiso de Aragón: los avisos legales
se contradicen (D-30, docs/AUTORIZACIONES.md). Si hubiera que quitarlo, la
fuente vuelve a PENDIENTE en `cota/registro.py`, no se pide nada y la web
dice «COTA no lee todavía el de AEMET y el Gobierno de Aragón», con los
enlaces.

Primera lectura real, el 2026-12-22 a las 11:00 UTC: 20 zonas, emitido el 21
a las 19:08 UTC (reedición del de las 17:00 de Madrid), válido hasta el 22 a
las 16:00 UTC. Grados iguales a los del PDF de AEMET: 4 en Canal
Roya-Portalet, Canfranc-Formigal y Aspe-Somport; 3 en Perdiguero y Norte de
Maladeta y en Vallibierna-Llauset; 2 en Cerler-Castanesa. El PDF de AEMET de
esa mañana seguía siendo el de las 17:10: las reediciones llegan antes al
fichero que lee COTA.

**Qué producto es.** AEMET y el Gobierno de Aragón hacen un solo boletín
para el Pirineo aragonés, en temporada (de principios de diciembre a
principios de mayo). Se publica en tres sitios:

| Dónde | Formato | ¿Sirve? |
|---|---|---|
| Página de AEMET (`boletin_peligro_aludes`), `BPA_PirineoAragones.pdf` | PDF abierto, sin clave | No: las zonas sólo están pintadas en un mapa, que es una imagen |
| AEMET OpenData, `/api/prediccion/especifica/nivologica/1` («Pirineo Navarro y Aragonés») | sin documentar; pide clave | **Sin comprobar**: la clave no está en el Mac. No se usa |
| `static-aludes.aragon.es/bulletins/latest/ES-AR_es_CAAMLv6.json` | CAAMLv6, el estándar europeo, en JSON y sin clave | **Sí**: zonas con identificador, grado por altitud, emisión y validez |

Que el JSON es el mismo boletín se comprobó el 2026-12-21: el PDF de AEMET y
el de aludes.aragon.es tienen idéntico texto (sólo cambia la hora de
creación del fichero) y los grados del JSON son los del mapa del PDF.

**Zonas, frecuencia y validez.** 20 zonas (`ES-AR-01` a `ES-AR-20`). Sale
cada día a las 17:00 de Madrid y vale 24 horas. Algún día se corrige o se
reedita antes. Medido sobre los 80 boletines archivados de 2026: los 20 de
esta temporada se leen enteros (400 lecturas de zona, todas con su grado).
Los 60 de enero a abril traen otras 15 zonas con otros nombres y el lector
los rechaza: por eso compara identificador **y** nombre. Si cambian las
zonas otra vez, la web dirá que no se ha podido leer hasta que se actualicen
los polígonos.

**Qué zona es cada valle.** Ninguno es una sola zona. Los polígonos son los de
EAWS, la asociación europea de servicios de aludes (`eaws-regions`, CC0),
con los que se emite el boletín; copia en
`datos_internos/aludes_zonas_aragon.geojson`.
`construccion/travesia_aludes.py` cruza cada cima, itinerario y tramo con
ellos y guarda **todas** las zonas que toca, nunca una elegida:

| | Cimas | En una zona | En varias | Fuera | Zonas que tocan sus cimas |
|---|---|---|---|---|---|
| Valle de Tena | 122 | 76 | 31 | 15 | 03, 04, 05, 06, 07, 08, 09, 10 |
| Valle de Benasque | 37 | 20 | 17 | 0 | 14, 15, 17, 18, 19 |
| Valle del Aragón | 25 | 13 | 11 | 1 | 01, 02, 03, 04, 05, 06 |

- Cima: las zonas que contienen la cumbre o quedan a menos de 150 m
  (convención COTA: está en la divisoria) y aquellas donde cae algún punto de
  sus caras. Itinerario o tramo: las que pisa el trazado.
- Ejemplos: Anayet, 04 Canal Roya-Portalet; Castanesa, 19 Cerler-Castanesa;
  Tuca Blanca, 03 Aspe-Somport; Aneto, 17 y 18.
- Lo que cae en Francia o en un fondo de valle sin zona no se asigna a la
  vecina: la web dice que está fuera del boletín y que no hay grado.

**Qué enseña la web** (`web/mundo/aludes.js`): el grado más alto con número y
nombre, el reparto por altitud, la zona, la hora de emisión y la de validez.
Dos zonas con lecturas distintas son dos tarjetas. El grado sólo sale si el
boletín está en vigor en el momento de mirar; si la página sigue abierta
cuando caduca, se quita solo. Caducado, ausente o ilegible: lo dice, enlaza
los dos oficiales y no repite el grado viejo.

**Si falla**, `web/datos/aludes_aragon.json` lleva el error y ningún grado, y
la previsión sale igual (`actualiza.sh`). Nunca se conserva el boletín del
día anterior.

**Límites conocidos**:

- COTA se actualiza a las 05:10, 09:35, 11:40, 17:10 y 23:10 UTC. Entre las
  17:00, cuando caduca un boletín, y la actualización de las 18:10 de Madrid
  en invierno, la web dice «caducado» aunque el nuevo ya esté publicado. Las
  correcciones del día llegan en la actualización siguiente. Se quitaría
  leyéndolo en directo desde el navegador, como el del ICGC: el servidor lo
  permite (CORS abierto). No está hecho.
- Sin probar dentro de GitHub Actions: sólo en el Mac.

```bash
.venv/bin/python -m pipeline.boletin_aludes          # lee el boletín (o escribe «pendiente»)
COTA_TRAVESIA=tena .venv/bin/python -m construccion.travesia_aludes   # rehace las zonas, ~3 s
node --test tests/aludes.test.mjs                    # lo que dice la web en cada caso
.venv/bin/python -m unittest tests.test_boletin_aludes
```

## Andorra (Grandvalira, 2026-12-14)

Lo pidió Javier con la estación: «Crea grand valira como nueva estacion para
COTA con todo, hasta con la parte de Travesía». Mismas páginas y mismos
scripts, con `COTA_TRAVESIA=andorra` (`construccion/travesia_zona.py`). Con
Grandvalira elegida, o con `?estacion=grandvalira`, se carga Andorra; se abre
en el Pessons.

```bash
export COTA_TRAVESIA=andorra
.venv/bin/python -m construccion.travesia_zona       # MDT05 42,47–42,65 N / 1,50–1,80 E
.venv/bin/python -m construccion.travesia_osm
.venv/bin/python -m construccion.travesia_c2c
.venv/bin/python -m construccion.travesia            # ~2 min
.venv/bin/python -m construccion.travesia_teselas
.venv/bin/python -m construccion.travesia_refugios
.venv/bin/python -m construccion.travesia_grafo
```

Todo va a `web/datos/grandvalira/travesia/` (9,8 MB, 7,7 de teselas); las
entradas, a `datos_internos/andorra/`.

- **Lo que hay** (2026-12-14): 37 cimas con itinerario conocido (Pessons,
  Pic de l'Estanyó, Serrera, Font Negra, Juclar, Montmalús, Envalira…), 14
  itinerarios en el mapa (1 de OSM y 13 de camptocamp con trazado dentro
  del relieve, de 132 reseñas), 49 refugios de OSM (5 guardados, 39 libres,
  5 cabañas), y para Planifica 175 nudos, 32 tramos con trazado y 22
  salidas (Soldeu, Vall d'Incles, Ransol, Grau Roig, Pas de la Casa…).
- **Pocos itinerarios en OSM.** En Andorra casi nadie ha etiquetado
  `piste:type=skitour`: sale uno, frente a los 242 del Valle de Tena. El
  mapa vive de camptocamp.
- **El relieve.** El MDT05 del IGN cubre Andorra (medido frente a las cimas
  de OSM: mediana −2 m). Francia queda «sin dato» como en Tena, salvo la
  franja que el IGN trae junto a la frontera: el Rulhe da 2.783 m en el
  MDT05 y 2.785 en OSM.
- **Sin ortofoto.** El PNOA acaba en la frontera y en Andorra sale borroso:
  Travesía abre con la ortofoto apagada («no cubre Andorra») y Planifica con
  el mapa base del IGN, que sí dibuja Andorra
  (`datos.js → travesia.sinOrtofoto`).
- **Tiempo**: el punto COTA más cercano de Grandvalira, con su distancia.
  Las cimas del norte (Incles, Juclar, Rulhe) quedan a 6–8 km de la base de
  Soldeu, el punto más cercano.
- **Boletín de aludes**: lo publica el Servei Meteorològic d'Andorra
  (https://www.meteo.ad/es/estadonieve/general). COTA no lo lee: cada cima y
  cada ruta lo enlazan y dicen que sin leerlo no hay grado. Sin capa de
  zonas de aludes (la del ICGC no cubre Andorra).

## Valle del Aragón (Astún-Candanchú, 2026-12-14)

Lo pidió Javier: «haz el completo de webcams, plan del día y travesía para
astun candanchu». Mismas páginas y mismos scripts, con
`COTA_TRAVESIA=aragon` (`construccion/travesia_zona.py`). Con Astún-Candanchú
elegida, o con `?estacion=astun-candanchu`, se carga el Valle del Aragón; se
abre en la Tuca Blanca, encima de Candanchú.

```bash
export COTA_TRAVESIA=aragon
.venv/bin/python -m construccion.travesia_zona       # MDT05 42,64–42,84 N / 0,70–0,42 O
.venv/bin/python -m construccion.travesia_osm
.venv/bin/python -m construccion.travesia_c2c
.venv/bin/python -m construccion.travesia            # ~2 min
.venv/bin/python -m construccion.travesia_teselas
.venv/bin/python -m construccion.travesia_refugios
.venv/bin/python -m construccion.travesia_grafo
```

Todo va a `web/datos/astun-candanchu/travesia/` (8,9 MB, 6,9 de teselas);
las entradas, a `datos_internos/aragon/`.

- **La zona**: del valle de Aísa y el Bisaurín (oeste) a la Canal Roya
  (este, donde empieza la zona de Tena, que se solapa un poco); de Villanúa
  y Collarada (sur) al Somport. Francia, al norte, queda «sin dato».
- **Lo que hay** (2026-12-14): 25 cimas con itinerario conocido (Collarada,
  Bisaurín, Aspe, Anayet, Tuca Blanca, A Raca…), 92 itinerarios en el mapa
  (80 de OSM y 12 de camptocamp con trazado dentro del relieve, de 78
  reseñas), 38 refugios de OSM (9 guardados, 24 libres, 5 cabañas), y para
  Planifica 76 nudos, 12 tramos con trazado y 10 salidas.
- **Planifica, corto**: de las 10 salidas, la página ofrece las que tienen
  algún tramo trazado (Bois du Sansanet y la pista de Collarada, el
  2026-12-14). Desde Astún y Candanchú camptocamp no trae ningún tramo con
  trazado: Travesía las enseña como punto de partida, Planifica todavía no.
- **Boletín de aludes**: el del Pirineo aragonés, como en Tena.

## Valle de Benasque (Cerler) y Sierra Nevada (2026-12-14)

Javier: «completalas». Los mismos siete scripts con `COTA_TRAVESIA=benasque`
y `COTA_TRAVESIA=nevada` (`construccion/travesia_zona.py`).

- **Benasque**: del Posets (oeste) a la Maladeta y el Aneto (este), de
  Castejón de Sos a la frontera. 37 cimas (Aneto, Posets, Perdiguero,
  Castanesa…), 52 itinerarios (37 de OSM y 15 de camptocamp con trazado),
  47 refugios de OSM y, para Planifica, 101 nudos y 18 salidas. Se abre en
  el Pico de Castanesa, encima de Ampriu. Boletín: el del Pirineo aragonés,
  como en Tena. 12 MB en `web/datos/cerler/travesia/` (9 de teselas).
- **Sierra Nevada**: del Caballo (oeste) a la Alcazaba (este). Poca
  travesía cartografiada: 13 cimas (Mulhacén, Veleta, Caballo, Río Seco…),
  8 itinerarios (3 de OSM y 5 de camptocamp con trazado), 24 refugios y una
  sola salida en Planifica. Es lo que hay en OSM y camptocamp; no se
  completa a mano. Se abre en el Veleta. 6,7 MB en
  `web/datos/sierra-nevada/travesia/`.
- **Sin boletín de aludes oficial en Sierra Nevada.** AEMET sólo los emite
  para el Pirineo, Guadarrama, Picos de Europa y el Cordel (leído en
  aemet.es el 2026-12-14). La página lo dice (`boletin: 'ninguno'` en
  `web/mundo/travesia_zona.js`), recuerda que sin boletín no hay grado y
  enlaza la predicción de montaña de AEMET.
- **Pie de fuentes de Andorra**: hasta este día `travesia.json` de Andorra
  decía «AEMET, Pirineo aragonés»; ahora cada boletín tiene su texto
  (`construccion/travesia.py`) y Andorra cita el Servei Meteorològic.
