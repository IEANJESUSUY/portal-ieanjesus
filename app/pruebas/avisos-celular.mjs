// Avisos en el celular, en los dos portales y contra una base simulada: activar, probar, recibir con el
// Portal cerrado, apagar al salir, la guía de iPhone, quién los tiene y las fechas de luz y agua.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { phone, run, shots } from './utiles.mjs'

const dir = join(shots, 'web')
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' }
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  try {
    const body = await readFile(join(dir, path.endsWith('/') ? `${path}index.html` : path))
    res.writeHead(200, { 'Content-Type': types[extname(path)] || 'text/html; charset=utf-8' })
    res.end(body)
  } catch { res.writeHead(404).end() }
}).listen(0)
const root = `http://localhost:${server.address().port}/`
const BASE = 'https://pn-prueba.supabase.co'
const KEY = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'

// El navegador de prueba no se conecta con Google: se simula solo la suscripción.
const fakePush = () => {
  const make = key => ({
    endpoint: `https://fcm.googleapis.com/fcm/send/prueba${location.pathname}`, options: { applicationServerKey: key },
    toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) } } },
    async unsubscribe() { sessionStorage.removeItem('sub'); return true }
  })
  PushManager.prototype.subscribe = async ({ applicationServerKey }) => { sessionStorage.setItem('sub', '1'); return make(applicationServerKey.buffer) }
  PushManager.prototype.getSubscription = async () => (sessionStorage.getItem('sub') ? make(null) : null)
  if (!sessionStorage.getItem('sinPermiso')) {
    Object.defineProperty(Notification, 'permission', { get: () => (sessionStorage.getItem('permiso') || 'default') })
    Notification.requestPermission = async () => { sessionStorage.setItem('permiso', 'granted'); return 'granted' }
  }
}

await run('Avisos en el celular (base simulada)', async ({ browser, check, watch }) => {
  const calls = []
  const saved = []
  let full = false
  const church = { id: 'ch-mal', name: 'Congregación Maldonado', city: 'Maldonado', isPreachingPlace: 'No' }
  const account = { id: 'a1', kind: 'comite', church_id: 'ch-mal', committee_key: 'damas', group_id: null, role: 'Líder', display_name: 'Ana Prueba', last_seen: null, email: 'damas.maldonado@x' }
  const users = { pastor: 'u1', damas: 'u2' }
  const route = async r => {
    const req = r.request(), u = new URL(req.url())
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
    const body = () => { try { return req.postDataJSON() || {} } catch { return {} } }
    if (u.pathname === '/auth/v1/token') {
      const id = body().email?.startsWith('damas') ? users.damas : users.pastor
      return json(200, { access_token: `tok-${id}`, refresh_token: 'r', expires_in: 3600, user: { id, email: body().email || 'pastor@prueba.uy' } })
    }
    const user = req.headers().authorization?.match(/^Bearer tok-(u\d+)$/)?.[1]
    if (u.pathname === '/auth/v1/logout') { calls.push(`${user} logout`); return r.fulfill({ status: 204 }) }
    if (!user) return json(401, { message: 'JWT inválido' })
    if (u.pathname === '/functions/v1/avisos') {
      calls.push(`${user} avisos ${body().accion}`)
      return json(200, body().accion === 'clave' ? { clave: KEY } : { ok: true })
    }
    if (/\/rpc\/push_o(n|ff)$/.test(u.pathname)) {
      calls.push(`${user} ${u.pathname.split('/').pop()} ${body().p_door || ''} ${body().p_endpoint}`)
      return full ? json(400, { message: 'Los avisos están en prueba con un grupo chico. Pronto se abren para todos.' }) : r.fulfill({ status: 204 })
    }
    if (u.pathname.endsWith('/rpc/avisos_activados')) return json(200, [{ account_id: 'a1', celulares: 1 }, { account_id: 'a2', celulares: 0 }])
    if (u.pathname.endsWith('/rpc/list_local_accounts')) return json(200, [account, { ...account, id: 'a2', committee_key: 'jovenes', display_name: 'Beto Prueba', email: 'jovenes.maldonado@x' }])
    if (u.pathname.endsWith('/rpc/local_spaces')) return json(200, user === 'u2' ? [{ ...account, church_name: church.name, city: church.city, pastor: 'Pastor Prueba', group_name: null }] : [])
    if (u.pathname.endsWith('/rpc/local_state')) return json(200, [{ id: church.id, collection: 'churches', body: church }])
    if (u.pathname === '/rest/v1/memberships') return json(200, user === 'u1' ? [{ id: 'm1', user_id: 'u1', space_type: 'church', church_id: 'ch-mal', role: 'Pastor', display_name: 'Pastor Prueba' }] : [])
    if (u.pathname === '/rest/v1/records' && req.method() === 'GET') return json(200, user === 'u1' ? [{ id: church.id, collection: 'churches', church_id: church.id, body: church }, ...saved] : [])
    if (u.pathname === '/rest/v1/records') { for (const row of body()) { const i = saved.findIndex(s => s.id === row.id); i < 0 ? saved.push(row) : (saved[i] = row) } return r.fulfill({ status: 201 }) }
    return json(404, { message: 'no encontrado' })
  }
  const open = async (options = {}) => {
    const context = await browser.newContext({ ...phone, ...options })
    await context.addInitScript(fakePush)
    await context.route(`${BASE}/**`, route)
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    watch(page)
    return page
  }
  const login = async (page, url, who) => {
    await page.goto(url)
    await page.getByLabel(/^(Correo|Usuario)/).first().fill(who)
    await page.getByLabel('Contraseña', { exact: true }).fill('clave123')
    await page.getByRole('button', { name: /^Entrar/ }).click()
  }

  // --- Portal Local ---
  const local = await open()
  await login(local, `${root}local/`, 'damas.maldonado')
  await local.getByRole('button', { name: /Activá los avisos en este celular/ }).click()
  await local.evaluate(() => navigator.serviceWorker.ready)
  full = true
  await local.getByRole('button', { name: 'Activar avisos' }).click()
  await local.getByRole('alert').waitFor()
  check((await local.getByRole('alert').innerText()).includes('grupo chico'), 'si el cupo de la prueba está completo, lo dice claro')
  check(await local.getByRole('button', { name: 'Activar avisos' }).isVisible(), 'y no queda a medio activar')
  full = false
  await local.getByRole('button', { name: 'Activar avisos' }).click()
  await local.getByText('Los avisos están activados en este celular.').waitFor()
  check(calls.some(c => c.startsWith('u2 push_on local ')), 'la líder los activa y quedan a su nombre, en el Portal Local')
  await local.getByRole('button', { name: 'Probar aviso' }).click()
  await local.getByText(/te llega en unos segundos/).waitFor()
  check(calls.includes('u2 avisos probar'), '«Probar aviso» pide el aviso al servidor')
  await local.screenshot({ path: `${shots}/avisos-local.png`, fullPage: true })

  // --- Llega un aviso de verdad al programa que corre con el Portal cerrado (sw.js) ---
  const receive = async (page, scope, data) => {
    const cdp = await page.context().newCDPSession(page)
    const found = new Promise(done => cdp.on('ServiceWorker.workerRegistrationUpdated', e => {
      const hit = e.registrations.find(x => x.scopeURL === scope && !x.isDeleted)
      if (hit) done(hit.registrationId)
    }))
    await page.context().grantPermissions(['notifications'], { origin: new URL(root).origin })
    await cdp.send('ServiceWorker.enable')
    await cdp.send('ServiceWorker.deliverPushMessage', { origin: root, registrationId: await found, data })
    return page.waitForFunction(async () => {
      const [n] = await (await navigator.serviceWorker.getRegistration()).getNotifications()
      return n && { title: n.title, body: n.body, icon: n.icon, badge: n.badge, to: n.data?.to }
    }).then(h => h.jsonValue())
  }
  const seen = await receive(local, `${root}local/`, JSON.stringify({ title: '¿Hicieron algo esta semana?', body: 'Anotalo ahora.', to: '/', tag: 'x' }))
  check(seen.title === '¿Hicieron algo esta semana?' && seen.body === 'Anotalo ahora.' && seen.to === '/', 'el aviso se muestra con su texto')
  const images = await local.evaluate(async list => Promise.all(list.map(async x => (await fetch(x)).ok)), [seen.icon, seen.badge])
  check(seen.icon.includes('/local/') && images.every(Boolean), 'con el ícono del Portal')

  await local.reload()
  await local.getByText('Hola, Ana').waitFor()
  check(await local.getByRole('button', { name: /Activá los avisos/ }).count() === 0, 'ya activados, no vuelve a invitar')
  await local.getByRole('button', { name: 'Mi cuenta' }).click()
  await local.getByRole('button', { name: /Cerrar sesión|Salir/ }).first().click()
  await local.getByLabel('Contraseña', { exact: true }).waitFor()
  const off = calls.findIndex(c => c.startsWith('u2 push_off')), out = calls.indexOf('u2 logout')
  check(off >= 0 && off < out && !(await local.evaluate(() => sessionStorage.getItem('sub'))), 'al cerrar sesión, ese celular deja de recibir')

  // --- iPhone sin instalar ---
  const iphone = await open({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' })
  await login(iphone, `${root}local/`, 'damas.maldonado')
  await iphone.getByRole('button', { name: /Activá los avisos/ }).click()
  await iphone.getByText(/Agregar a inicio/).first().waitFor()
  check(await iphone.getByRole('button', { name: 'Activar avisos' }).count() === 0 && await iphone.getByText(/^Android$/).count() === 0, 'en iPhone sin instalar muestra solo los pasos de iPhone')
  await iphone.screenshot({ path: `${shots}/avisos-iphone.png`, fullPage: true })

  // --- Portal Nacional: el pastor ---
  const page = await open()
  await login(page, root, 'pastor@prueba.uy')
  await page.getByRole('button', { name: 'Saltar' }).click()
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.locator('.bell-button').first().click()
  await page.locator('.bell-panel').getByRole('button', { name: 'Activar avisos' }).click()
  await page.locator('.bell-panel').getByText('Los avisos están activados en este celular.').waitFor()
  check(calls.some(c => c.startsWith('u1 push_on nacional ')), 'el pastor los activa desde la campanita')
  await page.screenshot({ path: `${shots}/avisos-campanita.png` })
  await page.getByRole('button', { name: 'Cerrar avisos' }).click()
  await page.evaluate(() => { location.hash = '#/configuracion' })
  await page.locator('.restore-box').getByRole('button', { name: 'Probar aviso' }).waitFor()
  check(true, 'también están en Configuración')

  await page.evaluate(() => { location.hash = '#/comites' })
  await page.getByRole('button', { name: /Dar acceso a un líder/ }).click()
  await page.getByText('Beto Prueba').first().waitFor()
  await page.locator('.alert-badge').first().waitFor()
  const badges = await page.locator('.users-admin-list .alert-badge').allInnerTexts()
  check(badges.includes('Avisos activados') && badges.includes('Sin avisos en el celular'), 'el pastor ve quién los tiene activados y quién no')

  // --- Fechas de luz, agua… ---
  await page.evaluate(() => { location.hash = '#/finanzas' })
  await page.getByText('Fechas de pago y recordatorios').click()
  const form = page.locator('.bill-dates form')
  await form.getByLabel('Servicio').selectOption('Luz')
  const due = await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 2); return d.toLocaleDateString('sv-SE') })
  await form.getByLabel('Próximo vencimiento').fill(due)
  await form.getByRole('button', { name: 'Guardar fecha' }).click()
  await page.getByText(/Guardado: te avisamos/).waitFor()
  const bill = saved.find(s => s.collection === 'serviceBills')
  check(bill?.church_id === 'ch-mal' && bill.body.nextDue === due && bill.body.every === 'Cada mes', 'se guarda cuándo vence la luz')
  const short = `${due.slice(8, 10)}/${due.slice(5, 7)}`
  check((await page.locator('.bill-dates li').innerText()).includes(short) && await page.locator('.fixed-expense small', { hasText: `Vence el ${short}` }).count() === 1, `y se ve la fecha (${short})`)
  await page.locator('.bill-dates').scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${shots}/avisos-servicios.png` })
  await page.locator('.bell-button').first().click()
  check(await page.locator('.bell-panel').getByText('Vence en 2 días: luz').count() === 1, 'la campanita también lo recuerda')
  await page.getByRole('button', { name: 'Cerrar avisos' }).click()
  await page.getByRole('button', { name: 'Quitar el recordatorio de Luz' }).click()
  await page.getByText(/ya no se avisa por Luz/).waitFor()
  check(saved.filter(s => s.collection === 'serviceBills').length === 1 && saved.find(s => s.collection === 'serviceBills').body.status === 'Inactivo', 'se puede quitar')
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'entra en el ancho del celular')
})
server.close()
