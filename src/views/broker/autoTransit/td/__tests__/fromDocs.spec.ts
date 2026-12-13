import { describe, expect, it } from 'vitest'
import type { DeclarationData, DocumentsCheck, TruckFile } from '@/api/autoTransit'
import { good } from '@/views/broker/transit/record/__tests__/recordFixture'
import { dataToAuto, dataToDraft } from '../tdModel'
import { conflictKey, defaultSelected, documentsMismatch, fromDocsError, isOtherPdf, isOtherPhoto, mergeFromDocuments, pickableFiles, recognizedFile } from '../fromDocs'

// «Заполнить из документов» (очередь 3, спека 5.2): слияние с формой — пустое заполняется, заполненное не трогается.
const org = (role: string, o: Record<string, string | null> = {}) => ({
  role, subjectType: null, bin: null, name: null, shortName: null, address: null, phone: null, email: null, ...o,
})
const doc = (code: string, number: string | null, date: string | null = null) => ({ docTypeCode: code, docTypeName: null, docNumber: number, docDate: date })

describe('fromDocs: слияние', () => {
  const data = (): Partial<DeclarationData> => ({
    transit: { docCurrencyCode: 'USD', totalValue: 1000, cargoPlacesCount: 10, grossWeightKg: 500.5, goodsQuantity: 2 } as never,
    organizations: [org('Отправитель', { name: 'SHIPPER LTD', address: 'Urumqi' }), org('Получатель', { name: 'ТОО «Док»', bin: '123456789012', address: 'Алматы' })],
    goods: [good({ description: 'Из документа 1' }), good({ description: 'Из документа 2' })],
    vehicles: [
      { role: 'tractor', typeCode: '303', regNumber: 'A111AA', countryCode: null, vin: null, headIndex: null },
      { role: 'trailer', typeCode: '312', regNumber: 'B222BB', countryCode: null, vin: null, headIndex: 0 },
    ],
    doc44: [doc('04021', 'INV-1', '2026-11-20T00:00:00'), doc('02015', 'CMR-9')],
  })

  it('перевозчик из CMR (09.12): в пустую форму — добавляется, тот же — дозаполняется, другой названный — не меняется', () => {
    const carrier = (o: Record<string, string | null> = {}) => ({ role: 'Перевозчик', subjectType: null, bin: null, name: null, countryCode: null, phone: null, email: null, ...o })
    const docs: Partial<DeclarationData> = { carriers: [carrier({ name: 'ИП Карго', countryCode: 'KZ' })] as never }
    const auto = dataToAuto({})
    const empty = mergeFromDocuments(dataToDraft({}), auto, docs, 'add').draft.carriers
    expect(empty).toHaveLength(1)
    expect(empty[0]).toMatchObject({ name: 'ИП Карго', countryCode: 'KZ' })
    const same = mergeFromDocuments(dataToDraft({ carriers: [carrier({ name: 'ип карго', bin: '123' })] as never }), auto, docs, 'add').draft.carriers
    expect(same).toHaveLength(1)
    expect(same[0]).toMatchObject({ name: 'ип карго', bin: '123', countryCode: 'KZ' })
    const other = mergeFromDocuments(dataToDraft({ carriers: [carrier({ name: 'ТОО Другой' })] as never }), auto, docs, 'add').draft.carriers
    expect(other).toHaveLength(1)
    expect(other[0]).toMatchObject({ name: 'ТОО Другой', countryCode: null })
  })

  it('пустые поля заполняются, заполненные не трогаются', () => {
    const draft = dataToDraft({
      transit: { docCurrencyCode: 'EUR', totalValue: null } as never,
      organizations: [org('Получатель', { name: 'ТОО «Своё»', bin: null })],
      doc44: [doc('04021', null), doc('02015', 'CMR-OLD')],
    })
    const auto = dataToAuto({ vehicles: [{ role: 'tractor', typeCode: '303', regNumber: null, countryCode: 'KZ', vin: '-', headIndex: null }] })
    const out = mergeFromDocuments(draft, auto, data(), 'add')
    expect(out.draft.transit.docCurrencyCode).toBe('EUR')
    expect(out.draft.transit.totalValue).toBe(1000)
    // Получатель в документах — другая организация («Док» ≠ «Своё»): форма не тронута, расхождение — в partyClashes (аудит 30.11).
    expect(out.draft.organizations).toEqual([
      org('Получатель', { name: 'ТОО «Своё»' }),
      org('Отправитель', { name: 'SHIPPER LTD', address: 'Urumqi' }),
    ])
    expect(out.partyClashes).toEqual([{ role: 'Получатель', name: 'ТОО «Док»', bin: '123456789012' }])
    // Строка инвойса шаблона без номера заполнилась; CMR с другим номером — не тронут, документа добавлен рядом.
    expect(out.draft.doc44.map((d) => [d.docTypeCode, d.docNumber, d.docDate])).toEqual([
      ['04021', 'INV-1', '2026-11-20T00:00:00'], ['02015', 'CMR-OLD', null], ['02015', 'CMR-9', null],
    ])
    // Тягач: госномер заполнен, страна осталась; прицепа не было — добавлен со ссылкой на тягач.
    expect(out.auto.vehicles).toEqual([
      { role: 'tractor', typeCode: '303', regNumber: 'A111AA', countryCode: 'KZ', vin: '-', headIndex: null },
      { role: 'trailer', typeCode: '312', regNumber: 'B222BB', countryCode: null, vin: null, headIndex: 0 },
    ])
    expect(out.draft.goods.map((g) => g.description)).toEqual(['Из документа 1', 'Из документа 2'])
    // Исходные не меняются.
    expect(draft.organizations).toHaveLength(1)
    expect(auto.vehicles[0]!.regNumber).toBeNull()
  })

  it('гр. 44: есть строка с тем же номером — дозаполняется она, пустая строка шаблона не трогается (аудит 30.11)', () => {
    const draft = dataToDraft({ transit: {} as never, doc44: [doc('04021', null), doc('04021', 'INV-1')] })
    const out = mergeFromDocuments(draft, dataToAuto(null), { doc44: [doc('04021', 'INV-1', '2026-11-20T00:00:00')] }, 'add')
    expect(out.draft.doc44.map((d) => [d.docTypeCode, d.docNumber, d.docDate])).toEqual([
      ['04021', null, null], ['04021', 'INV-1', '2026-11-20T00:00:00'],
    ])
  })

  it('товары: «добавить» — в конец, итоги из документов при своих товарах не подставляются; «заменить» — целиком', () => {
    const draft = dataToDraft({ goods: [good({ description: 'Своё' })], transit: {} as never })
    const auto = dataToAuto(null)
    const added = mergeFromDocuments(draft, auto, data(), 'add')
    expect(added.draft.goods.map((g) => g.description)).toEqual(['Своё', 'Из документа 1', 'Из документа 2'])
    expect(added.draft.transit.grossWeightKg).toBeNull()
    expect(added.draft.transit.docCurrencyCode).toBe('USD')
    const replaced = mergeFromDocuments(draft, auto, data(), 'replace')
    expect(replaced.draft.goods.map((g) => g.description)).toEqual(['Из документа 1', 'Из документа 2'])
    expect(replaced.draft.transit.grossWeightKg).toBe(500.5)
  })

  it('товары из документов приносят количество и вид упаковки (11.12.2026)', () => {
    const fromDocs: Partial<DeclarationData> = { goods: [good({ description: 'Мышь', packagesCount: 4, packageQuantity: 150, packageTypeCode: 'CT' })] }
    const draft = dataToDraft({ goods: [good({ description: 'Своё', packageQuantity: 7, packageTypeCode: 'PX' })], transit: {} as never })
    const added = mergeFromDocuments(draft, dataToAuto(null), fromDocs, 'add').draft.goods
    expect(added.map((g) => [g.packagesCount, g.packageQuantity, g.packageTypeCode])).toEqual([[null, 7, 'PX'], [4, 150, 'CT']])
    const replaced = mergeFromDocuments(draft, dataToAuto(null), fromDocs, 'replace').draft.goods
    expect(replaced.map((g) => [g.packagesCount, g.packageQuantity, g.packageTypeCode])).toEqual([[4, 150, 'CT']])
  })

  it('стороны: то же название (без кавычек, регистра и формы) или тот же БИН — пустые поля дописываются', () => {
    const draft = dataToDraft({
      organizations: [org('Получатель', { name: 'тоо "ДОК"' }), org('Отправитель', { name: 'Другое имя', bin: '123456789012' })],
    })
    const out = mergeFromDocuments(draft, dataToAuto(null), {
      organizations: [org('Получатель', { name: 'ТОО «Док»', bin: '111111111111', address: 'Алматы' }), org('Отправитель', { name: 'SHIPPER LTD', bin: '123 456 789 012', address: 'Urumqi' })],
    }, 'add')
    expect(out.draft.organizations).toEqual([
      org('Получатель', { name: 'тоо "ДОК"', bin: '111111111111', address: 'Алматы' }),
      org('Отправитель', { name: 'Другое имя', bin: '123456789012', address: 'Urumqi' }),
    ])
    expect(out.partyClashes).toEqual([])
  })

  it('стороны: другой БИН при пустом названии формы — не дописывается, предупреждение', () => {
    const draft = dataToDraft({ organizations: [org('Получатель', { bin: '111111111111' })] })
    const out = mergeFromDocuments(draft, dataToAuto(null), { organizations: [org('Получатель', { name: 'ТОО «Бета»', bin: '222222222222', address: 'Алматы' })] }, 'add')
    expect(out.draft.organizations).toEqual([org('Получатель', { bin: '111111111111' })])
    expect(out.partyClashes).toEqual([{ role: 'Получатель', name: 'ТОО «Бета»', bin: '222222222222' }])
  })

  it('машины: в форме тягач+прицеп, в документах один грузовик с тем же госномером — дубля нет', () => {
    const auto = dataToAuto({ vehicles: [
      { role: 'tractor', typeCode: null, regNumber: 'KZ123ABC', countryCode: 'KZ', vin: '-', headIndex: null },
      { role: 'trailer', typeCode: '319', regNumber: 'KZ45AB', countryCode: 'KZ', vin: '-', headIndex: 0 },
    ] })
    const out = mergeFromDocuments(dataToDraft({ transit: { transportModeCode: '31' } as never }), auto, {
      vehicles: [{ role: 'truck', typeCode: '303', regNumber: 'kz 123 abc', countryCode: null, vin: null, headIndex: null }],
    }, 'add')
    // Роль другая — тип 303 из документа (догадка по одному номеру) тягачу не ставится.
    expect(out.auto.vehicles).toEqual(auto.vehicles)
    expect(out.draft.transit.transportModeCode).toBe('31')
  })

  it('машины: в форме одиночный грузовик, в документах тягач+прицеп — грузовик становится тягачом, прицеп к нему, вид 31', () => {
    const auto = dataToAuto({ vehicles: [{ role: 'truck', typeCode: '303', regNumber: 'A111AA', countryCode: 'KZ', vin: '-', headIndex: null }] })
    const out = mergeFromDocuments(dataToDraft({ transit: { transportModeCode: '30' } as never }), auto, {
      vehicles: [
        { role: 'tractor', typeCode: null, regNumber: 'A111AA', countryCode: null, vin: null, headIndex: null },
        { role: 'trailer', typeCode: null, regNumber: 'B222BB', countryCode: null, vin: null, headIndex: 0 },
      ],
    }, 'add')
    expect(out.auto.vehicles).toEqual([
      { role: 'tractor', typeCode: '303', regNumber: 'A111AA', countryCode: 'KZ', vin: '-', headIndex: null },
      { role: 'trailer', typeCode: null, regNumber: 'B222BB', countryCode: null, vin: null, headIndex: 0 },
    ])
    expect(out.auto.vehicles.filter((v) => v.role !== 'trailer')).toHaveLength(1)
    expect(out.draft.transit.transportModeCode).toBe('31')
  })

  it('машины: вид транспорта не из 30/31 не трогается; госномер совпал — пустые поля дописываются', () => {
    const auto = dataToAuto({ vehicles: [{ role: 'tractor', typeCode: null, regNumber: 'A111AA', countryCode: null, vin: '-', headIndex: null }] })
    const out = mergeFromDocuments(dataToDraft({ transit: { transportModeCode: '40' } as never }), auto, {
      vehicles: [{ role: 'tractor', typeCode: '307', regNumber: 'A111AA', countryCode: 'CN', vin: null, headIndex: null }],
    }, 'add')
    expect(out.auto.vehicles).toEqual([{ role: 'tractor', typeCode: '307', regNumber: 'A111AA', countryCode: 'CN', vin: '-', headIndex: null }])
    expect(out.draft.transit.transportModeCode).toBe('40')
  })

  it('водитель и VIN из паспорта и техпаспорта (01.12.2026): пустое заполняется, заполненное не трогается', () => {
    const auto = dataToAuto({
      vehicles: [{ role: 'tractor', typeCode: null, regNumber: 'A111AA', countryCode: null, vin: null, headIndex: null }],
      driver: { fullName: 'СВОЁ ФИО', countryCode: null, docKindCode: null, docNumber: null, personalNumber: null },
    })
    const out = mergeFromDocuments(dataToDraft({}), auto, {
      vehicles: [{ role: 'tractor', typeCode: null, regNumber: 'A111AA', countryCode: 'KZ', vin: 'TESTVIN0000000001', headIndex: null }],
      driver: { fullName: 'TESTOV TEST', countryCode: 'KZ', docKindCode: '22', docNumber: 'N0000001', personalNumber: null },
    }, 'add')
    expect(out.auto.vehicles[0]).toMatchObject({ countryCode: 'KZ', vin: 'TESTVIN0000000001' })
    expect(out.auto.driver).toEqual({ fullName: 'СВОЁ ФИО', countryCode: 'KZ', docKindCode: '22', docNumber: 'N0000001', personalNumber: null })
    expect(auto.driver.docNumber).toBeNull()
  })

  it('нераспознанные разделы (null) ничего не меняют', () => {
    const draft = dataToDraft({ goods: [good({ description: 'Своё' })] })
    const out = mergeFromDocuments(draft, dataToAuto(null), { transit: null as never, goods: null as never, organizations: null as never, vehicles: null as never, doc44: null as never }, 'replace')
    expect(out.draft.goods.map((g) => g.description)).toEqual(['Своё'])
    expect(out.auto.vehicles).toEqual([])
  })
})

describe('fromDocs: сверка документов', () => {
  const check = (o: Partial<DocumentsCheck> = {}): DocumentsCheck => ({
    places: { cmr: 10, invoice: 10, packing: 10 }, grossKg: { cmr: 500, invoice: 500, packing: null }, plates: { cmr: 'A111AA / B222BB', invoice: null, packing: null }, ...o,
  })
  it('сходятся — пусто; расхождение точное (0,5 кг) и госномер без пробелов и регистра', () => {
    expect(documentsMismatch(check())).toEqual([])
    expect(documentsMismatch(check({ grossKg: { cmr: 19000, invoice: 19000.5, packing: null } }))).toEqual([
      { key: 'grossKg', cmr: 19000, invoice: 19000.5, packing: null },
    ])
    expect(documentsMismatch(check({ plates: { cmr: 'a111aa / b222bb', invoice: 'A 111 AA/B222BB', packing: 'A999' } }))).toEqual([
      { key: 'plates', cmr: 'a111aa / b222bb', invoice: 'A 111 AA/B222BB', packing: 'A999' },
    ])
    expect(documentsMismatch(null)).toEqual([])
  })
})

describe('fromDocs: выбор файлов и ошибки', () => {
  const f = (id: string, o: Partial<TruckFile> = {}): TruckFile => ({
    id, partyId: 'p1', kind: 'cmr', stamped: false, visibleToRecipient: false, fileName: `${id}.pdf`, sizeBytes: 1, uploadedBy: null, uploadedAtUtc: '', ...o,
  })
  it('файлы партии и общие машины, без возвращённых и чужих; по умолчанию — CMR, инвойс, упаковочный, паспорта', () => {
    const files = [f('a'), f('b', { partyId: null, kind: 'invoice' }), f('c', { partyId: 'p2' }), f('d', { returned: true }), f('e', { kind: 'driverPassport', partyId: null }), f('g', { kind: 'packingList' })]
    const list = pickableFiles(files, 'p1')
    expect(list.map((x) => x.id)).toEqual(['a', 'g', 'b', 'e'])
    expect(defaultSelected(list)).toEqual(['a', 'g', 'b', 'e'])
  })
  it('PDF и фото «Прочее» распознаются и отмечены по умолчанию; другой формат — нет', () => {
    const combined = f('m', { kind: 'other', fileName: '261205-857-A-PDF合并.PDF' })
    const photo = f('p', { kind: 'other', fileName: 'IMG_1.jpg' })
    expect([recognizedFile(combined), recognizedFile(photo), isOtherPdf(photo), isOtherPhoto(photo)]).toEqual([true, true, false, true])
    // Excel и Word «Прочее» (09.12, реальные пакеты: инвойс в .xlsx) тоже распознаются; архив — нет
    expect(recognizedFile(f('x', { kind: 'other', fileName: 'invoice.XLSX' }))).toBe(true)
    expect(recognizedFile(f('x', { kind: 'other', fileName: 'notes.docx' }))).toBe(true)
    // старый Word (14.12: 4 CMR из 55 реальных файлов были .doc)
    expect(recognizedFile(f('x', { kind: 'other', fileName: 'CMR.DOC' }))).toBe(true)
    expect(recognizedFile(f('x', { kind: 'other', fileName: 'docs.zip' }))).toBe(false)
    // всё распознаваемое отмечено: фото КПП с камеры сохраняется как «Прочее» (09.12)
    expect(defaultSelected([combined, photo, f('e', { kind: 'driverPassport' })])).toEqual(['m', 'p', 'e'])
    expect(defaultSelected([f('a'), combined, f('x', { kind: 'other', fileName: 'docs.zip' })])).toEqual(['a', 'm'])
  })
  it('ошибки: занят — минуты, велик — МБ, прочие — свои ключи', () => {
    expect(fromDocsError(Object.assign(new Error(), { response: { status: 503, data: { title: 'AiExtraction.Busy', retryAfterMin: 3 } } })))
      .toEqual({ key: 'busy', params: { min: 3 } })
    expect(fromDocsError(Object.assign(new Error(), { response: { status: 413, data: { limitMb: 60 } } }))).toEqual({ key: 'tooLarge', params: { mb: 60 } })
    // Аудит 30.11: 409 — свой текст по коду.
    const c = (code: string) => fromDocsError(Object.assign(new Error(), { response: { status: 409, data: { code } } })).key
    expect([c('submitted'), c('archived'), c('party_deleted'), c('other')]).toEqual(['closedSubmitted', 'closedArchived', 'partyDeleted', 'service'])
    expect(fromDocsError(Object.assign(new Error(), { response: { status: 502, data: {} } }))).toEqual({ key: 'service', params: {} })
    // Аудит 09.12: тайм-аут запроса — не «нет связи».
    expect(fromDocsError(Object.assign(new Error(), { code: 'ECONNABORTED' })).key).toBe('timeout')
    expect(fromDocsError(new Error('Network Error')).key).toBe('network')
    expect(fromDocsError(Object.assign(new Error(), { response: { status: 404, data: '' } }))).toEqual({ key: 'notFound', params: {} })
    expect(fromDocsError(Object.assign(new Error(), { response: { status: 400, data: { error: 'Среди выбранных нет документов', warnings: ['«p.jpg» пропущен.'] } } })))
      .toEqual({ key: 'invalid', params: {}, text: 'Среди выбранных нет документов', warnings: ['«p.jpg» пропущен.'] })
    expect(fromDocsError(new Error('net'))).toEqual({ key: 'network', params: {} })
  })
  it('ключ подписи расхождения', () => {
    expect(conflictKey('goods[2].grossWeightKg')).toEqual({ key: 'goodsItem', n: 3, field: 'grossWeightKg' })
    expect(conflictKey('doc44.invoice.number')).toEqual({ key: 'doc44_invoice_number' })
    expect(conflictKey('seller_inn')).toEqual({ key: 'seller_inn' })
  })
})
