# COTA · Inventario de funcionalidades existentes

> **Actualización 2026-10-15.** La app de siete pantallas (`web/index.html`
> antigua, `app.js`, el visor 3D de MapLibre y sus teselas) y la portada
> `v2-relieve` se han retirado. La única página es la portada del mini mundo,
> ahora en `web/index.html`, y toda su meteorología sale del motor COTA
> (`export_prevision.py` → `prevision.json`). `meteo_cotas.py`,
> `meteo_rejilla.py`, `cotas.json` y `meteo_rejilla.json` ya no existen. Lo
> que este documento diga de ellos es historia.


**Fecha:** 14 de octubre de 2026
**Propósito:** saber exactamente qué hay construido antes de construir nada más.

Clasificación usada:

| Marca | Significado |
|---|---|
| 🟢 **Implementada** | Funciona y se alimenta de datos reales verificables |
| 🟡 **Parcial** | Funciona, pero le falta una pieza esencial para producción |
| 🟠 **Simulada** | La interfaz funciona; los datos son inventados |
| 🔴 **No implementada** | No existe |

Las tres columnas de la derecha están deliberadamente separadas: **lo existente**,
**lo que falta para datos de origen** y **lo verificado**.

---

## 1. Superficies de interfaz vivas

El repositorio contiene **cuatro** páginas; sólo dos están en uso.

| Página | Rol | Estado |
|---|---|---|
| `web/landing.html` + `web/mundo/` | **Portada actual.** Mini mundo meteorológico | 🟢 En uso |
| `web/index.html` + `mapa3d.js` | App de 7 pantallas | 🟡 En uso, mayoría simulada |
| `web/v2-relieve.*` | Portada anterior (relieve sombreado) | ⚪ Archivada |
| `web/v1-tarjetas.html` + `app.js` | Primera versión de tarjetas | ⚪ Archivada |

---

## 2. Portada · Mini mundo (`landing.html`)

### 2.1 Geografía y relieve

| Funcionalidad | Estado | Datos reales | Verificado |
|---|---|---|---|
| Panorámica de la estación completa | 🟢 | IGN MDT05 (5 m), WCS INSPIRE | Prueba: proyección oblicua paralela declarada |
| Proyección oblicua paralela con ocultación de líneas | 🟢 | Derivada del MDT | Prueba 1 de `ver_mundo.js` |
| Orden geográfico Beret → Baciver → Baqueira → Bonaigua | 🟢 | Calculado, no colocado a mano | Prueba: Beret el primero, Bonaigua el último |
| 234 pistas y 36 remontes | 🟢 | OpenStreetMap (ODbL) | 189 pistas y 28 remontes caen dentro del encuadre |
| Cimas con cota | 🟢 | Coordenadas OSM + altitud MDT | Tuc de la Llança 2.658 m, Tuc de Vacivèr 2.644 m |
| Curvas de nivel | 🟢 | Calculadas del MDT | — |
| Bosque y edificios | 🟢 | OSM: 59 polígonos, 259 edificios | 3.833 árboles y 223 edificios visibles |
| 31 láminas de luz por posición solar | 🟢 | Posición solar NOAA sobre el MDT | Prueba 7: la silueta no cambia en 9 horas del día |

### 2.2 Motor meteorológico

| Funcionalidad | Estado | Datos reales | Verificado |
|---|---|---|---|
| Previsión en 12 puntos (4 sectores × 3 cotas) | 🟢 | Open-Meteo, 6 modelos | Las 12 cotas son estaciones de remonte reales con su altitud del MDT |
| Mezcla ponderada de modelos | 🟢 | Pesos por mínimos cuadrados contra **15.109 h** de XEMA | Temperatura: RMSE 1,54 °C de la mezcla frente a 1,86 del mejor modelo suelto |
| Nubosidad por niveles (baja/media/alta) | 🟢 | AROME HD 1,5 km | — |
| Visibilidad y nivel de congelación | 🟢 | `best_match` (AROME los devuelve nulos) | Comprobado: 17/17 variables con dato |
| Base de nube estimada | 🟡 **estimación** | Espy: 125 m por grado de diferencia T–Td | Declarada como estimación en la interfaz |
| Cota de nieve estimada | 🟡 **estimación** | Isocero − 200 m | Declarada |
| Posición de sol y luna | 🟢 | NOAA (sol), Meeus abreviado (luna) | Prueba 4b: el sol se dibuja dentro del lienzo |
| Reglas de coherencia física | 🟢 | — | Prueba 3: ninguna capa de nube tapa una cota que el dato da despejada |
| Sombra de nube sobre el terreno | 🟢 | Derivada de la nubosidad | Prueba: con cielo cubierto la directa cae a 0,08 |
| Niebla a su altura real | 🟢 | Ráster de altitud del panorama | Prueba 4: sol en cima con niebla abajo en 4 sectores |
| Precipitación localizada | 🟢 | Por sector e intensidad | Prueba: nieva en Baciver y Beret sigue despejado |
| Lluvia abajo / nieve arriba | 🟢 | Partido por la cota de nieve | Prueba 4 |
| Estado de nieve en pista | 🟡 **estimación** | Modelo Hock calibrado con XEMA | r = 0,82 tras separar asentamiento |

### 2.3 Interacción

| Funcionalidad | Estado | Verificado |
|---|---|---|
| Fichas por sector con cotas alta/media/base | 🟢 | Prueba 3: el titular de la ficha coincide con el del modelo |
| Panel de sector sin cambiar de página | 🟢 | Prueba 6 |
| Cierre con Escape | 🟢 | Prueba 6 |
| Control temporal (Ahora, +1, +3, +6, +12 h, Mañana) | 🟢 | — |
| 14 escenarios de demostración | 🟠 **demo declarada** | Prueba 3: los 15 estados se recorren sin error |
| Editor de escenarios combinables | 🟠 **demo declarada** | Perillas por sector: cielo, niebla, base de nube, precipitación, tipo, viento, temperatura, congelación |
| Capa «Pistas» con color de dificultad | 🟢 | Gris por defecto, color al activar (cap. 6 del libro de marca) |
| Modo móvil con recorrido horizontal | 🟢 | Prueba 8: sin desbordamiento a 390 px |
| Detalle de pistas y remontes por sector | 🟡 | Nombres y cotas reales; **apertura sin fuente** |
| Previsión horaria (24 h) | 🟢 | De `cotas.json` |

### 2.4 Lo que la portada NO hace

🔴 Buscar o cambiar de estación · 🔴 Comparar estaciones · 🔴 Alertas ·
🔴 Mostrar apertura real de pistas y remontes · 🔴 Itinerarios

---

## 3. App de 7 pantallas (`index.html`)

> **Advertencia central de esta auditoría.** Seis de las siete pantallas se
> alimentan de la función `weather()` (`index.html:100`), un generador
> determinista sobre semillas fijas. La interfaz lo declara, pero **no hay
> previsión real detrás**.

| # | Pantalla | Estado | Fuente de datos |
|---|---|---|---|
| 01 | Estación (*Station brief*) | 🟠 Simulada | `weather()` |
| 02 | Por cotas (*Vertical forecast*) | 🟠 Simulada | `weather()`. La propia pantalla avisa: «No se ha consultado un modelo meteorológico real» |
| 03 | Evolución (*Meteograma*) | 🟠 Simulada | `weather()` |
| 04 | **Mapas (terreno real)** | 🟢 **Implementada** | MDT05 real en teselas Terrain-RGB, curvas, 234 pistas, 36 remontes, `meteo_rejilla.json` de 25 puntos |
| 05 | Comparar estaciones | 🟠 Simulada | `weather()` para las 3 estaciones. **Formigal y Cerler no tienen ningún dato real** |
| 06 | Cuándo ir (*Ski window*) | 🟠 Simulada | `windowScore()` sobre `weather()` |
| 07 | Alertas | 🟠 Simulada | «Guardar» sólo cambia el estado local; no programa nada |

### 3.1 Detalle de la pantalla 04, que sí es real

| Elemento | Dato |
|---|---|
| Terreno | MDT05 del IGN en 144 teselas Terrain-RGB (z10–z14), 7,0 MB |
| Curvas de nivel | Maestras y normales, calculadas del mismo MDT |
| Geometría | `pistas.geojson`, `remontes.geojson`, `lugares.geojson` |
| Capas meteorológicas | Nieve, temperatura, viento, visibilidad |
| Eje temporal | 48 h |
| Consulta de elevación | Del propio modelo digital al tocar el terreno |
| Limitación declarada | El degradado entre los 25 puntos de rejilla es **representación visual**, no salida del modelo |

---

## 4. Pipeline de datos (Python)

| Script | Qué produce | Estado | Origen real |
|---|---|---|---|
| `dem_descarga.py` | `mosaico.npz` (3552², 1225–2828 m) | 🟢 | IGN WCS INSPIRE |
| `dem_tiles.py` | 144 teselas + curvas de nivel | 🟢 | MDT05 |
| `dem_lugares.py` | 9 lugares verificados | 🟢 | OSM/Nominatim + MDT |
| `pistas_geojson.py` | 234 pistas, 36 remontes | 🟢 | Overpass |
| `osm_paisaje.py` | 59 polígonos de bosque, 259 edificios | 🟢 | Overpass |
| `panorama.py` | Proyección, ráster de superficie, campos | 🟢 | MDT05 + OSM |
| `relieve_render.py` | 31 láminas WebP con alfa | 🟢 | Campos + OSM |
| `solar.py` | Horizonte por 72 azimuts, sol y sombra | 🟢 | MDT05. `TRANSPARENCIA = 0.76` calibrada contra irradiancia medida en Bonaigua |
| `obs_xema.py` | Observación histórica | 🟢 | Meteocat XEMA |
| `modelos.py` | Pesos óptimos por variable | 🟢 | XEMA + Open-Meteo histórico |
| `meteo_cotas.py` | `cotas.json`, 12 puntos × 72 h | 🟢 | Open-Meteo, 6 modelos |
| `meteo_rejilla.py` | 25 puntos × 48 h | 🟢 | Open-Meteo |
| `nieve.py` | Estado de nieve por zona | 🟡 | Modelo propio (Hock) |
| `webcams.py` | Cobertura de nieve + índice de actividad | 🟡 | 5 webcams de Baqueira |
| `baqueira_prevision.py` | CSV de previsión | ⚪ Anterior | Open-Meteo |
| `export_web_data.py`, `export_mapa.py`, `export_landing.py`, `export_artifact*.py` | Salidas de versiones anteriores | ⚪ Anteriores | — |

---

## 5. Pruebas existentes

| Script | Cubre | Estado |
|---|---|---|
| `ver_mundo.js` | Portada: 10 bloques, 15 estados, invariantes físicos, móvil, rendimiento | 🟢 **Pasa** (salida 0; 0 fallos, 2 avisos) |
| `ver_app.js` | App de 7 pantallas: errores de JavaScript | 🟢 **Pasa** (salida 0) |
| `verifica_mapa.js` | Pantalla 04 (mapa 3D) | 🔴 **Falla** (salida 2): espera el selector `.phone`, que ya no existe |
| `ver_landing.js` | Portada v2 (archivada) | 🔴 **Falla** (salida 1): apunta a una página archivada |

*Ejecutados el 14/10/2026 con el servidor local en el puerto 8420.*

`npm test` **no está conectado** a ninguno de ellos.

### Qué comprueba `ver_mundo.js`

1. Geografía: orden de sectores, tipo de proyección, altitudes de cimas
2. Relieve: lámina cargada y contraste real medido
3. Coherencia: nube contra cota despejada, lluvia sobre cota de nieve, sol de
   noche, ficha contra modelo
4. Escenarios del encargo: inversión, nevada localizada, lluvia/nieve por cota
5. Rendimiento: coste de dibujo por fotograma
6. Panel de sector y teclado
7. Transición diaria: la silueta no cambia
8. Móvil: recorrido horizontal, sin desbordamiento
9. Consola: cero errores

---

## 6. Resumen por capacidad de producto

| Capacidad del objetivo de producto | Hoy |
|---|---|
| Información por estación, sector, altitud y hora | 🟡 Completo **para una sola estación** |
| Comparación de modelos y fiabilidad | 🟡 Pesos calculados offline; **no se exponen al usuario** |
| Montaña que evoluciona con hora y meteorología | 🟢 **Construido y verificado** |
| Comparación de estaciones | 🔴 Simulada; faltan las estaciones |
| Recomendación de dónde y cuándo esquiar | 🟠 Heurística de demo, sin validar |
| Itinerarios por nivel | 🔴 No empezado |
