# El parte de Baqueira (D-05)

Preparado el 27-28 de octubre de 2026 y **sin conectar**: falta la autorización
de la estación. Todo lo de este documento ya está hecho y probado; el día que
llegue la autorización se activa con los pasos de «El día de la autorización».

Para verlo antes: **`/?demo=parte`** y **`/plan.html?demo=parte`**. Es un parte
inventado sobre el inventario real de OSM, rotulado «Demo» en todas partes.

## Mientras tanto, el resumen de ATUDEM (2026-12-14)

Sin el parte de la estación, Baqueira enseña el resumen que publica ATUDEM
(abierta o cerrada, remontes, pistas y km, espesor, tipo de nieve) en «La
estación hoy» y en el plan del día: `cota/parte_atudem.py`,
`web/datos/parte_atudem.json`. Javier decidió publicarlo sin la autorización
de ATUDEM (docs/AUTORIZACIONES.md). No da nada por pista ni por sensor: eso
sigue esperando a Baqueira. Con el parte de Baqueira vigente, manda el suyo
(`main.js → pintaHoy`).

### Leído al momento (2026-12-21)

Javier avisó de que COTA no coincidía con la web de Baqueira. Comparado ese
día, con la estación abierta:

| | Hora | Remontes | Pistas | Km |
|---|---|---|---|---|
| Web de Baqueira | 16:35 | 21/36 | 54/133 | 78/175 |
| ATUDEM | 16:30 | 21/36 | 54/122 | 78/171 |
| COTA, publicado | 12:30 | 18/36 | 49/122 | 74/171 |

ATUDEM y la estación decían lo mismo en lo abierto; el atrasado era COTA, que
sólo leía ATUDEM con cada previsión. Desde entonces la portada lo pide también
al momento a `web/api/parte-atudem.mjs` (función de Vercel) y se queda con el
más reciente (`parte.js → parteAlDia`). Si falla, queda el del fichero. Los totales sí
difieren (122 y 133 pistas, 171 y 175 km): son los que declara cada una. El
espesor de Baqueira en ATUDEM es «0/0» con la estación abierta, y no se enseña.
El plan del día también, desde el 2026-12-27.

**La hora de ATUDEM no es la del parte** (comprobado el 2026-12-21).
«Última actualización» es un rótulo único para toda la página, que ATUDEM
rehace varias veces al día, casi siempre en punto o a y media:

| Leída (Madrid) | Su rótulo | Qué cambió en la tabla |
|---|---|---|
| 19:18 | 19:00 | |
| 19:44 | 19:30 | en Baqueira, nada |
| 20:03 | 20:00 | nada, en ninguna de las 31 estaciones |
| 22-dic, 10:39 | 10:30 | |
| 22-dic, 12:00 | 11:59 | |

Con las estaciones ya cerradas la hora avanza y los datos no.

Por eso `parte_atudem.json` y la función llevan `hora_propia: false` y la web
enseña la hora a la que COTA lo consultó («consultado a las 19:44. ATUDEM no
indica a qué hora envió su parte la estación»), en «La estación hoy», la nieve
acumulada y el aviso de estación cerrada del plan (`parte.js → horaDelParte,
cuandoParte`; `cota/parte_aramon.py → _cuando`). `emitido` sigue en el fichero
para saber de qué día es el parte y cuál de dos lecturas es la más reciente.
El parte de Aramón (Formigal y Cerler) sí trae su hora, «Emitido a las…», y se
enseña igual que antes.

La función sólo existe en Vercel; con el servidor local da 404 y se ve el
fichero. Prueba: `node --test tests/parte_vivo.test.mjs`.

El filtro de robots de baqueira.es no se salta: sus JSON piden autorización.

### Nunca más de 5 minutos (2026-12-27)

Javier: «no pueden pasar más de 5 minutos». Cómo se cumple:

- Vercel guarda cada lectura **3 min** (`parte-atudem.mjs → GUARDA_S`) y la web
  pregunta **cada minuto** con la página a la vista y al volver a ella
  (`parte.js → vigilaParte`): 4 min y lo que tarde la fuente. Si la fuente
  falla, se reintenta al minuto y queda la última lectura, con su hora.
- Formigal y Cerler tienen su función, `web/api/parte-aramon.mjs`, con el mismo
  lector que `cota/parte_aramon.py` (los compara
  `tests/parte_aramon_vivo.test.mjs`).
- Son 5 minutos desde que COTA lee la fuente. Lo que tarde la estación en
  avisar a ATUDEM, o Aramón en rehacer su parte, no depende de COTA.
- Al abrir se ve un momento el parte del fichero, hasta que contesta la función.
- Sin visitas no se lee nada: la primera visita provoca la lectura.
- Grandvalira no entra: su fuente sigue PENDIENTE. La nieve acumulada de la
  previsión tampoco: sale de `prevision.json`, con cada previsión.

**Por qué no GitHub Actions**, aunque el repositorio sea público y los minutos
gratis: su cron arranca de 2 a 5 h tarde (`docs/PUNTUALIDAD.md`), y cada
lectura tendría que publicar la web entera, 288 veces al día.

### Cómo presenta el parte la estación, abierta (2026-12-21)

Mirado en su web como visitante. Vocabulario que faltaba por confirmar:
viento «Calm» y «Light»; visibilidad «GOOD» (cuatro puntos) y «VARIABLE»;
relieve «VARIABLE» y «BAD»; nieve «Fresh». `_GRADO` (`cota/parte.py`) no tiene
`variable` ni `bad`: hay que añadirlos el día que se conecte. Espesor y nieve
nueva van por sector (Baqueira 30 y 40 cm, Beret 30 y 40, Baciver 60 y 50,
Bonaigua 50 y 45): la nieve nueva supera al espesor, así que no miden lo mismo
y hay que preguntarlo. El inventario es de 133 pistas (eran 132 en octubre).

## Visto el 14 de noviembre de 2026

La web de la estación ya enseña el parte de pretemporada («Estado de la
estación», actualizado el 05/11/2026 16:06): por sector, temperatura,
**Parte de viento** (viento en cinco puntos y palabra, dirección,
visibilidad en cinco puntos) y **Parte de nieve** (tipo, espesor, nieve
nueva y **relieve** en cinco puntos: cómo se distingue el terreno), y debajo
cada pista con dos columnas, **Estado** y **Pisada**. Baqueira tiene dos
sensores, «1800» y «2500» (`meteo/sensor/ca2f6b00-db4e-11ec-8ebf-854f0aeacadc`,
que su web carga al pulsar «2500»).

COTA lo replica desde ese día: `cota/parte.py → sensores` devuelve una lista
por sector (`sensores`, el primero en `sensor`), con `relieve`, y cuenta las
pistas `pisadas` entre las abiertas; `ui.js → parteSector` pinta «Según la
estación» con la misma división (viento y nieve en dos columnas, puntos
junto a la palabra, un bloque por sensor) y `inventarioParte` lleva las
columnas Pisada y Estado; «La estación hoy» añade los kilómetros pisados.
Se ve con `?demo=parte`.

Comprobado desde este Mac el mismo día:

- Los JSON responden **200 a un navegador** y **403 a cualquier otro
  `User-Agent`** (el de COTA, `python-urllib`, vacío). Es un filtro de
  robots, no un bloqueo por IP: el 403 del 27 de octubre era esto.
- Sin cabeceras CORS: el navegador tampoco puede leerlos desde el dominio de
  COTA (`PARTE_DIRECTO` sigue en null).
- Los cinco sensores dan la misma `last_update` (1793891160, 05/11 16:06) y
  Bonaigua sigue con −6.388,8 °C y 255 % de humedad en el aparato.
- Lo único que ha enseñado la estación en visibilidad y relieve es «TOTAL»;
  los demás escalones de `_GRADO` (buena, media, escasa, nula) son
  suposiciones y hay que confirmarlos con ella.

El candado (`cota/registro.py → baqueira_parte`, PENDIENTE) no cambia: sigue
faltando la autorización.

**2026-11-16**: el bloque de pistas y remontes del sector se cuenta ya como
en su página: cuatro contadores («Pistas 3/42», «Remontes 1/13», «Accesos»,
«Parkings») que despliegan su lista, y cada pista con la marca de dificultad
(círculo verde, cuadrado azul, rombo rojo y negro) y dos columnas, Estado y
Pisada, con visto bueno o aspa (`ui.js → inventario`, que sustituye a
`inventarioParte` e `inventarioSector`). Sin parte la forma es la misma y las
marcas dicen «sin datos». Mirado en su web como visitante, sin leer sus JSON.

## Por qué no está conectado

- El aviso legal de baqueira.es (§5) dice que el acceso gratuito no da
  licencia para reproducir ni distribuir sus contenidos, y protege sus bases
  de datos. Sin autorización expresa no se publica nada.
- Fuera de su web, los JSON responden **403** (comprobado el 2026-10-27 desde
  este Mac) a lo que no se presenta como navegador.
- Mientras tanto, `cota/registro.py → baqueira_parte` está **pendiente**,
  `pipeline/parte.py` no hace ninguna petición y escribe
  `web/datos/parte.json` con `"estado": "pendiente_autorizacion"`. La web
  dice «sin datos» y el plan supone todo abierto, como antes.

## Qué publica la estación

Leído en su web el 2026-10-27, como visitante (página «Estado de la estación»):

| Ruta (`https://www.baqueira.es/bb-content/headless/…`) | Qué trae |
|---|---|
| `spotlio/summary` | Totales: km (abiertos/total), km pisados, pistas, remontes, accesos, aparcamientos |
| `spotlio/Baqueira`, `Beret`, `Baciver`, `Bonaigua` | Cada pista, remonte, acceso y aparcamiento: `id`, `name`, `status` (`open`/`close`), `subtype` (dificultad o tipo), `tread` (pisado), `chains` (cadenas), `free` |
| `meteo/sensor/<uuid>` | Un sensor por zona: lecturas del aparato (temperatura, humedad, viento, luz, lluvia…), lo que enseña su web (`spotlio_temperature`, `spotlio_wind_dir`, `spotlio_humidity`), viento en palabras, visibilidad, tipo de nieve, espesor, nieve base, nieve nueva, riesgo de aludes y `last_update` |

Inventario: 132 pistas, 36 remontes, 5 accesos y 7 aparcamientos.

### Lo que se vio en los sensores (27-10-2026, 23:35)

- **Bonaigua** daba −6.388,8 °C y 255 % de humedad: códigos de error del aparato.
- **«Baqueira 1800» y «Beret»** daban exactamente las mismas lecturas en todo: o
  es el mismo aparato o una copia.
- Cielo «soleado» a medianoche, nieve «fresca» con 0 cm, riesgo de aludes 0:
  valores por defecto, no medidas.
- Los cuatro llevan la misma hora: es la de la sincronización, no la de la medida.
- Lo que su web enseña (7°, 7°, 3°, 4°) son los campos `spotlio_*`, no las
  lecturas del aparato. **No sabemos de dónde salen.**

Por eso `cota/parte.py → sensores` publica sólo los campos que la estación
enseña, filtra lo que está fuera de rango, marca los sensores gemelos y los
deja **fuera de la verificación** (`apto_verificacion`).

## Cómo se cruza con el mapa

Cada pista y remonte del parte se busca en los trazados de OSM
(`pistas_sol.json` y `panorama.json`) con `cota/parte.py → cruza_grupo`:

1. excepción manual (`datos_internos/cruce_parte.json`);
2. el mismo nombre (sin acentos ni signos), mejor en el mismo sector;
3. variante numerada: «Muntanyó 1» = «Muntanyó», «Muntanyó 2» = «Muntanyó BIS»;
4. números romanos: «TC Baqueira» = «TC Baqueira I» y «II»;
5. segunda pasada, una o dos letras de diferencia («Cabirol» / «Cabrirol»),
   sólo contra trazados libres, del mismo sector, con los mismos números y,
   en remontes, la misma sigla. Sin esas condiciones «Lebre 2» acababa en
   «Lebre» y el TCD Cap del Port en el TS Cap del Port.

Medido con el inventario del 27-10-2026:

| | Cruzados | Sin trazado / sin cruzar |
|---|---|---|
| Remontes | 34 de 36 | TCD Cap del Port (no está en OSM) · TQ Fernández Ochoa y TQ Pla de Beret, por confirmar |
| Pistas | 101 de 132 | 31: casi todas no están en OSM (2200, Blanqueta, Bosque, Glacièr, Pastors, Marmòtes, Esmeligàs, Funpark…) |

Lo que no se cruza sale en la lista del panel con su estado y «sin trazado en
el mapa», cuenta en los totales y no se dibuja ni entra en el plan. Lo dudoso
está en `cruce_parte.json → por_confirmar` y **no se aplica** hasta que alguien
lo compruebe en el plano de la estación.

## Qué cambia en la web

| Sitio | Sin parte (hoy) | Con parte vigente |
|---|---|---|
| Resúmenes del hero y rejilla del teléfono | Como siempre | Estado del sector (símbolo + palabra) y remontes/pistas abiertos |
| Panel de sector · «Según la estación» | Fila «Nieve» con estado estimado o «sin dato» | Un bloque por sensor (Baqueira: 1800 y 2500) con temperatura, «Parte de viento» (viento, dirección, visibilidad) y «Parte de nieve» (tipo, nieve acumulada, nieve nueva, relieve), escalas de cinco puntos junto a la palabra, riesgo de aludes, rotulado «Parte» y con la hora |
| Panel de sector · pistas y remontes | Inventario de OSM, «Apertura: sin datos» | Inventario de la estación en columnas Pisada y Estado, dificultad oficial, cadenas; cifras de remontes, pistas y pisadas |
| «El día» | — | «La estación hoy»: km esquiables y pisados, remontes, pistas, accesos (cadenas), aparcamientos y hora del parte |
| «El día» · nieve | Sensor de Bonaigua (XEMA) | Si la estación tiene pistas abiertas, no se dice «sin nieve» aunque el sensor natural marque poca |
| Mini mundo | Vehículos quietos | Se mueven los de los remontes abiertos (libro §15) |
| Plan del día (su día) | Supone todo abierto | Sin remontes ni tramos cerrados o en espera; aparcamiento cerrado rotulado; estación cerrada → «Simulado» |
| Plan del día (otros días) | Supone todo abierto | Igual, y lo dice |
| Crédito | «Apertura: sin parte oficial» | «Apertura: parte oficial de Baqueira Beret (HH:MM)» |

Estados del libro de marca, cap. 9: **Abierto** (`open`), **Cerrado**
(`close`), **En espera** (`standby`, `delayed`, `forecast`…: el plan no cuenta
con ellos) y **Sin datos** (lo que no se reconoce, que se guarda tal cual en
`estado_fuente`). Siempre con el icono `i-status-*` del libro además del color.

### La apertura caduca

Un parte de hace más de **90 minutos** (`parte.js → VIGENCIA_MIN`) ya no dice qué
está abierto: se enseña el inventario con «sin datos · último parte HH:MM».
La nieve del parte vale el mismo día.

Esto importa porque la actualización corre cuatro veces al día (05:10, 11:40,
17:10 y 23:10 UTC): la de la mañana es antes de que abran los remontes, así que
**con sólo `parte.json` la apertura estará casi siempre caducada en horario de
esquí**. Para tenerla al día hay dos caminos, a decidir con la estación:

1. **En directo desde el navegador** (lo mejor y gratis): que la estación abra
   CORS para el dominio de COTA. Se pone su base en `parte.js → PARTE_DIRECTO`
   y la web superpone el estado de cada elemento, por su `id`, cada 5 min
   (`superpone`). El inventario y el cruce siguen saliendo de `parte.json`.
2. **Un trabajo frecuente** en GitHub Actions (cada 20–30 min de 8 a 17 h en
   temporada) que sólo corra `pipeline.parte` y publique. Cuesta minutos de
   Actions: hoy se gastan ~1.300 de 2.000 al mes; cada 30 min serían ~20
   ejecuciones al día y no caben sin plan de pago o repositorio público.

## El día de la autorización

1. Guardar la autorización (correo o documento) y anotar sus condiciones.
2. `cota/registro.py → baqueira_parte`: `estado=APROBADA`, la autorización en
   `evidencia`, las condiciones en `atribucion_requerida` y `redistribucion`,
   la vía de acceso en `autenticacion`.
3. Vía de acceso:
   - con **clave o cabecera**: añadirla en `pipeline/parte.py → descarga`
     (secreto en `.env` y en el repositorio, nunca en el código);
   - con **IP permitida**: GitHub Actions no tiene IP fija; habría que pedir
     el fichero de otra forma;
   - con **CORS para el dominio**: `parte.js → PARTE_DIRECTO`;
   - sin vía propia: pedir los JSON con el `User-Agent` de un navegador en
     `pipeline/parte.py → descarga` (es lo que hoy separa el 200 del 403).
4. Correr `.venv/bin/python -m pipeline.parte` y mirar el resumen del cruce;
   revisar `cruce_parte.json → por_confirmar` con el plano y pasar a
   `pistas`/`remontes` lo confirmado.
5. `tests/test_parte.py → test_hoy_la_fuente_sigue_pendiente` falla a
   propósito: borrarlo en el mismo commit que aprueba la fuente.
6. Comprobar en `/` y `/plan.html` (sin `?demo`) con el parte real.

## Qué pedirle a Baqueira

- Autorización para leer el parte (apertura, sensores) y mostrarlo en COTA con
  su cita, y para **archivarlo** en privado para verificar el modelo.
- Si la dan, una **vía de acceso** propia: CORS para el dominio, una clave o
  un fichero.
- **Dónde está cada sensor** (coordenadas y altitud) y qué son los campos
  `spotlio_*` frente a las lecturas del aparato. Sin eso no se puede verificar
  el modelo contra ellos.
- Los valores posibles de `status`, `snowType`, `wind_intensity` y `visibility`.
- Si los sensores de Bonaigua (código de error) y Baqueira 1800/Beret (lecturas
  idénticas) funcionan.

## Verificación con los sensores

Con la fuente aprobada, cada actualización archiva la respuesta cruda en la rama
`verificacion` (`verificacion/baqueira/AAAA/MM/…json.gz`, `pipeline.parte
--archiva`). Para medir el modelo contra ellos falta la posición y la altitud
de cada sensor: entonces se añaden como puntos en `cota/estaciones.py`, igual
que los termómetros de la XEMA, y `medicion/verificacion_consenso.py` los mide
sólo si `apto_verificacion` es cierto.

## Decisión pendiente que abre el parte

**¿Dificultad oficial en el plan?** La dificultad de OSM es incoherente en
Baqueira: «Dera Reina 1» y «Dera Reina 2» son azules las dos para la estación
y en OSM una es `easy` y otra `intermediate`; «Lebre» (azul) está como
`intermediate`. El parte trae la dificultad oficial de cada pista. Hoy el panel
la enseña, pero el plan sigue usando la de OSM para decidir por dónde baja cada
nivel. Usar la oficial cambia los planes: es decisión de Javier.

OSM usa en Europa la escala europea (`easy` = azul, `intermediate` = roja,
`advanced` = negra, `expert` = doble negra): desde el 2026-10-28 `cota/parte.py`
traduce la dificultad oficial a esa escala (antes, verde → `easy`), y el plan y
el panel la pintan con ese color.

## Formigal-Panticosa (Aramón)

Preparado y conectado el 28 de noviembre de 2026
(`cota/registro.py → aramon_parte`, APROBADA por Javier ese día). Formigal no tiene sensor de
nieve abierto (el SAIH Ebro sigue pendiente), pero la estación publica su
parte en https://www.aramon.com/formigal-panticosa/partes/parteNieve.

Comprobado ese día:

- HTML servido por la propia página, sin JSON detrás. Responde 200 a
  cualquier `User-Agent`; `robots.txt` dice `User-agent: *` y `Allow: /`.
- El aviso legal y la información legal de aramon.com no dicen nada sobre
  reproducir sus datos; los términos de uso que enlaza el pie dan 404.
  Javier la aprobó a la vista de eso. Si Aramón pide otra cosa
  (info@aramon.com), se vuelve a PENDIENTE: la web enseña otra vez «Sin
  sensor de nieve abierto» con el enlace al parte.
- Con la estación cerrada, la página trae la hora de emisión («Emitido a las
  13:32 h del 26 de noviembre de 2026»), la etiqueta «Estación cerrada» y la
  franja «Live»: remontes, km y pistas vacíos, temperatura «6,0» y espesor
  «0/0» (mínimo/máximo). Recorte en `tests/fixtures/aramon_parte_cerrada.html`.
- La página con la estación abierta no se ha visto: la web se rehízo en
  noviembre de 2026 y el archivo de Internet no guarda ningún parte de
  temporada. La apertura está anunciada para el 5 de diciembre.

Cómo va:

- `cota/parte_aramon.py`: del HTML al parte (`lee`, `normaliza`) y del parte
  a `nieve_suelo` (`origen: "parte"`). Cerrada, «sin datos» diciendo que está
  cerrada: el «0/0» de una estación cerrada no es una medida. Abierta, el
  máximo del parte como `cm` y el estado con los umbrales de siempre (10 y
  30 cm); un parte de más de 30 h, «sin datos».
- `pipeline/parte_aramon.py` (en `actualiza.sh`, antes de exportar Formigal):
  con la fuente pendiente no pide nada y escribe
  `web/datos/formigal-panticosa/parte.json` con `pendiente_autorizacion`.
  Aprobada, guarda el HTML crudo en `cache/parte_aramon/ultimo.html`.
- `export_prevision.py → nieve_formigal`: aprobada y con parte, `nieve_suelo`
  sale del parte; si no, «sin datos» con `parte_url`.
- La web (`prevision.js`): pendiente, «Sin sensor de nieve abierto: el
  espesor lo da el parte de la estación» y «Ver el parte»; aprobada, la frase
  del parte con su hora y el mismo enlace. Comprobado en local con el parte
  cerrado de hoy y con uno abierto inventado (40/120 cm).

Pendiente: con el primer parte de temporada (5 de diciembre), mirar
`cache/parte_aramon/ultimo.html` (o la página) para leer también lo que
traiga por sector y por pista, y comprobar que la etiqueta dice «abierta».

## Sierra Nevada (Cetursa)

Fuente `sierranevada_parte`, PENDIENTE y sin lector (`cota/registro.py`): el
aviso legal pide autorización escrita para reproducir o usar sus contenidos
y el robots.txt de su API sólo permite `/media/`. La web dice que no hay
sensor de nieve abierto y enlaza el parte:
https://sierranevada.es/es/invierno/la-estacion/en-directo/parte-nieve/

## Cerler (Aramón)

Desde el 2026-12-14 el lector de Formigal lee también el parte de Cerler,
que Aramón publica con la misma forma
(https://www.aramon.com/cerler/partes/parteNieve; fuente `aramon_parte`, ya
aprobada): `cota/parte_aramon.py → PAGINAS`, `pipeline.parte_aramon
--estacion cerler` → `web/datos/cerler/parte.json`. La nieve acumulada de
Cerler sale de ahí (el primer día, 25/30 cm, emitido a las 08:09).

Al hacerlo salió un fallo del lector: con el bloque de etiquetas vacío (sin
«Estación abierta» ni «cerrada») el patrón seguía hasta el siguiente párrafo
de la página y tomaba «22 km» por el rótulo. Ahora no sale del bloque
(`_TAGS`) y el rótulo queda vacío.

## Grandvalira y Astún-Candanchú

Sin lector. Los avisos legales de grandvalira.com y candanchu.com no
permiten reproducir sus contenidos sin autorización: fuentes
`grandvalira_parte` y `astuncandanchu_parte`, PENDIENTES
(`cota/registro.py`). La web dice que no hay sensor de nieve abierto y
enlaza el parte de cada una. El de Astún (astun.com) daba 404 el
2026-12-14; se enlaza el de Candanchú.

