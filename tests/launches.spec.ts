import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import Select from 'primevue/select'
import DatePicker from 'primevue/datepicker'
import type { LaunchCard, LaunchRow, ReassessmentSummary } from '../src/api/endpoints'

// change assessment-launch-linkage: запуск — сущность. Список (ReassessmentTab),
// карточка (LaunchView) и мастер (LaunchWizardView) — контур запуска переоценки.
// Мокается только API-слой: клики проверяются по уходящим запросам с точными телами.
const { reassessmentMock, registryMock, sessionsMock, confirmAsk, toastAdd, push, replace } = vi.hoisted(() => {
  const confirmAsk = vi.fn(async (): Promise<string | null> => 'ok')
  const toastAdd = vi.fn()
  const push = vi.fn()
  const replace = vi.fn(async () => undefined)
  const reassessmentMock = {
    launches: vi.fn(async (): Promise<LaunchRow[]> => [
      { id: 7, kind: 'competency-reassessment', source: 'cycle_start', cycle_id: 3,
        created_at: '2026-11-01T10:00:00', due_date: '2026-11-20', cancelled_at: null,
        created_by: { id: 2, name: 'Рукля Рукля Рукляевна' }, status: 'active',
        counts: { employees: 3, sessions: 2, sessions_filled: 1, on_approval: 1,
                  tasks_open: 2, tasks_done: 1, tasks_total: 3 } },
      { id: 8, kind: 'peer-review', source: 'manual', cycle_id: null,
        created_at: '2026-11-02T10:00:00', due_date: null, cancelled_at: null,
        created_by: null, status: 'completed',
        counts: { employees: 2, sessions: 0, sessions_filled: 0, on_approval: 0,
                  tasks_open: 1, tasks_done: 0, tasks_total: 2 } },
    ]),
    launchCard: vi.fn(async (): Promise<LaunchCard> => ({
      id: 7, kind: 'competency-reassessment', source: 'cycle_start', cycle_id: 3,
      created_at: '2026-11-01T10:00:00', due_date: '2026-11-20', cancelled_at: null,
      created_by: { id: 2, name: 'Рукля Рукля Рукляевна' }, status: 'active',
      counts: { employees: 3, sessions: 2, sessions_filled: 1, on_approval: 1,
                tasks_open: 2, tasks_done: 1, tasks_total: 3 },
      skipped: [],
      employee_ids: [101, 102, 103],
    })),
    cancelLaunch: vi.fn(async () => ({ ok: true, cancelled: 2 })),
    preview: vi.fn(async (): Promise<ReassessmentSummary> => ({
      selected: 3, freshness_days: 30,
      created: { 'competency-self': 2, 'competency-manager-soft': 0, 'competency-manager-hard': 0 },
      no_assessor_details: {}, skipped: {},
      rows: [
        { employee_id: 101, name: 'Тестов Тест Тестович', org_unit: 'Платформа',
          grade: 'Младший', create: true,
          block: null,
          parts: [
            { stage: 'self', type_code: null, type_name: null, verdict: 'create',
              executors: [], duplicate_id: null },
            { stage: 'manager', type_code: 'hard', type_name: 'Харды', verdict: 'create',
              executors: [{ id: 9, name: 'Гриценко Ольга' }, { id: 11, name: 'Рукля Р' }],
              duplicate_id: null },
            { stage: 'manager', type_code: 'soft', type_name: 'Софты', verdict: 'свежая оценка',
              executors: [], duplicate_id: null },
          ] },
        { employee_id: 102, name: 'Сидорова Сидор Сидоровна', org_unit: 'Платформа',
          grade: 'Средний', create: true, block: null,
          parts: [
            { stage: 'self', type_code: null, type_name: null, verdict: 'create',
              executors: [], duplicate_id: null },
          ] },
        { employee_id: 103, name: 'Бэкендов Борис', org_unit: null, grade: 'Младший',
          create: false,
          block: { code: 'open_session', text: 'Открыта сессия #21',
                   available_from: null, session_id: 21, launch_id: 4, missing_types: null },
          parts: [] },
        { employee_id: 104, name: 'Новичков Новый', org_unit: null, grade: 'Младший',
          create: false, block: null,
          parts: [
            { stage: 'self', type_code: null, type_name: null, verdict: 'свежая оценка',
              executors: [], duplicate_id: null },
          ] },
      ],
      previous_unfinished: [{ launch_id: 4, source: 'schema_activation', open_count: 2 }],
    })),
    launch: vi.fn(async (): Promise<ReassessmentSummary> => ({
      launch_id: 7, selected: 2, preexisting_open: 0,
      created: { 'competency-self': 1, 'competency-manager-soft': 0, 'competency-manager-hard': 1 },
      skipped: {},
      no_assessor_details: {},
    })),
    forceClose: vi.fn(),
  }
  const registryMock = {
    list: vi.fn(async () => ({
      total: 2, kind_titles: {}, counts: { overdue: 0 },
      items: [
        { id: 21, kind: 'competency-manager', kind_title: 'Оценка', status: 'pending',
          due_date: null, overdue: false, blocked_reason: null, session_id: null,
          assignee: { id: 2, name: 'Рукля Рукля Рукляевна' },
          subject: { id: 5, name: 'Тестов Тест' }, context: {},
          created_at: null, done_at: null, launch_id: 7, progress: { matrices: [] } },
        { id: 22, kind: 'competency-manager', kind_title: 'Оценка', status: 'notified',
          due_date: null, overdue: false, blocked_reason: null, session_id: null,
          assignee: { id: 3, name: 'Гриценко Ольга' },
          subject: { id: 6, name: 'Сидорова Сидор' }, context: {},
          created_at: null, done_at: null, launch_id: 7, progress: { matrices: [] } },
      ],
    })),
    cancel: vi.fn(), remind: vi.fn(), bulk: vi.fn(),
  }
  const sessionsMock = { list: vi.fn(async () => ({ items: [], total: 0, counts: { overdue: 0, needs_review: 0, filled: 0, on_approval: 0 } })) }
  return { reassessmentMock, registryMock, sessionsMock, confirmAsk, toastAdd, push, replace }
})
// адрес — реактивный: вкладки админки не перемонтируются
const { routeMock } = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  return { routeMock: reactive({ path: '/admin', query: {} as Record<string, string> }) }
})

vi.mock('../src/api/endpoints', () => ({
  reassessmentApi: reassessmentMock,
  adminAssignmentsApi: registryMock,
  adminSessionsApi: sessionsMock,
  competenciesApi: {
    schemas: vi.fn(async () => ({ groups: [] })),
    schemasCoverage: vi.fn(async () => []),
  },
  dictionariesApi: { items: vi.fn(async () => []) },
  staffApi: {
    listEmployees: vi.fn(async () => [
      { id: 101, full_name: 'Тестов Тест Тестович', functional_group: 'backend' },
      { id: 102, full_name: 'Сидорова Сидор Сидоровна', functional_group: 'backend' },
      { id: 105, full_name: 'Доднов Дод Додонович', functional_group: 'backend' },
    ]),
    orgUnits: vi.fn(async () => [{ id: 1, parent_id: null, name: 'Платформа', kind: 'dept', path: 'Платформа' }]),
  },
  adminApi: { users: vi.fn(async () => [
    { id: 2, email: 'ruk@example.test', full_name: 'Рукля Рукля Рукляевна', role: 'line-manager',
      is_active: true, has_logged_in: true, employee_id: 2, position: '', team: '' },
  ]) },
  trackAction: vi.fn(),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))
vi.mock('vue-router', () => ({ useRouter: () => ({ push, replace }), useRoute: () => routeMock }))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))
// подтверждение мокается: тесты «клик → уходящий запрос» не зависят от UI модалки
// (реальную модалку с её текстом проверяет assignments-confirm.spec.ts)
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask: confirmAsk }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import ReassessmentTab from '../src/components/ReassessmentTab.vue'
import LaunchView from '../src/components/LaunchView.vue'
import LaunchWizardView from '../src/components/LaunchWizardView.vue'
import { reassessmentApi, adminAssignmentsApi, adminSessionsApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

function setAuth(perms: string[]) {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = { id: 1, email: 'a@example.test', full_name: 'A', role: 'admin', roles: ['admin'],
              permissions: perms, has_subordinates: true } as any
  return auth
}

/** PrimeVue Select: выбор = эмит update:modelValue (как выбрал пользователь) */
async function pick(w: ReturnType<typeof mount>, testid: string, value: unknown) {
  const sel = w.findAllComponents(Select).find((c) => c.attributes('data-testid') === testid)
  if (!sel) throw new Error(`Select ${testid} not found`)
  sel.vm.$emit('update:modelValue', value)
  await settle()
}

describe('ReassessmentTab: список запусков (assessment-launch-linkage)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
  })

  it('строки — сводка запуска; «Открыть» в колонке действий — карточка, клик по строке ничего не открывает; «Создать запуск» — мастер', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    expect(reassessmentApi.launches).toHaveBeenCalledWith({ kind: 'competency-reassessment' })
    const text = w.find('[data-testid="launches-table"]').text()
    // статус, заполненность сессий («N из M»), задания, дедлайн, автор, источник
    expect(w.find('[data-testid="launch-status-7"]').text()).toBe('в работе')
    expect(w.find('[data-testid="launch-filled-7"]').text()).toBe('1 из 2')
    // задания — двумя строками (открытые / выполненные), текст — без переноса
    expect(w.find('[data-testid="launch-tasks-7"]').text().replace(/\s+/g, ' ').trim())
      .toBe('открытых 2 выполнено 1 из 3')
    expect(text).toContain('2026-11-20')
    expect(text).toContain('Рукля Рукля Рукляевна')
    expect(text).toContain('автоматически, старт цикла')
    expect(text).toContain('цикл #3')
    expect(text).toContain('Переоценка компетенций')
    // оценка коллег сессий не создаёт — не «0 из 0», а прочерк
    expect(w.find('[data-testid="launch-filled-8"]').text()).toBe('—')

    // строка — не кнопка: клик по ней никуда не ведёт (действия — колонкой)
    push.mockClear()
    await w.find('[data-testid="launches-table"] tbody tr').trigger('click')
    await settle()
    expect(push).not.toHaveBeenCalled()
    expect(text).not.toContain('Клик по строке')

    // «Открыть» в колонке «Действия» — карточка запуска (адрес честным путём, не query)
    await w.find('[data-testid="launch-open-7"]').trigger('click')
    await settle()
    expect(push).toHaveBeenCalledWith('/admin/reassessment/7')

    await w.find('[data-testid="btn-new-launch"]').trigger('click')
    await settle()
    expect(push).toHaveBeenCalledWith('/admin/reassessment/new')
  })

  // единый формат таблиц: колонка с данными сортируется; пустые — всегда в конце
  it('сортировка — по каждой колонке: запуск по номеру в обе стороны, без дедлайна — всегда последним', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    const order = () => w.findAll('tbody [data-testid^="launch-status-"]').map((t) =>
      String(t.attributes('data-testid')).replace('launch-status-', ''))
    const header = (title: string) =>
      w.findAll('th').find((th) => th.text().trim().startsWith(title))!
    expect(order()).toEqual(['7', '8'])
    await header('Запуск').trigger('click')
    await settle()
    expect(order()).toEqual(['7', '8'])
    await header('Запуск').trigger('click')
    await settle()
    expect(order()).toEqual(['8', '7'])
    // без дедлайна — последний и при прямом, и при обратном порядке
    await header('Дедлайн').trigger('click')
    await settle()
    expect(order()).toEqual(['7', '8'])
    await header('Дедлайн').trigger('click')
    await settle()
    expect(order()).toEqual(['7', '8'])
    // остальные колонки с данными — сортируемые; «Действия» — нет
    for (const title of ['Тип', 'Статус', 'Сотрудников', 'Заполнено', 'Задания', 'Запустил']) {
      expect(header(title).classes().some((c) => c.includes('sortable')),
        `колонка «${title}» сортируется`).toBe(true)
    }
    expect(header('Действия').classes().some((c) => c.includes('sortable'))).toBe(false)
  })

  // действие строки: «Отменить запуск» — иконкой с подсказкой, только у запуска в работе;
  // тот же каскад и эндпоинт, что масса и кнопка карточки
  it('отмена запуска строкой: иконка только у активного; подтверждение называет запуск и каскад; ОК — cancelLaunch', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const row = (id: number, status: string) => ({
      id, kind: 'competency-reassessment', source: 'manual', cycle_id: null,
      created_at: null, due_date: null, cancelled_at: null, created_by: null, status,
      counts: { employees: 3, sessions: 2, sessions_filled: 0, on_approval: 0,
                tasks_open: 2, tasks_done: 1, tasks_total: 3 },
    })
    reassessmentMock.launches.mockResolvedValueOnce([row(7, 'active'), row(8, 'completed')] as never)
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    const cancel = w.find('[data-testid="launch-cancel-7"]')
    expect(cancel.exists()).toBe(true)
    expect(cancel.attributes('aria-label')).toBe('Отменить запуск')
    expect(w.find('[data-testid="launch-cancel-8"]').exists()).toBe(false)

    await cancel.trigger('click')
    await settle()
    expect(confirmAsk).toHaveBeenLastCalledWith(expect.objectContaining({
      header: 'Отменить запуск #7?',
      message: expect.stringContaining('Что: запуск #7 — открытые задания отменяются, '
        + 'сессии без открытых заданий переходят в «отменена»\nСколько: 2 открытых задания, '
        + 'сотрудников в запусках — 3'),
      okLabel: 'Отменить запуск', danger: true }))
    expect(reassessmentMock.cancelLaunch).toHaveBeenCalledTimes(1)
    expect(reassessmentMock.cancelLaunch).toHaveBeenCalledWith(7)
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: expect.stringContaining('Запусков отменено: 1 из 1') }))
  })

  // массовое действие списка запусков — отмена выбранных активных (тот же эндпоинт,
  // что кнопка карточки); подтвеждение называет запуски и объём до нажатия
  it('массовая отмена: галочки — только у активных; подтверждение называет запуски и числа; ОК — cancelLaunch по каждому, список перечитан', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    reassessmentMock.launches.mockResolvedValueOnce([
      { id: 7, kind: 'competency-reassessment', source: 'manual', cycle_id: null,
        created_at: '2026-11-01T10:00:00', due_date: '2026-11-20', cancelled_at: null,
        created_by: null, status: 'active',
        counts: { employees: 3, sessions: 2, sessions_filled: 1, on_approval: 1,
                  tasks_open: 2, tasks_done: 1, tasks_total: 3 } },
      { id: 8, kind: 'peer-review', source: 'manual', cycle_id: null,
        created_at: '2026-11-02T10:00:00', due_date: null, cancelled_at: null,
        created_by: null, status: 'completed',
        counts: { employees: 2, sessions: 0, sessions_filled: 0, on_approval: 0,
                  tasks_open: 1, tasks_done: 2, tasks_total: 2 } },
      { id: 9, kind: 'competency-reassessment', source: 'manual', cycle_id: null,
        created_at: '2026-11-03T10:00:00', due_date: null, cancelled_at: null,
        created_by: null, status: 'active',
        counts: { employees: 5, sessions: 5, sessions_filled: 0, on_approval: 0,
                  tasks_open: 4, tasks_done: 0, tasks_total: 4 } },
    ])
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    // галочка — только у активного запуска; без выборки массовой панели нет
    expect(w.find('[data-testid="launches-table-check-7"]').exists()).toBe(true)
    expect(w.find('[data-testid="launches-table-check-8"]').exists()).toBe(false)
    expect(w.find('[data-testid="launches-table-check-9"]').exists()).toBe(true)
    expect(w.find('[data-testid="bulk-cancel-launches"]').exists()).toBe(false)

    await w.find('[data-testid="launches-table-check-7"] input').trigger('change')
    await settle()
    await w.find('[data-testid="launches-table-check-9"] input').trigger('change')
    await settle()
    expect(w.find('.mass-count').text()).toBe('выбрано: 2')

    // отказ в подтверждении — запросов нет
    confirmAsk.mockResolvedValueOnce(null)
    await w.find('[data-testid="bulk-cancel-launches"]').trigger('click')
    await settle()
    expect(reassessmentMock.cancelLaunch).not.toHaveBeenCalled()
    expect(w.find('[data-testid="bulk-cancel-launches"]').exists()).toBe(true)

    // подтверждение называет запуски и объём; ОК — отмена по каждому запуску
    reassessmentMock.launches.mockClear()
    await w.find('[data-testid="bulk-cancel-launches"]').trigger('click')
    await settle()
    expect(confirmAsk).toHaveBeenLastCalledWith(expect.objectContaining({
      header: 'Отменить запуски?',
      message: expect.stringContaining('Что: запуски #7, #9 — открытые задания отменяются, '
        + 'сессии без открытых заданий переходят в «отменена»\nСколько: 6 открытых заданий, '
        + 'сотрудников в запусках — 8'),
      okLabel: 'Отменить запуск', danger: true }))
    expect(reassessmentMock.cancelLaunch).toHaveBeenCalledTimes(2)
    expect(reassessmentMock.cancelLaunch).toHaveBeenCalledWith(7)
    expect(reassessmentMock.cancelLaunch).toHaveBeenCalledWith(9)
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      severity: 'success',
      summary: 'Запусков отменено: 2 из 2 · заданий отменено: 4' }))
    // выбор снят, список перечитан — статусы свежие
    expect(reassessmentMock.launches).toHaveBeenCalled()
    expect(w.find('[data-testid="bulk-cancel-launches"]').exists()).toBe(false)
  })

  it('массовая отмена: сбой на втором запуске — ошибка показана, список перечитан, тост называет сделанную часть', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const base = await reassessmentMock.launches()
    reassessmentMock.launches.mockResolvedValue([base[0]!,
      { ...base[1]!, status: 'active' as const }])
    reassessmentMock.cancelLaunch
      .mockResolvedValueOnce({ ok: true, cancelled: 2 })
      .mockRejectedValueOnce(new Error('boom'))
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="launches-table-check-7"] input').trigger('change')
    await settle()
    await w.find('[data-testid="launches-table-check-8"] input').trigger('change')
    await settle()
    reassessmentMock.launches.mockClear()
    await w.find('[data-testid="bulk-cancel-launches"]').trigger('click')
    await settle()
    expect(reassessmentMock.cancelLaunch).toHaveBeenCalledTimes(2)
    expect(reassessmentMock.launches).toHaveBeenCalled()
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: 'Запусков отменено: 1 из 2 · заданий отменено: 2' }))
  })

  it('фильтры — параметрами запроса; поиск с дебаунсом; пустой текст называет тип', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    reassessmentMock.launches.mockResolvedValueOnce([])
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('[data-testid="launches-table-empty"]').text())
      .toBe('Запусков «Переоценка компетенций» с такими фильтрами нет')

    await pick(w, 'launch-status-filter', 'completed')
    expect(reassessmentApi.launches).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'completed' }))
    await pick(w, 'launch-unit-filter', 1)
    expect(reassessmentApi.launches).toHaveBeenLastCalledWith(
      expect.objectContaining({ org_unit_id: 1 }))
    await w.find('[data-testid="launch-q"]').setValue('сидоров')
    await settle(380)
    expect(reassessmentApi.launches).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: 'сидоров' }))
  })

  it('тип запуска переключается: оценка коллег — тем же фильтром, своим запросом', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    await pick(w, 'launch-kind-filter', 'peer-review')
    expect(reassessmentApi.launches).toHaveBeenLastCalledWith({ kind: 'peer-review' })
  })

  it('«Повторить запуск» — иконка у завершённого/отменённого, мастер с черновиком прежнего состава', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    // у активного повтора нет (отмена), у завершённого — есть
    expect(w.find('[data-testid="launch-repeat-7"]').exists()).toBe(false)
    const repeat = w.find('[data-testid="launch-repeat-8"]')
    expect(repeat.exists()).toBe(true)
    expect(repeat.attributes('aria-label')).toBe('Повторить запуск')
    await repeat.trigger('click')
    await settle()
    expect(push).toHaveBeenCalledWith('/admin/reassessment/new?repeat=8')
  })

  it('«Запустил» — фильтр по пользователям только с ROLE_R_USERS', async () => {
    setAuth([])
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('[data-testid="launch-author-filter"]').exists()).toBe(false)
    w.unmount()

    setAuth(['ROLE_R_USERS'])
    const w2 = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w2.find('[data-testid="launch-author-filter"]').exists()).toBe(true)
    await pick(w2, 'launch-author-filter', 2)
    expect(reassessmentApi.launches).toHaveBeenLastCalledWith(
      expect.objectContaining({ created_by: 2 }))
  })
})

describe('LaunchView: карточка запуска (assessment-launch-linkage)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
  })

  const mountCard = async (launchId = 7) => {
    const w = mount(LaunchView, { props: { launchId },
                                  global: { stubs: { teleport: true } } })
    await settle()
    return w
  }

  it('грузит launchCard(id): заголовок со статусом, мета с автором и дедлайном', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = await mountCard()
    expect(reassessmentApi.launchCard).toHaveBeenCalledWith(7)
    expect(w.find('[data-testid="launch-title"]').text()).toContain('Запуск #7')
    expect(w.find('[data-testid="launch-status"]').text()).toBe('в работе')
    expect(w.find('[data-testid="launch-meta"]').text())
      .toContain('Запустил: Рукля Рукля Рукляевна')
    expect(w.find('[data-testid="launch-meta"]').text()).toContain('автоматически, старт цикла')
    expect(w.find('[data-testid="launch-meta"]').text()).toContain('Дедлайн: 2026-11-20')
    // активный запуск — действие отмены на месте
    expect(w.find('[data-testid="launch-cancel"]').exists()).toBe(true)
  })

  it('не загрузился — явная ошибка, не пустая заглушка', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    reassessmentMock.launchCard.mockRejectedValueOnce(new Error('boom'))
    const w = await mountCard()
    expect(w.find('[data-testid="launch-error"]').text()).toContain('не загрузился')
    expect(w.find('[data-testid="launch-title"]').exists()).toBe(false)
  })

  it('состав переоценки — встроенный реестр с запуском; сводка без счётчиков-фильтров, сужение состава — плашками реестра', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    sessionsMock.list.mockResolvedValue({ items: [], total: 4,
      counts: { overdue: 0, needs_review: 0, filled: 1, on_approval: 1 } })
    const w = await mountCard()
    // реестр сессий открыт на сессиях запуска
    expect(adminSessionsApi.list).toHaveBeenCalledWith(
      expect.objectContaining({ launch_id: 7, page: 1, page_size: 50 }))
    expect(w.text()).toContain('Состав запуска')
    // сводка: только цифры; «Заданий открыто» — ссылкой в реестр заданий с фильтром по запуску
    expect(w.find('[data-testid="launch-count-employees"]').text()).toBe('3')
    expect(w.find('[data-testid="launch-count-tasks"]').attributes('to'))
      .toBe('/admin/assignments?launch_id=7')
    expect(w.find('[data-testid="launch-count-tasks"]').text()).toContain('Заданий открыто: 2')
    // счётчиков-фильтров над таблицей нет — сужение живёт в строке фильтров таблицы
    expect(w.find('[data-testid="launch-counters"]').exists()).toBe(false)
    expect(w.find('[data-testid="launch-count-filled"]').exists()).toBe(false)
    expect(w.find('[data-testid="launch-count-approval"]').exists()).toBe(false)

    // «Заполнено» — плашка с числом в строке фильтров реестра
    expect(w.find('[data-testid="filter-filled"]').text()).toBe('Заполнено · 1')
    await w.find('[data-testid="filter-filled"]').trigger('click')
    await settle()
    expect(adminSessionsApi.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ launch_id: 7, filled: true }))
    // «На утверждении» — та же строка фильтров
    await w.find('[data-testid="filter-on-approval"]').trigger('click')
    await settle()
    expect(adminSessionsApi.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ launch_id: 7, status: 'pending_approval', filled: true }))
    await w.find('[data-testid="filter-filled"]').trigger('click')
    await settle()
    expect(adminSessionsApi.list).toHaveBeenLastCalledWith(expect.not.objectContaining({
      filled: expect.anything() }))
  })

  it('пропущенные при запуске — строкой с причиной и ссылкой туда, где она решается', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    reassessmentMock.launchCard.mockResolvedValueOnce({
      ...(await reassessmentMock.launchCard()),
      skipped: [
        { employee_id: 5, name: 'Тестов Тест Тестович',
          block: { code: 'open_session', text: 'Открыта сессия #21',
                   available_from: null, session_id: 21, launch_id: 4, missing_types: null } },
        { employee_id: 6, name: 'Сидорова Сидор Сидоровна',
          block: { code: 'no_executors', text: 'нет ответственного: Харды',
                   available_from: null, session_id: null, launch_id: null,
                   missing_types: [{ type_code: 'hard', type_name: 'Харды', version_id: 33 },
                                   { type_code: 'soft', type_name: 'Софты', version_id: null }] } },
      ],
    } as LaunchCard)
    const w = await mountCard()
    const rows = w.findAll('[data-testid="launch-skipped-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toContain('Тестов Тест Тестович')
    // открытая сессия — в карточку её запуска
    expect(rows[0]!.find('[data-testid="launch-block-session-21"]').attributes('to'))
      .toBe('/admin/reassessment/4')
    // нет ответственного — в карточку матрицы, реестр версии открывается в ней сам;
    // тип без версии ссылки не имеет
    expect(rows[1]!.find('[data-testid="launch-block-assign-hard"]').attributes('to'))
      .toBe('/admin/schemas/33?registry=33')
    expect(rows[1]!.find('[data-testid="launch-block-assign-soft"]').exists()).toBe(false)
  })

  it('запуск оценки коллег: состав — задания запуска, счётчиков сессий нет', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    reassessmentMock.launchCard.mockResolvedValueOnce({
      ...(await reassessmentMock.launchCard()), kind: 'peer-review' } as LaunchCard)
    const w = await mountCard()
    expect(adminAssignmentsApi.list).toHaveBeenCalledWith(
      expect.objectContaining({ launch_id: 7, page: 1, page_size: 50 }))
    expect(w.text()).toContain('Задания запуска')
    // оценка коллег сессий не создаёт — счётчики заполнения и утверждения не показываются
    expect(w.find('[data-testid="launch-count-filled"]').exists()).toBe(false)
    expect(w.find('[data-testid="launch-count-approval"]').exists()).toBe(false)
  })

  it('отмена: имена открытых заданий в модалке; OK шлёт cancelLaunch(id) и перечитывает', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    vi.mocked(adminAssignmentsApi.list).mockResolvedValueOnce({
      total: 3, kind_titles: {}, counts: { overdue: 0 },
      items: [
        { id: 21, kind: '', kind_title: '', status: 'pending', due_date: null, overdue: false,
          blocked_reason: null, session_id: null,
          assignee: { id: 2, name: 'Рукля Рукля Рукляевна' },
          subject: { id: 5, name: 'Тестов Тест' }, context: {},
          created_at: null, done_at: null, launch_id: 7, progress: { matrices: [] } },
        { id: 22, kind: '', kind_title: '', status: 'notified', due_date: null, overdue: false,
          blocked_reason: null, session_id: null,
          assignee: { id: 9, name: 'Гриценко Ольга' },
          subject: { id: 6, name: 'Сидорова Сидор' }, context: {},
          created_at: null, done_at: null, launch_id: 7, progress: { matrices: [] } },
        { id: 23, kind: '', kind_title: '', status: 'done', due_date: null, overdue: false,
          blocked_reason: null, session_id: null,
          assignee: { id: 9, name: 'Гриценко Ольга' },
          subject: { id: 6, name: 'Сидорова Сидор' }, context: {},
          created_at: null, done_at: null, launch_id: 7, progress: { matrices: [] } },
      ],
    } as never)
    const w = await mountCard()
    const cardCalls = vi.mocked(reassessmentMock.launchCard).mock.calls.length
    await w.find('[data-testid="launch-cancel"]').trigger('click')
    await settle()
    // имена открытых заданий — запросом по запуску; выполненные в «Кого» не попадают
    expect(adminAssignmentsApi.list).toHaveBeenCalledWith({ launch_id: 7, page_size: 200 })
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      header: 'Отменить запуск #7?',
      message: expect.stringContaining('Открытые задания (2) отменяются; сессии без открытых заданий') }))
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('Кого затронет: Тестов Тест, Сидорова Сидор') }))

    expect(reassessmentApi.cancelLaunch).toHaveBeenCalledWith(7)
    // после отмены карточка перечитана
    expect(vi.mocked(reassessmentMock.launchCard).mock.calls.length).toBeGreaterThan(cardCalls)
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: 'Запуск #7 отменён' }))
  })

  it('отмена: отказ в модалке — cancelLaunch не уходит', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    confirmAsk.mockResolvedValueOnce(null)
    const w = await mountCard()
    await w.find('[data-testid="launch-cancel"]').trigger('click')
    await settle()
    expect(reassessmentApi.cancelLaunch).not.toHaveBeenCalled()
  })

  it('отменённый запуск: отмены нет, вместо неё — «Повторить запуск»', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    reassessmentMock.launchCard.mockResolvedValueOnce({
      ...(await reassessmentMock.launchCard()), status: 'cancelled' } as LaunchCard)
    const w = await mountCard()
    expect(w.find('[data-testid="launch-status"]').text()).toBe('отменён')
    expect(w.find('[data-testid="launch-cancel"]').exists()).toBe(false)
    const repeat = w.find('[data-testid="launch-repeat"]')
    expect(repeat.exists()).toBe(true)
    await repeat.trigger('click')
    await settle()
    expect(push).toHaveBeenCalledWith('/admin/reassessment/new?repeat=7')
  })
})

describe('LaunchWizardView: черновик запуска (заказчик 16.12)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
  })

  /** шаг 2 — «Показать» с фильтрами */
  async function show(w: ReturnType<typeof mount>) {
    await pick(w, 'filter-group', 'backend')
    await pick(w, 'filter-unit', 1)
    await w.find('[data-testid="filter-q"]').setValue('сидоров')
    await w.find('[data-testid="btn-show"]').trigger('click')
    await settle()
  }

  /** PrimeVue Select черновика по testid (без построчного mount-поиска) */
  async function pickDraft(w: ReturnType<typeof mount>, testid: string, value: unknown) {
    const sel = w.findAllComponents(Select).find((c) => c.attributes('data-testid') === testid)
    if (!sel) throw new Error(`Select ${testid} not found`)
    sel.vm.$emit('update:modelValue', value)
    await settle()
  }

  it('шаг 1: «Показать» уходит с телом фильтров и открывает черновик', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('[data-testid="wizard-step-2"]').exists()).toBe(false)
    await show(w)
    expect(reassessmentApi.preview).toHaveBeenCalledWith({
      functional_group: 'backend', org_unit_id: 1, q: 'сидоров',
      employee_ids: undefined, due_date: null, reason: null })
    expect(w.find('[data-testid="wizard-step-2"]').exists()).toBe(true)
    expect(w.find('[data-testid="wizard-launch-count"]').text()).toBe('2')
    expect(w.find('[data-testid="wizard-step-2"]').text()).toContain('из 4')
  })

  it('черновик: дедлайн в шапке; ответственные — селекты по умолчанию; состояния и причины', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    await show(w)
    const step2 = w.find('[data-testid="wizard-step-2"]')
    // дедлайн поднят в шапку шага — до таблицы
    const dueIdx = step2.html().indexOf('data-testid="filter-due"')
    const tableIdx = step2.html().indexOf('data-testid="wizard-rows"')
    expect(dueIdx).toBeGreaterThan(-1)
    expect(dueIdx).toBeLessThan(tableIdx)
    const table = w.find('[data-testid="wizard-rows"]')
    const text = table.text()
    // действующий по умолчанию — кого назначит система (первый способный)
    const sel = w.findAllComponents(Select)
      .find((c) => c.attributes('data-testid') === 'draft-responsible-101-hard')!
    expect(sel.props('modelValue')).toBe(9)
    expect(text).toContain('Гриценко Ольга')
    // состояния: запустится / пропущен с причиной / исключение оператора ещё не случилось
    expect(w.find('[data-testid="draft-state-101"]').text()).toBe('запустится')
    expect(w.find('[data-testid="draft-state-102"]').exists()).toBe(true)
    expect(text).toContain('свежая оценка')
    expect(text).toContain('Открыта сессия #21')
    // заблокированный системой: ни «Исключить», ни «Вернуть» — только «Убрать»
    expect(w.find('[data-testid="draft-exclude-103"]').exists()).toBe(false)
    expect(w.find('[data-testid="draft-return-103"]').exists()).toBe(false)
    expect(w.find('[data-testid="draft-remove-103"]').exists()).toBe(true)
    // «пропущен (причины — по этапам)»: всё вне запуска без блока (Новичков)
    expect(text).toContain('пропущен (причины — по этапам)')
    // у запускаемых «Исключить» есть
    expect(w.find('[data-testid="draft-exclude-101"]').exists()).toBe(true)
    // незавершённые прежние запуски — предупреждением со ссылкой
    const unfinished = w.find('[data-testid="previous-unfinished"]')
    expect(unfinished.text()).toContain('запуск #4')
    expect(unfinished.find('router-link').attributes('to')).toBe('/admin/reassessment/4')
  })

  it('исключение и возврат строки меняют тело запуска; заблокированный уходит — сервер запишет пропуск', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    await show(w)
    await w.find('[data-testid="draft-exclude-102"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="wizard-launch-count"]').text()).toBe('1')
    expect(w.find('[data-testid="btn-launch"]').text()).toContain('Запустить 1')
    expect(w.find('[data-testid="draft-return-102"]').exists()).toBe(true)

    await w.find('[data-testid="btn-launch"]').trigger('click')
    await settle()
    // включённые + заблокированный системой (его пропуск — в сводку запуска);
    // исключённая оператором строка не уходит
    expect(reassessmentApi.launch).toHaveBeenCalledWith({
      functional_group: null, org_unit_id: null, q: null,
      employee_ids: [101, 103], due_date: null, reason: null,
      responsibles: [{ employee_id: 101, type_code: 'hard', responsible_id: 9 }],
    })
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('пропущено: 3') }))

    await w.find('[data-testid="draft-return-102"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="wizard-launch-count"]').text()).toBe('2')
    await w.find('[data-testid="btn-launch"]').trigger('click')
    await settle()
    expect(reassessmentApi.launch).toHaveBeenLastCalledWith(expect.objectContaining({
      employee_ids: [101, 102, 103] }))
  })

  it('выбор действующего на месте уходит в тело запуска', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    await show(w)
    await pickDraft(w, 'draft-responsible-101-hard', 11)
    await w.find('[data-testid="btn-launch"]').trigger('click')
    await settle()
    expect(reassessmentApi.launch).toHaveBeenCalledWith(expect.objectContaining({
      responsibles: [{ employee_id: 101, type_code: 'hard', responsible_id: 11 }] }))
  })

  it('добавление сотрудника — превро по employee_ids, строка в черновике', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    await show(w)
    // ответ добавления — после «Показать»: мок на следующий вызов превью
    reassessmentMock.preview.mockResolvedValueOnce({
      selected: 1,
      created: { 'competency-self': 1, 'competency-manager-soft': 0, 'competency-manager-hard': 0 },
      skipped: {},
      no_assessor_details: {},
      rows: [{ employee_id: 105, name: 'Доднов Дод Додонович', org_unit: null,
               grade: 'Младший', create: true, block: null,
               parts: [{ stage: 'self', type_code: null, type_name: null, verdict: 'create',
                         executors: [], duplicate_id: null }] }],
    } as ReassessmentSummary)
    await pickDraft(w, 'draft-add', 105)
    // добавленный запрашивается один, независимо от фильтров шага 1
    expect(reassessmentApi.preview).toHaveBeenLastCalledWith({
      functional_group: null, org_unit_id: null, q: null, employee_ids: [105],
      due_date: null, reason: null })
    expect(w.find('[data-testid="wizard-rows"]').text()).toContain('Доднов Дод Додонович')
    expect(w.find('[data-testid="wizard-launch-count"]').text()).toBe('3')

    // «Убрать» — из черновика вовсе, без запроса
    await w.find('[data-testid="draft-remove-103"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="wizard-rows"]').text()).not.toContain('Бэкендов Борис')
    expect(w.find('[data-testid="wizard-launch-count"]').text()).toBe('3')
  })

  it('«Повторить запуск»: query repeat — карточка читается, превро по составу запуска', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    routeMock.query = { repeat: '8' }
    reassessmentMock.launchCard.mockResolvedValueOnce({
      ...(await reassessmentMock.launchCard()), status: 'completed',
      employee_ids: [201, 202] } as LaunchCard)
    reassessmentMock.preview.mockResolvedValueOnce({
      selected: 2,
      created: { 'competency-self': 2, 'competency-manager-soft': 0, 'competency-manager-hard': 0 },
      skipped: {},
      no_assessor_details: {},
      rows: [
        { employee_id: 201, name: 'Повторов Повтор', org_unit: null, grade: 'Младший',
          create: true, block: null,
          parts: [{ stage: 'self', type_code: null, type_name: null, verdict: 'create',
                    executors: [], duplicate_id: null }] },
        { employee_id: 202, name: 'Вторников Второй', org_unit: null, grade: 'Младший',
          create: false, block: { code: 'open_session', text: 'Открыта сессия #31',
                                  available_from: null, session_id: 31, launch_id: 9,
                                  missing_types: null },
          parts: [] },
      ],
    } as ReassessmentSummary)
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(reassessmentApi.launchCard).toHaveBeenCalledWith(8)
    // черновик повтора — без дедлайна и причин, по сотрудникам прежнего запуска
    expect(reassessmentApi.preview).toHaveBeenLastCalledWith({
      functional_group: null, org_unit_id: null, q: null, employee_ids: [201, 202],
      due_date: null, reason: null })
    expect(w.find('[data-testid="wizard-step-2"]').exists()).toBe(true)
    expect(w.find('[data-testid="wizard-rows"]').text()).toContain('Повторов Повтор')
    expect(w.find('[data-testid="wizard-launch-count"]').text()).toBe('1')
  })

  it('нет ответственного: назначенные без права — поимённо рядом с причиной (группа 7.4)', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    reassessmentMock.preview.mockResolvedValueOnce({
      selected: 0,
      created: { 'competency-self': 0, 'competency-manager-soft': 0, 'competency-manager-hard': 0 },
      skipped: {}, rows: [
        { employee_id: 103, name: 'Бэкендов Борис', org_unit: null, grade: 'Младший',
          create: false,
          block: { code: 'no_executors', text: 'Нет ответственного: Харды (hard) — назначить',
                   available_from: null, session_id: null, launch_id: null,
                   missing_types: [{ type_code: 'hard', type_name: 'Харды', version_id: 5 }] },
          parts: [] },
      ],
      no_assessor_details: { 'Бэкендов Борис': 'hard: Рукля Р.Р. (без права разметки)' },
    } as ReassessmentSummary)
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="btn-show"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="wizard-rows"]').text()).toContain('Нет ответственного: Харды (hard)')
    expect(w.find('[data-testid="wizard-no-assessor"]').text())
      .toContain('назначенные не могут оценивать: hard: Рукля Р.Р. (без права разметки)')
  })

  it('пустая выборка: объяснение вместо таблицы, запуск недоступен', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    reassessmentMock.preview.mockResolvedValueOnce({
      selected: 0,
      created: { 'competency-self': 0, 'competency-manager-soft': 0, 'competency-manager-hard': 0 },
      skipped: {}, no_assessor_details: {}, rows: [],
    })
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="btn-show"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="wizard-empty"]').text())
      .toContain('По заданным фильтрам сотрудников нет')
    expect(w.find('[data-testid="btn-launch"]').attributes('disabled')).toBeDefined()
  })

  it('минимальный период: bypass-строка; пересчёт по составу черновика; запускаются включённые с причиной', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    // смешанный скоуп: один создаётся, один упёрся в мин-период
    const blockedRows: ReassessmentSummary['rows'] = [
      { employee_id: 101, name: 'Тестов Тест Тестович', org_unit: null, grade: 'Младший',
        create: true,
        block: null,
        parts: [{ stage: 'self', type_code: null, type_name: null, verdict: 'create',
                  executors: [], duplicate_id: null }] },
      { employee_id: 103, name: 'Бэкендов Борис', org_unit: null, grade: 'Младший',
        create: false,
        block: { code: 'min_period', text: 'минимальный период не истёк — до 2030-01-01',
                 available_from: '2030-01-01', session_id: null, launch_id: null,
                 missing_types: null },
        parts: [] },
    ]
    // после пересчёта с причиной Бэкендов разблокирован
    const unblockedRows: ReassessmentSummary['rows'] = [
      { employee_id: 101, name: 'Тестов Тест Тестович', org_unit: null, grade: 'Младший',
        create: true,
        block: null,
        parts: [{ stage: 'self', type_code: null, type_name: null, verdict: 'create',
                  executors: [], duplicate_id: null }] },
      { employee_id: 103, name: 'Бэкендов Борис', org_unit: null, grade: 'Младший',
        create: true,
        block: null,
        parts: [{ stage: 'self', type_code: null, type_name: null, verdict: 'create',
                  executors: [], duplicate_id: null }] },
    ]
    reassessmentMock.preview
      .mockResolvedValueOnce({ selected: 1, created: { 'competency-self': 1 },
                               skipped: {}, no_assessor_details: {},
                               rows: blockedRows } as ReassessmentSummary)
      .mockResolvedValueOnce({ selected: 2, created: { 'competency-self': 2 },
                               skipped: {}, no_assessor_details: {},
                               rows: unblockedRows } as ReassessmentSummary)
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    await show(w)
    expect(w.find('[data-testid="bypass-row"]').exists()).toBe(true)

    await w.find('[data-testid="bypass-reason"]').setValue('  на повышение ')
    await w.find('[data-testid="bypass-preview"]').trigger('click')
    await settle()
    // пересчёт — по текущему составу черновика (оба остались в черновике)
    expect(reassessmentApi.preview).toHaveBeenLastCalledWith(expect.objectContaining({
      employee_ids: [101, 103], reason: 'на повышение' }))
    expect(w.find('[data-testid="draft-state-103"]').text()).toBe('запустится')

    await w.find('[data-testid="btn-launch"]').trigger('click')
    await settle()
    // включённые строки — с причиной админа
    expect(reassessmentApi.launch).toHaveBeenCalledWith(expect.objectContaining({
      employee_ids: [101, 103], reason: 'на повышение' }))
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('Запуск до срока, причина: на повышение') }))
  })

  it('дедлайн — локальная дата без сдвига в UTC; «Назад» возвращает к выборке', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="btn-show"]').trigger('click')
    await settle()
    const picker = w.findAllComponents(DatePicker)
      .find((c) => c.attributes('data-testid') === 'filter-due')!
    // локальная полночь 15.06.2030 в поясе восточнее UTC — ещё 14-е в UTC
    picker.vm.$emit('update:modelValue', new Date(2030, 5, 15))
    await settle()
    await w.find('[data-testid="btn-launch"]').trigger('click')
    await settle()
    expect(reassessmentApi.launch).toHaveBeenCalledWith(
      expect.objectContaining({ due_date: '2030-06-15' }))
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('Дедлайн: 2030-06-15') }))

    await w.find('[data-testid="btn-back"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="wizard-step-1"]').exists()).toBe(true)
  })
})
