// Portal Local publicado (carpeta local/) contra una base simulada: da acceso el pastor, entra la líder,
// guarda por la puerta con permisos, sube la foto a su carpeta y sigue funcionando sin señal.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { phone, run, shots, testPhoto } from './utiles.mjs'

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

await run('Portal Local publicado (base simulada)', async ({ browser, check, watch }) => {
  const users = { 'pastor@prueba.uy': { id: 'u1', password: 'clave123' } }
  const accounts = []
  const calls = []
  const saved = new Map()
  const uploads = []
  const church = { id: 'ch-mal', name: 'Congregación Maldonado', city: 'Maldonado', isPreachingPlace: 'No' }
  const route = async r => {
    const req = r.request(), u = new URL(req.url())
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
    const body = () => { try { return req.postDataJSON() || {} } catch { return {} } }
    if (u.pathname === '/auth/v1/token') {
      const { email, password } = body()
      if (users[email]?.password !== password) return json(400, { error: 'invalid_grant', error_description: 'Invalid login credentials' })
      return json(200, { access_token: `tok-${users[email].id}`, refresh_token: 'r', expires_in: 3600, user: { id: users[email].id, email } })
    }
    if (u.pathname === '/auth/v1/signup') {
      const { email, password } = body()
      users[email] = { id: `u${Object.keys(users).length + 1}`, password }
      return json(200, { id: users[email].id, email })
    }
    if (u.pathname === '/auth/v1/logout') return r.fulfill({ status: 204 })
    const user = req.headers().authorization?.match(/^Bearer tok-(u\d+)$/)?.[1]
    if (!user) return json(401, { message: 'JWT inválido' })
    calls.push(`${user} ${req.method()} ${u.pathname}`)
    if (u.pathname.endsWith('/rpc/list_local_accounts')) return json(200, accounts)
    if (u.pathname.endsWith('/rpc/assign_local_account')) {
      const p = body()
      accounts.push({ id: `a${accounts.length + 1}`, email: p.p_email, kind: p.p_kind, church_id: p.p_church_id, committee_key: p.p_committee_key, group_id: p.p_group_id, role: p.p_role, display_name: p.p_display_name, last_seen: null })
      return r.fulfill({ status: 204 })
    }
    if (u.pathname.endsWith('/rpc/local_spaces')) {
      return json(200, accounts.filter(a => users[a.email]?.id === user).map(a => ({ ...a, church_name: church.name, city: church.city, pastor: 'Pastor Prueba', group_name: null })))
    }
    if (u.pathname.endsWith('/rpc/local_state')) return json(200, [{ id: church.id, collection: 'churches', body: church }, ...saved.values()])
    if (u.pathname.endsWith('/rpc/local_save')) {
      const p = body()
      const row = { ...p.p_body, id: p.p_id, loadedBy: accounts[0].display_name }
      saved.set(p.p_id, { id: p.p_id, collection: p.p_collection, body: row })
      return json(200, row)
    }
    if (u.pathname === '/storage/v1/object/sign/fotos') return json(200, body().paths.map(p => ({ path: p, signedURL: `/object/sign/fotos/${p}?token=x`, error: null })))
    if (u.pathname.startsWith('/storage/v1/object/fotos/')) { uploads.push(u.pathname.split('/fotos/')[1]); return json(200, {}) }
    if (u.pathname === '/rest/v1/memberships') return json(200, user === 'u1' ? [{ id: 'm1', user_id: 'u1', space_type: 'church', church_id: 'ch-mal', role: 'Pastor', display_name: 'Pastor Prueba' }] : [])
    if (u.pathname === '/rest/v1/records') return json(200, user === 'u1' ? [{ id: church.id, collection: 'churches', church_id: church.id, body: church }, ...saved.values()] : [])
    return json(404, { message: 'no encontrado' })
  }
  const context = await browser.newContext(phone)
  await context.route(`${BASE}/**`, route)
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  watch(page)
  const button = name => page.getByRole('button', { name })

  // El pastor da el acceso desde el Portal Nacional.
  await page.goto(root)
  await page.getByLabel(/^Correo/).fill('pastor@prueba.uy')
  await page.getByLabel('Contraseña', { exact: true }).fill('clave123')
  await button(/^Entrar/).click()
  await button('Saltar').click()
  await page.evaluate(() => { location.hash = '#/comites' })
  await button(/Dar acceso a un líder/).click()
  await page.getByLabel('¿Qué va a cargar?').selectOption('comite:damas')
  await page.getByLabel('Nombre del hermano o hermana').fill('Ana Prueba')
  const username = await page.getByLabel('Usuario').inputValue()
  const password = await page.getByLabel('Contraseña').inputValue()
  await button(/^Dar acceso$/).click()
  await page.getByText('Ana Prueba ya puede entrar').waitFor()
  const message = decodeURIComponent(await page.locator('.users-admin-created a').getAttribute('href'))
  check(message.includes(`${root}local/`) && message.includes(username), 'el mensaje de WhatsApp lleva el enlace del Portal Local y el usuario')
  check(accounts[0].committee_key === 'damas' && accounts[0].church_id === 'ch-mal', 'el pastor da acceso solo a Damas de su iglesia')

  // La líder entra en su celular.
  const phone2 = await browser.newContext(phone)
  await phone2.route(`${BASE}/**`, route)
  const leader = await phone2.newPage()
  leader.setDefaultTimeout(10000)
  watch(leader)
  await leader.goto(`${root}local/`)
  const manifest = await leader.evaluate(async () => (await fetch(document.querySelector('link[rel="manifest"]').href)).json())
  check(/Local/.test(manifest.name + manifest.short_name) && manifest.display === 'standalone', 'se instala como otra aplicación, con su nombre')
  await leader.getByLabel(/Usuario/).fill(username)
  await leader.getByLabel('Contraseña', { exact: true }).fill(password)
  await leader.getByRole('button', { name: /^Entrar/ }).click()
  await leader.getByText('Hola, Ana').waitFor()
  check(true, 'la líder entra directo a su comité')
  await leader.getByRole('button', { name: /Nueva actividad/ }).click()
  await leader.getByRole('button', { name: 'Visita', exact: true }).click()
  await leader.getByLabel('¿A quién visitaron?').fill('Familia Prueba')
  await leader.locator('.qm-photo input').setInputFiles(await testPhoto(browser, { width: 2400, height: 1800 }))
  await leader.getByAltText('Foto 1').waitFor()
  await leader.getByRole('button', { name: 'Guardar' }).click()
  await leader.getByText('¡Actividad guardada!').waitFor()
  const record = [...saved.values()].find(r => r.collection === 'localActivities')
  check(uploads[0]?.startsWith('ch-mal/local-damas/') && record.body.photos[0] === `storage:${uploads[0]}`, 'la foto va a la carpeta de su comité y en la base queda la referencia')
  check(!calls.some(c => c.startsWith('u2') && c.includes('/rest/v1/records')), 'nunca toca la tabla general: todo pasa por la puerta con permisos')

  await leader.evaluate(() => navigator.serviceWorker.ready)
  await leader.reload()
  await leader.getByText('Hola, Ana').waitFor()
  await leader.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await phone2.setOffline(true)
  await phone2.unroute(`${BASE}/**`)
  await leader.reload()
  await leader.getByText('Visita a Familia Prueba').waitFor()
  check(true, 'sin señal abre igual y muestra lo suyo')

  // El pastor lo ve.
  await page.reload()
  await page.evaluate(() => { location.hash = '#/comites' })
  await page.getByText('Visita a Familia Prueba').first().waitFor()
  check(await page.getByText(/cargó Ana Prueba/).count() > 0, 'el pastor ve la visita y quién la cargó')
})
server.close()
