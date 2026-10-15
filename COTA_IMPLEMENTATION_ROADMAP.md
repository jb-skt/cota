# COTA · Hoja de ruta de implementación

> **Actualización 2026-10-15.** La app de siete pantallas (`web/index.html`
> antigua, `app.js`, el visor 3D de MapLibre y sus teselas) y la portada
> `v2-relieve` se han retirado. La única página es la portada del mini mundo,
> ahora en `web/index.html`, y toda su meteorología sale del motor COTA
> (`export_prevision.py` → `prevision.json`). `meteo_cotas.py`,
> `meteo_rejilla.py`, `cotas.json` y `meteo_rejilla.json` ya no existen. Lo
> que este documento diga de ellos es historia.


**Fecha:** 14 de octubre de 2026
**Estado:** propuesta, no ejecutada.
**Estimaciones:** en días-persona, de un perfil que ya conozca este repositorio.
Son **estimaciones**, no compromisos.

Prioridades:

| | Significado |
|---|---|
| **P0** | Sin esto la plataforma no es publicable. Datos erróneos o caducados |
| **P1** | Necesario para el producto que se describe |
| **P2** | Valioso, pero puede esperar |

---

## Fase 0 · Diagnóstico ✅ COMPLETADA

Esta auditoría. Entregables: `COTA_AUDIT.md`, `COTA_EXISTING_FEATURES.md`,
`COTA_ARCHITECTURE.md`, este documento.

---

## Fase 1b · Registro de fuentes ✅ COMPLETADA (2026-10-14)

Faltaba y la fase 2 dependía de ella. Entregable: `cota/registro.py` con la
licencia de cada fuente, su estado y la **cita literal** del texto verificado.
ECMWF (CC-BY-4.0) y NOAA (dominio público) **aprobadas**; DWD, Météo-France y
AEMET **pendientes**; Open-Meteo degradado a sólo desarrollo; SnowSure
rechazada. El orquestador se niega a ingerir de una fuente no aprobada.

---

## Fase 2 · COTA Weather Engine ✅ PRIMERA VERSIÓN (2026-10-14)

Ver `COTA_WEATHER_ENGINE.md`. Conectores ECMWF IFS y NOAA GFS sobre GRIB2 real,
normalización al contrato común, persistencia idempotente en SQLite, API HTTP y
44 pruebas. Datos reales ingeridos para las tres estaciones piloto.

**Pendiente dentro de esta fase:** planificación automática (tarea 2.2) y
migrar el pipeline anterior, que sigue en Open-Meteo.

---

## Fase 1 · Verdad de los datos (P0)

**Objetivo:** que nada de lo que se muestre sea falso, caduco o esté mal
fechado. Antes de añadir funcionalidad.

| # | Tarea | Prio | Dep. | Esf. |
|---|---|---|---|---|
| 1.1 | **Corregir la zona horaria del pipeline (D1).** Todo UTC internamente; conversión sólo al presentar | P0 | — | 1 d |
| 1.2 | ~~Recalibrar el modelo de nieve~~ **HECHO 2026-10-14, con resultado negativo.** R-1.2 se cumplió: los factores que daban r = 0,815 en una estación dan **r = 0,387** sobre seis. Y r ≈ 0,39 con CUALQUIER juego de factores, porque el espesor de nieve no es la fusión. Ver COTA_MOUNTAIN_MODEL.md §5.7 | P0 | 1.1 | hecho |
| 1.3 | ~~**Marcar las horas con sufijo de zona** en `cotas.json` y arreglar el parseo del navegador (D2)~~ **Hecho 2026-10-15**: `prevision.json` lleva `horas` locales y `horas_utc`, y el navegador convierte con `instanteDe()` sin depender de su zona | P0 | 1.1 | 0,5 d |
| 1.4 | ~~`generado_en` en todos los artefactos~~ **HECHO 2026-10-14.** Diez artefactos no lo llevaban y otros siete lo daban en hora local o con `+00:00`. Ahora todo `web/datos/` lo lleva en UTC con `Z`, y una prueba lo exige. Los que se podían rehacer en local se regeneraron y se comprobó que su contenido es **idéntico** salvo la marca (incluidas las 144 teselas y las 31 láminas, byte a byte); a los demás se les cambió sólo la forma, conservando el instante. Nunca se estampó la hora de hoy sobre un fichero viejo | P0 | — | hecho |
| 1.5 | ~~Escritura atómica~~ **HECHO 2026-10-14.** `escritura.py`: temporal en el MISMO directorio + `fsync` + `os.replace`. Aplicado a **41 escrituras en 25 scripts**, no 12. Una prueba revisa el código de todos y falla si alguno escribe directo; otra comprueba que el detector caza las cinco formas de escribir | P0 | — | hecho |
| 1.6 | **Reintentos con espera** en todos los clientes HTTP (D4) | P0 | — | 1 d |
| 1.7 | **Conectar `npm test`** y arreglar o retirar los 3 scripts de prueba antiguos (D11) | P0 | — | 0,5 d |
| 1.8 | **`requirements.txt`** con versiones fijadas (D12) | P0 | — | 0,25 d |
| 1.9 | ~~Sacar de `web/datos/` lo que sólo es entrada de build~~ **HECHO 2026-10-14.** `bosque`, `edificios`, `pesos_modelos` y `solar_zonas` pasan a `datos_internos/` (versionado, no publicado). Comprobado que el navegador no los pedía —mapa completo de lo que carga cada página— y que las láminas salen idénticas leyendo del sitio nuevo. Una prueba exige que todo JSON publicado lo pida alguna página | P1 | — | hecho |

**Criterios de aceptación**

- ✅ Ningún fichero de `web/datos/` sin `generado_en` con sufijo UTC.
  *(`tests/test_artefactos.py`)*
- ✅ Un fallo de red a mitad de `panorama.py` **no deja un JSON truncado**.
  *(probado con un fallo A MITAD de escribir, no antes de empezar)*
- `npm test` ejecuta `ver_mundo.js` y devuelve código distinto de 0 si falla.
- La posición solar del modelo de nieve coincide con `solar.py` dentro de 0,1°.
- ✅ La calibración recalculada se documenta con su nuevo r, **sin reutilizar
  la cifra anterior**. *(0,815 → 0,387; COTA_MOUNTAIN_MODEL.md §5.7)*

**Riesgos**

- *R-1.2:* recalibrar puede **empeorar** el r aparente, porque el ajuste actual
  absorbía el sesgo horario. Si pasa, hay que decirlo, no esconderlo.

**Esfuerzo: ~7,5 días**

---

## Fase 2 · Datos frescos (P0)

**Objetivo:** que la previsión se actualice sola. Hoy tiene 24–48 h.

| # | Tarea | Prio | Dep. | Esf. |
|---|---|---|---|---|
| 2.1 | **Orquestador del pipeline:** un comando que ejecute las etapas en orden y falle en bloque | P0 | 1.5 | 2 d |
| 2.2 | **Programación en GitHub Actions**: meteorología cada hora, nieve cada 6 h | P0 | 2.1 | 1 d |
| 2.3 | **Artefactos versionados + `indice.json`** (§3.1 de arquitectura) | P0 | 2.1 | 1,5 d |
| 2.4 | **Publicación automática a Vercel** tras una regeneración correcta | P0 | 2.3 | 0,5 d |
| 2.5 | **Caché con TTL** por origen (D5) | P1 | 2.1 | 1 d |
| 2.6 | **Aviso de dato caduco en la interfaz** si `generado_en` supera un umbral | P0 | 1.4 | 0,5 d |

**Criterios de aceptación**

- Una previsión de más de 3 h **se regenera sola**.
- Un fallo de origen deja la versión anterior publicada, **nunca un hueco**.
- La portada avisa cuando el dato pasa de 3 h.
- Verificable: parar el origen a propósito y comprobar que no se rompe.

**Riesgos**

- *R-2.1:* el pipeline completo (DEM + 31 láminas) **no cabe en una ejecución
  horaria**. Hay que separar lo que cambia por hora (meteorología) de lo que
  cambia por temporada (relieve). **Sin medir todavía cuánto tarda cada etapa.**
- *R-2.2:* cuota de Open-Meteo con ejecución horaria. **Sin verificar sus
  límites para uso automatizado.**

**Esfuerzo: ~6,5 días**

---

## Fase 3 · Una estación de verdad, entera (P1)

**Objetivo:** que las siete pantallas de Baqueira muestren datos reales. Hoy
seis de siete son sintéticas.

| # | Tarea | Prio | Dep. | Esf. |
|---|---|---|---|---|
| 3.1 | **Llevar las derivaciones de `meteo.js` al pipeline** y publicar el estado ya derivado | P1 | 1.1 | 2 d |
| 3.2 | **Conectar la pantalla 01 (Estación)** a `cotas.json` | P1 | 3.1 | 1,5 d |
| 3.3 | **Conectar la pantalla 02 (Por cotas)** a los 12 puntos reales | P1 | 3.1 | 1,5 d |
| 3.4 | **Conectar la pantalla 03 (Meteograma)** a las series reales | P1 | 3.1 | 2 d |
| 3.5 | **Retirar `weather()`** cuando ninguna pantalla dependa de ella | P1 | 3.2–3.4 | 0,5 d |
| 3.6 | **Exponer la fiabilidad entre modelos** como señal de confianza | P1 | 3.1 | 2 d |
| 3.7 | **Pruebas de las pantallas reconectadas**, al estilo de `ver_mundo.js` | P1 | 3.2–3.4 | 2 d |

**Criterios de aceptación**

- Buscar `Math.random`, `seed` o `baseSnow` en `web/` **no devuelve nada** fuera
  de los escenarios demo declarados.
- Cada cifra de las pantallas 01–03 es trazable a `cotas.json` y a su fuente.
- Las pruebas comprueban que **ficha y mapa dicen lo mismo**, como ya hace la
  portada.

**Riesgos**

- *R-3.4:* el meteograma asume 8 franjas de 2 h; `cotas.json` es horario.
  Rediseño de la serie, **no un simple cambio de origen**.
- *R-3.5:* la regla «no eliminar código» obliga a **archivar** `weather()`, no a
  borrarla.

**Esfuerzo: ~11,5 días**

---

## Fase 4 · Apertura de pistas y remontes (P1, bloqueada)

**Objetivo:** mostrar qué está abierto. Hoy no existe.

| # | Tarea | Prio | Dep. | Esf. |
|---|---|---|---|---|
| 4.1 | **Verificar condiciones de uso** del parte oficial de Baqueira | P1 | — | 0,5 d |
| 4.2 | **Contactar con la estación** para acceso autorizado | P1 | 4.1 | — |
| 4.3 | Adaptador de parte oficial, sustituible | P1 | 4.2 | 2 d |
| 4.4 | Estados abierto/cerrado/espera/sin datos en mapa y fichas | P1 | 4.3 | 1,5 d |

> **BLOQUEO B-01.** Sin autorización no hay funcionalidad. El adaptador ya está
> diseñado y declara `no_disponible`; **eso es lo correcto hasta que haya
> fuente**. No se debe rellenar con simulación.

**Criterios de aceptación**

- El estado procede de una fuente **nombrada y fechada**.
- «Sin datos» nunca se presenta como «cerrado».
- Una pista roja cerrada **sigue siendo roja** (libro de marca, cap. 10).

**Esfuerzo: ~4 días + tiempo de terceros**

---

## Fase 5 · Segunda estación (P1)

**Objetivo:** demostrar que la plataforma escala. Es lo que convierte el
comparador en algo real.

| # | Tarea | Prio | Dep. | Esf. |
|---|---|---|---|---|
| 5.1 | **Descriptor de estación** y parametrización del pipeline | P1 | 2.1 | 3 d |
| 5.2 | **Elegir la segunda estación** y verificar cobertura de MDT | P1 | 5.1 | 1 d |
| 5.3 | **Ajuste cartográfico** de la proyección | P1 | 5.2 | 2–4 d |
| 5.4 | **Generar sus artefactos** | P1 | 5.3 | 1 d |
| 5.5 | **Selector de estación** en el frontend | P1 | 5.4 | 2 d |
| 5.6 | **Comparador sobre datos reales** | P1 | 5.5 | 3 d |

**Criterios de aceptación**

- Añadir una estación es **un descriptor + una ejecución**, sin tocar código.
- El comparador compara a igual cota y franja horaria, con unidades iguales.
- Nunca se mezcla base de una estación con cima de otra.

**Riesgos**

- *R-5.3:* el ángulo de proyección se eligió a mano para Baqueira. **No sé si es
  automatizable**; de ahí el rango 2–4 d.
- *R-5.4:* **+14 MB de estáticos por estación.** A partir de ~5 estaciones hay
  que replantear el almacenamiento.

**Esfuerzo: ~12–14 días**

---

## Fase 6 · Datos de origen (P2)

**Objetivo:** depender de los organismos que producen los modelos, no de
reempaquetadores.

| # | Tarea | Prio | Dep. | Esf. |
|---|---|---|---|---|
| 6.1 | **Verificar licencias y cuotas** de AEMET OpenData y Météo-France | P2 | — | 1 d |
| 6.2 | Cliente AEMET OpenData | P2 | 6.1 | 3 d |
| 6.3 | Cliente AROME directo | P2 | 6.1 | 4 d |
| 6.4 | **Recalcular pesos** incluyendo las fuentes nuevas | P2 | 6.2, 6.3 | 2 d |
| 6.5 | Gestión de claves y `.env.example` | P2 | 6.2 | 0,5 d |

> **BLOQUEO B-02.** No he verificado los términos de AEMET ni de Météo-France.
> Hasta hacerlo, **no se puede estimar ni prometer** esta fase.

**Esfuerzo: ~10,5 días, sujeto a B-02**

---

## Fase 7 · Itinerarios (P2)

No se detalla: depende de las fases 3 a 5 y de datos de apertura (fase 4). Exige
un grafo de pistas y remontes con tiempos de subida, que **no existe hoy**.
Estimación muy gruesa: **15–25 días**.

---

## Decisiones pendientes de validación

| # | Decisión | Por qué importa | Quién decide |
|---|---|---|---|
| **D-01** | ¿Fuentes de origen o seguir con Open-Meteo? | Condiciona la fase 6 entera | Producto + legal |
| **D-02** | ¿Dónde corre el pipeline? | GitHub Actions, Vercel Cron o máquina propia | Técnico |
| **D-03** | ¿Cuántas estaciones y en qué plazo? | Decide si se parametriza antes o después | Producto |
| **D-04** | **Contorno blanco de las pistas** | El encargo lo da por acordado; el libro de marca pide gris de bajo contraste en el mini mundo. **Contradicción real** | Diseño |
| **D-05** | ¿Se negocia el parte oficial de Baqueira? | Sin él, la fase 4 no existe | Negocio |
| **D-06** | ¿Se acepta recalibrar el modelo de nieve? | Corregir D1 invalida la calibración actual | Producto |
| **D-07** | ¿Se corrige el sesgo frío de −0,9 °C del GFS? | **Medido** contra la XEMA el 2026-10-14 (637 casos). Quitarlo bajaría el MAE de 1,66 a 1,51 °C, pero fijar la constante con nueve días de octubre sería ajustar al ruido: hace falta una temporada, mes a mes, y verificación fuera de muestra | Producto + técnico |
| **D-08** | ¿Se persigue bajar del techo de 1,26 °C del método? | **Medido sin modelo** sobre 7.276 instantes: predecir un punto a 1.691 m desde las demás estaciones por altitud falla 1,26 °C, y el descenso ya consigue 1,66 °C CON el error del GFS incluido. Afinar el modelo puede ganar ~0,4 °C; bajar de 1,26 exige abandonar «sólo altitud» — modelo de 1,5 km (AROME, hoy bloqueado) u observación local. Son decisiones de coste, no de código | Producto |
| **D-10** | ¿Se acepta que la ventaja de COTA no es la precisión de la temperatura? | **Medido**: la mezcla de 6 modelos de Open-Meteo da 1,30 °C de MAE y el techo del método «sólo altitud» es 1,26 °C (§5.3-5.4). No hay un grado escondido. La ventaja tiene que ser licencia de producción, procedencia por dato e incertidumbre declarada — Open-Meteo es CC-BY no comercial y está como SOLO_DESARROLLO | Producto + negocio |
| **D-11** | ¿Se prioriza la mezcla de modelos sobre todo lo demás? | **Medido, y matizado**: mezclar 6 modelos con pesos ajustados vale 0,89 °C, pero la media simple de GFS e ICON-EU EMPEORA (1,86 frente a 1,65 de ICON-EU solo) porque sus errores correlacionan 0,76. La ganancia pide pesos medidos y miembros diversos, no promediar. Y los pesos necesitan acumular pasadas: el DWD no guarda histórico | Técnico |
| **D-12** | ¿Se pasa ICON-EU a modelo principal en lugar de GFS? | **Medido** sobre 28 instantes (primera señal, no validación): ICON-EU da 1,65 °C de MAE y GFS 2,21, y gana en 5 de 6 estaciones. Su orografía va de 1.954 a 2.306 m en los doce puntos de Baqueira, donde GFS da 1.865 para todos. Coste: 16 MB por paso sin recorte posible, frente a 0,02 MB de GFS. Es decisión de coste contra precisión | Producto + técnico |
| **D-14** | ¿Qué factores de fusión se adoptan? | **Medido**: r ≈ 0,39 con cualquiera, así que el espesor no permite elegirlos. Se han congelado en 0,150 / 0,00050 —los que la versión anterior usaba de hecho— para no recategorizar la estación: los umbrales de estado están en mm de equivalente de agua. El ajuste multiestación da mejor espesor pero con radiación CERO, físicamente falso. Validarlos pide SWE, que la XEMA no mide | Producto |
| **D-15** | ¿Se ajusta el gradiente sólo con niveles por encima del terreno del modelo? | **Hipótesis, sin medir**: 900 y 850 hPa caen por debajo de la orografía que los modelos dan a Baqueira (1.865–2.306 m), así que lo publicado ahí es extrapolación del postprocesado. Podría explicar el gradiente demasiado inclinado (−5,51 frente a −4,61 °C/km). Se decide repitiendo la validación con 850/775/700 | Técnico |
| **D-16** | ¿Qué se hace con las pantallas que aún enseñan datos de demostración? | Inicio, Cotas, Evolución, Comparar, Cuándo ir y Alertas salen de `weather()`, una serie sintética con «MODELO DEMO». Modelos y Mapas ya son reales. Es exactamente el riesgo R-06: la calidad visual tapa que el dato no está. Conectarlas al Weather Engine es la continuación natural | Producto |
| **D-13** | ¿Se busca un sensor de TIPO de precipitación? | **Intentado y fallido**: la XEMA no puede determinar la cota de nieve. Su detector por espesor pierde 30-70 % de las nevadas (a −9 °C sólo ve el 40 %) y ninguna de sus 68 variables mide tipo de precipitación, visibilidad ni nubosidad. El `cotaNieve = isocero − 200` del frontend queda sin confirmar. Hace falta disdrómetro, sensor de tiempo presente u observación de la estación | Negocio |
| **D-09** | ¿Se busca observación por debajo de 1.400 m? | En las 245 estaciones de la XEMA no hay NADA entre 1.029 y 1.691 m en el entorno, y Vielha (1.002 m) está desmantelada. Sin un termómetro ahí no se puede medir la inversión de valle, que es el 13,8 % de diciembre. Las alternativas (Conselh Generau d'Aran, sensores de la estación) no son fuente abierta | Negocio |

---

## Riesgos transversales

| # | Riesgo | Prob. | Impacto | Mitigación |
|---|---|---|---|---|
| **R-01** | Overpass caído (**ya ocurrió: 504 en los tres espejos**) | Alta | Medio | Caché agresiva, troceo por bbox, volcado propio |
| **R-02** | Licencias de origen incompatibles | Media | Alto | Verificar en 6.1 antes de desarrollar |
| **R-03** | Cuota de Open-Meteo con pipeline horario | Media | Alto | Medir consumo real en fase 2 |
| **R-04** | El peso por estación no escala | Alta | Medio | Revisar a partir de la tercera estación |
| **R-05** | Recalibrar empeora el r aparente | Media | Bajo | Publicarlo igualmente |
| **R-06** | La calidad visual oculta que los datos no están | **Alta** | **Alto** | Etiquetado estricto; fase 3 como prioridad |
| **R-07** | El libro de marca vive fuera del repositorio | Alta | Medio | Copiarlo a `docs/brand/` y versionarlo |

---

## Resumen de esfuerzo

| Fase | Prioridad | Esfuerzo | Bloqueos |
|---|---|---|---|
| 1 · Verdad de los datos | P0 | 7,5 d | — |
| 2 · Datos frescos | P0 | 6,5 d | — |
| 3 · Una estación entera | P1 | 11,5 d | — |
| 4 · Apertura | P1 | 4 d | **B-01** |
| 5 · Segunda estación | P1 | 12–14 d | — |
| 6 · Datos de origen | P2 | 10,5 d | **B-02** |
| 7 · Itinerarios | P2 | 15–25 d | Fases 3–5 |

**Hasta plataforma publicable con una estación real (fases 1–3): ~25,5 días.**

---

## Qué desarrollaría primero, y por qué

**Fase 1, sin dudarlo.** No porque sea lo más vistoso, sino porque **hoy el
sistema puede mostrar una hora solar equivocada y una previsión de hace dos
días**. Añadir estaciones o pantallas encima de eso multiplica el error.

El orden 1 → 2 → 3 responde a una idea sencilla: primero que lo que se muestra
sea **cierto**, luego que esté **fresco**, y sólo entonces que haya **más**.

La fase 4 va aparte porque **no depende de nosotros**: conviene lanzar el
contacto con Baqueira al principio, para que el tiempo de respuesta corra en
paralelo.
