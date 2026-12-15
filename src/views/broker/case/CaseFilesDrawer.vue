<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { PhBookmarkSimple, PhDownloadSimple, PhFile, PhScissors } from '@phosphor-icons/vue'
import FileSplitModal from '@/components/fileSplit/FileSplitModal.vue'
import { isPdfName, type SplitPartBody } from '@/components/fileSplit/fileSplit'
import { DOC_CHECKLIST } from '@/views/client/docKinds'
import { BORDER_SCAN_KINDS } from './borderKinds'
import type { CasePerms } from './casePermissions'
import type { CaseActions } from './useCaseActions'
import ZDrawer from '@/components/z/ZDrawer.vue'
import { import40Api, type Import40FileDto } from '@/api/import40'
import { saveBlob } from '@/ui/download'
import { formatFileSize, formatStamp } from '@/views/broker/packages/packages'
import { groupFiles, roleLabel, sectionLabelKey } from './caseFormat'
import { clientRegistryApi, type RegistryCategory, type RegistryFields } from '@/api/clientRegistry'
import { message } from '@/ui/message'
import RegistryDocModal from '@/views/clientRegistry/RegistryDocModal.vue'
import { emptyFields } from '@/views/clientRegistry/registry'
import FileTranslateButton from '@/views/preBorder/FileTranslateButton.vue'
import { canTranslate, injectCaseTranslations } from '@/views/preBorder/translate'

// «Все файлы» заявки по разделам: имя, размер, кто загрузил, когда; скачивание каждого.
const props = defineProps<{ open: boolean; caseId: string; files: Import40FileDto[]; perms?: CasePerms; actions?: CaseActions }>()
const emit = defineEmits<{ 'update:open': [open: boolean] }>()
const { t } = useI18n()

const groups = computed(() => groupFiles(props.files))
const who = (f: Import40FileDto) =>
  f.uploadedByStaffName ? t('import40Case.uploadedByStaff', { name: f.uploadedByStaffName }) : roleLabel(f.uploadedByBusinessRole, t)

const downloading = ref<string | null>(null)
const download = async (f: Import40FileDto) => {
  if (downloading.value) return
  downloading.value = f.id
  try {
    saveBlob(await import40Api.downloadFile(props.caseId, f.id), f.originalFileName)
  } catch {
    // тост показал перехватчик
  } finally {
    downloading.value = null
  }
}
// «Сохранить в реестр клиента» (волна 17.10): копия файла заявки становится документом реестра клиента
// (контракт, сертификат, разрешение…) — со сроком и напоминаниями; в следующей заявке клиент выберет его из реестра.
// Только документы клиента (раздел documents): служебные файлы AQNIET (счёт СВХ, закрытая ДТ, чек) — нет.
const CATEGORY_BY_KIND: Record<string, RegistryCategory> = {
  contract: 'supplyContract', conformity: 'certificate', origin: 'certificate', permit: 'permit',
}
const saveOpen = ref(false)
const saveFile = ref<Import40FileDto | null>(null)
const saveInitial = ref<RegistryFields | null>(null)
const openSave = (f: Import40FileDto) => {
  saveFile.value = f
  saveInitial.value = emptyFields(CATEGORY_BY_KIND[f.docKind ?? ''] ?? 'other')
  saveOpen.value = true
}
const saveToRegistry = async (fields: RegistryFields) => {
  const f = saveFile.value
  if (!f) return
  await clientRegistryApi.saveCaseFile(props.caseId, f.id, fields)
  message.success(t('clientRegistry.toRegistry.saved'))
}

// «Разделить на документы» (15.12.2026): общий PDF — документы клиента, «Пакет для ДТ» (загружен через «Из документов») и сканы
// с границы. Права — как на сервере: документы и пакет — админ, декларант, РОП; сканы — те, кто их грузит.
const canSplit = (f: Import40FileDto) => {
  const p = props.perms
  if (!p || !props.actions || f.splitFromFileId || !isPdfName(f.originalFileName)) return false
  if (p.isAdmin) return ['documents', 'extraction-batch', 'border-scans'].includes(f.section)
  if (f.section === 'documents' || f.section === 'extraction-batch') return p.canManageDeclarations
  return f.section === 'border-scans' && p.canBorderScans
}
const splitOpen = ref(false)
const splitTarget = ref<Import40FileDto | null>(null)
const openSplit = (f: Import40FileDto) => {
  splitTarget.value = f
  splitOpen.value = true
}
const splitKinds = computed(() => splitTarget.value?.section === 'border-scans'
  ? BORDER_SCAN_KINDS.map((k) => ({ value: k, label: t(`broker.case.border.scanKind.${k}`) }))
  : [...DOC_CHECKLIST.map((d) => d.key), 'other'].map((k) => ({ value: k, label: t(`client.docKind.${k}.name`) })))
const splitLoadPdf = () => import40Api.downloadFile(props.caseId, splitTarget.value!.id)
const splitPropose = () => import40Api.splitProposal(props.caseId, splitTarget.value!.id)
const splitApply = async (parts: SplitPartBody[]) => {
  const ok = await props.actions!.mutate(`file-split:${splitTarget.value!.id}`,
    () => import40Api.splitFile(props.caseId, splitTarget.value!.id, parts))
  if (ok) message.success(t('fileSplit.done', { n: parts.length }))
  return ok
}

const translations = injectCaseTranslations()
const iconBtn = 'inline-flex size-[30px] shrink-0 cursor-pointer items-center justify-center rounded-field border-0 bg-transparent p-0 text-ink-3 outline-hidden hover:bg-sunken hover:text-ink focus-visible:shadow-focus disabled:cursor-not-allowed disabled:opacity-45 max-sm:size-11'
</script>

<template>
  <ZDrawer :open="open" :width="460" :title="t('broker.case.files.drawerTitle')" data-case-files-drawer @update:open="emit('update:open', $event)">
    <div class="flex flex-col gap-5">
      <section v-for="g in groups" :key="g.key" :aria-labelledby="`case-files-${g.key}`" :data-files-section="g.key">
        <h3 :id="`case-files-${g.key}`" class="m-0 mb-1 text-sm font-semibold text-ink">
          {{ t(sectionLabelKey(g.key)) }} <span class="font-medium tabular-nums text-muted">{{ g.files.length }}</span>
        </h3>
        <p v-if="!g.files.length" class="m-0 border-t border-line py-2.5 text-sm text-muted">{{ t('broker.case.files.sectionEmpty') }}</p>
        <ul v-else class="m-0 list-none p-0">
          <li v-for="f in g.files" :key="f.id" class="flex items-center gap-2.5 border-t border-line py-2" data-file-row>
            <PhFile :size="16" class="shrink-0 text-ink-3" aria-hidden="true" />
            <div class="min-w-0 flex-1">
              <div class="truncate text-sm font-medium text-ink" :title="f.originalFileName">{{ f.originalFileName }}</div>
              <div class="text-xs tabular-nums text-muted">{{ [formatFileSize(f.sizeBytes, t), who(f), formatStamp(f.createdAtUtc), f.splitPages ? t('broker.autoTransit.file.splitPart', { pages: f.splitPages }) : ''].filter(Boolean).join(' · ') }}</div>
            </div>
            <button
              type="button"
              :class="iconBtn"
              :disabled="downloading !== null"
              :aria-busy="downloading === f.id || undefined"
              :aria-label="t('broker.case.files.download', { name: f.originalFileName })"
              :title="t('broker.case.files.download', { name: f.originalFileName })"
              data-file-download
              @click="download(f)"
            >
              <PhDownloadSimple :size="16" aria-hidden="true" />
            </button>
            <button
              v-if="canSplit(f)"
              type="button"
              :class="iconBtn"
              :disabled="actions?.busy()"
              :aria-label="`${t('fileSplit.action')}: ${f.originalFileName}`"
              :title="t('fileSplit.action')"
              data-file-split
              @click="openSplit(f)"
            >
              <PhScissors :size="16" aria-hidden="true" />
            </button>
            <FileTranslateButton
              v-if="canTranslate(f)"
              :case-id="caseId"
              :file-id="f.id"
              :file-name="f.originalFileName"
              :translated="translations?.ids.value.has(f.id)"
              variant="icon"
              @translated="translations?.mark($event)"
            />
            <button
              v-if="f.section === 'documents'"
              type="button"
              :class="iconBtn"
              :aria-label="t('clientRegistry.toRegistry.actionFor', { name: f.originalFileName })"
              :title="t('clientRegistry.toRegistry.action')"
              data-file-to-registry
              @click="openSave(f)"
            >
              <PhBookmarkSimple :size="16" aria-hidden="true" />
            </button>
          </li>
        </ul>
      </section>
    </div>
    <FileSplitModal
      v-model:open="splitOpen"
      :file-name="splitTarget?.originalFileName ?? ''"
      :kinds="splitKinds"
      :load-pdf="splitLoadPdf"
      :propose="splitPropose"
      :apply="splitApply"
    />
    <RegistryDocModal v-model:open="saveOpen" mode="fromFile" :initial="saveInitial" :file-name="saveFile?.originalFileName ?? ''" :save="saveToRegistry" />
  </ZDrawer>
</template>
