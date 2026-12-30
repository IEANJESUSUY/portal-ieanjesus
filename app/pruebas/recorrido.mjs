// Recorrido completo de una congregación (Maldonado) en la computadora: dinero con comprobante, editar un
// movimiento, diezmos, persona con foto, importar personas y células desde Excel / CSV / enlace de Google,
// responder un pedido de comité y crear un evento en el calendario.
import { desktop, openDemo, run, shots, testPhoto, testXlsx } from './utiles.mjs'

const go = (page, path) => page.evaluate(p => { location.hash = '#' + p }, path)

await run('Recorrido completo de una congregación', async ({ browser, check, watch }) => {
  const page = await (await browser.newContext(desktop)).newPage()
  watch(page)
  await openDemo(page, /Congregación Maldonado/)
  const photo = await testPhoto(browser, { width: 3000, height: 2000 })

  // --- Dinero: ingreso con foto del comprobante ---
  await go(page, '/finanzas')
  await page.getByRole('button', { name: /Anotar dinero/ }).first().click()
  const dialog = page.locator('dialog.record-dialog[open]')
  const box = await dialog.boundingBox()
  check(box && box.y >= 0 && box.y + box.height <= 901, 'la ventana de anotar dinero entra en la pantalla')
  await dialog.getByLabel('Descripción o referencia *').fill('Ofrenda de prueba del recorrido')
  await dialog.getByLabel('Importe en pesos uruguayos *').fill('1234')
  await dialog.locator('.receipt-box input[type=file]').setInputFiles(photo)
  await dialog.locator('.receipt-preview img').waitFor()
  check(true, 'la foto del comprobante (3000×2000) se carga y se achica')
  const scrollers = await dialog.evaluate(d => [d, ...d.querySelectorAll('*')].filter(e => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4).length)
  check(scrollers <= 1, 'la ventana tiene una sola barra para desplazarse')
  await dialog.getByRole('button', { name: 'Guardar ingreso' }).click()
  await page.locator('td', { hasText: 'Ofrenda de prueba del recorrido' }).first().waitFor()
  check((await page.locator('tr', { hasText: 'Ofrenda de prueba del recorrido' }).first().innerText()).includes('1.234'), 'el ingreso queda en la lista con su importe')

  // --- Editar ese movimiento ---
  await page.locator('tr', { hasText: 'Ofrenda de prueba del recorrido' }).first().getByRole('button', { name: /Abrir \/ editar/ }).click()
  await dialog.getByLabel('Importe en pesos uruguayos *').fill('1500')
  await dialog.getByRole('button', { name: 'Guardar ingreso' }).click()
  await page.waitForTimeout(400)
  check((await page.locator('tr', { hasText: 'Ofrenda de prueba del recorrido' }).first().innerText()).includes('1.500'), 'editar el movimiento cambia el importe')

  // --- Diezmos ---
  await page.getByRole('button', { name: /Ver montos de diezmos/ }).click()
  check(/\$\s?[\d.]+,\d\d/.test(await page.locator('.finance-tithe').innerText()), 'al ver los diezmos aparece su total aparte')
  await page.screenshot({ path: `${shots}recorrido-dinero.png` })

  // --- Persona nueva con foto ---
  await go(page, '/personas')
  await page.locator('button:visible', { hasText: 'Anotar una visita' }).first().click()
  const person = page.locator('dialog.record-dialog[open]')
  await person.getByLabel('Nombre *').fill('Visita')
  await person.locator('input').nth(2).fill('Del Recorrido').catch(() => undefined)
  await person.locator('.photo-picker-row input[type=file]').setInputFiles(photo)
  await person.locator('.photo-preview-chip img').waitFor()
  check(true, 'la foto de la persona se carga')
  await person.getByRole('button', { name: /Guardar visita|Guardar persona/ }).click()
  await page.waitForTimeout(500)
  if (await page.getByRole('button', { name: /Es otra persona|Guardar igual|Crear nueva/ }).count()) await page.getByRole('button', { name: /Es otra persona|Guardar igual|Crear nueva/ }).first().click()
  await page.locator('dialog.record-dialog[open]').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)
  check(await page.getByText(/Visita/).count() > 0, 'la persona nueva queda en la lista')

  // --- Importar personas: Excel con fechas de Excel ---
  await page.getByRole('button', { name: /Importar del formulario/ }).click()
  const xlsx = await testXlsx([
    ['Marca temporal', 'Nombre', 'Apellidos', 'Celular', 'Fecha de nacimiento', '¿Estás bautizado/a?', 'Autorización'],
    ['18/12/2026', 'Excelina', 'Planilla', '099111222', 32947, 'Sí', 'Acepto'],
    ['18/12/2026', 'Ñandú', 'Acentuado', '099333444', '05/05/1990', 'No', 'Acepto']
  ])
  await page.locator('.people-import-file input').setInputFiles(xlsx)
  await page.locator('.people-import-list').waitFor()
  const fromExcel = await page.locator('.people-import-list').innerText()
  check(fromExcel.includes('Excelina Planilla') && fromExcel.includes('Ñandú Acentuado'), 'lee un archivo de Excel (.xlsx) con acentos y eñes')
  await page.getByRole('button', { name: 'Elegir otro archivo' }).click()

  // CSV guardado con Excel en Windows: punto y coma y acentos en otra codificación
  const latin1 = Buffer.from('Nombre;Apellidos;Celular\r\nJosé;Peña;091000111\r\n', 'latin1')
  await page.locator('.people-import-file input').setInputFiles({ name: 'personas.csv', mimeType: 'application/vnd.ms-excel', buffer: latin1 })
  await page.locator('.people-import-list').waitFor()
  check((await page.locator('.people-import-list').innerText()).includes('José Peña'), 'lee un CSV de Excel con punto y coma y acentos')
  await page.getByRole('button', { name: 'Elegir otro archivo' }).click()

  // Enlaces de Google mal pegados: avisos claros, en castellano
  await page.getByText('Leer desde un enlace').click()
  const link = page.getByLabel('Enlace de la hoja de Google')
  await link.fill('https://forms.gle/abc123')
  await page.getByRole('button', { name: 'Leer hoja' }).click()
  check((await page.locator('.people-import-error').innerText()).includes('enlace del formulario'), 'si pega el enlace del formulario, explica qué enlace usar')
  await page.locator('.people-import-close').click()

  // --- Células: importar respuestas desde Excel ---
  await go(page, '/celulas')
  const cellName = (await page.locator('.cells-table-wrap tbody tr td').first().innerText()).split('\n')[0].trim()
  await page.getByRole('button', { name: /Importar respuestas/ }).click()
  const cells = await testXlsx([['Célula', 'Adultos', 'Visitas', 'Niños', 'Ofrenda', 'Líder'], [cellName, 9, 2, 3, 450, 'Líder de prueba']], 'celulas.xlsx')
  await page.locator('.cell-file-drop input').setInputFiles(cells)
  await page.getByText(/1 respuesta importada/).waitFor({ timeout: 5000 })
  check(true, `las respuestas de las células se importan desde Excel (${cellName})`)

  // --- Pedido de un comité: responder ---
  await go(page, '/tareas')
  await page.locator('.request-card, .local-empty').first().waitFor()
  const answer = page.locator('.request-card button', { hasText: 'Entregar' }).first()
  if (await answer.count()) {
    await answer.click()
    await page.getByPlaceholder(/Fue de bendición/).fill('Respuesta del recorrido de prueba')
    await page.locator('.qm-photo input[type=file]').setInputFiles(photo)
    await page.locator('.qm-request-photos img').first().waitFor()
    await page.getByRole('button', { name: /Enviar al comité/ }).click()
    await page.getByText('¡Entregado!').waitFor()
    check(true, 'responde un pedido de comité con texto y foto')
    await page.getByRole('button', { name: 'Volver al inicio' }).click()
  } else {
    check(await page.getByText('No hay nada pendiente').count() === 1, 'sin pedidos pendientes, lo dice')
  }

  // --- Calendario: evento nuevo ---
  await go(page, '/calendario')
  await page.getByRole('button', { name: /Nuevo evento/ }).first().click()
  const event = page.locator('dialog.record-dialog[open], [role=dialog]').last()
  await event.getByLabel(/Nombre \*/).fill('Vigilia del recorrido')
  await event.getByRole('button', { name: /Guardar|Crear/ }).last().click()
  await page.waitForTimeout(500)
  check(await page.getByText('Vigilia del recorrido').count() > 0, 'el evento nuevo aparece en el calendario')

  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'nada se sale de la pantalla')
})

// Un pedido de punta a punta: Nacional lo crea, la congregación lo ve y responde, Nacional ve la respuesta.
await run('Pedido de comité de punta a punta', async ({ browser, check, watch }) => {
  const page = await (await browser.newContext(desktop)).newPage()
  watch(page)
  const switchTo = async space => {
    await page.locator('button[title^="Cambiar de espacio"]').first().click()
    await page.getByRole('button', { name: space }).click()
    if (/Congregación/.test(String(space)) && await page.getByRole('button', { name: 'Saltar' }).count()) await page.getByRole('button', { name: 'Saltar' }).click()
    await page.waitForTimeout(500)
  }
  await openDemo(page)
  await go(page, '/comites')
  await page.getByRole('button', { name: /Nueva actividad nacional/ }).click()
  const form = page.locator('dialog.record-dialog[open]')
  await form.locator('input').first().fill('Pedido del recorrido')
  await form.getByRole('button', { name: 'Asignar a congregaciones' }).click()
  await page.locator('td', { hasText: 'Pedido del recorrido' }).first().waitFor()
  check(true, 'Nacional crea el pedido y lo asigna a las congregaciones')

  await switchTo(/Congregación Maldonado/)
  await go(page, '/tareas')
  const card = page.locator('.request-card', { hasText: 'Pedido del recorrido' })
  await card.waitFor()
  check(true, 'la congregación ve el pedido nuevo en «Entregas»')
  await card.getByRole('button', { name: /Entregar/ }).click()
  await page.getByPlaceholder(/Fue de bendición/).fill('Lo hicimos el domingo, vinieron 30.')
  await page.locator('.qm-photo input[type=file]').setInputFiles(await testPhoto(browser))
  await page.locator('.qm-request-photos img').first().waitFor()
  await page.getByRole('button', { name: /Enviar al comité/ }).click()
  await page.getByText('¡Entregado!').waitFor()
  check(true, 'la congregación responde con texto y foto')

  await switchTo(/Administración Nacional/)
  await go(page, '/comites')
  await page.waitForTimeout(500)
  const text = await page.locator('main').innerText()
  check(text.includes('Lo hicimos el domingo'), 'Nacional ve la respuesta de la congregación')
  await page.screenshot({ path: `${shots}recorrido-pedido.png`, fullPage: true })
})
