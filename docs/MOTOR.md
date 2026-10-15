# Motor COTA · cómo funciona

El motor meteorológico propio (`cota/`). Toda la meteorología de la web sale
de aquí; no se usa ningún reempaquetador (Open-Meteo sólo queda como contraste
en `medicion/comparativa_pipelines.py`).

## Flujo

```
cota.ingesta           GFS · IFS · ICON-EU  →  datos_cota/cota.sqlite
pipeline.export_prevision   → web/datos/prevision.json   (lo que pinta la web)
pipeline.export_modelos     → web/datos/modelos.json     (sección «Modelos»)
pipeline.nieve --exportar   → web/datos/nieve_zonas.json (estado estimado)
pipeline.comprueba_publicacion   → si algo no cuadra, no se publica
```

Y en el workflow, después (no bloquea la publicación):

```
pipeline.archiva_verificacion     → verificacion/archivo/AAAA/MM/*.json.gz  (rama `verificacion`)
medicion.verificacion_consenso    → verificacion/resultado.json             (rama `verificacion`)
```

Todo lo primero lo hace `./actualiza.sh`, y lo ejecuta solo el workflow
`.github/workflows/prevision.yml` cuatro veces al día (05:10, 11:40, 17:10 y 23:10 UTC,
una por pasada de los modelos),
que además despliega en Vercel. Cada ejecución arranca con la base vacía: sólo
hacen falta las últimas pasadas.

## Modelos y licencias

| Modelo | Organismo | Rejilla | Pasos que se ingieren | Licencia |
|---|---|---|---|---|
| GFS 0,25° | NOAA/NCEP (NOMADS, filtro GRIB) | ~28 km | cada hora, 0–78 h | Dominio público |
| IFS 0,25° | ECMWF Open Data (rangos por `.index`) | ~28 km | cada 3 h, 0–78 h | CC BY 4.0 |
| ICON-EU | DWD (un fichero bz2 por campo) | ~7 km | cada 3 h, 0–78 h; sólo pasadas 00/06/12/18 | CC BY 4.0 |

`cota/registro.py` es la puerta de licencias: la ingesta se niega a usar una
fuente que no esté APROBADA. SnowSure está RECHAZADA (no se usa nunca).
Meteocat (XEMA) está aprobada para validación; AEMET no sirve para esto.
Météo-France (AROME) está pendiente: falta el `client_secret` de OAuth2.

Variables por modelo: temperatura 2 m, punto de rocío, viento, rachas (IFS:
`10fg`), dirección, precipitación (acumulada → intensidad), nubosidad total;
GFS e ICON-EU además nubosidad baja/media/alta, visibilidad e isocero; y el
perfil vertical (925/900/850/700 hPa) y la orografía de cada modelo.

## De los modelos a la previsión (`pipeline/export_prevision.py`)

1. **Descenso a la cota real** de cada uno de los 12 puntos (4 sectores × 3
   cotas, estaciones de remonte reales con altitud del MDT05) con el perfil
   vertical del propio modelo (`cota/descenso.py`). Validado contra la XEMA:
   ver `docs/COTA_MOUNTAIN_MODEL.md` §5.1.
2. **Eje horario**: GFS publica cada hora; IFS e ICON-EU cada 3 h y entre medias
   se interpola (lineal; dirección por componentes; visibilidad en escala
   logarítmica). Precipitación y rachas valen para todo su intervalo. Nunca se
   rellena un hueco de más de 3 h.
3. **Consenso COTA** por mediana (`cota/consenso.py`). Visibilidad: mediana en
   escala logarítmica (200 m y 20 km dan 2 km, no 10). Fase de la
   precipitación con la temperatura EN LA COTA: lluvia ≥ +1,5 °C (medido),
   nieve ≤ +0,5 °C (convención). Nieve en cm: 10:1.
4. `prevision.json` lleva `horas` (reloj de Madrid) y `horas_utc`, la pasada
   de cada modelo, `miembros` (cuántos modelos entran a cada hora) y la
   explicación de cada variable.

## Verificación: el archivo propio

La base se tira al acabar cada ejecución, y el DWD no guarda histórico de
ICON-EU. Para poder medir el consenso hace falta guardar lo previsto, así que:

- La ingesta completa (sin `--estaciones`) incluye los **7 termómetros
  operativos de la XEMA** como puntos (`cota.estaciones.puntos_verificacion`).
  No cuesta descarga: caen dentro del recorte del GFS, y el IFS e ICON-EU
  bajan el campo entero.
- `pipeline.archiva_verificacion` guarda, por actualización, los valores
  **crudos** de cada modelo en esos puntos (temperatura, orografía, perfil,
  viento, precipitación…) y las pasadas usadas. Crudos a propósito: cualquier
  versión futura del descenso se puede volver a medir sobre todo el archivo.
  ~10–20 KB comprimidos por actualización. gzip determinista: repetir no
  genera commit.
- `medicion.verificacion_consenso` baja la observación de la XEMA y compara
  cada modelo, la mediana COTA y la media simple en los mismos casos, por
  plazo, por termómetro y por nivel de acuerdo entre modelos.
- El workflow monta la rama `verificacion` en `verificacion/` con
  `git worktree`, añade el archivo y el resultado, y la sube. Es lo único que
  escribe en el repositorio (`contents: write`), y nunca en `main`.

Consultarlo en local:

```bash
git fetch origin verificacion && git worktree add verificacion origin/verificacion
.venv/bin/python -m medicion.verificacion_consenso            # → datos_cota/verificacion_consenso.json
```

## Costes de una actualización

GFS ~0,7 MB (2 min), IFS ~235 MB (2–10 min; el ECMWF da 429 en la hora punta
tras publicar la 00Z), ICON-EU ~450 MB (2 min en paralelo). En GitHub Actions
la actualización completa tarda ~11 min. La caché HTTP
(`datos_cota/cache_http/`) guarda cada descarga; `actualiza.sh` borra lo de
más de dos días.

## Robustez

- Si la última pasada de un modelo falla, la ingesta prueba con la anterior.
- Un 429 espera `Retry-After` o 10–40 s antes de reintentar.
- Un modelo caído no tumba la actualización: el consenso sale con los demás.
- `comprueba_publicacion` exige: previsión que empieza hoy, ≥ 36 h, 4
  sectores, temperaturas plausibles, mediana de ≥ 2 modelos y pasadas de
  menos de 36 h. Si no, no se publica y la web conserva la última buena.

## Trampas conocidas

- eccodes necesita un fichero real en disco, no `BytesIO`.
- Longitudes: módulo 360 en GFS/IFS; el sentido de barrido en latitud se LEE del GRIB.
- NOMADS manda dos mensajes de precipitación por paso: se usa el total desde
  la pasada (`startStep == 0`). TCDC llega instantánea y promediada: manda la instantánea.
- GFS e ICON-EU publican la nubosidad en %; el IFS en fracción.
- ICON-EU: `hzerocl` = 0 significa «no definido». Las pasadas 03/09/15/21Z no
  llegan a 72 h. El directorio de cada hora se sobrescribe: comprobar la fecha.
- IFS: `z` es geopotencial (÷ g); no hay 900 hPa (se usa 925); la orografía sólo
  está en el paso 0.
- A 0,25° toda Baqueira cae en una o dos celdas: los 12 puntos de GFS/IFS se
  diferencian por el descenso, no por la celda.
