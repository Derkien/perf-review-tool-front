import { SESSION_GOALS } from './goals'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'

// мок API-слоя и роутера/тостов для интеграционного теста страницы
vi.mock('../src/api/endpoints', () => ({
  competenciesApi: { sessionGoals: vi.fn(async () => SESSION_GOALS),
    schemasCoverage: vi.fn(async () => []),
    questionnaires: vi.fn(async () => []) },
  reviewsApi: {
    cycles: vi.fn(async () => [
      { id: 7, name: 'Тест-цикл', stage: 'self-review' },
    ]),
    participants: vi.fn(async () => ({ cycle_id: 7, included_count: 2, excluded: [] })),
    excludeParticipants: vi.fn(async () => ({ cycle_id: 7, excluded: 1 })),
    includeParticipants: vi.fn(async () => ({ cycle_id: 7, included: 1 })),
    broadcast: vi.fn(async () => ({ sent: 1, template: 'custom' })),
    sendAssignments: vi.fn(async () => ({ created: 2, notified: 2 })),
  },
  trackAction: vi.fn(),
  staffApi: {
    orgUnits: vi.fn(async () => []),
    listEmployees: vi.fn(async () => [
      { id: 1, full_name: 'Алёшин Алёша', functional_group: 'backend', grade: 'Основной 1',
        org_unit: 'Группа X', manager: 'Лидеров Лид', can_view_profile: true },
      { id: 2, full_name: 'Борисов Борис', functional_group: 'backend', grade: 'Основной 1',
        org_unit: 'Группа X', manager: 'Лидеров Лид', can_view_profile: true },
    ]),
  },
  // фильтр ?position= называет должность из справочника (change position-dictionaries)
  positionsApi: {
    list: vi.fn(async () => [{ id: 3, name: 'Разработчик бэкенд', employees: 2, rates: 3 }]),
  },
}))
// запрос роутера — состояние адреса (реактивный, как настоящий route): тесты
// списка по ссылке (?ids=…) меняют его перед монтированием
const { route, routerReplace, routerPush } = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  return {
    route: reactive({ path: '/staff', query: {} as Record<string, string> }),
    // replace применяется как у настоящего роутера: query страницы меняется
    routerReplace: vi.fn(async (location?: { query?: Record<string, string> }) => {
      if (location && 'query' in location) route.query = location.query ?? {}
      return undefined
    }),
    routerPush: vi.fn(async () => undefined),
  }
})
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: routerPush, replace: routerReplace }),
  useRoute: () => route,
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))
// модалка подтверждения — мок с настоящим контрактом ask(): '' без инпута,
// null — отмена; здесь — «причина» (диалог исключения с инпутом)
const { staffAsk } = vi.hoisted(() => ({
  staffAsk: vi.fn(async (): Promise<string | null> => 'причина'),
}))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask: staffAsk }),
}))

// адрес общий на файл: тесты ссылки ставят ?ids=… — перед каждым тестом он чистый,
// иначе список «по ссылке» доставался соседям в зависимости от порядка
beforeEach(() => { route.query = {} })

// v-tooltip не регистрируем — глушим предупреждения о директивах/компонентах
config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]
// RouterLink без роутера — стабильной ссылкой: модалки с общим блоком «детали»
// проверяем по адресам переходов (реальному RouterLink нужен роутер)
config.global.stubs = { ...config.global.stubs, RouterLink: { template: '<a :href="to"><slot /></a>', props: ['to'] } }

import StaffRowActions from '../src/components/StaffRowActions.vue'
import MassActionBar from '../src/components/MassActionBar.vue'
import OrgUnitTreeSelect from '../src/components/OrgUnitTreeSelect.vue'
import StaffListView from '../src/views/StaffListView.vue'
import { competenciesApi, reviewsApi, staffApi, trackAction } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'

function mountPage() {
  return mount(StaffListView, {
    global: { stubs: { teleport: true } },
  })
}

const ALL = {
  canExclude: true, canInclude: true, canBroadcast: true, canSend: true, sendWindow: true,
}

/** руководитель с подчинёнными, без прав управления циклом: список грузится в режиме «моих» */
function setManager() {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = {
    id: 3, email: 'lead@itgri.ru', full_name: 'Л', role: 'line-manager', roles: ['line-manager'],
    permissions: ['ROLE_R_STAFF'], has_subordinates: true,
  } as any
  return auth
}

/** администратор с полными правами на список и участников цикла */
function setAdmin() {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = {
    id: 1, email: 'a@itgri.ru', full_name: 'A', role: 'admin', roles: ['admin'],
    permissions: ['ROLE_R_STAFF', 'ROLE_U_CYCLE_PARTICIPANTS', 'ROLE_C_CYCLE_BROADCAST',
                  'ROLE_C_PEER_ASSIGNMENT'],
    has_subordinates: true,
  } as any
  return auth
}

describe('StaffListView: список по ссылке (?ids=…)', () => {
  const wait = () => new Promise((r) => setTimeout(r, 20))
  beforeEach(() => { vi.clearAllMocks() })

  it('по ссылке показаны только сотрудники из неё, с пометкой; без режима «моих»', async () => {
    setManager()
    route.query = { ids: '2' }
    const w = mountPage()
    await wait()
    expect((w.vm as any).rows.map((e: any) => e.id)).toEqual([2])
    expect(w.find('[data-testid="staff-link-note"]').text()).toContain('показано 1 из 1')
    // иначе связанные сотрудники скрыты фильтром «мои» по умолчанию
    expect(staffApi.listEmployees).toHaveBeenCalledWith(expect.not.objectContaining({ scope: 'mine' }))
  })

  it('без ссылки список полный, у руководителя — режим «моих» и без пометки', async () => {
    setManager()
    const w = mountPage()
    await wait()
    expect((w.vm as any).rows.map((e: any) => e.id)).toEqual([1, 2])
    expect(staffApi.listEmployees).toHaveBeenCalledWith(expect.objectContaining({ scope: 'mine' }))
    expect(w.find('[data-testid="staff-link-note"]').exists()).toBe(false)
  })

  it('«Показать всех» снимает ограничение из адреса, не трогая остальные параметры', async () => {
    setManager()
    route.query = { ids: '1,2', q: 'ив' }
    const w = mountPage()
    await wait()
    await w.find('[data-testid="staff-link-clear"]').trigger('click')
    expect(routerReplace).toHaveBeenCalledWith({ path: '/staff', query: { q: 'ив' } })
  })

  it('ограничение следует за адресом: ушла ссылка — таблица снова полная, без перезагрузки', async () => {
    setManager()
    route.query = { ids: '1' }
    const w = mountPage()
    await wait()
    expect((w.vm as any).rows.map((e: any) => e.id)).toEqual([1])
    ;(staffApi.listEmployees as ReturnType<typeof vi.fn>).mockClear()
    route.query = {}
    await nextTick()
    expect((w.vm as any).rows.map((e: any) => e.id)).toEqual([1, 2])
    expect(w.find('[data-testid="staff-link-note"]').exists()).toBe(false)
    expect(staffApi.listEmployees).not.toHaveBeenCalled()
  })
})

describe('StaffListView: фильтр должности (?position=…, change position-dictionaries)', () => {
  const wait = () => new Promise((r) => setTimeout(r, 20))
  beforeEach(() => { vi.clearAllMocks() })

  it('адрес с ?position= — запрос с position_id и пометка «Должность: <название>»', async () => {
    setAdmin()
    route.query = { position: '3' }
    const w = mountPage()
    await wait()
    expect(staffApi.listEmployees).toHaveBeenCalledWith(expect.objectContaining({ position_id: 3 }))
    const note = w.find('[data-testid="staff-position-note"]')
    expect(note.exists()).toBe(true)
    expect(note.text()).toContain('Должность:')
    expect(note.text()).toContain('Разработчик бэкенд')
    w.unmount() // autounmount нет: живой сосед слушал бы общий адрес следующего теста
  })

  it('«Показать всех» снимает фильтр должности из адреса и перечитывает список', async () => {
    setAdmin()
    route.query = { position: '3' }
    const w = mountPage()
    await wait()
    ;(staffApi.listEmployees as ReturnType<typeof vi.fn>).mockClear()
    await w.find('[data-testid="staff-position-clear"]').trigger('click')
    await wait()
    expect(routerReplace).toHaveBeenCalledWith({ path: '/staff', query: {} })
    expect(staffApi.listEmployees).toHaveBeenCalledTimes(1)
    expect(staffApi.listEmployees).toHaveBeenCalledWith(
      expect.not.objectContaining({ position_id: 3 }))
    w.unmount()
  })

  it('должности нет в справочнике — пометка называет id; без параметра фильтра нет', async () => {
    setAdmin()
    route.query = { position: '99' }
    const w = mountPage()
    await wait()
    expect(w.find('[data-testid="staff-position-note"]').text()).toContain('#99')
    expect(staffApi.listEmployees).toHaveBeenCalledWith(
      expect.objectContaining({ position_id: 99 }))
    w.unmount()
    route.query = {}
    const w2 = mountPage()
    await wait()
    expect(w2.find('[data-testid="staff-position-note"]').exists()).toBe(false)
    w2.unmount()
  })

  it('у руководителя по ссылке на должность «мои» не включается (№5): сервер охват игнорирует', async () => {
    setManager()
    route.query = { position: '3' }
    const w = mountPage()
    await wait()
    // чекбокс «мои» выключен — иначе он врал бы: с position_id охват не применяется
    expect((w.vm as any).mineOnly).toBe(false)
    expect(staffApi.listEmployees).toHaveBeenCalledWith(
      expect.not.objectContaining({ scope: 'mine' }))
    // пометка должности на месте
    expect(w.find('[data-testid="staff-position-note"]').text()).toContain('Разработчик бэкенд')
    w.unmount()
  })

  it('мусор в параметре (не число) — фильтра нет, запрос без position_id', async () => {
    setAdmin()
    route.query = { position: 'abc' }
    const w = mountPage()
    await wait()
    expect(w.find('[data-testid="staff-position-note"]').exists()).toBe(false)
    expect(staffApi.listEmployees).toHaveBeenCalledWith(
      expect.not.objectContaining({ position_id: expect.anything() }))
    w.unmount()
  })
})

// StaffRowActions и MassActionBar имеют разные наборы прав — отдельные пресеты
const ROW_ALL = { canToggleCycle: true, canBroadcast: true, canSend: true, sendWindow: true }

function rowProps(over = {}) {
  return { excluded: false, ...ROW_ALL, canViewProfile: true, stageLabel: 'сбор ачивок', ...over }
}

describe('StaffRowActions (fixes8)', () => {
  it('показывает все действия при правах', () => {
    const w = mount(StaffRowActions, { props: rowProps() })
    expect(w.find('.pi-user').exists()).toBe(true)
    expect(w.find('.pi-users').exists()).toBe(true)
    expect(w.find('.pi-megaphone').exists()).toBe(true)
    expect(w.find('.pi-send').exists()).toBe(true)
    expect(w.find('.pi-ban').exists()).toBe(true) // не исключён → «исключить»
  })

  it('иконки с aria-label и testid; закрытые стадии — тултипом без скобок', () => {
    const w = mount(StaffRowActions, { props: rowProps({ stageLabel: 'сбор ачивок' }) })
    for (const testid of ['staff-act-profile', 'staff-act-peers', 'staff-act-notify',
                          'staff-act-send', 'staff-act-cycle']) {
      const btn = w.find(`[data-testid="${testid}"]`)
      expect(btn.exists(), testid).toBe(true)
      expect(btn.attributes('aria-label'), testid).toBeTruthy()
    }
    expect(w.find('[data-testid="staff-act-send"]').attributes('aria-label')).toBe('Отправить задания')
  })

  it('иконка меняется на «вернуть» для исключённого', async () => {
    const w = mount(StaffRowActions, { props: rowProps({ excluded: false }) })
    expect(w.find('.pi-ban').exists()).toBe(true)
    expect(w.find('.pi-user-plus').exists()).toBe(false)
    await w.setProps({ excluded: true })
    expect(w.find('.pi-ban').exists()).toBe(false)
    expect(w.find('.pi-user-plus').exists()).toBe(true)
  })

  it('скрывает действия без прав и вне окна стадий', () => {
    const w = mount(StaffRowActions, {
      props: rowProps({ canBroadcast: false, canToggleCycle: false, sendWindow: false }),
    })
    expect(w.find('.pi-megaphone').exists()).toBe(false)
    expect(w.find('.pi-ban').exists()).toBe(false)
    expect(w.find('.pi-user-plus').exists()).toBe(false)
    expect(w.find('.pi-send').exists()).toBe(false) // окно закрыто
  })

  it('без права просмотра профиля иконки профиля нет (canViewProfile — вердикт сервера)', () => {
    const w = mount(StaffRowActions, { props: rowProps({ canViewProfile: false }) })
    expect(w.find('[data-testid="staff-act-profile"]').exists()).toBe(false)
    // остальные действия строки на месте
    expect(w.find('[data-testid="staff-act-peers"]').exists()).toBe(true)
  })

  it('клики эмитят действия', async () => {
    const w = mount(StaffRowActions, { props: rowProps() })
    await w.find('.pi-user').trigger('click') // всплывает к кнопке
    expect(w.emitted('profile')).toBeTruthy()
    await w.find('.pi-ban').trigger('click')
    expect(w.emitted('toggle-cycle')).toBeTruthy()
  })
})

describe('MassActionBar (fixes8)', () => {
  it('не рендерится без выбранных', () => {
    const w = mount(MassActionBar, { props: { count: 0, busy: false, ...ALL } })
    expect(w.find('.mass-bar').exists()).toBe(false)
  })

  it('показывает счётчик и действия при выборе', () => {
    const w = mount(MassActionBar, {
      props: { count: 3, busy: false, ...ALL },
    })
    expect(w.find('.mass-bar').exists()).toBe(true)
    expect(w.find('.mass-count').text()).toContain('3')
    expect(w.text()).toContain('Исключить из цикла')
    expect(w.text()).toContain('Уведомить')
    expect(w.text()).toContain('Отправить задания на оценку')
    expect(w.text()).toContain('Снять выбор')
  })

  it('эмитит действия и очистку', async () => {
    const w = mount(MassActionBar, {
      props: { count: 1, busy: false, ...ALL },
    })
    const excludeBtn = w.findAll('button').find((b) => b.text().includes('Исключить'))!
    await excludeBtn.trigger('click')
    expect(w.emitted('exclude')).toBeTruthy()
    await w.findAll('button').at(-1)!.trigger('click') // снять выбор
    expect(w.emitted('clear')).toBeTruthy()
  })
})

describe('StaffListView (fixes8: вёрстка и поведение)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setAdmin()
  })

  it('фильтры — в блоке фильтров своей таблицы, не в отдельной шапке (02-TABLES)', async () => {
    const w = mountPage()
    await new Promise((r) => setTimeout(r, 20))
    const bar = w.find('.app-table-filters')
    expect(bar.exists()).toBe(true)
    // блок фильтров живёт внутри таблицы «Сотрудники», не отдельной панелью над ней
    expect(w.find('[data-testid="staff"] .app-table-filters').exists()).toBe(true)
    expect(w.find('.filter-bar').exists()).toBe(false)
    expect(bar.find('input[placeholder="Поиск по ФИО / email"]').exists()).toBe(true)
    expect(w.text()).toContain('мои')
    expect(w.text()).toContain('В цикле')
    // масс-панель не рендерится без выбора — фильтры не пляшут
    expect(w.find('.mass-bar').exists()).toBe(false)
  })

  it('колонки с данными sortable: ФИО, Специализация, Грейд, Подразделение, Рукль', async () => {
    const w = mountPage()
    await new Promise((r) => setTimeout(r, 20))
    const sortable = w.findAll('[data-testid="staff"] th[data-p-sortable-column="true"]')
      .map((c) => c.text().trim())
    expect(sortable).toEqual(['ФИО', 'Специализация', 'Грейд', 'Подразделение', 'Рукль'])
  })

  it('переход в профиль — иконкой из «Действий», не кликом по строке', async () => {
    const w = mountPage()
    await new Promise((r) => setTimeout(r, 20))
    // строка — не кнопка: навигации по row-click нет
    expect(w.find('[data-testid="staff"] tbody tr').attributes('style') || '')
      .not.toContain('cursor')
    await w.find('[data-testid="staff-act-profile"]').trigger('click')
    expect(routerPush).toHaveBeenCalledWith('/staff/1')
  })

  it('строка без права просмотра профиля (can_view_profile: false) — без действия «Профиль»', async () => {
    ;(staffApi.listEmployees as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { id: 1, full_name: 'Алёшин Алёша', can_view_profile: false },
      { id: 2, full_name: 'Борисов Борис', can_view_profile: true },
    ])
    const w = mountPage()
    await new Promise((r) => setTimeout(r, 20))
    const rows = w.findAll('[data-testid="staff"] tbody tr')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.find('[data-testid="staff-act-profile"]').exists()).toBe(false)
    expect(rows[1]!.find('[data-testid="staff-act-profile"]').exists()).toBe(true)
  })

  it('плавающая панель появляется только при выборе сотрудников', async () => {
    const w = mountPage()
    await new Promise((r) => setTimeout(r, 20))
    expect(w.find('.mass-bar').exists()).toBe(false)
    const vm: any = w.vm
    vm.toggleAll(true)
    await nextTick()
    expect(w.find('.mass-bar').exists()).toBe(true)
    expect(w.find('.mass-bar').text()).toContain('2')
  })

  it('единичное «исключить» вызывает API и обновляет состояние (иконка меняется)', async () => {
    const w = mountPage()
    await new Promise((r) => setTimeout(r, 20))
    const vm: any = w.vm
    expect(w.find('.pi-ban').exists()).toBe(true)
    window.prompt = () => 'причина'
    await vm.toggleCycleFor(vm.rows[0])
    expect(reviewsApi.excludeParticipants).toHaveBeenCalledWith(7, [1], 'причина')
    // после перезагрузки участников состояние актуально: включённый снова виден как «исключить»
    expect(staffApi.listEmployees).toHaveBeenCalled()
  })

  it('чекбокс «можно запустить» — запрос с can_start_assessment (правило — на бэке)', async () => {
    const w = mountPage()
    await new Promise((r) => setTimeout(r, 20))
    const box = w.find('[data-testid="startable-filter"] input')
    expect(box.exists()).toBe(true)
    ;(staffApi.listEmployees as ReturnType<typeof vi.fn>).mockClear()
    await box.setValue(true)
    await new Promise((r) => setTimeout(r, 20))
    expect(staffApi.listEmployees).toHaveBeenCalledWith(
      expect.objectContaining({ can_start_assessment: true }))
    ;(staffApi.listEmployees as ReturnType<typeof vi.fn>).mockClear()
    await box.setValue(false)
    await new Promise((r) => setTimeout(r, 20))
    expect(staffApi.listEmployees).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ can_start_assessment: true }))
  })
})




describe('StaffListView: выбор по ключам AppTable (перевод срезов 17.11)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setAdmin()  // своя pinia: тест шёл первым в перемешанном порядке и брал чужую
  })
  it('выбор переживает смену данных; select-all дорабатывает выбор, а не сбрасывает', async () => {
    const w = mountPage()
    const vm: any = w.vm
    await new Promise((r) => setTimeout(r, 20))
    expect(vm.baseRows.length).toBeGreaterThan(0)
    vm.toggleKey(String(vm.baseRows[0].id))
    await new Promise((r) => setTimeout(r, 20))
    expect(vm.selectedKeys.size).toBe(1)
    // смена фильтра не трогает ключи (жалоба «не вижу, что выбрал» — закрыта)
    vm.q = 'несуществующее'
    await new Promise((r) => setTimeout(r, 20))
    expect(vm.selectedKeys.size).toBe(1)
    // select-all ДОБАВЛЯЕТ все видимые к уже выбранным
    vm.q = ''
    await new Promise((r) => setTimeout(r, 20))
    vm.toggleAll(true)
    await new Promise((r) => setTimeout(r, 20))
    expect(vm.selectedKeys.size).toBe(vm.baseRows.length)
    expect([...vm.selectedKeys]).toContain(String(vm.baseRows[0].id))
  })
})

describe('StaffListView: масс-действия из плавающей панели (клик → запрос)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setActivePinia(createPinia())
    const auth = useAuth()
    auth.me = {
      id: 1, email: 'a@itgri.ru', full_name: 'A', role: 'admin', roles: ['admin'],
      permissions: ['ROLE_R_STAFF', 'ROLE_U_CYCLE_PARTICIPANTS', 'ROLE_C_CYCLE_BROADCAST',
                    'ROLE_C_PEER_ASSIGNMENT'],
      has_subordinates: true,
    } as any
  })

  async function mountAndSelect(w: any) {
    await new Promise((r) => setTimeout(r, 20))
    const vm: any = w.vm
    vm.baseRows.forEach((e: any) => vm.toggleKey(String(e.id)))
    await nextTick()
    return vm
  }

  it('«Исключить из цикла»: клик в панели шлёт запрос с id выбранных', async () => {
    const w = mountPage()
    await mountAndSelect(w)
    const btn = w.findAll('button').find((b) => b.text().includes('Исключить из цикла'))!
    expect(btn, 'кнопка исключения в плавающей панели').toBeTruthy()
    await btn.trigger('click')
    await new Promise((r) => setTimeout(r, 10))
    // кого — общим блоком «детали»: карточки ссылками, полный список — «Сотрудники»
    // ровно по ним (change competency-assessor-reconfirmation, design реш. 6)
    expect(staffAsk).toHaveBeenCalledWith({
      header: 'Исключить из цикла «Тест-цикл»',
      message: 'Исключённые не будут участвовать в ревью, пока их не вернут.',
      details: [{ label: 'Кого:', allTo: '/staff?ids=1,2',
        items: [{ label: 'Алёшин Алёша', to: '/staff/1' }, { label: 'Борисов Борис', to: '/staff/2' }] }],
      inputLabel: 'Причина (необязательно)',
      inputPlaceholder: 'Например: новичок, вне цикла',
      okLabel: 'Исключить', danger: true,
    })
    expect(reviewsApi.excludeParticipants).toHaveBeenCalledWith(
      7, [1, 2], expect.any(String))
    expect(trackAction).toHaveBeenCalledWith('/staff',
      { action: 'cycle-exclude', cycle_id: 7, count: 2 })
  })

  it('«Вернуть в цикл»: клик шлёт запрос только по реально исключённым из выбранных', async () => {
    const w = mountPage()
    const vm = await mountAndSelect(w)
    // первый сотрудник исключён на сервере; кнопка активна в режиме «Исключены»
    vm.participantFilter = 'excluded'
    vm.excludedIds = new Set([1])
    await nextTick()
    const btn = w.findAll('button').find((b) => b.text().includes('Вернуть в цикл'))!
    await btn.trigger('click')
    await new Promise((r) => setTimeout(r, 10))
    expect(reviewsApi.includeParticipants).toHaveBeenCalledWith(7, [1])
  })

  it('«Уведомить»: клик открывает диалог с ФИО выбранных', async () => {
    const w = mountPage()
    await mountAndSelect(w)
    const btn = w.findAll('button').find((b) => b.text() === 'Уведомить')!
    await btn.trigger('click')
    await nextTick()
    const vm: any = w.vm
    expect(vm.notifyTargets?.length).toBe(2)
    // «Кому» — общим блоком «детали»: имена ссылками на карточки
    const details = w.find('.notify-form [data-testid="confirm-details"]')
    expect(details.findAll('li').map((li) => li.text())).toEqual(['Алёшин Алёша', 'Борисов Борис'])
    expect(details.findAll('li a').map((a) => a.attributes('href')))
      .toEqual(['/staff/1', '/staff/2'])
  })

  it('«Отправить задания»: клик шлёт рассылку с id выбранных', async () => {
    const w = mountPage()
    const vm = await mountAndSelect(w)

    const btn = w.findAll('button').find((b) => b.text().includes('Отправить задания'))!
    await btn.trigger('click')
    await new Promise((r) => setTimeout(r, 50))
    expect(staffAsk).toHaveBeenCalledWith(expect.objectContaining({
      details: [{ label: 'Кому (оцениваемые):', allTo: '/staff?ids=1,2', items: [
        { label: 'Алёшин Алёша', to: '/staff/1' }, { label: 'Борисов Борис', to: '/staff/2' }] }] }))
    expect(reviewsApi.sendAssignments).toHaveBeenCalledWith(
      { cycle_id: 7, employee_ids: [1, 2] })
  })
})


describe('MassActionBar: контекстная непротиворечивость (fixes9+)', () => {
  it('все выбранные исключены: нет «Исключить»/«Уведомить»/«Отправить», есть «Вернуть»', () => {
    const w = mount(MassActionBar, {
      props: { count: 2, busy: false, canExclude: false, canInclude: true,
               canBroadcast: false, canSend: false, sendWindow: true },
    })
    expect(w.text()).not.toContain('Исключить из цикла')
    expect(w.text()).not.toContain('Уведомить')
    expect(w.text()).not.toContain('Отправить задания')
    expect(w.text()).toContain('Вернуть в цикл')
  })

  it('все выбранные участники: нет «Вернуть», есть «Исключить»', () => {
    const w = mount(MassActionBar, {
      props: { count: 2, busy: false, canExclude: true, canInclude: false,
               canBroadcast: true, canSend: true, sendWindow: true },
    })
    expect(w.text()).toContain('Исключить из цикла')
    expect(w.text()).not.toContain('Вернуть в цикл')
  })
})

describe('StaffListView: панель в фильтре «Исключены»', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setActivePinia(createPinia())
    const auth = useAuth()
    auth.me = {
      id: 1, email: 'a@itgri.ru', full_name: 'A', role: 'admin', roles: ['admin'],
      permissions: ['ROLE_R_STAFF', 'ROLE_U_CYCLE_PARTICIPANTS', 'ROLE_C_CYCLE_BROADCAST',
                    'ROLE_C_PEER_ASSIGNMENT'],
      has_subordinates: true,
    } as any
  })

  it('все выбранные исключены → панель без «Исключить из цикла», с «Вернуть»', async () => {
    const w = mountPage()
    await new Promise((r) => setTimeout(r, 20))
    const vm: any = w.vm
    vm.participantFilter = 'excluded'
    vm.excludedIds = new Set(vm.baseRows.map((e: any) => e.id)) // все исключены
    vm.baseRows.forEach((e: any) => vm.toggleKey(String(e.id)))
    await nextTick()
    const bar = w.find('.mass-bar')
    expect(bar.exists()).toBe(true)
    expect(bar.text()).not.toContain('Исключить из цикла')
    expect(bar.text()).toContain('Вернуть в цикл')
    expect(bar.text()).not.toContain('Уведомить')
  })

  it('смешанный выбор: доступны и «Исключить», и «Вернуть»', async () => {
    const w = mountPage()
    await new Promise((r) => setTimeout(r, 20))
    const vm: any = w.vm
    vm.excludedIds = new Set([vm.baseRows[0].id]) // первый исключён, второй нет
    vm.baseRows.forEach((e: any) => vm.toggleKey(String(e.id)))
    await nextTick()
    const bar = w.find('.mass-bar')
    expect(bar.text()).toContain('Исключить из цикла')
    expect(bar.text()).toContain('Вернуть в цикл')
  })
})

describe('StaffListView: анкеты ассесментов (перенесены из хаба «Оценки»)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setActivePinia(createPinia())
    useAuth().me = { id: 3, email: 'k@itgri.ru', full_name: 'K', role: 'line-manager',
      roles: ['line-manager'], permissions: ['ROLE_R_STAFF'], has_subordinates: true } as any
  })

  it('руководителю — стороны с полнотой и «Подтверждена»; фильтр по состоянию', async () => {
    ;(competenciesApi.questionnaires as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { session_id: 4, goal: 'baseline', deadline: '2026-12-23', status: 'open',
        employee: { id: 6, name: 'Дзюба Владимир', grade: 'Основной 1',
                    functional_group: 'android', org_unit: 'Android' },
        sides: [
          { role: 'self', type_code: null, status: 'draft', covered: 0, total: 13, returned: false },
          { role: 'manager', type_code: 'hard', status: 'submitted', covered: 9, total: 9, returned: false },
          { role: 'manager', type_code: 'soft', status: 'draft', covered: 2, total: 4, returned: true },
        ] },
      { session_id: 5, goal: 'regular', deadline: '2026-12-23', status: 'pending_approval',
        employee: { id: 7, name: 'Бэкендов Борис', grade: 'Старший 1',
                    functional_group: 'backend', org_unit: 'Backend' },
        sides: [{ role: 'self', type_code: null, status: 'submitted', covered: 1, total: 1,
                  returned: false }] },
    ])
    const w = mountPage()
    await new Promise((r) => setTimeout(r, 20))
    await w.findAll('button').find((b) => b.text() === 'Анкеты ассесментов')!.trigger('click')
    await nextTick()
    const table = w.find('[data-testid="questionnaires"]')
    expect(table.exists()).toBe(true)
    const text = table.text()
    // неподтверждённая сторона — «N из M» (и «возвращена»), подтверждённая — статус
    for (const expected of ['Оценка · hard', 'Оценка · soft', 'Дзюба Владимир', '0 из 13', '2 из 4',
                            'возвращена', 'на утверждении']) {
      expect(text).toContain(expected)
    }
    expect(table.text().match(/Подтверждена/g)?.length).toBe(2)  // hard Дзюбы + самооценка Бэкендова
    // все колонки с данными sortable, включая динамические «Оценка · тип»
    expect(table.findAll('th[data-p-sortable-column="true"]').map((c) => c.text().trim())).toEqual([
      'ФИО', 'Специализация', 'Грейд', 'Подразделение', 'Ассесмент', 'Самооценка',
      'Оценка · hard', 'Оценка · soft',
    ])
    ;(w.vm as any).anketaState = 'approval'  // состояние: только «на утверждении»
    await nextTick()
    expect(table.text()).toContain('Бэкендов Борис')
    expect(table.text()).not.toContain('Дзюба Владимир')
  })
})


describe('StaffListView: фильтр «Подразделение» — узел вместе со всеми вложенными', () => {
  // демо-мир: направление → отдел → команды
  const UNITS = [
    { id: 1, parent_id: null, name: 'Разработка', kind: 'dept', path: 'Разработка',
      level: 1, employees: 0, employees_total: 3 },
    { id: 2, parent_id: 1, name: 'IT', kind: 'dept', path: 'Разработка / IT',
      level: 2, employees: 0, employees_total: 3 },
    { id: 3, parent_id: 2, name: 'Backend', kind: 'group', path: 'Разработка / IT / Backend',
      level: 3, employees: 2, employees_total: 2 },
    { id: 4, parent_id: 2, name: 'Android', kind: 'group', path: 'Разработка / IT / Android',
      level: 3, employees: 1, employees_total: 1 },
  ]
  const wait = () => new Promise((r) => setTimeout(r, 20))
  /** выбрать узел дерева — как выбор в поле: наружу id, страница перечитывает список */
  const pick = async (w: ReturnType<typeof mount>, id: number | null) => {
    w.findComponent(OrgUnitTreeSelect).vm.$emit('update:modelValue', id)
    await wait()
  }
  beforeEach(() => {
    vi.clearAllMocks()
    ;(staffApi.orgUnits as ReturnType<typeof vi.fn>).mockResolvedValue(UNITS)
  })

  it('сотрудники: выбранный узел уходит в запрос — поддерево считает сервер', async () => {
    setAdmin()
    const w = mountPage()
    await wait()
    await pick(w, 3)
    expect(staffApi.listEmployees).toHaveBeenLastCalledWith(
      expect.objectContaining({ org_unit_id: 3 }))
    w.unmount()
  })

  it('анкеты: остаются строки команд внутри узла (в анкете — только название); корень — все', async () => {
    setManager()
    const side = { role: 'self', type_code: null, status: 'draft', covered: 0, total: 1, returned: false }
    ;(competenciesApi.questionnaires as ReturnType<typeof vi.fn>).mockResolvedValue([
      { session_id: 4, goal: 'baseline', deadline: '2026-12-23', status: 'open',
        employee: { id: 6, name: 'Дзюба Владимир', grade: 'Основной 1',
                    functional_group: 'android', org_unit: 'Android' },
        sides: [side] },
      { session_id: 5, goal: 'regular', deadline: '2026-12-23', status: 'open',
        employee: { id: 7, name: 'Бэкендов Борис', grade: 'Старший 1',
                    functional_group: 'backend', org_unit: 'Backend' },
        sides: [side] },
    ])
    const w = mountPage()
    await wait()
    await w.findAll('button').find((b) => b.text() === 'Анкеты ассесментов')!.trigger('click')
    await nextTick()
    const table = () => w.find('[data-testid="questionnaires"]').text()
    expect(table()).toContain('Дзюба Владимир')
    expect(table()).toContain('Бэкендов Борис')
    await pick(w, 4) // Android
    expect(table()).toContain('Дзюба Владимир')
    expect(table()).not.toContain('Бэкендов Борис')
    await pick(w, 1) // направление — обе команды внутри
    expect(table()).toContain('Бэкендов Борис')
    w.unmount()
  })
})
