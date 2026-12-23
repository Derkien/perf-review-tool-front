import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount, config } from '@vue/test-utils'
import { defineComponent, h, reactive } from 'vue'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'

// История сессии (change session-history, приказ 22.12 order:21): лента всех
// действий с типом, актором и переходом к сущности; фильтры — в блоке таблицы
// (Т2/Т3); каждое действие — «клик → уходящий запрос» (память test-click-to-request).
const { api, pushMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
  api: {
    assessmentSessionHistory: vi.fn(),
    sessionGoals: vi.fn(async () => [{ code: 'regular', label: 'перф-ревью', deadline_days: 90 }]),
  },
}))

vi.mock('../src/api/endpoints', () => ({
  competenciesApi: api,
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))

const route = reactive({ path: '/sessions/6', fullPath: '/sessions/6',
  query: {} as Record<string, string>, params: { id: '6' } as Record<string, string>,
  hash: '', name: 'session-history', meta: {}, matched: [] })
vi.mock('vue-router', async (original) => ({
  ...await original<typeof import('vue-router')>(),
  useRoute: () => route,
  useRouter: () => ({ push: pushMock, replace: vi.fn(), back: vi.fn(),
    currentRoute: { value: route } }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

const LinkStub = defineComponent({
  props: { to: { type: [String, Object], required: true } },
  setup: (props, { slots }) => () => h('a', {
    'data-to': typeof props.to === 'string' ? props.to : JSON.stringify(props.to),
  }, slots.default?.()),
})
const MOUNT = { global: {
  stubs: { teleport: true, RouterLink: LinkStub },
  renderStubDefaultSlot: true,
  directives: { tooltip: {} },
} }

import SessionHistoryView from '../src/views/SessionHistoryView.vue'
import { useAuth } from '../src/stores/auth'
import { createPinia, setActivePinia } from 'pinia'
import type { SessionHistory, SessionHistoryEvent } from '../src/api/endpoints'

const ev = (type: SessionHistoryEvent['type'], summary: string,
            actor: { id: number; name: string } | null = null,
            at = '2026-12-20T11:08:45') =>
  ({ at, type, actor, summary, entity: { kind: 'session', id: 6, label: 'Ванков Сергей' } })

function feedOf(): SessionHistory {
  return {
    session: { id: 6, employee_id: 8, employee_name: 'Ванков Сергей', goal: 'regular',
               status: 'open', deadline: '2027-03-20', launch_id: 7 },
    events: [
      ev('session', 'Сессия запущена', { id: 1, name: 'Админов Админ' }, '2026-12-20T11:08:45'),
      ev('side', 'Сторона «soft» — подтверждена', { id: 4, name: 'Логинов Пётр' },
         '2026-12-20T11:08:45'),
      ev('mark', 'Отметка «Язык»: Основной 1', { id: 4, name: 'Логинов Пётр' },
         '2026-12-20T11:08:46'),
      ev('side', 'Сторона «soft» — возвращена в работу — ответственный снят с реестра '
         + 'версии схемы', null, '2026-12-20T11:09:00'),
    ],
  }
}

function signIn(perms: string[]) {
  setActivePinia(createPinia())
  useAuth().me = { id: 1, email: 'admin@itgri.ru', full_name: 'Админ', role: 'admin',
    roles: ['admin'], permissions: perms, has_subordinates: false } as never
}

async function settle(ms = 20) {
  await flushPromises()
  await new Promise((r) => setTimeout(r, ms))
}

function el(w: ReturnType<typeof mount>, testid: string) {
  return w.find(`[data-testid="${testid}"]`)
}

async function screen(body: SessionHistory, perms = ['ROLE_U_COMPETENCY_MATRIX']) {
  signIn(perms)
  api.assessmentSessionHistory.mockResolvedValue(body)
  const w = mount(SessionHistoryView, MOUNT)
  await settle()
  return w
}

beforeEach(() => {
  vi.clearAllMocks()
  route.params = { id: '6' }
})

describe('SessionHistoryView: лента событий сессии', () => {
  it('запрашивает ленту этой сессии и показывает шапку с сотрудником и целью словами', async () => {
    const w = await screen(feedOf())
    expect(api.assessmentSessionHistory).toHaveBeenCalledWith(6)
    expect(el(w, 'session-history-subject').text()).toContain('Ванков Сергей')
    expect(el(w, 'session-history-subject').text()).toContain('перф-ревью')
    expect(el(w, 'session-history-subject').text()).toContain('запуск #7')
    w.unmount()
  })

  it('возврат на карточку сессии — явной ссылкой в шапке (заказчик 23.12: «к карточке самой тоже нужно дать возможность перейти»)', async () => {
    const w = await screen(feedOf())
    const exit = el(w, 'session-history-card')
    expect(exit.text()).toBe('← Карточка сессии')
    expect(exit.attributes('data-to')).toBe('/staff/8?session=6')
    w.unmount()
  })

  it('лента содержит события разных типов с подписями и акторами; система — без имени', async () => {
    const w = await screen(feedOf())
    const table = el(w, 'session-history-table')
    expect(table.text()).toContain('Сессия запущена')
    expect(table.text()).toContain('Сторона «soft» — подтверждена')
    expect(table.text()).toContain('снят с реестра')
    expect(table.text()).toContain('система') // актёра нет — система
    w.unmount()
  })

  it('фильтр по типу: выбранный тип оставляет только свои строки', async () => {
    const w = await screen(feedOf())
    // MultiSelect фильтра типа: компонент PrimeVue — клик по строке опции в overlay;
    // фильтрация проверяется напрямую через состояние модели фильтра
    const multiselect = w.findAll('.p-multiselect').find((c) =>
      c.attributes('data-testid') === 'session-history-type')
    expect(multiselect).toBeTruthy()
    ;(w.vm as unknown as { fTypes: string[] | null }).fTypes = ['mark']
    await flushPromises()
    const rows = el(w, 'session-history-table').findAll('tbody tr')
    expect(rows.length).toBe(1)
    expect(rows[0]!.text()).toContain('Отметка')
    w.unmount()
  })

  it('поиск по событию оставляет строки с подстрокой', async () => {
    const w = await screen(feedOf())
    await el(w, 'session-history-q').setValue('подтверждена')
    await flushPromises()
    const rows = el(w, 'session-history-table').findAll('tbody tr')
    expect(rows.length).toBe(1)
    expect(rows[0]!.text()).toContain('подтверждена')
    w.unmount()
  })

  it('переход к сущности (Н5): значок действия ведёт в карточку сотрудника на сессии', async () => {
    const w = await screen(feedOf())
    await el(w, 'history-open-mark').trigger('click')
    expect(pushMock).toHaveBeenCalledWith('/staff/8?session=6')
    w.unmount()
  })

  it('родитель-крошка «все сессии» — только держателю входа в реестр (Ф2)', async () => {
    const withEntry = await screen(feedOf(),
      ['ROLE_U_COMPETENCY_MATRIX', 'ROLE_U_COMPETENCY_REASSESSMENT'])
    expect(el(withEntry, 'session-history-registry').exists()).toBe(true)
    withEntry.unmount()
    const without = await screen(feedOf(), ['ROLE_U_COMPETENCY_MATRIX'])
    expect(el(without, 'session-history-registry').exists()).toBe(false)
    without.unmount()
  })
})

describe('подпись ссылки к журналу называет, что откроется (Н12; заказчик 23.12: «кликаю на историю и получаю ее в модалке»)', () => {
  it('окно переходов — «Переходы →» (у цикла — «Переходы цикла →»); словом «История» зовётся только страница сессии', () => {
    const root = resolve(__dirname, '../src')
    const vue = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
      const full = join(dir, name)
      return statSync(full).isDirectory() ? vue(full) : name.endsWith('.vue') ? [full] : []
    })
    const component = readFileSync(join(root, 'components/EntityTransitionsLink.vue'), 'utf8')
    expect(component).toContain("{ label: 'Переходы →'")
    const offences = vue(root).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/<EntityTransitionsLink[\s\S]*?\/>/g)]
        // без явной подписи — дефолт компонента (проверен выше); явная — только «Переходы»
        .filter((m) => /label="/.test(m[0]) && !/label="Переходы( цикла)? →"/.test(m[0]))
        .map(() => relative(root, file)))
    expect(offences, 'ссылка на окно переходов подписана не «Переходы →»').toEqual([])
  })
})
