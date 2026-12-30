// Rubros de dinero de una congregación. Los gastos fijos (servicios) se controlan mes a mes.
import { normalizeText, type Row } from './utils'

export type MoneyItem = { label: string; category: string; fixed?: boolean; hint?: string; match?: RegExp; custom?: boolean }

export const EXPENSE_ITEMS: MoneyItem[] = [
  { label: 'Luz', category: 'Gasto', fixed: true, hint: 'UTE', match: /\b(luz|ute|electric)/ },
  { label: 'Agua', category: 'Gasto', fixed: true, hint: 'OSE', match: /\b(agua|ose)\b/ },
  { label: 'Internet', category: 'Gasto', fixed: true, hint: 'Antel, Claro…', match: /internet|wifi|fibra/ },
  { label: 'Teléfono', category: 'Gasto', fixed: true, hint: 'Celular de la iglesia', match: /telefono|celular|recarga/ },
  { label: 'Gas', category: 'Gasto', fixed: true, hint: 'Supergás, garrafa', match: /\bgas\b|supergas|garrafa/ },
  { label: 'Alquiler', category: 'Gasto', fixed: true, hint: 'Del local', match: /alquiler|arrendamiento/ },
  { label: 'Limpieza y materiales', category: 'Gasto', match: /limpieza|material|insumo/ },
  { label: 'Mantenimiento', category: 'Gasto', match: /mantenimiento|arreglo|reparacion|pintura|obra/ },
  { label: 'Ayuda social', category: 'Gasto', match: /ayuda|canasta|social|donacion entregada/ },
  { label: 'Actividades y eventos', category: 'Gasto', match: /evento|actividad|campamento|retiro|convencion/ },
  { label: 'Transporte', category: 'Gasto', match: /transporte|nafta|combustible|pasaje|omnibus/ },
  { label: 'Otro gasto', category: 'Gasto', custom: true }
]

export const INCOME_ITEMS: MoneyItem[] = [
  { label: 'Diezmos', category: 'Diezmo' },
  { label: 'Ofrenda', category: 'Ofrenda' },
  { label: 'Donación', category: 'Donación' },
  { label: 'Otra entrada', category: 'Otro', custom: true }
]

export const FIXED_EXPENSES = EXPENSE_ITEMS.filter(item => item.fixed)

// Rubro de un gasto: el elegido al anotarlo o, en movimientos viejos, el que se deduce de la descripción.
export function expenseItemOf(row: Row) {
  if (row.direction !== 'Egreso') return ''
  const chosen = EXPENSE_ITEMS.find(item => item.label === row.subCategory)
  if (chosen) return chosen.label
  const text = normalizeText([row.name, row.description, row.subCategory].filter(Boolean).join(' '))
  return EXPENSE_ITEMS.find(item => item.match?.test(text))?.label || 'Otro gasto'
}

// Próximo vencimiento de un servicio (contando hoy) y si ya se anotó el pago. La misma cuenta la hace la
// base para los avisos (avisos_servicios en schema.sql): vale un gasto de los 20 días antes de vencer.
export const BILL_EVERY: Record<string, number> = { 'Cada mes': 1, 'Cada 2 meses': 2, 'Cada 3 meses': 3, 'Cada 6 meses': 6, 'Una vez por año': 12 }
export function billStatus(bill: Row, expenses: Row[], now: string) {
  const [y, m, d] = String(bill.nextDue).split('-').map(Number)
  const step = BILL_EVERY[bill.every] || 1
  const iso = (date: Date) => date.toLocaleDateString('sv-SE')
  const dueAt = (k: number) => {
    const lastDay = new Date(y, m + k * step, 0).getDate()
    return iso(new Date(y, m - 1 + k * step, Math.min(d, lastDay), 12))
  }
  let k = 0
  while (dueAt(k) < now && k < 1200) k++
  const due = dueAt(k)
  const from = new Date(`${due}T12:00:00`)
  from.setDate(from.getDate() - 20)
  const paid = expenses.some(row => expenseItemOf(row) === bill.name && row.date >= iso(from) && row.date <= now)
  return { due, paid, days: Math.round((Date.parse(`${due}T12:00:00`) - Date.parse(`${now}T12:00:00`)) / 86_400_000) }
}

export const isFixedExpense = (row: Row) => FIXED_EXPENSES.some(item => item.label === expenseItemOf(row))
