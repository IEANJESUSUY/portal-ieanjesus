// Informe cuatrimestral: la presentación que cada comité proyecta en la congregación (apaisada, con sus colores).
// Sigue el formato que ya usan: portada, integrantes, reuniones, una diapositiva por actividad con sus fotos,
// visitas, tesorería, resultados y cierre. Se arma sola con lo cargado y solo muestra lo que tiene contenido.
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { formatDate, money, plural, type Row } from '../utils'
import { AVERAGES, FACTS, JUNTA, localCommitteeName, MONTHS, type CommitteeReportData } from './model'
import { longDate } from './pieces'

// Colores de cada comité: [franja, letra de la franja, nombre en la franja, color de títulos y cuadros, letra sobre ese color]
const THEMES: Record<string, [band: string, ink: string, strong: string, accent: string, onAccent: string]> = {
  damas: ['linear-gradient(100deg, #f07fb2, #ffc2cd 45%, #f7a3c4)', '#6d2480', '#6d2480', '#a62a7e', '#ffffff'],
  caballeros: ['#03205e', '#ffffff', '#ffb400', '#ffb400', '#03205e'],
  comunicaciones: ['#050505', '#ffffff', '#19b457', '#0b8a3e', '#ffffff'],
  jovenes: ['#33207a', '#ffffff', '#ff9d52', '#d9570f', '#ffffff'],
  escuela_dominical: ['#0a5a78', '#ffffff', '#ffd451', '#0a5a78', '#ffffff'],
  obra_social: ['#8c2219', '#ffffff', '#ffcf8f', '#8c2219', '#ffffff'],
  misiones: ['#0b4a8f', '#ffffff', '#8ad4ff', '#0b4a8f', '#ffffff'],
  musica: ['#4a1a44', '#ffffff', '#f6b95f', '#7a2c70', '#ffffff'],
  junta: ['#214e79', '#ffffff', '#ffd97a', '#214e79', '#ffffff']
}
export function themeStyle(committeeKey: string) {
  const [band, ink, strong, accent, onAccent] = THEMES[committeeKey] || THEMES.junta
  return { '--dk-band': band, '--dk-ink': ink, '--dk-strong': strong, '--dk-accent': accent, '--dk-on': onAccent } as CSSProperties
}

type Slide = { full?: boolean; node: ReactNode }
const short = (text: string, max: number) => (text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, '')}…` : text)
const groupsOf = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size))
const pesos = (n: number) => money(n).replace(/,00$/, '')
const Photos = ({ list, alt }: { list: string[]; alt: string }) => <div className={`dk-photos n${list.length}`}>{list.map((p, i) => <img key={i} src={p} alt={alt} />)}</div>

export function buildSlides(data: CommitteeReportData, report: Row): Slide[] {
  const junta = data.committeeKey === JUNTA
  const name = localCommitteeName(data.committeeKey)
  const city = report.place || data.church?.city || data.church?.name || ''
  const ordinal = ['Primer', 'Segundo', 'Tercer'][Number(data.period.key.slice(-1)) - 1]
  const members: Array<{ name: string; role: string }> = report.members || []
  const allPhotos = [...data.highlights, ...data.meetings, ...data.visits].flatMap(i => i.photos)
  const cover = report.cover || allPhotos[0]
  const slides: Slide[] = []
  const add = (node: ReactNode, full = false) => slides.push({ node, full })

  add(
    <div className={`dk-cover${cover ? ' photo' : ''}`}>
      <div><h1>{!junta && <>Comité de<br /></>}<b>{name}</b></h1><p><strong>Informe</strong> {ordinal.toLowerCase()} cuatrimestre</p><p className="dk-pills"><b>{data.period.key.slice(0, 4)}</b><span>{city}</span></p></div>
      {cover && <img src={cover} alt="" />}
    </div>, true
  )

  if (members.length) {
    add(
      <div className="dk-team"><h2>{junta ? 'Integrantes de la ' : 'Integrantes del '}<b>{junta ? 'junta' : 'comité'}</b></h2>
        <ul className={members.length > 4 ? 'many' : ''}>{members.slice(0, 12).map((m, i) => <li key={i}><strong>{m.name}</strong><span>{m.role}</span></li>)}</ul></div>, true
    )
  }

  groupsOf(data.meetings, 6).forEach((group, i) => add(
    <div><h2>Reuniones <span>{i ? '(continuación)' : 'realizadas'}</span></h2>
      <table className="dk-table"><thead><tr><th>Día</th><th>Temas tratados</th></tr></thead>
        <tbody>{group.map(m => <tr key={m.id}><td>{formatDate(m.date)}</td><td>{short(m.body || m.title, 130)}</td></tr>)}</tbody></table></div>
  ))

  if (junta && data.lists) {
    const values = AVERAGES.map(([key, label]) => ({ label, value: Number(report.metrics?.[key] ?? data.averages[key]) }))
    add(<div><h2>Asistencia <span>promedio en los cultos</span></h2><div className="dk-numbers">{[...values, { label: 'Total', value: values.reduce((s, v) => s + v.value, 0) }].map(v => <div key={v.label}><strong>{v.value}</strong><span>{v.label}</span></div>)}</div></div>)
  }
  const facts = FACTS.map(([key, , bold]) => ({ label: bold, ...(report.facts?.[key] || {}) })).filter(f => Number(f.count))
  if (junta && facts.length) {
    add(<div><h2>Nos <span>gozamos</span></h2><div className="dk-numbers">{facts.map(f => <div key={f.label}><strong>{f.count}</strong><span>{f.label}</span>{f.names && <small>{short(f.names, 90)}</small>}</div>)}</div></div>)
  }

  // Con fotos: una diapositiva cada una. Sin fotos: juntas, de a cuatro.
  data.highlights.filter(a => a.photos.length).forEach(a => add(
    <div className="dk-activity">
      <div>
        <h2>{short(a.title, 60)}</h2>
        <p className="dk-ribbon">{longDate(a.date).replace(/^./, c => c.toUpperCase())}</p>
        {a.body && <p>{short(a.body, 330)}</p>}
        {a.results && <p><b>{short(a.results, 170)}</b></p>}
        {a.attendance > 0 && <p>Asistieron <b>{a.attendance} personas</b>.</p>}
      </div>
      <Photos list={a.photos.slice(0, 4)} alt={a.title} />
    </div>
  ))
  const plain = data.highlights.filter(a => !a.photos.length)
  groupsOf(plain, 4).forEach(group => add(
    <div><h2>{plain.length < data.highlights.length ? 'Otras' : 'Nuestras'} <span>actividades</span></h2>
      <ul className="dk-cards">{group.map(a => <li key={a.id}><small>{formatDate(a.date)}</small><strong>{short(a.title, 60)}</strong><p>{short([a.body, a.results].filter(Boolean).join(' '), 170)}</p></li>)}</ul></div>
  ))

  if (data.visits.length) {
    const photos = data.visits.flatMap(v => v.photos)
    const list = (rows: typeof data.visits, two: boolean) => <ul className={`dk-list${two ? ' two' : ''}`}>{rows.map(v => <li key={v.id}>{short(v.families || v.title, 55)}</li>)}</ul>
    const perSlide = photos.length ? 8 : 16
    groupsOf(data.visits, perSlide).forEach((group, i) => {
      const pics = photos.slice(i * 3, i * 3 + 3)
      add(pics.length
        ? <div className="dk-activity"><div><h2>Visitas</h2>{!i && <p className="dk-ribbon">{plural(data.visits.length, 'visita realizada', 'visitas realizadas')}</p>}{list(group, false)}</div><Photos list={pics} alt="Visita" /></div>
        : <div><h2>Visitas <span>realizadas</span></h2>{list(group, true)}</div>)
    })
    groupsOf(photos.slice(Math.ceil(data.visits.length / perSlide) * 3), 4).slice(0, 4).forEach(pics => add(<div className="dk-gallery"><Photos list={pics} alt="Visita" /></div>))
  }

  if (data.money.length) {
    const rows = data.period.months.map(m => {
      const month = data.money.filter(t => t.date.startsWith(m))
      const sum = (d: string) => month.filter(t => t.direction === d).reduce((s, t) => s + Number(t.amount || 0), 0)
      return { m, income: sum('Ingreso'), expenses: sum('Egreso') }
    })
    add(
      <div><h2>{junta ? 'Actividades' : 'Tesorería'} <span>{junta ? 'económicas' : 'del comité'}</span></h2>
        <table className="dk-table money"><thead><tr><th>Mes</th><th>Entró</th><th>Salió</th></tr></thead>
          <tbody>{rows.map(r => <tr key={r.m}><td>{MONTHS[Number(r.m.slice(5, 7)) - 1].replace(/^./, c => c.toUpperCase())}</td><td>{pesos(r.income)}</td><td>{pesos(r.expenses)}</td></tr>)}</tbody>
          <tfoot><tr><td>Queda del cuatrimestre</td><td colSpan={2}>{pesos(data.income - data.expenses)}</td></tr></tfoot></table></div>
    )
  }

  const numbers = [
    { value: data.highlights.length, label: data.highlights.length === 1 ? 'actividad' : 'actividades' },
    { value: data.meetings.length, label: data.meetings.length === 1 ? 'reunión' : 'reuniones' },
    { value: data.visits.length, label: data.visits.length === 1 ? 'visita a hermanos' : 'visitas a hermanos' }
  ].filter(n => n.value)
  if (numbers.length > 1) add(<div><h2>El cuatrimestre <span>en números</span></h2><div className="dk-numbers">{numbers.map(n => <div key={n.label}><strong>{n.value}</strong><span>{n.label}</span></div>)}</div></div>)

  add(<div className="dk-end"><p className="dk-pills"><b>{junta ? name : `Comité de ${name}`}</b></p><h1><b>Muchas gracias</b></h1><p>Dios los bendiga</p><blockquote>«Mas a Dios gracias, que nos da la victoria por el Señor nuestro Jesucristo.» <b>1 Corintios 15:57</b></blockquote></div>, true)
  return slides
}

function SlideView({ slide, data, onClick }: { slide: Slide; data: CommitteeReportData; onClick?: () => void }) {
  const junta = data.committeeKey === JUNTA
  return (
    <section className={`dk-slide${slide.full ? ' full' : ''}`} style={themeStyle(data.committeeKey)} onClick={onClick}>
      {!slide.full && (
        <header className="dk-band">
          <span>{junta ? 'IEANJESÚS' : 'Comité de'}<b>{localCommitteeName(data.committeeKey)}</b></span>
          <span className="dk-pills"><b>{['1er', '2do', '3er'][Number(data.period.key.slice(-1)) - 1]}</b><span>Cuatrimestre</span></span>
        </header>
      )}
      <div className="dk-content">{slide.node}</div>
    </section>
  )
}

export function DeckSlides({ data, report }: { data: CommitteeReportData; report: Row }) {
  const slides = useMemo(() => buildSlides(data, report), [data, report])
  return <div className="dk-deck">{slides.map((slide, i) => <SlideView key={i} slide={slide} data={data} />)}</div>
}

// Presentación a pantalla completa: se pasa tocando, con las flechas o con el control de la computadora.
export function PresentDeck({ data, report, onClose }: { data: CommitteeReportData; report: Row; onClose: () => void }) {
  const slides = useMemo(() => buildSlides(data, report), [data, report])
  const [index, setIndex] = useState(0)
  const move = (by: number) => setIndex(i => Math.min(slides.length - 1, Math.max(0, i + by)))
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); move(1) }
      if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); move(-1) }
      if (e.key === 'Escape') onClose()
    }
    const root = document.documentElement
    let full = false
    const onFull = () => { if (document.fullscreenElement) full = true; else if (full) onClose() }
    document.addEventListener('keydown', onKey)
    document.addEventListener('fullscreenchange', onFull)
    root.requestFullscreen?.().catch(() => undefined)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('fullscreenchange', onFull)
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    }
  }, [])
  return createPortal(
    <div className="dk-present" role="dialog" aria-modal="true" aria-label="Presentación">
      <SlideView slide={slides[index]} data={data} onClick={() => move(1)} />
      <nav>
        <button type="button" aria-label="Anterior" disabled={!index} onClick={() => move(-1)}><ChevronLeft size={24} /></button>
        <span>{index + 1} / {slides.length}</span>
        <button type="button" aria-label="Siguiente" disabled={index === slides.length - 1} onClick={() => move(1)}><ChevronRight size={24} /></button>
        <button type="button" aria-label="Cerrar la presentación" onClick={onClose}><X size={22} /></button>
      </nav>
    </div>,
    document.body
  )
}
