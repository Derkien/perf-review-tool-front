import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

// диплинк приёмки через настоящий роутер (правило П6): guard вызывает resolveDeepLink
// до проверок авторизации. Юнит-тесты разбора — deep-link.spec.ts; здесь — проводка.

const { devToken, me, config } = vi.hoisted(() => ({
  devToken: vi.fn(),
  me: vi.fn(),
  config: vi.fn(async () => ({ auth_mode: 'dev' })),
}))
vi.mock('../src/api/endpoints', () => ({
  authApi: { devToken, me, config },
  competenciesApi: { sessionGoals: vi.fn(async () => []), schemasCoverage: vi.fn(async () => []) },
  incomingApi: { card: vi.fn(async () => ({ id: 12, type: 'staff' })) },
  postActivity: vi.fn(async () => undefined),
}))
vi.mock('../src/api/client', () => ({
  setUnauthorizedHandler: () => undefined,
  client: { GET: vi.fn(), POST: vi.fn() },
}))

import { useAuth } from '../src/stores/auth'
import router from '../src/router'

type User = { id: number; email: string; full_name: string; role: string; roles: string[];
  permissions: string[]; has_subordinates: boolean }

/** права, которыми открывается адрес (мета маршрута) — мок отвечает me «способного» пользователя */
function permsOf(path: string): string[] {
  const perm = router.resolve(path).meta.perm as string | string[] | undefined
  return ['ROLE_R_DASHBOARD', ...(Array.isArray(perm) ? perm : perm ? [perm] : [])]
}

const userOf = (email: string, role: string, permissions = ['ROLE_V_EMPLOYEE_SUBORDINATE']): User => ({
  id: 1, email, full_name: 'Тест Тестов', role, roles: [role], permissions, has_subordinates: false,
})

/** вход по диплинку: сервер выдаёт токен и me запрошенного пользователя */
function serverKnows(users: User[]) {
  devToken.mockImplementation(async (email: string) => `token-${email}`)
  me.mockImplementation(async () => {
    const token = localStorage.getItem('token') ?? ''
    const email = token.replace(/^token-/, '')
    return users.find((u) => u.email === email) ?? userOf(email, 'employee')
  })
}

const hash = () => router.currentRoute.value.fullPath

describe('диплинк приёмки — проводка в guard роутера', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('не вошедший открывает ссылку → вход под пользователем ссылки и раздел ссылки', async () => {
    serverKnows([userOf('backendov_b_b@itgri.ru', 'employee')])
    const auth = useAuth()
    await router.push('/login?as=backendov_b_b@itgri.ru&role=employee&redirect=%2Fassessments')
    expect(devToken).toHaveBeenCalledWith('backendov_b_b@itgri.ru', 'employee')
    expect(auth.me?.email).toBe('backendov_b_b@itgri.ru')
    expect(hash()).toBe('/assessments')
  })

  it('вошедший под другим пользователем открывает ссылку → вход заново, раздел ссылки', async () => {
    serverKnows([userOf('backendov_b_b@itgri.ru', 'employee'),
      userOf('admin@itgri.ru', 'admin', permsOf('/admin/users'))])
    await router.push('/login?as=backendov_b_b@itgri.ru&role=employee&redirect=%2Fassessments')
    expect(hash()).toBe('/assessments')

    await router.push('/login?as=admin@itgri.ru&role=admin&redirect=%2Fadmin%2Fusers')
    expect(devToken).toHaveBeenLastCalledWith('admin@itgri.ru', 'admin')
    expect(useAuth().me?.role).toBe('admin')
    expect(hash()).toBe('/admin/users')
  })

  it('та же ссылка повторно — без нового входа', async () => {
    serverKnows([userOf('backendov_b_b@itgri.ru', 'employee')])
    await router.push('/login?as=backendov_b_b@itgri.ru&role=employee&redirect=%2Fassessments')
    await router.push('/login?as=backendov_b_b@itgri.ru&role=employee&redirect=%2Fassessments')
    expect(devToken).toHaveBeenCalledTimes(1)
    expect(hash()).toBe('/assessments')
  })

  it('прямая ссылка на раздел с параметрами входа: вход, раздел без параметров входа', async () => {
    serverKnows([userOf('backendov_b_b@itgri.ru', 'employee')])
    await router.push('/assessments?as=backendov_b_b@itgri.ru&role=employee')
    expect(hash()).toBe('/assessments')
    expect(devToken).toHaveBeenCalledTimes(1)
  })

  it('сервер отказал во входе — экран входа с возвратом, без цикла редиректов', async () => {
    devToken.mockRejectedValue(new Error('403'))
    await router.push('/login?as=nobody@example.com&role=employee&redirect=%2Fassessments')
    expect(router.currentRoute.value.path).toBe('/login')
    expect(router.currentRoute.value.query.redirect).toBe('/assessments')
    expect(devToken).toHaveBeenCalledTimes(1)
  })
})
