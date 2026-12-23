import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount, config, RouterLinkStub } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'

// «Моё ревью»: анкета после возврата руководителя; гейт отправки без пиров и заглушка
// до старта сбора (ночь-4); выбранные пиры видны и у отправленной анкеты (долг 6).
// Мокается только API-слой; действия проверяются «клик → уходящий запрос».
const { mine, otherMine, mySelf, saveSelf, launchList, toastAdd, routeMock } = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  return {
    /** ответ GET /reviews/self/mine — мутабельный, тесты подставляют свой статус */
    mine: {
      status: 'empty', achievements: [] as { text: string; self_rating?: string | null }[],
      return_comment: null as string | null, returned_at: null as string | null,
      // контракт ночь-4: пиры, гейт отправки и причина закрытия формы
      peers: [] as { id: number; name: string; locked: boolean }[],
      can_submit: true, submit_blockers: [] as string[], closed_reason: null as string | null,
    },
    /** анкета другого цикла (id 7) — для смены цикла по адресу */
    otherMine: {
      status: 'draft', achievements: [{ text: 'Анкета другого цикла', self_rating: 'B' }],
      return_comment: null as string | null, returned_at: null as string | null,
      peers: [] as { id: number; name: string; locked: boolean }[],
      can_submit: true, submit_blockers: [] as string[], closed_reason: null as string | null,
    },
    mySelf: vi.fn(async (id: number) => (id === 7 ? otherMine : mine)),
    saveSelf: vi.fn(async (body: { submit: boolean }) =>
      ({ id: 11, status: body.submit ? 'submitted' : 'draft' })),
    launchList: vi.fn(async () => ({ items: [] as { id: number; cycle_id: number | null }[],
      counts: { open: 0, closed: 0 } })),
    toastAdd: vi.fn(),
    /** адрес — реактивный, как у роутера: смена query без перемонтирования страницы */
    routeMock: reactive({ query: {} as Record<string, string> }),
  }
})

vi.mock('../src/api/endpoints', () => ({
  reviewsApi: {
    publicSettings: vi.fn(async () => ({ self_min_ach: 2, self_max_ach: 4, self_max_chars: 300,
      peers_min: 3, peers_max: 8 })),
    cycles: vi.fn(async () => [{ id: 3, name: 'Цикл 2026', stage: 'self-review' },
                               { id: 7, name: 'Другой цикл', stage: 'self-review' }]),
    mySelf,
    saveSelf,
  },
  cycleLaunchApi: { list: launchList },
}))
vi.mock('vue-router', () => ({ useRoute: () => routeMock }))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import MyReviewView from '../src/views/MyReviewView.vue'
import { useAuth } from '../src/stores/auth'

/** возвращённая анкета: черновик с комментарием возврата руководителя */
function returnedMine() {
  mine.status = 'draft'
  mine.achievements = [{ text: 'Достижение 1', self_rating: 'A' }]
  mine.return_comment = 'Добавьте измеримый результат'
  mine.returned_at = '2026-12-20T18:30:00+00:00'
}

async function mountView() {
  const w = mount(MyReviewView, {
    global: {
      stubs: { teleport: true, PeerEditDialog: true },
      components: { RouterLink: RouterLinkStub },
    },
  })
  await flushPromises()
  // dirty сбрасывается setTimeout(0) после загрузки данных — дадим дойти
  await new Promise((r) => setTimeout(r, 10))
  return w
}

beforeEach(() => {
  vi.clearAllMocks()
  routeMock.query = {}
  mine.status = 'empty'
  mine.achievements = []
  mine.return_comment = null
  mine.returned_at = null
  mine.peers = []
  mine.can_submit = true
  mine.submit_blockers = []
  mine.closed_reason = null
  setActivePinia(createPinia())
  useAuth().me = { id: 1, email: 'ivan@example.com', full_name: 'Иванов Иван',
    role: 'employee', roles: ['employee'], permissions: [], has_subordinates: false,
    employee_id: 77 } as never
})

describe('MyReviewView: анкета после возврата руководителя', () => {
  it('возвращённая анкета: баннер с комментарием и датой в поясе пользователя, форма снова редактируется', async () => {
    returnedMine()
    const w = await mountView()
    const banner = w.find('[data-testid="my-review-returned"]')
    expect(banner.exists()).toBe(true)
    expect(banner.text()).toContain('Возвращено на доработку руководителем')
    // текст комментария — что именно доработать (К5)
    expect(banner.text()).toContain('Добавьте измеримый результат')
    // дата в поясе пользователя: локальный формат, не UTC-строка сервера
    expect(banner.text()).toMatch(/2026/)
    expect(banner.text()).not.toContain('T18:30')
    // форма снова редактируется: черновик с правкой достижения
    expect(w.find('textarea').exists()).toBe(true)
    // после возврата отправка — «Отправить снова»
    const resubmit = w.find('[data-testid="my-review-resubmit"]')
    expect(resubmit.exists()).toBe(true)
    expect(resubmit.text()).toContain('Отправить снова')
  })

  it('«Отправить снова» — подтверждение модалкой, затем та же отправка submit: true; баннер уходит', async () => {
    returnedMine()
    const w = await mountView()
    await w.find('[data-testid="my-review-resubmit"]').trigger('click')
    await flushPromises()
    // подтверждение (Ф5): без ОК запрос не уходит
    expect(saveSelf).not.toHaveBeenCalled()
    const ok = w.findAll('button').find((b) => b.text().includes('Да, отправить'))!
    await ok.trigger('click')
    await flushPromises()
    // та же отправка, что и «Отправить»: submit: true (пиры правит диалог, не форма)
    expect(saveSelf).toHaveBeenCalledWith({ cycle_id: 3, achievements: mine.achievements, submit: true })
    // метку возврата чистит сервер — баннер уходит сразу
    expect(w.find('[data-testid="my-review-returned"]').exists()).toBe(false)
    // статус после отправки — только чтение
    expect(w.text()).toContain('Отправлена · ждёт решения руководителя')
    expect(toastAdd.mock.calls.map((c) => c[0]).some((t) => t.severity === 'success')).toBe(true)
  })

  it('черновик возвращённой анкеты сохраняется, баннер возврата не теряется (draft-must-persist)', async () => {
    returnedMine()
    const w = await mountView()
    // правка достижения делает черновик «грязным» — кнопка сохранения активна
    await w.find('textarea').setValue('Достижение 1 — с уточнением')
    const save = w.findAll('button').find((b) => b.text().includes('Сохранить черновик'))!
    expect(save.exists()).toBe(true)
    expect(save.attributes('disabled')).toBeUndefined()
    await save.trigger('click')
    await flushPromises()
    expect(saveSelf).toHaveBeenCalledWith({ cycle_id: 3, achievements: mine.achievements, submit: false })
    // сохранение черновика метку возврата не снимает — только отправка
    expect(w.find('[data-testid="my-review-returned"]').exists()).toBe(true)
  })

  it('черновик без возврата — баннера нет, кнопка «Отправить»', async () => {
    mine.status = 'draft'
    mine.achievements = [{ text: 'Достижение 1', self_rating: null }]
    const w = await mountView()
    expect(w.find('[data-testid="my-review-returned"]').exists()).toBe(false)
    const send = w.find('[data-testid="my-review-submit"]')
    expect(send.exists()).toBe(true)
    // причин блокировки нет — отправка активна (решает сервер)
    expect(send.attributes('disabled')).toBeUndefined()
    expect(w.find('[data-testid="my-review-resubmit"]').exists()).toBe(false)
  })

  it('отправленная анкета — «Отправлена · ждёт решения руководителя», только чтение', async () => {
    mine.status = 'submitted'
    mine.achievements = [{ text: 'Достижение 1', self_rating: 'A' }]
    const w = await mountView()
    expect(w.find('[data-testid="my-review-submitted"]').text())
      .toBe('Отправлена · ждёт решения руководителя')
    // редактора и действий нет
    expect(w.find('textarea').exists()).toBe(false)
    expect(w.find('[data-testid="my-review-resubmit"]').exists()).toBe(false)
    expect(w.findAll('button').map((b) => b.text())).not.toContain('Отправить')
    expect(w.findAll('button').map((b) => b.text())).not.toContain('Сохранить черновик')
    // пустого блока «Действия» нет: у только-чтения действий не может быть
    expect(w.text()).not.toContain('3. Действия')
  })

  it('принятая анкета — «Принята руководителем», только чтение', async () => {
    mine.status = 'accepted'
    mine.achievements = [{ text: 'Достижение 1', self_rating: 'B' }]
    const w = await mountView()
    expect(w.find('[data-testid="my-review-accepted"]').text()).toBe('Принята руководителем')
    expect(w.find('textarea').exists()).toBe(false)
    expect(w.find('[data-testid="my-review-resubmit"]').exists()).toBe(false)
    expect(w.findAll('button').map((b) => b.text())).not.toContain('Отправить')
    expect(w.text()).not.toContain('3. Действия')
    w.unmount()
  })

  it('смена ?cycle_id в адресе на открытой форме — анкета другого цикла перечитывается (роутер не перемонтирует)', async () => {
    // live 21.12: хаб и уведомления ведут на анкету с ?cycle_id=; на уже открытой
    // форме адрес менялся, а на экране оставалась анкета прежнего цикла — правка
    // уходила бы не в тот цикл
    mine.status = 'submitted'
    mine.achievements = [{ text: 'Анкета первого цикла', self_rating: 'A' }]
    routeMock.query = { cycle_id: '3' }
    const w = await mountView()
    expect(w.text()).toContain('Отправлена · ждёт решения руководителя')

    routeMock.query = { cycle_id: '7' }
    await flushPromises()
    await new Promise((r) => setTimeout(r, 10))
    expect(mySelf).toHaveBeenCalledWith(7)
    expect(w.text()).not.toContain('Отправлена · ждёт решения руководителя')
    expect((w.find('textarea').element as HTMLTextAreaElement).value).toBe('Анкета другого цикла')

    // тот же цикл в адресе — перечитки нет
    vi.clearAllMocks()
    routeMock.query = { cycle_id: '7' }
    await flushPromises()
    expect(mySelf).not.toHaveBeenCalled()
    w.unmount()
  })
})

describe('MyReviewView: анкета без пиров не уходит (ночь-4)', () => {
  it('can_submit=false — «Отправить» неактивна, причины сервера списком, ссылка открывает диалог пиров', async () => {
    mine.status = 'draft'
    mine.achievements = [{ text: 'Достижение 1', self_rating: null }]
    mine.can_submit = false
    mine.submit_blockers = ['Выбрано 1 из 3 обязательных пиров']
    const w = await mountView()
    // кнопка видна, но отправить нельзя — решает сервер, клиент не подменяет
    const send = w.find('[data-testid="my-review-submit"]')
    expect(send.exists()).toBe(true)
    expect(send.attributes('disabled')).toBeDefined()
    // причины — словами сервера (К5), над кнопкой
    const blockers = w.find('[data-testid="my-review-blockers"]')
    expect(blockers.text()).toContain('Отправить нельзя:')
    expect(blockers.text()).toContain('Выбрано 1 из 3 обязательных пиров')
    // ссылка «Выбрать пиров» открывает диалог пиров
    await w.find('[data-testid="my-review-choose-peers"]').trigger('click')
    expect(w.findComponent({ name: 'PeerEditDialog' }).exists()
      || w.find('peer-edit-dialog-stub').exists()).toBe(true)
    w.unmount()
  })

  it('«Изменить» в блоке пиров открывает диалог (черновик), у отправленной действия нет, но пиры видны', async () => {
    mine.status = 'submitted'
    mine.achievements = [{ text: 'Достижение 1', self_rating: 'A' }]
    mine.peers = [{ id: 5, name: 'Пир Обязательный', locked: true },
                  { id: 6, name: 'Пир Дополнительный', locked: false }]
    const w = await mountView()
    // долг 6: итоговый набор виден и у отправленной анкеты
    const chips = w.find('[data-testid="my-review-peers"]')
    expect(chips.text()).toContain('Пир Обязательный')
    expect(chips.text()).toContain('Пир Дополнительный')
    // замок у поставленного руководителем
    expect(chips.findAll('.pi-lock').length).toBe(1)
    // у отправленной «Изменить» нет (только черновик правит)
    expect(w.find('[data-testid="my-review-edit-peers"]').exists()).toBe(false)
    w.unmount()
  })

  it('у черновика «Изменить» открывает диалог пиров', async () => {
    mine.status = 'draft'
    mine.achievements = [{ text: 'Достижение 1', self_rating: null }]
    mine.peers = [{ id: 5, name: 'Пир Обязательный', locked: true }]
    const w = await mountView()
    expect(w.find('[data-testid="my-review-edit-peers"]').exists()).toBe(true)
    await w.find('[data-testid="my-review-edit-peers"]').trigger('click')
    expect(w.find('peer-edit-dialog-stub').exists()).toBe(true)
    w.unmount()
  })
})

describe('MyReviewView: заглушка до старта сбора (К5, ночь-4)', () => {
  it('closed_reason не пуст — формы нет, названо, что происходит и когда появится анкета', async () => {
    mine.status = 'empty'
    mine.closed_reason = 'Цикл на подготовке: сбор ачивок ещё не начат, руководитель готовит состав.'
    const w = await mountView()
    const stub = w.find('[data-testid="my-review-closed"]')
    expect(stub.exists()).toBe(true)
    // причина закрытия — словами сервера
    expect(stub.text()).toContain('Цикл на подготовке: сбор ачивок ещё не начат')
    // что появится и когда
    expect(stub.text()).toContain('Анкета появится здесь')
    // формы нет: ни редактора, ни действий, ни блока пиров
    expect(w.find('textarea').exists()).toBe(false)
    expect(w.find('[data-testid="my-review-blockers"]').exists()).toBe(false)
    expect(w.text()).not.toContain('3. Действия')
    w.unmount()
  })

  it('есть право управления циклами — ссылка на карточку цикла; у сотрудника ссылки нет (Ф2)', async () => {
    mine.status = 'empty'
    mine.closed_reason = 'сбор не начат'
    // без права: запроса запусков нет и ссылки нет
    let w = await mountView()
    expect(w.find('[data-testid="my-review-cycle-link"]').exists()).toBe(false)
    expect(launchList).not.toHaveBeenCalled()
    w.unmount()

    const auth = useAuth()
    auth.me = { ...auth.me!, permissions: ['ROLE_C_CYCLE'] } as never
    launchList.mockResolvedValue({ items: [{ id: 9, cycle_id: 3, status: 'active' } as never],
      counts: { open: 1, closed: 0 } })
    w = await mountView()
    const link = w.find('[data-testid="my-review-cycle-link"]')
    expect(link.exists()).toBe(true)
    // ведёт в карточку запуска ЭТОГО цикла (запуск найден по cycle_id)
    expect(w.findComponent(RouterLinkStub).props('to')).toBe('/admin/cycle-launch/9')
    w.unmount()
  })

  it('срок стадии сбора из данных цикла — в заглушке с расшифровкой', async () => {
    mine.status = 'empty'
    mine.closed_reason = 'сбор не начат'
    vi.mocked((await import('../src/api/endpoints')).reviewsApi.cycles)
      .mockResolvedValue([{ id: 3, name: 'Цикл 2026', stage: 'preparation',
        stage_deadlines: { 'self-review': '2027-01-19' } }] as never)
    const w = await mountView()
    expect(w.find('[data-testid="my-review-closed"]').text()).toContain('19.01.2027')
    w.unmount()
  })
})
