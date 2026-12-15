// «Разделить на документы» (15.12.2026): общее для авто-транзита и «Импорт 40» — типы ответа сервера и разбор страниц.

/** Предложение сервера: страниц в файле, документы по порядку (вид модуля и вид Zircon AI), флаги разметки. */
export interface SplitProposal {
  pages: number
  parts: SplitProposalPart[]
  flags: string[]
}

export interface SplitProposalPart {
  pages: number[]
  /** Вид документа модуля (invoice, cmr, packing…). */
  kind: string
  /** Вид Zircon AI (invoice, driver_id…), null — не определён. */
  detectedKind: string | null
  code: string | null
  title: string | null
  number: string | null
  date: string | null
  /** Предлагаемое имя файла без расширения («04021 Инвойс № 7»). */
  name: string
}

export interface SplitPartBody {
  pages: number[]
  kind: string
  name: string
}

/** Строка страниц «1-3, 5» → [1, 2, 3, 5]; null — строка не разбирается. Порядок — как написано. */
export function parsePages(text: string): number[] | null {
  const out: number[] = []
  for (const raw of text.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d+)(?:[-–—](\d+))?$/.exec(raw)
    if (!m) return null
    const a = Number(m[1])
    const b = m[2] ? Number(m[2]) : a
    if (a < 1 || b < a || b - a > 2000) return null
    for (let p = a; p <= b; p++) out.push(p)
  }
  return out
}

/** [1, 2, 3, 7] → «1-3, 7». */
export function pagesText(pages: number[]): string {
  const sorted = [...new Set(pages)].sort((x, y) => x - y)
  const runs: string[] = []
  for (let i = 0; i < sorted.length;) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++
    runs.push(i === j ? `${sorted[i]}` : `${sorted[i]}-${sorted[j]}`)
    i = j + 1
  }
  return runs.join(', ')
}

export type SplitError =
  | { key: 'errNone' }
  | { key: 'errEmpty' | 'errFormat'; n: number }
  | { key: 'errRange'; n: number; page: number }
  | { key: 'errTwice'; page: number }

/** Проверка как на сервере (FileSplit.Validate): хотя бы один документ, страницы в файле и без повторов. */
export function validateParts(parts: { pages: string }[], total: number): SplitError | null {
  if (!parts.length) return { key: 'errNone' }
  const seen = new Set<number>()
  for (let i = 0; i < parts.length; i++) {
    const n = i + 1
    if (!parts[i].pages.trim()) return { key: 'errEmpty', n }
    const pages = parsePages(parts[i].pages)
    if (!pages || !pages.length) return { key: 'errFormat', n }
    for (const page of pages) {
      if (page > total) return { key: 'errRange', n, page }
      if (seen.has(page)) return { key: 'errTwice', page }
      seen.add(page)
    }
  }
  return null
}

/** Страницы, не вошедшие ни в один документ (подсказка: пустые листы можно не брать). */
export function leftoverPages(parts: { pages: string }[], total: number): number[] {
  const used = new Set(parts.flatMap((p) => parsePages(p.pages) ?? []))
  return Array.from({ length: total }, (_, i) => i + 1).filter((p) => !used.has(p))
}

export const isPdfName = (name: string): boolean => /\.pdf$/i.test(name.trim())
