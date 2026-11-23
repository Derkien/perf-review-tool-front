import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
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
    assignee: { id: 5, name: 'Иванов И.И.' },
    subject: empShort(7, 'Кузнецов К.К.'), context: { matrix_kind: 'soft' },
    created_at: '2026-11-01T10:00:00', done_at: '2026-11-03T10:00:00', launch_id: 7,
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

vi.mock('../src/api/endpoints', () => ({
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
    workflowSchema: vi.fn(async () => ({
      places: [{ name: 'preparation', label: 'Подготовка', description: '' }],
      transitions: [
        { name: 'start_self_review', from: ['preparation'], to: 'self-review',
          label: 'старт ревью', permission: 'p', description: 'd', gate: null,
          gate_label: null, gate_enabled: null,
          assignments: 'карточка селф-ревью + переоценка компетенций' },
        { name: 'start_leader_assessment', from: ['peer-review'], to: 'leader-assessment',
          label: 'предоценки', permission: 'p', description: 'd2', gate: null,
          gate_label: null, gate_enabled: null, assignments: null },
      ],
    })),
  },
  notificationsApi: {
    mine: vi.fn(async () => ({
      total: 2,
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
          { role: 'self', type_code: null, status: 'draft' },
          { role: 'manager', type_code: 'soft', status: 'draft' },
          { role: 'manager', type_code: 'hard', status: 'draft' },
        ], approver_user_id: null,
        completeness: {
          self: { covered: 1, total: 2, stages: [
            { type_code: 'hard', covered: 0, total: 1, missing: ['H-пункт'] },
            { type_code: 'soft', covered: 1, total: 1, missing: [] },
          ] },
          manager: {
            hard: { covered: 1, total: 1, stages: [{ type_code: 'hard', covered: 1, total: 1, missing: [] }] },
            soft: { covered: 0, total: 1, stages: [{ type_code: 'soft', covered: 0, total: 1, missing: ['S-пункт'] }] },
          },
        },
        managers: { soft: [{ id: 7, full_name: 'Гриценко Ольга' }], hard: [] },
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
    sessionXlsx: vi.fn(async () => new Blob()),
    xlsxCompare: vi.fn(async () => new Blob()),
  },
  reassessmentApi: {
    forceClose: vi.fn(async () => ({ system_marks: 5, assessed_on: '2026-11-10',
                                     closed_assignments: [2] })),
    preview: vi.fn(), launch: vi.fn(), launches: vi.fn(async () => []), cancelLaunch: vi.fn(),
  },
  staffApi: { card: vi.fn(async () => ({ full_name: 'Иванов И.И.', grade: 'Старший 1' })) },
  trackAction: vi.fn(),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))
const push = vi.fn()
vi.mock('vue-router', () => ({
  useRouter: () => ({ push }),
  useRoute: () => ({ path: '/assessments' }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null },
                          ask: vi.fn(async () => 'ok') }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import AssessmentsView from '../src/views/AssessmentsView.vue'
import AssignmentGuide from '../src/components/AssignmentGuide.vue'
import NotificationsView from '../src/views/NotificationsView.vue'
import CompetenciesTab from '../src/components/CompetenciesTab.vue'
import WorkflowSchema from '../src/components/WorkflowSchema.vue'
import { assignmentsApi, notificationsApi, reviewsApi, competenciesApi,
  reassessmentApi } from '../src/api/endpoints'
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

describe('AssessmentsView: хаб «Оценки» (8.2–8.5)', () => {
  beforeEach(() => { vi.clearAllMocks(); push.mockClear() })

  it('таблица заданий: одна загрузка mine, колонки, бейджи просрочки/блокировки, прогресс', async () => {
    setAuth()
    const w = mount(AssessmentsView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(assignmentsApi.mine).toHaveBeenCalledTimes(1)
    const text = w.text()
    // колонки классической таблицы
    for (const h of ['ФИО', 'Специализация', 'Грейд', 'Команда', 'Тип задания', 'Действие']) {
      expect(text).toContain(h)
    }
    expect(text).toContain('Карточка селф-ревью')
    expect(text).toContain('Оценка коллеги · как пир')
    expect(text).toContain('Оценка компетенций подчинённого · soft')
    expect(text).toContain('Backend')       // команда субъекта
    expect(text).toContain('просрочено')    // бейдж overdue
    expect(text).toContain('заблокировано') // peer до отправки селф-ревью
    expect(text).toContain('5/9')           // прогресс покрытия из API (1+4 из 5+4)
    // выполненное скрыто до фильтра «история»
    expect(text).not.toContain('Кузнецов')
    expect(w.find('[data-testid="empty-queue"]').exists()).toBe(false)
  })

  it('действие-иконка ведёт на карточку объекта; заблокированное не кликается', async () => {
    setAuth()
    const w = mount(AssessmentsView, { global: { stubs: { teleport: true } } })
    await settle()
    const fills = w.findAll('button[aria-label="Заполнить"]')
    expect(fills.length).toBe(3)  // self-review + competency-self + manager — открытые
    await fills[2].trigger('click')  // manager-строка Сидорова → карточка объекта
    expect(push).toHaveBeenCalledWith('/staff/6')
    const locked = w.find('button[aria-label="Заблокировано"]')
    expect(locked.exists()).toBe(true)
    expect(locked.attributes('disabled')).toBeDefined()
  })

  it('peer-форма: валидация полноты — клик по отправке без оценок не шлёт запрос', async () => {
    setAuth()
    const w = mount(AssessmentsView, { global: { stubs: { teleport: true } } })
    await settle()
    const btn = w.find('button[aria-label="Оценить"]')
    await btn!.trigger('click')
    await settle()
    expect(assignmentsApi.detail).toHaveBeenCalledWith(5)
    // достижения есть → кнопка активна, но без оценок — только предупреждение, без запроса
    const send = w.findAll('button').find((b) => b.text().includes('Отправить оценку'))!
    expect(send.attributes('disabled')).toBeUndefined()
    await send.trigger('click')
    await settle()
    expect(reviewsApi.submitPeerReview).not.toHaveBeenCalled()
  })

  it('пустая очередь: поясняющее пустое состояние', async () => {
    setAuth()
    ;(assignmentsApi.mine as ReturnType<typeof vi.fn>).mockResolvedValueOnce([])
    const w = mount(AssessmentsView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('[data-testid="empty-queue"]').text())
      .toContain('всё заполнено или переоценка ещё не запускалась')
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

  it('клик по непрочитанному с url — read-запрос и переход по адресу', async () => {
    setAuth()
    const w = mount(NotificationsView, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('.item').trigger('click')
    await settle()
    expect(notificationsApi.markRead).toHaveBeenCalledWith(1)
    expect(push).toHaveBeenCalledWith('/assessments')
  })
})

describe('CompetenciesTab: свежесть и системные значения (9.8–9.10)', () => {
  const perms = { edit_marks: true, is_self: false }
  const grades = [{ label: 'Старший 1', value: 'Старший 1' }]

  beforeEach(() => { vi.clearAllMocks(); push.mockClear() })

  it('плашка сессии: этапы self/manager с полнотой и галочками (v3)', async () => {
    setAuth()
    const w = mount(CompetenciesTab, { props: { employeeId: 5, perms, gradeOptions: grades } })
    await settle()
    const card = w.find('[data-testid="session-card"]')
    expect(card.exists()).toBe(true)
    expect(card.text()).toContain('Session #3')
    expect(card.text()).toContain('«задать базу»')
    // самооценка раздельно по этапам: hard не полон, soft полон (галочка)
    const selfHard = w.find('[data-testid="self-stage-hard"]')
    expect(selfHard.text()).toContain('0/1')
    expect(selfHard.find('.pi-check-circle').exists()).toBe(false)
    const selfSoft = w.find('[data-testid="self-stage-soft"]')
    expect(selfSoft.text()).toContain('1/1')
    expect(selfSoft.find('.pi-check-circle').exists()).toBe(true)
    // менеджер: hard полон, soft нет; у этапа виден оценивающий
    expect(w.find('[data-testid="manager-stage-hard"]').text()).toContain('1/1')
    const mgrSoft = w.find('[data-testid="manager-stage-soft"]')
    expect(mgrSoft.find('.pi-check-circle').exists()).toBe(false)
    expect(mgrSoft.text()).toContain('Гриценко Ольга')
    // общие счётчики «Полнота (self / manager)» больше не показываем (v3)
    expect(w.text()).not.toContain('Полнота (self / manager)')
  })

  /** сессия «на утверждении»: подменяем статус в первом ответе (setup читает его один раз) */
  async function mockPendingSession() {
    const sessionsMock = competenciesApi.assessmentSessions as ReturnType<typeof vi.fn>
    const baseImpl = sessionsMock.getMockImplementation() as unknown as () => Promise<any[]>
    const base = (await baseImpl())[0]
    sessionsMock.mockResolvedValueOnce([{ ...base, status: 'pending_approval' }])
  }

  it('утверждение: админ видит кнопки и без задания утверждения (сессия без утверждающего)', async () => {
    // регрессия: сессии сида/запуска админом не имеют утверждающего → задание не
    // создаётся → сессия висла «на утверждении», кнопок в UI не было
    await mockPendingSession()
    setAuth([], 'admin')
    const w = mount(CompetenciesTab, { props: { employeeId: 5, perms, gradeOptions: grades } })
    await settle()
    expect(w.find('[data-testid="session-status-tag"]').text()).toContain('на утверждении')
    expect(w.find('[data-testid="confirm-side-btn"]').exists()).toBe(false)  // стороны заморожены
    expect(w.find('[data-testid="return-side-btn"]').exists()).toBe(true)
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

  it('удаление сессии: confirm → DELETE с id сессии (v2)', async () => {
    setAuth(['ROLE_D_COMPETENCY_SESSION'])
    const w = mount(CompetenciesTab, { props: { employeeId: 5, perms, gradeOptions: grades } })
    await settle()
    const icon = w.find('.pi-trash.act')
    expect(icon.exists()).toBe(true)
    await icon.trigger('click')
    await settle()
    // useAppConfirm в спеке замокан (возвращает 'soft') — уходит soft-удаление по id
    expect(competenciesApi.deleteSession).toHaveBeenCalledWith(3, false)
  })

  it('форма разметки — черновик сессии без выбора даты (v2/v3)', async () => {
    setAuth()
    const w = mount(CompetenciesTab, { props: { employeeId: 5, perms, gradeOptions: grades } })
    await settle()
    // единая плашка сессии с кнопками управления
    expect(w.find('[data-testid="session-card"]').exists()).toBe(true)
    expect(w.find('[data-testid="confirm-side-btn"]').text()).toContain('Завершить')
    // кнопка гейтится draft-стороной активной сессии («Продолжить»)
    const openBtn = w.find('[data-testid="open-mark-form-btn"]')
    expect(openBtn.exists()).toBe(true)
    expect(openBtn.text()).toContain('Продолжить')
    await openBtn.trigger('click')
    await settle()
    // дата не выбирается — отметки относятся к сессии
    expect(w.find('input[type="date"]').exists()).toBe(false)
    expect(w.text()).toContain('черновик')
    expect(w.text()).toContain('Сохранить черновик')
    // маркер заполненности: пункт сохранён в сессии менеджером (v3)
    expect(w.find('[data-testid="mark-saved-1"]').classes()).toContain('pi-check-circle')
  })

  it('запуск ассесмента — модалка выбора цели; подтверждение шлёт выбранную цель', async () => {
    setAuth()
    const w = mount(CompetenciesTab, { props: { employeeId: 5, perms, gradeOptions: grades,
                                                 empName: 'Иванов И.И.' } })
    await settle()
    expect(w.find('[data-testid="start-assessment-btn"]').exists()).toBe(false) // есть открытая
    // отдельный компонент без открытой сессии (mockResolvedValue: once съест
    // первый mount того же теста; в конце возвращаем базовый мок)
    const sessionsMock = competenciesApi.assessmentSessions as ReturnType<typeof vi.fn>
    const baseSessions = sessionsMock.getMockImplementation()
    sessionsMock.mockResolvedValue([{ id: 99, goal: 'x', status: 'closed', deadline: '2026-12-01',
      matrix_ids: [], items_count: 0, self_marks: 0, manager_marks: 0, closed_at: null,
      sides: [], approver_user_id: null }])
    const w2 = mount(CompetenciesTab, { props: { employeeId: 7, perms, gradeOptions: grades,
                                                 empName: 'Сидоров С.С.' },
                                         global: { stubs: { teleport: true } } })
    await settle()
    sessionsMock.mockImplementation(baseSessions!)
    await w2.find('[data-testid="start-assessment-btn"]').trigger('click')
    await settle()
    const dialog = w2.find('[data-testid="start-assessment-dialog"]')
    expect(dialog.exists()).toBe(true)
    expect(dialog.text()).toContain('Кого')
    expect(dialog.text()).toContain('Сидоров С.С.')  // объект действия — ФИО, не id
    expect(dialog.text()).toContain('Дедлайн: 90 дней')  // подсказка по цели-умолчанию
    // confirm шлёт дефолтную цель (выбор опции — реальный браузер, e2e)
    ;(competenciesApi.createSession as ReturnType<typeof vi.fn>).mockClear()
    await w2.find('[data-testid="start-confirm-btn"]').trigger('click')
    await settle()
    expect(competenciesApi.createSession).toHaveBeenCalledWith(
      7, 'regular', expect.any(String))
  })

  it('предзаполнение: пустая история → уровень грейда сотрудника (норма грейда)', async () => {
    setAuth()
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
})

describe('WorkflowSchema: значок заданий перехода (14.2)', () => {
  it('значок только у переходов с assignments; переход без поля — как раньше', async () => {
    setAuth()
    const w = mount(WorkflowSchema, { global: { stubs: { teleport: true } } })
    await settle()
    expect(reviewsApi.workflowSchema).toHaveBeenCalled()
    const badges = w.findAll('[data-testid="wf-assignment-badge"]')
    expect(badges.length).toBe(1)  // только start_self_review
    // значок открывает info с строкой заданий
    await badges[0].trigger('click')
    await settle()
    expect(w.find('[data-testid="wf-assignment-line"]').text())
      .toContain('Создаёт задания: карточка селф-ревью + переоценка компетенций')
  })
})
