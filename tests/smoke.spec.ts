import { SESSION_GOALS } from './goals'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/api/endpoints', () => ({
  competenciesApi: { sessionGoals: vi.fn(async () => SESSION_GOALS),
    schemasCoverage: vi.fn(async () => []) },
  authApi: {
    config: vi.fn(async () => ({
      auth_mode: 'dev', keycloak_server_url: '', keycloak_realm: '', keycloak_client_id: '',
    })),
    devToken: vi.fn(async () => 'x'),
    me: vi.fn(async () => ({
      id: 1, email: 'a@b.c', full_name: 'A', role: 'admin', roles: ['admin'],
      permissions: ['ROLE_R_DASHBOARD'],
    })),
  },
  // поллинг счётчиков AppLayout (8.6): бейджи уведомлений и заданий
  notificationsApi: { unreadCount: vi.fn(async () => ({ count: 0, open_assignments: 0 })) },
  assignmentsApi: { mine: vi.fn(async () => []) },
  postActivity: vi.fn(async () => undefined),
}))

describe('SPA smoke (прод-сценарий: реальный main.ts в jsdom)', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div>'
    try { localStorage.clear() } catch { /* node env */ }
    vi.resetModules()
  })

  it('main.ts монтирует приложение, /login рендерит форму входа', async () => {
    location.hash = '#/login'
    await import('../src/main')
    // ждём готовности роутера, а не фиксированный таймаут: под нагрузкой 100 мс мало
    const { default: router } = await import('../src/router')
    await router.isReady()
    await new Promise((r) => setTimeout(r, 20))
    const appEl = document.getElementById('app')
    expect(appEl).toBeTruthy()
    expect(appEl!.innerHTML.length, '#app не должен быть пуст (белый экран)').toBeGreaterThan(0)
    const html = appEl!.innerHTML
    expect(html).toContain('Perf Review Tool')
    expect(html).toContain('Роль')
    // демо-селектор тестового мира сида (18.11: карта приёмки заказчика)
    expect(html).toContain('Тестовый пользователь')
    // Select'ы — реальные PrimeVue-компоненты (регрессия миграции v5: тег заменили,
    // импорт нет — селект молча рендерился голым HTML). Ловим именно поломку:
    // зарезолвленный Select имеет p-select/p-dropdown класс; роль показывает admin
    const selects = appEl!.querySelectorAll('.p-select, .p-dropdown')
    expect(selects.length, 'на логине два Select (демо-мир + роль)').toBeGreaterThanOrEqual(2)
    expect(Array.from(selects).some((s) => s.textContent?.includes('admin')),
      'должна отображаться выбранная роль (admin)').toBeTruthy()
    // голый незарезолвленный <select> без класса — признак сломанного импорта
    expect(appEl!.querySelector('select:not(.p-select):not(.p-dropdown)'),
      'незарегистрированный Select рендерится голым тегом — проверь import').toBeNull()
  })

  it('с сохранённой сессией открывается приложение (не пустой #app)', async () => {
    localStorage.setItem('token', 't')
    localStorage.setItem('me', JSON.stringify({ id: 1, email: 'a@b.c', full_name: 'A', role: 'admin' }))
    location.hash = '#/dashboard'
    await import('../src/main')
    // готовность роутера, а не фиксированный таймаут — как в тесте выше: под нагрузкой
    // экран догружался после сноса окружения, и vitest падал на unhandled error
    const { default: router } = await import('../src/router')
    await router.isReady()
    await new Promise((r) => setTimeout(r, 20))
    const html = document.getElementById('app')!.innerHTML
    expect(html.length, '#app не должен быть пуст (белый экран)').toBeGreaterThan(0)
  })
})
