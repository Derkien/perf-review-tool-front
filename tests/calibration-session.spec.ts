import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import Select from 'primevue/select'
import { createPinia, setActivePinia } from 'pinia'

const { routerPush, routerReplace, confirmAsk } = await vi.hoisted(() => ({
  routerPush: vi.fn(async () => undefined),
  routerReplace: vi.fn(async () => undefined),
  confirmAsk: vi.fn(async () => 'ok'),
}))

const routeMock = { params: { id: '5' }, query: {} as Record<string, unknown>,
                    path: '/calibration/5' }

const packBase = {
  employee: { id: 6, full_name: 'Дзюба Владимир', grade: 'C1', team: 'Backend',
              position: 'Разработчик', hire_date: null },
  achievements: [{ text: 'Сделал фичу' }],
  peer_stats: { num_of_answers: 3, num_of_peers: 4, avg_rating: 'B', avg_rating_num: '3.2' },
  manager_reviews: [{ role: 'line-manager', ratings: [{ letter: 'B' }], submitted: true }],
  competency_radar: { axis: [], self: [], manager: [], norm: [],
    categories: [
      { name: 'Backend', items: [
        { name: 'API дизайн', self: 4, manager: 3, norm: 3 },
        { name: 'Базы данных', self: 4, manager: 3, norm: 3 },
      ] },
      { name: 'Soft', items: [{ name: 'Коммуникации', self: 3, manager: 3, norm: 3 }] },
    ] },
  assessed_type_ids: [1, 2], assessed_type_codes: ['hard', 'soft'],
  efficiency: [], traffic: [],
  rule_recommendation: { letter: 'B', borderline: '', components: [] },
  ai_predictions: [],
  assessment_session: { id: 9, status: 'open' },
}

function makeSession(overrides: Record<string, unknown> = {}, itemOverrides: Record<string, unknown> = {}) {
  return {
    id: 5, cycle_id: 3, group: 'backend', title: 'Сессия бэкенд', status: 'in_progress',
    host_user_id: 99, host: 'Хостов Хост', scheduled_at: '2026-12-20T10:00',
    assessed_type_ids: [1, 2], finalizing_since_at: null, draft_id: 7,
    participants: [
      { user_id: 1, name: 'Учасник Уча', source: 'proposed', employee_id: 42 },
      { user_id: 99, name: 'Хостов Хост', source: 'added', employee_id: null },
    ],
    items: [
      { item_id: 11, employee_id: 6, employee: 'Дзюба Владимир', grade: 'C1', order_no: 0,
        status: 'pending', my_vote: null, votes: [], votes_count: 2, final_letter: null,
        borderline_flag: null, comment: '', fixed_letter: null, fixed_flag: null,
        fixed_comment: '', fixed_by_user_id: null, fixed_by: '', fixed_at: null,
        can_fix: false, viewed: false },
      { item_id: 12, employee_id: 8, employee: 'Пиров Пир', grade: 'B2', order_no: 1,
        status: 'final', my_vote: 'B', votes: [], votes_count: 3, final_letter: 'B',
        borderline_flag: 'B-', comment: 'ок', fixed_letter: null, fixed_flag: null,
        fixed_comment: '', fixed_by_user_id: null, fixed_by: '', fixed_at: null,
        can_fix: false, viewed: true },
    ].map((i) => ({ ...i, ...itemOverrides })),
    items_total: 2,
    closed_at: null, close_summary: null,
    ...overrides,
  }
}

/** мир сессии для дефолтного detail: полный ответ и серверные страницы очереди
 *  (page/page_size + фильтры) из одного источника */
let sessionState = makeSession()

function filterItems(params: { q?: string; my_vote?: string; unfixed?: boolean;
                             sort_by?: string; sort_order?: string }) {
  let items = [...sessionState.items]
  if (params.q) {
    const needle = params.q.toLowerCase()
    items = items.filter((i) => i.employee.toLowerCase().includes(needle))
  }
  if (params.my_vote) items = items.filter((i) => (i.my_vote || 'none') === params.my_vote)
  if (params.unfixed) items = items.filter((i) => i.status !== 'fixed')
  if (params.sort_by === 'employee') {
    items.sort((a, b) => a.employee.localeCompare(b.employee))
  }
  return items
}

function setSession(next: ReturnType<typeof makeSession>) {
  sessionState = next
  ;(calibrationApi.detail as ReturnType<typeof vi.fn>).mockImplementation(
    async (_id: unknown, params: { page?: number; page_size?: number; q?: string;
                                   my_vote?: string; unfixed?: boolean;
                                   sort_by?: string } = {}) => {
      if (!params?.page_size) return sessionState
      const items = filterItems(params)
      const start = ((params.page || 1) - 1) * params.page_size
      return { ...sessionState, items: items.slice(start, start + params.page_size),
               items_total: items.length }
    })
}

vi.mock('../src/api/endpoints', () => ({
  calibrationApi: {
    detail: vi.fn(),
    pack: vi.fn(async () => JSON.parse(JSON.stringify(packBase))),
    progress: vi.fn(async () => ({ viewed: 1, total: 2 })),
    markViewed: vi.fn(async () => ({ ok: true })),
    vote: vi.fn(async () => ({ ok: true })),
    revote: vi.fn(async () => ({ ok: true, changed_from: 'B', letter: 'C' })),
    reveal: vi.fn(async () => ({ item_id: 11, status: 'revealed',
      votes: [{ letter: 'B', comment: 'ок', voter: 'Учасник Уча' }], counts: { B: 1 } })),
    finalizeItem: vi.fn(async () => ({ ok: true })),
    fixItem: vi.fn(async () => ({ ok: true, session_status: 'finalizing' })),
    correctItem: vi.fn(async () => ({ ok: true })),
    endDiscussion: vi.fn(async () => ({ ok: true, status: 'finalizing' })),
    close: vi.fn(async () => ({ ok: true, created: 2, updated: 0, summary: 'перенесено: 2' })),
    cancel: vi.fn(async () => ({ ok: true, status: 'cancelled' })),
    transferHost: vi.fn(async () => ({ ok: true })),
    results: vi.fn(async () => ({
      session_id: 5,
      items: [{ item_id: 11, employee_id: 6, employee: 'Дзюба Владимир', grade: 'C1',
        status: 'fixed',
        votes: [{ voter_user_id: 1, voter: 'Учасник Уча', letter: 'B', comment: 'ок',
          vote_log: [{ phase: 'revealed', from: 'C', letter: 'B', comment: 'увидел лучше',
                      at: '2026-12-20T10:05:00' }] }],
        proposal: { letter: 'B', flag: 'B-', comment: 'крепкий сеньор' },
        fix: { letter: 'B', flag: 'B-', comment: 'согласен', at: '2026-12-21T09:00:00',
               by_user_id: 99, by: 'Хостов Хост' },
        history: [] }],
    })),
    analytics: vi.fn(async () => ({ by_voter: [
      { voter: 'Учасник Уча', voter_group: 'backend', votes: 5, flips: 1,
        own_avg: 3.2, others_avg: 3.0, bias: 0.2 },
    ] })),
  },
  dictionariesApi: {
    items: vi.fn(async () => [{ value: 'Сессия не нужна' }, { value: 'Дубликат сессии' }]),
  },
  trackAction: vi.fn(),
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: routerPush, replace: routerReplace,
                      resolve: (to: string) => ({ href: to }) }),
  useRoute: () => routeMock,
  RouterLink: { props: ['to'], template: '<a :data-to="String(to)"><slot /></a>' },
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask: confirmAsk }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import CalibrationSessionView from '../src/views/CalibrationSessionView.vue'
import { letterWithFlag } from '../src/domain/calibration'
import { calibrationApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'
import { useEntityTransitions } from '../src/composables/useEntityTransitions'

async function settle(ms = 30) { await new Promise((r) => setTimeout(r, ms)) }

function mountPage(perms: string[] = []) {
  setActivePinia(createPinia())
  useAuth().me = {
    id: 1, email: 'a@x.ru', full_name: 'Учасник Уча', role: 'user', roles: ['user'],
    permissions: perms, has_subordinates: true,
  } as any
  return mount(CalibrationSessionView, { global: { stubs: { teleport: true } } })
}

/** я — участник (id 1 в составе), сессия идёт: очередь и пакет открываются */
describe('CalibrationSessionView: очередь и пакет (4.1)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.params = { id: '5' }
    routeMock.query = {}
    setSession(makeSession())
  })

  it('мастер-деталь: очередь серверными страницами, пакет открывается действием (Т4)', async () => {
    const w = mountPage(['ROLE_V_REVIEW_RESULT'])
    await settle()
    // очередь — список сотрудников (долг 2): запрос ушёл с page/page_size
    expect(calibrationApi.detail).toHaveBeenCalledWith('5',
      expect.objectContaining({ page: 1, page_size: 30 }))
    const rows = () => w.findAll('[data-testid="calibration-queue"] li')
    expect(rows()).toHaveLength(2)
    expect(rows()[0].text()).toContain('Дзюба Владимир')
    // первый незафиксированный открыт мастером автоматически, просмотр отмечен
    expect(calibrationApi.pack).toHaveBeenCalledWith('5', 6)
    expect(calibrationApi.markViewed).toHaveBeenCalledWith('5', 11)
    expect(w.find('[data-testid="calibration-progress"]').text()).toContain('просмотрено 1 из 2')
    // к следующему — действием из очереди (значок, Т4); клик по ряду тоже выбирает
    await w.find('[data-testid="calibration-open-pack-12"]').trigger('click')
    await settle()
    expect(calibrationApi.pack).toHaveBeenCalledWith('5', 8)
    expect(routerPush).not.toHaveBeenCalled()
  })

  it('очередь — «Показать ещё» копит страницы сервера (долг 2)', async () => {
    const many = Array.from({ length: 35 }, (_, i) => ({
      item_id: 100 + i, employee_id: 200 + i, employee: `Массовый-${String(i).padStart(2, '0')}`,
      grade: 'C1', order_no: i, status: 'pending', my_vote: null, votes: [], votes_count: 0,
      final_letter: null, borderline_flag: null, comment: '', fixed_letter: null,
      fixed_flag: null, fixed_comment: '', fixed_by_user_id: null, fixed_by: '',
      fixed_at: null, can_fix: false, viewed: false,
    }))
    setSession(makeSession({ items: many, items_total: 35 }))
    const w = mountPage(['ROLE_V_REVIEW_RESULT'])
    await settle()
    expect(w.findAll('[data-testid="calibration-queue"] li')).toHaveLength(30)
    expect(w.find('[data-testid="calibration-queue-more"]').text()).toContain('Показать ещё')
    await w.find('[data-testid="calibration-queue-more"]').trigger('click')
    await settle()
    expect(w.findAll('[data-testid="calibration-queue"] li')).toHaveLength(35)
    expect(calibrationApi.detail).toHaveBeenCalledWith('5',
      expect.objectContaining({ page: 2, page_size: 30 }))
  })

  it('комментарий к голосу — textarea с авторостом (приказ 22.12: «не текстерия»)', async () => {
    const w = mountPage(['ROLE_V_REVIEW_RESULT'])
    await settle()
    await w.find('[data-testid="calibration-open-pack-11"]').trigger('click')
    await settle()
    ;(w.vm as any).myVote = 'B'
    const comment = w.find('[data-testid="calibration-vote-comment"]')
    expect(comment.element.tagName).toBe('TEXTAREA')
    await comment.setValue('крепкий середняк')
    await w.find('[data-testid="calibration-vote"]').trigger('click')
    await settle()
    expect(calibrationApi.vote).toHaveBeenCalledWith('5',
      { item_id: 11, letter: 'B', comment: 'крепкий середняк' })
  })

  it('B4: после вскрытия голоса с именами видны в пакете пункта', async () => {
    setSession(makeSession(
      { status: 'in_progress' },
      { status: 'revealed',
        votes: [{ voter_user_id: 99, voter: 'Хостов Хост', letter: 'B', comment: 'по матрице' }] }))
    const w = mountPage(['ROLE_V_REVIEW_RESULT'])
    await settle()
    // участник НЕ вызывает reveal (это действие ведущего) — голоса уже в detail
    expect(calibrationApi.reveal).not.toHaveBeenCalled()
    // вскрытый пункт открыт мастером: голоса с именами в карточке «Мой голос»
    const voteCard = w.find('[data-testid="calibration-vote-card"]')
    expect(voteCard.text()).toContain('Хостов Хост')
    expect(voteCard.text()).toContain('по матрице')
  })

  it('К.5: участник с employee_id в шапке — ссылка на карточку, без — текст', async () => {
    const w = mountPage(['ROLE_V_REVIEW_RESULT'])
    await settle()
    const link = w.find('[data-testid="calibration-part-staff-1"]')
    expect(link.exists()).toBe(true)
    expect(link.attributes('href')).toBe('/staff/42')
    expect(link.text()).toBe('Учасник Уча')
    // без employee_id — текст, ссылки нет
    expect(w.find('[data-testid="calibration-part-staff-99"]').exists()).toBe(false)
    expect(w.find('[data-testid="calibration-session-meta"]').text()).toContain('Хостов Хост')
  })

  it('«Запланирована»: дата и состав без пакетов (решение заказчика)', async () => {
    setSession(makeSession({ status: 'scheduled' }))
    const w = mountPage(['ROLE_V_REVIEW_RESULT'])
    await settle()
    expect(w.find('[data-testid="calibration-scheduled-note"]').text())
      .toContain('откроется сама')
    // очереди с пакетами нет — только состав сотрудников
    expect(w.find('[data-testid="calibration-queue"]').exists()).toBe(false)
    expect(calibrationApi.pack).not.toHaveBeenCalled()
    expect(calibrationApi.markViewed).not.toHaveBeenCalled()
  })
})

// «Переходы» — история сессии окном переходов поверх страницы; за правом аудита
describe('CalibrationSessionView: «Переходы» в шапке — за правом ROLE_R_AUDIT', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.params = { id: '5' }
    routeMock.query = {}
    useEntityTransitions().state.value = null
    setSession(makeSession())
  })

  it('с правом — клик открывает окно переходов этой сессии; без права — ссылки нет', async () => {
    const no = mountPage(['ROLE_V_REVIEW_RESULT'])
    await settle()
    expect(no.find('[data-testid="calibration-session-transitions-link"]').exists()).toBe(false)
    no.unmount()
    const yes = mountPage(['ROLE_V_REVIEW_RESULT', 'ROLE_R_AUDIT'])
    await settle()
    await yes.find('[data-testid="calibration-session-transitions-link"]').trigger('click')
    expect(useEntityTransitions().state.value).toEqual(
      { entityType: 'calibration_session', entityId: 5 })
  })
})

describe('CalibrationSessionView: роли и действия (4.2)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.params = { id: '5' }
    routeMock.query = {}
    setSession(makeSession())
  })

  it('ведущий в идущей сессии: «Завершить обсуждение» → end-discussion', async () => {
    // ведущий — user 99; тестовый я — user 1 с правом ведущего в любой сессии
    const w = mountPage(['ROLE_V_REVIEW_RESULT', 'ROLE_U_CALIBRATION_HOST_ANY'])
    await settle()
    const btn = w.find('[data-testid="calibration-end-discussion"]')
    expect(btn.exists()).toBe(true)
    await btn.trigger('click')
    await settle()
    expect(calibrationApi.endDiscussion).toHaveBeenCalledWith('5')
  })

  it('участник без прав не видит действий ведущего (Ф2)', async () => {
    const w = mountPage(['ROLE_V_REVIEW_RESULT'])
    await settle()
    expect(w.find('[data-testid="calibration-end-discussion"]').exists()).toBe(false)
    expect(w.find('[data-testid="calibration-close"]').exists()).toBe(false)
    expect(w.find('[data-testid="calibration-cancel"]').exists()).toBe(false)
  })

  it('отмена сессии — с причиной (Ф6): ReasonDialog, клик → cancel с пресетом и комментарием',
    async () => {
      const w = mountPage(['ROLE_V_REVIEW_RESULT', 'ROLE_U_CALIBRATION_HOST_ANY'])
      await settle()
      await w.find('[data-testid="calibration-cancel"]').trigger('click')
      await settle()
      const dialog = w.findComponent({ name: 'ReasonDialog' })
      expect(dialog.exists()).toBe(true)
      await dialog.vm.$emit('confirm', { reason: 'Сессия не нужна', comment: 'цикл отменили' })
      await settle()
      expect(calibrationApi.cancel).toHaveBeenCalledWith('5',
        { reason: 'Сессия не нужна', comment: 'цикл отменили' })
    })

  it('«Завершить» — тоже с причиной (приказ 22.12: «сессию калибровок я закрыл без причины»)',
    async () => {
      setSession(makeSession({ status: 'finalizing' }))
      const w = mountPage(['ROLE_V_REVIEW_RESULT', 'ROLE_U_CALIBRATION_HOST_ANY'])
      await settle()
      await w.find('[data-testid="calibration-close"]').trigger('click')
      await settle()
      const dlg = w.findAllComponents({ name: 'ReasonDialog' })
        .find((d) => d.props('testId') === 'calibration-close-reason-dialog')
      expect(dlg).toBeTruthy()
      await dlg!.vm.$emit('confirm', { reason: 'Все решения согласованы', comment: '' })
      await settle()
      expect(calibrationApi.close).toHaveBeenCalledWith('5',
        { reason: 'Все решения согласованы', comment: '' })
    })

  it('«Итоги»: фиксация там, где сервер разрешил (can_fix) — модалкой, клик → fixItem с буквой', async () => {
    setSession(makeSession(
      { status: 'finalizing' }, { can_fix: true }))
    // обычный участник без специальных прав: can_fix=true — кнопка есть (B5)
    const w = mountPage(['ROLE_V_REVIEW_RESULT'])
    await settle()
    await w.find('[data-testid="calibration-open-pack-11"]').trigger('click')
    await settle()
    await w.find('[data-testid="calibration-fix-open"]').trigger('click')
    await settle()
    // буква по умолчанию — предложение ведущего (на пункте пусто — выбираем)
    ;(w.vm as any).fixLetter = 'C'
    await w.find('[data-testid="calibration-fix-flag"]').setValue('C+')
    await w.find('[data-testid="calibration-fix-comment"]').setValue('переговорили')
    await w.find('[data-testid="calibration-fix-apply"]').trigger('click')
    await settle()
    expect(calibrationApi.fixItem).toHaveBeenCalledWith('5', 11,
      { letter: 'C', borderline_flag: 'C+', comment: 'переговорили' })
  })

  it('can_fix=false — кнопки фиксации нет, как бы ни был пользователь (Ф2/B5)', async () => {
    // держатель права на чужой сессии: сервер не разрешил пункт — действия нет
    setSession(makeSession({ status: 'finalizing' }))
    const w = mountPage(['ROLE_V_REVIEW_RESULT', 'ROLE_U_CALIBRATION_FINAL'])
    await settle()
    await w.find('[data-testid="calibration-open-pack-11"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="calibration-fix-open"]').exists()).toBe(false)
  })
})

// --- пакет сотрудника: табы по сотруднику (редизайн, приказ 22.12) ---
describe('CalibrationSessionView: пакет — табы, достижения, сессия ассесмента', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.params = { id: '5' }
    routeMock.query = {}
    setSession(makeSession())
  })

  /** пакет открывается мастером асинхронно (pack GET + markViewed) — ждём табы */
  async function waitPack(w: ReturnType<typeof mountPage>) {
    await vi.waitFor(() => {
      expect(w.find('[data-testid="pack-tab-achievements"]').exists()).toBe(true)
    })
  }

  it('достижения — на своём табе с текстами (приказ 22.12: «чтобы было видно»)', async () => {
    const w = mountPage(['ROLE_V_REVIEW_RESULT'])
    await waitPack(w)
    // таб «Достижения» — ленивый: открываем кликом
    await w.find('[data-testid="pack-tab-achievements"]').trigger('click')
    await settle()
    const ach = w.find('[data-testid="calibration-pack-achievements"]')
    expect(ach.exists()).toBe(true)
    expect(ach.text()).toContain('Сделал фичу')
  })

  it('таб «Сессия ассесмента»: статус и переход к сессии (Н4/Н5) — роутером', async () => {
    const w = mountPage(['ROLE_V_REVIEW_RESULT'])
    await waitPack(w)
    await w.find('[data-testid="pack-tab-assessment"]').trigger('click')
    await settle()
    const btn = w.find('[data-testid="calibration-open-assessment"]')
    expect(btn.exists()).toBe(true)
    await btn.trigger('click')
    expect(routerPush).toHaveBeenCalledWith('/staff/6/comp?session=9')
  })

  it('компетенции: детализация радара таблицей (категория, самооценка, руководитель, норма)',
    async () => {
      const w = mountPage(['ROLE_V_REVIEW_RESULT'])
      await waitPack(w)
      const table = w.find('[data-testid="calibration-pack-competencies"]')
      expect(table.exists()).toBe(true)
      expect(table.text()).toContain('API дизайн')
      expect(table.text()).toContain('Коммуникации')
    })
})

describe('CalibrationSessionView: «Результаты» (4.3)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.params = { id: '5' }
    routeMock.query = { tab: 'results' }
    setSession(makeSession())
  })

  it('голоса с именами и сменами, фиксации с именем и временем — таблицей', async () => {
    const w = mountPage(['ROLE_V_REVIEW_RESULT', 'ROLE_U_CALIBRATION_HOST_ANY'])
    await settle()
    expect(calibrationApi.results).toHaveBeenCalledWith('5')
    const table = w.find('[data-testid="calibration-results"]')
    expect(table.text()).toContain('Дзюба Владимир')
    // смена голоса с историей: C → B с причиной и временем
    expect(table.text()).toContain('C →')
    expect(table.text()).toContain('увидел лучше')
    // фиксация с именем фиксатора
    expect(table.text()).toContain('Хостов Хост')
    expect(table.text()).toContain('согласен')
    // метка уже называет букву («B-»): вторая буква не печатается — не «BB-»
    expect(table.text()).not.toContain('BB-')
    expect(table.text()).toContain('B-')
  })

  it('история итоговой оценки: предложение, фиксация и корректировка — с кем, когда и почему', async () => {
    // спека «Результаты и корректировки»: журнал предложений виден ведущему/админу
    // в результатах, не только в «Журнале переходов» за правом аудита
    vi.mocked(calibrationApi.results).mockResolvedValueOnce({
      session_id: 5,
      items: [{ item_id: 11, employee_id: 6, employee: 'Дзюба Владимир', grade: 'C1',
        status: 'fixed', votes: [],
        proposal: { letter: 'B', flag: 'B-', comment: 'крепкий сеньор' },
        fix: { letter: 'C', flag: null, comment: '', at: '2026-12-21T09:00:00',
               by_user_id: 99, by: 'Лидеров Лид' },
        history: [
          { transition: 'finalize', at: '2026-12-21T08:00:00', actor_user_id: 99,
            actor: 'Хостов Хост', context: { final_letter: 'B', borderline_flag: 'B-' },
            reason: 'крепкий сеньор' },
          { transition: 'fix', at: '2026-12-21T09:00:00', actor_user_id: 7,
            actor: 'Лидеров Лид', context: { letter: 'B', borderline_flag: 'B-' }, reason: null },
          { transition: 'correct', at: '2026-12-21T09:30:00', actor_user_id: 7,
            actor: 'Лидеров Лид', context: { letter: 'C', borderline_flag: null },
            reason: 'по итогам обсуждения с CTO' },
        ] }],
    } as Awaited<ReturnType<typeof calibrationApi.results>>)
    const w = mountPage(['ROLE_V_REVIEW_RESULT', 'ROLE_U_CALIBRATION_HOST_ANY'])
    await settle()
    const lines = w.findAll('[data-testid^="calibration-history-11-"]').map((n) => n.text())
    expect(lines).toHaveLength(3)
    expect(lines[0]).toContain('предложение: B-')
    expect(lines[0]).toContain('Хостов Хост')
    expect(lines[0]).toContain('крепкий сеньор')
    expect(lines[1]).toContain('фиксация: B-')
    expect(lines[1]).toContain('Лидеров Лид')
    expect(lines[2]).toContain('корректировка: C')
    expect(lines[2]).toContain('по итогам обсуждения с CTO')
  })

  it('без права и не ведущий — вкладки «Результаты» нет', async () => {
    const w = mountPage(['ROLE_V_REVIEW_RESULT'])
    await settle()
    expect(w.find('[data-testid="tab-results"]').exists()).toBe(false)
    expect(calibrationApi.results).not.toHaveBeenCalled()
  })
})

describe('CalibrationSessionView: «Запланирована» — поллинг до открытия (джоба)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.params = { id: '5' }
    routeMock.query = {}
    setSession(makeSession({ status: 'scheduled' }))
  })

  it('перечитывает деталь раз в 10 секунд; статус сменился — таймер снят', async () => {
    vi.useFakeTimers()
    try {
      const w = mountPage(['ROLE_V_REVIEW_RESULT'])
      await vi.advanceTimersByTimeAsync(0)
      const callsAfterLoad = (calibrationApi.detail as ReturnType<typeof vi.fn>).mock.calls.length
      expect(callsAfterLoad).toBeGreaterThan(0)
      // тик 10 с — поллинг перечитывает деталь
      await vi.advanceTimersByTimeAsync(10_000)
      expect((calibrationApi.detail as ReturnType<typeof vi.fn>).mock.calls.length)
        .toBeGreaterThan(callsAfterLoad)
      // сессия открылась — поллинг снимается: больше вызовов detail нет
      setSession(makeSession({ status: 'in_progress' }))
      await vi.advanceTimersByTimeAsync(10_000)
      const callsAfterOpen = (calibrationApi.detail as ReturnType<typeof vi.fn>).mock.calls.length
      expect(w.find('[data-testid="calibration-session-status"]').text()).toBe('Идёт')
      await vi.advanceTimersByTimeAsync(60_000)
      expect((calibrationApi.detail as ReturnType<typeof vi.fn>).mock.calls.length)
        .toBe(callsAfterOpen)
    } finally {
      vi.useRealTimers()
    }
  })

  it('джоба открыла сессию при открытой странице — очередь загружается и первый пакет открыт (без F5)', async () => {
    vi.useFakeTimers()
    try {
      const w = mountPage(['ROLE_V_REVIEW_RESULT'])
      await vi.advanceTimersByTimeAsync(0)
      // запланированная: очередь на странице не грузится, пакетов нет
      expect(w.find('[data-testid="calibration-open-pack-11"]').exists()).toBe(false)
      setSession(makeSession({ status: 'in_progress' }))
      await vi.advanceTimersByTimeAsync(10_000)
      // открытие увидено опросом: очередь запрошена серверной страницей, пакет открыт
      expect(w.find('[data-testid="calibration-session-status"]').text()).toBe('Идёт')
      const queueAsked = (calibrationApi.detail as ReturnType<typeof vi.fn>).mock.calls
        .some((c) => (c[1] as { page_size?: number } | undefined)?.page_size === 30)
      expect(queueAsked, 'очередь запрошена страницей (page_size)').toBe(true)
      expect(w.find('[data-testid="calibration-open-pack-11"]').exists()).toBe(true)
      expect(calibrationApi.pack).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('CalibrationSessionView: битая или чужая ссылка (К5)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.params = { id: '777' }
    routeMock.query = {}
  })

  it('пустое состояние называет выход — к списку калибровок; причина — только в общем канале', async () => {
    ;(calibrationApi.detail as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('404'))
    const w = mountPage(['ROLE_V_REVIEW_RESULT'])
    await settle()
    const missing = w.find('[data-testid="calibration-session-missing"]')
    expect(missing.exists()).toBe(true)
    expect(missing.text()).toContain('К списку калибровок')
    expect(w.find('[data-testid="calibration-session-status"]').exists()).toBe(false)
  })
})

describe('CalibrationSessionView: очередь — фильтры и порядок параметрами запроса (Т2, долг 2)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.params = { id: '5' }
    routeMock.query = {}
    setSession(makeSession())
  })

  it('«Мой голос» уходит параметром запроса; строки — то, что вернул сервер', async () => {
    const w = mountPage(['ROLE_V_REVIEW_RESULT'])
    await settle()
    const sel = w.findAllComponents(Select)
      .find((c) => c.attributes('data-testid') === 'calibration-queue-my-vote')
    expect(sel).toBeTruthy()
    sel!.vm.$emit('update:modelValue', 'none')
    await settle()
    expect(calibrationApi.detail).toHaveBeenCalledWith('5',
      expect.objectContaining({ page: 1, page_size: 30, my_vote: 'none' }))
    // сервер ответил одной строкой (мoк-фильтр) — очередь показывает её
    expect(w.findAll('[data-testid="calibration-queue"] li')).toHaveLength(1)
    expect(w.find('[data-testid="calibration-queue"]').text()).toContain('Дзюба Владимир')
  })

  it('порядок очереди — параметром запроса (sort_by)', async () => {
    const w = mountPage(['ROLE_V_REVIEW_RESULT'])
    await settle()
    const sel = w.findAllComponents(Select)
      .find((c) => c.attributes('data-testid') === 'calibration-queue-sort')
    expect(sel).toBeTruthy()
    sel!.vm.$emit('update:modelValue', 'employee')
    await settle()
    expect(calibrationApi.detail).toHaveBeenCalledWith('5',
      expect.objectContaining({ sort_by: 'employee' }))
  })
})

describe('letterWithFlag — буква с пограничной меткой', () => {
  it('метка с буквой («B-», «C+») не удваивает букву; без метки — одна буква', () => {
    expect(letterWithFlag('B', 'B-')).toBe('B-')
    expect(letterWithFlag('C', 'C+')).toBe('C+')
    expect(letterWithFlag('B', '-')).toBe('B-')
    expect(letterWithFlag('A', null)).toBe('A')
    expect(letterWithFlag('A', '')).toBe('A')
  })
  it('свободная метка — рядом в скобках; без буквы — одна метка', () => {
    expect(letterWithFlag('B', 'на границе')).toBe('B (на границе)')
    expect(letterWithFlag(null, 'B-')).toBe('B-')
  })
})
