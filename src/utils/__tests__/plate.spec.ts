import { describe, expect, it } from 'vitest'
import { normalizePlate } from '../plate'

describe('normalizePlate', () => {
  it('слитно, латиницей, заглавными — как в КЕДЕН', () => {
    expect(normalizePlate('777 мов-02')).toBe('777MOB02')
    expect(normalizePlate('  01 a 123 bc ')).toBe('01A123BC')
    expect(normalizePlate('212AYX13')).toBe('212AYX13')
    expect(normalizePlate(null)).toBe('')
  })
})
