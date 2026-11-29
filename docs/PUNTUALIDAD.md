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

## Montar el cron externo (cron-job.org, gratis)

Lo hace Javier: hay que crear una cuenta y un token, y nadie más debe ver
el token.

**1. Token de GitHub** (github.com → Settings → Developer settings →
Personal access tokens → Fine-grained tokens → Generate new token):

- Nombre: `cota-cron`. Caducidad: la más larga que deje (y apuntarla).
- Repository access: *Only select repositories* → `jb-skt/cota`.
- Permissions → Repository → **Actions: Read and write**. Nada más.

**2. Cinco trabajos en cron-job.org** (cuenta gratuita), uno por hora, con
la zona horaria **UTC**: 05:10, 09:35, 11:40, 17:10 y 23:10 (las mismas que
`prevision.yml`, que explica por qué cada una). En cada trabajo:

- URL: `https://api.github.com/repos/jb-skt/cota/actions/workflows/prevision.yml/dispatches`
- Método: **POST**
- Cabeceras:
  - `Authorization: Bearer <el token>`
  - `Accept: application/vnd.github+json`
  - `X-GitHub-Api-Version: 2022-11-28`
- Cuerpo: `{"ref":"main"}`
- Avisos: activar el correo cuando falle.

GitHub responde **204** sin cuerpo cuando lo acepta. «Test run» en
cron-job.org debe dar 204 y, en segundos, aparecer una ejecución
`workflow_dispatch` en Actions.

**3. Comprobar al día siguiente**: `gh run list --limit 10` debe enseñar
las cinco `workflow_dispatch` a su hora y, como mucho, alguna `schedule`
que termina en un minuto con el aviso «este cron llega tarde y no repite».

## Coste

Igual que antes: cinco actualizaciones al día de unos 6 min. Cada `schedule`
que llega tarde y se salta gasta menos de un minuto.
