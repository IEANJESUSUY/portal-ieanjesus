// En Células del Portal Nacional: lo que contó cada líder en sus informes, con fotos. El pastor lo puede corregir.
import { useState } from 'react'
import { money, plural, type Row, type State } from '../utils'
import { CellForm, type SaveRecord } from './forms'
import { longDate } from './pieces'

const total = (r: Row) => Number(r.adults || 0) + Number(r.children || 0) + Number(r.visitors || 0)

export function CellNews({ state, reports, save }: { state: State; reports: Row[]; save: SaveRecord }) {
  const [openId, setOpenId] = useState('')
  const [all, setAll] = useState(false)
  const sorted = [...reports].sort((a, b) => String(b.meetingDate || b.weekStart).localeCompare(String(a.meetingDate || a.weekStart)))
  const open = sorted.find(r => r.id === openId)
  if (!sorted.length) return null
  if (open) {
    const group = state.groups.find(g => g.id === open.groupId) || { id: open.groupId, name: open.name }
    return <div className="cc-narrow"><CellForm churchId={open.churchId} group={group} leader={open.leader || ''} row={open} save={save} onExit={() => setOpenId('')} /></div>
  }
  return (
    <section className="lp-section cc-news">
      <h3>Informes, fotos y novedades</h3>
      <ul className="lp-list cc-columns">
        {sorted.slice(0, all ? 500 : 9).map(r => {
          const drive: string[] = r.drivePhotos || []
          const by = r.loadedBy || r.leader
          return (
            <li key={r.id}>
              <button type="button" className="lp-item" onClick={() => setOpenId(r.id)}>
                <span className="lp-item-date"><b>{total(r)}</b><small>personas</small></span>
                <span className="lp-item-copy">
                  <strong>{state.groups.find(g => g.id === r.groupId)?.name || r.name}</strong>
                  <small>{longDate(r.meetingDate || r.weekStart)} · ofrenda {money(Number(r.offering || 0))}</small>
                  {r.notes && <small>{r.notes}</small>}
                  {by && <small>Cargó {by}</small>}
                </span>
                {r.photos?.[0] && <img src={r.photos[0]} alt="" loading="lazy" />}
              </button>
              {drive.length > 0 && <a className="cc-drive" href={drive[0]} target="_blank" rel="noreferrer">Ver {plural(drive.length, 'foto', 'fotos')} en el Drive</a>}
            </li>
          )
        })}
      </ul>
      {sorted.length > 9 && !all && <button type="button" className="secondary-action" onClick={() => setAll(true)}>Ver todos ({sorted.length})</button>}
    </section>
  )
}
