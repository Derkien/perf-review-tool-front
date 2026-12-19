import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import { SESSION_GOALS } from './goals'

// change competency-wave-followups, группа 4 — карточка сотрудника: колонка «Итог»
// (тот же расчёт, что в деталях), режим «показать скрытые» с действием
// «Восстановить», названия целей из API. Обе стороны на радаре сравнения —
// competency-norms.spec.ts (там же мок echarts). Мокается только API-слой; клики
// проверяются по уходящим запросам.
const { ask, toastAdd, goals } = await vi.hoisted(async () => {
  const { ref } = await import('vue')
  return {
    // вопрос модалки: заголовок и текст — их ассертит тест восстановления
    ask: vi.fn<(q: { header: string; message: string }) => Promise<string | null>>(
      async () => ''),
    toastAdd: vi.fn(),
    // словарь целей — как отдаёт API; в тесте «новая цель» список расширяется
    goals: ref<unknown[]>([]),
  }
})

const HISTORY = [
  // закрытая с результатом
  { id: 21, goal: 'baseline', status: 'completed', deadline: '2026-12-01', matrix_ids: [9],
    items_count: 7, self_marks: 7, manager_marks: 7, sides: [], approver_user_id: null,
    closed_at: '2026-11-01T10:00:00', hidden: false,
    result: { self: { met: 5, total: 7 }, manager: { met: 6, total: 7 } } },
  // открытая без отметок
  { id: 22, goal: 'regular', status: 'open', deadline: '2026-12-20', matrix_ids: [9],
    items_count: 7, self_marks: 0, manager_marks: 0, sides: [], approver_user_id: null,
    closed_at: null, hidden: false, result: null },
]
const HIDDEN = { id: 9, goal: 'baseline', status: 'completed', deadline: '2026-10-01',
  matrix_ids: [9], items_count: 7, self_marks: 7, manager_marks: 7, sides: [],
  approver_user_id: null, closed_at: '2026-09-01T10:00:00', hidden: true, result: null }

vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('../src/composables/useAppConfirm', () => ({ useAppConfirm: () => ({ ask }) }))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn(async () => undefined), replace: vi.fn(async () => undefined) }),
  useRoute: () => ({ query: {} as Record<string, string>, path: '/staff/5/comp' }),
}))
vi.mock('../src/api/endpoints', () => ({
  competenciesApi: {
    sessionGoals: vi.fn(async () => goals.value),
    types: vi.fn(async () => [{ code: 'soft', title: 'Софты', order_no: 1 }]),
    radar: vi.fn(async () => ({
      axis: ['Пункт A'], self: [3], manager: [4], norm: 5, gaps: [],
      versions: [{ matrix_id: 9, version: 2, status: 'active', specialty: 'backend',
        latest_mark_date: '2026-10-01', is_visible: true }],
    })),
    matrix: vi.fn(async () => []),
    sessions: vi.fn(async () => HISTORY),
    assessmentSessions: vi.fn(async () => []),
    restoreSession: vi.fn(async () => ({ ok: true })),
  },
  assignmentsApi: { mine: vi.fn(async () => []) },
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import CompetenciesTab from '../src/components/CompetenciesTab.vue'
import { competenciesApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'
import { _resetSessionGoals } from '../src/composables/useSessionGoals'

// словарь целей — состояние модуля: сброс и после теста
enableAutoUnmount(afterEach)
afterEach(() => _resetSessionGoals())

async function settle(ms = 30) {
  await new Promise((r) => setTimeout(r, ms))
}
type Wrapper = ReturnType<typeof mount>

function setAuth(perms: string[]) {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = { id: 1, email: 'a@x.ru', full_name: 'A', role: 'admin', roles: ['admin'],
              permissions: perms, has_subordinates: true } as never
}
async function mountTab() {
  const w = mount(CompetenciesTab, {
    props: { employeeId: 5, perms: { edit_marks: true, is_self: false }, empName: 'Сидоров С.С.',
      gradeOptions: [{ label: 'Основной 1', value: 'Основной 1' }], grade: 'Основной 1' },
    global: { stubs: { teleport: true, RadarChart: true } } })
  await settle()
  return w
}
/** строка истории, где есть элемент с данным testid */
const historyRow = (w: Wrapper, testid: string) =>
  w.findAll('[data-testid="sessions-history"] tr').find((r) => r.find(`[data-testid="${testid}"]`).exists())!

beforeEach(() => {
  vi.clearAllMocks()
  _resetSessionGoals()
  goals.value = SESSION_GOALS
  ask.mockImplementation(async () => '')
  ;(competenciesApi.sessions as ReturnType<typeof vi.fn>).mockResolvedValue(HISTORY)
})

describe('CompetenciesTab: итог соответствия в истории (change competency-wave-followups, 4.3)', () => {
  it('у завершённой сессии с результатом — зачтено из всех по сторонам; у открытой без отметок — прочерк', async () => {
    setAuth(['ROLE_U_COMPETENCY_MARKS'])
    const w = await mountTab()
    const done = historyRow(w, 'session-result-21').find('[data-testid="session-result-21"]')
    expect(done.text()).toContain('самооценка: 5 из 7')
    expect(done.text()).toContain('руководитель: 6 из 7')
    expect(historyRow(w, 'session-result-22').find('[data-testid="session-result-22"]').text()).toBe('—')
    // колонка объясняет, что это за итог
    expect(w.find('[data-testid="session-result-info"]').exists()).toBe(true)
  })

  it('названия целей — из API: новая цель показывается своим названием без правки интерфейса', async () => {
    goals.value = [...SESSION_GOALS, { code: 'training', label: 'стажировка', deadline_days: 60 }]
    setAuth(['ROLE_U_COMPETENCY_MARKS'])
    const w = await mountTab()
    expect(historyRow(w, 'session-result-21').text()).toContain('задать базу')
    ;(competenciesApi.sessions as ReturnType<typeof vi.fn>).mockResolvedValue([
      { ...HISTORY[1], id: 23, goal: 'training' }])
    const vm = w.vm as never as { loadHistory: () => Promise<void> }
    await vm.loadHistory()
    await settle()
    expect(historyRow(w, 'session-result-23').text()).toContain('стажировка')
  })
})

describe('CompetenciesTab: показать скрытые и восстановить (4.5)', () => {
  it('без права удаления сессий переключателя нет; история читается без скрытых', async () => {
    setAuth(['ROLE_U_COMPETENCY_MARKS'])
    const w = await mountTab()
    expect(w.find('[data-testid="history-show-hidden"]').exists()).toBe(false)
    expect(competenciesApi.sessions).toHaveBeenLastCalledWith(5, false)
  })

  it('админ: «Показать скрытые» читает историю со скрытыми; у скрытой одно действие «Восстановить» → restore', async () => {
    setAuth(['ROLE_U_COMPETENCY_MARKS', 'ROLE_D_COMPETENCY_SESSION'])
    ;(competenciesApi.sessions as ReturnType<typeof vi.fn>).mockResolvedValue([HIDDEN])
    const w = await mountTab()
    expect(competenciesApi.sessions).toHaveBeenLastCalledWith(5, false)
    const toggle = w.find('[data-testid="history-show-hidden"] input')
    expect(toggle.exists()).toBe(true)
    await toggle.setValue(true)
    await settle()
    expect(competenciesApi.sessions).toHaveBeenLastCalledWith(5, true)
    const row = historyRow(w, 'session-restore-9')
    expect(row.find('[data-testid="session-hidden-tag"]').text()).toBe('скрыта')
    // скрытую не сравнивают, не выгружают, не смотрят и не удаляют снова
    for (const id of ['session-compare-9', 'session-xlsx', 'session-view', 'session-delete']) {
      expect(row.find(`[data-testid="${id}"]`).exists()).toBe(false)
    }
    await row.find('[data-testid="session-restore-9"]').trigger('click')
    await settle()
    // модалка называет объект действия: сотрудник, сессия, цель
    const q = ask.mock.calls.at(-1)?.[0]
    expect(q?.header).toBe('Восстановить сессию #9?')
    expect(q?.message).toContain('Кого: Сидоров С.С.')
    expect(q?.message).toContain('Сессия #9 · цель «задать базу»')
    expect(competenciesApi.restoreSession).toHaveBeenCalledWith(9)
    // история перечитана в том же режиме
    expect(competenciesApi.sessions).toHaveBeenLastCalledWith(5, true)
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ summary: 'Сессия #9 восстановлена' }))
  })

  it('отмена в модалке — сессия не восстанавливается', async () => {
    ask.mockImplementation(async () => null)
    setAuth(['ROLE_U_COMPETENCY_MARKS', 'ROLE_D_COMPETENCY_SESSION'])
    ;(competenciesApi.sessions as ReturnType<typeof vi.fn>).mockResolvedValue([HIDDEN])
    const w = await mountTab()
    const vm = w.vm as never as { showHidden: boolean; loadHistory: () => Promise<void> }
    vm.showHidden = true
    await vm.loadHistory()
    await settle()
    await w.find('[data-testid="session-restore-9"]').trigger('click')
    await settle()
    expect(competenciesApi.restoreSession).not.toHaveBeenCalled()
  })
})
