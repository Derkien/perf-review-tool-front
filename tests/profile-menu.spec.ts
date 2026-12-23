import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount, config, RouterLinkStub } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

// Меню профиля по клику на аватар в шапке (заказчик 23.12, приёмка: «сделаем выпадающее
// меню по клику на профиль… Ты ебанул ссылку в верхнем меню»): пункты — «Мой профиль»
// (есть карточка сотрудника), «Мои права» (Н11), «Выйти»; отдельных кнопок шапки нет.
const { pushMock, routeState } = vi.hoisted(() => ({
  pushMock: vi.fn(async (_to: string) => undefined),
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

type Wrapper = ReturnType<typeof mount>

function mountLayout(employeeId: number | null = null) {
  setActivePinia(createPinia())
  useAuth().me = { id: 1, email: 'a@x.ru', full_name: 'Иванов Иван', role: 'admin',
    roles: ['admin'], permissions: [], has_subordinates: true, employee_id: employeeId } as never
  return mount(AppLayout, {
    global: {
      stubs: { teleport: true, RouterView: true, RouterLink: RouterLinkStub },
      config: { globalProperties: { $route: routeState } as never },
    },
  })
}

async function openMenu(w: Wrapper) {
  await w.find('[data-testid="profile-button"]').trigger('click')
  await flushPromises()
}

const labels = (w: Wrapper) => w.findAll('.p-menu-item-label').map((l) => l.text())
const item = (w: Wrapper, label: string) =>
  w.findAll('.p-menu-item').find((i) => i.find('.p-menu-item-label').text() === label)!

beforeEach(() => vi.clearAllMocks())

describe('шапка: меню профиля по клику на аватар', () => {
  it('с карточкой сотрудника — «Мой профиль», «Мои права», «Выйти»; без карточки — без профиля', async () => {
    const withCard = mountLayout(42)
    expect(labels(withCard)).toEqual([]) // закрыто: пунктов нет
    await openMenu(withCard)
    expect(labels(withCard)).toEqual(['Мой профиль', 'Мои права', 'Выйти'])
    withCard.unmount()
    const without = mountLayout()
    await openMenu(without)
    expect(labels(without)).toEqual(['Мои права', 'Выйти'])
    without.unmount()
  })

  it('отдельных ссылок «Мои права» и «Выйти» в шапке нет — только аватар', () => {
    const w = mountLayout(42)
    expect(w.find('[data-testid="my-rights-button"]').exists()).toBe(false)
    expect(w.findAll('button').filter((b) => ['Выйти', 'Мои права'].includes(b.text()))).toEqual([])
    const avatar = w.find('[data-testid="profile-button"]')
    expect(avatar.attributes('aria-haspopup')).toBe('true')
  })

  it('клик по пункту ведёт по своему адресу и закрывает меню: профиль → карточка сотрудника, «Мои права» → /my-rights, «Выйти» → разлогин и /login', async () => {
    const paths: [string, string][] = [['Мой профиль', '/staff/42'], ['Мои права', '/my-rights'], ['Выйти', '/login']]
    for (const [label, path] of paths) {
      const w = mountLayout(42)
      await openMenu(w)
      await item(w, label).find('a').trigger('click')
      await flushPromises()
      expect(pushMock.mock.calls.at(-1)?.[0], `пункт «${label}»`).toBe(path)
      expect(labels(w), `меню закрыто после «${label}»`).toEqual([])
      if (label === 'Выйти') expect(useAuth().me).toBeNull()
      w.unmount()
    }
  })
})
