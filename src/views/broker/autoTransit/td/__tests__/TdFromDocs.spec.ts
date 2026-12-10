import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { RouterView, createMemoryHistory, createRouter, type Router } from 'vue-router'
import { mountWithI18n } from '@/test/mountWithI18n'
import type { DeclarationResponse, FromDocumentsResult } from '@/api/autoTransit'
import { good } from '@/views/broker/transit/record/__tests__/recordFixture'
import { card, file } from '../../truck/__tests__/truckFixtures'
import { fullData, httpError, response } from './tdFixture'

// «Заполнить из документов» на странице ПИ / ТД (очередь 3, этап 2).
const api = vi.hoisted(() => ({
  getDeclaration: vi.fn(), saveDeclaration: vi.fn(), listCopySources: vi.fn(), getCopySource: vi.fn(), getTruck: vi.fn(), fromDocuments: vi.fn(), addParty: vi.fn(),
}))
vi.mock('@/api/autoTransit', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/api/autoTransit')>()), ...api }))
const tnved = vi.hoisted(() => ({ node: vi.fn(), rates: vi.fn() }))
vi.mock('@/api/tnved', () => ({ tnvedApi: tnved }))
vi.mock('@/api/references', async () => ({ referencesApi: (await import('@/views/broker/transit/record/sections/__tests__/harness')).refsApi }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))
vi.mock('@/ui/message', () => ({ message: toast }))

import TdPage from '../TdPage.vue'
import { confirmState } from '@/ui/confirm'
import { useAuthStore } from '@/stores/auth'
import { ComboStub, SelectStub, primeRefs } from '@/views/broker/transit/record/sections/__tests__/harness'

const App = defineComponent({ render: () => h(RouterView) })
let w: VueWrapper
let pinia: Pinia
let router: Router
const settle = async () => { await flushPromises(); await nextTick(); await flushPromises() }
const open = async (r: DeclarationResponse) => {
  api.getDeclaration.mockResolvedValue(r)
  await router.push('/auto-transit/t1/parties/p1/td')
  await router.isReady()
  w = mountWithI18n(App, { attachTo: document.body, global: { plugins: [pinia, router], stubs: { ZSelect: SelectStub, ZCombobox: ComboStub } } })
  await settle()
}
const $ = (sel: string) => document.body.querySelector<HTMLElement>(sel)
const $$ = (sel: string) => Array.from(document.body.querySelectorAll<HTMLElement>(sel))
const text = (s: string) => s.replace(/\s+/g, ' ').trim()
const checked = (id: string) => $(`[data-from-docs-check="${id}"]`)!.getAttribute('data-state') === 'checked'

const FILES = [
  file('cmr1', { partyId: 'p1', kind: 'cmr', fileName: 'cmr.jpg' }),
  file('inv1', { partyId: 'p1', kind: 'invoice', fileName: 'inv.pdf' }),
  file('ret1', { partyId: 'p1', kind: 'invoice', fileName: 'old.pdf', returned: true }),
  file('pass', { partyId: null, kind: 'driverPassport', fileName: 'pass.jpg' }),
  file('pack', { partyId: null, kind: 'packingList', fileName: 'pack.xlsx' }),
  file('other', { partyId: 'p2', kind: 'cmr', fileName: 'other.pdf' }),
]
const RESULT = (o: Partial<FromDocumentsResult> = {}): FromDocumentsResult => ({
  data: { goods: [good({ description: 'Из документа' })], transit: null as never, organizations: null as never, vehicles: null as never, doc44: null as never },
  filled: ['goods'],
  conflicts: [{ field: 'goods[0].grossWeightKg', values: [{ value: '500', source: 'inv.pdf' }, { value: '505', source: 'cmr.jpg' }] }],
  warnings: ['«pass.jpg» не распознаётся (вид документа не поддерживается) — пропущен.'],
  documentsCheck: { places: { cmr: 10, invoice: 12, packing: null }, grossKg: { cmr: 500, invoice: 500, packing: null }, plates: { cmr: null, invoice: null, packing: null } },
  ...o,
})

beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  const auth = useAuthStore()
  auth.role = 'manager'
  auth.permissions = ['autotransit.read', 'autotransit.declare']
  primeRefs()
  api.listCopySources.mockResolvedValue([])
  api.getTruck.mockResolvedValue(card({ files: FILES }))
  tnved.node.mockResolvedValue({ data: { is10: true, name: 'Ноутбуки' } })
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  Element.prototype.scrollIntoView = vi.fn()
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/auto-transit/:id', name: 'auto-transit-truck', component: { template: '<div />' } },
      { path: '/auto-transit/:id/parties/:partyId/td', name: 'auto-transit-td', component: TdPage },
    ],
  })
})
afterEach(() => {
  w?.unmount()
  document.body.innerHTML = ''
  confirmState.resolve(false)
  vi.clearAllMocks()
})

const openModal = async () => {
  await w.get('[data-td-from-docs]').trigger('click')
  await settle()
}
const runRecognize = async () => {
  $('[data-from-docs-run]')!.click()
  await settle()
}

describe('TdPage: «Заполнить из документов»', () => {
  it('автогруппировка (10.12): товары с одним кодом — одной позицией; «Вернуть по строкам» возвращает строки документа', async () => {
    sessionStorage.clear()
    const line = (name: string, gross: number) => good({ description: name, tnvedCode: '7308900000', countryOfOrigin: 'CN', currency: 'CNY', unit: 'pcs', unitCode: null, grossWeightKg: gross, customsValue: 10, packagesCount: 0, quantity: 1 })
    api.fromDocuments.mockResolvedValue(RESULT({
      data: { ...RESULT().data, goods: [line('Purlin', 100), line('Stair', 50), line('Plane frame', 25)], transit: { totalValue: 301083.5, grossWeightKg: 175 } as never },
      conflicts: [], warnings: [],
    }))
    await open(response({ isDraft: true, data: fullData({ goods: [] }) }))
    await settle()
    await settle()
    // Три строки с одним кодом, страной, валютой и единицей — одна позиция; «Итого» документа не тронуто.
    expect(w.findAll('[data-goods-card]')).toHaveLength(1)
    expect(text(w.get('[data-td-auto-grouped]').text())).toContain('строк 3, позиций 1')
    expect(text(document.body.textContent ?? '')).toContain('Purlin; Stair; Plane frame')
    expect((w.get('[data-f="totalValue"]').element as HTMLInputElement).value.replace(/\s/g, '')).toContain('301083')
    // Позиция одна — её стоимость и брутто равны итогам документа, а не сумме прочитанных строк (30 и 175 → 301 083,5 и 175).
    expect(w.get('[data-goods-card]').text().replace(/\s/g, '')).toContain('301083,5')
    await w.get('[data-td-ungroup]').trigger('click')
    await settle()
    expect(w.findAll('[data-goods-card]')).toHaveLength(3)
    expect(w.find('[data-td-auto-grouped]').exists()).toBe(false)
  })

  it('несколько накладных (10.12): «Разделить» — первая в эту ПИ, на вторую создаётся партия с сохранённой ПИ', async () => {
    sessionStorage.clear()
    const part = (name: string): FromDocumentsResult => RESULT({ data: { ...RESULT().data, goods: [good({ description: name })] }, conflicts: [], warnings: [] })
    api.fromDocuments.mockResolvedValue(RESULT({
      conflicts: [], warnings: [],
      shipments: [
        { cmrNumber: 'S-100A', invoiceNumber: 'INV-A', recipient: null, goods: 1, places: 1, grossKg: 17367.2, value: 301083.5, currency: 'CNY', result: part('Груз накладной A') },
        { cmrNumber: 'S-100B', invoiceNumber: 'INV-B', recipient: null, goods: 1, places: 1, grossKg: 3094.4, value: 50546.49, currency: 'CNY', result: part('Груз накладной B') },
      ],
    }))
    await open(response({ isDraft: true, data: fullData({ goods: [] }) }))
    await settle()
    // Авто-распознавание само не подставляет: выбор за декларантом.
    expect(w.findAll('[data-goods-card]')).toHaveLength(0)
    expect($$('[data-from-docs-shipment]')).toHaveLength(2)
    expect(text($('[data-from-docs-shipments]')!.textContent ?? '')).toContain('CMR S-100B')
    const one = card().parties[0]!
    api.addParty.mockResolvedValue(card({ parties: [{ ...one, id: 'p1', number: 1 }, { ...one, id: 'p2', number: 2 }] }))
    api.getDeclaration.mockResolvedValue(response({ isDraft: true, version: 0, data: fullData({ goods: [] }) }))
    api.saveDeclaration.mockResolvedValue(response())
    $('[data-from-docs-split]')!.click()
    await settle()
    await settle()
    expect(api.addParty).toHaveBeenCalledTimes(1)
    expect(api.saveDeclaration).toHaveBeenCalledTimes(1)
    const [truck, partyId, body] = api.saveDeclaration.mock.calls[0]!
    expect([truck, partyId, body.version]).toEqual(['t1', 'p2', 0])
    expect(body.data.goods.map((g: { description: string }) => g.description)).toEqual(['Груз накладной B'])
    // В текущей форме — только первая накладная, не сохранена.
    expect(w.findAll('[data-goods-card]')).toHaveLength(1)
    expect(text(document.body.textContent ?? '')).toContain('Груз накладной A')
    expect(toast.success).toHaveBeenCalled()
  })

  it('авто (09.12): несохранённая ПИ без товаров и с файлами — распознаётся и подставляется сама, один раз за сеанс', async () => {
    sessionStorage.clear()
    api.fromDocuments.mockResolvedValue(RESULT({ conflicts: [], warnings: [] }))
    await open(response({ isDraft: true, data: fullData({ goods: [] }) }))
    await settle()
    expect(api.fromDocuments).toHaveBeenCalledTimes(1)
    expect(api.fromDocuments.mock.calls[0]![2]).toEqual(['cmr1', 'inv1', 'pass', 'pack'])
    await settle()
    expect(toast.success).toHaveBeenCalled()
    expect(w.findAll('[data-goods-card]')).toHaveLength(1)
    // Повторное открытие той же партии в этом сеансе — без нового распознавания.
    w.unmount()
    document.body.innerHTML = ''
    await open(response({ isDraft: true, data: fullData({ goods: [] }) }))
    await settle()
    expect(api.fromDocuments).toHaveBeenCalledTimes(1)
  })

  it('авто (09.12): сохранённая ПИ, товары в форме или нет файлов — само не запускается', async () => {
    sessionStorage.clear()
    await open(response({ isDraft: true }))
    await settle()
    expect(api.fromDocuments).not.toHaveBeenCalled()
    w.unmount()
    document.body.innerHTML = ''
    sessionStorage.clear()
    api.getTruck.mockResolvedValue(card({ files: [] }))
    await open(response({ isDraft: true, data: fullData({ goods: [] }) }))
    await settle()
    expect(api.fromDocuments).not.toHaveBeenCalled()
    expect($('[data-from-docs-modal]')).toBeNull()
  })

  it('кнопки нет у формы только для чтения', async () => {
    await open(response({ readOnly: true }))
    expect(w.find('[data-td-from-docs]').exists()).toBe(false)
  })

  it('выбор: файлы партии и общие машины, без возвращённых и чужих; по умолчанию — CMR, инвойс, упаковочный, паспорт', async () => {
    await open(response())
    await openModal()
    expect(api.getTruck).toHaveBeenCalledWith('t1', { silent: true })
    expect($$('[data-from-docs-file]').map((el) => el.dataset.fromDocsFile)).toEqual(['cmr1', 'inv1', 'pass', 'pack'])
    // Паспорт водителя (01.12.2026) распознаётся на нашем сервере — отмечен, без «не распознаётся».
    expect(['cmr1', 'inv1', 'pass', 'pack'].map(checked)).toEqual([true, true, true, true])
    expect(text($('[data-from-docs-file="pass"]')!.textContent!)).not.toContain('не распознаётся')
  })

  it('распознать → заменить товары с подтверждением → плашки «Проверьте» и «Документы не сходятся»; PUT не зовётся', async () => {
    await open(response({ data: fullData() }))
    const before = w.findAll('[data-goods-card]').length
    expect(before).toBeGreaterThan(0)
    await openModal()
    api.fromDocuments.mockResolvedValue(RESULT())
    await runRecognize()
    expect(api.fromDocuments).toHaveBeenCalledWith('t1', 'p1', ['cmr1', 'inv1', 'pass', 'pack'])
    expect(text($('[data-from-docs-summary]')!.textContent!)).toBe('Распознано: товары (1).')
    ;($('[data-from-docs-mode-option="replace"]') as HTMLInputElement).click()
    await settle()
    $('[data-from-docs-apply]')!.click()
    await settle()
    expect(confirmState.open).toBe(true)
    confirmState.resolve(true)
    await settle()
    expect(w.findAll('[data-goods-card]')).toHaveLength(1)
    expect(api.saveDeclaration).not.toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalledWith('Данные из документов подставлены — проверьте и сохраните')
    expect(text(w.get('[data-td-review-conflict]').text())).toBe('Товар 1: вес брутто: 500 (inv.pdf) · 505 (cmr.jpg)')
    expect(text(w.get('[data-td-review-warning]').text())).toContain('pass.jpg')
    expect(text(w.get('[data-td-doccheck-row="places"]').text())).toBe('Места: CMR 10 · инвойс 12')
    expect(w.find('[data-td-doccheck-row="grossKg"]').exists()).toBe(false)
    expect(w.find('[data-record-save-bar], [data-save-bar]').exists() || document.body.textContent!.includes('Сохранить')).toBe(true)
  })

  it('«Добавить» — товары формы остаются, подтверждения нет', async () => {
    await open(response({ data: fullData() }))
    const before = w.findAll('[data-goods-card]').length
    await openModal()
    api.fromDocuments.mockResolvedValue(RESULT({ conflicts: [], warnings: [], documentsCheck: { places: { cmr: null, invoice: null, packing: null }, grossKg: { cmr: null, invoice: null, packing: null }, plates: { cmr: null, invoice: null, packing: null } } }))
    await runRecognize()
    $('[data-from-docs-apply]')!.click()
    await settle()
    expect(confirmState.open).toBe(false)
    expect(w.findAll('[data-goods-card]')).toHaveLength(before + 1)
    expect(w.find('[data-td-review]').exists()).toBe(false)
  })

  it('«Валюта документа» пустая — после «Из документов» подставляется единственная валюта товаров', async () => {
    const data = fullData()
    data.transit = { ...data.transit!, docCurrencyCode: null }
    await open(response({ data }))
    await openModal()
    const empty = { cmr: null, invoice: null, packing: null }
    api.fromDocuments.mockResolvedValue(RESULT({
      data: { goods: [good({ description: 'Из документа', currency: 'CNY' })], transit: null as never, organizations: null as never, vehicles: null as never, doc44: null as never },
      conflicts: [], warnings: [], documentsCheck: { places: empty, grossKg: empty, plates: empty },
    }))
    await runRecognize()
    ;($('[data-from-docs-mode-option="replace"]') as HTMLInputElement).click()
    await settle()
    $('[data-from-docs-apply]')!.click()
    await settle()
    confirmState.resolve(true)
    await settle()
    expect(w.get('[data-f="docCurrencyCode"]').text()).toContain('CNY')
  })

  it('догадка кода Zircon AI (hs_guess) — первой строкой «Проверьте», в графу не подставляется', async () => {
    await open(response({ data: fullData() }))
    await openModal()
    const empty = { cmr: null, invoice: null, packing: null }
    api.fromDocuments.mockResolvedValue(RESULT({
      data: { goods: [good({ description: 'Автомобиль легковой', tnvedCode: null })], transit: null as never, organizations: null as never, vehicles: null as never, doc44: null as never },
      conflicts: [], warnings: [], documentsCheck: { places: empty, grossKg: empty, plates: empty }, hsGuesses: [{ index: 0, code: '870323' }],
    }))
    await runRecognize()
    $('[data-from-docs-apply]')!.click()
    await settle()
    const line = text(w.get('[data-td-review-warning]').text())
    expect(line).toContain('«Автомобиль легковой» — 8703 23')
    expect(line).toContain('В графу не подставлено')
  })

  it('получатель в документах — другая организация: форма не меняется, предупреждение в «Проверьте» (аудит 30.11)', async () => {
    const data = fullData()
    data.organizations = [{ role: 'Получатель', subjectType: null, bin: null, name: 'ТОО «Альфа»', shortName: null, address: null, phone: null, email: null }]
    await open(response({ data }))
    await openModal()
    const empty = { cmr: null, invoice: null, packing: null }
    api.fromDocuments.mockResolvedValue(RESULT({
      data: {
        goods: null as never, transit: null as never, vehicles: null as never, doc44: null as never,
        organizations: [{ role: 'Получатель', subjectType: null, bin: '222222222222', name: 'ТОО «Бета»', shortName: null, address: 'Алматы', phone: null, email: null }],
      },
      conflicts: [], warnings: [], documentsCheck: { places: empty, grossKg: empty, plates: empty },
    }))
    await runRecognize()
    $('[data-from-docs-apply]')!.click()
    await settle()
    const line = text(w.get('[data-td-review-warning]').text())
    expect(line).toContain('Получатель в документах — другая организация: ТОО «Бета», БИН 222222222222')
    expect(line).toContain('Форма не изменена')
  })

  it('сервис занят (503) — текст с минутами, выбор файлов остаётся', async () => {
    await open(response())
    await openModal()
    api.fromDocuments.mockRejectedValue(httpError(503, { title: 'AiExtraction.Busy', detail: '…', retryAfterMin: 4 }))
    await runRecognize()
    expect(text($('[data-from-docs-error]')!.textContent!)).toContain('Повторите через 4 мин')
    expect(['cmr1', 'inv1', 'pack'].map(checked)).toEqual([true, true, true])
    expect(($('[data-from-docs-run]') as HTMLButtonElement).disabled).toBe(false)
  })

  it('400 «нечего распознать» — текст сервера и предупреждения', async () => {
    await open(response())
    await openModal()
    api.fromDocuments.mockRejectedValue(httpError(400, { error: 'Среди выбранных нет документов для распознавания (CMR, инвойс, упаковочный).', warnings: ['«pass.jpg» пропущен.'] }))
    await runRecognize()
    const err = text($('[data-from-docs-error]')!.textContent!)
    expect(err).toContain('Среди выбранных нет документов')
    expect(err).toContain('«pass.jpg» пропущен.')
  })
})

describe('TdPage: «Заполнить из документов» — общая ПИ (01.12.2026)', () => {
  it('файлы машин присоединённых — отдельной группой с госномером, возвращённых нет; уходят в распознавание', async () => {
    const g = (id: string, o: Partial<ReturnType<typeof file>> = {}) => ({ ...file(id, o), truckId: 't2', plate: '555XYZ01' })
    await open(response({
      group: [{ truckId: 't1', plate: '123ASD12', partyId: 'p1', partyNumber: 1, places: 1, grossKg: 1, value: 1 }],
      groupFiles: [g('g-cmr', { partyId: 'p9', kind: 'cmr', fileName: 'cmr2.jpg' }), g('g-ret', { partyId: null, kind: 'invoice', returned: true })],
    }))
    await openModal()
    const group = $('[data-from-docs-group="group:555XYZ01"]')!
    expect(text(group.textContent!)).toContain('Документы машины 555XYZ01 (общая ПИ)')
    expect(Array.from(group.querySelectorAll<HTMLElement>('[data-from-docs-file]')).map((el) => el.dataset.fromDocsFile)).toEqual(['g-cmr'])
    expect(checked('g-cmr')).toBe(true)
    expect($('[data-from-docs-file="g-ret"]')).toBeNull()
    api.fromDocuments.mockResolvedValue(RESULT())
    await runRecognize()
    expect(api.fromDocuments.mock.calls[0]![2]).toContain('g-cmr')
  })
})
