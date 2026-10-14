"""Escritura de artefactos: atómica y con su hora de generación en UTC.

Dos tareas de la Fase 1 del roadmap viven aquí:

1.4 · **`generado_en` en todos los artefactos.** Cada fichero que llega a
      `web/datos/` dice cuándo se generó, en UTC y con sufijo `Z`. Diez no lo
      decían; otros cinco lo daban en hora local (`+02:00`). La hora local no
      es incorrecta, pero el contrato del proyecto es UTC con sufijo y el
      proyecto ya pagó una vez por mezclar zonas.

1.5 · **Escritura atómica.** Se escribe en un temporal del MISMO directorio y
      se sustituye con `os.replace`, que en POSIX es atómico. Un fallo a mitad
      —red caída, disco lleno, Ctrl-C— deja el fichero anterior intacto, nunca
      uno truncado. Un JSON a medias no falla al escribirse: falla al leerse,
      en el navegador del usuario, horas después.

      El temporal va en el mismo directorio porque `os.replace` sólo es
      atómico dentro de un mismo sistema de ficheros. En `/tmp` podría no
      serlo.
"""
from __future__ import annotations

import json
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable


def ahora_utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def a_utc_iso(valor: str) -> str:
    """Normaliza una marca ISO con zona a UTC con sufijo `Z`.

    Conserva el INSTANTE: sólo cambia cómo se escribe. Una marca sin zona se
    rechaza en vez de suponer cuál era, que es justo el error que el proyecto
    ya cometió una vez.
    """
    d = datetime.fromisoformat(str(valor).replace("Z", "+00:00"))
    if d.tzinfo is None:
        raise ValueError(f"generado_en sin zona horaria: {valor!r}. "
                         "No se adivina; el script que lo genera debe dar UTC.")
    return d.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _atomica(destino: Path | str, escribe: Callable[[Path], None]) -> Path:
    destino = Path(destino)
    destino.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=destino.parent,
                               prefix=f".{destino.name}.", suffix=".parcial")
    os.close(fd)
    tmp = Path(tmp)
    try:
        escribe(tmp)
        with open(tmp, "rb") as f:
            os.fsync(f.fileno())          # en disco antes de sustituir
        os.replace(tmp, destino)
    except BaseException:
        tmp.unlink(missing_ok=True)       # nada a medias se queda atrás
        raise
    return destino


def escribe_texto(destino: Path | str, texto: str, encoding: str = "utf-8") -> Path:
    return _atomica(destino, lambda t: t.write_text(texto, encoding=encoding))


def escribe_bytes(destino: Path | str, datos: bytes) -> Path:
    return _atomica(destino, lambda t: t.write_bytes(datos))


def escribe_json(destino: Path | str, objeto: Any, *, marca: bool = True,
                 **dumps: Any) -> Path:
    """JSON atómico. Si es un diccionario y `marca`, lleva `generado_en`.

    Si el objeto ya trae `generado_en`, se respeta el instante y sólo se pasa a
    UTC. Si no lo trae, se pone el de ahora. En GeoJSON va como miembro de
    primer nivel, que la especificación admite (RFC 7946 §6.1) y MapLibre
    ignora.

    `marca=False` es para cachés de datos de origen, que no son artefactos: su
    contenido debe ser lo que devolvió la fuente, sin añadidos.
    """
    if marca and isinstance(objeto, dict):
        g = objeto.get("generado_en")
        objeto = {**objeto, "generado_en": a_utc_iso(g) if g else ahora_utc_iso()}
    dumps.setdefault("ensure_ascii", False)
    texto = json.dumps(objeto, **dumps)
    return escribe_texto(destino, texto)


def guarda_imagen(img, destino: Path | str, formato: str, **opciones: Any) -> Path:
    """Imagen de PIL, atómica.

    El formato se pasa EXPLÍCITO: PIL lo deduce de la extensión, y el temporal
    acaba en `.parcial`. Sin esto, PIL fallaría o, peor, escribiría otro
    formato.
    """
    return _atomica(destino, lambda t: img.save(t, formato, **opciones))
