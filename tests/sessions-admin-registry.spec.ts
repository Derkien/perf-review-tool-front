import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config, RouterLinkStub } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import Checkbox from 'primevue/checkbox'
import DatePicker from 'primevue/datepicker'
import Select from 'primevue/select'
import MultiSelect from 'primevue/multiselect'

// change assessment-session-admin-registry: вкладка админки — реестр сессий,
// модалка аннулирования, просмотр отметок. Матрица переходов переехала в раздел
// «Стейт-машины» (entity-state-transitions-journal) — здесь ссылка на неё.
// Мокается только API-слой: клики проверяются по уходящим запросам с точными аргументами.
const { toastAdd, confirmAsk, adminSessionsMock, competenciesMock, staffMock, assignmentsMock,
        adminMock, sessionRow, PREVIEW_ACTIVE, PREVIEW_RESULTS, REASONS, COUNTS, STATUS_COUNTS } = vi.hoisted(() => {
  const toastAdd = vi.fn()
  const confirmAsk = vi.fn(async (): Promise<string | null> => 'ok')
  // значения справочника session-annul-reason (сеет миграция бека)
  const REASONS = ['Ошибка запуска', 'Схема разметки изменилась', 'Другое']
  const PREVIEW_ACTIVE = {
    active: { count: 1, names: ['Дзюба В.В.'], employees: 1 },
    results: { count: 0, names: [], employees: 0 }, employees: 1,
    employee_ids: [5],
    // ссылки-«изучить»: сессия для заголовка, открытые задания, кому уйдёт уведомление
    sessions: [{ id: 21, employee_id: 5, status: 'open', employee_name: 'Дзюба Владимир Владимир',
      created_at: '2026-12-16T09:00:00' }],
    open_tasks: 3, notified_employee_ids: [5, 6],
  }
  const PREVIEW_RESULTS: any = {
    active: { count: 0, names: [], employees: 0 },
    results: { count: 2, names: ['Иванов И.И.', 'Петров П.П.'], employees: 2 },
    employees: 2, employee_ids: [7, 8],
    sessions: [{ id: 31, employee_id: 7, status: 'completed', employee_name: 'Иванов И.И.',
      created_at: '2026-11-01T09:00:00' },
    { id: 32, employee_id: 8, status: 'completed', employee_name: 'Петров П.П.',
      created_at: '2026-11-02T09:00:00' }],
    open_tasks: 0, notified_employee_ids: [7, 8],
  }
  const sessionRow = (over: Record<string, unknown>) => ({
    id: 21, employee: { id: 5, full_name: 'Дзюба В.В.' }, org_unit: { id: 1, name: 'Backend' },
    goal: 'regular', status: 'open', deadline: '2026-12-23', overdue: false,
    matrices: [{ id: 31, type_code: 'hard', version: 2 }], self_marks: 3, manager_marks: 2,
    defaults: 0, items_count: 9, forced: false, end_reason: null, end_comment: null,
    annul_reason: null,
    defaults_at_close: 0, needs_review: false, reviewed_at: null, reviewed_by: null,
    review_resolution: null, review_comment: null,
    deadline_changes: 0, last_extension: null,
    // каждая сессия — от запуска (launch-linkage); задания — по этапам с заполненностью
    launch_id: 7,
    tasks: [
      { id: 10, role: 'self', type_code: null, type_name: null, assignee_employee_id: 5,
        assignee_name: 'Дзюба В.В.', status: 'done', filled: 3, total: 9 },
      { id: 11, role: 'manager', type_code: 'hard', type_name: 'Харды', assignee_employee_id: 7,
        assignee_name: 'Гриценко Ольга', status: 'pending', filled: 2, total: 9 },
      // этап без разметки (утверждение) — заполненности нет, строки «Заполнено» не имеет
      { id: 12, role: 'approval', type_code: null, type_name: null, assignee_employee_id: null,
        assignee_name: null, status: 'pending', filled: null, total: null },
    ],
    needs_replacement_types: [],
    created_at: '2026-12-01T10:00:00', closed_at: null, ...over,
  })
  // числа плашек быстрых фильтров (Т9) — сервер считает их под остальными фильтрами
  const COUNTS = { overdue: 0, needs_review: 0, filled: 0, on_approval: 0 }
  // числа вариантов статус-фильтра (Т9) — сервер считает их под прочими фильтрами
  const STATUS_COUNTS = { open: 1, pending_approval: 2, completed: 1 }
  const adminSessionsMock = {
    list: vi.fn(async () => ({ items: [sessionRow({})], total: 1, counts: COUNTS, status_counts: STATUS_COUNTS })),
    marks: vi.fn(async () => ({
      session_id: 21, status: 'cancelled',
      items: [
        { item_id: 1, item: 'Пишет код', type_code: 'hard',
          self: { level: 'C', comment: '', system: false },
          manager: { level: 'B', comment: '', system: true } },
        { item_id: 2, item: 'Тестирует', type_code: 'hard', self: null, manager: null },
      ],
    })),
    annulPreview: vi.fn(async () => PREVIEW_ACTIVE),
    annul: vi.fn(async (): Promise<any> => ({ annulled: [21], skipped: [], relaunched: [], relaunch_failed: [] })),
    reviewed: vi.fn(async (): Promise<any> => ({ reviewed: [21], skipped: [] })),
    deadlinePreview: vi.fn(async () => ({
      extendable: { count: 1, names: ['Дзюба В.В.'] },
      skipped_closed: 0, skipped_later: 0, employees: 1 })),
    extendDeadline: vi.fn(async (): Promise<any> => ({ extended: [21], skipped: [] })),
    export: vi.fn(async () => new Blob(['xlsx'])),
    // ответственные сессии (change assessment-session-responsibles)
    responsibles: vi.fn(async () => ({ sides: [
      { type_code: 'hard', status: 'draft',
        responsibles: [
          { employee_id: 7, full_name: 'Гриценко Ольга', is_active: true, can_assess: true }],
        acting_employee_id: 7, at_risk: false, candidates: [] }] })),
    setResponsible: vi.fn(async () => ({ side: null, cancelled: [], created: null })),
  }
  const competenciesMock = {
    sessionGoals: vi.fn(async () => [
      { code: 'regular', label: 'плановый', deadline_days: 90 },
      { code: 'baseline', label: 'задать базу', deadline_days: 30 },
      { code: 'probation', label: 'испытательный срок', deadline_days: 30 },
      { code: 'promotion', label: 'на повышение', deadline_days: 90 },
      { code: 'review', label: 'перф-ревью', deadline_days: 90 }]),
    schemas: vi.fn(async () => ({ groups: [
      { type_code: 'hard', specialty: 'backend', has_draft: false,
        versions: [{ id: 31, version: 2, status: 'active', items_count: 9,
                     created_at: null }] },
    ] })),
    types: vi.fn(async () => [{ code: 'hard', title: 'Харды', order_no: 1 }]),
    radar: vi.fn(async () => ({ axis: [], self: [], manager: [], norm: [], versions: [] })),
    matrix: vi.fn(async () => []),
    sessions: vi.fn(async (): Promise<any[]> => []),
    assessmentSessions: vi.fn(async (): Promise<any[]> => []),
    sessionDetail: vi.fn(async () => ({ rows: [], categories: {}, counts: {} })),
    schemasCoverage: vi.fn(async () => []),
    approveSession: vi.fn(async () => ({ id: 7, status: 'approved' })),
  }
  const staffMock = {
    orgUnits: vi.fn(async () => [{ id: 1, parent_id: null, name: 'Backend', kind: 'dept', path: 'Backend',
                                  level: 1, employees: 0, employees_total: 4 }]),
    orgLevels: vi.fn(async () => []),
    listEmployees: vi.fn(async () => []),
  }
  const assignmentsMock = { mine: vi.fn(async () => []) }
  const adminMock = {
    users: vi.fn(async () => []),
    settings: vi.fn(async () => ({ org_levels: ['Отдел', 'Команда'], autocalibration_weights: {}, raise_rules: {}, leader_assessment: {},
      workflow_gates: {}, delegation: {}, competency_reassessment: {} })),
    putSettings: vi.fn(async () => ({})),
    permissionsCatalog: vi.fn(async () => ({ roles: [], superuser_role: 'admin', permissions: [], matrix: {} })),
    activity: vi.fn(async () => ({ items: [], total: 0, facets: { section: {}, type: {} } })),
    audit: vi.fn(async () => ({ items: [], total: 0, facets: { entity: {}, action: {} } })),
  }
  return { toastAdd, confirmAsk, adminSessionsMock, competenciesMock, staffMock, assignmentsMock,
           adminMock, sessionRow, PREVIEW_ACTIVE, PREVIEW_RESULTS, REASONS, COUNTS, STATUS_COUNTS }
})
// адрес — реактивный, как настоящий route: вкладка слушает ?launch_id (ссылка на
// сессии запуска), а снятие фильтра убирает параметр через router.replace
const { routeMock, routerReplace, routerPush } = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  return {
    routeMock: reactive({ path: '/admin', query: {} as Record<string, string>,
                         params: {} as Record<string, string> }),
    routerReplace: vi.fn(async () => undefined),
    routerPush: vi.fn(async () => undefined),
  }
})

vi.mock('../src/api/endpoints', () => ({
  adminSessionsApi: adminSessionsMock,
  competenciesApi: competenciesMock,
  staffApi: staffMock,
  // режимы мест смонтированы вместе со страницей (настройки)
  hrEventsApi: { places: vi.fn(async () => []), decisions: vi.fn(async () => []) },
  assignmentsApi: assignmentsMock,
  adminApi: adminMock,
  adminAssignmentsApi: {
    list: vi.fn(async () => ({ total: 0, kind_titles: {}, items: [], counts: { overdue: 0 } })),
    cancel: vi.fn(), remind: vi.fn(), bulk: vi.fn(),
  },
  reassessmentApi: {
    preview: vi.fn(), launch: vi.fn(),
    launches: vi.fn(async () => ({ items: [], status_counts: {} })),
    cancelLaunch: vi.fn(),
    forceClose: vi.fn(),
  },
  // раздел «Уведомления» и фильтр вида журнала (notifications-admin-registry)
  deliveryApi: {
    outbox: vi.fn(async () => ({ total: 0, items: [] })),
    kinds: vi.fn(async () => ({ channels: ['inapp'], kinds: [] })),
    notificationRecipients: vi.fn(async () => []),
    notifications: vi.fn(async () => ({ total: 0, items: [], counts: { unread: 0 } })),
  },
  dictionariesApi: { list: vi.fn(async () => []),
    items: vi.fn(async (slug: string) => REASONS.map((value) => ({ value, slug, order_no: 1 }))) },
  notificationsApi: { unreadCount: vi.fn(async () => ({ count: 0, open_assignments: 0 })) },
  reviewsApi: {
    // варианты уровней для диалога разбора (change assessment-review-correction)
    publicSettings: vi.fn(async () => ({ grades: ['Основной 1', 'Основной 2'] })) },
  trackAction: vi.fn(),
  postActivity: vi.fn(async () => undefined),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({
    push: routerPush, replace: routerReplace,
    // адрес полного списка сотрудников — как в hash-роутере: путь + строка запроса
    // (пустой запрос — без «?»)
    resolve: (to: { path: string; query: Record<string, string> }) => {
      const q = new URLSearchParams(to.query).toString()
      return { href: q ? `${to.path}?${q}` : to.path }
    },
  }),
  useRoute: () => routeMock,
  onBeforeRouteUpdate: () => undefined, onBeforeRouteLeave: () => undefined,
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))
// память: поведение модалки подтверждения мокается — тесты читают текст через args
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask: confirmAsk }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import AssessmentSessionsTab from '../src/components/AssessmentSessionsTab.vue'
import AnnulSessionDialog from '../src/components/AnnulSessionDialog.vue'
import AnnulDialogCss from '../src/components/AnnulSessionDialog.vue?raw'
import SessionMarksDialog from '../src/components/SessionMarksDialog.vue'
import SessionResponsiblesDialog from '../src/components/SessionResponsiblesDialog.vue'
import OrgUnitTreeSelect from '../src/components/OrgUnitTreeSelect.vue'
import SessionReviewDialog from '../src/components/SessionReviewDialog.vue'
import AdminView from '../src/views/AdminView.vue'
import CompetenciesTab from '../src/components/CompetenciesTab.vue'
import { adminSessionsApi, competenciesApi, dictionariesApi, adminApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'
import { useSessionGoals } from '../src/composables/useSessionGoals'

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

function setAuth(role: string, perms: string[] = []) {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = { id: 1, email: 'a@x.ru', full_name: 'A', role, roles: [role],
              permissions: perms, has_subordinates: true } as any
  return auth
}

function mountTab() {
  return mount(AssessmentSessionsTab, { global: { stubs: { teleport: true, RouterLink: true } } })
}

/** быстрые фильтры — плашки: клик по плашке = нажать или отжать */
async function clickChip(w: ReturnType<typeof mount>, value: string) {
  await w.find(`[data-testid="filter-${value}"]`).trigger('click')
  await settle()
}

/** причина аннулирования — выбор из справочника (PrimeVue Select): как выбрал пользователь */
async function pickReason(w: ReturnType<typeof mount>, value: string) {
  const select = w.findAllComponents(Select)
    .find((c) => c.attributes('data-testid') === 'annul-reason')!
  select.vm.$emit('update:modelValue', value)
  await settle()
}

describe('вкладка админки (2.1)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('раздел «Ассесмент-сессии» открывается по праву reassessment; без права — нет', async () => {
    // пункт меню — в AppLayout (admin-routing.spec.ts); здесь — раздел из URL не активен без права
    routeMock.params = { section: 'assessment-sessions' }
    // только право настроек: первый доступный раздел — «Права доступа» (пользователи —
    // за правом их чтения)
    setAuth('admin', ['ROLE_U_SETTINGS'])
    const w = mount(AdminView, { global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    expect(w.find('h1').text()).toBe('Права доступа')
    w.unmount()

    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w2 = mount(AdminView, { global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    expect(w2.find('h1').text()).toBe('Ассесмент-сессии')
    routeMock.params = {}
  })

  it('журналы «Действия пользователей» и «Аудит изменений» — два раздела по одной таблице; шапка (название, описание); «Обновить» — в прибитом блоке фильтров', async () => {
    // один раздел — одна таблица (заказчик 20.12): бывшие два журнала на одной странице
    // разведены по разделам; неактивные TabPanel тоже рендерятся — скоуп на панель раздела
    routeMock.params = { section: 'activity' }
    setAuth('admin', ['ROLE_R_ACTIVITY', 'ROLE_R_AUDIT'])
    const w = mount(AdminView, { global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    expect(w.find('h1').text()).toBe('Действия пользователей')
    const journals = (label: string) => {
      const panel = w.find(`[aria-label="${label}"]`)
      const js = panel.findAll('.journal')
      expect(js.map((j) => j.find('.journal-head h2').text()), label).toEqual([label])
      // у каждой таблицы свой «Обновить» (иконка pi-refresh) — в прибитом блоке фильтров;
      // в шапке кнопок нет: там она пропадала при прокрутке (заказчик 17.12)
      for (const j of js) {
        expect(j.find('.journal-head button').exists()).toBe(false)
        expect(j.find('.journal-note').text()).not.toBe('')
        const btn = j.find('.app-table-filters button[aria-label="Обновить"]')
        expect(btn.exists(), label).toBe(true)
        expect(btn.find('.pi-refresh').exists()).toBe(true)
      }
      expect(panel.findAll('h2').length, label).toBe(1)
      expect(panel.findAll('.p-datatable').length, label).toBe(1)
      return js
    }
    journals('Действия пользователей')
    const audit = journals('Аудит изменений')
    // «Обновить» панели перечитывает только свой журнал
    ;(adminApi.activity as ReturnType<typeof vi.fn>).mockClear()
    ;(adminApi.audit as ReturnType<typeof vi.fn>).mockClear()
    await audit[0]!.find('.app-table-filters button[aria-label="Обновить"]').trigger('click')
    await settle()
    expect(adminApi.audit).toHaveBeenCalledTimes(1)
    expect(adminApi.activity).not.toHaveBeenCalled()
    routeMock.params = {}
  })

  // матрица переехала в раздел «Стейт-машины» (entity-state-transitions-journal D9):
  // переключателя видов больше нет ни в каком режиме, вместо него — ссылка на раздел
  it('реестр грузится сразу; переключателя видов нет, ссылка ведёт на страницу типа', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(AssessmentSessionsTab, {
      global: { stubs: { teleport: true, RouterLink: RouterLinkStub } } })
    await settle()
    expect(adminSessionsMock.list).toHaveBeenCalled()
    expect(w.find('[data-testid="assessment-sessions"]').exists()).toBe(true)
    expect(w.find('[data-testid="sessions-view"]').exists()).toBe(false)
    // цель ссылки — на пропе стба (RouterLinkStub не рендерит href)
    const link = w.findAllComponents(RouterLinkStub)
      .find((c) => c.attributes('data-testid') === 'sessions-state-machine-link')!
    expect(link.props('to')).toBe('/admin/state-machines/assessment_session')
    // в составе запуска ссылки на раздел нет (там шапка «Состав запуска»)
    const we = mount(AssessmentSessionsTab, {
      props: { embedded: true },
      global: { stubs: { teleport: true, RouterLink: RouterLinkStub } } })
    await settle()
    expect(we.find('[data-testid="sessions-state-machine-link"]').exists()).toBe(false)
    expect(we.find('[data-testid="sessions-view"]').exists()).toBe(false)
  })
})

describe('реестр сессий (2.3)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('строка: статус-тег, просроченный дедлайн, «по норме», «закрыта принудительно», причина с комментарием', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    // цели — общим словарём, изоляция от порядка: тест приносит их сам (синглтон
    // useSessionGoals наполняется чужими визитами — так цель «плановый» не пропадала)
    await useSessionGoals().ensure()
    adminSessionsMock.list.mockResolvedValueOnce({ counts: COUNTS, status_counts: STATUS_COUNTS, total: 3, items: [
      sessionRow({ id: 21, overdue: true, defaults: 2 }),
      sessionRow({ id: 22, status: 'cancelled', forced: true, end_reason: 'tasks_cancelled',
                   end_comment: 'отменили все задания' }),
      // аннулированная завершённая: причина — из справочника, результат снят
      sessionRow({ id: 23, status: 'annulled', end_reason: 'annulled_results',
                   annul_reason: 'Ошибка запуска', end_comment: 'не тому запустили' }),
    ] })
    const w = mountTab()
    await settle()
    const text = w.find('[data-testid="assessment-sessions"]').text()
    expect(w.find('[data-testid="session-status-21"]').text()).toBe('в работе')
    expect(text).toContain('Дзюба В.В.')
    expect(text).toContain('плановый')
    expect(text).toContain('hard v2')
    // заполненность — по этапам и типам из заданий строки; у утверждения (без
    // разметки) строки нет
    expect(w.find('[data-testid="session-progress-21-self-"]').text()).toBe('самооценка 3/9')
    expect(w.find('[data-testid="session-progress-21-manager-hard"]').text())
      .toBe('Харды 2/9 · Гриценко Ольга')
    expect(w.findAll('[data-testid^="session-progress-21-"]')).toHaveLength(2)
    expect(text).toContain('по норме: 2')
    expect(w.find('.dl-overdue').exists()).toBe(true)
    expect(text).toContain('закрыта принудительно')
    expect(text).toContain('отменены все задания')
    expect(w.find('[data-testid="session-end-reason-23"]').text()).toBe('Ошибка запуска')
    expect(w.find('[data-testid="session-result-withdrawn-23"]').text()).toBe('результат снят')
    // аннулированную и отменённую не аннулируют повторно
    expect(w.find('[data-testid="row-annul-23"]').exists()).toBe(false)
    // админ: действия строки на месте
    expect(w.find('[data-testid="row-annul-21"]').exists()).toBe(true)
    // не-админ: колонки действий нет
    setAuth('employee', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w2 = mountTab()
    await settle()
    expect(w2.find('[data-testid="row-annul-21"]').exists()).toBe(false)
  })

  it('«Открыть карточку» из строки реестра ведёт на сессию строки, а не на обзор профиля', async () => {
    // точечные действия реестра — колонка администратора
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mountTab()
    await settle()
    await w.find('[aria-label="Открыть карточку"]').trigger('click')
    expect(routerPush).toHaveBeenCalledWith('/staff/5?session=21')
  })

  // «запуск → сессии → задания» читается и из реестра (assessment-launch-linkage)
  it('сессия знает свой запуск: ссылка в карточку запуска; задания сессии — по этапам из строки', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.list.mockResolvedValueOnce({ counts: COUNTS, status_counts: STATUS_COUNTS, total: 2, items: [
      sessionRow({ id: 21, launch_id: 7 }),
      sessionRow({ id: 22, launch_id: 9 }),
    ] })
    // ссылки — стабом router-link с содержимым: читаем адрес и текст ссылки
    const w = mount(AssessmentSessionsTab, {
      global: { stubs: { teleport: true, RouterLink: true }, renderStubDefaultSlot: true } })
    await settle()
    // карточка запуска — своим адресом (путь, не query)
    expect(w.find('[data-testid="session-launch-21"]').text()).toBe('запуск #7')
    expect(w.find('[data-testid="session-launch-21"]').attributes('to'))
      .toBe('/admin/reassessment/7')
    expect(w.find('[data-testid="session-launch-22"]').text()).toBe('запуск #9')
    expect(w.find('[data-testid="session-launch-22"]').attributes('to'))
      .toBe('/admin/reassessment/9')

    await w.find('[data-testid="row-tasks-21"]').trigger('click')
    await settle()
    const rows = w.find('[data-testid="session-tasks-dialog"]')
      .findAll('[data-testid="session-tasks"] tbody tr')
    expect(rows).toHaveLength(3)
    expect(rows[0]!.text()).toContain('Самооценка')
    expect(rows[0]!.text()).toContain('выполнено')
    expect(rows[1]!.text()).toContain('Оценка · hard')
    expect(rows[1]!.text()).toContain('Гриценко Ольга')
    expect(rows[1]!.text()).toContain('открыто')
    // перекрёстные ссылки (заказчик 16.12): этап — ссылкой в реестр заданий на строку
    // этого задания (?assignment_id=N), исполнитель — в карточку сотрудника
    const stage = w.find('[data-testid="task-link-10"]')
    expect(stage.text()).toBe('Самооценка')
    expect(stage.attributes('to')).toBe('/admin/assignments?assignment_id=10')
    expect(w.find('[data-testid="task-link-11"]').attributes('to'))
      .toBe('/admin/assignments?assignment_id=11')
    // этап без разметки (утверждение) — тоже задание со своей строкой в реестре
    expect(w.find('[data-testid="task-link-12"]').attributes('to'))
      .toBe('/admin/assignments?assignment_id=12')
    expect(w.find('[data-testid="task-assignee"]').attributes('to')).toBe('/staff/5')
    // из окна — ко всем заданиям сессии (заказчик 17.12): реестр заданий, суженный до неё
    const all = w.find('[data-testid="session-tasks-all-link"]')
    expect(all.text()).toBe('Все задания сессии →')
    expect(all.attributes('to')).toBe('/admin/assignments?session_ids=21')
    // переход по ссылке закрывает окно: реестр открывается поверх без диалога
    await all.trigger('click')
    await settle()
    expect(w.find('[data-testid="session-tasks-dialog"]').exists()).toBe(false)
  })

  // быстрые фильтры — плашки с числом (tables-unified-format): нажатая уходит
  // параметром, отжатая — поля нет; число плашки — из counts ответа сервера
  it('быстрые фильтры — плашки с числами сервера: «заполнено» нажатая уходит параметром, отжатая — поля нет', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.list.mockResolvedValueOnce({ total: 4, counts: { ...COUNTS, filled: 3, overdue: 1 }, status_counts: STATUS_COUNTS,
      items: [sessionRow({})] })
    const w = mountTab()
    await settle()
    expect(w.find('[data-testid="filter-filled"]').text()).toBe('Заполнено · 3')
    expect(w.find('[data-testid="filter-overdue"]').text()).toBe('Просрочено · 1')
    expect(w.find('[data-testid="filter-filled"]').attributes('aria-pressed')).toBe('false')

    await clickChip(w, 'filled')
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ filled: true }))
    expect(w.find('[data-testid="filter-filled"]').attributes('aria-pressed')).toBe('true')
    await clickChip(w, 'filled')
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ filled: expect.anything() }))
    expect(w.find('[data-testid="filter-filled"]').attributes('aria-pressed')).toBe('false')
  })

  // «на утверждении» — фильтр статуса одной плашкой: обычный выбор статусов её отжимает
  it('плашка «на утверждении» — выбор статуса одной кнопкой; повторный клик и другой статус снимают', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.list.mockResolvedValueOnce({ total: 4, counts: { ...COUNTS, on_approval: 2 }, status_counts: STATUS_COUNTS,
      items: [sessionRow({})] })
    const w = mountTab()
    await settle()
    expect(w.find('[data-testid="filter-on-approval"]').text()).toBe('На утверждении · 2')
    await clickChip(w, 'on-approval')
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'pending_approval' }))
    // статус виден и в поле статуса; другое значение поля плашку отжимает
    const ms = w.findAllComponents(MultiSelect)
      .find((x) => x.attributes('data-testid') === 'filter-status')!
    expect(ms.props('modelValue')).toEqual(['pending_approval'])
    ms.vm.$emit('update:modelValue', ['open'])
    await settle()
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'open' }))
    expect(w.find('[data-testid="filter-on-approval"]').attributes('aria-pressed')).toBe('false')
    await clickChip(w, 'on-approval')
    await clickChip(w, 'on-approval')
    // снятие плашки возвращает дефолт — открытые статусы
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'open,pending_approval' }))
  })

  // сортировка — серверная: заголовок колонки шлёт sort_by/sort_order, без срока —
  // всегда в конце решает бэк; третий клик возвращает порядок по умолчанию
  it('сортировка: клик по заголовку «Сотрудник» — запрос с sort_by=employee; повторный — desc; третий — без сортировки', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mountTab()
    await settle()
    const header = (title: string) =>
      w.findAll('th').find((th) => th.text().trim().startsWith(title))!
    expect(header('Сотрудник').classes().some((c) => c.includes('sortable'))).toBe(true)
    // составные колонки не сортируются
    expect(header('Пометки').classes().some((c) => c.includes('sortable'))).toBe(false)

    await header('Сотрудник').trigger('click')
    await settle()
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort_by: 'employee', sort_order: 'asc', page: 1 }))
    await header('Сотрудник').trigger('click')
    await settle()
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort_by: 'employee', sort_order: 'desc' }))
    await header('Сотрудник').trigger('click')
    await settle()
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ sort_by: expect.anything() }))
    // сортировка со второй страницы возвращает на первую
    adminSessionsMock.list.mockClear()
    await header('Дедлайн').trigger('click')
    await settle()
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort_by: 'deadline', page: 1 }))
  })

  // Т12: статус-фильтр и есть состояние списка — первый запрос несёт открытые
  // статусы; пустой выбор — все статусы (параметра нет); закрытый добавляется к
  // выбранным; числа вариантов — с сервера (Т9)
  it('статус-фильтр: первый запрос — открытые статусы; пустой выбор — без параметра; закрытый добавляется', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mountTab()
    await settle()
    expect(adminSessionsMock.list).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'open,pending_approval' }))
    expect(w.find('[data-testid="assessment-sessions-open"]').exists()).toBe(false)

    const multi = w.findAllComponents(MultiSelect)
      .find((c) => c.attributes('data-testid') === 'filter-status')!
    // число у варианта — из status_counts ответа сервера (Т9)
    await multi.trigger('click')
    await settle()
    const option = w.findAll('.p-multiselect-option')
      .find((o) => o.text().startsWith('в работе'))!
    expect(option.exists()).toBe(true)
    expect(option.text()).toBe('в работе · 1')
    await multi.trigger('click') // закрыть
    await settle()
    // закрытый статус добавляется к выбранным открытым
    multi.vm.$emit('update:modelValue', ['open', 'completed'])
    await settle()
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'open,completed' }))
    // пустой выбор — все статусы: параметр не уходит
    multi.vm.$emit('update:modelValue', [])
    await settle()
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ status: expect.anything() }))
    w.unmount()
  })

  // ссылка из диалога реестра версии: «Открытых сессий по версии: N» —
  // фильтры применяются один раз и расходуются из адреса; статус из адреса —
  // готовый выбор фильтра, ровно он уходит первым запросом
  it('deep link ?matrix_id&status: применён один раз, параметры убраны из адреса', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    routeMock.query = { matrix_id: '31', status: 'open' }
    try {
      const w = mountTab()
      await settle()
      // первый запрос несёт ровно адресные фильтры (статус из адреса — готовый выбор)
      expect(adminSessionsMock.list).toHaveBeenNthCalledWith(1, expect.objectContaining({
        matrix_id: 31, status: 'open' }))
      expect(adminSessionsMock.list).toHaveBeenLastCalledWith(expect.objectContaining({
        matrix_id: 31, status: 'open' }))
      expect(routerReplace).toHaveBeenCalledWith({ query: expect.not.objectContaining({
        matrix_id: expect.anything(), status: expect.anything() }) })

      // параметр потрачен: смена адреса повторного применения не даёт
      const callsAfterApply = vi.mocked(adminSessionsMock.list).mock.calls.length
      routeMock.query = {}
      await settle()
      expect(vi.mocked(adminSessionsMock.list).mock.calls.length).toBe(callsAfterApply)
    } finally {
      routeMock.query = {}
    }
  })

  // найдено глазами на live: вкладки админки монтируются заранее, и та же ссылка
  // при уже открытой админке не фильтровала — параметр читался только при монтировании
  it('deep link при уже смонтированной вкладке: фильтрует, в том числе повторно', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    mountTab()
    await settle()
    routeMock.query = { matrix_id: '31', status: 'open' }
    await settle()
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(expect.objectContaining({
      matrix_id: 31, status: 'open' }))
    // параметр расходуется; тот же переход позже — фильтр применяется снова
    routeMock.query = {}
    await settle()
    routeMock.query = { matrix_id: '31', status: 'open' }
    await settle()
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(expect.objectContaining({
      matrix_id: 31, status: 'open' }))
    routeMock.query = {}
  })

  // накладывающиеся загрузки (смена фильтров, приход по ссылке): ответ устаревшего
  // запроса приходит позже и не должен затирать свежий
  it('гонка загрузок: побеждает последний запрос', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    const list = vi.mocked(adminSessionsMock.list)
    type Impl = (...args: Parameters<typeof list>) => ReturnType<typeof list>
    const base = list.getMockImplementation() as Impl
    const [row] = (await base()).items
    const fresh = { ...row, id: 22, employee: { ...row.employee, id: 6, full_name: 'Тестов Тест' } }
    let release!: (v: unknown) => void
    let calls = 0
    list.mockImplementation((() => {
      calls += 1
      if (calls === 1) return base()
      if (calls === 2) return new Promise((r) => { release = r }) as never // устаревший — медленный
      return Promise.resolve({ items: [fresh], total: 1, counts: COUNTS, status_counts: STATUS_COUNTS })
    }) as Impl)
    const w = mountTab()
    await settle()
    try {
      routeMock.query = { matrix_id: '31', status: 'open' }
      routeMock.path = '/admin/assessment-sessions'
      await settle()
      release({ items: [row], total: 1, counts: COUNTS, status_counts: STATUS_COUNTS }) // устаревший ответ пришёл последним
      await settle()
      expect(w.text()).toContain('Тестов Тест')
      expect(w.text()).not.toContain(row.employee.full_name)
    } finally {
      list.mockImplementation(base)
      routeMock.query = {}
      routeMock.path = '/admin'
    }
  })

  // состав запуска: тот же реестр встроен в карточку запуска (assessment-launch-linkage);
  // сужение состава — плашками и полями реестра, отдельных счётчиков-фильтров у
  // карточки нет (tables-unified-format)
  it('embedded: запуск — в запросе; вида-переключателя и строки запуска нет; сужение состава — плашками реестра', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.list.mockResolvedValueOnce({ total: 2, counts: { ...COUNTS, filled: 1 }, status_counts: STATUS_COUNTS,
      items: [sessionRow({}), sessionRow({ id: 22 })] })
    const w = mount(AssessmentSessionsTab, {
      props: { embedded: true, launchId: 7 },
      global: { stubs: { teleport: true, RouterLink: true } } })
    await settle()
    // запрос — состав одного запуска на открытых статусах (Т12), без сужения плашками
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(expect.objectContaining({
      launch_id: 7, page: 1, page_size: 50, status: 'open,pending_approval' }))
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ filled: expect.anything() }))
    // заголовок состава; вида «Сессии/Матрица переходов» нет; чипа запуска нет —
    // запуск задан карточкой; строка состава не повторяет ссылку на запуск
    expect(w.text()).toContain('Состав запуска')
    expect(w.find('[data-testid="sessions-view"]').exists()).toBe(false)
    expect(w.find('[data-testid="filter-launch-chip"]').exists()).toBe(false)
    expect(w.find('[data-testid="session-launch-21"]').exists()).toBe(false)

    // сужение состава — теми же плашками в строке фильтров таблицы
    expect(w.find('[data-testid="filter-filled"]').text()).toBe('Заполнено · 1')
    await clickChip(w, 'filled')
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ launch_id: 7, filled: true }))
    await clickChip(w, 'on-approval')
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ launch_id: 7, status: 'pending_approval' }))
  })

  it('ссылка ?launch_id=N: реестр открывается на сессиях запуска с чипом; чип снимает фильтр и убирает параметр из адреса', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    routeMock.query = { launch_id: '7' }
    try {
      const w = mountTab()
      await settle()
      expect(adminSessionsMock.list).toHaveBeenLastCalledWith(expect.objectContaining({ launch_id: 7 }))
      expect(w.find('[data-testid="filter-launch-chip"]').text()).toContain('запуск #7')

      await w.find('[data-testid="filter-launch-clear"]').trigger('click')
      expect(routerReplace).toHaveBeenCalledWith({ query: { launch_id: undefined } })
      // роутер убрал параметр из адреса — реестр перечитан без фильтра, чипа нет
      routeMock.query = {}
      await settle()
      expect(adminSessionsMock.list).toHaveBeenLastCalledWith(expect.not.objectContaining({ launch_id: 7 }))
      expect(w.find('[data-testid="filter-launch-chip"]').exists()).toBe(false)

      // вкладки админки не перемонтируются: новый адрес с запуском — реестр снова на его сессиях
      routeMock.query = { launch_id: '7' }
      await settle()
      expect(adminSessionsMock.list).toHaveBeenLastCalledWith(expect.objectContaining({ launch_id: 7 }))
      expect(w.find('[data-testid="filter-launch-chip"]').text()).toContain('запуск #7')
    } finally {
      routeMock.query = {}
    }
  })

  it('фильтры уходят точными параметрами запроса', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mountTab()
    await settle()
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1, page_size: 50 }))

    // статусы — MultiSelect массивом, склеивается в a,b
    const ms = w.find('[data-testid="filter-status"]')
    expect(ms.exists()).toBe(true)
    const emitTo = async (Comp: typeof Select | typeof OrgUnitTreeSelect, testid: string,
                        value: unknown) => {
      const c = w.findAllComponents(Comp)
        .find((x) => x.attributes('data-testid') === testid)
      if (!c) throw new Error(`filter ${testid} not found`)
      c.vm.$emit('update:modelValue', value)
      await settle()
    }
    await emitTo(MultiSelect, 'filter-status', ['open', 'approved'])
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'open,approved' }))
    await emitTo(OrgUnitTreeSelect, 'filter-org-unit', 1)
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ org_unit_id: 1 }))
    await emitTo(Select, 'filter-matrix', 31)
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ matrix_id: 31 }))
    await emitTo(Select, 'filter-end-reason', 'deadline')
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ end_reason: 'deadline' }))
    // причины аннулирования — те, что админы завели в справочнике; уходят параметром annul_reason
    expect(dictionariesApi.items).toHaveBeenCalledWith('session-annul-reason')
    const groups = w.findAllComponents(Select)
      .find((x) => x.attributes('data-testid') === 'filter-end-reason')!.props('options') as
      { label: string; items: { value: string }[] }[]
    expect(groups.map((g) => g.label)).toEqual(['Завершение', 'Аннулирована — причина'])
    expect(groups[1].items.map((o) => o.value))
      .toEqual(REASONS.map((r) => `annul:${r}`))
    await emitTo(Select, 'filter-end-reason', `annul:${REASONS[0]}`)
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ annul_reason: REASONS[0] }))
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ end_reason: 'deadline' }))
    await clickChip(w, 'overdue')
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ overdue: true }))
    await w.find('[data-testid="filter-q"]').setValue('дзю')
    await settle(380)
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: 'дзю' }))
  })

  it('действия строки (админ): аннулировать открывает модалку с ids, отметки запрашивают marks', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mountTab()
    await settle()
    await w.find('[data-testid="row-annul-21"]').trigger('click')
    await settle()
    expect(adminSessionsMock.annulPreview).toHaveBeenCalledWith({ ids: [21] })

    await w.find('[data-testid="row-marks-21"]').trigger('click')
    await settle()
    expect(adminSessionsMock.marks).toHaveBeenCalledWith(21)
    expect(w.find('[data-testid="session-marks-dialog"]').text()).toContain('Только просмотр')
  })

  it('действие «Ответственные…» — только открытой сессии; открывает общую модалку состава', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.list.mockResolvedValueOnce({ counts: COUNTS, status_counts: STATUS_COUNTS, total: 3, items: [
      sessionRow({ id: 21, status: 'open' }),
      sessionRow({ id: 22, status: 'pending_approval' }),
      sessionRow({ id: 23, status: 'completed' }),
    ] })
    const w = mountTab()
    await settle()
    // состав меняется только у открытой сессии (бэк: 409 остальным) — действие одно
    expect(w.find('[data-testid="row-responsibles-21"]').exists()).toBe(true)
    expect(w.find('[data-testid="row-responsibles-22"]').exists()).toBe(false)
    expect(w.find('[data-testid="row-responsibles-23"]').exists()).toBe(false)

    await w.find('[data-testid="row-responsibles-21"]').trigger('click')
    await settle()
    expect(adminSessionsMock.responsibles).toHaveBeenCalledWith(21)
    const dialog = w.find('[data-testid="responsibles-dialog"]')
    expect(dialog.exists()).toBe(true)
    expect(dialog.text()).toContain('Дзюба В.В.')
    expect(dialog.text()).toContain('Гриценко Ольга')

    // правка состава → реестр перечитан
    adminSessionsMock.list.mockClear()
    w.findComponent(SessionResponsiblesDialog).vm.$emit('changed')
    await settle()
    expect(adminSessionsMock.list).toHaveBeenCalled()
  })

  it('фильтр «требует разбора»: включённый уходит параметром, выключенный — поле не шлётся', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mountTab()
    await settle()
    await clickChip(w, 'needs-review')
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ needs_review: true }))
    // отжатая плашка поле не шлёт — фильтра нет, а не «needs_review=false»
    await clickChip(w, 'needs-review')
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ needs_review: expect.anything() }))
  })

  it('быстрая плашка снимает выбор статусов (её строки бывают закрытыми), снятие последней возвращает открытые (Т12)', async () => {
    const NO_STATUS = expect.not.objectContaining({ status: expect.anything() })
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mountTab()
    await settle()
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'open,pending_approval' }))
    // «Требует разбора» — закрытые по статусу сессии: с выбранными открытыми их строки спрятаны
    await clickChip(w, 'needs-review')
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ needs_review: true }))
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(NO_STATUS)
    // вторая плашка при уже нажатой первой выбор статусов не трогает
    await clickChip(w, 'filled')
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ needs_review: true, filled: true }))
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(NO_STATUS)
    // снята одна из двух — выбор статусов по-прежнему пуст
    await clickChip(w, 'filled')
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(NO_STATUS)
    // снята последняя — снова открытые статусы по умолчанию
    await clickChip(w, 'needs-review')
    expect(adminSessionsMock.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'open,pending_approval' }))
  })

  it('колонка «Пометки»: красная метка «требует разбора»; закрытому разбору — «подтверждено/скорректировано · кто»', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.list.mockResolvedValueOnce({ counts: COUNTS, status_counts: STATUS_COUNTS, total: 4, items: [
      sessionRow({ id: 21, status: 'approved', needs_review: true,
                   defaults_at_close: 4, forced: true }),
      sessionRow({ id: 22, status: 'completed', defaults_at_close: 2,
                   reviewed_at: '2026-12-10T12:30:00', reviewed_by: 'admin' }),
      sessionRow({ id: 24, status: 'completed', defaults_at_close: 1,
                   reviewed_at: '2026-12-11T09:00:00', reviewed_by: 'admin',
                   review_resolution: 'corrected', review_comment: 'поправили самооценку' }),
      sessionRow({ id: 23 }),
    ] })
    const w = mountTab()
    await settle()
    expect(w.find('[data-testid="session-needs-review-21"]').text()).toBe('требует разбора')
    // результат разбора словами, дата и комментарий — в подсказке
    expect(w.find('[data-testid="session-reviewed-22"]').text()).toContain('подтверждено · admin')
    expect(w.find('[data-testid="session-reviewed-24"]').text()).toContain('скорректировано · admin')
    // пометки взаимоисключающие и не появляются без признаков
    expect(w.find('[data-testid="session-reviewed-21"]').exists()).toBe(false)
    expect(w.find('[data-testid="session-needs-review-22"]').exists()).toBe(false)
    expect(w.find('[data-testid="session-reviewed-23"]').exists()).toBe(false)
  })

  it('колонка «Пометки»: «под угрозой срыва» — строке с неспособным действующим; без угрозы метки нет', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.list.mockResolvedValueOnce({ counts: COUNTS, status_counts: STATUS_COUNTS, total: 2, items: [
      sessionRow({ id: 21, needs_replacement_types: ['soft'] }),
      sessionRow({ id: 22, needs_replacement_types: [] }),
    ] })
    const w = mountTab()
    await settle()
    expect(w.find('[data-testid="session-at-risk-21"]').text()).toBe('под угрозой срыва')
    expect(w.find('[data-testid="session-at-risk-22"]').exists()).toBe(false)
  })

  it('действие «Разобрать сессию»: открывает диалог разбора, мгновенного «Разобрано» больше нет', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.list.mockResolvedValue({ counts: COUNTS, status_counts: STATUS_COUNTS, total: 2, items: [
      sessionRow({ id: 21, status: 'completed', needs_review: true,
                   defaults_at_close: 3, forced: true }),
      sessionRow({ id: 22 }),
    ] })
    const w = mountTab()
    await settle()
    // действие — только нуждающейся строке
    expect(w.find('[data-testid="row-review-22"]').exists()).toBe(false)
    await w.find('[data-testid="row-review-21"]').trigger('click')
    await settle()
    // открыт диалог разбора с этой сессией, мгновенного подтверждения нет
    const dialog = w.find('[data-testid="session-review-dialog"]')
    expect(dialog.exists()).toBe(true)
    expect(dialog.text()).toContain('Разбор сессии #21 — Дзюба В.В.')
    expect(adminSessionsMock.marks).toHaveBeenCalledWith(21)
    expect(adminSessionsMock.reviewed).not.toHaveBeenCalled()
    expect(confirmAsk).not.toHaveBeenCalled()

    // закрытие разбора в диалоге → реестр перечитан
    adminSessionsMock.list.mockClear()
    w.findComponent(SessionReviewDialog).vm.$emit('reviewed')
    await settle()
    expect(adminSessionsMock.list).toHaveBeenCalled()

    // не-админ: действий на строках нет вовсе
    setAuth('employee', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w2 = mountTab()
    await settle()
    expect(w2.find('[data-testid="row-review-21"]').exists()).toBe(false)
  })
})

describe('модалка аннулирования (2.4)', () => {
  /** предпросмотр с полями ссылок по умолчанию (пустые), если тест их не проверяет */
  const withLinks = (p: Record<string, unknown>): any =>
    ({ sessions: [], open_tasks: 0, notified_employee_ids: [], ...p })
  beforeEach(() => vi.clearAllMocks())

  it('первое открытие: превью с точной выборкой, loader вместо старых данных; повторное — без прежних имён', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    let release1!: () => void
    let release2!: () => void
    adminSessionsMock.annulPreview
      .mockImplementationOnce(() =>
        new Promise((r) => { release1 = () => r(PREVIEW_ACTIVE) }))
      .mockImplementationOnce(() =>
        new Promise((r) => { release2 = () => r(withLinks({
          active: { count: 1, names: ['Сидоров С.С.'], employees: 1 },
          results: { count: 0, names: [], employees: 0 }, employees: 1, employee_ids: [9],
          sessions: [{ id: 22, employee_id: 9, status: 'open', employee_name: 'Сидоров С.С.',
            created_at: '2026-12-10T09:00:00' }],
        })) }))
    const w = mount(AnnulSessionDialog, {
      props: { selection: { ids: [21] }, visible: false },
      global: { stubs: { teleport: true } },
    })
    // открытие 1: loader виден, «Нет данных» нет
    await w.setProps({ visible: true })
    await settle()
    expect(adminSessionsMock.annulPreview).toHaveBeenCalledWith({ ids: [21] })
    expect(w.find('[data-testid="annul-preview-loading"]').exists()).toBe(true)
    expect(w.text()).not.toContain('Нет данных')
    release1()
    await settle()
    // одна сессия — названа в заголовке (номер, сотрудник, дата); состав «кого» не дублируется
    expect(w.text()).toContain('Аннулировать сессию #21 — Дзюба Владимир Владимир, от 16.12.2026')
    expect(w.find('[data-testid="annul-who"]').exists()).toBe(false)
    expect(w.find('[data-testid="annul-preview-loading"]').exists()).toBe(false)

    // открытие 2 (другая выборка): пока грузится — имён от прошлого открытия нет
    await w.setProps({ visible: false })
    await w.setProps({ selection: { ids: [22] }, visible: true })
    await settle()
    expect(w.find('[data-testid="annul-preview-loading"]').exists()).toBe(true)
    expect(w.text()).not.toContain('#21')
    expect(w.text()).not.toContain('Дзюба')
    expect(adminSessionsMock.annulPreview).toHaveBeenLastCalledWith({ ids: [22] })
    release2()
    await settle()
    expect(w.text()).toContain('Аннулировать сессию #22 — Сидоров С.С.')
  })

  it('значки списка «Что будет» — бокс ровно в одну строку текста, глиф отцентрирован (приёмка 16.12)', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(AnnulSessionDialog, {
      props: { selection: { ids: [21] } }, global: { stubs: { teleport: true } },
    })
    await w.setProps({ visible: true })
    await settle()
    // структура: каждый li списка начинается со своего i-значка (прямой потомок)
    const items = w.findAll('.effects > li')
    expect(items.length).toBeGreaterThanOrEqual(3)
    for (const li of items) expect(li.find(':scope > i').exists()).toBe(true)
    // jsdom стили SFC не считает — контракт CSS проверяем по исходнику компонента.
    // Математика: бокс значка height = font-size списка × line-height
    // (0.875rem × 1.45 = 1.26875rem — ровно одна строка), глиф центрируется в
    // боксе (inline-flex + align-items:center), li — align-items:flex-start:
    // верх бокса значка совпадает с верхом бокса первой строки, равные высоты
    // дают совпадение центров при любых метриках шрифта и переносе строк
    const effects = AnnulDialogCss.slice(AnnulDialogCss.indexOf('.effects {'),
                                         AnnulDialogCss.indexOf('.form {'))
    expect(effects).toMatch(/--eff-fs:\s*0\.875rem/)
    expect(effects).toMatch(/--eff-lh:\s*1\.45/)
    expect(effects).toMatch(/\.effects li\s*\{[^}]*align-items:\s*flex-start/)
    expect(effects).toMatch(/\.effects > li > i\s*\{[^}]*height:\s*calc\(var\(--eff-fs\) \* var\(--eff-lh\)\)/)
    expect(effects).toMatch(/\.effects > li > i\s*\{[^}]*align-items:\s*center/)
  })

  it('ссылки-«изучить» до решения: задания и участники — с числом, активная версия; в соседней вкладке, диалог открыт, галочка не переключается', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(AnnulSessionDialog, {
      props: { selection: { ids: [21] }, visible: false }, global: { stubs: { teleport: true } },
    })
    await w.setProps({ visible: true })
    await settle()
    const tasks = w.find('[data-testid="annul-tasks-link"]')
    expect(tasks.text()).toBe('открытые задания (3)')
    expect(tasks.attributes('href')).toBe('/admin/assignments?session_ids=21')
    const notified = w.find('[data-testid="annul-notified-link"]')
    expect(notified.text()).toBe('участники (2)')
    expect(notified.attributes('href')).toBe('/staff?ids=5%2C6')
    const version = w.find('[data-testid="annul-version-link"]')
    expect(version.attributes('href')).toBe('/admin/schemas')
    // оценки одной сессии — в карточке сотрудника, блок этой сессии
    const marks = w.find('[data-testid="annul-marks-link"]')
    expect(marks.attributes('href')).toBe('/staff/5?session=21')
    for (const link of [tasks, notified, version, marks]) {
      expect(link.attributes('target')).toBe('_blank')
      expect(link.attributes('rel')).toBe('noopener')
    }
    // ссылка версии — вне label: клик по ней не ставит «Перезапустить»
    await version.trigger('click')
    await settle()
    expect(w.findComponent(Checkbox).props('modelValue')).toBe(false)
    expect(w.find('[data-testid="annul-dialog"]').exists()).toBe(true)
  })

  it('состав до нажатия: свыше 5 имён — «и ещё K сотрудников»; кнопка без причины недоступна', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.annulPreview.mockResolvedValueOnce(withLinks({
      active: { count: 7, names: ['А', 'Б', 'В', 'Г', 'Д'], employees: 6 },
      results: { count: 0, names: [], employees: 0 }, employees: 6,
      employee_ids: [11, 12, 13, 14, 15, 16],
    }))
    const w = mount(AnnulSessionDialog, {
      props: { selection: { ids: [1, 2] } }, global: { stubs: { teleport: true } },
    })
    await w.setProps({ visible: true })
    await settle()
    // свыше пяти сотрудников — имена обрезаны, остальные числом и ссылкой на полный список
    expect(w.find('[data-testid="annul-who-more"]').text()).toContain('и ещё 1 сотрудник')
    expect(w.find('[data-testid="annul-who-link"]').attributes('href'))
      .toBe('/staff?ids=11%2C12%2C13%2C14%2C15%2C16')
    const confirm = () => w.find('[data-testid="annul-confirm"]')
    expect(confirm().attributes('disabled')).toBeDefined()
    // причина — только значения справочника; комментарий необязателен
    const options = w.findComponent(Select).props('options') as string[]
    expect(options).toEqual(REASONS)
    await pickReason(w, REASONS[1])
    expect(confirm().attributes('disabled')).toBeUndefined()
    await confirm().trigger('click')
    await settle()
    expect(adminSessionsMock.annul).toHaveBeenCalledWith({
      ids: [1, 2], reason: REASONS[1], comment: '', relaunch: false })
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: 'Аннулировано: 1 · пропущено: 0' }))
    expect(confirmAsk).not.toHaveBeenCalled()
  })

  it('100 человек: числа — главным, до пяти имён, полный список — ссылкой', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    const ids = Array.from({ length: 100 }, (_, i) => 501 + i)
    adminSessionsMock.annulPreview.mockResolvedValueOnce(withLinks({
      active: { count: 0, names: [], employees: 0 },
      results: { count: 100, names: ['Иванов', 'Петров', 'Сидоров', 'Кузнецов', 'Смирнов'], employees: 100 },
      employees: 100, employee_ids: ids,
    }))
    const w = mount(AnnulSessionDialog, {
      props: { selection: { filter: { status: 'completed' } } },
      global: { stubs: { teleport: true } },
    })
    await w.setProps({ visible: true })
    await settle()
    expect(w.find('[data-testid="annul-count-sessions"]').text()).toBe('100')
    expect(w.find('[data-testid="annul-count-employees"]').text()).toBe('100')
    expect(w.find('[data-testid="annul-results-note"]').text()).toContain('100 сотрудникам понадобится переоценка')
    // имён ровно пять, без запятой на сто человек
    expect(w.find('[data-testid="annul-who"]').text())
      .toBe('завершённые: 100 — Иванов, Петров, Сидоров, Кузнецов, Смирнов')
    expect(w.find('[data-testid="annul-who-more"]').text()).toContain('и ещё 95 сотрудников')
    expect(w.find('[data-testid="annul-who-link"]').attributes('href'))
      .toBe(`/staff?ids=${encodeURIComponent(ids.join(','))}`)
  })

  // массовая выборка: форма слова следует за числом, а не «21 сессий» / «21 сотрудникам»
  it.each([
    [21, 'сессия', 'сотрудник', 'сотруднику'],
    [22, 'сессии', 'сотрудника', 'сотрудникам'],
    [12, 'сессий', 'сотрудников', 'сотрудникам'],
  ] as const)('%i завершённых: склонение в плитках и в цене переоценки', async (count, sessions, staff, to) => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.annulPreview.mockResolvedValueOnce(withLinks({
      active: { count: 0, names: [], employees: 0 },
      results: { count, names: [], employees: count },
      employees: count, employee_ids: Array.from({ length: count }, (_, i) => 501 + i),
    }))
    const w = mount(AnnulSessionDialog, {
      props: { selection: { filter: { status: 'completed' } } },
      global: { stubs: { teleport: true } },
    })
    await w.setProps({ visible: true })
    await settle()
    expect(w.findAll('.impact-tile span').map((s) => s.text()))
      .toEqual([sessions, staff, 'понадобится переоценка'])
    expect(w.find('[data-testid="annul-results-note"]').text())
      .toContain(`${count} ${to} понадобится переоценка`)
  })

  it('словарь не загрузился: состояние ошибки, кнопка действия недоступна', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    vi.mocked(dictionariesApi.items).mockRejectedValueOnce(new Error('boom'))
    const w = mount(AnnulSessionDialog, {
      props: { selection: { ids: [21] } }, global: { stubs: { teleport: true } },
    })
    await w.setProps({ visible: true })
    await settle()
    expect(w.find('[data-testid="annul-preview-error"]').text()).toContain('не загрузился')
    expect(w.find('[data-testid="annul-confirm"]').attributes('disabled')).toBeDefined()
  })

  it('выборка одних результатов: одна причина включает кнопку, перед запросом — повторное подтверждение с числом переоценок', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.annulPreview.mockResolvedValueOnce(PREVIEW_RESULTS)
    const w = mount(AnnulSessionDialog, {
      props: { selection: { filter: { status: 'completed' } } },
      global: { stubs: { teleport: true } },
    })
    await w.setProps({ visible: true })
    await settle()
    // цена видна до нажатия; режима-галочки нет
    expect(w.find('[data-testid="annul-results-note"]').text()).toContain('2 сотрудникам понадобится')
    expect(w.find('[data-testid="annul-with-results"]').exists()).toBe(false)
    // последствия — словами пользователя, без служебных терминов
    expect(w.text()).toContain('в радаре сотрудника и в «Покрытии схем»')
    expect(w.text()).not.toContain('свежест')
    expect(w.find('[data-testid="annul-confirm"]').attributes('disabled')).toBeDefined()
    await pickReason(w, REASONS[1])
    expect(w.find('[data-testid="annul-confirm"]').attributes('disabled')).toBeUndefined()
    await w.find('[data-testid="annul-confirm"]').trigger('click')
    await settle()
    // второе подтверждение — называет цену и необратимость
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      header: 'Точно аннулировать?',
      message: expect.stringContaining('2 сотрудникам понадобится переоценка') }))
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('Отменить аннулирование будет нельзя'), danger: true }))
    // в теле нет режимов — что аннулируется, задаёт выборка
    expect(adminSessionsMock.annul).toHaveBeenCalledWith({
      filter: { status: 'completed' }, reason: REASONS[1], comment: '', relaunch: false })
  })

  it('комментарий необязателен: уходит в теле с причиной из справочника', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(AnnulSessionDialog, {
      props: { selection: { ids: [21] } }, global: { stubs: { teleport: true } },
    })
    await w.setProps({ visible: true })
    await settle()
    // комментарий сам по себе кнопку не включает — нужна причина из справочника
    await w.find('[data-testid="annul-comment"]').setValue('запущена не тому сотруднику')
    await settle()
    expect(w.find('[data-testid="annul-confirm"]').attributes('disabled')).toBeDefined()
    await pickReason(w, REASONS[0])
    await w.find('[data-testid="annul-confirm"]').trigger('click')
    await settle()
    expect(adminSessionsMock.annul).toHaveBeenCalledWith({
      ids: [21], reason: REASONS[0], comment: 'запущена не тому сотруднику', relaunch: false })
  })

  it('отказ от повторного подтверждения: запрос не уходит, окно открыто', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    confirmAsk.mockResolvedValueOnce(null)
    adminSessionsMock.annulPreview.mockResolvedValueOnce(PREVIEW_RESULTS)
    const w = mount(AnnulSessionDialog, {
      props: { selection: { ids: [31, 32] } }, global: { stubs: { teleport: true } },
    })
    await w.setProps({ visible: true })
    await settle()
    await pickReason(w, REASONS[2])
    await w.find('[data-testid="annul-confirm"]').trigger('click')
    await settle()
    expect(confirmAsk).toHaveBeenCalledTimes(1)
    expect(adminSessionsMock.annul).not.toHaveBeenCalled()
    expect(w.find('[data-testid="annul-dialog"]').exists()).toBe(true)
  })

  it('смешанная выборка: переоценку потребуют сотрудники результатов, а не все затронутые', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.annulPreview.mockResolvedValueOnce(withLinks({
      active: { count: 3, names: ['А'], employees: 2 },
      results: { count: 2, names: ['Иванов И.И.'], employees: 1 }, employees: 3,
    }))
    const w = mount(AnnulSessionDialog, {
      props: { selection: { ids: [1, 2, 3, 4, 5] } }, global: { stubs: { teleport: true } },
    })
    await w.setProps({ visible: true })
    await settle()
    expect(w.find('[data-testid="annul-results-note"]').text()).toContain('1 сотруднику понадобится')
    expect(w.find('[data-testid="annul-results-note"]').text()).not.toContain('3 сотрудник')
  })

  it('превью не загрузилось: состояние ошибки вместо пустого окна, действие недоступно', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.annulPreview.mockRejectedValueOnce(new Error('boom'))
    const w = mount(AnnulSessionDialog, {
      props: { selection: { ids: [21] } }, global: { stubs: { teleport: true } },
    })
    await w.setProps({ visible: true })
    await settle()
    expect(w.find('[data-testid="annul-preview-loading"]').exists()).toBe(false)
    expect(w.find('[data-testid="annul-preview-error"]').text()).toContain('не загрузился')
    expect(w.find('[data-testid="annul-confirm"]').attributes('disabled')).toBeDefined()
    expect(w.find('[data-testid="annul-reason"]').exists()).toBe(false)
    expect(w.text()).not.toContain('Нет данных')
  })

  it('успех с перезапуском: тост с тремя счётчиками и info-тост отказов; emit annulled', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.annul.mockResolvedValueOnce({
      annulled: [21, 22], skipped: [{ id: 23, reason: 'уже аннулирована' }],
      relaunched: [{ employee_id: 5, session_id: 30 }],
      relaunch_failed: [{ employee_id: 6, detail: 'нет ответственного по hard' }],
    })
    const w = mount(AnnulSessionDialog, {
      props: { selection: { ids: [21, 22, 23] } }, global: { stubs: { teleport: true } },
    })
    await w.setProps({ visible: true })
    await settle()
    await pickReason(w, REASONS[1])
    await w.find('[data-testid="annul-confirm"]').trigger('click')
    await settle()
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: 'Аннулировано: 2 · пропущено: 1 · перезапущено: 1' }))
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ severity: 'info' }))
    expect(w.emitted('annulled')).toBeTruthy()
    expect(w.find('[data-testid="annul-dialog"]').exists()).toBe(false)
  })

  it('ошибка API: один канал — компонент тост ошибок не добавляет', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.annul.mockRejectedValueOnce(new Error('нечего аннулировать'))
    const w = mount(AnnulSessionDialog, {
      props: { selection: { ids: [21] } }, global: { stubs: { teleport: true } },
    })
    await w.setProps({ visible: true })
    await settle()
    await pickReason(w, REASONS[2])
    await w.find('[data-testid="annul-confirm"]').trigger('click')
    await settle()
    expect(toastAdd).not.toHaveBeenCalled()
    expect(w.emitted('annulled')).toBeFalsy()
  })
})

describe('массовые действия реестра (2.3)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('«выбранные» и «все по фильтру»: точные тела {ids} / {filter}', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.list.mockResolvedValue({ counts: COUNTS, status_counts: STATUS_COUNTS, total: 5, items: [
      sessionRow({}), sessionRow({ id: 22 }),
    ] })
    const w = mountTab()
    await settle()
    // выбор двух строк из пяти (всего по фильтру 5 > 2) — обе массовые кнопки
    const table = w.findComponent({ name: 'AppTable' })
    table.vm.$emit('toggle-key', '21')
    table.vm.$emit('toggle-key', '22')
    await settle()
    await w.find('[data-testid="bulk-annul"]').trigger('click')
    await settle()
    expect(adminSessionsMock.annulPreview).toHaveBeenLastCalledWith({ ids: [21, 22] })
    await pickReason(w, REASONS[0])
    await w.find('[data-testid="annul-dialog"] [data-testid="annul-confirm"]').trigger('click')
    await settle()
    expect(adminSessionsMock.annul).toHaveBeenLastCalledWith({
      ids: [21, 22], reason: REASONS[0], comment: '', relaunch: false })

    // все по фильтру: тело {filter} собрано из текущих фильтров реестра.
    // После успеха выбор снят — mass bar скрыт; выбираем строку снова
    table.vm.$emit('toggle-key', '21')
    await settle()
    const ms = w.findAllComponents(MultiSelect)
      .find((x) => x.attributes('data-testid') === 'filter-status')!
    ms.vm.$emit('update:modelValue', ['open'])
    await settle()
    await w.find('[data-testid="bulk-annul-filtered"]').trigger('click')
    await settle()
    expect(adminSessionsMock.annulPreview).toHaveBeenLastCalledWith(
      { filter: { status: 'open' } })
    await pickReason(w, REASONS[1])
    await w.find('[data-testid="annul-dialog"] [data-testid="annul-confirm"]').trigger('click')
    await settle()
    expect(adminSessionsMock.annul).toHaveBeenLastCalledWith(
      expect.objectContaining({ filter: { status: 'open' }, reason: REASONS[1] }))
    // после успеха — выбор снят и реестр перезагружен
    expect(adminSessionsMock.list).toHaveBeenCalledTimes(4)
  })
})

describe('разбор «Разобрано» и выгрузка реестра (assessment-session-review)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('массовое «Разобрано»: K — только строки «требует разбора», тело {ids}; «все по фильтру» — при включённом фильтре', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.list.mockResolvedValue({ counts: COUNTS, status_counts: STATUS_COUNTS, total: 5, items: [
      sessionRow({ id: 21, status: 'completed', needs_review: true }),
      sessionRow({ id: 22, status: 'completed', needs_review: true }),
      sessionRow({ id: 23 }),
    ] })
    const w = mountTab()
    await settle()
    const table = w.findComponent({ name: 'AppTable' })
    table.vm.$emit('toggle-key', '21')
    table.vm.$emit('toggle-key', '23') // строка без признаков — в «Разобрано» не попадает
    await settle()
    expect(w.find('[data-testid="bulk-reviewed"]').text()).toContain('Разобрано (1)')
    // фильтр «требует разбора» выключен — «все по фильтру» не показывается
    expect(w.find('[data-testid="bulk-reviewed-filtered"]').exists()).toBe(false)
    await w.find('[data-testid="bulk-reviewed"]').trigger('click')
    await settle()
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('Сессий: 1 — Дзюба В.В.') }))
    expect(adminSessionsMock.reviewed).toHaveBeenCalledWith({ ids: [21] })
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: 'Разобрано: 1 · пропущено: 0' }))

    // включённый фильтр и total (5) больше выборки — «все по фильтру» появляется
    // (масс-бар показывается при наличии отметки: после действия выбор снят — отмечаем снова)
    table.vm.$emit('toggle-key', '22')
    await settle()
    await clickChip(w, 'needs-review')
    await w.find('[data-testid="bulk-reviewed-filtered"]').trigger('click')
    await settle()
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('все строки текущего фильтра «требует разбора»') }))
    // строка «требует разбора» закрыта по статусу: тело фильтра — один признак, без статусов
    expect(adminSessionsMock.reviewed).toHaveBeenLastCalledWith({ filter: { needs_review: true } })
  })

  it('выгрузка реестра: xlsx по текущему фильтру, в имени файла — локальная дата', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    // 01:00 МСК 10.12 — в UTC ещё 9.12: имя файла не должно уезжать на вчера.
    // Date мокается ДО монтирования: Vue отбрасывает события старше момента подписки
    const instant = new Date('2026-12-10T01:00:00+03:00')
    vi.setSystemTime(instant)
    const w = mountTab()
    await settle()
    expect(w.find('[data-testid="sessions-export"]').exists()).toBe(true)
    // jsdom не скачивает: перехват клика по ссылке читает имя файла
    const origCreate = URL.createObjectURL
    URL.createObjectURL = () => 'blob:test'
    let download = ''
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
      function (this: HTMLAnchorElement) { download = this.download })
    try {
      await w.find('[data-testid="sessions-export"]').trigger('click')
      await settle()
      // без фильтров — пустой фильтр реестра; важны уходящий запрос и имя файла
      expect(adminSessionsMock.export).toHaveBeenCalledWith({ status: 'open,pending_approval' })
      expect(download).toBe(`assessment-sessions-${instant.toLocaleDateString('sv-SE')}.xlsx`)
    } finally {
      click.mockRestore()
      URL.createObjectURL = origCreate
      vi.useRealTimers()
    }
  })
})

describe('просмотр отметок (2.5)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('грузится по открытию с sessionId, loader вместо «Нет данных», системные — «по норме грейда», пустые — «—»', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    let releaseMarks!: () => void
    adminSessionsMock.marks.mockImplementationOnce(() =>
      new Promise((r) => { releaseMarks = () => r({ session_id: 21, status: 'cancelled', items: [
        { item_id: 1, item: 'Пишет код', type_code: 'hard',
          self: { level: 'C', comment: '', system: false },
          manager: { level: 'B', comment: '', system: true } },
        { item_id: 2, item: 'Тестирует', type_code: 'hard', self: null, manager: null },
      ] }) }))
    const w = mount(SessionMarksDialog, {
      props: { sessionId: 21 }, global: { stubs: { teleport: true } },
    })
    await w.setProps({ visible: true })
    await settle()
    expect(adminSessionsMock.marks).toHaveBeenCalledWith(21)
    expect(w.find('[data-testid="marks-loading"]').exists()).toBe(true)
    expect(w.text()).not.toContain('Нет данных')
    releaseMarks()
    await settle()
    const text = w.find('[data-testid="session-marks-dialog"]').text()
    expect(text).toContain('Только просмотр')
    expect(w.findAll('[data-testid="sys-mark"]').length).toBe(1)
    expect(w.find('[data-testid="session-marks"]').text()).toContain('Пишет код')
  })

  // канон «Причина правки видна в отметках сессии»: кем исправлено, причина и прежний уровень
  it('исправленная оценка помечена: администратором, вид причины и прежний уровень', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.marks.mockResolvedValueOnce({ session_id: 21, status: 'approved', items: [
      { item_id: 1, item: 'Пишет код', type_code: 'hard',
        self: { level: 'B', comment: '', system: false,
          corrected: { by: 'admin@itgri.ru', at: '2026-12-16T10:00:00', from: 'C',
            kind: 'error', reason: '' } },
        manager: { level: 'A', comment: '', system: false,
          corrected: { by: 'admin@itgri.ru', at: '2026-12-16T10:00:00', from: 'B',
            kind: 'decision', reason: 'решение пересмотрено' } } },
    ] } as never)
    const w = mount(SessionMarksDialog, {
      props: { sessionId: 21 }, global: { stubs: { teleport: true } },
    })
    await w.setProps({ visible: true })
    await settle()
    expect(w.findAll('.corrected-note').map((n) => n.text())).toEqual([
      'исправлено администратором · ошибка в оценке · было «C»',
      'исправлено администратором · смена решения: решение пересмотрено · было «B»',
    ])
  })

  it('отметки не загрузились: состояние ошибки, а не «Отметок нет»', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.marks.mockRejectedValueOnce(new Error('boom'))
    const w = mount(SessionMarksDialog, {
      props: { sessionId: 21 }, global: { stubs: { teleport: true } },
    })
    await w.setProps({ visible: true })
    await settle()
    expect(w.find('[data-testid="marks-loading"]').exists()).toBe(false)
    expect(w.find('[data-testid="marks-error"]').text()).toContain('не загрузились')
    expect(w.text()).not.toContain('Отметок нет')
  })
})

describe('кнопка в карточке сотрудника (2.4)', () => {
  const CARD_PROPS = {
    employeeId: 5, perms: { is_self: false, edit_marks: true },
    gradeOptions: [{ label: 'C', value: 'C' }], grade: 'C', empName: 'Дзюба В.В.',
  }

  beforeEach(() => vi.clearAllMocks())

  it('админу на активной сессии — «Аннулировать…», клик открывает общую модалку с ids сессии', async () => {
    setAuth('admin')
    competenciesMock.assessmentSessions.mockResolvedValue([
      { id: 7, goal: 'regular', status: 'open', deadline: '2026-12-23', sides: [],
        matrix_ids: [], needs_replacement_types: [], comments: [], participants: null,
        status_history: [] },
    ])
    const w = mount(CompetenciesTab, {
      props: CARD_PROPS, global: { stubs: { teleport: true, RadarChart: true } },
    })
    await settle()
    const btn = w.find('[data-testid="annul-session-btn"]')
    expect(btn.exists()).toBe(true)
    await btn.trigger('click')
    await settle()
    expect(adminSessionsMock.annulPreview).toHaveBeenCalledWith({ ids: [7] })
  })

  it('действия — узкой колонкой справа от строк блока; «Аннулировать» — в ней последним, за отделителем', async () => {
    setAuth('admin')
    competenciesMock.assessmentSessions.mockResolvedValue([
      { id: 7, goal: 'regular', status: 'pending_approval', deadline: '2026-12-23',
        // админ — он же утверждающий: «Утвердить» и «Вернуть» доступны
        sides: [{ role: 'manager', type_code: 'hard', status: 'submitted', can_confirm: true }],
        matrix_ids: [], needs_replacement_types: [], comments: [], participants: null,
        status_history: [] },
    ])
    const w = mount(CompetenciesTab, {
      props: CARD_PROPS, global: { stubs: { teleport: true, RadarChart: true } },
    })
    await settle()
    const actions = w.find('[data-testid="session-actions"]')
    // строка сессии (заголовок, стороны) — не колонка действий: кнопки в ней не живут
    expect(w.find('[data-testid="session-actions"] .sc-head').exists()).toBe(false)
    expect(w.find('.sc-body [data-testid="session-status-tag"]').exists()).toBe(true)
    const side = actions.element as HTMLElement
    const buttons = Array.from(side.querySelectorAll('[data-testid]')).map((b) =>
      b.getAttribute('data-testid'))
    // сверху вниз: работа с сессией, продление, разрушительное — отдельно и последним
    expect(buttons).toEqual(['approve-session-btn', 'return-side-btn', 'extend-deadline-btn',
                             'annul-session-btn'])
    expect(side.querySelector('[data-testid="annul-session-btn"]')!.closest('.sc-side-danger'))
      .not.toBeNull()
  })

  it('не админ — кнопки нет', async () => {
    setAuth('line-manager')
    competenciesMock.assessmentSessions.mockResolvedValue([
      { id: 7, goal: 'regular', status: 'open', deadline: '2026-12-23', sides: [],
        matrix_ids: [], needs_replacement_types: [], comments: [], participants: null,
        status_history: [] },
    ])
    const w = mount(CompetenciesTab, {
      props: CARD_PROPS, global: { stubs: { teleport: true, RadarChart: true } },
    })
    await settle()
    expect(w.find('[data-testid="annul-session-btn"]').exists()).toBe(false)
    expect(w.find('[data-testid="extend-deadline-btn"]').exists()).toBe(false)
  })

  it('сессия «на утверждении» с признаками: плашка-предупреждение и подтверждение при утверждении', async () => {
    setAuth('admin')
    competenciesMock.assessmentSessions.mockResolvedValue([
      { id: 7, goal: 'regular', status: 'pending_approval', deadline: '2026-12-23',
        defaults: 5, forced: true,
        sides: [], matrix_ids: [], needs_replacement_types: [], comments: [],
        participants: null, status_history: [] },
    ])
    const w = mount(CompetenciesTab, {
      props: CARD_PROPS, global: { stubs: { teleport: true, RadarChart: true } },
    })
    await settle()
    const warn = w.find('[data-testid="session-review-warning"]')
    expect(warn.exists()).toBe(true)
    expect(warn.text()).toContain('по норме грейда — 5 · сторона закрыта принудительно')
    expect(warn.text()).toContain('После утверждения сессия попадёт в «Требует разбора»')

    await w.find('[data-testid="approve-session-btn"]').trigger('click')
    await settle()
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      header: 'Утвердить сессию',
      message: expect.stringContaining('Кого: Дзюба В.В.') }))
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('по норме грейда — 5 · сторона закрыта принудительно') }))
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('сессия попадёт в «Требует разбора»') }))
    expect(competenciesApi.approveSession).toHaveBeenCalledWith(7)
  })

  it('сессия без признаков: плашки нет, утверждение без подтверждения', async () => {
    setAuth('admin')
    competenciesMock.assessmentSessions.mockResolvedValue([
      { id: 7, goal: 'regular', status: 'pending_approval', deadline: '2026-12-23',
        defaults: 0, forced: false,
        sides: [], matrix_ids: [], needs_replacement_types: [], comments: [],
        participants: null, status_history: [] },
    ])
    const w = mount(CompetenciesTab, {
      props: CARD_PROPS, global: { stubs: { teleport: true, RadarChart: true } },
    })
    await settle()
    expect(w.find('[data-testid="session-review-warning"]').exists()).toBe(false)
    await w.find('[data-testid="approve-session-btn"]').trigger('click')
    await settle()
    expect(confirmAsk).not.toHaveBeenCalled()
    expect(competenciesApi.approveSession).toHaveBeenCalledWith(7)
  })

  it('аннулированная сессия в истории подписана «аннулирована» и называет причину', async () => {
    setAuth('admin')
    competenciesMock.sessions.mockResolvedValue([
      { id: 7, goal: 'regular', status: 'annulled', deadline: '2026-12-23',
        self_marks: 1, manager_marks: 0, defaults: 0, matrix_ids: [31],
        annul_reason: 'Ошибка запуска' },
    ])
    const w = mount(CompetenciesTab, {
      props: CARD_PROPS, global: { stubs: { teleport: true, RadarChart: true } },
    })
    await settle()
    expect(w.find('.history-table').text()).toContain('аннулирована')
    expect(w.find('[data-testid="history-annul-reason-7"]').text()).toBe('Ошибка запуска')
  })

  // --- продление дедлайна (change assessment-session-deadline-extension) ---
  const cardSession = (over: Record<string, unknown>) => ({
    id: 7, goal: 'regular', status: 'open', deadline: '2026-12-23', sides: [],
    matrix_ids: [], needs_replacement_types: [], comments: [], participants: null,
    status_history: [], deadline_history: [], ...over,
  })

  it('продление из карточки: кнопка админу на активной сессии, превью уходит с {ids} сессии', async () => {
    setAuth('admin')
    competenciesMock.assessmentSessions.mockResolvedValue([cardSession({})])
    const w = mount(CompetenciesTab, {
      props: CARD_PROPS, global: { stubs: { teleport: true, RadarChart: true } },
    })
    await settle()
    const btn = w.find('[data-testid="extend-deadline-btn"]')
    expect(btn.exists()).toBe(true)
    await btn.trigger('click')
    await settle()
    // дата ещё не выбрана — превью не запрошено; выбор даты запускает его
    expect(adminSessionsMock.deadlinePreview).not.toHaveBeenCalled()
    w.findComponent(DatePicker).vm.$emit('update:modelValue', new Date(2030, 5, 15))
    await settle()
    expect(adminSessionsMock.deadlinePreview).toHaveBeenCalledWith({ ids: [7] }, '2030-06-15')
    expect(w.find('[data-testid="extend-deadline-range"]').text())
      .toBe('Дедлайн: 2026-12-23 → 2030-06-15')
  })

  it('сессия вне активных статусов — кнопки продления нет', async () => {
    setAuth('admin')
    competenciesMock.assessmentSessions.mockResolvedValue(
      [cardSession({ status: 'completed' })])
    const w = mount(CompetenciesTab, {
      props: CARD_PROPS, global: { stubs: { teleport: true, RadarChart: true } },
    })
    await settle()
    expect(w.find('[data-testid="extend-deadline-btn"]').exists()).toBe(false)
  })

  it('продлевавшаяся сессия: пометка «продлён: N раз»; без продлений пометки нет', async () => {
    setAuth('admin')
    competenciesMock.assessmentSessions.mockResolvedValue([cardSession({
      deadline: '2030-06-15',
      deadline_history: [{ from: '2026-12-23', to: '2030-06-15', reason: 'отпуск оценивающих',
                           by: 'admin@itgri.ru', at: '2026-12-10T12:00:00' }],
    })])
    const w = mount(CompetenciesTab, {
      props: CARD_PROPS, global: { stubs: { teleport: true, RadarChart: true } },
    })
    await settle()
    expect(w.find('[data-testid="session-extended-7"]').text()).toContain('продлён: 1 раз')

    competenciesMock.assessmentSessions.mockResolvedValue([cardSession({})])
    const w2 = mount(CompetenciesTab, {
      props: CARD_PROPS, global: { stubs: { teleport: true, RadarChart: true } },
    })
    await settle()
    expect(w2.find('[data-testid="session-extended-7"]').exists()).toBe(false)
  })

  it('два продления: форма слова «2 раза»', async () => {
    setAuth('admin')
    const entry = (to: string) => ({ from: '2026-12-23', to, reason: 'отпуск',
                                     by: 'admin@itgri.ru', at: '2026-12-10T12:00:00' })
    competenciesMock.assessmentSessions.mockResolvedValue([cardSession({
      deadline: '2030-07-01', deadline_history: [entry('2030-06-15'), entry('2030-07-01')],
    })])
    const w = mount(CompetenciesTab, {
      props: CARD_PROPS, global: { stubs: { teleport: true, RadarChart: true } },
    })
    await settle()
    expect(w.find('[data-testid="session-extended-7"]').text()).toContain('продлён: 2 раза')
  })

  it('успешное продление: запрос с причиной, сессия перечитана — новая дата и запись на плашке', async () => {
    setAuth('admin')
    competenciesMock.assessmentSessions
      .mockResolvedValueOnce([cardSession({})])
      .mockResolvedValue([cardSession({
        deadline: '2030-06-15',
        deadline_history: [{ from: '2026-12-23', to: '2030-06-15', reason: 'отпуск',
                             by: 'admin@itgri.ru', at: '2026-12-10T12:00:00' }],
      })])
    const w = mount(CompetenciesTab, {
      props: CARD_PROPS, global: { stubs: { teleport: true, RadarChart: true } },
    })
    await settle()
    await w.find('[data-testid="extend-deadline-btn"]').trigger('click')
    await settle()
    w.findComponent(DatePicker).vm.$emit('update:modelValue', new Date(2030, 5, 15))
    await settle()
    await w.find('[data-testid="extend-deadline-reason"]').setValue('отпуск')
    await w.find('[data-testid="extend-deadline-confirm"]').trigger('click')
    await settle()
    expect(adminSessionsMock.extendDeadline).toHaveBeenCalledWith(
      { ids: [7] }, '2030-06-15', 'отпуск')
    expect(w.find('[data-testid="session-extended-7"]').text()).toContain('продлён: 1 раз')
    expect(w.find('[data-testid="session-card"]').text()).toContain('2030-06-15')
  })
})

describe('продление дедлайна в реестре (assessment-session-deadline-extension)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('действие строки: активной сессии админу, открывает модалку с {ids}; неактивной — нет', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.list.mockResolvedValue({ counts: COUNTS, status_counts: STATUS_COUNTS, total: 3, items: [
      sessionRow({ id: 21 }),
      sessionRow({ id: 22, status: 'pending_approval' }),
      sessionRow({ id: 23, status: 'completed' }),
    ] })
    const w = mountTab()
    await settle()
    expect(w.find('[data-testid="row-extend-21"]').exists()).toBe(true)
    expect(w.find('[data-testid="row-extend-22"]').exists()).toBe(true)
    expect(w.find('[data-testid="row-extend-23"]').exists()).toBe(false)

    await w.find('[data-testid="row-extend-21"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="extend-deadline-dialog"]').exists()).toBe(true)
    expect(adminSessionsMock.deadlinePreview).not.toHaveBeenCalled()
    w.findComponent(DatePicker).vm.$emit('update:modelValue', new Date(2030, 5, 15))
    await settle()
    expect(adminSessionsMock.deadlinePreview).toHaveBeenCalledWith({ ids: [21] }, '2030-06-15')
    expect(w.find('[data-testid="extend-deadline-range"]').text())
      .toBe('Дедлайн: 2026-12-23 → 2030-06-15')

    // не-админ: колонки действий нет вовсе
    setAuth('employee', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w2 = mountTab()
    await settle()
    expect(w2.find('[data-testid="row-extend-21"]').exists()).toBe(false)
  })

  it('колонка «Дедлайн»: пометка продления только у продлевавшихся строк', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.list.mockResolvedValue({ counts: COUNTS, status_counts: STATUS_COUNTS, total: 2, items: [
      sessionRow({ id: 21, deadline_changes: 2,
                   last_extension: { to: '2027-01-05', reason: 'отпуск оценивающих',
                                     at: '2026-12-10T12:00:00' } }),
      sessionRow({ id: 22 }),
    ] })
    const w = mountTab()
    await settle()
    expect(w.find('[data-testid="session-extended-21"]').exists()).toBe(true)
    expect(w.find('[data-testid="session-extended-22"]').exists()).toBe(false)
  })

  it('массовое «Продлить выбранные (K)»: K — только активные из отмеченных; тело {ids}; после успеха реестр перезагружен', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.list.mockResolvedValue({ counts: COUNTS, status_counts: STATUS_COUNTS, total: 5, items: [
      sessionRow({ id: 21 }),
      sessionRow({ id: 22, status: 'pending_approval' }),
      sessionRow({ id: 23, status: 'completed' }),
    ] })
    const w = mountTab()
    await settle()
    const table = w.findComponent({ name: 'AppTable' })
    table.vm.$emit('toggle-key', '21')
    table.vm.$emit('toggle-key', '22')
    table.vm.$emit('toggle-key', '23') // завершённая в K не попадает
    await settle()
    const bulk = w.find('[data-testid="bulk-extend"]')
    expect(bulk.text()).toContain('Продлить выбранные (2)…')
    // фильтр (5) шире выборки — «все по фильтру» тоже видна, со своим глаголом
    expect(w.find('[data-testid="bulk-extend-filtered"]').text()).toContain('Продлить все по фильтру (5)…')
    await bulk.trigger('click')
    await settle()
    w.findComponent(DatePicker).vm.$emit('update:modelValue', new Date(2030, 5, 15))
    await settle()
    await w.find('[data-testid="extend-deadline-reason"]').setValue('отпуск')
    await w.find('[data-testid="extend-deadline-confirm"]').trigger('click')
    await settle()
    expect(adminSessionsMock.extendDeadline).toHaveBeenCalledWith(
      { ids: [21, 22] }, '2030-06-15', 'отпуск')
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: 'Продлено: 1 · пропущено: 0' }))
    // после успеха выбор снят и реестр перезагружен (изначальный load + перечитывание)
    expect(adminSessionsMock.list).toHaveBeenCalledTimes(2)
  })

  it('«все по фильтру»: тело {filter}, без прежнего дедлайна', async () => {
    setAuth('admin', ['ROLE_U_COMPETENCY_REASSESSMENT'])
    adminSessionsMock.list.mockResolvedValue({ counts: COUNTS, status_counts: STATUS_COUNTS, total: 5, items: [sessionRow({})] })
    const w = mountTab()
    await settle()
    // без отметки строки масс-панель скрыта
    expect(w.find('[data-testid="bulk-extend-filtered"]').exists()).toBe(false)
    const table = w.findComponent({ name: 'AppTable' })
    table.vm.$emit('toggle-key', '21')
    await settle()
    await w.find('[data-testid="bulk-extend-filtered"]').trigger('click')
    await settle()
    w.findComponent(DatePicker).vm.$emit('update:modelValue', new Date(2030, 5, 15))
    await settle()
    expect(w.find('[data-testid="extend-deadline-range"]').exists()).toBe(false)
    await w.find('[data-testid="extend-deadline-reason"]').setValue('общий сдвиг')
    await w.find('[data-testid="extend-deadline-confirm"]').trigger('click')
    await settle()
    expect(adminSessionsMock.extendDeadline).toHaveBeenCalledWith(
      expect.objectContaining({ filter: expect.objectContaining({}) }), '2030-06-15', 'общий сдвиг')
  })
})
