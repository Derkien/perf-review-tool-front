import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount, config, enableAutoUnmount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import { routeLocationKey } from 'vue-router'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import type { CompanyBandOut, PositionOut } from '../src/api/endpoints'
import { ApiError } from '../src/api/errors'
import { pageLabel } from '../src/composables/usePageLabel'
import type { ConfirmOptions } from '../src/composables/useAppConfirm'

// Раздел «Должности» (change position-dictionaries, приказ 21.12): справочник
// внутренних должностей (список → карточка со СТАВКАМИ — наша вилка + маппинг на
// АМТ + рыночная вилка и «мы vs рынок»). Мокается только API-слой и модалка
// подтверждения; действия проверяются «клик → уходящий запрос с конкретными аргументами».
const { ask, api, pushMock, replaceMock, backMock } = vi.hoisted(() => ({
  ask: vi.fn<(options: ConfirmOptions) => Promise<string | null>>(async () => ''),
  pushMock: vi.fn(), replaceMock: vi.fn(), backMock: vi.fn(),
  api: {
    list: vi.fn(), create: vi.fn(), rename: vi.fn(), remove: vi.fn(),
    companyBands: vi.fn(), createCompanyBand: vi.fn(), patchCompanyBand: vi.fn(),
    removeCompanyBand: vi.fn(),
    amtCodes: vi.fn(), amtBands: vi.fn(), qualifications: vi.fn(), dictItems: vi.fn(),
  },
}))

vi.mock('../src/api/endpoints', () => ({
  positionsApi: {
    list: api.list, create: api.create, rename: api.rename, remove: api.remove,
    companyBands: api.companyBands, createCompanyBand: api.createCompanyBand,
    patchCompanyBand: api.patchCompanyBand, removeCompanyBand: api.removeCompanyBand,
  },
  amtApi: { codes: api.amtCodes, bands: api.amtBands, qualifications: api.qualifications },
  dictionariesApi: { items: api.dictItems },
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

import PositionsTab from '../src/components/PositionsTab.vue'
import { useAuth } from '../src/stores/auth'

const POSITIONS: PositionOut[] = [
  { id: 3, name: 'Разработчик бэкенд', employees: 12, rates: 3,
    amt_codes: [{ code: '79.315', id: 5 }] },
  { id: 4, name: 'Аналитик', employees: 5, rates: 1, amt_codes: [] },
]
const AMT_CODES = [
  { id: 5, code: '79.315', activity: 'Управление разработкой', description: '',
    description_short: '', levels: [], positions: 1 },
]
const GRADE_ITEMS = [
  { id: 1, slug: 'osnovnoy-2', value: 'Основной 2', title: 'Middle', order_no: 3, category: '' },
  { id: 2, slug: 'osnovnoy-3', value: 'Основной 3', title: 'Middle+', order_no: 4, category: '' },
]
/** рыночные вилки кода АМТ — источник «Взять рыночной» и квалификаций селекта */
const MARKET_BANDS = [
  { id: 31, amt_code: '79.315', amt_grade: 'с3', qualification: 'Инженер-разработчик',
    min_rub: 150000, avg_rub: 200000, max_rub: 260000, bonus_pct: 25, effective_from: '2026-09-07' },
  { id: 32, amt_code: '79.315', amt_grade: 'с3', qualification: 'Ведущий инженер',
    min_rub: 180000, avg_rub: 230000, max_rub: 300000, bonus_pct: null, effective_from: '2026-09-07' },
  { id: 33, amt_code: '79.315', amt_grade: 'р2', qualification: 'Руководитель группы',
    min_rub: 220000, avg_rub: 280000, max_rub: 350000, bonus_pct: 30, effective_from: '2026-09-07' },
]
const BANDS: CompanyBandOut[] = [
  { id: 21, position_id: 3, position: 'Разработчик бэкенд', grade: 'Основной 3',
    spec: 'Backend, Python', spec_kind: 'specialist', spec_track: 'Backend', spec_tech: 'Python',
    amt_code: '79.315', amt_grade: 'с3', qualification: 'Инженер-разработчик',
    min_rub: 150000, avg_rub: 200000, max_rub: 260000, bonus_pct: 25,
    effective_from: '2026-09-07', in_use: true,
    market: { amt_code: '79.315', amt_grade: 'с3', qualification: 'Инженер-разработчик',
      min_rub: 150000, avg_rub: 200000, max_rub: 260000, bonus_pct: 25,
      effective_from: '2026-09-07' },
    vs_market: 'equal' },
  // вторая ставка той же пары должность × грейд — по специальности; без маппинга:
  // рынок null — «нет маппинга», vs_market null
  { id: 22, position_id: 3, position: 'Разработчик бэкенд', grade: 'Основной 3',
    spec: 'flead, Backend', spec_kind: 'flead', spec_track: 'Backend', spec_tech: '',
    amt_code: '', amt_grade: '', qualification: '',
    min_rub: 180000, avg_rub: 230000, max_rub: 300000, bonus_pct: null,
    effective_from: '2026-09-07', in_use: false, market: null, vs_market: null },
]

/** адрес админки теста: вкладка «Должности»; в тестах меняется как при переходе */
const route = reactive({ path: '/admin/positions', fullPath: '/admin/positions', query: {},
  params: {}, hash: '', name: 'positions', meta: {}, matched: [] })
const MOUNT = {
  global: {
    stubs: { teleport: true, renderStubDefaultSlot: true,
      // ссылка-стаб с читаемым адресом: реальному RouterLink нужен роутер
      RouterLink: { template: '<a :data-to="typeof to === \'string\' ? to : JSON.stringify(to)"><slot /></a>',
        props: ['to'] } },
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

/** PrimeVue-компонент по data-testid его корня: подаваемое значение и чтение модели */
type FieldVM = { vm: { $emit: (event: string, ...args: unknown[]) => void }; props: (key: string) => unknown }
function comp(w: ReturnType<typeof mount>, testid: string): FieldVM {
  return w.findComponent(`[data-testid="${testid}"]`) as unknown as FieldVM
}

// каждый смонтированный компонент размонтируется после своего теста: живые вкладки
// соседних тестов слушали бы общий адрес и перечитывались чужим переходом
enableAutoUnmount(afterEach)

beforeEach(() => {
  vi.clearAllMocks()
  pageLabel.value = null // подпись страницы — синглтон модуля
  route.path = '/admin/positions'
  route.query = {}
  ask.mockResolvedValue('')
  api.list.mockResolvedValue(POSITIONS)
  api.companyBands.mockResolvedValue(BANDS)
  api.amtCodes.mockResolvedValue(AMT_CODES)
  api.amtBands.mockResolvedValue(MARKET_BANDS)
  api.dictItems.mockImplementation(async (slug: string) =>
    slug === 'grade' ? GRADE_ITEMS : [{ id: 9, slug: 'x', value: 'Backend', title: '', order_no: 1, category: '' }])
  api.create.mockResolvedValue({ id: 9, name: 'X', employees: 0, rates: 0, amt_codes: [] })
  api.rename.mockResolvedValue({ ...POSITIONS[0]!, name: 'Y' })
  api.createCompanyBand.mockResolvedValue(BANDS[0]!)
  api.patchCompanyBand.mockResolvedValue(BANDS[0]!)
  // замена адреса (вкладка в query) — как настоящий роутер меняет адрес страницы
  replaceMock.mockImplementation(({ query }: { query: Record<string, string> }) => { route.query = query })
  // чтения карточки гейтятся правами (проверяльщик №1/№3): ставки — за зарплатными,
  // коды АМТ — за ROLE_R_STAFF; дефолт тестов — всё чтение доступно
  signIn(['ROLE_V_EMPLOYEE_ANY', 'ROLE_R_STAFF', 'ROLE_V_AMT_BANDS'])
})

describe('«Должности» — список', () => {
  it('строки справочника: название, сотрудники, ставки; без права импорта действий нет',
    async () => {
      const w = mount(PositionsTab, MOUNT)
      await settle()
      expect(api.list).toHaveBeenCalledTimes(1)
      const table = w.find('[data-testid="positions-table"]').text()
      expect(table).toContain('Разработчик бэкенд')
      expect(table).toContain('Аналитик')
      // счётчики опоры — из строки (ими же объясняется отказ удаления)
      expect(table).toContain('12')
      expect(table).toContain('3')
      // без ROLE_C_IMPORT — ни добавления, ни действий строки
      expect(button(w, 'positions-add').exists()).toBe(false)
      expect(button(w, 'position-rename-3').exists()).toBe(false)
      expect(button(w, 'position-remove-3').exists()).toBe(false)
      // один раздел — одна таблица (заказчик 20.12)
      expect(w.findAll('.p-datatable')).toHaveLength(1)
    })

  it('название — ссылка на карточку: переход по id должности, строка не кнопка', async () => {
    const w = mount(PositionsTab, MOUNT)
    await settle()
    await button(w, 'position-open-3').trigger('click')
    expect(pushMock).toHaveBeenCalledWith('/admin/positions/3')
    expect(pushMock).toHaveBeenCalledTimes(1)
  })

  it('число «Сотрудников» — ссылка на список сотрудников с фильтром должности (П.7)', async () => {
    const w = mount(PositionsTab, MOUNT)
    await settle()
    const link = w.find('[data-testid="position-employees-3"]')
    expect(link.exists()).toBe(true)
    expect(link.attributes('data-to')).toBe('/staff?position=3')
    expect(link.text()).toBe('12')
  })

  it('поиск по названию — на клиенте', async () => {
    const w = mount(PositionsTab, MOUNT)
    await settle()
    const rows = () => w.findAll('[data-testid^="position-open-"]').map((x) => x.attributes('data-testid'))
    expect(rows()).toEqual(['position-open-3', 'position-open-4'])
    await w.find('input[data-testid="filter-position-q"]').setValue('аналитик')
    expect(rows()).toEqual(['position-open-4'])
    await w.find('input[data-testid="filter-position-q"]').setValue('бэкенд')
    expect(rows()).toEqual(['position-open-3'])
    await w.find('input[data-testid="filter-position-q"]').setValue('  ')
    expect(rows()).toEqual(['position-open-3', 'position-open-4'])
  })

  it('длинное название усекается многоточием, полное — в подсказке (П.8)', async () => {
    api.list.mockResolvedValue([{ id: 7, name: 'Ведущий специалист по сопровождению '
      + 'внутренних сервисов и платформ интеграции данных', employees: 1, rates: 1,
      amt_codes: [] }])
    const w = mount(PositionsTab, MOUNT)
    await settle()
    const link = w.find('[data-testid="position-open-7"]')
    expect(link.classes()).toContain('name-link')
    // полное название — в подсказке
    expect(link.attributes('title')).toContain('платформ интеграции данных')
  })

  it('компактная таблица: «Должность» — 45 %, счётчики — узкие без width (П.8)', async () => {
    const w = mount(PositionsTab, MOUNT)
    await settle()
    const heads = w.findAll('[data-testid="positions-table"] thead th')
      .map((th) => ({ text: th.text().trim(), style: th.attributes('style') ?? '' }))
    expect(heads.map((h) => h.text)).toEqual(['Должность', 'Должности АМТ', 'Сотрудников', 'Ставок'])
    // доля задана колонке; остаток забирают счётчики, а не «Должность»
    expect(heads[0]!.style).toContain('width: 45%')
    expect(heads[2]!.style).toContain('min-width: 140px')
    expect(heads[3]!.style).toContain('min-width: 110px')
    // многоточие названия — внутри колонки
    expect(heads[0]!.style).not.toContain('min-width: 260px')
  })

  it('«Должности АМТ» — каждый код ссылки в карточку АМТ, все видны без «+N» (Н5, Q1)',
    async () => {
      const w = mount(PositionsTab, MOUNT)
      await settle()
      const link = w.find('[data-testid="position-amt-3-5"]')
      expect(link.exists()).toBe(true)
      expect(link.attributes('data-to')).toBe('/admin/amt/5')
      expect(link.text()).toBe('79.315')
      // должность без кодов АМТ — прочерк вместо пустоты
      expect(w.find('[data-testid="positions-table"]').text()).toContain('—')
    })

  it('фильтр «Должность АМТ» — селект в блоке фильтров: выбрал → строк меньше, снял → вернулись (Т2)',
    async () => {
      const w = mount(PositionsTab, MOUNT)
      await settle()
      const rows = () => w.findAll('[data-testid^="position-open-"]').length
      expect(rows()).toBe(2)
      comp(w, 'filter-position-amt').vm.$emit('update:modelValue', 5)
      await nextTick()
      expect(rows()).toBe(1) // только «Разработчик бэкенд» с кодом 79.315
      comp(w, 'filter-position-amt').vm.$emit('update:modelValue', null)
      await nextTick()
      expect(rows()).toBe(2)
    })

  it('ссылка ?amt=<id> из «Должностей АМТ» предвыбирает селект и сужает список; снятие чистит адрес (Т5)',
    async () => {
      route.query = { amt: '5' }
      const w = mount(PositionsTab, MOUNT)
      await settle()
      expect(comp(w, 'filter-position-amt').props('modelValue')).toBe(5)
      expect(w.findAll('[data-testid^="position-open-"]').length).toBe(1)
      // пометок над таблицей нет (приёмка 23.12) — работает селект
      expect(w.find('[data-testid="positions-amt-note"]').exists()).toBe(false)
      comp(w, 'filter-position-amt').vm.$emit('update:modelValue', null)
      await nextTick()
      expect(replaceMock).toHaveBeenCalledWith({ query: {} })
      expect(w.findAll('[data-testid^="position-open-"]').length).toBe(2)
    })

  it('«Добавить должность» — модалка с полем → create ровно с введённым именем → список перечитан',
    async () => {
      signIn(['ROLE_C_IMPORT', 'ROLE_R_STAFF', 'ROLE_V_AMT_BANDS'])
      const w = mount(PositionsTab, MOUNT)
      await settle()
      await button(w, 'positions-add').trigger('click')
      await settle()
      expect(ask).toHaveBeenCalledTimes(1)
      const options = ask.mock.calls[0]![0]
      expect(options.header).toBe('Новая должность')
      expect(options.inputLabel).toBeTruthy()
      // ОК модалки вернул имя — уходящий запрос несёт его как есть
      ask.mockResolvedValueOnce('Аналитик')
      await button(w, 'positions-add').trigger('click')
      await settle()
      expect(api.create).toHaveBeenCalledTimes(1)
      expect(api.create).toHaveBeenCalledWith('Аналитик')
      expect(api.list).toHaveBeenCalledTimes(2) // первая загрузка и перечитка после создания
    })

  it('ОК с пустым полем или отмена — запроса нет', async () => {
    signIn(['ROLE_C_IMPORT', 'ROLE_R_STAFF', 'ROLE_V_AMT_BANDS'])
    const w = mount(PositionsTab, MOUNT)
    await settle()
    ask.mockResolvedValueOnce('   ')
    await button(w, 'positions-add').trigger('click')
    await settle()
    ask.mockResolvedValueOnce(null)
    await button(w, 'positions-add').trigger('click')
    await settle()
    expect(api.create).not.toHaveBeenCalled()
    expect(api.list).toHaveBeenCalledTimes(1)
  })

  it('переименование — текущее имя значением по умолчанию → rename(3, «Новое имя»)',
    async () => {
      signIn(['ROLE_C_IMPORT', 'ROLE_R_STAFF', 'ROLE_V_AMT_BANDS'])
      const w = mount(PositionsTab, MOUNT)
      await settle()
      ask.mockResolvedValueOnce('Новое имя')
      await button(w, 'position-rename-3').trigger('click')
      await settle()
      expect(ask.mock.calls[0]![0].inputValue).toBe('Разработчик бэкенд')
      expect(api.rename).toHaveBeenCalledTimes(1)
      expect(api.rename).toHaveBeenCalledWith(3, 'Новое имя')
      expect(api.list).toHaveBeenCalledTimes(2)
    })

  it('удаление — модалка называет, кто опирается на должность → remove(3); отмена — без запроса',
    async () => {
      signIn(['ROLE_C_IMPORT', 'ROLE_R_STAFF', 'ROLE_V_AMT_BANDS'])
      const w = mount(PositionsTab, MOUNT)
      await settle()
      // отмена в модалке — должность осталась, запроса не было
      ask.mockResolvedValueOnce(null)
      await button(w, 'position-remove-3').trigger('click')
      await settle()
      expect(ask).toHaveBeenCalledTimes(1)
      const options = ask.mock.calls[0]![0]
      expect(options.header).toBe('Удалить должность?')
      // счётчики из строки: 12 сотрудников, 3 ставки
      expect(options.message).toContain('12 сотрудников')
      expect(options.message).toContain('3 ставок')
      expect(api.remove).not.toHaveBeenCalled()
      // ОК — удаление по id и перечитка списка
      ask.mockResolvedValueOnce('')
      await button(w, 'position-remove-3').trigger('click')
      await settle()
      expect(api.remove).toHaveBeenCalledTimes(1)
      expect(api.remove).toHaveBeenCalledWith(3)
      expect(api.list).toHaveBeenCalledTimes(2)
    })

  it('возврат из карточки на свой адрес перечитывает список (KeepAlive-вкладка)', async () => {
    const w = mount(PositionsTab, MOUNT)
    await settle()
    expect(api.list).toHaveBeenCalledTimes(1)
    route.path = '/admin/positions/3'
    await settle()
    expect(api.list).toHaveBeenCalledTimes(1) // карточка — другой key, список не перечитан
    route.path = '/admin/positions'
    await settle()
    expect(api.list).toHaveBeenCalledTimes(2)
  })
})

describe('«Должности» — карточка должности', () => {
  /** разделитель групп этой сборки ICU (toLocaleString('ru-RU')) — для проверки вилки */
  const sep = (150000).toLocaleString('ru-RU').match(/\D/)![0]

  it('ставки читаются companyBands(positionId); наша вилка и рынок рядом; «мы vs рынок» тегом', async () => {
    route.path = '/admin/positions/3'
    const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
    await settle()
    // должность найдена в справочнике, ставки запрошены её id
    expect(api.list).toHaveBeenCalled()
    expect(api.companyBands).toHaveBeenCalledTimes(1)
    expect(api.companyBands).toHaveBeenCalledWith(3)
    expect(w.find('[data-testid="position-card-title"]').text()).toBe('Разработчик бэкенд')
    expect(w.find('[data-testid="position-card-meta"]').text()).toContain('Сотрудников: 12')
    expect(w.find('[data-testid="position-card-meta"]').text()).toContain('Ставок: 3')
    // страница зовёт себя названием должности — подпись последней крошки (П.6)
    expect(pageLabel.value).toEqual({ path: '/admin/positions/3', label: 'Разработчик бэкенд' })
    // наша вилка «мин – макс» со средним и премией; рубли с разделителями
    expect(w.find('[data-testid="band-range-21"]').text())
      .toBe(`150${sep}000 – 260${sep}000`)
    expect(w.find('[data-testid="band-avg-21"]').text())
      .toBe(`среднее 200${sep}000 · премия 25%`)
    // рыночная вилка по маппингу — рядом с нашей
    expect(w.find('[data-testid="band-market-21"]').text())
      .toBe(`150${sep}000 – 260${sep}000`)
    // «мы vs рынок» — тегом (в рынке / выше / ниже)
    expect(w.find('[data-testid="band-vs-21"]').text()).toBe('в рынке')
    // ставка без маппинга: тег «нет маппинга», рынок — прочерк, vs — прочерк
    expect(button(w, 'band-no-mapping-22').exists()).toBe(true)
    expect(w.find('[data-testid="band-market-none-22"]').exists()).toBe(true)
    expect(w.find('[data-testid="band-vs-22"]').exists()).toBe(false)
    // вид ставки — пилюлей, специальность — направлением и технологией
    expect(w.find('[data-testid="position-bands"]').text()).toContain('специалист')
    expect(w.find('[data-testid="position-bands"]').text()).toContain('функц. руководитель')
    expect(w.find('[data-testid="position-bands"]').text()).toContain('Python')
    // дата — дд.мм.гггг
    expect(w.find('[data-testid="position-bands"]').text()).toContain('07.09.2026')
    // помечена ровно одна ставка — первая по порядку (специальность, уровень АМТ)
    expect(button(w, 'band-in-use-21').exists()).toBe(true)
    expect(button(w, 'band-in-use-22').exists()).toBe(false)
  })

  it('«Сотрудников: N» в карточке — ссылка на список сотрудников с фильтром должности (Т5)',
    async () => {
      const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
      await settle()
      const link = w.find('[data-testid="position-card-employees"]')
      expect(link.exists()).toBe(true)
      expect(link.attributes('data-to')).toBe('/staff?position=3')
      expect(link.text()).toBe('12')
    })

  it('«АМТ» — код (ссылка), уровень и квалификация одной колонкой (компактность)', async () => {
    const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
    await settle()
    const link = w.find('[data-testid="band-amt-code-21"]')
    expect(link.exists()).toBe(true)
    expect(link.attributes('data-to')).toBe('/admin/amt/5')
    expect(link.text()).toBe('79.315')
    const cell = link.element.parentElement!
    expect(cell.textContent).toContain('с3')
    expect(cell.textContent).toContain('Инженер-разработчик')
    // «Код АМТ»/«Грейд АМТ» отдельными колонками не вернулись
    const heads = w.findAll('[data-testid="position-bands"] thead th').map((th) => th.text().trim())
    expect(heads).not.toContain('Код АМТ')
    expect(heads).not.toContain('Грейд АМТ')
    expect(heads).toContain('АМТ')
    expect(heads).toContain('Рынок АМТ')
    expect(heads).toContain('Мы vs рынок')
  })

  it('фильтры ставок — селекты в блоке фильтров: Грейд, Вид, Код АМТ, Мы vs рынок (Т2, Т3)',
    async () => {
      const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
      await settle()
      const rows = () => w.findAll('[data-testid^="band-range-"]').length
      expect(rows()).toBe(2)
      // грейд: обе ставки «Основной 3»; выбор другого грейда — пусто; снятие — обе
      comp(w, 'filter-band-grade').vm.$emit('update:modelValue', 'Основной 3')
      await nextTick()
      expect(rows()).toBe(2)
      comp(w, 'filter-band-grade').vm.$emit('update:modelValue', 'Основной 2')
      await nextTick()
      expect(rows()).toBe(0)
      comp(w, 'filter-band-grade').vm.$emit('update:modelValue', null)
      await nextTick()
      expect(rows()).toBe(2)
      // вид: flead — только вторая ставка
      comp(w, 'filter-band-kind').vm.$emit('update:modelValue', 'flead')
      await nextTick()
      expect(rows()).toBe(1)
      expect(w.find('[data-testid="band-range-22"]').exists()).toBe(true)
      expect(w.find('[data-testid="band-range-21"]').exists()).toBe(false)
      comp(w, 'filter-band-kind').vm.$emit('update:modelValue', null)
      await nextTick()
      expect(rows()).toBe(2)
      // код АМТ: у второй ставки маппинга нет — в списке только 79.315
      expect(comp(w, 'filter-band-amt').props('options')).toEqual(['79.315'])
      comp(w, 'filter-band-amt').vm.$emit('update:modelValue', '79.315')
      await nextTick()
      expect(rows()).toBe(1)
      comp(w, 'filter-band-amt').vm.$emit('update:modelValue', null)
      await nextTick()
      expect(rows()).toBe(2)
      // «мы vs рынок»: в рынке — первая, выше/ниже — пусто
      comp(w, 'filter-band-vs').vm.$emit('update:modelValue', 'equal')
      await nextTick()
      expect(rows()).toBe(1)
      comp(w, 'filter-band-vs').vm.$emit('update:modelValue', null)
      await nextTick()
      expect(rows()).toBe(2)
      w.unmount()
    })

  it('фильтры ставок — поиск по специальности, АМТ и квалификации, плашки даты (Т2, Т9)',
    async () => {
      // третья ставка — будущая: вступает позже сегодня (дата — относительно даты теста)
      const soon = new Date()
      soon.setDate(soon.getDate() + 10)
      api.companyBands.mockResolvedValue([...BANDS, { ...BANDS[1]!, id: 23, spec: 'QA, QA',
        spec_track: 'QA', spec_tech: 'QA', amt_code: '79.315', amt_grade: 'с3',
        qualification: 'Инженер по нагрузке', vs_market: 'below',
        effective_from: soon.toLocaleDateString('sv-SE') }])
      const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
      await settle()
      const rows = () => w.findAll('[data-testid^="band-range-"]').map((x) => x.attributes('data-testid'))
      expect(rows()).toEqual(['band-range-21', 'band-range-22', 'band-range-23'])
      // поиск — по текстовым колонкам: специальность, код АМТ, квалификация
      const search = w.find('input[data-testid="filter-band-q"]')
      await search.setValue('python')
      expect(rows()).toEqual(['band-range-21'])
      await search.setValue('нагрузк')
      expect(rows()).toEqual(['band-range-23'])
      await search.setValue('')
      // плашки даты — с числом под остальными фильтрами; нажатие сужает, повторное снимает
      const chip = (v: string) => w.find(`[data-testid="band-chip-effective-${v}"]`)
      expect(chip('now').text()).toBe('Действуют · 2')
      expect(chip('future').text()).toBe('Будущие · 1')
      await chip('future').trigger('click')
      expect(rows()).toEqual(['band-range-23'])
      expect(chip('future').attributes('aria-pressed')).toBe('true')
      // число на плашках — под остальными фильтрами, своя не входит
      expect(chip('now').text()).toBe('Действуют · 2')
      await chip('future').trigger('click')
      expect(rows()).toEqual(['band-range-21', 'band-range-22', 'band-range-23'])
      await chip('now').trigger('click')
      expect(rows()).toEqual(['band-range-21', 'band-range-22'])
      // поиск и плашка — вместе: слова ищутся уже внутри выбранной даты
      await search.setValue('flead')
      expect(rows()).toEqual(['band-range-22'])
      w.unmount()
    })

  it('стрелки «← К должностям» в карточке нет — возврат крошкой-родителем', async () => {
    const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
    await settle()
    expect(button(w, 'position-back').exists()).toBe(false)
  })

  it('без зарплатного права ставки не запрашиваются: честная строка вместо таблицы, «Добавить» нет',
    async () => {
      // класс из проверки №1: право импорта без зарплатного права — запрос дал бы 403-тост
      signIn(['ROLE_C_IMPORT', 'ROLE_R_STAFF'])
      const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
      await settle()
      expect(api.companyBands).not.toHaveBeenCalled()
      expect(w.find('[data-testid="position-bands-no-rights"]').text())
        .toContain('Ставки — зарплатные данные')
      expect(button(w, 'band-add').exists()).toBe(false)
      expect(w.find('[data-testid="position-bands"]').exists()).toBe(false)
    })

  it('без ROLE_R_STAFF коды АМТ не запрашиваются: код ставки — текстом, без ссылки (№3)',
    async () => {
      signIn(['ROLE_V_EMPLOYEE_ANY', 'ROLE_V_AMT_BANDS'])
      const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
      await settle()
      expect(api.amtCodes).not.toHaveBeenCalled()
      // ставки при этом читаются (зарплатное право есть)
      expect(api.companyBands).toHaveBeenCalledWith(3)
      expect(button(w, 'band-amt-code-21').exists()).toBe(false)
      expect(w.find('[data-testid="position-bands"]').text()).toContain('79.315')
    })

  /** поле числа: InputNumber держит значение в модели — подаём как выбор пользователя */
  function setNumber(w: ReturnType<typeof mount>, testid: string, value: number | null) {
    comp(w, testid).vm.$emit('update:modelValue', value)
  }
  function setSelect(w: ReturnType<typeof mount>, testid: string, value: unknown) {
    comp(w, testid).vm.$emit('update:modelValue', value)
  }

  it('«Добавить ставку» — поля из словарей и «Взять рыночную» → createCompanyBand с CompanyBandIn',
    async () => {
      signIn(['ROLE_C_IMPORT', 'ROLE_R_STAFF', 'ROLE_V_AMT_BANDS'])
      const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
      await settle()
      await button(w, 'band-add').trigger('click')
      await settle()
      const dialog = w.find('[data-testid="band-dialog"]')
      expect(dialog.exists()).toBe(true)
      expect(dialog.text()).toContain('Разработчик бэкенд')
      // словари запрошены на открытие окна: грейд, специализация, технология
      expect(api.dictItems).toHaveBeenCalledWith('grade')
      expect(api.dictItems).toHaveBeenCalledWith('specialty')
      expect(api.dictItems).toHaveBeenCalledWith('specialty-tech')
      expect(api.amtCodes).toHaveBeenCalled()
      await setSelect(w, 'band-grade-select', 'Основной 2')
      await setSelect(w, 'band-track-select', 'Backend')
      await setSelect(w, 'band-tech-select', 'Go')
      await setSelect(w, 'band-amt-code-select', '79.315')
      // рыночные вилки кода запрошены после выбора кода
      expect(api.amtBands).toHaveBeenCalledWith('79.315')
      await setSelect(w, 'band-amt-grade-select', 'с3')
      await setSelect(w, 'band-qualification-select', 'Инженер-разработчик')
      // рыночная вилка тройки показана — «совпадает один в одним» одним нажатием
      expect(w.find('[data-testid="band-market-line"]').text())
        .toContain(`Рынок: 150${sep}000 – 260${sep}000`)
      await button(w, 'band-take-market').trigger('click')
      expect(comp(w, 'band-min-input').props('modelValue')).toBe(150000)
      expect(comp(w, 'band-avg-input').props('modelValue')).toBe(200000)
      expect(comp(w, 'band-max-input').props('modelValue')).toBe(260000)
      expect(comp(w, 'band-bonus-input').props('modelValue')).toBe(25)
      // нашу вилку правят независимо от рыночной (приказ 21.12)
      setNumber(w, 'band-min-input', 120000)
      setSelect(w, 'band-from-input', new Date(2026, 11, 1))
      await w.find('[data-testid="band-submit"]').trigger('click')
      await settle()
      expect(api.createCompanyBand).toHaveBeenCalledTimes(1)
      expect(api.createCompanyBand).toHaveBeenCalledWith({
        position_id: 3, grade: 'Основной 2', spec_kind: 'specialist',
        spec_track: 'Backend', spec_tech: 'Go',
        amt_code: '79.315', amt_grade: 'с3', qualification: 'Инженер-разработчик',
        min_rub: 120000, avg_rub: 200000, max_rub: 260000, bonus_pct: 25,
        effective_from: '2026-12-01',
      })
      // после сохранения ставки перечитаны
      expect(api.companyBands).toHaveBeenCalledTimes(2)
    })

  it('ставка без маппинга: все три поля АМТ пусты — сохраняется', async () => {
    signIn(['ROLE_C_IMPORT', 'ROLE_R_STAFF', 'ROLE_V_AMT_BANDS'])
    const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
    await settle()
    await button(w, 'band-add').trigger('click')
    await settle()
    await setSelect(w, 'band-grade-select', 'Основной 2')
    setNumber(w, 'band-min-input', 120000)
    setNumber(w, 'band-avg-input', 150000)
    setNumber(w, 'band-max-input', 190000)
    await w.find('[data-testid="band-submit"]').trigger('click')
    await settle()
    expect(api.createCompanyBand).toHaveBeenCalledTimes(1)
    expect(api.createCompanyBand).toHaveBeenCalledWith(expect.objectContaining({
      amt_code: '', amt_grade: '', qualification: '',
      spec_track: '', spec_tech: '',
    }))
  })

  it('вилка с ошибкой не уходит: Min > Avg — ошибки у полей и сводка, ввод на месте', async () => {
    signIn(['ROLE_C_IMPORT', 'ROLE_R_STAFF', 'ROLE_V_AMT_BANDS'])
    const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
    await settle()
    await button(w, 'band-add').trigger('click')
    await settle()
    await setSelect(w, 'band-grade-select', 'Основной 2')
    setNumber(w, 'band-min-input', 300000)
    setNumber(w, 'band-avg-input', 200000)
    setNumber(w, 'band-max-input', 400000)
    await w.find('[data-testid="band-submit"]').trigger('click')
    await settle()
    // запрос не ушёл
    expect(api.createCompanyBand).not.toHaveBeenCalled()
    // сводка называет число ошибок
    expect(w.find('[data-testid="band-errors"]').text()).toContain('Ошибок: 1')
    // ошибка у поля вилки — Min ≤ Avg ≤ Max
    expect(w.find('#band-err-min_rub').text()).toContain('Min ≤ Avg ≤ Max')
    // ввод сохранён
    expect(comp(w, 'band-min-input').props('modelValue')).toBe(300000)
    // диалог остался открытым
    expect(button(w, 'band-submit').exists()).toBe(true)
  })

  it('маппинг — тройкой: заполнен код без уровня — ошибка у пустого уровня, запроса нет',
    async () => {
      signIn(['ROLE_C_IMPORT', 'ROLE_R_STAFF', 'ROLE_V_AMT_BANDS'])
      const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
      await settle()
      await button(w, 'band-add').trigger('click')
      await settle()
      await setSelect(w, 'band-grade-select', 'Основной 2')
      await setSelect(w, 'band-amt-code-select', '79.315')
      setNumber(w, 'band-min-input', 120000)
      setNumber(w, 'band-avg-input', 150000)
      setNumber(w, 'band-max-input', 190000)
      await w.find('[data-testid="band-submit"]').trigger('click')
      await settle()
      expect(api.createCompanyBand).not.toHaveBeenCalled()
      expect(w.find('[data-testid="band-errors"]').text()).toContain('Ошибок: 1')
      // код заполнен, уровень пуст — ошибка у пустого поля
      expect(w.find('#band-err-amt_grade').text())
        .toContain('заполните код, уровень и квалификацию АМТ — или очистите все три')
    })

  it('смена кода АМТ сбрасывает уровень и квалификацию', async () => {
    signIn(['ROLE_C_IMPORT', 'ROLE_R_STAFF', 'ROLE_V_AMT_BANDS'])
    const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
    await settle()
    await button(w, 'band-add').trigger('click')
    await settle()
    await setSelect(w, 'band-amt-code-select', '79.315')
    await setSelect(w, 'band-amt-grade-select', 'с3')
    await setSelect(w, 'band-qualification-select', 'Инженер-разработчик')
    await setSelect(w, 'band-amt-code-select', '')
    // уровень и квалификация очищены вместе с кодом
    expect(comp(w, 'band-amt-grade-select').props('modelValue')).toBe(null)
    expect(comp(w, 'band-qualification-select').props('modelValue')).toBe(null)
  })

  it('отказ сервера 422 — причина у поля и в сводке, ввод сохранён', async () => {
    signIn(['ROLE_C_IMPORT', 'ROLE_R_STAFF', 'ROLE_V_AMT_BANDS'])
    api.createCompanyBand.mockRejectedValueOnce(new ApiError('body.amt_code: кода АМТ нет', {
      url: '/staff/company-bands',
      detail: [{ loc: ['body', 'amt_code'], msg: 'кода АМТ «79.999» нет в справочнике', type: 'value_error' }],
    }))
    const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
    await settle()
    await button(w, 'band-add').trigger('click')
    await settle()
    await setSelect(w, 'band-grade-select', 'Основной 2')
    await setSelect(w, 'band-amt-code-select', '79.999')
    await setSelect(w, 'band-amt-grade-select', 'с3')
    await setSelect(w, 'band-qualification-select', 'Инженер')
    setNumber(w, 'band-min-input', 120000)
    setNumber(w, 'band-avg-input', 150000)
    setNumber(w, 'band-max-input', 190000)
    await w.find('[data-testid="band-submit"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="band-errors"]').text()).toContain('Ошибок: 1')
    expect(w.find('#band-err-amt_code').text()).toContain('кода АМТ «79.999» нет в справочнике')
    // диалог не закрыт — ввод на месте
    expect(comp(w, 'band-amt-code-select').props('modelValue')).toBe('79.999')
    // повторное сохранение — новый запрос; смена кода сбросила уровень — выбираем снова
    api.createCompanyBand.mockResolvedValueOnce(BANDS[0]!)
    await setSelect(w, 'band-amt-code-select', '79.315')
    await setSelect(w, 'band-amt-grade-select', 'с3')
    await setSelect(w, 'band-qualification-select', 'Инженер-разработчик')
    await w.find('[data-testid="band-submit"]').trigger('click')
    await settle()
    expect(api.createCompanyBand).toHaveBeenCalledTimes(2)
    expect(button(w, 'band-errors').exists()).toBe(false)
  })

  it('«Изменить» — поля собраны со ставки (тройка специализации) → patchCompanyBand(21, BandPatch)',
    async () => {
      signIn(['ROLE_C_IMPORT', 'ROLE_R_STAFF', 'ROLE_V_AMT_BANDS'])
      const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
      await settle()
      await button(w, 'band-edit-21').trigger('click')
      await settle()
      // грейд — селектом из словаря, текущее значение предвыбрано
      expect(comp(w, 'band-grade-select').props('modelValue')).toBe('Основной 3')
      // специальность — тройкой: вид, специализация, технология
      expect(comp(w, 'band-kind-select').props('modelValue')).toBe('specialist')
      expect(comp(w, 'band-track-select').props('modelValue')).toBe('Backend')
      expect(comp(w, 'band-tech-select').props('modelValue')).toBe('Python')
      expect(comp(w, 'band-amt-code-select').props('modelValue')).toBe('79.315')
      expect(comp(w, 'band-amt-grade-select').props('modelValue')).toBe('с3')
      expect(comp(w, 'band-qualification-select').props('modelValue')).toBe('Инженер-разработчик')
      // рыночные вилки кода загружены — рынок ставки виден в окне
      expect(api.amtBands).toHaveBeenCalledWith('79.315')
      setNumber(w, 'band-avg-input', 210000)
      setNumber(w, 'band-bonus-input', null)
      await w.find('[data-testid="band-submit"]').trigger('click')
      await settle()
      expect(api.patchCompanyBand).toHaveBeenCalledTimes(1)
      expect(api.patchCompanyBand).toHaveBeenCalledWith(21, {
        grade: 'Основной 3', spec_kind: 'specialist', spec_track: 'Backend', spec_tech: 'Python',
        amt_code: '79.315', amt_grade: 'с3', qualification: 'Инженер-разработчик',
        min_rub: 150000, avg_rub: 210000, max_rub: 260000, bonus_pct: null,
      })
    })

  it('«Изменить» ставки без маппинга — вид «функц. руководитель», поля тройкой', async () => {
    signIn(['ROLE_C_IMPORT', 'ROLE_R_STAFF', 'ROLE_V_AMT_BANDS'])
    const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
    await settle()
    await button(w, 'band-edit-22').trigger('click')
    await settle()
    expect(comp(w, 'band-kind-select').props('modelValue')).toBe('flead')
    expect(comp(w, 'band-track-select').props('modelValue')).toBe('Backend')
    // маппинга нет — рыночной подсказки нет
    expect(w.find('[data-testid="band-market-line"]').exists()).toBe(false)
    await setSelect(w, 'band-tech-select', 'Go')
    await w.find('[data-testid="band-submit"]').trigger('click')
    await settle()
    expect(api.patchCompanyBand).toHaveBeenCalledWith(22, expect.objectContaining({
      spec_kind: 'flead', spec_track: 'Backend', spec_tech: 'Go',
      amt_code: '', amt_grade: '', qualification: '',
      min_rub: 180000, avg_rub: 230000, max_rub: 300000, bonus_pct: null,
    }))
  })

  it('«Удалить» ставки — подтверждение «Что: должность · грейд · спец» → removeCompanyBand(21)',
    async () => {
      signIn(['ROLE_C_IMPORT', 'ROLE_R_STAFF', 'ROLE_V_AMT_BANDS'])
      const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
      await settle()
      ask.mockResolvedValueOnce('')
      await button(w, 'band-remove-21').trigger('click')
      await settle()
      expect(ask.mock.calls[0]![0].header).toBe('Удалить ставку?')
      // объект — «Что: <должность> · <грейд> · <спец>»
      expect(ask.mock.calls[0]![0].message)
        .toContain('Что: Разработчик бэкенд · Основной 3 · Backend, Python')
      expect(api.removeCompanyBand).toHaveBeenCalledTimes(1)
      expect(api.removeCompanyBand).toHaveBeenCalledWith(21)
      expect(api.companyBands).toHaveBeenCalledTimes(2)
      // отмена — без запроса
      ask.mockResolvedValueOnce(null)
      await button(w, 'band-remove-22').trigger('click')
      await settle()
      expect(api.removeCompanyBand).toHaveBeenCalledTimes(1)
    })

  it('должность не найдена — понятное пустое состояние, ставки не запрашиваются', async () => {
    const w = mount(PositionsTab, { props: { positionId: 99 }, ...MOUNT })
    await settle()
    expect(api.list).toHaveBeenCalled()
    expect(api.companyBands).not.toHaveBeenCalled()
    expect(w.find('[data-testid="position-not-found"]').text()).toContain('не найдена')
  })
})
