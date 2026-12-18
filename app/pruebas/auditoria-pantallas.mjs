// Revisión de diseño en muchos tamaños de pantalla (celular chico → tele 4K).
// Recorre cada pantalla de cada espacio y busca: textos o números que se salen de su cuadro, página que
// se corre de costado, bordes punteados, letra muy chica, botones partidos en dos renglones y ventanas
// con más de una barra de desplazamiento.
// Uso (desde app):  node pruebas/auditoria-pantallas.mjs [tamaño]   → imprime los problemas encontrados
import { launch, openDemo, shots } from './utiles.mjs'

export const SIZES = {
  'cel-chico': { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true },
  cel: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  tablet: { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true },
  notebook: { viewport: { width: 1280, height: 720 } },
  pc: { viewport: { width: 1366, height: 900 } },
  'tele-fullhd': { viewport: { width: 1920, height: 1080 } },
  'tele-2k': { viewport: { width: 2560, height: 1440 } },
  'tele-4k': { viewport: { width: 3840, height: 2160 } }
}

export const SPACES = [
  ['local', /Congregación Maldonado/, ['/', '/personas', '/celulas', '/comites', '/cultos', '/calendario', '/finanzas', '/informes', '/tareas', '/configuracion']],
  ['nac', null, ['/', '/iglesias', '/personas', '/celulas', '/comites', '/calendario', '/finanzas', '/informes', '/configuracion']],
  ['comite', /Jóvenes/, ['/', '/comites', '/calendario', '/personas', '/finanzas', '/informes']]
]

// Se ejecuta dentro de la página: devuelve la lista de problemas visibles.
export function findProblems() {
  const problems = []
  const visible = el => {
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) return false
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e)
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false
    }
    return true
  }
  const name = el => {
    const cls = typeof el.className === 'string' ? el.className.split(' ').filter(Boolean).slice(0, 2).join('.') : ''
    const text = (el.innerText || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 40)
    return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''} «${text}»`
  }
  const doc = document.documentElement
  const zoom = parseFloat(getComputedStyle(doc).zoom) || 1
  if (doc.scrollWidth > doc.clientWidth + 1) problems.push(`la página se corre de costado (${doc.scrollWidth}px en ${window.innerWidth}px)`)
  const all = [...document.querySelectorAll('body *')].filter(el => !el.closest('svg, script, style, .sr-only, [aria-hidden="true"], .splash'))
  for (const el of all) {
    const s = getComputedStyle(el)
    const hasText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())
    if (!visible(el)) continue
    // Bordes punteados o de rayitas.
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      if (/dashed|dotted/.test(s[`border${side}Style`]) && parseFloat(s[`border${side}Width`]) > 0) { problems.push(`borde punteado en ${name(el)}`); break }
    }
    if (!hasText) continue
    // Letra demasiado chica.
    if (parseFloat(s.fontSize) === 0) continue // texto escondido a propósito (botón solo con ícono)
    if (parseFloat(s.fontSize) < 11) problems.push(`letra de ${s.fontSize} en ${name(el)}`)
    // Texto cortado: más ancho que su caja y sin "…" a propósito.
    const clipped = /hidden|clip|auto|scroll/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 2 && s.textOverflow !== 'ellipsis'
    if (clipped && !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !el.closest('.table-wrap, .table-scroll, [class*="scroll"]')) problems.push(`texto cortado en ${name(el)}`)
    // Texto que se sale del cuadro (tarjeta) que lo contiene.
    const r = el.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(el)
    const tr = range.getBoundingClientRect()
    for (let p = s.textOverflow === 'ellipsis' ? null : el.parentElement; p && p !== document.body; p = p.parentElement) {
      const ps = getComputedStyle(p)
      const boxed = ps.backgroundColor !== 'rgba(0, 0, 0, 0)' || ps.boxShadow !== 'none' || parseFloat(ps.borderTopWidth) > 0
      if (!boxed) continue
      if (/auto|scroll/.test(ps.overflowX)) break
      const pr = p.getBoundingClientRect()
      if (tr.right > pr.right + 2 || tr.left < pr.left - 2) problems.push(`se sale del cuadro: ${name(el)} (en ${name(p).split(' «')[0]})`)
      break
    }
    // Botones cortos partidos en dos renglones («Abrir / editar»).
    if (/^(BUTTON|A)$/.test(el.tagName) || el.closest('button')) {
      const button = el.closest('button, a') || el
      const label = (button.innerText || '').trim()
      const lh = (parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.3) * zoom
      if (label && label.length <= 26 && !label.includes('\n') && tr.height > lh * 1.7) problems.push(`botón partido en renglones: ${name(button)}`)
    }
    void r
  }
  // Ventanas con más de una zona que se desplaza.
  for (const dialog of document.querySelectorAll('dialog[open], [role="dialog"]')) {
    if (!visible(dialog)) continue
    const scrollers = [dialog, ...dialog.querySelectorAll('*')].filter(e => {
      const st = getComputedStyle(e)
      return /auto|scroll/.test(st.overflowY) && e.scrollHeight > e.clientHeight + 4 && e.clientHeight > 40
    })
    if (scrollers.length > 1) problems.push(`ventana con ${scrollers.length} barras de desplazamiento: ${scrollers.map(name).join(' | ')}`)
    const r = dialog.getBoundingClientRect()
    if (r.top < -2 || r.bottom > window.innerHeight + 2) problems.push(`ventana fuera de la pantalla: ${name(dialog)}`)
  }
  return [...new Set(problems)]
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1].endsWith('auditoria-pantallas.mjs')) {
  const only = process.argv[2]
  const browser = await launch()
  const report = {}
  for (const [size, opts] of Object.entries(SIZES)) {
    if (only && !only.split(',').includes(size)) continue
    for (const [space, match, paths] of SPACES) {
      const page = await browser.newPage(opts)
      page.on('pageerror', e => console.log('ERROR', size, space, e.message))
      await openDemo(page, match)
      for (const path of paths) {
        await page.evaluate(p => { location.hash = '#' + p }, path)
        await page.waitForTimeout(500)
        for (const problem of await page.evaluate(findProblems)) {
          ;(report[problem] ||= []).push(`${size}:${space}${path}`)
        }
        if (process.env.FOTOS) await page.screenshot({ path: `${shots}aud-${size}-${space}-${path === '/' ? 'inicio' : path.slice(1)}.png` })
      }
      await page.close()
    }
    // Ventanas: anotar dinero, editar un movimiento con los detalles abiertos, nueva persona y nuevo pedido.
    const page = await browser.newPage(opts)
    await openDemo(page, /Congregación Maldonado/)
    const dialogs = [
      ['/finanzas', 'anotar-dinero', async () => page.getByRole('button', { name: /Anotar dinero/ }).first().click()],
      ['/finanzas', 'editar-movimiento', async () => {
        await page.locator('button:visible', { hasText: 'Abrir / editar' }).first().click()
        const more = page.getByRole('button', { name: /Agregar más detalles/ })
        if (await more.count()) await more.click()
      }],
      ['/personas', 'nueva-persona', async () => page.locator('button:visible', { hasText: 'Anotar persona de la iglesia' }).first().click()]
    ]
    for (const [path, label, open] of dialogs) {
      await page.evaluate(p => { location.hash = '#' + p }, path)
      await page.waitForTimeout(400)
      try {
        await open()
        await page.waitForTimeout(400)
        for (const problem of await page.evaluate(findProblems)) (report[problem] ||= []).push(`${size}:ventana ${label}`)
        if (process.env.FOTOS) await page.screenshot({ path: `${shots}aud-${size}-ventana-${label}.png` })
      } catch (e) {
        ;(report[`no se pudo abrir la ventana ${label}: ${e.message.split('\n')[0]}`] ||= []).push(size)
      }
      await page.keyboard.press('Escape')
      await page.goto(page.url())
      await page.waitForTimeout(300)
    }
    await page.close()
  }
  await browser.close()
  const entries = Object.entries(report).sort((a, b) => b[1].length - a[1].length)
  for (const [problem, where] of entries) console.log(`• ${problem}\n    ${where.length}× ${where.slice(0, 6).join(', ')}${where.length > 6 ? '…' : ''}`)
  console.log(entries.length ? `\n${entries.length} problemas distintos` : '\nSin problemas')
}
