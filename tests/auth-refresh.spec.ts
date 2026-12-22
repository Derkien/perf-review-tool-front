import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { enableAutoUnmount, mount, config } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { useAuth, installSessionWatch } from '../src/stores/auth'
import App from '../src/App.vue'

// <router-view /> в корне без роутера — предупреждение резолва, тестам не помеха
config.global.config.warnHandler = () => undefined

/**
 * Снятие/выдача роли — без перелогина (приказ 22.12, order:92: «сняли роль - страницу
 * чувак обновил, всё, хуяк, пропало, разлогинивать пользователя не хотелось бы»):
 * /auth/me перечитывается при возврате в вкладку (focus/visibilitychange) — меню,
 * маршруты и can() перестраиваются на свежих правах. Права живут в БД (dev/keycloak:
 * resolve_permissions по ролям, матрица в app_settings) — перечитывание me их
 * подхватывает; формат токена не меняется. Навигационную сторону перечитывания
 * (перед входом на закрытый адрес) гонит router.spec.ts.
 */
const h = vi.hoisted(() => ({
  me: vi.fn(async () => ({
    id: 1, email: 'a@example.com', full_name: 'A', role: 'admin', roles: ['admin'],
    permissions: ['ROLE_R_DASHBOARD', 'ROLE_R_USERS'], has_subordinates: false,
  })),
}))

vi.mock('../src/api/endpoints', () => ({
  authApi: {
    config: vi.fn(async () => ({ auth_mode: 'dev', keycloak_server_url: '',
      keycloak_realm: '', keycloak_client_id: '' })),
    devToken: vi.fn(async () => 'x'),
    me: h.me,
  },
}))

vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn(), remove: vi.fn() }) }))

const config_ = { global: { plugins: [[PrimeVue, { theme: { preset: Aura } }]] } } as const

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

enableAutoUnmount(afterEach)

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  h.me.mockClear()
})

function meWith(perms: string[]) {
  return {
    id: 1, email: 'a@example.com', full_name: 'A', role: 'admin', roles: ['admin'],
    permissions: perms, has_subordinates: false,
  }
}

describe('auth.refreshMe: свежие права без перелогина', () => {
  it('сняли право: перечитанный me перестраивает can(), хранилище обновлено', async () => {
    const auth = useAuth()
    auth.me = meWith(['ROLE_R_DASHBOARD', 'ROLE_R_USERS']) as never
    h.me.mockResolvedValueOnce(meWith(['ROLE_R_DASHBOARD']) as never)
    await auth.refreshMe()
    expect(h.me).toHaveBeenCalledTimes(1)
    expect(auth.can('ROLE_R_USERS')).toBe(false)
    expect(auth.can('ROLE_R_DASHBOARD')).toBe(true)
    expect(JSON.parse(localStorage.getItem('me') || '{}')).toMatchObject({ role: 'admin' })
  })

  it('не вошедшему перечитывать нечего: /auth/me не запрошен', async () => {
    const auth = useAuth()
    expect(auth.isAuthed).toBe(false)
    await auth.refreshMe()
    expect(h.me).not.toHaveBeenCalled()
  })

  it('сбой сети при перечитывании сессию не рвёт (разлогин — только 401, его дропает client)', async () => {
    const auth = useAuth()
    auth.me = meWith(['ROLE_R_DASHBOARD']) as never
    h.me.mockRejectedValueOnce(new Error('сеть недоступна'))
    await auth.refreshMe()
    expect(auth.isAuthed).toBe(true)
    expect(auth.can('ROLE_R_DASHBOARD')).toBe(true)
  })
})

describe('возврат в вкладку — me перечитан (focus/visibilitychange)', () => {
  it('возврат фокусом в окно: /auth/me запрошен, права обновились', async () => {
    const auth = useAuth()
    auth.me = meWith(['ROLE_R_DASHBOARD', 'ROLE_R_USERS']) as never
    h.me.mockResolvedValue(meWith(['ROLE_R_DASHBOARD']) as never)
    installSessionWatch()
    window.dispatchEvent(new Event('focus'))
    await settle()
    expect(h.me).toHaveBeenCalled()
    expect(auth.can('ROLE_R_USERS')).toBe(false)
  })

  it('возврат по visibilitychange (переключение вкладки браузера): /auth/me запрошен', async () => {
    const auth = useAuth()
    auth.me = meWith(['ROLE_R_DASHBOARD']) as never
    installSessionWatch()
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    await settle()
    expect(h.me).toHaveBeenCalled()
    expect(auth.isAuthed).toBe(true)
  })

  it('слушатели ставятся точкой входа (App.vue) — монтирование приложения не падает', async () => {
    const auth = useAuth()
    auth.me = meWith(['ROLE_R_DASHBOARD']) as never
    mount(App, config_ as never)
    await settle()
    window.dispatchEvent(new Event('focus'))
    await settle()
    expect(h.me).toHaveBeenCalled()
  })
})
