# COTA · Arquitectura propuesta

> **Actualización 2026-10-15.** La app de siete pantallas (`web/index.html`
> antigua, `app.js`, el visor 3D de MapLibre y sus teselas) y la portada
> `v2-relieve` se han retirado. La única página es la portada del mini mundo,
> ahora en `web/index.html`, y toda su meteorología sale del motor COTA
> (`export_prevision.py` → `prevision.json`). `meteo_cotas.py`,
> `meteo_rejilla.py`, `cotas.json` y `meteo_rejilla.json` ya no existen. Lo
> que este documento diga de ellos es historia.


**Fecha:** 14 de octubre de 2026
**Estado:** propuesta. **Nada de este documento está implementado.**
Se separa deliberadamente en tres columnas: *existe hoy*, *se propone*,
*pendiente de decidir*.

**Principio rector:** reutilizar el stack actual. El repositorio ya tiene lo
más caro —el relieve, la proyección, los pesos de modelos medidos, el motor
visual— y ninguna de las carencias detectadas exige tirarlo. Lo que falta es
**estructura alrededor**, no sustitución.

---

## 1. Decisión de fondo: cuántos servicios

El encargo pide cinco componentes **lógicos**. No pide cinco despliegues.

**Propuesta: un solo repositorio, dos procesos.**

| Proceso | Qué es | Por qué |
|---|---|---|
| **Pipeline** (batch) | Los scripts Python que ya existen, orquestados | Todo lo pesado —DEM, láminas, pesos— es offline por naturaleza |
| **Sitio estático** | `web/`, servido por Vercel | Ya funciona, cachea bien y no tiene coste de servidor |

Los cinco componentes lógicos del encargo se mapean así, **sin crear cinco
servicios**:

```
┌─ PIPELINE (Python, batch) ──────────────────────────────────┐
│  COTA Data Ingestion    ← adquisición cruda + caché         │
│  COTA Weather Engine    ← normalización, mezcla, derivadas  │
│  COTA Mountain Intel.   ← relieve, solar, nieve, láminas    │
│  COTA Decision Engine   ← puntuaciones y comparación        │
└──────────────────────┬──────────────────────────────────────┘
                       │ escribe artefactos versionados
                       ▼
┌─ SITIO ESTÁTICO (Vercel) ───────────────────────────────────┐
│  COTA Frontend          ← portada, app, mapa                │
└─────────────────────────────────────────────────────────────┘
```

**Cuándo dejaría de valer:** cuando haga falta consulta arbitraria por usuario
(«dame X estación a la hora Y con mi perfil»). Ahí hará falta una API. **Hoy no
hace falta y añadirla sería coste sin beneficio.**

---

## 2. Los cinco componentes

### 2.1 COTA Data Ingestion

**Responsabilidad:** hablar con el mundo exterior y no dejar que sus fallos
entren en el sistema.

| Aspecto | Hoy | Propuesta |
|---|---|---|
| Clientes | `urlopen` suelto en 9 scripts | Un módulo `cota/ingesta/` con un cliente por origen |
| Reintentos | Sólo `meteo_cotas.py` | Reintento con espera exponencial en **todos** |
| Caché | Carpetas sin caducidad | Caché con TTL por origen y clave de versión |
| Cuota | Sin control | Contador por origen y ventana |
| Procedencia | Dispersa | Cada respuesta se guarda con origen, URL, hora y versión del modelo |
| Fallo | Traza y salida a medias | **Escritura atómica**: a fichero temporal y `rename` al final |

Orígenes, todos ya conectados: Open-Meteo (forecast, histórico, elevación),
IGN WCS, Meteocat XEMA, Overpass, webcams de Baqueira.

**Para datos de origen** (el objetivo declarado de no depender de reempaquetadores):
AEMET OpenData y Météo-France AROME tienen acceso directo. **Requiere verificar
licencia y clave antes de escribir una línea** — ver riesgo R-02.

### 2.2 COTA Weather Engine

**Responsabilidad:** convertir valores crudos en estado meteorológico, con su
incertidumbre declarada.

Existe hoy, repartido entre `meteo_cotas.py` (mezcla de modelos),
`modelos.py` (pesos) y `web/mundo/meteo.js` (derivaciones y coherencia).

| Pieza | Hoy | Propuesta |
|---|---|---|
| Mezcla ponderada | ✅ Pesos medidos contra 15.109 h de XEMA | Recalcular por estación y por temporada |
| Normalización | ✅ En `meteo_cotas.py` | Extraer a módulo reutilizable |
| Derivadas (base de nube, cota de nieve) | ✅ En `meteo.js` | **Duplicada**: la lógica vive sólo en el navegador. Llevarla al pipeline y que el frontend consuma el resultado |
| Reglas de coherencia | ✅ En `meteo.js` | Idem |
| Fiabilidad por modelo | ⚠️ Calculada pero **no expuesta** | Publicar dispersión entre modelos como señal de confianza |
| Zona horaria | ❌ **Dos defectos (D1, D2)** | Todo en UTC internamente; conversión sólo al presentar |

**Contrato de salida propuesto** (evolución del `cotas.json` actual, no ruptura):

```jsonc
{
  "estacion": "baqueira-beret",
  "generado_en": "2026-10-14T08:00:00Z",   // SIEMPRE UTC con sufijo
  "valido_desde": "2026-10-14T08:00:00Z",
  "zona_horaria": "Europe/Madrid",
  "origen": "prevision",                    // observado|prevision|estimado|demo
  "modelos": ["meteofrance_seamless", "..."],
  "sectores": { "...": { "cotas": { "alta": { "series": {}, "fuentes": {}, "confianza": {} } } } }
}
```

### 2.3 COTA Mountain Intelligence

**Responsabilidad:** todo lo que depende del relieve. **Es el activo
diferencial del proyecto y está esencialmente construido.**

| Pieza | Estado |
|---|---|
| Descarga y mosaico del MDT | ✅ `dem_descarga.py` |
| Teselas Terrain-RGB y curvas | ✅ `dem_tiles.py` |
| Proyección panorámica con ocultación | ✅ `panorama.py` |
| Horizonte, sol y sombra | ✅ `solar.py`, calibrado contra irradiancia medida |
| Modelo de nieve | ✅ `nieve.py` (Hock), r = 0,82 |
| Láminas de luz | ✅ `relieve_render.py` |
| **Generalización a otra estación** | ❌ **Todo está cableado a Baqueira** |

**El cambio estructural que necesita:** parametrizar por estación. Hoy las
coordenadas, el bbox, el ángulo de proyección y las anclas de sector son
constantes en el código. La propuesta es un descriptor por estación:

```jsonc
// estaciones/baqueira-beret.json
{
  "id": "baqueira-beret", "nombre": "Baqueira Beret",
  "bbox": [42.62, 0.90, 42.78, 1.06],
  "proyeccion": { "angulo": -80.0, "k_prof": 0.19, "exageracion": 2.05 },
  "sectores": [ { "id": "beret", "anclas": [[0.9479, 42.7117]] } ],
  "dem": { "fuente": "ign-mdt05", "servicio": "wcs-inspire" }
}
```

**Advertencia honesta:** el ángulo de proyección de Baqueira (−80°) se eligió
para que los sectores salieran en el orden del plano oficial. **Cada estación
nueva necesitará ese ajuste, y no sé si puede automatizarse.** Es trabajo
cartográfico, no sólo código.

### 2.4 COTA Decision Engine

**Responsabilidad:** convertir meteorología en decisión.

**Es el componente menos construido.** Hoy sólo existe `ranks()` en
`index.html`, una fórmula ilustrativa sobre datos sintéticos.

| Capacidad | Hoy | Propuesta |
|---|---|---|
| Puntuación por sector | 🟠 Demo | Indicadores explícitos y ponderación justificada |
| Comparación entre estaciones | 🟠 Demo sobre datos falsos | Exige ≥ 2 estaciones con datos reales |
| Ventana horaria | 🟠 Demo | Sobre previsión real, con incertidumbre |
| Explicación del resultado | ✅ La interfaz ya desglosa drivers | Conservar: es un acierto |
| Itinerarios por nivel | ❌ | Fase posterior. Necesita grafo de pistas y remontes |

**Regla de diseño que propongo mantener:** nunca un índice 9/10 sin desglose.
El prototipo ya lo hace y el libro de marca lo exige.

### 2.5 COTA Frontend

**Responsabilidad:** presentar. **No recalcular meteorología.**

| Aspecto | Hoy | Propuesta |
|---|---|---|
| Portada / mini mundo | ✅ Construido | **No tocar.** Es lo que funciona |
| Motor visual por capas | ✅ 4 capas | Conservar |
| Láminas por posición solar | ✅ 31 + fundido | Conservar |
| Derivaciones meteorológicas | ⚠️ En el navegador | Mover al pipeline; el navegador sólo pinta |
| Multi-estación | ❌ | Selector + carga por `id` de estación |
| Framework | Ninguno | **Mantener así.** No hay razón para introducir uno |

---

## 3. Flujo de datos propuesto

```
                    ┌──────────────┐
  Open-Meteo ──────►│              │
  AEMET (pdte.) ───►│   INGESTION  │──► crudo/ con procedencia y TTL
  IGN WCS ─────────►│              │
  XEMA ────────────►│              │
  Overpass ────────►└──────┬───────┘
                           ▼
                    ┌──────────────┐
                    │   WEATHER    │──► estado por sector y cota
                    │    ENGINE    │    + confianza + coherencia
                    └──────┬───────┘
                           ▼
  MDT ──────────────►┌──────────────┐
                     │   MOUNTAIN   │──► panorama, láminas, solar, nieve
                     │ INTELLIGENCE │
                     └──────┬───────┘
                            ▼
                     ┌──────────────┐
                     │   DECISION   │──► puntuaciones y comparación
                     └──────┬───────┘
                            ▼
                    artefactos versionados
                     web/datos/<estacion>/<version>/
                            ▼
                     ┌──────────────┐
                     │   FRONTEND   │
                     └──────────────┘
```

### 3.1 Versionado de artefactos

Problema real detectado (D3, y riesgo de coherencia): hoy se sobrescriben los
ficheros en sitio. Si una regeneración falla a medias, se sirve un estado
incoherente.

**Propuesta:** escribir en `web/datos/<estacion>/<marca-de-tiempo>/` y publicar
un `indice.json` pequeño que apunte a la versión vigente. El frontend lee el
índice primero. Cambiar de versión es entonces atómico, y se puede volver atrás.

---

## 4. Qué NO propongo, y por qué

Decir que no también es arquitectura.

| Descartado | Motivo |
|---|---|
| **Framework de frontend** (React, Vue) | El frontend actual no tiene problema de estado. Introducir build, bundle y dependencias sería coste sin beneficio |
| **Base de datos** ahora | Los datos son series por estación regeneradas en bloque. Un fichero versionado lo resuelve. La BD llega cuando haya histórico consultable o usuarios |
| **Microservicios** | Cinco despliegues para un pipeline batch y un sitio estático |
| **Three.js / WebGL propio** para el panorama | El enfoque de láminas cocidas + capas ya cumple y es más barato en batería |
| **Sustituir MapLibre** | Funciona en la pantalla 04 y está vendorizado |
| **API de SnowSure** | Decisión explícita de producto. **No se ha creado ninguna dependencia** |

---

## 5. Decisiones que requieren validación

Recogidas en el roadmap como D-01…D-06. Las resumo aquí porque condicionan la
arquitectura:

1. **Fuentes de origen.** ¿Se pasa a AEMET/Météo-France directos o se mantiene
   Open-Meteo? Afecta a Ingestion y a los costes.
2. **Dónde corre el pipeline.** GitHub Actions es lo más barato; Vercel Cron no
   sirve para procesos largos; una máquina propia da control pero mantenimiento.
3. **Cuántas estaciones y cuándo.** Determina si hay que parametrizar antes o
   después de afinar una.
4. **El contorno blanco de las pistas.** Conflicto entre el acuerdo citado en el
   encargo y el cap. 6 del libro de marca.
5. **Parte oficial de apertura.** Sin fuente autorizada, la funcionalidad no
   existe. Es decisión de negocio, no técnica.
6. **Zona horaria.** Corregir D1 obliga a recalibrar el modelo de nieve.
