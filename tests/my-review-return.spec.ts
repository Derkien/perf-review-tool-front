import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'

// «Моё ревью» после возврата (change self-review-acceptance): возвращённая анкета —
// баннер с комментарием руководителя и «Отправить снова»; отправлена/принята — только
// чтение. Мокается только API-слой; действия проверяются «клик → уходящий запрос».
const { mine, otherMine, mySelf, saveSelf, savePeers, toastAdd, routeMock } = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  return {
    /** ответ GET /reviews/self/mine — мутабельный, тесты подставляют свой статус */
    mine: { status: 'empty', achievements: [] as { text: string; self_rating?: string | null }[],
            return_comment: null as string | null, returned_at: null as string | null },
    /** анкета другого цикла (id 7) — для смены цикла по адресу */
    otherMine: { status: 'draft', achievements: [{ text: 'Анкета другого цикла', self_rating: 'B' }],
                 return_comment: null as string | null, returned_at: null as string | null },
    mySelf: vi.fn(async (id: number) => (id === 7 ? otherMine : mine)),
    saveSelf: vi.fn(async (body: { submit: boolean }) =>
      ({ id: 11, status: body.submit ? 'submitted' : 'draft' })),
    savePeers: vi.fn(async () => ({ ok: true })),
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
    savePeers,
    peerCandidates: vi.fn(async () => ({ mandatory: [], others: [] })),
  },
}))
vi.mock('vue-router', () => ({ useRoute: () => routeMock }))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import MyReviewView from '../src/views/MyReviewView.vue'

/** возвращённая анкета: черновик с комментарием возврата руководителя */
function returnedMine() {
  mine.status = 'draft'
  mine.achievements = [{ text: 'Достижение 1', self_rating: 'A' }]
  mine.return_comment = 'Добавьте измеримый результат'
  mine.returned_at = '2026-12-20T18:30:00+00:00'
}

async function mountView() {
  const w = mount(MyReviewView, { global: { stubs: { teleport: true } } })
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
    // та же отправка, что и «Отправить»: submit: true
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
    const send = w.findAll('button').find((b) => b.text() === 'Отправить')!
    expect(send.exists()).toBe(true)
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
