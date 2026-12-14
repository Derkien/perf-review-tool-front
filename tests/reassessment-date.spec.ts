import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import DatePicker from 'primevue/datepicker'
import Select from 'primevue/select'

// Локальная дата дедлайна переоценки должна уходить в запрос и подтверждение
// ровно как выбрана: локальная полночь 2030-06-15 в поясе UTC+3 — это в UTC ещё
// 14-е, и toISOString() молча сдвигал дедлайн на день назад (дефект, который
// ловит этот тест — запускать с TZ восточнее UTC, например TZ=Europe/Moscow).
const { toastAdd, confirmAsk, staffMock, reassessmentMock } = vi.hoisted(() => {
  const toastAdd = vi.fn()
  const confirmAsk = vi.fn(async (): Promise<string | null> => 'ok')
  const staffMock = {
    listEmployees: vi.fn(async () => [
      { id: 5, full_name: 'Тестов Тест Тестович', functional_group: 'backend' },
    ]),
    orgUnits: vi.fn(async () => [{ id: 1, parent_id: null, name: 'Backend', kind: 'dept', path: 'Backend' }]),
  }
  const reassessmentMock = {
    preview: vi.fn(async () => ({ selected: 3, created: { 'competency-self': 3 }, skipped: {} })),
    launch: vi.fn(async () => ({ selected: 3, created: { 'competency-self': 3 }, skipped: {} })),
    launches: vi.fn(async () => []),
    cancelLaunch: vi.fn(),
    forceClose: vi.fn(),
  }
  return { toastAdd, confirmAsk, staffMock, reassessmentMock }
})

vi.mock('../src/api/endpoints', () => ({
  staffApi: staffMock,
  reassessmentApi: reassessmentMock,
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask: confirmAsk }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import ReassessmentTab from '../src/components/ReassessmentTab.vue'

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

/** выбранная пользователем дата — локальные компоненты (полночь 15 июня 2030) */
const PICKED = () => new Date(2030, 5, 15)

describe('дата дедлайна переоценки — локальная, без сдвига в UTC', () => {
  beforeEach(() => vi.clearAllMocks())

  it('предпросмотр уходит с ровно выбранной датой', async () => {
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    const picker = w.findAllComponents(DatePicker)
      .find((c) => c.attributes('data-testid') === 'filter-due')!
    picker.vm.$emit('update:modelValue', PICKED())
    await settle()
    await w.find('[data-testid="btn-preview"]').trigger('click')
    await settle()
    expect(reassessmentMock.preview).toHaveBeenCalledWith(
      expect.objectContaining({ due_date: '2030-06-15' }))
  })

  it('текст подтверждения запуска называет ровно выбранную дату', async () => {
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    const picker = w.findAllComponents(DatePicker)
      .find((c) => c.attributes('data-testid') === 'filter-due')!
    picker.vm.$emit('update:modelValue', PICKED())
    await settle()
    await w.find('[data-testid="btn-preview"]').trigger('click')
    await settle()
    await w.find('[data-testid="btn-launch"]').trigger('click')
    await settle()
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('Дедлайн: 2030-06-15') }))
    expect(reassessmentMock.launch).toHaveBeenCalledWith(
      expect.objectContaining({ due_date: '2030-06-15' }))
  })
})

// Общий список запусков (спека assignments-admin): список открывается на
// переоценке, запуск оценки коллег — переключением типа (change
// assessment-launch-linkage); строки заданий не выдают их за оценку
// компетенций (заказчик 11.12: «Бэкендов два раза, исполнители Логинов и Гриценко»).
describe('общий список запусков — тип запуска виден', () => {
  beforeEach(() => vi.clearAllMocks())

  it('список открывается на переоценке и говорит, где запуски оценки коллег; тот — со своим типом, пир-задание — не «руководителю»', async () => {
    reassessmentMock.launches.mockResolvedValueOnce([{
      launch_id: 1, kind: 'peer-review', source: 'manual', cycle_id: null, created_at: null,
      cancelled_at: null, session_count: 0, summary: {}, counts: { done: 0, open: 2, cancelled: 0 },
      unfinished: [
        { assignment_id: 9, kind: 'peer-review', matrix_kind: null, overdue: false,
          assignee: { id: 5, name: 'Логинов Пётр' }, subject: { id: 7, name: 'Бэкендов Борис' },
          grade: null, due_date: null, progress: { matrices: [] } },
        { assignment_id: 10, kind: 'competency-manager', matrix_kind: 'hard', overdue: false,
          assignee: { id: 3, name: 'Гриценко Ольга' }, subject: { id: 7, name: 'Бэкендов Борис' },
          grade: null, due_date: null, progress: { matrices: [] } },
      ],
    }] as never)
    const w = mount(ReassessmentTab, { global: { stubs: { teleport: true } } })
    await settle()
    expect(w.find('[data-testid="empty-launches"]').text())
      .toContain('запусков оценки коллег: 1 — переключите тип')
    expect(w.find('[data-testid="launches-table"]').exists()).toBe(false)

    const kind = w.findAllComponents(Select)
      .find((c) => c.attributes('data-testid') === 'launch-kind-filter')!
    kind.vm.$emit('update:modelValue', 'peer-review')
    await settle()
    const table = w.find('[data-testid="launches-table"]')
    expect(table.text()).toContain('Запуск #1')
    // оценка коллег сессий не создаёт — не ноль-ссылка в пустой реестр
    expect(w.find('[data-testid="launch-sessions-1"]').exists()).toBe(false)

    await w.find('[data-testid="launches-table"] .p-datatable-row-toggle-button').trigger('click')
    await settle()
    expect(w.text()).toContain('Задания запуска — кто кого оценивает')
    const rows = w.findAll('.group-row')
    expect(rows[0]!.text()).toContain('оценка коллеги')
    expect(rows[0]!.text()).not.toContain('руководителю')
    expect(rows[1]!.text()).toContain('руководителю (hard)')
  })
})
