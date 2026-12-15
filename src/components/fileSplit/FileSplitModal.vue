<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { PhEye, PhPlus, PhTrash } from '@phosphor-icons/vue'
import ZAlert from '@/components/z/ZAlert.vue'
import ZButton from '@/components/z/ZButton.vue'
import ZInput from '@/components/z/ZInput.vue'
import ZModal from '@/components/z/ZModal.vue'
import ZSelect from '@/components/z/ZSelect.vue'
import ZSpin from '@/components/z/ZSpin.vue'
import { leftoverPages, pagesText, parsePages, validateParts, type SplitPartBody, type SplitProposal } from './fileSplit'

// «Разделить на документы» (15.12.2026): клиент прислал всё одним PDF, а в КЕДЕН каждый документ прикладывается отдельно.
// Zircon AI предлагает разметку (страницы, вид, имя «04021 Инвойс № …»), декларант правит и сохраняет — сервер режет PDF и
// кладёт части рядом с исходным. Справа — сам файл во встроенном просмотрщике браузера (#page=N у «Показать»).
// Общее окно для авто-транзита и «Импорт 40»: модуль передаёт виды документов и три действия.
const props = defineProps<{
  open: boolean
  fileName: string
  kinds: { value: string; label: string }[]
  loadPdf: () => Promise<Blob>
  propose: () => Promise<SplitProposal>
  /** true — сохранено (окно закрывается). */
  apply: (parts: SplitPartBody[]) => Promise<boolean>
}>()
const emit = defineEmits<{ 'update:open': [open: boolean] }>()
const { t } = useI18n()
const F = 'fileSplit'

interface Row { key: number; pages: string; kind: string; name: string }
const rows = ref<Row[]>([])
const total = ref(0)
const proposing = ref(false)
const proposeFailed = ref(false)
const flags = ref<string[]>([])
const identity = ref(false)
const saving = ref(false)
const tried = ref(false)
const pdfUrl = ref<string | null>(null)
const previewPage = ref(1)
let seq = 0
let run = 0

const revoke = () => {
  if (pdfUrl.value) URL.revokeObjectURL(pdfUrl.value)
  pdfUrl.value = null
}
onBeforeUnmount(revoke)

const fallbackKind = computed(() => props.kinds.find((k) => k.value === 'other')?.value ?? props.kinds[0]?.value ?? 'other')

watch(() => props.open, async (open) => {
  if (!open) { revoke(); return }
  const my = ++run
  rows.value = []
  total.value = 0
  flags.value = []
  identity.value = false
  proposeFailed.value = false
  tried.value = false
  previewPage.value = 1
  proposing.value = true
  props.loadPdf().then((blob) => {
    if (my !== run) return
    revoke()
    pdfUrl.value = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }))
  }).catch(() => { /* просмотр не обязателен: тост показал перехватчик */ })
  try {
    const p = await props.propose()
    if (my !== run) return
    total.value = p.pages
    flags.value = p.flags
    identity.value = p.parts.some((x) => x.detectedKind === 'driver_id' || x.detectedKind === 'vehicle_reg')
    rows.value = p.parts.map((x) => ({
      key: ++seq, pages: pagesText(x.pages),
      kind: props.kinds.some((k) => k.value === x.kind) ? x.kind : fallbackKind.value,
      name: x.detectedKind ? x.name : t(`${F}.unknown`),
    }))
    if (!rows.value.length) proposeFailed.value = true
  } catch (e) {
    if (my !== run) return
    proposeFailed.value = true
    // Число страниц сервер не вернул — берём из ответа ошибки нельзя; без него проверка диапазона — на сервере.
    total.value = 0
    void e
  } finally {
    if (my === run) proposing.value = false
  }
  if (my === run && !rows.value.length) addRow()
})

const addRow = () => rows.value.push({ key: ++seq, pages: '', kind: fallbackKind.value, name: '' })
const removeRow = (i: number) => rows.value.splice(i, 1)
const show = (r: Row) => {
  const first = parsePages(r.pages)?.[0]
  if (first) previewPage.value = first
}

// Без числа страниц (разметка не пришла) диапазон проверяет сервер: здесь — только формат и повторы.
const limit = computed(() => total.value || Number.MAX_SAFE_INTEGER)
const error = computed(() => {
  const e = validateParts(rows.value, limit.value)
  return e ? t(`${F}.${e.key}`, e as Record<string, unknown>) : ''
})
const leftover = computed(() => (total.value ? leftoverPages(rows.value, total.value) : []))
const extractFailed = computed(() => flags.value.some((f) => f.startsWith('split_extract_failed')))

const onOk = async () => {
  tried.value = true
  if (error.value || saving.value) return
  saving.value = true
  try {
    const ok = await props.apply(rows.value.map((r) => ({ pages: parsePages(r.pages)!, kind: r.kind, name: r.name.trim() })))
    if (ok) emit('update:open', false)
  } finally {
    saving.value = false
  }
}

const frameSrc = computed(() => (pdfUrl.value ? `${pdfUrl.value}#page=${previewPage.value}` : null))
</script>

<template>
  <ZModal
    :open="open"
    :mask-closable="false"
    :width="1100"
    :title="t(`${F}.title`, { name: fileName })"
    :ok-text="t(`${F}.ok`, { n: rows.length })"
    :confirm-loading="saving"
    :ok-button-props="{ disabled: proposing || !rows.length }"
    destroy-on-close
    data-file-split-modal
    @update:open="emit('update:open', $event)"
    @ok="onOk"
  >
    <div class="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div class="flex min-w-0 flex-col gap-3">
        <ZSpin v-if="proposing" :tip="t(`${F}.proposing`)" data-split-proposing />
        <template v-else>
          <ZAlert v-if="proposeFailed" type="warning" :message="t(`${F}.proposeFailed`)" data-split-propose-failed />
          <ZAlert v-else-if="extractFailed" type="warning" :message="t(`${F}.extractFailed`)" />
          <p v-if="identity" class="m-0 text-xs text-ink-3" data-split-identity>{{ t(`${F}.identityNote`) }}</p>
          <p v-if="total" class="m-0 text-xs tabular-nums text-muted">{{ t(`${F}.pagesTotal`, { n: total }) }}</p>

          <ol class="m-0 flex list-none flex-col gap-2 p-0" data-split-rows>
            <li v-for="(r, i) in rows" :key="r.key" class="flex flex-col gap-2 rounded-row border border-line bg-canvas p-2.5" data-split-row>
              <div class="flex flex-wrap items-end gap-2">
                <span class="pb-2 text-xs font-semibold tabular-nums text-ink-3">{{ i + 1 }}</span>
                <label class="flex w-28 flex-col gap-1 text-xs text-ink-2">
                  {{ t(`${F}.pages`) }}
                  <ZInput v-model:value="r.pages" size="sm" mono :placeholder="t(`${F}.pagesPh`)" data-split-pages />
                </label>
                <label class="flex min-w-40 flex-1 flex-col gap-1 text-xs text-ink-2">
                  {{ t(`${F}.kind`) }}
                  <ZSelect v-model:value="r.kind" :options="kinds" size="sm" :popup-width="280" data-split-kind />
                </label>
                <ZButton size="sm" variant="ghost" :aria-label="t(`${F}.show`)" data-split-show @click="show(r)">
                  <PhEye :size="15" aria-hidden="true" />{{ t(`${F}.show`) }}
                </ZButton>
                <ZButton size="sm" variant="ghost" :aria-label="t(`${F}.remove`, { n: i + 1 })" data-split-remove @click="removeRow(i)">
                  <PhTrash :size="15" aria-hidden="true" />
                </ZButton>
              </div>
              <label class="flex flex-col gap-1 text-xs text-ink-2">
                {{ t(`${F}.name`) }}
                <ZInput v-model:value="r.name" size="sm" :maxlength="150" data-split-name />
              </label>
            </li>
          </ol>
          <ZButton size="sm" variant="ghost" class="self-start" data-split-add @click="addRow">
            <PhPlus :size="15" aria-hidden="true" />{{ t(`${F}.add`) }}
          </ZButton>
          <p v-if="leftover.length" class="m-0 text-xs text-ink-3" data-split-leftover>{{ t(`${F}.leftover`, { pages: pagesText(leftover) }) }}</p>
          <p v-if="tried && error" class="m-0 text-sm text-tone-danger-fg" role="alert" data-split-error>{{ error }}</p>
          <p class="m-0 text-xs text-muted">{{ t(`${F}.keepsOriginal`) }}</p>
        </template>
      </div>
      <div class="flex min-w-0 flex-col gap-1.5 max-lg:hidden">
        <span class="text-xs font-semibold text-ink-2">{{ t(`${F}.preview`) }}</span>
        <iframe
          v-if="frameSrc"
          :key="frameSrc"
          :src="frameSrc"
          :title="t(`${F}.preview`)"
          class="h-[65vh] w-full rounded-row border border-line bg-sunken"
          data-split-preview
        />
        <p class="m-0 text-xs text-muted">{{ t(`${F}.previewHint`) }}</p>
      </div>
    </div>
  </ZModal>
</template>
