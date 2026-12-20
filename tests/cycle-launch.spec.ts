import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import Select from 'primevue/select'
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
    list: vi.fn(async (): Promise<CycleLaunchRow[]> => [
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
    ]),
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
// адрес — реактивный: вкладки админки не перемонтируются; guard ухода из мастера
// перехватывается тестами автосохранения
const { routeMock, leaveGuardBox } = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  return {
    routeMock: reactive({ path: '/admin/cycle-launch', query: {} as Record<string, string> }),
    leaveGuardBox: { guard: null as null | (() => Promise<void>) },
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
                                    distribution_variants: {}, by_department: {}, actions: [] })),
    transitions: vi.fn(async () => ({ stage: 'preparation', stage_label: 'Подготовка',
                                      transitions: [] })) },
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
  useRouter: () => ({ push, replace, resolve: (href: string) => ({ href }) }),
  useRoute: () => routeMock,
  onBeforeRouteLeave: (guard: () => Promise<void>) => { leaveGuardBox.guard = guard },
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
import Dialog from 'primevue/dialog'
import OrgUnitTreeSelect from '../src/components/OrgUnitTreeSelect.vue'
import { cycleLaunchApi } from '../src/api/endpoints'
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

/** PrimeVue Select: выбор = эмит update:modelValue (как выбрал пользователь) */
async function pick(w: ReturnType<typeof mount>, testid: string, value: unknown) {
  const sel = w.findAllComponents(Select).find((c) => c.attributes('data-testid') === testid)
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
    expect(cycleLaunchApi.list).toHaveBeenCalledWith()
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

  it('фильтры по выведенным колонкам: статус, автор (за ROLE_R_USERS), поиск по названию — на клиенте', async () => {
    setAuth(['ROLE_C_CYCLE', 'ROLE_R_USERS'])
    const w = mount(CycleLaunchTab, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('[data-testid="cycle-launch-author-filter"]').exists()).toBe(true)
    const rows = () => w.findAll('tbody tr').length

    await pick(w, 'cycle-launch-status-filter', 'draft')
    expect(cycleLaunchApi.list).toHaveBeenCalledTimes(1) // фильтр клиентский
    expect(rows()).toBe(1)

    await pick(w, 'cycle-launch-status-filter', null)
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

describe('CycleLaunchCard: карточка запуска', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
    pageLabel.value = null
  })

  it('запущенный: блоки состояния, состава-ссылок, настроек, снимка проверки; всё ссылается', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    expect(cycleLaunchApi.card).toHaveBeenCalledWith(301)
    expect(w.find('[data-testid="cycle-launch-title"]').text()).toContain('H1 2027')
    expect(w.find('[data-testid="cycle-launch-status"]').text()).toBe('Запущен')
    expect(w.find('[data-testid="cycle-launch-meta"]').text())
      .toContain('Запустил: Рукля Рукля Рукляевна')

    // цикл: стадия словом и что происходит сейчас (К5)
    expect(w.find('[data-testid="cycle-launch-stage"]').text()).toBe('подготовка')
    expect(w.find('[data-testid="cycle-launch-stage-hint"]').text()).toContain('Состав зафиксирован')

    // состав: числа-ссылки на вкладки списков (Т5 — фильтр в адресе;
    // стаб RouterLink печатает объект `to` JSON-ом — сверяем содержимое)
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
    expect(facetTo.query.tab).toBe('composition')
    expect(facetTo.query.org_unit).toBe('1')

    // настройки: период, дедлайны; «Предыдущий цикл» из карточки убран (CL5)
    const settings = w.find('[data-testid="cycle-launch-settings"]').text()
    expect(settings).toContain('2027-01-01 — 2027-06-30')
    expect(settings).toContain('сбор ачивок: до 2027-02-01')
    expect(settings).not.toContain('#7')
    expect(settings).not.toContain('Предыдущий')

    // снимок проверки при запуске: предупреждение поимённо, ссылка в карточку
    const check = w.find('[data-testid="cycle-launch-check"]')
    expect(check.find('[data-testid="cycle-launch-check-warning"]').text()).toContain('Нет пиров')
    const person = check.find('[data-testid="cycle-launch-check-warning"] a')
    expect(person.attributes('href')).toBe('/staff/102')
    expect(person.attributes('target')).toBe('_blank')
    expect(person.text()).toBe('Бэкендов Борис')

    // ссылка на дашборд — RouterLink (стаб печатает адрес `to` в href)
    expect(w.find('[data-testid="cycle-launch-dashboard"]').attributes('href')).toBe('/dashboard')
    // крошка называет имя цикла
    expect(labelFor(routeMock.path)).toBe('H1 2027')
    w.unmount()
  })

  it('вкладки списков: состав — люди со ссылками; исключённые — с причинами (адрес ?tab=)', async () => {
    setAuth(['ROLE_C_CYCLE'])
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    // вкладка «Состав» по умолчанию — люди со ссылками в карточки (CL1)
    const row = w.find('[data-testid="cl-composition-rows"] tbody tr')
    const person = row.find('a')
    expect(person.attributes('href')).toBe('/staff/101')
    expect(person.attributes('target')).toBe('_blank')
    expect(row.text()).toContain('Тестов Тест Тестович')
    expect(row.text()).toContain('Платформа')
    // переключение вкладки — в адресе (?tab=)
    await w.find('[data-testid="cl-people-excluded"]').trigger('click')
    await settle()
    expect(replace).toHaveBeenCalledWith({ path: routeMock.path, query: { tab: 'excluded' } })
    // исключённые — поимённо с причиной
    const excludedRow = w.find('[data-testid="cl-excluded-rows"] tbody tr')
    expect(excludedRow.text()).toContain('Активов Акт Активович')
    expect(excludedRow.text()).toContain('новичок, меньше трёх месяцев')
    // вкладка «вне состава» — с пометкой запуска
    await w.find('[data-testid="cl-people-out"]').trigger('click')
    await settle()
    const outRow = w.find('[data-testid="cl-out-rows"] tbody tr')
    expect(outRow.text()).toContain('вне состава запуска')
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

  it('запуск без снимка проверки (до 21.12) — честная строка вместо снимка', async () => {
    setAuth(['ROLE_C_CYCLE'])
    launchMock.card.mockResolvedValueOnce({
      ...(await launchMock.card()),
      summary: { employees: 25, out_of_scope: 6, excluded: 1, check: null },
    } as CycleLaunchCardData)
    const w = mount(CycleLaunchCard, { props: { launchId: 301 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('[data-testid="cycle-launch-check-legacy"]').text())
      .toContain('не сохранялся')
    w.unmount()
  })

  it('«Переходы →» — за правом ROLE_R_AUDIT', async () => {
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

  it('«Исключить» — модалка с причиной; PUT после дебаунса несёт причину; состав перечитан', async () => {
    setAuth(['ROLE_C_CYCLE'])
    confirmAsk.mockResolvedValueOnce('новичок, меньше трёх месяцев')
    const w = mount(CycleLaunchWizard, { global: { stubs: { teleport: true } } })
    await settle()
    launchMock.preview
      .mockResolvedValueOnce({ ...(await launchMock.preview()),
        excluded_count: 1,
        excluded_rows: [{ employee_id: 101, reason: 'новичок, меньше трёх месяцев' }] })
    await w.find('[data-testid="cl-exclude-101"]').trigger('click')
    await settle()
    // подтверждение называет сотрудника, поле причины названо
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      header: 'Исключить Тестов Тест Тестович из состава?',
      inputLabel: 'Причина', okLabel: 'Исключить' }))
    // исключённый ушёл в «Не включены» с причиной
    await w.find('[data-testid="cl-tab-excluded"]').trigger('click')
    await settle()
    const excludedTable = w.find('[data-testid="cl-excluded-rows"]')
    expect(excludedTable.text()).toContain('Тестов Тест Тестович')
    expect(excludedTable.text()).toContain('новичок, меньше трёх месяцев')
    // автосохранение: PUT после дебаунса с телом исключённого
    await settle(700)
    expect(cycleLaunchApi.saveDraft).toHaveBeenCalledWith(900, expect.objectContaining({
      excluded: [{ employee_id: 101, reason: 'новичок, меньше трёх месяцев' }] }))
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

  it('проверка с блокирующей: красный блок с поимённым списком и путём, «К настройке» закрыт с объяснением; предупреждение — свёрнуто', async () => {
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
    // предупреждение — отдельным блоком со свёрнутым списком
    const warning = w.find('[data-testid="cl-warning"]')
    expect(warning.text()).toContain('Нет пиров')
    expect(warning.find('details').exists()).toBe(true)
    // «К настройке» закрыт, пока есть блокирующие, с объяснением числа
    expect(w.find('[data-testid="cl-to-settings"]').attributes('disabled')).toBeDefined()
    expect(w.find('[data-testid="cl-blocking-note"]').text()).toContain('1')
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
    // состав пересчитан по актуальным данным
    expect(cycleLaunchApi.preview).toHaveBeenCalledWith(expect.objectContaining({
      selection: expect.objectContaining({ org_unit_ids: [1], employee_ids: [103] }),
      excluded: [{ employee_id: 102, reason: 'новичок' }] }))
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

  it('«Исключить» прямо из находки проверки: модалка с причиной, проверка и состав перечитаны, ступень не сменилась (CL3)', async () => {
    setAuth(['ROLE_C_CYCLE'])
    confirmAsk.mockResolvedValueOnce('е2е: выкинуть нафиг из состава')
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
      excluded_rows: [{ employee_id: 102, reason: 'е2е: выкинуть нафиг из состава' }] })
    await w.find('[data-testid="cl-exclude-issue-102"]').trigger('click')
    await settle()
    // та же модалка с причиной, что и на «Составе»
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      header: 'Исключить Бэкендов Борис из состава?',
      inputLabel: 'Причина', okLabel: 'Исключить' }))
    // состав и проверка перечитаны — находка уходит без смены ступени
    expect(cycleLaunchApi.preview).toHaveBeenCalled()
    expect(cycleLaunchApi.check).toHaveBeenCalledTimes(1)
    await assertStep(w, 'cl-step-check', true)
    await settle(700)
    expect(cycleLaunchApi.saveDraft).toHaveBeenCalledWith(900, expect.objectContaining({
      excluded: [{ employee_id: 102, reason: 'е2е: выкинуть нафиг из состава' }] }))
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
})

describe('CycleDashboardView: «Новый цикл» ведёт в мастер раздела (cycle-launch)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.query = {}
    pageLabel.value = null
  })

  it('клик «Новый цикл» — router.push на /admin/cycle-launch/new; модалки создания на дашборде нет', async () => {
    setAuth(['ROLE_R_DASHBOARD', 'ROLE_C_CYCLE'])
    // кнопка в шаблоне зовёт $router: настоящий роутер в тестах не ставится —
    // подставляем мок с тем же push, что в моке vue-router
    const w = mount(CycleDashboardView, {
      global: { stubs: { teleport: true },
                // $route/$confirm и прочие глобалы дашборду не нужны — только $router
                config: { globalProperties: { $router: { push } } as unknown as typeof config.global.config.globalProperties } },
    })
    await settle()
    // модалки создания цикла больше нет — сценарий «Создание только через черновик»
    expect(w.findAllComponents(Dialog).length).toBeLessThanOrEqual(1)
    await w.find('[data-testid="btn-new-cycle"]').trigger('click')
    await settle()
    expect(push).toHaveBeenCalledWith('/admin/cycle-launch/new')
    w.unmount()
  })
})
