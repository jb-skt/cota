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

# Un modelo caído no tumba la actualización: el consenso sale con los que
# haya y lo dice (`miembros`). Si no hay NINGUNO reciente, export_prevision
# se niega a publicar.
"$PY" -m cota.ingesta --modelos gfs_0p25 --pasos "$horario" || echo "::warning::GFS no se ha podido ingerir"
"$PY" -m cota.ingesta --modelos ifs_oper_0p25 --pasos "$tres_horas" || echo "::warning::IFS no se ha podido ingerir"
"$PY" -m cota.ingesta --modelos icon_eu --minimo --pasos "$tres_horas" || echo "::warning::ICON-EU no se ha podido ingerir"

"$PY" export_prevision.py
"$PY" export_modelos.py
"$PY" nieve.py --exportar
"$PY" comprueba_publicacion.py
