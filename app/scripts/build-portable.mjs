// Archivo único para abrir con doble clic (sin internet ni servidor). Guarda en este navegador.
import { writeFileSync } from 'node:fs'
import { buildSingleHtml, root } from './build-single.mjs'

writeFileSync(`${root}index.html`, await buildSingleHtml())
writeFileSync(`${root}local.html`, await buildSingleHtml({ entry: 'src/local/main.tsx', title: 'Portal Local' }))
console.log('Listo: app/index.html (Portal Nacional) y app/local.html (Portal Local) se pueden abrir con doble clic sin servidor.')
