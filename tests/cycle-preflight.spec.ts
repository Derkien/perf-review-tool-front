import { SESSION_GOALS } from './goals'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

// Приказ 21.12: старт сбора ачивок (preflight) — на карточке цикла
// (/admin/cycle-launch/:id, вкладка «Управление»), до-джойн остался на дашборде.
// Мокается только API-слой: клики проверяются по уходящим запросам с аргументами.
const preflight = {
  cycle_id: 3, freshness_days: 30,
  rows: [
    { employee_id: 1, name: 'Дзюба Владимир', grade: 'Основной 1', suggested: 'adopt',
      // открытая сессия: включить в цикл / оповестить / не включать — зачесть и
      // запустить нельзя (order:35)
      allowed_decisions: [
        { decision: 'adopt', effect: 'Включить в цикл — открытая сессия #9 станет сессией цикла' },
        { decision: 'notify', effect: 'Оповестить — напоминание завершить сессию #9' },
        { decision: 'exclude', effect: 'Не включать — Дзюба не входит в состав цикла' },
        { decision: 'force_close', effect: 'Закрыть хвост — сессия #9 закрывается по норме грейда, в цикле запустится новая' }],
      blocked_decisions: [
        { decision: 'accept', reason: 'зачесть нечего — нет завершённого результата' },
        { decision: 'run', reason: 'сначала закройте открытую сессию («Закрыть хвост») или включите её в цикл' }],
      open_sessions: [{ session_id: 9, goal: 'baseline', deadline: '2026-12-18',
                        age_days: 5, urgent: true,
                        stale_versions: [{ matrix_id: 9, type_code: 'soft', role: 'line-manager',
                                           version: 1, status: 'deprecated' }] }],
      fresh_sessions: [], duplicate_assignment_ids: [11], duplicates_outside_cycle: 1 },
    { employee_id: 2, name: 'Бэкендов Борис', grade: 'Старший 1', suggested: 'accept',
      allowed_decisions: [
        { decision: 'accept', effect: 'Зачесть — результат сессии от 2026-11-10 станет результатом цикла' },
        { decision: 'run', effect: 'Запустить — новая сессия ассесмента в цикле' },
        { decision: 'exclude', effect: 'Не включать — Бэкендов не входит в состав цикла' }],
      blocked_decisions: [
        { decision: 'notify', reason: 'нет открытой сессии — напоминать не о чем' }],
      open_sessions: [], fresh_sessions: [{ session_id: 5, goal: 'regular', status: 'approved',
                                            closed_at: '2026-11-10',
                                            sides: { self: { covered: 4, total: 4, complete: true },
                                                     manager: { covered: 4, total: 4, complete: true } } }],
      duplicate_assignment_ids: [], duplicates_outside_cycle: 0 },
    { employee_id: 3, name: 'Маслов Егор', grade: 'Младший', suggested: 'run',
      allowed_decisions: [
        { decision: 'run', effect: 'Запустить — новая сессия ассесмента в цикле' },
        { decision: 'exclude', effect: 'Не включать — Маслов не входит в состав цикла' }],
      blocked_decisions: [
        { decision: 'accept', reason: 'зачесть нечего — нет завершённого результата' }],
      open_sessions: [], fresh_sessions: [], duplicate_assignment_ids: [],
      duplicates_outside_cycle: 0 },
    // запуск закрыт гейтами — «Запустить» среди решений нет (недопустимое не показывается)
    { employee_id: 4, name: 'Косарев Илья', grade: 'Основной 1', suggested: 'exclude',
      allowed_decisions: [
        { decision: 'exclude', effect: 'Не включать — Косарев не входит в состав цикла' }],
      blocked_decisions: [
        { decision: 'run', reason: 'не истёк минимальный период между запусками; нет исполнителя оценки по типу: hard' },
        { decision: 'accept', reason: 'зачесть нечего — нет завершённого результата' },
        { decision: 'notify', reason: 'нет открытой сессии — напоминать не о чем' }],
      open_sessions: [], fresh_sessions: [], duplicate_assignment_ids: [],
      duplicates_outside_cycle: 0,
      min_period_blocked: true, no_assessor_types: ['hard'] },
  ],
}

const dash = {
  totals: { employees: 3, self_done: 1, peer_answers: 0, peer_assignments: 0, leader_done: 0 },
  distribution_variants: { peers: { B: 3 } }, by_department: {},
  actions: [],
}

const launchCard = {
  id: 900, status: 'active' as const, name: 'Тестовый цикл',
  author: null, created_at: '2026-12-20T10:00:00', updated_at: '2026-12-20T10:00:00',
  launched_at: '2026-12-20T10:00:00', cycle_id: 3, employees: 4, summary: null,
  params: {
    selection: { org_unit_ids: [], functional_groups: [], grades: [], position_ids: [],
                 employee_ids: [] },
    excluded: [],
    settings: { name: 'Тестовый цикл', period_start: null, period_end: null,
                stage_deadlines: {} },
    confirmed_step: null,
  },
  cycle: { id: 3, name: 'Тестовый цикл', stage: 'preparation', stage_deadlines: {},
           period_start: null, period_end: null },
}

vi.mock('../src/api/endpoints', () => ({
  cycleLaunchApi: {
    card: vi.fn(async () => launchCard),
    people: vi.fn(async () => ({ total: 4, rows: [], facets: {
      org_units: [], grades: [], functional_groups: [], reasons: [] } })),
    // строки запусков — для ссылки «Управлять циклом» дашборда
    list: vi.fn(async () => ({ items: [], counts: { open: 0, closed: 0 } })),
  },
  positionsApi: { list: vi.fn(async () => []) },
  reviewsApi: {
    cycles: vi.fn(async () => [{ id: 3, name: 'Тестовый цикл', stage: 'preparation' }]),
    dashboard: vi.fn(async () => dash),
    cycleActions: vi.fn(async () => []),
    // гайд стадии (контракт Г) — грузится карточкой при открытии
    cycleGuide: vi.fn(async () => ({
      stage: 'preparation', stage_label: 'подготовка',
      description: 'Состав зафиксирован: доводим его до готовности.',
      who_does_what: ['Админ доводит состав до готовности.'],
      workbench: [
        { title: 'Состав', route: '/admin/cycle-launch/900', perm: 'ROLE_C_CYCLE', count: 4 },
        { title: 'Настройки', route: '/admin/cycle-launch/900', perm: 'ROLE_C_CYCLE', count: null },
      ],
    })),
    // живая проверка состава — вкладка «Проверка» карточки; перечитывается после до-джойна
    cycleCheck: vi.fn(async () => ({ blocking: [], warnings: [], employees: {} })),
    transitions: vi.fn(async () => ({
      stage: 'preparation', stage_label: 'Подготовка',
      transitions: [
        { name: 'start_self_review', label: 'Начать сбор ачивок', allowed: true,
          reasons: [], to: 'self-review' },
      ],
    })),
    applyTransition: vi.fn(async () => ({ id: 3, stage: 'self-review',
                                          transition: 'start_self_review' })),
    competencyPreflight: vi.fn(async () => preflight),
    preflightApply: vi.fn(async () => ({ applied: { accept: [4] } })),
  },
  competenciesApi: {
    sessionGoals: vi.fn(async () => SESSION_GOALS),
    subordinateOpenSessions: vi.fn(async () => [
      { session_id: 9, employee_id: 1, name: 'Дзюба Владимир', goal: 'baseline',
        deadline: '2026-12-18', age_days: 5, urgent: true },
    ]),
  },
  trackAction: vi.fn(),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))
const push = vi.fn()
const replace = vi.fn()
vi.mock('vue-router', () => ({
  useRouter: () => ({ push, replace }),
  useRoute: () => ({ path: '/admin/cycle-launch/900', query: {} }),
}))
const toastAdd = vi.hoisted(() => vi.fn())
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null },
                          ask: vi.fn(async () => 'notify') }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import CycleDashboardView from '../src/views/CycleDashboardView.vue'
import CycleLaunchCard from '../src/components/CycleLaunchCard.vue'
import CyclePreflightDialog from '../src/components/CyclePreflightDialog.vue'
import { reviewsApi, competenciesApi, cycleLaunchApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'

function setAuth(role = 'cto', perms: string[] = ['ROLE_R_DASHBOARD', 'ROLE_U_CYCLE_STAGE', 'ROLE_C_CYCLE']) {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = { id: 1, email: 'x@itgri.ru', full_name: 'X', role, roles: [role],
              permissions: perms, has_subordinates: true, employee_id: 1 } as never
  return auth
}

async function settle(ms = 30) {
  await new Promise((r) => setTimeout(r, ms))
}

/** карточка цикла в подготовке: старт сбора ачивок — кнопка перехода на «Управлении» */
async function mountCard() {
  const w = mount(CycleLaunchCard, { props: { launchId: 900 },
                                     global: { stubs: { teleport: true } } })
  await settle()
  return w
}

describe('Карточка цикла: preflight перед стартом ревью (change 5, приказ 21.12)', () => {
  beforeEach(() => { vi.clearAllMocks(); push.mockClear(); replace.mockClear() })

  it('клик «Начать сбор ачивок» на карточке открывает preflight с решениями по умолчанию', async () => {
    setAuth()
    const w = await mountCard()
    // переход — на вкладке «Управление» (по умолчанию), доступность из ответа сервера
    await w.find('[data-testid="cl-transition-start_self_review"]').trigger('click')
    await settle()
    expect(reviewsApi.competencyPreflight).toHaveBeenCalledWith(3)
    const dialog = w.find('[data-testid="preflight-dialog"]')
    expect(dialog.exists()).toBe(true)
    // находки: хвост urgent + свежая пара
    expect(dialog.text()).toContain('открыта: baseline, 5 дн.')
    expect(dialog.text()).toContain('свежая: regular (2026-11-10)')
    // «завершить как можно скорее» — на виду в строке, не только в тултипе;
    // устаревшие версии снапшота — поимённо, дубли — отдельной находкой
    expect(dialog.find('[data-testid="tail-urgent-hint"]').text()).toBe('завершить как можно скорее')
    expect(dialog.find('[data-testid="tail-stale-9"]').text())
      .toContain('soft · линейный руководитель · v1')
    expect(dialog.find('[data-testid="duplicates-outside-cycle"]').text()).toBe('дублей вне цикла: 1')
    // строке с закрытым запуском «Запустить» не предлагают (недопустимое не показывается)
    const blocked = dialog.find('[data-testid="preflight-decision-4"]')
    expect(blocked.text()).not.toContain('Запустить')
    expect(blocked.text()).toContain('Не включать')
    w.unmount()
  })

  it('старт с карточки шлёт transition с картой решений; без выбора по всем — disabled', async () => {
    setAuth()
    const w = await mountCard()
    await w.find('[data-testid="cl-transition-start_self_review"]').trigger('click')
    await settle()
    const dialogVm = w.findComponent(CyclePreflightDialog).vm as unknown as
      { decisions: Record<number, string> }
    // все решения предзаполнены suggested — старт активен и шлёт карту
    const start = w.find('[data-testid="preflight-start"]')
    expect(start.attributes('disabled')).toBeUndefined()
    // без решения хотя бы по одному участнику — кнопка disabled
    const firstKey = Object.keys(dialogVm.decisions)[0]!
    const saved = dialogVm.decisions[Number(firstKey)]
    delete dialogVm.decisions[Number(firstKey)]
    await settle()
    expect(start.attributes('disabled')).toBeDefined()
    dialogVm.decisions[Number(firstKey)] = saved
    await settle()
    expect(start.attributes('disabled')).toBeUndefined()
    await start.trigger('click')
    await settle()
    expect(reviewsApi.applyTransition).toHaveBeenCalledWith(
      3, 'start_self_review',
      [{ employee_id: 1, decision: 'adopt' },
       { employee_id: 2, decision: 'accept' },
       { employee_id: 3, decision: 'run' },
       { employee_id: 4, decision: 'exclude' }])
    // тост называет наступившую стадию
    expect(toastAdd.mock.calls.map((c) => c[0]).map((t) => (t as { summary: string }).summary))
      .toContain('Стадия: сбор ачивок')
    w.unmount()
  })

  it('после старта карточка перечитывает запуск: стадия и действия обновляются', async () => {
    setAuth()
    const w = await mountCard()
    expect(cycleLaunchApi.card).toHaveBeenCalledTimes(1)
    await w.find('[data-testid="cl-transition-start_self_review"]').trigger('click')
    await settle()
    await w.find('[data-testid="preflight-start"]').trigger('click')
    await settle()
    // started — карточка перечитала запуск (новая стадия, новый набор действий)
    expect(cycleLaunchApi.card).toHaveBeenCalledTimes(2)
    expect(reviewsApi.transitions).toHaveBeenCalledTimes(2)
    w.unmount()
  })

  it('у перехода с недоступным статусом кнопка disabled с причинами из ответа сервера', async () => {
    setAuth()
    vi.mocked(reviewsApi.transitions).mockResolvedValueOnce({
      stage: 'preparation', stage_label: 'Подготовка',
      transitions: [{ name: 'start_self_review', label: 'Начать сбор ачивок', allowed: false,
                      to_label: 'сбор ачивок', permission: 'ROLE_U_CYCLE_STAGE',
                      reasons: ['есть открытые ассесменты'], to: 'self-review' }],
    })
    const w = await mountCard()
    const btn = w.find('[data-testid="cl-transition-start_self_review"]')
    expect(btn.attributes('disabled')).toBeDefined()
    w.unmount()
  })
})

describe('Карточка цикла: до-джойн в начатом цикле (Н10 — перенесено с дашборда)', () => {
  /** карточка начатого цикла: до-джойн виден только после подготовки */
  const selfReviewCard = { ...launchCard, cycle: { ...launchCard.cycle, stage: 'self-review' } }

  beforeEach(() => { vi.clearAllMocks(); push.mockClear() })

  /** карточка с открытой вкладкой «Проверка»; cardCalls — mount + перечитки после apply */
  async function mountDojoinCard(cardCalls = 1) {
    const card = cycleLaunchApi.card as unknown as ReturnType<typeof vi.fn>
    card.mockClear()
    for (let i = 0; i < cardCalls; i++) card.mockResolvedValueOnce(selfReviewCard)
    const w = mount(CycleLaunchCard, { props: { launchId: 900 },
                                       global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="cl-tab-check"]').trigger('click')
    await settle()
    return w
  }

  it('кнопка до-джойна — по праву и стадии; клик → отчёт ЭТОГО цикла; решение применяется, карточка перечитана', async () => {
    setAuth()
    // на подготовке кнопка есть (order:36: «на этапе подготовки добор тоже
    // должен работать») — решения сохраняются до запуска
    const prep = await mountCard()
    await prep.find('[data-testid="cl-tab-check"]').trigger('click')
    await settle()
    expect(prep.find('[data-testid="cl-dojoin-btn"]').exists()).toBe(true)
    prep.unmount()
    // без права кнопки нет и на начатом (право раньше списка, Ф2)
    ;(cycleLaunchApi.card as unknown as ReturnType<typeof vi.fn>).mockClear()
    ;(cycleLaunchApi.card as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(selfReviewCard)
    setAuth('cto', ['ROLE_R_DASHBOARD', 'ROLE_C_CYCLE'])
    const noPerm = mount(CycleLaunchCard, { props: { launchId: 900 },
                                            global: { stubs: { teleport: true } } })
    await settle()
    expect(noPerm.find('[data-testid="cl-dojoin-btn"]').exists()).toBe(false)
    noPerm.unmount()

    // с правом и на начатом цикле: setAuth после noPerm-монта (там право снято)
    setAuth()
    const w = await mountDojoinCard(2)
    expect(w.find('[data-testid="cl-dojoin-btn"]').exists()).toBe(true)
    await w.find('[data-testid="cl-dojoin-btn"]').trigger('click')
    await settle()
    expect(reviewsApi.competencyPreflight).toHaveBeenCalledWith(3)
    const dialog = w.find('[data-testid="preflight-dialog"]')
    expect(dialog.exists()).toBe(true)
    expect(w.find('[data-testid="preflight-start"]').exists()).toBe(false)  // режима старта нет
    // «Находки» — составная, «Решение» — действия: без сортировки (02-TABLES)
    expect(w.findAll('[data-testid="preflight"] th[data-p-sortable-column="true"]').map((c) => c.text().trim()))
      .toEqual(['Участник'])
    // у Маслова (3) «Зачесть» недоступно (нет результата) — не показывается;
    // допустимое решение выбирается радио, уход в API с id цикла и сотрудника
    expect(dialog.find('[data-testid="preflight-decision-3"]').text()).not.toContain('Зачесть')
    await dialog.find('#pd-3-run').setValue(true)
    await settle()
    await w.find('[data-testid="preflight-apply-3"]').trigger('click')
    await settle()
    expect(reviewsApi.preflightApply).toHaveBeenCalledWith(3, 3, 'run')
    // состав изменился: карточка перечитала запуск и живую проверку
    // (cycleCheck: вкладка на подготовке + вкладка начатого + после решения)
    expect(cycleLaunchApi.card).toHaveBeenCalledTimes(2)
    expect(reviewsApi.cycleCheck).toHaveBeenCalledTimes(3)
    w.unmount()
  })

  it('до-джойн: отложенный («не включать») остаётся в отчёте с пометкой; решение уходит ему', async () => {
    setAuth()
    // после старта Бэкендов вне состава цикла (отложен), но строкой отчёта —
    // иначе вернуть его нечем; допустимые решения — от его состояния (свежий
    // результат → «Зачесть» возвращает в состав)
    const deferred = { ...preflight.rows[1], deferred: true }
    const report = reviewsApi.competencyPreflight as unknown as ReturnType<typeof vi.fn>
    // два отчёта: открытие диалога и перечитка после применения
    report.mockResolvedValueOnce({ ...preflight, rows: [preflight.rows[2], deferred] })
    report.mockResolvedValueOnce({ ...preflight, rows: [preflight.rows[2], deferred] })
    const w = await mountDojoinCard(2)
    await w.find('[data-testid="cl-dojoin-btn"]').trigger('click')
    await settle()
    const dialog = w.find('[data-testid="preflight-dialog"]')
    expect(dialog.text()).toContain('не включён')
    // решение «Зачесть» отложенному — apply с его id, он возвращается в состав
    await dialog.find('#pd-2-accept').setValue(true)
    await settle()
    await w.find('[data-testid="preflight-apply-2"]').trigger('click')
    await settle()
    expect(reviewsApi.preflightApply).toHaveBeenCalledWith(3, 2, 'accept')
    w.unmount()
  })

  it('до-джойн: выбор по чужой строке переживает перечитку после применения', async () => {
    // (поймано e2e review-preflight под нагрузкой, 15.12: «Зачесть» отложенному выбрали,
    // пока отчёт перечитывался после применения другой строки, — перечитка сбросила
    // его на предложение «Не включать», и в API ушло оно)
    setAuth('admin')  // «Закрыть хвост» — только админу
    const report = reviewsApi.competencyPreflight as unknown as ReturnType<typeof vi.fn>
    const fresh = { ...preflight, rows: [preflight.rows[0], { ...preflight.rows[1], deferred: true }] }
    report.mockResolvedValue(fresh)
    try {
      const w = await mountDojoinCard(3)  // mount + перечитки после двух применений
      await w.find('[data-testid="cl-dojoin-btn"]').trigger('click')
      await settle()
      const dialog = () => w.find('[data-testid="preflight-dialog"]')
      // перечитка после применения Дзюбы идёт медленно
      let release!: (v: unknown) => void
      report.mockImplementationOnce(() => new Promise((r) => { release = r }))
      await dialog().find('#pd-1-force_close').setValue(true)
      await w.find('[data-testid="preflight-apply-1"]').trigger('click')
      await settle()
      expect(reviewsApi.preflightApply).toHaveBeenLastCalledWith(3, 1, 'force_close')
      // пока отчёт обновляется, по другой строке выбрали «Зачесть»
      await dialog().find('#pd-2-accept').setValue(true)
      release(fresh)
      await settle()
      await w.find('[data-testid="preflight-apply-2"]').trigger('click')
      await settle()
      expect(reviewsApi.preflightApply).toHaveBeenLastCalledWith(3, 2, 'accept')
      // по применённой строке — предложение отчёта, а не прежний «Закрыть хвост»;
      // на карточке два диалога (старт + до-джойн) — берём именно до-джойн
      const dojoinDialog = w.findAllComponents(CyclePreflightDialog)
        .find((d) => d.props('mode') === 'dojoin')!
      expect(((dojoinDialog.vm as unknown as
        { decisions: Record<number, string> }).decisions)[1]).toBe('adopt')
    } finally {
      report.mockImplementation(async () => preflight)
    }
  })

  it('несколько устаревших версий снапшота — все названы (тип, роль, номер); без дублей находки дублей нет', async () => {
    // (П2, CHECK-CL С1: перенесено с дашборда на карточный диалог без ослабления)
    setAuth()
    const report = reviewsApi.competencyPreflight as unknown as ReturnType<typeof vi.fn>
    const tail = preflight.rows[0]!.open_sessions[0]!
    report.mockResolvedValueOnce({
      ...preflight,
      rows: [
        { ...preflight.rows[0], open_sessions: [{ ...tail, stale_versions: [
          { matrix_id: 9, type_code: 'soft', role: 'line-manager', version: 1, status: 'deprecated' },
          { matrix_id: 10, type_code: 'hard', role: 'functional-manager', version: 2,
            status: 'deprecated' }] }],
          duplicate_assignment_ids: [], duplicates_outside_cycle: 0 },
        ...preflight.rows.slice(1),
      ],
    } as never)
    const w = await mountDojoinCard(1)
    await w.find('[data-testid="cl-dojoin-btn"]').trigger('click')
    await settle()
    const dialog = w.find('[data-testid="preflight-dialog"]')
    // обе версии названы поимённо: тип · роль · номер
    const stale = dialog.find('[data-testid="tail-stale-9"]')
    expect(stale.text()).toContain('soft · линейный руководитель · v1')
    expect(stale.text()).toContain('hard · функциональный руководитель · v2')
    // «завершить как можно скорее» — на виду в строке
    expect(dialog.find('[data-testid="tail-urgent-hint"]').exists()).toBe(true)
    // дублей нет — находки дублей нет; у строк без устаревших версий блока нет
    expect(dialog.find('[data-testid="duplicates-outside-cycle"]').exists()).toBe(false)
    expect(dialog.find('[data-testid="tail-stale-5"]').exists()).toBe(false)
    w.unmount()
  })

  it('окно preflight: лоадер, пока отчёт идёт; при отказе — состояние с «Повторить», не «Нет данных»', async () => {
    // (01-TESTING §«Диалог», CHECK-CL С2: содержимое окна грузится запросом —
    // показывать загрузку и понятный отказ, не пустую таблицу)
    setAuth()
    const report = reviewsApi.competencyPreflight as unknown as ReturnType<typeof vi.fn>
    const card = cycleLaunchApi.card as unknown as ReturnType<typeof vi.fn>
    // первая загрузка — медленная: окно уже открыто, отчёт ещё идёт
    let release!: (v: unknown) => void
    report.mockImplementationOnce(() => new Promise((r) => { release = r }))
    const w = await mountDojoinCard(1)
    await w.find('[data-testid="cl-dojoin-btn"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="preflight-loading"]').exists()).toBe(true)
    expect(w.find('[data-testid="preflight-dialog"]').text()).not.toContain('Нет данных')
    release(preflight)
    await settle()
    // отчёт пришёл — строки с решениями
    expect(w.find('[data-testid="preflight-decision-1"]').exists()).toBe(true)
    w.unmount()

    // отказ первой загрузки: состояние ошибки внутри окна; «Повторить» перечитывает
    card.mockClear()
    card.mockResolvedValueOnce(selfReviewCard)
    report.mockRejectedValueOnce(new Error('boom'))
    const w2 = mount(CycleLaunchCard, { props: { launchId: 900 },
                                        global: { stubs: { teleport: true } } })
    await settle()
    await w2.find('[data-testid="cl-tab-check"]').trigger('click')
    await settle()
    await w2.find('[data-testid="cl-dojoin-btn"]').trigger('click')
    await settle()
    const error = w2.find('[data-testid="preflight-error"]')
    expect(error.text()).toContain('не загрузился')
    expect(w2.find('[data-testid="preflight-retry"]').exists()).toBe(true)
    expect(w2.find('[data-testid="preflight"]').exists()).toBe(false) // таблицы нет — не «Нет данных»
    await w2.find('[data-testid="preflight-retry"]').trigger('click')
    await settle()
    // повтор — запрос ушёл, отчёт загружен (базовый мок)
    expect(w2.find('[data-testid="preflight-decision-1"]').exists()).toBe(true)
    w2.unmount()
  })
})

describe('Дашборд: только просмотр (приказ 21.12, Н10)', () => {
  beforeEach(() => { vi.clearAllMocks(); push.mockClear() })

  it('хвосты подчинённых подсвечены карточкой (urgent — «завершить как можно скорее»)', async () => {
    setAuth('line-manager')
    const w = mount(CycleDashboardView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(competenciesApi.subordinateOpenSessions).toHaveBeenCalled()
    const tails = w.find('[data-testid="subordinate-tails"]')
    expect(tails.exists()).toBe(true)
    expect(tails.text()).toContain('Дзюба Владимир')
    expect(tails.text()).toContain('завершить как можно скорее')
  })

  it('«Прогресс по отделам» — sortable по колонкам с данными (02-TABLES)', async () => {
    setAuth()
    vi.mocked(reviewsApi.dashboard).mockResolvedValueOnce({
      ...dash,
      by_department: { Backend: { total: 3, self_done: 2, peer_answers: 4, peer_total: 6 } },
    } as typeof dash)
    const w = mount(CycleDashboardView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.findAll('[data-testid="cycle-depts"] th[data-p-sortable-column="true"]').map((c) => c.text().trim()))
      .toEqual(['Отдел', 'Чел.', 'Селф', 'Ответы', 'Задания'])
    w.unmount()
  })

  it('переходов стадии, «Напомнить» и до-джойна на дашборде нет (приказ 21.12, Н10)', async () => {
    setAuth()
    const w = mount(CycleDashboardView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.text()).not.toContain('Начать сбор ачивок')
    expect(w.text()).not.toContain('Напомнить')
    // до-джойн переехал на карточку цикла (вкладка «Проверка»)
    expect(w.find('[data-testid="dojoin-btn"]').exists()).toBe(false)
    expect(w.text()).not.toContain('до-джойн')
    // поздний ответ прежнего цикла не подменяет данные нового: гонка loadSeq
    let release!: (v: unknown) => void
    vi.mocked(reviewsApi.dashboard).mockImplementationOnce(
      () => new Promise((r) => { release = r }) as never)
    ;(reviewsApi.cycles as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 6, name: 'Решения', stage: 'decision' },
      { id: 1, name: 'Подготовка', stage: 'preparation' }])
    const w2 = mount(CycleDashboardView, { global: { stubs: { teleport: true } } })
    await settle()
    ;(w2.vm as unknown as { cycleId: number }).cycleId = 1
    await settle()
    // ответ прежнего (decision) цикла приходит последним — данные нового остаются
    release({ ...dash,
      by_department: { 'Старый отдел': { total: 9, self_done: 9, peer_answers: 9, peer_total: 9 } },
      actions: [{ code: 'remind-old', title: 'Старое напоминание', count: 9,
                  template: 'old', employee_ids: [6] }] })
    await settle()
    expect(w2.text()).not.toContain('Старый отдел')
    expect(w2.text()).not.toContain('Старое напоминание')
    w2.unmount()
    w.unmount()
  })
})
