# Datos internos

Entradas de construcción que **no se publican**. Antes vivían en `web/datos/`
y se servían en producción aunque ningún código del navegador las leía
(auditoría, hallazgo D8; roadmap, tarea 1.9). Eran ~140 KB publicados sin
motivo, y exponían interioridades del modelo.

| fichero | lo genera | lo consume |
|---|---|---|
| `pesos_modelos.json` | `modelos.py` | `meteo_cotas.py`, `comparativa_pipelines.py` |
| `solar_zonas.json` | `solar.py --exportar` | `nieve.py` |
| `bosque.json` | `osm_paisaje.py` | `relieve_render.py` |
| `edificios.json` | `osm_paisaje.py` | `relieve_render.py` |

**Se versionan a propósito.** `bosque.json` y `edificios.json` salen de
Overpass, que ya ha fallado varias veces (riesgo R-01), y su caché no está en
el repositorio. `pesos_modelos.json` necesita `modelos_cache/`, que tampoco.
Sin estos ficheros en git, un clon nuevo no podría hornear las láminas ni
mezclar modelos.

`bosque.json` y `edificios.json` no llevan `generado_en`: regenerarlos exige
red, y estampar la hora de hoy sobre un fichero de hace días sería falso.
Lo llevarán la próxima vez que `osm_paisaje.py` los rehaga.
