// Cuentas del Portal Local: cada líder tiene la suya y solo ve lo de su comité o su célula.
// Las da y las quita el pastor (o Nacional). El permiso lo controla la base, no esta pantalla.
import { FormEvent, useEffect, useState } from 'react'
import { KeyRound, MessageCircle, Trash2, UserPlus } from 'lucide-react'
import { NATIONAL_COMMITTEES } from '../../shared/catalog.mjs'
import { alertPhones, cloudEnabled, createLocalAccount, listLocalMembers, loginName, removeLocalMember, setMemberPassword, type LocalMember } from '../cloud'
import { suggestPassword } from '../passwords'
import '../components/phone-alerts.css'
import { normalizeText, plural, type State } from '../utils'
import { JUNTA, localCommitteeName } from './model'

const slug = (text = '') => normalizeText(text).replace(/congregacion|iglesia|celula|grupo de amistad|·.*$/g, '').trim().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '')
const committees = (NATIONAL_COMMITTEES as Array<{ key: string; name: string }>).filter(c => c.key !== 'nacional')

function lastSeen(iso: string | null) {
  if (!iso) return 'Todavía no entró'
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)
  return days < 1 ? 'Entró hoy' : `Entró hace ${plural(days, 'día', 'días')}`
}

export function LocalAccounts({ state, churchId, start = '' }: { state: State; churchId?: string; start?: string }) {
  const demo = !cloudEnabled()
  const churches = state.churches.filter(c => c.isPreachingPlace !== 'Sí' && (!churchId || c.id === churchId))
  const [church, setChurch] = useState(churchId || '')
  const [target, setTarget] = useState(start)
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState(suggestPassword)
  const [members, setMembers] = useState<LocalMember[]>([])
  const [phones, setPhones] = useState<Map<string, number> | null>(null)
  const [created, setCreated] = useState<{ user: string; password: string; space: string; name: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const cells = state.groups.filter(g => g.churchId === church && g.kind === 'Célula' && !['Inactivo', 'Archivado'].includes(g.status))
  const churchRow = state.churches.find(c => c.id === church)
  const spaceLabel = (m: Pick<LocalMember, 'kind' | 'committee_key' | 'group_id'>) =>
    m.kind === 'comite' ? `Comité de ${localCommitteeName(m.committee_key)}` : m.kind === 'junta' ? 'Junta Local'
      : m.kind === 'fotos' ? 'Fotos de células al Drive' : state.groups.find(g => g.id === m.group_id)?.name || 'Célula'

  const refresh = async () => {
    if (demo) return
    try { setMembers(await listLocalMembers()) } catch (e) { setError((e as Error).message) }
  }
  useEffect(() => { void refresh(); if (!demo) void alertPhones().then(setPhones) }, [])

  // Usuario sugerido: damas.maldonado, junta.maldonado, celula.centro.maldonado.
  useEffect(() => {
    if (!target) return
    const [kind, id] = target.split(':')
    if (kind === 'fotos') return setUsername('fotos.drive')
    const city = slug(churchRow?.city || churchRow?.name)
    const first = kind === 'celula' ? `celula.${slug(state.groups.find(g => g.id === id)?.name)}` : kind === JUNTA ? JUNTA : id === 'escuela_dominical' ? 'dominical' : id.replace('_', '.')
    setUsername([first, city].filter(Boolean).join('.'))
  }, [target, church])

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true)
    setError('')
    setDone('')
    try {
      if (demo) throw new Error('En la demostración no se crean cuentas de verdad.')
      await action()
      setDone(success)
      await refresh()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    const [kind, id = ''] = target.split(':')
    const member = { kind: kind as LocalMember['kind'], committee_key: kind === 'comite' ? id : null, group_id: kind === 'celula' ? id : null }
    const space = spaceLabel(member)
    void run(async () => {
      if (members.some(m => loginName(m.email) === username && spaceLabel(m) === space)) throw new Error('Ese usuario ya tiene acceso. Cambiale la contraseña o quitalo de la lista y volvé a crearlo.')
      await createLocalAccount({
        username, password, kind, churchId: kind === 'fotos' ? '' : church, committeeKey: member.committee_key || '', groupId: member.group_id || '',
        role: kind === JUNTA ? 'Secretaría' : 'Líder', displayName: name.trim()
      })
      setCreated({ user: username, password, space, name: name.trim() })
      setPassword(suggestPassword())
      setName('')
    }, `Cuenta creada: ${username}`)
  }

  const link = new URL('local/', location.href.split('#')[0]).href
  const shareText = (c: NonNullable<typeof created>) =>
    `Dios te bendiga, ${c.name.split(' ')[0]}. Esta es tu entrada al Portal Local (${c.space}):\n${link}\nUsuario: ${c.user}\nContraseña: ${c.password}\nEs solo tuya: no la compartas.`
  const shown = members.filter(m => (churchId ? m.church_id === churchId : !church || m.church_id === church || m.kind === 'fotos'))

  return (
    <div className="restore-box users-admin">
      <h3>Accesos al Portal Local</h3>
      <p>Una cuenta para cada líder. Cada uno ve solo lo suyo y queda anotado quién cargó cada cosa.</p>
      <form className="users-admin-form" onSubmit={submit}>
        {!churchId && (
          <label>
            <span>Congregación</span>
            <select value={church} onChange={e => { setChurch(e.target.value); setTarget('') }}>
              <option value="">Elegir…</option>
              {churches.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
        <label>
          <span>¿Qué va a cargar?</span>
          <select required value={target} onChange={e => setTarget(e.target.value)}>
            <option value="">Elegir…</option>
            {church && <optgroup label="Comités">{committees.map(c => <option key={c.key} value={`comite:${c.key}`}>{c.name}</option>)}</optgroup>}
            {church && cells.length > 0 && <optgroup label="Células">{cells.map(g => <option key={g.id} value={`celula:${g.id}`}>{g.name}</option>)}</optgroup>}
            {church && <optgroup label="Junta">{<option value={JUNTA}>Junta Local (secretaría)</option>}</optgroup>}
            {!churchId && <optgroup label="Programa del Drive"><option value="fotos">Fotos de células al Drive</option></optgroup>}
          </select>
        </label>
        <label><span>Nombre del hermano o hermana</span><input required value={name} onChange={e => setName(e.target.value)} placeholder="Ej. Ana Pérez" /></label>
        <label><span>Usuario</span><input required autoCapitalize="none" value={username} onChange={e => setUsername(e.target.value.trim().toLowerCase())} /></label>
        <label><span>Contraseña</span><input required minLength={8} autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} /></label>
        <button type="submit" className="primary-action" disabled={busy || !target}><UserPlus size={17} /> Dar acceso</button>
      </form>
      {created && (
        <div className="users-admin-created" role="status">
          <strong>{created.name} ya puede entrar: {created.space}</strong>
          <span>Usuario: <b>{created.user}</b> · Contraseña: <b>{created.password}</b></span>
          <a className="secondary-action whatsapp-action" href={`https://wa.me/?text=${encodeURIComponent(shareText(created))}`} target="_blank" rel="noreferrer">
            <MessageCircle size={16} /> Mandárselo por WhatsApp
          </a>
        </div>
      )}
      {error && <p role="alert" className="crm-error">{error}</p>}
      {done && !created && <p role="status" className="crm-success">{done}</p>}
      <ul className="users-admin-list">
        {shown.map(m => (
          <li key={m.id}>
            <div>
              <strong>{m.display_name || loginName(m.email)}</strong>
              <small>{spaceLabel(m)}{!churchId && m.church_id ? ` · ${state.churches.find(c => c.id === m.church_id)?.name || ''}` : ''} · {loginName(m.email)}</small>
              <small>{lastSeen(m.last_seen)}</small>
              {phones && m.kind !== 'fotos' && <small className={`alert-badge${phones.get(m.id) ? ' on' : ''}`}>{phones.get(m.id) ? 'Avisos activados' : 'Sin avisos en el celular'}</small>}
            </div>
            <div className="users-admin-actions">
              <button type="button" className="secondary-action compact-btn" disabled={busy} aria-label={`Nueva contraseña para ${m.display_name || loginName(m.email)}`}
                onClick={() => {
                  const next = window.prompt(`Contraseña nueva para ${m.display_name || loginName(m.email)}. El celular que tenía queda afuera.`, suggestPassword())
                  if (next) void run(() => setMemberPassword(m.email, next), `Contraseña cambiada. La nueva es ${next}`)
                }}><KeyRound size={15} /> Contraseña</button>
              <button type="button" className="secondary-action compact-btn" disabled={busy} aria-label={`Quitar el acceso de ${m.display_name || loginName(m.email)}`}
                onClick={() => {
                  if (window.confirm(`¿Quitarle el acceso a ${m.display_name || loginName(m.email)}? Lo que ya cargó no se borra.`)) void run(() => removeLocalMember(m.id), 'Acceso quitado. Lo que cargó sigue guardado.')
                }}><Trash2 size={15} /> Quitar</button>
            </div>
          </li>
        ))}
        {!shown.length && !error && <li className="users-admin-empty">Todavía no le diste acceso a nadie.</li>}
      </ul>
    </div>
  )
}
