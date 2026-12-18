// Herramientas comunes de las pruebas automáticas (Playwright con Chrome instalado).
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const appDir = fileURLToPath(new URL('../', import.meta.url))
export const shots = fileURLToPath(new URL('../../tmp/pruebas/', import.meta.url))
mkdirSync(shots, { recursive: true })
export const portableUrl = process.env.PORTAL_URL || pathToFileURL(`${appDir}index.html`).href

export const launch = () => chromium.launch({ channel: 'chrome', headless: true })
export const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
export const desktop = { viewport: { width: 1366, height: 900 } }

// Abre la demostración y, si se pide, entra a un espacio (por ejemplo /Congregación Maldonado/).
export async function openDemo(page, space) {
  await page.goto(portableUrl)
  await page.getByRole('button', { name: /Ver demostración/ }).click()
  if (!space) return
  await page.locator('button[title^="Cambiar de espacio"]').first().click()
  await page.getByRole('button', { name: space }).click()
  if (/Congregación/.test(String(space))) {
    await page.getByRole('button', { name: 'Saltar' }).click()
    await page.getByText(/Dios (te|le) bendiga/).waitFor()
  }
}

// Foto JPEG de prueba generada en el momento (no hace falta guardar imágenes en el proyecto).
// Con width/height grandes simula la foto de un celular (4000 × 3000, varios MB, con textura).
export async function testPhoto(browser, { color = '#3d6bb3', width = 800, height = 600 } = {}) {
  const page = await browser.newPage()
  const data = await page.evaluate(({ fill, w, h }) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, w, h)
    // Textura parecida a una foto real (si fuera de un solo color se comprimiría demasiado fácil).
    for (let i = 0; i < (w * h) / 400; i++) {
      ctx.fillStyle = `hsl(${(i * 37) % 360} 45% ${30 + (i % 50)}%)`
      ctx.fillRect((i * 7919) % w, (i * 104729) % h, 6 + (i % 18), 6 + (i % 14))
    }
    ctx.fillStyle = '#fff'
    ctx.font = `bold ${Math.round(w / 12)}px sans-serif`
    ctx.fillText('Foto de prueba', w / 5, h / 2)
    return canvas.toDataURL('image/jpeg', 0.92)
  }, { fill: color, w: width, h: height })
  await page.close()
  return { name: `foto-${width}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(data.split(',')[1], 'base64') }
}

// Planilla de Excel (.xlsx) de prueba armada en el momento, como la que baja Google o guarda Excel.
// rows: [['Nombre', 'Apellido'], ['Ana', 'Pérez']]. Los números van como número (fechas de Excel incluidas).
export async function testXlsx(rows, name = 'respuestas.xlsx') {
  const { deflateRawSync } = await import('node:zlib')
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
  const crc32 = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const strings = []
  const sheetRows = rows.map((row, r) => `<row r="${r + 1}">${row.map((value, c) => {
    const ref = String.fromCharCode(65 + c) + (r + 1)
    if (typeof value === 'number') return `<c r="${ref}"><v>${value}</v></c>`
    strings.push(value)
    return `<c r="${ref}" t="s"><v>${strings.length - 1}</v></c>`
  }).join('')}</row>`).join('')
  const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
  const files = {
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    'xl/workbook.xml': `<?xml version="1.0"?><workbook ${ns} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Respuestas" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': `<?xml version="1.0"?><sst ${ns}>${strings.map(s => `<si><t>${esc(s)}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0"?><worksheet ${ns}><sheetData>${sheetRows}</sheetData></worksheet>`
  }
  const locals = [], centrals = []
  let offset = 0
  for (const [file, text] of Object.entries(files)) {
    const raw = Buffer.from(text), data = deflateRawSync(raw), fname = Buffer.from(file)
    const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8)
    head.writeUInt32LE(crc32(raw), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(fname.length, 26)
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10)
    central.writeUInt32LE(crc32(raw), 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(fname.length, 28); central.writeUInt32LE(offset, 42)
    locals.push(head, fname, data); centrals.push(central, fname)
    offset += 30 + fname.length + data.length
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16)
  return { name, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.concat([...locals, cd, end]) }
}

// Corre una prueba: imprime cada paso y falla si algo no se cumple o hay errores en la página.
export async function run(name, body) {
  const browser = await launch()
  const steps = []
  const errors = []
  const check = (ok, text) => {
    steps.push(`${ok ? '✓' : '✗'} ${text}`)
    if (!ok) throw new Error(`No se cumple: ${text}`)
  }
  const watch = page => page.on('pageerror', e => errors.push(e.message))
  let failure = ''
  try {
    await body({ browser, check, watch, steps })
    if (errors.length) throw new Error(`Errores en la página: ${errors.join(' | ')}`)
  } catch (e) {
    failure = e.message.split('\n')[0]
  } finally {
    await browser.close()
  }
  console.log(`\n${failure ? '✗' : '✓'} ${name}`)
  for (const step of steps) console.log(`   ${step}`)
  if (failure) {
    console.log(`   → ${failure}`)
    process.exitCode = 1
  }
}
