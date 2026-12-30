import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, CloudDownload, FileUp, Link2, X } from 'lucide-react'
import { cloudEnabled, formRows } from '../cloud'
import { type Row, type State, findPossibleDuplicates, label, normalizeText, today } from '../utils'
import { TABLE_ACCEPT, fetchGoogleSheet, readTableFile, sheetDate } from '../tables'

type Save = (collection: string, row: Row) => Promise<any>
type Status = 'nueva' | 'completa' | 'repetida' | 'sin-permiso' | 'incompleta'
// key: identifica a la persona mientras se importa · existing: su ficha, si ya estaba en el Portal ·
// family: a quién se une (la fila de su papá o mamá, o el nombre de su esposo/a).
type Candidate = { key: string; person: Row; existing?: Row; same?: string; cell: string; groupId: string; status: Status; reason: string; church?: string; parent?: string; spouse?: string }

const STATUS_TEXT: Record<Status, string> = {
  nueva: 'Se agrega',
  completa: 'Se completa',
  repetida: 'Ya está cargada',
  'sin-permiso': 'No autorizó',
  incompleta: 'Faltan datos'
}

// Fechas como las exportan Google y Excel: 15/03/1990, 15-3-90, 1990-03-15 o el número de día de Excel.
function parseDate(value = '') {
  const iso = sheetDate(value)
  return iso && iso <= today() ? iso : ''
}

function parseYear(value = '') {
  const match = /(19|20)\d{2}/.exec(value)
  return match && Number(match[0]) <= new Date().getFullYear() ? match[0] : ''
}

const digits = (value: unknown) => String(value || '').replace(/\D/g, '')
const words = (value: unknown) => normalizeText(value).split(/[^a-z0-9ñ]+/).filter(Boolean)

// En una familia comparten el celular, y a veces padre e hijo se llaman igual: con eso solo no alcanza
// para decir que son la misma persona.
function samePerson(people: Row[], person: Row) {
  return findPossibleDuplicates(people, person).find(p => {
    const a = words(p.name)[0], b = words(person.name)[0]
    const years = Math.abs(Number(String(p.birthday || '').slice(0, 4)) - Number(String(person.birthday || '').slice(0, 4)))
    return a === b && !(p.birthday && person.birthday && years >= 10)
  })
}

// "Mateo Pérez Silva" → Mateo / Pérez Silva. Se corta donde empieza un apellido de la familia; si no, por cantidad de palabras.
function splitName(full: string, surnames: string[]) {
  const parts = full.trim().split(/\s+/).filter(Boolean)
  const known = new Set(surnames.flatMap(s => words(s).slice(0, 2)))
  let cutAt = parts.findIndex((p, i) => i > 0 && known.has(normalizeText(p)))
  if (cutAt < 0) cutAt = parts.length >= 4 ? parts.length - 2 : 1
  return { name: parts.slice(0, cutAt).join(' '), surname: parts.slice(cutAt).join(' ') || surnames[0] || '' }
}

// Lo que el formulario le agrega a una ficha que ya estaba: solo completa lo vacío, nunca pisa lo que hay.
const FILL = ['phone', 'birthday', 'gender', 'neighborhood', 'address', 'maritalStatus', 'role', 'dataConsent']
function missingData(existing: Row, person: Row) {
  const keys = FILL.filter(key => person[key] && !existing[key])
  if (person.baptized && !existing.baptized && !existing.baptism) keys.push('baptized', 'baptism', 'baptismPrecision')
  else if (person.baptism && !existing.baptism && existing.baptized === 'Sí') keys.push('baptism', 'baptismPrecision')
  return Object.fromEntries(keys.map(key => [key, person[key]]))
}

// "Congregación Maldonado" y "IEANJESÚS Maldonado" son la misma; "Maldonado Nuevo" es otra.
const churchKey = (value: unknown) => words(value).filter(w => !['congregacion', 'iglesia', 'ieanjesus', 'lugar', 'predicacion', 'de', 'el', 'la', 'demo'].includes(w)).join(' ')

const isYes = (value = '') => /^s[ií]/i.test(value.trim())

// Lee las respuestas del formulario de Google y las convierte en fichas de Personas. El formulario es de todo el país:
// una congregación (scope) toma solo las suyas; la Administración Nacional pone cada una en su iglesia.
function readResponses(rows: string[][], state: State, scope: string) {
  if (rows.length < 2) throw new Error('La planilla no tiene respuestas: solo encontré la fila de títulos.')
  const headers = rows[0].map(normalizeText)
  // Las preguntas de los hijos y del esposo/a van aparte: también dicen "nombre" y "nacimiento".
  // La autorización también puede nombrar a los hijos ("guarde mis datos y los de mis hijos"): no es un dato de ellos.
  const asksConsent = (h: string) => /acepto|autoriz|consent/.test(h)
  const relative = (h: string) => /hij[oa]|espos[oa]/.test(h) && !asksConsent(h)
  const pick = (test: (header: string) => boolean) => headers.findIndex(h => !relative(h) && test(h))
  const pickRelative = (test: (header: string) => boolean) => headers.findIndex(h => relative(h) && test(h))
  const col = {
    stamp: pick(h => h.includes('marca temporal') || h.includes('timestamp')),
    name: pick(h => h.includes('nombre') && !h.includes('apellido') && !/celula(?!r)/.test(h) && !h.includes('quien')),
    surname: pick(h => h.includes('apellido')),
    phone: pick(h => /celular|telefono|whatsapp/.test(h)),
    birthday: pick(h => h.includes('nacimiento') || h.includes('naciste')),
    gender: pick(h => /sexo|genero/.test(h)),
    baptismYear: pick(h => /\bano\b/.test(h) && h.includes('bautiz')),
    baptismDate: pick(h => h.includes('fecha') && /bautism|bautiz/.test(h)),
    baptized: pick(h => h.includes('bautizad') && !asksConsent(h)),
    // "celular" contiene "celula": la columna de la célula es la que no habla del teléfono.
    cell: pick(h => /celula(?!r)/.test(h)),
    // "Dirección (Ciudad y Barrio)" es una sola respuesta: va a Dirección.
    neighborhood: pick(h => h.includes('barrio') && !h.includes('direccion')),
    address: pick(h => h.includes('direccion') || h.includes('domicilio')),
    marital: pick(h => h.includes('estado civil')),
    committee: pick(h => h.includes('comite')),
    help: pick(h => h.includes('ayudar') || h.includes('servir')),
    church: pick(h => /iglesia|congregacion/.test(h) && !asksConsent(h)),
    spouse: pickRelative(h => h.includes('espos')),
    consent: pick(asksConsent)
  }
  if (col.name < 0) throw new Error('No encontré la columna "Nombre". ¿Es la hoja de respuestas del formulario?')
  const get = (values: string[], index: number) => (index >= 0 ? values[index] || '' : '').trim()
  if (!scope && col.church < 0) throw new Error('La planilla no dice de qué iglesia es cada persona. Importala desde el espacio de esa congregación.')
  const churches = new Map((state.churches || []).map(c => [churchKey(c.name), c]))
  // Si el nombre no es igual, vale la ciudad cuando hay una sola iglesia ahí.
  const byCity = (key: string) => {
    const found = (state.churches || []).filter(c => c.isPreachingPlace !== 'Sí' && churchKey(c.city) === key)
    return found.length === 1 ? found[0] : undefined
  }
  const churchOf = (values: string[]) => {
    if (col.church < 0) return scope
    const key = churchKey(get(values, col.church))
    return key ? (churches.get(key) || byCity(key))?.id || '' : ''
  }
  const answered = rows.slice(1).map((values, i) => ({ values, key: `fila-${i + 2}`, churchId: churchOf(values) })).filter(r => !scope || r.churchId === scope)
  if (!answered.length) throw new Error('En la planilla no hay respuestas de esta congregación.')
  const cells = (state.groups || []).filter(g => g.kind === 'Célula' && g.churchId === scope)
  const children = Array.from({ length: 10 }, (_, i) => {
    const mine = (h: string) => new RegExp(`hij[oa][^0-9]*\\b${i + 1}\\b`).test(h)
    return { name: pickRelative(h => mine(h) && h.includes('nombre')), surname: pickRelative(h => mine(h) && h.includes('apellido') && !h.includes('nombre')), birthday: pickRelative(h => mine(h) && h.includes('nacimiento')), already: pickRelative(h => mine(h) && /lleno|anoto/.test(h)), gender: pickRelative(h => mine(h) && /sexo|genero/.test(h)) }
  }).filter(c => c.name >= 0)
  const accepted: Row[] = []
  // Decide qué hacer con una persona: agregarla, completar su ficha o avisar que ya estaba.
  const place = (person: Row, key: string, extra: Partial<Candidate>): Candidate => {
    const base = { key, person, cell: '', groupId: '', reason: '', ...extra }
    if (!person.churchId) return { ...base, status: 'incompleta', reason: `La iglesia «${extra.church || 'sin elegir'}» no está cargada en el Portal` }
    if (!person.name) return { ...base, status: 'incompleta', reason: 'Sin nombre' }
    if (person.dataConsent !== 'Sí' && person.dataConsent) return { ...base, status: 'sin-permiso', reason: person.dataConsent === 'Dudoso' ? 'Marcó «Sí» y también «No»: preguntale' : 'No marcó la autorización' }
    const twin = samePerson(accepted.filter(p => p.churchId === person.churchId), person)
    if (twin) return { ...base, same: twin.importKey, status: 'repetida', reason: `Igual a ${label(twin)}` }
    const found = samePerson((state.people || []).filter(p => p.churchId === person.churchId), person)
    if (found) {
      const fill = missingData(found, person)
      const many = Object.keys(fill).filter(k => !['baptismPrecision', 'dataConsent'].includes(k)).length
      return { ...base, existing: found, person: { ...found, ...fill }, status: many ? 'completa' : 'repetida', reason: many ? `Ya estaba: se ${many === 1 ? 'completa 1 dato' : `completan ${many} datos`}` : `Igual a ${label(found)}` }
    }
    accepted.push({ ...person, importKey: key })
    return { ...base, status: 'nueva' }
  }
  // Los hijos que "ya anotó otra persona" se miran al final, cuando ya están todos los demás.
  const later: Array<() => void> = []
  const groups = answered.map(({ values, key, churchId }) => {
    const baptized = isYes(get(values, col.baptized)) ? 'Sí' : get(values, col.baptized) ? 'No' : ''
    const exact = parseDate(get(values, col.baptismDate))
    const year = parseYear(get(values, col.baptismYear))
    const genderText = normalizeText(get(values, col.gender))
    const cellText = get(values, col.cell)
    const noCell = !cellText || /^(ninguna|no|no voy|todavia no)/.test(normalizeText(cellText))
    const group = noCell ? undefined : cells.find(g => {
      const a = normalizeText(g.name), b = normalizeText(cellText)
      return a === b || a.includes(b) || b.includes(a)
    })
    const stamp = get(values, col.stamp)
    // El formulario lo llena gente de 13 años o más: si da menos de 5, puso el año en que contestó.
    const birthday = parseDate(get(values, col.birthday))
    const wrongBirthday = Boolean(get(values, col.birthday)) && (!birthday || Date.now() - Date.parse(birthday) < 5 * 365.25 * 86400000)
    const consent = get(values, col.consent)
    const person: Row = {
      id: '',
      churchId,
      name: get(values, col.name),
      surname: get(values, col.surname),
      phone: get(values, col.phone),
      birthday: wrongBirthday ? '' : birthday,
      gender: /hombre|masculino|varon/.test(genderText) ? 'Masculino' : /mujer|femenino/.test(genderText) ? 'Femenino' : '',
      // Bautizado entra como de la iglesia; sin bautizar, como visita. El pastor lo ajusta después.
      status: baptized === 'Sí' ? 'Persona vinculada' : 'Amigo',
      baptized: baptized || (exact || year ? 'Sí' : ''),
      baptism: exact || (year ? `${year}-01-01` : ''),
      baptismPrecision: exact ? 'Exacta' : year ? 'Solo año' : '',
      neighborhood: get(values, col.neighborhood),
      address: get(values, col.address),
      maritalStatus: ['Soltero/a', 'Casado/a', 'En pareja', 'Divorciado/a', 'Viudo/a'].find(o => normalizeText(o).slice(0, 5) === normalizeText(get(values, col.marital)).slice(0, 5)) || '',
      role: get(values, col.committee).slice(0, 200),
      dataConsent: col.consent < 0 ? '' : !consent || /^no\b/i.test(consent) ? 'No' : /[,;]\s*no\b/i.test(consent) ? 'Dudoso' : 'Sí',
      notes: [
        `Cargado desde el formulario de Google${stamp ? ` (${stamp})` : ''}.`,
        get(values, col.help) ? `Le gustaría servir en: ${get(values, col.help).slice(0, 500)}.` : '',
        !noCell && !group ? `Célula: ${cellText}.` : ''
      ].filter(Boolean).join(' ')
    }
    const church = get(values, col.church)
    const spouse = get(values, col.spouse)
    const adult = place(person, key, { cell: noCell ? '' : group?.name || cellText, groupId: group?.id || '', spouse, church, reason: wrongBirthday ? 'Revisá su fecha de nacimiento: la que puso no puede ser' : '' })
    if (adult.status === 'incompleta' || adult.status === 'sin-permiso') return [adult]
    const family = [adult]
    children.forEach((c, n) => {
      const full = get(values, c.name)
      if (!full) return
      const childGender = normalizeText(get(values, c.gender))
      const said = isYes(get(values, c.already))
      const add = () => {
        const child = place({
        id: '', churchId, ...(c.surname < 0 ? splitName(full, [person.surname, spouse.split(/\s+/).slice(1).join(' ')].filter(Boolean)) : { name: full, surname: get(values, c.surname) || person.surname }),
        birthday: parseDate(get(values, c.birthday)),
        gender: /varon|hombre|masculino/.test(childGender) ? 'Masculino' : /mujer|femenino/.test(childGender) ? 'Femenino' : '',
        status: person.status, neighborhood: person.neighborhood, address: person.address, dataConsent: person.dataConsent,
        notes: `Cargado desde el formulario de Google. Datos autorizados por ${label(person)}.`
      }, `${key}-hijo-${n + 1}`, { parent: key, church })
        family.push(said && child.status === 'nueva' ? { ...child, reason: 'Dijo que ya estaba anotado, pero no aparece' } : child)
      }
      if (said) later.push(add)
      else add()
    })
    return family
  })
  later.forEach(add => add())
  return groups.flat()
}

type FamilyPlan = { familyId: string; name: string; churchId: string; zone: string; address: string; members: Array<{ key: string; row?: Row; role: string }> }

// Arma las familias: quien contestó, su esposo/a (si está en la planilla o en el Portal) y sus hijos.
function planFamilies(candidates: Candidate[], state: State): FamilyPlan[] {
  const usable = candidates.filter(c => c.status !== 'incompleta' && c.status !== 'sin-permiso')
  const byKey = new Map(usable.map(c => [c.key, c]))
  const real = (c?: Candidate): Candidate | undefined => (c?.same ? byKey.get(c.same) || c : c)
  const people = usable.filter(c => !c.same && !c.parent)
  const matches = (full: string, person: Row) => {
    const wanted = words(full), have = words(label(person))
    return wanted.length > 1 && wanted[0] === have[0] && wanted.slice(1).some(w => have.slice(1).includes(w))
  }
  const homes: Array<{ parents: Set<Candidate>; children: Set<Candidate> }> = []
  for (const adult of usable.filter(c => !c.parent)) {
    const self = real(adult)!
    const kids = usable.filter(c => c.parent === adult.key).map(c => real(c)!)
    let partner = adult.spouse ? people.find(c => c !== self && c.person.churchId === self.person.churchId && matches(adult.spouse!, c.person)) : undefined
    if (!partner && adult.spouse) {
      const row = (state.people || []).find(p => p.churchId === self.person.churchId && p.id !== self.existing?.id && matches(adult.spouse!, p))
      if (row) partner = { key: `ya-${row.id}`, person: row, existing: row, cell: '', groupId: '', status: 'repetida', reason: '' }
    }
    if (!partner && !kids.length) continue
    const parents = [self, partner].filter((c): c is Candidate => Boolean(c))
    const home = homes.find(h => parents.some(p => [...h.parents].some(o => o.key === p.key)) || kids.some(k => h.children.has(k))) || { parents: new Set<Candidate>(), children: new Set<Candidate>() }
    if (!homes.includes(home)) homes.push(home)
    parents.forEach(p => { if (![...home.parents].some(o => o.key === p.key)) home.parents.add(p) })
    kids.forEach(k => home.children.add(k))
  }
  return homes.map(({ parents, children }) => {
    const all = [...parents, ...children]
    const first = [...parents][0].person
    const role = (c: Candidate) => (children.has(c) ? 'Hijo/a' : !children.size ? 'Esposo/a' : c.person.gender === 'Masculino' ? 'Padre' : c.person.gender === 'Femenino' ? 'Madre' : 'Tutor/a')
    return {
      familyId: all.map(c => c.existing?.familyId).find(Boolean) || '',
      name: `Familia ${[...new Set([...parents].map(p => String(p.person.surname || '').split(/\s+/)[0]).filter(Boolean))].join(' ') || label(first)}`,
      churchId: first.churchId, zone: first.neighborhood || '', address: first.address || '',
      members: all.map(c => ({ key: c.key, row: c.existing, role: role(c) })),
      done: all.every(c => c.existing?.familyId)
    }
  }).filter(plan => !plan.done)
}

export function PeopleImport({ state, scope, churchName, save, onClose }: {
  state: State
  scope: string
  churchName: string
  save: Save
  onClose: () => void
}) {
  const [candidates, setCandidates] = useState<Candidate[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [done, setDone] = useState('')
  const [createCells, setCreateCells] = useState(true)
  const fresh = (candidates || []).filter(c => c.status === 'nueva')
  const missingCells = useMemo(
    () => (scope ? [...new Set(fresh.filter(c => c.cell && !c.groupId).map(c => c.cell))] : []),
    [candidates]
  )
  const updates = (candidates || []).filter(c => c.status === 'completa')
  const families = useMemo(() => (candidates ? planFamilies(candidates, state) : []), [candidates])
  const count = (status: Status) => (candidates || []).filter(c => c.status === status).length

  const [sheetLink, setSheetLink] = useState('')
  const [updated, setUpdated] = useState('')
  // Con la base conectada, la Administración Nacional trae las respuestas sin bajar ningún archivo.
  const linked = !scope && cloudEnabled()
  const missingChurches = [...new Set((candidates || []).filter(c => !c.person.churchId && c.church).map(c => c.church!))]

  async function load(read: () => Promise<string[][]>) {
    setError('')
    setBusy(true)
    try {
      setCandidates(readResponses(await read(), state, scope))
    } catch (e) {
      setCandidates(null)
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const readFile = (file?: File) => { if (file) { setUpdated(''); void load(() => readTableFile(file)) } }
  const readForm = () => load(async () => {
    const { rows, updatedAt } = await formRows()
    setUpdated(new Date(updatedAt).toLocaleString('es-UY', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }))
    return rows
  })

  async function importAll() {
    setBusy(true)
    setError('')
    try {
      // Primero las células que falten, para poder anotar a cada persona en la suya.
      const cellIds = new Map<string, string>()
      if (createCells) {
        for (const name of missingCells) {
          const created = await save('groups', { id: '', name, kind: 'Célula', churchId: scope, members: [], notes: 'Creada al importar el formulario de Google.' })
          cellIds.set(name, created.id)
        }
      }
      const members = new Map<string, string[]>()
      const savedPeople = new Map<string, Row>()
      let added = 0, step = 0
      for (const candidate of [...fresh, ...updates]) {
        setProgress(`Guardando ${++step} de ${fresh.length + updates.length}…`)
        const groupId = candidate.groupId || cellIds.get(candidate.cell) || ''
        const notes = groupId ? String(candidate.person.notes || '').replace(` Célula: ${candidate.cell}.`, '') : candidate.person.notes
        const saved = await save('people', { ...candidate.person, notes })
        savedPeople.set(candidate.key, saved)
        if (candidate.status === 'nueva') added++
        const already = (state.groups || []).some(g => g.kind === 'Célula' && (g.members || []).some((m: any) => m.personId === saved?.id))
        if (groupId && saved?.id && !already) members.set(groupId, [...(members.get(groupId) || []), saved.id])
      }
      // Las familias, cuando ya están todas las personas.
      step = 0
      for (const plan of families) {
        setProgress(`Armando familias: ${++step} de ${families.length}…`)
        const people = plan.members.map(m => ({ role: m.role, row: savedPeople.get(m.key) || m.row })).filter((m): m is { role: string; row: Row } => Boolean(m.row?.id))
        const old = (state.families || []).find(f => f.id === plan.familyId)
        const listed = new Set((old?.members || []).map((m: any) => m.personId))
        const family = await save('families', {
          ...(old || { id: '', name: plan.name, churchId: plan.churchId, zone: plan.zone || 'Sin barrio', address: plan.address, notes: 'Creada al importar el formulario.' }),
          members: [...(old?.members || []), ...people.filter(m => !listed.has(m.row.id)).map(m => ({ personId: m.row.id, role: m.role }))]
        })
        for (const { row, role } of people) if (!row.familyId) await save('people', { ...row, familyId: family.id, familyRole: row.familyRole || role })
      }
      for (const [groupId, ids] of members) {
        const group = (state.groups || []).find(g => g.id === groupId) || { id: groupId, name: [...cellIds].find(([, id]) => id === groupId)?.[0], kind: 'Célula', churchId: scope, members: [] }
        await save('groups', { ...group, members: [...(group.members || []), ...ids.map(personId => ({ personId, role: 'Integrante' }))] })
      }
      setDone(`Listo: ${[added && `${added === 1 ? 'se agregó 1 persona' : `se agregaron ${added} personas`}`, updates.length && `${updates.length === 1 ? 'se completó 1 ficha' : `se completaron ${updates.length} fichas`}`, families.length && `${families.length === 1 ? 'se armó 1 familia' : `se armaron ${families.length} familias`}`].filter(Boolean).join(', ')}. ${churchName}.`)
    } catch (e) {
      setError(`Se cortó la importación: ${(e as Error).message}. Las personas que ya entraron quedan guardadas; podés volver a importar el mismo archivo y no se repiten.`)
    } finally {
      setBusy(false)
      setProgress('')
    }
  }

  return (
    <div className="people-import-backdrop" role="dialog" aria-modal="true" aria-label="Importar personas del formulario">
      <section className="people-import">
        <header>
          <div>
            <span className="eyebrow">{churchName}</span>
            <h2>Importar personas del formulario</h2>
          </div>
          <button type="button" className="people-import-close" aria-label="Cerrar" onClick={onClose} disabled={busy}>
            <X size={20} />
          </button>
        </header>

        {done ? (
          <div className="people-import-done">
            <CheckCircle2 size={44} />
            <strong>{done}</strong>
            <p>Los bautizados entraron como “De la iglesia” y los demás como “Visita”. Podés cambiarlo en la ficha de cada uno.</p>
            <button type="button" className="primary-action" onClick={onClose}>Ver la lista de personas</button>
          </div>
        ) : !candidates ? (
          <>
            {linked && (
              <>
                <button type="button" className="primary-action people-import-linked" disabled={busy} onClick={() => void readForm()}>
                  <CloudDownload size={20} /> {busy ? 'Trayendo las respuestas…' : 'Traer las respuestas del formulario'}
                </button>
                <p className="people-import-note">Antes de guardar vas a ver quiénes entran. Los que ya están no se repiten.</p>
                <h3 className="people-import-or">O con un archivo</h3>
              </>
            )}
            <ol className="people-import-steps">
              <li>En Google Forms abrí <b>Respuestas</b> y tocá <b>Ver en Hojas de cálculo</b>.</li>
              <li>En la hoja: <b>Archivo → Descargar → CSV</b>, y elegí acá ese archivo.</li>
              <li>Antes de guardar vas a ver quiénes entran.</li>
            </ol>
            <label className="people-import-file">
              <FileUp size={24} />
              <span>Elegir el archivo de respuestas (CSV o Excel)</span>
              <input type="file" accept={TABLE_ACCEPT} onChange={e => { void readFile(e.target.files?.[0]); e.target.value = '' }} />
            </label>
            <details className="people-import-other">
              <summary>Leer desde un enlace</summary>
              <p>Solo funciona si la hoja está abierta para cualquiera que tenga el enlace. Con teléfonos y datos de niños, mejor usá el archivo.</p>
              <form className="people-import-link" onSubmit={e => { e.preventDefault(); setUpdated(''); void load(() => fetchGoogleSheet(sheetLink)) }}>
                <Link2 size={20} aria-hidden />
                <input type="url" inputMode="url" value={sheetLink} onChange={e => setSheetLink(e.target.value)} placeholder="Pegá el enlace de la hoja de Google" aria-label="Enlace de la hoja de Google" />
                <button type="submit" className="primary-action" disabled={busy || !sheetLink.trim()}>{busy ? 'Leyendo…' : 'Leer hoja'}</button>
              </form>
            </details>
          </>
        ) : (
          <>
            <div className="people-import-summary">
              <span className="ok">{count('nueva')} se agregan</span>
              {updates.length > 0 && <span className="ok">{updates.length} se completan</span>}
              {families.length > 0 && <span>{families.length === 1 ? '1 familia' : `${families.length} familias`}</span>}
              {count('repetida') > 0 && <span>{count('repetida')} ya estaban</span>}
              {count('sin-permiso') > 0 && <span className="warn">{count('sin-permiso')} no autorizaron</span>}
              {count('incompleta') > 0 && <span className="warn">{count('incompleta')} con datos faltantes</span>}
            </div>
            {updated && <p className="people-import-note">Respuestas al {updated}</p>}
            {missingChurches.length > 0 && (
              <p className="people-import-missing"><AlertTriangle size={18} aria-hidden /> <span>{missingChurches.length === 1 ? 'Falta cargar esta iglesia' : 'Faltan cargar estas iglesias'} en el Portal: <b>{missingChurches.join(', ')}</b>. Primero agregá{missingChurches.length === 1 ? 'la' : 'las'} en Iglesias.</span></p>
            )}
            <ul className="people-import-list">
              {candidates.map(c => (
                <li key={c.key} className={c.status}>
                  <div>
                    <strong>{label(c.person) === '—' ? c.key.replace('fila-', 'Fila ') : label(c.person)}</strong>
                    <small>
                      {!scope && c.church ? `${c.church} · ` : ''}
                      {c.person.status === 'Persona vinculada' ? 'De la iglesia' : 'Visita'}
                      {c.person.baptized === 'Sí' ? ` · Bautizado/a${c.person.baptism ? ` (${c.person.baptismPrecision === 'Solo año' ? c.person.baptism.slice(0, 4) : c.person.baptism.split('-').reverse().join('/')})` : ''}` : ''}
                      {c.cell ? ` · ${/^c[eé]lula/i.test(c.cell) ? c.cell : `Célula ${c.cell}`}` : ''}
                      {c.parent ? ` · Hijo/a de ${label(candidates.find(p => p.key === c.parent)?.person)}` : ''}
                      {c.reason ? ` · ${c.reason}` : ''}
                    </small>
                  </div>
                  <span className="people-import-tag">{STATUS_TEXT[c.status]}</span>
                </li>
              ))}
            </ul>
            {missingCells.length > 0 && (
              <label className="people-import-check">
                <input type="checkbox" checked={createCells} onChange={e => setCreateCells(e.target.checked)} />
                <span>Crear en el Portal las células que todavía no están: <b>{missingCells.join(', ')}</b></span>
              </label>
            )}
            <div className="people-import-actions">
              <button type="button" className="secondary-action" disabled={busy} onClick={() => setCandidates(null)}>Elegir otro archivo</button>
              <button type="button" className="primary-action" disabled={busy || !(fresh.length || updates.length || families.length)} onClick={() => void importAll()}>
                {busy ? progress || 'Guardando…' : fresh.length ? `Agregar ${fresh.length} ${fresh.length === 1 ? 'persona' : 'personas'}` : updates.length || families.length ? 'Guardar los cambios' : 'No hay nada nuevo'}
              </button>
            </div>
          </>
        )}
        {error && <p className="people-import-error" role="alert"><AlertTriangle size={18} /> {error}</p>}
      </section>
    </div>
  )
}
