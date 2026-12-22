import { SESSION_GOALS } from './goals'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/api/endpoints', () => ({
  competenciesApi: { sessionGoals: vi.fn(async () => SESSION_GOALS),
    schemasCoverage: vi.fn(async () => []) },
  // редирект старого адреса карточки пакета резолвит тип одним запросом
  incomingApi: { card: vi.fn(async () => ({ id: 12, type: 'staff' })) },
  // перечитывание прав перед входом на закрытый адрес (приказ 22.12, order:92):
  // дефолт — прав нет, перечитывание их не выдаёт; конкретные тесты отвечают себе
  authApi: { me: vi.fn(async () => ({ id: 1, email: 'a@x.ru', full_name: 'A', role: 'admin',
    roles: ['admin'], permissions: [], has_subordinates: false })) },
  adminApi: { users: vi.fn(async () => []) },
  postActivity: vi.fn(async () => undefined),
}))

// перехват регистрации: регрессия бага «401 без редиректа» — хендлер обязан быть установлен.
// Обычная переменная, не реализация мока: моки сбрасываются перед каждым тестом, а
// регистрация происходит один раз — при импорте роутера
const registered = vi.hoisted(() => ({ handler: null as (() => void) | null }))
vi.mock('../src/api/client', () => ({
  setUnauthorizedHandler: (fn: () => void) => { registered.handler = fn },
  client: { GET: vi.fn(), POST: vi.fn() },
}))

import { createPinia, setActivePinia } from 'pinia'
import { useAuth } from '../src/stores/auth'
import router, { homeForAuth } from '../src/router'

const canAll = () => true
const canNone = () => false

/** Вход на путь. Роутер один на все тесты, а push на путь, где уже стоим, — дублирующая
 *  навигация: guard на ней не запускается, тест проходил или падал от порядка соседей. */
async function enter(path: string) {
  if (router.currentRoute.value.path === path) {
    await router.push(path === '/my-review' ? '/dashboard' : '/my-review')
  }
  await router.push(path)
}

describe('router guards (permissions)', () => {
  it('homeForAuth: с правом ROLE_R_DASHBOARD → /dashboard, без → /assessments (Н9: «Моё ревью» — не пункт меню)', () => {
    expect(homeForAuth(canAll)).toBe('/dashboard')
    expect(homeForAuth(canNone)).toBe('/assessments')
  })

  it('employee не попадает на /dashboard — редирект в хаб «Оценки»', async () => {
    setActivePinia(createPinia())
    const auth = useAuth()
    auth.me = {
      id: 1, email: 'e@x.ru', full_name: 'E', role: 'employee', roles: ['employee'],
      permissions: ['ROLE_V_EMPLOYEE_SUBORDINATE'], has_subordinates: false,
    }
    await enter('/dashboard')
    expect(router.currentRoute.value.path).toBe('/assessments')
  })

  it('employee не попадает в /admin', async () => {
    setActivePinia(createPinia())
    const auth = useAuth()
    auth.me = {
      id: 1, email: 'e@x.ru', full_name: 'E', role: 'employee', roles: ['employee'],
      permissions: [], has_subordinates: false,
    }
    await enter('/admin')
    expect(router.currentRoute.value.path).toBe('/assessments')
  })

  it('пользователь с ROLE_U_SETTINGS свободно ходит в /admin', async () => {
    setActivePinia(createPinia())
    const auth = useAuth()
    auth.me = {
      id: 2, email: 'a@x.ru', full_name: 'A', role: 'admin', roles: ['admin'],
      permissions: ['ROLE_U_SETTINGS', 'ROLE_R_DASHBOARD'], has_subordinates: true,
    }
    await enter('/admin')
    expect(router.currentRoute.value.path).toBe('/admin')
  })
})

describe('router guards: массив пермишенов /admin (competency-matrix)', () => {
  it('владелец только ROLE_U_COMPETENCY_MATRIX попадает в /admin', async () => {
    setActivePinia(createPinia())
    const auth = useAuth()
    auth.me = {
      id: 3, email: 'm@x.ru', full_name: 'M', role: 'admin', roles: ['admin'],
      permissions: ['ROLE_U_COMPETENCY_MATRIX', 'ROLE_R_DASHBOARD'], has_subordinates: false,
    }
    await enter('/admin')
    expect(router.currentRoute.value.path).toBe('/admin')
  })

  it('есть права, но ни одного из массива /admin — редирект', async () => {
    setActivePinia(createPinia())
    const { authApi } = await import('../src/api/endpoints')
    const auth = useAuth()
    auth.me = {
      id: 4, email: 'l@x.ru', full_name: 'L', role: 'line-manager', roles: ['line-manager'],
      permissions: ['ROLE_R_DASHBOARD'], has_subordinates: true,
    }
    // перечитывание подтверждает те же права — вход всё равно закрыт
    vi.mocked(authApi.me).mockResolvedValueOnce({
      id: 4, email: 'l@x.ru', full_name: 'L', role: 'line-manager', roles: ['line-manager'],
      permissions: ['ROLE_R_DASHBOARD'], has_subordinates: true,
    } as never)
    await enter('/admin')
    expect(router.currentRoute.value.path).toBe('/dashboard')
  })
})

describe('router: «Анкеты цикла» — верхний уровень без админ-гейта (change self-review-acceptance)', () => {
  it('маршрут /self-reviews есть и не закрыт perm-метой: руководитель с подчинёнными без права админки не отсеется guard-ом', () => {
    const route = router.getRoutes().find((r) => r.path === '/self-reviews')
    expect(route, 'маршрут реестра анкет зарегистрирован').toBeTruthy()
    expect(route!.meta.perm).toBeUndefined()
    // срез строк и право ведут меню (managerOnly) и сервер (403), как у /questionnaires
    expect(router.getRoutes().find((r) => r.path === '/questionnaires')!.meta.perm).toBeUndefined()
  })
})

describe('router: старые адреса реестра пакетов — единый раздел «Импорт данных»', () => {
  function enterAsImportAuditor() {
    setActivePinia(createPinia())
    const auth = useAuth()
    auth.me = {
      id: 9, email: 'r@x.ru', full_name: 'R', role: 'admin', roles: ['admin'],
      permissions: ['ROLE_R_AUDIT', 'ROLE_R_DASHBOARD'], has_subordinates: false,
    }
    return auth
  }

  it('список (/admin/incoming) — в перечень раздела', async () => {
    enterAsImportAuditor()
    await enter('/admin/incoming')
    expect(router.currentRoute.value.path).toBe('/imports')
  })

  it('карточка пакета — по своему адресу с типом из одного запроса', async () => {
    enterAsImportAuditor()
    const { incomingApi } = await import('../src/api/endpoints')
    vi.mocked(incomingApi.card).mockResolvedValueOnce({ id: 12, type: 'traffic' } as never)
    await enter('/admin/incoming/12')
    expect(incomingApi.card).toHaveBeenCalledWith(12)
    expect(router.currentRoute.value.path).toBe('/imports/traffic/12')
  })

  it('нечитаемый пакет — перечень своего раздела', async () => {
    enterAsImportAuditor()
    const { incomingApi } = await import('../src/api/endpoints')
    vi.mocked(incomingApi.card).mockRejectedValueOnce(new Error('не найден'))
    await enter('/admin/incoming/99')
    expect(router.currentRoute.value.path).toBe('/imports')
  })
})

describe('router: прямая ссылка без авторизации — возврат после логина', () => {
  it('guard сохраняет исходный путь в ?redirect; после авторизации ведёт на него', async () => {
    setActivePinia(createPinia())
    const auth = useAuth()
    auth.me = null
    await enter('/admin/schemas-coverage')
    expect(router.currentRoute.value.path).toBe('/login')
    expect(router.currentRoute.value.query.redirect).toBe('/admin/schemas-coverage')
    // «логин» прошёл: me с правами появился; LoginView делает replace(redirect) —
    // повторная навигация на исходный путь теперь проходит guard
    auth.me = {
      id: 7, email: 'r@x.ru', full_name: 'R', role: 'admin', roles: ['admin'],
      permissions: ['ROLE_U_COMPETENCY_MATRIX', 'ROLE_R_DASHBOARD'], has_subordinates: false,
    }
    await router.push('/admin/schemas-coverage')  // replace(redirect) из LoginView
    expect(router.currentRoute.value.path).toBe('/admin/schemas-coverage')

    // а авторизованный заход на /login с redirect уводит сразу на исходный путь
    await router.push('/login?redirect=/admin/schemas')
    expect(router.currentRoute.value.path).toBe('/admin/schemas')
  })

  it('redirect вне приложения (внешний URL) игнорируется — домой', async () => {
    setActivePinia(createPinia())
    const auth = useAuth()
    auth.me = {
      id: 8, email: 's@x.ru', full_name: 'S', role: 'employee', roles: ['employee'],
      permissions: ['ROLE_R_DASHBOARD'], has_subordinates: false,
    }
    await router.push('/login?redirect=https://evil.example')
    expect(router.currentRoute.value.path).toBe('/dashboard')
  })
})

describe('router: снятие/выдача роли — без перелогина (приказ 22.12, order:92)', () => {
  it('права нет и после перечитывания: вход на закрытый раздел перечитывает me и уводит домой; данных раздела не запрошено (Ф2)', async () => {
    setActivePinia(createPinia())
    const { authApi, adminApi } = await import('../src/api/endpoints')
    const auth = useAuth()
    // me в хранилище говорит «прав нет»; сервер после перечитывания соглашается
    auth.me = {
      id: 6, email: 'd@x.ru', full_name: 'D', role: 'admin', roles: ['admin'],
      permissions: ['ROLE_R_DASHBOARD'], has_subordinates: false,
    }
    vi.mocked(authApi.me).mockResolvedValueOnce({
      id: 6, email: 'd@x.ru', full_name: 'D', role: 'admin', roles: ['admin'],
      permissions: ['ROLE_R_DASHBOARD'], has_subordinates: false,
    } as never)
    await enter('/admin')
    expect(authApi.me).toHaveBeenCalled()
    expect(auth.can('ROLE_R_USERS'), 'can() на свежих правах').toBe(false)
    expect(router.currentRoute.value.path).toBe('/dashboard')
    // guard уводит домой до монтирования раздела — данных нет
    expect(adminApi.users).not.toHaveBeenCalled()
  })

  it('право выдали: тот же вход пускает в раздел без перелогина', async () => {
    setActivePinia(createPinia())
    const { authApi } = await import('../src/api/endpoints')
    const auth = useAuth()
    auth.me = {
      id: 10, email: 'g@x.ru', full_name: 'G', role: 'admin', roles: ['admin'],
      permissions: ['ROLE_R_DASHBOARD'], has_subordinates: false,
    }
    vi.mocked(authApi.me).mockResolvedValueOnce({
      id: 10, email: 'g@x.ru', full_name: 'G', role: 'admin', roles: ['admin'],
      permissions: ['ROLE_U_SETTINGS', 'ROLE_R_DASHBOARD'], has_subordinates: false,
    } as never)
    await enter('/admin')
    expect(router.currentRoute.value.path).toBe('/admin')
    expect(auth.can('ROLE_U_SETTINGS')).toBe(true)
  })
})

describe('router: 401 от API — редирект на /login', () => {
  it('хендлер протухания зарегистрирован и ведёт на /login (регрессия: не был зарегистрирован — только тосты)', async () => {
    expect(registered.handler).toBeTypeOf('function')

    setActivePinia(createPinia())
    const auth = useAuth()
    auth.me = {
      id: 5, email: 't@x.ru', full_name: 'T', role: 'employee', roles: ['employee'],
      permissions: ['ROLE_R_DASHBOARD'], has_subordinates: false,
    }
    await enter('/dashboard')
    expect(router.currentRoute.value.path).toBe('/dashboard')

    registered.handler!()  // клиент дропнул сессию и позвал хендлер
    // переход асинхронен (lazy-компонент логина + guard) — ждём результат, а не паузу:
    // под нагрузкой полного прогона первой загрузки экрана логина 50мс не хватало
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/login'))
    expect(auth.me).toBeNull()          // стор сброшен
  })
})
