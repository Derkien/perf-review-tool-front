import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount, config, enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, reactive } from 'vue'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import Select from 'primevue/select'
import { createPinia, setActivePinia } from 'pinia'
import FileControls from '../src/components/FileControls.vue'
import ImportBatchTracking from '../src/components/ImportBatchTracking.vue'
import type { HrEvent, HrEvents, UnitHeadsPreview } from '../src/api/endpoints'
import type { ImportBatchRow, ImportChangesPayload, ImportDirection, ImportDraft } from '../src/domain/importBatch'
import type { SchemaChanges } from '../src/domain/importBatch'
import type { ConfirmOptions } from '../src/composables/useAppConfirm'

// Импорт данных (change external-hr-events, доработка 20.12): единый раздел → страница
// типа импорта (загрузка, черновики, пакеты) → мастер (проверка → настройки → что изменится →
// применение → результат). Пакет применяется только целиком и только после подтверждения;
// ошибки маппинга исправляются справочником из мастера; черновик заменяется и пересобирается.
// Мокается только API-слой, роутер и модалка подтверждения; действия проверяются
// «клик → уходящий запрос с конкретными аргументами».
const { ask, api, positions, pushMock, replaceMock, backMock, toastAdd } = vi.hoisted(() => ({
  // настоящая модалка без поля ввода резолвится пустой строкой — так и в моке
  ask: vi.fn<(options: ConfirmOptions) => Promise<string | null>>(async () => ''),
  pushMock: vi.fn(), replaceMock: vi.fn(), backMock: vi.fn(), toastAdd: vi.fn(),
  positions: { create: vi.fn(async (name: string) => ({ id: 9, name, employees: 0, rates: 0 })) },
  api: {
    // рабочий список (Т12): { items, counts }, состояние и статус — параметры сервера
    list: vi.fn(async (_type?: string | null, _status?: string | null, _state?: string):
      Promise<{ items: ImportBatchRow[]; counts: { open: number; closed: number } }> =>
      ({ items: [], counts: { open: 0, closed: 0 } })),
    directions: vi.fn(async (): Promise<ImportDirection[]> => []),
    get: vi.fn(),
    preview: vi.fn(async (_type: string, _file: File,
                           _params: { month?: string; replace_of?: number } = {},
                          ): Promise<Record<string, unknown> & { batch_id?: number }> => ({ batch_id: 5 })),
    apply: vi.fn(async () => ({ summary: 'Кадровая матрица: загружено 6, деактивировано 1' })),
    remove: vi.fn(async () => undefined),
    errorsFile: vi.fn(async () => new Blob(['x'])),
    staffTemplate: vi.fn(async () => new Blob(['t'])),
    amtTemplate: vi.fn(async () => new Blob(['a'])),
    amtBandsTemplate: vi.fn(async () => new Blob(['b'])),
    saveSettings: vi.fn(),
    recheck: vi.fn(),
    schemaExport: vi.fn(async () => new Blob(['s'])),
    audit: vi.fn(async () => ({ items: [] })),
    catalog: vi.fn(async () => ({ types: [] })),
    transitions: vi.fn(async () => ({ items: [], total: 0, facets: {} })),
  },
}))

vi.mock('../src/api/endpoints', () => ({
  importsApi: api,
  positionsApi: positions,
  adminApi: { audit: api.audit },
  statesApi: { catalog: api.catalog, transitions: api.transitions },
  competenciesApi: { schemaExport: api.schemaExport },
  errMsg: (e: unknown) => String((e as Error)?.message || e),
  ORG_UNIT_HEAD_SOURCE: { package: 'из книги', derived: 'выведен', manual: 'назначен у нас' },
}))
// память: мок confirm-композабла — отдельно от тестов модалки
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask }),
}))
vi.mock('../src/composables/useBack', () => ({ useBack: () => backMock }))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))

// адрес: тип импорта — параметр пути, черновик и вкладка — query, меняются как при переходе
const route = reactive({ path: '/imports/staff', fullPath: '/imports/staff',
  query: {} as Record<string, string>, params: { type: 'staff' } as Record<string, string>,
  hash: '', name: 'imports-type', meta: {}, matched: [] })
vi.mock('vue-router', async (original) => ({
  ...await original<typeof import('vue-router')>(),
  useRoute: () => route,
  useRouter: () => ({ push: pushMock, replace: replaceMock, back: vi.fn(),
    currentRoute: { value: route } }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

/** ссылка-стаб с читаемым адресом: строка — как есть, объект (path + query) — JSON;
 *  target/rel — для ссылок, открывающихся соседней вкладкой (Н5) */
const LinkStub = defineComponent({
  props: { to: { type: [String, Object], required: true },
    target: { type: String, default: undefined }, rel: { type: String, default: undefined } },
  setup: (props, { slots }) => () => h('a', {
    'data-to': typeof props.to === 'string' ? props.to : JSON.stringify(props.to),
    target: props.target, rel: props.rel,
  }, slots.default?.()),
})
const MOUNT = { global: {
  stubs: { teleport: true, RouterLink: LinkStub },
  renderStubDefaultSlot: true,
  directives: { tooltip: {} },
} }

import ImportsView from '../src/views/ImportsView.vue'
import ImportDirectionView from '../src/views/ImportDirectionView.vue'
import ImportBatchView from '../src/views/ImportBatchView.vue'
import ImportWizard from '../src/components/ImportWizard.vue'
import { pageLabel, labelFor } from '../src/composables/usePageLabel'
import { useAuth } from '../src/stores/auth'

const AT = '2026-12-20T10:00:00Z'
const FILE = new File(['x'], 'staffing.xlsx')
const FILE_2 = new File(['y'], 'staffing-fixed.xlsx')
const ADMIN = ['ROLE_C_IMPORT', 'ROLE_R_AUDIT', 'ROLE_U_SETTINGS']

/** черновик кадровой матрицы без событий: по умолчанию готовый, без ошибок — применятся все
 *  6 строк; конфликты — строки с ошибками (пакет с ошибкой не готов) */
function draftOf(extra: Partial<ImportDraft> = {}): ImportDraft {
  const conflicts = extra.conflicts ?? []
  const errors = conflicts.filter((c) => typeof c.row === 'number').length
  return {
    id: 5, type: 'staff', filename: 'staffing.xlsx', status: 'draft', status_label: 'Черновик',
    ready: errors === 0, rows_total: 6, rows_ok: 6 - errors, rows_errors: errors,
    summary: '', created_at: AT, updated_at: AT,
    conflicts_count: conflicts.length, conflicts,
    author_email: 'admin@itgri.ru', applied_at: null, replace_of: null, fail_reason: null,
    month: null, preview: [{ row: 2, full_name: 'Лидеров Лид', email: 'lead@itgri.ru' }],
    preview_fields: [{ key: 'row', label: 'Строка' }, { key: 'full_name', label: 'ФИО' },
      { key: 'email', label: 'Email' }],
    report: { pairs: null, to_deactivate: [], unit_heads: null, hr_events: null },
    hr_events: null, changes: null, settings: {}, settings_confirmed: false,
    step: errors ? 'check' : 'settings', ...extra,
  }
}

const GRADE_ERROR = { row: 3, kind: 'grade', value: 'Кривой грейд', fio: 'Грейдов Грей',
  email: 'grade@itgri.ru', error: 'неизвестный грейд «Кривой грейд»' }
const POSITION_ERROR = { row: 4, kind: 'position', value: 'Продуктовый дизайнер',
  fio: 'Новиков Ник', email: 'new@example.com', error: 'должность «Продуктовый дизайнер» отсутствует в справочнике должностей' }

function directionOf(type = 'staff', extra: Partial<ImportDirection> = {}): ImportDirection {
  return { type, title: type === 'staff' ? 'Кадровая матрица' : 'Светофор', template: type === 'staff',
    loads: type === 'staff' ? 'Сотрудники: должности, грейды, подразделения' : 'Статусы светофора',
    changes: type === 'staff' ? 'Создаёт и обновляет сотрудников' : 'Записывает показатели светофора',
    draft_ttl_days: 30, drafts: 0, last: null, ...extra }
}

/** вход: права — списком */
function signIn(perms: string[]) {
  setActivePinia(createPinia())
  useAuth().me = { id: 1, email: 'admin@itgri.ru', full_name: 'Админ', role: 'admin',
    roles: ['admin'], permissions: perms, has_subordinates: true } as never
}

async function settle(ms = 20) {
  await flushPromises()
  await new Promise((r) => setTimeout(r, ms))
}

function el(w: ReturnType<typeof mount>, testid: string) {
  return w.find(`[data-testid="${testid}"]`)
}

const wizard = (draft: ImportDraft) => mount(ImportWizard, { props: { draft }, ...MOUNT })

enableAutoUnmount(afterEach)

beforeEach(() => {
  vi.clearAllMocks()
  route.query = {}
  route.params = { type: 'staff' }
  route.path = '/imports/staff'
  pageLabel.value = null
  ask.mockResolvedValue('')
  signIn(ADMIN)
  api.get.mockResolvedValue(draftOf())
  api.directions.mockResolvedValue([directionOf(), directionOf('traffic')])
  // открытие черновика — переходом: адрес страницы меняется как в настоящем роутере
  pushMock.mockImplementation((arg: unknown) => {
    if (arg && typeof arg === 'object' && 'query' in arg) route.query = (arg as { query: Record<string, string> }).query
  })
  replaceMock.mockImplementation((arg: unknown) => {
    if (arg && typeof arg === 'object' && 'query' in arg) route.query = (arg as { query: Record<string, string> }).query
  })
})

describe('Импорт данных — единая таблица раздела (Н.1)', () => {
  /** пакеты всех типов импорта: черновик, истёкший и применённый; другой черновик —
   *  другого типа. Хаб (/imports) — все пакеты; состояние и статус фильтрует сервер
   *  (Т12/D8) — мок отвечает по аргументам, как настоящий */
  async function screen() {
    route.params = {}
    route.path = '/imports'
    const all: ImportBatchRow[] = [
      { ...draftOf({ id: 7, type: 'staff', filename: 'staffing.xlsx' }), step: 'review' },
      { id: 8, type: 'traffic', filename: 'light.xlsx', status: 'expired', status_label: 'Истёк',
        ready: false, rows_total: 3, rows_ok: 0, rows_errors: 0, summary: '', conflicts_count: 0,
        created_at: AT, author_email: 'a@itgri.ru', step: 'closed' },
      { id: 6, type: 'staff', filename: 'done.xlsx', status: 'applied', status_label: 'Применён',
        ready: true, rows_total: 6, rows_ok: 6, rows_errors: 0, summary: 'загружено 6',
        conflicts_count: 0, created_at: AT, author_email: 'a@itgri.ru', step: 'result' },
    ] as ImportBatchRow[]
    api.list.mockImplementation(async (_type?: string | null, status?: string | null,
                                       state?: string) => ({
      items: all.filter((b) => (!status || b.status === status)
        && (!state || state === 'all' || (state === 'closed') === (b.status === 'applied'))),
      counts: { open: 2, closed: 1 },
    }))
    const w = mount(ImportsView, MOUNT)
    await settle()
    return w
  }

  it('Т12/D8: первый запрос state=open, открытые в таблице, применённые — под «Закрытыми»; порядок — ответ сервера', async () => {
    const w = await screen()
    const rows = () => w.findAll('[data-testid="imports-table"] tbody tr')
    expect(api.list).toHaveBeenCalledWith(null, null, 'open')
    expect(rows()).toHaveLength(2)
    // порядок — как отдал сервер (внимания): черновик — первый
    expect(rows()[0].text()).toContain('staffing.xlsx')
    expect(rows()[0].text()).toContain('Кадровая матрица')
    expect(rows()[1].text()).toContain('Светофор')
    expect(rows().map((r) => r.text()).join('')).not.toContain('done.xlsx')
    // плашки состояния — числа сервера (Т9); «Закрытые» — запрос state=closed
    expect(w.find('[data-testid="imports-table-open"]').text()).toBe('Открытые · 2')
    expect(w.find('[data-testid="imports-table-closed"]').text()).toBe('Закрытые · 1')
    await w.find('[data-testid="imports-table-closed"]').trigger('click')
    await settle()
    expect(api.list).toHaveBeenLastCalledWith(null, null, 'closed')
    expect(rows()).toHaveLength(1)
    expect(rows()[0].text()).toContain('done.xlsx')
    // поиск — клиент, по файлу и автору
    await w.find('[data-testid="imports-table-open"]').trigger('click')
    await settle()
    await w.find('[data-testid="imports-q"]').setValue('light')
    expect(rows()).toHaveLength(1)
    expect(rows()[0].text()).toContain('Истёк')
  })

  it('статус-фильтр — серверу (D8), D5: пока держится — открыты все состояния', async () => {
    const w = await screen()
    const rows = () => w.findAll('[data-testid="imports-table"] tbody tr')
    expect(el(w, 'imports-type-filter').exists()).toBe(true)
    expect(el(w, 'imports-status-filter').exists()).toBe(true)
    // «Применён» — спрятанное состояние: фильтр держит state=all и показывает своё
    await el(w, 'imports-status-filter').findComponent(Select).vm.$emit('update:modelValue', 'applied')
    await settle()
    expect(api.list).toHaveBeenLastCalledWith(null, 'applied', 'all')
    expect(rows()).toHaveLength(1)
    expect(rows()[0].text()).toContain('done.xlsx')
    // снятие возвращает «Открытые»
    await el(w, 'imports-status-filter').findComponent(Select).vm.$emit('update:modelValue', null)
    await settle()
    expect(api.list).toHaveBeenLastCalledWith(null, null, 'open')
    expect(rows()).toHaveLength(2)
  })

  it('предвыбранный адресом тип импорта фильтрует таблицу (G07 «список → сущность»): /imports/staff — только staff', async () => {
    await screen()
    // адрес страницы типа импорта: предвыбор — применённый фильтр таблицы
    route.params = { type: 'staff' }
    route.path = '/imports/staff'
    const w2 = mount(ImportsView, MOUNT)
    await settle()
    const rows2 = () => w2.findAll('[data-testid="imports-table"] tbody tr')
    expect(rows2()).toHaveLength(1)
    expect(rows2()[0].text()).toContain('staffing.xlsx')
    // Select типа стоит на предвыборе; фильтр снимается — видны все открытые пакеты
    el(w2, 'imports-type-filter').findComponent(Select).vm.$emit('update:modelValue', null)
    await settle()
    expect(rows2()).toHaveLength(2)
    // действие строки у пакетов своего типа ведёт на страницу пакета
    await w2.find('[data-testid="import-open-7"]').trigger('click')
    expect(pushMock).toHaveBeenCalledWith('/imports/staff/7')
  })

  it('действия — значками: «Продолжить» у черновика ведёт на страницу пакета, у применённого «Открыть» (под «Закрытыми»), у истёкшего «Пересобрать»', async () => {
    const w = await screen()
    const cont = el(w, 'import-open-7')
    expect(cont.attributes('aria-label')).toBe('Продолжить')
    expect(cont.html()).toContain('pi-pencil')
    await cont.trigger('click')
    expect(pushMock).toHaveBeenCalledWith('/imports/staff/7')
    // применённый — закрытое состояние (Т12): под «Закрытыми» с действием «Открыть»
    expect(el(w, 'import-open-6').exists()).toBe(false)
    await w.find('[data-testid="imports-table-closed"]').trigger('click')
    await settle()
    const open = el(w, 'import-open-6')
    expect(open.attributes('aria-label')).toBe('Открыть')
    expect(el(w, 'import-rebuild-6').exists()).toBe(false)
    await w.find('[data-testid="imports-table-open"]').trigger('click')
    await settle()
    await el(w, 'import-rebuild-8').trigger('click')
    const input = w.find('[data-testid="import-rebuild-input"]')
    Object.defineProperty(input.element, 'files', { value: [FILE_2], configurable: true })
    await input.trigger('change')
    await settle(40)
    expect(api.preview).toHaveBeenCalledWith('traffic', FILE_2, { replace_of: 8 })
    expect(pushMock).toHaveBeenCalledWith('/imports/traffic/5')
  })

  it('без права импорта: загрузки нет, «Продолжить» и «Пересобрать» нет — только таблица и «Открыть»', async () => {
    signIn(['ROLE_R_AUDIT'])
    const w = await screen()
    expect(w.findComponent(FileControls).exists()).toBe(false)
    expect(el(w, 'import-open-7').exists()).toBe(false)
    expect(el(w, 'import-rebuild-8').exists()).toBe(false)
    expect(el(w, 'import-open-8').attributes('aria-label')).toBe('Открыть')
  })

  it('прошлый адрес мастера /imports?draft=N — редирект на страницу этого пакета', async () => {
    route.path = '/imports'
    api.get.mockResolvedValue(draftOf({ type: 'traffic' }))
    route.query = { draft: '5' }
    mount(ImportsView, MOUNT)
    await settle()
    expect(replaceMock).toHaveBeenCalledWith({ path: '/imports/traffic/5' })
  })
})

describe('Импорт данных — страница типа импорта (предвыбор)', () => {
  beforeEach(() => {
    api.list.mockResolvedValue({ items: [{ ...draftOf({ id: 7 }), step: 'review' }],
      counts: { open: 1, closed: 0 } })
    api.directions.mockResolvedValue([directionOf(), directionOf('traffic')])
  })

  it('загрузка файла на странице типа импорта: запрос с типом из адреса, черновик открывается по id', async () => {
    const w = mount(ImportDirectionView, MOUNT)
    await settle()
    expect(el(w, 'imports-title').text()).toBe('Импорт данных')
    // тип предвыбран адресом; подпись страницы — для крошек
    expect(labelFor('/imports/staff')).toBe('Кадровая матрица')
    w.findComponent(FileControls).vm.$emit('select', FILE)
    await settle(40)
    expect(api.preview).toHaveBeenCalledWith('staff', FILE, {})
    // проверенный файл открывается на странице пакета
    expect(pushMock).toHaveBeenCalledWith('/imports/staff/5')
  })

  it('файл не разобран — черновика нет, файл остаётся чипом; «Проверить файл» повторяет проверку', async () => {
    api.preview.mockRejectedValueOnce(new Error('не удалось разобрать файл'))
    const w = mount(ImportDirectionView, MOUNT)
    await settle()
    w.findComponent(FileControls).vm.$emit('select', FILE)
    await settle(40)
    expect(pushMock).not.toHaveBeenCalled()
    expect(el(w, 'import-check').exists()).toBe(true)
    await el(w, 'import-check').trigger('click')
    await settle(40)
    expect(api.preview).toHaveBeenCalledTimes(2)
    expect(pushMock).toHaveBeenCalledWith('/imports/staff/5')
  })

  it('файл схем совпал с активными версиями — черновика нет: диалог «менять нечего» вместо мастера (приказ 22.12)',
    async () => {
      api.preview.mockResolvedValueOnce({ identical: true, type: 'competency-schema', rows_total: 9,
        ready: true, conflicts: [], conflicts_count: 0, month: null, preview: [],
        pairs: [{ type_code: 'hard', specialty: 'backend', items_count: 9, next_version: 3,
          active: true, status: 'unchanged', active_version: 2, active_id: 3 }],
        changes: { create: [], update: [],
          unchanged: [{ type_code: 'hard', specialty: 'backend', items_count: 9,
            active_version: 2, active_id: 3 }] } })
      // тип импорта — из адреса (/imports/<тип>): схема
      route.params = { type: 'competency-schema' }
      route.path = '/imports/competency-schema'
      const w = mount(ImportDirectionView, MOUNT)
      await settle()
      w.findComponent(FileControls).vm.$emit('select', FILE)
      await settle(40)
      expect(api.preview).toHaveBeenCalledWith('competency-schema', FILE, {})
      // перехода в мастер нет — пакета не существует; окно называет совпадение и пару
      expect(pushMock).not.toHaveBeenCalled()
      expect(el(w, 'import-identical-dialog').exists()).toBe(true)
      expect(el(w, 'import-identical-pairs').text()).toContain('backend')
      expect(el(w, 'import-identical-pairs').text()).toContain('активная v2')
      w.unmount()
      route.params = { type: 'staff' }
      route.path = '/imports/staff'
    })

  it('вкладок «Черновики»/«Пакеты» на странице типа импорта нет (Н.1)', async () => {
    const w = mount(ImportDirectionView, MOUNT)
    await settle()
    expect(w.findAll('[role="tab"]')).toHaveLength(0)
    expect(el(w, 'imports-drafts').exists()).toBe(false)
    expect(el(w, 'imports-history').exists()).toBe(false)
  })

  it('шаблон — у кадровой матрицы и справочника АМТ; у светофора нет и месяц — параметром', async () => {
    const w = mount(ImportDirectionView, MOUNT)
    await settle()
    expect(el(w, 'import-staff-template').exists()).toBe(true)
    await el(w, 'import-staff-template').trigger('click')
    expect(api.staffTemplate).toHaveBeenCalledTimes(1)
    w.unmount()
    // справочник АМТ — свой шаблон: листы файла-справочника + инструкция
    route.params = { type: 'amt' }
    route.path = '/imports/amt'
    const a = mount(ImportDirectionView, MOUNT)
    await settle()
    expect(el(a, 'import-staff-template').exists()).toBe(true)
    await el(a, 'import-staff-template').trigger('click')
    expect(api.amtTemplate).toHaveBeenCalledTimes(1)
    a.unmount()
    route.params = { type: 'traffic' }
    route.path = '/imports/traffic'
    const t = mount(ImportDirectionView, MOUNT)
    await settle()
    expect(el(t, 'import-staff-template').exists()).toBe(false)
    expect(el(t, 'import-month').exists()).toBe(true)
    await t.find('[data-testid="import-month"]').setValue('2026-07')
    t.findComponent(FileControls).vm.$emit('select', FILE)
    await settle(40)
    expect(api.preview).toHaveBeenLastCalledWith('traffic', FILE, { month: '2026-07' })
  })

  it('«Шаблон с данными» — по праву на данные (кадры — экспорт, вилки — деньги, АМТ — импорт); клик → запрос с filled', async () => {
    // импортёр без права экспорта кадров заполненной книги не видит (право раньше списка)
    let w = mount(ImportDirectionView, MOUNT)
    await settle()
    expect(el(w, 'import-staff-template').exists()).toBe(true)
    expect(el(w, 'import-staff-template-filled').exists()).toBe(false)
    w.unmount()
    signIn([...ADMIN, 'ROLE_EXPORT_STAFF', 'ROLE_V_AMT_BANDS'])
    w = mount(ImportDirectionView, MOUNT)
    await settle()
    await el(w, 'import-staff-template-filled').trigger('click')
    expect(api.staffTemplate).toHaveBeenLastCalledWith({ filled: true })
    w.unmount()
    route.params = { type: 'amt' }
    route.path = '/imports/amt'
    let a = mount(ImportDirectionView, MOUNT)
    await settle()
    await el(a, 'import-amt-template-filled').trigger('click')
    expect(api.amtTemplate).toHaveBeenLastCalledWith({ filled: true })
    a.unmount()
    route.params = { type: 'amt-bands' }
    route.path = '/imports/amt-bands'
    let b = mount(ImportDirectionView, MOUNT)
    await settle()
    expect(el(b, 'import-staff-template').text()).toContain('Шаблон вилок АМТ')
    await el(b, 'import-amt-bands-template-filled').trigger('click')
    expect(api.amtBandsTemplate).toHaveBeenLastCalledWith({ filled: true })
    b.unmount()
    // без деньги-права заполненные вилки не предлагаются, пустой шаблон — на месте
    signIn(ADMIN)
    b = mount(ImportDirectionView, MOUNT)
    await settle()
    expect(el(b, 'import-staff-template').exists()).toBe(true)
    expect(el(b, 'import-amt-bands-template-filled').exists()).toBe(false)
    b.unmount()
    route.params = { type: 'traffic' }
    route.path = '/imports/traffic'
    const t = mount(ImportDirectionView, MOUNT)
    await settle()
    expect(el(t, 'import-staff-template-filled').exists()).toBe(false)
  })

  it('прежний адрес ?draft=N — редирект на страницу пакета; панели мастера на странице типа нет',
    async () => {
      route.query = { draft: '5' }
      const w = mount(ImportDirectionView, MOUNT)
      await settle(40)
      expect(replaceMock).toHaveBeenCalledWith({ path: '/imports/staff/5' })
      expect(w.findComponent(ImportWizard).exists()).toBe(false)
      expect(el(w, 'import-panel-5').exists()).toBe(false)
    })
})

describe('Импорт данных — страница пакета', () => {
  function batchRoute(id: number, type = 'staff') {
    route.params = { type, id: String(id) }
    route.path = `/imports/${type}/${id}`
  }

  it('черновик — страница «Черновик #N» с мастером: заголовок, meta, подпись крошки; крестика закрытия нет',
    async () => {
      batchRoute(5)
      api.get.mockResolvedValue(draftOf({ step: 'review' }))
      const w = mount(ImportBatchView, MOUNT)
      await settle(40)
      expect(api.get).toHaveBeenCalledWith(5)
      expect(el(w, 'import-draft-title').text()).toBe('Черновик #5')
      // мета называет тип импорта, не «направление» (заказчик 21.12)
      expect(el(w, 'import-draft-meta').text()).toContain('тип импорта «Кадровая матрица»')
      expect(el(w, 'import-draft-meta').text()).toContain('admin@itgri.ru')
      expect(el(w, 'import-panel-5').exists()).toBe(true)
      expect(labelFor('/imports/staff/5')).toBe('Черновик #5')
      // закрытие — не кнопкой: страницу закрывают крошки и «К импорту данных»
      expect(el(w, 'import-draft-close').exists()).toBe(false)
    })

  it('применённый — «Пакет #N», открывается на ступени «Результат»', async () => {
    batchRoute(6)
    api.get.mockResolvedValue(draftOf({ id: 6, status: 'applied', status_label: 'Применён',
      applied_at: AT, rows_ok: 6, summary: 'загружено 6', step: 'result',
      hr_events: { events: [], pending: 0 } as unknown as HrEvents }))
    const w = mount(ImportBatchView, MOUNT)
    await settle(40)
    expect(el(w, 'import-draft-title').text()).toBe('Пакет #6')
    expect(labelFor('/imports/staff/6')).toBe('Пакет #6')
    expect(el(w, 'import-panel-6').exists()).toBe(true)
    expect(el(w, 'import-result-summary').text()).toContain('загружено 6')
    expect(el(w, 'import-delete').exists()).toBe(false)
  })

  it('замена исправленным файлом — preview с replace_of и переход на страницу нового пакета',
    async () => {
      batchRoute(5)
      api.get.mockResolvedValue(draftOf({ conflicts: [GRADE_ERROR] }))
      api.preview.mockResolvedValue({ batch_id: 9 })
      const w = mount(ImportBatchView, MOUNT)
      await settle(40)
      w.findComponent(FileControls).vm.$emit('select', FILE_2)
      await settle(40)
      expect(api.preview).toHaveBeenCalledWith('staff', FILE_2, { replace_of: 5 })
      expect(replaceMock).toHaveBeenCalledWith('/imports/staff/9')
    })

  it('замена файлом, совпавшим с активной версией, — черновик не тронут, окно «менять нечего» (приказ 22.12)',
    async () => {
      batchRoute(5)
      api.get.mockResolvedValue(draftOf({ conflicts: [GRADE_ERROR], type: 'competency-schema' }))
      api.preview.mockResolvedValue({ identical: true, type: 'competency-schema', rows_total: 9,
        ready: true, conflicts: [], conflicts_count: 0, month: null, preview: [],
        pairs: [{ type_code: 'hard', specialty: 'backend', items_count: 9, next_version: 3,
          active: true, status: 'unchanged', active_version: 2, active_id: 3 }],
        changes: { create: [], update: [],
          unchanged: [{ type_code: 'hard', specialty: 'backend', items_count: 9,
            active_version: 2, active_id: 3 }] } })
      const w = mount(ImportBatchView, MOUNT)
      await settle(40)
      w.findComponent(FileControls).vm.$emit('select', FILE_2)
      await settle(40)
      expect(api.preview).toHaveBeenCalledWith('competency-schema', FILE_2, { replace_of: 5 })
      // прежний черновик не заменяется и не удаляется — остаёмся на его странице
      expect(replaceMock).not.toHaveBeenCalled()
      expect(api.remove).not.toHaveBeenCalled()
      expect(el(w, 'import-identical-dialog').exists()).toBe(true)
    })

  it('черновик удалён — возврат в список раздела (заменой записи истории)', async () => {
    batchRoute(5)
    api.get.mockResolvedValue(draftOf())
    const w = mount(ImportBatchView, MOUNT)
    await settle(40)
    await el(w, 'import-delete').trigger('click')
    await settle()
    expect(api.remove).toHaveBeenCalledWith(5)
    expect(replaceMock).toHaveBeenCalledWith('/imports/staff')
  })

  it('читатель аудита: применённый пакет — карточка без мастера (мета, сводка, журнал и аудит)', async () => {
    batchRoute(6)
    signIn(['ROLE_R_AUDIT'])
    // сервер отдаёт карточку метой: без содержимого файла (preview, report, changes)
    api.get.mockResolvedValue(draftOf({ id: 6, status: 'applied', status_label: 'Применён',
      applied_at: AT, rows_ok: 6, summary: 'загружено 6', step: 'result',
      hr_events: { events: [], pending: 0 } as unknown as HrEvents }))
    const w = mount(ImportBatchView, MOUNT)
    await settle(40)
    expect(el(w, 'import-draft-title').text()).toBe('Пакет #6')
    expect(el(w, 'import-summary-audit').text()).toContain('загружено 6')
    expect(w.findComponent(ImportWizard).exists()).toBe(false)
    expect(w.findComponent(ImportBatchTracking).exists()).toBe(true)
  })
})

describe('Мастер импорта — проверка', () => {
  it('неготовый черновик: ошибки — таблицей (строка, кто, значение, причина), дальше проверки не пройти', async () => {
    const d = draftOf({ conflicts: [GRADE_ERROR, POSITION_ERROR] })
    const w = wizard(d)
    await settle()
    expect(el(w, 'import-verdict').text()).toContain('Не готов к применению: строк файла с ошибками — 2')
    const table = el(w, 'import-conflicts')
    expect(table.text()).toContain('Строка')
    expect(table.text()).toContain('Грейдов Грей')
    expect(table.text()).toContain('Кривой грейд')
    expect(table.text()).toContain('неизвестный грейд')
    // ступени дальше проверки закрыты; кнопка «дальше» тоже
    const steps = w.findAll('[data-pc-name="step"]')
    expect(steps.map((s) => s.attributes('data-p-disabled'))).toEqual(
      ['false', 'true', 'true', 'true'])
    expect(el(w, 'import-check-next').attributes('disabled')).toBeDefined()
    expect(w.find('[data-testid="import-apply"]').attributes('disabled')).toBeDefined()
    // поиск — по сотруднику, значению и причине
    await w.find('[data-testid="import-conflicts-q"]').setValue('дизайнер')
    expect(w.findAll('[data-testid="import-conflicts"] tbody tr')).toHaveLength(1)
  })

  it('ошибка маппинга «должность вне справочника»: кнопка в строке создаёт должность и перепроверяет пакет без файла', async () => {
    const ready = draftOf()
    api.recheck.mockResolvedValue(ready)
    const w = wizard(draftOf({ conflicts: [POSITION_ERROR] }))
    await settle()
    await el(w, 'import-conflict-add-position-0').trigger('click')
    await settle()
    expect(positions.create).toHaveBeenCalledWith('Продуктовый дизайнер')
    expect(api.recheck).toHaveBeenCalledWith(5)
    expect(w.emitted('changed')![0]).toEqual([ready])
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ summary: 'Должность добавлена в справочник' }))
  })

  it('без права импорта кнопки справочника нет; грейд — ссылкой на справочник грейдов', async () => {
    const w = wizard(draftOf({ conflicts: [GRADE_ERROR, POSITION_ERROR] }))
    await settle()
    expect(el(w, 'import-conflict-add-position-1').exists()).toBe(true)
    expect(el(w, 'import-conflict-grades-link').attributes('data-to')).toBe('/admin/dictionaries')
    w.unmount()
    signIn(['ROLE_R_AUDIT'])  // без права импорта справочник из мастера не пополняют
    const plain = wizard(draftOf({ conflicts: [POSITION_ERROR] }))
    await settle()
    expect(plain.find('[data-testid^="import-conflict-add-position-"]').exists()).toBe(false)
    expect(positions.create).not.toHaveBeenCalled()
  })

  it('без ошибок проверки — ступень говорит это прямо; распознанные строки — с подписями колонок', async () => {
    const w = wizard(draftOf({ ready: false, step: 'check', settings_confirmed: false }))
    await settle()
    expect(el(w, 'import-check-clean').text()).toContain('Ошибок проверки нет')
    const rows = el(w, 'import-rows')
    expect(rows.text()).toContain('Лидеров Лид')
    expect(rows.text()).toContain('lead@itgri.ru')
    expect(w.find('[data-testid="import-conflicts"]').exists()).toBe(false)
  })

  it('пустой файл — не готов, вердикт говорит об этом прямо; на проверке ни одной строки', async () => {
    const w = wizard(draftOf({ ready: false, rows_total: 0, rows_ok: 0, step: 'check' }))
    await settle()
    expect(el(w, 'import-verdict').text()).toContain('В файле нет строк для загрузки')
    expect(w.find('[data-testid="import-conflicts"]').exists()).toBe(false)
  })

  it('«Скачать ошибки» — файл ошибок пакета сохраняется', async () => {
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:errors')
    const w = wizard(draftOf({ conflicts: [GRADE_ERROR] }))
    await settle()
    await el(w, 'import-errors-file').trigger('click')
    await settle()
    expect(api.errorsFile).toHaveBeenCalledWith(5)
    expect(create).toHaveBeenCalledTimes(1)
    create.mockRestore()
  })

  it('«Загрузить исправленный файл» — замена этого черновика: событие с файлом', async () => {
    const w = wizard(draftOf({ conflicts: [GRADE_ERROR] }))
    await settle()
    w.findComponent(FileControls).vm.$emit('select', FILE_2)
    expect(w.emitted('replace')![0]).toEqual([FILE_2])
  })
})

describe('Мастер импорта — настройки', () => {
  it('готовый черновик открывается на настройках; подтверждение сохраняет настройки на пакете и ведёт к обзору', async () => {
    const reviewed = draftOf({ settings: { deactivate_missing: true }, settings_confirmed: true, step: 'review' })
    api.saveSettings.mockResolvedValue(reviewed)
    const w = wizard(draftOf({ report: { pairs: null, to_deactivate: [{ id: 3, full_name: 'Борисов Борис' }],
      unit_heads: null, hr_events: null } }))
    await settle()
    expect(w.findAll('[data-pc-name="step"]')[1].attributes('data-p-disabled')).toBe('false')
    expect(w.findAll('[data-pc-name="step"]')[2].attributes('data-p-disabled')).toBe('true')
    expect(el(w, 'to-deactivate').text()).toContain('Нет в файле (останутся активными): Борисов Борис')
    await w.find('#deactivate-missing').setValue(true)
    expect(el(w, 'to-deactivate').text()).toContain('Будут деактивированы: Борисов Борис')
    await el(w, 'import-settings-confirm').trigger('click')
    await settle()
    expect(api.saveSettings).toHaveBeenCalledWith(5, { deactivate_missing: true }, true)
    expect(w.emitted('changed')![0]).toEqual([reviewed])
  })

  it('флаг деактивации есть только когда в файле кого-то нет; «назад» — к проверке', async () => {
    const w = wizard(draftOf())
    await settle()
    expect(w.find('[data-testid="deactivate-missing"]').exists()).toBe(false)
    expect(w.find('[data-testid="import-setting-deactivate"]').exists()).toBe(false)
    await el(w, 'import-settings-back').trigger('click')
    expect(w.findAll('[data-pc-name="step"]')[0].attributes('aria-current')).toBe('step')
  })
})

describe('Мастер импорта — что изменится и применение', () => {
  // должность/грейд/подразделение у «изменить» и «деактивировать» — «какими станут»
  // (книга либо текущие) — колонки таблиц обзора и фильтр по подразделению
  const CHANGES = {
    create: [{ row: 2, email: 'nina@example.com', fio: 'Новикова Нина', position: 'Тестировщик',
      grade: 'Основной 2', unit: 'Отдел Z / Команда New' }],
    update: [{ row: 3, id: 4, email: 'emp1@itgri.ru', fio: 'Алёшин Алёша', position: 'Тестировщик',
      grade: 'Основной 2', unit: 'Отдел Z / Команда New',
      fields: [{ field: 'Грейд', old: 'Основной 1', new: 'Основной 2' },
        { field: 'Должность', old: 'Разработчик', new: 'Тестировщик' }] }],
    deactivate: [{ id: 3, fio: 'Борисов Борис', email: 'emp2@itgri.ru', position: 'Аналитик',
      grade: 'Старший 1', unit: 'Отдел А' }],
    new_units: ['Отдел Z / Команда New'],
  }

  function reviewed(extra: Partial<ImportDraft> = {}) {
    return draftOf({ settings: { deactivate_missing: true }, settings_confirmed: true, step: 'review',
      changes: CHANGES, ready: true, ...extra })
  }

  it('обзор — плитки с числами по типам действий, выбор плитки открывает одну таблицу этого типа', async () => {
    const w = wizard(reviewed())
    await settle()
    expect(el(w, 'import-impact-note').text()).toContain('Применение создаст и обновит сотрудников')
    // плитки-сводки с числами; пустой тип приглушён (нажать нельзя)
    expect(el(w, 'changes-chip-create').text()).toContain('Создать · 1')
    expect(el(w, 'changes-chip-update').text()).toContain('Изменить · 1')
    expect(el(w, 'changes-chip-deactivate').text()).toContain('Деактивировать · 1')
    expect(el(w, 'changes-chip-new_units').text()).toContain('Новые подразделения · 1')
    // пустой тип приглушён: виден, но не нажимается
    const noUnits = wizard(reviewed({ changes: { ...CHANGES, new_units: [] } }))
    await settle()
    expect(el(noUnits, 'changes-chip-new_units').attributes('disabled')).toBeDefined()
    expect(el(noUnits, 'changes-chip-new_units').classes()).toContain('off')
    const table = el(w, 'import-changes-table')
    // по умолчанию открыта первая непустая — «Создать»: сотрудник, должность, грейд, подразделение
    expect(table.text()).toContain('Новикова Нина')
    expect(table.text()).toContain('Тестировщик')
    expect(table.text()).toContain('Основной 2')
    expect(table.text()).toContain('Отдел Z / Команда New')
    // «Изменить»: сотрудник — ссылкой на карточку, кем станет (должность, грейд, подразделение)
    // и перечень «поле: было → станет»
    await el(w, 'changes-chip-update').trigger('click')
    expect(table.text()).toContain('Грейд: Основной 1 → Основной 2')
    expect(table.text()).toContain('Должность: Разработчик → Тестировщик')
    expect(table.text()).toContain('Алёшин Алёша')
    expect(table.text()).toContain('Тестировщик')
    expect(table.text()).toContain('Основной 2')
    expect(table.text()).toContain('Отдел Z / Команда New')
    expect(el(w, 'changes-update-link').attributes('data-to')).toBe('/staff/4')
    // фильтр по подразделению — на «Изменить» тоже: варианты по строкам типа, сужает таблицу
    el(w, 'changes-unit').findComponent(Select).vm.$emit('update:modelValue', 'Отдел Z / Команда New')
    await settle()
    expect(w.findAll('[data-testid="import-changes-table"] tbody tr')).toHaveLength(1)
    await el(w, 'changes-chip-deactivate').trigger('click')
    // «Деактивировать»: сотрудник — ссылкой, кем значится, воздействие — словами
    expect(w.find('[data-testid="import-changes-table"]').text()).toContain('Борисов Борис')
    expect(w.find('[data-testid="import-changes-table"]').text()).toContain('Аналитик')
    expect(w.find('[data-testid="import-changes-table"]').text()).toContain('Старший 1')
    expect(w.find('[data-testid="import-changes-table"]').text()).toContain('Отдел А')
    expect(w.find('.review-tabs [role="tabpanel"]').text()).toContain('Доступ приостанавливается')
    // обратный клик по нажатой плитке таблицу не пустит — переключатель с одним выбором
    await el(w, 'changes-chip-deactivate').trigger('click')
    expect(w.find('[data-testid="import-changes-table"]').text()).toContain('Борисов Борис')
    // фильтр по подразделению — и на «Деактивировать»: два человека в разных отделах
    const two = wizard(reviewed({ changes: { ...CHANGES, deactivate: [
      CHANGES.deactivate[0]!,
      { id: 33, fio: 'Второв Виктор', email: 'v@example.com', position: 'Аналитик',
        grade: 'Старший 1', unit: 'Отдел Б' }] } }))
    await settle()
    await el(two, 'changes-chip-deactivate').trigger('click')
    expect(two.findAll('[data-testid="import-changes-table"] tbody tr')).toHaveLength(2)
    two.find('[data-testid="changes-unit"]').findComponent(Select).vm.$emit('update:modelValue', 'Отдел А')
    await settle()
    expect(two.findAll('[data-testid="import-changes-table"] tbody tr')).toHaveLength(1)
    expect(two.find('[data-testid="import-changes-table"]').text()).toContain('Борисов Борис')
    expect(two.find('[data-testid="import-changes-table"]').text()).not.toContain('Второв Виктор')
  })

  it('настройка деактивации выключена — плитки «Деактивировать» нет вовсе', async () => {
    const off = wizard(reviewed({ settings: { deactivate_missing: false },
      changes: { ...CHANGES, deactivate: [{ id: 3, fio: 'Борисов Борис', email: 'e',
        position: 'Аналитик', grade: 'Старший 1', unit: 'Отдел А' }] } }))
    await settle()
    expect(el(off, 'changes-chip-deactivate').exists()).toBe(false)
  })

  it('фильтр по подразделению сужает таблицу «Создать»; поиск по ФИО находит одного из восьмисот', async () => {
    // 800 изменений целыми отделами — обзор в масштабе тысячи строк
    const many = {
      create: CHANGES.create, update: CHANGES.update, deactivate: CHANGES.deactivate,
      new_units: CHANGES.new_units,
    }
    many.update = [...many.update, ...Array.from({ length: 800 }, (_, i) => ({
      row: i + 10, id: i + 100, email: `emp${i}@example.com`, fio: `Сотрудников ${i}`,
      position: 'Тестировщик', grade: 'Основной 2', unit: 'Отдел Z / Команда New',
      fields: [{ field: 'Грейд', old: 'Основной 1', new: 'Основной 2' }] }))]
    const w = wizard(reviewed({ changes: many }))
    await settle()
    await el(w, 'changes-chip-update').trigger('click')
    expect(el(w, 'changes-chip-update').text()).toContain('Изменить · 801')
    // постранично: 20 строк на странице, пагинатор есть
    expect(w.findAll('[data-testid="import-changes-table"] tbody tr')).toHaveLength(20)
    expect(w.find('[data-testid="import-changes-table"] .p-paginator').exists()).toBe(true)
    await w.find('[data-testid="changes-q"]').setValue('Сотрудников 799')
    expect(w.findAll('[data-testid="import-changes-table"] tbody tr')).toHaveLength(1)
    expect(w.findAll('[data-testid="import-changes-table"] tbody tr')[0].text()).toContain('Сотрудников 799')
    // фильтр по подразделению — на «Создать» (там подразделение известно)
    await w.find('[data-testid="changes-q"]').setValue('')
    await el(w, 'changes-chip-create').trigger('click')
    el(w, 'changes-unit').findComponent(Select).vm.$emit('update:modelValue', 'Отдел Z / Команда New')
    await settle()
    expect(w.findAll('[data-testid="import-changes-table"] tbody tr')).toHaveLength(1)
  })

  it('фильтры (Т2): Должность и Грейд — выбором значений колонки, сужают и снимаются', async () => {
    const w = wizard(reviewed({ changes: { ...CHANGES, create: [
      ...CHANGES.create,
      { row: 4, email: 'pavel@example.com', fio: 'Павлов Павел', position: 'Аналитик',
        grade: 'Старший 1', unit: 'Отдел А' },
      { row: 5, email: 'sergey@example.com', fio: 'Сергеев Сергей', position: 'Тестировщик',
        grade: 'Старший 1', unit: 'Отдел Б' },
    ] } }))
    await settle()
    const table = el(w, 'import-changes-table')
    expect(table.findAll('tbody tr')).toHaveLength(3)
    // Должность: перечислимое — выбором значений колонки, снятие возвращает всех
    el(w, 'changes-position').findComponent(Select).vm.$emit('update:modelValue', 'Аналитик')
    await settle()
    expect(table.findAll('tbody tr')).toHaveLength(1)
    expect(table.text()).toContain('Павлов Павел')
    await el(w, 'changes-position').findComponent(Select).vm.$emit('update:modelValue', null)
    expect(table.findAll('tbody tr')).toHaveLength(3)
    // Грейд: то же правило, фильтры работают вместе
    el(w, 'changes-grade').findComponent(Select).vm.$emit('update:modelValue', 'Старший 1')
    await settle()
    expect(table.findAll('tbody tr')).toHaveLength(2)
    el(w, 'changes-position').findComponent(Select).vm.$emit('update:modelValue', 'Аналитик')
    await settle()
    expect(table.text()).toContain('Павлов Павел')
    expect(table.text()).not.toContain('Сергеев Сергей')
  })

  it('«Применить» всегда спрашивает: модалка называет, что применится и что пакет не откатывается; подтверждение — запрос с id', async () => {
    const w = wizard(reviewed({ settings: { deactivate_missing: false }, changes: CHANGES }))
    await settle()
    expect(el(w, 'import-apply').attributes('disabled')).toBeUndefined()
    await el(w, 'import-apply').trigger('click')
    await settle()
    expect(ask).toHaveBeenCalledTimes(1)
    const options = ask.mock.calls[0][0]
    expect(options.header).toContain('Применить пакет — Кадровая матрица')
    expect(options.message).toContain('будет применено 6 строк')
    expect(options.message).toContain('Создать сотрудников: 1, изменить: 1')
    expect(options.message).toContain('не откатывается')
    expect(api.apply).toHaveBeenCalledWith(5)
    expect(w.emitted('changed')).toBeTruthy()
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ summary: 'Пакет применён' }))
  })

  it('отмена в модалке — импорт не применяется', async () => {
    ask.mockResolvedValue(null)
    const w = wizard(reviewed({ settings: { deactivate_missing: false } }))
    await settle()
    await el(w, 'import-apply').trigger('click')
    await settle()
    expect(api.apply).not.toHaveBeenCalled()
  })

  it('настройка деактивации включена — модалка называет объект действия списком со ссылками, запрос уходит', async () => {
    const w = wizard(reviewed({ report: { pairs: null, unit_heads: null, hr_events: null,
      to_deactivate: [{ id: 3, full_name: 'Борисов Борис' }] } }))
    await settle()
    await el(w, 'import-apply').trigger('click')
    await settle()
    const options = ask.mock.calls[0][0]
    expect(options.header).toContain('деактивацией отсутствующих')
    expect(options.okLabel).toBe('Деактивировать')
    expect(options.details![0].label).toBe('Деактивируются (1):')
    expect(options.details![0].items[0]).toEqual({ label: 'Борисов Борис', to: '/staff/3' })
    expect(api.apply).toHaveBeenCalledWith(5)
  })

  it('отказ применения — пакет перечитан; ошибки API не тостятся повторно', async () => {
    api.apply.mockRejectedValueOnce(new Error('применение не удалось'))
    const w = wizard(reviewed({ settings: { deactivate_missing: false } }))
    await settle()
    await el(w, 'import-apply').trigger('click')
    await settle()
    expect(w.emitted('changed')).toBeTruthy()
    expect(toastAdd).not.toHaveBeenCalled()
  })

  it('возврат из обзора — к настройкам; назад к проверке', async () => {
    const w = wizard(reviewed({ settings: { deactivate_missing: false } }))
    await settle()
    await el(w, 'import-review-back').trigger('click')
    expect(w.findAll('[data-pc-name="step"]')[1].attributes('aria-current')).toBe('step')
  })
})

describe('Мастер импорта — закрытые пакеты', () => {
  it('применённый: открывается на результате, итог и журнал с аудитом пакета; без действий черновика', async () => {
    const w = wizard(draftOf({ status: 'applied', status_label: 'Применён', applied_at: AT, rows_ok: 6,
      summary: 'Кадровая матрица: загружено 6, деактивировано 1', step: 'result',
      hr_events: { events: [], pending: 0 } as unknown as HrEvents }))
    await settle()
    expect(el(w, 'import-verdict').text()).toContain('Пакет применён: применено 6 строк')
    expect(el(w, 'import-result-summary').text()).toContain('загружено 6')
    // журнал переходов и аудит — вкладками на ступени результата (то, что давал админский реестр)
    expect(w.findComponent(ImportBatchTracking).exists()).toBe(true)
    expect(el(w, 'import-tracking').text()).toContain('Журнал переходов')
    expect(el(w, 'import-tracking').text()).toContain('Аудит')
    // обзор применённого пакета отсылает к ступени по её настоящему названию (было «Применён»)
    const stepText = w.findAll('[data-pc-name="step"]').map((s) => s.text()).join(' ')
    expect(stepText).toContain('Результат')
    expect(el(w, 'import-impact-note').text()).toContain('на ступени «Результат»')
    expect(w.find('[data-testid="import-apply"]').exists()).toBe(false)
    expect(w.find('[data-testid="import-delete"]').exists()).toBe(false)
    // продолжение работы — «К импорту данных»; кнопки «Карточка пакета» и «Готово» нет
    expect(el(w, 'import-result-card').exists()).toBe(false)
    expect(el(w, 'import-result-done').exists()).toBe(false)
    expect(el(w, 'import-result-back').attributes('data-to')).toBe('/imports')
    expect(el(w, 'import-result-back').text()).toBe('К импорту данных')
    // у пакета без кадровых событий «Решения по событиям» нет (блока «Где посмотреть» нет)
    expect(el(w, 'import-result-where').exists()).toBe(false)
  })

  it('результат пакета с кадровыми событиями: «Где посмотреть» — «Решения по событиям» (именем раздела) с пояснением, что там делать', async () => {
    const events = { events: [{ kind: 'manager_changed', employee_id: 3,
      employee_name: 'Борисов Борис', effects: [] }], pending: 1 } as unknown as HrEvents
    const w = wizard(draftOf({ status: 'applied', status_label: 'Применён', applied_at: AT,
      rows_ok: 6, summary: 'загружено 6', step: 'result', hr_events: events }))
    await settle()
    expect(el(w, 'import-result-where').exists()).toBe(true)
    const link = el(w, 'import-result-decisions')
    expect(link.text()).toBe('Решения по событиям')
    expect(link.attributes('data-to')).toBe('/admin/hr-decisions')
    expect(el(w, 'import-result-where').text())
      .toContain('Что сделать: подтвердить, заменить или пропустить изменения')
  })

  it('результат traffic-пакета: «К импорту данных» ведёт на /imports, блока решений нет', async () => {
    const w = wizard(draftOf({ type: 'traffic', status: 'applied', status_label: 'Применён',
      applied_at: AT, rows_ok: 1, summary: 'загружено 1', step: 'result', hr_events: null }))
    await settle()
    expect(el(w, 'import-result-where').exists()).toBe(false)
    expect(el(w, 'import-result-back').attributes('data-to')).toBe('/imports')
    expect(el(w, 'import-result-back').text()).toBe('К импорту данных')
  })

  it('ошибка применения: причина названа; истёкший: срок назван, действий нет', async () => {
    const failed = wizard(draftOf({ status: 'failed', status_label: 'Ошибка применения', fail_reason: 'взрыв' }))
    await settle()
    expect(el(failed, 'import-verdict').text()).toContain('взрыв')
    expect(failed.find('[data-testid="import-apply"]').exists()).toBe(false)
    failed.unmount()
    const expired = wizard(draftOf({ status: 'expired', status_label: 'Истёк', ready: false, step: 'closed' }))
    await settle()
    expect(el(expired, 'import-verdict').text()).toContain('Срок черновика истёк')
    expect(expired.find('[data-testid="import-delete"]').exists()).toBe(false)
  })

  it('«Удалить черновик» — в шапке мастера, доступна с любой ступени: модалка → запрос remove с id → событие removed; отмена — без запроса', async () => {
    const w = wizard(draftOf())
    await settle()
    // ровно одна кнопка удаления — шапка мастера (строгий e2e-локатор падает на дубле)
    expect(w.findAll('[data-testid="import-delete"]')).toHaveLength(1)
    await el(w, 'import-delete').trigger('click')
    await settle()
    expect(ask.mock.calls[0][0].header).toBe('Удалить черновик #5?')
    expect(api.remove).toHaveBeenCalledWith(5)
    expect(w.emitted('removed')).toBeTruthy()
    w.unmount()
    ask.mockResolvedValue(null)
    const kept = wizard(draftOf())
    await settle()
    await el(kept, 'import-delete').trigger('click')
    await settle()
    expect(api.remove).toHaveBeenCalledTimes(1)
    // удаление — действие над черновиком, а не над ступенью: видно и с обзора последствий
    kept.unmount()
    const onReview = wizard(draftOf({ settings: { deactivate_missing: false },
      settings_confirmed: true, step: 'review' }))
    await settle()
    const del = el(onReview, 'import-delete')
    expect(del.isVisible()).toBe(true)
    await del.trigger('click')
    await settle()
    expect(api.remove).toHaveBeenCalledWith(5)
  })
})

describe('Мастер импорта — обзор «Что изменится» по типам импорта (Н.2)', () => {
  const SCHEMA: SchemaChanges = {
    create: [{ type_code: 'hard', specialty: 'backend', items_count: 4, next_version: 1 }],
    update: [{ type_code: 'soft', specialty: 'frontend', items_count: 12, next_version: 3,
      active_version: 2, active_id: 77,
      diff: { added: [{ category: '', name: 'Новый пункт' }], removed: [{ category: '', name: 'Старый пункт' }],
        changed: [{ category: '', name: 'Код-ревью', changes: ['норма «Стажёр»: 2 → 3'] }] } }],
    unchanged: [{ type_code: 'hard', specialty: 'frontend', items_count: 6, active_version: 4, active_id: 88 }],
  }
  /** готовый черновик схемы: настроек у схем нет — пакет стоит на обзоре */
  function schemaDraft(changes: ImportChangesPayload | null) {
    return { ...draftOf({ type: 'competency-schema', step: 'review', changes }),
      settings_confirmed: false }
  }

  it('схемы: плитки «Создать / Изменить / Не изменится», дифф пунктов, активная версия — ссылкой', async () => {
    const w = wizard(schemaDraft(SCHEMA))
    await settle()
    // черновик схемы открывается сразу на обзоре (Н.4: ступени настроек у схем нет)
    expect(el(w, 'import-step-settings').exists()).toBe(false)
    const table = el(w, 'schema-changes-table')
    expect(el(w, 'schema-changes-chip-create').text()).toContain('Создать · 1')
    expect(el(w, 'schema-changes-chip-update').text()).toContain('Изменить · 1')
    expect(el(w, 'schema-changes-chip-unchanged').text()).toContain('Не изменится · 1')
    expect(table.text()).toContain('backend')
    expect(table.text()).toContain('создастся черновик схемы')
    await el(w, 'schema-changes-chip-update').trigger('click')
    expect(table.text()).toContain('frontend')
    expect(el(w, 'schema-active-link').attributes('data-to')).toBe('/admin/schemas/77')
    expect(table.text()).toContain('1 добавится · 1 снимется · 1 изменится')
    await el(w, 'schema-diff-summary').trigger('click')
    expect(table.text()).toContain('добавится: Новый пункт')
    expect(table.text()).toContain('изменится: Код-ревью — норма «Стажёр»: 2 → 3')
    await el(w, 'schema-changes-chip-unchanged').trigger('click')
    expect(el(w, 'schema-active-link').attributes('data-to')).toBe('/admin/schemas/88')
    expect(table.text()).toContain('менять нечего, версии не будет')
    // колонка «Тип» — фильтр выбором (Т2): перечислимое — Select со снятием
    expect(el(w, 'schema-changes-kind').exists()).toBe(true)
    await el(w, 'schema-changes-chip-update').trigger('click')
    el(w, 'schema-changes-kind').findComponent(Select).vm.$emit('update:modelValue', 'soft')
    await settle()
    expect(table.text()).toContain('frontend')
    expect(table.text()).not.toContain('backend')
    await el(w, 'schema-changes-kind').findComponent(Select).vm.$emit('update:modelValue', null)
    await settle()
    expect(table.text()).toContain('frontend')
  })

  it('флага force у схем больше нет — дубль активной версии не заводится (приказ 22.12)', async () => {
    api.saveSettings.mockResolvedValue(schemaDraft(SCHEMA))
    const w = wizard(schemaDraft(SCHEMA))
    await settle()
    expect(w.find('#schema-force').exists()).toBe(false)
    expect(api.saveSettings).not.toHaveBeenCalled()
  })

  it('модалка применения схем называет пары и флаг; запрос с id', async () => {
    const w = wizard(schemaDraft(SCHEMA))
    await settle()
    await el(w, 'import-apply').trigger('click')
    await settle()
    const options = ask.mock.calls[0][0]
    expect(options.header).toContain('Применить пакет — Шаблон схемы')
    expect(options.message).toContain('создать версии 1, изменить 1')
    expect(api.apply).toHaveBeenCalledWith(5)
  })

  it('справочник АМТ: построчный дифф — «было → станет», ручные правки с пометкой, плашки действий, фильтры',
    async () => {
      const w = wizard(draftOf({ type: 'amt', step: 'review', changes: {
        create: 1, update: 2, unchanged: 1, manual_overwritten: 1, new_positions: [],
        groups: [
          { title: 'Коды должностей АМТ', total: 1, create: 0, update: 1, unchanged: 0,
            manual_overwritten: 0,
            rows: [{ key: '79.1', id: 5, label: '79.1 · Разработка', action: 'update', manual: false,
              fields: [{ field: 'Направление', old: 'C++', new: 'C++ и Go' }] }] },
          { title: 'Уровни должностей', total: 3, create: 1, update: 1, unchanged: 1, manual_overwritten: 1,
            rows: [
              { key: '79.315/с3', id: 7, label: '79.315 · с3 — Профессионал', action: 'update', manual: true,
                fields: [{ field: 'Название', old: 'Правлено руками', new: 'Профессионал' }] },
              { key: '79.1/р3', id: 5, label: '79.1 · р3 — Тимлид', action: 'create', manual: false,
                fields: [{ field: 'Название', old: '', new: 'Тимлид' },
                  { field: 'Описание', old: '', new: 'Ведёт команду' }] },
              { key: '79.1/р1', id: 5, label: '79.1 · р1 — Джун', action: 'unchanged', manual: false,
                fields: [] },
            ] },
          { title: 'Грейды и соответствия', total: 14, rule: 'обновляются по файлу целиком (замена)' },
        ] } as unknown as ImportChangesPayload }))
      await settle()
      const table = el(w, 'dict-changes-table')
      // сводка называет ручную правку к замене (заказчик 23.12: «должно быть показано диф»)
      expect(el(w, 'dict-changes-summary').text()).toContain('ручные правки в 1 записи')
      // по умолчанию открыта плашка «Изменить»: две строки, поля «было → станет», ручная — с пометкой
      expect(table.text()).toContain('79.1 · Разработка')
      expect(table.text()).toContain('Направление: C++ → C++ и Go')
      expect(table.text()).toContain('Название: Правлено руками → Профессионал')
      expect(el(w, 'dict-changes-manual-79.315/с3').text()).toBe('заменится файлом')
      expect(table.text()).not.toContain('Тимлид') // «создастся» — другая плашка
      // запись — ссылка в карточку должности АМТ (Н5)
      expect(el(w, 'dict-changes-link-79.315/с3').attributes('data-to')).toBe('/admin/amt/7')
      // плашки действий с числами (Т9)
      expect(el(w, 'dict-changes-chip-update').text()).toContain('2')
      await el(w, 'dict-changes-chip-create').trigger('click')
      expect(table.text()).toContain('Тимлид')
      expect(table.text()).toContain('Ведёт команду')
      expect(el(w, 'dict-changes-link-79.1/р3').attributes('data-to')).toBe('/admin/amt/5')
      await el(w, 'dict-changes-chip-unchanged').trigger('click')
      expect(table.text()).toContain('совпадает с системой')
      // часть справочника — фильтр выбором (Т2): только уровни
      await el(w, 'dict-changes-chip-update').trigger('click')
      el(w, 'dict-changes-part').findComponent(Select).vm.$emit('update:modelValue', 'Уровни должностей')
      await settle()
      expect(table.text()).not.toContain('79.1 · Разработка')
      expect(table.text()).toContain('79.315 · с3 — Профессионал')
      // признак ручной правки — фильтр выбором (Т2): строка без пометки скрыта
      el(w, 'dict-changes-part').findComponent(Select).vm.$emit('update:modelValue', null)
      el(w, 'dict-changes-manual').findComponent(Select).vm.$emit('update:modelValue', 'manual')
      await settle()
      expect(table.text()).toContain('79.315 · с3 — Профессионал')
      expect(table.text()).not.toContain('79.1 · Разработка')
      // поиск — по записи и по значениям полей
      el(w, 'dict-changes-manual').findComponent(Select).vm.$emit('update:modelValue', null)
      await w.find('[data-testid="dict-changes-q"]').setValue('C++ и Go')
      await settle()
      expect(table.text()).toContain('79.1 · Разработка')
      expect(table.text()).not.toContain('79.315 · с3 — Профессионал')
      // часть без строк — правилом применения под таблицей
      expect(el(w, 'dict-changes-rule').text())
        .toContain('Грейды и соответствия (14) — обновляются по файлу целиком')
    })

  it('справочник АМТ: файл без изменений — «применение ничего не изменит», пустые плашки выключены',
    async () => {
      const w = wizard(draftOf({ type: 'amt-bands', step: 'review', changes: {
        create: 0, update: 0, unchanged: 2, manual_overwritten: 0, new_positions: [],
        groups: [{ title: 'Рыночные вилки АМТ', total: 2, create: 0, update: 0, unchanged: 2,
          manual_overwritten: 0,
          rows: [
            { key: '79.315/с3/Стандартная квалификация', id: 7,
              label: '79.315 · с3 · Стандартная квалификация', action: 'unchanged', manual: false, fields: [] },
            { key: '79.315/с4/Стандартная квалификация', id: 7,
              label: '79.315 · с4 · Стандартная квалификация', action: 'unchanged', manual: false, fields: [] },
          ] }] } as unknown as ImportChangesPayload }))
      await settle()
      const summary = el(w, 'dict-changes-summary').text()
      expect(summary).toContain('применение ничего не изменит')
      expect(summary).not.toContain('ручные правки в')
      // действие без строк — плашка выключена; открыта первая непустая — «Не изменится»
      expect(el(w, 'dict-changes-chip-create').attributes('disabled')).toBeDefined()
      expect(el(w, 'dict-changes-table').text()).toContain('79.315 · с4 · Стандартная квалификация')
      // у вилок одна часть справочника — фильтра части нет
      expect(el(w, 'dict-changes-part').exists()).toBe(false)
      expect(w.find('[data-testid="dict-changes-rule"]').exists()).toBe(false)
    })

  it('светофор: записи месяца — создаётся/обновится, сотрудник ссылкой; поиск и фильтр действия', async () => {
    const w = wizard(draftOf({ type: 'traffic', month: '2026-07', step: 'review', changes: {
      month: '2026-07', create: 1, update: 1,
      rows: [
        { employee_id: 4, fio: 'Алёшин Алёша', value: 3.5, action: 'create' },
        { employee_id: 3, fio: 'Борисов Борис', value: 2.0, action: 'update' },
      ] } as unknown as ImportChangesPayload }))
    await settle()
    const table = el(w, 'snapshot-changes-table')
    expect(table.text()).toContain('Алёшин Алёша')
    expect(table.text()).toContain('создастся')
    expect(table.text()).toContain('обновится')
    expect(table.find('a').attributes('data-to')).toBe('/staff/4')
    await el(w, 'snapshot-changes-action').findComponent(Select).vm.$emit('update:modelValue', 'update')
    expect(table.text()).not.toContain('Алёшин Алёша')
    await el(w, 'snapshot-changes-action').findComponent(Select).vm.$emit('update:modelValue', null)
    await w.find('[data-testid="snapshot-changes-q"]').setValue('Алёшин')
    expect(w.findAll('[data-testid="snapshot-changes-table"] tbody tr')).toHaveLength(1)
  })

  it('история: по сотруднику — что загрузится в цикл, поиск по ФИО', async () => {
    const changes = { matched: 1, rows: [{ employee_id: 4, fio: 'Алёшин Алёша',
      fields: ['грейд: Основной 1 → Ведущий 1', 'оклад: 150000 → 300000'] }] } as unknown as ImportChangesPayload
    const w = wizard(draftOf({ type: 'history', step: 'review', changes }))
    await settle()
    const table = el(w, 'history-changes-table')
    expect(table.text()).toContain('Алёшин Алёша')
    expect(table.text()).toContain('грейд: Основной 1 → Ведущий 1')
    expect(table.text()).toContain('оклад: 150000 → 300000')
    await w.find('[data-testid="history-changes-q"]').setValue('Борисов')
    expect(el(w, 'history-changes-table').text()).not.toContain('Алёшин Алёша')
  })
})

describe('Мастер импорта — руководители подразделений и кадровые события', () => {
  const UNIT_HEADS: UnitHeadsPreview = {
    set: [{ path: 'Отдел Y', source: 'derived', employee_id: 1, employee_name: 'Отделов Олег' }],
    clears_manual: [{ path: 'Отдел Y', former_employee_name: 'Отделов Олег', new_employee_name: 'Тимлидов Тимур', new_source: 'derived' }],
    unresolved: [{ path: 'Отдел Y / Группа Z', reason: 'у сотрудников не указан линейный руководитель' }],
    managers_filled: [{ employee_id: 2, employee_name: 'Диспетчерова Дарья', manager_id: 1, manager_name: 'Отделов Олег' }],
  }
  const EVENT: HrEvent = { kind: 'manager_changed', employee_id: 3, employee_name: 'Борисов Борис',
    old_manager_name: 'Лидеров Лид', new_manager_name: 'Отделов Олег', effects: [] } as unknown as HrEvent

  function reviewed(report: ImportDraft['report']) {
    return draftOf({ settings: { deactivate_missing: false }, settings_confirmed: true, step: 'review', report })
  }

  it('пакет меняет руководителей — таблица «Подразделение — Руководитель — Источник», снятие назначений, невыведенные с причиной и достройки', async () => {
    const w = wizard(reviewed({ pairs: null, to_deactivate: [], unit_heads: UNIT_HEADS, hr_events: null }))
    await settle()
    expect(el(w, 'unit-heads-set').text()).toBe('Станут руководителями (1):')
    const setTable = el(w, 'unit-heads-set-table')
    expect(setTable.text()).toContain('Отдел Y')
    expect(setTable.text()).toContain('Отделов Олег')
    expect(setTable.text()).toContain('выведен')
    // руководитель — карточка сотрудника (Н5): соседняя вкладка, id из строки обзора
    const link = setTable.find('[data-testid="unit-heads-employee"]')
    expect(link.attributes('data-to')).toBe('/staff/1')
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toBe('noopener')
    expect(el(w, 'unit-heads-clears').text()).toBe('Назначения у нас снимутся (1):')
    expect(el(w, 'unit-heads-preview').text()).toContain('Отдел Y: Отделов Олег → Тимлидов Тимур (выведен)')
    expect(el(w, 'unit-heads-unresolved').text()).toBe('Руководителя не будет (1):')
    expect(el(w, 'unit-heads-preview').text()).toContain('Отдел Y / Группа Z — у сотрудников не указан линейный руководитель')
    expect(el(w, 'unit-heads-filled').text()).toContain('1 сотруднику')
  })

  it('нечего менять — блока руководителей и событий нет', async () => {
    const w = wizard(reviewed({ pairs: null, to_deactivate: [],
      unit_heads: { set: [], clears_manual: [], unresolved: [], managers_filled: [] }, hr_events: null }))
    await settle()
    expect(w.find('[data-testid="unit-heads-preview"]').exists()).toBe(false)
    expect(w.find('[data-testid="hr-preview"]').exists()).toBe(false)
  })

  it('кадровые события — таблицей «Сотрудник — Событие — Что произойдёт»; деактивация — только когда настройка включена', async () => {
    const deactivated = { ...EVENT, kind: 'deactivated' } as HrEvent
    const report = { pairs: null, to_deactivate: [], unit_heads: null,
      hr_events: { events: [EVENT, deactivated], pending: 0 } as unknown as HrEvents }
    const off = wizard(reviewed(report))
    await settle()
    const table = el(off, 'hr-events-table')
    expect(el(off, 'hr-events-heading').text()).toContain('Кадровые события: 1')
    expect(table.text()).toContain('Сотрудник')
    expect(table.text()).toContain('Событие')
    expect(table.text()).toContain('Что произойдёт')
    expect(off.findAll('[data-testid="hr-event-manager_changed"]')).toHaveLength(1)
    expect(table.text()).toContain('Борисов Борис')
    expect(table.text()).toContain('Смена руководителя')
    expect(el(off, 'hr-event-managers').text()).toContain('Лидеров Лид → Отделов Олег')
    expect(off.find('[data-testid="hr-event-deactivated"]').exists()).toBe(false)
    off.unmount()
    const on = wizard({ ...reviewed({ ...report, to_deactivate: [{ id: 3, full_name: 'Борисов Борис' }] }),
      settings: { deactivate_missing: true } })
    await settle()
    expect(on.findAll('[data-testid="hr-event-deactivated"]')).toHaveLength(1)
  })

  // --- фильтры таблиц импорта (Т2: текст — поиск, перечислимое — выбор значений) ---

  it('фильтры (Т2): распознанные строки — один поиск по всем колонкам сужает, снятие возвращает', async () => {
    const w = wizard(draftOf({ ready: false, step: 'check', settings_confirmed: false,
      preview: [
        { row: 2, full_name: 'Лидеров Лид', email: 'lead@itgri.ru' },
        { row: 3, full_name: 'Второв Виктор', email: 'vtor@itgri.ru' },
      ] }))
    await settle()
    const rowsTable = el(w, 'import-rows')
    expect(rowsTable.findAll('tbody tr')).toHaveLength(2)
    await el(w, 'import-rows-q').setValue('vtor')
    expect(rowsTable.findAll('tbody tr')).toHaveLength(1)
    expect(rowsTable.text()).toContain('Второв Виктор')
    expect(rowsTable.text()).not.toContain('Лидеров Лид')
    await el(w, 'import-rows-q').setValue('')
    expect(rowsTable.findAll('tbody tr')).toHaveLength(2)
  })

  it('фильтры (Т2): руководители подразделений — поиск по подразделению/руководителю, источник — выбором', async () => {
    const heads: UnitHeadsPreview = {
      set: [
        { path: 'Отдел Y', source: 'derived', employee_id: 1, employee_name: 'Отделов Олег' },
        { path: 'Отдел Z', source: 'manual', employee_id: 2, employee_name: 'Тимлидов Тимур' },
      ],
      clears_manual: [], unresolved: [], managers_filled: [],
    }
    const w = wizard(reviewed({ pairs: null, to_deactivate: [], unit_heads: heads, hr_events: null }))
    await settle()
    const setTable = el(w, 'unit-heads-set-table')
    expect(setTable.findAll('tbody tr')).toHaveLength(2)
    await el(w, 'unit-heads-q').setValue('Отдел Z')
    expect(setTable.findAll('tbody tr')).toHaveLength(1)
    expect(setTable.text()).toContain('Тимлидов Тимур')
    await el(w, 'unit-heads-q').setValue('')
    el(w, 'unit-heads-source-filter').findComponent(Select).vm.$emit('update:modelValue', 'выведен')
    await settle()
    expect(setTable.findAll('tbody tr')).toHaveLength(1)
    expect(setTable.text()).toContain('Отделов Олег')
    el(w, 'unit-heads-source-filter').findComponent(Select).vm.$emit('update:modelValue', null)
    await settle()
    expect(setTable.findAll('tbody tr')).toHaveLength(2)
  })

  it('фильтры (Т2): кадровые события — поиск по ФИО и событие выбором', async () => {
    const second: HrEvent = { kind: 'manager_changed', employee_id: 4, employee_name: 'Аксаков Аркадий',
      old_manager_name: 'Отделов Олег', new_manager_name: 'Тимлидов Тимур', effects: [] } as unknown as HrEvent
    const report = { pairs: null, to_deactivate: [], unit_heads: null,
      hr_events: { events: [EVENT, second], pending: 0 } as unknown as HrEvents }
    const w = wizard(reviewed(report))
    await settle()
    const table = el(w, 'hr-events-table')
    expect(table.findAll('tbody tr')).toHaveLength(2)
    await el(w, 'hr-events-q').setValue('аксаков')
    expect(table.findAll('tbody tr')).toHaveLength(1)
    expect(table.text()).toContain('Аксаков')
    await el(w, 'hr-events-q').setValue('')
    el(w, 'hr-events-kind-filter').findComponent(Select).vm.$emit('update:modelValue', 'deactivated')
    await settle()
    expect(table.findAll('tbody tr')
      .filter((r) => !r.classes().includes('p-datatable-empty-message'))).toHaveLength(0)
    el(w, 'hr-events-kind-filter').findComponent(Select).vm.$emit('update:modelValue', null)
    await settle()
    expect(table.findAll('tbody tr')).toHaveLength(2)
  })

  it('три группы обзора — вкладками: на экране одна таблица, вкладка переключает её', async () => {
    const w = wizard(draftOf({ settings: { deactivate_missing: true }, settings_confirmed: true,
      step: 'review', ready: true,
      report: { pairs: null, to_deactivate: [{ id: 3, full_name: 'Борисов Борис' }],
        unit_heads: UNIT_HEADS, hr_events: { events: [EVENT], pending: 0 } as unknown as HrEvents },
      changes: { create: [{ row: 2, email: 'nina@example.com', fio: 'Новикова Нина', position: null,
        grade: 'Основной 2', unit: 'Отдел Z / Команда New' }],
        update: [], deactivate: [], new_units: [] } }))
    await settle()
    // вкладки обзора — рядом со ступенями мастера, обе ролью tab
    const reviewTabs = w.find('.review-tabs').findAll('[role="tab"]').map((t) => t.text())
    expect(reviewTabs).toEqual(['Действия', 'Руководители подразделений', 'Кадровые события'])
    // активная вкладка — «Действия», остальные таблицы не собраны (lazy)
    expect(el(w, 'import-changes-table').exists()).toBe(true)
    expect(el(w, 'unit-heads-preview').exists()).toBe(false)
    await w.find('.review-tabs').findAll('[role="tab"]')
      .find((t) => t.text() === 'Руководители подразделений')!.trigger('click')
    expect(el(w, 'unit-heads-preview').exists()).toBe(true)
    expect(el(w, 'import-changes-table').exists()).toBe(false)
  })
})
