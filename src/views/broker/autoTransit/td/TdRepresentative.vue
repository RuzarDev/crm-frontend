<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ZCheckbox from '@/components/z/ZCheckbox.vue'
import ZField from '@/components/z/ZField.vue'
import ZInput from '@/components/z/ZInput.vue'
import ZSelect from '@/components/z/ZSelect.vue'
import { getSettings, type AutoRepresentative } from '@/api/autoTransit'
import type { ZOption } from '@/ui/options'
import { boxCtl, ctl, grid, str } from '@/views/broker/transit/record/sections/ui'
import { REPRESENTATIVE_KEYS, iinValid, sameRepresentative, toRepresentative, type AutoPart } from './tdModel'

// «Представитель по доверенности» ПИ — в разделе «Перевозчики», под перевозчиком (правка декларантов 11.12.2026: в КЕДЕН он
// стоит на вкладке «Перевозчики и представители перевозчиков на границе» первым представителем перевозчика, водитель —
// вторым; в «Машины и водитель» блок не находили). Для черновика достаточно ФИО; ИИН, документ и адрес нужны только книге
// документов (.xlsx). Выбор из списка фирмы подставляет все поля; нового человека декларант вводит сам и отмечает «Запомнить
// в списке фирмы» — список пополнит сервер при сохранении ПИ (право то же, что на сохранение; правка и удаление списка —
// в настройках). Правит auto на месте (useTd держит снимок и dirty). Персональные данные: не логируем.
const props = defineProps<{ auto: AutoPart; readonly: boolean; reloadKey?: number | string | null }>()
const { t } = useI18n()
const R = 'broker.autoTransit.td.vehicles.representative'
const tr = (key: string) => t(`${R}.${key}`)

/** Список представителей фирмы из настроек; не загрузился — блок работает без выбора (поля вводятся вручную). */
const representatives = ref<AutoRepresentative[]>([])
let seq = 0
const loadList = async () => {
  if (props.readonly) return
  const my = ++seq
  try {
    const s = await getSettings()
    if (my === seq) representatives.value = (Array.isArray(s.representatives) ? s.representatives : []).map(toRepresentative).filter((r) => !!r.fullName?.trim())
  } catch { /* без списка */ }
}
onMounted(loadList)
// ПИ сохранили (версия выросла) — список мог пополниться («Запомнить в списке фирмы»).
watch(() => props.reloadKey, (v, was) => { if (was != null && v !== was) void loadList() })

const options = computed<ZOption[]>(() => representatives.value.map((r, i) => ({
  value: String(i),
  label: [r.fullName?.trim(), r.iin?.trim()].filter(Boolean).join(' · '),
})))
/** Строка списка, совпадающая с полями формы (чтобы выбор показывал текущего представителя). */
const picked = computed(() => {
  const i = representatives.value.findIndex((r) => REPRESENTATIVE_KEYS.every((k) => (r[k]?.trim() || '') === (props.auto.representative[k]?.trim() || '')))
  return i >= 0 ? String(i) : null
})
const pick = (raw: unknown) => {
  if (props.readonly) return
  const r = raw == null || raw === '' ? null : representatives.value[Number(raw)]
  // Очистка выбора очищает поля: «без представителя».
  for (const k of REPRESENTATIVE_KEYS) props.auto.representative[k] = r ? r[k] : null
}
const set = (k: keyof AutoRepresentative, v: unknown) => { props.auto.representative[k] = str(v) }
const setIin = (v: unknown) => { props.auto.representative.iin = str(String(v ?? '').replace(/\D/g, '').slice(0, 12)) }
const iinError = computed(() => (iinValid(props.auto.representative.iin) ? undefined : tr('iinInvalid')))

/** Человек уже есть в списке фирмы (ФИО без регистра и лишних пробелов; ИИН, если задан у обоих) — запоминать нечего. */
const known = computed(() => representatives.value.some((r) => sameRepresentative(r, props.auto.representative)))
const canRemember = computed(() => !props.readonly && !!props.auto.representative.fullName?.trim() && !known.value)
watch(canRemember, (can) => { if (!can && props.auto.rememberRepresentative) props.auto.rememberRepresentative = false })

const groupTitle = 'm-0 text-[13px] leading-5 font-semibold text-ink-2'
</script>

<template>
  <div role="group" aria-labelledby="td-representative-title" class="flex min-w-0 flex-col gap-3 rounded-row border border-line bg-surface p-3.5" data-td-representative>
    <h3 id="td-representative-title" :class="groupTitle">{{ tr('title') }}</h3>
    <p class="m-0 text-xs leading-4 text-muted" data-representative-hint>{{ tr('hint') }}</p>
    <div :class="grid">
      <ZField v-if="!readonly && options.length" :label="tr('pick')">
        <ZSelect :value="picked" :options="options" show-search allow-clear :placeholder="tr('pickPlaceholder')" :class="boxCtl" data-f="representative.pick" @update:value="pick($event)" />
      </ZField>
      <ZField :label="tr('fullName')" :extra="readonly ? undefined : tr('fullNameHint')">
        <ZInput :value="auto.representative.fullName" :maxlength="300" :disabled="readonly" :class="ctl" data-f="representative.fullName" @update:value="set('fullName', $event)" />
      </ZField>
      <ZField :label="tr('iin')" :error="iinError">
        <ZInput :value="auto.representative.iin" mono inputmode="numeric" :maxlength="12" :disabled="readonly" :class="ctl" data-f="representative.iin" @update:value="setIin($event)" />
      </ZField>
      <ZField :label="tr('idDoc')" :extra="readonly ? undefined : tr('idDocHint')">
        <ZInput :value="auto.representative.idDoc" :maxlength="200" :disabled="readonly" :class="ctl" data-f="representative.idDoc" @update:value="set('idDoc', $event)" />
      </ZField>
      <ZField :label="tr('address')">
        <ZInput :value="auto.representative.address" :maxlength="500" :disabled="readonly" :class="ctl" data-f="representative.address" @update:value="set('address', $event)" />
      </ZField>
    </div>
    <div v-if="canRemember" class="flex min-w-0 flex-col gap-1" data-representative-remember>
      <ZCheckbox :checked="!!auto.rememberRepresentative" class="max-sm:min-h-11" data-f="representative.remember" @update:checked="auto.rememberRepresentative = $event">
        {{ tr('remember') }}
      </ZCheckbox>
      <p class="m-0 text-xs leading-4 text-muted">{{ tr('rememberHint') }}</p>
    </div>
  </div>
</template>
