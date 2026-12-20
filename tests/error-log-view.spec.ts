import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { mount, config, enableAutoUnmount } from '@vue/test-utils'
import type { Plugin } from 'vue'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import Select from 'primevue/select'
import { createPinia, setActivePinia } from 'pinia'
import { useAuth } from '../src/stores/auth'

// Раздел «Журнал ошибок» (openspec: error-journal, приёмка 20.12): вкладки «Ошибки» /
// «Сбои доставки», активная вкладка — в адресе (?tab=), «Очистить журнал» с модалкой,
// «Скопировать всё» в буфер. Вкладка сбоев — тот же журнал рассылки (OutboxLogTab)
// с фильтром «не отправлено», только с правом ROLE_R_DELIVERY_LOG. Журнал
// (src/api/errors) — модуль с состоянием: подменяем хранилищем с тем же контрактом,
// тесты чистят его в beforeEach — порядок и соседи не важны.
const h = vi.hoisted(() => ({
  toastAdd: vi.fn(),
  outbox: vi.fn(async () => ({
    total: 1,
    items: [{ id: 3, channel: 'email', event: 'deadline-reminder', recipient: 'a@x.ru',
              subject: 'Срок', status: 'failed', attempts: 3, last_error: 'SMTP timeout',
              created_at: '2026-12-19T10:00:00', sent_at: null }],
  })),
  kinds: vi.fn(async () => ({
    channels: ['inapp', 'email'],
    kinds: [{ code: 'deadline-reminder', title: 'Напоминание о сроке', trigger: '', audience: '',
              link: '', machine: null, machine_title: null, enabled: true,
              disabled_by: null, disabled_at: null }],
  })),
  push: vi.fn(),
  entries: [] as Record<string, unknown>[],
  /** адрес страницы: активная вкладка раздела живёт в ?tab= — мок хранит его реактивно */
  q: {} as Record<string, unknown>,
  setQuery: null as unknown as (next: Record<string, unknown>) => void,
  // реализация через h.setQuery: mockReset перед тестом восстанавливает её как исходную
  replace: vi.fn(async (loc?: { query?: Record<string, unknown> }) => {
    h.setQuery((loc?.query as Record<string, unknown>) ?? {})
  }),
  /** тот же контракт, что logError в src/api/errors: запись свежими вперёд + событие */
  logError(entry: Record<string, unknown>) {
    const full = { at: new Date().toISOString(), route: '#/test', ...entry }
    h.entries.unshift(full)
    window.dispatchEvent(new CustomEvent('prtool:error-logged', { detail: full }))
  },
  clearErrorLog() {
    h.entries.length = 0
    window.dispatchEvent(new CustomEvent('prtool:error-logged'))
  },
}))

vi.mock('../src/api/errors', () => ({
  getErrorLog: () => h.entries,
  logError: h.logError,
  clearErrorLog: () => h.clearErrorLog(),
  notifyApiError: vi.fn(),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))

vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: h.toastAdd }) }))

vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  const query = reactive(h.q)
  h.setQuery = (next) => {
    Object.keys(query).forEach((k) => delete query[k])
    Object.assign(query, next)
  }
  return {
    useRouter: () => ({ push: h.push, replace: (loc?: { query?: Record<string, unknown> }) => h.replace(loc) }),
    useRoute: () => ({ path: '/errors', params: {}, query, hash: '' }),
  }
})

vi.mock('../src/api/endpoints', () => ({
  authApi: { config: vi.fn(async () => ({ auth_mode: 'dev', keycloak_server_url: '',
    keycloak_realm: '', keycloak_client_id: '' })), devToken: vi.fn(async () => 'x'),
    me: vi.fn(async () => ({ id: 1 })) },
  notificationsApi: { unreadCount: vi.fn(async () => ({ count: 0, open_assignments: 0 })) },
  statesApi: { catalog: vi.fn(async () => ({ types: [] })),
               transitions: vi.fn(async () => ({ items: [], total: 0, facets: {} })) },
  postActivity: vi.fn(async () => undefined),
  deliveryApi: { outbox: h.outbox, kinds: h.kinds },
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import { defineComponent, h as vh } from 'vue'
import ErrorLogView from '../src/views/ErrorLogView.vue'
import AppLayout from '../src/layouts/AppLayout.vue'
import AppConfirmDialog from '../src/components/AppConfirmDialog.vue'

// компоненты с модульным состоянием (реактивный адрес в моке vue-router) не должны
// доживать до соседа: вьюхи размонтируются после каждого теста
enableAutoUnmount(afterEach)

const RouterLinkStub = { template: '<a :href="to"><slot /></a>', props: ['to'] }

const clipboard = vi.hoisted(() => ({ writeText: vi.fn(async (_text: string) => undefined) }))

beforeEach(() => {
  h.entries.length = 0
  h.toastAdd.mockClear()
  h.outbox.mockClear()
  h.kinds.mockClear()
  h.push.mockClear()
  h.setQuery({})
  clipboard.writeText.mockClear()
  Object.defineProperty(window.navigator, 'clipboard',
    { value: { writeText: clipboard.writeText }, configurable: true })
})

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

type Wrapper = ReturnType<typeof mount>

function setAuth(perms: string[]) {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = { id: 1, email: 'a@x.ru', full_name: 'A', role: 'admin', permissions: perms,
              has_subordinates: true } as never
  return auth
}

function mountView(view: unknown, perms: string[], extraPlugins: Plugin[] = []): Wrapper {
  setAuth(perms)
  return mount(view as never, {
    global: { stubs: { teleport: true, RouterLink: RouterLinkStub }, plugins: extraPlugins },
  })
}

/** вью вместе с синглтоном модалки подтверждения: «Очистить журнал» идёт через ask() */
const ViewWithConfirm = defineComponent({
  render: () => vh('div', [vh(ErrorLogView as never), vh(AppConfirmDialog as never)]),
})

const table = (w: Wrapper) => w.find('[data-testid="error-log-table"]')

async function clickModalButton(w: Wrapper, label: string) {
  const btn = w.find('.p-dialog').findAll('button').find((b) => b.text() === label)
  expect(btn, `кнопка «${label}» модалки`).toBeTruthy()
  await btn!.trigger('click')
  await settle()
}

describe('ErrorLogView: журнал ошибок (вкладка «Ошибки»)', () => {
  it('записи — таблицей с русскими видами: запрос к серверу, сбой отрисовки, исключение', async () => {
    h.logError({ kind: 'api', message: 'не найдено', url: '/api/v1/staff/employees/99',
                 status: 404, route: '#/staff/99' })
    h.logError({ kind: 'render', message: 'рендер сломался' })
    h.logError({ kind: 'unhandled', message: 'что-то упало' })
    const w = mountView(ErrorLogView, [])
    await settle() // журнал читается в onMounted — ждём рендер
    // таблица — PrimeVue (голый DataTable без импорта не имеет p-datatable)
    expect(table(w).find('.p-datatable').exists()).toBe(true)
    const heads = table(w).findAll('th').map((th) => th.text().trim())
    expect(heads).toEqual(['Время', 'Вид', 'Сообщение', 'Код ответа', 'Экран', 'Действия'])
    const text = table(w).text()
    expect(text).toContain('запрос к серверу')
    expect(text).toContain('сбой отрисовки')
    expect(text).toContain('исключение')
    expect(text).toContain('не найдено')
    expect(text).toContain('404')
    expect(text).toContain('/staff/99')
  })

  it('пустое состояние объясняет: что попадает, сколько хранится, что делать', async () => {
    const w = mountView(ErrorLogView, [])
    await settle()
    const empty = w.find('[data-testid="error-log-table-empty"]')
    expect(empty.exists()).toBe(true)
    expect(empty.text()).toContain('браузере')
    expect(empty.text()).toContain('48 часов')
    expect(empty.text()).toContain('поддержку')
  })

  it('«Скопировать всё» кладёт в буфер JSON всего журнала и тостит успех', async () => {
    h.logError({ kind: 'api', message: 'бэкенд 500', status: 500 })
    const w = mountView(ErrorLogView, [])
    await settle()
    await w.find('[data-testid="error-log-copy-all"]').trigger('click')
    await settle()
    expect(clipboard.writeText).toHaveBeenCalledTimes(1)
    const text = clipboard.writeText.mock.calls[0]![0] as string
    const parsed = JSON.parse(text) as { message: string }[]
    expect(parsed).toHaveLength(1)
    expect(parsed[0]!.message).toBe('бэкенд 500')
    expect(h.toastAdd).toHaveBeenCalledWith(expect.objectContaining({ summary: 'Скопировано' }))
  })

  it('«Скопировать» в строке кладёт JSON одной записи', async () => {
    h.logError({ kind: 'api', message: 'первая' })
    h.logError({ kind: 'api', message: 'вторая' })
    const w = mountView(ErrorLogView, [])
    await settle()
    // кнопка в строке, не «Скопировать всё» над таблицей: скоуп на tbody
    await table(w).find('tbody [data-testid^="error-log-copy-"]').trigger('click')
    await settle()
    const parsed = JSON.parse(clipboard.writeText.mock.calls[0]![0] as string) as { message: string }
    expect(parsed.message).toBe('вторая') // первая строка — свежая запись
  })

  it('новая запись появляется по событию prtool:error-logged', async () => {
    const w = mountView(ErrorLogView, [])
    await settle()
    expect(w.find('[data-testid="error-log-table-empty"]').exists()).toBe(true)
    h.logError({ kind: 'render', message: 'упало после открытия' })
    await settle()
    expect(table(w).text()).toContain('упало после открытия')
  })

  it('поиск и вид сужают журнал на клиенте', async () => {
    h.logError({ kind: 'api', message: 'нет сотрудника', status: 404 })
    h.logError({ kind: 'render', message: 'график не отрисовался' })
    const w = mountView(ErrorLogView, [])
    await settle()
    expect(table(w).findAll('tbody tr').length).toBe(2)
    await w.find('[data-testid="error-log-q"]').setValue('сотрудника')
    expect(table(w).findAll('tbody tr').length).toBe(1)
    await w.find('[data-testid="error-log-q"]').setValue('')
    // вид «сбой отрисовки» — Select эмитит update:modelValue (как выбор пользователя)
    const sel = w.findAllComponents(Select)
      .find((c) => c.attributes('data-testid') === 'error-log-kind')!
    sel.vm.$emit('update:modelValue', 'render')
    await settle()
    expect(table(w).text()).toContain('график не отрисовался')
    expect(table(w).text()).not.toContain('нет сотрудника')
  })

  it('«Очистить журнал» — модалка подтверждения, ОК опустошает журнал', async () => {
    h.logError({ kind: 'api', message: 'для очистки' })
    const w = mountView(ViewWithConfirm, [])
    await settle()
    await w.find('[data-testid="error-log-clear"]').trigger('click')
    await settle()
    // модалка называет действие и что очищается, до нажатия
    const modal = w.find('.p-dialog')
    expect(modal.exists()).toBe(true)
    expect(modal.text()).toContain('Очистить журнал ошибок')
    expect(modal.text()).toContain('необратимо')
    await clickModalButton(w, 'Очистить')
    expect(h.entries).toHaveLength(0)
    expect(w.find('[data-testid="error-log-table-empty"]').exists()).toBe(true)
  })

  it('«Очистить журнал» — отмена в модалке записи оставляет', async () => {
    h.logError({ kind: 'api', message: 'остаюсь' })
    const w = mountView(ViewWithConfirm, [])
    await settle()
    await w.find('[data-testid="error-log-clear"]').trigger('click')
    await settle()
    await clickModalButton(w, 'Отмена')
    expect(h.entries).toHaveLength(1)
    expect(table(w).text()).toContain('остаюсь')
  })
})

describe('ErrorLogView: вкладка «Сбои доставки» (право ROLE_R_DELIVERY_LOG)', () => {
  it('вкладка из адреса (?tab=delivery) открывается с фильтром «не отправлено»', async () => {
    h.setQuery({ tab: 'delivery' })
    const w = mountView(ErrorLogView, ['ROLE_R_DELIVERY_LOG'])
    await settle()
    expect(h.outbox).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed' }))
    const outboxTable = w.find('[data-testid="outbox-table"]')
    expect(outboxTable.exists()).toBe(true)
    expect(outboxTable.text()).toContain('a@x.ru')
    expect(outboxTable.text()).toContain('SMTP timeout')
  })

  it('вкладка ленива: без ?tab=delivery данные сбоев не запрашиваются', async () => {
    const w = mountView(ErrorLogView, ['ROLE_R_DELIVERY_LOG'])
    await settle()
    expect(w.find('[data-testid="outbox-table"]').exists()).toBe(false)
    expect(h.outbox).not.toHaveBeenCalled()
    // клик по вкладке — адрес меняется, вкладка открывается, данные приходят
    await w.find('[data-testid="tab-delivery"]').trigger('click')
    await settle()
    expect(h.replace).toHaveBeenCalledWith(expect.objectContaining({ query: { tab: 'delivery' } }))
    expect(h.outbox).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed' }))
  })

  it('без права вкладки нет и URL чужой вкладки не открывается — запроса нет', async () => {
    h.setQuery({ tab: 'delivery' })
    const w = mountView(ErrorLogView, [])
    await settle()
    expect(w.find('[data-testid="tab-delivery"]').exists()).toBe(false)
    expect(w.find('[data-testid="outbox-table"]').exists()).toBe(false)
    expect(h.outbox).not.toHaveBeenCalled()
    expect(h.kinds).not.toHaveBeenCalled()
    // раздел остаётся на журнале ошибок
    expect(table(w).exists()).toBe(true)
  })
})

describe('AppLayout: кнопка журнала ошибок ведёт в раздел', () => {
  it('клик по error-log-button — переход на /errors', async () => {
    h.logError({ kind: 'api', message: 'для значка' })
    // шаблон шапки зовёт $router/$route — глобальные свойства плагина роутера
    const fakeRouter = {
      install(app: { config: { globalProperties: Record<string, unknown> } }) {
        app.config.globalProperties.$router = { push: h.push }
        app.config.globalProperties.$route = { path: '/dashboard', params: {}, query: {}, hash: '' }
      },
    }
    const w = mountView(AppLayout, ['ROLE_R_DASHBOARD'], [fakeRouter])
    const btn = w.find('[data-testid="error-log-button"]')
    expect(btn.exists()).toBe(true)
    await btn.trigger('click')
    expect(h.push).toHaveBeenCalledWith('/errors')
  })
})
