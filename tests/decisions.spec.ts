import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

const rows = [
  { id: 1, employee: 'Дзюба Владимир', grade: 'Основной 1', salary: 100000, final_rating: 'B',
    decision: 'raise-now', target_grade: null, target_salary: null, raise_pct: 10,
    warnings: ['оклад выше лимита'] },
  { id: 2, employee: 'Алексеев Ал', grade: 'Младший', salary: 60000, final_rating: 'C',
    decision: 'keep', target_grade: null, target_salary: null, raise_pct: null,
    warnings: [] },
]

vi.mock('../src/api/endpoints', () => ({
  reviewsApi: {
    publicSettings: vi.fn(async () => ({ grades: ['Младший', 'Основной 1', 'Старший 1'] })),
    cycles: vi.fn(async () => [{ id: 3, name: 'Цикл осень', stage: 'decision' }]),
  },
  staffApi: { listEmployees: vi.fn(async () => []) },
  decisionsApi: {
    list: vi.fn(async () => rows),
    budget: vi.fn(async () => ({ total_fot: 1000, planned_increase: 10, limit: 100,
                                 headroom: 90, within_budget: true })),
    patch: vi.fn(async () => ({ warnings: [] })),
    create: vi.fn(async () => ({ id: 3 })),
    exportDecisions: vi.fn(async () => new Blob(['x'])),
  },
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))
// адрес — мок: выбранный цикл живёт в адресе (ссылка-число гайда стадии, Т5)
const { routeMock, routerReplace } = vi.hoisted(() => ({
  routeMock: { query: {} as Record<string, string> },
  routerReplace: vi.fn(async () => undefined),
}))
vi.mock('vue-router', () => ({
  useRoute: () => routeMock,
  useRouter: () => ({ push: vi.fn(), replace: routerReplace }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import DecisionsView from '../src/views/DecisionsView.vue'
import { decisionsApi, reviewsApi } from '../src/api/endpoints'

async function settle(ms = 20) { await new Promise((r) => setTimeout(r, ms)) }

function mountPage() {
  setActivePinia(createPinia())
  return mount(DecisionsView, { global: { stubs: { teleport: true } } })
}

describe('DecisionsView: единый формат таблиц (02-TABLES)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('селектор цикла — фильтр внутри блока фильтров таблицы', async () => {
    const w = mountPage()
    await settle()
    const filters = w.find('[data-testid="decisions"] .app-table-filters')
    expect(filters.exists()).toBe(true)
    expect(filters.find('[data-testid="decisions-cycle-filter"]').exists()).toBe(true)
    expect(w.find('.head [data-testid="decisions-cycle-filter"]').exists()).toBe(false)
  })

  it('ссылка-число гайда цикла (?cycle_id=N): открыт цикл из адреса, а не первый активный; выбор живёт в адресе (Т5)', async () => {
    vi.mocked(reviewsApi.cycles).mockResolvedValueOnce([
      { id: 5, name: 'Цикл весна', stage: 'decision' },
      { id: 3, name: 'Цикл осень', stage: 'decision' }] as never)
    routeMock.query = { cycle_id: '3' }
    const w = mountPage()
    await settle()
    expect(decisionsApi.list).toHaveBeenCalledWith(3)
    expect(routerReplace).toHaveBeenLastCalledWith({ query: { cycle_id: '3' } }) // строка адреса
    routeMock.query = {}
  })

  it('колонки с данными sortable; заголовок «Риск» с тултипом вместо «⚠»', async () => {
    const w = mountPage()
    await settle()
    expect(w.findAll('[data-testid="decisions"] th[data-p-sortable-column="true"]').map((c) => c.text().trim()))
      .toEqual(['Сотрудник', 'Грейд', 'Оклад', 'Оценка', 'Решение', 'Целевой грейд',
                'Целевая ЗП', 'Рейз %', 'Риск'])
    expect(w.find('[data-testid="decisions"] thead').text()).not.toContain('⚠')
    // сортировка «Риска» — по числу предупреждений строки
    const risk = (w.vm as any).decisions as any[]
    expect(risk[0].warnings_count).toBe(1)
    expect(risk[1].warnings_count).toBe(0)
  })

  it('cell-редактирование сохранено: правка строки уходит в patch с её id', async () => {
    const w = mountPage()
    await settle()
    const vm: any = w.vm
    const row = { ...rows[0] }
    row.final_rating = 'A'
    await vm.patch(row)
    expect(decisionsApi.patch).toHaveBeenCalledWith(1,
      expect.objectContaining({ final_rating: 'A' }))
  })
})
