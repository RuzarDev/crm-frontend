<script setup lang="ts">
import { hsGuessesFromAutoTransit, hsGuessText } from '@/utils/hsGuess'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, toRaw, watch } from 'vue'
import { RouterLink, onBeforeRouteLeave, onBeforeRouteUpdate, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { PhArrowLeft, PhCaretDown, PhCaretRight } from '@phosphor-icons/vue'
import ZAlert from '@/components/z/ZAlert.vue'
import ZButton from '@/components/z/ZButton.vue'
import ZDropdown, { type ZDropdownItem } from '@/components/z/ZDropdown.vue'
import ZEmpty from '@/components/z/ZEmpty.vue'
import ZSkeleton from '@/components/z/ZSkeleton.vue'
import { addParty, getDeclaration, saveDeclaration, blobErrorCode, downloadPartyDoc, partyDocExt, kedenDraftOpenUrl, kedenDraftUrl, kedenHandoff, getCopySource, getTruck, listCopySources, type DeclarationCopySource, type PartyRef, type PartyDocKind, type DeclarationMissing, type FromDocsConflict, type FromDocumentsResult } from '@/api/autoTransit'
import { confirmState, useConfirm } from '@/ui/confirm'
import { saveBlob } from '@/ui/download'
import { message } from '@/ui/message'
import RecordSaveBar from '@/views/broker/transit/record/RecordSaveBar.vue'
import SectionCarriers from '@/views/broker/transit/record/sections/SectionCarriers.vue'
import SectionContainers from '@/views/broker/transit/record/sections/SectionContainers.vue'
import SectionDoc44 from '@/views/broker/transit/record/sections/SectionDoc44.vue'
import SectionGoods from '@/views/broker/transit/record/sections/SectionGoods.vue'
import SectionGuarantees from '@/views/broker/transit/record/sections/SectionGuarantees.vue'
import SectionMisc from '@/views/broker/transit/record/sections/SectionMisc.vue'
import SectionOrganizations from '@/views/broker/transit/record/sections/SectionOrganizations.vue'
import SectionPackaging from '@/views/broker/transit/record/sections/SectionPackaging.vue'
import SectionPreceding from '@/views/broker/transit/record/sections/SectionPreceding.vue'
import SectionSeals from '@/views/broker/transit/record/sections/SectionSeals.vue'
import { provideRecordRefs } from '@/views/broker/transit/record/sections/refs'
import type { SectionKey } from '@/views/broker/transit/record/recordModel'
import { formatNumberIn } from '@/ui/number'
import PlateTag from '../PlateTag.vue'
import CopyTdModal, { type CopyResult } from './CopyTdModal.vue'
import FromDocsModal from './FromDocsModal.vue'
import KedenGoodsModal from './KedenGoodsModal.vue'
import { conflictKey, defaultSelected, documentsMismatch, mergeFromDocuments, pickableFiles, wouldReplaceGoods, type DocCheckRow, type GoodsMode, type PartyClash } from './fromDocs'
import TdNav from './TdNav.vue'
import TdSectionMain from './TdSectionMain.vue'
import FieldChecksPanel from './FieldChecksPanel.vue'
import { checkViews } from './fieldChecks'
import { partsHints } from './partsCheck'
import { groupGoodsByCode, groupPreview } from './goodsGroup'
import TdRepresentative from './TdRepresentative.vue'
import TdSectionVehicles from './TdSectionVehicles.vue'
import { TD_SECTIONS, copyWouldReplace, dataExtras, dataToAuto, dataToDraft, draftToData, distributePlacesByWeight, singleGoodsCurrency, missingLabel, missingSection, missingTarget, parseMissingKey, partyTotalsEmpty, type TdSectionKey, type TotalsRow } from './tdModel'
import { useTd } from './useTd'

// ТД партии «Авто-транзита» — /auto-transit/:id/parties/:partyId/td (очередь 2а, спека 2026-11-17). Разделы — те же,
// что у записи ЖД-транзита (только импорт), «Основное» — своё (без станций и «Пост»), строки реестра нет.
// Шапка: госномер тягача и прицепа, партия, получатель, «Сохранить», «Назад к машине». Черновик (isDraft) помечен,
// «Не заполнено: N» — подсказка от сервера (сохранение не блокирует), клик ведёт к разделу и полю.
// Контейнеры — свёрнутым блоком в конце (у авто обычно не нужны). Уход с несохранённым спрашивает, beforeunload — тоже.
// Очередь 3 (спека 2026-11-25): форма «ПИ / ТД»; вместо ЖД «Транспорт» — «Машины и водитель» (TdSectionVehicles);
// этап 4 (спека 2026-11-26): «Пломбы» (средства идентификации) вернулись, кнопка «Товары для КЕДЕН» (KedenGoodsModal);
// плашка расхождения итогов товаров и партии (totalsCheck, без округления).
// 11.12.2026 (вторая волна): представитель по доверенности — в «Перевозчиках» под перевозчиком (TdRepresentative), у
// перевозчика из Казахстана проверяется длина ИИН/БИН (ошибка под полем и строка «Не заполнено», сохранение не блокирует).
// Этап 3 (спека 2026-11-25-auto-transit-docs): меню «Документы» — опись документов ТД и заготовка акта осмотра (.docx)
// из сохранённой ПИ; при черновике или несохранённых правках пункты выключены с подсказкой «Сначала сохраните ПИ».
// Этап 3б: третий пункт — договор экспедиции из шаблона фирмы; шаблона нет — 409 contract_template_missing, тост с подсказкой.
// 11.12.2026: первым пунктом — «Книга документов (.xlsx)» из книги фирмы; шаблона нет — 409 workbook_template_missing, тост
// отправляет в «Настройки → Авто-транзит».
const { t, te, locale } = useI18n()
const route = useRoute()
const { confirm } = useConfirm()
provideRecordRefs()

const T = 'broker.autoTransit.td'
const PAGE_ROUTE = 'auto-transit-td'
const q = (v: unknown) => (typeof v === 'string' ? v : '')
const truckId = ref(q(route.params.id))
const partyId = ref(q(route.params.partyId))
watch(() => (route.name === PAGE_ROUTE ? [route.params.id, route.params.partyId] as const : null), (v) => {
  if (!v) return
  truckId.value = q(v[0])
  partyId.value = q(v[1])
})

const td = useTd(() => truckId.value, () => partyId.value)
const { draft, auto, response, readOnly, isDraft, missing, loading, notFound, loadError, reloading, saving, saveError, dirty, changed, totals, recoverable } = td
const recoverAt = computed(() => (recoverable.value === null ? '' : new Date(recoverable.value)
  .toLocaleString(locale.value === 'en' ? 'en-GB' : 'ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })))
// Сверка полей (03.12.2026): статусы с учётом текущей формы (изменённое вручную — без статуса).
const checks = computed(() => checkViews(td.checks.value, draft))
const hints = computed(() => td.response.value?.hints ?? [])
// Классификация запчастей (03.12.2026): 8708 у болта, фильтра, клапана… — примечание 2 к разделу XVII, только предупреждение.
const parts = computed(() => partsHints(draft.goods))
// «Сгруппировать по коду» (03.12.2026): строки с одним кодом, страной, валютой и единицей → одна позиция ПИ.
const groupable = computed(() => groupPreview(draft.goods))
const groupGoods = async () => {
  const p = groupable.value
  if (!p.lines) return
  const ok = await confirm({
    title: t(`${T}.group.goodsTitle`),
    content: t(`${T}.group.goodsText`, { lines: p.lines, positions: p.positions }),
    okText: t(`${T}.group.goodsOk`),
    cancelText: t(`${T}.fromDocs.cancel`),
  })
  if (ok) td.groupGoods()
}
/** К полю из сводки сверки: те же разделы и якоря, что у «Не заполнено». */
const goToCheck = (field: string) => {
  if (field.startsWith('doc44.invoice.')) {
    const i = draft.doc44.findIndex((d) => d.docTypeCode?.trim() === '04021')
    return goToMissing({ key: `doc44[${Math.max(i, 0)}].${field.endsWith('.number') ? 'docNumber' : 'docDate'}`, section: 'doc44' })
  }
  if (field.startsWith('organizations.')) {
    const role = field === 'organizations.consignee' ? 'Получатель' : 'Отправитель'
    const i = draft.organizations.findIndex((o) => o.role?.trim() === role)
    return goToMissing({ key: i < 0 ? field : `organizations[${i}].${field === 'organizations.consignee' ? 'bin' : 'name'}`, section: 'organizations' })
  }
  return goToMissing({ key: field, section: 'main' })
}
const sectionDomId = (key: TdSectionKey): string => `sec-${key}`
// Плашка сохранения подписывает разделы ключами broker.transitRecord.sections.* (vehicles там тоже есть).
const changedKeys = computed(() => changed.value as SectionKey[])

// ---- Итоги товаров против партии ----
// Без округления: места — целые; брутто — до 3 знаков (граммы), а если расхождение мельче — до 4 (decimal 18,4); стоимость — до 4.
const DIGITS: Record<TotalsRow['key'], number> = { places: 0, grossKg: 3, value: 4 }
/** Знаков после запятой у числа (не больше 4): 0,0004 кг не показывается как 0. */
const decimals = (n: number): number => Math.min(4, /\.(\d+)/.exec(String(n))?.[1]?.length ?? 0)
const totalsLines = computed(() => totals.value.map((r) => {
  const digits = Math.max(DIGITS[r.key], r.key === 'places' ? 0 : decimals(r.diff))
  const f = (n: number) => formatNumberIn(locale.value, n, digits)
  return {
    key: r.key, label: t(`${T}.totals.${r.key}`), goods: f(r.goods), party: f(r.party), diff: `${r.diff > 0 ? '+' : '−'}${f(Math.abs(r.diff))}`,
    partyMissing: !!r.partyMissing, partyPlaces: r.key === 'places' && !r.partyMissing ? r.party : null,
  }
}))
/** Итоги партии не внесены вовсе — сверять не с чем, плашки нет: при сохранении ПИ карточка партии дополнится итогами из ПИ. */
const totalsPartyEmpty = computed(() => partyTotalsEmpty(response.value?.totalsCheck))
// «Распределить места по весу» (решение владельца 30.11): места партии делятся между товарами по брутто, остальным 0.
const distributePlaces = (total: number) => {
  const plan = distributePlacesByWeight(draft.goods, total)
  if (!plan) return
  draft.goods.forEach((g, i) => { g.packagesCount = plan[i]! })
}

const truckPath = computed(() => `/auto-transit/${encodeURIComponent(truckId.value)}`)
const truck = computed(() => response.value?.truck ?? null)
const party = computed(() => response.value?.party ?? null)
// Получатель в шапке: из карточки партии, а если там пусто — из ПИ (организация с ролью «Получатель»), иначе «не указан» (27.11.2026).
const recipient = computed(() => party.value?.recipientName?.trim()
  || draft.organizations.find((o) => o.role === 'Получатель' && o.name?.trim())?.name?.trim()
  || t('broker.autoTransit.party.noRecipient'))
const busy = computed(() => loading.value || saving.value || reloading.value)

// ---- Сохранение ----
const showSaveBar = computed(() => !readOnly.value && (dirty.value || isDraft.value || saving.value))
const onSave = async () => {
  if (readOnly.value || busy.value) return
  await td.save()
}
const onCancel = () => td.revert()
const saveErrorText = computed(() => (saveError.value ? t(`${T}.error.${saveError.value}`) : ''))
const canReload = computed(() => saveError.value === 'conflict' || saveError.value === 'submitted' || saveError.value === 'archived')

// ---- Общая ПИ на несколько машин (01.12.2026) ----
// Главная: блок «Машины в ПИ» из group (главная первой) — доли машин и сумма; итоги товаров сервер сравнивает уже с суммой.
// Присоединённая (readOnly): своей ПИ/ТД у неё нет — вместо формы плашка со ссылкой на ПИ главной партии. Ответ ТД главную
// не называет, поэтому у формы только для чтения без группы она берётся из карточки машины (party.lead).
const group = computed(() => response.value?.group ?? [])
const groupTotal = computed(() => group.value.reduce(
  (acc, m) => ({ places: acc.places + (m.places || 0), grossKg: acc.grossKg + (m.grossKg || 0), value: acc.value + (m.value || 0) }),
  { places: 0, grossKg: 0, value: 0 },
))
const groupNum = (n: number, d = 0) => formatNumberIn(locale.value, n, d)
const leadRef = ref<PartyRef | null>(null)
let leadSeq = 0
watch(() => [response.value?.party.id ?? null, readOnly.value, group.value.length] as const, async ([pid, ro, n]) => {
  const my = ++leadSeq
  if (!pid || !ro || n > 0) { leadRef.value = null; return }
  try {
    const c = await getTruck(truckId.value, { silent: true })
    if (my === leadSeq) leadRef.value = c.parties.find((p) => p.id === pid)?.lead ?? null
  } catch {
    // Плашки не будет — форма остаётся только для чтения.
    if (my === leadSeq) leadRef.value = null
  }
})
const leadTdPath = computed(() => (leadRef.value
  ? `/auto-transit/${encodeURIComponent(leadRef.value.truckId)}/parties/${encodeURIComponent(leadRef.value.partyId)}/td`
  : ''))

// ---- Только чтение ----
const readOnlyText = computed(() => (party.value?.submitted ? t(`${T}.readOnlySubmitted`) : t(`${T}.readOnly`)))

// ---- «Не заполнено» ----
const MISSING_SHOWN = 12
const missingAll = ref(false)
watch(missing, () => { missingAll.value = false })
const missingItems = computed(() => missing.value.map((m, i) => ({ m, i, text: labelOf(m) })))
const missingVisible = computed(() => (missingAll.value ? missingItems.value : missingItems.value.slice(0, MISSING_SHOWN)))
const missingMore = computed(() => Math.max(0, missingItems.value.length - MISSING_SHOWN))

function fieldName(field: string): string {
  const k = `${T}.missing.goodsField.${field}`
  return te(k) ? t(k) : field
}
function labelOf(m: DeclarationMissing): string {
  const { key, params } = missingLabel(m)
  if (key === 'goodsItem') return t(`${T}.missing.goodsItem`, { n: params.n as number, field: fieldName(String(params.field ?? '')) })
  if (key === 'vehicleItem') {
    const f = `${T}.missing.vehicleField.${String(params.field ?? '')}`
    return t(`${T}.missing.vehicleItem`, { n: params.n as number, field: te(f) ? t(f) : String(params.field ?? '') })
  }
  if (key === 'carrierBin') return t(`${T}.missing.carrierBin`, { n: params.n as number })
  if (key === 'doc44Item') {
    const f = `${T}.missing.doc44Field.${String(params.field ?? '')}`
    return t(`${T}.missing.doc44Item`, { n: params.n as number, field: te(f) ? t(f) : String(params.field ?? '') })
  }
  const k = `${T}.missing.keys.${key}`
  if (te(k)) return t(k)
  // Сервер прислал ключ, которого фронт не знает: раздел и ключ как есть.
  return `${t(`broker.transitRecord.sections.${missingSection(m)}`)}: ${m.key}`
}

const containersOpen = ref(false)
watch(() => draft.containers.length, (n) => { if (n) containersOpen.value = true }, { immediate: true })
// «Валюта документа» пустая, а у товаров одна валюта — подставить (из документов, Excel или вручную, 30.11.2026). Только при
// несохранённых правках: открытие сохранённой ПИ черновик не меняет.
watch(() => draft.goods.map((g) => g.currency ?? '').join('|'), () => {
  if (readOnly.value || !dirty.value || draft.transit.docCurrencyCode) return
  const cur = singleGoodsCurrency(draft.goods)
  if (cur) draft.transit.docCurrencyCode = cur
})

/**
 * Карточка товара с номером index (с 0, как в ключе сервера): свёрнутую разворачиваем её же кнопкой (SectionGoods держит
 * развёрнутость у себя, файлы ЖД-транзита не меняем). Поля ищутся внутри карточки, а не по номеру среди полей раздела:
 * у свёрнутых карточек полей в DOM нет.
 */
async function goodsCard(section: HTMLElement, index: number): Promise<HTMLElement | null> {
  const card = section.querySelectorAll<HTMLElement>('[data-goods-card]')[index]
  if (!card) return null
  const toggle = card.querySelector<HTMLElement>('[data-goods-toggle]')
  if (toggle?.getAttribute('aria-expanded') === 'false') {
    toggle.click()
    await nextTick()
  }
  return card
}

const goToMissing = async (m: DeclarationMissing) => {
  const section = missingSection(m)
  if (section === 'containers') containersOpen.value = true
  await nextTick()
  const el = document.getElementById(sectionDomId(section))
  if (!el) return
  const { field, index } = missingTarget(m)
  const key = parseMissingKey(m.key)
  const card = section === 'goods' && key.head === 'goods' && key.index != null ? await goodsCard(el, key.index) : null
  const target = !field ? null
    : card ? card.querySelector<HTMLElement>(`[data-f="${field}"]`) : el.querySelectorAll<HTMLElement>(`[data-f="${field}"]`)[index]
  // Аудит 30.11: к самому полю (по центру окна), иначе к карточке товара, иначе к разделу; верх — ниже липкой шапки и ленты
  // разделов (scroll-margin), а не под ними.
  const shown = target ?? card ?? el
  shown.style.scrollMarginTop = `${stickyTop(shown)}px`
  shown.scrollIntoView({ behavior: 'smooth', block: shown === el ? 'start' : 'center' })
  const focusable = target?.matches('input,button,textarea,[tabindex]')
    ? target
    : target?.querySelector<HTMLElement>('input,button,textarea,[tabindex]:not([tabindex="-1"])')
  focusable?.focus({ preventScroll: true })
}

/** Сколько сверху закрыто липкими полосами: шапка оболочки (--shell-header-h), на узком экране — ещё лента разделов. */
function stickyTop(el: HTMLElement): number {
  const h = parseFloat(getComputedStyle(el).getPropertyValue('--shell-header-h'))
  const wide = typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 1024px)').matches : true
  const nav = wide ? 0 : document.querySelector<HTMLElement>('[data-td-nav]')?.offsetHeight ?? 0
  return (Number.isFinite(h) ? h : 64) + nav + 16
}

// ---- Защита правок ----
const askLeave = () => confirm({
  title: t('broker.transitRecord.leave.title'),
  content: t('broker.transitRecord.leave.text'),
  okText: t('broker.transitRecord.leave.leave'),
  cancelText: t('broker.transitRecord.leave.stay'),
  danger: true,
})
onBeforeRouteLeave(() => (!dirty.value ? true : askLeave()))
onBeforeRouteUpdate((to) => {
  const same = q(to.params.id) === truckId.value && q(to.params.partyId) === partyId.value
  return same || !dirty.value ? true : askLeave()
})
const onBeforeUnload = (e: BeforeUnloadEvent) => {
  if (!dirty.value && !saving.value) return
  e.preventDefault()
  e.returnValue = ''
}
// Ctrl/⌘+S — «Сохранить» (подсказку показывает общая плашка RecordSaveBar), как в записи транзита: не под открытым окном.
const onKey = (e: KeyboardEvent) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
  if (e.code !== 'KeyS' && e.key.toLowerCase() !== 's') return
  if (!response.value || readOnly.value) return
  const openDialog = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]'
  if (copyOpen.value || fromDocsOpen.value || kedenOpen.value || confirmState.open || document.querySelector(openDialog)) return
  e.preventDefault()
  if (dirty.value || isDraft.value) void onSave()
}
onMounted(() => {
  window.addEventListener('beforeunload', onBeforeUnload)
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  window.removeEventListener('keydown', onKey)
})

// ---- Копия с прошлой ТД (Task 3) ----
// Список — прошлые ТД того же получателя (сервер); кнопка видна, если он не пуст и форма не только для чтения.
const copySources = ref<DeclarationCopySource[]>([])
const copyOpen = ref(false)
let copySeq = 0
const loadCopySources = async () => {
  const my = ++copySeq
  copySources.value = []
  if (!response.value || readOnly.value) return
  try {
    const list = await listCopySources(truckId.value, partyId.value)
    if (my === copySeq) copySources.value = Array.isArray(list) ? list : []
  } catch {
    // Подсказка, а не основное действие: без списка просто нет кнопки.
  }
}
watch(() => [response.value?.party.id ?? null, readOnly.value] as const, ([id], prev) => {
  if (!prev || id !== prev[0] || readOnly.value !== prev[1]) void loadCopySources()
})
const canCopy = computed(() => !readOnly.value && copySources.value.length > 0)
const statusOf = (e: unknown) => (e as { response?: { status?: number } })?.response?.status
const runCopy = async (sourcePartyId: string, withGoods: boolean): Promise<CopyResult> => {
  let data
  try {
    data = (await getCopySource(truckId.value, partyId.value, sourcePartyId)).data
  } catch (e) {
    return statusOf(e) === 404 ? 'notFound' : 'error'
  }
  if (readOnly.value) return 'cancelled'
  if (copyWouldReplace(draft, withGoods)) {
    const ok = await confirm({
      title: t(`${T}.copy.replaceTitle`),
      content: t(`${T}.copy.replaceText`),
      okText: t(`${T}.copy.replaceOk`),
      cancelText: t(`${T}.copy.cancel`),
    })
    if (!ok) return 'cancelled'
  }
  td.applyCopy(data, withGoods, copySources.value.find((s) => s.partyId === sourcePartyId)?.matchedBy)
  message.success(t(`${T}.copy.done`))
  return 'ok'
}

// ---- Опись и акт осмотра (этап 3) ----
// Файл собирает сервер из СОХРАНЁННОЙ ПИ: черновик (ни разу не сохраняли) и несохранённые правки в документ не попадут.
const docsBlocked = computed(() => isDraft.value || dirty.value)

// Черновик ПИ в КЕДЕН (04.12.2026): код передачи → новая вкладка КЕДЕН; расширение «Zircon → КЕДЕН» создаёт черновик
// в кабинете декларанта его сессией, подписывает декларант. Уходит сохранённая ПИ — несохранённые правки не попадут.
const kedenMark = computed(() => response.value?.kedenDraft ?? null)
const kedenMarkText = computed(() => {
  const m = kedenMark.value
  if (!m) return ''
  const at = new Date(m.atUtc).toLocaleString(locale.value === 'en' ? 'en-GB' : 'ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  const parts = [t(`${T}.kedenDraft.mark`, { at })]
  if (m.by) parts.push(m.by)
  if (m.failedSteps) parts.push(t(`${T}.kedenDraft.markFailed`, { n: m.failedSteps }))
  parts.push(m.flkCount ? t(`${T}.kedenDraft.markFlk`, { n: m.flkCount }) : t(`${T}.kedenDraft.markFlkOk`))
  return parts.join(' · ')
})
// 18.12.2026: что не заполнилось в черновике и почему (расширение 0.7.0+); замечания запасных шагов — отдельно, мягче.
const kedenErrors = computed(() => (kedenMark.value?.errors ?? []).filter((e) => e && e.error))
// Сканы до нажатия «Черновик в КЕДЕН»: показываем, только когда чего-то не хватает или общий файл ещё размечается.
const kedenScans = computed(() => (readOnly.value ? null : response.value?.kedenScans ?? null))
const kedenScansNote = computed(() => {
  const s = kedenScans.value
  if (!s || (s.cmr && s.invoice && s.packing)) return ''
  const n = (v: number) => (v ? String(v) : t(`${T}.kedenDraft.scanNone`))
  const list = [t(`${T}.kedenDraft.scanCmr`, { n: n(s.cmr) }), t(`${T}.kedenDraft.scanInvoice`, { n: n(s.invoice) }), t(`${T}.kedenDraft.scanPacking`, { n: n(s.packing) })].join(', ')
  return `${t(`${T}.kedenDraft.scans`, { list })} ${t(`${T}.kedenDraft.${s.pending ? 'scansPending' : 'scansMissing'}`)}`
})
// Вторая волна 18.12: какие файлы и страницы уйдут сканами (разметка общего PDF бывает неверной) и какое количество уйдёт
// у товаров с дополнительной единицей (Zircon берёт число из инвойса: штуки это или упаковки — сверяет декларант).
const kedenScanFiles = computed(() => (isDraft.value ? [] : kedenScans.value?.files ?? []).filter((f) => f.detected).map((f) =>
  t(`${T}.kedenDraft.${f.pages ? 'scanFilePages' : 'scanFile'}`, { kind: t(`${T}.kedenDraft.scanKind.${f.kind}`), file: f.fileName, pages: f.pages ?? '' })))
const kedenQuantityNote = computed(() => {
  const list = readOnly.value || isDraft.value ? [] : response.value?.kedenQuantities ?? []
  if (!list.length) return ''
  const items = list.slice(0, 8).map((x) => t(`${T}.kedenDraft.quantityItem`, { n: x.index + 1, q: x.quantity, u: x.unit }).trim())
  return t(`${T}.kedenDraft.quantity`, { list: items.join('; ') + (list.length > 8 ? '…' : ''), hint: t(`${T}.kedenDraft.quantityHint`) })
})
const kedenDraftBusy = ref(false)
// Аудит 09.12.2026: ПИ уже подана или черновик уже создавался — второй черновик в КЕДЕН только после подтверждения.
const piSubmitted = computed(() => !!response.value?.party.piSubmitted)
async function sendToKeden() {
  if (!response.value || kedenDraftBusy.value) return
  if (docsBlocked.value) {
    message.warning(t(`${T}.kedenDraft.saveFirst`))
    return
  }
  if (piSubmitted.value || kedenMark.value) {
    const ok = await confirm({
      title: t(`${T}.kedenDraft.again.title`),
      content: piSubmitted.value
        ? t(`${T}.kedenDraft.again.submitted`, { n: response.value.party.piNumber ?? '' })
        : t(`${T}.kedenDraft.again.exists`),
      okText: t(`${T}.kedenDraft.again.ok`),
      cancelText: t(`${T}.kedenDraft.again.cancel`),
    })
    if (!ok) return
  }
  // Вкладку открываем сразу по нажатию — иначе браузер заблокирует её как всплывающее окно.
  const tab = window.open('about:blank', '_blank')
  kedenDraftBusy.value = true
  try {
    const { code } = await kedenHandoff(response.value.truck.id, response.value.party.id)
    if (tab) tab.location.href = kedenDraftUrl(code)
    else window.location.assign(kedenDraftUrl(code))
    message.info(t(`${T}.kedenDraft.opened`))
  } catch (e) {
    tab?.close()
    // Аудит 09.12.2026: причина по коду сервера, а не всегда «обновите страницу».
    const r = (e as { response?: { status?: number; data?: { code?: string } } })?.response
    const key = r?.status === 403 ? 'forbidden' : r?.data?.code === 'archived' ? 'archived' : r?.data?.code === 'linked_party' ? 'linked' : 'failed'
    message.error(t(`${T}.kedenDraft.${key}`))
  } finally {
    kedenDraftBusy.value = false
  }
}
const DOC_KINDS: { kind: PartyDocKind; label: string }[] = [
  // 11.12.2026: книга документов фирмы (.xlsx) с заполненным «Лист1» — первым пунктом; прежние .docx — ниже.
  { kind: 'workbook', label: 'workbook' },
  { kind: 'inventory', label: 'inventory' },
  { kind: 'inspection-act', label: 'act' },
  // Этап 3б: договор экспедиции из шаблона фирмы (Настройки → Авто-транзит).
  { kind: 'contract', label: 'contract' },
]
const docItems = computed<ZDropdownItem[]>(() => DOC_KINDS.map((d) => ({
  key: d.kind,
  label: t(`${T}.docs.${d.label}`),
  disabled: docsBlocked.value,
  hint: docsBlocked.value ? t(`${T}.docs.saveFirst`) : undefined,
})))
const docBusy = ref(false)
const onDoc = async (key: string) => {
  const kind = DOC_KINDS.find((d) => d.kind === key)?.kind
  if (!kind || docBusy.value) return
  if (docsBlocked.value) {
    message.warning(t(`${T}.docs.saveFirst`))
    return
  }
  docBusy.value = true
  try {
    const { blob, fileName, warnings } = await downloadPartyDoc(truckId.value, partyId.value, kind, `${kind}.${partyDocExt(kind)}`)
    saveBlob(blob, fileName)
    // Книга документов: часть ячеек не заполнена (подпись в шаблоне фирмы не совпала) — говорим, какие.
    if (warnings) message.warning(t(`${T}.docs.workbookWarnings`, { fields: warnings }), 12)
  } catch (e) {
    // 409 перехватчик не показывает (silentStatuses): код — из ответа-Blob. Прочие ошибки — общий тост.
    if (statusOf(e) === 409) {
      const code = await blobErrorCode(e)
      const key = code === 'declaration_not_saved' ? 'notSaved' : code === 'contract_template_missing' ? 'templateMissing'
        : code === 'workbook_template_missing' ? 'workbookTemplateMissing' : code === 'workbook_template_broken' ? 'workbookTemplateBroken' : 'failed'
      message.error(t(`${T}.docs.${key}`))
    }
  } finally {
    docBusy.value = false
  }
}

// ---- «Товары для КЕДЕН» (этап 4, спека 2026-11-26) ----
// Таблица строится из СОХРАНЁННОЙ ТД (response.data), не из формы: несохранённые правки и черновик в неё не попадают,
// окно об этом предупреждает.
const kedenOpen = ref(false)
const kedenSource = computed(() => dataToDraft(response.value?.data))
const kedenStale = computed(() => isDraft.value || dirty.value)

// ---- «Заполнить из документов» (очередь 3, спека 5.2–5.3) ----
// Окно: выбор файлов → ответ сервера → «Подставить в форму». После — плашки «Проверьте» (расхождения между документами
// и предупреждения разбора) и «Документы не сходятся» (места, брутто, госномер по CMR, инвойсу, упаковочному).
// Ничего не сохраняется до «Сохранить»; плашки живут до ухода со страницы или «Скрыть».
// shallowRef: строки хранятся как есть, без реактивной обёртки (их потом копирует structuredClone).
const autoGrouped = shallowRef<{ lines: typeof draft.goods; from: number; to: number; conflicts: FromDocsConflict[] } | null>(null)
/** Единственная позиция с итогами «Основного» (стоимость, брутто, места), если они заданы; иначе null — менять нечего. */
const singleFromTotals = (goods: typeof draft.goods, transit: typeof draft.transit): typeof draft.goods | null => {
  if (goods.length !== 1) return null
  const tr = transit as unknown as Record<string, unknown>
  const pos = (v: unknown): number | null => (typeof v === 'number' && v > 0 ? v : null)
  const g = goods[0]!
  const next = {
    ...(JSON.parse(JSON.stringify(toRaw(g))) as typeof g),
    customsValue: pos(tr.totalValue) ?? g.customsValue, grossWeightKg: pos(tr.grossWeightKg) ?? g.grossWeightKg,
    packagesCount: pos(tr.cargoPlacesCount) ?? g.packagesCount,
  }
  return next.customsValue === g.customsValue && next.grossWeightKg === g.grossWeightKg && next.packagesCount === g.packagesCount ? null : [next]
}
const ungroupGoods = () => {
  const g = autoGrouped.value
  if (!g) return
  td.setGoods(g.lines)
  // Расхождения по строкам снова к месту.
  if (g.conflicts.length && fromDocsReport.value) fromDocsReport.value = { ...fromDocsReport.value, conflicts: [...fromDocsReport.value.conflicts, ...g.conflicts] }
  autoGrouped.value = null
}
watch(() => [truckId.value, partyId.value, response.value?.version] as const, () => { autoGrouped.value = null })
const fromDocsOpen = ref(false)
// Авто-распознавание (09.12.2026): ПИ ещё не сохраняли, товаров в форме нет, у машины есть распознаваемые файлы — окно
// открывается само и распознаёт без кнопок. Один раз на партию за сеанс браузера (обновление страницы не тратит повторно);
// есть несохранённая локальная правка — не мешаем, человек решает сам.
const fromDocsAuto = ref(false)
const AUTO_DOCS_KEY = 'zircon.autoTransit.autoDocs.'
const autoDocsSeen = (id: string): boolean => { try { return sessionStorage.getItem(AUTO_DOCS_KEY + id) === '1' } catch { return true } }
const autoDocsMark = (id: string) => { try { sessionStorage.setItem(AUTO_DOCS_KEY + id, '1') } catch { /* хранилище недоступно */ } }
watch(() => [loading.value, response.value?.party.id] as const, async ([busy, id]) => {
  if (busy || !id || id !== partyId.value) return
  if (!isDraft.value || readOnly.value || recoverable.value !== null || draft.goods.length || fromDocsOpen.value || autoDocsSeen(id)) return
  autoDocsMark(id)
  try {
    const card = await getTruck(truckId.value, { silent: true })
    const own = pickableFiles(card.files, id)
    const all = [...own, ...(response.value?.groupFiles ?? []).filter((f) => !f.returned && !own.some((x) => x.id === f.id))]
    if (!defaultSelected(all).length || id !== partyId.value || fromDocsOpen.value || dirty.value) return
    fromDocsAuto.value = true
    fromDocsOpen.value = true
  } catch { /* карточка не прочиталась — остаётся кнопка «Заполнить из документов» */ }
}, { immediate: true })
watch(fromDocsOpen, (v) => { if (!v) fromDocsAuto.value = false })
interface FromDocsReport { conflicts: FromDocsConflict[]; warnings: string[]; mismatch: DocCheckRow[] }
const fromDocsReport = ref<FromDocsReport | null>(null)
watch(() => [truckId.value, partyId.value] as const, () => { fromDocsReport.value = null })
const applyFromDocs = async (r: FromDocumentsResult, mode: GoodsMode): Promise<boolean> => {
  if (readOnly.value) return false
  if (wouldReplaceGoods(draft, r.data, mode)) {
    const ok = await confirm({
      title: t(`${T}.fromDocs.replaceTitle`),
      content: t(`${T}.fromDocs.replaceText`, { n: draft.goods.length }),
      okText: t(`${T}.fromDocs.replaceOk`),
      cancelText: t(`${T}.fromDocs.cancel`),
      danger: true,
    })
    if (!ok) return false
  }
  const mixed = mode === 'add' && draft.goods.length > 0
  const clashes = td.applyFromDocuments(r.data, mode)
  // Товары с одним кодом — одной позицией, как декларанты подают ТД (10.12.2026, решение владельца): в 89 % поданных ТД код
  // встречается один раз. В остальных строки оставляют раздельно — поэтому рядом кнопка «Вернуть по строкам». К своим
  // товарам формы («добавить») группировка не применяется.
  autoGrouped.value = null
  if (!mixed && groupPreview(draft.goods).lines) {
    const lines = JSON.parse(JSON.stringify(toRaw(draft.goods))) as typeof draft.goods
    td.groupGoods()
    // Осталась одна позиция — её стоимость, брутто и места равны итогам документа (сумма прочитанных строк бывает неполной).
    const one = singleFromTotals(draft.goods, draft.transit)
    if (one) td.setGoods(one)
    autoGrouped.value = { lines, from: lines.length, to: draft.goods.length, conflicts: (r.conflicts ?? []).filter((c) => c.field.startsWith('goods[')) }
  }
  td.checks.value = r.checks ?? []
  // Догадки кода Zircon AI у товаров без кода (27.11.2026) — первой строкой замечаний, в графу не подставляются.
  const guess = hsGuessText(hsGuessesFromAutoTransit(r), t)
  const report: FromDocsReport = {
    // После группировки расхождения по строкам товаров ссылаются на строки, которых уже нет, — не показываем.
    conflicts: (r.conflicts ?? []).filter((c) => !autoGrouped.value || !c.field.startsWith('goods[')),
    warnings: [...(guess ? [guess] : []), ...clashes.map(partyClashText), ...(r.warnings ?? [])],
    mismatch: documentsMismatch(r.documentsCheck),
  }
  fromDocsReport.value = report.conflicts.length || report.warnings.length || report.mismatch.length ? report : null
  message.success(t(`${T}.fromDocs.done`))
  return true
}
// Несколько накладных в машине (10.12.2026): первая поставка — в эту ПИ (не сохраняется, как обычно), на каждую следующую
// создаётся партия, её ПИ собирается из черновика партии и данных своей накладной и сохраняется. Файлы остаются общими.
const splitShipments = async (r: FromDocumentsResult): Promise<boolean> => {
  const list = r.shipments ?? []
  if (readOnly.value || list.length < 2) return false
  if (!(await applyFromDocs(list[0]!.result, draft.goods.length ? 'replace' : 'add'))) return false
  let created = 0
  try {
    for (const s of list.slice(1)) {
      const card = await addParty(truckId.value, {})
      const fresh = [...card.parties].sort((a, b) => b.number - a.number)[0]
      if (!fresh) throw new Error('party')
      const resp = await getDeclaration(truckId.value, fresh.id)
      const merged = mergeFromDocuments(dataToDraft(resp.data), dataToAuto(resp.data), s.result.data, 'add')
      // Как в открытой ПИ: товары с одним кодом — одной позицией; число позиций — по списку.
      merged.draft.goods = groupGoodsByCode(merged.draft.goods)
      if (merged.draft.goods.length) (merged.draft.transit as unknown as Record<string, unknown>).goodsQuantity = merged.draft.goods.length
      merged.draft.goods = singleFromTotals(merged.draft.goods, merged.draft.transit) ?? merged.draft.goods
      await saveDeclaration(truckId.value, fresh.id, { version: resp.version, data: draftToData(merged.draft, dataExtras(resp.data), merged.auto) })
      created++
    }
  } catch {
    message.error(t(`${T}.fromDocs.shipments.failed`, { n: created }))
    return created > 0
  }
  message.success(t(`${T}.fromDocs.shipments.done`, { n: created, cmr: list[0]!.cmrNumber }))
  return true
}
// Сторона документа — другая организация, чем в форме (аудит 30.11): форма не тронута, декларант решает сам.
const PARTY_ROLE_KEY: Record<string, string> = { 'Получатель': 'consignee', 'Отправитель': 'consignor', 'Декларант': 'declarant' }
const partyClashText = (c: PartyClash): string => {
  const rk = PARTY_ROLE_KEY[c.role]
  const role = rk ? t(`${T}.fromDocs.fields.organizations_${rk}`) : c.role
  const who = [c.name, c.bin ? t(`${T}.fromDocs.partyClashBin`, { bin: c.bin }) : ''].filter(Boolean).join(', ') || '—'
  return t(`${T}.fromDocs.partyClash`, { role, who })
}
const conflictLabel = (field: string): string => {
  const c = conflictKey(field)
  if (c.key === 'goodsItem') return t(`${T}.missing.goodsItem`, { n: c.n, field: fieldName(c.field ?? '') })
  const k = `${T}.fromDocs.fields.${c.key}`
  return te(k) ? t(k) : field
}
const conflictValues = (c: FromDocsConflict): string => c.values
  .map((v) => [v.value?.trim() || '—', v.source?.trim() ? t(`${T}.fromDocs.from`, { source: v.source.trim() }) : ''].filter(Boolean).join(' '))
  .join(' · ')
const docSlotText = (row: DocCheckRow): string => (['cmr', 'invoice', 'packing'] as const)
  .filter((s) => row[s] != null && row[s] !== '')
  .map((s) => {
    const v = row[s]!
    const shown = typeof v === 'number' ? formatNumberIn(locale.value, v, row.key === 'places' ? 0 : Math.min(4, /\.(\d+)/.exec(String(v))?.[1]?.length ?? 0)) : v
    return `${t(`${T}.fromDocs.slot.${s}`)} ${shown}`
  })
  .join(' · ')

const backClass = 'inline-flex min-h-9 items-center gap-1.5 rounded-row text-[13px] font-medium text-ink-2 no-underline outline-hidden hover:text-ink focus-visible:shadow-focus max-sm:min-h-11'
</script>

<template>
  <div class="flex min-w-0 flex-col gap-[18px]" data-td-page>
    <div v-if="loading" class="flex flex-col gap-[18px]" aria-busy="true" data-td-skeleton>
      <div class="flex flex-col gap-2.5">
        <ZSkeleton width="140px" height="13px" />
        <ZSkeleton width="min(320px, 80%)" height="28px" />
      </div>
      <ZSkeleton height="180px" />
      <ZSkeleton height="240px" />
    </div>

    <div v-else-if="notFound" class="rounded-panel border border-dashed border-line-strong" data-td-not-found>
      <ZEmpty :title="t(`${T}.notFound`)" :hint="t(`${T}.notFoundHint`)">
        <template #action>
          <RouterLink
            :to="truckPath"
            class="inline-flex h-10 items-center rounded-row bg-navy px-4 text-sm font-semibold text-white no-underline outline-hidden hover:bg-navy-hover focus-visible:shadow-focus max-sm:h-11"
          >{{ t(`${T}.back`) }}</RouterLink>
        </template>
      </ZEmpty>
    </div>

    <div v-else-if="loadError" class="flex flex-wrap items-center gap-3 rounded-panel border border-line bg-surface px-5 py-4" data-td-error>
      <p class="m-0 min-w-0 flex-1 text-base text-ink-2">{{ t(`${T}.loadError`) }}</p>
      <ZButton size="sm" class="max-sm:h-11" data-td-retry @click="td.load()">{{ t(`${T}.retry`) }}</ZButton>
    </div>

    <div v-else-if="response && leadRef" class="flex min-w-0 flex-col gap-[18px]" data-td-attached>
      <RouterLink :to="truckPath" :class="backClass" class="self-start" data-td-back>
        <PhArrowLeft :size="14" aria-hidden="true" />{{ t(`${T}.back`) }}
      </RouterLink>
      <div class="flex min-w-0 flex-col gap-1.5">
        <h1 class="m-0 text-[22px] leading-7 font-semibold text-ink">{{ t(`${T}.title`) }}</h1>
        <p class="m-0 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-ink-2">
          <PlateTag v-if="truck?.plate" :plate="truck.plate" />
          <span class="min-w-0 [overflow-wrap:anywhere]">{{ t(`${T}.party`, { n: party?.number ?? '' }) }} · {{ recipient }}</span>
        </p>
      </div>
      <ZAlert type="info" show-icon :message="t(`${T}.group.attachedTitle`)">
        {{ t(`${T}.group.attachedText`, { plate: leadRef.plate, n: leadRef.partyNumber }) }}
        <template #action>
          <RouterLink
            :to="leadTdPath"
            class="inline-flex h-8 items-center rounded-row bg-navy px-3 text-[13px] font-semibold whitespace-nowrap text-white no-underline outline-hidden hover:bg-navy-hover focus-visible:shadow-focus max-sm:h-11"
            data-td-lead-link
          >{{ t(`${T}.group.openLead`) }}</RouterLink>
        </template>
      </ZAlert>
    </div>

    <template v-else-if="response">
      <header class="flex min-w-0 flex-col gap-2" data-td-header>
        <RouterLink :to="truckPath" :class="backClass" class="self-start" data-td-back>
          <PhArrowLeft :size="14" aria-hidden="true" />{{ t(`${T}.back`) }}
        </RouterLink>
        <div class="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-3">
          <div class="flex min-w-0 flex-1 basis-64 flex-col gap-1.5">
            <h1 class="m-0 text-[22px] leading-7 font-semibold text-ink">{{ t(`${T}.title`) }}</h1>
            <p class="m-0 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-ink-2">
              <PlateTag v-if="truck?.plate" :plate="truck.plate" />
              <PlateTag v-if="truck?.trailerPlate" :plate="truck.trailerPlate" />
              <span class="min-w-0 [overflow-wrap:anywhere]">
                {{ t(`${T}.party`, { n: party?.number ?? '' }) }} · {{ recipient }}
              </span>
            </p>
          </div>
          <ZDropdown :items="docItems" @select="onDoc">
            <ZButton :loading="docBusy" :disabled="loading" class="max-sm:h-11 max-sm:w-full" data-td-docs>
              {{ t(`${T}.docs.button`) }}<PhCaretDown :size="14" aria-hidden="true" />
            </ZButton>
          </ZDropdown>
          <ZButton :disabled="busy" class="max-sm:h-11 max-sm:w-full" data-td-keden @click="kedenOpen = true">{{ t(`${T}.kedenGoods.button`) }}</ZButton>
          <ZButton
            v-if="!readOnly"
            :loading="kedenDraftBusy"
            :disabled="busy"
            class="max-sm:h-11 max-sm:w-full"
            :title="t(`${T}.kedenDraft.hint`)"
            data-td-keden-draft
            @click="sendToKeden"
          >{{ t(`${T}.kedenDraft.button`) }}</ZButton>
          <ZButton
            v-if="!readOnly"
            :disabled="busy"
            class="max-sm:h-11 max-sm:w-full"
            data-td-from-docs
            @click="fromDocsOpen = true"
          >{{ t(`${T}.fromDocs.button`) }}</ZButton>
          <ZButton
            v-if="canCopy"
            :disabled="busy"
            class="max-sm:h-11 max-sm:w-full"
            data-td-copy
            @click="copyOpen = true"
          >{{ t(`${T}.copy.button`) }}</ZButton>
          <ZButton
            v-if="!readOnly"
            variant="primary"
            :loading="saving"
            :disabled="busy"
            :class="['max-sm:h-11 max-sm:w-full', showSaveBar && 'max-sm:hidden']"
            data-td-save
            @click="onSave"
          >{{ t(`${T}.save`) }}</ZButton>
        </div>
      </header>

      <ZAlert v-if="isDraft" type="info" show-icon data-td-draft>{{ t(`${T}.draft`) }}</ZAlert>
      <ZAlert v-if="kedenMark" :type="kedenMark.flkCount || kedenMark.failedSteps ? 'warning' : 'success'" show-icon data-td-keden-mark>
        <span>{{ kedenMarkText }}</span>
        <a :href="kedenDraftOpenUrl(kedenMark.kedenId)" target="_blank" rel="noopener" class="ml-2 font-semibold underline">{{ t(`${T}.kedenDraft.markOpen`) }}</a>
        <ul v-if="kedenErrors.length" class="m-0 mt-2 flex list-none flex-col gap-1 p-0 text-sm" data-td-keden-errors>
          <li v-for="(e, i) in kedenErrors" :key="i" class="break-words">
            <span class="font-semibold">{{ e.partial ? t(`${T}.kedenDraft.errorsPartial`) : t(`${T}.kedenDraft.errorsTitle`) }}: {{ e.title || e.id }}</span>
            — {{ e.error }}
          </li>
        </ul>
      </ZAlert>
      <ZAlert v-if="kedenScansNote && !isDraft" type="info" show-icon data-td-keden-scans>{{ kedenScansNote }}</ZAlert>
      <ZAlert v-if="kedenScanFiles.length" type="info" show-icon data-td-keden-scan-files>
        <span>{{ t(`${T}.kedenDraft.scanDetected`) }}</span>
        <ul class="m-0 mt-1 flex list-none flex-col gap-0.5 p-0 text-sm">
          <li v-for="(line, i) in kedenScanFiles" :key="i" class="break-words">{{ line }}</li>
        </ul>
      </ZAlert>
      <ZAlert v-if="kedenQuantityNote" type="warning" show-icon data-td-keden-quantity>{{ kedenQuantityNote }}</ZAlert>
      <ZAlert v-if="piSubmitted && !readOnly" type="warning" show-icon data-td-pi-submitted>
        {{ t(`${T}.piSubmittedNote`, { n: party?.piNumber ?? '' }) }}
      </ZAlert>
      <ZAlert v-if="recoverable !== null && !readOnly" type="warning" show-icon data-td-recover>
        {{ t(`${T}.recover.text`, { at: recoverAt }) }}
        <template #action>
          <span class="flex flex-wrap gap-2">
            <ZButton size="sm" variant="primary" class="max-sm:h-11" data-td-recover-restore @click="td.restoreLocal()">{{ t(`${T}.recover.restore`) }}</ZButton>
            <ZButton size="sm" class="max-sm:h-11" data-td-recover-discard @click="td.discardLocal()">{{ t(`${T}.recover.discard`) }}</ZButton>
          </span>
        </template>
      </ZAlert>
      <ZAlert v-if="readOnly" type="info" show-icon data-td-readonly>{{ readOnlyText }}</ZAlert>
      <ZAlert v-if="saveError" type="error" show-icon :message="t(`${T}.notSaved`)" data-td-save-error>
        {{ saveErrorText }}
        <template v-if="canReload" #action>
          <ZButton size="sm" class="max-sm:h-11" :loading="reloading" data-td-reload @click="td.reload()">{{ t(`${T}.reload`) }}</ZButton>
        </template>
      </ZAlert>

      <section
        v-if="totalsLines.length && !totalsPartyEmpty"
        role="alert"
        class="flex min-w-0 flex-col gap-2 rounded-panel border border-tone-danger-fg bg-tone-danger-bg px-4 py-3 text-tone-danger-fg"
        aria-labelledby="td-totals-title"
        data-td-totals
      >
        <h2 id="td-totals-title" class="m-0 text-base leading-6 font-semibold">{{ t(`${T}.totals.title`) }}</h2>
        <ul role="list" class="m-0 flex min-w-0 list-none flex-col gap-1 p-0 text-sm">
          <li v-for="l in totalsLines" :key="l.key" class="min-w-0 [overflow-wrap:anywhere]" :data-td-totals-row="l.key">
            <span class="font-semibold">{{ l.label }}:</span>{{ ' ' }}
            <span v-if="l.partyMissing">{{ t(`${T}.totals.linePartyMissing`, { goods: l.goods }) }}</span>
            <template v-else>
              {{ t(`${T}.totals.line`, { goods: l.goods, party: l.party }) }}
              <span class="font-semibold tabular-nums">({{ l.diff }})</span>
            </template>
            <ZButton
              v-if="!readOnly && l.partyPlaces && Number.isInteger(l.partyPlaces) && l.partyPlaces > 0"
              size="sm"
              class="ml-2 max-sm:mt-1 max-sm:ml-0 max-sm:h-11 max-sm:w-full"
              data-td-distribute-places
              @click="distributePlaces(l.partyPlaces)"
            >{{ t(`${T}.totals.distribute`, { n: l.partyPlaces }) }}</ZButton>
          </li>
        </ul>
        <p class="m-0 text-xs">{{ t(`${T}.totals.hint`) }}</p>
      </section>

      <section
        v-if="group.length"
        class="flex min-w-0 flex-col gap-2 rounded-panel border border-line bg-surface px-4 py-3"
        aria-labelledby="td-group-title"
        data-td-group
      >
        <h2 id="td-group-title" class="m-0 text-sm leading-5 font-semibold text-ink">{{ t(`${T}.group.title`, { n: group.length }) }}</h2>
        <ul role="list" class="m-0 flex min-w-0 list-none flex-col gap-1.5 p-0">
          <li
            v-for="(m, i) in group"
            :key="m.partyId"
            class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink"
            :data-td-group-member="m.partyId"
          >
            <RouterLink
              :to="`/auto-transit/${encodeURIComponent(m.truckId)}`"
              class="rounded-row no-underline outline-hidden focus-visible:shadow-focus"
              :aria-label="t(`${T}.group.openTruck`, { plate: m.plate })"
            ><PlateTag :plate="m.plate" /></RouterLink>
            <span class="text-xs text-muted">{{ t(`${T}.party`, { n: m.partyNumber }) }}<template v-if="i === 0"> · {{ t(`${T}.group.lead`) }}</template></span>
            <span class="tabular-nums">{{ t(`${T}.group.share`, { places: groupNum(m.places), kg: groupNum(m.grossKg, 3), value: groupNum(m.value, 2) }) }}</span>
          </li>
        </ul>
        <p class="m-0 border-t border-line pt-2 text-[13px] font-semibold text-ink tabular-nums" data-td-group-total>
          {{ t(`${T}.group.total`, { places: groupNum(groupTotal.places), kg: groupNum(groupTotal.grossKg, 3), value: groupNum(groupTotal.value, 2) }) }}
        </p>
        <p class="m-0 text-xs text-muted">{{ t(`${T}.group.hint`) }}</p>
      </section>

      <FieldChecksPanel :views="checks" :parts="parts" :hints="hints" @go="goToCheck"
        @go-goods="(i: number) => goToMissing({ key: `goods[${i}].tnvedCode`, section: 'goods' })" />

      <section
        v-if="fromDocsReport?.mismatch.length"
        role="alert"
        class="flex min-w-0 flex-col gap-2 rounded-panel border border-tone-danger-fg bg-tone-danger-bg px-4 py-3 text-tone-danger-fg"
        aria-labelledby="td-doccheck-title"
        data-td-doccheck
      >
        <h2 id="td-doccheck-title" class="m-0 text-base leading-6 font-semibold">{{ t(`${T}.fromDocs.checkTitle`) }}</h2>
        <ul role="list" class="m-0 flex min-w-0 list-none flex-col gap-1 p-0 text-sm">
          <li v-for="r in fromDocsReport.mismatch" :key="r.key" class="min-w-0 [overflow-wrap:anywhere]" :data-td-doccheck-row="r.key">
            <span class="font-semibold">{{ t(`${T}.fromDocs.check.${r.key}`) }}:</span>{{ ' ' }}<span>{{ docSlotText(r) }}</span>
          </li>
        </ul>
        <p class="m-0 text-xs">{{ t(`${T}.fromDocs.checkHint`) }}</p>
      </section>

      <ZAlert v-if="autoGrouped && !readOnly" type="info" show-icon data-td-auto-grouped>
        {{ t(`${T}.group.autoDone`, { from: autoGrouped.from, to: autoGrouped.to }) }}
        <template #action>
          <ZButton size="sm" class="max-sm:h-11" data-td-ungroup @click="ungroupGoods">{{ t(`${T}.group.autoUndo`) }}</ZButton>
        </template>
      </ZAlert>

      <section
        v-if="fromDocsReport && (fromDocsReport.conflicts.length || fromDocsReport.warnings.length)"
        class="flex min-w-0 flex-col gap-2 rounded-panel border border-gold-line bg-gold-soft px-4 py-3"
        aria-labelledby="td-review-title"
        data-td-review
      >
        <div class="flex min-w-0 items-start gap-2">
          <h2 id="td-review-title" class="m-0 min-w-0 flex-1 text-sm leading-5 font-semibold text-gold-ink">{{ t(`${T}.fromDocs.reviewTitle`) }}</h2>
          <ZButton size="sm" variant="ghost" class="shrink-0 max-sm:h-11" data-td-review-hide @click="fromDocsReport = null">{{ t(`${T}.fromDocs.hide`) }}</ZButton>
        </div>
        <ul v-if="fromDocsReport.conflicts.length" role="list" class="m-0 flex min-w-0 list-none flex-col gap-1 p-0 text-sm text-ink">
          <li v-for="(c, i) in fromDocsReport.conflicts" :key="`c${i}`" class="min-w-0 [overflow-wrap:anywhere]" data-td-review-conflict>
            <span class="font-semibold">{{ conflictLabel(c.field) }}:</span>{{ ' ' }}<span>{{ conflictValues(c) }}</span>
          </li>
        </ul>
        <ul v-if="fromDocsReport.warnings.length" role="list" class="m-0 flex min-w-0 list-none flex-col gap-1 p-0 text-xs text-ink-2">
          <li v-for="(wn, i) in fromDocsReport.warnings" :key="`w${i}`" class="min-w-0 [overflow-wrap:anywhere]" data-td-review-warning>{{ wn }}</li>
        </ul>
      </section>

      <section
        v-if="missing.length"
        class="flex min-w-0 flex-col gap-2 rounded-panel border border-gold-line bg-gold-soft px-4 py-3"
        aria-labelledby="td-missing-title"
        data-td-missing
      >
        <h2 id="td-missing-title" class="m-0 text-sm leading-5 font-semibold text-gold-ink" data-td-missing-title>
          {{ t(`${T}.missingTitle`, { n: missing.length }) }}
        </h2>
        <ul role="list" class="m-0 flex min-w-0 list-none flex-wrap gap-1.5 p-0">
          <li v-for="item in missingVisible" :key="`${item.i}-${item.m.key}`" class="min-w-0 max-w-full">
            <button
              type="button"
              class="inline-flex min-h-8 max-w-full cursor-pointer items-center rounded-row border border-gold-line bg-surface px-2.5 text-left font-sans text-xs text-ink outline-hidden hover:border-gold focus-visible:shadow-focus max-sm:min-h-11"
              data-td-missing-item
              @click="goToMissing(item.m)"
            ><span class="min-w-0 [overflow-wrap:anywhere]">{{ item.text }}</span></button>
          </li>
          <li v-if="missingMore && !missingAll">
            <button
              type="button"
              class="inline-flex min-h-8 cursor-pointer items-center rounded-row px-2 font-sans text-xs font-semibold text-gold-ink underline outline-hidden focus-visible:shadow-focus max-sm:min-h-11"
              data-td-missing-more
              @click="missingAll = true"
            >{{ t(`${T}.missingMore`, { n: missingMore }) }}</button>
          </li>
        </ul>
        <p class="m-0 text-xs text-ink-2">{{ t(`${T}.missingHint`) }}</p>
      </section>

      <div class="grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-x-7 gap-y-4 lg:grid-cols-[200px_minmax(0,1fr)]">
        <TdNav :draft="draft" :auto="auto" :sections="TD_SECTIONS" :label="t(`${T}.navLabel`)" />
        <div class="flex min-w-0 flex-col gap-[18px]">
          <div class="flex min-w-0 flex-col gap-[18px]" data-td-sections>
            <TdSectionMain :draft="draft" :readonly="readOnly" :checks="checks" />
            <SectionOrganizations :draft="draft" :readonly="readOnly" :checks="checks" />
            <SectionCarriers :draft="draft" :readonly="readOnly" kz-bin-check>
              <template #after>
                <TdRepresentative :auto="auto" :readonly="readOnly" :reload-key="response.version" />
              </template>
            </SectionCarriers>
            <TdSectionVehicles :auto="auto" :readonly="readOnly" />
            <SectionSeals :draft="draft" :readonly="readOnly" />
            <SectionGoods :draft="draft" :readonly="readOnly" workbook pack-fields>
              <template #actions-lead>
                <ZButton v-if="groupable.lines" variant="ghost" class="max-sm:h-11" data-goods-group @click="groupGoods">
                  {{ t(`${T}.group.goodsButton`, { n: groupable.lines }) }}
                </ZButton>
              </template>
            </SectionGoods>
            <SectionDoc44 :draft="draft" :readonly="readOnly" :checks="checks" />
            <SectionPackaging :draft="draft" :readonly="readOnly" />
            <SectionPreceding :draft="draft" :readonly="readOnly" />
            <SectionGuarantees :draft="draft" :readonly="readOnly" with-basis />
            <SectionMisc :draft="draft" :readonly="readOnly" />
          </div>

          <div class="flex min-w-0 flex-col gap-3 border-t border-line pt-4" data-td-containers>
            <button
              type="button"
              class="inline-flex min-h-9 cursor-pointer items-center gap-1.5 self-start rounded-row border-0 bg-transparent p-0 font-sans text-sm font-semibold text-ink-2 outline-hidden hover:text-ink focus-visible:shadow-focus max-sm:min-h-11"
              :aria-expanded="containersOpen"
              data-td-containers-toggle
              @click="containersOpen = !containersOpen"
            >
              <component :is="containersOpen ? PhCaretDown : PhCaretRight" :size="14" aria-hidden="true" />
              {{ t(`${T}.containers`, { n: draft.containers.length }) }}
            </button>
            <SectionContainers v-if="containersOpen" :draft="draft" :readonly="readOnly" />
          </div>
        </div>
      </div>

      <CopyTdModal v-model:open="copyOpen" :sources="copySources" :run="runCopy" />
      <KedenGoodsModal
        v-model:open="kedenOpen"
        :source="kedenSource"
        :totals="response.totalsCheck"
        :plate="truck?.plate"
        :party-number="party?.number"
        :stale="kedenStale"
      />
      <FromDocsModal
        v-if="!readOnly"
        v-model:open="fromDocsOpen"
        :truck-id="truckId"
        :party-id="partyId"
        :goods-in-form="draft.goods.length"
        :apply="applyFromDocs"
        :group-files="response.groupFiles ?? []"
        :auto-run="fromDocsAuto"
        :split="splitShipments"
      />

      <RecordSaveBar
        v-if="showSaveBar"
        :changed="changedKeys"
        :is-new="isDraft"
        :saving="saving"
        :disabled="busy"
        @cancel="onCancel"
        @save="onSave"
      />
    </template>
  </div>
</template>
