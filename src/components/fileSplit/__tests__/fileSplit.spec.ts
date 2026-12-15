import { describe, expect, it } from 'vitest'
import { leftoverPages, pagesText, parsePages, validateParts } from '../fileSplit'

describe('fileSplit: страницы', () => {
  it('разбирает диапазоны и сохраняет порядок', () => {
    expect(parsePages('1-3, 5')).toEqual([1, 2, 3, 5])
    expect(parsePages('4,2')).toEqual([4, 2])
    expect(parsePages('2–3')).toEqual([2, 3])
    expect(parsePages('a')).toBeNull()
    expect(parsePages('3-1')).toBeNull()
    expect(parsePages('0')).toBeNull()
  })

  it('сворачивает страницы в строку', () => {
    expect(pagesText([7, 1, 2, 3])).toBe('1-3, 7')
    expect(pagesText([])).toBe('')
  })

  it('проверяет как сервер', () => {
    expect(validateParts([], 4)).toEqual({ key: 'errNone' })
    expect(validateParts([{ pages: '' }], 4)).toEqual({ key: 'errEmpty', n: 1 })
    expect(validateParts([{ pages: 'x' }], 4)).toEqual({ key: 'errFormat', n: 1 })
    expect(validateParts([{ pages: '1-5' }], 4)).toEqual({ key: 'errRange', n: 1, page: 5 })
    expect(validateParts([{ pages: '1-2' }, { pages: '2' }], 4)).toEqual({ key: 'errTwice', page: 2 })
    expect(validateParts([{ pages: '1-2' }, { pages: '4' }], 4)).toBeNull()
  })

  it('показывает невошедшие страницы', () => {
    expect(leftoverPages([{ pages: '1-2' }, { pages: 'x' }], 5)).toEqual([3, 4, 5])
  })
})
