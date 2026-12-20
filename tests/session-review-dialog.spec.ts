import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import Select from 'primevue/select'

// окно «Разбор сессии» после отказа заказчика 16.12: результат — радиокнопки без
// предвыбора и без автопереключения; правка оценки — через окно с типовой причиной
// (вид + пояснение для «смены решения»/«другого»); закрытие — через подтверждение
// с воздействием словами. Мокается только API-слой и useAppConfirm: правки
// проверяются по уходящим запросам.

const { toastAdd, adminSessionsMock, competenciesMock, reviewsMock, confirmMock } = vi.hoisted(() => {
  const toastAdd = vi.fn()
  // отметки — фабрика, а не общий объект: правки теста мутируют ответ, порядок
  // тестов перемешан (openspec: tests-isolation-parallel)
  const marksPayload = () => ({
    session_id: 21, status: 'completed',
    items: [
      { item_id: 1, item: 'Пишет код', type_code: 'hard',
        self: { level: 'Основной 1', comment: '', system: true },
        manager: { level: 'Основной 2', comment: '', system: false } },
      { item_id: 2, item: 'Тестирует', type_code: 'hard',
        self: { level: 'Основной 1', comment: '', system: false,
                corrected: { by: 'admin@itgri.ru', at: '2026-12-16T10:00:00+00:00',
                             from: 'Основной 3', kind: 'other', reason: 'прошлый разбор' } },
        manager: null },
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
  const confirmMock = { ask: vi.fn() }
  return { toastAdd, adminSessionsMock, competenciesMock, reviewsMock, confirmMock }
})

vi.mock('../src/api/endpoints', () => ({
  adminSessionsApi: adminSessionsMock,
  competenciesApi: competenciesMock,
  reviewsApi: reviewsMock,
}))
vi.mock('../src/composables/useAppConfirm', () => ({ useAppConfirm: () => confirmMock }))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import RadioButton from 'primevue/radiobutton'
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
/** Select оценки в ячейке: первый — самооценка, второй — руководитель;
 *  фильтровый Select таблицы (session-review-type-filter) не считается */
const markSelect = (w: ReturnType<typeof mount>, i: number) =>
  w.findAllComponents(Select)
    .filter((c) => c.attributes('data-testid') !== 'session-review-type-filter')[i]!
/** радиокнопка результата по значению */
const radio = (w: ReturnType<typeof mount>, value: string) =>
  w.findAllComponents(RadioButton).find((c) => c.props('value') === value)!
const editDialog = (w: ReturnType<typeof mount>) => w.find('[data-testid="review-edit-dialog"]')

describe('модалка «Разбор сессии»', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    confirmMock.ask.mockResolvedValue('ok')
  })

  it('загрузка: отметки и варианты уровней; системная помечена; результат не предвыбран', async () => {
    const w = await openDialog({ subtitle: 'завершена · hard v2' })
    expect(adminSessionsMock.marks).toHaveBeenCalledWith(21)
    expect(reviewsMock.publicSettings).toHaveBeenCalled()
    expect(w.find('[data-testid="review-sys-self-1"]').exists()).toBe(true)
    // результат не предвыбран: обе радиокнопки не отмечены, закрывать нельзя
    expect(radio(w, 'confirmed').props('modelValue')).toBeNull()
    expect(radio(w, 'corrected').props('modelValue')).toBeNull()
    expect(closeBtn(w).attributes('disabled')).toBeDefined()
    // пометка прошлой корректировки из бека — в строке, по виду причины
    expect(w.find('[data-testid="review-note-self-2"]').text())
      .toContain('исправлено · другое: прошлый разбор')
  })

  it('сводка — над таблицей, с числами пунктов/системных/исправлений', async () => {
    const w = await openDialog()
    const summary = w.find('[data-testid="review-summary"]')
    expect(summary.text()).toBe('Пунктов: 2 · системных оценок: 1 · исправлено: 0 · осталось системных: 1')
    // сводка стоит раньше таблицы в DOM — «решение и счёт видны первыми»
    const table = w.find('[data-testid="session-review-marks"]')
    expect(summary.element.compareDocumentPosition(table.element) &
      Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  // заказчик 16.12: строки «подкатом» под внутренней прокруткой не замечали — пагинатор
  // показывается всегда, строк на страницу — по высоте экрана (jsdom: 768px → 5); выбор
  // «строк на страницу» скрыт: больше строк вернёт скрытую прокрутку
  it('таблица — страницами: пагинатор всегда, строк на страницу — по высоте экрана, без выбора размера', async () => {
    const w = await openDialog()
    const table = w.findComponent({ name: 'DataTable' })
    expect(w.find('[data-testid="session-review-marks"] .p-paginator').exists()).toBe(true)
    expect(table.props('paginator')).toBe(true)
    expect(table.props('rows')).toBe(5)
    expect(w.find('[data-testid="session-review-marks"] .p-paginator .p-select').exists()).toBe(false)
    // окно уменьшили — строк на страницу меньше, пагинатор остаётся на виду
    Object.defineProperty(window, 'innerHeight', { value: 720, configurable: true })
    window.dispatchEvent(new Event('resize'))
    await settle()
    expect(table.props('rows')).toBe(4)
    Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true })
  })

  it('правка ячейки открывает окно с фактами и предупреждением самооценки; вид не предвыбран, без него кнопка недоступна; Отмена возвращает значение', async () => {
    const w = await openDialog()
    markSelect(w, 0).vm.$emit('update:modelValue', 'Основной 2')
    await settle()
    expect(editDialog(w).isVisible()).toBe(true)
    expect(w.find('[data-testid="review-edit-facts"]').text())
      .toContain('ПунктПишет кодСторонаСамооценкаБылоОсновной 1СтанетОсновной 2')
    expect(w.find('[data-testid="review-edit-self-warn"]').text())
      .toContain('правит только администратор')
    // ни один вид причины не предвыбран, «Исправить» недоступна, createMark не уходит
    for (const kind of ['error', 'skipped', 'decision', 'other']) {
      expect(radio(w, kind).props('modelValue')).toBeNull()
    }
    expect(w.find('[data-testid="review-edit-ok"]').attributes('disabled')).toBeDefined()
    expect(competenciesMock.createMark).not.toHaveBeenCalled()

    // отмена: окно закрыто, createMark не ушёл, селект показывает прежнее значение
    await w.find('[data-testid="review-edit-cancel"]').trigger('click')
    await settle()
    expect(editDialog(w).exists()).toBe(false)
    expect(competenciesMock.createMark).not.toHaveBeenCalled()
    expect(markSelect(w, 0).text()).toContain('Основной 1')
    expect(markSelect(w, 0).text()).not.toContain('Основной 2')
  })

  // заказчик 16.12: причина правки — типовой вид; «смена решения» и «другое» —
  // с пояснением, «ошибка» и «забыл проставить» — вида достаточно
  it.each([
    ['error', 'Ошибка в оценке', false, 'исправлено · ошибка в оценке'],
    ['skipped', 'Забыл проставить', false, 'исправлено · забыл проставить'],
    ['decision', 'Смена решения', true, 'исправлено · смена решения: решение пересмотрено'],
    ['other', 'Другое', true, 'исправлено · другое: разобрались вручную'],
  ] as const)('вид «%s»: точное тело запроса и пометка в строке', async (kind, _label, withText, note) => {
    const w = await openDialog()
    markSelect(w, 0).vm.$emit('update:modelValue', 'Основной 2')
    await settle()
    await w.find(`#review-kind-${kind}`).setValue()
    await settle()
    // пояснение появляется только у видов с текстом
    expect(w.find('[data-testid="review-edit-reason"]').exists()).toBe(withText)
    if (withText) {
      await w.find('[data-testid="review-edit-reason"]').setValue(kind === 'decision'
        ? '  решение пересмотрено  ' : 'разобрались вручную')
    }
    expect(w.find('[data-testid="review-edit-ok"]').attributes('disabled')).toBeUndefined()
    await w.find('[data-testid="review-edit-ok"]').trigger('click')
    await settle()
    expect(competenciesMock.createMark).toHaveBeenCalledWith({
      employee_id: 5, item_id: 1, level: 'Основной 2', session_id: 21,
      assessor_kind: 'self', correction_kind: kind,
      correction_reason: withText
        ? (kind === 'decision' ? 'решение пересмотрено' : 'разобрались вручную')
        : undefined })
    expect(editDialog(w).exists()).toBe(false)
    expect(w.find('[data-testid="review-note-self-1"]').text()).toContain(note)
  })

  it('«Смена решения» без пояснения кнопку не включает; «Ошибка в оценке» уходит без текста, ячейка и счётчик обновлены', async () => {
    const w = await openDialog()
    markSelect(w, 0).vm.$emit('update:modelValue', 'Основной 2')
    await settle()
    await w.find('#review-kind-decision').setValue()
    await settle()
    expect(w.find('[data-testid="review-edit-reason"]').exists()).toBe(true)
    expect(w.find('[data-testid="review-edit-ok"]').attributes('disabled')).toBeDefined()
    expect(competenciesMock.createMark).not.toHaveBeenCalled()

    // переключение на «ошибку» прячет пояснение и разрешает отправку
    await w.find('#review-kind-error').setValue()
    await settle()
    expect(w.find('[data-testid="review-edit-reason"]').exists()).toBe(false)
    await w.find('[data-testid="review-edit-ok"]').trigger('click')
    await settle()
    expect(competenciesMock.createMark).toHaveBeenCalledWith({
      employee_id: 5, item_id: 1, level: 'Основной 2', session_id: 21,
      assessor_kind: 'self', correction_kind: 'error', correction_reason: undefined })
    expect(editDialog(w).exists()).toBe(false)
    // системный тег ушёл, счётчик в сводке и пометка по виду показаны — с прежним уровнем
    expect(w.find('[data-testid="review-sys-self-1"]').exists()).toBe(false)
    expect(w.find('[data-testid="review-summary"]').text()).toContain('исправлено: 1')
    expect(w.find('[data-testid="review-note-self-1"]').text())
      .toContain('исправлено · ошибка в оценке · было «Основной 1»')
    // автопереключения нет: выбор остаётся за администратором
    expect(radio(w, 'corrected').props('modelValue')).toBeNull()

    // правка пустой ячейки manager-стороны (селект №3) — тоже через вид причины
    markSelect(w, 3).vm.$emit('update:modelValue', 'Основной 2')
    await settle()
    expect(w.find('[data-testid="review-edit-self-warn"]').exists()).toBe(false)
    await w.find('#review-kind-skipped').setValue()
    await w.find('[data-testid="review-edit-ok"]').trigger('click')
    await settle()
    expect(competenciesMock.createMark).toHaveBeenLastCalledWith({
      employee_id: 5, item_id: 2, level: 'Основной 2', session_id: 21,
      assessor_kind: 'manager', correction_kind: 'skipped', correction_reason: undefined })
  })

  it('неудача правки: окно остаётся открытым, прежнее значение в ячейке, счётчик не растёт', async () => {
    competenciesMock.createMark.mockRejectedValueOnce(new Error('boom'))
    const w = await openDialog()
    markSelect(w, 0).vm.$emit('update:modelValue', 'Основной 2')
    await settle()
    await w.find('#review-kind-error').setValue()
    await w.find('[data-testid="review-edit-ok"]').trigger('click')
    await settle()
    expect(competenciesMock.createMark).toHaveBeenCalledTimes(1)
    expect(editDialog(w).isVisible()).toBe(true)
    expect(markSelect(w, 0).text()).toContain('Основной 1')
    expect(w.find('[data-testid="review-summary"]').text()).toContain('исправлено: 0')
  })

  it('исправления есть + выбрано «Подтверждено»: закрыть нельзя, объяснение рядом', async () => {
    const w = await openDialog()
    markSelect(w, 0).vm.$emit('update:modelValue', 'Основной 2')
    await settle()
    await w.find('#review-kind-error').setValue()
    await w.find('[data-testid="review-edit-ok"]').trigger('click')
    await settle()
    await w.find('#review-res-confirmed').setValue()
    await settle()
    expect(radio(w, 'confirmed').props('modelValue')).toBe('confirmed')
    expect(w.find('[data-testid="review-resolution-conflict"]').text())
      .toContain('Есть исправления — выберите «Скорректировано»')
    expect(closeBtn(w).attributes('disabled')).toBeDefined()

    // «Скорректировано» снимает конфликт, но без комментария закрывать ещё нельзя
    await w.find('#review-res-corrected').setValue()
    await settle()
    expect(w.find('[data-testid="review-resolution-conflict"]').exists()).toBe(false)
    expect(closeBtn(w).attributes('disabled')).toBeDefined()
    await w.find('[data-testid="review-comment"]').setValue('  поправили по итогам  ')
    expect(closeBtn(w).attributes('disabled')).toBeUndefined()
  })

  it('«Закрыть разбор»: подтверждение с воздействием словами, затем reviewed с телом и emit', async () => {
    const w = await openDialog()
    markSelect(w, 0).vm.$emit('update:modelValue', 'Основной 2')
    await settle()
    await w.find('#review-kind-error').setValue()
    await w.find('[data-testid="review-edit-ok"]').trigger('click')
    await settle()
    await w.find('#review-res-corrected').setValue()
    await w.find('[data-testid="review-comment"]').setValue('поправили по итогам')
    await closeBtn(w).trigger('click')
    await settle()
    // подтверждение называет цену: было/исправлено/останется и результат
    expect(confirmMock.ask).toHaveBeenCalledWith(expect.objectContaining({
      header: 'Закрыть разбор?',
      okLabel: 'Закрыть разбор',
      danger: false,
    }))
    expect(confirmMock.ask.mock.calls[0][0].message).toContain('Системных оценок было: 1')
    expect(confirmMock.ask.mock.calls[0][0].message).toContain('исправлено: 1')
    expect(confirmMock.ask.mock.calls[0][0].message).toContain('останутся системными: 0')
    expect(adminSessionsMock.reviewed).toHaveBeenCalledWith(
      { ids: [21], resolution: 'corrected', comment: 'поправили по итогам' })
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      severity: 'success',
      summary: 'Разбор закрыт: скорректировано (исправлено отметок: 1)' }))
    expect(w.emitted('reviewed')).toBeTruthy()
  })

  it('отмена в подтверждении: reviewed не уходит, окно разбора остаётся', async () => {
    confirmMock.ask.mockResolvedValueOnce(null)
    const w = await openDialog()
    await w.find('#review-res-confirmed').setValue()
    await closeBtn(w).trigger('click')
    await settle()
    expect(adminSessionsMock.reviewed).not.toHaveBeenCalled()
    expect(w.emitted('reviewed')).toBeFalsy()
    expect(w.find('[data-testid="session-review-dialog"]').exists()).toBe(true)
  })

  it('подтверждено с оставшимися системными: предупреждение выделено (danger)', async () => {
    const w = await openDialog()
    await w.find('#review-res-confirmed').setValue()
    await closeBtn(w).trigger('click')
    await settle()
    expect(adminSessionsMock.reviewed).toHaveBeenCalledWith(
      { ids: [21], resolution: 'confirmed', comment: undefined })
    expect(confirmMock.ask.mock.calls[0][0].danger).toBe(true)
    expect(confirmMock.ask.mock.calls[0][0].message).toContain('без ручной проверки')
  })

  it('отметки не загрузились: состояние ошибки вместо пустой таблицы', async () => {
    adminSessionsMock.marks.mockRejectedValueOnce(new Error('boom'))
    const w = await openDialog()
    expect(w.find('[data-testid="review-error"]').text()).toContain('не загрузились')
    expect(w.find('[data-testid="session-review-marks"]').exists()).toBe(false)
  })

  it('повторное открытие: исправления, результат и комментарий прошлого открытия сброшены', async () => {
    const w = await openDialog()
    markSelect(w, 0).vm.$emit('update:modelValue', 'Основной 2')
    await settle()
    await w.find('#review-kind-error').setValue()
    await w.find('[data-testid="review-edit-ok"]').trigger('click')
    await settle()
    await w.find('#review-res-corrected').setValue()
    await w.find('[data-testid="review-comment"]').setValue('первый разбор')
    await w.setProps({ visible: false })
    await w.setProps({ visible: true })
    await settle()
    expect(w.find('[data-testid="review-summary"]').text()).toContain('исправлено: 0')
    expect(radio(w, 'corrected').props('modelValue')).toBeNull()
    expect((w.find('[data-testid="review-comment"]').element as HTMLTextAreaElement).value)
      .toBe('')
    expect(closeBtn(w).attributes('disabled')).toBeDefined()
  })
})
