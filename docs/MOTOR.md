# Motor COTA · cómo funciona

El motor meteorológico propio (`cota/`). Toda la meteorología de la web sale
de aquí; no se usa ningún reempaquetador (Open-Meteo sólo queda como contraste
en `medicion/comparativa_pipelines.py`).

## Flujo

```
cota.ingesta           GFS · IFS · ICON-EU  →  datos_cota/cota.sqlite
pipeline.export_prevision   → web/datos/prevision.json   (lo que pinta la web)
pipeline.export_modelos     → web/datos/modelos.json     (sección «Modelos»)
pipeline.nieve --exportar   → web/datos/nieve_zonas.json (estado estimado)
pipeline.comprueba_publicacion   → si algo no cuadra, no se publica
```

Y en el workflow, después (no bloquea la publicación):

```
pipeline.archiva_verificacion     → verificacion/archivo/AAAA/MM/*.json.gz  (rama `verificacion`)
medicion.verificacion_consenso    → verificacion/resultado.json             (rama `verificacion`)
```

Todo lo primero lo hace `./actualiza.sh`, y lo ejecuta solo el workflow
`.github/workflows/prevision.yml` cinco veces al día (05:10, 09:35, 11:40, 17:10 y 23:10 UTC:
una por pasada de los modelos, más la de las 09:35 para tener antes el IFS 00Z, que
sale completo hacia las 07:35 UTC, con el ICON-EU 06Z ya entero, hacia las 09:25),
que además despliega en Vercel. Cada ejecución arranca con la base vacía: sólo
hacen falta las últimas pasadas.

## Modelos y licencias

| Modelo | Organismo | Rejilla | Pasos que se ingieren | Licencia |
|---|---|---|---|---|
| GFS 0,25° | NOAA/NCEP (NOMADS, filtro GRIB) | ~28 km | cada hora 0–78 h; cada 6 h 84–348 h | Dominio público |
| IFS 0,25° | ECMWF Open Data (rangos por `.index`; réplica de Google Cloud primero) | ~28 km | cada 3 h 0–78 h; cada 6 h 84–348 h; sólo pasadas 00/12Z | CC BY 4.0 |
| ICON-EU | DWD (un GRIB2 por campo, malla triangular nativa) | ~6,5 km | cada 3 h 0–78 h; cada 6 h 84–120 h; sólo pasadas 00/06/12/18 | CC BY 4.0 |

### Horizonte: lo que publica cada modelo

Comprobado en los servidores el 2026-10-15 (listados de NOMADS, de
data.ecmwf.int y de opendata.dwd.de) y en la documentación del ECMWF:

| Modelo | Pasadas | Paso publicado | Hasta |
|---|---|---|---|
| GFS | 00/06/12/18Z | 1 h hasta 120 h, 3 h después | 384 h |
| IFS | 00/12Z | 3 h hasta 144 h, 6 h después | 360 h |
| IFS | 06/18Z | 3 h | **144 h** |
| ICON-EU | 00/06/12/18Z | 1 h hasta 78 h, 3 h después | 120 h |

Consecuencias: desde 120 h sólo quedan GFS e IFS. Del IFS sólo se ingieren
las pasadas 00/12Z (decisión de Javier, 2026-10-15): con las de 06/18Z, desde
144 h quedaría sólo el GFS, y con un modelo no se publica. El precio: en las
actualizaciones de 05:10 y 17:10 UTC el IFS tiene hasta 6 h más que los otros
(desde el 2026-11-28, la de las 09:35 UTC trae el IFS 00Z sin esperar a las 11:40). El ICON-EU es horario hasta 78 h y COTA lo baja cada 3 h: posible
mejora aparte.

Una pasada del GFS cuenta como publicada sólo cuando están su paso 0 **y**
su último paso (f384): NOAA sube los pasos en orden durante hora y media, y
con sólo el paso 0 una actualización lanzada a destiempo bajaba la pasada a
medias y la web perdía los días 6–14 (2026-10-27, 22:02 UTC). Si el f384 no
está, se usa la pasada anterior, completa (`noaa_gfs.py → detecta_ejecucion`).
El ICON-EU, desde el 2026-12-08, mira su último paso (120 h). El IFS sigue
mirando sólo el paso 0.

**El ICON-EU cambió de sitio y de malla.** El DWD cerró las rutas antiguas
después del 30 de noviembre de 2026 y COTA publicó con dos modelos, GFS e IFS,
hasta el 8 de diciembre. Ahora se lee de `weather/nwp/v1/m/icon-eu/p`, sin
comprimir y en la malla triangular del modelo (768.608 celdas): de cada punto
se toma la celda más cercana, con las coordenadas (`CLAT`, `CLON`) que publica
el propio DWD. Cada campo lleva el identificador de su malla; si no es el de
las coordenadas, el campo se rechaza. Ya no publica visibilidad.

La celda no es la misma que en la rejilla regular. En los 37 puntos del Pirineo
que están en las dos, la altitud del modelo cambia 60 m de media en valor
absoluto (−9 m con signo) y 240 m como mucho. El descenso parte de la altitud
nueva. Del 8 al 13 de diciembre el ICON-EU salió +0,38 °C de media en los
termómetros de la XEMA, dentro de lo que daba con la rejilla antigua (+0,42 a
+0,63 según la quincena); COTA ya no corrige ese sesgo (v1.2, §5.16).

`cota/registro.py` es la puerta de licencias: la ingesta se niega a usar una
fuente que no esté APROBADA. SnowSure está RECHAZADA (no se usa nunca).
Meteocat (XEMA) está aprobada para validación; AEMET no sirve para esto.
Météo-France (AROME) está pendiente: falta el `client_secret` de OAuth2.

Variables por modelo: temperatura 2 m, punto de rocío, viento, rachas (IFS:
`10fg`), dirección, precipitación (acumulada → intensidad), nubosidad total;
GFS e ICON-EU además nubosidad baja/media/alta e isocero; el GFS, visibilidad; y el
perfil vertical (925/900/850/700 hPa) y la orografía de cada modelo.

## De los modelos a la previsión (`pipeline/export_prevision.py`)

1. **Descenso a la cota real** de cada uno de los 12 puntos (4 sectores × 3
   cotas, estaciones de remonte reales con altitud del MDT05) con el perfil
   vertical del propio modelo (`cota/descenso.py`). Validado contra la XEMA:
   ver `docs/COTA_MOUNTAIN_MODEL.md` §5.1. Desde la v1.3, si el punto
   sobresale más de 200 m del relieve del modelo, se mezcla con la
   temperatura del aire libre a su altura (850–700 hPa), del todo a 500 m:
   el error baja un 34 % en invierno y un 22 % en octubre (§5.9).
2. **Eje horario**: GFS publica cada hora; IFS e ICON-EU cada 3 h y entre medias
   se interpola (lineal; dirección por componentes; visibilidad en escala
   logarítmica). Precipitación y rachas valen para todo su intervalo. Nunca se
   rellena un hueco de más de 3 h.
3. **Consenso COTA** (`cota/consenso.py`, v1.2 desde el 2026-12-13). La
   temperatura es la media de los modelos, o su mediana si discrepan más de
   3,5 °C; el resto, por mediana (COTA_MOUNTAIN_MODEL §5.12 y §5.16). De la
   v1.1 se quitó la corrección de sesgo de cada modelo: fuera de muestra empeoraba. Visibilidad: mediana en
   escala logarítmica (200 m y 20 km dan 2 km, no 10). Fase de la
   precipitación con la temperatura EN LA COTA: lluvia ≥ +1,5 °C (medido),
   nieve ≤ +0,5 °C (convención). Nieve en cm: 10:1.
   **Niebla por cota** (2026-12-27): `humedadCota` es la mediana de la humedad
   de los modelos a la altura de la cota, interpolada entre niveles de presión.
   Desde 89 % la cota está en la nube. Contra la humedad de seis estaciones de
   la XEMA (febrero y marzo de 2026, umbral elegido en diciembre y enero;
   `datos_cota/niebla_cota.json`), los avisos falsos bajan del 84 al 76 %, y en
   Bonaigua del 76 al 55 %; a cambio detecta menos horas (60 % en vez de 83 %).
   Con una estación en la nube y otra no a la misma hora, señala la correcta el
   60 % de las veces (el GFS, 54 %; 50 % es azar). La XEMA no mide visibilidad:
   la humedad saturada es un sustituto. Si el GFS ve niebla y la cota no está
   saturada, la visibilidad sale «sin dato».
4. `prevision.json` lleva `horas` (reloj de Madrid) y `horas_utc`, la pasada
   de cada modelo, `miembros` (cuántos modelos entran a cada hora) y la
   explicación de cada variable. Son los días 1–3, hora a hora: lo que usan
   el panorama, el día en la estación y el plan del día.
5. **Días 4–14** (`largo`): bloques de 6 h que acaban a las 00/06/12/18 UTC,
   donde los tres modelos tienen paso publicado. Sin interpolar: lo
   instantáneo es el paso del modelo; precipitación y nieve, el total del
   bloque; la racha, la máxima. Mismo descenso y mismo consenso. Un bloque con
   menos de 2 modelos no se publica. Cada dato lleva `miembros`, `modelos` y
   el rango entre modelos (`tMinModelos`/`tMaxModelos`): desde 120 h el
   consenso es la media corregida de GFS e IFS, cuyos errores van juntos (§5.5 de
   COTA_MOUNTAIN_MODEL). `largo.dias` resume cada día (máx/mín de cuatro
   valores, totales, viento máximo); desde el día 8 la web lo rotula
   «Tendencia». Sin precisión medida todavía: ver «Verificación».

## Lo observado: los tres días anteriores (`pipeline/observado.py`)

La tabla horaria de la web se puede desplazar hacia atrás y enseña las 72 h
anteriores a «ahora». Ahí no hay previsión: es lo que **midió** la XEMA en
**Bonaigua (Z1, 2.262 m)**, la única estación de la red dentro de Baqueira,
sin bajar de cota ni mezclar con el consenso (`prevision.json → observado`).
Temperatura de la hora en punto; viento y racha llevados a 10 m con el perfil
logarítmico de `medicion/modelos.py`; precipitación, suma de las dos medias
horas que acaban en la hora (sin fase: el pluviómetro no sabe si fue nieve).
Cielo, visibilidad y cota de nieve no se miden: «sin datos». Se exportan 73
horas (las 72 anteriores a la de generación y ésa) para que quien mire en la
misma hora tenga las 72 completas; las horas entre la última lectura y
«ahora» salen «sin datos», no se rellenan con previsión. Si la XEMA falla,
`observado.error` lo dice y la previsión se publica igual.

`nieve_suelo.cambio_48h_cm` es la mediana de 12 h del sensor de nieve menos la
de las 12 h que acababan 48 h antes. No es la nieve caída: la nueva se compacta
y el viento la barre, así que el espesor sube menos (COTA_MOUNTAIN_MODEL). Va a
`null` sin lecturas suficientes o si las dos medianas bajan de 10 cm, que es el
ruido del sensor; entonces la web no dice nada.

## Verificación: el archivo propio

La base se tira al acabar cada ejecución, y el DWD no guarda histórico de
ICON-EU. Para poder medir el consenso hace falta guardar lo previsto, así que:

- La ingesta completa (sin `--estaciones`) incluye los **7 termómetros
  operativos de la XEMA** como puntos (`cota.estaciones.puntos_verificacion`).
  No cuesta descarga: caen dentro del recorte del GFS, y el IFS e ICON-EU
  bajan el campo entero.
- `pipeline.archiva_verificacion` guarda, por actualización, los valores
  **crudos** de cada modelo en esos puntos (temperatura, orografía, perfil,
  viento, precipitación…) y las pasadas usadas. Crudos a propósito: cualquier
  versión futura del descenso se puede volver a medir sobre todo el archivo.
  ~10–20 KB comprimidos por actualización. gzip determinista: repetir no
  genera commit.
- `pipeline.archiva_observado` (desde el 2026-10-16) guarda lo **medido**:
  las lecturas semihorarias crudas de los 7 termómetros operativos, con todas
  sus variables, en `observado/AAAA/MM/AAAA-MM-DD.json.gz` de la misma rama
  (~5 KB por día). Cada actualización vuelve a pedir los últimos 3 días (la
  XEMA publica con retraso y completa huecos) y cualquier día sin fichero
  desde el primero del archivo de previsiones. Lo nuevo corrige lo viejo; lo
  que el portal deja de dar no se borra. Es el histórico propio: no depende
  de que el portal siga sirviendo los datos.
- `medicion.verificacion_consenso` lee la observación de ese archivo y sólo
  pide al portal de la XEMA los días que faltan o están incompletos (si el
  portal falla, sigue con lo archivado), y compara
  cada modelo, el consenso publicado (`cota_publicada`), la mediana de la
  v1.0 (`cota_mediana`) y la media simple en los mismos casos, por
  plazo, por termómetro y por nivel de acuerdo entre modelos. Aparte
  (`largo` en el resultado), GFS, IFS y su mediana por plazo hasta 348 h: es
  lo que dirá cuánto vale la tendencia. Hasta tener 30 días, nada que afirmar.
- **Tasa de acierto** (`medicion/acierto.py`, desde el 2026-10-15): además
  del MAE, de cada cien veces cuántas acierta COTA. Acertar es convención
  propia y se declara: temperatura a ≤ 2 °C (y ≤ 1 °C); viento en la misma
  categoría «en cristiano» que la web (y la misma respuesta a «¿se puede
  esquiar?»); precipitación, «precipita o no» en 3 h con ≥ 0,2 mm. Observado:
  anemómetro llevado a 10 m con el perfil logarítmico de `medicion/modelos.py`
  y suma de las seis medias horas del pluviómetro. La previsión de 3 h sólo
  cuenta si el modelo tiene el paso anterior justo 3 h antes. Se publican
  también las cuentas (detección, falsas alarmas) y el reparto de lo
  observado, porque en días secos o en calma el porcentaje sale alto sin
  decir nada. Serie por día en `acierto.por_dia`.
- La web lo enseña en «Modelos → ¿Acierta?» desde `web/datos/acierto.json`
  (lo escribe `verificacion_consenso --web` en el workflow, antes de
  desplegar). Con menos de 30 días se rotula «señal, no resultado».
- El workflow monta la rama `verificacion` en `verificacion/` con
  `git worktree`, añade el archivo y el resultado, y la sube. Es lo único que
  escribe en el repositorio (`contents: write`), y nunca en `main`.

Consultarlo en local:

```bash
git fetch origin verificacion && git worktree add verificacion origin/verificacion
.venv/bin/python -m medicion.verificacion_consenso            # → datos_cota/verificacion_consenso.json
```

## Meteocat: la predicción oficial al lado de COTA (`pipeline/meteocat.py`)

Desde el 2026-10-21 hay clave de la API de Meteocat (alta personal de Javier,
válida hasta el 31-10-2027; `METEOCAT_API_KEY` en `.env` y en los secretos
del repositorio). Se usa la **predicción municipal horaria de Naut Aran**
(250254): 3 días, hora a hora, en UTC, para un solo punto (42,7067 N
0,9012 E, junto a Salardú, 1.253 m en el MDT05). Es una predicción
elaborada, sin perfil vertical: **no entra en el consenso**, se enseña en
«Modelos» al lado de lo que COTA calcula en ese mismo punto, que se ingiere
como punto de comparación (`cota/estaciones.py → puntos_comparacion`).

- **Todo el año**, mientras valga la clave (`cota/meteocat.py →
  se_consulta`), y se publica también fuera de temporada. Lo pidió Javier el
  2026-10-22: el cupo es mensual y no se acumula, y cada respuesta archivada
  sirve para medir Meteocat y para el modelo. Hasta entonces sólo se
  consultaba en temporada (y en un periodo de pruebas desde el 21-oct).
- **Dos municipios** (`MUNICIPIOS`): Naut Aran, el que se publica, y
  **Vielha e Mijaran, para medir**: su punto está a 0,7 km de la XEMA
  Vielha-Elipòrt (YN, 1.029 m), que ya está en el archivo de verificación.
  El de Naut Aran (Salardú) no tiene estación cerca y no se puede verificar.
- **Cupo**: 100 consultas de predicción al mes, que no se acumulan. Cada
  municipio se consulta si su última respuesta tiene `espera_h` horas o más
  (Naut Aran 10, Vielha 20) y al mes le quedan más de su `reserva` (5 y 15;
  mirar el cupo en `/quotes/v1/consum-actual` no gasta). Con el horario del
  workflow son 2 + 1 al día, 93 en un mes de 31 días (lo comprueba un test).
  Si a ese ritmo fuera a sobrar cupo a fin de mes (un mes empezado a medias,
  consultas fallidas), se consulta en cada actualización hasta que deja de
  sobrar (`pipeline/meteocat.py → sobra_cupo`); la reserva sigue mandando.
- **Archivo**: cada respuesta, tal cual, en
  `verificacion/meteocat/<municipio>/AAAA/MM/` (rama privada). Permite medir
  si Meteocat acierta y no repetir consultas entre actualizaciones.
- **Condiciones**: no se alteran los valores, se cita el producto y la
  procedencia, y no se dan a terceros. Hay que **informar al SMC** de la
  publicación: Javier lo hizo por correo el 2026-10-21
  (`COMUNICADO_AL_SMC`). Si se borra esa fecha, la web deja de enseñar los
  valores.
- **Medición** (`medicion/verificacion_meteocat.py`, en cada actualización →
  `verificacion/resultado_meteocat.json` en la rama `verificacion`): en los
  mismos casos, error de Meteocat (Vielha), de COTA (mediana bajada a YN) y
  de la media de los dos, separado en noche y día y por plazo. Decide si
  Meteocat entra en el modelo COTA y cómo; con 30 días, no antes.
- Sin usar todavía: XEMA por la API (750/mes; la observación sigue llegando
  sin clave por el portal abierto) y rayos de la XDDE (250/mes).

## MeteoAran: la previsión local al lado de COTA (`pipeline/meteoaran.py`)

Previsión escrita desde Vielha (D-24, `docs/METEOARAN.md`), autorizada el
2026-11-14. Se lee su página una vez por actualización (`cota/meteoaran.py`
la convierte en datos), se publica en `web/datos/meteoaran.json` con la cota
de nieve de COTA al lado y se archiva en `verificacion/meteoaran/`. No entra
en el consenso. `medicion/verificacion_meteoaran.py` compara las dos cotas de
nieve (COTA_MOUNTAIN_MODEL §5.13). Si su web falla, la previsión de COTA sale
igual.

## Costes de una actualización

Medido en GitHub Actions el 2026-10-15 con el horizonte de 14 días (los tres
modelos a la vez):

| Modelo | Pasos | Descarga | Tiempo |
|---|---|---|---|
| GFS | 79 + 45 | 1,1 MB | ~2,8 min |
| IFS 00/12Z | 27 + 45 | 619 MB | ~1 min |
| ICON-EU | 27 + 7 | 573 MB | ~2,7–4 min |

La actualización completa (`actualiza.sh`) tarda ~3 min: antes eran ~8, con
el IFS bajando en serie del portal (235 MB en 463 s). El IFS sale ahora de la
réplica de Google Cloud con los 13 campos de cada paso a la vez; AWS daba 503
«Slow Down» y el portal, 429 en la hora punta. La caché HTTP
(`datos_cota/cache_http/`) guarda cada descarga; `actualiza.sh` borra lo de
más de dos días.

## Robustez

- Si la última pasada de un modelo falla, la ingesta prueba con la anterior.
- Un 429 espera `Retry-After` o 10–40 s antes de reintentar.
- Un modelo caído no tumba la actualización: el consenso sale con los demás.
- `comprueba_publicacion` exige: previsión que empieza hoy, ≥ 36 h, 4
  sectores (5 en Formigal-Panticosa, con `--estacion`), temperaturas plausibles, mediana de ≥ 2 modelos y pasadas de
  menos de 36 h. Si no, no se publica y la web conserva la última buena.

## Trampas conocidas

- eccodes necesita un fichero real en disco, no `BytesIO`.
- Longitudes: módulo 360 en GFS/IFS; el sentido de barrido en latitud se LEE del GRIB.
- NOMADS manda dos mensajes de precipitación por paso: se usa el total desde
  la pasada (`startStep == 0`). TCDC llega instantánea y promediada: manda la instantánea.
- GFS e ICON-EU publican la nubosidad en %; el IFS en fracción.
- ICON-EU: `HZEROCL` ≤ 0 significa «no definido» (−999 desde diciembre de 2026;
  antes, 0). Las pasadas 03/09/15/21Z no llegan a 72 h. El servidor guarda
  alrededor de un día de pasadas.
- IFS: `z` es geopotencial (÷ g); no hay 900 hPa (se usa 925); la orografía sólo
  está en el paso 0.
- A 0,25° toda Baqueira cae en una o dos celdas: los 12 puntos de GFS/IFS se
  diferencian por el descenso, no por la celda.

## Puntuación de esquí y ranking (v1, 2026-11-15)

Dónde y cuándo se esquía mejor. Se calcula en el navegador, sobre la misma
`prevision.json` y las mismas pistas (`pistas_sol.json`) que usa el plan del
día: no hay otro pipeline ni otro fichero. **Versión inicial, sin calibrar**:
pesos y umbrales son convención de COTA y no se ha contrastado con nada (la
XEMA mide el tiempo, no cómo se esquía). No es una probabilidad ni una
precisión.

| Qué | Dónde | Fuente única |
|---|---|---|
| Nota del tiempo de una cota, 0–100 | `web/mundo/prevision.js → puntuaTiempo`, dentro de `valoraCota` | pesos y tablas en `PUNTUACION` |
| Nieve y tiempo de cada pista a cada hora | `web/mundo/ruta.js → condicionesPistas` | el balance de energía y `ESTADOS` de siempre |
| Puntuación de esquí | `prevision.js → puntosEsqui(tiempo, nieve)` | la usan el ranking y la nota media del plan |
| Celdas sector × cota × hora, fiabilidad, ranking y ventanas | `web/mundo/condiciones.js` | umbrales en `CONDICIONES` |

**Nota del tiempo.** Cuatro dimensiones, cada una de 0 a 100 por tramos
rectos entre los puntos de su tabla: viento (el mayor entre el medio y el
72 % de la racha; 40 km/h → 62, 60 → 12), visibilidad (200 m → 10, 1.200 →
42, 15 km → 100; dentro de la nube nunca más de 45; cubierto sin niebla, −8
por luz plana), precipitación (según caiga nieve, aguanieve o lluvia: 1 mm/h
de nieve ≈ 58, de lluvia ≈ 7) y temperatura del aire (−8 °C → 100, −22 →
25). Se juntan así:

    tiempo = 0,75 · la peor + 0,25 · media ponderada (viento 0,35, visibilidad 0,30, precipitación 0,25, temperatura 0,10)

Manda la peor porque un solo factor malo estropea la bajada. Nada se cuenta
dos veces: el frío es la temperatura y no la sensación (que lleva el viento);
la niebla va en visibilidad y no en nubosidad; el sol entra por la nieve.

**Nieve.** Las pistas del sector se reparten por la cota de previsión más
cercana a su altitud media y su estado a esa hora (polvo 100, fría 83, en su
punto 73, blanda 53, dura 30, pesada 27: las notas de `ruta.js → ESTADOS`
sobre 3) se promedia por longitud. Los itinerarios no cuentan.

    puntos = tiempo · (0,3 + 0,7 · nieve / 100)

**Datos ausentes.** Una dimensión sin dato vale 50 y la nota no pasa de 60;
la celda se marca `parciales` y baja su fiabilidad. Sin nieve acumulada en el
sensor de Bonaigua el día entero va rotulado «Simulado», como el plan.

**Fiabilidad** (0–100; alta ≥ 75, media ≥ 50). Es un **índice de datos y
consenso, no una probabilidad de acierto**. Producto de: modelos en el
consenso (3 → 1; 2 → 0,8; 1 → 0,55), acuerdo entre ellos (`acuerdo` de la
previsión: coinciden 1, algo 0,8, discrepan 0,5), antigüedad de la previsión
(hasta 8 h → 1; 24 h → 0,65; 48 h → 0,4), horizonte (24 h → 1; 72 h → 0,8) y
0,85 por cada dato que falte. No mira si las condiciones son buenas. El
error medido por variable y horizonte (`acierto.json`) aún no entra: el
horizonte es convención.

**Ranking.** Por hora, las 12 celdas ordenadas. La mejor **ventana** de cada
zona es el tramo de horas seguidas con mejor media, que pierde 4 puntos por
cada hora que le falte para tres y se parte si una hora cae 12 puntos bajo la
media; entre ventanas a menos de 5 puntos gana la más larga, y a menos de 5
de la mejor se dan como «parecidas». Mejor **sector** para varias horas:
media de sus cotas alta y media hasta el cierre. **Evitar**: dos horas
seguidas por debajo de 40. **Cambios**: saltos de 15 puntos que se mantienen
la hora siguiente, con el componente que más los explica.

**En el plan del día.** La nota de cada pista ya se evaluaba a la hora de
paso; ahora el tiempo entra como fracción continua (`porTiempo`, la nota del
tiempo entre 100, con suelo 0,1) en vez de los tres escalones 1 / 0,55 /
0,15. Cada plan lleva su nota media (por minutos en pista), lo más flojo del
recorrido, las horas en que los modelos discrepan y la comparación con las
otras alternativas.

**Pruebas:** `node --test tests/condiciones.test.mjs` (11) y un apartado en
`ver_mundo.js`.

**Pendiente:** calibrar pesos y umbrales (hace falta el parte o lo que digan
esquiadores); meter el error medido por horizonte en la fiabilidad; colas y
aperturas reales (D-05); avisar del cambio de plan sólo si la mejora pasa de
un umbral cuando llega una previsión nueva (hoy se recalcula sin más).

