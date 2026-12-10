import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, reactive } from 'vue'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { mountWithI18n } from '@/test/mountWithI18n'

const api = vi.hoisted(() => ({ getSettings: vi.fn() }))
vi.mock('@/api/autoTransit', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/api/autoTransit')>()), ...api }))
vi.mock('@/api/references', async () => ({ referencesApi: (await import('@/views/broker/transit/record/sections/__tests__/harness')).refsApi }))

import TdSectionVehicles from '../TdSectionVehicles.vue'
import { dataToAuto, type AutoPart } from '../tdModel'
import { provideRecordRefs } from '@/views/broker/transit/record/sections/refs'
import { ComboStub, SelectStub, primeRefs } from '@/views/broker/transit/record/sections/__tests__/harness'

// 11.12.2026: блок «Представитель по доверенности» в «Машины и водитель». Все данные выдуманные.
const REPS = [
  { fullName: 'ПЕРВЫЙ ТЕСТ', iin: '000000000017', idDoc: '000000001 от 02.01.2020', address: 'Г. НИГДЕ' },
  { fullName: 'ВТОРОЙ ТЕСТ', iin: null, idDoc: null, address: null },
]
let w: VueWrapper
let auto: AutoPart
const mountSection = async (readonly = false) => {
  const Host = defineComponent({
    setup() {
      provideRecordRefs()
      return () => h(TdSectionVehicles, { auto, readonly })
    },
  })
  w = mountWithI18n(Host, { attachTo: document.body, global: { stubs: { ZSelect: SelectStub, ZCombobox: ComboStub } } })
  await flushPromises()
}
const field = (name: string) => w.get(`[data-f="representative.${name}"]`)
const value = (name: string) => (field(name).element as HTMLInputElement).value

beforeEach(() => {
  setActivePinia(createPinia())
  primeRefs()
  auto = reactive(dataToAuto(null)) as AutoPart
  api.getSettings.mockResolvedValue({ representatives: REPS })
})
afterEach(() => {
  w?.unmount()
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('TdSectionVehicles: представитель по доверенности', () => {
  it('выбор из списка фирмы подставляет все поля, их можно править; очистка выбора очищает поля', async () => {
    await mountSection()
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

  it('ИИН: только цифры, не больше 12; неполный — подсказка об ошибке', async () => {
    await mountSection()
    await field('iin').setValue('12 34-5')
    expect(auto.representative.iin).toBe('12345')
    expect(w.get('[data-vehicles-representative]').text()).toContain('ИИН — 12 цифр')
    await field('iin').setValue('0000000000179')
    expect(auto.representative.iin).toBe('000000000017')
    expect(w.get('[data-vehicles-representative]').text()).not.toContain('ИИН — 12 цифр')
  })

  it('список не загрузился или пуст — блок без выбора; только чтение — поля выключены, настройки не запрашиваются', async () => {
    api.getSettings.mockRejectedValue(new Error('500'))
    await mountSection()
    expect(w.find('[data-f="representative.pick"]').exists()).toBe(false)
    expect(w.find('[data-f="representative.fullName"]').exists()).toBe(true)
    w.unmount()

    api.getSettings.mockClear()
    await mountSection(true)
    expect(api.getSettings).not.toHaveBeenCalled()
    expect((field('fullName').element as HTMLInputElement).disabled).toBe(true)
  })
})
