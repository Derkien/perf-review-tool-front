import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { enableAutoUnmount, mount, config } from '@vue/test-utils'
import { flushPromises } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import InputNumber from 'primevue/inputnumber'
import { createPinia, setActivePinia } from 'pinia'

// Настройки лимитов пиров (ночь-4, приказ: «лимит вводить не нужно в целом - он
// в пределах разумного будет»): 0 ≤ min ≤ max проверяет клиент — ошибочный набор
// запрос не покидает (Ф1), у полей названа причина. Изменение → уходящий запрос
// с новым значением.
const { putSettings } = vi.hoisted(() => ({
  putSettings: vi.fn(async () => ({})),
}))

const SETTINGS = {
  self_min_ach: 2, self_max_ach: 4, self_max_chars: 300, peers_min: 3, peers_max: 8,
  org_levels: ['Отдел', 'Команда'],
  autocalibration_weights: { peers: 0.4, line: 0.3, functional: 0.1, matrix: 0.1, efficiency: 0.1 },
  raise_rules: {}, leader_assessment: {}, workflow_gates: {}, delegation: {},
  competency_reassessment: {},
}

vi.mock('../src/api/endpoints', () => ({
  adminApi: {
    settings: vi.fn(async () => SETTINGS),
    putSettings,
    users: vi.fn(async () => []),
    permissionsCatalog: vi.fn(async () => ({ roles: [], superuser_role: 'admin',
      permissions: [], matrix: {} })),
    activity: vi.fn(async () => ({ items: [], total: 0, facets: { section: {}, type: {} } })),
    audit: vi.fn(async () => ({ items: [], total: 0, facets: { entity: {}, action: {} } })),
  },
  // «Решения по событиям» и «Схемы переходов» открываются тем же правом или всем
  // вошедшим — панели монтируются вместе со страницей: пустые страницы
  incomingApi: {
    list: vi.fn(async () => []),
    card: vi.fn(async () => ({ id: 1, type: 'staff', filename: 'x.xlsx', status: 'applied',
      author_email: '', rows_total: 0, rows_ok: 0, conflicts_count: 0, created_at: null,
      applied_at: null, events: 0, pending: 0, transitions: 0, audit: 0, summary: '',
      conflicts: [], hr_events: null, decisions: [] })),
  },
  statesApi: {
    catalog: vi.fn(async () => ({ types: [] })),
    transitions: vi.fn(async () => ({ items: [], total: 0, page: 1, page_size: 50, facets: {} })),
  },
  staffApi: { listEmployees: vi.fn(async () => []), orgUnits: vi.fn(async () => []),
    orgLevels: vi.fn(async () => []) },
  assignmentsApi: {},
  adminAssignmentsApi: { list: vi.fn(async () => ({ items: [], total: 0, kind_titles: {},
    counts: { overdue: 0 }, status_counts: {} })) },
  adminSessionsApi: { list: vi.fn(async () => ({ items: [], total: 0,
    counts: { overdue: 0, needs_review: 0, filled: 0, on_approval: 0 }, status_counts: {} })) },
  reassessmentApi: { launches: vi.fn(async () => ({ items: [], status_counts: {} })) },
  notificationsApi: { unreadCount: vi.fn(async () => ({ count: 0 })) },
  deliveryApi: {
    outbox: vi.fn(async () => ({ total: 0, items: [] })),
    kinds: vi.fn(async () => ({ channels: ['inapp'], kinds: [] })),
    notificationRecipients: vi.fn(async () => []),
    notifications: vi.fn(async () => ({ total: 0, items: [], counts: { unread: 0 } })),
  },
  competenciesApi: {
    schemasCoverage: vi.fn(async () => []), schemas: vi.fn(async () => ({ groups: [] })) },
  competencyTypesApi: { all: vi.fn(async () => []) },
  dictionariesApi: { list: vi.fn(async () => []), items: vi.fn(async () => []) },
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))

const pushMock = vi.hoisted(() => vi.fn())
const replaceMock = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({
  useRoute: () => ({ path: '/admin/settings', params: { section: 'settings' }, query: {} }),
  useRouter: () => ({ push: pushMock, replace: replaceMock, back: vi.fn(),
    resolve: vi.fn(() => ({ href: '#' })) }),
  onBeforeRouteUpdate: () => undefined,
  onBeforeRouteLeave: () => undefined,
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import AdminView from '../src/views/AdminView.vue'
import { useAuth } from '../src/stores/auth'

async function mountSettings() {
  setActivePinia(createPinia())
  useAuth().me = { id: 1, email: 'admin@example.com', full_name: 'Админ Админ',
    role: 'admin', roles: ['admin'], permissions: ['ROLE_U_SETTINGS'],
    has_subordinates: false } as never
  const w = mount(AdminView, { global: { stubs: { teleport: true } } })
  await flushPromises()
  return w
}

/** поле лимита: эмулируем ввод числа в InputNumber */
async function setLimit(w: ReturnType<typeof mount>, testid: string, value: number | null) {
  await w.find(`[data-testid="${testid}"]`).findComponent(InputNumber)
    .vm.$emit('update:modelValue', value)
  await flushPromises()
}

enableAutoUnmount(afterEach)

beforeEach(() => {
  vi.clearAllMocks()
})

describe('настройки: лимиты пиров конфигурируемы и проверяемы (ночь-4)', () => {
  it('поля на месте, пояснение называет смысл нижней границы', async () => {
    const w = await mountSettings()
    expect(w.find('[data-testid="settings-peers-min"]').exists()).toBe(true)
    expect(w.find('[data-testid="settings-peers-max"]').exists()).toBe(true)
    expect(w.find('[data-testid="settings-peers-hint"]').text())
      .toContain('нижняя граница — без неё анкету отправить нельзя')
    w.unmount()
  })

  it('изменение минимума — уходящий запрос с новым значением и текущим максимумом', async () => {
    const w = await mountSettings()
    await setLimit(w, 'settings-peers-min', 2)
    expect(putSettings).toHaveBeenCalledWith({ peers_min: 2, peers_max: 8 })
    w.unmount()
  })

  it('изменение максимума — уходящий запрос с новым значением и текущим минимумом', async () => {
    const w = await mountSettings()
    await setLimit(w, 'settings-peers-max', 12)
    expect(putSettings).toHaveBeenCalledWith({ peers_min: 3, peers_max: 12 })
    w.unmount()
  })

  it('минимум больше максимума — запроса нет, причина у полей (Ф1)', async () => {
    const w = await mountSettings()
    await setLimit(w, 'settings-peers-min', 10)
    const err = w.find('[data-testid="settings-peers-error"]')
    expect(err.exists()).toBe(true)
    expect(err.text()).toContain('Минимум пиров не может быть больше максимума')
    expect(putSettings).not.toHaveBeenCalled()
    // исправили максимум — ошибка ушла, запрос пошёл
    await setLimit(w, 'settings-peers-max', 12)
    expect(w.find('[data-testid="settings-peers-error"]').exists()).toBe(false)
    expect(putSettings).toHaveBeenCalledWith({ peers_min: 10, peers_max: 12 })
    w.unmount()
  })

  it('пустое/отрицательное значение — запроса нет, причина названа', async () => {
    const w = await mountSettings()
    await setLimit(w, 'settings-peers-min', null)
    expect(w.find('[data-testid="settings-peers-error"]').text())
      .toContain('Пределы — числа от нуля')
    expect(putSettings).not.toHaveBeenCalled()
    await setLimit(w, 'settings-peers-min', -1)
    expect(w.find('[data-testid="settings-peers-error"]').exists()).toBe(true)
    expect(putSettings).not.toHaveBeenCalled()
    w.unmount()
  })
})
