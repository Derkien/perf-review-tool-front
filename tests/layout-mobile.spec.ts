import { describe, expect, it, vi, afterEach } from 'vitest'
import { mount, config, RouterLinkStub } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

// Выдвижное меню на узком экране (openspec: adaptive-layout): кнопка «Меню» в шапке,
// панель закрывается выбором пункта, Escape и кликом по затемнению; широкий экран —
// колонка без кнопки, как было.
const { pushMock, routeState } = vi.hoisted(() => ({
  pushMock: vi.fn(async () => undefined),
  routeState: { path: '/dashboard', params: {} as Record<string, string>,
    query: {} as Record<string, string> },
}))

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: pushMock }),
  useRoute: () => routeState,
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))
vi.mock('../src/api/endpoints', () => ({
  notificationsApi: { unreadCount: vi.fn(async () => ({ count: 0, open_assignments: 0 })) },
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import AppLayout from '../src/layouts/AppLayout.vue'
import { useAuth } from '../src/stores/auth'

// стаб из tests/setup.ts всегда «широкий» (matches: false) — для узкого экрана
// подменяем на время теста и восстанавливаем
const realMatchMedia = window.matchMedia
function stubMatchMedia(matches: boolean) {
  window.matchMedia = ((query: string) => ({
    matches, media: query, onchange: null,
    addListener: () => undefined, removeListener: () => undefined,
    addEventListener: () => undefined, removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}
afterEach(() => {
  window.matchMedia = realMatchMedia
  document.body.style.overflow = ''
})

function mountLayout() {
  setActivePinia(createPinia())
  useAuth().me = { id: 1, email: 'a@x.ru', full_name: 'Иванов Иван', role: 'admin',
    roles: ['admin'], permissions: ['ROLE_R_DASHBOARD'], has_subordinates: true } as never
  return mount(AppLayout, {
    global: {
      stubs: { teleport: true, RouterView: true, RouterLink: RouterLinkStub },
      config: { globalProperties: { $route: routeState } as never },
    },
  })
}

describe('меню на узком экране — выдвижная панель', () => {
  it('узкий: кнопка «Меню» есть, панель закрыта, затемнения нет', () => {
    stubMatchMedia(true)
    const w = mountLayout()
    expect(w.find('[data-testid="menu-toggle"]').exists()).toBe(true)
    expect(w.find('.sidebar').classes()).not.toContain('open')
    expect(w.find('[data-testid="menu-overlay"]').exists()).toBe(false)
  })

  it('клик по «Меню» открывает панель; тело страницы не прокручивается', async () => {
    stubMatchMedia(true)
    const w = mountLayout()
    await w.find('[data-testid="menu-toggle"]').trigger('click')
    expect(w.find('.sidebar').classes()).toContain('open')
    expect(w.find('[data-testid="menu-overlay"]').exists()).toBe(true)
    expect(document.body.style.overflow).toBe('hidden')
  })

  it('клик по пункту меню закрывает панель', async () => {
    stubMatchMedia(true)
    const w = mountLayout()
    await w.find('[data-testid="menu-toggle"]').trigger('click')
    // активная группа («Обзор») раскрыта — первый её пункт и кликаем
    await w.find('.p-panelmenu-item-content').trigger('click')
    expect(w.find('.sidebar').classes()).not.toContain('open')
    expect(document.body.style.overflow).toBe('')
  })

  it('Escape закрывает панель', async () => {
    stubMatchMedia(true)
    const w = mountLayout()
    await w.find('[data-testid="menu-toggle"]').trigger('click')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await w.vm.$nextTick()
    expect(w.find('.sidebar').classes()).not.toContain('open')
  })

  it('клик по затемнению закрывает панель', async () => {
    stubMatchMedia(true)
    const w = mountLayout()
    await w.find('[data-testid="menu-toggle"]').trigger('click')
    await w.find('[data-testid="menu-overlay"]').trigger('click')
    expect(w.find('.sidebar').classes()).not.toContain('open')
  })

  it('широкий: кнопки «Меню» нет, колонка меню на месте', () => {
    stubMatchMedia(false)
    const w = mountLayout()
    expect(w.find('[data-testid="menu-toggle"]').exists()).toBe(false)
    expect(w.find('.sidebar').exists()).toBe(true)
    expect(w.find('[data-testid="main-menu"]').exists()).toBe(true)
  })
})
