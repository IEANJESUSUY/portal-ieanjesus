// Leer planillas: archivos CSV / TXT / TSV, archivos de Excel (.xlsx) y enlaces de Google Sheets.
// Todo se lee en el navegador, sin librerías, y devuelve filas de texto (la primera fila son los títulos).
import { parseCsv } from './utils'

export const TABLE_ACCEPT =
  '.csv,.tsv,.txt,.xlsx,text/csv,text/plain,text/tab-separated-values,text/comma-separated-values,application/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

// Texto con acentos: UTF-8 (Google) o Windows-1252 (Excel en Windows).
function decodeText(bytes: Uint8Array) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

// --- Excel (.xlsx): es un zip con XML adentro ------------------------------------------------------
async function inflate(data: Uint8Array) {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function unzip(buffer: ArrayBuffer) {
  const view = new DataView(buffer)
  const bytes = new Uint8Array(buffer)
  let end = -1
  for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break }
  }
  if (end < 0) throw new Error('El archivo de Excel está dañado. Guardalo de nuevo o descargalo como CSV.')
  const count = view.getUint16(end + 10, true)
  let offset = view.getUint32(end + 16, true)
  const files = new Map<string, () => Promise<string>>()
  for (let n = 0; n < count && view.getUint32(offset, true) === 0x02014b50; n++) {
    const method = view.getUint16(offset + 10, true)
    const size = view.getUint32(offset + 20, true)
    const nameLength = view.getUint16(offset + 28, true)
    const extraLength = view.getUint16(offset + 30, true)
    const commentLength = view.getUint16(offset + 32, true)
    const local = view.getUint32(offset + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength))
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    const data = bytes.subarray(start, start + size)
    files.set(name, async () => new TextDecoder().decode(method === 8 ? await inflate(data) : data))
    offset += 46 + nameLength + extraLength + commentLength
  }
  return files
}

const columnIndex = (ref: string) =>
  [...(ref.match(/^[A-Z]+/)?.[0] || 'A')].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1

async function readXlsx(buffer: ArrayBuffer) {
  const files = await unzip(buffer)
  const xml = (text: string) => new DOMParser().parseFromString(text, 'application/xml')
  const all = (doc: Document | Element, tag: string) => [...doc.getElementsByTagNameNS('*', tag)]
  const shared = files.get('xl/sharedStrings.xml')
    ? all(xml(await files.get('xl/sharedStrings.xml')!()), 'si').map(si => all(si, 't').map(t => t.textContent || '').join(''))
    : []
  // La primera hoja del libro (la que se ve primero al abrirlo).
  let sheetPath = 'xl/worksheets/sheet1.xml'
  const workbook = files.get('xl/workbook.xml')
  const rels = files.get('xl/_rels/workbook.xml.rels')
  if (workbook && rels) {
    const firstSheet = all(xml(await workbook()), 'sheet')[0]
    const relId = firstSheet?.getAttribute('r:id') || firstSheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')
    const target = all(xml(await rels()), 'Relationship').find(r => r.getAttribute('Id') === relId)?.getAttribute('Target')
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target}`
  }
  const sheet = files.get(sheetPath) || [...files].find(([name]) => /^xl\/worksheets\/[^/]+\.xml$/.test(name))?.[1]
  if (!sheet) throw new Error('No encontré ninguna hoja dentro del archivo de Excel.')
  const rows: string[][] = []
  for (const row of all(xml(await sheet()), 'row')) {
    const values: string[] = []
    for (const cell of all(row, 'c')) {
      const type = cell.getAttribute('t')
      const raw = all(cell, 'v')[0]?.textContent ?? ''
      const value = type === 's' ? shared[Number(raw)] ?? ''
        : type === 'inlineStr' ? all(cell, 't').map(t => t.textContent || '').join('')
        : type === 'b' ? (raw === '1' ? 'Sí' : 'No')
        : raw
      values[columnIndex(cell.getAttribute('r') || '')] = value.trim()
    }
    const filled = Array.from(values, v => v ?? '')
    if (filled.some(Boolean)) rows.push(filled)
  }
  return rows
}

export async function readTableFile(file: File): Promise<string[][]> {
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  // Los .xlsx empiezan con "PK" (son un zip).
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readXlsx(buffer)
  if (/\.(xls|ods|numbers)$/i.test(file.name))
    throw new Error('Ese formato de planilla no se puede leer. Guardala como Excel (.xlsx) o como CSV.')
  return parseCsv(decodeText(bytes))
}

// --- Google Sheets por enlace -----------------------------------------------------------------------
const NOT_SHARED =
  'No pude leer la hoja de Google. Abrila, tocá «Compartir» → «Acceso general» → «Cualquier persona con el enlace» (Lector) y volvé a pegar el enlace.'

export function googleSheetCsvUrls(link: string) {
  const url = link.trim()
  if (/forms\.gle|docs\.google\.com\/forms/i.test(url))
    throw new Error('Ese es el enlace del formulario. En el formulario abrí «Respuestas» → «Ver en Hojas de cálculo» y copiá el enlace de esa hoja.')
  if (!/^https?:\/\//i.test(url)) throw new Error('Pegá el enlace completo de la hoja (empieza con https://docs.google.com/spreadsheets/…).')
  const gid = url.match(/[?&#]gid=(\d+)/)?.[1]
  const published = url.match(/\/spreadsheets\/d\/e\/([a-zA-Z0-9-_]+)/)?.[1]
  if (published) return [`https://docs.google.com/spreadsheets/d/e/${published}/pub?output=csv${gid ? `&gid=${gid}` : ''}`]
  const id = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/)?.[1]
  if (!id) return [url]
  return [
    `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid || '0'}`,
    `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv${gid ? `&gid=${gid}` : ''}`
  ]
}

export async function fetchGoogleSheet(link: string): Promise<string[][]> {
  for (const url of googleSheetCsvUrls(link)) {
    try {
      const response = await fetch(url)
      if (!response.ok) continue
      const text = await response.text()
      // Si la hoja es privada, Google devuelve la página para iniciar sesión en vez de los datos.
      if (/^\s*</.test(text)) continue
      return parseCsv(text)
    } catch {
      if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Error('Sin señal: conectate a internet para leer la hoja de Google.')
    }
  }
  throw new Error(NOT_SHARED)
}

// Fecha de una planilla en formato del Portal (AAAA-MM-DD): 15/03/1990, 15-3-90, 1990-03-15 o el número
// de día que usa Excel cuando la celda es una fecha (por ejemplo 32947).
export function sheetDate(value = '') {
  const text = value.trim()
  if (/^\d{4,5}(\.\d+)?$/.test(text) && Number(text) > 9000 && Number(text) < 80000) {
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(text)) * 86400000).toISOString().slice(0, 10)
  }
  let year = '', month = '', day = ''
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text)
  if (match) [, year, month, day] = match
  else if ((match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(text))) {
    ;[, day, month, year] = match
    if (year.length === 2) year = `${Number(year) > 30 ? '19' : '20'}${year}`
  }
  if (!year || Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > 31) return ''
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
}
