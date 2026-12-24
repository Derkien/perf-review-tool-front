import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import DatePicker from 'primevue/datepicker'
import type { ReassessmentSummary } from '../src/api/endpoints'

// Локальная дата дедлайна переоценки должна уходить в предпросмотр, подтверждение
// и запрос ровно как выбрана: локальная полночь 2030-06-15 в поясе UTC+3 — это в UTC
// ещё 14-е, и toISOString() молча сдвигал дедлайн на день назад (дефект, который
// ловит этот тест — запускать с TZ восточнее UTC, например TZ=Europe/Moscow).
// Форма запуска — мастер (change assessment-launch-linkage): шаг 1 → шаг 2 → запуск.
const { toastAdd, confirmAsk, staffMock, reassessmentMock, replace } = vi.hoisted(() => {
  const toastAdd = vi.fn()
  const confirmAsk = vi.fn(async (): Promise<string | null> => 'ok')
  const replace = vi.fn(async () => undefined)
  const staffMock = {
    listEmployees: vi.fn(async () => [
      { id: 5, full_name: 'Тестов Тест Тестович', functional_group: 'backend' },
    ]),
    orgUnits: vi.fn(async () => [{ id: 1, parent_id: null, name: 'Backend', kind: 'dept', path: 'Backend' }]),
  }
  const reassessmentMock = {
    preview: vi.fn(async (): Promise<ReassessmentSummary> => ({
      selected: 3, freshness_days: 30,
      created: { 'competency-self': 3, 'competency-manager-soft': 0, 'competency-manager-hard': 0 },
      skipped: {}, no_assessor_details: {},
      rows: [
        { employee_id: 5, name: 'Тестов Тест Тестович', org_unit: 'Backend', grade: 'Младший',
          create: true,
          block: null,
          parts: [{ stage: 'self', type_code: null, type_name: null, verdict: 'create',
                    executors: [], duplicate_id: null }] },
      ],
    })),
    launch: vi.fn(async () => ({ launch_id: 8, selected: 3,
      created: { 'competency-self': 3 }, skipped: {}, no_assessor_details: {} })),
    launches: vi.fn(async () => ({ items: [], status_counts: {} })),
    launchCard: vi.fn(async () => { throw new Error('not used here') }),
    // черновик мастера: перед запуском сохраняется (launch-drafts)
    createDraft: vi.fn(async () => ({ id: 900, updated_at: '2026-12-16T12:00:00' })),
    saveDraft: vi.fn(async () => ({ id: 900, updated_at: '2026-12-16T12:00:00' })),
    cancelLaunch: vi.fn(),
    forceClose: vi.fn(),
  }
  return { toastAdd, confirmAsk, staffMock, reassessmentMock, replace }
})

vi.mock('../src/api/endpoints', () => ({
  staffApi: staffMock,
  reassessmentApi: reassessmentMock,
  adminAssignmentsApi: { list: vi.fn(async () => ({ total: 0, kind_titles: {}, items: [], counts: { overdue: 0 },
    status_counts: {} })),
                         cancel: vi.fn(), remind: vi.fn(), bulk: vi.fn() },
  adminSessionsApi: { list: vi.fn(async () => ({ items: [], total: 0, counts: { overdue: 0, needs_review: 0, filled: 0, on_approval: 0 } })) },
  competenciesApi: { schemas: vi.fn(async () => ({ groups: [] })) },
  dictionariesApi: { items: vi.fn(async () => []) },
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn(), replace, resolve: (href: string) => ({ href }),
                      // закрытый мастер адрес не трогает: подписки возвращают снятие, как настоящий
                      afterEach: () => () => undefined, onError: () => () => undefined }),
  useRoute: () => ({ path: '/admin', query: {} }),
  onBeforeRouteLeave: () => undefined,
  onBeforeRouteUpdate: () => undefined,
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask: confirmAsk }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import LaunchWizardView from '../src/components/LaunchWizardView.vue'

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

/** выбранная пользователем дата — локальные компоненты (полночь 15 июня 2030) */
const PICKED = () => new Date(2030, 5, 15)

async function gotoStep2(w: ReturnType<typeof mount>) {
  await w.find('[data-testid="btn-show"]').trigger('click')
  await settle()
  const picker = w.findAllComponents(DatePicker)
    .find((c) => c.attributes('data-testid') === 'filter-due')!
  picker.vm.$emit('update:modelValue', PICKED())
  await settle()
}

describe('дата дедлайна переоценки — локальная, без сдвига в UTC (мастер запуска)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('предпросмотр уходит с ровно выбранной датой', async () => {
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    await gotoStep2(w)
    expect(reassessmentMock.preview).toHaveBeenCalledWith(
      expect.objectContaining({ due_date: null }))
    // повторный пересчёт («Пересчитать» не нужен) — дата уходит и с предпросмотром:
    // «Назад» → снова «Показать» — тот же фильтр с датой
    await w.find('[data-testid="btn-back"]').trigger('click')
    await settle()
    await w.find('[data-testid="btn-show"]').trigger('click')
    await settle()
    expect(reassessmentMock.preview).toHaveBeenLastCalledWith(
      expect.objectContaining({ due_date: '2030-06-15' }))
  })

  it('текст подтверждения запуска называет ровно выбранную дату; в запросе — та же', async () => {
    const w = mount(LaunchWizardView, { global: { stubs: { teleport: true } } })
    await settle()
    await gotoStep2(w)
    await w.find('[data-testid="btn-launch"]').trigger('click')
    await settle()
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('Дедлайн: 2030-06-15') }))
    expect(reassessmentMock.launch).toHaveBeenCalledWith(
      expect.objectContaining({ due_date: '2030-06-15' }))
    // успех — переход в карточку созданного запуска
    expect(replace).toHaveBeenCalledWith('/admin/reassessment/8')
  })
})
