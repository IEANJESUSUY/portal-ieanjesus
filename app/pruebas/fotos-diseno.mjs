// Saca fotos de las pantallas principales en celular y computadora, para revisar el diseño a ojo.
// Uso (desde la carpeta app):  node pruebas/fotos-diseno.mjs   → quedan en tmp/pruebas/diseno-*.png
import { desktop, launch, openDemo, phone, shots } from './utiles.mjs'

const browser = await launch()
const go = async (page, path) => {
  await page.evaluate(p => { location.hash = '#' + p }, path)
  await page.waitForTimeout(700)
}
for (const [label, opts] of [['cel', phone], ['pc', desktop]]) {
  const page = await browser.newPage(opts)
  page.on('pageerror', e => console.log('ERROR', e.message))
  await page.goto((await import('./utiles.mjs')).portableUrl)
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${shots}diseno-${label}-0-entrada.png` })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${shots}diseno-${label}-0-portal.png` })
  await page.getByRole('button', { name: /Ver demostración/ }).waitFor()
  await page.screenshot({ path: `${shots}diseno-${label}-0-login.png` })
  await openDemo(page, /Congregación Maldonado/)
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${shots}diseno-${label}-1-inicio.png`, fullPage: label === 'pc' })
  for (const [n, path] of [['2-personas', '/personas'], ['3-cultos', '/cultos'], ['4-dinero', '/finanzas'], ['5-informes', '/informes']]) {
    await go(page, path)
    await page.screenshot({ path: `${shots}diseno-${label}-${n}.png` })
  }
  await page.locator('button[title^="Cambiar de espacio"]').first().click()
  await page.getByRole('button', { name: /Administración Nacional/ }).first().click()
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${shots}diseno-${label}-6-nacional.png` })
  await page.close()
}
await browser.close()
console.log('fotos en', shots)
