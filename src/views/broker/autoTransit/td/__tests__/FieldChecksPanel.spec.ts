import { describe, expect, it } from 'vitest'
import { mountWithI18n } from '@/test/mountWithI18n'
import FieldChecksPanel from '../FieldChecksPanel.vue'

describe('панель сверки: подсказки по правкам декларанта', () => {
  const hints = [
    { field: 'transit.cargoPlacesCount', changed: 3, total: 4, examples: [{ from: '51', to: '17' }, { from: null, to: '16' }] },
    { field: 'goods.grouped', changed: 2, total: 2, examples: [{ from: '12', to: '5' }] },
  ]

  it('показывает поле, сколько раз правили и примеры «было → стало»; панель видна и без сверки', async () => {
    const w = mountWithI18n(FieldChecksPanel, { props: { views: [], hints } })
    expect(w.find('[data-td-checks]').exists()).toBe(true)
    expect(w.find('[data-td-checks-count="hints"]').text()).toContain('2')
    const places = w.find('[data-td-hint="transit.cargoPlacesCount"]')
    expect(places.text()).toContain('3')
    expect(places.text()).toContain('4')
    expect(places.text()).toContain('51 → 17')
    expect(places.text()).toContain('пусто → 16')
    expect(w.find('[data-td-hint="goods.grouped"]').text()).toContain('12 → 5')
    // Сверки нет (документы этой партии не разбирались) — пустых счётчиков «0 · 0 · 0» нет.
    expect(w.find('[data-td-checks-count="confirmed"]').exists()).toBe(false)
  })

  it('клик по подсказке ведёт к полю, по сводке товаров — к товарам', async () => {
    const w = mountWithI18n(FieldChecksPanel, { props: { views: [], hints } })
    await w.find('[data-td-hint="transit.cargoPlacesCount"] button').trigger('click')
    await w.find('[data-td-hint="goods.grouped"] button').trigger('click')
    expect(w.emitted('go')?.[0]).toEqual(['transit.cargoPlacesCount'])
    expect(w.emitted('goGoods')?.[0]).toEqual([0])
  })

  it('без подсказок, сверки и запчастей панели нет', () => {
    const w = mountWithI18n(FieldChecksPanel, { props: { views: [] } })
    expect(w.find('[data-td-checks]').exists()).toBe(false)
  })
})
