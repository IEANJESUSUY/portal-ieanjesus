// Portal Local: la página de los líderes de comités, de las células y de la junta.
// Cada cuenta entra directo a lo suyo; la base no le entrega nada más (supabase/schema.sql, 6a).
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BellRing, CalendarPlus, ChevronRight, ClipboardList, Eye, EyeOff, FileText, Home, KeyRound, ListChecks, LogOut, RefreshCw, Settings, Wallet } from 'lucide-react'
import { changeOwnPassword, cloudApi, cloudEnabled, cloudSignIn, cloudSignOut, hasCloudSession, localSpaces, OfflineError, openLocalSpace, type LocalSpace } from '../cloud'
import { AttendanceFlow } from '../components/QuickMode'
import { InstallPrompt } from '../components/InstallPrompt'
import { PhoneAlerts, usePhoneAlertsPending } from '../components/PhoneAlerts'
import { OfflineBanner } from '../components/OfflineBanner'
import { createDemoState } from '../demo-data'
import { money, plural, today, type Row, type State } from '../utils'
import { ActivityForm, CellForm, DeliveryForm, MoneyForm, requestStatus, type SaveRecord } from './forms'
import { alive, committeeActivities, committeeMoney, JUNTA, localCommitteeName, monthTitle, requestsFor, shortDate } from './model'
import { FlowHeader, longDate } from './pieces'
import { ReportEditor } from './ReportEditor'

const SPACE_KEY = 'pn_local_space'
const demoSpace = (values: Partial<LocalSpace>): LocalSpace => ({
  id: `demo-${values.kind}`, kind: 'comite', church_id: 'demo-ch-maldonado', church_name: 'Congregación Maldonado · Demo', city: 'Maldonado', pastor: 'Pastor de ejemplo Maldonado',
  committee_key: null, group_id: null, group_name: null, role: 'Líder', display_name: 'Ana Muestra', ...values
})
const DEMO_SPACES = [
  demoSpace({ kind: 'comite', committee_key: 'damas' }),
  demoSpace({ id: 'demo-misiones', kind: 'comite', committee_key: 'misiones', display_name: 'Mateo Ejemplo' }),
  demoSpace({ kind: 'celula', group_id: 'demo-cell-centro', group_name: 'Célula Centro' }),
  demoSpace({ kind: 'junta', committee_key: JUNTA, role: 'Secretaría', display_name: 'Lucía Prueba' })
]

export const spaceName = (space: LocalSpace) =>
  space.kind === 'comite' ? `Comité de ${localCommitteeName(space.committee_key)}` : space.kind === 'junta' ? 'Junta Local' : space.group_name || 'Mi célula'

export default function LocalApp() {
  const [spaces, setSpaces] = useState<LocalSpace[] | null>(null)
  const [space, setSpace] = useState<LocalSpace | null>(null)
  const [demo, setDemo] = useState(false)
  const [busy, setBusy] = useState(() => cloudEnabled() && hasCloudSession())
  const [error, setError] = useState('')

  const enter = useCallback(async () => {
    const list = await localSpaces()
    if (!list.length) throw new Error('Esta cuenta todavía no tiene un comité o una célula. Hablá con tu pastor.')
    setSpaces(list)
    const last = (() => { try { return localStorage.getItem(SPACE_KEY) } catch { return null } })()
    setSpace(list.length === 1 ? list[0] : list.find(s => s.id === last) || null)
  }, [])

  useEffect(() => {
    if (!busy) return
    enter().catch(async e => {
      if (!(e instanceof OfflineError)) await cloudSignOut()
      setError((e as Error).message)
    }).finally(() => setBusy(false))
  }, [])

  const pick = (next: LocalSpace | null) => {
    if (next && !demo) { try { localStorage.setItem(SPACE_KEY, next.id) } catch { /* sin almacenamiento */ } }
    setSpace(next)
    window.scrollTo({ top: 0 })
  }
  const leave = async () => {
    if (!demo) await cloudSignOut()
    openLocalSpace(null)
    setSpaces(null)
    setSpace(null)
    setDemo(false)
  }

  if (busy) return <main className="lp-login"><header><img src="./icon-192.png" alt="IEANJESÚS Uruguay" /><p role="status">Entrando…</p></header></main>
  if (!spaces) return <Login error={error} onEnter={enter} onDemo={() => { setDemo(true); setSpaces(DEMO_SPACES); setSpace(null) }} />
  if (!space) {
    return (
      <main className="lp-login">
        <header><img src="./icon-192.png" alt="IEANJESÚS Uruguay" /><h1>¿A dónde querés entrar?</h1></header>
        <ul className="lp-list">
          {spaces.map(s => (
            <li key={s.id}>
              <button type="button" className="lp-item" onClick={() => pick(s)}>
                <span className="lp-item-copy"><strong>{spaceName(s)}</strong><small>{s.church_name}</small></span><ChevronRight size={20} />
              </button>
            </li>
          ))}
        </ul>
        <div className="lp-login-foot"><button type="button" className="qm-link" onClick={() => void leave()}>Salir</button></div>
      </main>
    )
  }
  return <Space key={space.id} space={space} demo={demo} many={spaces.length > 1} onSwitch={() => pick(null)} onLeave={() => void leave()} />
}

function Login({ error: firstError, onEnter, onDemo }: { error: string; onEnter: () => Promise<void>; onDemo: () => void }) {
  const [user, setUser] = useState('')
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(firstError)
  const cloud = cloudEnabled()

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await cloudSignIn(user, password)
      await onEnter()
    } catch (err) {
      await cloudSignOut()
      setError((err as Error).message)
      setBusy(false)
    }
  }
  return (
    <main className="lp-login">
      <header>
        <img src="./icon-192.png" alt="IEANJESÚS Uruguay" />
        <h1>Portal Local</h1>
        <p>Para los comités, las células y la junta de tu congregación.</p>
      </header>
      {cloud ? (
        <form className="qm" onSubmit={submit}>
          <label className="qm-field"><span>Usuario</span><input required autoComplete="username" autoCapitalize="none" spellCheck={false} value={user} onChange={e => setUser(e.target.value)} placeholder="Ej. damas.maldonado" /></label>
          <div className="qm-field">
            <label htmlFor="lp-password"><span>Contraseña</span></label>
            <div className="lp-password">
              <input id="lp-password" required type={visible ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
              <button type="button" aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'} onClick={() => setVisible(v => !v)}>{visible ? <EyeOff size={20} /> : <Eye size={20} />}</button>
            </div>
          </div>
          {error && <p className="qm-error" role="alert">{error}</p>}
          <button type="submit" className="qm-primary big" disabled={busy}>{busy ? 'Un momento…' : 'Entrar'}</button>
        </form>
      ) : (
        <div className="lp-demo qm">
          <button type="button" className="qm-primary big" onClick={onDemo}>Ver con datos de ejemplo</button>
        </div>
      )}
      <div className="lp-login-foot">
        <span>El usuario y la contraseña te los da tu pastor.</span>
        {cloud && <button type="button" className="qm-link" onClick={onDemo}>Ver con datos de ejemplo</button>}
        {cloud && <a href="../privacidad.html" target="_blank" rel="noreferrer">Privacidad</a>}
      </div>
    </main>
  )
}

type Screen = { name: 'home' | 'report' | 'lists' | 'committees' | 'money' | 'settings' } | { name: 'activity' | 'cash' | 'cell'; row?: Row } | { name: 'delivery'; id: string }

function Space({ space, demo, many, onSwitch, onLeave }: { space: LocalSpace; demo: boolean; many: boolean; onSwitch: () => void; onLeave: () => void }) {
  const [state, setState] = useState<State | null>(null)
  const [screen, setScreen] = useState<Screen>({ name: 'home' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const loadedAt = useRef(0)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      if (demo) setState(current => current || createDemoState())
      else {
        openLocalSpace(space)
        setState({ ...(await cloudApi('state')) })
      }
      loadedAt.current = Date.now()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [space, demo])
  useEffect(() => { void load() }, [load])
  // Al volver a la aplicación se traen las novedades, pero nunca mientras alguien está escribiendo.
  useEffect(() => {
    const refresh = () => { if (!demo && !document.hidden && screen.name === 'home' && Date.now() - loadedAt.current > 60_000) void load() }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [screen.name, load, demo])

  const save: SaveRecord = useCallback(async (collection, row) => {
    let saved: Row
    if (demo) {
      const now = new Date().toISOString()
      saved = { loadedBy: space.display_name, ...row, id: row.id || `demo-${crypto.randomUUID()}`, createdAt: row.createdAt || now, updatedAt: now }
    } else saved = await cloudApi(`records/${collection}`, row)
    setState(current => current && ({ ...current, [collection]: [...(current[collection] || []).filter(r => r.id !== saved.id), saved] }))
    return saved
  }, [demo, space])

  const go = (next: Screen) => { setScreen(next); window.scrollTo({ top: 0 }) }
  const home = () => go({ name: 'home' })
  const key = space.committee_key || ''
  const context = { churchId: space.church_id, committeeKey: key }

  const content = () => {
    if (!state) return error
      ? <section className="qm"><p className="qm-error" role="alert">{error}</p><button type="button" className="qm-primary" onClick={() => void load()}>Probar de nuevo</button></section>
      : <p className="qm-hint" role="status">Abriendo…</p>
    if (screen.name === 'settings') return <Preferences space={space} demo={demo} many={many} onSwitch={onSwitch} onLeave={onLeave} onBack={home} />
    if (space.kind === 'celula') {
      const group = state.groups.find(g => g.id === space.group_id) || { id: space.group_id || '', name: spaceName(space) }
      return screen.name === 'cell'
        ? <CellForm churchId={space.church_id} group={group} leader={space.display_name || ''} row={screen.row} save={save} onExit={home} />
        : <CellHome state={state} space={space} onOpen={row => go({ name: 'cell', row })} />
    }
    if (screen.name === 'activity') return <ActivityForm key={screen.row?.id || 'nueva'} context={context} row={screen.row} save={save} onExit={home} />
    if (screen.name === 'cash') return <MoneyForm context={context} row={screen.row} save={save} onExit={() => go({ name: 'money' })} />
    if (screen.name === 'money') return <MoneyList state={state} context={context} onOpen={row => go({ name: 'cash', row })} onBack={home} />
    if (screen.name === 'report') return <ReportEditor state={state} {...context} save={save} onExit={home} />
    if (screen.name === 'lists') return <AttendanceFlow state={state} scope={space.church_id} belongs={row => row.churchId === space.church_id} save={save} initialOption="" onExit={home} />
    if (screen.name === 'committees') return <CommitteesView state={state} churchId={space.church_id} onBack={home} />
    if (screen.name === 'delivery') {
      const request = requestsFor(state, space.church_id, key).find(r => r.assignment.id === screen.id)
      if (request?.activity) return <DeliveryForm state={state} assignment={request.assignment} activity={request.activity} save={save} onExit={home} />
    }
    return <CommitteeHome state={state} space={space} go={go} />
  }

  return (
    <div className="lp-shell">
      <header className="lp-top">
        <img src="./icon-192.png" alt="" />
        <div className="lp-top-name"><strong>{spaceName(space).replace(/^Comité de /, '')}</strong><small>{(space.church_name || '').replace(/^Congregación /, '')}</small></div>
        {screen.name === 'home'
          ? <button type="button" aria-label="Actualizar" disabled={loading} onClick={() => void load()}><RefreshCw size={20} /></button>
          : <button type="button" aria-label="Ir al inicio" onClick={home}><Home size={20} /></button>}
        <button type="button" aria-label="Mi cuenta" onClick={() => go({ name: 'settings' })}><Settings size={20} /></button>
      </header>
      {!demo && <OfflineBanner />}
      {!demo && screen.name === 'home' && <AlertsReminder onOpen={() => go({ name: 'settings' })} />}
      <main className="lp-main">
        {state && error && <p className="qm-error" role="alert">{error}</p>}
        {content()}
      </main>
      {!demo && <InstallPrompt />}
    </div>
  )
}

// Invita a activar los avisos hasta que los active (o toque «Ahora no»).
function AlertsReminder({ onOpen }: { onOpen: () => void }) {
  const [pending, dismiss] = usePhoneAlertsPending('local')
  if (!pending) return null
  return (
    <div className="phone-alerts-invite">
      <button type="button" className="qm-reminder" onClick={onOpen}><BellRing size={20} /><span>Activá los avisos en este celular</span><ChevronRight size={20} /></button>
      <button type="button" className="qm-link" onClick={dismiss}>Ahora no</button>
    </div>
  )
}

const greeting = (name?: string | null) => (name ? `Hola, ${name.split(' ')[0]}` : 'Hola')

function Action({ icon, title, detail, onClick, badge, primary }: { icon: React.ReactNode; title: string; detail: string; onClick: () => void; badge?: number; primary?: boolean }) {
  return (
    <button type="button" className={`qm-action${primary ? ' primary' : ''}`} onClick={onClick}>
      <span className="qm-action-icon">{icon}</span>
      <span className="qm-action-copy"><strong>{title}</strong><small>{detail}</small></span>
      {badge ? <span className="qm-badge">{badge}</span> : <ChevronRight size={22} aria-hidden="true" />}
    </button>
  )
}

export function ActivityRow({ activity, onOpen, from }: { activity: Row; onOpen?: () => void; from?: string }) {
  const content = (
    <>
      <span className="lp-item-date"><b>{Number(activity.date.slice(8, 10))}</b><small>{activity.kind}</small></span>
      <span className="lp-item-copy"><strong>{activity.name}</strong><small>{from ? `${from} · ` : ''}{activity.description || activity.families || longDate(activity.date)}</small></span>
      {activity.photos?.[0] && <img src={activity.photos[0]} alt="" loading="lazy" />}
    </>
  )
  return <li>{onOpen ? <button type="button" className="lp-item" onClick={onOpen}>{content}</button> : <div className="lp-item">{content}</div>}</li>
}

const newestFirst = (a: Row, b: Row) => String(b.date).localeCompare(String(a.date))

function CommitteeHome({ state, space, go }: { state: State; space: LocalSpace; go: (screen: Screen) => void }) {
  const key = space.committee_key || ''
  const junta = space.kind === 'junta'
  const [all, setAll] = useState(false)
  const activities = committeeActivities(state, space.church_id, key).sort(newestFirst)
  const month = today().slice(0, 7)
  const thisMonth = activities.filter(a => a.date.startsWith(month)).length
  const requests = junta ? [] : requestsFor(state, space.church_id, key)
  const open = requests.filter(r => requestStatus(r.assignment.status).tone !== 'ok' && requestStatus(r.assignment.status).tone !== 'sent')
  const sent = requests.filter(r => !open.includes(r)).slice(-3).reverse()
  const cash = committeeMoney(state, space.church_id, key).reduce((s, t) => s + (t.direction === 'Egreso' ? -1 : 1) * Number(t.amount || 0), 0)

  return (
    <section className="qm qm-home">
      <header className="qm-hero">
        <span className="qm-hero-eyebrow">{monthTitle(month)}</span>
        <h2>{greeting(space.display_name)}</h2>
        <p>{thisMonth ? `Este mes ya cargaste ${plural(thisMonth, 'actividad', 'actividades')}.` : 'Contá lo que hicieron: queda guardado y tu pastor lo ve.'}</p>
      </header>
      {open.length > 0 && (
        <div className="qm-reminders">
          {open.map(({ assignment, activity }) => (
            <button key={assignment.id} type="button" className="qm-reminder" onClick={() => go({ name: 'delivery', id: assignment.id })}>
              <BellRing size={20} />
              <span>{assignment.status === 'Observada' ? 'Piden un cambio' : 'Para entregar'}: {activity?.name}{activity?.date ? ` · ${shortDate(activity.date)}` : ''}</span>
              <ChevronRight size={20} />
            </button>
          ))}
        </div>
      )}
      <div className="qm-actions">
        {junta && <Action primary icon={<ListChecks size={28} />} title="Pasar lista" detail="Quiénes vinieron al culto" onClick={() => go({ name: 'lists' })} />}
        <Action primary={!junta} icon={<CalendarPlus size={28} />} title={junta ? 'Reunión o actividad' : 'Nueva actividad'} detail={junta ? 'Reuniones de la junta y lo que organizaron' : 'Visita, ensayo, reunión, culto, colecta…'} onClick={() => go({ name: 'activity' })} />
        <Action icon={<Wallet size={28} />} title={junta ? 'Actividades económicas' : 'Dinero del comité'} detail={`Hay ${money(cash)}`} onClick={() => go({ name: 'money' })} />
        <Action icon={<FileText size={28} />} title="Informe" detail="Se arma solo con lo que cargás" onClick={() => go({ name: 'report' })} />
        {junta && <Action icon={<ClipboardList size={28} />} title="Lo que hicieron los comités" detail="Actividades de toda la congregación" onClick={() => go({ name: 'committees' })} />}
      </div>
      <div className="lp-section">
        <h3>Lo último que cargaste</h3>
        {activities.length
          ? <ul className="lp-list">{activities.slice(0, all ? 200 : 4).map(a => <ActivityRow key={a.id} activity={a} onOpen={() => go({ name: 'activity', row: a })} />)}</ul>
          : <p className="qm-hint">Todavía nada. Empezá con la última reunión o visita.</p>}
        {activities.length > 4 && !all && <button type="button" className="qm-secondary" onClick={() => setAll(true)}>Ver todas ({activities.length})</button>}
      </div>
      {sent.length > 0 && (
        <div className="lp-section">
          <h3>Entregas al comité nacional</h3>
          <ul className="lp-list">
            {sent.map(({ assignment, activity }) => (
              <li key={assignment.id}>
                <button type="button" className="lp-item" onClick={() => go({ name: 'delivery', id: assignment.id })}>
                  <span className="lp-item-copy"><strong>{activity?.name}</strong><small>{activity?.date ? longDate(activity.date) : ''}</small></span>
                  <span className={`qm-status ${requestStatus(assignment.status).tone}`}>{requestStatus(assignment.status).text}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function MoneyList({ state, context, onOpen, onBack }: { state: State; context: { churchId: string; committeeKey: string }; onOpen: (row?: Row) => void; onBack: () => void }) {
  const rows = committeeMoney(state, context.churchId, context.committeeKey).sort(newestFirst)
  const sum = (direction: string) => rows.filter(t => t.direction === direction).reduce((s, t) => s + Number(t.amount || 0), 0)
  return (
    <section className="qm qm-flow">
      <FlowHeader title={context.committeeKey === JUNTA ? 'Actividades económicas' : 'Dinero del comité'} step="Va aparte del dinero de la congregación" onBack={onBack} />
      <dl className="lp-balance">
        <div><dt>Entró</dt><dd className="in">{money(sum('Ingreso'))}</dd></div>
        <div><dt>Salió</dt><dd className="out">{money(sum('Egreso'))}</dd></div>
        <div><dt>Queda</dt><dd>{money(sum('Ingreso') - sum('Egreso'))}</dd></div>
      </dl>
      <button type="button" className="qm-primary big" onClick={() => onOpen()}>Anotar dinero</button>
      <ul className="lp-list">
        {rows.map(t => (
          <li key={t.id}>
            <button type="button" className="lp-item" onClick={() => onOpen(t)}>
              <span className="lp-item-copy"><strong>{t.name}</strong><small>{longDate(t.date)} · {t.kind}</small></span>
              <b className={t.direction === 'Egreso' ? 'out' : 'in'}>{t.direction === 'Egreso' ? '−' : '+'}{money(Number(t.amount))}</b>
            </button>
          </li>
        ))}
        {!rows.length && <li className="qm-hint">Todavía no hay nada anotado.</li>}
      </ul>
    </section>
  )
}

function CommitteesView({ state, churchId, onBack }: { state: State; churchId: string; onBack: () => void }) {
  const rows = (state.localActivities || []).filter(a => a.churchId === churchId && a.committeeKey !== JUNTA && alive(a)).sort(newestFirst)
  const months = [...new Set(rows.map(a => a.date.slice(0, 7)))].slice(0, 6)
  return (
    <section className="qm qm-flow">
      <FlowHeader title="Lo que hicieron los comités" onBack={onBack} />
      {months.map(month => (
        <div key={month} className="lp-section">
          <h3>{monthTitle(month)}</h3>
          <ul className="lp-list">{rows.filter(a => a.date.startsWith(month)).map(a => <ActivityRow key={a.id} activity={a} from={localCommitteeName(a.committeeKey)} />)}</ul>
        </div>
      ))}
      {!rows.length && <p className="qm-hint">Los comités todavía no cargaron actividades.</p>}
    </section>
  )
}

function CellHome({ state, space, onOpen }: { state: State; space: LocalSpace; onOpen: (row?: Row) => void }) {
  const reports = (state.cellReports || []).filter(r => r.groupId === space.group_id && alive(r)).sort((a, b) => String(b.meetingDate || b.weekStart).localeCompare(String(a.meetingDate || a.weekStart)))
  const total = (r: Row) => Number(r.adults || 0) + Number(r.children || 0) + Number(r.visitors || 0)
  const recent = useMemo(() => reports.slice(0, 4), [reports])
  const average = recent.length ? Math.round(recent.reduce((s, r) => s + total(r), 0) / recent.length) : 0
  return (
    <section className="qm qm-home">
      <header className="qm-hero">
        <span className="qm-hero-eyebrow">{space.group_name || 'Mi célula'}</span>
        <h2>{greeting(space.display_name)}</h2>
        <p>{average ? `En las últimas reuniones vinieron ${average} personas en promedio.` : 'Después de cada reunión, mandá tu informe desde acá.'}</p>
      </header>
      <div className="qm-actions">
        <Action primary icon={<ClipboardList size={28} />} title="Informe de célula" detail="Cuántos fueron, ofrenda, foto y novedades" onClick={() => onOpen()} />
      </div>
      <div className="lp-section">
        <h3>Informes enviados <span>{reports.length || ''}</span></h3>
        <ul className="lp-list">
          {reports.slice(0, 20).map(r => (
            <li key={r.id}>
              <button type="button" className="lp-item" onClick={() => onOpen(r)}>
                <span className="lp-item-date"><b>{total(r)}</b><small>personas</small></span>
                <span className="lp-item-copy"><strong>{longDate(r.meetingDate || r.weekStart).replace(/^./, c => c.toUpperCase())}</strong><small>{plural(Number(r.visitors || 0), 'visita', 'visitas')} · ofrenda {money(Number(r.offering || 0))}</small></span>
                <ChevronRight size={20} />
              </button>
            </li>
          ))}
          {!reports.length && <li className="qm-hint">Todavía no enviaste ninguno.</li>}
        </ul>
      </div>
    </section>
  )
}

function Preferences({ space, demo, many, onSwitch, onLeave, onBack }: { space: LocalSpace; demo: boolean; many: boolean; onSwitch: () => void; onLeave: () => void; onBack: () => void }) {
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    setMessage('')
    setError('')
    try {
      await changeOwnPassword(password)
      setPassword('')
      setMessage('Contraseña cambiada.')
    } catch (err) {
      setError((err as Error).message)
    }
  }
  return (
    <section className="qm qm-flow lp-form">
      <FlowHeader title="Mi cuenta" step={space.display_name || space.role} onBack={onBack} />
      {!demo && <div className="qm-card"><PhoneAlerts door="local" /></div>}
      {!demo && (
        <form className="qm-card" onSubmit={submit}>
          <label className="qm-field"><span>Contraseña nueva</span><input type="password" autoComplete="new-password" minLength={8} required value={password} onChange={e => setPassword(e.target.value)} placeholder="Al menos 8 letras o números" /></label>
          <button type="submit" className="qm-secondary"><KeyRound size={18} /> Cambiar contraseña</button>
          {message && <p className="qm-note ok" role="status">{message}</p>}
          {error && <p className="qm-error" role="alert">{error}</p>}
        </form>
      )}
      <p className="qm-hint">No compartas tu contraseña. Si perdés el celular, avisale a tu pastor: la cambia al momento y ese celular queda afuera.</p>
      {many && <button type="button" className="qm-secondary" onClick={onSwitch}>Cambiar de comité o célula</button>}
      <button type="button" className="qm-secondary" onClick={onLeave}><LogOut size={18} /> Salir</button>
    </section>
  )
}
