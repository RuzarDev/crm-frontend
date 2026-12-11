// «Товары для КЕДЕН»: таблица товаров ПИ / ТД партии для окна «Импорт из файла» списка товаров ПИ в КЕДЕН.
// С 11.12.2026 — в формате файла декларантов («КЕДЕН товарный шаблон.xlsx»): строка заголовков и ровно 11 столбцов в их
// порядке и с их названиями. Нетто, количество в доп. единице, страна и контейнер не выгружаются (в их файле этих столбцов
// нет; ответ 11.12: «только сумма, вес брутто, количество мест, упаковка, валюта»). Чистые функции: строки, проверка, TSV
// (буфер обмена), .xlsx (все ячейки текстом — код ТН ВЭД не теряет ведущие нули). Числа — как сохранены, без округления.
import type { TotalsCheck } from '@/api/autoTransit'
import type { ReestrGoodsItemInput } from '@/types/api'
import type { RecordDraft } from '@/views/broker/transit/record/recordModel'
import { loadXlsx } from '@/utils/xlsx'
import { partyTotalsEmpty, totalsMismatch } from './tdModel'

/** Что нужно от формы: товары и «Упаковка» партии. Подходит и RecordDraft, и сохранённая ТД (dataToDraft). */
export type KedenGoodsSource = Pick<RecordDraft, 'goods' | 'packages'> & {
  /**
   * Валюта ТД подставляется товару без своей валюты; вид транспорта 90 (своим ходом) — «без упаковки».
   * У сохранённой ТД и RecordDraft есть, в тестах может не быть.
   */
  transit?: { docCurrencyCode?: string | null; transportModeCode?: string | null } | null
}
export interface KedenTable { header: string[]; rows: string[][] }

/**
 * Столбцы по порядку файла декларантов. header — заголовок столбца буквально как в их файле (первая строка таблицы);
 * key — ключ подписи в окне (kedenGoods.column.*), name — наше название по-русски (лист «Схема»), kedenType — тип столбца
 * в КЕДЕН (буквально как в КЕДЕН, не переводится: декларант выбирает его там, «*» — обязательный).
 * «признак» — в файле декларантов всегда 1; какой это столбец КЕДЕН, по файлу не видно: по списку столбцов импорта
 * подходит только «Признак товара, свободного от применения запретов и ограничений» (допущение, проверить с декларантами).
 */
export const KEDEN_GOODS_COLUMNS = [
  { key: 'code', header: 'код', name: 'Код ТН ВЭД', kedenType: '*Код ТН ВЭД' },
  { key: 'description', header: 'наим', name: 'Наименование товара', kedenType: '*Коммерческое описание товара' },
  { key: 'gross', header: 'ВЕС', name: 'Вес брутто, кг', kedenType: '*Вес брутто, кг' },
  { key: 'value', header: 'сумма', name: 'Стоимость', kedenType: '*Стоимость товара' },
  { key: 'places', header: 'количество груз мест', name: 'Количество грузовых мест', kedenType: '*Количество грузовых мест' },
  { key: 'packageKind', header: 'вид упак', name: 'Вид упаковки (код)', kedenType: '*Вид упаковки' },
  { key: 'currency', header: 'валюта', name: 'Валюта', kedenType: '*Валюта' },
  { key: 'sign', header: 'признак', name: 'Признак (всегда 1)', kedenType: 'Признак товара, свободного от применения запретов и ограничений' },
  { key: 'packed', header: 'информац об упак', name: 'Информация об упаковке (1 — с упаковкой, 0 — без)', kedenType: '*Информация об упаковке' },
  { key: 'packInfoKind', header: 'вид инфо об упак', name: 'Вид информации об упаковке (всегда 0)', kedenType: '*Вид информации об упаковке' },
  { key: 'packagesCount', header: 'коли упак', name: 'Количество упаковок', kedenType: '*Количество упаковок' },
] as const
/** Строка заголовков таблицы — как в файле декларантов. */
export const KEDEN_GOODS_HEADER: string[] = KEDEN_GOODS_COLUMNS.map((c) => c.header)

/** КЕДЕН импортирует не больше 1000 строк за раз. */
export const KEDEN_GOODS_MAX = 1000

const blank = (v: unknown): boolean => v == null || (typeof v === 'string' && v.trim() === '')
const digits = (v: string | null | undefined): string => (v ?? '').replace(/\D/g, '')

/** Число как строка из данных: точка, без разделителей тысяч, без округления; не число — пусто. */
function num(v: number | null | undefined): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return ''
  const s = String(v)
  return /e/i.test(s) ? v.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 }) : s
}
const text = (v: string | null | undefined): string => (v ?? '').trim()

/** Единственное непустое значение из списка (нет или разные — пусто: к конкретному товару его не отнести). */
function single(values: (string | null | undefined)[]): string {
  const set = new Set(values.map(text).filter(Boolean))
  return set.size === 1 ? [...set][0]! : ''
}

/** Валюта товара; пусто — валюта ТД (transit.docCurrencyCode); нет и её — пусто. */
const currencyOf = (g: ReestrGoodsItemInput, draft: KedenGoodsSource): string => text(g.currency) || text(draft.transit?.docCurrencyCode)

const placesOf = (g: ReestrGoodsItemInput): number =>
  typeof g.packagesCount === 'number' && Number.isFinite(g.packagesCount) ? g.packagesCount : 0
const isZeroPlaces = (g: ReestrGoodsItemInput): boolean => g.packagesCount === 0
const packQuantityOf = (g: ReestrGoodsItemInput): number =>
  typeof g.packageQuantity === 'number' && Number.isFinite(g.packageQuantity) && g.packageQuantity > 0 ? g.packageQuantity : 0

/** Вид транспорта 90 — товар идёт своим ходом: «0 — без упаковки», только грузовые места. */
const isSelfPropelledMode = (draft: KedenGoodsSource): boolean => text(draft.transit?.transportModeCode) === '90'
/** Коды ТН ВЭД техники своим ходом и коды «без упаковки / единица» — как в плане черновика КЕДЕН на сервере (DefaultPack). */
const SELF_PROPELLED = ['8701', '8702', '8703', '8704', '8705', '8711', '8716']
const UNPACKED_TYPES = new Set(['NE', 'NF', 'NG', 'UN'])
/**
 * «Без упаковки» (NE и его разновидности NF, NG): ответ декларантов 11.12.2026 — «если без упаковки, сведения об упаковке
 * пропускаются»: вид упаковки, вид информации и количество упаковок пустые, «информац об упак» = 0. UN («единица») — не
 * «без упаковки»: 0, вид UN и количество, как у техники своим ходом.
 */
const NO_PACK_TYPES = new Set(['NE', 'NF', 'NG'])

/**
 * Вид упаковки товара: свой (карточка товара) → единственный вид раздела «Упаковка» → по умолчанию, как в плане черновика
 * КЕДЕН: PK, у техники своим ходом — UN (практика поданных ТД, 10.12.2026).
 */
function packageKindOf(g: ReestrGoodsItemInput, sectionKind: string): string {
  const own = text(g.packageTypeCode).toUpperCase()
  if (own) return own
  if (sectionKind) return sectionKind.toUpperCase()
  return SELF_PROPELLED.some((p) => digits(g.tnvedCode).startsWith(p)) ? 'UN' : 'PK'
}

export function kedenGoodsRows(draft: KedenGoodsSource): KedenTable {
  const goods = Array.isArray(draft.goods) ? draft.goods : []
  const sectionKind = single((draft.packages ?? []).map((p) => p.packageTypeCode))
  const noPackaging = isSelfPropelledMode(draft)
  // Товар с 0 мест рядом с товарами с местами — лежит в одном месте с ними (паллета на несколько товаров, решение владельца
  // 30.11: места распределяются по весу, остальным 0). Он в упаковке: «1» и вид упаковки; количество упаковок — своё, если задано.
  const anyPlaces = goods.some((g) => placesOf(g) > 0)
  const rows = goods.map((g: ReestrGoodsItemInput) => {
    const places = placesOf(g)
    const packs = packQuantityOf(g)
    const inPack = !noPackaging && (places > 0 || packs > 0 || (anyPlaces && isZeroPlaces(g)))
    const kind = inPack ? packageKindOf(g, sectionKind) : ''
    if (NO_PACK_TYPES.has(kind)) {
      return [digits(g.tnvedCode), text(g.description), num(g.grossWeightKg), num(g.customsValue), num(g.packagesCount), '', currencyOf(g, draft), '1', '0', '', '']
    }
    return [
      digits(g.tnvedCode), text(g.description), num(g.grossWeightKg), num(g.customsValue), num(g.packagesCount), kind, currencyOf(g, draft), '1',
      inPack && !UNPACKED_TYPES.has(kind) ? '1' : '0', '0',
      // Количество упаковок — с упаковочного листа; не задано — столько же, сколько мест (как раньше).
      inPack ? (packs > 0 ? num(packs) : places > 0 ? num(g.packagesCount) : '') : '',
    ]
  })
  return { header: [...KEDEN_GOODS_HEADER], rows }
}

export type KedenIssueKind = 'noPlaces' | 'noGoods' | 'tooMany' | 'codeShort' | 'noDescription' | 'noGross' | 'noValue' | 'noCurrency' | 'codeNot10' | 'totals'
  | 'sharedPlace'
/** Пункт проверки: key — вид (для подписи на нужном языке), numbers — номера товаров с 1, text — подпись по-русски. */
export interface KedenIssue { key: KedenIssueKind; text: string; numbers?: number[]; totalsKey?: 'places' | 'grossKg' | 'value' }

const list = (numbers: number[]): string => {
  const shown = numbers.slice(0, 15).join(', ')
  return numbers.length > 15 ? `${shown} … (всего ${numbers.length})` : shown
}

export function kedenGoodsCheck(draft: KedenGoodsSource, totals?: TotalsCheck | null): { errors: KedenIssue[]; warnings: KedenIssue[] } {
  const goods = Array.isArray(draft.goods) ? draft.goods : []
  const errors: KedenIssue[] = []
  const warnings: KedenIssue[] = []
  if (!goods.length) return { errors: [{ key: 'noGoods', text: 'В ТД нет товаров' }], warnings }
  if (goods.length > KEDEN_GOODS_MAX) {
    errors.push({ key: 'tooMany', text: `Товаров ${goods.length}: разделите партию — КЕДЕН импортирует до ${KEDEN_GOODS_MAX} строк` })
  }
  const pick = (pred: (g: ReestrGoodsItemInput) => boolean): number[] => goods.flatMap((g, i) => (pred(g) ? [i + 1] : []))
  const add = (to: KedenIssue[], key: KedenIssueKind, numbers: number[], label: string) => {
    if (numbers.length) to.push({ key, numbers, text: `${label}: товары ${list(numbers)}` })
  }
  add(errors, 'codeShort', pick((g) => digits(g.tnvedCode).length < 6), 'Код ТН ВЭД короче 6 знаков')
  add(errors, 'noDescription', pick((g) => blank(g.description)), 'Нет описания')
  add(errors, 'noGross', pick((g) => !(typeof g.grossWeightKg === 'number' && g.grossWeightKg > 0)), 'Нет массы брутто')
  add(errors, 'noValue', pick((g) => !(typeof g.customsValue === 'number' && g.customsValue > 0)), 'Нет стоимости')
  // Количество в доп. единице и нетто не выгружаются (формат декларантов, 11.12.2026) — их отсутствие не ошибка.
  add(errors, 'noCurrency', pick((g) => !currencyOf(g, draft)), 'Нет валюты')
  // Вид упаковки есть всегда: свой у товара, из «Упаковки» или по умолчанию (PK / UN), как в плане черновика КЕДЕН, —
  // прежней ошибки «нет вида упаковки» нет.
  const anyPlaces = goods.some((g) => placesOf(g) > 0)
  // «*Количество грузовых мест» обязателен (аудит 30.11): пусто — ошибка; 0 допустим только рядом с товарами с местами
  // (общее место, решение владельца 30.11). Мест нет ни у одного товара — ошибка у всех.
  add(errors, 'noPlaces', pick((g) => !anyPlaces || !(typeof g.packagesCount === 'number' && Number.isFinite(g.packagesCount))),
    'Нет количества грузовых мест')
  // 0 мест рядом с товарами с местами — товар в общем месте: КЕДЕН может требовать «частично занятые места» (проверить).
  // При виде транспорта 90 упаковки нет — предупреждать не о чем.
  if (anyPlaces && !isSelfPropelledMode(draft)) add(warnings, 'sharedPlace', pick((g) => isZeroPlaces(g)), 'Товар без своих мест (в общем месте с другими)')
  add(warnings, 'codeNot10', pick((g) => { const n = digits(g.tnvedCode).length; return n >= 6 && n < 10 }), 'Код ТН ВЭД короче 10 знаков')
  // Итоги партии не внесены вовсе — сверять не с чем, предупреждения нет.
  for (const r of partyTotalsEmpty(totals) ? [] : totalsMismatch(totals, goods)) {
    const label = r.key === 'places' ? 'мест' : r.key === 'grossKg' ? 'брутто, кг' : 'стоимость'
    warnings.push({ key: 'totals', totalsKey: r.key, text: `Итоги товаров не сходятся с партией (${label}): по товарам ${r.goods}, в партии ${r.party}` })
  }
  return { errors, warnings }
}

/**
 * Строка буфера для вставки в КЕДЕН — тот же формат, что у файла: строка заголовков и строки товаров; табуляции, перевод
 * строки \n; табы и переводы строк внутри значения — пробел.
 */
export function kedenGoodsTsv(table: KedenTable): string {
  const cell = (v: string) => v.replace(/[\t\r\n]+/g, ' ')
  return [table.header, ...table.rows].map((r) => r.map(cell).join('\t')).join('\n')
}

/** Ширины столбцов по содержимому и заголовку: от 10 до 60 знаков. */
const widths = (table: KedenTable): { wch: number }[] =>
  table.header.map((h, c) => ({ wch: Math.min(60, Math.max(10, h.length, ...table.rows.map((r) => (r[c] ?? '').length))) + 1 }))

/** Все ячейки листа — текстом (тип s): код ТН ВЭД не теряет нули. */
function textSheet(XLSX: typeof import('xlsx'), rows: string[][], cols: { wch: number }[]) {
  const ws = XLSX.utils.aoa_to_sheet(rows.map((r) => r.map((v) => String(v))))
  for (const addr of Object.keys(ws)) {
    if (addr[0] === '!') continue
    const c = ws[addr] as { t: string; v: unknown; w?: string; z?: string }
    c.t = 's'
    c.v = String(c.v ?? '')
    delete c.w
    delete c.z
  }
  ws['!cols'] = cols
  return ws
}

/**
 * .xlsx: лист «Товары» — строка заголовков (как в файле декларантов) и строки товаров; лист «Схема» — «№ столбца —
 * заголовок — что в нём — тип в КЕДЕН» (подсказка для сопоставления; импорт читает первый лист).
 */
export async function kedenGoodsXlsx(table: KedenTable): Promise<Blob> {
  const XLSX = await loadXlsx()
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, textSheet(XLSX, [table.header, ...table.rows], widths(table)), 'Товары')
  const scheme = [['№ столбца', 'Заголовок', 'Что в нём', 'Тип в КЕДЕН'], ...KEDEN_GOODS_COLUMNS.map((c, i) => [String(i + 1), c.header, c.name, c.kedenType])]
  XLSX.utils.book_append_sheet(wb, textSheet(XLSX, scheme, [{ wch: 11 }, { wch: 24 }, { wch: 52 }, { wch: 66 }]), 'Схема')
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
  return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

/** Имя файла: Товары-КЕДЕН-<госномер>-<номер партии>.xlsx; неудобные для файла символы — «_». */
export function kedenGoodsFileName(plate: string | null | undefined, partyNumber: number | string | null | undefined): string {
  const part = (v: unknown) => String(v ?? '').trim().replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '')
  return `Товары-КЕДЕН-${[part(plate), part(partyNumber)].filter(Boolean).join('-')}.xlsx`.replace('КЕДЕН-.xlsx', 'КЕДЕН.xlsx')
}
