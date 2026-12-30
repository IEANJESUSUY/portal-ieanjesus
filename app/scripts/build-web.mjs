// Versión para publicar en internet (GitHub Pages u otro hosting) e instalar como aplicación.
// Toma la base central de las variables VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY
// (archivo .env o secretos de GitHub). Sin ellas, la versión web guarda en cada dispositivo.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { buildSingleHtml, root } from './build-single.mjs'

// PORTAL_OUT permite compilar en otra carpeta (lo usan las pruebas automáticas).
const out = process.env.PORTAL_OUT || `${root}dist-web`
// Reglas de seguridad del navegador: el Portal solo puede conectarse con su base (Supabase) y con
// Google (fuentes y hojas de respuestas). Si alguien lograra meter código, no podría mandar datos a otro lado.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://*.supabase.co",
  "connect-src 'self' data: blob: https://*.supabase.co https://docs.google.com https://*.googleusercontent.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-src 'none'"
].join('; ')
const headFor = (name, description) => [
  `<meta http-equiv="Content-Security-Policy" content="${csp}">`,
  '<meta name="referrer" content="strict-origin-when-cross-origin">',
  // No aparece en Google ni en otros buscadores: solo entra quien tiene el enlace.
  '<meta name="robots" content="noindex, nofollow, noarchive">',
  '<link rel="manifest" href="manifest.webmanifest">',
  '<meta name="theme-color" content="#F2F3F6">',
  `<meta name="description" content="${description}">`,
  '<link rel="icon" href="favicon.svg" type="image/svg+xml">',
  '<link rel="apple-touch-icon" href="icon-192.png">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="mobile-web-app-capable" content="yes">',
  `<meta name="apple-mobile-web-app-title" content="${name}">`,
  '<meta name="apple-mobile-web-app-status-bar-style" content="default">'
].join('')

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
cpSync(`${root}public`, out, { recursive: true })
const nationalHead = headFor('Portal IEANJESÚS', 'Portal Nacional de IEANJESÚS Uruguay: personas, cultos, dinero, informes y comités.')
writeFileSync(`${out}/index.html`, await buildSingleHtml({ inlineLogo: false, head: nationalHead }))

// Portal Local: la página de los líderes, en su propia dirección (…/local/) y con su propio ícono.
mkdirSync(`${out}/local`)
for (const file of ['favicon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'logo-iglesia.png', 'badge-96.png']) cpSync(`${root}public/${file}`, `${out}/local/${file}`)
const manifest = JSON.parse(readFileSync(`${root}public/manifest.webmanifest`, 'utf8'))
writeFileSync(`${out}/local/manifest.webmanifest`, JSON.stringify({
  ...manifest, name: 'Portal Local IEANJESÚS', short_name: 'Portal Local', description: 'Comités, células y junta de cada congregación.'
}, null, 2))
writeFileSync(`${out}/local/sw.js`, readFileSync(`${root}public/sw.js`, 'utf8')
  .replace(/'portal-nacional-v/, "'portal-local-v").replace("'./logo-portal-nacional.png', ", ''))
writeFileSync(`${out}/local/index.html`, await buildSingleHtml({
  inlineLogo: false, head: headFor('Portal Local', 'Portal Local de IEANJESÚS Uruguay: comités, células y junta de cada congregación.'),
  entry: 'src/local/main.tsx', title: 'Portal Local'
}))
// GitHub Pages no debe procesar los archivos con Jekyll.
writeFileSync(`${out}/.nojekyll`, '')
writeFileSync(`${out}/robots.txt`, 'User-agent: *\nDisallow: /\n')
const cloud = process.env.VITE_SUPABASE_URL ? 'conectada a la base central' : 'sin base central (guarda en cada dispositivo)'
console.log(`Listo: ${process.env.PORTAL_OUT ? out : 'app/dist-web/'} para publicar · ${cloud}.`)
