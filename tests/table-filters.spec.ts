import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount, config } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import Select from 'primevue/select'
import { createPinia, setActivePinia } from 'pinia'

// Поток R1-T (ретро 20.12): таблицы без блока фильтров — по матрице
// docs/standards/02-TABLES «Колонка = фильтр + сортировка»: перечислимое — выбор
// значений, текст — поиск. Каждый тест: фильтр сузил строки, сняли — вернулись.
// Мокается только API-слой и тосты; компоненты монтируются на пропсах.

const { push, replace, route, toastAdd, confirmAsk } = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  route: { params: { id: '5', matrixId: 31 } as Record<string, unknown>, query: {} as Record<string, unknown>, path: '/x' },
  toastAdd: vi.fn(),
  confirmAsk: vi.fn(async (): Promise<string | null> => 'ok'),
}))

vi.mock('vue-router', () => ({
  useRouter: () => ({ push, replace }),
  useRoute: () => route,
  RouterLink: { template: '<a><slot /></a>' },
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('../src/composables/useAppConfirm', () => ({ useAppConfirm: () => ({ ask: confirmAsk }) }))

// --- данные (фабрики: тесты перемешиваются) ---

const SKIPPED_ROWS = () => [
  { employee_id: 1, name: 'Дзюба Владимир', org_unit: 'Backend', grade: 'A', block: null, parts: [] },
  { employee_id: 2, name: 'Бэкендов Борис', org_unit: 'Frontend', grade: 'B', block: null, parts: [] },
] as never[]

const TASKS = () => [
  { id: 10, role: 'self', type_code: null, type_name: null, assignee_employee_id: 5,
    assignee_name: 'Дзюба В.В.', status: 'done', filled: 3, total: 9 },
  { id: 11, role: 'manager', type_code: 'hard', type_name: 'Харды', assignee_employee_id: 7,
    assignee_name: 'Гриценко Ольга', status: 'pending', filled: 2, total: 9 },
  { id: 12, role: 'approval', type_code: null, type_name: null, assignee_employee_id: null,
    assignee_name: null, status: 'pending', filled: null, total: null },
] as never[]

const SM_MACHINE = () => ({
  name: 'session', places: [
    { name: 'draft', label: 'Черновик', description: '' },
    { name: 'open', label: 'Открыта', description: '' },
  ],
  transitions: [
    { name: 'start', label: 'Начать сессию', from: ['draft'], to: 'open', birth_places: [],
      roles: [], conditions: [], effects: [] },
    { name: 'create', label: 'Создать сессию', from: [], to: 'draft', birth_places: ['draft'],
      roles: [], conditions: [], effects: [] },
  ],
}) as never

const EFF_CARD = () => ({
  id: 1,
  efficiency: [
    { month: '2025-10', value: 4.1, params: { speed: 4.0, quality: 4.2 } },
    { month: '2025-11', value: 4.6, params: { speed: 4.5, quality: 4.7 } },
  ],
  traffic: [
    { month: '2025-10', value: 5.5 },
    { month: '2025-11', value: 3.0 },
  ],
})

const PAY_HISTORY = () => [
  { date: '2025-01-01', salary: 100000, premium_pct: 0.1, grade: 'A', reason: 'Приём на работу', source: 'импорт' },
  { date: '2025-07-01', salary: 120000, premium_pct: 0.15, grade: 'B', reason: 'Повышение грейда', source: 'вручную' },
]

const ERRORS_ROWS = () => [
  { sheet: 'Сотрудники', row: 3, reason: 'неизвестный грейд «Кривой»' },
  { sheet: 'Светофор', row: 5, reason: 'значение вне шкалы' },
]

const HR_DECISIONS = () => [
  { id: 1, place_title: 'Самооценка закрывается', employee_id: 5, employee_name: 'Дзюба Владимир',
    summary: 'Закрыть сторону', import_batch_id: null, status: 'pending',
    decided_by: null, decided_at: null },
  { id: 2, place_title: 'Оценка руководителя', employee_id: 7, employee_name: 'Гриценко Ольга',
    summary: 'Применить смену', import_batch_id: 9, status: 'applied',
    decided_by: 'admin@x.ru', decided_at: '2026-12-19T10:00:00' },
] as never[]

const HR_PLACES = () => [
  { code: 'p_self', title: 'Самооценка закрывается', does: 'Пакет закроет сторону сам',
    mode: 'auto', switchable: true },
  { code: 'p_mgr', title: 'Оценка руководителя', does: 'Последствие ждёт решения',
    mode: 'manual', switchable: true },
] as never[]

const TYPES_ROWS = () => [
  { code: 'hard', title: 'Хард-скиллы', order_no: 10, is_active: true },
  { code: 'soft', title: 'Софт-скиллы', order_no: 20, is_active: false },
]

const MARKS = () => ({
  session_id: 21, status: 'completed',
  items: [
    { item_id: 1, item: 'Пишет код', type_code: 'hard',
      self: { level: 'Основной 1', comment: '', system: true }, manager: null },
    { item_id: 2, item: 'Тестирует', type_code: 'soft',
      self: null, manager: { level: 'Основной 2', comment: '', system: false } },
  ],
})

const ANALYTICS = () => ({
  by_voter: [
    { voter: 'Лидеров Лид', voter_group: 'backend', votes: 5, flips: 1,
      own_avg: 3.2, others_avg: 3.0, bias: 0.2 },
    { voter: 'Другов Друг', voter_group: 'frontend', votes: 4, flips: 0,
      own_avg: null, others_avg: 2.5, bias: null },
  ],
})

const SESSION_ITEM = () => ({
  id: 5, cycle_id: 3, group: 'backend', title: 'Сессия бэкенд', status: 'in_progress',
  host_user_id: 99, host: 'Хостов Хост', scheduled_at: null, assessed_type_ids: [1, 2],
  finalizing_since_at: null, draft_id: null,
  participants: [{ user_id: 1, name: 'Админ', source: 'added' }],
  items: [{ item_id: 11, employee_id: 6, employee: 'Дзюба Владимир', grade: 'A', order_no: 0,
            status: 'final', my_vote: 'B', votes: [], votes_count: 1, final_letter: 'B',
            borderline_flag: null, comment: 'ок', fixed_letter: null, fixed_flag: null,
            fixed_comment: '', fixed_by_user_id: null, fixed_by: '', fixed_at: null,
            can_fix: false, viewed: false }],
  closed_at: null, close_summary: null,
})

const SCHEMAS = () => ({
  groups: [{ id: 31, specialty: 'Backend', type_code: 'hard', has_draft: false,
    versions: [
      { id: 41, version: 2, status: 'active', items_count: 9, created_at: '2026-12-01T10:00:00',
        activated_at: '2026-12-02T10:00:00', assessors: [], attention: false, ready: true,
        is_visible: true, marks_count: 0, failed_checks: [] },
      { id: 42, version: 1, status: 'archived', items_count: 7, created_at: '2026-11-01T10:00:00',
        activated_at: null, assessors: [], attention: false, ready: true,
        is_visible: false, marks_count: 0, failed_checks: [] },
    ] }],
})

const READINESS = () => ({
  ready: true, checks: { items_imported: true, norms_filled: true, assessors_assigned: true,
                         no_fired_assessors: true },
  types: ['hard'],
  candidates: { hard: [] },
  assessors: { hard: [
    { employee_id: 1, name: 'Дзюба Владимир', email: 'dzyuba@x.ru', active: true,
      needs_replacement: false, no_right: false },
    { employee_id: 2, name: 'Бэкендов Борис', email: 'boris@x.ru', active: true,
      needs_replacement: false, no_right: true },
  ] },
  attention: null, open_sessions: [],
})

const DASH = () => ({
  totals: { employees: 3, self_done: 1, peer_answers: 0, peer_assignments: 0, leader_done: 0 },
  distribution_variants: { peers: { B: 3 } },
  by_department: {
    Backend: { total: 2, self_done: 1, peer_answers: 1, peer_total: 2 },
    Frontend: { total: 1, self_done: 0, peer_answers: 0, peer_total: 1 },
  },
  actions: [],
})

const PREFLIGHT_ROWS = () => [
  { employee_id: 1, name: 'Дзюба Владимир', grade: 'A', suggested: 'notify',
    open_sessions: [], fresh_sessions: [], duplicate_assignment_ids: [], duplicates_outside_cycle: 0 },
  { employee_id: 2, name: 'Бэкендов Борис', grade: 'B', suggested: 'accept',
    open_sessions: [], fresh_sessions: [], duplicate_assignment_ids: [], duplicates_outside_cycle: 0 },
]

vi.mock('../src/api/endpoints', () => ({
  trackAction: vi.fn(),
  staffApi: { salaryHistory: vi.fn(async () => PAY_HISTORY()) },
  // строки запусков — для ссылки «Управлять циклом» дашборда (карточка ЭТОГО цикла)
  cycleLaunchApi: { list: vi.fn(async () => []) },
  // окно preflight (карточка цикла) читает ошибки через общий канал
  errMsg: (e: unknown) => String((e as Error)?.message || e),
  adminSessionsApi: { marks: vi.fn(async () => MARKS()) },
  reviewsApi: {
    publicSettings: vi.fn(async () => ({ grades: ['Основной 1', 'Основной 2'] })),
    cycles: vi.fn(async () => [{ id: 3, name: 'Тестовый цикл', stage: 'preparation' }]),
    dashboard: vi.fn(async () => DASH()),
    transitions: vi.fn(async () => ({ stage: 'preparation', stage_label: 'Подготовка',
      transitions: [{ name: 'start_self_review', label: 'Начать сбор ачивок', allowed: true,
                      reasons: [], to: 'self-review' }] })),
    competencyPreflight: vi.fn(async () => ({ cycle_id: 3, freshness_days: 30,
      rows: PREFLIGHT_ROWS() })),
    preflightApply: vi.fn(async () => ({ applied: {} })),
  },
  competenciesApi: {
    schemas: vi.fn(async () => SCHEMAS()),
    schemaReadiness: vi.fn(async () => READINESS()),
    createMark: vi.fn(async () => ({ id: 5, updated: true })),
    sessionGoals: vi.fn(async () => []),
    subordinateOpenSessions: vi.fn(async () => []),
  },
  competencyTypesApi: { all: vi.fn(async () => TYPES_ROWS()) },
  hrEventsApi: {
    places: vi.fn(async () => HR_PLACES()),
    decide: vi.fn(async () => ({})),
  },
  adminApi: { putSettings: vi.fn(async () => ({})) },
  calibrationApi: {
    detail: vi.fn(async () => SESSION_ITEM()),
    pack: vi.fn(async () => ({
      employee: { id: 6, full_name: 'Дзюба Владимир', grade: 'A', team: '', position: '', hire_date: null },
      achievements: [], ai_predictions: [], peer_stats: null, manager_reviews: [],
      competency_radar: { axis: [], self: [], manager: [], norm: [] },
      assessed_type_ids: [1], assessed_type_codes: ['hard'],
      efficiency: [], traffic: [],
      rule_recommendation: { letter: 'B', borderline: '', components: [] },
    })),
    progress: vi.fn(async () => ({ viewed: 0, total: 1 })),
    markViewed: vi.fn(async () => ({ ok: true })),
    analytics: vi.fn(async () => ANALYTICS()),
  },
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import { mount as rawMount } from '@vue/test-utils'
import AppTable from '../src/components/AppTable.vue'
import DraftSkippedList from '../src/components/DraftSkippedList.vue'
import SessionTasksDialog from '../src/components/SessionTasksDialog.vue'
import StateMachineMatrix from '../src/components/StateMachineMatrix.vue'
import EfficiencyTab from '../src/components/EfficiencyTab.vue'
import PayTab from '../src/components/PayTab.vue'
import ImportErrorsDialog from '../src/components/ImportErrorsDialog.vue'
import HrDecisionsTable from '../src/components/HrDecisionsTable.vue'
import HrModesTable from '../src/components/HrModesTable.vue'
import CompetencyTypesTab from '../src/components/CompetencyTypesTab.vue'
import SessionMarksDialog from '../src/components/SessionMarksDialog.vue'
import SessionReviewDialog from '../src/components/SessionReviewDialog.vue'
import CalibrationSessionView from '../src/views/CalibrationSessionView.vue'
import CompetencyMatrixCard from '../src/components/CompetencyMatrixCard.vue'
import CycleDashboardView from '../src/views/CycleDashboardView.vue'
import CyclePreflightDialog from '../src/components/CyclePreflightDialog.vue'
import { useAuth } from '../src/stores/auth'
import { calibrationApi, reviewsApi } from '../src/api/endpoints'

async function settle() {
  await flushPromises()
  await new Promise((r) => setTimeout(r, 20))
}
const el = (w: ReturnType<typeof mount>, testid: string) => w.find(`[data-testid="${testid}"]`)
/** строки данных; пустая таблица PrimeVue рисует tr «нет данных» — не считаем */
const isDataRow = (r: { classes(): string | string[] }) =>
  !r.classes().includes('p-datatable-empty-message')
const rows = (w: ReturnType<typeof mount>, testid: string) =>
  w.find(`[data-testid="${testid}"]`).findAll('tbody tr').filter(isDataRow)
const tableRows = (table: { findAll: (s: string) => { classes(): string | string[] }[] }) =>
  table.findAll('tbody tr').filter(isDataRow)

function signIn(perms: string[] = ['ROLE_U_SETTINGS', 'ROLE_R_AUDIT', 'traffic']) {
  setActivePinia(createPinia())
  useAuth().me = { id: 1, email: 'admin@x.ru', full_name: 'Админ', role: 'admin',
    roles: ['admin'], permissions: perms, has_subordinates: true } as never
}

/** выбрать значение селекта-фильтра по data-testid; value === null — сброс (show-clear) */
async function pick(w: ReturnType<typeof mount>, testid: string, value: unknown) {
  el(w, testid).findComponent(Select).vm.$emit('update:modelValue', value)
  await settle()
}

beforeEach(() => {
  toastAdd.mockClear()
  confirmAsk.mockClear()
  push.mockClear()
  replace.mockClear()
  route.query = {}
})

describe('DraftSkippedList — поиск по ФИО', () => {
  it('ввёл текст — строк меньше; снял — вернулись', async () => {
    const w = mount(DraftSkippedList, { props: { rows: SKIPPED_ROWS() },
      global: { stubs: { teleport: true } } })
    // таблица живёт в окне «Кто и почему» — открыть
    await el(w, 'draft-skipped-open').trigger('click')
    await settle()
    expect(rows(w, 'draft-skipped-rows')).toHaveLength(2)
    await el(w, 'draft-skipped-q').setValue('дзюба')
    expect(rows(w, 'draft-skipped-rows')).toHaveLength(1)
    expect(el(w, 'draft-skipped-rows').text()).toContain('Дзюба')
    await el(w, 'draft-skipped-q').setValue('')
    expect(rows(w, 'draft-skipped-rows')).toHaveLength(2)
  })
})

describe('SessionTasksDialog — этап и состояние выбором, кому — поиск', () => {
  it('выбрал этап — строк меньше; сбросил — вернулись', async () => {
    const w = mount(SessionTasksDialog, { props: { sessionId: 21, tasks: TASKS() },
      global: { stubs: { teleport: true } } })
    await w.setProps({ visible: true })
    await settle()
    expect(rows(w, 'session-tasks')).toHaveLength(3)
    await pick(w, 'session-tasks-stage-filter', 'Самооценка')
    expect(rows(w, 'session-tasks')).toHaveLength(1)
    await pick(w, 'session-tasks-stage-filter', null)
    expect(rows(w, 'session-tasks')).toHaveLength(3)
  })

  it('состояние выбором сужает; поиск по исполнителю сужает; снятие возвращает', async () => {
    const w = mount(SessionTasksDialog, { props: { sessionId: 21, tasks: TASKS() },
      global: { stubs: { teleport: true } } })
    await w.setProps({ visible: true })
    await settle()
    await pick(w, 'session-tasks-status-filter', 'выполнено')
    expect(rows(w, 'session-tasks')).toHaveLength(1)
    await pick(w, 'session-tasks-status-filter', null)
    await el(w, 'session-tasks-who-filter').setValue('Гриценко')
    expect(rows(w, 'session-tasks')).toHaveLength(1)
    expect(el(w, 'session-tasks').text()).toContain('Гриценко')
    await el(w, 'session-tasks-who-filter').setValue('')
    expect(rows(w, 'session-tasks')).toHaveLength(3)
  })
})

describe('StateMachineMatrix — поиск по действию', () => {
  it('ввёл текст — строк меньше; снял — вернулись', async () => {
    const w = mount(StateMachineMatrix, { props: { machine: SM_MACHINE() },
      global: { stubs: { teleport: true } } })
    expect(rows(w, 'sm-matrix-table')).toHaveLength(2)
    await el(w, 'sm-matrix-q').setValue('создать')
    expect(rows(w, 'sm-matrix-table')).toHaveLength(1)
    await el(w, 'sm-matrix-q').setValue('')
    expect(rows(w, 'sm-matrix-table')).toHaveLength(2)
  })
})

describe('EfficiencyTab — фильтры трёх таблиц', () => {
  it('помесячно: месяц выбором сузил; сброс вернул', async () => {
    const w = mount(EfficiencyTab, { props: { card: EFF_CARD() as never, perms: { traffic: true },
      effLabels: {} }, global: { stubs: { teleport: true } } })
    const table = w.find('.app-table')
    expect(tableRows(table)).toHaveLength(2)
    await pick(w, 'eff-month-filter', '2025-10')
    expect(tableRows(table)).toHaveLength(1)
    await pick(w, 'eff-month-filter', null)
    expect(tableRows(table)).toHaveLength(2)
  })

  it('аналитика параметров: параметр выбором сузил', async () => {
    const w = mount(EfficiencyTab, { props: { card: EFF_CARD() as never, perms: { traffic: true },
      effLabels: { speed: 'Скорость', quality: 'Качество' } },
      global: { stubs: { teleport: true } } })
    const tables = w.findAllComponents(AppTable)
    const params = tables[1]!
    expect(tableRows(params)).toHaveLength(2)
    await pick(w, 'eff-param-filter', 'Скорость')
    expect(tableRows(params)).toHaveLength(1)
    await pick(w, 'eff-param-filter', null)
    expect(tableRows(params)).toHaveLength(2)
  })

  it('светофор: дата и значение выбором сузили; сброс вернул', async () => {
    const w = mount(EfficiencyTab, { props: { card: EFF_CARD() as never, perms: { traffic: true },
      effLabels: {} }, global: { stubs: { teleport: true } } })
    await w.findAll('button').find((b) => b.text().includes('Светофор'))!.trigger('click')
    await settle()
    const traffic = w.findAllComponents(AppTable).at(-1)!
    expect(tableRows(traffic)).toHaveLength(2)
    await pick(w, 'traffic-value-filter', 'зелёный')
    expect(tableRows(traffic)).toHaveLength(1)
    await pick(w, 'traffic-month-filter', '2025-11')
    expect(tableRows(traffic)).toHaveLength(0)
    await pick(w, 'traffic-month-filter', null)
    await pick(w, 'traffic-value-filter', null)
    expect(tableRows(traffic)).toHaveLength(2)
  })
})

describe('PayTab — грейд и источник выбором, основание — поиск', () => {
  it('фильтры сужают историю, снятие возвращает', async () => {
    const w = mount(PayTab, { props: { card: { id: 1, sensitive: {} } },
      global: { stubs: { teleport: true } } })
    await settle()
    expect(rows(w, 'app-table')).toHaveLength(2)
    await pick(w, 'pay-grade-filter', 'A')
    expect(tableRows(w.find('.app-table'))).toHaveLength(1)
    expect(w.find('.app-table').text()).toContain('Приём')
    await pick(w, 'pay-grade-filter', null)
    await el(w, 'pay-reason-filter').setValue('повышение')
    expect(tableRows(w.find('.app-table'))).toHaveLength(1)
    await el(w, 'pay-reason-filter').setValue('')
    expect(tableRows(w.find('.app-table'))).toHaveLength(2)
  })
})

describe('ImportErrorsDialog — лист выбором, причина — поиск', () => {
  it('фильтры сужают ошибки, снятие возвращает', async () => {
    const w = mount(ImportErrorsDialog, { props: { visible: true, message: 'ошибки',
      errors: ERRORS_ROWS() }, global: { stubs: { teleport: true } } })
    await settle()
    const table = w.findAllComponents(AppTable)[0]!
    expect(tableRows(table)).toHaveLength(2)
    await pick(w, 'import-errors-sheet-filter', 'Сотрудники')
    expect(tableRows(table)).toHaveLength(1)
    await pick(w, 'import-errors-sheet-filter', null)
    await el(w, 'import-errors-q').setValue('шкалы')
    expect(tableRows(table)).toHaveLength(1)
    await el(w, 'import-errors-q').setValue('')
    expect(tableRows(table)).toHaveLength(2)
  })
})

describe('HrDecisionsTable — место и статус выбором, сотрудник — поиск', () => {
  it('фильтры сужают очередь решений, снятие возвращает', async () => {
    const w = mount(HrDecisionsTable, { props: { decisions: HR_DECISIONS() },
      global: { stubs: { teleport: true } } })
    expect(rows(w, 'hr-decisions')).toHaveLength(2)
    await pick(w, 'hr-decisions-status-filter', 'pending')
    expect(rows(w, 'hr-decisions')).toHaveLength(1)
    await pick(w, 'hr-decisions-status-filter', null)
    await pick(w, 'hr-decisions-place-filter', 'Оценка руководителя')
    expect(rows(w, 'hr-decisions')).toHaveLength(1)
    expect(el(w, 'hr-decisions').text()).toContain('Гриценко')
    await pick(w, 'hr-decisions-place-filter', null)
    await el(w, 'hr-decisions-q').setValue('дзюба')
    expect(rows(w, 'hr-decisions')).toHaveLength(1)
    await el(w, 'hr-decisions-q').setValue('')
    expect(rows(w, 'hr-decisions')).toHaveLength(2)
  })
})

describe('HrModesTable — место поиском, режим выбором', () => {
  it('фильтры сужают места, снятие возвращает', async () => {
    signIn()
    const w = mount(HrModesTable, { global: { stubs: { teleport: true } } })
    await settle()
    expect(rows(w, 'hr-modes-table')).toHaveLength(2)
    await pick(w, 'hr-modes-mode-filter', 'manual')
    expect(rows(w, 'hr-modes-table')).toHaveLength(1)
    await pick(w, 'hr-modes-mode-filter', null)
    await el(w, 'hr-modes-q').setValue('самооценка')
    expect(rows(w, 'hr-modes-table')).toHaveLength(1)
    await el(w, 'hr-modes-q').setValue('')
    expect(rows(w, 'hr-modes-table')).toHaveLength(2)
  })
})

describe('CompetencyTypesTab — поиск по коду/названию, статус выбором', () => {
  it('фильтры сужают реестр типов, снятие возвращает', async () => {
    const w = mount(CompetencyTypesTab, { global: { stubs: { teleport: true } } })
    await settle()
    expect(rows(w, 'types-table')).toHaveLength(2)
    await pick(w, 'types-status-filter', false)
    expect(rows(w, 'types-table')).toHaveLength(1)
    expect(el(w, 'types-table').text()).toContain('soft')
    await pick(w, 'types-status-filter', null)
    await el(w, 'types-q').setValue('хард')
    expect(rows(w, 'types-table')).toHaveLength(1)
    await el(w, 'types-q').setValue('')
    expect(rows(w, 'types-table')).toHaveLength(2)
  })
})

describe('SessionMarksDialog — пункт поиском, тип выбором', () => {
  it('фильтры сужают отметки, снятие возвращает', async () => {
    const w = mount(SessionMarksDialog, { props: { sessionId: 21 },
      global: { stubs: { teleport: true } } })
    await w.setProps({ visible: true })
    await settle()
    expect(rows(w, 'session-marks')).toHaveLength(2)
    await pick(w, 'session-marks-type-filter', 'hard')
    expect(rows(w, 'session-marks')).toHaveLength(1)
    expect(el(w, 'session-marks').text()).toContain('Пишет код')
    await pick(w, 'session-marks-type-filter', null)
    await el(w, 'session-marks-q').setValue('тестирует')
    expect(rows(w, 'session-marks')).toHaveLength(1)
    await el(w, 'session-marks-q').setValue('')
    expect(rows(w, 'session-marks')).toHaveLength(2)
  })
})

describe('SessionReviewDialog — пункт поиском, тип выбором', () => {
  it('фильтры сужают отметки разбора, снятие возвращает', async () => {
    const w = mount(SessionReviewDialog, { props: { sessionId: 21, employeeId: 5,
      employeeName: 'Дзюба Владимир' }, global: { stubs: { teleport: true } } })
    await w.setProps({ visible: true })
    await settle()
    expect(rows(w, 'session-review-marks')).toHaveLength(2)
    await pick(w, 'session-review-type-filter', 'soft')
    expect(rows(w, 'session-review-marks')).toHaveLength(1)
    await pick(w, 'session-review-type-filter', null)
    await el(w, 'session-review-q').setValue('код')
    expect(rows(w, 'session-review-marks')).toHaveLength(1)
    await el(w, 'session-review-q').setValue('')
    expect(rows(w, 'session-review-marks')).toHaveLength(2)
  })
})

describe('CalibrationSessionView — голосующий поиском, направление выбором', () => {
  it('фильтры сужают аналитику, снятие возвращает', async () => {
    signIn(['ROLE_R_CALIBRATION_ANALYTICS', 'ROLE_V_REVIEW_RESULT'])
    // аналитика — вкладкой (?tab=analytics), открывается она загрузкой самой (Ф2)
    route.query = { tab: 'analytics' }
    const w = mount(CalibrationSessionView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(rows(w, 'calibration-analytics')).toHaveLength(2)
    await pick(w, 'calibration-group-filter', 'frontend')
    expect(rows(w, 'calibration-analytics')).toHaveLength(1)
    await pick(w, 'calibration-group-filter', null)
    await el(w, 'calibration-voter-q').setValue('лидеров')
    expect(rows(w, 'calibration-analytics')).toHaveLength(1)
    await el(w, 'calibration-voter-q').setValue('')
    expect(rows(w, 'calibration-analytics')).toHaveLength(2)
    route.query = {}
  })
})

describe('CompetencyMatrixCard — версии и реестр ответственных', () => {
  it('таблица 1: статус версий выбором сузил; сброс вернул', async () => {
    signIn()
    const w = mount(CompetencyMatrixCard, { props: { matrixId: 41 },
      global: { stubs: { teleport: true } } })
    await settle()
    expect(rows(w, 'matrix-versions')).toHaveLength(2)
    await pick(w, 'matrix-versions-status-filter', 'active')
    expect(rows(w, 'matrix-versions')).toHaveLength(1)
    expect(el(w, 'matrix-versions').text()).toContain('v2')
    await pick(w, 'matrix-versions-status-filter', null)
    expect(rows(w, 'matrix-versions')).toHaveLength(2)
  })

  it('таблица 2 (окно реестра): поиск по ФИО/email и статус выбором', async () => {
    signIn()
    route.query = { registry: '41' }
    const w = mount(CompetencyMatrixCard, { props: { matrixId: 41 },
      global: { stubs: { teleport: true } } })
    await settle()
    const registryTable = w.findAllComponents(AppTable)[1]!
    expect(tableRows(registryTable)).toHaveLength(2)
    await pick(w, 'assessors-rows-status-filter', 'no_right')
    expect(tableRows(registryTable)).toHaveLength(1)
    expect(registryTable.text()).toContain('Бэкендов')
    await pick(w, 'assessors-rows-status-filter', null)
    await el(w, 'assessors-rows-q').setValue('dzyuba@')
    expect(tableRows(registryTable)).toHaveLength(1)
    await el(w, 'assessors-rows-q').setValue('')
    expect(tableRows(registryTable)).toHaveLength(2)
  })
})

describe('CycleDashboardView — отделы выбором, preflight поиском', () => {
  it('таблица 1: отдел выбором сузил; сброс вернул', async () => {
    signIn()
    const w = mount(CycleDashboardView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(rows(w, 'cycle-depts')).toHaveLength(2)
    await pick(w, 'cycle-depts-filter', 'Backend')
    expect(rows(w, 'cycle-depts')).toHaveLength(1)
    expect(el(w, 'cycle-depts').text()).toContain('Backend')
    await pick(w, 'cycle-depts-filter', null)
    expect(rows(w, 'cycle-depts')).toHaveLength(2)
  })

  it('таблица 2 (окно preflight карточки цикла): поиск по участнику сузил; сброс вернул', async () => {
    // Н10: preflight-отчёт (до-джойн) — с карточки цикла; окно то же, поиск в нём
    signIn(['ROLE_U_CYCLE_STAGE', 'ROLE_U_SETTINGS', 'ROLE_R_AUDIT'])
    const w = mount(CyclePreflightDialog, { props: { cycleId: 3, mode: 'dojoin', visible: false },
                                            global: { stubs: { teleport: true } } })
    await w.setProps({ visible: true })
    await settle()
    expect(rows(w, 'preflight')).toHaveLength(2)
    await el(w, 'preflight-q').setValue('борис')
    expect(rows(w, 'preflight')).toHaveLength(1)
    expect(el(w, 'preflight').text()).toContain('Бэкендов')
    await el(w, 'preflight-q').setValue('')
    expect(rows(w, 'preflight')).toHaveLength(2)
    w.unmount()
  })
})
