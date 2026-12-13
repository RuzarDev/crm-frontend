// «Заполнить из документов» на странице ПИ / ТД (очередь 3, этап 2, спека 2026-11-25, 5.2–5.3): чистая логика —
// какие файлы предлагать, слияние ответа сервера с формой, сверка документов между собой, разбор ошибок.
// Правило слияния: пустое поле заполняется, заполненное не трогается; товары — «заменить» или «добавить».
// В базу ничего не пишется: результат ложится в черновик, сохраняет «Сохранить».
import { toRaw } from 'vue'
import type { AutoVehicle, DeclarationData, DocumentsCheck, FileKind, TruckFile } from '@/api/autoTransit'
import type { ReestrDoc44ItemInput, ReestrOrganizationInput } from '@/types/api'
import type { RecordDraft } from '@/views/broker/transit/record/recordModel'
import { dataToAuto, dataToDraft, type AutoPart } from './tdModel'

export type GoodsMode = 'replace' | 'add'

const clone = <T>(v: T): T => structuredClone(toRaw(v))
const blank = (v: unknown): boolean => v == null || (typeof v === 'string' && !v.trim())

// ---- Файлы ----

/** Виды, которые сервер отправляет в Zircon AI; остальное он пропускает с предупреждением. Паспорт водителя и техпаспорта
 * (01.12.2026) разбираются только на нашем сервере: водитель, VIN и страна машин. */
export const RECOGNIZED_KINDS: readonly FileKind[] = ['cmr', 'invoice', 'packingList', 'driverPassport', 'vehiclePassport']

/** «Прочее» в PDF (08.12.2026): общий PDF клиента (CMR + инвойс + упаковочный одним файлом). Сервер отправляет его в Zircon AI,
 * страницы паспорта вырезаются у нас до модели. Фото «Прочее» не отправляется — это чаще паспорт. */
export const isOtherPdf = (f: Pick<TruckFile, 'kind' | 'fileName'>): boolean =>
  f.kind === 'other' && /\.(pdf|xlsx|xlsm|xls|docx|doc)$/i.test(f.fileName)

/** Фото «Прочее» (09.12.2026): снимок КПП с камеры (CMR, инвойс) или паспорт из мессенджера. Zircon AI читает фото на нашем
 * сервере: документ груза идёт в распознавание, паспорт и техпаспорт — только локально, непонятное — никуда (предупреждение). */
export const isOtherPhoto = (f: Pick<TruckFile, 'kind' | 'fileName'>): boolean =>
  f.kind === 'other' && /\.(jpe?g|png|heic|heif|webp|bmp|tiff?)$/i.test(f.fileName)

export const recognizedFile = (f: TruckFile): boolean => RECOGNIZED_KINDS.includes(f.kind) || isOtherPdf(f) || isOtherPhoto(f)
/** Как на сервере: не больше 20 файлов и 60 МБ за раз (больше — 413). */
export const MAX_FILES = 20
export const MAX_TOTAL_BYTES = 60 * 1024 * 1024

/** Файлы для выбора: этой партии, затем общие машины; возвращённые и чужих партий — нет. */
export function pickableFiles(files: TruckFile[], partyId: string): TruckFile[] {
  const ok = files.filter((f) => !f.returned)
  return [...ok.filter((f) => f.partyId === partyId), ...ok.filter((f) => f.partyId == null)]
}

/** Отмечены по умолчанию — всё, что распознаётся (не больше MAX_FILES): CMR, инвойс, упаковочный, паспорта, PDF и фото «Прочее». */
export const defaultSelected = (files: TruckFile[]): string[] =>
  files.filter(recognizedFile).slice(0, MAX_FILES).map((f) => f.id)

// ---- Слияние ----

/** Итоги «Основного»: при «добавить» к своим товарам итоги документов неверны (это только их товары) — не подставляем. */
const TOTAL_KEYS = new Set<string>(['goodsQuantity', 'cargoPlacesCount', 'grossWeightKg', 'totalValue'])
const ORG_FIELDS = ['subjectType', 'bin', 'name', 'shortName', 'address', 'phone', 'email'] as const
const CARRIER_FIELDS = ['subjectType', 'bin', 'name', 'countryCode', 'phone', 'email'] as const
const DOC_FIELDS = ['docTypeName', 'docNumber', 'docDate', 'authorizedBody', 'authorizedBodyId', 'formBlankNumber'] as const

/** Сторона формы и стороны документа разные: другой БИН или явно другое название (аудит 30.11) — форма не трогается. */
export interface PartyClash { role: string; name: string | null; bin: string | null }

/** Название без регистра, кавычек, пробелов, знаков и организационно-правовой формы (ТОО / LLP / ООО / LLC …). */
const LEGAL_FORMS = /(^|\s)(тоо|ооо|оао|зао|пао|ао|ип|кх|llp|llc|ltd|limited|co|company|corp|inc|jsc|gmbh)(?=\s|$)/gu
export const normOrgName = (v: string | null | undefined): string =>
  (v ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(LEGAL_FORMS, ' ').replace(/\s+/g, '')
const normBin = (v: string | null | undefined): string => (v ?? '').replace(/\D+/g, '')

/** Та же организация, если: БИН у обеих совпал; или БИН не противоречит и название пусто в форме или совпало. */
function sameOrganization(form: ReestrOrganizationInput, doc: ReestrOrganizationInput): boolean {
  const fb = normBin(form.bin)
  const db = normBin(doc.bin)
  if (fb && db) return fb === db
  const fn = normOrgName(form.name || form.shortName)
  const dn = normOrgName(doc.name || doc.shortName)
  return !fn || !dn || fn === dn
}

const fillBlank = <T extends object>(target: T, source: T, keys: readonly (keyof T)[]) => {
  for (const k of keys) if (blank(target[k]) && !blank(source[k])) target[k] = source[k]
}

const isHead = (v: AutoVehicle) => v.role !== 'trailer'

/**
 * Черновик и машины с данными из документов. Исходные не меняются. Нераспознанный раздел (null / нет) — без изменений.
 * Стороны — по роли: нет такой — добавляется; есть и это та же организация (sameOrganization) — заполняются её пустые поля;
 * другая организация — форма не трогается, сторона документа уходит в partyClashes (плашка «Проверьте»).
 * Гр. 44 — строка того же кода с тем же номером, иначе без номера (строка шаблона) заполняется, иначе добавляется новая.
 * Машины (аудит 30.11): пусто — список из документов; иначе строка ищется по госномеру (без пробелов, «/» и регистра),
 * затем по роли; головная из документов (грузовик или тягач) совпадает с любой головной формы, прицеп — с прицепом.
 * Совпала — дозаполняются пустые поля (тип — только при той же роли), новой строки нет. Недостающая добавляется
 * (прицеп — со ссылкой на свою голову); грузовик формы, к которому пришёл прицеп, становится тягачом;
 * вид транспорта 30/31 (или пустой) — по составу: есть прицеп — 31, нет — 30.
 */
export function mergeFromDocuments(
  draft: RecordDraft, auto: AutoPart, data: Partial<DeclarationData>, mode: GoodsMode,
): { draft: RecordDraft; auto: AutoPart; partyClashes: PartyClash[] } {
  const partyClashes: PartyClash[] = []
  const out = clone(draft)
  const outAuto = clone(auto)
  const src = dataToDraft(data)
  const docGoods = Array.isArray(data.goods) ? src.goods : []
  const hadGoods = out.goods.length > 0

  // Транзит
  const tIn = (data.transit && typeof data.transit === 'object' ? data.transit : {}) as Record<string, unknown>
  const tOut = out.transit as unknown as Record<string, unknown>
  for (const [k, v] of Object.entries(tIn)) {
    if (blank(v)) continue
    if (TOTAL_KEYS.has(k) && mode === 'add' && hadGoods && docGoods.length) continue
    if (blank(tOut[k])) tOut[k] = v
  }

  // Стороны
  for (const o of src.organizations as ReestrOrganizationInput[]) {
    const same = out.organizations.find((x) => x.role === o.role)
    if (!same) out.organizations.push(o)
    else if (sameOrganization(same, o)) fillBlank(same, o, ORG_FIELDS)
    else partyClashes.push({ role: o.role, name: o.name?.trim() || o.shortName?.trim() || null, bin: o.bin?.trim() || null })
  }

  // Перевозчик (из CMR, 09.12.2026): названного перевозчика формы не меняем; тот же по названию — дозаполняются пустые поля;
  // в форме перевозчика нет — строка из документа (в пустую строку формы или новой).
  const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase()
  for (const c of (Array.isArray(data.carriers) ? src.carriers : []) as RecordDraft['carriers']) {
    if (blank(c.name)) continue
    const named = out.carriers.filter((x) => !blank(x.name))
    const same = named.find((x) => norm(x.name) === norm(c.name))
    if (same) fillBlank(same, c, CARRIER_FIELDS)
    else if (!named.length) {
      const empty = out.carriers.find((x) => blank(x.name) && blank(x.bin))
      if (empty) fillBlank(empty, c, CARRIER_FIELDS)
      else out.carriers.push(c)
    }
  }

  // Контейнеры (из CMR, 11.12.2026): добавляются номера, которых в форме ещё нет; введённые вручную не трогаем.
  const cnum = (v: string | null | undefined) => (v ?? '').replace(/[^0-9a-z]/gi, '').toUpperCase()
  for (const c of (Array.isArray(data.containers) ? src.containers : []) as RecordDraft['containers']) {
    if (!cnum(c.containerNumber) || out.containers.some((x) => cnum(x.containerNumber) === cnum(c.containerNumber))) continue
    const empty = out.containers.find((x) => !cnum(x.containerNumber))
    if (empty) empty.containerNumber = c.containerNumber
    else out.containers.push(c)
  }

  // Товары
  if (docGoods.length) out.goods = mode === 'replace' ? docGoods : [...out.goods, ...docGoods]

  // Гр. 44
  for (const d of src.doc44 as ReestrDoc44ItemInput[]) {
    const code = d.docTypeCode
    // Сначала строка с тем же номером (аудит 30.11: иначе заполнялась пустая строка шаблона и выходил дубль), затем пустая.
    const row = out.doc44.find((x) => x.docTypeCode === code && !blank(d.docNumber) && x.docNumber?.trim() === d.docNumber?.trim())
      ?? out.doc44.find((x) => x.docTypeCode === code && blank(x.docNumber))
    if (row) fillBlank(row, d, DOC_FIELDS)
    else out.doc44.push(d)
  }

  // Машины
  const docVehicles = Array.isArray(data.vehicles) ? dataToAuto({ vehicles: data.vehicles }).vehicles : []
  if (docVehicles.length) {
    if (!outAuto.vehicles.length) outAuto.vehicles = docVehicles
    else {
      const at = new Map<number, number>()
      const used = new Set<number>()
      const list = outAuto.vehicles
      const pick = (ok: (x: AutoVehicle, j: number) => boolean) => list.findIndex((x, j) => !used.has(j) && ok(x, j))
      docVehicles.forEach((v: AutoVehicle, i) => {
        const plate = blank(v.regNumber) ? '' : normPlate(v.regNumber!)
        let j = plate ? pick((x) => isHead(x) === isHead(v) && !blank(x.regNumber) && normPlate(x.regNumber!) === plate) : -1
        if (j < 0) j = pick((x) => x.role === v.role)
        if (j < 0) j = pick((x) => isHead(x) === isHead(v))
        if (j >= 0) {
          const x = list[j]!
          if (blank(x.regNumber) && !blank(v.regNumber)) x.regNumber = v.regNumber
          if (x.role === v.role && blank(x.typeCode) && !blank(v.typeCode)) x.typeCode = v.typeCode
          if (blank(x.countryCode) && !blank(v.countryCode)) x.countryCode = v.countryCode
          if (blank(x.vin) && !blank(v.vin)) x.vin = v.vin
          used.add(j)
          at.set(i, j)
        } else {
          const head = v.headIndex != null ? at.get(v.headIndex) ?? null : null
          list.push({ ...v, headIndex: head })
          used.add(list.length - 1)
          at.set(i, list.length - 1)
        }
      })
      // Грузовик, к которому теперь прицеплен прицеп, — тягач сцепки (тип не трогаем: 303 + прицеп — допустимая связка).
      list.forEach((x, j) => {
        if (x.role === 'truck' && list.some((t) => t.role === 'trailer' && t.headIndex === j)) x.role = 'tractor'
      })
    }
    const tr = out.transit as unknown as Record<string, unknown>
    const modeNow = typeof tr.transportModeCode === 'string' ? tr.transportModeCode.trim() : ''
    if (!modeNow || modeNow === '30' || modeNow === '31') tr.transportModeCode = outAuto.vehicles.some((x) => x.role === 'trailer') ? '31' : '30'
  }
  // Водитель (из паспорта, 01.12.2026): пустые поля заполняются, заполненные не трогаются.
  if (data.driver && typeof data.driver === 'object') {
    const d = dataToAuto({ driver: data.driver }).driver
    for (const k of Object.keys(d) as (keyof typeof d)[]) if (blank(outAuto.driver[k]) && !blank(d[k])) outAuto.driver[k] = d[k]
  }
  return { draft: out, auto: outAuto, partyClashes }
}

/** Будут ли заменены товары формы (тогда — подтверждение). */
export const wouldReplaceGoods = (draft: RecordDraft, data: Partial<DeclarationData>, mode: GoodsMode): boolean =>
  mode === 'replace' && draft.goods.length > 0 && Array.isArray(data.goods) && data.goods.length > 0

// ---- Сверка документов ----

export type DocCheckKey = 'places' | 'grossKg' | 'plates'
export interface DocCheckRow { key: DocCheckKey; cmr: number | string | null; invoice: number | string | null; packing: number | string | null }

const SLOTS = ['cmr', 'invoice', 'packing'] as const
const normPlate = (v: string) => v.replace(/[\s/]+/g, '').toUpperCase()

/** Где документы разошлись: места и брутто точно (до 4 знаков), госномер — без пробелов, «/» и регистра. Одно значение — не сравниваем. */
export function documentsMismatch(check: DocumentsCheck | null | undefined): DocCheckRow[] {
  if (!check) return []
  const out: DocCheckRow[] = []
  for (const key of ['places', 'grossKg', 'plates'] as DocCheckKey[]) {
    const vals = check[key] as Record<(typeof SLOTS)[number], number | string | null> | undefined
    if (!vals) continue
    const present = SLOTS.map((s) => vals[s]).filter((v) => !blank(v))
    const norm = present.map((v) => (typeof v === 'number' ? String(Math.round(v * 10_000)) : normPlate(String(v))))
    if (new Set(norm).size > 1) out.push({ key, cmr: vals.cmr ?? null, invoice: vals.invoice ?? null, packing: vals.packing ?? null })
  }
  return out
}

// ---- Ошибки и подписи ----

export type FromDocsErrorKey = 'busy' | 'tooLarge' | 'service' | 'notFound' | 'invalid' | 'network' | 'timeout' | 'closedSubmitted' | 'closedArchived' | 'partyDeleted'
export interface FromDocsError { key: FromDocsErrorKey; params: Record<string, unknown>; text?: string; warnings?: string[] }

/** Ответ сервера → ключ broker.autoTransit.td.fromDocs.error.* (тексты на языке страницы; у 400 — ещё текст сервера). */
export function fromDocsError(e: unknown): FromDocsError {
  const r = (e as { response?: { status?: number; data?: unknown } })?.response
  const d = (r?.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  switch (r?.status) {
    case 503: return { key: 'busy', params: num(d.retryAfterMin) != null ? { min: d.retryAfterMin } : {} }
    case 413: return { key: 'tooLarge', params: num(d.limitMb) != null ? { mb: d.limitMb } : {} }
    case 404: return { key: 'notFound', params: {} }
    // Аудит 30.11: после «ТД подана», в архиве и при удалённой партии распознавание закрыто — свой текст.
    case 409: {
      const code = typeof d.code === 'string' ? d.code : ''
      const key = code === 'submitted' ? 'closedSubmitted' : code === 'archived' ? 'closedArchived' : code === 'party_deleted' ? 'partyDeleted' : 'service'
      return { key, params: {} }
    }
    case 400: {
      const text = typeof d.error === 'string' && d.error.trim() ? d.error : undefined
      const warnings = Array.isArray(d.warnings) ? d.warnings.filter((x): x is string => typeof x === 'string') : []
      return { key: 'invalid', params: {}, ...(text ? { text } : {}), ...(warnings.length ? { warnings } : {}) }
    }
    // Аудит 09.12.2026: ответа не дождались (тайм-аут запроса) — это не обрыв связи: разбор на сервере мог ещё идти.
    case undefined: case 0: return { key: (e as { code?: string })?.code === 'ECONNABORTED' ? 'timeout' : 'network', params: {} }
    default: return { key: 'service', params: {} }
  }
}

/** Подпись поля расхождения: товар — с номером с 1; остальное — ключ с «_» вместо точек (страница ищет его в локали). */
export function conflictKey(field: string): { key: string; n?: number; field?: string } {
  const m = /^goods\[(\d+)\]\.(\w+)$/.exec(field.trim())
  if (m) return { key: 'goodsItem', n: Number(m[1]) + 1, field: m[2]! }
  return { key: field.trim().replace(/[.[\]]+/g, '_').replace(/_$/, '') }
}

