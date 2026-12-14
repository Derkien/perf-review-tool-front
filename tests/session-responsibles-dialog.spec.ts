import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { ApiError } from '../src/api/errors'

// change assessment-session-responsibles: общая модалка ответственных сессии
// (карточка и реестр). Мокается только API-слой: действия — по уходящим запросам
// с точными телами; ошибки API — реальной формой (ApiError от raise()).
// Состав меняют только события реестра версии и кадров — в модалке нет ни
// «Кандидатов», ни действий над запасными (заказчик 14.12).

const { responsiblesMock, setResponsibleMock } = vi.hoisted(() => ({
  responsiblesMock: vi.fn(),
  setResponsibleMock: vi.fn(),
}))

vi.mock('../src/api/endpoints', () => ({
  adminSessionsApi: { responsibles: responsiblesMock, setResponsible: setResponsibleMock },
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import SessionResponsiblesDialog from '../src/components/SessionResponsiblesDialog.vue'

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

type Wrapper = ReturnType<typeof mount>

/** сторона soft: действующий Гриценко (способный), запасные — способный Смирнов,
 *  деактивированный Ковалёв и Логинов без права разметки */
function softSide(extra: Record<string, unknown> = {}) {
  return {
    type_code: 'soft', status: 'draft', at_risk: false,
    responsibles: [
      { employee_id: 7, full_name: 'Гриценко Ольга', is_active: true, can_assess: true },
      { employee_id: 12, full_name: 'Смирнов Сергей', is_active: true, can_assess: true },
      { employee_id: 8, full_name: 'Ковалёв Тимур', is_active: false, can_assess: false },
      { employee_id: 9, full_name: 'Логинов Пётр', is_active: true, can_assess: false },
    ],
    acting_employee_id: 7,
    ...extra,
  }
}
const twoSides = () => ({ sides: [softSide(), softSide({ type_code: 'hard', at_risk: true })] })

function mountDialog(props: Record<string, unknown> = {}) {
  return mount(SessionResponsiblesDialog, {
    props: { sessionId: 21, employeeName: 'Дзюба Владимир', editable: true, ...props },
    global: { stubs: { teleport: true } },
  })
}
async function open(w: Wrapper) {
  await w.setProps({ visible: true })
  await settle()
}
const q = (w: Wrapper, t: string) => w.find(`[data-testid="${t}"]`)

describe('модалка ответственных сессии', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    responsiblesMock.mockResolvedValue(twoSides())
    setResponsibleMock.mockResolvedValue({ side: softSide(), cancelled: [55], created: 77 })
  })

  it('первое открытие: запрос по сессии, пока грузится — лоадер, «Нет данных» нет', async () => {
    let release!: () => void
    responsiblesMock.mockImplementationOnce(
      () => new Promise((r) => { release = () => r(twoSides()) }))
    const w = mountDialog()
    await w.setProps({ visible: true })
    expect(responsiblesMock).toHaveBeenCalledWith(21)
    expect(q(w, 'responsibles-loading').exists()).toBe(true)
    expect(w.text()).not.toContain('Нет данных')
    release()
    await settle()
    expect(q(w, 'responsibles-loading').exists()).toBe(false)
    expect(q(w, 'responsible-side-soft').exists()).toBe(true)
  })

  it('состав: порядок с ролями «действующий»/«запасной», пометки неспособных; без «Кандидатов»', async () => {
    // заказчик 14.12: «зачем видеть что-то дополнительное, что будет смущать»
    const w = mountDialog()
    await open(w)
    const side = q(w, 'responsible-side-soft')
    expect(side.text()).toContain('Гриценко Ольга')
    expect(side.text()).toContain('действующий')
    expect(side.text()).toContain('запасной')
    // состояние исполнителей — из payload (is_active/can_assess)
    expect(q(w, 'responsible-row-8').text()).toContain('деактивирован')
    expect(q(w, 'responsible-row-9').text()).toContain('нет права разметки')
    // «под угрозой» у hard-стороны из ответа
    expect(q(w, 'responsible-side-hard').text()).toContain('под угрозой срыва')
    // блока «Кандидаты» нет ни у одной стороны
    expect(w.find('[data-testid^="candidates-"]').exists()).toBe(false)
    expect(w.find('[data-testid^="candidate-row-"]').exists()).toBe(false)
    expect(w.text()).not.toContain('Кандидат')
  })

  it('вместо «Кандидатов» — одна строка: состав меняется в реестре версии', async () => {
    const w = mountDialog()
    await open(w)
    const hint = q(w, 'composition-hint')
    expect(hint.exists()).toBe(true)
    expect(hint.text()).toContain('Состав меняется в реестре версии схемы')
  })

  it('список стороны пуст: подсказка ведёт в реестр версии, «добавить запасным» не предлагает', async () => {
    // пустой список не «достраивается»: первый в нём — действующий без задания
    responsiblesMock.mockResolvedValueOnce({ sides: [softSide({
      responsibles: [], acting_employee_id: null, at_risk: true })] })
    const w = mountDialog()
    await open(w)
    expect(q(w, 'responsible-side-soft').text())
      .toContain('назначьте ответственного в реестре версии схемы')
    expect(w.find('[data-testid^="candidates-"]').exists()).toBe(false)
  })

  it('действие одно: способному запасному — «Назначить действующим»; у действующего и неспособных действий нет', async () => {
    const w = mountDialog()
    await open(w)
    expect(q(w, 'act-start-7').exists()).toBe(false)
    // неспособного запасного нельзя сделать действующим (бэк 422) — действия не показывают
    expect(q(w, 'act-start-8').exists()).toBe(false)
    expect(q(w, 'act-start-9').exists()).toBe(false)
    // способному запасному — замена доступна
    expect(q(w, 'act-start-12').exists()).toBe(true)
    // убрать запасного на сессии нельзя — состав меняет реестр версии
    expect(w.findAll('button[aria-label="Убрать из ответственных"]')).toHaveLength(0)
  })

  it('подтверждённая сторона: состав заморожен — действий и подсказки нет', async () => {
    responsiblesMock.mockResolvedValueOnce({ sides: [softSide({ status: 'submitted' })] })
    const w = mountDialog()
    await open(w)
    expect(q(w, 'act-start-12').exists()).toBe(false)
    expect(q(w, 'composition-hint').exists()).toBe(false)
    expect(q(w, 'responsible-side-soft').text()).toContain('Подтверждена')
  })

  it('неоткрываемая сессия (editable=false): действий нет — состав только для чтения', async () => {
    const w = mountDialog({ editable: false })
    await open(w)
    expect(q(w, 'act-start-12').exists()).toBe(false)
    expect(q(w, 'composition-hint').exists()).toBe(false)
  })

  it('повторное открытие другой сессии: запрос с её id, данных прежней в DOM нет, форма сброшена', async () => {
    responsiblesMock.mockImplementation((id: number) => Promise.resolve(id === 21
      ? twoSides()
      : { sides: [softSide({
          type_code: 'soft',
          responsibles: [{ employee_id: 31, full_name: 'Самородский Иван',
                           is_active: true, can_assess: true }],
          acting_employee_id: 31 })] }))
    const w = mountDialog()
    await open(w)
    // открыли форму замены и начали писать причину
    await q(w, 'act-start-12').trigger('click')
    await q(w, 'act-reason').setValue('прежний уходит')
    await w.setProps({ visible: false })
    await w.setProps({ sessionId: 22 })
    await w.setProps({ visible: true })
    await settle()
    expect(responsiblesMock).toHaveBeenLastCalledWith(22)
    expect(w.text()).toContain('Самородский Иван')
    expect(w.text()).not.toContain('Гриценко Ольга')
    // форма прошлого открытия не осталась
    expect(q(w, 'act-form').exists()).toBe(false)
  })

  it('пустой состав и ошибка загрузки — явные состояния, не «Нет данных»', async () => {
    responsiblesMock.mockResolvedValueOnce({ sides: [] })
    const w = mountDialog()
    await open(w)
    expect(w.text()).toContain('Сторон оценки у сессии нет')
    responsiblesMock.mockRejectedValueOnce(new Error('boom'))
    const w2 = mountDialog()
    await open(w2)
    expect(q(w2, 'responsibles-error').text()).toContain('не загрузился')
  })

  it('замена: последствия до нажатия; без причины кнопка недоступна; с причиной — запрос с точным телом', async () => {
    const w = mountDialog()
    await open(w)
    await q(w, 'act-start-12').trigger('click')
    const form = q(w, 'act-form')
    // последствия назованы до нажатия: кого, вместо кого, задание, уведомление, отметки
    expect(form.text()).toContain('Смирнов Сергей')
    expect(form.text()).toContain('Гриценко Ольга')
    expect(form.text()).toContain('задание')
    expect(form.text()).toContain('уведомление')
    expect(form.text()).toContain('отметки')
    expect(q(w, 'act-confirm').attributes('disabled')).toBeDefined()
    await q(w, 'act-reason').setValue('переводится в другой отдел   ')
    expect(q(w, 'act-confirm').attributes('disabled')).toBeUndefined()
    await q(w, 'act-confirm').trigger('click')
    await settle()
    // причина уходит после trim (1–500 — правило бэка)
    expect(setResponsibleMock).toHaveBeenCalledWith(21, {
      type_code: 'soft', action: 'act', employee_id: 12, reason: 'переводится в другой отдел' })
    // результат — строкой в своей стороне (тосты открытое окно перекрывали)
    expect(q(w, 'responsibles-notice').text()).toBe('Действующим назначен: Смирнов Сергей')
    expect(q(w, 'responsibles-notice').exists()).toBe(true)
    expect(q(w, 'responsible-side-hard').find('[data-testid="responsibles-notice"]').exists()).toBe(false)
    // состав перечитан и карточке/реестру сказано обновиться
    expect(responsiblesMock).toHaveBeenCalledTimes(2)
    expect(w.emitted('changed')).toBeTruthy()
    expect(q(w, 'act-form').exists()).toBe(false)
  })

  it.each([
    ['409 подтверждённая сторона', () => new ApiError('сторона подтверждена — состав заморожен', { url: '/u' })],
    ['422 без причины', () => new ApiError('причина замены обязательна (1–500 символов)', { url: '/u' })],
  ])('ошибка действия (%s) — инлайн в своей стороне, окно открыто', async (_n, make) => {
    const err = make()
    setResponsibleMock.mockRejectedValueOnce(err)
    const w = mountDialog()
    await open(w)
    await q(w, 'act-start-12').trigger('click')
    await q(w, 'act-reason').setValue('причина')
    await q(w, 'act-confirm').trigger('click')
    await settle()
    expect(q(w, 'action-error').text()).toContain(err.message)
    // ошибка относится к стороне, где действовали, — не показывается в остальных
    expect(w.findAll('[data-testid="action-error"]')).toHaveLength(1)
    expect(q(w, 'responsible-side-hard').find('[data-testid="action-error"]').exists()).toBe(false)
    expect(w.emitted('changed')).toBeFalsy()
    expect(q(w, 'act-form').exists()).toBe(true)
  })

  it('отмена формы замены — форма закрыта, запрос не уходит', async () => {
    const w = mountDialog()
    await open(w)
    await q(w, 'act-start-12').trigger('click')
    await q(w, 'act-cancel').trigger('click')
    await settle()
    expect(q(w, 'act-form').exists()).toBe(false)
    expect(setResponsibleMock).not.toHaveBeenCalled()
  })
})
