import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import Select from 'primevue/select'
import type { UserSessionRow, UserSessionsPage } from '../src/api/endpoints'

// change auth-sessions-admin: вкладка админки «Сессии и устройства» — реестр входов
// с устройств и завершение сессий (одной и всех сессий пользователя) модалкой
// причины (Ф6, ReasonDialog). Мокается только API-слой: клики проверяются по
// уходящим запросам с точными аргументами.
const { listMock, revokeMock, revokeUserMock, REASONS, userSessionsApi } = vi.hoisted(() => {
  const REASONS = ['Устройство утеряно', 'Подозрение на чужой доступ', 'Другое']
  const listMock = vi.fn<(params?: Record<string, unknown>) => Promise<UserSessionsPage>>(
    async () => ({ items: [], total: 0 }))
  const revokeMock = vi.fn<(id: number, body: unknown) => Promise<{ ok: boolean }>>(
    async () => ({ ok: true }))
  const revokeUserMock = vi.fn<(userId: number, body: unknown) => Promise<{ revoked: number }>>(
    async () => ({ revoked: 2 }))
  const userSessionsApi = { list: listMock, revoke: revokeMock, revokeUser: revokeUserMock }
  return { listMock, revokeMock, revokeUserMock, REASONS, userSessionsApi }
})

const row = (over: Partial<UserSessionRow> = {}): UserSessionRow => ({
  id: 21, user_id: 5, user_name: 'Бэкендов Борис', user_email: 'boris@example.com',
  employee_id: 7,
  device: 'компьютер', browser: 'Chrome', os: 'Windows', ip: '10.0.0.1',
  started_at: '2026-12-21T09:00:00', last_activity_at: '2026-12-21T12:30:00',
  status: 'active', revoked_at: null, revoked_by: null,
  revoke_reason: '', revoke_comment: '', ...over,
} as UserSessionRow)

vi.mock('../src/api/endpoints', () => ({
  userSessionsApi,
  dictionariesApi: { items: vi.fn(async () => REASONS.map((value) => ({ value }))) },
  postActivity: vi.fn(async () => undefined),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import UserSessionsTab from '../src/components/UserSessionsTab.vue'
import ReasonDialog from '../src/components/ReasonDialog.vue'
import { useAuth } from '../src/stores/auth'

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

function setAuth(userId: number | null) {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = { id: userId, email: 'admin@example.com', full_name: 'A', role: 'admin',
              roles: ['admin'], permissions: ['ROLE_R_USER_SESSIONS'],
              has_subordinates: false } as any
  return auth
}

/** boolean-stub RouterLink не рендерит default slot (VTU 2.5.1): имя пользователя
 *  терялось. Контракт — имя в строке это ссылка на карточку: стаб с рендером слота,
 *  как в assessments-hub.spec.ts */
const LinkStub = { template: '<a :href="to"><slot /></a>', props: ['to'] }

function mountTab() {
  return mount(UserSessionsTab, { global: { stubs: { teleport: true, RouterLink: LinkStub } } })
}

/** причина — выбор из справочника в ReasonDialog (как выбрал пользователь) */
async function pickReason(w: ReturnType<typeof mount>, value: string) {
  const select = w.findAllComponents(Select)
    .find((c) => c.attributes('data-testid') === 'reason-preset')!
  select.vm.$emit('update:modelValue', value)
  await settle()
}

describe('вкладка «Сессии и устройства»', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setAuth(1)
    listMock.mockResolvedValue({ items: [], total: 0 })
  })

  it('реестр грузится при монтировании; строка называет пользователя, устройство и статус', async () => {
    listMock.mockResolvedValueOnce({ total: 2, items: [
      row({}),
      row({ id: 22, status: 'revoked', revoked_at: '2026-12-21T13:00:00',
            revoked_by: 'Админ Админов', revoke_reason: 'Устройство утеряно',
            revoke_comment: 'потерял ноутбук' }),
    ] })
    const w = mountTab()
    await settle()
    expect(listMock).toHaveBeenCalledWith(expect.objectContaining({ page: 1, page_size: 50 }))
    const text = w.find('[data-testid="user-sessions"]').text()
    // имя пользователя в строке — ссылка на карточку сотрудника (Н5): ссылка с
    // адресом карточки, имя внутри неё
    const profileLink = w.find('[data-testid="user-sessions"] tbody a[href="/staff/7"]')
    expect(profileLink.exists(), 'имя — ссылка на карточку сотрудника').toBe(true)
    expect(profileLink.text()).toBe('Бэкендов Борис')
    expect(text).toContain('boris@example.com')
    expect(text).toContain('Chrome')
    expect(text).toContain('Windows')
    expect(text).toContain('10.0.0.1')
    expect(text).toContain('действует')
    expect(text).toContain('завершена')
    // причина завершения видна у завершённой (подсказка) — в тексте строки тоже
    const revokedTag = w.find('[data-testid="user-sessions"] .p-tag-danger')
    expect(revokedTag.attributes('aria-label') || revokedTag.text()).toBeTruthy()
    // действие одной сессии — только действующей; завершённой — нет
    expect(w.find('[data-testid="session-revoke-21"]').exists()).toBe(true)
    expect(w.find('[data-testid="session-revoke-22"]').exists()).toBe(false)
    // «все сессии пользователя» — на обеих строках (скоуп — пользователь)
    expect(w.find('[data-testid="session-revoke-all-5"]').exists()).toBe(true)
  })

  it('«Завершить сессию»: ReasonDialog со справочником session-revoke-reason; подтверждение шлёт revoke(id, {reason, comment}) и перечитывает список', async () => {
    listMock.mockResolvedValue({ total: 1, items: [row({})] })
    const w = mountTab()
    await settle()
    await w.find('[data-testid="session-revoke-21"]').trigger('click')
    await settle()
    const dialog = w.findComponent(ReasonDialog)
    expect(dialog.exists()).toBe(true)
    expect(dialog.props('dictCode')).toBe('session-revoke-reason')
    // последствия словами: что перестанет работать и что нужно пользователю
    expect(dialog.text()).toContain('Бэкендов Борис')
    expect(dialog.text()).toContain('войти заново')
    // без причины кнопка закрыта (причина обязательна — Ф6)
    expect(dialog.find('[data-testid="reason-confirm"]').attributes('disabled')).toBeDefined()

    await pickReason(w, REASONS[1]!)
    await dialog.find('[data-testid="reason-comment"]').setValue('чужой ноутбук')
    await dialog.find('[data-testid="reason-confirm"]').trigger('click')
    await settle()
    expect(revokeMock).toHaveBeenCalledWith(21, { reason: REASONS[1], comment: 'чужой ноутбук' })
    expect(revokeUserMock).not.toHaveBeenCalled()
    expect(listMock).toHaveBeenCalledTimes(2) // перечитали реестр после завершения
    // окно закрыто, реестр без модалки
    expect(w.find('[data-testid="session-revoke-dialog"]').exists()).toBe(false)
  })

  it('«Завершить все сессии пользователя»: один запрос revokeUser(user_id); своё окно называет «кроме вашей текущей»', async () => {
    setAuth(5) // цель — сам вызывающий: сервер не гасит его текущую сессию
    listMock.mockResolvedValue({ total: 1, items: [row({})] })
    const w = mountTab()
    await settle()
    await w.find('[data-testid="session-revoke-all-5"]').trigger('click')
    await settle()
    const dialog = w.findComponent(ReasonDialog)
    expect(dialog.text()).toContain('все действующие сессии')
    expect(dialog.text()).toContain('кроме вашей текущей сессии')

    await pickReason(w, REASONS[2]!)
    await dialog.find('[data-testid="reason-confirm"]').trigger('click')
    await settle()
    expect(revokeUserMock).toHaveBeenCalledWith(5, { reason: REASONS[2], comment: '' })
    expect(revokeMock).not.toHaveBeenCalled()
  })

  it('чужой пользователь: окно массового завершения не обещает исключения текущей сессии', async () => {
    setAuth(1)
    listMock.mockResolvedValue({ total: 1, items: [row({})] })
    const w = mountTab()
    await settle()
    await w.find('[data-testid="session-revoke-all-5"]').trigger('click')
    await settle()
    const dialog = w.findComponent(ReasonDialog)
    expect(dialog.text()).toContain('все действующие сессии')
    expect(dialog.text()).not.toContain('кроме вашей текущей сессии')
  })

  it('фильтры уходят точными параметрами; «Скачать таблицу» выгружает всё под фильтрами', async () => {
    listMock.mockResolvedValue({ total: 120, items: [row({})] })
    const w = mountTab()
    await settle()

    const statusSelect = w.findAllComponents(Select)
      .find((c) => c.attributes('data-testid') === 'filter-status')!
    statusSelect.vm.$emit('update:modelValue', 'revoked')
    await settle()
    expect(listMock).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'revoked', page: 1 }))

    const deviceSelect = w.findAllComponents(Select)
      .find((c) => c.attributes('data-testid') === 'filter-device')!
    deviceSelect.vm.$emit('update:modelValue', 'мобильное')
    await settle()
    expect(listMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ device: 'мобильное', status: 'revoked' }))

    await w.find('[data-testid="filter-q"]').setValue('борис')
    await settle(380)
    expect(listMock).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'борис' }))

    // выгрузка: все страницы под фильтрами (createObjectURL в jsdom — как в соседних тестах)
    const origCreate = URL.createObjectURL
    URL.createObjectURL = () => 'blob:test'
    listMock.mockClear()
    try {
      await w.find('[data-testid="table-export"]').trigger('click')
      await settle()
    } finally {
      URL.createObjectURL = origCreate
    }
    expect(listMock.mock.calls.length).toBeGreaterThanOrEqual(3) // страницы 1..3 (total 120)
    expect(listMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 3, status: 'revoked', device: 'мобильное', q: 'борис' }))
  })
})
