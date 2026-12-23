import { SESSION_GOALS } from './goals'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import { ASSESSOR_PERMISSION_RULE as RULE } from '../src/domain/assessorPermission'
import { reconfirmationTip } from '../src/domain/reconfirmation'

// change competency-assessor-exception: решение по стороне под угрозой («Оставить
// на этой сессии» / «Заменить»), метка и отмена разрешения, плашка в разметке,
// диплинк подсветки, метка в хабе, блок в реестре версии и памятки (info-иконки).
// Мокается только API-слой: действия — по уходящим запросам с точными аргументами.

/** вердикт бэка «кто вправе подтвердить сторону» для зрителя в тесте */
let verdict = { self: false, soft: true, hard: false }
/** допполя manager-сторон payload сессии (awaiting_decision/permission/responsibles) */
let softExtra: Record<string, unknown> = {}
let hardExtra: Record<string, unknown> = {}
/** допполя уровня сессии (needs_replacement_types и т.п.) */
let sessionExtra: Record<string, unknown> = {}
/** задания хаба (assignmentsApi.mine) */
let mineRows: unknown[] = []
/** ответ готовности версии реестра (schemaReadiness) */
let readinessData: Record<string, unknown> = { checks: {}, ready: true, types: ['soft'],
  assessors: {}, unfinished_assignments: 0 }
const toastAdd = vi.fn()

const sessionPayload = () => ({
  id: 3, goal: 'baseline', status: 'open', deadline: '2026-12-01',
  matrix_ids: [9], items_count: 2, self_marks: 1, manager_marks: 1, closed_at: null,
  ...sessionExtra,
  sides: [
    { role: 'self', type_code: null, status: 'draft', can_confirm: verdict.self },
    { role: 'manager', type_code: 'soft', status: 'draft', can_confirm: verdict.soft, ...softExtra },
    { role: 'manager', type_code: 'hard', status: 'draft', can_confirm: verdict.hard, ...hardExtra },
  ],
  approver_user_id: null, approver: null, comments: [],
  completeness: {
    self: { covered: 1, total: 2, stages: [] },
    manager: {
      soft: { covered: 0, total: 1, stages: [{ type_code: 'soft', covered: 0, total: 1,
        done: [], missing: ['S-пункт'] }] },
      hard: { covered: 0, total: 1, stages: [{ type_code: 'hard', covered: 0, total: 1,
        done: [], missing: ['H-пункт'] }] },
    },
  },
  participants: null,
  status_history: [],
})

const radarResult = () => ({
  axis: ['Пункт A'], self: [3], manager: [4], norm: 5, gaps: [],
  matrices: [{ id: 9, type_code: 'soft', specialty: 'backend', version: 2 }],
  versions: [{ matrix_id: 9, version: 2, status: 'active', specialty: 'backend',
    latest_mark_date: '2026-10-01' }],
  summary: null,
})

vi.mock('../src/api/endpoints', () => ({
  dictionariesApi: { items: vi.fn(async () => []) },
  competenciesApi: {
    sessionGoals: vi.fn(async () => SESSION_GOALS),
    types: vi.fn(async () => [
      { code: 'hard', title: 'Харды', order_no: 1 },
      { code: 'soft', title: 'Софты', order_no: 2 },
    ]),
    radar: vi.fn(async () => radarResult()),
    matrix: vi.fn(async () => [
      { type_code: 'soft', specialty: 'backend', item_id: 1, item: 'Пункт A', category: '',
        descriptions: {}, self: null, manager: null },
    ]),
    sessions: vi.fn(async () => []),
    assessmentSessions: vi.fn(async () => [sessionPayload()]),
    sessionDetail: vi.fn(async () => ({ rows: [
      { item_id: 1, item: 'Пункт A', category: '', self_level: null, manager_level: null, norm: 5 },
    ] })),
    createMark: vi.fn(async () => ({ ok: true })),
    deleteSession: vi.fn(async () => ({ ok: true })),
    approveSession: vi.fn(async () => ({ id: 3, status: 'approved' })),
    returnSessionSide: vi.fn(async () => ({ id: 3, status: 'open' })),
    confirmSessionSide: vi.fn(async () => ({ id: 3, status: 'open' })),
    saveSideComment: vi.fn(async () => ({ id: 3 })),
    launchInfo: vi.fn(async () => ({ block: null, default_user_id: 9, candidates: [
      { user_id: 9, full_name: 'Самородский Иван', reason: 'ваш вышестоящий руководитель' }] })),
    approvalQueue: vi.fn(async () => []),
    reviewQueue: vi.fn(async () => []),
    sessionXlsx: vi.fn(async () => new Blob()),
    xlsxCompare: vi.fn(async () => new Blob()),
    // change competency-assessor-exception: дать и отменить разрешение стороны
    grantPermission: vi.fn(async () => ({ side: null, created: true })),
    revokePermission: vi.fn(async () => ({ side: null, cancelled: true })),
    schemas: vi.fn(async () => ({
      groups: [{
        type_code: 'hard', specialty: 'backend', has_draft: false,
        versions: [
          { id: 12, version: 2, status: 'active', items_count: 2,
            created_at: '2026-10-01T10:00:00', assessors: [] },
        ],
      }],
    })),
    schemaReadiness: vi.fn(async () => readinessData),
  },
  assignmentsApi: {
    mine: vi.fn(async () => mineRows),
    subordinates: vi.fn(async () => []),
    detail: vi.fn(async () => ({ id: 5, achievements: [], self_submitted: true })),
    cancel: vi.fn(async () => ({ ok: true })),
  },
  reviewsApi: { submitPeerReview: vi.fn(async () => ({ ok: true })) },
  reassessmentApi: { launches: vi.fn(async () => ({ items: [], counts: { open: 0, closed: 0 } })), forceClose: vi.fn(), preview: vi.fn() },
  staffApi: { listEmployees: vi.fn(async () => []), card: vi.fn(async () => ({})) },
  adminSessionsApi: {
    // состав стороны для модалки ответственных (вход «Заменить…» из блока решения)
    responsibles: vi.fn(async () => ({ sides: [
      { type_code: 'soft', status: 'draft',
        responsibles: [
          { employee_id: 7, full_name: 'Гриценко Ольга', is_active: true, can_assess: false },
          { employee_id: 12, full_name: 'Смирнов Сергей', is_active: true, can_assess: true }],
        acting_employee_id: 7, at_risk: true }],
    })),
    setResponsible: vi.fn(async () => ({ side: null, cancelled: [], created: null })),
  },
  trackAction: vi.fn(),
}))

const push = vi.fn()
const routerReplace = vi.fn(async () => undefined)
/** query маршрута — переключается тестами deep link */
let routeQuery: Record<string, string> = {}
let routeParams: Record<string, string> = { id: '5' }
vi.mock('vue-router', () => ({
  useRouter: () => ({ push, replace: routerReplace, resolve: vi.fn(() => ({ href: '#' })) }),
  useRoute: () => ({ path: '/staff/5/comp', params: routeParams, get query() { return routeQuery } }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask: vi.fn(async () => 'ok') }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

/** захват значений v-tooltip: тесты проверяют, что памятка несёт текст правила */
const tips = new Map<Element, unknown>()
const tooltip = {
  mounted(el: Element, binding: { value: unknown }) { tips.set(el, binding.value) },
  updated(el: Element, binding: { value: unknown }) { tips.set(el, binding.value) },
}

/** настоящий RouterLink не живёт без роутера; ссылкам важен атрибут to */
const RouterLinkStub = { template: '<a :href="to"><slot /></a>', props: ['to'] }

import CompetenciesTab from '../src/components/CompetenciesTab.vue'
import AssessmentsView from '../src/views/AssessmentsView.vue'
import CompetencyMatrixCard from '../src/components/CompetencyMatrixCard.vue'
import SessionResponsiblesDialog from '../src/components/SessionResponsiblesDialog.vue'
import SidePermissionDialog from '../src/components/SidePermissionDialog.vue'
import { competenciesApi, adminSessionsApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'

async function settle(ms = 30) {
  await new Promise((r) => setTimeout(r, ms))
}

function setAuth(perms: string[], role = 'admin') {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = {
    id: 1, email: 'a@x.ru', full_name: 'Админов А.А.', role, roles: [role],
    permissions: perms, has_subordinates: true, employee_id: 1,
  } as never
  return auth
}

const q = (w: ReturnType<typeof mount>, t: string) => w.find(`[data-testid="${t}"]`)
const ruleTip = (v: unknown) => expect((v as { value?: string } | undefined)?.value).toBe(RULE)

const grades = [{ label: 'Старший 1', value: 'Старший 1' }]

/** карточка компетенций сотрудника с открытой сессией, вкладка soft */
async function mountTab(opts: { perms?: Record<string, boolean>; permsFor?: string[]
  role?: string; query?: Record<string, string> } = {}) {
  routeQuery = opts.query || {}
  setAuth(opts.permsFor ?? ['ROLE_U_COMPETENCY_MATRIX'], opts.role ?? 'admin')
  const w = mount(CompetenciesTab, {
    props: { employeeId: 5, perms: opts.perms || { edit_marks: true, is_self: false },
             gradeOptions: grades, grade: 'Старший 1', empName: 'Дзюба Владимир' },
    global: { stubs: { teleport: true, RouterLink: RouterLinkStub },
              directives: { tooltip } },
  })
  await settle()
  await w.findAll('button').find((b) => b.text() === 'Софты')!.trigger('click')
  await settle()
  return w
}

/** сторона soft ждёт решения: действующий без права роли, разрешения нет */
const awaitingSoft = () => {
  softExtra = { awaiting_decision: true, acting_name: 'Гриценко Ольга', at_risk: true,
    responsibles: [
      { employee_id: 7, full_name: 'Гриценко Ольга', is_active: true, can_assess: false }],
    acting_employee_id: 7 }
}

describe('CompetenciesTab: блок решения по стороне под угрозой (3.1–3.3)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    verdict = { self: false, soft: true, hard: false }
    softExtra = {}
    hardExtra = {}
    sessionExtra = {}
    mineRows = []
    routeQuery = {}
  })

  it('показан держателю ROLE_U_COMPETENCY_MATRIX по стороне с awaiting_decision; «Заменить…» внутри — только админу', async () => {
    awaitingSoft()
    // держатель права матриц — не админ (роль CTO): решение доступно, замена входом из блока — нет
    const w = await mountTab({ permsFor: ['ROLE_U_COMPETENCY_MATRIX'], role: 'cto' })
    expect(q(w, 'decision-block').exists()).toBe(true)
    const row = q(w, 'decision-row-soft')
    expect(row.text()).toContain('Оценка «Софты»')
    expect(row.text()).toContain('исполнитель Гриценко Ольга остался без права роли')
    expect(row.text()).toContain('Оставить его на этой сессии или заменить?')
    expect(q(w, 'keep-on-session-btn-soft').exists()).toBe(true)
    expect(q(w, 'replace-responsible-btn-soft').exists()).toBe(false)
    // у стороны без awaiting решения не предлагается
    expect(q(w, 'decision-row-hard').exists()).toBe(false)
    expect(q(w, 'keep-on-session-btn-hard').exists()).toBe(false)
  })

  it('не показан без права матрицы и без awaiting-сторон; головная «Заменить…» скрыта, пока решение ждут', async () => {
    awaitingSoft()
    sessionExtra = { needs_replacement_types: ['soft'] }  // сторона под угрозой — как от бэка
    setAuth([], 'admin')
    const noRight = await mountTab({ permsFor: [], role: 'line-manager' })
    expect(q(noRight, 'decision-block').exists()).toBe(false)
    expect(q(noRight, 'keep-on-session-btn-soft').exists()).toBe(false)

    const w = await mountTab()
    expect(q(w, 'decision-block').exists()).toBe(true)
    expect(q(w, 'replace-responsible-btn-soft').exists()).toBe(true)
    // тег угрозы называет решение, а не замену: сторону можно и оставить
    expect(q(w, 'session-at-risk').text()).toContain('под угрозой срыва: нужно решение — Софты')
    // две «Заменить…» не показываются вместе: головная скрыта, пока есть ждущие решения
    expect(q(w, 'replace-responsible-btn').exists()).toBe(false)

    // деактивированный без awaiting (замена через реестр): блока нет, головная на месте
    sessionExtra = { needs_replacement_types: ['soft'] }
    softExtra = { responsibles: [
      { employee_id: 8, full_name: 'Ковалёв Тимур', is_active: false, can_assess: false }],
      acting_employee_id: 8, at_risk: true }
    const w2 = await mountTab()
    expect(q(w2, 'decision-block').exists()).toBe(false)
    expect(q(w2, 'replace-responsible-btn').exists()).toBe(true)
    expect(q(w2, 'session-at-risk').text()).toContain('под угрозой срыва: замените ответственного — Софты')
  })

  it('«Оставить на этой сессии…»: модалка с объектом действия; без причины кнопка закрыта; с причиной — точный запрос', async () => {
    awaitingSoft()
    const w = await mountTab()
    await q(w, 'keep-on-session-btn-soft').trigger('click')
    await settle()
    const dlg = q(w, 'side-permission-dialog')
    expect(dlg.exists()).toBe(true)
    expect(dlg.text()).toContain('Сотрудник: Дзюба Владимир')
    expect(dlg.text()).toContain('Сессия #3')
    expect(dlg.text()).toContain('Сторона: Софты')
    expect(dlg.text()).toContain('Исполнитель: Гриценко Ольга')
    expect(dlg.text()).toContain('до закрытия сессии')
    expect(dlg.text()).toContain('аудит')
    expect(q(w, 'keep-assessor-confirm').attributes('disabled')).toBeDefined()
    await q(w, 'keep-assessor-reason').setValue('право роли вернут только в понедельник   ')
    expect(q(w, 'keep-assessor-confirm').attributes('disabled')).toBeUndefined()
    await q(w, 'keep-assessor-confirm').trigger('click')
    await settle()
    // причина уходит после trim, сторона и сессия — точными аргументами
    expect(competenciesApi.grantPermission).toHaveBeenCalledTimes(1)
    expect(competenciesApi.grantPermission).toHaveBeenCalledWith(3, 'soft',
      'право роли вернут только в понедельник')
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      severity: 'success', summary: 'Исполнитель оставлен на этой сессии' }))
    // модалка закрылась, карточке сказано перечитаться
    expect(w.findComponent(SidePermissionDialog).emitted('decided')).toBeTruthy()
    expect(q(w, 'side-permission-dialog').exists()).toBe(false)
  })

  it('«Заменить…» из блока решения открывает модалку ответственных сессии', async () => {
    awaitingSoft()
    const w = await mountTab()
    await q(w, 'replace-responsible-btn-soft').trigger('click')
    await settle()
    expect(adminSessionsApi.responsibles).toHaveBeenCalledWith(3)
    expect(q(w, 'responsibles-dialog').exists()).toBe(true)
    expect(q(w, 'responsible-side-soft').text()).toContain('Гриценко Ольга')
  })

  it('диплинк уведомления ?decision=soft: строка решения подсвечена, вкладка типа предвыбрана', async () => {
    awaitingSoft()
    const w = await mountTab({ query: { decision: 'soft' } })
    expect(q(w, 'decision-row-soft').classes()).toContain('decision-highlight')
    // ждёт решения только soft: строки hard нет — подсвечивать нечего
    expect(q(w, 'decision-row-hard').exists()).toBe(false)
    // предвыбор: вкладка уже soft — активна без клика
    expect(q(w, 'manager-group-soft').exists()).toBe(true)
  })

  it('сторона на повторном подтверждении — метка, в подсказке кто/когда/почему словами и датами; у стороны без записи метки нет', async () => {
    // change competency-assessor-reconfirmation + приказ 22.12 (order:15–20):
    // «исключён из оценки» без дат и актора читалось как текущее состояние и
    // противоречило «действующий» рядом — подсказка говорит прошедшим с датой
    softExtra = { status: 'draft',
      reconfirmation: { employee_id: 7, employee_name: 'Гриценко Ольга',
        at: '2026-12-18T10:00:00', by_user_id: 1, by_name: 'Админов А.А.',
        reason_text: 'ответственный снят с реестра версии схемы' } }
    const w = await mountTab()
    const label = w.find('[data-testid="manager-reconfirmation-soft"]')
    expect(label.exists()).toBe(true)
    expect(label.text()).toBe('требует повторного подтверждения')
    // перехват v-tooltip хранит значение напрямую (helpers сверху файла)
    const tip = String((tips.get(label.element) as { value: string }).value)
    // строками «метка: значение», блоки — через пустую строку (заказчик 23.12: «все
    // это слитно и непонятно от кого чего… желательно даже через одну строку»)
    expect(tip.split('\n')).toEqual([
      'Требует повторного подтверждения',
      '',
      'Кто: Гриценко Ольга — подтверждение этой стороны снято',
      expect.stringMatching(/^Когда и кем: .*18\.12\.2026.* · Админов А\.А\.$/),
      'Причина: ответственный снят с реестра версии схемы',
      '',
      'Оценки сохранены — сторону нужно подтвердить заново',
    ])
    expect(w.find('[data-testid="manager-returned-soft"]').exists()).toBe(false)
    expect(w.find('[data-testid="manager-confirmed-soft"]').exists()).toBe(false)
    expect(w.find('[data-testid="manager-reconfirmation-hard"]').exists()).toBe(false)
  })
})

describe('CompetenciesTab: метка разрешения и отмена (3.4)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    verdict = { self: false, soft: true, hard: false }
    softExtra = {}
    hardExtra = {}
    sessionExtra = {}
    mineRows = []
    routeQuery = {}
  })

  const permittedSoft = () => {
    softExtra = { permission: { employee_id: 7, granted_by_user_id: 1,
      granted_by_name: 'Гриценко Ольга', granted_at: '2026-12-18T10:00:00' },
      responsibles: [
        { employee_id: 7, full_name: 'Гриценко Ольга', is_active: true, can_assess: false }],
      acting_employee_id: 7, at_risk: false }
  }

  it('метка «без права роли — на эту сессию» с именем и датой; «нет права разметки» не дублируется', async () => {
    permittedSoft()
    const w = await mountTab()
    const mark = q(w, 'permission-mark-soft')
    expect(mark.exists()).toBe(true)
    expect(mark.text()).toContain('без права роли — на эту сессию (Гриценко Ольга, 18.12.2026)')
    // у разрешённого действующего отдельная метка, а не общая «нет права разметки»
    expect(q(w, 'manager-group-soft').text()).not.toContain('нет права разметки')
    // метка приходит и не-админу (участникам сессии)
    const w2 = await mountTab({ permsFor: [], role: 'line-manager' })
    expect(q(w2, 'permission-mark-soft').exists()).toBe(true)
    // отменять может только держатель права матриц
    expect(q(w2, 'revoke-permission-btn-soft').exists()).toBe(false)
  })

  it('«Отменить разрешение…»: модалка отмены с последствиями; подтверждение шлёт revokePermission', async () => {
    permittedSoft()
    const w = await mountTab()
    await q(w, 'revoke-permission-btn-soft').trigger('click')
    await settle()
    const dlg = q(w, 'side-permission-dialog')
    expect(dlg.exists()).toBe(true)
    expect(dlg.text()).toContain('Отменить разрешение')
    expect(dlg.text()).toContain('Разрешение: Гриценко Ольга · 18.12.2026')
    expect(dlg.text()).toContain('под угрозой срыва')
    await q(w, 'revoke-permission-confirm').trigger('click')
    await settle()
    // причина — окном ReasonDialog поверх (Ф6): пресет справочника обязателен
    const reasonDlg = w.findComponent({ name: 'ReasonDialog' })
    expect(reasonDlg.exists()).toBe(true)
    await reasonDlg.vm.$emit('confirm', { reason: 'Оценщик вернулся к работе', comment: '' })
    await settle()
    expect(competenciesApi.revokePermission).toHaveBeenCalledTimes(1)
    expect(competenciesApi.revokePermission).toHaveBeenCalledWith(
      3, 'soft', 'Оценщик вернулся к работе', '')
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      severity: 'success', summary: 'Разрешение отменено — сторона ждёт решения' }))
    expect(w.findComponent(SidePermissionDialog).emitted('decided')).toBeTruthy()
  })
})

describe('CompetenciesTab: плашка в разметке и вердикт вместо роли (3.5, 3.6)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    verdict = { self: false, soft: true, hard: false }
    softExtra = {}
    hardExtra = {}
    sessionExtra = {}
    mineRows = []
    routeQuery = {}
  })

  it('исполнителю по разрешению (can_confirm=true, edit_marks=false): кнопки стороны есть, над формой плашка; у стороны без can_confirm кнопок нет', async () => {
    softExtra = { permission: { employee_id: 7, granted_by_user_id: 1,
      granted_by_name: 'Гриценко Ольга', granted_at: '2026-12-18T10:00:00' } }
    // право разметки снято с роли, вердикт бэка разрешает soft-сторону
    const w = await mountTab({ permsFor: [], role: 'cto',
      perms: { edit_marks: false, is_self: false } })
    expect(q(w, 'open-mark-form-btn').exists()).toBe(true)
    expect(q(w, 'confirm-side-btn').exists()).toBe(true)
    await q(w, 'open-mark-form-btn').trigger('click')
    await settle()
    const banner = q(w, 'permission-banner')
    expect(banner.exists()).toBe(true)
    expect(banner.text()).toContain('Право роли снято — вы работаете по разрешению '
      + 'администратора (Гриценко Ольга, 18.12.2026) и только на эту сессию.')
    expect(banner.text()).toContain('засчитываются как обычные')

    // hard-сторона без can_confirm: ни кнопок, ни плашки
    await w.findAll('button').find((b) => b.text() === 'Харды')!.trigger('click')
    await settle()
    expect(q(w, 'open-mark-form-btn').exists()).toBe(false)
    expect(q(w, 'confirm-side-btn').exists()).toBe(false)
    expect(q(w, 'permission-banner').exists()).toBe(false)
  })
})

describe('CompetenciesTab: памятки (4.1)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    verdict = { self: false, soft: true, hard: false }
    softExtra = {}
    hardExtra = {}
    sessionExtra = {}
    mineRows = []
    routeQuery = {}
  })

  it('info-иконка блока решения несёт полный текст правила', async () => {
    awaitingSoft()
    const w = await mountTab()
    const el = q(w, 'decision-info').element
    expect(tips.get(el)).toEqual({ value: RULE, class: 'tip-wide' })
  })

  it('info-иконки модалок дать и отменить разрешения несут текст правила', async () => {
    awaitingSoft()
    const w = await mountTab()
    await q(w, 'keep-on-session-btn-soft').trigger('click')
    await settle()
    ruleTip(tips.get(q(w, 'permission-rule-info').element))
    await w.setProps({} as never)
    // закрываем, открываем режим отмены
    softExtra = { permission: { employee_id: 7, granted_by_user_id: 1,
      granted_by_name: 'Гриценко Ольга', granted_at: '2026-12-18T10:00:00' } }
    const w2 = await mountTab()
    await q(w2, 'revoke-permission-btn-soft').trigger('click')
    await settle()
    ruleTip(tips.get(q(w2, 'permission-rule-info').element))
  })

  it('info-иконка в диалоге запуска несёт текст правила', async () => {
    // сессии нет — показывается запуск
    const sessionsMock = competenciesApi.assessmentSessions as ReturnType<typeof vi.fn>
    sessionsMock.mockResolvedValueOnce([])
    const w = await mountTab()
    expect(q(w, 'start-assessment-btn').exists()).toBe(true)
    await q(w, 'start-assessment-btn').trigger('click')
    await settle()
    expect(q(w, 'start-assessment-dialog').exists()).toBe(true)
    expect(q(w, 'launch-permission-info').text())
      .toContain('Исполнители обязаны иметь право роли на весь срок оценки')
    ruleTip(tips.get(w.find('[data-testid="launch-permission-info"] i').element))
  })
})

describe('SessionResponsiblesDialog: памятка в шапке (4.1)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('info-иконка несёт текст правила', async () => {
    const w = mount(SessionResponsiblesDialog, {
      props: { sessionId: 21, employeeName: 'Дзюба Владимир', editable: true },
      global: { stubs: { teleport: true }, directives: { tooltip } },
    })
    await w.setProps({ visible: true })
    await settle()
    const el = q(w, 'responsibles-permission-info').element
    expect(tips.get(el)).toEqual({ value: RULE, class: 'tip-wide' })
  })
})

describe('AssessmentsView: метка «по разрешению» у задания (3.5)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mineRows = []
    routeQuery = {}
  })

  const task = (id: number, subjectId: number, name: string, byPermission?: boolean) => ({
    id, kind: 'competency-manager', kind_title: 'Оценка компетенций подчинённого',
    status: 'notified', due_date: null, overdue: false, blocked_reason: null,
    assignee: { id: 1, name: 'Админов А.А.' },
    subject: { id: subjectId, name, grade: 'Старший 1', functional_group: 'backend',
               org_unit: 'Backend', position: 'Разработчик' },
    context: { matrix_kind: 'soft' }, created_at: '2026-12-01T10:00:00', done_at: null,
    launch_id: 7, progress: { matrices: [] }, ...(byPermission ? { by_permission: true } : {}),
  })

  it('заданию стороны на повторном подтверждении — метка, остальным нет (reconfirmation)', async () => {
    // change competency-assessor-reconfirmation: подтвердившего сторону исключили из
    // оценки — у задания метка, в подсказке — кого исключили и что оценки сохранены
    const rec = { employee_id: 7, employee_name: 'Гриценко Ольга', at: '2026-12-18T10:00:00',
      by_name: 'Админов А.А.', reason_text: 'ответственный снят с реестра версии схемы' }
    mineRows = [{ ...task(11, 6, 'Смирнов С.С.'), reconfirmation: rec }, task(12, 7, 'Кузнецов К.К.')]
    setAuth([], 'line-manager')
    const w = mount(AssessmentsView, {
      global: { stubs: { teleport: true, RouterLink: RouterLinkStub },
                directives: { tooltip } } })
    await settle()
    const marks = w.findAll('[data-testid="task-reconfirmation"]')
    expect(marks).toHaveLength(1)
    expect(marks[0]!.text()).toBe('повторное подтверждение')
    expect(marks[0]!.classes()).toContain('nowrap')
    // подсказка строки задания — та же, что у стороны сессии: кто, когда, кем и почему
    // строками (заказчик 23.12: «когда все это слитно, не очень понятно»; change
    // tooltip-lines, К18) — реестр несёт те же факты, что и сторона
    const tip = tips.get(marks[0]!.element) as { value: string }
    expect(tip.value).toBe(reconfirmationTip(rec))
    expect(tip.value.split('\n')).toEqual([
      'Требует повторного подтверждения',
      '',
      'Кто: Гриценко Ольга — подтверждение этой стороны снято',
      expect.stringMatching(/^Когда и кем: .*18\.12\.2026.* · Админов А\.А\.$/),
      'Причина: ответственный снят с реестра версии схемы',
      '',
      'Оценки сохранены — сторону нужно подтвердить заново',
    ])
    expect(marks[0]!.element.closest('tr')!.textContent).toContain('Смирнов С.С.')
  })

  it('заданию с by_permission — метка, остальным нет', async () => {
    mineRows = [task(11, 6, 'Смирнов С.С.', true), task(12, 7, 'Кузнецов К.К.')]
    setAuth([], 'line-manager')
    const w = mount(AssessmentsView, {
      global: { stubs: { teleport: true, RouterLink: RouterLinkStub },
                directives: { tooltip } } })
    await settle()
    const marks = w.findAll('[data-testid="task-by-permission"]')
    expect(marks).toHaveLength(1)
    // тег короткий и одной строкой — «по разрешению администратора» — в подсказке
    expect(marks[0]!.text()).toBe('по разрешению')
    expect(marks[0]!.classes()).toContain('nowrap')
    const row = marks[0]!.element.closest('tr')!
    expect(row.textContent).toContain('Смирнов С.С.')
    expect(row.textContent).not.toContain('Кузнецов')
  })
})

describe('CompetencyMatrixCard: реестр версии — сессии, ждущие решения (3.7)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    readinessData = { checks: {}, ready: true, types: ['soft'], assessors: {},
      unfinished_assignments: 0 }
  })

  async function openRegistry() {
    setAuth(['ROLE_U_COMPETENCY_MATRIX'])
    const w = mount(CompetencyMatrixCard, {
      props: { matrixId: 12 },
      global: { stubs: { teleport: true, RadarChart: true, RouterLink: RouterLinkStub },
                directives: { tooltip } },
    })
    await settle()
    await w.find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    return w
  }

  it('info-иконка реестра несёт текст правила', async () => {
    const w = await openRegistry()
    ruleTip(tips.get(q(w, 'registry-permission-info').element))
  })

  it('счётчик и до пяти ссылок с decision-диплинком; 7 ожиданий → 5 ссылок + «ещё 2» в «Сотрудники»', async () => {
    const awaiting = Array.from({ length: 7 }, (_, i) => ({
      session_id: 100 + i, employee_id: 50 + i, employee_name: `Сотрудник ${i + 1}` }))
    readinessData = { checks: {}, ready: true, types: ['soft'],
      assessors: { soft: [{ employee_id: 7, name: 'Гриценко Ольга', email: 'g@x.ru',
        active: true, needs_replacement: false, removable: true, stuck_sessions: 0,
        awaiting_decision: awaiting }] },
      unfinished_assignments: 0 }
    const w = await openRegistry()
    const block = q(w, 'assessor-awaiting-7')
    expect(block.exists()).toBe(true)
    expect(block.text()).toContain('Сессий ждут решения: 7')
    const links = block.findAll('a')
    expect(links).toHaveLength(6)
    for (let i = 0; i < 5; i++) {
      // заглушка RouterLink рендерит адрес в href
      expect(links[i]!.attributes('href')).toBe(`/staff/${50 + i}/comp?decision=soft`)
      expect(links[i]!.text()).toBe(`Сотрудник ${i + 1}`)
    }
    // полный список — «Сотрудники» ровно по этим сотрудникам (?ids=…)
    expect(links[5]!.attributes('href')).toBe('/staff?ids=50,51,52,53,54,55,56')
    expect(links[5]!.text()).toBe('ещё 2 в «Сотрудники»')
  })

  it('без ожидающих решения блока нет', async () => {
    const w = await openRegistry()
    expect(w.find('[data-testid^="assessor-awaiting-"]').exists()).toBe(false)
  })
})
