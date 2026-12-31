// Los formularios del Portal Local: actividad, dinero, entrega nacional e informe de célula.
// Cada uno es una sola pantalla con lo justo. El pastor usa los mismos para corregir.
import { useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Camera, Check, CheckCircle2, Trash2 } from 'lucide-react'
import { Dictate } from '../components/Dictate'
import { LOCAL_ACTIVITY_KINDS } from '../../shared/catalog.mjs'
import { compressFor, money, today, type Row, type State } from '../utils'
import { localCommitteeName, requestFigures, weekOf, JUNTA } from './model'
import { ChipField, Counter, Done, FlowHeader, longDate, parseAmount, PhotosField, WhenField } from './pieces'

export type SaveRecord = (collection: string, row: Row) => Promise<any>
type Context = { churchId: string; committeeKey: string }

// Quitar no borra: queda marcado y el pastor (o la base) lo puede recuperar.
export function RemoveButton({ what, onRemove }: { what: string; onRemove: () => Promise<unknown> }) {
  const [asking, setAsking] = useState(false)
  if (!asking) return <button type="button" className="lp-remove" onClick={() => setAsking(true)}><Trash2 size={17} /> Quitar {what}</button>
  return (
    <div className="lp-remove-ask" role="alertdialog" aria-label={`¿Quitar ${what}?`}>
      <strong>¿Seguro que querés quitar {what}?</strong>
      <div className="qm-row">
        <button type="button" className="qm-secondary" onClick={() => setAsking(false)}>No, dejar</button>
        <button type="button" className="qm-primary danger" onClick={() => void onRemove()}>Sí, quitar</button>
      </div>
    </div>
  )
}

const HINTS: Record<string, { title: string; body: string }> = {
  Reunión: { title: 'Reunión del comité', body: '¿Qué temas hablaron? Ej. Preparar el culto de la familia y las visitas del mes.' },
  Visita: { title: 'Visita a un hermano', body: 'Ej. Oramos con la familia y leímos la Palabra.' },
  Ensayo: { title: 'Ensayo de alabanza', body: 'Ej. Ensayamos tres himnos para el domingo.' },
  Culto: { title: 'Culto dirigido por el comité', body: 'Ej. Dirigimos el culto de familia. Predicó el hermano…' },
  Colecta: { title: 'Colecta de alimentos', body: 'Ej. Juntamos ropa y alimentos para dos familias.' }
}

export function ActivityForm({ context, row, save, onExit, defaultDate, exitLabel = 'Volver al inicio' }: {
  context: Context; row?: Row; save: SaveRecord; onExit: () => void; defaultDate?: string; exitLabel?: string
}) {
  const [draft, setDraft] = useState<Row>(() => row || {
    id: '', ...context, kind: context.committeeKey === JUNTA ? 'Reunión' : '', name: '', date: defaultDate || today(),
    description: '', results: '', families: '', place: '', attendance: 0, photos: [], inReport: 'Sí', removed: '', notes: ''
  })
  const [more, setMore] = useState(Boolean(row?.results || row?.place))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const set = (change: Partial<Row>) => { setError(''); setDraft(d => ({ ...d, ...change })) }
  const hint = HINTS[draft.kind] || { title: 'Ej. Tarde de integración', body: 'Contalo con tus palabras. Con dos o tres renglones alcanza.' }
  const visit = draft.kind === 'Visita'

  async function store(change: Partial<Row> = {}) {
    if (!draft.kind) return setError('Tocá qué tipo de actividad fue.')
    if (visit && !draft.families.trim() && !draft.name.trim()) return setError('Escribí a quién visitaron.')
    setBusy(true)
    setError('')
    try {
      const name = draft.name.trim() || (visit ? `Visita a ${draft.families.trim()}` : draft.kind === 'Reunión' ? localCommitteeName(context.committeeKey) === 'Junta Local' ? 'Reunión de la junta' : 'Reunión del comité' : draft.kind)
      await save('localActivities', { ...draft, ...context, name, ...change })
      if (change.removed) return onExit()
      setDone(name)
      window.scrollTo({ top: 0 })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <Done title={row ? '¡Corregida!' : '¡Actividad guardada!'} detail={`«${done}» ya la puede ver tu pastor y entra sola en el informe del mes.`}>
        {!row && <button type="button" className="qm-secondary" onClick={() => { setDone(''); set({ id: '', name: '', description: '', results: '', families: '', place: '', attendance: 0, photos: [], date: defaultDate || today() }) }}>Cargar otra</button>}
        <button type="button" className="qm-primary" onClick={onExit}>{exitLabel}</button>
      </Done>
    )
  }

  return (
    <section className="qm qm-flow lp-form">
      <FlowHeader title={row ? 'Corregir actividad' : 'Nueva actividad'} step={localCommitteeName(context.committeeKey)} onBack={onExit} />
      <div className="qm-card"><ChipField label="¿Qué hicieron?" options={LOCAL_ACTIVITY_KINDS} value={draft.kind} onChange={kind => set({ kind })} /></div>
      <div className="qm-card"><WhenField value={draft.date} onChange={date => set({ date })} /></div>
      <div className="qm-card">
        {visit && (
          <Dictate side label="a quién fueron a ver" max={300} value={draft.families} onChange={families => set({ families })}>
            <label className="qm-field">
              <span>¿A quién visitaron?</span>
              <input value={draft.families} onChange={e => set({ families: e.target.value })} placeholder="Ej. Familia Pérez" />
            </label>
          </Dictate>
        )}
        <Dictate side label="cómo se llama la actividad" max={120} value={draft.name} onChange={name => set({ name })}>
          <label className="qm-field">
            <span>Título{visit || draft.kind === 'Reunión' ? ' (opcional)' : ''}</span>
            <input value={draft.name} maxLength={120} onChange={e => set({ name: e.target.value })} placeholder={hint.title} />
          </label>
        </Dictate>
        <Dictate label="qué se hizo" value={draft.description} onChange={description => set({ description })}>
          <label className="qm-field">
            <span>{draft.kind === 'Reunión' ? 'Temas tratados' : '¿Qué se hizo?'}</span>
            <textarea rows={4} maxLength={3500} value={draft.description} onChange={e => set({ description: e.target.value })} placeholder={hint.body} />
          </label>
        </Dictate>
        {!visit && <Counter label="¿Cuántos fueron?" hint="Más o menos está bien" value={Number(draft.attendance || 0)} onChange={attendance => set({ attendance })} />}
        {!more ? (
          <button type="button" className="qm-link" onClick={() => setMore(true)}>Agregar lugar o resultados</button>
        ) : (
          <>
            <Dictate side label="dónde fue" max={300} value={draft.place} onChange={place => set({ place })}>
              <label className="qm-field"><span>Lugar (opcional)</span><input value={draft.place} onChange={e => set({ place: e.target.value })} placeholder="Ej. El templo" /></label>
            </Dictate>
            <Dictate label="qué resultó" value={draft.results} onChange={results => set({ results })}>
              <label className="qm-field"><span>Resultados (opcional)</span><textarea rows={3} value={draft.results} onChange={e => set({ results: e.target.value })} placeholder="Ej. Dos familias empezaron a venir a los cultos." /></label>
            </Dictate>
          </>
        )}
      </div>
      <div className="qm-card"><PhotosField photos={draft.photos || []} max={4} onChange={photos => set({ photos })} onError={setError} /></div>
      {row && <RemoveButton what="esta actividad" onRemove={() => store({ removed: 'Sí' })} />}
      {row?.loadedBy && <p className="lp-by">Cargada por {row.loadedBy}{row.editedBy ? ` · corregida por ${row.editedBy}` : ''}</p>}
      {error && <p className="qm-error" role="alert">{error}</p>}
      <div className="qm-sticky">
        <button type="button" className="qm-primary big" disabled={busy} onClick={() => void store()}><Check size={22} /> {busy ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </section>
  )
}

const INCOME_KINDS = ['Ofrenda', 'Colecta', 'Donación', 'Venta', 'Otro']

export function MoneyForm({ context, row, save, onExit, defaultDate, exitLabel = 'Volver' }: {
  context: Context; row?: Row; save: SaveRecord; onExit: () => void; defaultDate?: string; exitLabel?: string
}) {
  const [direction, setDirection] = useState<string>(row?.direction || 'Ingreso')
  const [kind, setKind] = useState<string>(row?.kind || 'Ofrenda')
  const [amountText, setAmountText] = useState(row ? String(row.amount).replace('.', ',') : '')
  const [name, setName] = useState(row?.name || '')
  const [date, setDate] = useState(row?.date || defaultDate || today())
  const [photo, setPhoto] = useState(row?.photo || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const income = direction === 'Ingreso'
  const amount = parseAmount(amountText)

  async function store(change: Partial<Row> = {}) {
    if (!amount) return setError('Escribí cuánto fue.')
    if (!income && !name.trim()) return setError('Escribí en qué se gastó.')
    setBusy(true)
    setError('')
    try {
      await save('localMoney', {
        ...(row || { id: '', notes: '' }), ...context, direction, kind: income ? kind : 'Gasto', amount: String(amount),
        name: name.trim() || kind, date, photo, removed: '', ...change
      })
      if (change.removed) return onExit()
      setDone(true)
      window.scrollTo({ top: 0 })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <Done title="¡Anotado!" detail={`${income ? 'Entró' : 'Salió'} ${money(amount)} · ${name.trim() || kind}.`}>
        {!row && <button type="button" className="qm-secondary" onClick={() => { setAmountText(''); setName(''); setPhoto(''); setDone(false) }}>Anotar otro</button>}
        <button type="button" className="qm-primary" onClick={onExit}>{exitLabel}</button>
      </Done>
    )
  }
  return (
    <section className="qm qm-flow lp-form">
      <FlowHeader title={row ? 'Corregir movimiento' : 'Anotar dinero'} step={`Dinero de ${localCommitteeName(context.committeeKey)}`} onBack={onExit} />
      <div className="lp-direction" role="group" aria-label="¿Entró o salió?">
        <button type="button" className="in" aria-pressed={income} onClick={() => setDirection('Ingreso')}><ArrowDownLeft size={22} /> Entró</button>
        <button type="button" className="out" aria-pressed={!income} onClick={() => setDirection('Egreso')}><ArrowUpRight size={22} /> Salió</button>
      </div>
      <div className="qm-card">
        <label className={`qm-amount ${income ? 'in' : 'out'}`}>
          <span>$</span>
          <input inputMode="decimal" aria-label="Importe en pesos" placeholder="0" value={amountText} onChange={e => setAmountText(e.target.value.replace(/[^\d.,]/g, ''))} />
        </label>
        {income && <ChipField label="¿De qué es?" options={INCOME_KINDS} value={kind} onChange={setKind} />}
        <Dictate side label="de qué es el dinero" max={120} value={name} onChange={setName}>
          <label className="qm-field">
            <span>{income ? 'Detalle (opcional)' : '¿En qué se gastó?'}</span>
            <input value={name} maxLength={120} onChange={e => setName(e.target.value)} placeholder={income ? 'Ej. Venta de empanadas' : 'Ej. Materiales para el arca'} />
          </label>
        </Dictate>
      </div>
      <div className="qm-card"><WhenField value={date} onChange={setDate} /></div>
      <label className="qm-photo">
        <Camera size={20} />
        <span>{photo ? 'Foto del comprobante agregada ✓' : 'Foto del comprobante (opcional)'}</span>
        <input type="file" accept="image/*" onChange={async e => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) await compressFor('receipt', file).then(setPhoto).catch(err => setError((err as Error).message))
        }} />
      </label>
      {row && <RemoveButton what="este movimiento" onRemove={() => store({ removed: 'Sí' })} />}
      {row?.loadedBy && <p className="lp-by">Anotado por {row.loadedBy}{row.editedBy ? ` · corregido por ${row.editedBy}` : ''}</p>}
      {error && <p className="qm-error" role="alert">{error}</p>}
      <div className="qm-sticky">
        <button type="button" className="qm-primary big" disabled={busy} onClick={() => void store()}><Check size={22} /> {busy ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </section>
  )
}

export function requestStatus(status?: string) {
  if (status === 'Aprobada') return { text: 'Recibida ✓', tone: 'ok' }
  if (status === 'Enviada' || status === 'Corregida') return { text: 'Entregada', tone: 'sent' }
  if (status === 'Observada') return { text: 'Piden un cambio', tone: 'warn' }
  return { text: 'Pendiente', tone: 'open' }
}

// Entrega de una actividad que pidió el comité nacional (por ejemplo, un culto misionero).
export function DeliveryForm({ state, assignment, activity, save, onExit }: { state: State; assignment: Row; activity: Row; save: SaveRecord; onExit: () => void }) {
  const figures = requestFigures(state, assignment)
  const [date, setDate] = useState(assignment.localDate || (activity.date && activity.date <= today() ? activity.date : today()))
  const [description, setDescription] = useState(assignment.description || '')
  const [photos, setPhotos] = useState<string[]>(assignment.photos || [])
  const [people, setPeople] = useState(Number(assignment.attendanceCount || 0))
  const [offering, setOffering] = useState(assignment.financialData?.reportedOfferingTotal ? String(assignment.financialData.reportedOfferingTotal) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const status = requestStatus(assignment.status)
  const committee = localCommitteeName(activity.committeeKey)
  const received = assignment.status === 'Aprobada'

  async function send() {
    if (!description.trim() && !photos.length) return setError('Contá cómo fue o agregá una foto.')
    setBusy(true)
    setError('')
    try {
      const total = parseAmount(offering)
      await save('activityAssignments', {
        ...assignment,
        status: ['Observada', 'Corregida'].includes(assignment.status) ? 'Corregida' : 'Enviada',
        localDate: date, description: description.trim(), photos, attendanceCount: people,
        financialData: { ...(assignment.financialData || {}), reportedOfferingTotal: total, totalGathered: total, status: 'Enviado' },
        submittedAt: new Date().toISOString()
      })
      setDone(true)
      window.scrollTo({ top: 0 })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <Done title="¡Entregado!" detail={`Le llegó al Comité Nacional de ${committee}. Tu pastor también lo ve.`}>
        <button type="button" className="qm-primary" onClick={onExit}>Volver al inicio</button>
      </Done>
    )
  }
  return (
    <section className="qm qm-flow lp-form">
      <FlowHeader title={activity.name} step={`Lo pide el Comité Nacional de ${committee}`} onBack={onExit} />
      <div className="qm-request-ask">
        <span className={`qm-status ${status.tone}`}>{status.text}</span>
        {activity.date && <strong>{activity.date <= today() ? 'Fue el' : 'Es el'} {longDate(activity.date)}</strong>}
        {activity.deadline && !received && <p>Entregar antes del {longDate(activity.deadline)}.</p>}
        {(activity.instructions || activity.description) && <p>{activity.instructions || activity.description}</p>}
      </div>
      {assignment.status === 'Observada' && assignment.feedback && <p className="qm-warning"><strong>El comité te pide:</strong> {assignment.feedback}</p>}
      {received ? (
        <p className="qm-note ok"><CheckCircle2 size={18} /> El comité nacional ya recibió esta entrega. ¡Gracias!</p>
      ) : (
        <>
          <div className="qm-card"><WhenField value={date} onChange={setDate} question="¿Cuándo lo hicieron?" /></div>
          <div className="qm-card">
            <Dictate label="cómo fue" value={description} onChange={setDescription}>
              <label className="qm-field">
                <span>¿Cómo fue?</span>
                <textarea rows={4} maxLength={3500} value={description} onChange={e => setDescription(e.target.value)} placeholder="Ej. Dirigió el hermano Luis. Hubo un testimonio y oramos por las misiones." />
              </label>
            </Dictate>
            <PhotosField photos={photos} max={2} label="Agregar fotos" onChange={setPhotos} onError={setError} />
          </div>
          <div className="qm-card">
            {figures.fromList ? (
              <p className="qm-note ok"><CheckCircle2 size={18} /> La secretaría ya pasó la lista: {figures.people} hermanos y {figures.visitors} visitas.</p>
            ) : (
              <Counter label="¿Cuántos fueron?" hint="Si la secretaría pasa la lista, dejalo en 0" value={people} onChange={setPeople} />
            )}
            {activity.requiresOffering !== 'No' && (
              <label className="qm-field">
                <span>Ofrenda reunida (si hubo)</span>
                <input inputMode="decimal" value={offering} onChange={e => setOffering(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="$ 0" />
              </label>
            )}
          </div>
          {error && <p className="qm-error" role="alert">{error}</p>}
          <div className="qm-sticky">
            <button type="button" className="qm-primary big" disabled={busy} onClick={() => void send()}><Check size={22} /> {busy ? 'Enviando…' : 'Entregar'}</button>
          </div>
        </>
      )}
    </section>
  )
}

// Igual que el formulario de Google que ya usan: grupo, bautizados, niños, visitas, ofrenda, foto y novedades.
export function CellForm({ churchId, group, leader, row, save, onExit }: { churchId: string; group: Row; leader: string; row?: Row; save: SaveRecord; onExit: () => void }) {
  const [date, setDate] = useState(row?.meetingDate || row?.weekStart || today())
  const [adults, setAdults] = useState(Number(row?.adults || 0))
  const [children, setChildren] = useState(Number(row?.children || 0))
  const [visitors, setVisitors] = useState(Number(row?.visitors || 0))
  const [offering, setOffering] = useState(Number(row?.offering) ? String(row?.offering) : '')
  const [notes, setNotes] = useState(row?.notes || '')
  const [photos, setPhotos] = useState<string[]>(row?.photos || [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const total = adults + children + visitors

  async function store(change: Partial<Row> = {}) {
    if (!total && !change.removed) return setError('Poné cuántos fueron.')
    setBusy(true)
    setError('')
    try {
      await save('cellReports', {
        ...(row || { id: '' }), churchId, groupId: group.id, name: group.name, ...weekOf(date), meetingDate: date,
        adults: String(adults), children: String(children), visitors: String(visitors), offering: String(parseAmount(offering)),
        leader: row?.leader || leader, source: row?.source || 'Portal Local', notes, photos, ...change
      })
      if (change.removed) return onExit()
      setDone(true)
      window.scrollTo({ top: 0 })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <Done title="¡Informe enviado!" detail={`${group.name}: ${total} personas el ${longDate(date)}. Dios bendiga tu célula.`}>
        <button type="button" className="qm-primary" onClick={onExit}>Volver al inicio</button>
      </Done>
    )
  }
  return (
    <section className="qm qm-flow lp-form">
      <FlowHeader title={row ? 'Corregir informe' : 'Informe de célula'} step={group.name} onBack={onExit} />
      <div className="qm-card"><WhenField value={date} onChange={setDate} question="¿Cuándo se reunieron?" /></div>
      <div className="qm-card lp-counters">
        <Counter label="Hermanos bautizados" value={adults} onChange={setAdults} />
        <Counter label="Niños" hint="Menores de 12" value={children} onChange={setChildren} />
        <Counter label="Visitas" value={visitors} onChange={setVisitors} />
        <p className="lp-total"><span>Total</span><strong>{total}</strong></p>
      </div>
      <div className="qm-card">
        <label className="qm-field">
          <span>Ofrenda</span>
          <input inputMode="decimal" value={offering} onChange={e => setOffering(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="$ 0" />
        </label>
        <Dictate label="qué hay de nuevo" value={notes} onChange={setNotes}>
          <label className="qm-field">
            <span>Novedades o testimonio (opcional)</span>
            <textarea rows={3} maxLength={3500} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Ej. Vino un matrimonio nuevo del barrio." />
          </label>
        </Dictate>
        <PhotosField photos={photos} max={3} label="Agregar foto de la reunión" onChange={setPhotos} onError={setError} />
        {row?.drivePhotos?.length > 0 && <p className="qm-hint">{row?.drivePhotos.length === 1 ? 'Hay 1 foto guardada' : `Hay ${row?.drivePhotos.length} fotos guardadas`} en el Drive de la iglesia.</p>}
      </div>
      {row && <RemoveButton what="este informe" onRemove={() => store({ removed: 'Sí' })} />}
      {error && <p className="qm-error" role="alert">{error}</p>}
      <div className="qm-sticky">
        <button type="button" className="qm-primary big" disabled={busy} onClick={() => void store()}><Check size={22} /> {busy ? 'Enviando…' : 'Enviar informe'}</button>
      </div>
    </section>
  )
}
