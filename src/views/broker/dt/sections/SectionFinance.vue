<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { PhCalculator, PhDotsThree, PhLock } from '@phosphor-icons/vue'
import ZButton from '@/components/z/ZButton.vue'
import ZDropdown, { type ZDropdownItem } from '@/components/z/ZDropdown.vue'
import ZField from '@/components/z/ZField.vue'
import ZInput from '@/components/z/ZInput.vue'
import ZNumber from '@/components/z/ZNumber.vue'
import ZSelect from '@/components/z/ZSelect.vue'
import ZTag from '@/components/z/ZTag.vue'
import { vUppercase } from '@/directives/uppercase'
import { useClassifiersStore } from '@/stores/classifiers'
import { useConfirm } from '@/ui/confirm'
import { formatDateText } from '@/ui/date'
import { formatNumberIn } from '@/ui/number'
import type { ZOption } from '@/ui/options'
import DtGraphHelp from '../DtGraphHelp.vue'
import { dedupeOptions, withCurrent } from '../dtOptions'
import type { DtFormState } from '../dtPayload'
import ExpensesTable from './ExpensesTable.vue'

// Условия и стоимость: гр. 20 (Инкотермс и место), 22 (валюта и фактурная стоимость), 23 (курс), 12 (общая таможенная
// стоимость — только чтение), 24 (характер сделки, форма расчётов), расходы и пересчёт гр. 45. «Место для ДТС» (гр. 17
// ДТС) — в разделе «ДТС» (волна 6в).
// Инкотермс, характер и форма расчётов — выбор из классификаторов без свободного ввода (значение вне списка видно с
// предупреждением). Курс гр. 23 — только чтение (решение 16.10.2026): курс НБ РК валюты гр. 22 на дату гр. А (пустая —
// сегодня) с датой, тот же, что у гр. 45/46/47 и ДТС; в форму его пишет useDtRates. Гр. 12: пока есть несохранённые
// правки — предпросмотр, после сохранения — значение сервера (с пометкой). Тип ставок (ЕТТ/ВТО) — не графа, а служебный
// признак: тегом; меняет его разделение ДТ, а вручную — тот, кто правит ДТ (назначенный декларант, РОП, админ), в «Ещё»,
// с подтверждением. Результат пересчёта гр. 45 показан в самом разделе (recalc), а не только тостом.
const props = defineProps<{
  form: DtFormState
  readonly: boolean
  /** Гр. 12: итог и откуда он — сервер (после сохранения) или предпросмотр. */
  customsValue: number
  customsValueFromServer: boolean
  currencyOptions: ZOption[]
  /** Гр. 23: курс НБ РК валюты гр. 22 на дату курсов ДТ (useDtRates.dealRate); null — валюты нет или курс не загрузился. */
  dealRate?: { rate: number; date: string } | null
  expenseTypeOptions: ZOption[]
  expenseDistributionByCode?: Record<string, 'GrossWeight' | 'CustomsValue'>
  expenseDeductionByCode?: Record<string, boolean>
  /** Итог последнего «Рассчитать там. стоимость» (по товарам); null — не считали. */
  recalc?: { updated: number; total: number; kept?: number } | null
  recalcLoading?: boolean
  /** Может сменить тип ставок вручную (в «Ещё», с подтверждением): тот, кто правит ДТ. */
  canChangeRateType?: boolean
}>()
const emit = defineEmits<{ 'calc-customs-value': [] }>()
const { t, locale } = useI18n()
const classifiers = useClassifiersStore()
const { confirm } = useConfirm()
const tf = (key: string, p?: Record<string, unknown>) => t(`broker.dt.finance.${key}`, p ?? {})

const optionsOf = (code: string): ZOption[] => dedupeOptions(classifiers.options(code))
const incoterms = computed(() => withCurrent(optionsOf('incoterms'), props.form.incoterms))
const nature = computed(() => withCurrent(optionsOf('transaction-natures'), props.form.transactionNatureCode))
// Гр.24.2 (07.12.2026): особенность внешнеэкономической сделки — Приложение 4-1 к Приказу МФ РК № 259 (Приказ № 629, с
// 09.10.2026): 01, 11–19, 21–23. Прежние коды 00…99 — способы оплаты (Приложение 4), D-Sector с 24.11 в гр.24 их не даёт:
// такое значение видно с пояснением и просьбой выбрать новый код.
const feature = computed(() => withCurrent(optionsOf('foreign-deal-features'), props.form.transactionFeatureCode))
const OLD_PAYMENT_CODES = new Set(['00', '10', '20', '30', '40', '50', '60', '70', '80', '99'])
const featureField = computed(() => {
  const v = (props.form.transactionFeatureCode ?? '').trim()
  if (v && OLD_PAYMENT_CODES.has(v)) return { validateStatus: 'warning' as const, help: tf('settlementOld', { value: v }) }
  if (feature.value.unknown) return warn(true, v)
  return { help: tf('settlementHelp') }
})
const currency = computed(() => withCurrent(props.currencyOptions, props.form.currency))
const warn = (unknown: boolean, value: string | null | undefined) =>
  unknown ? { validateStatus: 'warning' as const, help: t('broker.dt.general.notInList', { value: value ?? '' }) } : {}

const str = (v: unknown): string => (v == null ? '' : String(v))
const fmtRate = (n: number) => formatNumberIn(locale.value, n, 4, 2)
const fmtMoney = (n: number) => `${formatNumberIn(locale.value, n, 2, 2)} ₸`

// Гр. 23 — «448,45 (НБ РК на 16.10.2026)». Курса на дату нет (валюта не выбрана, курсы не загрузились) — пусто: сохранённый
// form.exchangeRate — колонка для совместимости, на неё не опираемся (решение 16.10.2026).
const rateText = computed(() => {
  const d = props.dealRate
  if (!d) return ''
  return d.date ? tf('rateValue', { rate: fmtRate(d.rate), date: formatDateText(d.date) }) : fmtRate(d.rate)
})

// Выбор валюты — гр. 23 за ней ставит useDtRates (курс на дату курсов ДТ).
const onCurrency = (v: unknown) => { props.form.currency = str(v) }

// Гр. 22 = Σ гр. 42: во всех выгрузках КЕДЕН общая фактурная стоимость равна сумме по товарам, ФЛК их сверяет (сверка
// 14.10, I6; сервер проверяет то же при выгрузке XML). Гр. 42 в форме — customsValue товара. Сверяем, только если у всех
// товаров со стоимостью валюта та же, что в гр. 22 (или не указана); допуск — копейка.
const goodsInvoiceSum = computed<number | null>(() => {
  const cur = (props.form.currency ?? '').trim().toUpperCase()
  const goods = props.form.goodsItems.filter((g) => g.customsValue != null)
  if (!cur || !goods.length) return null
  if (goods.some((g) => g.currency && g.currency.trim().toUpperCase() !== cur)) return null
  return goods.reduce((s, g) => s + Math.round(Number(g.customsValue) * 100), 0) / 100
})
const invoiceMismatch = computed(() => goodsInvoiceSum.value != null
  && (props.form.totalInvoiceValue == null
    || Math.abs(Math.round(Number(props.form.totalInvoiceValue) * 100) - Math.round(goodsInvoiceSum.value * 100)) > 1))
const fmtInvoice = (n: number) => `${formatNumberIn(locale.value, n, 2, 2)} ${(props.form.currency ?? '').trim().toUpperCase()}`
const applyInvoiceSum = () => { if (goodsInvoiceSum.value != null) props.form.totalInvoiceValue = goodsInvoiceSum.value }

// «Вид ставки» (как поле КЕДЕН): ETT — ЕТТ, EATT — ВТО (наш внутренний код; что уходит в XML — сервер, DtRateTypes).
// Прочее значение показывается как есть.
const rateKind = computed(() => {
  const v = (props.form.rateType ?? '').toUpperCase()
  if (v === 'EATT') return 'vto'
  if (v === 'ETT' || !v) return 'ett'
  return 'other'
})
const rateTag = computed(() => (rateKind.value === 'other' ? String(props.form.rateType) : tf(rateKind.value === 'vto' ? 'rateVto' : 'rateEtt')))
const rateMenu = computed<ZDropdownItem[]>(() => (props.canChangeRateType && !props.readonly
  ? [{ key: 'switch', label: tf(rateKind.value === 'vto' ? 'rateChangeToEtt' : 'rateChangeToVto') }]
  : []))
const onRateMenu = async () => {
  const toVto = rateKind.value !== 'vto'
  const ok = await confirm({
    title: tf('rateConfirmTitle'),
    content: tf('rateConfirmText', { to: tf(toVto ? 'rateVto' : 'rateEtt') }),
    okText: tf('rateConfirmOk'),
    cancelText: t('common.cancel'),
    danger: true,
  })
  if (ok) props.form.rateType = toVto ? 'EATT' : 'ETT'
}

// Результат пересчёта гр. 45 устаревает, когда правят то, от чего он зависит.
const stale = ref(false)
watch(() => props.recalc, () => { stale.value = false })
watch(
  () => [props.dealRate?.rate, props.form.currency, props.form.totalInvoiceValue, JSON.stringify(props.form.expenses ?? [])],
  () => { if (props.recalc) stale.value = true },
)

const h2 = 'm-0 flex items-baseline gap-2 text-[15px] font-semibold text-ink'
const graphTag = 'font-mono text-xs font-normal text-muted'
const grid = 'grid grid-cols-1 gap-x-4 gap-y-4 @md:grid-cols-2 @2xl:grid-cols-3'
</script>

<template>
  <section class="@container flex flex-col gap-6" data-dt-finance>
    <div class="flex flex-col gap-4" data-finance-terms>
      <h2 :class="h2">
        {{ tf('termsTitle') }}
        <span :class="graphTag">{{ t('broker.dt.nav.graphs', { list: '20, 22, 23, 12' }) }}</span>
      </h2>
      <div :class="grid">
        <ZField graph="20" data-graph="20" v-bind="warn(incoterms.unknown, form.incoterms)">
          <template #label>{{ tf('incoterms') }}<DtGraphHelp graph="20" /></template>
          <ZSelect :value="form.incoterms || null" :options="incoterms.options" show-search allow-clear :disabled="readonly" :placeholder="tf('incotermsPlaceholder')" popup-width="360px" @update:value="form.incoterms = str($event)" />
        </ZField>
        <ZField graph="20" :label="tf('incotermsPlace')">
          <ZInput v-uppercase :value="form.incotermsPlace" :disabled="readonly" :placeholder="tf('incotermsPlacePlaceholder')" data-incoterms-place @update:value="form.incotermsPlace = $event" />
        </ZField>
        <ZField graph="22" data-graph="22" v-bind="warn(currency.unknown, form.currency)">
          <template #label>{{ tf('currency') }}<DtGraphHelp graph="22" /></template>
          <ZSelect :value="form.currency || null" :options="currency.options" show-search allow-clear :disabled="readonly" :placeholder="tf('currencyPlaceholder')" popup-width="320px" @update:value="onCurrency" />
        </ZField>

        <ZField graph="22" :validate-status="invoiceMismatch ? 'warning' : ''">
          <template #label>{{ tf('totalInvoice') }}</template>
          <ZNumber :value="form.totalInvoiceValue" :min="0" :precision="2" :disabled="readonly" data-total-invoice @update:value="form.totalInvoiceValue = $event" />
          <template #extra>
            <template v-if="invoiceMismatch && goodsInvoiceSum != null">
              <span class="text-gold-ink" data-invoice-hint>{{ tf('invoiceMismatch', { sum: fmtInvoice(goodsInvoiceSum) }) }}</span>
              <button
                v-if="!readonly"
                type="button"
                class="ml-1.5 inline-flex min-h-6 cursor-pointer items-center rounded-field border-0 bg-transparent px-1 font-sans text-xs font-semibold text-zircon-ink underline-offset-2 outline-hidden hover:underline focus-visible:shadow-focus max-sm:min-h-11"
                data-invoice-apply
                @click="applyInvoiceSum"
              >{{ tf('invoiceApply') }}</button>
            </template>
            <template v-else>{{ tf('totalInvoiceAuto') }}</template>
          </template>
        </ZField>
        <ZField graph="23" data-graph="23" :extra="form.currency ? tf('rateNote') : tf('rateNone')">
          <template #label>{{ tf('rate') }}<DtGraphHelp graph="23" /></template>
          <ZInput :value="rateText" readonly mono class="bg-sunken" placeholder="—" data-exchange-rate :data-rate-date="dealRate?.date || undefined">
            <template #suffix><PhLock :size="14" aria-hidden="true" /></template>
          </ZInput>
        </ZField>
        <ZField graph="12" data-graph="12" :extra="tf('customsValueNote')">
          <template #label>{{ tf('customsValue') }}<DtGraphHelp graph="12" /></template>
          <ZInput :value="fmtMoney(customsValue)" readonly mono class="bg-sunken" data-customs-value :data-source="customsValueFromServer ? 'server' : 'preview'">
            <template #suffix>
              <ZTag :tone="customsValueFromServer ? 'done' : 'wait'" size="sm" data-customs-value-tag>{{ tf(customsValueFromServer ? 'customsValueServer' : 'customsValuePreview') }}</ZTag>
            </template>
          </ZInput>
        </ZField>
      </div>
    </div>

    <div class="flex flex-col gap-4 border-t border-line pt-5" data-finance-deal>
      <h2 :class="h2">
        {{ tf('dealTitle') }}
        <span :class="graphTag">{{ t('broker.dt.nav.graphs', { list: '24' }) }}</span>
        <DtGraphHelp graph="24" />
      </h2>
      <div :class="grid">
        <ZField graph="24" data-graph="24" :label="tf('nature')" v-bind="warn(nature.unknown, form.transactionNatureCode)">
          <ZSelect :value="form.transactionNatureCode || null" :options="nature.options" show-search allow-clear :disabled="readonly" :placeholder="t('broker.dt.general.select')" popup-width="360px" @update:value="form.transactionNatureCode = str($event)" />
        </ZField>
        <ZField graph="24" :label="tf('settlement')" v-bind="featureField" data-gr24-feature>
          <ZSelect :value="form.transactionFeatureCode || null" :options="feature.options" show-search allow-clear :disabled="readonly" :placeholder="t('broker.dt.general.select')" popup-width="520px" @update:value="form.transactionFeatureCode = str($event)" />
        </ZField>
        <div class="flex flex-col gap-1.5" data-rate-type>
          <span class="text-[13px] font-medium text-ink-2">{{ tf('rateType') }}</span>
          <div class="flex min-h-9 flex-wrap items-center gap-2">
            <ZTag :tone="rateKind === 'vto' ? 'accent' : 'info'" data-rate-type-tag>{{ rateTag }}</ZTag>
            <ZDropdown v-if="rateMenu.length" :items="rateMenu" @select="onRateMenu">
              <ZButton variant="ghost" class="max-sm:h-11" data-rate-type-more><PhDotsThree :size="18" weight="bold" aria-hidden="true" />{{ tf('rateMore') }}</ZButton>
            </ZDropdown>
          </div>
          <span class="text-xs text-muted">{{ tf('rateTypeNote') }}</span>
        </div>
      </div>
    </div>

    <div class="flex flex-col gap-4 border-t border-line pt-5" data-finance-expenses>
      <h2 :class="h2">{{ tf('expensesTitle') }}</h2>
      <ExpensesTable
        :form="form"
        :readonly="readonly"
        :type-options="expenseTypeOptions"
        :currency-options="currencyOptions"
        :distribution-by-code="expenseDistributionByCode"
        :deduction-by-code="expenseDeductionByCode"
      />
      <div v-if="!readonly" class="flex flex-col items-start gap-2" data-finance-calc>
        <ZButton class="max-sm:h-11" :loading="recalcLoading" data-calc-customs-value @click="emit('calc-customs-value')">
          <PhCalculator :size="16" aria-hidden="true" />{{ tf('calc') }}
        </ZButton>
        <p class="m-0 text-xs text-muted">{{ tf('calcHint') }}</p>
      </div>
      <p
        v-if="recalc"
        :class="['m-0 rounded-row px-3 py-2.5 text-sm', stale ? 'bg-sunken text-ink-2' : 'bg-tone-done-bg text-tone-done-fg']"
        role="status"
        data-recalc-result
        :data-stale="stale || undefined"
      >
        {{ tf('recalcDone', { n: recalc.updated, total: fmtMoney(recalc.total) }) }}
        <template v-if="recalc.kept"> {{ tf('recalcKept', { n: recalc.kept }) }}</template>
        <template v-if="stale"> {{ tf('recalcStale') }}</template>
      </p>
    </div>
  </section>
</template>
