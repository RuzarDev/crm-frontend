import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { mountWithI18n } from '@/test/mountWithI18n'
import type { JoinCandidate } from '@/api/autoTransit'
import { party } from './truckFixtures'

// «Одна ПИ с другой машиной» (общая ПИ, 01.12.2026): список кандидатов, пусто, выбор → объединение.
const api = vi.hoisted(() => ({ joinCandidates: vi.fn() }))
vi.mock('@/api/autoTransit', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/api/autoTransit')>()), ...api }))

import JoinPiModal from '../JoinPiModal.vue'

const cand = (id: string, plate: string, o: Partial<JoinCandidate> = {}): JoinCandidate => ({
  partyId: id, truckId: `t-${id}`, plate, partyNumber: 1, recipientName: 'ТОО «Получатель 1»', invoiceNumber: 'KT-1',
  places: 120, grossKg: 2400, value: 9000, ...o,
})

let w: VueWrapper
const $ = (sel: string) => document.body.querySelector<HTMLElement>(sel)
const $$ = (sel: string) => Array.from(document.body.querySelectorAll<HTMLElement>(sel))
const okBtn = () => $$('[data-join-pi-modal] button').find((b) => b.textContent?.trim() === 'Объединить')! as HTMLButtonElement
const mount = async (rows: JoinCandidate[] | Error, save = vi.fn().mockResolvedValue({ ok: true, card: {} })) => {
  if (rows instanceof Error) api.joinCandidates.mockRejectedValue(rows)
  else api.joinCandidates.mockResolvedValue(rows)
  w = mountWithI18n(JoinPiModal, { attachTo: document.body, props: { open: true, truckId: 't1', party: party('p1', 2), save } })
  await flushPromises()
  return save
}
afterEach(() => {
  w?.unmount()
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('JoinPiModal', () => {
  it('список кандидатов: госномер, партия, получатель, инвойс, места и вес; «Объединить» выключена до выбора', async () => {
    await mount([cand('a', '555XYZ01', { partyNumber: 2 }), cand('b', '777ABC02')])
    expect(api.joinCandidates).toHaveBeenCalledWith('t1', 'p1')
    expect($('[data-join-pi-modal]')!.textContent).toContain('Одна ПИ с другой машиной · партия 2')
    const rows = $$('[data-join-candidate]')
    expect(rows.map((r) => r.dataset.joinCandidate)).toEqual(['a', 'b'])
    const first = rows[0]!.textContent!.replace(/\s+/g, ' ')
    expect(first).toContain('555XYZ01')
    expect(first).toContain('партия 2')
    expect(first).toContain('ТОО «Получатель 1»')
    expect(first).toContain('инвойс KT-1')
    expect(first).toContain('мест: 120')
    expect(okBtn().disabled).toBe(true)
  })

  it('пусто — подсказка про получателя, отправителя и валюту', async () => {
    await mount([])
    expect($('[data-join-empty]')!.textContent).toContain('Нет подходящих машин: нужен тот же получатель, отправитель и валюта')
    expect($('[data-join-list]')).toBeNull()
  })

  it('сбой загрузки — плашка с «Повторить», повтор перечитывает', async () => {
    await mount(new Error('net'))
    const retry = $('[data-join-retry]')!
    api.joinCandidates.mockResolvedValue([cand('a', '555XYZ01')])
    retry.click()
    await flushPromises()
    expect($$('[data-join-candidate]')).toHaveLength(1)
  })

  it('выбор → save(главная партия, госномер), успех закрывает окно', async () => {
    const save = await mount([cand('a', '555XYZ01'), cand('b', '777ABC02')])
    const radio = $('[data-join-option="b"]') as HTMLInputElement
    radio.checked = true
    radio.dispatchEvent(new Event('change'))
    await flushPromises()
    expect(okBtn().disabled).toBe(false)
    okBtn().click()
    await flushPromises()
    expect(save).toHaveBeenCalledWith('b', '777ABC02')
    expect(w.emitted('update:open')?.at(-1)).toEqual([false])
  })

  it('отказ сервера — окно остаётся, список перечитывается', async () => {
    const save = await mount([cand('a', '555XYZ01')], vi.fn().mockResolvedValue({ ok: false, code: 'mismatch', fieldErrors: {} }))
    const radio = $('[data-join-option="a"]') as HTMLInputElement
    radio.checked = true
    radio.dispatchEvent(new Event('change'))
    await flushPromises()
    okBtn().click()
    await flushPromises()
    expect(save).toHaveBeenCalledTimes(1)
    expect(w.emitted('update:open')).toBeUndefined()
    expect(api.joinCandidates).toHaveBeenCalledTimes(2)
  })
})
