// Datos de los comités locales, las células y la junta: lo comparten el Portal Local (donde se carga)
// y el Portal Nacional (donde el pastor lo ve y lo corrige).
import { personAgeCategory } from '../../shared/catalog.mjs'
import { committeeLabel, normalizeText, type Row, type State } from '../utils'

export type LocalKind = 'comite' | 'celula' | 'junta'
export const JUNTA = 'junta'
export const localCommitteeName = (key?: string | null) => (key === JUNTA ? 'Junta Local' : committeeLabel(key || ''))

export const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const capital = (text: string) => text.replace(/^./, c => c.toUpperCase())
export const monthTitle = (month: string) => `${capital(MONTHS[Number(month.slice(5, 7)) - 1] || month)} ${month.slice(0, 4)}`
export const shortDate = (iso?: string) => (iso ? `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}` : '')
const pad = (n: number) => String(n).padStart(2, '0')

export type ReportKind = 'monthly' | 'quarterly'
export type Period = { kind: ReportKind; key: string; from: string; to: string; title: string; months: string[] }

// Mes o cuatrimestre (enero–abril, mayo–agosto, septiembre–diciembre) que contiene ese mes.
export function periodFor(kind: ReportKind, month: string): Period {
  const [year, m] = month.split('-').map(Number)
  const start = kind === 'quarterly' ? Math.floor((m - 1) / 4) * 4 : m - 1
  const size = kind === 'quarterly' ? 4 : 1
  const months = Array.from({ length: size }, (_, i) => `${year}-${pad(start + i + 1)}`)
  const last = months[months.length - 1]
  return {
    kind,
    key: kind === 'quarterly' ? `${year}-C${Math.floor(start / 4) + 1}` : month,
    from: `${months[0]}-01`,
    to: `${last}-${pad(new Date(year, start + size, 0).getDate())}`,
    title: kind === 'quarterly' ? `${capital(MONTHS[start])} a ${MONTHS[start + 3]} ${year}` : monthTitle(month),
    months
  }
}
export function shiftMonth(month: string, by: number) {
  const [year, m] = month.split('-').map(Number)
  const date = new Date(year, m - 1 + by, 1)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`
}

const inPeriod = (date: string | undefined, period: Period) => Boolean(date && date >= period.from && date <= period.to)
export const alive = (row: Row) => row.removed !== 'Sí'
export const DONE_REQUEST = ['Enviada', 'Aprobada', 'Corregida']

export const committeeActivities = (state: State, churchId: string, committeeKey: string) =>
  (state.localActivities || []).filter(a => a.churchId === churchId && a.committeeKey === committeeKey && alive(a))
export const committeeMoney = (state: State, churchId: string, committeeKey: string) =>
  (state.localMoney || []).filter(t => t.churchId === churchId && t.committeeKey === committeeKey && alive(t))

// Entregas que el comité nacional le pidió a esta iglesia (o a un comité de ella).
export function requestsFor(state: State, churchId: string, committeeKey?: string) {
  return (state.activityAssignments || [])
    .filter(a => a.churchId === churchId)
    .map(assignment => ({ assignment, activity: (state.nationalActivities || []).find(n => n.id === assignment.activityId) }))
    .filter(({ activity }) => activity && !['Borrador', 'Archivada'].includes(activity.status) && (!committeeKey || activity.committeeKey === committeeKey))
    .sort((a, b) => String(a.activity?.deadline || a.activity?.date || '').localeCompare(String(b.activity?.deadline || b.activity?.date || '')))
}

// Cuántos fueron: lo que puso el líder o, si no lo puso, la lista que pasó la secretaría de ese mismo culto.
export function requestFigures(state: State, assignment: Row) {
  const own = { people: Number(assignment.attendanceCount || 0), visitors: Number(assignment.visitorsCount || 0) }
  if (own.people || own.visitors) return { ...own, fromList: false }
  const event = (state.events || []).find(e => e.id === assignment.eventId) ||
    (state.events || []).find(e => assignment.activityId && e.activityId === assignment.activityId && e.churchId === assignment.churchId)
  const list = (state.attendance || []).find(a =>
    (event && a.eventId === event.id) || (assignment.activityId && a.activityId === assignment.activityId && a.churchId === assignment.churchId))
  return { people: list?.people?.length || 0, visitors: Number(list?.visitors || 0), fromList: Boolean(list) }
}

export type ReportItem = { id: string; source: 'activity' | 'request'; kind: string; title: string; date: string; body: string; results: string; families: string; place: string; attendance: number; photos: string[]; inReport: boolean; row: Row; committeeKey: string }

const activityItem = (a: Row): ReportItem => ({
  id: a.id, source: 'activity', kind: a.kind, title: a.name, date: a.date, body: a.description || '', results: a.results || '',
  families: a.families || '', place: a.place || '', attendance: Number(a.attendance || 0), photos: a.photos || [], inReport: a.inReport !== 'No', row: a, committeeKey: a.committeeKey
})

export type CommitteeReportData = {
  church?: Row
  committeeKey: string
  period: Period
  saved?: Row
  items: ReportItem[]        // todo lo cargado en el período
  meetings: ReportItem[]
  visits: ReportItem[]
  highlights: ReportItem[]
  money: Row[]
  income: number
  expenses: number
  offered: ReportItem[]      // Junta: actividades de los otros comités que se pueden sumar
  averages: Record<'men' | 'women' | 'youth' | 'children' | 'visitors', number>
  lists: number
}

// El informe es una mirada a lo que se cargó: si se corrige una actividad, el informe cambia solo.
export function committeeReport(state: State, churchId: string, committeeKey: string, period: Period): CommitteeReportData {
  const saved = (state.committeeReports || []).find(r => r.churchId === churchId && r.committeeKey === committeeKey && r.month === period.key)
  const byDate = (a: ReportItem, b: ReportItem) => a.date.localeCompare(b.date)
  const own = committeeActivities(state, churchId, committeeKey).filter(a => inPeriod(a.date, period)).map(activityItem)
  const requests: ReportItem[] = committeeKey === JUNTA ? [] : requestsFor(state, churchId, committeeKey)
    .filter(({ assignment, activity }) => DONE_REQUEST.includes(assignment.status) && inPeriod(assignment.localDate || activity?.date, period))
    .map(({ assignment, activity }) => {
      const figures = requestFigures(state, assignment)
      return {
        id: assignment.id, source: 'request' as const, kind: activity?.kind || 'Actividad nacional', title: activity?.name || assignment.name,
        date: assignment.localDate || activity?.date || '', body: assignment.description || '', results: '', families: '', place: '',
        attendance: figures.people + figures.visitors, photos: assignment.photos || [], inReport: true, row: assignment, committeeKey
      }
    })
  const offered = committeeKey === JUNTA
    ? (state.localActivities || []).filter(a => a.churchId === churchId && a.committeeKey !== JUNTA && alive(a) && inPeriod(a.date, period) && !['Reunión', 'Ensayo'].includes(a.kind)).map(activityItem).sort(byDate)
    : []
  const included = new Set<string>(saved?.included || [])
  const items = [...own, ...requests].sort(byDate)
  const shown = items.filter(i => i.inReport)
  const money = committeeMoney(state, churchId, committeeKey).filter(t => inPeriod(t.date, period)).sort((a, b) => a.date.localeCompare(b.date))
  const sum = (direction: string) => money.filter(t => t.direction === direction).reduce((s, t) => s + Math.round(Number(t.amount || 0) * 100), 0) / 100
  const { averages, lists } = attendanceAverages(state, churchId, period)
  return {
    church: (state.churches || []).find(c => c.id === churchId),
    committeeKey, period, saved, items,
    meetings: shown.filter(i => i.kind === 'Reunión'),
    visits: shown.filter(i => i.kind === 'Visita'),
    highlights: [...shown.filter(i => !['Reunión', 'Visita'].includes(i.kind)), ...offered.filter(i => included.has(i.id))].sort(byDate),
    money, income: sum('Ingreso'), expenses: sum('Egreso'), offered, averages, lists
  }
}

// Promedio de asistencia en los cultos con lista (planilla de la junta local).
export function attendanceAverages(state: State, churchId: string, period: Period) {
  const events = new Set((state.events || []).filter(e => e.churchId === churchId && inPeriod(e.date, period)).map(e => e.id))
  const lists = (state.attendance || []).filter(a => events.has(a.eventId))
  const people = new Map((state.people || []).map(p => [p.id, p]))
  const total = { men: 0, women: 0, youth: 0, children: 0, visitors: 0 }
  for (const list of lists) {
    total.visitors += Number(list.visitors || 0)
    for (const id of list.people || []) {
      const person = people.get(id)
      if (!person) continue
      const age = personAgeCategory(person)
      if (age === 'Niño') total.children++
      else if (age === 'Joven') total.youth++
      else if (person.gender === 'Masculino') total.men++
      else if (person.gender === 'Femenino') total.women++
    }
  }
  const averages = Object.fromEntries(Object.entries(total).map(([key, value]) => [key, Math.round(value / (lists.length || 1))])) as CommitteeReportData['averages']
  return { averages, lists: lists.length }
}

export const FACTS: Array<[key: string, before: string, bold: string]> = [
  ['baptismsWater', 'Número de hermanos ', 'Bautizados en agua'],
  ['baptismsSpirit', 'Número de hermanos ', 'Bautizados en el Espíritu Santo'],
  ['births', '', 'Nacimientos'],
  ['deaths', '', 'Fallecimientos'],
  ['presentations', '', 'Presentación de niños'],
  ['marriages', '', 'Matrimonios']
]
export const AVERAGES: Array<[key: keyof CommitteeReportData['averages'], label: string]> = [['men', 'Caballeros'], ['women', 'Damas'], ['youth', 'Jóvenes'], ['children', 'Niños'], ['visitors', 'Visitas']]
export const CHECKS: Array<[key: string, label: string, note?: string]> = [
  ['minutes', '¿Las actas de reuniones están al día?'],
  ['calendar', '¿Se cumplió con el calendario?'],
  ['suspended', '¿Hubo actividades suspendidas?', 'suspendedNote'],
  ['changes', '¿Hubo cambios de fecha?', 'changesNote']
]
export const MEMBER_ROLES = ['Presidente/a', 'Secretario/a', 'Tesorero/a', 'Ayudante', 'Vocal', 'Integrante']

// Quién firma cada línea del informe, según el cargo de cada integrante.
export function signatures(members: Array<{ name: string; role: string }> = []) {
  const find = (word: string) => members.find(m => normalizeText(m.role).startsWith(word))?.name || ''
  return [
    { role: 'Presidente/a', name: find('president') },
    { role: 'Secretario/a', name: find('secretari') },
    { role: 'Tesorero/a', name: find('tesorer') },
    { role: 'Ayudante', name: find('ayudante') || find('vocal') }
  ]
}

// Semana (lunes a domingo) de un día: así se guardan los informes de células.
export function weekOf(iso: string) {
  const date = new Date(`${iso}T12:00:00`)
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7))
  const weekStart = date.toLocaleDateString('sv-SE')
  date.setDate(date.getDate() + 6)
  return { weekStart, weekEnd: date.toLocaleDateString('sv-SE') }
}

export const blankReport = (data: CommitteeReportData, previous: Partial<Row> = {}): Row => data.saved ? { ...data.saved, cover: data.saved.cover || previous.cover || '' } : {
  id: '', churchId: data.church?.id || '', committeeKey: data.committeeKey, reportType: data.period.kind, month: data.period.key,
  from: data.period.from, to: data.period.to, status: 'Borrador', name: `Informe ${data.period.title} · ${localCommitteeName(data.committeeKey)}`,
  place: data.church?.city || '', pastor: data.church?.pastor || '', members: previous.members || [], cover: previous.cover || '', checks: {}, metrics: {}, facts: {}, included: [], notes: ''
}

// Integrantes y foto del comité del último informe guardado: no se vuelven a cargar todos los meses.
export const lastReport = (state: State, churchId: string, committeeKey: string) => {
  const reports = (state.committeeReports || []).filter(r => r.churchId === churchId && r.committeeKey === committeeKey)
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
  return { members: reports.find(r => r.members?.length)?.members, cover: reports.find(r => r.cover)?.cover }
}
