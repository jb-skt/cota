#!/usr/bin/env bash
# COTA · actualización completa de la previsión.
#
# Lo que hace, en orden: ingiere la última pasada de GFS, IFS e ICON-EU,
# exporta lo que lee la web (prevision.json, modelos.json, nieve_zonas.json)
# y comprueba que el resultado se puede publicar. Si algo de eso falla, sale
# con error y NO se publica: la web se queda con la última versión buena,
# que dice en pantalla de qué hora es.
#
# Lo usa el workflow programado (.github/workflows/prevision.yml) y sirve
# igual a mano:  ./actualiza.sh
set -euo pipefail
cd "$(dirname "$0")"
PY="${PYTHON:-python3}"
[ -x .venv/bin/python ] && [ -z "${PYTHON:-}" ] && PY=.venv/bin/python

# Pasos que se piden. Lo que publica cada modelo, comprobado en sus servidores
# el 2026-10-15 (ver docs/MOTOR.md → «Horizonte»):
#   GFS      todas las pasadas: cada hora hasta 120 h, cada 3 h hasta 384 h
#   IFS      00/12Z: cada 3 h hasta 144 h, cada 6 h hasta 360 h
#            06/18Z: cada 3 h hasta 144 h, y NADA más allá
#   ICON-EU  cada hora hasta 78 h, cada 3 h hasta 120 h
# Días 1–3 (hasta 78 h) como siempre: GFS cada hora, IFS e ICON-EU cada 3 h.
# Días 4–14 a 6 h: es el paso más fino que tienen los tres en todo el tramo y
# lo que pinta la web. 348 h cubre el día 14 aunque haya que tirar de la
# pasada anterior. Del IFS sólo se toman las pasadas 00/12Z (las otras acaban
# en 144 h). Un paso que el modelo no publica se salta sin error: no se inventa.
horario=$(seq -s, 0 1 78)       # GFS publica cada hora
tres_horas=$(seq -s, 0 3 78)    # IFS e ICON-EU, cada 3 h
seis_horas=$(seq -s, 84 6 348)  # días 4–14
seis_icon=$(seq -s, 84 6 120)   # ICON-EU acaba en 120 h

# Los tres modelos se ingieren A LA VEZ: cada uno espera a su servidor
# (NOAA, ECMWF, DWD) y en serie se sumaban los tiempos. La base SQLite está en
# modo WAL y aguanta tres escritores.
#
# Un modelo caído no tumba la actualización: el consenso sale con los que
# haya y lo dice (`miembros`). Si no hay NINGUNO reciente, export_prevision
# se niega a publicar, y comprueba_publicacion exige al menos dos.
mkdir -p registros
"$PY" -m cota.ingesta --modelos gfs_0p25 --pasos "$horario,$seis_horas" > registros/gfs.log 2>&1 & gfs=$!
"$PY" -m cota.ingesta --modelos ifs_oper_0p25 --pasos "$tres_horas,$seis_horas" > registros/ifs.log 2>&1 & ifs=$!
"$PY" -m cota.ingesta --modelos icon_eu --minimo --pasos "$tres_horas,$seis_icon" > registros/icon.log 2>&1 & icon=$!
for m in gfs ifs icon; do
  wait "${!m}" || echo "::warning::$m no se ha podido ingerir"
  echo "── $m"; tail -n 4 "registros/$m.log"
done

# La caché HTTP guarda cada GRIB descargado (~1,2 GB por actualización). Sólo
# sirve para reintentar sin volver a bajar: lo de hace más de dos días sobra.
find datos_cota/cache_http -type f -mtime +2 -delete 2>/dev/null || true

# El parte resumido de ATUDEM (pipeline/parte_atudem.py): una petición para
# Baqueira, Astún-Candanchú y Sierra Nevada. Va antes de las exportaciones:
# la nieve acumulada de las dos últimas sale de aquí. Si falla, cada
# parte_atudem.json lo dice y la previsión sale igual.
"$PY" -m pipeline.parte_atudem || echo "::warning::El parte de ATUDEM no se ha podido actualizar."
"$PY" -m pipeline.export_prevision
"$PY" -m pipeline.export_modelos
"$PY" -m pipeline.nieve --exportar
# El parte de Baqueira (pipeline/parte.py). Mientras la estación no lo
# autorice no pide nada y escribe «pendiente»; si falla, la previsión sale igual.
"$PY" -m pipeline.parte || echo "::warning::El parte de Baqueira no se ha podido actualizar."
# MeteoAran (pipeline/meteoaran.py, D-24): su previsión escrita, al lado de
# la de COTA en Modelos. Si su web no responde, la previsión sale igual.
"$PY" -m pipeline.meteoaran || echo "::warning::MeteoAran no se ha podido actualizar."
"$PY" -m pipeline.comprueba_publicacion

# El boletín de aludes del Pirineo aragonés (pipeline/boletin_aludes.py), para
# Travesía y Planifica de Tena, Benasque y Aragón. Una petición. Si falla, el
# fichero lo dice sin dar ningún grado, y si ni siquiera se puede escribir se
# borra: la web enlaza el oficial. La previsión sale igual.
"$PY" -m pipeline.boletin_aludes || { rm -f web/datos/aludes_aragon.json; echo "::warning::El boletín de aludes no se ha podido actualizar."; }

# Segunda estación (Formigal-Panticosa): misma ingesta, otra exportación.
# Nunca bloquea Baqueira. Si no pasa la comprobación se borra y la portada
# de Formigal dice que no hay previsión: mejor eso que una rota o de otro día.
formigal=web/datos/formigal-panticosa/prevision.json
# Su nieve acumulada sale del parte de la estación (pipeline/parte_aramon.py),
# que va antes. Mientras la fuente esté pendiente no pide nada.
"$PY" -m pipeline.parte_aramon || echo "::warning::El parte de Formigal-Panticosa no se ha podido actualizar."
# Completa desde el 2026-12-14: también Modelos y la nieve por zona.
fp=web/datos/formigal-panticosa
if ! { "$PY" -m pipeline.export_prevision --estacion formigal-panticosa \
       && "$PY" -m pipeline.export_modelos --estacion formigal-panticosa \
       && "$PY" -m pipeline.nieve --exportar --estacion formigal-panticosa \
       && "$PY" -m pipeline.comprueba_publicacion --estacion formigal-panticosa; }; then
  echo "::warning::La previsión de Formigal-Panticosa ha fallado en esta actualización."
  rm -f "$formigal" "$fp/modelos.json" "$fp/nieve_zonas.json"
fi

# Tercera estación (Sierra Nevada): como Formigal, y además Modelos y la nieve
# por zona, que usan el plan y la página de Modelos. Si algo falla se borran
# los tres: los que trae el repositorio son de otro día.
sierra=web/datos/sierra-nevada
if ! { "$PY" -m pipeline.export_prevision --estacion sierra-nevada \
       && "$PY" -m pipeline.export_modelos --estacion sierra-nevada \
       && "$PY" -m pipeline.nieve --exportar --estacion sierra-nevada \
       && "$PY" -m pipeline.comprueba_publicacion --estacion sierra-nevada; }; then
  echo "::warning::La previsión de Sierra Nevada ha fallado en esta actualización."
  rm -f "$sierra/prevision.json" "$sierra/modelos.json" "$sierra/nieve_zonas.json"
fi

# Grandvalira (2026-12-14): como Sierra Nevada, con Modelos y nieve por zona.
gv=web/datos/grandvalira
if ! { "$PY" -m pipeline.export_prevision --estacion grandvalira \
       && "$PY" -m pipeline.export_modelos --estacion grandvalira \
       && "$PY" -m pipeline.nieve --exportar --estacion grandvalira \
       && "$PY" -m pipeline.comprueba_publicacion --estacion grandvalira; }; then
  echo "::warning::La previsión de Grandvalira ha fallado en esta actualización."
  rm -f "$gv/prevision.json" "$gv/modelos.json" "$gv/nieve_zonas.json"
fi

# Astún-Candanchú (completa desde el 2026-12-14): como Grandvalira.
ac=web/datos/astun-candanchu
if ! { "$PY" -m pipeline.export_prevision --estacion astun-candanchu \
       && "$PY" -m pipeline.export_modelos --estacion astun-candanchu \
       && "$PY" -m pipeline.nieve --exportar --estacion astun-candanchu \
       && "$PY" -m pipeline.comprueba_publicacion --estacion astun-candanchu; }; then
  echo "::warning::La previsión de Astún-Candanchú ha fallado en esta actualización."
  rm -f "$ac/prevision.json" "$ac/modelos.json" "$ac/nieve_zonas.json"
fi

# Cerler (completa desde el 2026-12-14): como Formigal. Su nieve acumulada
# sale de su parte, que publica Aramón.
"$PY" -m pipeline.parte_aramon --estacion cerler || echo "::warning::El parte de Cerler no se ha podido actualizar."
ce=web/datos/cerler
if ! { "$PY" -m pipeline.export_prevision --estacion cerler \
       && "$PY" -m pipeline.export_modelos --estacion cerler \
       && "$PY" -m pipeline.nieve --exportar --estacion cerler \
       && "$PY" -m pipeline.comprueba_publicacion --estacion cerler; }; then
  echo "::warning::La previsión de Cerler ha fallado en esta actualización."
  rm -f "$ce/prevision.json" "$ce/modelos.json" "$ce/nieve_zonas.json"
fi

# Partes de las demás estaciones (pipeline/partes_estacion.py). Cada lector
# está escrito y probado, pero con candado: mientras su fuente siga
# PENDIENTE en cota/registro.py no pide nada.
"$PY" -m pipeline.partes_estacion || echo "::warning::Los partes de estación no se han podido actualizar."

# Una página por estación para el buscador (formigal.html, sierra-nevada.html)
# y el mapa del sitio, sacados de index.html (pipeline/paginas_estacion.mjs).
# Si falla, la previsión se publica igual, sin esas páginas.
node pipeline/paginas_estacion.mjs || echo "::warning::Las páginas de estación no se han podido generar."
