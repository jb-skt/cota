# COTA · hoja de ruta

Actualizada el 22 de octubre de 2026. Lo hecho está en git; aquí va lo que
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

## Siguientes pasos, por orden

1. **Validar en temporada lo que hoy es convención.** El plan del día y el
   estado de la nieve usan umbrales sin validar (sol acumulado, viento que
   barre, «excepcional», velocidades de bajada, tiempos de remonte). En cuanto
   haya nieve: contrastar con observación (XEMA), con el parte y con lo que
   digan esquiadores. Ajustar en `web/mundo/ruta.js` (constantes arriba).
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
   `?demo=parte`. Fuera de su web la estación responde 403: la autorización
   tiene que traer una vía de acceso.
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
4b. **Lo que dejó abierto la v1.3**: recalibrar la banda de incertidumbre
   (con la mezcla contiene la observación el 81 % de las veces en invierno,
   más ancha que una desviación típica) y atacar el valle (Vielha, ~2 °C de
   error en invierno, inversión). La media de los tres sigue ganando a la
   mediana también con la mezcla: entra en D-11/D-12.
5. **Météo-France AROME (1,3 km)**: falta `METEOFRANCE_CLIENT_SECRET` en
   `.env` para OAuth2 (`cota/oauth.py` ya está). Es la vía para bajar del
   techo de 1,26 °C (D-08).
6. **Mapa con zoom y desplazamiento** sobre el panorama (requisito de Javier
   del 2026-10-11; el visor 3D de MapLibre se retiró).
7. **Segunda estación** (Formigal-Panticosa o Grandvalira): descriptor de
   estación, MDT de su ámbito, OSM, proyección del panorama.
8. **Pendientes del libro de marca**: proporción cromática. Hecho el
   2026-10-26: escala tipográfica por tokens (`--tipo-h1/h2/label`) e iconos
   del libro en toda la previsión, el panel y «El día» (falta la luna: el
   libro no la tiene y de noche sigue la propia).
9. **Higiene**: correr
   `ver_mundo.js` en CI; dominio propio en Vercel; el buscador de la cabecera
   no hace nada (o se conecta a varias estaciones o se quita).
10. **Ideas de Javier aún sin empezar**: reportes de usuarios por zona (tipo
    Waze), sombras/estado de nieve por zona con más detalle, alertas
    personales con avisos reales.

## Decisiones pendientes (de Javier)

| # | Decisión | Contexto |
|---|---|---|
| D-04 | ¿Contorno blanco en las pistas? | El libro pide gris de bajo contraste en el mini mundo; hoy el filete blanco sólo sale con la capa de dificultad |
| D-05 | ¿Se pide a Baqueira autorización para leer su parte? | Lo publica en JSON, pero su aviso legal prohíbe reproducirlo sin autorización expresa. Todo preparado y sin conectar; qué pedirles y los pasos del día de la autorización en `docs/PARTE.md` |
| D-18 | ¿Dificultad oficial del parte en el plan? | La de OSM es incoherente en Baqueira (Dera Reina 1 y 2, azules, salen `easy` e `intermediate`). Cambia los planes. `docs/PARTE.md` |
| D-07 | ¿Se corrige el sesgo frío del GFS (−0,9 °C)? | Medido con 637 casos de octubre: hace falta una temporada para fijarlo |
| D-08 | ¿Se busca bajar de 1,26 °C de error? | Exige AROME u observación local, no más código |
| D-09 | ¿Observación por debajo de 1.400 m? | No hay estación abierta entre 1.029 y 1.691 m: la inversión de valle no se puede medir |
| D-11 / D-12 | ¿Pesos medidos en la mezcla? ¿ICON-EU como principal? | La media simple GFS+ICON empeora; ICON-EU solo fue mejor en 5 de 6 estaciones |
| D-13 | ¿Sensor de tipo de precipitación? | La XEMA no permite medir la cota de nieve |
| D-14 | Factores de fusión del modelo de nieve | r ≈ 0,39 con cualquiera: congelados en 0,150 / 0,00050 |
| D-15 | ¿Gradiente sólo con niveles por encima del terreno del modelo? | Hoy no se puede medir: de 925/900/850/700 hPa sólo 700 queda por encima del terreno de los tres modelos (1.760–2.306 m). Exige ingerir 600 o 500 hPa (~coste de dos campos más por paso) |
| D-17 | Renovar la clave de Meteocat | Caduca el 31-10-2027: contestar al correo de renovación del SMC (la actualización avisa desde el 1-9-2027). Las fechas de temporada ya no hacen falta: desde el 2026-10-22 se consulta todo el año |

## Riesgos

- **Overpass (OSM) se cae a menudo**: las entradas de OSM están versionadas en `datos_internos/`.
- **Rate limit del ECMWF** en la hora punta: horarios elegidos fuera de ella y reintento con la pasada anterior.
- **Minutos de GitHub Actions**: ~1.300 al mes de 2.000 gratuitos (4 ejecuciones diarias) (repo privado).
- **La calidad visual puede tapar que un dato es estimado**: todo lo que no es dato va rotulado «ESTIMADO» o «Previsión».
