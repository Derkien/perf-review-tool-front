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
                        age_days: 5, stale_versions: 1, urgent: true }],
      fresh_sessions: [], duplicate_assignment_ids: [11] },
    { employee_id: 2, name: 'Бэкендов Борис', grade: 'Старший 1', suggested: 'accept',
      open_sessions: [], fresh_sessions: [{ session_id: 5, goal: 'regular', status: 'approved',
                                            closed_at: '2026-11-10',
                                            sides: { self: { covered: 4, total: 4, complete: true },
                                                     manager: { covered: 4, total: 4, complete: true } } }],
      duplicate_assignment_ids: [] },
    { employee_id: 3, name: 'Маслов Егор', grade: 'Младший', suggested: 'run',
      open_sessions: [], fresh_sessions: [], duplicate_assignment_ids: [] },
    // запуск закрыт гейтами — «Запустить» среди решений нет, причина видна в строке
    { employee_id: 4, name: 'Косарев Илья', grade: 'Основной 1', suggested: 'exclude',
      open_sessions: [], fresh_sessions: [], duplicate_assignment_ids: [],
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
    expect(dialog.find('[data-testid="open-tasks-count"]').text()).toBe('открытых заданий: 1')
    expect(dialog.find('[data-testid="launch-blocked-reason"]').text()).toContain(
      'не истёк минимальный период между запусками; нет назначенного ответственного по типу: hard')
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
})
