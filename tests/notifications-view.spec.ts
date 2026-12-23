import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import Select from 'primevue/select'

// Уведомления — журнал по общему каркасу (change notifications-journal-table):
// таблица (время, вид с иконкой, текст, прочтение, действия), поиск, фильтр вида,
// плашка «Непрочитанные · N», «Открыть» → отметка + переход, «Прочитать все» (кнопка с
// подписью) → read-all + событие prtool:refresh-unread, массовая отметка выбранных —
// одним запросом с id. Мокается только API-слой — клики проверяются по уходящим
// запросам с точными аргументами.
const h = vi.hoisted(() => ({
  mine: vi.fn(),
  markRead: vi.fn(async () => ({ ok: true })),
  readAll: vi.fn(async () => ({ ok: true })),
  // ids — чтобы тест массы мог завести stateful-ответ (после отметки список
  // перечитывается — «Непрочитанные» по умолчанию)
  read: vi.fn(async (_ids?: number[]) => ({ updated: _ids?.length ?? 3 })),
  push: vi.fn(),
}))

vi.mock('vue-router', () => ({ useRouter: () => ({ push: h.push }) }))

vi.mock('../src/api/endpoints', () => ({
  notificationsApi: { mine: h.mine, markRead: h.markRead, readAll: h.readAll, read: h.read },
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
  h.read.mockClear()
  h.read.mockImplementation(async () => ({ updated: 3 }))
  h.push.mockClear()
})

describe('NotificationsView: журнал уведомлений', () => {
  it('строки — таблицей: вид иконкой и названием, текст с переносом, прочтение тегом', async () => {
    const w = mountView()
    await settle()
    expect(table(w).find('.p-datatable').exists()).toBe(true)
    // первая колонка — галочки массовой отметки (без заголовка)
    expect(table(w).findAll('th').map((th) => th.text().trim()))
      .toEqual(['', 'Время', 'Вид', 'Текст', 'Прочитано', 'Действия'])
    // иконка вида — из карты иконок (stage-started — флаг); название из kinds
    expect(table(w).find('.kind-icon').classes()).toContain('pi-flag')
    // иконка и название — в kind-cell с зазором (перенос в шаблоне Vue схлопывает:
    // без flex они клеились вплотную)
    expect(table(w).find('.kind-cell').classes()).toContain('kind-cell')
    expect(table(w).find('.kind-cell .kind-title').text()).toBe('Стадия цикла началась')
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

  it('Т12/D9: «Непрочитанные» нажата по умолчанию — первый запрос с unread=true; снятие — без unread', async () => {
    const w = mountView()
    await settle()
    expect(h.mine).toHaveBeenCalledWith(
      expect.objectContaining({ unread: true, page: 1, page_size: 30 }))
    const chip = w.find('[data-testid="unread-unread"]')
    expect(chip.text()).toBe('Непрочитанные · 3')
    expect(chip.attributes('aria-pressed')).toBe('true')
    // снятие плашки — запрос без unread
    await chip.trigger('click')
    await settle()
    expect(lastMine()!.unread).toBeUndefined()
    expect(chip.attributes('aria-pressed')).toBe('false')
    // нажатие обратно — снова unread=true
    await chip.trigger('click')
    await settle()
    expect(lastMine()).toMatchObject({ unread: true, page: 1 })
  })

  it('пусто под «Непрочитанными» — сказано, где прочитанные (К5)', async () => {
    h.mine.mockImplementation(async () => pageOf({ items: [], total: 0, unread_total: 0 }))
    const w = mountView()
    await settle()
    expect(w.find('[data-testid="notifications-table-empty"]').text())
      .toContain('Непрочитанных нет')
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

  it('«Прочитать все» — кнопка с подписью (заказчик 20.12: значок не находили); read-all, перечитывание, событие prtool:refresh-unread',
    async () => {
      const refresh = vi.fn()
      window.addEventListener('prtool:refresh-unread', refresh)
      try {
        const w = mountView()
        await settle()
        const all = w.find('[data-testid="notifications-read-all"]')
        expect(all.text()).toBe('Прочитать все')
        expect(all.attributes('disabled')).toBeUndefined()
        await all.trigger('click')
        await settle()
        expect(h.readAll).toHaveBeenCalledTimes(1)
        expect(refresh).toHaveBeenCalled()
        expect(h.mine).toHaveBeenCalledTimes(2) // перечитали таблицу после отметки
        w.unmount()
        // непрочитанных нет — кнопка недоступна
        h.mine.mockImplementation(async () => pageOf({ unread_total: 0 }))
        const quiet = mountView()
        await settle()
        expect(quiet.find('[data-testid="notifications-read-all"]').attributes('disabled')).toBeDefined()
      } finally {
        window.removeEventListener('prtool:refresh-unread', refresh)
      }
    })

  it('массовая отметка: галочки только у непрочитанных; «Прочитать выбранные» — один запрос с id выбранных',
    async () => {
      const item = (id: number, is_read: boolean) => ({
        id, event: 'stage-started', title: `Уведомление ${id}`, body: '', url: null,
        is_read, created_at: '2026-12-19T10:00:00' })
      // лист отвечает по факту отметок (после массы с «Непрочитанными» список
      // перечитывается — Т12/D9): отмеченные приходят прочитанными
      const readIds = new Set<number>()
      h.mine.mockImplementation(async () => pageOf({ unread_total: 4 - readIds.size,
        items: [item(7, readIds.has(7)), item(6, true), item(5, readIds.has(5)),
          item(4, readIds.has(4))] }))
      h.read.mockImplementation(async (ids?: number[]) => {
        for (const id of ids ?? []) readIds.add(id)
        return { updated: ids?.length ?? 0 }
      })
      const refresh = vi.fn()
      window.addEventListener('prtool:refresh-unread', refresh)
      try {
        const w = mountView()
        await settle()
        // у прочитанной строки галочки нет — отмечать нечего
        expect(table(w).find('[data-testid="notifications-table-check-6"]').exists()).toBe(false)
        expect(w.find('[data-testid="notifications-read-selected"]').exists()).toBe(false)
        for (const id of [7, 5, 4]) {
          await table(w).find(`[data-testid="notifications-table-check-${id}"] input`).trigger('change')
        }
        const bar = w.find('.mass-bar')
        expect(bar.text()).toContain('выбрано: 3')
        await w.find('[data-testid="notifications-read-selected"]').trigger('click')
        await settle()
        // один запрос ровно с тремя идентификаторами
        expect(h.read).toHaveBeenCalledTimes(1)
        expect(h.read).toHaveBeenCalledWith([7, 5, 4])
        // строки отмечены; выбор снят
        for (const id of [7, 5, 4]) {
          expect(table(w).find(`[data-testid="notification-read-${id}"]`).text()).toBe('прочитано')
        }
        expect(w.find('.mass-bar').exists()).toBe(false)
        // счётчик плашки — уменьшен на число непрочитанных из ответа: 4 − 3
        expect(w.find('[data-testid="unread-unread"]').text()).toBe('Непрочитанные · 1')
        expect(refresh).toHaveBeenCalled()
      } finally {
        window.removeEventListener('prtool:refresh-unread', refresh)
      }
    })

  it('«выбрать все» — непрочитанные строки страницы; «Снять выбор» очищает панель', async () => {
    const item = (id: number, is_read: boolean) => ({
      id, event: 'stage-started', title: `Уведомление ${id}`, body: '', url: null,
      is_read, created_at: '2026-12-19T10:00:00' })
    h.mine.mockImplementation(async () => pageOf({ items: [item(7, false), item(6, true), item(5, false)] }))
    const w = mountView()
    await settle()
    await table(w).find('[data-testid="notifications-table-check-all"] input').trigger('change')
    expect(w.find('.mass-bar').text()).toContain('выбрано: 2')
    const clear = w.find('.mass-bar').findAll('button').find((b) => b.text() === 'Снять выбор')!
    await clear.trigger('click')
    expect(w.find('.mass-bar').exists()).toBe(false)
    expect(h.read).not.toHaveBeenCalled()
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

  it('телефон: список — время и вид строкой под текстом, колонки «Время», «Вид» и «Прочитано» скрыты, действия — на месте в прибитой колонке (заказчик 20.12)', async () => {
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
      // на 390 px отдельные колонки времени и вида прятали текст за горизонтальной
      // прокруткой — журнал читается списком: мета-строка «дд.мм чч:мм · вид» под текстом
      expect(table(w).findAll('th').map((th) => th.text().trim())).toEqual(['', 'Текст', 'Действия'])
      expect(table(w).findAll('.col-read')).toHaveLength(0)
      expect(table(w).find('.n-title').text()).toBe('Стадия началась')
      expect(table(w).text()).toContain('Цикл «Осень»')
      const metas = table(w).findAll('[data-testid="notification-meta"]')
        .map((m) => m.text().replace(/\s+/g, ' ').trim())
      expect(metas[0]).toMatch(/^\d{2}\.\d{2} \d{2}:\d{2} · Стадия цикла началась$/)
      expect(table(w).find('[data-testid="notification-meta"] .kind-icon').classes()).toContain('pi-flag')
      // и в телефонной мете иконка вида — в kind-cell с зазором
      expect(table(w).find('[data-testid="notification-meta"] .kind-cell').exists()).toBe(true)
      // закреплена на любом экране — как в браузере; уплотнение до значков — тем же
      // правилом AppTable в media: css jsdom не считает, геометрия — в e2e (390×844)
      expect(actionsHead(w).classes()).toContain('p-datatable-frozen-column')
      expect(table(w).find('[data-testid="notification-open-7"]').exists()).toBe(true)
      expect(table(w).find('[data-testid="notification-mark-7"]').exists()).toBe(true)
      await w.unmount()
    } finally {
      window.matchMedia = media
    }
  })
})
