// Hojas A4 del informe del comité y de la junta, con la planilla de la iglesia (franja azul, cuadros y escudo de fondo).
// Los bloques se miden y se reparten solos en hojas: nunca se corta un cuadro por la mitad.
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { DeckSlides } from './QuarterDeck'
import { createPortal } from 'react-dom'
import escudo from '../assets/escudo-marca-de-agua.webp'
import { formatDate, money, today, type Row } from '../utils'
import { AVERAGES, CHECKS, FACTS, JUNTA, localCommitteeName, shortDate, signatures, type CommitteeReportData, type ReportItem } from './model'

type Block = { key: string; node: ReactNode; newPage?: boolean }

const Title = ({ light, bold, after }: { light?: string; bold: string; after?: string }) => (
  <h2 className="inf-title">{light} <b>{bold}</b> {after}</h2>
)
const Pair = ({ label, value }: { label: string; value?: ReactNode }) => (
  <div className="inf-pair"><strong>{label}</strong><span>{value || ' '}</span></div>
)
const Line = ({ left, right, wide }: { left: ReactNode; right: ReactNode; wide?: boolean }) => (
  <div className={`inf-line${wide ? ' wide' : ''}`}><span>{left}</span><span>{right}</span></div>
)
const pairs = <T,>(list: T[]) => Array.from({ length: Math.ceil(list.length / 2) }, (_, i) => list.slice(i * 2, i * 2 + 2))
const withAttendance = (item: ReportItem) => [item.body, item.attendance ? `Asistieron ${item.attendance} personas.` : ''].filter(Boolean).join('\n')

// Un texto muy largo se reparte en varios cuadros, para que ninguno sea más alto que la hoja.
function chunks(text: string, maxLines = 26, perLine = 60) {
  const parts: string[] = []
  let current = ''
  let lines = 0
  for (const paragraph of String(text || '').split('\n')) {
    for (const piece of paragraph.match(new RegExp(`.{1,${perLine * 6}}(?:\\s|$)|.{1,${perLine * 6}}`, 'g')) || ['']) {
      const size = Math.max(1, Math.ceil(piece.length / perLine))
      if (lines + size > maxLines && current) { parts.push(current); current = ''; lines = 0 }
      current += piece
      lines += size
    }
    current += '\n'
  }
  return [...parts, current].map(p => p.trim()).filter(Boolean)
}
const textBlocks = (key: string, label: string, text: string): Block[] =>
  chunks(text).map((part, i) => ({ key: `${key}-${i}`, node: <div className="inf-box"><b>{label}</b><p>{part}</p></div> }))

// El título de una sección va pegado a su primer renglón, para que no quede solo al pie de una hoja.
function section(key: string, title: ReactNode, rows: ReactNode[]): Block[] {
  return rows.map((row, i) => ({ key: `${key}-${i}`, node: i ? row : <>{title}{row}</> }))
}

function activityBlocks(items: ReportItem[], junta: boolean): Block[] {
  return items.flatMap((item, i) => {
    const from = junta && item.committeeKey !== JUNTA ? ` · ${localCommitteeName(item.committeeKey)}` : ''
    const [first, ...rest] = chunks(withAttendance(item))
    return [
      {
        key: `act-${item.id}`,
        node: (
          <>
            {i === 0 && <Title light="ACTIVIDADES" bold="DESTACADAS" />}
            <div className="inf-activity-head"><span>{i + 1}</span><strong>{item.title}<small>{formatDate(item.date)}{item.place ? ` · ${item.place}` : ''}{from}</small></strong></div>
            <div className="inf-box"><b>DESARROLLO</b><p>{first || ' '}</p></div>
          </>
        )
      },
      ...textBlocks(`mas-${item.id}`, 'DESARROLLO', rest.join('\n')),
      ...textBlocks(`res-${item.id}`, 'RESULTADOS', item.results)
    ]
  })
}

function photoBlocks(items: ReportItem[], perItem = 4, max = 24): Block[] {
  const photos = items.flatMap(item => item.photos.slice(0, perItem).map(photo => ({ photo, item }))).slice(0, max)
  return pairs(photos).map((row, i) => ({
    key: `foto-${i}`,
    newPage: i === 0,
    node: (
      <>
        {i === 0 && <Title light="FOTOS DE LAS" bold="ACTIVIDADES" />}
        <div className="inf-photos">
          {row.map(({ photo, item }, j) => (
            <figure key={j}><img src={photo} alt={item.title} /><figcaption>{item.title} · {shortDate(item.date)}</figcaption></figure>
          ))}
        </div>
      </>
    )
  }))
}

function moneyBlocks(data: CommitteeReportData): Block[] {
  if (!data.money.length) return []
  const head = <div className="inf-money head"><span>DESARROLLO</span><span>MONTO</span></div>
  return [
    ...section('money', <><Title light={data.committeeKey === JUNTA ? 'ACTIVIDADES' : 'REGISTRO'} bold={data.committeeKey === JUNTA ? 'ECONÓMICAS' : 'ECONÓMICO'} />{head}</>, data.money.map(t => (
      <div className="inf-money"><span>{shortDate(t.date)} · {t.name}{t.direction === 'Egreso' ? ' (gasto)' : ''}</span><span>{t.direction === 'Egreso' ? '− ' : ''}{money(Number(t.amount))}</span></div>
    ))),
    {
      key: 'money-total',
      node: (
        <>
          <p className="inf-sum">Entró <b>{money(data.income)}</b> y salió <b>{money(data.expenses)}</b></p>
          <div className="inf-money total"><span>SALDO DEL PERÍODO</span><span>{money(data.income - data.expenses)}</span></div>
        </>
      )
    }
  ]
}

function closing(report: Row): Block {
  return {
    key: 'firmas',
    node: (
      <div className="inf-signatures">
        {signatures(report.members).map(s => <div key={s.role}><i /><strong>{s.name || ' '}</strong><span>{s.role}</span></div>)}
      </div>
    )
  }
}

function buildBlocks(data: CommitteeReportData, report: Row): Block[] {
  const junta = data.committeeKey === JUNTA
  const date = report.submittedAt ? new Date(report.submittedAt).toLocaleDateString('sv-SE') : today()
  const members: Array<{ name: string; role: string }> = report.members || []
  const blocks: Block[] = [{
    key: 'datos',
    node: (
      <>
        <div className="inf-place"><strong>LUGAR</strong><span>{report.place || ' '}</span><strong>FECHA</strong><span>{formatDate(date)}</span></div>
        <Pair label="MES" value={data.period.title} />
        {junta
          ? <><Pair label="CONGREGACIÓN" value={data.church?.name} /><Pair label="PASTOR" value={report.pastor} /></>
          : <Pair label="COMITÉ" value={localCommitteeName(data.committeeKey)} />}
        {members.length > 0 && <Pair label="INTEGRANTES" value={<span className="inf-members">{members.map((m, i) => <span key={i}>{m.name} <em>– {m.role}</em></span>)}</span>} />}
      </>
    )
  }]

  if (data.meetings.length || !junta) {
    blocks.push(...section('reuniones', <Title bold="REUNIONES" after={junta ? 'JUNTA LOCAL' : 'DEL COMITÉ'} />,
      data.meetings.length
        ? data.meetings.flatMap(i => chunks(i.body || i.title).map((part, j) => <Line left={j ? ' ' : formatDate(i.date)} right={part} />))
        : [<Line left=" " right="Sin reuniones cargadas en el mes" />]))
  }
  if (junta) blocks.push(averagesBlock(data, report), ...factBlocks(report))
  else {
    blocks.push({
      key: 'controles',
      node: (
        <div className="inf-checks">
          {CHECKS.map(([key, label, note]) => (
            <div key={key}>
              <span>{label.replace(/[¿?]/g, '')}{note && report.checks?.[note] && <small>{report.checks[note]}</small>}</span>
              {['Sí', 'No'].map(option => <i key={option} className={report.checks?.[key] === option ? 'on' : ''}>{option.toUpperCase()}</i>)}
            </div>
          ))}
        </div>
      )
    })
  }
  if (data.visits.length) {
    blocks.push(...section('visitas', <><Title light="VISITAS" bold="REALIZADAS" /><div className="inf-line head"><span>FECHA</span><span>FAMILIAS VISITADAS</span></div></>,
      data.visits.flatMap(i => {
        const [first, ...rest] = chunks(i.body)
        return [<Line left={formatDate(i.date)} right={<>{i.families || i.title}{first && <small>{first}</small>}</>} />, ...rest.map(part => <Line left=" " right={<small>{part}</small>} />)]
      })))
  }
  blocks.push(...activityBlocks(data.highlights, junta))
  blocks.push(...moneyBlocks(data))
  if (report.notes) blocks.push(...textBlocks('notas', 'NOTAS', report.notes))
  blocks.push(closing(report))
  const withPhotos = [...data.meetings, ...data.visits, ...data.highlights].filter(i => i.photos.length).sort((a, b) => a.date.localeCompare(b.date))
  blocks.push(...photoBlocks(withPhotos))
  return blocks
}

const averagesBlock = (data: CommitteeReportData, report: Row): Block => {
  const values = AVERAGES.map(([key, label]) => ({ label, value: Number(report.metrics?.[key] ?? data.averages[key]) }))
  return {
    key: 'promedios',
    node: (
      <>
        <Title bold="PROMEDIO TOTAL DE ASISTENCIA" after="EN LOS CULTOS" />
        <div className="inf-averages">
          {[...values, { label: 'TOTAL', value: values.reduce((s, v) => s + v.value, 0) }].map(v => <div key={v.label}><strong>{v.label}</strong><span>{v.value}</span></div>)}
        </div>
      </>
    )
  }
}
const factBlocks = (report: Row): Block[] => FACTS.map(([key, before, bold]) => ({
  key: `hecho-${key}`,
  node: <div className="inf-fact"><span>{before}<b>{bold}</b></span><strong>{report.facts?.[key]?.count || 0}</strong><p>{report.facts?.[key]?.names || ' '}</p></div>
}))

const PAGE_RATIO = 297 / 210
const PADDING = 0.045 // aire arriba y abajo de cada hoja, en anchos de hoja

export function ReportSheets({ data, report }: { data: CommitteeReportData; report: Row }) {
  const blocks = useMemo(() => buildBlocks(data, report), [data, report])
  const measure = useRef<HTMLDivElement>(null)
  const [pages, setPages] = useState<number[][]>([blocks.map((_, i) => i)])

  useLayoutEffect(() => {
    const split = () => {
      const root = measure.current
      if (!root || !root.offsetWidth) return
      const width = root.getBoundingClientRect().width
      const nodes = Array.from(root.querySelectorAll<HTMLElement>(':scope > .inf-body > .inf-block'))
      const gap = width * 0.016
      const band = (root.querySelector('.inf-band')?.getBoundingClientRect().height || 0) + width * 0.04
      const limit = width * (PAGE_RATIO - 2 * PADDING) - 2
      const next: number[][] = [[]]
      let used = band
      nodes.forEach((node, i) => {
        const height = node.getBoundingClientRect().height + gap
        const page = next[next.length - 1]
        if (page.length && (used + height > limit || blocks[i].newPage)) {
          next.push([i])
          used = height
        } else {
          page.push(i)
          used += height
        }
      })
      setPages(current => (JSON.stringify(current) === JSON.stringify(next) ? current : next))
    }
    split()
    // La letra de la planilla cambia el alto de los renglones: se vuelve a medir cuando termina de cargar.
    void document.fonts?.ready.then(split)
    const observer = new ResizeObserver(split)
    if (measure.current) observer.observe(measure.current)
    return () => observer.disconnect()
  }, [blocks])

  const band = <header className="inf-band">REPORTE MENSUAL DE ACTIVIDADES <b>IEANJESÚS {(data.church?.city || data.church?.name || '').toUpperCase()}</b></header>
  const page = (indexes: number[], number: number) => (
    <section key={number} className="inf-page">
      <img className="inf-mark" src={escudo} alt="" />
      {number === 0 && band}
      <div className="inf-body">{indexes.map(i => blocks[i] && <div key={blocks[i].key} className="inf-block">{blocks[i].node}</div>)}</div>
      {pages.length > 1 && <footer className="inf-number">{localCommitteeName(data.committeeKey)} · {data.period.title} · hoja {number + 1} de {pages.length}</footer>}
    </section>
  )
  return (
    <div className="inf-sheets">
      <div className="inf-page inf-measure" ref={measure} aria-hidden="true">
        {band}
        <div className="inf-body">{blocks.map(b => <div key={b.key} className="inf-block">{b.node}</div>)}</div>
      </div>
      {pages.map(page)}
    </div>
  )
}

// Muestra las hojas con su ancho real, achicadas para que entren en la pantalla: lo que se ve es lo que se imprime.
export function ReportPreview({ data, report }: { data: CommitteeReportData; report: Row }) {
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ scale: 0.4, height: 0 })
  const deck = data.period.kind === 'quarterly'
  const width = deck ? 1280 : 794
  useLayoutEffect(() => {
    const fit = () => {
      if (!outer.current || !inner.current) return
      const scale = Math.min(1, outer.current.clientWidth / width)
      setSize({ scale, height: inner.current.offsetHeight * scale })
    }
    fit()
    const observer = new ResizeObserver(fit)
    if (outer.current) observer.observe(outer.current)
    if (inner.current) observer.observe(inner.current)
    return () => observer.disconnect()
  }, [])
  return (
    <div ref={outer} className="inf-preview" style={{ height: size.height || undefined }}>
      <div ref={inner} style={{ width, transform: `scale(${size.scale})` }}>{deck ? <DeckSlides data={data} report={report} /> : <ReportSheets data={data} report={report} />}</div>
    </div>
  )
}

// Imprime (o guarda en PDF) solo las hojas del informe.
export function PrintSheets({ data, report, onDone }: { data: CommitteeReportData; report: Row; onDone: () => void }) {
  const deck = data.period.kind === 'quarterly'
  useLayoutEffect(() => {
    const html = document.documentElement
    const title = document.title
    const style = document.createElement('style')
    style.textContent = `@page{size:${deck ? '338.67mm 190.5mm' : 'A4 portrait'};margin:0}`
    document.head.append(style)
    html.classList.add('report-studio-open')
    document.title = `${report.name || 'Informe'}`
    let closed = false
    const finish = () => { if (!closed) { closed = true; onDone() } }
    void (async () => {
      const images = Array.from(document.querySelectorAll<HTMLImageElement>('#report-print-root img'))
      await Promise.race([Promise.all([document.fonts?.ready, ...images.map(img => img.decode().catch(() => undefined))]), new Promise(r => setTimeout(r, 8000))])
      await new Promise(r => setTimeout(r, 120))
      if (closed) return
      window.addEventListener('afterprint', finish, { once: true })
      window.print()
    })()
    return () => {
      closed = true
      window.removeEventListener('afterprint', finish)
      html.classList.remove('report-studio-open')
      document.title = title
      style.remove()
    }
  }, [])
  return createPortal(<div id="report-print-root" className="inf-print">{deck ? <DeckSlides data={data} report={report} /> : <ReportSheets data={data} report={report} />}</div>, document.body)
}
