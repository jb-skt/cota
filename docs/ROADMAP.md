# COTA · hoja de ruta

Actualizada el 28 de octubre de 2026. Lo hecho está en git; aquí va lo que
sigue, por orden, y lo que espera una decisión.

## Hecho (resumen)

- **Web**: una sola página (`web/index.html`) con el mini mundo, «El día en la
  estación», «Tu plan del día», previsión por cota, sectores, «Modelos» y
  pistas y remontes. Publicada en Vercel.
- **Motor COTA**: GFS + IFS + ICON-EU, descenso por perfil vertical, consenso
  por mediana, eje horario. Es la única fuente meteorológica de la web.
- **Horizonte de 14 días** (2026-10-15): días 1–3 hora a hora; días 4–7 en
  bloques de 6 h; días 8–14 «Tendencia» por día. IFS desde el espejo oficial
  del ECMWF en Google Cloud, en paralelo y sólo de 00/12Z. El plan del día
  sigue en 3 días.
- **Automatización**: GitHub Actions 4 veces al día (una por pasada) → comprobación → Vercel.
- **Plan del día**: simulación subida a subida por toda la estación con sol
  por ladera, viento, repeticiones, tiempos de remonte, colas estimadas y
  bajada, movilidad por nivel y cuatro aparcamientos (1500, Orri, Beret,
  Bonaigua).
- **Validaciones** (evidencia en `datos_cota/*.json`, explicación en
  `docs/COTA_MOUNTAIN_MODEL.md`): descenso, inversión térmica, techo del
  método, Open-Meteo contra COTA, mezcla de modelos, cota de nieve (negativa),
  modelo de nieve (negativo).

- **Descenso v1.3, aire libre en las cimas** (2026-10-22): −34 % de error en
  invierno y −22 % en octubre; ver `docs/COTA_MOUNTAIN_MODEL.md` §5.9. La
  verificación diaria mide la variante anterior al lado.

- **La semana de un vistazo** (2026-10-22): pantalla adicional con la
  previsión por tramos (mañana, tarde, noche) hasta el día 7 y la tendencia
  hasta el 14 (`web/mundo/semana.js`). De paso, las flechas de viento de
  «Previsión» apuntaban de dónde venía el viento y no adónde iba: corregido.

- **Ahora mismo · Observado** (2026-10-22): la XEMA en directo desde el
  navegador (`web/mundo/ahora.js`). Revisadas otras fuentes de observación:
  API de Meteocat (igual de rápida, pero con clave: no sirve en la web),
  Météo-France (el token no tiene las APIs de observación: 403), AEMET (sin
  clave en `.env`), sensores de Baqueira (bloqueados y con aviso legal, D-05),
  redes particulares (condiciones y calidad). Siguiente posible: usar la
  última lectura para corregir las primeras horas de la previsión, medido
  antes con el archivo de verificación.

- **Auditoría de experiencia, fase 1** (2026-10-26): la portada pasa de ~20
  pantallas a ~11,5 en móvil. Fuera los escenarios de demostración (con
  `?demo`), «Modelos» a `modelos.html`, una sola valoración «¿Se esquía?» y la
  nieve acumulada una vez.

- **Auditoría de experiencia, fase 2** (2026-10-26): Previsión y Semana son
  una sola sección con el conmutador «Por tramos | Hora a hora» (en móvil,
  de ~2.900 px a ~1.300); la vista horaria ya no repite los días 4–14. Un
  solo sector y cota para toda la página, recordado en el navegador y
  compartido con `modelos.html`.

- **Auditoría de experiencia, fase 3** (2026-10-26): portada de ~9.100 px a
  ~5.400 en móvil (de ~20 pantallas al empezar a ~6,6). Previsión plegada
  con la tira de los próximos días; plan del día resumido; pistas y remontes
  dentro del panel de cada sector (la sección aparte desaparece); los
  cuatro sectores bajo la montaña en el teléfono.

- **Repaso final de experiencia** (2026-10-26): fuera «Sector a sector» (el
  detalle de cada sector está en su panel, que se abre desde el hero); menú
  con los nombres de las secciones y el mismo en las tres páginas; la tira de
  días se puede pulsar; «Ahora» y el hero, más ligeros. Portada en móvil:
  ~3.700 px, 4,6 pantallas (eran ~20). Cuando llegue el parte (D-05), la
  apertura por sector irá en los resúmenes del hero y en la rejilla del
  teléfono, que es lo que se ve sin abrir nada.

- **Modelo revisado con un mes de datos** (2026-11-14,
  `docs/COTA_MOUNTAIN_MODEL.md` §5.10–5.12): azimut del sol de `solar.py`
  corregido (estaba reflejado norte-sur), nubes descontadas con la
  transmitancia medida, estado de la nieve por balance de energía en la
  superficie (zonas y plan del día) y consenso v1.1 (media corregida de
  sesgo). Decide D-07, D-11, D-12 y D-14.

- **Dónde se esquía mejor** (2026-11-15): puntuación de esquí de 0 a 100 por
  sector, cota y hora, índice de fiabilidad, ranking y ventanas, y el plan
  del día con la nota continua del tiempo y la comparación
  entre alternativas (`docs/MOTOR.md` → «Puntuación de esquí y ranking»).
  Versión inicial sin calibrar. Recupera una nota de calidad que el
  2026-10-27 se quitó de la portada («condicionante, no veredicto»): lo pidió
  Javier; los condicionantes de «El día» y de la tabla siguen igual. El
  2026-11-16 Javier lo sacó de la portada: no quiere el ranking a la vista
  de inicio, sólo por detrás del plan del día (como mucho, dentro del plan).

## Siguientes pasos, por orden

1. **Validar en temporada lo que hoy es convención.** También la puntuación de esquí (`PUNTUACION` en `prevision.js` y `CONDICIONES` en `condiciones.js`): pesos, tablas y umbrales del ranking. El plan del día y el
   estado de la nieve usan umbrales sin validar (sol acumulado, viento que
   barre, «excepcional», velocidades de bajada, tiempos de remonte). En cuanto
   haya nieve: contrastar con observación (XEMA), con el parte y con lo que
   digan esquiadores. Ajustar en `web/mundo/ruta.js` (constantes arriba).
   Desde el 2026-11-14 el estado de la nieve sale del balance de energía:
   validar sobre todo el rehielo nocturno (¿hay costra a primera hora cuando
   COTA la da?) y los umbrales de 1 y 8 mm (`ABLANDA_MM`, `PESADA_MM`);
   la XEMA no mide la superficie, así que hace falta el parte o esquiadores.
   Desde el 2026-10-28 también `GUSTO` (qué dificultad apetece a cada nivel),
   `trazado()` (desnivel, pendiente, caminos llanos) y las condiciones del
   Plan C con itinerarios (`ITINERARIO_CM`, `ITINERARIO_ESTADOS`).
2. **Parte oficial de Baqueira** (apertura de pistas y remontes, espesor en
   pistas). Sin él el plan supone todo abierto. Mirado el 2026-10-22: la web
   de la estación carga el parte desde unos JSON propios (resumen, pistas y
   remontes por sector con su estado, y sensores con espesor, nieve base y
   nieve nueva). Técnicamente se puede leer, pero su aviso legal (§5) dice que
   el acceso gratuito no da licencia para reproducir ni distribuir sin
   autorización expresa, y protege sus bases de datos. Hay que pedirles
   autorización (D-05). Mientras tanto, la nieve acumulada sale de la XEMA
   de Bonaigua (nieve natural en un punto), y sin nieve la web ya no dice que
   se puede esquiar.
   **Preparado el 2026-10-28** (`docs/PARTE.md`): conector, cruce con OSM
   (34/36 remontes y 101/132 pistas), filtro de sensores, archivo para
   verificar y todos los visuales (hero, panel, «La estación hoy», plan,
   vehículos), con candado en el registro de fuentes. Se ve con
   `?demo=parte`. Fuera de su web la estación responde 403 a lo que no es un
   navegador.
   **2026-11-14**: la web de la estación ya publica el parte de pretemporada
   («Parte de viento» y «Parte de nieve» por sector, con escalas de cinco
   puntos y relieve; cada pista con su pisado; dos sensores en Baqueira) y
   COTA lo replica en el panel y en «La estación hoy» (`docs/PARTE.md` →
   «Visto el 14 de noviembre»). Sus JSON dan 200 a un navegador y 403 a
   cualquier otro `User-Agent`, sin CORS. Sigue haciendo falta su
   autorización (aviso legal, §5). Revisión de usabilidad previa al
   lanzamiento en `docs/REVISION_USABILIDAD_2026-11-14.md`.
3. **Afluencia real.** El módulo `web/mundo/afluencia.js` está listo para
   colas medidas por remonte y hora en `prevision.json → afluencia`. Falta la
   fuente: webcams públicas de la estación, tornos o el parte.
4. **Validar el consenso de los tres modelos** contra la XEMA. **En marcha
   desde el 15 de octubre**: cada actualización archiva lo que dice cada
   modelo en los 7 termómetros de la XEMA (rama `verificacion`) y mide el
   consenso contra la observación (`medicion/verificacion_consenso.py`,
   `verificacion/resultado.json` en esa rama). Con 30 días de archivo se
   decide D-07, D-11 y D-12; antes es señal, no decisión. Siguiente dentro de
   este paso: el horizonte largo (GFS + IFS hasta 348 h) se mide aparte
   (`largo` en el resultado); hasta tener datos, la tendencia no tiene
   precisión que afirmar. Viento y precipitación ya se verifican (tasa de
   acierto, `medicion/acierto.py`, en la web desde el 15 de octubre); falta
   el primer episodio con precipitación para que ese acierto diga algo.
4b. **Lo que dejó abierto la v1.3**: la banda de incertidumbre, **hecho el
   2026-11-28** (§5.15: medida sobre el consenso por plazo y desacuerdo; la
   anterior contenía lo medido el 85 % y no se ensanchaba al discrepar los
   modelos; la nueva, el 67 % fuera de muestra; revisarla con el invierno en
   `resultado.json → banda`). Queda el valle (Vielha, ~2 °C de error en
   invierno, inversión): el sesgo por régimen cambia de signo entre valle y
   cresta y no se puede trasladar a las cotas. La última lectura de la XEMA
   corrige mucho su termómetro en las primeras 6 h pero nada a los demás
   (§5.15): sólo serviría con sensores en la estación (D-05). La media de los tres sigue ganando a la
   mediana también con la mezcla: entra en D-11/D-12.
5. **Météo-France AROME (1,3 km)**: falta `METEOFRANCE_CLIENT_SECRET` en
   `.env` para OAuth2 (`cota/oauth.py` ya está). Es la vía para bajar del
   techo de 1,26 °C (D-08).
6. **Mapa con zoom y desplazamiento** sobre el panorama (requisito de Javier
   del 2026-10-11; el visor 3D de MapLibre se retiró).
7. **Segunda estación: Formigal-Panticosa.** Se elige antes que Grandvalira
   porque se creía que el MDT05 del IGN no cubría Andorra (el 2026-12-14 se
   midió que sí: paso 7 ter). Tres fases; la web de Baqueira no se toca en ninguna.

   **Fase 1 · previsión del motor por sector y cota** (2026-10-27, rama
   `formigal-fase1`, sin publicar en `main`):
   - Cinco valles con tres cotas cada uno (Sextas · Tres Hombres,
     Izas-Sarrios, Anayet, Portalet, Panticosa; nombres de Wikipedia). Cada
     cota es una estación de remonte real de OSM con su altitud medida en el
     MDT05, con el mismo criterio que Baqueira (alta = llegada más alta, baja
     = base más baja, media = la más cercana al punto medio):
     `construccion/estacion_formigal.py` → `datos_internos/formigal-panticosa/puntos.json`
     → `cota/estaciones.py`. Cotas: Sextas 1.503–1.888–2.222 m, Izas
     1.783–2.015–2.263, Anayet 1.709–1.906–2.140, Portalet 1.745–2.037–2.224,
     Panticosa 1.146–1.691–2.202. Comprobado: Culivillas da 1.906 m en el MDT05
     y 1.907 en el `ele` de OSM; la base de Sextas, 1.503 m (la estación anuncia
     1.500–1.510). El reparto de remontes por valle es de COTA
     (`SECTOR_DE`, remonte a remonte con su identificador OSM).
   - **Una sola ingesta para todo el Pirineo**: `actualiza.sh` ya bajaba
     todos los puntos del catálogo. El recorte del GFS sigue siendo de 60
     celdas (Formigal ya caía dentro); IFS e ICON-EU bajan el campo entero.
     La descarga no cambia.
   - `python -m pipeline.export_prevision --estacion formigal-panticosa` →
     `datos_cota/estaciones/formigal-panticosa/prevision.json` (mismo formato; 5
     sectores, 72 h + 11 días a 6 h). La salida de Baqueira es idéntica
     byte a byte salvo `generado_en` (comparada con la de `main` sobre la
     misma base). `comprueba_publicacion --estacion` aplica las mismas
     reglas. En `actualiza.sh` va detrás de Baqueira y nunca la bloquea; si
     falla, el fichero se borra. No se publicó hasta tener página
     (decidido por Javier el 2026-10-28): en la fase 1 quedaba fuera de
     `web/`.
   - **Sin observación**: `observado` = null y `nieve_suelo` «sin datos». La
     XEMA es sólo de Cataluña. Lo más cercano es el SAIH Ebro (Sarrios-Formigal
     N014, 1.800 m, dentro de la estación; Izas N002, 2.080 m; Bachimaña N004,
     sobre Panticosa), pendiente en `cota/registro.py → saih_ebro` (D-19). Sarrios
     no mide altura de nieve. AEMET sin mirar: falta `AEMET_API_KEY`.
   - Coste (medido el 2026-10-28 en el Mac de 2017, rehaciendo la ingesta
     desde la caché HTTP con los puntos de antes y de ahora, dos veces):
     el procesado del GFS pasa de 33 a 46 s, el de ICON-EU de 61 a 64 s y el
     del IFS de ~30 a ~35 s (ruido de ±8 s). Los tres modelos van en
     paralelo y en Actions el GFS es el que más tarda (189 s el 2026-10-27,
     casi todo red), así que la ingesta crece ~14 s como mucho. La
     exportación de Formigal tarda 1,2 s y su comprobación 0,1 s. Total:
     ≲ 16 s por ejecución → ~30 min al mes con 4 diarias. Como Actions
     cobra por minuto entero de trabajo (hoy 5,6 min → 6), en el peor caso
     sería +1 min por ejecución, ~125 al mes. Medirlo en Actions con la
     primera ejecución tras el merge.

   **Fase 2 · relieve, panorama y página** (2026-10-28, misma rama):
   - **Dos panoramas**, Formigal y Panticosa (decidido por Javier el
     2026-10-28), cada uno un escenario de `construccion/escenario.py`;
     `panorama.py` y `relieve_render.py` los leen de ahí (`COTA_ESCENARIO`) y
     Baqueira sale idéntico. Cámaras elegidas midiendo; detalle en
     `docs/PANORAMA.md` → «Formigal-Panticosa: dos panoramas».
   - Entradas de OSM versionadas en `datos_internos/formigal-panticosa/`
     (`construccion/formigal_geo.py`): pistas, remontes, cimas, bosque y
     edificios. MDT05 de 42,64–42,84 N / 0,48–0,20 O (no versionado).
   - **Buscador de estación en la cabecera** de las cuatro páginas
     (`web/mundo/estacion.js`; Javier lo prefirió el 2026-10-28 al selector
     segmentado que hubo antes). Es el campo que la cabecera tuvo hasta el
     2026-10-14, ahora con resultados: estaciones, zonas y sectores
     («Anayet» lleva a Formigal con ese sector abierto); ratón o teclado
     (flechas, Intro, Esc), como un combobox de ARIA. La portada carga de
     `web/datos/formigal-panticosa/` con `?estacion=formigal-panticosa&zona=…`;
     sin parámetro y sin elección guardada, Baqueira de siempre. La previsión
     de Formigal se publica desde aquí.
   - Fuera de Baqueira la página no enseña lo que aún no tiene: sin Plan,
     Modelos ni Travesía en el menú; nieve acumulada «sin sensor de nieve en
     la estación»; sol y luna calculados en su origen.
   - Comprobado: tests de Python; `ver_mundo.js` con 0 fallos, con un
     apartado nuevo (8c) para Formigal, Panticosa y la vuelta a Baqueira.

   Lo que queda de la fase 2:
   - `pipeline/nieve.py` (estado de la nieve por zona) y `construccion/solar.py`
     son de Baqueira: sin ellos, Formigal no tiene `nieve_zonas.json`.
   - «Modelos» (`export_modelos.py`) y la comparación con una predicción
     oficial (para Formigal sería la municipal de AEMET de Sallent de
     Gállego, id 22204; hace falta `AEMET_API_KEY`).
   - Observación en directo y verificación: dependen de D-19 (SAIH Ebro).
   - RGE ALTI del IGN francés si algún día se dibuja el Portalet desde el
     norte (al otro lado de la frontera el MDT05 vale 0).
   - La temporada que rotula la portada (1 dic – 12 abr) es la supuesta para
     Baqueira; la de Formigal no está verificada.

   **Panticosa fuera de la web y Travesía del Valle de Tena** (2026-12-13,
   lo pidió Javier: «quita Panticosa, que nadie entra» y «el pack de
   travesía para Formigal»). Panticosa ya no tiene zona, panorama ni página
   (`panticosa.html` redirige a `formigal.html`); su sector sigue en el
   motor. Travesía y Planifica, con el Valle de Tena: `docs/TRAVESIA.md` →
   «Valle de Tena». **Boletín de aludes del Pirineo aragonés** (2026-12-21,
   rama `aludes-aemet`): lector, zonas y web hechos para Tena, Benasque y
   Aragón, activado el 2026-12-22 (D-30). No usa la clave de AEMET: el mismo boletín
   está en abierto en formato europeo (`docs/TRAVESIA.md` → «Boletín de aludes
   del Pirineo aragonés»). Posible mejora: leerlo en directo desde el
   navegador para no decir «caducado» entre las 17:00 y la actualización de
   las 18:10.

   **Fase 3 · plan del día** (lo que falta):
   - `construccion/rutas_sol.py` (grafo pistas–remontes con sol) y
     `web/mundo/ruta.js` tienen fijos sectores, aparcamientos (1500, Orri,
     Beret, Bonaigua), horario y tiempos de remonte de Baqueira.
     Formigal-Panticosa necesita sus aparcamientos (Formigal, Anayet,
     Portalet, Panticosa: sin fuente todavía), su horario (temporada) y la
     unión Formigal–Panticosa (no hay remonte entre ambas en OSM).
   - `web/mundo/afluencia.js` (colas estimadas) y la verificación
     (`puntos_verificacion`, sólo XEMA): si se aprueba el SAIH, Sarrios
     sería el primer punto de verificación en Aragón.
7 bis. **Tercera estación: Sierra Nevada** (2026-12-08, pedida por Javier).
   Hecho: 15 cotas, panorama, previsión de 14 días, plan del día, Modelos,
   nieve por zona, colas estimadas, webcams (sólo enlaces) y página propia.
   Falta:
   - Permiso de la estación para el parte y las imágenes de las cámaras (D-27).
   - **Termómetros de AEMET**: conectados el 2026-12-08 (clave en los secretos de
     GitHub, D-28). En cada actualización `pipeline/aemet.py` archiva lo
     previsto (siempre) y lo medido (con clave), y
     `medicion/verificacion_aemet.py` escribe `resultado_aemet.json` en la rama
     `verificacion`. No alimenta la web ni el consenso: con 30 días se decide
     si el sesgo medido en el Pirineo vale aquí. La primera lectura real
     (26 horas-estación) coincide con aemet.es. Cada consulta trae 13 horas y
     entre actualizaciones pasan como mucho unas 6. Hay dos dentro de la zona
     esquiable, con datos cada hora (vistos el 2026-12-08 a las 00:09):
     | Código | Nombre en AEMET | Altitud | Posición |
     |---|---|---|---|
     | 5516D | Sierra Nevada «Radiotelescopio» | 2.856 m | 37° 3' 47'' N, 3° 23' 13'' O |
     | 5511 | Pradollano, Parque Nacional | 3.092 m | 37° 3' 52'' N, 3° 22' 17'' O |

     La 5511 se llama Pradollano pero está arriba, no en el pueblo. Miden
     temperatura, viento, racha, presión y humedad; la precipitación salía
     vacía y ninguna da espesor de nieve (comprobado en la API). Licencia ya aprobada (`aemet`).
     Primer contraste, sólo 12 horas (7 de diciembre, 13 a 24 h; pasadas de
     las 12Z de GFS e IFS, la celda de la cota más cercana bajada a la
     altitud del termómetro): a 2.856 m, error medio 0,8 °C y sesgo −0,5; a
     3.092 m, 1,1 °C y −0,4. Las rachas se quedaron cortas: 13 y 6 km/h de
     media. El 8 de diciembre, con 6 casos (12, 15 y 18 h UTC): temperatura
     1,1 °C por debajo y rachas 24 km/h por debajo. Es poco para concluir o
     corregir nada, pero el viento es lo primero que hay que mirar.
     **2026-12-21, con 14 días: no se corrige**, y las horas con el
     anemómetro helado salen de la medida (`COTA_MOUNTAIN_MODEL.md` §5.17).
     Se repite hacia el 7 de enero.
   - Otras estaciones: el radiotelescopio IRAM publica un panel propio
     (meteo.iram.es) y el observatorio del CSIC otro (SNOWS), que salió sin
     valores; sin licencia leída. La red del Parque Nacional (obsnev.es) se
     pide formalmente. Cetursa publica temperatura, mínima, máxima y viento
     en Veleta, Borreguiles y Pradollano: es la única con dato en el pueblo y
     entra en lo que hay que pedirle (D-27).
   - Mientras no se midan los de aquí: el sesgo y el
     acierto que usa el consenso se midieron en el Pirineo, y Modelos lo dice.
   - Travesía y Planifica: hacen falta itinerarios, terreno y boletín de
     aludes propios.
   - ~~**ICON-EU** (todas las estaciones): el DWD cambió las rutas y la malla.~~
     **Hecho el 2026-12-08** (`docs/MOTOR.md`). Con la malla nueva sale
     +0,38 °C (8-13 dic), como antes; COTA ya no corrige sesgos (§5.16).
7 ter. **Grandvalira, Cerler y Astún-Candanchú** (2026-12-14, pedidas por
   Javier: Grandvalira «con todo, hasta con la parte de Travesía»; Cerler y
   Astún-Candanchú básicas, sin Travesía).
   - **Relieve.** El MDT05 del IGN cubre Andorra: frente a las 61 cimas de OSM
     con altitud, mediana −2 m y el 96,7 % a menos de 20 m. Francia sale a 0 y
     se guarda como sin dato. `construccion/estacion_nueva.py` (genérico) lo
     comprueba en cada estación y lo deja en `puntos.json`.
   - **Grandvalira**: 6 sectores (los oficiales de grandvalira.com; Peretol
     va con Soldeu) × 3 cotas, panorama, previsión de 14 días, plan del día,
     Modelos, nieve por zona, webcams (sólo enlaces), página propia y
     Travesía y Planifica (zona `andorra`, `docs/TRAVESIA.md`). Cotas: Encamp
     1.321–2.089–2.506 m, Canillo 1.538–2.028–2.490, El Tarter
     1.674–2.133–2.552, Soldeu y Peretol 1.818–2.206–2.552, Grau Roig
     2.037–2.382–2.625, Pas de la Casa 2.112–2.294–2.602.
   - **Cerler**: 3 sectores (Cerler; Cogulla y Gallinero; Ampriu y
     Castanesa), panorama, previsión y página. La nieve acumulada, del parte
     de Aramón (`docs/PARTE.md`).
   - **Astún-Candanchú**: una sola estación porque la telecabina
     Astún-Candanchú las une; 4 sectores (La Tuca, El Tobazo, La Raca,
     Sarrios y Truchas), panorama, previsión y página. El buscador la
     encuentra por «Astún» y por «Candanchú».
   - Falta: permiso de Grandvalira y de Astún/Candanchú para el parte y las
     cámaras (D-29); plan, Modelos y nieve por zona de Cerler y
     Astún-Candanchú si se piden; no hay termómetro abierto dentro de ninguna
     de las tres para verificarlas.
8. **Pendientes del libro de marca**: proporción cromática. Hecho el
   2026-10-26: escala tipográfica por tokens (`--tipo-h1/h2/label`) e iconos
   del libro en toda la previsión, el panel y «El día» (falta la luna: el
   libro no la tiene y de noche sigue la propia).
9. **Higiene**: hecha. Todas las pruebas corren en GitHub Actions en cada
   push y pull request (2026-12-21, `.github/workflows/pruebas.yml`), con
   `ver_mundo.js` sobre datos guardados y reloj fijo; el dominio propio, desde
   el 2026-11-28. Falta decidir (Javier) si `prevision.yml` espera a que estén
   en verde antes de publicar.
10. **Ideas de Javier aún sin empezar**: reportes de usuarios por zona (tipo
    Waze), sombras/estado de nieve por zona con más detalle, alertas
    personales con avisos reales.
11. **Planifica tu travesía** (maqueta aprobada por Javier el 2026-10-30;
    plan en `docs/TRAVESIA_RUTAS.md`). Página aparte (`web/planifica.html`)
    con su entrada en el menú; Travesía se queda como está y las dos se
    enlazan. Se elige la salida
    (aparcamiento o refugio), se encadenan paradas (refugio, collado, cima)
    con itinerarios reseñados y, si se duerme en un refugio, el día 2 sale de
    allí; en cada parada y tramo, el tiempo de la hora a la que se pasa y qué
    día de los tres próximos tiene menos pegas. El grafo sale de los
    waypoints que camptocamp asocia a cada itinerario (`access`, `hut`,
    `pass`, `summit`). Cinco fases: grafo, tiempo por tramo, página, puntos
    del motor en refugios (D-21) y verificación. D-20 a D-23 aprobadas por
    Javier el 2026-10-30 como se proponían (horario 350 m/h y 4 km/h en
    llano; puntos del motor en refugios en la fase 4; Travesía intacta con
    enlaces cruzados; tramos en los dos sentidos, sin rótulo «al revés»
    porque el GPS no dice el sentido de la reseña).
    **Fase 1 hecha (2026-10-30)**: `construccion/travesia_grafo.py`, 270
    nudos (52 salidas, 42 refugios), 190 tramos con trazado y 156
    itinerarios sin trazado; el fichero se publica en la fase 3.
    **Fase 2 hecha (2026-10-30)**: `web/mundo/travesia_tiempo.js` (lo
    compartido con Travesía, que sigue igual) y `web/mundo/travesia_ruta.js`
    (horario, tiempo por parada y tramo, sol, placas, pegas y qué día), con
    9 pruebas en `tests/travesia_ruta.test.mjs`.
    **Fase 3 hecha (2026-10-30), sin el 3D**: `web/planifica.html`, en el
    menú detrás de Travesía y enlazada con ella en los dos sentidos.
    **2026-11-15**: mapa continuo (base del IGN en directo, MapLibre, 3D
    sobre el relieve propio), ruta coloreada por pendiente y dibujada al
    añadir tramos, y «Tu recorrido» con cifras, perfil y puntos clave
    (`docs/TRAVESIA_RUTAS.md`). **Fase 5 hecha (2026-12-21)**: apartado de
    Planifica en `ver_mundo.js` (8e), también en el teléfono.
    **2026-11-15 (tarde)**: satélite (ortofoto PNOA) por defecto, «Ya no subo
    más: volver» (caminos al coche por tramos reseñados) y GPX para Garmin,
    Suunto, Coros o Wikiloc. Vincular con Garmin directamente: descartado por Javier el 2026-11-15 (D-25), se queda el GPX.

## Decisiones pendientes (de Javier)

| # | Decisión | Contexto |
|---|---|---|
| D-04 | ¿Contorno blanco en las pistas? | El libro pide gris de bajo contraste en el mini mundo; hoy el filete blanco sólo sale con la capa de dificultad |
| D-05 | ¿Se pide a Baqueira autorización para leer su parte? | Lo publica en JSON, pero su aviso legal prohíbe reproducirlo sin autorización expresa. Todo preparado y sin conectar; qué pedirles y los pasos del día de la autorización en `docs/PARTE.md` |
| D-18 | ¿Dificultad oficial del parte en el plan? | La de OSM sigue la escala europea (`easy` = azul, `intermediate` = roja, `advanced` = negra) y hasta el 2026-10-28 el plan la leía como la americana (`easy` = verde): corregido. Quedan casos sueltos incoherentes (Dera Reina 1 y 2, azules, salen `easy` e `intermediate`). Cambia los planes. `docs/PARTE.md` |
| ~~D-07~~ | ~~¿Se corrige el sesgo frío del GFS?~~ | **Hecho el 2026-11-14**: con 31 días es −0,43 °C (no −0,9) y se corrige junto al del IFS (+0,26) y el ICON-EU (+0,62), §5.12. **Revisado el 2026-12-13** con 60 días: el sesgo cambia con el tiempo que hace y corregirlo empeora fuera de muestra; se retira (v1.2, §5.16) |
| D-08 | ¿Se busca bajar de 1,26 °C de error? | Exige AROME u observación local, no más código |
| D-09 | ¿Observación por debajo de 1.400 m? | No hay estación abierta entre 1.029 y 1.691 m: la inversión de valle no se puede medir |
| ~~D-11 / D-12~~ | ~~¿Pesos medidos? ¿ICON-EU principal?~~ | **Resuelto el 2026-11-14** (§5.12): ni pesos (salen casi iguales) ni ICON-EU, que es el peor solo. Media corregida de sesgo y mediana si discrepan: 1,13 → 1,09 °C fuera de muestra |
| D-13 | ¿Sensor de tipo de precipitación? | La XEMA no permite medir la cota de nieve |
| ~~D-14~~ | ~~Factores de fusión del modelo de nieve~~ | **Sustituido el 2026-11-14** por el balance de energía (§5.11): el índice daba al sol el 8 % de la fusión. Sigue sin validar: el espesor no sirve y la XEMA no mide la superficie |
| D-15 | ¿Gradiente sólo con niveles por encima del terreno del modelo? | Hoy no se puede medir: de 925/900/850/700 hPa sólo 700 queda por encima del terreno de los tres modelos (1.760–2.306 m). Exige ingerir 600 o 500 hPa (~coste de dos campos más por paso) |
| D-17 | Renovar la clave de Meteocat | Caduca el 31-10-2027: contestar al correo de renovación del SMC (la actualización avisa desde el 1-9-2027). Las fechas de temporada ya no hacen falta: desde el 2026-10-22 se consulta todo el año |
| D-26 | ¿Viento publicado con la media de los tres modelos en vez de la mediana? | Con 39 días (§5.14) la media acierta la categoría «en cristiano» ~2 puntos más (52,9 % frente a 50,9 % con un termómetro fuera; gana 25 de 39 días) y quita las falsas ventiscas, pero día a día aún no es firme. **Decidido el 2026-11-22: seguir midiendo**; la verificación diaria la mide al lado (`viento_media` por día en `resultado.json`). Decidir con el invierno. Aparte: ningún modelo prevé las ventiscas de las crestas (0 de 68) |
| D-24 | MeteoAran: archivar su autorización y decidir la cota de nieve | **Autorizada el 2026-11-14** e integrada (Modelos, archivo, medición; `docs/METEOARAN.md`). Falta pegar el texto de su respuesta en `cota/registro.py`. Medido: la cota de nieve de COTA va ~340 m más alta que la suya; la XEMA no decide quién acierta. Revisar la convención (isocero − 200 m) con el invierno |
| D-27 | ¿Se pide permiso a Cetursa (Sierra Nevada) para el parte, las cámaras y sus termómetros (Veleta, Borreguiles, Pradollano)? | Su aviso legal (leído el 2026-12-07) exige autorización escrita. Mientras tanto la web sólo enlaza. Con permiso: lector del parte, `imagenes: true` en `webcams.js` y Feratel en la página de privacidad |
| ~~D-28~~ | ~~Clave de AEMET OpenData~~ | **Resuelto el 2026-12-08**: en los secretos de GitHub (`AEMET_API_KEY`). Para usarla en el Mac falta en `.env`. Permite mirar también qué hay en Formigal |
| D-29 | ¿Se pide permiso a Grandvalira y a Astún/Candanchú para el parte y las cámaras? | Sus avisos legales (leídos el 2026-12-14) no permiten reproducir sin autorización. La web sólo enlaza. Con permiso: lector del parte e `imagenes: true` en `webcams.js` |
| ~~D-30~~ | ~~¿Se activa ya la lectura del boletín de aludes del Pirineo aragonés o se espera al permiso?~~ | **Decidido el 2026-12-22: activado ya** (Javier: «Activar ya»), con el permiso pedido a la vez. AEMET autoriza reproducir su boletín citándola; el aviso legal de aludes.aragon.es, de donde sale el mismo boletín en formato legible, lo prohíbe sin permiso escrito, y su página de datos abiertos dice que los datos están disponibles gratuitamente (los tres textos, leídos el 2026-12-21). Si Aragón dice que no, `cota/registro.py → aludes_aragon` vuelve a PENDIENTE. Carta en `docs/AUTORIZACIONES.md` |
| D-19 | ¿Se pide al SAIH Ebro permiso para leer sus telenivómetros? | Única observación abierta dentro de Formigal-Panticosa (Sarrios N014). El aviso legal de la CHE autoriza reproducir citando el origen, pero es genérico; su JSON no está documentado y la web sirve una cadena de certificados incompleta. Ver `cota/registro.py → saih_ebro` |

## Riesgos

- **Overpass (OSM) se cae a menudo**: las entradas de OSM están versionadas en `datos_internos/`.
- **Rate limit del ECMWF** en la hora punta: horarios elegidos fuera de ella y reintento con la pasada anterior.
- **Minutos de GitHub Actions**: no se cobran, porque el repo es público y Javier decidió el 2026-12-21 que siga así. En privado no cabrían en los 2.000 gratuitos: ~1.550 en los 21 primeros días de diciembre. Formigal-Panticosa (fase 1) añade ≲ 16 s por ejecución: ~30 min al mes, ~125 en el peor caso por el redondeo al minuto (paso 7). Medido en el Mac; falta confirmarlo en Actions.
- **La calidad visual puede tapar que un dato es estimado**: todo lo que no es dato va rotulado «ESTIMADO» o «Previsión».
