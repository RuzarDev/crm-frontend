<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Doc44List from '@/components/broker/Doc44List.vue'
import type { RecordDraft } from '../recordModel'
import RecordSection from './RecordSection.vue'
import { sourcesLine, type CheckView } from '@/views/broker/autoTransit/td/fieldChecks'
import SectionAddButton from './SectionAddButton.vue'

// Раздел «Документы гр. 44» (доска TransitRecord, разбор §2.5): шапка раздела и «Добавить документ» — здесь, сам
// список (таблица или карточки, «Ещё» с уполномоченным органом, ИД органа и номером бланка) — общий Doc44List,
// тот же, что в ДТ Импорт 40. «Действует с / по» и «Страна выдачи» запись реестра не хранит — не показываются (B.6).
// extended=false — без «Ещё» (гр.44 партии пакета: у неё таких полей нет), новая строка — только код, вид, номер, дата.
const props = withDefaults(defineProps<{ draft: RecordDraft; readonly: boolean; extended?: boolean; checks?: CheckView[] }>(), { extended: true, checks: () => [] })
const { t, te } = useI18n()
// Сверка инвойса гр. 44 (ПИ авто-транзита, 03.12.2026): номер и дата — строкой над списком (список общий с ДТ «Импорт 40»).
const C = 'broker.autoTransit.td.checks'
const invoiceChecks = computed(() => props.checks.filter((c) => c.field.startsWith('doc44.invoice.') && !c.manual))
const statusText = (v: CheckView) => (v.status === 'confirmed' ? t(`${C}.isConfirmed`) : v.status === 'conflict' ? t(`${C}.isConflict`) : t(`${C}.isSingle`))
const tone = (v: CheckView) => (v.status === 'conflict' ? 'text-danger' : v.status === 'single' ? 'text-gold-ink' : 'text-muted')

const list = ref<InstanceType<typeof Doc44List> | null>(null)
</script>

<template>
  <RecordSection id="doc44" :title="t('broker.transitRecord.sections.doc44')" :count="draft.doc44.length">
    <template v-if="!readonly" #actions>
      <SectionAddButton :label="t('broker.transitRecord.doc44.add')" @click="list?.add()" />
    </template>
    <ul v-if="invoiceChecks.length" role="list" class="m-0 mb-2 flex min-w-0 list-none flex-col gap-0.5 p-0 text-xs" data-doc44-checks>
      <li v-for="v in invoiceChecks" :key="v.field" :class="tone(v)" class="min-w-0 [overflow-wrap:anywhere]" :data-check="v.status" :data-check-field="v.field">
        <span class="font-semibold">{{ t(`${C}.fields.${v.field.split('.').join('_')}`) }}:</span> {{ statusText(v) }}{{ v.note ? `. ${v.note}` : '' }} — {{ sourcesLine(v, t, te) }}
      </li>
    </ul>
    <Doc44List ref="list" :items="draft.doc44" :readonly="readonly" :extended="extended" />
  </RecordSection>
</template>
