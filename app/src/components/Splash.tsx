// Pantalla de entrada del Portal.
// La primera vez del día: aparece el logo de la iglesia, después se dibuja el celular con Uruguay,
// el nombre del Portal y una rayita de carga (≈3,4 s). Las demás veces: solo el logo del Portal
// un instante, como cualquier aplicación. Tocar la pantalla la saltea.
import { useEffect, useMemo } from 'react'

// Mapa de Uruguay en puntitos (sacado del mapa de diseno/uruguay.json, de a bloques de 3).
const URUGUAY = [
  '....#.............', '..####............', '..#####...........', '..######..........', '..#########.......',
  '.###########......', '.#############....', '.#############....', '.###############..', '.################.',
  '#################.', '.#################', '.################.', '#################.', '#################.',
  '#################.', '#################.', '.###############..', '..##############..', '.....#########....',
  '.......#...##.....'
]

const DAY_KEY = 'pn_intro_dia'
const today = () => new Date().toISOString().slice(0, 10)

export function splashMode(): 'full' | 'quick' {
  try {
    return localStorage.getItem(DAY_KEY) === today() ? 'quick' : 'full'
  } catch {
    return 'quick'
  }
}

export const SPLASH_MS = { full: 3500, quick: 650 }

export function Splash({ mode, onDone }: { mode: 'full' | 'quick'; onDone: () => void }) {
  useEffect(() => {
    try { localStorage.setItem(DAY_KEY, today()) } catch {}
    const timer = window.setTimeout(onDone, SPLASH_MS[mode])
    return () => window.clearTimeout(timer)
  }, [mode, onDone])

  const dots = useMemo(() => {
    const cell = 70 / URUGUAY[0].length, h = cell * URUGUAY.length
    const ox = 58 - 35, oy = 90 - h / 2
    return URUGUAY.flatMap((row, y) => [...row].map((c, x) => c === '#'
      ? <rect key={`${x}-${y}`} x={ox + x * cell} y={oy + y * cell} width={cell * 0.78} height={cell * 0.78} rx={cell * 0.15} />
      : null))
  }, [])

  return (
    <div className={`splash splash-${mode}`} role="status" aria-label="Cargando Portal Nacional">
      {mode === 'full' && (
        <div className="splash-church">
          <img src="./logo-iglesia.png" alt="Iglesia Evangélica Apostólica del Nombre de Jesús" />
        </div>
      )}
      <div className="splash-portal">
        <svg className="splash-mark" viewBox="0 0 116 180" aria-hidden="true">
          <rect className="splash-frame" x="1.6" y="1.6" width="112.8" height="176.8" rx="26" />
          <rect className="splash-island" x="44" y="11" width="28" height="7" rx="3.5" />
          <g className="splash-map">{dots}</g>
        </svg>
        <strong>Portal Nacional</strong>
        <small>IEANJESÚS URUGUAY</small>
      </div>
      <div className="splash-loader" aria-hidden="true"><i /></div>
      <button type="button" className="splash-skip" onClick={onDone} aria-label="Omitir presentación" />
    </div>
  )
}
