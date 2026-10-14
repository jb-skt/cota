"""Persistencia de COTA sobre SQLite.

SQLite y no otra cosa porque viene en la biblioteca estándar, el volumen de
esta fase lo admite de sobra y no añade una dependencia que haya que
justificar. Cuando haya consultas concurrentes de usuarios reales habrá que
revisarlo; hoy sería coste sin beneficio.

Dos garantías que importan:

1. **Idempotencia.** Cada previsión tiene una clave determinista
   (`Prevision.clave`). Ejecutar dos veces la misma ingesta no duplica nada.
2. **Nunca se pisa una ejecución anterior.** Las pasadas se acumulan. Esto es
   lo que permitirá, en una fase posterior, preguntar «qué decía el modelo
   hace tres días» y medir su error.
"""
from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Iterable, Sequence

from .contrato import Prevision, Ejecucion, a_iso, ahora_utc

ESQUEMA = """
CREATE TABLE IF NOT EXISTS ejecuciones (
    run_id            TEXT PRIMARY KEY,
    provider_id       TEXT NOT NULL,
    model_id          TEXT NOT NULL,
    run_time_utc      TEXT NOT NULL,
    descubierta_en_utc TEXT NOT NULL,
    resolucion_grados REAL,
    estado            TEXT NOT NULL,
    pasos_disponibles TEXT,
    nota              TEXT
);
CREATE INDEX IF NOT EXISTS ix_ejec_modelo ON ejecuciones(model_id, run_time_utc DESC);

CREATE TABLE IF NOT EXISTS previsiones (
    clave             TEXT PRIMARY KEY,
    provider_id       TEXT NOT NULL,
    model_id          TEXT NOT NULL,
    run_id            TEXT NOT NULL,
    run_time_utc      TEXT NOT NULL,
    valid_time_utc    TEXT NOT NULL,
    ingested_at_utc   TEXT NOT NULL,
    latitude          REAL NOT NULL,
    longitude         REAL NOT NULL,
    elevation_m       REAL,
    variable          TEXT NOT NULL,
    value             REAL,
    unit              TEXT NOT NULL,
    quality_status    TEXT NOT NULL,
    source_reference  TEXT NOT NULL,
    derivation_method  TEXT,
    derivation_version TEXT,
    input_references   TEXT,
    FOREIGN KEY(run_id) REFERENCES ejecuciones(run_id)
);
CREATE INDEX IF NOT EXISTS ix_prev_consulta
    ON previsiones(model_id, latitude, longitude, variable, valid_time_utc);
CREATE INDEX IF NOT EXISTS ix_prev_run ON previsiones(run_id);
CREATE INDEX IF NOT EXISTS ix_prev_valid ON previsiones(valid_time_utc);

CREATE TABLE IF NOT EXISTS trabajos (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id        TEXT NOT NULL,
    iniciado_utc  TEXT NOT NULL,
    terminado_utc TEXT,
    estado        TEXT NOT NULL,
    filas         INTEGER DEFAULT 0,
    bytes         INTEGER DEFAULT 0,
    segundos      REAL DEFAULT 0,
    error         TEXT
);
"""


class Almacen:
    def __init__(self, ruta: Path | str):
        self.ruta = Path(ruta)
        self.ruta.parent.mkdir(parents=True, exist_ok=True)
        # Una conexión por hilo. SQLite no deja compartirlas entre hilos, y la
        # API sirve cada petición en el suyo. WAL permite lectores concurrentes
        # mientras la ingesta escribe.
        self._local = threading.local()
        self.cx.executescript(ESQUEMA)

    @property
    def cx(self) -> sqlite3.Connection:
        cx = getattr(self._local, "cx", None)
        if cx is None:
            cx = sqlite3.connect(self.ruta, isolation_level=None)
            cx.row_factory = sqlite3.Row
            cx.execute("PRAGMA journal_mode=WAL")
            cx.execute("PRAGMA foreign_keys=ON")
            cx.execute("PRAGMA busy_timeout=5000")
            self._local.cx = cx
        return cx

    def cerrar(self) -> None:
        cx = getattr(self._local, "cx", None)
        if cx is not None:
            cx.close()
            self._local.cx = None

    # ---------------------------------------------------------- ejecuciones
    def registra_ejecucion(self, e: Ejecucion) -> str:
        self.cx.execute(
            """INSERT INTO ejecuciones
               (run_id, provider_id, model_id, run_time_utc, descubierta_en_utc,
                resolucion_grados, estado, pasos_disponibles, nota)
               VALUES (?,?,?,?,?,?,?,?,?)
               ON CONFLICT(run_id) DO UPDATE SET
                 estado=excluded.estado,
                 pasos_disponibles=excluded.pasos_disponibles,
                 nota=excluded.nota""",
            (e.run_id, e.provider_id, e.model_id, a_iso(e.run_time_utc),
             a_iso(e.descubierta_en_utc), e.resolucion_grados, e.estado,
             json.dumps(list(e.pasos_disponibles)), e.nota))
        return e.run_id

    def marca_estado(self, run_id: str, estado: str, nota: str = "") -> None:
        self.cx.execute("UPDATE ejecuciones SET estado=?, nota=? WHERE run_id=?",
                        (estado, nota, run_id))

    def ejecucion(self, run_id: str) -> sqlite3.Row | None:
        return self.cx.execute("SELECT * FROM ejecuciones WHERE run_id=?",
                               (run_id,)).fetchone()

    def ultima_ejecucion(self, model_id: str) -> sqlite3.Row | None:
        return self.cx.execute(
            """SELECT * FROM ejecuciones WHERE model_id=? AND estado='completa'
               ORDER BY run_time_utc DESC LIMIT 1""", (model_id,)).fetchone()

    def ejecuciones(self, limite: int = 50) -> list[sqlite3.Row]:
        return self.cx.execute(
            "SELECT * FROM ejecuciones ORDER BY run_time_utc DESC LIMIT ?",
            (limite,)).fetchall()

    # ---------------------------------------------------------- previsiones
    def guarda(self, previsiones: Iterable[Prevision]) -> int:
        """Inserta ignorando duplicados. Devuelve cuántas filas son nuevas.

        `INSERT OR IGNORE` sobre la clave primaria determinista es lo que hace
        la ingesta idempotente sin necesidad de comprobar antes.
        """
        filas = []
        for p in previsiones:
            filas.append((
                p.clave, p.provider_id, p.model_id, p.run_id,
                a_iso(p.run_time_utc), a_iso(p.valid_time_utc),
                a_iso(p.ingested_at_utc), p.latitude, p.longitude, p.elevation_m,
                p.variable, p.value, p.unit, p.quality_status, p.source_reference,
                p.derivation_method, p.derivation_version,
                json.dumps(list(p.input_references)) if p.input_references else None))
        if not filas:
            return 0
        antes = self.cx.execute("SELECT COUNT(*) c FROM previsiones").fetchone()["c"]
        self.cx.executemany(
            """INSERT OR IGNORE INTO previsiones
               (clave, provider_id, model_id, run_id, run_time_utc, valid_time_utc,
                ingested_at_utc, latitude, longitude, elevation_m, variable, value,
                unit, quality_status, source_reference, derivation_method,
                derivation_version, input_references)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""", filas)
        despues = self.cx.execute("SELECT COUNT(*) c FROM previsiones").fetchone()["c"]
        return despues - antes

    def borra_run(self, run_id: str) -> int:
        """Elimina las previsiones de una pasada para reprocesarla.

        Hace falta porque la clave de identidad es determinista: si se corrige
        un fallo de código, los valores nuevos tienen la MISMA clave que los
        viejos y `INSERT OR IGNORE` los descartaría en silencio. Reprocesar es
        una acción explícita y queda registrada en la tabla de trabajos; no
        ocurre por defecto.
        """
        return self.cx.execute("DELETE FROM previsiones WHERE run_id=?",
                               (run_id,)).rowcount

    def borra_derivadas(self, metodo: str, run_id: str | None = None) -> int:
        """Elimina SÓLO lo que calculó COTA con un método dado, dejando
        intacto lo que publicó el modelo.

        Hace falta cuando cambia el método o lo que declara: la clave de
        identidad incluye `derivation_method` pero NO `derivation_version`, así
        que una corrección de la versión 1.0 a la 1.1 tendría la misma clave y
        `INSERT OR IGNORE` la descartaría en silencio. Ocurrió de verdad: la
        validación contra la XEMA demostró que la incertidumbre declarada en
        la 1.0 era demasiado estrecha, y las filas viejas seguían afirmándola.

        Borrar la pasada entera con `borra_run` no sirve aquí: se llevaría por
        delante la descarga del modelo, que no tiene nada que ver y volver a
        traerla cuesta red.
        """
        sql = "DELETE FROM previsiones WHERE derivation_method=?"
        args: list = [metodo]
        if run_id:
            sql += " AND run_id=?"
            args.append(run_id)
        return self.cx.execute(sql, args).rowcount

    def consulta(self, *, model_id: str | None = None, variable: str | None = None,
                 lat: float | None = None, lon: float | None = None,
                 desde: datetime | None = None, hasta: datetime | None = None,
                 run_id: str | None = None, solo_validas: bool = True,
                 limite: int = 5000) -> list[sqlite3.Row]:
        donde, args = [], []
        if model_id:
            donde.append("model_id=?"); args.append(model_id)
        if variable:
            donde.append("variable=?"); args.append(variable)
        if lat is not None and lon is not None:
            donde.append("ABS(latitude-?)<0.0001 AND ABS(longitude-?)<0.0001")
            args += [lat, lon]
        if desde:
            donde.append("valid_time_utc>=?"); args.append(a_iso(desde))
        if hasta:
            donde.append("valid_time_utc<=?"); args.append(a_iso(hasta))
        if run_id:
            donde.append("run_id=?"); args.append(run_id)
        if solo_validas:
            donde.append("quality_status IN ('ok','sospechoso')")
        sql = "SELECT * FROM previsiones"
        if donde:
            sql += " WHERE " + " AND ".join(donde)
        sql += " ORDER BY valid_time_utc, model_id LIMIT ?"
        args.append(limite)
        return self.cx.execute(sql, args).fetchall()

    def ultima_actualizacion(self) -> str | None:
        r = self.cx.execute("SELECT MAX(ingested_at_utc) m FROM previsiones").fetchone()
        return r["m"] if r else None

    # ------------------------------------------------------------- trabajos
    def abre_trabajo(self, run_id: str) -> int:
        cur = self.cx.execute(
            "INSERT INTO trabajos (run_id, iniciado_utc, estado) VALUES (?,?,?)",
            (run_id, a_iso(ahora_utc()), "en_curso"))
        return cur.lastrowid

    def cierra_trabajo(self, id_: int, estado: str, filas: int = 0, bytes_: int = 0,
                       segundos: float = 0.0, error: str = "") -> None:
        self.cx.execute(
            """UPDATE trabajos SET terminado_utc=?, estado=?, filas=?, bytes=?,
               segundos=?, error=? WHERE id=?""",
            (a_iso(ahora_utc()), estado, filas, bytes_, segundos, error, id_))

    def trabajos(self, limite: int = 30) -> list[sqlite3.Row]:
        return self.cx.execute(
            "SELECT * FROM trabajos ORDER BY id DESC LIMIT ?", (limite,)).fetchall()

    # ------------------------------------------------------------ retención
    def aplica_retencion(self, dias_previsiones: int = 30,
                         dias_ejecuciones: int = 90) -> dict[str, int]:
        """Política de retención documentada.

        - Previsiones: 30 días. Suficiente para verificar modelos a corto y
          medio plazo sin que la base crezca sin control.
        - Ejecuciones: 90 días, porque son filas pequeñas y conservan la
          procedencia.

        No borra la última ejecución completa de cada modelo, pase lo que pase:
        es la que se sirve cuando un proveedor está caído.
        """
        corte_p = a_iso(ahora_utc() - timedelta(days=dias_previsiones))
        corte_e = a_iso(ahora_utc() - timedelta(days=dias_ejecuciones))
        protegidas = [r["run_id"] for r in self.cx.execute(
            """SELECT run_id FROM ejecuciones e WHERE estado='completa'
               AND run_time_utc = (SELECT MAX(run_time_utc) FROM ejecuciones
                                   WHERE model_id=e.model_id AND estado='completa')""")]
        marcas = ",".join("?" * len(protegidas)) or "''"
        borradas_p = self.cx.execute(
            f"""DELETE FROM previsiones WHERE valid_time_utc < ?
                AND run_id NOT IN ({marcas})""",
            [corte_p, *protegidas]).rowcount
        borradas_e = self.cx.execute(
            f"""DELETE FROM ejecuciones WHERE run_time_utc < ?
                AND run_id NOT IN ({marcas})
                AND run_id NOT IN (SELECT DISTINCT run_id FROM previsiones)""",
            [corte_e, *protegidas]).rowcount
        return {"previsiones_borradas": borradas_p, "ejecuciones_borradas": borradas_e}

    def tamano_mb(self) -> float:
        return round(self.ruta.stat().st_size / 1_048_576, 3) if self.ruta.exists() else 0.0

    def estadisticas(self) -> dict:
        c = self.cx.execute("""SELECT COUNT(*) filas,
                                      COUNT(DISTINCT run_id) ejecuciones,
                                      COUNT(DISTINCT model_id) modelos,
                                      MIN(valid_time_utc) desde,
                                      MAX(valid_time_utc) hasta
                               FROM previsiones""").fetchone()
        return {"filas": c["filas"], "ejecuciones": c["ejecuciones"],
                "modelos": c["modelos"], "desde": c["desde"], "hasta": c["hasta"],
                "tamano_mb": self.tamano_mb()}
