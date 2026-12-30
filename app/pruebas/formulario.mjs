// El formulario verdadero unido al Portal: hoja privada → drive/FormularioAlPortal.gs → base → Administración Nacional.
// Usa las preguntas reales del formulario con gente inventada, el SQL verdadero y la página publicada.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { realBase } from './base-real.mjs'
import { phone, run, shots } from './utiles.mjs'

const hijos = Array.from({ length: 6 }, (_, i) => [`Hijo/a ${i + 1}: nombre y apellidos  Con sus dos apellidos.`, `Hijo/a ${i + 1}: fecha de nacimiento  `]).flat()
const TITULOS = ['Marca temporal', '¿A qué iglesia perteneces?  ', 'Nombre ', 'Apellidos ', 'Celular ', 'Fecha de nacimiento  ', 'Sexo ', 'Dirección (Ciudad y Barrio) ', '¿Estás bautizado/a?  ', '¿En qué año te bautizaste?  ',
  'Si te acordás, ¿cuál fue la fecha exacta de tu bautismo?  ', 'Estado civil  ', 'Nombre y apellido de tu esposo/a  ', '¿Tenés hijos menores de 13 años?  ', ...hijos, 'Área en la que te gustaría servir  ',
  'Acepto que la iglesia guarde mis datos y los de mis hijos que anoté, para contactarnos y acompañarnos. Si tengo menos de 18 años, mi papá, mi mamá o quien me cuida me dio permiso.']
const PERMISO = TITULOS.at(-1), D = (y, m, d) => new Date(y, m - 1, d)
const fila = datos => TITULOS.map(t => {
  const clave = Object.keys(datos).sort((a, b) => b.length - a.length).find(k => t.startsWith(k))
  return clave ? datos[clave] : t === 'Marca temporal' ? D(2026, 12, 21) : t === PERMISO ? 'Sí' : ''
})
const gente = [
  fila({ '¿A qué iglesia': 'Maldonado', Nombre: 'Juan ', Apellidos: 'Pérez Silva', Celular: 99123456, 'Fecha de nacimiento': D(1985, 3, 5), Sexo: 'Hombre', Dirección: 'Maldonado, La Milagrosa', '¿Estás': 'Sí', '¿En qué año': 2010, 'Estado civil': 'Casado/a', 'Nombre y apellido de tu': 'María Gómez', '¿Tenés': 'Sí', 'Hijo/a 1: nombre': 'Ana Paula Pérez Gómez', 'Hijo/a 1: fecha': D(2018, 11, 9), Área: 'Música, lo que haga falta' }),
  fila({ '¿A qué iglesia': 'Maldonado', Nombre: 'María', Apellidos: 'Gómez', Celular: 99123456, 'Fecha de nacimiento': D(1987, 11, 2), Sexo: 'Mujer', '¿Estás': 'No', '¿Tenés': 'No' }),
  // Vive en la ciudad: el Portal la reconoce aunque la iglesia se llame distinto.
  fila({ '¿A qué iglesia': 'Melo', Nombre: 'Elsa', Apellidos: 'Lejana', 'Fecha de nacimiento': D(2026, 8, 8), Sexo: 'Mujer', '¿Estás': 'No', '¿Tenés': 'No' }),
  fila({ '¿A qué iglesia': 'Aceguá', Nombre: 'Rosa', Apellidos: 'Norteña', 'Fecha de nacimiento': D(1979, 8, 8), Sexo: 'Mujer', '¿Estás': 'No', '¿Tenés': 'No' }),
  fila({ '¿A qué iglesia': 'Maldonado', Nombre: 'Pedro', Apellidos: 'Sin Permiso', 'Fecha de nacimiento': D(1970, 5, 5), Sexo: 'Hombre', '¿Estás': 'No', '¿Tenés': 'No', 'Acepto que': 'No' }),
  fila({ '¿A qué iglesia': 'Maldonado', Nombre: 'Dora', Apellidos: 'Dudosa', 'Fecha de nacimiento': D(1970, 5, 5), Sexo: 'Mujer', '¿Estás': 'No', '¿Tenés': 'No', 'Acepto que': 'Sí, No' })
]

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

await run('El formulario verdadero, unido al Portal', async ({ browser, check, watch }) => {
  const base = await realBase()
  const sql = readFileSync(fileURLToPath(new URL('../supabase/formulario.sql', import.meta.url)), 'utf8')
  check(!(sql.replace(/--.*$/gm, '').match(/\b(update form_sheet|delete from)\b[^;]*;/g) || []).some(q => !/\bwhere\b/i.test(q)), 'ningún cambio va sin WHERE (Supabase los rechaza)')
  const pegar = async () => Object.values((await base.db.exec(sql)).at(-1).rows[0])[0]
  const llave = await pegar()
  check(/^[0-9a-f]{48}$/.test(llave) && /Ya estaba/.test(await pegar()), 'al pegar el SQL sale la llave una sola vez; pegarlo de nuevo no la cambia')

  const comoAnon = (fn, args = []) => base.db.transaction(async tx => {
    await tx.exec('set local role anon')
    return (await tx.query(fn, args)).rows
  })
  const falla = async p => { try { await p; return '' } catch (e) { return e.message } }
  const ids = {}
  for (const [k, email] of [['nacional', 'nacional@prueba.uy'], ['pastor', 'pastor@prueba.uy']]) ids[k] = await base.addUser(email, 'clave1234')
  await base.db.query(`insert into memberships (user_id, space_type, church_id, role, display_name) values ($1,'national_admin',null,'Administración Nacional','Nacional'), ($2,'church','mal','Pastor','Pastor')`, [ids.nacional, ids.pastor])
  for (const [id, name, city] of [['mal', 'Congregación Maldonado', 'Maldonado'], ['mel', 'Congregación Central', 'Melo']]) {
    await base.db.query(`insert into records (id, collection, church_id, body) values ($1,'churches',$1,$2)`, [id, JSON.stringify({ id, name, city, isPreachingPlace: 'No', status: 'Activa' })])
  }

  // --- El programa de la hoja, con un Google simulado que llama a la base verdadera ---
  const disparadores = []
  let enviado
  const trigger = { forSpreadsheet: () => trigger, onFormSubmit: () => trigger, timeBased: () => trigger, everyDays: () => trigger, atHour: () => trigger, create: () => disparadores.push(1) }
  const contexto = vm.createContext({
    SpreadsheetApp: { getActive: () => ({ getSpreadsheetTimeZone: () => 'America/Montevideo', getSheets: () => [{ getFormUrl: () => null, getDataRange: () => ({ getValues: () => [['otra hoja']] }) }, { getFormUrl: () => 'https://forms', getDataRange: () => ({ getValues: () => [TITULOS, ...gente] }) }] }) },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: () => trigger },
    Utilities: { formatDate: v => v.toLocaleDateString('sv-SE') },
    UrlFetchApp: { fetch: (url, options) => { enviado = { url, ...JSON.parse(options.payload) }; return { getResponseCode: () => 200, getContentText: () => '5' } } },
    Logger: { log() {} }
  })
  const programa = readFileSync(new URL('../../drive/FormularioAlPortal.gs', import.meta.url), 'utf8')
  check(!/[0-9a-f]{48}|eyJ/.test(programa), 'el programa que está en GitHub no tiene llaves')
  vm.runInContext(`${programa.replace('PEGAR_LLAVE_DEL_FORMULARIO', llave).replace('PEGAR_CLAVE_PUBLICA', 'publica')}\nconectar()`, contexto)
  check(disparadores.length === 2 && enviado.url.endsWith('/rpc/form_push') && enviado.p_rows.length === 6 && !JSON.stringify(enviado).includes('Sin Permiso'), 'queda programado, y los datos de quien dijo «No» no salen de la hoja')
  const enviar = token => comoAnon('select form_push($1, $2) n', [token, JSON.stringify(enviado.p_rows)])
  check(/no válida/.test(await falla(enviar('otra'))), 'con otra llave no se puede mandar nada')
  check((await enviar(enviado.p_token))[0].n === 5, 'las respuestas llegan a la base')
  check(/permission denied/.test(await falla(comoAnon('select form_rows()'))) && /permission denied/.test(await falla(comoAnon('select * from form_sheet'))) && /Solo la Administración/.test(await falla(base.as(ids.pastor, 'select form_rows()'))) && /permission denied/.test(await falla(base.as(ids.nacional, 'select * from form_sheet'))), 'nadie más que la Administración Nacional las puede leer')

  // --- La Administración Nacional las trae con un botón ---
  const context = await browser.newContext(phone)
  await context.route('https://pn-prueba.supabase.co/**', base.route)
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  watch(page)
  await page.goto(`http://localhost:${server.address().port}/`)
  await page.getByLabel(/^(Correo|Usuario)/).fill('nacional@prueba.uy')
  await page.getByLabel('Contraseña', { exact: true }).fill('clave1234')
  await page.getByRole('button', { name: /^Entrar/ }).click()
  await page.screenshot({ path: `${shots}formulario-espacio.png` })
  await page.locator('.workspace-choice', { hasText: 'Administración Nacional' }).click()
  await page.locator('.mobile-bottom-nav').waitFor()
  const traer = async () => {
    await page.evaluate(() => { location.hash = '#/personas' })
    await page.getByRole('button', { name: /Importar del formulario/ }).click()
    await page.screenshot({ path: `${shots}formulario-traer.png` })
    await page.getByRole('button', { name: /Traer las respuestas/ }).click()
    await page.locator('.people-import-list').waitFor()
    return page.locator('.people-import').innerText()
  }
  const texto = await traer().catch(async e => { await page.screenshot({ path: `${shots}formulario-error.png` }); throw e })
  await page.screenshot({ path: `${shots}formulario-revisar.png` })
  check(/Falta cargar esta iglesia en el Portal: Aceguá/.test(texto), 'avisa qué iglesia falta cargar')
  check(/marcó «Sí» y también «No»/i.test(texto) && /1 no autorizaron/.test(texto), 'si marcó Sí y No, no entra y lo avisa')
  check(/Revisá su fecha de nacimiento/.test(texto), 'avisa si la fecha de nacimiento no puede ser')
  await page.getByRole('button', { name: /Agregar 4 personas/ }).click()
  await page.locator('.people-import-done').waitFor()
  await page.getByRole('button', { name: 'Ver la lista de personas' }).click()
  const fichas = Object.fromEntries((await base.db.query(`select body from records where collection = 'people'`)).rows.map(r => [r.body.name, r.body]))
  check(fichas.Juan.churchId === 'mal' && fichas.Juan.address === 'Maldonado, La Milagrosa' && !fichas.Juan.neighborhood && fichas.Juan.birthday === '1985-03-05' && fichas.Juan.baptism === '2010-01-01' && fichas.Juan.dataConsent === 'Sí', 'cada dato queda en su lugar')
  check(fichas['Ana Paula'].surname === 'Pérez Gómez' && fichas['Ana Paula'].familyId && fichas['Ana Paula'].familyId === fichas.Juan.familyId && fichas.María.familyId === fichas.Juan.familyId, 'los hijos y los esposos quedan en la misma familia')
  check(fichas.Elsa.churchId === 'mel' && !fichas.Elsa.birthday, 'Melo cae en su iglesia por la ciudad, sin la fecha equivocada')
  check(/0 se agregan/.test(await traer()), 'traerlas otra vez no repite a nadie')
  check(!base.errors.length, `la base no rechazó nada ${base.errors.join(' | ')}`)
})
server.close()
