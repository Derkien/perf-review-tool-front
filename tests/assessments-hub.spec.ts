import { SESSION_GOALS } from './goals'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Select from 'primevue/select'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

// единый список заданий хаба (все типы одним API — 12.6); таблица v2
const empShort = (id: number, name: string, group = 'backend', grade = 'Старший 1',
                  unit = 'Backend') => ({ id, name, grade, functional_group: group,
                                          org_unit: unit, position: 'Разработчик' })
const mine = [
  { id: 1, kind: 'self-review', kind_title: 'Карточка селф-ревью', status: 'notified',
    due_date: null, overdue: false, blocked_reason: null,
    assignee: { id: 5, name: 'Иванов И.И.' },
    subject: empShort(5, 'Иванов И.И.'), context: { cycle_id: 3 },
    created_at: '2026-11-01T10:00:00', done_at: null, launch_id: null,
    progress: { matrices: [] } },
  { id: 2, kind: 'competency-self', kind_title: 'Самооценка компетенций', status: 'notified',
    due_date: '2026-11-05', overdue: true, blocked_reason: null,
    // цель и дедлайн сессии ассесмента (видны в строке задания хаба)
    session_goal: 'baseline', session_deadline: '2026-12-05',
    assignee: { id: 5, name: 'Иванов И.И.' },
    subject: empShort(5, 'Иванов И.И.'), context: {},
    created_at: '2026-11-01T10:00:00', done_at: null, launch_id: 7,
    progress: { matrices: [
      { type_code: 'soft', specialty: 'backend', version: 2, matrix_id: 9, covered: 1, total: 5, complete: false },
      { type_code: 'hard', specialty: 'backend', version: 3, matrix_id: 10, covered: 4, total: 4, complete: true },
    ] } },
  { id: 3, kind: 'competency-manager', kind_title: 'Оценка компетенций подчинённого', status: 'notified',
    due_date: null, overdue: false, blocked_reason: null,
    assignee: { id: 5, name: 'Иванов И.И.' },
    subject: empShort(6, 'Сидоров С.С.'), context: { matrix_kind: 'soft' },
    created_at: '2026-11-01T10:00:00', done_at: null, launch_id: 7,
    progress: { matrices: [{ type_code: 'soft', specialty: 'backend', version: 2, matrix_id: 9, covered: 2, total: 5, complete: false }] } },
  { id: 4, kind: 'competency-manager', kind_title: 'Оценка компетенций подчинённого', status: 'done',
    due_date: null, overdue: false, blocked_reason: null,
    session_id: 3, session_status: 'open',
    // чего ждём: стороны сессии, которые ещё не подтверждены (роли/типы, без имён)
    session_waiting: [{ role: 'self', type_code: null }, { role: 'manager', type_code: 'hard' }],
    assignee: { id: 5, name: 'Иванов И.И.' },
    subject: empShort(7, 'Кузнецов К.К.'), context: { matrix_kind: 'soft' },
    created_at: '2026-11-01T10:00:00', done_at: '2026-11-03T10:00:00', launch_id: 7,
    progress: { matrices: [] } },
  { id: 7, kind: 'competency-manager', kind_title: 'Оценка компетенций подчинённого', status: 'done',
    due_date: null, overdue: false, blocked_reason: null,
    session_id: 4, session_status: 'approved',
    assignee: { id: 5, name: 'Иванов И.И.' },
    subject: empShort(10, 'Смирнов С.С.'), context: { matrix_kind: 'soft' },
    created_at: '2026-11-01T10:00:00', done_at: '2026-11-02T10:00:00', launch_id: 7,
    progress: { matrices: [] } },
  { id: 5, kind: 'peer-review', kind_title: 'Оценка коллеги', status: 'pending',
    due_date: null, overdue: false, blocked_reason: null,
    assignee: { id: 5, name: 'Иванов И.И.' },
    subject: empShort(8, 'Петров П.П.'), context: { cycle_id: 3, assessor_role: 'peer' },
    created_at: '2026-11-01T10:00:00', done_at: null, launch_id: null,
    progress: { matrices: [] } },
  { id: 6, kind: 'peer-review', kind_title: 'Оценка коллеги', status: 'pending',
    due_date: null, overdue: false, blocked_reason: 'селф-ревью не отправлено',
    assignee: { id: 5, name: 'Иванов И.И.' },
    subject: empShort(9, 'Орлов О.О.'), context: { cycle_id: 3, assessor_role: 'peer' },
    created_at: '2026-11-01T10:00:00', done_at: null, launch_id: null,
    progress: { matrices: [] } },
]

/** вердикт бэка «кто вправе подтвердить сторону» для зрителя в тесте:
 *  мок сессии отдаёт его в sides[].can_confirm (фронт ничего не решает по роли) */
let verdict = { self: false, soft: true, hard: false }
let participants: any[] | null = null
/** состав ответственных — payload бэка отдаёт его только администратору:
 *  не-админские ответы ключа responsibles не содержат вовсе */
let adminSides: Record<string, Record<string, unknown>> = {}
/** утверждающий сессии и комментарии к этапам — из payload (change 3 v5) */
let approver: { id: number; full_name: string } | null = null
let comments: any[] = []
const toastAdd = vi.fn()
const askSpy = vi.fn(async (_question: unknown) => 'ok')
const approvalRow = {
  session_id: 31, goal: 'baseline', deadline: '2026-12-23',
  employee: { id: 12, name: 'Дзюба Владимир', grade: 'Основной 1',
              functional_group: 'android', org_unit: 'Android' },
  defaults: 0, forced: false,
  sides: [{ role: 'self', type_code: null, status: 'submitted' },
          { role: 'manager', type_code: 'soft', status: 'submitted' }],
  participants: null,
}
/** строка «требует разбора» хаба (GET /competencies/review-queue) */
const reviewRow = {
  session_id: 41, goal: 'regular', status: 'approved',
  employee: { id: 12, name: 'Дзюба Владимир', grade: 'Основной 1',
              functional_group: 'android', org_unit: 'Android' },
  defaults_at_close: 5, forced: true,
}
/** ссылка карточки в тесте: настоящий RouterLink не живёт без роутера */
const RouterLinkStub = { template: '<a :href="to"><slot /></a>', props: ['to'] }

vi.mock('../src/api/endpoints', () => ({
  dictionariesApi: { items: vi.fn(async () => []) },
  assignmentsApi: {
    mine: vi.fn(async () => mine),
    subordinates: vi.fn(async () => []),
    detail: vi.fn(async () => ({
      id: 5, achievements: [{ text: 'Достижение 1', self_rating: 'A' }],
      self_submitted: true,
    })),
    cancel: vi.fn(async () => ({ ok: true })),
  },
  reviewsApi: {
    submitPeerReview: vi.fn(async () => ({ ok: true })),
    // варианты уровней для диалога разбора (change assessment-review-correction)
    publicSettings: vi.fn(async () => ({ grades: ['Основной 1', 'Основной 2'] })),
    // очередь анкет на принятие (change self-review-acceptance): в этих тестах
    // активного цикла нет — очередь пуста, счётчики состояний не меняются
    cycles: vi.fn(async () => []),
    selfReviews: vi.fn(async () => ({ items: [], total: 0, facets: { status: {} }, no_peers: 0 })),
  },
  notificationsApi: {
    mine: vi.fn(async () => ({
      total: 2,
      unread_total: 1,
      events: {},
      kinds: {},
      items: [
        { id: 1, title: 'Переоценка компетенций', body: '', is_read: false,
          created_at: '2026-11-10T10:00:00', url: '/assessments' },
        { id: 2, title: 'Без ссылки', body: '', is_read: true,
          created_at: '2026-11-09T10:00:00', url: null },
      ],
    })),
    markRead: vi.fn(async () => ({ ok: true })),
    readAll: vi.fn(async () => ({ ok: true })),
    unreadCount: vi.fn(async () => ({ count: 1, open_assignments: 3 })),
  },
  competenciesApi: {
    sessionGoals: vi.fn(async () => SESSION_GOALS),
    schemasCoverage: vi.fn(async () => []),
    types: vi.fn(async () => [
      { code: 'hard', title: 'Харды', order_no: 1 },
      { code: 'soft', title: 'Софты', order_no: 2 },
    ]),
    radar: vi.fn(async () => ({
      axis: ['Пункт A'], self: [3], manager: [4], norm: 5, gaps: [],
      matrices: [{ id: 9, type_code: 'soft', specialty: 'backend', version: 2 }],
      versions: [{ matrix_id: 9, version: 2, status: 'active', specialty: 'backend', latest_mark_date: '2026-10-01' }],
      summary: null,
      session_1: [4], session_1_default: [true],
    })),
    matrix: vi.fn(async () => [
      { type_code: 'soft', specialty: 'backend', item_id: 1, item: 'Пункт A', category: '',
        descriptions: {}, self: null, manager: null },
    ]),
    sessions: vi.fn(async () => [
      { id: 3, goal: 'baseline', status: 'completed', deadline: '2026-12-01',
        matrix_ids: [9], items_count: 20, self_marks: 20, manager_marks: 20,
        sides: [], approver_user_id: null, closed_at: '2026-11-01T10:00:00' },
    ]),
    matrixItems: vi.fn(async () => Array.from({ length: 20 }, (_, i) => ({ id: i + 1 }))),
    // change 3 v2/v3: активная сессия со сторонами-анкетами, полнота по этапам
    assessmentSessions: vi.fn(async () => [
      { id: 3, goal: 'baseline', status: 'open', deadline: '2026-12-01',
        matrix_ids: [9], items_count: 2, self_marks: 1, manager_marks: 1, closed_at: null,
        sides: [
          { role: 'self', type_code: null, status: 'draft', can_confirm: verdict.self },
          { role: 'manager', type_code: 'soft', status: 'draft', can_confirm: verdict.soft,
            ...adminSides.soft },
          { role: 'manager', type_code: 'hard', status: 'draft', can_confirm: verdict.hard,
            ...adminSides.hard },
        ], approver_user_id: null, approver, comments,
        completeness: {
          self: { covered: 1, total: 2, stages: [
            { type_code: 'hard', covered: 0, total: 1, done: [], missing: ['H-пункт'] },
            { type_code: 'soft', covered: 1, total: 1,
              done: [{ name: 'S-пункт', level: 'Старший 1' }], missing: [] },
          ] },
          manager: {
            hard: { covered: 1, total: 1, stages: [{ type_code: 'hard', covered: 1, total: 1,
                                                     done: [{ name: 'H-пункт', level: 'Старший 1' }], missing: [] }] },
            soft: { covered: 0, total: 1, stages: [{ type_code: 'soft', covered: 0, total: 1,
                                                    done: [], missing: ['S-пункт'] }] },
          },
        },
        participants,
        status_history: [{ status: 'open', at: '2026-11-20T10:00:00' }] },
    ]),
    createSession: vi.fn(async () => (
      { id: 4, goal: 'baseline', deadline: '2027-01-01', matrix_ids: [9], bypass_reason: null })),
    sessionDetail: vi.fn(async () => ({ rows: [
      { item_id: 1, item: 'Пункт A', category: '', self_level: null,
        manager_level: 'Старший 1', norm: 5 },
    ] })),
    createMark: vi.fn(async () => ({ ok: true })),
    deleteSession: vi.fn(async () => ({ ok: true, action: 'delete-soft' })),
    restoreSession: vi.fn(async () => ({ ok: true })),
    approveSession: vi.fn(async () => ({ id: 3, status: 'approved' })),
    returnSessionSide: vi.fn(async () => ({ id: 3, status: 'open' })),
    confirmSessionSide: vi.fn(async () => ({ id: 3, status: 'open' })),
    saveSideComment: vi.fn(async () => ({ id: 3 })),
    // диалог запуска: запуск открыт, цепочка утверждающих по правилу бэка (первый — по умолчанию)
    launchInfo: vi.fn(async () => ({ block: null, default_user_id: 9, candidates: [
      { user_id: 9, full_name: 'Самородский Иван', reason: 'ваш вышестоящий руководитель' },
      { user_id: 22, full_name: 'Лидеров Лид', reason: 'линейный руководитель сотрудника' }] })),
    approvalQueue: vi.fn(async () => []),
    reviewQueue: vi.fn(async () => []),
    sessionXlsx: vi.fn(async () => new Blob()),
    xlsxCompare: vi.fn(async () => new Blob()),
  },
  reassessmentApi: {
    forceClose: vi.fn(async () => ({ system_marks: 5, assessed_on: '2026-11-10',
                                     closed_assignments: [2] })),
    preview: vi.fn(), launch: vi.fn(), launches: vi.fn(async () => ({ items: [], counts: { open: 0, closed: 0 } })), cancelLaunch: vi.fn(),
  },
  staffApi: { card: vi.fn(async () => ({ full_name: 'Иванов И.И.', grade: 'Старший 1' })),
    listEmployees: vi.fn(async () => []), orgUnits: vi.fn(async () => []) },
  // модалка ответственных сессии (change assessment-session-responsibles);
  // marks/reviewed — диалог разбора (change assessment-review-correction)
  adminSessionsApi: {
    marks: vi.fn(async () => ({ session_id: 41, status: 'approved', items: [] })),
    reviewed: vi.fn(async () => ({ reviewed: [41], skipped: [] })),
    responsibles: vi.fn(async () => ({ sides: [
      { type_code: 'soft', status: 'draft',
        responsibles: [
          { employee_id: 7, full_name: 'Гриценко Ольга', is_active: true, can_assess: true }],
        acting_employee_id: 7, at_risk: false, candidates: [] }] })),
    setResponsible: vi.fn(async () => ({ side: null, cancelled: [], created: null })),
  },
  trackAction: vi.fn(),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
  // раздел «Стейт-машины» (entity-state-transitions-journal): каталог с машиной цикла —
  // гейты переходов с их состоянием и задания в самом каталоге
  statesApi: {
    catalog: vi.fn(async () => ({ types: [
      { type: 'review_cycle', title: 'Цикл ревью', description: '',
        places: [
          { name: 'preparation', label: 'Подготовка', description: '' },
          { name: 'active', label: 'Сбор ачивок', description: '' },
          { name: 'closed', label: 'Закрыт', description: '' }],
        transitions: [
          { name: 'create', label: 'Создать цикл', actors: '', from: [], to: 'preparation',
            birth_places: [], preconditions: [], effects: [], ui: '',
            gate: null, gate_enabled: null, assignments: null },
          { name: 'start', label: 'старт ревью', actors: '', from: ['preparation'], to: 'active',
            birth_places: [], preconditions: [], effects: [], ui: '',
            gate: 'ачивки у всех', gate_enabled: false,
            assignments: 'карточка селф-ревью + переоценка компетенций' },
          { name: 'cancel', label: 'Отменить цикл', actors: '', from: ['preparation'], to: 'closed',
            birth_places: [], preconditions: [], effects: [], ui: '',
            gate: 'предоценки у всех', gate_enabled: true, assignments: null }] },
    ] })),
    transitions: vi.fn(async () => ({ items: [], total: 0, page: 1, page_size: 50, facets: {} })),
  },
}))
const push = vi.fn()
const routerReplace = vi.fn(async () => undefined)
/** query маршрута — переключается тестами deep link (по умолчанию пустой) */
let routeQuery: Record<string, string> = {}
/** params маршрута — карточка компетенций читает id сотрудника; тест раздела
 *  стейт-машин ставит section/id (компонент не перемонтируется — как в жизни) */
let routeParams: Record<string, string> = { id: '5' }
vi.mock('vue-router', () => ({
  useRouter: () => ({ push, replace: routerReplace, resolve: vi.fn(() => ({ href: '#' })) }),
  useRoute: () => ({ path: '/assessments', params: routeParams, get query() { return routeQuery } }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask: askSpy }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import AssessmentsView from '../src/views/AssessmentsView.vue'
import AssignmentGuide from '../src/components/AssignmentGuide.vue'
import OrgUnitTreeSelect from '../src/components/OrgUnitTreeSelect.vue'
import NotificationsView from '../src/views/NotificationsView.vue'
import CompetenciesTab from '../src/components/CompetenciesTab.vue'
import SessionResponsiblesDialog from '../src/components/SessionResponsiblesDialog.vue'
import StateMachinesSection from '../src/components/StateMachinesSection.vue'
import { assignmentsApi, notificationsApi, reviewsApi, competenciesApi,
  reassessmentApi, staffApi, adminSessionsApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'

async function settle(ms = 30) {
  await new Promise((r) => setTimeout(r, ms))
}

function setAuth(perms: string[] = [], role = 'employee') {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = {
    id: 1, email: 'ivanov@x.ru', full_name: 'Иванов И.И.', role, roles: [role],
    permissions: perms, has_subordinates: true, employee_id: 5,
  } as any
  return auth
}

describe('AssessmentsView: хаб «Оценки» (v5: одна таблица, состояния фильтром)', () => {
  beforeEach(() => { vi.clearAllMocks(); push.mockClear() })
  const mountHub = async () => {
    const w = mount(AssessmentsView, { global: { stubs: { teleport: true } } })
    await settle()
    return w
  }
  /** нажать плашку состояния по подписи (без числа) */
  const pickState = async (w: ReturnType<typeof mount>, label: string) => {
    const chip = w.findAll('[data-testid^="hub-state-"]').find((b) => b.text().startsWith(label))!
    await chip.trigger('click')
    await settle()
  }

  it('ряд фильтров — стандартные классы f-field/f-search и без инлайн-ширин (единое правило ширин, приёмка 16.12)', async () => {
    setAuth()
    const w = await mountHub()
    // css jsdom не считает — контракт проверяем структурой: все поля ряда —
    // стандартные классы (ширину задаёт AppTable), инлайн-стилей нет
    const row = w.find('.app-table-filters .app-table-row')
    const kids = Array.from(row.element.children) as HTMLElement[]
    expect(kids.filter((el) => el.className.includes('f-field')).length).toBe(3)
    expect(kids.filter((el) => el.className.includes('f-search')).length).toBe(1)
    for (const el of kids) {
      expect(el.className.includes('f-field') || el.className.includes('f-search')
        || el.className.includes('filter-toggle')).toBe(true)
      expect(el.getAttribute('style')).toBeNull()
    }
  })

  it('одна таблица: состояние — плашки с числами («Все» снимает фильтр состояния); теги и типы в строках', async () => {
    setAuth()
    const w = await mountHub()
    expect(assignmentsApi.mine).toHaveBeenCalledTimes(1)
    // раздел текущего состояния (по умолчанию — «Требует действия»)
    expect(w.find('[data-testid="hub-action"]').exists()).toBe(true)
    const chips = w.findAll('[data-testid^="hub-state-"]')
    expect(chips.map((b) => b.text()))
      .toEqual(['Все оценки · 7', 'Требует действия · 4', 'Ожидают · 2', 'Завершено · 1'])
    expect(w.find('[data-testid="hub-state-action"]').attributes('aria-pressed')).toBe('true')
    expect(w.find('[data-testid="hub-state-all"]').attributes('aria-pressed')).toBe('false')
    const text = w.text()
    for (const h of ['ФИО', 'Специализация · грейд · команда', 'Тип задания', 'Состояние',
                     'Что ждёт / почему', 'Действия']) {
      expect(text).toContain(h)
    }
    // специализация, грейд и команда — одной строкой, пустые части не оставляют разделителей
    const profile = w.findAll('[data-testid="assignments-table"] tbody td:nth-child(2)').map((c) => c.text())
    expect(profile.some((t) => t.includes(' · '))).toBe(true)
    for (const t of profile) expect(t).not.toMatch(/^ · | ·  · | · $/)
    // типы заданий словами (очередь утверждения в этом тесте пуста — её строка
    // «Утверждение сессии» проверяется отдельным тестом ниже)
    expect(text).toContain('Карточка селф-ревью')
    expect(text).toContain('Оценка коллеги · как пир')
    expect(text).toContain('Оценка · soft')
    expect(text).toContain('Backend')       // команда субъекта
    expect(text).toContain('просрочено')
    expect(text).toContain('5 из 9')        // прогресс покрытия (1+4 из 5+4)
    // ровно 5 строк «требует действия» (4 задания + утверждение)
    expect(w.findAll('[data-testid="state-active"]').length).toBe(4)
    expect(text).not.toContain('заблокировано')
  })

  // Т12 «Хаб — по порядку внимания» (lists-attention-first): при одной стадии —
  // самая ранняя работа первой (момент по возрастанию); правее по машине — выше
  it('порядок внимания: при одной стадии — по моменту; правее по машине — выше', async () => {
    setAuth()
    const stageRow = (id: number, over: Record<string, unknown>) => ({
      id, kind: 'competency-manager', kind_title: 'Оценка компетенций подчинённого',
      status: 'notified', due_date: null, overdue: false, blocked_reason: null,
      assignee: { id: 5, name: 'Иванов И.И.' },
      subject: empShort(id, `Сотрудник №${id}`), context: { matrix_kind: 'soft' },
      created_at: '2026-11-01T10:00:00', done_at: null, launch_id: 7,
      progress: { matrices: [] }, ...over,
    })
    ;(assignmentsApi.mine as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      // три задания одной стадии (сессия «в работе»): порядок — по моменту требования
      stageRow(31, { due_date: '2026-12-25', stage: 0, moment: '2026-12-25' }),
      stageRow(32, { stage: 0, moment: '2026-12-18' }), // без срока — по возникновению
      stageRow(33, { due_date: '2026-12-20', stage: 0, moment: '2026-12-20' }),
      // сессия «на утверждении» — стадия праве: выше, хотя момент позже всех
      stageRow(34, { stage: 1, moment: '2027-01-20' }),
    ])
    const w = await mountHub()
    const order = w.find('[data-testid="assignments-table"]').findAll('tbody tr')
      .map((r) => r.text().match(/Сотрудник №\d+/)?.[0]).filter(Boolean)
    expect(order).toEqual(['Сотрудник №34', 'Сотрудник №32', 'Сотрудник №33', 'Сотрудник №31'])
    w.unmount()
  })

  it('«Ожидают»: причина по строке, ссылка к сессии, действий нет; «Завершено» — готово', async () => {
    setAuth()
    const w = await mountHub()
    await pickState(w, 'Ожидают')
    expect(w.find('[data-testid="hub-waiting"]').exists()).toBe(true)
    const rows = w.find('[data-testid="assignments-table"]').findAll('tbody tr')
    expect(rows).toHaveLength(2)
    // у пайра причина — ровно текст бэкенда, без приписок фронта
    const orlov = rows.find((r) => r.text().includes('Орлов'))!
    expect(orlov.find('[data-testid="waiting-reason"]').text()).toBe('селф-ревью не отправлено')
    expect(orlov.find('[data-testid="state-waiting"]').text()).toBe('неактивно')
    // у задания сессии — «моя часть готова» и ссылка к сессии сотрудника
    const kuznetsov = rows.find((r) => r.text().includes('Кузнецов'))!
    expect(kuznetsov.find('[data-testid="waiting-reason"]').text())
      .toContain('моя часть готова · ждём: самооценку, оценку hard')
    expect(kuznetsov.find('[data-testid="waiting-session-link"]').attributes('to'))
      .toBe('/staff/7?session=3')
    // ожидающим действовать нечем
    for (const r of rows) expect(r.findAll('button').length).toBe(0)

    await pickState(w, 'Завершено')
    expect(w.find('[data-testid="hub-done"]').exists()).toBe(true)
    const done = w.find('[data-testid="assignments-table"]').findAll('tbody tr')
    expect(done).toHaveLength(1)
    expect(done[0]!.text()).toContain('Смирнов')
    expect(done[0]!.find('[data-testid="state-done"]').text()).toBe('готово')
    // завершённой строке причина не нужна
    expect(done[0]!.find('[data-testid="waiting-reason"]').exists()).toBe(false)
  })

  it('действие — иконкой с подсказкой и каждому своё; deep link ведёт сразу к разметке нужного типа', async () => {
    setAuth()
    const w = await mountHub()
    // самооценка с прогрессом — «Продолжить», селф-ревью и оценка — свои глаголы
    const self = w.find('[data-testid="act-self"]')
    expect(self.attributes('aria-label')).toBe('Продолжить самооценку')
    expect(self.find('.pi-user').exists()).toBe(true)
    expect(w.find('[data-testid="act-self-review"]').attributes('aria-label')).toBe('Заполнить селф-ревью')
    expect(w.find('[data-testid="act-manager"]').attributes('aria-label')).toBe('Заполнить оценку')
    expect(w.find('[data-testid="act-peer"]').attributes('aria-label')).toBe('Оценить коллегу')

    await w.find('[data-testid="act-manager"]').trigger('click')
    await settle()
    expect(push).toHaveBeenCalledWith({ path: '/staff/6/comp', query: { edit: '1', type: 'soft' } })
    // самооценка — тот же deep link без типа: этап выбирается открытой вкладкой
    await w.find('[data-testid="act-self"]').trigger('click')
    await settle()
    expect(push).toHaveBeenCalledWith({ path: '/staff/5/comp', query: { edit: '1' } })
    // селф-ревью — в свою карточку анкеты того цикла, чьё задание (не первый открытый)
    await w.find('[data-testid="act-self-review"]').trigger('click')
    await settle()
    expect(push).toHaveBeenCalledWith({ path: '/my-review', query: { cycle_id: '3' } })
  })

  it('«маркер 2 при 0 действиях»: возвращённое задание — действие и комментарий; устаревшее — не «моя часть готова»', async () => {
    // (ТЗ 23.11) у Логинова: возвращённая soft-оценка + устаревшее прежнее задание
    const base = mine.find((m) => m.id === 3)!
    const returned = { ...base, id: 11, session_id: 31, session_status: 'open',
      return_comment: 'Уточните оценку по коммуникации',
      context: { matrix_kind: 'soft', assessment_session_id: 31 } }
    const stale = { ...returned, id: 20, status: 'done' as const, return_comment: null,
      side_returned: true, session_waiting: null }
    ;(assignmentsApi.mine as ReturnType<typeof vi.fn>).mockResolvedValueOnce([returned, stale])
    setAuth([], 'line-manager')
    const w = await mountHub()
    // возвращённое — в «Требует действия» с комментарием утверждающего
    expect(w.find('[data-testid="hub-state-action"]').text()).toBe('Требует действия · 1')
    const row = w.find('[data-testid="assignments-table"]').findAll('tbody tr')
      .find((r) => r.text().includes('Сидоров'))!
    expect(row.find('[data-testid="state-active"]').exists()).toBe(true)
    expect(row.find('[data-testid="return-comment"]').text())
      .toContain('Возвращено на доработку: «Уточните оценку по коммуникации»')
    await row.find('[data-testid="act-manager"]').trigger('click')
    await settle()
    expect(push).toHaveBeenCalledWith({ path: '/staff/6/comp', query: { edit: '1', type: 'soft' } })

    // устаревшее (side_returned) — не «моя часть готова»: в «Завершено»
    await pickState(w, 'Завершено')
    const done = w.find('[data-testid="assignments-table"]').findAll('tbody tr')
    expect(done).toHaveLength(1)
    expect(done[0]!.text()).toContain('Сидоров')
    expect(w.text()).not.toContain('моя часть готова')
  })

  it('фильтр «по моим подчинённым» — только субъекты из моей зоны ответственности', async () => {
    setAuth()
    ;(staffApi.listEmployees as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 6 }])
    const w = await mountHub()
    await w.find('input[id="f-sub"]').setValue(true)
    await settle()
    const text = w.text()
    expect(text).toContain('Сидоров')
    expect(text).not.toContain('Петров')
  })

  it('фильтр «Подразделение» — узел вместе с вложенными (строка несёт название команды)', async () => {
    setAuth()
    ;(staffApi.orgUnits as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 1, parent_id: null, name: 'Разработка', kind: 'dept', path: 'Разработка',
      level: 1, employees: 0, employees_total: 2 },
      { id: 2, parent_id: 1, name: 'Backend', kind: 'group', path: 'Разработка / Backend',
      level: 2, employees: 1, employees_total: 1 },
      { id: 3, parent_id: 1, name: 'Android', kind: 'group', path: 'Разработка / Android',
      level: 2, employees: 1, employees_total: 1 },
    ])
    const w = await mountHub()
    const table = () => w.find('[data-testid="assignments-table"]').text()
    expect(table()).toContain('Иванов И.И.')
    const pick = async (id: number) => {
      w.findComponent(OrgUnitTreeSelect).vm.$emit('update:modelValue', id)
      await settle()
    }
    await pick(3) // Android: субъекты заданий — в Backend
    expect(table()).not.toContain('Иванов И.И.')
    await pick(1) // направление: Backend внутри
    expect(table()).toContain('Иванов И.И.')
    ;(staffApi.orgUnits as ReturnType<typeof vi.fn>).mockResolvedValue([]) // мок общий на файл
    w.unmount()
  })

  it('очередь утверждения: «Утвердить» — с подтверждением, «Вернуть на доработку» — стороны с комментарием', async () => {
    setAuth()
    ;(competenciesApi.approvalQueue as ReturnType<typeof vi.fn>).mockResolvedValue([approvalRow])
    const w = await mountHub()
    const row = w.find('[data-testid="assignments-table"]').findAll('tbody tr')
      .find((r) => r.text().includes('Дзюба Владимир'))!
    expect(row.text()).toContain('Утверждение сессии')
    expect(row.text()).toContain('все стороны подтвердили свои оценки')
    await row.find('[data-testid="act-approve"]').trigger('click')
    await settle()
    // подтверждение модалкой с объектом действия («Кого: ФИО»), затем запрос с id сессии
    const question = askSpy.mock.calls[0]![0] as unknown as { header: string; message: string }
    expect(question.header).toContain('Утвердить сессию')
    expect(question.message).toContain('Кого: Дзюба Владимир')
    expect(competenciesApi.approveSession).toHaveBeenCalledWith(31)
    // после действия разделы хаба перечитываются, включая «Требует разбора»
    expect(competenciesApi.reviewQueue).toHaveBeenCalledTimes(2)

    await w.find('[data-testid="act-return"]').trigger('click')
    await settle()
    const dialog = w.find('[data-testid="return-dialog"]')
    expect(dialog.exists()).toBe(true)
    // по умолчанию выбраны обе стороны; возврат уходит по каждой с общим комментарием
    await dialog.find('textarea').setValue('Уточните самооценку')
    await dialog.find('[data-testid="return-confirm"]').trigger('click')
    await settle()
    expect(competenciesApi.returnSessionSide).toHaveBeenCalledWith(31, 'self', null, 'Уточните самооценку')
    expect(competenciesApi.returnSessionSide).toHaveBeenCalledWith(31, 'manager', 'soft', 'Уточните самооценку')
  })

  it('сессия с признаками: метки в строке очереди; подтверждение предупреждает о «Требует разбора»', async () => {
    setAuth()
    ;(competenciesApi.approvalQueue as ReturnType<typeof vi.fn>).mockResolvedValue([
      { ...approvalRow, defaults: 3, forced: true },
      { ...approvalRow, session_id: 32 },
    ])
    const w = await mountHub()
    // метки строки — у утверждающего до нажатия; у строки без признаков их нет
    const marks = w.find('[data-testid="approval-marks-31"]')
    expect(marks.exists()).toBe(true)
    expect(marks.text()).toContain('по норме: 3')
    expect(marks.text()).toContain('закрыта принудительно')
    expect(w.find('[data-testid="approval-marks-32"]').exists()).toBe(false)

    await w.find('[data-testid="act-approve"]').trigger('click')
    await settle()
    const question = askSpy.mock.calls[0]![0] as unknown as { header: string; message: string }
    expect(question.message).toContain('по норме грейда — 3 · сторона закрыта принудительно')
    expect(question.message).toContain('сессия попадёт в «Требует разбора»')
    expect(competenciesApi.approveSession).toHaveBeenCalledWith(31)
  })

  it('«Требует разбора»: строка в «Требует действия»; действие открывает диалог разбора, а не карточку', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'], 'admin')
    // очередь утверждения без строки: ищем строку разбора однозначно
    ;(competenciesApi.approvalQueue as ReturnType<typeof vi.fn>).mockResolvedValueOnce([])
    ;(competenciesApi.reviewQueue as ReturnType<typeof vi.fn>).mockResolvedValueOnce([reviewRow])
    const w = mount(AssessmentsView, {
      global: { stubs: { teleport: true, RouterLink: RouterLinkStub } } })
    await settle()
    const row = w.find('[data-testid="assignments-table"]').findAll('tbody tr')
      .find((r) => r.text().includes('Дзюба Владимир'))!
    // тип и состояние своими словами
    expect(row.text()).toContain('Разбор сессии')
    expect(row.find('[data-testid="state-active"]').text()).toBe('требует разбора')
    expect(row.text()).toContain('сессия #41 · цель: плановый')
    expect(row.text()).toContain('утверждена')
    // признаки разбора — тегами в строке (у разбора своего testid меток нет —
    // это признак строки утверждения)
    expect(row.text()).toContain('по норме грейда: 5')
    expect(row.text()).toContain('закрыта принудительно')
    expect(row.find('[data-testid="approval-marks-41"]').exists()).toBe(false)
    // разбор закрывается из хаба, ссылка на карточку сохранилась
    expect(row.find('[data-testid="waiting-reason"]').text())
      .toContain('Разбор закрывается здесь действием «Разобрать сессию»')
    expect(row.find('[data-testid="waiting-session-link"]').exists()).toBe(true)
    const link = row.find('[data-testid="act-review"]')
    expect(link.attributes('aria-label')).toBe('Разобрать сессию')
    await link.trigger('click')
    await settle()
    // открыт диалог разбора этой сессии; навигации в карточку нет
    const dialog = w.find('[data-testid="session-review-dialog"]')
    expect(dialog.exists()).toBe(true)
    expect(dialog.text()).toContain('Разбор сессии #41 — Дзюба Владимир')
    expect(adminSessionsApi.marks).toHaveBeenCalledWith(41)
    expect(push).not.toHaveBeenCalled()
  })

  it('«Требует разбора» у утверждающего (не администратора): ссылка в карточку, действия разбора нет', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'], 'line-manager')
    ;(competenciesApi.approvalQueue as ReturnType<typeof vi.fn>).mockResolvedValueOnce([])
    ;(competenciesApi.reviewQueue as ReturnType<typeof vi.fn>).mockResolvedValueOnce([reviewRow])
    const w = mount(AssessmentsView, {
      global: { stubs: { teleport: true, RouterLink: RouterLinkStub } } })
    await settle()
    const row = w.find('[data-testid="assignments-table"]').findAll('tbody tr')
      .find((r) => r.text().includes('Дзюба Владимир'))!
    expect(row.text()).toContain('Оценки проверяет и правит администратор')
    expect(row.find('[data-testid="act-review"]').exists()).toBe(false)
    await row.find('[data-testid="act-review-link"]').trigger('click')
    await settle()
    expect(push).toHaveBeenCalledWith('/staff/12?session=41')
    expect(w.find('[data-testid="session-review-dialog"]').exists()).toBe(false)
  })

  it('peer-форма: валидация полноты — клик по отправке без оценок не шлёт запрос', async () => {
    setAuth()
    const w = await mountHub()
    await w.find('[data-testid="act-peer"]').trigger('click')
    await settle()
    expect(assignmentsApi.detail).toHaveBeenCalledWith(5)
    // достижения есть → кнопка активна, но без оценок — только предупреждение, без запроса
    const send = w.findAll('button').find((b) => b.text().includes('Отправить оценку'))!
    expect(send.attributes('disabled')).toBeUndefined()
    await send.trigger('click')
    await settle()
    expect(reviewsApi.submitPeerReview).not.toHaveBeenCalled()
  })

  it('пустые состояния: «Ничего не ждёт» в действии, отдельный текст в других состояниях', async () => {
    setAuth()
    ;(assignmentsApi.mine as ReturnType<typeof vi.fn>).mockResolvedValueOnce([])
    // очереди утверждения и разбора тоже пусты
    ;(competenciesApi.approvalQueue as ReturnType<typeof vi.fn>).mockResolvedValueOnce([])
    ;(competenciesApi.reviewQueue as ReturnType<typeof vi.fn>).mockResolvedValueOnce([])
    const w = await mountHub()
    expect(w.find('[data-testid="empty-queue"]').text())
      .toContain('всё заполнено или переоценка ещё не запускалась')
    await pickState(w, 'Ожидают')
    expect(w.find('[data-testid="empty-filter"]').text()).toContain('Ожидающих заданий нет')
  })

  it('цель и дедлайн сессии — в строке задания сессии; задание без сессии строки цели не имеет', async () => {
    setAuth()
    const w = await mountHub()
    const active = w.find('[data-testid="assignments-table"]')
    // competency-self с сессией: цель и дедлайн под видом задания
    const row = active.findAll('tbody tr').find((r) => r.text().includes('Самооценка компетенций'))!
    const goal = row.find('[data-testid="session-goal"]')
    expect(goal.exists()).toBe(true)
    expect(goal.text()).toContain('цель: задать базу')
    expect(goal.text()).toContain('05.12.2026')
    // задание сессии без session_goal (competency-manager Сидорова) и peer-оценка — строки цели нет
    const sidorov = active.findAll('tbody tr').find((r) => r.text().includes('Сидоров'))!
    expect(sidorov.find('[data-testid="session-goal"]').exists()).toBe(false)
    const peer = active.findAll('tbody tr').find((r) => r.text().includes('Петров'))!
    expect(peer.find('[data-testid="session-goal"]').exists()).toBe(false)
  })

  // ссылка «← К моим заданиям» из блока сессии карточки (change assessments-hub-single-table)
  it('deep link ?employee=N: фильтр сотрудника поставлен и параметр убран из адреса', async () => {
    setAuth()
    routeQuery = { employee: '6' }
    const w = await mountHub()
    expect(push).not.toHaveBeenCalled() // это не переход, а установка фильтра
    const row = w.find('[data-testid="assignments-table"]').findAll('tbody tr')
    expect(row).toHaveLength(1)
    expect(row[0]!.text()).toContain('Сидоров')
    // параметр расходуется — последующие смены адреса фильтр не трогают
    routeQuery = {}
    await settle()
    expect(w.find('[data-testid="assignments-table"]').findAll('tbody tr')).toHaveLength(1)
  })

  // заказчик 16.12: по ссылке сотрудника открываются все его задания во всех
  // состояниях — «ожидающие» не пропадают за фильтром «Требует действия»
  it('deep link ?employee=N открывает состояние «Все оценки»: ожидающие задания сотрудника видны', async () => {
    setAuth()
    routeQuery = { employee: '7' }
    try {
      const w = await mountHub()
      expect(w.find('[data-testid="hub-state-all"]').attributes('aria-pressed')).toBe('true')
      expect(w.find('[data-testid="hub-all"]').exists()).toBe(true)
      const rows = w.find('[data-testid="assignments-table"]').findAll('tbody tr')
      expect(rows.length).toBeGreaterThan(0)
      expect(rows.some((r) => r.find('[data-testid="state-waiting"]').exists())).toBe(true)
    } finally { routeQuery = {} }
  })

  it('«Все оценки»: фильтр состояния снят — поиск и прочие фильтры по всем заданиям; требующие действия — первыми', async () => {
    setAuth()
    const w = await mountHub()
    // по умолчанию завершённого задания в таблице нет
    expect(w.find('[data-testid="assignments-table"]').text()).not.toContain('Смирнов')
    await pickState(w, 'Все оценки')
    expect(w.find('[data-testid="hub-all"]').exists()).toBe(true)
    const rows = w.find('[data-testid="assignments-table"]').findAll('tbody tr')
    expect(rows).toHaveLength(7)
    const rank = ['state-active', 'state-waiting', 'state-done']
    const states = rows.map((r) => r.find('[data-testid^="state-"]').attributes('data-testid') || '')
    // порядок: требующие действия → ожидающие → завершённые
    expect(states).toEqual([...states].sort((a, b) => rank.indexOf(a) - rank.indexOf(b)))
    // поиск — по всему списку, не только по активному состоянию
    await w.find('[data-testid="hub-q"]').setValue('смирнов')
    await settle()
    const found = w.find('[data-testid="assignments-table"]').findAll('tbody tr')
    expect(found).toHaveLength(1)
    expect(found[0]!.text()).toContain('Смирнов')
    expect(found[0]!.find('[data-testid="state-done"]').exists()).toBe(true)
    // повторный клик по нажатой плашке тоже оставляет «Все оценки»
    await pickState(w, 'Все оценки')
    expect(w.find('[data-testid="hub-all"]').exists()).toBe(true)
    // пусто под фильтрами — свой текст для «Все оценки»
    await w.find('[data-testid="hub-q"]').setValue('нет-такого-сотрудника')
    await settle()
    expect(w.find('[data-testid="empty-filter"]').text()).toBe('Оценок с такими фильтрами нет')
  })

  it('колонки с данными сортируются: ФИО, тип задания, состояние; составные — нет', async () => {
    setAuth()
    const w = await mountHub()
    const header = (title: string) =>
      w.findAll('th').find((th) => th.text().trim() === title)!
    const sortable = (title: string) => header(title).classes().some((c) => c.includes('sortable'))
    expect(['ФИО', 'Тип задания', 'Состояние'].map(sortable)).toEqual([true, true, true])
    expect(['Специализация · грейд · команда', 'Что ждёт / почему', 'Действия'].map(sortable))
      .toEqual([false, false, false])
    const names = () => w.find('[data-testid="assignments-table"]').findAll('tbody td:first-child')
      .map((c) => c.text())
    await header('ФИО').trigger('click')
    await settle()
    const asc = names()
    expect(asc).toEqual([...asc].sort((a, b) => a.localeCompare(b, 'ru')))
    await header('ФИО').trigger('click')
    await settle()
    expect(names()).toEqual([...asc].reverse())
  })
})

describe('AssignmentGuide: гайд «Как это работает» (14.1)', () => {
  it('рендерится свёрнутым, раскрывается и перечисляет типы заданий', async () => {
    const w = mount(AssignmentGuide)
    expect(w.find('[data-testid="assignment-guide"]').exists()).toBe(true)
    expect(w.text()).not.toContain('Типы заданий:')
    await w.find('.guide-head').trigger('click')
    const text = w.text()
    for (const t of ['Самооценка', 'Оценка подчинённых', 'Селф-ревью', 'Оценка коллеги']) {
      expect(text).toContain(t)
    }
    expect(text).toContain('скоро')  // ОС — «скоро»
  })
})

describe('NotificationsView: диплинк url (9.1)', () => {
  beforeEach(() => { vi.clearAllMocks(); push.mockClear() })

  it('клик «Открыть» у непрочитанного с url — read-запрос и переход по адресу', async () => {
    setAuth()
    const w = mount(NotificationsView, { global: { stubs: { teleport: true } } })
    await settle()
    // журнал-таблица (notifications-journal-table): действие «Открыть» в колонке
    await w.find('[data-testid="notification-open-1"]').trigger('click')
    await settle()
    expect(notificationsApi.markRead).toHaveBeenCalledWith(1)
    expect(push).toHaveBeenCalledWith('/assessments')
  })
})

describe('CompetenciesTab: единый блок сессии (v4)', () => {
  const perms = { edit_marks: true, is_self: false }
  const grades = [{ label: 'Старший 1', value: 'Старший 1' }]
  /** в моке реестра типов первый — hard: лин. рукль работает с soft → переключить таб */
  async function mountSoft(props: Record<string, unknown> = {}) {
    const w = mount(CompetenciesTab, {
      props: { employeeId: 5, perms, gradeOptions: grades, ...props },
      global: { stubs: { teleport: true } } })
    await settle()
    await w.findAll('button').find((b) => b.text() === 'Софты')!.trigger('click')
    await settle()
    return w
  }

  beforeEach(() => {
    vi.clearAllMocks(); push.mockClear()
    verdict = { self: false, soft: true, hard: false }
    participants = null
    adminSides = {}
    approver = null
    comments = []
    routeQuery = {}
  })

  // запуск → сессия → задания читается и из карточки (assessment-launch-linkage)
  it('сессия, созданная запуском: администратору в блоке сессии ссылка на запуск; без запуска и не-админу её нет', async () => {
    setAuth([], 'admin')
    const w = await mountSoft()
    expect(w.find('[data-testid="session-launch-3"]').exists()).toBe(false)

    const sessionsMock = competenciesApi.assessmentSessions as ReturnType<typeof vi.fn>
    const base = (await competenciesApi.assessmentSessions(5))[0] as Record<string, unknown>
    sessionsMock.mockResolvedValueOnce([{ ...base, launch_id: 7 }])
    const w2 = await mountSoft()
    const link = w2.find('[data-testid="session-launch-3"]')
    expect(link.text()).toContain('запуск #7')
    // карточка запуска — своим адресом, не query (change assessment-launch-linkage)
    expect(link.attributes('to')).toBe('/admin/reassessment/7')

    sessionsMock.mockResolvedValueOnce([{ ...base, launch_id: 7 }])
    setAuth([], 'line-manager')
    const w3 = await mountSoft()
    expect(w3.find('[data-testid="session-launch-3"]').exists()).toBe(false)
  })

  // ссылка «← К моим заданиям»: участнику сессии с заданием — хаб на его заданиях
  it('my_task: ссылка к моим заданиям в хабе; без задания в сессии её нет', async () => {
    const sessionsMock = competenciesApi.assessmentSessions as ReturnType<typeof vi.fn>
    const base = (await competenciesApi.assessmentSessions(5))[0] as Record<string, unknown>
    setAuth([], 'line-manager')
    sessionsMock.mockResolvedValueOnce([{ ...base, my_task: true }])
    const w = await mountSoft()
    const link = w.find('[data-testid="session-my-tasks"]')
    expect(link.text()).toContain('К моим заданиям')
    expect(link.attributes('to')).toBe('/assessments?employee=5')

    sessionsMock.mockResolvedValueOnce([{ ...base }])
    const w2 = await mountSoft()
    expect(w2.find('[data-testid="session-my-tasks"]').exists()).toBe(false)
  })

  it('счётчики «N из M» по этапам; перечня неразмеченных и исполнителей не-админу не показывают', async () => {
    setAuth([], 'line-manager')
    const w = await mountSoft()
    const card = w.find('[data-testid="session-card"]')
    expect(card.text()).toContain('Сессия #3')
    expect(card.text()).toContain('«задать базу»')
    expect(w.find('[data-testid="self-stage-hard"]').text()).toContain('0 из 1')
    expect(w.find('[data-testid="self-stage-hard"]').find('.pi-check-circle').exists()).toBe(false)
    expect(w.find('[data-testid="self-stage-soft"]').text()).toContain('1 из 1')
    expect(w.find('[data-testid="manager-stage-hard"]').text()).toContain('1 из 1')
    expect(w.find('[data-testid="manager-stage-soft"]').text()).toContain('0 из 1')
    // стороны в работе — статуса «Подтверждена» нет; списка неразмеченных в блоке нет
    expect(card.text()).not.toContain('Подтверждена')
    expect(card.text()).not.toContain('не размечено')
    expect(card.text()).not.toContain('H-пункт')
    // исполнители этапов (имена, иконки) — только администратору
    expect(card.text()).not.toContain('Гриценко')
    expect(card.findAll('.sc-mgr').length).toBe(0)
    expect(card.find('[data-testid="role-notice"]').exists()).toBe(false)  // soft — его сторона
  })

  it('клик по счётчику — модальное окно полноты: что отмечено и что нет', async () => {
    setAuth([], 'line-manager')
    const w = await mountSoft()
    await w.find('[data-testid="self-stage-hard"]').trigger('click')
    await settle()
    const dialog = w.find('[data-testid="completeness-dialog"]')
    expect(dialog.exists()).toBe(true)
    expect(dialog.text()).toContain('Самооценка · hard: 0 из 1')
    expect(dialog.find('[data-testid="completeness-missing"]').text()).toContain('H-пункт')
    expect(dialog.find('[data-testid="completeness-done"]').text()).toContain('Пока ничего не отмечено')
    // участникам сессии таблица участников недоступна (атрибутация — администратору)
    expect(dialog.find('[data-testid="participants-table"]').exists()).toBe(false)
  })

  it('админ: исполнители этапов, «Не подтвердили» и атрибуция (кто назначен / кто выполнил)', async () => {
    setAuth([], 'admin')
    verdict = { self: true, soft: true, hard: true }
    // состав стороны — из payload сессии (responsibles), не из текущего реестра
    adminSides = {
      soft: { responsibles: [
          { employee_id: 7, full_name: 'Гриценко Ольга', is_active: true, can_assess: true }],
        acting_employee_id: 7, at_risk: false },
      hard: {},
    }
    participants = [
      { role: 'self', type_code: null, status: 'draft',
        assigned: [{ id: 5, full_name: 'Иванов И.И.' }], confirmed_by: null, proxy_saves: [] },
      { role: 'manager', type_code: 'hard', status: 'submitted',
        assigned: [{ id: 7, full_name: 'Гриценко Ольга' }],
        confirmed_by: 'Самородский Иван', proxy_saves: [{ id: 9, full_name: 'Самородский Иван' }] },
      { role: 'manager', type_code: 'soft', status: 'draft',
        assigned: [{ id: 7, full_name: 'Гриценко Ольга' }], confirmed_by: null, proxy_saves: [] },
    ]
    const w = await mountSoft()
    const card = w.find('[data-testid="session-card"]')
    expect(card.text()).toContain('Гриценко Ольга')
    expect(card.findAll('.sc-mgr').length).toBe(1)  // hard в моке без ответственных
    // статусы сторон в моке — черновики: признак заполненности не подменяет «Подтверждена»
    expect(w.find('[data-testid="manager-confirmed-hard"]').exists()).toBe(false)
    expect(w.find('[data-testid="manager-confirmed-soft"]').exists()).toBe(false)
    const unconfirmed = w.find('[data-testid="unconfirmed-list"]').text()
    expect(unconfirmed).toContain('Иванов И.И. — самооценка')
    expect(unconfirmed).toContain('soft — Гриценко Ольга')
    expect(unconfirmed).not.toContain('hard —')
    await w.find('[data-testid="manager-stage-hard"]').trigger('click')
    await settle()
    const table = w.find('[data-testid="participants-table"]').text()
    expect(table).toContain('внёс не назначенный: Самородский Иван')
    expect(table).toContain('завершил Самородский Иван')
  })

  it('админ: «Не подтвердили» называет только действующего — запасный сторону не подтверждает', async () => {
    setAuth([], 'admin')
    adminSides = {
      soft: { responsibles: [
          { employee_id: 7, full_name: 'Гриценко Ольга', is_active: true, can_assess: true },
          { employee_id: 9, full_name: 'Логинов Пётр', is_active: true, can_assess: true }],
        acting_employee_id: 7, at_risk: false },
      hard: {},
    }
    participants = [
      { role: 'manager', type_code: 'soft', status: 'draft',
        assigned: [{ id: 7, full_name: 'Гриценко Ольга' }, { id: 9, full_name: 'Логинов Пётр' }],
        confirmed_by: null, proxy_saves: [] },
    ]
    const w = await mountSoft()
    const unconfirmed = w.find('[data-testid="unconfirmed-list"]').text()
    expect(unconfirmed).toContain('soft — Гриценко Ольга')
    expect(unconfirmed).not.toContain('Логинов Пётр')
  })

  it('админ: список стороны с ролями «действующий»/«запасной» и пометками состояния', async () => {
    setAuth([], 'admin')
    adminSides = {
      soft: { responsibles: [
          { employee_id: 7, full_name: 'Гриценко Ольга', is_active: true, can_assess: true },
          { employee_id: 12, full_name: 'Смирнов Сергей', is_active: true, can_assess: false }],
        acting_employee_id: 7, at_risk: false },
      hard: { responsibles: [
          { employee_id: 9, full_name: 'Самородский Иван', is_active: false, can_assess: false }],
        acting_employee_id: 9, at_risk: false },
    }
    const w = await mountSoft()
    const soft = w.find('[data-testid="manager-group-soft"]')
    expect(soft.text()).toContain('Гриценко Ольга')
    expect(soft.text()).toContain('действующий')
    expect(soft.text()).toContain('Смирнов Сергей')
    expect(soft.text()).toContain('запасной')
    expect(soft.text()).toContain('нет права разметки')
    const hard = w.find('[data-testid="manager-group-hard"]')
    expect(hard.text()).toContain('Самородский Иван')
    expect(hard.text()).toContain('деактивирован')
    // действие администратора по составу — у открытой сессии
    expect(w.find('[data-testid="session-responsibles-btn"]').exists()).toBe(true)
  })

  it('админ: «Ответственные…» открывает модалку состава сессии; после правки карточка перечитана', async () => {
    setAuth([], 'admin')
    const w = await mountSoft()
    expect(w.find('[data-testid="responsibles-dialog"]').exists()).toBe(false)
    await w.find('[data-testid="session-responsibles-btn"]').trigger('click')
    await settle()
    expect(adminSessionsApi.responsibles).toHaveBeenCalledWith(3)
    const dialog = w.find('[data-testid="responsibles-dialog"]')
    expect(dialog.exists()).toBe(true)
    expect(dialog.text()).toContain('Гриценко Ольга')
    w.unmount()

    // changed → сессия и история перечитываются
    const sessionsMock = competenciesApi.assessmentSessions as ReturnType<typeof vi.fn>
    const w2 = await mountSoft()
    await w2.find('[data-testid="session-responsibles-btn"]').trigger('click')
    await settle()
    sessionsMock.mockClear()
    w2.findComponent(SessionResponsiblesDialog).vm.$emit('changed')
    await settle()
    expect(sessionsMock).toHaveBeenCalled()
  })

  it('не-админу: ни имён ответственных, ни действий администратора', async () => {
    setAuth([], 'line-manager')
    // даже если payload случайно принёс состав — фронт имена не рисует
    adminSides = {
      soft: { responsibles: [
          { employee_id: 7, full_name: 'Гриценко Ольга', is_active: true, can_assess: true }],
        acting_employee_id: 7, at_risk: false },
      hard: {},
    }
    const w = await mountSoft()
    const card = w.find('[data-testid="session-card"]')
    expect(card.text()).not.toContain('Гриценко Ольга')
    expect(w.find('[data-testid="session-responsibles-btn"]').exists()).toBe(false)
    expect(w.find('[data-testid="replace-responsible-btn"]').exists()).toBe(false)
    w.unmount()
    // а админ те же данные видит
    setAuth([], 'admin')
    const w2 = await mountSoft()
    expect(w2.find('[data-testid="session-card"]').text()).toContain('Гриценко Ольга')
  })

  it('кнопки — только исполнителю стороны (вердикт бэка); уведомление о роли — внутри блока', async () => {
    // CTO держит право разметки, но бек подтверждать стороны ему не разрешает:
    // кнопок нет (ошибки 403 не возникает), пояснение — в блоке сессии
    setAuth([], 'cto')
    verdict = { self: false, soft: false, hard: false }
    const w = await mountSoft()
    expect(w.find('[data-testid="open-mark-form-btn"]').exists()).toBe(false)
    expect(w.find('[data-testid="confirm-side-btn"]').exists()).toBe(false)
    const notice = w.find('[data-testid="session-card"] [data-testid="role-notice"]')
    expect(notice.exists()).toBe(true)
    expect(notice.text()).toContain('разметка soft — не ваша роль')
  })

  it('запасной (роль подходит, но он не действующий): кнопок нет, пояснение называет причину — ведёт действующий', async () => {
    // регрессия live 11.12: пояснение выводилось из роли и писало запасному
    // «не ваша роль»; причина — только вердикт бэка (confirm_block)
    setAuth([], 'line-manager')
    verdict = { self: false, soft: false, hard: false }
    adminSides = { soft: { confirm_block: 'not_acting' }, hard: {} }
    const w = await mountSoft()
    adminSides = {}
    expect(w.find('[data-testid="open-mark-form-btn"]').exists()).toBe(false)
    expect(w.find('[data-testid="confirm-side-btn"]').exists()).toBe(false)
    const notice = w.find('[data-testid="session-card"] [data-testid="role-notice"]')
    expect(notice.exists()).toBe(true)
    expect(notice.text()).toContain('оценку soft ведёт действующий ответственный')
    expect(notice.text()).not.toContain('не ваша роль')
  })

  it('оцениваемый с правом разметки вносит самооценку, а не оценку самого себя', async () => {
    // регрессия одноролевой модели: тимлид на своей карточке работал с manager-стороной
    setAuth([], 'line-manager')
    verdict = { self: true, soft: true, hard: false }
    // матрица без истории — предзаполнение уровнем грейда сотрудника
    const w = mount(CompetenciesTab, { props: { employeeId: 5, gradeOptions: grades, grade: 'Старший 1',
      perms: { edit_marks: true, is_self: true } }, global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="open-mark-form-btn"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="mark-form"]').text()).toContain('самооценка')
    await w.findAll('button').find((b) => b.text().includes('Сохранить черновик'))!.trigger('click')
    await settle()
    expect(competenciesApi.createMark).toHaveBeenCalledWith(
      expect.objectContaining({ assessor_kind: 'self', session_id: 3 }))
  })

  it('«Завершить» неполной стороны — предупреждение с этапами и пунктами, запрос не уходит', async () => {
    setAuth([], 'line-manager')
    const w = await mountSoft()
    await w.find('[data-testid="confirm-side-btn"]').trigger('click')
    await settle()
    expect(competenciesApi.confirmSessionSide).not.toHaveBeenCalled()
    const warn = toastAdd.mock.calls.map((c) => c[0]).find((t) => t.severity === 'warn')!
    expect(warn.summary).toContain('Нельзя завершить, пока не размечены')
    expect(warn.detail).toContain('soft: покрыто 0 из 1 — S-пункт')
    expect(w.find('[data-testid="completeness-dialog"]').exists()).toBe(true)
  })

  /** подменить мок сессии и вернуть исходную реализацию (утечка mockResolvedValue
   *  между тестами ломает последующие тесты — восстановление в finally) */
  async function withSession(patch: (base: any) => any, run: () => Promise<void>) {
    const sessionsMock = competenciesApi.assessmentSessions as ReturnType<typeof vi.fn>
    const baseImpl = sessionsMock.getMockImplementation() as unknown as () => Promise<any[]>
    const base = (await baseImpl())[0]
    sessionsMock.mockResolvedValue([patch(base)])
    try { await run() } finally { sessionsMock.mockImplementation(baseImpl) }
  }
  /** полная soft-сторона + мой комментарий к ней: «Завершить» проходит обе проверки */
  const fullSoftWith = (extra: Record<string, unknown> = {}) => (base: any) => ({
    ...base, ...extra,
    completeness: { ...base.completeness,
      manager: { ...base.completeness.manager,
        soft: { covered: 1, total: 1, stages: [{ type_code: 'soft', covered: 1, total: 1,
                                                done: [{ name: 'S-пункт', level: 'Старший 1' }], missing: [] }] } } } })
  const mySoftComment = (text: string) => ({
    role: 'manager', type_code: 'soft', author_user_id: 1, author_name: null, comment: text })

  it('«Завершить» полной стороны с комментарием — подтверждение (запрос с id сессии и стороной)', async () => {
    setAuth([], 'line-manager')
    // полнота и комментарий берутся со свежим payload перед запросом (после
    // «Сохранить черновик» данные в блоке могли ещё не обновиться)
    await withSession(fullSoftWith({ comments: [mySoftComment('Софты в норме')] }), async () => {
      const w = await mountSoft()
      await w.find('[data-testid="confirm-side-btn"]').trigger('click')
      await settle()
      expect(competenciesApi.confirmSessionSide).toHaveBeenCalledWith(3, 'manager', 'soft')
    })
  })

  it('«Завершить» полной стороны без комментария — предлагает заполнить, запрос не уходит', async () => {
    setAuth([], 'line-manager')
    await withSession(fullSoftWith(), async () => {
      const w = await mountSoft()
      expect(w.find('[data-testid="mark-form"]').exists()).toBe(false)
      await w.find('[data-testid="confirm-side-btn"]').trigger('click')
      await settle()
      expect(competenciesApi.confirmSessionSide).not.toHaveBeenCalled()
      const warn = toastAdd.mock.calls.map((c) => c[0]).find((t) => t.severity === 'warn')!
      expect(warn.summary).toContain('Нужен комментарий к этапу')
      expect(warn.detail).toContain('soft')
      // форма открыта на этапе без комментария, поле — в форме
      const form = w.find('[data-testid="mark-form"]')
      expect(form.exists()).toBe(true)
      expect(form.find('[data-testid="side-comment"]').exists()).toBe(true)
    })
  })

  it('поле «Комментарий»: обязательное, лимит 500, счётчик; уходит с черновиком по (сессия, сторона, тип)', async () => {
    setAuth([], 'line-manager')
    const w = await mountSoft()
    await w.find('[data-testid="open-mark-form-btn"]').trigger('click')
    await settle()
    const field = w.find('[data-testid="side-comment"]')
    expect(field.exists()).toBe(true)
    expect(field.attributes('maxlength')).toBe('500')
    expect(w.find('[data-testid="mark-form"]').text()).toContain('Комментарий к этапу')
    expect(w.find('[data-testid="side-comment-counter"]').text()).toBe('0 / 500')
    const typed = 'Софты на уровне: коммуникация и ответственность'
    await field.setValue(typed)
    expect(w.find('[data-testid="side-comment-counter"]').text()).toBe(`${typed.length} / 500`)
    await w.findAll('button').find((b) => b.text().includes('Сохранить черновик'))!.trigger('click')
    await settle()
    expect(competenciesApi.saveSideComment).toHaveBeenCalledWith(3, 'manager', 'soft', typed)
    expect(toastAdd.mock.calls.map((c) => c[0]).some((t) => String(t.summary).includes('комментарий'))).toBe(true)
  })

  it('сохранённый комментарий показан при повторном открытии формы; без правок повторно не шлётся', async () => {
    setAuth([], 'line-manager')
    const savedText = 'Ранее сохранённый комментарий'
    comments = [mySoftComment(savedText)]
    const w = await mountSoft()
    await w.find('[data-testid="open-mark-form-btn"]').trigger('click')
    await settle()
    const field = w.find('[data-testid="side-comment"]')
    expect((field.element as HTMLTextAreaElement).value).toBe(savedText)
    expect(w.find('[data-testid="side-comment-counter"]').text()).toBe(`${savedText.length} / 500`)
    await w.findAll('button').find((b) => b.text().includes('Сохранить черновик'))!.trigger('click')
    await settle()
    expect(competenciesApi.saveSideComment).not.toHaveBeenCalled()
  })

  it('«Завершить» с несохранённым комментарием в форме — комментарий уходит первым, затем подтверждение', async () => {
    setAuth([], 'line-manager')
    let saved = ''
    const sessionsMock = competenciesApi.assessmentSessions as ReturnType<typeof vi.fn>
    const baseImpl = sessionsMock.getMockImplementation() as unknown as () => Promise<any[]>
    const patch = fullSoftWith()
    // сессия отвечает сохранённым комментарием — как после PUT на бэке
    sessionsMock.mockImplementation(async () => {
      const base = (await baseImpl())[0]
      return [patch({ ...base, comments: saved ? [mySoftComment(saved)] : [] })]
    })
    try {
      const w = await mountSoft()
      await w.find('[data-testid="open-mark-form-btn"]').trigger('click')
      await settle()
      await w.find('[data-testid="side-comment"]').setValue('Пишу перед завершением')
      ;(competenciesApi.saveSideComment as ReturnType<typeof vi.fn>).mockImplementationOnce(
        async (...args: unknown[]) => { saved = String(args[3]); return { id: 3 } as never })
      await w.find('[data-testid="confirm-side-btn"]').trigger('click')
      await settle()
      const calls = (competenciesApi.saveSideComment as ReturnType<typeof vi.fn>).mock.calls
      expect(calls[calls.length - 1]).toEqual([3, 'manager', 'soft', 'Пишу перед завершением'])
      expect(competenciesApi.confirmSessionSide).toHaveBeenCalledWith(3, 'manager', 'soft')
    } finally { sessionsMock.mockImplementation(baseImpl) }
  })

  it('утверждающий показан в блоке: имя из payload; null — «администратор»', async () => {
    approver = { id: 9, full_name: 'Самородский Иван' }
    setAuth([], 'line-manager')
    const w = await mountSoft()
    expect(w.find('[data-testid="session-approver"]').text()).toContain('Самородский Иван')
    w.unmount()
    approver = null
    const w2 = await mountSoft()
    expect(w2.find('[data-testid="session-approver"]').text()).toContain('администратор')
  })

  it('этап с деактивированным исполнителем — тег «под угрозой срыва» с названием типа', async () => {
    setAuth([], 'line-manager')
    await withSession((b) => ({ ...b, needs_replacement_types: ['soft'] }), async () => {
      const w = await mountSoft()
      const tag = w.find('[data-testid="session-at-risk"]')
      expect(tag.exists()).toBe(true)
      // названия типов через реестр, без персональных данных
      expect(tag.text()).toContain('под угрозой срыва: замените ответственного — Софты')
      // замена — действие администратора: не-админу кнопки нет
      expect(w.find('[data-testid="replace-responsible-btn"]').exists()).toBe(false)
    })
  })

  it('угроза у админа: кнопка «Заменить…» открывает модалку ответственных', async () => {
    setAuth([], 'admin')
    await withSession((b) => ({ ...b, needs_replacement_types: ['soft'] }), async () => {
      const w = await mountSoft()
      await w.find('[data-testid="replace-responsible-btn"]').trigger('click')
      await settle()
      expect(adminSessionsApi.responsibles).toHaveBeenCalledWith(3)
      expect(w.find('[data-testid="responsibles-dialog"]').exists()).toBe(true)
    })
  })

  it('исполнители активны (поле пусто или отсутствует) — тега угрозы нет', async () => {
    setAuth([], 'line-manager')
    const w = await mountSoft()
    expect(w.find('[data-testid="session-at-risk"]').exists()).toBe(false)
    await withSession((b) => ({ ...b, needs_replacement_types: [] }), async () => {
      const w2 = await mountSoft()
      expect(w2.find('[data-testid="session-at-risk"]').exists()).toBe(false)
    })
  })

  it('комментарии этапа — в окне полноты: свой «Мой комментарий», чужой — по имени автора', async () => {
    setAuth([], 'line-manager')
    comments = [mySoftComment('От меня'),
                { ...mySoftComment('От второго'), author_user_id: 7, author_name: 'Гриценко Ольга' }]
    const w = await mountSoft()
    await w.find('[data-testid="manager-stage-soft"]').trigger('click')
    await settle()
    // оба комментария стороны видны; свой опознаётся по author_user_id
    const list = w.find('[data-testid="stage-comments"]')
    expect(list.text()).toContain('Мой комментарий: От меня')
    expect(list.text()).toContain('Гриценко Ольга: От второго')
    expect(list.text()).not.toContain('Мой комментарий: От второго')
    // чужой этап без комментариев — блока нет
    w.unmount()
    comments = []
    const w2 = await mountSoft()
    await w2.find('[data-testid="self-stage-hard"]').trigger('click')
    await settle()
    expect(w2.find('[data-testid="stage-comments"]').exists()).toBe(false)
  })

  it('deep link: ?type выбирает вкладку этапа, ?edit=1 открывает форму разметки моей стороны', async () => {
    setAuth([], 'line-manager')  // моя сторона — soft (вердикт бэка)
    routeQuery = { type: 'soft', edit: '1' }
    const w = mount(CompetenciesTab, {
      props: { employeeId: 5, perms, gradeOptions: grades }, global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('[data-testid="mark-form"]').exists()).toBe(true)      // форма открыта сразу
    expect(w.find('[data-testid="mark-form"]').text()).toContain('Софты') // этап — soft, не первый в реестре
    w.unmount()
    // ?edit при чужой стороне форму не открывает: кнопка «Продолжить» и так не показывается
    routeQuery = { type: 'hard', edit: '1' }
    const w2 = mount(CompetenciesTab, {
      props: { employeeId: 5, perms, gradeOptions: grades }, global: { stubs: { teleport: true } } })
    await settle()
    expect(w2.find('[data-testid="mark-form"]').exists()).toBe(false)
    expect(w2.find('[data-testid="open-mark-form-btn"]').exists()).toBe(false)
  })

  it('табы типов: повторный клик по активному не сбрасывает выбор и график', async () => {
    setAuth([], 'line-manager')
    const w = mount(CompetenciesTab, { props: { employeeId: 5, perms, gradeOptions: grades } })
    await settle()
    // ECharts в jsdom холст не поднимает — график здесь = контейнер радара без «пустого» текста
    const radarDrawn = () => w.find('.comp-radar').exists()
      && !w.find('.comp-radar').text().includes('Разметок по этому типу пока нет')
    expect(radarDrawn()).toBe(true)
    await w.findAll('button').find((b) => b.text() === 'Харды')!.trigger('click')
    await settle()
    expect(w.find('[data-testid="schema-version-badge"]').exists()).toBe(true)
    expect(radarDrawn()).toBe(true)
  })

  /** сессия «на утверждении»: подменяем статус в первом ответе (setup читает его один раз) */
  async function mockPendingSession() {
    const sessionsMock = competenciesApi.assessmentSessions as ReturnType<typeof vi.fn>
    const base = (await (sessionsMock.getMockImplementation() as any)())[0]
    sessionsMock.mockResolvedValueOnce([{ ...base, status: 'pending_approval' }])
  }

  it('утверждение: админ видит кнопки и без задания утверждения (сессия без утверждающего)', async () => {
    await mockPendingSession()
    setAuth([], 'admin')
    const w = mount(CompetenciesTab, { props: { employeeId: 5, perms, gradeOptions: grades } })
    await settle()
    expect(w.find('[data-testid="session-status-tag"]').text()).toContain('на утверждении')
    expect(w.find('[data-testid="confirm-side-btn"]').exists()).toBe(false)  // стороны заморожены
    expect(w.find('[data-testid="return-side-btn"]').text()).toContain('Вернуть на доработку')
    await w.find('[data-testid="approve-session-btn"]').trigger('click')
    await settle()
    expect(competenciesApi.approveSession).toHaveBeenCalledWith(3)
  })

  it('утверждение: не-админ без задания утверждения кнопок не видит', async () => {
    await mockPendingSession()
    setAuth()
    const w = mount(CompetenciesTab, { props: { employeeId: 5, perms, gradeOptions: grades } })
    await settle()
    expect(w.find('[data-testid="session-status-tag"]').text()).toContain('на утверждении')
    expect(w.find('[data-testid="approve-session-btn"]').exists()).toBe(false)
    expect(w.find('[data-testid="return-side-btn"]').exists()).toBe(false)
  })

  it('селектор версий постоянен: одна версия — неактивен (v3)', async () => {
    setAuth()
    const w = mount(CompetenciesTab, { props: { employeeId: 5, perms, gradeOptions: grades } })
    await settle()
    const sel = w.find('[data-testid="version-select"]')
    expect(sel.exists()).toBe(true)  // блок не исчезает при единственной версии
    expect(sel.classes()).toContain('p-disabled')
  })

  it('удаление сессии — с причиной (Ф6): confirm режима → окно причины → DELETE с reason', async () => {
    setAuth(['ROLE_D_COMPETENCY_SESSION'])
    const w = mount(CompetenciesTab, { props: { employeeId: 5, perms, gradeOptions: grades } })
    await settle()
    // действие — Button-иконкой в «Действиях» (строка кнопкой не является)
    const icon = w.find('[data-testid="session-delete"]')
    await icon.trigger('click')
    await settle()
    // useAppConfirm в спеке замокан (возвращает 'soft') → окно причины → soft-удаление
    const dialog = w.findAllComponents({ name: 'ReasonDialog' })
      .find((d) => (d.props('dictCode') as string) === 'session-delete-reason')!
    expect(dialog).toBeTruthy()
    await dialog.vm.$emit('confirm', { reason: 'Сессия создана по ошибке', comment: '' })
    await settle()
    expect(competenciesApi.deleteSession).toHaveBeenCalledWith(
      3, false, 'Сессия создана по ошибке', '')
  })

  it('форма разметки — внутри блока сессии; дата не выбирается; маркеры заполненности', async () => {
    setAuth([], 'line-manager')
    const w = await mountSoft()
    expect(w.find('[data-testid="confirm-side-btn"]').text()).toContain('Завершить')
    expect(w.find('[data-testid="mark-form"]').exists()).toBe(false)  // свёрнута до «Продолжить»
    await w.find('[data-testid="open-mark-form-btn"]').trigger('click')
    await settle()
    // форма — внутри блока сессии (над графиком), не отдельной карточкой внизу
    expect(w.find('[data-testid="session-card"] [data-testid="mark-form"]').exists()).toBe(true)
    expect(w.find('input[type="date"]').exists()).toBe(false)
    expect(w.find('[data-testid="mark-form"]').text()).toContain('Сохранить черновик')
    // маркер заполненности: пункт сохранён в сессии менеджером
    expect(w.find('[data-testid="mark-saved-1"]').classes()).toContain('pi-check-circle')
    // повторный «Продолжить» сворачивает форму
    await w.find('[data-testid="open-mark-form-btn"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="mark-form"]').exists()).toBe(false)
  })

  it('запуск ассесмента — модалка выбора цели; подтверждение шлёт выбранную цель', async () => {
    setAuth()
    const w = mount(CompetenciesTab, { props: { employeeId: 5, perms, gradeOptions: grades,
                                                 empName: 'Иванов И.И.' } })
    await settle()
    expect(w.find('[data-testid="start-assessment-btn"]').exists()).toBe(false) // есть открытая
    // отдельный компонент без открытой сессии: once — только на ответ при монтировании
    // (mockResolvedValue пережил бы mockImplementation и утёк бы в следующие тесты)
    const sessionsMock = competenciesApi.assessmentSessions as ReturnType<typeof vi.fn>
    sessionsMock.mockResolvedValueOnce([{ id: 99, goal: 'x', status: 'closed', deadline: '2026-12-01',
      matrix_ids: [], items_count: 0, self_marks: 0, manager_marks: 0, closed_at: null,
      sides: [], approver_user_id: null }])
    const w2 = mount(CompetenciesTab, { props: { employeeId: 7, perms, gradeOptions: grades,
                                                 empName: 'Сидоров С.С.' },
                                         global: { stubs: { teleport: true } } })
    await settle()
    await w2.find('[data-testid="start-assessment-btn"]').trigger('click')
    await settle()
    const dialog = w2.find('[data-testid="start-assessment-dialog"]')
    expect(dialog.exists()).toBe(true)
    expect(dialog.text()).toContain('Кого')
    expect(dialog.text()).toContain('Сидоров С.С.')  // объект действия — ФИО, не id
    expect(dialog.text()).toContain('Дедлайн: 90 дней')  // подсказка по цели-умолчанию
    // утверждающий: по умолчанию первый кандидат правила бэка, видно кто и почему
    expect(dialog.find('[data-testid="start-approver-select"]').exists()).toBe(true)
    expect(dialog.find('[data-testid="start-approver-hint"]').text())
      .toContain('Самородский Иван — ваш вышестоящий руководитель')
    // confirm шлёт дефолтную цель и утверждающего по умолчанию (выбор опции — e2e)
    ;(competenciesApi.createSession as ReturnType<typeof vi.fn>).mockClear()
    await w2.find('[data-testid="start-confirm-btn"]').trigger('click')
    await settle()
    expect(competenciesApi.createSession).toHaveBeenCalledWith(
      7, 'regular', expect.any(String), expect.objectContaining({ approverUserId: 9 }))
  })

  /** компонент без открытой сессии и открытый диалог запуска: once — только на
   *  ответ при монтировании (mockResolvedValue утекал бы в следующие тесты) */
  async function openLaunchDialog(employeeId: number, empName: string) {
    ;(competenciesApi.assessmentSessions as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { id: 99, goal: 'x', status: 'closed', deadline: '2026-12-01', matrix_ids: [], items_count: 0,
        self_marks: 0, manager_marks: 0, closed_at: null, sides: [], approver_user_id: null }])
    const w = mount(CompetenciesTab, { props: { employeeId, perms, gradeOptions: grades, empName },
                                       global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="start-assessment-btn"]').trigger('click')
    await settle()
    return w
  }

  it('выбор утверждающего при запуске: назначенный кандидатом уходит в запрос', async () => {
    setAuth([], 'line-manager')
    ;(competenciesApi.createSession as ReturnType<typeof vi.fn>).mockClear()
    const w = await openLaunchDialog(7, 'Сидоров С.С.')
    // выбор другого кандидата — эмит PrimeVue Select (как в assignments-admin.spec)
    const sel = w.findAllComponents(Select)
      .find((c) => c.attributes('data-testid') === 'start-approver-select')!
    sel.vm.$emit('update:modelValue', 22)
    await settle()
    await w.find('[data-testid="start-confirm-btn"]').trigger('click')
    await settle()
    expect(competenciesApi.createSession).toHaveBeenCalledWith(
      7, 'regular', expect.any(String), expect.objectContaining({ approverUserId: 22 }))
  })

  it('цепочка руководителей пуста — утверждает администратор, выбора нет', async () => {
    setAuth([], 'admin')
    ;(competenciesApi.launchInfo as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      { block: null, default_user_id: null, candidates: [] })
    ;(competenciesApi.createSession as ReturnType<typeof vi.fn>).mockClear()
    const w = await openLaunchDialog(7, 'Сидоров С.С.')
    const dialog = w.find('[data-testid="start-assessment-dialog"]')
    expect(dialog.find('[data-testid="start-approver-select"]').exists()).toBe(false)
    expect(dialog.find('[data-testid="start-approver-admin"]').text()).toContain('администратор')
    await w.find('[data-testid="start-confirm-btn"]').trigger('click')
    await settle()
    // утверждающий не задан — его определит правило бэка (здесь — администратор)
    expect(competenciesApi.createSession).toHaveBeenCalledWith(
      7, 'regular', expect.any(String), expect.objectContaining({ approverUserId: null }))
  })

  const MIN_PERIOD = {
    kind: 'min_period', message: 'минимальный период между запусками — 90 дн (предыдущая запущена 2026-11-01)' }
  const launchBtn = (w: ReturnType<typeof mount>) => w.find('[data-testid="start-confirm-btn"]')

  it('запуск заблокирован мин-периодом: причина видна сразу, руководителю кнопка недоступна', async () => {
    setAuth([], 'line-manager')
    ;(competenciesApi.launchInfo as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      { block: MIN_PERIOD, default_user_id: null, candidates: [] })
    ;(competenciesApi.createSession as ReturnType<typeof vi.fn>).mockClear()
    const w = await openLaunchDialog(7, 'Сидоров С.С.')
    expect(w.find('[data-testid="start-block-reason"]').text()).toContain('минимальный период между запусками — 90 дн')
    expect(launchBtn(w).attributes('disabled')).toBeDefined()
    expect(w.find('[data-testid="start-reason"]').exists()).toBe(false)  // причина — только админу
    await launchBtn(w).trigger('click')
    await settle()
    expect(competenciesApi.createSession).not.toHaveBeenCalled()  // без запроса-тоста «после клика»
  })

  it('админ обходит мин-период с введённой причиной исключения — она уходит в запрос', async () => {
    setAuth([], 'admin')
    ;(competenciesApi.launchInfo as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      { block: MIN_PERIOD, default_user_id: null, candidates: [] })
    ;(competenciesApi.createSession as ReturnType<typeof vi.fn>).mockClear()
    const w = await openLaunchDialog(7, 'Сидоров С.С.')
    expect(w.find('[data-testid="start-reason"]').exists()).toBe(true)
    expect(launchBtn(w).attributes('disabled')).toBeDefined()  // без причины — нельзя
    await w.find('[data-testid="start-reason"]').setValue('  Срочный переезд в новый грейд  ')
    expect(launchBtn(w).attributes('disabled')).toBeUndefined()
    await launchBtn(w).trigger('click')
    await settle()
    expect(competenciesApi.createSession).toHaveBeenCalledWith(
      7, 'regular', 'Срочный переезд в новый грейд', expect.objectContaining({ approverUserId: null }))
  })

  it('некому оценивать: запуск закрыт и админу — назначайте ответственных в реестре', async () => {
    setAuth([], 'admin')
    ;(competenciesApi.launchInfo as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      { block: { kind: 'no_executors', message: 'нет назначенного ответственного по типу: hard' },
        default_user_id: null, candidates: [] })
    const w = await openLaunchDialog(7, 'Сидоров С.С.')
    expect(w.find('[data-testid="start-block-reason"]').text()).toContain('нет назначенного ответственного')
    expect(launchBtn(w).attributes('disabled')).toBeDefined()
  })

  it('конфликт 409: админ выбирает «Оповестить о хвосте» — повторный запрос с notify, успех без запуска', async () => {
    setAuth([], 'admin')
    const createSession = competenciesApi.createSession as ReturnType<typeof vi.fn>
    createSession.mockClear()
    const { ApiError } = await import('../src/api/errors')
    createSession.mockRejectedValueOnce(new ApiError(
      'открытая сессия уже есть — id 31; администратор может приложить conflict_resolution',
      { status: 409, url: '/competencies/assessment-sessions' }))
    askSpy.mockResolvedValueOnce('notify')
    const w = await openLaunchDialog(7, 'Сидоров С.С.')
    ;(competenciesApi.createSession as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ id: 31, launched: false, notified: 2 })
    await launchBtn(w).trigger('click')
    await settle()
    expect(askSpy.mock.calls[0]![0]).toMatchObject({ header: 'Открытая сессия уже есть' })
    expect(createSession.mock.calls[1]).toEqual([
      7, 'regular', '', { approverUserId: 9, conflictResolution: 'notify' }])
    // «оповещено» — выполненное действие: успех, диалог закрыт, ошибкой не считается
    const toasts = toastAdd.mock.calls.map((c) => c[0])
    expect(toasts.some((t) => t.severity === 'success' && String(t.summary).includes('оповещены'))).toBe(true)
    expect(toasts.some((t) => t.severity === 'error')).toBe(false)
    expect(w.find('[data-testid="start-assessment-dialog"]').exists()).toBe(false)
    askSpy.mockImplementation(async () => 'ok')
  })

  it('конфликт 409 «на утверждении»: напоминает утверждающему — повторный запрос с notify, без запуска', async () => {
    setAuth([], 'admin')
    const createSession = competenciesApi.createSession as ReturnType<typeof vi.fn>
    createSession.mockClear()
    const { ApiError } = await import('../src/api/errors')
    createSession.mockRejectedValueOnce(new ApiError(
      'сессия на утверждении уже есть — id 31; администратор может приложить conflict_resolution',
      { status: 409, url: '/competencies/assessment-sessions' }))
    askSpy.mockResolvedValueOnce('notify')
    const w = await openLaunchDialog(7, 'Сидоров С.С.')
    ;(competenciesApi.createSession as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ id: 31, launched: false, notified: 1, status: 'pending_approval' })
    await launchBtn(w).trigger('click')
    await settle()
    const ask = askSpy.mock.calls[0]![0]
    // диалог называет состояние и объясняет оба решения: кому уйдёт напоминание,
    // что закроется без утверждения
    expect(ask).toMatchObject({ header: 'Сессия на утверждении уже есть' })
    expect(JSON.stringify(ask)).toContain('Напомнить утверждающему')
    expect(JSON.stringify(ask)).toContain('без утверждения')
    expect(createSession.mock.calls[1]).toEqual([
      7, 'regular', '', { approverUserId: 9, conflictResolution: 'notify' }])
    const toasts = toastAdd.mock.calls.map((c) => c[0])
    expect(toasts.some((t) => t.severity === 'success'
      && String(t.summary).includes('Утверждающий оповещён')
      && String(t.detail).includes('на утверждении'))).toBe(true)
    expect(toasts.some((t) => t.severity === 'error')).toBe(false)
    askSpy.mockImplementation(async () => 'ok')
  })

  it('предзаполнение: пустая история → уровень грейда сотрудника (норма грейда)', async () => {
    setAuth()
    verdict = { self: false, soft: true, hard: true }
    // матрица без разметок (self/manager null) — дефолт из props.grade
    ;(competenciesApi.matrix as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { type_code: 'hard', specialty: 'backend', item_id: 1, item: 'Пункт A', category: '',
        descriptions: {}, self: null, manager: null },
    ])
    const w = mount(CompetenciesTab, { props: { employeeId: 5, perms, gradeOptions: grades,
                                                 grade: 'Старший 1' } })
    await settle()
    await w.find('[data-testid="open-mark-form-btn"]').trigger('click')
    await settle()
    // текущий уровень виден рядом с пунктом; select предзаполнен грейдом
    expect(w.find('[data-testid="mark-current-level"]').text()).toBe('—')
    const sel = w.find('.mark-select')
    expect(sel.text()).toContain('Старший 1')
  })

  it('смена вкладки типа: строки прежнего типа не показываются и не сохраняются, пока не пришла матрица выбранного', async () => {
    setAuth()
    verdict = { self: false, soft: true, hard: true }
    // матрица каждого типа — свои пункты (в e2e под нагрузкой под «Софтами» уходил
    // повторный черновик hard-пунктов)
    const matrix = competenciesApi.matrix as ReturnType<typeof vi.fn>
    const rowsOf = (type: string) => [
      { type_code: type, specialty: 'backend', item_id: type === 'hard' ? 1 : 2,
        item: `Пункт ${type}`, category: '', descriptions: {}, self: null, manager: null },
    ]
    matrix.mockImplementation(async (_id: number, type: string) => rowsOf(type))
    try {
      const w = mount(CompetenciesTab, { props: { employeeId: 5, perms, gradeOptions: grades,
                                                   grade: 'Старший 1' },
                                         global: { stubs: { teleport: true } } })
      await settle()
      await w.find('[data-testid="open-mark-form-btn"]').trigger('click')
      await settle()
      expect(w.find('.mark-row').text()).toContain('Пункт hard')
      const saveBtn = () => w.findAll('button').find((b) => b.text() === 'Сохранить черновик')!
      expect(saveBtn().attributes('disabled')).toBeUndefined()
      // матрица soft идёт медленно: в форме — загрузка, а не строки hard под вкладкой «Софты»
      let release!: (rows: unknown[]) => void
      matrix.mockImplementationOnce(() => new Promise((r) => { release = r }))
      await w.findAll('button').find((b) => b.text() === 'Софты')!.trigger('click')
      await settle()
      expect(w.find('[data-testid="marks-loading"]').exists()).toBe(true)
      expect(w.find('.mark-row').exists()).toBe(false)
      expect(saveBtn().attributes('disabled')).toBeDefined()
      release(rowsOf('soft'))
      await settle()
      expect(w.find('[data-testid="marks-loading"]').exists()).toBe(false)
      expect(w.find('.mark-row').text()).toContain('Пункт soft')
      expect(saveBtn().attributes('disabled')).toBeUndefined()
    } finally {
      matrix.mockImplementation(async () => [
        { type_code: 'soft', specialty: 'backend', item_id: 1, item: 'Пункт A', category: '',
          descriptions: {}, self: null, manager: null },
      ])
    }
  })
})

describe('Раздел «Схемы переходов»: страница цикла (14.2, ред. 3; право — ред. 4; та же тулза — ред. 6)', () => {
  it('по умолчанию график — у цикла тот же график, что у остальных машин; значки — у переходов за гейтом и с заданиями, попап — состояние гейта', async () => {
    // схема цикла — только управляющим циклами (D26): права на смену стадий достаточно
    setAuth(['ROLE_U_CYCLE_STAGE'])
    routeParams = { section: 'state-machines', id: 'review_cycle' }
    try {
      const w = mount(StateMachinesSection, { global: { stubs: { teleport: true } } })
      await settle()
      // график по умолчанию (заказчик 17.12); цикл — та же тулза, что и остальные машины
      // (заказчик 18.12); таблица — за переключателем
      expect(w.find('[data-testid="sm-diagram"]').exists()).toBe(true)
      expect(w.find('[data-testid="sm-node-preparation"]').exists()).toBe(true)
      expect(w.find('[data-testid="sm-matrix"]').exists()).toBe(false)
      // значки в плашке линии: задания — янтарная галочка, гейт — замок (серый — выключен)
      const badge = (kind: string, name: string) =>
        w.find(`[data-testid="sm-badge-${kind}-${name}"]`)
      expect(badge('assignments', 'start').exists()).toBe(true)
      expect(badge('gate', 'start').attributes('data-on')).toBe('false')
      expect(badge('gate', 'cancel').attributes('data-on')).toBe('true')
      // без гейта и заданий — без значков
      expect(badge('assignments', 'cancel').exists()).toBe(false)
      expect(badge('gate', 'create').exists()).toBe(false)
      // легенда над графиком: значки с подписями словами
      const legend = (name: string) => w.find(`[data-testid="sm-legend-${name}"]`)
      expect(legend('gate-on').text()).toContain('Гейт включён — переход заблокирован, пока условие не выполнено')
      expect(legend('gate-off').text()).toContain('Гейт выключен — условие не проверяется')
      expect(legend('assignments').text()).toContain('Переход создаёт задания')
      // значок открывает попап перехода — с состоянием гейта
      await badge('gate', 'start').trigger('click')
      await settle()
      expect(w.find('[data-testid="sm-pop-start"]').text()).toContain('Гейт «ачивки у всех»')
      expect(w.find('[data-testid="sm-pop-start"]').text()).toContain('выключен: условие не проверяется')
    } finally {
      routeParams = { id: '5' }
    }
  })

  it('без права создавать циклы или переключать стадии машина цикла не открывается даже по прямой ссылке', async () => {
    setAuth()
    routeParams = { section: 'state-machines', id: 'review_cycle' }
    try {
      const w = mount(StateMachinesSection, { global: { stubs: { teleport: true } } })
      await settle()
      expect(w.find('[data-testid="sm-type-review_cycle"]').exists()).toBe(false)
      expect(w.find('[data-testid="sm-node-preparation"]').exists()).toBe(false)
    } finally {
      routeParams = { id: '5' }
    }
  })
})
