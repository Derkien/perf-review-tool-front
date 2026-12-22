import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

// Хаб «Оценки»: очередь анкет подчинённых на принятие (change self-review-acceptance) —
// строки «Анкета сотрудника» в «Требует действия», действия по серверным can_*:
// принять (useAppConfirm «Кого: ФИО»), вернуть с обязательным комментарием, пиры.
// Мокается только API-слой, роутер и модалка подтверждения; действия проверяются
// «клик → уходящий запрос с конкретными аргументами».
const { ask, toastAdd, push, replaceMock, state } = vi.hoisted(() => ({
  ask: vi.fn<(options: unknown) => Promise<string | null>>(async () => ''),
  toastAdd: vi.fn(),
  push: vi.fn(),
  replaceMock: vi.fn(async () => undefined),
  /** мутабельный мир теста: очередь to_accept перечитывается load() после действий */
  state: { items: [] as Record<string, unknown>[], mine: [] as Record<string, unknown>[] },
}))

vi.mock('../src/api/endpoints', () => ({
  assignmentsApi: { mine: vi.fn(async () => state.mine) },
  reviewsApi: {
    cycles: vi.fn(async () => [{ id: 3, name: 'Цикл 2026', stage: 'self-review' }]),
    // сервер режет страницу по page_size (дефолт 50, кап 200) — как настоящий:
    // очередь >50 строк без page_size молча обрезалась бы (П1)
    selfReviews: vi.fn(async (_cycleId: number, q: { page?: number; page_size?: number }) => {
      const page = q.page ?? 1
      const size = q.page_size ?? 50
      return { items: state.items.slice((page - 1) * size, page * size),
        total: state.items.length, facets: { status: {}, manager: [] }, no_peers: 0 }
    }),
    acceptSelfReview: vi.fn(async (id: number) => {
      state.items = state.items.filter((x) => x.id !== id)  // принятая уходит из очереди
      return { id, status: 'accepted' }
    }),
    returnSelfReview: vi.fn(async (id: number, comment: string) => {
      state.items = state.items.filter((x) => x.id !== id)  // возвращённая — черновик
      return { id, status: 'draft' }
    }),
    managerEditPeers: vi.fn(async () => ({ merged: { final: [7] } })),
    // диалог пиров ночь-4 читает выбор по области (база / цикл)
    peerBase: vi.fn(async () => ({
      employee_id: 101, selected_peer_ids: [7], manager_added_ids: [],
      merged: { final: [{ id: 7, name: 'Пир П.П.', locked: false }] } })),
    peerSelections: vi.fn(async () => ({
      employee_id: 101, selected_peer_ids: [7], manager_added_ids: [],
      merged: { final: [{ id: 7, name: 'Пир П.П.', locked: false }] } })),
    savePeerBase: vi.fn(async () => ({
      employee_id: 101, selected_peer_ids: [7], manager_added_ids: [],
      merged: { final: [{ id: 7, name: 'Пир П.П.', locked: false }] } })),
    savePeers: vi.fn(async () => ({ ok: true })),
  },
  competenciesApi: {
    sessionGoals: vi.fn(async () => []),
    approvalQueue: vi.fn(async () => []),
    reviewQueue: vi.fn(async () => []),
  },
  staffApi: {
    listEmployees: vi.fn(async ({ scope }: { scope: string }) =>
      scope === 'all' ? [{ id: 7, full_name: 'Пир П.П.', org_unit: 'Backend' }] : []),
    orgUnits: vi.fn(async () => []),
  },
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push, replace: replaceMock, resolve: vi.fn(() => ({ href: '#' })) }),
  useRoute: () => ({ path: '/assessments', params: {}, query: {} }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import AssessmentsView from '../src/views/AssessmentsView.vue'
import { reviewsApi, staffApi } from '../src/api/endpoints'
import { useAuth } from '../src/stores/auth'

/** строка очереди to_accept: submitted-анкета подчинённого с серверными правами */
const selfRow = (id: number, name: string, can: boolean) => ({
  id, cycle_id: 3, employee_id: id, employee_name: name,
  department_id: 2, department: 'Backend', manager_name: 'Руководитель Р.Р.',
  status: 'submitted', status_label: 'отправлено',
  submitted_at: '2026-12-19T10:00:00', accepted_at: null,
  peers_count: 4, has_peers: true, spec: 'backend', grade: 'Основной 1',
  return_comment: null,
  can_accept: can, can_return: can, can_reopen: false, can_correct: false, can_send: false,
})

async function mountHub() {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = {
    id: 1, email: 'manager@example.com', full_name: 'Руководитель Р.Р.',
    role: 'line-manager', roles: ['line-manager'], permissions: [],
    has_subordinates: true, employee_id: 5,
  } as never
  const w = mount(AssessmentsView, { global: { stubs: { teleport: true } } })
  await flushPromises()
  return w
}

const rowOf = (w: ReturnType<typeof mount>, name: string) =>
  w.find('[data-testid="assignments-table"]').findAll('tbody tr')
    .find((r) => r.text().includes(name))!

beforeEach(() => {
  vi.clearAllMocks()
  state.items = [selfRow(101, 'Сидоров С.С.', true), selfRow(102, 'Орлов О.О.', false)]
  state.mine = []
})

describe('Хаб «Оценки»: анкеты подчинённых на принятие', () => {
  it('строка «Анкета сотрудника» в «Требует действия»: тип, причина, плашки с числом', async () => {
    const w = await mountHub()
    // по умолчанию состояние «Требует действия» — обе анкеты в нём
    expect(w.find('[data-testid="hub-state-action"]').text()).toBe('Требует действия · 2')
    const row = rowOf(w, 'Сидоров')
    expect(row.exists()).toBe(true)
    expect(row.text()).toContain('Анкета сотрудника')
    expect(row.find('[data-testid="state-active"]').text()).toBe('требует действия')
    // колонка «Что ждёт»: строка говорит, кто и что делает (К5)
    expect(row.find('[data-testid="waiting-reason"]').text())
      .toBe('Анкета подчинённого ждёт вашего решения')
    // когда отправлена — видно в строке; колонка «Специализация · грейд · команда»
    // заполнена тем же, чем у строк заданий (спец/грейд — от сервера)
    expect(row.text()).toContain('отправлена 19.12.2026')
    expect(row.text()).toContain('backend · Основной 1 · Backend')
  })

  it('действия по can_*: правомочной строке — значки, строке без can_* — ни одной кнопки (Ф2)', async () => {
    const w = await mountHub()
    const row = rowOf(w, 'Сидоров')
    const accept = row.find('[data-testid="hub-act-self-accept"]')
    expect(accept.exists()).toBe(true)
    expect(accept.attributes('aria-label')).toBe('Принять анкету')
    const ret = row.find('[data-testid="hub-act-self-return"]')
    expect(ret.exists()).toBe(true)
    expect(ret.attributes('aria-label')).toBe('Вернуть на доработку')
    expect(row.find('[data-testid="hub-act-self-peers"]').exists()).toBe(true)
    // строка без can_accept/can_return действий не имеет
    const orlov = rowOf(w, 'Орлов')
    expect(orlov.find('[data-testid="hub-act-self-accept"]').exists()).toBe(false)
    expect(orlov.find('[data-testid="hub-act-self-return"]').exists()).toBe(false)
    expect(orlov.find('[data-testid="hub-act-self-peers"]').exists()).toBe(false)
    expect(orlov.findAll('button').length).toBe(0)
  })

  it('«Принять»: подтверждение «Кого: ФИО», запрос accept с id, строка уходит из «Требует действия»', async () => {
    const w = await mountHub()
    await w.find('[data-testid="hub-act-self-accept"]').trigger('click')
    await flushPromises()
    // модалка называет объект действия (память ui-confirm-modals-rule)
    const question = ask.mock.calls[0]![0] as { header: string; message: string }
    expect(question.header).toBe('Принять анкету')
    expect(question.message).toContain('Кого: Сидоров С.С.')
    expect(reviewsApi.acceptSelfReview).toHaveBeenCalledWith(101)
    // после принятия хаб перечитан: строка из очереди ушла
    expect(w.find('[data-testid="assignments-table"]').text()).not.toContain('Сидоров')
    expect(w.find('[data-testid="hub-state-action"]').text()).toBe('Требует действия · 1')
    expect(toastAdd.mock.calls.map((c) => c[0]).some((t) => t.severity === 'success')).toBe(true)
  })

  it('отмена подтверждения (ОК → null): запрос не уходит, строка на месте', async () => {
    ask.mockResolvedValueOnce(null)
    const w = await mountHub()
    await w.find('[data-testid="hub-act-self-accept"]').trigger('click')
    await flushPromises()
    expect(reviewsApi.acceptSelfReview).not.toHaveBeenCalled()
    expect(w.find('[data-testid="assignments-table"]').text()).toContain('Сидоров')
  })

  it('«Вернуть»: пустой комментарий — ошибка у поля, запрос не уходит; с текстом — запрос с телом', async () => {
    const w = await mountHub()
    await w.find('[data-testid="hub-act-self-return"]').trigger('click')
    await flushPromises()
    const dialog = w.find('[data-testid="self-return-dialog"]')
    expect(dialog.exists()).toBe(true)
    // объект действия назван до нажатия («Кого»)
    expect(dialog.text()).toContain('Сидоров С.С.')
    // пустой комментарий: ошибка у поля, запрос не уходит, окно открыто
    await w.find('[data-testid="self-return-ok"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="self-return-error"]').exists()).toBe(true)
    expect(reviewsApi.returnSelfReview).not.toHaveBeenCalled()
    expect(w.find('[data-testid="self-return-dialog"]').exists()).toBe(true)
    // ввод сохраняется; отправка — запрос с телом комментария
    await w.find('[data-testid="self-return-comment"]').setValue('Добавьте измеримый результат')
    await w.find('[data-testid="self-return-ok"]').trigger('click')
    await flushPromises()
    expect(reviewsApi.returnSelfReview).toHaveBeenCalledWith(101, 'Добавьте измеримый результат')
    // окно закрыто, строка ушла: анкета снова черновик у сотрудника
    expect(w.find('[data-testid="self-return-dialog"]').exists()).toBe(false)
    expect(w.find('[data-testid="assignments-table"]').text()).not.toContain('Сидоров')
    expect(w.find('[data-testid="hub-state-action"]').text()).toBe('Требует действия · 1')
  })

  it('«Пиры…» — существующий диалог пиров сотрудника на месте', async () => {
    const w = await mountHub()
    await w.find('[data-testid="hub-act-self-peers"]').trigger('click')
    await flushPromises()
    // PeerEditDialog открылся для анкеты этого сотрудника в области её цикла
    expect(w.text()).toContain('Пиры: Сидоров С.С.')
    expect(reviewsApi.peerSelections).toHaveBeenCalledWith(101, 3)
    expect(staffApi.listEmployees).toHaveBeenCalledWith({ scope: 'all' })
  })

  it('«Пиры…» — диалог пиров цикла анкеты, а не «первого живого»; без пиров — добавить можно', async () => {
    vi.mocked(reviewsApi.cycles).mockResolvedValue([
      { id: 3, name: 'Цикл 2026', stage: 'self-review', stage_deadlines: {} },
      { id: 4, name: 'Осень 2026', stage: 'self-review', stage_deadlines: {} },
    ])
    state.items = [selfRow(101, 'Сидоров С.С.', true)]
    state.items[0]!.cycle_id = 4
    const w = await mountHub()
    await w.find('[data-testid="hub-act-self-peers"]').trigger('click')
    await flushPromises()
    // выбор пиров читается из цикла анкеты (4), не из «первого живого» (3)
    expect(reviewsApi.peerSelections).toHaveBeenCalledWith(101, 4)
    // сотрудник без пиров — тот самый случай находки «нет пиров»: блок добавления на месте
    expect(w.text()).toContain('Добавить сотрудника')
    expect(w.find('.peer-grid').exists()).toBe(true)
  })

  it('очередь >50 подчинённых — целиком (П1): запрос с page_size=200, плашка считает все строки', async () => {
    state.items = Array.from({ length: 60 }, (_, i) => selfRow(1000 + i, `Сотрудник №${i}`, true))
    const w = await mountHub()
    // очередь собирается fetchAll со страницей в кап сервера — не дефолтной
    // пятидесятницей, которая молча обрезала бы очередь и счётчик плашки
    expect(reviewsApi.selfReviews).toHaveBeenCalledWith(3, expect.objectContaining(
      { scope: 'to_accept', page: 1, page_size: 200 }))
    expect(w.find('[data-testid="hub-state-action"]').text()).toBe('Требует действия · 60')
  })

  it('очередь — по всем живым циклам: анкета не-первого цикла видна, строка называет цикл', async () => {
    vi.mocked(reviewsApi.cycles).mockResolvedValueOnce([
      { id: 3, name: 'Цикл 2026', stage: 'self-review', stage_deadlines: {} },
      { id: 4, name: 'Осень 2026', stage: 'self-review', stage_deadlines: {} },
      { id: 5, name: 'Отменённый', stage: 'cancelled', stage_deadlines: {} },
    ])
    // анкеты ждут решения только во втором живом цикле — «первый живой цикл»
    // (мир сида: по циклу на каждую стадию) их не видел
    vi.mocked(reviewsApi.selfReviews).mockImplementationOnce(async () => (
      { items: [], total: 0, facets: { status: {}, manager: [] }, no_peers: 0 }))
    const w = await mountHub()
    expect(reviewsApi.selfReviews).toHaveBeenCalledWith(4, expect.objectContaining(
      { scope: 'to_accept' }))
    expect(reviewsApi.selfReviews).not.toHaveBeenCalledWith(5, expect.anything())
    expect(w.find('[data-testid="hub-state-action"]').text()).toBe('Требует действия · 2')
    expect(rowOf(w, 'Сидоров').text()).toContain('Цикл 2026')
  })
})

describe('Хаб «Оценки»: стороны самооценки различимы (К5, ночь-4)', () => {
  /** задание самооценки одной стороны: контекст называет сторону, прогресс — полноту */
  const selfTask = (id: number, side: string, covered: number) => ({
    id, kind: 'competency-self', kind_title: 'Самооценка компетенций', status: 'pending',
    due_date: null, overdue: false, blocked_reason: null,
    session_id: null, session_status: null, session_goal: null, session_deadline: null,
    return_comment: null, session_waiting: null, side_returned: false, by_permission: false,
    reconfirmation: null,
    assignee: { id, name: 'Бэкендов Борис' },
    subject: { id: 900 + id, name: 'Бэкендов Борис', grade: 'Основной 1',
      functional_group: 'backend', org_unit: 'Backend', position: 'Разработчик' },
    context: { side_label: side },
    created_at: null, done_at: null, launch_id: null,
    progress: { matrices: [{ covered, total: 13 }] },
  })

  it('два задания самооценки показаны оба и различаются стороной («харды» / «софты»)', async () => {
    // 21.12: «два из которых Самооценка компетенций… нихера не ясно… может одни
    // харды, другие софты? из таблицы это не понятно нифига» — теперь сторона в строке
    state.mine = [selfTask(1, 'харды', 13), selfTask(2, 'софты', 7)]
    const w = await mountHub()
    const rows = w.find('[data-testid="assignments-table"]').findAll('tbody tr')
      .filter((r) => r.text().includes('Самооценка компетенций'))
    expect(rows.length).toBe(2)
    const sides = rows.map((r) => r.find('[data-testid="task-side"]').text()).sort()
    expect(sides).toEqual(['софты', 'харды'])
  })

  it('«N из M» с расшифровкой: заполнено/всего — что это за числа понятно без догадок', async () => {
    state.mine = [selfTask(1, 'харды', 13), selfTask(2, 'софты', 7)]
    const w = await mountHub()
    const rows = w.find('[data-testid="assignments-table"]').findAll('tbody tr')
      .filter((r) => r.text().includes('Самооценка компетенций'))
    expect(rows[0]!.text()).toContain('заполнено 13 из 13 пунктов')
    expect(rows[1]!.text()).toContain('заполнено 7 из 13 пунктов')
    w.unmount()
  })
})
