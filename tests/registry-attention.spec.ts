import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config, RouterLinkStub } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

// значок нерешённых вопросов реестра, подсветка проблемных версий в «Матрицах» и
// переход по ?attention=1 (change competency-assessor-reconfirmation, design реш. 5).
// Мокается только API-слой; адрес — как настоящий route (страница читает ?attention)
const { pushMock, replaceMock, routeState, counters, overview } = vi.hoisted(() => {
  const v = (id: number, version: number, status: string, extra: Record<string, unknown> = {}) =>
    ({ id, version, status, items_count: 4, created_at: '2026-11-01T10:00:00', activated_at: null,
      assessors: [], ...extra })
  return {
    pushMock: vi.fn(async () => undefined),
    replaceMock: vi.fn(async () => undefined),
    routeState: { path: '/admin', params: {} as Record<string, string>,
      query: {} as Record<string, string> },
    counters: { value: { count: 0, open_assignments: 0, registry_attention: 0 } },
    overview: { groups: [
      { key: 'soft|backend', type_code: 'soft', specialty: 'Backend-разработчик', has_draft: false,
        attention: true, versions: [v(31, 1, 'active', { attention: {
          needs_replacement: [5], no_right: [], types_without_assessor: ['soft'] } })] },
      { key: 'hard|frontend', type_code: 'hard', specialty: 'Frontend-разработчик', has_draft: false,
        attention: false, versions: [v(41, 1, 'active')] },
    ] },
  }
})

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
  useRoute: () => routeState,
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))
vi.mock('../src/api/endpoints', () => ({
  trackAction: vi.fn(),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
  competencyTypesApi: { all: vi.fn(async () => []) },
  notificationsApi: { unreadCount: vi.fn(async () => ({ ...counters.value })) },
  competenciesApi: {
    schemas: vi.fn(async () => structuredClone(overview)),
    schemasCoverage: vi.fn(async () => []),
    schemaReadiness: vi.fn(async () => ({
      checks: { items_imported: true, norms_filled: true, assessors_assigned: false,
        no_fired_assessors: false },
      ready: false, types: ['soft'],
      assessors: { soft: [
        { employee_id: 5, name: 'Логинов Пётр', email: 'l@itgri.ru', active: false,
          needs_replacement: true, removable: true, stuck_sessions: 0, restorable: 0 },
        { employee_id: 6, name: 'Смирнов Сергей', email: 's@itgri.ru', active: true,
          needs_replacement: false, removable: true, stuck_sessions: 0, restorable: 0 }] },
      attention: { needs_replacement: [5], no_right: [], types_without_assessor: ['soft'] },
      open_sessions: [], candidates: {}, unfinished_assignments: 0 })),
  },
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import AppLayout from '../src/layouts/AppLayout.vue'
import CompetencyMatrixCard from '../src/components/CompetencyMatrixCard.vue'
import CompetencySchemasTab from '../src/components/CompetencySchemasTab.vue'
import { useAuth } from '../src/stores/auth'

async function settle(ms = 30) {
  await new Promise((r) => setTimeout(r, ms))
}

function setAuth(perms: string[]) {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = { id: 1, email: 'a@x.ru', full_name: 'A', role: 'cto', roles: ['cto'],
    permissions: perms, has_subordinates: true } as any
  return auth
}

beforeEach(() => {
  vi.clearAllMocks()
  counters.value = { count: 0, open_assignments: 0, registry_attention: 0 }
  routeState.path = '/dashboard'
  routeState.query = {}
})

describe('значок нерешённых вопросов реестра в меню (change ui-rules-guard: единое меню)', () => {
  // шаблон читает $route из глобальных свойств
  function mountLayout(perms: string[]) {
    setAuth(perms)
    return mount(AppLayout, {
      global: {
        stubs: { teleport: true, RouterView: true, RouterLink: RouterLinkStub },
        config: { globalProperties: { $route: routeState } as never },
      },
    })
  }
  const matrixItem = (w: ReturnType<typeof mountLayout>) =>
    w.findAll('[role="treeitem"]').find((li) => li.attributes('aria-label') === 'Матрицы компетенций')!

  it('число проблемных версий — значком у «Матриц компетенций»; вход ведёт к проблемным матрицам', async () => {
    counters.value.registry_attention = 2
    const w = mountLayout(['ROLE_U_COMPETENCY_MATRIX'])
    await settle()
    const badge = w.find('.menu-badge')
    expect(badge.exists()).toBe(true)
    expect(badge.text()).toBe('2')
    await matrixItem(w).find('.p-panelmenu-item-content').trigger('click')
    expect(pushMock).toHaveBeenCalledWith('/admin/schemas?attention=1')
  })

  it('проблем нет — значка нет, пункт ведёт на обычный реестр', async () => {
    const w = mountLayout(['ROLE_U_COMPETENCY_MATRIX'])
    await settle()
    expect(w.find('.menu-badge').exists()).toBe(false)
    await matrixItem(w).find('.p-panelmenu-item-content').trigger('click')
    expect(pushMock).toHaveBeenCalledWith('/admin/schemas')
  })

  it('без права управления матрицами значка нет — даже если счётчик пришёл', async () => {
    counters.value.registry_attention = 2
    const w = mountLayout(['ROLE_R_USERS'])
    await settle()
    expect(w.find('.menu-badge').exists()).toBe(false)
  })
})

describe('«Матрицы компетенций»: подсветка проблемных версий и ?attention=1', () => {
  const mountTab = async () => {
    const w = mount(CompetencySchemasTab, { global: { stubs: { teleport: true, RouterLink: RouterLinkStub } } })
    await settle()
    await settle()
    return w
  }
  type Wrapper = Awaited<ReturnType<typeof mountTab>>
  const rows = (w: Wrapper) =>
    w.findAll('[data-testid="schemas-table"] tbody tr')
    .filter((r) => r.find('[data-testid="matrix-open-hard-Frontend-разработчик"]').exists()
      || r.find('[data-testid="matrix-open-soft-Backend-разработчик"]').exists())

  it('версия с проблемным реестром подсвечена и помечена; «Открыть» ведёт в карточку этой версии', async () => {
    const w = await mountTab()
    const all = rows(w)
    expect(all).toHaveLength(2)
    const problem = all.find((r) => r.text().includes('Backend-разработчик'))!
    const fine = all.find((r) => r.text().includes('Frontend-разработчик'))!
    expect(problem.classes()).toContain('row-attention')
    expect(problem.find('[data-testid="matrix-attention"]').text()).toBe('реестр требует внимания')
    expect(fine.classes()).not.toContain('row-attention')
    expect(fine.find('[data-testid="matrix-attention"]').exists()).toBe(false)
    await problem.find('[data-testid="matrix-open-soft-Backend-разработчик"]').trigger('click')
    expect(pushMock).toHaveBeenCalledWith({ path: '/admin/schemas/31', query: { attention: '1' } })
    await fine.find('[data-testid="matrix-open-hard-Frontend-разработчик"]').trigger('click')
    expect(pushMock).toHaveBeenCalledWith('/admin/schemas/41')
  })

  it('?attention=1 (значок, уведомление «требует замены»): реестр сразу показан проблемными строками', async () => {
    routeState.query = { attention: '1' }
    const w = await mountTab()
    const all = rows(w)
    expect(all).toHaveLength(1)
    expect(all[0]!.text()).toContain('Backend-разработчик')
    expect(all[0]!.classes()).toContain('row-attention')
  })

  it('снятие плашки убирает параметр из адреса — обновление не возвращает фильтр', async () => {
    routeState.query = { attention: '1' }
    const w = await mountTab()
    await w.find('[data-testid="fchip-attention"]').trigger('click')
    await settle()
    expect(rows(w)).toHaveLength(2)
    expect(replaceMock).toHaveBeenCalledWith({ path: routeState.path, query: { attention: undefined } })
  })
})

describe('карточка матрицы: версия и строки реестра, требующие внимания', () => {
  const mountCard = async () => {
    setAuth(['ROLE_U_COMPETENCY_MATRIX'])
    const w = mount(CompetencyMatrixCard, {
      props: { matrixId: 31 },
      global: { stubs: { teleport: true, RadarChart: true, RouterLink: RouterLinkStub } } })
    await settle()
    return w
  }

  it('версия с проблемным реестром подсвечена и помечена; строки-причины — в реестре', async () => {
    const w = await mountCard()
    const row = w.findAll('[data-testid="matrix-versions"] tbody tr')
      .find((r) => r.find('[data-testid="schema-status"]').exists())!
    expect(row.classes()).toContain('row-attention')
    expect(row.find('[data-testid="version-attention"]').text()).toBe('реестр требует внимания')
    await row.find('[data-testid="version-assessors"]').trigger('click')
    await settle()
    const registry = w.findAll('[data-testid="assessors-dialog"] tbody tr')
    expect(registry).toHaveLength(2)
    // причина внимания — ответственный «требует замены»: его строка подсвечена
    expect(registry[0]!.text()).toContain('Логинов Пётр')
    expect(registry[0]!.classes()).toContain('row-attention')
    expect(registry[1]!.classes()).not.toContain('row-attention')
  })

  it('?attention=1 открывает реестр требующей внимания версии и расходуется', async () => {
    routeState.query = { attention: '1' }
    const w = await mountCard()
    expect(w.find('[data-testid="assessors-dialog"]').exists()).toBe(true)
    expect(w.find('[data-testid="assessors-dialog"]').text()).toContain('Ответственные · Backend-разработчик · v1')
    expect(replaceMock).toHaveBeenCalledWith({ query: { registry: undefined, attention: undefined } })
  })
})
