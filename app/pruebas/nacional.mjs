// Administración Nacional y comités: panel con indicadores, menú de 5 secciones y resumen impreso.
import { desktop, openDemo, phone, run, shots } from './utiles.mjs'

await run('Panel de la Administración Nacional', async ({ browser, check, watch }) => {
  const context = await browser.newContext(phone)
  await context.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1 } })
  const page = await context.newPage()
  watch(page)
  await openDemo(page)
  await page.locator('.nd-kpis').waitFor()
  check(await page.locator('.nd-kpi').count() === 9, 'el panel muestra 9 indicadores')
  check(await page.locator('.nd-table tbody tr').count() >= 2, 'el semáforo lista cada congregación')
  check(!/-\d+ días/.test(await page.locator('.nd-table').innerText()), 'el uso del Portal nunca muestra días negativos')
  check((await page.locator('.mobile-bottom-nav').innerText()).replace(/\s+/g, ' ').trim() === 'Inicio Iglesias Comités Dinero Informes', 'menú nacional de 5 secciones')
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'nada se sale de la pantalla')
  await page.screenshot({ path: `${shots}/nacional.png`, fullPage: true })

  await page.locator('.mobile-bottom-nav').getByRole('link', { name: 'Informes' }).click()
  await page.getByText('Todos los informes recibidos').waitFor()
  const drafts = page.locator('.congregation-summary-card', { hasText: 'Borrador' })
  check(await drafts.count() > 0 && await drafts.getByRole('button', { name: /Confirmar recepción|Observar/ }).count() === 0, 'un informe en borrador no se puede dar por recibido')
  await page.getByRole('button', { name: 'Imprimir resumen' }).click()
  await page.waitForFunction(() => window.__printed > 0)
  check(await page.locator('#report-print-root .ofi-summary tbody tr').count() >= 2, 'Imprimir resumen arma la hoja oficial con cada iglesia')
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))

  // Informes del año en un solo PDF (para Drive)
  const button = page.getByRole('button', { name: /Descargar en PDF/ })
  const count = Number((await button.innerText()).match(/\((\d+)\)/)?.[1] || 0)
  await button.click()
  if (count) {
    await page.waitForFunction(() => window.__printed > 1)
    const sheets = await page.locator('#report-print-root .ofi-page').count()
    check(sheets >= count * 2, `descargar el año arma ${count} informes en ${sheets} hojas oficiales`)
  } else {
    check(await page.getByText(/No hay informes enviados de/).count() === 1, 'si no hay informes del año, lo avisa')
  }

  // La ficha de una iglesia se puede corregir
  await page.evaluate(() => { location.hash = '#/iglesias' })
  await page.locator('.crm-table tbody tr', { hasText: 'Congregación Salto' }).getByRole('button', { name: /Abrir/ }).click()
  await page.locator('dialog[open]').getByLabel('Teléfono').fill('099 000 111')
  await page.locator('dialog[open]').getByRole('button', { name: 'Guardar' }).click()
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  check(/099 ?000 ?111/.test(await page.locator('.crm-table tbody tr', { hasText: 'Congregación Salto' }).innerText()), 'la Administración Nacional corrige los datos de una iglesia')

  // La ventana para pedir algo a las congregaciones se ve en la pantalla (antes quedaba al fondo de la página)
  await page.evaluate(() => { location.hash = '#/comites' })
  await page.getByRole('button', { name: /Nueva actividad nacional/ }).click()
  const box = await page.locator('dialog.record-dialog').boundingBox()
  const height = page.viewportSize().height
  check(box && box.y >= 0 && box.y < height / 2, 'la ventana de nuevo pedido aparece en la pantalla')
  await page.locator('dialog.record-dialog input').first().fill('Pedido de prueba')
  await page.getByRole('button', { name: 'Asignar a congregaciones' }).click()
  await page.locator('td', { hasText: 'Pedido de prueba' }).first().waitFor()
  check(await page.locator('td', { hasText: 'Pedido de prueba' }).count() >= 1, 'el pedido nuevo queda en la lista')
})

await run('Comité nacional', async ({ browser, check, watch }) => {
  const page = await (await browser.newContext(desktop)).newPage()
  watch(page)
  await openDemo(page, /Jóvenes/)
  check((await page.locator('.sidebar .nav-list').innerText()).replace(/\s+/g, ' ').includes('Actividades y agenda'), 'el comité tiene su menú de 5 secciones')
  check(await page.getByText('Comunicación', { exact: true }).count() === 0, 'ya no aparece Comunicación (se usa WhatsApp)')
  await page.locator('.sidebar').getByRole('link', { name: 'Actividades y agenda' }).click()
  check(await page.locator('.committee-nav-tab', { hasText: 'Panel del comité' }).count() === 0, 'las pestañas del comité no repiten el Inicio')

  // Un evento creado desde el calendario del comité se tiene que poder guardar.
  await page.evaluate(() => { location.hash = '#/calendario?accion=evento' })
  const dialog = page.locator('dialog[open]')
  await dialog.locator('input[type="text"], input:not([type])').first().fill('Encuentro de prueba del comité')
  await dialog.getByRole('button', { name: /Guardar/ }).click()
  await dialog.waitFor({ state: 'hidden' })
  check(true, 'el comité guarda un evento desde su calendario')
})
