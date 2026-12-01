import { afterEach, describe, expect, it } from 'vitest'
import type { VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { mountWithI18n } from '@/test/mountWithI18n'
import type { TruckListItem } from '@/api/autoTransit'
import TruckRow from '../TruckRow.vue'

// Строка списка: подсказка «Можно одной ПИ: N» (общая ПИ, 01.12.2026).
const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/auto-transit/:id', name: 'auto-transit-truck', component: { template: '<div/>' } }, { path: '/:p(.*)*', component: { template: '<div/>' } }],
})
const item = (o: Partial<TruckListItem> = {}): TruckListItem => ({
  id: 't1', plate: '777ABC02', trailerPlate: '', driverName: '', title: 'ТОО «Получатель»', partiesCount: 1, placesTotal: 0, grossKgTotal: 0,
  currentStage: 2, stageSinceUtc: '2026-12-01T04:00:00Z', status: 'inWork', problemNote: '', stalled: false, blockerCode: null,
  submittedCount: 0, tdNumberCount: 0, createdAtUtc: '2026-12-01T04:00:00Z', ...o,
})
let w: VueWrapper | undefined
const mount = (i: TruckListItem) => {
  w = mountWithI18n(TruckRow, { props: { item: i, now: new Date('2026-12-01T05:00:00Z') }, global: { plugins: [router] } })
}
afterEach(() => { w?.unmount(); w = undefined })

describe('TruckRow: общая ПИ', () => {
  it('sharedPiHint > 0 — метка «Можно одной ПИ: N»', () => {
    mount(item({ sharedPiHint: 2 }))
    expect(w!.get('[data-truck-shared-pi]').text()).toBe('Можно одной ПИ: 2')
  })

  it('0, нет поля (старый сервер), архив или выпуск — метки нет', () => {
    for (const o of [{ sharedPiHint: 0 }, {}, { sharedPiHint: 3, status: 'archived' as const }, { sharedPiHint: 3, status: 'released' as const, currentStage: null }]) {
      mount(item(o))
      expect(w!.find('[data-truck-shared-pi]').exists()).toBe(false)
      w!.unmount()
      w = undefined
    }
  })
})
