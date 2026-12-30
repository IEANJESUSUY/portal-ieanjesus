// Genera los íconos de la app (opción A: celular con el mapa de puntitos de Uruguay sobre azul).
// Uso (desde la carpeta app):  node scripts/iconos.mjs
// Lee el mapa de diseno/uruguay.json y escribe en public/: icon-192, icon-512, icon-maskable-512,
// logo-portal-nacional.png (con esquinas redondeadas, para usar dentro del Portal), badge-96.png (el
// dibujo blanco que Android pone arriba cuando llega un aviso) y favicon.svg.
// Para hacer uno solo:  node scripts/iconos.mjs badge-96.png
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const app = new URL('../', import.meta.url)
const UY = JSON.parse(readFileSync(new URL('../diseno/uruguay.json', app), 'utf8'))

// Uruguay en baja resolución: junta bloques de f×f puntitos.
function grid(f) {
  const count = new Map()
  for (const [i, j] of UY) {
    const k = `${Math.floor(i / f)},${Math.floor(j / f)}`
    count.set(k, (count.get(k) || 0) + 1)
  }
  const cells = [...count].filter(([, n]) => n >= f * f * 0.45).map(([k]) => k.split(',').map(Number))
  const minX = Math.min(...cells.map(c => c[0])), minY = Math.min(...cells.map(c => c[1]))
  const out = cells.map(([a, b]) => [a - minX, b - minY])
  return { cells: out, cols: Math.max(...out.map(c => c[0])) + 1, rows: Math.max(...out.map(c => c[1])) + 1 }
}

// Dibujo en una caja de 112×112. scale achica el celular (para la versión "maskable" con margen).
function iconSvg({ rounded = true, scale = 1, size = 512, small = false, background = true } = {}) {
  const g = grid(small ? 7 : 5)
  const W = small ? 40 : 38, cell = W / g.cols, dot = cell * 0.8
  const realW = (g.cols - 1) * cell + dot, realH = (g.rows - 1) * cell + dot
  const ox = 56 - realW / 2, oy = 57 - realH / 2
  const dots = g.cells.map(([a, b]) =>
    `<rect x="${(ox + a * cell).toFixed(2)}" y="${(oy + b * cell).toFixed(2)}" width="${dot.toFixed(2)}" height="${dot.toFixed(2)}" rx="${(cell * 0.16).toFixed(2)}"/>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 112 112">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#24467F"/><stop offset="1" stop-color="#0D1C38"/></linearGradient></defs>
${background ? `<rect width="112" height="112" rx="${rounded ? 25 : 0}" fill="url(#g)"/>` : ''}
<g transform="translate(56 56) scale(${scale}) translate(-56 -56)">
<rect x="27" y="11" width="58" height="90" rx="13" fill="none" stroke="#fff" stroke-width="${small ? 5 : 3.6}"/>
${small ? '' : '<rect x="49" y="17" width="14" height="4" rx="2" fill="#fff"/>'}
<g fill="#fff">${dots}</g></g></svg>`
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ deviceScaleFactor: 1 })
const only = process.argv[2]
const png = async (svg, size, file) => {
  if (only && only !== file) return
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`)
  await page.locator('svg').screenshot({ path: fileURLToPath(new URL(`public/${file}`, app)), omitBackground: true })
}
await png(iconSvg({ rounded: false, size: 192 }), 192, 'icon-192.png')
await png(iconSvg({ rounded: false, size: 512 }), 512, 'icon-512.png')
await png(iconSvg({ rounded: false, scale: 0.78, size: 512 }), 512, 'icon-maskable-512.png')
await png(iconSvg({ rounded: true, size: 256 }), 256, 'logo-portal-nacional.png')
await png(iconSvg({ small: true, background: false, size: 96 }), 96, 'badge-96.png')
if (!only) writeFileSync(new URL('public/favicon.svg', app), iconSvg({ rounded: true, small: true, size: 64 }).replace(/\n/g, ''))
await browser.close()
console.log('Listo: íconos nuevos en public/')
