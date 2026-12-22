// Digitalización: ejecuta drive/DigitalizacionFormulario.gs con un Google simulado y usa SUS preguntas como títulos de la
// planilla. Así, si alguien cambia una pregunta y el Portal deja de reconocerla, esta prueba falla.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { openDemo, phone, run, shots } from './utiles.mjs'

export function buildForm() {
  const items = [], logs = []
  let published = false
  const add = type => () => {
    const item = { type, title: '', choices: [], required: false }
    items.push(item)
    const api = {
      setTitle: v => { item.title = v; return api }, setHelpText: () => api, setRequired: v => { item.required = v; return api }, setValidation: () => api,
      setChoiceValues: v => { item.choices = v.map(value => ({ value })); return api }, setChoices: v => { item.choices = v; return api },
      createChoice: (value, page) => ({ value, page }), item
    }
    return api
  }
  const form = new Proxy({
    addTextItem: add('texto'), addDateItem: add('fecha'), addMultipleChoiceItem: add('opción'), addListItem: add('lista'), addCheckboxItem: add('casillas'),
    addParagraphTextItem: add('párrafo'), addPageBreakItem: add('página'), addSectionHeaderItem: add('título'),
    supportsAdvancedResponderPermissions: () => true, setPublished: v => { published = v }, getPublishedUrl: () => 'https://forms/ver', getEditUrl: () => 'https://forms/editar'
  }, { get: (o, k) => o[k] || (() => form) })
  const validation = new Proxy({}, { get: () => () => validation })
  const context = vm.createContext({
    FormApp: { create: () => form, createTextValidation: () => validation, DestinationType: { SPREADSHEET: 1 } },
    SpreadsheetApp: { create: () => ({ setSpreadsheetLocale() {}, setSpreadsheetTimeZone() {}, getId: () => 'x', getUrl: () => 'https://hoja' }) },
    Logger: { log: t => logs.push(t) }
  })
  vm.runInContext(readFileSync(new URL('../../drive/DigitalizacionFormulario.gs', import.meta.url), 'utf8').replace(/var IGLESIAS = \[[^\]]*\]/, "var IGLESIAS = ['Maldonado', 'Salto', 'Iglesia sin cargar']") + '\ncrearFormulario()', context)
  return { items, logs, published, titles: items.filter(i => !['página', 'título'].includes(i.type)).map(i => i.title) }
}

const YA = n => `Hijo/a ${n}: ¿ya llenó este formulario o ya lo anotó otra persona?`
const ACEPTO = 'Acepto que la iglesia guarde mis datos'
// Respuestas inventadas, como bajan de Google.
export const answers = titles => {
  const rows = [
    { '¿A qué iglesia pertenecés?': 'Maldonado', Nombre: 'Juan', Apellidos: 'Pérez Silva', Celular: '099 123 456', 'Fecha de nacimiento': '15/03/1985', Sexo: 'Hombre', Barrio: 'La Milagrosa', Dirección: 'Calle Uno 123', '¿Estás bautizado/a?': 'Sí', '¿En qué año te bautizaste?': '2010', 'Estado civil': 'Casado/a', 'Nombre y apellido de tu esposo/a': 'María Gómez', '¿Tenés hijos menores de 18 años?': 'Sí', 'Hijo/a 1: nombre': 'Mateo', 'Hijo/a 1: apellidos': 'Pérez Gómez', 'Hijo/a 1: fecha de nacimiento': '04/07/2015', 'Hijo/a 1: sexo': 'Varón', [YA(1)]: 'No', 'Hijo/a 2: nombre': 'Ana Paula', 'Hijo/a 2: apellidos': 'Pérez Gómez', [YA(2)]: 'No', 'Hijo/a 2: fecha de nacimiento': '09/11/2018', 'Hijo/a 2: sexo': 'Mujer', 'Área en la que te gustaría servir': 'Caballeros, Música', Autorización: ACEPTO },
    // Comparte el celular con el esposo: tiene que entrar igual.
    { '¿A qué iglesia pertenecés?': 'Maldonado', Nombre: 'María', Apellidos: 'Gómez', Celular: '099123456', 'Fecha de nacimiento': '02/11/1987', Sexo: 'Mujer', Barrio: 'La Milagrosa', '¿Estás bautizado/a?': 'Sí', 'Si te acordás, ¿cuál fue la fecha exacta de tu bautismo?': '21/06/2015', 'Estado civil': 'Casado/a', 'Nombre y apellido de tu esposo/a': 'Juan Pérez', '¿Tenés hijos menores de 18 años?': 'Sí', 'Hijo/a 1: nombre': 'Mateo', 'Hijo/a 1: apellidos': 'Pérez Gómez', 'Hijo/a 1: fecha de nacimiento': '04/07/2015', 'Hijo/a 1: sexo': 'Varón', [YA(1)]: 'Sí', 'Área en la que te gustaría servir': 'Damas Dorcas', Autorización: ACEPTO },
    // El padre de Juan se llama igual: no es la misma persona.
    { '¿A qué iglesia pertenecés?': 'Maldonado', Nombre: 'Juan', Apellidos: 'Pérez', Celular: '', 'Fecha de nacimiento': '20/01/1955', Sexo: 'Hombre', Barrio: 'Centro', '¿Estás bautizado/a?': 'Sí', '¿En qué año te bautizaste?': '1980', 'Estado civil': 'Viudo/a', '¿Tenés hijos menores de 18 años?': 'No', Autorización: ACEPTO },
    { '¿A qué iglesia pertenecés?': 'Maldonado', Nombre: 'Lucas', Apellidos: 'Silva', Celular: '091222333', 'Fecha de nacimiento': '10/01/2008', Sexo: 'Hombre', Barrio: 'Maldonado Nuevo', '¿Estás bautizado/a?': 'No', '¿Tenés hijos menores de 18 años?': 'No', Autorización: ACEPTO },
    { '¿A qué iglesia pertenecés?': 'Maldonado', Nombre: 'Pedro', Apellidos: 'Sin Permiso', Celular: '094555666', 'Fecha de nacimiento': '05/05/1970', Sexo: 'Hombre', Barrio: 'Centro', '¿Estás bautizado/a?': 'No', Autorización: '' },
    // De otras iglesias: Maldonado no los ve; la Administración Nacional los pone en la suya.
    { '¿A qué iglesia pertenecés?': 'Salto', Nombre: 'Rosa', Apellidos: 'Norteña', 'Fecha de nacimiento': '08/08/1979', Sexo: 'Mujer', Barrio: 'Centro', '¿Estás bautizado/a?': 'Sí', '¿Tenés hijos menores de 18 años?': 'Sí', 'Hijo/a 1: nombre': 'Tobías', 'Hijo/a 1: apellidos': 'Norteño', 'Hijo/a 1: fecha de nacimiento': '01/02/2012', 'Hijo/a 1: sexo': 'Varón', [YA(1)]: 'Sí', Autorización: ACEPTO },
    { '¿A qué iglesia pertenecés?': 'Iglesia sin cargar', Nombre: 'Elsa', Apellidos: 'Lejana', 'Fecha de nacimiento': '08/08/1969', Sexo: 'Mujer', Barrio: 'Centro', '¿Estás bautizado/a?': 'No', '¿Tenés hijos menores de 18 años?': 'No', Autorización: ACEPTO }
  ]
  const unknown = rows.flatMap(r => Object.keys(r)).filter(k => !titles.includes(k))
  if (unknown.length) throw new Error(`Preguntas que el formulario ya no tiene: ${[...new Set(unknown)].join(', ')}`)
  return [['Marca temporal', ...titles], ...rows.map((r, i) => [`21/12/2026 20:1${i}:00`, ...titles.map(t => r[t] || '')])].map(r => r.map(v => `"${v}"`).join(',')).join('\n')
}

if (process.argv[1].endsWith('censo.mjs')) await run('Digitalización: del formulario de Google al Portal', async ({ browser, check, watch }) => {
  const form = buildForm()
  const go = title => form.items.find(i => i.title === title).choices.map(c => c.page?.item.title)
  check(form.published && form.logs.join().includes('https://forms/ver'), 'el programa crea el formulario, lo publica y muestra el enlace')
  check(go('¿Estás bautizado/a?').join() === 'Tu bautismo,Tu familia' && go('¿Tenés hijos menores de 18 años?').join() === 'Hijo/a 1,Para terminar' && go('Además de tu hijo/a 7, ¿tenés otro menor de 18 años para anotar?').join() === 'Hijo/a 8,Para terminar', 'las partes que no corresponden se saltean')

  check(form.items.filter(i => /^Hijo\/a \d: /.test(i.title)).every(i => i.required) && form.items[1].title === '¿A qué iglesia pertenecés?', 'primero pregunta la iglesia, y los datos de los hijos son obligatorios')

  const page = await (await browser.newContext(phone)).newPage()
  page.setDefaultTimeout(10000)
  watch(page)
  await openDemo(page, /Congregación Maldonado/)
  const file = { name: 'censo.csv', mimeType: 'text/csv', buffer: Buffer.from(answers(form.titles)) }
  const load = async () => {
    await page.locator('.mobile-bottom-nav').getByRole('link', { name: 'Personas' }).click()
    await page.getByRole('button', { name: /Importar del formulario/ }).click()
    await page.screenshot({ path: `${shots}censo-importar.png` })
    await page.locator('.people-import-file input').setInputFiles(file)
    await page.locator('.people-import-list').waitFor()
    return (await page.locator('.people-import-summary').innerText()).replace(/\s+/g, ' ')
  }
  const summary = await load()
  await page.screenshot({ path: `${shots}censo-vista.png` })
  check(/6 se agregan/.test(summary) && /1 familia/.test(summary) && /1 no autorizaron/.test(summary), `entran los adultos y los niños: ${summary}`)
  await page.getByRole('button', { name: /Agregar 6 personas/ }).click()
  await page.locator('.people-import-done').waitFor()
  check(/se armó 1 familia/.test(await page.locator('.people-import-done').innerText()), 'arma la familia')
  await page.getByRole('button', { name: 'Ver la lista de personas' }).click()

  await page.screenshot({ path: `${shots}censo-lista.png`, fullPage: true })
  const open = name => page.locator('.crm-table tbody tr', { hasText: name }).getByRole('button', { name: /Abrir/ }).first()
  await open(/Ana Paula Pérez/).click()
  const field = label => page.locator('.person-dialog').getByLabel(label, { exact: true })
  check(await field('Vínculo familiar').inputValue() === 'Hijo/a' && /Pérez Gómez/.test(await field('Familia').locator('option:checked').innerText()), 'la niña queda unida a su familia, con el apellido del papá')
  await page.keyboard.press('Escape')
  await open(/Juan Pérez Silva/).click()
  check(await field('Vínculo familiar').inputValue() === 'Padre' && await field('Estado civil').inputValue() === 'Casado/a' && await field('Dirección').inputValue() === 'Calle Uno 123', 'el papá queda con sus datos, estado civil y dirección')
  await page.screenshot({ path: `${shots}censo-ficha.png` })
  await page.keyboard.press('Escape')
  const again = await load()
  check(/0 se agregan/.test(again) && !/familia|completan/.test(again), `importar de nuevo no repite nada: ${again}`)

  // La Administración Nacional importa la planilla entera y cada uno va a su iglesia.
  const national = await (await browser.newContext(phone)).newPage()
  national.setDefaultTimeout(10000)
  watch(national)
  await openDemo(national, /Administración Nacional/)
  await national.evaluate(() => { location.hash = '#/personas' })
  await national.getByRole('button', { name: /Importar del formulario/ }).click()
  await national.locator('.people-import-file input').setInputFiles(file)
  await national.locator('.people-import-list').waitFor()
  await national.screenshot({ path: `${shots}censo-nacional.png` })
  const list = await national.locator('.people-import-list').innerText()
  check(/Agregar 8 personas/.test(await national.locator('.people-import-actions').innerText()) && /Salto · /.test(list), 'la Administración Nacional ve a todos, cada uno con su iglesia')
  check(/«Iglesia sin cargar» no está cargada/.test(list) && /no aparece/.test(list), 'avisa si falta la iglesia, o si un hijo "ya anotado" no aparece')
  await national.getByRole('button', { name: /Agregar 8 personas/ }).click()
  await national.locator('.people-import-done').waitFor()
  check(/8 personas.*2 familias/.test(await national.locator('.people-import-done').innerText()), 'guarda a los 8 y arma las 2 familias')
})
