# COTAN · Mapa de montaña 3D real (Baqueira Beret)

Sustituye la pantalla "Mapas" del prototipo, que usaba un relieve dibujado a
mano en SVG, por un mapa topográfico 3D construido sobre el relieve real y
georreferenciado de Baqueira Beret.

## 1. Fuentes de datos

| Qué | Fuente | Resolución | Licencia |
|---|---|---|---|
| Relieve y elevaciones | **IGN / CNIG · MDT05**, servicio WCS INSPIRE (`https://servicios.idee.es/wcs-inspire/mdt`, cobertura `Elevacion4258_5`) | 5 m (0,000045°) | Uso libre con atribución · «© Instituto Geográfico Nacional de España» |
| Curvas de nivel | Calculadas por nosotros **sobre ese mismo MDT05** | equidistancia 20 m / maestras 100 m | derivado del anterior |
| Nombres y posición de cimas, puertos y parajes | OpenStreetMap vía Nominatim | — | ODbL |
| Posición de las cotas de estación | OpenStreetMap (estaciones de remonte, ya cacheadas) | — | ODbL |
| Previsión meteorológica | **Open-Meteo**, modelo `meteofrance_seamless` (AROME HD ~1,5 km + ARPEGE); visibilidad vía `best_match` porque Météo-France no la publica | rejilla propia de 25 puntos, 48 h | CC BY 4.0 |

No se usó MDT02: el WCS del IGN no lo expone (solo 5, 25, 200, 500 y 1000 m).
El MDT02 existe en el Centro de Descargas del CNIG, pero por formulario, no por
servicio. **Siguiente mejora posible**: descargar las hojas MDT02 a mano y
reprocesarlas con el mismo script; el resto de la cadena no cambia.

No se usó el MDT 2×2 m del ICGC (que cubre Cataluña y sería aún mejor) porque
su servicio público es WMS de imagen, no WCS de valores de elevación.

## 2. Validación geográfica

Comprobaciones hechas, no supuestas:

- **Contra una fuente independiente**: 835 puntos del área comparados con el
  DEM Copernicus 30 m (vía Open-Meteo). Diferencia mediana **+5,2 m**,
  desviación 19,1 m — lo esperable entre un modelo de 5 m y uno de 30 m en
  alta montaña.
- **Sin desplazamiento**: probando desfases de ±0,002° en latitud y longitud,
  el error cuadrático medio es **mínimo exactamente en desfase cero** (20,1 m)
  y empeora en todas las direcciones. La georreferenciación es correcta.
- **Contra cotas conocidas**:

  | Punto | Cota publicada | MDT05 |
  |---|---|---|
  | Tuc de Vacivèr (Baciver) | 2.644 m | **2.644 m** |
  | Port de la Bonaigua | 2.072 m | 2.075 m |
  | Baqueira 1500 | 1.500 m | 1.504 m |
  | Baqueira 1800 | 1.800 m | 1.842 m |
  | Beret | 1.850 m | 1.845 m |

- **Las curvas de nivel salen del mismo modelo** que se renderiza en 3D, así
  que no pueden discrepar del relieve.
- En el mapa **no aparecen Formigal ni Cerler**: el área cubierta es solo
  Baqueira Beret (lat 42,62–42,78 / lon 0,90–1,06).

## 3. Cadena de proceso

```
dem_descarga.py   WCS del IGN -> 16 trozos GeoTIFF -> dem_cache/mosaico.npz
                  (3552 x 3552 px, 1.225-2.828 m)
dem_tiles.py      mosaico -> 144 teselas Terrain-RGB (z10-z14, 7,1 MB)
                          -> curvas maestras (247 KB) y normales (696 KB)
                          -> web/datos/dem_meta.json (trazabilidad)
dem_lugares.py    OSM + MDT -> web/datos/lugares.geojson (9 lugares)
meteo_rejilla.py  Open-Meteo -> web/datos/meteo_rejilla.json (25 pts x 48 h)
```

Los GeoTIFF originales del IGN quedan en `dem_cache/` como trazabilidad entre
el dato oficial y lo que consume la app.

## 4. Cómo ejecutarlo

```bash
cd ~/Downloads/meteo-esqui
python3 -m venv .venv && .venv/bin/pip install numpy pillow matplotlib certifi
.venv/bin/python dem_descarga.py     # ~3 min la primera vez, luego cachea
.venv/bin/python dem_tiles.py        # ~2 min
.venv/bin/python dem_lugares.py
.venv/bin/python meteo_rejilla.py    # refresca la previsión
python3 -m http.server 8420 --directory web
# abrir http://localhost:8420 y entrar en "Mapas"
```

Verificación automatizada (abre el navegador de verdad, prueba las
interacciones y deja capturas en `capturas/`):

```bash
node verifica_mapa.js
```

## 5. Qué es real y qué sigue siendo demo

**Real en la pantalla Mapas:**
- Relieve 3D, sombreado y curvas de nivel (MDT05 del IGN).
- Elevación de cualquier punto que toques (sale del modelo renderizado).
- Nombres, posiciones y cotas de cimas y zonas.
- Previsión de nieve, temperatura, viento y visibilidad (Open-Meteo /
  Météo-France), con 48 h de eje temporal.

**Representación, no modelo:** el degradado de color entre los 25 puntos de
rejilla es una interpolación visual nuestra (distancia inversa ponderada), no
una salida del modelo meteorológico. Está dicho en el panel de la pantalla.

**Siguen con datos sintéticos** (no se han tocado): las otras seis pantallas
del prototipo — Estación, Por cotas, Evolución, Comparar, Cuándo ir y Alertas.

## 6. Limitaciones conocidas

- La rejilla meteorológica de 25 puntos (~4 km) es más basta que el relieve
  (5 m). Ver el plan de modelo por zonas para mejorarlo.
- La exageración vertical es 1.0 (sin exagerar); se puede subir a 1.5 con
  `MapaCOTAN.setExageracion(1.5)`, aún sin control en pantalla.
- Una etiqueta ("Tuc de la Llança") queda cortada en el borde del encuadre
  inicial; se ve al desplazar el mapa.
- **El mapa no funciona publicado como Artifact de Claude**: las teselas se
  sirven desde el propio servidor y la política de contenido del visor bloquea
  esas peticiones. En local funciona.
- El panel del navegador integrado de Claude Code no puede renderizarlo cuando
  está oculto (sin `requestAnimationFrame` no hay WebGL); por eso la
  verificación va por Playwright.

## 7. Dependencias

- Navegador: **MapLibre GL JS 5.6.0**, servido desde `web/vendor/` (sin CDN,
  funciona sin conexión y sin claves de API).
- Build: Python con `numpy`, `pillow`, `matplotlib`, `certifi` (en `.venv`).
- Verificación: `playwright` 1.56.1 + Chromium.
- No hay ninguna clave privada en el frontend.
