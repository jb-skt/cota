# COTA · Baqueira Beret

**La montaña, de un vistazo.** Aplicación meteorológica para esquiadores. La
pantalla de inicio es un **mini mundo**: toda la estación vista de frente, con
el tiempo dibujado sobre la propia montaña en vez de resumido en una lista de
números.

Todo el desarrollo sigue el **libro de marca COTA** (Brand Book Studio,
edición integrada 2026). Ver «Cumplimiento del libro de marca» más abajo.

![Mañana con inversión](capturas/mundo/inversion.png)

---

## Arrancar

Requisitos: Python 3.11+ y Node 18+.

```bash
python3 -m http.server 8420 --directory web
```

Y abrir <http://localhost:8420/>. No hay paso de compilación: el
frontend son módulos ES que el navegador carga tal cual.

Para regenerar los datos:

```bash
python3 -m venv .venv && .venv/bin/pip install numpy pillow certifi eccodes
.venv/bin/python dem_descarga.py     # MDT05 del IGN -> dem_cache/mosaico.npz
.venv/bin/python pistas_geojson.py   # pistas y remontes de OSM -> datos_internos/
.venv/bin/python osm_paisaje.py      # bosque y edificios de OSM
.venv/bin/python panorama.py         # proyección del panorama + ráster
.venv/bin/python relieve_render.py   # láminas de relieve por posición del sol
.venv/bin/python rutas_sol.py        # ladera y horizonte de cada pista (ruta del día)

# Previsión: motor COTA (GFS cada hora; IFS e ICON-EU cada 3 h)
.venv/bin/python -m cota.ingesta --modelos gfs_0p25 --pasos $(seq -s, 0 1 78)
.venv/bin/python -m cota.ingesta --modelos ifs_oper_0p25 --pasos $(seq -s, 0 3 78)
.venv/bin/python -m cota.ingesta --modelos icon_eu --minimo --pasos $(seq -s, 0 3 78)
.venv/bin/python export_prevision.py # consenso COTA por hora -> prevision.json
.venv/bin/python export_modelos.py   # qué dice cada modelo -> modelos.json
.venv/bin/python nieve.py --exportar # estado estimado de la nieve
```

Todo lo de la previsión lo hace un solo script, `./actualiza.sh`, y se
ejecuta solo: el workflow `.github/workflows/prevision.yml` lo lanza tres
veces al día (05:10, 11:40 y 17:10 UTC), comprueba el resultado
(`comprueba_publicacion.py`) y publica en Vercel. Si algo falla no publica, y
la web se queda con la última versión buena. Necesita el secreto
`VERCEL_TOKEN` en el repositorio.

`dem_descarga.py` y `pistas_geojson.py` sólo hacen falta la primera vez.
`panorama.py` hay que repetirlo si se cambian los parámetros de proyección; la
ingesta y los tres exportadores, cada vez que se quiera previsión fresca.

Pruebas (con el servidor levantado):

```bash
node ver_mundo.js
```

---

## Por qué el panorama se ve así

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

El relieve **no se pinta en el navegador**. `relieve_render.py` lo cuece una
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

## El motor meteorológico

### Una sola fuente de verdad

`mundo/meteo.js` normaliza los datos y deriva el estado. **Ese mismo objeto**
alimenta el dibujo y las fichas. No puede ocurrir que la ficha diga "niebla en
la base" y el valle salga despejado: leerían cosas distintas, y no las hay.
La prueba automática lo comprueba comparando el titular de cada ficha con el
del modelo.

### Capas

De atrás a delante:

1. **Cielo** — degradado según el momento del día y la nubosidad, sol o luna
   con su fase, nubosidad alta y media a la deriva.
2. **Relieve** — la lámina cocida que corresponde a la posición del sol.
3. **Cartografía** — SVG con perfiles, curvas de nivel, pistas, remontes y
   rótulos. No cambia nunca.
4. **Atmósfera** — sombra de nube sobre el terreno, banco de nube baja, niebla
   de valle y precipitación.

Las capas 2 y 3 sólo cambian al cambiar la hora o el escenario. En cada
fotograma se mueven dos lienzos y poco más.

**La niebla no es un relleno.** La primera versión pintaba de blanco todo lo
que quedaba por debajo del techo estimado: un muro que tapaba la montaña
entera. Ahora es un banco de nubes apoyado en la línea de altitud real, con el
relieve visible entre los borrones y un velo tenue por debajo. El tope de
opacidad es 0,72, no 1.

### Reglas de coherencia

Impiden las situaciones imposibles que pedía el encargo:

- Si precipita en un sector, su cielo no puede estar despejado.
- **El techo de la capa de nube no puede superar la cota más baja que el propio
  dato declara fuera de la nube.** Si a 2.037 m hay 20 km de visibilidad, la
  niebla no llega a 2.037 m. Sin esta regla el mapa tapaba cumbres que la ficha
  de al lado daba despejadas.
- La capa de valle tiene entre 130 y 500 m de potencia, no 900: con 900 la
  niebla llegaba a las cumbres y se comía la estación entera incluso en el
  escenario de inversión, que es justo el que debe dejar las cimas al sol.
- De noche no hay componente solar directa, por alta que esté la luna.
- No se dibuja nieve donde la cota de nieve dice lluvia.

### Derivaciones, y su incertidumbre

| Magnitud | Cómo se obtiene | Categoría |
|---|---|---|
| Base de la nube | Espy: 125 m por grado de diferencia entre temperatura y punto de rocío | **estimado** |
| Cota de nieve | Nivel de congelación − 200 m | **estimado** |
| Dentro de la nube | Base estimada por debajo de la cota **o** visibilidad < 1.200 m | **estimado** |
| Posición del sol y la luna | NOAA (sol) y Meeus abreviado (luna) | calculado |
| Posición del astro en pantalla | Azimut real mapeado sobre el eje de la panorámica | **aproximado** — en una proyección paralela no existe una posición exacta |

---

## De dónde salen los datos

### Geografía · real y verificada

- **Relieve**: Instituto Geográfico Nacional, **MDT05** (5 m), servicio WCS
  INSPIRE. Mosaico de 3552 × 3552 px, 1.225–2.828 m.
- **Pistas y remontes**: OpenStreetMap (ODbL). 234 pistas y 36 remontes; al
  panorama llegan 187 y 28 (se descartan los que caen fuera del encuadre y las
  cintas de la guardería, de menos de 18 px).
- **Cimas**: coordenadas de OSM/Nominatim, altitudes del MDT05. Tuc de Vacivèr
  2.644 m, Tuc de la Llança 2.658 m, Pic de Rosari de Baciver 2.616 m.

### Meteorología · previsión, no observación · motor COTA

Toda la meteorología de la portada sale del **motor COTA** (`cota/`), no de
terceros. `export_prevision.py` lee las últimas pasadas de **GFS** (NOAA),
**IFS** (ECMWF) e **ICON-EU** (DWD) en **12 puntos reales**: cuatro sectores ×
tres cotas, cada una una estación de remonte con su altitud del MDT05.

- **Temperatura**: cada modelo se baja a la cota real con su propio perfil
  vertical (`cota/descenso.py`, validado contra 637 observaciones de la XEMA)
  y COTA toma la mediana (`cota/consenso.py`).
- **Precipitación y su fase**: mediana de los modelos; la fase sale de la
  temperatura EN LA COTA (lluvia desde +1,5 °C, medido; nieve hasta +0,5 °C,
  convención). Nieve en cm: estimación 10:1.
- **Viento, rachas y nubosidad**: mediana de los modelos en su celda.
- **Visibilidad**: mediana en escala logarítmica de GFS e ICON-EU (el IFS
  abierto no la publica).
- **Isocero**: el del propio modelo (GFS e ICON-EU).
- **Eje horario**: GFS cada hora; IFS e ICON-EU cada 3 h, interpolados en el
  tiempo entre pasos publicados. Precipitación y rachas no se interpolan: valen
  para todo su intervalo.

El estado estimado de la nieve (`nieve.py --exportar`) usa la misma previsión.

Atribución: NOAA/NCEP (GFS) · ECMWF (IFS, CC BY 4.0) · Deutscher Wetterdienst
(ICON-EU, CC BY 4.0). Valores modificados por COTA.

### Estado de pistas y remontes · NO disponible

**Los totales son reales** (OpenStreetMap). **Lo abierto no.** Baqueira no
publica una API abierta y no se ha hecho scraping de su web sin permiso. El
adaptador (`operativaReal` en `mundo/datos.js`) declara `no_disponible` en vez
de inventar un número, y la interfaz muestra "—" y "Sin parte".

Para producción hace falta una de estas dos cosas: un acuerdo con la estación
para usar su feed, o confirmar que sus condiciones de uso permiten leer el
parte público de forma automática.

### Escenarios de demostración y editor

Once presets, todos marcados **SIMULADO** en pantalla: despejado, parcialmente
nuboso, cubierto, niebla baja, niebla densa, lluvia, nevada localizada,
temporal, atardecer, noche despejada y noche con nevada.

Pero el motor **no depende de un conjunto cerrado de presets**. Debajo hay un
modelo paramétrico: cada sector tiene sus perillas (cielo, niebla, base de la
nube, precipitación y tipo, viento, temperatura en la base, nivel de
congelación) y de ahí se derivan las tres cotas con temperatura por gradiente,
niebla que vive abajo y precipitación sólida o líquida según la cota de nieve.

El botón **Combinar condiciones** abre el editor, que mueve esas mismas
perillas por sector o para todos a la vez. Se puede montar una nevada sólo en
Baciver dejando Beret despejado, o poner niebla sólo en la base de Baqueira.
Los presets no son más que conjuntos de perillas con nombre.

Todo usa las **cotas reales** de la estación; lo inventado son los valores del
tiempo, y pasa por el mismo motor que la previsión: no hay dos visualizadores.

---

## Estructura

```
cota/                  motor COTA: conectores, ingesta, descenso, consenso
export_prevision.py    consenso COTA por hora en las 12 cotas -> prevision.json
export_modelos.py      qué dice cada modelo y qué dice COTA -> modelos.json
panorama.py            proyección del relieve y la geometría -> panorama.json + PNG
rutas_sol.py           ladera y horizonte de cada pista y grafo pistas-remontes -> pistas_sol.json
nieve.py / solar.py    modelo de nieve y de sol/sombra
ver_mundo.js           pruebas visuales y funcionales

web/index.html         la portada (la única página)
web/modelos.js/.css    capítulo «Modelos»
web/mundo/
  datos.js             adquisición: previsión, escenarios, operativa
  meteo.js             normalización, derivaciones y reglas de coherencia
  prevision.js         el día en la estación y la previsión por cota
  ruta.js              el plan del día por toda la estación (sol, viento, grafo)
  panorama.js          SVG del terreno y lectura del ráster de superficie
  cielo.js             motor visual por capas
  ui.js                fichas, resúmenes, panel y pistas
  main.js              estado de la aplicación
web/datos/             sólo lo que carga el navegador
datos_internos/        entradas de construcción (no se publican)
```

---

## Informe de pruebas

`node ver_mundo.js` abre la portada de verdad, recorre los seis estados,
comprueba invariantes, mide el ritmo de la animación y deja capturas en
`capturas/mundo/`.

Qué comprueba:

1. **Geografía** — Beret el primero por la izquierda, Bonaigua el último;
   proyección paralela; altitudes de las cimas.
2. **Relieve** — que el terreno ocupe el lienzo y que tenga contraste real
   (más de 55 niveles entre percentiles 10 y 90, medido con luz de día).
3. **Coherencia** — que la capa de nube no tape una cota que el dato da
   despejada; que no haya lluvia por encima de la cota de nieve; que de noche
   no haya sol; que el titular de cada ficha coincida con el del modelo.
4. **Escenarios del encargo** — que la inversión deje cumbres al sol con la
   base en niebla, y que la nevada localizada no se derrame sobre toda la
   estación.
5. **Rendimiento** — coste de dibujo por fotograma y ritmo de refresco.
6. **Panel de sector** — que se abra sin cambiar de página y que Escape lo
   cierre.
7. **Transición diaria** — nueve horas del día con la misma meteorología,
   comprobando que la silueta de la montaña no cambia. Los fotogramas quedan
   en `capturas/mundo/transicion/`.
8. **Móvil** — modo de recorrido horizontal y ausencia de desbordamiento.
9. **Consola** — cero errores.

Resultado actual: **0 fallos**.

### Limitaciones conocidas

- **El ritmo real de la animación está sin confirmar.** Lo medido: el dibujo
  propio cuesta **0,62 ms por fotograma** en el estado más cargado (temporal,
  190 partículas, dos lienzos de 1008 × 475), o sea que cabe veinte veces en
  un fotograma de 33 ms. El ritmo que entrega el navegador de pruebas oscila
  entre 3,6 y 60 fps según la carga de la máquina, porque renderiza por
  software sin GPU: ese número no es atribuible al código. Falta medirlo en
  hardware con GPU, que es la única medida que vale.
- La asignación de cada remonte y cada pista a un sector es por **ancla más
  próxima**: OSM no trae el sector. Hay casos de frontera (el TSD Jesús Serra
  queda en Baciver cuando su base está en el lado de Baqueira).
- El primer plano del panorama es el fondo del valle de Aran, fuera del
  dominio esquiable: ocupa espacio sin aportar.
- No hay datos de afluencia.
- La previsión se regenera a mano (ingesta + exportadores). En producción hay
  que programarlo.
- **No hay vídeo de las transiciones**, que era uno de los entregables. En su
  lugar queda la secuencia de fotogramas de `capturas/mundo/transicion/` y su
  hoja de contactos; montarlos en vídeo es un paso que no he dado.
- La nieve de las láminas es fija por encima de 1.500 m: es la cara invernal
  de la estación. La cota de nieve estimada por el modelo se usa en las fichas
  y en la precipitación, pero no repinta el manto de la lámina.

---

## Cumplimiento del libro de marca

| Capítulo | Qué dice | Dónde está aplicado |
|---|---|---|
| 02 · Logotipo | Símbolo de **cinco líneas** que recuerdan curvas de nivel; sin degradados ni sombras | SVG en la cabecera de `index.html` |
| 03 · Color | Marino `#10243A`, azul señal `#1B6EF3`, hielo `#EDF4F8`, acero `#587083`, piedra `#37465B`, niebla `#C4D2DD` | tokens en `mundo/mundo.css`; no hay ningún color fuera del libro |
| 03 · Estado | Verde `#22C55E`, alerta `#F59E0B`, riesgo `#EF4444`, sin datos `#9BAABB`; **nunca sólo color** | pastillas con símbolo y palabra en `mundo/ui.js` |
| 04 · Tipografía | Barlow Light para display, Instrument Sans para datos e interfaz | `--fuente-titulo` / `--fuente-datos` |
| 06 · Pistas | Verde `#18A45B`, azul `#2672E8`, roja `#DC3E4C`, negra `#152A3E`. En el mini mundo van **en gris de bajo contraste**; el color aparece al activar la capa «Pistas» | `data-pistas="gris" \| "color"` sobre el SVG |
| 07 · Itinerarios | Ámbar `#D78E23` discontinuo | pistas con dificultad `freeride` |
| 08 · Remontes | Aéreo con línea continua y apoyos; arrastre con **línea discontinua**; el tipo no cambia por su estado | `data-arrastre` según el subtipo de OSM |
| 10 · Cartografía | Relieve, infraestructura y toponimia con jerarquías independientes; etiquetas subordinadas al relieve | capas 2, 3 y 4 del motor visual |
| 11 · Meteorología | Un mismo paisaje con múltiples atmósferas, principio de los fondos dinámicos de macOS; sol en cumbres con niebla en el valle | láminas de luz + capas atmosféricas |
| 11 · Datos | Etiquetar observación, previsión, estimación o demo, con fuente y hora | píldora de estado y categorías en `mundo/datos.js` |
| 12 · Atmósferas | 14 estados de referencia y un laboratorio para combinarlos | 14 presets + editor «Combinar condiciones» |

Lo que **no** cumple todavía, y conviene tenerlo escrito:

- Los **61 iconos SVG** del libro no están integrados: la portada usa iconos
  propios dibujados a mano para el tiempo y las métricas. Hay que sustituirlos
  por los del libro.
- La **proporción cromática** orientativa (54 % hielo, 26 % marino, 14 % acero)
  no se ha medido sobre la portada.
- La **escala tipográfica** por tokens (Display XL, H1, H2, Metric XL, Body,
  Label) está aplicada de forma aproximada con `clamp()`, no como tokens
  nombrados.

## Atribuciones y licencias

- **Relieve**: © Instituto Geográfico Nacional de España, MDT05. CC BY 4.0.
- **Pistas, remontes y topónimos**: © colaboradores de OpenStreetMap, ODbL.
- **Meteorología**: motor COTA sobre NOAA/NCEP (GFS), ECMWF (IFS, CC BY 4.0)
  y Deutscher Wetterdienst (ICON-EU, CC BY 4.0). Valores modificados por COTA.
- **Observación para la calibración**: Meteocat, XEMA, datos abiertos.

Las fuentes aparecen visibles en el pie de la propia portada, no sólo aquí.

Este prototipo no sustituye al parte oficial de la estación ni a un boletín de
aludes.
