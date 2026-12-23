import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest'
import { enableAutoUnmount, mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'

// change competency-wave-followups, 2.2 — вкладка админки «Оценивающие»: перечень
// назначений «сотрудник × версия × тип» на AppTable; фильтры сужают таблицу
// (плашка «Требует замены» — по статусу), действие строки ведёт в реестр версии
// на нужном типе. Мокается только API-слой; оверлеи Select в jsdom не открываются —
// значения полей подставляем в состояние и проверяем уходящий запрос.
const { registry, routerPush, routeMock } = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  return {
    registry: vi.fn(),
    routerPush: vi.fn(async () => undefined),
    routeMock: reactive({ path: '/admin/assessors', query: {} as Record<string, string> }),
  }
})

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: routerPush, replace: vi.fn(async () => undefined) }),
  useRoute: () => routeMock,
}))
vi.mock('../src/api/endpoints', () => ({
  adminAssessorsApi: { registry },
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import AssessorsTab from '../src/components/AssessorsTab.vue'
import type { AssessorRegistryPage } from '../src/api/endpoints'

const PAGE: AssessorRegistryPage = {
  total: 3,
  items: [
    { employee_id: 5, employee_name: 'Логинов Пётр', email: 'loginov@example.com',
      matrix_id: 7, type_code: 'soft', specialty: 'backend', version: 2,
      matrix_status: 'active', role: 'line-manager', status: 'active', open_sessions: 3 },
    { employee_id: 6, employee_name: 'Уволенов Уволн', email: 'uvolnov@example.com',
      matrix_id: 7, type_code: 'soft', specialty: 'backend', version: 2,
      matrix_status: 'active', role: 'line-manager', status: 'needs_replacement', open_sessions: 3 },
    { employee_id: 8, employee_name: 'Безправов Безпр', email: 'bezprav@example.com',
      matrix_id: 9, type_code: 'hard', specialty: 'backend', version: 1,
      matrix_status: 'ready', role: 'functional-manager', status: 'no_right', open_sessions: 0 },
  ],
  counts: { needs_replacement: 1, no_right: 1, with_open: 2 },
  options: {
    employees: [{ employee_id: 5, employee_name: 'Логинов Пётр' },
      { employee_id: 6, employee_name: 'Уволенов Уволн' },
      { employee_id: 8, employee_name: 'Безправов Безпр' }],
    matrices: [{ id: 9, type_code: 'hard', version: 1, status: 'ready' },
      { id: 7, type_code: 'soft', version: 2, status: 'active' }],
  },
}

async function settle(ms = 30) {
  await new Promise((r) => setTimeout(r, ms))
}
type Wrapper = ReturnType<typeof mount>
// наблюдатели адреса прежних экземпляров иначе перечитывали бы перечень в соседних тестах
enableAutoUnmount(afterEach)
async function mountTab() {
  const w = mount(AssessorsTab, { global: { stubs: { teleport: true } } })
  await settle()
  return w
}
/** строка таблицы по ФИО оценивающего */
const rowOf = (w: Wrapper, name: string) =>
  w.findAll('[data-testid="assessors-table"] tr').find((r) => r.text().includes(name))!
const lastQuery = () => registry.mock.calls.at(-1)?.[0] as Record<string, unknown>

describe('AssessorsTab: перечень «Оценивающие» (change competency-wave-followups, 2.2)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    registry.mockResolvedValue(PAGE)
    routeMock.path = '/admin/assessors'
  })

  it('Т12/D6: порядок внимания — сервера (требует замены, без права первыми), клиент строк не переставляет', async () => {
    // сервер отдаёт назначения с признаками внимания первыми
    registry.mockResolvedValue({ ...PAGE, items: [PAGE.items[1], PAGE.items[2], PAGE.items[0]],
      total: 3 })
    const w = await mountTab()
    const rows = w.findAll('[data-testid="assessors-table"] tbody tr').map((r) => r.text())
    expect(rows).toHaveLength(3)
    expect(rows[0]).toContain('Уволенов Уволн')
    expect(rows[1]).toContain('Безправов Безпр')
    expect(rows[2]).toContain('Логинов Пётр')
  })

  it('строка «сотрудник × версия × тип»: кто, версия с типом, ролью и статусом, статус назначения, открытые сессии', async () => {
    const w = await mountTab()
    expect(w.find('.journal-title').text()).toBe('Оценивающие')
    const ok = rowOf(w, 'Логинов Пётр')
    expect(ok.text()).toContain('loginov@example.com')
    expect(ok.text()).toContain('soft · v2')
    expect(ok.text()).toContain('активная')
    expect(ok.text()).toContain('оценивает: линейный руководитель')
    expect(ok.find('[data-testid="assessor-status-5-7"]').text()).toBe('активно')
    // открытые сессии версии — ссылкой в реестр сессий с фильтром по версии
    expect(ok.find('[data-testid="assessor-open-sessions-link"]').attributes('to'))
      .toBe('/admin/assessment-sessions?matrix_id=7&status=open')
    const gone = rowOf(w, 'Уволенов Уволн')
    expect(gone.find('[data-testid="assessor-status-6-7"]').text()).toBe('требует замены')
    const noRight = rowOf(w, 'Безправов Безпр')
    expect(noRight.find('[data-testid="assessor-status-8-9"]').text()).toBe('нет права разметки')
    expect(noRight.text()).toContain('готова')
    expect(noRight.text()).toContain('оценивает: функциональный руководитель')
    expect(noRight.find('[data-testid="assessor-open-sessions-link"]').exists()).toBe(false)
    expect(noRight.text()).toContain('0')
  })

  it('плашка «Требует замены» сужает таблицу: запрос уходит со статусом; повторный клик снимает', async () => {
    const w = await mountTab()
    const chip = w.find('[data-testid="assessors-chip-needs_replacement"]')
    // число плашки — от сервера (под фильтрами сотрудника и версии)
    expect(chip.text()).toContain('Требует замены · 1')
    expect(w.find('[data-testid="assessors-chip-no_right"]').text()).toContain('Без права разметки · 1')
    await chip.trigger('click')
    await settle()
    expect(lastQuery().status).toBe('needs_replacement')
    expect(w.find('[data-testid="assessors-chip-needs_replacement"]').attributes('aria-pressed')).toBe('true')
    await w.find('[data-testid="assessors-chip-needs_replacement"]').trigger('click')
    await settle()
    expect(lastQuery().status).toBeUndefined()
    // плашка «Есть открытые сессии» — отдельное сужение по версии
    await w.find('[data-testid="assessors-chip-with-open"]').trigger('click')
    await settle()
    expect(lastQuery().open_sessions).toBe(true)
  })

  it('фильтры по оценивающему и версии — поля с вариантами из ответа; запрос несёт выбранные id', async () => {
    const w = await mountTab()
    const vm = w.vm as never as { fEmployee: number | null; fMatrix: number | null
      fStatus: string | null; reload: () => void
      employeeOptions: { value: number; label: string }[]
      matrixOptions: { value: number; label: string }[] }
    expect(vm.employeeOptions.map((o) => o.value)).toEqual([5, 6, 8])
    expect(vm.matrixOptions).toEqual([
      { value: 9, label: 'hard · v1 — готова' }, { value: 7, label: 'soft · v2 — активная' }])
    vm.fEmployee = 6
    vm.fMatrix = 7
    vm.fStatus = 'active'
    vm.reload()
    await settle()
    expect(lastQuery()).toMatchObject({ employee_id: 6, matrix_id: 7, status: 'active' })
  })

  it('действие строки — реестр этой версии на нужном типе (клик → переход с registry и type)', async () => {
    const w = await mountTab()
    await rowOf(w, 'Безправов Безпр').find('[data-testid="assessor-registry-8-9"]').trigger('click')
    expect(routerPush).toHaveBeenCalledWith({
      path: '/admin/schemas/9', query: { registry: '9', type: 'hard' } })
    await rowOf(w, 'Логинов Пётр').find('[data-testid="assessor-registry-5-7"]').trigger('click')
    expect(routerPush).toHaveBeenLastCalledWith({
      path: '/admin/schemas/7', query: { registry: '7', type: 'soft' } })
  })

  it('возврат в раздел (вкладки не перемонтируются) и «Обновить» перечитывают перечень', async () => {
    const w = await mountTab()
    expect(registry).toHaveBeenCalledTimes(1)
    routeMock.path = '/admin/schemas/7'
    await settle()
    expect(registry).toHaveBeenCalledTimes(1)
    routeMock.path = '/admin/assessors'
    await settle()
    expect(registry).toHaveBeenCalledTimes(2)
    await w.find('[data-testid="assessors-refresh"]').trigger('click')
    await settle()
    expect(registry).toHaveBeenCalledTimes(3)
  })

  it('пустой перечень — пустое состояние, не ошибка', async () => {
    registry.mockResolvedValue({ total: 0, items: [], counts: { needs_replacement: 0, no_right: 0, with_open: 0 },
      options: { employees: [], matrices: [] } })
    const w = await mountTab()
    expect(w.text()).toContain('Назначений нет')
  })
})
