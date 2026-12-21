# MeteoAran: la previsión local de la Val d'Aran (D-24)

Gente del valle le dijo a Javier el 2026-11-14 que COTA tiene que usar
MeteoAran «sí o sí» para saber lo que pasa en Baqueira. Este documento recoge
qué es, qué aportaría, por qué todavía no se lee y qué hay que pedirles.

## Qué es (visto el 2026-11-14)

- **Web**: https://www.meteoaran.com (meteoaran.cat y meteoaran.net no
  existen). App para iOS y Android. Según la App Store la publica **Maladeta
  Studio, S.L.**, de Vielha (calle Sant Martí, Aubert, 12; info@maladetastudio.com;
  973 673 412). El copyright de la app dice «Eth Puntet SL»; la web, sólo
  «MeteoAran». El Conselh Generau d'Aran figura como colaborador.
- **Previsión**: un texto escrito cada día para hoy y mañana: cielo,
  precipitación, **cota de nieve**, viento y mínima/máxima en Es Bòrdes y
  Casau. Tiene histórico (`/forecast/archive`). No dice qué modelos usa.
- **Mapa**: cuatro puntos, Vielha (970 m), Bagergue (1.420 m), Les (632 m) y
  Baqueira 1800. No se pudo ver qué valores enseña (el mapa no cargó).
- **Observaciones**: la página existe con los títulos Temperatura,
  Precipitación y Viento, pero estaba vacía.
- **Webcams**: Vielha (suyas) y otras de Projecte4Estacions y MeteoVallsdAneu.
- **Licencia**: ninguna. «© 2026 MeteoAran. Todos los derechos reservados.»
  Sin aviso legal ni condiciones de uso; «Sobre nosotros» daba error 500.
  Sin API pública: la web lee de una API interna sin documentar.

## Qué aportaría a COTA

1. **La cota de nieve.** Es lo más débil del motor: la XEMA no permite medirla
   (`COTA_MOUNTAIN_MODEL.md` §5.6) y COTA usa isocero − 200 m por
   convención. Un predictor local la escribe cada día. Con su histórico se
   podría medir cuánto se aparta la convención de COTA. El 14-nov-2026
   MeteoAran daba 2.200 m el sábado por la tarde y 2.100 el domingo; COTA,
   unos 2.380 y 2.200–2.300 m. Un caso no dice nada; un invierno, sí.
2. **Una segunda previsión elaborada** al lado de COTA en Modelos, como la de
   Meteocat, y su acierto medido igual.
3. **Observación a media altura**, si Bagergue (1.420 m) y Baqueira 1800 son
   estaciones que miden: hoy no hay ninguna abierta entre 1.029 y 1.691 m
   (D-09), que es donde COTA se equivoca más (inversión de valle).

## Lo que hay ahora en COTA (autorizada el 2026-11-14)

MeteoAran autorizó el uso el 2026-11-14 (lo comunicó Javier). **Falta
archivar el texto de su respuesta y sus condiciones** en
`cota/registro.py → meteoaran` (`evidencia`, `atribucion_requerida`,
`redistribucion`). Mientras, se aplica lo que pedía el correo de abajo: su
previsión tal cual, citada y enlazada, y guardada para medir.

- **Lectura**: `cota/meteoaran.py` convierte su página en datos (fecha de
  emisión, titular y, por día, el texto, la cota de nieve cuando la da en
  metros y las temperaturas de los pueblos, que cambian cada semana). Corta
  cada día por su encabezado: «Las maquetas de su web», abajo.
- **Conector**: `pipeline/meteoaran.py`, en `actualiza.sh` detrás de la
  previsión. Lee `/es/forecast` una vez por actualización (cuatro al día;
  `robots.txt` lo permite todo), le pone al lado la cota de nieve de COTA y
  escribe `web/datos/meteoaran.json`. Si su web falla, lo dice y la previsión
  de COTA sale igual.
- **Archivo**: `--archiva` en el workflow guarda cada previsión en
  `verificacion/meteoaran/AAAA/MM/AAAA-MM-DD.json.gz`. El histórico desde el
  16-oct-2026 se rellenó con `--historico 3`. Desde el 2026-12-21
  `--historico N` sólo añade lo que falta: lo archivado es lo que se leyó ese
  día y no se reescribe.
- **Medición**: `medicion/verificacion_meteoaran.py` en el workflow →
  `verificacion/resultado_meteoaran.json`, y el resumen en
  `web/datos/meteoaran.json → acuerdo`.
- **Web**: Modelos enseña su previsión entera, la tabla de la cota de nieve
  de MeteoAran y la de COTA, y cuánto se apartan de media.

### Las maquetas de su web

La previsión la escriben a mano en un editor y el HTML cambia sin avisar. Lo
visto hasta el 2026-12-21, todo con su prueba en `tests/test_meteoaran.py`:

| Desde | Qué cambia |
|---|---|
| octubre | cada día en un `<div>`, con el encabezado en negrita |
| noviembre | cada día en un `<p>`. El 15-nov, la negrita partida dentro de la fecha; el 16-nov, «Lunes 16», sin mes; el 21-nov, sin negrita |
| 8-dic | el `<br>` dentro de la negrita. El 7-dic, «Lunes 7 diciembre»; los días 12 y 14, con dos puntos detrás |
| 20-dic | `<main>` sólo trae un esqueleto de carga y la previsión llega después de `</main>`, en un `<div hidden>` que coloca el navegador; el titular, en `<h1>` (en el histórico sigue en `<h2>`) |

**Del 20 al 21 de diciembre no se leyó nada** por lo último: el lector
descartaba todo lo que venía detrás de `</main>`. Ahora no mira dónde está la
previsión, sino su fecha (`<div class="text-left">21/12/2026</div>`), y quita
los `<script>`, que la repiten. Vale como encabezado cualquier línea que sólo
diga un día.

También se perdían temperaturas cuando la negrita no iba justo en el nombre
del pueblo (del 30-nov al 2-dic, 17 y 19-dic): ahora se leen del texto sin
etiquetas.

**Cota de nieve.** Desde el 20-dic hay días que dicen «la cota» a secas
(«nevadas con la cota bajando de 1.300 a 1.100 m»). Se lee así sólo si ese día
no da ninguna «cota de nieve» con cifra; los días que ya la daban se leen
igual que antes.

**Días que faltan en el archivo**, los ocho en su histórico el 2026-12-21: 15,
16 y 21 de noviembre; 7, 12, 14, 20 y 21 de diciembre. Se recuperan con la
rama `verificacion` montada, desde la raíz:

```bash
.venv/bin/python -m pipeline.meteoaran --historico 4
```

Lee cuatro páginas (diez previsiones cada una, de la más reciente a la más
antigua) con pausas de 2 s. Cada día que pasa las corre una: el 15 de noviembre
sale de las cuatro primeras el 25 de diciembre y desde entonces hay que
pedir cinco.

### Lo medido (16-oct a 14-nov de 2026, `datos_cota/verificacion_meteoaran.json`)

| | |
|---|---|
| días con cota de nieve en su texto y COTA archivada | 11 días, 21 casos |
| diferencia media (COTA − MeteoAran) | **+340 m** (mediana +295) |
| COTA más alta | en el 95 % de los casos |
| compatibles con la XEMA (15 casos con fase clara) | MeteoAran 80 %, COTA 87 % |

**La convención de COTA (isocero − 200 m) pone la cota de nieve unos 300 m
más arriba que el predictor local**, casi siempre. Contra lo medido no hay
ganador: la XEMA sólo acota la cota entre estaciones que precipitaron con
fase clara (≤ 0 °C nieve, ≥ +2 °C lluvia) y entre 1.029 y 2.226 m casi no hay
estaciones, así que las horquillas son anchas. COTA dijo lluvia donde nevaba
dos veces; MeteoAran, ninguna, pero puso nieve donde llovía tres. No se toca la
convención: con el invierno habrá episodios suficientes para decidirlo.

## Qué pedirles

Lo manda Javier (COTA no escribe en su nombre). Borrador:

> **Asunto:** COTA y MeteoAran: permiso para enseñar y comparar vuestra previsión
>
> Hola:
>
> Soy Javier García, de COTA (https://web-six-tan-25.vercel.app), una web de
> meteorología de montaña para esquiadores con Baqueira Beret como estación
> piloto. COTA calcula la previsión por sector y cota a partir de los modelos
> GFS, IFS e ICON-EU y mide su acierto contra las estaciones de Meteocat.
>
> Gente del valle nos recomienda MeteoAran como la referencia local, y nos
> gustaría contar con vosotros. Os pedimos permiso para:
>
> 1. Enseñar vuestra previsión diaria en COTA, citando MeteoAran y enlazando
>    a vuestra web y a la app, al lado de la de COTA y la de Meteocat.
> 2. Guardar vuestra previsión (sobre todo la cota de nieve y las
>    temperaturas) para medir el acierto de COTA. Es lo que COTA peor
>    resuelve y vuestro texto es la mejor referencia que hay.
> 3. Si los puntos de Bagergue (1.420 m) y Baqueira 1800 son estaciones que
>    miden, leer sus datos: no hay ninguna otra abierta entre 1.000 y 1.700 m.
>
> Si nos dais permiso, decidnos cómo preferís que accedamos (una API, un
> fichero, o la propia web), la frecuencia que os viene bien y cómo queréis
> que os citemos. Os pasaremos lo que midamos.
>
> Gracias,
> Javier

## El día de la autorización (hecho el 2026-11-14, salvo el punto 1)

1. `cota/registro.py → meteoaran`: `estado` a APROBADA; en `evidencia`, el
   texto de la autorización; sus condiciones en `atribucion_requerida` y
   `redistribucion`; la vía de acceso en `autenticacion`.
2. Ajustar `tests/test_meteoaran.py` al conector que se escriba.
3. Conector en `pipeline/` (como `pipeline/meteocat.py`): la previsión del
   día a `web/datos/` y al archivo de la rama `verificacion`.
4. Medir la cota de nieve de COTA contra la suya y, si sale mejor, usarla
   para corregir la convención (§5.6).
