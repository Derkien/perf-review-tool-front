import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config, RouterLinkStub } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

// «Переходы» из вкладки ревью (entity-state-transitions-journal D9): история
// селф-ревью с правками и решением руководителя — в журнале раздела «Стейт-машины»
const result = {
  cycle: { id: 3, name: 'Цикл 2026', stage: 'closed' },
  grade_at_review: 'R2', comp_summary: { hard: 7.5, soft: 6.1 },
  achievements_table: [], self_review: null as null | {
    id: number; achievements: { text: string }[]; status: string
    edit_log: never[]; can_edit: boolean; can_request_edit: boolean
  },
  peer_stats: null, manager_reviews: [], leader_assessments: [], decision: null,
}

vi.mock('../src/api/endpoints', () => ({
  reviewsApi: {
    cycles: vi.fn(async () => [{ id: 3, name: 'Цикл 2026', period_end: null, stage: 'closed' }]),
    result: vi.fn(async () => result),
    requestSelfEdit: vi.fn(),
  },
  competenciesApi: { radar: vi.fn(async () => null) },
}))
vi.mock('vue-router', () => ({
  useRoute: () => ({ params: {}, query: {} }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import ReviewTab from '../src/components/ReviewTab.vue'
import { useAuth } from '../src/stores/auth'
import { useEntityTransitions } from '../src/composables/useEntityTransitions'

async function settle(ms = 20) { await new Promise((r) => setTimeout(r, ms)) }

const LIMITS = { self_min_ach: 3, self_max_ach: 5, self_max_chars: 1000, peers_min: 2, peers_max: 3,
                 grades: [], letter_words: {}, eff_param_labels: {} }

function mountTab(perms: string[]) {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = {
    id: 1, email: 'a@x.ru', full_name: 'A', role: 'line-manager', roles: ['line-manager'],
    permissions: perms, has_subordinates: true,
  } as never
  return mount(ReviewTab, {
    props: { employeeId: 5, limits: LIMITS },
    global: { stubs: { teleport: true, RouterLink: RouterLinkStub, RadarChart: true } },
  })
}

describe('ReviewTab: «Переходы» селф-ревью — за правом ROLE_R_AUDIT', () => {
  beforeEach(() => { vi.clearAllMocks(); useEntityTransitions().state.value = null })

  it('с правом — клик открывает окно переходов этого селф-ревью (не страницу), без права — ссылки нет', async () => {
    result.self_review = { id: 42, achievements: [], status: 'submitted',
                           edit_log: [], can_edit: false, can_request_edit: true }
    const no = mountTab(['ROLE_V_REVIEW_RESULT'])
    await settle()
    expect(no.find('[data-testid="self-review-transitions-link"]').exists()).toBe(false)
    no.unmount()
    const yes = mountTab(['ROLE_V_REVIEW_RESULT', 'ROLE_R_AUDIT'])
    await settle()
    await yes.find('[data-testid="self-review-transitions-link"]').trigger('click')
    // синглтон окна получил именно это селф-ревью
    expect(useEntityTransitions().state.value).toEqual({ entityType: 'self_review', entityId: 42 })
  })

  it('селф-ревью не отправлялось — ссылки нет даже с правом (сущности нет)', async () => {
    result.self_review = null
    const w = mountTab(['ROLE_V_REVIEW_RESULT', 'ROLE_R_AUDIT'])
    await settle()
    expect(w.find('[data-testid="self-review-transitions-link"]').exists()).toBe(false)
  })

  it('фильтр достижений (Т2): поиск по тексту сужает таблицу, снятие возвращает', async () => {
    result.achievements_table = [
      { text: 'Выкатил релиз в срок', self_rating: 5, peer_avg: 4.5, peer_letter: 'B', manager_avg: 4, manager_letter: 'B' },
      { text: 'Наставничество над джуном', self_rating: 4, peer_avg: null, peer_letter: null, manager_avg: null, manager_letter: null },
    ] as never[]
    const w = mountTab(['ROLE_V_REVIEW_RESULT'])
    await settle()
    const table = w.find('.app-table')
    expect(table.findAll('tbody tr')).toHaveLength(2)
    await w.find('[data-testid="achievements-q"]').setValue('наставничество')
    expect(table.findAll('tbody tr')).toHaveLength(1)
    expect(table.text()).toContain('Наставничество')
    expect(table.text()).not.toContain('Выкатил релиз')
    await w.find('[data-testid="achievements-q"]').setValue('')
    expect(table.findAll('tbody tr')).toHaveLength(2)
  })
})
