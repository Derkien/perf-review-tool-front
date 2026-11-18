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
      { type_code: 'soft', date: '2026-10-01', assessor_kind: 'manager', assessor: 'Рук',
        marks: 20, user_marks: 15, system_marks: 5, matrix_id: 9, version: 2, is_current: true },
    ]),
    matrixItems: vi.fn(async () => Array.from({ length: 20 }, (_, i) => ({ id: i + 1 }))),
    // change 3 v2: активная сессия со сторонами-анкетами
    assessmentSessions: vi.fn(async () => [
      { id: 3, goal: 'baseline', status: 'open', deadline: '2026-12-01',
        matrix_ids: [9], items_count: 1, self_marks: 0, manager_marks: 0, closed_at: null,
        sides: [
          { role: 'self', type_code: null, status: 'draft' },
          { role: 'manager', type_code: 'soft', status: 'draft' },
          { role: 'manager', type_code: 'hard', status: 'draft' },
        ], approver_user_id: null },
    ]),
    createSession: vi.fn(async () => (
      { id: 4, goal: 'baseline', deadline: '2027-01-01', matrix_ids: [9], bypass_reason: null })),
    sessionDetail: vi.fn(async () => [
      { item_id: 1, item: 'Пункт A', category: '', descriptions: {},
        assessor_kind: 'manager', level: 'Старший 1', weight: 6, is_default: true },
    ]),
    createMark: vi.fn(async () => ({ ok: true })),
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

function setAuth(perms: string[] = []) {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = {
    id: 1, email: 'ivanov@x.ru', full_name: 'Иванов И.И.', role: 'employee', roles: ['employee'],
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

  it('счётчик полноты сессии и бейдж «N системой» из API-ответа (9.9)', async () => {
    setAuth()
    const w = mount(CompetenciesTab, { props: { employeeId: 5, perms, gradeOptions: grades } })
    await settle()
    expect(w.find('[data-testid="session-completeness"]').text()).toBe('20/20')
    expect(w.find('[data-testid="norm-grade-tag"]').text()).toBe('по норме грейда')
  })

  it('принудительное закрытие: кнопка у незакрытой сессии, уходит с телом (9.10)', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(CompetenciesTab, { props: { employeeId: 5, perms, gradeOptions: grades } })
    await settle()
    // сессия 20/20 пунктов версии — «закрытая», кнопки нет; делаем незакрытую
    ;(competenciesApi.sessions as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { type_code: 'soft', date: '2026-10-01', assessor_kind: 'manager', assessor: 'Рук',
        marks: 3, user_marks: 3, system_marks: 0, matrix_id: 9, version: 2, is_current: true },
    ])
    await w.vm.$forceUpdate()
    // перезагрузка через смену типа
    await w.findAllComponents({ name: 'SelectButton' })[0].vm.$emit('update:modelValue', 'soft')
    await settle()
    const btn = w.find('[data-testid="session-force-close"]')
    expect(btn.exists()).toBe(true)
    await btn.trigger('click')
    await settle()
    expect(reassessmentApi.forceClose).toHaveBeenCalledWith({
      employee_id: 5, matrix_id: 9, assessor_kind: 'manager' })
  })

  it('форма разметки — черновик сессии без выбора даты (v2, фидбек 18.11)', async () => {
    setAuth()
    const w = mount(CompetenciesTab, { props: { employeeId: 5, perms, gradeOptions: grades } })
    await settle()
    // панель активной сессии со сторонами
    expect(w.find('[data-testid="session-panel"]').exists()).toBe(true)
    // кнопка гейтится draft-стороной активной сессии
    const openBtn = w.find('[data-testid="open-mark-form-btn"]')
    expect(openBtn.exists()).toBe(true)
    await openBtn.trigger('click')
    await settle()
    // дата не выбирается — отметки относятся к сессии
    expect(w.find('input[type="date"]').exists()).toBe(false)
    expect(w.text()).toContain('черновик')
    expect(w.text()).toContain('Сохранить черновик')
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
