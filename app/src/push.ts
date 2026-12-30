// Avisos que llegan con el Portal cerrado. El celular se anota en el servicio de avisos de Google o Apple y
// le da esa dirección a la base; la base decide cuándo mandar (supabase/schema.sql, 6c) y la función
// "avisos" lo manda. Cada página (Portal Nacional y Portal Local) se anota por separado.
import { callAvisos, cloudEnabled, onSignOut, pushOffWith, rpc } from './cloud'

export type Door = 'nacional' | 'local'
export type PushState = 'on' | 'off' | 'blocked' | 'install' | 'unsupported'

const flag = (door: Door) => `pn_push_${door}`
const store = (key: string, value: string | null) => { try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value) } catch { /* sin almacenamiento */ } }
const saved = (key: string) => { try { return localStorage.getItem(key) } catch { return null } }

export const isIphone = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const installed = () => Boolean(window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone)
const device = () => (isIphone() ? 'iPhone' : /android/i.test(navigator.userAgent) ? 'Android' : 'Computadora')

const bytes = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
const sameKey = (current: ArrayBuffer | null | undefined, key: Uint8Array) => !current || (current.byteLength === key.length && new Uint8Array(current).every((b, i) => b === key[i]))

async function subscription() {
  const registration = await navigator.serviceWorker.getRegistration()
  return (await registration?.pushManager?.getSubscription()) || null
}

export async function pushState(door: Door): Promise<PushState> {
  if (!cloudEnabled()) return 'unsupported'
  // En iPhone los avisos solo existen en la aplicación instalada con "Agregar a inicio".
  if (isIphone() && !installed()) return 'install'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  return Notification.permission === 'granted' && saved(flag(door)) === '1' && (await subscription()) ? 'on' : 'off'
}

async function register(door: Door, sub: PushSubscription) {
  const { endpoint, keys } = sub.toJSON()
  await rpc('push_on', { p_door: door, p_endpoint: endpoint, p_p256dh: keys?.p256dh, p_auth: keys?.auth, p_device: device() })
  store(flag(door), '1')
}

export async function turnOn(door: Door) {
  // El permiso va primero: iPhone solo lo pide si es lo inmediato después de tocar el botón.
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('Falta darle permiso al Portal para mandar avisos.')
  const { clave } = await callAvisos({ accion: 'clave' })
  const key = bytes(clave)
  const registration = await Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, fail) => setTimeout(() => fail(new Error('Cerrá el Portal, abrilo de nuevo y probá otra vez.')), 10_000))])
  let sub = await registration.pushManager.getSubscription()
  if (sub && !sameKey(sub.options?.applicationServerKey, key)) { await sub.unsubscribe(); sub = null }
  sub ||= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }).catch(() => { throw new Error('Este celular no pudo activar los avisos. Probá con Chrome o, en iPhone, con Safari.') })
  try {
    await register(door, sub)
  } catch (e) {
    await sub.unsubscribe().catch(() => undefined)
    throw e
  }
}

export async function turnOff(door: Door, access?: string) {
  store(flag(door), null)
  const sub = 'serviceWorker' in navigator ? await subscription() : null
  if (!sub) return
  const gone = sub.unsubscribe().catch(() => false)
  await (access ? pushOffWith(access, sub.endpoint) : rpc('push_off', { p_endpoint: sub.endpoint })).catch(() => undefined)
  await gone
}

export async function tryPush() {
  const sub = await subscription()
  if (!sub) throw new Error('Este celular no tiene los avisos activados.')
  await callAvisos({ accion: 'probar', endpoint: sub.endpoint })
}

// Al abrir el Portal se confirma la dirección (Google y Apple a veces la cambian solos), una vez por día.
// Al cerrar sesión se apagan: en un celular compartido no le llegan a otra persona.
export function keepPush(door: Door) {
  onSignOut(access => turnOff(door, access))
  const today = new Date().toDateString()
  const key = `${flag(door)}_dia`
  if (saved(flag(door)) !== '1' || saved(key) === today) return
  void pushState(door).then(async state => {
    if (state !== 'on') return
    const sub = await subscription()
    if (sub) { await register(door, sub); store(key, today) }
  }).catch(() => undefined)
}
