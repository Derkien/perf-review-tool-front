import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount, config, enableAutoUnmount } from '@vue/test-utils'
import { reactive } from 'vue'
import { routeLocationKey } from 'vue-router'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h } from 'vue'
import ToggleSwitch from 'primevue/toggleswitch'
import type { HrDecision, HrEffect, HrEvent, HrEvents, HrPlace, IncomingBatch,
  IncomingCard } from '../src/api/endpoints'
import type { ConfirmOptions } from '../src/composables/useAppConfirm'

// Раздел «Входящие изменения» (change external-hr-events): список пакетов → карточка
// пакета (события с последствиями, решения, переходы и аудит по ссылке на пакет),
// очередь решений ручного привода, таблица режимов мест; блок кадровых событий в
// предпросмотре импорта; «Заменить во всех местах» из карточки сотрудника.
// Мокается только API-слой и модалка подтверждения; действия проверяются
// «клик → уходящий запрос с конкретными аргументами».
const { ask, api } = vi.hoisted(() => ({
  ask: vi.fn<(options: ConfirmOptions) => Promise<string | null>>(async () => ''),
  api: {
    list: vi.fn(), card: vi.fn(), decisions: vi.fn(), decide: vi.fn(), places: vi.fn(),
    putSettings: vi.fn(), replacePreview: vi.fn(), replace: vi.fn(), audit: vi.fn(),
    transitions: vi.fn(), importsPreview: vi.fn(async () => ({
      batch_id: 5, type: 'staff', rows_total: 6, conflicts: [], preview: [],
      to_deactivate: [] as { id: number; full_name: string }[], hr_events: null as HrEvents | null })),
    importsList: vi.fn(async () => []),
  },
}))

vi.mock('../src/api/endpoints', () => ({
  incomingApi: { list: api.list, card: api.card },
  hrEventsApi: { places: api.places, decisions: api.decisions, decide: api.decide,
    replacePreview: api.replacePreview, replace: api.replace },
  adminApi: { putSettings: api.putSettings, audit: api.audit },
  statesApi: { catalog: vi.fn(async () => ({ types: [] })), transitions: api.transitions },
  importsApi: { list: api.importsList, preview: api.importsPreview, apply: vi.fn() },
  errMsg: (e: unknown) => String((e as Error)?.message || e),
  ORG_UNIT_HEAD_SOURCE: { package: 'из книги', derived: 'выведен', manual: 'назначен у нас' },
}))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import IncomingTab from '../src/components/IncomingTab.vue'
import IncomingBatchCard from '../src/components/IncomingBatchCard.vue'
import HrEventsBlock from '../src/components/HrEventsBlock.vue'
import HrDecisionsTable from '../src/components/HrDecisionsTable.vue'
import HrModesTable from '../src/components/HrModesTable.vue'
import EmployeeReplaceDialog from '../src/components/EmployeeReplaceDialog.vue'
import TransitionsJournal from '../src/components/TransitionsJournal.vue'
import FileControls from '../src/components/FileControls.vue'
import Select from 'primevue/select'
import Checkbox from 'primevue/checkbox'
import ImportsView from '../src/views/ImportsView.vue'
import { useAuth } from '../src/stores/auth'

const AT = '2026-12-19T10:00:00Z'
const BATCHES: IncomingBatch[] = [
  { id: 12, type: 'staff', filename: 'staff.xlsx', status: 'applied', author_email: 'admin@itgri.ru',
    rows_total: 6, rows_ok: 6, conflicts_count: 0, created_at: AT, applied_at: AT,
    events: 2, pending: 1, transitions: 4, audit: 3 },
  { id: 11, type: 'amt', filename: 'amt.xlsx', status: 'preview', author_email: 'importer@itgri.ru',
    rows_total: 40, rows_ok: 0, conflicts_count: 1, created_at: AT, applied_at: null,
    events: 0, pending: 0, transitions: 0, audit: 0 },
]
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
  id: 5, import_batch_id: 12, place: 'subject_sessions', place_title: 'Сессии деактивированного',
  kind: 'deactivated', employee_id: 4, employee_name: 'Ковалёв Тимур', old_manager_id: 2,
  old_manager_name: 'Самородский И.', new_manager_id: null, new_manager_name: '',
  summary: 'Аннулированы причиной «Сотрудник деактивирован»: 2 сессии', count: 2,
  status: 'pending', result: {}, created_at: AT, created_by: 'admin@itgri.ru',
  decided_at: null, decided_by: null,
}
const CARD: IncomingCard = { ...BATCHES[0], summary: 'Кадровая матрица: upsert 6, деактивировано 1',
  conflicts: [], hr_events: HR, decisions: [DECISION] }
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

/** адрес админки теста: вкладка «Входящие изменения»; в тестах меняется как при переходе */
const route = reactive({ path: '/admin/incoming', fullPath: '/admin/incoming', query: {},
  params: {}, hash: '', name: 'incoming', meta: {}, matched: [] })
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
  route.path = '/admin/incoming'
  ask.mockResolvedValue('')
  api.list.mockResolvedValue(BATCHES)
  api.card.mockResolvedValue(CARD)
  api.decisions.mockResolvedValue([DECISION])
  api.decide.mockResolvedValue({ ...DECISION, status: 'applied' })
  api.places.mockResolvedValue(PLACES)
  api.putSettings.mockResolvedValue({})
  api.audit.mockResolvedValue({ items: [], total: 0, facets: { entity: {}, action: {} } })
  api.transitions.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 50, facets: {} })
  api.replacePreview.mockResolvedValue(HR)
  api.replace.mockResolvedValue(HR)
  signIn(['ROLE_R_AUDIT', 'ROLE_U_SETTINGS', 'ROLE_V_EMPLOYEE_ANY'])
})

describe('«Входящие изменения» — список пакетов', () => {
  it('последние пакеты: источник, автор, статус, строки, события, ждёт решений, изменения; пакет — ссылкой в карточку',
    async () => {
      const w = mount(IncomingTab, MOUNT)
      await settle()
      expect(api.list).toHaveBeenCalledTimes(1)
      expect(w.find('[data-testid="incoming-open-12"]').attributes('data-to')).toBe('/admin/incoming/12')
      expect(w.find('[data-testid="incoming-open-11"]').attributes('data-to')).toBe('/admin/incoming/11')
      const table = w.find('[data-testid="incoming-batches-table"]').text()
      for (const text of ['Кадровая матрица · staff.xlsx', 'АМТ-справочник · amt.xlsx',
        'admin@itgri.ru', 'importer@itgri.ru', 'applied', 'preview', '6/6', '0/40',
        'конфликтов 1', 'переходы 4 · аудит 3']) {
        expect(table).toContain(text)
      }
      // ждущих — числом; где их нет — прочерк
      expect(w.find('[data-testid="incoming-pending-12"]').text()).toBe('1')
      expect(w.find('[data-testid="incoming-pending-11"]').exists()).toBe(false)
    })

  it('вкладка живёт в KeepAlive: возврат из карточки на свой адрес перечитывает очередь и список, фильтры — на месте',
    async () => {
      // найдено на live 19.12: очередь «Ждут решения» не появлялась у того, у кого вкладка
      // уже была открыта; в карточке тем временем закрыли решение — список стоял старый
      const w = mount(IncomingTab, MOUNT)
      await settle()
      expect(api.decisions).toHaveBeenCalledTimes(1)
      expect(w.find('[data-testid="incoming-pending"]').exists()).toBe(true)
      await w.find('input[data-testid="filter-incoming-q"]').setValue('staff')
      // ушли в карточку пакета — адрес другой, перезагрузки нет
      route.path = '/admin/incoming/12'
      await settle()
      expect(api.decisions).toHaveBeenCalledTimes(1)
      // вернулись — очередь и список перечитаны, фильтр не сброшен
      api.decisions.mockResolvedValue([])
      route.path = '/admin/incoming'
      await settle()
      expect(api.list).toHaveBeenCalledTimes(2)
      expect(api.decisions).toHaveBeenCalledTimes(2)
      expect(w.find('[data-testid="incoming-pending"]').exists()).toBe(false)
      expect((w.find('input[data-testid="filter-incoming-q"]').element as HTMLInputElement).value)
        .toBe('staff')
    })

  it('поиск и фильтры — на клиенте: по файлу и автору, по типу и статусу', async () => {
    const w = mount(IncomingTab, MOUNT)
    await settle()
    const rows = () => w.findAll('[data-testid^="incoming-open-"]').map((x) => x.attributes('data-to'))
    expect(rows()).toEqual(['/admin/incoming/12', '/admin/incoming/11'])
    // Select — по подписи фильтра: первый — тип, второй — статус
    await w.find('input[data-testid="filter-incoming-q"]').setValue('IMPORTER')
    expect(rows()).toEqual(['/admin/incoming/11'])
    await w.find('input[data-testid="filter-incoming-q"]').setValue('')
    await w.find('input[data-testid="filter-incoming-q"]').setValue('staff')
    expect(rows()).toEqual(['/admin/incoming/12'])
    await w.find('input[data-testid="filter-incoming-q"]').setValue('')
    const selects = w.findAllComponents(Select)
    selects[1]!.vm.$emit('update:modelValue', 'applied')
    await settle()
    expect(rows()).toEqual(['/admin/incoming/12'])
    selects[1]!.vm.$emit('update:modelValue', null)
    selects[0]!.vm.$emit('update:modelValue', 'amt')
    await settle()
    expect(rows()).toEqual(['/admin/incoming/11'])
  })

  it('ошибка загрузки — понятное состояние с «обновить», повторный клик перечитывает', async () => {
    api.list.mockRejectedValueOnce(new Error('500'))
    const w = mount(IncomingTab, MOUNT)
    await settle()
    expect(w.find('[data-testid="incoming-error"]').text()).toContain('Пакеты не загрузились')
    expect(api.list).toHaveBeenCalledTimes(1)
    await w.find('[data-testid="incoming-error"] button').trigger('click')
    await settle()
    expect(api.list).toHaveBeenCalledTimes(2)
    expect(w.find('[data-testid="incoming-error"]').exists()).toBe(false)
  })
})

describe('«Входящие изменения» — очередь решений и режимы', () => {
  it('ждущие решения — сверху с числом; «Применить» — модалка → запрос с id решения → состав перечитан',
    async () => {
      const w = mount(IncomingTab, MOUNT)
      await settle()
      expect(w.find('[data-testid="incoming-pending"]').text()).toContain('Ждут решения: 1')
      expect(w.find('[data-testid="hr-decision-batch"]').attributes('data-to')).toBe('/admin/incoming/12')
      expect(api.list).toHaveBeenCalledTimes(1)
      await w.find('[data-testid="hr-decision-apply-5"]').trigger('click')
      await settle()
      expect(ask).toHaveBeenCalledTimes(1)
      expect(ask.mock.calls[0]![0].header).toBe('Применить решение?')
      expect(api.decide).toHaveBeenCalledWith(5, 'apply')
      // после решения очередь и список (число ждущих у пакета) перечитываются
      expect(api.decisions).toHaveBeenCalledTimes(2)
      expect(api.list).toHaveBeenCalledTimes(2)
    })

  it('«Пропустить» — запрос skip с id; отмена в модалке — без запроса', async () => {
    const w = mount(IncomingTab, MOUNT)
    await settle()
    ask.mockResolvedValueOnce(null)
    await w.find('[data-testid="hr-decision-apply-5"]').trigger('click')
    await settle()
    expect(api.decide).not.toHaveBeenCalled()
    await w.find('[data-testid="hr-decision-skip-5"]').trigger('click')
    await settle()
    expect(ask.mock.calls[1]![0].header).toBe('Пропустить решение?')
    expect(api.decide).toHaveBeenCalledWith(5, 'skip')
  })

  it('решения нет в очереди — блока «Ждут решения» нет', async () => {
    api.decisions.mockResolvedValue([])
    const w = mount(IncomingTab, MOUNT)
    await settle()
    expect(w.find('[data-testid="incoming-pending"]').exists()).toBe(false)
  })

  it('таблица режимов: место → что делает процедура → режим; переключатели — только у переключаемых мест',
    async () => {
      const w = mount(HrModesTable, MOUNT)
      await settle()
      expect(w.findAllComponents(ToggleSwitch)).toHaveLength(2)
      expect(w.find('[data-testid="hr-mode-registry"]').text()).toBe('автоматика')
      expect(w.find('[data-testid="hr-modes-table"]').text()).toContain('Строка реестра остаётся «требует замены»')
    })

  it('смена режима — модалка → запрос настройки со всеми режимами; отмена — без запроса, переключатель на месте',
    async () => {
      const w = mount(HrModesTable, MOUNT)
      await settle()
      ask.mockResolvedValueOnce(null)
      w.findAllComponents(ToggleSwitch)[0]!.vm.$emit('update:modelValue', true)
      await settle()
      expect(api.putSettings).not.toHaveBeenCalled()
      // после отмены переключатель собран заново с состоянием каталога: автоматика
      expect(w.findAllComponents(ToggleSwitch)[0]!.props('modelValue')).toBe(false)
      w.findAllComponents(ToggleSwitch)[0]!.vm.$emit('update:modelValue', true)
      await settle()
      expect(ask.mock.calls[1]![0].header).toBe('Включить ручной привод?')
      expect(api.putSettings).toHaveBeenCalledWith({ hr_event_modes: {
        approver: 'manual', subject_sessions: 'manual' } })
      expect(api.places).toHaveBeenCalledTimes(2) // первая загрузка и после сохранения
    })

  it('без права настроек режимы — только чтение: переключателей нет', async () => {
    signIn(['ROLE_R_AUDIT'])
    const w = mount(HrModesTable, MOUNT)
    await settle()
    expect(w.findAllComponents(ToggleSwitch)).toHaveLength(0)
    expect(w.find('[data-testid="hr-mode-approver"]').text()).toBe('автоматика')
    expect(w.find('[data-testid="hr-mode-subject_sessions"]').text()).toBe('ручной привод')
  })
})

describe('карточка пакета', () => {
  it('пакет, события с последствиями, решения; журналы — фильтром по пакету; сущности — ссылками', async () => {
    const w = mount(IncomingBatchCard, { props: { batchId: 12 }, ...MOUNT })
    await settle()
    expect(api.card).toHaveBeenCalledWith(12)
    expect(api.audit).toHaveBeenCalledWith({ import_batch_id: 12, page_size: 200 })
    expect(api.transitions).toHaveBeenCalledWith(expect.objectContaining({ import_batch_id: 12 }))
    expect(w.find('[data-testid="incoming-back"]').attributes('data-to')).toBe('/admin/incoming')
    expect(w.find('[data-testid="incoming-card-title"]').text()).toContain('Пакет #12 — Кадровая матрица')
    const meta = w.find('[data-testid="incoming-card-meta"]').text()
    expect(meta).toContain('staff.xlsx')
    expect(meta).toContain('admin@itgri.ru')
    expect(meta).toContain('переходы 4, аудит 3')
    expect(w.find('[data-testid="incoming-card-summary"]').text()).toContain('upsert 6')
    expect(w.find('[data-testid="incoming-card-pending"]').text()).toContain('ждёт решений: 1')
    // событие названо, места — с итогом; ждущее решение — своим статусом
    expect(w.find('[data-testid="batch-hr-events"]').text()).toContain('Смена руководителя')
    expect(w.find('[data-testid="hr-effect-approver-status"]').text()).toBe('выполнено')
    expect(w.find('[data-testid="hr-effect-subject_sessions-status"]').text()).toBe('ждёт решения')
    expect(w.find('[data-testid="hr-decision-apply-5"]').exists()).toBe(true)
    // сессии — ссылками (в карточку сотрудника с открытой сессией): по числу ссылок в последствиях
    const links = w.find('[data-testid="batch-hr-events"]').findAll('a')
    expect(links).toHaveLength(4)
    expect(links[0]!.text()).toBe('Дзюба Антон — сессия #7')
    expect(links[0]!.attributes('data-to')).toContain('/staff/3')
    expect(links[0]!.attributes('data-to')).toContain('session')
  })

  it('решение из карточки — запрос с id, карточка перечитана', async () => {
    const w = mount(IncomingBatchCard, { props: { batchId: 12 }, ...MOUNT })
    await settle()
    await w.find('[data-testid="hr-decision-skip-5"]').trigger('click')
    await settle()
    expect(api.decide).toHaveBeenCalledWith(5, 'skip')
    expect(api.card).toHaveBeenCalledTimes(2)
  })

  it('после решения «ждёт решений» в карточке гаснет: счётчик — по текущим решениям, не по снимку пакета', async () => {
    // снимок событий пакета (hr_events.pending) остаётся таким, каким был при применении;
    // найдено по кадру e2e 19.12: решение применено, а блок рапортовал «ждёт решений: 1»
    api.card.mockResolvedValueOnce(CARD).mockResolvedValue({ ...CARD, pending: 0,
      decisions: [{ ...DECISION, status: 'applied', decided_by: 'Админ', decided_at: AT }] })
    const w = mount(IncomingBatchCard, { props: { batchId: 12 }, ...MOUNT })
    await settle()
    const counter = () => w.find('[data-testid="batch-hr-events"] [data-testid="hr-events-pending"]')
    expect(counter().text()).toContain('ждёт решений: 1')
    await w.find('[data-testid="hr-decision-skip-5"]').trigger('click')
    await settle()
    expect(counter().exists()).toBe(false)
    expect(w.find('[data-testid="incoming-card-pending"]').exists()).toBe(false)
    // сводка — запись на момент применения, а не текущее состояние
    expect(w.find('[data-testid="incoming-card-summary"]').text()).toContain('на момент применения')
  })

  it('пакет не загрузился — понятная ошибка', async () => {
    api.card.mockRejectedValueOnce(new Error('404'))
    const w = mount(IncomingBatchCard, { props: { batchId: 99 }, ...MOUNT })
    await settle()
    expect(w.find('[data-testid="incoming-card-error"]').text()).toContain('Пакет #99 не загрузился')
  })

  it('пакет до отслеживания — сказано прямо, журналы всё равно по ссылке', async () => {
    api.card.mockResolvedValue({ ...CARD, hr_events: null, decisions: [], events: 0, pending: 0 })
    const w = mount(IncomingBatchCard, { props: { batchId: 3 }, ...MOUNT })
    await settle()
    expect(w.find('[data-testid="incoming-card-untracked"]').text()).toContain('до отслеживания')
    expect(w.find('[data-testid="incoming-card-decisions"]').exists()).toBe(false)
    expect(w.findComponent(TransitionsJournal).exists()).toBe(true)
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

describe('предпросмотр импорта — блок «Кадровые события»', () => {
  async function screen(hr: HrEvents | null) {
    api.importsPreview.mockResolvedValue({ batch_id: 5, type: 'staff', rows_total: 6,
      conflicts: [], preview: [], to_deactivate: hr ? [{ id: 4, full_name: 'Ковалёв Тимур' }] : [],
      hr_events: hr })
    const w = mount(ImportsView, MOUNT)
    w.findComponent(Select).vm.$emit('update:modelValue', 'staff')
    await settle()
    w.findComponent(FileControls).vm.$emit('select', new File(['x'], 'staff.xlsx'))
    await settle()
    await w.findAll('button').find((b) => b.text().includes('Предпросмотр'))!.trigger('click')
    await settle(40)
    return w
  }

  it('пакет без событий — блока нет', async () => {
    const w = await screen(null)
    expect(w.find('[data-testid="hr-preview"]').exists()).toBe(false)
  })

  it('смена руководителя — всегда; деактивация — только когда пакет пойдёт с деактивацией отсутствующих',
    async () => {
      const w = await screen(HR)
      const block = () => w.find('[data-testid="hr-preview"]')
      expect(block().text()).toContain('Дзюба Антон')
      expect(w.find('[data-testid="hr-event-deactivated"]').exists()).toBe(false)
      expect(w.find('[data-testid="hr-events-pending"]').exists()).toBe(false)
      w.findComponent(Checkbox).vm.$emit('update:modelValue', true)
      await settle()
      expect(w.find('[data-testid="hr-event-deactivated"]').text()).toContain('Ковалёв Тимур')
      expect(w.find('[data-testid="hr-events-pending"]').text()).toContain('ждёт решений: 1')
      expect(w.find('[data-testid="hr-incoming-link"]').attributes('data-to')).toBe('/admin/incoming')
    })

  it('ссылка на раздел — только тому, кто его видит', async () => {
    signIn(['ROLE_C_IMPORT'])
    const w = await screen(HR)
    expect(w.find('[data-testid="hr-preview"]').exists()).toBe(true)
    expect(w.find('[data-testid="hr-incoming-link"]').exists()).toBe(false)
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
