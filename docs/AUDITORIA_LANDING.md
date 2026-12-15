# Auditoría de conversión de la landing (2026-12-15)

Pedida por Javier con seis skills: `cro`, `conversion-audit`, `cro-methodology`,
`landing-page-copy`, `funnel-audit` y `ab-test-setup` (en `~/.claude/skills`).
La landing es la primera visita a la portada (`web/mundo/eleccion.js`). Su
única acción es **elegir estación**.

## Nota

`conversion-audit`, 53 puntos. Es un juicio, no una medida.

| Apartado | Antes | Después |
|---|---|---|
| Foco en quien lee | 6/8 | 6/8 |
| Relato (problema, deseo, solución) | 3/10 | 3/10 |
| Textos concretos | 5/8 | 6/8 |
| Emoción | 0/3 | 0/3 |
| Diseño y lectura | 6/8 | 7/8 |
| Llamada a la acción | 3/8 | 6/8 |
| Prueba y objeciones | 1/8 | 4/8 |
| **Total** | **24/53** | **32/53** |

Lo que sigue sin puntuar es sobre todo el relato emocional, que choca con
`docs/GUIA_EDITORIAL.md` y no se ha aplicado, y los testimonios: no hay
ninguno y no se inventan.

## Qué se encontró y qué se hizo

| Hallazgo | Cambio |
|---|---|
| Había que escribir para elegir: las estaciones no estaban a la vista, y en el teléfono la lista empezaba a 4.369 px | Las seis, a un toque bajo el buscador (`DIRECTAS`, hasta ocho). Buscador con rótulo fijo; el texto de ejemplo se cortaba a 390 px |
| En el teléfono, las demostraciones eran capturas de 1.600 px a 390: ilegibles | Las 13 pantallas, hechas en un teléfono (`…-m.webp`, `construccion/capturas_landing.cjs`) |
| La primera demostración era de noche y la montaña no se veía | Rehecha de día |
| Sin prueba de que la previsión acierte, aunque COTA lo mide | Bloque «Cuánto acierta», de `datos/acierto.json`: temperatura, el mejor modelo solo y el viento. Sin días suficientes no sale |
| Quien se decidía a mitad de página no tenía dónde pulsar | Botón «Elige tu estación» que acompaña la bajada |
| El subtítulo no decía qué se prevé | «Nieve, viento y visibilidad en cada sector…» |
| Coste y esfuerzo sin contestar | «Gratis y sin registro» |
| Buscar una estación que no está acababa en un aviso vacío | Dice que no está y propone las que hay |
| **Falso:** «más de mil metros» entre base y cima (Formigal 760, Astún-Candanchú 758) | Desnivel calculado de `cotas` |
| **Falso:** «cada ruta enlaza el boletín oficial» de aludes (Sierra Nevada no tiene) | Excepción sacada de `datos.js → travesia.boletin` |
| «Por dónde esquiar mejor» promete, contra la guía | «Por dónde empezar y cuándo cambiar de sector» |
| AdSense (~700 KB) se cargaba detrás de la landing, y su aviso de consentimiento quedaría bajo el diálogo | `publicidad.js` espera a que se elija |

No se toca: el lema (decisión de Javier), el buscador en la portada ni el
texto a la izquierda.

## Lo que no se sabe

La web no cuenta visitas ni elecciones, así que no se puede decir cuánta
gente se va, ni si estos cambios mejoran algo, ni hacer un A/B. Con un 20 % de
elección y queriendo ver una mejora de 20 a 24 %, harían falta unas 1.680
visitas por variante (95 % y 80 % de potencia, con la fórmula de
`ab-test-setup`; la tabla de esa skill no cuadra con su propia fórmula). El
20 % es un ejemplo, no un dato.

Las objeciones de la tabla son hipótesis: no hay encuestas ni mensajes de
usuarios de donde sacarlas.

## Siguiente

1. Contar visitas y elecciones, sin cookies. Cambia la política de privacidad.
2. Nieve y apertura de hoy en cada tarjeta de la lista: el motivo para entrar
   hoy. Los datos existen por estación, pero hay que resumirlos en un fichero
   pequeño.
3. Testimonios, cuando los haya, con nombre y permiso.
