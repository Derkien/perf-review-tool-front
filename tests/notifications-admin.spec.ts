import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

// change notifications-admin-registry: разделы «Журнал уведомлений» (реестр) и «Виды
// уведомлений» (каталог) и фильтр вида «Лога рассылки». Мокается только API-слой — клики
// проверяются по уходящим запросам с точными аргументами.
const { ask, catalog, putSettings, pushMock } = vi.hoisted(() => {
  const kind = (code: string, title: string, extra: Record<string, unknown> = {}) => ({
    code, title, trigger: `Когда: ${title}`, audience: `Кому: ${title}`, link: 'Без ссылки',
    machine: null, machine_title: null, enabled: true, disabled_by: null, disabled_at: null,
    ...extra,
  })
  return {
    pushMock: vi.fn(),
    // как настоящий диалог: ОК без инпута — пустая строка, отмена — null
    ask: vi.fn(async (): Promise<string | null> => ''),
    catalog: { channels: ['inapp'], kinds: [
      kind('cycle-closed', 'Цикл закрыт',
        { machine: 'review_cycle', machine_title: 'Цикл перф-ревью' }),
      kind('stage-started', 'Стадия цикла началась',
        { machine: 'review_cycle', machine_title: 'Цикл перф-ревью', enabled: false,
          disabled_by: 'Админов Админ', disabled_at: '2026-12-18T10:00:00Z' }),
      kind('first-login-self', 'Первый вход'),
    ] },
    putSettings: vi.fn(async (values: Record<string, unknown>) => values),
  }
})

vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))
vi.mock('../src/composables/useAppConfirm', () => ({ useAppConfirm: () => ({ ask }) }))
// «Лог рассылки» читает status из адреса (ссылка «Сбои доставки» раздела /errors)
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {} as Record<string, unknown> }),
  useRouter: () => ({ replace: vi.fn(), push: pushMock }),
  onBeforeRouteUpdate: () => undefined, onBeforeRouteLeave: () => undefined,
}))
vi.mock('../src/api/endpoints', () => ({
  trackAction: vi.fn(),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
  adminApi: { putSettings },
  deliveryApi: {
    kinds: vi.fn(async () => catalog),
    notificationRecipients: vi.fn(async () => [{ user_id: 5, name: 'Тестов Тест' },
                                                { user_id: 9, name: 'Сторонний Пользователь' }]),
    notifications: vi.fn(async () => ({
      total: 2, counts: { unread: 1 },
      items: [
        { id: 7, user_id: 5, recipient: 'Тестов Тест', event: 'cycle-closed',
          title: 'Цикл «Тест» закрыт', url: '/dashboard', is_read: false,
          created_at: '2026-12-18T10:00:00Z' },
        { id: 6, user_id: 9, recipient: 'Сторонний Пользователь', event: 'first-login-self',
          title: 'Добро пожаловать!', url: null, is_read: true,
          created_at: '2026-12-17T09:00:00Z' },
      ],
    })),
    outbox: vi.fn(async () => ({
      total: 1,
      items: [{ id: 3, channel: 'inapp', event: 'stage-started', recipient: '5',
                subject: 'Стадия', status: 'skipped', attempts: 0, last_error: 'вид выключен',
                created_at: '2026-12-18T10:00:00', sent_at: null }],
    })),
  },
}))

/** ссылка в тесте: настоящий RouterLink не живёт без роутера */
const RouterLinkStub = { template: '<a :href="to"><slot /></a>', props: ['to'] }

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import NotificationKindsTab from '../src/components/NotificationKindsTab.vue'
import NotificationsTab from '../src/components/NotificationsTab.vue'
import OutboxLogTab from '../src/components/OutboxLogTab.vue'
import DatePicker from 'primevue/datepicker'
import Select from 'primevue/select'
import ToggleSwitch from 'primevue/toggleswitch'
import { adminApi, deliveryApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'

async function settle(ms = 30) {
  await new Promise((r) => setTimeout(r, ms))
}

function setAuth(perms: string[]) {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = { id: 1, email: 'a@x.ru', full_name: 'A', role: 'admin', roles: ['admin'],
              permissions: perms, has_subordinates: true } as never
  return auth
}
beforeEach(() => {
  vi.clearAllMocks()
  ask.mockResolvedValue('')
  setActivePinia(createPinia())
})

type Wrapper = ReturnType<typeof mount>

/** раздел = одна таблица (заказчик 20.12): реестр и каталог разведены по разделам */
function mountKinds(perms = ['ROLE_R_DELIVERY_LOG', 'ROLE_U_SETTINGS']) {
  return mountTab(NotificationKindsTab, perms)
}
function mountTab(component: typeof NotificationsTab | typeof NotificationKindsTab,
                  perms = ['ROLE_R_DELIVERY_LOG']) {
  setAuth(perms)
  return mount(component, {
    global: { stubs: { teleport: true, RouterLink: RouterLinkStub } },
  })
}

/** PrimeVue Select: выбор = эмит update:modelValue + change (тест «клик → запрос») */
async function pick(w: Wrapper, testid: string, value: string | number) {
  const sel = w.findAllComponents(Select)
    .find((c) => c.attributes('data-testid') === testid)
  if (!sel) throw new Error(`Select ${testid} not found`)
  sel.vm.$emit('update:modelValue', value)
  sel.vm.$emit('change', { value })
  await settle()
}

const kindsTable = (w: Wrapper) => w.find('[data-testid="notification-kinds"]')
const registry = (w: Wrapper) => w.find('[data-testid="notifications"]')
const lastNotifications = () =>
  (deliveryApi.notifications as unknown as ReturnType<typeof vi.fn>).mock.lastCall?.[0] as Record<string, unknown>

describe('NotificationKindsTab: каталог видов (4.1)', () => {
  it('колонки по описанию; стейт-машина — ссылкой на её страницу, без машины — без ссылки', async () => {
    const w = mountKinds(['ROLE_R_DELIVERY_LOG', 'ROLE_C_CYCLE', 'ROLE_U_SETTINGS'])
    await settle()
    // раздел — одна таблица (каталог); реестра здесь нет
    expect(w.findAll('.p-datatable').length).toBe(1)
    expect(kindsTable(w).findAll('th').map((th) => th.text().trim()))
      .toEqual(['Вид', 'Когда возникает', 'Кому', 'Ссылка ведёт', 'Стейт-машина', 'Состояние'])
    const text = kindsTable(w).text()
    expect(text).toContain('Цикл закрыт')
    expect(text).toContain('cycle-closed')  // код — как в «Логе рассылки»
    expect(text).toContain('Когда: Цикл закрыт')
    expect(text).toContain('Кому: Цикл закрыт')
    expect(text).toContain('Без ссылки')
    // каналы доставки — строкой в описании: они одни на все виды
    expect(w.find('[data-testid="kinds-note"]').text()).toContain('Каналы доставки: в приложении')
    expect(w.find('[data-testid="kinds-note"]').text()).toContain('не отправлено: вид выключен')
    const link = kindsTable(w).find('[data-testid="kind-machine-cycle-closed"]')
    expect(link.text()).toBe('Цикл перф-ревью')
    expect(link.attributes('href')).toBe('/admin/state-machines/review_cycle')
    expect(kindsTable(w).find('[data-testid="kind-machine-first-login-self"]').exists()).toBe(false)
    expect(kindsTable(w).findAll('tbody tr')[2]!.text()).toContain('—')
    // страница машины цикла без права цикла закрыта: название — текстом, не ссылкой
    const noCycle = mountKinds()
    await settle()
    expect(kindsTable(noCycle).find('[data-testid="kind-machine-cycle-closed"]').exists()).toBe(false)
    expect(kindsTable(noCycle).text()).toContain('Цикл перф-ревью')
    // выключенный вид называет кто и когда
    expect(text).toContain('выключил Админов Админ')
  })

  it('фильтры каталога: поиск и стейт-машина сужают, плашка «Выключены · N» — под ними', async () => {
    const w = mountKinds()
    await settle()
    const rows = () => kindsTable(w).findAll('tbody tr')
    expect(rows().length).toBe(3)
    await w.find('[data-testid="filter-kind-q"]').setValue('закрыт')
    expect(rows().length).toBe(1)
    expect(rows()[0]!.text()).toContain('Цикл закрыт')
    await w.find('[data-testid="filter-kind-q"]').setValue('')
    await pick(w, 'filter-kind-machine', 'review_cycle')
    expect(rows().length).toBe(2)
    const chip = w.find('[data-testid="filter-kind-off"]')
    expect(chip.text()).toBe('Выключены · 1')
    await chip.trigger('click')
    expect(rows().length).toBe(1)
    expect(rows()[0]!.text()).toContain('Стадия цикла началась')
    expect(chip.attributes('aria-pressed')).toBe('true')
    await chip.trigger('click')
    expect(rows().length).toBe(2)
  })
})

describe('NotificationKindsTab: переключатель вида (4.2)', () => {
  const toggle = (w: Wrapper, code: string) => w.findAllComponents(ToggleSwitch)
    .find((c) => c.attributes('data-testid') === `kind-toggle-${code}`)!
  const question = (n: number) =>
    ask.mock.calls[n] as unknown as [{ header: string; message: string; okLabel: string }]

  it('модалка называет вид и кому перестанет приходить; подтверждение — правка настройки точным списком', async () => {
    const w = mountKinds()
    await settle()
    // отказ — настройка не тронута
    ask.mockResolvedValueOnce(null)
    toggle(w, 'cycle-closed').vm.$emit('update:modelValue', false)
    await settle()
    expect(adminApi.putSettings).not.toHaveBeenCalled()
    expect(question(0)![0].header).toBe('Выключить уведомление?')
    expect(question(0)![0].message).toContain('Вид: Цикл закрыт')
    expect(question(0)![0].message).toContain('Перестанет приходить: Кому: Цикл закрыт')
    expect(question(0)![0].message).toContain('не отправлено')
    expect(question(0)![0].okLabel).toBe('Выключить')
    // подтверждение — весь список выключенных: уже выключенный и этот
    toggle(w, 'cycle-closed').vm.$emit('update:modelValue', false)
    await settle()
    expect(adminApi.putSettings).toHaveBeenCalledTimes(1)
    expect(adminApi.putSettings)
      .toHaveBeenCalledWith({ notifications_disabled: ['cycle-closed', 'stage-started'] })
    expect(deliveryApi.kinds).toHaveBeenCalledTimes(2) // каталог перечитан после правки
    // включение — тем же списком, вопрос — про возврат доставки
    toggle(w, 'stage-started').vm.$emit('update:modelValue', true)
    await settle()
    expect(question(2)![0].header).toBe('Включить уведомление?')
    expect(question(2)![0].message).toContain('Снова будет приходить: Кому: Стадия цикла началась')
    expect(question(2)![0].okLabel).toBe('Включить')
    expect(adminApi.putSettings)
      .toHaveBeenLastCalledWith({ notifications_disabled: [] })
  })

  it('отказ — переключатель остаётся включённым: PrimeVue переключает его до подтверждения', async () => {
    // найдено глазами: после «Отмена» переключатель оставался выключенным, хотя вид включён
    const w = mountKinds()
    await settle()
    ask.mockResolvedValueOnce(null)
    const sw = () => w.find('[data-testid="kind-toggle-cycle-closed"] [role="switch"]')
    await sw().trigger('change')  // клик по переключателю: нативный checkbox меняется → change
    await settle()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(adminApi.putSettings).not.toHaveBeenCalled()
    expect(sw().attributes('aria-checked')).toBe('true')
  })

  it('без права настроек переключателя нет — состояние вида только читается', async () => {
    const w = mountKinds(['ROLE_R_DELIVERY_LOG'])
    await settle()
    expect(kindsTable(w).find('[data-testid^="kind-toggle-"]').exists()).toBe(false)
    expect(kindsTable(w).find('[data-testid="kind-state-cycle-closed"]').text()).toBe('включён')
    expect(kindsTable(w).find('[data-testid="kind-state-stage-started"]').text()).toBe('выключен')
  })
})

describe('NotificationsTab: реестр уведомлений (4.3)', () => {
  it('строки — получатель, вид названием и кодом, тема, прочтение, ссылка-значок; фильтры уходят точными параметрами', async () => {
    const w = mountTab(NotificationsTab)
    await settle()
    // раздел — одна таблица (реестр); каталога видов здесь нет
    expect(w.findAll('.p-datatable').length).toBe(1)
    expect(w.find('[data-testid="notification-kinds"]').exists()).toBe(false)
    const table = registry(w)
    expect(table.text()).toContain('Тестов Тест')
    expect(table.text()).toContain('Цикл закрыт')
    expect(table.text()).toContain('cycle-closed')
    expect(table.text()).toContain('Цикл «Тест» закрыт')
    expect(table.find('[data-testid="notification-read-7"]').text()).toBe('не прочитано')
    expect(table.find('[data-testid="notification-read-6"]').text()).toBe('прочитано')
    // ссылка — действием-значком: клик ведёт по адресу уведомления; без ссылки — прочерк
    const open = table.find('[data-testid="notification-open-7"]')
    expect(open.text()).toBe('')  // в колонке действий — значок, не текст
    expect(open.attributes('aria-label')).toBe('Открыть')
    await open.trigger('click')
    expect(pushMock).toHaveBeenCalledWith('/dashboard')
    expect(table.find('[data-testid="notification-open-6"]').exists()).toBe(false)
    expect(deliveryApi.notificationRecipients).toHaveBeenCalledTimes(1)
    expect(lastNotifications()).toMatchObject({ page: 1, page_size: 50 })

    await pick(w, 'filter-notification-kind', 'first-login-self')
    expect(lastNotifications()).toMatchObject({ event: 'first-login-self', page: 1 })
    await pick(w, 'filter-recipient', 9)
    expect(lastNotifications()).toMatchObject({ event: 'first-login-self', user_id: 9 })
    w.findComponent(DatePicker).vm.$emit('update:modelValue',
      [new Date(2026, 11, 1), new Date(2026, 11, 18)])
    await settle()
    expect(lastNotifications()).toMatchObject({
      event: 'first-login-self', user_id: 9, date_from: '2026-12-01', date_to: '2026-12-18' })
    // «Непрочитанные · N» — плашка с числом сервера: нажатие — фильтр, повторное — снимает
    const chip = w.find('[data-testid="filter-notification-unread"]')
    expect(chip.text()).toBe('Непрочитанные · 1')
    await chip.trigger('click')
    expect(lastNotifications()).toMatchObject({ unread: true })
    expect(chip.attributes('aria-pressed')).toBe('true')
    await chip.trigger('click')
    expect(lastNotifications().unread).toBeUndefined()
  })

  it('сортировка — серверная по колонкам реестра', async () => {
    const w = mountTab(NotificationsTab)
    await settle()
    const header = (title: string) =>
      registry(w).findAll('th').find((th) => th.text().trim().startsWith(title))!
    await header('Время').trigger('click')
    await settle()
    expect(lastNotifications()).toMatchObject({ sort_by: 'at', sort_order: 'asc' })
    await header('Получатель').trigger('click')
    await settle()
    expect(lastNotifications()).toMatchObject({ sort_by: 'recipient', sort_order: 'asc' })
    await header('Прочитано').trigger('click')
    await settle()
    expect(lastNotifications()).toMatchObject({ sort_by: 'read', sort_order: 'asc' })
    // «Тема» и «Ссылка» — без серверного ключа
    expect(header('Тема').classes().some((c) => c.includes('sortable'))).toBe(false)
  })
})

describe('OutboxLogTab: фильтр по виду (4.4)', () => {
  it('событие — названием вида из каталога; фильтр вида уходит параметром запроса', async () => {
    setAuth(['ROLE_R_DELIVERY_LOG'])
    const w = mount(OutboxLogTab, { global: { stubs: { teleport: true } } })
    await settle()
    const table = w.find('[data-testid="outbox-table"]')
    expect(table.text()).toContain('Стадия цикла началась')
    expect(table.text()).toContain('stage-started')
    await pick(w, 'filter-event', 'stage-started')
    expect(deliveryApi.outbox).toHaveBeenLastCalledWith(
      expect.objectContaining({ event: 'stage-started', page: 1, page_size: 50 }))
  })
})
