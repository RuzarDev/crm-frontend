<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ZAlert from '@/components/z/ZAlert.vue'
import ZButton from '@/components/z/ZButton.vue'
import ZModal from '@/components/z/ZModal.vue'
import ZSkeleton from '@/components/z/ZSkeleton.vue'
import { joinCandidates, type JoinCandidate, type Party } from '@/api/autoTransit'
import { formatNumberIn } from '@/ui/number'
import PlateTag from '../PlateTag.vue'
import type { ActionResult } from './useTruck'

// «Одна ПИ с другой машиной» (общая ПИ, 01.12.2026): список партий других машин в работе с тем же получателем, отправителем
// и валютой (сервер, новые сверху). Выбранная партия становится главной — ПИ и ТД ведутся на ней, эта присоединяется.
// Тосты о результате пишет карточка (save); при отказе окно остаётся, список перечитывается.
const props = defineProps<{
  open: boolean
  truckId: string
  party: Party | null
  save: (leadPartyId: string, plate: string) => Promise<ActionResult>
}>()
const emit = defineEmits<{ 'update:open': [open: boolean] }>()
const { t, locale } = useI18n()
const M = 'broker.autoTransit.sharedPi.modal'

const list = ref<JoinCandidate[]>([])
const state = ref<'loading' | 'ready' | 'error'>('loading')
const selected = ref<string | null>(null)
const saving = ref(false)

let seq = 0
const load = async () => {
  const p = props.party
  if (!p) return
  const my = ++seq
  state.value = 'loading'
  try {
    const rows = await joinCandidates(props.truckId, p.id)
    if (my !== seq) return
    list.value = Array.isArray(rows) ? rows : []
    if (!list.value.some((c) => c.partyId === selected.value)) selected.value = null
    state.value = 'ready'
  } catch {
    if (my === seq) state.value = 'error'
  }
}
watch(() => props.open, (v) => {
  if (!v) return
  list.value = []
  selected.value = null
  void load()
}, { immediate: true })

const num = (n: number, d = 0) => formatNumberIn(locale.value, n, d)
const sizeText = (c: JoinCandidate) => [
  c.places ? t(`${M}.places`, { n: num(c.places) }) : '',
  c.grossKg ? t('broker.autoTransit.party.kg', { n: num(c.grossKg, 3) }) : '',
  c.value ? `${num(c.value, 2)} ${props.party?.currency ?? ''}`.trim() : '',
].filter(Boolean).join(' · ')

const chosen = computed(() => list.value.find((c) => c.partyId === selected.value) ?? null)
const onOk = async () => {
  const c = chosen.value
  if (!c || saving.value) return
  saving.value = true
  try {
    const res = await props.save(c.partyId, c.plate)
    if (res.ok) emit('update:open', false)
    else void load()
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <ZModal
    :open="open"
    :title="party ? t(`${M}.title`, { n: party.number }) : ''"
    :ok-text="t(`${M}.ok`)"
    :ok-button-props="{ disabled: !chosen }"
    :confirm-loading="saving"
    :width="600"
    data-join-pi-modal
    @update:open="emit('update:open', $event)"
    @ok="onOk"
  >
    <div class="flex min-w-0 flex-col gap-3">
      <p class="m-0 text-sm text-ink-2">{{ t(`${M}.hint`) }}</p>
      <ZSkeleton v-if="state === 'loading'" :lines="3" height="48px" />
      <ZAlert v-else-if="state === 'error'" type="error" show-icon :message="t(`${M}.loadError`)">
        <template #action><ZButton size="sm" class="max-sm:h-11" data-join-retry @click="load()">{{ t(`${M}.retry`) }}</ZButton></template>
      </ZAlert>
      <p v-else-if="!list.length" class="m-0 rounded-row border border-dashed border-line-strong px-3 py-3 text-sm text-ink-3" data-join-empty>{{ t(`${M}.empty`) }}</p>
      <fieldset v-else class="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0" data-join-list>
        <legend class="sr-only">{{ t(`${M}.listLabel`) }}</legend>
        <label
          v-for="c in list"
          :key="c.partyId"
          class="flex min-h-12 min-w-0 cursor-pointer items-start gap-2.5 rounded-row border px-3 py-2"
          :class="selected === c.partyId ? 'border-navy bg-sunken' : 'border-line hover:border-line-strong'"
          :data-join-candidate="c.partyId"
        >
          <input v-model="selected" type="radio" name="join-pi-lead" :value="c.partyId" class="mt-1 shrink-0 accent-navy" :data-join-option="c.partyId">
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <PlateTag :plate="c.plate" />
              <span class="text-xs text-muted">{{ t(`${M}.party`, { n: c.partyNumber }) }}</span>
            </span>
            <span class="min-w-0 text-sm text-ink [overflow-wrap:anywhere]">{{ c.recipientName.trim() || t('broker.autoTransit.party.noRecipient') }}</span>
            <span class="min-w-0 text-xs text-muted [overflow-wrap:anywhere]">
              <template v-if="c.invoiceNumber.trim()">{{ t(`${M}.invoice`, { number: c.invoiceNumber.trim() }) }}</template>
              <template v-if="c.invoiceNumber.trim() && sizeText(c)"> · </template>{{ sizeText(c) }}
            </span>
          </span>
        </label>
      </fieldset>
    </div>
  </ZModal>
</template>
