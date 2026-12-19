import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'

// change competency-wave-followups, группы 1 и 3 — в карточке матрицы: замена
// ответственных списком (клик → запрос с точным списком id), фильтры выбора по
// кадрам, ссылка из перечня «Оценивающие» на нужный тип реестра, переключатель
// видимости версии и подсказка о разметке при архивации.
// Мокается только API-слой; оверлеи PrimeVue в jsdom не открываются — выбор
// подставляем в состояние, как в schema-lifecycle.spec.ts.
const { ask, toastAdd, versions, ready, noEffects } = vi.hoisted(() => {
  const v = (id: number, version: number, status: string, extra: Record<string, unknown> = {}) =>
    ({ id, version, status, items_count: 4, created_at: '2026-11-01T10:00:00',
       assessors: [], is_visible: status === 'active', marks_count: 0, ...extra })
  return {
    ask: vi.fn<() => Promise<string | null>>(async () => ''),
    toastAdd: vi.fn(),
    versions: [
      v(31, 1, 'archived'),
      v(32, 2, 'deprecated', { is_visible: true }),
      v(33, 3, 'active', { marks_count: 7 }),
      v(34, 4, 'ready', { ready: true }),
      v(35, 5, 'draft', { ready: false, failed_checks: ['assessors_assigned'] }),
    ],
    ready: {
      checks: { items_imported: true, norms_filled: true, assessors_assigned: true,
        no_fired_assessors: true },
      ready: true, types: ['soft', 'hard'],
      assessors: {
        soft: [
          { employee_id: 1, name: 'Иванов Иван', email: 'i@itgri.ru', active: true,
            needs_replacement: false, removable: true, stuck_sessions: 0 },
          { employee_id: 2, name: 'Петров Пётр', email: 'p@itgri.ru', active: true,
            needs_replacement: false, removable: true, stuck_sessions: 0 },
        ],
        hard: [],
      },
      // кандидаты — с кадровыми полями: фильтры выбора сужают этот список на месте
      candidates: {
        soft: [
          { employee_id: 3, full_name: 'Сидоров Сидор', position: 'Тимлид', team: 'Команда А',
            department: 'Отдел разработки', role: 'line-manager' },
          { employee_id: 4, full_name: 'Козлов Козёл', position: 'Разработчик', team: 'Команда Б',
            department: 'Отдел разработки', role: 'cto' },
          { employee_id: 5, full_name: 'Овцев Волк', position: 'Разработчик', team: 'Команда В',
            department: 'Отдел тестирования', role: 'line-manager' },
        ],
        hard: [],
      },
      open_sessions: [], unfinished_assignments: 0,
    },
    noEffects: { assignments_created: 0, assignments_cancelled: 0,
      acting_changed: [], spares_added: 0, reconfirmed_sides: [] },
  }
})

const { routeMock, routerReplace } = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  return {
    routeMock: reactive({ path: '/admin', query: {} as Record<string, string> }),
    routerReplace: vi.fn(async () => undefined),
  }
})

vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('../src/composables/useAppConfirm', () => ({ useAppConfirm: () => ({ ask }) }))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn(async () => undefined), replace: routerReplace }),
  useRoute: () => routeMock,
}))

vi.mock('../src/api/endpoints', () => ({
  trackAction: vi.fn(),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
  competencyTypesApi: { all: vi.fn(async () => []) },
  competenciesApi: {
    schemas: vi.fn(async () => ({ groups: [
      { key: 'soft|backend', type_code: 'soft', specialty: 'Backend-разработчик',
        has_draft: true, versions },
    ] })),
    schemasCoverage: vi.fn(async () => []),
    schemaReadiness: vi.fn(async () => ready),
    setSchemaVisibility: vi.fn(async (id: number, visible: boolean) => ({ id, is_visible: visible })),
    assignAssessors: vi.fn(async () => ({ added: 1, restorable: [], ...noEffects })),
    replaceAssessors: vi.fn(async () => ({ added: [3], removed: [2], restorable: [], ...noEffects })),
    assessorImpact: vi.fn(async () => ({ employee_id: 0, employee_name: '', active: true, types: {} })),
    restoreConfirmations: vi.fn(async () => ({ restored: [], not_restored: [] })),
    archiveSchema: vi.fn(async () => ({ id: 32, status: 'archived', is_visible: false })),
    matrixItems: vi.fn(async () => []), schemaDemo: vi.fn(), schemaTemplate: vi.fn(),
    schemaExport: vi.fn(), previewSchemaImport: vi.fn(), applySchemaImport: vi.fn(),
  },
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import { createPinia, setActivePinia } from 'pinia'
import CompetencyMatrixCard from '../src/components/CompetencyMatrixCard.vue'
import { competenciesApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'

async function settle(ms = 30) {
  await new Promise((r) => setTimeout(r, ms))
}

/** карточка читает права: своя авторизация в каждом тесте */
function setAuth(perms: string[]) {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = { id: 1, email: 'a@x.ru', full_name: 'A', role: 'admin', roles: ['admin'],
              permissions: perms, has_subordinates: true } as never
}
beforeEach(() => setAuth(['ROLE_U_COMPETENCY_MATRIX']))

type Wrapper = ReturnType<typeof mount>
/** строка версии в таблице карточки — по статусу */
function versionRow(w: Wrapper, statusText: string) {
  return w.findAll('[data-testid="matrix-versions"] tr')
    .filter((r) => r.find('[data-testid="schema-status"]').exists())
    .find((r) => r.text().includes(statusText))!
}
const dialog = (w: Wrapper) => w.find('[data-testid="assessors-dialog"]')
const notice = (w: Wrapper) => w.find('[data-testid="registry-notice"]')
const askOptions = () => (ask as unknown as { mock: { calls: unknown[][] } }).mock.calls.at(-1)?.[0] as {
  header: string; message?: string; okLabel?: string }

async function mountCard(id = 33) {
  const w = mount(CompetencyMatrixCard, {
    props: { matrixId: id },
    global: { stubs: { teleport: true, RadarChart: true } } })
  await settle()
  return w
}
/** открыть реестр готовой версии (v34) — тип soft, состав: Иванов, Петров */
async function openRegistry(w: Wrapper, status = 'готова') {
  await versionRow(w, status).find('[data-testid="version-assessors"]').trigger('click')
  await settle()
}

describe('CompetencyMatrixCard: замена ответственных списком (change competency-wave-followups, 1.2)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ask.mockImplementation(async () => '')
    routeMock.query = {}
  })

  it('«Заменить список»: поле предзаполнено текущим составом; без разницы сохранение недоступно', async () => {
    const w = await mountCard()
    await openRegistry(w)
    expect(w.find('[data-testid="assessors-assign"]').exists()).toBe(true)
    expect(w.find('[data-testid="assessors-replace-mode"]').text()).toBe('Заменить список')
    await w.find('[data-testid="assessors-replace-mode"]').trigger('click')
    await settle()
    expect((w.vm as never as { replacePick: number[] }).replacePick).toEqual([1, 2])
    expect(w.find('[data-testid="assessors-replace-save"]').attributes('disabled')).toBeDefined()
    // тот же состав в другом порядке — тоже без разницы
    ;(w.vm as never as { replacePick: number[] }).replacePick = [2, 1]
    await settle()
    expect(w.find('[data-testid="assessors-replace-save"]').attributes('disabled')).toBeDefined()
  })

  it('«Сохранить список» — модалка с объектом действия, запрос уходит с точным списком id', async () => {
    const w = await mountCard()
    await openRegistry(w)
    await w.find('[data-testid="assessors-replace-mode"]').trigger('click')
    await settle()
    ;(w.vm as never as { replacePick: number[] }).replacePick = [1, 3, 5]  // Петрова убрали, двоих добавили
    await settle()
    expect(w.find('[data-testid="assessors-replace-save"]').attributes('disabled')).toBeUndefined()
    await w.find('[data-testid="assessors-replace-save"]').trigger('click')
    await settle(40)
    // модалка называет объект: версия, тип, кого добавляют и кого убирают
    const q = askOptions()
    expect(q.header).toBe('Заменить список ответственных?')
    expect(q.okLabel).toBe('Сохранить список')
    expect(q.message).toContain('Версия: v4 (готова), Backend-разработчик (soft)')
    expect(q.message).toContain('Тип: soft')
    expect(q.message).toContain('Добавляются: Сидоров Сидор, Овцев Волк')
    expect(q.message).toContain('Убираются: Петров Пётр')
    // запрос — ровно введённый список
    expect(competenciesApi.replaceAssessors).toHaveBeenCalledTimes(1)
    expect(competenciesApi.replaceAssessors).toHaveBeenCalledWith(34, 'soft', [1, 3, 5])
    expect(competenciesApi.assignAssessors).not.toHaveBeenCalled()
    // окно остаётся открытым, реестр перечитан, результат — строкой в окне
    expect(dialog(w).exists()).toBe(true)
    expect(notice(w).text()).toContain('Список заменён: добавлено 1, убрано 1.')
    expect(competenciesApi.schemaReadiness).toHaveBeenCalledTimes(2)
    expect(toastAdd).not.toHaveBeenCalled()
  })

  it('отмена в модалке — запроса нет, состав и поле не тронуты', async () => {
    ask.mockImplementation(async () => null)
    const w = await mountCard()
    await openRegistry(w)
    await w.find('[data-testid="assessors-replace-mode"]').trigger('click')
    await settle()
    ;(w.vm as never as { replacePick: number[] }).replacePick = [1, 3]
    await settle()
    await w.find('[data-testid="assessors-replace-save"]').trigger('click')
    await settle()
    expect(competenciesApi.replaceAssessors).not.toHaveBeenCalled()
    expect((w.vm as never as { replacePick: number[] }).replacePick).toEqual([1, 3])
  })
})

describe('CompetencyMatrixCard: фильтры выбора сотрудников (1.3)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ask.mockImplementation(async () => '')
    routeMock.query = {}
  })

  it('фильтры сужают варианты на месте, сброс возвращает полный список; отмеченное — персонально', async () => {
    const w = await mountCard()
    await openRegistry(w)
    const vm = w.vm as never as { candidateFilter: Record<string, string | null>
      candidateOptions: { label: string; value: number }[]
      filterOptions: Record<string, string[]>
      roleOptions: { label: string; value: string }[] }
    // варианты — из кандидатов типа; роль — названием
    expect(vm.filterOptions.position).toEqual(['Разработчик', 'Тимлид'])
    expect(vm.filterOptions.department).toEqual(['Отдел разработки', 'Отдел тестирования'])
    expect(vm.filterOptions.team).toEqual(['Команда А', 'Команда Б', 'Команда В'])
    expect(vm.roleOptions).toEqual([
      { label: 'линейный руководитель', value: 'line-manager' },
      { label: 'технический директор', value: 'cto' }])
    expect(vm.candidateOptions.map((o) => o.value)).toEqual([3, 4, 5])
    // отдел + команда — двое
    vm.candidateFilter.department = 'Отдел разработки'
    vm.candidateFilter.team = 'Команда Б'
    await settle()
    expect(vm.candidateOptions.map((o) => o.value)).toEqual([4])
    expect(w.find('[data-testid="assessors-filter-reset"]').exists()).toBe(true)
    // под фильтр никто не подходит — сказано прямо, а не «все уже в реестре»
    vm.candidateFilter.position = 'Тимлид'
    await settle()
    expect(vm.candidateOptions).toEqual([])
    expect(w.find('[data-testid="assessors-filter-empty"]').text()).toContain('Под фильтр никто не подходит')
    expect(w.find('[data-testid="assessors-no-candidates"]').exists()).toBe(false)
    // сброс — полный список; в реестре остались только отмеченные ранее
    await w.find('[data-testid="assessors-filter-reset"]').trigger('click')
    await settle()
    expect(vm.candidateOptions.map((o) => o.value)).toEqual([3, 4, 5])
    expect(dialog(w).text()).toContain('Иванов Иван')
    expect(competenciesApi.assignAssessors).not.toHaveBeenCalled()
    expect(competenciesApi.replaceAssessors).not.toHaveBeenCalled()
  })

  it('назначение после фильтра: запрос уходит с id отмеченного, фильтр — только выбор', async () => {
    const w = await mountCard()
    await openRegistry(w)
    const vm = w.vm as never as { candidateFilter: Record<string, string | null>
      assessorsPick: number[]; candidateOptions: { label: string; value: number }[] }
    vm.candidateFilter.department = 'Отдел тестирования'
    await settle()
    expect(vm.candidateOptions.map((o) => o.value)).toEqual([5])  // фильтр сузил варианты
    vm.assessorsPick = [5]
    await settle()
    await w.find('[data-testid="assessors-assign"]').trigger('click')
    await settle()
    expect(competenciesApi.assignAssessors).toHaveBeenCalledWith(34, 'soft', [5])
  })
})

describe('CompetencyMatrixCard: видимость версии и подсказка архивации (3.2, 3.3)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ask.mockImplementation(async () => '')
    routeMock.query = {}
  })

  it('переключатель — у «готова» и устаревшей; активная — «всегда», архивная и черновик — без переключателя', async () => {
    const w = await mountCard()
    // переключатель — корень ToggleSwitch с чекбоксом внутри; у остальных — текст
    const root = (status: string) => versionRow(w, status).find('[data-testid^="version-visibility-"]')
    for (const status of ['активная', 'архивная', 'черновик']) {
      expect(root(status).element.tagName, status).toBe('SPAN')
    }
    for (const status of ['готова', 'устаревшая']) {
      expect(root(status).element.tagName, status).toBe('DIV')
      expect(root(status).find('input[type="checkbox"]').exists()).toBe(true)
    }
    expect(versionRow(w, 'активная').text()).toContain('всегда')
    expect(versionRow(w, 'архивная').text()).toContain('нет — в архиве')
    // черновик сотрудникам не показывается: переключатель обещал бы то, чего селектор не покажет
    expect(versionRow(w, 'черновик').text()).toContain('нет — черновик')
  })

  it('показать «готовую» версию: модалка с объектом, запрос с флагом, перечень перечитан', async () => {
    const w = await mountCard()
    await versionRow(w, 'готова').find('[data-testid="version-visibility-34"] input').setValue(true)
    await settle(40)
    const q = askOptions()
    expect(q.header).toBe('Показать версию v4 сотрудникам?')
    expect(q.message).toContain('Backend-разработчик (soft)')
    expect(q.message).toContain('ознакомиться с пунктами и нормами в режиме чтения')
    expect(competenciesApi.setSchemaVisibility).toHaveBeenCalledWith(34, true)
    expect(competenciesApi.schemas).toHaveBeenCalledTimes(2)
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      severity: 'success', summary: 'Версия v4 видна сотрудникам' }))
  })

  it('скрыть устаревшую: запрос с false; отмена — запроса нет', async () => {
    const w = await mountCard()
    await versionRow(w, 'устаревшая').find('[data-testid="version-visibility-32"] input').setValue(false)
    await settle(40)
    expect(askOptions().header).toBe('Скрыть версию v2 у сотрудников?')
    expect(competenciesApi.setSchemaVisibility).toHaveBeenCalledWith(32, false)
    ask.mockImplementation(async () => null)
    await versionRow(w, 'готова').find('[data-testid="version-visibility-34"] input').setValue(true)
    await settle(40)
    expect(competenciesApi.setSchemaVisibility).toHaveBeenCalledTimes(1)
  })

  it('архивация: подсказка о разметке по активной версии пары — есть или ещё нет', async () => {
    const w = await mountCard()
    await versionRow(w, 'устаревшая').find('[data-testid="version-archive"]').trigger('click')
    await settle()
    const q = askOptions()
    expect(q.header).toBe('Перенести v2 в архив?')
    expect(q.message).toContain('По активной версии v3 уже есть разметка (7) — история сохранена, архивация безопасна.')
    expect(q.message).toContain('скрыта у сотрудников')
    // отметок по активной версии нет — предупреждение
    ;(competenciesApi.schemas as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ groups: [
      { key: 'soft|backend', type_code: 'soft', specialty: 'Backend-разработчик', has_draft: false,
        versions: versions.map((v) => (v.status === 'active' ? { ...v, marks_count: 0 } : v)) }] })
    const w2 = await mountCard()
    await versionRow(w2, 'устаревшая').find('[data-testid="version-archive"]').trigger('click')
    await settle()
    expect(askOptions().message).toContain('Разметки по активной версии v3 ещё нет — сотрудники по ней пока не оценивались.')
  })
})

describe('CompetencyMatrixCard: ссылка из перечня «Оценивающие» открывает реестр на нужном типе (2.2)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ask.mockImplementation(async () => '')
    routeMock.query = {}
  })

  it('?registry=<версия>&type=<тип>: диалог открыт на типе ссылки, параметры израсходованы', async () => {
    routeMock.query = { registry: '32', type: 'hard' }
    const w = await mountCard(32)
    expect((w.vm as never as { assessorsType: string }).assessorsType).toBe('hard')
    expect(dialog(w).exists()).toBe(true)
    expect(routerReplace).toHaveBeenCalledWith({ query: { registry: undefined, attention: undefined, type: undefined } })
  })

  it('типа нет у версии — реестр открывается на первом типе чек-листа', async () => {
    routeMock.query = { registry: '32', type: 'no-such-type' }
    const w = await mountCard(32)
    expect((w.vm as never as { assessorsType: string }).assessorsType).toBe('soft')
  })
})
