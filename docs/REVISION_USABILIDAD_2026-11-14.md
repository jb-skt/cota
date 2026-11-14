# Revisión de usabilidad antes del lanzamiento (14 de noviembre de 2026)

Revisada la web publicada (https://web-six-tan-25.vercel.app) el 14 de
noviembre, en escritorio (1024 px) y en teléfono (375 px), las cinco páginas:
portada, Plan, Modelos, Travesía y Planifica tu travesía. Lanzamiento previsto:
una semana después. Lo que sigue está ordenado por lo que más pesa el día del
lanzamiento; cada punto dice qué se vio y qué cambiar.

## Lo que hay que hacer antes del lanzamiento

Hechos el mismo 14 de noviembre los puntos 2 a 7 (Javier: «Sí, arréglalos»).
Queda el 1, que no es de código. Cómo quedó cada uno va en cursiva.

1. **Dominio propio.** La web vive en `web-six-tan-25.vercel.app`. Para
   compartirla y para que la recuerden hace falta un dominio (ROADMAP, paso 9).
   Es lo único de esta lista que no depende del código.
2. **Enlaces profundos a las secciones.** Al abrir `/#hoy` (lo que enlaza el
   menú «El día» desde las otras páginas y el botón «Ver condiciones de hoy» si
   se comparte), la página aterriza al final, en la tabla de previsión: el
   navegador salta al ancla antes de que `main.js` pinte las secciones y
   después el contenido las empuja. Pulsado desde la propia portada funciona.
   Arreglo: tras el primer pintado, si hay `location.hash`, volver a hacer
   `scrollIntoView` del ancla (y lo mismo para `#prevision`).
   *Hecho: `main.js → vuelveAlAncla`, tras el primer pintado, al cargar y a
   los 1,2 s, salvo que la persona ya se haya movido. Medido en el teléfono:
   `#hoy` y `#prevision` quedan justo bajo la cabecera.*
3. **La estación recordada.** La portada abre en la última estación elegida
   (`localStorage → cota.estacion`). Quien un día buscó Formigal vuelve a
   Formigal siempre, y Formigal no tiene plan, modelos ni observación: parece
   una web a medias. Para el lanzamiento, con Baqueira como estación piloto:
   no recordar la estación entre visitas (o recordarla sólo en la sesión), y
   enseñar siempre en la cabecera qué estación se está viendo con un camino
   claro para volver a Baqueira.
   *Hecho: la estación elegida vale sólo mientras dura la visita
   (`sessionStorage`) y lo que quedó guardado de antes se borra al cargar.
   El titular del hero ya dice qué estación se ve, y el buscador lleva de
   vuelta a Baqueira.*
4. **Icono, miniatura al compartir y nombre en el teléfono.** No hay
   `favicon`, ni `og:title`/`og:image`, ni `manifest`. Al enviar el enlace por
   WhatsApp o Telegram sale sin imagen y sin nombre; al añadirla a la pantalla
   de inicio, sin icono. Iconos y una imagen del panorama con la marca, del
   libro (§02 y §16).
   *Hecho: `construccion/iconos.js` genera el favicon (`icono.svg`, símbolo
   blanco sobre marino con las líneas reforzadas, como pide el libro para
   tamaños pequeños), los PNG del teléfono, `compartir.jpg` (1200×630, con
   una lámina real del relieve) y `manifest.webmanifest`. Las cinco páginas
   llevan las etiquetas `og:` y el icono. `og:url` y `og:image` apuntan al
   dominio de Vercel: cambiarlos con el dominio propio.*
5. **Cabecera en el teléfono.** Antes del primer dato hay tres filas de
   cabecera (marca; buscador y reloj; menú de siete entradas que se recorre de
   lado y se corta en «Tra…») y debajo el aviso del lema con su botón: unos
   400 px de los 812 de pantalla. Propuesta: marca y reloj en una fila, el
   buscador como icono que despliega el campo, y que el menú indique que
   sigue (sombra o flecha) o pase a dos filas. (El aviso del lema sí se
   recuerda al cerrarlo: en la revisión salía porque se había borrado el
   almacenamiento del navegador.)
   *Hecho: por debajo de 560 px el buscador es una lupa que, al tocarla,
   abre el campo sobre la fila de la marca (letra de 16 px, sin zoom en iOS).
   Marca, lupa y hora caben en una fila: la cabecera pasa de unos 150 px a
   93. El menú se desvanece por la derecha mientras queda menú
   (`estacion.js → bordeMenu`) y lleva a la vista la página en la que se está.*
6. **El título del hero en el teléfono.** «Baqueira Beret» y «ahora» se
   parten en dos líneas y «ahora», en azul claro sobre el cielo, parece un
   enlace roto. En móvil, «ahora» en la misma línea o como rótulo pequeño.
   La pastilla «Previsión de modelo» tapa el final del título.
   *Hecho: en el teléfono la pastilla sube a la fila del rótulo («El tiempo
   cambia con la cota», que se quita ahí) y el titular cabe en una línea.*
7. **«Dónde y cuándo hay pegas» sin pegas.** Fuera de temporada dice «Sin
   nieve acumulada en toda la estación» y debajo queda el selector de horas
   (12 a 17) sin ninguna fila: un control sin nada que controlar. Cuando no
   hay filas, no enseñar el selector (o enseñarlo con la montaña, pero con
   un texto que diga para qué sirve).
   *Hecho: el selector desaparece sólo cuando en todo el día no cambia nada
   en ningún sector (sin pegas, o la misma de la primera a la última hora).
   Si la pega empieza o acaba durante el día, sigue, porque mover la montaña
   a esa hora enseña algo.*

## Lo que mejora el producto en las primeras semanas

8. **La apertura real de pistas y remontes.** Hoy cada panel dice «Apertura:
   sin datos» y el plan supone todo abierto. El diseño ya replica el parte de
   la estación (viento y nieve por sensor, pisada y estado por pista, km
   pisados); falta la vía de acceso (`docs/PARTE.md` → «Visto el 14 de
   noviembre»). Es lo que más va a echar de menos quien compare con la web
   de Baqueira.
9. **Leer el parte sin abrir el panel.** Con parte vigente, los resúmenes del
   hero y las fichas del teléfono ya dicen «Abierto, 6/9 remontes»; añadir
   ahí la nieve acumulada del sensor del sector (la cifra que todo el mundo
   busca primero) y el tipo de nieve.
10. **La tabla por tramos en el teléfono** se recorre de lado con la primera
    columna fija: funciona, pero las cabeceras de día («HOY, SÁB 14») quedan
    fuera al desplazarse. Fijar también la fila de días. Y la leyenda de la
    tabla, más el párrafo de explicación y el crédito, son cuatro pantallas de
    texto gris seguidas: plegarlas en «Cómo se lee esta tabla».
11. **El plan del día** pide cinco decisiones antes de enseñar nada. En el
    teléfono la primera pantalla es sólo el formulario. Enseñar el titular
    del plan por defecto (hoy, intermedio, Baqueira 1500) encima del
    formulario, y que el formulario sea «Cambiar». La etiqueta «Simulado» de
    fuera de temporada está bien; conviene que el día que haya nieve
    desaparezca sin tocar nada (ya está previsto en `prevision.js →
    sueloDelDia`).
12. **Modelos**: la frase de las «próximas 63 h» mezcla cuatro cifras y dos
    paréntesis; con el gráfico debajo basta con la conclusión («los modelos
    coinciden el 95 % del tiempo; precipitación mañana por la tarde»).
13. **Travesía y Planifica**: páginas de piloto, densas pero honestas (el
    aviso de aludes está en los dos sitios). Para el lanzamiento, rotularlas
    «piloto» también en el menú o sacarlas del menú principal y enlazarlas
    desde el pie, para que la primera visita no se disperse.
14. **Analítica mínima.** No hay forma de saber qué secciones se usan.
    Vercel Analytics (sin cookies, sin aviso) o un contador propio por
    sección, para decidir con datos qué se mejora después del lanzamiento.
15. **Página de fuentes y aviso legal.** El pie dice «Prototipo. No sustituye
    al parte oficial…» y cita las fuentes en una línea. Para salir al público
    conviene una página con las fuentes, sus licencias (IGN, OSM, NOAA,
    ECMWF, DWD, Meteocat), el contacto y qué se guarda del visitante (nada
    más que `localStorage`).

## Lo que se comprobó y está bien

- Sin errores de consola en ninguna de las cinco páginas.
- Textos sin «·», sin lemas ni tono de chatbot (guía editorial).
- Los estados llevan símbolo y palabra, nunca sólo color (libro, cap. 9).
- «El día» y la previsión se pintan bien en el teléfono (una captura en
  blanco durante la revisión fue `content-visibility: auto` repintando al
  desplazarse, no un fallo).
- El panel de sector cabe en el teléfono con el bloque nuevo del parte
  (viento y nieve en dos columnas, un bloque por sensor) y la lista con las
  columnas Pisada y Estado.
- La prueba visual (`node ver_mundo.js`) pasa salvo el aviso de ritmo de
  dibujo, que en este Mac sin GPU dedicada no mide nada (CLAUDE.md →
  «Fluidez»); la expectativa del menú estaba sin actualizar desde que entró
  «Planifica tu travesía» y se ha corregido.
