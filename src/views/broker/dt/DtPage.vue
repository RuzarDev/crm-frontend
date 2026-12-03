<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type ComponentPublicInstance } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import ZButton from '@/components/z/ZButton.vue'
import ZDrawer from '@/components/z/ZDrawer.vue'
import ZSkeleton from '@/components/z/ZSkeleton.vue'
import { import40Api, type Import40CaseDto, type Import40SplitResult } from '@/api/import40'
import { import40ContractApi, type ClientCompanyProfileDto } from '@/api/import40Contract'
import { referencesApi } from '@/api/references'
import { useDtTotals } from '@/composables/useDtTotals'
import { useImport40Status } from '@/composables/useImport40Status'
import { useAuthStore } from '@/stores/auth'
import { useClassifiersStore } from '@/stores/classifiers'
import { confirmState, useConfirm } from '@/ui/confirm'
import { message } from '@/ui/message'
import { canEditDt, canManageDeclarations, dtUserFrom, RELEASED_STATUS } from '@/views/import40/dtAccess'
import DtBanners from './DtBanners.vue'
import CaseCustomsRequests from '@/views/broker/case/CaseCustomsRequests.vue'
import { useCustomsRequests } from '@/composables/useCustomsRequests'
import { canManageBorderCustoms, canManageCustoms, canRemindClient } from '@/utils/customsRequests'
import DtConditionalRelease from './DtConditionalRelease.vue'
import DtHeaderBar from './DtHeaderBar.vue'
import DtKedenChip from './DtKedenChip.vue'
import DtCorridorChip from './DtCorridorChip.vue'
import { CUSTOMS_REQUEST_QUERY } from '@/utils/kedenLink'
import type { KedenLinkDto } from '@/api/kedenLink'
import DtReadinessPanel from './DtReadinessPanel.vue'
import DtSectionNav from './DtSectionNav.vue'
import DtSplitModal from './DtSplitModal.vue'
import DtNotice130Modal from './DtNotice130Modal.vue'
import DtObligationModal from './DtObligationModal.vue'
import { NOTICE130_DOC_CODE, NOTICE130_DOC_NAME, upsertNotice130Doc44, type Notice130Doc44Entry } from './dtForms'
import {
  OBLIGATION_DEFAULT_NUMBER, OBLIGATION_DOC_CODE, OBLIGATION_DOC_NAME, applyObligationToDoc44, conditionalReleaseGoods,
  ensureObligationDoc44, hasConditionalReleaseCode, obligationWarnings,
} from './dtObligation'
import { dtLabel } from '@/views/broker/case/caseSteps'
import { clipLabel, dtAutoTitle } from '@/views/broker/case/dtTitle'
import SectionClosing from './sections/SectionClosing.vue'
import SectionCountries from './sections/SectionCountries.vue'
import SectionCustoms from './sections/SectionCustoms.vue'
import SectionDocs from './sections/SectionDocs.vue'
import SectionFinance from './sections/SectionFinance.vue'
import SectionGeneral from './sections/SectionGeneral.vue'
import SectionNumber from './sections/SectionNumber.vue'
import SectionParties from './sections/SectionParties.vue'
import SectionTransport from './sections/SectionTransport.vue'
import SectionGoods from './goods/SectionGoods.vue'
import DocsIntoDtModal from './goods/DocsIntoDtModal.vue'
import ExtractDocsModal from '@/views/broker/case/steps/ExtractDocsModal.vue'
import { canDocsIntoDt } from './goods/docsIntoDt'
import { useDocsIntoDt } from './goods/useDocsIntoDt'
import SectionPayments from './payments/SectionPayments.vue'
import PaymentsTotalsCard from './payments/PaymentsTotalsCard.vue'
import SectionDts from './dts/SectionDts.vue'
import { useDts } from './dts/useDts'
import { saveFile } from './dtFiles'
import { keyOf, useDtGoods } from './goods/useDtGoods'
import { formatItemNumbers } from './goods/goodsList'
import { staleGoodsIndexes } from './payments/paymentsView'
import { goodsFieldFromReadiness } from './goods/goodsFieldTarget'
import { dtsFieldFromReadiness } from './dts/dtsFieldTarget'
import type { GoodsPageContext, GoodsSaveState } from './goods/editor/types'
import { DT_CLASSIFIERS } from './dtClassifiers'
import { fillStatUsd, lockGoodsCurrency } from './dtGoodsRules'
import { syncLoadedParties } from './dtParties'
import {
  adjacentSection, navMarks, paymentsStale, rateTag, readonlyReason, sectionFromQuery, splitChildren, visibleSections,
} from './dtPageModel'
import { DT_ROUTE, sectionForReadinessItem, type DtSectionKey } from './dtSections'
import { isDetachedSplitPart, isLiveSplitPart, splitExportWarning } from '@/views/broker/case/declarations'
import { useDtForm } from './useDtForm'
import { originForGoods, specialCountryKey } from './originCountry'
import { partsHints } from '../autoTransit/td/partsCheck'
import { useDtPayments } from './useDtPayments'
import { useDtRates } from './useDtRates'
import { useDtReadiness, type DtReadinessItem } from './useDtReadiness'
import { caseIsRail } from '@/utils/transportMode'

// Страница ДТ Импорт 40 (редизайн, волна 6а, Task 3; доски DtGeneral, DtReadonly): закреплённая шапка, слева
// разделы с графами и отметками готовности сервера, справа «До подачи» (< 1280 — выезжающая из шапки), плашки
// просмотра и разделения. Активный раздел — в адресе (?s=), разделы монтируются лениво (v-if + KeepAlive).
// Разделы шапки (номер … завершение) — свои, на Z-ките (sections/); «Товары» — goods/ (волна 6б); «Платежи» (гр. 47, В) —
// payments/ (волна 6в: одно действие «Рассчитать» useDtPayments; правая колонка — «Итого по видам»); «ДТС» — dts/ (волна 6в, один загрузчик useDts; правой колонки
// там нет). Логика — в composables: форма и сохранение (useDtForm), курсы (useDtRates), готовность (useDtReadiness),
// расчёты (useDtPayments), ДТС (useDts).
// 23.10.2026: название ДТ в шапке (своё или автоназвание, переименование на месте), «Уведомление (Решение 130)» и
// «Обязательство (условный выпуск)» — окна DtNotice130Modal / DtObligationModal (из «Ещё», из блока условного выпуска и
// у кода D0122 в гр. 33); D0122 у товара — строка гр. 44 08999 (обязательство) сама, расхождения — в «До подачи».
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const classifiers = useClassifiersStore()
const { confirm } = useConfirm()
const { statusLabel } = useImport40Status()

// Страница пересоздаётся при смене ДТ (ShellFrame: router-view с ключом dtId) — id читаем один раз.
const caseId = String(route.params.caseId)
const dtId = String(route.params.dtId)

const user = computed(() => dtUserFrom(auth))
/** Право декларанта (CanManageDeclarations): готовность, XML, раздел ДТС. */
const canManage = computed(() => canManageDeclarations(user.value))

// ---- Готовность ДТ и ДТС ----
// Декларанту — всегда, и у исходной ДТ разделения: её XML тоже выгружают (16.10, вечер: подают её или части), а XML 400
// показывается в готовности.
const readinessOn = computed(() => canManage.value)
const readiness = useDtReadiness(caseId, dtId, { enabled: readinessOn })
// ДТС: один загрузчик GET …/dts — для навигации, «До подачи» и самого раздела (§5-8: прежде раздел грузил ещё раз).
// Действиям раздела — сохранение и шаг 1 расчёта платежей (форма и платежи создаются ниже — вызываются позже).
const dts = useDts(caseId, dtId, {
  enabled: readinessOn,
  editable: () => dt.editable.value,
  saveForAction: () => dt.saveForAction(),
  confirmXml: () => confirmSplitExport(),
  onXmlDone: () => markUploaded(),
  save: () => dt.save(),
  recalcCustomsValues: () => payments.recalcCustomsValues(),
  customsValues: () => form.goodsItems.map((g) => g.customsValueKzt),
  canSave: () => !dt.conflict.value && !dt.loading.value,
})

// ---- Форма ----
const clientProfile = ref<ClientCompanyProfileDto | null>(null)
const loadClientProfile = (kase: Import40CaseDto) => {
  if (!kase.clientId) return
  import40ContractApi.getProfile(kase.clientId, { silent: true }) // нет доступа к профилю — без автозаполнения гр.8
    .then((p) => { clientProfile.value = p })
    .catch(() => { clientProfile.value = null })
}
const dt = useDtForm(caseId, dtId, {
  canEdit: (kase) => canEditDt(user.value, kase),
  onLoadStart: () => { readiness.reset(); dts.reset() },
  onLoaded: (dto, kase) => {
    // Как прежний экран при загрузке: гр. 8 / 9 с «Совпадает с декларантом» повторяют гр. 14, валюта товаров = гр. 22
    // (под applying — без автосейва).
    syncLoadedParties(form)
    syncGoodsCurrency()
    void readiness.refresh()
    void dts.refresh()
    loadClientProfile(kase)
  },
  onSaved: () => {
    void readiness.afterSave()
    void dts.refresh()
  },
})

/** «Из Excel» применён — сохранить сразу, а не через паузу автосейва (импорт не теряется при обновлении страницы). */
const saveAfterImport = async () => {
  await nextTick()
  dt.cancelAutosave()
  await dt.save()
}
const form = dt.form

const rates = useDtRates(form, { applying: () => dt.applying.value, canWrite: () => dt.editable.value })
const expenseTypeOptions = ref<{ value: string; label: string }[]>([])
const expenseDistributionByCode = ref<Record<string, 'GrossWeight' | 'CustomsValue'>>({})
const expenseDeductionByCode = ref<Record<string, boolean>>({})
const totals = useDtTotals(() => form.goodsItems, form, rates.rates, dt.applying, {
  isDeduction: (code) => !!code && !!expenseDeductionByCode.value[code],
  serverCustomsValue: () => dt.lastServerDto.value?.totalCustomsValue,
  dirty: () => dt.dirty.value,
  dealRate: () => rates.dealRate.value?.rate ?? null,
})
const legacyTotals = computed(() => ({
  goods: totals.goodsCount.value,
  places: totals.packagesCount.value,
  customsValue: totals.customsValueKzt.value,
}))

// Авто гр.16 из гр.34а товаров (Решение 257): одна страна — её код, разные или неизвестна хотя бы у одного — «99»
// РАЗНЫЕ, у всех неизвестна — «00». Только при смене набора стран (не при загрузке): ручную правку не перезаписывает,
// пока набор не изменится.
const goodsOriginKey = computed(() =>
  Array.from(new Set(form.goodsItems.map((g) => (g.countryOfOrigin ?? '').trim()).filter(Boolean))).sort().join('|'))
watch(goodsOriginKey, (key) => {
  if (dt.applying.value || !key) return
  // «CN» и «156» у разных товаров — одна страна (буквенный код по справочнику), а не «РАЗНЫЕ».
  const alpha = new Map(countryOptions.value.filter((c) => c.alpha2).map((c) => [c.value, c.alpha2 as string]))
  form.originCountryCode = originForGoods(key.split('|'), (c) => alpha.get(c)) ?? form.originCountryCode
})

// Правила товаров, которые прежний экран выполнял всегда смонтированным разделом «Товары» (теперь он ленивый):
// без них XML, печать, расчёты и PUT из шапки шли бы со старой валютой и пустой гр. 46.
// Валюта товаров = гр. 22, когда она задана (Пакет 6 №4): при загрузке — в onLoaded, дальше — на любую смену гр. 22
// или валюты товара (добавление, Excel).
// Правила правят товары на месте: массив и объекты товаров те же — ключи товаров (keyOf) и открытый товар не теряются.
// Загрузка (onLoaded) — молча; смена гр. 22 и новые товары после загрузки — правка: изменённым товарам «Пересчитать».
function syncGoodsCurrency(markStale = false) {
  lockGoodsCurrency(form.goodsItems, form.currency, { markStale })
}
watch(
  () => `${form.currency ?? ''}#${form.goodsItems.map((g) => g.currency ?? '').join('|')}`,
  () => { if (!dt.applying.value) syncGoodsCurrency(true) },
)
// гр. 46 пустая — гр. 45 / курс USD на дату гр. А (Item I), как только известны курс и гр. 45; только при праве
// править. Введённая гр. 46 живёт до следующей правки гр. 45 (пересчёт по правке — в карточке товара).
watch(
  () => `${rates.usdRate.value ?? ''}|${form.goodsItems.map((g) => g.customsValueKzt ?? '').join(',')}`,
  () => {
    if (!dt.editable.value) return
    fillStatUsd(form.goodsItems, rates.usdRate.value)
  },
)

// Расчёт платежей: «Рассчитать» (шапка, итоги товаров, раздел «Платежи», ?calc=payments) → предпросмотр → «Записать».
// Предпросмотр сбрасывается по версии правок формы (изменились товары после расчёта).
const payments = useDtPayments(form, caseId, dtId, {
  save: () => dt.save(),
  editable: () => dt.editable.value,
  editVersion: dt.editVersion,
  canSave: () => !dt.conflict.value && !dt.loading.value,
})

// Товары (волна 6б): одна модель на страницу — список и редактор правят form.goodsItems на месте. Статусы — по
// серверной готовности (пока её нет — местная проверка).
const goods = useDtGoods(form, {
  readiness: () => (readiness.loaded.value ? readiness.items.value : null),
  canEdit: () => dt.editable.value,
})
// Редактору товара — данные страницы (гр. 46 по курсу USD, ставки на дату гр. А, валюты; гр. 1 и гр. 19 — для списков
// КЕДЕН и номера контейнера) и состояние сохранения.
const goodsEditorContext = computed<GoodsPageContext>(() => ({
  usdRate: rates.usdRate.value,
  onDate: form.submissionDate || null,
  currencyOptions: rates.currencyOptions.value,
  direction: form.declarationTypeCode || null,
  declProcedure: form.procedureCode || null,
  containerIndicator: !!form.containerIndicator,
  declarationId: dtId,
  savedGoodsIds: dt.lastServerDto.value?.goodsItems?.map((g) => g.id) ?? null,
  senderName: form.sender?.name || null,
  senderCountryCode: form.sender?.countryCode || null,
  openObligation: canManage.value ? () => { void openDtForm('obligation') } : null,
}))
const goodsSaveState = computed<GoodsSaveState>(() => ({
  saving: dt.saving.value,
  dirty: dt.dirty.value,
  failed: !!dt.saveError.value || dt.conflict.value,
  savedAt: dt.savedAt.value,
}))

// ---- Режимы ----
const editable = computed(() => dt.editable.value)
const splitReplaced = computed(() => !!dt.lastServerDto.value?.isSplitReplaced)
const kase = computed(() => dt.activeCase.value)
// Запрос таможни по этой ДТ (волна 17.10, задача 5): запросы этой ДТ и всей заявки, «Запрос таможни», «Напомнить клиенту».
const customs = useCustomsRequests(() => caseId)
// Условный выпуск (17.10) — из ДТ в составе заявки (обновляется при перечитывании); исходная ДТ разделения — без блока.
// Внешнеторговый контракт ДТ (17.10): контракт заявки и свой контракт ДТ — из карточки заявки.
const dtContract = computed(() => {
  const k = kase.value
  if (!k?.clientId) return null
  const d = k.declarations.find((x) => x.id === dtId)
  return { caseId, dtId, clientId: k.clientId, caseContractId: k.foreignContractId ?? null, dtContractId: d?.foreignContractId ?? null, canLink: canManage.value }
})
const condRelDt = computed(() => kase.value?.declarations.find((d) => d.id === dtId && !d.isSplitReplaced) ?? null)
// КЕДЕН (17.10): снимок связи ДТ с журналом КЕДЕН — из карточки заявки (и у исходной ДТ разделения).
const kedenOfDt = computed(() => kase.value?.declarations.find((d) => d.id === dtId)?.keden ?? null)
// Коридор (21.10, СУР): чип в шапке после подачи — заявка «ДТ подана» и дальше, рег. номер или связь с КЕДЕН.
const dtOfCase = computed(() => kase.value?.declarations.find((d) => d.id === dtId) ?? null)
const corridorVisible = computed(() => {
  const st = kase.value?.status ?? 0
  return (st >= 3 && st !== 9) || /^\s*\d{5}\s*\/\s*\d{6}\s*\//.test(form.declarationNumber || '') || !!kedenOfDt.value?.linked
})
// После связи сервер мог заполнить номер/коридор ДТ (и сдвинуть замок редактора) — перечитываем, если нет несохранённого.
const onKedenChanged = (_v: KedenLinkDto) => { if (!dt.dirty.value) void dt.reload() }
// Уведомление «КЕДЕН: таможня запрашивает документы» → «Завести запрос таможни»: ?customsRequest=new открывает форму по этой ДТ.
const customsAutoCreate = ref(route.query[CUSTOMS_REQUEST_QUERY] === 'new')
const onCustomsAutoOpened = () => {
  customsAutoCreate.value = false
  const { [CUSTOMS_REQUEST_QUERY]: _drop, ...rest } = route.query
  void router.replace({ query: rest })
}
const roReason = computed(() => readonlyReason(user.value, kase.value))
const stage = computed(() => (kase.value ? statusLabel(kase.value.status) : ''))
// Части разделения в плашке — подписью как в списке ДТ (номер или «ДТ i» и название, 23.10.2026).
const split = computed(() => {
  if (!splitReplaced.value) return null
  const c = kase.value
  const parts = splitChildren(c, dtId)
  const label = (p: typeof parts.ett) => (p && c ? { ...p, label: clipLabel(dtLabel(c, p.id, t)) } : p)
  return { ett: label(parts.ett), vto: label(parts.vto) }
})

// ---- Название ДТ (23.10.2026) ----
// Своё название — из ответа сервера (GET/PUT ДТ его отдают, PUT не меняет); после переименования — ответ маршрута title.
// lastServerDto и заявка — shallowRef: своё значение держим в ref, иначе шапка не обновится.
const ownTitle = ref<string | null>(null)
watch(() => dt.lastServerDto.value, (s) => {
  ownTitle.value = s && 'title' in s ? s.title ?? null : dtOfCase.value?.title ?? null
}, { immediate: true })
const autoTitle = computed(() => dtAutoTitle(form, t))
/** Рядом с названием: номер или «ДТ i» (место в списке ДТ заявки, как в карточке заявки). */
const shortId = computed(() => {
  if (form.declarationNumber) return form.declarationNumber
  const i = kase.value?.declarations.findIndex((d) => d.id === dtId) ?? -1
  return i >= 0 ? t('import40Case.dtFallback', { n: i + 1 }) : null
})
const renameDt = async (title: string | null): Promise<boolean> => {
  try {
    const res = await import40Api.setDeclarationTitle(caseId, dtId, title)
    ownTitle.value = res.title ?? null
    if (dt.lastServerDto.value) dt.lastServerDto.value.title = res.title ?? null
    if (dtOfCase.value) dtOfCase.value.title = res.title ?? null
    return true
  } catch {
    return false // текст ошибки показал общий перехватчик
  }
}
const tag = computed(() => rateTag(dt.lastServerDto.value))

// ---- Разделы и ?s= ----
const sectionKeys = computed(() => visibleSections(canManage.value))
const active = computed<DtSectionKey>(() => sectionFromQuery(route.query.s, sectionKeys.value))
// Переход, ещё не дошедший до адреса: быстрые Alt+↓ подряд считаются от него, а не от прежнего раздела.
let pendingSection: DtSectionKey | null = null
const setSection = async (key: DtSectionKey) => {
  if (route.name !== DT_ROUTE || key === (pendingSection ?? active.value)) return
  pendingSection = key
  // Открытый товар (?item=) живёт только в разделе «Товары».
  const { s: _drop, item: _item, ...rest } = route.query
  try {
    await router.replace({ query: key === sectionKeys.value[0] ? rest : { ...rest, s: key } })
  } finally {
    if (pendingSection === key) pendingSection = null
  }
}

// «Рассчитать платежи» (шапка, итоги товаров, ?calc=payments): открыть «Платежи» и запустить расчёт (только при праве).
const calcPayments = async () => {
  if (!editable.value) return
  await setSection('payments')
  void payments.calculate()
}

const allItems = computed<DtReadinessItem[]>(() => [...readiness.items.value, ...(dts.items.value ?? [])])
// Предупреждения «До подачи»: сервера и своё про D0122 ↔ 08999 — те же проверки, что у сервера (по товару: строка 08999,
// относящаяся к товару с D0122; по ДТ: 08999 без D0122), но по несохранённой форме — свежее. Поэтому пункты сервера с
// обоими кодами в тексте (и по товару, и по ДТ) не дублируем.
const obligationWarningItems = computed<DtReadinessItem[]>(() => obligationWarnings(form.goodsItems, form.doc44Items ?? []).map((w) => {
  const text = w.kind === 'noDoc'
    ? t('broker.dt.forms.obligation.warn.noDoc', { n: w.goodsIndex + 1 })
    : t('broker.dt.forms.obligation.warn.noCode')
  const goodsIndex = w.kind === 'noDoc' ? w.goodsIndex : null
  return { text, graph: '44', goodsIndex, section: sectionForReadinessItem({ text, graph: '44', goodsIndex }), fromXml: false }
}))
// Классификация запчастей (03.12.2026, как в ПИ авто-транзита): 8708 у болта, фильтра, клапана… — примечание 2 к разд. XVII
// ТН ВЭД ЕАЭС. Только предупреждение, решение за декларантом.
const PC = 'broker.autoTransit.td.checks.parts'
const partsWarningItems = computed<DtReadinessItem[]>(() => partsHints(form.goodsItems).map((h) => {
  const text = `${t(`${PC}.item`, { n: h.index + 1, code: h.code })} «${h.description}» — ${t(`${PC}.rule.${h.rule}`)} ${t(`${PC}.expected`, { code: h.expected })}`
  return { text, graph: '33', goodsIndex: h.index, section: sectionForReadinessItem({ text, graph: '33', goodsIndex: h.index }), fromXml: false }
}))
const panelWarnings = computed<DtReadinessItem[]>(() => [
  ...readiness.warnings.value.filter((i) => !(i.text.includes('D0122') && i.text.includes('08999'))),
  ...obligationWarningItems.value,
  ...partsWarningItems.value,
])
const marks = computed(() => {
  const bySection: Partial<Record<DtSectionKey, number>> = {}
  for (const i of allItems.value) bySection[i.section] = (bySection[i.section] ?? 0) + 1
  return navMarks({ keys: sectionKeys.value, readinessLoaded: readiness.loaded.value, bySection, dtsLoaded: dts.items.value !== null })
})
const staleSections = computed<DtSectionKey[]>(() => (paymentsStale(form.goodsItems) ? ['payments'] : []))

// ---- «До подачи»: переход к полю ----
const panelOpen = ref(false)
const sectionsHost = ref<HTMLElement | null>(null)
const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
const FLASH_MS = 2000
const FOCUSABLE = 'input, textarea, select, button, [tabindex]:not([tabindex="-1"])'
const flash = (el: HTMLElement) => {
  el.setAttribute('data-dt-flash', '')
  setTimeout(() => el.removeAttribute('data-dt-flash'), FLASH_MS)
}
// Пункт про товар («Товар 3: …») открывает сам товар (?s=goods&item=N) — поле ищем в его панели.
const openGoodsItem = async (index: number) => {
  if (route.name !== DT_ROUTE) return
  const { s: _s, item: _i, ...rest } = route.query
  pendingSection = 'goods'
  try {
    await router.replace({ query: { ...rest, s: 'goods', item: String(index + 1) } })
  } finally {
    if (pendingSection === 'goods') pendingSection = null
  }
}
// «Открыть товар →» в карточке «Платежей»: редактор товара, к его платежам гр. 47.
// Редактор монтируется не сразу (адрес → раздел → панель): блок платежей ждём до ~1 с, а не один тик.
const waitForElement = async (selector: string, tries = 60): Promise<HTMLElement | null> => {
  for (let i = 0; i < tries; i++) {
    const el = document.querySelector<HTMLElement>(selector)
    if (el) return el
    await nextTick()
    await new Promise((r) => setTimeout(r, 16))
  }
  return null
}
const openGoodsFromPayments = async (index: number) => {
  await openGoodsItem(index)
  const block = await waitForElement(`[data-dt-goods-editor] [data-goods-index="${index}"] [data-goods-field="payments"]`)
  // Пока ждали, ушли в другой раздел или товар — не прокручивать.
  if (!block || route.query.s !== 'goods' || route.query.item !== String(index + 1)) return
  block.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' })
}
const goTo = async (item: DtReadinessItem) => {
  panelOpen.value = false
  const gi = item.goodsIndex
  // «Товар N» пункта — позиция на момент ответа сервера: товар ищем по ней в том же снимке (после несохранённых
  // удаления/перестановки откроется тот самый товар; его больше нет — только раздел).
  const goodsAt = item.section === 'goods' && gi != null ? goods.indexOfReadinessGoods(gi) : null
  // гр. 47 товара — его карточка в «Платежах», по тому же снимку ответа сервера.
  const paymentsGoods = item.section === 'payments' && gi != null
  const paymentsAt = paymentsGoods ? goods.indexOfReadinessGoods(gi) : null
  if (goodsAt != null) await openGoodsItem(goodsAt)
  else await setSection(item.section)
  await nextTick()
  const host = sectionsHost.value
  if (!host) return
  const paymentsCard = () => host.querySelector<HTMLElement>(`[data-payments-goods][data-goods-index="${paymentsAt}"]`)
  if (paymentsAt != null && !paymentsCard()) {
    // Карточка свёрнута («Ещё N … · показать все») — раздел раскрывает её.
    host.querySelector('[data-dt-payments]')?.dispatchEvent(new CustomEvent('payments-reveal', { detail: { index: paymentsAt } }))
    await nextTick()
  }
  // Товара больше нет (удалён до ответа сервера) — только раздел.
  if (paymentsGoods && paymentsAt == null) {
    host.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' })
    return
  }
  // Поле ищем по data-graph (у товара — внутри его блока data-goods-index: в панели товара, иначе в разделе);
  // не нашли — к началу раздела (товар при этом уже открыт).
  const graph = item.graph?.replace(/["\\]/g, '')
  const editor = goodsAt != null ? document.querySelector<HTMLElement>(`[data-dt-goods-editor] [data-goods-index="${goodsAt}"]`) : null
  const scope = editor
    ?? (paymentsAt != null ? paymentsCard() : null)
    ?? (gi != null && item.section !== 'goods' && !paymentsGoods ? host.querySelector<HTMLElement>(`[data-goods-index="${gi}"]`) : null)
    ?? host
  // Поле товара — точно по ключу (data-goods-field: гр. 31 — и описание, и места; гр. 33 — и код, и коды запретов),
  // иначе — поле графы: первое подсвеченное (предупреждение/ошибка у поля — напр. гр. 36 вне списка КЕДЕН), иначе первое.
  // Пункт ДТС без товара (место для гр. 17, причины выбора метода) — к своему полю раздела «ДТС».
  const fieldKey = goodsAt != null ? goodsFieldFromReadiness(item.text) : item.section === 'dts' ? dtsFieldFromReadiness(item.text) : null
  // Поле в свёрнутом блоке (доп. сведения): блок объявляет свои поля в data-goods-reveal — раскрываем и ищем снова.
  if (fieldKey && !scope.querySelector(`[data-goods-field="${fieldKey}"]`)) {
    const holder = scope.querySelector<HTMLElement>(`[data-goods-reveal~="${fieldKey}"]`)
    if (holder) {
      holder.dispatchEvent(new CustomEvent('goods-reveal'))
      await nextTick()
    }
  }
  const byGraph = graph ? [...scope.querySelectorAll<HTMLElement>(`[data-graph="${graph}"]`)] : []
  const flagged = byGraph.find((el) => el.querySelector(':scope > [data-z-status="warning"], :scope > [data-z-status="error"]'))
  const field = (fieldKey ? scope.querySelector<HTMLElement>(`[data-goods-field="${fieldKey}"]`) : null) ?? flagged ?? byGraph[0] ?? null
  if (!field && editor) return
  const target = field ?? host
  target.scrollIntoView({ block: field ? 'center' : 'start', behavior: reducedMotion() ? 'auto' : 'smooth' })
  if (field) {
    flash(field)
    // Фокус — на само поле, а не на «?» справки КТС 257 в подписи (DtGraphHelp, data-dt-guide-trigger).
    // Без tabindex=-1: крестики меток мультивыбора (коды гр. 33, признаки), скрытый input загрузки файла.
    // гр. 47 в «Платежах» — фокус на саму карточку товара (tabindex="-1"), а не на выбор СП первой строки.
    const control = (paymentsAt != null ? field.closest<HTMLElement>('[data-payments-goods]') : null)
      ?? [...field.querySelectorAll<HTMLElement>(FOCUSABLE)].find((el) => el.tabIndex >= 0 && !el.closest('[data-dt-guide-trigger]'))
    control?.focus({ preventScroll: true })
  }
}

const panelRates = computed(() => rates.boxCodes.value
  .map((code) => ({ code, rate: rates.rates.value[code]?.rate }))
  .filter((r): r is { code: string; rate: number } => typeof r.rate === 'number'))

// ---- Сохранение и 409 ----
const onSave = () => dt.save(true)
const onReload = async () => {
  if (dt.dirty.value) {
    const ok = await confirm({
      title: t('broker.dt.banners.conflictConfirmTitle'),
      content: t('broker.dt.banners.conflictConfirmText'),
      okText: t('broker.dt.banners.conflictReload'),
      cancelText: t('common.cancel'),
      danger: true,
    })
    if (!ok) return
  }
  void dt.reload()
}

// ---- Действия шапки ----
const xmlLoading = ref(false)
const printLoading = ref(false)
const docsLoading = ref(false)
/**
 * Перед XML ДТ и ДТС: в КЕДЕН подаётся один вариант разделения — исходная ДТ целиком или её части ЕТТ/ВТО (16.10, вечер).
 * Исходная с частями — предупреждение всегда; часть — если исходная уже выгружалась. Только предупреждение.
 */
const confirmSplitExport = async (): Promise<boolean> => {
  const all = kase.value?.declarations ?? []
  const self = all.find((d) => d.id === dtId) ?? dt.lastServerDto.value
  const warning = self ? splitExportWarning(self, all, t) : null
  if (!warning) return true
  return confirm({
    title: t('import40Case.splitExportTitle'),
    content: warning,
    okText: t('import40Case.splitExportOk'),
    cancelText: t('import40Case.splitExportCancel'),
  })
}
/** XML сформирован — сервер присвоил EDocId: флаг в данных страницы, чтобы следующее предупреждение его видело (C1). */
const markUploaded = () => {
  const self = kase.value?.declarations.find((d) => d.id === dtId)
  if (self) self.uploadedToKeden = true
  if (dt.lastServerDto.value) dt.lastServerDto.value.uploadedToKeden = true
}
const onXml = async () => {
  if (!(await confirmSplitExport())) return
  // Несохранённое не теряется при выгрузке; в просмотре — без сохранения (B2).
  if (!(await dt.saveForAction(true))) return
  xmlLoading.value = true
  readiness.clearXmlErrors()
  try {
    const res = await import40Api.downloadKedenXml(caseId, dtId)
    if ('errors' in res) {
      readiness.setXmlErrors(res.errors)
      message.warning(t('broker.dt.actions.xmlFillFields'))
      return
    }
    saveFile(res.blob, res.fileName)
    markUploaded()
    // Гр.54 КЕДЕН из XML не импортирует — подсказка вместе с сообщением.
    message.success({ content: `${t('broker.dt.actions.xmlDone')}. ${t('broker.dt.actions.xmlGr54')}`, duration: 8 })
    void readiness.refresh()
  } catch {
    message.error(t('broker.dt.actions.xmlError'))
  } finally {
    xmlLoading.value = false
  }
}
/**
 * Бланк печатает только ЗАПИСАННЫЕ строки гр. 47 (гр. В — их сумма). Печать 13.10: гр. 47 и гр. В пустые («Всего: 0,00»),
 * хотя декларант «рассчитывал» — у товаров не было ни одной записанной строки (раздел «Платежи ● 4»). Перед печатью:
 * расчёт готов, но не записан — предложить «Записать»; у товаров нет строк гр. 47 или «Пересчитать» — «Рассчитать» и
 * записать. Отказ — печать как есть. Только при праве править (в просмотре расчёта нет). Вопрос нужен — синхронно (до
 * открытия вкладки печати): его ответ — новый клик, вкладка открывается по нему.
 */
// Выпущенная ДТ (и дальше по статусам) не пересчитывается перед печатью: расчёт переписал бы гр. 45/47/В
// зарегистрированной декларации по сегодняшним ставкам (итоговое ревью пакета 7, M5), даже если править её ещё можно.
const released = computed(() => (kase.value?.status ?? 0) >= RELEASED_STATUS)

// «Из документов» в эту ДТ (29.10.2026): декларант, ДТ правится и не выпущена; не во время загрузки и не после 409.
const docsIntoAllowed = computed(() => canDocsIntoDt({
  canManage: canManage.value,
  editable: editable.value,
  caseStatus: kase.value?.status ?? null,
  releasedAtUtc: dt.lastServerDto.value?.releasedAtUtc ?? null,
}))
const docsInto = useDocsIntoDt({
  caseId,
  dtId,
  form,
  goods,
  kase: () => kase.value,
  dto: () => dt.lastServerDto.value,
  enabled: () => docsIntoAllowed.value && !dt.conflict.value && !dt.loading.value,
  // 409 — текст плашки ДТ; иначе (перезагрузка, выпуск, нет права) — общий текст окна.
  blockedReason: () => (dt.conflict.value ? t('broker.dt.banners.conflictText') : null),
  save: () => dt.save(),
})
const paymentsQuestion = (): { live: boolean; stale: number[] } | null => {
  if (!editable.value || released.value || payments.busy.value) return null
  const live = payments.state.value === 'preview'
  const stale = staleGoodsIndexes(form.goodsItems)
  return live || stale.length ? { live, stale } : null
}
/**
 * В просмотре и у выпущенной ДТ вопроса о расчёте нет — но если у товаров нет записанных строк гр. 47, предупредить, что
 * гр. 47 и гр. В в бланке будут пустыми (не блок: «Печатать» / «Отмена»). Позиции товаров (с 0) или null — без окна.
 */
const unpaidNotice = (): number[] | null => {
  if (editable.value && !released.value) return null
  const unpaid = form.goodsItems.flatMap((g, i) => (g.payments?.length ? [] : [i]))
  return unpaid.length ? unpaid : null
}
const askPrintUnpaid = (unpaid: number[]) => confirm({
  title: t('broker.dt.actions.printPaymentsTitle'),
  content: t('broker.dt.actions.printNoPaymentsText', { list: formatItemNumbers(unpaid) }),
  okText: t('broker.dt.actions.printConfirm'),
  cancelText: t('common.cancel'),
})
const askPayments = (q: { live: boolean; stale: number[] }) => confirm({
  title: t('broker.dt.actions.printPaymentsTitle'),
  content: q.live
    ? t('broker.dt.actions.printPaymentsPreview')
    : t('broker.dt.actions.printPaymentsStale', { list: formatItemNumbers(q.stale) }),
  okText: q.live ? t('broker.dt.actions.printPaymentsWrite') : t('broker.dt.actions.printPaymentsCalc'),
  cancelText: t('broker.dt.actions.printWithout'),
})

/**
 * Вкладка печати открывается СРАЗУ по клику (до расчёта, сохранений и PDF — они идут дольше, чем браузер помнит клик, и
 * поздний window.open блокируется как всплывающее окно; итоговое ревью пакета 7, I2), а PDF загружается в неё, когда готов.
 * Браузер всё же не дал открыть вкладку — по готовности бланка окно с кнопкой «Открыть печатную форму» (новый клик).
 */
const openPrintTab = (): Window | null => {
  const tab = window.open('', '_blank')
  if (!tab) return null
  try {
    tab.document.title = t('broker.dt.actions.printTabTitle')
    tab.document.body.textContent = t('broker.dt.actions.printTabLoading')
  } catch { /* вкладка другого источника — без заглушки */ }
  return tab
}
const showPrintForm = async (tab: Window | null, url: string) => {
  if (tab && !tab.closed) {
    tab.location.href = url
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    return
  }
  const open = await confirm({
    title: t('broker.dt.actions.printBlockedTitle'),
    content: t('broker.dt.actions.printBlockedText'),
    okText: t('broker.dt.actions.printOpen'),
    cancelText: t('broker.dt.actions.printBlockedClose'),
  })
  if (open) window.open(url, '_blank')
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
const onPrint = async () => {
  if (printLoading.value) return
  const question = paymentsQuestion()
  const unpaid = question ? null : unpaidNotice()
  // Без вопроса — вкладка по этому клику; с вопросом — по клику ответа (иначе вкладка закрыла бы окно вопроса).
  let tab = question || unpaid ? null : openPrintTab()
  printLoading.value = true
  let shown = false
  try {
    if (unpaid) {
      // «Отмена» (и закрытие окна) — без печати.
      if (!(await askPrintUnpaid(unpaid))) return
      tab = openPrintTab()
    }
    if (question) {
      const ok = await askPayments(question)
      tab = openPrintTab()
      if (ok) {
        // Расчёт, о котором просили, не удался — не печатать бланк с пустыми гр. 47 и гр. В (ошибку уже показали).
        if (!question.live && !(await payments.calculate())) return
        if (payments.state.value === 'preview' && !(await payments.apply())) return
      }
    }
    // В просмотре печатаем без сохранения (B2).
    if (!(await dt.saveForAction(true))) return
    const { blob } = await import40Api.blankPdf(caseId, dtId)
    const url = URL.createObjectURL(blob)
    shown = true
    printLoading.value = false
    await showPrintForm(tab, url)
  } catch {
    message.error(t('broker.dt.actions.printError'))
  } finally {
    printLoading.value = false
    if (!shown && tab && !tab.closed) tab.close()
  }
}
const onDocs = async () => {
  docsLoading.value = true
  try {
    const res = await import40Api.downloadAllDocuments(caseId)
    if ('error' in res) {
      message.info(res.error)
      return
    }
    saveFile(res.blob, res.fileName)
  } catch {
    message.error(t('broker.dt.actions.docsError'))
  } finally {
    docsLoading.value = false
  }
}

// ---- Документы по ДТ: уведомление по Решению 130, обязательство при условном выпуске (23.10.2026) ----
// Сервер строит документы по СОХРАНЁННОЙ ДТ (текст гр. 31, значения обязательства по умолчанию — из БД): перед окном —
// сохранение, как у печати; в просмотре — без сохранения. Декларант — гр. 14, пустая — компания клиента (как на
// сервере); Ф.И.О. — руководитель из профиля.
const notice130Open = ref(false)
const obligationOpen = ref(false)
const openDtForm = async (which: 'notice130' | 'obligation') => {
  if (!(await dt.saveForAction(true))) return
  if (which === 'notice130') notice130Open.value = true
  else obligationOpen.value = true
}
// Как печатает сервер: наименование гр. 14 — с БИН гр. 14 (пустой — без БИН); гр. 14 пуста — наименование и БИН из
// профиля клиента. Не смешивать поля из разных источников (ревью 23.10.2026).
const formsDeclarant = computed(() => (form.declarantName?.trim()
  ? { name: form.declarantName.trim(), bin: form.declarantBin?.trim() || null }
  : { name: clientProfile.value?.companyName || null, bin: clientProfile.value?.bin || null }))
const alpha2ByCode = computed(() => new Map(countryOptions.value.map((c) => [c.value, c.alpha2])))
const countryOf = (code: string) => alpha2ByCode.value.get(code) ?? null
/** Строки гр. 44 01416 после уведомления — в форму (сохранит автосейв); название вида — из классификатора 2009. */
const onNotice130Doc44 = async (entries: Notice130Doc44Entry[]) => {
  if (!editable.value || !entries.length) return
  const kinds = await classifiers.load('2009').catch(() => [])
  const name = kinds.find((k) => k.code === NOTICE130_DOC_CODE)?.nameRu || NOTICE130_DOC_NAME
  form.doc44Items ??= []
  const { added, updated } = upsertNotice130Doc44(form.doc44Items, entries, name, form.goodsItems.length)
  message.info(t('broker.dt.forms.notice.doc44Done', { added, updated }))
}
// Номера обязательств, сформированных на этой странице (страница — одна ДТ): строка 08999 с таким номером — точно
// обязательство (повторное формирование её обновит, а не спросит и не добавит вторую).
const obligationNumbers = new Set<string>()
const knownObligationNumbers = () => [...obligationNumbers]
/**
 * Обязательство сформировано — строка обязательства в гр. 44: номер = исх. №, дата = дата обязательства (нет строки —
 * добавить). 08999 — общий код: если строка похожа на обязательство не наверняка (не «Б/Н» и не номер обязательства),
 * спросить — записать в неё или добавить отдельную строку (ревью 23.10.2026: иначе перетирался чужой документ).
 */
const onObligationDoc44 = async (doc: { number: string | null; date: string }) => {
  if (!editable.value) return
  const kinds = await classifiers.load('2009').catch(() => [])
  const name = kinds.find((k) => k.code === OBLIGATION_DOC_CODE)?.nameRu || OBLIGATION_DOC_NAME
  const known = knownObligationNumbers()
  const apply = (choice?: 'overwrite' | 'add') =>
    applyObligationToDoc44((form.doc44Items ??= []), doc, conditionalReleaseGoods(form.goodsItems), name, { known, choice })
  const res = apply()
  if (typeof res === 'object') {
    const overwrite = await confirm({
      title: t('broker.dt.forms.obligation.overwriteTitle', { code: OBLIGATION_DOC_CODE, number: res.ask.docNumber?.trim() || '—' }),
      content: t('broker.dt.forms.obligation.overwriteText', { code: OBLIGATION_DOC_CODE }),
      okText: t('broker.dt.forms.obligation.overwriteOk'),
      cancelText: t('broker.dt.forms.obligation.overwriteAdd'),
    })
    // Пока спрашивали, ДТ могли закрыть для правки (сдача, смена версии) — тогда ничего.
    if (!editable.value) return
    apply(overwrite ? 'overwrite' : 'add')
  }
  obligationNumbers.add((doc.number ?? '').trim() || OBLIGATION_DEFAULT_NUMBER)
  message.info(t('broker.dt.forms.obligation.doc44Done', { code: OBLIGATION_DOC_CODE }))
}

// ---- 3б. D0122 (гр. 33) ↔ строка гр. 44 08999 (23.10.2026) ----
// У товара появился D0122 (правка гр. 33, «Применить к выбранным», импорт, копия товара) — в гр. 44 строка 08999
// (обязательство): нет — добавить («Б/Н», дата гр. А, признак 1, товары с D0122), есть — только дописать новые товары в
// привязку (номер, дату и вид, которые декларант мог править, не трогаем). Обязательство — не любая 08999 (общий код):
// «Б/Н», номер сформированного обязательства или привязка к товару с D0122 (findObligationDoc44); чужую 08999 не трогаем
// (ревью 23.10.2026). Срабатывает на ПОЯВЛЕНИЕ кода у товара (по ключу товара keyOf — перестановка не в счёт): удалённую
// вручную строку правило не возвращает, а убранный у всех товаров D0122 строку не удаляет — об обоих расхождениях
// предупреждение в «До подачи». Загрузка ДТ (applying) и просмотр — без правок.
let condRelKeys = new Set<number>()
watch(
  () => form.goodsItems.flatMap((g) => (hasConditionalReleaseCode(g) ? [keyOf(g)] : [])).join(','),
  (key) => {
    const before = condRelKeys
    condRelKeys = new Set(key ? key.split(',').map(Number) : [])
    if (dt.applying.value || !dt.editable.value) return
    const added = form.goodsItems.flatMap((g, i) => (hasConditionalReleaseCode(g) && !before.has(keyOf(g)) ? [i] : []))
    if (!added.length) return
    const name = classifiers.cache['2009']?.find((k) => k.code === OBLIGATION_DOC_CODE)?.nameRu || OBLIGATION_DOC_NAME
    form.doc44Items ??= []
    ensureObligationDoc44(form.doc44Items, { all: conditionalReleaseGoods(form.goodsItems), added }, name, form.submissionDate || null, knownObligationNumbers())
  },
  { immediate: true },
)

// ---- Разделение ЕТТ/ВТО ----
const splitOpen = ref(false)
// Решение владельца 16.10.2026: часть разделения повторно не делится — «Измените разделение из исходной ДТ»; у исходной
// (все товары, только просмотр) пункт — «Изменить разделение» (окно в режиме change), право — как у правки ДТ.
// Бывшая часть (исходную удалили) — обычная ДТ, но тоже не делится (сервер: 400), иначе снова цепочки.
const isSplitPart = computed(() => !!dt.lastServerDto.value && isLiveSplitPart(dt.lastServerDto.value, kase.value?.declarations ?? []))
const isDetachedPart = computed(() => !!dt.lastServerDto.value && isDetachedSplitPart(dt.lastServerDto.value, kase.value?.declarations ?? []))
const splitMode = computed<'split' | 'change'>(() => (splitReplaced.value && !isSplitPart.value && !isDetachedPart.value ? 'change' : 'split'))
const noSplitRight = () => {
  const c = kase.value
  return c?.assignedDeclarantId && c.assignedDeclarantId !== user.value.userId ? t('broker.dt.header.splitAssigned') : t('broker.dt.header.splitRole')
}
const splitInfo = computed<{ show: boolean; reason: string; label?: string }>(() => {
  const show = !user.value.isClient
  if (isSplitPart.value) return { show, reason: t('broker.dt.header.splitPart') }
  if (isDetachedPart.value) return { show, reason: t('broker.dt.header.splitDetached') }
  if (splitMode.value === 'change') {
    return { show, label: t('broker.dt.header.changeSplit'), reason: kase.value && canEditDt(user.value, kase.value) ? '' : noSplitRight() }
  }
  if (form.goodsItems.length < 1) return { show, reason: t('broker.dt.header.splitNoGoods') }
  if (editable.value) return { show, reason: '' }
  return { show, reason: noSplitRight() }
})
const onSplit = async () => {
  if (splitInfo.value.reason) return
  // Подсказка и само разделение — по СОХРАНЁННОЙ ДТ.
  if (!(await dt.saveForAction())) return
  splitOpen.value = true
}
// Перед POST split — сохранить и снять отложенный автосейв: сервер сдвинет отметку исходной ДТ, такой PUT получил бы 409.
const saveBeforeSplit = async () => {
  const ok = await dt.saveForAction()
  dt.cancelAutosave()
  return ok
}
const onSplitDone = async (res: Import40SplitResult) => {
  // Сервер пересчитывает платежи новых ДТ; не по всем — в ДТ ВТО сразу откроются «Платежи» с расчётом (?calc=payments).
  if (!res.paymentsRecalculated) message.warning(t('broker.dt.split.notRecalculated'))
  if (res.replaced) {
    // «Изменить разделение»: остаёмся на исходной ДТ — плашка покажет новые части; платежи не досчитаны — в ДТ ВТО.
    message.success(t('broker.dt.split.changeDone'))
    if (res.paymentsRecalculated) {
      await dt.reload()
      return
    }
  } else {
    message.success(res.ettDeclarationId ? t('broker.dt.split.done') : t('broker.dt.split.vtoCreated'))
  }
  await router.push({
    path: `/import-40/${caseId}/dt/${res.vtoDeclarationId}`,
    query: res.paymentsRecalculated ? {} : { calc: 'payments' },
  })
}

// ---- Загрузка: справочники, «не найдено», ?calc=payments ----
// Страны ОКСМ; особые записи справочника — подписью КЕДЕН: «00 — неизвестна», Евросоюз «ЕС» — «EU — Евросоюз».
const countryList = ref<{ code: string; name: string; alpha2?: string | null }[]>([])
const countryOptions = computed<{ value: string; label: string; alpha2: string | null }[]>(() => countryList.value.map((c) => {
  const special = specialCountryKey(c.code)
  const label = special === 'unknown' ? t('broker.dt.countries.countryUnknown')
    : special === 'eu' ? t('broker.dt.countries.countryEu')
      : `${c.code} — ${c.name}`
  // Буквенный код особых записей — как в КЕДЕН (таблица товаров, Excel): «00», «EU».
  const alpha2 = special === 'unknown' ? '00' : special === 'eu' ? 'EU' : c.alpha2 ?? null
  return { value: c.code, label, alpha2 }
}))
const customsPostOptions = ref<{ value: string; label: string; parentCode?: string | null; parentName?: string | null }[]>([])
const customsDgds = ref<{ code: string; name: string }[]>([])
onMounted(async () => {
  classifiers.loadMany([...DT_CLASSIFIERS]).catch(() => message.warning(t('broker.dt.page.classifiersFailed')))
  // Виды документов гр. 44 — название строки 08999, которую добавляет правило D0122 (без справочника — встроенное).
  void classifiers.load('2009').catch(() => undefined)
  void rates.loadCurrencies()
  referencesApi.listCountries()
    // alpha2 — чтобы старый буквенный код стороны («KZ») показать и привести к цифровому ОКСМ (dtParties).
    .then((list) => { countryList.value = list })
    .catch(() => { /* селекты стран — без списка */ })
  // Имя поста — «57505 — ТАМОЖЕННЫЙ ПОСТ …»: value — ведущий код (для номера ДТ), label — строка справочника.
  // parentCode — ДГД поста (гр. 30 уходит в КЕДЕН этим кодом).
  referencesApi.listCustomsPosts()
    .then((posts) => {
      customsPostOptions.value = posts.map((p) => ({ value: p.name.match(/^\d+/)?.[0] ?? p.name, label: p.name, parentCode: p.parentCode, parentName: p.parentName }))
    })
    .catch(() => { /* код поста можно ввести вручную */ })
  referencesApi.listCustomsDgds({ silent: true })
    .then((list) => { customsDgds.value = list })
    .catch(() => { /* ДГД известны по постам; без списка — только посты */ })
  try {
    const types = [...(await referencesApi.listExpenseTypes())].sort((a, b) => a.sortOrder - b.sortOrder)
    expenseTypeOptions.value = types.map((x) => ({ value: x.code, label: x.nameRu }))
    expenseDistributionByCode.value = Object.fromEntries(types.map((x) => [x.code, x.distributionBase]))
    expenseDeductionByCode.value = Object.fromEntries(types.map((x) => [x.code, x.isDeduction]))
  } catch {
    /* таблица расходов не блокирует форму */
  }
})

watch(dt.notFound, (nf) => {
  if (!nf) return
  message.error(t('broker.dt.page.notFound'))
  // S-31 (30.10.2026): ДТ нет (старая ссылка) — карточка её заявки, а не общий список; нет и заявки — карточка скажет сама.
  void router.push(`/import-40/${encodeURIComponent(caseId)}`)
})

// Только что созданная ДТ ВТО (разделение): «Платежи» и сразу расчёт по ставкам ВТО (только при праве править).
let calcHandled = false
watch(() => dt.loading.value, (loading) => {
  if (loading || calcHandled || !form.id) return
  calcHandled = true
  if (route.query.calc !== 'payments') return
  const { calc: _drop, ...rest } = route.query
  void router.replace({ query: rest }).then(() => calcPayments())
})

// ---- Клавиатура: ⌘/Ctrl+S — сохранить, Alt+↑/↓ — соседний раздел ----
const dialogOpen = () =>
  confirmState.open || !!document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')
const onKey = (e: KeyboardEvent) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.code === 'KeyS' || e.key.toLowerCase() === 's')) {
    if (!editable.value || dt.loading.value || dialogOpen()) return
    e.preventDefault()
    void onSave()
    return
  }
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    if (dt.loading.value || dialogOpen()) return
    const target = e.target as HTMLElement | null
    if (target?.closest?.('textarea, [role="combobox"], [role="listbox"]')) return
    const next = adjacentSection(sectionKeys.value, pendingSection ?? active.value, e.key === 'ArrowDown' ? 1 : -1)
    if (!next) return
    e.preventDefault()
    void setSection(next)
  }
}

// Высота шапки ДТ — для липкой навигации и панели под ней.
const headerRef = ref<ComponentPublicInstance | null>(null)
const headerH = ref(96)
let headerObserver: ResizeObserver | null = null
watch(headerRef, (cmp) => {
  headerObserver?.disconnect()
  headerObserver = null
  const el = cmp?.$el as HTMLElement | undefined
  if (!el || typeof ResizeObserver === 'undefined') return
  headerObserver = new ResizeObserver(() => { headerH.value = el.offsetHeight || 96 })
  headerObserver.observe(el)
})
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  headerObserver?.disconnect()
})

// ДТС перечитывается при каждом входе в раздел (загрузку и сохранения ведут onLoaded/onSaved); идёт загрузка после
// сохранения — вход ждёт её, второго запроса нет.
watch(active, (k, prev) => { if (k === 'dts' && prev !== 'dts') void dts.refresh({ reuse: true }) })
// Справочник расходов — подписи статей добавочного листа ДТС.
const expenseLabels = computed(() => Object.fromEntries(expenseTypeOptions.value.map((o) => [String(o.value), o.label])))
// На «ДТС» правой колонки нет (добавочный лист — на всю ширину): «До подачи» — кнопкой в шапке и на широком экране.
const asideOff = computed(() => active.value === 'dts')
// На «Платежах» правая колонка — «Итого по видам» (≥ 1280), уже — карточка в разделе; «До подачи» — кнопкой в шапке.
const asideTotals = computed(() => active.value === 'payments')
// ≥ 1280 (xl): та же граница, что у правой колонки, — итоги рисуются в одном месте.
const WIDE_QUERY = '(min-width: 80rem)'
const wide = ref(false)
let wideQuery: MediaQueryList | null = null
const onWideChange = () => { wide.value = !!wideQuery?.matches }
onMounted(() => {
  if (typeof window.matchMedia !== 'function') return
  wideQuery = window.matchMedia(WIDE_QUERY)
  onWideChange()
  wideQuery.addEventListener?.('change', onWideChange)
})
onBeforeUnmount(() => wideQuery?.removeEventListener?.('change', onWideChange))
</script>

<template>
  <div class="flex min-w-0 flex-col" :style="{ '--dt-header-h': `${headerH}px` }" data-dt-page>
    <div v-if="dt.loading.value" class="flex flex-col gap-5 pt-5 lg:pt-6" aria-busy="true" :aria-label="t('broker.dt.page.loading')" data-dt-skeleton>
      <div class="flex flex-col gap-2.5">
        <ZSkeleton width="260px" height="13px" />
        <ZSkeleton width="min(340px, 80%)" height="26px" />
      </div>
      <div class="grid gap-6 md:grid-cols-[200px_minmax(0,1fr)] xl:grid-cols-[200px_minmax(0,1fr)_268px]">
        <div class="max-md:hidden"><ZSkeleton :lines="10" height="30px" /></div>
        <div class="flex flex-col gap-4">
          <ZSkeleton height="160px" />
          <ZSkeleton height="260px" />
        </div>
        <div class="max-xl:hidden"><ZSkeleton height="220px" /></div>
      </div>
    </div>

    <div v-else-if="dt.loadError.value" class="pt-5 lg:pt-6" data-dt-load-error-wrap>
      <div class="flex flex-wrap items-center gap-3 rounded-panel border border-line bg-surface px-5 py-4" role="alert" data-dt-load-error>
        <p class="m-0 min-w-0 flex-1 text-base text-ink-2">{{ t('broker.dt.page.loadError') }}</p>
        <ZButton size="sm" class="max-sm:h-11" data-dt-load-retry @click="dt.reload()">{{ t('broker.dt.page.retry') }}</ZButton>
      </div>
    </div>

    <template v-else-if="form.id">
      <DtHeaderBar
        ref="headerRef"
        :case-id="caseId"
        :case-number="kase?.number ?? null"
        :client-name="kase?.clientName ?? null"
        :number="form.declarationNumber || null"
        :title="ownTitle"
        :auto-title="autoTitle"
        :short-id="shortId"
        :rename="canManage ? renameDt : null"
        :forms="{ notice130: canManage, obligation: canManage }"
        :tag="tag"
        :editable="editable"
        :can-xml="canManage"
        :saving="dt.saving.value"
        :dirty="dt.dirty.value"
        :failed="!!dt.saveError.value || dt.conflict.value"
        :saved-at="dt.savedAt.value"
        :xml-loading="xmlLoading"
        :print-loading="printLoading"
        :docs-loading="docsLoading"
        :payments-loading="payments.loading.value"
        :split="splitInfo"
        :panel-toggle="{ show: true, count: readiness.loaded.value ? allItems.length : null, ratesOnly: !readinessOn, wide: asideOff || asideTotals }"
        @save="onSave"
        @calc-payments="calcPayments"
        @xml="onXml"
        @print="onPrint"
        @docs="onDocs"
        @split="onSplit"
        @open-panel="panelOpen = true"
        @notice130="openDtForm('notice130')"
        @obligation="openDtForm('obligation')"
      >
        <template #status>
          <DtKedenChip
            :case-id="caseId"
            :dt-id="dtId"
            :keden="kedenOfDt"
            :can-link="canManage"
            :post="form.submissionCustomsOfficeCode"
            :submission-date="form.submissionDate"
            @changed="onKedenChanged"
          />
          <DtCorridorChip
            v-if="corridorVisible"
            :case-id="caseId"
            :dt-id="dtId"
            :corridor="dtOfCase?.corridor"
            :set-at-utc="dtOfCase?.corridorSetAtUtc"
            :keden-corridor="kedenOfDt?.corridor"
            :can-edit="canManage"
          />
        </template>
      </DtHeaderBar>

      <div
        :class="[
          'grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-x-6 gap-y-4 pt-5 md:grid-cols-[200px_minmax(0,1fr)]',
          !asideOff && 'xl:grid-cols-[200px_minmax(0,1fr)_268px]',
        ]"
      >
        <DtSectionNav
          class="md:sticky md:top-[calc(var(--dt-header-h)+20px)] md:self-start"
          :sections="sectionKeys"
          :active="active"
          :marks="marks"
          :stale="staleSections"
          @select="setSection"
        />

        <div class="flex min-w-0 flex-col gap-4">
          <CaseCustomsRequests
            v-if="kase"
            :case-id="caseId"
            :status="kase.status"
            :list="customs.list.value"
            :declarations="[]"
            :declaration-id="dtId"
            :can-manage="canManageCustoms(auth)"
            :can-manage-border="canManageBorderCustoms(auth)"
            :can-remind="canRemindClient(auth)"
            :auto-create="customsAutoCreate"
            @changed="customs.reload()"
            @auto-opened="onCustomsAutoOpened"
          />
          <DtBanners
            :case-id="caseId"
            :readonly-reason="roReason"
            :assigned-name="kase?.assignedDeclarantName ?? null"
            :stage="stage"
            :split="split"
            :can-change-split="splitMode === 'change' && !splitInfo.reason"
            :resplit="isSplitPart"
            :conflict="dt.conflict.value && editable"
            :save-error="editable ? dt.saveError.value : null"
            :saving="dt.saving.value"
            @reload="onReload"
            @retry="onSave"
            @change-split="onSplit"
          />

          <DtConditionalRelease
            v-if="condRelDt && kase"
            :case-id="caseId"
            :dt="condRelDt"
            :case-status="kase.status"
            :can-edit="canEditDt(user, kase)"
            :can-obligation="canManage"
            @obligation="openDtForm('obligation')"
          />

          <div
            ref="sectionsHost"
            class="min-w-0 rounded-panel border border-line bg-surface p-4 sm:p-5 [&_[data-dt-flash]]:rounded-field [&_[data-dt-flash]]:shadow-focus"
            :data-dt-section="active"
          >
            <KeepAlive>
              <SectionNumber
                v-if="active === 'number'"
                :form="form"
                :readonly="!editable"
                :post-options="customsPostOptions"
              />
              <SectionGeneral
                v-else-if="active === 'general'"
                :form="form"
                :readonly="!editable"
                :totals="legacyTotals"
              />
              <SectionParties
                v-else-if="active === 'parties'"
                :form="form"
                :readonly="!editable"
                :country-options="countryOptions"
                :client-profile="clientProfile"
              />
              <SectionCountries
                v-else-if="active === 'countries'"
                :form="form"
                :readonly="!editable"
                :country-options="countryOptions"
              />
              <SectionTransport
                v-else-if="active === 'transport'"
                :form="form"
                :readonly="!editable"
                :case-rail="caseIsRail(kase)"
              />
              <SectionFinance
                v-else-if="active === 'finance'"
                :form="form"
                :readonly="!editable"
                :customs-value="totals.customsValueKzt.value"
                :customs-value-from-server="totals.customsValueFromServer.value"
                :currency-options="rates.currencyOptions.value"
                :deal-rate="rates.dealRate.value"
                :expense-type-options="expenseTypeOptions"
                :expense-distribution-by-code="expenseDistributionByCode"
                :expense-deduction-by-code="expenseDeductionByCode"
                :recalc="payments.customsResult.value"
                :recalc-loading="payments.customsLoading.value"
                :can-change-rate-type="editable"
                @calc-customs-value="payments.calcCustomsValue()"
              />
              <SectionCustoms
                v-else-if="active === 'customs'"
                :form="form"
                :readonly="!editable"
                :post-options="customsPostOptions"
                :dgds="customsDgds"
              />
              <SectionGoods
                v-else-if="active === 'goods'"
                :model="goods"
                :currency="form.currency || null"
                :dt-number="form.declarationNumber || null"
                :readonly="!editable"
                :country-options="countryOptions"
                :payments-loading="payments.loading.value"
                :editor-context="goodsEditorContext"
                :save-state="goodsSaveState"
                :from-docs="docsIntoAllowed"
                :from-docs-busy="docsInto.busy.value || docsInto.loadingFiles.value"
                @calc-payments="calcPayments"
                @from-docs="docsInto.open"
                @imported="saveAfterImport"
              />
              <SectionPayments
                v-else-if="active === 'payments'"
                :form="form"
                :payments="payments"
                :goods="goods"
                :readonly="!editable"
                :totals-inline="!wide"
                @open-goods="openGoodsFromPayments"
              />
              <SectionDocs
                v-else-if="active === 'docs'"
                :form="form"
                :readonly="!editable"
                :contract="dtContract"
              />
              <!-- GET …/dts — только декларанту: раздел не рендерится вовсе (не просто скрыт). Данные — общий загрузчик. -->
              <SectionDts
                v-else-if="active === 'dts' && canManage"
                :form="form"
                :readonly="!editable"
                :dts="dts"
                :expense-labels="expenseLabels"
                @open-panel="panelOpen = true"
              />
              <SectionClosing
                v-else-if="active === 'closing'"
                :form="form"
                :readonly="!editable"
              />
            </KeepAlive>
          </div>
        </div>

        <aside v-if="!asideOff" class="hidden xl:sticky xl:top-[calc(var(--dt-header-h)+20px)] xl:block xl:self-start" data-dt-panel-aside>
          <template v-if="asideTotals">
            <PaymentsTotalsCard v-if="wide" :form="form" :payments="payments" :editable="editable" />
          </template>
          <DtReadinessPanel
            v-else
            :enabled="readinessOn"
            :loaded="readiness.loaded.value"
            :items="allItems"
            :warnings="panelWarnings"
            :blank="readiness.blank.value"
            :rates="panelRates"
            :rates-date="form.submissionDate ?? null"
            :nb-unavailable="rates.nbUnavailable.value"
            @go="goTo"
          />
        </aside>
      </div>

      <ZDrawer v-model:open="panelOpen" :title="readinessOn ? t('broker.dt.panel.title') : t('broker.dt.panel.rates')" :width="340" data-dt-panel-drawer>
        <DtReadinessPanel
          :enabled="readinessOn"
          :loaded="readiness.loaded.value"
          :items="allItems"
          :warnings="panelWarnings"
          :blank="readiness.blank.value"
          :rates="panelRates"
          :rates-date="form.submissionDate ?? null"
          :nb-unavailable="rates.nbUnavailable.value"
          @go="goTo"
        />
      </ZDrawer>

      <DtSplitModal
        v-model:open="splitOpen"
        :case-id="caseId"
        :dt-id="dtId"
        :goods-count="form.goodsItems.length"
        :mode="splitMode"
        :save="saveBeforeSplit"
        @done="onSplitDone"
      />
      <template v-if="docsIntoAllowed">
        <ExtractDocsModal
          v-model:open="docsInto.pickOpen.value"
          target="existing"
          :files="docsInto.files.value"
          :busy="docsInto.busy.value"
          :default-ids="docsInto.defaults.value.ids"
          :new-ids="docsInto.defaults.value.newIds"
          :since-known="docsInto.defaults.value.known"
          @submit="docsInto.submit"
        />
        <DocsIntoDtModal
          :open="docsInto.summaryOpen.value"
          :plan="docsInto.plan.value"
          :remarks="docsInto.remarks.value"
          :critical="docsInto.criticalRemarks.value"
          :history-hs="docsInto.historyHs.value"
          :hs-guess="docsInto.hsGuess.value"
          :conflicts="docsInto.extractionConflicts.value"
          :mode="docsInto.mode.value"
          :existing-goods="form.goodsItems.length"
          @update:mode="docsInto.setMode"
          @update:open="(v: boolean) => { if (!v) docsInto.close() }"
          @apply="docsInto.apply"
        />
      </template>
      <template v-if="canManage">
        <DtNotice130Modal
          v-model:open="notice130Open"
          :case-id="caseId"
          :dt-id="dtId"
          :goods="form.goodsItems"
          :currency="form.currency || null"
          :declarant="formsDeclarant"
          :director-name="clientProfile?.directorName || null"
          :country-of="countryOf"
          :can-add-doc44="editable"
          @doc44="onNotice130Doc44"
        />
        <DtObligationModal
          v-model:open="obligationOpen"
          :case-id="caseId"
          :dt-id="dtId"
          :director-name="clientProfile?.directorName || null"
          :can-add-doc44="editable"
          @doc44="onObligationDoc44"
        />
      </template>
    </template>
  </div>
</template>
