import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount, config, enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, reactive } from 'vue'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import Checkbox from 'primevue/checkbox'
import Select from 'primevue/select'
import type { HrEvent, HrEvents, UnitHeadsPreview } from '../src/api/endpoints'
import type { ImportBatchRow, ImportDraft } from '../src/domain/importBatch'
import type { ConfirmOptions } from '../src/composables/useAppConfirm'

// Импорт как quality gate (change external-hr-events, доработка 20.12): выбранный файл
// проверяется — открывается черновик; применяет его только кнопка «Применить» и только
// после подтверждения; исправленный файл заменяет черновик; ошибки выгружаются файлом.
// Мокается только API-слой, роутер и модалка подтверждения; действия проверяются
// «клик → уходящий запрос с конкретными аргументами».
const { ask, api, pushMock, replaceMock, toastAdd } = vi.hoisted(() => ({
  // настоящая модалка без поля ввода резолвится пустой строкой — так и в моке
  ask: vi.fn<(options: ConfirmOptions) => Promise<string | null>>(async () => ''),
  pushMock: vi.fn(), replaceMock: vi.fn(),
  toastAdd: vi.fn(),
  api: {
    list: vi.fn(async (): Promise<ImportBatchRow[]> => []),
    get: vi.fn(),
    preview: vi.fn(async (_type: string, _file: File,
                           _params: { month?: string; replace_of?: number }
    ): Promise<Record<string, unknown> & { batch_id: number }> => ({ batch_id: 5 })),
    apply: vi.fn(async () => ({ summary: 'Кадровая матрица: загружено 6, деактивировано 1' })),
    remove: vi.fn(async () => undefined),
    errorsFile: vi.fn(async () => new Blob(['x'])),
    staffTemplate: vi.fn(async () => new Blob(['t'])),
  },
}))

vi.mock('../src/api/endpoints', () => ({
  importsApi: api,
  errMsg: (e: unknown) => String((e as Error)?.message || e),
  ORG_UNIT_HEAD_SOURCE: { package: 'из книги', derived: 'выведен', manual: 'назначен у нас' },
}))
// память: мок confirm-композабла — отдельно от тестов модалки
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toastAdd }) }))

// адрес страницы импорта: черновик и вкладка — в query, меняются как при переходе
const route = reactive({ path: '/imports', fullPath: '/imports', query: {} as Record<string, string>,
  params: {}, hash: '', name: 'imports', meta: {}, matched: [] })
vi.mock('vue-router', async (original) => ({
  ...await original<typeof import('vue-router')>(),
  useRoute: () => route,
  useRouter: () => ({ push: pushMock, replace: replaceMock, back: vi.fn(),
    currentRoute: { value: route } }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

/** ссылка-стаб с читаемым адресом: строка — как есть, объект (path + query) — JSON */
const LinkStub = defineComponent({
  props: { to: { type: [String, Object], required: true } },
  setup: (props, { slots }) => () => h('a', {
    'data-to': typeof props.to === 'string' ? props.to : JSON.stringify(props.to),
  }, slots.default?.()),
})
const MOUNT = { global: {
  stubs: { teleport: true, RouterLink: LinkStub },
  renderStubDefaultSlot: true,
  directives: { tooltip: {} },
} }

import ImportsView from '../src/views/ImportsView.vue'
import FileControls from '../src/components/FileControls.vue'
import { useAuth } from '../src/stores/auth'

const AT = '2026-12-20T10:00:00Z'
const FILE = new File(['x'], 'staffing.xlsx')
const FILE_2 = new File(['y'], 'staffing-fixed.xlsx')

/** черновик кадровой матрицы без событий: по умолчанию готовый, без ошибок —
 *  применятся все 6 строк; конфликты с номером строки файла — пропущенные строки */
function draftOf(extra: Partial<ImportDraft> = {}): ImportDraft {
  const conflicts = extra.conflicts ?? []
  const skipped = conflicts.filter((c) => typeof c.row === 'number').length
  return {
    id: 5, type: 'staff', filename: 'staffing.xlsx', status: 'draft', status_label: 'Черновик',
    ready: true, rows_total: 6, rows_ok: 6 - skipped, rows_skipped: skipped,
    summary: '', created_at: AT,
    conflicts_count: conflicts.length, conflicts,
    author_email: 'admin@itgri.ru', applied_at: null, replace_of: null, fail_reason: null,
    month: null, preview: [{ row: 2, full_name: 'Лидеров Лид', email: 'lead@itgri.ru' }],
    preview_fields: [{ key: 'row', label: 'Строка' }, { key: 'full_name', label: 'ФИО' },
      { key: 'email', label: 'Email' }],
    report: { pairs: null, to_deactivate: [], unit_heads: null, hr_events: null },
    hr_events: null, ...extra,
  }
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

function button(w: ReturnType<typeof mount>, testid: string) {
  return w.find(`[data-testid="${testid}"]`)
}

/** вкладка — по подписи */
function tab(w: ReturnType<typeof mount>, label: string) {
  return w.findAll('[role="tab"]').find((t) => t.text().includes(label))!
}

function mountImports() {
  return mount(ImportsView, MOUNT)
}

/** экран с выбранным типом; второй Select — тип файла, который проверят */
async function pickType(w: ReturnType<typeof mount>, type = 'staff') {
  w.findComponent(Select).vm.$emit('update:modelValue', type)
  await settle()
}

/** выбранный файл проверен: черновик № 5 открыт */
async function draftScreen(draft: ImportDraft = draftOf()) {
  api.get.mockResolvedValue(draft)
  const w = mountImports()
  await pickType(w)
  w.findComponent(FileControls).vm.$emit('select', FILE)
  await settle(40)
  return w
}

enableAutoUnmount(afterEach)

beforeEach(() => {
  vi.clearAllMocks()
  route.query = {}
  ask.mockResolvedValue('')
  signIn(['ROLE_C_IMPORT', 'ROLE_R_AUDIT', 'ROLE_U_SETTINGS'])
  api.get.mockResolvedValue(draftOf())
  // открытие черновика — переходом: адрес страницы меняется как в настоящем роутере
  pushMock.mockImplementation((arg: unknown) => {
    if (arg && typeof arg === 'object' && 'query' in arg) route.query = (arg as { query: Record<string, string> }).query
  })
})

describe('Импорт данных — загрузка создаёт черновик, ничего не применяя', () => {
  it('выбранный файл проверяется сразу: запрос с типом и файлом, черновик открывается по id и в адресе', async () => {
    const w = mountImports()
    expect(api.preview).not.toHaveBeenCalled()
    expect(button(w, 'import-check').exists()).toBe(false)  // промежуточной кнопки нет
    await pickType(w)
    w.findComponent(FileControls).vm.$emit('select', FILE)
    await settle(40)
    expect(api.preview).toHaveBeenCalledTimes(1)
    expect(api.preview.mock.calls[0]!.slice(0, 2)).toEqual(['staff', FILE])
    expect(api.apply).not.toHaveBeenCalled()
    // черновик открыт: адрес ?draft=5, пакет прочитан по id, шапка называет черновик и файл
    expect(pushMock).toHaveBeenCalledWith({ query: { draft: '5' } })
    expect(api.get).toHaveBeenCalledWith(5)
    expect(w.get('[data-testid="import-draft-title"]').text()).toContain('Черновик #5')
    expect(w.get('[data-testid="import-draft-title"]').text()).toContain('Кадровая матрица — staffing.xlsx')
    expect(w.get('[data-testid="import-status"]').text()).toBe('Черновик')
    expect(w.get('[data-testid="import-verdict"]').text()).toBe('Проверка пройдена: строк — 6, ошибок нет.')
  })

  it('файл не разобран — черновика нет, файл остаётся чипом; «Проверить файл» повторяет проверку', async () => {
    api.preview.mockRejectedValueOnce(new Error('422'))
    const w = mountImports()
    await pickType(w)
    w.findComponent(FileControls).vm.$emit('select', FILE)
    await settle(40)
    expect(w.find('[data-testid^="import-panel-"]').exists()).toBe(false)
    expect(pushMock).not.toHaveBeenCalled()
    expect(button(w, 'import-check').exists()).toBe(true)
    await button(w, 'import-check').trigger('click')
    await settle(40)
    expect(api.preview).toHaveBeenCalledTimes(2)
    expect(pushMock).toHaveBeenCalledWith({ query: { draft: '5' } })
    expect(button(w, 'import-check').exists()).toBe(false)  // проверенный файл снят с чипа
  })

  it('светофор — месячный тип: месяц уходит параметром проверки, если указан', async () => {
    const w = mountImports()
    await pickType(w, 'traffic')
    await w.find('[data-testid="import-month"]').setValue('2026-07')
    w.findComponent(FileControls).vm.$emit('select', new File(['x'], 'lights.xlsx'))
    await settle(40)
    expect(api.preview).toHaveBeenCalledWith('traffic', expect.any(File), { month: '2026-07' })
  })

  it('шаблон кадровой книги — только у кадровой матрицы; клик — запрос шаблона и сохранение файла', async () => {
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:staff')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const w = mountImports()
    expect(button(w, 'import-staff-template').exists()).toBe(false)
    await pickType(w, 'amt')
    expect(button(w, 'import-staff-template').exists()).toBe(false)
    await pickType(w, 'staff')
    expect(button(w, 'import-staff-template').text()).toBe('Шаблон кадровой книги')
    await button(w, 'import-staff-template').trigger('click')
    await settle()
    expect(api.staffTemplate).toHaveBeenCalledTimes(1)
    expect(click.mock.instances[0]).toBeInstanceOf(HTMLAnchorElement)
    expect((click.mock.instances[0] as unknown as HTMLAnchorElement).download).toBe('staff-template.xlsx')
    create.mockRestore()
    click.mockRestore()
  })
})

describe('Импорт данных — проверка черновика', () => {
  it('неготовый черновик: ошибки — таблицей (строка, кто, причина), «Применить» заблокирован, файл ошибок выгружается', async () => {
    const w = await draftScreen(draftOf({ ready: false, rows_ok: 0, rows_skipped: 0, conflicts: [
      { row: 3, fio: 'Грейдов Грей', email: 'grade@itgri.ru', error: 'неизвестный грейд' }] }))
    expect(w.get('[data-testid="import-verdict"]').text())
      .toBe('Не готов к применению: ошибок проверки — 1. Исправьте файл и загрузите заново — этот черновик заменится.')
    const table = w.get('[data-testid="import-conflicts"]').text()
    // кого касается — человек и почта строкой файла
    for (const text of ['Строка', 'Кого касается', 'Причина', '3', 'Грейдов Грей · grade@itgri.ru',
      'неизвестный грейд']) {
      expect(table).toContain(text)
    }
    expect(button(w, 'import-apply').attributes('disabled')).toBeDefined()

    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:errors')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    await button(w, 'import-errors-file').trigger('click')
    await settle()
    expect(api.errorsFile).toHaveBeenCalledWith(5)
    expect((click.mock.instances[0] as unknown as HTMLAnchorElement).download).toBe('errors-5.xlsx')
  })

  it('готовый с пропущенной строкой: вердикт называет, сколько применится и сколько пропущено', async () => {
    const w = await draftScreen(draftOf({ conflicts: [
      { row: 4, fio: 'Нет Такого', error: 'руководитель не найден' }] }))
    expect(w.get('[data-testid="import-verdict"]').text())
      .toBe('Готов к применению: будет применено 5 из 6 строк, пропущено 1 — причины на вкладке «Проверка».')
    expect(button(w, 'import-apply').attributes('disabled')).toBeUndefined()
  })

  it('замечание строку не пропускает: применятся все строки, вердикт называет число замечаний', async () => {
    const w = await draftScreen(draftOf({ conflicts: [
      { row: 'lead@itgri.ru', email: 'lead@itgri.ru', error: 'руководитель не найден: nosuch@example.com' }] }))
    expect(w.get('[data-testid="import-verdict"]').text())
      .toBe('Готов к применению: будет применено 6 строк, с замечаниями — 1 — причины на вкладке «Проверка».')
    expect(button(w, 'import-apply').attributes('disabled')).toBeUndefined()
  })

  it('пустой файл — не готов, вердикт говорит об этом прямо; на вкладке проверки ни одной строки', async () => {
    const w = await draftScreen(draftOf({ ready: false, rows_total: 0, rows_ok: 0, rows_skipped: 0,
      preview: [], preview_fields: [] }))
    expect(w.get('[data-testid="import-verdict"]').text())
      .toBe('В файле нет строк для загрузки — проверьте, что выбран нужный файл и лист.')
    expect(w.get('[data-testid="import-check-clean"]').text()).toBe('В файле не распознано ни одной строки.')
    expect(button(w, 'import-apply').attributes('disabled')).toBeDefined()
  })

  it('вкладка «Данные»: колонки — с подписями с сервера; пропущенная строка и строка с замечанием помечены', async () => {
    const w = await draftScreen(draftOf({
      preview: [{ row: 2, full_name: 'Лидеров Лид', email: 'lead@itgri.ru', levels: ['Отдел Y', 'Группа X'],
        norms: { 'Младший': '3', 'Основной 1': '5' } },
      { row: 3, full_name: 'Грейдов Грей', email: 'grade@itgri.ru', levels: ['Отдел Y'] },
      { row: 4, full_name: 'Менеджеров Мен', email: 'mgr@itgri.ru', levels: [] }],
      preview_fields: [{ key: 'row', label: 'Строка' }, { key: 'full_name', label: 'ФИО' },
        { key: 'email', label: 'Email' }, { key: 'levels', label: 'Подразделение' },
        { key: 'norms', label: 'Нормы' }],
      conflicts: [{ row: 3, fio: 'Грейдов Грей', email: 'grade@itgri.ru', error: 'неизвестный грейд' },
        { row: 'mgr@itgri.ru', error: 'руководитель не найден: nosuch@example.com' }] }))
    await tab(w, 'Данные').trigger('click')
    await settle()
    const table = w.get('[data-testid="import-rows"]')
    expect(table.findAll('th').map((h) => h.text()))
      .toEqual(['Строка', 'ФИО', 'Email', 'Подразделение', 'Нормы'])
    expect(table.text()).toContain('Отдел Y / Группа X')  // путь подразделения — через « / »
    expect(table.text()).toContain('Младший: 3 · Основной 1: 5')  // словарь — не сырым JSON
    expect(table.findAll('.row-mark').map((m) => m.text()))
      .toEqual(['пропущена', 'замечание'])  // третья и четвёртая строки файла
  })

  it('без ошибок проверки — вкладка проверки говорит это прямо', async () => {
    const w = await draftScreen()
    await tab(w, 'Проверка').trigger('click')
    await settle()
    expect(w.get('[data-testid="import-check-clean"]').text()).toBe('Ошибок проверки нет — все строки будут применены.')
  })
})

describe('Импорт данных — проверочный барьер', () => {
  it('«Применить» всегда спрашивает: модалка называет, что применится и что пакет не откатывается; подтверждение — запрос с id',
    async () => {
      const w = await draftScreen()
      await button(w, 'import-apply').trigger('click')
      await settle()
      expect(ask).toHaveBeenCalledTimes(1)
      expect(ask.mock.calls[0]![0]).toMatchObject({ header: 'Применить пакет — Кадровая матрица?', okLabel: 'Применить' })
      expect(ask.mock.calls[0]![0].message).toContain('Строки пакета: будет применено 6 строк.')
      expect(ask.mock.calls[0]![0].message).toContain('После применения пакет не откатывается')
      expect(api.apply).toHaveBeenCalledWith(5, {})
    })

  it('подтверждение пустой строкой (модалка без поля ввода) — запрос уходит; отмена — только null',
    async () => {
      const w = await draftScreen()
      ask.mockResolvedValueOnce('')
      await button(w, 'import-apply').trigger('click')
      await settle()
      expect(api.apply).toHaveBeenCalledWith(5, {})
      ask.mockResolvedValueOnce(null)
      api.apply.mockClear()
      await button(w, 'import-apply').trigger('click')
      await settle()
      expect(api.apply).not.toHaveBeenCalled()
    })

  it('отмена в модалке — импорт не применяется', async () => {
    const w = await draftScreen()
    ask.mockResolvedValueOnce(null)
    await button(w, 'import-apply').trigger('click')
    await settle()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(api.apply).not.toHaveBeenCalled()
  })

  it('после применения пакет перечитан: статус «Применён», сколько применено и пропущено', async () => {
    const w = await draftScreen()
    api.apply.mockResolvedValueOnce({ summary: 'Кадровая матрица: загружено 5' })
    api.get.mockResolvedValue(draftOf({ status: 'applied', status_label: 'Применён',
      applied_at: AT, conflicts: [{ row: 4, fio: 'Нет Такого', error: 'руководитель не найден' }] }))
    await button(w, 'import-apply').trigger('click')
    await settle()
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(w.get('[data-testid="import-status"]').text()).toBe('Применён')
    expect(w.get('[data-testid="import-verdict"]').text())
      .toBe('Пакет применён: применено 5 из 6 строк, пропущено 1 — причины на вкладке «Проверка», файл ошибок — кнопкой там же.')
    expect(toastAdd).toHaveBeenCalledWith({ severity: 'success', summary: 'Пакет применён',
      detail: 'Кадровая матрица: загружено 5', life: 8000 })
    // применённый пакет — без действий: применить повторно нельзя
    expect(button(w, 'import-apply').exists()).toBe(false)
    expect(button(w, 'import-delete').exists()).toBe(false)
  })

  it('отказ применения — пакет перечитан в «Ошибка применения» с причиной; ошибки API не тостятся повторно',
    async () => {
      const w = await draftScreen()
      api.apply.mockRejectedValueOnce(new Error('409'))
      api.get.mockResolvedValue(draftOf({ status: 'failed', status_label: 'Ошибка применения',
        fail_reason: 'ValueError: кривой грейд' }))
      await button(w, 'import-apply').trigger('click')
      await settle()
      expect(api.get).toHaveBeenCalledTimes(2)
      const verdict = w.get('[data-testid="import-verdict"]').text()
      expect(verdict).toContain('изменения откатаны целиком')
      expect(verdict).toContain('ValueError: кривой грейд')
      expect(toastAdd).not.toHaveBeenCalledWith(expect.objectContaining({ severity: 'error' }))
    })
})

describe('Импорт данных — исправление и удаление черновика', () => {
  it('новый файл того же типа заменяет открытый черновик: запрос с replace_of', async () => {
    const w = await draftScreen()
    expect(api.preview.mock.calls[0]![2]).toEqual({})
    w.findComponent(FileControls).vm.$emit('select', FILE_2)
    await settle(40)
    expect(api.preview).toHaveBeenLastCalledWith('staff', FILE_2, { replace_of: 5 })
    // замена — заменой записи истории: заменённый черновик удалён, «назад» из нового
    // ведёт к списку, а не к мёртвой ссылке на прежний
    expect(replaceMock).toHaveBeenLastCalledWith({ query: { draft: '5' } })
    expect(pushMock).toHaveBeenCalledTimes(1)  // только открытие первого черновика
  })

  it('«Загрузить исправленный файл» из черновика — замена этого черновика; файл другого типа — новый черновик',
    async () => {
      const w = await draftScreen()
      // второй блок файлов на странице — в панели черновика
      w.findAllComponents(FileControls)[1]!.vm.$emit('select', FILE_2)
      await settle(40)
      expect(api.preview).toHaveBeenLastCalledWith('staff', FILE_2, { replace_of: 5 })

      await pickType(w, 'amt')
      w.findAllComponents(FileControls)[0]!.vm.$emit('select', new File(['z'], 'amt.xlsx'))
      await settle(40)
      expect(api.preview).toHaveBeenLastCalledWith('amt', expect.any(File), {})
      // другой тип — новый черновик: своя запись истории
      expect(pushMock).toHaveBeenCalledTimes(2)
    })
})

describe('Импорт данных — деактивация отсутствующих в кадровой матрице', () => {
  const WITH_ABSENT = { report: { pairs: null, unit_heads: null, hr_events: null,
    to_deactivate: [{ id: 4, full_name: 'Ковалёв Тимур' }] } }

  it('флаг есть только у кадровой матрицы и только когда в файле кого-то нет; черновик называет отсутствующих',
    async () => {
      const w = await draftScreen()
      expect(w.find('[data-testid="deactivate-missing"]').exists()).toBe(false)
      const w2 = await draftScreen({ ...draftOf(), ...WITH_ABSENT })
      // флаг выключен — отсутствующие названы, но останутся активными
      const line = w2.get('[data-testid="to-deactivate"]')
      expect(line.text()).toContain('Нет в файле (останутся активными): Ковалёв Тимур')
      w2.findComponent(Checkbox).vm.$emit('update:modelValue', true)
      await settle()
      expect(line.text()).toContain('Будут деактивированы: Ковалёв Тимур')
      expect(api.apply).not.toHaveBeenCalled()
    })

  it('применение с флагом — модалка с объектом действия, запрос уходит с deactivate_missing', async () => {
    const w = await draftScreen({ ...draftOf(), ...WITH_ABSENT })
    w.findComponent(Checkbox).vm.$emit('update:modelValue', true)
    await settle()
    await button(w, 'import-apply').trigger('click')
    await settle()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask.mock.calls[0]![0]).toMatchObject({ header: 'Деактивировать отсутствующих?',
      okLabel: 'Деактивировать', danger: true })
    // объект действия — общим блоком «детали»: карточка сотрудника — переходом
    expect(ask.mock.calls[0]![0].details).toEqual([{ label: 'Деактивируются (1):',
      allTo: '/staff?ids=4', items: [{ label: 'Ковалёв Тимур', to: '/staff/4' }] }])
    expect(api.apply).toHaveBeenCalledWith(5, { deactivate_missing: true })
  })

  it('среди деактивируемых ответственный за оценку — модалка объясняет, что будет с его сторонами и заданиями',
    async () => {
      // change competency-assessor-reconfirmation: подтверждённые им стороны уходят на
      // повторное подтверждение, открытые задания отменяются — до нажатия, со ссылками
      const w = await draftScreen({ ...draftOf(), report: { pairs: null, unit_heads: null, hr_events: null,
        to_deactivate: [
          { id: 4, full_name: 'Ковалёв Тимур' },
          { id: 6, full_name: 'Логинов Пётр', assessor: { types: ['soft'], confirmed_sides: 2,
            confirmed_sides_employees: [7, 8], open_assignments: 1, open_assignments_employees: [9] } }] } })
      w.findComponent(Checkbox).vm.$emit('update:modelValue', true)
      await settle()
      await button(w, 'import-apply').trigger('click')
      await settle()
      const question = ask.mock.calls[0]![0]
      expect(question.message).toContain('Ответственные за оценку: Логинов Пётр — '
        + 'подтверждённые им стороны (2) уйдут на повторное подтверждение, оценки сохранены; '
        + 'открытые задания оценки (1) отменятся.')
      expect(question.details).toEqual([
        { label: 'Деактивируются (2):', allTo: '/staff?ids=4,6',
          items: [{ label: 'Ковалёв Тимур', to: '/staff/4' }, { label: 'Логинов Пётр', to: '/staff/6' }] },
        { label: 'Ответственные за оценку:', allTo: undefined,
          items: [{ label: 'Логинов Пётр — soft: сторон на повторное подтверждение 2, заданий 1',
            to: '/staff/6' }] },
        { label: 'Сотрудники сессий, которых затронет (3):', allTo: undefined,
          items: [{ label: 'открыть этих сотрудников →', to: '/staff?ids=7,8,9' }] },
      ])
      expect(api.apply).toHaveBeenCalledWith(5, { deactivate_missing: true })
    })

  it('несколько ответственных — «ими»; без сторон и заданий — сказано прямо, «у них нет»', async () => {
    const noImpact = { confirmed_sides: 0, confirmed_sides_employees: [], open_assignments: 0,
      open_assignments_employees: [] }
    const w = await draftScreen({ ...draftOf(), report: { pairs: null, unit_heads: null, hr_events: null,
      to_deactivate: [
        { id: 4, full_name: 'Ковалёв Тимур', assessor: { types: ['hard'], ...noImpact } },
        { id: 6, full_name: 'Логинов Пётр', assessor: { types: ['soft'], ...noImpact } }] } })
    w.findComponent(Checkbox).vm.$emit('update:modelValue', true)
    await settle()
    await button(w, 'import-apply').trigger('click')
    await settle()
    expect(ask.mock.calls[0]![0].message).toContain('Ответственные за оценку: Ковалёв Тимур, Логинов Пётр — '
      + 'подтверждённых ими сторон в открытых сессиях нет; открытых заданий оценки у них нет.')
  })
})

describe('Импорт данных — удаление черновика', () => {
  it('«Удалить черновик» — модалка → запрос remove с id → панель закрыта', async () => {
    const w = await draftScreen()
    await button(w, 'import-delete').trigger('click')
    await settle()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask.mock.calls[0]![0]).toMatchObject({ header: 'Удалить черновик #5?', okLabel: 'Удалить', danger: true })
    expect(api.remove).toHaveBeenCalledWith(5)
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ summary: 'Черновик удалён' }))
    // по прямой ссылке (истории нет) — возврат к странице без черновика
    expect(pushMock).toHaveBeenCalledWith('/imports')
  })

  it('отмена — без запроса, панель на месте', async () => {
    const w = await draftScreen()
    ask.mockResolvedValueOnce(null)
    await button(w, 'import-delete').trigger('click')
    await settle()
    expect(api.remove).not.toHaveBeenCalled()
    expect(w.find('[data-testid="import-panel-5"]').exists()).toBe(true)
  })
})

// change org-unit-heads: черновик называет последствия для руководителей подразделений
describe('Импорт данных — руководители подразделений в черновике', () => {
  const withHeads = (unitHeads: UnitHeadsPreview) => ({ ...draftOf(), report: {
    pairs: null, to_deactivate: [], hr_events: null, unit_heads: unitHeads } })

  it('пакет меняет руководителей — блок называет поставленных, снятие назначений, невыведенные с причиной и достройки',
    async () => {
      const w = await draftScreen(withHeads({
        set: [{ path: 'Разработка / Backend', source: 'package', employee_id: 11, employee_name: 'Сидоров Сидор' },
          { path: 'Разработка / QA', source: 'derived', employee_id: 12, employee_name: 'Петров Пётр' }],
        clears_manual: [{ path: 'Разработка / Mobile', former_employee_name: 'Иванов Иван',
          new_employee_name: 'Логинов Пётр', new_source: 'derived' }],
        unresolved: [{ path: 'Разработка / Data', reason: 'разные линейные руководители сотрудников: А, Б' }],
        managers_filled: [{ employee_id: 21, employee_name: 'Один', manager_id: 11, manager_name: 'Сидоров Сидор' },
          { employee_id: 22, employee_name: 'Два', manager_id: 12, manager_name: 'Петров Пётр' },
          { employee_id: 23, employee_name: 'Три', manager_id: 12, manager_name: 'Петров Пётр' }],
      }))
      const block = w.get('[data-testid="unit-heads-preview"]')
      expect(block.text()).toContain('Руководители подразделений')
      expect(w.get('[data-testid="unit-heads-set"]').text()).toBe('Станут руководителями (2):')
      expect([...block.findAll('[data-testid="unit-heads-set"] + ul li')].map((li) => li.text()))
        .toEqual(['Разработка / Backend — Сидоров Сидор (из книги)', 'Разработка / QA — Петров Пётр (выведен)'])
      expect(block.text()).toContain('Назначения у нас снимутся (1):')
      expect(block.text()).toContain('Разработка / Mobile: Иванов Иван → Логинов Пётр (выведен)')
      expect(block.text()).toContain('Руководителя не будет (1):')
      expect(block.text()).toContain('Разработка / Data — разные линейные руководители сотрудников: А, Б')
      expect(w.get('[data-testid="unit-heads-filled"]').text())
        .toBe('Линейный руководитель достроится по подразделению: 3 сотрудникам.')
    })

  it('одна достройка — «сотруднику»; нечего менять — блока нет', async () => {
    const w = await draftScreen(withHeads({ set: [], clears_manual: [], unresolved: [], managers_filled: [
      { employee_id: 21, employee_name: 'Один', manager_id: 11, manager_name: 'Сидоров Сидор' }] }))
    expect(w.get('[data-testid="unit-heads-filled"]').text())
      .toBe('Линейный руководитель достроится по подразделению: 1 сотруднику.')
    expect(w.find('[data-testid="unit-heads-set"]').exists()).toBe(false)
  })
})

describe('Импорт данных — кадровые события в черновике', () => {
  const ref = (entity_id: number, employee_id: number, title: string) =>
    ({ entity_type: 'assessment_session', entity_id, employee_id, title })
  const EVENTS: HrEvent[] = [
    { kind: 'deactivated', employee_id: 4, employee_name: 'Ковалёв Тимур', old_manager_id: 2,
      old_manager_name: 'Самородский И.', new_manager_id: null, new_manager_name: '', effects: [
        { place: 'subject_sessions', place_title: 'Сессии деактивированного', mode: 'manual',
          status: 'decision', count: 2, summary: 'Аннулированы: 2 сессии',
          refs: [ref(9, 4, 'Ковалёв Тимур — сессия #9')], decision_id: 5, result: null }] },
    { kind: 'manager_changed', employee_id: 3, employee_name: 'Дзюба Антон', old_manager_id: 4,
      old_manager_name: 'Ковалёв Тимур', new_manager_id: 2, new_manager_name: 'Самородский И.',
      effects: [
        { place: 'approver', place_title: 'Утверждающий сессии', mode: 'auto', status: 'auto',
          count: 1, summary: 'Утверждающий переназначен: 1 сессия', refs: [], decision_id: null,
          result: { sessions: [7] } }] },
  ]
  const withHr = (hr: HrEvents | null, absent = false) => ({ ...draftOf(), report: {
    pairs: null, unit_heads: null, hr_events: hr,
    to_deactivate: absent ? [{ id: 4, full_name: 'Ковалёв Тимур' }] : [] } })

  it('пакет без событий — блока нет', async () => {
    const w = await draftScreen(withHr(null, true))
    expect(w.find('[data-testid="hr-preview"]').exists()).toBe(false)
  })

  it('смена руководителя — всегда; деактивация — только когда пакет пойдёт с деактивацией отсутствующих',
    async () => {
      const w = await draftScreen(withHr({ events: EVENTS, pending: 1 }, true))
      const block = () => w.find('[data-testid="hr-preview"]')
      expect(block().text()).toContain('Дзюба Антон')
      expect(w.find('[data-testid="hr-event-deactivated"]').exists()).toBe(false)
      w.findComponent(Checkbox).vm.$emit('update:modelValue', true)
      await settle()
      expect(w.find('[data-testid="hr-event-deactivated"]').text()).toContain('Ковалёв Тимур')
      expect(w.find('[data-testid="hr-events-pending"]').text()).toContain('ждёт решений: 1')
      // что не сделается само и где это смотреть — ссылками: решения, пакеты
      expect(w.find('[data-testid="hr-decisions-link"]').attributes('data-to')).toBe('/admin/hr-decisions')
      expect(w.find('[data-testid="hr-incoming-link"]').attributes('data-to')).toBe('/admin/incoming')
      // модалка применения считает автоматические места и ждущие решения
      await button(w, 'import-apply').trigger('click')
      await settle()
      expect(ask.mock.calls[0]![0].header).toBe('Деактивировать отсутствующих?')
    })

  it('ссылки на разделы — только тому, кто их видит', async () => {
    signIn(['ROLE_C_IMPORT'])
    const w = await draftScreen(withHr({ events: EVENTS, pending: 1 }))
    expect(w.find('[data-testid="hr-preview"]').exists()).toBe(true)
    expect(w.find('[data-testid="hr-incoming-link"]').exists()).toBe(false)
    expect(w.find('[data-testid="hr-decisions-link"]').exists()).toBe(false)
  })
})

describe('Импорт данных — история импортов', () => {
  const HISTORY = [
    draftOf({ id: 12, status: 'applied', status_label: 'Применён', rows_ok: 6 }),
    draftOf({ id: 11, type: 'amt', filename: 'amt.xlsx', status: 'draft', status_label: 'Черновик',
      rows_total: 40, conflicts_count: 1 }),
    draftOf({ id: 10, status: 'failed', status_label: 'Ошибка применения' }),
  ]

  it('вкладка из адреса: статусы словами, строки, ошибки; открыть — черновик по id в адресе', async () => {
    api.list.mockResolvedValue(HISTORY)
    route.query = { tab: 'history' }
    const w = mountImports()
    await settle()
    const table = w.get('[data-testid="imports-history"]').text()
    for (const text of ['Применён', 'Черновик', 'Ошибка применения', '6/6', 'Кадровая матрица',
      'АМТ-справочник']) {
      expect(table).toContain(text)
    }
    // один раздел — одна таблица: таблица истории на своей вкладке, формы загрузки нет
    expect(w.findAll('.p-datatable')).toHaveLength(1)
    expect(button(w, 'import-upload').exists()).toBe(false)
    await button(w, 'import-open-11').trigger('click')
    expect(pushMock).toHaveBeenCalledWith({ query: { draft: '11' } })
  })

  it('переключение вкладок — заменой записи истории; фильтры — по типу и статусу', async () => {
    api.list.mockResolvedValue(HISTORY)
    replaceMock.mockImplementation(({ query }: { query: Record<string, string> }) => { route.query = query })
    const w = mountImports()
    await settle()
    await tab(w, 'История импортов').trigger('click')
    await settle()
    expect(replaceMock).toHaveBeenCalledWith({ query: { tab: 'history' } })
    const rows = () => w.findAll('[data-testid^="import-open-"]').map((x) => x.attributes('data-testid'))
    expect(rows()).toEqual(['import-open-12', 'import-open-11', 'import-open-10'])
    // форма загрузки размонтирована (lazy): на вкладке только два селекта фильтров
    const selects = w.findAllComponents(Select)
    expect(selects).toHaveLength(2)
    selects[1]!.vm.$emit('update:modelValue', 'draft')
    await settle()
    expect(rows()).toEqual(['import-open-11'])
    await tab(w, 'Загрузка').trigger('click')
    await settle()
    expect(replaceMock).toHaveBeenLastCalledWith({ query: {} })
  })
})
