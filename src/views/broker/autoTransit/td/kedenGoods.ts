// «Товары для КЕДЕН» (этап 4, спека 2026-11-26; раунд 2 — по живой проверке 26.11): таблица товаров ПИ / ТД партии для окна
// «Импорт из файла» списка товаров ПИ в КЕДЕН — без строки заголовков, столбцы в порядке KEDEN_GOODS_COLUMNS. Чистые функции: строки, проверка, TSV (буфер обмена), .xlsx (все ячейки
// текстом — код ТН ВЭД не теряет ведущие нули и не становится числом). Числа — как сохранены, без округления.
import type { TotalsCheck } from '@/api/autoTransit'
import type { ReestrGoodsItemInput } from '@/types/api'
import type { RecordDraft } from '@/views/broker/transit/record/recordModel'
import { loadXlsx } from '@/utils/xlsx'
import { okeiCode, okeiFromText } from '@/views/broker/dt/goods/editor/okei'
import { totalsMismatch } from './tdModel'

/** Что нужно от формы: товары, места и контейнеры партии. Подходит и RecordDraft, и сохранённая ТД (dataToDraft). */
export type KedenGoodsSource = Pick<RecordDraft, 'goods' | 'packages' | 'containers'> & {
  /** Валюта ТД: подставляется товару без своей валюты. У сохранённой ТД и RecordDraft есть, в тестах может не быть. */
  transit?: { docCurrencyCode?: string | null } | null
}
export interface KedenTable { header: string[]; rows: string[][] }

/** Доп. единица кода ТН ВЭД: код ОКЕИ и краткое наименование. */
export interface KedenDei { code: string; shortName: string | null }
/**
 * Справочники для выгрузки (аудит 30.11), окно грузит их само; без них — как раньше, без приведения и сверки.
 * alpha2ByCode — цифровой ОКСМ («156») → ISO-2 («CN»), справочник стран. deiByCode — 10-значный код → ДЕИ;
 * null — у кода нет ДЕИ, нет ключа — не проверено.
 */
export interface KedenRefs {
  alpha2ByCode?: ReadonlyMap<string, string>
  deiByCode?: ReadonlyMap<string, KedenDei | null>
}

/**
 * Столбцы по порядку (живая проверка в КЕДЕН 26.11): КЕДЕН заголовков не распознаёт — у каждого столбца брокер выбирает
 * «тип» вручную (есть галочка «Сохранить схему граф для импорта»); первая строка считается товаром, поэтому в данных
 * заголовков нет. key — ключ подписи в окне (kedenGoods.column.*), name — наше название по-русски (лист «Схема»),
 * kedenType — тип столбца в КЕДЕН (буквально как в КЕДЕН, не переводится: брокер выбирает его там).
 */
export const KEDEN_GOODS_COLUMNS = [
  { key: 'code', name: 'Код ТН ВЭД', kedenType: '*Код ТН ВЭД' },
  { key: 'description', name: 'Описание товара', kedenType: '*Коммерческое описание товара' },
  { key: 'country', name: 'Страна происхождения', kedenType: 'Страна происхождения' },
  { key: 'value', name: 'Стоимость', kedenType: '*Стоимость товара' },
  { key: 'currency', name: 'Валюта', kedenType: '*Валюта' },
  { key: 'gross', name: 'Масса брутто, кг', kedenType: '*Вес брутто, кг' },
  { key: 'net', name: 'Масса нетто, кг', kedenType: 'Вес нетто, кг' },
  { key: 'quantity', name: 'Количество в доп. ед.', kedenType: '*Количество товара с указанием дополнительной ед.изм.' },
  { key: 'packInfoKind', name: 'Вид информации об упаковке (всегда 0)', kedenType: '*Вид информации об упаковке' },
  { key: 'places', name: 'Количество грузовых мест', kedenType: '*Количество грузовых мест' },
  { key: 'packed', name: 'Наличие упаковки (1/0)', kedenType: '*Информация об упаковке' },
  { key: 'packageKind', name: 'Вид упаковки', kedenType: '*Вид упаковки' },
  { key: 'packagesCount', name: 'Количество упаковок', kedenType: '*Количество упаковок' },
  { key: 'placeDescription', name: 'Описание грузового места', kedenType: 'Описание грузового места' },
  { key: 'container', name: 'Номер контейнера', kedenType: 'Контейнеры → Номер' },
] as const
/** Подписи столбцов по-русски (лист «Схема»; в окне — по ключу на языке интерфейса); в данные TSV и листа «Товары» не попадают. */
export const KEDEN_GOODS_HEADER: string[] = KEDEN_GOODS_COLUMNS.map((c) => c.name)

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

/**
 * Страна происхождения для КЕДЕН — ISO-2 (спека 2026-11-26, 4.1): буквы как есть, цифровой ОКСМ — по справочнику стран
 * (форма хранит цифровой код, Zircon AI и Excel дают и то и другое). Не переводится (нет в справочнике, справочник не
 * загружен, название вместо кода) — пусто, проверка предупреждает (countryNotIso).
 */
export function countryAlpha2(v: string | null | undefined, alpha2ByCode?: ReadonlyMap<string, string>): string {
  const s = text(v).toUpperCase()
  if (/^[A-Z]{2}$/.test(s)) return s
  if (/^\d{1,3}$/.test(s)) return text(alpha2ByCode?.get(s.padStart(3, '0')) ?? alpha2ByCode?.get(s)).toUpperCase()
  return ''
}

/** Единица количества товара (ОКЕИ): код единицы, иначе по тексту единицы документа; не узнана — null. */
const unitOf = (g: ReestrGoodsItemInput): string | null => okeiCode(g.unitCode) || okeiFromText(g.unit)

/** Валюта товара; пусто — валюта ТД (transit.docCurrencyCode); нет и её — пусто. */
const currencyOf = (g: ReestrGoodsItemInput, draft: KedenGoodsSource): string => text(g.currency) || text(draft.transit?.docCurrencyCode)

const placesOf = (g: ReestrGoodsItemInput): number =>
  typeof g.packagesCount === 'number' && Number.isFinite(g.packagesCount) ? g.packagesCount : 0
const isZeroPlaces = (g: ReestrGoodsItemInput): boolean => g.packagesCount === 0

export function kedenGoodsRows(draft: KedenGoodsSource, refs: KedenRefs = {}): KedenTable {
  const goods = Array.isArray(draft.goods) ? draft.goods : []
  // Вид упаковки и описание места у товара не хранятся: берём из «Упаковки» партии, когда оно одно; контейнер — тоже один.
  const packageType = single((draft.packages ?? []).map((p) => p.packageTypeCode))
  const packageText = single((draft.packages ?? []).map((p) => p.description))
  const container = (draft.containers ?? []).length === 1 ? text(draft.containers[0]!.containerNumber) : ''
  // Товар с 0 мест рядом с товарами с местами — лежит в одном месте с ними (паллета на несколько товаров, решение владельца
  // 30.11: места распределяются по весу, остальным 0). Он в упаковке: «1» и вид упаковки, количество упаковок пусто.
  const anyPlaces = goods.some((g) => placesOf(g) > 0)
  const rows = goods.map((g: ReestrGoodsItemInput) => {
    const places = placesOf(g)
    const packed = places > 0 || (anyPlaces && isZeroPlaces(g))
    return [
      digits(g.tnvedCode), text(g.description), countryAlpha2(g.countryOfOrigin, refs.alpha2ByCode), num(g.customsValue), currencyOf(g, draft),
      num(g.grossWeightKg), num(g.netWeightKg), num(g.quantity), '0',
      num(g.packagesCount), packed ? '1' : '0', packed ? packageType : '', places > 0 ? num(g.packagesCount) : '',
      packed ? packageText : '', container,
    ]
  })
  return { header: [...KEDEN_GOODS_HEADER], rows }
}

export type KedenIssueKind = 'noQuantity' | 'noPlaces' | 'noPackageKind' | 'noGoods' | 'tooMany' | 'codeShort' | 'noDescription' | 'noGross' | 'noValue' | 'noCurrency' | 'codeNot10' | 'totals'
  | 'unitMismatch' | 'unitUnknown' | 'countryNotIso' | 'sharedPlace'
/**
 * Пункт проверки: key — вид (для подписи на нужном языке), numbers — номера товаров с 1, text — подпись по-русски;
 * detail — пояснение (единицы «кор ≠ ШТ», нераспознанные единицы и страны).
 */
export interface KedenIssue { key: KedenIssueKind; text: string; numbers?: number[]; totalsKey?: 'places' | 'grossKg' | 'value'; detail?: string }

const list = (numbers: number[]): string => {
  const shown = numbers.slice(0, 15).join(', ')
  return numbers.length > 15 ? `${shown} … (всего ${numbers.length})` : shown
}

export function kedenGoodsCheck(draft: KedenGoodsSource, totals?: TotalsCheck | null, refs: KedenRefs = {}): { errors: KedenIssue[]; warnings: KedenIssue[] } {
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
  add(errors, 'noQuantity', pick((g) => !(typeof g.quantity === 'number' && g.quantity > 0)), 'КЕДЕН не загрузит товары без количества')
  add(errors, 'noCurrency', pick((g) => !currencyOf(g, draft)), 'Нет валюты')
  // Вид упаковки КЕДЕН требует у каждого товара с местами (проверка импорта ПИ 26.11); у товара он не хранится — берётся из
  // «Упаковки», когда там один вид. Нет или разные — ошибка с подсказкой заполнить «Упаковку».
  const packageKind = single((draft.packages ?? []).map((p) => p.packageTypeCode))
  const anyPlaces = goods.some((g) => placesOf(g) > 0)
  // «*Количество грузовых мест» обязателен (аудит 30.11): пусто — ошибка; 0 допустим только рядом с товарами с местами
  // (общее место, решение владельца 30.11). Мест нет ни у одного товара — ошибка у всех.
  add(errors, 'noPlaces', pick((g) => !anyPlaces || !(typeof g.packagesCount === 'number' && Number.isFinite(g.packagesCount))),
    'Нет количества грузовых мест')
  if (!packageKind) add(errors, 'noPackageKind', pick((g) => placesOf(g) > 0 || (anyPlaces && isZeroPlaces(g))), 'Нет вида упаковки (раздел «Упаковка»: один вид, например PK)')
  // 0 мест рядом с товарами с местами — товар в общем месте: КЕДЕН может требовать «частично занятые места» (проверить).
  if (anyPlaces) add(warnings, 'sharedPlace', pick((g) => isZeroPlaces(g)), 'Товар без своих мест (в общем месте с другими)')
  add(warnings, 'codeNot10', pick((g) => { const n = digits(g.tnvedCode).length; return n >= 6 && n < 10 }), 'Код ТН ВЭД короче 10 знаков')
  // Количество уходит в столбец «в доп. единице» (код единицы КЕДЕН ставит сам, столбец убран 26.11 — не возвращаем).
  // Аудит 30.11: единица товара явно не та, что доп. единица кода, или не определена — предупреждение, а не ошибка.
  const withQty = (g: ReestrGoodsItemInput) => typeof g.quantity === 'number' && g.quantity > 0
  const deiOf = (g: ReestrGoodsItemInput): KedenDei | null | undefined => refs.deiByCode?.get(digits(g.tnvedCode))
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].join(', ')
  const mismatch = goods.flatMap((g, i) => {
    const unit = unitOf(g)
    const dei = deiOf(g)
    return withQty(g) && unit && dei && unit !== dei.code ? [{ n: i + 1, d: `${text(g.unit) || unit} ≠ ${dei.shortName || dei.code}` }] : []
  })
  if (mismatch.length) {
    const detail = uniq(mismatch.map((m) => m.d))
    warnings.push({ key: 'unitMismatch', numbers: mismatch.map((m) => m.n), detail,
      text: `Единица количества не совпадает с доп. единицей кода ТН ВЭД (${detail}) — пересчитайте количество: товары ${list(mismatch.map((m) => m.n))}` })
  }
  // Не определена: ни кода единицы, ни узнаваемой единицы документа («кор»), а у кода доп. единица есть или не проверена.
  const unknown = goods.flatMap((g, i) => (withQty(g) && !unitOf(g) && deiOf(g) !== null ? [i + 1] : []))
  if (unknown.length) {
    const detail = uniq(unknown.map((n) => text(goods[n - 1]!.unit)))
    warnings.push({ key: 'unitUnknown', numbers: unknown, detail,
      text: `Единица количества не определена${detail ? ` (${detail})` : ''} — проверьте, что количество указано в доп. единице кода: товары ${list(unknown)}` })
  }
  const noIso = goods.flatMap((g, i) => (!blank(g.countryOfOrigin) && !countryAlpha2(g.countryOfOrigin, refs.alpha2ByCode) ? [i + 1] : []))
  if (noIso.length) {
    const detail = uniq(noIso.map((n) => text(goods[n - 1]!.countryOfOrigin)))
    warnings.push({ key: 'countryNotIso', numbers: noIso, detail,
      text: `Страна происхождения не переведена в буквенный код (${detail}) и в таблицу не попадёт: товары ${list(noIso)}` })
  }
  for (const r of totalsMismatch(totals, goods)) {
    const label = r.key === 'places' ? 'мест' : r.key === 'grossKg' ? 'брутто, кг' : 'стоимость'
    warnings.push({ key: 'totals', totalsKey: r.key, text: `Итоги товаров не сходятся с партией (${label}): по товарам ${r.goods}, в партии ${r.party}` })
  }
  return { errors, warnings }
}

/** Строка буфера для вставки в КЕДЕН (без заголовков): табуляции, перевод строки \n; табы и переводы строк внутри значения — пробел. */
export function kedenGoodsTsv(table: KedenTable): string {
  const cell = (v: string) => v.replace(/[\t\r\n]+/g, ' ')
  return table.rows.map((r) => r.map(cell).join('\t')).join('\n')
}

/** Ширины столбцов по содержимому: от 10 до 60 знаков. */
const widths = (table: KedenTable): { wch: number }[] =>
  table.header.map((_, c) => ({ wch: Math.min(60, Math.max(10, ...table.rows.map((r) => (r[c] ?? '').length))) + 1 }))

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
 * .xlsx: лист «Товары» — только строки товаров, без заголовков (КЕДЕН читает первую строку как товар); лист «Схема» —
 * «№ столбца — что в нём — тип в КЕДЕН» (подсказка для сопоставления; импорт читает первый лист).
 */
export async function kedenGoodsXlsx(table: KedenTable): Promise<Blob> {
  const XLSX = await loadXlsx()
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, textSheet(XLSX, table.rows, widths(table)), 'Товары')
  const scheme = [['№ столбца', 'Что в нём', 'Тип в КЕДЕН'], ...KEDEN_GOODS_COLUMNS.map((c, i) => [String(i + 1), c.name, c.kedenType])]
  XLSX.utils.book_append_sheet(wb, textSheet(XLSX, scheme, [{ wch: 11 }, { wch: 40 }, { wch: 56 }]), 'Схема')
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
  return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

/** Имя файла: Товары-КЕДЕН-<госномер>-<номер партии>.xlsx; неудобные для файла символы — «_». */
export function kedenGoodsFileName(plate: string | null | undefined, partyNumber: number | string | null | undefined): string {
  const part = (v: unknown) => String(v ?? '').trim().replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '')
  return `Товары-КЕДЕН-${[part(plate), part(partyNumber)].filter(Boolean).join('-')}.xlsx`.replace('КЕДЕН-.xlsx', 'КЕДЕН.xlsx')
}
