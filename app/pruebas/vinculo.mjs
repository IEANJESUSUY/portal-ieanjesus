// Los dos portales, publicados, contra el SQL verdadero (supabase/schema.sql): un mes de una congregación de
// punta a punta. Censo → accesos → comité, célula, junta y culto misionero → pastor → comité nacional.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { realBase } from './base-real.mjs'
import { answers, buildForm } from './censo.mjs'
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

await run('Los dos portales juntos (con el SQL verdadero)', async ({ browser, check, watch }) => {
  const base = await realBase()
  const today = new Date().toLocaleDateString('sv-SE')
  const seed = (id, collection, church, committee, body) => base.db.query('insert into records (id, collection, church_id, committee_key, body) values ($1,$2,$3,$4,$5)', [id, collection, church, committee, JSON.stringify({ id, ...body })])
  const pastorId = await base.addUser('pastor@prueba.uy', 'clave1234')
  const missionsId = await base.addUser('misiones@cuentas.ieanjesus.uy', 'clave1234')
  await base.db.query(`insert into memberships (user_id, space_type, church_id, committee_key, role, display_name) values ($1,'church','mal',null,'Pastor','Pastor Prueba'), ($2,'national_committee',null,'misiones','Comité','Misiones Nacional')`, [pastorId, missionsId])
  await seed('mal', 'churches', 'mal', null, { name: 'Congregación Maldonado', city: 'Maldonado', department: 'Maldonado', pastor: 'Pastor Prueba', isPreachingPlace: 'No', status: 'Activa' })
  await seed('sal', 'churches', 'sal', null, { name: 'Congregación Salto', city: 'Salto', isPreachingPlace: 'No', status: 'Activa' })
  await seed('cel-1', 'groups', 'mal', null, { name: 'La Milagrosa', kind: 'Célula', churchId: 'mal', members: [] })
  await seed('nat-mis', 'nationalActivities', null, 'misiones', { name: 'Culto misionero', kind: 'Culto misionero', committeeKey: 'misiones', date: today, deadline: today, description: 'Culto por las misiones', instructions: 'Contar cómo fue', status: 'Publicada', evidenceType: 'Texto' })
  await seed('as-mis', 'activityAssignments', 'mal', 'misiones', { name: 'Culto misionero', activityId: 'nat-mis', churchId: 'mal', status: 'Pendiente' })

  const open = async (path = '') => {
    const context = await browser.newContext(phone)
    await context.route('https://pn-prueba.supabase.co/**', base.route)
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    watch(page)
    await page.goto(root + path)
    return page
  }
  const b = (page, name) => page.getByRole('button', { name })
  const signIn = async (page, user, password) => {
    await page.getByLabel(/^(Correo|Usuario)/).fill(user)
    await page.getByLabel('Contraseña', { exact: true }).fill(password)
    await b(page, /^Entrar/).click()
  }

  // --- 1. El pastor entra y carga el censo ---
  const pastor = await open()
  await signIn(pastor, 'pastor@prueba.uy', 'clave1234')
  await b(pastor, 'Saltar').click()
  check(!(await pastor.getByText(/Preparación local/).count()), 'conectado a la base, no dice que falta conectarla')
  const go = path => pastor.evaluate(p => { location.hash = '#' + p }, path)
  await go('/personas')
  await b(pastor, /Importar del formulario/).click()
  await pastor.locator('.people-import-file input').setInputFiles({ name: 'censo.csv', mimeType: 'text/csv', buffer: Buffer.from(answers(buildForm().titles)) })
  await b(pastor, /Agregar 6 personas/).click()
  await pastor.locator('.people-import-done').waitFor()
  const count = async (collection, extra = '') => (await base.db.query(`select count(*)::int n from records where collection = $1 ${extra}`, [collection])).rows[0].n
  check(await count('people') === 6 && await count('families') === 1 && true, 'el formulario entra a la base: 6 personas y 1 familia')
  await b(pastor, 'Ver la lista de personas').click()

  // --- 2. Da los accesos, cada uno con su mensaje ---
  await go('/comites')
  await b(pastor, /Dar acceso a un líder/).click()
  const access = {}
  for (const [key, option, name] of [['damas', 'comite:damas', 'Ana Prueba'], ['misiones', 'comite:misiones', 'Mateo Prueba'], ['junta', 'junta', 'Lucía Prueba'], ['celula', null, 'Rosa Prueba']]) {
    const target = pastor.getByLabel('¿Qué va a cargar?')
    await target.selectOption(option || await target.locator('option', { hasText: /Milagrosa/ }).getAttribute('value'))
    await pastor.getByLabel('Nombre del hermano o hermana').fill(name)
    access[key] = [await pastor.getByLabel('Usuario').inputValue(), await pastor.getByLabel('Contraseña', { exact: true }).inputValue()]
    await b(pastor, /^Dar acceso$/).click()
    await pastor.getByText(`${name} ya puede entrar`).waitFor()
  }
  check((await base.db.query('select count(*)::int n from local_accounts')).rows[0].n === 4, `cuatro accesos: ${Object.values(access).map(a => a[0]).join(', ')}`)

  const photo = await testPhoto(browser, { width: 1600, height: 1200 })
  const local = async key => { const page = await open('local/'); await signIn(page, ...access[key]); return page }

  // --- 3. Comité, célula, misiones y junta trabajan a la vez, cada uno en su celular ---
  const [damas, celula, misiones, junta] = await Promise.all(['damas', 'celula', 'misiones', 'junta'].map(local))
  await Promise.all([
    (async () => {
      await b(damas, /Nueva actividad/).click()
      await b(damas, 'Visita').click()
      await damas.getByLabel('¿A quién visitaron?').fill('Familia Pérez')
      await damas.locator('.qm-photo input').setInputFiles(photo)
      await damas.getByAltText('Foto 1').waitFor()
      await b(damas, 'Guardar').click()
      await damas.getByText('¡Actividad guardada!').waitFor()
      await b(damas, 'Volver al inicio').click()
      await b(damas, /^Informe/).click()
      await b(damas, 'Cuatrimestral').click()
      await damas.getByText('Foto de portada').waitFor()
      const cover = damas.locator('.dk-slide').first().locator('img')
      check(await cover.count() === 0, 'sin foto del comité, la portada no usa la de una actividad')
      await damas.locator('.qm-photo', { hasText: 'Poner la foto del comité' }).locator('input').setInputFiles(photo)
      await cover.waitFor()
      await damas.waitForTimeout(1800)
      await b(damas, 'Enviar al pastor').click()
      await damas.getByText('¡Enviado! Tu pastor ya lo puede ver.').waitFor()
    })(),
    (async () => {
      await b(celula, /Informe de célula/).click()
      await celula.getByLabel('Hermanos bautizados', { exact: true }).fill('9')
      await celula.getByLabel('Ofrenda').fill('640')
      await celula.locator('.qm-photo input').setInputFiles(photo)
      await celula.getByAltText('Foto 1').waitFor()
      await b(celula, 'Enviar informe').click()
      await celula.getByText(/9 personas/).waitFor()
    })(),
    (async () => {
      await b(misiones, /Para entregar: Culto misionero/).click()
      await misiones.getByLabel('¿Cómo fue?').fill('Oramos por las misiones.')
      await misiones.locator('.qm-photo input').setInputFiles(photo)
      await misiones.getByAltText('Foto 1').waitFor()
      await b(misiones, 'Entregar').click()
      await misiones.getByText('¡Entregado!').waitFor()
    })(),
    (async () => {
      await b(junta, /Pasar lista/).click()
      await b(junta, /Culto misionero/).click()
      check(await junta.locator('.qm-person').count() >= 5, 'la junta ve a las personas del censo para pasar la lista')
      await junta.locator('.qm-person').first().click()
      await junta.locator('.qm-person').nth(1).click()
      await b(junta, /Listo · 2 presentes/).click()
      await junta.getByText('¡Lista guardada!').waitFor()
    })()
  ])
  check(base.errors.length === 0, `la base aceptó todo sin rechazos${base.errors.length ? ': ' + base.errors.join(' | ') : ''}`)
  check(await count('attendance') === 1 && await count('localActivities') === 1 && await count('cellReports') === 1, 'la visita, el informe de célula y la lista quedaron guardados')
  check([...base.files.keys()].some(f => f.startsWith('mal/local-damas/')) && [...base.files.keys()].some(f => f.startsWith('mal/celula-')), 'cada foto quedó en su carpeta')

  // --- 4. El pastor ve todo ---
  await pastor.reload()
  await go('/comites')
  await pastor.getByText('Visita a Familia Pérez').first().waitFor()
  check(await pastor.getByText(/argó Ana Prueba/).count() > 0, 'el pastor ve la visita y quién la cargó')
  await pastor.screenshot({ path: `${shots}vinculo-pastor-comites.png`, fullPage: true })
  await go('/celulas')
  await pastor.getByText('Informes, fotos y novedades').scrollIntoViewIfNeeded()
  const shown = await pastor.locator('.cc-news img').first().evaluate(async img => { await img.decode(); return img.naturalWidth })
  check(shown > 100, 'el pastor ve el informe de la célula con su foto')
  await pastor.screenshot({ path: `${shots}vinculo-pastor-celulas.png`, fullPage: true })

  // --- 5. El informe del mes siguiente conserva la foto ---
  await damas.reload()
  await b(damas, /^Informe/).click()
  await b(damas, 'Cuatrimestral').click()
  const cover = await damas.locator('.dk-slide').first().locator('img').evaluate(async img => { await img.decode(); return img.naturalWidth })
  check(cover > 100, 'la foto de portada queda guardada')

  // --- 6. El comité nacional ve la entrega y la asistencia, y nada de lo interno ---
  const national = await open()
  await signIn(national, 'misiones', 'clave1234')
  await national.getByText(/Misiones/).first().waitFor()
  const seen = await base.as(missionsId, 'select collection, body from records')
  const of = c => seen.filter(r => r.collection === c)
  const delivery = of('activityAssignments')[0]?.body
  check(delivery?.status !== 'Pendiente' && JSON.stringify(delivery).includes('Oramos por las misiones'), `Misiones Nacional recibe la entrega (${delivery?.status})`)
  check(of('attendance').length === 1, 'y la asistencia que pasó la secretaría, unida al mismo culto')
  check(!of('localActivities').length && !of('localMoney').length && !of('transactions').length && !of('cellReports').length, 'pero no ve las actividades internas, el dinero ni las células')

  // --- 7. El pastor quita un acceso y ese celular queda afuera ---
  await go('/comites')
  await b(pastor, /Dar acceso a un líder/).click()
  pastor.on('dialog', d => void d.accept())
  await b(pastor, 'Quitar el acceso de Ana Prueba').click()
  await pastor.getByText(/Acceso quitado/).waitFor()
  const damasId = (await base.db.query('select id from auth.users where email like $1', ['damas.%'])).rows[0].id
  check((await base.as(damasId, 'select * from local_spaces()')).length === 0, 'al quitar el acceso, ese celular ya no recibe nada')
  check(await count('localActivities') === 1, 'y lo que había cargado sigue guardado')

  // --- 8. La Administración Nacional importa la planilla de todo el país ---
  const adminId = await base.addUser('admin@prueba.uy', 'clave1234')
  await base.db.query("insert into memberships (user_id, space_type, role, display_name) values ($1,'national_admin','Administración Nacional','Admin Prueba')", [adminId])
  const admin = await open()
  await signIn(admin, 'admin@prueba.uy', 'clave1234')
  await b(admin, /Administración Nacional/).click()
  await b(admin, 'Saltar').click({ timeout: 4000 }).catch(() => {}) // la bienvenida, si aparece
  await admin.evaluate(() => { location.hash = '#/personas' })
  await b(admin, /Importar del formulario/).click()
  await admin.locator('.people-import-file input').setInputFiles({ name: 'censo.csv', mimeType: 'text/csv', buffer: Buffer.from(answers(buildForm().titles)) })
  await b(admin, /Agregar 2 personas/).click()
  await admin.locator('.people-import-done').waitFor()
  check(await count('people', "and church_id = 'sal'") === 2 && await count('people', "and church_id = 'mal'") === 6, 'la planilla nacional pone a cada uno en su iglesia, sin repetir a los de Maldonado')
})
server.close()
