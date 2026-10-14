# COTA Weather Engine · instalación, ejecución y costes

**Fase 2 del plan.** Primera versión operativa: descarga, transforma, almacena
y sirve previsiones de **organismos oficiales**, sin pasar por reempaquetadores.

Estado a 14 de octubre de 2026: **funcionando con datos reales** para las tres
estaciones piloto, con dos modelos conectados.

---

## 1. Qué hay conectado, y con qué licencia

El paso previo que faltaba —validar licencias antes de conectar nada— está
hecho y vive en código, no sólo en un documento: `cota/registro.py`. El
orquestador **se niega a ingerir** de una fuente no aprobada.

| Fuente | Estado | Licencia | Verificado |
|---|---|---|---|
| **ECMWF Open Data (IFS 0,25°)** | ✅ Aprobada | CC-BY-4.0 + ECMWF Terms of Use | 2026-10-14 |
| **NOAA NCEP GFS 0,25° (NOMADS)** | ✅ Aprobada | Dominio público (Gobierno EE. UU.) | 2026-10-14 |
| DWD ICON-EU | ⏳ Pendiente | Sin leer | — |
| Météo-France AROME/ARPEGE | ⏳ Pendiente | Requiere alta; endpoint probado dio 404 | — |
| AEMET OpenData | ⏳ Pendiente | Sin leer | — |
| Open-Meteo | ⚠️ Sólo desarrollo | No es dependencia de producción | 2026-10-14 |
| SnowSure | ❌ Rechazada | Decisión de producto | 2026-10-14 |

Cada fuente aprobada guarda la **cita literal** del texto de licencia que se
comprobó. Ver `/fuentes` en la API o `registro.py`.

### Atribución obligatoria

- **ECMWF:** «Generated using Copernicus/ECMWF data», citando ECMWF y
  enlazando a CC-BY-4.0.
- **NOAA:** no obligatoria por licencia, pero se cita NOAA/NCEP. Prohibido
  presentarlo como obra propia o sugerir respaldo oficial.

---

## 2. Instalación

Requiere Python 3.11+ y una conexión a internet sin proxy que rompa los
rangos HTTP.

```bash
cd ~/Downloads/meteo-esqui
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

**Dependencia nueva y por qué:** `eccodes` (2.48.0), la biblioteca oficial del
ECMWF para GRIB2. Está justificada por el propio encargo («utiliza bibliotecas
mantenidas... evita escribir desde cero un parser GRIB») y por una restricción
del proveedor: **NOAA retiró OPeNDAP de NOMADS** (Service Change Notice 25-81,
comprobado el 2026-10-14), así que ya no existe una vía sin GRIB. Se instala
como wheel binario; no hace falta compilar nada.

## 3. Ejecución

```bash
# Ingesta de la última pasada disponible
.venv/bin/python -m cota.ingesta --modelos gfs_0p25,ifs_oper_0p25 --pasos 0,3,6,9,12

# Sólo una estación
.venv/bin/python -m cota.ingesta --modelos gfs_0p25 --estaciones baqueira-beret

# Reprocesar una pasada (tras corregir código)
.venv/bin/python -m cota.ingesta --modelos gfs_0p25 --pasos 0,3 --rehacer

# Aplicar retención
.venv/bin/python -m cota.ingesta --retencion

# API
.venv/bin/python -m cota.api --puerto 8130

# Pruebas
.venv/bin/python -m unittest discover -s tests -v
```

## 4. API

| Ruta | Devuelve |
|---|---|
| `GET /salud` | Vivo y hora UTC |
| `GET /fuentes` | Proveedores, licencias, estado y atribución |
| `GET /estaciones` | Catálogo |
| `GET /estaciones/<id>` | Puntos con coordenadas, altitud y **fuente de cada dato** |
| `GET /previsiones` | Previsiones con metadatos de procedencia |
| `GET /ejecuciones` | Pasadas registradas y su antigüedad |
| `GET /estado` | Panel: almacén, modelos, trabajos recientes |

Parámetros de `/previsiones`: `estacion`, `modelo`, `variable`, `lat`, `lon`,
`desde`, `hasta`, `limite`.

Toda respuesta incluye `ultima_ingesta_utc`, `antiguedad_horas` y `caducado`.
**El frontend nunca ve un GRIB.**

```bash
curl "http://127.0.0.1:8130/previsiones?estacion=baqueira-beret&variable=temperatura_2m&limite=5"
```

## 5. Modelo de datos

Cada previsión lleva los campos exigidos: `provider_id`, `model_id`, `run_id`,
`run_time_utc`, `valid_time_utc`, `ingested_at_utc`, `latitude`, `longitude`,
`elevation_m`, `variable`, `value`, `unit`, `quality_status`,
`source_reference`.

Las **derivadas por COTA** se distinguen con `derivation_method`,
`derivation_version` e `input_references`. Hoy sólo hay una:
`precipitacion_intensidad`, obtenida al desacumular la precipitación del IFS.

`source_reference` guarda la URL exacta **y la celda de rejilla usada**, porque
el valor no está en el punto pedido sino en la celda que lo contiene.

### Unidades canónicas

°C, m s⁻¹, grados verdaderos, mm, mm h⁻¹, %, Pa. La conversión ocurre una sola
vez, en el conector.

### Tiempo

**Todo UTC con sufijo `Z`.** `a_iso()` lanza una excepción si recibe una fecha
sin zona horaria. Es deliberado: el proyecto ya tuvo un fallo por guardar horas
locales sin marcar (ver D1 en `COTA_AUDIT.md`).

---

## 6. Robustez · qué pasa cuando algo falla

| Fallo | Comportamiento | Verificado |
|---|---|---|
| Proveedor no disponible | 4 intentos con espera exponencial; se marca el trabajo fallido y se conserva la última previsión válida | ✅ prueba |
| 404 (producto inexistente) | No se reintenta | ✅ prueba |
| Fichero incompleto | Se compara con `Content-Length` y se rechaza | ✅ prueba |
| Variable ausente | Se omite esa variable; las demás se guardan | ✅ por diseño |
| Pasada con retraso | No es error: se registra y se espera a la siguiente comprobación | ✅ prueba |
| Dos pasadas distintas | Conviven; nunca se sobrescriben | ✅ prueba |
| Valor fuera de rango físico | Se guarda **marcado** y se excluye de consultas | ✅ prueba |
| Proceso reiniciado | La clave determinista evita duplicados al reintentar | ✅ prueba |
| Acumulado decreciente | Se marca no calculable, **no se resta** | ✅ prueba |

**Nunca se presenta un valor ficticio como predicción real.** No hay ninguna
ruta de código que rellene un hueco con una estimación.

---

## 7. Costes y volúmenes OBSERVADOS

Medidos en la ejecución del 2026-10-14, 3 estaciones (16 puntos), 5 pasos
(0, 3, 6, 9, 12 h), 2 modelos, caché vacía:

| Modelo | Descarga | Tiempo | Filas | Por paso |
|---|---|---|---|---|
| **NOAA GFS** | **0,01 MB** | 3,9 s | 560 | ~2 KB |
| **ECMWF IFS** | **20,18 MB** | 19,4 s | 560 | ~4 MB |

La diferencia es de tres órdenes de magnitud y tiene una causa concreta:

- **GFS** se pide por el filtro de NOMADS, que **recorta por área antes de
  servir**. El recorte del Pirineo son ~255 bytes por variable y paso.
- **IFS** se pide por rangos de byte usando el `.index`, lo que evita bajar el
  fichero entero, pero **cada campo sigue siendo global**: ~650 KB por variable
  y paso, se use una estación o cien.

### Proyección

| Escenario | GFS/día | IFS/día | Total/día | Total/mes |
|---|---|---|---|---|
| 3 estaciones, 4 pasadas, 40 pasos | ~0,3 MB | ~1,6 GB | ~1,6 GB | ~48 GB |
| 20 estaciones | ~2 MB | ~1,6 GB | ~1,6 GB | ~48 GB |
| 100 estaciones | ~10 MB | ~1,6 GB | ~1,6 GB | ~48 GB |

**Hallazgo importante para la arquitectura:** el coste del IFS **no depende del
número de estaciones**, porque los campos son globales. Añadir estaciones es
casi gratis en IFS y lineal pero minúsculo en GFS. El coste real lo fija
**cuántos pasos y variables** se pidan, no cuántas estaciones.

Consecuencia: conviene **una sola descarga por pasada que sirva a todas las
estaciones**, que es lo que hace el orquestador actual.

Almacenamiento: 1.120 filas = **0,86 MB** de SQLite. Retención documentada:
30 días de previsiones, 90 de ejecuciones, protegiendo siempre la última
pasada completa de cada modelo.

---

## 8. Demostración con datos reales

Pasada **2026-10-14 00Z** de ambos modelos, temperatura a las 12:00 UTC,
consultada por la API:

| Estación | Punto | GFS | IFS | Celda usada |
|---|---|---|---|---|
| Baqueira Beret | TSD Dossau · llegada (2.506 m) | 16,85 °C | 16,41 °C | 42,75 / 1,00 |
| Formigal-Panticosa | Formigal (núcleo) | 15,75 °C | 16,22 °C | 42,75 / 359,75 |
| Grandvalira | Pas de la Casa | 16,25 °C | 15,60 °C | 42,50 / 1,75 |

`run_id` de origen: `noaa:gfs_0p25:2026-10-14T00:00:00Z` y
`ecmwf:ifs_oper_0p25:2026-10-14T00:00:00Z`.

### Limitación que hay que decir en voz alta

**Los 12 puntos de Baqueira devuelven el mismo valor.** No es un fallo: a 0,25°
una celda mide unos 28 × 20 km y **todo el dominio esquiable cabe en una sola
celda**. El modelo no distingue Beret de Bonaigua, ni la base de la cima.

Por eso el sistema guarda la celda realmente usada en `source_reference`: para
que nadie confunda la precisión de la coordenada con la del dato. Resolver esto
—descenso por altitud y perfiles verticales— es el objeto de la fase 3, no de
ésta.

---

## 9. Dos fallos encontrados por la propia demostración

Se registran porque ilustran por qué no basta con que el código ejecute.

**1 · Cruce del meridiano cero.** El recorte de GFS para incluir Formigal
(lon −0,36) empieza en 359,14 E. Sin módulo 360, el índice de columna salía
negativo, se recortaba a 0 y **todos los puntos caían en la primera columna**:
Baqueira y Grandvalira daban exactamente la misma temperatura. Corregido en
`celda_mas_cercana` y con prueba de regresión.

**2 · Sentido de barrido supuesto.** El código daba por hecho que la rejilla
empieza por el norte. El recorte de NOMADS venía al revés, y los puntos se
asignaban **dos celdas al sur** (42,25 en vez de 42,75). Ahora el sentido se
**lee del mensaje GRIB**, no se supone.

Ambos los destapó la demostración de las tres estaciones, no las pruebas
unitarias. Las pruebas vinieron después.

---

## 10. Lo que NO hace esta fase

- No descende por altitud: la fase 3.
- No calcula consenso entre modelos ni mide fiabilidad: la fase 4.
- No toca el frontend. La portada sigue leyendo sus ficheros estáticos.
- No sustituye el pipeline anterior (`meteo_cotas.py`, `meteo_rejilla.py`),
  que sigue usando Open-Meteo. Conviven; migrarlo es trabajo de la fase 5.
- No hay planificación automática: la ingesta se lanza a mano. Montar el cron
  es la tarea 2.2 del roadmap.
