import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { RouterView, createMemoryHistory, createRouter, type Router } from 'vue-router'
import { mountWithI18n } from '@/test/mountWithI18n'
import type { DeclarationResponse } from '@/api/autoTransit'
import { fullData, httpError, manyGoods, response } from './tdFixture'

const api = vi.hoisted(() => ({ getDeclaration: vi.fn(), saveDeclaration: vi.fn(), kedenHandoff: vi.fn(), listCopySources: vi.fn(), getCopySource: vi.fn(), downloadPartyDoc: vi.fn(), getTruck: vi.fn() }))
const dl = vi.hoisted(() => ({ saveBlob: vi.fn() }))
vi.mock('@/ui/download', () => dl)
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
const has = (sel: string) => w.find(sel).exists()
const text = (s: string) => s.replace(/\s+/g, ' ').trim()
const typeInto = async (sel: string, value: string) => {
  const el = w.get(sel)
  const input = el.element.tagName === 'INPUT' ? el : el.get('input')
  ;(input.element as HTMLInputElement).value = value
  await input.trigger('input')
  await nextTick()
}

beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  const auth = useAuthStore()
  auth.role = 'manager'
  auth.permissions = ['autotransit.read', 'autotransit.declare']
  primeRefs()
  api.listCopySources.mockResolvedValue([])
  api.getTruck.mockResolvedValue({ parties: [] })
  tnved.node.mockResolvedValue({ data: { is10: true, name: 'Ноутбуки' } })
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  Element.prototype.scrollIntoView = vi.fn()
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/auto-transit/:id', name: 'auto-transit-truck', component: { template: '<div data-truck-page />' } },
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

describe('TdPage', () => {
  it('шапка: госномер, партия, получатель, «Назад к машине»; разделы по порядку, без строки реестра, станций и «Пост»', async () => {
    await open(response())
    expect(api.getDeclaration).toHaveBeenCalledWith('t1', 'p1')
    const head = text(w.get('[data-td-header]').text())
    expect(head).toContain('123ASD12')
    expect(head).toContain('12DS12')
    expect(head).toContain('Партия 1')
    expect(head).toContain('ТОО «Получатель 1»')
    expect(w.get('[data-td-back]').attributes('href')).toBe('/auto-transit/t1')
    expect(w.findAll('[data-td-sections] > section').map((s) => s.attributes('data-record-section'))).toEqual([
      'main', 'organizations', 'carriers', 'vehicles', 'seals', 'goods', 'doc44', 'packaging', 'preceding', 'guarantees', 'misc',
    ])
    // ЖД-раздел «Транспорт» на странице ПИ не показывается; «Пломбы» — показываются и есть в меню.
    expect(has('[data-record-section="transport"]')).toBe(false)
    expect(has('[data-record-section="seals"]')).toBe(true)
    expect(has('[data-nav-item="seals"]')).toBe(true)
    expect(text(w.get('h1').text())).toBe('ПИ / ТД')
    expect(has('[data-record-section="row"]')).toBe(false)
    expect(has('[data-f="post"]')).toBe(false)
    expect(has('[data-f="loadingRailStation"]')).toBe(false)
    expect(has('[data-f="unloadingRailStation"]')).toBe(false)
    expect(has('[data-f="departureCountryCode"]')).toBe(true)
    expect(has('[data-f="destinationCustomsOffice"]')).toBe(true)
    expect(has('[data-td-draft]')).toBe(false)
  })

  it('шапка: получателя нет в партии — берётся из ПИ (организация «Получатель»), 27.11.2026', async () => {
    const data = fullData()
    data.organizations = [...data.organizations, { role: 'Получатель', subjectType: 'ЮЛ', bin: '000000000000', name: 'ТОО «Из ПИ»', shortName: null, address: null, phone: null, email: null }]
    await open(response({ data, party: { id: 'p1', number: 1, recipientName: '', submitted: false } }))
    expect(text(w.get('[data-td-header]').text())).toContain('ТОО «Из ПИ»')
  })

  it('таможня назначения: посты РК (код поста) и таможни других стран — в одном списке (27.11.2026)', async () => {
    await open(response())
    await settle()
    const f = w.get('[data-f="destinationCustomsOffice"]')
    expect(f.find('[data-option="57507"]').exists()).toBe(true)
    expect(f.find('[data-option="10001"]').exists()).toBe(true)
  })

  it('черновик помечен и сохраняется: плашка сохранения видна сразу', async () => {
    await open(response({ isDraft: true }))
    expect(text(w.get('[data-td-draft]').text())).toContain('Заполнено из машины и партии, не сохранено')
    expect(has('[data-record-savebar]')).toBe(true)
    api.saveDeclaration.mockResolvedValue(response())
    await w.get('[data-td-save]').trigger('click')
    await settle()
    expect(api.saveDeclaration).toHaveBeenCalledTimes(1)
    expect(has('[data-td-draft]')).toBe(false)
  })

  it('«Не заполнено: N» — список, клик ведёт к разделу', async () => {
    await open(response({ missing: [
      { key: 'organizations.consignee', section: 'organizations' },
      { key: 'goods[1].tnvedCode', section: 'goods' },
    ] }))
    expect(text(w.get('[data-td-missing-title]').text())).toBe('Не заполнено: 2')
    const items = w.findAll('[data-td-missing-item]')
    expect(items.map((i) => text(i.text()))).toEqual(['Получатель (организация)', 'Товар 2: код ТН ВЭД'])
    const spy = Element.prototype.scrollIntoView as unknown as ReturnType<typeof vi.fn>
    await items[1].trigger('click')
    await settle()
    expect(spy).toHaveBeenCalled()
    // Пункт товара ведёт к полю кода в карточке товара 2 (по центру окна, аудит 30.11), а не к верху раздела под шапкой.
    const target = spy.mock.contexts.at(-1) as HTMLElement
    expect(target.closest('#sec-goods')).not.toBeNull()
    expect(target.closest('[data-goods-card]')).toBe(w.findAll('[data-goods-card]')[1]!.element)
    expect(target.getAttribute('data-f')).toBe('tnvedCode')
    expect(spy.mock.calls.at(-1)![0]).toMatchObject({ block: 'center' })
    expect(target.style.scrollMarginTop).toBe('80px')
  })

  it('только для чтения: разделы получают readonly, кнопки сохранения нет, причина видна', async () => {
    await open(response({ readOnly: true, party: { id: 'p1', number: 1, recipientName: 'ТОО «Получатель 1»', submitted: true } }))
    expect(has('[data-td-save]')).toBe(false)
    expect(has('[data-record-savebar]')).toBe(false)
    expect(text(w.get('[data-td-readonly]').text())).toContain('ТД подана')
    expect(w.get('[data-f="departureCountryCode"]').attributes('data-disabled')).toBe('true')
    expect(w.findAll('[data-record-section="goods"] [data-section-add]')).toHaveLength(0)
  })

  it('409: сообщение о конфликте, введённое не теряется, «Обновить» перечитывает', async () => {
    await open(response())
    await typeInto('[data-f="transportDocNumber"]', 'CMR-777')
    api.saveDeclaration.mockRejectedValue(httpError(409, { code: 'conflict' }))
    await w.get('[data-td-save]').trigger('click')
    await settle()
    expect(text(w.get('[data-td-save-error]').text())).toContain('другой сотрудник')
    const input = w.get('[data-f="transportDocNumber"]')
    expect(((input.element.tagName === 'INPUT' ? input : input.get('input')).element as HTMLInputElement).value).toBe('CMR-777')
    api.getDeclaration.mockResolvedValue(response({ version: 9 }))
    await w.get('[data-td-reload]').trigger('click')
    await settle()
    expect(has('[data-td-save-error]')).toBe(false)
    expect(((input.element.tagName === 'INPUT' ? input : input.get('input')).element as HTMLInputElement).value).toBe('CMR-777')
  })

  it('уход с несохранённым спрашивает подтверждение; «Остаться» — страница на месте', async () => {
    await open(response())
    await typeInto('[data-f="transportDocNumber"]', 'CMR-1')
    const nav = router.push('/auto-transit/t1')
    await settle()
    expect(confirmState.open).toBe(true)
    confirmState.resolve(false)
    await nav
    await settle()
    expect(router.currentRoute.value.name).toBe('auto-transit-td')
  })

  it('без правок уходит без вопроса', async () => {
    await open(response())
    await router.push('/auto-transit/t1')
    await settle()
    expect(confirmState.open).toBe(false)
    expect(router.currentRoute.value.name).toBe('auto-transit-truck')
  })

  it('контейнеры свёрнуты в конце и раскрываются', async () => {
    await open(response())
    expect(has('[data-record-section="containers"]')).toBe(false)
    await w.get('[data-td-containers-toggle]').trigger('click')
    expect(has('[data-record-section="containers"]')).toBe(true)
  })

  it('«Черновик в КЕДЕН»: сохранённая ПИ — код передачи и КЕДЕН в новой вкладке; черновик или правки — сначала сохранить', async () => {
    const tab = { location: { href: '' }, close: vi.fn() }
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
    api.kedenHandoff.mockResolvedValue({ code: 'abc/+=', expiresAtUtc: '2026-12-04T13:00:00Z' })
    await open(response())
    await w.get('[data-td-keden-draft]').trigger('click')
    await settle()
    expect(api.kedenHandoff).toHaveBeenCalledWith(response().truck.id, response().party.id)
    expect(tab.location.href).toBe('https://keden.kgd.gov.kz/declarations/journal#zircon-pi=abc%2F%2B%3D')
    expect(toast.info).toHaveBeenCalled()

    // сбой — вкладка закрывается, ошибка видна
    api.kedenHandoff.mockRejectedValueOnce(httpError(409, { code: 'archived' }))
    await w.get('[data-td-keden-draft]').trigger('click')
    await settle()
    expect(tab.close).toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalled()
    w.unmount()

    api.kedenHandoff.mockClear()
    openSpy.mockClear()
    await open(response({ isDraft: true }))
    await w.get('[data-td-keden-draft]').trigger('click')
    await settle()
    expect(api.kedenHandoff).not.toHaveBeenCalled()
    expect(openSpy).not.toHaveBeenCalled()
    expect(toast.warning).toHaveBeenCalled()
    openSpy.mockRestore()
  })

  it('отметка «черновик в КЕДЕН»: когда, кто, ФЛК и ссылка на черновик; без отметки — нет плашки', async () => {
    await open(response({ kedenDraft: { kedenId: '01M981N5', atUtc: '2026-12-07T10:44:00Z', by: 'Бакдаулет К.', failedSteps: 0, flkCount: 1 } }))
    const mark = w.get('[data-td-keden-mark]')
    expect(mark.text()).toContain('Черновик ПИ создан в КЕДЕН')
    expect(mark.text()).toContain('Бакдаулет К.')
    expect(mark.text()).toContain('замечаний ФЛК: 1')
    expect(mark.get('a').attributes('href')).toBe('https://keden.kgd.gov.kz/declarations/PI/2/01M981N5/main/information')
    w.unmount()
    await open(response())
    expect(has('[data-td-keden-mark]')).toBe(false)
  })

  it('18.12.2026: причины сбоев черновика и подсказка про сканы', async () => {
    await open(response({
      kedenDraft: {
        kedenId: '01MA2T', atUtc: '2026-12-17T20:15:00Z', by: null, failedSteps: 1, flkCount: 20,
        errors: [
          { id: 'goods', title: 'Товары (1)', error: 'КЕДЕН не принял ни одного товара из 1 — товар 1: Код ТН ВЭД не найден' },
          { id: 'driver', title: 'Водитель', error: 'КЕДЕН ответил 400: телефон', partial: true },
        ],
      },
      kedenScans: { cmr: 1, invoice: 0, packing: 0, pending: false },
    }))
    const errors = w.get('[data-td-keden-errors]').findAll('li').map((li) => li.text())
    expect(errors).toHaveLength(2)
    expect(errors[0]).toContain('Не заполнилось в КЕДЕН: Товары (1)')
    expect(errors[0]).toContain('Код ТН ВЭД не найден')
    expect(errors[1]).toContain('Заполнилось с замечанием: Водитель')
    const scans = w.get('[data-td-keden-scans]').text()
    expect(scans).toContain('CMR — 1, инвойс — нет, упаковочный — нет')
    expect(scans).toContain('Разделить на документы')
    w.unmount()
    // всё на месте — подсказки нет; общий файл ещё размечается — просим подождать
    await open(response({ kedenScans: { cmr: 1, invoice: 1, packing: 2, pending: false } }))
    expect(has('[data-td-keden-scans]')).toBe(false)
    w.unmount()
    await open(response({ kedenScans: { cmr: 0, invoice: 0, packing: 0, pending: true } }))
    expect(w.get('[data-td-keden-scans]').text()).toContain('подождите минуту')
  })

  it('18.12.2026: страницы сканов, определённые Zircon, и количество в доп. единице — на проверку декларанту', async () => {
    await open(response({
      kedenScans: {
        cmr: 1, invoice: 1, packing: 1, pending: false,
        files: [
          { kind: 'cmr', fileName: 'cmr.pdf', pages: null, detected: false },
          { kind: 'invoice', fileName: 'все документы.pdf', pages: '3-4', detected: true },
          { kind: 'packing', fileName: 'фото.jpeg', pages: null, detected: true },
        ],
      },
      kedenQuantities: [{ index: 0, quantity: 718, unit: 'шт' }],
    }))
    expect(has('[data-td-keden-scans]')).toBe(false)
    const lines = w.get('[data-td-keden-scan-files]').findAll('li').map((li) => li.text())
    expect(lines).toEqual(['инвойс: «все документы.pdf», стр. 3-4', 'упаковочный: «фото.jpeg»'])
    expect(w.get('[data-td-keden-quantity]').text()).toContain('товар 1 — 718 шт')
    w.unmount()
    await open(response())
    expect(has('[data-td-keden-scan-files]')).toBe(false)
    expect(has('[data-td-keden-quantity]')).toBe(false)
  })

  it('ТД не найдена — пустое состояние со ссылкой к машине', async () => {
    api.getDeclaration.mockRejectedValue(httpError(404))
    await router.push('/auto-transit/t1/parties/p1/td')
    await router.isReady()
    w = mountWithI18n(App, { attachTo: document.body, global: { plugins: [pinia, router], stubs: { ZSelect: SelectStub, ZCombobox: ComboStub } } })
    await settle()
    expect(has('[data-td-not-found]')).toBe(true)
  })
})

describe('TdPage: копия с прошлой ТД (Task 3)', () => {
  const SRC = [
    { partyId: 'old1', truckId: 't0', truckPlate: '777AAA02', tdNumber: '50509/171126/0001', updatedAtUtc: '2026-11-16T10:00:00Z', goodsCount: 3 },
    { partyId: 'old2', truckId: 't9', truckPlate: '888BBB02', tdNumber: '', updatedAtUtc: null, goodsCount: 0 },
  ]
  const source = () => fullData({
    organizations: [{ role: 'Получатель', subjectType: 'ЮЛ', bin: '111', name: 'Из прошлой ТД', shortName: null, address: null, phone: null, email: null }],
    goods: manyGoods(3),
  })
  const orgNames = () => Array.from(document.body.querySelectorAll<HTMLElement>('[data-record-section="organizations"] [data-f="name"]'))
    .map((el) => ((el.matches('input') ? el : el.querySelector('input')) as HTMLInputElement).value)
  const openModal = async () => {
    await w.get('[data-td-copy]').trigger('click')
    await settle()
  }
  const okBtn = () => Array.from(document.body.querySelectorAll<HTMLButtonElement>('[data-td-copy-modal] button')).find((b) => b.textContent?.trim() === 'Копировать')!

  it('кнопки нет при пустом списке источников и при readOnly; есть — когда список не пуст', async () => {
    await open(response())
    expect(api.listCopySources).toHaveBeenCalledWith('t1', 'p1')
    expect(has('[data-td-copy]')).toBe(false)
    w.unmount()
    document.body.innerHTML = ''
    api.listCopySources.mockResolvedValue(SRC)
    await open(response({ readOnly: true }))
    expect(has('[data-td-copy]')).toBe(false)
    w.unmount()
    document.body.innerHTML = ''
    await open(response())
    expect(text(w.get('[data-td-copy]').text())).toBe('Копировать с прошлой ТД')
  })

  it('окно: список прошлых ТД, первая выбрана; без галочки товары не копируются; замену подтверждают; PUT не зовётся', async () => {
    api.listCopySources.mockResolvedValue(SRC)
    await open(response())
    await openModal()
    const rows = Array.from(document.body.querySelectorAll<HTMLElement>('[data-td-copy-source]'))
    expect(rows.map((r) => Array.from(r.querySelectorAll('span > span')).map((x) => x.textContent?.trim()).join(' '))).toEqual([
      'Машина 777AAA02 ТД № 50509/171126/0001 · сохранена 16.11.2026 · товаров: 3',
      'Машина 888BBB02 номер ТД не внесён · товаров: 0',
    ])
    expect((rows[0]!.querySelector('input') as HTMLInputElement).checked).toBe(true)
    api.getCopySource.mockResolvedValue({ data: source() })
    const goodsBefore = w.findAll('[data-goods-card]').length
    okBtn().click()
    await settle()
    expect(api.getCopySource).toHaveBeenCalledWith('t1', 'p1', 'old1')
    // В текущей ТД уже есть организации — сначала вопрос.
    expect(confirmState.open).toBe(true)
    confirmState.resolve(true)
    await settle()
    expect(w.findAll('[data-goods-card]').length).toBe(goodsBefore)
    expect(orgNames()).toEqual(['Из прошлой ТД'])
    expect(toast.success).toHaveBeenCalledWith('Данные прошлой ТД подставлены. Проверьте и нажмите «Сохранить».')
    expect(api.saveDeclaration).not.toHaveBeenCalled()
    expect(has('[data-record-savebar]')).toBe(true)
  })

  it('с галочкой «Скопировать и товары» — товары из источника; «Отмена» в вопросе ничего не меняет', async () => {
    api.listCopySources.mockResolvedValue(SRC)
    await open(response())
    await openModal()
    api.getCopySource.mockResolvedValue({ data: source() })
    okBtn().click()
    await settle()
    confirmState.resolve(false)
    await settle()
    expect(orgNames()).not.toContain('Из прошлой ТД')
    ;(document.body.querySelector('[data-td-copy-goods]') as HTMLElement).click()
    await settle()
    okBtn().click()
    await settle()
    confirmState.resolve(true)
    await settle()
    expect(w.findAll('[data-goods-card]')).toHaveLength(3)
  })

  it('источник больше недоступен (404) — ошибка в окне, черновик не тронут', async () => {
    api.listCopySources.mockResolvedValue(SRC)
    await open(response())
    await openModal()
    api.getCopySource.mockRejectedValue(httpError(404))
    okBtn().click()
    await settle()
    expect(text(document.body.querySelector('[data-td-copy-error]')!.textContent ?? '')).toContain('больше недоступна')
    expect(confirmState.open).toBe(false)
  })
})

describe('TdPage: мелочи из отчёта Task 2', () => {
  it('переход к товару из «Не заполнено» разворачивает его свёрнутую карточку и ставит фокус в поле', async () => {
    await open(response({ missing: [{ key: 'goods[1].description', section: 'goods' }] }))
    const cards = () => w.findAll('[data-goods-card]')
    expect(cards()[1]!.find('[data-goods-body]').exists()).toBe(false)
    await w.get('[data-td-missing-item]').trigger('click')
    await settle()
    expect(cards()[1]!.find('[data-goods-body]').exists()).toBe(true)
    const field = cards()[1]!.get('[data-f="description"]').element
    const input = field.matches('input') ? field : field.querySelector('input')
    expect(document.activeElement).toBe(input)
  })

  it('Ctrl/⌘+S сохраняет при правках; без правок и при readOnly — нет', async () => {
    await open(response())
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true }))
    await settle()
    expect(api.saveDeclaration).not.toHaveBeenCalled()
    await typeInto('[data-f="transportDocNumber"]', 'CMR-9')
    api.saveDeclaration.mockResolvedValue(response())
    const e = new KeyboardEvent('keydown', { key: 's', code: 'KeyS', metaKey: true, cancelable: true })
    window.dispatchEvent(e)
    await settle()
    expect(e.defaultPrevented).toBe(true)
    expect(api.saveDeclaration).toHaveBeenCalledTimes(1)
  })
})

describe('TdPage: ПИ под авто (очередь 3)', () => {
  const vehicles = [
    { role: 'tractor', typeCode: '303', regNumber: '123ASD12', countryCode: 'KZ', vin: '-', headIndex: null },
    { role: 'trailer', typeCode: '312', regNumber: '12DS12', countryCode: 'KZ', vin: '-', headIndex: 0 },
  ]
  const driver = { fullName: 'ТЕСТОВ ТЕСТ', countryCode: 'KZ', docKindCode: null, docNumber: 'N0000001', personalNumber: null }

  it('«Машины и водитель»: тягач и прицеп с типами, водитель; правка водителя уходит в PUT, ЖД-транспорт не тронут', async () => {
    const data = { ...fullData(), vehicles, driver }
    await open(response({ data: data as never }))
    const cards = w.findAll('[data-record-section="vehicles"] [data-vehicle]')
    expect(cards.map((c) => c.attributes('data-vehicle'))).toEqual(['tractor', 'trailer'])
    expect(cards[0]!.get('[data-f="typeCode"]').attributes('data-value')).toBe('303')
    expect(cards[1]!.get('[data-f="typeCode"]').attributes('data-value')).toBe('312')
    expect(cards[1]!.get('[data-f="headIndex"]').attributes('data-value')).toBe('0')
    expect(w.get('[data-td-nav] [data-nav-item="vehicles"]').attributes('data-state')).toBe('done')
    await typeInto('[data-f="driver.docNumber"]', 'N0000009')
    expect(text(w.get('[data-savebar-text]').text())).toContain('машины и водитель')
    api.saveDeclaration.mockResolvedValue(response({ data: data as never }))
    await w.get('[data-td-save]').trigger('click')
    await settle()
    const body = api.saveDeclaration.mock.calls[0][2]
    expect(body.data.driver.docNumber).toBe('N0000009')
    expect(body.data.vehicles).toEqual(vehicles)
    expect(body.data.transportMeans).toEqual(data.transportMeans)
  })

  it('добавить прицеп — тип пуст (связку выбирает декларант), ссылка на тягач; удалить тягач — ссылка снимается', async () => {
    await open(response({ data: { ...fullData(), vehicles: [vehicles[0]] } as never }))
    await w.get('[data-vehicle-add="trailer"]').trigger('click')
    let cards = w.findAll('[data-vehicle]')
    expect(cards[1]!.get('[data-f="typeCode"]').attributes('data-value')).toBe('')
    expect(cards[1]!.get('[data-f="vin"] input, input[data-f="vin"]').exists()).toBe(true)
    expect(cards[1]!.get('[data-f="headIndex"]').attributes('data-value')).toBe('0')
    await cards[0]!.get('[data-vehicle-delete]').trigger('click')
    cards = w.findAll('[data-vehicle]')
    expect(cards).toHaveLength(1)
    expect(cards[0]!.get('[data-f="headIndex"]').attributes('data-value')).toBe('')
  })

  it('сцепка: кнопка связки ставит коды обоим ТС и подсвечивается; у одиночной машины кнопок нет', async () => {
    const bare = vehicles.map((v) => ({ ...v, typeCode: null }))
    await open(response({ data: { ...fullData(), vehicles: bare, driver } as never }))
    expect(w.findAll('[data-vehicle-pair]')).toHaveLength(3)
    expect(w.find('[data-vehicle-pair][data-active]').exists()).toBe(false)
    const btn = w.get('[data-vehicle-pair="tractorSemi"]')
    expect(text(btn.text())).toBe('Тягач + полуприцеп (307 + 319)')
    await btn.trigger('click')
    const cards = w.findAll('[data-vehicle]')
    expect(cards[0]!.get('[data-f="typeCode"]').attributes('data-value')).toBe('307')
    expect(cards[1]!.get('[data-f="typeCode"]').attributes('data-value')).toBe('319')
    expect(w.get('[data-vehicle-pair="tractorSemi"]').attributes('data-active')).toBe('true')
    await w.get('[data-vehicle-pair="truckTrailer"]').trigger('click')
    expect(cards[1]!.get('[data-f="typeCode"]').attributes('data-value')).toBe('312')
    expect(w.get('[data-vehicle-pair="tractorSemi"]').attributes('data-active')).toBeUndefined()
    w.unmount()
    await open(response({ data: { ...fullData(), vehicles: [{ ...vehicles[0]!, role: 'truck' }], driver } as never }))
    expect(w.find('[data-vehicle-pairs]').exists()).toBe(false)
  })

  it('старая ТД без машин и водителя открывается: пусто, без ошибок', async () => {
    await open(response())
    expect(has('[data-vehicles-empty]')).toBe(true)
    expect(w.get('[data-td-nav] [data-nav-item="vehicles"]').attributes('data-state')).toBe('empty')
  })

  it('стык сервера 562e375: «Не заполнено» vehicles без индекса подписан и ведёт к разделу машин', async () => {
    await open(response({ missing: [{ key: 'vehicles', section: 'vehicles' }] }))
    const item = w.get('[data-td-missing-item]')
    expect(text(item.text())).toBe('Машины: тягач или грузовик')
    const spy = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {})
    await item.trigger('click')
    await settle()
    const sec = document.getElementById('sec-vehicles')!
    expect(spy.mock.instances[0]).toBe(sec)
    // Верх раздела — ниже липкой шапки (64 по умолчанию + 16), а не под ней (аудит 30.11).
    expect(sec.style.scrollMarginTop).toBe('80px')
    spy.mockRestore()
  })

  it('аудит 30.11: «Не заполнено» — строка CMR, номер документа гр. 44 и валюта товара подписаны', async () => {
    await open(response({ missing: [
      { key: 'doc44.cmr', section: 'doc44' }, { key: 'doc44[1].docNumber', section: 'doc44' }, { key: 'goods[0].currency', section: 'goods' },
      { key: 'guarantees[0].basisCode', section: 'guarantees' },
    ] }))
    expect(w.findAll('[data-td-missing-item]').map((i) => text(i.text())))
      .toEqual(['Гр. 44: строка CMR (02015)', 'Гр. 44, строка 2: номер документа', 'Товар 1: валюта', 'Обеспечение: основание непредоставления'])
  })

  it('обеспечение «Не требуется» — поле основания с кодом, у другого вида поля нет (01.12)', async () => {
    const data = fullData({ guarantees: [
      { guaranteeTypeCode: 'Не требуется', amount: null, currencyCode: null, number: 'KZ/0001', basisCode: '103' },
      { guaranteeTypeCode: 'Денежный залог', amount: 100, currencyCode: 'KZT', number: '1' },
    ] })
    await open(response({ data }))
    const fields = w.findAll('[data-f="basisCode"]')
    expect(fields).toHaveLength(1)
    expect((fields[0]!.element as HTMLInputElement).value ?? fields[0]!.find('input').element.value).toBe('103')
  })

  it('«Не заполнено» водителя ведёт к полю водителя', async () => {
    await open(response({ missing: [{ key: 'driver.fullName', section: 'vehicles' }, { key: 'vehicles[0].countryCode', section: 'vehicles' }] }))
    const items = w.findAll('[data-td-missing-item]')
    expect(items.map((i) => text(i.text()))).toEqual(['Водитель: ФИО', 'Машина 1: страна регистрации'])
    await items[0]!.trigger('click')
    await settle()
    const field = w.get('[data-f="driver.fullName"]').element
    expect(document.activeElement).toBe(field.matches('input') ? field : field.querySelector('input'))
  })

  it('расхождение итогов с партией — плашка с точными числами, 0,5 кг на 19 т видно', async () => {
    const data = fullData({ goods: [{ ...fullData().goods[0]!, packagesCount: 10, grossWeightKg: 19000.5, customsValue: 100 }] })
    await open(response({ data, totalsCheck: { places: { goods: 10, party: 10 }, grossKg: { goods: 19000.5, party: 19000 }, value: { goods: 100, party: 100 } } }))
    const banner = text(w.get('[data-td-totals]').text())
    expect(banner).toContain('Итоги товаров не сходятся с партией')
    expect(w.findAll('[data-td-totals-row]').map((r) => r.attributes('data-td-totals-row'))).toEqual(['grossKg'])
    expect(banner).toContain('19 000,5')
    expect(banner).toContain('19 000')
    expect(banner).toContain('+0,5')
  })

  it('ревью M8: в партии итог не указан, а в товарах есть — строка «в партии не указано»', async () => {
    const data = fullData({ goods: [{ ...fullData().goods[0]!, packagesCount: 10, grossWeightKg: 19000, customsValue: 100 }] })
    await open(response({ data, totalsCheck: { places: { goods: 10, party: 0 }, grossKg: { goods: 19000, party: 19000 }, value: { goods: 100, party: 100 } } }))
    const row = w.get('[data-td-totals-row="places"]')
    expect(text(row.text())).toBe('Места: товары 10, в партии не указано')
  })

  it('показ 09.12: в партии не внесён ни один итог — плашки итогов нет (карточка дополнится из ПИ при сохранении)', async () => {
    const data = fullData({ goods: [{ ...fullData().goods[0]!, packagesCount: 10, grossWeightKg: 19000, customsValue: 100 }] })
    await open(response({ data, totalsCheck: { places: { goods: 10, party: 0 }, grossKg: { goods: 19000, party: null }, value: { goods: 100, party: 0 } } }))
    expect(w.find('[data-td-totals]').exists()).toBe(false)
  })

  it('места: 3 товара на одной паллете — «Распределить 1 мест по весу» даёт 1/0/0 по брутто, плашка уходит', async () => {
    const g0 = fullData().goods[0]!
    const data = fullData({ goods: [
      { ...g0, packagesCount: 1, grossWeightKg: 50, customsValue: 100 },
      { ...g0, packagesCount: 1, grossWeightKg: 300, customsValue: 100 },
      { ...g0, packagesCount: 1, grossWeightKg: 150, customsValue: 100 },
    ] })
    await open(response({ data, totalsCheck: { places: { goods: 3, party: 1 }, grossKg: { goods: 500, party: 500 }, value: { goods: 300, party: 300 } } }))
    const btn = w.get('[data-td-distribute-places]')
    expect(text(btn.text())).toBe('Распределить 1 мест по весу')
    await btn.trigger('click')
    await settle()
    expect(w.find('[data-td-totals-row="places"]').exists()).toBe(false)
  })

  it('копия: виден получатель источника', async () => {
    api.listCopySources.mockResolvedValue([
      { partyId: 'old1', truckId: 't0', truckPlate: '777AAA02', tdNumber: '', updatedAtUtc: null, goodsCount: 1, matchedBy: ['destinationOffice'], recipientName: 'ТОО «Чужой»' },
    ])
    await open(response())
    await w.get('[data-td-copy]').trigger('click')
    await settle()
    expect(text(document.body.querySelector('[data-td-copy-source]')!.textContent ?? '')).toContain('Машина 777AAA02 · ТОО «Чужой»')
  })

  it('итоги сходятся — плашки нет', async () => {
    const data = fullData({ goods: [{ ...fullData().goods[0]!, packagesCount: 10, grossWeightKg: 19000, customsValue: 100 }] })
    await open(response({ data, totalsCheck: { places: { goods: 10, party: 10 }, grossKg: { goods: 19000, party: 19000 }, value: { goods: 100, party: 100 } } }))
    expect(has('[data-td-totals]')).toBe(false)
  })

  it('копия: в списке видно, по чему совпало', async () => {
    api.listCopySources.mockResolvedValue([
      { partyId: 'old1', truckId: 't0', truckPlate: '777AAA02', tdNumber: '', updatedAtUtc: null, goodsCount: 1, matchedBy: ['consignor', 'destinationOffice'] },
    ])
    await open(response())
    await w.get('[data-td-copy]').trigger('click')
    await settle()
    expect(text(document.body.querySelector('[data-td-copy-source]')!.textContent ?? '')).toContain('совпало: отправитель, пост назначения')
  })

  // ---- Этап 3: опись и акт осмотра ----
  const openDocs = async () => {
    await w.get('[data-td-docs]').trigger('keydown', { key: 'Enter' })
    await vi.waitFor(() => expect(document.body.querySelectorAll('[role="menuitem"]')).toHaveLength(4))
    return [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')]
  }

  it('«Документы»: опись и акт скачиваются из сохранённой ПИ', async () => {
    await open(response())
    api.downloadPartyDoc.mockResolvedValue({ blob: new Blob(['x']), fileName: 'Опись 123ASD12 INV-1.docx' })
    const items = await openDocs()
    expect(items.map((i) => text(i.textContent ?? ''))).toEqual(['Книга документов (.xlsx)', 'Опись документов (.docx)', 'Акт осмотра (.docx)', 'Договор экспедиции (.docx)'])
    items[1]!.click()
    await vi.waitFor(() => expect(dl.saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'Опись 123ASD12 INV-1.docx'))
    expect(api.downloadPartyDoc).toHaveBeenCalledWith('t1', 'p1', 'inventory', 'inventory.docx')

    api.downloadPartyDoc.mockResolvedValue({ blob: new Blob(['y']), fileName: 'Акт осмотра 123ASD12.docx' })
    ;(await openDocs())[2]!.click()
    await vi.waitFor(() => expect(api.downloadPartyDoc).toHaveBeenLastCalledWith('t1', 'p1', 'inspection-act', 'inspection-act.docx'))
  })

  it('«Документы»: черновик и несохранённые правки — пункты выключены с подсказкой «Сначала сохраните ПИ»', async () => {
    await open(response({ isDraft: true }))
    let items = await openDocs()
    expect(items.every((i) => i.hasAttribute('data-disabled'))).toBe(true)
    expect(text(items[0]!.textContent ?? '')).toContain('Сначала сохраните ПИ')
    items[0]!.click()
    await settle()
    expect(api.downloadPartyDoc).not.toHaveBeenCalled()
    w.unmount()
    document.body.innerHTML = ''

    await open(response())
    items = await openDocs()
    expect(items.some((i) => i.hasAttribute('data-disabled'))).toBe(false)
    await w.get('[data-td-docs]').trigger('keydown', { key: 'Escape' })
    await typeInto('[data-f="sealNumber"], [data-td-sections] input', 'ПРАВКА')
    items = await openDocs()
    expect(items.every((i) => i.hasAttribute('data-disabled'))).toBe(true)
  })

  it('«Документы»: 409 declaration_not_saved — понятный текст', async () => {
    await open(response())
    api.downloadPartyDoc.mockRejectedValue(httpError(409, new Blob([JSON.stringify({ code: 'declaration_not_saved', error: 'x' })])))
    ;(await openDocs())[0]!.click()
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith('ПИ ещё не сохранена. Сохраните ПИ и скачайте документ снова.'))
    expect(dl.saveBlob).not.toHaveBeenCalled()
  })

  it('«Документы»: договор экспедиции; нет шаблона — 409 contract_template_missing с подсказкой', async () => {
    await open(response())
    api.downloadPartyDoc.mockResolvedValue({ blob: new Blob(['z']), fileName: 'Договор экспедиции 123ASD12.docx' })
    ;(await openDocs())[3]!.click()
    await vi.waitFor(() => expect(dl.saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'Договор экспедиции 123ASD12.docx'))
    expect(api.downloadPartyDoc).toHaveBeenLastCalledWith('t1', 'p1', 'contract', 'contract.docx')

    api.downloadPartyDoc.mockRejectedValue(httpError(409, new Blob([JSON.stringify({ code: 'contract_template_missing', error: 'x' })])))
    ;(await openDocs())[3]!.click()
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith('Шаблон договора экспедиции не загружен. Загрузите .docx в «Настройки → Авто-транзит».'))
  })

  it('«Документы»: книга документов (.xlsx) — первым пунктом; предупреждения сервера и «нет шаблона» — понятным текстом', async () => {
    await open(response())
    api.downloadPartyDoc.mockResolvedValue({ blob: new Blob(['k']), fileName: 'Книга документов 123ASD12.xlsx', warnings: 'Перевозчик (G46)' })
    ;(await openDocs())[0]!.click()
    await vi.waitFor(() => expect(dl.saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'Книга документов 123ASD12.xlsx'))
    expect(api.downloadPartyDoc).toHaveBeenLastCalledWith('t1', 'p1', 'workbook', 'workbook.xlsx')
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('Перевозчик (G46)'), 12)

    api.downloadPartyDoc.mockRejectedValue(httpError(409, new Blob([JSON.stringify({ code: 'workbook_template_missing', error: 'x' })])))
    ;(await openDocs())[0]!.click()
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith('Загрузите шаблон книги документов в настройках авто-транзита: «Настройки → Авто-транзит».'))
  })
  describe('«Товары для КЕДЕН»', () => {
    const clip = vi.fn()
    const dom = (sel: string) => document.body.querySelector<HTMLElement>(sel)
    const openKeden = async () => {
      await w.get('[data-td-keden]').trigger('click')
      await settle()
    }
    beforeEach(() => {
      clip.mockReset().mockResolvedValue(undefined)
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: clip }, configurable: true })
    })

    it('товары в порядке: «Копировать» кладёт в буфер TSV и показывает тост', async () => {
      await open(response({ data: fullData({ goods: manyGoods(2) }) }))
      await openKeden()
      expect(dom('[data-td-keden-errors]')).toBeNull()
      expect(dom('[data-td-keden-copy]')!.hasAttribute('disabled')).toBe(false)
      dom('[data-td-keden-copy]')!.click()
      await vi.waitFor(() => expect(clip).toHaveBeenCalledTimes(1))
      const tsv = clip.mock.calls[0]![0] as string
      const lines = tsv.split('\n')
      // 11.12.2026: формат файла декларантов — строка заголовков и 11 столбцов
      expect(lines).toHaveLength(3)
      expect(lines[0]!.split('\t')).toEqual(['код', 'наим', 'ВЕС', 'сумма', 'количество груз мест', 'вид упак', 'валюта', 'признак', 'информац об упак', 'вид инфо об упак', 'коли упак'])
      const cells = lines[1]!.split('\t')
      expect(cells).toHaveLength(11)
      expect([cells[0], cells[1], cells[3], cells[6], cells[7]]).toEqual(['8471300000', 'Товар 1', '1234.5678', 'USD', '1'])
      await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith('Скопировано: 2 товаров'))
    })

    it('«Скачать Excel» отдаёт файл с именем из госномера и партии', async () => {
      await open(response({ data: fullData({ goods: manyGoods(1) }) }))
      await openKeden()
      dom('[data-td-keden-xlsx]')!.click()
      await vi.waitFor(() => expect(dl.saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'Товары-КЕДЕН-123ASD12-1.xlsx'))
    })

    it('ошибка проверки (нет товаров): обе кнопки неактивны, буфер не трогается', async () => {
      await open(response({ data: fullData({ goods: [] }) }))
      await openKeden()
      expect(text(dom('[data-td-keden-errors]')!.textContent ?? '')).toContain('В ТД нет товаров')
      expect(dom('[data-td-keden-copy]')!.hasAttribute('disabled')).toBe(true)
      expect(dom('[data-td-keden-xlsx]')!.hasAttribute('disabled')).toBe(true)
      dom('[data-td-keden-copy]')!.click()
      await settle()
      expect(clip).not.toHaveBeenCalled()
    })

    it('схема столбцов: подпись по ключу перевода, тип КЕДЕН — буквально (аудит 30.11)', async () => {
      await open(response({ data: fullData({ goods: manyGoods(1) }) }))
      await openKeden()
      const rows = [...document.body.querySelectorAll('[data-td-keden-scheme-row]')].map((r) => text(r.textContent ?? ''))
      expect(rows).toHaveLength(11)
      expect(rows[0]).toBe('1. код — Код ТН ВЭД → *Код ТН ВЭД')
      expect(rows[10]).toBe('11. коли упак — Количество упаковок → *Количество упаковок')
      expect(rows.join(' ')).not.toContain('broker.autoTransit')
    })

    it('черновик: предупреждение «сохраните ТД»', async () => {
      await open(response({ isDraft: true, data: fullData({ goods: manyGoods(1) }) }))
      await openKeden()
      expect(text(dom('[data-td-keden-stale]')!.textContent ?? '')).toContain('Сохраните ТД')
    })

    it('сбой буфера обмена — сообщение об ошибке', async () => {
      clip.mockRejectedValue(new Error('denied'))
      await open(response({ data: fullData({ goods: manyGoods(1) }) }))
      await openKeden()
      dom('[data-td-keden-copy]')!.click()
      await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Не удалось скопировать')))
    })
  })
})

describe('TdPage: общая ПИ (01.12.2026)', () => {
  it('главная: блок «Машины в ПИ» — машины группы со ссылками, доли и сумма', async () => {
    await open(response({
      group: [
        { truckId: 't1', plate: '123ASD12', partyId: 'p1', partyNumber: 1, places: 100, grossKg: 2000, value: 5000 },
        { truckId: 't2', plate: '555XYZ01', partyId: 'p9', partyNumber: 2, places: 50, grossKg: 1000.5, value: 2500 },
      ],
      groupFiles: [],
    }))
    const block = w.get('[data-td-group]')
    expect(text(block.text())).toContain('Машины в ПИ: 2')
    expect(w.findAll('[data-td-group-member]')).toHaveLength(2)
    expect(text(w.get('[data-td-group-member="p1"]').text())).toContain('главная')
    expect(w.get('[data-td-group-member="p9"] a').attributes('href')).toBe('/auto-transit/t2')
    expect(text(w.get('[data-td-group-total]').text())).toMatch(/Итого: мест 150 · 3\s?000,5 кг · 7\s?500/)
    expect(api.getTruck).not.toHaveBeenCalled()
  })

  it('без группы блока нет', async () => {
    await open(response({ group: [], groupFiles: [] }))
    expect(has('[data-td-group]')).toBe(false)
  })

  it('присоединённая (только чтение): вместо формы — плашка со ссылкой на ПИ главной партии', async () => {
    api.getTruck.mockResolvedValue({
      parties: [{ id: 'p1', lead: { partyId: 'lp', truckId: 'tl', plate: '777ABC02', partyNumber: 1 } }],
    })
    await open(response({ readOnly: true, group: [], groupFiles: [] }))
    expect(api.getTruck).toHaveBeenCalledWith('t1', { silent: true })
    expect(has('[data-td-attached]')).toBe(true)
    expect(has('[data-td-sections]')).toBe(false)
    expect(text(w.get('[data-td-attached]').text())).toContain('машина 777ABC02, партия 1')
    expect(w.get('[data-td-lead-link]').attributes('href')).toBe('/auto-transit/tl/parties/lp/td')
  })

  it('только чтение без общей ПИ — обычная форма', async () => {
    await open(response({ readOnly: true }))
    expect(has('[data-td-attached]')).toBe(false)
    expect(has('[data-td-sections]')).toBe(true)
  })
})
