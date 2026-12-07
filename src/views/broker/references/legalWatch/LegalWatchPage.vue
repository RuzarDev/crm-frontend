<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { PhArrowSquareOut, PhArrowsClockwise, PhCheck, PhPlus, PhTrash } from '@phosphor-icons/vue'
import ZButton from '@/components/z/ZButton.vue'
import ZEmpty from '@/components/z/ZEmpty.vue'
import ZInput from '@/components/z/ZInput.vue'
import ZTag from '@/components/z/ZTag.vue'
import { legalWatchApi, ruDate, type LegalActWatch } from '@/api/legalWatch'
import { useAuthStore } from '@/stores/auth'
import { useConfirm } from '@/ui/confirm'
import { message } from '@/ui/message'

// «Справочники → Слежение за актами» (07.12.2026): гр.24.2 сменилась Приказом МФ № 629, а узнали мы из D-Sector.
// Сервер раз в сутки сверяет редакции в «Әділет»; новая — сверху, со сносками «что изменено» и кнопкой «Разобрано».
// Смотрят и отмечают «разобрано» — tnved.manage и админ (как сервер); добавить, отключить, удалить, проверить — админ.
const { t } = useI18n()
const P = 'broker.references.legalWatch'
const auth = useAuthStore()
const { confirm } = useConfirm()
const isAdmin = computed(() => (auth.role || '').trim().toLowerCase() === 'administrator')

const items = ref<LegalActWatch[]>([])
const loading = ref(true)
const failed = ref(false)
const busy = ref<string | null>(null)

const load = async () => {
  loading.value = true
  failed.value = false
  try {
    const { data } = await legalWatchApi.list()
    items.value = Array.isArray(data) ? data : []
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
void load()

const unreviewed = computed(() => items.value.filter((x) => x.hasUnreviewedEdition).length)
const replace = (w: LegalActWatch) => { items.value = items.value.map((x) => (x.id === w.id ? w : x)) }

const run = async (key: string, fn: () => Promise<void>) => {
  busy.value = key
  try { await fn() } catch { /* ошибку показал клиент API */ } finally { busy.value = null }
}

const reviewed = (w: LegalActWatch) => run(`rev-${w.id}`, async () => {
  replace((await legalWatchApi.reviewed(w.id)).data)
  message.success(t(`${P}.reviewedDone`))
})
const checkOne = (w: LegalActWatch) => run(`chk-${w.id}`, async () => { replace((await legalWatchApi.check(w.id)).data) })
const checkAll = () => run('all', async () => {
  const { data } = await legalWatchApi.checkAll()
  await load()
  message.success(t(`${P}.checkedAll`, { n: data.changed }))
})
const toggle = (w: LegalActWatch) => run(`act-${w.id}`, async () => { replace((await legalWatchApi.setActive(w.id, !w.isActive)).data) })
const remove = async (w: LegalActWatch) => {
  const ok = await confirm({ title: t(`${P}.removeTitle`), content: w.title, okText: t(`${P}.remove`), danger: true })
  if (!ok) return
  await run(`del-${w.id}`, async () => {
    await legalWatchApi.remove(w.id)
    items.value = items.value.filter((x) => x.id !== w.id)
  })
}

// ---- Добавление (админ): код «Әділет» или ссылка ----
const code = ref('')
const note = ref('')
const CODE_RX = /(?:\/docs\/)?([A-Za-z0-9]{8,16})(?:[#?/].*)?$/
const codeValid = computed(() => CODE_RX.test(code.value.trim()))
const add = () => run('add', async () => {
  const { data } = await legalWatchApi.add(code.value.trim(), note.value.trim())
  items.value = [...items.value, data]
  code.value = ''
  note.value = ''
  message.success(t(`${P}.added`))
})
</script>

<template>
  <div class="flex flex-col gap-5" data-legal-watch>
    <div class="flex flex-wrap items-start gap-x-3 gap-y-2">
      <div class="min-w-0 flex-1 basis-60">
        <h1 class="m-0 text-[22px] leading-7 font-semibold tracking-[-0.015em] text-ink">{{ t(`${P}.title`) }}</h1>
        <p class="m-0 mt-1 text-sm text-muted text-pretty">{{ t(`${P}.subtitle`) }}</p>
      </div>
      <ZButton v-if="isAdmin" :loading="busy === 'all'" class="max-sm:h-11 max-sm:w-full" data-legal-check-all @click="checkAll">
        <template #icon><PhArrowsClockwise :size="15" aria-hidden="true" /></template>
        {{ t(`${P}.checkAll`) }}
      </ZButton>
    </div>

    <p v-if="unreviewed" class="m-0 rounded-panel bg-tone-wait-bg px-4 py-3 text-sm text-tone-wait-fg" data-legal-unreviewed>
      {{ t(`${P}.unreviewedBanner`, { n: unreviewed }) }}
    </p>

    <ZEmpty v-if="!loading && failed" :title="t(`${P}.loadError`)">
      <template #action><ZButton @click="load">{{ t(`${P}.retry`) }}</ZButton></template>
    </ZEmpty>
    <ZEmpty v-else-if="!loading && items.length === 0" :title="t(`${P}.empty`)" />

    <ul v-else class="m-0 flex list-none flex-col gap-3 p-0">
      <li
        v-for="w in items"
        :key="w.id"
        class="flex flex-col gap-2 rounded-panel border bg-surface px-4 py-3.5 sm:px-5"
        :class="[w.hasUnreviewedEdition ? 'border-tone-wait-fg/40' : 'border-line', w.isActive ? '' : 'opacity-60']"
        :data-legal-row="w.docCode"
      >
        <div class="flex flex-wrap items-start gap-x-3 gap-y-1.5">
          <div class="min-w-0 flex-1 basis-64">
            <a :href="w.adiletUrl" target="_blank" rel="noopener" class="inline-flex items-start gap-1 font-medium text-ink hover:underline">
              <span class="text-pretty">{{ w.title }}</span>
              <PhArrowSquareOut :size="14" class="mt-1 shrink-0 text-muted" aria-hidden="true" />
            </a>
            <div class="mt-0.5 text-xs text-muted">
              <span class="font-mono">{{ w.docCode }}</span><template v-if="w.note"> · {{ w.note }}</template>
            </div>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <ZTag v-if="w.hasUnreviewedEdition" tone="wait" data-legal-new>{{ t(`${P}.newEdition`) }}</ZTag>
            <ZTag v-if="w.lastError" tone="danger" :title="w.lastError">{{ t(`${P}.error`) }}</ZTag>
            <ZTag v-if="!w.isActive" tone="neutral">{{ t(`${P}.off`) }}</ZTag>
          </div>
        </div>

        <dl class="m-0 grid grid-cols-1 gap-x-6 gap-y-0.5 text-sm sm:grid-cols-3">
          <div><dt class="inline text-muted">{{ t(`${P}.edition`) }}: </dt><dd class="inline m-0 tabular-nums">{{ w.editionDate ? ruDate(w.editionDate) : w.baselined && !w.lastError ? t(`${P}.noAmendments`) : '—' }}</dd></div>
          <div>
            <dt class="inline text-muted">{{ t(`${P}.reviewedEdition`) }}: </dt>
            <dd class="inline m-0 tabular-nums">{{ ruDate(w.reviewedEditionDate) }}<template v-if="w.reviewedBy"> · {{ w.reviewedBy }}</template></dd>
          </div>
          <div><dt class="inline text-muted">{{ t(`${P}.checked`) }}: </dt><dd class="inline m-0 tabular-nums">{{ ruDate(w.checkedAtUtc) }}</dd></div>
        </dl>
        <p v-if="w.lastError" class="m-0 text-xs text-tone-danger-fg">{{ w.lastError }}</p>

        <div v-if="w.hasUnreviewedEdition" class="flex flex-col gap-2" data-legal-changes>
          <p class="m-0 text-sm font-medium text-ink">{{ t(`${P}.whatChanged`) }}</p>
          <ul v-if="w.changeNotes.length" class="m-0 flex flex-col gap-1 pl-5 text-sm text-ink">
            <li v-for="(n, i) in w.changeNotes" :key="i" class="text-pretty">{{ n }}</li>
          </ul>
          <p v-else class="m-0 text-sm text-muted">{{ t(`${P}.noNotes`) }}</p>
          <p class="m-0 text-xs text-muted">{{ t(`${P}.dateHint`) }}</p>
        </div>

        <div class="flex flex-wrap gap-2">
          <ZButton
            v-if="w.hasUnreviewedEdition"
            variant="primary"
            size="sm"
            :loading="busy === `rev-${w.id}`"
            class="max-sm:h-11"
            data-legal-reviewed
            @click="reviewed(w)"
          >
            <template #icon><PhCheck :size="14" aria-hidden="true" /></template>
            {{ t(`${P}.markReviewed`) }}
          </ZButton>
          <template v-if="isAdmin">
            <ZButton size="sm" :loading="busy === `chk-${w.id}`" class="max-sm:h-11" @click="checkOne(w)">{{ t(`${P}.checkOne`) }}</ZButton>
            <ZButton size="sm" :loading="busy === `act-${w.id}`" class="max-sm:h-11" @click="toggle(w)">
              {{ t(w.isActive ? `${P}.disable` : `${P}.enable`) }}
            </ZButton>
            <ZButton size="sm" variant="danger-ghost" :loading="busy === `del-${w.id}`" class="max-sm:h-11" :aria-label="t(`${P}.remove`)" @click="remove(w)">
              <template #icon><PhTrash :size="14" aria-hidden="true" /></template>
            </ZButton>
          </template>
        </div>
      </li>
    </ul>

    <form
      v-if="isAdmin"
      class="flex flex-col gap-3 rounded-panel border border-line bg-surface px-4 py-3.5 sm:flex-row sm:items-end sm:px-5"
      data-legal-add
      @submit.prevent="codeValid && add()"
    >
      <label class="flex min-w-0 flex-1 flex-col gap-1 text-sm">
        <span class="text-muted">{{ t(`${P}.addCode`) }}</span>
        <ZInput v-model:value="code" mono :placeholder="t(`${P}.addCodePlaceholder`)" />
      </label>
      <label class="flex min-w-0 flex-1 flex-col gap-1 text-sm">
        <span class="text-muted">{{ t(`${P}.addNote`) }}</span>
        <ZInput v-model:value="note" :maxlength="500" :placeholder="t(`${P}.addNotePlaceholder`)" />
      </label>
      <ZButton html-type="submit" :disabled="!codeValid" :loading="busy === 'add'" class="max-sm:h-11">
        <template #icon><PhPlus :size="14" aria-hidden="true" /></template>
        {{ t(`${P}.add`) }}
      </ZButton>
    </form>
  </div>
</template>
