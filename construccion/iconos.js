/* COTA · iconos de la web y miniatura para compartir.
 *
 * Libro de marca, cap. 16 («App Stores y favicons»): símbolo solo, en
 * blanco, sobre marino. El icono de app del libro es un cuadrado de 98 px con
 * radio 20 y el símbolo a 76 px de ancho; aquí, las mismas proporciones.
 * Los PNG para el teléfono van a sangre (sin esquinas: las redondea el
 * sistema). La miniatura de 1200×630 usa una lámina real del relieve
 * (relieve_render.py) y deja un lado libre para leer (libro, cap. 02).
 *
 * Se rehace sólo si cambia el símbolo o el relieve:
 *   node construccion/iconos.js
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const WEB = path.join(__dirname, '..', 'web');
const MARINO = '#10243A';
// Símbolo del libro (cap. 03), tal cual: cinco curvas de nivel.
const CURVAS = [
  'M6 80C32 80 46 67 65 48c10-10 12-20 20-29 9-10 16 14 27 31 12 18 23 17 39 1 10-10 16-14 23-5l24 27',
  'M6 89c27-2 42-13 60-31 11-12 15-18 20-25 8-11 15 12 27 29 13 17 27 15 41 1 9-9 14-12 21-4l23 23',
  'M6 98c30-3 43-13 62-31 11-11 15-17 20-21 7-6 15 15 27 28 14 14 26 13 41 0 7-7 13-10 20-2l22 19',
  'M6 107c32-3 45-13 63-30 12-11 16-14 21-17 8-4 16 15 29 26 13 11 26 10 39-1 7-6 12-7 19 0l21 17',
  'M6 116c33-4 47-13 66-30 10-9 14-12 20-13 10-1 17 17 30 25 13 9 25 6 38-3 7-5 12-5 19 1l19 16',
];

/** El símbolo dentro de un cuadrado de `lado`, con el ancho del libro (76/98). */
function icono(lado, { radio = 0, trazo = 2.2 } = {}) {
  const ancho = lado * 76 / 98, k = ancho / 192;          // las curvas ocupan x 6–198
  const alto = 97 * k;                                     // y 19–116
  const tx = (lado - ancho) / 2 - 6 * k, ty = (lado - alto) / 2 - 19 * k;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}" width="${lado}" height="${lado}">
  <rect width="${lado}" height="${lado}" rx="${radio}" fill="${MARINO}"/>
  <g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${k.toFixed(4)})" fill="none" stroke="#FFFFFF"
     stroke-width="${trazo}" stroke-linecap="round" stroke-linejoin="round">
    ${CURVAS.map(d => `<path d="${d}"/>`).join('\n    ')}
  </g>
</svg>
`;
}

async function main() {
  // Favicon: en 16–32 px las líneas de 2,2 desaparecen; el libro pide
  // «líneas reforzadas en tamaños pequeños».
  fs.writeFileSync(path.join(WEB, 'icono.svg'), icono(98, { radio: 20, trazo: 5 }));

  const nav = await chromium.launch();
  const pag = await nav.newPage();
  for (const [lado, nombre, trazo] of [[180, 'icono-180.png', 3.4], [192, 'icono-192.png', 3.4], [512, 'icono-512.png', 2.6]]) {
    await pag.setViewportSize({ width: lado, height: lado });
    await pag.setContent(`<style>html,body{margin:0}</style>${icono(lado, { trazo })}`);
    await pag.screenshot({ path: path.join(WEB, nombre), omitBackground: false });
  }

  // Miniatura para compartir: lámina del relieve a mediodía a la derecha,
  // marca y lema a la izquierda sobre marino.
  const lamina = fs.readFileSync(path.join(WEB, 'datos', 'relieve', 'sol_1200.webp')).toString('base64');
  await pag.setViewportSize({ width: 1200, height: 630 });
  await pag.setContent(`<!doctype html><html><head>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow:wght@300;400&family=Instrument+Sans:wght@500;600&display=block">
<style>
  html,body{margin:0;width:1200px;height:630px;overflow:hidden;background:${MARINO};color:#fff}
  .img{position:absolute;inset:0 0 0 220px;background:url(data:image/webp;base64,${lamina}) center 38%/cover}
  .velo{position:absolute;inset:0;background:linear-gradient(90deg,${MARINO} 0 420px,rgba(16,36,58,.8) 560px,rgba(16,36,58,0) 860px)}
  .txt{position:absolute;left:72px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center;gap:22px;width:520px}
  .marca{display:flex;align-items:center;gap:22px}
  .marca svg{width:104px;height:auto}
  .marca span{font:300 64px/1 Barlow,sans-serif;letter-spacing:.17em}
  h1{margin:0;font:300 46px/1.12 Barlow,sans-serif}
  p{margin:0;font:500 22px/1.4 'Instrument Sans',sans-serif;color:#C4D2DD}
</style></head><body>
<div class="img"></div><div class="velo"></div>
<div class="txt">
  <div class="marca"><svg viewBox="0 0 204 126" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">${CURVAS.map(d => `<path d="${d}"/>`).join('')}</svg><span>COTA</span></div>
  <h1>El tiempo cambia.<br>Tu plan también</h1>
  <p>Baqueira Beret por sector y cota,<br>y un plan del día por pistas y remontes</p>
</div></body></html>`, { waitUntil: 'networkidle' });
  await pag.evaluate(() => document.fonts.ready);
  await pag.screenshot({ path: path.join(WEB, 'compartir.jpg'), type: 'jpeg', quality: 86 });
  await nav.close();
  console.log('iconos y miniatura escritos en web/');
}

main().catch(e => { console.error(e); process.exit(1); });
