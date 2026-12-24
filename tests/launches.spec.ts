import { SESSION_GOALS } from './goals'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import Select from 'primevue/select'
import MultiSelect from 'primevue/multiselect'
import DatePicker from 'primevue/datepicker'
import type { LaunchCard, LaunchPreviewRow, LaunchRow, ReassessmentSummary } from '../src/api/endpoints'

// change assessment-launch-linkage: запуск — сущность. Список (ReassessmentTab),
// карточка (LaunchView) и мастер (LaunchWizardView) — контур запуска переоценки.
// Мокается только API-слой: клики проверяются по уходящим запросам с точными телами.
const { reassessmentMock, registryMock, sessionsMock, confirmAsk, toastAdd, push, replace } = vi.hoisted(() => {
  const confirmAsk = vi.fn(async (): Promise<string | null> => 'ok')
  const toastAdd = vi.fn()
  const push = vi.fn()
  const replace = vi.fn(async () => undefined)
  const reassessmentMock = {
    launches: vi.fn(async (): Promise<{ items: LaunchRow[]; status_counts: Record<string, number> }> => ({
      items: [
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
      ],
      status_counts: { draft: 1, active: 2, completed: 3, cancelled: 4 },
    })),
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
      previous_unfinished: [{ launch_id: 4, source: 'schema_activation', open_count: 2, employee_ids: [101] }],
    })),
    launch: vi.fn(async (): Promise<ReassessmentSummary> => ({
      launch_id: 7, selected: 2, preexisting_open: 0,
      created: { 'competency-self': 1, 'competency-manager-soft': 0, 'competency-manager-hard': 1 },
      skipped: {},
      no_assessor_details: {},
    })),
    // черновики запуска (launch-drafts): автосохранение и повтор
    createDraft: vi.fn(async (): Promise<{ id: number; updated_at: string }> =>
      ({ id: 900, updated_at: '2026-12-16T10:00:00' })),
    saveDraft: vi.fn(async (): Promise<{ id: number; updated_at: string }> =>
      ({ id: 900, updated_at: '2026-12-16T10:01:00' })),
    deleteDraft: vi.fn(async () => undefined),
    repeatLaunch: vi.fn(async (): Promise<{ id: number }> => ({ id: 900 })),
    forceClose: vi.fn(),
  }
  const registryMock = {
    list: vi.fn(async () => ({
      total: 2, kind_titles: {}, counts: { overdue: 0 }, status_counts: {},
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
// адрес — реактивный: вкладки админки не перемонтируются; router.resolve — для
// ссылок в соседнюю вкладку; guard'ы мастера, afterEach и onError роутера
// перехватываются тестами закрытого мастера
const { routeMock, leaveGuardBox, updateGuardBox, afterEachBox, onErrorBox } = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  return {
    routeMock: reactive({ path: '/admin', query: {} as Record<string, string> }),
    leaveGuardBox: { guard: null as null | ((to?: unknown) => Promise<void>) },
    updateGuardBox: { guard: null as null | ((to?: unknown) => void) },
    afterEachBox: { hook: null as null | ((to: unknown, from: unknown, failure: unknown) => void) },
    onErrorBox: { hook: null as null | ((error: unknown, to: unknown) => void) },
  }
})

vi.mock('../src/api/endpoints', () => ({
  reassessmentApi: reassessmentMock,
  adminAssignmentsApi: registryMock,
  adminSessionsApi: sessionsMock,
  competenciesApi: {
    sessionGoals: vi.fn(async () => SESSION_GOALS),
    schemas: vi.fn(async () => ({ groups: [] })),
    schemasCoverage: vi.fn(async () => []),
  },
  dictionariesApi: { items: vi.fn(async () => []) },
  staffApi: {
    listEmployees: vi.fn(async () => [
      { id: 101, full_name: 'Тестов Тест Тестович', functional_group: 'backend' },
      { id: 102, full_name: 'Сидорова Сидор Сидоровна', functional_group: 'backend' },
      { id: 105, full_name: 'Доднов Дод Додонович', functional_group: 'backend' },
      { id: 106, full_name: 'Активов Акт Активович', functional_group: 'backend' },
    ]),
    orgUnits: vi.fn(async () => [{ id: 1, parent_id: null, name: 'Платформа', kind: 'dept', path: 'Платформа',
                                  level: 1, employees: 0, employees_total: 2 }]),
  },
  adminApi: { users: vi.fn(async () => [
    { id: 2, email: 'ruk@example.test', full_name: 'Рукля Рукля Рукляевна', role: 'line-manager',
      is_active: true, has_logged_in: true, employee_id: 2, position: '', team: '' },
  ]) },
  trackAction: vi.fn(),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push, replace, resolve: (href: string) => ({ href }),
                      // регистрация возвращает снятие хука — как настоящий
                      afterEach: (hook: (to: unknown, from: unknown, failure: unknown) => void) => {
                        afterEachBox.hook = hook
                        return () => { afterEachBox.hook = null }
                      },
                      onError: (hook: (error: unknown, to: unknown) => void) => {
                        onErrorBox.hook = hook
                        return () => { onErrorBox.hook = null }
                      } }),
  useRoute: () => routeMock,
  onBeforeRouteLeave: (guard: (to?: unknown) => Promise<void>) => { leaveGuardBox.guard = guard },
  onBeforeRouteUpdate: (guard: (to?: unknown) => void) => { updateGuardBox.guard = guard },
}))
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
import OrgUnitTreeSelect from '../src/components/OrgUnitTreeSelect.vue'
import { reassessmentApi, adminAssignmentsApi, adminSessionsApi } from '../src/api/endpoints'
import { labelFor, pageLabel } from '../src/composables/usePageLabel'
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

/** PrimeVue Select/MultiSelect: выбор = эмит update:modelValue (как выбрал пользователь) */
async function pick(w: ReturnType<typeof mount>, testid: string, value: unknown) {
  const sel = [...w.findAllComponents(Select), ...w.findAllComponents(MultiSelect)]
    .find((c) => c.attributes('data-testid') === testid)
  if (!sel) throw new Error(`Select ${testid} not found`)
  sel.vm.$emit('update:modelValue', value)
  await settle()
}

/** выбор подразделения — общим деревом (OrgUnitTreeSelect): наружу уходит id узла */
async function pickUnit(w: ReturnType<typeof mount>, testid: string, unitId: number) {
  const tree = w.findAllComponents(OrgUnitTreeSelect)
    .find((c) => c.attributes('data-testid') === testid)
  if (!tree) throw new Error(`OrgUnitTreeSelect ${testid} not found`)
  tree.vm.$emit('update:modelValue', unitId)
  await settle()
}

describe('ReassessmentTab: список запусков (assessment-launch-linkage)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
    pageLabel.value = null
  })

  it('строки — сводка запуска; «Открыть» в колонке действий — карточка, клик по строке ничего не открывает; «Создать запуск» — мастер', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    // первый запрос — все открытые статусы (Т12); числа статусов поля — сервер (Т9)
    expect(reassessmentApi.launches).toHaveBeenCalledWith(
      { kind: 'competency-reassessment', status: 'draft,active' })
    const statusField = w.findAllComponents(MultiSelect)
      .find((c) => c.attributes('data-testid') === 'launch-status-filter')!
    expect(statusField.props('options')).toEqual([
      { value: 'draft', label: 'черновик', count: 1 },
      { value: 'active', label: 'в работе', count: 2 },
      { value: 'completed', label: 'завершён', count: 3 },
      { value: 'cancelled', label: 'отменён', count: 4 },
    ])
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
    reassessmentMock.launches.mockResolvedValueOnce({
      items: [row(7, 'active'), row(8, 'completed')], status_counts: {} } as never)
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    const cancel = w.find('[data-testid="launch-cancel-7"]')
    expect(cancel.exists()).toBe(true)
    expect(cancel.attributes('aria-label')).toBe('Отменить запуск')
    expect(w.find('[data-testid="launch-cancel-8"]').exists()).toBe(false)

    await cancel.trigger('click')
    await settle()
    // причина — окном ReasonDialog (Ф6): слот называет запуск и объём каскада
    const dialog = w.findComponent({ name: 'ReasonDialog' })
    expect(dialog.exists()).toBe(true)
    const text = dialog.text()
    expect(text).toContain('запуск #7')
    expect(text).toContain('2 открытых задания')
    expect(text).toContain('Выполненные задания и оценки сохранятся')
    await dialog.vm.$emit('confirm', { reason: 'Запуск создан по ошибке', comment: 'не тот состав' })
    await settle()
    expect(reassessmentMock.cancelLaunch).toHaveBeenCalledTimes(1)
    expect(reassessmentMock.cancelLaunch).toHaveBeenCalledWith(7, 'Запуск создан по ошибке', 'не тот состав')
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: expect.stringContaining('Запусков отменено: 1 из 1') }))
  })

  // массовое действие списка запусков — отмена выбранных активных (тот же эндпоинт,
  // что кнопка карточки); подтвеждение называет запуски и объём до нажатия
  it('массовая отмена: галочки — только у активных; подтверждение называет запуски и числа; ОК — cancelLaunch по каждому, список перечитан', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    reassessmentMock.launches.mockResolvedValueOnce({
      items: [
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
      ],
      status_counts: {},
    } as never)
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

    // причина — то же окно ReasonDialog (Ф6): слот называет запуски и объём
    reassessmentMock.launches.mockClear()
    await w.find('[data-testid="bulk-cancel-launches"]').trigger('click')
    await settle()
    const massDlg = w.findAllComponents({ name: 'ReasonDialog' })
      .find((d) => d.props('visible') as boolean)!
    expect(massDlg).toBeTruthy()
    const massText = massDlg.text()
    expect(massText).toContain('запуски #7, #9')
    expect(massText).toContain('6 открытых заданий')
    expect(massText).toContain('сотрудников в запусках — 8')
    await massDlg.vm.$emit('confirm', { reason: 'Запуск создан по ошибке', comment: '' })
    await settle()
    expect(reassessmentMock.cancelLaunch).toHaveBeenCalledTimes(2)
    expect(reassessmentMock.cancelLaunch).toHaveBeenCalledWith(7, 'Запуск создан по ошибке', '')
    expect(reassessmentMock.cancelLaunch).toHaveBeenCalledWith(9, 'Запуск создан по ошибке', '')
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      severity: 'success',
      summary: 'Запусков отменено: 2 из 2 · заданий отменено: 4' }))
    // выбор снят, список перечитан — статусы свежие
    expect(reassessmentMock.launches).toHaveBeenCalled()
    expect(w.find('[data-testid="bulk-cancel-launches"]').exists()).toBe(false)
  })

  it('массовая отмена: сбой на втором запуске — ошибка показана, список перечитан, тост называет сделанную часть', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const base = (await reassessmentMock.launches()).items
    reassessmentMock.launches.mockResolvedValue({
      items: [base[0]!, { ...base[1]!, status: 'active' as const }],
      status_counts: {} })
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
    // причина — окном (Ф6); сбой на втором — ошибка тостит глобальный канал,
    // тост называет сделанную часть
    const dlg = w.findAllComponents({ name: 'ReasonDialog' })
      .find((d) => d.props('visible') as boolean)!
    await dlg.vm.$emit('confirm', { reason: 'Запуск создан по ошибке', comment: '' })
    await settle()
    expect(reassessmentMock.cancelLaunch).toHaveBeenCalledTimes(2)
    expect(reassessmentMock.cancelLaunch).toHaveBeenCalledWith(7, 'Запуск создан по ошибке', '')
    expect(reassessmentMock.launches).toHaveBeenCalled()
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: 'Запусков отменено: 1 из 2 · заданий отменено: 2' }))
  })

  it('фильтры — параметрами запроса; поиск с дебаунсом; пустой текст называет тип', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    reassessmentMock.launches.mockResolvedValueOnce({ items: [], status_counts: {} })
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    // по умолчанию выбраны открытые статусы: пустое состояние говорит, где остальное (К5)
    expect(w.find('[data-testid="launches-table-empty"]').text())
      .toBe('Нет запусков с выбранными статусами — снимите фильтр «Статус», чтобы увидеть все')

    // закрытый статус — тем же полем, одним значением
    await pick(w, 'launch-status-filter', ['completed'])
    expect(reassessmentApi.launches).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'completed' }))
    // очистка поля — параметра статуса нет: все статусы
    await pick(w, 'launch-status-filter', [])
    expect(reassessmentApi.launches).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: undefined }))
    await pickUnit(w, 'launch-unit-filter', 1)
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
    expect(reassessmentApi.launches).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'peer-review', status: 'draft,active' }))
  })

  it('«Повторить запуск» — иконка у завершённого/отменённого; серверный черновик, мастер открывается на нём', async () => {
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
    expect(reassessmentApi.repeatLaunch).toHaveBeenCalledWith(8)
    expect(push).toHaveBeenCalledWith('/admin/reassessment/new?draft=900')
    w.unmount()
  })

  it('строка черновика: статус «черновик», «Черновик #N», без галочки и без отмены; продолжить и удалить', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    reassessmentMock.launches.mockResolvedValueOnce({
      items: [
        { id: 12, kind: 'competency-reassessment', source: 'manual', cycle_id: null,
          created_at: '2026-12-16T09:00:00', due_date: '2030-06-15', cancelled_at: null,
          created_by: { id: 1, name: 'A' }, status: 'draft',
          counts: { employees: 3, sessions: 0, sessions_filled: 0, on_approval: 0,
                    tasks_open: 0, tasks_done: 0, tasks_total: 0 } },
      ],
      status_counts: {},
    } as never)
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    const text = w.find('[data-testid="launches-table"]').text()
    expect(w.find('[data-testid="launch-status-12"]').text()).toBe('черновик')
    expect(text).toContain('Черновик #12')
    expect(text).toContain('2030-06-15')
    expect(w.find('[data-testid="launch-filled-12"]').text()).toBe('—')
    expect(w.find('[data-testid="launch-tasks-12"]').text()).toBe('—')
    // черновик не выбирается галочкой и не отменяется/не повторяется
    expect(w.find('[data-testid="launches-table-check-12"]').exists()).toBe(false)
    expect(w.find('[data-testid="launch-cancel-12"]').exists()).toBe(false)
    expect(w.find('[data-testid="launch-repeat-12"]').exists()).toBe(false)
    expect(w.find('[data-testid="launch-open-12"]').exists()).toBe(false)
    // «Продолжить» — мастер с этим черновиком
    await w.find('[data-testid="launch-continue-12"]').trigger('click')
    await settle()
    expect(push).toHaveBeenCalledWith('/admin/reassessment/new?draft=12')

    // «Удалить» — подтверждение называет номер и необратимость; ОК — deleteDraft и перечитывание
    reassessmentMock.launches.mockClear()
    await w.find('[data-testid="launch-delete-12"]').trigger('click')
    await settle()
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      header: 'Удалить черновик #12?',
      message: expect.stringContaining('Настройки нельзя будет восстановить'),
      okLabel: 'Удалить черновик', danger: true }))
    expect(reassessmentApi.deleteDraft).toHaveBeenCalledWith(12)
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: 'Черновик #12 удалён' }))
    expect(reassessmentMock.launches).toHaveBeenCalled()
    // отказ — черновик на месте
    w.unmount()
  })

  it('фильтр статуса содержит «черновик» и уходит параметром запроса', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    await pick(w, 'launch-status-filter', ['draft'])
    expect(reassessmentApi.launches).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'draft' }))
    w.unmount()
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
    pageLabel.value = null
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

  // «Переходы» обещает журнал — без права чтения аудита его не показываем (D9)
  it('«Переходы →» в мете — за правом ROLE_R_AUDIT: без права ссылки нет, с правом — есть', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const no = await mountCard()
    expect(no.find('[data-testid="launch-transitions-link"]').exists()).toBe(false)
    no.unmount()
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT', 'ROLE_R_AUDIT'])
    const yes = await mountCard()
    expect(yes.find('[data-testid="launch-transitions-link"]').exists()).toBe(true)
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
    // открытая сессия — в карточку её запуска, в соседней вкладке (из черновика
    // и карточки не уводим, заказчик 16.12)
    const sessionLink = rows[0]!.find('[data-testid="launch-block-session-21"]')
    expect(sessionLink.attributes('href')).toBe('/admin/reassessment/4')
    expect(sessionLink.attributes('target')).toBe('_blank')
    expect(sessionLink.attributes('rel')).toBe('noopener')
    // нет ответственного — в карточку матрицы, реестр версии открывается в ней сам;
    // тип без версии ссылки не имеет
    expect(rows[1]!.find('[data-testid="launch-block-assign-hard"]').attributes('href'))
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
    // причина — окном ReasonDialog (Ф6): слот называет запуск и объём каскада
    const dlg = w.findAllComponents({ name: 'ReasonDialog' })
      .find((d) => d.props('visible') as boolean)!
    expect(dlg).toBeTruthy()
    expect(dlg.props('dictCode')).toBe('reassessment-cancel-reason')
    expect(dlg.text()).toContain('Запуск #7')
    expect(dlg.text()).toContain('открытые задания отменяются')

    await dlg.vm.$emit('confirm', { reason: 'Запуск создан по ошибке', comment: '' })
    await settle()
    expect(reassessmentApi.cancelLaunch).toHaveBeenCalledWith(7, 'Запуск создан по ошибке', '')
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

  it('отменённый запуск: отмены нет, вместо неё — «Повторить запуск» через серверный черновик', async () => {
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
    expect(reassessmentApi.repeatLaunch).toHaveBeenCalledWith(7)
    expect(push).toHaveBeenCalledWith('/admin/reassessment/new?draft=900')
    w.unmount()
  })

  it('карточка черновика — редирект в мастер на возобновление', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    reassessmentMock.launchCard.mockResolvedValueOnce({
      ...(await reassessmentMock.launchCard()), status: 'draft',
      employee_ids: [101, 102] } as LaunchCard)
    await mountCard()
    expect(replace).toHaveBeenCalledWith('/admin/reassessment/new?draft=7')
  })
})

describe('LaunchWizardView: черновик запуска (заказчик 16.12)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
    pageLabel.value = null
  })

  /** шаг 2 — «Показать» с фильтрами */
  async function show(w: ReturnType<typeof mount>) {
    await pick(w, 'filter-group', 'backend')
    await pickUnit(w, 'filter-unit', 1)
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
    expect(w.find('[data-testid="wizard-step-2"]').text()).toContain('из 2')
    // чистый черновик (заказчик 16.12): незапускаемые — не в таблице, а подсвечены
    // строкой «Не включены» со счётчиком по причинам
    const table = w.find('[data-testid="wizard-rows"]').text()
    expect(table).not.toContain('Бэкендов Борис')
    expect(table).not.toContain('Новичков Новый')
    const skippedNote = w.find('[data-testid="draft-skipped"]').text()
    expect(skippedNote).toContain('Не включены')
    expect(w.find('[data-testid="draft-skipped-count"]').text()).toBe('2')
    expect(skippedNote).toContain('открытая сессия ассесмента — 1')
    expect(skippedNote).toContain('свежая оценка — 1')
    // список запусков достижим по крошке-родителю каркаса; черновик ещё не создан —
    // страница зовёт себя для последней крошки («Perf Review › Запуски › Новый запуск»)
    expect(labelFor(routeMock.path)).toBe('Новый запуск')
    // «Показать» — первая правка с содержимым: черновик создаётся на сервере
    await settle(700)
    expect(reassessmentApi.createDraft).toHaveBeenCalledTimes(1)
    w.unmount()
  })

  it('черновик: срок выполнения — labeled-поле в шапке; ответственные — селекты по умолчанию; состояния и причины', async () => {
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
    // в таблице только запускаемые: состояние — запустится, у каждого «Исключить»;
    // этап, который не создаётся, — причиной в колонке ответственных
    expect(w.find('[data-testid="draft-state-101"]').text()).toBe('запустится')
    expect(w.find('[data-testid="draft-state-102"]').exists()).toBe(true)
    expect(text).toContain('свежая оценка')
    expect(w.find('[data-testid="draft-exclude-101"]').exists()).toBe(true)
    expect(w.find('[data-testid="draft-exclude-103"]').exists()).toBe(false)
    expect(w.find('[data-testid="draft-remove-103"]').exists()).toBe(false)
    // окно «Не включены»: кто и почему — причина с ссылкой на место решения
    expect(w.find('[data-testid="draft-skipped-dialog"]').exists()).toBe(false)
    await w.find('[data-testid="draft-skipped-open"]').trigger('click')
    await settle()
    const skippedDialog = w.find('[data-testid="draft-skipped-dialog"]')
    expect(skippedDialog.text()).toContain('Кто не включён в черновик')
    expect(skippedDialog.text()).toContain('Бэкендов Борис')
    expect(skippedDialog.text()).toContain('Открыта сессия #21')
    expect(skippedDialog.text()).toContain('Новичков Новый')
    expect(skippedDialog.text()).toContain('свежая оценка')
    // путь административного решения — назван (заказчик 16.12)
    expect(skippedDialog.text()).toContain('администратор закроет ту сессию с причиной')
    const blockLink = w.find('[data-testid="launch-block-session-21"]')
    expect(blockLink.attributes('href')).toBe('/admin/reassessment/4')
    expect(blockLink.attributes('target')).toBe('_blank')
    expect(blockLink.attributes('rel')).toBe('noopener')
    await w.find('[data-testid="draft-skipped-done"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="draft-skipped-dialog"]').exists()).toBe(false)
    // незавершённые прежние запуски — предупреждением (запуск не блокируют) со
    // ссылкой в соседней вкладке и именами сотрудников с незавершённой работой там
    const unfinished = w.find('[data-testid="previous-unfinished"]')
    expect(unfinished.text()).toContain('не блокируют')
    expect(unfinished.text()).toContain('запуск #4')
    expect(unfinished.text()).toContain('Тестов Тест Тестович')
    const prevLink = unfinished.find('a')
    expect(prevLink.attributes('href')).toBe('/admin/reassessment/4')
    expect(prevLink.attributes('target')).toBe('_blank')
    expect(prevLink.attributes('rel')).toBe('noopener')
    // состояние черновика сразу после правки — «Сохранение…» (дебаунс), затем «Сохранено»
    expect(w.find('[data-testid="draft-save-state"]').text()).toBe('Сохранение…')
    await settle(700)
    expect(reassessmentApi.createDraft).toHaveBeenCalledTimes(1)
    expect(w.find('[data-testid="draft-save-state"]').text()).toMatch(/^Сохранено в/)
    // адрес называет черновик — перезагрузка страницы открывает его же
    expect(replace).toHaveBeenCalledWith({ query: { draft: '900' } })
    w.unmount()
  })

  it('исключение и возврат строки меняют тело запуска; в теле — только включённые строки таблицы', async () => {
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
    // включённые строки таблицы; не включённые системы в теле нет (чистый черновик),
    // исключённая оператором строка не уходит; перед запуском черновик сохранён
    // и конвертируется — тело несёт draft_id
    expect(reassessmentApi.createDraft).toHaveBeenCalledTimes(1)
    expect(reassessmentApi.launch).toHaveBeenCalledWith({
      functional_group: null, org_unit_id: null, q: null,
      employee_ids: [101], due_date: null, reason: null, draft_id: 900,
      responsibles: [{ employee_id: 101, type_code: 'hard', responsible_id: 9 }],
    })
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('исключено оператором: 1') }))

    await w.find('[data-testid="draft-return-102"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="wizard-launch-count"]').text()).toBe('2')
    await w.find('[data-testid="btn-launch"]').trigger('click')
    await settle()
    expect(reassessmentApi.launch).toHaveBeenLastCalledWith(expect.objectContaining({
      employee_ids: [101, 102] }))
    w.unmount()
  })

  it('запуск не уходит, пока черновик не сохранился: сбой сохранения — мастер на месте, launch не звали', async () => {
    reassessmentMock.createDraft.mockRejectedValueOnce(new Error('boom'))
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    await show(w)
    await w.find('[data-testid="draft-exclude-102"]').trigger('click')
    await settle()
    await w.find('[data-testid="btn-launch"]').trigger('click')
    await settle()
    expect(reassessmentApi.createDraft).toHaveBeenCalledTimes(1)
    expect(reassessmentApi.launch).not.toHaveBeenCalled()
    expect(w.find('[data-testid="draft-save-state"]').text()).toBe('Не сохранено')
    expect(w.find('[data-testid="wizard-step-2"]').exists()).toBe(true)
    w.unmount()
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
    w.unmount()
    await settle(700)
  })

  it('добавление сотрудника — модалка по оргструктуре; кандидаты — только запускаемые; строка в черновике', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    await show(w)
    const row = (id: number, name: string, create = true): LaunchPreviewRow => ({
      employee_id: id, name, org_unit: null, grade: 'Младший', create,
      block: create ? null : { code: 'open_session', text: 'Открыта сессия #31', available_from: null,
                               session_id: 31, launch_id: 6, missing_types: null },
      parts: create
        ? [{ stage: 'self', type_code: null, type_name: null, verdict: 'create',
            executors: [], duplicate_id: null }]
        : [],
    })
    // окно при открытии спрашивает предпросмотр по всем активным вне черновика
    // (101, 102 — в таблице); добавленный запрашивается один — независимо от фильтров шага 1
    reassessmentMock.preview
      .mockResolvedValueOnce({ selected: 2, created: { 'competency-self': 1 },
                               skipped: {}, no_assessor_details: {},
                               rows: [row(105, 'Доднов Дод Додонович'),
                                      row(106, 'Активов Акт Активович', false)] } as ReassessmentSummary)
      .mockResolvedValueOnce({ selected: 1, created: { 'competency-self': 1 },
                               skipped: {}, no_assessor_details: {},
                               rows: [row(105, 'Доднов Дод Додонович')] } as ReassessmentSummary)
    await w.find('[data-testid="draft-add"]').trigger('click')
    await settle()
    const dialog = w.find('[data-testid="add-dialog"]')
    expect(dialog.exists()).toBe(true)
    expect(dialog.text()).toContain('Добавить сотрудников в черновик')
    expect(reassessmentApi.preview).toHaveBeenLastCalledWith({
      functional_group: null, org_unit_id: null, q: null, employee_ids: [105, 106],
      due_date: null, reason: null })
    // кандидаты — вне черновика и запускаемые; сотрудник в активной переоценке не
    // предлагается — окно называет, кого не показало и почему (заказчик 16.12)
    expect(w.find('[data-testid="add-dialog-add-105"]').exists()).toBe(true)
    expect(w.find('[data-testid="add-dialog-add-106"]').exists()).toBe(false)
    // в таблице кандидатов его нет — только имя в подсветке «Не показаны»
    expect(w.find('[data-testid="add-dialog-rows"]').text()).not.toContain('Активов Акт Активович')
    expect(dialog.text()).toContain('Не показаны')
    expect(dialog.text()).toContain(': Активов Акт Активович')
    expect(w.find('[data-testid="add-dialog"] [data-testid="draft-skipped-count"]').text()).toBe('1')
    expect(dialog.text()).toContain('открытая сессия ассесмента — 1')
    expect(w.find('[data-testid="add-dialog-add-101"]').exists()).toBe(false)
    await w.find('[data-testid="add-dialog-add-105"]').trigger('click')
    await settle()
    expect(reassessmentApi.preview).toHaveBeenLastCalledWith({
      functional_group: null, org_unit_id: null, q: null, employee_ids: [105],
      due_date: null, reason: null })
    expect(w.find('[data-testid="wizard-rows"]').text()).toContain('Доднов Дод Додонович')
    expect(w.find('[data-testid="wizard-launch-count"]').text()).toBe('3')
    // добавленный исчез из модалки (теперь он в черновике)
    expect(w.find('[data-testid="add-dialog-add-105"]').exists()).toBe(false)
    // «Готово» закрывает модалку, черновик остаётся
    await w.find('[data-testid="add-dialog-done"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="add-dialog"]').exists()).toBe(false)
    expect(w.find('[data-testid="wizard-rows"]').text()).toContain('Доднов Дод Додонович')

    // «Убрать» — из черновика вовсе, без запроса
    await w.find('[data-testid="draft-remove-101"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="wizard-rows"]').text()).not.toContain('Тестов Тест Тестович')
    expect(w.find('[data-testid="wizard-launch-count"]').text()).toBe('2')
    // состав автосохранением уходит на сервер двумя списками: строки таблицы (их
    // сервер проверяет) и не включённые системой. Под нагрузкой полного гейта таймер
    // автосохранения (600 мс) успевал уйти до «Убрать»: черновик создаётся с прежним
    // составом, а правка доезжает сохранением — сверяем последнее отправленное тело
    await vi.waitFor(() => {
      // стабы объявлены без параметров — тело запроса достаём из фактического вызова
      type Sent = [{ selection: { employee_ids: number[] }; skipped_ids: number[] }]
      const created = (reassessmentMock.createDraft.mock.calls.at(-1) as unknown as Sent | undefined)?.[0]
      const saved = (reassessmentMock.saveDraft.mock.calls.at(-1) as unknown as [number, Sent[0]] | undefined)?.[1]
      expect(saved ?? created).toMatchObject({
        selection: expect.objectContaining({ employee_ids: [102, 105] }),
        skipped_ids: [103, 104] })
    }, { timeout: 3000 })
    expect(reassessmentApi.createDraft).toHaveBeenCalledTimes(1)
    w.unmount()
  })

  it('возобновление черновика (?draft=ID): поля шага 1 и настройки строк из сохранённого, шаг 2 сразу', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    routeMock.query = { draft: '12' }
    // сервер возвращает только запрошенных — 104 в сохранённом составе нет
    reassessmentMock.preview.mockResolvedValueOnce({ ...(await reassessmentMock.preview()),
      rows: (await reassessmentMock.preview()).rows!.filter((r) => r.employee_id !== 104) })
    reassessmentMock.launchCard.mockResolvedValueOnce({
      ...(await reassessmentMock.launchCard()),
      // черновик хранит два списка: строки таблицы (101, 102 — 102 исключён, поэтому
      // «к запуску» без него) и не включённых (103 — открытая сессия)
      id: 12, status: 'draft', employee_ids: [101],
      selection: { functional_group: 'backend', org_unit_id: 1, q: 'сидоров',
                   employee_ids: [101, 102], due_date: '2030-06-15', reason: 'особый случай' },
      skipped_ids: [103],
      excluded: [102],
      responsibles: [{ employee_id: 101, type_code: 'hard', responsible_id: 11 }],
    } as LaunchCard)
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(reassessmentApi.launchCard).toHaveBeenCalledWith(12)
    // пересчёт — по обоим спискам черновика (строки и не включённые), с сохранёнными
    // сроком и причиной
    expect(reassessmentApi.preview).toHaveBeenLastCalledWith({
      functional_group: null, org_unit_id: null, q: null, employee_ids: [101, 102, 103],
      due_date: '2030-06-15', reason: 'особый случай' })
    // не включённый — подсвечен, в таблице его нет
    expect(w.find('[data-testid="draft-skipped-count"]').text()).toBe('1')
    expect(w.find('[data-testid="wizard-rows"]').text()).not.toContain('Бэкендов Борис')
    // шаг 2 открыт сразу, страница называет черновик для крошки каркаса
    expect(w.find('[data-testid="wizard-step-2"]').exists()).toBe(true)
    expect(labelFor(routeMock.path)).toBe('Черновик #12')
    // срок — из выборки (блок параметров шага 2)
    expect(w.findAllComponents(DatePicker)
      .find((c) => c.attributes('data-testid') === 'filter-due')!.props('modelValue'))
      .toEqual(new Date(2030, 5, 15))
    // исключение и выбранный действующий — из сохранённых настроек; исключённый
    // остаётся строкой черновика — его можно вернуть
    expect(w.find('[data-testid="draft-state-101"]').text()).toBe('запустится')
    expect(w.find('[data-testid="wizard-rows"]').text()).toContain('исключён оператором')
    expect(w.find('[data-testid="draft-return-102"]').exists()).toBe(true)
    const resp = w.findAllComponents(Select)
      .find((c) => c.attributes('data-testid') === 'draft-responsible-101-hard')!
    expect(resp.props('modelValue')).toBe(11)
    // «Назад»: фильтры шага 1 восстановлены из выборки
    await w.find('[data-testid="btn-back"]').trigger('click')
    await settle()
    const groupSel = w.findAllComponents(Select)
      .find((c) => c.attributes('data-testid') === 'filter-group')!
    expect(groupSel.props('modelValue')).toBe('backend')
    const unitSel = w.findAllComponents(OrgUnitTreeSelect)
      .find((c) => c.attributes('data-testid') === 'filter-unit')!
    expect(unitSel.props('modelValue')).toBe(1)
    expect((w.find('[data-testid="filter-q"]').element as HTMLInputElement).value).toBe('сидоров')
    // возобновление — не правка: сохранение не запускается
    await settle(700)
    expect(reassessmentApi.createDraft).not.toHaveBeenCalled()
    expect(reassessmentApi.saveDraft).not.toHaveBeenCalled()
    w.unmount()
  })

  it('некому оценивать: причина — правда о реестре, одной фразой, со ссылкой в реестр (группа 7.4, заказчик 17.12)', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    reassessmentMock.preview.mockResolvedValueOnce({
      selected: 0,
      created: { 'competency-self': 0, 'competency-manager-soft': 0, 'competency-manager-hard': 0 },
      skipped: {}, rows: [
        { employee_id: 103, name: 'Бэкендов Борис', org_unit: null, grade: 'Младший',
          create: false,
          // текст строит сервер: в реестре человек стоит, но оценить не может
          block: { code: 'no_executors',
                   text: 'Некому оценивать: Харды (hard): Рукля Р.Р. (без права разметки) — назначить',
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
    // сотрудник, которого некому оценивать, — не в таблице, а в «Не включены» (чистый черновик)
    expect(w.find('[data-testid="wizard-rows"]').text()).not.toContain('Бэкендов Борис')
    // счётчик причин не врёт «нет назначенного»: в реестре ответственный стоит
    expect(w.find('[data-testid="draft-skipped"]').text())
      .toContain('нет исполнителя оценки по типу — 1')
    await w.find('[data-testid="draft-skipped-open"]').trigger('click')
    await settle()
    const dialog = w.find('[data-testid="draft-skipped-dialog"]')
    // одна фраза причины: кто стоит в реестре и почему не оценивает
    expect(dialog.text()).toContain(
      'Некому оценивать: Харды (hard): Рукля Р.Р. (без права разметки) — назначить')
    expect(dialog.text()).not.toContain('Нет ответственного')
    expect(w.find('[data-testid="wizard-no-assessor"]').exists()).toBe(false)
    // назначить ответственного — ссылкой в соседнюю вкладку
    const assign = w.find('[data-testid="launch-block-assign-hard"]')
    expect(assign.attributes('target')).toBe('_blank')
    expect(assign.attributes('rel')).toBe('noopener')
    w.unmount()
    await settle(700)
  })

  it('возобновление: состав пересчитан по актуальным данным — изменившееся деление сохраняется', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    routeMock.query = { draft: '13' }
    reassessmentMock.launchCard.mockResolvedValueOnce({
      ...(await reassessmentMock.launchCard()),
      // сохранено: строки 101, 102, 103; с тех пор у 102 открылась сессия
      id: 13, status: 'draft', employee_ids: [101, 102, 103],
      selection: { functional_group: null, org_unit_id: null, q: null,
                   employee_ids: [101, 102, 103], due_date: null, reason: null },
      skipped_ids: [], excluded: [], responsibles: [],
    } as LaunchCard)
    const base = (await reassessmentMock.preview()).rows!
    reassessmentMock.preview.mockResolvedValueOnce({ ...(await reassessmentMock.preview()),
      rows: base.filter((r) => r.employee_id !== 104).map((r) => r.employee_id === 102
        ? { ...r, create: false,
            block: { code: 'open_session', text: 'Открыта сессия #35', available_from: null,
                     session_id: 35, launch_id: 8, missing_types: null }, parts: [] }
        : r) })
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(reassessmentApi.preview).toHaveBeenLastCalledWith(expect.objectContaining({
      employee_ids: [101, 102, 103] }))
    // 102 ушёл из таблицы в «Не включены» — сотруднику с открытой сессией запуск не грозит
    expect(w.find('[data-testid="draft-state-102"]').exists()).toBe(false)
    expect(w.find('[data-testid="wizard-launch-count"]').text()).toBe('1')
    expect(w.find('[data-testid="draft-skipped-count"]').text()).toBe('2')
    expect(w.find('[data-testid="draft-skipped"]').text()).toContain('открытая сессия ассесмента — 2')
    // новое деление сохранено тем же черновиком
    await settle(700)
    expect(reassessmentApi.saveDraft).toHaveBeenCalledTimes(1)
    expect(reassessmentApi.saveDraft).toHaveBeenCalledWith(13, expect.objectContaining({
      selection: expect.objectContaining({ employee_ids: [101] }),
      skipped_ids: [102, 103] }))
    expect(reassessmentApi.createDraft).not.toHaveBeenCalled()
    w.unmount()
  })

  it('«Пересчитать»: ставший запускаемым возвращается в таблицу — пересчёт по обоим спискам', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const base = (await reassessmentMock.preview()).rows!
    const blocked = (id: number, name: string): LaunchPreviewRow => ({
      employee_id: id, name, org_unit: null, grade: 'Младший', create: false,
      block: { code: 'open_session', text: 'Открыта сессия #21', available_from: null,
               session_id: 21, launch_id: 4, missing_types: null },
      parts: [],
    })
    const create = (id: number, name: string): LaunchPreviewRow => ({
      employee_id: id, name, org_unit: null, grade: 'Младший', create: true, block: null,
      parts: [{ stage: 'self', type_code: null, type_name: null, verdict: 'create',
                executors: [], duplicate_id: null }],
    })
    const summary = await reassessmentMock.preview()
    reassessmentMock.preview
      .mockResolvedValueOnce({ ...summary,
                               rows: [create(101, 'Тестов Тест Тестович'), blocked(103, 'Бэкендов Борис')] })
      // администратор закрыл прежнюю сессию — после пересчёта Бэкендов запускаем
      .mockResolvedValueOnce({ ...summary,
                               rows: [create(101, 'Тестов Тест Тестович'), create(103, 'Бэкендов Борис')] })
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="btn-show"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="wizard-launch-count"]').text()).toBe('1')
    expect(w.find('[data-testid="draft-skipped-count"]').text()).toBe('1')
    await w.find('[data-testid="draft-skipped-recalc"]').trigger('click')
    await settle()
    expect(reassessmentApi.preview).toHaveBeenLastCalledWith(expect.objectContaining({
      employee_ids: [101, 103] }))
    expect(w.find('[data-testid="draft-state-103"]').text()).toBe('запустится')
    expect(w.find('[data-testid="wizard-launch-count"]').text()).toBe('2')
    expect(w.find('[data-testid="draft-skipped"]').exists()).toBe(false)
    w.unmount()
    await settle(700)
  })

  it('пустая выборка: объяснение вместо таблицы, запуск недоступен; черновик не создаётся без содержимого', async () => {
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
    // правка без содержимого (состав пуст) — черновик на сервере не создаётся
    await settle(700)
    expect(reassessmentApi.createDraft).not.toHaveBeenCalled()
    w.unmount()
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
    w.unmount()
  })

  it('«Показать» у существующего черновика — подтверждение пересборки; отказ ничего не меняет', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    await show(w)
    await settle(700) // первый «Показать» создал черновик без подтверждения
    expect(reassessmentApi.createDraft).toHaveBeenCalledTimes(1)
    await w.find('[data-testid="btn-back"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="wizard-step-1"]').exists()).toBe(true)
    // фильтры шага 1 восстановлены (не сбрасывались)
    const groupSel = w.findAllComponents(Select)
      .find((c) => c.attributes('data-testid') === 'filter-group')!
    expect(groupSel.props('modelValue')).toBe('backend')

    // отказ — пересборки нет, превью не уходит
    confirmAsk.mockResolvedValueOnce(null)
    await w.find('[data-testid="btn-show"]').trigger('click')
    await settle()
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      header: 'Пересобрать черновик по фильтрам?',
      message: expect.stringContaining('Настройки строк будут сброшены'),
      okLabel: 'Пересобрать' }))
    expect(w.find('[data-testid="wizard-step-1"]').exists()).toBe(true)
    expect(reassessmentApi.preview).toHaveBeenCalledTimes(1)

    // ОК — пересборка: превью по фильтрам шага 1, состав заново, настройки строк сброшены
    await w.find('[data-testid="btn-show"]').trigger('click')
    await settle()
    expect(reassessmentApi.preview).toHaveBeenCalledTimes(2)
    expect(reassessmentApi.preview).toHaveBeenLastCalledWith(expect.objectContaining({
      functional_group: 'backend', org_unit_id: 1, q: 'сидоров' }))
    expect(w.find('[data-testid="wizard-step-2"]').exists()).toBe(true)
    w.unmount()
    await settle(700)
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
    w.unmount()
    await settle(700)
  })
})

describe('LaunchWizardView: автосохранение черновика (launch-drafts, заказчик 16.12)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  /** с фейковыми таймерами свой «settle»: промисы и таймеры вперёд */
  async function tick(ms = 20) {
    await vi.advanceTimersByTimeAsync(ms)
  }

  async function show(w: ReturnType<typeof mount>) {
    const sel = w.findAllComponents(Select)
      .find((c) => c.attributes('data-testid') === 'filter-group')!
    sel.vm.$emit('update:modelValue', 'backend')
    await tick()
    await w.find('[data-testid="btn-show"]').trigger('click')
    await tick()
  }

  it('первая правка с содержимым создаёт черновик точным телом, дальше — обновления тем же телом настроек', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await tick()
    await show(w)
    // дебаунс: правка ещё не ушла
    expect(reassessmentApi.createDraft).not.toHaveBeenCalled()
    expect(w.find('[data-testid="draft-save-state"]').text()).toBe('Сохранение…')
    await tick(600)
    expect(reassessmentApi.createDraft).toHaveBeenCalledTimes(1)
    expect(reassessmentApi.createDraft).toHaveBeenCalledWith({
      selection: { functional_group: 'backend', org_unit_id: null, q: null,
                   employee_ids: [101, 102], due_date: null, reason: null },
      skipped_ids: [103, 104],
      excluded: [], responsibles: [] })
    expect(w.find('[data-testid="draft-save-state"]').text()).toMatch(/^Сохранено в \d{2}:\d{2}$/)

    // исключение строки — обновление существующего черновика
    await w.find('[data-testid="draft-exclude-102"]').trigger('click')
    await tick(600)
    expect(reassessmentApi.saveDraft).toHaveBeenCalledTimes(1)
    expect(reassessmentApi.saveDraft).toHaveBeenCalledWith(900, {
      selection: { functional_group: 'backend', org_unit_id: null, q: null,
                   employee_ids: [101, 102], due_date: null, reason: null },
      skipped_ids: [103, 104],
      excluded: [102], responsibles: [] })
    // изменение срока уходит тем же обновлением
    reassessmentMock.saveDraft.mockClear()
    const picker = w.findAllComponents(DatePicker)
      .find((c) => c.attributes('data-testid') === 'filter-due')!
    picker.vm.$emit('update:modelValue', new Date(2030, 5, 15))
    await tick(600)
    expect(reassessmentMock.saveDraft).toHaveBeenCalledWith(900, expect.objectContaining({
      selection: expect.objectContaining({ due_date: '2030-06-15' }) }))
    w.unmount()
    await tick(700)
  })

  it('уход из мастера дожидается сохранения: guard ушёл — черновик сохранён до таймера', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await tick()
    await show(w)
    await w.find('[data-testid="draft-exclude-102"]').trigger('click')
    // route leave до истечения дебаунса — flush немедленно
    await leaveGuardBox.guard!()
    expect(reassessmentApi.createDraft).toHaveBeenCalledTimes(1)
    expect(w.find('[data-testid="draft-save-state"]').text()).toMatch(/^Сохранено в/)
    w.unmount()
    await tick(700)
  })

  it('beforeunload — сохранение уходит немедленно', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await tick()
    await show(w)
    await w.find('[data-testid="draft-exclude-102"]').trigger('click')
    window.dispatchEvent(new Event('beforeunload'))
    await tick(0)
    expect(reassessmentApi.createDraft).toHaveBeenCalledTimes(1)
    w.unmount()
    await tick(700)
  })

  it('ошибка сохранения — «Не сохранено», следующая правка повторяет попытку (не теряется молча)', async () => {
    reassessmentMock.createDraft.mockRejectedValueOnce(new Error('boom'))
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await tick()
    await show(w)
    await tick(600)
    expect(reassessmentApi.createDraft).toHaveBeenCalledTimes(1)
    expect(w.find('[data-testid="draft-save-state"]').text()).toBe('Не сохранено')
    // следующая правка — повтор создания (id так и не получен)
    await w.find('[data-testid="draft-exclude-102"]').trigger('click')
    await tick(600)
    expect(reassessmentApi.createDraft).toHaveBeenCalledTimes(2)
    expect(w.find('[data-testid="draft-save-state"]').text()).toMatch(/^Сохранено в/)
    w.unmount()
    await tick(700)
  })
})

describe('LaunchWizardView: закрытый мастер адрес не трогает (reassessment-wizard-late-replace)', () => {
  // упавший тест не оставляет смонтированный мастер: его beforeunload-обработчик при
  // перемешанном порядке (sequence.shuffle) звал бы сохранение в чужом тесте
  const mounted: ReturnType<typeof mount>[] = []
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
    afterEachBox.hook = null
    onErrorBox.hook = null
    vi.useFakeTimers()
  })
  afterEach(async () => {
    mounted.splice(0).forEach((w) => w.unmount())
    await tick(700)
    vi.useRealTimers()
  })

  async function tick(ms = 20) {
    await vi.advanceTimersByTimeAsync(ms)
  }

  async function show(w: ReturnType<typeof mount>) {
    const sel = w.findAllComponents(Select)
      .find((c) => c.attributes('data-testid') === 'filter-group')!
    sel.vm.$emit('update:modelValue', 'backend')
    await tick()
    await w.find('[data-testid="btn-show"]').trigger('click')
    await tick()
  }

  // ответ создания пришёл после начала ухода: replace в полёте ухода отменял его,
  // после ухода вписывал ?draft=N в чужой адрес

  /** мастер на шаге 2; ответ создания черновика держим: pending.answer отпускает */
  async function mountWithPendingCreate() {
    const pending: { answer?: (v: { id: number; updated_at: string }) => void } = {}
    reassessmentMock.createDraft.mockImplementationOnce(() => new Promise((r) => { pending.answer = r }))
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    mounted.push(w)
    await tick()
    await show(w)
    return { w, pending }
  }

  const created = { id: 777, updated_at: '2026-12-24T10:00:00' }

  it('ответ создания пришёл после начала ухода — адрес не тронут', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const { pending } = await mountWithPendingCreate()
    // ушли с несохранённой первой правкой: guard дожидается создания черновика
    const leaving = leaveGuardBox.guard!({ path: '/dashboard' })
    await tick()
    expect(reassessmentApi.createDraft).toHaveBeenCalledTimes(1)
    pending.answer!(created)
    await leaving
    await tick()
    expect(replace).not.toHaveBeenCalled()
  })

  it('уход не состоялся (afterEach с неудачей по той же навигации) — мастер снова открыт: поздний ответ называет адрес',
    async () => {
      setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
      const { pending } = await mountWithPendingCreate()
      const away = { path: '/dashboard' }
      const leaving = leaveGuardBox.guard!(away)
      await tick()
      afterEachBox.hook!(away, {}, {})
      pending.answer!(created)
      await leaving
      await tick()
      expect(replace).toHaveBeenCalledWith({ query: { draft: '777' } })
    })

  it('уход упал исключением в гварде (onError) — мастер снова открыт: поздний ответ называет адрес', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const { pending } = await mountWithPendingCreate()
    const away = { path: '/dashboard' }
    const leaving = leaveGuardBox.guard!(away)
    await tick()
    onErrorBox.hook!(new Error('гвард упал'), away)
    pending.answer!(created)
    await leaving
    await tick()
    expect(replace).toHaveBeenCalledWith({ query: { draft: '777' } })
  })

  it('отменённый уход чужой навигацией не открывает мастера: afterEach той, прежней, — не по той', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const { pending } = await mountWithPendingCreate()
    // ушли (A) — и тут же ушли ещё раз (B): A отменена навигацией B, её неудача не моя
    const first = { path: '/dashboard' }
    const leaving = leaveGuardBox.guard!(first)
    await tick()
    leaveGuardBox.guard!({ path: '/my-review' })
    afterEachBox.hook!(first, {}, {})
    pending.answer!(created)
    await leaving
    await tick()
    expect(replace).not.toHaveBeenCalled()
  })

  it('соседняя вкладка админки — уход (update того же роут-рекорда): поздний ответ адрес не трогает',
    async () => {
      setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
      const { pending } = await mountWithPendingCreate()
      updateGuardBox.guard!({ params: { section: 'reassessment', id: undefined } })
      await tick(600)
      pending.answer!(created)
      await tick()
      expect(replace).not.toHaveBeenCalled()
    })

  it('ушёл, пока идёт запуск, — на карточку не уводит', async () => {
    let answer!: (v: ReassessmentSummary) => void
    reassessmentMock.launch.mockImplementationOnce(() => new Promise((r) => { answer = r }))
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    mounted.push(w)
    await tick()
    await show(w)
    await tick(600) // черновик создан
    await w.find('[data-testid="btn-launch"]').trigger('click')
    await tick()
    expect(reassessmentApi.launch).toHaveBeenCalledTimes(1)
    // запрос запуска в полёте — уходим
    await leaveGuardBox.guard!({ path: '/dashboard' })
    answer({ launch_id: 7, selected: 2, preexisting_open: 0,
             created: { 'competency-self': 1, 'competency-manager-soft': 0, 'competency-manager-hard': 1 },
             skipped: {}, no_assessor_details: {} })
    await tick()
    expect(replace).not.toHaveBeenCalledWith('/admin/reassessment/7')
  })
})
