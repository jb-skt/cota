# COTA · contexto del proyecto

**COTA** es una app de meteorología de montaña para esquiadores. Estación
piloto: **Baqueira Beret**. El usuario es **Javier** (habla español; todo el
trabajo, el código, los comentarios y los textos de la app van en español).

- Web en producción: https://web-six-tan-25.vercel.app (proyecto Vercel `cota9/web`)
- Repositorio: https://github.com/jb-skt/cota (público, rama `main`: los registros de Actions los ve cualquiera)
- Carpeta local: `~/Downloads/meteo-esqui`
- Libro de marca (fuente de verdad del diseño):
  `~/Downloads/COTA_Brand_Book_Studio_v3_ACTUALIZADO.html` (12 MB; leer por partes o con grep)

Documentación: `README.md` (qué es y cómo se ejecuta), `docs/ROADMAP.md`
(siguientes pasos y decisiones pendientes), `docs/MOTOR.md` (motor
meteorológico), `docs/PARTE.md` (el parte de Baqueira, preparado y sin conectar), `docs/COTA_MOUNTAIN_MODEL.md` (validaciones y su evidencia),
`docs/PANORAMA.md` (el mini mundo), `docs/TRAVESIA.md` (piloto, público), `docs/TRAVESIA_RUTAS.md` (plan de «Planifica tu travesía», página aparte), `datos_internos/LEEME.md`, `docs/GUIA_EDITORIAL.md` (cómo se escriben los textos de la app: voz, terminología, sin separadores «·»),
`docs/NUEVA_ESTACION.md` (**la receta para añadir una estación, completa, paso a paso**).

---

## Reglas de trabajo (de Javier, obligatorias)

1. **Todo diseño sigue el libro de marca COTA.** Colores, tipografías y
   componentes salen del libro; si algo no está, se dice en vez de inventarlo.
   El estado operativo nunca se codifica sólo con color (símbolo o palabra
   además); «sin datos» no es «cerrado»; el color de dificultad de una pista
   no indica si está abierta.
2. **Nunca sustituir datos reales por simulados.** Si no hay dato, se dice. Lo
   que es estimación o convención propia se rotula («ESTIMADO», «Previsión»)
   y se explica. No inventar resultados de pruebas ni cifras.
3. **Medir antes de afirmar.** Las afirmaciones sobre precisión tienen su
   evidencia en `datos_cota/*.json`. Un resultado negativo se documenta igual.
4. **SnowSure está rechazada**: no se usan sus herramientas ni sus datos.
5. **Seguridad**: las claves sólo en `.env` (chmod 600, fuera de git). Nunca
   meter contraseñas de Javier en ningún sitio ni pedírselas; nunca pegar un
   token en un ticket o un commit. No cambiar la protección de despliegues de
   Vercel. `.env` y `datos_cota/cota.sqlite` no se versionan.
6. **Sin refactorizaciones no pedidas.** Si algo bloquea, se apunta y se
   sigue con lo demás.
7. **Comprobar antes de entregar**: tests de Python, `node ver_mundo.js` y
   capturas en el navegador para lo visual. Commits en español y explicando el
   porqué; push a `main` cuando el trabajo está verificado.

## Requisitos de producto (decididos por Javier)

- Condiciones actuales y previstas **por sector y por cota** dentro de la
  estación, sobre la montaña real (el mini mundo).
- Viento y visibilidad **«en cristiano»**: ¿se puede esquiar?, ¿ventisca?,
  ¿se ve? Contrastar algún día con el parte de Baqueira.
- **Modelo propio («modelo COTA»)** y enseñar qué dice cada modelo frente a COTA.
- **Plan del día**: recorrido por toda la estación según nieve y tiempo hora a
  hora; los debutantes no salen de su sector, los intermedios cambian cuando
  compensa, los expertos van a todas partes; nadie repite más de 2–3 veces la
  misma pista o remonte salvo condiciones excepcionales; el viento fuerte
  tras una nevada barre el polvo; aparcamientos: Baqueira 1500, Orri, Beret,
  Bonaigua; tiempos de remonte, cola y bajada.
- Todo **automático**: Javier no quiere actualizar nada a mano.
- Pendientes de Javier sin empezar: mapa con zoom/pan, reportes de usuarios
  tipo Waze, sombras/estado de nieve por zona con más detalle, alertas reales.

## Estado (2026-10-15)

- **Pruebas en GitHub Actions** (2026-12-21, rama `pruebas-ci`):
  `.github/workflows/pruebas.yml`, en cada push a una rama y en cada pull
  request, aparte de `prevision.yml`, sin secretos y sin publicar. Cinco
  trabajos a la vez: Python, Node y `ver_mundo.js` en tres bloques (`portada`,
  `paginas`, `planifica`). Medido: 1 min 20 s (en serie serían 4 min y medio; lo
  más largo, `plan_dia.test.mjs`). Comprobado que cada uno se pone rojo con un
  fallo a propósito, ya revertido.
  `ver_mundo.js` monta ahora su propio sitio (`tests/sitio_prueba.cjs`): lo que
  COTA publicó el 21-dic-2026 (`tests/fixtures/sitio`, con nieve y las
  estaciones abiertas) y el reloj del navegador a esa hora, en Madrid. Da lo
  mismo a cualquier hora y en una copia limpia, y no toca `web/`. Si cambia el
  formato de lo que exporta el pipeline: `node tests/sitio_prueba.cjs --graba`,
  un día con nieve y estaciones abiertas. Apartado nuevo de Planifica (8e):
  salida y paradas, cifras contra la suma de sus tramos, la ruta en el mapa,
  noche en refugio, dirección compartida, y en el teléfono, con toques de
  verdad, que un dedo mueve la página y «Ampliar mapa» funciona. `prevision.yml`
  no espera a estas pruebas: lo decide Javier.
- **Usabilidad en el teléfono** (2026-12-15, lo pidió Javier: el mapa de
  Travesía «se queda pillado»; `docs/REVISION_USABILIDAD_2026-12-15.md`).
  Hasta 900 px Travesía se desplaza entera (antes, pantalla fija con la ficha
  en 170 px). En los mapas de Travesía y Planifica un dedo mueve la página y
  dos el mapa; «Ampliar mapa» lo abre a pantalla completa
  (`mundo/mapa_movil.js`). Rótulos de 11 px como mínimo y 44 px para el dedo
  (final de `mundo.css`).
- **Tu estación, elegida la primera vez** (2026-12-14, lo pidió Javier;
  maqueta aprobada el mismo día, rama `eleccion-estacion`). La primera visita
  a la portada abre a pantalla completa «Elige tu estación»
  (`mundo/eleccion.js`): qué hay en COTA en tres puntos (cada sector en tres
  cotas, viento/visibilidad/nieve y el plan del día con las estaciones que lo
  tienen), buscador por estación, valle, pueblo o sector (un sector abre su
  panel), filtro por país, «Más cerca de mí» (ubicación sólo en el
  navegador) y las estaciones por zona geográfica (`datos.js → ZONAS_GEO`, en
  su orden: Pirineo catalán primero, lo pidió Javier) con su perfil a escala y
  sus cotas (`cotas`, comprobadas contra el motor en
  `tests/test_cotas_web.py`). Cada estación lleva `pais` y `zonaGeo`: añadir
  una o un país es tocar `datos.js`. La elección se guarda en
  `localStorage['cota.mi-estacion']` (`datos.js → miEstacion,
  guardaMiEstacion`) y el `<head>` de index.html lleva a su página antes de
  pintar. Sólo la guarda una elección expresa (la pantalla o el botón de la
  cabecera); entrar por un enlace a formigal.html no. Sin `?estacion=`, las
  páginas abren tu estación (`vaSinParametro` decide cuándo los enlaces lo
  llevan). No se enseña a quien llega de otra web (Google: no es un
  intersticial y quien busca Baqueira la ve) ni a robots o Chromium sin
  pantalla. **La cabecera ya no tiene buscador**: el nombre de la estación es
  el botón que abre la elección. Sustituye a lo del 2026-11-14 («la estación
  elegida vale sólo en la visita»). Maqueta:
  `~/Documents/Claude/cota-propuestas/eleccion-estacion.html`.
  Segunda vuelta (el mismo día, lo pidió Javier: «más atractivo», con la
  imagen del libro): portada a sangre con la foto de montaña del libro de
  marca tal cual sale de él (`web/imagenes/montana-amanecer.webp`, 1.650 ×
  929, la mayor que tiene; el `<head>` la precarga en la primera visita), el
  lema de la marca y cuatro cifras (estaciones y países contados de
  `ESTACIONES`; 3 cotas, 14 días, 3 modelos) en lugar de los tres puntos. Para
  cambiar de estación, la foto en franja y sin lema. Tercera vuelta: en
  lugar de las cifras, cuatro secciones con capturas reales (por cota, 14
  días, plan del día, travesía) y
  una bajada animada (skill animate): parallax de la foto, barra de avance y
  captura que flota con scroll-driven animations (sólo si el navegador las
  tiene), y al llegar a cada sección número con máscara, texto escalonado y
  captura que se abre con `clip-path`. Con movimiento reducido, sólo fundidos.
  Quinta vuelta: las capturas pasan a ser demostraciones (`FUNCIONES` en
  eleccion.js): 13 estados reales (`web/imagenes/cota/{cotas,dias,plan}-0..2`,
  `travesia-0..3`, 1.600 px) que se funden uno en otro, con la marca de dónde
  se pulsa; pasan solos cada 3,6 s mientras se ven y se paran al pulsar un
  paso. El texto siempre a la izquierda (Javier no quiere leer en zigzag) y la
  pantalla hasta el borde, fundida con el fondo por una máscara. Para
  rehacerlas, el guion de Playwright tiene que dejar el mismo recorte en
  cada estado y medir el toque en % de la captura.
  Cuarta vuelta: en la portada, en lugar de los botones, el buscador
  directamente (`#elBusca`, combobox ARIA con desplegable al pulsar o
  escribir: nombre, valle, pueblo, alias o sector; flechas, Intro y Esc) y
  dos enlaces, a la lista y a qué hay en COTA. La lista de abajo, igual, con
  su propio filtro (`[data-filtro]`).
  Sexta vuelta (2026-12-15, auditoría de conversión con seis skills,
  `docs/AUDITORIA_LANDING.md`): las estaciones a un toque bajo el buscador
  (`DIRECTAS`, hasta ocho), bloque «Cuánto acierta» de `datos/acierto.json`,
  botón fijo «Elige tu estación» durante la bajada, y en el teléfono capturas
  hechas en un teléfono (`…-m.webp`; `construccion/capturas_landing.cjs` las
  rehace y mide dónde se pulsa). Séptima (el mismo día, Javier: «no me
  gusta el fade»): la captura entera, sin velos y hasta el borde derecho, y se
  pulsa en ella (`puntos` de cada paso en `FUNCIONES`: el que late avanza, los
  demás vuelven atrás). Octava: «Qué hay en COTA» va sobre `--papel`, el fondo
  de la web y de las capturas, para que no se vea dónde acaban (sobre marino
  quedaban pegadas; Javier eligió entre dos maquetas); la portada acaba en la
  cresta real de Baqueira (`CRESTA`), y lo demás sigue en marino. AdSense espera a que se cierre la elección.
- **Pico bajo cada caja de sector** (2026-12-14): fuera el palito gris que
  bajaba de cada caja a su cota alta. Javier probó primero una línea
  horizontal por tramo de sector (bx0–bx1) y no le gustó; de tres maquetas
  (pico, regla en la base, haz de luz) eligió el pico: un triángulo bajo la
  caja, del mismo blanco, que apunta a su sector como un marcador de mapa
  (`mundo.css → .mu-res__caja::after`; en azul señal el sector elegido).
- **Texto propio en el HTML** (2026-12-21, AdSense rechazó la web por
  «Contenido de poco valor»; rama `contenido-adsense`). Cada página de estación
  lleva `<section id="guia">` con su guía por sectores, la previsión de tres días
  escrita y el acceso: `pipeline/textos_estacion.mjs`, que llama
  `paginas_estacion.mjs` (ahora escribe también en `index.html` y en
  `como-funciona.html`, entre las marcas `guia` y `acierto`; en el repositorio
  van vacías: no subirlas rellenas). Páginas nuevas `como-funciona.html` y
  `quien-hace-cota.html`. El pie ya no dice «Prototipo». Detalle en
  `docs/PUBLICIDAD.md`. Pruebas: `tests/textos_estacion.test.mjs`.

- **Menú de seis entradas** (2026-11-30, lo pidió Javier: reducir los títulos
  de arriba para la usabilidad). Hoy, Previsión, Plan, Webcams, Travesía y
  Modelos. Fuera «Estación» (hacía lo mismo que el logo); «El día» pasa a
  «Hoy»; «Planifica tu travesía» sale del menú y se llega desde Travesía (la
  entrada «Travesía» queda marcada en las dos páginas; en escritorio, frase
  bajo el título; en el teléfono, «Planificar una travesía hasta aquí» de cada
  cima). Antes eran 8 y en el teléfono medían 661 px en 375 (tres escondidas);
  ahora 347 px y caben sin recorrer la tira (`mundo.css`, padding 4 px y
  mínimo 44 px por entrada). En escritorio a 1.024 px ya no se corta el reloj.

- **Las pegas, por sector y cota** (2026-12-27, lo pidió Javier: «la propuesta
  de valor de COTA es aterrizar todo por sector»; rama `pegas-sector`).
  «Qué esperar en cada sector» (antes «Dónde y cuándo hay pegas»: Javier no
  quiere «pegas» ni «condicionantes» en pantalla) tiene una fila por sector siempre que el tiempo dé
  alguna, y debajo lo propio de cada uno (`prevision.js → detalleSector`):
  nieve nueva y rachas arriba, en qué cotas hay niebla y a qué horas, y lluvia
  en la base. Sustituye a la fila única «Toda la estación» del 15-nov, que
  queda sólo sin pegas de tiempo. La niebla ya no sale de la visibilidad del
  GFS (una por celda de 25 km, la misma en los cuatro sectores) sino de la
  humedad de los tres modelos a la altura de cada cota (`humedadCota`,
  `meteo.js → HUMEDAD_NUBE`); el GFS sólo dice si es densa. Vale para toda la
  web. Medido en `medicion/niebla_cota.py` (docs/MOTOR.md): mejora, pero entre
  sectores a la misma hora distingue poco.

- **Los próximos fines de semana y «14 días» a la vista** (2026-12-13, lo
  pidió Javier: la gente busca los 14 días para planear sus fines de semana;
  maqueta A + C aprobada). Debajo de la tabla «Por tramos», una tarjeta por
  fin de semana, de viernes a domingo, para el sector y la cota elegidos
  (`semana.js → findesDeLaSemana, fraseFinde, seccionFindes`): una frase
  con las pegas por tramo (las de la tabla; desde el día 8, «tendencia de
  nieve/cielo…», sin valorar pegas), la nieve acumulada si no llega, y por
  día nieve nueva (noche anterior + día), rachas y máxima; fuera del
  horizonte, «Aún sin previsión». La pastilla «Los modelos coinciden /
  discrepan algo / discrepan» sale del acuerdo de temperatura y lo dice en
  su título. En la tabla, viernes a domingo con fondo azul claro (el de
  `.is-sel`: el libro no define uno), sin rótulo (Javier: «con que sea en
  azul, me vale»); la noche del domingo no. Las tarjetas, bajo la tabla
  (Javier, el mismo día). «14 días» en el título de las páginas (también el que pone
  `main.js` y el de `paginas_estacion.mjs`), la descripción, el subtítulo
  del hero, el título de la sección (`cabeceraPrevision`; el sector va
  debajo en `.mu-cap__punto`) y el menú («Previsión» pasa a «14 días»).
- **Webcams** (2026-11-29, lo pidió Javier; rama `webcams`): página
  `web/webcams.html` (`mundo/webcams.js`, `mundo/webcams.css`) con las 18
  cámaras que publica baqueira.es/es/webcams, por sector de COTA (El Bosque,
  de Baqueira 1500, va en Baqueira) y entrada «Webcams» en el menú (oculta
  fuera de Baqueira). Las imágenes no se copian: el navegador las pide al S3
  de la estación (fotos fijas, ~700 KB, hora impresa; el S3 no da CORS) y a
  Roundshot (cuatro panorámicas de 360°: se sigue la redirección de
  `backend.roundshot.com/cams/<id>` y la dirección trae la hora de Madrid).
  Se renuevan cada 10 min con la página a la vista; la web no lo dice
  (Javier, 2026-11-30: ningún texto de cada cuánto se renuevan). El visor de 360° se abre
  en otra pestaña: en un iframe ponía su aviso de cookies de terceros.
  Son imágenes de Baqueira («todos los derechos reservados», aviso legal §5,
  como el parte D-05): se enlazan y se citan, sin autorización expresa ni
  entrada en `cota/registro.py`. **Javier decidió publicarla así el
  2026-11-30.** Si la estación pide otra cosa, se quita la entrada del menú.
  **Lista al día el 2026-12-31: 14 cámaras.** La estación retiró seis (Orri,
  Dossau, las dos de Saumet, Baqueira 1500 y Superior TSD Teso dera Mina: su
  foto daba 403) y añadió «Vista a Cara nord» y «Clot Der Os». Baciver se
  quedó sin cámaras y no sale. La lista va a mano en `mundo/webcams.js`.
  **Ritmo de las imágenes, midiéndose** (del 2026-11-30 13:07 al
  2026-12-07 13:07, Madrid; lo pidió Javier, sin el Mac encendido): repo
  público aparte, https://github.com/jb-skt/cota-webcams (`ritmo.py`;
  `.github/workflows/mide.yml` encadena trabajos de ~6 h; cron horario de
  reserva). Cada 2 min apunta la subida (Last-Modified, ETag) y la hora de
  toma del EXIF de cada foto fija y la toma de cada panorámica; el resumen se
  rehace en cada commit (`datos/resumen.json`). La primera hora se midió en
  el Mac (`datos/*_mac.csv`). Primeras vueltas: las fijas se suben en tandas
  cada 15 min (no todas en cada tanda), con tomas de hasta 35 min antes; la
  de Snowpark tiene el reloj adelantado; Roundshot, cada 10 min.

- **Dominio propio y SEO** (2026-11-28, lo pidió Javier: «desbancar a
  infonieve»; rama `seo-dominio`). Dominio `https://cotameteo.es` en todos los
  `canonical` y `og:`; `web/vercel.json` redirige web-six-tan-25.vercel.app al
  dominio (por eso la rama no se publica hasta que el dominio responda).
  `web/robots.txt`. Una página por zona fuera de Baqueira (`formigal.html`,
  `panticosa.html`, `pagina` en `datos.js → ESTACIONES`) que genera
  `pipeline/paginas_estacion.mjs` desde index.html en cada `actualiza.sh`,
  con `web/sitemap.xml` (no se versionan); llevan `<meta name="cota:estacion">`
  (`datos.js → estacionDePagina`) y la portada con `?estacion=` o con otra
  estación elegida lleva a su página. Título `COTA: el tiempo en <zona> por
  sector y cota`, JSON-LD (`SkiResort`). Los escenarios de demostración y el
  editor van en `<template>` y sólo se ponen con `?demo` o sin previsión.
  Pruebas: `tests/paginas_estacion.test.mjs`.

- **Buscador de Travesía** (2026-11-17, lo pidió Javier: «quiero decir beret
  y que me lleve a esa zona para ver los picos»). El desplegable «Cima» es
  ahora un campo donde se escribe una cima (también por su otro nombre:
  «tuca» da Tuc des Molassi), un refugio o un lugar, en tres grupos (zonas y
  salidas, cimas, refugios); sin acentos y a medio escribir
  (`mundo/travesia_busca.js`, `tests/travesia_busca.test.mjs`). Una **zona**
  es una salida de camptocamp (con las otras salidas a menos de 2,6 km: Plan
  de Beret y l'Orri van juntas) o un pueblo (salidas a menos de 4 km): el
  mapa la encuadra, pinta las salidas con la «P» del plan del día, rellena
  el triángulo de sus cimas y el panel lista, salida por salida, las cimas a
  las que llevan sus itinerarios reseñados, con enlace a Planifica desde esa
  salida (`?ruta=<salida>|`). Si de ninguna sale un itinerario, las cimas en
  línea recta y se dice. Cada cima enseña «Dónde se empieza». Las salidas
  con sus cimas, en `web/datos/travesia_zonas.json` (8 KB, de
  `construccion/travesia_zonas.py`, que `travesia_grafo` llama al acabar;
  así Travesía no carga los 600 KB del grafo). `?zona=salida:<id>` o
  `?zona=pueblo:<nombre>` abren una zona. COTA no sabe si el acceso está
  abierto ni si se puede aparcar, y la ficha lo dice. Radios: convención COTA.
- **Modelo revisado con un mes de datos (2026-11-14)**, `docs/COTA_MOUNTAIN_MODEL.md`
  §5.10–5.12. (1) La posición del sol de `construccion/solar.py` tenía el
  azimut reflejado norte-sur: la nieve por zona veía las caras sur en sombra
  (el plan del día y el panorama usan otra implementación, que estaba bien).
  (2) Las nubes previstas se descuentan con la transmitancia medida en siete
  piranómetros de la XEMA (`solar.py → transmitancia_nubes`, `web/mundo/balance.js`).
  (3) El estado de la nieve sale de un **balance de energía en la superficie**
  (`cota/balance_nieve.py`, copia en `web/mundo/balance.js`, comparadas en
  `tests/balance.test.mjs`): sol, infrarrojo del cielo, aire, viento y manto;
  ve el rehielo nocturno y que el sol funde con el aire bajo cero. Lo usan
  `pipeline/nieve.py` (v2, 72 h por hora) y el plan del día (`ruta.js`,
  umbrales en mm: 1 y 8). Sin validar: la XEMA no mide la superficie.
  (4) Consenso v1.1: media corregida de sesgo, mediana si discrepan.

- **Segunda estación, Formigal-Panticosa** (2026-10-27/28, rama
  `formigal-fase1`; ROADMAP, paso 7). Fase 1: 15 cotas reales (5 valles × 3,
  remontes de OSM + MDT05) en `cota/estaciones.py`; misma ingesta;
  `export_prevision --estacion formigal-panticosa`. Fase 2: dos panoramas
  (Formigal y Panticosa) como escenarios de `construccion/escenario.py`
  (`COTA_ESCENARIO`; sin él, Baqueira idéntico) y buscador de estación y
  sector en la cabecera (`web/mundo/estacion.js`, `?estacion=…&zona=…`;
  Javier lo prefirió al selector segmentado). Fuera de Baqueira no hay Plan, Modelos,
  observación ni nieve por zona; el SAIH Ebro está pendiente (D-19).
  **Panticosa fuera de la web (2026-12-13, Javier: «nadie entra»)**: sin
  zona, panorama ni página (`panticosa.html` redirige a `formigal.html` en
  `vercel.json`); la estación se llama «Formigal» en la web (el
  identificador sigue siendo `formigal-panticosa`). Su sector sigue en el
  motor y en `prevision.json`: da el tiempo a las cimas de ese lado en
  Travesía.
- **Travesía del Valle de Tena** (2026-12-13, lo pidió Javier: «el pack de
  travesía para Formigal»; rama `travesia-tena`; `docs/TRAVESIA.md` →
  «Valle de Tena»). Los mismos scripts de `construccion/travesia*.py`, con
  la zona elegida por `COTA_TRAVESIA=tena` (`construccion/travesia_zona.py`;
  sin ella, la Val d'Aran de siempre). Datos en
  `web/datos/formigal-panticosa/travesia/`; la web elige zona por estación
  (`datos.js → ESTACIONES[…].travesia`, `mundo/travesia_zona.js`). Boletín
  de aludes: el del Pirineo aragonés (entrada siguiente). Al norte de la frontera el MDT05 vale 0: se guarda como sin
  dato y no hay caras ni sol allí.
- **Boletín de aludes del Pirineo aragonés** (2026-12-21, rama
  `aludes-aemet`; `docs/TRAVESIA.md`): para Travesía y Planifica de Tena,
  Benasque y Aragón. Lo hacen AEMET y el Gobierno de Aragón; se lee en
  CAAMLv6 (`cota/boletin_aludes.py`, `pipeline/boletin_aludes.py` →
  `web/datos/aludes_aragon.json`, `web/mundo/aludes.js`). **Activado el
  2026-12-22 sin la autorización de Aragón** (Javier: «Activar ya»; D-30,
  permiso pedido a la vez): si dicen que no, `cota/registro.py →
  aludes_aragon` a PENDIENTE y la web vuelve a enlazarlo. Cada cima, itinerario y tramo lleva **todas** las
  zonas del boletín que toca (`construccion/travesia_aludes.py`). Es
  información de seguridad: el grado sólo sale con el boletín en vigor y
  nunca se rellena por deducción ni con el del día anterior.
- **Tercera estación, Sierra Nevada** (2026-12-08, rama `sierra-nevada`;
  ROADMAP, paso 7 bis; `docs/PANORAMA.md` → «Sierra Nevada»). 5 sectores × 3
  cotas (`construccion/estacion_sierra_nevada.py`), panorama, previsión, plan
  del día, Modelos, nieve por zona y página de webcams. Qué secciones tiene
  cada estación: `datos.js → ESTACIONES[…].tiene` (sustituye a `completa`); el
  menú (`estacion.js → menuDeEstacion`) esconde el resto. El plan es por
  estación (`ruta.js → ESTACION_PLAN, usaEstacion`). Travesía desde el
  2026-12-14 (`COTA_TRAVESIA=nevada`), **sin boletín de aludes oficial**: AEMET
  no lo emite para Sierra Nevada y la página lo dice (`boletin: 'ninguno'`). Termómetros para verificarla: AEMET 5516D (2.856 m) y 5511
  (3.092 m): `cota/aemet.py` (lector), `pipeline/aemet.py` (archivo en
  `verificacion/aemet/`) y `medicion/verificacion_aemet.py` (acierto, aparte
  del Pirineo). Sin `AEMET_API_KEY` sólo se archiva lo previsto. El parte y las
  cámaras sólo se enlazan: el aviso legal de sierranevada.es exige permiso
  escrito (D-27). Su API (`umb.sierranevada.es`) está vetada en su robots.txt:
  no pedirla.
- **Grandvalira, Cerler y Astún-Candanchú** (2026-12-14, ROADMAP paso 7
  ter). Las tres salen de `construccion/osm_estacion.py` (OSM) y
  `construccion/estacion_nueva.py` (genérico: sectores remonte a remonte,
  cotas en el MDT05, que cubre Andorra; comprueba el relieve frente a las
  cimas de OSM). Grandvalira lo tiene todo, Travesía incluida
  (`COTA_TRAVESIA=andorra`, boletín de aludes de meteo.ad sólo enlazado).
  **Formigal y Cerler, completas desde el 2026-12-14** («completalas»): nieve
  por zona, Modelos, plan (Formigal: Sextas, Sarrios, Anayet y Portalet;
  Cerler: El Molino y Ampriu), webcams de Aramón enlazadas y, en Cerler,
  Travesía del Valle de Benasque (`COTA_TRAVESIA=benasque`). La nieve de las
  dos sale del parte de Aramón (`pipeline.parte_aramon [--estacion cerler]`),
  y ese parte manda sobre las fechas en el plan (`parteSimple: true`,
  `ruta.js → estadoPorParte`). **Astún-Candanchú, completa desde el 2026-12-14** (lo pidió
  Javier): nieve por zona, Modelos, plan del día (tres entradas; el plan no
  cambia de estación porque ningún remonte las une: la telecabina de OSM
  está sólo proyectada y queda fuera), webcams de las dos enlazadas y
  Travesía y Planifica del Valle del Aragón (`COTA_TRAVESIA=aragon`).
- **Toda estación nueva entra completa** (Javier, 2026-12-14: «que sea
  siempre la versión completa al máximo detalle»; «el que más completo está
  es BAQUEIRA»): se sigue `docs/NUEVA_ESTACION.md` entera. Lo que no se pueda
  (permiso, sensor) se enlaza, se registra como pendiente y se dice.
- **Partes con candado** (2026-12-14, Javier: «escribe algún código que te
  permita leer automáticamente el parte de la estación»): lectores escritos y
  probados para Grandvalira y Candanchú (`cota/partes_estacion.py`,
  `pipeline/partes_estacion.py`, en `actualiza.sh`) que no piden nada
  mientras su fuente siga PENDIENTE. Astún y Sierra Nevada no tienen página
  que se pueda leer sin permiso (widget con clave; API vetada en robots.txt).
  Cartas sin enviar y qué activar el día del sí: `docs/AUTORIZACIONES.md`.
- **Parte de ATUDEM, publicado sin autorización** (2026-12-14, Javier:
  «publica sin autorización», como las webcams). ATUDEM publica el parte
  resumido de cada estación española (abierta, remontes, pistas, km,
  espesor, tipo de nieve) en una página que responde a cualquier programa;
  su aviso legal (§4) pide permiso escrito, que se le pide a la vez (carta en
  `docs/AUTORIZACIONES.md`). `cota/parte_atudem.py` y
  `pipeline/parte_atudem.py` (una petición, antes de las exportaciones)
  escriben `parte_atudem.json` para Baqueira, Astún-Candanchú y Sierra Nevada
  (`parteAtudem: true` en `datos.js`). Lo usan «La estación hoy»
  (`parte.js → resumenSimple`, que pinta también el parte de Aramón de
  Formigal y Cerler), el plan del día (`estadoPorParte`) y la nieve acumulada
  de Astún-Candanchú y Sierra Nevada (`export_prevision.py → nieve_atudem`;
  Baqueira sigue con el sensor de Bonaigua). La página da una sola hora para
  todas las estaciones, sin fecha, y es la de rehacer la página, no la del
  parte: la web dice «consultado a las» (`hora_propia: false`). La portada lo lee además al momento
  (2026-12-21: `web/api/parte-atudem.mjs`, función de Vercel). **El estado de
  una estación no pasa de 5 minutos** (Javier, 2026-12-27): copia de 3 min en
  Vercel y consulta de la web cada minuto, también Formigal y Cerler
  (`web/api/parte-aramon.mjs`) y también en el plan (`parte.js →
  vigilaParte`). No con GitHub Actions: `docs/PARTE.md`. Si ATUDEM pide que no: `atudem_parte` a
  PENDIENTE y todo vuelve a como estaba.
- overpass-api.de tiene vetado este equipo: las descargas van por
  espejos (`travesia_refugios.OVERPASS`, que usa también `osm_estacion`).
- **Baqueira 2026-27**: los cambios de pistas y el Mirador nuevo van en
  `datos_internos/baqueira_2026_27.json`, encima de OSM
  (`construccion/pistas_geojson.py → aplica_novedades`). Lo trazado a mano
  lleva su precisión y sale como aproximado; cuando OSM lo traiga, manda OSM.
- **La flecha del norte** de la portada la gira `main.js` con la proyección de
  cada panorama (hasta el 2026-12-08 decía «N↑» en todos, y era falso).
- **Revisión editorial (2026-10-30)** con Humanizer (`.agents/skills/humanizer`,
  instalada con `npx skills add blader/humanizer`) y la guía nueva
  `docs/GUIA_EDITORIAL.md`: fuera los «·» de separación en todos los textos
  visibles (124 cambios) y la redacción promocional o de chatbot (lemas,
  «descubre dónde se esquía mejor», «Anticípate a lo que viene», «Ojo:»).
  Los nombres con «·» que traen los datos se formatean al cargar
  (`datos.js → sinPunto, refPunto`; `modelos.js → sinPunto`). Registro
  completo y lo que queda por validar en `docs/REVISION_TEXTOS_2026-10-30.md`.
- **«Dónde y cuándo hay pegas» (2026-10-30)** sustituye a la rejilla «Cómo
  cambiará el tiempo» de «El día» (`prevision.js → pegasDelDia, frasePegas,
  seccionPegas, marcaHoraPegas`). Un día sin pegas eran 36 guiones que repetían
  la primera tarjeta, y el guion valía igual para «sin condicionantes» que
  para «sin datos». Ahora: una frase del día, el selector temporal del libro
  (§12) para mover la montaña y, sólo si los sectores no dicen lo mismo, una
  pista por sector con una barra por pega (icono, nombre y horario; la de
  nivel 2, un tono más oscuro; «Sin datos» con trama). Pulsar una barra elige
  su sector y su primera hora. Maqueta aprobada por Javier antes de hacerlo.
- **2026-10-27: rediseños de UX descartados.** Javier rechazó los rediseños
  del día (map-first, tres vistas, «la montaña»): la portada es la de la
  mañana (`3ad5b5d`). Del día se conservan sólo **Travesía** (ortofoto
  activada al abrir, refugios de OSM con `construccion/travesia_refugios.py`,
  capas explicadas, aviso de aludes reforzado, mapa a toda la altura) y los
  **textos**: lema «El tiempo cambia. Tu plan también», mensaje principal con
  «Ver condiciones de hoy» / «Explorar la previsión», «Condiciones de hoy» y
  «Condicionante» con iconos neutros en lugar de «¿Se esquía?» y del semáforo
  Buena/Regular/Mala (`prevision.js → factor, marcaFactor`; el motor de
  valoración no cambia), encabezados nuevos y Modelos «Distintas
  previsiones. Una decisión informada». Lo descartado sigue en la historia
  (`1e55235`, rama `ux-map-first`) por si se quiere recuperar una pieza.
- **Portada simplificada (2026-10-27).** El mapa no se pulsa: el panel de
  un sector se abre sólo desde su tarjeta. Sin «Ahora» (no hay mediciones
  por zona de la estación hasta que conteste Baqueira). Previsión: sólo la
  tabla, siempre desplegada, sin la tira de días ni los tres días
  observados. El **plan del día** es una página aparte, `web/plan.html`
  (`mundo/plan.js` + `ruta.js`), con planes A y B, hora de empezar, hora de
  acabar o duración y preferencias; los enlaces viejos (`#ruta`, `?aparco`,
  `?plan`…) redirigen allí. Maquetación (2026-10-27, tarde): primero lo que se
  elige, en una tarjeta con una fila por pregunta (Día, Nivel, Salgo de,
  Horario, Preferencias a la vista, etiqueta a la izquierda); después el
  titular, A/B y el resumen; las etapas a la izquierda con el mapa fijo al
  lado (encima en el teléfono); «Lo que el plan no sabe» y el criterio, al final. Travesía: refugios en blanco con su nombre.

- **Portada** (`web/index.html`): mini mundo (panorama del relieve
  real con el tiempo dibujado encima), la sección del sector elegido, «El día
  en la estación» y «Previsión». Cada sector, en su panel (tres cotas, nieve, pistas y
  remontes), que se abre desde los resúmenes del hero, la montaña o, en el
  teléfono, la rejilla de debajo. Mismo menú en todas las páginas: Estación ·
  Ahora · El día · Plan · Previsión · Modelos · Travesía · Planifica tu
  travesía (`web/planifica.html`, desde el 2026-10-30; mapa MapLibre sobre la base del IGN y resumen «Tu recorrido» desde el 2026-11-15; `docs/TRAVESIA_RUTAS.md`).
  **«Modelos» en su propia página** (`web/modelos.html`) desde el 2026-10-26.
  Fase 1 de la auditoría de experiencia (2026-10-26): los escenarios de
  demostración sólo salen con `?demo`; **una sola valoración «¿Se esquía?»**
  (tiempo + nieve acumulada, `prevision.js → seEsquia`) en El día, Previsión
  y Semana; la **nieve acumulada sale una sola vez**, en «El día» (las fichas
  de sector dicen sólo el estado: el espesor por sector exige el parte).
  Fase 2 (2026-10-26): **una sola «Previsión»** (`#prevision`) con dos vistas,
  «Por tramos» (`semana.js`, por defecto, días 1–14) y «Hora a hora»
  (`prevision.js`, días 1–3 con lo observado hacia atrás; sin tabla de días
  4–14, que ya están en tramos), con la misma cabecera
  (`prevision.js → cabeceraPrevision`). **Un solo sector y cota** para toda la
  página (`main.js → app.prev`): lo cambian la tabla, la rejilla del día, el
  mapa y las fichas; se guarda en `localStorage` (`cota.vista.sector`,
  `cota.vista.cota`) y `modelos.html` abre ahí. URL: `prev_sector`,
  `prev_cota`, `prev_paso`, `prev_vista`.
  Fase 3 (2026-10-26): la portada pasa de ~20 a ~6,6 pantallas en móvil.
  «Previsión» abría plegada, con una tira de días (retiradas el
  2026-11-15: la tabla va siempre abierta; `prev_tabla` se borra de los
  enlaces viejos). **El plan
  abre resumido** (titular + «Ver el plan completo», `app.ruta.completo`,
  URL `plan=completo`; `etapa` también lo abre). **Pistas y remontes** van
  dentro del panel de cada sector (`ui.js → inventarioSector`; enlazable con
  `?sector=`). En pantalla estrecha, los **cuatro sectores bajo la montaña**
  (`#chipsSector`, `ui.js → pintaChipsSector`).
  Repaso final (2026-10-26): fuera «Sector a sector» (repetía el hero; las
  cajas del hero son botones que abren el panel); los días de la tira abren
  la tabla por tramos en ese día (`irA`); si todos los días tienen la misma
  pega se dice una vez; «Ahora» pliega cómo se mide y las otras estaciones;
  la nota de la proyección del relieve pasa al crédito. Portada en móvil:
  ~3.700 px (4,6 pantallas).
  Movimiento (2026-10-26): tokens en `mundo.css` (`--ease-out`,
  `--dur-pulsa/corta/panel`; libro §15, curvas de la guía de Emil Kowalski
  porque el libro no las define). Sólo `transform`/`opacity`: el panel entra
  y sale (`@starting-style` + `display allow-discrete`), los botones responden
  al pulsar (`scale(.97)`), la tabla y el plan entran con un fundido WAAPI
  (`main.js → aparece`). Sin `backdrop-filter` sobre el cielo animado.
  Rendimiento: `normaliza`, `partes`, `docLargo` y los tramos van en caché;
  medir con la GPU real exige quitar el tope de 30 fps del modo sin pantalla
  (`--disable-frame-rate-limit --disable-gpu-vsync`).
- **Horizonte de 14 días**: días 1–3 hora a hora (`horas`/`series`, lo que
  usan el panorama y el plan); días 4–14 en `prevision.json → largo` (bloques
  de 6 h; desde el día 8, «Tendencia» por día). Nunca con un solo modelo. El
  IFS se toma sólo de 00/12Z (las de 06/18Z acaban en 144 h) y se baja de la
  réplica de Google Cloud (ver `docs/MOTOR.md` → «Horizonte» y «Costes»).
- **Toda la meteorología sale del motor COTA** (`cota/`): GFS + IFS + ICON-EU,
  bajados a la cota real con su perfil vertical, consenso por media corregida
  de sesgo (v1.1, 2026-11-14; mediana si discrepan más de 3,5 °C). Ver
  `docs/MOTOR.md`. Descenso v1.3 (2026-10-22): las cimas que sobresalen del
  relieve del modelo se mezclan con el aire libre (850–700 hPa).
  `docs/COTA_MOUNTAIN_MODEL.md` §5.9.
- **Automático**: `.github/workflows/prevision.yml` corre `./actualiza.sh` a
  las 05:10, 09:35, 11:40, 17:10 y 23:10 UTC y despliega en Vercel (secreto
  `VERCEL_TOKEN`). La de las 09:35 (2026-11-28, la pidió Javier) trae el IFS
  00Z unas dos horas antes; no antes de las 09:30 UTC, porque el ICON-EU 06Z
  termina hacia las 09:25 y antes se usaría la pasada anterior.
  Si la comprobación falla no publica.
  **El cron de GitHub llega de 2 a 5 h tarde y a veces no llega** (el
  29-nov-2026 la web estuvo 8 h sin actualizar): las horas las dispara un
  cron externo con `workflow_dispatch` y el de GitHub queda de reserva; si
  hubo una actualización buena hace menos de 75 min, el paso «Puntualidad»
  no repite. Cómo montarlo y comprobarlo: `docs/PUNTUALIDAD.md`.
- **Plan del día** (`web/mundo/ruta.js`): búsqueda en haz subida a subida
  sobre el grafo pistas–remontes de OSM (`construccion/rutas_sol.py` →
  `web/datos/pistas_sol.json`), con sol por ladera (horizonte real del MDT05),
  viento, tiempos y colas (`web/mundo/afluencia.js`, estimadas; preparado para
  medidas en `prevision.json → afluencia`).
  **2026-10-28, a petición de Javier («no puede ser que un experto baje por
  verdes»):** la dificultad de OSM en Baqueira es la **escala europea**
  (novice verde, easy azul, intermediate roja, advanced negra, expert negra muy
  difícil, freeride itinerario; «Pla de Baqueira Azul» es `easy`, Luis Arias
  `advanced`) y el plan, el panel y el panorama pintaban `easy` de verde: corregido
  en `ruta.js`, `ui.js`, `mundo.css` y `cota/parte.py`. La nota de cada bajada
  se multiplica por lo que **apetece a cada nivel** (`GUSTO`: el avanzado usa
  las azules sólo para cruzar) y por el **trazado** (`trazado()`: desnivel y
  pendiente; las pistas casi llanas cuentan como caminos). La nieve sin
  transformar va primero (polvo > acumulada > fría > transformada en su punto
  > … > rehelada y derretida). «Evitar negras» quita advanced y expert (antes
  sólo expert). **Plan C · con itinerarios** (sólo avanzado): itinerarios sólo
  a las horas con ≥10 cm de nieve nueva en polvo y buen tiempo; si no, «Hoy
  no» y el motivo; nunca se vuelve al coche por un itinerario. Medido con la
  previsión del 29-oct: el avanzado pasa del 51 % de metros en azules al 30 %
  (con nevada simulada, del 71 % al 17 %); el intermedio, en rojas, del 28 %
  al 30 % (del 18 % al 61 % con la nevada). Convención COTA, sin validar.
- **MeteoAran** (2026-11-14, `docs/METEOARAN.md`, D-24): previsión escrita
  desde Vielha que la gente del valle pidió usar. **Autorizada** (falta
  archivar el texto de la autorización en el registro). `cota/meteoaran.py`
  lee su página; `pipeline/meteoaran.py` publica `web/datos/meteoaran.json`
  (Modelos: su texto tal cual y su cota de nieve frente a la de COTA) y la
  archiva en la rama `verificacion`; `medicion/verificacion_meteoaran.py`
  mide las dos cotas de nieve. Medido: COTA la pone ~340 m más alta; la XEMA
  no decide quién acierta. Su HTML cambia sin avisar: el 20 y el 21-dic-2026 no
  se leyó porque la previsión pasó a llegar detrás de `</main>`; las maquetas
  vistas y cómo recuperar días, en el documento.
- **Fuera de la portada «Cómo se hace esta previsión»** (2026-11-16, lo
  pidió Javier): la franja de tres hechos con el acierto medido y
  `mundo/propuesta.js` se quitan (recuperables de git, `05f302d`). Vuelve a
  valer lo del 2026-11-15: cómo se hace la previsión y cuánto acierta, en
  Modelos. El subtítulo del hero se queda.
- **Carga más rápida e iconos del libro** (2026-11-16, lo pidió Javier).
  Carga: `datos.js → cargar` pide todo a la vez (antes, seis ficheros uno
  tras otro); `index.html` adelanta datos y ráster desde el propio HTML
  (`window.__cota`, que `json()` recoge una vez) y precarga los módulos
  (`modulepreload`: si se añade un módulo a la portada o al plan, añadirlo
  ahí); la portada ya no carga `ruta.js` ni `pistas_sol.json` (horario y
  velocidad de línea viven en `afluencia.js`; `cargar(…, { pistas: false })`)
  y pinta tarjetas, «El día» y previsión sin esperar al ráster del relieve
  (`app.mundo` puede ser null hasta que llega). Láminas con `?v=`: caché
  inmutable en `vercel.json` y copia primero en `sw.js`. Medido con 4G
  simulada en teléfono: tarjetas de 10,3 a 5,2 s, montaña de 11,0 a 8,7 s,
  1.646 → 1.427 KB. Iconos: fuera los de color propios (`ui.js → icono`);
  todo es trazo del libro (§05): racha (`i-gust`), nevada
  (`i-snow-showers`), gota, tipos de remonte en la lista del sector y en los
  vehículos (`i-lift-platter`, `i-lift-jbar`). La luna no está en el libro:
  propia con su mismo trazo.
- **Tarjeta de sector de un vistazo** (2026-11-16, lo pidió Javier: «la mejor
  información pero muy to the point»). `ui.js → cuerpoTarjeta`, la misma
  sobre la montaña y en el teléfono: cielo con la temperatura arriba y en la
  base, el titular del sector, el condicionante del esquí si lo hay (el de
  «El día», `factor(valoraSector)`, en pastilla marina con su icono; si no
  hay, nada) y dos o tres cifras con icono (rachas arriba, visibilidad y lo
  que cae). Con parte, estado y pistas abiertas; los remontes, en el panel
  (con ellos la caja pisaba a la de al lado). Sin la nota de 0 a 100.
- **Remontes con un solo reloj** (2026-11-16, `web/mundo/vida.js`,
  `docs/PANORAMA.md` → «La vida de la estación»): todo a 6× la realidad,
  cada remonte a la velocidad de línea de su tipo, con ida y vuelta, y sólo
  con parte «abierto». **Sin esquiadores desde el 2026-12-14** (Javier:
  «quítalos siempre, bórralos del código, no me gustan»): salían con la
  estación cerrada.
- **Pistas y remontes del sector, como los cuenta Baqueira** (2026-11-16, lo
  pidió Javier: «es de donde podremos beber la información»). `ui.js →
  inventario` (uno solo, con parte o sin él; sustituye a `inventarioParte` e
  `inventarioSector`): contadores «Pistas 3/42», «Remontes», «Accesos» y
  «Parkings» que despliegan su lista en dos columnas, con la marca de
  dificultad por forma y color y las columnas Estado y Pisada (visto bueno,
  aspa, raya, guion, cada uno con su palabra oculta). Sin parte, «–/44» y
  «sin datos». Se ve con `?sector=baqueira&demo=parte`.
- **Dónde se esquía mejor** (2026-11-15, encargo de Javier «Ski Conditions /
  Route Intelligence»; `docs/MOTOR.md` → «Puntuación de esquí y ranking»).
  `valoraCota` da además la nota del tiempo de 0 a 100 (`prevision.js →
  puntuaTiempo`, pesos en `PUNTUACION`); `ruta.js → condicionesPistas` es la
  única fuente de nieve y tiempo por pista y hora (plan y ranking);
  `web/mundo/condiciones.js` hace las celdas sector × cota × hora, la
  fiabilidad (índice de datos y consenso, no probabilidad), el ranking, las
  ventanas. El plan usa la nota continua del tiempo y enseña
  nota media, comparación entre alternativas y «De qué depende». **Fuera de
  la portada (2026-11-16, Javier):** el bloque `#mejor` y la nota por cota de
  las tarjetas de sector se quitaron; la portada vuelve a ser la de antes y
  la puntuación queda por detrás, para el plan del día. Sin nieve
  acumulada, «Simulado». **Sin calibrar.** Sin escala de color nueva: número
  y barra. Reabre la nota de calidad descartada el 2026-10-27, a petición.
  Pruebas: `tests/condiciones.test.mjs` (11).
- **Relieve con sombras arrojadas y página más suave** (2026-11-15, lo pidió
  Javier). Láminas de Baqueira regeneradas (`construccion/relieve_render.py`,
  ~1 min): sombras arrojadas reales sobre el MDT05, luz dorada con el sol
  bajo, pueblo encendido de noche y bosque menos uniforme
  (`docs/PANORAMA.md` → «Las luces del relieve»). Formigal y Panticosa, sin
  regenerar. `ver_mundo.js` exige más de 40 niveles de contraste y a las
  11:40 hay 40,4 (antes 40,6): va justo, y a las 13:00 ya no llegaba antes.
  Movimiento: fundido entre páginas con la cabecera quieta (`@view-transition`
  en `mundo.css`; donde el navegador no lo tiene, como siempre), los
  desplegables entran con fundido sin animar la altura, y las cifras de «El
  día» y la tabla funden al cambiar de día, sector o cota.
- **Montaña más viva** (2026-11-15, lo pidió Javier: «más chulo y
  realista»), todo en `web/mundo/cielo.js` y sin tocar las láminas: sombras
  de nube que cruzan el relieve con el viento de arriba cuando hay nubes y
  claros (`_preparaSombraViajera`), resplandor del cielo hacia el sol y
  fundido de 650 ms entre momentos (`aplica → _resto`). Detalle y lo que es
  convención, en `docs/PANORAMA.md`. Coste de dibujo en `ver_mundo.js`:
  1,17 ms por fotograma (ese escenario no lleva sombras viajeras).
  Trampa: el panel de vista previa de Claude dibuja el relieve debajo del
  cielo y la montaña parece borrada; mirar con Playwright.
- **Repaso completo de la web** (2026-11-15, lo pidió Javier: «versión final
  de uso»; dejó a criterio las decisiones pendientes). **Sin cobertura**:
  `web/sw.js` guarda lo que se pide al propio dominio y lo devuelve si la red
  falla o tarda más de 6 s; siempre la red primero, así un despliegue se ve a
  la primera (medido con Playwright sin red: portada, plan y modelos cargan).
  `mundo/conexion.js` lo registra en todas las páginas y pone la franja «Sin
  conexión» bajo la cabecera. **Previsión sin actualizar**: pasadas 13 h la
  píldora del hero dice «Datos de hace…» con rombo ámbar (`ui.js →
  pintaEstado`). **Pegas**: si los cuatro sectores dicen lo mismo, una sola
  fila «Toda la estación» (matiza la fila por sector del 14-nov: eran cuatro
  iguales); con una sola hora por delante, sin selector de hora. **Modelos**:
  la frase de las próximas horas, sin paréntesis de horas. Enlace «Saltar al
  contenido» y `main#contenido` en todas las páginas, pie con fuentes en el
  Plan, `web/404.html` y la copia sin conexión anotada en la política de
  privacidad. Franja «Cómo se hace esta previsión»: se queda. Propuesto y sin
  hacer porque el libro no lo define: barra de navegación inferior en el
  teléfono (el menú de siete entradas sigue recorriéndose de lado).
  Trampa: con `python -m http.server` el navegador guarda las páginas un
  rato; en Vercel no (`max-age=0`).
- **Portada: qué es COTA, a la vista** (2026-11-15, lo pidió Javier: que se
  entienda la propuesta y lo que la distingue sin inundar). Subtítulo del
  hero «Previsión propia por sector: cima, media ladera y base». Franja
  «Cómo se hace esta previsión» entre el sector y «El día» (`#propuesta`,
  `mundo/propuesta.js`): por sector y cota, 3 modelos en 1 previsión y el
  acierto medido, que sale de `datos/acierto.json` y no se enseña si no se
  lee o si aún no hay días suficientes. Tarjetas de sector: «2° a 2.506 m» y,
  en el teléfono, el viento «en cristiano» (y la visibilidad si no es buena),
  que sólo estaban en escritorio. En el teléfono la píldora dice «Actualizada
  hace…» en vez de «Previsión». Las cajas del hero ya no tapan el subtítulo a
  1.024 px. Matiza lo del mismo día («cómo se hace la previsión está en
  Modelos»); Javier lo dejó a criterio y se queda.
- **Plan del día, revisión de uso y de código** (2026-11-15, lo pidió Javier):
  en el teléfono el formulario ocupaba la primera pantalla; ahora se ven el
  día, lo elegido en una línea con «Cambiar» y el plan (`ruta.js →
  configAbierta`; en escritorio, el formulario entero como antes). Horas en
  listas de cuarto de hora en vez del campo de hora (que avisaba a media
  escritura); el foco vuelve al control tras repintar (`focoDe`); sólo se
  anuncia el titular (`#rutaEstado`). «Sin pausa para comer» (`sinComida`,
  `plan_sin_comer`), «Compartir este plan» con un enlace que lo dice todo
  (`plan.js → enlaceCompleto`; el de la barra calla lo habitual y otro
  navegador enseñaba otro plan), marcas del mapa pulsables, criterio plegado
  en «Cómo se calcula el plan», titular sin repetir la tarjeta, hora de
  llegada al coche en el resumen. Arreglos: la pausa para comer alargaba el
  plan más allá de la hora de acabar (de 10 a 14 salía hasta las 14:36); hoy
  el formulario podía enseñar una hora de inicio ya pasada; un fallo del
  cálculo dejaba la página en «Calculando»; «Rabadá BIS;Rabadá baby». Al
  volver a la pestaña se repinta y, pasada media hora, se recargan los datos.
  Pruebas nuevas: `tests/plan_dia.test.mjs` (12, los requisitos del plan
  sobre los datos publicados; ~45 s).
- **Limpieza del código** (2026-11-15, lo pidió Javier: «seamos pulcros»):
  fuera lo que ya no estaba en marcha. Web: `ahora.js`, la tira de días y la
  tabla plegable de la previsión, `precalculaRuta` (el plan ya no está en la
  portada), las zonas invisibles de la montaña, la fila y los datos de acuerdo
  entre modelos en la tabla por tramos y 77 líneas de CSS sin uso. Python:
  `cota/api.py` (la API local de la primera fase; nada la arrancaba) con sus
  pruebas, las funciones que sólo ella usaba, una `velo_dominio` duplicada en
  `relieve_render.py` y ~40 imports sin uso (pyflakes queda limpio). Las
  herramientas manuales de `construccion/` y `medicion/` se quedan: rehacen el
  terreno y la evidencia. Todo es recuperable de git.
- **Portada más limpia** (2026-11-15, lo pidió Javier): en la portada todo es
  previsión, así que **sólo se rotula lo que no lo es** (Observado, Estimado,
  Simulado, Demo, Parte); fuera el «Previsto» de cada tarjeta, la píldora
  «Previsión» de los antetítulos, el subtítulo del método, el crédito largo y
  las notas de «no es el parte». La coincidencia entre modelos (fila
  «Modelos» y su leyenda) sólo está en Modelos. «Cómo se lee» de la tabla,
  plegado. Sin el botón de ajustes (cielo animado, curvas y pistas en gris
  siempre). Los rótulos de la tabla parten línea: con `nowrap` la columna
  crecía en pantallas grandes y tapaba el título del tramo.
- **Política de privacidad** (2026-11-15, `web/privacidad.html`): redactada,
  con `noindex` y **sin enlazar** hasta que Javier ponga responsable y
  contacto (marcados «pendiente»). Revisión legal recomendada.
- **Publicidad preparada** (2026-11-14, `docs/PUBLICIDAD.md`): cuatro huecos
  (portada en medio y al final, plan, modelos; nunca en hero, sector,
  Travesía ni Planifica) que `web/mundo/publicidad.js` deja ocultos y sin
  pedir nada a Google mientras `CLIENTE` sea null. `?publi=prueba` los
  enseña. Falta la cuenta de AdSense, que exige dominio propio, política de
  privacidad y aviso de consentimiento.
- **Sector como sección de la página** (2026-11-14, lo pidió Javier): pulsar
  una tarjeta de sector ya no abre una ventana flotante ni ilumina la montaña;
  marca la tarjeta y la página baja con un movimiento suave
  (`main.js → bajaA`, curva de aceleración y frenada, 0,45–0,9 s) hasta
  `#panelSector`, una sección entre la barra de «Momento» y «El día» con todo
  lo que tenía la ventana, en dos columnas en escritorio. Cerrar vuelve a las
  tarjetas. «Dónde y cuándo hay pegas» enseña siempre una fila por sector; si
  un sector no tiene pegas, «Todo bien». Cabecera con el símbolo del libro
  (cinco curvas de nivel), el mismo del icono.
- **Arreglos previos al lanzamiento** (2026-11-14,
  `docs/REVISION_USABILIDAD_2026-11-14.md`): los enlaces a `#hoy` y
  `#prevision` desde otra página vuelven al ancla tras pintar
  (`main.js → vuelveAlAncla`); la estación elegida vale sólo en la visita
  (`sessionStorage`; desde el 2026-12-14, tu estación se guarda: ver arriba); favicon, iconos, miniatura
  para compartir y manifest (`construccion/iconos.js`, libro cap. 16; las
  `og:` llevan el dominio propio desde el 2026-11-28); en el teléfono el buscador es una lupa,
  el menú se desvanece por la derecha y el titular del hero cabe en una
  línea; el selector de «pegas» se quita cuando nada cambia en el día.
- **Parte como lo enseña la estación** (2026-11-14, `docs/PARTE.md` → «Visto el
  14 de noviembre»): la web de Baqueira ya publica por sector «Parte de viento»
  y «Parte de nieve» (escalas de cinco puntos, relieve), cada pista con su
  pisado y dos sensores en Baqueira (1800 y 2500). COTA lo replica en el panel
  (`ui.js → parteSector`, columnas Pisada y Estado en `inventarioParte`) y en
  «La estación hoy» (km pisados). Sus JSON dan 200 a un navegador y 403 a
  cualquier otro `User-Agent`, sin CORS; el candado D-05
  sigue. Ver con `?demo=parte`.
- **Parte de Baqueira preparado y sin conectar** (2026-10-28, `docs/PARTE.md`):
  `cota/parte.py` (normaliza, cruza con OSM, filtra sensores),
  `pipeline/parte.py` (en `actualiza.sh`; `--archiva` en el workflow) y
  `web/mundo/parte.js` (vigencia de 90 min, pintado en hero, panel, «La
  estación hoy», plan y vehículos). Candado: `cota/registro.py →
  baqueira_parte` PENDIENTE; mientras, `parte.json` dice
  `pendiente_autorizacion`, no se pide nada a la estación y la apertura es
  «sin datos». Ver con `?demo=parte` (parte inventado, rotulado «Demo»).
  Fuera de su web la estación responde 403 a lo que no es un navegador.
- **Ahora mismo · Observado** (2026-10-22; la sección se quitó de la portada el
  2026-10-27 y `ahora.js` se borró el 2026-11-15, recuperable de git): lo que mide la XEMA en Bonaigua (y Lac Redon, Sasseuva, Bonabé),
  pedido por el NAVEGADOR al portal de datos abiertos cada 10 min, sin pasar
  por el motor ni por las actualizaciones. Medido: misma lectura y mismo
  retraso (20–50 min, una cada media hora) que la API de Meteocat, y ésta es
  abierta, sin clave ni cupo y con CORS. El cielo se deduce de la radiación
  medida (rotulado). Sin conexión o sin lecturas, lo dice.
- **Por tramos** (2026-10-22 como «La semana de un vistazo»; desde el
  2026-10-26 es la vista por defecto de «Previsión», `web/mundo/semana.js`): toda la previsión en una tabla por tramos
  (mañana 9–13, tarde 13–17, noche 17–9) hasta el día 7 y la tendencia hasta
  el 14, por sector y cota, con «¿Se esquía?» (tiempo + nieve acumulada) y
  el acuerdo entre modelos. Inspirada en snow-forecast. Sin escalas de color
  nuevas: el libro de marca no define escalas de temperatura ni de nieve.
- **Sin nieve no hay día de esquí** (2026-10-22): `prevision.json →
  nieve_suelo` es la mediana de 12 h del sensor de nieve de Bonaigua (XEMA,
  `pipeline/observado.py → nieve_en_suelo`). Menos de 10 cm = sin nieve
  (ruido medido del sensor); menos de 30 cm = poca (convención). En esos dos
  casos «El día en la estación» dice que no se puede esquiar (`prevision.js →
  sueloDelDia`). Para días futuros suma la nieve prevista. «Sin datos» no
  cuenta como «sin nieve». **El plan del día no se calcula** sin nieve, con
  poca o con la estación cerrada según su parte: dice cuánta nieve marca el
  sensor, que el plan saldrá cuando la haya y, si la previsión trae nieve
  suficiente otro día, lleva a ese día (2026-11-28, lo pidió Javier; del
  2026-10-23 a entonces enseñaba un recorrido «Simulado»). Con un parte de
  ese día que da remontes abiertos, se calcula aunque el sensor marque poca.
  Hoy, el pie de la tarjeta «Nieve acumulada» dice cuánto ha subido o bajado
  el sensor en las últimas 48 h (2026-12-14, lo pidió Javier:
  `nieve_suelo.cambio_48h_cm`, mediana de 12 h contra la de 48 h antes;
  `prevision.js → cambio48`). Es la subida del espesor, no lo nevado. Sale en
  el primer día de la tarjeta: hoy y, de noche, mañana (2026-12-15).
  Fuera de temporada se ve el plan con `?demo=parte` antes de las 16 h.
- **Con la estación cerrada no hay plan** (2026-12-14, Javier: «si la
  estación está cerrada NO PUEDES proponer plan del día»). Cada estación con
  plan lleva las fechas que ha ANUNCIADO, con fuente y día leído
  (`ruta.js → ESTACION_PLAN[…].temporada`, `cerradaPorTemporada`): antes de
  abrir, después de cerrar o sin fecha de apertura (`abre: null`), el plan
  dice «La estación está cerrada» y cuándo abre, y no calcula nada. **Hay que
  tenerlas al día**: las estaciones las mueven con la nieve (Baqueira, del 28
  de noviembre al 5 y al 19 de diciembre de 2026). Un parte del día con
  pistas abiertas manda sobre ellas. Fechas del 2026-12-14: Baqueira 19 dic –
  4 abr (baqueira.es da 403: la fecha, de Nevasport); Sierra Nevada sin fecha
  para esquiar (cierre 25 abr); Grandvalira 4 dic – 4 abr (grandvalira.com);
  Astún-Candanchú abrió el 4 dic y cerró el 11 a la espera de nieve, sin
  fecha de reapertura ni de cierre (`pausa`, astuncandanchu.com); Formigal
  aplazó la apertura el 3 dic sin fecha (aviso de Aramón); Cerler abierta (su
  parte del 14 dic: 10 remontes).
  Grandvalira abrió por sectores: sin parte, el plan supone abierto todo.
- **Formigal: la nieve acumulada sale del parte de la estación** (2026-11-28,
  `docs/PARTE.md` → «Formigal-Panticosa»): sin sensor abierto, decir «sin
  datos» era falso, porque Aramón publica el espesor en su parte
  (`cota/parte_aramon.py`, `pipeline/parte_aramon.py` en `actualiza.sh` antes
  de exportar Formigal, `export_prevision.py → nieve_aramon`). Fuente
  `cota/registro.py → aramon_parte` APROBADA por Javier el mismo día (sin
  licencia publicada; si Aramón pide otra cosa, vuelve a PENDIENTE y la web
  dice «Sin sensor de nieve abierto: el espesor lo da el parte de la
  estación»). Siempre enlaza el parte (`prevision.js → sinDatoNieve`,
  `enlaceParte`). Con la estación cerrada, «Estación cerrada según su parte del…» (su «0/0» no es una
  medida); abierta, el máximo del parte con su hora. Pruebas:
  `tests/test_parte_aramon.py`.
- **Sólo pistas pisadas** (2026-11-28, lo pidió Javier: «para los
  principiantes les vendrá mejor pistas pisadas»). `parte.js → paraRuta`
  devuelve además `pisado` (tramos de las pistas abiertas sin pisar o
  pisadas en parte; un tramo compartido con una pisada se queda) y el plan
  tiene la preferencia «Sólo pistas pisadas» (`ruta.js → quierePisadas`,
  `soloPisadas` en `calculaRuta`, `plan_pisadas` en la URL, guardada en
  `cota.ruta.prefs`): marcada de entrada para el principiante, a elegir para
  todos. Sólo vale con el parte de ese día; sin él, la casilla sale
  desactivada y explica que COTA aún no lee el parte (D-05).
- **Verificación automática** (desde el 2026-10-15): cada actualización
  archiva lo que dice cada modelo en los 7 termómetros de la XEMA en la rama
  `verificacion` y mide el consenso contra la observación
  (`verificacion/resultado.json` en esa rama). Desde el 2026-10-16 guarda
  también lo medido en la XEMA, día a día (`verificacion/observado/`,
  `pipeline/archiva_observado.py`): el histórico propio que lee la
  verificación. Con 30 días se deciden D-07,
  D-11 y D-12. Ver `docs/MOTOR.md` → «Verificación».
- **Meteocat** (desde el 2026-10-21, `pipeline/meteocat.py`): predicción
  municipal horaria de Naut Aran en «Modelos», al lado de COTA en el mismo
  punto (Salardú, 1.253 m). **Todo el año** desde el 2026-10-22 (lo pidió
  Javier: el cupo es mensual, lo que no se gasta se pierde, y el archivo es
  lo que sirve para el modelo); antes sólo en temporada. Se archiva también
  Vielha, junto a la XEMA YN, para medir si Meteocat acierta frente a COTA.
  3 consultas al día de un cupo de 100 al mes; si a ese ritmo fuera a sobrar
  cupo a fin de mes, una por actualización (`pipeline/meteocat.py →
  sobra_cupo`). Javier informó al SMC el 2026-10-21 de la publicación.
- **Tasa de acierto** (`medicion/acierto.py`): temperatura ±2 °C, categoría
  de viento y «precipita o no» en 3 h, por día; se publica en la web
  (Modelos → «¿Acierta?», `web/datos/acierto.json`). Primer día (15-oct, 30
  casos, seco y en calma): temperatura 73 %, viento 83 %, precipitación sin
  medir. Referencia previa (sólo GFS, 637 casos): ±2 °C del 41 % crudo al
  66 % con el descenso.

## Estructura

```
web/                 lo que se publica (Vercel despliega esta carpeta)
  index.html         la página
  mundo/             módulos ES: main, datos, meteo, prevision, semana, ruta, afluencia,
                     vida, ui, panorama, cielo
  modelos.js/.css    sección «Modelos»
  datos/             SÓLO lo que carga el navegador (lo exige un test)
cota/                motor: conectores, ingesta, descenso, consenso, registro de
                     licencias, almacén SQLite, escritura atómica
pipeline/            lo diario: export_prevision, export_modelos, nieve,
                     comprueba_publicacion, archiva_verificacion
                     (ejecutar con python -m pipeline.x)
construccion/        relieve, geometría, sol y grafo: dem_descarga, export_mapa,
                     pistas_geojson, dem_lugares, osm_paisaje, panorama,
                     relieve_render, solar, rutas_sol   (se rehace si cambia el terreno)
medicion/            validaciones contra la XEMA: obs_xema, validacion_descenso,
                     inversion_termica, mezcla_modelos, comparativa_pipelines, aire_libre,
                     verificacion_consenso (sobre el archivo propio), …
verificacion/        (ignorada en main) la rama `verificacion` montada con git worktree
datos_cota/          base SQLite (no versionada), caché HTTP y evidencia *.json (versionada)
datos_internos/      entradas de construcción versionadas que no se publican
cache/               descargas regenerables (MDT, XEMA, OSM, Open-Meteo) — no versionado
tests/               unittest de Python (380 pruebas) y node --test (81)
ver_mundo.js         prueba visual y funcional de la página con Playwright (su sitio: tests/sitio_prueba.cjs)
actualiza.sh         ingesta + exportación + comprobación (lo que corre el workflow)
```

## Comandos

```bash
cd ~/Downloads/meteo-esqui
python3 -m http.server 8420 --directory web        # servir la web → http://localhost:8420/
.venv/bin/python -m unittest discover -s tests -t . # tests
node --test tests/travesia_ruta.test.mjs              # lógica de Planifica tu travesía
node --test tests/travesia_busca.test.mjs             # buscador de Travesía (cima, refugio o lugar)
node --test tests/plan_dia.test.mjs                   # requisitos del plan del día (~45 s)
node --test tests/condiciones.test.mjs                # puntuación, fiabilidad, ranking y ventanas
node --test tests/paginas_estacion.test.mjs           # páginas de estación, sitemap y dominio
node --test tests/aludes.test.mjs                    # boletín de aludes del Pirineo aragonés: qué dice la web
node --test tests/*.test.mjs                          # todas las de Node (~1 min)
node ver_mundo.js                                    # prueba visual, con su propio sitio y su reloj (~2 min)
node ver_mundo.js --solo planifica                   # un bloque: portada, paginas o planifica
URL=http://localhost:8420/ node ver_mundo.js         # contra un servidor en marcha, con sus datos y la hora de ahora
./actualiza.sh                                       # previsión fresca en local
gh workflow run prevision.yml --repo jb-skt/cota     # actualizar y publicar ya
```

Despliegue manual (normalmente lo hace el workflow): copiar `web/` fuera del
repo y `npx vercel deploy --prod --yes` desde la copia. Desde dentro del repo
Vercel bloquea el despliegue porque el autor de los commits es el email por
defecto del Mac, que no es miembro del equipo. Con npm hace falta
`npm_config_cache` en una carpeta propia (la caché de npm del usuario tiene
permisos rotos).

## Datos y fuentes

- Relieve: IGN MDT05 (CC BY 4.0) → `cache/dem/mosaico.npz`.
- Pistas, remontes, bosque, edificios: OpenStreetMap (ODbL), versionados en `datos_internos/`.
- Modelos: NOAA GFS, ECMWF IFS, DWD ICON-EU (ver licencias en `cota/registro.py`).
- Observación para validar: Meteocat XEMA (sin clave para el histórico; ver `medicion/obs_xema.py`).
- Predicción oficial: API de Meteocat (`METEOCAT_API_KEY`, alta personal hasta el 31-10-2027;
  condiciones en `cota/registro.py → meteocat_api`: no alterar, citar, no dar a terceros).
- Credenciales en `.env` (ver `.env.example`): `METEOCAT_API_KEY`, `AEMET_API_KEY`,
  `METEOFRANCE_CLIENT_ID` / `_CLIENT_SECRET` / `_APPLICATION_ID` / `_TOKEN`.
  Météo-France OAuth2 pendiente del `client_secret`. AEMET no sirve para esto.

## Lo medido que hay que saber (detalle en docs/COTA_MOUNTAIN_MODEL.md)

- Descenso por perfil vertical: el error baja un 41 % frente al modelo crudo
  (637 casos XEMA); gana al descenso de Open-Meteo en 421 de 637.
- **Aire libre en las cimas (v1.3)**: el error del consenso baja de 1,86 a
  1,22 °C en el invierno 2025-26 (20.318 casos) y de 1,37 a 1,07 en octubre
  de 2026; el sesgo de madrugada en cimas, de −2,2 a +0,3 °C. Valles sin
  cambio (Vielha sigue en ~2 °C: inversión). `medicion/aire_libre.py`.
- Techo del método «sólo altitud»: 1,26 °C (la v1.3 lo rebaja porque ya no
  mira sólo la altitud). La mezcla de 6 modelos de
  Open-Meteo da 1,30. La ventaja de COTA no es un grado escondido: es licencia,
  procedencia por dato e incertidumbre declarada.
- Consenso con 31 días y tres modelos (§5.12): la media corregida de sesgo
  gana a la mediana fuera de muestra, 1,13 → 1,09 °C y ±2 °C del 85,0 al
  86,2 %. Sesgos: GFS −0,43, IFS +0,26, ICON-EU +0,62 °C. **Retirada en la v1.2
  (2026-12-13, §5.16)**: con 60 días el sesgo cambia con el tiempo que hace y
  corregirlo empeora fuera de muestra; `consenso.SESGO_MEDIDO` está vacío.
  Lo de §5.5 (la media de GFS+ICON-EU empeora) era de 28 casos y dos modelos.
- Con 39 días (§5.14, 2026-11-22): la v1.1 gana también en los días que no
  vio; corregir el sesgo por hora, altitud, plazo o ventana reciente no gana a
  la global. Viento: la media de los tres acierta ~2 puntos más que la
  mediana publicada, sin ser firme aún; se mide a diario (D-26, Javier: seguir
  midiendo). Ningún modelo prevé las ventiscas de las crestas (0 de 68).
- Con 45 días (§5.15, 2026-11-28): la **banda de Modelos** es ahora la medida
  sobre el consenso (`consenso.BANDA_MEDIDA`, ±1,1 °C si coinciden a ±2,2 si
  discrepan a más de 78 h), con el 67 % dentro fuera de muestra; la anterior,
  ±2,1 °C fija, contenía el 85 % y la web decía 70 %. La última lectura de la
  XEMA corrige su propio termómetro (0–3 h: 1,24 → 0,76 °C) pero no las cotas
  sin termómetro (correlación 0,22 entre sitios): no se aplica.
- Inversión térmica: frecuente en invierno (13,8 % de diciembre en valle).
- Cota de nieve: la XEMA NO permite medirla (resultado negativo documentado).
  `cotaNieve = isocero − 200 m` sigue siendo convención.
- D-15 (gradiente sólo con niveles sobre el terreno) no se puede medir hoy:
  de 925/900/850/700 hPa sólo 700 queda por encima del terreno de los tres
  modelos. Haría falta ingerir 600/500 hPa.
- Modelo de nieve (fusión): r ≈ 0,39 con cualquier juego de factores; el
  espesor lo gobierna el asentamiento por temperatura y ningún modelo de
  fusión, tampoco el balance, lo explica mejor (§5.11). El estado de nieve es
  estimación sin validar. En el índice antiguo el sol ponía el 8 % de la
  fusión; en el balance es la fuente principal.
- Radiación (§5.10): transparencia 0,75 en cinco estaciones y cinco meses;
  nubes por niveles, error 188 → 87 W/m² fuera de muestra; el cielo
  despejado sobrestimaba la energía del día un 66 %.

## Ahorro de tokens (cómo trabajar aquí)

- **Datos generados: nunca enteros.** `web/datos/*.json` pesa 80–200 KB cada uno
  (panorama, pistas_sol, prevision, modelos). Están bloqueados para lectura en
  `.claude/settings.json`; se inspeccionan con un `python -c` que imprima sólo
  las claves o los valores que hacen falta.
- **Documentos y código grandes, por trozos.** `docs/COTA_MOUNTAIN_MODEL.md`
  (45 KB), `web/mundo/ruta.js` (51 KB), `web/modelos.js` (41 KB): primero
  `grep -n` del apartado o la función, después leer sólo esas líneas.
- **Salidas cortas.** Tests con `| tail -3`; `ver_mundo.js` con
  `| grep -E "Fallos|mal "`; logs de GitHub filtrados con `grep`.
- **Capturas a media escala** (`scale: 0.5`) salvo que haga falta leer texto
  pequeño, y una sola por comprobación.
- **Probar la lógica en Node antes que en el navegador**: copiar `web/mundo/*.js`
  a una carpeta temporal con `package.json` `{"type":"module"}` y ejecutar un
  script de prueba es mucho más barato que capturas.
- **Esperas sin sondeo**: `gh run watch` o un bucle `until` en segundo plano,
  no consultas repetidas.

## Trampas conocidas

- **`web/datos/prevision.json` del repo es viejo** (lo actualiza el workflow
  al desplegar, no en git), y el de cada estación también: pasados sus tres
  días, `plan.html` no tiene día que planear (desde el 2026-12-22 lo dice:
  «No hay previsión vigente» y hasta qué día llegaba; antes salía vacío). Así falló el 2026-12-15 el plan de Sierra Nevada
  («no sale Pradollano»): era el dato, que acababa el día 10; con el mismo
  código y el reloj en el 8 sale. `node ver_mundo.js` ya no depende de esto
  (lleva sus datos); con `URL=…` contra `web/` tal cual, sí. Para mirar a mano,
  `./actualiza.sh` o bajar el publicado (`/datos/prevision.json` de la web) a
  una copia de `web/`.
- **Navegador de las pruebas en GitHub**: `ubuntu-24.04` fijo. `ubuntu-latest`
  ya es la 26.04 y Playwright 1.56 no tiene Chromium para ella.

- **Fluidez** (medido el 2026-10-23 con la GPU del Mac de 2017: Playwright con
  `channel: 'chromium'` y `--use-angle=metal`; el headless por defecto rasteriza
  por software y engaña): no rehacer con `innerHTML` lo que no cambia (plan y
  semana se saltan si su firma es igual, `main.js → igualQueLoPintado`; la tabla
  de previsión y el plan cambian sólo el resaltado al cambiar de hora o de
  tramo); medir todo y luego escribir; no reasignar `width` de un lienzo que no
  cambia de tamaño; las secciones de abajo llevan `content-visibility: auto`
  (sin eso, abrir un tramo repintaba la página entera en cada fotograma).
- Horas de `prevision.json`: `horas` en reloj de Madrid, `horas_utc` en UTC. En
  el navegador, convertir con `instanteDe()` (datos.js), nunca `new Date(hora)`.
- Crear un `Intl.DateTimeFormat` cuesta milisegundos: se guardan en caché.
- Una pasada del GFS sólo cuenta si ya está su paso f384 (si no, la anterior):
  lanzar el workflow a mano poco después de las horas programadas ya no corta
  la previsión. El ICON-EU hace lo mismo con su paso 120; el
  IFS mira sólo el paso 0.
- GFS/ICON-EU nubosidad en %, IFS en fracción. ICON-EU: sólo pasadas largas
  (00/06/12/18Z). ECMWF da 429 en la hora punta. Más en `docs/MOTOR.md`.
- Overpass (OSM) se cae a menudo: por eso sus datos están versionados.
- Push por HTTPS: `http.postBuffer` ya está configurado en el clon local.
- Nada de `set` para desempatar en Python si el resultado se publica: el
  orden cambia entre ejecuciones.
