import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('../src/api/endpoints', () => ({
  reviewsApi: { cycles: vi.fn(async () => [{ id: 3, name: 'Цикл осень', stage: 'calibration' }]) },
  adminApi: { users: vi.fn(async () => [{ id: 2, full_name: 'Лидеров Лид', email: 'l@itgri.ru' }]) },
  calibrationApi: {
    sessions: vi.fn(async () => [
      { id: 5, title: 'Сессия бэкенд', group: 'backend', status: 'voting',
        items_final: 2, items_total: 5, host: 'Лидеров Лид' },
      { id: 6, title: 'Сессия фронтенд', group: 'frontend', status: 'closed',
        items_final: 4, items_total: 4, host: 'Другов Друг' },
    ]),
    createSession: vi.fn(async () => ({ id: 9 })),
    aiExport: vi.fn(async () => new Blob(['x'])),
    aiImport: vi.fn(async () => ({ imported: 1, conflicts: [] })),
  },
  trackAction: vi.fn(),
}))
const { routerPush } = await vi.hoisted(() => ({ routerPush: vi.fn(async () => undefined) }))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: routerPush }),
  useRoute: () => ({ path: '/calibration' }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import CalibrationListView from '../src/views/CalibrationListView.vue'
import { calibrationApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'

async function settle(ms = 20) { await new Promise((r) => setTimeout(r, ms)) }

function mountPage() {
  setActivePinia(createPinia())
  useAuth().me = {
    id: 1, email: 'a@itgri.ru', full_name: 'A', role: 'admin', roles: ['admin'],
    permissions: ['ROLE_C_CALIBRATION', 'ROLE_R_USERS'], has_subordinates: false,
  } as any
  return mount(CalibrationListView, { global: { stubs: { teleport: true } } })
}

describe('CalibrationListView: единый формат таблиц (02-TABLES)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('строка — не кнопка: клик по строке не ведёт в сессию, открытие иконкой в «Действиях»', async () => {
    const w = mountPage()
    await settle()
    await w.find('[data-testid="calibration"] tbody tr').trigger('click')
    expect(routerPush).not.toHaveBeenCalled()
    await w.find('[data-testid="calibration-open-5"]').trigger('click')
    expect(routerPush).toHaveBeenCalledWith('/calibration/5')
  })

  it('колонки с данными sortable; «Действия» — нет', async () => {
    const w = mountPage()
    await settle()
    expect(w.findAll('[data-testid="calibration"] th[data-p-sortable-column="true"]').map((c) => c.text().trim()))
      .toEqual(['Сессия', 'Группа', 'Статус', 'Прогресс', 'Ведущий'])
    const headers = w.findAll('[data-testid="calibration"] th').map((c) => c.text().trim())
    expect(headers).toContain('Действия')
  })

  it('селект цикла — фильтр внутри блока фильтров таблицы; форма создания — вне его', async () => {
    const w = mountPage()
    await settle()
    const filters = w.find('[data-testid="calibration"] .app-table-filters')
    expect(filters.exists()).toBe(true)
    expect(filters.find('[data-testid="calibration-cycle-filter"]').exists()).toBe(true)
    // форма создания (группа, ведущий, кнопка) — не фильтры, вне блока; в блоке —
    // только дефолтная «Скачать таблицу» (у каждой таблицы, ui-rules-guard)
    expect(filters.findAll('button').map((b) => b.attributes('data-testid'))).toEqual(['table-export'])
    expect(w.find('.head-actions button').exists()).toBe(true)
  })

  it('смена цикла в фильтре перечитывает список', async () => {
    const w = mountPage()
    await settle()
    ;(calibrationApi.sessions as ReturnType<typeof vi.fn>).mockClear()
    ;(w.vm as any).cycleId = 7
    await (w.vm as any).loadSessions()
    expect(calibrationApi.sessions).toHaveBeenCalledWith(7)
  })
})
