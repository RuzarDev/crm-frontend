import { describe, expect, it } from 'vitest'
import { good } from '@/views/broker/transit/record/__tests__/recordFixture'
import { KEDEN_GOODS_COLUMNS, KEDEN_GOODS_HEADER, kedenGoodsCheck, kedenGoodsFileName, kedenGoodsRows, kedenGoodsTsv, kedenGoodsXlsx, type KedenGoodsSource } from '../kedenGoods'

const full = (o: Partial<Parameters<typeof good>[0]> = {}) => good({
  tnvedCode: '0101210000', description: 'Лошади', countryOfOrigin: 'DE', quantity: 2, unitCode: '796', grossWeightKg: 0.125, netWeightKg: 0.1,
  packagesCount: 3, customsValue: 1234.5, currency: 'USD', ...o,
})
const src = (goods = [full()], o: Partial<KedenGoodsSource> = {}): KedenGoodsSource => ({ goods, packages: [{ packagingInfoKindCode: null, packageTypeCode: 'PK', packageCount: null, description: null }], containers: [], ...o })

describe('kedenGoodsRows', () => {
  it('строка заголовков и 11 столбцов — как в файле декларантов (11.12.2026)', () => {
    expect(kedenGoodsRows(src()).header).toEqual([
      'код', 'наим', 'ВЕС', 'сумма', 'количество груз мест', 'вид упак', 'валюта', 'признак', 'информац об упак', 'вид инфо об упак', 'коли упак',
    ])
    expect(KEDEN_GOODS_HEADER).toHaveLength(11)
    expect(KEDEN_GOODS_COLUMNS.map((c) => c.key)).toEqual([
      'code', 'description', 'gross', 'value', 'places', 'packageKind', 'currency', 'sign', 'packed', 'packInfoKind', 'packagesCount',
    ])
    expect(KEDEN_GOODS_COLUMNS[1]!.kedenType).toBe('*Коммерческое описание товара')
  })

  it('строка примера декларантов: мест 4 (CMR), упаковок 150 (упаковочный лист), вид упаковки товара', () => {
    const g = full({ tnvedCode: '847160', description: 'M15 Wireless', grossWeightKg: 71, customsValue: 1590, packagesCount: 4, packageQuantity: 150, packageTypeCode: 'pk' })
    expect(kedenGoodsRows(src([g])).rows[0]).toEqual(['847160', 'M15 Wireless', '71', '1590', '4', 'PK', 'USD', '1', '1', '0', '150'])
  })

  it('числа без округления; нетто, количество и страна не выгружаются; упаковок не задано — столько же, сколько мест', () => {
    const [row] = kedenGoodsRows(src()).rows
    expect(row).toEqual(['0101210000', 'Лошади', '0.125', '1234.5', '3', 'PK', 'USD', '1', '1', '0', '3'])
  })

  it('нет мест и упаковок — без упаковки, пустые ячейки; код — только цифры', () => {
    const [row] = kedenGoodsRows(src([full({ packagesCount: null, tnvedCode: '0101 21.0000' })])).rows
    expect(row![0]).toBe('0101210000')
    expect(row!.slice(4)).toEqual(['', '', 'USD', '1', '0', '0', ''])
  })

  it('вид упаковки: свой у товара → единственный в «Упаковке» → по умолчанию PK, у техники своим ходом UN с «0»', () => {
    const two = [
      { packagingInfoKindCode: null, packageTypeCode: 'CT', packageCount: 1, description: null },
      { packagingInfoKindCode: null, packageTypeCode: 'BG', packageCount: 2, description: null },
    ]
    const kind = (g: ReturnType<typeof full>, packages: KedenGoodsSource['packages']) => kedenGoodsRows(src([g], { packages })).rows[0]!.slice(5, 11)
    expect(kind(full({ packageTypeCode: 'PX', packageQuantity: 20 }), [two[0]!])).toEqual(['PX', 'USD', '1', '1', '0', '20'])
    expect(kind(full(), [two[0]!])).toEqual(['CT', 'USD', '1', '1', '0', '3'])
    expect(kind(full(), two)).toEqual(['PK', 'USD', '1', '1', '0', '3'])
    expect(kind(full(), [])).toEqual(['PK', 'USD', '1', '1', '0', '3'])
    expect(kind(full({ tnvedCode: '8703239083', packagesCount: 1 }), [])).toEqual(['UN', 'USD', '1', '0', '0', '1'])
    // 11.12.2026: «единица — UN» — как у техники: «0», вид UN и количество.
    expect(kind(full({ packageTypeCode: 'un', packageQuantity: 7 }), [])).toEqual(['UN', 'USD', '1', '0', '0', '7'])
  })

  it('без упаковки (NE, NF, NG): вид упаковки, вид информации и количество упаковок пустые, «информац об упак» = 0', () => {
    const tail = (g: ReturnType<typeof full>, packages: KedenGoodsSource['packages'] = []) => kedenGoodsRows(src([g], { packages })).rows[0]!.slice(4, 11)
    expect(tail(full({ packageTypeCode: 'NE' }))).toEqual(['3', '', 'USD', '1', '0', '', ''])
    expect(tail(full({ packageTypeCode: 'ne', packageQuantity: 5 }))).toEqual(['3', '', 'USD', '1', '0', '', ''])
    expect(tail(full({ packageTypeCode: 'NF' }))).toEqual(['3', '', 'USD', '1', '0', '', ''])
    // «Без упаковки» задано в разделе «Упаковка», у товара своего вида нет.
    expect(tail(full(), [{ packagingInfoKindCode: null, packageTypeCode: 'NE', packageCount: null, description: null }])).toEqual(['3', '', 'USD', '1', '0', '', ''])
  })

  it('вид транспорта 90: информация об упаковке 0, вид и количество упаковок пустые, места остаются', () => {
    const g = full({ packagesCount: 2, packageQuantity: 150, packageTypeCode: 'CT' })
    const row = kedenGoodsRows(src([g], { transit: { docCurrencyCode: 'USD', transportModeCode: '90' } })).rows[0]!
    expect(row.slice(4)).toEqual(['2', '', 'USD', '1', '0', '0', ''])
  })
})

describe('kedenGoodsTsv', () => {
  it('тот же формат, что у файла: строка заголовков и товары; табуляции и переводы строк внутри значений — пробел', () => {
    const tsv = kedenGoodsTsv(kedenGoodsRows(src([full({ description: 'А\tБ\nВ' })])))
    const lines = tsv.split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toBe(KEDEN_GOODS_HEADER.join('\t'))
    const cells = lines[1]!.split('\t')
    expect(cells).toHaveLength(11)
    expect(cells[1]).toBe('А Б В')
  })
})

describe('kedenGoodsXlsx', () => {
  it('первая строка — заголовки; все ячейки текстом: код с нулём остаётся строкой, числа без округления', async () => {
    const blob = await kedenGoodsXlsx(kedenGoodsRows(src()))
    const XLSX = await import('xlsx')
    const wb = XLSX.read(new Uint8Array(await new Promise<ArrayBuffer>((res) => { const r = new FileReader(); r.onload = () => res(r.result as ArrayBuffer); r.readAsArrayBuffer(blob) })), { type: 'array' })
    const ws = wb.Sheets[wb.SheetNames[0]!]!
    expect(wb.SheetNames).toEqual(['Товары', 'Схема'])
    expect(ws.A1).toMatchObject({ t: 's', v: 'код' })
    expect(ws.K1).toMatchObject({ t: 's', v: 'коли упак' })
    expect(ws.L1).toBeUndefined()
    expect(ws.A2).toMatchObject({ t: 's', v: '0101210000' })
    expect(ws.C2).toMatchObject({ t: 's', v: '0.125' })
    expect(ws.D2).toMatchObject({ t: 's', v: '1234.5' })
    expect(ws.J2).toMatchObject({ t: 's', v: '0' })
    expect(ws.A3).toBeUndefined()
    const sch = wb.Sheets['Схема']!
    expect(sch.A1).toMatchObject({ v: '№ столбца' })
    expect(sch.B3).toMatchObject({ v: 'наим' })
    expect(sch.D3).toMatchObject({ v: '*Коммерческое описание товара' })
    expect(sch.D12).toMatchObject({ v: '*Количество упаковок' })
    expect(sch.A13).toBeUndefined()
  })
})

describe('kedenGoodsCheck', () => {
  it('единица количества не проверяется: количество берут из упаковочного листа как есть (ответ декларанта 30.11)', () => {
    const goods = [full(), full({ unitCode: null, unit: 'кг' }), full({ unitCode: null, unit: 'кор' })]
    const { errors, warnings } = kedenGoodsCheck(src(goods))
    expect(errors).toEqual([])
    expect(warnings).toEqual([])
  })

  it('нет товаров — ошибка', () => {
    expect(kedenGoodsCheck(src([])).errors.map((e) => e.key)).toEqual(['noGoods'])
  })
  it('код 8708 — ошибка, номера товаров в пункте', () => {
    const { errors } = kedenGoodsCheck(src([full(), full({ tnvedCode: '8708' })]))
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatchObject({ key: 'codeShort', numbers: [2] })
  })
  it('1001 товар — ошибка «разделите партию»', () => {
    const { errors } = kedenGoodsCheck(src(Array.from({ length: 1001 }, () => full())))
    expect(errors.find((e) => e.key === 'tooMany')?.text).toContain('разделите партию')
    expect(kedenGoodsCheck(src(Array.from({ length: 1000 }, () => full()))).errors).toEqual([])
  })
  it('без описания, брутто, стоимости, валюты — по ошибке на вид', () => {
    const { errors } = kedenGoodsCheck(src([full({ description: ' ', grossWeightKg: null, customsValue: null, currency: null })]))
    expect(errors.map((e) => e.key).sort()).toEqual(['noCurrency', 'noDescription', 'noGross', 'noValue'])
  })
  it('код 6–9 знаков — предупреждение; итоги не сходятся — предупреждение', () => {
    const totals = { places: { goods: 3, party: 4 }, grossKg: { goods: 0.125, party: 0.125 }, value: { goods: 1234.5, party: 1234.5 } }
    const r = kedenGoodsCheck(src([full({ tnvedCode: '010121' })]), totals)
    expect(r.errors).toEqual([])
    expect(r.warnings.map((w) => w.key)).toEqual(['codeNot10', 'totals'])
    expect(r.warnings[1]).toMatchObject({ totalsKey: 'places' })
  })
  it('нет количества в доп. ед. и нетто — не ошибка и не предупреждение: в файл декларантов они не идут (11.12.2026)', () => {
    const r = kedenGoodsCheck(src([full(), full({ quantity: null, netWeightKg: null }), full({ quantity: 0 })]))
    expect(r).toEqual({ errors: [], warnings: [] })
  })
  it('валюта товара пуста — берётся валюта ТД; ошибка только если нет ни у товара, ни у ТД', () => {
    const noCur = full({ currency: null })
    expect(kedenGoodsRows(src([noCur], { transit: { docCurrencyCode: 'CNY' } })).rows[0]![6]).toBe('CNY')
    expect(kedenGoodsRows(src([full({ currency: 'USD' })], { transit: { docCurrencyCode: 'CNY' } })).rows[0]![6]).toBe('USD')
    expect(kedenGoodsCheck(src([noCur], { transit: { docCurrencyCode: 'CNY' } })).errors).toEqual([])
    expect(kedenGoodsCheck(src([noCur], { transit: { docCurrencyCode: ' ' } })).errors.map((e) => e.key)).toEqual(['noCurrency'])
    expect(kedenGoodsCheck(src([noCur])).errors.map((e) => e.key)).toEqual(['noCurrency'])
  })
  it('чистый набор — без ошибок и предупреждений', () => {
    expect(kedenGoodsCheck(src())).toEqual({ errors: [], warnings: [] })
  })
})

describe('kedenGoodsFileName', () => {
  it('госномер и партия; неудобные символы заменены', () => {
    expect(kedenGoodsFileName('123 ASD/12', 3)).toBe('Товары-КЕДЕН-123_ASD_12-3.xlsx')
    expect(kedenGoodsFileName(null, null)).toBe('Товары-КЕДЕН.xlsx')
  })
})

describe('kedenGoodsCheck: вид упаковки', () => {
  it('«Упаковка» пуста — не ошибка: вид по умолчанию, как в плане черновика КЕДЕН (было noPackageKind до 11.12.2026)', () => {
    expect(kedenGoodsCheck(src([full()], { packages: [] })).errors).toEqual([])
    expect(kedenGoodsRows(src([full()], { packages: [] })).rows[0]![5]).toBe('PK')
  })
})

describe('места: товары в общем месте (решение владельца 30.11)', () => {
  it('0 мест рядом с товаром с местами — «с упаковкой» с видом, без количества упаковок; предупреждение sharedPlace', () => {
    const d = src([full({ packagesCount: 1 }), full({ packagesCount: 0 }), full({ packagesCount: 0, packageQuantity: 30 })])
    const rows = kedenGoodsRows(d).rows.map((r) => [r[4], r[5], r[8], r[10]])
    expect(rows[0]).toEqual(['1', 'PK', '1', '1'])
    expect(rows[1]).toEqual(['0', 'PK', '1', ''])
    expect(rows[2]).toEqual(['0', 'PK', '1', '30'])   // свои упаковки у товара в общем месте
    const r = kedenGoodsCheck(d)
    expect(r.warnings.find((x) => x.key === 'sharedPlace')?.numbers).toEqual([2, 3])
    expect(r.errors).toEqual([])
  })
  it('вид транспорта 90 — про общее место не предупреждаем', () => {
    const d = src([full({ packagesCount: 1 }), full({ packagesCount: 0 })], { transit: { transportModeCode: '90' } })
    expect(kedenGoodsCheck(d).warnings).toEqual([])
  })
})

describe('места: обязательный столбец (аудит 30.11)', () => {
  it('пустые места (null) — ошибка noPlaces только у этого товара', () => {
    const r = kedenGoodsCheck(src([full({ packagesCount: 2 }), full({ packagesCount: null }), full({ packagesCount: 0 })]))
    expect(r.errors.find((x) => x.key === 'noPlaces')?.numbers).toEqual([2])
  })
  it('мест нет ни у одного товара — ошибка у всех', () => {
    const r = kedenGoodsCheck(src([full({ packagesCount: 0 }), full({ packagesCount: null })]))
    expect(r.errors.find((x) => x.key === 'noPlaces')?.numbers).toEqual([1, 2])
  })
  it('0 мест рядом с товаром с местами — не ошибка', () => {
    const r = kedenGoodsCheck(src([full({ packagesCount: 1 }), full({ packagesCount: 0 })]))
    expect(r.errors.find((x) => x.key === 'noPlaces')).toBeUndefined()
  })
})
