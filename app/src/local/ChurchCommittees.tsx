// Comités de la congregación, como los ve el pastor en el Portal Nacional: todo lo que cargaron los líderes
// en el Portal Local, para mirarlo, corregirlo, agregar lo que falte y revisar sus informes.
import { useState } from 'react'
import { ArrowLeft, CalendarPlus, ChevronRight, FileText, KeyRound, Wallet } from 'lucide-react'
import { NATIONAL_COMMITTEES } from '../../shared/catalog.mjs'
import { money, plural, today, type Row, type State } from '../utils'
import { ActivityForm, MoneyForm, requestStatus, type SaveRecord } from './forms'
import { LocalAccounts } from './LocalAccounts'
import { alive, committeeActivities, committeeMoney, JUNTA, localCommitteeName, monthTitle, periodFor, requestsFor, shortDate, type ReportKind } from './model'
import { longDate } from './pieces'
import { ReportEditor } from './ReportEditor'

const KEYS = [...(NATIONAL_COMMITTEES as Array<{ key: string }>).map(c => c.key).filter(k => k !== 'nacional'), JUNTA]
const newestFirst = (a: Row, b: Row) => String(b.date).localeCompare(String(a.date)) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
const fullName = (key: string) => (key === JUNTA ? 'Junta Local' : `Comité de ${localCommitteeName(key)}`)
const balance = (rows: Row[]) => rows.reduce((s, t) => s + (t.direction === 'Egreso' ? -1 : 1) * Number(t.amount || 0), 0)
export const sentReports = (state: State, churchId: string) => (state.committeeReports || []).filter(r => r.churchId === churchId && r.status === 'Enviado')
const reportStart = (r: Row): { kind: ReportKind; month: string } => ({ kind: r.reportType, month: String(r.from || today()).slice(0, 7) })
const reportTitle = (r: Row) => periodFor(r.reportType, String(r.from || today()).slice(0, 7)).title

type Screen =
  | { name: 'list' }
  | { name: 'committee'; key: string }
  | { name: 'activity'; key: string; row?: Row }
  | { name: 'money'; key: string; row?: Row }
  | { name: 'report'; key: string; start?: { kind: ReportKind; month: string } }
  | { name: 'accounts'; key?: string }

export function ChurchCommittees({ state, churchId, churchName, save, canGiveAccess, onOpenRequest, children }: {
  state: State; churchId: string; churchName: string; save: SaveRecord; canGiveAccess: boolean; onOpenRequest: (assignment: Row) => void; children?: React.ReactNode
}) {
  const [screen, setScreen] = useState<Screen>({ name: 'list' })
  const go = (next: Screen) => { setScreen(next); window.scrollTo({ top: 0 }) }

  if (screen.name === 'activity' || screen.name === 'money') {
    const Form = screen.name === 'activity' ? ActivityForm : MoneyForm
    return <div className="cc-narrow"><Form key={screen.row?.id || 'nuevo'} context={{ churchId, committeeKey: screen.key }} row={screen.row} save={save} exitLabel="Volver al comité" onExit={() => go({ name: 'committee', key: screen.key })} /></div>
  }
  if (screen.name === 'report') {
    return <div className="cc-narrow"><ReportEditor pastor state={state} churchId={churchId} committeeKey={screen.key} save={save} start={screen.start} onExit={() => go({ name: 'committee', key: screen.key })} /></div>
  }
  if (screen.name === 'accounts') {
    return (
      <div className="cc">
        <button type="button" className="secondary-action cc-back" onClick={() => go(screen.key ? { name: 'committee', key: screen.key } : { name: 'list' })}><ArrowLeft size={17} /> Volver</button>
        <LocalAccounts state={state} churchId={churchId} start={screen.key === JUNTA ? JUNTA : screen.key ? `comite:${screen.key}` : ''} />
      </div>
    )
  }
  if (screen.name === 'committee') {
    return <Committee state={state} churchId={churchId} committeeKey={screen.key} canGiveAccess={canGiveAccess} go={go} onOpenRequest={onOpenRequest} />
  }

  const month = today().slice(0, 7)
  const activities = (state.localActivities || []).filter(a => a.churchId === churchId && alive(a)).sort(newestFirst)
  const waiting = sentReports(state, churchId)
  return (
    <div className="cc">
      <div className="page-title-row">
        <div>
          <span className="eyebrow">{churchName}</span>
          <h2>Comités</h2>
          <p>Lo que carga cada líder en el Portal Local.</p>
        </div>
        {canGiveAccess && <button type="button" className="secondary-action" onClick={() => go({ name: 'accounts' })}><KeyRound size={17} /> Dar acceso a un líder</button>}
      </div>

      {waiting.length > 0 && (
        <section className="lp-section">
          <h3>Informes para revisar</h3>
          <ul className="lp-list cc-columns">
            {waiting.map(r => (
              <li key={r.id}>
                <button type="button" className="lp-item" onClick={() => go({ name: 'report', key: r.committeeKey, start: reportStart(r) })}>
                  <FileText size={22} />
                  <span className="lp-item-copy"><strong>{fullName(r.committeeKey)}</strong><small>{reportTitle(r)}</small></span>
                  <ChevronRight size={20} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="lp-section">
        <h3>Elegí un comité</h3>
        <ul className="lp-list cc-columns">
          {KEYS.map(key => {
            const own = activities.filter(a => a.committeeKey === key)
            const now = own.filter(a => a.date.startsWith(month)).length
            const pending = key === JUNTA ? 0 : requestsFor(state, churchId, key).filter(r => ['open', 'warn'].includes(requestStatus(r.assignment.status).tone)).length
            return (
              <li key={key}>
                <button type="button" className="lp-item" onClick={() => go({ name: 'committee', key })}>
                  <span className="lp-item-copy">
                    <strong>{localCommitteeName(key)}</strong>
                    <small>{now ? `${plural(now, 'actividad', 'actividades')} este mes` : own.length ? `Última carga: ${shortDate(own[0].date)}` : 'Todavía sin actividades'}</small>
                  </span>
                  {pending > 0 && <span className="qm-status open">{plural(pending, 'entrega', 'entregas')}</span>}
                  <ChevronRight size={20} />
                </button>
              </li>
            )
          })}
        </ul>
      </section>

      {activities.length > 0 && (
        <section className="lp-section">
          <h3>Lo último que cargaron</h3>
          <ul className="lp-list cc-columns">{activities.slice(0, 6).map(a => <Activity key={a.id} activity={a} from={localCommitteeName(a.committeeKey)} onOpen={() => go({ name: 'activity', key: a.committeeKey, row: a })} />)}</ul>
        </section>
      )}
      {children && <details className="cc-more"><summary>Integrantes y fichas de los comités</summary>{children}</details>}
    </div>
  )
}

function Activity({ activity, from, onOpen }: { activity: Row; from?: string; onOpen: () => void }) {
  return (
    <li>
      <button type="button" className="lp-item" onClick={onOpen}>
        <span className="lp-item-date"><b>{shortDate(activity.date)}</b><small>{activity.kind}</small></span>
        <span className="lp-item-copy">
          <strong>{activity.name}</strong>
          <small>{activity.description || activity.families}</small>
          <small>{[from, activity.loadedBy && `${from ? 'cargó' : 'Cargó'} ${activity.loadedBy}`].filter(Boolean).join(' · ')}</small>
        </span>
        {activity.photos?.[0] && <img src={activity.photos[0]} alt="" loading="lazy" />}
      </button>
    </li>
  )
}

function Committee({ state, churchId, committeeKey, canGiveAccess, go, onOpenRequest }: {
  state: State; churchId: string; committeeKey: string; canGiveAccess: boolean; go: (screen: Screen) => void; onOpenRequest: (assignment: Row) => void
}) {
  const [all, setAll] = useState(false)
  const activities = committeeActivities(state, churchId, committeeKey).sort(newestFirst)
  const cash = committeeMoney(state, churchId, committeeKey).sort(newestFirst)
  const requests = committeeKey === JUNTA ? [] : requestsFor(state, churchId, committeeKey).reverse()
  const reports = (state.committeeReports || []).filter(r => r.churchId === churchId && r.committeeKey === committeeKey).sort((a, b) => String(b.to).localeCompare(String(a.to)))
  const shown = activities.slice(0, all ? 500 : 8)
  const months = [...new Set(shown.map(a => a.date.slice(0, 7)))]
  return (
    <div className="cc">
      <button type="button" className="secondary-action cc-back" onClick={() => go({ name: 'list' })}><ArrowLeft size={17} /> Todos los comités</button>
      <div className="page-title-row">
        <div><h2>{fullName(committeeKey)}</h2></div>
        <div className="cc-actions">
          <button type="button" className="primary-action" onClick={() => go({ name: 'report', key: committeeKey })}><FileText size={17} /> Informe</button>
          <button type="button" className="secondary-action" onClick={() => go({ name: 'activity', key: committeeKey })}><CalendarPlus size={17} /> Agregar actividad</button>
          <button type="button" className="secondary-action" onClick={() => go({ name: 'money', key: committeeKey })}><Wallet size={17} /> Anotar dinero</button>
          {canGiveAccess && <button type="button" className="secondary-action" onClick={() => go({ name: 'accounts', key: committeeKey })}><KeyRound size={17} /> Accesos</button>}
        </div>
      </div>

      <div className="cc-split">
        <div className="cc-stack">
          {!activities.length && <section className="lp-section"><h3>Actividades</h3><p className="qm-hint">Todavía no cargaron ninguna.</p></section>}
          {months.map(month => (
            <section key={month} className="lp-section">
              <h3>{monthTitle(month)}</h3>
              <ul className="lp-list">{shown.filter(a => a.date.startsWith(month)).map(a => <Activity key={a.id} activity={a} onOpen={() => go({ name: 'activity', key: committeeKey, row: a })} />)}</ul>
            </section>
          ))}
          {activities.length > shown.length && <button type="button" className="secondary-action" onClick={() => setAll(true)}>Ver todas ({activities.length})</button>}
        </div>
        <div className="cc-stack">
          {requests.length > 0 && (
            <section className="lp-section">
              <h3>Entregas al comité nacional</h3>
              <ul className="lp-list">
                {requests.slice(0, 6).map(({ assignment, activity }) => {
                  const status = requestStatus(assignment.status)
                  return (
                    <li key={assignment.id}>
                      <button type="button" className="lp-item" onClick={() => onOpenRequest(assignment)}>
                        <span className="lp-item-copy"><strong>{activity?.name}</strong><small>{activity?.date ? longDate(activity.date) : ''}{assignment.loadedBy ? ` · entregó ${assignment.loadedBy}` : ''}</small></span>
                        <span className={`qm-status ${status.tone}`}>{status.text}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}
          <section className="lp-section">
            <h3>Dinero <span>Hay {money(balance(cash))}</span></h3>
            <ul className="lp-list">
              {cash.slice(0, 6).map(t => (
                <li key={t.id}>
                  <button type="button" className="lp-item" onClick={() => go({ name: 'money', key: committeeKey, row: t })}>
                    <span className="lp-item-copy"><strong>{t.name}</strong><small>{[shortDate(t.date), t.kind, t.loadedBy].filter(Boolean).join(' · ')}</small></span>
                    <b className={t.direction === 'Egreso' ? 'out' : 'in'}>{t.direction === 'Egreso' ? '−' : '+'}{money(Number(t.amount))}</b>
                  </button>
                </li>
              ))}
              {!cash.length && <li className="qm-hint">Todavía no anotaron dinero.</li>}
            </ul>
          </section>
          {reports.length > 0 && (
            <section className="lp-section">
              <h3>Informes</h3>
              <ul className="lp-list">
                {reports.slice(0, 6).map(r => (
                  <li key={r.id}>
                    <button type="button" className="lp-item" onClick={() => go({ name: 'report', key: committeeKey, start: reportStart(r) })}>
                      <span className="lp-item-copy"><strong>{reportTitle(r)}</strong><small>{r.reportType === 'quarterly' ? 'Cuatrimestral' : 'Mensual'}</small></span>
                      <span className={`qm-status ${r.status === 'Enviado' ? 'open' : r.status === 'Revisado' ? 'ok' : 'sent'}`}>{r.status === 'Enviado' ? 'Para revisar' : r.status}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
