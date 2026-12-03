import { describe, expect, it } from 'vitest'
import { partsHints, partsRuleFor } from '../partsCheck'

describe('проверка классификации запчастей (прим. 2 к разд. XVII)', () => {
  it('главное слово — изделие не из 8708: фильтр, клапан, болт, пружина, фонарь, насос, подшипник, сальник', () => {
    expect(partsRuleFor('Топливный фильтр с O-образным кольцом')?.rule).toBe('filter')
    expect(partsRuleFor('Электрический топливный фильтр для электрического нагрева')?.rule).toBe('filter')
    expect(partsRuleFor('Четырехконтурный предохранительный клапан (VOSS)')?.rule).toBe('valve')
    expect(partsRuleFor('Верховой болт передней пружины')?.rule).toBe('fastener')
    expect(partsRuleFor('M20*2.5 фланговая гайка')?.rule).toBe('fastener')
    expect(partsRuleFor('Задний комбинированный фонарь с 7-ю функциями')?.rule).toBe('electric')
    expect(partsRuleFor('Рулевой насос')?.rule).toBe('pump')
    expect(partsRuleFor('Подшипник передней ступицы')?.rule).toBe('bearing')
    expect(partsRuleFor('Внутренний сальник передней ступицы')?.rule).toBe('seal')
    expect(partsRuleFor('Пружина клапана')?.rule).toBe('spring')
  })

  it('слово в зависимой части — это другая деталь (законно 8708)', () => {
    for (const d of ['Выхлопная труба воздушного фильтра', 'Амортизатор спиральной пружины кабины', 'Кронштейн заднего левого фонаря',
      'Ступица в сборе с подшипником', 'Ящик для аккумуляторной батареи в сборе', 'Крепление фильтра', 'Основание подшипника полуоси',
      'Коробка передач', 'Передняя панель каркаса кабины', 'Шина', 'Правая передняя пружинная пластина'])
      expect(partsRuleFor(d), d).toBeNull()
  })

  it('подсказки только для кода 8708, с номером товара и обычной позицией', () => {
    const hints = partsHints([
      { description: 'Топливный фильтр', tnvedCode: '8708 99 970 9' },
      { description: 'Топливный фильтр', tnvedCode: '8421230000' },
      { description: 'Коробка передач', tnvedCode: '870840' },
      { description: 'Болт колеса', tnvedCode: '870870' },
    ])
    expect(hints.map((h) => [h.index, h.rule, h.expected])).toEqual([[0, 'filter', '8421'], [3, 'fastener', '7318']])
  })
})
