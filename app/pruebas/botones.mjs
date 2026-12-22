// Toca de verdad TODOS los botones de cada pantalla en un celular y avisa si alguno no hace nada, está tapado
// por otro o da error. Además mide, en cuatro tamaños de celular, que ningún botón se encime con otro.
// Uso (desde app):  node pruebas/botones.mjs
import { pathToFileURL } from 'node:url'
import { appDir, launch, openDemo, portableUrl } from './utiles.mjs'

const localUrl = pathToFileURL(`${appDir}local.html`).href
const phone = (width, height) => ({ viewport: { width, height }, isMobile: true, hasTouch: true })
const national = path => async page => { await page.evaluate(p => { location.hash = '#' + p }, path) }
const local = (space, ...steps) => async page => {
  await page.goto('about:blank')
  await page.goto(localUrl)
  await page.getByRole('button', { name: 'Ver con datos de ejemplo' }).click()
  await page.getByRole('button', { name: space }).click()
  for (const step of steps) await page.getByRole('button', { name: step }).first().click()
}
const N = (match, prefix, paths) => paths.map(p => ({ name: `${prefix}${p}`, space: match, open: national(p) }))
const ALL = [
  ...N(/Congregación Maldonado/, 'pastor', ['/', '/personas', '/celulas', '/comites', '/cultos', '/calendario', '/finanzas', '/informes', '/tareas', '/configuracion']),
  ...N(null, 'nacional', ['/', '/iglesias', '/personas', '/celulas', '/comites', '/calendario', '/finanzas', '/informes', '/configuracion']),
  ...N(/Jóvenes/, 'comité nacional', ['/', '/comites', '/calendario', '/personas', '/finanzas', '/informes']),
  ...[
    ['comité', /Comité de Damas/], ['comité · actividad', /Comité de Damas/, /Nueva actividad/, 'Visita'], ['comité · dinero', /Comité de Damas/, /Dinero del comité/],
    ['comité · anotar dinero', /Comité de Damas/, /Dinero del comité/, 'Anotar dinero', 'Entró'], ['comité · informe', /Comité de Damas/, /^Informe/],
    ['comité · cuatrimestral', /Comité de Damas/, /^Informe/, 'Cuatrimestral'], ['comité · cuenta', /Comité de Damas/, 'Mi cuenta'],
    ['misiones · entrega', /Comité de Misiones/, /Para entregar/], ['célula', /Célula Centro/], ['célula · informe', /Célula Centro/, /Informe de célula/],
    ['junta', /Junta Local/], ['junta · lista', /Junta Local/, /Pasar lista/, /Culto misionero/], ['junta · comités', /Junta Local/, /Lo que hicieron/], ['junta · informe', /Junta Local/, /^Informe/]
  ].map(([name, ...steps]) => ({ name, local: true, open: local(...steps) }))
]

const part = process.argv[2]?.match(/^(\d)\/(\d)$/)
export const SCREENS = ALL.filter((_, i) => !part || i % part[2] === part[1] - 1)

// Adentro de la página: botones que se enciman entre sí o que quedan tapados al llegar al final.
function overlaps() {
  const shown = el => { const r = el.getBoundingClientRect(); return r.width > 3 && r.height > 3 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) }
  const floating = el => { for (let e = el; e; e = e.parentElement) if (['fixed', 'sticky'].includes(getComputedStyle(e).position)) return true; return false }
  const name = el => `«${(el.innerText || el.getAttribute('aria-label') || el.value || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 34)}»`
  const list = [...document.querySelectorAll('button, a[href], select, input:not([type="hidden"]):not([type="file"]), textarea, summary')].filter(shown).filter(e => !floating(e) && !e.closest('.splash'))
  const out = []
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push('la pantalla se corre de costado')
  // Lo que se desplaza adentro de su propia tabla o lista se mide recortado a la parte visible.
  const box = el => {
    let { left, top, right, bottom } = el.getBoundingClientRect()
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (getComputedStyle(p).overflowX === 'visible') continue
      const r = p.getBoundingClientRect(); left = Math.max(left, r.left); right = Math.min(right, r.right); top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom)
    }
    return { left, top, right, bottom }
  }
  const boxes = list.map(el => ({ el, r: box(el) }))
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => {
    if (a.el.contains(b.el) || b.el.contains(a.el)) return
    const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top)
    if (w > 3 && h > 3) out.push(`${name(a.el)} se encima con ${name(b.el)}`)
  }))
  scrollTo(0, document.documentElement.scrollHeight)
  for (const el of list) {
    const r = box(el), x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2
    if (r.right - r.left < 3 || r.bottom - r.top < 3 || y < 0 || y > innerHeight || x < 0 || x > innerWidth) continue
    const top = document.elementFromPoint(x, y)
    if (top && !el.contains(top) && !top.contains(el) && !top.closest('label')?.contains(el)) {
      // Si se puede subir la página para destaparlo, no es un problema: solo cuenta lo del final.
      const cover = top.closest('nav, button, header, aside, div')
      if (r.bottom > innerHeight - 200) out.push(`al final, ${name(el)} queda tapado por ${name(cover || top)}`)
    }
  }
  scrollTo(0, 0)
  return [...new Set(out)]
}

const report = {}
const note = (problem, where) => (report[problem] ||= []).push(where)
let clicked = 0
const seen = new Set()

async function enter(browser, screen, size) {
  const context = await browser.newContext({ ...size, reducedMotion: 'reduce' })
  await context.addInitScript(() => {
    window.__hits = 0
    const hit = () => { window.__hits++ }
    window.open = () => { hit(); return null }
    window.print = hit
    HTMLInputElement.prototype.click = new Proxy(HTMLInputElement.prototype.click, { apply(f, el, a) { hit(); return el.type === 'file' ? undefined : Reflect.apply(f, el, a) } })
    HTMLAnchorElement.prototype.click = new Proxy(HTMLAnchorElement.prototype.click, { apply() { hit() } })
    HTMLElement.prototype.requestFullscreen = async () => {}
  })
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  page.on('dialog', d => { void page.evaluate(() => { window.__hits++ }).catch(() => undefined); void d.dismiss().catch(() => undefined) })
  if (!screen.local) await openDemo(page, screen.space)
  await screen.open(page)
  await page.waitForTimeout(450)
  return { page, context }
}

const HANDLES = 'button:not([disabled]), a[href^="#"], summary, [role="button"]'
async function press(browser, screen) {
  const { page, context } = await enter(browser, screen, phone(390, 844))
  let current = ''
  page.on('pageerror', e => note(`error al tocar ${current}: ${e.message.split('\n')[0]}`, screen.name))
  const list = () => page.$$eval(HANDLES, els => els.map((el, i) => ({
    i, name: (el.innerText || el.getAttribute('aria-label') || el.title || '').replace(/\s+/g, ' ').trim().slice(0, 60),
    on: el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && el.getBoundingClientRect().width > 3 && el.getBoundingClientRect().right > 2 && el.getBoundingClientRect().left < innerWidth - 2 && !el.closest('[inert]'),
    active: el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-current') || el.getAttribute('aria-selected') === 'true' || /\b(active|selected)\b/.test(el.className),
    chrome: Boolean(el.closest('nav, header.topbar, .app-header, .lp-top, .sidebar')), kind: el.tagName + '.' + String(el.className).split(' ')[0]
  })))
  // Un botón por texto: «Abrir / editar» repetido en cada renglón se toca una vez.
  const key = b => `${b.kind}|${b.name.replace(/\d+/g, '#')}`
  const mine = new Set()
  const todo = (await list()).filter(b => {
    // En la demostración no hay nada nuevo que traer, y «menos» en cero se queda en cero.
    if (/^(Actualizar|−|Hoy|.*menos)$/i.test(b.name)) return false
    if (b.name === 'Mi cuenta' && screen.name.endsWith('cuenta')) return false // ya está ahí
    if (!b.on || b.active || mine.has(key(b)) || (b.chrome && seen.has(`${screen.space}${key(b)}`))) return false
    mine.add(key(b)); if (b.chrome) seen.add(`${screen.space}${key(b)}`)
    return true
  })
  let clean = true
  for (const target of todo) {
    if (!clean) {
      if (!screen.local) { await page.goto('about:blank'); await page.goto(portableUrl); if (!await page.locator('.mobile-bottom-nav').waitFor({ timeout: 5000 }).then(() => true, () => false)) { await page.evaluate(() => localStorage.clear()); await openDemo(page, screen.space) } }
      await screen.open(page)
      await page.waitForTimeout(350)
    }
    const now = (await list()).find(b => b.on && key(b) === key(target))
    if (!now) continue
    current = `«${target.name || target.kind}»`
    await page.evaluate(() => {
      window.__hits = 0
      window.__watch?.disconnect()
      window.__watch = new MutationObserver(list => { if (list.some(m => m.type !== 'attributes' || m.attributeName !== 'data-label')) window.__hits++ })
      window.__watch.observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'open', 'hidden', 'aria-expanded', 'aria-pressed', 'value', 'data-label'] })
      window.__url = location.href
      window.__y = scrollY
    })
    try {
      await page.locator(HANDLES).nth(now.i).click({ timeout: 8000 })
    } catch (e) {
      const by = e.message.match(/<([^>]{0,90})>[^\n]*intercepts pointer events/)?.[1]
      note(by ? `${current} está tapado por <${by}>` : `no se puede tocar ${current}`, screen.name)
      clean = false
      continue
    }
    clicked++
    await page.waitForTimeout(260)
    const result = await page.evaluate(() => ({ did: window.__hits > 0 || location.href !== window.__url, broken: document.body.innerText.trim().length < 20 })).catch(() => ({ did: true }))
    if (!result.did) note(`${current} no hace nada`, screen.name)
    if (result.broken) note(`${current} deja la pantalla en blanco`, screen.name)
    clean = !result.did
  }
  await context.close()
}

const browser = await launch()
const jobs = [
  ...SCREENS.map(screen => async () => {
    const { page, context } = await enter(browser, screen, phone(390, 844))
    for (const [width, height] of [[320, 640], [360, 740], [390, 844], [430, 932]]) {
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(200)
      for (const problem of await page.evaluate(overlaps)) note(problem, `${width}px ${screen.name}`)
    }
    await context.close()
  }),
  ...SCREENS.map(screen => () => press(browser, screen))
].reverse()
const worker = async () => { for (let job; (job = jobs.shift());) await job().catch(e => note(`no se pudo revisar: ${e.message.split('\n').slice(0, 3).join(' ')}`, 'prueba')) }
await Promise.all(Array.from({ length: Number(process.env.VENTANAS) || 4 }, worker))
await browser.close()

const entries = Object.entries(report).sort((a, b) => b[1].length - a[1].length)
console.log(`\n${entries.length ? '✗' : '✓'} Botones en el celular: ${clicked} botones tocados en ${SCREENS.length} pantallas, 4 tamaños`)
for (const [problem, where] of entries) console.log(`   ✗ ${problem}\n       ${where.length}× ${[...new Set(where)].slice(0, 5).join(' · ')}`)
process.exitCode = entries.length ? 1 : 0
