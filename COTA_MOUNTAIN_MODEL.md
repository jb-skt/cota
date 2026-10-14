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
gradiente térmico, y la dispersión de los residuos da una incertidumbre que no
es inventada.

```
gradiente REAL (2026-10-14 00Z +12h, Pirineo): −6,69 °C/km  ±0,8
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
> incertidumbre ±0.80 °C»

## 5. Incertidumbre

Crece con el desnivel corregido, porque así es como funciona:

| Desnivel corregido | Incertidumbre |
|---|---|
| 50 m | ±0,04 °C |
| 400 m | ±0,3 °C |
| 1.200 m | ±1,0 °C |

Trasladar la temperatura 50 m es casi gratis. Trasladarla 1.100 m hasta una
cima acumula error de verdad, y la API lo dice.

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

# pruebas
.venv/bin/python -m unittest discover -s tests
```

## 8. Lo que falta de esta fase

- **Altitudes de Formigal y Grandvalira.** Hacen falta MDT para el Pirineo
  aragonés y para Andorra. El español lo cubre el IGN; Andorra no.
- **ECMWF IFS todavía no trae orografía ni perfil.** Sólo GFS. El descenso
  funciona hoy con un modelo de los dos.
- **Viento, nubosidad y precipitación por cota.** Sin metodología respaldada,
  no se tocan.
- **Validación contra observación.** El descenso es físicamente razonable,
  pero **no está verificado contra la XEMA**. Hasta hacerlo, no se puede
  afirmar que mejore la previsión, sólo que resuelve la degeneración de los
  doce puntos iguales.
- **AROME a 1,5 km** haría innecesaria buena parte de este descenso, pero su
  descarga está bloqueada por un fallo del gateway de Météo-France.
