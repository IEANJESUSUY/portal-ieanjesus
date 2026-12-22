import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { useLocalDoor } from '../cloud'
import LocalApp from './LocalApp'
import '../styles.css'
import '../workspace.css'
import '../official-polish.css'
import '../quick-mode.css'
import '../mobile-readable.css'
import '../motion.css'
import '../diseno-2027.css'
import './local.css'

useLocalDoor()

if ('serviceWorker' in navigator && document.querySelector('link[rel="manifest"]') && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => undefined) })
}

createRoot(document.getElementById('root')!).render(<StrictMode><LocalApp /></StrictMode>)
