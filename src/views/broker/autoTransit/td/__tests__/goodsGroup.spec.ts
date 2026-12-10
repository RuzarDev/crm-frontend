import { describe, expect, it } from 'vitest'
import type { ReestrGoodsItemInput } from '@/types/api'
import { DESCRIPTION_MAX, groupGoodsByCode, groupPreview } from '../goodsGroup'

const g = (o: Partial<ReestrGoodsItemInput>): ReestrGoodsItemInput => ({
  description: null, tnvedCode: null, tnvedDescription: null, countryOfOrigin: 'CN', quantity: null, unit: 'шт', unitCode: '796',
  grossWeightKg: null, netWeightKg: null, packagesCount: null, quantityTypeCode: null, customsValue: null, currency: 'USD', ...o,
})

describe('группировка товаров по коду', () => {
  it('строки с одним кодом, страной, валютой и единицей — одна позиция на месте первой, числа складываются', () => {
    const out = groupGoodsByCode([
      g({ description: 'Фильтр топливный', tnvedCode: '8421 23 000 0', quantity: 10, grossWeightKg: 12.5, packagesCount: 1, customsValue: 100 }),
      g({ description: 'Насос', tnvedCode: '8413305000', quantity: 1, customsValue: 50 }),
      g({ description: 'Фильтр масляный', tnvedCode: '8421230000', quantity: 5, grossWeightKg: 7.5, packagesCount: 0, customsValue: 55.55 }),
      g({ description: 'Фильтр топливный', tnvedCode: '8421230000', quantity: 1, grossWeightKg: null, customsValue: 0.45 }),
    ])
    expect(out.map((x) => x.description)).toEqual(['Фильтр топливный; Фильтр масляный', 'Насос'])
    expect(out[0]).toMatchObject({ quantity: 16, grossWeightKg: 20, packagesCount: 1, customsValue: 156, tnvedCode: '8421 23 000 0' })
  })

  it('упаковки складываются; вид упаковки — общий, если одинаков у всех строк, иначе пусто (11.12.2026)', () => {
    const row = (o: Partial<ReestrGoodsItemInput>) => g({ tnvedCode: '8421230000', ...o })
    const same = groupGoodsByCode([row({ packageQuantity: 100, packageTypeCode: 'CT' }), row({ packageQuantity: 50, packageTypeCode: 'ct ' })])
    expect(same[0]).toMatchObject({ packageQuantity: 150, packageTypeCode: 'CT' })
    const mixed = groupGoodsByCode([row({ packageQuantity: 100, packageTypeCode: 'CT' }), row({ packageQuantity: null, packageTypeCode: 'PX' })])
    expect(mixed[0]).toMatchObject({ packageQuantity: 100, packageTypeCode: null })
    const partly = groupGoodsByCode([row({ packageTypeCode: 'CT' }), row({})])
    expect(partly[0]).toMatchObject({ packageQuantity: null, packageTypeCode: null })
    const none = groupGoodsByCode([row({}), row({})])
    expect(none[0]).toMatchObject({ packageQuantity: null, packageTypeCode: null })
  })

  it('разные страна, валюта или единица — не сливаются; строки без кода не трогаются', () => {
    const goods = [
      g({ tnvedCode: '8421230000', countryOfOrigin: 'CN' }), g({ tnvedCode: '8421230000', countryOfOrigin: 'DE' }),
      g({ tnvedCode: '8421230000', currency: 'EUR' }), g({ tnvedCode: '8421230000', unitCode: '166', unit: 'кг' }),
      g({ description: 'без кода' }), g({ description: 'без кода' }),
    ]
    expect(groupGoodsByCode(goods)).toHaveLength(6)
    expect(groupPreview(goods)).toEqual({ lines: 0, positions: 0 })
  })

  it('предпросмотр считает строки и позиции; длинное описание обрезается до предела формы', () => {
    const long = 'Х'.repeat(600)
    const goods = [g({ tnvedCode: '1', description: long }), g({ tnvedCode: '1', description: `${long}2` }), g({ tnvedCode: '2' }), g({ tnvedCode: '2' }), g({ tnvedCode: '3' })]
    expect(groupPreview(goods)).toEqual({ lines: 4, positions: 2 })
    const out = groupGoodsByCode(goods)
    expect(out).toHaveLength(3)
    expect(out[0]!.description!.length).toBe(DESCRIPTION_MAX)
    expect(out[0]!.description!.endsWith('…')).toBe(true)
  })
})
