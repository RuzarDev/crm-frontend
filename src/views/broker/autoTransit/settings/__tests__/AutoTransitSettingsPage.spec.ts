import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { mountWithI18n } from '@/test/mountWithI18n'
import type { AutoTransitSettings } from '@/api/autoTransit'
import { useAuthStore } from '@/stores/auth'
import { ComboStub, SelectStub } from '@/views/broker/transit/record/sections/__tests__/harness'
import { confirmState } from '@/ui/confirm'

const api = vi.hoisted(() => ({
  getSettings: vi.fn(), saveSettings: vi.fn(), uploadContractTemplate: vi.fn(), deleteContractTemplate: vi.fn(), downloadContractTemplate: vi.fn(),
  uploadWorkbookTemplate: vi.fn(), deleteWorkbookTemplate: vi.fn(), downloadWorkbookTemplate: vi.fn(),
}))
vi.mock('@/api/autoTransit', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/api/autoTransit')>()), ...api }))
const msg = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))
vi.mock('@/ui/message', () => ({ message: msg }))

import AutoTransitSettingsPage from '../AutoTransitSettingsPage.vue'

// Значения по умолчанию — из контракта (план 2026-11-25): основание 103, шесть строк шаблона гр. 44.
const DEFAULTS = (): AutoTransitSettings => ({
  guaranteeTypeCode: null, guaranteeBasisCode: '103', aeoCertificateNumber: null, aeoCertificateDate: null,
  doc44Template: [
    { code: '02015', name: 'CMR', fileKind: 'cmr' },
    { code: '04021', name: 'Инвойс', fileKind: 'invoice' },
    { code: '04131', name: 'Упаковочный лист', fileKind: 'packing' },
    { code: '09011', name: 'Свидетельство УЭО', fileKind: null },
    { code: '11005', name: 'Договор транспортной экспедиции', fileKind: null },
    { code: '10022', name: 'Паспорт водителя', fileKind: 'passport' },
  ],
})

let w: VueWrapper
const mountAs = async (perms: string[]) => {
  const auth = useAuthStore()
  auth.role = 'manager'
  auth.permissions = perms
  w = mountWithI18n(AutoTransitSettingsPage, { attachTo: document.body, global: { stubs: { ZSelect: SelectStub, ZCombobox: ComboStub } } })
  await flushPromises()
}
const setInput = async (sel: string, v: string) => {
  const el = w.get(sel)
  const input = el.element.tagName === 'INPUT' ? el : el.get('input')
  await input.setValue(v)
}

beforeEach(() => {
  setActivePinia(createPinia())
  api.getSettings.mockResolvedValue(DEFAULTS())
})
afterEach(() => {
  w?.unmount()
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('AutoTransitSettingsPage', () => {
  it('показывает обеспечение и шаблон гр. 44 из ответа', async () => {
    await mountAs(['autotransit.read', 'autotransit.manage'])
    expect(w.get('h1').text()).toBe('Авто-транзит')
    expect((w.get('[data-f="guaranteeBasisCode"]').element as HTMLInputElement).value).toBe('103')
    const rows = w.findAll('[data-doc44-row]')
    expect(rows).toHaveLength(6)
    expect((rows[0]!.get('[data-f="code"]').element as HTMLInputElement).value).toBe('02015')
    expect(rows[0]!.get('[data-f="fileKind"]').attributes('data-value')).toBe('cmr')
    expect(rows[3]!.get('[data-f="fileKind"]').attributes('data-value')).toBe('')
    expect(w.get('[data-settings-save]').attributes('disabled')).toBeDefined()
  })

  it('правка и сохранение: PUT целиком, без лишних пробелов; тост', async () => {
    await mountAs(['autotransit.read', 'autotransit.manage'])
    await setInput('[data-f="aeoCertificateNumber"]', ' KZ/УЭО/0001 ')
    await w.get('[data-doc44-row]:last-child [data-doc44-delete]').trigger('click')
    // 18.12.2026: счётчик номера договора экспедиции — префикс и следующий номер (только цифры)
    await setInput('[data-f="contractNumberPrefix"]', ' UN2026/ ')
    await setInput('[data-f="contractNumberNext"]', '17a9')
    const saved = { ...DEFAULTS(), aeoCertificateNumber: 'KZ/УЭО/0001' }
    api.saveSettings.mockResolvedValue(saved)
    await w.get('[data-settings-form]').trigger('submit')
    await flushPromises()
    const body = api.saveSettings.mock.calls[0]![0] as AutoTransitSettings
    expect(body.aeoCertificateNumber).toBe('KZ/УЭО/0001')
    expect(body.guaranteeBasisCode).toBe('103')
    expect([body.contractNumberPrefix, body.contractNumberNext]).toEqual(['UN2026/', 179])
    expect(body.doc44Template.map((d) => d.code)).toEqual(['02015', '04021', '04131', '09011', '11005'])
    expect(msg.success).toHaveBeenCalledWith('Настройки авто-транзита сохранены')
  })

  it('код вида не из 5 цифр или пустое название — ошибка под строкой, запрос не уходит', async () => {
    await mountAs(['autotransit.read', 'autotransit.manage'])
    await w.get('[data-doc44-add]').trigger('click')
    const last = () => w.findAll('[data-doc44-row]').at(-1)!
    await last().get('[data-f="code"]').setValue('123')
    await w.get('[data-settings-form]').trigger('submit')
    await flushPromises()
    expect(api.saveSettings).not.toHaveBeenCalled()
    expect(last().text()).toContain('Код вида — 5 цифр')
    expect(last().text()).toContain('Введите название')
  })

  it('без права manage — только чтение', async () => {
    await mountAs(['autotransit.read'])
    expect(w.find('[data-settings-readonly]').exists()).toBe(true)
    expect(w.find('[data-settings-save]').exists()).toBe(false)
    expect(w.find('[data-doc44-add]').exists()).toBe(false)
    expect(w.get('[data-f="guaranteeBasisCode"]').attributes('disabled')).toBeDefined()
  })

  it('сбой загрузки — сообщение и «Повторить»', async () => {
    api.getSettings.mockRejectedValueOnce(new Error('net'))
    await mountAs(['autotransit.manage'])
    expect(w.find('[data-settings-error]').exists()).toBe(true)
    await w.get('[data-settings-retry]').trigger('click')
    await flushPromises()
    expect(w.findAll('[data-doc44-row]')).toHaveLength(6)
  })
  it('ревью M7: вид файла модуля (packingList) показывается и сохраняется как есть', async () => {
    api.getSettings.mockResolvedValue({ ...DEFAULTS(), doc44Template: [{ code: '04131', name: 'Упаковочный', fileKind: 'packingList' }] })
    await mountAs(['autotransit.read', 'autotransit.manage'])
    const sel = w.get('[data-doc44-row] [data-f="fileKind"]')
    expect(sel.attributes('data-value')).toBe('packingList')
    expect(sel.get('[data-option="packingList"]').text()).toBe('Упаковочный лист')
    await setInput('[data-f="aeoCertificateNumber"]', 'N1')
    api.saveSettings.mockResolvedValue(DEFAULTS())
    await w.get('[data-settings-form]').trigger('submit')
    await flushPromises()
    expect((api.saveSettings.mock.calls[0]![0] as AutoTransitSettings).doc44Template[0]!.fileKind).toBe('packingList')
  })

  it('ревью M1: общий ключ doc44Template и ключи строк сервера видны; больше 30 строк не добавить', async () => {
    await mountAs(['autotransit.read', 'autotransit.manage'])
    await setInput('[data-f="aeoCertificateNumber"]', 'N1')
    api.saveSettings.mockRejectedValue(Object.assign(new Error('400'), { response: { status: 400, data: { errors: {
      doc44Template: ['Не больше 30 документов в шаблоне.'], 'doc44Template.1.fileKind': ['Неизвестный вид файла «x».'],
    } } } }))
    await w.get('[data-settings-form]').trigger('submit')
    await flushPromises()
    expect(w.get('[data-doc44-error]').text()).toBe('Не больше 30 документов в шаблоне.')
    expect(w.findAll('[data-doc44-row]')[1]!.text()).toContain('Неизвестный вид файла «x».')
    for (let i = 0; i < 30; i++) {
      const add = w.find('[data-doc44-add]')
      if (add.attributes('disabled') !== undefined) break
      await add.trigger('click')
    }
    expect(w.findAll('[data-doc44-row]')).toHaveLength(30)
    expect(w.get('[data-doc44-add]').attributes('disabled')).toBeDefined()
    expect(w.text()).toContain('Не больше 30 строк')
  })

  it('ревью M4: 409 conflict — свой текст', async () => {
    await mountAs(['autotransit.read', 'autotransit.manage'])
    await setInput('[data-f="aeoCertificateNumber"]', 'N1')
    api.saveSettings.mockRejectedValue(Object.assign(new Error('409'), { response: { status: 409, data: { code: 'conflict' } } }))
    await w.get('[data-settings-form]').trigger('submit')
    await flushPromises()
    expect(msg.error).toHaveBeenCalledWith('Настройки только что сохранил другой пользователь. Обновите страницу и повторите.')
  })

  // ---- Этап 3б: шаблон договора экспедиции ----
  const KEYS = ['номер_договора', 'заказчик', 'госномер']
  const withTemplate = (t: AutoTransitSettings['contractTemplate']) => api.getSettings.mockResolvedValue({ ...DEFAULTS(), contractTemplate: t, contractKeys: KEYS })
  const pickFile = async (file: File) => {
    const input = w.get('[data-contract-input]')
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
    await input.trigger('change')
    await flushPromises()
  }

  it('договор: без шаблона — подсказка, список ключей в двойных скобках с пояснением', async () => {
    withTemplate(null)
    await mountAs(['autotransit.read', 'autotransit.manage'])
    expect(w.find('[data-contract-none]').exists()).toBe(true)
    expect(w.find('[data-contract-delete]').exists()).toBe(false)
    const keys = w.findAll('[data-contract-key]').map((k) => k.text())
    expect(keys).toHaveLength(3)
    expect(keys[0]).toContain('{{номер_договора}}')
    expect(keys[0]).toContain('номер ПИ')
    expect(keys[2]).toContain('тягач-прицеп')
    expect(w.get('[data-contract-upload]').text()).toBe('Загрузить шаблон')
  })

  it('договор: загрузка .docx — сведения о файле и незнакомые ключи; не .docx — ошибка без запроса', async () => {
    withTemplate(null)
    await mountAs(['autotransit.read', 'autotransit.manage'])
    await pickFile(new File(['x'], 'договор.pdf'))
    expect(api.uploadContractTemplate).not.toHaveBeenCalled()
    expect(w.get('[data-contract-error]').text()).toBe('Нужен файл Word .docx до 2 МБ.')

    api.uploadContractTemplate.mockResolvedValue({ fileName: 'Шаблон.docx', sizeBytes: 40960, uploadedAtUtc: '2026-11-25T10:00:00Z', unknownKeys: ['адрес'] })
    await pickFile(new File(['x'], 'Шаблон.docx'))
    expect(api.uploadContractTemplate).toHaveBeenCalledTimes(1)
    expect(w.get('[data-contract-file]').text()).toContain('Шаблон.docx')
    expect(w.get('[data-contract-file]').text()).toContain('25.11.2026')
    expect(w.get('[data-contract-unknown]').text()).toContain('{{адрес}}')
    expect(w.find('[data-contract-error]').exists()).toBe(false)
    expect(msg.success).toHaveBeenCalledWith('Шаблон загружен')
  })

  it('договор: 400 сервера — текст под блоком', async () => {
    withTemplate(null)
    await mountAs(['autotransit.read', 'autotransit.manage'])
    api.uploadContractTemplate.mockRejectedValue(Object.assign(new Error('400'), { response: { status: 400, data: { errors: { file: 'Файл повреждён' } } } }))
    await pickFile(new File(['x'], 'a.docx'))
    expect(w.get('[data-contract-error]').text()).toBe('Файл повреждён')
  })

  it('договор: удаление — после подтверждения', async () => {
    withTemplate({ fileName: 'Шаблон.docx', sizeBytes: 1000, uploadedAtUtc: '2026-11-25T10:00:00Z' })
    await mountAs(['autotransit.read', 'autotransit.manage'])
    expect(w.get('[data-contract-upload]').text()).toBe('Заменить шаблон')
    api.deleteContractTemplate.mockResolvedValue(undefined)
    await w.get('[data-contract-delete]').trigger('click')
    await flushPromises()
    expect(confirmState.open).toBe(true)
    confirmState.resolve(true)
    await flushPromises()
    expect(api.deleteContractTemplate).toHaveBeenCalledTimes(1)
    expect(w.find('[data-contract-none]').exists()).toBe(true)
  })

  it('договор: только чтение — без загрузки и удаления, скачать можно', async () => {
    withTemplate({ fileName: 'Шаблон.docx', sizeBytes: 1000, uploadedAtUtc: '2026-11-25T10:00:00Z' })
    await mountAs(['autotransit.read'])
    expect(w.find('[data-contract-upload]').exists()).toBe(false)
    expect(w.find('[data-contract-delete]').exists()).toBe(false)
    expect(w.find('[data-contract-download]').exists()).toBe(true)
  })
  // ---- 11.12.2026: книга документов и представители по доверенности ----
  const pickWorkbook = async (file: File) => {
    const input = w.get('[data-workbook-input]')
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
    await input.trigger('change')
    await flushPromises()
  }

  it('книга документов: без шаблона — подсказка; не .xlsx — ошибка без запроса; загрузка — файл и поля без подписи', async () => {
    await mountAs(['autotransit.read', 'autotransit.manage'])
    expect(w.find('[data-workbook-none]').exists()).toBe(true)
    expect(w.find('[data-workbook-delete]').exists()).toBe(false)
    await pickWorkbook(new File(['x'], 'книга.xls'))
    expect(api.uploadWorkbookTemplate).not.toHaveBeenCalled()
    expect(w.get('[data-workbook-error]').text()).toBe('Нужна книга Excel .xlsx до 5 МБ.')

    api.uploadWorkbookTemplate.mockResolvedValue({ fileName: 'Книга.xlsx', sizeBytes: 73000, uploadedAtUtc: '2026-12-11T10:00:00Z', unknownKeys: ['Перевозчик'] })
    await pickWorkbook(new File(['x'], 'Книга.xlsx'))
    expect(api.uploadWorkbookTemplate).toHaveBeenCalledTimes(1)
    expect(w.get('[data-workbook-file]').text()).toContain('Книга.xlsx')
    expect(w.get('[data-workbook-unmatched]').text()).toContain('Перевозчик')
    expect(w.find('[data-workbook-error]').exists()).toBe(false)

    api.uploadWorkbookTemplate.mockRejectedValue(Object.assign(new Error('400'), { response: { status: 400, data: { errors: { file: 'В книге нет листа «Лист1»' } } } }))
    await pickWorkbook(new File(['x'], 'Другая.xlsx'))
    expect(w.get('[data-workbook-error]').text()).toBe('В книге нет листа «Лист1»')
  })

  it('книга документов: удаление — после подтверждения; только чтение — без загрузки и удаления', async () => {
    api.getSettings.mockResolvedValue({ ...DEFAULTS(), workbookTemplate: { fileName: 'Книга.xlsx', sizeBytes: 1000, uploadedAtUtc: '2026-12-11T10:00:00Z' } })
    await mountAs(['autotransit.read', 'autotransit.manage'])
    api.deleteWorkbookTemplate.mockResolvedValue(undefined)
    await w.get('[data-workbook-delete]').trigger('click')
    await flushPromises()
    confirmState.resolve(true)
    await flushPromises()
    expect(api.deleteWorkbookTemplate).toHaveBeenCalledTimes(1)
    expect(w.find('[data-workbook-none]').exists()).toBe(true)
    w.unmount()

    await mountAs(['autotransit.read'])
    expect(w.find('[data-workbook-upload]').exists()).toBe(false)
    expect(w.find('[data-workbook-delete]').exists()).toBe(false)
    expect(w.find('[data-workbook-download]').exists()).toBe(true)
  })

  it('лицо, представляющее ПИ: показывается, БИН — 12 цифр, сохраняется; пусто — null', async () => {
    api.getSettings.mockResolvedValue({ ...DEFAULTS(), submitterType: 'ЮЛ', submitterBin: '000000000123', submitterName: 'ТОО ПОДАЮЩЕЕ ЛИЦО' })
    await mountAs(['autotransit.read', 'autotransit.manage'])
    const block = w.get('[data-submitter]')
    expect(block.text()).toContain('Фирма, от имени которой подаётся авто-транзит')
    expect(block.text()).toContain('опись, акт осмотра, договор экспедиции')
    expect((block.get('[data-f="submitterBin"]').element as HTMLInputElement).value).toBe('000000000123')
    expect((block.get('[data-f="submitterName"]').element as HTMLInputElement).value).toBe('ТОО ПОДАЮЩЕЕ ЛИЦО')

    await block.get('[data-f="submitterBin"]').setValue('0000 0000 01')
    await w.get('[data-settings-form]').trigger('submit')
    await flushPromises()
    expect(api.saveSettings).not.toHaveBeenCalled()
    expect(block.text()).toContain('БИН — 12 цифр, введено 10')

    await block.get('[data-f="submitterBin"]').setValue('000000000456')
    await block.get('[data-f="submitterName"]').setValue('  ')
    api.saveSettings.mockResolvedValue({ ...DEFAULTS(), submitterType: 'ЮЛ', submitterBin: '000000000456', submitterName: null })
    await w.get('[data-settings-form]').trigger('submit')
    await flushPromises()
    const body = api.saveSettings.mock.calls[0]![0] as AutoTransitSettings
    expect([body.submitterType, body.submitterBin, body.submitterName]).toEqual(['ЮЛ', '000000000456', null])
  })

  it('фирма авто-транзита: полные реквизиты показываются и уходят в PUT; реквизиты без БИН и наименования не сохраняются', async () => {
    api.getSettings.mockResolvedValue({ ...DEFAULTS(), submitterBin: '000000000123', submitterName: 'ТОО ФИРМА', submitterBank: 'АО «Банк фирмы»', submitterIik: 'KZ000000000000000123' })
    await mountAs(['autotransit.read', 'autotransit.manage'])
    const block = w.get('[data-submitter]')
    for (const label of ['Краткое наименование', 'Юридический адрес', 'Телефон', 'Электронная почта', 'ФИО директора', 'Банк', 'ИИК', 'БИК'])
      expect(block.text()).toContain(label)
    expect((block.get('[data-f="submitterBank"]').element as HTMLInputElement).value).toBe('АО «Банк фирмы»')

    await block.get('[data-f="submitterAddress"]').setValue(' г. Фирменный, 2 ')
    await block.get('[data-f="submitterDirector"]').setValue('ФИРМОВ Ф. Ф.')
    await block.get('[data-f="submitterBik"]').setValue('FIRMKZKA')
    await block.get('[data-f="submitterIik"]').setValue('')
    api.saveSettings.mockResolvedValue({ ...DEFAULTS(), submitterBin: '000000000123', submitterName: 'ТОО ФИРМА' })
    await w.get('[data-settings-form]').trigger('submit')
    await flushPromises()
    const body = api.saveSettings.mock.calls[0]![0] as AutoTransitSettings
    expect(body).toMatchObject({
      submitterBin: '000000000123', submitterName: 'ТОО ФИРМА', submitterShortName: null, submitterAddress: 'г. Фирменный, 2', submitterPhone: null,
      submitterEmail: null, submitterDirector: 'ФИРМОВ Ф. Ф.', submitterBank: 'АО «Банк фирмы»', submitterIik: null, submitterBik: 'FIRMKZKA',
    })

    // Одни реквизиты без БИН и наименования: сервер счёл бы блок пустым — не сохраняем, просим указать фирму.
    api.saveSettings.mockClear()
    await block.get('[data-f="submitterBin"]').setValue('')
    await block.get('[data-f="submitterName"]').setValue('')
    await block.get('[data-f="submitterBank"]').setValue('АО «Банк»')
    await w.get('[data-settings-form]').trigger('submit')
    await flushPromises()
    expect(api.saveSettings).not.toHaveBeenCalled()
    expect(block.text()).toContain('Укажите БИН или наименование фирмы')
  })

  it('представители: добавить, проверить ИИН, сохранить списком; пустая строка не отправляется', async () => {
    await mountAs(['autotransit.read', 'autotransit.manage'])
    expect(w.find('[data-rep-empty]').exists()).toBe(true)
    await w.get('[data-rep-add]').trigger('click')
    await w.get('[data-rep-add]').trigger('click')
    const rows = w.findAll('[data-rep-row]')
    expect(rows).toHaveLength(2)
    await rows[0]!.get('[data-f="iin"]').setValue('12345')
    await w.get('[data-settings-form]').trigger('submit')
    await flushPromises()
    expect(api.saveSettings).not.toHaveBeenCalled()
    expect(rows[0]!.text()).toContain('Введите ФИО')
    expect(rows[0]!.text()).toContain('ИИН — 12 цифр')

    await rows[0]!.get('[data-f="fullName"]').setValue(' ТЕСТОВ ТЕСТ ')
    await rows[0]!.get('[data-f="iin"]').setValue('0000000000 17')
    await rows[0]!.get('[data-f="idDoc"]').setValue('000000001 от 02.01.2020')
    api.saveSettings.mockResolvedValue({ ...DEFAULTS(), representatives: [{ fullName: 'ТЕСТОВ ТЕСТ', iin: '000000000017', idDoc: '000000001 от 02.01.2020', address: null }] })
    await w.get('[data-settings-form]').trigger('submit')
    await flushPromises()
    const body = api.saveSettings.mock.calls[0]![0] as AutoTransitSettings
    expect(body.representatives).toEqual([{ fullName: 'ТЕСТОВ ТЕСТ', iin: '000000000017', idDoc: '000000001 от 02.01.2020', address: null }])
    expect(w.findAll('[data-rep-row]')).toHaveLength(1)
  })
})
