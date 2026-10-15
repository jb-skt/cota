# Meteo para esquiadores — contexto del proyecto

Aplicación meteorológica especializada en esquí: muestra el tiempo observado y previsto
**por zonas dentro de una estación**, combinando observaciones y previsiones, con un
visualizador 3D de la estación más adelante.

Idioma de trabajo: español.

## Requisitos de Javier (decididos por él)
- Reunir datos de estaciones meteorológicas de las estaciones de esquí y sus webs.
- Mostrar condiciones actuales y previstas desglosadas por zonas de cada estación.
- Combinar observaciones y previsiones para estimar condiciones por zona
  (enfoque meteorológico o probabilístico, aún sin elegir).
- Visualizador 3D de la estación con las condiciones sobre la montaña.
- **Estación inicial: Baqueira Beret.**
- Primer paso de desarrollo: previsiones (hecho, ver abajo). Ya ha solicitado la clave
  de la API de Meteocat (pendiente de recibir).
- **Componente social tipo Waze**: los usuarios reportan condiciones reales por zona
  (despejado, nublado, nevando, nieve blanda/dura, etc.), igual que los reportes de
  tráfico en Waze. Combinar con la previsión del modelo.
- **Sombras solares (shadowmap.org)**: usar datos de sombra del sol —no son estáticas,
  cambian cada día del año; de momento extraer solo las de invierno— para estimar si la
  nieve de una zona está más blanda/derretida o en mejor estado según si ha dado el sol.
- Primera pantalla: por zona de estación y cota, tiempo aproximado + visibilidad
  reportada. Pedido explícitamente "sin mucha complejidad" para la v1; los dos puntos
  de arriba (social, sombras) se construyen después, por iteraciones.
- **Mapa vectorial interactivo** (2026-10-11): la estación en formato vectorial, con
  las líneas reales de pistas/remontes, zoom y desplazamiento (dedos en móvil, ratón en
  escritorio). Corrección explícita de Javier: **no** colorear por temperatura — quiere
  that las tarjetas de condiciones se vean tal cual (como en la vista de pestañas), pero
  situadas sobre el mapa real y navegables con zoom/pan.
- **Viento y visibilidad "en cristiano"**: no basta con mostrar "7 km/h" o un % de
  nubosidad — hay que traducir eso a algo que un esquiador entienda: ¿es un viento normal
  para esquiar o es ventisca / hay que evitar los remontes? ¿la visibilidad es
  alta/media/baja? **Importante**: Baqueira publica su propio parte de apertura
  (viento/visibilidad por zona) continuamente cuando la estación está operativa — hay que
  usarlo para contrastar ("hacerle challenge") nuestras categorías contra la realidad
  reportada, no solo inventar umbrales a ciegas.

## Encargo en curso: modelo de datos por zonas (2026-10-12)

Javier pide aparcar temporalmente la visualización y profundizar en la parte
técnica. Requisitos tal como los planteó:

- **Datos lo más sólidos posible**, de fuentes fiables.
- **Ponderar todas las estaciones cercanas y todos los modelos meteorológicos
  disponibles** (no quedarse con uno solo): ensemble/blending con pesos.
- **Usar fuentes locales**: menciona explícitamente **MeteoAran** en Baqueira.
- **Predicción lo más granular posible a la zona concreta** que se está
  mirando, no a la estación entera.
- **Tener en cuenta picos, sombras e incidencia de luz solar** para ajustar
  las proyecciones (ya teníamos apuntado lo de shadowmap.org; ahora además
  tenemos el MDT05, con el que se pueden calcular sombras y radiación
  nosotros mismos).
- Puede usar **datos históricos** para iterar y probar.

**La decisión que toma el esquiador, y que es la que manda**: *qué zona
priorizo hoy*, porque la app le dice dónde estará mejor o peor la nieve, dónde
hay más o menos sol, y dónde hay mejor o peor visibilidad. Todo el modelo debe
ordenarse alrededor de esa pregunta, no alrededor de las variables sueltas.

## Propuestas de Claude (no decididas todavía, se pueden cambiar)
- Zonas = sector × cota. Sectores: Baqueira, Beret, Bonaigua; tres cotas por sector.
  Bonaigua es vertiente sur y se comporta distinto que Baqueira/Beret.
- Variables: temperatura, viento (velocidad, rachas, dirección), precipitación con fase
  (nieve/aguanieve/lluvia) y nieve estimada, nubosidad/visibilidad.
- Horizonte: próximas 48 h por horas.
- "Modelo" inicial: previsión de rejilla bajada a cota con gradiente térmico +
  corrección de sesgo usando observaciones de Meteocat. Modelo propio solo si esto no basta.
- Visualizador 3D después de la primera versión.
- Marcar siempre qué es dato medido, qué es dato del modelo y qué es estimación propia,
  y mostrar la antigüedad del dato.
- Reportes sociales: un reporte por usuario con zona+cota, tipo (cielo: despejado/
  nuboso/niebla; precipitación: nieve/aguanieve/lluvia/nada; estado de la nieve: dura/
  blanda/polvo/transformada/hielo), marca de tiempo y antigüedad visible (como Waze, el
  reporte "caduca" o pierde peso con el tiempo). Mostrarlo junto a la previsión, no en
  vez de ella.
- Sombras solares: para cada zona, horas de sol/sombra en días de invierno (según
  orientación y pendiente del terreno) desde shadowmap.org. Usarlo como variable extra
  de entrada (junto a temperatura, nubosidad y tiempo transcurrido desde la última
  nevada) para estimar estado de la nieve — no sustituye a los reportes de usuarios,
  los complementa cuando no hay reportes recientes.

## Fuentes investigadas
| Uso | Fuente | Notas |
|---|---|---|
| Previsión | Open-Meteo, `models=meteofrance_seamless` (AROME HD ~1,5 km + ARPEGE) | Sin clave. Hasta ~4,5 días. `elevation=nan` devuelve la altitud de la celda sin downscaling. |
| Previsión (bruta, futuro) | Météo-France AROME en GRIB2 (data.gouv.fr) | 1,3/2,5 km, hasta 36–42 h, Licence Ouverte. |
| Observaciones | Meteocat API XEMA (`apidocs.meteocat.gencat.cat`) | Requiere clave (plan gratuito "Accés ciutadà i administració"; hay plan profesional). Datos semihorarios. |
| Estaciones XEMA cercanas | Port de la Bonaigua **Z1** (2.266 m), Sasseuva **Z6** (2.226 m, Val d'Aran), Lac Redon **VS** (2.236 m), Certascan **Z5** | Cubiertas por convenio de seguimiento invernal con el Conselh Generau d'Aran. Bonaigua está prácticamente en el sector Bonaigua. |
| Terreno 3D | ICGC Modelo de elevaciones 2×2 m (LiDAR) | CC BY 4.0. |
| Pistas y remontes | OpenSkiMap (GeoJSON) / OpenStreetMap | ODbL. |
| Datos propios de Baqueira | baqueira.es | No verificado: su web bloquea acceso automático y no se encontró API. Tiene webcams (1500, Cara Nord, 1800, Beret 1860, Orri, Bonaigua). |
| Sombras solares | shadowmap.org | Pendiente de investigar: si tiene API/descarga o solo visor web; cómo pedir un día concreto de invierno por zona. |
| Visibilidad | Open-Meteo `hourly=visibility` | **Probado (2026-10-11): devuelve `null` para `meteofrance_seamless`.** No sirve; seguimos con nubosidad como proxy hasta tener otra fuente (parte de Baqueira, Meteocat, o METAR del aeropuerto más cercano). |
| Parte de apertura de Baqueira (viento/visibilidad por remonte y pista) | baqueira.es | Para contrastar nuestras categorías de viento/visibilidad. Mismo problema que antes: su web bloquea acceso automático, sin API conocida — pendiente de investigar cómo obtenerlo (¿scraping con navegador, buscar si lo republica alguien, contacto directo?). |

Datos de la estación: cota 1.500 m a 2.610 m (Cap de Baciver).

### Pendiente de comprobar
- **Licencia de Meteocat para uso comercial**: PARCIALMENTE RESUELTO el
  2026-10-14. El conjunto de la XEMA en el portal de datos abiertos
  (`nzvn-apee`) remite a la «Llicència oberta d'ús d'informació - Catalunya»,
  cuyo texto literal autoriza reutilización, distribución, comunicación
  pública y **obras derivadas**, «per a tot el món i sense cap limitació
  temporal». Condiciones: citar «Generalitat de Catalunya. Departament de
  Territori, Habitatge i Transició Ecològica», **informar de la fecha de
  última actualización**, y no alterar ni desnaturalizar el contenido.
  Registrado en `cota/registro.py` como `meteocat`, estado APROBADA, con el
  texto literal como evidencia. **Lo que sigue pendiente**: la licencia no
  excluye el uso comercial pero tampoco lo dice de forma literal, al revés
  que ECMWF («commercially») o AEMET («fines comerciales»). Para validación
  interna está fuera de duda; antes de **republicar** la observación en el
  producto hay que confirmarlo por escrito con Meteocat.
- Qué cotas, variables y formato publica Baqueira en su web (revisar a mano).
- Afinar zonas con la geometría de las **pistas** (ver "Afinado de zonas" abajo; los
  remontes ya se usaron, las pistas quedaron pendientes por caída del servidor Overpass).

## Afinado de zonas con datos abiertos (2026-10-11)

Mientras llega la clave de Meteocat, se ha afinado la posición de los 3 sectores usando
datos de OpenStreetMap / OpenSkiMap (licencia ODbL) en vez de las coordenadas a ojo
iniciales.

- **Fuente**: relación de OSM "Estació d'Esquí Baqueira-Beret" (id `2924735`). Dentro de
  su entorno hay 235 vías de pista (`piste:type=*`) y 36 vías de remonte
  (`aerialway=*`). Consultado vía Overpass API (`overpass-api.de`); el servidor público
  está a veces saturado ("too busy"), reintentar más tarde si falla.
- **Método**: se descargaron los 36 remontes con geometría completa. Cada remonte se
  asignó al sector (Baqueira/Beret/Bonaigua) cuyo punto provisional original quedaba más
  cerca de su punto medio, y se recalculó el centro de cada sector como el centroide de
  las estaciones base+cima de sus remontes (3 iteraciones, estilo k-means). Las pistas
  (235 vías) no se pudieron descargar en esta sesión por sobrecarga del servidor —
  siguiente paso natural para refinar más.
- **Resultado** (coordenadas ya aplicadas en `SECTORES` del script):

  | Sector   | Punto anterior   | Punto afinado (centroide remontes) | Remontes usados | Rango real de altitud de estaciones |
  |----------|------------------|-------------------------------------|------------------|--------------------------------------|
  | Baqueira | 42.690, 0.935    | 42.6977, 0.9492                     | 15               | 1475–2459 m |
  | Beret    | 42.722, 0.955    | 42.7230, 0.9712                     | 13               | 1836–2591 m |
  | Bonaigua | 42.662, 1.000    | 42.6738, 0.9806                     | 8                | 1907–2529 m |

  Las `cotas` propuestas por Claude (1500/1800/2500, 1850/2100/2600, 2000/2200/2450) no
  se han tocado: coinciden razonablemente con estos rangos reales, salvo el límite
  inferior de Bonaigua (2000 m propuesto vs. 1907 m real en el remonte más bajo) —
  revisar si se quiere bajar a ~1950 m.
- **Validación de altitud independiente**: la API de elevación de Open-Meteo (MDT
  Copernicus) confirma que los puntos de sector caen dentro del rango esperado de cota,
  sin usar el MDT de ICGC todavía (más preciso pero requiere procesar ráster).
- **Riesgo conocido del método**: la asignación remonte→sector es geográfica (vecino más
  cercano), no semántica; un remonte "frontera" como Jorge Jordana podría estar en el
  sector equivocado. Al afinar con pistas conviene revisar visualmente en un mapa.

## Identidad visual — DIRECCIÓN ACTUAL: "COTAN / Alpine Technical" (2026-10-12)

**Esto sustituye a la paleta anterior.** Javier trajo un prototipo propio
(`~/Downloads/cotan_alpine_technical_v2.html`) y pidió implantarlo *tal cual*:
"mismo branding, mismos colores, mismo todo", para perfeccionarlo después. Ya
está instalado como `web/index.html` sin modificar nada de su diseño.

- **Marca**: COTAN · "Alpine Weather Intelligence" (logo: cumbre + isobaras).
  Nombre de trabajo; el propio prototipo dice que registro y dominio están sin
  validar. El nombre anterior ("MeteoSki") queda aparcado.
- **Paleta**: `--ink:#0A1D30` (navy), `--blue:#176CE9` (signal), `--cyan:#3CBEEB`
  (ice), `--amber:#FDB546` (alert), `--mist:#EDF4F8` (snow), `--red:#E86757`
  (risk), `--green:#1B937F`. Azul para exploración, cian para meteorología,
  ámbar para avisos, rojo para condiciones adversas.
- **Tipografía**: sans del sistema para navegación y lectura; monoespaciada
  (`Consolas`/`SFMono`) para medidas, horas, cotas y registros de modelo.
- **Lenguaje visual**: relieve, isolíneas, retículas, cotas, diagramas de
  viento. Evitar iconos meteorológicos genéricos como único elemento de marca.

**Al tocar esta UI, no improvisar diseño**: Javier ya rechazó dos propuestas
mías de mapa y dio esta referencia explícita. Cualquier cambio visual se
discute antes.

### Paleta anterior (2026-10-11, superada — solo la usa `web/v1-tarjetas.html`)

Javier dio una paleta de 5 colores, aplicada en `web/style.css`
(variables CSS en `:root`):

| Token CSS | Hex | Uso |
|---|---|---|
| `--ink` | `#260d33` | texto principal |
| `--navy` | `#003f69` | acento fuerte (subrayado de pestaña activa) |
| `--teal` | `#106b87` | acento primario (iconos, enlaces, extremo frío de temperatura) |
| `--teal-light` | `#157a8c` | hover / acento secundario |
| `--taupe` | `#b3aca4` | fondo de página |

El resto de variables (`--snow-deep`, `--ink-soft`, `--ink-faint`, `--cold-soft`,
`--card-line`, `--warm`, `--future-bg`...) son tintes/mezclas derivados de esos 5
tonos, no colores inventados sueltos — mirar el comentario al principio de
`style.css`. Nota: la paleta no trae ningún color cálido saturado (nada parecido al
ámbar/naranja de la v1 anterior); `--warm` es el taupe oscurecido hacia tierra
(`#8f7e68`), así que el degradado frío→cálido de la temperatura (`colorTemp()` en
`app.js`) queda bastante sutil — es una limitación de la paleta, no un bug. Si
Javier quiere más contraste ahí, hace falta que añada un tono cálido a la paleta.

## Mapa 3D con relieve real (2026-10-12)

La pantalla "Mapas" del prototipo COTAN ya **no** usa el relieve dibujado a
mano: ahora renderiza el terreno real de Baqueira Beret con MapLibre GL JS
sobre el **MDT05 del IGN** (5 m), con curvas de nivel calculadas de ese mismo
modelo y capas meteorológicas reales encima. Todo el detalle (fuentes,
licencias, validación geográfica, cómo ejecutarlo y qué sigue siendo demo)
está en **`MAPA_3D.md`** — leerlo antes de tocar nada de esto.

Resumen rápido:
- `dem_descarga.py` → `dem_tiles.py` → `dem_lugares.py` → `meteo_rejilla.py`
  generan todo lo que consume la app en `web/tiles/` y `web/datos/`.
- `web/mapa3d.js` + `web/mapa3d.css` son el motor y la pantalla; sustituyen a
  las antiguas `screenMap()` y `contourMap()` del HTML.
- `node verifica_mapa.js` lo comprueba de verdad en un navegador (12
  comprobaciones) y deja capturas en `capturas/`.
- **El mapa no puede publicarse como Artifact** (la política de contenido del
  visor bloquea las teselas). Es local.
- Las otras seis pantallas siguen con datos sintéticos, intactas.

### Cosas aprendidas que conviene no repetir
- **Prettier 3.3.3 corrompe este HTML**: convierte `${[2,1,0].map(...)}` en
  `${[0].map(...)}`, borrando elementos del array (reproducido en aislado). No
  usarlo sobre `web/index.html`.
- El panel del navegador integrado, cuando está oculto, no ejecuta
  `requestAnimationFrame`, así que **MapLibre nunca llega a cargar ahí**. No es
  un bug del código: verificar con Playwright.
- Open-Meteo rate-limitea en serio (429/503) si se piden miles de puntos
  seguidos; por eso hay cachés en disco (`elev_cache.json`, `dem_cache/`).
- El servidor público de Overpass falla con mucha frecuencia; el espejo
  `maps.mail.ru/osm/tools/overpass/api/interpreter` ha funcionado cuando el
  principal no.

## Modelo de datos: lo conseguido hasta ahora (2026-10-12)

### Observaciones reales sin clave de API
**La red XEMA de Meteocat está publicada entera en el portal de datos abiertos
de la Generalitat (Socrata), sin clave.** No hace falta esperar a la clave de
la API de Meteocat para tener observación real.
- Estaciones: `analisi.transparenciacatalunya.cat/resource/yqwd-vj5e.json`
- Medidas: `.../nzvn-apee.json` · Variables: `.../4fb2-n3yi.json`
- 8 estaciones útiles alrededor de Baqueira, de 1.002 a 2.519 m. La clave es
  **Z1 Bonaigua (2.262 m)**, dentro de nuestra área.
- Variables: temperatura, humedad, precipitación, **irradiancia solar global**,
  **espesor de nieve en el suelo**, viento y rachas.
- **Histórico desde 2009**, resolución semihoraria. `obs_xema.py` lo descarga
  y cachea en `obs_cache/`.

Avisos de uso aprendidos a base de fallos:
- `codi_variable` es columna de **texto**: en SoQL hay que entrecomillar
  (`in('32','38')`), si no da 400.
- Páginas de 50.000 registros hacen que el servidor agote el tiempo; 15.000 va.
- **Cada estación mide el viento a una altura distinta**: Espot y Lac Redon a
  10 m; Bonaigua, Certascan, Sasseuva, Bonabé y Vielha-Elipòrt a 6 m. Si solo
  se piden las variables de 10 m, el viento sale vacío en 6 de 8 estaciones.
  Hay que traer 2, 6 y 10 m y normalizar.
- Las marcas de tiempo están en **UTC** (comprobado ajustando el ciclo diario
  de irradiancia, no supuesto).
- El sensor de espesor de nieve da ruido con poca nieve (saltos de 0 a 6 cm en
  octubre): hay que filtrarlo.
- `CU Vielha` no devuelve datos en 2026; usar `YN Vielha - Elipòrt`.

### MeteoAran: descartado como fuente
No es una red de estaciones, es un servicio de previsión privado (app y redes),
sin datos abiertos. La fuente local real es XEMA + la red del Conselh Generau
d'Aran (que la web de Baqueira cita entre sus fuentes, pendiente de investigar
cómo se accede).

### Modelo de sol y sombra (`solar.py`)
Calculado sobre el MDT05 que ya teníamos, sin depender de ninguna API:
posición solar (NOAA), pendiente y orientación de cada zona, **horizonte real
por lanzamiento de rayos en 72 direcciones** (distingue sombra propia de sombra
proyectada por los picos) y radiación directa + difusa en la ladera.

**Validado contra la irradiancia real de Bonaigua** (febrero 2026, 12 días
despejados): r = 0,92. La transparencia atmosférica se **calibró con esos
datos** (0,76 en vez del 0,70 de manual, coherente con aire limpio a 2.262 m),
bajando el sesgo de −52 a −17 W/m².

Limitación conocida: subestima la luz difusa del amanecer, así que da la
"primera luz" unos 40 min tarde. Para el estado de la nieve da igual (manda la
radiación directa del día), pero no usarlo para decir a qué hora amanece.

`solar.py --exportar` genera `web/datos/solar_zonas.json` con pendiente,
orientación, cielo visible, horizonte y horas de sol por zona. Ejemplo de lo
que ya diferencia: Baqueira 1800 mira al **norte** (13°) y el Pic de Rosari al
**sur** (22°) — esa es justo la diferencia que decide dónde aguanta el polvo.

## Ponderación de modelos: resultados medidos (2026-10-12)

`modelos.py` compara lo que **cada modelo predijo** (archivo de previsiones de
Open-Meteo, sin clave) contra lo que **midieron los sensores XEMA**, en el
invierno 2026 (enero–marzo, ~15.100 horas, 7 estaciones de 1.029 a 2.519 m).
9 modelos: ICON, Météo-France, ECMWF, GFS, UKMO, GEM, JMA, KNMI, MET Norway.

### Lo que dicen los datos (no opiniones)

| Variable | Mejor modelo solo | RMSE | Mezcla óptima | Ganancia |
|---|---|---|---|---|
| Temperatura | **ICON** | 1,72 °C | 1,54 °C | +10,4 % |
| Viento | ICON | 1,95 m/s | 1,79 m/s | +8,1 % |
| Rachas | **Météo-France** | 3,82 m/s | 3,36 m/s | +12,1 % |
| Precipitación | **Météo-France** | 0,47 mm/h | 0,40 mm/h | +13,5 % |
| Radiación | ICON | 85,7 W/m² | 79,7 W/m² | +7,0 % |

Pesos óptimos por variable (los que no aparecen quedan a cero):
- Temperatura: ICON 50 %, Météo-France 28 %, KNMI 22 %
- Rachas: Météo-France 32 %, KNMI 20 %, GFS 17 %, GEM 16 %, ICON 12 %
- Precipitación: Météo-France 42 %, UKMO 13 %, GEM 12 %, JMA 10 %, …
- Radiación: UKMO 30 %, GFS 27 %, GEM 19 %, KNMI 13 %, ICON 10 %

### Consecuencias para la app

1. **Estábamos usando el modelo equivocado para temperatura.**
   `baqueira_prevision.py` usa solo `meteofrance_seamless`; los datos dicen que
   ICON es mejor (1,72 vs 1,89 °C) y que lo óptimo es mezclar.
2. **Météo-France sí manda en precipitación y rachas** (AROME a 1,5 km), pero
   es el **peor en radiación** (RMSE 114 vs 88, sesgo +35 W/m²). No hay un
   "mejor modelo": hay un mejor modelo *por variable*.
3. **Corregir el sesgo por estación gana mucho y es gratis**: casi todos los
   modelos tienen sesgo frío en altura (UKMO −2,96 °C). Corregido, UKMO pasa
   de 5,35 a 4,21 de RMSE. Hay que aplicarlo siempre.
4. **Ponderar por 1/error² no sirve**: da por supuesto que los modelos se
   equivocan de forma independiente, y no lo hacen. Con esos pesos la mezcla
   era *peor* que el mejor modelo solo (−7,9 % en temperatura). Los pesos hay
   que ajustarlos por mínimos cuadrados (es lo que hace `pesos_optimos()`).

Resultados en `web/datos/pesos_modelos.json`. Cachés en `modelos_cache/`.

## La app, sin andamiaje (2026-10-12)

Javier pidió quitar **todo** lo que no fuera la aplicación: el prototipo venía
envuelto en una presentación de "design lab" (masthead, rail de marca con la
ficha del proyecto, maqueta de iPhone, panel de decisiones de producto,
galería de las 7 pantallas y sección de design system). Eso era material para
que yo entendiera la dirección, no producto. Fuera.

Ahora `web/index.html` es solo la app, con dos experiencias reales:
- **Móvil**: pantalla completa, cabecera mínima con marca y estación, y
  navegación inferior de 5 destinos. "Cuándo ir" y "Alertas" se alcanzan desde
  los enlaces de la pantalla de inicio.
- **Escritorio** (≥900 px): barra lateral oscura con las 7 pantallas, columna
  de contenido centrada (620 px) y, en la pantalla de Mapas, columna ancha
  (1080 px) con el mapa a 64 vh.

Eliminado del JS: `toggleGallery()`, `renderGallery()` y todas las referencias
al panel derecho (`#rightTitle`, `#rightBullets`…), a la maqueta (`#phoneStatus`,
`#deviceTitle`) y al design system (`#tokens`, `#specLogo`). Los textos
`meta[].heading/detail/bullets/decision/feature` siguen en el fichero pero ya
no se pintan: solo se usan `icon` y `short` para la navegación.

### Pistas y remontes sobre el relieve
Para poder ubicarse en la estación, el mapa lleva ahora la red real de OSM:
`pistas_geojson.py` convierte los cachés de Overpass a GeoJSON en lat/lon
(234 pistas, 36 remontes) y el mapa las dibuja con presencia contenida —
pistas con el color de su dificultad y los remontes algo más marcados, que son
la referencia para orientarse. Los nombres usan capas `symbol` de MapLibre
(con anticolisión), lo que obligó a **alojar los glyphs**: están en
`web/glyphs/` (Noto Sans Regular y Bold, 416 KB), descargados del servidor
público de MapLibre para no depender de él en caliente.

## Pasada de accesibilidad y táctil (2026-10-12)

Revisión con las skills `mobile-native` (Emil Kowalski) y `ui-ux-pro-max`.
Lo que se cambió y **por qué** — no aplicar estas reglas a ciegas, cada una
tiene su motivo:

**Plataforma móvil** (`web/index.html`):
- `interactive-widget=resizes-content` en el viewport y `theme-color` por
  esquema de color: la barra de estado del teléfono deja de desentonar.
- `-webkit-tap-highlight-color:transparent`: el destello gris al tocar es la
  señal más clara de "esto es una web". Al quitarlo hay que dar realimentación
  propia, y por eso se añadió `:active` con `scale(.97)` en los controles.
- `overscroll-behavior:none` en html/body y `contain` en el scroll interior:
  sin esto, tirar hacia abajo recarga la página en mitad de un gesto.
- `100dvh` en vez de `100vh`: con `vh`, la barra de direcciones del móvil deja
  la navegación inferior por debajo del borde visible.
- `@media(pointer:coarse){input,textarea,select{font-size:16px}}`: iOS hace
  zoom al enfocar un campo de menos de 16 px y no vuelve. **Nunca** arreglarlo
  con `user-scalable=no`.
- `touch-action:manipulation` y `user-select:none` en controles: quita la
  espera del doble toque y que al mantener pulsado se seleccione la etiqueta.
- El `:hover` del rail va dentro de `@media(hover:hover) and (pointer:fine)`:
  en táctil se queda pegado tras el toque.

**El mapa**: `cooperativeGestures` activado solo en punteros gruesos. El mapa
ocupa casi toda la pantalla del móvil; si se queda el arrastre de un dedo, no
hay manera de seguir bajando por la página. Con esto, un dedo desplaza la
página y dos mueven el mapa (igual que los mapas incrustados de iOS).

**Contraste**: había 28 colores de texto sobre fondo claro por debajo de
4,5:1 (algunos en 2,8:1, y encima en cuerpos de 9-11 px). Se oscurecieron
conservando el tono y la jerarquía, con un script que mide el contraste real
en vez de estimarlo. Ahora no queda ninguno por debajo del mínimo; si se
añaden colores nuevos, volver a pasar esa comprobación.

**Objetivos táctiles**: pestañas, pastillas, interruptores y botones del mapa
suben a 44 px **solo** en `pointer:coarse`. Con ratón no hace falta inflar nada.

**Legibilidad del hero**: el título cruzaba la cima blanca de la ilustración;
se añadió un velo superior al degradado de `.resort-photo`.

## Portada (landing) con mapa de estación (2026-10-12)

`web/landing.html` + `landing.css` + `landing.js`. Mapa plano al estilo de un
mapa de pistas de estación, con geometría y relieve **reales**, pensado para
leerse de una pasada.

- `export_landing.py` genera `datos/relieve_landing.jpg` (relieve del MDT05
  estilizado: doble luz, oclusión por hundimiento, paleta de mapa de montaña)
  y `datos/landing_mapa.json` con pistas, remontes y lugares **ya proyectados
  a píxeles de esa imagen**. El frontend no proyecta nada.
- El encuadre sale de la extensión real de pistas y remontes, no a ojo.
- **Reparto de trabajo**: SVG para lo estático (pistas con orla blanca y color
  por dificultad, remontes con pilonas y estaciones, cimas y cotas) y un único
  canvas con un solo bucle para lo que se mueve (sillas y esquiadores).

### Webcams y afluencia — lo que se puede y lo que no
`webcams.py` lee las 5 cámaras públicas de la estación (S3, nombradas por
zona, se actualizan solas) y mide dos cosas:
- **Cobertura de nieve**: comprobable hoy mirando la foto. Hoy da 4,2 % de
  media → `temporada: false`, y la portada lo dice en vez de inventar.
- **Índice de actividad**: densidad de manchas oscuras sobre nieve. Es un
  índice, **no un recuento de personas**, y está **sin calibrar**: en octubre
  no hay ni nieve ni esquiadores con los que contrastarlo. No presentarlo como
  ocupación real hasta validarlo con conteos manuales y la estación abierta.

Por eso la portada tiene un botón "Ver un día de temporada": la animación se
ve, pero etiquetada como simulación. **No quitar esa etiqueta.**

Corrección del `CLAUDE.md` anterior: baqueira.es **sí** responde a peticiones
automáticas (antes se anotó lo contrario).

### Rendimiento: lo que se midió
- Sin animación: 16,7 ms por fotograma (60 fps) en los dos perfiles.
- Con animación: **60 fps en perfil móvil**; en el de escritorio del navegador
  de pruebas sale ~117 ms, pero ese navegador **renderiza por software sin
  GPU**. Se comprobó que no es culpa del dibujo: borrar el lienzo cuesta 0 ms
  y pintar 300 formas 0,08 ms. El coste está en componer la página.
  **Pendiente de confirmar en una máquina con GPU real.**
- Optimizaciones aplicadas igualmente: animación limitada a 30 fps (es
  movimiento ambiental, no necesita 60), lienzo a dpr 1, dibujado por lotes
  (una ruta por color en vez de dos arcos por esquiador), capas de composición
  separadas y parada del bucle con la pestaña en segundo plano.

## Estado del código

`web/index.html` — **prototipo COTAN (UI actual)**. Copia literal del archivo que
trajo Javier, sin tocar. Es un único HTML autocontenido (CSS y JS en línea):
- Formato "design lab": masthead + rail de marca a la izquierda + maqueta de
  móvil (412 px) en el centro + panel de decisiones de producto a la derecha,
  más una galería de las 7 pantallas y una sección de design system.
- **7 pantallas**: 01 estación / 02 previsión por cotas (corte vertical del
  relieve) / 03 meteograma horario / 04 mapas por capas / 05 comparar
  estaciones / 06 cuándo esquiar (ventana) / 07 reglas de alertas.
- **Todos los datos son sintéticos** (3 estaciones de ejemplo: Baqueira,
  Formigal, Cerler; función `weather()` con semillas fijas). **Esto es lo
  grande que queda por hacer**: enchufarlo a los datos reales que ya tenemos
  (Open-Meteo para la previsión, OSM para pistas/remontes, elevación real).
  El propio prototipo avisa de ello en varios sitios ("DATOS SINTÉTICOS").
- `export_artifact_cotan.py` lo empaqueta para publicarlo como Artifact
  (solo quita `<!doctype>/<html>/<head>/<body>`, que los pone la plataforma).

`web/v1-tarjetas.html` + `style.css` + `app.js` — la interfaz anterior
(MeteoSki: pestañas de sector con tarjetas, y mapa vectorial con pistas de OSM,
relieve sombreado y vista 3D). Sigue funcionando y **sigue siendo la única
parte conectada a datos reales**; se conserva como referencia de lo que hay que
portar a la UI nueva. Se sirve en `/v1-tarjetas.html`.

Pantalla v1, servida en local (sin build, sin framework):
- `export_web_data.py` reutiliza `baqueira_prevision.py` para generar
  `web/data.json`: foto de "ahora" (la hora del modelo más cercana) por sector y
  cota — temperatura, viento, cielo estimado (a partir de la nubosidad, aún no es
  visibilidad real), fase de precipitación y nieve estimada. `data.json` no se
  versiona (se regenera); está en `.gitignore`.
- `web/index.html` + `style.css` + `app.js` (vanilla, sin dependencias): 3
  sectores en pestañas, 3 tarjetas de cota por sector. Cada tarjeta marca el
  origen del dato ("modelo + estimación a cota") y su antigüedad, como pide el
  principio de trazabilidad de más arriba. Lleva ya el hueco visual (deshabilitado)
  para los dos requisitos nuevos de Javier — botón "Reportar" (social, tipo Waze) y
  chip "Sol/sombra" (shadowmap.org) — sin funcionalidad todavía, solo sitio en el
  diseño.
- Para verla: `python3 export_web_data.py && python3 -m http.server 8420 --directory web`
  y abrir `http://localhost:8420`. Se sirve también desde
  `/Users/jgbononato/Documents/Claude/.claude/launch.json` (entrada
  `meteoski-web`) para previsualizar con el navegador integrado de Claude Code.
- Sin modo oscuro ni refresco automático todavía (se pidió explícitamente
  simple para la v1); refrescar la página solo relee `data.json`, no vuelve a
  llamar a Open-Meteo — hay que correr `export_web_data.py` de nuevo primero.

### Vista Mapa (2026-10-11, dos iteraciones)

Segunda vista en la misma pantalla (botón "Tarjetas" / "Mapa" arriba del todo).

**Iteración 1**: solo remontes (36, sin pistas — Overpass caído), líneas
coloreadas por temperatura. **Javier la rechazó dos veces**: (a) no quería
coloreado por temperatura, quería las tarjetas de condiciones tal cual sobre el
mapa; (b) con enseñó mockups de referencia ("ISOBAR"/"ALTIFLOW", apps de
esquí) y dijo que el mapa "no tiene ningún sentido" sin relieve ni pistas, y
que lo imaginaba con aspecto de mapa de pistas real e inclinación 3D.

**Iteración 2** (la actual), inspirada en esos mockups:
- **Pistas reales añadidas**: las 235 vías `piste:type=*` de OSM, coloreadas
  por su dificultad real (`piste:difficulty`) con la convención europea
  estándar — verde/azul/rojo/negro/naranja (fuera pista). Esto es lo que más
  cambia la legibilidad: antes solo había remontes sueltos sin contexto, ahora
  se reconoce como un mapa de pistas de verdad. Leyenda visible en el mapa.
- **Relieve sombreado (hillshading)**: `export_mapa.py` pide una rejilla de
  elevación real a Open-Meteo, calcula sombreado tipo mapa topográfico (luz
  simulada desde el NO, algoritmo estándar de hillshading) combinado con un
  tinte por altitud, y lo codifica como PNG (con un codificador PNG propio de
  ~60 líneas, solo `zlib` — sin Pillow) embebido en base64 dentro de
  `geometria.json`. **Calidad limitada por el límite de peticiones de
  Open-Meteo**: tras el uso intensivo de hoy (previsión + validación de zonas +
  este relieve) la API empezó a devolver 429/503 con insistencia; se consiguió
  una rejilla de solo 11×20 puntos (`cols`/`filas` en `generar_relieve_png`),
  así que el relieve actual se ve bastante difuminado/neblinoso en vez de
  nítido. Para mejorarlo: subir `cols`/`filas` (34×62 es lo que se diseñó
  originalmente) y volver a ejecutar `python3 export_mapa.py` más tarde,
  cuando el límite se haya enfriado — ya cachea elevaciones en
  `elev_cache.json`, así que no vuelve a pedir lo ya conseguido, solo los
  puntos nuevos de la rejilla más fina.
- **Vista 3D**: botón "3D" que inclina el mapa con `transform: rotateX(50deg)`
  (CSS 3D, `perspective` en el viewport) — no es un motor 3D real ni usa el
  MDT del ICGC, es una inclinación de cámara sobre el mapa plano, como hacen
  casi todos los mapas de pistas "3D" de las apps de esquí. Las tarjetas se
  contra-rotan para seguir leyéndose en plano (efecto "billboard", igual que
  los pines de Google Maps). El motor 3D real (terreno con el LiDAR del ICGC)
  sigue siendo el hito grande planeado para más adelante.
- **Bug de dato de OSM encontrado y filtrado**: una vía `piste:type` sin
  nombre ni dificultad a ~11 km de la estación (probablemente mal etiquetada
  en OSM, cayó dentro de la caja de búsqueda de Overpass por casualidad)
  desencuadraba el mapa entero. Se filtra por radio de 8,3 km desde el centro
  del dominio (`RADIO_EXCLUSION_GRADOS` en `export_mapa.py`) — cuidado al
  tocar esto, un radio demasiado pequeño descarta remontes/pistas reales de
  Bonaigua y del área de Dossau, que están legítimamente a 4-5,6 km del centro.
- `export_mapa.py` cachea en `osm_remontes_raw.json` / `osm_pistas_raw.json`
  (descarga Overpass) y `elev_cache.json` (elevaciones Open-Meteo) — ambos
  evitan volver a golpear APIs externas frágiles en cada ejecución; están en
  `.gitignore`. El servidor de Overpass está a veces saturado: si
  `overpass-api.de` falla, probar espejos como
  `maps.mail.ru/osm/tools/overpass/api/interpreter`.
- `app.js` dibuja primero las pistas (debajo) y luego los remontes (encima,
  línea discontinua con círculos de estación), más 9 tarjetas-pin (una por
  sector+cota) con tamaño de pantalla fijo (no escalan con el zoom — mismo
  patrón que los pines de Google Maps/Mapbox). A la vista general salen algo
  solapadas (la separación real entre cotas de un mismo sector es menor que el
  ancho de una tarjeta) — se resuelve haciendo zoom, que es precisamente para
  lo que Javier pidió la interacción de zoom/arrastre.
- Pan/zoom implementado a mano con Pointer Events (sin librería): arrastre con
  1 dedo/ratón, pellizco con 2 dedos, rueda del ratón, botones +/−/encuadrar.
- **Bug encontrado y arreglado**: el encuadre inicial se calculaba mientras la
  vista Mapa seguía oculta (`display:none` → `clientWidth` 0), dando escala 0.
  Se arregla reencuadrando también al cambiar a la pestaña "Mapa", no solo al
  cargar la página — importante si se toca esta lógica más adelante.

`baqueira_prevision.py` — prototipo de previsiones, solo librería estándar de Python.
- Descarga Open-Meteo para un punto por sector, ajusta temperatura a cada cota
  (gradiente 0,65 °C/100 m), calcula bulbo húmedo (Stull), fase de la precipitación y
  nieve estimada (1 cm por mm).
- Salida: resumen en terminal + CSV con columnas de trazabilidad (`origen_temp`,
  `origen_viento`, `altitud_celda_modelo_m`).
- Uso: `python3 baqueira_prevision.py --horas 48 --csv prevision.csv --guardar-crudo crudo.json`
  o `--entrada crudo.json` para trabajar sin conexión.
- **Solo probado con datos sintéticos** (el entorno anterior no tenía acceso a
  Open-Meteo). Primera tarea: ejecutarlo con datos reales y revisar la salida.

### Limitaciones conocidas
- Coordenadas de sectores afinadas con remontes de OSM, pero aún aproximadas
  (falta cruzar con pistas y MDT del ICGC — ver "Afinado de zonas").
- Gradiente fijo: falla con inversiones térmicas (frecuentes en invierno en el valle).
- Viento sin ajustar a cota (en crestas suele ser mayor que en la celda del modelo).
- Relación nieve/agua fija.

## Siguientes pasos
1. ~~Ejecutar el script con datos reales y validar que las cifras son razonables.~~
   Hecho (2026-10-11): descarga real OK, cifras de octubre coherentes (sin nieve, 0–17 °C
   según cota).
2. Cuando llegue la clave de Meteocat: descargar observaciones de Z1, Z6 (y VS, Z5)
   y comparar hora a hora con la previsión ajustada a su altitud → medir sesgo.
   Guardar la clave en variable de entorno (`METEOCAT_API_KEY`), nunca en el código.
3. Usar ese sesgo para corregir la previsión y ajustar el gradiente según la situación.
4. Afinar zonas con OpenSkiMap y MDT del ICGC — en marcha (2026-10-11): remontes ya
   usados para recentrar los 3 sectores (ver "Afinado de zonas"); falta repetir con las
   235 pistes (`piste:type=*`) cuando el servidor Overpass no esté saturado, y cruzar
   con el MDT 2×2 m del ICGC para una cota más precisa que la celda del modelo.
5. ~~Diseñar la primera pantalla.~~ Hecho (2026-10-11): v1 en `web/`, por zona+cota.
   **Superada (2026-10-12)** por el prototipo COTAN que trajo Javier, ya instalado
   como `web/index.html` — ver "Identidad visual" y "Estado del código".
6. **Prioridad actual: conectar el prototipo COTAN a los datos reales.** Hoy
   funciona con datos sintéticos. Lo que ya existe y hay que enchufarle:
   `export_web_data.py` (previsión Open-Meteo por sector y cota),
   `export_mapa.py` (pistas y remontes de OSM, relieve sombreado). Pantalla por
   pantalla, lo que necesita cada una:
   - 01 estación y 02 cotas → `data.json` (ya cubre temperatura, viento, cielo,
     nieve estimada por cota; falta "cota de nieve" y nieve acumulada real).
   - 03 meteograma → serie horaria completa (hoy `export_web_data.py` solo
     guarda la hora actual; `baqueira_prevision.py` ya calcula las 48 h).
   - 04 mapas → `geometria.json` (pistas, remontes, relieve) ya existe.
   - 05 comparar → haría falta extender los sectores a otras estaciones.
   - 06 ventana y 07 alertas → derivables de la serie horaria.
7. Siguiente iteración sobre la pantalla (orden sugerido, a validar con Javier):
   a. Reportes de la comunidad (tipo Waze): decidir almacenamiento (¿backend propio,
      Firebase, otro?), esquema de reporte (zona+cota, tipo, caducidad) y cómo se
      combinan con la previsión del modelo en la tarjeta.
   b. Sombras solares de shadowmap.org: investigar si tiene API/export o solo visor
      web; si no hay API, puede hacer falta calcularlas a mano con el MDT del ICGC
      (sombra = función de pendiente+orientación+posición solar, ya que de momento
      solo hacen falta los días de invierno).
   c. Refresco automático de `data.json` (cron o similar) en vez de regenerarlo a mano.
   d. Viento y visibilidad "en cristiano" (ver Requisitos): el prototipo COTAN ya
      reserva sitio para esto en las pantallas 06 y 07.
8. Visualizador 3D, después de que la primera pantalla esté sólida.

---

# Portada "mini mundo" (octubre 2026)

Sustituye a la portada de relieve sombreado (`web/v2-relieve.html`, conservada).
Entrada: `web/landing.html`. Documentación completa en `README.md`.

## Qué hay

- `panorama.py` → `web/datos/panorama.json` (1760×828 px) y
  `web/datos/panorama_superficie.png` (1040×490, RGB = altitud / azimut de
  ascenso / pendiente). Proyección **oblicua paralela** del MDT05 con
  ocultación de líneas por horizonte flotante.
- `meteo_cotas.py` → `web/datos/cotas.json`. Previsión horaria en 12 puntos
  reales (4 sectores × 3 cotas, cada una una estación de remonte con su
  altitud del MDT). Mezcla ponderada de 6 modelos con los pesos de
  `pesos_modelos.json`; nubosidad por niveles de AROME HD; visibilidad e
  isocero de best_match.
- `web/mundo/` — datos.js (adquisición), meteo.js (modelo), panorama.js (SVG
  y ráster), cielo.js (motor visual), ui.js, main.js. Módulos ES, sin build.
- `ver_mundo.js` — pruebas visuales y funcionales. `node ver_mundo.js`.

## Tropiezos que no conviene repetir

- **El canal G del ráster es el azimut de ASCENSO.** La orientación de la
  ladera es ese valor + 180°. Usar uno por otro invierte luces y sombras.
- **El sombreado cartográfico tiene que ser luz baja (28°) y casi
  perpendicular a la mirada (325°).** Con la luz cenital clásica de 45°, en
  una vista oblicua todas las laderas visibles se iluminan igual: medido, el
  50 % de los píxeles caía en 24 niveles de gris. Además hay que estirar el
  resultado entre percentiles 2 y 98.
- **Cachear el PNG del ráster entre regeneraciones rompe el dibujo en
  silencio**: el navegador sirve la versión vieja, de otro tamaño, y se pinta
  en una esquina del lienzo. Por eso la URL lleva `?v=generado_en` y
  `Superficie.carga()` comprueba el tamaño.
- **La capa de nube no puede superar la cota más baja que el dato declara
  fuera de nube.** Sin esa regla el mapa tapaba cumbres que la ficha daba
  despejadas.
- **El espesor de la capa de valle es 130–500 m**, no 900. Con 900 la niebla
  llegaba a las cumbres incluso en el escenario de inversión.
- **Los escenarios de demostración deben construir la hora en local**, no con
  `toISOString()`: el de las 9:00 acababa siendo las 7:00 y salía de noche.
- **`porColumna` ignora los sectores que devuelven null.** Si entran como cero
  se interpola un techo de niebla intermedio que corta en vertical.
- **El ritmo de fotogramas del navegador de pruebas no mide nada**: renderiza
  por software. Lo que vale es el coste de dibujo (0,62 ms/fotograma medido).

## Lo que sigue pendiente

- Estado de apertura de pistas y remontes: **no hay fuente conectada**. Los
  totales son reales (OSM); lo abierto se muestra como "sin parte".
- Afluencia por webcams: tubería montada, índice sin calibrar.
- Confirmar fluidez y gestos táctiles en hardware real.
- Despliegue en Vercel: bloqueado en el login del dispositivo.

## Revisión: láminas de relieve y editor de escenarios

Cambio de arquitectura tras la segunda ronda de feedback.

- **El relieve ya no se pinta en el navegador.** `relieve_render.py` cuece 31
  láminas (una cada 20 min de luz + una nocturna) a 1760×828, con bosque y
  edificios de OSM, oclusión de valle y perspectiva aérea. El frontend elige
  por azimut solar y funde en 700 ms entre dos `<img>`.
  Es el principio de los fondos dinámicos de macOS: **una misma montaña**, no
  un carrusel de condiciones. Una prueba comprueba que la silueta no cambia.
- `panorama.py` guarda además `dem_cache/panorama_campos.npz` con los campos a
  resolución completa (altitud, orientación, pendiente, profundidad), que es lo
  que consume el renderizador. No se publica.
- `osm_paisaje.py` baja bosque y edificios. **El bbox completo da 504 en
  Overpass para edificios**; hay que pedirlos sólo sobre el dominio esquiable.
- **La niebla es un banco de nubes, no un relleno.** Tope de opacidad 0,72.
  Antes tapaba la montaña entera y la portada quedaba ilegible.
- Los escenarios son **paramétricos**: perillas por sector (cielo, niebla, base
  de nube, precipitación, tipo, viento, temperatura, congelación) de las que se
  derivan las tres cotas. Los 11 presets son conjuntos de perillas con nombre,
  y el editor mueve esas mismas perillas por sector.
- Control temporal con +12 h.
- Tipografías Barlow (titular) e Instrument Sans (datos), de Google Fonts.

### Lo que falta de la segunda ronda

- Vídeo de las transiciones: sólo hay secuencia de fotogramas.
- La nieve de las láminas es fija sobre 1.500 m; la cota de nieve estimada no
  repinta el manto.
- Paleta: se mantiene la de Alpine Technical v1. Los valores nuevos del brief
  (#10243A, #1B6EF3, #EDF4F8, #587083) no están aplicados.

## Libro de marca COTA (obligatorio desde 2026-10-13)

La marca es **COTA**, no COTAN. Fuente de verdad:
`~/Downloads/COTA_Brand_Book_Studio_v3_ACTUALIZADO.html` (12 MB; leer por
partes o con grep, no entero). Antes de elegir un color, una tipografía o un
componente, consultarlo. Si algo no está en el libro, decirlo en vez de
inventar una variante.

Resumen operativo en `README.md`, sección «Cumplimiento del libro de marca»,
con la tabla de qué está aplicado y qué falta.

Dos reglas que es fácil incumplir sin darse cuenta:
- **El color de dificultad de pista no indica apertura.** Una pista roja
  cerrada sigue siendo roja. El estado va en un componente aparte.
- **El estado operativo nunca se codifica sólo con color**: siempre símbolo o
  etiqueta además. Y «sin datos» no es «cerrado».

## Auditoría técnica (2026-10-14)

Cuatro documentos en la raíz: `COTA_AUDIT.md`, `COTA_EXISTING_FEATURES.md`,
`COTA_ARCHITECTURE.md`, `COTA_IMPLEMENTATION_ROADMAP.md`.

Lo que hay que saber antes de tocar nada:

- **El repositorio no tiene backend ni base de datos.** Es un pipeline Python
  que escribe ficheros estáticos y un frontend sin framework que los lee.
- **Seis de las siete pantallas de `web/index.html` son sintéticas**, generadas
  por `weather()` (línea 100). La interfaz lo declara, pero no hay previsión
  real detrás. Sólo la pantalla 04 (mapa) usa datos reales.
- **Formigal y Cerler no existen como datos**: son tres números de semilla.
- **Defecto de zona horaria (D1):** `meteo_rejilla.py` pide
  `timezone=Europe/Madrid` y `nieve.py:327` etiqueta esas horas como UTC. La
  posición solar del modelo de fusión va con 1-2 h de desfase. Corregirlo
  obliga a recalibrar.
- **12 de 20 scripts Python no tienen un solo `try`** y ninguno escribe de
  forma atómica: un fallo a medias deja un JSON truncado.
- **No hay planificación.** Los datos se regeneran a mano.
- **Mitad de la suite de pruebas está rota**: `verifica_mapa.js` y
  `ver_landing.js` fallan; `ver_mundo.js` y `ver_app.js` pasan. `npm test` no
  está conectado a ninguno.

Orden recomendado: primero que lo que se muestra sea cierto (fase 1), luego
que esté fresco (fase 2), y sólo entonces que haya más (fase 3+).

## COTA Weather Engine (2026-10-14)

Paquete nuevo `cota/`, independiente del pipeline anterior. No sustituye nada:
`meteo_cotas.py` y `meteo_rejilla.py` siguen intactos y siguen usando
Open-Meteo.

- `cota/registro.py` es la **puerta de licencias**: `exige_aprobada()` lanza
  PermissionError para cualquier fuente no verificada. ECMWF y NOAA aprobadas.
- Datos reales vía **GRIB2** con `eccodes` (única dependencia nueva).
  **NOAA retiró OPeNDAP** de NOMADS (SCN 25-81): no hay vía sin GRIB.
- `datos_cota/cota.sqlite` guarda previsiones con clave determinista →
  ingesta idempotente. Corregir un fallo de código exige `--rehacer`.
- API en `cota/api.py` (http.server, sin dependencias). Puerto 8130.
- Pruebas: `.venv/bin/python -m unittest discover -s tests` (44, todas pasan).
  `npm test` ahora ejecuta `ver_mundo.js`.

### Trampas que costaron un rato

- **eccodes necesita un descriptor de fichero real**, no un BytesIO.
- **Cruce del meridiano cero**: sin módulo 360 todos los puntos caían en la
  primera columna de la rejilla.
- **El sentido de barrido en latitud se LEE del GRIB**, no se supone: el
  recorte de NOMADS venía de sur a norte.
- **A 0,25° toda Baqueira cabe en una celda.** Los 12 puntos dan el mismo
  valor. No es un fallo del código; es la resolución del modelo.

## Météo-France: dos modos de autenticación (2026-10-14)

El portal ofrece **API Key** (3 años) y **OAuth2** (1 hora). No son
intercambiables y mandar el que no toca da 401:

- API Key → cabecera `apikey`. Metadatos OK; **descarga de datos da
  «Synopsis backend error» 868404** en AROME y ARPEGE.
- OAuth2 → cabecera `Authorization: Bearer`. **Sin comprobar todavía**: el
  token de prueba llegó caducado.

`cota/oauth.py` obtiene y renueva tokens OAuth2 por `client_credentials`.
Sólo falta `METEOFRANCE_CLIENT_SECRET` en `.env`; el client_id es
`JPbNyi_WnFtTA0Ij2haI9U7V2sIa`.

## Repositorio

https://github.com/jb-skt/cota (privado). El push por HTTPS falla con
HTTP 400 si no se sube `http.postBuffer`: ya está configurado en el clon local.

### Renovación OAuth2 de Météo-France

El portal da un curl de renovación al final de la página «Generate Token»:

    curl -X POST https://portail-api.meteofrance.fr/token \
         -d "grant_type=client_credentials" \
         -H "Authorization: Basic APPLICATION_ID"

Ese `APPLICATION_ID` es el base64 de `client_id:client_secret`. Va en `.env`
como `METEOFRANCE_APPLICATION_ID` y `cota/oauth.py` se encarga del resto.

Transportes admitidos por su API, los dos probados y los dos con el mismo
fallo de backend:
- cabecera: `apikey: <token>` o `Authorization: Bearer <token>`
- consulta: `?apikey=<urlencoded>` o `?tokenOauth2=<token>`

Ojo: `?apikey=` SIN codificar devuelve 401. Hay que urlencodearlo.

## Validación del descenso por altitud (2026-10-14)

`validacion_descenso.py` compara la previsión del GFS contra el termómetro
real de siete estaciones de la XEMA entre 1.029 y 2.519 m: 637 casos de las
pasadas del 5 al 14 de octubre, a +0 h, +3 h y +24 h.

| | sesgo | MAE | RMSE |
|---|---|---|---|
| cruda | +0,71 °C | 2,83 °C | 3,46 °C |
| descendida | −0,89 °C | **1,66 °C** | **2,09 °C** |

El MAE baja un 41 %, y mejora en las siete estaciones y en los tres
horizontes. La prueba más fuerte no es ésa, sino que la dependencia del error
con la altitud desaparece: `error_crudo = +4,85·Δz[km]` frente a
`error_descendido = −0,08·Δz[km]`.

Tres cosas que la medición cambió:

1. **La incertidumbre declarada era falsa.** Contenía el valor medido en el
   21 % de los casos. Ahora tiene dos términos medidos —±1,8 °C propia del
   modelo a 2 m y ±1,6 °C/km del traslado— y cubre el 67,5 %, que es lo que
   corresponde a una desviación típica. `descenso.VERSION` pasa a 1.1.
2. **El sesgo frío de −0,9 °C no es del descenso**: el corte de las dos
   rectas es −0,84 y −0,87. Es el error propio del GFS a 2 m en este terreno.
   Queda anotado, **no corregido**: una calibración necesita una temporada y
   verificación fuera de muestra, no nueve días de octubre.
3. **El perfil del modelo sirve de gradiente.** Exagera la inclinación en
   0,9 °C/km (aire libre, no suelo) pero sigue el ritmo real, correlación
   0,693, incluido el ciclo diurno (día −6,52 observado / −7,08 modelo;
   noche −3,25 / −4,30).

Lo que NO demuestra: nueve días de octubre, sólo 3 instantes de inversión
térmica y ninguno visto por el modelo. Hay que repetirla en temporada antes
de fiarse del descenso con inversión persistente, que es el régimen de
invierno donde más importa.

Las marcas temporales de la XEMA son **UTC**. Medido, no supuesto: el máximo
de irradiancia cae a las 11:30–12:00 de la marca y el mediodía solar en
Bonaigua es a las 11:56 UTC (en hora local caería a las 12:30–13:00).

## Perfil vertical del IFS y límite de ritmo del ECMWF (2026-10-14)

El conector del IFS ya pide lo que hace falta para descender por altitud, con
tres diferencias respecto al GFS que están **medidas en el `.index` real** de
la pasada 2026-10-14 00Z, no supuestas:

| | GFS | IFS |
|---|---|---|
| orografía | `orog`, en metros, en cada paso | `z`, en **m² s⁻²**, **sólo en el paso 0h** |
| niveles de presión | 900 / 850 / 700 hPa | **925** / 850 / 700 hPa (no hay 900) |
| coste del perfil | 0,02 MB por pasada (recorte de área) | ~3,2 MB **por paso** (campos globales) |

Tres trampas, las tres resueltas:

- `z` sin dividir por g sitúa el terreno a 18.000 m. La conversión se decide
  **leyendo las unidades que declara el GRIB**, no el nombre del campo.
- El contrato tiene ahora 925 **y** 900 hPa. Interpolar un 900 que el IFS no
  publica sería inventar un dato; cada modelo declara el nivel que da y el
  gradiente se ajusta sobre los que haya.
- El decodificador del IFS indexaba por `shortName`, así que los tres campos
  `t` se habrían pisado y el perfil habría salido de un valor repetido: tres
  puntos iguales dan una pendiente plausible y nadie se entera. Ahora cada
  rango del `.index` se decodifica por separado.

**El 429 del ECMWF cedió, y el perfil del IFS queda VERIFICADO** (2026-10-14).
Apareció tras descargar ~20 MB, sin `Retry-After`, y tardó unas horas en
levantarse; su umbral no está documentado, así que conviene no encadenar
descargas grandes. Comprobado con la pasada 06Z, paso 0:

| | esperado | medido |
|---|---|---|
| `altitud_modelo_m` | 1.300–1.900 m, no 18.000 | **1.939 m** |
| perfil 925/850/700 hPa | tres valores DISTINTOS | **16,82 / 12,13 / 5,50 °C** |
| gradiente | rango físico | **−4,12 °C/km** |

La conversión de geopotencial a metros leyendo las unidades del GRIB funciona,
y la colisión de `shortName` que habría dado tres `t` iguales está resuelta.
Coste: **7,54 MB el paso completo**. **Los tres modelos ya descienden.**

Orografía de los tres en Baqueira, para comparar: GFS 1.865 m y IFS 1.939 m
(uno y otro, un solo valor para los doce puntos); ICON-EU de 1.954 a 2.306 m
en cinco celdas.

El 429 destapó un fallo más grave y ya corregido: `Cliente.existe()` se tragaba
cualquier excepción y devolvía `False`, y la ingesta informaba de «ninguna
pasada publicada todavía». Es falso y manda a buscar donde no es: el sistema
habría esperado callado indefinidamente mientras el informe decía que todo iba
bien. Ahora `existe()` devuelve `False` **sólo** con 403/404/410, reintenta lo
reintentable y acaba lanzando; y la ingesta distingue tres desenlaces:
`sin_ejecucion_publicada`, `proveedor_no_disponible` y `completa`. Comprobado
contra el 429 de verdad.

## Inversión térmica en Baqueira: cinco temporadas medidas (2026-10-14)

`inversion_termica.py` responde con observación pura —sin modelo, sin ECMWF—
al agujero que dejó la validación del descenso. Cinco temporadas completas de
la XEMA (nov-abr, 2021-22 a 2025-26), **36.479 instantes** con 4+ estaciones
entre 1.029 y 2.519 m.

**Hay inversión el 8,0 % del tiempo, y el reparto es lo que decide:**

| mes | gradiente medio | inversión |
|---|---|---|
| diciembre | −3,32 °C/km | **13,8 %** |
| enero | −3,66 °C/km | **11,2 %** |
| febrero | −4,43 °C/km | 8,8 % |
| noviembre | −3,99 °C/km | 8,6 % |
| marzo | −6,49 °C/km | 1,4 % |
| abril | −6,51 °C/km | 0,9 % |

Por hora: 13,1 % a las 03Z frente al 1,7 % a las 12Z. Y el gradiente medio de
invierno es −3,3 °C/km, **la mitad** del estándar de atmósfera tipo. Es decir:
**el gradiente estándar de −6,5 se equivoca de signo una madrugada de
diciembre de cada siete**, y por eso el descenso usa el perfil del modelo.

Un solo invierno habría mentido por un factor de cuatro: 2024-25 dio 6,1 %,
2025-26 un 2,2 %, y las cinco juntas 8,0 %. Diciembre de 2021-25 llegó al
16,1 % y el de 2025-26 se quedó en 4,4 %.

**La recta aguanta.** Residuo del ajuste 0,82 °C sin inversión y 1,05 °C con
ella: se degrada un 28 %, no se rompe. Sostiene el método tal como está.

**Persistencia:** 359 episodios, mediana 1,5 h, p95 16 h, **máximo 67,5 h**.
Hay inversiones que duran un fin de semana entero de esquí.

**El hallazgo que cambia prioridades: el suelo irreducible.** Bonaigua
(2.262 m), Lac Redon (2.245 m) y Sasseuva (2.226 m) están a 36 m de altitud
unas de otras, en valles distintos. Difieren **0,95 °C** de desviación típica
media (mediana 0,78, p95 2,39; el rango máx-mín llega a 11,0 °C). Ninguna
corrección por cota puede explicar eso, y es el **57 % del MAE de 1,66 °C**
que el descenso ya consigue. Más de la mitad del error que queda NO se arregla
afinando el gradiente: pide resolución (AROME a 1,5 km) u observación local.
Es cota superior, no valor exacto — parte puede ser emplazamiento o
instrumento y con estos datos no se separa.

**Consecuencia en el código:** `INCERT_GRADIENTE_MIN` sube de 1,6 a
2,0 °C/km y `descenso.VERSION` a 1.2. Los 1,6 son de octubre y COTA es un
producto de invierno: la dispersión del gradiente observado pasa de
2,45 °C/km en octubre a 3,06 en invierno (factor 1,25), y 1,59 × 1,25 ≈ 2,0.
Es una extrapolación declarada como tal —medirla en invierno exige datos de
modelo de invierno y NOMADS guarda nueve días— y está comprobado que no infla
la barra donde sí hay medición: la cobertura de octubre pasa del 67,5 % al
69,7 %, que sigue siendo una desviación típica.

### Cómo consultar el histórico de la XEMA sin que caduque la espera

Medido, porque la diferencia es de horas a minutos:

| consulta | resultado |
|---|---|
| 1 estación, 7 días, orden por `data_lectura` | **timeout a los 300 s** |
| 1 estación, 7 días, sin orden | **timeout a los 300 s** |
| **8 estaciones, 7 días, orden por `:id`** | **18,9 s** |
| 8 estaciones, 152 días, orden por `:id` | no termina |

Dos reglas: pedir **todas las estaciones en la misma consulta** (un recorrido
en vez de ocho) y **trocear por ventanas de 7 días** (el coste lo manda el
rango de fechas). Ordenar por `:id` —la clave primaria— permite al servidor no
ordenar nada; por `data_lectura` sí tiene que ordenar, y además `$offset`
sobre un orden no único puede repetir o perder filas.

## El techo del descenso, medido sin modelo (2026-10-14)

El hueco de muestreo entre 1.029 y 2.226 m ya se puede tapar, y lo que sale
reordena las prioridades.

**Hay UNA estación de media montaña en toda la XEMA del entorno**: Bonabé
(YT), 1.691 m, «Pista de la Mina». Comprobado en el catálogo completo (245
estaciones): no existe nada más entre 1.029 y 2.226 m, ni por encima hasta
2.226. Y hay que mirar la SERIE, no el catálogo: el alta administrativa es del
2024-09-19 pero no publica ni una lectura hasta **mediados de julio de 2025**,
diez meses después. Eso explica por qué las primeras cuatro temporadas no
tenían ningún punto intermedio. Ojo también: **Vielha (CU, 1.002 m) está
DESMANTELADA**, de ahí sus cero lecturas. Las dos cosas quedan declaradas en
`obs_xema.ESTACIONES` con `desde` y `estado`.

Con la temporada 2025-26 hay **7.276 instantes** para la comprobación
controlada: el mismo ajuste, los mismos instantes, con Bonabé y sin ella.

**1. ¿Era el residuo pequeño un artefacto del muestreo?** En parte sí. El
residuo del ajuste sube de **0,75 a 0,86 °C** al meter el punto intermedio:
un 15 %. El matiz estaba justificado, y ahora está acotado.

**2. Y el número que importa.** Se quita Bonabé del ajuste, se predice su
temperatura desde las demás por altitud y se compara con lo que midió. **Sin
modelo de por medio**: puro ajuste entre termómetros.

| | |
|---|---|
| sesgo | **+0,27 °C** (la recta la deja demasiado templada) |
| MAE | **1,26 °C** |
| RMSE | 1,64 °C |
| p95 | 3,38 °C |
| en inversión (n=161) | sesgo **+0,78 °C** |

**1,26 °C es lo que cuesta la hipótesis «altitud y nada más»** en un punto sin
termómetro — la situación exacta de los doce puntos de Baqueira.

Y pone el 1,66 °C de la validación en su sitio: el descenso está a **0,4 °C**
de lo que lograría un modelo perfecto con este mismo método. Luego afinar el
modelo (AROME, corrección de sesgo) puede ganar esos 0,4; **bajar de 1,26
exige abandonar «sólo altitud»**. El sesgo positivo, que se duplica en
inversión, es la firma física de la bolsa de aire frío que un único gradiente
no puede representar.

Dos advertencias: es **una sola temporada** y encima atípica (2,2 % de
inversión frente al 8,0 % de las cinco), así que un invierno normal daría
PEOR; y Bonabé está en otro valle, así que los 1,26 °C incluyen la
variabilidad espacial irreducible, no sólo el coste de la hipótesis lineal.

## Open-Meteo contra COTA: la comparación que faltaba (2026-10-14)

Iba a poner la banda de incertidumbre en pantalla y me encontré con que **el
frontend no se alimenta del Weather Engine**. El mini mundo lee
`web/datos/cotas.json` (lo genera `meteo_cotas.py` con Open-Meteo) y pinta
`Math.round(temperatura) + '°'`, sin barra. El Engine vive en paralelo y nadie
lo ha enchufado. Así que la banda no se puede poner sin contestar antes cuál
de los dos descensos es mejor: declarar ±2,4 °C sobre un número de Open-Meteo
sería atribuirle una incertidumbre medida para otro pipeline.

`comparativa_pipelines.py`, 637 instantes, mismo termómetro, mismos puntos:

| pipeline | sesgo | MAE | RMSE |
|---|---|---|---|
| GFS crudo | +0,71 | 2,83 | 3,46 |
| **COTA** (GFS + perfil) | −0,89 | **1,66** | 2,09 |
| Open-Meteo, **mismo GFS** | −1,12 | **2,19** | 2,82 |
| Open-Meteo, **mezcla de 6** | −0,24 | **1,30** | 1,65 |

**1. El descenso de COTA es mejor.** Con el mismo modelo de partida —la única
comparación limpia— 1,66 contra 2,19, y gana en 421 casos de 637. Y gana
donde importa: Espot (2.519 m) 1,88 contra 2,87; Certascan 1,87 contra 2,95.
Pierde ligeramente bajando al valle.

El patrón del sesgo delata el método ajeno: **−2,08 y −2,47 °C en las dos
estaciones más altas, +0,54 en Vielha**. Firma de un gradiente fijo demasiado
inclinado, que enfría de más al subir y templa de más al bajar. El de COTA se
queda entre −0,5 y −1,3 en todas las cotas.

**2. Pero la mezcla de seis gana a COTA, y no por el descenso.** Mezclar lleva
el mismo Open-Meteo de 2,19 a 1,30: **0,89 °C de ganancia**, frente a los
0,53 que aporta un descenso mejor. **El conjunto vale más que el método.**
Luego lo siguiente no es afinar el descenso, es mezclar modelos — para lo que
el contrato de `cota/` ya está diseñado y hoy sólo tiene GFS (IFS bloqueado
por el 429 del ECMWF, AROME por el fallo de Météo-France). Es D-11.

**3. Y el techo cambia la estrategia.** El techo del método «sólo altitud» son
1,26 °C y la mezcla está en 1,30: **ya está agotado**. Un Weather Engine
perfecto aterrizaría en ese mismo sitio. No hay un grado escondido esperando a
quien programe mejor.

Conclusión incómoda y útil (D-10): **la ventaja de COTA no puede ser la
precisión de la temperatura.** Tiene que ser licencia de producción
(Open-Meteo es CC-BY no comercial y está como SOLO_DESARROLLO; ECMWF, NOAA y
AEMET son redistribuibles), procedencia por dato, incertidumbre declarada, y
el resto del producto —nieve, visibilidad, ventanas— donde no hay un
Open-Meteo que lo resuelva.

**Decisión práctica: NO enchufar el frontend al Engine todavía.** Hacerlo hoy
empeoraría el producto 0,36 °C. Primero la mezcla de modelos.

## ICON-EU entra, AEMET no, y la mezcla simple no funciona (2026-10-14)

**AEMET no sirve de miembro de mezcla**, y la razón es estructural: no publica
rejillas de modelo, publica previsión elaborada. Su producto horario es **por
municipio y para la capital** — Naut Aran va de 1.000 a 2.900 m y Salardú está
a ~1.270 — con un solo valor, sin perfil vertical con el que descender, y 48 h
de horizonte. Útil para observación y para contrastar con el parte oficial; no
para un conjunto numérico.

**DWD ICON-EU sí, y la licencia ya está verificada.** El aviso legal del DWD
dice literalmente que «All open spatial data and spatial data services of the
DWD as well as all DWD services that are defined as high-value datasets»
pueden reutilizarse «under the Creative Commons licence conditions CC BY 4.0
providing the source is acknowledged». CC-BY-4.0 autoriza uso comercial y
redistribución con atribución, igual que el ECMWF. **APROBADA.**

Cuidado con no repetir el error de antes: el PDF que se leyó en su día eran
las condiciones **comerciales** de servicios de geodatos a medida (cláusula 12,
acuerdo de pago). No son éstas. Y hay una obligación extra que no es de
licencia sino de ley: el **DWD-Gesetz §7 (Quellenschutz)** exige nombrar la
fuente con independencia de la licencia. No verificado: la página de plantillas
de cita a la que enlaza el aviso legal da 404.

### Lo que gana la resolución, y lo que no

| | orografía en los 12 puntos de Baqueira | celdas |
|---|---|---|
| GFS 0,25° | **1.865 m para los doce** | 1 |
| ICON-EU 0,0625° (~7 km) | **1.954 a 2.306 m** | 5 |

El punto más alto está a 2.599 m: GFS lo sube 734 m, ICON-EU 293. Y donde GFS
da un gradiente, ICON-EU da cinco. La incertidumbre declarada baja sola,
porque el término del traslado es proporcional al desnivel.

Pero **más resolución no es mejor en todos los puntos**: en Sasseuva la celda
de ICON-EU cae en el valle de Arán y le asigna 1.559 m a una estación que está
a 2.226, peor que los 1.744 de GFS. Depende de dónde caiga el centro de celda.

### Primera señal de la mezcla: la media simple NO aporta

28 instantes (el DWD **no guarda histórico**: sólo la última pasada de cada
hora, así que no se puede validar hacia atrás como con GFS):

| | sesgo | MAE | RMSE |
|---|---|---|---|
| GFS + descenso | −1,45 | 2,21 | 2,78 |
| **ICON-EU + descenso** | −0,95 | **1,65** | **1,88** |
| media simple | −1,20 | 1,86 | 2,23 |

ICON-EU bate a GFS y gana en 5 de 6 estaciones. **Pero la media simple es peor
que el mejor de los dos solo.** La causa está medida: **sus errores
correlacionan 0,76**. Promediar errores correlacionados no los cancela,
arrastra al bueno hacia el malo.

Eso matiza D-11 sin desmentirlo: los 0,89 °C de Open-Meteo no son de
«mezclar», son de **mezclar seis modelos diversos con pesos ajustados contra
15.109 h de observación**. Lo que hace falta son pesos medidos y miembros
diversos, no promediar. Y los pesos no se pueden ajustar con 28 casos sin
sobreajustar: hay que acumular pasadas de ICON-EU día a día.

Lo que la muestra sí sostiene hoy es **pasar ICON-EU a modelo principal en
lugar de GFS** (D-12). Coste: 16 MB por paso, sin recorte posible, frente a
0,02 MB del recorte de NOMADS. Es coste contra precisión.

### Estructura del servidor del DWD (comprobada)

- `grib/{HH}/{variable}/` con un fichero por campo, paso y nivel, en bz2.
- `hsurf` es **campo invariante**: un solo fichero por pasada, sin número de
  paso en el nombre. Meterle uno da 404.
- El directorio es la **hora** de la pasada y se **sobrescribe**: `/grib/12/`
  contiene la 12Z más reciente, sea de hoy o de ayer. Por eso el nombre del
  fichero lleva la fecha completa y hay que comprobarla.
- Perfil vertical hasta **900, 875, 850, 825, 800, 775 y 700 hPa** — más denso
  que GFS (900/850/700) o IFS (925/850/700). Se usan 900/850/700 a propósito,
  para que los gradientes sean comparables con GFS.
- Publica además `vis` (visibilidad), `snowlmt` (cota de nieve) y `hzerocl`
  (isocero), que hoy el producto **estima** con Espy y heurísticas. Hay algo
  que ganar ahí, aparte de la temperatura.

## La cota de nieve: intento fallido, y la lección vale más (2026-10-14)

De las tres variables que ICON-EU publica y el producto hoy ESTIMA —`vis`,
`snowlmt` y `hzerocl`—, **ninguna se puede validar con la XEMA**. Comprobado
en su catálogo completo: de 68 variables, no hay **ninguna** de visibilidad,
nubosidad ni tipo de precipitación. Así que cambiar la heurística de Espy por
el `vis` del modelo sería una mejora de procedencia, no de precisión
demostrada, y conviene no venderla como lo segundo.

Sí mide espesor de nieve, así que se intentó medir el `cotaNieve = isocero −
200` de `meteo.js:82`, que decide nieve o lluvia en toda la pantalla.
Temporada 2024-25, 523 eventos.

**Resultado negativo: la XEMA no puede determinar la cota de nieve.** El
detector por espesor pierde entre el 30 % y el 70 % de las nevadas reales, y
está medido: **a −9 °C, donde todo tiene que ser nieve, la curva marca un
40 %**; el máximo no pasa de 0,71 con ningún umbral. Causas instrumentales
conocidas: los pluviómetros captan mal la nieve, el manto se compacta (en
Bonaigua llega a 80 cm) y el viento barre las crestas.

**Lo que sí queda medido**, y aguanta al variar los umbrales de agua (0,5-4
mm) y espesor (1-4 cm):

- con la estación a **+1,5 °C o más no se acumula nieve**: 0 de 10 eventos y
  0,00 en todas las variantes;
- **por debajo del isocero observado**, ~4 %: prácticamente nada.

Luego el cambio de fase ocurre a unos **cientos** de metros del isocero, no a
mil. Los −200 m no se confirman ni se desmienten, pero el orden de magnitud y
el signo son correctos. **Se dejan como estaban**, con el motivo anotado en el
propio `meteo.js`. Entra como D-13.

### La lección de método

La PRIMERA versión del script dio una respuesta confiada y falsa: el 50 % a
**−1.650 m** del isocero. Usaba el máximo de cuatro lecturas con umbral de
0,5 cm. Después se midió el ruido del sensor: **el 11,4 % de las lecturas
consecutivas SIN precipitación ya salta ≥0,5 cm**. Era un detector de ruido
con forma de medición, y la curva parecía razonable a primera vista.

Lo que lo destapó fue mirar los extremos, y es la comprobación que hay que
hacer siempre con una curva de este tipo: **tiene que llegar a 0 muy por
debajo del isocero y a 1 muy por encima**. Aquélla no hacía ni lo uno (43 % a
−1.800 m) ni lo otro. La buena llega a 0 abajo pero tampoco a 1 arriba, y por
eso acota la constante sin poder fijarla.

## Modelo de nieve: tarea 1.2 hecha, y R-1.2 se cumplió (2026-10-14)

La tarea 1.2 del roadmap era recalibrar el modelo de nieve tras arreglar la
zona horaria, con el riesgo anotado de que el r empeorase «y hay que decirlo,
no esconderlo». Pasó, y por un motivo distinto del previsto.

`nieve.py` declaraba sus factores de fusión **«calibrados contra el espesor de
nieve medido en Bonaigua»** con r = 0,815, y `--exportar` los **reajustaba en
cada ejecución**: la producción cambiaba de parámetros según lo que hubiera en
la caché. Esa calibración eran **16 días de UNA estación**.

Con seis estaciones (Espot 2.519, Certascan 2.398, Bonaigua 2.262, Lac Redon
2.245, Sasseuva 2.226, Bonabé 1.691) y **109 días útiles**:

| factores (temp / rad) | r | sesgo | MAE |
|---|---|---|---|
| por defecto del fichero (0,300 / 0,00450) | 0,380 | +3,24 | 3,59 |
| ajuste de una estación (0,150 / 0,00050) | 0,387 | +0,49 | 1,39 |
| ajuste de las seis (0,049 / 0,00000) | 0,388 | +0,01 | 1,02 |

**Los mismos factores que daban 0,815 dan 0,387.** Y **r ≈ 0,39 con cualquier
juego**: los factores mueven el sesgo, no la correlación. El término de
fusión explica un 15 % de la variación del espesor y ahí se queda.

**Por qué el espesor no sirve para calibrar fusión**, las dos razones medidas:

- con **cero horas-grado positivas** el manto ya pierde **0,98 cm/día** por
  asentamiento, y el deshielo fuerte sólo añade ~0,9 encima: el ruido es del
  tamaño de la señal;
- el agua de fusión **recongela dentro del manto** en vez de salir.

De ahí que ajustando contra las seis el factor de radiación salga
**exactamente cero** y el de temperatura 0,049 mm/°C/h frente a los 0,15-0,30
de la literatura. El observable correcto es el **equivalente en agua (SWE)**,
y la XEMA no lo mide.

### Un fallo de coherencia que explicaba parte del sesgo

La calibración evaluaba la fusión con la **media diaria**, 24 veces. La fusión
es no lineal —sólo cuenta `max(0, T)`— así que un día de media −2 °C con +6 °C
de tarde daba fusión **cero**, y eso ocurre en el **28 %** de los días útiles.
Usar las medias horas reales sube la fusión modelada un 5-37 % según estación.
La producción sí aplica el modelo hora a hora, así que los factores salían
inflados para compensar una subestimación que allí no existía. Corregido.

### Qué se cambió y qué NO

- **`--exportar` ya no recalibra.** Los factores quedan fijados en el módulo.
- **Fijados en 0,150 / 0,00050**, los que producción usaba de hecho. **No se
  tocan**: los umbrales de estado están en mm de equivalente de agua (>4
  primavera, >12 blanda), así que cambiarlos recategorizaría toda la estación.
- **Declarados `validados: false`** en el módulo y en `nieve_zonas.json`, con
  el motivo completo en el propio artefacto.
- **El ajuste multiestación NO se adopta**: predice mejor el espesor pero con
  radiación cero, que es físicamente falso. Es un modelo de espesor, no de
  fusión.
- **El asentamiento NO se suma** aunque esté medido: los factores ya lo
  absorben. Sin él el sesgo es +0,49 cm/día; con él, +1,49. Sumarlo contaría
  dos veces lo mismo.

La elección definitiva es D-14, decisión de producto.

Y el ajuste dejó de ser una rejilla: el modelo es **lineal** en sus tres
parámetros, así que se resuelve enumerando los ocho conjuntos activos con
restricción de no negatividad — exacto, instantáneo y sin dependencias. La
rejilla anterior tenía el óptimo en el **borde inferior** del rango de
radiación, que no es un óptimo sino una rejilla mal puesta.

## Escritura de artefactos: tareas 1.4, 1.5 y 1.9 (2026-10-14)

**Regla para todo script nuevo: nada se escribe con `write_text`, `write_bytes`,
`.save()` ni `open(..., "w")`.** Se usa `escritura.py`:

- `escribe_json(destino, objeto, **dumps)` — atómico y con `generado_en` en
  UTC con `Z`. Si el objeto ya trae `generado_en`, conserva el instante y sólo
  lo pasa a UTC; si viene sin zona, **falla** en vez de adivinar. Para cachés
  de datos de origen, `marca=False`.
- `escribe_texto`, `escribe_bytes`, `guarda_imagen(img, destino, "PNG")` — el
  formato de imagen va EXPLÍCITO porque el temporal acaba en `.parcial`.

El temporal va en el **mismo directorio** que el destino: `os.replace` sólo es
atómico dentro de un mismo sistema de ficheros. `tests/test_artefactos.py`
revisa el código de todos los scripts y **falla si alguno escribe directo**;
las únicas excepciones son los temporales de eccodes en los conectores y
`cota/http.py`, que ya hacía `os.replace`.

**Nunca se estampa la hora de hoy sobre un fichero generado antes.** Es justo
la mentira que `generado_en` existe para evitar. Lo que se podía rehacer en
local se regeneró y se comprobó que su contenido era idéntico salvo la marca
(144 teselas y 31 láminas, byte a byte); a lo demás sólo se le cambió la forma
de escribir el mismo instante.

**`web/datos/` es exactamente lo que carga el navegador**, porque se publica
entero. Las entradas de construcción viven en `datos_internos/` (versionado,
ver su LEEME): `bosque`, `edificios`, `pesos_modelos`, `solar_zonas`. Una
prueba exige que todo JSON publicado lo pida alguna página; la única excepción
declarada es `dem_meta.json`, procedencia de las teselas, que sí son públicas.

Ojo al buscar quién lee un fichero: `panorama_superficie.png` y las láminas
`relieve/*.webp` no aparecen como literal en el JavaScript, porque su nombre
llega DENTRO de `panorama.json` y `laminas.json`. Buscar el literal da un
falso «nadie lo lee».

## Pantalla Modelos: qué dicen los modelos y qué dice COTA (2026-10-14)

Primera pantalla de la app (`web/index.html`) con previsión REAL del Weather
Engine. Módulo propio, como el mapa: `web/modelos.js` + `web/modelos.css`,
enganchado en `screens`/`views`/`render()` sin tocar las demás pantallas.
Datos: `web/datos/modelos.json`, que genera `export_modelos.py` a partir de
la última pasada completa de cada modelo en `datos_cota/cota.sqlite`.

**Modelo COTA** (`cota/consenso.py`): cada modelo bajado a la cota real con su
perfil vertical → **mediana** (medido: la media deja que el malo arrastre al
bueno) → desacuerdo publicado, con umbrales atados al error medido de un
modelo. Precipitación: mediana + cuántos modelos la ven; fase por la
temperatura en la cota (lluvia desde +1,5 °C MEDIDO, nieve hasta +0,5 °C por
convención). Lo no validado (la mediana de tres como conjunto) lo dice la
propia app en «Lo que todavía no sabemos».

**Las cifras de «por qué COTA» se leen de la evidencia versionada**
(`datos_cota/validacion_descenso.json`, `comparativa_pipelines.json`), no se
escriben a mano. La cobertura de la banda se recalcula con la fórmula VIGENTE
(v1.2) sobre los mismos 637 casos: 69,7 %, no el 67,5 % de la v1.1.

**Diseño, según el libro de marca**: Barlow Light en titulares, Instrument Sans
en datos; azul señal sólo para COTA e interacción; los modelos en acero,
piedra y un tercer gris, cada uno con **trazo y forma de marcador propios**
(nunca sólo color); naranja sólo para «discrepan», que es un aviso. Etiqueta
PREVISTO visible. Noche sombreada según la altura real del sol. Cada variable
lleva una nota de lectura que no promete más de lo que el dato sostiene (el
viento es el de la celda a 10 m, sin ajustar por cota ni exposición).

En móvil, «Modelos» ocupa el hueco de «Evolución» en la barra inferior (sigue
en la lateral de escritorio). Arreglado de paso: el logo de la cabecera móvil
era invisible (trazo blanco sobre fondo blanco).

**Ojo: el resto de pantallas de `index.html` (salvo Mapas) siguen con datos
sintéticos de `weather()`.** Ver D-16.

Coste de una actualización de 72 h: ~326 MB (IFS 96, ICON-EU 230, GFS 0,13).
Comandos en COTA_MOUNTAIN_MODEL.md §7.

## Estado 2026-10-15: una sola página y un solo motor
- **La portada del mini mundo es la raíz** (`web/index.html`). Se retiraron la
  app de siete pantallas, el visor 3D de MapLibre (teselas, glifos, vendor) y
  la portada `v2-relieve`, por decisión de Javier ("quita todo lo que no uso").
  Lo que tenía valor está en el formato nuevo: estación, previsión por cotas,
  evolución horaria, cuándo esquiar y modelos. Comparar estaciones y alertas
  eran demos con datos sintéticos y no se han portado.
- **Toda la meteorología sale del motor COTA**: `cota.ingesta` →
  `export_prevision.py` (`prevision.json`), `export_modelos.py`
  (`modelos.json`) y `nieve.py --exportar`. Open-Meteo sólo queda en
  `comparativa_pipelines.py`, como contraste medido.
- Las menciones de arriba a `index.html` de siete pantallas, `mapa3d.js`,
  `cotas.json` o `meteo_cotas.py` son historia.

