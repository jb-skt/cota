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

## Lo que hay ahora en COTA

- `cota/registro.py → meteoaran`, en estado PENDIENTE, con todo lo anterior.
- En Modelos, un bloque «Previsión local» que explica qué es y **enlaza** a su
  previsión. No se copia nada suyo.
- `tests/test_meteoaran.py` impide que el pipeline o la web le pidan datos
  mientras esté PENDIENTE.

No se ha escrito un lector de su web. Sin permiso no se puede usar, y cómo
leerla (API, fichero, histórico) depende de lo que autoricen.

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

## El día de la autorización

1. `cota/registro.py → meteoaran`: `estado` a APROBADA; en `evidencia`, el
   texto de la autorización; sus condiciones en `atribucion_requerida` y
   `redistribucion`; la vía de acceso en `autenticacion`.
2. Ajustar `tests/test_meteoaran.py` al conector que se escriba.
3. Conector en `pipeline/` (como `pipeline/meteocat.py`): la previsión del
   día a `web/datos/` y al archivo de la rama `verificacion`.
4. Medir la cota de nieve de COTA contra la suya y, si sale mejor, usarla
   para corregir la convención (§5.6).
