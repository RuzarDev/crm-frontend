import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { mountWithI18n } from '@/test/mountWithI18n'
import type { LegalActWatch } from '@/api/legalWatch'

const api = vi.hoisted(() => ({ list: vi.fn(), add: vi.fn(), setActive: vi.fn(), remove: vi.fn(), reviewed: vi.fn(), check: vi.fn(), checkAll: vi.fn() }))
const who = vi.hoisted(() => ({ role: 'Administrator' }))
const msg = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))
vi.mock('@/api/legalWatch', async (orig) => ({ ...(await orig<typeof import('@/api/legalWatch')>()), legalWatchApi: api }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => who }))
vi.mock('@/ui/message', () => ({ message: msg }))
vi.mock('@/ui/confirm', () => ({ useConfirm: () => ({ confirm: vi.fn().mockResolvedValue(true) }) }))

import LegalWatchPage from '../LegalWatchPage.vue'

const act = (p: Partial<LegalActWatch> = {}): LegalActWatch => ({
  id: 1, docCode: 'V1800016512', title: 'Приказ МФ РК № 259 «Об утверждении классификаторов»', note: 'гр.24, гр.33',
  adiletUrl: 'https://adilet.zan.kz/rus/docs/V1800016512', editionDate: '2026-12-01', reviewedEditionDate: '2026-09-22',
  reviewedAtUtc: null, reviewedBy: null, hasUnreviewedEdition: true,
  changeNotes: ['Приложение 3 - в редакции приказа Министра финансов РК от 01.12.2026 № 900'],
  changedAtUtc: '2026-12-02T03:00:00Z', checkedAtUtc: '2026-12-02T03:00:00Z', lastError: null, isActive: true, baselined: true, ...p,
})

let w: VueWrapper
const mountIt = () => { w = mountWithI18n(LegalWatchPage, { attachTo: document.body }) }
afterEach(() => { w?.unmount(); document.body.innerHTML = ''; vi.clearAllMocks(); who.role = 'Administrator' })

describe('LegalWatchPage', () => {
  it('новая редакция: метка, даты, сноски «что изменено» и «Разобрано» снимает метку', async () => {
    api.list.mockResolvedValue({ data: [act(), act({ id: 2, docCode: 'H10T0000257', title: 'Решение КТС № 257', hasUnreviewedEdition: false, changeNotes: [], editionDate: '2026-05-30', reviewedEditionDate: '2026-05-30' })] })
    api.reviewed.mockResolvedValue({ data: act({ hasUnreviewedEdition: false, reviewedEditionDate: '2026-12-01', reviewedBy: 'admin' }) })
    mountIt()
    await flushPromises()

    const row = w.get('[data-legal-row="V1800016512"]')
    expect(row.find('[data-legal-new]').exists()).toBe(true)
    expect(row.text()).toContain('01.12.2026')
    expect(row.text()).toContain('22.09.2026')
    expect(row.get('[data-legal-changes]').text()).toContain('№ 900')
    expect(row.get('a').attributes('href')).toBe('https://adilet.zan.kz/rus/docs/V1800016512')
    expect(w.get('[data-legal-unreviewed]').text()).toContain('1')
    expect(w.get('[data-legal-row="H10T0000257"]').find('[data-legal-reviewed]').exists()).toBe(false)

    await row.get('[data-legal-reviewed]').trigger('click')
    await flushPromises()
    expect(api.reviewed).toHaveBeenCalledWith(1)
    expect(w.get('[data-legal-row="V1800016512"]').find('[data-legal-new]').exists()).toBe(false)
    expect(w.find('[data-legal-unreviewed]').exists()).toBe(false)
  })

  it('админ добавляет акт по ссылке; без кода кнопка неактивна', async () => {
    api.list.mockResolvedValue({ data: [] })
    api.add.mockResolvedValue({ data: act({ id: 3, docCode: 'V2600099999', title: 'Об утверждении правил', hasUnreviewedEdition: false, changeNotes: [] }) })
    mountIt()
    await flushPromises()

    const form = w.get('[data-legal-add]')
    expect(form.get('button[type="submit"]').attributes('disabled')).toBeDefined()
    const [code, note] = form.findAll('input')
    await code.setValue('https://adilet.zan.kz/rus/docs/V2600099999')
    await note.setValue('гр.44')
    await form.trigger('submit')
    await flushPromises()
    expect(api.add).toHaveBeenCalledWith('https://adilet.zan.kz/rus/docs/V2600099999', 'гр.44')
    expect(w.find('[data-legal-row="V2600099999"]').exists()).toBe(true)
  })

  it('не админ (право tnved.manage): видит и отмечает «Разобрано», но без добавления и проверки', async () => {
    who.role = 'Importer'
    api.list.mockResolvedValue({ data: [act()] })
    mountIt()
    await flushPromises()

    expect(w.find('[data-legal-add]').exists()).toBe(false)
    expect(w.find('[data-legal-check-all]').exists()).toBe(false)
    expect(w.find('[data-legal-reviewed]').exists()).toBe(true)
  })
})
