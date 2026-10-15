# Prompt para empezar un chat nuevo

Copia esto como primer mensaje:

---

Seguimos con COTA, mi app de meteorología de montaña para esquiadores
(estación piloto: Baqueira Beret). El proyecto está en `~/Downloads/meteo-esqui`.

Antes de hacer nada, lee en este orden:
1. `CLAUDE.md` — contexto, mis reglas de trabajo (libro de marca obligatorio,
   nunca datos simulados como si fueran reales, seguridad), estado actual,
   estructura, comandos y trampas conocidas.
2. `docs/ROADMAP.md` — lo hecho, los siguientes pasos por orden y las
   decisiones que tengo pendientes.
3. Según lo que toque: `docs/MOTOR.md` (motor meteorológico),
   `docs/COTA_MOUNTAIN_MODEL.md` (validaciones), `docs/PANORAMA.md` (mini mundo),
   `README.md`.

Comprueba también el estado real antes de proponer nada:
`git log --oneline -15`, `gh run list --workflow prevision.yml --repo jb-skt/cota --limit 5`
(la previsión se actualiza y se publica sola 3 veces al día) y que los tests
pasan (`.venv/bin/python -m unittest discover -s tests -t .`).

La web publicada es https://web-six-tan-25.vercel.app.

Hoy quiero: [ESCRIBE AQUÍ LO QUE QUIERAS HACER]

---

Si no sabes qué pedir, el siguiente paso de la hoja de ruta es el punto 1 de
`docs/ROADMAP.md`.
