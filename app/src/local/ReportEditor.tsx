// Informe del comité (o de la junta): se arma solo con lo cargado. Acá se completa lo que falta y se imprime.
import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, ChevronLeft, ChevronRight, Pencil, Plus, Presentation, Printer, Send, Trash2 } from 'lucide-react'
import { money, plural, today, type Row, type State } from '../utils'
import { ActivityForm, MoneyForm, type SaveRecord } from './forms'
import { AVERAGES, blankReport, CHECKS, committeeReport, FACTS, JUNTA, lastReport, localCommitteeName, MEMBER_ROLES, periodFor, shiftMonth, shortDate, type ReportItem, type ReportKind } from './model'
import { Counter, FlowHeader, PhotosField } from './pieces'
import { PresentDeck } from './QuarterDeck'
import { PrintSheets, ReportPreview } from './ReportSheets'

type Props = { state: State; churchId: string; committeeKey: string; save: SaveRecord; onExit: () => void; pastor?: boolean; start?: { kind: ReportKind; month: string } }

export function ReportEditor(props: Props) {
  const [kind, setKind] = useState<ReportKind>(props.start?.kind || 'monthly')
  const [month, setMonth] = useState(props.start?.month || today().slice(0, 7))
  const period = periodFor(kind, month)
  const step = kind === 'quarterly' ? 4 : 1
  const next = shiftMonth(period.months[0], step)
  const picker = (
    <div className="qm-card lp-period">
      <div className="lp-segment" role="group" aria-label="Tipo de informe">
        <button type="button" aria-pressed={kind === 'monthly'} onClick={() => setKind('monthly')}>Del mes</button>
        <button type="button" aria-pressed={kind === 'quarterly'} onClick={() => setKind('quarterly')}>Cuatrimestral</button>
      </div>
      <div className="lp-month">
        <button type="button" aria-label="Período anterior" onClick={() => setMonth(shiftMonth(period.months[0], -step))}><ChevronLeft size={22} /></button>
        <strong aria-live="polite">{period.title}</strong>
        <button type="button" aria-label="Período siguiente" disabled={next > today().slice(0, 7)} onClick={() => setMonth(next)}><ChevronRight size={22} /></button>
      </div>
    </div>
  )
  // Cada período es su propio informe: al cambiar, se abre de nuevo.
  return <PeriodReport key={period.key} {...props} period={period} picker={picker} />
}

function PeriodReport({ state, churchId, committeeKey, save, onExit, pastor, period, picker }: Props & { period: ReturnType<typeof periodFor>; picker: React.ReactNode }) {
  const data = committeeReport(state, churchId, committeeKey, period)
  const [report, setReport] = useState<Row>(() => blankReport(data, lastReport(state, churchId, committeeKey)))
  const [editing, setEditing] = useState<{ type: 'activity' | 'money'; row?: Row } | null>(null)
  // Abierto solo la primera vez, cuando todavía no hay integrantes.
  const membersBox = (box: HTMLDetailsElement | null) => { if (box && !box.dataset.ready) { box.dataset.ready = '1'; box.open = !report.members?.length } }
  const [printing, setPrinting] = useState(false)
  const [presenting, setPresenting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const junta = committeeKey === JUNTA
  const locked = report.status === 'Revisado' && !pastor
  const defaultDate = period.to < today() ? period.to : today()

  // Lo que se escribe se guarda solo, un momento después. Un guardado por vez, siempre sobre la misma ficha.
  const latest = useRef(report)
  const timer = useRef(0)
  const chain = useRef<Promise<unknown>>(Promise.resolve())
  const id = useRef<string>(report.id)
  const flush = () => {
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = 0
    chain.current = chain.current.catch(() => undefined).then(async () => {
      const saved = await save('committeeReports', { ...latest.current, id: id.current })
      id.current = saved.id
      setError('')
    }).catch(e => { setError((e as Error).message); throw e })
    return chain.current
  }
  const change = (values: Partial<Row>) => {
    latest.current = { ...latest.current, ...values }
    setReport(latest.current)
    setMessage('')
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void flush().catch(() => undefined), 1200)
  }
  useEffect(() => () => { if (timer.current) void flush().catch(() => undefined) }, [])

  async function setStatus(status: string) {
    latest.current = { ...latest.current, status, submittedAt: status === 'Enviado' ? new Date().toISOString() : latest.current.submittedAt || '' }
    setReport(latest.current)
    try {
      await flush()
      setMessage(status === 'Enviado' ? '¡Enviado! Tu pastor ya lo puede ver.' : status === 'Revisado' ? 'Informe marcado como revisado.' : 'Listo: el comité lo puede volver a cambiar.')
    } catch { /* el error ya se muestra */ }
  }

  if (editing?.type === 'activity') return <ActivityForm context={{ churchId, committeeKey: editing.row?.committeeKey || committeeKey }} row={editing.row} save={save} defaultDate={defaultDate} exitLabel="Volver al informe" onExit={() => { setEditing(null); window.scrollTo({ top: 0 }) }} />
  if (editing?.type === 'money') return <MoneyForm context={{ churchId, committeeKey }} row={editing.row} save={save} defaultDate={defaultDate} exitLabel="Volver al informe" onExit={() => { setEditing(null); window.scrollTo({ top: 0 }) }} />

  const members: Array<{ name: string; role: string }> = report.members || []
  const setMember = (index: number, values: Partial<{ name: string; role: string }>) => change({ members: members.map((m, i) => (i === index ? { ...m, ...values } : m)) })
  const included: string[] = report.included || []
  const withIncluded = { ...state, committeeReports: [...(state.committeeReports || []).filter(r => r.id !== id.current && !(r.churchId === churchId && r.committeeKey === committeeKey && r.month === period.key)), { ...report, id: id.current || 'borrador' }] }
  const sheet = committeeReport(withIncluded, churchId, committeeKey, period)

  const itemRow = (item: ReportItem) => (
    <li key={item.id}>
      <button type="button" className="lp-item" disabled={item.source === 'request' || locked} onClick={() => setEditing({ type: 'activity', row: item.row })}>
        <span className="lp-item-date"><b>{Number(item.date.slice(8, 10))}</b>{shortDate(item.date).split('/')[1] && <small>{item.kind}</small>}</span>
        <span className="lp-item-copy"><strong>{item.title}</strong><small>{item.source === 'request' ? 'Entrega al comité nacional' : item.body || item.families || 'Sin detalle'}</small></span>
        {item.source === 'activity' && !locked && <Pencil size={17} aria-hidden="true" />}
      </button>
    </li>
  )

  return (
    <section className="qm qm-flow lp-report">
      <FlowHeader title={`Informe de ${localCommitteeName(committeeKey)}`} step={data.church?.name} onBack={onExit} />
      {picker}
      {report.status !== 'Borrador' && (
        <p className="qm-note ok"><CheckCircle2 size={18} /> {report.status === 'Revisado' ? 'El pastor ya revisó este informe.' : pastor ? 'El comité ya envió este informe.' : 'Informe enviado. Si cambiás algo, se actualiza solo.'}</p>
      )}

      <fieldset className="lp-locked" disabled={locked}>
        {period.kind === 'quarterly' && (
          <div className="qm-card">
            <h3>Foto de portada</h3>
            <p className="qm-hint">{report.cover ? 'Queda guardada para los próximos informes. Las demás fotos salen de cada actividad.' : `Una foto de los hermanos ${junta ? 'de la junta' : 'del comité'}, todos juntos. Se pone una sola vez.`}</p>
            <PhotosField photos={report.cover ? [report.cover] : []} max={1} label={junta ? 'Poner la foto de la junta' : 'Poner la foto del comité'} onChange={photos => change({ cover: photos[0] || '' })} onError={setError} />
          </div>
        )}
        <div className="qm-card">
          <h3>Actividades <span>{plural(data.items.length, 'cargada', 'cargadas')}</span></h3>
          {data.items.length ? <ul className="lp-list">{data.items.map(itemRow)}</ul> : <p className="qm-hint">Todavía no hay actividades en este período.</p>}
          <button type="button" className="qm-secondary" onClick={() => setEditing({ type: 'activity' })}><Plus size={18} /> Agregar actividad</button>
        </div>

        {junta && data.offered.length > 0 && (
          <div className="qm-card">
            <h3>Sumar actividades de los comités</h3>
            <p className="qm-hint">Tocá las más importantes para que salgan en el informe de la junta.</p>
            <ul className="lp-list">
              {data.offered.map(item => {
                const on = included.includes(item.id)
                return (
                  <li key={item.id}>
                    <button type="button" className={`lp-item${on ? ' on' : ''}`} aria-pressed={on} onClick={() => change({ included: on ? included.filter(x => x !== item.id) : [...included, item.id] })}>
                      <span className="lp-tick">{on && <CheckCircle2 size={22} />}</span>
                      <span className="lp-item-copy"><strong>{item.title}</strong><small>{localCommitteeName(item.committeeKey)} · {shortDate(item.date)}</small></span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        <div className="qm-card">
          <h3>Dinero <span>{money(data.income - data.expenses)}</span></h3>
          {data.money.length > 0 && (
            <ul className="lp-list">
              {data.money.map(t => (
                <li key={t.id}>
                  <button type="button" className="lp-item" onClick={() => setEditing({ type: 'money', row: t })}>
                    <span className="lp-item-copy"><strong>{t.name}</strong><small>{shortDate(t.date)} · {t.kind}</small></span>
                    <b className={t.direction === 'Egreso' ? 'out' : 'in'}>{t.direction === 'Egreso' ? '−' : '+'}{money(Number(t.amount))}</b>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="qm-secondary" onClick={() => setEditing({ type: 'money' })}><Plus size={18} /> Anotar dinero</button>
        </div>

        {junta ? (
          <>
            <details className="qm-card">
              <summary>Promedio de asistencia</summary>
              <p className="qm-hint">{data.lists ? `Sale de ${plural(data.lists, 'lista pasada', 'listas pasadas')}. Se puede corregir.` : 'Todavía no hay listas en este período: podés poner los números a mano.'}</p>
              {AVERAGES.map(([key, label]) => <Counter key={key} label={label} value={Number(report.metrics?.[key] ?? data.averages[key])} onChange={value => change({ metrics: { ...report.metrics, [key]: value } })} />)}
            </details>
            <details className="qm-card">
              <summary>Bautismos, nacimientos y matrimonios</summary>
              {FACTS.map(([key, , bold]) => {
                const fact = report.facts?.[key] || { count: 0, names: '' }
                const setFact = (values: object) => change({ facts: { ...report.facts, [key]: { ...fact, ...values } } })
                return (
                  <div key={key} className="lp-fact">
                    <Counter label={bold} value={Number(fact.count || 0)} onChange={count => setFact({ count })} />
                    {Number(fact.count) > 0 && <input aria-label={`Nombres: ${bold}`} placeholder="Nombres" value={fact.names || ''} onChange={e => setFact({ names: e.target.value })} />}
                  </div>
                )
              })}
            </details>
          </>
        ) : period.kind === 'monthly' && (
          <div className="qm-card">
            <h3>Cuatro preguntas</h3>
            {CHECKS.map(([key, label, note]) => (
              <div key={key} className="lp-check">
                <span>{label}</span>
                <div className="lp-segment" role="group" aria-label={label}>
                  {['Sí', 'No'].map(option => <button key={option} type="button" aria-pressed={report.checks?.[key] === option} onClick={() => change({ checks: { ...report.checks, [key]: option } })}>{option}</button>)}
                </div>
                {note && report.checks?.[key] === 'Sí' && <input aria-label={`Detalle: ${label}`} placeholder="¿Cuáles y por qué?" value={report.checks?.[note] || ''} onChange={e => change({ checks: { ...report.checks, [note]: e.target.value } })} />}
              </div>
            ))}
          </div>
        )}

        <details className="qm-card" ref={membersBox}>
          <summary>{junta ? 'Integrantes de la junta' : 'Integrantes del comité'} {members.length > 0 && <span>{members.length}</span>}</summary>
          <p className="qm-hint">Se escriben una vez: el mes que viene ya aparecen.</p>
          {members.map((m, i) => (
            <div key={i} className="lp-member">
              <input aria-label={`Nombre del integrante ${i + 1}`} placeholder="Nombre y apellido" value={m.name} onChange={e => setMember(i, { name: e.target.value })} />
              <select aria-label={`Cargo del integrante ${i + 1}`} value={m.role} onChange={e => setMember(i, { role: e.target.value })}>
                {[...new Set([...MEMBER_ROLES, m.role])].map(role => <option key={role}>{role}</option>)}
              </select>
              <button type="button" aria-label={`Quitar integrante ${i + 1}`} onClick={() => change({ members: members.filter((_, j) => j !== i) })}><Trash2 size={17} /></button>
            </div>
          ))}
          <button type="button" className="qm-secondary" onClick={() => change({ members: [...members, { name: '', role: MEMBER_ROLES[Math.min(members.length, MEMBER_ROLES.length - 1)] }] })}><Plus size={18} /> Agregar integrante</button>
        </details>
      </fieldset>

      {message && <p className="qm-note ok" role="status"><CheckCircle2 size={18} /> {message}</p>}
      {error && <p className="qm-error" role="alert">{error}</p>}
      <div className="lp-report-actions">
        {period.kind === 'quarterly' && <button type="button" className="qm-secondary" onClick={() => setPresenting(true)}><Presentation size={19} /> Presentar</button>}
        <button type="button" className="qm-secondary" onClick={() => setPrinting(true)}><Printer size={19} /> {period.kind === 'quarterly' ? 'Guardar PDF' : 'Imprimir o guardar PDF'}</button>
        {pastor ? (
          report.status === 'Revisado'
            ? <button type="button" className="qm-secondary" onClick={() => void setStatus('Enviado')}>Dejar que lo cambien</button>
            : <button type="button" className="qm-primary" onClick={() => void setStatus('Revisado')}><CheckCircle2 size={19} /> Marcar revisado</button>
        ) : report.status === 'Borrador' && <button type="button" className="qm-primary" onClick={() => void setStatus('Enviado')}><Send size={19} /> Enviar al pastor</button>}
      </div>

      <h3 className="lp-preview-title">Así va a salir</h3>
      <ReportPreview data={sheet} report={report} />
      {presenting && <PresentDeck data={sheet} report={report} onClose={() => setPresenting(false)} />}
      {printing && <PrintSheets data={sheet} report={report} onDone={() => setPrinting(false)} />}
    </section>
  )
}
