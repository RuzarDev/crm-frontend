// Проверка классификации запчастей (03.12.2026, замер docs/superpowers/transit-auto-1116/hs-history-measure-2026-12-03.md).
// Примечание 2 к разделу XVII ТН ВЭД ЕАЭС (Пояснения ЕЭК, eec.eaeunion.org/upload/files/catr/psn/psn86.pdf): термины «части» и
// «части и принадлежности» не применяются к прокладкам и изделиям из резины 4016 (а), частям общего назначения по примечанию 2
// к разделу XV — болты, гайки 7318, пружины и рессоры 7320, арматура 8302 (б), машинам и оборудованию 8401–8479, кранам 8481,
// подшипникам 8482 (д), электрооборудованию группы 85 (е), приборам группы 90 (ж). Такие товары под 8708 — вероятная ошибка.
// В выгрузке 4197 ТД — 235 из 6368 товаров с кодом 8708 (3,7 %). Правило только предупреждает: решение — за декларантом.

export interface PartsHint {
  /** Номер товара с нуля. */
  index: number
  description: string
  code: string
  /** Ключ правила (тексты — broker.autoTransit.td.checks.parts.*). */
  rule: PartsRule
  /** Обычная товарная позиция для такого товара. */
  expected: string
}

export type PartsRule = 'fastener' | 'spring' | 'seal' | 'filter' | 'bearing' | 'pump' | 'valve' | 'electric'

// Главное слово наименования (основа) → правило и обычная позиция. Порядок не важен: берётся первое существительное.
const HEADS: { rule: PartsRule; rx: RegExp; expected: string }[] = [
  { rule: 'fastener', rx: /^(болт|гайк|винт|шайб|шпильк|заклепк|шплинт|саморез)/, expected: '7318' },
  { rule: 'spring', rx: /^(пружин|рессор)/, expected: '7320' },
  { rule: 'seal', rx: /^(прокладк|уплотнител|сальник|манжет)/, expected: '4016 / 8484' },
  { rule: 'filter', rx: /^фильтр/, expected: '8421' },
  { rule: 'bearing', rx: /^подшипник/, expected: '8482' },
  { rule: 'pump', rx: /^(насос|помп|компрессор|вентилятор)/, expected: '8413 / 8414' },
  { rule: 'valve', rx: /^(клапан|кран)$|^(клапан|кран)[аыуоие]/, expected: '8481' },
  { rule: 'electric', rx: /^(фар[аыу]?$|фонар|ламп|стартер|генератор|датчик|выключател|реле$|аккумулятор$|аккумулятор[аы]$|предохранител(ь|я|и|ей)$)/, expected: 'группа 85' },
]

// Слова перед главным: прилагательные и причастия, числа, размеры. Существительные на -ние/-тие («крепление фильтра»,
// «основание подшипника») — сами главное слово, правило не срабатывает.
const isModifier = (w: string) =>
  !/(ние|тие)$/.test(w) && (/(ый|ий|ой|ая|яя|ое|ее|ые|ие|ого|его|ной|ный|ная|ное)$/.test(w) || /^[0-9xх×\-./*]+$/.test(w) || /^[mм]\d/.test(w))

/** Правило для наименования: главное слово из списка, перед ним только определения; иначе null. */
export function partsRuleFor(description: string | null | undefined): { rule: PartsRule; expected: string } | null {
  const words = (description ?? '').toLowerCase().replace(/[㐀-鿿（）()[\]]+/g, ' ').match(/[a-zа-яё0-9][a-zа-яё0-9\-./×*]*/g) ?? []
  for (let i = 0; i < Math.min(words.length, 4); i++) {
    const w = words[i]!
    // Прилагательное от главного слова («пружинная пластина», «фильтрующий элемент») — определение, главное слово дальше.
    const head = isModifier(w) ? undefined : HEADS.find((h) => h.rx.test(w))
    if (head) return words.slice(0, i).every(isModifier) ? { rule: head.rule, expected: head.expected } : null
    if (!isModifier(w)) return null
  }
  return null
}

/** Товары с кодом 8708, которые по примечанию 2 к разделу XVII частями транспортных средств не являются. */
export function partsHints(goods: readonly { description?: string | null; tnvedCode?: string | null }[]): PartsHint[] {
  const out: PartsHint[] = []
  goods.forEach((g, index) => {
    const code = (g.tnvedCode ?? '').replace(/\D/g, '')
    if (!code.startsWith('8708')) return
    const r = partsRuleFor(g.description)
    if (r) out.push({ index, description: (g.description ?? '').trim(), code, rule: r.rule, expected: r.expected })
  })
  return out
}
