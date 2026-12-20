import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount, config, enableAutoUnmount } from '@vue/test-utils'
import { reactive } from 'vue'
import { routeLocationKey } from 'vue-router'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h } from 'vue'
import SelectButton from 'primevue/selectbutton'
import ToggleSwitch from 'primevue/toggleswitch'
import type { HrDecision, HrEffect, HrEvent, HrEvents, HrPlace, IncomingBatch,
  IncomingCard } from '../src/api/endpoints'
import type { ConfirmOptions } from '../src/composables/useAppConfirm'
import { labelFor, pageLabel } from '../src/composables/usePageLabel'

// Разделы «Пакеты импорта» (список → карточка пакета: события с последствиями, решения,
// переходы и аудит по вкладкам), «Решения по событиям» (очередь ручного привода) и
// таблица режимов мест в настройках (change external-hr-events); блок кадровых событий в
// «Заменить во всех местах» из карточки сотрудника (экран импорта — imports.spec.ts).
// Мокается только API-слой и модалка подтверждения; действия проверяются
// «клик → уходящий запрос с конкретными аргументами».
const { ask, api, pushMock, replaceMock, backMock } = vi.hoisted(() => ({
  ask: vi.fn<(options: ConfirmOptions) => Promise<string | null>>(async () => ''),
  pushMock: vi.fn(), replaceMock: vi.fn(), backMock: vi.fn(),
  api: {
    list: vi.fn(), card: vi.fn(), decisions: vi.fn(), decide: vi.fn(), places: vi.fn(),
    putSettings: vi.fn(), replacePreview: vi.fn(), replace: vi.fn(), audit: vi.fn(),
    transitions: vi.fn(),
  },
}))

vi.mock('../src/api/endpoints', () => ({
  incomingApi: { list: api.list, card: api.card },
  hrEventsApi: { places: api.places, decisions: api.decisions, decide: api.decide,
    replacePreview: api.replacePreview, replace: api.replace },
  adminApi: { putSettings: api.putSettings, audit: api.audit },
  statesApi: { catalog: vi.fn(async () => ({ types: [] })), transitions: api.transitions },
  errMsg: (e: unknown) => String((e as Error)?.message || e),
  ORG_UNIT_HEAD_SOURCE: { package: 'из книги', derived: 'выведен', manual: 'назначен у нас' },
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

import IncomingTab from '../src/components/IncomingTab.vue'
import IncomingBatchCard from '../src/components/IncomingBatchCard.vue'
import HrEventsBlock from '../src/components/HrEventsBlock.vue'
import HrDecisionsTab from '../src/components/HrDecisionsTab.vue'
import HrDecisionsTable from '../src/components/HrDecisionsTable.vue'
import HrModesTable from '../src/components/HrModesTable.vue'
import EmployeeReplaceDialog from '../src/components/EmployeeReplaceDialog.vue'
import TransitionsJournal from '../src/components/TransitionsJournal.vue'
import Select from 'primevue/select'
import { useAuth } from '../src/stores/auth'

const AT = '2026-12-19T10:00:00Z'
const BATCHES: IncomingBatch[] = [
  { id: 12, type: 'staff', filename: 'staff.xlsx', status: 'applied', status_label: 'Применён',
    author_email: 'admin@itgri.ru',
    rows_total: 6, rows_ok: 6, rows_errors: 0, conflicts_count: 0,
    created_at: AT, applied_at: AT,
    events: 2, pending: 1, transitions: 4, audit: 3 },
  // одна строка с ошибкой: пакет не готов, применяется только целиком
  { id: 11, type: 'amt', filename: 'amt.xlsx', status: 'draft', status_label: 'Черновик',
    author_email: 'importer@itgri.ru', rows_total: 40, rows_ok: 39, rows_errors: 1,
    conflicts_count: 1, created_at: AT, applied_at: null,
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
const CARD: IncomingCard = { ...BATCHES[0], summary: 'Кадровая матрица: загружено 6, деактивировано 1',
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
  route.query = {}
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
  // замена адреса (вкладка в query) — как настоящий роутер меняет адрес страницы
  replaceMock.mockImplementation(({ query }: { query: Record<string, string> }) => { route.query = query })
  signIn(['ROLE_R_AUDIT', 'ROLE_U_SETTINGS', 'ROLE_V_EMPLOYEE_ANY'])
})

describe('«Пакеты импорта» — список пакетов', () => {
  it('последние пакеты: источник, автор, статус словами, строки, события, ждёт решений, изменения; карточка — действием-значком',
    async () => {
      const w = mount(IncomingTab, MOUNT)
      await settle()
      expect(api.list).toHaveBeenCalledTimes(1)
      // строка — не кнопка (стандарт таблиц): карточка открывается значком, навигация — по id
      await w.find('[data-testid="incoming-open-11"]').trigger('click')
      expect(pushMock).toHaveBeenCalledWith('/admin/incoming/11')
      const table = w.find('[data-testid="incoming-batches-table"]').text()
      for (const text of ['Кадровая матрица · staff.xlsx', 'АМТ-справочник · amt.xlsx',
        'admin@itgri.ru', 'importer@itgri.ru', 'Применён', 'Черновик', '6/6', '39/40',
        'с ошибками 1', 'переходы 4 · аудит 3']) {
        expect(table).toContain(text)
      }
      // ждущих — числом; где их нет — прочерк
      expect(w.find('[data-testid="incoming-pending-12"]').text()).toBe('1')
      expect(w.find('[data-testid="incoming-pending-11"]').exists()).toBe(false)
      // один раздел — одна таблица (заказчик 20.12): очередь решений и режимы мест —
      // другие разделы, здесь их таблиц нет
      expect(w.findAll('.p-datatable')).toHaveLength(1)
      expect(api.decisions).not.toHaveBeenCalled()
      expect(api.places).not.toHaveBeenCalled()
    })

  it('черновик — работа, а не итог: с правом импорта строка ведёт в мастер этого черновика; применённый — в карточку',
    async () => {
      // заказчик 20.12: «черновик лежит в пакетах импорта, то есть в другом отделе» —
      // из реестра черновик открывался пустой карточкой без выхода к работе над ним
      signIn(['ROLE_R_AUDIT', 'ROLE_C_IMPORT'])
      const w = mount(IncomingTab, MOUNT)
      await settle()
      expect(w.find('[data-testid="incoming-open-11"]').exists()).toBe(false)
      await w.find('[data-testid="incoming-continue-11"]').trigger('click')
      expect(pushMock).toHaveBeenCalledWith('/imports/amt/11')
      await w.find('[data-testid="incoming-open-12"]').trigger('click')
      expect(pushMock).toHaveBeenLastCalledWith('/admin/incoming/12')
    })

  it('вкладка живёт в KeepAlive: возврат из карточки на свой адрес перечитывает список, фильтры — на месте',
    async () => {
      // найдено на live 19.12: в карточке тем временем закрыли решение — список стоял старый
      const w = mount(IncomingTab, MOUNT)
      await settle()
      expect(api.list).toHaveBeenCalledTimes(1)
      await w.find('input[data-testid="filter-incoming-q"]').setValue('staff')
      // ушли в карточку пакета — адрес другой, перезагрузки нет
      route.path = '/admin/incoming/12'
      await settle()
      expect(api.list).toHaveBeenCalledTimes(1)
      // вернулись — список перечитан, фильтр не сброшен
      route.path = '/admin/incoming'
      await settle()
      expect(api.list).toHaveBeenCalledTimes(2)
      expect((w.find('input[data-testid="filter-incoming-q"]').element as HTMLInputElement).value)
        .toBe('staff')
    })

  it('поиск и фильтры — на клиенте: по файлу и автору, по типу и статусу', async () => {
    const w = mount(IncomingTab, MOUNT)
    await settle()
    const rows = () => w.findAll('[data-testid^="incoming-open-"]').map((x) => x.attributes('data-testid'))
    expect(rows()).toEqual(['incoming-open-12', 'incoming-open-11'])
    // Select — по подписи фильтра: первый — тип, второй — статус
    await w.find('input[data-testid="filter-incoming-q"]').setValue('IMPORTER')
    expect(rows()).toEqual(['incoming-open-11'])
    await w.find('input[data-testid="filter-incoming-q"]').setValue('')
    await w.find('input[data-testid="filter-incoming-q"]').setValue('staff')
    expect(rows()).toEqual(['incoming-open-12'])
    await w.find('input[data-testid="filter-incoming-q"]').setValue('')
    const selects = w.findAllComponents(Select)
    selects[1]!.vm.$emit('update:modelValue', 'applied')
    await settle()
    expect(rows()).toEqual(['incoming-open-12'])
    selects[1]!.vm.$emit('update:modelValue', 'draft')
    await settle()
    expect(rows()).toEqual(['incoming-open-11'])
    selects[1]!.vm.$emit('update:modelValue', null)
    selects[0]!.vm.$emit('update:modelValue', 'amt')
    await settle()
    expect(rows()).toEqual(['incoming-open-11'])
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

describe('«Решения по событиям» — очередь ручного привода', () => {
  it('ждущие решения — с числом; «Применить» — модалка → запрос с id решения → очередь перечитана',
    async () => {
      route.path = '/admin/hr-decisions'
      const w = mount(HrDecisionsTab, MOUNT)
      await settle()
      expect(w.find('[data-testid="hr-decisions"]').text()).toContain('Ждут решения: 1')
      expect(w.find('[data-testid="hr-decision-batch"]').attributes('data-to')).toBe('/admin/incoming/12')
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
    expect(ask.mock.calls[1]![0].header).toBe('Пропустить решение?')
    expect(api.decide).toHaveBeenCalledWith(5, 'skip')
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

describe('карточка пакета', () => {
  /** вкладка карточки по подписи */
  const tab = (w: ReturnType<typeof mount>, title: string) =>
    w.findAll('[role="tab"]').find((t) => t.text().trim().startsWith(title))!

  it('пакет, события с последствиями, решения — на вкладке «События и решения»; журналы грузятся своими вкладками',
    async () => {
      const w = mount(IncomingBatchCard, { props: { batchId: 12 }, ...MOUNT })
      await settle()
      expect(api.card).toHaveBeenCalledWith(12)
      expect(w.find('[data-testid="incoming-card-title"]').text()).toContain('Пакет #12 — Кадровая матрица')
      const meta = w.find('[data-testid="incoming-card-meta"]').text()
      expect(meta).toContain('staff.xlsx')
      expect(meta).toContain('admin@itgri.ru')
      expect(meta).toContain('переходы 4, аудит 3')
      expect(w.find('[data-testid="incoming-card-summary"]').text()).toContain('загружено 6')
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
      // одна таблица на вкладке; журналы не спрашивались, пока не открыты
      expect(w.findAll('.p-datatable')).toHaveLength(1)
      expect(api.audit).not.toHaveBeenCalled()
      expect(api.transitions).not.toHaveBeenCalled()

      // вкладки называют объём: переходы и аудит — числом
      expect(tab(w, 'Журнал переходов').text()).toContain('4')
      expect(tab(w, 'Аудит').text()).toContain('3')
      await tab(w, 'Журнал переходов').trigger('click')
      await settle()
      expect(replaceMock).toHaveBeenCalledWith({ query: { tab: 'journal' } })
      expect(api.transitions).toHaveBeenCalledWith(expect.objectContaining({ import_batch_id: 12 }))
      expect(w.find('[data-testid="batch-journal"]').isVisible()).toBe(true)
      // lazy: открыта одна вкладка — в DOM одна таблица, остальные не собраны
      expect(w.find('[data-testid="batch-hr-events"]').exists()).toBe(false)
      await tab(w, 'Аудит').trigger('click')
      await settle()
      expect(replaceMock).toHaveBeenLastCalledWith({ query: { tab: 'audit' } })
      expect(api.audit).toHaveBeenCalledWith({ import_batch_id: 12, page_size: 200 })
      expect(w.find('[data-testid="batch-audit"]').isVisible()).toBe(true)
      expect(w.find('[data-testid="batch-journal"]').exists()).toBe(false)
      expect(w.findAll('.p-datatable')).toHaveLength(1)
    })

  it('вкладка из адреса открывается сразу: ?tab=audit грузит аудит, непрошенное не спрашивает', async () => {
    route.query = { tab: 'audit' }
    const w = mount(IncomingBatchCard, { props: { batchId: 12 }, ...MOUNT })
    await settle()
    expect(api.audit).toHaveBeenCalledWith({ import_batch_id: 12, page_size: 200 })
    expect(api.transitions).not.toHaveBeenCalled()
    expect(w.find('[data-testid="batch-audit"]').isVisible()).toBe(true)
    expect(w.find('[data-testid="batch-hr-events"]').exists()).toBe(false)
    expect(tab(w, 'Аудит').attributes('data-p-active')).toBe('true')
  })

  it('фильтры аудита пакета (Т2): действие — выбором, кто/сущность — поиск; снятие возвращает', async () => {
    route.query = { tab: 'audit' }
    api.audit.mockResolvedValueOnce({ items: [
      { id: 1, at: '2026-12-19T10:00:00', user: 'admin@x.ru', entity: 'import_batch',
        entity_id: 12, action: 'apply', before: null, after: { status: 'applied' } },
      { id: 2, at: '2026-12-19T11:00:00', user: 'hr@x.ru', entity: 'org_unit',
        entity_id: 4, action: 'update', before: null, after: null },
    ], total: 2, facets: { entity: {}, action: {} } })
    const w = mount(IncomingBatchCard, { props: { batchId: 12 }, ...MOUNT })
    await settle()
    const table = w.find('[data-testid="batch-audit"]')
    expect(table.findAll('tbody tr')).toHaveLength(2)
    const actionSelect = table.findComponent(Select)
    actionSelect.vm.$emit('update:modelValue', 'apply')
    await settle()
    expect(table.findAll('tbody tr')).toHaveLength(1)
    expect(table.text()).toContain('admin@x.ru')
    actionSelect.vm.$emit('update:modelValue', null)
    await settle()
    await w.find('[data-testid="batch-audit-q"]').setValue('hr@')
    expect(table.findAll('tbody tr')).toHaveLength(1)
    await w.find('[data-testid="batch-audit-q"]').setValue('')
    expect(table.findAll('tbody tr')).toHaveLength(2)
  })

  it('карточка черновика: сказано, что применение не запускалось; с правом импорта — «Продолжить черновик» в мастер, без права — только сказано',
    async () => {
      api.card.mockResolvedValue({ ...BATCHES[1]!, summary: '',
        conflicts: [{ row: 3, error: 'Должность «Аналитик» отсутствует в справочнике' }],
        hr_events: null, decisions: [] })
      const noRight = mount(IncomingBatchCard, { props: { batchId: 11 }, ...MOUNT })
      await settle()
      const said = noRight.find('[data-testid="incoming-card-draft"]')
      expect(said.exists()).toBe(true)
      expect(said.text()).toContain('Пакет ещё черновик — применение не запускалось')
      expect(noRight.find('[data-testid="incoming-card-continue"]').exists()).toBe(false)
      expect(noRight.text()).toMatch(/строка 3:\s+Должность «Аналитик» отсутствует в справочнике/)
      // пустых вкладок журналов у черновика нет — одна вкладка с ошибками проверки
      const draftTabs = noRight.findAll('[role="tab"]')
      expect(draftTabs).toHaveLength(1)
      expect(draftTabs[0]!.text()).toContain('Ошибки проверки: 1')

      signIn(['ROLE_R_AUDIT', 'ROLE_C_IMPORT'])
      const w = mount(IncomingBatchCard, { props: { batchId: 11 }, ...MOUNT })
      await settle()
      await w.find('[data-testid="incoming-card-continue"]').trigger('click')
      expect(pushMock).toHaveBeenCalledWith('/imports/amt/11')

      // истёкший: применение закрыто сроком — сказано прямо, ведёт туда же (мастер объяснит,
      // что загрузить файл заново)
      api.card.mockResolvedValue({ ...BATCHES[1]!, status: 'expired', status_label: 'Истёк',
        summary: '', conflicts: [], hr_events: null, decisions: [] })
      const expired = mount(IncomingBatchCard, { props: { batchId: 11 }, ...MOUNT })
      await settle()
      expect(expired.find('[data-testid="incoming-card-draft"]').text()).toContain('Срок черновика истёк')
      // ошибок нет — вкладок нет вовсе: не о чем
      expect(expired.findAll('[role="tab"]')).toHaveLength(0)
      await expired.find('[data-testid="incoming-card-continue"]').trigger('click')
      expect(pushMock).toHaveBeenLastCalledWith('/imports/amt/11')
    })

  it('стрелки возврата нет: к списку ведёт крошка-родитель каркаса, страница зовёт себя «Пакет #12»',
    async () => {
      // семантика возврата (из списка — назад по истории, по прямой ссылке — к списку)
      // одна на всё приложение и живёт в крошках каркаса — tests/use-back.spec.ts
      pageLabel.value = null
      route.query = {}
      const w = mount(IncomingBatchCard, { props: { batchId: 12 }, ...MOUNT })
      await settle()
      expect(w.find('[data-testid="incoming-back"]').exists()).toBe(false)
      expect(labelFor(route.path)).toBe('Пакет #12')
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

  it('пакет до отслеживания — сказано прямо, журналы всё равно во вкладках', async () => {
    api.card.mockResolvedValue({ ...CARD, hr_events: null, decisions: [], events: 0, pending: 0 })
    const w = mount(IncomingBatchCard, { props: { batchId: 3 }, ...MOUNT })
    await settle()
    expect(w.find('[data-testid="incoming-card-untracked"]').text()).toContain('до отслеживания')
    expect(w.find('[data-testid="incoming-card-decisions"]').exists()).toBe(false)
    expect(w.findComponent(TransitionsJournal).exists()).toBe(false)
    await tab(w, 'Журнал переходов').trigger('click')
    await settle()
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
