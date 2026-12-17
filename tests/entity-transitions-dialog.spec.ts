import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config, RouterLinkStub } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import { h } from 'vue'

// Окно переходов сущности (entity-state-transitions-journal, D20): ссылка «Переходы»
// в карточках открывает окно поверх страницы, не страницу. Мокается только API-слой:
// клик проверяется по уходящему запросу с точными аргументами (тип и номер сущности).
const { statesMock } = vi.hoisted(() => ({
  statesMock: {
    catalog: vi.fn(async () => ({ types: [{
      type: 'assessment_session', title: 'Ассесмент-сессия', description: '',
      places: [{ name: 'open', label: 'в работе', description: '' }],
      transitions: [{ name: 'launch', label: 'Запустить сессию', from: [], to: 'open',
        birth_places: [] }],
    }] })),
    transitions: vi.fn(async () => ({
      items: [{ id: 5, entity_type: 'assessment_session', entity_id: 21, entity_title: 'Дзюба Владимир',
                transition: 'launch', from_state: null, to_state: 'open', actor_user_id: 3,
                actor_name: 'Гриценко Ольга', created_at: '2026-12-17T10:05:00',
                reason_code: null, reason_text: null, context: {} }],
      total: 1, page: 1, page_size: 50,
      facets: { entity_type: { assessment_session: 1 }, transition: { launch: 1 },
                actor: { system: 0, user: 1 }, period: { 7: 1, 30: 1 } },
    })),
  },
}))
vi.mock('../src/api/endpoints', () => ({ statesApi: statesMock }))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import EntityTransitionsDialog from '../src/components/EntityTransitionsDialog.vue'
import EntityTransitionsLink from '../src/components/EntityTransitionsLink.vue'
import { _resetMachinesCatalog } from '../src/composables/useMachinesCatalog'
import { useEntityTransitions } from '../src/composables/useEntityTransitions'
import { useAuth } from '../src/stores/auth'

const TO = { entityType: 'assessment_session', entityId: 21 }
/** аргументы уходящего запроса журнала — тип и номер именно этой сущности */
const REQUEST = { entity_type: 'assessment_session', entity_id: 21 }

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

function setAuth(perms: string[]) {
  setActivePinia(createPinia())
  useAuth().me = {
    id: 1, email: 'a@x.ru', full_name: 'A', role: 'admin', roles: ['admin'],
    permissions: perms, has_subordinates: true,
  } as never
}

/** карточка со ссылкой + единственное окно (как в AppLayout) */
function mountHost(testid = 'card-link') {
  return mount({
    render: () => h('div', [
      h(EntityTransitionsLink, { to: TO, testid }),
      h(EntityTransitionsDialog),
    ]),
  }, { global: { stubs: { teleport: true, RouterLink: RouterLinkStub } } })
}

const live: ReturnType<typeof mountHost>[] = []
beforeEach(() => {
  for (const w of live.splice(0)) w.unmount()
  vi.clearAllMocks()
  _resetMachinesCatalog()
  useEntityTransitions().state.value = null
})

describe('окно переходов сущности', () => {
  it('клик по «Переходы»: окно с журналом только этой сущности — запрос с её типом и номером', async () => {
    setAuth(['ROLE_R_AUDIT'])
    const w = mountHost()
    live.push(w)
    expect(w.find('[data-testid="entity-transitions-dialog"]').exists()).toBe(false)
    expect(statesMock.transitions).not.toHaveBeenCalled()
    await w.find(`[data-testid="card-link"]`).trigger('click')
    await settle()
    expect(w.find('[data-testid="entity-transitions-dialog"]').exists()).toBe(true)
    // заголовок собирает само окно: тип — из каталога машин
    expect(w.find('[data-testid="entity-transitions-dialog"]').text()).toContain('Переходы · Ассесмент-сессия #21')
    expect(statesMock.transitions).toHaveBeenLastCalledWith(expect.objectContaining(REQUEST))
    // колонки «Сущности» нет — кто это, сказано строкой над таблицей
    const journal = w.find('[data-testid="entity-journal"]')
    expect(journal.text()).toContain('Дзюба Владимир · #21')
    expect(journal.text()).not.toContain('Сущность')
    expect(journal.find('[data-testid="sm-filter-type"]').exists()).toBe(false)
    expect(journal.find('[data-testid="sm-entity-chip"]').exists()).toBe(false)
    expect(journal.find('[data-testid="entity-journal-row-5"]').text()).toContain('17.12.2026 10:05')
    // код перехода подписан из каталога
    expect(journal.text()).toContain('Запустить сессию')
  })

  it('ссылка на раздел журнала — в соседней вкладке, с типом и номером этой сущности', async () => {
    setAuth(['ROLE_R_AUDIT'])
    const w = mountHost()
    live.push(w)
    await w.find('[data-testid="card-link"]').trigger('click')
    await settle()
    const link = w.find('[data-testid="entity-journal-link"]')
    expect(link.text()).toContain('Все переходы сущности в разделе «Журнал переходов»')
    const stub = w.findAllComponents(RouterLinkStub).find((c) => c.attributes('data-testid') === 'entity-journal-link')!
    expect(stub.props('to')).toEqual({
      path: '/admin/transitions-journal',
      query: { entity_type: 'assessment_session', entity_id: '21' },
    })
    expect(link.attributes('target')).toBe('_blank')
  })

  it('закрытие окна освобождает сущность; другая сущность — другой запрос', async () => {
    setAuth(['ROLE_R_AUDIT'])
    const w = mountHost()
    live.push(w)
    const { state } = useEntityTransitions()
    await w.find('[data-testid="card-link"]').trigger('click')
    await settle()
    await w.find('[data-testid="entity-transitions-dialog"] .p-dialog-close-button').trigger('click')
    await settle()
    expect(state.value).toBeNull()
    expect(w.find('[data-testid="entity-journal"]').exists()).toBe(false)
    state.value = { entityType: 'assignment_launch', entityId: 11 }
    await settle()
    expect(w.find('[data-testid="entity-transitions-dialog"]').text()).toContain('assignment_launch #11')
    expect(statesMock.transitions).toHaveBeenLastCalledWith(
      expect.objectContaining({ entity_type: 'assignment_launch', entity_id: 11 }))
  })

  it('без права чтения журнала ссылки нет, окна и запроса нет', async () => {
    setAuth(['ROLE_U_SETTINGS'])
    const w = mountHost()
    live.push(w)
    expect(w.find('[data-testid="card-link"]').exists()).toBe(false)
    expect(w.find('[data-testid="entity-transitions-dialog"]').exists()).toBe(false)
    expect(statesMock.transitions).not.toHaveBeenCalled()
    expect(statesMock.catalog).not.toHaveBeenCalled()
  })
})
