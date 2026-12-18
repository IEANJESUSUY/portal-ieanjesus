// Saca una foto de cada pantalla de cada espacio (congregación, nacional, comité), en celular y computadora.
// Sirve para revisar el diseño a ojo, pantalla por pantalla.
// Uso (desde la carpeta app):  node pruebas/fotos-todo.mjs [cel|pc]   → tmp/pruebas/todo-*.png
import { desktop, launch, openDemo, phone, shots } from './utiles.mjs'

const only = process.argv[2]
const spaces = [
  ['local', /Congregación Maldonado/, ['/', '/personas', '/celulas', '/comites', '/cultos', '/calendario', '/finanzas', '/informes', '/tareas', '/configuracion']],
  ['nac', null, ['/', '/iglesias', '/personas', '/celulas', '/comites', '/calendario', '/finanzas', '/informes', '/configuracion']],
  ['comite', /Jóvenes/, ['/', '/comites', '/calendario', '/personas', '/finanzas', '/informes']]
]
const browser = await launch()
for (const [label, opts] of [['cel', phone], ['pc', desktop]]) {
  if (only && only !== label) continue
  for (const [space, match, paths] of spaces) {
    const page = await browser.newPage(opts)
    page.on('pageerror', e => console.log('ERROR', e.message))
    await openDemo(page, match)
    await page.waitForTimeout(600)
    for (const path of paths) {
      await page.evaluate(p => { location.hash = '#' + p }, path)
      await page.waitForTimeout(600)
      const name = path === '/' ? 'inicio' : path.slice(1)
      const height = await page.evaluate(() => document.documentElement.scrollHeight)
      const clip = { x: 0, y: 0, width: opts.viewport.width, height: Math.min(height, label === 'pc' ? 2200 : 2600) }
      await page.screenshot({ path: `${shots}todo-${label}-${space}-${name}.png`, fullPage: true, clip })
    }
    await page.close()
  }
}
await browser.close()
console.log('fotos en', shots)
