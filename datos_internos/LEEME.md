# Datos internos

Entradas de construcción que **no se publican**. Antes vivían en `web/datos/`
y se servían en producción aunque ningún código del navegador las leía
(auditoría, hallazgo D8; roadmap, tarea 1.9). Eran ~140 KB publicados sin
motivo, y exponían interioridades del modelo.

| fichero | lo genera | lo consume |
|---|---|---|
| `pesos_modelos.json` | `medicion/modelos.py` | `medicion/comparativa_pipelines.py` |
| `osm_pistas_raw.json`, `osm_remontes_raw.json` | `construccion/export_mapa.py` (Overpass) | `construccion/pistas_geojson.py`, `construccion/export_mapa.py` |
| `pistas.geojson`, `remontes.geojson` | `construccion/pistas_geojson.py` | `construccion/panorama.py`, `construccion/rutas_sol.py` |
| `lugares.geojson` | `construccion/dem_lugares.py` | `construccion/panorama.py`, `construccion/solar.py` |
| `geometria.json` | `construccion/export_mapa.py` | `construccion/dem_lugares.py` |
| `solar_zonas.json` | `construccion/solar.py --exportar` | `pipeline/nieve.py` |
| `bosque.json` | `construccion/osm_paisaje.py` | `construccion/relieve_render.py`, `construccion/rutas_sol.py` |
| `edificios.json` | `construccion/osm_paisaje.py` | `construccion/relieve_render.py` |
| `travesia_osm.json` | consulta Overpass del 2026-10-15 (cimas, itinerarios de travesía y pueblos), ampliada al oeste de 0,78 E (Vielha) el 2026-10-22 | `construccion/travesia.py` |
| `aludes_zonas_aragon.geojson` | EAWS, `eaws-regions`, ES-AR (CC0), descargado el 2026-12-21: las 20 zonas del boletín de aludes del Pirineo aragonés, con su nombre | `construccion/travesia_aludes.py`, `pipeline/boletin_aludes.py` |
| `travesia_c2c.json` | `construccion/travesia_c2c.py` (API de camptocamp, CC BY-SA) | `construccion/travesia.py` |
| `formigal-panticosa/osm_remontes_raw.json` | `construccion/estacion_formigal.py` (Overpass, 2026-10-27) | `construccion/estacion_formigal.py` |
| `formigal-panticosa/puntos.json` | `construccion/estacion_formigal.py` (remontes de OSM + MDT05 del IGN) | `cota/estaciones.py` (las 15 cotas de Formigal-Panticosa) |
| `formigal-panticosa/osm_pistas_raw.json`, `osm_cimas_raw.json`, `osm_bosque/`, `osm_edificios_*.json` | consultas a Overpass del 2026-10-27/28 | `construccion/formigal_geo.py` |
| `formigal-panticosa/{formigal,panticosa}/{pistas,remontes,lugares}.geojson`, `formigal-panticosa/{bosque,edificios}.json` | `construccion/formigal_geo.py` | `construccion/panorama.py`, `relieve_render.py` con `COTA_ESCENARIO` |
| `sierra-nevada/osm_*_raw.json` | consultas a Overpass del 2026-12-07, sin metadatos de editores | `construccion/estacion_sierra_nevada.py` |
| `sierra-nevada/puntos.json` | `construccion/estacion_sierra_nevada.py` (remontes de OSM + MDT05 del IGN) | `cota/estaciones.py` |
| `sierra-nevada/{pistas,remontes,lugares}.geojson`, `bosque.json`, `edificios.json` | `construccion/estacion_sierra_nevada.py` | `construccion/panorama.py`, `relieve_render.py`, `rutas_sol.py`, `solar.py` |
| `sierra-nevada/solar_zonas.json` | `construccion/solar.py --exportar` | `pipeline/nieve.py` |
| `{grandvalira,cerler,astun-candanchu}/osm_*_raw.json` | `construccion/osm_estacion.py` (Overpass, 2026-12-13/14, sin metadatos de editores) | `construccion/estacion_nueva.py` |
| `{grandvalira,cerler,astun-candanchu}/puntos.json` | `construccion/estacion_nueva.py` (remontes de OSM + MDT05 del IGN, con la comprobación del relieve frente a las cimas de OSM) | `cota/estaciones.py` |
| `{grandvalira,cerler,astun-candanchu}/{pistas,remontes,lugares}.geojson`, `bosque.json`, `edificios.json` | `construccion/estacion_nueva.py` | `construccion/panorama.py`, `relieve_render.py`, `rutas_sol.py`, `solar.py` |
| `grandvalira/solar_zonas.json` | `construccion/solar.py --exportar` | `pipeline/nieve.py` |
| `andorra/travesia_*.json` | `COTA_TRAVESIA=andorra` (`construccion/travesia_osm.py`, `travesia_c2c.py`, `travesia_refugios.py`) | `construccion/travesia.py`, `travesia_grafo.py` |
| `aragon/travesia_*.json` | `COTA_TRAVESIA=aragon` (Valle del Aragón, Astún-Candanchú; los mismos scripts) | `construccion/travesia.py`, `travesia_grafo.py` |
| `cruce_parte.json` | a mano (2026-10-27): excepciones del cruce entre el parte de Baqueira y OSM; sólo nombres, ningún estado | `cota/parte.py → cruza_grupo` (vía `pipeline/parte.py`) |

**Se versionan a propósito.** `bosque.json` y `edificios.json` salen de
Overpass, que ya ha fallado varias veces (riesgo R-01), y su caché no está en
el repositorio. `pesos_modelos.json` necesita `cache/modelos/`, que tampoco.
Sin estos ficheros en git, un clon nuevo no podría hornear las láminas ni
reconstruir el panorama.

`bosque.json` y `edificios.json` no llevan `generado_en`: regenerarlos exige
red, y estampar la hora de hoy sobre un fichero de hace días sería falso.
Lo llevarán la próxima vez que `construccion/osm_paisaje.py` los rehaga.
