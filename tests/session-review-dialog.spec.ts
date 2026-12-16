import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'

// change assessment-review-correction: модалка разбора сессии — правка
// отметок закрытой сессии (createMark на каждую смену) и закрытие разбора
// с результатом. Мокается только API-слой: правки проверяются по уходящим
// запросам с точными аргументами.

const { toastAdd, adminSessionsMock, competenciesMock, reviewsMock } = vi.hoisted(() => {
  const toastAdd = vi.fn()
  // отметки — фабрика, а не общий объект: правки теста мутируют ответ, порядок
  // тестов перемешан (openspec: tests-isolation-parallel)
  const marksPayload = () => ({
    session_id: 21, status: 'completed',
    items: [
      { item_id: 1, item: 'Пишет код', type_code: 'hard',
        self: { level: 'Основной 1', comment: '', system: true },
        manager: { level: 'Основной 2', comment: '', system: false } },
      { item_id: 2, item: 'Тестирует', type_code: 'hard', self: null, manager: null },
    ],
  })
  const adminSessionsMock = {
    marks: vi.fn(async () => marksPayload()),
    reviewed: vi.fn(async () => ({ reviewed: [21], skipped: [] })),
  }
  const competenciesMock = { createMark: vi.fn(async () => ({ id: 5, updated: true })) }
  const reviewsMock = {
    publicSettings: vi.fn(async () => ({ grades: ['Основной 1', 'Основной 2'] })),
  }
  return { toastAdd, adminSessionsMock, competenciesMock, reviewsMock }
})

vi.mock('../src/api/endpoints', () => ({
  adminSessionsApi: adminSessionsMock,
  competenciesApi: competenciesMock,
  reviewsApi: reviewsMock,
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import SessionReviewDialog from '../src/components/SessionReviewDialog.vue'

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

function mountDialog(props: Record<string, unknown> = {}) {
  return mount(SessionReviewDialog, {
    props: { sessionId: 21, employeeId: 5, employeeName: 'Дзюба Владимир', ...props },
    global: { stubs: { teleport: true } },
  })
}

/** открыть диалог и дождаться загрузки отметок */
async function openDialog(props: Record<string, unknown> = {}) {
  const w = mountDialog(props)
  await w.setProps({ visible: true })
  await settle()
  return w
}

const closeBtn = (w: ReturnType<typeof mount>) => w.find('[data-testid="review-close"]')
/** Select оценки в ячейке: первый — самооценка, второй — руководитель */
const markSelect = (w: ReturnType<typeof mount>, i: number) =>
  w.findAllComponents(Select)[i]!

describe('модалка «Разбор сессии»', () => {
  beforeEach(() => vi.resetAllMocks())

  it('загрузка: отметки и варианты уровней; системная помечена «по норме грейда»; по умолчанию — подтверждено', async () => {
    const w = await openDialog({ subtitle: 'завершена · hard v2' })
    expect(adminSessionsMock.marks).toHaveBeenCalledWith(21)
    expect(reviewsMock.publicSettings).toHaveBeenCalled()
    expect(w.find('[data-testid="review-sys-self-1"]').exists()).toBe(true)
    expect(w.find('[data-testid="review-sys-manager-1"]').exists()).toBe(false)
    // результат разбора по умолчанию — «подтверждено», закрыть можно без комментария
    expect(w.findComponent(SelectButton).props('modelValue')).toBe('confirmed')
    expect(closeBtn(w).attributes('disabled')).toBeUndefined()
  })

  it('правка ячейки: createMark с точными аргументами; ячейка перечитана, счётчик, результат — «скорректировано»', async () => {
    const w = await openDialog()
    markSelect(w, 0).vm.$emit('update:modelValue', 'Основной 2')
    await settle()
    expect(competenciesMock.createMark).toHaveBeenCalledWith({
      employee_id: 5, item_id: 1, level: 'Основной 2',
      session_id: 21, assessor_kind: 'self' })
    // системный тег ушёл, счётчик исправлений показан, результат переключился
    expect(w.find('[data-testid="review-sys-self-1"]').exists()).toBe(false)
    expect(w.find('[data-testid="review-corrected-count"]').text())
      .toBe('Исправлено отметок: 1')
    expect(w.findComponent(SelectButton).props('modelValue')).toBe('corrected')
    // правка пустой ячейки создаёт отметку manager-стороны
    markSelect(w, 3).vm.$emit('update:modelValue', 'Основной 1')
    await settle()
    expect(competenciesMock.createMark).toHaveBeenLastCalledWith({
      employee_id: 5, item_id: 2, level: 'Основной 1',
      session_id: 21, assessor_kind: 'manager' })
    expect(w.find('[data-testid="review-corrected-count"]').text())
      .toBe('Исправлено отметок: 2')
  })

  it('неудача правки: прежнее значение в ячейке, счётчик не растёт', async () => {
    competenciesMock.createMark.mockRejectedValueOnce(new Error('boom'))
    const w = await openDialog()
    markSelect(w, 0).vm.$emit('update:modelValue', 'Основной 2')
    await settle()
    expect(competenciesMock.createMark).toHaveBeenCalledTimes(1)
    expect(w.find('[data-testid="review-corrected-count"]').exists()).toBe(false)
    expect(w.findComponent(SelectButton).props('modelValue')).toBe('confirmed')
  })

  it('скорректировано: комментарий обязателен; закрытие — reviewed с телом и emit', async () => {
    const w = await openDialog()
    markSelect(w, 0).vm.$emit('update:modelValue', 'Основной 2')
    await settle()
    // без комментария «Закрыть разбор» недоступна
    expect(closeBtn(w).attributes('disabled')).toBeDefined()
    await w.find('[data-testid="review-comment"]').setValue('  поправили по итогам  ')
    expect(closeBtn(w).attributes('disabled')).toBeUndefined()
    await closeBtn(w).trigger('click')
    await settle()
    expect(adminSessionsMock.reviewed).toHaveBeenCalledWith(
      { ids: [21], resolution: 'corrected', comment: 'поправили по итогам' })
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      severity: 'success',
      summary: 'Разбор закрыт: скорректировано (исправлено отметок: 1)' }))
    expect(w.emitted('reviewed')).toBeTruthy()
  })

  it('подтверждено без правок: комментарий необязателен, закрывается как подтверждённый', async () => {
    const w = await openDialog()
    await closeBtn(w).trigger('click')
    await settle()
    expect(adminSessionsMock.reviewed).toHaveBeenCalledWith(
      { ids: [21], resolution: 'confirmed', comment: undefined })
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      severity: 'success', summary: 'Разбор закрыт: подтверждено' }))
    expect(w.emitted('reviewed')).toBeTruthy()
  })

  it('отметки не загрузились: состояние ошибки вместо пустой таблицы', async () => {
    adminSessionsMock.marks.mockRejectedValueOnce(new Error('boom'))
    const w = await openDialog()
    expect(w.find('[data-testid="review-error"]').text()).toContain('не загрузились')
    expect(w.find('[data-testid="session-review-marks"]').exists()).toBe(false)
  })

  it('повторное открытие: счётчик, результат и комментарий прошлого открытия сброшены', async () => {
    const w = await openDialog()
    markSelect(w, 0).vm.$emit('update:modelValue', 'Основной 2')
    await settle()
    await w.find('[data-testid="review-comment"]').setValue('первый разбор')
    await w.setProps({ visible: false })
    await w.setProps({ visible: true })
    await settle()
    expect(w.find('[data-testid="review-corrected-count"]').exists()).toBe(false)
    expect(w.findComponent(SelectButton).props('modelValue')).toBe('confirmed')
    expect((w.find('[data-testid="review-comment"]').element as HTMLTextAreaElement).value)
      .toBe('')
  })
})
