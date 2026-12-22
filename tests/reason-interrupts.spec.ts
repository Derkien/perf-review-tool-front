import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'

// Причина у каждого прерывания (Ф6, change interrupt-reason): на каждый UI-пункт —
// «клик → окно причины → уходящий запрос с reason и comment». Окно не подтверждается
// без пресета — это гвард самого ReasonDialog (tests/reason-dialog.spec.ts).

const { mockEndpoints, routerPush } = await vi.hoisted(() => ({
  mockEndpoints: vi.fn(),
  routerPush: vi.fn(async () => undefined),
}))

vi.mock('../src/api/endpoints', () => {
  // ленивый модуль: каждый тест подставляет свой набор api (mockReturnValue),
  // свойства читаются в момент вызова — кэша формы первого теста нет
  const lazy = new Proxy({}, {
    get: (_, key: string) => {
      if (key === 'dictionariesApi') {
        return { items: vi.fn(async () => []) }  // справочник причин читает ReasonDialog
      }
      return (mockEndpoints() as Record<string, unknown> | undefined)?.[key]
    },
    has: () => true,
    ownKeys: () => Reflect.ownKeys((mockEndpoints() as Record<string, unknown> | undefined) ?? {})
      .concat(['dictionariesApi']),
    getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true }),
  })
  return lazy
})
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: routerPush }),
  useRoute: () => ({ params: {}, query: {}, path: '/' }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ ask: vi.fn(async () => 'ok') }),
}))
vi.mock('../src/stores/auth', () => ({
  useAuth: () => ({ can: () => false, me: { role: 'admin' } }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0))
}

/** диалог причины в смонтированном компоненте: открыть нельзя минуя пресет,
 *  confirm эмитим как настоящий пользователь после выбора пресета */
async function confirmReason(w: ReturnType<typeof mount>, reason: string, comment: string) {
  const dialog = w.findComponent({ name: 'ReasonDialog' })
  expect(dialog.exists(), 'окно причины открыто').toBe(true)
  await dialog.vm.$emit('confirm', { reason, comment })
  await settle()
}

/** как confirmReason, но окно выбирается по dictCode (на странице бывает два) */
async function confirmReasonDict(w: ReturnType<typeof mount>, dictCode: string,
                                reason: string, comment: string) {
  const dialogs = w.findAllComponents({ name: 'ReasonDialog' })
  const dialog = dialogs.find((d) => (d.props('dictCode') as string) === dictCode)
  expect(dialog, `окно ${dictCode} открыто`).toBeDefined()
  await dialog!.vm.$emit('confirm', { reason, comment })
  await settle()
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('причина у каждого прерывания (Ф6): клик → запрос с reason и comment', () => {
  it('№12 отмена запуска переоценки: cancelLaunch(id, reason, comment)', async () => {
    const cancelLaunch = vi.fn(async () => ({ ok: true, cancelled: 2 }))
    mockEndpoints.mockReturnValue({
      reassessmentApi: {
        launches: vi.fn(async () => ({ items: [{
          id: 7, kind: 'competency', source: 'manual', status: 'active', cycle_id: null,
          due_date: null, created_by: { name: 'Админ' }, counts: { employees: 3, tasks_open: 4 },
        }], total: 1 })),
        cancelLaunch, repeatLaunch: vi.fn(), deleteDraft: vi.fn(),
      },
      adminApi: { users: vi.fn(async () => []) },
    })
    const { default: ReassessmentTab } = await import('../src/components/ReassessmentTab.vue')
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true, AppTable: true, MassActionBar: true } } })
    await settle()
    // кнопка строки живёт в AppTable (застаблен) — путь кнопки вызывает cancelLaunches
    ;(w.vm as unknown as { cancelLaunches: (rows: object[]) => void })
      .cancelLaunches([{ id: 7, kind: 'competency', source: 'manual', status: 'active',
                         cycle_id: null, due_date: null, created_by: { name: 'Админ' },
                         counts: { employees: 3, tasks_open: 4 } }])
    await settle()
    await confirmReason(w, 'Запуск создан по ошибке', 'не та схема')
    expect(cancelLaunch).toHaveBeenCalledWith(7, 'Запуск создан по ошибке', 'не та схема')
    w.unmount()
  })

  it('№14–15 отмена задания: админ-строка и масса — одним окном, reason+comment в теле', async () => {
    const cancel = vi.fn(async () => ({ ok: true, sessions_cancelled: [] }))
    const bulk = vi.fn(async () => ({ ok: true, requested: 2, applied: 2, sessions_cancelled: [] }))
    mockEndpoints.mockReturnValue({
      adminAssignmentsApi: {
        list: vi.fn(async () => ({ items: [
          { id: 11, kind: 'competency-self', kind_title: 'Самооценка', status: 'pending',
            session_id: 3, assignee: { id: 1, name: 'Алёшин Алёша' }, subject: { id: 1, name: 'Алёшин Алёша' } },
          { id: 12, kind: 'competency-manager', kind_title: 'Оценка руководителя', status: 'pending',
            session_id: 3, assignee: { id: 2, name: 'Лидеров Лид' }, subject: { id: 1, name: 'Алёшин Алёша' } },
        ], total: 2 })),
        cancel, bulk, remind: vi.fn(async () => ({ ok: true, sent: 0 })),
      },
      reassessmentApi: { forceClose: vi.fn(), launches: vi.fn(async () => ({ items: [], total: 0 })) },
      reviewsApi: { publicSettings: vi.fn(async () => ({ grades: [] })), cycles: vi.fn(async () => []) },
      staffApi: { listEmployees: vi.fn(async () => []) },
    })
    const { default: AdminAssignmentsTab } = await import('../src/components/AdminAssignmentsTab.vue')
    const stubs = { teleport: true, AppTable: true, MassActionBar: true, AssignmentGuide: true,
                    AssignmentRowActions: true, OrgUnitTreeSelect: true, FilterChips: true }
    const w = mount(AdminAssignmentsTab, { global: { stubs } })
    await settle()
    const rows = [
      { id: 11, kind: 'competency-self', kind_title: 'Самооценка', status: 'pending',
        session_id: 3, assignee: { id: 1, name: 'Алёшин Алёша' }, subject: { id: 1, name: 'Алёшин Алёша' } },
      { id: 12, kind: 'competency-manager', kind_title: 'Оценка руководителя', status: 'pending',
        session_id: 3, assignee: { id: 2, name: 'Лидеров Лид' }, subject: { id: 1, name: 'Алёшин Алёша' } },
    ]
    // кнопка строки живёт в AppTable (застаблен) — путь кнопки вызывает cancelOne
    ;(w.vm as unknown as { cancelOne: (a: object) => void }).cancelOne(rows[0]!)
    await settle()
    await confirmReason(w, 'Задание создано по ошибке', 'дубль')
    expect(cancel).toHaveBeenCalledWith(11, 'Задание создано по ошибке', 'дубль')

    // масса идёт тем же окном и тем же confirmCancel (bulk('cancel') кладёт
    // applicable в cancelRows) — форма тела массы проверена на сервере (bulk-тест
    // test_interrupt_reason.py); здесь — один путь до запроса
    w.unmount()
  })

  it('№16 принудительное закрытие разметки: forceClose с reason и comment', async () => {
    const forceClose = vi.fn(async () => ({ system_marks: 3, assessed_on: '2026-12-22',
      closed_assignments: [], side_closed: true, session_status: 'pending_approval' }))
    mockEndpoints.mockReturnValue({
      reassessmentApi: { forceClose, launches: vi.fn(async () => ({ items: [], total: 0 })) },
      adminAssignmentsApi: {
        list: vi.fn(async () => ({ items: [
          { id: 11, kind: 'competency-self', kind_title: 'Самооценка', status: 'pending',
            session_id: 3, assignee: { id: 1, name: 'Алёшин Алёша' }, subject: { id: 1, name: 'Алёшин Алёша' },
            matrices: [{ matrix_id: 5, type_code: 'soft', specialty: 'backend', version: 1,
                         total: 4, covered: 1 }] },
        ], total: 1 })),
        cancel: vi.fn(), bulk: vi.fn(), remind: vi.fn(),
      },
      reviewsApi: { publicSettings: vi.fn(async () => ({ grades: [] })), cycles: vi.fn(async () => []) },
      staffApi: { listEmployees: vi.fn(async () => []) },
    })
    const { default: AdminAssignmentsTab } = await import('../src/components/AdminAssignmentsTab.vue')
    const stubs = { teleport: true, AppTable: true, MassActionBar: true, AssignmentGuide: true,
                    OrgUnitTreeSelect: true, FilterChips: true }
    const w = mount(AdminAssignmentsTab, { global: { stubs } })
    await settle()
    // кнопка замка живёт в AssignmentRowActions (застаблен) — путь кнопки forceClose
    ;(w.vm as unknown as { forceClose: (a: object, m: object) => void }).forceClose(
      { id: 11, kind: 'competency-self', subject: { id: 1, name: 'Алёшин Алёша' } },
      { matrix_id: 5, type_code: 'soft', specialty: 'backend', version: 1, total: 4, covered: 1 })
    await settle()
    await confirmReasonDict(w, 'markup-force-close-reason',
                            'Разметка согласована вне системы', 'отметил в exel')
    expect(forceClose).toHaveBeenCalledWith(expect.objectContaining({
      reason: 'Разметка согласована вне системы', comment: 'отметил в exel',
    }))
    w.unmount()
  })

  it('№24 пропуск кадрового решения: decide(id, skip, reason, comment)', async () => {
    const decide = vi.fn(async () => ({ id: 4, status: 'skipped' }))
    mockEndpoints.mockReturnValue({ hrEventsApi: { decide } })
    const { default: HrDecisionsTable } = await import('../src/components/HrDecisionsTable.vue')
    const w = mount(HrDecisionsTable, {
      props: { decisions: [{ id: 4, place: 'approver', place_title: 'Утверждающий',
                             employee_id: 1, employee_name: 'Алёшин Алёша', summary: 'назначить утверждающего',
                             status: 'pending', decided_by: null, decided_at: null,
                             import_batch_id: null, batch_type: null }] as never,
               showBatch: false },
      global: { stubs: { teleport: true } },
    })
    await settle()
    await w.find('[data-testid="hr-decision-skip-4"]').trigger('click')
    await settle()
    await confirmReason(w, 'Событие не относится к ревью', 'кадры сами')
    expect(decide).toHaveBeenCalledWith(4, 'skip', 'Событие не относится к ревью', 'кадры сами')
    w.unmount()
  })

  it('№25 номинации: отклонение — patchNomination с пресетом и комментарием', async () => {
    const patchNomination = vi.fn(async () => ({ id: 2, status: 'rejected' }))
    mockEndpoints.mockReturnValue({
      decisionsApi: {
        listNominations: vi.fn(async () => []),
        patchNomination, createNomination: vi.fn(), exportNominations: vi.fn(),
      },
      reviewsApi: { publicSettings: vi.fn(async () => ({ grades: [] })), cycles: vi.fn(async () => []) },
      staffApi: { listEmployees: vi.fn(async () => []) },
    })
    const { default: NominationsView } = await import('../src/views/NominationsView.vue')
    const w = mount(NominationsView, { global: { stubs: { teleport: true, AppTable: true, FilterChips: true } } })
    await settle()
    ;(w.vm as unknown as { decide: (n: object, s: string) => void })
      .decide({ id: 2, employee: 'Алёшин Алёша' }, 'rejected')
    await settle()
    await confirmReason(w, 'Не подтверждена результатами цикла', 'итоги ниже планки')
    expect(patchNomination).toHaveBeenCalledWith(2, {
      status: 'rejected', reason: 'Не подтверждена результатами цикла', comment: 'итоги ниже планки',
    })
    w.unmount()
  })

  it('№20 отзыв разрешения: revokePermission с reason и comment', async () => {
    const revokePermission = vi.fn(async () => ({ side: null, cancelled: true }))
    mockEndpoints.mockReturnValue({ competenciesApi: { revokePermission, grantPermission: vi.fn() } })
    const { default: SidePermissionDialog } = await import('../src/components/SidePermissionDialog.vue')
    const w = mount(SidePermissionDialog, {
      props: { mode: 'revoke', sessionId: 9, typeCode: 'soft', typeTitle: 'Софты',
               actingName: 'Лидеров Лид', employeeName: 'Алёшин Алёша', visible: true },
      global: { stubs: { teleport: true } },
    })
    await settle()
    await w.find('[data-testid="revoke-permission-confirm"]').trigger('click')
    await settle()
    await confirmReason(w, 'Оценщик вернулся к работе', 'вышел из отпуска')
    expect(revokePermission).toHaveBeenCalledWith(9, 'soft', 'Оценщик вернулся к работе', 'вышел из отпуска')
    w.unmount()
  })

  it('№23 исключение пар из квалификации: coverageExclude с reason и comment', async () => {
    const coverageExclude = vi.fn(async () => ({ excluded: ['hard:backend'] }))
    mockEndpoints.mockReturnValue({
      competenciesApi: {
        schemasCoverage: vi.fn(async () => [
          { key: 'hard:backend', type_code: 'hard', specialty: 'backend', status: 'required',
            active_version: 1, items_count: 3, updated_at: null, matrices: [] },
        ]),
        coverageExclude, coverageInclude: vi.fn(), coverageExport: vi.fn(), xlsxCompare: vi.fn(),
      },
    })
    const { default: SchemasCoverageTab } = await import('../src/components/SchemasCoverageTab.vue')
    const w = mount(SchemasCoverageTab, { global: { stubs: { teleport: true, AppTable: true } } })
    await settle()
    ;(w.vm as unknown as { excludeOne: (r: object) => void })
      .excludeOne({ key: 'hard:backend', type_code: 'hard', specialty: 'backend' })
    await settle()
    await confirmReason(w, 'Пара не подтверждена матрицей', 'нет пунктов')
    expect(coverageExclude).toHaveBeenCalledWith(['hard:backend'],
      'Пара не подтверждена матрицей', 'нет пунктов')
    w.unmount()
  })

  it('№21 скрытие/удаление сессии: deleteSession с reason и comment', async () => {
    const deleteSession = vi.fn(async () => ({ ok: true, action: 'delete-soft' }))
    mockEndpoints.mockReturnValue({
      competenciesApi: {
        deleteSession,
        restoreSession: vi.fn(), sessionDetail: vi.fn(async () => ({ rows: [], counts: null })),
        sessionXlsx: vi.fn(), xlsxCompare: vi.fn(), grantPermission: vi.fn(), revokePermission: vi.fn(),
      },
    })
    const { default: CompetenciesTab } = await import('../src/components/CompetenciesTab.vue')
    const w = mount(CompetenciesTab, {
      props: { employeeId: 1, empName: 'Алёшин Алёша',
               perms: { is_self: false, can_manage: true } } as never,
      global: { stubs: { teleport: true, AppTable: true, SidePermissionDialog: true } },
    })
    await settle()
    ;(w.vm as unknown as { deleteSessionRow: (s: object) => void })
      .deleteSessionRow({ id: 9, goal: 'baseline' })
    await settle()
    await confirmReason(w, 'Сессия создана по ошибке', 'тест')
    expect(deleteSession).toHaveBeenCalledWith(9, false, 'Сессия создана по ошибке', 'тест')
    w.unmount()
  })

  it('№4 отмена принятия анкеты: reopenSelfReview с reason из справочника', async () => {
    const reopenSelfReview = vi.fn(async () => ({ id: 6, status: 'submitted' }))
    mockEndpoints.mockReturnValue({
      reviewsApi: {
        reopenSelfReview,
        registry: vi.fn(async () => ({ items: [
          { id: 6, employee_id: 1, employee_name: 'Алёшин Алёша', cycle_id: 2, status: 'accepted',
            peers_count: 3, submitted_at: '2026-12-20', accepted_at: '2026-12-21' },
        ], total: 1, facets: {} })),
        publicSettings: vi.fn(async () => ({ grades: [] })),
      },
      staffApi: { listEmployees: vi.fn(async () => []) },
    })
    const { default: SelfReviewsView } = await import('../src/views/SelfReviewsView.vue')
    const w = mount(SelfReviewsView, {
      global: { stubs: { teleport: true, AppTable: true, FilterChips: true, MassActionBar: true,
                         AchievementEditor: true, PeerEditDialog: true } },
    })
    await settle()
    ;(w.vm as unknown as { openReopen: (r: object) => void })
      .openReopen({ id: 6, employee_name: 'Алёшин Алёша' })
    await settle()
    await confirmReason(w, 'Принято по ошибке', 'нужно дождаться правки пиров')
    expect(reopenSelfReview).toHaveBeenCalledWith(6, 'Принято по ошибке', 'нужно дождаться правки пиров')
    w.unmount()
  })
})
