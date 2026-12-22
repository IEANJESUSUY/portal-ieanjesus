// Piezas de las pantallas simples del Portal Local (las usa también el pastor para corregir).
import { useState, type ReactNode } from 'react'
import { ArrowLeft, Camera, CheckCircle2, X } from 'lucide-react'
import { compressFor, today, WEEKDAYS } from '../utils'
import { MONTHS } from './model'

export function longDate(iso: string) {
  const date = new Date(`${iso}T12:00:00`)
  return `${WEEKDAYS[date.getDay()].toLowerCase()} ${date.getDate()} de ${MONTHS[date.getMonth()]}`
}
export function shiftDays(iso: string, days: number) {
  const date = new Date(`${iso}T12:00:00`)
  date.setDate(date.getDate() + days)
  return date.toLocaleDateString('sv-SE')
}
// Acepta "1500", "1.500", "1500,50" o "1.500,50".
export function parseAmount(value: string) {
  let cleaned = value.replace(/[$\s]/g, '')
  if (cleaned.includes(',')) cleaned = cleaned.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) cleaned = cleaned.replace(/\./g, '')
  const amount = Number(cleaned)
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : 0
}

export function FlowHeader({ title, step, onBack }: { title: string; step?: string; onBack: () => void }) {
  return (
    <header className="qm-flow-header">
      <button type="button" className="qm-back" onClick={onBack}><ArrowLeft size={20} /> Volver</button>
      <div>
        {step && <span>{step}</span>}
        <h2>{title}</h2>
      </div>
    </header>
  )
}

export function Done({ title, detail, children }: { title: string; detail: string; children: ReactNode }) {
  return (
    <section className="qm qm-done" role="status">
      <span className="qm-done-icon"><CheckCircle2 size={56} /></span>
      <h2>{title}</h2>
      <p>{detail}</p>
      <div className="qm-done-actions">{children}</div>
    </section>
  )
}

// "¿Cuándo fue?": Hoy, Ayer u otro día.
export function WhenField({ value, onChange, question = '¿Cuándo fue?' }: { value: string; onChange: (date: string) => void; question?: string }) {
  const yesterday = shiftDays(today(), -1)
  const [other, setOther] = useState(value !== today() && value !== yesterday)
  return (
    <div className="lp-when" role="group" aria-label={question}>
      <span className="qm-field-label">{question}</span>
      <div className="lp-segment">
        <button type="button" aria-pressed={!other && value === today()} onClick={() => { setOther(false); onChange(today()) }}>Hoy</button>
        <button type="button" aria-pressed={!other && value === yesterday} onClick={() => { setOther(false); onChange(yesterday) }}>Ayer</button>
        <button type="button" aria-pressed={other} onClick={() => setOther(true)}>Otro día</button>
      </div>
      {other && <input type="date" aria-label="Fecha" max={today()} value={value} onChange={e => { if (e.target.value) onChange(e.target.value) }} />}
      {!other && <small className="lp-when-date">{longDate(value).replace(/^./, c => c.toUpperCase())}</small>}
    </div>
  )
}

export function ChipField({ label, options, value, onChange }: { label: string; options: readonly string[]; value: string; onChange: (value: string) => void }) {
  return (
    <div role="group" aria-label={label}>
      <span className="qm-field-label">{label}</span>
      <div className="lp-chips">
        {options.map(option => (
          <button key={option} type="button" className={`qm-chip${value === option ? ' active' : ''}`} aria-pressed={value === option} onClick={() => onChange(option)}>{option}</button>
        ))}
      </div>
    </div>
  )
}

export function PhotosField({ photos, onChange, max, label = 'Agregar fotos (opcional)', onError }: {
  photos: string[]; onChange: (photos: string[]) => void; max: number; label?: string; onError: (message: string) => void
}) {
  const [busy, setBusy] = useState(false)
  async function add(files: FileList | null) {
    if (!files?.length) return
    setBusy(true)
    const next = [...photos]
    // Se achican en el celular antes de subir: menos datos y menos lugar.
    for (const file of Array.from(files).slice(0, max - photos.length)) {
      try { next.push(await compressFor('activity', file)) } catch (e) { onError((e as Error).message) }
    }
    onChange(next)
    setBusy(false)
  }
  return (
    <div className="lp-photos">
      {photos.length > 0 && (
        <div className="qm-request-photos">
          {photos.map((photo, i) => (
            <figure key={photo.slice(-40) + i}>
              <img src={photo} alt={`Foto ${i + 1}`} />
              <button type="button" aria-label={`Quitar foto ${i + 1}`} onClick={() => onChange(photos.filter((_, j) => j !== i))}><X size={16} /></button>
            </figure>
          ))}
        </div>
      )}
      {photos.length < max && (
        <label className="qm-photo">
          <Camera size={20} />
          <span>{busy ? 'Preparando la foto…' : photos.length ? `Agregar otra (hasta ${max})` : label}</span>
          <input type="file" accept="image/*" multiple={max > 1} disabled={busy} onChange={e => { void add(e.target.files); e.target.value = '' }} />
        </label>
      )}
    </div>
  )
}

export function Counter({ label, value, onChange, hint }: { label: string; value: number; onChange: (value: number) => void; hint?: string }) {
  return (
    <div className="lp-counter">
      <span>{label}{hint && <small>{hint}</small>}</span>
      <button type="button" aria-label={`Menos: ${label}`} onClick={() => onChange(Math.max(0, value - 1))}>−</button>
      <input inputMode="numeric" aria-label={label} value={String(value)} onFocus={e => e.target.select()} onChange={e => onChange(Math.min(9999, Number(e.target.value.replace(/\D/g, '')) || 0))} />
      <button type="button" aria-label={`Más: ${label}`} onClick={() => onChange(value + 1)}>+</button>
    </div>
  )
}
