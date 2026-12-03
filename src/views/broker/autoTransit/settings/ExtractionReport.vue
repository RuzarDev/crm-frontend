<script setup lang="ts">
// «Качество распознавания» (03.12.2026): что дал Zircon AI и что декларант подал в ПИ, по полям. Только числа — отчёт
// обезличенный, его можно отдать разработчику Zircon AI кнопкой «Скопировать для разработчика». Право autotransit.manage.
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import ZButton from '@/components/z/ZButton.vue'
import ZSelect from '@/components/z/ZSelect.vue'
import { getExtractionReport, type ExtractionReport } from '@/api/autoTransit'
import { message } from '@/ui/message'

const { t, te } = useI18n()
const R = 'broker.autoTransit.settings.report'
const days = ref(90)
const report = ref<ExtractionReport | null>(null)
const state = ref<'loading' | 'ready' | 'error'>('loading')
const periods = computed(() => [30, 90, 180, 365].map((d) => ({ value: d, label: t(`${R}.days`, { n: d }) })))

const load = async () => {
  state.value = 'loading'
  try {
    report.value = await getExtractionReport(days.value)
    state.value = 'ready'
  } catch {
    state.value = 'error'
  }
}
onMounted(load)

const fieldKey = (f: string) => `broker.autoTransit.td.checks.fields.${f.split('.').join('_')}`
const label = (f: string) => (te(fieldKey(f)) ? t(fieldKey(f)) : te(`${R}.fields.${f.split('.').join('_')}`) ? t(`${R}.fields.${f.split('.').join('_')}`) : f)
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)} %` : '—')

const copy = async () => {
  if (!report.value) return
  await navigator.clipboard.writeText(JSON.stringify(report.value, null, 2))
  message.success(t(`${R}.copied`))
}
</script>

<template>
  <section
    class="flex max-w-[48rem] min-w-0 flex-col gap-3 rounded-panel border border-line bg-surface p-5 max-sm:p-4"
    aria-labelledby="ats-report"
    data-extraction-report
  >
    <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
      <h2 id="ats-report" class="m-0 text-base leading-6 font-semibold text-ink">{{ t(`${R}.title`) }}</h2>
      <div class="flex flex-wrap items-center gap-2">
        <ZSelect :value="days" :options="periods" class="w-40 max-sm:w-full" data-report-days @update:value="(v) => { days = Number(v); load() }" />
        <ZButton v-if="report?.parties" size="sm" variant="ghost" class="max-sm:h-11" data-report-copy @click="copy">{{ t(`${R}.copy`) }}</ZButton>
      </div>
    </div>
    <p class="m-0 text-xs text-muted">{{ t(`${R}.hint`) }}</p>
    <p v-if="state === 'loading'" class="m-0 text-sm text-ink-3">{{ t(`${R}.loading`) }}</p>
    <p v-else-if="state === 'error'" class="m-0 text-sm text-tone-danger-fg" role="alert">{{ t(`${R}.error`) }}</p>
    <p v-else-if="!report?.parties" class="m-0 text-sm text-ink-3" data-report-empty>{{ t(`${R}.empty`) }}</p>
    <template v-else>
      <p class="m-0 text-sm text-ink-2" data-report-parties>{{ t(`${R}.parties`, { n: report.parties }) }}</p>
      <div class="min-w-0 overflow-x-auto">
        <table class="w-full min-w-[32rem] border-collapse text-sm" data-report-table>
          <thead>
            <tr class="text-left text-xs text-muted">
              <th class="py-1.5 pr-3 font-medium">{{ t(`${R}.col.field`) }}</th>
              <th class="py-1.5 pr-3 text-right font-medium">{{ t(`${R}.col.same`) }}</th>
              <th class="py-1.5 pr-3 text-right font-medium">{{ t(`${R}.col.changed`) }}</th>
              <th class="py-1.5 pr-3 text-right font-medium">{{ t(`${R}.col.added`) }}</th>
              <th class="py-1.5 text-right font-medium">{{ t(`${R}.col.removed`) }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="f in report.fields" :key="f.field" class="border-t border-line" :data-report-field="f.field">
              <td class="py-1.5 pr-3 text-ink">{{ label(f.field) }}</td>
              <td class="py-1.5 pr-3 text-right font-mono">{{ pct(f.same, f.total) }}</td>
              <td class="py-1.5 pr-3 text-right font-mono" :class="f.changed ? 'text-danger' : ''">{{ f.changed }}</td>
              <td class="py-1.5 pr-3 text-right font-mono">{{ f.added }}</td>
              <td class="py-1.5 text-right font-mono">{{ f.removed }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="m-0 text-sm text-ink-2" data-report-goods>
        {{ t(`${R}.goods`, { same: report.goods.countSame, parties: report.goods.parties, found: report.goods.codes6Found, codes: report.goods.codes6Total, pct: pct(report.goods.codes6Found, report.goods.codes6Total) }) }}
      </p>
    </template>
  </section>
</template>
