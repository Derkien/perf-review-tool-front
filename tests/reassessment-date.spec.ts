import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import DatePicker from 'primevue/datepicker'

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
