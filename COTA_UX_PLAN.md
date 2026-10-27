# COTA · rediseño UX/UI (plan y estado)

Rama de trabajo: `ux-map-first` (local). **No se despliega** hasta cerrar la
validación: un push a `main` lo publicaría el workflow en la siguiente
actualización.

- **Iteración 1** (2026-10-27, commit `98d8385`): armazón map-first con el
  mapa siempre a la vista, pantallas Ahora · El día · Plan · Previsión en una
  hoja, «¿Se esquía?» bajo la montaña, alto contraste, 48 px y sin
  conexión. Es el **estado base** de la iteración 2.
- **Iteración 2** (este documento): tres pestañas (Hoy · Mi plan ·
  Previsión), Travesía como modo, Hoy con hoja de tres estados y comparación
  de sectores, Mi plan con dos alternativas, Previsión en tres niveles con
  los modelos dentro, y QA. El encargo trae las fases 0, 1, 2, 4, 5 y 7; **no
  trae fase 3 ni fase 6**: no se inventa su contenido (lo que pide la 7 de
  Travesía y del simulador se comprueba igual).

- **Rediseño definitivo «la montaña»** (2026-10-27, sobre `main` local, sin
  desplegar): sustituye la columna lateral y las tarjetas de la iteración 2.
  Ver la sección «Rediseño definitivo» al final.

---

## Fase 0 · Auditoría previa — HECHO

### 1. Arquitectura

| Pieza | Dónde | Notas |
|---|---|---|
| Framework | Ninguno: HTML + CSS + módulos ES nativos (`web/`), sin empaquetador ni `build` | Vercel sirve `web/` tal cual. `package.json` sólo trae Playwright para las pruebas. |
| Motor y pipeline | Python 3 (`cota/`, `pipeline/`, `construccion/`, `medicion/`) | Genera `web/datos/*.json`. 248 pruebas `unittest`. |
| Navegación | `index.html` (`.mu-nav`), `main.js → ponPantalla` | Iteración 1: 7 entradas (Mapa, Ahora, El día, Plan, Previsión, Modelos, Travesía); rutas por `#ancla`. |
| Mapa y render | `panorama.js` (SVG del relieve: pistas, remontes, rótulos, zonas pulsables por sector), `cielo.js` (`Mundo`: lienzo del cielo, nubes, niebla, precipitación, sol/luna, láminas de relieve por hora), `vida.js` (esquiadores y vehículos) | Proyección oblicua paralela del MDT05. Escritorio «ajustar»; móvil «recorrer» (scroll horizontal). |
| Meteorología en el cliente | `meteo.js → normaliza(doc, i)` (estado por sector y cota a una hora), `luzDe` | Un solo estado para mapa, fichas y valoración. |
| «¿Se esquía?» | `prevision.js → valoraCota`, `valoraSector`, `valoraEstacion`, `seEsquia`, `sueloDelDia`, `resumenDia`, `titular`, `pintaDecision` | Convención COTA: viento, precipitación, niebla + nieve acumulada (XEMA Bonaigua). |
| Plan del día | `ruta.js → calculaRuta` (búsqueda en haz sobre el grafo OSM de `pistas_sol.json`), `ruta_calculo.js` (Worker), `afluencia.js` (colas estimadas) | Sol por ladera, viento, estado de nieve estimado, repeticiones, comida, vuelta al coche. |
| Modelos | `modelos.js` (`ModelosPantalla`, componente montable con `montarEn`), `modelos.css`, `modelos.html` | Gráfico COTA vs GFS/IFS/ICON-EU, acuerdo, tarjetas de modelo, «¿Acierta?», Meteocat. |
| Travesía | `travesia.html`, `travesia.js`, `travesia3d.js` (WebGL), `travesia.css` | Cimas y caras del piloto, sol por cara, tiempo estimado arriba/abajo, itinerarios OSM. |
| Estilos | `mundo.css` (tokens del libro, componentes, responsive, armazón), `modelos.css`, `travesia.css` | Puntos de corte 999/1000 px; consultas de contenedor en el hero. |
| Estado y caché | `app` en `main.js`; URL (`hora`, `dia`, `sector`, `prev_*`, `plan`, `aparco`, `nivel`, `etapa`, `demo`, `mod_*`); `localStorage` (`cota.vista.sector`, `cota.vista.cota`, `cota.ruta.inicio`, `cota.ruta.nivel`, `cota.contraste`); `sw.js` (red primero, copia si falla) | Caché de cálculo: `normaliza`, `partes`, tramos, planes por clave. |

### 2. Fuentes de datos

| Fuente | Qué da | Naturaleza | Frecuencia |
|---|---|---|---|
| NOAA GFS 0,25°, ECMWF IFS 0,25° (abierto, 00/12Z), DWD ICON-EU | Temperatura, rocío, viento, rachas, dirección, precipitación, nubosidad (total/baja/media/alta), visibilidad (GFS, ICON), isocero | Previsión | Workflow 4×/día (05:10, 11:40, 17:10, 23:10 UTC) |
| Motor COTA (`prevision.json`) | Las mismas variables bajadas a 12 puntos (4 sectores × alta/media/baja, con su remonte de referencia), consenso por mediana, `miembros`, `acuerdo`; días 1–3 horarios, 4–7 en bloques de 6 h, 8–14 tendencia (`largo`) | Previsión. Fase y nieve (10:1) son **estimación**; cota de nieve = isocero − 200 m es **convención** | Con el workflow |
| `modelos.json` | Cada modelo y COTA en cada punto, banda de incertidumbre medida, acuerdo, orografía del modelo, validación | Previsión + evidencia medida | Con el workflow |
| Meteocat XEMA (portal de datos abiertos) | Observado: temperatura, humedad, precipitación, radiación, nieve, viento (Bonaigua Z1, Lac Redon, Sasseuva, Bonabé) | **Observado** | Navegador cada 10 min (`ahora.js`); pipeline: `observado` (72 h atrás) y `nieve_suelo` |
| Meteocat API (clave) | Predicción municipal de Naut Aran (Salardú, 1.253 m) | Previsión oficial, **otro punto** | 3 consultas/día |
| `acierto.json` | Tasa de acierto contra la XEMA (±2 °C, categoría de viento, precipita o no) | Medido; con pocos días es señal | Con el workflow |
| `nieve_zonas.json` | Estado de nieve por zona | **Estimado** (r ≈ 0,39, sin validar) | Con el workflow |
| IGN MDT05, OSM | Relieve, pistas (130), remontes (36), tramos del grafo (234), bosque, cimas de travesía | Geometría | Al construir |
| Escenarios y editor (`datos.js → PRESETS`, `?demo`) | Atmósferas inventadas | **Simulado** | — |

Unidades: °C, km/h, mm/h (precipitación), cm/h (nieve), %, m. Horas en reloj
de Madrid (`horas`) y UTC (`horas_utc`). Sectores: Beret, Baciver, Baqueira,
Bonaigua; cotas alta/media/baja (en `modelos.js`, «base»).

**Pistas y remontes:** trazado, dificultad y conexiones de OpenStreetMap. **No
hay parte oficial** (D-05): apertura = «sin datos», el plan supone todo
abierto y lo dice, los vehículos del mapa están quietos.

### 3. Experiencia actual (base: iteración 1)

| Sección | Qué hace | ¿Depende del scroll? | Componente reutilizable |
|---|---|---|---|
| Estación (mapa) | Relieve, cielo dinámico, resúmenes por sector, momento, decisión | No (columna fija) | `Mundo`, `construyeSVG`, `construyeZonas`, `pintaResumenes`, `pintaDecision` |
| Ahora | XEMA en directo | Dentro de su hoja | `iniciaAhora(cont)` |
| El día | Frase, mejor franja, datos, rejilla hora × sector | Dentro de su hoja | `pintaDia(cont, …)` |
| Plan | Plan del día resumido / completo con mapa | Dentro de su hoja; anclaje de vista al plegar | `pintaRuta(cont, …)` |
| Previsión | Tira de días, tabla por tramos / hora a hora | Dentro de su hoja; la tabla se desplaza en horizontal | `pintaSemana`, `pintaPrevision`, `tiraSemana` |
| Modelos (`/modelos.html`) | Comparativa completa | Página con scroll | `ModelosPantalla.montarEn(el)` |
| Travesía (`/travesia.html`) | Piloto de travesía | Página con scroll | Página propia |
| Panel de sector | Tres cotas, nieve, pistas y remontes | Flotante | `pintaPanel` |

### 4. Estado base medido

- Python 248/248. `ver_mundo.js` 0 fallos; avisos: GPU real, XEMA sin
  lecturas recientes. Consola sin errores en `/` y `/modelos.html`; red:
  el portal de la XEMA no responde a ratos (se rotula). Capturas en
  `capturas/mundo/` (escritorio y móvil, `/` y `/modelos.html`).
- Con la `prevision.json` versionada (15-oct) fallan 10 comprobaciones por
  datos caducados: para probar se baja la de producción y se restaura antes
  de cada commit.
- No hay `build`: no aplica.

### Funcionalidades que se preservan (todas)

Mini mundo y sus capas (animación, curvas, pistas por dificultad), cielo por
hora y tiempo, resúmenes por sector, panel de sector con inventario, XEMA en
directo, El día (frase, franja, rejilla), plan del día completo (aparcamiento,
nivel, días, etapas, mapa, colas estimadas), previsión por tramos y hora a hora
con observado hacia atrás, modelos con «¿Acierta?» y Meteocat, Travesía,
escenarios y editor (`?demo`), alto contraste, sin conexión, URLs y anclas.

### Módulos que se refactorizan

`index.html` (armazón de vistas), `main.js` (rutas de vista, hoja de tres
estados, cota, lista, comparación), `ui.js` (resúmenes por cota, etiquetas
del mapa, detalle de sector), `prevision.js` (tarjeta: condicionante y
próximo cambio), `ruta.js` (restricciones: duración, hora de inicio, negras,
zonas, criterio A/B), `semana.js` (viento en la tira, cambios del día),
`modelos.js` (montaje dentro de Previsión, series ocultables, lectura de
discrepancias), `mundo.css`.

### Riesgos

- Reescribir la portada rompe anclajes de foco y de vista y pruebas de
  `ver_mundo.js` → se adaptan y se amplían, nunca se borran comprobaciones.
- El plan con más restricciones puede quedarse sin solución → se dice
  «sin plan con estas condiciones» y por qué.
- `modelos.js` dentro de la portada usa `history.replaceState` y su propio
  estado → se monta bajo demanda y comparte sector y cota por `localStorage`.
- Rendimiento en el Mac de 2017: un solo `Mundo`; sólo se pinta la vista
  abierta; el plan sigue en el Worker.
- La calidad visual puede tapar que un dato es estimado → todas las piezas
  nuevas llevan su etiqueta del libro.

### Plan de migración sin pérdida

1. Vistas Hoy · Mi plan · Previsión sobre el mismo armazón; las anclas
   viejas se traducen (`#hero`, `#mapa`, `#ahora`, `#hoy` → Hoy; `#ruta` →
   Mi plan; `#prevision` → Previsión). Travesía y Modelos siguen en sus URL.
2. Hoy reutiliza el mapa, `pintaDia` y `iniciaAhora` dentro de la hoja.
3. Mi plan reutiliza `calculaRuta`/`pintaRuta` con parámetros nuevos.
4. Previsión reutiliza `pintaSemana`/`pintaPrevision` y monta
   `ModelosPantalla` en su nivel 3.
5. Cada fase acaba con Python + `ver_mundo.js` en verde.

---
## Fase 1 · Arquitectura y navegación — HECHO

- **AppShell** (`index.html`, `body.mu-armazon`): la página no se desplaza
  entera; cada vista ocupa el alto disponible (`100dvh`) y desplaza lo suyo.
- **Header**: marca, **StationSelector** (`#selEstacion`, de
  `mundo/estaciones.js`: sólo Baqueira Beret; preparado para más, sin
  inventar ninguna), **MainNavigation** (`#nav`: Hoy · Mi plan · Previsión,
  icono y rótulo del libro §12), **ModeSelector** (`.mu-modo`: Estación |
  Travesía), hora y **Capas**.
- **Vistas** (`TodayView` = `#vistaHoy`, `PlanView` = `#vistaPlan`,
  `ForecastView` = `#vistaPrevision`, `TouringView` = `travesia.html`):
  rutas `#/hoy`, `#/plan`, `#/prevision`, `#/prevision/modelos`
  (`main.js → rutaDeURL`, `ponVista`). Atrás/adelante del navegador recorren
  las vistas. Sector, hora y cota son de toda la aplicación y se conservan.
- **URLs anteriores**: `#hero`, `#mapa` → Hoy; `#ahora` y `#hoy` → Hoy con su
  bloque a la vista; `#ruta` → Mi plan; `#prevision` → Previsión; `#modelos` →
  Previsión nivel 3 (se reescriben sin paso de historial). Se conservan todas
  las claves de consulta (`hora`, `dia`, `sector`, `prev_*`, `plan`, `aparco`,
  `nivel`, `etapa`, `mod_*`); `?demo` lleva a `lab.html`. `/modelos.html` y
  `/travesia.html` siguen funcionando con la cabecera nueva.
- **Móvil**: barra inferior fija de 3 pestañas (≥ 48 px, medido 130×62 a
  390 px), áreas seguras (`env(safe-area-inset-*)`), sin gestos ocultos.
- Ya no hay entradas «Ahora» y «El día» duplicadas: están dentro de Hoy.

## Fase 2 · Hoy map-first — HECHO

- **Móvil** (de arriba abajo, sin scroll de página): cabecera, tarjeta de
  estado, selector de hora, mapa (el resto del alto), hoja inferior y
  pestañas. La escena se encoge al espacio que deja la hoja: la montaña no
  queda escondida detrás.
- **Tarjeta** (`hoy.js → pintaTarjeta`): una frase de conclusión y cuatro
  datos: «¿Se esquía?», mejor sector (sólo si la valoración los distingue;
  si no, «Igual en los cuatro» o «Sin recomendación»), condicionante
  principal, próximo cambio dentro de la jornada, y hora y naturaleza del
  dato («Previsto · modelo hace N h»). Sin nieve, fuera de horario, con datos
  insuficientes o con previsión caducada no recomienda sector.
- **Mapa**: relieve, sectores, cotas, cielo dinámico e identidad de pistas
  intactos. Nuevo: elegir sector con una pulsación (zonas, resúmenes,
  etiquetas, lista), sector destacado, etiquetas de condiciones en cada
  sector (móvil, separadas para no pisarse), **selector de cota**
  alta/media/baja (`#segCota`, cambia resúmenes, etiquetas, hoja, lista y
  comparación), **Centrar** (sólo donde el mapa se recorre: en el escritorio
  se ve entero y el botón no aparece), **Lista** alternativa y **Leyenda**.
- **Selector temporal**: Ahora · +1 h · +3 h · Tarde (15 h; pasadas, «Mañana
  tarde») y «Otra hora…» (todas las horas, por día, sin deslizadores).
- **Hoja de tres estados** (`#hoja`): cerrada (tira con sector y estado),
  intermedia (valoración, viento, visibilidad, nieve, temperatura, «Ver
  detalle»), expandida (evolución por horas, desglose por cota con
  inventario, razones, viento, visibilidad, nieve, procedencia, fuentes y
  hora, comparar, El día y lo medido ahora). Gesto (deslizar el asa) y
  botones (Ver detalle / Reducir / Cerrar). Escape baja un estado.
- **Comparar sectores** (`#comparar`): dos sectores a la misma hora y cota:
  estado, viento, visibilidad, nieve, temperatura, limitación principal.
- **Escritorio**: panel izquierdo ~33 % (tarjeta, sector, detalle) y mapa
  ~67 %, con la hora flotando encima.
- **Capas** (`#panelAjustes`): animación, curvas, pistas por dificultad y
  alto contraste. Sin animación el mapa sigue funcionando.

## Fase 3 · Datos e interpretación — HECHO

- **Trazabilidad** (`mundo/dato.js`): cada dato de la hoja es
  `{variable, valor, unidad, sector, cota, valido, tipo, fuente,
  actualizado, estado, metodo}`, construido sin tocar el motor. Tabla
  «Procedencia de cada dato» en la hoja expandida.
- **Etiquetas**: Medido · Previsto · Estimado · Simulado · Sin datos (nueva
  `.mu-natur--sd`). «Observado» pasa a «Medido» en toda la interfaz.
- **Viento**: sostenido, rachas, dirección, evolución de las rachas (6 h) e
  interpretación; aviso expreso de que es dificultad meteorológica, no una
  decisión de cierre (sólo la estación cierra; COTA no tiene el parte).
- **Visibilidad**: distancia cuando hay dato, lectura para el esquiador, y
  niebla (cota dentro de la nube) / nubosidad / posible luz plana (cielo
  cubierto sin nube en la cota, rotulada «Estimado»: ningún modelo la da).
- **Nieve**, separada, con periodo y unidad: nieve nueva prevista (cm, 24 h,
  estimación 10:1), precipitación equivalente (mm, 24 h), nieve caída medida
  (cm, 24 h, subida del sensor de Bonaigua), nieve acumulada (espesor en
  Bonaigua, mediana de 12 h, no es el de las pistas) y cota de nieve
  (convención isocero − 200 m).
- **¿Se esquía?** (`prevision.js → valoraCota`): cuatro estados — Buenas
  condiciones, Condiciones variables, Condiciones complicadas, Sin
  información suficiente (faltan dos de viento, visibilidad, temperatura,
  precipitación) —, siempre con razones por variable, por sector, cota y
  hora. Único umbral térmico nuevo, con fundamento publicado: sensación
  ≤ −28 °C (Environment Canada: congelación de piel en 10–30 min). Los
  demás umbrales son los de antes (convención COTA) y siguen rotulados como
  tal. Nunca dice que una pista esté abierta ni que sea segura.
- **Simulador** en `/lab.html` (`body.mu-lab`): mismo motor de dibujo, sin
  cargar previsión ni observación, sin opción «datos reales», con franja
  «Simulado» fija y marca en la escena; ningún valor inventado sale como
  «Medido». La portada ya no tiene escenarios ni editor; `?demo` redirige.
- **Datos desactualizados**: franja si la previsión tiene más de 9 h (se
  publica cada 6 h) o no hay red, con su antigüedad; con más de 36 h la
  tarjeta no recomienda nada. Sin previsión, el mapa queda sin tiempo y se
  dice; nunca se sustituye por un escenario.

## Fase 4 · Mi plan — HECHO

- Configuración breve: día, nivel (Principiante · Intermedio · Avanzado),
  punto de partida (los cuatro aparcamientos), hora de inicio (por defecto,
  ahora), tiempo disponible (2–5 h o hasta el cierre); plegado en
  «Preferencias»: evitar pistas negras y zonas preferidas.
- Motor (`ruta.js → calculaRuta`), reutilizado y ampliado. **Obligatorio**:
  nivel y dificultades (negras fuera si se pide), horario 9:00–16:30,
  inicio y duración, tipo de remonte, volver al coche, repeticiones. **Se
  optimiza**: Plan A, tiempo y nieve estimada en cada pista; Plan B,
  distancia bajada (longitud de los tramos OSM) y variedad de sectores,
  evitando sólo las horas de tiempo complicado. Zonas preferidas: ×1,3.
- Resultado: las dos alternativas lado a lado (sectores, km, subidas);
  después la tarjeta del recorrido (orden de sectores, horario aproximado,
  km, subidas, por qué, cambios previstos, lo que el plan no sabe), el mapa
  de la alternativa elegida y, plegado, el detalle hora a hora.
- La ruta se dibuja sobre la red topológica de OpenStreetMap (pistas,
  remontes, enlaces): verificable pero no oficial, y se dice que no confirma
  apertura. Sin parte no se pueden excluir remontes cerrados.
- Recalcular: botón; solo, al llegar previsión nueva. Sin ubicación ni parte:
  se explica el alcance. Todo en la URL (`plan_alt`, `plan_desde`,
  `plan_dur`, `plan_sin_negras`, `plan_zonas`).

## Fase 5 · Previsión y modelos — HECHO

- Nivel 1: tira de días (estado, «¿Se esquía?», nieve nueva, temperaturas y
  ahora rachas máximas).
- Nivel 2: el día elegido (`semana.js → detalleDia`): cambios relevantes de
  un tramo a otro e incertidumbre por acuerdo entre modelos; y la tabla por
  tramos / hora a hora de siempre, por sector y cota.
- Nivel 3: «Comparar modelos este día» → `#/prevision/modelos`: el
  componente de `modelos.html` (`ModelosPantalla`) cargado bajo demanda,
  en el mismo sector, cota y hora (`ponPunto`, `ponInstante`). Nuevo en él:
  series de modelos ocultables desde la leyenda y una lectura de
  discrepancias sólo con los campos del fichero (acuerdo, dispersión,
  modelos con precipitación, series) y su consecuencia para esquiar; dice
  que Meteocat es otro punto y no cuenta como discrepancia. La fiabilidad
  sigue siendo la medida («¿Acierta?»), con su aviso si hay pocos días.

## Fase 6 · Travesía — HECHO

- Modo propio (selector Estación | Travesía), no pestaña; `/travesia.html`
  con sus funciones intactas.
- Map-first: advertencia fija arriba («COTA no evalúa el peligro de aludes
  ni garantiza la seguridad de una ruta»), mapa en el centro, panel de la
  cima al lado (escritorio) o debajo con su propio scroll (móvil), sin scroll
  de página. Fuentes y boletines oficiales (Lauegi, ICGC con su validez)
  conservados.
- Capas activables: pendientes 30–35 / 35–40 / ≥ 40°, itinerarios (nuevo
  interruptor), zonas de aludes del ICGC y ortofoto (3D), con «Qué es cada
  capa». Ni «ruta segura» ni «¿Se esquía?» en Travesía; ningún recomendador.

## Fase 7 · QA y optimización — HECHO EN LOCAL (sin desplegar)

### Cómo se ha comprobado

- `.venv/bin/python -m unittest discover -s tests -t .` → **248/248**.
- `node ver_mundo.js` (visual y funcional, ~120 comprobaciones): escenarios
  e invariantes en `lab.html`; portada con las tres vistas; rutas antiguas;
  atrás/adelante; hora, cota y sector sincronizados (tarjeta, mapa, hoja,
  lista, comparación); lista y leyenda; trazabilidad; Mi plan (A/B, 2 h,
  sin negras, URL); Previsión niveles 2 y 3; móvil (tres pestañas, ≥ 48 px,
  sin scroll de página, hoja con botones y con gesto, etiquetas, la montaña
  sobre la hoja); anchos 320, 375, 390, 430, 768, 1024 y 1440; sin conexión
  con el service worker; alto contraste; Capas; mapa sin animación;
  Travesía en escritorio y móvil; laboratorio; `?demo`; `modelos.html`.
- `node qa_ux.js` (nuevo): contraste WCAG de cada texto visible en las seis
  pantallas, escritorio y móvil → **0 fallos**; teclado: 45 paradas con foco
  visible y todos los controles con nombre accesible; objetivos táctiles
  principales ≥ 48 px; teléfono apaisado, zoom del 200 % y tableta sin
  desbordes; `prefers-reduced-motion`; API caída (sin escenario de
  sustitución, sin errores de JavaScript, Mi plan dice «sin datos»);
  previsión de hace 40 h (franja «puede estar desactualizada» y ninguna
  recomendación).

### Arreglos que salieron de la QA

- Contraste: azul señal sobre hielo/papel en letra pequeña (4,1–4,3:1) →
  `--senal-texto` (#1558C4, el de la píldora «Previsto»); grises
  `--apagado` de Travesía (3,7:1) → `--acero`; antetítulo claro sobre
  blanco en Travesía; texto de la píldora «Simulado» oscurecido a AA
  (#8A5A08; el libro da #A06715, que no llega a 4,5:1 sobre su fondo).
- Táctil: selector de hora y de cota a 48 px de ancho, «Ver detalle» y
  enlaces de la previsión a 48 px de alto con el dedo.
- `.mu-oculto` absoluto alargaba el documento a 1024×768: los contenedores
  con scroll son ahora su referencia.
- La hoja perdía el gesto si el dedo salía del asa: captura del puntero.
- `modelos.js`: repintar mientras cargaba encadenaba repintados sin fin
  (la página se congelaba al abrir el nivel 3); ahora hay una sola carga
  en vuelo y, con error, no se reintenta en bucle.
- Estado visible durante la carga en la tarjeta («Cargando el relieve y la
  previsión…»).

### Rendimiento

- Una sola instancia de `Mundo`; la animación se para fuera de Hoy y con la
  pestaña oculta. Sólo se pinta la vista abierta; tramos, plan y estados por
  hora siguen en caché; el plan (y su alternativa) en el Worker; la
  comparación de modelos se carga bajo demanda. Sin llamadas duplicadas:
  una petición de previsión cada 30 min y la XEMA cada 10.
- **Medido con la GPU real** (2026-10-27; Intel Iris Plus 640 por ANGLE/Metal,
  Playwright `channel: 'chromium'`; base = `main` 3ad5b5d con la misma
  `prevision.json`; mediana de 3 rondas):

  | | Base | Rama |
  |---|---|---|
  | Dibujo del cielo, Hoy (escritorio / móvil) | 0,22–0,28 / 0,23–0,26 ms | 0,20–0,23 / 0,21–0,47 ms |
  | Dibujo, escenario «temporal» | 1,55–1,94 ms | 1,74–2,15 ms |
  | Fotogramas (sin tope): fps · p95 · > 33 ms | 75–79 · 18–22 ms · 0–0,7 % | 73–79 · 18–24 ms · 0–0,9 % |
  | Trabajo por cambio de hora antes de pintar (escritorio / móvil) | 21–23 / 19–21 ms | 30–32 / 24–27 ms |
  | Ídem, total con lo aplazado | 26–30 / 22–28 ms | 70 / 28–31 ms |

  Animación: sin regresión. Cambio de hora: la primera versión de la rama
  tardaba bastante más (196 ms hasta el segundo fotograma frente a 72; 70 ms
  de trabajo frente a 24). Arreglado: el detalle del sector se pinta después
  del fotograma y sólo cuando entra en la vista; en el teléfono, sólo con la
  hoja expandida; no se pintan las piezas ocultas (resúmenes en el móvil,
  etiquetas en el escritorio); el inventario de pistas va en caché; lo que
  queda fuera de la vista en la hoja no se maqueta. Queda +7–8 ms antes de
  pintar (lejos de los 50 ms de una tarea larga). La latencia por Event
  Timing en modo sin pantalla resultó demasiado ruidosa para concluir nada.
- La prueba de `ver_mundo.js` del coste de dibujo por software (umbral de
  4 ms) oscila con la carga de la máquina (3,9–9,5 ms): con GPU real el
  dibujo cuesta lo mismo que en la base.

### Errores conocidos y límites

- La captura de Travesía en 3D puede no completarse con WebGL por software
  (aviso de la prueba, no de la página).
- Al navegar entre páginas, maplibre (CDN) aborta teselas y lo anota en
  consola; se filtra en la prueba porque es de la librería externa.
- Casillas de «Preferencias» de 20 px dentro de etiquetas pulsables de 48 px.
- `modelos.html` tardó más de 15 s en pintarse una vez con la máquina muy
  cargada (la prueba espera ahora 30 s).

### Pendiente sin fuente o sin poder probarse aquí

| Qué | Por qué | Qué hace hoy |
|---|---|---|
| Pruebas físicas: sol, guantes, una mano, cobertura real | No hay dispositivo ni pista | Emulado (Playwright); **pendiente** |
| Apertura de pistas y remontes, cierres por viento | Sin parte oficial (D-05) | «Sin datos»; plan supone todo abierto y lo dice |
| Desempatar «mejor sector» por nieve o sol | Espesor por sector inexistente; modelo de nieve sin validar | Empates juntos, sin orden inventado |
| Colas reales | Sin fuente | Estimadas y rotuladas |
| Ubicación del usuario para recalcular el plan | No se usa la ubicación | Se cambia el punto de partida a mano |
| Otras estaciones en el selector | Sin MDT, OSM ni motor | Sólo Baqueira Beret |
| Pestaña «Guardados» del libro | Sin cuentas | Preferencias en el navegador |
| Zoom del mapa en el escritorio | Pendiente del ROADMAP (paso 6) | El mapa se ve entero; «Centrar» sólo donde se recorre |
| Fases 1–7 validadas por Javier | — | Revisar antes de publicar |

### Archivos principales

`web/index.html`, `web/lab.html` (nuevo), `web/sw.js`,
`web/mundo/main.js`, `web/mundo/hoy.js` (nuevo), `web/mundo/dato.js`
(nuevo), `web/mundo/estaciones.js` (nuevo), `web/mundo/prevision.js`,
`web/mundo/semana.js`, `web/mundo/ruta.js`, `web/mundo/ui.js`,
`web/mundo/ahora.js`, `web/mundo/datos.js`, `web/mundo/mundo.css`,
`web/mundo/travesia.js`, `web/mundo/travesia.css`, `web/travesia.html`,
`web/modelos.html`, `web/modelos.js`, `web/modelos.css`, `ver_mundo.js`,
`qa_ux.js` (nuevo), `CLAUDE.md`, `docs/ROADMAP.md`.

### Ejecutar

```bash
cd ~/Downloads/meteo-esqui
python3 -m http.server 8420 --directory web      # → http://localhost:8420/
.venv/bin/python -m unittest discover -s tests -t .
node ver_mundo.js
node qa_ux.js
```

La `prevision.json` versionada es del 15-oct: para probar con datos de hoy,
bajar la de producción a `web/datos/` y restaurarla (`git checkout --
web/datos/`) antes de hacer commit.

### Riesgos antes de desplegar

1. Rendimiento sin medir con GPU real (arriba).
2. Cambia la experiencia entera: Javier tiene que verla en su teléfono.
3. El service worker cambia de versión (`cota-v2`): la primera visita tras
   publicar aún puede servir una copia vieja si la red tarda más de 4 s.
4. Rótulos nuevos («Medido», cuatro estados de «¿Se esquía?», umbral de
   frío de Environment Canada) son decisiones de contenido a confirmar.
5. Publicar = fusionar `ux-map-first` en `main`; el workflow despliega en la
   siguiente actualización.

---

## Rediseño definitivo · experiencia centrada en la montaña — HECHO EN LOCAL (sin desplegar)

Sustituye cualquier columna lateral, tablero de tarjetas o control
sobredimensionado de las iteraciones anteriores.

- **P0 · La montaña a pantalla completa.** `.mu-app` fija a la ventana; el
  relieve llena el escritorio y, en el teléfono, más del 90 % del alto (encuadre
  en el sector elegido, desplazamiento horizontal). Cabecera superpuesta de
  52 px (48 en el teléfono): COTA · Montaña · Previsión · Mi plan · estación ·
  Menú. Línea de horas abajo (Ahora + las horas con previsión, separadores de
  día). Cota (con metros), Capas (pistas y remontes, sectores, curvas,
  animaciones), lista y leyenda en una columna compacta a la derecha.
- **P1 · Ficha del sector** sólo al elegirlo: compacta (nombre, condición,
  2–3 variables según el condicionante, «Ver detalle», «Comparar») y detalle
  (todas las variables, cotas, horas, nieve, procedencia, enlaces a su
  previsión y a Mi plan). Escritorio: 360 px flotante; teléfono: hoja inferior
  (compacta ≤ 26 % del alto, detalle casi entero). Cierre visible, Escape, clic
  fuera o cambio de vista. Un panel abierto a la vez (`abrePanel`).
- **P2 · Previsión** sobre la montaña: tira de días con la frase del día,
  «Ver detalle del día» abre el panel con las gráficas; «Comparar modelos» y
  Menú → Modelos meteorológicos.
- **P3 · Mi plan** flotante: formulario plegado en una línea (nivel · salida ·
  hora · duración · sin negras) que conserva las preferencias; alternativas A
  (según el tiempo) y B (más kilómetros y variedad) con su justificación; los
  sectores del recorrido numerados sobre la montaña.
- **P4 · Menú y textos**: Travesía, Modelos, Metodología y fuentes, alto
  contraste, Acerca de COTA (con el lema). «Condiciones de hoy», «El tiempo
  cambia con la cota», «Evolución del día», «Tu día de esquí, según el tiempo».

Se conservan: avisos de datos caducados y sin conexión, aviso de seguridad de
Travesía, laboratorio sólo simulado, URLs viejas (se reescriben), estado en la
dirección, almacén local de preferencias.

Límites por falta de datos: sin parte oficial de pistas/remontes, colas ni
ubicación del usuario; el recorrido exacto del plan sólo en su mapa de detalle
(en la montaña, los sectores destacados); los días sin previsión horaria no
tienen escena propia; no probado en teléfonos físicos.
