import { describe, expect, it } from 'vitest'
import { dataToDraft, draftToData, residentBinError, sameRepresentative, missingLabel, missingSection, missingTarget, singleGoodsCurrency, distributePlacesByWeight, TD_SECTIONS } from '../tdModel'
import { fullData, manyGoods } from './tdFixture'

describe('tdModel: dataToDraft / draftToData', () => {
  it('круговой проход без потерь: все коллекции и скаляры транзита', () => {
    const data = fullData()
    const draft = dataToDraft(data)
    expect(draft.fields).toEqual({})
    expect(draftToData(draft)).toEqual(data)
  })

  it('упаковка товара уходит в PUT всегда: пустая — как null, заданная — как есть («нет поля ≠ null», 11.12.2026)', () => {
    const data = fullData({ goods: manyGoods(2) })
    const draft = dataToDraft(data)
    draft.goods[1]!.packageQuantity = 150
    draft.goods[1]!.packageTypeCode = 'CT'
    const back = draftToData(draft).goods
    expect(back[0]).toMatchObject({ packageQuantity: null, packageTypeCode: null })
    expect('packageQuantity' in back[0]! && 'packageTypeCode' in back[0]!).toBe(true)
    expect(back[1]).toMatchObject({ packageQuantity: 150, packageTypeCode: 'CT' })
  })

  it('300 товаров с дробными брутто и стоимостью — без потерь и округления', () => {
    const data = fullData({ goods: manyGoods(300) })
    const back = draftToData(dataToDraft(data))
    expect(back.goods).toHaveLength(300)
    expect(back.goods[299]).toEqual(data.goods[299])
    expect(back.goods[0].grossWeightKg).toBe(10.1234)
    expect(back.goods[0].customsValue).toBe(1234.5678)
  })

  it('черновик — копия: правка черновика не меняет данные ответа', () => {
    const data = fullData()
    const draft = dataToDraft(data)
    draft.goods[0].description = 'другое'
    draft.transit.departureCountryCode = '000'
    expect(data.goods[0].description).toBe('Ноутбуки')
    expect(data.transit.departureCountryCode).toBe('156')
  })

  it('неполные данные (старый или пустой JSON): пустые списки, транзит без ЖД-умолчаний', () => {
    const draft = dataToDraft({ transit: { departureCountryCode: '156' } } as never)
    expect(draft.goods).toEqual([])
    expect(draft.organizations).toEqual([])
    expect(draft.transit.departureCountryCode).toBe('156')
    expect(draft.transit.entryMethodCode).toBeNull()
    expect(draft.transit.isMultimodal).toBe(false)
    expect(draft.sealNumber).toBeNull()
    expect(dataToDraft(null).guarantees).toEqual([])
  })

  it('незнакомые поля транзита не теряются', () => {
    const data = fullData()
    ;(data.transit as unknown as Record<string, unknown>).futureField = 'x'
    expect((draftToData(dataToDraft(data)).transit as unknown as Record<string, unknown>).futureField).toBe('x')
  })
})

describe('tdModel: незаполненное', () => {
  it('раздел — из section ответа', () => {
    expect(missingSection({ key: 'organizations.consignee', section: 'organizations' })).toBe('organizations')
    expect(missingSection({ key: 'goods[2].tnvedCode', section: 'goods' })).toBe('goods')
  })

  it('section пуст или неизвестен — раздел по ключу', () => {
    expect(missingSection({ key: 'goods[2].tnvedCode', section: '' })).toBe('goods')
    expect(missingSection({ key: 'transit.departureCountryCode', section: 'x' })).toBe('main')
    expect(missingSection({ key: 'destinationCustomsOffice', section: '' })).toBe('main')
    // ЖД-раздела «Транспорт» и «Пломб» на странице ПИ нет — ведём к «Машинам и водителю».
    expect(missingSection({ key: 'transportMeans', section: '' })).toBe('vehicles')
    expect(missingSection({ key: 'identificationMeans', section: 'seals' })).toBe('seals')
    expect(missingSection({ key: 'guarantees', section: '' })).toBe('guarantees')
    expect(missingSection({ key: 'непонятно', section: '' })).toBe('main')
    // «Строка реестра» на странице ТД нет — в «Основное».
    expect(missingSection({ key: 'x', section: 'row' })).toBe('main')
  })

  it('поле для фокуса: имя и номер строки', () => {
    expect(missingTarget({ key: 'goods[2].tnvedCode', section: 'goods' })).toEqual({ field: 'tnvedCode', index: 2 })
    expect(missingTarget({ key: 'transit.departureCountryCode', section: 'main' })).toEqual({ field: 'departureCountryCode', index: 0 })
    expect(missingTarget({ key: 'organizations.consignee', section: 'organizations' })).toEqual({ field: null, index: 0 })
  })

  it('подпись: товар по номеру (с 1), известные ключи, запасная', () => {
    expect(missingLabel({ key: 'goods[2].tnvedCode', section: 'goods' })).toEqual({ key: 'goodsItem', params: { n: 3, field: 'tnvedCode' } })
    expect(missingLabel({ key: 'organizations.consignee', section: 'organizations' })).toEqual({ key: 'organizations_consignee', params: {} })
    expect(missingLabel({ key: 'transit.departureCountryCode', section: 'main' })).toEqual({ key: 'departureCountryCode', params: {} })
  })

  it('11.12.2026: ИИН/БИН лица из Казахстана — ровно 12 цифр; пункты «Не заполнено» ведут к полю', () => {
    expect(residentBinError('0207025001050', '398')).toBe(13)
    expect(residentBinError('0207025001050', 'kz')).toBe(13)
    expect(residentBinError('02070250010', null)).toBe(11)
    expect(residentBinError('02070250010A', '')).toBe(12)
    expect(residentBinError(' 020702500105 ', '398')).toBeNull()
    expect(residentBinError('0207025001050', '156')).toBeNull()
    expect(residentBinError('', '398')).toBeNull()
    expect(residentBinError(null, null)).toBeNull()

    const carrier = { key: 'carriers[1].bin', section: 'carriers' }
    expect(missingSection(carrier)).toBe('carriers')
    expect(missingTarget(carrier)).toEqual({ field: 'bin', index: 1 })
    expect(missingLabel(carrier)).toEqual({ key: 'carrierBin', params: { n: 2 } })
    const consignee = { key: 'organizations[0].bin', section: 'organizations' }
    expect(missingTarget(consignee)).toEqual({ field: 'bin', index: 0 })
    expect(missingLabel(consignee)).toEqual({ key: 'consigneeBin', params: {} })
    // Представитель по доверенности живёт в «Перевозчиках».
    expect(missingSection({ key: 'representative.fullName', section: 'unknown' })).toBe('carriers')
    expect(missingTarget({ key: 'representative.fullName', section: 'carriers' })).toEqual({ field: 'representative.fullName', index: 0 })
  })

  it('11.12.2026: тот же представитель — ФИО без регистра и лишних пробелов; ИИН, если задан у обоих', () => {
    const r = (fullName: string | null, iin: string | null = null) => ({ fullName, iin, idDoc: null, address: null })
    expect(sameRepresentative(r('Иванов Иван'), r('  ИВАНОВ   иван '))).toBe(true)
    expect(sameRepresentative(r('Иванов Иван', '000000000017'), r('Иванов Иван'))).toBe(true)
    expect(sameRepresentative(r('Иванов Иван', '000000000017'), r('Иванов Иван', '000000000025'))).toBe(false)
    expect(sameRepresentative(r('Иванов Иван'), r('Иванов Пётр'))).toBe(false)
    expect(sameRepresentative(r(' '), r(null))).toBe(false)
  })

  it('порядок разделов страницы ТД — без «Строки реестра», контейнеры отдельно', () => {
    expect(TD_SECTIONS).toEqual(['main', 'organizations', 'carriers', 'vehicles', 'seals', 'goods', 'doc44', 'packaging', 'preceding', 'guarantees', 'misc'])
  })
})

describe('tdModel: валюта документа из товаров', () => {
  it('одна валюта у всех товаров с валютой — она; разные или ни одной — null', () => {
    expect(singleGoodsCurrency([{ currency: 'cny' }, { currency: null }, { currency: 'CNY ' }] as never)).toBe('CNY')
    expect(singleGoodsCurrency([{ currency: 'USD' }, { currency: 'EUR' }] as never)).toBeNull()
    expect(singleGoodsCurrency([{ currency: '' }] as never)).toBeNull()
    expect(singleGoodsCurrency([])).toBeNull()
  })
})

describe('tdModel: места по весу', () => {
  const g = (w: number | null) => ({ grossWeightKg: w }) as never
  it('1 место на 3 товара — самому тяжёлому, остальным 0', () => {
    expect(distributePlacesByWeight([g(50), g(300), g(150)], 1)).toEqual([0, 1, 0])
  })
  it('сумма ровно равна местам партии, доли по весу', () => {
    const r = distributePlacesByWeight([g(100), g(100), g(200)], 5)!
    expect(r.reduce((a, b) => a + b, 0)).toBe(5)
    expect(r).toEqual([1, 1, 3])
  })
  it('без веса — всё первому; нет мест или товаров — null', () => {
    expect(distributePlacesByWeight([g(null), g(0)], 2)).toEqual([2, 0])
    expect(distributePlacesByWeight([g(1)], 0)).toBeNull()
    expect(distributePlacesByWeight([], 3)).toBeNull()
    expect(distributePlacesByWeight([g(1)], 1.5)).toBeNull()
  })
})
