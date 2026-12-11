import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, reactive, ref } from 'vue'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { mountWithI18n } from '@/test/mountWithI18n'

const api = vi.hoisted(() => ({ getSettings: vi.fn() }))
vi.mock('@/api/autoTransit', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/api/autoTransit')>()), ...api }))
vi.mock('@/api/references', async () => ({ referencesApi: (await import('@/views/broker/transit/record/sections/__tests__/harness')).refsApi }))

import TdRepresentative from '../TdRepresentative.vue'
import TdSectionVehicles from '../TdSectionVehicles.vue'
import { dataToAuto, type AutoPart } from '../tdModel'
import SectionCarriers from '@/views/broker/transit/record/sections/SectionCarriers.vue'
import { provideRecordRefs } from '@/views/broker/transit/record/sections/refs'
import { ComboStub, SelectStub, emptyDraft, primeRefs } from '@/views/broker/transit/record/sections/__tests__/harness'

// «Представитель по доверенности» ПИ: с 11.12.2026 (вторая волна) — в разделе «Перевозчики», под перевозчиком.
// Все данные выдуманные.
const REPS = [
  { fullName: 'ПЕРВЫЙ ТЕСТ', iin: '000000000017', idDoc: '000000001 от 02.01.2020', address: 'Г. НИГДЕ' },
  { fullName: 'ВТОРОЙ ТЕСТ', iin: null, idDoc: null, address: null },
]
let w: VueWrapper
let auto: AutoPart
const reloadKey = ref(1)
const stubs = { ZSelect: SelectStub, ZCombobox: ComboStub }
const mountBlock = async (readonly = false) => {
  const Host = defineComponent({ setup: () => () => h(TdRepresentative, { auto, readonly, reloadKey: reloadKey.value }) })
  w = mountWithI18n(Host, { attachTo: document.body, global: { stubs } })
  await flushPromises()
}
const field = (name: string) => w.get(`[data-f="representative.${name}"]`)
const value = (name: string) => (field(name).element as HTMLInputElement).value
const remember = () => w.find('[data-representative-remember]')

beforeEach(() => {
  setActivePinia(createPinia())
  primeRefs()
  auto = reactive(dataToAuto(null)) as AutoPart
  reloadKey.value = 1
  api.getSettings.mockResolvedValue({ representatives: REPS })
})
afterEach(() => {
  w?.unmount()
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('TdRepresentative: представитель по доверенности', () => {
  it('выбор из списка фирмы подставляет все поля, их можно править; очистка выбора очищает поля', async () => {
    await mountBlock()
    const pick = field('pick')
    expect(pick.findAll('[data-option]').map((o) => o.text())).toEqual(['ПЕРВЫЙ ТЕСТ · 000000000017', 'ВТОРОЙ ТЕСТ'])
    await pick.get('[data-option="0"]').trigger('click')
    expect(auto.representative).toEqual(REPS[0])
    expect(value('fullName')).toBe('ПЕРВЫЙ ТЕСТ')
    expect(pick.attributes('data-value')).toBe('0')

    await field('address').setValue('ДРУГОЙ АДРЕС')
    expect(auto.representative.address).toBe('ДРУГОЙ АДРЕС')
    expect(auto.representative.fullName).toBe('ПЕРВЫЙ ТЕСТ')
    // После правки поля не совпадают ни с одной строкой списка — выбор пуст.
    expect(field('pick').attributes('data-value')).toBe('')

    await field('pick').get('[data-clear]').trigger('click')
    expect(auto.representative).toEqual({ fullName: null, iin: null, idDoc: null, address: null })
  })

  it('подсказка: в КЕДЕН — первым представителем перевозчика; для черновика достаточно ФИО', async () => {
    await mountBlock()
    const text = w.get('[data-td-representative]').text()
    expect(text).toContain('Представитель перевозчика по доверенности')
    expect(text).toContain('первым представителем перевозчика')
    expect(text).toContain('водитель — вторым')
    expect(text).toContain('достаточно ФИО')
    expect(text).toContain('книги документов (.xlsx)')
  })

  it('ИИН: только цифры, не больше 12; неполный — подсказка об ошибке', async () => {
    await mountBlock()
    await field('iin').setValue('12 34-5')
    expect(auto.representative.iin).toBe('12345')
    expect(w.get('[data-td-representative]').text()).toContain('ИИН — 12 цифр')
    await field('iin').setValue('0000000000179')
    expect(auto.representative.iin).toBe('000000000017')
    expect(w.get('[data-td-representative]').text()).not.toContain('ИИН — 12 цифр')
  })

  it('«Запомнить в списке фирмы»: только для нового человека; отметка ставит флаг, смена на известного его снимает', async () => {
    await mountBlock()
    // ФИО пусто — запоминать некого.
    expect(remember().exists()).toBe(false)
    // Человек из списка (регистр и пробелы не важны) — отметки нет.
    await field('fullName').setValue('  первый   тест ')
    expect(remember().exists()).toBe(false)

    await field('fullName').setValue('НОВИКОВ ТЕСТ')
    expect(remember().exists()).toBe(true)
    expect(remember().text()).toContain('Запомнить в списке фирмы')
    await remember().get('[role="checkbox"]').trigger('click')
    expect(auto.rememberRepresentative).toBe(true)

    // Выбрали известного — флаг снят вместе с отметкой.
    await field('pick').get('[data-option="1"]').trigger('click')
    await flushPromises()
    expect(remember().exists()).toBe(false)
    expect(auto.rememberRepresentative).toBe(false)
  })

  it('ПИ сохранили (версия выросла) — список перечитывается: запомненный представитель появляется в выборе', async () => {
    await mountBlock()
    expect(api.getSettings).toHaveBeenCalledTimes(1)
    api.getSettings.mockResolvedValue({ representatives: [...REPS, { fullName: 'НОВИКОВ ТЕСТ', iin: null, idDoc: null, address: null }] })
    reloadKey.value = 2
    await flushPromises()
    expect(api.getSettings).toHaveBeenCalledTimes(2)
    expect(field('pick').findAll('[data-option]')).toHaveLength(3)
  })

  it('список не загрузился или пуст — блок без выбора; только чтение — поля выключены, настройки не запрашиваются', async () => {
    api.getSettings.mockRejectedValue(new Error('500'))
    await mountBlock()
    expect(w.find('[data-f="representative.pick"]').exists()).toBe(false)
    expect(w.find('[data-f="representative.fullName"]').exists()).toBe(true)
    // Без списка нового человека всё равно можно запомнить.
    await field('fullName').setValue('НОВИКОВ ТЕСТ')
    expect(remember().exists()).toBe(true)
    w.unmount()

    api.getSettings.mockClear()
    auto.representative.fullName = 'НОВИКОВ ТЕСТ'
    await mountBlock(true)
    expect(api.getSettings).not.toHaveBeenCalled()
    expect((field('fullName').element as HTMLInputElement).disabled).toBe(true)
    expect(remember().exists()).toBe(false)
  })
})

describe('раздел «Перевозчики» ПИ: представитель под перевозчиком, проверка ИИН/БИН', () => {
  const mountCarriers = async (kzBinCheck: boolean) => {
    const draft = emptyDraft()
    draft.carriers.push(
      { role: 'Перевозчик', subjectType: 'ИП', bin: '0207025001050', name: 'ИП ТЕСТОВЫЙ', countryCode: '398', phone: null, email: null },
      { role: 'Перевозчик', subjectType: null, bin: '0207025001050', name: 'FOREIGN LLC', countryCode: '156', phone: null, email: null },
      { role: 'Перевозчик', subjectType: null, bin: '020702500105', name: 'ТОО ТЕСТ', countryCode: null, phone: null, email: null },
    )
    const Host = defineComponent({
      setup() {
        provideRecordRefs()
        return () => h(SectionCarriers, { draft, readonly: false, kzBinCheck }, { after: () => h(TdRepresentative, { auto, readonly: false }) })
      },
    })
    w = mountWithI18n(Host, { attachTo: document.body, global: { stubs } })
    await flushPromises()
    return draft
  }

  it('блок представителя — внутри раздела «Перевозчики» (якорь sec-carriers), после перевозчиков; в «Машины и водитель» его нет', async () => {
    await mountCarriers(true)
    const section = w.get('section#sec-carriers')
    expect(section.find('[data-td-representative]').exists()).toBe(true)
    const html = section.html()
    expect(html.indexOf('data-repeat-item')).toBeLessThan(html.indexOf('data-td-representative'))
    w.unmount()

    const Host = defineComponent({ setup() { provideRecordRefs(); return () => h(TdSectionVehicles, { auto, readonly: false }) } })
    w = mountWithI18n(Host, { attachTo: document.body, global: { stubs } })
    await flushPromises()
    expect(w.get('section#sec-vehicles').find('[data-f="representative.fullName"]').exists()).toBe(false)
  })

  it('перевозчик из Казахстана с ИИН/БИН из 13 цифр — ошибка под полем; иностранный и 12 цифр — без ошибки; исправили — ушла', async () => {
    const draft = await mountCarriers(true)
    const rows = w.findAll('[data-repeat-item]')
    expect(rows[0]!.text()).toContain('ИИН/БИН — 12 цифр, введено 13')
    expect(rows[1]!.text()).not.toContain('12 цифр')
    expect(rows[2]!.text()).not.toContain('12 цифр')
    draft.carriers[0]!.bin = '020702500105'
    await flushPromises()
    expect(w.findAll('[data-repeat-item]')[0]!.text()).not.toContain('12 цифр')
  })

  it('без kzBinCheck (запись ЖД-транзита) проверки нет', async () => {
    await mountCarriers(false)
    expect(w.get('section#sec-carriers').text()).not.toContain('введено 13')
  })
})
