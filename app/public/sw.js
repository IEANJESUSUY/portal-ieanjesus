// Permite abrir el Portal instalado aunque no haya señal: guarda la última versión de la página.
// Los datos de la base central no se guardan acá (siempre se piden en vivo).
// El Portal Local tiene su propia copia de este archivo, con otro nombre de caché (scripts/build-web.mjs).
const CACHE = 'portal-nacional-v5'
const FAMILY = CACHE.replace(/\d+$/, '')
const SHELL = ['./', './index.html', './manifest.webmanifest', './logo-portal-nacional.png', './logo-iglesia.png', './icon-192.png', './icon-512.png', './favicon.svg']

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith(FAMILY) && key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  )
})

// Llega un aviso, aunque el Portal esté cerrado. Siempre se muestra algo: iPhone lo exige.
self.addEventListener('push', event => {
  let message = {}
  try { message = event.data?.json() || {} } catch { /* aviso sin texto */ }
  event.waitUntil(self.registration.showNotification(message.title || 'Tenés un aviso del Portal', {
    body: message.body || 'Abrí el Portal para verlo. Dios te bendiga.',
    icon: './icon-192.png',
    badge: './badge-96.png',
    lang: 'es-UY',
    tag: message.tag,
    data: { to: message.to || '/' }
  }))
})

// Al tocar una notificación se abre el Portal (o se trae al frente) en la pantalla del aviso.
self.addEventListener('notificationclick', event => {
  event.notification.close()
  const target = new URL(`./#${event.notification.data?.to || '/'}`, self.registration.scope).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      const open = list.find(client => client.url.startsWith(self.registration.scope))
      if (open) return open.focus().then(client => client.navigate?.(target))
      return self.clients.openWindow(target)
    })
  )
})

self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  // Cada página guarda solo lo suyo: el Portal Nacional no toca los archivos del Portal Local.
  if (FAMILY === 'portal-nacional-v' && url.pathname.startsWith(`${new URL(self.registration.scope).pathname}local/`)) return
  // Primero internet (para tener siempre la última versión); sin señal, la copia guardada.
  event.respondWith(
    fetch(request)
      .then(response => {
        if (response.ok) {
          const copy = response.clone()
          caches.open(CACHE).then(cache => cache.put(request, copy))
        }
        return response
      })
      .catch(() => caches.match(request).then(hit => hit || caches.match('./index.html')))
  )
})
