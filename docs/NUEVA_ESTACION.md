# Estación nueva, completa: la receta

Javier, 2026-12-14: «prepara unas instrucciones claras para que las
implantaciones del resto de estaciones sean plug-and-play (que sea siempre la
versión completa al máximo detalle)» y «el que más completo está es
BAQUEIRA».

**La regla.** Una estación nueva entra siempre completa, al nivel de
Baqueira: todas las capas de la tabla de abajo. Si una capa no se puede hacer
(una web que pide autorización, ningún sensor abierto cerca), no se simula ni
se calla: se enlaza la fuente oficial, se apunta en `cota/registro.py` como
`PENDIENTE` con la evidencia, y se dice en el resumen a Javier qué falta y
qué haría falta para tenerlo.

Se sigue en orden. Cada paso dice qué fichero se toca, qué se ejecuta y cómo
se comprueba. Astún-Candanchú (2026-12-14) se hizo así de punta a punta: su
código sirve de ejemplo para cada paso.

---

## 0. Qué es «completa»: las capas de Baqueira

| Capa | En Baqueira | En una estación nueva | Si no se puede |
|---|---|---|---|
| Previsión por sector y cota | 4 sectores × 3 cotas medidas (`prevision.json`) | pasos 2–6 | siempre se puede |
| Panorama con relieve, sol y noche | `panorama.json`, `relieve/*.webp` | paso 4 | siempre se puede |
| Remontes vivos en el panorama | `vida.js`, sólo con parte «abierto» | automático con el panorama | quietos sin parte |
| Observado (72 h medidas) y nieve acumulada medida | XEMA de Bonaigua (`pipeline/observado.py`) | paso 7, sólo con una estación abierta dentro del dominio | «sin datos» y enlace al parte oficial (`PARTES_OFICIALES`) |
| Parte oficial (pistas, remontes, pisado) | `parte.json` (`cota/parte.py`, preparado) | paso 7, sólo con autorización | enlace; `Fuente` en `PENDIENTE` |
| Nieve por zona | `nieve_zonas.json` | paso 8 | siempre se puede |
| Modelos | `modelos.json` | paso 8 | siempre se puede |
| Plan del día | `pistas_sol.json` y `ruta.js → ESTACION_PLAN` | paso 9 | siempre se puede (OSM) |
| Fechas de temporada (sin plan con la estación cerrada) | `ESTACION_PLAN[…].temporada` | paso 9 | `abre: null`: sin plan |
| Webcams | 18 cámaras con imagen (permiso) | paso 10 | lista por sector y enlace a su página |
| Travesía y Planifica | Val d'Aran, boletín del ICGC leído | paso 11 | boletín del Pirineo aragonés leído, con candado (D-30); meteo.ad, enlazado |
| Página propia, buscador y sitemap | `index.html` | paso 12 | siempre se puede |
| Verificación de la previsión | termómetros de la XEMA (`puntos_verificacion`) | paso 7 | se dice que no está verificada allí |

Estado el 2026-12-14 (✔ hecho, ↗ sólo enlazado, ✘ no hay; «candado»: lector
escrito y probado que no pide nada hasta que la estación lo autorice,
docs/AUTORIZACIONES.md):

| | Baqueira | Sierra Nevada | Grandvalira | Astún-Candanchú | Formigal | Cerler |
|---|---|---|---|---|---|---|
| Previsión y panorama | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Observado y nieve medida | ✔ XEMA | ✘ (AEMET sólo verifica) | ✘ | ✘ | parte de Aramón | parte de Aramón |
| Parte oficial | candado | ↗ (sin lector: robots.txt) | candado | Candanchú: candado; Astún ↗ | ✔ leído | ✔ leído |
| Nieve por zona y Modelos | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Plan del día y fechas | ✔ | ✔ | ✔ | ✔ | ✔ (manda el parte) | ✔ (manda el parte) |
| Webcams | ✔ con imagen | ↗ | ↗ | ↗ | ↗ | ↗ |
| Travesía y Planifica | ✔ boletín leído | ✔ sin boletín oficial | ✔ boletín ↗ | ✔ boletín: candado | ✔ boletín: candado | ✔ boletín: candado |

Las seis completas desde el 2026-12-14 (Javier: «completalas»). Lo que
queda depende de otros: los permisos de partes y webcams
(docs/AUTORIZACIONES.md) y un sensor de nieve abierto dentro de cada
estación, que sólo tiene Baqueira.

El parte de la estación, cuando se lee (Aramón; los demás con permiso),
manda sobre las fechas de temporada en el plan del día: si dice cerrada no
hay plan; si funciona algún remonte, sí (`ruta.js → estadoPorParte`, con
`parteSimple: true` en `datos.js`).

---

## 1. Antes de tocar nada: lo que se lee y se decide

Con fuente y fecha para cada dato (CLAUDE.md, regla 3). Si una web no se deja
leer con `curl` (Baqueira da 403), se usa el agente de lectura web y, si
tampoco, la prensa, y se dice de dónde sale.

1. **Sectores oficiales**: los del parte de la estación, con la lista de
   remontes de cada uno. Si la estación no publica sectores, los pone COTA
   con nombres de parajes o remontes reales y se dice en `fuente_sectores`.
2. **Fechas de temporada**: apertura y cierre anunciados, y si ahora está
   abierta, cerrada o cerrada temporalmente (`pausa`).
3. **Aviso legal** de la web: si permite reproducir el parte y las cámaras.
   Casi nunca: entonces el parte y las webcams sólo se enlazan.
4. **Webcams**: la URL de su página y el nombre de cada cámara, para
   repartirlas por los sectores de COTA.
5. **Aparcamientos y primer remonte** de cada uno (OSM, paso 9).
6. **Boletín de aludes** de la zona: ICGC (Cataluña, se lee), AEMET y
   Gobierno de Aragón (Pirineo aragonés: `boletin: 'aemet'` y
   `construccion/travesia_aludes.py`, que pone las zonas a cada cima),
   meteo.ad (Andorra, se enlaza). El Pirineo navarro tiene otro, sin mirar. Si es otro,
   hace falta una entrada nueva en `web/mundo/travesia_zona.js → BOLETINES`.
7. **Observación abierta** dentro del dominio (XEMA, AEMET, Météo-France):
   termómetro y, sobre todo, sensor de nieve.
8. **Remontes de OSM proyectados o en obras** (`proposed=yes`,
   `construction`): no existen y no entran (paso 2).
9. **Si son dos dominios sin remonte entre ellos** (Astún y Candanchú): el
   plan necesita un `aviso` y la prueba de dominio (paso 9).

---

## 2. OpenStreetMap y cotas

Ficheros: `construccion/osm_estacion.py → BBOX` (sur, oeste, norte, este: el
dominio con ~1 km de margen) y `construccion/estacion_nueva.py → ESTACIONES`.

```bash
.venv/bin/python -m construccion.osm_estacion <id>     # baja y versiona datos_internos/<id>/osm_*_raw.json
.venv/bin/python -m construccion.estacion_nueva <id>   # puntos.json, pistas/remontes/lugares.geojson, bosque, edificios
```

La entrada de `ESTACIONES` lleva:

- `nombre`, `bbox_mdt` (dominio y 8 km alrededor, el horizonte del sol),
  `nombres` (id de sector → nombre, en el orden del terreno de oeste a este)
  y `fuente_sectores` si los sectores son de COTA.
- `sector_de`: **cada** remonte de OSM (`way id: sector`, con el nombre en un
  comentario). El script se para si falta uno o si sobra uno que OSM ya no
  tiene.
- `fuera`: lo que no entra, con el motivo (`{id: "nombre (motivo)"}`). Los
  remontes proyectados o en obras van aquí siempre; si no, el script se para.
- `sin_cota`: remontes que se dibujan pero no dan cota (enlaces largos).
- `lugares`: 3 a 5 cimas o puertos con nombre exacto de OSM, para la nieve
  por zona y los rótulos.

Se comprueba en la salida: «relieve frente a OSM» (mediana de pocos metros y
más del 80 % a menos de 20 m; si no, el MDT05 no cubre la zona), y las tres
cotas de cada sector (baja · media · alta, con el remonte de cada una).

Overpass: `overpass-api.de` tiene vetado este equipo; todo pasa por
`travesia_refugios.consulta_overpass`, que prueba espejos. Si fallan todos, se
reintenta más tarde: nunca se escribe un fichero vacío.

## 3. La estación en el motor

- `cota/estaciones.py`: el id en `_NUEVAS` y un `Estacion(...)` (país,
  región, zona horaria, `fuente`, `nota`) en `catalogo()`.
- `tests/test_estaciones.py → EstacionesNuevas.ESPERADO`: sectores en orden y
  altitudes mínima y máxima que anuncia la estación.

## 4. Panorama

`construccion/escenario.py`: los nombres de sector y una línea `_nueva(id,
NOMBRES, lat0, lon0, angulo, curvas, raster_base_m, k_prof=…,
exageracion=…, ancho_min_m=…)` en `todos()`. La cámara se elige midiendo:

```bash
for a in $(seq 0 15 345); do COTA_ESCENARIO=<id> COTA_ANGULO=$a .venv/bin/python -m construccion.panorama --medir | tail -1; done
# afinar con COTA_K_PROF (0,32–0,56), COTA_EXAG (1,2–1,6) y COTA_ANCHO_MIN
COTA_ESCENARIO=<id> .venv/bin/python -m construccion.panorama
COTA_ESCENARIO=<id> .venv/bin/python -m construccion.relieve_render   # ~10 min, en segundo plano
```

Criterio: el que menos remontes y pistas tapa sin que la imagen salga
alargada. Si sale de más de ~1.000 px de alto o las láminas pasan de 150 KB,
subir `ancho_min_m` (Cerler: de 7.000 a 10.000 m, un 15 % menos de peso). La
tabla de la cámara elegida va en `docs/PANORAMA.md`. En `web/mundo/main.js →
CENTRO`, el sector del medio del panorama.

## 5. Ingesta y previsión

La ingesta del workflow ya incluye todo `catalogo()`. En local, para tener
datos ya:

```bash
horario=$(seq -s, 0 1 78); tres=$(seq -s, 0 3 78); seis=$(seq -s, 84 6 348); seisi=$(seq -s, 84 6 120)
.venv/bin/python -m cota.ingesta --estaciones <id> --modelos gfs_0p25 --pasos "$horario,$seis" &
.venv/bin/python -m cota.ingesta --estaciones <id> --modelos ifs_oper_0p25 --pasos "$tres,$seis" &
.venv/bin/python -m cota.ingesta --estaciones <id> --modelos icon_eu --minimo --pasos "$tres,$seisi" &
wait
.venv/bin/python -m pipeline.export_prevision --estacion <id>
```

## 6. Parte, webcams y aviso legal en el registro

`cota/registro.py → FUENTES`: una `Fuente` por web de la estación (parte y
cámaras), con `licencia`, `redistribucion`, `evidencia` (qué se leyó y
cuándo) y `estado` (`PENDIENTE` mientras no haya autorización).
`pipeline/export_prevision.py → PARTES_OFICIALES`: la URL del parte, que la
web enlaza cuando no hay nieve medida.

## 7. Observado, nieve medida y verificación (lo que acerca a Baqueira)

- **Sensor abierto dentro del dominio** (como Bonaigua): lector en
  `pipeline/observado.py` y la estación en `puntos_verificacion()`; la nieve
  acumulada sale de él (`nieve_en_suelo`). Hay que medir su ruido antes de
  fijar umbrales (Bonaigua: menos de 10 cm es ruido).
- **Parte de la estación con licencia o autorización**: lector como
  `cota/parte_aramon.py` (Formigal y Cerler) o `cota/parte.py` (Baqueira),
  y la estación en `tiene: ['parte']` sólo si da pistas y remontes.
- Si no hay ninguna de las dos: `nieve_suelo` queda «sin datos» con el
  enlace al parte, y se dice en el resumen. Nunca se estima la nieve
  acumulada sin decirlo.

## 8. Nieve por zona y Modelos

```bash
COTA_ESCENARIO=<id> .venv/bin/python -m construccion.solar --exportar   # datos_internos/<id>/solar_zonas.json
.venv/bin/python -m pipeline.nieve --exportar --estacion <id>
.venv/bin/python -m pipeline.export_modelos --estacion <id>
```

En `pipeline/comprueba_publicacion.py → COMPLETAS`, el id. En `actualiza.sh`,
un bloque como el de Astún-Candanchú (previsión, modelos, nieve,
comprobación; si falla, borra los tres y avisa).

## 9. Plan del día

```bash
COTA_ESCENARIO=<id> .venv/bin/python -m construccion.rutas_sol    # web/datos/<id>/pistas_sol.json
```

`web/mundo/ruta.js → ESTACION_PLAN[<id>]`:

- `nombres`: los sectores, en el orden del terreno.
- `entradas`: un aparcamiento real de OSM por núcleo, con el remonte que sale
  a su lado (nombre exacto de OSM) y su sector. Los aparcamientos:
  ```python
  from construccion.travesia_refugios import consulta_overpass
  consulta_overpass('[out:json][timeout:120];(way["amenity"="parking"](S,O,N,E);node["amenity"="parking"](S,O,N,E););out center tags;')
  ```
  `quedate`: el sector del principiante si no es el de la entrada;
  `sinPrincipiante`: el porqué, si desde ahí no hay plan para él (Los
  Peñones, El Tobazo). Lo dice la prueba: un principiante sin plan falla.
- `temporada: { abre, cierra, visto, fuente, pausa? }`: las fechas
  ANUNCIADAS. `abre: null` si no las hay; `pausa: { desde, hasta, motivo }`
  si abrió y volvió a cerrar. Sin fechas no hay plan.
- `aviso`: lo que el plan tiene que decir siempre (dos dominios sin remonte
  entre ellos).

`web/mundo/afluencia.js`: los remontes que salen de los aparcamientos en
`DE_ACCESO` y los de los núcleos donde se cruza la gente en `NUCLEO`.

`tests/plan_dia.test.mjs`: el id en la lista de estaciones completas (todos
los días, niveles y entradas con las reglas de siempre) y, si son dos
dominios, su mapa sector → dominio; y en la de fechas.

## 10. Webcams

`web/mundo/webcams.js`: una lista `CAMARAS_<ID>` (`sector`, `nombre` como lo
da la estación, `url: null` sin permiso) y la entrada en `ESTACIONES_WC`:
`imagenes` (false sin permiso), `permiso` («escrita», «expresa», «previa»),
`nombre`, `pagina` o `paginas` (varias webs), `sectores` y `camaras`. Con
permiso, como Baqueira: imagen, hora y servidores en la política de
privacidad.

## 11. Travesía y Planifica

`construccion/travesia_zona.py → ZONAS`: una zona nueva (`dem` con el
valle entero, `caja_c2c`, `caja_cimas`, rutas en `datos_internos/<zona>/` y
`web/datos/<id>/travesia`, `boletin`). Luego:

```bash
export COTA_TRAVESIA=<zona>
.venv/bin/python -m construccion.travesia_zona       # MDT05 de la zona
.venv/bin/python -m construccion.travesia_osm
.venv/bin/python -m construccion.travesia_c2c
.venv/bin/python -m construccion.travesia            # ~2 min
.venv/bin/python -m construccion.travesia_teselas
.venv/bin/python -m construccion.travesia_refugios
.venv/bin/python -m construccion.travesia_grafo
```

`web/mundo/datos.js → ESTACIONES[<id>].travesia`: `nombre`, `datos`, `cima`
(la que se abre al entrar, cerca de la estación), `boletin`, `ejemplos` del
buscador y `sinOrtofoto` si el PNOA no cubre la zona (Andorra). Pruebas en
`tests/test_travesia_zona.py`; una sección en `docs/TRAVESIA.md` con lo que
salió (cimas, itinerarios, refugios, salidas) y una línea en
`datos_internos/LEEME.md`.

## 12. Web: menú, página propia y buscador

`web/mundo/datos.js → ESTACIONES[<id>]`: `tiene: ['nieve', 'plan',
'modelos', 'webcams', 'travesia']` (y `'parte'` si lo hay), y en `zonas` el
origen del panorama (`lat`, `lon`), `pagina` (`<id>.html`), `region`,
`alias` del buscador y `sectores`. La página la genera
`pipeline/paginas_estacion.mjs` (en `.gitignore`); su prueba,
`tests/paginas_estacion.test.mjs`.

La página necesita además su **guía escrita**: un texto en
`pipeline/textos_estacion.mjs → TEXTOS` (entrada, un párrafo por sector, qué
mirar y acceso). Se escribe a mano, distinta de las demás, con las cifras
sacadas de los datos; sin ella el generador se para
(`tests/textos_estacion.test.mjs`).

## 13. Comprobar

```bash
.venv/bin/python -m unittest discover -s tests
node --test tests/*.test.mjs
node pipeline/paginas_estacion.mjs web
```

- `ver_mundo.js` con datos frescos (los versionados de Baqueira son viejos y
  dan fallos que no son de la estación nueva): copiar `web/` a una carpeta
  temporal, bajar encima `prevision.json`, `nieve_zonas.json` y
  `modelos.json` de https://cotameteo.es y servirla.
- Playwright, escritorio (1440 px) y móvil (390 px), sin errores de consola:
  `<id>.html`, y `plan`, `webcams`, `modelos`, `travesia` y `planifica` con
  `?estacion=<id>`, más la portada y otra estación para ver que no se rompió
  nada. Capturas de Travesía, Webcams y del plan.
- El navegador del panel guarda módulos viejos en caché: un error de
  importación que no está en el código es eso. Manda Playwright, que arranca
  limpio.
- Pesos: láminas de relieve de menos de ~150 KB; travesía de menos de
  ~10 MB.

## 14. Documentar y publicar

- `CLAUDE.md` (la estación, sus fechas de temporada y lo que falta),
  `docs/PANORAMA.md` (cámara), `docs/TRAVESIA.md`, `docs/ROADMAP.md` si
  cambia un paso, y esta receta si algo no salió como dice.
- Commit en español explicando el porqué, con lo comprobado y lo que falta.
- Push a `main` sólo con el permiso de Javier; la web se actualiza con el
  siguiente `prevision.yml` o a mano:
  `gh workflow run prevision.yml --repo jb-skt/cota`.

## Trampas que ya pasaron

- Un remonte proyectado de OSM tomado por real (la telecabina
  Astún-Candanchú): ahora el script se para.
- Francia no tiene relieve en el MDT05: sale «sin dato» (hueco al fondo del
  panorama; cimas francesas sin caras).
- La ortofoto PNOA no cubre Andorra (`sinOrtofoto`).
- Las fechas de temporada cambian con la nieve: Baqueira la movió dos veces
  en 2026 y Astún-Candanchú abrió y volvió a cerrar. Hay que mirarlas cada
  semana en temporada.
- Panorama demasiado alto: más ancho mínimo.
- Sierra Nevada: su API está vetada en su robots.txt. Leer el robots.txt de
  cada estación antes de pedir nada.
