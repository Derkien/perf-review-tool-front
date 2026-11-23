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
    session_id: 3, session_status: 'open',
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
const toastAdd = vi.fn()
const askSpy = vi.fn(async (_question: unknown) => 'ok')
const approvalRow = {
  session_id: 31, goal: 'baseline', deadline: '2026-12-23',
  employee: { id: 12, name: 'Дзюба Владимир', grade: 'Основной 1',
              functional_group: 'android', org_unit: 'Android' },
  sides: [{ role: 'self', type_code: null, status: 'submitted' },
          { role: 'manager', type_code: 'soft', status: 'submitted' }],
  participants: null,
}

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
          { role: 'self', type_code: null, status: 'draft', can_confirm: verdict.self },
          { role: 'manager', type_code: 'soft', status: 'draft', can_confirm: verdict.soft,
            assigned_employee_ids: [7] },
          { role: 'manager', type_code: 'hard', status: 'draft', can_confirm: verdict.hard },
        ], approver_user_id: null,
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
        managers: { soft: [{ id: 7, full_name: 'Гриценко Ольга' }], hard: [] },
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
    approvalQueue: vi.fn(async () => []),
    sessionXlsx: vi.fn(async () => new Blob()),
    xlsxCompare: vi.fn(async () => new Blob()),
  },
  reassessmentApi: {
    forceClose: vi.fn(async () => ({ system_marks: 5, assessed_on: '2026-11-10',
                                     closed_assignments: [2] })),
    preview: vi.fn(), launch: vi.fn(), launches: vi.fn(async () => []), cancelLaunch: vi.fn(),
  },
  staffApi: { card: vi.fn(async () => ({ full_name: 'Иванов И.И.', grade: 'Старший 1' })),
    listEmployees: vi.fn(async () => []) },
  trackAction: vi.fn(),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))
const push = vi.fn()
vi.mock('vue-router', () => ({
  useRouter: () => ({ push }),
  useRoute: () => ({ path: '/assessments' }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask: askSpy }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import AssessmentsView from '../src/views/AssessmentsView.vue'
import AssignmentGuide from '../src/components/AssignmentGuide.vue'
import NotificationsView from '../src/views/NotificationsView.vue'
import CompetenciesTab from '../src/components/CompetenciesTab.vue'
import WorkflowSchema from '../src/components/WorkflowSchema.vue'
import { assignmentsApi, notificationsApi, reviewsApi, competenciesApi,
  reassessmentApi, staffApi } from '../src/api/endpoints'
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

describe('AssessmentsView: хаб «Оценки» (v4: единый список с состояниями)', () => {
  beforeEach(() => { vi.clearAllMocks(); push.mockClear() })
  const mountHub = async () => {
    const w = mount(AssessmentsView, { global: { stubs: { teleport: true } } })
    await settle()
    return w
  }

  it('тип задания и состояние — отдельные колонки; состояния «заблокировано» нет', async () => {
    setAuth()
    const w = await mountHub()
    expect(assignmentsApi.mine).toHaveBeenCalledTimes(1)
    const text = w.text()
    for (const h of ['ФИО', 'Специализация', 'Грейд', 'Команда', 'Тип задания', 'Состояние', 'Действие']) {
      expect(text).toContain(h)
    }
    expect(text).toContain('Карточка селф-ревью')
    expect(text).toContain('Оценка коллеги · как пир')
    expect(text).toContain('Оценка · soft')
    expect(text).toContain('Backend')       // команда субъекта
    expect(text).toContain('просрочено')
    // 4 задания требуют действия; 1 ждёт условия (неактивно, с причиной); 1 — «моя
    // часть готова, сессия в работе»: остаётся на виду неактивной строкой
    expect(w.findAll('[data-testid="state-active"]').length).toBe(4)
    expect(w.findAll('[data-testid="state-inactive"]').length).toBe(1)
    expect(w.findAll('[data-testid="state-waiting"]').length).toBe(1)
    expect(w.find('[data-testid="state-reason"]').text()).toContain('селф-ревью не отправлено')
    expect(text).not.toContain('заблокировано')
    expect(text).toContain('5 из 9')        // прогресс покрытия (1+4 из 5+4)
    expect(text).toContain('Кузнецов')      // моя часть готова · сессия в работе
    expect(w.findAll('tbody tr').find((r) => r.text().includes('Кузнецов'))!.find('button').exists()).toBe(false)
    expect(text).not.toContain('Смирнов')   // сессия утверждена — только в «Решённых»
    expect(w.find('[data-testid="approval-block"]').exists()).toBe(false)
    expect(w.find('[data-testid="empty-queue"]').exists()).toBe(false)
  })

  it('действие — только активному заданию; неактивное без действий и приглушено', async () => {
    setAuth()
    const w = await mountHub()
    expect(w.findAll('button[aria-label="Заполнить"]').length).toBe(3)  // self-review + self + manager
    expect(w.findAll('button[aria-label="Оценить"]').length).toBe(1)    // активная пайр-оценка
    await w.findAll('button[aria-label="Заполнить"]')[2].trigger('click')  // оценка Сидорова
    expect(push).toHaveBeenCalledWith('/staff/6/comp')  // сразу к блоку сессии
    const waiting = w.findAll('tbody tr').find((r) => r.text().includes('Орлов'))!
    expect(waiting.classes()).toContain('row-inactive')
    expect(waiting.find('button').exists()).toBe(false)
  })

  it('«Решённые»: готово с положением сессии — моя часть выполнена, сессия ещё в работе', async () => {
    setAuth()
    const w = await mountHub()
    await w.findAll('button').find((b) => b.text() === 'Решённые')!.trigger('click')
    await settle()
    const text = w.text()
    expect(text).toContain('Кузнецов')
    expect(text).toContain('Смирнов')       // полностью завершённые — здесь
    expect(w.findAll('[data-testid="state-done"]').length).toBe(1)  // Смирнов: сессия утверждена
    expect(text).toContain('моя часть готова · сессия в работе')
    expect(text).toContain('сессия утверждена')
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

  it('очередь утверждения: «Утвердить» — с подтверждением, «Вернуть на доработку» — стороны с комментарием', async () => {
    setAuth()
    ;(competenciesApi.approvalQueue as ReturnType<typeof vi.fn>).mockResolvedValue([approvalRow])
    const w = await mountHub()
    expect(w.find('[data-testid="approval-table"]').text()).toContain('Дзюба Владимир')
    await w.find('button[aria-label="Утвердить сессию #31"]').trigger('click')
    await settle()
    // подтверждение модалкой с объектом действия («Кого: ФИО»), затем запрос с id сессии
    const question = askSpy.mock.calls[0]![0] as unknown as { header: string; message: string }
    expect(question.header).toContain('Утвердить сессию')
    expect(question.message).toContain('Кого: Дзюба Владимир')
    expect(competenciesApi.approveSession).toHaveBeenCalledWith(31)

    await w.find('button[aria-label="Вернуть на доработку сессию #31"]').trigger('click')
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

  it('peer-форма: валидация полноты — клик по отправке без оценок не шлёт запрос', async () => {
    setAuth()
    const w = await mountHub()
    await w.find('button[aria-label="Оценить"]').trigger('click')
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
    const w = await mountHub()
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
  })

  it('счётчики «N из M» по этапам; перечня неразмеченных и исполнителей не-админу не показывают', async () => {
    setAuth([], 'line-manager')
    const w = await mountSoft()
    const card = w.find('[data-testid="session-card"]')
    expect(card.text()).toContain('Session #3')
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
    expect(card.findAll('.sc-mgr').length).toBe(1)  // hard в моке без назначенных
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

  it('«Завершить» полной стороны — подтверждение (запрос с id сессии и стороной)', async () => {
    setAuth([], 'line-manager')
    // полная soft-сторона — на каждый ответ: «Завершить» перечитывает полноту
    // со свежим payload перед запросом (после «Сохранить черновик» данные в блоке
    // могли ещё не обновиться — ложное «нельзя завершить»)
    const sessionsMock = competenciesApi.assessmentSessions as ReturnType<typeof vi.fn>
    const baseImpl = sessionsMock.getMockImplementation() as unknown as () => Promise<any[]>
    const base = (await baseImpl())[0]
    sessionsMock.mockResolvedValue([{ ...base, completeness: { ...base.completeness,
      manager: { ...base.completeness.manager,
        soft: { covered: 1, total: 1, stages: [{ type_code: 'soft', covered: 1, total: 1,
                                                  done: [{ name: 'S-пункт', level: 'Старший 1' }], missing: [] }] } } } }])
    const w = await mountSoft()
    await w.find('[data-testid="confirm-side-btn"]').trigger('click')
    await settle()
    expect(competenciesApi.confirmSessionSide).toHaveBeenCalledWith(3, 'manager', 'soft')
    sessionsMock.mockImplementation(baseImpl)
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

  it('удаление сессии: confirm → DELETE с id сессии (v2)', async () => {
    setAuth(['ROLE_D_COMPETENCY_SESSION'])
    const w = mount(CompetenciesTab, { props: { employeeId: 5, perms, gradeOptions: grades } })
    await settle()
    const icon = w.find('.pi-trash.act')
    await icon.trigger('click')
    await settle()
    // useAppConfirm в спеке замокан (возвращает 'soft') — уходит soft-удаление по id
    expect(competenciesApi.deleteSession).toHaveBeenCalledWith(3, false)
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
    // confirm шлёт дефолтную цель (выбор опции — реальный браузер, e2e)
    ;(competenciesApi.createSession as ReturnType<typeof vi.fn>).mockClear()
    await w2.find('[data-testid="start-confirm-btn"]').trigger('click')
    await settle()
    expect(competenciesApi.createSession).toHaveBeenCalledWith(
      7, 'regular', expect.any(String))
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
