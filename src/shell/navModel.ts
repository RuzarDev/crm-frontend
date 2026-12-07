import type { useAuthStore } from '@/stores/auth'

// Модель меню новых оболочек (спека редизайна §5). Видимость — перенос из прежней оболочки на AntD один к одному;
// разделы, которые спека объединяет, — одна строка меню и вкладки-ссылки в шапке (pages).
export type NavIcon =
  | 'home' | 'requests' | 'transit' | 'packages' | 'keden' | 'clients' | 'sales' | 'finance' | 'analytics'
  | 'references' | 'settings' | 'shipments' | 'plus' | 'documents' | 'invoices' | 'search' | 'rates' | 'npa' | 'company' | 'contracts'
  | 'declarations'

export interface NavPage { key: string; to: string; labelKey: string; match?: string[] }
export interface NavSection {
  key: string
  labelKey: string
  icon: NavIcon
  pages: NavPage[]
  /** Действие (например, мастер «Оформить поставку»), а не раздел: никогда не подсвечивается. Его страницы
   *  (match) перебивают более короткий префикс раздела — на /import-40/new не горит ни один пункт. */
  action?: boolean
  badge?: 'attention'
  dot?: boolean
}
export interface NavGroup { key: string; labelKey: string | null; sections: NavSection[] }
// personal — личный раздел «Профиль · Уведомления» (меню аватара): вкладки в шапке, в боковом меню и в allSections его нет.
export interface NavModel { groups: NavGroup[]; bottom: NavSection[]; personal: NavSection }

export interface NavAccess {
  role: string
  hasPermission: (p: string) => boolean
  clientHasModule: (m: 'import40' | 'transit') => boolean
  canUseImport40: boolean
  canUseSales: boolean
  isFinanceOnly: boolean
  registrationIncomplete: boolean
}

type PageDef = NavPage & { when: boolean }
const page = (key: string, to: string, labelKey: string, when: boolean, match?: string[]): PageDef =>
  ({ key, to, labelKey, when, match })

const section = (s: Omit<NavSection, 'pages'> & { pages: PageDef[] }): NavSection | null => {
  const pages = s.pages.filter((p) => p.when).map(({ when: _w, ...p }) => p)
  return pages.length ? { ...s, pages } : null
}
const group = (key: string, labelKey: string | null, sections: (NavSection | null)[]): NavGroup | null => {
  const list = sections.filter((s): s is NavSection => !!s)
  return list.length ? { key, labelKey, sections: list } : null
}
const personalSection = (): NavSection => ({
  key: 'personal', labelKey: 'shell.nav.personal', icon: 'settings', pages: [
    { key: 'profile', to: '/profile', labelKey: 'shell.page.profile' },
    { key: 'notifications', to: '/notifications', labelKey: 'shell.page.notifications' },
  ],
})
const model = (groups: (NavGroup | null)[], bottom: (NavSection | null)[]): NavModel => ({
  groups: groups.filter((g): g is NavGroup => !!g),
  bottom: bottom.filter((s): s is NavSection => !!s),
  personal: personalSection(),
})

export function buildBrokerNav(a: NavAccess): NavModel {
  const role = (a.role || '').trim().toLowerCase()
  const admin = role === 'administrator'
  const fo = a.isFinanceOnly
  const p = a.hasPermission
  // Старый пункт «ТН ВЭД» (группа references): та же проверка, что и requiresReferences в роутере.
  const tnved = !fo && (admin || p('references.read'))

  return model(
    [
      group('main', null, [
        // Дашборд + Уведомления (колокольчик) → Главная.
        section({ key: 'home', labelKey: 'shell.nav.home', icon: 'home', badge: 'attention', pages: [
          page('home', '/home', 'shell.nav.home', true, ['/home', '/dashboard']),
        ] }),
      ]),
      group('operations', 'shell.group.operations', [
        section({ key: 'requests', labelKey: 'shell.nav.requests', icon: 'requests', pages: [
          page('requests', '/import-40', 'shell.page.requests', a.canUseImport40 && !fo),
          page('manage', '/import-40/manage', 'shell.page.manage', p('import40.assign')),
          page('registry', '/requests-registry', 'shell.page.registry', admin),
          // Логист (экспедитор): Импорт 40 своих клиентов — только чтение (17.10).
          page('expeditorImport40', '/expeditor/import-40', 'shell.page.expeditorImport40', !fo && role === 'expeditor'),
        ] }),
        section({ key: 'transit', labelKey: 'shell.nav.transit', icon: 'transit', pages: [
          page('transit', '/reestr', 'shell.nav.transit', !fo && (admin || (role !== 'client' && p('reestr.read')))),
        ] }),
        // Авто-транзит (16.11.2026): значок «транзита» — уже грузовик (PhTruck).
        section({ key: 'autoTransit', labelKey: 'shell.nav.autoTransit', icon: 'transit', pages: [
          page('autoTransit', '/auto-transit', 'shell.nav.autoTransit', !fo && role !== 'client' && (admin || p('autotransit.read'))),
        ] }),
        section({ key: 'packages', labelKey: 'shell.nav.packages', icon: 'packages', pages: [
          page('packages', '/document-packages', 'shell.nav.packages', !fo && (admin || role === 'expeditor' || p('packages.manage'))),
        ] }),
        section({ key: 'keden', labelKey: 'shell.nav.keden', icon: 'keden', pages: [
          page('kedenDeclarations', '/keden', 'shell.page.kedenDeclarations', admin),
          page('kedenStatuses', '/keden-status', 'shell.page.kedenStatuses',
            !fo && !admin && (role === 'expeditor' || (role !== 'client' && (p('reestr.read') || p('import40.read'))))),
        ] }),
      ]),
      group('business', 'shell.group.business', [
        section({ key: 'clients', labelKey: 'shell.nav.clients', icon: 'clients', pages: [
          page('clientsList', '/clients', 'shell.page.clientsList', role !== 'client' && (admin || p('clients.read'))),
          page('clientDocuments', '/client-documents', 'shell.page.clientDocuments', p('clients.read') && role !== 'client'),
        ] }),
        section({ key: 'sales', labelKey: 'shell.nav.sales', icon: 'sales', pages: [
          page('sales', '/sales', 'shell.nav.sales', a.canUseSales),
        ] }),
        section({ key: 'finance', labelKey: 'shell.nav.finance', icon: 'finance', pages: [
          page('financeOverview', '/finance', 'shell.page.financeOverview', p('finance.read')),
          page('billing', '/billing', 'shell.page.billing', p('finance.read') && role !== 'client'),
        ] }),
        section({ key: 'analytics', labelKey: 'shell.nav.analytics', icon: 'analytics', pages: [
          page('analytics', '/analytics', 'shell.page.analyticsOverview', p('analytics.read')),
          page('representativeReport', '/analytics/representative-report', 'shell.page.representativeReport', p('analytics.read')),
        ] }),
      ]),
      group('knowledge', 'shell.group.knowledge', [
        // Шесть вкладок по доскам волны 5а. «Аналитика ТН ВЭД» — вид «Статистика» в «Изменениях» (/tnved/analytics
        // перенаправляет). «Данные системы»: администратору — /references, сотруднику с tnved.manage — только
        // синхронизация ТН ВЭД (/tnved/sync; раньше пункт «Настроек»), видимость та же, что была у каждого пункта.
        section({ key: 'references', labelKey: 'shell.nav.references', icon: 'references', pages: [
          page('tnvedTree', '/tnved/tree', 'shell.page.tnvedTree', tnved),
          page('currencies', '/tnved/currencies', 'shell.page.currencies', tnved),
          page('npa', '/tnved/regulations', 'shell.page.npa', tnved),
          page('timeline', '/tnved/timeline', 'shell.page.timeline', tnved),
          // «Обновления ЕЭК» — по праву tnved.manage (как сервер), в группе ТН ВЭД — при доступе к справочникам.
          page('eecUpdates', '/tnved/eec', 'shell.page.eecUpdates', tnved && p('tnved.manage')),
          // «Национальные перечни» (17.10): смотрят все со справочниками, меры ведёт tnved.manage (кнопки на экране).
          page('nationalLists', '/tnved/national-lists', 'shell.page.nationalLists', tnved),
          // «Слежение за актами» (07.12.2026): новые редакции актов «Әділет» — tnved.manage, как сервер.
          page('legalWatch', '/tnved/legal-watch', 'shell.page.legalWatch', tnved && p('tnved.manage')),
          page('dtGuide', '/dt-guide', 'shell.page.dtGuide', !fo && (admin || p('import40.declarant'))),
          page('systemData', admin ? '/references' : '/tnved/sync', 'shell.page.systemData', admin || (tnved && p('tnved.manage')),
            ['/references', '/tnved/sync']),
        ] }),
      ]),
    ],
    [
      section({ key: 'settings', labelKey: 'shell.nav.settings', icon: 'settings', pages: [
        // Пять вкладок (волна 5б). Права — как на сервере: организацию смотрят finance.read | finance.write | users.write.
        page('team', '/settings/team', 'shell.page.team', p('users.read')),
        page('roles', '/settings/roles', 'shell.page.roles', p('users.read')),
        page('organization', '/settings/organization', 'shell.page.organization',
          p('finance.read') || p('finance.write') || p('users.write')),
        // Нормы этапов (хронометраж 17.10): правит руководитель отдела (import40.assign) и администратор — как сервер.
        page('stageNorms', '/settings/stage-norms', 'shell.page.stageNorms', p('import40.assign')),
        // Авто-транзит (очередь 3): обеспечение и гр. 44 черновика ПИ — с правом autotransit.manage, как сервер.
        page('autoTransitSettings', '/settings/auto-transit', 'shell.page.autoTransitSettings', !fo && p('autotransit.manage')),
        page('ai', '/settings/ai', 'shell.page.ai', admin),
        page('audit', '/settings/audit', 'shell.page.audit', admin),
        page('system', '/settings/system', 'shell.page.system', p('endpoints.read')),
      ] }),
    ],
  )
}

export function buildClientNav(a: NavAccess): NavModel {
  const imp = a.clientHasModule('import40')
  const tr = a.clientHasModule('transit')
  return model(
    [
      group('main', null, [
        // 02.11.2026, пакет K (владелец: «заявка при закрытии исчезает»): «Мои поставки» — весь список с вкладками
        // (/import-40, и завершённые), а сводка /home — своим пунктом «Главная», как у сотрудника. Значок «Нужно от вас»
        // — у «Главной»: там этот блок.
        section({ key: 'home', labelKey: 'shell.nav.home', icon: 'home', badge: 'attention', pages: [
          page('home', '/home', 'shell.nav.home', imp, ['/home', '/dashboard']),
        ] }),
        section({ key: 'shipments', labelKey: 'shell.client.shipments', icon: 'shipments', pages: [
          page('shipments', '/import-40', 'shell.client.shipments', imp),
        ] }),
        section({ key: 'newShipment', labelKey: 'shell.client.newShipment', icon: 'plus', action: true, pages: [
          page('newShipment', '/import-40/new', 'shell.client.newShipment', imp, ['/import-40/new']),
        ] }),
        // «Мои декларации» (02.11.2026, пакет K): ДТ всех поставок, поданные в КЕДЕН.
        section({ key: 'declarations', labelKey: 'shell.client.declarations', icon: 'declarations', pages: [
          page('declarations', '/declarations', 'shell.client.declarations', imp),
        ] }),
        section({ key: 'transit', labelKey: 'shell.client.transit', icon: 'transit', pages: [
          page('transit', '/reestr', 'shell.client.transit', tr, ['/reestr', ...(imp ? [] : ['/home', '/dashboard'])]),
        ] }),
        section({ key: 'kedenStatuses', labelKey: 'shell.client.kedenStatuses', icon: 'keden', pages: [
          page('kedenStatuses', '/keden-status', 'shell.client.kedenStatuses', tr),
        ] }),
        section({ key: 'documents', labelKey: 'shell.client.documents', icon: 'documents', pages: [
          // С модулем Импорт 40 — общий список «Документы» (компания + файлы поставок), иначе — документы транзита.
          page('documents', '/documents', 'shell.client.documents', imp, ['/documents', '/my-documents']),
          page('documents', '/my-documents', 'shell.client.documents', tr && !imp),
        ] }),
        section({ key: 'invoices', labelKey: 'shell.client.invoices', icon: 'invoices', pages: [
          page('invoices', '/billing', 'shell.client.invoices', imp),
        ] }),
        // Внешнеторговые контракты и валютный контроль (17.10): остаток, оплаты, сроки репатриации и УНК.
        section({ key: 'contracts', labelKey: 'shell.client.contracts', icon: 'contracts', pages: [
          page('contracts', '/contracts', 'shell.client.contracts', imp),
          // Перевозчики (очередь 4): вкладка того же раздела — договоры перевозки и счета за фрахт.
          page('carriers', '/carriers', 'shell.client.carriers', imp),
        ] }),
      ]),
      group('tools', 'shell.group.tools', [
        section({ key: 'tnvedPick', labelKey: 'shell.client.tnvedPick', icon: 'search', pages: [
          page('tnvedPick', '/tnved/tree', 'shell.client.tnvedPick', true),
        ] }),
        section({ key: 'rates', labelKey: 'shell.client.rates', icon: 'rates', pages: [
          page('rates', '/tnved/currencies', 'shell.client.rates', true),
        ] }),
        section({ key: 'npa', labelKey: 'shell.client.npa', icon: 'npa', pages: [
          page('npa', '/tnved/regulations', 'shell.client.npa', true),
        ] }),
      ]),
    ],
    [
      section({ key: 'company', labelKey: 'shell.client.company', icon: 'company', dot: a.registrationIncomplete, pages: [
        page('company', '/import-40/company', 'shell.client.company', imp),
      ] }),
    ],
  )
}

export const allSections = (m: NavModel): NavSection[] => [...m.groups.flatMap((g) => g.sections), ...m.bottom]
const resolvable = (m: NavModel): NavSection[] => [...allSections(m), m.personal]
export const sectionHref = (s: NavSection): string => s.pages[0].to

const pathOf = (to: string) => to.split('?')[0]
const matches = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`)

// Самый длинный подходящий префикс среди всех вкладок — /import-40/manage сильнее /import-40,
// /keden-status не совпадает с /keden (граница по «/»).
export function resolveActive(m: NavModel, path: string): { section: NavSection; page: NavPage } | null {
  let best: { section: NavSection; page: NavPage; len: number } | null = null
  for (const s of resolvable(m)) {
    for (const pg of s.pages) {
      // У действия в счёт идут только явные match: его адрес сам по себе не раздел.
      for (const pre of pg.match ?? (s.action ? [] : [pathOf(pg.to)])) {
        if (matches(path, pre) && (!best || pre.length > best.len)) best = { section: s, page: pg, len: pre.length }
      }
    }
  }
  return best && !best.section.action ? { section: best.section, page: best.page } : null
}

// Страница-вкладка раздела (её адрес — ровно адрес вкладки), а не вложенная: карточка клиента /clients/:id,
// заявка /import-40/:id, ДТ. На вложенных вкладки раздела не рисуем (30.10.2026, аудит S-1): «Документы» в шапке
// карточки клиента выглядели вкладкой этой карточки, а вели в общий реестр всех клиентов.
export function isSectionPage(m: NavModel, path: string): boolean {
  return resolvable(m).some((s) => s.pages.some((pg) => (pg.match ?? [pathOf(pg.to)]).includes(path)))
}

// Путь для меню: «Компания клиента» сотрудника, открытая из карточки клиента (?client=), — часть раздела
// «Клиенты», а не «Заявки» (префикс /import-40; 30.10.2026, аудит S-5).
export function navPathOf(path: string, query: Record<string, unknown>): string {
  const client = query.client
  if (path === '/import-40/company' && typeof client === 'string' && client) return `/clients/${encodeURIComponent(client)}`
  return path
}

export const navAccessFromStore = (auth: ReturnType<typeof useAuthStore>, registrationIncomplete: boolean): NavAccess => ({
  role: auth.role || '',
  hasPermission: (p) => auth.hasPermission(p),
  clientHasModule: (m) => auth.clientHasModule(m),
  canUseImport40: auth.canUseImport40,
  canUseSales: auth.canUseSales,
  isFinanceOnly: auth.isFinanceOnly,
  registrationIncomplete,
})
