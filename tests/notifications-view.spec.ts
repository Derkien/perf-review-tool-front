import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'

const pushMock = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({ useRouter: () => ({ push: pushMock }) }))

// страница из 30 уведомлений, всего 45 — «Показать ещё» доступно
const mineMock = vi.hoisted(() => vi.fn(async () => ({
  items: Array.from({ length: 30 }, (_, i) => ({
    id: i + 1, event: 'stage-started', title: `Событие ${i + 1}`, body: '',
    is_read: true, created_at: '2026-12-16T10:00:00', url: '',
  })),
  total: 45, unread_total: 3,
})))

vi.mock('../src/api/endpoints', () => ({
  notificationsApi: {
    mine: mineMock,
    markRead: vi.fn(async () => ({ ok: true })),
    readAll: vi.fn(async () => ({ ok: true })),
  },
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import NotificationsView from '../src/views/NotificationsView.vue'

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

describe('NotificationsView: список уведомлений — page/page_size вместо limit/offset', () => {
  beforeEach(() => vi.clearAllMocks())

  it('первая страница — mine(1, 30); «Показать ещё» — следующая страница', async () => {
    const w = mount(NotificationsView, { global: { stubs: { teleport: true } } })
    await settle()
    expect(mineMock).toHaveBeenCalledWith(1, 30)
    expect(w.findAll('.item').length).toBe(30)
    expect(w.text()).toContain('30 из 45')
    await w.find('.more-row button').trigger('click')
    await settle()
    expect(mineMock).toHaveBeenLastCalledWith(2, 30)
  })
})
