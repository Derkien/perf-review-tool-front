import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { enableAutoUnmount, mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent, h, onMounted } from 'vue'
import { useAuth } from '../src/stores/auth'
import App from '../src/App.vue'

/**
 * Диплинк приёмки под другим пользователем в том же окне (ACCEPTANCE-DEEP-LINKS.md:
 * «вход заново в том же окне»): раздел того же адреса монтируется заново — его данные
 * загружаются под нового пользователя. Live 22.12: админ открывал ссылку «Мои права»
 * после сотрудника и видел права сотрудника; «Моё ревью» Дзюбы — анкету Бэкендова.
 */
vi.mock('../src/api/endpoints', () => ({
  authApi: {
    config: vi.fn(async () => ({ auth_mode: 'dev', keycloak_server_url: '',
      keycloak_realm: '', keycloak_client_id: '' })),
    devToken: vi.fn(async () => 'x'),
    me: vi.fn(),
  },
  postActivity: vi.fn(async () => undefined),
}))
vi.mock('../src/api/client', () => ({
  setUnauthorizedHandler: () => undefined,
  client: { GET: vi.fn(), POST: vi.fn() },
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn(), remove: vi.fn() }) }))

enableAutoUnmount(afterEach)

const user = (email: string) => ({
  id: 1, email, full_name: 'Тест Тестов', role: 'employee', roles: ['employee'],
  permissions: ['ROLE_V_EMPLOYEE_SUBORDINATE'], has_subordinates: false,
})

/** раздел считает монтирования: смена пользователя — новое монтирование того же адреса */
let mounts = 0
const Probe = defineComponent({
  setup() {
    onMounted(() => { mounts++ })
    return () => h('div', 'section')
  },
})

beforeEach(() => {
  localStorage.clear()
  mounts = 0
  setActivePinia(createPinia())
})

describe('корень приложения: раздел монтируется заново при смене пользователя', () => {
  it('вошёл под другим по диплинку — тот же адрес, данные раздела под нового', async () => {
    const auth = useAuth()
    auth.me = user('backendov@itgri.ru')
    const router = createRouter({ history: createMemoryHistory(),
      routes: [{ path: '/:pathMatch(.*)*', component: Probe }] })
    await router.push('/my-rights')
    mount(App, { global: { plugins: [router] } })
    await flushPromises()
    expect(mounts).toBe(1)

    // devLogin по диплинку: токен и me нового пользователя, адрес раздела тот же
    auth.me = user('dziuba@itgri.ru')
    await flushPromises()
    expect(mounts, 'раздел смонтирован заново под нового пользователя').toBe(2)

    // тот же пользователь, обновились права (сняли/выдали роль без перелогина) — раздел жив
    auth.me = { ...user('dziuba@itgri.ru'), permissions: [] }
    await flushPromises()
    expect(mounts, 'тот же пользователь — без перемонтирования').toBe(2)
  })
})
