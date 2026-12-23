import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { enableAutoUnmount, mount, config, RouterLinkStub } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

const pushMock = vi.hoisted(() => vi.fn())
const replaceMock = vi.hoisted(() => vi.fn())
const backMock = vi.hoisted(() => vi.fn())
// общий спей тостов: компоненты не дублируют канал ошибок raise() (приказ 22.12, order:98)
const toastAddMock = vi.hoisted(() => vi.fn())
// reactive: тесты «Назад» меняют путь ПОСЛЕ mount — lastMainPath слушает watcher;
// как в настоящем роутере, адрес целиком (fullPath) следует за путём — его и запоминает «Назад»
const vue = await vi.hoisted(async () => await import('vue'))
const routeState = vue.reactive({
  path: '/admin', params: {} as Record<string, string>, query: {} as Record<string, string>,
  get fullPath() { return `${this.path}${Object.keys(this.query).length ? `?x=1` : ''}` } })

vi.mock('vue-router', () => ({
  useRoute: () => routeState,
  // resolve — ссылки «изучить» диалога аннулирования сессии (строятся при монтировании);
  // guard-хуки матрицы прав вне роутера регистрация опускается
  useRouter: () => ({
    push: pushMock, replace: replaceMock, back: backMock,
    currentRoute: { get value() { return { fullPath: routeState.fullPath } } },
    resolve: vi.fn(() => ({ href: '#' })),
  }),
  onBeforeRouteUpdate: () => undefined,
  onBeforeRouteLeave: () => undefined,
}))
vi.mock('../src/api/endpoints', () => ({
  // раздел «Стейт-машины» смонтирован вместе со всей страницей (панель TabPanel)
  statesApi: {
    catalog: vi.fn(async () => ({ types: [] })),
    transitions: vi.fn(async () => ({ items: [], total: 0, page: 1, page_size: 50, facets: {} })),
  },
  adminApi: {
    users: vi.fn(async () => []),
    ensureUser: vi.fn(async () => undefined),
    settings: vi.fn(async () => ({
      org_levels: ['Отдел', 'Команда'],
      autocalibration_weights: {}, raise_rules: {}, leader_assessment: {},
      workflow_gates: {}, delegation: {}, competency_reassessment: {},
    })),
    permissionsCatalog: vi.fn(async () => ({ roles: [], superuser_role: 'admin', permissions: [], matrix: {}, intersections: [] })),
    // вкладка «Роли» (change access-role-cards) смонтирована со страницей админки
    roles: vi.fn(async () => ({ superuser_role: 'admin', roles: [] })),
    roleComposition: vi.fn(async () => ({ role: 'employee', description: '', is_superuser: false,
      users_count: 0, permissions: [], intersections: [] })),
    activity: vi.fn(async () => ({ items: [], total: 0, facets: { section: {}, type: {} } })),
    audit: vi.fn(async () => ({ items: [], total: 0, facets: { entity: {}, action: {} } })),
  },
  notificationsApi: { unreadCount: vi.fn(async () => ({ count: 0 })) },
  // разделы «Уведомления» и «Лог рассылки» смонтированы вместе со страницей
  // (notifications-admin-registry): пустые страницы, фильтры — без значений
  deliveryApi: {
    outbox: vi.fn(async () => ({ total: 0, items: [] })),
    kinds: vi.fn(async () => ({ channels: ['inapp'], kinds: [] })),
    notificationRecipients: vi.fn(async () => []),
    notifications: vi.fn(async () => ({ total: 0, items: [], counts: { unread: 0 } })),
  },
  competenciesApi: {
    schemasCoverage: vi.fn(async () => []), schemas: vi.fn(async () => ({ groups: [], roles_without_schemas: [] })) },
  competencyTypesApi: { all: vi.fn(async () => []) },
  dictionariesApi: {
    list: vi.fn(async () => []),
    items: vi.fn(async () => []),
    importPreview: vi.fn(),
    importApply: vi.fn(),
    export: vi.fn(),
    createItem: vi.fn(), patchItem: vi.fn(),
    createDictionary: vi.fn(), patchDictionary: vi.fn(),
  },
  assignmentsApi: {},
  // реестры админки монтируются вместе со всей страницей: пустые страницы с числами
  // плашек (контракт списков API) и справочники фильтров
  adminAssignmentsApi: {
    list: vi.fn(async () => ({ items: [], total: 0, kind_titles: {}, counts: { overdue: 0 },
      status_counts: {} })),
  },
  adminSessionsApi: {
    list: vi.fn(async () => ({ items: [], total: 0,
      counts: { overdue: 0, needs_review: 0, filled: 0, on_approval: 0 }, status_counts: {} })),
  },
  reassessmentApi: { launches: vi.fn(async () => ({ items: [], status_counts: {} })),
    launchCard: vi.fn(async () => ({ id: 3, kind: 'competency-reassessment', source: 'manual',
      cycle_id: null, created_at: null, due_date: null, cancelled_at: null, created_by: '',
      status: 'draft', counts: {}, skipped: [] })) },
  staffApi: { listEmployees: vi.fn(async () => []), orgUnits: vi.fn(async () => []),
    orgLevels: vi.fn(async () => []) },
  // раздел «Входящие изменения» (change external-hr-events) монтируется вместе со страницей;
  // карточка пакета — полный ответ (карточка читает все поля контракта IncomingCardOut)
  incomingApi: {
    list: vi.fn(async () => []),
    card: vi.fn(async () => ({ id: 12, type: 'staff', filename: 'staff.xlsx', status: 'applied',
      author_email: '', rows_total: 0, rows_ok: 0, conflicts_count: 0, created_at: null,
      applied_at: null, events: 0, pending: 0, transitions: 0, audit: 0, summary: '',
      conflicts: [], hr_events: null, decisions: [] })),
  },
  hrEventsApi: { decisions: vi.fn(async () => []), places: vi.fn(async () => []) },
  trackAction: vi.fn(),
  errMsg: (e: unknown) => String(e),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAddMock }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import AdminView from '../src/views/AdminView.vue'
import OrgUnitTreeSelect from '../src/components/OrgUnitTreeSelect.vue'
import AppLayout from '../src/layouts/AppLayout.vue'
import Select from 'primevue/select'
import { useAuth } from '../src/stores/auth'

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

// изоляция: компоненты не доживают до соседа — их watcher'и пишут общий
// sessionStorage (память раздела) после ассертов следующего теста
enableAutoUnmount(afterEach)

function setAuth(perms: string[]) {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = {
    id: 1, email: 'a@x.ru', full_name: 'A', role: 'admin', roles: ['admin'],
    permissions: perms, has_subordinates: true,
  } as any
  return auth
}

describe('AdminView: подразделы — URL-роуты (приёмка 16.11)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeState.params = {}
    sessionStorage.clear()
  })

  // меню разделов — в боковой колонке (AppLayout, ниже); страница показывает заголовок раздела
  it('дефолт — /admin/users: открыт первый доступный раздел', async () => {
    setAuth(['ROLE_R_USERS', 'ROLE_U_SETTINGS', 'ROLE_U_COMPETENCY_MATRIX'])
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('h1').text()).toBe('Пользователи и роли')
  })

  it('URL восстанавливает раздел: section=dictionaries открывает «Справочники»', async () => {
    setAuth(['ROLE_R_USERS', 'ROLE_U_SETTINGS', 'ROLE_U_COMPETENCY_MATRIX'])
    routeState.params = { section: 'dictionaries' }
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('h1').text()).toBe('Справочники')
  })

  it('раздел без права в URL заменяется первым доступным (replace на честный путь)', async () => {
    // нет ROLE_U_COMPETENCY_MATRIX; пользователи — за правом их чтения, его тоже нет:
    // первый доступный для управляющего настройками — «Права доступа»
    setAuth(['ROLE_U_SETTINGS'])
    routeState.params = { section: 'dictionaries' }
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('h1').text()).toBe('Права доступа')
    expect(replaceMock).toHaveBeenCalledWith('/admin/rights')
  })

  // «Пакеты импорта» переехали в единый раздел «Импорт данных» (/imports, change
  // ui-rules-guard): панели в каркасе нет, адреса /admin/incoming[/id] — редиректы
  it('реестра пакетов в каркасе нет: панель снята и ничего не спрашивает', async () => {
    const { incomingApi } = await import('../src/api/endpoints')
    setAuth(['ROLE_R_AUDIT'])
    routeState.params = { section: 'incoming' }
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('[aria-label="Пакеты импорта"]').exists()).toBe(false)
    expect(incomingApi.list).not.toHaveBeenCalled()
    expect(incomingApi.card).not.toHaveBeenCalled()
  })

  it('id из адреса — только своего раздела: карточка матрицы не грузит чужой запуск', async () => {
    const { reassessmentApi } = await import('../src/api/endpoints')
    setAuth(['ROLE_R_AUDIT', 'ROLE_U_COMPETENCY_MATRIX', 'ROLE_U_COMPETENCY_REASSESSMENT'])
    const mountAt = async (params: Record<string, string>) => {
      routeState.params = params
      const w = mount(AdminView, { global: { stubs: { teleport: true } } })
      await settle()
      return w
    }
    const matrix = await mountAt({ section: 'schemas', id: '7' })
    expect(reassessmentApi.launchCard).not.toHaveBeenCalled()
    matrix.unmount()

    // свой раздел — карточка запуска грузится
    await mountAt({ section: 'reassessment', id: '3' })
    expect(reassessmentApi.launchCard).toHaveBeenCalledWith(3)
  })

  // голый /admin — в последний открытый раздел визита (openspec ui-rules-guard
  // «Возврат в админку»): вернулся — оказался там, где был
  it('открытый раздел визита запоминается в sessionStorage', async () => {
    setAuth(['ROLE_R_AUDIT'])
    routeState.params = { section: 'audit' }
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(sessionStorage.getItem('prtool.admin.lastSection')).toBe('audit')
    w.unmount()
  })

  it('голый /admin открывает запомненный раздел визита, если он доступен', async () => {
    setAuth(['ROLE_R_AUDIT', 'ROLE_R_DELIVERY_LOG'])
    sessionStorage.setItem('prtool.admin.lastSection', 'audit')
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    // замена адреса на запомненный раздел (мок роутера не навигирует — h1 не трогаем)
    expect(replaceMock).toHaveBeenCalledWith('/admin/audit')
    w.unmount()
  })

  it('запомненный раздел, ставший недоступным по праву, — первый доступный', async () => {
    setAuth(['ROLE_U_SETTINGS'])
    sessionStorage.setItem('prtool.admin.lastSection', 'audit')
    routeState.params = { section: 'dictionaries' }
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('h1').text()).toBe('Права доступа')
    expect(replaceMock).toHaveBeenCalledWith('/admin/rights')
    w.unmount()
  })
})

describe('AppLayout: единое меню системы (change ui-rules-guard)', () => {
  // полный админ: права рабочих разделов + права всех разделов админки
  const ALL_PERMS = ['ROLE_R_DASHBOARD', 'ROLE_R_STAFF', 'ROLE_V_REVIEW_RESULT',
                     'ROLE_R_DECISION_ANY', 'ROLE_R_NOMINATION', 'ROLE_C_IMPORT',
                     'ROLE_C_CYCLE', 'ROLE_R_USERS', 'ROLE_U_SETTINGS',
                     'ROLE_U_COMPETENCY_MATRIX', 'ROLE_U_COMPETENCY_REASSESSMENT',
                     'ROLE_U_ASSIGNMENTS', 'ROLE_R_DELIVERY_LOG', 'ROLE_R_ACTIVITY',
                     'ROLE_R_AUDIT']

  beforeEach(() => {
    vi.clearAllMocks()
    routeState.path = '/dashboard'
    routeState.params = {}
  })

  // шаблон читает $route из глобальных свойств, скрипт — useRoute() (тот же объект)
  function mountLayout(perms: string[]) {
    setAuth(perms)
    return mount(AppLayout, {
      global: {
        stubs: { teleport: true, RouterView: true, RouterLink: RouterLinkStub },
        config: { globalProperties: { $route: routeState } as never },
      },
    })
  }
  const header = (w: ReturnType<typeof mountLayout>, title: string) =>
    w.findAll('[role="button"]').find((h) => h.attributes('aria-label') === title)!
  const section = (w: ReturnType<typeof mountLayout>, label: string) =>
    w.findAll('[role="treeitem"]').find((li) => li.attributes('aria-label') === label)!

  it('одна колонка, две зоны (Н7): функционал, подпись «Администрирование», админ-группы; клик по разделу ведёт на его адрес', async () => {
    const w = mountLayout(ALL_PERMS)
    await settle()
    expect(w.findAll('.p-panelmenu-header-label').map((t) => t.text())).toEqual([
      'Обзор', 'Оценки', 'Решения руководителя', 'Цикл ревью', 'Компетенции', 'Ассесменты',
      'Импорт данных', 'Организация', 'Помощь',
      'Администрирование',
      'Справочники', 'Организационная структура', 'Доступ', 'Журналы и аудит', 'Уведомления',
      'Процессы'])
    // один раздел — одна информация (заказчик 20.12): журналы, пакеты (единый
    // «Импорт данных»), решения, реестр и каталог уведомлений — отдельные пункты.
    // Страницы /notifications и /errors из меню убраны (приказ 22.12, order:9–11:
    // «вот эти два слева в меню не надо»): колокольчик, счётчик ошибок и адрес
    expect(w.findAll('.p-panelmenu-item-label').map((t) => t.text())).toEqual([
      'Дашборд цикла', 'Оценки', 'Анкеты ассесментов', 'Калибровки',
      'Решения и бюджет', 'Номинации', 'Запуски циклов', 'Настройки цикла', 'Правила повышений',
      // реестр «Анкеты цикла» (change self-review-acceptance) — пункт группы «Цикл ревью»
      'Анкеты цикла',
      'Матрицы компетенций', 'Типы компетенций', 'Покрытие схем', 'Оценивающие',
      'Запуски', 'Ассесмент-сессии', 'Задания', 'Импорт данных', 'Решения по событиям',
      'Сотрудники',
      // раздел FAQ (change faq) — пункт группы «Помощь», виден всем вошедшим
      'FAQ',
      'Справочники', 'Должности', 'Должности АМТ',
      'Схема оргструктуры', 'Подразделения', 'Пользователи и роли', 'Права доступа',
      // «Роли» (change access-role-cards) — карточки ролей рядом с матрицей прав;
      // «Сессии и устройства» (change auth-sessions-admin) — после его пермишена в ALL_PERMS
      'Роли',
      'Действия пользователей', 'Аудит изменений', 'Журнал переходов',
      'Журнал уведомлений', 'Виды уведомлений', 'Лог рассылки',
      'Схемы переходов'])
    // пункта «Админ» и кнопки «← На дашборд» нет (заказчик 20.12: «сделай просто выведи
    // все слева разделы»)
    expect(w.findAll('a').some((a) => a.text() === 'Админ')).toBe(false)
    expect(w.find('[data-testid="admin-back"]').exists()).toBe(false)
    await section(w, 'Справочники').find('.p-panelmenu-item-content').trigger('click')
    await settle()
    expect(pushMock).toHaveBeenCalledWith('/admin/dictionaries')
  })

  it('[Н7] подпись-зона «Администрирование» — не кнопка и не пункт: disabled, без адреса и команды', async () => {
    const w = mountLayout(ALL_PERMS)
    await settle()
    // зона — панель PanelMenu с классом menu-zone, подпись без ссылки-адреса
    const zone = w.find('.p-panelmenu-panel.menu-zone')
    expect(zone.exists()).toBe(true)
    const header = zone.find('.p-panelmenu-header')
    expect(header.attributes('aria-label')).toBe('Администрирование')
    expect(header.attributes('aria-disabled')).toBe('true')
    // адреса нет: «ссылка» зоны — пустой href (PanelMenu рендерит a без href)
    const link = zone.find('.p-panelmenu-header-link')
    expect(link.exists()).toBe(true)
    expect(link.attributes('href')).toBeUndefined()
    // клик по зоне ничего не делает: ни навигации, ни раскрытия
    const expandedBefore = Object.keys(w.findComponent({ name: 'PanelMenu' }).props('expandedKeys') ?? {})
    await header.trigger('click')
    await settle()
    expect(pushMock).not.toHaveBeenCalledWith(expect.stringContaining('/admin'))
    expect(Object.keys(w.findComponent({ name: 'PanelMenu' }).props('expandedKeys') ?? {}))
      .toEqual(expandedBefore)
    // зона — не пункт: в списке пунктов её нет (не участвует в подсчёте пунктов)
    expect(w.findAll('.p-panelmenu-item-label').map((t) => t.text())).not.toContain('Администрирование')
  })

  it('счётчики пунктов — значком на пункте (задания, нерешённые вопросы реестра)', async () => {
    // значения приходят агрегатом unreadCount (layout выставляет menuCounters)
    const { notificationsApi } = await import('../src/api/endpoints')
    vi.mocked(notificationsApi.unreadCount).mockResolvedValueOnce(
      { count: 0, open_assignments: 3, registry_attention: 2 } as never)
    const w = mountLayout(ALL_PERMS)
    await settle()
    // порядок — по пунктам меню: «Оценки», затем «Матрицы компетенций»
    expect(w.findAll('.menu-badge').map((b) => b.text())).toEqual(['3', '2'])
  })

  it('вход в админку ограниченными правами: панели без права не монтируются и не спрашивают запретное', async () => {
    // сценарий change notifications-admin-registry («вход без права общих настроек»): одним
    // правом журнала рассылки — чистый вход; до правила «раздел без права не монтируется»
    // панели стреляли запретными запросами и вход сыпался тостами «недостаточно прав»
    setAuth(['ROLE_R_DELIVERY_LOG'])
    const { adminApi } = await import('../src/api/endpoints')
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    // открыт первый доступный раздел, URL — честный
    expect(w.find('h1').text()).toBe('Схемы переходов')
    expect(replaceMock).toHaveBeenCalledWith('/admin/state-machines')
    expect(w.find('[aria-label="Пользователи и роли"]').exists()).toBe(false)
    for (const forbidden of [adminApi.users, adminApi.settings, adminApi.permissionsCatalog,
                             adminApi.activity, adminApi.audit]) {
      expect(forbidden).not.toHaveBeenCalled()
    }
  })

  it('меню по правам: без права пункта нет, группа без доступных пунктов скрыта', async () => {
    const w = mountLayout(['ROLE_R_STAFF'])
    await settle()
    // админ-групп без прав нет — подписи-зоны «Администрирование» тоже нет (Н7);
    // «Обзор» скрыт: пункт в нём один («Дашборд цикла») и его права нет — группа без
    // доступных пунктов не показывается, пустого блока меню нет
    expect(w.findAll('.p-panelmenu-header-label').map((t) => t.text()))
      // группа «Помощь» (FAQ) видна всем вошедшим — без права не скрывается
      .toEqual(['Оценки', 'Цикл ревью', 'Организация', 'Помощь'])
    // «Анкеты ассесментов» и «Анкеты цикла» (change self-review-acceptance) — обзоры
    // руководителя: у пользователя теста есть подчинённые; «Уведомлений» и «Журнала
    // ошибок» в меню нет (приказ 22.12, order:9–11)
    expect(w.findAll('.p-panelmenu-item-label').map((t) => t.text()))
      .toEqual(['Оценки', 'Анкеты ассесментов', 'Анкеты цикла', 'Сотрудники', 'FAQ'])
  })

  it('«Схема оргструктуры» и «Подразделения» — за правом настроек: без права пунктов в меню нет', async () => {
    // уровни правятся через общие настройки — раздел видит управляющий настройками
    const w = mountLayout(ALL_PERMS.filter((p) => p !== 'ROLE_U_SETTINGS'))
    await settle()
    const labels = w.findAll('.p-panelmenu-item-label').map((t) => t.text())
    expect(labels).not.toContain('Схема оргструктуры')
    expect(labels).not.toContain('Подразделения')
    expect(labels).toContain('Пользователи и роли')
  })

  it('«Должности» и «Должности АМТ» — нужно оба права: импорт и чтение персонала', async () => {
    // пополняются правом импорта, читаются — за правом чтения персонала (список должностей,
    // коды и уровни АМТ): одним импортом вход в раздел сыпался отказами чтения — право
    // раньше списка
    const labels = (perms: string[]) =>
      mountLayout(perms).findAll('.p-panelmenu-item-label').map((t) => t.text())
    expect(labels(['ROLE_C_IMPORT'])).not.toContain('Должности')
    expect(labels(['ROLE_C_IMPORT', 'ROLE_R_STAFF']))
      .toEqual(expect.arrayContaining(['Должности', 'Должности АМТ']))
  })

  it('разделы уведомлений — админ-группа за правом журнала рассылки; страницы /notifications в меню нет (приказ 22.12)', async () => {
    // notifications-admin-registry (4.5): чтение каталога, реестра и журнала — одно право;
    // приказ 22.12, order:9: «берем в блок администрирования, потому что это админ зона»
    const noRight = mountLayout(ALL_PERMS.filter((p) => p !== 'ROLE_R_DELIVERY_LOG'))
    await settle()
    const labels = noRight.findAll('.p-panelmenu-item-label').map((t) => t.text())
    for (const label of ['Журнал уведомлений', 'Виды уведомлений', 'Лог рассылки']) {
      expect(labels).not.toContain(label)
    }
    // группа без доступных пунктов скрыта целиком — функциональной «Уведомлений» нет:
    // страница пользователя открывается колокольчиком, не меню
    expect(labels).not.toContain('Уведомления')
    noRight.unmount()
    const only = mountLayout(['ROLE_R_DELIVERY_LOG'])
    await settle()
    // уведомления — админ-зона: подпись «Администрирование» на месте, группа — под ней
    const headers = only.findAll('.p-panelmenu-header-label').map((t) => t.text())
    const zoneAt = headers.indexOf('Администрирование')
    expect(zoneAt, 'зона админ-групп есть').toBeGreaterThanOrEqual(0)
    expect(headers.indexOf('Уведомления'), 'группа уведомлений в админ-зоне').toBeGreaterThan(zoneAt)
    expect(only.findAll('.p-panelmenu-item-label').map((t) => t.text()))
      .toEqual(expect.arrayContaining(['Журнал уведомлений', 'Виды уведомлений', 'Лог рассылки']))
    only.unmount()
  })

  it('журналы и решения — каждый за своим правом', async () => {
    const labels = (perms: string[]) =>
      mountLayout(perms).findAll('.p-panelmenu-item-label').map((t) => t.text())
    const settingsOnly = labels(['ROLE_U_SETTINGS'])
    expect(settingsOnly).not.toContain('Пользователи и роли')
    expect(settingsOnly).not.toContain('Действия пользователей')
    expect(settingsOnly).not.toContain('Аудит изменений')
    expect(settingsOnly).toContain('Права доступа')
    expect(settingsOnly).toContain('Настройки цикла')
    // «Решения по событиям» — действие управляющего настройками
    expect(settingsOnly).toContain('Решения по событиям')
    const auditOnly = labels(['ROLE_R_AUDIT'])
    expect(auditOnly).toContain('Аудит изменений')
    // реестр пакетов — единый раздел «Импорт данных», чтение за правом аудита
    expect(auditOnly).toContain('Импорт данных')
    // бывший общий раздел «Активность и аудит» разведён: аудит — не активность
    expect(auditOnly).not.toContain('Действия пользователей')
    expect(auditOnly).not.toContain('Решения по событиям')
    expect(auditOnly).not.toContain('Пользователи и роли')
    const activityOnly = labels(['ROLE_R_ACTIVITY'])
    expect(activityOnly).toContain('Действия пользователей')
    expect(activityOnly).not.toContain('Аудит изменений')
    expect(labels(['ROLE_R_USERS'])).toContain('Пользователи и роли')
  })

  it('заголовок группы сворачивает её разделы и разворачивает обратно; активная группа раскрыта', async () => {
    const w = mountLayout(ALL_PERMS)
    await settle()
    // активная группа («Обзор» — дашборд) раскрыта сразу, остальные свёрнуты
    expect(section(w, 'Дашборд цикла').isVisible()).toBe(true)
    expect(section(w, 'Запуски').isVisible()).toBe(false)
    await header(w, 'Ассесменты').trigger('click')
    await settle()
    expect(section(w, 'Запуски').isVisible()).toBe(true)
    await header(w, 'Ассесменты').trigger('click')
    await settle()
    expect(section(w, 'Запуски').isVisible()).toBe(false)
  })

  it('активный пункт подсвечен и его группа раскрыта (крошки и меню — одно дерево)', async () => {
    routeState.path = '/admin/rights'
    routeState.params = { section: 'rights' }
    const w = mountLayout(['ROLE_U_SETTINGS'])  // нет матриц, журналов и права лога доставки
    await settle()
    const titles = w.findAll('.p-panelmenu-header-label').map((t) => t.text())
    expect(titles).not.toContain('Компетенции')
    expect(w.findAll('.p-panelmenu-item.is-current').map((t) => t.text())).toEqual(['Права доступа'])
    expect(section(w, 'Права доступа').isVisible()).toBe(true)
  })

  it('страница сущности подсвечивает свой раздел: /staff/17 → «Сотрудники», /imports/staff/12 → «Импорт данных»', async () => {
    const w = mountLayout(['ROLE_R_STAFF', 'ROLE_C_IMPORT'])
    await settle()
    routeState.path = '/staff/17'; await settle()
    expect(w.findAll('.p-panelmenu-item.is-current').map((t) => t.text())).toEqual(['Сотрудники'])
    routeState.path = '/imports/staff/12'; await settle()
    expect(w.findAll('.p-panelmenu-item.is-current').map((t) => t.text())).toEqual(['Импорт данных'])
  })

  it('тропа страницы — в каркасе: «Perf Review › раздел»; стартовой странице крошек нет', async () => {
    routeState.path = '/dashboard'
    const w = mountLayout([...ALL_PERMS, 'ROLE_R_DASHBOARD'])
    await settle()
    expect(w.find('[data-testid="breadcrumbs"]').exists()).toBe(false)
    routeState.path = '/errors'; await settle()
    const nav = w.find('[data-testid="breadcrumbs"]')
    expect(nav.exists()).toBe(true)
    expect(nav.attributes('aria-label')).toBe('Хлебные крошки')
    expect(w.find('[data-testid="crumb-0"]').text()).toBe('Perf Review')
    // последняя — название текущей страницы, не ссылка
    expect(w.find('[data-testid="crumb-1"]').text()).toBe('Журнал ошибок')
    expect(w.find('[data-testid="crumb-1"]').element.tagName).toBe('SPAN')
    expect(w.find('[data-testid="crumb-2"]').exists()).toBe(false)
  })

  it('тропа карточки сущности: раздел — ссылка, страницу называет сама страница (нет подписи — «Карточка»)', async () => {
    routeState.path = '/admin/positions/12'
    routeState.params = { section: 'positions', id: '12' }
    const w = mountLayout(ALL_PERMS)
    await settle()
    expect(w.find('[data-testid="crumb-1"]').text()).toBe('Должности')
    expect(w.find('[data-testid="crumb-1"]').element.tagName).toBe('A')
    expect(w.find('[data-testid="crumb-2"]').text()).toBe('Карточка')
    expect(w.find('[data-testid="crumb-2"]').element.tagName).toBe('SPAN')
    w.unmount()
  })
})

describe('AdminView: «Пользователи и роли», lazy-журналы (tables-unified-format)', () => {
  // раздел видит тот, кто вправе читать их данные: пользователи, настройки и оба журнала
  const READ_ALL = ['ROLE_R_USERS', 'ROLE_U_SETTINGS', 'ROLE_R_ACTIVITY', 'ROLE_R_AUDIT']

  it('раздел «Права доступа» — матрица «право × роль»: названия вместо кодов', async () => {
    const { adminApi } = await import('../src/api/endpoints')
    vi.mocked(adminApi.permissionsCatalog).mockResolvedValueOnce({
      roles: [{ code: 'employee', description: 'Сотрудник: самооценка и задания', users_count: 5 }],
      superuser_role: 'admin',
      permissions: [{ code: 'ROLE_R_STAFF', title: 'Список сотрудников', group: 'Кадры',
        description: 'Просмотр кадрового справочника',
        base: { employee: true }, effective: { employee: true } }],
      matrix: {},
    } as never)
    setAuth(READ_ALL)
    routeState.params = { section: 'rights' }
    const w = mount(AdminView, {
      global: { stubs: { teleport: true, RouterLink: RouterLinkStub } } })
    await settle()
    const matrix = w.find('[data-testid="rights-matrix"]')
    expect(matrix.exists()).toBe(true)
    // названия прав и ролей; коды — только в подсказках, в тексте их нет
    expect(matrix.text()).toContain('Список сотрудников')
    expect(matrix.text()).not.toContain('ROLE_')
    // колонка роли с числом пользователей — ссылкой в «Пользователи и роли»
    const roleLink = w.findAllComponents(RouterLinkStub)
      .find((c) => c.attributes('data-testid') === 'role-users-employee')
    expect(roleLink?.text()).toBe('5')
    expect(roleLink?.props('to')).toBe('/admin/users?role=employee')
    w.unmount()
  })

  it('ошибка назначения роли — один канал: компонентный тост ошибки не дублирует raise() (приказ 22.12, order:98 «тосты не дублируй»)', async () => {
    const { adminApi } = await import('../src/api/endpoints')
    vi.mocked(adminApi.ensureUser).mockRejectedValueOnce(new Error('роль назначить не вышло'))
    setAuth(READ_ALL)
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('.assign-row input').setValue('c@example.com')
    await w.findAll('button').find((b) => b.text() === 'Назначить роль')!.trigger('click')
    await settle()
    // глобальный канал (raise → событие prtool:api-error) тостит сам; от компонента
    // второго тоста ошибки нет
    const errorCalls = toastAddMock.mock.calls
      .filter((args) => (args[0] as { severity?: string }).severity === 'error')
    expect(errorCalls).toEqual([])
    // успех — свой тост на месте
    vi.mocked(adminApi.ensureUser).mockResolvedValueOnce(
      { id: 5, email: 'c@example.com', role: 'employee' })
    await w.findAll('button').find((b) => b.text() === 'Назначить роль')!.trigger('click')
    await settle()
    expect(toastAddMock).toHaveBeenCalledWith(
      expect.objectContaining({ severity: 'success', summary: expect.stringContaining('Роль назначена') }))
    w.unmount()
  })
  beforeEach(() => {
    vi.clearAllMocks()
    routeState.params = {}
  })

  it('«Пользователи и роли»: фильтры в блоке фильтров таблицы, поиск сужает список', async () => {
    const { adminApi } = await import('../src/api/endpoints')
    vi.mocked(adminApi.users).mockResolvedValueOnce([
      { id: 1, email: 'a@x.ru', full_name: 'Иванов И.', role: 'admin', is_active: true,
        has_logged_in: true, employee_id: null, position: 'Разработчик', team: 'Платформа' },
      { id: 2, email: 'b@x.ru', full_name: 'Петров П.', role: 'employee', is_active: true,
        has_logged_in: false, employee_id: null, position: 'Аналитик', team: 'Данные' },
    ] as never)
    setAuth(READ_ALL)
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    // фильтры — внутри блока фильтров своей таблицы; отдельного блока над таблицей нет
    const filters = w.find('.app-table-filters')
    for (const id of ['filter-user-role', 'filter-user-unit', 'filter-user-q']) {
      expect(filters.find(`[data-testid="${id}"]`).exists(), id).toBe(true)
    }
    // роли — подписями; поиск — по ФИО/email/должности
    const roleSelect = w.findAllComponents(Select)
      .find((c) => c.attributes('data-testid') === 'filter-user-role')!
    expect(roleSelect.props('options'))
      .toEqual(expect.arrayContaining([{ label: 'админ', value: 'admin' }]))
    expect(w.findAll('[data-testid="users"] tbody tr').length).toBe(2)
    await w.find('[data-testid="filter-user-q"]').setValue('Петров')
    expect(w.findAll('[data-testid="users"] tbody tr').length).toBe(1)
    expect(w.find('[data-testid="users"]').text()).toContain('Петров П.')
  })

  it('«Пользователи и роли»: фильтр «Подразделение» — общее дерево, узел вместе с вложенными', async () => {
    const { adminApi, staffApi } = await import('../src/api/endpoints')
    vi.mocked(adminApi.users).mockResolvedValueOnce([
      { id: 1, email: 'a@example.com', full_name: 'Иванов И.', role: 'admin', is_active: true,
        has_logged_in: true, employee_id: null, position: 'Разработчик', team: 'Платформа' },
      { id: 2, email: 'b@example.com', full_name: 'Петров П.', role: 'employee', is_active: true,
        has_logged_in: false, employee_id: null, position: 'Аналитик', team: 'Данные' },
    ] as never)
    vi.mocked(staffApi.orgUnits).mockResolvedValue([
      { id: 1, parent_id: null, name: 'Разработка', kind: 'dept', path: 'Разработка',
        level: 1, employees: 0, employees_total: 1 },
      { id: 2, parent_id: 1, name: 'Платформа', kind: 'group', path: 'Разработка / Платформа',
        level: 2, employees: 1, employees_total: 1 },
    ] as never)
    setAuth(READ_ALL)
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    const rows = () => w.findAll('[data-testid="users"] tbody tr').map((r) => r.text())
    expect(rows().length).toBe(2)
    // строка пользователя несёт название подразделения — узел действует по названиям поддерева
    w.find('[data-testid="users"]').findComponent(OrgUnitTreeSelect)
      .vm.$emit('update:modelValue', 1)
    await settle()
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toContain('Иванов И.')
    vi.mocked(staffApi.orgUnits).mockResolvedValue([]) // мок общий на файл
    w.unmount()
  })

  it('активность: lazy-страница page_size 50, фильтры из facets «значение · N», детали — «ключ: значение»', async () => {
    const { adminApi } = await import('../src/api/endpoints')
    vi.mocked(adminApi.activity).mockResolvedValueOnce({
      items: [{ id: 1, at: '2026-12-16T10:00:00', user: 'Иванов И.', type: 'action',
                section: 'assignments', detail: { задание: 5 }, user_agent: '', ip: '' }],
      total: 120, facets: { section: { assignments: 80, users: 40 }, type: { action: 100 } },
    } as never)
    setAuth(READ_ALL)
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(adminApi.activity).toHaveBeenCalledWith(expect.objectContaining({ page: 1, page_size: 50 }))
    const options = (testid: string) =>
      (w.findAllComponents(Select).find((c) => c.attributes('data-testid') === testid)!
        .props('options') as { label: string; value: string }[])
    expect(options('filter-act-section'))
      .toEqual([{ label: 'assignments · 80', value: 'assignments' }, { label: 'users · 40', value: 'users' }])
    expect(options('filter-act-type')).toEqual([{ label: 'action · 100', value: 'action' }])
    // счётчик — строки под фильтром всего (total), не размер страницы
    expect(w.find('[data-testid="activity"]').find('.app-table-count').text()).toBe('строк: 120')
    // детали — человекочитаемо, не JSON-строкой
    const row = w.find('[data-testid="activity"] tbody tr')
    expect(row.text()).toContain('задание: 5')
    expect(row.text()).not.toContain('{"задание":5}')
  })

  it('журналы: сортировка — серверная по колонкам с ключами контракта', async () => {
    const { adminApi } = await import('../src/api/endpoints')
    setAuth(READ_ALL)
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    const header = (testid: string, title: string) =>
      w.findAll(`[data-testid="${testid}"] th`).find((th) => th.text().trim().startsWith(title))!
    await header('activity', 'Время').trigger('click')
    await settle()
    expect(adminApi.activity).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort_by: 'at', sort_order: 'asc' }))
    await header('activity', 'Тип').trigger('click')
    await settle()
    expect(adminApi.activity).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort_by: 'type', sort_order: 'asc' }))
    await header('audit', 'Сущность').trigger('click')
    await settle()
    expect(adminApi.audit).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort_by: 'entity', sort_order: 'asc' }))
    // детали/устройство без серверного ключа — не sortable
    expect(header('activity', 'Детали').classes().some((c) => c.includes('sortable'))).toBe(false)
  })

  it('аудит: lazy-страница и фильтры сущность/действие из facets; колонки Сущность и Действие раздельно', async () => {
    const { adminApi } = await import('../src/api/endpoints')
    vi.mocked(adminApi.audit).mockResolvedValueOnce({
      items: [{ id: 2, at: '2026-12-16T11:00:00', user: 'Петров П.', entity: 'cycle',
                entity_id: '3', action: 'update', before: { a: 1 }, after: { a: 2 } }],
      total: 30, facets: { entity: { cycle: 12 }, action: { update: 20, create: 10 } },
    } as never)
    setAuth(READ_ALL)
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(adminApi.audit).toHaveBeenCalledWith(expect.objectContaining({ page: 1, page_size: 50 }))
    const options = (testid: string) =>
      (w.findAllComponents(Select).find((c) => c.attributes('data-testid') === testid)!
        .props('options') as { label: string; value: string }[])
    expect(options('filter-aud-entity')).toEqual([{ label: 'cycle · 12', value: 'cycle' }])
    expect(options('filter-aud-action'))
      .toEqual([{ label: 'update · 20', value: 'update' }, { label: 'create · 10', value: 'create' }])
    const text = w.find('[data-testid="audit"]').text()
    expect(text).toContain('cycle#3')
    expect(text).toContain('update')
  })
})
