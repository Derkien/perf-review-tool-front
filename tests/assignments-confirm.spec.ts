import { SESSION_GOALS } from './goals'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h, nextTick } from 'vue'
import type { LaunchCard, ReassessmentSummary } from '../src/api/endpoints'

// подтверждения — через РЕАЛЬНУЮ модалку (useAppConfirm не мокаем; память: тесты
// модалки отдельно от моков композабла). Мокаем только API-слой.
// Контур запуска после change assessment-launch-linkage: запуск — мастер
// (LaunchWizardView), отмена открытых заданий — карточка запуска (LaunchView).
const preview: ReassessmentSummary = {
  selected: 2, freshness_days: 30,
  created: { 'competency-self': 2, 'competency-manager-soft': 0, 'competency-manager-hard': 0 },
  skipped: {}, no_assessor_details: {},
  rows: [
    { employee_id: 101, name: 'Тестов Тест Тестович', org_unit: null, grade: 'Младший',
      create: true,
      block: null,
      parts: [{ stage: 'self', type_code: null, type_name: null, verdict: 'create',
                executors: [], duplicate_id: null }] },
    { employee_id: 102, name: 'Сидоров Сидор Сидоровна', org_unit: null, grade: 'Младший',
      create: true,
      block: null,
      parts: [{ stage: 'self', type_code: null, type_name: null, verdict: 'create',
                executors: [], duplicate_id: null }] },
    { employee_id: 103, name: 'Бэкендов Борис', org_unit: null, grade: 'Младший',
      create: false,
      block: { code: 'open_session', text: 'Открыта сессия #21',
               available_from: null, session_id: 21, launch_id: 4, missing_types: null },
      parts: [] },
  ],
}

const launchCard: LaunchCard = {
  id: 7, kind: 'competency-reassessment', source: 'manual', cycle_id: null,
  created_at: '2026-11-01T10:00:00', due_date: null, cancelled_at: null,
  created_by: { id: 2, name: 'Рукля Рукля Рукляевна' }, status: 'active',
  counts: { employees: 3, sessions: 2, sessions_filled: 1, on_approval: 1,
            tasks_open: 2, tasks_done: 1, tasks_total: 3 },
  skipped: [],
  employee_ids: [101, 102, 103],
}

vi.mock('../src/api/endpoints', () => ({
  // справочник циклов — селект «Цикл» фильтра реестра заданий (Т5)
  reviewsApi: { cycles: vi.fn(async () => []) },
  competenciesApi: { sessionGoals: vi.fn(async () => SESSION_GOALS),
    schemasCoverage: vi.fn(async () => []),
                     schemas: vi.fn(async () => ({ groups: [] })) },
  reassessmentApi: {
    preview: vi.fn(async () => preview),
    launch: vi.fn(async () => ({
      launch_id: 8, selected: 3, preexisting_open: 0,
      created: { 'competency-self': 3, 'competency-manager-soft': 0, 'competency-manager-hard': 0 },
      skipped: {}, no_assessor_details: {},
    })),
    launches: vi.fn(async () => ({ items: [], status_counts: {} })),
    launchCard: vi.fn(async () => launchCard),
    // черновик мастера: перед запуском сохраняется (launch-drafts)
    createDraft: vi.fn(async () => ({ id: 900, updated_at: '2026-12-16T12:00:00' })),
    saveDraft: vi.fn(async () => ({ id: 900, updated_at: '2026-12-16T12:00:00' })),
    cancelLaunch: vi.fn(async () => ({ ok: true, cancelled: 2 })),
    forceClose: vi.fn(),
  },
  adminSessionsApi: { list: vi.fn(async () => ({ items: [], total: 0, counts: { overdue: 0, needs_review: 0, filled: 0, on_approval: 0 } })) },
  adminAssignmentsApi: {
    list: vi.fn(async () => ({
      total: 2, kind_titles: {}, counts: { overdue: 0 }, status_counts: {},
      items: [
        { id: 21, kind: 'competency-self', kind_title: 'Самооценка', status: 'pending',
          due_date: null, overdue: false, blocked_reason: null, session_id: null,
          assignee: { id: 5, name: 'Иванов И.И.' },
          subject: { id: 5, name: 'Иванов И.И.' }, context: {},
          created_at: null, done_at: null, launch_id: 7, progress: { matrices: [] } },
        { id: 22, kind: 'competency-self', kind_title: 'Самооценка', status: 'notified',
          due_date: null, overdue: false, blocked_reason: null, session_id: null,
          assignee: { id: 6, name: 'Сидоров С.С.' },
          subject: { id: 6, name: 'Сидоров С.С.' }, context: {},
          created_at: null, done_at: null, launch_id: 7, progress: { matrices: [] } },
      ],
    })),
    cancel: vi.fn(async () => ({ ok: true })),
    remind: vi.fn(async () => ({ ok: true, sent: 1 })),
    bulk: vi.fn(async () => ({ ok: true, requested: 2, applied: 2 })),
  },
  staffApi: {
    listEmployees: vi.fn(async () => []),
    orgUnits: vi.fn(async () => []),
  },
  dictionariesApi: { items: vi.fn(async () => []) },
  notificationsApi: { unreadCount: vi.fn(async () => ({ count: 0, open_assignments: 0 })) },
  trackAction: vi.fn(),
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))
// RouterLink без роутера — стабильной ссылкой: модалки с общим блоком «детали»
// проверяем по адресам переходов (реальному RouterLink нужен роутер)
config.global.stubs = { ...config.global.stubs, RouterLink: { template: '<a :href="to"><slot /></a>', props: ['to'] } }

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(async () => undefined), resolve: (href: string) => ({ href }),
                      // закрытый мастер адрес не трогает: подписки возвращают снятие, как настоящий
                      afterEach: () => () => undefined, onError: () => () => undefined }),
  useRoute: () => ({ path: '/admin', query: {} }),
  onBeforeRouteLeave: () => undefined,
  onBeforeRouteUpdate: () => undefined,
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import LaunchWizardView from '../src/components/LaunchWizardView.vue'
import LaunchView from '../src/components/LaunchView.vue'
import AdminAssignmentsTab from '../src/components/AdminAssignmentsTab.vue'
import AppConfirmDialog from '../src/components/AppConfirmDialog.vue'
import { reassessmentApi, adminAssignmentsApi } from '../src/api/endpoints'
import { useAppConfirm } from '../src/composables/useAppConfirm'
import { useAuth } from '../src/stores/auth'

async function settle(ms = 30) {
  await new Promise((r) => setTimeout(r, ms))
}

function setAuth(perms: string[]) {
  setActivePinia(createPinia())
  const auth = useAuth()
  auth.me = { id: 1, email: 'a@x.ru', full_name: 'A', role: 'admin', roles: ['admin'],
              permissions: perms, has_subordinates: true } as any
}

const WizardWithDialog = defineComponent({
  render: () => h('div', [h(LaunchWizardView), h(AppConfirmDialog)]),
})
const CardWithDialog = defineComponent({
  render: () => h('div', [h(LaunchView, { launchId: 7 }), h(AppConfirmDialog)]),
})
const RegistryWithDialog = defineComponent({
  render: () => h('div', [h(AdminAssignmentsTab), h(AppConfirmDialog)]),
})

async function clickModalButton(w: ReturnType<typeof mount>, label: string) {
  // ищем только внутри модалки: «Отмена» есть и в строках таблицы
  const btn = w.find('.p-dialog').findAll('button').find((b) => b.text() === label)
  expect(btn, `кнопка «${label}» модалки`).toBeTruthy()
  await btn!.trigger('click')
  await settle()
}

describe('модалки подтверждения контура запусков и заданий (9.2/13.2)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAppConfirm().state.value = null
  })

  it('запуск из мастера: модалка с объектом действия; отмена ничего не отправляет', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(WizardWithDialog, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="btn-show"]').trigger('click')
    await settle()
    await w.find('[data-testid="btn-launch"]').trigger('click')
    await nextTick()

    const modal = w.find('.p-dialog')
    expect(modal.exists()).toBe(true)
    const text = modal.text()
    // объект действия: сколько получит сессии и сколько исключено оператором, до нажатия
    // (незапускаемые в черновик не входят — чистый черновик)
    expect(text).toContain('Кого: 2 сотрудников получат сессии')
    expect(text).toContain('исключено оператором: 0')
    expect(text).toContain('Дедлайн: без срока')
    expect(text).toContain('Запустить')

    await clickModalButton(w, 'Отмена')
    expect(reassessmentApi.launch).not.toHaveBeenCalled()
  })

  it('запуск из мастера: ОК отправляет launch', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(WizardWithDialog, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="btn-show"]').trigger('click')
    await settle()
    await w.find('[data-testid="btn-launch"]').trigger('click')
    await nextTick()
    await clickModalButton(w, 'Запустить')
    expect(reassessmentApi.launch).toHaveBeenCalled()
  })

  it('отмена запуска из карточки: «Что/Кого» в модалке с каскадом; отмена ничего не отправляет, ОК шлёт cancelLaunch', async () => {
    setAuth(['ROLE_U_COMPETENCY_REASSESSMENT'])
    const w = mount(CardWithDialog, { global: { stubs: { teleport: true } } })
    await settle()
    await w.find('[data-testid="launch-cancel"]').trigger('click')
    await settle()
    await nextTick()

    // причина — окном ReasonDialog (Ф6): слот объясняет каскад, пресет обязателен
    const dialog = w.findComponent({ name: 'ReasonDialog' })
    expect(dialog.exists()).toBe(true)
    const text = dialog.text()
    expect(text).toContain('Запуск #7')
    expect(text).toContain('открытые задания отменяются')
    expect(text).toContain('вернуть в работу нельзя')

    await clickModalButton(w, 'Отмена')
    expect(reassessmentApi.cancelLaunch).not.toHaveBeenCalled()

    // повторный клик — подтверждение с пресетом отправляет cancelLaunch с reason/comment
    await w.find('[data-testid="launch-cancel"]').trigger('click')
    await settle()
    const dlg2 = w.findAllComponents({ name: 'ReasonDialog' })
      .find((d) => d.props('visible') as boolean)!
    await dlg2.vm.$emit('confirm', { reason: 'Запуск создан по ошибке', comment: '' })
    await settle()
    expect(reassessmentApi.cancelLaunch).toHaveBeenCalledWith(7, 'Запуск создан по ошибке', '')
  })

  it('массовая отмена заданий: «Что/Кому» в модалке; ОК шлёт bulk с точными id', async () => {
    setAuth(['ROLE_U_ASSIGNMENTS'])
    const w = mount(RegistryWithDialog, { global: { stubs: { teleport: true } } })
    await settle()
    // выбрать обе строки чекбоксами таблицы (чекбоксы строк AppTable — не фильтры!)
    // чекбоксы перерендериваются после каждого выбора — ищем заново
    for (const id of [21, 22]) {
      await w.find(`[data-testid="assignments-check-${id}"] input`).trigger('change')
      await settle()
    }
    await w.find('[data-testid="bulk-cancel"]').trigger('click')
    await nextTick()

    // причина — окном ReasonDialog (Ф6): кого — в слоте построчно
    const dlg = w.findAllComponents({ name: 'ReasonDialog' })
      .find((d) => d.props('visible') as boolean)!
    const text = dlg.text()
    expect(text).toContain('Иванов И.И.')
    expect(text).toContain('Сидоров С.С.')
    await dlg.vm.$emit('confirm', { reason: 'Оценка больше не нужна', comment: '' })
    await settle()
    expect(adminAssignmentsApi.bulk).toHaveBeenCalledWith('cancel', [21, 22],
      'Оценка больше не нужна', '')
  })
})
