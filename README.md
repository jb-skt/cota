# COTA · Baqueira Beret

**La montaña, de un vistazo.** Meteorología de montaña para esquiadores: el
tiempo por sector y por cota dibujado sobre el relieve real de la estación,
la previsión de los próximos días, qué dice cada modelo frente al modelo
propio de COTA y un plan del día para aprovechar la mejor nieve.

En producción: https://web-six-tan-25.vercel.app · se actualiza sola tres
veces al día.

Todo el desarrollo sigue el **libro de marca COTA** (Brand Book Studio).

---

## Qué tiene la página

| Sección | Qué cuenta | De dónde sale |
|---|---|---|
| Mini mundo | La estación de frente, con sol, nubes, niebla y precipitación de la hora elegida | relieve IGN + motor COTA |
| El día en la estación | Frase del día, mejor franja para subir, temperatura, rachas, precipitación, visibilidad y valoración hora a hora por sector | motor COTA |
| Tu plan del día | Recorrido subida a subida: remontes, bajadas, tiempos, colas, comida y vuelta al coche, según nivel y aparcamiento | motor COTA + sol por ladera + grafo OSM |
| Previsión | Tabla por sector y cota, cada hora o cada 3 h | motor COTA |
| Sector a sector | Las tres cotas de cada sector a la hora elegida | motor COTA |
| Modelos | Qué dicen GFS, IFS e ICON-EU en cada cota y qué dice COTA | motor COTA |
| Pistas y remontes | Inventario por sector; apertura «sin datos» hasta tener el parte oficial | OpenStreetMap |

Todo lo que es estimación propia va rotulado como tal en pantalla.

## Arrancar

Requisitos: Python 3.11+ y Node 18+.

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
npm install                                          # Playwright, para ver_mundo.js
python3 -m http.server 8420 --directory web          # → http://localhost:8420/
```

No hay paso de compilación: el frontend son módulos ES que el navegador carga tal cual.

## Datos

**Previsión** (automática; a mano: `./actualiza.sh`):

```bash
.venv/bin/python -m cota.ingesta --modelos gfs_0p25 --pasos $(seq -s, 0 1 78)
.venv/bin/python -m cota.ingesta --modelos ifs_oper_0p25 --pasos $(seq -s, 0 3 78)
.venv/bin/python -m cota.ingesta --modelos icon_eu --minimo --pasos $(seq -s, 0 3 78)
.venv/bin/python -m pipeline.export_prevision   # → web/datos/prevision.json
.venv/bin/python -m pipeline.export_modelos     # → web/datos/modelos.json
.venv/bin/python -m pipeline.nieve --exportar   # → web/datos/nieve_zonas.json
.venv/bin/python -m pipeline.comprueba_publicacion
```

El workflow `.github/workflows/prevision.yml` hace eso a las 05:10, 11:40,
17:10 y 23:10 UTC (una por pasada de los modelos) y publica en Vercel si la comprobación pasa. Detalle del motor en
`docs/MOTOR.md`.

**Relieve y geometría** (sólo si cambian el terreno, OSM o la proyección):

```bash
.venv/bin/python -m construccion.dem_descarga    # MDT05 del IGN → cache/dem/
.venv/bin/python -m construccion.export_mapa     # OSM → datos_internos/geometria.json
.venv/bin/python -m construccion.pistas_geojson  # → datos_internos/pistas|remontes.geojson
.venv/bin/python -m construccion.dem_lugares     # → datos_internos/lugares.geojson
.venv/bin/python -m construccion.osm_paisaje     # bosque y edificios
.venv/bin/python -m construccion.panorama        # → web/datos/panorama.json + ráster
.venv/bin/python -m construccion.relieve_render  # láminas de luz → web/datos/relieve/
.venv/bin/python -m construccion.solar --exportar
.venv/bin/python -m construccion.rutas_sol       # sol por pista + grafo → pistas_sol.json
```

## Estructura

```
web/            la página (Vercel despliega esta carpeta); web/datos/ sólo lo que carga el navegador
cota/           motor meteorológico: conectores, ingesta, descenso, consenso, licencias
pipeline/       lo que corre cada día
construccion/   relieve, geometría, sol y grafo de pistas
medicion/       validaciones contra observación (evidencia en datos_cota/*.json)
datos_internos/ entradas de construcción versionadas que no se publican
docs/           ROADMAP, MOTOR, COTA_MOUNTAIN_MODEL (validaciones), PANORAMA
tests/          pruebas de Python · ver_mundo.js: prueba visual de la página
```

## Pruebas

```bash
.venv/bin/python -m unittest discover -s tests -t .
node --test tests/*.test.mjs
node ver_mundo.js            # monta su propio sitio, con datos guardados y el reloj a su hora
```

Las tres corren solas en GitHub Actions en cada push y en cada pull request
(`.github/workflows/pruebas.yml`).

### Qué comprueba ver_mundo.js

Abre la página de verdad, recorre los seis estados,
comprueba invariantes, mide el ritmo de la animación y deja capturas en
`capturas/mundo/`.

Qué comprueba:

1. **Geografía** — Beret el primero por la izquierda, Bonaigua el último;
   proyección paralela; altitudes de las cimas.
2. **Relieve** — que el terreno ocupe el lienzo y que tenga contraste real
   (más de 55 niveles entre percentiles 10 y 90, medido con luz de día).
3. **Coherencia** — que la capa de nube no tape una cota que el dato da
   despejada; que no haya lluvia por encima de la cota de nieve; que de noche
   no haya sol; que el titular de cada ficha coincida con el del modelo.
4. **Escenarios del encargo** — que la inversión deje cumbres al sol con la
   base en niebla, y que la nevada localizada no se derrame sobre toda la
   estación.
5. **Rendimiento** — coste de dibujo por fotograma y ritmo de refresco.
6. **Panel de sector** — que se abra sin cambiar de página y que Escape lo
   cierre.
7. **Transición diaria** — nueve horas del día con la misma meteorología,
   comprobando que la silueta de la montaña no cambia. Los fotogramas quedan
   en `capturas/mundo/transicion/`.
8. **Móvil** — modo de recorrido horizontal y ausencia de desbordamiento.
9. **Consola** — cero errores.

Resultado actual: **0 fallos**.


## Cumplimiento del libro de marca

| Capítulo | Qué dice | Dónde está aplicado |
|---|---|---|
| 02 · Logotipo | Símbolo de **cinco líneas** que recuerdan curvas de nivel; sin degradados ni sombras | SVG en la cabecera de `index.html` |
| 03 · Color | Marino `#10243A`, azul señal `#1B6EF3`, hielo `#EDF4F8`, acero `#587083`, piedra `#37465B`, niebla `#C4D2DD` | tokens en `mundo/mundo.css`; no hay ningún color fuera del libro |
| 03 · Estado | Verde `#22C55E`, alerta `#F59E0B`, riesgo `#EF4444`, sin datos `#9BAABB`; **nunca sólo color** | pastillas con símbolo y palabra en `mundo/ui.js` |
| 04 · Tipografía | Barlow Light para display, Instrument Sans para datos e interfaz | `--fuente-titulo` / `--fuente-datos` |
| 06 · Pistas | Verde `#18A45B`, azul `#2672E8`, roja `#DC3E4C`, negra `#152A3E`. En el mini mundo van **en gris de bajo contraste**; el color aparece al activar la capa «Pistas» | `data-pistas="gris" \| "color"` sobre el SVG |
| 07 · Itinerarios | Ámbar `#D78E23` discontinuo | pistas con dificultad `freeride` |
| 08 · Remontes | Aéreo con línea continua y apoyos; arrastre con **línea discontinua**; el tipo no cambia por su estado | `data-arrastre` según el subtipo de OSM |
| 10 · Cartografía | Relieve, infraestructura y toponimia con jerarquías independientes; etiquetas subordinadas al relieve | capas 2, 3 y 4 del motor visual |
| 11 · Meteorología | Un mismo paisaje con múltiples atmósferas, principio de los fondos dinámicos de macOS; sol en cumbres con niebla en el valle | láminas de luz + capas atmosféricas |
| 11 · Datos | Etiquetar observación, previsión, estimación o demo, con fuente y hora | píldora de estado y categorías en `mundo/datos.js` |
| 12 · Atmósferas | 14 estados de referencia y un laboratorio para combinarlos | 14 presets + editor «Combinar condiciones» |

Lo que **no** cumple todavía, y conviene tenerlo escrito:

- Los **61 iconos SVG** del libro no están integrados: la portada usa iconos
  propios dibujados a mano para el tiempo y las métricas. Hay que sustituirlos
  por los del libro.
- La **proporción cromática** orientativa (54 % hielo, 26 % marino, 14 % acero)
  no se ha medido sobre la portada.
- La **escala tipográfica** por tokens (Display XL, H1, H2, Metric XL, Body,
  Label) está aplicada de forma aproximada con `clamp()`, no como tokens
  nombrados.

## Atribuciones y licencias

- **Relieve**: © Instituto Geográfico Nacional de España, MDT05. CC BY 4.0.
- **Pistas, remontes, bosque y topónimos**: © colaboradores de OpenStreetMap, ODbL.
- **Meteorología**: motor COTA sobre NOAA/NCEP (GFS), ECMWF (IFS, CC BY 4.0)
  y Deutscher Wetterdienst (ICON-EU, CC BY 4.0). Valores modificados por COTA.
- **Observación para validar**: Meteocat, XEMA, datos abiertos.

Las fuentes aparecen también en el pie de la página.

Este prototipo no sustituye al parte oficial de la estación ni a un boletín de
aludes.
