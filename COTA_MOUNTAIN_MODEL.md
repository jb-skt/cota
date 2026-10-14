# COTA Mountain Model · previsión por cota

**Fecha:** 14 de octubre de 2026
**Estado:** primera versión del descenso por altitud. Funciona con datos
reales para Baqueira Beret. **Parcial**: ver «lo que falta» al final.

---

## 1. El problema

A 0,25° una celda de modelo mide unos **28 × 20 km**. Todo el dominio
esquiable de Baqueira cabe dentro de una sola celda. Y el modelo, además,
cree que el terreno de esa celda está a **1.865 m**, cuando la base real está
a 1.474 m y las cimas a 2.600 m.

Resultado sin corregir: los doce puntos de la estación devuelven **el mismo
número**. Medido el 2026-10-14, pasada 00Z de GFS, +12 h: 16,85 °C en los doce.

## 2. La solución, y por qué es ésta

No se supone un gradiente térmico: **se mide del propio modelo**.

GFS publica, por 1,5 KB adicionales en el recorte del Pirineo:

- `orog` en superficie → la **orografía del modelo**, es decir desde qué
  altura hay que descender.
- Temperatura y altura geopotencial en **900, 850 y 700 hPa** → el perfil
  vertical real de esa pasada en ese sitio.

Con tres niveles se ajusta una recta por mínimos cuadrados. La pendiente es el
gradiente térmico. La dispersión de los residuos acota el ruido del ajuste,
pero **no** es la incertidumbre del gradiente: el perfil mide el aire libre y
lo que se quiere es el gradiente del suelo. La diferencia entre los dos está
medida contra observación, y es lo que fija el suelo de ±1,6 °C/km (§5).

```
gradiente REAL (2026-10-14 00Z +12h, Pirineo): −6,69 °C/km  ±1,6
método: perfil_vertical_del_modelo · niveles 900, 850 y 700 hPa
```

El estándar de atmósfera tipo son −6,5 °C/km. El medido ese día era −6,69.
Parecido, sí, pero **el día que haya inversión térmica el estándar se
equivocará de signo** y el perfil no.

## 3. Resultado

Las doce cotas de Baqueira, misma pasada y misma hora de validez:

| Punto | Altitud | Modelo | COTA |
|---|---|---|---|
| Baciver · TQ Baciver · llegada | 2.599 m | 16,85 °C | **11,22 °C** |
| Bonaigua · Tuc de la Llança | 2.510 m | 16,85 °C | **11,90 °C** |
| Beret · TSD Dossau · llegada | 2.506 m | 16,85 °C | **11,93 °C** |
| Baqueira · Jorge Jordana · llegada | 2.468 m | 16,85 °C | **12,23 °C** |
| Baciver · TQ Baciver · base | 2.205 m | 16,85 °C | **14,24 °C** |
| Beret · Clot de Os · llegada | 2.199 m | 16,85 °C | **14,29 °C** |
| Baqueira · Era Cabana · llegada | 2.037 m | 16,85 °C | **15,53 °C** |
| Bonaigua · La Peülla · base | 1.908 m | 16,85 °C | **16,52 °C** |
| Beret · Telesquí Beret · base | 1.838 m | 16,85 °C | **17,06 °C** |
| Baqueira · TC Baqueira I · base | 1.474 m | 16,85 °C | **19,85 °C** |

**8,6 °C de recorrido** donde antes había un solo valor.

## 4. Qué diferencia procede del modelo y qué la calcula COTA

Esto es lo que pedía el criterio de finalización, y está resuelto por diseño:
en la base de datos y en la API, cada fila declara su origen.

| | Variable | `derivation_method` | Origen |
|---|---|---|---|
| Modelo | `temperatura_2m` | `null` | lo publica GFS/IFS |
| Modelo | `altitud_modelo_m` | `null` | orografía de GFS |
| Modelo | `temperatura_850hPa` | `null` | perfil de GFS |
| **COTA** | `gradiente_termico` | `descenso_altitud_perfil_vertical` | calculado |
| **COTA** | `temperatura_cota` | `descenso_altitud_perfil_vertical` | calculado |

Las derivadas guardan además `derivation_version` e `input_references` con las
URL exactas de los productos que las alimentaron, y `source_reference` lleva la
explicación en una frase:

> «de 16.85 °C en la orografía del modelo (1865 m) a 2468 m con −6.69 °C/km;
> incertidumbre ±2.04 °C (±1.8 propia del modelo a 2 m, ±0.96 del traslado de
> altitud)»

## 5. Incertidumbre

**Está medida, no estimada.** La primera versión declaraba ±0,04 °C para 50 m
de desnivel y ±1,0 °C para 1.200 m. Al comparar contra observación real, esa
barra sólo contenía el valor medido en el **21 %** de los casos: era una
afirmación falsa. Ahora tiene dos términos, los dos medidos (§5.1):

| | | |
|---|---|---|
| **propia del modelo** | ±1,8 °C | el error del GFS en su celda. Existe con desnivel cero y el descenso no lo puede arreglar. |
| **del traslado** | ±1,6 °C/km de desnivel | el gradiente del perfil no es el del suelo. |

Se suman en cuadratura, porque son independientes:

| Desnivel corregido | Del traslado | Total declarado |
|---|---|---|
| 0 m | ±0,00 °C | ±1,80 °C |
| 400 m | ±0,64 °C | ±1,91 °C |
| 800 m | ±1,28 °C | ±2,21 °C |
| 1.200 m | ±1,92 °C | ±2,63 °C |

Con estos números la observación cae dentro de la barra en el **67,5 %** de
los 637 casos medidos, que es lo que corresponde a una desviación típica.

La API declara los dos términos por separado, no sólo el total, para que se
pueda distinguir el error que trae el modelo del que añade COTA.

## 5.1 Validación contra observación real

Esto es lo que convierte el descenso de «razonable» en «verificado».

**Montaje.** Siete estaciones de la red XEMA del Servei Meteorològic de
Catalunya alrededor de Baqueira, de Vielha-Elipòrt (1.029 m) a Espot
(2.519 m): 1.490 m de desnivel, que es el rango exacto que el descenso tiene
que resolver. Contra ellas, 637 previsiones del GFS de las pasadas del 5 al 14
de octubre de 2026, a +0 h, +3 h y +24 h. Se compara la temperatura **cruda**
del modelo y la **descendida** contra el mismo termómetro.

Las marcas temporales de la XEMA son UTC. No se supuso: se midió. El máximo de
irradiancia cae a las 11:30–12:00 de la marca, y el mediodía solar en Bonaigua
es a las 11:56 UTC; en hora local caería a las 12:30–13:00. El proyecto ya tuvo
un fallo por dar una zona horaria por supuesta y no se repite.

**Resultado.**

| | sesgo | MAE | RMSE |
|---|---|---|---|
| cruda | +0,71 °C | 2,83 °C | 3,46 °C |
| descendida | −0,89 °C | **1,66 °C** | **2,09 °C** |

El error absoluto medio baja un **41 %**. Y no es un promedio que esconda
reparto: mejora en **las siete estaciones** y en **los tres horizontes**.

| est | nombre | real | modelo | Δz | MAE cruda | MAE descendida |
|---|---|---|---|---|---|---|
| Z7 | Espot | 2.519 m | 1.842 m | +676 m | 3,12 | **1,88** |
| Z5 | Certascan | 2.398 m | 1.637 m | +761 m | 3,02 | **1,87** |
| Z1 | Bonaigua | 2.262 m | 1.865 m | +397 m | 1,82 | **1,30** |
| VS | Lac Redon | 2.245 m | 1.744 m | +501 m | 2,57 | **1,76** |
| Z6 | Sasseuva | 2.226 m | 1.744 m | +482 m | 2,42 | **1,60** |
| YT | Bonabé | 1.691 m | 1.865 m | −174 m | 1,83 | **1,30** |
| YN | Vielha-Elipòrt | 1.029 m | 1.744 m | −715 m | 4,42 | **1,65** |

La fila de Vielha es la que mejor explica para qué sirve esto: el modelo cree
que ese punto está 715 m más alto de lo que está, y se equivoca 4,4 °C. Tras
descender, 1,65 °C.

**La prueba más fuerte no está en el MAE.** Si se ajusta el error contra el
desnivel corregido:

```
error crudo       = +4,85 · Δz[km] − 0,84      (el error ES la altitud)
error descendido  = −0,08 · Δz[km] − 0,87      (el error ya no depende de ella)
```

La dependencia del error con la altitud desaparece: pasa de 4,85 °C/km a
0,08 °C/km, y la correlación entre error y desnivel cae a −0,02. El descenso
no reparte el error de otra manera: **lo elimina como función de la cota**.

**El sesgo frío residual no es del descenso.** Los −0,89 °C sobran en los dos
casos: el corte de las dos rectas de arriba es −0,84 y −0,87, prácticamente el
mismo. Es el error propio del GFS a 2 m en este terreno en estas fechas, y el
descenso se limita a conservarlo. Corregirlo sería una calibración, no un
descenso, y con nueve días de octubre no hay base para fijar una constante:
haría falta una temporada, mes a mes, y verificarla fuera de la muestra con la
que se ajustó. Queda anotado, no aplicado.

**El gradiente del modelo, por separado.** Las siete estaciones permiten
ajustar el gradiente térmico **observado** en cada instante y compararlo con
el que el modelo deduce de sus niveles de presión, sin pasar por el traslado:

| | |
|---|---|
| observado entre estaciones | −4,61 °C/km |
| del perfil del modelo | −5,51 °C/km |
| sesgo / MAE / correlación | −0,89 / 1,47 °C/km / **0,693** |

El modelo exagera la inclinación en ~0,9 °C/km —es gradiente de aire libre, no
del suelo— pero **sigue el ritmo real**, incluido el ciclo diurno: de día el
gradiente observado es −6,52 °C/km y el del modelo −7,08; de noche, −3,25
frente a −4,30. Es la hipótesis central del método, y se sostiene.

**Lo que esta validación NO demuestra.**

- Las estaciones están *alrededor* de Baqueira, no dentro del dominio
  esquiable. Son el mejor termómetro disponible a estas cotas, no el mismo
  terreno.
- Nueve días de octubre. No cubre inversión térmica persistente de invierno,
  que es justo el régimen donde más importa: sólo 3 de 70 instantes
  presentaron inversión, y el modelo no vio ninguna.
- Sólo GFS. El IFS todavía no trae orografía ni perfil (§8).

## 6. Lo que NO hace, deliberadamente

- **No descende precipitación ni nubosidad.** Un gradiente térmico está
  respaldado por física sencilla y verificable. Repartir precipitación por
  ladera a partir de una celda de 28 km sería fabricar precisión.
- **No inventa diferencias por orientación ni exposición al viento.** El
  modelo no tiene resolución para justificarlas.
- **No desciende donde no hay altitud verificada.** Formigal y Grandvalira
  tienen coordenadas de OSM pero no altitud comprobada: el módulo se salta
  esos puntos y lo dice, en vez de usar una cota inventada.

## 7. Ejecución

```bash
# ingesta con orografía y perfil vertical
.venv/bin/python -m cota.ingesta --modelos gfs_0p25 --pasos 0,6,12 --estaciones baqueira-beret

# descenso por altitud
.venv/bin/python -m cota.aplica_descenso --estacion baqueira-beret

# recalcular tras cambiar la versión del método: la clave de identidad no
# distingue versiones, así que sin --rehacer la corrección se descarta en
# silencio. Borra SÓLO lo derivado; la descarga del modelo queda intacta.
.venv/bin/python -m cota.aplica_descenso --estacion baqueira-beret --rehacer

# validación contra observación real de la XEMA (§5.1)
.venv/bin/python validacion_descenso.py --dias 9 --pasos 0,3,24

# pruebas
.venv/bin/python -m unittest discover -s tests
```

## 8. Lo que falta de esta fase

- **Altitudes de Formigal y Grandvalira.** Hacen falta MDT para el Pirineo
  aragonés y para Andorra. El español lo cubre el IGN; Andorra no.
- **El perfil del IFS está implementado pero NO verificado con una descarga
  real.** El conector ya pide orografía (`z` del paso 0h, convertida de
  geopotencial a metros leyendo las unidades del GRIB) y perfil en 925/850/700
  hPa, y eso está probado contra el `.index` auténtico de la pasada
  2026-10-14 00Z (`tests/test_perfil_vertical.py`, fixtures versionados).
  **Lo que falta es bajar los bytes**: `data.ecmwf.int` devuelve HTTP 429 sin
  `Retry-After` desde que se consumió su cuota el 2026-10-14, y no cedió en 20
  minutos. Hasta que se pueda descargar, no se puede afirmar que el descenso
  funcione con IFS, sólo que el conector pide los campos correctos. Para
  comprobarlo, en cuanto el 429 ceda:

  ```bash
  .venv/bin/python -m cota.ingesta --modelos ifs_oper_0p25 --pasos 0,6 --estaciones baqueira-beret
  .venv/bin/python -m cota.aplica_descenso --estacion baqueira-beret
  ```

  Qué mirar: que `altitud_modelo_m` del IFS dé del orden de 1.300–1.900 m y no
  18.000 (sería geopotencial sin convertir), que las tres temperaturas del
  perfil sean DISTINTAS entre sí, y que el gradiente resultante caiga en el
  rango físico. Coste medido de antemano: ~3,2 MB por paso para el perfil más
  0,9 MB una vez para la orografía, además de los ~20 MB que ya costaba.

- **El coste del IFS no baja.** Sus campos son globales y no hay recorte por
  área, al revés que el filtro de NOMADS, donde el recorte del Pirineo con
  todo el perfil cabe en 0,02 MB por pasada. Si el presupuesto de red
  importa, el GFS sale 1.000 veces más barato para lo mismo.
- **Viento, nubosidad y precipitación por cota.** Sin metodología respaldada,
  no se tocan.
- **Inversión térmica de invierno.** La validación (§5.1) cubre nueve días de
  octubre y sólo encontró 3 instantes de inversión, ninguno de ellos visto por
  el modelo. En Pirineo la inversión persistente es un régimen de invierno, y
  es donde el descenso puede equivocarse más: hay que repetir la validación en
  temporada antes de fiarse del método con inversión.
- **Sesgo frío del GFS de −0,9 °C**, medido y documentado (§5.1), **no
  corregido**. Una calibración necesita una temporada de datos y verificación
  fuera de muestra, no nueve días.
- **AROME a 1,5 km** haría innecesaria buena parte de este descenso, pero su
  descarga está bloqueada por un fallo del gateway de Météo-France.
