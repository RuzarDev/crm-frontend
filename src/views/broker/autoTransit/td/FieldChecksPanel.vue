<script setup lang="ts">
// Сверка полей ПИ (03.12.2026): сводка «подтверждено · проверьте · расходится» и список полей, которые не подтверждены,
// со значениями каждого источника. Клик по полю — переход к нему в форме (как у «Не заполнено»).
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import ZButton from '@/components/z/ZButton.vue'
import type { CorrectionHint, FieldCheckSource } from '@/api/autoTransit'
import { checkSummary, type CheckView } from './fieldChecks'
import type { PartsHint } from './partsCheck'

const props = withDefaults(defineProps<{ views: CheckView[]; parts?: PartsHint[]; hints?: CorrectionHint[] }>(),
  { parts: () => [], hints: () => [] })
const emit = defineEmits<{ go: [field: string]; goGoods: [index: number] }>()
const { t, te } = useI18n()
const C = 'broker.autoTransit.td.checks'

const summary = computed(() => checkSummary(props.views))
const open = ref(true)
const attention = computed(() => props.views.filter((v) => !v.manual && v.status !== 'confirmed'))
const confirmed = computed(() => props.views.filter((v) => !v.manual && v.status === 'confirmed'))
// Значение формы не то, что в документах (правка декларанта или данные карточки): источники — чтобы сверить глазами.
const manual = computed(() => props.views.filter((v) => v.manual))

const fieldKey = (field: string) => `${C}.fields.${field.split('.').join('_')}`
const label = (field: string) => (te(fieldKey(field)) ? t(fieldKey(field)) : field)
const sourceText = (s: FieldCheckSource) =>
  `${te(`${C}.source.${s.source}`) ? t(`${C}.source.${s.source}`) : s.source}: ${s.value ?? '—'}`
const sourcesText = (v: CheckView) => v.sources.map(sourceText).join(' · ')

// Подсказки по правкам декларанта у этого отправителя: поле, сколько раз правили, примеры «было → стало».
const GROUPED = 'goods.grouped'
const hintLabel = (h: CorrectionHint) => (h.field === GROUPED ? t(`${C}.hints.grouped`) : label(h.field))
const hintExamples = (h: CorrectionHint) => {
  const list = h.examples.map((e) => `${e.from ?? t(`${C}.hints.empty`)} → ${e.to ?? t(`${C}.hints.empty`)}`).join('; ')
  return t(h.field === GROUPED ? `${C}.hints.groupedExamples` : `${C}.hints.examples`, { list })
}
const goHint = (h: CorrectionHint) => (h.field === GROUPED ? emit('goGoods', 0) : emit('go', h.field))
</script>

<template>
  <section
    v-if="views.length || parts.length || hints.length"
    class="flex min-w-0 flex-col gap-2 rounded-panel border border-line bg-surface px-4 py-3"
    aria-labelledby="td-checks-title"
    data-td-checks
  >
    <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
      <h2 id="td-checks-title" class="m-0 text-base leading-6 font-semibold text-ink">{{ t(`${C}.title`) }}</h2>
      <ZButton size="sm" variant="ghost" class="shrink-0 max-sm:h-11" data-td-checks-toggle @click="open = !open">
        {{ open ? t(`${C}.hide`) : t(`${C}.show`) }}
      </ZButton>
    </div>
    <p class="m-0 flex min-w-0 flex-wrap gap-x-4 gap-y-1 text-sm" data-td-checks-summary>
      <template v-if="views.length">
        <span class="text-tone-success-fg" data-td-checks-count="confirmed">{{ t(`${C}.confirmed`, { n: summary.confirmed }) }}</span>
        <span class="text-gold-ink" data-td-checks-count="single">{{ t(`${C}.single`, { n: summary.single }) }}</span>
        <span class="text-danger" data-td-checks-count="conflict">{{ t(`${C}.conflict`, { n: summary.conflict }) }}</span>
      </template>
      <span v-if="summary.manual" class="text-muted" data-td-checks-count="manual">{{ t(`${C}.manual`, { n: summary.manual }) }}</span>
      <span v-if="hints.length" class="text-gold-ink" data-td-checks-count="hints">{{ t(`${C}.hints.count`, { n: hints.length }) }}</span>
      <span v-if="parts.length" class="text-danger" data-td-checks-count="parts">{{ t(`${C}.parts.count`, { n: parts.length }) }}</span>
    </p>
    <template v-if="open">
      <ul v-if="attention.length" role="list" class="m-0 flex min-w-0 list-none flex-col gap-1.5 p-0 text-sm">
        <li v-for="v in attention" :key="v.field" class="min-w-0 [overflow-wrap:anywhere]" :data-td-check="v.field" :data-td-check-status="v.status">
          <button
            type="button"
            class="cursor-pointer border-0 bg-transparent p-0 text-left font-semibold underline decoration-dotted underline-offset-2"
            :class="v.status === 'conflict' ? 'text-danger' : 'text-gold-ink'"
            @click="emit('go', v.field)"
          >{{ label(v.field) }}</button>
          <span class="text-ink-2"> — {{ v.status === 'conflict' ? t(`${C}.isConflict`) : t(`${C}.isSingle`) }}</span>
          <span v-if="v.note" class="text-ink-2">. {{ v.note }}</span>
          <div class="text-xs text-muted">{{ sourcesText(v) }}</div>
        </li>
      </ul>
      <div v-if="manual.length" class="flex min-w-0 flex-col gap-1" data-td-checks-manual>
        <p class="m-0 text-sm font-semibold text-ink-2">{{ t(`${C}.manualTitle`) }}</p>
        <ul role="list" class="m-0 flex min-w-0 list-none flex-col gap-1 p-0 text-sm">
          <li v-for="v in manual" :key="v.field" class="min-w-0 [overflow-wrap:anywhere]" :data-td-check="v.field" data-td-check-status="manual">
            <button type="button" class="cursor-pointer border-0 bg-transparent p-0 text-left font-semibold text-ink underline decoration-dotted underline-offset-2" @click="emit('go', v.field)">{{ label(v.field) }}</button>
            <span class="text-ink-2"> — {{ t(`${C}.isManual`) }}</span>
            <div class="text-xs text-muted">{{ sourcesText(v) }}</div>
          </li>
        </ul>
      </div>
      <div v-if="hints.length" class="flex min-w-0 flex-col gap-1" data-td-checks-hints>
        <p class="m-0 text-sm font-semibold text-ink-2">{{ t(`${C}.hints.title`) }}</p>
        <ul role="list" class="m-0 flex min-w-0 list-none flex-col gap-1 p-0 text-sm">
          <li v-for="h in hints" :key="h.field" class="min-w-0 [overflow-wrap:anywhere]" :data-td-hint="h.field">
            <button type="button" class="cursor-pointer border-0 bg-transparent p-0 text-left font-semibold text-gold-ink underline decoration-dotted underline-offset-2" @click="goHint(h)">{{ hintLabel(h) }}</button>
            <span class="text-ink-2"> — {{ t(`${C}.hints.item`, { changed: h.changed, total: h.total }) }}</span>
            <div class="text-xs text-muted">{{ hintExamples(h) }}</div>
          </li>
        </ul>
        <p class="m-0 text-xs text-muted">{{ t(`${C}.hints.lead`) }}</p>
      </div>
      <div v-if="parts.length" class="flex min-w-0 flex-col gap-1" data-td-checks-parts>
        <p class="m-0 text-sm font-semibold text-ink-2">{{ t(`${C}.parts.title`) }}</p>
        <ul role="list" class="m-0 flex min-w-0 list-none flex-col gap-1 p-0 text-sm">
          <li v-for="p in parts" :key="p.index" class="min-w-0 [overflow-wrap:anywhere]" :data-td-parts="p.index" :data-td-parts-rule="p.rule">
            <button type="button" class="cursor-pointer border-0 bg-transparent p-0 text-left font-semibold text-danger underline decoration-dotted underline-offset-2" @click="emit('goGoods', p.index)">
              {{ t(`${C}.parts.item`, { n: p.index + 1, code: p.code }) }}
            </button>
            <span class="text-ink-2"> «{{ p.description }}» — {{ t(`${C}.parts.rule.${p.rule}`) }} {{ t(`${C}.parts.expected`, { code: p.expected }) }}</span>
          </li>
        </ul>
        <p class="m-0 text-xs text-muted">{{ t(`${C}.parts.hint`) }}</p>
      </div>
      <p v-if="confirmed.length" class="m-0 text-xs text-muted" data-td-checks-confirmed>
        {{ t(`${C}.confirmedList`, { list: confirmed.map((v) => label(v.field)).join(', ') }) }}
      </p>
      <p v-if="views.length" class="m-0 text-xs text-muted">{{ t(`${C}.hint`) }}</p>
    </template>
  </section>
</template>
