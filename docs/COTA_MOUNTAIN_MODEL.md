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
| **del traslado** | ±2,0 °C/km de desnivel | el gradiente del perfil es de aire libre, no del suelo. |

Se suman en cuadratura, porque son independientes:

| Desnivel corregido | Del traslado | Total declarado |
|---|---|---|
| 0 m | ±0,00 °C | ±1,80 °C |
| 400 m | ±0,80 °C | ±1,97 °C |
| 800 m | ±1,60 °C | ±2,41 °C |
| 1.200 m | ±2,40 °C | ±3,00 °C |

Con estos números la observación cae dentro de la barra en el **69,7 %** de
los 637 casos medidos, que es lo que corresponde a una desviación típica.

La API declara los dos términos por separado, no sólo el total, para que se
pueda distinguir el error que trae el modelo del que añade COTA.

**Por qué 2,0 y no los 1,6 que se midieron.** Los 1,6 salen de octubre, y
COTA es un producto de invierno. Medidas cinco temporadas completas (§5.2),
la dispersión del gradiente observado pasa de 2,45 °C/km en octubre a
3,06 °C/km en invierno: factor 1,25. Aplicado al suelo, 1,59 × 1,25 ≈ 2,0.

Es una **extrapolación**, y conviene decirlo: supone que el error de
representatividad del perfil crece en proporción a la dispersión del
gradiente real. Medirlo en invierno exige datos de modelo de invierno, y
NOMADS sólo conserva nueve días. Comprobado que no infla la barra donde sí hay
medición: en octubre la cobertura sube del 67,5 % al 69,7 %, que sigue siendo
una desviación típica. Declarar de más es el lado seguro del error.

**Cuánto de este error es irreducible.** De los ±1,8 °C del término del
modelo, **0,95 °C son variabilidad espacial que ninguna corrección por cota
puede explicar** (§5.2). Eso es el **57 %** del MAE de 1,66 °C que el
descenso ya consigue: más de la mitad del error que queda no se arregla
afinando el gradiente. Quien quiera bajar de ahí necesita otra cosa —modelo de
1,5 km, observación local, o las dos—, no un descenso mejor.

**Y cuánto cuesta la hipótesis misma.** Medido sin modelo de por medio (§5.3):
predecir la temperatura de un punto a 1.691 m desde las demás estaciones, por
ajuste lineal en altitud, falla **1,26 °C de media**. Es lo que cuesta
suponer «altitud y nada más» donde no hay termómetro, que es exactamente la
situación del producto. El descenso mide 1,66 °C **con el error del modelo
incluido**: está a 0,4 °C de lo que conseguiría un modelo perfecto con este
mismo método.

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

Un aviso sobre esa tabla: todas las estaciones aportan ~100 casos **menos
Bonabé, que aporta 39**, porque su serie tiene huecos (§5.3). Su fila es la
peor sostenida de las siete.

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

## 5.2 Inversión térmica: cuánta hay y qué le hace al método

La validación de §5.1 dejó un agujero señalado: nueve días de octubre dieron
sólo 3 instantes de inversión y el modelo no vio ninguno. La inversión
persistente es régimen de invierno y es donde un gradiente equivocado de signo
manda la previsión al lado contrario.

Esto no necesita modelo ni red del ECMWF. La XEMA publica desde 2009, así que
se mide con el termómetro: `inversion_termica.py`, **cinco temporadas
completas** (nov–abr de 2021-22 a 2025-26), **36.479 instantes** con cuatro o
más estaciones entre 1.029 y 2.519 m.

### Cuánta inversión hay

**8,0 % de los instantes**, pero el reparto es lo que importa:

| mes | gradiente medio | desviación | inversión |
|---|---|---|---|
| noviembre | −3,99 °C/km | 2,65 | 8,6 % |
| **diciembre** | −3,32 °C/km | 2,80 | **13,8 %** |
| **enero** | −3,66 °C/km | 2,82 | **11,2 %** |
| febrero | −4,43 °C/km | 3,03 | 8,8 % |
| marzo | −6,49 °C/km | 2,52 | 1,4 % |
| abril | −6,51 °C/km | 2,81 | 0,9 % |

Y por hora del día: **13,1 % a las 03Z** y 12,8 % a las 06Z, frente al 1,7 %
a las 12Z. Diciembre de madrugada es el caso que hay que resolver bien.

Dos consecuencias prácticas:

- **El gradiente estándar de −6,5 °C/km se equivoca de signo una madrugada de
  diciembre de cada siete.** Por eso el descenso usa el perfil del modelo y no
  el estándar: el perfil tiene al menos la posibilidad de ver la inversión.
- **Marzo y abril se parecen al estándar; diciembre y enero no.** El gradiente
  medio de invierno no es −6,5 sino −3,3, la mitad.

Una temporada sola no habría bastado, y la diferencia entre inviernos es
enorme: **2024-25 dio un 6,1 % de inversión y 2025-26 un 2,2 %**, frente al
8,0 % de las cinco juntas. Diciembre de 2021-25 llegó al 16,1 % y el de
2025-26 se quedó en 4,4 %. Cualquier cifra sacada de un solo invierno habría
sido falsa por un factor de cuatro.

### ¿Vale una recta?

El descenso supone un gradiente único entre la orografía del modelo y la cota
real. Con aire frío encharcado en el valle el perfil no es recto. El residuo
del ajuste sobre las estaciones lo cuantifica:

| | residuo medio | p95 |
|---|---|---|
| sin inversión | 0,82 °C | 1,79 °C |
| en inversión | 1,05 °C | 1,88 °C |

Se degrada un 28 %, no se rompe. La recta aguanta mejor de lo esperado, y eso
sostiene el método tal como está. Lo que el hueco de muestreo le añade está
medido aparte, en §5.3.

### Persistencia

359 episodios de inversión: mediana **1,5 h**, p95 **16 h**, máximo
**67,5 h** — casi tres días seguidos. No es un artefacto de madrugada que se
disuelva con el sol; hay situaciones que duran todo un fin de semana de esquí.

### El suelo irreducible

Bonaigua (2.262 m), Lac Redon (2.245 m) y Sasseuva (2.226 m) están a 36 m de
altitud unas de otras, pero en valles distintos: un puerto, un lago de circo y
la Val d'Aran. Lo que difieren entre ellas no lo explica la cota.

| | mediana | p95 | media |
|---|---|---|---|
| desviación típica entre las tres | 0,78 °C | 2,39 °C | **0,95 °C** |
| rango (máx − mín) | 1,5 °C | 4,5 °C | hasta 11,0 °C |

**0,95 °C es el suelo de precisión de cualquier modelo que sólo mire la
altitud**, y es el 57 % del MAE de 1,66 °C que el descenso ya consigue.

Matiz honesto: parte de esa diferencia es meteorología de verdad (orientación,
viento, aire frío encharcado) y parte puede ser emplazamiento o instrumento.
Con estos datos no se pueden separar, así que 0,95 °C es una **cota superior**
del error irreducible, no su valor exacto. Aun siendo cota superior, dice algo
que decide prioridades: afinar más el gradiente da poco; lo que queda pide
resolución o observación local.

## 5.3 El techo del método, medido sin modelo

§5.2 dejó un matiz: con estaciones a 1.029 m y de 2.226 m para arriba, el
ajuste lineal no tiene **un solo punto en medio**, así que su residuo pequeño
podría ser un artefacto del muestreo y no una propiedad del perfil.

El hueco ya se puede tapar. En toda la red XEMA hay **una** estación de media
montaña en el entorno —Bonabé, 1.691 m, «Pista de la Mina»— y publica
temperatura desde **mediados de julio de 2025**. Hay que mirar la serie y no
el catálogo: el catálogo da de alta la estación el 2024-09-19, pero no hay ni
una lectura hasta julio de 2025, diez meses después. Por eso el análisis de
las primeras cuatro temporadas no tenía ningún punto intermedio.

Con la temporada 2025-26, **7.276 instantes** permiten la comprobación
controlada: el mismo ajuste, sobre los mismos instantes, con Bonabé dentro y
sin ella.

### ¿Era el residuo un artefacto del muestreo?

En parte sí:

| | residuo del ajuste |
|---|---|
| sin el punto de 1.691 m | 0,75 °C |
| **con** el punto de 1.691 m | **0,86 °C** |

Añadir un punto en medio sube el residuo un **15 %**. El perfil es algo menos
recto de lo que decían las estaciones altas solas. El matiz estaba justificado
y ahora está acotado: es un 15 %, no un desmoronamiento.

### Lo que de verdad importa: predecir donde no hay termómetro

Ésta es la pregunta del producto, y se contesta **sin modelo ninguno**. Se
quita Bonabé del ajuste, se predice su temperatura desde las demás por
altitud, y se compara con lo que midió:

| | |
|---|---|
| sesgo | **+0,27 °C** (la recta la deja demasiado templada) |
| MAE | **1,26 °C** |
| RMSE | 1,64 °C |
| p95 del error absoluto | 3,38 °C |
| en inversión (n=161) | sesgo **+0,78 °C**, MAE 1,03 °C |

**1,26 °C es lo que cuesta la hipótesis «altitud y nada más»** en un punto sin
observación, que es exactamente la situación de los doce puntos de Baqueira.
No hay modelo en este número: es puro ajuste entre termómetros.

Y pone el resultado de §5.1 en su sitio. El descenso mide **1,66 °C de MAE
con el error del GFS incluido**, frente a **1,26 °C** que costaría el método
con un modelo perfecto. La diferencia que el modelo aporta al error es de
unos 0,4 °C. Es decir:

- afinar el modelo (AROME a 1,5 km, corrección de sesgo) puede ganar ~0,4 °C;
- **bajar de 1,26 °C exige abandonar «sólo altitud»**, no mejorar el modelo.

El sesgo positivo lo confirma por el lado físico: la recta deja la media
montaña demasiado templada, y el doble en inversión (+0,78 °C). Es la firma de
una bolsa de aire frío que un único gradiente no puede representar.

Dos advertencias sobre estos números:

- **Una sola temporada**, y encima atípica: 2025-26 tuvo un 2,2 % de inversión
  frente al 8,0 % de las cinco. Con un invierno normal de inversiones el
  error al predecir la media montaña sería **peor**, no mejor, porque es justo
  el régimen donde el sesgo se duplica.
- Bonabé está en otro valle, así que su error incluye la variabilidad espacial
  irreducible de §5.2. Los 1,26 °C son el coste total de predecir un punto
  nuevo por altitud, no sólo el de la hipótesis lineal.

## 5.4 ¿Es mejor que lo que ya había? Open-Meteo contra COTA

Un hallazgo previo, y no pequeño: **el frontend no se alimenta del Weather
Engine**. El mini mundo lee `web/datos/cotas.json`, que genera
`meteo_cotas.py` con Open-Meteo, y muestra la temperatura redondeada a un
grado, sin barra de error. El Weather Engine vive en paralelo y nadie lo ha
enchufado.

*Actualización 2026-10-15:* resuelto. La portada lee `prevision.json`, que
sale del motor COTA (descenso por perfil vertical + mediana de GFS, IFS e
ICON-EU, `export_prevision.py`), y `meteo_cotas.py` se ha retirado.

Eso convierte «pongamos la banda de incertidumbre en pantalla» en una
pregunta anterior: **cuál de los dos descensos es mejor**. Poner ±2,4 °C sobre
un número de Open-Meteo sería declarar una incertidumbre medida para otro
pipeline, que es inventarla.

`comparativa_pipelines.py` compara cuatro predicciones contra el mismo
termómetro, los mismos 637 instantes y los mismos siete puntos:

| pipeline | sesgo | MAE | RMSE | sin su sesgo |
|---|---|---|---|---|
| GFS crudo | +0,71 | 2,83 | 3,46 | 2,74 |
| **COTA** (GFS + perfil vertical) | −0,89 | **1,66** | 2,09 | 1,51 |
| Open-Meteo con el **mismo GFS** | −1,12 | **2,19** | 2,82 | 2,07 |
| Open-Meteo, **mezcla de 6 modelos** | −0,24 | **1,30** | 1,65 | 1,31 |

### El descenso de COTA es mejor

Con **el mismo modelo de partida**, que es la única comparación limpia:
1,66 contra 2,19 °C de MAE. COTA gana en **421 casos y pierde en 188**.

Y gana donde importa. Por estación:

| est | altitud | COTA | Open-Meteo (GFS) | sesgo COTA | sesgo O-M |
|---|---|---|---|---|---|
| Espot | 2.519 m | **1,88** | 2,87 | −1,13 | **−2,08** |
| Certascan | 2.398 m | **1,87** | 2,95 | −1,34 | **−2,47** |
| Sasseuva | 2.226 m | **1,60** | 2,22 | −0,65 | −1,32 |
| Bonabé | 1.691 m | 1,30 | **1,16** | −0,74 | −0,47 |
| Vielha-Elipòrt | 1.029 m | 1,65 | **1,51** | −0,99 | **+0,54** |

El patrón del sesgo delata el método ajeno: **−2,5 °C arriba y +0,5 °C
abajo**. Es la firma de un gradiente fijo demasiado inclinado, que enfría de
más al extrapolar hacia arriba y templa de más al bajar. El de COTA se queda
entre −0,5 y −1,3 en todas las cotas, consistente con §5.1: su error no
depende de la altitud.

Traducido al producto: **COTA es claramente mejor subiendo a las cimas**
—exactamente el caso de uso del esquí— y algo peor bajando al valle.

### Pero la mezcla de seis modelos gana a COTA

1,30 contra 1,66. Y la causa está aislada: **no es el descenso, es la
mezcla**. Mezclar seis modelos lleva el mismo Open-Meteo de 2,19 a 1,30, una
ganancia de **0,89 °C**, muy por encima de los 0,53 que aporta un descenso
mejor. El conjunto vale más que el método.

Eso ordena el trabajo sin lugar a dudas: **lo siguiente no es afinar el
descenso, es mezclar modelos.** Es justo para lo que se diseñó el contrato de
`cota/` —misma forma para todos los modelos, origen declarado por fila— y hoy
sólo tiene GFS, porque el IFS está bloqueado por el 429 del ECMWF y AROME por
el fallo de Météo-France.

### El techo, y lo que implica para el producto

§5.3 midió el techo del método: **1,26 °C** cuesta predecir un punto por
altitud sin termómetro. La mezcla de seis modelos está en **1,30 °C**.

Es decir: **la mezcla ha agotado prácticamente lo que se puede sacar de
«altitud y nada más»**. Un Weather Engine perfecto, con todos los modelos y
los pesos ajustados, aterrizaría en ese mismo 1,26–1,30. No hay un grado
escondido esperando a quien programe mejor.

Conclusión incómoda y útil: **la ventaja de COTA no puede ser la precisión de
la temperatura.** Tiene que ser lo que Open-Meteo no da:

- **licencia de producción**: Open-Meteo es CC-BY sólo para uso no comercial
  y está registrado como `SOLO_DESARROLLO`; ECMWF, NOAA y AEMET son
  redistribuibles con atribución (`cota/registro.py`);
- **procedencia por dato**: cada fila declara modelo, pasada, método de
  derivación y las URL de entrada;
- **incertidumbre declarada y medida**, que es justamente lo que el frontend
  no puede mostrar hoy;
- y el resto del producto —nieve, visibilidad, ventanas— donde no hay un
  Open-Meteo que lo resuelva.

## 5.5 Mezclar modelos: ICON-EU entra, y la premisa se matiza

§5.4 concluyó que lo siguiente era mezclar modelos, porque mezclar vale
0,89 °C y mejorar el descenso 0,53. El primer paso está dado y el resultado
corrige en parte esa conclusión.

### AEMET no sirve para esto (y por qué)

Era el candidato obvio: licencia aprobada y gratuita. No vale como miembro de
mezcla, y la razón es estructural, no de integración. AEMET OpenData **no
publica rejillas de modelo**: publica previsión elaborada. Su producto horario
es **por municipio y para la capital del municipio**, con un solo valor y sin
perfil vertical. Naut Aran va de 1.000 a 2.900 m y su capital, Salardú, está a
~1.270 m: un número a 1.270 m que no se puede descender porque no viene con
gradiente. Y el horizonte es de 48 h.

Sigue siendo útil para observación y para contrastar con la previsión oficial.
No para un conjunto numérico.

### DWD ICON-EU sí, y la licencia ya está verificada

Estaba en `PENDIENTE` porque nadie había leído sus condiciones, y en un
intento anterior se leyó el PDF equivocado: las condiciones **comerciales** de
servicios de geodatos a medida, cuya cláusula 12 exige acuerdo de pago. No son
éstas. El aviso legal del propio DWD dice, literalmente, que «All open spatial
data and spatial data services of the DWD as well as all DWD services that are
defined as high-value datasets» pueden reutilizarse «under the Creative
Commons licence conditions CC BY 4.0 providing the source is acknowledged».
CC-BY-4.0 autoriza uso comercial y redistribución con atribución, igual que el
ECMWF. **Aprobada.**

Con una obligación adicional que no es de licencia sino de ley: el
**DWD-Gesetz §7 (Quellenschutz)** permite distribuir datos del DWD sólo si se
nombra la fuente, con independencia de la licencia. Queda en el registro.

No verificado: la página de plantillas de cita a la que enlaza el aviso legal
devuelve 404 y no aparece en búsqueda, así que la forma exacta de la plantilla
no está confirmada. Se usa la que exige CC-BY-4.0, que la cumple en cualquier
caso.

### El conector, y lo que gana la resolución

ICON-EU va a **0,0625° (~7 km)**: cuatro veces más fino que GFS o IFS. Eso se
ve de inmediato en la orografía de los doce puntos de Baqueira:

| | orografía del modelo | celdas distintas |
|---|---|---|
| GFS 0,25° | **1.865 m para los doce** | 1 |
| IFS 0,25° | **1.939 m para los doce** | 1 |
| ICON-EU 0,0625° | **1.954 a 2.306 m** | 5 |

El punto más alto está a 2.599 m. GFS tiene que subirlo 734 m; ICON-EU, 293.
Y donde GFS da **un** gradiente para todo el dominio, ICON-EU da **cinco**.
La incertidumbre declarada baja en consecuencia, porque el término del
traslado es proporcional al desnivel corregido: ±1,96 °C en Beret alta con
ICON-EU frente a ±2,07 con GFS.

Cuidado con una conclusión fácil: **más resolución no es mejor en todos los
puntos**. En Sasseuva la celda de ICON-EU cae en el valle de Arán y le asigna
1.559 m a una estación que está a 2.226, peor que los 1.744 de GFS. Depende de
dónde caiga el centro de celda.

Dos diferencias de ingeniería frente a los otros conectores:

- **Un fichero por campo, paso y nivel**, comprimido con bz2. No hay `.index`
  con rangos de bytes como el ECMWF ni recorte por área como NOMADS: cada
  campo es europeo y pesa ~1 MB. Medido: **16 MB por paso** con las 18
  variables, 9 s.
- **Ocho pasadas al día** (00/03/06/09/12/15/18/21) en vez de cuatro.

Y un límite que condiciona todo lo que sigue: **el servidor conserva sólo la
última pasada de cada hora. No hay histórico.** Con el GFS se validaron nueve
días hacia atrás; con ICON-EU hay que acumular desde hoy.

### Primera señal: la media simple NO aporta

Por eso la muestra es pequeña, **28 instantes**, y el resultado es una señal,
no una validación:

| | sesgo | MAE | RMSE |
|---|---|---|---|
| GFS + descenso | −1,45 | 2,21 | 2,78 |
| **ICON-EU + descenso** | −0,95 | **1,65** | **1,88** |
| media simple de los dos | −1,20 | 1,86 | 2,23 |

Dos cosas:

1. **ICON-EU bate a GFS** en esta muestra, 1,65 contra 2,21, y gana en cinco
   de las seis estaciones. Coherente con su orografía, mucho más parecida a la
   montaña real.
2. **La media simple es PEOR que el mejor de los dos por separado**, 1,86
   frente a 1,65. Mezclar, así, no aporta: resta.

Y la causa está medida: **la correlación de sus errores es 0,76**. Promediar
errores correlacionados no los cancela; lo que hace es arrastrar al modelo
bueno hacia el malo. La ganancia de un conjunto viene de que sus miembros se
equivoquen de formas **distintas**, y estos dos se equivocan parecido.

Eso matiza §5.4 sin desmentirlo. Los 0,89 °C que gana Open-Meteo no son de
«mezclar» sino de **mezclar SEIS modelos diversos con pesos ajustados contra
15.109 h de observación**. Con dos modelos y sin pesos, no hay ganancia. Lo
que D-11 pide, por tanto, no es promediar: es **pesos medidos y más miembros
diversos**, y los pesos no se pueden ajustar con 28 casos sin sobreajustar.

Lo honesto hoy, y es lo que queda en el roadmap: **ICON-EU como modelo
principal en lugar de GFS**, que es lo que la muestra sostiene, y acumular
pasadas hasta poder ajustar pesos con fundamento.

## 5.6 La cota de nieve: un intento que falla, y por qué importa que falle

El frontend decide nieve o lluvia en cada punto con una constante:

```js
cotaNieve(nivelCongelacion) = nivelCongelacion - 200     // meteo.js:82
```

Está declarada como estimación, con justificación física razonable —el copo
tarda un rato en fundirse al cruzar la isoterma de cero— y **nunca se había
medido**. Decide el tipo de precipitación de toda la estación.

### Qué se puede medir y qué no

De las tres variables que ICON-EU publica y el producto hoy estima —`vis`
(visibilidad), `snowlmt` (cota de nieve) y `hzerocl` (isocero)—, **ninguna se
puede validar con la XEMA**, y conviene saberlo antes de cambiar nada: de sus
68 variables, no hay **ninguna** de visibilidad, nubosidad ni tipo de
precipitación. Comprobado en el catálogo completo.

Sí mide **espesor de nieve en el suelo**, así que se intentó por ahí:
precipitación medida + aumento del manto = nevada. Isocero observado del
ajuste de temperatura frente a altitud entre las estaciones. Temporada
2024-25, **523 eventos** de precipitación con isocero fiable.

### El resultado es negativo, y el motivo está medido

**La red XEMA no puede determinar la cota de nieve.** El detector de nevada
por espesor pierde entre el **30 % y el 70 %** de las nevadas reales. Eso no
es una sospecha: a **−9 °C** de temperatura del aire, donde toda la
precipitación tiene que ser nieve, la curva marca un **40 %**. Y el máximo de
la curva no pasa de 0,71 con ningún umbral probado.

Las causas son instrumentales y conocidas:

- los pluviómetros **captan mal la nieve**, así que el agua medida no alcanza
  el umbral en nevadas que sí ocurrieron;
- la nieve fresca **se compacta** sobre un manto que en Bonaigua llega a
  80 cm, de modo que el espesor sube menos que lo nevado;
- el **viento barre** las estaciones de cresta.

### Lo que sí queda establecido

Dos cosas, y aguantan al cambiar los umbrales de agua (0,5 a 4 mm) y de
espesor (1 a 4 cm):

| | |
|---|---|
| con la estación a **+1,5 °C o más** | **no se acumula nieve**: 0 de 10 eventos, y 0,00 en todas las variantes |
| **por debajo del isocero observado** | ~4 % de los eventos, prácticamente nada |

Luego el cambio de fase ocurre **cerca de la isoterma de cero**, a unos
cientos de metros, no a mil. Los −200 m del producto **no se confirman ni se
desmienten**, pero su orden de magnitud es el correcto y el signo también.
Se dejan como estaban, con el motivo anotado en el propio código.

### La lección de método, que vale más que el resultado

La **primera versión** de este script dio una respuesta confiada y falsa: el
50 % a **−1.650 m** del isocero. Usaba el máximo de cuatro lecturas con
umbral de 0,5 cm. Luego se midió el ruido del sensor: **el 11,4 % de las
lecturas consecutivas SIN precipitación ya salta ≥0,5 cm**. Era un detector
de ruido con forma de medición, y la curva resultante parecía razonable a
primera vista.

Lo que la destapó fue mirar los extremos: una curva de cambio de fase tiene
que llegar a 0 muy por debajo del isocero y a 1 muy por encima. Aquella no
hacía ni lo uno (43 % a −1.800 m) ni lo otro. La buena llega a 0 abajo pero
tampoco a 1 arriba, y por eso **no sirve para fijar la constante** aunque sí
para acotarla.

Para resolverlo de verdad hace falta un instrumento que mida el **tipo** de
precipitación —disdrómetro o sensor de tiempo presente— o la observación de
la propia estación. Entra en el roadmap como D-13.

## 5.7 El modelo de nieve: la tarea 1.2, y el riesgo R-1.2 cumplido

La tarea **1.2 del roadmap** era recalibrar el modelo de nieve tras corregir
la zona horaria, y su riesgo anotado decía: *«recalibrar puede EMPEORAR el r
aparente, porque el ajuste actual absorbía el sesgo horario. Si pasa, hay que
decirlo, no esconderlo.»*

Pasó, y por un motivo distinto del previsto.

### Lo que había

`nieve.py` modela la fusión con un índice de temperatura con radiación
(familia Hock) y declaraba sus dos factores **«calibrados contra el espesor de
nieve medido en Bonaigua»**, con r = 0,815. Además, `--exportar` los
**reajustaba en cada ejecución**, así que la producción cambiaba de parámetros
según lo que hubiera en la caché, sin que nadie lo decidiera.

Esa calibración usaba **16 días de UNA estación**.

### Lo que se midió

Ahora hay seis estaciones con sensor de espesor, radiación, temperatura y
precipitación: Espot (2.519 m), Certascan (2.398 m), Bonaigua (2.262 m), Lac
Redon (2.245 m), Sasseuva (2.226 m) y Bonabé (1.691 m). **109 días útiles** —
sin precipitación, con manto de 20 cm o más y sin nevada en las 72 h previas.

**Los mismos factores que daban r = 0,815 en Bonaigua dan r = 0,387 sobre las
seis.** El 0,815 era un artefacto de 16 días en un emplazamiento.

Y hay algo peor, que invalida el método de calibración entero:

| factores (temperatura / radiación) | r | sesgo | MAE |
|---|---|---|---|
| por defecto del fichero (0,300 / 0,00450) | 0,380 | +3,24 | 3,59 |
| ajuste de una estación (0,150 / 0,00050) | 0,387 | +0,49 | 1,39 |
| ajuste de las seis (0,049 / 0,00000) | 0,388 | +0,01 | 1,02 |

**r ≈ 0,39 con cualquier juego de factores.** Los factores mueven el sesgo,
no la correlación: el término de fusión explica un 15 % de la variación del
espesor y ahí se queda. Ajustar contra espesor sólo ajusta un sesgo.

### Por qué el espesor no sirve

Dos razones, las dos medidas:

- **El asentamiento es del mismo tamaño que la señal.** Con **cero**
  horas-grado positivas el manto ya pierde **0,98 cm/día**: se compacta bajo
  su propio peso. El deshielo fuerte (más de 30 °C·h) sólo añade ~0,9 cm/día
  encima.
- **El agua de fusión recongela dentro del manto** en vez de salir, así que
  puede fundir en superficie sin que el espesor baje.

Por eso, ajustando contra las seis estaciones, el factor de radiación sale
**exactamente cero** y el de temperatura se desploma a 0,049 mm/°C/h frente
a los 0,15–0,30 de la literatura. No es que el modelo sea malo: **el espesor
es el observable equivocado.** El correcto es el equivalente en agua (SWE), y
la XEMA no lo mide.

### Y un fallo de coherencia que explicaba parte del sesgo

La calibración evaluaba la fusión con la **media diaria** de temperatura y
radiación, veinticuatro veces. La fusión es no lineal —sólo cuenta
`max(0, T)`— así que un día de media −2 °C con +6 °C por la tarde daba fusión
**cero**. Y eso ocurre en el **28 %** de los días útiles. Medido: usar las
medias horas reales sube la fusión modelada entre un 5 % y un 37 % según la
estación.

La producción, en cambio, aplica el modelo **hora a hora**. Los factores
salían inflados para compensar una subestimación que en producción no
existía. Corregido: la calibración ahora suma las medias horas medidas, igual
que hace la producción.

### Qué se ha cambiado, y qué no

| | |
|---|---|
| **`--exportar` ya no recalibra** | la producción no vuelve a cambiar de parámetros según la caché |
| **factores fijados en 0,150 / 0,00050** | los que la versión anterior usaba de hecho. **No se tocan**: los umbrales de estado están en mm de equivalente de agua (>4 primavera, >12 blanda), así que cambiarlos recategorizaría toda la estación |
| **declarados `validados: false`** | en el módulo y en `nieve_zonas.json`, con el por qué |
| **el ajuste multiestación NO se adopta** | da mejor espesor (MAE 1,02) pero con radiación cero, que es físicamente falso: es un modelo de espesor, no de fusión |
| **el asentamiento NO se suma** | está medido (0,98 cm/día) pero los factores ya lo absorben: sin él el sesgo es +0,49 cm/día, con él +1,49. Sumarlo contaría dos veces lo mismo |

La elección definitiva de factores es decisión de producto, **D-14**, porque
mueve el estado de nieve de todos los puntos y porque validarla de verdad
exige un observable que esta red no tiene.

El ajuste exacto, de paso, dejó de ser una rejilla: el modelo es **lineal** en
sus tres parámetros, así que se resuelve enumerando los ocho conjuntos activos
posibles con la restricción de no negatividad. Es exacto, instantáneo y sin
dependencias nuevas. La rejilla anterior tenía su óptimo en el **borde
inferior** del rango de radiación, que no es un óptimo: es una rejilla mal
puesta.

## 5.8 El modelo COTA, en la app

La pantalla **Modelos** enseña qué dice cada modelo en los doce puntos de
Baqueira y qué dice COTA. Sale del Weather Engine, no de Open-Meteo, y es la
primera pantalla de la app de `index.html` con previsión real (el resto, salvo
el mapa, sigue con la serie de demostración de `weather()`).

### Qué es el modelo COTA (`cota/consenso.py`)

1. **Cada modelo se baja a la cota real** con su propio perfil vertical. Es la
   parte validada (§5.1, §5.4).
2. **Consenso por mediana**, no por media: §5.5 midió que la media simple deja
   que el modelo que falla arrastre al que acierta. Con dos modelos la mediana
   ES la media, y el artefacto lo dice.
3. **El desacuerdo se publica.** Dispersión entre modelos ≤ 1,5 °C: coinciden
   (dentro del error medido de UN modelo, ±1,8); > 3,5 °C: discrepan (más del
   doble). Los umbrales están atados al error medido y una prueba lo exige.

Precipitación: mediana de los modelos y cuántos la ven («2 de 3»). Fase según
la temperatura en la cota: lluvia desde **+1,5 °C (medido, §5.6)**, nieve
hasta +0,5 °C (convención: la XEMA no mide tipo de precipitación).

**Lo que no está validado y la app lo dice**: la mediana de los tres modelos
como conjunto. Cada miembro sí; el conjunto no, porque ICON-EU no tiene
histórico y hay que acumular pasadas.

### Datos y coste de una actualización completa (72 h)

| modelo | pasos | descarga | tiempo |
|---|---|---|---|
| GFS | 25, cada 3 h | 0,13 MB | 30 s |
| IFS | 13, cada 6 h | 96 MB | 75 s |
| ICON-EU (`--minimo`) | 21, cada 3 h hasta 48 h y cada 6 h hasta 72 h | 230 MB | 231 s |

~326 MB por actualización. Es el coste de los dos modelos sin recorte por
área, y entra en la decisión D-12.

### Tres fallos que destapó, ya corregidos

- **El GFS no tenía precipitación**, y al añadirla apareció una trampa: NOMADS
  manda **dos** mensajes `tp` por paso con la misma clave —el cubo de 6 h y el
  total desde la pasada— y el decodificador los pisaba entre sí. Se guarda el
  total y se desacumula. Probado con un GRIB construido.
- **Error de unidades ×6 en el IFS**: el incremento entre pasos se guardaba
  como `precipitacion_intensidad` en mm/h. Con pasos de 6 h, eran mm en 6 h.
  No hizo daño porque toda la precipitación guardada era cero. `intensidad_horaria`
  divide por las horas reales del intervalo.
- **Fallos silenciosos en la descarga**: si un campo del IFS o de ICON-EU no
  llegaba porque el servidor dejaba de contestar, `_campo` lo tragaba y la
  ingesta salía «completa» con huecos. Ahora sólo un 404 se omite; un 429 o un
  5xx agotados hacen fallar la ingesta, como ya pasaba con `existe()`.

### Una hipótesis para la siguiente ronda de robustez

Los niveles de **900 y 850 hPa** (~1.000 y ~1.500 m) quedan **por debajo del
terreno** que cada modelo atribuye a Baqueira (1.865–2.306 m). Lo que el modelo
publica ahí no es atmósfera libre sino una extrapolación de su
postprocesado, que suele usar un gradiente estándar. Eso podría explicar que
el gradiente del perfil salga más inclinado que el observado (−5,51 frente a
−4,61 °C/km, §5.1). Se comprueba ajustando el gradiente sólo con niveles por
encima de la orografía del modelo (850/775/700 en ICON-EU, que los publica) y
repitiendo la validación. Sin medir, no se toca.

**Comprobado el 2026-10-15: hoy no se puede medir.** Con los niveles que se
ingieren, por encima de la orografía de los tres modelos en Baqueira
(GFS 1.865–1.952 m, IFS 1.939–2.105, ICON-EU 1.760–2.306) sólo queda
**700 hPa** (~3.050–3.240 m); 850 hPa está a ~1.490–1.630 m. Con un solo nivel
no hay gradiente. Para probar la hipótesis hay que ingerir 600 o 500 hPa.

## 5.9 Aire libre en las cimas: descenso v1.3 (2026-10-22)

Evidencia: `datos_cota/aire_libre.json` (`medicion/aire_libre.py`).

### La pista: el error de las cimas tenía forma de día

Con ocho días de verificación propia (§5.8, 4.550 casos) el error del
consenso en las cimas de la XEMA no era un sesgo fijo que se pudiera restar,
sino un ciclo diario: −1,5 °C a las 06 UTC y +1,1 °C a las 12 UTC. Restar un
sesgo medido con los días anteriores **no** mejoraba nada (el sesgo cambia de
signo con el tiempo que hace); restar el sesgo de cada hora, sí.

La explicación física: el descenso traslada la temperatura a 2 m del modelo,
que es la de **su suelo**, una media de valles y laderas de 20–28 km. Ese suelo
se enfría de noche y se calienta de día. Una cima que sobresale 500 m de ese
relieve vive en el aire libre, con un ciclo diario mucho menor. El descenso le
pegaba el ciclo del valle.

### El método

Por modelo, se calcula también la temperatura del **aire libre** a la altitud
del punto, interpolada entre 850 y 700 hPa del mismo modelo, y se mezcla con
el descenso según cuánto sobresale el punto del relieve **de ese modelo**:
descenso puro hasta 200 m por encima, aire libre puro desde 500 m, rampa
lineal entre medias (`cota/descenso.py → temperatura_en_punto`). Por debajo del
relieve del modelo (Vielha, Bonabé, la base de la estación) no cambia nada.

Matiz honesto: 850 hPa queda por debajo del terreno de los modelos (§5.8), así
que su valor es en parte extrapolación del modelo. Funciona igual: lo que se
mide es el resultado, no la elegancia del perfil.

### Lo medido, en dos muestras independientes

| | casos | descenso v1.2 | v1.3 aire libre | ±2 °C |
|---|---|---|---|---|
| Invierno 2025-26 (dic–mar, Open-Meteo archivado) | 20.318 | MAE 1,86 · sesgo −1,32 | **MAE 1,22 · sesgo −0,14** | 66 % → **81 %** |
| Octubre 2026 (archivo propio, hasta 120 h) | 4.106 | MAE 1,37 · sesgo −0,26 | **MAE 1,07 · sesgo +0,18** | 76 % → **87 %** |

- Mejora en **todos los meses** del invierno (diciembre 2,15 → 1,19 con la
  rampa de octubre) y en las cinco cimas; Espot pasa de 2,16 a 0,64 °C en
  invierno. Bonabé y Vielha, por debajo del relieve, quedan igual.
- El sesgo de madrugada en las cimas, en invierno, pasa de **−2,2 °C a +0,3**.
  Era el error más grave para el esquiador: hielo, fase de la precipitación.
- **Fuera de muestra de verdad**: la rampa ajustada sólo con octubre
  (300/600 m) aplicada al invierno da 1,27 °C con mediana. La vigente (200/500)
  es un término medio entre los óptimos de cada muestra; la superficie de
  error es plana (±0,03 °C entre todas las probadas).
- **Esto rebaja el «techo de 1,26 °C» (§5.4)**, que era el de un método que
  sólo mira la altitud. Este mira además el aire libre del modelo: no es un
  grado escondido, es información que antes no se usaba.

### Lo que queda

- **Valle (Vielha, 1.029 m)**: 2,07 °C en invierno, sin cambios. Es la
  inversión de valle, otro problema (§5.3, D-09).
- **La banda de incertidumbre** se calibró con el descenso solo; con la mezcla
  contiene la observación el 81 % de las veces en invierno, no el ~68 % de una
  desviación típica. Es el lado seguro del error; recalibrarla es un paso
  siguiente, con la verificación propia.
- **Media o mediana**: con la mezcla, la media de los tres sigue ganando a la
  mediana (1,15 frente a 1,22 en invierno; 1,03 frente a 1,07 en octubre). Es
  D-11/D-12: se decide con 30 días de verificación.
- La verificación diaria mide desde hoy la variante `cota_sin_aire_libre` al
  lado del consenso publicado: si la mezcla deja de ganar, se verá.

## 5.10 El sol en la ladera: un azimut al revés, la transparencia y las nubes (2026-11-14)

Lo que la nieve recibe del sol es la entrada principal de su transformación,
así que se revisó entero contra los piranómetros de la XEMA
(`medicion/radiacion.py` → `datos_cota/validacion_radiacion.json`).

### El azimut del sol estaba reflejado de norte a sur

`construccion/solar.py → posicion_solar` convertía mal el ángulo de la fórmula
de la NOAA, que se mide desde el sur. A mediodía devolvía 355° en vez de 185°.
El resultado: **las laderas sur salían en sombra y las norte al sol** en la
nieve por zona (`nieve_zonas.json`) y en las horas de sol de
`solar_zonas.json`. Con el sol de noviembre a mediodía, una cara sur de 22°
recibía un coseno de incidencia de 0,13 y una norte de 13°, de 0,66.

No lo detectó la validación de febrero porque el piranómetro de Bonaigua está
en plano: en plano el azimut no cuenta. Lo destapó la comparación entre zonas.

- El plan del día no estaba afectado: usa la posición del sol del navegador
  (`web/mundo/meteo.js`), que está bien. El sombreado del panorama tampoco
  (`construccion/relieve_render.py`, otra implementación, correcta).
- Corregido, con pruebas que comparan las dos implementaciones de Python y
  exigen que en invierno una cara sur reciba más que el plano y el plano más
  que una cara norte (`tests/test_solar.py`).

### Cielo despejado: 0,76 → 0,75

La transparencia de Meinel salía de Bonaigua en febrero de 2026. Medida en
los días despejados de cinco estaciones y cinco meses:

| mes | días·estación | transparencia | sesgo con 0,76 |
|---|---|---|---|
| enero 2026 | 4 | 0,760 | −7 W/m² |
| febrero 2026 | 6 | 0,760 | −8 W/m² |
| marzo 2026 | 12 | 0,752 | −1 W/m² |
| octubre 2026 | 9 | 0,713 | +27 W/m² |
| noviembre 2026 | 4 | 0,750 | +3 W/m² |

Se fija 0,75. Octubre sale más turbio (aerosoles de final de verano); en
temporada, 0,75–0,76. El plan del día usaba 0,76 sin corregir la masa de aire
por la altitud: ahora hace lo mismo que `solar.py`.

### Las nubes: lo que más pesaba y no se medía

Hasta hoy la nieve por zona usaba radiación **de cielo despejado siempre**, y
el plan del día una fórmula sin medir (`1 − N^1,3`). Se emparejaron las
previsiones archivadas de los tres modelos (rama `verificacion`) con la
irradiancia medida a esa hora en los siete termómetros: **3.999 horas de 27
días**, plazo ≤ 48 h, sol a ≥ 12°. Se ajusta la fracción que llega,
k = medida / despejada, en función de la nubosidad prevista, y se valida
fuera de muestra (ajustar en los días impares y medir en los pares, y al
revés):

| radiación prevista | sesgo | error medio | r |
|---|---|---|---|
| cielo despejado (la nieve por zona) | +176 W/m² | 188 W/m² | 0,63 |
| `1 − N^1,3` (el plan del día) | −85 W/m² | 138 W/m² | 0,58 |
| Kasten y Czeplak (bibliografía) | +3 W/m² | 111 W/m² | 0,66 |
| `1 − 0,52·N^0,5` (total, ajustada) | +16 W/m² | 106 W/m² | 0,73 |
| **por niveles, ajustada** | +21 W/m² | **87 W/m²** | **0,81** |

**k = 1 − (0,615·baja + 0,072·media + 0,171·alta)**, con la nubosidad en
fracción. Manda la nube baja; la media y la alta apenas restan. En energía
del día con el sol alto, el cielo despejado daba +1,56 kWh/m² sobre una media
medida de 2,36 (un **66 % de más**); por niveles, error de 0,51 kWh/m².

Lo que no resuelve: la previsión de nubes misma. Con menos del 20 % previsto,
el 18 % de las horas llegó menos de la mitad de la luz; con más del 80 %, el
21 % llegó más del 70 %. Ningún modelo prevé las nubes claramente mejor que
otro (106, 104 y 107 W/m²; la mediana, 103).

Medido en plano horizontal: el reparto entre directa y difusa sobre una ladera
no se puede medir con esta red, y aplicar la misma k a las dos es
aproximación. En `solar.py → transmitancia_nubes` y `web/mundo/balance.js`.

## 5.11 La transformación de la nieve: del índice de temperatura al balance de energía

### Lo que había, medido

`pipeline/nieve.py` estimaba la fusión con un índice de temperatura con
radiación (§5.7). Medido sobre el invierno 2026 de seis estaciones
(`medicion/transformacion_nieve.py` → `datos_cota/validacion_transformacion.json`):

- **El sol ponía el 8 % de la fusión.** El resto era temperatura del aire. La
  orientación de la ladera casi no movía el estado de la nieve, y descontar
  las nubes cambiaba la fusión un 2 %. Para un producto cuyo centro es cómo el
  sol transforma la nieve, era el fallo de fondo.
- Además se calculaba sólo con las 24 h siguientes a la ejecución, con «6
  días desde la última nevada» fijo, y sin mirar la noche.

### El balance de energía

`cota/balance_nieve.py` (y su copia del navegador, `web/mundo/balance.js`,
comparada caso a caso en `tests/balance.test.mjs`) calcula hora a hora:

    Q = SW·(1 − albedo) + LW_cielo − LW_nieve + H + LE + manto

con el sol de la ladera real ya descontadas las nubes (§5.10), el infrarrojo
del cielo (Brutsaert para el despejado y Konzelmann para las nubes, pesando
más la nube baja), el calor sensible y latente con el viento (coeficiente
neutro 0,002 a 2 m) y el calor que sube del manto (1,5 W/m²/K). Si con la
superficie a 0 °C sobra energía, funde; si falta, la superficie baja hasta
donde se equilibra. En el balance **el sol neto es la fuente de la fusión**
(192 % de la energía neta con que funde: el infrarrojo resta).

Lo que ve y el índice no:

- **Una noche despejada rehiela aunque el aire esté sobre cero**: la nieve
  irradia más de lo que recibe y su superficie baja varios grados por debajo
  del aire. Cubierta, no rehiela. Es lo que decide si mañana hay costra y,
  con el sol, nieve primavera, o nieve pesada desde primera hora.
- **El sol funde con el aire bajo cero**: una cara sur en marzo a −2 °C se
  transforma; una norte, no.

El estado sale del ciclo: polvo (nueva sin tocar), primavera (rehelada de
noche y fundiendo, hasta 8 mm en el ciclo), blanda (funde sin haber rehelado,
o ya pasada), dura (costra de rehielo con fusión en las 72 h anteriores) y
transformada (vieja, sin fusión reciente). La nieve fría que no ha fundido ya
no sale «dura»: no tiene costra. En el invierno 2026 de las seis estaciones,
de las horas: enero 45 % polvo, 43 % transformada, 11 % dura; marzo 42 %
dura, 11 % primavera, 10 % blanda.

### Lo que NO se ha podido validar, y por qué

La XEMA no mide la temperatura de la superficie ni el agua de la nieve. Lo
único medible es el espesor, y §5.7 ya vio que lo gobierna el asentamiento.
Se repitió con más variantes, dejando fuera una estación entera:

| pérdida de espesor diaria explicada por | error medio | r |
|---|---|---|
| una constante | 1,13 cm | — |
| asentamiento por temperatura, (h/100)·exp(0,08·T) | **1,02 cm** | 0,33 |
| asentamiento + horas-grado | 1,05 cm | 0,32 |
| asentamiento + índice de temperatura | 1,06 cm | 0,31 |
| asentamiento + balance de energía | 1,05 cm | 0,29 |

**Ninguna medida de fusión, tampoco el balance, explica el espesor mejor que
el asentamiento por temperatura.** Tercera vez que se mide y sale lo mismo: el
espesor no sirve para validar la fusión. El balance entra en producción por
física (ve el sol, las nubes y la noche, que es lo que transforma la
superficie), con coeficientes de bibliografía y umbrales de convención, y
**declarado sin validar** en `nieve_zonas.json`. Validarlo exige observar la
superficie: el parte de Baqueira (D-05), esquiadores, o un sensor de
temperatura de superficie (infrarrojo).

### En producción

- `pipeline/nieve.py → exportar()` (v2): las 72 h de la previsión desde las
  00 de hoy, por zona y hora, con temperatura, rocío, viento y nubes del motor;
  días desde la nevada sacados de la previsión. Publica el estado de la hora
  actual y la serie horaria (estado, temperatura de superficie, fusión,
  radiación y transmitancia de nubes).
- Plan del día (`web/mundo/ruta.js`): el mismo balance pista a pista desde
  medianoche. Rehielo nocturno + fusión del día en mm sustituyen a los
  umbrales de energía directa (0,4 y 1,8 kWh/m², ahora 1 y 8 mm). Con la
  previsión del 15-nov-2026 (noche con poca nube baja) el plan pasa de
  «blanda» toda la mañana a «dura» a las 9 y «en su punto» cuando entra el
  sol; con la noche cubierta y templada, vuelve a «blanda».

## 5.12 El consenso con un mes de archivo: media corregida de sesgo (D-07, D-11, D-12)

Con 31 días (15-oct a 14-nov de 2026) y 24.738 casos de los tres modelos en
siete termómetros, `medicion/mezcla_pesos.py` (→ `datos_cota/mezcla_pesos.json`)
mide variantes del consenso **fuera de la muestra** con que se estiman sus
parámetros: días pares ↔ impares, y primera quincena → segunda.

| consenso (validación cruzada) | sesgo | error medio | ±2 °C | ±1 °C |
|---|---|---|---|---|
| mediana (v1.0) | +0,11 | 1,13 °C | 85,0 % | 54,4 % |
| media simple | +0,15 | 1,10 | 86,1 % | 55,5 % |
| media corregida de sesgo | 0,00 | 1,09 | 86,3 % | 55,9 % |
| pesos 1/varianza (+ sesgo) | 0,00 | 1,09 | 86,2 % | 56,0 % |
| **corregida, mediana si discrepan (v1.1)** | 0,00 | **1,09** | 86,2 % | 55,9 % |

Día a día, la v1.1 gana a la mediana en 23 de 31 días (mejora 0,040 ± 0,008 °C).
Es pequeña pero estable: de la primera quincena a la segunda gana igual
(1,11 → 1,06). Los pesos no aportan (salen casi iguales, 0,34/0,33/0,33). Se
conserva la mediana cuando los modelos discrepan más de 3,5 °C para que uno
que se dispara no arrastre a los otros.

- **D-07**: el GFS va frío, pero −0,43 °C, no −0,9 (aquel era octubre, sólo
  GFS). El ICON-EU va cálido, +0,62 (+1,0 en Bonaigua). Corregidos.
- **D-11/D-12**: ni pesos ni ICON-EU de principal: ICON-EU es el peor solo
  (1,38 °C) y la mejora viene de quitar los sesgos y promediar.
- La premisa de §5.5 (la media empeora) era de 28 casos y dos modelos con
  errores correlacionados 0,76. Con tres, correlación 0,54–0,68: la media ya
  no empeora.
- El sesgo depende del sitio (ICON-EU: −0,03 en Espot, +1,01 en Bonaigua) y
  de la hora (GFS −0,79 a las 18 UTC, −0,01 a las 9). Una corrección por
  termómetro no se puede usar en las cotas de la estación, donde no hay
  termómetro: se queda global.
- Medido en otoño. La verificación diaria publica `cota_publicada` y sigue
  midiendo `cota_mediana` al lado: si en invierno deja de ganar, se verá. Hasta
  el 14-nov los sesgos se midieron con el mismo archivo; desde el 15, cada día
  es fuera de muestra.

**Precipitación**: la regla de la web (mediana ≥ 0,2 mm en 3 h) detecta el
76 % y da un 37 % de falsas alarmas (índice de éxito 0,53). Subir el umbral o
exigir los tres modelos baja las falsas alarmas a costa de detectar menos; la
mejor alternativa (media ≥ 0,5 mm) da 0,54. No compensa cambiarla.

## 5.13 La cota de nieve frente a un predictor local (MeteoAran, 2026-11-14)

MeteoAran, la previsión escrita desde Vielha (D-24, `docs/METEOARAN.md`), da
la cota de nieve en metros cuando hay precipitación. Con su histórico desde el
16 de octubre y el archivo de COTA de la misma mañana
(`medicion/verificacion_meteoaran.py`): en 21 casos de 11 días, **la cota de
nieve de COTA (isocero − 200 m en Bonaigua) va de media 340 m más alta** que
la suya, y es más alta en el 95 % de los casos.

Contra lo medido no se puede decidir: con la XEMA sólo se acota la cota entre
la estación más alta que llovió (≥ +2 °C con precipitación) y la más baja que
nevó (≤ 0 °C), y sin estaciones entre 1.029 y 1.691 m ni entre 1.691 y 2.226 m
la horquilla es ancha. En los 15 casos con fase clara, la de MeteoAran cabe en
el 80 % y la de COTA en el 87 %. La bibliografía sitúa la cota de nieve entre
200 y 400 m bajo el isocero según la intensidad: la diferencia con MeteoAran
cae en ese margen. Se revisa con el invierno.

## 5.14 Con 39 días: la v1.1 aguanta, nada más fino gana y el viento (2026-11-22)

Con 39 días (15-oct a 22-nov de 2026, 31.696 casos en siete termómetros),
`medicion/consenso_fino.py` (→ `datos_cota/consenso_fino.json`) mide si se
puede afinar el consenso. Tres validaciones, todas fuera de la muestra que
fija los parámetros: **temporal** (ajuste hasta el 14-nov, medida del 15 al
22, días que la v1.1 nunca vio), **rodante** (cada día con lo anterior) y
**un termómetro fuera**, que es lo que pasaría en una cota de la estación,
donde no hay termómetro.

**Temperatura: la v1.1 se confirma.** En los ocho días nuevos falla 1,31 °C
frente a 1,33 de la mediana y gana 5 de 8 días. Fue una semana difícil para
todos (las cuatro anteriores, ~1,09). Ninguna corrección más fina gana a la
global:

| corrección del sesgo | temporal | rodante | un termómetro fuera |
|---|---|---|---|
| mediana (v1.0) | 1,331 °C | 1,173 | 1,169 |
| **global (v1.1)** | **1,313** | **1,140** | **1,143** |
| por franja de 3 h UTC | 1,312 | 1,143 | 1,164 |
| lineal en la altitud | 1,315 | 1,143 | 1,163 |
| franja + altitud | 1,314 | 1,147 | 1,184 |
| por plazo | 1,316 | 1,139 | 1,144 |
| últimos 14 días | 1,312 | 1,144 | 1,143 |

Las diferencias del sesgo por hora y por sitio que señalaba §5.12 existen,
pero no se trasladan: con un termómetro fuera, corregir por hora o altitud
empeora. Los sesgos se mueven poco (GFS −0,38, IFS +0,28, ICON-EU +0,61 con
todo el archivo; `SESGO_MEDIDO` dice −0,43, +0,26, +0,62): no se tocan.

**Viento: la media de los tres gana a la mediana, sin significación firme.**
Los modelos no se parecen: de media dan 8,2 km/h el GFS, 16,1 el IFS y 22,0 el
ICON-EU, y lo observado es 15,0 (todo con `max(media, 0,72 · racha)`, la regla
de las categorías «en cristiano»). La mediana que se publica es casi siempre
el IFS. La media de los tres, sin parámetros:

| viento | categoría, temporal | categoría, un termómetro fuera | error |
|---|---|---|---|
| mediana (lo publicado) | 45,1 % | 50,9 % | 7,4 km/h |
| media de los tres | 47,0 % | 52,9 % | 6,8 km/h |

Día a día gana 25 de 39 días y pierde 12 (+1,8 ± 0,9 puntos de acierto de
categoría). Factores por modelo, regresión, cuantil a cuantil o el máximo de
los tres no ganan a la media; el máximo multiplica las falsas ventiscas.
**Decisión (Javier, 2026-11-22): seguir midiendo.** La verificación diaria
mide la media al lado (`acierto.py`: `media_simple` en viento, `viento_media`
por día) y se decide con el invierno (D-26).

**La ventisca no se prevé.** Hubo 68 lecturas con 60 km/h o más (Ventisca),
50 en Lac Redon y 18 en Espot, crestas expuestas. Ningún modelo pasó de
60 km/h en ninguna (de media, 13 el GFS, 30 el IFS y 38 el ICON-EU, con 65
medidos); al menos uno pasó de 40 en 40 de ellas. Los modelos suavizan las
crestas, y un factor de exposición por sitio no vale donde no hay
anemómetro. Hoy COTA no avisa de una ventisca real en una cresta: es un
límite, no un fallo de código. Como mucho dirá «Viento fuerte».

**Precipitación**: sin cambios respecto a §5.12; la regla de la web
(mediana ≥ 0,2 mm en 3 h) sigue siendo de las mejores (índice de éxito 0,50).

## 5.15 Con 45 días: la banda de incertidumbre, medida, y la última lectura (2026-11-28)

Con 45 días de archivo (15-oct a 28-nov, 36.013 casos en siete termómetros,
`verificacion/resultado.json`) la v1.1 sigue por delante: error medio 1,15 °C
frente a 1,18 de la mediana, ±2 °C del 83,9 % frente al 82,9 %. Los sesgos
apenas se mueven (GFS −0,41, IFS +0,25, ICON-EU +0,58 con todo el archivo;
`SESGO_MEDIDO` dice −0,43, +0,26, +0,62): no se tocan. En viento, la media de
los tres acierta la categoría el 51,7 % frente al 50,5 % de la mediana (D-26
sigue midiéndose).

### La banda de Modelos venía ancha y no decía cuándo fiarse

La banda azul de Modelos era la mediana de la incertidumbre de cada modelo
(`descenso.incertidumbre_total`, ±2,1 °C de media y casi constante). Se
validó en §5.1 con 637 casos de un solo modelo, el GFS bajado a la cota
(error medio 1,66 °C), y ahí contenía lo medido el 70 % de las veces. Pero se
dibuja alrededor del consenso, que falla bastante menos. Medida sobre el
archivo (`medicion/banda_consenso.py` → `datos_cota/banda_consenso.json`,
36.230 casos hasta 120 h):

| la banda anterior contenía lo medido | |
|---|---|
| en total | 85,0 % (la web decía «siete de cada diez») |
| modelos que coinciden (≤ 1,5 °C) | 89,2 % |
| modelos que discrepan (> 3,5 °C) | 69,4 % (57,2 % del 15 al 28-nov) |

Es decir, sobraba anchura cuando los modelos coinciden y faltaba cuando
discrepan, que es cuando hace falta. **La banda nueva** (`consenso.BANDA_MEDIDA`,
`incertidumbre_consenso`) es el cuantil 68 % del error del consenso por plazo
y por desacuerdo entre los tres modelos (los umbrales de la franja de
acuerdo):

| plazo | coinciden | discrepan algo | discrepan |
|---|---|---|---|
| 0–24 h | ±1,1 °C | ±1,4 | ±1,8 |
| 24–48 h | ±1,2 | ±1,4 | ±1,9 |
| 48–78 h | ±1,2 | ±1,4 | ±1,9 |
| 78 h y más | ±1,4 | ±1,6 | ±2,2 |

Fuera de la muestra que la fija: **rodante** (cada día con la tabla de los
anteriores) 66,9 %, que es lo que enseña Modelos; **un termómetro fuera**,
64–80 % en los de montaña y 47 % en Vielha (el valle, ver abajo);
**temporal** (tabla hasta el 14-nov, medida del 15 al 28) 60,5 %, porque esas
dos semanas fueron más difíciles para todos. La cobertura varía mucho de un
día a otro (28–86 %): es una cifra de conjunto, no una promesa para cada día.
Con dos modelos, o sin plazo, se sigue usando la de cada modelo. La
verificación diaria mide la cobertura de la banda publicada (`banda` en
`resultado.json`, y aparte los días desde el 29-nov, todos fuera de muestra).

### La última lectura corrige el termómetro, no la cota de al lado

Al publicar, la XEMA ya midió hace una hora. Si el consenso fallaba entonces,
¿sigue fallando igual? (`medicion/ultima_lectura.py` →
`datos_cota/ultima_lectura.json`; ajuste hasta el 14-nov, medida del 15 al 28.)
En el propio termómetro, sí y mucho: queda el 80 % del error en las tres
primeras horas, el 59 % de 3 a 6 h y el 34 % hacia las 12 h, y corregirlo baja
el error de 1,24 a 0,76 °C en las tres primeras horas y de 1,16 a 1,01 en las
doce primeras (gana 12 de 14 días). Pero el error es local: el de un
termómetro y la media de los otros correlacionan 0,22, y corregir con los
otros no cambia nada (1,155 → 1,154 °C, gana 5 de 14). Las cotas de la
estación están a 1,4–9 km del termómetro más cercano (Bonaigua, a 1,4 km de
Bonaigua baja), sin termómetro propio: **no se aplica**. Con el parte de
Baqueira (sus dos sensores, D-05) se podría corregir la previsión de esos dos
puntos en sus primeras horas.

El sesgo por régimen confirma que lo que queda es del sitio: con noche
despejada y en calma el consenso va frío en las crestas (−0,75 °C en Bonaigua,
−0,65 en Lac Redon) y cálido en Vielha (+0,53; +1,73 de día despejado). Con
signos opuestos según el relieve, una corrección por régimen haría falta
dársela a cada cota por su posición en el relieve, y eso no se puede validar
con siete termómetros.

## 5.16 Con 60 días: fuera la corrección de sesgo (2026-12-13, D-07)

D-07 pedía revisar con el invierno la corrección de sesgo de la v1.1. Con 60
días (15-oct a 13-dic, 50.193 casos en siete termómetros de la XEMA, archivo
de la rama `verificacion`) el sesgo de cada modelo no es una constante:

| periodo | GFS | IFS | ICON-EU |
|---|---|---|---|
| 15-oct a 14-nov | −0,42 | +0,26 | +0,63 |
| 15 a 28-nov | −0,48 | +0,16 | +0,42 |
| 29-nov a 8-dic | −1,11 | −0,91 | −0,46 |
| 8 a 13-dic (ICON-EU en la malla nueva) | −0,06 | +0,25 | +0,38 |

Ajustando el sesgo con los días anteriores a un corte y probando en los
siguientes, la corrección empeora en las dos pruebas:

| prueba | corregir (v1.1) | sin corregir (v1.2) | corregir con el sesgo reajustado |
|---|---|---|---|
| ajuste hasta el 14-nov, 25.056 casos después | 1,357 °C, ±2 °C 76,1 % | **1,339 °C, 76,7 %** | 1,358, 76,1 % |
| ajuste hasta el 28-nov, 13.492 casos después | 1,383 °C, 75,3 % | **1,345 °C, 76,6 %** | 1,373, 75,7 % |

Lo que en otoño parecía el carácter de cada modelo era en buena parte el
tiempo de esas semanas (§5.8 ya vio que restar un sesgo de días anteriores no
servía en las cimas). **v1.2**: media de los modelos, mediana si discrepan más
de 3,5 °C; `SESGO_MEDIDO` queda vacío. Ganancia pequeña, unas centésimas de
grado y un punto de acierto a ±2 °C, pero en las dos pruebas y del mismo lado.
El ICON-EU en la malla nueva sale como antes (+0,38 °C en cinco días).

En Sierra Nevada (AEMET, seis días, 1.388 casos) la corrección ayudaba (+0,49
°C de sesgo frente a +0,61 de la media): allí los tres modelos salen cálidos.
Son pocos días para decidir nada; se mira hacia el 7 de enero.

**La banda**, medida otra vez con el consenso v1.2 y los 60 días:

| plazo | coinciden | discrepan algo | discrepan |
|---|---|---|---|
| 0–24 h | ±1,2 °C | ±1,4 | ±1,7 |
| 24–48 h | ±1,2 | ±1,4 | ±1,9 |
| 48–78 h | ±1,3 | ±1,5 | ±1,8 |
| 78 h y más | ±1,6 | ±1,8 | ±2,4 |

Fuera de muestra: rodante 64,4 % (objetivo 68 %); temporal (tabla hasta el
14-nov) 58,3 %; un termómetro fuera, 62–82 % en los de montaña y 50 % en
Vielha. Las semanas de invierno fallan más que las de otoño con que se
midió: la banda va algo estrecha cuando cambia el tiempo, y se sigue midiendo
cada día (`banda` en `resultado.json`).

**Lo que no se ha tocado**, medido igual: el viento sale bajo en los puestos
expuestos (Lac Redon −9,4 km/h, Bonaigua −5,7) y bien en los resguardados
(Sasseuva +0,7, Vielha +1,0). Un factor común estropearía unos para arreglar
otros: sigue sin ajuste por exposición. La precipitación no da señal nueva
(los 3 mm del 13-dic los marca sólo Bonaigua, con cielo despejado y su portal
caído).

## 5.17 Sierra Nevada: sin corrección, y las horas heladas fuera (2026-12-21)

Con 14 días (8 a 21 de diciembre, 7.059 casos en las dos estaciones de AEMET)
se ha probado a restar el sesgo de cada termómetro, ajustado con otros días.
El intervalo es del 95 %, remuestreando días enteros:

| prueba, por día | sin corregir | corregido | mejora |
|---|---|---|---|
| temperatura 0–78 h, ajuste con los días anteriores | 1,58 °C | 1,55 | +0,03 (−0,09 a +0,13) |
| temperatura 0–78 h, un día fuera | 1,35 | 1,29 | +0,06 (−0,10 a +0,19) |
| temperatura 78 h y más, ajuste con los días anteriores | 4,23 | 3,64 | +0,58 (+0,14 a +1,19) |
| temperatura 78 h y más, un día fuera | 2,68 | 2,92 | −0,25 (−0,98 a +0,60) |

**Decidido el 2026-12-21 (Javier lo delegó): no se corrige.** En los tres
primeros días la mejora no se distingue de cero, y a más plazo las dos pruebas
se contradicen. El sesgo cambia de signo de un día a otro (−1,0 °C el 14 y el
15, +5,1 °C el 21), como en el Pirineo (§5.16). El ICON-EU solo sale algo mejor
que la media (+0,14 °C, −0,06 a +0,37): tampoco es firme.

**Anemómetros helados.** Del 17 al 21 de diciembre las dos estaciones dieron
0 km/h durante horas o días enteros: 64 y 81 horas de unas 320. Contarlas como
calma hacía creer que COTA exagera las rachas. `sin_helados`
(`medicion/verificacion_aemet.py`) quita el viento de los tramos de tres horas
o más sin una racha. Sin ellas, corregir el viento medio apunta a mejora (+2,0
km/h, −0,4 a +4,4) y la racha también (+1,7, −1,0 a +4,3), sin ser firme. El
filtro no ve un anemómetro que se frena sin pararse.

Se vuelve a medir hacia el 7 de enero, con 30 días. Se corregirá sólo si la
mejora gana en las dos pruebas y su intervalo no incluye el cero.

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

# climatología de inversión térmica, sólo observación (§5.2)
.venv/bin/python inversion_termica.py --inviernos 2021 2022 2023 2024 2025

# COTA contra Open-Meteo, mismo termómetro y mismos instantes (§5.4)
.venv/bin/python comparativa_pipelines.py

# ingesta de ICON-EU y primera señal de la mezcla de modelos (§5.5)
.venv/bin/python -m cota.ingesta --modelos icon_eu --pasos 0,3,6 --estaciones baqueira-beret
.venv/bin/python mezcla_modelos.py

# comparativa de modelos para la app (§5.8): ingesta de 72 h y exportación
.venv/bin/python -m cota.ingesta --modelos gfs_0p25 --pasos $(seq -s, 0 3 72) --estaciones baqueira-beret
.venv/bin/python -m cota.ingesta --modelos ifs_oper_0p25 --pasos $(seq -s, 0 6 72) --estaciones baqueira-beret
.venv/bin/python -m cota.ingesta --modelos icon_eu --minimo --pasos 0,3,6,9,12,15,18,21,24,27,30,33,36,39,42,45,48,54,60,66,72 --estaciones baqueira-beret
.venv/bin/python export_modelos.py

# intento de medir la cota de nieve; resultado negativo y documentado (§5.6)
.venv/bin/python validacion_cota_nieve.py --inviernos 2024

# modelo de nieve: calibración contra SEIS estaciones, dejando una fuera (§5.7)
.venv/bin/python nieve.py --multiestacion

# radiación prevista contra la medida: azimut, transparencia y nubes (§5.10)
.venv/bin/python -m medicion.radiacion
# transformación de la nieve: balance de energía contra el invierno (§5.11)
.venv/bin/python -m medicion.transformacion_nieve
# consenso fuera de muestra con el archivo de verificación (§5.12)
.venv/bin/python -m medicion.mezcla_pesos

# pruebas
.venv/bin/python -m unittest discover -s tests
node --test tests/balance.test.mjs
```

## 8. Lo que falta de esta fase

- **Altitudes de Formigal y Grandvalira.** Hacen falta MDT para el Pirineo
  aragonés y para Andorra. El español lo cubre el IGN; Andorra no.
- **Pesos de mezcla sin ajustar, y hacen falta.** §5.5 mide que la media
  simple de GFS e ICON-EU empeora respecto a ICON-EU solo, porque sus errores
  correlacionan 0,76. Ajustar pesos exige acumular pasadas de ICON-EU: el DWD
  no guarda histórico, así que esto no se puede adelantar, sólo esperar. Con
  28 casos cualquier peso sería sobreajuste. **Desde el 2026-10-15 la espera
  es automática**: hasta entonces cada actualización tiraba la base al acabar
  y no se acumulaba nada. Ahora cada una archiva los valores crudos de los
  tres modelos en los termómetros de la XEMA (rama `verificacion`) y
  `medicion/verificacion_consenso.py` mide cada modelo, la mediana COTA y la
  media simple en los mismos casos, por plazo y por acuerdo entre modelos.
  Por debajo de 30 días el resultado va rotulado como señal.
- ~~El perfil del IFS está implementado pero NO verificado.~~ **VERIFICADO el
  2026-10-14**, en cuanto cedió el 429 del ECMWF. Pasada 06Z, paso 0, los tres
  puntos que había que comprobar:

  | | esperado | medido |
  |---|---|---|
  | `altitud_modelo_m` | 1.300–1.900 m, no 18.000 | **1.939 m** |
  | perfil 925/850/700 hPa | tres valores DISTINTOS | **16,82 / 12,13 / 5,50 °C** |
  | gradiente resultante | dentro del rango físico | **−4,12 °C/km** |

  Es decir: la conversión de geopotencial a metros leyendo las unidades del
  GRIB funciona, y la colisión de `shortName` que habría dado tres `t` iguales
  está resuelta. Coste medido: **7,54 MB el paso completo** con superficie,
  perfil y orografía. Los tres modelos ya descienden.

- **El coste del IFS no baja.** Sus campos son globales y no hay recorte por
  área, al revés que el filtro de NOMADS, donde el recorte del Pirineo con
  todo el perfil cabe en 0,02 MB por pasada. Si el presupuesto de red
  importa, el GFS sale 1.000 veces más barato para lo mismo.
- **Viento, nubosidad y precipitación por cota.** Sin metodología respaldada,
  no se tocan.
- **El descenso sigue sin validarse CONTRA EL MODELO en inversión.** Ya está
  medido cuánta inversión hay y qué le hace a la hipótesis lineal (§5.2:
  8,0 % de los instantes, 13,8 % en diciembre, y la recta se degrada un 28 %
  sin romperse). Lo que falta es comparar la previsión descendida contra la
  observación en esos instantes, y eso exige datos de modelo de invierno:
  NOMADS conserva nueve días, así que **no se puede hacer hasta diciembre**.
  Entonces hay que repetir `validacion_descenso.py` y comprobar si el suelo
  extrapolado de 2,0 °C/km se sostiene.
- **Una sola temporada con punto de media montaña.** §5.3 ya mide el techo del
  método (1,26 °C), pero con los 7.276 instantes de 2025-26, que fue un
  invierno de muy poca inversión (2,2 % frente al 8,0 % de las cinco). Hay que
  repetirlo al cerrar 2026-27: el sesgo al predecir la media montaña se
  duplica en inversión, así que un invierno normal daría peor, no mejor.
- **Sigue sin haber NADA entre 1.029 y 1.691 m.** Comprobado en el catálogo
  completo de la XEMA (245 estaciones): en el entorno de Baqueira no existe
  ninguna estación entre esas dos cotas, ni entre 1.691 y 2.226 m. Para medir
  una inversión de valle por debajo de 1.400 m habría que salir de la XEMA
  (red del Conselh Generau d'Aran, o sensores de la propia estación), y
  ninguna de las dos es fuente abierta hoy.
- **El frontend sigue sin enchufar al Weather Engine, y hoy es lo correcto.**
  §5.4 mide que la mezcla de seis modelos de Open-Meteo (1,30 °C) bate a COTA
  con un solo modelo (1,66 °C), así que sustituirla ahora empeoraría el
  producto. Primero hay que mezclar modelos en el Engine; el descenso ya está
  demostrado mejor (1,66 contra 2,19 con el mismo GFS).
- **Vielha (CU, 1.002 m) está DESMANTELADA** según el catálogo. Se mantiene
  declarada en `obs_xema.ESTACIONES` con ese estado para que nadie la vuelva a
  añadir dentro de un año y pierda un día averiguando por qué no devuelve
  nada.
- **Sesgo frío del GFS de −0,9 °C**, medido y documentado (§5.1), **no
  corregido**. Una calibración necesita una temporada de datos y verificación
  fuera de muestra, no nueve días.
- **AROME a 1,5 km** haría innecesaria buena parte de este descenso, pero su
  descarga está bloqueada por un fallo del gateway de Météo-France.
