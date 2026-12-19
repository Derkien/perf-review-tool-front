import { SESSION_GOALS } from './goals'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

const preflight = {
  cycle_id: 3, freshness_days: 30,
  rows: [
    { employee_id: 1, name: 'Дзюба Владимир', grade: 'Основной 1', suggested: 'notify',
      open_sessions: [{ session_id: 9, goal: 'baseline', deadline: '2026-12-18',
                        age_days: 5, urgent: true,
                        stale_versions: [{ matrix_id: 9, type_code: 'soft', role: 'line-manager',
                                           version: 1, status: 'deprecated' }] }],
      fresh_sessions: [], duplicate_assignment_ids: [11], duplicates_outside_cycle: 1 },
    { employee_id: 2, name: 'Бэкендов Борис', grade: 'Старший 1', suggested: 'accept',
      open_sessions: [], fresh_sessions: [{ session_id: 5, goal: 'regular', status: 'approved',
                                            closed_at: '2026-11-10',
                                            sides: { self: { covered: 4, total: 4, complete: true },
                                                     manager: { covered: 4, total: 4, complete: true } } }],
      duplicate_assignment_ids: [], duplicates_outside_cycle: 0 },
    { employee_id: 3, name: 'Маслов Егор', grade: 'Младший', suggested: 'run',
      open_sessions: [], fresh_sessions: [], duplicate_assignment_ids: [],
      duplicates_outside_cycle: 0 },
    // запуск закрыт гейтами — «Запустить» среди решений нет, причина видна в строке
    { employee_id: 4, name: 'Косарев Илья', grade: 'Основной 1', suggested: 'exclude',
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

vi.mock('../src/api/endpoints', () => ({
  reviewsApi: {
    cycles: vi.fn(async () => [{ id: 3, name: 'Тестовый цикл', stage: 'preparation' }]),
    dashboard: vi.fn(async () => dash),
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
vi.mock('vue-router', () => ({
  useRouter: () => ({ push }),
  useRoute: () => ({ path: '/dashboard' }),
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
import { reviewsApi, competenciesApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'

function setAuth(role = 'cto') {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = { id: 1, email: 'x@itgri.ru', full_name: 'X', role, roles: [role],
              permissions: ['ROLE_R_DASHBOARD', 'ROLE_U_CYCLE_STAGE'],
              has_subordinates: true, employee_id: 1 } as any
  return auth
}

async function settle(ms = 30) {
  await new Promise((r) => setTimeout(r, ms))
}

describe('CycleDashboard: preflight перед стартом ревью (change 5)', () => {
  beforeEach(() => { vi.clearAllMocks(); push.mockClear() })

  it('клик «Начать сбор ачивок» открывает preflight-таблицу с решениями по умолчанию', async () => {
    setAuth()
    const w = mount(CycleDashboardView, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="preflight-dialog"], button')
    // клик по кнопке перехода
    const btn = w.findAll('button').find((b) => b.text().includes('Начать сбор ачивок'))!
    await btn.trigger('click')
    await settle()
    expect(reviewsApi.competencyPreflight).toHaveBeenCalledWith(3)
    const dialog = w.find('[data-testid="preflight-dialog"]')
    expect(dialog.exists()).toBe(true)
    // находки: хвост urgent + свежая пара
    expect(dialog.text()).toContain('открыта: baseline, 5 дн.')
    expect(dialog.text()).toContain('свежая: regular (2026-11-10)')
    expect(w.findAll('[data-testid="tail-urgent"]').length).toBeGreaterThanOrEqual(1)
    // «завершить как можно скорее» — на виду в строке (не только в тултипе),
    // открытые задания хвоста — числом, гейты запуска — причиной в строке
    expect(dialog.find('[data-testid="tail-urgent-hint"]').text()).toBe('завершить как можно скорее')
    // устаревшие версии снапшота хвоста — поимённо (тип · роль · номер), а не числом;
    // дубли — отдельной находкой с количеством
    expect(dialog.find('[data-testid="tail-stale-9"]').text())
      .toContain('soft · линейный руководитель · v1')
    expect(dialog.find('[data-testid="duplicates-outside-cycle"]').text()).toBe('дублей вне цикла: 1')
    expect(dialog.find('[data-testid="launch-blocked-reason"]').text()).toContain(
      'не истёк минимальный период между запусками; нет исполнителя оценки по типу: hard')
    // строке с закрытым запуском «Запустить» не предлагают
    const blocked = dialog.find('[data-testid="preflight-decision-4"]')
    expect(blocked.text()).not.toContain('Запустить')
    expect(blocked.text()).toContain('Не включать')
  })

  it('старт шлёт transition с картой решений; без выбора по всем — кнопка disabled', async () => {
    setAuth()
    const w = mount(CycleDashboardView, { global: { stubs: { teleport: true } } })
    await settle()
    const btn = w.findAll('button').find((b) => b.text().includes('Начать сбор ачивок'))!
    await btn.trigger('click')
    await settle()
    // все решения предзаполнены suggested — старт активен и шлёт карту
    const start = w.find('[data-testid="preflight-start"]')
    expect(start.attributes('disabled')).toBeUndefined()
    // без решения хотя бы по одному участнику — кнопка disabled (обещано названием теста)
    const vm: any = w.vm
    const firstKey = Object.keys(vm.preflightDecisions)[0]
    const saved = vm.preflightDecisions[firstKey]
    delete vm.preflightDecisions[firstKey]
    await settle()
    expect(start.attributes('disabled')).toBeDefined()
    vm.preflightDecisions[firstKey] = saved
    await settle()
    expect(start.attributes('disabled')).toBeUndefined()
    await start.trigger('click')
    await settle()
    expect(reviewsApi.applyTransition).toHaveBeenCalledWith(
      3, 'start_self_review',
      [{ employee_id: 1, decision: 'notify' },
       { employee_id: 2, decision: 'accept' },
       { employee_id: 3, decision: 'run' },
       { employee_id: 4, decision: 'exclude' }])
    // тост называет наступившую стадию (было «Стадия: undefined»: ключ 'self-review'
    // искали как self_review)
    expect(toastAdd.mock.calls.map((c) => c[0]).map((t) => t.summary))
      .toContain('Стадия: сбор ачивок')
  })

  it('до-джойн: отложенный («не включать сейчас») остаётся в отчёте с пометкой; решение уходит ему', async () => {
    setAuth()
    ;(reviewsApi.cycles as any).mockResolvedValue([{ id: 3, name: 'Тестовый цикл', stage: 'self-review' }])
    // после старта Косарев вне состава цикла, но строкой отчёта — иначе вернуть его нечем
    const deferred = { ...preflight.rows[3], deferred: true }
    ;(reviewsApi.competencyPreflight as any).mockResolvedValue(
      { ...preflight, rows: [preflight.rows[2], deferred] })
    const w = mount(CycleDashboardView, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="dojoin-btn"]').trigger('click')
    await settle()
    const dialog = w.find('[data-testid="preflight-dialog"]')
    expect(dialog.text()).toContain('отложен')
    expect(w.find('[data-testid="preflight-start"]').exists()).toBe(false)  // режима старта нет
    // решение «Зачесть» отложенному — apply с его id; запустить ему по-прежнему нельзя
    const decisions = dialog.findAll('[data-testid="preflight-decision-4"] button')
    expect(decisions.map((b) => b.text())).not.toContain('Запустить')
    await decisions.find((b) => b.text().includes('Зачесть'))!.trigger('click')
    await settle()
    await w.find('[data-testid="preflight-apply-4"]').trigger('click')
    await settle()
    expect(reviewsApi.preflightApply).toHaveBeenCalledWith(3, 4, 'accept')
  })

  it('до-джойн: выбор по чужой строке переживает перечитку после применения', async () => {
    // (поймано e2e review-preflight под нагрузкой, 15.12: «Зачесть» отложенному выбрали,
    // пока отчёт перечитывался после применения другой строки, — перечитка сбросила
    // его на предложение «Не включать», и в API ушло оно)
    setAuth('admin')  // «Закрыть хвост» — только админу
    const report = reviewsApi.competencyPreflight as any
    const cycles = reviewsApi.cycles as any
    cycles.mockResolvedValue([{ id: 3, name: 'Тестовый цикл', stage: 'self-review' }])
    const fresh = { ...preflight, rows: [preflight.rows[0], { ...preflight.rows[3], deferred: true }] }
    report.mockResolvedValue(fresh)
    try {
      const w = mount(CycleDashboardView, { global: { stubs: { teleport: true } } })
      await settle()
      await w.find('[data-testid="dojoin-btn"]').trigger('click')
      await settle()
      const dialog = () => w.find('[data-testid="preflight-dialog"]')
      // перечитка после применения Дзюбы идёт медленно
      let release!: (v: unknown) => void
      report.mockImplementationOnce(() => new Promise((r) => { release = r }))
      await dialog().findAll('[data-testid="preflight-decision-1"] button')
        .find((b) => b.text().includes('Закрыть хвост'))!.trigger('click')
      await w.find('[data-testid="preflight-apply-1"]').trigger('click')
      await settle()
      expect(reviewsApi.preflightApply).toHaveBeenLastCalledWith(3, 1, 'force_close')
      // пока отчёт обновляется, по другой строке выбрали «Зачесть»
      await dialog().findAll('[data-testid="preflight-decision-4"] button')
        .find((b) => b.text().includes('Зачесть'))!.trigger('click')
      release(fresh)
      await settle()
      await w.find('[data-testid="preflight-apply-4"]').trigger('click')
      await settle()
      expect(reviewsApi.preflightApply).toHaveBeenLastCalledWith(3, 4, 'accept')
      // по применённой строке — предложение отчёта, а не прежний «Закрыть хвост»
      expect((w.vm as any).preflightDecisions[1]).toBe('notify')
    } finally {
      report.mockImplementation(async () => preflight)
      cycles.mockImplementation(async () => [{ id: 3, name: 'Тестовый цикл', stage: 'preparation' }])
    }
  })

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

  it('«Прогресс по отделам» и preflight — sortable по колонкам с данными (02-TABLES)', async () => {
    setAuth()
    vi.mocked(reviewsApi.dashboard).mockResolvedValueOnce({
      ...dash,
      by_department: { Backend: { total: 3, self_done: 2, peer_answers: 4, peer_total: 6 } },
    } as typeof dash)
    const w = mount(CycleDashboardView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.findAll('[data-testid="cycle-depts"] th[data-p-sortable-column="true"]').map((c) => c.text().trim()))
      .toEqual(['Отдел', 'Чел.', 'Селф', 'Ответы', 'Задания'])
    const btn = w.findAll('button').find((b) => b.text().includes('Начать сбор ачивок'))!
    await btn.trigger('click')
    await settle()
    // «Находки» — составная, «Решение» — действия: без сортировки
    expect(w.findAll('[data-testid="preflight"] th[data-p-sortable-column="true"]').map((c) => c.text().trim()))
      .toEqual(['Участник'])
  })

  it('поздний ответ прежнего цикла не подменяет данные нового (гонка при смене цикла)', async () => {
    // демо-мир: первый активный цикл — в стадии decision; пользователь сразу переключается
    // на подготовку — ответ по decision приходит позже и затирал кнопки и действия нового
    // (поймано e2e review-preflight, 15.12: под «подготовкой» оставались «Закрыть цикл»
    // и действие стадии decision, кнопки старта не было)
    setAuth()
    vi.mocked(reviewsApi.cycles).mockResolvedValueOnce([
      { id: 6, name: 'Решения', stage: 'decision' },
      { id: 1, name: 'Подготовка', stage: 'preparation' }] as any)
    let releaseDash!: (v: unknown) => void
    let releaseTr!: (v: unknown) => void
    vi.mocked(reviewsApi.dashboard).mockImplementationOnce(
      () => new Promise((r) => { releaseDash = r }) as any)
    vi.mocked(reviewsApi.transitions).mockImplementationOnce(
      () => new Promise((r) => { releaseTr = r }) as any)
    const w = mount(CycleDashboardView, { global: { stubs: { teleport: true } } })
    await settle()
    ;(w.vm as any).cycleId = 1
    await settle()
    releaseDash({ ...dash, actions: [{ code: 'create-decisions', count: 3,
                                       title: 'Нет решений по сотрудникам — согласовать', href: '/decisions' }] })
    releaseTr({ stage: 'decision', stage_label: 'Решения', transitions: [
      { name: 'finish', label: 'Закрыть цикл', allowed: true, reasons: [], to: 'closed' }] })
    await settle()
    expect(reviewsApi.dashboard).toHaveBeenCalledTimes(2)
    expect(w.text()).toContain('Начать сбор ачивок')
    expect(w.text()).not.toContain('Закрыть цикл')
    expect(w.text()).not.toContain('Нет решений по сотрудникам')
  })
})

// --- устаревшие версии снапшота и дубли вне цикла (change competency-wave-followups, 5.2) ---

describe('CycleDashboard: находки хвоста поимённо (competency-wave-followups, 5.2)', () => {
  beforeEach(() => { vi.clearAllMocks(); push.mockClear() })

  async function openDialog() {
    setAuth()
    const w = mount(CycleDashboardView, { global: { stubs: { teleport: true } } })
    await settle()
    await w.findAll('button').find((b) => b.text().includes('Начать сбор ачивок'))!.trigger('click')
    await settle()
    return { w, dialog: w.find('[data-testid="preflight-dialog"]') }
  }

  it('несколько устаревших версий — все названы (тип, роль, номер); без дублей находки дублей нет', async () => {
    const tail = preflight.rows[0]!.open_sessions[0]!
    vi.mocked(reviewsApi.competencyPreflight).mockResolvedValueOnce({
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
    const { w, dialog } = await openDialog()
    const stale = dialog.find('[data-testid="tail-stale-9"]')
    expect(stale.text()).toContain('soft · линейный руководитель · v1')
    expect(stale.text()).toContain('hard · функциональный руководитель · v2')
    // плашка «завершить как можно скорее» — на месте
    expect(dialog.find('[data-testid="tail-urgent-hint"]').exists()).toBe(true)
    // дублей нет — находки нет; у строк без устаревших версий блока нет
    expect(dialog.find('[data-testid="duplicates-outside-cycle"]').exists()).toBe(false)
    expect(dialog.find('[data-testid="tail-stale-5"]').exists()).toBe(false)
    w.unmount()
  })
})
