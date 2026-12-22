// Programa de Google Drive: pasa las fotos de células sin perder ninguna. Se prueba con un Drive y un Portal simulados.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const code = readFileSync(new URL('../../drive/RespaldoDrive.gs', import.meta.url), 'utf8')
const steps = []
const check = (ok, text) => { steps.push([ok, text]); if (!ok) process.exitCode = 1 }

function scenario({ broken = '', truncated = '', key = 'clave-de-prueba' } = {}) {
  const calls = [], files = []
  const iterator = list => ({ hasNext: () => list.length > 0, next: () => list.shift() })
  const folder = path => ({
    getFoldersByName: name => iterator([folder(`${path}/${name}`)]),
    getFilesByName: name => iterator(files.filter(f => f.path === `${path}/${name}`)),
    createFile: blob => {
      const file = { path: `${path}/${blob.name}`, getId: () => `id${files.length}`, getSize: () => (truncated && blob.name.includes(truncated) ? 3 : blob.getBytes().length) }
      files.push(file)
      return file
    }
  })
  const pending = ['a.webp', 'b.webp', 'c.webp'].map(f => ({ record_id: 'r1', church: 'Maldonado', cell: 'Célula Centro', meeting: '2026-12-18', photo: `storage:ch-1/celula-g1/${f}` }))
  const response = (status, body) => ({ getResponseCode: () => status, getContentText: () => JSON.stringify(body), getBlob: () => { const blob = { name: '', setName: n => { blob.name = n; return blob }, getBytes: () => new Array(9).fill(1) }; return blob } })
  const context = vm.createContext({
    Logger: { log() {} }, Utilities: { formatDate: () => '2026-12-21' },
    UrlFetchApp: { fetch: (url, o) => {
      const path = url.replace('https://esowopogkaiabgefiesj.supabase.co', '')
      calls.push(`${o.method} ${path}`)
      if (path.startsWith('/auth/')) return response(200, { access_token: 't' })
      if (path.endsWith('cell_photos_pending')) return response(200, pending)
      if (broken && path.includes('authenticated') && path.includes(broken)) return response(404, {})
      return response(200, {})
    } }
  })
  vm.runInContext(code.replace('PEGAR_CLAVE_DE_FOTOS', key), context)
  context.raiz = folder('')
  const moved = vm.runInContext('moverFotos(raiz)', context)
  return { moved, calls, files, again: () => vm.runInContext('moverFotos(raiz)', context) }
}

const good = scenario()
check(good.moved === 3 && good.files[0].path === '/5. Fotos de células/Maldonado/2026/Célula Centro/2026-12-18 a.webp', 'cada foto queda en su iglesia, año y célula')
check(good.calls.findIndex(c => c.includes('cell_photo_moved')) < good.calls.findIndex(c => c.startsWith('delete')), 'primero copia y avisa; recién después borra la del Portal')
good.again()
check(good.files.length === 3, 'si se repite, no duplica las copias')
const missing = scenario({ broken: 'b.webp' })
check(missing.moved === 2 && !missing.calls.some(c => c.startsWith('delete') && c.includes('b.webp')), 'si una foto no baja, sigue con las demás y esa no se borra')
const cut = scenario({ truncated: 'c.webp' })
check(cut.moved === 2 && !cut.calls.some(c => c.startsWith('delete') && c.includes('c.webp')), 'si la copia quedó incompleta, no borra la del Portal')
check(scenario({ key: 'PEGAR_CLAVE' }).calls.length === 0, 'sin la clave puesta, no hace nada y el resto del respaldo sigue')

console.log(`\n${process.exitCode ? '✗' : '✓'} Fotos de células al Drive`)
for (const [ok, text] of steps) console.log(`   ${ok ? '✓' : '✗'} ${text}`)
