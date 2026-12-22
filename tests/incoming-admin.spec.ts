import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount, config, enableAutoUnmount } from '@vue/test-utils'
import { reactive } from 'vue'
import { routeLocationKey } from 'vue-router'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h } from 'vue'
import SelectButton from 'primevue/selectbutton'
import type { HrDecision, HrEffect, HrEvent, HrEvents, HrPlace } from '../src/api/endpoints'
import type { ConfirmOptions } from '../src/composables/useAppConfirm'

// «Решения по событиям» (очередь ручного привода), таблица режимов мест в настройках
// (change external-hr-events), блок кадровых событий в «Заменить во всех местах» из
// карточки сотрудника, таблица решений. Старый реестр «Пакеты импорта» (IncomingTab /
// IncomingBatchCard) удалён вместе с его describe'ами — эквивалентные проверки единого
// раздела импорта — tests/imports.spec.ts.
// Мокается только API-слой и модалка подтверждения; действия проверяются
// «клик → уходящий запрос с конкретными аргументами».
const { ask, api, pushMock, replaceMock, backMock } = vi.hoisted(() => ({
  ask: vi.fn<(options: ConfirmOptions) => Promise<string | null>>(async () => ''),
  pushMock: vi.fn(), replaceMock: vi.fn(), backMock: vi.fn(),
  api: {
    decisions: vi.fn(), decide: vi.fn(), places: vi.fn(),
    putSettings: vi.fn(), replacePreview: vi.fn(), replace: vi.fn(),
  },
}))

vi.mock('../src/api/endpoints', () => ({
  dictionariesApi: { items: vi.fn(async () => []) },
  hrEventsApi: { places: api.places, decisions: api.decisions, decide: api.decide,
    replacePreview: api.replacePreview, replace: api.replace },
  adminApi: { putSettings: api.putSettings },
}))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))
// роутер — мок навигации (адрес — через provide ниже); остальное от настоящего модуля
vi.mock('vue-router', async (original) => ({
  ...await original<typeof import('vue-router')>(),
  useRouter: () => ({ push: pushMock, replace: replaceMock, back: backMock,
    currentRoute: { value: route } }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import HrEventsBlock from '../src/components/HrEventsBlock.vue'
import HrDecisionsTab from '../src/components/HrDecisionsTab.vue'
import HrDecisionsTable from '../src/components/HrDecisionsTable.vue'
import HrModesTable from '../src/components/HrModesTable.vue'
import EmployeeReplaceDialog from '../src/components/EmployeeReplaceDialog.vue'
import { useAuth } from '../src/stores/auth'

const AT = '2026-12-19T10:00:00Z'
const ref = (entity_id: number, employee_id: number, title: string) =>
  ({ entity_type: 'assessment_session', entity_id, employee_id, title })
const EVENTS: HrEvent[] = [
  { kind: 'deactivated', employee_id: 4, employee_name: 'Ковалёв Тимур', old_manager_id: 2,
    old_manager_name: 'Самородский И.', new_manager_id: null, new_manager_name: '', effects: [
      { place: 'approver', place_title: 'Утверждающий сессии', mode: 'auto', status: 'auto', count: 1,
        summary: 'Утверждающий переназначен: 1 сессия → Самородский И.',
        refs: [ref(7, 3, 'Дзюба Антон — сессия #7')], decision_id: null, result: { sessions: [7] } },
      { place: 'subject_sessions', place_title: 'Сессии деактивированного', mode: 'manual',
        status: 'decision', count: 2,
        summary: 'Аннулированы причиной «Сотрудник деактивирован»: 2 сессии',
        refs: [ref(9, 4, 'Ковалёв Тимур — сессия #9'), ref(10, 4, 'Ковалёв Тимур — сессия #10')],
        decision_id: 5, result: null },
      { place: 'registry', place_title: 'Реестр версий', mode: 'auto', status: 'none', count: 0,
        summary: 'В реестре ответственных не стоит', refs: [], decision_id: null, result: null },
    ] },
  { kind: 'manager_changed', employee_id: 3, employee_name: 'Дзюба Антон', old_manager_id: 4,
    old_manager_name: 'Ковалёв Тимур', new_manager_id: 2, new_manager_name: 'Самородский И.',
    effects: [
      { place: 'approver', place_title: 'Утверждающий сессии', mode: 'auto', status: 'none',
        count: 0, summary: 'Открытых сессий сотрудника под прежним руководителем нет',
        refs: [], decision_id: null, result: null },
      { place: 'manager_work', place_title: 'Работа руководителя', mode: 'auto', status: 'auto',
        count: 1, summary: 'Непринятая работа прежнего руководителя: заданий на утверждение 1',
        refs: [ref(7, 3, 'Дзюба Антон — сессия #7')], decision_id: null,
        result: { decisions: 0, assessments: 0, peer_selections: 0, approvals: 1 } },
    ] },
]
const HR: HrEvents = { events: EVENTS, pending: 1 }
const DECISION: HrDecision = {
  id: 5, import_batch_id: 12, batch_type: 'staff', place: 'subject_sessions', place_title: 'Сессии деактивированного',
  kind: 'deactivated', employee_id: 4, employee_name: 'Ковалёв Тимур', old_manager_id: 2,
  old_manager_name: 'Самородский И.', new_manager_id: null, new_manager_name: '',
  summary: 'Аннулированы причиной «Сотрудник деактивирован»: 2 сессии', count: 2,
  status: 'pending', result: {}, created_at: AT, created_by: 'admin@itgri.ru',
  decided_at: null, decided_by: null,
}
/** превью «Заменить во всех местах»: места, которые наступают с самим кадром, не названы */
const REPLACE_PREVIEW: HrEvents = { events: [{ ...EVENTS[0]!, effects: [EVENTS[0]!.effects[0]!] }],
  pending: 0 }
const PLACES: HrPlace[] = [
  { code: 'approver', title: 'Утверждающий сессии', does: 'Открытые сессии уходят новому руководителю',
    switchable: true, mode: 'auto' },
  { code: 'subject_sessions', title: 'Сессии деактивированного',
    does: 'Открытые сессии сотрудника аннулируются', switchable: true, mode: 'manual' },
  { code: 'registry', title: 'Реестр версий', does: 'Строка реестра остаётся «требует замены»',
    switchable: false, mode: 'auto' },
]

/** ссылка-стаб с читаемым адресом: строка — как есть, объект (path + query) — JSON */
const LinkStub = defineComponent({
  props: { to: { type: [String, Object], required: true } },
  setup: (props, { slots }) => () => h('a', {
    'data-to': typeof props.to === 'string' ? props.to : JSON.stringify(props.to),
  }, slots.default?.()),
})

/** адрес страницы теста; в тестах меняется как при переходе */
const route = reactive({ path: '/imports', fullPath: '/imports', query: {},
  params: {}, hash: '', name: 'imports', meta: {}, matched: [] })
const MOUNT = {
  global: {
    stubs: { teleport: true, RouterLink: LinkStub },
    renderStubDefaultSlot: true,
    directives: { tooltip: {} },
    // адрес для перечитки по возврату на вкладку (без роутера useRoute() пуст)
    provide: { [routeLocationKey]: route },
  },
}

/** вход: права — списком; роль admin — для действий администратора */
function signIn(perms: string[], role = 'admin') {
  setActivePinia(createPinia())
  useAuth().me = { id: 1, email: 'admin@itgri.ru', full_name: 'Админ', role, roles: [role],
    permissions: perms, has_subordinates: true } as never
}

async function settle(ms = 20) {
  await flushPromises()
  await new Promise((r) => setTimeout(r, ms))
}

function button(w: ReturnType<typeof mount>, testid: string) {
  return w.find(`[data-testid="${testid}"]`)
}

// каждый смонтированный компонент размонтируется после своего теста: живые вкладки
// соседних тестов слушали бы общий адрес и перечитывались чужим переходом
enableAutoUnmount(afterEach)

beforeEach(() => {
  vi.clearAllMocks()
  route.path = '/imports'
  route.query = {}
  ask.mockResolvedValue('')
  api.decisions.mockResolvedValue([DECISION])
  api.decide.mockResolvedValue({ ...DECISION, status: 'applied' })
  api.places.mockResolvedValue(PLACES)
  api.putSettings.mockResolvedValue({})
  api.replacePreview.mockResolvedValue(HR)
  api.replace.mockResolvedValue(HR)
  // замена адреса (вкладка в query) — как настоящий роутер меняет адрес страницы
  replaceMock.mockImplementation(({ query }: { query: Record<string, string> }) => { route.query = query })
  signIn(['ROLE_R_AUDIT', 'ROLE_U_SETTINGS', 'ROLE_V_EMPLOYEE_ANY'])
})

describe('«Решения по событиям» — очередь ручного привода', () => {
  it('ждущие решения — с числом; «Применить» — модалка → запрос с id решения → очередь перечитана',
    async () => {
      route.path = '/admin/hr-decisions'
      const w = mount(HrDecisionsTab, MOUNT)
      await settle()
      expect(w.find('[data-testid="hr-decisions"]').text()).toContain('Ждут решения: 1')
      expect(w.find('[data-testid="hr-decision-batch"]').attributes('data-to')).toBe('/imports/staff/12')
      // действия строки — значки: в колонке действий нет текста
      const actions = () => w.find('[data-testid="pending-decisions"] thead th:last-child')
      const apply = w.find('[data-testid="hr-decision-apply-5"]')
      expect(apply.text()).toBe('')
      expect(apply.attributes('aria-label')).toBe('Применить')
      expect(actions().text()).toBe('Действия')
      await apply.trigger('click')
      await settle()
      expect(ask).toHaveBeenCalledTimes(1)
      expect(ask.mock.calls[0]![0].header).toBe('Применить решение?')
      expect(api.decide).toHaveBeenCalledWith(5, 'apply')
      // после решения очередь перечитана
      expect(api.decisions).toHaveBeenCalledTimes(2)
      expect(replaceMock).not.toHaveBeenCalled()
    })

  it('«Пропустить» — запрос skip с id; отмена в модалке — без запроса', async () => {
    route.path = '/admin/hr-decisions'
    const w = mount(HrDecisionsTab, MOUNT)
    await settle()
    ask.mockResolvedValueOnce(null)
    await w.find('[data-testid="hr-decision-apply-5"]').trigger('click')
    await settle()
    expect(api.decide).not.toHaveBeenCalled()
    await w.find('[data-testid="hr-decision-skip-5"]').trigger('click')
    await settle()
    // причина — окном ReasonDialog (Ф6), не ask-модалкой
    const dialog = w.findComponent({ name: 'ReasonDialog' })
    expect(dialog.exists()).toBe(true)
    await dialog.vm.$emit('confirm', { reason: 'Событие не относится к ревью', comment: '' })
    await settle()
    expect(api.decide).toHaveBeenCalledWith(5, 'skip', 'Событие не относится к ревью', '')
  })

  it('решений нет — таблица с пустым состоянием; возврат на раздел перечитывает очередь', async () => {
    api.decisions.mockResolvedValue([])
    route.path = '/admin/hr-decisions'
    const w = mount(HrDecisionsTab, MOUNT)
    await settle()
    expect(w.find('[data-testid="pending-decisions-empty"]').text()).toBe('Нет решений, ждущих применения')
    // вкладки админки не перемонтируются: очередь перечитывается по возврату на раздел
    route.path = '/admin/audit'
    await settle()
    expect(api.decisions).toHaveBeenCalledTimes(1)
    api.decisions.mockResolvedValue([DECISION])
    route.path = '/admin/hr-decisions'
    await settle()
    expect(api.decisions).toHaveBeenCalledTimes(2)
    expect(w.find('[data-testid="hr-decisions"]').text()).toContain('Ждут решения: 1')
  })
})

describe('режимы мест — таблица в настройках', () => {
  const mode = (w: ReturnType<typeof mount>, code: string) =>
    w.find(`[data-testid="hr-mode-${code}"]`)
  const chooser = (w: ReturnType<typeof mount>, code: string) =>
    w.findAllComponents(SelectButton).find((c) => c.attributes('data-testid') === `hr-mode-${code}`)!

  it('место → что делает процедура → режим названным вариантом; выбор — только у переключаемых мест',
    async () => {
      const w = mount(HrModesTable, MOUNT)
      await settle()
      expect(w.findAll('.p-datatable')).toHaveLength(1)
      expect(w.findAllComponents(SelectButton)).toHaveLength(2)
      // режим читается как выбранный из двух названных вариантов, не как «включён/выключен»
      expect(chooser(w, 'approver').props('modelValue')).toBe('auto')
      expect(chooser(w, 'approver').props('options'))
        .toEqual([{ value: 'auto', label: 'Автоматика' }, { value: 'manual', label: 'На утверждении' }])
      expect(mode(w, 'approver').text()).toContain('Автоматика')
      expect(mode(w, 'approver').text()).toContain('На утверждении')
      expect(chooser(w, 'subject_sessions').props('modelValue')).toBe('manual')
      // непереключаемое место — подписью, выбора нет
      expect(w.find('[data-testid="hr-mode-registry"]').text()).toBe('Автоматика')
      expect(w.find('[data-testid="hr-modes-table"]').text()).toContain('Строка реестра остаётся «требует замены»')
    })

  it('смена режима — модалка → запрос настройки со всеми режимами; отмена — без запроса, выбор на месте',
    async () => {
      const w = mount(HrModesTable, MOUNT)
      await settle()
      ask.mockResolvedValueOnce(null)
      chooser(w, 'approver').vm.$emit('update:modelValue', 'manual')
      await settle()
      expect(api.putSettings).not.toHaveBeenCalled()
      // после отмены выбор собран заново с состоянием каталога: автоматика
      expect(chooser(w, 'approver').props('modelValue')).toBe('auto')
      chooser(w, 'approver').vm.$emit('update:modelValue', 'manual')
      await settle()
      expect(ask.mock.calls[1]![0].header).toBe('«На утверждении»?')
      expect(ask.mock.calls[1]![0].message).toContain('Решения по событиям')
      expect(api.putSettings).toHaveBeenCalledWith({ hr_event_modes: {
        approver: 'manual', subject_sessions: 'manual' } })
      expect(api.places).toHaveBeenCalledTimes(2) // первая загрузка и после сохранения
      // тот же вариант повторно — без модалки и запроса
      chooser(w, 'subject_sessions').vm.$emit('update:modelValue', 'manual')
      await settle()
      expect(ask).toHaveBeenCalledTimes(2)
    })

  it('без права настроек режимы — только чтение: выбора нет', async () => {
    signIn(['ROLE_R_AUDIT'])
    const w = mount(HrModesTable, MOUNT)
    await settle()
    expect(w.findAllComponents(SelectButton)).toHaveLength(0)
    expect(w.find('[data-testid="hr-mode-approver"]').text()).toBe('Автоматика')
    expect(w.find('[data-testid="hr-mode-subject_sessions"]').text()).toBe('На утверждении')
  })
})

describe('блок кадровых событий — статусы по месту', () => {
  it('предпросмотр: «автоматически» / «уйдёт на решение» / «без изменений»; смена руководителя — с прежним и новым',
    () => {
      const w = mount(HrEventsBlock, { props: { events: EVENTS, pending: 1 }, ...MOUNT })
      expect(w.find('[data-testid="hr-events-heading"]').text()).toContain('Кадровые события: 2')
      expect(w.find('[data-testid="hr-events-pending"]').text()).toContain('ждёт решений: 1')
      expect(w.find('[data-testid="hr-effect-approver-status"]').text()).toBe('автоматически')
      expect(w.find('[data-testid="hr-effect-subject_sessions-status"]').text()).toBe('уйдёт на решение')
      expect(w.find('[data-testid="hr-effect-registry-status"]').text()).toBe('без изменений')
      expect(w.find('[data-testid="hr-event-managers"]').text())
        .toContain('Ковалёв Тимур → Самородский И.')
    })

  it('после применения: судьба ждущего последствия читается из решения', () => {
    const applied = { events: EVENTS, pending: 1, applied: true }
    const skipped = mount(HrEventsBlock, { props: { ...applied,
      decisions: [{ ...DECISION, status: 'skipped' }] }, ...MOUNT })
    expect(skipped.find('[data-testid="hr-effect-subject_sessions-status"]').text()).toBe('решение пропущено')
    const done = mount(HrEventsBlock, { props: { ...applied,
      decisions: [{ ...DECISION, status: 'applied' }] }, ...MOUNT })
    expect(done.find('[data-testid="hr-effect-subject_sessions-status"]').text()).toBe('решение применено')
  })

  it('без права видеть карточки сотрудников ссылки на сессии — текстом', () => {
    signIn(['ROLE_R_AUDIT'])
    const w = mount(HrEventsBlock, { props: { events: EVENTS }, ...MOUNT })
    expect(w.findAll('a')).toHaveLength(0)
    expect(w.text()).toContain('Дзюба Антон — сессия #7')
  })
})

describe('«Заменить во всех местах»', () => {
  const KOVALEV = { id: 4, full_name: 'Ковалёв Тимур' }

  it('окно: превью по сотруднику (запрос с его id), места названы; подтверждение → запрос replace с id',
    async () => {
      api.replacePreview.mockResolvedValue(REPLACE_PREVIEW)
      const w = mount(EmployeeReplaceDialog, { props: { employee: KOVALEV }, ...MOUNT })
      await w.setProps({ visible: true } as never)
      await settle()
      expect(api.replacePreview).toHaveBeenCalledWith(4)
      expect(w.find('[data-testid="replace-hr-events"]').text()).toContain('Утверждающий переназначен')
      expect(w.find('[data-testid="replace-hr-events"]').text()).not.toContain('Аннулированы')
      await w.find('[data-testid="replace-confirm"]').trigger('click')
      await settle()
      expect(ask.mock.calls[0]![0].header).toBe('Заменить во всех местах?')
      expect(api.replace).toHaveBeenCalledWith(4)
      expect(w.emitted('done')?.[0]).toEqual(['Ковалёв Тимур'])
    })

  it('отмена в модалке — без запроса; окно открыто', async () => {
    const w = mount(EmployeeReplaceDialog, { props: { employee: KOVALEV, visible: true }, ...MOUNT })
    await settle()
    ask.mockResolvedValueOnce(null)
    await w.find('[data-testid="replace-confirm"]').trigger('click')
    await settle()
    expect(api.replace).not.toHaveBeenCalled()
    expect(w.find('[data-testid="replace-dialog"]').exists()).toBe(true)
  })

  it('первое открытие — лоадер; повторное для другого сотрудника — новый запрос, без прошлогоднего превью',
    async () => {
      let resolve: (v: HrEvents) => void = () => undefined
      api.replacePreview.mockReturnValueOnce(new Promise<HrEvents>((r) => { resolve = r }))
      const w = mount(EmployeeReplaceDialog, { props: { employee: KOVALEV }, ...MOUNT })
      await w.setProps({ visible: true } as never)
      await flushPromises()
      expect(w.find('[data-testid="replace-loading"]').exists()).toBe(true)
      expect(w.find('[data-testid="replace-confirm"]').attributes('disabled')).toBeDefined()
      resolve(HR)
      await settle()
      expect(w.find('[data-testid="replace-hr-events"]').text()).toContain('Дзюба Антон')
      await w.setProps({ visible: false } as never)
      const dzuba = { id: 3, full_name: 'Дзюба Антон' }
      api.replacePreview.mockResolvedValueOnce({ events: [], pending: 0 })
      await w.setProps({ visible: true, employee: dzuba } as never)
      await settle()
      expect(api.replacePreview).toHaveBeenLastCalledWith(3)
      expect(w.find('[data-testid="replace-empty"]').exists()).toBe(true)
      expect(w.find('[data-testid="replace-hr-events"]').exists()).toBe(false)
    })

  it('сотрудник нигде не стоит: сервер называет событие со всеми местами «без изменений» — окно отвечает «заменять нечего», а не списком нулей',
    async () => {
      // контракт сервера: событие синтетическое и приходит всегда, меняет ли что-то —
      // читается по статусам мест (поймано e2e: окно показывало «Деактивация» с тремя «без изменений»)
      const none = (place: string, place_title: string, summary: string): HrEffect => ({
        place, place_title, mode: 'auto', status: 'none', count: 0, summary,
        refs: [], decision_id: null, result: null })
      api.replacePreview.mockResolvedValue({ events: [{ ...EVENTS[0]!, effects: [
        none('approver', 'Утверждающий сессии', 'Открытых сессий под его утверждением нет'),
        none('registry', 'Реестр версий', 'В реестре ответственных не стоит')] }], pending: 0 })
      const w = mount(EmployeeReplaceDialog, { props: { employee: KOVALEV, visible: true }, ...MOUNT })
      await settle()
      expect(w.find('[data-testid="replace-empty"]').text()).toContain('заменять нечего')
      expect(w.find('[data-testid="replace-hr-events"]').exists()).toBe(false)
      expect(w.find('[data-testid="replace-confirm"]').attributes('disabled')).toBeDefined()
    })

  it('событие в окне названо заменой, а не деактивацией: кадры не меняются', async () => {
    api.replacePreview.mockResolvedValue(REPLACE_PREVIEW)
    const w = mount(EmployeeReplaceDialog, { props: { employee: KOVALEV, visible: true }, ...MOUNT })
    await settle()
    const events = w.find('[data-testid="replace-hr-events"]').text()
    expect(events).toContain('Замена')
    expect(events).toContain('Ковалёв Тимур')
    expect(events).not.toContain('Деактивация')
  })

  it('ошибка применения — инлайн, окно не закрыто', async () => {
    api.replace.mockRejectedValueOnce(new Error('только администратор'))
    const w = mount(EmployeeReplaceDialog, { props: { employee: KOVALEV, visible: true }, ...MOUNT })
    await settle()
    await w.find('[data-testid="replace-confirm"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="replace-action-error"]').text()).toContain('только администратор')
    expect(w.emitted('done')).toBeUndefined()
  })
})

describe('таблица решений — чтение', () => {
  it('в карточке пакета — без колонки пакета, закрытые — с тем, кто и когда', () => {
    const w = mount(HrDecisionsTable, { props: { decisions: [DECISION,
      { ...DECISION, id: 6, status: 'skipped', decided_by: 'Админ', decided_at: AT }],
      showBatch: false }, ...MOUNT })
    expect(w.find('[data-testid="hr-decision-batch"]').exists()).toBe(false)
    expect(w.find('[data-testid="hr-decision-status-6"]').text()).toBe('пропущено')
    expect(w.find('[data-testid="hr-decisions"]').text()).toContain('Админ')
    // закрытого решения — без действий
    expect(w.find('[data-testid="hr-decision-apply-6"]').exists()).toBe(false)
    expect(w.find('[data-testid="hr-decision-skip-6"]').exists()).toBe(false)
  })
})
