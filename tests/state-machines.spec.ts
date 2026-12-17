import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

// change entity-state-transitions-journal: раздел «Стейт-машины» — меню, обзор,
// страницы типов (матрица из каталога, у цикла — схема), журнал переходов.
// Мокается только API-слой: фильтры проверяются по уходящим запросам с точными аргументами.
const { toastAdd, statesMock, adminMock, MACHINES, PAGE, SESSION } = vi.hoisted(() => {
  const toastAdd = vi.fn()
  const machine = (type: string, title: string, description: string,
                   places: { name: string; label: string; description: string }[],
                   transitions: { name: string; label: string; actors: string; from: string[];
                                  to: string | null; preconditions: string[]; effects: string[]
                                  ui: string; birth_places?: string[] }[]) =>
    ({ type, title, description, places,
       transitions: transitions.map((t) => ({ birth_places: [], ...t })) })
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
      to: 'closed', preconditions: [], effects: [], ui: 'дашборд' }])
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
    settings: vi.fn(async () => ({
      autocalibration_weights: {}, raise_rules: {}, leader_assessment: {},
      workflow_gates: {}, delegation: {}, competency_reassessment: {},
    })),
    permissionsCatalog: vi.fn(async () => ({ roles: [], superuser_role: 'admin', permissions: [], matrix: {} })),
    activity: vi.fn(async () => ({ items: [], total: 0, facets: { section: {}, type: {} } })),
    audit: vi.fn(async () => ({ items: [], total: 0, facets: { entity: {}, action: {} } })),
  }
  return { toastAdd, statesMock, adminMock, MACHINES, PAGE, SESSION }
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
  reviewsApi: { workflowSchema: vi.fn(async () => ({
    places: [{ name: 'preparation', label: 'Подготовка', description: '' }],
    transitions: [
      { name: 'start_self_review', from: ['preparation'], to: 'self-review',
        label: 'старт ревью', permission: 'p', description: 'd', gate: null,
        gate_label: null, gate_enabled: null,
        assignments: 'карточка селф-ревью + переоценка компетенций' },
    ],
  })) },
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
      counts: { overdue: 0, needs_review: 0, filled: 0, on_approval: 0 } })),
  },
  reassessmentApi: { launches: vi.fn(async () => []) },
  staffApi: { listEmployees: vi.fn(async () => []), orgUnits: vi.fn(async () => []) },
  deliveryApi: { outbox: vi.fn(async () => ({ total: 0, items: [] })) },
  trackAction: vi.fn(),
  postActivity: vi.fn(async () => undefined),
  errMsg: (e: unknown) => String(e),
}))
vi.mock('vue-router', () => ({
  useRoute: () => routeState,
  useRouter: () => ({ push: pushMock, replace: replaceMock, resolve: vi.fn(() => ({ href: '#' })) }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import AdminView from '../src/views/AdminView.vue'
import AppLayout from '../src/layouts/AppLayout.vue'
import Select from 'primevue/select'
import { useAuth } from '../src/stores/auth'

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
// непогашенный монтирующий реагировал бы на смену адреса уже после конца теста
const live: ReturnType<typeof mount>[] = []
beforeEach(() => {
  for (const w of live.splice(0)) w.unmount()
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

describe('меню: шестая группа «Стейт-машины»', () => {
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

  it('в группе ровно один пункт «Журнал переходов» — типы в меню не дублируются; клик ведёт на обзор', async () => {
    const w = mountLayout(ALL_PERMS)
    await settle()
    const titles = w.findAll('.p-panelmenu-header-label').map((t) => t.text())
    expect(titles).toEqual(['Доступ', 'Цикл ревью', 'Компетенции', 'Оценки', 'Стейт-машины', 'Контроль'])
    const items = w.findAll('.p-panelmenu-item-label').map((t) => t.text())
    // один пункт на весь раздел: перечень типов — плитками обзора, не пунктами меню
    expect(items.slice(items.indexOf('Журнал переходов'), items.indexOf('Журнал переходов') + 1))
      .toEqual(['Журнал переходов'])
    expect(items.filter((t) => t === 'Журнал переходов')).toHaveLength(1)
    await w.findAll('[role="treeitem"]').find((li) => li.attributes('aria-label') === 'Журнал переходов')!
      .find('.p-panelmenu-item-content').trigger('click')
    await settle()
    expect(pushMock).toHaveBeenCalledWith('/admin/state-machines')
  })

  it('пункт подсвечен на всех страницах раздела: обзор, страница типа, журнал сущности', async () => {
    routeState.params = { section: 'state-machines' }
    const w = mountLayout(ALL_PERMS)
    await settle()
    expect(w.findAll('.p-panelmenu-item.is-current').map((t) => t.text())).toEqual(['Журнал переходов'])
    w.unmount()
    routeState.params = { section: 'state-machines', id: 'review_cycle' }
    const w2 = mountLayout(ALL_PERMS)
    await settle()
    expect(w2.findAll('.p-panelmenu-item.is-current').map((t) => t.text())).toEqual(['Журнал переходов'])
    w2.unmount()
    routeState.params = { section: 'state-machines', id: 'self_review' }
    routeState.query = { entity_id: '5' }
    const w3 = mountLayout(ALL_PERMS)
    await settle()
    expect(w3.findAll('.p-panelmenu-item.is-current').map((t) => t.text())).toEqual(['Журнал переходов'])
  })
})

describe('раздел «Стейт-машины»: обзор', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeState.path = '/admin'
    routeState.params = { section: 'state-machines' }
    routeState.query = {}
  })

  it('перечень 13 типов пилюлями в порядке каталога; счётчики — в подсказке; каталог запрошен один раз', async () => {
    setAuth(AUDIT)
    mountAdmin()
    await settle()
    expect(current.find('h1').text()).toBe('Стейт-машины')
    expect(statesMock.catalog).toHaveBeenCalledTimes(1)
    const cards = MACHINES.types.map((t) => current!.find(`[data-testid="sm-type-${t.type}"]`))
    for (const [i, t] of MACHINES.types.entries()) {
      expect(cards[i].exists()).toBe(true)
      expect(cards[i].text()).toContain(t.title)
      // плитка компактная: пояснение машины — на её странице, не на плитке
      expect(cards[i].text()).not.toContain(t.description)
      // счётчики «N состояний · M переходов» — подсказкой (title), не текстом плитки
      expect(cards[i].attributes('title'))
        .toBe(`${t.places.length} состояний · ${t.transitions.length} переходов`)
      expect(cards[i].attributes('to')).toBe(`/admin/state-machines/${t.type}`)
    }
    // порядок пилюль — порядок каталога (реестр API)
    expect(current.findAll('.sm-type').map((c) => c.attributes('data-testid')))
      .toEqual(MACHINES.types.map((t) => `sm-type-${t.type}`))
    // журнал — сразу за пилюлями: «самое главное» (заказчик 17.12) не уезжает вниз
    expect(journalBefore(current!, '[data-testid="sm-matrix"]')).toBe(false)
    expect(current.findAll('[data-testid="sm-journal"]')).toHaveLength(1)
  })

  it('журнал: первый запрос — страница 50, новые первыми; коды строк подписаны из каталога', async () => {
    setAuth(AUDIT)
    mountAdmin()
    await settle()
    expect(statesMock.transitions).toHaveBeenCalledWith(expect.objectContaining({
      page: 1, page_size: 50, sort_by: 'created_at', sort_order: 'desc' }))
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

  it('без права чтения аудита: ни журнала, ни запроса — схема остаётся доступной', async () => {
    setAuth(['ROLE_U_SETTINGS'])
    mountAdmin()
    await settle()
    expect(statesMock.transitions).not.toHaveBeenCalled()
    expect(current.find('[data-testid="sm-journal"]').exists()).toBe(false)
    expect(current.find('[data-testid="sm-type-assessment_session"]').exists()).toBe(true)
  })
})

describe('страница типа', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeState.path = '/admin'
    routeState.params = { section: 'state-machines' }
    routeState.query = {}
  })

  it('матрица из каталога: все переходы и состояния, «без смены», псевдоколонка создания', async () => {
    setAuth(AUDIT)
    routeState.params = { section: 'state-machines', id: 'assessment_session' }
    mountAdmin()
    await settle()
    expect(statesMock.catalog).toHaveBeenCalledTimes(1)
    expect(statesMock.transitions).toHaveBeenCalledWith(expect.objectContaining({
      entity_type: 'assessment_session', page: 1, page_size: 50 }))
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
    // заголовок — название типа с крошкой назад к обзору; журнал — этого типа
    expect(current.find('h1').text()).toContain('Ассесмент-сессия')
    expect(current.find('[data-testid="sm-back"]').attributes('to')).toBe('/admin/state-machines')
  })

  it('переход создания с выбором стартового состояния: состояние по умолчанию и выбор названы в матрице', async () => {
    setAuth(AUDIT)
    routeState.params = { section: 'state-machines', id: 'review_cycle' }
    mountAdmin()
    await settle()
    const row = current.findAll('tr').find((r) => r.find('[data-testid="sm-row-create"]').exists())!
    expect(row.text()).toContain('→ подготовка или иное стартовое состояние')
  })

  it('раскрытие строки: кто, условия, последствия, где в интерфейсе', async () => {
    setAuth(AUDIT)
    routeState.params = { section: 'state-machines', id: 'assessment_session' }
    mountAdmin()
    await settle()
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

  it('у цикла схема стадий стоит над матрицей; значок заданий открывает строку заданий', async () => {
    setAuth(AUDIT)
    routeState.params = { section: 'state-machines', id: 'review_cycle' }
    mountAdmin()
    await settle()
    const schema = current.find('.wf-schema')
    expect(schema.exists()).toBe(true)
    const matrix = current.find('[data-testid="sm-matrix"]')
    expect(matrix.exists()).toBe(true)
    // порядок: схема раньше матрицы
    expect(schema.element.compareDocumentPosition(matrix.element)
      & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // значок «создаёт задания» — на переходе с assignments; клик открывает info со строкой
    expect(statesMock.transitions).toHaveBeenCalledWith(expect.objectContaining({
      entity_type: 'review_cycle' }))
    const badges = current.findAll('[data-testid="wf-assignment-badge"]')
    expect(badges.length).toBe(1)
    await badges[0].trigger('click')
    await settle()
    expect(current.find('[data-testid="wf-assignment-line"]').text())
      .toContain('Создаёт задания: карточка селф-ревью + переоценка компетенций')
  })

  it('?entity_id: журнал сужен до сущности, чип снимает фильтр из адреса', async () => {
    setAuth(AUDIT)
    routeState.params = { section: 'state-machines', id: 'assessment_session' }
    routeState.query = { entity_id: '21' }
    mountAdmin()
    await settle()
    expect(statesMock.transitions).toHaveBeenCalledWith(expect.objectContaining({
      entity_type: 'assessment_session', entity_id: 21 }))
    expect(current.find('[data-testid="sm-entity-chip"]').text()).toContain('Сущность #21')
    // по ссылке «Переходы» пришли за журналом: он выше схемы, а не под ней
    expect(journalBefore(current!, '[data-testid="sm-matrix"]')).toBe(true)
    expect(current.findAll('[data-testid="sm-journal"]')).toHaveLength(1)
    await current.find('[data-testid="sm-entity-chip-clear"]').trigger('click')
    expect(replaceMock).toHaveBeenCalledWith(expect.objectContaining({
      query: expect.objectContaining({ entity_id: undefined }) }))
  })

  it('страница типа без сущности: журнал под схемой', async () => {
    setAuth(AUDIT)
    routeState.params = { section: 'state-machines', id: 'assessment_session' }
    mountAdmin()
    await settle()
    expect(journalBefore(current!, '[data-testid="sm-matrix"]')).toBe(false)
    expect(current.findAll('[data-testid="sm-journal"]')).toHaveLength(1)
  })

  it('смена типа внутри раздела перерисовывает страницу и журнал; каталог не перечитывается', async () => {
    setAuth(AUDIT)
    routeState.params = { section: 'state-machines', id: 'assessment_session' }
    mountAdmin()
    await settle()
    expect(current.find('h1').text()).toContain('Ассесмент-сессия')
    // фильтры страницы типа…
    await current.find('[data-testid="sm-filter-q"]').setValue('Дзюба')
    await current.find('[data-testid="sm-chip-actor-system"]').trigger('click')
    expect(statesMock.transitions).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: 'Дзюба', actor: 'system' }))
    // URL сменился, компонент не перемонтировался (панель админки переиспользуется)
    routeState.params = { section: 'state-machines', id: 'review_cycle' }
    await settle()
    expect(current.find('h1').text()).toContain('Цикл ревью')
    // …на другой странице типа не переносятся: иначе журнал пуст, а причина не видна
    expect(statesMock.transitions).toHaveBeenLastCalledWith(
      expect.objectContaining({ entity_type: 'review_cycle', q: undefined, actor: undefined }))
    expect((current.find('[data-testid="sm-filter-q"]').element as HTMLInputElement).value).toBe('')
    expect(statesMock.catalog).toHaveBeenCalledTimes(1)
  })
})

/** журнал в DOM раньше другого элемента раздела */
function journalBefore(w: ReturnType<typeof mountAdmin>, selector: string): boolean {
  const journal = w.find('[data-testid="sm-journal"]').element
  const other = w.find(selector)
  return other.exists() &&
    Boolean(journal.compareDocumentPosition(other.element) & Node.DOCUMENT_POSITION_FOLLOWING)
}
