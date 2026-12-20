import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { enableAutoUnmount, mount, config, RouterLinkStub } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

const pushMock = vi.hoisted(() => vi.fn())
const replaceMock = vi.hoisted(() => vi.fn())
const backMock = vi.hoisted(() => vi.fn())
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
    settings: vi.fn(async () => ({
      org_levels: ['Отдел', 'Команда'],
      autocalibration_weights: {}, raise_rules: {}, leader_assessment: {},
      workflow_gates: {}, delegation: {}, competency_reassessment: {},
    })),
    permissionsCatalog: vi.fn(async () => ({ roles: [], superuser_role: 'admin', permissions: [], matrix: {} })),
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
    list: vi.fn(async () => ({ items: [], total: 0, kind_titles: {}, counts: { overdue: 0 } })),
  },
  adminSessionsApi: {
    list: vi.fn(async () => ({ items: [], total: 0,
      counts: { overdue: 0, needs_review: 0, filled: 0, on_approval: 0 } })),
  },
  reassessmentApi: { launches: vi.fn(async () => []),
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
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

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

  // сценарий change external-hr-events («Без права раздел не показывается и не монтируется»):
  // «Пакеты импорта» — за правом чтения аудита (карточка пакета собирает журналы)
  it('«Пакеты импорта» без права чтения аудита: панель не монтируется и не спрашивает запретное', async () => {
    const { incomingApi, hrEventsApi } = await import('../src/api/endpoints')
    setAuth(['ROLE_R_USERS'])
    routeState.params = { section: 'incoming' }
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('[aria-label="Пакеты импорта"]').exists()).toBe(false)
    expect(incomingApi.list).not.toHaveBeenCalled()
    expect(hrEventsApi.decisions).not.toHaveBeenCalled()
  })

  it('/admin/incoming — список пакетов; /admin/incoming/12 — карточка пакета с запросом ее id', async () => {
    const { incomingApi } = await import('../src/api/endpoints')
    setAuth(['ROLE_R_AUDIT'])
    routeState.params = { section: 'incoming' }
    const list = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(list.find('h1').text()).toBe('Пакеты импорта')
    expect(list.find('[data-testid="incoming-batches"]').exists()).toBe(true)
    expect(incomingApi.list).toHaveBeenCalledTimes(1)
    expect(incomingApi.card).not.toHaveBeenCalled()
    list.unmount()

    routeState.params = { section: 'incoming', id: '12' }
    const card = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(card.find('h1').text()).toBe('Пакеты импорта')
    expect(incomingApi.card).toHaveBeenCalledWith(12)
    // стрелки возврата нет (ui-rules-guard): роль возврата играет крошка-родитель каркаса
    expect(card.find('[data-testid="incoming-back"]').exists()).toBe(false)
    expect(card.find('[data-testid="incoming-batches"]').exists()).toBe(false)
    // адрес карточки честный — раздел тот же, замены адреса нет
    expect(replaceMock).not.toHaveBeenCalledWith('/admin/incoming')
  })

  it('id из адреса — только своего раздела: карточка пакета и карточка матрицы не грузят чужой запуск', async () => {
    // найдено на live 19.12: на /admin/incoming/11 скрытая панель «Запуски» грузила
    // запуск №11 — тост «запуск не найден» поверх карточки пакета
    const { reassessmentApi, incomingApi } = await import('../src/api/endpoints')
    setAuth(['ROLE_R_AUDIT', 'ROLE_U_COMPETENCY_MATRIX', 'ROLE_U_COMPETENCY_REASSESSMENT'])
    const mountAt = async (params: Record<string, string>) => {
      routeState.params = params
      const w = mount(AdminView, { global: { stubs: { teleport: true } } })
      await settle()
      return w
    }
    const card = await mountAt({ section: 'incoming', id: '12' })
    expect(incomingApi.card).toHaveBeenCalledWith(12)
    expect(reassessmentApi.launchCard).not.toHaveBeenCalled()
    card.unmount()

    const matrix = await mountAt({ section: 'schemas', id: '7' })
    expect(reassessmentApi.launchCard).not.toHaveBeenCalled()
    matrix.unmount()

    // свой раздел — карточка запуска грузится
    await mountAt({ section: 'reassessment', id: '3' })
    expect(reassessmentApi.launchCard).toHaveBeenCalledWith(3)
  })

  // «Админ» и голый /admin — в последний открытый раздел визита (openspec ui-rules-guard
  // «Возврат в админку»): вернулся — оказался там, где был
  it('открытый раздел визита запоминается в sessionStorage', async () => {
    setAuth(['ROLE_R_AUDIT'])
    routeState.params = { section: 'incoming' }
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(sessionStorage.getItem('prtool.admin.lastSection')).toBe('incoming')
    w.unmount()
  })

  it('«Админ» (голый /admin) открывает запомненный раздел визита, если он доступен', async () => {
    setAuth(['ROLE_R_AUDIT', 'ROLE_R_DELIVERY_LOG'])
    sessionStorage.setItem('prtool.admin.lastSection', 'incoming')
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    // замена адреса на запомненный раздел (мок роутера не навигирует — h1 не трогаем)
    expect(replaceMock).toHaveBeenCalledWith('/admin/incoming')
    w.unmount()
  })

  it('запомненный раздел, ставший недоступным по праву, — первый доступный', async () => {
    setAuth(['ROLE_U_SETTINGS'])
    sessionStorage.setItem('prtool.admin.lastSection', 'incoming')
    routeState.params = { section: 'dictionaries' }
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('h1').text()).toBe('Права доступа')
    expect(replaceMock).toHaveBeenCalledWith('/admin/rights')
    w.unmount()
  })
})

describe('AppLayout: меню админки — группы в боковой колонке (приёмка 16.12)', () => {
  // ROLE_R_AUDIT — пункт «Журнал переходов» (ред. 3: журнал за правом чтения аудита)
  const ALL_PERMS = ['ROLE_R_USERS', 'ROLE_U_SETTINGS', 'ROLE_U_COMPETENCY_MATRIX',
                     'ROLE_U_COMPETENCY_REASSESSMENT', 'ROLE_U_ASSIGNMENTS', 'ROLE_R_DELIVERY_LOG',
                     'ROLE_R_ACTIVITY', 'ROLE_R_AUDIT']

  beforeEach(() => {
    vi.clearAllMocks()
    routeState.path = '/admin'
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

  it('в админке вместо общего меню — семь групп с разделами; клик по разделу ведёт на /admin/<section>', async () => {
    const w = mountLayout(ALL_PERMS)
    await settle()
    expect(w.findAll('.p-panelmenu-header-label').map((t) => t.text()))
      .toEqual(['Доступ', 'Цикл ревью', 'Компетенции', 'Оценки', 'Стейт-машины', 'Контроль', 'Уведомления'])
    // один раздел — одна информация (заказчик 20.12): журналы, пакеты, решения, реестр
    // и каталог уведомлений — отдельные пункты
    expect(w.findAll('.p-panelmenu-item-label').map((t) => t.text()))
      .toEqual(['Пользователи и роли', 'Права доступа', 'Схема оргструктуры', 'Подразделения', 'Настройки цикла', 'Правила повышений',
                'Матрицы компетенций', 'Типы компетенций', 'Справочники', 'Покрытие схем',
                'Оценивающие', 'Запуски',
                'Ассесмент-сессии', 'Задания', 'Журнал переходов', 'Схемы переходов', 'Действия пользователей',
                'Аудит изменений', 'Пакеты импорта', 'Решения по событиям',
                'Журнал уведомлений', 'Виды уведомлений', 'Лог рассылки'])
    expect(w.find('[data-testid="admin-back"]').exists()).toBe(true)
    await section(w, 'Справочники').find('.p-panelmenu-item-content').trigger('click')
    await settle()
    expect(pushMock).toHaveBeenCalledWith('/admin/dictionaries')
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

  it('«Схема оргструктуры» и «Подразделения» — за правом настроек: без права пунктов в меню нет', async () => {
    // уровни правятся через общие настройки — раздел видит управляющий настройками
    const w = mountLayout(ALL_PERMS.filter((p) => p !== 'ROLE_U_SETTINGS'))
    await settle()
    const labels = w.findAll('.p-panelmenu-item-label').map((t) => t.text())
    expect(labels).not.toContain('Схема оргструктуры')
    expect(labels).not.toContain('Подразделения')
    expect(labels).toContain('Пользователи и роли')
  })

  it('«Должности» и «Должности АМТ» — нужно оба права: импорт и чтение персонала', () => {
    // пополняются правом импорта, читаются — за правом чтения персонала (список должностей,
    // коды и уровни АМТ): одним импортом вход в раздел сыпался отказами чтения — право
    // раньше списка
    const labels = (perms: string[]) =>
      mountLayout(perms).findAll('.p-panelmenu-item-label').map((t) => t.text())
    expect(labels(['ROLE_C_IMPORT'])).toEqual(['Схемы переходов'])
    // одним чтением персонала в админку не входят
    expect(labels(['ROLE_R_STAFF'])).toEqual([])
    expect(labels(['ROLE_C_IMPORT', 'ROLE_R_STAFF']))
      .toEqual(['Должности', 'Должности АМТ', 'Схемы переходов'])
  })

  it('разделы уведомлений и «Лог рассылки» — за правом журнала рассылки: без права пунктов нет, одним правом — все', async () => {
    // notifications-admin-registry (4.5): чтение каталога, реестра и журнала — одно право
    const noRight = mountLayout(ALL_PERMS.filter((p) => p !== 'ROLE_R_DELIVERY_LOG'))
    await settle()
    const labels = noRight.findAll('.p-panelmenu-item-label').map((t) => t.text())
    for (const label of ['Журнал уведомлений', 'Виды уведомлений', 'Лог рассылки']) {
      expect(labels).not.toContain(label)
    }
    // группа без доступных разделов не показывается
    expect(noRight.findAll('.p-panelmenu-header-label').map((t) => t.text())).not.toContain('Уведомления')
    // раздел видит тот, кто вправе читать его данные: разделы без права в меню нет
    const only = mountLayout(['ROLE_R_DELIVERY_LOG']).findAll('.p-panelmenu-item-label').map((t) => t.text())
    expect(only).toEqual(['Схемы переходов', 'Журнал уведомлений', 'Виды уведомлений', 'Лог рассылки'])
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
    expect(auditOnly).toContain('Пакеты импорта')
    // бывший общий раздел «Активность и аудит» разведён: аудит — не активность
    expect(auditOnly).not.toContain('Действия пользователей')
    expect(auditOnly).not.toContain('Решения по событиям')
    expect(auditOnly).not.toContain('Пользователи и роли')
    const activityOnly = labels(['ROLE_R_ACTIVITY'])
    expect(activityOnly).toContain('Действия пользователей')
    expect(activityOnly).not.toContain('Аудит изменений')
    expect(activityOnly).not.toContain('Пакеты импорта')
    expect(labels(['ROLE_R_USERS'])).toContain('Пользователи и роли')
  })

  it('пункт «Админ» — с любым правом раздела (список входа — из разделов меню)', () => {
    routeState.path = '/dashboard'
    for (const perm of ['ROLE_R_USERS', 'ROLE_R_AUDIT', 'ROLE_R_ACTIVITY', 'ROLE_R_DELIVERY_LOG']) {
      const w = mountLayout([perm])
      expect(w.findAll('a').some((a) => a.text() === 'Админ'), perm).toBe(true)
    }
    const nobody = mountLayout(['ROLE_R_STAFF'])
    expect(nobody.findAll('a').some((a) => a.text() === 'Админ')).toBe(false)
  })

  it('заголовок группы сворачивает её разделы и разворачивает обратно; соседние группы не трогает', async () => {
    const w = mountLayout(ALL_PERMS)
    await settle()
    expect(section(w, 'Запуски').isVisible()).toBe(true)
    await header(w, 'Оценки').trigger('click')
    await settle()
    expect(section(w, 'Запуски').isVisible()).toBe(false)
    expect(section(w, 'Справочники').isVisible()).toBe(true)
    await header(w, 'Оценки').trigger('click')
    await settle()
    expect(section(w, 'Запуски').isVisible()).toBe(true)
  })

  it('группа без доступных разделов скрыта; активный раздел подсвечен', async () => {
    routeState.params = { section: 'rights' }
    const w = mountLayout(['ROLE_U_SETTINGS'])  // нет матриц, журналов и права лога доставки
    await settle()
    const titles = w.findAll('.p-panelmenu-header-label').map((t) => t.text())
    expect(titles).not.toContain('Компетенции')
    // журналы и уведомления — за своими правами: группы без доступного раздела не показываются
    expect(titles).not.toContain('Оценки')
    expect(titles).not.toContain('Уведомления')
    expect(w.findAll('.p-panelmenu-item.is-current').map((t) => t.text())).toEqual(['Права доступа'])
  })

  it('«Назад» — на последний маршрут вне админки (после рефреша — дашборд); подпись называет цель', async () => {
    const w = mountLayout(['ROLE_U_SETTINGS'])
    await settle()
    // подпись — место, куда ведёт (ui-rules-guard): после рефреша — дашборд
    expect(w.find('[data-testid="admin-back"]').text()).toContain('На дашборд')
    await w.find('[data-testid="admin-back"]').trigger('click')
    expect(pushMock).toHaveBeenCalledWith('/dashboard')
  })

  it('«Назад» — один клик из любого раздела и из карточки, сколько разделов ни открыто: история не перебирается', async () => {
    // канон ui-rules-guard: перебор разделов по одному (история) заказчик отклонил —
    // «задолбался тыкать… пока добрался до самого главного раздела»
    routeState.path = '/staff'
    const w = mountLayout(ALL_PERMS)
    await settle()
    routeState.path = '/admin/users'; await settle()
    routeState.path = '/admin/incoming'; await settle()
    routeState.path = '/admin/incoming/12'; await settle()
    // подпись — последний маршрут вне админки визита (/staff), а не запись истории
    expect(w.find('[data-testid="admin-back"]').text()).toContain('К сотрудникам')
    await w.find('[data-testid="admin-back"]').trigger('click')
    expect(pushMock).toHaveBeenCalledWith('/staff')
    expect(backMock).not.toHaveBeenCalled()
  })

  it('«Назад» — тот же последний маршрут при повторном нажатии (вход извне — /notifications)', async () => {
    routeState.path = '/notifications'
    const w = mountLayout(ALL_PERMS)
    await settle()
    routeState.path = '/admin/incoming/12'; await settle()
    expect(w.find('[data-testid="admin-back"]').text()).toContain('К уведомлениям')
    await w.find('[data-testid="admin-back"]').trigger('click')
    expect(pushMock).toHaveBeenLastCalledWith('/notifications')
    // повторное нажатие не уводит глубже по истории — цель та же
    await w.find('[data-testid="admin-back"]').trigger('click')
    expect(pushMock).toHaveBeenLastCalledWith('/notifications')
    expect(backMock).not.toHaveBeenCalled()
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
    routeState.path = '/admin/incoming/12'
    const w = mountLayout(ALL_PERMS)
    await settle()
    expect(w.find('[data-testid="crumb-1"]').text()).toBe('Пакеты импорта')
    expect(w.find('[data-testid="crumb-1"]').element.tagName).toBe('A')
    expect(w.find('[data-testid="crumb-2"]').text()).toBe('Карточка')
    expect(w.find('[data-testid="crumb-2"]').element.tagName).toBe('SPAN')
    w.unmount()
  })

  it('вне админки — общее меню с пунктом «Админ», меню разделов не показывается', async () => {
    routeState.path = '/dashboard'
    const w = mountLayout(['ROLE_U_SETTINGS'])
    await settle()
    expect(w.find('[data-testid="admin-menu"]').exists()).toBe(false)
    expect(w.findAll('a').some((a) => a.text() === 'Админ')).toBe(true)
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
