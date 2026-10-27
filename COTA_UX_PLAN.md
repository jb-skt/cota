# COTA · rediseño map-first (plan y estado)

Encargo de Javier del 2026-10-27: pasar de una portada con secciones y
scroll a una aplicación **map-first**, con navegación contextual y pantallas
independientes, sin perder funcionalidades, sin datos ficticios fuera del
simulador y con la identidad Alpine Technical del libro de marca.

Rama de trabajo: `ux-map-first` (local, sin publicar). **No se despliega**
hasta cerrar la validación: un push a `main` lo publicaría el workflow en la
siguiente actualización.

---

## Fase 0 · Análisis del repositorio — HECHO

**Stack (se conserva):** HTML + CSS + módulos ES sin framework ni
empaquetador (`web/`), servido tal cual por Vercel. Motor y pipeline en
Python (`cota/`, `pipeline/`). Pruebas: 248 `unittest` de Python y
`ver_mundo.js` (Playwright, visual y funcional). Ninguna dependencia nueva
hace falta para este trabajo.

**Cómo está hecha la portada (`web/index.html` + `web/mundo/main.js`):**

- Un único estado `app` (fuente, hora mirada `offset`, sector abierto,
  sector y cota de la previsión `app.prev`, plan `app.ruta`) y un repintado
  por bloques con caché por firma (`igualQueLoPintado`).
- El mapa (mini mundo: `cielo.js`, `panorama.js`, `vida.js`) arriba; debajo,
  la barra «Momento» y, en scroll, cuatro secciones: `#ahora` (XEMA en
  directo, `ahora.js`), `#hoy` («El día», `prevision.js → pintaDia`),
  `#ruta` (plan del día, `ruta.js` + `ruta_calculo.js` en un worker),
  `#prevision` (por tramos `semana.js` / hora a hora `prevision.js`).
- El panel de sector (`ui.js → pintaPanel`) ya flota sobre el mapa.
- Estado en la URL: `hora`, `dia`, `sector`, `prev_*`, `plan`, `aparco`,
  `nivel`, `etapa`, `demo`; anclas `#hero`, `#ahora`, `#hoy`, `#ruta`,
  `#prevision`. `modelos.html` y `travesia.html` enlazan a `./#hero` etc.
- Simulación: escenarios y editor sólo con `?demo` (datos inventados,
  rotulados «Simulado»).
- Valoración única «¿Se esquía?» (`prevision.js → seEsquia`, tiempo en cotas
  media/alta + nieve acumulada medida en la XEMA de Bonaigua).

**Línea base de pruebas (2026-10-27, con la previsión de producción del
mismo día):** Python 248/248; `ver_mundo.js` 0 fallos, 2 avisos (GPU real
y XEMA sin lecturas recientes). Con la `prevision.json` versionada del
15-oct fallan 10 comprobaciones de `ver_mundo.js` por datos caducados, no
por el código: para probar se baja la de producción y se restaura antes de
cualquier commit.

**Libro de marca:** §12 «05 / Navegación» define una barra de pestañas con
icono lineal y rótulo (activa en azul señal); §12 «03 / Etiquetas»:
Observado · Previsto · Estimado · Simulado; §14: «la montaña ocupa el primer
plano»; §15: las transiciones entre horarios no alteran la posición del
usuario. Iconos usados: `i-map`, `i-live`, `i-calendar`, `i-skier`,
`i-chart`, `i-compare`, `i-compass`, `i-settings`. Iconos de pista:
filete blanco de 2 px y anillo marino al 18 % en **todas** las dificultades.

---

## Fases

| # | Fase | Estado |
|---|------|--------|
| 0 | Análisis | Hecho |
| 1 | Shell map-first y pantallas independientes | Hecho |
| 2 | Decisión antes que datos | Hecho |
| 3 | Navegación contextual desde el mapa | Hecho |
| 4 | Uso en pistas: guantes, sol, sin conexión | Hecho |
| 5 | Trazabilidad e identidad | Hecho (con pendientes, abajo) |
| 6 | Validación y documentación | Hecho en local; **sin desplegar** |

---

## Fase 1 · Shell map-first y pantallas independientes — HECHO

**Qué cambia**

- `web/index.html` es un armazón: cabecera, columna del mapa
  (`#mapaCol`: montaña, «¿Se esquía?», fichas de sector en el teléfono,
  demo, créditos) y una hoja (`#hoja`) con las cuatro pantallas
  `#ahora`, `#hoy`, `#ruta`, `#prevision`. La página ya no se desplaza
  entera (`body.mu-armazon`): se desplazan la columna del mapa y la hoja.
- Una pantalla a la vez, elegida por el `#ancla` (`main.js → ponPantalla`,
  `hashchange`). Son las anclas de siempre: `#hero`, `#mapa` o nada = sólo
  el mapa. «Atrás» del navegador vuelve a la pantalla anterior; Escape
  cierra el panel del sector y, si no hay, vuelve al mapa.
- Escritorio: la hoja va a la derecha (`clamp(400px, 38vw, 620px)`) y el
  mapa se estrecha a su lado; el titular del cielo cede (consulta de
  contenedor `hero`). Teléfono: la hoja sube desde abajo hasta el 60 % y
  deja la montaña a la vista; el asa la amplía a toda la altura.
- Navegación = barra de pestañas del libro (§12 «05 / Navegación»): Mapa ·
  Ahora · El día · Plan · Previsión · Modelos · Travesía, con icono lineal.
  En el escritorio, en la cabecera; en el teléfono, abajo y fija (Modelos y
  Travesía pasan a «Más» en la portada). Mismo menú en `modelos.html` y
  `travesia.html`, que conservan su scroll normal.
- El selector de hora («Momento», libro §12 «01 / Selector temporal») flota
  sobre el mapa: cambiar la hora no cierra la pantalla ni mueve la vista, y
  la hoja dice qué momento enseña el mapa («En el mapa: hoy 13 h»).
- Sólo se pinta la pantalla abierta (`visible()` en `pintaBloquesPrevision`);
  el plan del día se pide al Worker en segundo plano
  (`ruta.js → precalculaRuta`) para que al abrir «Plan» ya esté hecho.
- El desplazamiento que conserva la posición al repintar
  (`devuelveVista`, `ruta.js → animaCuerpo`) usa `ui.js → desplaza`, que
  mueve el contenedor correcto (hoja o columna) en vez de la ventana.

**Dependencias tocadas:** `main.js` (estado `app.pantalla`, rutas,
ResizeObserver que avisa a `cielo.js` cuando la hoja estrecha el mapa),
`ui.js`, `ruta.js`, `mundo.css`, `index.html`, `modelos.html`,
`travesia.html`. Sin dependencias nuevas.

**URLs:** se conservan todas las claves (`hora`, `dia`, `sector`,
`prev_*`, `plan`, `aparco`, `nivel`, `etapa`, `demo`) y las anclas.

## Fase 2 · Decisión antes que datos — HECHO

- Tarjeta «¿Se esquía?» justo bajo la montaña (`#decision`,
  `prevision.js → pintaDecision`): la frase del día (la misma de «El día»,
  `titular`, ahora exportada) y, a la hora que enseña el mapa, qué sectores
  se esquían mejor. «Mejor» es sólo la valoración `seEsquia(valoraSector)`:
  los sectores con la misma valoración van juntos y **no se desempata con
  nada inventado** (sin parte no hay apertura ni espesor por sector). Cada
  sector es un botón que abre su panel.
- Rotulada «Previsión» y con la nota de que no es el parte. Con un
  escenario de demostración dice que la valoración sólo se calcula con la
  previsión real; sin previsión, que no hay datos.
- En escritorio la escena cede alto (no ancho) para que la tarjeta asome sin
  desplazarse; en el teléfono va antes que las fichas de sector.

## Fase 3 · Navegación contextual — HECHO

- Desde el panel de un sector: «Previsión de {sector}» y «¿Se esquía? hora
  a hora» (abren esas pantallas ya en ese sector, porque el sector del
  panel es el de toda la página). En el teléfono el panel se cierra al
  abrir la pantalla para no taparla.
- Desde la tarjeta de decisión: «El día hora a hora», «Plan del día»,
  «Próximos días».
- Elegir una hora en una pantalla (rejilla del día, tabla, plan) lleva el
  mapa a esa hora sin cerrar la pantalla; en el teléfono la hoja baja a
  media altura para que se vea la montaña.

## Fase 4 · Uso en pistas — HECHO

- **Guantes:** 48 px de mínimo en todo lo pulsable con el dedo
  (`pointer: coarse`): pestañas (76×61 px medidos a 390 px de ancho),
  selector de hora, días, conmutadores, cerrar, enlaces de contexto;
  celdas de la rejilla a 44 px.
- **Sol:** Ajustes → «Alto contraste (a pleno sol)»
  (`html[data-contraste="alto"]`, recordado en `cota.contraste`). Sólo
  colores del libro: texto secundario en piedra, líneas en `#9BAABB`
  (sin datos), etiquetas del mapa opacas con filete marino.
- **Conectividad intermitente:** `web/sw.js`, la red primero; si falla o
  tarda más de 4 s, la última copia guardada. Franja «Sin conexión. Lo que
  ves es la última previsión guardada: modelo hace N h.» (`#sinConexion`).
  Al volver la red, se pide la previsión nueva. No pasa por el service
  worker nada de otros dominios: «Ahora» (XEMA) dice que no hay lecturas.
- **Una mano:** las pestañas y el asa de la hoja quedan en la mitad de
  abajo de la pantalla.

## Fase 5 · Trazabilidad e identidad — HECHO

- Etiquetas del libro (§12 «03 / Etiquetas»), revisadas pantalla a
  pantalla: Observado (Ahora, XEMA), Previsto/Previsión (mapa, decisión,
  El día, Previsión), Estimado (plan, estado de nieve, colas), Simulado
  (escenarios y editor con `?demo`, plan sin nieve). La decisión nueva
  lleva su píldora.
- Iconos de pista: filete blanco de 2 px y anillo marino al 18 % en todas
  las dificultades (`.mu-dif__p`, regla del libro `.piste-dot`). En el
  mini mundo el trazado sigue en gris y con filete sólo con la capa de
  dificultad (D-04 sin cambios).
- Se conservan logo, colores, tipografías, relieve, fondos meteorológicos
  dinámicos y el panel de sector.

## Fase 6 · Validación — HECHO EN LOCAL

- Python: 248/248.
- `ver_mundo.js`: 0 fallos, 2 avisos de siempre (GPU real; XEMA sin lecturas
  en este momento). Comprobaciones nuevas: pantallas al lado del mapa, una a
  la vez y con su pestaña; hora sobre el mapa sin cerrar la pantalla;
  «atrás»; `#hero`; tarjeta de decisión visible sin desplazarse y con sus
  sectores; barra de pestañas abajo, 48 px; «Más»; la hoja deja ≥150 px de
  montaña; elegir hora baja la hoja; panel → previsión del sector; filete de
  pistas; alto contraste; **sin conexión con el service worker**.
- Capturas en `capturas/mundo/` (`movil.png`, `movil-hoja.png`,
  `movil-contraste.png`, `panel-sector.png`, …) y revisadas a mano en
  escritorio (1440×900) y teléfono (375×812).
- **No desplegado.** Para publicar: revisar la rama `ux-map-first`, fusionar
  en `main` y dejar que el workflow despliegue (o `gh workflow run`).

## Pendiente por falta de datos o integración

| Qué | Por qué no está | Qué hace hoy la interfaz |
|---|---|---|
| Apertura de pistas y remontes en la decisión | Sin parte oficial (D-05) | «Sin datos»; la decisión lo dice en su nota |
| Desempatar «mejor sector» por nieve o sol | Sin espesor por sector y sin validar el modelo de nieve (r ≈ 0,39) | Sectores empatados van juntos, sin orden inventado |
| Colas reales | Sin fuente (`afluencia.js` listo) | Estimadas y rotuladas |
| Plan rotulado «Simulado» cuando el sensor no da lecturas | «Sin datos» no es «sin nieve» (regla del proyecto) | El plan sale «Estimado» con «Sin dato de nieve acumulada» en la frase del día |
| Guardados (pestaña del libro) | No hay cuentas ni sincronización; aparcamiento, nivel, sector y cota ya se recuerdan en el navegador | No se añade la pestaña |
| Arrastrar la hoja con el dedo | Se usa un asa que alterna media/completa; arrastre libre sin probar en dispositivo real | Asa pulsable de 120×28 px |
| Verificación en un teléfono real (sol, guantes) | Sólo emulado (Playwright y el panel del navegador) | — |
