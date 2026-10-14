"""API meteorológica interna de COTA.

Sobre `http.server` de la biblioteca estándar: el repositorio no tenía API ni
framework de backend, y meter uno ahora sería una dependencia sin justificar
para lo que esta fase necesita. Cuando haya concurrencia real habrá que
revisarlo; está anotado en el informe.

Principio: **el frontend nunca ve un GRIB**. Recibe JSON con el dato y los
metadatos suficientes para saber de dónde sale, de qué pasada, con qué validez
y con qué antigüedad.

Rutas:
  GET /salud
  GET /fuentes
  GET /estaciones
  GET /estaciones/<id>
  GET /previsiones?estacion=&modelo=&variable=&lat=&lon=&desde=&hasta=&limite=
  GET /ejecuciones
  GET /estado

Uso:
    .venv/bin/python -m cota.api --puerto 8130
"""
from __future__ import annotations

import argparse
import json
import urllib.parse
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from .almacen import Almacen
from .contrato import a_iso, ahora_utc
from .estaciones import catalogo
from .registro import FUENTES

RAIZ = Path(__file__).resolve().parent.parent
BD = RAIZ / "datos_cota" / "cota.sqlite"

# Antigüedad máxima que se considera utilizable. Más allá, el dato se sirve
# igualmente pero MARCADO como caducado: es mejor un dato viejo y etiquetado
# que un hueco o, peor, un valor inventado.
ANTIGUEDAD_MAXIMA_H = 12.0

# Caché de respuestas en memoria. Las previsiones sólo cambian cuando entra
# una pasada nueva, así que repetir la consulta no debe volver a tocar la BD.
_CACHE: dict[str, tuple[float, dict]] = {}
_CACHE_TTL = 120.0


def _antiguedad_h(iso: str | None) -> float | None:
    if not iso:
        return None
    try:
        t = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    except ValueError:
        return None
    return round((ahora_utc() - t).total_seconds() / 3600.0, 2)


class Manejador(BaseHTTPRequestHandler):
    almacen: Almacen = None          # inyectado por `sirve`
    protocol_version = "HTTP/1.1"

    # -------------------------------------------------------------- ayudas
    def _json(self, cuerpo: dict, codigo: int = 200) -> None:
        datos = json.dumps(cuerpo, ensure_ascii=False, indent=1).encode()
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(datos)))
        self.send_header("Cache-Control", "public, max-age=120")
        self.end_headers()
        self.wfile.write(datos)

    def log_message(self, formato, *args):
        pass                                   # silencio: ya hay métricas

    # --------------------------------------------------------------- rutas
    def do_GET(self):  # noqa: N802
        u = urllib.parse.urlparse(self.path)
        q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
        ruta = u.path.rstrip("/") or "/"
        try:
            if ruta == "/salud":
                return self._json({"estado": "ok", "hora_utc": a_iso(ahora_utc())})
            if ruta == "/fuentes":
                return self._json(self._fuentes())
            if ruta == "/estaciones":
                return self._json(self._estaciones())
            if ruta.startswith("/estaciones/"):
                return self._json(self._estacion(ruta.split("/")[-1]))
            if ruta == "/previsiones":
                return self._json(self._previsiones(q))
            if ruta == "/ejecuciones":
                return self._json(self._ejecuciones())
            if ruta == "/estado":
                return self._json(self._estado())
            return self._json({"error": "ruta desconocida", "ruta": ruta}, 404)
        except KeyError as e:
            return self._json({"error": "no encontrado", "detalle": str(e)}, 404)
        except ValueError as e:
            return self._json({"error": "parámetro inválido", "detalle": str(e)}, 400)
        except Exception as e:                    # nunca una traza al cliente
            return self._json({"error": "fallo interno", "detalle": str(e)[:200]}, 500)

    # ------------------------------------------------------------ handlers
    def _fuentes(self) -> dict:
        return {"fuentes": [
            {"provider_id": f.provider_id, "nombre": f.nombre,
             "organismo": f.organismo, "licencia": f.licencia, "estado": f.estado,
             "atribucion": f.atribucion_requerida, "verificado_en": f.verificado_en,
             "modelos": list(f.modelos)}
            for f in FUENTES.values()]}

    def _estaciones(self) -> dict:
        return {"estaciones": [
            {"id": e.id, "nombre": e.nombre, "pais": e.pais, "region": e.region,
             "zona_horaria": e.zona_horaria, "puntos": len(e.puntos),
             "fuente": e.fuente, "nota": e.nota}
            for e in catalogo().values()]}

    def _estacion(self, eid: str) -> dict:
        e = catalogo()[eid]
        return {"id": e.id, "nombre": e.nombre, "pais": e.pais, "region": e.region,
                "zona_horaria": e.zona_horaria, "fuente": e.fuente, "nota": e.nota,
                "puntos": [{"id": p.id, "nombre": p.nombre, "lat": p.lat,
                            "lon": p.lon, "altitud_m": p.altitud_m,
                            "sector": p.sector, "exposicion": p.exposicion,
                            "fuente_coordenada": p.fuente_coordenada,
                            "fuente_altitud": p.fuente_altitud}
                           for p in e.puntos]}

    def _previsiones(self, q: dict) -> dict:
        clave = json.dumps(q, sort_keys=True)
        import time
        ahora = time.time()
        if clave in _CACHE and ahora - _CACHE[clave][0] < _CACHE_TTL:
            cacheada = dict(_CACHE[clave][1])
            cacheada["cache"] = "acierto"
            return cacheada

        lat = lon = None
        puntos_meta: list[dict] = []
        if "estacion" in q:
            e = catalogo()[q["estacion"]]
            puntos_meta = [{"id": p.id, "nombre": p.nombre, "lat": p.lat,
                            "lon": p.lon, "altitud_m": p.altitud_m,
                            "sector": p.sector} for p in e.puntos]
        if "lat" in q and "lon" in q:
            lat, lon = float(q["lat"]), float(q["lon"])

        desde = datetime.fromisoformat(q["desde"].replace("Z", "+00:00")) if "desde" in q else None
        hasta = datetime.fromisoformat(q["hasta"].replace("Z", "+00:00")) if "hasta" in q else None

        filas = []
        objetivos = [(lat, lon)] if lat is not None else \
                    [(p["lat"], p["lon"]) for p in puntos_meta] or [(None, None)]
        for la, lo in objetivos:
            filas += self.almacen.consulta(
                model_id=q.get("modelo"), variable=q.get("variable"),
                lat=la, lon=lo, desde=desde, hasta=hasta,
                limite=int(q.get("limite", 2000)))

        ultima = self.almacen.ultima_actualizacion()
        antig = _antiguedad_h(ultima)
        respuesta = {
            "consulta": q,
            "metadatos": {
                "generado_utc": a_iso(ahora_utc()),
                "ultima_ingesta_utc": ultima,
                "antiguedad_horas": antig,
                "caducado": antig is not None and antig > ANTIGUEDAD_MAXIMA_H,
                "antiguedad_maxima_h": ANTIGUEDAD_MAXIMA_H,
                "aviso": ("Previsión de modelo numérico, no observación. "
                          "Los valores son los que publica el modelo, sin "
                          "corrección de COTA salvo que `derivation_method` "
                          "indique lo contrario."),
                # Se atribuye lo que de verdad ha contribuido a ESTA
                # respuesta, no el catálogo entero. Citar una fuente que no
                # ha aportado nada no incumple su licencia, pero desdibuja de
                # dónde sale cada número, que es justo lo que la atribución
                # existe para decir. Ejemplo real: Meteocat está aprobada y se
                # usa para validar, no para prever; aparecía en respuestas que
                # no contienen ni un dato suyo.
                "atribucion": [
                    f"{FUENTES[pid].nombre}: {FUENTES[pid].atribucion_requerida}"
                    for pid in sorted({f["provider_id"] for f in filas})
                    if pid in FUENTES],
            },
            "puntos": puntos_meta,
            "total": len(filas),
            "previsiones": [self._fila(f) for f in filas],
            "cache": "fallo",
        }
        _CACHE[clave] = (ahora, respuesta)
        return respuesta

    @staticmethod
    def _fila(f) -> dict:
        d = {k: f[k] for k in f.keys()}
        if d.get("input_references"):
            try:
                d["input_references"] = json.loads(d["input_references"])
            except Exception:
                pass
        d["horizonte_h"] = round(
            (datetime.fromisoformat(d["valid_time_utc"].replace("Z", "+00:00")) -
             datetime.fromisoformat(d["run_time_utc"].replace("Z", "+00:00"))
             ).total_seconds() / 3600.0, 1)
        d["origen"] = "derivado_cota" if d.get("derivation_method") else "modelo"
        return d

    def _ejecuciones(self) -> dict:
        return {"ejecuciones": [
            {k: r[k] for k in r.keys()} | {"antiguedad_horas": _antiguedad_h(r["run_time_utc"])}
            for r in self.almacen.ejecuciones()]}

    def _estado(self) -> dict:
        """Panel mínimo de operación: qué proveedor va bien y cuál no."""
        est = self.almacen.estadisticas()
        por_modelo = {}
        for r in self.almacen.ejecuciones(limite=200):
            m = r["model_id"]
            if m not in por_modelo:
                por_modelo[m] = {
                    "ultima_pasada_utc": r["run_time_utc"],
                    "estado": r["estado"],
                    "antiguedad_horas": _antiguedad_h(r["run_time_utc"]),
                    "nota": r["nota"]}
        trabajos = [{k: t[k] for k in t.keys()} for t in self.almacen.trabajos(10)]
        return {"almacen": est, "modelos": por_modelo, "trabajos_recientes": trabajos,
                "hora_utc": a_iso(ahora_utc())}


def sirve(puerto: int = 8130, bd: Path | str = BD) -> ThreadingHTTPServer:
    Manejador.almacen = Almacen(bd)
    srv = ThreadingHTTPServer(("127.0.0.1", puerto), Manejador)
    return srv


def main() -> None:
    ap = argparse.ArgumentParser(description="API meteorológica de COTA")
    ap.add_argument("--puerto", type=int, default=8130)
    ap.add_argument("--bd", default=str(BD))
    args = ap.parse_args()
    srv = sirve(args.puerto, args.bd)
    print(f"COTA API en http://127.0.0.1:{args.puerto}")
    print("  /salud  /fuentes  /estaciones  /previsiones  /ejecuciones  /estado")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        srv.shutdown()


if __name__ == "__main__":
    main()
