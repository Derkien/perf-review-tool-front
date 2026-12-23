import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config, RouterLinkStub } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import Select from 'primevue/select'
import { createPinia, setActivePinia } from 'pinia'

const { routerPush, routerReplace, routeMock, confirmAsk } = await vi.hoisted(() => ({
  routerPush: vi.fn(async () => undefined),
  routerReplace: vi.fn(async () => undefined),
  // адрес — мок: фильтр цикла живёт в адресе (ссылка-число гайда стадии, Т5)
  routeMock: { path: '/calibration', query: {} as Record<string, string> },
  confirmAsk: vi.fn(async () => 'ok'),
}))

// страницы сессий по фильтрам: list — {items,total} (К.2: черновики и сессии вместе)
vi.mock('../src/api/endpoints', () => ({
  reviewsApi: { cycles: vi.fn(async () => [
    { id: 3, name: 'Цикл осень', stage: 'calibration' },
    { id: 4, name: 'Цикл зима', stage: 'closed' },
  ]) },
  adminApi: { users: vi.fn(async () => []) },
  calibrationApi: {
    sessions: vi.fn(async () => ({
      items: [
        { id: 3, kind: 'draft', status: 'draft', title: 'Черновик #3', cycle_id: 3,
          group: '', host_user_id: null, host: '', scheduled_at: null,
          buckets: 2, employees: 14, participants: 5, items_total: 0, items_fixed: 0,
          confirmed_step: 'params', launched: false, can_open: false },
        { id: 4, kind: 'draft', status: 'draft', title: 'Черновик #4', cycle_id: 3,
          group: '', host_user_id: null, host: '', scheduled_at: null,
          buckets: 1, employees: 3, participants: 2, items_total: 0, items_fixed: 0,
          confirmed_step: 'check', launched: true, can_open: false },
        { id: 5, kind: 'session', status: 'in_progress', title: 'Сессия бэкенд', cycle_id: 3,
          group: 'backend', host_user_id: 2, host: 'Лидеров Лид',
          scheduled_at: '2026-12-20T10:00', buckets: 0, employees: 5, participants: 4,
          items_total: 5, items_fixed: 2, confirmed_step: null, launched: true, can_open: true },
        { id: 6, kind: 'session', status: 'in_progress', title: 'Чужая сессия', cycle_id: 3,
          group: 'qa', host_user_id: 9, host: 'Чужой Чуж', scheduled_at: null,
          buckets: 0, employees: 2, participants: 2, items_total: 2, items_fixed: 0,
          confirmed_step: null, launched: true, can_open: false },
        { id: 7, kind: 'draft', status: 'draft', title: 'Черновик другого цикла', cycle_id: 4,
          group: '', host_user_id: null, host: '', scheduled_at: null,
          buckets: 1, employees: 4, participants: 2, items_total: 0, items_fixed: 0,
          confirmed_step: 'params', launched: false, can_open: false },
      ],
      total: 5,
      counts: { open: 4, closed: 2 },
      facets: { draft: 4, scheduled: 1, in_progress: 1, finalizing: 0, closed: 2, cancelled: 0 },
      date_facets: { week: 1, month: 0, later: 0 },
      hosts: [{ user_id: 2, name: 'Лидеров Лид' }, { user_id: 9, name: 'Чужой Чуж' }],
    })),
    createDraft: vi.fn(async () => ({ id: 9, cycle_id: 3, title: 'Черновик #9',
      author_user_id: 1, confirmed_step: 'composition', launched_at: null,
      buckets: [], excluded: [], sessions: [] })),
    deleteDraft: vi.fn(async () => ({ ok: true })),
    aiTemplate: vi.fn(async () => new Blob(['t'])),
    aiExport: vi.fn(async () => new Blob(['x'])),
    aiImport: vi.fn(async () => ({ imported: 1, conflicts: [] })),
  },
  trackAction: vi.fn(),
}))
// RouterLink в моке — простой <a data-to>: факт ссылки и её адрес проверяются по атрибуту
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: routerPush, replace: routerReplace }),
  useRoute: () => routeMock,
  RouterLink: { props: ['to'], template: '<a :data-to="String(to)"><slot /></a>' },
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask: confirmAsk }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import CalibrationListView from '../src/views/CalibrationListView.vue'
import { calibrationApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'

async function settle(ms = 20) { await new Promise((r) => setTimeout(r, ms)) }

function mountPage() {
  setActivePinia(createPinia())
  useAuth().me = {
    id: 1, email: 'a@example.com', full_name: 'A', role: 'admin', roles: ['admin'],
    permissions: ['ROLE_C_CALIBRATION', 'ROLE_R_USERS', 'ROLE_U_AI_PACK'], has_subordinates: false,
  } as any
  return mount(CalibrationListView, {
    global: { stubs: { teleport: true, RouterLink: RouterLinkStub } },
  })
}

async function pick(w: ReturnType<typeof mount>, testid: string, value: unknown) {
  const sel = w.findAllComponents(Select).find((c) => c.attributes('data-testid') === testid)
  if (!sel) throw new Error(`Select ${testid} not found`)
  // как пользователь: и модель, и событие change (на него смотрят фильтры)
  sel.vm.$emit('update:modelValue', value)
  sel.vm.$emit('change', { value })
  await settle()
}

describe('CalibrationListView: одна таблица черновиков и сессий (К.2)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('Т12: старт на «Открытых» — первый запрос state=open, числа плашек состояния — сервера', async () => {
    const w = mountPage()
    await settle()
    expect(calibrationApi.sessions).toHaveBeenCalledWith(
      expect.objectContaining({ state: 'open', page: 1 }))
    const openChip = w.find('[data-testid="calibration-open"]')
    expect(openChip.attributes('aria-pressed')).toBe('true')
    expect(openChip.text()).toBe('Открытые · 4')
    expect(w.find('[data-testid="calibration-closed"]').text()).toBe('Закрытые · 2')
    expect(w.find('[data-testid="calibration-all"]').text()).toBe('Все')
  })

  it('порядок — ответ сервера (внимания, Т12); клик «Закрытые» — запрос state=closed', async () => {
    const w = mountPage()
    await settle()
    // строки в том порядке, как отдал сервер: черновик #3, #4, сессии, черновик другого цикла
    const rows = w.findAll('[data-testid="calibration"] tbody tr').map((r) => r.text())
    expect(rows[0]).toContain('Черновик #3')
    expect(rows[1]).toContain('Черновик #4')
    expect(rows[2]).toContain('Сессия бэкенд')
    expect(rows[4]).toContain('Черновик другого цикла')
    ;(calibrationApi.sessions as ReturnType<typeof vi.fn>).mockClear()
    await w.find('[data-testid="calibration-closed"]').trigger('click')
    await settle()
    expect(calibrationApi.sessions).toHaveBeenCalledWith(
      expect.objectContaining({ state: 'closed' }))
  })

  it('D5: плашка «Завершена» держит state=all; снятие возвращает open', async () => {
    const w = mountPage()
    await settle()
    ;(calibrationApi.sessions as ReturnType<typeof vi.fn>).mockClear()
    await w.find('[data-testid="calibration-status-chip-closed"]').trigger('click')
    await settle()
    expect(calibrationApi.sessions).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'closed', state: 'all' }))
    // снятие — возврат к «Открытым»
    ;(calibrationApi.sessions as ReturnType<typeof vi.fn>).mockClear()
    await w.find('[data-testid="calibration-status-chip-closed"]').trigger('click')
    await settle()
    expect(calibrationApi.sessions).toHaveBeenCalledWith(
      expect.objectContaining({ status: undefined, state: 'open' }))
  })

  it('D5: при зажатом статусе плашки состояния держат «Все»; снятие статуса — один запрос', async () => {
    const w = mountPage()
    await settle()
    await w.find('[data-testid="calibration-status-chip-closed"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="calibration-all"]').attributes('aria-pressed')).toBe('true')
    // строки идут по статусу, «Открытые» под ними — ложь: нажатие при зажатом статусе
    // ничего не меняет и запроса не шлёт
    ;(calibrationApi.sessions as ReturnType<typeof vi.fn>).mockClear()
    await w.find('[data-testid="calibration-open"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="calibration-all"]').attributes('aria-pressed')).toBe('true')
    expect(w.find('[data-testid="calibration-open"]').attributes('aria-pressed')).toBe('false')
    expect(calibrationApi.sessions).not.toHaveBeenCalled()
    // снятие статуса — возврат к «Открытым» одним запросом
    ;(calibrationApi.sessions as ReturnType<typeof vi.fn>).mockClear()
    await w.find('[data-testid="calibration-status-chip-closed"]').trigger('click')
    await settle()
    expect(calibrationApi.sessions).toHaveBeenCalledTimes(1)
    expect(calibrationApi.sessions).toHaveBeenCalledWith(
      expect.objectContaining({ status: undefined, state: 'open' }))
  })

  it('черновики и сессии — одна таблица, статус плашкой с подписью', async () => {
    const w = mountPage()
    await settle()
    expect(w.findAll('[data-testid="calibration"] tbody tr')).toHaveLength(5)
    // testid плашки — с типом строки: у черновиков и сессий отдельные нумерации,
    // «черновик №3» и «сессия №3» живут в одной таблице
    expect(w.find('[data-testid="calibration-status-draft-3"]').text()).toBe('Черновик')
    expect(w.find('[data-testid="calibration-status-session-5"]').text()).toBe('Идёт')
  })

  it('строка — не кнопка; «Продолжить» открывает мастер на подтверждённом этапе (К.1)', async () => {
    const w = mountPage()
    await settle()
    await w.find('[data-testid="calibration"] tbody tr').trigger('click')
    expect(routerPush).not.toHaveBeenCalled()
    // черновик #3 с confirmed_step=params — продолжение на этапе «Параметры»
    await w.find('[data-testid="calibration-resume-3"]').trigger('click')
    expect(routerPush).toHaveBeenCalledWith('/calibration/drafts/3/params')
    // сессия — карточка
    await w.find('[data-testid="calibration-open-5"]').trigger('click')
    expect(routerPush).toHaveBeenCalledWith('/calibration/5')
  })

  it('число сотрудников — ссылка: черновик на «Состав», сессия в карточку (Т5)', async () => {
    const w = mountPage()
    await settle()
    const links = w.findAll('[data-testid^="calibration-employees-"]')
    expect(links[0].attributes('data-to')).toBe('/calibration/drafts/3/composition')
    expect(links[2].attributes('data-to')).toBe('/calibration/5')
  })

  it('«Открыть» только при can_open: чужая сессия — строка без действия (Ф2/B)', async () => {
    const w = mountPage()
    await settle()
    expect(w.find('[data-testid="calibration-open-5"]').exists()).toBe(true)
    // can_open=false: ни кнопки, ни перехода — сервер не пустит, действие не показываем
    expect(w.find('[data-testid="calibration-open-6"]').exists()).toBe(false)
    expect(w.find('[data-testid="calibration-no-open-6"]').exists()).toBe(true)
    await w.findAll('[data-testid="calibration"] tbody tr')[3].trigger('click')
    expect(routerPush).not.toHaveBeenCalled()
  })

  it('запущенный черновик — без «Удалить» (не удаляется); «Продолжить» тоже нет', async () => {
    const w = mountPage()
    await settle()
    expect(w.find('[data-testid="calibration-delete-3"]').exists()).toBe(true)
    expect(w.find('[data-testid="calibration-delete-4"]').exists()).toBe(false)
  })

  it('«Ведущий» — фильтр Select из hosts с сортировкой колонки (Т2/B)', async () => {
    const w = mountPage()
    await settle()
    // фильтр в блоке фильтров таблицы
    expect(w.find('[data-testid="calibration"] [data-testid="calibration-host-filter"]').exists()).toBe(true)
    // колонка sortable (сервер сортирует по host)
    const sortable = w.findAll('[data-testid="calibration"] th[data-p-sortable-column="true"]')
      .map((c) => c.text().trim())
    expect(sortable).toContain('Ведущий')
    ;(calibrationApi.sessions as ReturnType<typeof vi.fn>).mockClear()
    await pick(w, 'calibration-host-filter', 2)
    expect(calibrationApi.sessions).toHaveBeenCalledWith(
      expect.objectContaining({ host_user_id: 2 }))
  })

  it('статусы — плашки «фильтр = счётчик» из facets сервера (Т9/B2)', async () => {
    const w = mountPage()
    await settle()
    const chips = w.findAll('[data-testid^="calibration-status-chip-"]').map((c) => c.text())
    expect(chips).toEqual(['Черновик · 4', 'Запланирована · 1', 'Идёт · 1', 'Итоги · 0',
                           'Завершена · 2', 'Отменена · 0'])
    ;(calibrationApi.sessions as ReturnType<typeof vi.fn>).mockClear()
    await w.find('[data-testid="calibration-status-chip-draft"]').trigger('click')
    await settle()
    expect(calibrationApi.sessions).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'draft', page: 1 }))
    // повторный клик отжимает — статус уходит из запроса
    ;(calibrationApi.sessions as ReturnType<typeof vi.fn>).mockClear()
    await w.find('[data-testid="calibration-status-chip-draft"]').trigger('click')
    await settle()
    expect(calibrationApi.sessions).toHaveBeenCalledWith(
      expect.objectContaining({ status: undefined }))
  })

  it('дата — плашки по смыслу из date_facets сервера; «Сотрудников» — сортируемая колонка (Т2/Т9)', async () => {
    const w = mountPage()
    await settle()
    const chips = w.findAll('[data-testid^="calibration-date-chip-"]').map((c) => c.text())
    expect(chips).toEqual(['Ближайшие 7 дней · 1', 'До месяца · 0', 'Дальше · 0'])
    const sortable = w.findAll('[data-testid="calibration"] th[data-p-sortable-column="true"]')
      .map((c) => c.text().trim())
    expect(sortable).toContain('Сотрудников')
    ;(calibrationApi.sessions as ReturnType<typeof vi.fn>).mockClear()
    await w.find('[data-testid="calibration-date-chip-week"]').trigger('click')
    await settle()
    expect(calibrationApi.sessions).toHaveBeenCalledWith(
      expect.objectContaining({ date: 'week', page: 1 }))
  })

  it('фильтры — в блоке фильтров таблицы: цикл перечитывает список (Т2/Т3)', async () => {
    const w = mountPage()
    await settle()
    ;(calibrationApi.sessions as ReturnType<typeof vi.fn>).mockClear()
    await pick(w, 'calibration-cycle-filter', 4)
    expect(calibrationApi.sessions).toHaveBeenCalledWith(
      expect.objectContaining({ cycle_id: 4 }))
  })

  it('без предвыбора цикла: запрос без cycle_id, строки всех циклов видны (заказчик: «предвыбран цикл — это неверно»)', async () => {
    const w = mountPage()
    await settle()
    expect(calibrationApi.sessions).toHaveBeenCalledWith(
      expect.objectContaining({ cycle_id: undefined }))
    // черновики разных циклов видны сразу
    expect(w.find('[data-testid="calibration-status-draft-3"]').exists()).toBe(true)
    expect(w.find('[data-testid="calibration-status-draft-7"]').exists()).toBe(true)
    // после выбора цикла — запрос с cycle_id
    ;(calibrationApi.sessions as ReturnType<typeof vi.fn>).mockClear()
    await pick(w, 'calibration-cycle-filter', 4)
    expect(calibrationApi.sessions).toHaveBeenCalledWith(
      expect.objectContaining({ cycle_id: 4 }))
  })

  it('ссылка-число гайда цикла (?cycle_id=N): селект предвыбран, запрос с cycle_id; фильтр живёт в адресе (Т5)', async () => {
    routeMock.query = { cycle_id: '3' }
    const w = mountPage()
    await settle()
    expect(calibrationApi.sessions).toHaveBeenCalledWith(
      expect.objectContaining({ cycle_id: 3 }))
    // предвыбор из адреса; выбор живёт в адресе — число id (не строка адреса)
    expect(routerReplace).toHaveBeenLastCalledWith({ query: { cycle_id: 3 } })
    // очистка поля: адрес без параметра, запрос без cycle_id
    ;(calibrationApi.sessions as ReturnType<typeof vi.fn>).mockClear()
    await pick(w, 'calibration-cycle-filter', null as unknown as number)
    expect(calibrationApi.sessions).toHaveBeenLastCalledWith(
      expect.objectContaining({ cycle_id: undefined }))
    expect(routerReplace).toHaveBeenLastCalledWith({ query: { cycle_id: undefined } })
    routeMock.query = {}
  })

  it('«Создать сессию» → черновик с предложением → мастер на «Составе»', async () => {
    const w = mountPage()
    await settle()
    // цикл не предвыбран — выбор в модалке подтверждения
    confirmAsk.mockResolvedValueOnce('3')
    await w.find('[data-testid="calibration-create"]').trigger('click')
    await settle()
    expect(calibrationApi.createDraft).toHaveBeenCalledWith(3)
    expect(routerPush).toHaveBeenCalledWith('/calibration/drafts/9/composition')
  })

  it('удаление черновика — обычное подтверждение, без причины (один путь с мастерами)', async () => {
    const w = mountPage()
    await settle()
    ;(calibrationApi.deleteDraft as ReturnType<typeof vi.fn>).mockClear()
    await w.find('[data-testid="calibration-delete-3"]').trigger('click')
    await settle()
    expect(confirmAsk).toHaveBeenCalled()
    expect(calibrationApi.deleteDraft).toHaveBeenCalledWith(3)
  })

  it('право раньше списка: без ROLE_C_CALIBRATION нет ни кнопки создания, ни удаления (Ф2)', async () => {
    setActivePinia(createPinia())
    useAuth().me = {
      id: 2, email: 'v@example.com', full_name: 'V', role: 'user', roles: ['user'],
      permissions: ['ROLE_V_REVIEW_RESULT'], has_subordinates: false,
    } as any
    const w = mount(CalibrationListView, {
      global: { stubs: { teleport: true, RouterLink: RouterLinkStub } },
    })
    await settle()
    expect(w.find('[data-testid="calibration-create"]').exists()).toBe(false)
    expect(w.find('[data-testid="calibration-delete-3"]').exists()).toBe(false)
    // сессию открыть можно — просмотр не требует права калибровок
    expect(w.find('[data-testid="calibration-open-5"]').exists()).toBe(true)
  })
})

describe('CalibrationListView: импорт ответов AI — блок «скачать → заполнить → загрузить» (К11)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('рядом с выбором файла — подписанная кнопка шаблона; клик скачивает пустой шаблон, пакет не выгружается', async () => {
    const w = mountPage()
    await settle()
    const origCreate = URL.createObjectURL
    URL.createObjectURL = () => 'blob:test'
    try {
      expect(w.find('[data-testid="calibration-ai-template"]').text()).toBe('Шаблон ответов AI')
      // без выбранного цикла «Шаблона с данными» нет (Ф8): неприменимое не показывается
      expect(w.find('[data-testid="calibration-ai-export"]').exists()).toBe(false)
      await w.find('[data-testid="calibration-ai-template"]').trigger('click')
      await settle()
      expect(calibrationApi.aiTemplate).toHaveBeenCalledTimes(1)
      expect(calibrationApi.aiExport).not.toHaveBeenCalled()
    } finally {
      URL.createObjectURL = origCreate
    }
  })

  it('«Шаблон с данными» появляется при выборе цикла и уходит с id этого цикла; выбор файла — импорт с этим файлом', async () => {
    const w = mountPage()
    await settle()
    const origCreate = URL.createObjectURL
    URL.createObjectURL = () => 'blob:test'
    try {
      await pick(w, 'calibration-cycle-filter', 3)
      await w.find('[data-testid="calibration-ai-export"]').trigger('click')
      await settle()
      expect(calibrationApi.aiExport).toHaveBeenCalledWith(3)
      const file = new File(['x'], 'ai-answers.xlsx')
      const input = w.find('[data-testid="calibration-ai-import"] input')
      Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
      await input.trigger('change')
      await settle()
      expect(calibrationApi.aiImport).toHaveBeenCalledWith(file)
    } finally {
      URL.createObjectURL = origCreate
    }
  })

  it('право раньше списка: без ROLE_U_AI_PACK нет ни шаблона, ни кнопок, ни выбора файла (Ф2)', async () => {
    setActivePinia(createPinia())
    useAuth().me = {
      id: 2, email: 'v@example.com', full_name: 'V', role: 'user', roles: ['user'],
      permissions: ['ROLE_V_REVIEW_RESULT'], has_subordinates: false,
    } as any
    const w = mount(CalibrationListView, {
      global: { stubs: { teleport: true, RouterLink: RouterLinkStub } },
    })
    await settle()
    for (const testid of ['calibration-ai-template', 'calibration-ai-export', 'calibration-ai-import']) {
      expect(w.find(`[data-testid="${testid}"]`).exists()).toBe(false)
    }
  })
})
