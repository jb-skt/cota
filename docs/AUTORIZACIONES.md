# Autorizaciones pendientes: partes, webcams, sensores y boletín de aludes

Preparado el 2026-12-14. Javier pidió que COTA tenga «siempre información»
del parte de cada estación. Los lectores están escritos y probados, pero
tienen candado: no piden nada mientras su fuente siga PENDIENTE en
`cota/registro.py`. Los avisos legales de estas estaciones prohíben
reproducir sus contenidos sin permiso. Aquí está lo que hay que pedir, a
quién y qué se activa el día que contesten. Las cartas son borradores:
**no se ha enviado ninguna**.

## Dónde está cada una

| Estación | Parte | Lector | Webcams | Qué falta |
|---|---|---|---|---|
| Baqueira Beret | `baqueira_parte`, PENDIENTE | `cota/parte.py` (completo, por pista y remonte) | con imágenes (permiso de Baqueira) | la autorización del parte (docs/PARTE.md) |
| Formigal-Panticosa | `aramon_parte`, APROBADA | `cota/parte_aramon.py`, en marcha | enlazadas, sin imagen | permiso para las imágenes de las cámaras |
| Cerler | `aramon_parte`, APROBADA | `cota/parte_aramon.py`, en marcha | enlazadas, sin imagen | permiso para las imágenes de las cámaras |
| Grandvalira | `grandvalira_parte`, PENDIENTE | `cota/partes_estacion.py → lee_grandvalira`, probado, con candado | enlazadas, sin imagen | la autorización (parte e imágenes) |
| Astún-Candanchú | `astuncandanchu_parte`, PENDIENTE | Candanchú: `lee_candanchu`, probado, con candado. Astún: sin lector | enlazadas, sin imagen | las dos autorizaciones y, de Astún, por dónde leer su parte |
| Sierra Nevada | `sierranevada_parte`, PENDIENTE | sin lector | enlazadas, sin imagen | la autorización y por dónde leer el parte |
| Boletín de aludes (Tena, Benasque, Aragón) | `aludes_aragon`, **APROBADA sin autorización** (Javier, 2026-12-22) | `cota/boletin_aludes.py`, en marcha | — | la autorización de Aragón (carta abajo) |
| Todas las españolas (resumen) | `atudem_parte`, **APROBADA sin autorización** (Javier, 2026-12-14) | `cota/parte_atudem.py`, en marcha para Baqueira, Astún-Candanchú y Sierra Nevada | — | la autorización de ATUDEM (carta abajo) |

Por qué Astún y Sierra Nevada no tienen lector:

- **Astún**: su parte lo pinta en el navegador un widget que pide los datos a
  `xmlpartes.astun.com` con una clave de acceso escrita en su JavaScript. No
  es una página pública: sin permiso no se usa.
- **Sierra Nevada**: la página del parte llega vacía y el navegador pide los
  valores a `umb.sierranevada.es`, cuyo `robots.txt` lo prohíbe todo salvo
  `/media/`. No se lee saltándose el `robots.txt`.

## ATUDEM: publicado antes de tener el permiso

ATUDEM publica en https://www.atudem.es/20151009/Partes-nieve.aspx el parte
resumido que le manda cada estación española (abierta o cerrada, remontes,
pistas, km, espesor, tipo de nieve). Su aviso legal (§4) pide autorización
escrita para reproducirlo. **Javier decidió el 2026-12-14 publicarlo sin
esperar** («publica sin autorización»), como las webcams de Baqueira, y pedir
el permiso a la vez. Lo usan Baqueira, Astún-Candanchú y Sierra Nevada:
«La estación hoy», el plan del día y, en las dos últimas, la nieve
acumulada (`cota/parte_atudem.py`, `pipeline/parte_atudem.py`).

Si ATUDEM contesta que no, o pide otra cosa: `cota/registro.py →
atudem_parte` a PENDIENTE (deja de pedirse y cada parte_atudem.json dice
«pendiente»), y la web vuelve sola a como estaba. Si contesta que sí, se
pega su respuesta en `evidencia` y se anotan sus condiciones.

## Boletín de aludes del Pirineo aragonés

El boletín lo hacen juntos AEMET y el Gobierno de Aragón (`cota/registro.py →
aludes_aragon`, **APROBADA sin autorización**, D-30). Lector en
`cota/boletin_aludes.py` y `pipeline/boletin_aludes.py`. Lo que dice cada
aviso, leído el 2026-12-21:

- **AEMET**, en la página donde cuelga el boletín en PDF: autoriza el uso y la
  reproducción de la información citando a AEMET como autora.
- **aludes.aragon.es/aviso-legal**: §4, prohíbe reproducir los contenidos,
  «con fines comerciales o no», sin autorización escrita; §7, sólo admite
  enlaces a la portada. Por eso COTA enlaza la portada.
- **aludes.aragon.es/open-data**: dice que todos los datos del proyecto están
  disponibles gratuitamente y explica cómo descargarlos.

El PDF de AEMET no sirve para leer el grado de cada zona (están pintadas en
una imagen), y el fichero que sí sirve está en el servidor de Aragón. De ahí
la duda. **Javier decidió el 2026-12-22 activarlo ya** («Activar ya»), como
ATUDEM, y pedir el permiso a la vez (carta abajo, sin enviar todavía).

Si Aragón contesta que no, o pide otra cosa: `cota/registro.py →
aludes_aragon` a PENDIENTE. Deja de pedirse, aludes_aragon.json dice
«pendiente» y la web vuelve a enlazarlo y a decir que no lo lee. Si contesta
que sí, se pega su respuesta en `evidencia` y se anotan sus condiciones.

## El día que contesten que sí

1. Guardar la respuesta (el correo o el documento) y anotar sus condiciones:
   cómo citar, qué se puede enseñar, con qué frecuencia leer.
2. `cota/registro.py`: la fuente a `APROBADA`, con la autorización en
   `evidencia` y la cita en `atribucion_requerida`.
3. `web/mundo/datos.js`: `parteSimple: true` en la entrada de la estación.
   El plan del día ya lee el parte: si dice cerrada no propone plan, y si
   funciona algún remonte lo propone aunque el calendario no lo sepa
   (`web/mundo/ruta.js → estadoPorParte`).
4. Si el permiso alcanza a las webcams: `imagenes: true` y las URL de las
   imágenes en `web/mundo/webcams.js`, como en Baqueira.
5. `.venv/bin/python -m pipeline.partes_estacion --estacion <id>` una vez a
   mano, comparar con la web y, si cuadra, ya va solo en `actualiza.sh`.

Para Astún y Sierra Nevada hace falta además escribir el lector con lo que
digan (una API, un fichero o la propia web) y una página guardada en
`tests/fixtures/`, como los de `tests/test_partes_estacion.py`.

## Fuentes abiertas que se miraron

- **Météo-France, datos horarios** (data.gouv.fr, Licence Ouverte 2.0, al
  día cada mañana). Traen la altura de nieve (`NEIGETOT`) de sus nivosas.
  Las más cercanas, medidas el 2026-12-14: Soum Couy (2.142 m, a unos 25 km
  de Astún-Candanchú, en el lado francés, junto a La Pierre-Saint-Martin), Aston (1.781 m, a unos
  20 km de Grandvalira, en el Ariège) y Port d'Aula (2.140 m, a unos 15 km
  de Baqueira). La licencia lo permite, pero ninguna está dentro de una
  estación ni en su vertiente: Aston marcaba 0 cm el día que Grandvalira
  daba 5-50 cm. No se conectan como nieve acumulada de una estación: sería
  enseñar la nieve de otro sitio. Podrían servir de contraste de la
  previsión, midiendo antes su ruido.
- **AEMET OpenData** (APROBADA en el registro). Necesita una clave gratuita
  que no está en `.env`; sin ella no se puede ver qué estaciones de AEMET
  miden nieve cerca de cada estación. La clave la tiene que pedir Javier en
  https://opendata.aemet.es (pide un correo).
- **SAIH Ebro** (`saih_ebro`, PENDIENTE). Izas (2.080 m) y Bachimaña tienen
  señal de altura de nieve cerca de Formigal; falta el permiso escrito de la
  Confederación y medir el ruido de esas señales (registro, notas).
- **Météo-France AROME** (`meteofrance`): el token funciona pero la descarga
  falla en su servidor desde octubre (registro, notas).

## Cartas

Todas con el mismo esquema que la que se mandó a MeteoAran
(docs/METEOARAN.md), que contestó que sí. Falta confirmar la dirección de
cada estación: se pone la que da su web para prensa o comercial, no la de
protección de datos.

### Grandvalira

> **Asunto:** COTA y Grandvalira: permiso para leer vuestro estado de pistas
>
> Hola:
>
> Soy Javier García, de COTA (https://cotameteo.es), una web de meteorología
> de montaña para esquiadores. COTA da la previsión de Grandvalira por sector
> y por cota y propone un plan del día por pistas y remontes.
>
> Vuestro aviso legal pide autorización para reproducir los contenidos de la
> web, y por eso os escribimos antes de usar nada. Os pedimos permiso para:
>
> 1. Leer una vez cada pocas horas vuestra página de estado de pistas
>    (sectores abiertos, remontes, kilómetros y espesor de nieve) para que el
>    plan del día no proponga remontes cerrados.
> 2. Enseñar en COTA las imágenes de vuestras webcams, citándoos y enlazando
>    a vuestra web. Hoy sólo las enlazamos.
>
> Si preferís que lo leamos de otra forma (una API o un fichero), decidnos
> cuál. Citaremos Grandvalira donde salga el dato.
>
> Gracias,
> Javier

### Candanchú

> **Asunto:** COTA y Candanchú: permiso para leer vuestro parte
>
> Hola:
>
> Soy Javier García, de COTA (https://cotameteo.es), una web de meteorología
> de montaña para esquiadores. COTA da la previsión de Astún-Candanchú por
> sector y por cota y propone un plan del día por pistas y remontes.
>
> Hemos visto que publicáis el parte en `candanchu.com/data/estado.json` y que
> vuestro llms.txt invita a leerlo y citarlo, pero el aviso legal pide
> autorización escrita previa para reproducir, así que os lo pedimos:
>
> 1. Leer ese parte una vez cada pocas horas para saber si la estación está
>    abierta y qué sectores funcionan, y no proponer un plan con la estación
>    cerrada.
> 2. Enseñar las imágenes de vuestras webcams, citándoos y enlazando. Hoy
>    sólo las enlazamos.
>
> Citaremos Candanchú y la fecha del parte donde salga el dato.
>
> Gracias,
> Javier

### Astún

> **Asunto:** COTA y Astún: permiso para leer vuestro parte
>
> Hola:
>
> Soy Javier García, de COTA (https://cotameteo.es), una web de meteorología
> de montaña para esquiadores. COTA da la previsión de Astún-Candanchú por
> sector y por cota y propone un plan del día por pistas y remontes.
>
> Vuestras condiciones de uso piden permiso para reproducir los contenidos de
> la web. Os pedimos:
>
> 1. Permiso para leer vuestro parte de nieve una vez cada pocas horas, y que
>    nos digáis por dónde: hoy sólo lo vemos dentro del widget de la tienda.
> 2. Permiso para enseñar las imágenes de vuestras webcams, citándoos y
>    enlazando. Hoy sólo las enlazamos.
>
> Citaremos Astún y la fecha del parte donde salga el dato.
>
> Gracias,
> Javier

### Sierra Nevada (Cetursa, sierranevada@cetursa.es)

> **Asunto:** COTA y Sierra Nevada: permiso para leer el parte de nieve
>
> Hola:
>
> Soy Javier García, de COTA (https://cotameteo.es), una web de meteorología
> de montaña para esquiadores. COTA da la previsión de Sierra Nevada por zona
> y por cota y propone un plan del día por pistas y remontes.
>
> Vuestro aviso legal pide autorización previa por escrito para reproducir
> los contenidos de la web, y el robots.txt de umb.sierranevada.es no permite
> leer los datos del parte. Os pedimos:
>
> 1. Permiso para leer el parte de nieve (zonas y remontes abiertos, espesor)
>    una vez cada pocas horas, y que nos digáis por dónde.
> 2. Si es posible, la temperatura y el viento de Veleta, Borreguiles y
>    Pradollano, para medir el acierto de nuestra previsión.
> 3. Permiso para enseñar las imágenes de vuestras webcams, citándoos y
>    enlazando. Hoy sólo las enlazamos.
>
> Citaremos Sierra Nevada donde salga el dato.
>
> Gracias,
> Javier

### ATUDEM (presidencia@atudem.es)

La dirección es la que da su aviso legal para cuestiones de propiedad
intelectual. La carta dice que COTA ya lo enseña: es lo que hay desde el
2026-12-14.

> **Asunto:** COTA y ATUDEM: permiso para usar el parte de nieve
>
> Hola:
>
> Soy Javier García, de COTA (https://cotameteo.es), una web de meteorología
> de montaña para esquiadores. COTA da la previsión de cada estación por
> sector y por cota y propone un plan del día por sus pistas y remontes.
>
> Desde el 14 de diciembre, COTA enseña para Baqueira Beret, Astún-Candanchú
> y Sierra Nevada el resumen de vuestro parte de nieve: si la estación está
> abierta, remontes, pistas y kilómetros abiertos, espesor y tipo de nieve,
> con la hora del parte, citando a ATUDEM y enlazando a vuestra página. Lo
> leemos tres veces al día, con una sola petición cada vez.
>
> Hemos visto que vuestro aviso legal pide autorización escrita para
> reproducir los contenidos de la web, así que os la pedimos:
>
> 1. Permiso para leer el parte de nieve de vuestra web unas pocas veces al
>    día y enseñar ese resumen en COTA, citándoos y enlazando.
> 2. Si tenéis una forma mejor de leerlo (un fichero o una API), o la hora a
>    la que manda su parte cada estación, nos vendría muy bien.
>
> Si preferís que no lo usemos o que lo hagamos de otra manera, decídnoslo y
> lo cambiamos ese mismo día.
>
> Gracias,
> Javier

### Boletín de aludes (Gobierno de Aragón, bpa@aragon.es)

> **Asunto:** COTA y el boletín de aludes del Pirineo aragonés
>
> Hola:
>
> Soy Javier García, de COTA (https://cotameteo.es), una web de meteorología
> de montaña para esquiadores. En la sección de travesía del Valle de Tena,
> el Valle de Benasque y el Valle del Aragón enlazamos vuestro boletín de
> peligro de aludes.
>
> Os pedimos permiso para leer el fichero abierto que publicáis (CAAMLv6,
> ES-AR) unas cinco veces al día y enseñar, en cada montaña, el grado de su
> zona con la hora de emisión y la de validez, citando a AEMET y al Gobierno
> de Aragón y enlazando al boletín completo. Si el boletín ha caducado o no
> se puede leer, COTA lo dice y no enseña ningún grado.
>
> Vuestra página de datos abiertos dice que los datos están disponibles
> gratuitamente y el aviso legal pide autorización escrita: por eso os
> preguntamos. Si preferís otra forma de citaros o de leerlo, decídnoslo.
>
> Gracias,
> Javier

### Aramón (webcams de Formigal-Panticosa y Cerler)

> **Asunto:** COTA y Aramón: permiso para enseñar vuestras webcams
>
> Hola:
>
> Soy Javier García, de COTA (https://cotameteo.es), una web de meteorología
> de montaña para esquiadores. COTA da la previsión de Formigal y de Cerler
> por sector y por cota, y ya cita vuestro parte de nieve.
>
> Os pedimos permiso para enseñar en COTA las imágenes de las webcams de
> Formigal-Panticosa y de Cerler, citando Aramón y enlazando a vuestra web.
> Hoy sólo las enlazamos. Si preferís que usemos otra dirección de las
> imágenes o una frecuencia concreta, decídnoslo.
>
> Gracias,
> Javier
