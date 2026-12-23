import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount, config, enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, reactive } from 'vue'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import Checkbox from 'primevue/checkbox'
import Select from 'primevue/select'
import type { ConfirmOptions } from '../src/composables/useAppConfirm'
import type { Cycle, SelfReviewRegistry, SelfReviewRow } from '../src/api/endpoints'

// Реестр «Анкеты цикла» (change self-review-acceptance): приём/возврат/отмена принятия/
// исправление текста/пиры/отправка на оценки. Мокается только API-слой, роутер и модалка
// подтверждения; каждое действие — «клик → уходящий запрос с конкретными аргументами»
// (память test-click-to-request); ассерты — под ожидаемый контракт, не под наблюдаемый DOM.
const { ask, api, pushMock, replaceMock, toastAdd } = vi.hoisted(() => ({
  // настоящий контракт useAppConfirm: ОК без инпута — пустая строка, отмена — null
  ask: vi.fn<(options: ConfirmOptions) => Promise<string | null>>(async () => ''),
  pushMock: vi.fn(), replaceMock: vi.fn(), toastAdd: vi.fn(),
  api: {
    cycles: vi.fn(async (): Promise<Cycle[]> => []),
    publicSettings: vi.fn(async () => ({ self_min_ach: 2, self_max_ach: 4, self_max_chars: 300,
      peers_min: 3, peers_max: 8, grades: [], letter_words: {}, eff_param_labels: {} })),
    selfReviews: vi.fn(async (): Promise<SelfReviewRegistry> =>
      ({ items: [], total: 0, facets: { status: {}, manager: [] }, no_peers: 0 })),
    acceptSelfReview: vi.fn(async () => ({ id: 5, status: 'accepted' })),
    returnSelfReview: vi.fn(async () => ({ id: 5, status: 'draft' })),
    reopenSelfReview: vi.fn(async () => ({ id: 5, status: 'submitted' })),
    correctSelfReview: vi.fn(async () => ({ id: 5, status: 'accepted' })),
    sendSelfReviews: vi.fn(async (): Promise<{ sent: number;
      blocked: { id: number; employee_name: string; reason: string }[] }> =>
      ({ sent: 0, blocked: [] })),
    selfReview: vi.fn(async (): Promise<Record<string, unknown>> => ({ achievements: [] })),
    managerEditPeers: vi.fn(async () => ({ merged: { final: [] } })),
    // диалог пиров ночь-4: выбор читается по области (база / цикл)
    peerBase: vi.fn(async () => ({
      employee_id: 101, selected_peer_ids: [], manager_added_ids: [],
      merged: { final: [] } })),
    peerSelections: vi.fn(async () => ({
      employee_id: 101, selected_peer_ids: [], manager_added_ids: [],
      merged: { final: [] } })),
    savePeerBase: vi.fn(async () => ({
      employee_id: 101, selected_peer_ids: [], manager_added_ids: [],
      merged: { final: [] } })),
    sendAssignments: vi.fn(async () => ({ created: 0, notified: 0 })),
  },
}))

vi.mock('../src/api/endpoints', () => ({
  dictionariesApi: { items: vi.fn(async () => []) },
  reviewsApi: api,
  staffApi: { orgUnits: vi.fn(async () => []), listEmployees: vi.fn(async () => []) },
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))

// адрес страницы: раздел с ?cycle_id= из гайда карточки цикла; replace пишет выбор цикла
const route = reactive({ path: '/self-reviews', fullPath: '/self-reviews',
  query: {} as Record<string, string>, params: {} as Record<string, string>,
  hash: '', name: 'self-reviews', meta: {}, matched: [] })
vi.mock('vue-router', async (original) => ({
  ...await original<typeof import('vue-router')>(),
  useRoute: () => route,
  useRouter: () => ({ push: pushMock, replace: replaceMock, back: vi.fn(),
    currentRoute: { value: route } }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

/** ссылка-стаб с читаемым адресом (Н5: адрес строит роутер) */
const LinkStub = defineComponent({
  props: { to: { type: [String, Object], required: true },
    target: { type: String, default: undefined }, rel: { type: String, default: undefined } },
  setup: (props, { slots }) => () => h('a', {
    'data-to': typeof props.to === 'string' ? props.to : JSON.stringify(props.to),
    target: props.target, rel: props.rel,
  }, slots.default?.()),
})
const MOUNT = { global: {
  stubs: { teleport: true, RouterLink: LinkStub },
  renderStubDefaultSlot: true,
  directives: { tooltip: {} },
} }

import SelfReviewsView from '../src/views/SelfReviewsView.vue'
import { useEntityTransitions } from '../src/composables/useEntityTransitions'
import { useAuth } from '../src/stores/auth'
import { createPinia, setActivePinia } from 'pinia'

const CYCLES: Cycle[] = [
  { id: 7, name: 'Тестовый цикл · closed', stage: 'closed' },
  { id: 3, name: 'Тестовый цикл · self-review', stage: 'self-review' },
] as Cycle[]

/** строка реестра: submitted — действие руководителя (принять/вернуть), can_* — сервер */
function rowOf(extra: Partial<SelfReviewRow> = {}): SelfReviewRow {
  return {
    id: 5, cycle_id: 3, employee_id: 101, employee_name: 'Бэкендов Борис',
    department_id: 11, department: 'Backend', manager_name: 'Логинов Павел',
    status: 'submitted', status_label: 'отправлено',
    submitted_at: '2026-12-20T10:00:00', accepted_at: null,
    peers_count: 0, has_peers: false, spec: 'backend', grade: 'Основной 1',
    return_comment: null,
    can_accept: true, can_return: true, can_reopen: false, can_correct: false, can_send: false,
    ...extra,
  }
}

function registryOf(items: SelfReviewRow[], noPeers = 0): SelfReviewRegistry {
  const facets: Record<string, number> = {}
  for (const r of items) facets[r.status] = (facets[r.status] || 0) + 1
  return { items, total: items.length, facets: { status: facets, manager: [] }, no_peers: noPeers }
}

/** вход: права и подчинённость — по сценарию теста */
function signIn(perms: string[], hasSubordinates = false) {
  setActivePinia(createPinia())
  useAuth().me = { id: 1, email: 'admin@itgri.ru', full_name: 'Админ', role: 'admin',
    roles: ['admin'], permissions: perms, has_subordinates: hasSubordinates } as never
}

async function settle(ms = 20) {
  await flushPromises()
  await new Promise((r) => setTimeout(r, ms))
}

function el(w: ReturnType<typeof mount>, testid: string) {
  return w.find(`[data-testid="${testid}"]`)
}

/** экран с двумя циклами (7 закрытый, 3 активный) и строками реестра */
async function screen(items: SelfReviewRow[], noPeers = 0,
                      perms = ['ROLE_R_SELF_REVIEWS'], hasSubordinates = true) {
  signIn(perms, hasSubordinates)
  api.cycles.mockResolvedValue(CYCLES)
  api.selfReviews.mockResolvedValue(registryOf(items, noPeers))
  const w = mount(SelfReviewsView, MOUNT)
  await settle()
  return w
}

enableAutoUnmount(afterEach)

beforeEach(() => {
  vi.clearAllMocks()
  route.query = {}
  route.path = '/self-reviews'
  ask.mockResolvedValue('')
  api.selfReviews.mockResolvedValue(registryOf([]))
  api.cycles.mockResolvedValue(CYCLES)
  api.selfReview.mockResolvedValue({ achievements: [] })
})

describe('реестр «Анкеты цикла» — загрузка и фильтры', () => {
  it('цикл — активный по умолчанию: запрос с cycle_id=3, фасеты и no_peers — в плашках и пояснении', async () => {
    const w = await screen([rowOf()], 1)
    expect(api.selfReviews).toHaveBeenCalledWith(3, expect.objectContaining({ page: 1, page_size: 50 }))
    // плашка статуса несёт число сервера (Т9), «Все» — сумму фасетов
    expect(el(w, 'self-reviews-status-all').text()).toContain('Все · 1')
    expect(el(w, 'self-reviews-status-submitted').text()).toContain('Отправлена · 1')
    // «Без пиров» — не плашка: сервер не фильтрует реестр по пиру — число в пояснении
    expect(el(w, 'self-reviews-no-peers').text()).toContain('Анкет без пиров: 1')
    expect(el(w, 'self-reviews-status-nopeers').exists()).toBe(false)
  })

  it('цикл из адреса (?cycle_id= гайда карточки цикла) сильнее активного; выбор живёт в адресе', async () => {
    route.query = { cycle_id: '7' }
    signIn(['ROLE_R_SELF_REVIEWS'], true)
    const w = mount(SelfReviewsView, MOUNT)
    await settle()
    expect(api.selfReviews).toHaveBeenCalledWith(7, expect.anything())
    expect(replaceMock).toHaveBeenCalledWith(expect.objectContaining(
      { query: expect.objectContaining({ cycle_id: '7' }) }))
    void w
  })

  // заказчик 23.12 (приёмка): «"Анкеты цикла" — пусто, не могу проверить»
  const PREPARING_FIRST: Cycle[] = [
    { id: 9, name: 'Новый цикл · подготовка', stage: 'preparation' },
    { id: 3, name: 'Тестовый цикл · self-review', stage: 'self-review' },
  ] as Cycle[]

  it('цикл на подготовке — не по умолчанию, когда есть живой, у которого анкеты могут быть', async () => {
    signIn(['ROLE_R_SELF_REVIEWS'], true)
    api.cycles.mockResolvedValue(PREPARING_FIRST)
    api.selfReviews.mockResolvedValue(registryOf([rowOf()]))
    const w = mount(SelfReviewsView, MOUNT)
    await settle()
    expect(api.selfReviews).toHaveBeenCalledWith(3, expect.anything())
  })

  it('единственный цикл — на подготовке: по умолчанию он, без совета выбрать другой', async () => {
    signIn(['ROLE_R_SELF_REVIEWS'], true)
    api.cycles.mockResolvedValue([PREPARING_FIRST[0]!])
    const w = mount(SelfReviewsView, MOUNT)
    await settle()
    expect(api.selfReviews).toHaveBeenCalledWith(9, expect.anything())
    expect(w.find('[data-testid="self-reviews-empty"]').text()).not.toContain('выберите другой цикл')
  })

  it('пусто — с именем выбранного цикла и советом выбрать другой; до ответа — загрузка, не «пусто»', async () => {
    route.query = { cycle_id: '9' }
    signIn(['ROLE_R_SELF_REVIEWS'], true)
    api.cycles.mockResolvedValue(PREPARING_FIRST)
    let release!: (v: SelfReviewRegistry) => void
    api.selfReviews.mockReturnValue(new Promise((r) => { release = r }))
    const w = mount(SelfReviewsView, MOUNT)
    // первый кадр: пустого текста нет (иначе мигает «ещё нет анкет»)
    expect(w.find('[data-testid="self-reviews-empty"]').exists()).toBe(false)
    await settle()
    expect(w.find('[data-testid="self-reviews-empty"]').exists()).toBe(false)
    release(registryOf([]))
    await settle()
    // вне открытых статусов пусто значит «анкет нет вовсе»
    await el(w, 'self-reviews-status-accepted').trigger('click')
    await settle()
    const text = w.find('[data-testid="self-reviews-empty"]').text()
    expect(text).toContain('В цикле «Новый цикл · подготовка» ещё нет анкет')
    expect(text).toContain('выберите другой цикл в фильтре «Цикл»')
  })

  // Т12: статус-фильтр и есть состояние списка — первый запрос несёт открытые
  // статусы («Отправлена», «Запрошена правка»), они же нажаты; числа — сервер (Т9)
  it('Т12: список открывается на открытых статусах — запрос с ними, плашки нажаты, «Все» — нет', async () => {
    const w = await screen([rowOf(), rowOf({ id: 6, status: 'accepted', status_label: 'принято' })])
    expect(api.selfReviews).toHaveBeenCalledWith(3, expect.objectContaining(
      { status: 'submitted,edit-requested' }))
    expect(el(w, 'self-reviews-status-submitted').attributes('aria-pressed')).toBe('true')
    expect(el(w, 'self-reviews-status-edit-requested').attributes('aria-pressed')).toBe('true')
    expect(el(w, 'self-reviews-status-accepted').attributes('aria-pressed')).toBe('false')
    expect(el(w, 'self-reviews-status-all').attributes('aria-pressed')).toBe('false')
    // закрытый статус добавляется к выбранным
    await el(w, 'self-reviews-status-accepted').trigger('click')
    await settle()
    expect(api.selfReviews).toHaveBeenLastCalledWith(3, expect.objectContaining(
      { status: 'submitted,edit-requested,accepted' }))
  })

  // канон «под плашкой «Принята» — строки принятых»: закрытый статус достижим —
  // сняв открытые и выбрав «Принята», руководитель видит только её строки
  it('под плашкой «Принята» — строки принятых: сняли открытые, выбрали «Принята»', async () => {
    const w = await screen([rowOf()])
    await el(w, 'self-reviews-status-submitted').trigger('click')
    await settle()
    await el(w, 'self-reviews-status-edit-requested').trigger('click')
    await settle()
    await el(w, 'self-reviews-status-accepted').trigger('click')
    await settle()
    expect(api.selfReviews).toHaveBeenLastCalledWith(3, expect.objectContaining(
      { status: 'accepted' }))
  })

  it('«Все» — выбор всех статусов; повторный клик — без параметра; снятие статуса гасит «Все»', async () => {
    const w = await screen([rowOf()])
    // «Все» нажата ⇔ выбраны все статусы; число — сумма фасетов сервера
    expect(el(w, 'self-reviews-status-all').text()).toContain('Все · 1')
    await el(w, 'self-reviews-status-all').trigger('click')
    await settle()
    // клик «Все» выбирает все статусы: уходит их список, а не пустой параметр
    expect(api.selfReviews).toHaveBeenLastCalledWith(3, expect.objectContaining(
      { status: 'draft,submitted,accepted,edit-requested,edit-open' }))
    expect(el(w, 'self-reviews-status-all').attributes('aria-pressed')).toBe('true')
    // повторный клик — выбор пустой: параметр status не уходит
    await el(w, 'self-reviews-status-all').trigger('click')
    await settle()
    expect(api.selfReviews).toHaveBeenLastCalledWith(3, expect.not.objectContaining(
      { status: expect.anything() }))
    // снова выбрать все, снять один статус — «Все» гаснет, прочие остаются
    await el(w, 'self-reviews-status-all').trigger('click')
    await settle()
    await el(w, 'self-reviews-status-submitted').trigger('click')
    await settle()
    expect(el(w, 'self-reviews-status-all').attributes('aria-pressed')).toBe('false')
    expect(el(w, 'self-reviews-status-submitted').attributes('aria-pressed')).toBe('false')
    expect(el(w, 'self-reviews-status-accepted').attributes('aria-pressed')).toBe('true')
    expect(api.selfReviews).toHaveBeenLastCalledWith(3, expect.objectContaining(
      { status: 'draft,accepted,edit-requested,edit-open' }))
  })

  it('пусто на открытых — сказано, где остальные (К5)', async () => {
    route.query = { cycle_id: '9' }
    signIn(['ROLE_R_SELF_REVIEWS'], true)
    api.cycles.mockResolvedValue(PREPARING_FIRST)
    api.selfReviews.mockResolvedValue(registryOf([]))
    const w = mount(SelfReviewsView, MOUNT)
    await settle()
    const text = w.find('[data-testid="self-reviews-empty"]').text()
    expect(text).toContain('нет анкет, требующих решения')
    expect(text).toContain('остальные выберите в плашках статусов')
    // вне открытых — прежний текст с советом про другой цикл
    await el(w, 'self-reviews-status-accepted').trigger('click')
    await settle()
    expect(w.find('[data-testid="self-reviews-empty"]').text())
      .toContain('ещё нет анкет — сотрудники отправляют их')
  })

  it('клик по заголовку — уходящий запрос с sort_by (Т2): руководитель, подразделение, даты, пиры', async () => {
    const w = await screen([rowOf()])
    const header = (title: string) => w.findAll('th').find((th) => th.text().trim() === title)!
    await header('Руководитель').trigger('click')
    await settle()
    expect(api.selfReviews).toHaveBeenLastCalledWith(3, expect.objectContaining(
      { sort_by: 'manager_name', sort_order: 'asc' }))
    await header('Подразделение').trigger('click')
    await settle()
    expect(api.selfReviews).toHaveBeenLastCalledWith(3, expect.objectContaining(
      { sort_by: 'department', sort_order: 'asc' }))
    await header('Принята').trigger('click')
    await settle()
    expect(api.selfReviews).toHaveBeenLastCalledWith(3, expect.objectContaining(
      { sort_by: 'accepted_at', sort_order: 'asc' }))
    // счётчик — тоже колонка: сортировка без фильтра (Т2)
    await header('Пиры').trigger('click')
    await settle()
    expect(api.selfReviews).toHaveBeenLastCalledWith(3, expect.objectContaining(
      { sort_by: 'peers_count', sort_order: 'asc' }))
  })

  it('руководитель — фильтр выбором (Ф3): вариант с числом строк, выбор — запрос с manager_id (Т9)', async () => {
    signIn(['ROLE_R_SELF_REVIEWS'], true)
    api.cycles.mockResolvedValue(CYCLES)
    api.selfReviews.mockResolvedValue({
      items: [rowOf()], total: 1, no_peers: 0,
      facets: { status: { submitted: 1 }, manager: [{ id: 42, name: 'Логинов Павел', count: 1 }] },
    })
    const w = mount(SelfReviewsView, MOUNT)
    await settle()
    // вариант назван вместе с числом строк под ним (число фасета = число строк)
    const select = el(w, 'self-reviews-manager').findComponent(Select)
    expect(select.props('options')).toEqual([{ id: 42, label: 'Логинов Павел · 1' }])
    await select.vm.$emit('update:modelValue', 42)
    await settle()
    expect(api.selfReviews).toHaveBeenLastCalledWith(3, expect.objectContaining({ manager_id: 42 }))
  })

  it('без права и без подчинённых запроса нет (Ф2: право раньше списка и запроса)', async () => {
    const w = await screen([], 0, [], false)
    expect(api.selfReviews).not.toHaveBeenCalled()
    expect(api.cycles).not.toHaveBeenCalled()
    void w
  })

  it('руководитель с подчинёнными без права читает свой срез (пункт меню managerOnly)', async () => {
    const w = await screen([rowOf()], 0, ['ROLE_V_EMPLOYEE_SUBORDINATE'])
    expect(api.selfReviews).toHaveBeenCalledWith(3, expect.anything())
    void w
  })
})

describe('действия строки — только применимые к состоянию (can_* сервера)', () => {
  it('submitted: «Принять» и «Вернуть» есть, «Отменить принятие» и «Исправить» нет', async () => {
    const w = await screen([rowOf()])
    expect(el(w, 'self-rev-accept-5').exists()).toBe(true)
    expect(el(w, 'self-rev-return-5').exists()).toBe(true)
    expect(el(w, 'self-rev-reopen-5').exists()).toBe(false)
    expect(el(w, 'self-rev-correct-5').exists()).toBe(false)
    expect(el(w, 'self-rev-send-5').exists()).toBe(false)
  })

  it('accepted: правка и отмена принятия есть, принять/вернуть нет; у черновика «Пиры…» нет', async () => {
    const accepted = rowOf({ id: 6, status: 'accepted', status_label: 'Принята',
      can_accept: false, can_return: false, can_reopen: true, can_correct: true,
      can_send: true, peers_count: 4, has_peers: true, accepted_at: '2026-12-21T09:00:00' })
    const draft = rowOf({ id: 7, status: 'draft', status_label: 'черновик',
      can_accept: false, can_return: false, submitted_at: null })
    const w = await screen([accepted, draft])
    expect(el(w, 'self-rev-reopen-6').exists()).toBe(true)
    expect(el(w, 'self-rev-correct-6').exists()).toBe(true)
    expect(el(w, 'self-rev-send-6').exists()).toBe(true)
    expect(el(w, 'self-rev-accept-6').exists()).toBe(false)
    // черновик: ни одного действия приёма, «Пиры…» тоже (пиры правят у отправленной анкеты)
    expect(el(w, 'self-rev-accept-7').exists()).toBe(false)
    expect(el(w, 'self-rev-peers-7').exists()).toBe(false)
    expect(el(w, 'self-rev-peers-6').exists()).toBe(true)
  })

  it('«Принять» — подтверждение с объектом действия «Кого: ФИО», запрос с id анкеты', async () => {
    const w = await screen([rowOf()])
    await el(w, 'self-rev-accept-5').trigger('click')
    await settle()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask.mock.calls[0]![0].message).toContain('Кого: Бэкендов Борис')
    expect(api.acceptSelfReview).toHaveBeenCalledWith(5)
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ summary: 'Анкета принята' }))
  })

  it('отмена подтверждения — запроса нет', async () => {
    ask.mockResolvedValue(null)
    const w = await screen([rowOf()])
    await el(w, 'self-rev-accept-5').trigger('click')
    await settle()
    expect(api.acceptSelfReview).not.toHaveBeenCalled()
  })

  it('«Вернуть»: пустой комментарий — ошибка у поля, запрос не уходит (Ф1); с текстом — запрос с комментарием', async () => {
    const w = await screen([rowOf()])
    await el(w, 'self-rev-return-5').trigger('click')
    await settle()
    const field = el(w, 'self-rev-return-dialog')
    expect(field.exists()).toBe(true)
    await el(w, 'self-rev-return-ok').trigger('click')
    await settle()
    expect(api.returnSelfReview).not.toHaveBeenCalled()
    expect(el(w, 'self-rev-return-comment').attributes('aria-invalid')).toBe('true')
    // ввод сохраняется, после исправления — запрос с тем же текстом
    await el(w, 'self-rev-return-comment').setValue('  допиши измеримый результат  ')
    await el(w, 'self-rev-return-ok').trigger('click')
    await settle()
    expect(api.returnSelfReview).toHaveBeenCalledWith(5, 'допиши измеримый результат')
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ summary: 'Анкета возвращена на доработку' }))
  })

  it('«Отменить принятие» — с причиной (Ф6): единое окно, без пресета запрос не уходит, запрос — reason + comment', async () => {
    const w = await screen([rowOf({ id: 6, status: 'accepted', status_label: 'Принята',
      can_accept: false, can_return: false, can_reopen: true, can_correct: true })])
    await el(w, 'self-rev-reopen-6').trigger('click')
    await settle()
    const dialog = w.findComponent({ name: 'ReasonDialog' })
    expect(dialog.exists()).toBe(true)
    expect(dialog.props('dictCode')).toBe('self-review-reopen-reason')
    // без пресета окно не подтверждается (Ф1/Ф6): кнопка disabled, confirm-путь проверяет гвард окна
    expect(dialog.find('[data-testid="reason-confirm"]').attributes('disabled')).toBeDefined()
    // правочные пресеты — не здесь (два списка по действиям)
    expect(dialog.text()).not.toContain('Опечатка')
    await dialog.vm.$emit('confirm', { reason: 'Принято по ошибке', comment: 'нужно дождаться пиров' })
    await settle()
    expect(api.reopenSelfReview).toHaveBeenCalledWith(6, 'Принято по ошибке', 'нужно дождаться пиров')
  })

  it('«Исправить текст»: открытия грузят достижения этой анкеты (одна анкета по id), запрос — с ними и причиной', async () => {
    api.selfReview.mockResolvedValue({
      achievements: [{ text: 'Ускорил прогоны в 5 раз', self_rating: 'A' }],
    })
    const w = await screen([rowOf({ id: 6, status: 'accepted', status_label: 'Принята',
      can_accept: false, can_return: false, can_reopen: true, can_correct: true })])
    await el(w, 'self-rev-correct-6').trigger('click')
    await settle()
    // параметры запроса — из открываемой анкеты (стандарт диалога с загрузкой)
    expect(api.selfReview).toHaveBeenCalledWith(6)
    // пресеты правки — свой список, без «принято по ошибке»
    expect(el(w, 'self-rev-correct-presets').text()).toContain('Уточнение формулировки')
    expect(el(w, 'self-rev-correct-presets').text()).not.toContain('Принято по ошибке')
    await el(w, 'self-rev-correct-presets').findAll('button')[2]!.trigger('click')
    await el(w, 'self-rev-correct-ok').trigger('click')
    await settle()
    expect(api.correctSelfReview).toHaveBeenCalledWith(6, {
      achievements: [{ text: 'Ускорил прогоны в 5 раз', self_rating: 'A' }],
      comment: 'Уточнение формулировки',
    })
  })

  it('«Исправить текст» без причины — запрос не уходит (Ф1); ошибка загрузки достижений — названа, не «Нет данных»', async () => {
    api.selfReview.mockRejectedValue(new Error('403'))
    const w = await screen([rowOf({ id: 6, status: 'accepted', status_label: 'Принята',
      can_accept: false, can_return: false, can_reopen: true, can_correct: true })])
    await el(w, 'self-rev-correct-6').trigger('click')
    await settle()
    expect(el(w, 'self-rev-correct-load-error').exists()).toBe(true)
    await el(w, 'self-rev-correct-ok').trigger('click')
    await settle()
    expect(api.correctSelfReview).not.toHaveBeenCalled()
  })
})

describe('отправка на оценки — масса одним запросом (Т7)', () => {
  const accepted = (id: number, extra: Partial<SelfReviewRow> = {}) =>
    rowOf({ id, status: 'accepted', status_label: 'Принята', can_accept: false,
      can_return: false, can_reopen: true, can_correct: true, can_send: true,
      peers_count: 3, has_peers: true, ...extra })

  it('галочки только у применимых строк (accepted + can_send); масса — один запрос со всеми id', async () => {
    const w = await screen([accepted(5), accepted(6), rowOf({ id: 9 })])
    // submitted без can_send галочки не имеет
    expect(el(w, 'self-reviews-check-9').exists()).toBe(false)
    await el(w, 'self-reviews-check-5').findComponent(Checkbox).vm.$emit('update:modelValue', true)
    await el(w, 'self-reviews-check-6').findComponent(Checkbox).vm.$emit('update:modelValue', true)
    await settle()
    await el(w, 'self-rev-mass-send').trigger('click')
    await settle()
    // подтверждение называет объект массового действия; запрос — один, со всеми id
    expect(ask.mock.calls[0]![0].header).toBe('Отправить на оценку')
    expect(ask.mock.calls[0]![0].details![0].label).toBe('Кого (оцениваемые):')
    expect(api.sendSelfReviews).toHaveBeenCalledTimes(1)
    expect(api.sendSelfReviews).toHaveBeenCalledWith([5, 6])
  })

  it('blocked (без пиров) — модалка «Не отправлено — нет пиров» со списком имён; отправленные — тостом', async () => {
    api.sendSelfReviews.mockResolvedValue({ sent: 1, blocked: [
      { id: 6, employee_name: 'Безпиров Пир', reason: 'no_peers' }] })
    const w = await screen([accepted(5), accepted(6, { peers_count: 0, has_peers: false })])
    await el(w, 'self-reviews-check-5').findComponent(Checkbox).vm.$emit('update:modelValue', true)
    await el(w, 'self-reviews-check-6').findComponent(Checkbox).vm.$emit('update:modelValue', true)
    await settle()
    await el(w, 'self-rev-mass-send').trigger('click')
    await settle()
    expect(api.sendSelfReviews).toHaveBeenCalledWith([5, 6])
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ summary: 'Отправлено: 1' }))
    // второй ask — модалка blocked: до 5 имён, дальше «и ещё K» даёт ConfirmDetailsList
    expect(ask).toHaveBeenCalledTimes(2)
    expect(ask.mock.calls[1]![0].header).toBe('Не отправлено — нет пиров')
    expect(ask.mock.calls[1]![0].details![0].items).toEqual([{ label: 'Безпиров Пир' }])
    expect(ask.mock.calls[1]![0].message).toContain('Пиры…')
  })

  it('строковая отправка — тот же контракт с одним id', async () => {
    const w = await screen([accepted(5)])
    await el(w, 'self-rev-send-5').trigger('click')
    await settle()
    expect(api.sendSelfReviews).toHaveBeenCalledWith([5])
  })

  it('«Пиры…» из строки — диалог пиров цикла реестра, а не «первого живого»', async () => {
    // реестр открыт по циклу 7, первый живой в списке — 3: диалог без явного цикла
    // правил бы чужой (21.12: в окне стоял «Тестовый цикл · decision»)
    route.query = { cycle_id: '7' }
    const w = await screen([rowOf({ cycle_id: 7 })])
    // цикл 7 реестра — живой (анкеты правятся в открытом цикле; закрытый бы не
    // предлагался в переключателе областей); подмена после screen(): он ставит свой CYCLES
    api.cycles.mockResolvedValue([
      { id: 7, name: 'Тестовый цикл · peer-review', stage: 'peer-review' },
      { id: 3, name: 'Тестовый цикл · self-review', stage: 'self-review' },
    ] as Cycle[])
    await el(w, 'self-rev-peers-5').trigger('click')
    await settle()
    expect(w.text()).toContain('Пиры: Бэкендов Борис')
    // выбор пиров читается из цикла реестра (ночь-4: GET с employee_id и cycle_id)
    expect(api.peerSelections).toHaveBeenCalledWith(101, 7)
    expect(api.peerSelections).not.toHaveBeenCalledWith(101, 3)
  })
})

describe('рассылка — путь один: из цикла при переходе стадии (ночь-4)', () => {
  /** принятая анкета: can_send включает сервер после перехода стадии цикла */
  const acceptedRow = (id: number, extra: Partial<SelfReviewRow> = {}) =>
    rowOf({ id, status: 'accepted', status_label: 'Принята', can_accept: false,
      can_return: false, can_reopen: true, can_correct: true, can_send: false,
      accepted_at: '2026-12-21T09:00:00', ...extra })

  it('accepted без can_send: кнопки нет, пояснение «уйдёт пирам при переходе» на месте', async () => {
    const w = await screen([acceptedRow(5)])
    expect(el(w, 'self-rev-send-5').exists()).toBe(false)
    const note = el(w, 'self-rev-send-note-5')
    expect(note.exists()).toBe(true)
    expect(note.text()).toContain('Принята · уйдёт пирам при переходе цикла на ревью пиров')
    w.unmount()
  })

  it('accepted с can_send (стадия перешла): кнопка «Отправить на оценку» возвращается', async () => {
    const w = await screen([acceptedRow(5, { can_send: true })])
    expect(el(w, 'self-rev-send-5').exists()).toBe(true)
    expect(el(w, 'self-rev-send-note-5').exists()).toBe(false)
    w.unmount()
  })

  it('до перехода стадии рассылки запроса нет (Ф2: право/возможность раньше запроса)', async () => {
    const w = await screen([acceptedRow(5)])
    await settle()
    expect(api.sendSelfReviews).not.toHaveBeenCalled()
    w.unmount()
  })
})

describe('Переходы анкеты из строки реестра (ночь-4)', () => {
  it('держателю права аудита — значок в «Действиях»: клик открывает окно переходов этой анкеты (значком, не текстом — Т4; «История →» зовётся только страница сессии, Н12)', async () => {
    useEntityTransitions().state.value = null
    const w = await screen([rowOf({})], 0,
      ['ROLE_R_SELF_REVIEWS', 'ROLE_R_AUDIT'])
    const link = el(w, 'self-rev-history-5')
    expect(link.exists()).toBe(true)
    expect(link.attributes('aria-label')).toBe('Переходы')
    expect(link.text()).toBe('') // гон G02: в колонке действий — значки
    await link.trigger('click')
    expect(useEntityTransitions().state.value).toEqual({ entityType: 'self_review', entityId: 5 })
    w.unmount()
  })

  it('без права аудита значка нет — право раньше действия (Ф2)', async () => {
    const w = await screen([rowOf({})])
    expect(el(w, 'self-rev-history-5').exists()).toBe(false)
    w.unmount()
  })
})
