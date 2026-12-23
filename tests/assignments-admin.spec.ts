import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import type { LaunchRow, ReassessmentSummary } from '../src/api/endpoints'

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
      previous_unfinished: [{ launch_id: 4, source: 'schema_activation', open_count: 2, employee_ids: [] }],
    })),
    launch: vi.fn(async () => ({
      launch_id: 7, selected: 3, preexisting_open: 1, freshness_days: 30,
      created: { 'competency-self': 2, 'competency-manager-soft': 1, 'competency-manager-hard': 0 },
      no_assessor_details: {}, skipped: {},
    })),
    // список запусков — справочник фильтра «Запуск» реестра заданий (строка LaunchRow)
    launches: vi.fn(async (): Promise<{ items: LaunchRow[];
      status_counts: Record<string, number> }> => ({
      items: [
        { id: 7, kind: 'competency-reassessment', source: 'cycle_start', cycle_id: 3,
          created_at: '2026-11-01T10:00:00', due_date: null, cancelled_at: null,
          created_by: null, status: 'active',
          counts: { employees: 3, sessions: 2, sessions_filled: 1, on_approval: 0,
                    tasks_open: 2, tasks_done: 1, tasks_total: 3 } },
      ],
      status_counts: {},
    })),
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
      counts: { overdue: 1 },
      status_counts: { pending: 3, notified: 4, done: 5, cancelled: 6 },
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
      counts: { overdue: 0, needs_review: 0, filled: 0, on_approval: 0 },
      status_counts: {},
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
  // params меняют ДО mount (без reactive): раздел админки в URL
  return { routeMock: reactive({ path: '/admin', query: {} as Record<string, string>,
                                 params: {} as Record<string, string> }) }
})

vi.mock('../src/api/endpoints', () => ({
  dictionariesApi: { items: vi.fn(async () => []) },
  reassessmentApi: reassessmentMock,
  adminAssignmentsApi: registryMock,
  adminSessionsApi: sessionsMock,
  reviewsApi: { cycles: vi.fn(async () => [{ id: 44, name: 'H1 2027', stage: 'peer-review' }]) },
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
  })),
  // раздел «Уведомления» и фильтр вида журнала (notifications-admin-registry)
  kinds: vi.fn(async () => ({ channels: ['inapp'], kinds: [] })),
  notificationRecipients: vi.fn(async () => []),
  notifications: vi.fn(async () => ({ total: 0, items: [], counts: { unread: 0 } })),
},
  staffApi: {
    listEmployees: vi.fn(async () => [
      { id: 5, full_name: 'Иванов И.И.', functional_group: 'backend' },
      { id: 6, full_name: 'Сидоров С.С.', functional_group: 'frontend' },
    ]),
    orgUnits: vi.fn(async () => [{ id: 1, parent_id: null, name: 'Платформа', kind: 'dept', path: 'Платформа' }]),
    orgLevels: vi.fn(async () => []),
  },
  // режимы мест смонтированы вместе со страницей (настройки)
  hrEventsApi: { places: vi.fn(async () => []), decisions: vi.fn(async () => []) },
  adminApi: {
    users: vi.fn(async () => []),
    settings: vi.fn(async () => ({ org_levels: ['Отдел', 'Команда'],
      autocalibration_weights: {}, raise_rules: {}, leader_assessment: {},
      workflow_gates: {}, delegation: {},
      competency_reassessment: { freshness_days: 45, cycle_start_enabled: false,
                                reminders: { enabled: false, time: '12:00', interval_days: 2, max_per_assignment: 3 } },
    })),
    putSettings: vi.fn(async () => ({})),
    permissionsCatalog: vi.fn(async () => ({ roles: [], superuser_role: 'admin', permissions: [], matrix: {} })),
    activity: vi.fn(async () => ({ items: [], total: 0, facets: { section: {}, type: {} } })),
    audit: vi.fn(async () => ({ items: [], total: 0, facets: { entity: {}, action: {} } })),
  },
  notificationsApi: { unreadCount: vi.fn(async () => ({ count: 0, open_assignments: 0 })) },
  competenciesApi: {
    schemasCoverage: vi.fn(async () => []),},
  trackAction: vi.fn(),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))
// router.replace — снятие фильтра по заданию (?assignment_id=N) убирает параметр из адреса
const routerReplace = vi.hoisted(() => vi.fn(async () => undefined))
// router.push — «кого оценивают» ведёт в карточку на сессию задания
const routerPush = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('vue-router', () => ({
  // resolve — ссылки «изучить» диалога аннулирования сессии (строятся при монтировании)
  useRouter: () => ({ push: routerPush, replace: routerReplace, resolve: vi.fn(() => ({ href: '#' })) }),
  useRoute: () => routeMock,
  onBeforeRouteUpdate: () => undefined, onBeforeRouteLeave: () => undefined,
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))
// память: мок confirm-композабла — отдельно от тестов модалки; здесь мокаем,
// чтобы тесты «клик → уходящий запрос» не зависели от UI подтверждения
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask: confirmAsk }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import OutboxLogTab from '../src/components/OutboxLogTab.vue'
import AdminAssignmentsTab from '../src/components/AdminAssignmentsTab.vue'
import AdminView from '../src/views/AdminView.vue'
import Select from 'primevue/select'
import MultiSelect from 'primevue/multiselect'
import InputNumber from 'primevue/inputnumber'
import { reassessmentApi, adminAssignmentsApi, adminSessionsApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'
import { useEntityTransitions } from '../src/composables/useEntityTransitions'

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

/** PrimeVue Select/MultiSelect: выбор = эмит update:modelValue + change (тест «клик → запрос») */
async function pick(w: ReturnType<typeof mount>, testid: string, value: string | number | string[]) {
  const sel = [...w.findAllComponents(Select), ...w.findAllComponents(MultiSelect)]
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

  it('шапка журнала — название и описание; «Обновить» — в прибитом блоке фильтров, на виду при прокрутке', async () => {
    setAuth(['ROLE_R_DELIVERY_LOG'])
    const w = mount(OutboxLogTab, { global: { stubs: { teleport: true } } })
    await settle()
    const head = w.find('.journal-head')
    expect(head.find('h2').text()).toBe('Журнал рассылки')
    expect(head.find('.journal-note').text()).toContain('Все доставки уведомлений')
    // над таблицей кнопки нет (пропадала при прижимании шапки — заказчик 17.12): она живёт
    // в блоке фильтров — рядом со счётчиком строк
    expect(head.find('button').exists()).toBe(false)
    const refresh = w.find('.app-table-filters button[aria-label="Обновить"]')
    expect(refresh.exists()).toBe(true)
    expect(refresh.find('.pi-refresh').exists()).toBe(true)
    expect(w.findAll('button').filter((b) => b.find('.pi-refresh').exists()
      && !b.element.closest('.app-table-filters')).length).toBe(0)
    // клик перечитывает выборку
    const { deliveryApi } = await import('../src/api/endpoints')
    ;(deliveryApi.outbox as ReturnType<typeof vi.fn>).mockClear()
    await refresh.trigger('click')
    expect(deliveryApi.outbox).toHaveBeenCalledTimes(1)
  })

  it('фильтр статуса уходит параметром запроса; страница — page_size 50', async () => {
    const { deliveryApi } = await import('../src/api/endpoints')
    setAuth(['ROLE_R_DELIVERY_LOG'])
    const w = mount(OutboxLogTab, { global: { stubs: { teleport: true } } })
    await settle()
    expect(deliveryApi.outbox).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, page_size: 50 }))
    await pick(w, 'filter-status', 'failed')
    expect(deliveryApi.outbox).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'failed', page: 1, page_size: 50 }))
    // счётчик — строки под фильтром всего, отдельного «всего: N» нет
    expect(w.find('.app-table-count').text()).toBe('строк: 2')
    expect(w.text()).not.toContain('всего:')
  })

  it('сортировка — серверная по колонкам журнала', async () => {
    const { deliveryApi } = await import('../src/api/endpoints')
    setAuth(['ROLE_R_DELIVERY_LOG'])
    const w = mount(OutboxLogTab, { global: { stubs: { teleport: true } } })
    await settle()
    const header = (title: string) =>
      w.findAll('th').find((th) => th.text().trim().startsWith(title))!
    await header('Канал').trigger('click')
    await settle()
    expect(deliveryApi.outbox).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort_by: 'channel', sort_order: 'asc' }))
    await header('Статус').trigger('click')
    await settle()
    expect(deliveryApi.outbox).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort_by: 'status', sort_order: 'asc' }))
    // «Ошибка» без серверного ключа — не sortable
    expect(header('Ошибка').classes().some((c) => c.includes('sortable'))).toBe(false)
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

  it('«Переходы» строки задания — за правом ROLE_R_AUDIT; клик открывает окно переходов этого задания', async () => {
    useEntityTransitions().state.value = null
    setAuth(['ROLE_U_ASSIGNMENTS'])
    const no = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    expect(no.find('[data-testid^="assignment-transitions-link-"]').exists()).toBe(false)
    no.unmount()
    setAuth(['ROLE_U_ASSIGNMENTS', 'ROLE_R_AUDIT'])
    const yes = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    // у каждой строки — своя ссылка (и у открытого задания, и у закрытого)
    expect(yes.findAll('[data-testid^="assignment-transitions-link-"]')
      .map((l) => l.attributes('data-testid')))
      .toEqual(['assignment-transitions-link-21', 'assignment-transitions-link-22'])
    await yes.find('[data-testid="assignment-transitions-link-21"]').trigger('click')
    // синглтон окна получил именно это задание — реестр не уходит со своей страницы
    expect(useEntityTransitions().state.value).toEqual({ entityType: 'assignment', entityId: 21 })
  })

  it('«Кого оценивают» — ссылкой на сессию задания, а не на обзор профиля', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="subject-link"]').trigger('click')
    expect(routerPush).toHaveBeenCalledWith('/staff/5?session=6')
  })

  it('отмена из строки: подтверждение → запрос с точным id', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="row-cancel"]').trigger('click')
    await settle()
    // причина — окном ReasonDialog (Ф6)
    const dlg = w.findComponent({ name: 'ReasonDialog' })
    expect(dlg.exists()).toBe(true)
    expect(dlg.props('dictCode')).toBe('assignment-cancel-reason')
    await dlg.vm.$emit('confirm', { reason: 'Задание создано по ошибке', comment: '' })
    await settle()
    expect(adminAssignmentsApi.cancel).toHaveBeenCalledWith(21, 'Задание создано по ошибке', '')
  })

  it('отмена задания сессии: модалка предупреждает об отмене сессии до нажатия, сообщение называет отменённую сессию', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    vi.mocked(adminAssignmentsApi.cancel).mockResolvedValueOnce({ ok: true, sessions_cancelled: [6] })
    const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="row-cancel"]').trigger('click')
    await settle()
    // кого затронет — в слоте окна причины (Ф6)
    const dlg = w.findAllComponents({ name: 'ReasonDialog' })
      .find((d) => d.props('visible') as boolean)!
    expect(dlg.text()).toContain(
      'Сессия ассесмента, в которой не останется открытых заданий, будет отменена.')
    await dlg.vm.$emit('confirm', { reason: 'Задание создано по ошибке', comment: '' })
    await settle()
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: 'Задание отменено · сессия отменена: #6' }))
  })

  it('задание вне сессии: предупреждения об отмене сессии нет, сообщение без сессий', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    vi.mocked(adminAssignmentsApi.list).mockResolvedValueOnce({
      total: 1, kind_titles: {}, counts: { overdue: 0 }, status_counts: {},
      items: [registryRow({ session_id: null })] } as never)
    const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="row-cancel"]').trigger('click')
    await settle()
    const dlg = w.findAllComponents({ name: 'ReasonDialog' })
      .find((d) => d.props('visible') as boolean)!
    expect(dlg.text()).not.toContain('Сессия ассесмента')
    await dlg.vm.$emit('confirm', { reason: 'Задание создано по ошибке', comment: '' })
    await settle()
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ summary: 'Задание отменено' }))
  })

  it('force-close из строки: сообщение называет закрытую сторону, если система её зафиксировала', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    vi.mocked(adminAssignmentsApi.list).mockResolvedValueOnce({
      total: 1, kind_titles: {}, counts: { overdue: 0 }, status_counts: {},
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
    // причина — окном ReasonDialog (Ф6): что будет — в слоте
    const dlg = w.findAllComponents({ name: 'ReasonDialog' })
      .find((d) => (d.props('dictCode') as string) === 'markup-force-close-reason')!
    expect(dlg).toBeTruthy()
    expect(dlg.text()).toContain('Если сторона после этого полна — она закроется принудительно')
    // непокрытые пункты уйдут по норме грейда — сессия потребует разбора (assessment-session-review)
    expect(dlg.text()).toContain('Сессия попадёт в «требует разбора»')
    await dlg.vm.$emit('confirm', { reason: 'Разметка согласована вне системы', comment: '' })
    await settle()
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

  // change assessment-launch-linkage: строка знает свой запуск и чего она ждёт
  it('строка: «ждёт: причина» под статусом; запуск — ссылкой в карточку; роль пиры — под именем', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    vi.mocked(adminAssignmentsApi.list).mockResolvedValueOnce({
      total: 2, kind_titles: {}, counts: { overdue: 0 }, status_counts: {},
      items: [
        registryRow({ blocked_reason: 'селф-ревью коллеги не отправлено', launch_id: 7 }),
        registryRow({ id: 22, kind: 'peer-review', kind_title: 'Оценка коллеги',
                      status: 'done', done_at: '2026-11-03T09:00:00',
                      subject: { id: 6, name: 'Сидоров С.С.' },
                      context: { assessor_role: 'line-manager' } }),
      ],
    } as never)
    // peer — режим состава запуска оценки коллег: заголовки «кто кого» и роль строки
    const w = mount(AdminAssignmentsTab, { props: { peer: true },
                                           global: { stubs: { teleport: true } } })
    await settle()
    expect(adminAssignmentsApi.list).toHaveBeenCalled()
    expect(w.find('[data-testid="assignment-waiting"]').text())
      .toBe('ждёт: селф-ревью коллеги не отправлено')
    // запуск — ссылкой в карточку запуска (путь, не query)
    const link = w.find('[data-testid="assignment-launch-21"]')
    expect(link.text()).toBe('#7')
    expect(link.attributes('to')).toBe('/admin/reassessment/7')
    // роль оценивающего в запуске оценки коллег
    expect(w.find('[data-testid="assignment-role"]').text()).toBe('линейный руководитель')
  })

  it('deep link ?launch_id=N: реестр открыт на заданиях запуска; вкладки не перемонтируются', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    routeMock.query = { launch_id: '7' }
    try {
      const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
      await settle()
      expect(adminAssignmentsApi.list).toHaveBeenCalledWith(
        expect.objectContaining({ launch_id: 7 }))
      // реестр открыт по ссылке из карточки запуска: строка знает свой запуск
      expect(w.find('[data-testid="assignment-launch-21"]').exists()).toBe(true)

      // вкладки админки не перемонтируются: смена адреса перечитывает реестр
      const callsBefore = vi.mocked(adminAssignmentsApi.list).mock.calls.length
      routeMock.query = { launch_id: '9' }
      await settle()
      expect(vi.mocked(adminAssignmentsApi.list).mock.calls.length).toBeGreaterThan(callsBefore)
      expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ launch_id: 9 }))
    } finally {
      routeMock.query = {}
    }
  })

  // найдено глазами на live: счётчик «Заданий открыто» вёл в реестр с фильтром запуска,
  // а таблица показывала все задания — вкладка монтируется заранее, при приходе по
  // ссылке грузили два загрузчика, и ответ устаревшего (без фильтра) приходил последним.
  // Порядок загрузчиков поправлен (фильтр по адресу — первым), а правило общее:
  // накладывающиеся загрузки — побеждает последний запрос
  it('гонка загрузок: устаревший ответ не затирает свежий', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    const list = vi.mocked(adminAssignmentsApi.list)
    type Impl = (...args: Parameters<typeof list>) => ReturnType<typeof list>
    const base = list.getMockImplementation() as Impl
    const all = await base()
    const ofLaunch = { ...all.items[0]!, id: 51,
                       subject: { ...all.items[0]!.subject, id: 9, name: 'Тестов Тест' } } as typeof all.items[0]
    let release!: (v: unknown) => void
    let slow = true
    // запрос с фильтром запуска отвечает сразу; первый запрос без фильтра — устаревший — последним
    list.mockImplementation(((params?: { launch_id?: number }) => {
      if (params?.launch_id === 9) return Promise.resolve({ ...all, items: [ofLaunch] })
      if (slow) {
        slow = false
        return new Promise((r) => { release = r }) as never
      }
      return Promise.resolve(all)
    }) as Impl)
    try {
      routeMock.path = '/admin/assignments' // возврат на вкладку: загрузка со старыми фильтрами — медленная
      await settle()
      routeMock.query = { launch_id: '9' } // приход по ссылке: свежая загрузка — с фильтром запуска
      await settle()
      release(all) // устаревший ответ пришёл последним
      await settle()
      expect(w.text()).toContain('Тестов Тест')
      expect(w.find('[data-testid="assignment-launch-21"]').exists()).toBe(false)
      expect(w.find('[data-testid="assignment-launch-51"]').exists()).toBe(true)
    } finally {
      list.mockImplementation(base)
      routeMock.query = {}
      routeMock.path = '/admin'
    }
  })

  // tables-unified-format: колонка с данными = фильтр по ней. Фильтры живут в блоке
  // фильтров самой таблицы, вариантов выбора — справочники системы
  it('фильтры по колонкам: исполнитель, объект, запуск — списками справочников, уходят точными id', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    // все поля фильтров — внутри блока фильтров таблицы, вне его — ни одного
    for (const id of ['filter-kind', 'filter-status', 'filter-assignee', 'filter-subject',
                      'filter-launch', 'filter-q']) {
      expect(w.find('.app-table-filters').find(`[data-testid="${id}"]`).exists(), id).toBe(true)
    }
    const options = (testid: string) =>
      (w.findAllComponents(Select).find((x) => x.attributes('data-testid') === testid)!
        .props('options') as { label: string; value: number }[])
    // сотрудники — по алфавиту; запуски — номер, тип и дата
    expect(options('filter-assignee')).toEqual([
      { label: 'Иванов И.И.', value: 5 }, { label: 'Сидоров С.С.', value: 6 }])
    expect(options('filter-subject')).toEqual(options('filter-assignee'))
    expect(options('filter-launch'))
      .toEqual([{ label: '#7 · Переоценка компетенций · 01.11.2026', value: 7 }])

    await pick(w, 'filter-assignee', 5)
    expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ assignee_id: 5, page: 1 }))
    await pick(w, 'filter-subject', 6)
    expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ assignee_id: 5, subject_id: 6 }))
    await pick(w, 'filter-launch', 7)
    expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ assignee_id: 5, subject_id: 6, launch_id: 7 }))
    // счётчик — строки под фильтром всего (lazy-таблица грузит страницу)
    expect(w.find('.app-table-count').text()).toBe('строк: 2')
  })

  it('ссылка-число гайда цикла (?cycle_id=N&kind=): поля предвыбраны, запрос ушёл с фильтрами; очистка «Цикла» снимает фильтр и адрес (Т5)', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    routeMock.query = { cycle_id: '44', kind: 'peer-review' }
    const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    // адрес с фильтром цикла = реестр заданий этого цикла
    expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ cycle_id: 44, kind: 'peer-review', page: 1 }))
    // поле «Цикл» — в блоке фильтров, с предвыбранным циклом из справочника
    const cycle = w.findAllComponents(Select).find((x) => x.attributes('data-testid') === 'filter-cycle')!
    expect(w.find('.app-table-filters').find('[data-testid="filter-cycle"]').exists()).toBe(true)
    expect(cycle.props('modelValue')).toBe(44)
    expect(cycle.props('options')).toEqual([{ label: 'H1 2027', value: 44 }])
    // тип расходуется в поле; цикл остаётся в адресе — фильтр живёт в адресе
    expect(routerReplace).toHaveBeenLastCalledWith({ query: expect.objectContaining(
      { cycle_id: '44', kind: undefined }) })
    // очистка поля: адрес без параметра, запрос без cycle_id
    cycle.vm.$emit('update:modelValue', null)
    cycle.vm.$emit('change')
    await settle()
    expect(routerReplace).toHaveBeenLastCalledWith({ query: expect.objectContaining({ cycle_id: undefined }) })
    expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ cycle_id: undefined, kind: 'peer-review', page: 1 }))
    routeMock.query = {}
  })

  it('в карточке запуска (embedded, peer): поля запуска нет, заголовки «кто кого оценивает»', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    const w = mount(AdminAssignmentsTab, {
      props: { embedded: true, launchId: 7, peer: true },
      global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('[data-testid="filter-launch"]').exists()).toBe(false)
    const placeholders = w.findAllComponents(Select)
      .filter((x) => ['filter-assignee', 'filter-subject'].includes(String(x.attributes('data-testid'))))
      .map((x) => x.props('placeholder'))
    expect(placeholders).toEqual(['Кто оценивает', 'Кого оценивают'])
    expect(w.find('[data-testid="filter-q"]').attributes('placeholder'))
      .toBe('Поиск: исполнитель, объект')
  })

  it('плашка «Просрочено» — с числом сервера: нажатая уходит overdue=true, отжатая — поля нет', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    vi.mocked(adminAssignmentsApi.list).mockResolvedValueOnce({
      total: 2, kind_titles: {}, counts: { overdue: 1 }, status_counts: {},
      items: [registryRow({}), registryRow({ id: 22 })] } as never)
    const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    const chip = w.find('[data-testid="filter-overdue"]')
    expect(chip.text()).toBe('Просрочено · 1')
    await chip.trigger('click')
    await settle()
    expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ overdue: true }))
    expect(chip.attributes('aria-pressed')).toBe('true')
    await chip.trigger('click')
    await settle()
    expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ overdue: expect.anything() }))
    expect(chip.attributes('aria-pressed')).toBe('false')
  })

  // ссылка из заданий сессии: реестр открывается на строке этого задания
  it('deep link ?assignment_id=N: реестр на строке задания с чипом; снятие чипа убирает параметр и показывает все', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    routeMock.query = { assignment_id: '22' }
    try {
      const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
      await settle()
      // адрес на строку виден при любом её статусе — статусы не выбраны (D5)
      expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ assignment_id: 22, status: undefined, page: 1 }))
      expect(w.find('[data-testid="filter-assignment-chip"]').text()).toContain('задание #22')

      // вкладки админки не перемонтируются: тот же адрес позже — снова на строке задания
      routeMock.query = {}
      await settle()
      expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
        expect.not.objectContaining({ assignment_id: expect.anything() }))
      expect(w.find('[data-testid="filter-assignment-chip"]').exists()).toBe(false)
      routeMock.query = { assignment_id: '22' }
      await settle()
      expect(w.find('[data-testid="filter-assignment-chip"]').text()).toContain('задание #22')

      // снятие чипа — честным адресом (параметр убирается), реестр перечитывает слежение
      await w.find('[data-testid="filter-assignment-clear"]').trigger('click')
      expect(routerReplace).toHaveBeenCalledWith({ query: { assignment_id: undefined } })
      routeMock.query = {}
      await settle()
      expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
        expect.not.objectContaining({ assignment_id: expect.anything() }))
      // снятие адресного фильтра возвращает открытые статусы по умолчанию
      expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'pending,notified' }))
      expect(w.find('[data-testid="filter-assignment-chip"]').exists()).toBe(false)
    } finally {
      routeMock.query = {}
    }
  })

  // Т12: первый запрос — все открытые статусы; состояние — сам фильтр статуса,
  // закрытый статус и очистка — тем же полем; числа опций — из status_counts (Т9)
  it('состояние: первый запрос с открытыми статусами; числа в поле — с сервера; закрытый статус и очистка', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    expect(adminAssignmentsApi.list).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'pending,notified' }))
    const statusField = w.findAllComponents(MultiSelect)
      .find((c) => c.attributes('data-testid') === 'filter-status')!
    expect(statusField.props('options')).toEqual([
      { label: 'открыто (ждёт)', value: 'pending', count: 3 },
      { label: 'открыто (уведомлено)', value: 'notified', count: 4 },
      { label: 'выполнено', value: 'done', count: 5 },
      { label: 'отменено', value: 'cancelled', count: 6 },
    ])

    await pick(w, 'filter-status', ['done'])
    expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'done' }))
    await pick(w, 'filter-status', [])
    expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: undefined }))
    w.unmount()
  })

  // ссылка-«изучить» из диалога аннулирования: открытые задания сессий — в реестре
  it('deep link ?session_ids=1,2: задания этих сессий с чипом; снятие чипа убирает параметр', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    routeMock.query = { session_ids: '21,22' }
    try {
      const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
      await settle()
      expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ session_ids: '21,22', page: 1 }))
      expect(w.find('[data-testid="filter-sessions-chip"]').text()).toContain('сессии #21, #22')

      // одна сессия — «сессия»; мусор в параметре не становится фильтром
      routeMock.query = { session_ids: '21' }
      await settle()
      expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ session_ids: '21' }))
      expect(w.find('[data-testid="filter-sessions-chip"]').text()).toContain('сессия #21')
      routeMock.query = { session_ids: 'x,0' }
      await settle()
      expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
        expect.not.objectContaining({ session_ids: expect.anything() }))
      expect(w.find('[data-testid="filter-sessions-chip"]').exists()).toBe(false)

      // снятие чипа — честным адресом (параметр убирается), реестр перечитывает слежение
      routeMock.query = { session_ids: '21,22' }
      await settle()
      await w.find('[data-testid="filter-sessions-clear"]').trigger('click')
      expect(routerReplace).toHaveBeenCalledWith({ query: { session_ids: undefined } })
      routeMock.query = {}
      await settle()
      expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
        expect.not.objectContaining({ session_ids: expect.anything() }))
      expect(w.find('[data-testid="filter-sessions-chip"]').exists()).toBe(false)
    } finally {
      routeMock.query = {}
    }
  })

  it('сортировка — серверная по каждой колонке с данными; «Действия» не сортируется; неизвестного поля не бывает', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    const w = mount(AdminAssignmentsTab, { global: { stubs: { teleport: true } } })
    await settle()
    const header = (title: string) =>
      w.findAll('th').find((th) => th.text().trim().startsWith(title))!
    const sortable = (title: string) => header(title).classes().some((c) => c.includes('sortable'))
    expect(['Тип', 'Исполнитель', 'Объект', 'Статус', 'Срок', 'Запуск', 'Обновлено'].map(sortable))
      .toEqual([true, true, true, true, true, true, true])
    expect(sortable('Действия')).toBe(false)

    await header('Срок').trigger('click')
    await settle()
    expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort_by: 'due_date', sort_order: 'asc', page: 1 }))
    await header('Срок').trigger('click')
    await settle()
    expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort_by: 'due_date', sort_order: 'desc' }))
    await header('Исполнитель').trigger('click')
    await settle()
    expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort_by: 'assignee', sort_order: 'asc' }))
    // третий клик — сортировка снята, порядок по умолчанию
    await header('Исполнитель').trigger('click')
    await header('Исполнитель').trigger('click')
    await settle()
    expect(adminAssignmentsApi.list).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ sort_by: expect.anything() }))
  })
})

describe('AdminView: вкладки и настройки (9.4/9.7)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
  })

  // пункты меню по правам — AppLayout (admin-routing.spec.ts); здесь — раздел из URL
  // без своего права не открывается
  it('разделы заданийого контура без своих прав из URL не открываются', async () => {
    // только право настроек — открыт первый доступный ему раздел, «Права доступа»
    setAuth(['ROLE_U_SETTINGS'])
    for (const section of ['reassessment', 'assignments', 'outbox']) {
      routeMock.params = { section }
      const w = mount(AdminView, { global: { stubs: { teleport: true, RadarChart: true } } })
      await settle()
      expect(w.find('h1').text(), section).toBe('Права доступа')
      w.unmount()
    }
    routeMock.params = {}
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
