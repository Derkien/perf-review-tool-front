import { SESSION_GOALS } from './goals'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h } from 'vue'

// мок API-слоя: ответы схем матриц + кадровые сводки
vi.mock('../src/api/endpoints', () => ({
  // разделы «Уведомления» и «Лог рассылки» смонтированы вместе со страницей
  // (notifications-admin-registry): пустые страницы, фильтры — без значений
  deliveryApi: {
    outbox: vi.fn(async () => ({ total: 0, items: [] })),
    kinds: vi.fn(async () => ({ channels: ['inapp'], kinds: [] })),
    notificationRecipients: vi.fn(async () => []),
    notifications: vi.fn(async () => ({ total: 0, items: [], counts: { unread: 0 } })),
  },
  competenciesApi: {
    sessionGoals: vi.fn(async () => SESSION_GOALS),
    types: vi.fn(async () => [
      { code: 'hard', title: 'Харды', order_no: 1 },
      { code: 'soft', title: 'Софты', order_no: 2 },
    ]),
    schemasCoverage: vi.fn(async () => []),
    schemas: vi.fn(async () => ({
      groups: [{
        type_code: 'hard', specialty: 'backend', has_draft: true,
        versions: [
          { id: 11, version: 1, status: 'archived', items_count: 2, created_at: '2026-09-01T10:00:00',
            assessors: [] },
          // первый способный — действующий, остальные запасные, без права — с пометкой
          { id: 12, version: 2, status: 'active', items_count: 2, created_at: '2026-10-01T10:00:00',
            assessors: [
              { employee_id: 5, full_name: 'Логинов Пётр', capable: false },
              { employee_id: 6, full_name: 'Смирнов Сергей', capable: true },
              { employee_id: 7, full_name: 'Ковалёв Тимур', capable: true }] },
          { id: 13, version: 3, status: 'draft', items_count: 3, created_at: '2026-11-05T10:00:00',
            assessors: [] },
          // активация — только из «готова» (новая версия проходит чек-лист ответственных)
          { id: 14, version: 4, status: 'ready', ready: true, items_count: 3, created_at: '2026-11-06T10:00:00' },
        ],
      }],
    })),
    matrixItems: vi.fn(async (id: number) => [
      { id: id * 100 + 1, matrix_id: id, name: 'Python', category: 'Языки', description: '',
        order_no: 0, level_descriptions: { 'Стажёр': 'базовый синтаксис' } },
      { id: id * 100 + 2, matrix_id: id, name: 'Go', category: 'Языки', description: '',
        order_no: 1, level_descriptions: {} },
    ]),
    schemaDemo: vi.fn(async () => ({
      axis: ['Python', 'Go', 'Docker'], self: [3, 5, 7], manager: [4, 4, 6],
      norm: [5, 5, 5], norm_grade: 'Старший 1', gaps: [],
      summary: { overestimated: [], growth_zones: [], avg_self: 5, avg_manager: 4.67 },
      demo_grade: 'Старший 1',
    })),
    schemaTemplate: vi.fn(async () => new Blob(['xlsx'])),
    schemaExport: vi.fn(async () => new Blob(['schema-xlsx'])),
    // число незавершённых заданий скоупа — модалка активации спрашивает чек-лист
    schemaReadiness: vi.fn(async () => ({ checks: {}, ready: true, types: [], assessors: {},
      unfinished_assignments: 3 })),
    activateSchema: vi.fn(async () => ({ id: 12, status: 'active', version: 2, former_active_archived: true })),
    deleteSchemaDraft: vi.fn(async () => ({ ok: true })),
    previewSchemaImport: vi.fn(async () => ({
      batch_id: 77, type: 'competency-schema', rows_total: 3, conflicts: [],
      month: null, preview: [],
      pairs: [
        { type_code: 'hard', specialty: 'backend', items_count: 2, next_version: 3,
          active: true, status: 'changed', active_version: 2,
          diff: { added: [{ category: '', name: 'Kafka' }], removed: [],
                  changed: [{ category: '', name: 'Python', changes: ['описание «Стажёр»'] }] },
          content_hash: 'h1' },
        { type_code: 'hard', specialty: 'nosql-ops', items_count: 1, next_version: 1,
          active: false, status: 'new', diff: null, content_hash: 'h2' },
        { type_code: 'soft', specialty: 'Разработчик бэкенд', items_count: 8, next_version: 3,
          active: true, status: 'unchanged', active_version: 2,
          diff: { added: [], removed: [], changed: [] }, content_hash: 'h3' },
      ],
      warnings: [{ type_code: 'hard', specialty: 'nosql-ops', warning: 'роль не найдена среди сотрудников (проверьте написание)' }],
    })),
    applySchemaImport: vi.fn(async () => ({ ok: true })),
    discardSchemaImport: vi.fn(async () => undefined),
    radar: vi.fn(async () => ({
      axis: ['Пункт A'], self: [3], manager: [4], norm: [5], norm_grade: 'Основной 1',
      gaps: [],
      matrices: [{ id: 12, type_code: 'hard', specialty: 'backend', version: 2 }],
      versions: [
        { matrix_id: 12, version: 2, status: 'active', specialty: 'backend', latest_mark_date: '2026-10-01',
          is_visible: true },
        { matrix_id: 11, version: 1, status: 'deprecated', specialty: 'backend',
          latest_mark_date: '2026-09-01', is_visible: true },
      ],
      categories: [{ name: 'Пункт A', items: [
        { item_id: 1, name: 'Пункт A', self: 3, manager: 4, norm: 5 }] }],
      summary: { overestimated: [], growth_zones: [], avg_self: 3, avg_manager: 4 },
    })),
    matrix: vi.fn(async () => [
      { type_code: 'hard', specialty: 'backend', item_id: 1, item: 'Пункт A', category: '',
        descriptions: {}, self: null, manager: null },
    ]),
    sessions: vi.fn(async () => [
      { id: 31, goal: 'baseline', status: 'completed', deadline: '2026-10-15',
        matrix_ids: [12], items_count: 2, self_marks: 2, manager_marks: 2,
        sides: [], approver_user_id: null, closed_at: '2026-10-02T10:00:00' },
      { id: 21, goal: 'baseline', status: 'completed', deadline: '2026-09-15',
        matrix_ids: [11], items_count: 2, self_marks: 2, manager_marks: 2,
        sides: [], approver_user_id: null, closed_at: '2026-09-02T10:00:00' },
      { id: 22, goal: 'regular', status: 'completed', deadline: '2026-08-15',
        matrix_ids: [11], items_count: 2, self_marks: 1, manager_marks: 1,
        sides: [], approver_user_id: null, closed_at: '2026-08-02T10:00:00' },
    ]),
    // открытая/ожидающая сессия сотрудника (плашка сессии; пусто — сессии нет)
    assessmentSessions: vi.fn(async () => []),
    sessionDetail: vi.fn(async () => ({ rows: [], categories: { self: [], manager: [] } })),
    sessionXlsx: vi.fn(async () => new Blob(['x'])),
    xlsxCompare: vi.fn(async () => new Blob(['x'])),
  },
  competencyTypesApi: {
    all: vi.fn(async () => [
      { code: 'hard', title: 'Харды', order_no: 1, is_active: true },
      { code: 'soft', title: 'Софты', order_no: 2, is_active: true },
    ]),
    create: vi.fn(async () => ({ code: 'product', title: 'Продуктовые', order_no: 3 })),
    patch: vi.fn(async () => ({ code: 'soft', title: 'Софты', order_no: 2, is_active: false })),
  },
  notificationsApi: {
    unreadCount: vi.fn(async () => ({ count: 0 })),
  },
  adminApi: {
    users: vi.fn(async () => []),
    settings: vi.fn(async () => ({ org_levels: ['Отдел', 'Команда'],
      autocalibration_weights: { peers: 0.3, line: 0.3, functional: 0.2, matrix: 0.1, efficiency: 0.1 },
      raise_rules: {}, leader_assessment: {}, workflow_gates: {}, delegation: {},
    })),
    permissionsCatalog: vi.fn(async () => ({ roles: [], superuser_role: 'admin', permissions: [], matrix: {} })),
    activity: vi.fn(async () => ({ items: [], total: 0, facets: { section: {}, type: {} } })),
    audit: vi.fn(async () => ({ items: [], total: 0, facets: { entity: {}, action: {} } })),
  },
  trackAction: vi.fn(),
  // соседние вкладки админки (реестры) монтируются вместе со всей страницей
  adminAssignmentsApi: {
    list: vi.fn(async () => ({ items: [], total: 0, kind_titles: {}, counts: { overdue: 0 },
      status_counts: {} })),
  },
  adminSessionsApi: {
    list: vi.fn(async () => ({ items: [], total: 0,
      counts: { overdue: 0, needs_review: 0, filled: 0, on_approval: 0 }, status_counts: {} })),
  },
  reassessmentApi: { launches: vi.fn(async () => ({ items: [], status_counts: {} })) },
  staffApi: { listEmployees: vi.fn(async () => []), orgUnits: vi.fn(async () => []),
    orgLevels: vi.fn(async () => []) },
  hrEventsApi: { places: vi.fn(async () => []), decisions: vi.fn(async () => []) },
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))

// переход в карточку проверяется по уходящему push (маршрут /admin/schemas/:id)
const { routerPush, routerReplace, routeState } = vi.hoisted(() => ({
  routerPush: vi.fn(async () => undefined), routerReplace: vi.fn(async () => undefined),
  // params меняют ДО mount (без reactive): раздел админки в URL
  routeState: { path: '/admin', query: {}, params: {} as Record<string, string> },
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: routerPush, replace: routerReplace, resolve: vi.fn(() => ({ href: '#' })) }),
  useRoute: () => routeState,
  onBeforeRouteUpdate: () => undefined, onBeforeRouteLeave: () => undefined,
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))
// confirm-композабл НЕ мокаем: подтверждения проверяются через реальную модалку

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import CompetencySchemasTab from '../src/components/CompetencySchemasTab.vue'
import CompetencyMatrixCard from '../src/components/CompetencyMatrixCard.vue'
import CompetencyTypesTab from '../src/components/CompetencyTypesTab.vue'
import Select from 'primevue/select'
import SchemaUpload from '../src/components/SchemaUpload.vue'
import CompetenciesTab from '../src/components/CompetenciesTab.vue'
import AdminView from '../src/views/AdminView.vue'
import AppLayout from '../src/layouts/AppLayout.vue'
import AppConfirmDialog from '../src/components/AppConfirmDialog.vue'
import { competenciesApi, competencyTypesApi, trackAction } from '../src/api/endpoints'
import { useAppConfirm } from '../src/composables/useAppConfirm'
import { useAuth } from '../src/stores/auth'

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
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

/** хост: вкладка/карточка + глобальная модалка подтверждений (как в AppLayout) */
const HostWithConfirm = defineComponent({
  render: () => h('div', [h(CompetencySchemasTab), h(AppConfirmDialog)]),
})
const CardHostWithConfirm = defineComponent({
  render: () => h('div', [h(CompetencyMatrixCard, { matrixId: 12 }), h(AppConfirmDialog)]),
})

describe('AdminView: раздел «Матрицы компетенций» (5.2)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeState.params = {}
    useAppConfirm().state.value = null
  })

  it('без ROLE_U_COMPETENCY_MATRIX раздел из URL не открывается — первый доступный', async () => {
    setAuth(['ROLE_U_SETTINGS'])
    routeState.params = { section: 'schemas' }
    const w = mount(AdminView, { global: { stubs: { teleport: true } } })
    await settle()
    // пункт меню — в AppLayout; здесь — раздел не становится активным, открыт первый
    // доступный для права настроек (пользователи — за правом их чтения, его нет)
    expect(w.find('h1').text()).toBe('Права доступа')
    expect(routerReplace).toHaveBeenCalledWith('/admin/rights')
  })

  it('с правом раздел из URL открывается; реестр матриц показывает черновик номером версии', async () => {
    setAuth(['ROLE_U_SETTINGS', 'ROLE_U_COMPETENCY_MATRIX'])
    routeState.params = { section: 'schemas' }
    const w = mount(AdminView, { global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    expect(w.find('h1').text()).toBe('Матрицы компетенций')
    const tab = w.findComponent(CompetencySchemasTab)
    expect(tab.exists()).toBe(true)
    expect(tab.text()).toContain('черновик v3')          // бейдж черновика в строке матрицы
  })
})

// Реестр матриц (заказчик 16.12): строка = матрица (роль × тип) с базовой
// информацией; разбор — в карточке по «Открыть», строка кнопкой не является
describe('CompetencySchemasTab: реестр матриц', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAppConfirm().state.value = null
    setAuth(['ROLE_U_COMPETENCY_MATRIX'])
  })

  const matrixRows = (w: ReturnType<typeof mount>) =>
    w.findAll('[data-testid="schemas-table"] tbody tr')
      .filter((r) => r.find('[data-testid="matrix-responsible"]').exists())

  it('Т12/D6: порядок внимания — сервера («требует внимания» первыми), клиент строки не переставляет', async () => {
    const pair = (typeCode: string, spec: string, attention = false) => ({
      type_code: typeCode, specialty: spec, has_draft: false, attention,
      versions: [{ id: 30 + (attention ? 1 : 0), version: 1, status: 'active', items_count: 2,
        created_at: '2026-10-01T10:00:00',
        assessors: [{ employee_id: 6, full_name: 'Смирнов Сергей', capable: true }] }],
    })
    // сервер отдаёт матрицу с признаком внимания первой — клиент сохраняет порядок
    ;(competenciesApi.schemas as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      groups: [pair('soft', 'frontend', true), pair('hard', 'backend')] })
    const w = mount(CompetencySchemasTab, { global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    const rows = matrixRows(w)
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toContain('frontend')
    expect(rows[0]!.text()).toContain('реестр требует внимания')
    expect(rows[1]!.text()).toContain('backend')
  })

  it('строка матрицы: активная версия (номер, пунктов, создана), тип, действующий, черновик', async () => {
    const w = mount(CompetencySchemasTab, { global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    const row = matrixRows(w)[0]!
    expect(row.text()).toContain('backend')
    expect(row.find('[data-testid="matrix-active"]').text()).toContain('v2 · пунктов 2')
    expect(row.text()).toContain('создана')
    // действующий — первый СПОСОБНЫЙ (Смирнов), остальные числом; Логинов без права
    expect(row.find('[data-testid="matrix-responsible"]').text()).toContain('Смирнов Сергей')
    expect(row.text()).toContain('ещё 2')
    expect(row.find('[data-testid="matrix-at-risk"]').exists()).toBe(false)
    expect(row.find('[data-testid="draft-badge"]').text()).toBe('черновик v3')
  })

  it('дата под активной версией: activated_at — «активна с ДД.ММ.ГГГГ», нет даты — прежняя «создана» (приёмка 16.12)', async () => {
    ;(competenciesApi.schemas as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ groups: [{
      type_code: 'hard', specialty: 'backend', has_draft: false,
      versions: [
        { id: 12, version: 2, status: 'active', items_count: 2, created_at: '2026-10-01T10:00:00',
          activated_at: '2026-12-01T10:00:00',
          assessors: [{ employee_id: 6, full_name: 'Смирнов Сергей', capable: true }] },
      ],
    }] })
    const w = mount(CompetencySchemasTab, { global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    const row = matrixRows(w)[0]!
    expect(row.text()).toContain('активна с 01.12.2026')
    expect(row.text()).not.toContain('создана')
  })

  it('«Открыть» ведёт на маршрут карточки (id активной версии); клик по строке — нет', async () => {
    const w = mount(CompetencySchemasTab, { global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    const row = matrixRows(w)[0]!
    const callsBefore = routerPush.mock.calls.length
    await row.trigger('click')
    await settle()
    expect(routerPush.mock.calls.length).toBe(callsBefore) // строка кнопкой не является
    await row.find('button[aria-label="Открыть"]').trigger('click')
    expect(routerPush).toHaveBeenCalledWith('/admin/schemas/12')
  })

  it('фильтры: поиск по роли сужает; «нет активной» находит пару без активной версии', async () => {
    const w = mount(CompetencySchemasTab, { global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    expect(matrixRows(w)).toHaveLength(1)
    // поиск по роли: несуществующий — пусто и empty-состояние (testid — на самом инпуте)
    await w.find('[data-testid="filter-matrix-q"]').setValue('frontend')
    await settle()
    expect(matrixRows(w)).toHaveLength(0)
    expect(w.find('[data-testid="schemas-table-empty"]').text()).toContain('Матриц нет')
  })

  it('фильтр «нет активной»: пара без активной найдена, с активной — скрыта', async () => {
    ;(competenciesApi.schemas as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ groups: [
      { type_code: 'hard', specialty: 'qa', has_draft: false, versions: [
        { id: 21, version: 1, status: 'archived', items_count: 1,
          created_at: '2026-09-01T10:00:00', assessors: [] }] },
    ] })
    const w = mount(CompetencySchemasTab, { global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    // Select PrimeVue: значение подставляем в состояние (оверлей в jsdom не открыть)
    ;(w.vm as any).fActive = 'no'
    await settle()
    expect(matrixRows(w)).toHaveLength(1)
    ;(w.vm as any).fActive = 'yes'
    await settle()
    expect(matrixRows(w)).toHaveLength(0)
  })
})

describe('CompetencySchemasTab: предпросмотр/apply импорта и шаблон (5.3)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAppConfirm().state.value = null
    setAuth(['ROLE_U_COMPETENCY_MATRIX'])
  })

  it('загрузка файла → модалка с диффом пар и предупреждением → apply с batch_id; флага force нет (приказ 22.12)',
    async () => {
      const w = mount(CompetencySchemasTab, { global: { stubs: { teleport: true, RadarChart: true } } })
      await settle()
      // импорт живёт в общем блоке SchemaUpload (реестр и карточка — одна цепочка)
      const upload = w.findComponent(SchemaUpload)
      await (upload.vm as any).onFileSelected(new File(['x'], 'schema.xlsx'))
      await settle()
      expect(competenciesApi.previewSchemaImport).toHaveBeenCalled()
      // статусы пар из API: изменилось/новая/без изменений; счётчики диффа видны без раскрытия
      expect(w.text()).toContain('изменилось')
      expect(w.text()).toContain('новая')
      expect(w.text()).toContain('без изменений — версия не поднимется')
      expect(w.find('[data-testid="pair-diff-counts"]').text()).toBe('+1 −0 ~1')
      expect(w.text()).toContain('роль не найдена среди сотрудников') // предупреждение в модалке
      // флага force нет — дубль активной версии не заводится (приказ 22.12)
      expect(w.find('[data-testid="force-row"]').exists()).toBe(false)
      await w.find('[data-testid="apply-import"]').trigger('click')
      await settle()
      expect(competenciesApi.applySchemaImport).toHaveBeenCalledWith(77)
      expect(competenciesApi.schemas).toHaveBeenCalledTimes(2)           // реестр перечитан
      expect(w.text()).toContain('черновик v3')
    })

  it('файл, совпавший с активными версиями, — одно окно «менять нечего» вместо предпросмотра (приказ 22.12)',
    async () => {
      ;(competenciesApi.previewSchemaImport as any).mockResolvedValueOnce({
        type: 'competency-schema', rows_total: 2, ready: true, identical: true, month: null,
        preview: [], warnings: [], conflicts: [],
        pairs: [{ type_code: 'hard', specialty: 'backend', items_count: 2, next_version: 2,
          active: true, status: 'unchanged', active_version: 1, active_id: 3 }],
      })
      const w = mount(CompetencySchemasTab, { global: { stubs: { teleport: true, RadarChart: true } } })
      await settle()
      const upload = w.findComponent(SchemaUpload)
      await (upload.vm as any).onFileSelected(new File(['x'], 'schema.xlsx'))
      await settle()
      // то же окно, что у мастера импорта (К15 — без дублей окон): пары и «Закрыть»
      expect(w.find('[data-testid="import-identical-dialog"]').exists()).toBe(true)
      expect(w.find('[data-testid="import-identical-pairs"]').text()).toContain('backend')
      expect(w.find('[data-testid="import-identical-close"]').exists()).toBe(true)
      expect(w.find('[data-testid="upload-identical-notice"]').exists()).toBe(false)
      // предпросмотр не открывался — apply неоткуда кликать
      expect((upload.vm as any).previewVisible).toBe(false)
      expect(competenciesApi.applySchemaImport).not.toHaveBeenCalled()
    })

  it('фильтры предпросмотра (Т2): тип и статус — выбором, роль — поиск; снятие возвращает', async () => {
    const w = mount(CompetencySchemasTab, { global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    const upload = w.findComponent(SchemaUpload)
    await (upload.vm as any).onFileSelected(new File(['x'], 'schema.xlsx'))
    await settle()
    const pairsTable = w.find('[data-testid="upload-pairs"]')
    expect(pairsTable.findAll('tbody tr')).toHaveLength(3)
    // роль — поиск по тексту
    await w.find('[data-testid="upload-pairs-q"]').setValue('nosql')
    expect(pairsTable.findAll('tbody tr')).toHaveLength(1)
    expect(pairsTable.text()).toContain('nosql-ops')
    await w.find('[data-testid="upload-pairs-q"]').setValue('')
    expect(pairsTable.findAll('tbody tr')).toHaveLength(3)
    // тип — выбором
    await w.find('[data-testid="upload-pairs-type-filter"]').findComponent(Select)
      .vm.$emit('update:modelValue', 'soft')
    await settle()
    expect(pairsTable.findAll('tbody tr')).toHaveLength(1)
    expect(pairsTable.text()).toContain('Разработчик бэкенд')
    // статус поверх типа — только «без изменений»
    await w.find('[data-testid="upload-pairs-status-filter"]').findComponent(Select)
      .vm.$emit('update:modelValue', 'unchanged')
    await settle()
    expect(pairsTable.findAll('tbody tr')).toHaveLength(1)
    // снятия возвращают
    await w.find('[data-testid="upload-pairs-type-filter"]').findComponent(Select)
      .vm.$emit('update:modelValue', null)
    await settle()
    expect(pairsTable.findAll('tbody tr')).toHaveLength(1)
    await w.find('[data-testid="upload-pairs-status-filter"]').findComponent(Select)
      .vm.$emit('update:modelValue', null)
    await settle()
    expect(pairsTable.findAll('tbody tr')).toHaveLength(3)
  })

  it('скачивание шаблона — blob-запрос и клик по ссылке', async () => {
    const w = mount(CompetencySchemasTab, { global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    let clicked = false
    const origCreate = URL.createObjectURL
    const origRevoke = URL.revokeObjectURL
    URL.createObjectURL = (() => 'blob:x') as typeof URL.createObjectURL
    URL.revokeObjectURL = (() => undefined) as typeof URL.revokeObjectURL
    ;(HTMLAnchorElement.prototype as any).click = () => { clicked = true }
    const btn = w.find('[data-testid="schema-template"]')
    await btn.trigger('click')
    await settle()
    URL.createObjectURL = origCreate
    URL.revokeObjectURL = origRevoke
    expect(competenciesApi.schemaTemplate).toHaveBeenCalled()
    expect(clicked).toBe(true)
  })

  it('«Шаблон с данными» — клик → schemaTemplate({ filled: true }) (приказ 21.12, строка 3)', async () => {
    const w = mount(CompetencySchemasTab, { global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    const origCreate = URL.createObjectURL
    const origRevoke = URL.revokeObjectURL
    URL.createObjectURL = (() => 'blob:x') as typeof URL.createObjectURL
    URL.revokeObjectURL = (() => undefined) as typeof URL.revokeObjectURL
    ;(HTMLAnchorElement.prototype as any).click = () => undefined
    await w.find('[data-testid="schema-template-filled"]').trigger('click')
    await settle()
    URL.createObjectURL = origCreate
    URL.revokeObjectURL = origRevoke
    expect(competenciesApi.schemaTemplate).toHaveBeenLastCalledWith({ filled: true })
  })

  it('блокирующие ошибки 422 — персистентная модалка со списком и файлом ошибок (приёмка 12.11)', async () => {
    ;(competenciesApi.previewSchemaImport as any).mockRejectedValueOnce({
      status: 422,
      detail: {
        message: 'файл не принят целиком — исправьте ошибки и загрузите заново',
        errors: [
          { sheet: 'Матрица', row: 2, reason: 'пункт «Python» в справочнике связан с категорией «без категории», а не «Язык программирования»' },
          { sheet: 'Матрица', row: 3, reason: 'роль «Разработчик бэкенд» (тип hard) не найдена среди должностей/функциональных групп сотрудников' },
        ],
      },
    })
    const w = mount(CompetencySchemasTab, { global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    const upload = w.findComponent(SchemaUpload)
    await (upload.vm as any).onFileSelected(new File(['x'], 'schema.xlsx'))
    await settle()
    expect((upload.vm as any).importErrorsVisible).toBe(true)
    expect(w.text()).toContain('файл не принят целиком')
    expect(w.text()).toContain('связан с категорией')   // строки ошибок в таблице
    expect(w.text()).toContain('не найдена среди должностей')
    // ошибки можно скачать файлом — кнопка в модалке
    expect(w.find('[data-testid="import-errors-download"]').exists()).toBe(true)
  })

  it('ошибки строк приходят черновиком с готовностью false (гейт импорта) — та же модалка; неготовый черновик убирается',
    async () => {
      ;(competenciesApi.previewSchemaImport as any).mockResolvedValueOnce({
        batch_id: 9, type: 'competency-schema', rows_total: 2, ready: false, month: null, preview: [],
        warnings: [], conflicts: [
          { sheet: 'Матрица', row: 2, reason: 'пункт «Python» отсутствует в справочнике пунктов' }] })
      const w = mount(CompetencySchemasTab, { global: { stubs: { teleport: true, RadarChart: true } } })
      await settle()
      const upload = w.findComponent(SchemaUpload)
      await (upload.vm as any).onFileSelected(new File(['x'], 'schema.xlsx'))
      await settle()
      expect((upload.vm as any).importErrorsVisible).toBe(true)
      expect(w.text()).toContain('файл не принят целиком')
      expect(w.text()).toContain('отсутствует в справочнике пунктов')
      // схемы принимаются только целиком: черновик с ошибками убран, применять нечего
      expect(competenciesApi.discardSchemaImport).toHaveBeenCalledWith(9)
      expect((upload.vm as any).previewVisible).toBe(false)
    })
})

describe('CompetencyMatrixCard: демо-предпросмотр черновика (5.4)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAppConfirm().state.value = null
    setAuth(['ROLE_U_COMPETENCY_MATRIX'])
  })

  async function mountCardAndOpenItems(matrixId: number, statusText: string) {
    const w = mount(CompetencyMatrixCard, {
      props: { matrixId },
      global: { stubs: { teleport: true, RadarChart: true } } })
    await settle()
    const row = w.findAll('[data-testid="matrix-versions"] tr')
      .filter((r) => r.find('[data-testid="schema-status"]').exists())
      .find((r) => r.text().includes(statusText))!
    await row.find('[data-testid="version-items"]').trigger('click')
    await settle()
    return w
  }

  it('для черновика: таблица по демо-данным, пометка «демо-данные», подпись о публикации', async () => {
    const w = await mountCardAndOpenItems(13, 'черновик')
    expect(competenciesApi.schemaDemo).toHaveBeenCalledWith(13)
    expect(w.text()).toContain('демо-данные')
    expect(w.text()).toContain('Схема ещё не опубликована')
    expect(w.text()).toContain('Python')                 // оси из ответа demo
    expect(w.text()).toContain('самооценка 3 · рукля 4') // серии из ответа demo
  })

  it('для активной/архивной версии блока демо нет', async () => {
    for (const id of [11, 12]) {
      const w = await mountCardAndOpenItems(12, id === 11 ? 'архивная' : 'активная')
      expect(w.text()).not.toContain('демо-данные')
      expect(w.text()).not.toContain('Предпросмотр примера заполнения')
    }
  })

  it('пункты версии: порядок, категория, описания по грейдам; другая версия — без пунктов прежней', async () => {
    const w = await mountCardAndOpenItems(13, 'черновик')
    const panel = () => w.find('[data-testid="version-panel"]')
    expect(competenciesApi.matrixItems).toHaveBeenCalledWith(13)
    expect(panel().text()).toContain('v3 · backend')
    expect(panel().text()).toContain('Python')
    expect(panel().text()).toContain('Языки')
    expect(panel().text()).toContain('Стажёр')

    // другая версия — свой запрос; пунктов прежней в панели нет
    vi.mocked(competenciesApi.matrixItems).mockResolvedValueOnce([
      { id: 9, matrix_id: 12, name: 'SQL', category: 'Базы данных', order_no: 0, level_descriptions: {} },
    ] as never)
    const row = w.findAll('[data-testid="matrix-versions"] tr')
      .filter((r) => r.find('[data-testid="schema-status"]').exists())
      .find((r) => r.text().includes('активная'))!
    await row.find('[data-testid="version-items"]').trigger('click')
    await settle()
    expect(competenciesApi.matrixItems).toHaveBeenLastCalledWith(12)
    expect(panel().text()).toContain('v2 · backend')
    expect(panel().text()).toContain('SQL')
    expect(panel().text()).not.toContain('Python')
    expect(panel().text()).toContain('описания по грейдам не заданы')
  })
})

describe('CompetencyMatrixCard: активация/удаление/выгрузка через модалку подтверждения (5.5)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAppConfirm().state.value = null
    setAuth(['ROLE_U_COMPETENCY_MATRIX'])
  })

  function mountHost() {
    return mount(CardHostWithConfirm, { global: { stubs: { teleport: true, RadarChart: true } } })
  }

  it('модалка активации: текст предупреждения и объект действия видны; ОК шлёт activate с точным id', async () => {
    const w = mountHost()
    await settle()
    const btn = w.findAll('button').find((b) => b.attributes('data-testid') === 'version-activate')!
    await btn.trigger('click')
    await settle(5)
    const modal = w.find('.p-dialog')
    expect(modal.exists()).toBe(true)
    expect(modal.text()).toContain('прежняя активная уйдёт в устаревшие, история сохранится')
    expect(modal.text()).toContain('Автозапуск переоценки при активации отключён')
    expect(modal.text()).toContain('Активировать версию: v4')   // объект действия (готовая версия)
    expect(modal.text()).toContain('Сейчас активна: v2')
    // до нажатия видно, сколько незавершённых заданий останется открытым по прежней версии
    expect(competenciesApi.schemaReadiness).toHaveBeenCalledWith(14)
    expect(modal.text()).toContain('Незавершённых заданий по схеме: 3')
    // открытая сессия достраивается по снапшоту: модалка не обещает «по новой версии»
    expect(modal.text()).toContain('останутся открытыми по прежней версии и будут закрываться по ней')
    // ОК в футере модалки — текстовая кнопка внутри диалога (в таблице — иконки)
    await modal.findAll('button').find((b) => b.text() === 'Активировать')!.trigger('click')
    await settle()
    expect(competenciesApi.activateSchema).toHaveBeenCalledWith(14)
    expect(trackAction).toHaveBeenCalledWith('admin.competency-schemas',
      { action: 'activate', matrix_id: 14 })
  })

  it('отмена модалки не отправляет ничего', async () => {
    const w = mountHost()
    await settle()
    await w.findAll('button').find((b) => b.attributes('data-testid') === 'version-activate')!.trigger('click')
    await settle(5)
    await w.findAll('button').find((b) => b.text() === 'Отмена')!.trigger('click')
    await settle()
    expect(competenciesApi.activateSchema).not.toHaveBeenCalled()
  })

  it('модалка удаления черновика: объект действия; ОК шлёт delete с точным id', async () => {
    const w = mountHost()
    await settle()
    await w.findAll('button').find((b) => b.attributes('data-testid') === 'version-delete')!.trigger('click')
    await settle(5)
    const modal = w.find('.p-dialog')
    expect(modal.text()).toContain('Удалить черновик: v3')
    expect(modal.text()).toContain('Роль: backend')
    await w.findAll('button').filter((b) => b.text() === 'Удалить черновик').at(-1)!.trigger('click')
    await settle()
    expect(competenciesApi.deleteSchemaDraft).toHaveBeenCalledWith(13)
  })

  it('«Скачать текущую схему» — blob-запрос с matrix_id активной версии (приёмка 12.11)', async () => {
    const w = mountHost()
    await settle()
    let clicked = false
    const origCreate = URL.createObjectURL
    const origRevoke = URL.revokeObjectURL
    URL.createObjectURL = (() => 'blob:x') as typeof URL.createObjectURL
    URL.revokeObjectURL = (() => undefined) as typeof URL.revokeObjectURL
    ;(HTMLAnchorElement.prototype as any).click = () => { clicked = true }
    const btn = w.find('[data-testid="version-export"]')
    expect(btn.exists()).toBe(true)
    await btn.trigger('click')
    await settle()
    URL.createObjectURL = origCreate
    URL.revokeObjectURL = origRevoke
    // активная версия пары (id 12) — выгрузка в формате импорта
    expect(competenciesApi.schemaExport).toHaveBeenCalledWith(12)
    expect(clicked).toBe(true)
  })
})

describe('AppLayout: группа «Компетенции» по пермишенам (5.7; единое меню, зоны — Н7)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  // AppLayout читает глобальный $route из шаблона — даём его через конфиг mount
  function mountLayout(perms: string[]) {
    setAuth(perms)
    return mount(AppLayout, {
      global: {
        stubs: { teleport: true, RouterView: true },
        config: { globalProperties: { $route: { path: '/admin' } } as never },
      },
    })
  }

  it('виден с ROLE_U_COMPETENCY_MATRIX без ROLE_U_SETTINGS', async () => {
    const w = mountLayout(['ROLE_R_DASHBOARD', 'ROLE_U_COMPETENCY_MATRIX'])
    await settle()
    // группа «Компетенции» зоны «Администрирование» с её пунктом
    expect(w.text()).toContain('Матрицы компетенций')
  })

  it('скрыт без обоих пермишенов массива', async () => {
    const w = mountLayout(['ROLE_R_DASHBOARD'])
    await settle()
    // «Матрицы компетенций» нет; подписи-зоны «Администрирование» без админ-прав
    // тоже нет (Н7); «Анкеты ассесментов» и «Анкеты цикла» — руководителю с
    // подчинёнными без права; /notifications и /errors в меню нет (приказ 22.12)
    expect(w.text()).not.toContain('Матрицы компетенций')
    expect(w.findAll('.p-panelmenu-item-label').map((t) => t.text()))
      // группа «Помощь» (FAQ) видна всем вошедшим — без прав на матрицы остаётся
      .toEqual(['Дашборд цикла', 'Оценки', 'Анкеты ассесментов', 'Анкеты цикла', 'FAQ'])
  })
})

describe('CompetenciesTab: версионность просмотра (6.1–6.3 + change 2: 3.1–3.3)', () => {
  function mountTab() {
    return mount(CompetenciesTab, {
      props: {
        employeeId: 5,
        perms: { edit_marks: true, is_self: false },
        gradeOptions: [
          { label: 'Основной 1', value: 'Основной 1' },
          { label: 'Старший 1', value: 'Старший 1' },
        ],
      },
      global: { stubs: { teleport: true, RadarChart: true } },
    })
  }

  beforeEach(() => {
    vi.clearAllMocks()
    setAuth(['ROLE_U_COMPETENCY_MARKS'])
  })

  it('вкладки типов — из реестра GET /types, порядок order_no (3.1)', async () => {
    const w = mountTab()
    await settle()
    const tabs = w.find('[data-testid="type-tabs"]')
    expect(tabs.exists()).toBe(true)
    expect(tabs.findAll('button').map((b) => b.text())).toEqual(['Харды', 'Софты'])
    const vm: any = w.vm
    expect(vm.kind).toBe('hard') // дефолт — первый по order_no
  })

  it('бейдж версии схемы из ответа radar (6.1)', async () => {
    const w = mountTab()
    await settle()
    const badge = w.find('[data-testid="schema-version-badge"]')
    expect(badge.exists()).toBe(true)
    expect(badge.text()).toContain('v2')
  })

  it('быстрое переключение вкладки: опоздавший ответ прежнего типа не затирает новый', async () => {
    // (поймано e2e type-registry 10.12) первая загрузка по хардам ещё в полёте
    // (на монтировании она идёт дважды: onMounted + watch типа), пользователь уже
    // на «Софтах» — поздние ответы хардов не должны попадать на вкладку
    const pending: ((v: unknown) => void)[] = []
    const hang = () => new Promise((r) => { pending.push(r) })
    const radarMock = competenciesApi.radar as ReturnType<typeof vi.fn>
    radarMock.mockImplementationOnce(hang).mockImplementationOnce(hang)
    const softRadar = {
      axis: ['Пункт S'], self: [3], manager: [4], norm: [5], norm_grade: 'Основной 1', gaps: [],
      matrices: [{ id: 21, type_code: 'soft', specialty: 'dev', version: 1 }],
      versions: [{ matrix_id: 21, version: 1, status: 'active', specialty: 'dev', latest_mark_date: null }],
      categories: [{ name: 'Пункт S', items: [
        { item_id: 2, name: 'Пункт S', self: 3, manager: 4, norm: 5 }] }],
      summary: { overestimated: [], growth_zones: [], avg_self: 3, avg_manager: 4 },
    }
    ;(competenciesApi.radar as ReturnType<typeof vi.fn>).mockResolvedValueOnce(softRadar)
    const w = mountTab()
    await settle()
    // обе первые загрузки висят: бейджа по хардам ещё нет
    expect(w.find('[data-testid="schema-version-badge"]').exists()).toBe(false)
    await w.findAll('[data-testid="type-tabs"] button')[1]!.trigger('click')
    await settle()
    expect(w.find('[data-testid="schema-version-badge"]').text()).toContain('v1')
    // теперь пришли опоздавшие ответы по хардам (активная v4) — вкладка остаётся на софтах
    for (const release of pending) release({ ...softRadar,
      versions: [{ matrix_id: 12, version: 4, status: 'active', specialty: 'backend',
                   latest_mark_date: '2026-10-01' }] })
    await settle()
    expect(w.find('[data-testid="schema-version-badge"]').text()).toContain('v1')
  })

  it('предвыбор: активная с разметками — актуальная (0); смена шлёт matrix_id в радар (3.2)', async () => {
    const w = mountTab()
    await settle()
    const vm: any = w.vm
    // у активной версии есть разметки — предвыбор остаётся на ней
    expect(vm.selectedMatrixId).toBe(0)
    // две версии — селектор виден, с метками статусов
    const select = w.find('[data-testid="version-select"]')
    expect(select.exists()).toBe(true)
    expect(vm.versionSelectOptions.map((o: { label: string }) => o.label))
      .toEqual(['Текущая (v2)', 'v1 — устаревшая'])
    // выбор устаревшей версии v1: график по её matrix_id
    vm.selectedMatrixId = 11
    await vm.onVersionChange()
    await settle()
    expect(competenciesApi.radar).toHaveBeenLastCalledWith(5, 'hard', undefined, undefined, 11)
  })

  it('предвыбор: активная без разметок + старая с оценкой — открывается старая версия (переходный период)', async () => {
    ;(competenciesApi.radar as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      axis: ['Пункт A'], self: [3], manager: [4], norm: [5], gaps: [],
      versions: [
        { matrix_id: 12, version: 2, status: 'active', specialty: 'backend',
          latest_mark_date: null, is_visible: true },
        { matrix_id: 11, version: 1, status: 'deprecated', specialty: 'backend',
          latest_mark_date: '2026-09-01', is_visible: true },
      ],
    })
    const w = mountTab()
    await settle()
    const vm: any = w.vm
    expect(vm.selectedMatrixId).toBe(11)
    // предвыбранная версия загружена тем же путём, что ручной выбор
    expect(competenciesApi.radar).toHaveBeenLastCalledWith(5, 'hard', undefined, undefined, 11)
  })

  it('предвыбор: разметок нет ни в одной версии — остаётся активная (0)', async () => {
    ;(competenciesApi.radar as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      axis: ['Пункт A'], self: [3], manager: [4], norm: [5], gaps: [],
      versions: [
        { matrix_id: 12, version: 2, status: 'active', specialty: 'backend',
          latest_mark_date: null, is_visible: true },
        { matrix_id: 11, version: 1, status: 'deprecated', specialty: 'backend',
          latest_mark_date: null, is_visible: true },
      ],
    })
    const w = mountTab()
    await settle()
    expect((w.vm as any).selectedMatrixId).toBe(0)
    expect(competenciesApi.radar).toHaveBeenLastCalledWith(5, 'hard', undefined, undefined, undefined)
  })

  it('предвыбор: открытая сессия по устаревшей версии — открывается она (разметка идёт там)', async () => {
    ;(competenciesApi.radar as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      axis: ['Пункт A'], self: [3], manager: [4], norm: [5], gaps: [],
      versions: [
        { matrix_id: 12, version: 2, status: 'active', specialty: 'backend',
          latest_mark_date: null, is_visible: true },
        { matrix_id: 11, version: 1, status: 'deprecated', specialty: 'backend',
          latest_mark_date: null, is_visible: true },
      ],
    })
    // хвост: сессия идёт по снапшоту v1, отметок в ней ещё нет
    ;(competenciesApi.assessmentSessions as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { id: 41, goal: 'regular', status: 'open', deadline: '2026-12-20',
        matrix_ids: [11], items_count: 1, self_marks: 0, manager_marks: 0,
        sides: [], approver_user_id: null, closed_at: null },
    ])
    const w = mountTab()
    await settle()
    expect((w.vm as any).selectedMatrixId).toBe(11)
  })

  it('предвыбор: сессия по активной версии — остаёмся на ней, даже если отметок в ней нет', async () => {
    ;(competenciesApi.radar as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      axis: ['Пункт A'], self: [3], manager: [4], norm: [5], gaps: [],
      versions: [
        { matrix_id: 12, version: 2, status: 'active', specialty: 'backend',
          latest_mark_date: null, is_visible: true },
        { matrix_id: 11, version: 1, status: 'deprecated', specialty: 'backend',
          latest_mark_date: '2026-09-01', is_visible: true },
      ],
    })
    ;(competenciesApi.assessmentSessions as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { id: 42, goal: 'regular', status: 'open', deadline: '2026-12-20',
        matrix_ids: [12], items_count: 1, self_marks: 0, manager_marks: 2,
        sides: [], approver_user_id: null, closed_at: null },
    ])
    const w = mountTab()
    await settle()
    expect((w.vm as any).selectedMatrixId).toBe(0)
  })

  it('видимость версии: скрытая администратором не предлагается и не предвыбирается — даже с последней оценкой (change competency-wave-followups)', async () => {
    // на монтировании радар грузится дважды, предвыбор перечитывает его третьим запросом
    const hidden = {
      axis: ['Пункт A'], self: [3], manager: [4], norm: [5], gaps: [],
      versions: [
        { matrix_id: 12, version: 2, status: 'active', specialty: 'backend',
          latest_mark_date: null, is_visible: true },
        // скрыта: в списке администратора она есть, сотруднику — нет
        { matrix_id: 11, version: 1, status: 'deprecated', specialty: 'backend',
          latest_mark_date: '2026-09-01', is_visible: false },
        // устаревшая, оставленная на ознакомление
        { matrix_id: 10, version: 0, status: 'deprecated', specialty: 'backend',
          latest_mark_date: '2026-08-01', is_visible: true },
      ],
    }
    const radar = competenciesApi.radar as ReturnType<typeof vi.fn>
    radar.mockResolvedValueOnce(hidden).mockResolvedValueOnce(hidden).mockResolvedValueOnce(hidden)
    const w = mountTab()
    await settle()
    const vm: any = w.vm
    expect(vm.versionSelectOptions.map((o: { label: string }) => o.label))
      .toEqual(['Текущая (v2)', 'v0 — устаревшая'])
    // последняя оценка — среди видимых
    expect(vm.selectedMatrixId).toBe(10)
    expect(competenciesApi.radar).toHaveBeenLastCalledWith(5, 'hard', undefined, undefined, 10)
  })

  it('ознакомление до активации: версия «готова» с включённой видимостью — в селекторе сотрудника', async () => {
    const shown = {
      axis: ['Пункт A'], self: [3], manager: [4], norm: [5], gaps: [],
      versions: [
        { matrix_id: 12, version: 2, status: 'active', specialty: 'backend',
          latest_mark_date: '2026-10-01', is_visible: true },
        { matrix_id: 13, version: 3, status: 'ready', specialty: 'backend',
          latest_mark_date: null, is_visible: true },
      ],
    }
    const radar = competenciesApi.radar as ReturnType<typeof vi.fn>
    radar.mockResolvedValueOnce(shown).mockResolvedValueOnce(shown)
    const w = mountTab()
    await settle()
    const vm: any = w.vm
    expect(vm.versionSelectOptions.map((o: { label: string }) => o.label))
      .toEqual(['Текущая (v2)', 'v3 — готова'])
    // у активной есть разметки — предвыбор остаётся на ней; «готова» — для чтения по выбору
    expect(vm.selectedMatrixId).toBe(0)
  })

  it('предвыбор: ручной выбор переживает перезагрузку радара (сохранение формы)', async () => {
    const w = mountTab()
    await settle()
    const vm: any = w.vm
    vm.selectedMatrixId = 11
    await vm.onVersionChange()
    await settle()
    await vm.load()  // перезагрузка радара после сохранения формы
    await settle()
    expect(vm.selectedMatrixId).toBe(11)
    expect(competenciesApi.radar).toHaveBeenLastCalledWith(5, 'hard', undefined, undefined, 11)
  })

  it('история пар: статус, полнота self/manager, просмотр по id (6.2 v2)', async () => {
    const w = mountTab()
    await settle()
    const vm: any = w.vm
    vm.selectedMatrixId = 11
    await vm.onVersionChange()
    await settle()
    const rows = w.findAll('tr')
    expect(rows.length).toBeGreaterThanOrEqual(3) // все пары в истории
    const row21 = rows.find((r) => r.text().includes('#21'))!
    // цель в строке-паре; общие счётчики полноты убраны (v3): непокрытое —
    // этапами в плашке активной сессии и матрицей соответствий (глазок)
    expect(row21.text()).toContain('задать базу')
    expect(row21.find('[data-testid="session-completeness"]').exists()).toBe(false)
    // просмотр — глаз с матрицей соответствий, правки из истории нет (форма сессии)
    expect(row21.find('[data-testid="session-view"]').exists()).toBe(true)
    expect(row21.find('.pi-pencil').exists()).toBe(false)
    // системные отметки — единая подпись «по норме грейда»; полнота сторон —
    // счётчиками «пользователем / по норме» из API
    ;(competenciesApi.sessionDetail as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      counts: { self: { total: 2, user: 1, system: 1 }, manager: { total: 2, user: 0, system: 2 } },
      categories: { self: [], manager: [] },
      rows: [
        { item_id: 1, item: 'A', category: '', self_level: 'Основной 1', manager_level: null,
          self_default: false, manager_default: false, norm: 3, self_meets: true, manager_meets: null },
        { item_id: 2, item: 'B', category: '', self_level: 'Основной 1', manager_level: 'Основной 1',
          self_default: true, manager_default: true, norm: 3, self_meets: true, manager_meets: true },
      ],
    })
    await row21.find('[data-testid="session-view"]').trigger('click')
    await settle()
    expect(competenciesApi.sessionDetail).toHaveBeenCalledWith(21)
    const dialog = w.find('.p-dialog')
    // подпись — второй строкой под уровнем (в узкой колонке не рвётся), у каждой системной отметки
    const sysMarks = dialog.findAll('[data-testid="sys-mark"]')
    expect(sysMarks).toHaveLength(2)
    expect(sysMarks.every((m) => m.text() === 'по норме грейда')).toBe(true)
    expect(dialog.text()).not.toContain('(норма)')
    expect(dialog.find('[data-testid="session-counts"]').text())
      .toContain('Самооценка: 1/2 пользователем, 1/2 по норме · Руководитель: 0/2 пользователем, 2/2 по норме')
  })

  it('история пар: общие счётчики полноты не показываются (3.3 v3)', async () => {
    const w = mountTab()
    await settle()
    const row22 = w.findAll('tr').find((r) => r.text().includes('#22'))!
    expect(row22.exists()).toBe(true)
    expect(w.find('[data-testid="session-completeness"]').exists()).toBe(false)
  })

  it('сторона, закрытая принудительно, — «Закрыта принудительно», а не «Подтверждена»; отменённая сессия — «отменена»', async () => {
    // список истории — весь тест (компонент читает его несколько раз); в конце —
    // прежняя реализация, иначе отменённая сессия утечёт в соседние тесты
    const sessions = competenciesApi.sessions as ReturnType<typeof vi.fn>
    const listImpl = sessions.getMockImplementation() as unknown as () => Promise<unknown>
    sessions.mockImplementation(async () => [{
      id: 23, goal: 'baseline', status: 'cancelled', deadline: '2026-12-20', matrix_ids: [11],
      items_count: 2, self_marks: 0, manager_marks: 0, sides: [], approver_user_id: null, closed_at: null }])
    ;(competenciesApi.assessmentSessions as ReturnType<typeof vi.fn>).mockResolvedValueOnce([{
      id: 24, goal: 'baseline', status: 'open', deadline: '2026-12-23', matrix_ids: [11],
      items_count: 2, self_marks: 0, manager_marks: 2, sides: [
        { role: 'self', type_code: null, status: 'draft' },
        { role: 'manager', type_code: 'hard', status: 'submitted', forced: true }] }])
    try {
      const w = mountTab()
      await settle()
      // исполнитель сторону не подтверждал — «Подтверждена» было бы враньём
      expect(w.find('[data-testid="manager-forced-hard"]').text()).toBe('Закрыта принудительно')
      expect(w.find('[data-testid="manager-confirmed-hard"]').exists()).toBe(false)
      expect(w.findAll('tr').find((r) => r.text().includes('#23'))!.text()).toContain('отменена')
    } finally {
      sessions.mockImplementation(listImpl)
    }
  })

  it('сравнение: иконка в «Действиях» добавляет сессию на паутинку, ≤2 (6.3 v2)', async () => {
    const w = mountTab()
    await settle()
    const vm: any = w.vm
    // строка кнопкой не является: сравнение — иконкой с aria-pressed
    await w.find('[data-testid="session-compare-31"]').trigger('click')
    await w.find('[data-testid="session-compare-21"]').trigger('click')
    expect(vm.compareKeys).toEqual(['31', '21'])
    expect(w.find('[data-testid="session-compare-31"]').attributes('aria-pressed')).toBe('true')
    // третья — не добавляется (max 2)
    await w.find('[data-testid="session-compare-22"]').trigger('click')
    expect(vm.compareKeys).toEqual(['31', '21'])
    // радар перезапрошен с id пар
    const last = (competenciesApi.radar as ReturnType<typeof vi.fn>).mock.calls.at(-1)
    expect(last?.[2]).toEqual([31, 21])
    // легенда называет сессию целью и дедлайном (было «Сессия 1 / 2» — подпись
    // доставали из остатка старого составного ключа)
    expect(vm.sessionLabel(vm.compareKeys[0])).toBe('задать базу · до 2026-10-15')
    expect(vm.sessionLabel(vm.compareKeys[1])).toBe('задать базу · до 2026-09-15')
  })

  /** jsdom: нативный a.click() скачивания рвёт документ — стабим на время клика */
  function stubDownload() {
    const orig = { create: URL.createObjectURL, revoke: URL.revokeObjectURL,
                   click: HTMLAnchorElement.prototype.click }
    const state = { clicked: 0, href: '' }
    URL.createObjectURL = (() => 'blob:x') as typeof URL.createObjectURL
    URL.revokeObjectURL = (() => undefined) as typeof URL.revokeObjectURL
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      state.clicked++
      state.href = this.href
    } as typeof HTMLAnchorElement.prototype.click
    return { state, restore: () => {
      URL.createObjectURL = orig.create
      URL.revokeObjectURL = orig.revoke
      HTMLAnchorElement.prototype.click = orig.click
    } }
  }

  it('выгрузка результата сессии — клик по иконке строки → запрос с id сессии (3.4)', async () => {
    const dl = stubDownload()
    try {
      const w = mountTab()
      await settle()
      const row = w.findAll('tr').find((r) => r.text().includes('#31'))!
      await row.find('[data-testid="session-xlsx"]').trigger('click')
      await settle()
      expect(competenciesApi.sessionXlsx).toHaveBeenCalledWith(31)
      expect(dl.state.clicked).toBe(1)
    } finally { dl.restore() }
  })

  it('выгрузка сравнения — только при двух выбранных сессиях, запрос с обоими id (3.4)', async () => {
    const dl = stubDownload()
    try {
      const w = mountTab()
      await settle()
      expect(w.find('[data-testid="compare-xlsx-btn"]').exists()).toBe(false)
      const vm: any = w.vm
      await vm.toggleCompare(vm.sessions[0])
      await settle()
      expect(w.find('[data-testid="compare-xlsx-btn"]').exists()).toBe(false)
      await vm.toggleCompare(vm.sessions[1])
      await settle()
      await w.find('[data-testid="compare-xlsx-btn"]').trigger('click')
      await settle()
      expect(competenciesApi.xlsxCompare).toHaveBeenCalledWith([31, 21])
      expect(dl.state.clicked).toBe(1)
    } finally { dl.restore() }
  })
})

// Типы компетенций — отдельный раздел (заказчик 16.12), не «внизу таблицы матриц»
describe('CompetencyTypesTab: реестр типов (3.4)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAppConfirm().state.value = null
    setAuth(['ROLE_U_COMPETENCY_MATRIX'])
  })

  function mountHost() {
    return mount(defineComponent({
      render: () => h('div', [h(CompetencyTypesTab), h(AppConfirmDialog)]),
    }), { global: { stubs: { teleport: true } } })
  }

  it('таблица типов из /types/all; создание типа — уходящий POST с телом', async () => {
    const w = mount(CompetencyTypesTab, { global: { stubs: { teleport: true } } })
    await settle()
    const vm: any = w.vm
    expect(vm.registryTypes.map((t: { code: string }) => t.code)).toEqual(['hard', 'soft'])
    // создать: диалог → code/title → submit = уходящий запрос с точным телом
    await w.find('[data-testid="type-create-btn"]').trigger('click')
    await settle(5)
    expect(w.find('[data-testid="type-code-input"]').exists()).toBe(true)
    await w.find('[data-testid="type-code-input"]').setValue('product')
    await w.find('[data-testid="type-title-input"]').setValue('Продуктовые')
    await w.find('[data-testid="type-submit"]').trigger('click')
    await settle()
    expect(competencyTypesApi.create).toHaveBeenCalledWith(
      { code: 'product', title: 'Продуктовые', order_no: expect.any(Number) })
  })

  it('деактивация действием строки — с подтверждением; запрос с точным телом', async () => {
    const w = mountHost()
    await settle()
    await w.find('[data-testid="type-toggle-soft"]').trigger('click')
    await settle(5)
    // подтверждение — модалка (деактивация скрывает вкладку типа)
    const confirmText = w.findAll('.p-dialog').map((d) => d.text())
      .find((t) => t.includes('Деактивировать тип «soft»'))
    expect(confirmText).toBeTruthy()
    await w.findAll('button').filter((b) => b.text() === 'Деактивировать').at(-1)!.trigger('click')
    await settle()
    expect(competencyTypesApi.patch).toHaveBeenCalledWith('soft', { is_active: false })
  })

  it('отказ от подтверждения деактивации не шлёт запрос', async () => {
    const w = mountHost()
    await settle()
    useAppConfirm().ask = vi.fn(async () => null as unknown as string)
    await w.find('[data-testid="type-toggle-hard"]').trigger('click')
    await settle()
    expect(competencyTypesApi.patch).not.toHaveBeenCalled()
  })

  it('деактивированный тип — действием возвращается, без подтверждения', async () => {
    ;(competencyTypesApi.all as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { code: 'hard', title: 'Харды', order_no: 1, is_active: false },
    ])
    const w = mount(CompetencyTypesTab, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('[data-testid="type-status"]').text()).toBe('деактивирован')
    await w.find('[data-testid="type-toggle-hard"]').trigger('click')
    await settle()
    expect(competencyTypesApi.patch).toHaveBeenCalledWith('hard', { is_active: true })
  })
})
