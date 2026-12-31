// Botón «Dictar» con un reconocimiento de voz simulado: escribe en el cuadro, sigue después de una pausa,
// respeta lo que ya estaba y lo que se corrige a mano, y explica qué hacer si el celular no deja.
import { pathToFileURL } from 'node:url'
import { appDir, desktop, openDemo, phone, run, shots } from './utiles.mjs'

// window.__mic: say(texto…) habla, pause() corta como el celular en un silencio, fail(error) falla.
const fakeVoice = () => {
  let live = null
  class Voice {
    start() { live = this; window.__starts = (window.__starts || 0) + 1; window.__lang = this.lang }
    abort() { if (live === this) live = null }
  }
  window.SpeechRecognition = window.webkitSpeechRecognition = Voice
  window.__mic = {
    listening: () => Boolean(live),
    say: (...parts) => live.onresult({ results: parts.map(transcript => [{ transcript }]) }),
    pause: () => { const v = live; live = null; v.onend() },
    fail: error => { const v = live; v.onerror({ error }); if (live === v) live = null; v.onend() }
  }
}
const noVoice = () => { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; window.SpeechRecognition = window.webkitSpeechRecognition = undefined }
// Espera un momento a que la pantalla muestre lo dictado.
async function reads(box, text) {
  let got = ''
  for (let i = 0; i < 20; i++) {
    got = await box.inputValue()
    if (got === text) break
    await new Promise(done => setTimeout(done, 50))
  }
  return got
}
const url = pathToFileURL(`${appDir}local.html`).href

await run('Dictar en el Portal Local', async ({ browser, check, watch }) => {
  const open = async init => {
    const context = await browser.newContext(phone)
    await context.addInitScript(init)
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    watch(page)
    await page.goto(url)
    await page.getByRole('button', { name: 'Ver con datos de ejemplo' }).click()
    await page.getByRole('button', { name: /Comité de Damas/ }).click()
    await page.getByRole('button', { name: /Nueva actividad/ }).click()
    return page
  }
  const page = await open(fakeVoice)
  const box = page.getByLabel('¿Qué se hizo?')
  const mic = (action, ...args) => page.evaluate(([a, rest]) => window.__mic[a](...rest), [action, args])
  const start = page.getByRole('button', { name: 'Dictar: qué se hizo' })
  const stop = page.getByRole('button', { name: /^Listo, terminar/ })
  const is = async (text, what) => { const got = await reads(box, text); check(got === text, `${what}${got === text ? '' : ` (quedó «${got}»)`}`) }

  const size = await start.boundingBox()
  check(size.height >= 48, 'el botón es grande para el dedo')
  await start.scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${shots}dictar-1.png` })
  await start.click()
  check(await page.getByText('Te escucho…').isVisible(), 'avisa que está escuchando')
  await mic('say', 'visitamos')
  await mic('say', 'visitamos a la familia')
  await is('Visitamos a la familia', 'escribe mientras habla, con mayúscula al empezar')
  await page.screenshot({ path: `${shots}dictar-2.png` })
  await mic('say', 'visitamos a la familia Pérez')
  await mic('say', 'visitamos a la familia')
  await mic('pause')
  await mic('say', 'oramos', 'oramos con ellos')
  await is('Visitamos a la familia oramos con ellos', 'sigue después de una pausa y no repite palabras')
  await stop.click()
  check(!(await mic('listening')), '«Listo» apaga el micrófono')

  await box.fill('Fue el sábado.')
  await start.click()
  await mic('say', 'cantamos himnos')
  await is('Fue el sábado. Cantamos himnos', 'agrega a lo que ya estaba escrito')
  await box.fill('Lo escribo a mano')
  check(!(await mic('listening')), 'si corrige con el teclado, deja de escuchar')
  await is('Lo escribo a mano', 'y queda lo que escribió')

  await start.click()
  await mic('pause')
  await mic('pause')
  check(!(await mic('listening')), 'si nadie habla, se apaga solo')

  await start.click()
  await mic('fail', 'language-not-supported')
  check(await page.evaluate(() => window.__lang) === 'es-ES', 'si el celular no conoce el español de Uruguay, usa otro español')
  await page.getByRole('button', { name: 'Dictar: cómo se llama la actividad' }).click()
  await mic('say', 'visita de la tarde')
  check(await reads(page.getByLabel(/^Título/), 'Visita de la tarde') === 'Visita de la tarde' && await page.locator('.dictate.on').count() === 1, 'escucha un solo cuadro a la vez')
  await stop.click()

  await start.click()
  await mic('fail', 'not-allowed')
  await page.getByText('El celular no dejó usar el micrófono').waitFor()
  check(true, 'sin permiso, explica qué hacer')
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'nada se sale de costado')

  await start.click()
  await page.getByRole('button', { name: 'Volver' }).first().click()
  check(!(await mic('listening')), 'al salir de la pantalla se apaga el micrófono')

  const old = await open(noVoice)
  check(await old.getByLabel('¿Qué se hizo?').isVisible() && !(await old.getByRole('button', { name: /^Dictar/ }).count()), 'si el celular no sabe dictar, no aparece el botón')
})

await run('Dictar en el informe del pastor', async ({ browser, check, watch }) => {
  const context = await browser.newContext(desktop)
  await context.addInitScript(fakeVoice)
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  watch(page)
  await openDemo(page, /Congregación Maldonado/)
  await page.evaluate(() => { location.hash = '#/informes?crear=monthly' })
  await page.locator('.document-studio').waitFor()
  await page.getByRole('button', { name: /Agregar actividad manual/ }).click()
  await page.getByRole('button', { name: 'Dictar: esta actividad' }).click()
  await page.evaluate(() => window.__mic.say('hicimos una vigilia'))
  check(await reads(page.getByLabel('Qué se hizo en la actividad'), 'Hicimos una vigilia') === 'Hicimos una vigilia', 'el pastor dicta en su planilla')
  await page.screenshot({ path: `${shots}dictar-pastor.png` })
  await page.emulateMedia({ media: 'print' })
  check(await page.locator('.dictate-button:visible').count() === 0, 'el botón no sale en el papel ni en el PDF')
})
