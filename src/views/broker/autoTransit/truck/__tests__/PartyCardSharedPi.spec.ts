import { afterEach, describe, expect, it } from 'vitest'
import type { VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { mountWithI18n } from '@/test/mountWithI18n'
import type { Party } from '@/api/autoTransit'
import PartyCard from '../PartyCard.vue'
import { primaryAction, rights } from '../truckView'
import { card, party } from './truckFixtures'

// Общая ПИ на несколько машин (01.12.2026): обычная партия, главная, присоединённая.
let w: VueWrapper | undefined
const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:p(.*)*', component: { template: '<div/>' } }] })
const DECL = { border: false, declare: true, manage: false }
const mount = (p: Party, c = card({ currentStage: 5, can: DECL })) => {
  w = mountWithI18n(PartyCard, {
    props: { truckId: 't1', party: p, parties: [p], files: [], missing: [], rights: rights(c), canDeleteThis: false },
    global: { plugins: [router] },
  })
}
const has = (sel: string) => w!.find(sel).exists()
const text = (sel: string) => w!.get(sel).text().replace(/\s+/g, ' ').trim()
afterEach(() => { w?.unmount(); w = undefined })

const plain = (o: Partial<Party> = {}) => party('p1', 1, { leadPartyId: null, lead: null, attached: [], ...o })

describe('PartyCard: общая ПИ', () => {
  it('обычная партия без ПИ — «Одна ПИ с другой машиной» (emit join), плашек нет', async () => {
    mount(plain())
    expect(has('[data-party-shared-lead]')).toBe(false)
    expect(has('[data-party-shared-attached]')).toBe(false)
    const b = w!.get('[data-party-join]')
    expect(b.text()).toBe('Одна ПИ с другой машиной')
    await b.trigger('click')
    expect(w!.emitted('join')?.[0]?.[0]).toMatchObject({ id: 'p1' })
    expect(has('[data-party-leave]')).toBe(false)
  })

  it('кнопки нет: ПИ подана, нет права, старый сервер без полей общей ПИ', () => {
    mount(plain({ piSubmittedAtUtc: '2026-12-01T05:00:00Z', piNumber: 'PI-1' }))
    expect(has('[data-party-join]')).toBe(false)
    w!.unmount()
    w = undefined
    mount(plain(), card({ currentStage: 5, can: { border: false, declare: false, manage: true } }))
    expect(has('[data-party-join]')).toBe(false)
    w!.unmount()
    w = undefined
    mount(party('p1', 1))
    expect(has('[data-party-join]')).toBe(false)
  })

  it('главная: «Общая ПИ с: …» со ссылками на машины; кнопки ПИ/ТД на месте, объединять повторно нельзя', () => {
    mount(plain({
      attached: [
        { partyId: 'x2', truckId: 'tx', plate: '555XYZ01', partyNumber: 2 },
        { partyId: 'y1', truckId: 'ty', plate: '666QWE03', partyNumber: 1 },
      ],
    }))
    expect(text('[data-party-shared-lead]')).toBe('Общая ПИ с: 555XYZ01 (партия 2), 666QWE03 (партия 1)')
    expect(w!.get('[data-party-shared-member="x2"]').attributes('href')).toBe('/auto-transit/tx')
    expect(w!.get('[data-party-shared-member="y1"]').attributes('href')).toBe('/auto-transit/ty')
    expect(has('[data-party-join]')).toBe(false)
    expect(has('[data-party-pi-submit]')).toBe(true)
    expect(has('[data-party-td-form]')).toBe(true)
    expect(has('[data-party-submit]')).toBe(true)
  })

  it('присоединённая: «Общая ПИ — главная: …» со ссылкой; кнопок ПИ/ТД нет, номера и статусы — зеркало главной; «Отделить»', async () => {
    mount(plain({
      leadPartyId: 'lp',
      lead: { partyId: 'lp', truckId: 'tl', plate: '777ABC02', partyNumber: 1 },
      piNumber: 'PI-77', shortNumber: 'SH-1', hasDeclaration: true, declarationMissingCount: 4,
    }))
    expect(text('[data-party-shared-attached]')).toContain('Общая ПИ — главная: 777ABC02, партия 1')
    expect(w!.get('[data-party-shared-lead-link]').attributes('href')).toBe('/auto-transit/tl')
    for (const sel of ['[data-party-pi-submit]', '[data-party-pi-unsubmit]', '[data-party-submit]', '[data-party-unsubmit]', '[data-party-td]', '[data-party-td-form]', '[data-party-td-missing]', '[data-party-join]']) {
      expect(has(sel), sel).toBe(false)
    }
    expect(w!.get('[data-party-short]').text()).toContain('SH-1')
    expect(w!.get('[data-party-pi]').text()).toBe('ПИ не подана')
    const leave = w!.get('[data-party-leave]')
    expect(leave.text()).toBe('Отделить')
    await leave.trigger('click')
    expect(w!.emitted('leave')?.[0]?.[0]).toMatchObject({ id: 'p1' })
  })

  it('присоединённая с поданной ПИ и ТД главной: статусы видны, «Отделить» нет', () => {
    mount(plain({
      leadPartyId: 'lp',
      lead: { partyId: 'lp', truckId: 'tl', plate: '777ABC02', partyNumber: 1 },
      piNumber: 'PI-77', piSubmittedAtUtc: '2026-12-01T05:00:00Z', submittedAtUtc: '2026-12-01T07:00:00Z', tdNumber: '50509/011226/0001234',
    }), card({ currentStage: 6, can: DECL }))
    expect(w!.get('[data-party-pi]').text()).toContain('PI-77')
    expect(w!.get('[data-party-decl]').text()).toContain('50509/011226/0001234')
    expect(has('[data-party-leave]')).toBe(false)
    expect(has('[data-party-td]')).toBe(false)
  })
})

describe('truckView: главная кнопка и общая ПИ', () => {
  const tr = (k: string) => k
  it('«ТД подана» не предлагается присоединённой партии — только своей', () => {
    const lead = { partyId: 'lp', truckId: 'tl', plate: '777ABC02', partyNumber: 1 }
    const c = card({ currentStage: 5, can: DECL, parties: [party('p1', 1, { leadPartyId: 'lp', lead }), party('p2', 2)] })
    expect(primaryAction(c, tr)).toMatchObject({ kind: 'submit', partyId: 'p2' })
    const only = card({ currentStage: 5, can: DECL, parties: [party('p1', 1, { leadPartyId: 'lp', lead })] })
    expect(primaryAction(only, tr).kind).toBe('none')
  })
})
