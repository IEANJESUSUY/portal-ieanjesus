// Botón «Dictar»: se toca, se habla y el texto se escribe solo en el cuadro. Pensado para quien no se lleva bien
// con el teclado. Usa el reconocimiento de voz del propio celular; si el navegador no lo tiene, el botón no aparece.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Mic } from 'lucide-react'
import './dictate.css'

const Recognition = (): (new () => any) | undefined => (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
const LANGS = ['es-UY', 'es-ES'] // el iPhone no siempre conoce el español de Uruguay
const clean = (text: string) => text.replace(/\s+/g, ' ').trim()

const PROBLEMS: Record<string, string> = {
  'not-allowed': 'El celular no dejó usar el micrófono. Tocá «Dictar» otra vez y elegí «Permitir». Si no pregunta, usá el micrófono del teclado.',
  'service-not-allowed': 'Este celular no deja dictar desde acá. Tocá el cuadro y usá el micrófono del teclado.',
  'audio-capture': 'No se encontró el micrófono de este aparato.',
  network: 'Para dictar hace falta internet. Probá cuando vuelva la señal.'
}

// Algunos Android repiten en cada resultado todo lo anterior: si el nuevo empieza igual, reemplaza en vez de sumar.
function heard(results: ArrayLike<ArrayLike<{ transcript: string }>>) {
  let text = ''
  for (const result of Array.from(results)) {
    const next = clean(result[0]?.transcript || '')
    text = next.toLowerCase().startsWith(text.toLowerCase()) ? next : `${text} ${next}`
  }
  return clean(text)
}
function join(before: string, said: string) {
  if (!said) return before
  const start = !before.trim() || /[.!?\n]\s*$/.test(before)
  return before + (before && !/\s$/.test(before) ? ' ' : '') + (start ? said[0].toUpperCase() + said.slice(1) : said)
}

// Un solo dictado a la vez en toda la pantalla.
let stopOther: (() => void) | null = null

export function Dictate({ value, onChange, max = 3500, label, side = false, children }: {
  value: string; onChange: (value: string) => void; max?: number; label: string; side?: boolean; children: ReactNode
}) {
  const [listening, setListening] = useState(false)
  const [problem, setProblem] = useState('')
  const current = useRef({ value, onChange })
  current.current = { value, onChange }
  const written = useRef(value)
  const session = useRef<{ stop: () => void } | null>(null)

  useEffect(() => () => session.current?.stop(), [])

  function start() {
    const Engine = Recognition()
    if (!Engine) return
    stopOther?.()
    setProblem('')
    written.current = current.current.value
    let engine: any
    let lang = 0
    let silent = 0
    let live = true
    const write = (text: string) => {
      written.current = text.slice(0, max)
      current.current.onChange(written.current)
    }
    const stop = () => {
      if (!live) return
      live = false
      session.current = null
      if (stopOther === stop) stopOther = null
      setListening(false)
      try { engine?.abort() } catch { /* ya estaba cerrado */ }
    }
    // El celular corta en cada pausa: se vuelve a abrir solo hasta que toque «Listo» o quede un rato en silencio.
    const listen = () => {
      const before = written.current
      let got = false
      let retry = false
      engine = new Engine()
      engine.lang = LANGS[lang]
      engine.interimResults = true
      engine.continuous = false
      engine.onresult = (event: any) => {
        if (!live) return
        const said = heard(event.results)
        if (!said) return
        got = true
        write(join(before, said))
      }
      engine.onerror = (event: any) => {
        if (!live || ['no-speech', 'aborted'].includes(event.error)) return
        if (event.error === 'language-not-supported' && lang < LANGS.length - 1) { lang++; retry = true; return }
        setProblem(PROBLEMS[event.error] || 'No se pudo dictar. Probá otra vez o usá el micrófono del teclado.')
        stop()
      }
      engine.onend = () => {
        if (!live) return
        silent = got || retry ? 0 : silent + 1
        if (silent >= 2 || written.current.length >= max) return stop()
        try { listen() } catch { stop() }
      }
      engine.start()
    }
    session.current = { stop }
    stopOther = stop
    setListening(true)
    try { listen() } catch { setProblem(PROBLEMS['service-not-allowed']); stop() }
  }

  if (!Recognition()) return <>{children}</>
  return (
    // Si corrige con el teclado mientras escucha, manda lo que escribió a mano: deja de escuchar.
    <div className={`dictate${side ? ' side' : ''}${listening ? ' on' : ''}`} onInput={() => session.current?.stop()}>
      {children}
      <button type="button" className="dictate-button" aria-label={listening ? `Listo, terminar de dictar: ${label}` : `Dictar: ${label}`}
        onClick={() => (listening ? session.current?.stop() : start())}>
        {listening ? <Check size={20} /> : <Mic size={20} />} {listening ? 'Listo' : 'Dictar'}
      </button>
      <p className="dictate-status" role="status">{listening ? 'Te escucho… Hablá normal y al terminar tocá «Listo».' : problem}</p>
    </div>
  )
}
