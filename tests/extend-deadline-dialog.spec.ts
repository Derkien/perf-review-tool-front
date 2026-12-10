import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import DatePicker from 'primevue/datepicker'
import { ApiError } from '../src/api/errors'
import { localIsoDate } from '../src/domain/date'

// change assessment-session-deadline-extension: общая модалка продления дедлайна.
// Мокается только API-слой: действия проверяются по уходящим запросам с точным
// аргументами; дата задаётся моделью DatePicker (ввод + Enter — путь e2e).

function tomorrow(): Date {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return d
}
const { toastAdd, adminSessionsMock } = vi.hoisted(() => {
  const toastAdd = vi.fn()
  const adminSessionsMock = {
    deadlinePreview: vi.fn(async () => ({
      extendable: { count: 2, names: ['Дзюба В.В.', 'Бэкендов Б.Б.'] },
      skipped_closed: 1, skipped_later: 0, employees: 2,
    })),
    extendDeadline: vi.fn(async () => ({ extended: [21, 22],
      skipped: [{ id: 23, reason: 'сессия уже закрыта' }] })),
  }
  return { toastAdd, adminSessionsMock }
})

vi.mock('../src/api/endpoints', () => ({ adminSessionsApi: adminSessionsMock }))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import ExtendDeadlineDialog from '../src/components/ExtendDeadlineDialog.vue'

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

/** локальная полночь 15.06.2030 — уходит в запросы как «2030-06-15» в любом поясе */
function pickDate(w: ReturnType<typeof mount>, d = new Date(2030, 5, 15)) {
  const picker = w.findComponent(DatePicker)
  expect(picker.exists()).toBe(true)
  picker.vm.$emit('update:modelValue', d)
}

function mountDialog(props: Record<string, unknown> = {}) {
  return mount(ExtendDeadlineDialog, {
    props: { selection: { ids: [21] }, ...props },
    global: { stubs: { teleport: true } },
  })
}

const confirm = (w: ReturnType<typeof mount>) => w.find('[data-testid="extend-deadline-confirm"]')

describe('модалка продления дедлайна', () => {
  // reset, а не clear: упавший тест не должен оставлять следующему свою заготовку «once»
  beforeEach(() => vi.resetAllMocks())

  it('до выбора даты — подсказка, превью не запрашивается', async () => {
    const w = mountDialog({ currentDeadline: '2026-12-23' })
    await w.setProps({ visible: true })
    await settle()
    expect(w.find('[data-testid="extend-deadline-preview"]').text())
      .toContain('Выберите дату — покажем, сколько сессий продлится')
    expect(adminSessionsMock.deadlinePreview).not.toHaveBeenCalled()
  })

  it('дата выбрана: превью уходит с точным телом; пока грузится — лоадер', async () => {
    let release!: () => void
    adminSessionsMock.deadlinePreview.mockImplementationOnce(
      () => new Promise((r) => { release = () => r({
        extendable: { count: 1, names: ['Дзюба В.В.'] },
        skipped_closed: 0, skipped_later: 0, employees: 1 }) }))
    const w = mountDialog({ currentDeadline: '2026-12-23' })
    await w.setProps({ visible: true })
    await settle()
    pickDate(w)
    await settle()
    expect(adminSessionsMock.deadlinePreview).toHaveBeenCalledWith(
      { ids: [21] }, '2030-06-15')
    expect(w.find('[data-testid="extend-deadline-loading"]').exists()).toBe(true)
    release()
    await settle()
    expect(w.find('[data-testid="extend-deadline-loading"]').exists()).toBe(false)
    const preview = w.find('[data-testid="extend-deadline-preview"]')
    expect(preview.text()).toContain('Продлится: 1 сессия · 1 сотрудник')
    expect(preview.text()).toContain('Дзюба В.В.')
  })

  it.each([
    [2, 'сессии', 'сотрудника'],
    [5, 'сессий', 'сотрудников'],
    [21, 'сессия', 'сотрудник'],
    [12, 'сессий', 'сотрудников'],
  ] as const)('превью на %i: склонение по числу', async (count, sessions, employees) => {
    adminSessionsMock.deadlinePreview.mockResolvedValueOnce({
      extendable: { count, names: [] },
      skipped_closed: 0, skipped_later: 0, employees: count,
    })
    const w = mountDialog()
    await w.setProps({ visible: true })
    await settle()
    pickDate(w)
    await settle()
    expect(w.find('[data-testid="extend-deadline-preview"]').text())
      .toContain(`Продлится: ${count} ${sessions} · ${count} ${employees}`)
  })

  it('пропущенные называются по причинам, нулевые — не показываются', async () => {
    const w = mountDialog()
    await w.setProps({ visible: true })
    await settle()
    pickDate(w)
    await settle()
    expect(w.find('[data-testid="extend-deadline-preview"]').text())
      .toContain('Пропущено: уже закрыта или отменена — 1')

    adminSessionsMock.deadlinePreview.mockResolvedValueOnce({
      extendable: { count: 1, names: ['А'] },
      skipped_closed: 0, skipped_later: 3, employees: 1,
    })
    pickDate(w, new Date(2030, 5, 20))
    await settle()
    expect(w.find('[data-testid="extend-deadline-preview"]').text())
      .toContain('Пропущено: дедлайн уже позже — 3')
    expect(w.find('[data-testid="extend-deadline-preview"]').text()).not.toContain('уже закрыта')

    adminSessionsMock.deadlinePreview.mockResolvedValueOnce({
      extendable: { count: 1, names: ['А'] },
      skipped_closed: 0, skipped_later: 0, employees: 1,
    })
    pickDate(w, new Date(2030, 5, 25))
    await settle()
    expect(w.find('[data-testid="extend-deadline-preview"]').text()).not.toContain('Пропущено')
  })

  it('одиночное продление: строка «Дедлайн: старый → новый»; масса — «Всем выбранным»', async () => {
    const w = mountDialog({ currentDeadline: '2026-12-23' })
    await w.setProps({ visible: true })
    await settle()
    pickDate(w)
    await settle()
    expect(w.find('[data-testid="extend-deadline-range"]').text())
      .toBe('Дедлайн: 2026-12-23 → 2030-06-15')
    expect(w.text()).not.toContain('Всем выбранным')

    const w2 = mountDialog({ selection: { filter: { status: 'open' } } })
    await w2.setProps({ visible: true })
    await settle()
    pickDate(w2)
    await settle()
    expect(w2.find('[data-testid="extend-deadline-range"]').exists()).toBe(false)
    expect(w2.text()).toContain('Всем выбранным — до 2030-06-15; '
      + 'сессии с более поздним дедлайном пропускаются')
  })

  it.each([
    ['2027-01-09', '2027-01-10'],
    ['2026-12-31', '2027-01-01'],
    // просроченная: назад не откатываем, нижняя граница остаётся «завтра»
    ['2026-10-01', ''],
  ])('одиночное продление, дедлайн %s: календарь предлагает только даты после него', async (current, min) => {
    // баг приёмки 10.12: календарь предлагал даты раньше дедлайна, сервер отвечал
    // «продлевать нечего», модалка показывала тост-ошибку и «2030 → 2026»
    const w = mountDialog({ currentDeadline: current })
    await w.setProps({ visible: true })
    await settle()
    const minDate = w.findComponent(DatePicker).props('minDate')!
    expect(localIsoDate(minDate)).toBe(min || localIsoDate(tomorrow()))
    // прежний дедлайн виден до выбора даты — иначе неясно, почему ранние даты недоступны
    expect(w.find('[data-testid="extend-deadline-range"]').text()).toBe(`Дедлайн: ${current}`)
  })

  it('масса: минимальная дата — завтра; превью с нулём — инлайн «Продлевать нечего», без ошибки', async () => {
    adminSessionsMock.deadlinePreview.mockResolvedValueOnce({
      extendable: { count: 0, names: [] }, skipped_closed: 1, skipped_later: 2, employees: 0 })
    const w = mountDialog()
    await w.setProps({ visible: true })
    await settle()
    expect(localIsoDate(w.findComponent(DatePicker).props('minDate')!)).toBe(localIsoDate(tomorrow()))
    expect(w.find('[data-testid="extend-deadline-range"]').exists()).toBe(false)
    pickDate(w)
    await settle()
    const preview = w.find('[data-testid="extend-deadline-preview"]')
    expect(preview.text())
      .toContain('Продлевать нечего: все сессии выборки закрыты, отменены или их дедлайн уже позже')
    expect(w.find('[data-testid="extend-deadline-error"]').exists()).toBe(false)
    await w.find('[data-testid="extend-deadline-reason"]').setValue('причина есть')
    expect(confirm(w).attributes('disabled')).toBeDefined()
  })

  it.each([
    ['сетевая ошибка', () => new Error('boom')],
    // реальная форма ошибки из raise(): status в теле ответа нет — он всегда undefined
    ['ApiError без статуса', () => new ApiError('продлевать нечего', { url: '/preview' })],
  ])('превью не посчиталось (%s): явное состояние ошибки, действие недоступно', async (_, make) => {
    adminSessionsMock.deadlinePreview.mockRejectedValueOnce(make())
    const w = mountDialog()
    await w.setProps({ visible: true })
    await settle()
    pickDate(w)
    await settle()
    expect(w.find('[data-testid="extend-deadline-error"]').text()).toContain('не посчитался')
    expect(confirm(w).attributes('disabled')).toBeDefined()
  })

  it('действие недоступно без даты и без причины; успех: запрос с точным телом, тост, закрытие, emit extended', async () => {
    const w = mountDialog({ selection: { filter: { status: 'open' } } })
    await w.setProps({ visible: true })
    await settle()
    await w.find('[data-testid="extend-deadline-reason"]').setValue('отпуск оценивающего  ')
    expect(confirm(w).attributes('disabled')).toBeDefined()

    pickDate(w)
    await settle()
    expect(confirm(w).attributes('disabled')).toBeUndefined()
    await confirm(w).trigger('click')
    await settle()
    // причина уходит после trim (1–500 — правило бэка)
    expect(adminSessionsMock.extendDeadline).toHaveBeenCalledWith(
      { filter: { status: 'open' } }, '2030-06-15', 'отпуск оценивающего')
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      severity: 'success', summary: 'Продлено: 2 · пропущено: 1' }))
    expect(w.emitted('extended')).toBeTruthy()
    expect(w.find('[data-testid="extend-deadline-dialog"]').exists()).toBe(false)
  })

  it('повторное открытие: причина и превью прошлого открытия сброшены', async () => {
    const w = mountDialog({ currentDeadline: '2026-12-23' })
    await w.setProps({ visible: true })
    await settle()
    pickDate(w)
    await settle()
    await w.find('[data-testid="extend-deadline-reason"]').setValue('первая причина')
    await w.setProps({ visible: false })
    await w.setProps({ visible: true })
    await settle()
    expect((w.find('[data-testid="extend-deadline-reason"]').element as HTMLTextAreaElement).value)
      .toBe('')
    expect(w.find('[data-testid="extend-deadline-preview"]').text())
      .toContain('Выберите дату')
    expect(confirm(w).attributes('disabled')).toBeDefined()
  })

  it('ошибка действия: тост не дублируется, окно открыто', async () => {
    adminSessionsMock.extendDeadline.mockRejectedValueOnce(new Error('boom'))
    const w = mountDialog({ currentDeadline: '2026-12-23' })
    await w.setProps({ visible: true })
    await settle()
    pickDate(w)
    await settle()
    await w.find('[data-testid="extend-deadline-reason"]').setValue('причина')
    await confirm(w).trigger('click')
    await settle()
    expect(toastAdd).not.toHaveBeenCalled()
    expect(w.emitted('extended')).toBeFalsy()
    expect(w.find('[data-testid="extend-deadline-dialog"]').exists()).toBe(true)
  })
})
