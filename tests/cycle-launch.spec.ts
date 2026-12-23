import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import Select from 'primevue/select'
import MultiSelect from 'primevue/multiselect'
import DatePicker from 'primevue/datepicker'
import DataTable from 'primevue/datatable'
import { ApiError } from '../src/api/errors'
import type { CycleLaunchCard as CycleLaunchCardData, CycleLaunchCheck, CycleLaunchPreview,
             CycleLaunchRow, Employee, PositionOut } from '../src/api/endpoints'

// change cycle-launch: раздел «Запуски циклов» — список (CycleLaunchTab), карточка
// (CycleLaunchCard), мастер черновика (CycleLaunchWizard). Мокается только API-слой:
// клики проверяются по уходящим запросам с точными аргументами.
const { launchMock, confirmAsk, toastAdd, push, replace } = vi.hoisted(() => {
  const confirmAsk = vi.fn(async (): Promise<string | null> => 'ok')
  const toastAdd = vi.fn()
  const push = vi.fn()
  const replace = vi.fn(async () => undefined)
  const launchMock = {
    list: vi.fn(async (status?: string | null): Promise<{ items: CycleLaunchRow[];
      status_counts: Record<string, number> }> => ({
      items: [
        { id: 12, status: 'draft', name: 'Черновик №12',
          author: { id: 2, name: 'Рукля Рукля Рукляевна' },
          created_at: '2026-12-20T09:00:00', updated_at: '2026-12-20T11:30:00',
          launched_at: null, cycle_id: null,
          employees: 3, summary: null },
        { id: 301, status: 'active', name: 'H1 2027', author: null,
          created_at: '2026-12-19T09:00:00', updated_at: '2026-12-20T10:00:00',
          launched_at: '2026-12-20T10:00:00',
          cycle_id: 44, employees: 25,
          summary: { employees: 25, out_of_scope: 6, excluded: 1 } },
      ],
      status_counts: { draft: 1, active: 1, completed: 0 },
    })),
    card: vi.fn(async (): Promise<CycleLaunchCardData> => ({
      id: 301, status: 'active', name: 'H1 2027',
      author: { id: 2, name: 'Рукля Рукля Рукляевна' },
      created_at: '2026-12-19T09:00:00', updated_at: '2026-12-20T10:00:00',
      launched_at: '2026-12-20T10:00:00', cycle_id: 44, employees: 25,
      summary: {
        employees: 25, out_of_scope: 6, excluded: 1,
        // снимок проверки на момент запуска: поимённо с именами на тот момент
        check: { blocking: [],
                 warnings: [{ code: 'no_peers', text: 'Нет пиров — 1: Бэкендов Борис',
                              count: 1, employees: [{ id: 102, name: 'Бэкендов Борис' }] }] },
      },
      params: {
        selection: { org_unit_ids: [1], functional_groups: [], grades: [],
                     position_ids: [], employee_ids: [105] },
        excluded: [{ employee_id: 106, reason: 'новичок, меньше трёх месяцев' }],
        settings: { name: 'H1 2027', period_start: '2027-01-01', period_end: '2027-06-30',
                    stage_deadlines: { 'self-review': '2027-02-01' } },
        confirmed_step: 'settings',
      },
      cycle: { id: 44, name: 'H1 2027', stage: 'preparation',
               period_start: '2027-01-01', period_end: '2027-06-30',
               stage_deadlines: { 'self-review': '2027-02-01' } },
    })),
    createDraft: vi.fn(async (): Promise<{ id: number; updated_at: string | null }> =>
      ({ id: 900, updated_at: '2026-12-20T10:00:00' })),
    saveDraft: vi.fn(async (): Promise<{ id: number; updated_at: string | null }> =>
      ({ id: 900, updated_at: '2026-12-20T10:01:00' })),
    deleteDraft: vi.fn(async () => undefined),
    preview: vi.fn(async (): Promise<CycleLaunchPreview> => ({
      total: 2, out_of_scope: 5, excluded_count: 0, excluded_rows: [],
      // id всего состава: 103 в составе, но за пределами текущей страницы
      composition_ids: [101, 102, 103],
      rows: [
        { employee_id: 101, name: 'Тестов Тест Тестович', org_unit: 'Платформа',
          grade: 'Средний', position: 'Ведущий разработчик',
          manager: { id: 9, name: 'Гриценко Ольга' },
          functional_manager: { id: 11, name: 'Доднов Дод' },
          peer_count: 3,
          executors: [{ type_code: 'hard', executors: [{ id: 9, name: 'Гриценко Ольга' }] },
                      { type_code: 'soft', executors: [] }] },
        { employee_id: 102, name: 'Бэкендов Борис', org_unit: 'Платформа',
          grade: 'Младший', position: null,
          manager: null, functional_manager: null, peer_count: 0, executors: [] },
      ],
    })),
    check: vi.fn(async (): Promise<CycleLaunchCheck> => ({
      blocking: [{ code: 'no_manager', text: 'Нет руководителя — 1: Бэкендов Борис — назначить в карточке сотрудника',
                   count: 1, employee_ids: [102] }],
      warnings: [{ code: 'no_peers', text: 'Нет пиров — 1: Бэкендов Борис', count: 1, employee_ids: [102] }],
      employees: { '102': ['no_manager', 'no_peers'] },
    })),
    launch: vi.fn(async () => ({ launch_id: 900, cycle_id: 44,
                                 employees: 2, out_of_scope: 5, excluded: 0 })),
    // списки запуска (карточка): состав с фасетами, исключённые с причинами,
    // вне состава; числа совпадают с summary карточки (25/6/1)
    people: vi.fn(async (_id: number, params: { group?: string; q?: string | null }) => {
      const person = (id: number, name: string, reason: string | null = null) =>
        ({ employee_id: id, name, reason, org_unit: 'Платформа', org_unit_id: 1,
           grade: 'Средний', functional_group: 'backend', position: 'Ведущий разработчик' })
      const facets = { org_units: [{ id: 1, name: 'Платформа', count: 2 }],
                       grades: [{ grade: 'Средний', count: 1 }, { grade: 'Младший', count: 1 }],
                       functional_groups: [{ name: 'backend', count: 2 }], reasons: [] }
      if (params.group === 'excluded') {
        return { total: 1, facets: { ...facets,
                     reasons: [{ reason: 'новичок, меньше трёх месяцев', count: 1 }] },
                 rows: [person(106, 'Активов Акт Активович', 'новичок, меньше трёх месяцев')] }
      }
      if (params.group === 'out_of_scope') {
        return { total: 6, facets, rows: [person(103, 'Доднов Дод Додонович',
                                                 'вне состава запуска')] }
      }
      const rows = [person(101, 'Тестов Тест Тестович'), person(102, 'Бэкендов Борис')]
      const q = (params.q || '').trim().toLowerCase()
      return { total: q ? rows.filter((r) => r.name.toLowerCase().includes(q)).length : 25,
               facets, rows: q ? rows.filter((r) => r.name.toLowerCase().includes(q)) : rows }
    }),
  }
  return { launchMock, confirmAsk, toastAdd, push, replace }
})
// адрес — реактивный: вкладки админки не перемонтируются; guard ухода из мастера,
// afterEach и onError роутера перехватываются тестами закрытого мастера
const { routeMock, leaveGuardBox, afterEachBox, onErrorBox } = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  return {
    routeMock: reactive({ path: '/admin/cycle-launch', query: {} as Record<string, string> }),
    leaveGuardBox: { guard: null as null | ((to?: unknown) => Promise<void>) },
    afterEachBox: { hook: null as null | ((to: unknown, from: unknown, failure: unknown) => void) },
    onErrorBox: { hook: null as null | ((error: unknown, to: unknown) => void) },
  }
})

const EMPLOYEES: Employee[] = [
  { id: 101, full_name: 'Тестов Тест Тестович', functional_group: 'backend', grade: 'Средний',
    position: 'Ведущий разработчик', org_unit_id: 1, is_active: true } as unknown as Employee,
  { id: 102, full_name: 'Бэкендов Борис', functional_group: 'backend', grade: 'Младший',
    position: null, org_unit_id: 1, is_active: true } as unknown as Employee,
  { id: 103, full_name: 'Доднов Дод Додонович', functional_group: 'frontend', grade: 'Старший',
    position: 'Разработчик', org_unit_id: 2, is_active: true } as unknown as Employee,
  { id: 106, full_name: 'Активов Акт Активович', functional_group: 'qa', grade: 'Младший',
    position: 'Тестировщик', org_unit_id: 3, is_active: true } as unknown as Employee,
]

vi.mock('../src/api/endpoints', () => ({
  cycleLaunchApi: launchMock,
  staffApi: {
    listEmployees: vi.fn(async () => EMPLOYEES),
    orgUnits: vi.fn(async () => [{ id: 1, parent_id: null, name: 'Платформа', kind: 'dept',
                                  path: 'Платформа', level: 1, employees: 0, employees_total: 2 }]),
  },
  positionsApi: { list: vi.fn(async (): Promise<PositionOut[]> =>
    [{ id: 5, name: 'Ведущий разработчик', employees: 1, rates: 1 } as PositionOut]) },
  reviewsApi: { cycles: vi.fn(async () => [
    { id: 7, name: 'Прежний цикл', stage: 'closed' },
    { id: 44, name: 'H1 2027', stage: 'preparation' }]),
    dashboard: vi.fn(async () => ({ totals: { employees: 2, self_done: 0, peer_answers: 0,
                                              peer_assignments: 0, leader_done: 0 },
                                    distribution_variants: {}, by_department: {},
                                    // пресет напоминания: на дашборде кнопки больше нет
                                    actions: [{ code: 'remind-self', title: 'Нет ачивок — 2',
                                                count: 2, template: 'cycle-remind-self',
                                                employee_ids: [101, 102] }] })),
    transitions: vi.fn(async () => ({ stage: 'preparation', stage_label: 'Подготовка',
                                      transitions: [
                                        { name: 'start_self_review', label: 'Начать сбор ачивок',
                                          allowed: true, reasons: [], to: 'self-review' },
                                        { name: 'finish', label: 'Закрыть цикл',
                                          allowed: true, reasons: [], to: 'closed' },
                                        { name: 'cancel', label: 'Отменить цикл',
                                          allowed: true, reasons: [], to: 'cancelled' },
                                      ] })),
    // пресеты напоминаний стадии (карточка, вкладка «Управление»)
    cycleActions: vi.fn(async () => [
      { code: 'remind-self', title: 'Нет ачивок — 2', count: 2,
        template: 'cycle-remind-self', employee_ids: [101, 102] },
      { code: 'no-decisions', title: 'Нет решений — согласовать', count: 1, href: '/decisions' },
    ]),
    // гайд стадии с сервера (контракт Г): описание, «кто что делает», рабочие места
    cycleGuide: vi.fn(async () => ({
      stage: 'preparation', stage_label: 'подготовка',
      description: 'Состав ещё правится: доводим его до готовности.',
      who_does_what: ['Админ правит состав во вкладке «Состав».',
                      'Вперёд — кнопкой «Начать сбор ачивок» на карточке.'],
      // ссылки на вкладки карточки — с ?tab= (order:24: «ссылки … не открывают табы»)
      workbench: [
        { title: 'Состав', route: '/admin/cycle-launch/301?tab=composition',
          perm: 'ROLE_C_CYCLE', count: 25 },
        { title: 'Настройки', route: '/admin/cycle-launch/301?tab=settings',
          perm: 'ROLE_C_CYCLE', count: null },
      ],
    })),
    // живая проверка состава запущенного цикла (вкладка «Проверка» карточки)
    cycleCheck: vi.fn(async () => ({ blocking: [], warnings: [], employees: {} })),
    applyTransition: vi.fn(async () => ({ id: 44, stage: 'self-review',
                                          transition: 'start_self_review' })),
    broadcast: vi.fn(async () => ({ sent: 2, template: 'cycle-remind-self' })),
    competencyPreflight: vi.fn(async () => ({
      cycle_id: 44, freshness_days: 30,
      rows: [
        { employee_id: 101, name: 'Тестов Тест Тестович', grade: 'Средний', suggested: 'run',
          allowed_decisions: [
            { decision: 'run', effect: 'Запустить — новая сессия ассесмента в цикле' },
            { decision: 'exclude', effect: 'Не включать — Тестов не входит в состав цикла' }],
          blocked_decisions: [
            { decision: 'accept', reason: 'зачесть нечего — нет завершённого результата' }],
          open_sessions: [], fresh_sessions: [], duplicate_assignment_ids: [],
          duplicates_outside_cycle: 0 },
        { employee_id: 102, name: 'Бэкендов Борис', grade: 'Младший', suggested: 'exclude',
          allowed_decisions: [
            { decision: 'accept', effect: 'Зачесть — результат сессии от 01.12.2026 станет результатом цикла' },
            { decision: 'exclude', effect: 'Не включать — Бэкендов не входит в состав цикла' }],
          blocked_decisions: [{ decision: 'run', reason: 'сначала закройте открытую сессию' }],
          open_sessions: [], fresh_sessions: [], duplicate_assignment_ids: [],
          duplicates_outside_cycle: 0 },
      ],
    })),
    preflightApply: vi.fn(async () => ({ applied: { run: [101] } })),
    // правка состава на подготовке (order:25): исключение с причиной, возврат
    excludeParticipants: vi.fn(async () => ({ cycle_id: 44, excluded: 1 })),
    includeParticipants: vi.fn(async () => ({ cycle_id: 44, included: 1 })),
    peerSelections: vi.fn(async () => ({
      // baseline с человеком из справочника — сетка пиров в модалке отрисована
      merged: { selected: [101], added: [], removed: [],
                final: [{ id: 101, name: 'Тестов Тест Тестович', locked: true }] } })),
    managerEditPeers: vi.fn(async () => ({
      merged: { selected: [101], added: [], removed: [],
                final: [{ id: 101, name: 'Тестов Тест Тестович', locked: true }] } })) },
  // справочники причин (order:79/25): пресеты модалок отмены и исключения
  dictionariesApi: {
    items: vi.fn(async () => [{ id: 1, value: 'Ошибка запуска' },
                              { id: 2, value: 'Дубликат цикла' }]),
  },
  // дашборд (тест «Новый цикл») смонтируется целиком: хвосты и цели — пустыми
  competenciesApi: {
    sessionGoals: vi.fn(async () => []),
    subordinateOpenSessions: vi.fn(async () => []),
  },
  adminApi: { users: vi.fn(async () => [
    { id: 2, email: 'ruk@example.test', full_name: 'Рукля Рукля Рукляевна', role: 'line-manager',
      is_active: true, has_logged_in: true, employee_id: 2, position: '', team: '' },
  ]) },
  trackAction: vi.fn(),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push, replace,
                      // resolve строит адрес как настоящий роутер: объект → строка с query
                      resolve: (to: string | { path: string; query?: Record<string, string> }) => ({
                        href: typeof to === 'string' ? to
                          : `${to.path}?${new URLSearchParams(to.query || {}).toString()}`,
                      }),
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
  onBeforeRouteUpdate: () => {},
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))
// подтверждение мокается: тесты «клик → уходящий запрос» не зависят от UI модалки
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask: confirmAsk }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]
// RouterLink без роутера не живёт (в приложении его регистрирует плагин роутера): стаб печатает
// адрес `to` в href — его строит RouterLink, а не строка (заказчик 20.12: «ссылки биты»)
config.global.stubs = {
  RouterLink: {
    props: ['to'],
    template: '<a :href="typeof to === \'string\' ? to : JSON.stringify(to)"><slot /></a>',
  },
}

import CycleLaunchTab from '../src/components/CycleLaunchTab.vue'
import CycleLaunchCard from '../src/components/CycleLaunchCard.vue'
import CycleLaunchWizard from '../src/components/CycleLaunchWizard.vue'
import CycleDashboardView from '../src/views/CycleDashboardView.vue'
import AppTable from '../src/components/AppTable.vue'
import PeerEditDialog from '../src/components/PeerEditDialog.vue'
import ReasonDialog from '../src/components/ReasonDialog.vue'
import OrgUnitTreeSelect from '../src/components/OrgUnitTreeSelect.vue'
import { cycleLaunchApi, reviewsApi } from '../src/api/endpoints'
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

/** активная ступень мастера: неактивные StepPanel остаются в DOM (PrimeVue
 *  Stepper прячет их v-show) — активность проверяется видимостью */
async function assertStep(w: ReturnType<typeof mount>, testid: string, visible: boolean) {
  const el = w.find(`[data-testid="${testid}"]`)
  expect(el.isVisible(), testid).toBe(visible)
}

describe('CycleLaunchTab: список запусков цикла', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
    pageLabel.value = null
  })

  it('строки — сводка; черновик «Черновик #N» (номер через «#»), действия по состоянию; «Создать цикл» — мастер', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchTab, { global: { stubs: { teleport: true } } })
    await settle()
    // первый запрос — все открытые статусы (Т12)
    expect(cycleLaunchApi.list).toHaveBeenCalledWith('draft,active')
    const text = w.find('[data-testid="cycle-launch-table"]').text()
    // серверное «Черновик №12» печатается номером через «#»
    expect(text).toContain('Черновик #12')
    expect(text).toContain('H1 2027')
    expect(w.find('[data-testid="cycle-launch-status-12"]').text()).toBe('Черновик')
    expect(w.find('[data-testid="cycle-launch-status-301"]').text()).toBe('Запущен')
    expect(text).toContain('Рукля Рукля Рукляевна')
    expect(text).toContain('25')

    // строка — не кнопка: клик по ней никуда не ведёт (действия — колонкой)
    push.mockClear()
    await w.find('[data-testid="cycle-launch-table"] tbody tr').trigger('click')
    await settle()
    expect(push).not.toHaveBeenCalled()

    // Т5: число в «Сотрудников» — ссылка на вкладку «Состав» карточки запуска
    // (у черновика карточка ведёт в мастер, на ступень «Состав»)
    const employeesLink = w.find('[data-testid="cycle-launch-employees-12"]')
    expect(employeesLink.text()).toBe('3')
    expect(employeesLink.attributes('href')).toBe('/admin/cycle-launch/12?tab=composition')
    expect(w.find('[data-testid="cycle-launch-employees-301"]').attributes('href'))
      .toBe('/admin/cycle-launch/301?tab=composition')

    // у черновика — «Продолжить» (мастер с этим черновиком) и «Удалить»; «Открыть» нет
    expect(w.find('[data-testid="cycle-launch-open-12"]').exists()).toBe(false)
    await w.find('[data-testid="cycle-launch-continue-12"]').trigger('click')
    await settle()
    expect(push).toHaveBeenCalledWith('/admin/cycle-launch/new?draft=12')

    // у запущенного — «Открыть» (карточка); «Продолжить»/«Удалить» нет
    expect(w.find('[data-testid="cycle-launch-continue-301"]').exists()).toBe(false)
    expect(w.find('[data-testid="cycle-launch-delete-301"]').exists()).toBe(false)
    await w.find('[data-testid="cycle-launch-open-301"]').trigger('click')
    await settle()
    expect(push).toHaveBeenCalledWith('/admin/cycle-launch/301')

    await w.find('[data-testid="btn-new-cycle-launch"]').trigger('click')
    await settle()
    expect(push).toHaveBeenCalledWith('/admin/cycle-launch/new')
    w.unmount()
  })

  it('колонка «Дата»: у черновика — «Изменён» (updated_at), у запущенного — «Запущен» (launched_at); сортируется', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchTab, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('[data-testid="cycle-launch-date-12"]').text()).toContain('Изменён')
    expect(w.find('[data-testid="cycle-launch-date-301"]').text()).toContain('Запущен')
    // дата создания под названием не дублируется
    const title = w.find('[data-testid="cycle-launch-table"] tbody tr')
    expect(title.find('td b').text()).toBe('Черновик #12')
    expect(title.find('td').findAll('div').length).toBe(0)

    // сортировка: черновик менялся позже запуска — прямой порядок ставит запуск первым
    const order = () => w.findAll('[data-testid^="cycle-launch-status-"]:not([data-testid$="-filter"])')
      .map((t) => String(t.attributes('data-testid')).replace('cycle-launch-status-', ''))
    const header = w.findAll('th').find((th) => th.text().trim().startsWith('Дата'))!
    expect(header.classes().some((c) => c.includes('sortable'))).toBe(true)
    await header.trigger('click')
    await settle()
    expect(order()).toEqual(['301', '12'])
    await header.trigger('click')
    await settle()
    expect(order()).toEqual(['12', '301'])
    w.unmount()
  })

  it('«Удалить»: подтверждение называет черновик; ОК — DELETE с id и перечитывание', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchTab, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="cycle-launch-delete-12"]').trigger('click')
    await settle()
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      header: 'Удалить черновик #12?',
      message: expect.stringContaining('Настройки нельзя будет восстановить'),
      okLabel: 'Удалить черновик', danger: true }))
    expect(cycleLaunchApi.deleteDraft).toHaveBeenCalledWith(12)
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: 'Черновик #12 удалён' }))
    // список перечитан
    expect(cycleLaunchApi.list).toHaveBeenCalledTimes(2)
    w.unmount()
  })

  it('«Удалить»: отказ в модалке — DELETE не уходит', async () => {
    setAuth(['ROLE_C_CYCLE'])
    confirmAsk.mockResolvedValueOnce(null)
    const w = mount(CycleLaunchTab, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="cycle-launch-delete-12"]').trigger('click')
    await settle()
    expect(cycleLaunchApi.deleteDraft).not.toHaveBeenCalled()
    w.unmount()
  })

  it('фильтры по выведенным колонкам: статус — запросом и на клиенте; автор (за ROLE_R_USERS) и поиск — на клиенте', async () => {
    setAuth(['ROLE_C_CYCLE', 'ROLE_R_USERS'])
    const w = mount(CycleLaunchTab, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('[data-testid="cycle-launch-author-filter"]').exists()).toBe(true)
    const rows = () => w.findAll('tbody tr').length

    await pick(w, 'cycle-launch-status-filter', ['draft'])
    expect(cycleLaunchApi.list).toHaveBeenLastCalledWith('draft')
    expect(rows()).toBe(1)

    await pick(w, 'cycle-launch-status-filter', [])
    expect(rows()).toBe(2)
    await pick(w, 'cycle-launch-author-filter', 2)
    expect(rows()).toBe(1) // у запуска автор не записан
    await pick(w, 'cycle-launch-author-filter', null)
    await w.find('[data-testid="cycle-launch-q"]').setValue('H1')
    expect(rows()).toBe(1)
    w.unmount()

    // без права чтения пользователей фильтра автора нет
    setAuth(['ROLE_C_CYCLE'])
    const w2 = mount(CycleLaunchTab, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w2.find('[data-testid="cycle-launch-author-filter"]').exists()).toBe(false)
    w2.unmount()
  })
})

describe('CycleLaunchCard: карточка цикла — центр управления (приказ 21.12)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
    pageLabel.value = null
  })

  it('шапка: стадия плашкой с подписью, период и дедлайны; «Управление» — по умолчанию', async () => {
    setAuth(['ROLE_C_CYCLE', 'ROLE_C_CYCLE_BROADCAST'])
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    expect(cycleLaunchApi.card).toHaveBeenCalledWith(301)
    expect(w.find('[data-testid="cycle-launch-title"]').text()).toContain('H1 2027')
    expect(w.find('[data-testid="cycle-launch-status"]').text()).toBe('Запущен')
    expect(w.find('[data-testid="cycle-launch-meta"]').text())
      .toContain('Запустил: Рукля Рукля Рукляевна')
    // стадия — плашкой (как на дашборде) и словами (К5), период и дедлайны рядом
    expect(w.find('[data-testid="cycle-launch-stage"]').text()).toBe('подготовка')
    // состав на подготовке правится (order:25) — подсказка об этом честно говорит
    expect(w.find('[data-testid="cycle-launch-stage-hint"]').text()).toContain('Состав ещё правится')
    // К5/Н10: подсказка стадии называет карточку местом управления, не дашборд
    expect(w.find('[data-testid="cycle-launch-stage-hint"]').text())
      .toContain('Управление')
    expect(w.find('[data-testid="cycle-launch-period"]').text()).toContain('2027-01-01 — 2027-06-30')
    expect(w.find('[data-testid="cycle-launch-deadlines"]').text()).toContain('сбор ачивок: до 2027-02-01')

    // вкладка «Управление» открыта по умолчанию — списки людей ещё не грузились
    expect(w.find('[data-testid="cl-composition-rows"]').exists()).toBe(false)

    // гайд — с сервера: запрос при загрузке карточки, описание и «кто что делает»
    expect(reviewsApi.cycleGuide).toHaveBeenCalledWith(44)
    const guideBlock = w.find('[data-testid="cycle-guide"]')
    expect(guideBlock.text()).toContain('Состав ещё правится')
    expect(guideBlock.text()).toContain('Админ правит состав')

    // «С чем работает администратор» — из guide.workbench: адрес — строка из
    // ответа (роутер строит ссылку), число рядом со ссылкой (Т5)
    const wb = w.find('[data-testid="cycle-launch-workbench"]')
    const composition = wb.findAll('a').find((a) => a.text() === 'Состав')!
    // ссылки на вкладки карточки — с ?tab= (order:24: переход не осуществляется без него)
    expect(composition.attributes('href')).toBe('/admin/cycle-launch/301?tab=composition')
    expect(wb.text()).toContain('25')
    expect(wb.findAll('a').find((a) => a.text() === 'Настройки')!.attributes('href'))
      .toBe('/admin/cycle-launch/301?tab=settings')

    // «Действия»: переходы стадии и пресеты напоминаний — данные сервера
    expect(reviewsApi.transitions).toHaveBeenCalledWith(44)
    expect(reviewsApi.cycleActions).toHaveBeenCalledWith(44)
    expect(w.find('[data-testid="cl-transition-start_self_review"]').exists()).toBe(true)
    expect(w.find('[data-testid="cl-transition-finish"]').exists()).toBe(true)
    expect(w.find('[data-testid="cl-remind-remind-self"]').exists()).toBe(true)
    // крошка называет имя цикла
    expect(labelFor(routeMock.path)).toBe('H1 2027')
    w.unmount()
  })

  it('работа с разделами — из guide.workbench, право раньше списка (Ф2)', async () => {
    launchMock.card.mockResolvedValue({
      ...(await launchMock.card()),
      cycle: { id: 44, name: 'H1 2027', stage: 'self-review',
               period_start: '2027-01-01', period_end: '2027-06-30', stage_deadlines: {} },
    } as CycleLaunchCardData)
    vi.mocked(reviewsApi.cycleGuide).mockResolvedValueOnce({
      stage: 'self-review', stage_label: 'сбор ачивок',
      description: 'Сотрудники заполняют анкеты.', who_does_what: [],
      workbench: [
        { title: 'Анкеты цикла', route: '/self-reviews?cycle_id=44', perm: 'ROLE_R_SELF_REVIEWS', count: 7 },
        { title: 'Сотрудники', route: '/staff', perm: 'ROLE_R_STAFF', count: null },
      ],
    }).mockResolvedValueOnce({
      stage: 'self-review', stage_label: 'сбор ачивок',
      description: 'Сотрудники заполняют анкеты.', who_does_what: [],
      workbench: [
        { title: 'Анкеты цикла', route: '/self-reviews?cycle_id=44', perm: 'ROLE_R_SELF_REVIEWS', count: 7 },
        { title: 'Сотрудники', route: '/staff', perm: 'ROLE_R_STAFF', count: null },
      ],
    })
    setAuth(['ROLE_C_CYCLE'])
    const no = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    expect(no.find('[data-testid="cycle-launch-workbench"]').text()).not.toContain('Анкеты')
    expect(no.find('[data-testid="cycle-launch-workbench"]').text()).not.toContain('Сотрудники')
    no.unmount()

    setAuth(['ROLE_C_CYCLE', 'ROLE_R_SELF_REVIEWS', 'ROLE_R_STAFF'])
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    const links = w.find('[data-testid="cycle-launch-workbench"]').findAll('a')
    const selfReviews = links.find((a) => a.text() === 'Анкеты цикла')!
    // адрес — строка из ответа сервера (route с query): ссылку строит роутер
    expect(selfReviews.attributes('href')).toBe('/self-reviews?cycle_id=44')
    // число из ответа рядом со ссылкой (Т5)
    expect(w.find('[data-testid="cycle-launch-workbench"]').text()).toContain('7')
    expect(links.find((a) => a.text() === 'Сотрудники')!.attributes('href')).toBe('/staff')
    w.unmount()

    // решения: «Решения» с циклом в адресе — за ROLE_R_DECISION_ANY
    vi.mocked(reviewsApi.cycleGuide).mockResolvedValueOnce({
      stage: 'decision', stage_label: 'решения',
      description: 'Рукли вносят решения.', who_does_what: [],
      workbench: [{ title: 'Решения', route: '/decisions?cycle_id=44',
                    perm: 'ROLE_R_DECISION_ANY', count: null }],
    })
    setAuth(['ROLE_C_CYCLE', 'ROLE_R_DECISION_ANY'])
    const d = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    expect(d.find('[data-testid="cycle-launch-workbench"]').findAll('a')
      .find((a) => a.text() === 'Решения')!.attributes('href')).toBe('/decisions?cycle_id=44')
    d.unmount()
  })

  it('гайд не загрузился — блок состояния с «Повторить», карточка не пустая; повтор перечитывает', async () => {
    setAuth(['ROLE_C_CYCLE'])
    vi.mocked(reviewsApi.cycleGuide).mockRejectedValueOnce(new Error('boom'))
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    // ошибка — текст состояния и повтор, а не пустое место
    expect(w.find('[data-testid="cycle-guide-failed"]').text()).toContain('не загрузился')
    expect(w.find('[data-testid="cycle-guide-retry"]').exists()).toBe(true)
    // карточка без гайда не пустая: переходы стадии остались
    expect(w.find('[data-testid="cl-transition-start_self_review"]').exists()).toBe(true)
    await w.find('[data-testid="cycle-guide-retry"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="cycle-guide"]').exists()).toBe(true)
    expect(vi.mocked(reviewsApi.cycleGuide).mock.calls.length).toBe(2)
    w.unmount()
  })

  it('вкладка «Проверка» — живая проверка цикла: cycleCheck(id), находка таблицей, пояснение из ответа', async () => {
    setAuth(['ROLE_C_CYCLE'])
    vi.mocked(reviewsApi.cycleCheck).mockResolvedValueOnce({
      blocking: [{ code: 'no_manager', text: 'Нет руководителя — 1: Бэкендов Борис — назначить в карточке сотрудника',
                   count: 1, employee_ids: [102], employees: [{ id: 102, name: 'Бэкендов Борис' }] }],
      warnings: [{ code: 'no_peers', text: 'Нет пиров — 1: Бэкендов Борис. На запуск не влияет.',
                   count: 1, employee_ids: [102], employees: [{ id: 102, name: 'Бэкендов Борис' }] }],
      employees: {},
    } as unknown as Awaited<ReturnType<typeof reviewsApi.cycleCheck>>)
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="cl-tab-check"]').trigger('click')
    await settle()
    // живая проверка — по циклу (клик → запрос с id цикла)
    expect(reviewsApi.cycleCheck).toHaveBeenCalledWith(44)
    const live = w.find('[data-testid="cycle-launch-live-check"]')
    const blocking = live.find('[data-testid="cycle-live-check-blocking"]')
    expect(blocking.text()).toContain('Нет руководителя')
    expect(blocking.find('[data-testid="cl-live-blocking-rows"] a').attributes('href')).toBe('/staff/102')
    // предупреждение — таблицей; у «нет пиров» — «Пиры…» и «Сотрудники» (Т4: значки)
    const warning = live.find('[data-testid="cycle-live-check-warning"]')
    expect(warning.text()).toContain('Нет пиров')
    // пояснение — из ответа сервера
    expect(warning.text()).toContain('На запуск не влияет')
    expect(warning.find('[data-testid="cl-live-peers-102"]').exists()).toBe(true)
    expect(warning.find('[data-testid="cl-live-staff-102"]').exists()).toBe(true)
    // снимок «при запуске» убран (order:37: «проверка состава дублирует блок
    // проверка при запуске — не дублируй») — актуальные находки покрывает живая
    expect(w.find('[data-testid="cycle-launch-check"]').exists()).toBe(false)
    w.unmount()
  })

  it('«Пиры…» из живой проверки — модалка ЭТОГО цикла; после сохранения проверка перечитана', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    vi.mocked(reviewsApi.cycleCheck).mockResolvedValueOnce({
      blocking: [], warnings: [{ code: 'no_peers', text: 'Нет пиров — 1: Бэкендов Борис',
                                 count: 1, employee_ids: [102],
                                 employees: [{ id: 102, name: 'Бэкендов Борис' }] }],
      employees: {},
    } as unknown as Awaited<ReturnType<typeof reviewsApi.cycleCheck>>)
    await w.find('[data-testid="cl-tab-check"]').trigger('click')
    await settle()
    const checkCalls = vi.mocked(reviewsApi.cycleCheck).mock.calls.length
    await w.find('[data-testid="cl-live-peers-102"]').trigger('click')
    await settle()
    const dialog = w.findComponent(PeerEditDialog)
    expect(dialog.props('employeeId')).toBe(102)
    // цикл передан явно: пиры лягут в цикл 44, а не в «активный/первый»
    expect(dialog.props('cycleId')).toBe(44)
    // чтение набора — GET выбора этого цикла (контракт PeerEditDialog 22.12)
    expect(reviewsApi.peerSelections).toHaveBeenCalledWith(102, 44)
    // добавили Активова (106) и сохранили
    dialog.findComponent(Select).vm.$emit('update:modelValue', 106)
    await settle()
    await dialog.findAll('button').find((b) => b.text() === 'Добавить в список')!.trigger('click')
    await settle()
    await dialog.findAll('button').find((b) => b.text() === 'Сохранить')!.trigger('click')
    await settle()
    expect(reviewsApi.managerEditPeers).toHaveBeenLastCalledWith(102, expect.objectContaining({
      cycle_id: 44, add_ids: [106], remove_ids: [] }))
    // сохранение перечитало живую проверку — строка уходит после перечитки
    expect(vi.mocked(reviewsApi.cycleCheck).mock.calls.length).toBe(checkCalls + 1)
    w.unmount()
  })

  it('живая проверка не загрузилась — состояние с «Повторить», не пустая вкладка', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    vi.mocked(reviewsApi.cycleCheck).mockRejectedValueOnce(new Error('boom'))
    await w.find('[data-testid="cl-tab-check"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="cycle-launch-live-check"]').text()).toContain('не загрузилась')
    await w.find('[data-testid="cycle-live-check-retry"]').trigger('click')
    await settle()
    // повтор загрузил свежий отчёт (дефолтный мок — чистая проверка)
    expect(w.find('[data-testid="cycle-live-check-clean"]').exists()).toBe(true)
    w.unmount()
  })

  it('до-джойн (Н10): кнопка ассесментов на «Проверке» по праву и стадии; решение применяется, карточка перечитана', async () => {
    // без ROLE_U_CYCLE_STAGE кнопки нет даже на начатом цикле (право раньше списка, Ф2)
    launchMock.card.mockResolvedValueOnce({
      ...(await launchMock.card()),
      cycle: { id: 44, name: 'H1 2027', stage: 'self-review',
               period_start: '2027-01-01', period_end: '2027-06-30', stage_deadlines: {} },
    } as CycleLaunchCardData)
    setAuth(['ROLE_C_CYCLE'])
    const no = mount(CycleLaunchCard, { props: { launchId: 301 },
                                        global: { stubs: { teleport: true } } })
    await settle()
    await no.find('[data-testid="cl-tab-check"]').trigger('click')
    await settle()
    expect(no.find('[data-testid="cycle-launch-dojoin"]').exists()).toBe(false)
    no.unmount()

    // на подготовке кнопка есть (order:36: «на этапе подготовки добор тоже должен
    // работать») — решения сохраняются до запуска
    const selfReview = {
      ...(await launchMock.card()),
      cycle: { id: 44, name: 'H1 2027', stage: 'self-review',
               period_start: '2027-01-01', period_end: '2027-06-30', stage_deadlines: {} },
    } as CycleLaunchCardData
    setAuth(['ROLE_C_CYCLE', 'ROLE_U_CYCLE_STAGE'])
    const prep = mount(CycleLaunchCard, { props: { launchId: 301 },
                                          global: { stubs: { teleport: true } } })
    await settle()
    await prep.find('[data-testid="cl-tab-check"]').trigger('click')
    await settle()
    expect(prep.find('[data-testid="cl-dojoin-btn"]').exists()).toBe(true)
    prep.unmount()

    // закрытый цикл — только чтение (гайд стадии): на вкладке «Проверка» кнопки нет;
    // сервер тем же списком стадий отказывает применением (403 «до-джойн недоступен»)
    const closed = { ...selfReview, cycle: { ...selfReview.cycle!, stage: 'closed' } }
    launchMock.card.mockResolvedValueOnce(closed)
    const shut = mount(CycleLaunchCard, { props: { launchId: 301 },
                                          global: { stubs: { teleport: true } } })
    await settle()
    await shut.find('[data-testid="cl-tab-check"]').trigger('click')
    await settle()
    expect(shut.find('[data-testid="cl-dojoin-btn"]').exists()).toBe(false)
    shut.unmount()

    // два Once: открытие карточки и перечитка после применения решения
    launchMock.card.mockResolvedValueOnce(selfReview).mockResolvedValueOnce(selfReview)
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="cl-tab-check"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="cl-dojoin-btn"]').exists()).toBe(true)
    const checkCalls = vi.mocked(reviewsApi.cycleCheck).mock.calls.length
    await w.find('[data-testid="cl-dojoin-btn"]').trigger('click')
    await settle()
    // клик → отчёт preflight ЭТОГО цикла (был до-джойн с дашборда — Н10)
    expect(reviewsApi.competencyPreflight).toHaveBeenCalledWith(44)
    const dialog = w.find('[data-testid="preflight-dialog"]')
    expect(dialog.exists()).toBe(true)
    await expect(w.find('[data-testid="preflight-start"]').exists()).toBe(false)
    // решение по строке: только допустимые (allowed_decisions сервера), у каждого —
    // строка «что произойдёт»; недопустимый run не показывается (order:35)
    const decisions = w.find('[data-testid="preflight-decision-102"]')
    expect(decisions.text()).toContain('Зачесть — результат сессии от 01.12.2026')
    expect(decisions.text()).not.toContain('Запустить')
    await decisions.find('#pd-102-accept').setValue(true)
    await settle()
    const cardCalls = vi.mocked(cycleLaunchApi.card).mock.calls.length
    await w.find('[data-testid="preflight-apply-102"]').trigger('click')
    await settle()
    expect(reviewsApi.preflightApply).toHaveBeenCalledWith(44, 102, 'accept')
    // после применения карточка перечитала состав и живую проверку
    expect(cycleLaunchApi.card).toHaveBeenCalledTimes(cardCalls + 1)
    expect(vi.mocked(reviewsApi.cycleCheck).mock.calls.length).toBe(checkCalls + 1)
    w.unmount()
  })

  it('«Напомнить» — broadcast с пресетом и id; «Перейти» — по href; без права кнопки нет', async () => {
    setAuth(['ROLE_C_CYCLE', 'ROLE_C_CYCLE_BROADCAST'])
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="cl-remind-remind-self"]').trigger('click')
    await settle()
    // клик → уходящий запрос с точными аргументами пресета
    expect(reviewsApi.broadcast).toHaveBeenCalledWith(44, {
      employee_ids: [101, 102], template: 'cycle-remind-self' })
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: expect.stringContaining('Напоминание отправлено (2)') }))
    // href-действие — переход по адресу из ответа сервера
    await w.findAll('button').find((b) => b.text() === 'Перейти')!.trigger('click')
    await settle()
    expect(push).toHaveBeenCalledWith('/decisions')
    w.unmount()

    setAuth(['ROLE_C_CYCLE'])
    const no = mount(CycleLaunchCard, { props: { launchId: 301 },
                                        global: { stubs: { teleport: true } } })
    await settle()
    expect(no.find('[data-testid="cl-remind-remind-self"]').exists()).toBe(false)
    no.unmount()
  })

  it('переход стадии: клик → POST с именем перехода; тост стадии; запуск перечитан', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    expect(reviewsApi.applyTransition).not.toHaveBeenCalled()
    await w.find('[data-testid="cl-transition-finish"]').trigger('click')
    await settle()
    // причина/комментарий у линейного перехода не передаются (undefined в теле)
    expect(reviewsApi.applyTransition).toHaveBeenCalledWith(44, 'finish', undefined, undefined, undefined)
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: 'Стадия: закрыт' }))
    // стадия сменилась — карточка перечитала запуск и действия
    expect(cycleLaunchApi.card).toHaveBeenCalledTimes(2)
    expect(reviewsApi.transitions).toHaveBeenCalledTimes(2)
    w.unmount()
    vi.mocked(reviewsApi.applyTransition).mockClear()
  })

  it('«Отменить цикл» — модалка причины (order:79/Ф6); без причины запрос не уходит', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="cl-transition-cancel"]').trigger('click')
    await settle()
    // клик открывает модалку причины — запрос пока не уходит
    const reasonDialog = w.findComponent(ReasonDialog)
    expect(reasonDialog.exists()).toBe(true)
    expect(reasonDialog.props('dictCode')).toBe('cycle-cancel-reason')
    expect(vi.mocked(reviewsApi.applyTransition)).not.toHaveBeenCalledWith(44, 'cancel')
    // подтверждение с пресетом и комментарием — переход с причиной
    reasonDialog.vm.$emit('confirm', { reason: 'Ошибка запуска', comment: 'не тот состав' })
    await settle()
    expect(reviewsApi.applyTransition).toHaveBeenCalledWith(
      44, 'cancel', undefined, 'Ошибка запуска', 'не тот состав')
    w.unmount()
    vi.mocked(reviewsApi.applyTransition).mockClear()
  })

  it('старт сбора ачивок — через preflight: отчёт запрошен, старт шлёт переход с картой решений', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="cl-transition-start_self_review"]').trigger('click')
    await settle()
    // слепого запуска нет: отчёт ассесментов запрошен, переход пока не уходил
    expect(reviewsApi.competencyPreflight).toHaveBeenCalledWith(44)
    expect(reviewsApi.applyTransition).not.toHaveBeenCalled()
    const dialog = w.find('[data-testid="preflight-dialog"]')
    expect(dialog.exists()).toBe(true)
    // решения предзаполнены предложениями отчёта — старт активен
    const start = w.find('[data-testid="preflight-start"]')
    expect(start.attributes('disabled')).toBeUndefined()
    await start.trigger('click')
    await settle()
    expect(reviewsApi.applyTransition).toHaveBeenCalledWith(44, 'start_self_review', [
      { employee_id: 101, decision: 'run' }, { employee_id: 102, decision: 'exclude' }])
    // после старта карточка перечитала стадию
    expect(cycleLaunchApi.card).toHaveBeenCalledTimes(2)
    w.unmount()
  })

  it('вкладки списков: с «Управления» по клику; люди, числа-ссылки и причины — как были', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="cl-people-composition"]').trigger('click')
    await settle()
    // вкладка — в адресе (?tab=); состав — люди со ссылками в карточки (CL1)
    expect(replace).toHaveBeenCalledWith({ path: routeMock.path, query: { tab: 'composition' } })
    const row = w.find('[data-testid="cl-composition-rows"] tbody tr')
    const person = row.find('a')
    expect(person.attributes('href')).toBe('/staff/101')
    expect(person.attributes('target')).toBe('_blank')
    expect(row.text()).toContain('Тестов Тест Тестович')
    expect(row.text()).toContain('Платформа')
    // числа-ссылки на вкладки списков (Т5); стаб RouterLink печатает объект `to` JSON-ом
    expect(w.find('[data-testid="cycle-launch-employees"]').text()).toBe('25')
    expect(w.find('[data-testid="cycle-launch-employees"]').attributes('href'))
      .toContain('"tab":"composition"')
    expect(w.find('[data-testid="cycle-launch-out"]').text()).toBe('6')
    expect(w.find('[data-testid="cycle-launch-out"]').attributes('href'))
      .toContain('"tab":"out"')
    expect(w.find('[data-testid="cycle-launch-excluded-count"]').text()).toBe('1')
    expect(w.find('[data-testid="cycle-launch-excluded-count"]').attributes('href'))
      .toContain('"tab":"excluded"')
    // разбивка: «значение — число», клик — состав с фильтром в адресе
    const facet = w.find('[data-testid="cycle-launch-composition"]').findAll('a')
      .find((a) => a.text() === 'Платформа')!
    const facetTo = JSON.parse(facet.attributes('href')!) as { query: Record<string, string> }
    expect(facetTo.query).toMatchObject({ tab: 'composition', org_unit: '1' })

    await w.find('[data-testid="cl-people-excluded"]').trigger('click')
    await settle()
    const excludedRow = w.find('[data-testid="cl-excluded-rows"] tbody tr')
    expect(excludedRow.text()).toContain('Активов Акт Активович')
    expect(excludedRow.text()).toContain('новичок, меньше трёх месяцев')
    await w.find('[data-testid="cl-people-out"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="cl-out-rows"] tbody tr').text()).toContain('вне состава запуска')
    w.unmount()
  })

  it('настройки — вкладкой; снимок проверки при запуске убран (не дублирует живую); дашборд остался', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    // настройки: период и дедлайны; «Предыдущий цикл» убран (CL5)
    await w.find('[data-testid="cl-tab-settings"]').trigger('click')
    await settle()
    const settings = w.find('[data-testid="cycle-launch-settings"]').text()
    expect(settings).toContain('2027-01-01 — 2027-06-30')
    expect(settings).toContain('сбор ачивок: до 2027-02-01')
    expect(settings).not.toContain('#7')
    expect(settings).not.toContain('Предыдущий')

    // снимок «Проверка при запуске» убран (order:37 «не дублируй»): на «Проверке»
    // только живая проверка и ассесменты участников
    await w.find('[data-testid="cl-tab-check"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="cycle-launch-check"]').exists()).toBe(false)
    expect(w.find('[data-testid="cycle-launch-live-check"]').exists()).toBe(true)

    // дашборд — просмотр, ссылка на него осталась (RouterLink печатает `to`)
    expect(w.find('[data-testid="cycle-launch-dashboard"]').attributes('href')).toBe('/dashboard')
    w.unmount()
  })

  it('фасет-ссылка открывает состав с фильтром из адреса; поиск сужает по серверу', async () => {
    setAuth(['ROLE_C_CYCLE'])
    routeMock.query = { tab: 'composition', org_unit: '1' }
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    expect(cycleLaunchApi.people).toHaveBeenCalledWith(301, expect.objectContaining({
      group: 'composition', org_unit_id: 1, offset: 0, limit: 50 }))
    // поиск по ФИО уходит на сервер
    vi.mocked(cycleLaunchApi.people).mockClear()
    await w.find('[data-testid="cl-people-q"]').setValue('борисов')
    await settle(400)
    expect(cycleLaunchApi.people).toHaveBeenLastCalledWith(301, expect.objectContaining({
      q: 'борисов' }))
    w.unmount()
  })

  it('состав на подготовке: «Исключить» — модалка причины, запрос с причиной (order:25)', async () => {
    // право управления составом — ROLE_U_CYCLE_PARTICIPANTS (Ф2: без него кнопок нет)
    setAuth(['ROLE_C_CYCLE', 'ROLE_U_CYCLE_PARTICIPANTS'])
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="cl-people-composition"]').trigger('click')
    await settle()
    // действие строки — значком в колонке «Действия» (Т4)
    await w.find('[data-testid="cl-exclude-101"]').trigger('click')
    await settle()
    // в карточке две модалки причины (отмена и исключение) — берём исключение
    const reasonDialog = w.findAllComponents(ReasonDialog)
      .find((d) => d.props('dictCode') === 'cycle-exclude-reason')!
    expect(reasonDialog.exists()).toBe(true)
    expect(reviewsApi.excludeParticipants).not.toHaveBeenCalled()
    // подтверждение: пресет и комментарий уходят раздельно (единая форма Ф6 —
    // сверку со словарём и хранение делает сервер)
    reasonDialog.vm.$emit('confirm', { reason: 'Ошибка запуска', comment: 'дубль' })
    await settle()
    expect(reviewsApi.excludeParticipants).toHaveBeenCalledWith(
      44, [101], 'Ошибка запуска', 'дубль')
    w.unmount()

    // без права — значка нет (право раньше списка, Ф2)
    setAuth(['ROLE_C_CYCLE'])
    const no = mount(CycleLaunchCard, { props: { launchId: 301 },
                                        global: { stubs: { teleport: true } } })
    await settle()
    expect(no.find('[data-testid="cl-exclude-101"]').exists()).toBe(false)
    no.unmount()
  })

  it('состав на подготовке: «Добавить участников» — выбор вне состава, один запрос (Т7)', async () => {
    setAuth(['ROLE_C_CYCLE', 'ROLE_U_CYCLE_PARTICIPANTS'])
    // списки «исключены» и «вне состава» — по одному на группу
    vi.mocked(cycleLaunchApi.people)
      .mockResolvedValueOnce({ total: 1, facets: { org_units: [], grades: [],
                                                   functional_groups: [], reasons: [] },
                               rows: [{ employee_id: 106, name: 'Активов Акт Активович',
                                        reason: 'вне состава запуска', org_unit: 'QA',
                                        org_unit_id: 3, grade: 'Младший',
                                        functional_group: 'qa', position: 'Тестировщик' }] })
      .mockResolvedValueOnce({ total: 1, facets: { org_units: [], grades: [],
                                                   functional_groups: [], reasons: [] },
                               rows: [{ employee_id: 107, name: 'Новиков Нов Нович',
                                        reason: null, org_unit: 'QA', org_unit_id: 3,
                                        grade: 'Младший', functional_group: 'qa',
                                        position: 'Тестировщик' }] })
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    // кнопка «Добавить участников» — на вкладке состава
    await w.find('[data-testid="cl-people-composition"]').trigger('click')
    await settle()
    await w.find('[data-testid="cl-add-participants"]').trigger('click')
    await settle()
    const dialog = w.find('[data-testid="cl-add-dialog"]')
    expect(dialog.exists()).toBe(true)
    // выбор двух строк встроенным выбором AppTable — включение одним запросом
    await dialog.findAll('input.p-checkbox-input').forEach((c) => c.setValue(true))
    await dialog.find('[data-testid="cl-add-ok"]').trigger('click')
    await settle()
    expect(reviewsApi.includeParticipants).toHaveBeenCalledWith(44, [106, 103])
    w.unmount()
  })

  it('исключённые и вне состава: «Вернуть в цикл» значком строки — include одним сотрудником', async () => {
    setAuth(['ROLE_C_CYCLE', 'ROLE_U_CYCLE_PARTICIPANTS'])
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="cl-people-excluded"]').trigger('click')
    await settle()
    // в списке исключённых мока — Активов (106) с причиной
    await w.find('[data-testid="cl-include-106"]').trigger('click')
    await settle()
    expect(reviewsApi.includeParticipants).toHaveBeenCalledWith(44, [106])
    w.unmount()
  })

  it('ссылки гайда («Состав», «Настройки») открывают вкладки карточки (order:24)', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    // ссылки на вкладки в адресе (?tab=): адрес строит роутер, не строка
    const composition = w.find('[data-testid="cl-wb-0"]')
    expect(composition.attributes('href')).toBe('/admin/cycle-launch/301?tab=composition')
    const settingsLink = w.find('[data-testid="cl-wb-1"]')
    expect(settingsLink.attributes('href')).toBe('/admin/cycle-launch/301?tab=settings')
    // переход по ссылке меняет только ?tab= — карточка не перемонтируется,
    // вкладку переключает адрес
    routeMock.query = { tab: 'composition' }
    await settle()
    expect(w.find('[data-testid="cycle-launch-composition"]').exists()).toBe(true)
    routeMock.query = { tab: 'settings' }
    await settle()
    expect(w.find('[data-testid="cycle-launch-settings"]').exists()).toBe(true)
    w.unmount()
  })

  it('«Переходы →» (история запуска) — за правом ROLE_R_AUDIT', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const no = mount(CycleLaunchCard, { props: { launchId: 301 },
                                        global: { stubs: { teleport: true } } })
    await settle()
    expect(no.find('[data-testid="cycle-launch-transitions-link"]').exists()).toBe(false)
    no.unmount()
    setAuth(['ROLE_C_CYCLE', 'ROLE_R_AUDIT'])
    const yes = mount(CycleLaunchCard, { props: { launchId: 301 },
                                         global: { stubs: { teleport: true } } })
    await settle()
    expect(yes.find('[data-testid="cycle-launch-transitions-link"]').exists()).toBe(true)
    yes.unmount()
  })

  it('не загрузился — явная ошибка', async () => {
    setAuth(['ROLE_C_CYCLE'])
    launchMock.card.mockRejectedValueOnce(new Error('boom'))
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('[data-testid="cycle-launch-error"]').text()).toContain('не загрузился')
    w.unmount()
  })

  it('черновик — редирект в мастер на возобновление', async () => {
    setAuth(['ROLE_C_CYCLE'])
    launchMock.card.mockResolvedValueOnce({
      ...(await launchMock.card()), status: 'draft', name: 'Черновик №301',
    } as CycleLaunchCardData)
    mount(CycleLaunchCard, { props: { launchId: 301 },
                             global: { stubs: { teleport: true } } })
    await settle()
    expect(replace).toHaveBeenCalledWith('/admin/cycle-launch/new?draft=301')
  })
})

describe('CycleLaunchWizard: ступени и черновик', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
    pageLabel.value = null
  })

  it('вход на «Новый цикл» создаёт черновик: POST с пустым телом, адрес называет его, состав виден сразу', async () => {
    setAuth(['ROLE_C_CYCLE'])
    // пустой мир: без фильтров состав — все активные, у демо-сида их нет
    launchMock.preview.mockResolvedValue({ total: 0, rows: [], out_of_scope: 0,
                                           composition_ids: [], excluded_count: 0,
                                           excluded_rows: [] })
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    expect(cycleLaunchApi.createDraft).toHaveBeenCalledTimes(1)
    expect(cycleLaunchApi.createDraft).toHaveBeenCalledWith({
      selection: { org_unit_ids: [], functional_groups: [], grades: [], position_ids: [], employee_ids: [] },
      excluded: [],
      settings: { name: '', period_start: null, period_end: null, stage_deadlines: {} },
      confirmed_step: null,
    })
    expect(replace).toHaveBeenCalledWith({ query: { draft: '900' } })
    // состав виден сразу: пустая выборка — «К проверке» закрыт с объяснением
    await assertStep(w, 'cl-step-composition', true)
    expect(cycleLaunchApi.preview).toHaveBeenCalledWith(expect.objectContaining({
      selection: expect.objectContaining({ org_unit_ids: [], employee_ids: [] }),
      offset: 0, limit: 50 }))
    expect(w.find('[data-testid="cl-to-check"]').attributes('disabled')).toBeDefined()
    expect(w.text()).toContain('Состав пуст')
    // страница зовёт себя «Черновик #N» для крошки каркаса
    expect(labelFor(routeMock.path)).toBe('Черновик #900')
    w.unmount()
    await settle(700)
  })

  it('фильтр по подразделению → preview с аргументами; роли в таблице; пустая роль отмечена', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    launchMock.preview.mockClear()
    await pickUnit(w, 'cl-filter-unit', 1)
    expect(cycleLaunchApi.preview).toHaveBeenCalledWith(expect.objectContaining({
      selection: expect.objectContaining({ org_unit_ids: [1] }),
      excluded: [], offset: 0, limit: 50 }))
    const table = w.find('[data-testid="cl-rows"]')
    expect(table.text()).toContain('Тестов Тест Тестович')
    // роли: руководители, число пиров, оценивающие по типам; пустая роль отмечена
    expect(table.text()).toContain('Гриценко Ольга')
    expect(table.text()).toContain('нет роли')
    // счётчик состава на вкладке
    expect(w.find('[data-testid="cl-tab-composition"]').text()).toContain('(2)')

    // Т3: фильтры состава живут в блоке фильтров своей таблицы — и только там;
    // над таблицей их больше нет, семантика та же (условия отбора — в черновик)
    const appTable = w.findAllComponents(AppTable)
      .find((c) => c.props('tableTestid') === 'cl-rows')!
    for (const testid of ['cl-filter-unit', 'cl-filter-group', 'cl-filter-grade', 'cl-filter-position']) {
      expect(appTable.find(`[data-testid="${testid}"]`).exists(), testid).toBe(true)
    }
    const section = w.find('[data-testid="cl-step-composition"]')
    expect(section.findAllComponents(OrgUnitTreeSelect).length, 'дерево подразделений — одно, внутри таблицы').toBe(1)
    expect(appTable.findComponent(OrgUnitTreeSelect).exists()).toBe(true)

    // Н5: люди в строке — ссылки на карточки сотрудников (роутер, соседняя вкладка)
    const linkByHref = (href: string) =>
      table.findAll('a').find((a) => a.attributes('href') === href)!
    const managerLink = linkByHref('/staff/9')
    expect(managerLink.text()).toBe('Гриценко Ольга')
    expect(managerLink.attributes('target')).toBe('_blank')
    expect(linkByHref('/staff/11').text()).toBe('Доднов Дод')
    const executorLinks = table.findAll('a').filter((a) => a.attributes('href') === '/staff/9')
    expect(executorLinks.length, 'руководитель и оценивающий — обе ссылки на карточку').toBeGreaterThanOrEqual(2)
    w.unmount()
    await settle(700)
  })

  it('смена страницы состава → preview с новым offset и first', async () => {
    setAuth(['ROLE_C_CYCLE'])
    launchMock.preview.mockResolvedValue({ ...(await launchMock.preview()), total: 61 })
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    launchMock.preview.mockClear()
    // страница 2 (0-based событие page=1) — offset 50, :first переведён
    const table = w.findAllComponents(AppTable)
      .find((c) => c.props('tableTestid') === 'cl-rows')!
    table.findComponent(DataTable).vm.$emit('page', { page: 1 })
    await settle()
    expect(cycleLaunchApi.preview).toHaveBeenCalledWith(expect.objectContaining({
      offset: 50, limit: 50 }))
    expect(table.findComponent(DataTable).props('first')).toBe(50)
    w.unmount()
    await settle(700)
  })

  it('кандидаты добавления — вне состава (composition_ids): «уже в составе» не предлагается и с дальнейшей страницы', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="cl-add"]').trigger('click')
    await settle()
    const dialog = w.find('[data-testid="add-dialog"]')
    expect(dialog.exists()).toBe(true)
    // 103 в составе (composition_ids), хотя в строках страницы его нет;
    // 106 вне состава — кандидат
    expect(w.find('[data-testid="add-dialog-add-103"]').exists()).toBe(false)
    expect(w.find('[data-testid="add-dialog-add-101"]').exists()).toBe(false)
    expect(w.find('[data-testid="add-dialog-add-106"]').exists()).toBe(true)
    await w.find('[data-testid="add-dialog-add-106"]').trigger('click')
    await settle(700)
    // добавленный уходит поимённым в состав черновика
    expect(cycleLaunchApi.saveDraft).toHaveBeenCalledWith(900, expect.objectContaining({
      selection: expect.objectContaining({ employee_ids: [106] }) }))
    w.unmount()
    await settle(700)
  })

  it('«Продолжить» другого черновика сбрасывает мастера: отложенная правка — прежнему, новая — новому', async () => {
    setAuth(['ROLE_C_CYCLE'])
    launchMock.card.mockResolvedValueOnce({
      ...(await launchMock.card()),
      id: 12, status: 'draft', name: 'Черновик №12', cycle: null, summary: null,
      updated_at: '2026-12-20T08:00:00',
      params: {
        selection: { org_unit_ids: [1], functional_groups: [], grades: [],
                     position_ids: [], employee_ids: [] },
        excluded: [],
        settings: { name: '', period_start: null, period_end: null,
                    stage_deadlines: {} },
        confirmed_step: null,
      },
    } as CycleLaunchCardData)
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    // правка черновика 900 ещё не сохранена (дебаунс)
    await pickUnit(w, 'cl-filter-unit', 1)
    // адрес сменился на другой черновик ДО истечения дебаунса
    routeMock.query = { draft: '12' }
    await settle()
    // отложенная правка ушла ПРЕЖНЕМУ черновику
    expect(cycleLaunchApi.saveDraft).toHaveBeenCalledWith(900, expect.objectContaining({
      selection: expect.objectContaining({ org_unit_ids: [1] }) }))
    // мастер возобновился на новом черновике, крошка — новый номер
    expect(cycleLaunchApi.card).toHaveBeenCalledWith(12)
    expect(labelFor(routeMock.path)).toBe('Черновик #12')
    // правка после смены уходит в НОВЫЙ черновик
    launchMock.preview.mockResolvedValue({ ...(await launchMock.preview()), total: 1 })
    await pickUnit(w, 'cl-filter-unit', 2)
    await settle(700)
    expect(cycleLaunchApi.saveDraft).toHaveBeenLastCalledWith(12, expect.objectContaining({
      selection: expect.objectContaining({ org_unit_ids: [2] }) }))
    w.unmount()
    await settle(700)
  })

  it('перевёрнутый период: «К обзору запуска» остаётся на настройке с ошибкой у поля; после исправления — обзор открыт', async () => {
    setAuth(['ROLE_C_CYCLE'])
    launchMock.check.mockResolvedValue({ blocking: [], warnings: [], employees: {} })
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    await pickUnit(w, 'cl-filter-unit', 1)
    await w.find('[data-testid="cl-to-check"]').trigger('click')
    await settle()
    await w.find('[data-testid="cl-to-settings"]').trigger('click')
    await settle()
    await w.find('[data-testid="cl-name"]').setValue('H1 2027')
    const pickDate = (testid: string, d: Date) => {
      w.findAllComponents(DatePicker)
        .find((c) => c.attributes('data-testid') === testid)!
        .vm.$emit('update:modelValue', d)
    }
    pickDate('cl-period-start', new Date(2026, 11, 1))
    pickDate('cl-period-end', new Date(2026, 0, 1))
    await settle()
    // заголовок ступени «Запуск» закрыт, отправка не переводит: ошибка у поля периода
    await w.find('[data-testid="cl-to-launch"]').trigger('click')
    await settle()
    await assertStep(w, 'cl-step-launch', false)
    expect(w.find('[data-testid="cl-period-error"]').text()).toContain('раньше начала')
    // период исправлен (дефолтные дедлайны внутри) — отправка открывает обзор запуска
    pickDate('cl-period-end', new Date(2027, 11, 1))
    await settle()
    await w.find('[data-testid="cl-to-launch"]').trigger('click')
    await settle()
    await assertStep(w, 'cl-step-launch', true)
    w.unmount()
    await settle(700)
  })

  it('422 запуска (сервер перепроверяет период) — ступень «Настройка», причина у блока настроек', async () => {
    setAuth(['ROLE_C_CYCLE'])
    launchMock.check.mockResolvedValue({ blocking: [], warnings: [], employees: {} })
    launchMock.launch.mockRejectedValueOnce(new ApiError(
      'период цикла: окончание раньше начала — исправьте период в настройках', { status: 422 }))
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    await pickUnit(w, 'cl-filter-unit', 1)
    await w.find('[data-testid="cl-to-check"]').trigger('click')
    await settle()
    await w.find('[data-testid="cl-to-settings"]').trigger('click')
    await settle()
    await w.find('[data-testid="cl-name"]').setValue('H1 2027')
    await w.find('[data-testid="cl-to-launch"]').trigger('click')
    await settle()
    await w.find('[data-testid="cl-launch"]').trigger('click')
    await settle()
    expect(cycleLaunchApi.launch).toHaveBeenCalledWith(900)
    await assertStep(w, 'cl-step-settings', true)
    expect(w.find('[data-testid="cl-launch-error"]').text()).toContain('окончание раньше начала')
    expect(replace).not.toHaveBeenCalledWith('/admin/cycle-launch/900')
    w.unmount()
    await settle(700)
  })

  it('«Исключить» — окно причины (пресет справочника + комментарий); PUT после дебаунса несёт их раздельно; состав перечитан', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    launchMock.preview
      .mockResolvedValueOnce({ ...(await launchMock.preview()),
        excluded_count: 1,
        excluded_rows: [{ employee_id: 101, reason: 'Ошибка запуска', comment: 'дубль' }] })
    await w.find('[data-testid="cl-exclude-101"]').trigger('click')
    await settle()
    // то же окно причины, что правка состава на карточке: пресет из справочника
    // причин исключения, в заголовке — сотрудник
    const reasonDialog = w.findAllComponents(ReasonDialog)
      .find((d) => d.props('dictCode') === 'cycle-exclude-reason')!
    expect(reasonDialog.exists()).toBe(true)
    expect(reasonDialog.props('header')).toBe('Исключить Тестов Тест Тестович из состава?')
    reasonDialog.vm.$emit('confirm', { reason: 'Ошибка запуска', comment: 'дубль' })
    await settle()
    // исключённый ушёл в «Не включены»: пресет и комментарий одной строкой
    await w.find('[data-testid="cl-tab-excluded"]').trigger('click')
    await settle()
    const excludedTable = w.find('[data-testid="cl-excluded-rows"]')
    expect(excludedTable.text()).toContain('Тестов Тест Тестович')
    expect(excludedTable.text()).toContain('Ошибка запуска — дубль')
    // автосохранение: PUT после дебаунса — пресет и комментарий раздельно
    await settle(700)
    expect(cycleLaunchApi.saveDraft).toHaveBeenCalledWith(900, expect.objectContaining({
      excluded: [{ employee_id: 101, reason: 'Ошибка запуска', comment: 'дубль' }] }))
    // вкладка в адресе страницы
    expect(replace).toHaveBeenCalledWith({ query: { tab: 'excluded' } })
    w.unmount()
    await settle(700)
  })

  it('«Вернуть» снимает исключение: PUT без причины, состав перечитан', async () => {
    setAuth(['ROLE_C_CYCLE'])
    routeMock.query = { draft: '900' }
    launchMock.card.mockResolvedValueOnce({
      ...(await launchMock.card()),
      id: 900, status: 'draft', name: 'Черновик №900', cycle: null, summary: null,
      params: {
        selection: { org_unit_ids: [], functional_groups: [], grades: [],
                     position_ids: [], employee_ids: [] },
        excluded: [{ employee_id: 101, reason: 'новичок' }],
        settings: { name: '', period_start: null, period_end: null,
                    stage_deadlines: {} },
      },
    } as CycleLaunchCardData)
    launchMock.preview.mockResolvedValue({
      ...(await launchMock.preview()),
      excluded_count: 1, excluded_rows: [{ employee_id: 101, reason: 'новичок' }] })
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="cl-tab-excluded"]').trigger('click')
    await settle()
    // сервер после возврата: исключённых нет — перечитанный состав это подтверждает
    launchMock.preview.mockResolvedValue({
      ...(await launchMock.preview()), excluded_count: 0, excluded_rows: [] })
    await w.find('[data-testid="cl-return-101"]').trigger('click')
    await settle(700)
    expect(cycleLaunchApi.saveDraft).toHaveBeenCalledWith(900, expect.objectContaining({
      excluded: [] }))
    w.unmount()
    await settle(700)
  })

  it('фильтры «Не включены» (Т2): поиск по ФИО и причина выбором; снятие возвращает', async () => {
    setAuth(['ROLE_C_CYCLE'])
    routeMock.query = { draft: '900' }
    launchMock.card.mockResolvedValueOnce({
      ...(await launchMock.card()),
      id: 900, status: 'draft', name: 'Черновик №900', cycle: null, summary: null,
      params: {
        selection: { org_unit_ids: [], functional_groups: [], grades: [],
                     position_ids: [], employee_ids: [] },
        excluded: [{ employee_id: 101, reason: 'новичок' },
                   { employee_id: 102, reason: 'открытая сессия прежнего запуска' }],
        settings: { name: '', period_start: null, period_end: null,
                    stage_deadlines: {} },
      },
    } as CycleLaunchCardData)
    launchMock.preview.mockResolvedValue({
      ...(await launchMock.preview()),
      excluded_count: 2,
      excluded_rows: [{ employee_id: 101, reason: 'новичок' },
                      { employee_id: 102, reason: 'открытая сессия прежнего запуска' }] })
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="cl-tab-excluded"]').trigger('click')
    await settle()
    const table = w.find('[data-testid="cl-excluded-rows"]')
    expect(table.findAll('tbody tr')).toHaveLength(2)
    // поиск по ФИО сузил, снятие вернуло
    await w.find('[data-testid="cl-excluded-q"]').setValue('Тестов')
    expect(table.findAll('tbody tr')).toHaveLength(1)
    await w.find('[data-testid="cl-excluded-q"]').setValue('')
    expect(table.findAll('tbody tr')).toHaveLength(2)
    // причина — выбором, сброс возвращает
    await w.find('[data-testid="cl-excluded-reason-filter"]').findComponent(Select)
      .vm.$emit('update:modelValue', 'новичок')
    await settle()
    expect(table.findAll('tbody tr')).toHaveLength(1)
    expect(table.text()).toContain('новичок')
    await w.find('[data-testid="cl-excluded-reason-filter"]').findComponent(Select)
      .vm.$emit('update:modelValue', null)
    await settle()
    expect(table.findAll('tbody tr')).toHaveLength(2)
    w.unmount()
    await settle(700)
  })

  it('проверка с блокирующей: поимённо с путём; «нет пиров» — таблицей с «Сотрудники»/«Исключить» и пояснением', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    await pickUnit(w, 'cl-filter-unit', 1)
    await w.find('[data-testid="cl-to-check"]').trigger('click')
    await settle()
    // проверка уходит тем же составом и исключениями, что черновик
    expect(cycleLaunchApi.check).toHaveBeenCalledWith(expect.objectContaining({
      selection: expect.objectContaining({ org_unit_ids: [1] }) }))
    const blocking = w.find('[data-testid="cl-blocking"]')
    expect(blocking.text()).toContain('Нет руководителя — 1')
    // сотрудники поимённо — ссылками в карточку, в соседней вкладке (из черновика не уводят);
    // адрес строит RouterLink (to): строка «/staff/102» в href делала полную перезагрузку
    // без hash и уводила на дашборд (заказчик 20.12: «ни одна из ссылок не открывает карточку
    // сотрудника, ссылки биты»)
    const link = blocking.find('a')
    expect(link.attributes('href')).toBe('/staff/102')
    expect(link.attributes('target')).toBe('_blank')
    expect(link.text()).toBe('Бэкендов Борис')
    expect(blocking.text()).toContain('карточке сотрудника')
    // предупреждение «нет пиров»: пояснение называет цену и когда править (приказ 21.12)
    const warning = w.find('[data-testid="cl-warning"]')
    expect(warning.text()).toContain('Нет пиров')
    const hint = warning.find('[data-testid="cl-peers-hint"]')
    expect(hint.text()).toContain('некому будет прийти на оценку')
    expect(hint.text()).toContain('после запуска')
    expect(hint.text()).toContain('карточка цикла')
    expect(hint.text()).toContain('На запуск не влияет')
    // строки находки — таблицей (AppTable), строка — не кнопка, действия значками (Т4);
    // «Пиры…» в мастере нет: диалог пиров пишет в цикл, у черновика цикла ещё нет
    const rows = warning.find('[data-testid="cl-warning-rows"]')
    expect(rows.text()).toContain('Бэкендов Борис')
    const person = rows.find('a')
    expect(person.attributes('href')).toBe('/staff/102')
    expect(person.attributes('target')).toBe('_blank')
    expect(rows.find('[data-testid="cl-peers-102"]').exists()).toBe(false)
    expect(rows.find('[data-testid="cl-staff-102"]').exists()).toBe(true)
    expect(rows.find('[data-testid="cl-exclude-issue-102"]').exists()).toBe(true)
    // «К настройке» закрыт, пока есть блокирующие, с объяснением числа
    expect(w.find('[data-testid="cl-to-settings"]').attributes('disabled')).toBeDefined()
    expect(w.find('[data-testid="cl-blocking-note"]').text()).toContain('1')
    w.unmount()
    await settle(700)
  })

  it('«Пиры…» в мастере нет (диалог пиров пишет в цикл, у черновика его нет); «Сотрудники» и «Исключить» есть', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    await pickUnit(w, 'cl-filter-unit', 1)
    await w.find('[data-testid="cl-to-check"]').trigger('click')
    await settle()
    const checkCalls = vi.mocked(cycleLaunchApi.check).mock.calls.length
    // по сотруднику находки модалки пиров нет и запрос на сервер не уходит:
    // пиры правятся после запуска — карточка цикла, вкладка «Проверка»
    expect(w.find('[data-testid="cl-peers-102"]').exists()).toBe(false)
    // «Сотрудники» — соседняя вкладка с адресом от роутера
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    await w.find('[data-testid="cl-staff-102"]').trigger('click')
    await settle()
    expect(openSpy).toHaveBeenCalledWith('/staff?ids=102', '_blank', 'noopener')
    expect(reviewsApi.managerEditPeers).not.toHaveBeenCalled()
    // проверка не перечитывалась без действия над составом
    expect(vi.mocked(cycleLaunchApi.check).mock.calls.length).toBe(checkCalls)
    await assertStep(w, 'cl-step-check', true)
    w.unmount()
    await settle(700)
  })

  it('находка с employees от сервера (контракт Г) — имена из ответа, действия по id', async () => {
    setAuth(['ROLE_C_CYCLE'])
    launchMock.check.mockResolvedValueOnce({
      blocking: [],
      warnings: [{ code: 'no_peers', text: 'Нет пиров — 1', count: 1, employee_ids: [102],
                   employees: [{ id: 102, name: 'Бэкендов Борис (сервер)' }] }],
      employees: {},
    } as unknown as CycleLaunchCheck)
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    await pickUnit(w, 'cl-filter-unit', 1)
    await w.find('[data-testid="cl-to-check"]').trigger('click')
    await settle()
    const rows = w.find('[data-testid="cl-warning-rows"]')
    expect(rows.text()).toContain('Бэкендов Борис (сервер)')
    expect(rows.find('[data-testid="cl-exclude-issue-102"]').exists()).toBe(true)
    w.unmount()
    await settle(700)
  })

  it('проверка чистая: «К настройке» открыт; дефолты выставлены, «Предыдущий цикл» в форме нет (CL4/CL5)', async () => {
    setAuth(['ROLE_C_CYCLE'])
    launchMock.check.mockResolvedValue({ blocking: [], warnings: [], employees: {} })
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    await pickUnit(w, 'cl-filter-unit', 1)
    await w.find('[data-testid="cl-to-check"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="cl-check-clean"]').exists()).toBe(true)
    await w.find('[data-testid="cl-to-settings"]').trigger('click')
    await settle()
    await assertStep(w, 'cl-step-settings', true)
    // дефолты (CL4): период и все дедлайны выставлены, имя — из периода
    expect(w.find('[data-testid="cl-name"]').element as HTMLInputElement).toBeTruthy()
    const nameInput = w.find('[data-testid="cl-name"]')
    expect((nameInput.element as HTMLInputElement).value).toMatch(/Ревью H[12] \d{4}/)
    for (const key of ['period-start', 'period-end', 'deadline-preparation', 'deadline-decision']) {
      const picker = w.findAllComponents(DatePicker)
        .find((c) => c.attributes('data-testid') === `cl-${key}`)
      expect(picker, `cl-${key}`).toBeTruthy()
      expect(picker!.props('modelValue'), `cl-${key} заполнен`).toBeTruthy()
    }
    // «Предыдущий цикл» из формы убран (CL5)
    expect(w.find('[data-testid="cl-prev"]').exists()).toBe(false)
    // форма с дефолтами валидна: отправка открывает обзор запуска
    await w.find('[data-testid="cl-to-launch"]').trigger('click')
    await settle()
    await assertStep(w, 'cl-step-launch', true)
    // обзор называет имя, числа состава и результат проверки
    expect(w.find('[data-testid="cl-review-composition"]').text()).toContain('2')
    expect(w.find('[data-testid="cl-review-check"]').text()).toContain('блокирующих — 0')
    w.unmount()
    await settle(700)
  })

  it('правила настроек (CL4/Ф1): пустое имя и дедлайн вне периода — «поле — причина» у поля, обзор закрыт', async () => {
    setAuth(['ROLE_C_CYCLE'])
    launchMock.check.mockResolvedValue({ blocking: [], warnings: [], employees: {} })
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    await pickUnit(w, 'cl-filter-unit', 1)
    await w.find('[data-testid="cl-to-check"]').trigger('click')
    await settle()
    await w.find('[data-testid="cl-to-settings"]').trigger('click')
    await settle()
    // имя стёрто: отправка остаётся на настройке, ошибка у поля имени
    await w.find('[data-testid="cl-name"]').setValue('')
    const far = new Date()
    far.setDate(far.getDate() + 200) // за пределами дефолтного полугодия
    w.findAllComponents(DatePicker)
      .find((c) => c.attributes('data-testid') === 'cl-deadline-preparation')!
      .vm.$emit('update:modelValue', far)
    await settle()
    await w.find('[data-testid="cl-to-launch"]').trigger('click')
    await settle()
    await assertStep(w, 'cl-step-launch', false)
    expect(w.find('[data-testid="cl-name-error"]').text()).toContain('Название — задайте')
    expect(w.find('[data-testid="cl-deadline-preparation-error"]').text())
      .toContain('вне периода')
    // ввод сохранён: дедлайн остался выставленным
    const picker = w.findAllComponents(DatePicker)
      .find((c) => c.attributes('data-testid') === 'cl-deadline-preparation')!
    expect(picker.props('modelValue')).toEqual(far)
    // исправили имя — остаётся ошибка дедлайна, обзор по-прежнему закрыт
    await w.find('[data-testid="cl-name"]').setValue('H1 2027')
    await w.find('[data-testid="cl-to-launch"]').trigger('click')
    await settle()
    await assertStep(w, 'cl-step-launch', false)
    expect(w.find('[data-testid="cl-deadline-preparation-error"]').exists()).toBe(true)
    // дедлайн в пределах периода — обзор открыт
    const ok = new Date()
    ok.setDate(ok.getDate() + 14)
    picker.vm.$emit('update:modelValue', ok)
    await settle()
    await w.find('[data-testid="cl-to-launch"]').trigger('click')
    await settle()
    await assertStep(w, 'cl-step-launch', true)
    w.unmount()
    await settle(700)
  })

  it('«Запустить цикл»: модалка называет имя и числа; launch с draft_id; карточка запуска', async () => {
    setAuth(['ROLE_C_CYCLE'])
    launchMock.check.mockResolvedValue({ blocking: [], warnings: [], employees: {} })
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    await pickUnit(w, 'cl-filter-unit', 1)
    await w.find('[data-testid="cl-to-check"]').trigger('click')
    await settle()
    await w.find('[data-testid="cl-to-settings"]').trigger('click')
    await settle()
    await w.find('[data-testid="cl-name"]').setValue('H1 2027')
    await w.find('[data-testid="cl-to-launch"]').trigger('click')
    await settle()
    await w.find('[data-testid="cl-launch"]').trigger('click')
    await settle()
    // модалка называет имя, число состава и вне состава
    expect(confirmAsk).toHaveBeenLastCalledWith(expect.objectContaining({
      header: 'Запустить цикл?',
      message: expect.stringContaining('«H1 2027»'),
      okLabel: 'Запустить цикл' }))
    // перед запуском черновик сохранён и конвертируется: launch с draft_id
    expect(cycleLaunchApi.launch).toHaveBeenCalledWith(900)
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      summary: expect.stringContaining('запущен') }))
    expect(replace).toHaveBeenCalledWith('/admin/cycle-launch/900')
    w.unmount()
    await settle(700)
  })

  it('дубль имени (409 на запуске) — ошибка у поля имени на «Настройке»', async () => {
    setAuth(['ROLE_C_CYCLE'])
    launchMock.check.mockResolvedValue({ blocking: [], warnings: [], employees: {} })
    launchMock.launch.mockRejectedValueOnce(
      new ApiError('цикл «H1 2027» уже существует', { status: 409 }))
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    await pickUnit(w, 'cl-filter-unit', 1)
    await w.find('[data-testid="cl-to-check"]').trigger('click')
    await settle()
    await w.find('[data-testid="cl-to-settings"]').trigger('click')
    await settle()
    await w.find('[data-testid="cl-name"]').setValue('H1 2027')
    await w.find('[data-testid="cl-to-launch"]').trigger('click')
    await settle()
    await w.find('[data-testid="cl-launch"]').trigger('click')
    await settle()
    // мастер остался, ошибка показана у поля имени
    await assertStep(w, 'cl-step-settings', true)
    expect(w.find('[data-testid="cl-name-error"]').text()).toContain('уже существует')
    expect(replace).not.toHaveBeenCalledWith('/admin/cycle-launch/900')
    w.unmount()
    await settle(700)
  })

  it('возобновление черновика (?draft=ID): поля из сохранённого, создания нет, правок не помечено', async () => {
    setAuth(['ROLE_C_CYCLE'])
    routeMock.query = { draft: '12' }
    launchMock.card.mockResolvedValueOnce({
      ...(await launchMock.card()),
      id: 12, status: 'draft', name: 'Черновик №12', cycle: null, summary: null,
      params: {
        selection: { org_unit_ids: [1], functional_groups: [], grades: [],
                     position_ids: [], employee_ids: [103] },
        excluded: [{ employee_id: 102, reason: 'новичок' }],
        settings: { name: '', period_start: '2027-01-01', period_end: null,
                    stage_deadlines: { 'preparation': '2027-01-15' } },
        confirmed_step: null,
      },
    } as CycleLaunchCardData)
    // сервер перечитанного состава — с тем же исключённым
    launchMock.preview.mockResolvedValue({
      ...(await launchMock.preview()),
      excluded_count: 1, excluded_rows: [{ employee_id: 102, reason: 'новичок' }] })
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    expect(cycleLaunchApi.card).toHaveBeenCalledWith(12)
    // состав пересчитан по актуальным данным; исключение прежнего черновика (свободный
    // текст без пресета) уходит как есть, с пустым комментарием
    expect(cycleLaunchApi.preview).toHaveBeenCalledWith(expect.objectContaining({
      selection: expect.objectContaining({ org_unit_ids: [1], employee_ids: [103] }),
      excluded: [{ employee_id: 102, reason: 'новичок', comment: '' }] }))
    expect(labelFor(routeMock.path)).toBe('Черновик #12')
    // возобновление — не правка: черновик не создаётся и не сохраняется
    expect(cycleLaunchApi.createDraft).not.toHaveBeenCalled()
    await settle(700)
    expect(cycleLaunchApi.saveDraft).not.toHaveBeenCalled()
    // исключённый из сохранённого — на вкладке «Не включены» с причиной
    await w.find('[data-testid="cl-tab-excluded"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="cl-excluded-rows"]').text()).toContain('новичок')
    w.unmount()
    await settle(700)
  })

  it('«К проверке» подтверждает состав, «К настройке» — проверку: saveDraft несёт confirmed_step (CL2)', async () => {
    setAuth(['ROLE_C_CYCLE'])
    launchMock.check.mockResolvedValue({ blocking: [], warnings: [], employees: {} })
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    await pickUnit(w, 'cl-filter-unit', 1)
    await settle(700)
    vi.mocked(cycleLaunchApi.saveDraft).mockClear()
    await w.find('[data-testid="cl-to-check"]').trigger('click')
    await settle(700)
    expect(cycleLaunchApi.saveDraft).toHaveBeenLastCalledWith(900,
      expect.objectContaining({ confirmed_step: 'composition' }))
    await w.find('[data-testid="cl-to-settings"]').trigger('click')
    await settle(700)
    expect(cycleLaunchApi.saveDraft).toHaveBeenLastCalledWith(900,
      expect.objectContaining({ confirmed_step: 'check' }))
    w.unmount()
    await settle(700)
  })

  it('возобновление открывает ступень ПОСЛЕ подтверждённой (CL2); правка состава откатывает подтверждение', async () => {
    setAuth(['ROLE_C_CYCLE'])
    routeMock.query = { draft: '12' }
    launchMock.card.mockResolvedValueOnce({
      ...(await launchMock.card()),
      id: 12, status: 'draft', name: 'Черновик №12', cycle: null, summary: null,
      params: {
        selection: { org_unit_ids: [1], functional_groups: [], grades: [],
                     position_ids: [], employee_ids: [] },
        excluded: [],
        settings: { name: 'H1 2027', period_start: '2027-01-01', period_end: '2027-06-30',
                    stage_deadlines: { preparation: '2027-01-15', 'self-review': '2027-02-01',
                                       'peer-review': '2027-03-01', 'leader-assessment': '2027-04-01',
                                       calibration: '2027-05-01', decision: '2027-06-15' } },
        confirmed_step: 'check',
      },
    } as CycleLaunchCardData)
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    // проверка подтверждена — черновик открыт на «Настройке», а не на «Составе»
    await assertStep(w, 'cl-step-settings', true)
    await assertStep(w, 'cl-step-composition', false)
    // правка состава откатывает подтверждение: confirmed_step сброшен в null
    await pickUnit(w, 'cl-filter-unit', 2)
    await settle(700)
    expect(cycleLaunchApi.saveDraft).toHaveBeenLastCalledWith(12,
      expect.objectContaining({ confirmed_step: null }))
    w.unmount()
    await settle(700)
  })

  it('«Исключить» прямо из находки проверки: то же окно причины, проверка и состав перечитаны, ступень не сменилась (CL3)', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    await pickUnit(w, 'cl-filter-unit', 1)
    await w.find('[data-testid="cl-to-check"]').trigger('click')
    await settle()
    launchMock.preview.mockClear()
    launchMock.check.mockClear()
    // сервер после исключения: состав без Бэкендова (preview несёт excluded в теле)
    launchMock.preview.mockResolvedValue({
      ...(await launchMock.preview()),
      total: 1, excluded_count: 1,
      excluded_rows: [{ employee_id: 102, reason: 'Ошибка запуска', comment: 'е2е: выкинуть нафиг' }] })
    await w.find('[data-testid="cl-exclude-issue-102"]').trigger('click')
    await settle()
    // та же модалка с причиной, что и на «Составе»
    const reasonDialog = w.findAllComponents(ReasonDialog)
      .find((d) => d.props('dictCode') === 'cycle-exclude-reason')!
    expect(reasonDialog.props('header')).toBe('Исключить Бэкендов Борис из состава?')
    reasonDialog.vm.$emit('confirm', { reason: 'Ошибка запуска', comment: 'е2е: выкинуть нафиг' })
    await settle()
    // состав и проверка перечитаны — находка уходит без смены ступени
    expect(cycleLaunchApi.preview).toHaveBeenCalled()
    expect(cycleLaunchApi.check).toHaveBeenCalledTimes(1)
    await assertStep(w, 'cl-step-check', true)
    await settle(700)
    expect(cycleLaunchApi.saveDraft).toHaveBeenCalledWith(900, expect.objectContaining({
      excluded: [{ employee_id: 102, reason: 'Ошибка запуска', comment: 'е2е: выкинуть нафиг' }] }))
    w.unmount()
    await settle(700)
  })
})

describe('CycleLaunchWizard: автосохранение черновика', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
    pageLabel.value = null
  })

  it('правка состава уходит PUT-ом после дебаунса; состояние сохранения видно', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    // черновик создан при входе — «Сохранено»
    expect(cycleLaunchApi.createDraft).toHaveBeenCalledTimes(1)
    expect(w.find('[data-testid="cl-save-state"]').text()).toMatch(/^Сохранено в \d{2}:\d{2}$/)
    await pickUnit(w, 'cl-filter-unit', 1)
    await settle(700)
    expect(cycleLaunchApi.saveDraft).toHaveBeenCalledTimes(1)
    expect(cycleLaunchApi.saveDraft).toHaveBeenCalledWith(900, expect.objectContaining({
      selection: expect.objectContaining({ org_unit_ids: [1] }) }))
    w.unmount()
    await settle(700)
  })

  it('настройки сохраняются сами: имя и период — тем же обновлением черновика', async () => {
    setAuth(['ROLE_C_CYCLE'])
    // на ступень «Настройка» без проверки не пройти — идём по ступеням мастера
    launchMock.check.mockResolvedValue({ blocking: [], warnings: [], employees: {} })
    launchMock.preview.mockResolvedValue({ ...(await launchMock.preview()), total: 1 })
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    await pickUnit(w, 'cl-filter-unit', 1)
    await settle(700)
    vi.mocked(cycleLaunchApi.saveDraft).mockClear()
    await w.find('[data-testid="cl-to-check"]').trigger('click')
    await settle()
    await w.find('[data-testid="cl-to-settings"]').trigger('click')
    await settle()
    await w.find('[data-testid="cl-name"]').setValue('H1 2027')
    await settle(700)
    expect(cycleLaunchApi.saveDraft).toHaveBeenCalledWith(900, expect.objectContaining({
      settings: expect.objectContaining({ name: 'H1 2027' }) }))
    // период — локальная дата без сдвига в UTC
    const picker = w.findAllComponents(DatePicker)
      .find((c) => c.attributes('data-testid') === 'cl-period-start')!
    picker.vm.$emit('update:modelValue', new Date(2027, 0, 15))
    await settle(700)
    expect(cycleLaunchApi.saveDraft).toHaveBeenLastCalledWith(900, expect.objectContaining({
      settings: expect.objectContaining({ period_start: '2027-01-15' }) }))
    w.unmount()
    await settle(700)
  })

  it('уход из мастера дожидается сохранения: guard ушёл — черновик сохранён до таймера', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    await pickUnit(w, 'cl-filter-unit', 1)
    // route leave до истечения дебаунса — flush немедленно
    await leaveGuardBox.guard!()
    expect(cycleLaunchApi.saveDraft).toHaveBeenCalledTimes(1)
    expect(w.find('[data-testid="cl-save-state"]').text()).toMatch(/^Сохранено в/)
    w.unmount()
    await settle(700)
  })

  // закрытый мастер адрес не трогает (Н.11): ответ создания пришёл после начала ухода
  /** мастер с созданием черновика в полёте: answer отпускает ответ сервера */
  async function mountWithPendingCreate() {
    let answer!: (v: { id: number; updated_at: string | null }) => void
    vi.mocked(cycleLaunchApi.createDraft).mockImplementationOnce(() => new Promise((r) => { answer = r }))
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    return { w, answer }
  }

  it('ответ создания пришёл после начала ухода — адрес не тронут', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const { w, answer } = await mountWithPendingCreate()
    // ушли, ответ создания ещё в полёте
    await leaveGuardBox.guard!()
    answer({ id: 777, updated_at: null })
    await settle()
    expect(replace).not.toHaveBeenCalled()
    w.unmount()
    await settle(700)
  })

  it('уход не состоялся (afterEach с неудачей по той же навигации) — мастер снова открыт: поздний ответ называет адрес',
    async () => {
      setAuth(['ROLE_C_CYCLE'])
      const { w, answer } = await mountWithPendingCreate()
      const away = { path: '/dashboard' }
      await leaveGuardBox.guard!(away)
      afterEachBox.hook!(away, {}, {})
      answer({ id: 777, updated_at: null })
      await settle()
      expect(replace).toHaveBeenCalledWith({ query: { draft: '777' } })
      w.unmount()
      await settle(700)
    })

  it('уход упал исключением в гварде (onError) — мастер снова открыт: поздний ответ называет адрес', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const { w, answer } = await mountWithPendingCreate()
    const away = { path: '/dashboard' }
    await leaveGuardBox.guard!(away)
    onErrorBox.hook!(new Error('гвард упал'), away)
    answer({ id: 777, updated_at: null })
    await settle()
    expect(replace).toHaveBeenCalledWith({ query: { draft: '777' } })
    w.unmount()
    await settle(700)
  })

  it('отменённый уход чужой навигацией не открывает мастера: afterEach той, прежней, — не по той', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const { w, answer } = await mountWithPendingCreate()
    // ушли (A) — и тут же ушли ещё раз (B): A отменена навигацией B, её неудача не моя
    const first = { path: '/dashboard' }
    await leaveGuardBox.guard!(first)
    const second = { path: '/my-review' }
    await leaveGuardBox.guard!(second)
    afterEachBox.hook!(first, {}, {})
    answer({ id: 777, updated_at: null })
    await settle()
    expect(replace).not.toHaveBeenCalled()
    w.unmount()
    await settle(700)
  })
})

describe('CycleDashboardView: дашборд — только просмотр (приказ 21.12)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
    pageLabel.value = null
  })

  it('переходов стадии и «Напомнить» нет; «Новый цикл» убран; «Управлять циклом» ведёт в карточку этого цикла', async () => {
    setAuth(['ROLE_R_DASHBOARD', 'ROLE_C_CYCLE'])
    const w = mount(CycleDashboardView, { global: { stubs: { teleport: true } } })
    await settle()
    // блок переходов переехал в карточку цикла: кнопок переходов на дашборде нет
    expect(w.text()).not.toContain('Начать сбор ачивок')
    // «Напомнить» нет — напоминания уходят из карточки; названия находок остаются видны
    expect(w.text()).not.toContain('Напомнить')
    expect(w.text()).toContain('Нет ачивок')
    // до-джойна нет (Н10): управление составом начатого цикла — на карточке,
    // вкладка «Проверка»; дашборд только смотрит состояние
    expect(w.find('[data-testid="dojoin-btn"]').exists()).toBe(false)
    expect(w.text()).not.toContain('до-джойн')
    // создание цикла — только из раздела «Запуски циклов»
    expect(w.find('[data-testid="btn-new-cycle"]').exists()).toBe(false)
    // «Управлять циклом» — карточка ЭТОГО цикла: строка запуска найдена по cycle_id;
    // читатель «нужны все» — дашборд просит все статусы (без параметра)
    expect(cycleLaunchApi.list).toHaveBeenCalledWith(null)
    expect(w.find('[data-testid="manage-cycle-link"]').text()).toContain('Управлять циклом')
    expect(w.find('[data-testid="manage-cycle-link"]').attributes('href')).toBe('/admin/cycle-launch/301')
    w.unmount()

    // запуска у цикла нет (нет строки с cycle_id) — ссылка ведёт в список запусков
    launchMock.list.mockResolvedValueOnce({ items: [], status_counts: {} })
    const w2 = mount(CycleDashboardView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w2.find('[data-testid="manage-cycle-link"]').attributes('href')).toBe('/admin/cycle-launch')
    w2.unmount()
  })

  it('без ROLE_C_CYCLE ссылки «Управлять циклом» нет и запроса запусков нет (Ф2: право раньше запроса)', async () => {
    // live 21.12: руководитель без админ-прав открывал дашборд — список запусков
    // запрашивался без права, 403 и тост ошибки при каждом открытии
    setAuth(['ROLE_R_DASHBOARD'])
    const w = mount(CycleDashboardView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.text()).toContain('Дашборд цикла')
    expect(w.find('[data-testid="manage-cycle-link"]').exists()).toBe(false)
    expect(cycleLaunchApi.list).not.toHaveBeenCalled()
    w.unmount()
  })
})
