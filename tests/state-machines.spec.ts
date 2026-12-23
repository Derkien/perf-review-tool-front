import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

// change entity-state-transitions-journal (ред. 3/4): раздел «Схемы переходов» (переключатель
// машин над схемой — машина сменяется на месте; график по умолчанию, таблица за переключателем;
// схема цикла — только управляющим циклами) и «Журнал переходов» (журнал отдельной страницей,
// «Обновить» — в прибитом блоке фильтров); окна переходов — entity-transitions-dialog.spec.ts.
// Мокается только API-слой: фильтры проверяются по уходящим запросам с точными аргументами.
const { toastAdd, statesMock, adminMock, MACHINES, PAGE, SESSION, CYCLE } = vi.hoisted(() => {
  const toastAdd = vi.fn()
  const machine = (type: string, title: string, description: string,
                   places: { name: string; label: string; description: string }[],
                   transitions: { name: string; label: string; actors: string; from: string[];
                                  to: string | null; preconditions: string[]; effects: string[]
                                  ui: string; birth_places?: string[]; gate?: string | null
                                  gate_enabled?: boolean | null; assignments?: string | null }[]) =>
    ({ type, title, description, places,
       transitions: transitions.map((t) => ({
         birth_places: [], gate: null, gate_enabled: null, assignments: null, ...t })) })
  const SESSION = machine('assessment_session', 'Ассесмент-сессия',
    'Жизненный цикл сессии оценки компетенций',
    [
      { name: 'open', label: 'в работе', description: 'активная сессия' },
      { name: 'pending_approval', label: 'на утверждении', description: 'все стороны закрыты' },
      { name: 'completed', label: 'завершена', description: 'результат применён' },
      { name: 'annulled', label: 'аннулирована', description: 'остановлена админом' },
    ],
    [
      { name: 'launch', label: 'Запустить сессию', actors: 'руководитель, админ', from: [],
        to: 'open', preconditions: ['нет активной сессии'], effects: ['снапшот схем'],
        ui: 'карточка сотрудника' },
      { name: 'edit_draft_marks', label: 'Черновик: отметка', actors: 'исполнитель', from: ['open'],
        to: null, preconditions: ['сторона в работе'], effects: ['черновик сохранён'],
        ui: 'карточка сотрудника' },
      { name: 'annul', label: 'Аннулировать сессию', actors: 'администратор',
        from: ['open', 'pending_approval', 'completed'], to: 'annulled',
        preconditions: ['причина обязательна'], effects: ['задания отменены', 'отметки скрыты'],
        ui: 'карточка; реестр' },
    ])
  const mini = (type: string, title: string, description: string, place: string, action: string) =>
    machine(type, title, description,
      [{ name: 'initial', label: place, description: '' }, { name: 'done', label: 'закрыто', description: '' }],
      [{ name: 'start', label: action, actors: 'админ', from: [], to: 'initial',
        preconditions: [], effects: [], ui: '' }])
  const CYCLE = machine('review_cycle', 'Цикл ревью', 'Стадии цикла перф-ревью',
    [{ name: 'preparation', label: 'подготовка', description: 'состав цикла' },
     { name: 'closed', label: 'закрыт', description: 'итоги подведены' }],
    [{ name: 'create', label: 'Создать цикл', actors: 'админ', from: [], to: 'preparation',
       birth_places: ['preparation', 'closed'],
       preconditions: ['стартовую стадию выбирает создатель'], effects: [], ui: 'дашборд' },
     { name: 'cancel', label: 'Отменить цикл', actors: 'админ', from: ['preparation'],
      to: 'closed', preconditions: [], effects: [], ui: 'дашборд',
      gate: 'ачивки у всех', gate_enabled: true }])
  // все 13 машин каталога — в порядке реестра API (обзор строит пилюли из каталога)
  const MACHINES = { types: [
    CYCLE,
    mini('cycle_participant', 'Участник цикла', 'Жизненный цикл участника цикла', 'приглашён', 'Включить'),
    mini('self_review', 'Селф-ревью', 'Жизненный цикл селф-ревью', 'черновик', 'Отправить'),
    mini('leader_assessment', 'Предоценка руководителя', 'Жизненный цикл предоценки', 'черновик', 'Отправить'),
    mini('calibration_session', 'Калибровочная сессия', 'Жизненный цикл калибровочной сессии', 'голосование', 'Закрыть'),
    mini('calibration_item', 'Пункт калибровки', 'Жизненный цикл пункта калибровки', 'ожидает', 'Согласовать'),
    mini('decision', 'Решение', 'Жизненный цикл решения', 'черновик', 'Утвердить'),
    mini('raise_nomination', 'Номинация на повышение', 'Жизненный цикл номинации', 'предложена', 'Согласовать'),
    SESSION,
    mini('assessment_session_side', 'Сторона сессии', 'Жизненный цикл стороны сессии', 'в работе', 'Закрыть'),
    mini('schema_version', 'Версия схемы', 'Жизненный цикл версии схемы', 'черновик', 'Активировать'),
    mini('assignment_launch', 'Запуск', 'Жизненный цикл запуска', 'составлен', 'Запустить'),
    mini('assignment', 'Задание', 'Жизненный цикл задания', 'открыто', 'Отметить'),
  ] }
  // журнал: коды в строках; подписи фронт берёт из каталога
  const PAGE = {
    items: [
      { id: 5, entity_type: 'assessment_session', entity_id: 21, entity_title: 'Дзюба В.В.',
        transition: 'launch', from_state: null, to_state: 'open', actor_user_id: 3,
        actor_name: 'Гриценко Ольга', created_at: '2026-12-17T10:05:00',
        reason_code: null, reason_text: 'нужна переоценка', context: {} },
      { id: 4, entity_type: 'review_cycle', entity_id: 3, entity_title: 'Цикл 2026',
        transition: 'cancel', from_state: 'preparation', to_state: 'closed', actor_user_id: null,
        actor_name: null, created_at: '2026-12-16T09:00:00', reason_code: 'admin_cancel',
        reason_text: null, context: {} },
    ],
    total: 2, page: 1, page_size: 50,
    facets: {
      entity_type: { assessment_session: 1, review_cycle: 1 },
      transition: { launch: 1, cancel: 1 },
      actor: { system: 1, user: 1 },
      period: { 7: 2, 30: 2 },
    },
  }
  const statesMock = {
    catalog: vi.fn(async () => MACHINES),
    transitions: vi.fn(async () => PAGE),
  }
  const adminMock = {
    users: vi.fn(async () => []),
    putSettings: vi.fn(async () => ({})),
    settings: vi.fn(async () => ({ org_levels: ['Отдел', 'Команда'],
      autocalibration_weights: {}, raise_rules: {}, leader_assessment: {},
      workflow_gates: {}, delegation: {}, competency_reassessment: {},
    })),
    permissionsCatalog: vi.fn(async () => ({ roles: [], superuser_role: 'admin', permissions: [], matrix: {} })),
    activity: vi.fn(async () => ({ items: [], total: 0, facets: { section: {}, type: {} } })),
    audit: vi.fn(async () => ({ items: [], total: 0, facets: { entity: {}, action: {} } })),
  }
  return { toastAdd, statesMock, adminMock, MACHINES, PAGE, SESSION, CYCLE }
})

// адрес — реактивный, как настоящий route: раздел слушает params.id и ?entity_id
// (панели админки живут в DOM одновременно и не перемонтируются)
const { routeState, pushMock, replaceMock } = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  return {
    routeState: reactive({ path: '/admin', params: {} as Record<string, string>,
                           query: {} as Record<string, string> }),
    pushMock: vi.fn(async () => undefined),
    replaceMock: vi.fn(async () => undefined),
  }
})

vi.mock('../src/api/endpoints', () => ({
  statesApi: statesMock,
  adminApi: adminMock,
  reviewsApi: {},
  notificationsApi: { unreadCount: vi.fn(async () => ({ count: 0 })) },
  competenciesApi: {
    schemasCoverage: vi.fn(async () => []), schemas: vi.fn(async () => ({ groups: [], roles_without_schemas: [] })) },
  competencyTypesApi: { all: vi.fn(async () => []) },
  dictionariesApi: {
    list: vi.fn(async () => []),
    items: vi.fn(async () => []),
    importPreview: vi.fn(), importApply: vi.fn(), export: vi.fn(),
    createItem: vi.fn(), patchItem: vi.fn(),
    createDictionary: vi.fn(), patchDictionary: vi.fn(),
  },
  assignmentsApi: {},
  adminAssignmentsApi: {
    list: vi.fn(async () => ({ items: [], total: 0, kind_titles: {}, counts: { overdue: 0 } })),
  },
  adminSessionsApi: {
    list: vi.fn(async () => ({ items: [], total: 0,
      counts: { overdue: 0, needs_review: 0, filled: 0, on_approval: 0 }, status_counts: {} })),
  },
  reassessmentApi: { launches: vi.fn(async () => ({ items: [], status_counts: {} })) },
  // раздел «Запуски циклов» (в тестах есть ROLE_C_CYCLE) монтируется вместе со
  // страницей: список пуст
  cycleLaunchApi: { list: vi.fn(async () => ({ items: [], status_counts: {} })), card: vi.fn(), createDraft: vi.fn(),
    saveDraft: vi.fn(), deleteDraft: vi.fn(), preview: vi.fn(), check: vi.fn(), launch: vi.fn() },
  positionsApi: { list: vi.fn(async () => []) },
  staffApi: { listEmployees: vi.fn(async () => []), orgUnits: vi.fn(async () => []),
    orgLevels: vi.fn(async () => []) },
  hrEventsApi: { places: vi.fn(async () => []), decisions: vi.fn(async () => []) },
  // раздел «Уведомления» и фильтр вида журнала (notifications-admin-registry)
  deliveryApi: {
    outbox: vi.fn(async () => ({ total: 0, items: [] })),
    kinds: vi.fn(async () => ({ channels: ['inapp'], kinds: [] })),
    notificationRecipients: vi.fn(async () => []),
    notifications: vi.fn(async () => ({ total: 0, items: [], counts: { unread: 0 } })),
  },
  trackAction: vi.fn(),
  postActivity: vi.fn(async () => undefined),
  errMsg: (e: unknown) => String(e),
}))
vi.mock('vue-router', () => ({
  useRoute: () => routeState,
  useRouter: () => ({ push: pushMock, replace: replaceMock, resolve: vi.fn(() => ({ href: '#' })) }),
  onBeforeRouteUpdate: () => undefined, onBeforeRouteLeave: () => undefined,
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import AdminView from '../src/views/AdminView.vue'
import AppLayout from '../src/layouts/AppLayout.vue'
import Select from 'primevue/select'
import { useAuth } from '../src/stores/auth'
import { _resetMachinesCatalog } from '../src/composables/useMachinesCatalog'

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

function setAuth(perms: string[]) {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = {
    id: 1, email: 'a@x.ru', full_name: 'A', role: 'admin', roles: ['admin'],
    permissions: perms, has_subordinates: true,
  } as any
  return auth
}

const AUDIT = ['ROLE_U_SETTINGS', 'ROLE_R_AUDIT']

// изоляция (01-TESTING): панель админки слушает общий реактивный routeState —
// непогашенный монтирующий реагировал бы на смену адреса уже после конца теста;
// каталог машин кэшируется на уровне модуля — каждый тест начинает с чистым кэшем
const live: ReturnType<typeof mount>[] = []
beforeEach(() => {
  for (const w of live.splice(0)) w.unmount()
  _resetMachinesCatalog()
})

function mountAdmin() {
  const w = mount(AdminView, { global: { stubs: { teleport: true, RadarChart: true } } })
  live.push(w)
  current = w
  return w
}

/** селект фильтра журнала по тестиду — выбор значения, как сделал пользователь */
async function pick(testid: string, value: string | null) {
  const w = current!
  w.findAllComponents(Select).find((c) => c.attributes('data-testid') === testid)!
    .vm.$emit('update:modelValue', value)
  await settle()
}
/** последняя смонтированная страница (mountAdmin назначает) — доступ в тестах раздела */
let current!: ReturnType<typeof mountAdmin>

import SelectButton from 'primevue/selectbutton'

/** переключатель вида страницы машины — кнопкой, как делает пользователь */
async function pickView(label: 'График' | 'Таблица') {
  await current!.findAll('[data-testid="sm-view"] button').find((b) => b.text() === label)!.trigger('click')
  await settle()
}

describe('меню: шестая группа «Стейт-машины» — два раздела', () => {
  const ALL_PERMS = ['ROLE_U_SETTINGS', 'ROLE_U_COMPETENCY_MATRIX', 'ROLE_U_COMPETENCY_REASSESSMENT',
                     'ROLE_U_ASSIGNMENTS', 'ROLE_R_DELIVERY_LOG', 'ROLE_R_AUDIT']

  function mountLayout(perms: string[]) {
    setAuth(perms)
    const w = mount(AppLayout, {
      global: {
        stubs: { teleport: true, RouterView: true },
        config: { globalProperties: { $route: routeState } as never },
      },
    })
    live.push(w)
    return w
  }

  beforeEach(() => {
    vi.clearAllMocks()
    routeState.path = '/admin'
    routeState.params = {}
    routeState.query = {}
  })

  it('разделы стейт-машин в едином меню: журнал — в «Журналах и аудите», схемы — «Процессы»; клик ведёт на свой раздел; пунктов машин нет', async () => {
    const w = mountLayout(ALL_PERMS)
    await settle()
    const titles = w.findAll('.p-panelmenu-header-label').map((t) => t.text())
    // единое меню системы (change ui-rules-guard): рабочий поток + зона «Администрирование»;
    // страницы /notifications и /errors в меню нет (приказ 22.12, order:9–11) —
    // «Уведомления» (журнал, виды, лог) — админ-группа в зоне
    expect(titles).toEqual(['Оценки', 'Цикл ревью', 'Компетенции', 'Ассесменты',
                            'Импорт данных', 'Помощь',
                            'Администрирование', 'Справочники', 'Организационная структура',
                            'Доступ', 'Журналы и аудит', 'Уведомления', 'Процессы'])
    const items = w.findAll('.p-panelmenu-item-label').map((t) => t.text())
    // журнал — отдельной страницей, схемы — отдельной (заказчик 17.12); машин в меню нет;
    // журналы собраны в одной группе; журнала ошибок в меню нет (приказ 22.12)
    const from = items.indexOf('Журнал переходов')
    expect(items.slice(from - 1, from + 1)).toEqual(['Аудит изменений', 'Журнал переходов'])
    expect(items.filter((t) => MACHINES.types.some((m) => m.title === t))).toHaveLength(0)
    const item = (label: string) =>
      w.findAll('[role="treeitem"]').find((li) => li.attributes('aria-label') === label)!
    await item('Журнал переходов').find('.p-panelmenu-item-content').trigger('click')
    await settle()
    expect(pushMock).toHaveBeenLastCalledWith('/admin/transitions-journal')
    await item('Схемы переходов').find('.p-panelmenu-item-content').trigger('click')
    await settle()
    expect(pushMock).toHaveBeenLastCalledWith('/admin/state-machines')
  })

  it('подсветка: страницы машин — «Схемы переходов», журнал — «Журнал переходов» (группы разных разделов)', async () => {
    routeState.path = '/admin/state-machines'
    routeState.params = { section: 'state-machines' }
    const w = mountLayout(ALL_PERMS)
    await settle()
    const currentLabels = (x: ReturnType<typeof mountLayout>) =>
      x.findAll('.p-panelmenu-item.is-current').map((t) => t.text())
    expect(currentLabels(w)).toEqual(['Схемы переходов'])
    w.unmount()
    routeState.path = '/admin/state-machines/review_cycle'
    routeState.params = { section: 'state-machines', id: 'review_cycle' }
    const w2 = mountLayout(ALL_PERMS)
    await settle()
    expect(currentLabels(w2)).toEqual(['Схемы переходов'])
    w2.unmount()
    routeState.path = '/admin/transitions-journal'
    routeState.params = { section: 'transitions-journal' }
    const w3 = mountLayout(ALL_PERMS)
    await settle()
    expect(currentLabels(w3)).toEqual(['Журнал переходов'])
  })

  it('без права чтения журнала пункта «Журнал переходов» нет, «Схемы переходов» — на месте (право раньше списка)', async () => {
    const w = mountLayout(ALL_PERMS.filter((p) => p !== 'ROLE_R_AUDIT'))
    await settle()
    const items = w.findAll('.p-panelmenu-item-label').map((t) => t.text())
    expect(items).not.toContain('Журнал переходов')
    expect(items).toContain('Схемы переходов')
  })
})

describe('раздел «Схемы переходов»: переключатель машин', () => {
  // право на схему цикла — создавать циклы или переключать их стадии (D26)
  const WITH_CYCLE = [...AUDIT, 'ROLE_C_CYCLE']

  beforeEach(() => {
    vi.clearAllMocks()
    routeState.path = '/admin'
    routeState.params = { section: 'state-machines' }
    routeState.query = {}
  })

  it('переключатель: 13 машин пилюлями в порядке каталога; без машины в адресе открыта первая; каталог запрошен один раз', async () => {
    setAuth(WITH_CYCLE)
    mountAdmin()
    await settle()
    // заголовок страницы — название раздела (стандарт админки), машина — подзаголовком
    expect(current.find('h1').text()).toBe('Схемы переходов')
    expect(statesMock.catalog).toHaveBeenCalledTimes(1)
    const chips = current.findAll('.sm-type')
    // порядок пилюль — порядок каталога (реестр API)
    expect(chips.map((c) => c.attributes('data-testid')))
      .toEqual(MACHINES.types.map((t) => `sm-type-${t.type}`))
    for (const [i, t] of MACHINES.types.entries()) {
      expect(chips[i].text()).toBe(t.title)
      // счётчики — подсказкой (title), не текстом пилюли; два факта — строками (К18)
      expect(chips[i].attributes('title'))
        .toBe(`${t.places.length} состояний\n${t.transitions.length} переходов`)
    }
    expect(chips[0].attributes('aria-selected')).toBe('true')
    expect(current.find('.sm-title').text()).toBe(MACHINES.types[0]!.title)
  })

  it('машина сменяется на месте: клик по пилюле — replace на её адрес (без ухода со страницы и листания машинами стрелкой «назад»)', async () => {
    setAuth(WITH_CYCLE)
    mountAdmin()
    await settle()
    // крошки «назад к обзору» нет: обзора-страницы больше нет
    expect(current.find('[data-testid="sm-back"]').exists()).toBe(false)
    await current.find('[data-testid="sm-type-self_review"]').trigger('click')
    await settle()
    expect(replaceMock).toHaveBeenCalledWith({ path: '/admin/state-machines/self_review' })
    expect(pushMock).not.toHaveBeenCalled()
    // адрес сменился — машина сменяется на месте, панель не перемонтировалась
    routeState.params = { section: 'state-machines', id: 'self_review' }
    await settle()
    expect(current.find('.sm-title').text()).toBe('Селф-ревью')
    expect(current.find('[data-testid="sm-type-self_review"]').attributes('aria-selected')).toBe('true')
    expect(current.find('[data-testid="sm-type-review_cycle"]').attributes('aria-selected')).toBe('false')
    expect(statesMock.catalog).toHaveBeenCalledTimes(1)
    // клик по уже открытой машине адрес не переписывает
    vi.clearAllMocks()
    await current.find('[data-testid="sm-type-self_review"]').trigger('click')
    expect(replaceMock).not.toHaveBeenCalled()
  })

  it('журнала на страницах схем нет — ни таблицы, ни запроса (журнал — свой раздел)', async () => {
    setAuth(WITH_CYCLE)
    mountAdmin()
    await settle()
    expect(current.find('[data-testid="sm-journal"]').exists()).toBe(false)
    expect(statesMock.transitions).not.toHaveBeenCalled()
  })

  it('схема цикла — только управляющим циклами: без права машины цикла нет в переключателе, прямая ссылка открывает первую доступную', async () => {
    setAuth(AUDIT) // есть право чтения журнала, права на циклы нет
    routeState.params = { section: 'state-machines', id: 'review_cycle' }
    mountAdmin()
    await settle()
    expect(current.find('[data-testid="sm-type-review_cycle"]').exists()).toBe(false)
    expect(current.find('.sm-title').text()).toBe('Участник цикла')
    expect(current.find('[data-testid="sm-type-cycle_participant"]').attributes('aria-selected')).toBe('true')
    // ссылка на машину цикла из «Настроек цикла» — за тем же правом
    expect(current.find('[data-testid="cycle-state-machine-link"]').exists()).toBe(false)
    current.unmount()
    live.splice(live.indexOf(current), 1)
    // одного права переключать стадии достаточно (создавать циклы не обязательно)
    setAuth([...AUDIT, 'ROLE_U_CYCLE_STAGE'])
    mountAdmin()
    await settle()
    expect(current.find('[data-testid="sm-type-review_cycle"]').attributes('aria-selected')).toBe('true')
    expect(current.find('.sm-title').text()).toBe('Цикл ревью')
    expect(current.find('[data-testid="cycle-state-machine-link"]').exists()).toBe(true)
  })

  it('цикл ревью нарисован тем же графиком, что и остальные машины: состояния и линии — из каталога (заказчик 18.12: та же тулза)', async () => {
    setAuth([...AUDIT, 'ROLE_U_CYCLE_STAGE'])
    routeState.params = { section: 'state-machines', id: 'review_cycle' }
    mountAdmin()
    await settle()
    const diagram = current.find('[data-testid="sm-diagram"]')
    expect(diagram.exists()).toBe(true)
    for (const p of CYCLE.places) {
      expect(diagram.find(`[data-testid="sm-node-${p.name}"]`).exists()).toBe(true)
    }
    // создание — из начальной точки, отмена — линией с точкой на источнике
    expect(diagram.find('[data-testid="sm-edge-create"]').exists()).toBe(true)
    expect(diagram.find('[data-testid="sm-edge-cancel"]').attributes('data-from')).toBe('preparation')
    // переход за гейтом — значок в плашке линии с состоянием гейта; над графиком — легенда:
    // те же значки, с подписью словами (заказчик 18.12: «значок замка не понятный, в легенде
    // нет подписи»)
    expect(diagram.find('[data-testid="sm-badge-gate-cancel"]').attributes('data-on')).toBe('true')
    expect(diagram.find('[data-testid="sm-badge-assignments-cancel"]').exists()).toBe(false)
    const legend = current.find('[data-testid="sm-legend"]')
    expect(legend.exists()).toBe(true)
    // (текст пункта — вместе с содержимым значка: у галочки это её символ)
    expect(legend.find('[data-testid="sm-legend-gate-on"]').text())
      .toContain('Гейт включён — переход заблокирован, пока условие не выполнено')
    expect(legend.find('[data-testid="sm-legend-gate-off"]').text()).toContain('Гейт выключен — условие не проверяется')
    expect(legend.find('[data-testid="sm-legend-assignments"]').text()).toContain('Переход создаёт задания')
    // в легенде — нарисованные значки, те же, что на схеме
    expect(legend.findAll('svg.sm-badge')).toHaveLength(3)
  })

  it('каталог — один запрос на визит; после смены гейта в «Настройках цикла» перечитан, значок показывает новое состояние', async () => {
    setAuth([...AUDIT, 'ROLE_C_CYCLE'])
    routeState.params = { section: 'state-machines', id: 'review_cycle' }
    mountAdmin()
    await settle()
    expect(statesMock.catalog).toHaveBeenCalledTimes(1)
    expect(current.find('[data-testid="sm-badge-gate-cancel"]').attributes('data-on')).toBe('true')
    // валидатор выключили: настройка сохранена, каталог устарел
    const off = { types: MACHINES.types.map((m) => m.type !== 'review_cycle' ? m : {
      ...m, transitions: m.transitions.map((t) => t.name === 'cancel' ? { ...t, gate_enabled: false } : t) }) }
    statesMock.catalog.mockResolvedValueOnce(off as never)
    // валидатор «ачивки у всех → пиры» — переключатель в «Настройках цикла»
    const toggle = current.findAll('label').find((l) => l.text().includes('Ачивки у всех'))!.find('input')
    await toggle.setValue(true)
    await settle()
    expect(adminMock.putSettings).toHaveBeenCalledWith({ workflow_gates: {
      self_review_gate: true, leader_assessment_gate: true, calibration_finished_gate: true } })
    // уход и возврат в раздел — каталог перечитан, пока читался — прежний график на экране
    routeState.params = { section: 'transitions-journal' }
    await settle()
    routeState.params = { section: 'state-machines', id: 'review_cycle' }
    await settle()
    expect(statesMock.catalog).toHaveBeenCalledTimes(2)
    expect(current.find('[data-testid="sm-badge-gate-cancel"]').attributes('data-on')).toBe('false')
  })
})

describe('раздел «Журнал переходов»', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeState.path = '/admin'
    routeState.params = { section: 'transitions-journal' }
    routeState.query = {}
  })

  it('журнал: первый запрос — страница 50, новые первыми; коды строк подписаны из каталога', async () => {
    setAuth(AUDIT)
    mountAdmin()
    await settle()
    expect(statesMock.transitions).toHaveBeenCalledWith(expect.objectContaining({
      page: 1, page_size: 50, sort_by: 'created_at', sort_order: 'desc' }))
    // заголовок несёт страница админки — в панели журнала второго такого же нет
    expect(current.find('h1').text()).toBe('Журнал переходов')
    expect(current.find('[data-testid="sm-journal"] .journal-title').exists()).toBe(false)
    const text = current.find('[data-testid="sm-journal"]').text()
    // подписи кодов — из каталога; создание — «—» вместо исходного состояния
    expect(text).toContain('Запустить сессию')
    expect(text).toContain('Отменить цикл')
    expect(text).toContain('— → в работе')
    expect(text).toContain('подготовка → закрыт')
    expect(text).toContain('Дзюба В.В. · #21')
    expect(text).toContain('Цикл 2026 · #3')
    // кто и причина: пользователь назван, система — словом; текст причины выше кода
    expect(text).toContain('Гриценко Ольга')
    expect(text).toContain('система')
    expect(text).toContain('нужна переоценка')
    expect(text).toContain('admin_cancel')
    expect(current.find('[data-testid="sm-journal-row-5"]').exists()).toBe(true)
  })

  it('фасеты — в вариантах фильтров и плашках: «значение · N» считает сервер', async () => {
    setAuth(AUDIT)
    mountAdmin()
    await settle()
    const options = (testid: string) =>
      (current!.findAllComponents(Select).find((c) => c.attributes('data-testid') === testid)!
        .props('options') as { label: string; value: string }[])
    expect(options('sm-filter-type'))
      .toEqual([{ label: 'Ассесмент-сессия · 1', value: 'assessment_session' },
                { label: 'Цикл ревью · 1', value: 'review_cycle' }])
    const chip = (testid: string) => current!.find(`[data-testid="${testid}"]`).text()
    expect(chip('sm-chip-actor-system')).toBe('Системные · 1')
    expect(chip('sm-chip-actor-user')).toBe('Пользователи · 1')
    expect(chip('sm-chip-period-7')).toBe('За 7 дней · 2')
    expect(chip('sm-chip-period-30')).toBe('За 30 дней · 2')
  })

  it('каждый фильтр уходит в запрос своими аргументами', async () => {
    setAuth(AUDIT)
    mountAdmin()
    await settle()
    // тип: сужает журнал и открывает варианты перехода/состояния этого типа
    await pick('sm-filter-type', 'assessment_session')
    expect(statesMock.transitions).toHaveBeenLastCalledWith(expect.objectContaining({
      entity_type: 'assessment_session', page: 1 }))
    const options = (testid: string) =>
      (current!.findAllComponents(Select).find((c) => c.attributes('data-testid') === testid)!
        .props('options') as { label: string; value: string }[])
    // переходы без смены состояния в фильтре не нужны; счётчик — под остальными фильтрами
    expect(options('sm-filter-transition'))
      .toEqual([{ label: 'Запустить сессию · 1', value: 'launch' },
                { label: 'Аннулировать сессию · 0', value: 'annul' }])
    expect(options('sm-filter-state').map((o) => o.value))
      .toEqual(['open', 'pending_approval', 'completed', 'annulled'])
    await pick('sm-filter-transition', 'annul')
    expect(statesMock.transitions).toHaveBeenLastCalledWith(
      expect.objectContaining({ entity_type: 'assessment_session', transition: 'annul' }))
    await pick('sm-filter-state', 'annulled')
    expect(statesMock.transitions).toHaveBeenLastCalledWith(expect.objectContaining({ to_state: 'annulled' }))
    // плашки: кто и когда
    await current!.find('[data-testid="sm-chip-actor-user"]').trigger('click')
    await settle()
    expect(statesMock.transitions).toHaveBeenLastCalledWith(expect.objectContaining({ actor: 'user' }))
    await current!.find('[data-testid="sm-chip-period-30"]').trigger('click')
    await settle()
    expect(statesMock.transitions).toHaveBeenLastCalledWith(expect.objectContaining({ period_days: 30 }))
    // поиск — дебаунсом, подстрока названия/номера
    await current!.find('[data-testid="sm-filter-q"]').setValue('Дзюба')
    await settle(400)
    expect(statesMock.transitions).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'Дзюба' }))
  })

  it('адрес с типом и номером сущности (ссылка из окна переходов): журнал сужен; снятие чипа возвращает журнал типа', async () => {
    setAuth(AUDIT)
    routeState.query = { entity_type: 'assessment_session', entity_id: '21' }
    mountAdmin()
    await settle()
    expect(statesMock.transitions).toHaveBeenCalledWith(expect.objectContaining({
      entity_type: 'assessment_session', entity_id: 21 }))
    expect(current.find('[data-testid="sm-entity-chip"]').text()).toContain('Сущность #21')
    await current.find('[data-testid="sm-entity-chip-clear"]').trigger('click')
    expect(replaceMock).toHaveBeenCalledWith(expect.objectContaining({
      query: expect.objectContaining({ entity_type: undefined, entity_id: undefined }) }))
    // адрес сменился — сущности в нём нет; тип остаётся выбранным фильтром
    routeState.query = {}
    await settle()
    expect(statesMock.transitions).toHaveBeenLastCalledWith(expect.objectContaining({
      entity_type: 'assessment_session', entity_id: undefined }))
    expect(current.find('[data-testid="sm-entity-chip"]').exists()).toBe(false)
  })

  it('номер сущности без типа в адресе фильтр не задаёт (номера разных сущностей пересекаются)', async () => {
    setAuth(AUDIT)
    routeState.query = { entity_id: '21' }
    mountAdmin()
    await settle()
    expect(statesMock.transitions).toHaveBeenLastCalledWith(
      expect.objectContaining({ entity_id: undefined, entity_type: undefined }))
  })

  it('«Обновить» — в прибитом блоке фильтров (на виду при прокрутке), перечитывает выборку с теми же фильтрами', async () => {
    setAuth(AUDIT)
    mountAdmin()
    await settle()
    await pick('sm-filter-type', 'assessment_session')
    const refresh = current.find('[data-testid="sm-journal-refresh"]')
    expect(refresh.exists()).toBe(true)
    // кнопка — внутри блока фильтров; над таблицей в шапке её нет
    expect(refresh.element.closest('.app-table-filters')).not.toBeNull()
    expect(current.find('.journal-head button').exists()).toBe(false)
    statesMock.transitions.mockClear()
    await refresh.trigger('click')
    expect(statesMock.transitions).toHaveBeenCalledTimes(1)
    expect(statesMock.transitions).toHaveBeenLastCalledWith(expect.objectContaining({
      entity_type: 'assessment_session', page: 1, sort_by: 'created_at', sort_order: 'desc' }))
  })

  it('без права чтения аудита: раздел не показывается, журнала нет — схемы остаются доступными', async () => {
    setAuth(['ROLE_U_SETTINGS'])
    mountAdmin()
    await settle()
    expect(statesMock.transitions).not.toHaveBeenCalled()
    expect(current.find('[data-testid="sm-journal"]').exists()).toBe(false)
  })
})

describe('страница машины', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeState.path = '/admin'
    routeState.params = { section: 'state-machines' }
    routeState.query = {}
  })

  it('по умолчанию график из каталога: каждое состояние — узел, таблицы нет; журнал не запрашивается', async () => {
    setAuth(AUDIT)
    routeState.params = { section: 'state-machines', id: 'assessment_session' }
    mountAdmin()
    await settle()
    expect(statesMock.catalog).toHaveBeenCalledTimes(1)
    expect(statesMock.transitions).not.toHaveBeenCalled()
    // заголовок страницы — раздел, машина — подзаголовком; в переключателе выбрана она
    expect(current.find('h1').text()).toBe('Схемы переходов')
    expect(current.find('.sm-title').text()).toBe('Ассесмент-сессия')
    expect(current.find('[data-testid="sm-type-assessment_session"]').attributes('aria-selected')).toBe('true')
    // у машины без гейтов и заданий легенды значков нет
    expect(current.find('[data-testid="sm-legend"]').exists()).toBe(false)
    expect(current.find('[data-testid="sm-diagram"]').exists()).toBe(true)
    for (const p of SESSION.places) {
      expect(current.find(`[data-testid="sm-node-${p.name}"]`).text()).toContain(p.label)
    }
    // линии — по переходам со сменой состояния; действие без смены — списком
    expect(current.find('[data-testid="sm-edge-launch"]').exists()).toBe(true)
    expect(current.find('[data-testid="sm-edge-annul"]').exists()).toBe(true)
    expect(current.find('[data-testid="sm-nochange-edit_draft_marks"]').text()).toContain('Черновик: отметка')
    expect(current.find('[data-testid="sm-matrix"]').exists()).toBe(false)
  })

  it('переключатель «Таблица»: матрица из каталога — все переходы и состояния, «без смены», псевдоколонка создания', async () => {
    setAuth(AUDIT)
    routeState.params = { section: 'state-machines', id: 'assessment_session' }
    mountAdmin()
    await settle()
    await pickView('Таблица')
    expect(current.find('[data-testid="sm-diagram"]').exists()).toBe(false)
    const matrix = current.find('[data-testid="sm-matrix"]')
    const text = matrix.text()
    for (const p of SESSION.places) expect(text).toContain(p.label)
    expect(text).toContain('нет сессии')
    for (const t of SESSION.transitions) {
      expect(current.find(`[data-testid="sm-row-${t.name}"]`).exists()).toBe(true)
    }
    const row = (name: string) =>
      current.findAll('tr').find((r) => r.find(`[data-testid="sm-row-${name}"]`).exists())!
    // launch: from пуст → «→ в работе» в псевдоколонке «нет сессии»
    expect(row('launch').text()).toContain('→ в работе')
    // annul: одно действие из трёх состояний
    expect(row('annul').text().split('→ аннулирована').length - 1).toBe(3)
    // edit_draft_marks: to=null → «без смены»
    expect(row('edit_draft_marks').text()).toContain('без смены')
    // журнала и в таблице нет: страница машины — только схема
    expect(statesMock.transitions).not.toHaveBeenCalled()
    await pickView('График')
    expect(current.find('[data-testid="sm-diagram"]').exists()).toBe(true)
  })

  it('выбор вида переходит с машины на машину; каталог не перечитывается', async () => {
    setAuth([...AUDIT, 'ROLE_C_CYCLE'])
    routeState.params = { section: 'state-machines', id: 'assessment_session' }
    mountAdmin()
    await settle()
    await pickView('Таблица')
    // URL сменился, компонент не перемонтировался (панель админки переиспользуется)
    routeState.params = { section: 'state-machines', id: 'review_cycle' }
    await settle()
    expect(current.find('.sm-title').text()).toBe('Цикл ревью')
    expect(current.find('[data-testid="sm-matrix"]').exists()).toBe(true)
    expect(current.find('[data-testid="sm-row-create"]').exists()).toBe(true)
    expect(statesMock.catalog).toHaveBeenCalledTimes(1)
  })

  it('переход создания с выбором стартового состояния: состояние по умолчанию и выбор названы в матрице', async () => {
    setAuth([...AUDIT, 'ROLE_C_CYCLE'])
    routeState.params = { section: 'state-machines', id: 'review_cycle' }
    mountAdmin()
    await settle()
    await pickView('Таблица')
    const row = current.findAll('tr').find((r) => r.find(`[data-testid="sm-row-create"]`).exists())!
    expect(row.text()).toContain('→ подготовка или иное стартовое состояние')
  })

  it('раскрытие строки: кто, условия, последствия, где в интерфейсе', async () => {
    setAuth(AUDIT)
    routeState.params = { section: 'state-machines', id: 'assessment_session' }
    mountAdmin()
    await settle()
    await pickView('Таблица')
    await current.find('.p-datatable-row-toggle-button').trigger('click')
    await settle()
    const text = current.find('[data-testid="sm-matrix"]').text()
    expect(text).toContain('Кто')
    expect(text).toContain('Условия')
    expect(text).toContain('Что произойдёт')
    expect(text).toContain('Где в интерфейсе')
    expect(text).toContain('нет активной сессии')
    expect(text).toContain('карточка сотрудника')
  })

  it('график другой машины — тот же компонент: у «Задания» свои узлы и линия создания', async () => {
    setAuth(['ROLE_U_SETTINGS'])
    routeState.params = { section: 'state-machines', id: 'assignment' }
    mountAdmin()
    await settle()
    // схемы доступны и без права чтения журнала
    expect(current.find('[data-testid="sm-node-initial"]').text()).toContain('открыто')
    expect(current.find('[data-testid="sm-edge-start"]').exists()).toBe(true)
  })
})
