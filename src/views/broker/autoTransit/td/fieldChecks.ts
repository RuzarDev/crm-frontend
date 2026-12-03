// Сверка полей ПИ (03.12.2026, спека docs/superpowers/field-checks-1203): сервер присылает статус поля, подставленное
// значение и источники (разные файлы пакета, карточка партии, сумма товаров). Здесь — чистая логика: текущее значение
// поля в форме, «изменено вручную», сводка и подсказка для ZField.
import type { FieldCheck, FieldCheckStatus } from '@/api/autoTransit'
import type { RecordDraft } from '@/views/broker/transit/record/recordModel'

/** Поля, которые сверяются, в порядке показа. */
export const CHECK_FIELDS = [
  'transit.totalValue', 'transit.grossWeightKg', 'transit.cargoPlacesCount', 'transit.docCurrencyCode',
  'doc44.invoice.number', 'doc44.invoice.date', 'organizations.consignee', 'organizations.consignor',
] as const

export interface CheckView extends FieldCheck {
  /** Декларант поменял значение после сверки: статус не показываем, источники — в подсказке. */
  manual: boolean
}

const INVOICE = '04021'
const ROLE: Record<string, string> = { 'organizations.consignee': 'Получатель', 'organizations.consignor': 'Отправитель' }

const asText = (v: unknown): string | null => (v == null || v === '' ? null : String(v))

/** Текущее значение поля в форме (как сервер пишет value: число, код, номер, ISO-дата, БИН или название). */
export function currentValue(field: string, draft: RecordDraft): string | null {
  if (field.startsWith('transit.')) {
    return asText((draft.transit as unknown as Record<string, unknown>)[field.slice('transit.'.length)])
  }
  if (field.startsWith('doc44.invoice.')) {
    const row = draft.doc44.find((d) => d.docTypeCode?.trim() === INVOICE)
    if (!row) return null
    return field.endsWith('.number') ? asText(row.docNumber) : asText(row.docDate)?.slice(0, 10) ?? null
  }
  const role = ROLE[field]
  if (role) {
    const org = draft.organizations.find((o) => o.role?.trim() === role)
    if (!org) return null
    return field === 'organizations.consignee' ? asText(org.bin) : asText(org.name)
  }
  return null
}

const norm = (s: string): string => s.toUpperCase().replace(/[^\p{L}\p{N}.]+/gu, '')

/** Одно и то же значение: числа — с точностью до 0,0001, остальное — без регистра, пробелов и знаков. */
export function sameValue(a: string | null, b: string | null): boolean {
  if (a == null || b == null) return a == b
  const x = Number(a)
  const y = Number(b)
  if (a.trim() !== '' && b.trim() !== '' && Number.isFinite(x) && Number.isFinite(y)) return Math.abs(x - y) < 0.0001
  return norm(a) === norm(b)
}

/** Статусы полей с учётом текущей формы; поле, которого в форме уже нет, не показываем. */
export function checkViews(checks: readonly FieldCheck[] | null | undefined, draft: RecordDraft): CheckView[] {
  const order = new Map<string, number>(CHECK_FIELDS.map((k, i) => [k, i]))
  return (checks ?? [])
    .filter((c) => order.has(c.field))
    .map((c) => {
      const cur = currentValue(c.field, draft)
      return { ...c, manual: cur == null || !sameValue(cur, c.value) }
    })
    .filter((c) => !(c.manual && currentValue(c.field, draft) == null))
    .sort((a, b) => order.get(a.field)! - order.get(b.field)!)
}

export interface CheckSummary { confirmed: number; single: number; conflict: number; manual: number }

export function checkSummary(views: readonly CheckView[]): CheckSummary {
  const s: CheckSummary = { confirmed: 0, single: 0, conflict: 0, manual: 0 }
  for (const v of views) {
    if (v.manual) s.manual++
    else s[v.status]++
  }
  return s
}

/** Для ZField: расходится — ошибка (красное), один источник — предупреждение, подтверждено — обычная подсказка. */
export const fieldStatus = (s: FieldCheckStatus): 'error' | 'warning' | '' =>
  s === 'conflict' ? 'error' : s === 'single' ? 'warning' : ''

type Tr = (key: string) => string
const C = 'broker.autoTransit.td.checks'

/** Источники одной строкой: «CMR: 121 · инвойс: 120.5 · карточка партии: 120.5». */
export const sourcesLine = (v: FieldCheck, t: Tr, te: (key: string) => boolean): string =>
  v.sources.map((s) => `${te(`${C}.source.${s.source}`) ? t(`${C}.source.${s.source}`) : s.source}: ${s.value ?? '—'}`).join(' · ')

/** Атрибуты ZField для поля со сверкой (изменённое вручную и не сверенное — без пометки). */
export function checkAttrs(views: readonly CheckView[] | null | undefined, field: string, t: Tr, te: (key: string) => boolean) {
  const v = views?.find((c) => c.field === field && !c.manual)
  if (!v) return {}
  const head = v.status === 'confirmed' ? t(`${C}.isConfirmed`) : v.status === 'conflict' ? t(`${C}.isConflict`) : t(`${C}.isSingle`)
  return { validateStatus: fieldStatus(v.status), help: `${head}${v.note ? `. ${v.note}` : ''} — ${sourcesLine(v, t, te)}`, 'data-check': v.status }
}
