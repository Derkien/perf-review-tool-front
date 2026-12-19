import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import Select from 'primevue/select'

// Уведомления — журнал по общему каркасу (change notifications-journal-table):
// таблица (время, вид с иконкой, текст, прочтение, действия), поиск, фильтр вида,
// плашка «Непрочитанные · N», «Открыть» → отметка + переход, «Прочитать все» →
// read-all + событие prtool:refresh-unread. Мокается только API-слой — клики
// проверяются по уходящим запросам с точными аргументами.
const h = vi.hoisted(() => ({
  mine: vi.fn(),
  markRead: vi.fn(async () => ({ ok: true })),
  readAll: vi.fn(async () => ({ ok: true })),
  push: vi.fn(),
}))

vi.mock('vue-router', () => ({ useRouter: () => ({ push: h.push }) }))

vi.mock('../src/api/endpoints', () => ({
  notificationsApi: { mine: h.mine, markRead: h.markRead, readAll: h.readAll },
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import NotificationsView from '../src/views/NotificationsView.vue'

/** страница ответа: два вида, одно непрочитанное; total > page_size для пагинатора */
function pageOf(overrides: Record<string, unknown> = {}) {
  const items = [
    { id: 7, event: 'stage-started', title: 'Стадия началась', body: 'Цикл «Осень»',
      url: '/#/staff/5', is_read: false, created_at: '2026-12-19T10:00:00' },
    { id: 6, event: 'cycle-closed', title: 'Цикл закрыт', body: '',
      url: null, is_read: true, created_at: '2026-12-18T09:00:00' },
  ]
  return {
    items, total: 45, unread_total: 3,
    events: { 'stage-started': 1, 'cycle-closed': 1 },
    kinds: { 'stage-started': 'Стадия цикла началась', 'cycle-closed': 'Цикл закрыт' },
    ...overrides,
  }
}

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

type Wrapper = ReturnType<typeof mount>

function mountView(): Wrapper {
  return mount(NotificationsView, { global: { stubs: { teleport: true } } })
}

const table = (w: Wrapper) => w.find('[data-testid="notifications-table"]')
const lastMine = () => h.mine.mock.lastCall?.[0] as Record<string, unknown> | undefined
/** заголовок колонки действий — по нему видно, прибита ли колонка к правому краю */
const actionsHead = (w: Wrapper) =>
  table(w).findAll('th').find((th) => th.text().trim() === 'Действия')!

beforeEach(() => {
  h.mine.mockReset()
  h.mine.mockImplementation(async () => pageOf())
  h.markRead.mockClear()
  h.readAll.mockClear()
  h.push.mockClear()
})

describe('NotificationsView: журнал уведомлений', () => {
  it('строки — таблицей: вид иконкой и названием, текст с переносом, прочтение тегом', async () => {
    const w = mountView()
    await settle()
    expect(table(w).find('.p-datatable').exists()).toBe(true)
    const heads = table(w).findAll('th').map((th) => th.text().trim())
    expect(heads).toEqual(['Время', 'Вид', 'Текст', 'Прочитано', 'Действия'])
    // иконка вида — из карты иконок (stage-started — флаг); название из kinds
    expect(table(w).find('.kind-icon').classes()).toContain('pi-flag')
    expect(table(w).text()).toContain('Стадия цикла началась')
    // код вида — только в подсказке у строки вида (как коды прав в матрице), не текстом
    expect(table(w).text()).not.toContain('stage-started')
    // текст держит ширину блоком: min-width на ячейке таблица игнорирует
    expect(table(w).find('.n-title').element.parentElement!.classList.contains('n-text')).toBe(true)
    // на широком экране колонка действий прибита, «Прочитано» на месте
    expect(actionsHead(w).classes()).toContain('p-datatable-frozen-column')
    expect(table(w).findAll('.col-read').length).toBeGreaterThan(0)
    // текст: title жирным, body ниже
    expect(table(w).find('.n-title').text()).toBe('Стадия началась')
    expect(table(w).text()).toContain('Цикл «Осень»')
    expect(table(w).find('[data-testid="notification-read-7"]').text()).toBe('не прочитано')
    expect(table(w).find('[data-testid="notification-read-6"]').text()).toBe('прочитано')
    // «Открыть» только у записи с url, «Прочитать» — только у непрочитанной
    expect(table(w).find('[data-testid="notification-open-7"]').exists()).toBe(true)
    expect(table(w).find('[data-testid="notification-open-6"]').exists()).toBe(false)
    expect(table(w).find('[data-testid="notification-mark-7"]').exists()).toBe(true)
    expect(table(w).find('[data-testid="notification-mark-6"]').exists()).toBe(false)
    // непрочитанная строка выделена
    const rows = table(w).findAll('tbody tr')
    expect(rows[0]!.classes()).toContain('row-unread')
    expect(rows[1]!.classes()).not.toContain('row-unread')
  })

  it('плашка «Непрочитанные · N» с числом unread_total; нажатие — запрос unread=true', async () => {
    const w = mountView()
    await settle()
    expect(h.mine).toHaveBeenCalledWith(expect.objectContaining({ page: 1, page_size: 30 }))
    const chip = w.find('[data-testid="unread-unread"]')
    expect(chip.text()).toBe('Непрочитанные · 3')
    await chip.trigger('click')
    await settle()
    expect(lastMine()).toMatchObject({ unread: true, page: 1 })
    expect(chip.attributes('aria-pressed')).toBe('true')
    await chip.trigger('click')
    await settle()
    expect(lastMine()!.unread).toBeUndefined()
  })

  it('«Открыть» — отметка прочитанным с id и переход по адресу уведомления', async () => {
    const w = mountView()
    await settle()
    await table(w).find('[data-testid="notification-open-7"]').trigger('click')
    await settle()
    expect(h.markRead).toHaveBeenCalledWith(7)
    // hash-префикс старых адресов снимается — роутеру нужен путь
    expect(h.push).toHaveBeenCalledWith('/staff/5')
    // прочитанная — тег обновился
    expect(table(w).find('[data-testid="notification-read-7"]').text()).toBe('прочитано')
  })

  it('«Прочитать» — только отметка, без перехода', async () => {
    const w = mountView()
    await settle()
    await table(w).find('[data-testid="notification-mark-7"]').trigger('click')
    await settle()
    expect(h.markRead).toHaveBeenCalledWith(7)
    expect(h.push).not.toHaveBeenCalled()
    expect(table(w).find('[data-testid="notification-read-7"]').text()).toBe('прочитано')
  })

  it('«Прочитать все» — read-all, перечитывание таблицы и событие prtool:refresh-unread', async () => {
    const refresh = vi.fn()
    window.addEventListener('prtool:refresh-unread', refresh)
    try {
      const w = mountView()
      await settle()
      await w.find('[data-testid="notifications-read-all"]').trigger('click')
      await settle()
      expect(h.readAll).toHaveBeenCalledTimes(1)
      expect(refresh).toHaveBeenCalled()
      expect(h.mine).toHaveBeenCalledTimes(2) // перечитали таблицу после отметки
    } finally {
      window.removeEventListener('prtool:refresh-unread', refresh)
    }
  })

  it('поиск уходит запросом q после debounce; варианты вида перечитываются', async () => {
    const w = mountView()
    await settle()
    await w.find('[data-testid="filter-nq"]').setValue('стадия')
    expect(h.mine).toHaveBeenCalledTimes(1) // debounce: сразу запроса нет
    await settle(400)
    expect(lastMine()).toMatchObject({ q: 'стадия', page: 1 })
    // варианты фильтра вида — facets нового ответа «название (число)»
    h.mine.mockImplementation(async () => pageOf({ events: { 'stage-started': 4 },
      kinds: { 'stage-started': 'Стадия цикла началась' } }))
    await w.find('[data-testid="filter-nq"]').setValue('стадия 2')
    await settle(400)
    const sel = w.findAllComponents(Select)
      .find((c) => c.attributes('data-testid') === 'filter-nevent')!
    const options = sel.props('options') as { label: string }[]
    expect(options[0]!.label).toBe('Стадия цикла началась (4)')
  })

  it('фильтр вида уходит запросом event', async () => {
    const w = mountView()
    await settle()
    const sel = w.findAllComponents(Select)
      .find((c) => c.attributes('data-testid') === 'filter-nevent')!
    sel.vm.$emit('update:modelValue', 'stage-started')
    await settle()
    expect(lastMine()).toMatchObject({ event: 'stage-started', page: 1 })
  })

  it('телефон: колонка действий не прибита (достигается прокруткой), «Прочитано» — под скрытие, действия на месте', async () => {
    const media = window.matchMedia
    window.matchMedia = ((q: string) => ({
      matches: q === '(max-width: 800px)', media: q, onchange: null,
      addListener: () => undefined, removeListener: () => undefined,
      addEventListener: () => undefined, removeEventListener: () => undefined,
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
    try {
      const w = mountView()
      await settle()
      // прибитые 110 px съедали треть экрана телефона; скрытие «Прочитано» — тем же
      // классом в media-правиле: css jsdom не считает, геометрия — в e2e (390×844)
      expect(actionsHead(w).classes()).not.toContain('p-datatable-frozen-column')
      expect(table(w).findAll('.col-read').length).toBeGreaterThan(0)
      expect(table(w).find('[data-testid="notification-open-7"]').exists()).toBe(true)
      expect(table(w).find('[data-testid="notification-mark-7"]').exists()).toBe(true)
      await w.unmount()
    } finally {
      window.matchMedia = media
    }
  })
})
