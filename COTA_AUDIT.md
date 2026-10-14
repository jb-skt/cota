# COTA · Auditoría técnica

**Fecha:** 14 de octubre de 2026
**Alcance:** repositorio `~/Downloads/meteo-esqui` completo
**Método:** inspección directa de ficheros y ejecución de las pruebas existentes.
No se ha modificado ni eliminado código. Cada afirmación de este documento sale
de una comprobación; lo que no he podido verificar está marcado como tal.

> **Aviso de lectura.** Este repositorio no es una aplicación con backend. Es un
> **pipeline de datos en Python que escribe ficheros estáticos** y un
> **frontend sin framework** que los lee. Entenderlo así evita buscar una
> arquitectura que no existe.

---

## 1. Arquitectura actual

### 1.1 Lenguajes, frameworks y versiones

| Capa | Qué hay | Verificado en |
|---|---|---|
| Procesado de datos | **Python 3.14** (Homebrew) en `.venv`, con `numpy`, `pillow`, `certifi`. No hay `requirements.txt` | `.venv/`, imports de los 20 scripts |
| Frontend | **Sin framework.** HTML + CSS + JavaScript nativo. La portada usa **módulos ES**; la app de 7 pantallas usa scripts clásicos | `web/landing.html`, `web/index.html` |
| Mapa 3D | **MapLibre GL JS 5.6.0**, vendorizado localmente (no CDN) | `web/vendor/`, `package.json` |
| Pruebas | **Playwright 1.56.1** (devDependency) | `package.json` |
| Despliegue | **Vercel**, sitio estático | `web/vercel.json`, `web/.vercel/project.json` |
| Build | **No hay.** Ni bundler, ni transpilación, ni paso de compilación | — |

**No existe:** base de datos, backend, API propia, cola de trabajos, planificador,
contenedores, CI, gestión de secretos ni variables de entorno.

### 1.2 Estructura

```
meteo-esqui/
├── *.py                 20 scripts: descarga, proceso y exportación
├── ver_*.js             4 scripts de verificación con Playwright
├── web/                 lo único que se publica (14 MB)
│   ├── landing.html     ── PORTADA ACTUAL (mini mundo)
│   ├── mundo/           ── motor de la portada (6 módulos ES)
│   ├── index.html       ── app de 7 pantallas (script inline, 47 KB)
│   ├── mapa3d.js        ── pantalla 04, terreno real MapLibre
│   ├── app.js           ── v1 de tarjetas, sólo la usa v1-tarjetas.html
│   ├── v1-tarjetas.html ── archivado
│   ├── v2-relieve.*     ── archivado
│   ├── datos/           4,8 MB de JSON, GeoJSON, PNG y WebP
│   ├── tiles/dem/       7,0 MB · 144 teselas Terrain-RGB
│   ├── vendor/          988 KB · MapLibre
│   └── glyphs/          416 KB · tipografías PBF del mapa
└── *_cache/             cachés locales, no se publican
```

### 1.3 "Base de datos", almacenamiento y caché

No hay base de datos. El almacenamiento es **el sistema de ficheros**:

| Caché | Contenido | Política |
|---|---|---|
| `dem_cache/` | Mosaico MDT05 (`mosaico.npz`) y campos del panorama | Manual: si el fichero existe, no se vuelve a descargar |
| `obs_cache/` | Observación XEMA | Idem |
| `modelos_cache/` | Histórico de modelos para calcular pesos | Idem |
| `osm_cache/` | Respuestas de Overpass | Idem |
| `webcam_cache/` | Últimas imágenes de las cámaras | Se sobrescribe |
| `elev_cache.json` | Elevaciones consultadas a Open-Meteo | Acumulativo |

**Ninguna caché tiene caducidad.** Se invalidan borrando el fichero a mano.

En producción, `vercel.json` sí define política HTTP: `/tiles/` y `/vendor/`
inmutables un año, `/datos/` 900 s con revalidación. Es correcto para lo que hay.

### 1.4 Servicios meteorológicos y APIs conectadas

| Servicio | Para qué | Dónde | Clave |
|---|---|---|---|
| **Open-Meteo Forecast** | Previsión horaria | `meteo_cotas.py`, `meteo_rejilla.py`, `baqueira_prevision.py` | No |
| **Open-Meteo Historical Forecast** | 9 modelos × 3 meses para calcular pesos | `modelos.py` | No |
| **IGN · WCS INSPIRE** | MDT05 (5 m) | `dem_descarga.py` | No |
| **Meteocat XEMA** (Socrata) | Observación real, 15.109 h | `obs_xema.py` | No |
| **Overpass / OSM** | Pistas, remontes, bosque, edificios | `pistas_geojson.py`, `osm_paisaje.py` | No |
| **Baqueira S3** | 5 webcams públicas | `webcams.py` | No |

**Todas son fuentes abiertas sin autenticación.** No hay ninguna clave en el
repositorio, y por tanto tampoco ningún secreto expuesto. Tampoco hay
`.env.example`.

**SnowSure.ai:** el entorno expone un servidor MCP con ~50 herramientas suyas.
**No está conectado al producto ni se ha usado**, en coherencia con la decisión
de no depender de su API.

### 1.5 Procesos de transformación

Cadena verificada, de origen a pantalla:

```
IGN MDT05 ──► dem_descarga.py ──► mosaico.npz
                                      ├─► dem_tiles.py ─────► tiles/ + curvas
                                      ├─► panorama.py ──────► panorama.json
                                      │                       panorama_superficie.png
                                      │                       panorama_campos.npz
                                      └─► solar.py ─────────► solar_zonas.json

OSM ─► pistas_geojson.py ─► pistas/remontes.geojson ─┐
       osm_paisaje.py ───► bosque/edificios.json ────┼─► relieve_render.py
                                                      │   └─► 31 láminas WebP
XEMA ─► obs_xema.py ─┐                                │
Open-Meteo hist. ────┴─► modelos.py ─► pesos_modelos.json
                                              │
Open-Meteo ──────────────────────────────────┴─► meteo_cotas.py ─► cotas.json
                                                  meteo_rejilla.py ─► meteo_rejilla.json
                                                                       │
solar_zonas + meteo_rejilla ─► nieve.py ─► nieve_zonas.json
```

**Todo el encadenado es manual.** No hay orquestador que lo ejecute en orden ni
que detecte que una etapa quedó obsoleta respecto a otra.

### 1.6 Despliegue y entorno

- Proyecto Vercel **ya vinculado**: `projectId prj_tRUthrUIo5HjDfPKMXYBvE31V4hG`,
  `orgId team_qdQh9ibnjOCtaxLhsIJQZbKp`, nombre `web`.
  *No he verificado que exista un despliegue publicado ni su URL;* el fichero de
  vínculo existe, eso es todo lo que puedo afirmar.
- Raíz de despliegue: `web/`. 14 MB de activos estáticos.
- Sin variables de entorno, sin entornos separados, sin CI.

### 1.7 Dependencias y scripts

`package.json`:
- `maplibre-gl` (producción) — pero **se sirve la copia vendorizada**, no la de
  `node_modules`. La dependencia está para fijar la versión de origen.
- `vercel` (producción) — es una **herramienta de CLI, no una dependencia de
  ejecución**. Está en el bloque equivocado.
- `playwright` (desarrollo) — correcto.
- `scripts.test` → `echo "Error: no test specified" && exit 1`. **Las pruebas
  existen pero no están conectadas a `npm test`.**

Python: sin `requirements.txt`. Las dependencias (`numpy`, `pillow`, `certifi`)
sólo constan en el `README` y en el `.venv`.

---

## 2. Estado funcional

Clasificación: **implementada** / **parcial** / **simulada** / **no implementada**.
El detalle pantalla a pantalla está en `COTA_EXISTING_FEATURES.md`.

| Funcionalidad | Estado | Nota |
|---|---|---|
| Página principal (portada / mini mundo) | **Implementada** | `landing.html`, con datos reales |
| Buscador de estaciones | **No implementada** | El campo existe en la cabecera y su `submit` está anulado |
| Catálogo de estaciones | **No implementada** | — |
| Landing por estación | **Implementada para una sola estación** | Baqueira Beret está cableada en todo el pipeline |
| Previsión por horas | **Parcial** | Real en la portada (72 h); **simulada** en la pantalla 03 |
| Previsión por altitud | **Implementada** | 12 puntos reales (4 sectores × 3 cotas) |
| Meteogramas y gráficos | **Simulada** | La pantalla 03 dibuja series de la función `weather()` |
| Mapas y pistas | **Implementada** | Pantalla 04: MDT05 real, 234 pistas, 36 remontes |
| Comparador de estaciones | **Simulada** | Formigal y Cerler **no tienen ningún dato real** |
| Alertas | **Simulada** | «Guardar» sólo cambia el estado local de la interfaz |
| Visualización dinámica de la montaña | **Implementada** | 31 láminas de luz + capas atmosféricas |
| Estado de apertura de pistas y remontes | **No implementada** | Sin fuente oficial; la interfaz muestra «Sin datos» |
| Afluencia por webcams | **Parcial** | Tubería montada, índice **sin calibrar** |

### 2.1 Datos ficticios, hardcodeados o de prueba — INVENTARIO COMPLETO

Esto es lo más importante de la auditoría.

**A · `web/index.html` líneas 95–100 — el generador sintético**

```js
const sdata=[{name:'Baqueira Beret',…,seed:1,baseSnow:15,baseWind:24,baseTemp:-2},
             {name:'Formigal',…,seed:2,…},{name:'Cerler',…,seed:3,…}];
function weather(si,di,ai){ … const flurries=[.45,.85,1.1,1.25,.95,.7,.4,.25]; … }
```

`weather()` genera temperatura, viento, rachas, nieve, visibilidad y
probabilidad de precipitación con **fórmulas deterministas sobre semillas
fijas**. No consulta ninguna fuente. De ella dependen **seis de las siete
pantallas**: 01 Estación, 02 Por cotas, 03 Evolución, 05 Comparar, 06 Cuándo ir
y 07 Alertas.

A favor del prototipo: la interfaz **lo declara**. Hay avisos literales como
«Previsión orientativa · valores sintéticos y no operativos», «No se ha
consultado un modelo meteorológico real» y «MODELO DEMO». Eso es honestidad, no
un engaño; pero sigue siendo una funcionalidad **no construida**.

**B · Las otras dos estaciones son nombres sin datos.** Formigal y Cerler
existen únicamente como tres números de semilla. No hay DEM, ni geometría, ni
previsión, ni cotas de referencia. **El comparador no compara nada real.**

**C · Escenarios de demostración de la portada.** 14 presets más el editor, en
`web/mundo/datos.js`. Están **correctamente etiquetados** como `origen: 'demo'`
y se pintan con la píldora «Escenario simulado». Es un laboratorio deliberado,
no deuda — pero conviene que nadie lo confunda con previsión.

**D · Operativa simulada.** `operativaDemo()` inventa remontes y pistas abiertos
con un generador congruente; sólo se activa con un escenario demo. La operativa
real declara `no_disponible`. **Correcto por diseño.**

**E · Índice de afluencia sin calibrar.** `webcams.py` mide cobertura de nieve
(comprobable) y un índice de actividad que **no se ha validado contra ningún
conteo**. El propio fichero de salida lo advierte.

---

## 3. Diseño y libro de marca

### 3.1 Documentos y activos localizados

| Qué | Dónde |
|---|---|
| Libro de marca COTA (Brand Book Studio v3) | `~/Downloads/COTA_Brand_Book_Studio_v3_ACTUALIZADO.html`, **fuera del repositorio** |
| Tokens aplicados | `web/mundo/mundo.css`, bloque `:root` |
| Tabla de cumplimiento | `README.md`, sección «Cumplimiento del libro de marca» |
| Normas del proyecto | `CLAUDE.md` |

**Riesgo:** la fuente de verdad de la identidad **vive fuera del repositorio**.
Si se pierde ese fichero o cambia de versión, nada en el repositorio permite
reconstruir la decisión. *Propuesta:* copiarlo a `docs/brand/` y versionarlo.

### 3.2 Lo que hay que preservar — comprobado

- **La montaña de la portada se conserva**, y es la misma geometría en los 15
  estados. Hay una prueba automática que lo verifica comparando la silueta a lo
  largo de nueve horas del día.
- **Día, noche, amanecer, atardecer, sol, nubes, lluvia, nieve, niebla y
  combinaciones:** las 14 atmósferas de referencia del libro están
  implementadas, más un editor para combinarlas libremente.
- **Contorno blanco de las pistas:** ⚠️ **esto NO está en la portada actual.**
  El filete blanco existía en `v2-relieve.js` (la portada anterior, archivada).
  En el mini mundo las pistas se dibujan en gris sin orla, siguiendo el
  cap. 6 del libro de marca («en el mini mundo inicial las pistas se dibujan en
  gris con contraste bajo»). **Hay un conflicto entre el acuerdo citado en el
  encargo y lo que dice el libro de marca.** Requiere decisión: ver
  `COTA_IMPLEMENTATION_ROADMAP.md`, decisión D-04.

### 3.3 Identidad: estado real

Aplicado: nombre COTA, símbolo de cinco líneas, paleta completa, Barlow +
Instrument Sans, colores de dificultad, gramática de remontes (aéreo continuo /
arrastre discontinuo), estados operativos con símbolo además de color.

Pendiente: los **61 iconos SVG del libro no están integrados** (la portada usa
iconos propios), la escala tipográfica está aproximada con `clamp()` en vez de
tokens nombrados, y la app de 7 pantallas conserva su interfaz anterior al libro.

---

## 4. Deuda técnica

Ordenada por gravedad. Cada punto indica cómo se ha comprobado.

### 4.1 Grave

**D1 · Error de zona horaria en el modelo de nieve.** *Verificado.*
`meteo_rejilla.py:48` pide a Open-Meteo `timezone=Europe/Madrid`, de modo que
las horas del fichero son **locales** (`"2026-10-12T01:00"`, sin sufijo).
`nieve.py:327` las etiqueta como UTC:

```python
t = datetime.fromisoformat(horas_meteo[h]).replace(tzinfo=timezone.utc)
```

y las pasa a `posicion_solar(cuando_utc, …)`. **La posición del sol se calcula
con 1 h de desfase en invierno (CET) y 2 h en verano (CEST).** Afecta al término
de radiación del modelo de fusión. La calibración absorbió parte del sesgo, así
que **corregirlo obliga a recalibrar**: no es un arreglo de una línea.

**D2 · Las horas se interpretan en la zona del navegador.** *Verificado.*
`cotas.json` guarda `"2026-10-13T01:00"` sin zona. El frontend hace
`new Date(doc.horas[i])`, que en JavaScript interpreta una cadena sin sufijo
como **hora local del navegador**. Para un usuario en Madrid es correcto por
casualidad; desde otra zona, la hora mostrada y la posición del sol son
erróneas. Mismo origen en `datos.js` para los escenarios.

**D3 · Sin planificación de ninguna clase.** *Verificado:* no hay cron, ni
GitHub Actions, ni función programada. Los datos se regeneran ejecutando
scripts a mano. **`meteo_rejilla.json` tiene dos días y `cotas.json` uno.** Un
sitio meteorológico con datos de hace 48 h está roto, por muy bien construido
que esté.

### 4.2 Importante

**D4 · Manejo de errores casi ausente.** *Verificado:* **12 de los 20 scripts
Python no contienen un solo `try`** (`panorama.py`, `relieve_render.py`,
`nieve.py`, `solar.py`, `meteo_rejilla.py`, `dem_tiles.py`,
`pistas_geojson.py`, `dem_lugares.py` y 4 exportadores). Un fallo de red o un
fichero ausente aborta con traza y **deja la salida a medias**, sin escritura
atómica: un `panorama.json` truncado rompería la portada en producción.

Sólo `meteo_cotas.py` implementa reintentos con espera (429/503). Los demás, no.

**D5 · Cachés sin caducidad.** *Verificado:* la invalidación es borrar el
fichero. `elev_cache.json` crece sin límite. No hay forma de saber si una caché
corresponde a la versión actual de su origen.

**D6 · Consultas repetidas a la misma fuente.** *Verificado:* tres scripts
(`meteo_cotas.py`, `meteo_rejilla.py`, `baqueira_prevision.py`) piden a
Open-Meteo por separado, con parámetros distintos y sin compartir caché. Dos de
los tres hacen **cero** uso de caché.

**D7 · Datos sin fecha de actualización.** *Verificado:* `pesos_modelos.json`,
`bosque.json`, `edificios.json`, `dem_meta.json` y `landing_mapa.json` **no
tienen campo `generado_en`**. No se puede saber si están al día.

**D8 · Se publican ficheros que sólo son entrada de build.**
`pesos_modelos.json` (14 KB) y `solar_zonas.json` (6 KB) viven en `web/datos/`
pero **ningún código del navegador los lee**: los consumen `meteo_cotas.py` y
`nieve.py`. Igual con `bosque.json` (117 KB) y `edificios.json`, que sólo usa
`relieve_render.py`. Son ~140 KB publicados sin motivo, y exponen interioridades
del modelo.

### 4.3 Menor

**D9 · Tres generaciones de portada conviviendo.** `v1-tarjetas.html` + `app.js`
+ `style.css`, `v2-relieve.*` y `landing.html` + `mundo/`. Más
`export_landing.py` y `export_mapa.py`, que alimentan versiones ya sustituidas.
Son ~900 KB de código y datos muertos. *No se propone borrarlos* (la regla lo
prohíbe), sino moverlos a `web/_archivo/` en una fase posterior.

**D10 · `package.json` mal clasificado.** `vercel` es herramienta de CLI, no
dependencia de ejecución. `maplibre-gl` se declara pero se sirve vendorizado.

**D11 · Pruebas no conectadas y dos de ellas rotas.** *Verificado ejecutándolas.*
`npm test` falla a propósito. De los cuatro scripts de verificación:

| Script | Código de salida | Resultado |
|---|---|---|
| `ver_mundo.js` | 0 | **Pasa.** 0 fallos, 2 avisos documentados |
| `ver_app.js` | 0 | **Pasa.** «sin errores de JavaScript» |
| `verifica_mapa.js` | 2 | **Falla.** Tiempo agotado esperando el selector `.phone`, que ya no existe |
| `ver_landing.js` | 1 | **Falla.** Apunta a la portada v2, archivada |

Es decir: **la mitad de la suite está rota y nadie se entera**, porque no hay
nada que la ejecute.

**D12 · Sin `requirements.txt`.** El entorno Python no es reproducible.

### 4.4 Coste y escalabilidad

| Riesgo | Magnitud medida | Consecuencia |
|---|---|---|
| Peso por estación | **14 MB** (7 MB teselas + 4,8 MB datos + 2,3 MB láminas) | 10 estaciones ≈ 140 MB de estáticos |
| Coste de generar una estación | DEM + teselas + 31 láminas + geometría | Horas de proceso y descarga por estación nueva |
| Límite de Open-Meteo | Uso gratuito, sin clave, **sin control de cuota** | A escala habrá que pasar a plan comercial o a los organismos de origen |
| Overpass | **Devolvió 504 en los tres espejos** al pedir edificios del bbox completo | Fuente frágil; hay que cachear agresivamente y trocear |
| Sin CDN propio ni versionado de datos | `/datos/` con 900 s de caché | Una regeneración a mitad de camino puede servir un estado incoherente |

---

## 5. Lo que no he podido verificar

En honor a la regla de no asumir:

- Si existe un **despliegue vivo en Vercel** y en qué URL. El vínculo existe;
  el despliegue no lo he comprobado.
- El **rendimiento real** de la portada en hardware con GPU. Lo medido
  (0,5 ms/fotograma de coste de dibujo) es el coste del código, no el ritmo de
  pantalla.
- La **exactitud del parte de Baqueira** frente a la previsión propia: no hay
  ningún contraste automatizado contra su parte publicado.
- Las **condiciones de uso** de las webcams de Baqueira y de su parte oficial.
  Hay que leerlas antes de construir sobre ellas.

---

## 6. Resumen ejecutivo

**Lo bueno, y es mucho:** el núcleo difícil está hecho y hecho bien. Relieve real
del IGN con ocultación de líneas resuelta, una proyección documentada y
verificada, pesos de modelos **medidos contra 15.109 horas de observación real**
en vez de elegidos a ojo, un motor meteorológico con reglas de coherencia
explícitas, y una suite de pruebas que comprueba invariantes de verdad (que la
niebla no tape una cota que el dato da despejada, que de noche no haya sol).
Esa disciplina de medir en vez de suponer es el activo más valioso del
repositorio.

**Lo que falta:** casi todo lo que convierte un prototipo en plataforma.
No hay backend, ni base de datos, ni planificación, ni multi-estación, ni
manejo de errores digno de ese nombre. Seis de las siete pantallas de la app
muestran números inventados, y dos de las tres estaciones del comparador no
existen como datos.

**El riesgo mayor no es técnico:** es que la calidad visual del prototipo haga
creer que la plataforma está más avanzada de lo que está. La portada parece un
producto terminado y bebe de datos reales; las pantallas que hay detrás, no.
