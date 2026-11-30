<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ZAlert from '@/components/z/ZAlert.vue'
import ZButton from '@/components/z/ZButton.vue'
import ZModal from '@/components/z/ZModal.vue'
import type { TotalsCheck } from '@/api/autoTransit'
import { referencesApi } from '@/api/references'
import { tnvedApi } from '@/api/tnved'
import { ensureOkeiUnits, okeiCode } from '@/views/broker/dt/goods/editor/okei'
import { saveBlob } from '@/ui/download'
import { message } from '@/ui/message'
import {
  KEDEN_GOODS_COLUMNS, kedenGoodsCheck, kedenGoodsFileName, kedenGoodsRows, kedenGoodsTsv, kedenGoodsXlsx,
  type KedenDei, type KedenGoodsSource, type KedenIssue, type KedenRefs,
} from './kedenGoods'

// «Товары для КЕДЕН» (этап 4, спека 2026-11-26): таблица товаров СОХРАНЁННОЙ ПИ / ТД для «Импорта из файла» списка
// товаров ПИ в КЕДЕН. Ошибки проверки блокируют обе кнопки, предупреждения — нет. Несохранённые правки в таблицу
// не попадают — окно об этом предупреждает (stale). В базу ничего не пишется.
const props = defineProps<{
  open: boolean
  /** Сохранённая форма: товары, места, контейнеры. */
  source: KedenGoodsSource
  totals?: TotalsCheck | null
  plate?: string | null
  partyNumber?: number | string | null
  /** ТД не сохраняли или в форме есть несохранённые правки. */
  stale: boolean
}>()
const emit = defineEmits<{ 'update:open': [open: boolean] }>()
const { t, te } = useI18n()
const K = 'broker.autoTransit.td.kedenGoods'

// Справочники выгрузки (аудит 30.11): страны (ОКСМ → ISO-2) и доп. единицы кодов ТН ВЭД — при каждом открытии, тихо.
// Не загрузились — страна без перевода не выгружается (предупреждение), единицы не сверяются.
const refs = shallowRef<KedenRefs>({})
let refsSeq = 0
let refsPending: Promise<void> = Promise.resolve()
const safe = <T,>(f: () => Promise<T>): Promise<T | null> => Promise.resolve().then(f).catch(() => null)
const loadRefs = async () => {
  const my = ++refsSeq
  const codes = [...new Set(props.source.goods.map((g) => (g.tnvedCode ?? '').replace(/\D/g, '')).filter((c) => c.length === 10))]
  const [countries, dei] = await Promise.all([
    safe(() => referencesApi.listCountries({ silent: true })),
    codes.length ? safe(async () => (await tnvedApi.checkCodes(codes, { silent: true })).data) : Promise.resolve([]),
    safe(() => ensureOkeiUnits()),
  ])
  if (my !== refsSeq) return
  const alpha2ByCode = new Map((Array.isArray(countries) ? countries : []).filter((c) => c.alpha2).map((c) => [c.code, c.alpha2!.trim()]))
  const deiByCode = new Map<string, KedenDei | null>()
  for (const r of Array.isArray(dei) ? dei : []) {
    if (!r.valid) continue
    const unit = okeiCode(r.unitCode)
    deiByCode.set(r.code, unit ? { code: unit, shortName: r.unitShortName?.trim() || r.unitName?.trim() || null } : null)
  }
  refs.value = { alpha2ByCode, deiByCode }
}
watch(() => [props.open, props.source] as const, ([open]) => { if (open) refsPending = loadRefs().catch(() => undefined) }, { immediate: true })

const check = computed(() => kedenGoodsCheck(props.source, props.totals, refs.value))
const blocked = computed(() => check.value.errors.length > 0)
const count = computed(() => props.source.goods.length)

const issueText = (i: KedenIssue): string => {
  const k = `${K}.issue.${i.key}`
  if (!te(k)) return i.text
  const numbers = i.numbers ? i.numbers.slice(0, 15).join(', ') + (i.numbers.length > 15 ? ` … (${i.numbers.length})` : '') : ''
  const totalsLabel = i.totalsKey ? t(`${K}.totalsKey.${i.totalsKey}`) : ''
  return t(k, { numbers, n: count.value, max: 1000, what: totalsLabel, detail: i.key === 'unitUnknown' ? (i.detail ? ` (${i.detail})` : '') : i.detail ?? '' })
}

const busy = ref(false)
const onXlsx = async () => {
  if (blocked.value || busy.value) return
  busy.value = true
  try {
    await refsPending
    const blob = await kedenGoodsXlsx(kedenGoodsRows(props.source, refs.value))
    saveBlob(blob, kedenGoodsFileName(props.plate, props.partyNumber))
  } catch {
    message.error(t(`${K}.xlsxFailed`))
  } finally {
    busy.value = false
  }
}
const onCopy = async () => {
  if (blocked.value) return
  try {
    // Без ожидания справочников: буфер обмена требует действия пользователя (Safari), а к клику они уже загружены.
    await navigator.clipboard.writeText(kedenGoodsTsv(kedenGoodsRows(props.source, refs.value)))
    message.success(t(`${K}.copied`, { n: count.value }))
  } catch {
    message.error(t(`${K}.copyFailed`))
  }
}
</script>

<template>
  <ZModal
    :open="open"
    :title="t(`${K}.title`)"
    :width="560"
    data-td-keden-modal
    @update:open="emit('update:open', $event)"
  >
    <div class="flex min-w-0 flex-col gap-3">
      <p class="m-0 text-sm text-ink-2" data-td-keden-hint>{{ t(`${K}.hint`) }}</p>
      <section class="flex min-w-0 flex-col gap-1" data-td-keden-scheme>
        <h3 class="m-0 text-xs font-semibold text-ink-2">{{ t(`${K}.schemeTitle`) }}</h3>
        <ol role="list" class="m-0 flex list-none flex-col gap-0.5 p-0 text-xs text-ink">
          <li v-for="(c, i) in KEDEN_GOODS_COLUMNS" :key="c.key" class="min-w-0 [overflow-wrap:anywhere]" data-td-keden-scheme-row>
            <span class="tabular-nums text-muted">{{ i + 1 }}.</span> {{ t(`${K}.column.${c.key}`) }} → <span class="font-semibold">{{ c.kedenType }}</span>
          </li>
        </ol>
      </section>
      <ZAlert v-if="stale" type="warning" show-icon data-td-keden-stale>{{ t(`${K}.stale`) }}</ZAlert>
      <ZAlert v-if="check.errors.length" type="error" show-icon :message="t(`${K}.errorsTitle`)" data-td-keden-errors>
        <ul role="list" class="m-0 flex list-none flex-col gap-1 p-0 text-sm">
          <li v-for="e in check.errors" :key="e.key" class="[overflow-wrap:anywhere]" data-td-keden-error>{{ issueText(e) }}</li>
        </ul>
      </ZAlert>
      <ZAlert v-if="check.warnings.length" type="warning" show-icon :message="t(`${K}.warningsTitle`)" data-td-keden-warnings>
        <ul role="list" class="m-0 flex list-none flex-col gap-1 p-0 text-sm">
          <li v-for="(w, i) in check.warnings" :key="`${w.key}${i}`" class="[overflow-wrap:anywhere]" data-td-keden-warning>{{ issueText(w) }}</li>
        </ul>
      </ZAlert>
      <p v-if="!blocked" class="m-0 text-sm text-ink" data-td-keden-count>{{ t(`${K}.count`, { n: count }) }}</p>
    </div>
    <template #footer>
      <div class="flex min-w-0 flex-wrap justify-end gap-2 max-sm:flex-col">
        <ZButton class="max-sm:h-11" @click="emit('update:open', false)">{{ t(`${K}.close`) }}</ZButton>
        <ZButton :disabled="blocked" class="max-sm:h-11" data-td-keden-copy @click="onCopy">{{ t(`${K}.copy`) }}</ZButton>
        <ZButton variant="primary" :disabled="blocked" :loading="busy" class="max-sm:h-11" data-td-keden-xlsx @click="onXlsx">{{ t(`${K}.xlsx`) }}</ZButton>
      </div>
    </template>
  </ZModal>
</template>
