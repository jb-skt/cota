# Que la previsión se actualice a su hora

## El problema (medido el 29 de noviembre de 2026)

El 29 de noviembre a las 12:09 UTC la web enseñaba la previsión de las
03:45 UTC: «actualizada hace 8 h». No falló nada; el workflow
`prevision.yml` no llegó a arrancar. El cron de GitHub Actions no garantiza
la hora. Del 21 al 29 de noviembre cada ejecución programada arrancó **de 2
a 5 h tarde** (la de las 11:10 UTC, hacia las 14:55; la de las 17:10, hacia
las 20:30), y algunas no arrancaron nunca: el 29, ni la de las 05:10 ni la
de las 09:35 ni la de las 11:40.

## La solución

1. **Un cron externo dispara el workflow a su hora** con la API de GitHub
   (`workflow_dispatch`), que arranca en segundos. Es lo que da la
   puntualidad.
2. **El cron de GitHub queda de reserva.** Si llega tarde y ya hubo una
   actualización buena hace menos de 75 min, el paso «Puntualidad» de
   `prevision.yml` la deja pasar sin repetir: no gasta minutos ni vuelve a
   desplegar. Si el externo falla, el de GitHub sigue actualizando, aunque
   tarde.

## El cron externo (cron-job.org, montado el 29 de noviembre de 2026)

En la cuenta de cron-job.org de Javier hay tres trabajos, todos con zona
horaria **UTC** (las horas de `prevision.yml`, que explica por qué cada una):

| Trabajo | Programación |
|---|---|
| COTA previsión 05:10 17:10 23:10 UTC | `10 5,17,23 * * *` |
| COTA previsión 09:35 UTC | `35 9 * * *` |
| COTA previsión 11:40 UTC | `40 11 * * *` |

Los tres hacen lo mismo:

- POST a `https://api.github.com/repos/jb-skt/cota/actions/workflows/prevision.yml/dispatches`
- Cabeceras: `Accept: application/vnd.github+json`,
  `X-GitHub-Api-Version: 2022-11-28`, `Content-Type: application/json` y
  `Authorization: Bearer <token>`.
- Cuerpo: `{"ref":"main"}`. GitHub responde **204** sin cuerpo.
- Avisos por correo si falla y cuando vuelve a funcionar.

El token es de grano fino, `cota-cron`: sólo `jb-skt/cota`, sólo
**Actions: Read and write** (más Metadata de lectura, obligatorio).
**Caduca el 28 de noviembre de 2027**: antes de esa fecha, generar otro y
cambiarlo en los tres trabajos (cron-job.org avisará por correo cuando
empiecen a fallar con 401).

Probado el mismo día: el trabajo de las 09:35, programado a las 12:36 UTC
para la prueba, arrancó la ejecución `workflow_dispatch` en 15 s
(«Successful (1.92 s)» en cron-job.org) y terminó bien. El «Test run» de
cron-job.org pide una verificación anti-robots.

**Comprobar**: `gh run list --limit 10` debe enseñar las cinco
`workflow_dispatch` de cada día a su hora y, como mucho, alguna `schedule`
que termina en un minuto con el aviso «este cron llega tarde y no repite».

## Coste

Igual que antes: cinco actualizaciones al día de unos 6 min. Cada `schedule`
que llega tarde y se salta gasta menos de un minuto.
