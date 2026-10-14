# Portada panorámica (pendiente de construir)

Lo que pidió Javier, y el diseño técnico decidido antes de parar por límite de uso.

## Qué quiere

Una portada que sea **un dibujo de líneas** de toda la estación, vista "de frente",
como el mapa de pistas de Baqueira — aunque esa vista no sea geométricamente
realista, se lee mejor. Nada del relieve sombreado tipo foto que hay hoy en
`web/landing.html`: eso queda descartado.

Orden de trabajo que él mismo marcó:

1. **Primero sin animaciones.** Solo las líneas de montaña y valle, con la
   meteorología encima: niebla donde la haya, sol donde dé, luna si es de noche
   y está despejado. Un "mini mundo" de lo que pasa ahora mismo.
2. Debajo del mapa, **por dominio** (Beret, Baqueira, Bonaigua, Baciver):
   remontes abiertos, pistas abiertas, estado de la nieve.
3. Más abajo, el detalle pista a pista y remonte a remonte.
4. Las pistas **sin colores de dificultad** de momento: trazo sutil.
5. Si no cabe en pantalla, slider horizontal; pero lo ideal es que quepa entera.
6. Las animaciones sutiles de los remontes vienen *después*.

## Proyección elegida: oblicua paralela, no perspectiva

La vista de "estar enfrente de la estación" se consigue con una proyección
oblicua paralela sobre el MDT05 que ya está descargado:

```
x_pantalla = (lon - lon_min) * k_lon
y_pantalla = -( (lat - lat_min) * k_lat  +  z * k_z )
```

Es decir: el eje X sigue siendo la longitud (así Beret queda a la izquierda y
Bonaigua a la derecha, igual que en el mapa de la estación), el norte se aleja
hacia arriba y la altura levanta el terreno con exageración vertical.

Por qué ésta y no una panorámica en perspectiva desde una cámara al sur: con
cámara real a 10 km los picos de 2.500 m quedan a 0,6° de elevación y todo se
aplasta; habría que exagerar igual, con el añadido de distorsión angular y de
perder la correspondencia izquierda-derecha con el mapa oficial. La paralela da
el mismo efecto, es trivial de verificar y conserva la lectura del mapa.

**Dibujo:** perfiles a latitud constante (~150 líneas, una cada ~78 m), cada una
el perfil de altura a lo largo de la longitud. Nested, de cerca a lejos.

**Ocultación (hidden-line removal):** barrido de cerca (sur) a lejos (norte)
manteniendo por columna el mínimo `y_pantalla` dibujado hasta ahora; un punto
lejano solo se dibuja si queda por encima de ese horizonte. Guardar ese horizonte
como matriz `[n_norte][x]` para poder consultar después si un vértice de pista,
remonte o cima está visible u oculto.

Ajustar `k_lat` y `k_z` para una relación de aspecto de ~2,2:1 (la extensión real
es 6,5 km este-oeste por 11,7 km norte-sur), que es lo que permite que quepa
entera en pantalla sin slider en escritorio.

## Datos ya disponibles (nada que descargar)

| Qué | Dónde | Notas |
|---|---|---|
| Relieve | `dem_cache/mosaico.npz` | 3552×3552, lat 42,62–42,78 / lon 0,90–1,06, 1225–2828 m |
| Pistas | `web/datos/pistas.geojson` | 234, con dificultad (ahora no se usa el color) |
| Remontes | `web/datos/remontes.geojson` | 36, con subtipo |
| Cimas y cotas | `web/datos/lugares.geojson` | 9, elevación del MDT |
| Meteo horaria | `web/datos/meteo_rejilla.json` | 25 puntos × 48 h |
| Sol y sombra | `web/datos/solar_zonas.json` | horizonte real por lanzamiento de rayos, 72 azimuts |
| Estado de la nieve | `web/datos/nieve_zonas.json` | modelo Hock calibrado |

## Lo que NO se puede dar por real todavía

**Remontes y pistas abiertos: no hay dato.** Es octubre, la estación está
cerrada. Hay que montar la estructura y la lectura del parte oficial de
Baqueira (sí responde a peticiones automáticas), pero hasta que abra la
temporada los contadores van a 0 y hay que decirlo, no inventarlos.

La niebla y el sol/luna sí salen de datos reales (previsión horaria + modelo
solar propio). La posición del glifo del sol sobre el panorama es aproximada:
se mapea su azimut real sobre el eje de longitudes, y eso hay que etiquetarlo
como aproximación, no como posición geométrica exacta.

## Ficheros a crear

- `panorama.py` — proyecta el MDT y la geometría, escribe `web/datos/panorama.json`
  (líneas de perfil, pistas, remontes, cimas y horizonte, ya en píxeles).
- `web/landing.html` / `.css` / `.js` — reescritura. Conservar antes la versión
  actual de relieve sombreado como `web/v2-landing-relieve.*` por si acaso.
