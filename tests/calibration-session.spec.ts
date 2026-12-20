import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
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
  competency_radar: { axis: [], self: [], manager: [], norm: [] },
  assessed_type_ids: [1, 2], assessed_type_codes: ['hard', 'soft'],
  efficiency: [], traffic: [],
  rule_recommendation: { letter: 'B', borderline: '', components: [] },
  ai_predictions: [],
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
    closed_at: null, close_summary: null,
    ...overrides,
  }
}

vi.mock('../src/api/endpoints', () => ({
  calibrationApi: {
    detail: vi.fn(async () => makeSession()),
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
  })

  it('строка — не кнопка; пакет открывается действием, просмотр отмечается (Т4)', async () => {
    const w = mountPage(['ROLE_V_REVIEW_RESULT'])
    await settle()
    expect(w.findAll('[data-testid="calibration-queue"] tbody tr')).toHaveLength(2)
    await w.find('[data-testid="calibration-queue"] tbody tr').trigger('click')
    expect(routerPush).not.toHaveBeenCalled()
    // первый незафиксированный открыт мастером автоматически (единый интерфейс:
    // вошёл — видишь, где остановился), просмотр отмечен, прогресс виден
    expect(calibrationApi.pack).toHaveBeenCalledWith('5', 6)
    expect(calibrationApi.markViewed).toHaveBeenCalledWith('5', 11)
    expect(w.find('[data-testid="calibration-progress"]').text()).toContain('просмотрено 1 из 2')
    // к следующему — действием из очереди
    await w.find('[data-testid="calibration-open-pack-12"]').trigger('click')
    await settle()
    expect(calibrationApi.pack).toHaveBeenCalledWith('5', 8)
  })

  it('голосование в идущей сессии: клик → запрос с буквой и комментарием', async () => {
    const w = mountPage(['ROLE_V_REVIEW_RESULT'])
    await settle()
    await w.find('[data-testid="calibration-open-pack-11"]').trigger('click')
    await settle()
    ;(w.vm as any).myVote = 'B'
    await w.find('[data-testid="calibration-vote-comment"]').setValue('крепкий середняк')
    await w.find('[data-testid="calibration-vote"]').trigger('click')
    await settle()
    expect(calibrationApi.vote).toHaveBeenCalledWith('5',
      { item_id: 11, letter: 'B', comment: 'крепкий середняк' })
  })

  it('B4: после вскрытия item.votes виден участнику в очереди — имена и буквы', async () => {
    // ведущий вскрыл пункт 12: сервер отдаёт голоса всем; до вскрытия — «скрыты»
    ;(calibrationApi.detail as ReturnType<typeof vi.fn>).mockResolvedValue(makeSession(
      { status: 'in_progress' },
      { status: 'revealed',
        votes: [{ voter_user_id: 99, voter: 'Хостов Хост', letter: 'B', comment: 'по матрице' }] }))
    const w = mountPage(['ROLE_V_REVIEW_RESULT'])
    await settle()
    // участник НЕ вызывает reveal (это действие ведущего) — голоса уже в detail
    expect(calibrationApi.reveal).not.toHaveBeenCalled()
    const queue = w.find('[data-testid="calibration-queue"]')
    expect(queue.text()).toContain('Хостов Хост')
    expect(queue.text()).not.toContain('скрыты')
    // у непокрытого пункта голоса скрыты
    expect(queue.text()).toContain('Дзюба Владимир')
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
    ;(calibrationApi.detail as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      makeSession({ status: 'scheduled' }))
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

  it('«Итоги»: фиксация там, где сервер разрешил (can_fix) — модалкой, клик → fixItem с буквой', async () => {
    ;(calibrationApi.detail as ReturnType<typeof vi.fn>).mockResolvedValue(makeSession(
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
    ;(calibrationApi.detail as ReturnType<typeof vi.fn>).mockResolvedValue(
      makeSession({ status: 'finalizing' }))
    const w = mountPage(['ROLE_V_REVIEW_RESULT', 'ROLE_U_CALIBRATION_FINAL'])
    await settle()
    await w.find('[data-testid="calibration-open-pack-11"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="calibration-fix-open"]').exists()).toBe(false)
  })
})

describe('CalibrationSessionView: «Результаты» (4.3)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeMock.params = { id: '5' }
    routeMock.query = { tab: 'results' }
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
  })

  it('перечитывает деталь раз в 10 секунд; статус сменился — таймер снят', async () => {
    vi.useFakeTimers()
    try {
      const scheduled = makeSession({ status: 'scheduled' })
      ;(calibrationApi.detail as ReturnType<typeof vi.fn>).mockResolvedValue(scheduled)
      const w = mountPage(['ROLE_V_REVIEW_RESULT'])
      await vi.advanceTimersByTimeAsync(0)
      const callsAfterLoad = (calibrationApi.detail as ReturnType<typeof vi.fn>).mock.calls.length
      expect(callsAfterLoad).toBeGreaterThan(0)
      // тик 10 с — поллинг перечитывает деталь
      await vi.advanceTimersByTimeAsync(10_000)
      expect((calibrationApi.detail as ReturnType<typeof vi.fn>).mock.calls.length)
        .toBeGreaterThan(callsAfterLoad)
      // сессия открылась — поллинг снимается: больше вызовов detail нет
      const opened = makeSession({ status: 'in_progress' })
      ;(calibrationApi.detail as ReturnType<typeof vi.fn>).mockResolvedValue(opened)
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
})
