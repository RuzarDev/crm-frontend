// «Сгруппировать по коду» (03.12.2026): строки инвойса с одним кодом ТН ВЭД → одна позиция ПИ, как декларанты подают ТД.
// Замер 4197 ТД выгрузки: в 89 % ТД каждый код встречается один раз; в 11 % (длинные списки запчастей, игрушек) строки с одним
// кодом оставлены раздельно — поэтому это кнопка, а не автоматика. Сводятся только строки с одинаковыми кодом, страной
// происхождения, валютой и единицей количества: в позиции ТД они одни, разные — не складываются. Без кода строка не трогается.
import type { ReestrGoodsItemInput } from '@/types/api'

/** Предел описания товара в форме (GoodsCard, maxlength 1000). */
export const DESCRIPTION_MAX = 1000

const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')
const norm = (s: string | null | undefined) => (s ?? '').trim().toUpperCase()

const groupKey = (g: ReestrGoodsItemInput): string | null => {
  const code = digits(g.tnvedCode)
  if (!code) return null
  return [code, norm(g.countryOfOrigin), norm(g.currency), norm(g.unitCode) || norm(g.unit)].join('|')
}

const sum = (xs: (number | null | undefined)[]): number | null => {
  const vs = xs.filter((x): x is number => typeof x === 'number' && Number.isFinite(x))
  return vs.length ? Math.round(vs.reduce((a, b) => a + b, 0) * 1e6) / 1e6 : null
}

/** Вид упаковки позиции: один и тот же код у всех строк группы, иначе null. */
function sameType(items: ReestrGoodsItemInput[]): string | null {
  const set = new Set(items.map((x) => norm(x.packageTypeCode)))
  const only = set.size === 1 ? [...set][0]! : ''
  return only || null
}

/** Описание позиции: разные описания строк через «; », не длиннее предела формы (хвост — «…»). */
function joinDescriptions(items: ReestrGoodsItemInput[]): string | null {
  const seen = new Set<string>()
  const parts: string[] = []
  for (const g of items) {
    const d = (g.description ?? '').trim()
    if (d && !seen.has(d.toLowerCase())) { seen.add(d.toLowerCase()); parts.push(d) }
  }
  if (!parts.length) return null
  const text = parts.join('; ')
  return text.length <= DESCRIPTION_MAX ? text : `${text.slice(0, DESCRIPTION_MAX - 1).trimEnd()}…`
}

/** Сколько строк сольётся: строк в группах из двух и более и позиций после группировки. 0 строк — кнопка не нужна. */
export function groupPreview(goods: readonly ReestrGoodsItemInput[]): { lines: number; positions: number } {
  const counts = new Map<string, number>()
  for (const g of goods) {
    const k = groupKey(g)
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  let lines = 0
  let positions = 0
  for (const n of counts.values()) if (n > 1) { lines += n; positions++ }
  return { lines, positions }
}

/** Сгруппировать: позиция стоит на месте первой строки группы; количество, вес, места, упаковки и стоимость складываются. */
export function groupGoodsByCode(goods: readonly ReestrGoodsItemInput[]): ReestrGoodsItemInput[] {
  const groups = new Map<string, ReestrGoodsItemInput[]>()
  for (const g of goods) {
    const k = groupKey(g)
    if (k) groups.set(k, [...(groups.get(k) ?? []), g])
  }
  const out: ReestrGoodsItemInput[] = []
  const done = new Set<string>()
  for (const g of goods) {
    const k = groupKey(g)
    if (!k) { out.push({ ...g }); continue }
    if (done.has(k)) continue
    done.add(k)
    const items = groups.get(k)!
    if (items.length === 1) { out.push({ ...g }); continue }
    out.push({
      ...g,
      description: joinDescriptions(items),
      quantity: sum(items.map((x) => x.quantity)),
      grossWeightKg: sum(items.map((x) => x.grossWeightKg)),
      netWeightKg: sum(items.map((x) => x.netWeightKg)),
      packagesCount: sum(items.map((x) => x.packagesCount)),
      customsValue: sum(items.map((x) => x.customsValue)),
      // Упаковки складываются; вид упаковки — общий, если он один у всех строк (пустые строки — тоже «разный»), иначе пусто.
      packageQuantity: sum(items.map((x) => x.packageQuantity)),
      packageTypeCode: sameType(items),
    })
  }
  return out
}
