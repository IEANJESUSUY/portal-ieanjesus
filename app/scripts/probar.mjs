// Compila y corre todas las pruebas automáticas. Uso (desde la carpeta app):  node scripts/probar.mjs
// Necesita Google Chrome instalado. Las capturas y el PDF de prueba quedan en tmp/pruebas.
import { execFile, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const app = fileURLToPath(new URL('../', import.meta.url))
const node = process.execPath
const step = (args, env = {}) => execFileSync(node, args, { cwd: app, stdio: 'inherit', env: { ...process.env, ...env } })

step(['node_modules/typescript/bin/tsc', '--noEmit', '-p', 'tsconfig.app.json'])
step(['--test', 'server/store.test.mjs'])
step(['scripts/build-portable.mjs'])
step(['scripts/build-web.mjs'], {
  PORTAL_OUT: fileURLToPath(new URL('../../tmp/pruebas/web', import.meta.url)),
  VITE_SUPABASE_URL: 'https://pn-prueba.supabase.co',
  VITE_SUPABASE_ANON_KEY: 'clave-publica-de-prueba'
})

const tests = [
  'botones 1/3', 'botones 2/3', 'botones 3/3', 'vinculo', 'recorrido', 'base-central', 'portal-local', 'portal-local-web', 'personas', 'informe', 'dictar', 'avisos', 'roles', 'comites-pastor',
  'congregacion', 'nacional', 'inicio-vacio', 'censo', 'formulario', 'app-instalable', 'seguridad', 'avisos-servidor', 'avisos-celular', 'fotos-drive'
]
let failed = 0
// Cada prueba usa su propio navegador, así que corren de a seis. Si algo no se cumple, terminan con código 1.
const next = async () => {
  for (let test; (test = tests.shift());) {
    const [name, ...args] = test.split(' ')
    await new Promise(done => execFile(node, [`pruebas/${name}.mjs`, ...args], { cwd: app, maxBuffer: 1 << 24 }, (error, out, err) => {
      if (error) failed++
      process.stdout.write(out + (error ? err : ''))
      done()
    }))
  }
}
await Promise.all(Array.from({ length: 6 }, next))
console.log(failed ? `\n✗ ${failed} prueba(s) con problemas.` : '\n✓ Todas las pruebas pasaron.')
process.exitCode = failed ? 1 : 0
