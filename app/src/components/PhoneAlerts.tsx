// Activar, probar y apagar los avisos de este celular, con una guía corta para Android y iPhone.
import { useEffect, useState } from 'react'
import { BellRing, CheckCircle2 } from 'lucide-react'
import { isIphone, keepPush, pushState, tryPush, turnOff, turnOn, type Door, type PushState } from '../push'
import './phone-alerts.css'

export function PhoneAlerts({ door }: { door: Door }) {
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  useEffect(() => { void pushState(door).then(setState).catch(() => setState('unsupported')) }, [door])

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await action()
      setMessage(success)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setState(await pushState(door).catch(() => 'unsupported' as const))
      setBusy(false)
    }
  }

  if (!state) return null
  return (
    <div className="phone-alerts">
      <p className={`phone-alerts-status${state === 'on' ? ' on' : ''}`}>
        {state === 'on' ? <CheckCircle2 size={20} aria-hidden="true" /> : <BellRing size={20} aria-hidden="true" />}
        <span>{{
          on: 'Los avisos están activados en este celular.',
          off: 'Recibí los recordatorios aunque el Portal esté cerrado.',
          blocked: 'Los avisos del Portal están bloqueados en este celular. Mirá abajo cómo permitirlos.',
          install: 'En iPhone, primero hay que agregar el Portal al inicio. Mirá abajo cómo.',
          unsupported: 'Este navegador no permite avisos. Abrí el Portal con Chrome o, en iPhone, con Safari.'
        }[state]}</span>
      </p>
      {state === 'off' && (
        <button type="button" className="phone-alerts-main" disabled={busy} onClick={() => void run(() => turnOn(door), '¡Listo! Tocá «Probar aviso» para ver cómo llegan.')}>{busy ? 'Un momento…' : 'Activar avisos'}</button>
      )}
      {state === 'on' && (
        <div className="phone-alerts-actions">
          <button type="button" className="phone-alerts-main" disabled={busy} onClick={() => void run(tryPush, 'Enviado: te llega en unos segundos.')}>{busy ? 'Un momento…' : 'Probar aviso'}</button>
          <button type="button" className="phone-alerts-off" disabled={busy} onClick={() => void run(() => turnOff(door), 'Avisos apagados en este celular.')}>Apagar</button>
        </div>
      )}
      {message && <p className="phone-alerts-message" role="status">{message}</p>}
      {error && <p className="phone-alerts-message error" role="alert">{error}</p>}
      {state !== 'on' && <Guide open={state === 'install' || state === 'blocked'} blocked={state === 'blocked'} />}
    </div>
  )
}

function Guide({ open, blocked }: { open: boolean; blocked: boolean }) {
  const iphone = (
    <div key="iphone">
      <strong>iPhone</strong>
      {blocked ? <ol><li>Abrí Ajustes y tocá Notificaciones.</li><li>Buscá el Portal y activá «Permitir notificaciones».</li></ol> : (
        <ol><li>Abrí el Portal con Safari.</li><li>Tocá Compartir y después «Agregar a inicio».</li><li>Abrilo desde el ícono nuevo y entrá.</li><li>Tocá «Activar avisos» y después «Permitir».</li></ol>
      )}
      <small>Hace falta iOS 16.4 o más nuevo.</small>
    </div>
  )
  const android = (
    <div key="android">
      <strong>Android</strong>
      {blocked ? <ol><li>Dejá apretado el ícono del Portal y tocá la «i» de información.</li><li>Entrá a Notificaciones y activalas.</li></ol> : (
        <ol><li>Abrí el Portal con Chrome.</li><li>Tocá «Instalar» para que quede con su ícono.</li><li>Tocá «Activar avisos» y después «Permitir».</li></ol>
      )}
    </div>
  )
  return (
    <details className="phone-alerts-guide" open={open}>
      <summary>¿Cómo se activan?</summary>
      {isIphone() ? iphone : /android/i.test(navigator.userAgent) ? android : [android, iphone]}
    </details>
  )
}

// ¿Hay que invitar a activarlos? "Ahora no" esconde la invitación en este celular.
export function usePhoneAlertsPending(door: Door): [boolean, () => void] {
  const key = `pn_push_invite_${door}`
  const [pending, setPending] = useState(false)
  useEffect(() => {
    keepPush(door)
    const hidden = (() => { try { return localStorage.getItem(key) === '1' } catch { return false } })()
    if (!hidden) void pushState(door).then(state => setPending(state === 'off' || state === 'install')).catch(() => undefined)
  }, [door])
  return [pending, () => {
    setPending(false)
    try { localStorage.setItem(key, '1') } catch { /* sin almacenamiento */ }
  }]
}
