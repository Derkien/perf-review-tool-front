import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h } from 'vue'
import type { ReassessmentSummary } from '../src/api/endpoints'

// мок API-слоя контура заданий (vi.hoisted: фабрика vi.mock поднимается вверх файла)
const { reassessmentMock, registryMock, confirmAsk, toastAdd, registryRow, sessionsMock } = vi.hoisted(() => {
  // подтверждение и тост — именованные моки: тесты читают, что модалка сказала
  // до нажатия и что сообщение назвало после
  const confirmAsk = vi.fn(async () => 'ok' as const)
  const toastAdd = vi.fn()
  const reassessmentMock = {
    // ключи created/skipped — динамические (типы реестра, причины отсеивания)
    preview: vi.fn(async (): Promise<ReassessmentSummary> => ({
      selected: 3, freshness_days: 30,
      created: { 'competency-self': 2, 'competency-manager-soft': 1, 'competency-manager-hard': 0 },
      no_assessor_details: {}, skipped: { 'свежая оценка': ['Петров П.П.'] },
      previous_unfinished: [{ launch_id: 4, source: 'schema_activation', open_count: 2 }],
    })),
    launch: vi.fn(async () => ({
      launch_id: 7, selected: 3, preexisting_open: 1, freshness_days: 30,
      created: { 'competency-self': 2, 'competency-manager-soft': 1, 'competency-manager-hard': 0 },
      no_assessor_details: {}, skipped: {},
    })),
    launches: vi.fn(async () => [{
      launch_id: 7, kind: 'competency-reassessment', source: 'cycle_start', cycle_id: 3,
      created_at: '2026-11-01T10:00:00', cancelled_at: null, session_count: 2,
      counts: { done: 1, open: 2, cancelled: 0 },
      unfinished: [{
        assignment_id: 11, kind: 'competency-manager', matrix_kind: 'soft',
        assignee: { id: 2, name: 'Рукль Р.Р.' }, subject: { id: 5, name: 'Иванов И.И.' },
        grade: 'Старший 1', due_date: '2026-11-05', overdue: true,
        progress: { matrices: [{ kind: 'soft', specialty: 'backend', version: 2,
                                 matrix_id: 9, covered: 2, total: 5, complete: false }] },
      }],
    }]),
    cancelLaunch: vi.fn(async () => ({ ok: true, cancelled: 2 })),
    forceClose: vi.fn(async () => ({ system_marks: 3, assessed_on: '2026-11-10',
                                     closed_assignments: [11], side_closed: false,
                                     session_status: 'open' })),
  }
  const registryRow = (over: Record<string, unknown>) => ({
    id: 21, kind: 'competency-self', kind_title: 'Самооценка компетенций',
    status: 'notified', due_date: '2026-11-20', overdue: false,
    session_id: 6,
    assignee: { id: 5, name: 'Иванов И.И.' }, subject: { id: 5, name: 'Иванов И.И.' },
    context: {}, created_at: '2026-11-01T10:00:00', done_at: null, launch_id: 7,
    progress: { matrices: [] }, ...over,
  })
  const registryMock = {
    list: vi.fn(async () => ({
      total: 2, kind_titles: { 'competency-self': 'Самооценка компетенций' },
      items: [
        registryRow({}),
        registryRow({ id: 22, kind: 'peer-review', kind_title: 'Оценка коллеги',
                       status: 'done', done_at: '2026-11-03T09:00:00',
                       subject: { id: 6, name: 'Сидоров С.С.' } }),
      ],
    })),
    cancel: vi.fn(async () => ({ ok: true, sessions_cancelled: [] })),
    remind: vi.fn(async () => ({ ok: true, sent: 1 })),
    bulk: vi.fn(async () => ({ ok: true, requested: 1, applied: 1, sessions_cancelled: [] })),
  }
  // состав запуска — строки реестра сессий с заданиями по этапам (launch-linkage)
  const sessionsMock = {
    list: vi.fn(async () => ({
      total: 2,
      items: [
        { id: 31, employee: { id: 5, full_name: 'Иванов И.И.' }, org_unit: null, goal: 'regular',
          status: 'open', deadline: '2026-11-30', overdue: false, deadline_changes: 0,
          last_extension: null, matrices: [{ id: 9, type_code: 'soft', version: 2 }],
          self_marks: 2, manager_marks: 0, defaults: 0, items_count: 5, forced: false,
          defaults_at_close: 0, reviewed_at: null, reviewed_by: null, needs_review: false,
          needs_replacement_types: [], launch_id: 7,
          tasks: [
            { id: 10, role: 'self', type_code: null, assignee_employee_id: 5,
              assignee_name: 'Иванов И.И.', status: 'done' },
            { id: 11, role: 'manager', type_code: 'soft', assignee_employee_id: 2,
              assignee_name: 'Рукль Р.Р.', status: 'notified' },
          ],
          end_reason: null, end_comment: null, annul_reason: null,
          created_at: '2026-11-01T10:00:00', closed_at: null },
        { id: 32, employee: { id: 6, full_name: 'Сидоров С.С.' }, org_unit: null, goal: 'regular',
          status: 'cancelled', deadline: '2026-11-30', overdue: false, deadline_changes: 0,
          last_extension: null, matrices: [], self_marks: 0, manager_marks: 0, defaults: 0,
          items_count: 0, forced: false, defaults_at_close: 0, reviewed_at: null, reviewed_by: null,
          needs_review: false, needs_replacement_types: [], launch_id: 7, tasks: [],
          end_reason: null, end_comment: null, annul_reason: null,
          created_at: '2026-11-01T10:00:00', closed_at: null },
      ],
    })),
  }
  return { reassessmentMock, registryMock, confirmAsk, toastAdd, registryRow, sessionsMock }
})
// адрес — реактивный, как настоящий route: ссылку на запуск (?launch=N) вкладка
// слушает и после монтирования (вкладки админки не перемонтируются)
const { routeMock } = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  return { routeMock: reactive({ path: '/admin', query: {} as Record<string, string> }) }
})

vi.mock('../src/api/endpoints', () => ({
  reassessmentApi: reassessmentMock,
  adminAssignmentsApi: registryMock,
  adminSessionsApi: sessionsMock,
  deliveryApi: { outbox: vi.fn(async () => ({
    total: 2,
    items: [
      { id: 1, channel: 'inapp', event: 'assignment-reminder', recipient: '5',
        subject: 'Напоминание', status: 'sent', attempts: 1, last_error: null,
        created_at: '2026-11-10T10:00:00', sent_at: '2026-11-10T10:00:00' },
      { id: 2, channel: 'email', event: 'competency-reassessment-self', recipient: 'i@x.ru',
        subject: 'Переоценка', status: 'failed', attempts: 3, last_error: 'smtp timeout',
        created_at: '2026-11-10T09:00:00', sent_at: null },
    ],
  })) },
  staffApi: {
    listEmployees: vi.fn(async () => [
      { id: 5, full_name: 'Иванов И.И.', functional_group: 'backend' },
      { id: 6, full_name: 'Сидоров С.С.', functional_group: 'frontend' },
    ]),
    orgUnits: vi.fn(async () => [{ id: 1, parent_id: null, name: 'Платформа', kind: 'dept', path: 'Платформа' }]),
  },
  adminApi: {
    users: vi.fn(async () => []),
    settings: vi.fn(async () => ({
      autocalibration_weights: {}, raise_rules: {}, leader_assessment: {},
      workflow_gates: {}, delegation: {},
      competency_reassessment: { freshness_days: 45, cycle_start_enabled: false,
                                reminders: { enabled: false, time: '12:00', interval_days: 2, max_per_assignment: 3 } },
    })),
    putSettings: vi.fn(async () => ({})),
    permissionsCatalog: vi.fn(async () => ({ roles: [], superuser_role: 'admin', permissions: [], matrix: {} })),
    activity: vi.fn(async () => []),
    audit: vi.fn(async () => []),
  },
  notificationsApi: { unreadCount: vi.fn(async () => ({ count: 0, open_assignments: 0 })) },
  reviewsApi: { workflowSchema: vi.fn(async () => ({ places: [], transitions: [] })) },
  competenciesApi: {
    schemasCoverage: vi.fn(async () => []),},
  trackAction: vi.fn(),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }), useRoute: () => routeMock }))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))
// память: мок confirm-композабла — отдельно от тестов модалки; здесь мокаем,
// чтобы тесты «клик → уходящий запрос» не зависели от UI подтверждения
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask: confirmAsk }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import ReassessmentTab from '../src/components/ReassessmentTab.vue'
import OutboxLogTab from '../src/components/OutboxLogTab.vue'
import AdminAssignmentsTab from '../src/components/AdminAssignmentsTab.vue'
import AdminView from '../src/views/AdminView.vue'
import Select from 'primevue/select'
import InputNumber from 'primevue/inputnumber'
import { reassessmentApi, adminAssignmentsApi, adminSessionsApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

/** PrimeVue Select: выбор = эмит update:modelValue + change (тест «клик → запрос») */
async function pick(w: ReturnType<typeof mount>, testid: string, value: string) {
  const sel = w.findAllComponents(Select)
    .find((c) => c.attributes('data-testid') === testid)
  if (!sel) throw new Error(`Select ${testid} not found`)
  sel.vm.$emit('update:modelValue', value)
  sel.vm.$emit('change', { value })
  await settle()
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

const HostReassessment = defineComponent({
  render: () => h('div', [h(ReassessmentTab)]),
})

/** раскрыть строку запуска — шевроном таблицы */
async function expandLaunch(w: ReturnType<typeof mount>) {
  await w.find('[data-testid="launches-table"] .p-datatable-row-toggle-button').trigger('click')
  await settle()
}

/** ссылки — стабом router-link, рисующим слот: тесты читают адрес (to) и текст */
const MOUNT_LINKS = {
  stubs: { teleport: true, RouterLink: true }, renderStubDefaultSlot: true }

describe('ReassessmentTab: конвейер запуска (9.2)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('предпросмотр уходит с телом фильтров; списки «получат»/«отсеиваются» и блок прежних запусков', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(HostReassessment, { global: { stubs: { teleport: true } } })
    await settle()
    expect(reassessmentApi.launches).toHaveBeenCalled()

    await pick(w, 'filter-group', 'backend')
    await w.find('[data-testid="btn-preview"]').trigger('click')
    await settle()
    expect(reassessmentApi.preview).toHaveBeenCalledWith({
      functional_group: 'backend', org_unit_id: null, employee_ids: [], due_date: null,
      reason: null })
    expect(w.find('[data-testid="preview-block"]').text()).toContain('Получат задания: 3')
    // разбивка по видам — включая типы из реестра (не только soft/hard)
    expect(w.find('[data-testid="preview-block"]').text()).toContain('рук-ли soft: 1')
    expect(w.text()).toContain('свежая оценка')
    expect(w.text()).toContain('Петров П.П.')
    expect(w.find('[data-testid="previous-unfinished"]').text())
      .toContain('запуск #4')
  })

  it('запуск неактивен до предпросмотра; после — уходит с теми же фильтрами', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(HostReassessment, { global: { stubs: { teleport: true } } })
    await settle()
    const launchBtn = w.find('[data-testid="btn-launch"]')
    expect(launchBtn.exists()).toBe(false) // кнопки нет, пока нет предпросмотра

    await w.find('[data-testid="btn-preview"]').trigger('click')
    await settle()
    await w.find('[data-testid="btn-launch"]').trigger('click')
    await settle()
    expect(reassessmentApi.launch).toHaveBeenCalledWith({
      functional_group: null, org_unit_id: null, employee_ids: [], due_date: null,
      reason: null })
    expect(w.find('[data-testid="launch-summary"]').text()).toContain('Запуск #7')
  })

  it('минимальный период в предпросмотре: причина исключения уходит в пересчёт и в запуск', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    reassessmentMock.preview.mockResolvedValueOnce({
      selected: 2, freshness_days: 30,
      created: { 'competency-self': 0, 'competency-manager-soft': 0, 'competency-manager-hard': 0 },
      no_assessor_details: {}, skipped: { 'не истёк минимальный период': ['Иванов И.И.', 'Сидоров С.С.'] },
    })
    const w = mount(HostReassessment, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="btn-preview"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="bypass-row"]').exists()).toBe(true)
    expect(w.find('[data-testid="btn-launch"]').attributes('disabled')).toBeDefined()

    // причина введена → повторный предпросмотр уже с ней (админ обходит период)
    const bypassed = {
      selected: 2, freshness_days: 30,
      created: { 'competency-self': 2, 'competency-manager-product': 1,
        'competency-manager-soft': 0, 'competency-manager-hard': 0 },
      no_assessor_details: {}, skipped: {},
    }
    reassessmentMock.preview.mockResolvedValueOnce(bypassed)
    await w.find('[data-testid="bypass-reason"]').setValue('  на повышение ')
    await w.find('[data-testid="bypass-preview"]').trigger('click')
    await settle()
    expect(reassessmentApi.preview).toHaveBeenLastCalledWith({
      functional_group: null, org_unit_id: null, employee_ids: [], due_date: null,
      reason: 'на повышение' })
    expect(w.find('[data-testid="preview-block"]').text()).toContain('рук-ли product: 1')
    expect(w.find('[data-testid="btn-launch"]').attributes('disabled')).toBeUndefined()

    await w.find('[data-testid="btn-launch"]').trigger('click')
    await settle()
    expect(reassessmentApi.launch).toHaveBeenCalledWith({
      functional_group: null, org_unit_id: null, employee_ids: [], due_date: null,
      reason: 'на повышение' })
  })

  it('пустая выборка: объясняет, что никто не выбран, а не «у всех свежая оценка»; запуск недоступен', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    reassessmentMock.preview.mockResolvedValueOnce({
      selected: 0, freshness_days: 30,
      created: { 'competency-self': 0, 'competency-manager-soft': 0, 'competency-manager-hard': 0 },
      no_assessor_details: {}, skipped: {}, previous_unfinished: [],
    })
    const w = mount(HostReassessment, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="btn-preview"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="preview-empty-selection"]').text())
      .toContain('В выборке нет сотрудников')
    expect(w.find('[data-testid="preview-block"]').text()).not.toContain('свежая оценка')
    expect(w.find('[data-testid="btn-launch"]').attributes('disabled')).toBeDefined()
  })

  it('причины отсеивания сотрудника целиком — с человеческими подписями', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    reassessmentMock.preview.mockResolvedValueOnce({
      selected: 3, freshness_days: 30,
      created: { 'competency-self': 0, 'competency-manager-soft': 0, 'competency-manager-hard': 0 },
      no_assessor_details: {}, skipped: { 'открытая сессия ассесмента': ['Иванов И.И.'],
        'не истёк минимальный период': ['Сидоров С.С.'],
        'оценщик не назначен': ['Петров П.П.'] },
    })
    const w = mount(HostReassessment, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="btn-preview"]').trigger('click')
    await settle()
    const text = w.find('[data-testid="preview-block"]').text()
    expect(text).toContain('открытая сессия ассесмента')
    expect(text).toContain('не истёк минимальный период')
    expect(text).toContain('нет назначенного ответственного по типу')
  })

  it('назначенные без права — поимённо рядом с причиной «нет назначенного ответственного», как в отказе одиночного запуска', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    reassessmentMock.preview.mockResolvedValueOnce({
      selected: 2, freshness_days: 30,
      created: { 'competency-self': 0, 'competency-manager-soft': 0, 'competency-manager-hard': 0 },
      skipped: { 'оценщик не назначен': ['Иванов И.И.', 'Петров П.П.'] },
      // Петров никем не обеспечен — называть некого, строки про него нет
      no_assessor_details: { 'Иванов И.И.': 'hard: Рукль Р.Р. (без права разметки)' },
    })
    const w = mount(HostReassessment, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="btn-preview"]').trigger('click')
    await settle()
    const detail = w.find('[data-testid="preview-no-assessor"]')
    expect(detail.exists()).toBe(true)
    expect(detail.text()).toContain('назначенные не могут оценивать: Иванов И.И. — hard: Рукль Р.Р. (без права разметки)')
    expect(detail.text()).not.toContain('Петров')
  })

  it('список запусков: прогресс, пометка источника «цикл», просрочка, отмена с id запуска', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(HostReassessment, { global: { stubs: { teleport: true } } })
    await settle()
    const text = w.find('[data-testid="launches-table"]').text()
    expect(text).toContain('выполнено 1 из 3')
    expect(text).toContain('цикл #3')
    // незаполненные — под раскрытием строки запуска
    await expandLaunch(w)
    expect(w.text()).toContain('просрочено')

    await w.find('[data-testid="btn-cancel-launch"]').trigger('click')
    await settle()
    expect(reassessmentApi.cancelLaunch).toHaveBeenCalledWith(7)
  })

  it('force-close из прогресса уходит с employee/matrix/assessor_kind', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(HostReassessment, { global: { stubs: { teleport: true } } })
    await settle()
    await expandLaunch(w)
    await w.find('[data-testid="btn-force-close"]').trigger('click')
    await settle()
    expect(reassessmentApi.forceClose).toHaveBeenCalledWith({
      employee_id: 5, matrix_id: 9, assessor_kind: 'manager' })
  })

  it('force-close: модалка предупреждает о закрытии стороны; сообщение называет закрытую сторону и статус сессии', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    vi.mocked(reassessmentApi.forceClose).mockResolvedValueOnce({
      system_marks: 3, assessed_on: '2026-11-10', closed_assignments: [11],
      side_closed: true, session_status: 'pending_approval' })
    const w = mount(HostReassessment, { global: { stubs: { teleport: true } } })
    await settle()
    await expandLaunch(w)
    await w.find('[data-testid="btn-force-close"]').trigger('click')
    await settle()
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('она закроется принудительно, без подтверждения исполнителя') }))
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: 'Проставлено системных отметок: 3 · сторона закрыта принудительно · сессия на утверждении' }))
  })
})

// Запуск показывает, что создал: «сам запуск должен включать и ссылаться на те
// ассессмент-сессии, которые стартанули… перейти вообще куда-либо — нихрена не
// понятно» (заказчик 14.12; change assessment-launch-linkage).
describe('ReassessmentTab: состав запуска — сессии → задания', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
  })

  it('строка запуска: число сессий — ссылка в реестр сессий этого запуска', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(HostReassessment, {
      global: MOUNT_LINKS })
    await settle()
    const link = w.find('[data-testid="launch-sessions-7"]')
    expect(link.text()).toBe('2')
    expect(link.attributes('to')).toBe('/admin/assessment-sessions?launch_id=7')
    // состав ещё не раскрыт — реестр сессий не читался
    expect(adminSessionsApi.list).not.toHaveBeenCalled()
  })

  it('раскрытие запуска читает его сессии фильтром по запуску; в строках — сотрудник, состояние, открытые задания', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(HostReassessment, {
      global: MOUNT_LINKS })
    await settle()
    await expandLaunch(w)
    expect(adminSessionsApi.list).toHaveBeenCalledWith({ launch_id: 7, page_size: 200 })
    const table = w.find('[data-testid="launch-sessions"]')
    // строки тела: заголовок вложенной таблицы — потомок tbody внешней, отсекаем
    const rows = table.findAll('.p-datatable-tbody > tr')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toContain('Иванов И.И.')
    expect(rows[0]!.text()).toContain('в работе')
    // открытые задания сессии — этап и исполнитель
    expect(rows[0]!.text()).toContain('Оценка · soft: Рукль Р.Р.')
    expect(rows[0]!.text()).toContain('самооценка 2/5')
    expect(rows[1]!.text()).toContain('Сидоров С.С.')
    expect(rows[1]!.text()).toContain('отменена')
    expect(rows[1]!.text()).toContain('открытых нет')
    // в карточку сотрудника — из строки сессии
    expect(rows[0]!.find('[to="/staff/5"]').exists()).toBe(true)
    expect(rows[0]!.find('[to="/staff/5?session=31"]').exists()).toBe(true)

    // свернули и раскрыли снова — реестр не перечитывается
    await w.find('[data-testid="launches-table"] .p-datatable-row-toggle-button').trigger('click')
    await settle()
    await w.find('[data-testid="launches-table"] .p-datatable-row-toggle-button').trigger('click')
    await settle()
    expect(adminSessionsApi.list).toHaveBeenCalledTimes(1)
    expect(w.find('[data-testid="launch-sessions"]').exists()).toBe(true)
  })

  it('«Задания» сессии открывают её задания по этапам — с исполнителем и состоянием', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(HostReassessment, {
      global: MOUNT_LINKS })
    await settle()
    expect(w.find('[data-testid="session-tasks-dialog"]').exists()).toBe(false)
    await expandLaunch(w)
    await w.find('[data-testid="launch-session-tasks-31"]').trigger('click')
    await settle()
    const dlg = w.find('[data-testid="session-tasks-dialog"]')
    expect(dlg.text()).toContain('Иванов И.И.')
    const rows = dlg.findAll('[data-testid="session-tasks"] tbody tr')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toContain('Самооценка')
    expect(rows[0]!.text()).toContain('Иванов И.И.')
    expect(rows[0]!.text()).toContain('выполнено')
    expect(rows[1]!.text()).toContain('Оценка · soft')
    expect(rows[1]!.text()).toContain('Рукль Р.Р.')
    expect(rows[1]!.text()).toContain('открыто · уведомлён')
  })

  it('после запуска новый запуск раскрыт — его сессии читаны и на экране', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(HostReassessment, {
      global: MOUNT_LINKS })
    await settle()
    expect(adminSessionsApi.list).not.toHaveBeenCalled()
    await w.find('[data-testid="btn-preview"]').trigger('click')
    await settle()
    await w.find('[data-testid="btn-launch"]').trigger('click')
    await settle()
    expect(adminSessionsApi.list).toHaveBeenCalledWith({ launch_id: 7, page_size: 200 })
    expect(w.find('[data-testid="launch-sessions"]').text()).toContain('Иванов И.И.')
  })

  it('ссылка ?launch=N после монтирования (вкладки админки не перемонтируются): список перечитан и раскрыт на запуске', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(HostReassessment, { global: MOUNT_LINKS })
    await settle()
    expect(w.find('[data-testid="launch-sessions"]').exists()).toBe(false)

    // ранние тесты файла не размонтируют обёртки — их наблюдатели тоже слышат адрес;
    // поэтому «список перечитан» — по факту нового вызова, а не по точному числу
    const callsBefore = vi.mocked(reassessmentApi.launches).mock.calls.length
    routeMock.query = { launch: '7' }
    await settle()
    expect(vi.mocked(reassessmentApi.launches).mock.calls.length).toBeGreaterThan(callsBefore)
    expect(w.find('[data-testid="launch-sessions"]').text()).toContain('Иванов И.И.')
  })

  it('ссылка ?launch=N открывает список на типе запуска и раскрывает его', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    routeMock.query = { launch: '7' }
    const w = mount(HostReassessment, {
      global: MOUNT_LINKS })
    await settle()
    expect(adminSessionsApi.list).toHaveBeenCalledWith({ launch_id: 7, page_size: 200 })
    expect(w.find('[data-testid="launch-sessions"]').text()).toContain('Иванов И.И.')
  })
})

describe('OutboxLogTab: лог рассылки (9.3)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('таблица рендерит строки outbox с каналами и статусами', async () => {
    setAuth(['ROLE_R_DELIVERY_LOG'])
    const w = mount(OutboxLogTab, { global: { stubs: { teleport: true } } })
    await settle()
    const text = w.find('[data-testid="outbox-table"]').text()
    expect(text).toContain('assignment-reminder')
    expect(text).toContain('failed')
    expect(text).toContain('smtp timeout')
    expect(text).toContain('i@x.ru')
  })

  it('фильтр статуса уходит параметром запроса', async () => {
    const { deliveryApi } = await import('../src/api/endpoints')
    setAuth(['ROLE_R_DELIVERY_LOG'])
    const w = mount(OutboxLogTab, { global: { stubs: { teleport: true } } })
    await settle()
    await pick(w, 'filter-status', 'failed')
    expect(deliveryApi.outbox).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed' }))
  })
})

describe('AdminAssignmentsTab: реестр заданий (13.2)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('таблица: тип из реестра, исполнитель/объект, статусы; фильтр типа уходит в запрос', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    const text = w.find('[data-testid="assignments-table"]').text()
    expect(text).toContain('Самооценка компетенций')
    expect(text).toContain('Иванов И.И.')
    expect(text).toContain('выполнено')

    await pick(w, 'filter-kind', 'competency-self')
    expect(adminAssignmentsApi.list).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'competency-self' }))
  })

  it('отмена из строки: подтверждение → запрос с точным id', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="row-cancel"]').trigger('click')
    await settle()
    expect(adminAssignmentsApi.cancel).toHaveBeenCalledWith(21)
  })

  it('отмена задания сессии: модалка предупреждает об отмене сессии до нажатия, сообщение называет отменённую сессию', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    vi.mocked(adminAssignmentsApi.cancel).mockResolvedValueOnce({ ok: true, sessions_cancelled: [6] })
    const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="row-cancel"]').trigger('click')
    await settle()
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('Сессия ассесмента, в которой не останется открытых заданий, будет отменена.') }))
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: 'Задание отменено · сессия отменена: #6' }))
  })

  it('задание вне сессии: предупреждения об отмене сессии нет, сообщение без сессий', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    vi.mocked(adminAssignmentsApi.list).mockResolvedValueOnce({
      total: 1, kind_titles: {},
      items: [registryRow({ session_id: null })] } as never)
    const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="row-cancel"]').trigger('click')
    await settle()
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.not.stringContaining('Сессия ассесмента') }))
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ summary: 'Задание отменено' }))
  })

  it('force-close из строки: сообщение называет закрытую сторону, если система её зафиксировала', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    vi.mocked(adminAssignmentsApi.list).mockResolvedValueOnce({
      total: 1, kind_titles: {},
      items: [registryRow({ kind: 'competency-manager', kind_title: 'Оценка компетенций подчинённого',
                                 progress: { matrices: [{ type_code: 'soft', specialty: 'backend', version: 2,
                                                          matrix_id: 9, covered: 1, total: 4, complete: false }] } })] } as never)
    vi.mocked(reassessmentApi.forceClose).mockResolvedValueOnce({
      system_marks: 3, assessed_on: '2026-11-10', closed_assignments: [11],
      side_closed: true, session_status: 'open' })
    const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="row-force-close"]').trigger('click')
    await settle()
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('Если сторона после этого полна — она закроется принудительно') }))
    // непокрытые пункты уйдут по норме грейда — сессия потребует разбора (assessment-session-review)
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('Сессия попадёт в «требует разбора»') }))
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: 'Проставлено системных отметок: 3 · сторона закрыта принудительно' }))
  })

  it('напоминание из строки уходит с id; для done-заданий кнопок действий нет', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="row-remind"]').trigger('click')
    await settle()
    expect(adminAssignmentsApi.remind).toHaveBeenCalledWith(21)
    // выполненное задание (вторая строка) — без кнопок отмены/напоминания
    expect(w.findAll('[data-testid="row-cancel"]').length).toBe(1)
    expect(w.findAll('[data-testid="row-remind"]').length).toBe(1)
  })
})

describe('AdminView: вкладки и настройки (9.4/9.7)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('вкладки заданийого контура скрыты без своих прав', async () => {
    setAuth(['ROLE_U_SETTINGS'])
    const w = mount(AdminView, { global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    const tabs = w.findAll('[role="tab"]').map((t) => t.text())
    expect(tabs).not.toContain('Переоценка компетенций')
    expect(tabs).not.toContain('Задания')
    expect(tabs).not.toContain('Лог рассылки')
  })

  it('группа настроек competency_reassessment: значения из API и PUT при изменении', async () => {
    const { adminApi } = await import('../src/api/endpoints')
    setAuth(['ROLE_U_SETTINGS', 'ROLE_U_COMPETENCY_MATRIX'])
    const w = mount(AdminView, { global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    const block = w.find('[data-testid="reassessment-settings"]')
    expect(block.exists()).toBe(true)
    expect(block.text()).toContain('Окно свежести')

    const input = block.findComponent(InputNumber)
    input.vm.$emit('update:modelValue', 60)
    await settle()
    expect(adminApi.putSettings).toHaveBeenCalledWith(expect.objectContaining({
      competency_reassessment: expect.objectContaining({ freshness_days: 60 }),
    }))
  })
})
