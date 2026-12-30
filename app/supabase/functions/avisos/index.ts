// Función "avisos" de Supabase (Edge Functions): manda los avisos a los celulares.
// Se pega completa en Supabase → Edge Functions, con "Verify JWT" apagado: acá abajo se controla quién llama.
// No tiene claves escritas: se crean solas la primera vez y quedan guardadas en la base (push_config).
//   · { accion: 'clave' }              → la clave pública, para que el celular active los avisos.
//   · { accion: 'probar', endpoint }   → un aviso de prueba, solo al celular de quien lo pide.
//   · encabezado x-avisos-llave        → el reloj de la base: manda lo que corresponde a esta hora.
// Cifrado de los avisos: RFC 8291 y RFC 8292, con lo que ya trae el navegador (sin librerías).

type Celular = { endpoint: string; p256dh: string; auth: string }
type Claves = { publica: string; privada: string; llave: string }
type Mensaje = { titulo: string; cuerpo: string; ruta?: string; clave?: string; segundos?: number }

const env = (name: string): string => (globalThis as any).Deno?.env.get(name) || ''
const utf8 = new TextEncoder()
export const b64 = (data: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(data as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export const unb64 = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

async function hkdf(salt: Uint8Array, key: Uint8Array, info: Uint8Array, bytes: number) {
  const base = await crypto.subtle.importKey('raw', key as BufferSource, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource }, base, bytes * 8))
}

// Cifra el mensaje para que solo lo pueda abrir ese celular (ni Google ni Apple ven el texto).
export async function cifrar(texto: string, celular: Pick<Celular, 'p256dh' | 'auth'>, fijo?: { par: CryptoKeyPair; salt: Uint8Array }) {
  const suya = unb64(celular.p256dh)
  const par = fijo?.par || await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair
  const salt = fijo?.salt || crypto.getRandomValues(new Uint8Array(16))
  const mia = new Uint8Array(await crypto.subtle.exportKey('raw', par.publicKey))
  const otra = await crypto.subtle.importKey('raw', suya as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const secreto = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: otra }, par.privateKey, 256))
  const ikm = await hkdf(unb64(celular.auth), secreto, join(utf8.encode('WebPush: info\0'), suya, mia), 32)
  const cek = await hkdf(salt, ikm, utf8.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, utf8.encode('Content-Encoding: nonce\0'), 12)
  const aes = await crypto.subtle.importKey('raw', cek as BufferSource, 'AES-GCM', false, ['encrypt'])
  const cuerpo = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, aes, join(utf8.encode(texto), new Uint8Array([2])) as BufferSource))
  return join(salt, new Uint8Array([0, 0, 16, 0, mia.length]), mia, cuerpo)
}

// Firma que le dice a Google, Apple, etc. que el aviso lo manda el Portal.
export async function firmar(endpoint: string, claves: Pick<Claves, 'publica' | 'privada'>, contacto: string) {
  const parte = (value: unknown) => b64(utf8.encode(JSON.stringify(value)))
  const datos = `${parte({ typ: 'JWT', alg: 'ES256' })}.${parte({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contacto })}`
  const key = await crypto.subtle.importKey('jwk', JSON.parse(claves.privada), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const firma = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8.encode(datos))
  return `vapid t=${datos}.${b64(firma)}, k=${claves.publica}`
}

// Devuelve 'ok', 'muerta' (ese celular ya no recibe) o el error.
async function mandar(celular: Celular, mensaje: Mensaje, claves: Claves): Promise<string> {
  const body = await cifrar(JSON.stringify({ title: mensaje.titulo, body: mensaje.cuerpo, to: mensaje.ruta || '/', tag: mensaje.clave }), celular)
  for (let intento = 0; ; intento++) {
    let status = 0
    try {
      const response = await fetch(celular.endpoint, {
        method: 'POST',
        headers: { Authorization: await firmar(celular.endpoint, claves, env('SUPABASE_URL')), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(mensaje.segundos || 3600), Urgency: 'high' },
        body
      })
      await response.body?.cancel()
      status = response.status
      if (response.ok) return 'ok'
      if (status === 404 || status === 410) return 'muerta'
    } catch { /* sin respuesta: se prueba una vez más */ }
    if (intento || (status >= 400 && status < 500 && status !== 429)) return `error ${status}`
    await new Promise(done => setTimeout(done, 1500))
  }
}

// Llama a una función de la base: como el servidor o, si viene "sesion", como esa persona.
async function rpc(nombre: string, datos: unknown, sesion = '') {
  const nuevas = env('SUPABASE_SECRET_KEYS')
  const secreta = (nuevas && JSON.parse(nuevas).default) || env('SUPABASE_SERVICE_ROLE_KEY')
  const autorizacion = sesion || (secreta.startsWith('sb_') ? '' : `Bearer ${secreta}`)
  const response = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${nombre}`, {
    method: 'POST',
    headers: { apikey: secreta, 'Content-Type': 'application/json', ...(autorizacion ? { Authorization: autorizacion } : {}) },
    body: JSON.stringify(datos)
  })
  const result = await response.json().catch(() => null)
  if (!response.ok) throw new Error(result?.message || 'La base no responde.')
  return result
}

let guardadas: Promise<Claves> | null = null
function misClaves(): Promise<Claves> {
  guardadas ||= (async () => {
    const par = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair
    // Si ya había claves, la base devuelve las de siempre y estas se descartan.
    return rpc('push_claves', {
      p_url: env('SUPABASE_URL'),
      p_public: b64(await crypto.subtle.exportKey('raw', par.publicKey)),
      p_private: JSON.stringify(await crypto.subtle.exportKey('jwk', par.privateKey))
    })
  })().catch(e => { guardadas = null; throw e })
  return guardadas
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

export async function atender(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json({ message: 'No permitido.' }, 405)
  try {
    const claves = await misClaves()
    const llave = req.headers.get('x-avisos-llave')
    if (llave) {
      if (llave !== claves.llave) return json({ message: 'Llave no válida.' }, 401)
      const avisos: Array<Mensaje & { celulares: Celular[] | null }> = await rpc('avisos_tomar', {})
      const envios = avisos.flatMap(aviso => (aviso.celulares || []).map(celular => ({ aviso, celular })))
      const muertas: string[] = []
      const cuenta: Record<string, number> = {}
      for (let i = 0; i < envios.length; i += 20) {
        await Promise.all(envios.slice(i, i + 20).map(async ({ aviso, celular }) => {
          const resultado = await mandar(celular, aviso, claves).catch(() => 'error al cifrar')
          cuenta[resultado] = (cuenta[resultado] || 0) + 1
          if (resultado === 'muerta') muertas.push(celular.endpoint)
        }))
      }
      if (muertas.length) await rpc('push_muertas', { p_endpoints: muertas })
      console.log('Avisos:', JSON.stringify(cuenta)) // solo cantidades, sin nombres
      return json(cuenta)
    }
    const { accion, endpoint } = await req.json().catch(() => ({}))
    if (accion === 'clave') return json({ clave: claves.publica })
    if (accion === 'probar') {
      const sesion = req.headers.get('authorization') || ''
      if (!sesion) return json({ message: 'Entrá al Portal para probar.' }, 401)
      const celular: Celular = await rpc('push_probar', { p_endpoint: String(endpoint || '') }, sesion)
      const resultado = await mandar(celular, { titulo: 'Los avisos ya funcionan', cuerpo: 'Así te van a llegar los recordatorios. ¡Dios te bendiga!' }, claves)
      if (resultado === 'muerta') await rpc('push_muertas', { p_endpoints: [celular.endpoint] })
      return resultado === 'ok' ? json({ ok: true }) : json({ message: resultado === 'muerta' ? 'Este celular dejó de recibir avisos. Apagalos y volvé a activarlos.' : `El aviso no salió (${resultado}). Probá en un rato.` }, 502)
    }
    return json({ message: 'Pedido no válido.' }, 400)
  } catch (e) {
    return json({ message: (e as Error).message }, 400)
  }
}

if ((globalThis as any).Deno) (globalThis as any).Deno.serve(atender)
