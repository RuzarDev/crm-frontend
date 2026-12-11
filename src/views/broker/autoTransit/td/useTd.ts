import { computed, nextTick, reactive, ref, shallowRef, toRaw, watch, type ComputedRef, type Ref } from 'vue'
import { getDeclaration, saveDeclaration, type CopyMatch, type DeclarationData, type DeclarationMissing, type DeclarationResponse, type FieldCheck } from '@/api/autoTransit'
import type { ReestrGoodsItemInput } from '@/types/api'
import { i18n } from '@/i18n'
import { message } from '@/ui/message'
import { useGoodsTotalsSync, writeGoodsTotals } from '@/views/broker/transit/record/goodsTotalsSync'
import { assignDraft, changedSections, mergeDrafts, type RecordDraft, type SectionKey } from '@/views/broker/transit/record/recordModel'
import {
  TD_SECTIONS, applyCopy, dataExtras, dataToAuto, dataToDraft, draftToData, toRepresentative, totalsMismatch, type AutoPart, type TdSectionKey, type TotalsRow,
} from './tdModel'
import { mergeFromDocuments, type GoodsMode, type PartyClash } from './fromDocs'
import { groupGoodsByCode } from './goodsGroup'

/** Почему ТД не сохранилась — ключ broker.autoTransit.td.error.*. invalid — 400 «данные не читаются» / нет версии. */
export type TdSaveError = 'conflict' | 'submitted' | 'archived' | 'tooLarge' | 'invalid' | 'forbidden' | 'unknown'

export interface Td {
  draft: RecordDraft
  response: Ref<DeclarationResponse | null>
  readOnly: ComputedRef<boolean>
  isDraft: ComputedRef<boolean>
  missing: ComputedRef<DeclarationMissing[]>
  version: ComputedRef<number | null>
  loading: Ref<boolean>
  notFound: Ref<boolean>
  loadError: Ref<boolean>
  reloading: Ref<boolean>
  saving: Ref<boolean>
  saveError: Ref<TdSaveError | null>
  dirty: ComputedRef<boolean>
  /** Изменённые разделы (с «Машины и водитель» — vehicles). */
  changed: ComputedRef<TdSectionKey[]>
  /** Машины и водитель ПИ (очередь 3): правятся на месте разделом TdSectionVehicles. */
  auto: AutoPart
  /** Расхождения итогов товаров (текущих правок формы) и партии; пусто — сходятся или сравнивать не с чем. */
  totals: ComputedRef<TotalsRow[]>
  /** Сверка полей (03.12.2026): из последнего GET, после «Заполнить из документов» — из его ответа. */
  checks: Ref<FieldCheck[]>
  /** Несохранённые правки этой вкладки, пережившие перезагрузку или повторный вход (время сохранения, мс); null — нет. */
  recoverable: Ref<number | null>
  restoreLocal(): void
  discardLocal(): void
  load(): Promise<void>
  save(): Promise<boolean>
  reload(): Promise<void>
  revert(): void
  /**
   * Подставить прошлую ТД (applyCopy) в черновик на месте; не сохраняет. matchedBy — по чему подошёл источник
   * (чужой получатель и пост не переносятся). С товарами — итоги «Основного» пересчитываются по скопированным товарам.
   */
  applyCopy(source: Partial<DeclarationData>, withGoods: boolean, matchedBy?: readonly CopyMatch[] | null): void
  /**
   * «Заполнить из документов» (очередь 3): пустое заполняется, товары — заменить или добавить, итоги — по итоговым товарам;
   * не сохраняет. Возвращает стороны документа, которые не совпали со сторонами формы (форма не тронута).
   */
  applyFromDocuments(data: Partial<DeclarationData>, mode: GoodsMode): PartyClash[]
  /** Сгруппировать товары по коду (03.12.2026); число позиций (гр. 5) — по новому списку, итоги не меняются. */
  groupGoods(): void
  /** Вернуть товары по строкам документа (отмена автогруппировки, 10.12.2026); итоги «Основного», кроме числа позиций, не меняются. */
  setGoods(goods: ReestrGoodsItemInput[]): void
}

const statusOf = (e: unknown): number | undefined => (e as { response?: { status?: number } })?.response?.status
const codeOf = (e: unknown): string => String((e as { response?: { data?: { code?: unknown } } })?.response?.data?.code ?? '')
const plain = <T>(v: T): T => structuredClone(toRaw(v))

function saveErrorOf(e: unknown): TdSaveError {
  const status = statusOf(e)
  if (status === 409) {
    const code = codeOf(e)
    return code === 'submitted' || code === 'archived' ? code : 'conflict'
  }
  if (status === 413) return 'tooLarge'
  if (status === 400) {
    // Сервер (7c905cb): 400 { error, errors: { goods | data | version: [текст] } }. goods — больше 999 товаров,
    // data с «2 МБ» — тело больше лимита; прочее (data не читается, нет version) — invalid.
    const data = (e as { response?: { data?: { error?: unknown; errors?: Record<string, unknown> } } })?.response?.data
    const errors = data?.errors ?? {}
    if ('goods' in errors) return 'tooLarge'
    const texts = [data?.error, ...Object.values(errors).flat()].map((x) => String(x ?? '')).join(' ')
    return /2\s*МБ|2\s*MB/i.test(texts) ? 'tooLarge' : 'invalid'
  }
  if (status === 403) return 'forbidden'
  return 'unknown'
}

/**
 * Загрузка и сохранение ТД партии: GET …/declaration (сохранённая ТД или черновик из машины и партии), PUT целиком
 * с версией партии. По образцу useTransitRecord:
 * - dirty — черновик отличается от снимка (снимок — после nextTick, когда разделы применили свои значения);
 * - 409 conflict: введённое остаётся; reload() кладёт несохранённые правки поверх свежей версии (mergeDrafts) —
 *   после этого можно сохранить снова, уже с новой версией;
 * - свежий ответ кладётся в черновик на месте (assignDraft): развёрнутые карточки и фокус не сбрасываются;
 * - итоги «Основного» пересчитываются только при правке товаров (useGoodsTotalsSync), не при загрузке.
 */
export function useTd(truckId: () => string, partyId: () => string): Td {
  const draft = reactive<RecordDraft>(dataToDraft(null))
  const auto = reactive<AutoPart>(dataToAuto(null))
  // Снимок машин и водителя — от чего шли правки (dirty, «Отменить», слияние при конфликте).
  const autoSnap = ref<string | null>(null)
  const setAuto = (a: AutoPart) => {
    auto.vehicles.splice(0, auto.vehicles.length, ...a.vehicles)
    Object.assign(auto.driver, a.driver)
    // Локальный черновик, сохранённый до 11.12.2026, представителя не держит — текущий не трогаем.
    if (a.representative) Object.assign(auto.representative, toRepresentative(a.representative))
    auto.rememberRepresentative = a.rememberRepresentative === true
  }
  const totals = useGoodsTotalsSync(() => draft.goods, () => draft.transit)
  const response = shallowRef<DeclarationResponse | null>(null)
  const loading = ref(false)
  const notFound = ref(false)
  const loadError = ref(false)
  const reloading = ref(false)
  const saving = ref(false)
  const saveError = ref<TdSaveError | null>(null)
  const snapshot = ref<string | null>(null)
  // Незнакомые поля верхнего уровня data последнего ответа: PUT заменяет ТД целиком — уходят обратно как были.
  let extras: Record<string, unknown> = {}
  const snapshotDraft = computed<RecordDraft | null>(() => (snapshot.value ? JSON.parse(snapshot.value) : null))
  let seq = 0
  let snapSeq = 0

  const setDraft = (d: RecordDraft, inPlace: boolean) => {
    if (inPlace) assignDraft(draft, d)
    else Object.assign(draft, d)
    totals.reset()
  }
  const setSnapshot = (value?: string | null) => {
    const my = ++snapSeq
    if (value !== undefined) {
      snapshot.value = value
      return
    }
    snapshot.value = null
    void nextTick(() => { if (my === snapSeq) snapshot.value = JSON.stringify(draft) })
  }

  // ---- Локальный черновик (аудит 09.12.2026) ----
  // Сессия истекла посреди заполнения → 401 → страница входа: несохранённая ПИ пропадала. Правки лежат в sessionStorage
  // этой вкладки (в форме есть данные водителя — закрытие вкладки их стирает), ключ — партия, годность — та же версия ПИ.
  const LOCAL_TTL_MS = 12 * 60 * 60 * 1000
  const localKey = () => `zircon.autoTransit.piDraft.${partyId()}`
  const recoverable = ref<number | null>(null)
  type LocalDraft = { version: number; at: number; draft: RecordDraft; auto: AutoPart }
  const readLocal = (): LocalDraft | null => {
    try {
      const v = JSON.parse(sessionStorage.getItem(localKey()) ?? 'null') as LocalDraft | null
      return v && typeof v.version === 'number' && typeof v.at === 'number' && v.draft && v.auto ? v : null
    } catch {
      return null
    }
  }
  const dropLocal = () => {
    try { sessionStorage.removeItem(localKey()) } catch { /* хранилище недоступно — нечего удалять */ }
  }
  const offerLocal = (fresh: DeclarationResponse) => {
    const v = readLocal()
    const ok = !!v && !fresh.readOnly && v.version === fresh.version && Date.now() - v.at < LOCAL_TTL_MS
      && (JSON.stringify(v.draft) !== JSON.stringify(dataToDraft(fresh.data)) || JSON.stringify(v.auto) !== JSON.stringify(dataToAuto(fresh.data)))
    recoverable.value = ok ? v!.at : null
    if (!ok) dropLocal()
  }
  const restoreLocal = () => {
    const v = readLocal()
    recoverable.value = null
    if (!v || readOnlyNow()) return
    setDraft(v.draft, true)
    setAuto(v.auto)
  }
  const discardLocal = () => {
    recoverable.value = null
    dropLocal()
  }

  /** Свежий ответ; base — от чего шли текущие правки (null — заменить черновик целиком). */
  const apply = (fresh: DeclarationResponse, base: RecordDraft | null, inPlace = false, baseAuto: string | null = null) => {
    response.value = fresh
    checks.value = fresh.checks ?? []
    saveError.value = null
    extras = dataExtras(fresh.data)
    const theirs = dataToDraft(fresh.data)
    const theirsAuto = dataToAuto(fresh.data)
    const theirsAutoJson = JSON.stringify(theirsAuto)
    // Машины и водитель целиком: свои правки (с базы) остаются, иначе — свежая версия. Водитель — отдельно от машин.
    if (!base || baseAuto === null) setAuto(theirsAuto)
    else {
      const mine = plain(auto)
      const was = JSON.parse(baseAuto) as AutoPart
      setAuto({
        vehicles: JSON.stringify(mine.vehicles) !== JSON.stringify(was.vehicles) ? mine.vehicles : theirsAuto.vehicles,
        driver: JSON.stringify(mine.driver) !== JSON.stringify(was.driver) ? mine.driver : theirsAuto.driver,
        representative: JSON.stringify(mine.representative) !== JSON.stringify(was.representative) ? mine.representative : theirsAuto.representative,
        // Флаг «запомнить» остаётся, только если его поставили после отправки (в отправленном его не было).
        rememberRepresentative: mine.rememberRepresentative === true && was.rememberRepresentative !== true,
      })
    }
    autoSnap.value = theirsAutoJson
    if (!base) {
      setDraft(theirs, inPlace)
      setSnapshot()
      return
    }
    const theirsJson = JSON.stringify(theirs)
    const merged = mergeDrafts(base, plain(draft), theirs)
    setDraft(merged, true)
    setSnapshot(JSON.stringify(merged) === theirsJson ? undefined : theirsJson)
  }

  const load = async () => {
    const my = ++seq
    response.value = null
    notFound.value = false
    loadError.value = false
    saveError.value = null
    reloading.value = false
    setSnapshot(null)
    extras = {}
    setDraft(dataToDraft(null), false)
    setAuto(dataToAuto(null))
    autoSnap.value = null
    if (!truckId() || !partyId()) return
    loading.value = true
    try {
      const fresh = await getDeclaration(truckId(), partyId())
      if (my !== seq) return
      apply(fresh, null)
      offerLocal(fresh)
    } catch (e) {
      if (my !== seq) return
      if ([404, 403, 400].includes(statusOf(e) ?? 0)) notFound.value = true
      else loadError.value = true
    } finally {
      if (my === seq) loading.value = false
    }
  }

  const reload = async () => {
    if (!response.value) return load()
    const base = snapshotDraft.value ?? plain(draft)
    const baseAuto = autoSnap.value ?? JSON.stringify(auto)
    const my = ++seq
    reloading.value = true
    try {
      const fresh = await getDeclaration(truckId(), partyId())
      if (my !== seq) return
      // Форма закрылась (ТД подана, машина в архиве): правки всё равно не сохранить — показываем то, что в базе.
      apply(fresh, fresh.readOnly ? null : base, true, baseAuto)
    } catch (e) {
      if (my !== seq) return
      if ([404, 403].includes(statusOf(e) ?? 0)) notFound.value = true
      else message.error(i18n.global.t('broker.autoTransit.td.reloadError'))
    } finally {
      if (my === seq) reloading.value = false
    }
  }

  const save = async (): Promise<boolean> => {
    const cur = response.value
    if (!cur || cur.readOnly || saving.value || reloading.value) return false
    const sent = plain(draft)
    const sentAuto = plain(auto)
    const my = seq
    saving.value = true
    try {
      const fresh = await saveDeclaration(truckId(), partyId(), {
        version: cur.version, data: draftToData(sent, extras, sentAuto),
        ...(sentAuto.rememberRepresentative ? { rememberRepresentative: true } : {}),
      })
      if (my !== seq) return true
      message.success(i18n.global.t('broker.autoTransit.td.saved'))
      // «Запомнить в списке фирмы»: ПИ сохранена, а список не пополнен — говорим почему.
      if (fresh.warnings?.includes('representatives_limit')) message.warning(i18n.global.t('broker.autoTransit.td.vehicles.representative.limit'), 10)
      else if (fresh.warnings?.includes('representative_not_remembered')) message.warning(i18n.global.t('broker.autoTransit.td.vehicles.representative.notRemembered'), 10)
      else if (fresh.representativeRemembered) message.success(i18n.global.t('broker.autoTransit.td.vehicles.representative.remembered'))
      // Правки, сделанные пока шёл запрос, остаются поверх ответа.
      apply(fresh, sent, false, JSON.stringify(sentAuto))
      return true
    } catch (e) {
      if (my === seq) saveError.value = saveErrorOf(e)
      return false
    } finally {
      saving.value = false
    }
  }

  const revert = () => {
    const snap = snapshotDraft.value
    if (snap) setDraft(structuredClone(snap), true)
    if (autoSnap.value) setAuto(JSON.parse(autoSnap.value) as AutoPart)
  }

  // Товары заменили целиком — setDraft сдвигает точку отсчёта наблюдателя итогов (reset), поэтому итоги «Основного»
  // пишутся здесь явно по итоговому списку (аудит 30.11). Копия: только число товаров (гр. 5) — места, брутто и стоимость
  // остаются от текущей партии (прошлая ТД — другой груз).
  const doApplyCopy = (source: Partial<DeclarationData>, withGoods: boolean, matchedBy?: readonly CopyMatch[] | null) => {
    if (readOnlyNow()) return
    setDraft(applyCopy(plain(draft), source, withGoods, matchedBy), true)
    if (withGoods) writeGoodsTotals(draft.goods, draft.transit, ['items'])
  }

  const doApplyFromDocuments = (data: Partial<DeclarationData>, mode: GoodsMode): PartyClash[] => {
    if (readOnlyNow()) return []
    const mixed = mode === 'add' && draft.goods.length > 0
    const merged = mergeFromDocuments(plain(draft), plain(auto), data, mode)
    setDraft(merged.draft, true)
    if (Array.isArray(data.goods) && data.goods.length) {
      if (mixed) {
        // К своим товарам добавили товары документов: итоги — по итоговому списку товаров.
        writeGoodsTotals(draft.goods, draft.transit)
      } else {
        // Товары формы — только из документов (10.12.2026, реальный пакет: строки таблицы с фото прочитаны не все, их сумма
        // 266 730 затирала «Итого» инвойса 301 083,5): места, брутто и стоимость — как в документе (сервер уже выбрал
        // «Итого» и предупредил о расхождении), по строкам — только то, чего в документе нет. Число товаров — по списку.
        const doc = (data.transit && typeof data.transit === 'object' ? data.transit : {}) as Record<string, unknown>
        const tr = draft.transit as unknown as Record<string, unknown>
        const bySum: ('places' | 'gross' | 'value')[] = []
        for (const [key, from] of [['cargoPlacesCount', 'places'], ['grossWeightKg', 'gross'], ['totalValue', 'value']] as const) {
          const v = doc[key]
          if (typeof v === 'number' && v > 0) tr[key] = v
          else bySum.push(from)
        }
        writeGoodsTotals(draft.goods, draft.transit, ['items', ...bySum])
      }
    }
    setAuto(merged.auto)
    return merged.partyClashes
  }

  const doGroupGoods = () => {
    if (readOnlyNow()) return
    const next = { ...plain(draft), goods: groupGoodsByCode(draft.goods) }
    setDraft(next, true)
    writeGoodsTotals(draft.goods, draft.transit, ['items'])
  }

  const doSetGoods = (goods: ReestrGoodsItemInput[]) => {
    if (readOnlyNow()) return
    setDraft({ ...plain(draft), goods: structuredClone(goods) }, true)
    writeGoodsTotals(draft.goods, draft.transit, ['items'])
  }

  const draftJson = computed(() => JSON.stringify(draft))
  const autoDirty = computed(() => autoSnap.value !== null && JSON.stringify(auto) !== autoSnap.value)
  const dirty = computed(() => (snapshot.value !== null && draftJson.value !== snapshot.value) || autoDirty.value)
  const changed = computed<TdSectionKey[]>(() => {
    const snap = snapshotDraft.value
    if (!dirty.value) return []
    const own: TdSectionKey[] = snap && draftJson.value !== snapshot.value
      ? changedSections(snap, draft).filter((k: SectionKey) => TD_SECTIONS.includes(k) || k === 'containers')
      : []
    if (!autoDirty.value) return own
    // Машины и водитель — раздел «Машины и водитель», представитель по доверенности — «Перевозчики» (11.12.2026);
    // оба — на своё место по порядку разделов страницы.
    const was = JSON.parse(autoSnap.value!) as AutoPart
    const set = new Set<TdSectionKey>(own)
    if (JSON.stringify(auto.vehicles) !== JSON.stringify(was.vehicles) || JSON.stringify(auto.driver) !== JSON.stringify(was.driver)) set.add('vehicles')
    if (JSON.stringify(auto.representative) !== JSON.stringify(was.representative) || !!auto.rememberRepresentative !== !!was.rememberRepresentative) set.add('carriers')
    const order = (k: TdSectionKey) => { const i = TD_SECTIONS.indexOf(k); return i < 0 ? TD_SECTIONS.length : i }
    return [...set].sort((a, b) => order(a) - order(b))
  })
  const totalsRows = computed(() => totalsMismatch(response.value?.totalsCheck, draft.goods))
  const checks = ref<FieldCheck[]>([])

  function readOnlyNow() { return response.value?.readOnly ?? true }

  // Правки пишутся в хранилище вкладки с задержкой; сохранили или отменили — запись убирается. Пока предлагается
  // восстановление, запись не трогаем: первая же своя правка означает «продолжаю без восстановления».
  let localTimer: ReturnType<typeof setTimeout> | undefined
  watch(() => [dirty.value, draftJson.value, autoDirty.value ? JSON.stringify(auto) : ''] as const, ([isDirty]) => {
    clearTimeout(localTimer)
    if (!response.value || readOnlyNow()) return
    if (!isDirty) {
      if (recoverable.value === null) dropLocal()
      return
    }
    recoverable.value = null
    localTimer = setTimeout(() => {
      try {
        sessionStorage.setItem(localKey(), JSON.stringify({
          version: response.value?.version ?? 0, at: Date.now(), draft: plain(draft), auto: plain(auto),
        } satisfies LocalDraft))
      } catch { /* переполнено или недоступно — работаем без локального черновика */ }
    }, 800)
  })

  watch(() => [truckId(), partyId()] as const, () => { recoverable.value = null; void load() }, { immediate: true })

  return {
    draft,
    response,
    readOnly: computed(() => response.value?.readOnly ?? true),
    isDraft: computed(() => response.value?.isDraft ?? false),
    missing: computed(() => response.value?.missing ?? []),
    version: computed(() => response.value?.version ?? null),
    loading, notFound, loadError, reloading, saving, saveError, dirty, changed, auto, totals: totalsRows, checks,
    recoverable, restoreLocal, discardLocal,
    load, save, reload, revert, applyCopy: doApplyCopy, applyFromDocuments: doApplyFromDocuments, groupGoods: doGroupGoods, setGoods: doSetGoods,
  }
}
