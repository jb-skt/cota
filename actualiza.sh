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

horario=$(seq -s, 0 1 78)       # GFS publica cada hora
tres_horas=$(seq -s, 0 3 78)    # IFS e ICON-EU, cada 3 h

# Los tres modelos se ingieren A LA VEZ: cada uno espera a su servidor
# (NOAA, ECMWF, DWD) y en serie se sumaban los tiempos. La base SQLite está en
# modo WAL y aguanta tres escritores.
#
# Un modelo caído no tumba la actualización: el consenso sale con los que
# haya y lo dice (`miembros`). Si no hay NINGUNO reciente, export_prevision
# se niega a publicar, y comprueba_publicacion exige al menos dos.
mkdir -p registros
"$PY" -m cota.ingesta --modelos gfs_0p25 --pasos "$horario" > registros/gfs.log 2>&1 & gfs=$!
"$PY" -m cota.ingesta --modelos ifs_oper_0p25 --pasos "$tres_horas" > registros/ifs.log 2>&1 & ifs=$!
"$PY" -m cota.ingesta --modelos icon_eu --minimo --pasos "$tres_horas" > registros/icon.log 2>&1 & icon=$!
for m in gfs ifs icon; do
  wait "${!m}" || echo "::warning::$m no se ha podido ingerir"
  echo "── $m"; tail -n 4 "registros/$m.log"
done

# La caché HTTP guarda cada GRIB descargado (~700 MB por actualización). Sólo
# sirve para reintentar sin volver a bajar: lo de hace más de dos días sobra.
find datos_cota/cache_http -type f -mtime +2 -delete 2>/dev/null || true

"$PY" -m pipeline.export_prevision
"$PY" -m pipeline.export_modelos
"$PY" -m pipeline.nieve --exportar
"$PY" -m pipeline.comprueba_publicacion
