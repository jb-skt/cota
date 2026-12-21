# Revisión de usabilidad, 15 de diciembre de 2026

La pidió Javier: en el teléfono, «la parte de la imagen del mapa» de Travesía
se quedaba pillada; y un repaso general como usuario de móvil y de escritorio.
Hecha con la web servida en local y la previsión publicada ese día, en
Chromium con pantalla táctil emulada (320, 390, 750 × 342 y 768 px) y en
escritorio (1.024 y 1.440 px). **Sin probar en un iPhone ni con Safari.**

## El fallo

`body.tr-armazon` medía la altura de la pantalla y no se desplazaba, también
en el teléfono. Medido a 390 × 664 px: 2.241 px de ficha en una franja de
172 px, las capas con 0 px de alto y el mapa con 240. Un dedo sobre el mapa
no movía la página. En Planifica la página sí se desplazaba, pero el mapa se
quedaba con el gesto.

## Lo que cambia

- **Travesía en el teléfono (hasta 900 px)**: la página se desplaza entera.
  Mapa de media pantalla, una barra con lo elegido («Montardo, cara norte,
  Ver sus datos»), el color de cada pendiente y el botón «Capas», y la ficha.
- **Travesía y Planifica** (`web/mundo/mapa_movil.js`): un dedo mueve la
  página y dos, el mapa; «Ampliar mapa» lo abre a pantalla completa, donde un
  dedo sí lo mueve. Las fuentes del mapa, plegadas en su «i».
- Al elegir un refugio, una cima o una ruta desde abajo de la ficha, la nueva
  se enseña desde el principio (también en escritorio).
- Marcas y botones del mapa con nombre en español para lectores de pantalla
  (MapLibre ponía «Map marker» en todas).
- Menú, «Momento», chips y enlaces de acción a 44 px en pantallas táctiles.
- A 320 px, la temperatura de la base y la visibilidad se salían de la tarjeta
  del sector; y la hora echaba la cabecera a tres filas (se quita hasta 384 px).
- Rótulos de 9–10 px a 11, el mínimo del libro (§04, Label).
- Tablas de Modelos: sombra en el borde cuando siguen a un lado.
- «Ver el parte» y «Ver la previsión en MeteoAran» parecían texto corriente.
  También el enlace a Planifica de la cabecera de Travesía, en escritorio.
- El antetítulo de Planifica, en acero: era azul claro sobre hielo.
- Escritorio: el selector 3D/2D de Travesía ocupaba todo el ancho.

## Queda para decidir

- «ahora» (portada) y «Tu plan también» (elección de estación) van en azul
  señal sobre el cielo y la foto, con poco contraste: «ahora», 1,1 a 1 con el
  cielo de día y 3,7 de noche; «Tu plan también», unos 2 a 1 (AA pide 3 en texto
  grande). **Resuelto el 2026-12-21**: Javier eligió el texto blanco sobre
  azul señal, 4,6 a 1 con cualquier fondo.
- La advertencia de aludes de Travesía ya no está fija en el teléfono: es lo
  primero de la página y sube con ella. El grado del boletín oficial sale en
  la ficha de cada cima.
