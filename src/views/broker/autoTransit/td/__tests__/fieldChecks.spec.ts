import { describe, expect, it } from 'vitest'
import type { FieldCheck } from '@/api/autoTransit'
import { dataToDraft } from '../tdModel'
import { checkSummary, checkViews, currentValue, sameValue } from '../fieldChecks'

const draft = () => dataToDraft({
  transit: { totalValue: 5000, grossWeightKg: 120.5, cargoPlacesCount: 10, docCurrencyCode: 'USD' } as never,
  doc44: [{ docTypeCode: '04021', docNumber: 'INV-1', docDate: '2026-11-20T00:00:00' } as never],
  organizations: [{ role: 'Получатель', bin: '990440001234', name: 'ТОО Тест' } as never],
})
const chk = (field: string, status: FieldCheck['status'], value: string | null): FieldCheck => ({ field, status, value, sources: [] })

describe('сверка полей ПИ', () => {
  it('текущее значение: итоги, инвойс гр. 44 (дата — день), БИН получателя', () => {
    const d = draft()
    expect(currentValue('transit.grossWeightKg', d)).toBe('120.5')
    expect(currentValue('doc44.invoice.number', d)).toBe('INV-1')
    expect(currentValue('doc44.invoice.date', d)).toBe('2026-11-20')
    expect(currentValue('organizations.consignee', d)).toBe('990440001234')
    expect(currentValue('organizations.consignor', d)).toBeNull()
  })

  it('сравнение: числа с точностью, номера без регистра и знаков', () => {
    expect(sameValue('120.5', '120.50')).toBe(true)
    expect(sameValue('inv 1', 'INV-1')).toBe(true)
    expect(sameValue('10', '12')).toBe(false)
  })

  it('изменённое вручную поле — без статуса; сводка считает по статусам; поля вне списка не показываются', () => {
    const d = draft()
    d.transit.cargoPlacesCount = 17 as never
    const views = checkViews([
      chk('transit.grossWeightKg', 'confirmed', '120.5'),
      chk('transit.cargoPlacesCount', 'conflict', '10'),
      chk('transit.totalValue', 'single', '5000'),
      chk('doc44.cmr.number', 'single', 'X'),
    ], d)
    expect(views.map((v) => [v.field, v.manual])).toEqual([
      ['transit.totalValue', false], ['transit.grossWeightKg', false], ['transit.cargoPlacesCount', true],
    ])
    expect(checkSummary(views)).toEqual({ confirmed: 1, single: 1, conflict: 0, manual: 1 })
  })
})
