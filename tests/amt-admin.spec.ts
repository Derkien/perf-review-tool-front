import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount, config, enableAutoUnmount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import { routeLocationKey } from 'vue-router'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import type { AmtBandOut, AmtCodeOut, CompanyBandOut } from '../src/api/endpoints'
import { pageLabel } from '../src/composables/usePageLabel'
import type { ConfirmOptions } from '../src/composables/useAppConfirm'

// Раздел «Должности АМТ» (change position-dictionaries, приказ 21.12): внешняя рамка
// должностей (список → карточка с уровнями); «Расшифровка для руководителей» удалена
// по приказу (FYI-история заказчика). Уровни и рыночные вилки правятся вручную
// (change amt-manual-edit, заказчик 23.12: «должна быть возможность редактировать
// вручную после импорта»). Мокается только API-слой и модалка подтверждения; действия
// проверяются «клик → уходящий запрос с конкретными аргументами».
const { ask, api, pushMock, replaceMock, backMock } = vi.hoisted(() => ({
  ask: vi.fn<(options: ConfirmOptions) => Promise<string | null>>(async () => ''),
  pushMock: vi.fn(), replaceMock: vi.fn(), backMock: vi.fn(),
  api: { codes: vi.fn(), patchCode: vi.fn(), bands: vi.fn(), positionsList: vi.fn(),
    companyBands: vi.fn(), qualifications: vi.fn(),
    createLevel: vi.fn(), patchLevel: vi.fn(), removeLevel: vi.fn(),
    createBand: vi.fn(), patchBand: vi.fn(), removeBand: vi.fn() },
}))

vi.mock('../src/api/endpoints', () => ({
  amtApi: { codes: api.codes, patchCode: api.patchCode, bands: api.bands,
    qualifications: api.qualifications,
    createLevel: api.createLevel, patchLevel: api.patchLevel, removeLevel: api.removeLevel,
    createBand: api.createBand, patchBand: api.patchBand, removeBand: api.removeBand },
  positionsApi: { list: api.positionsList, companyBands: api.companyBands },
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

import AmtTab from '../src/components/AmtTab.vue'
import { useAuth } from '../src/stores/auth'

const CODES: AmtCodeOut[] = [
  { id: 7, code: '79.315', activity: 'Управление разработкой',
    description: 'Управление командами разработки продуктовых команд',
    description_short: 'Разработка', positions: 1,
    levels: [
      { id: 71, amt_code: '79.315', level_code: 'с3', level_title: 'Профессионал',
        description: 'Ведёт разработку ядра' },
      { id: 72, amt_code: '79.315', level_code: 'р2', level_title: 'Руководитель направления',
        description: 'Отвечает за направление разработки' },
    ] },
  { id: 8, code: '81.001', activity: 'Системный анализ', description: '', description_short: '',
    positions: 0, levels: [] },
]
// рыночные вилки кода — импорт «Вилки АМТ» или вручную (change amt-manual-edit)
const MARKET_BANDS: AmtBandOut[] = [
  { id: 31, amt_code: '79.315', amt_grade: 'с3', qualification: 'Инженер-разработчик',
    min_rub: 150000, avg_rub: 200000, max_rub: 260000, bonus_pct: 25, effective_from: '2026-09-07' },
  { id: 32, amt_code: '79.315', amt_grade: 'р2', qualification: 'Руководитель группы',
    min_rub: 220000, avg_rub: 280000, max_rub: 350000, bonus_pct: null, effective_from: '2026-09-07' },
]
const POSITIONS = [
  { id: 3, name: 'Разработчик бэкенд', employees: 12, rates: 3 },
]
// наши ставки всех должностей — обратная ссылка «Должности со ставками этого кода»
const COMPANY_BANDS: CompanyBandOut[] = [
  { id: 21, position_id: 3, position: 'Разработчик бэкенд', grade: 'Основной 3',
    spec: 'Backend, Python', spec_kind: 'specialist', spec_track: 'Backend', spec_tech: 'Python',
    amt_code: '79.315', amt_grade: 'с3', qualification: 'Инженер-разработчик',
    min_rub: 150000, avg_rub: 200000, max_rub: 260000, bonus_pct: 25,
    effective_from: '2026-09-07', in_use: true, market: null, vs_market: 'equal' },
  { id: 22, position_id: 3, position: 'Разработчик бэкенд', grade: 'Основной 2',
    spec: 'QA', spec_kind: 'specialist', spec_track: 'QA', spec_tech: '',
    amt_code: '79.315', amt_grade: 'р2', qualification: 'Руководитель группы',
    min_rub: 180000, avg_rub: 230000, max_rub: 300000, bonus_pct: null,
    effective_from: '2026-09-07', in_use: false, market: null, vs_market: null },
]

/** адрес админки теста: вкладка «Должности АМТ»; в тестах меняется как при переходе */
const route = reactive({ path: '/admin/amt', fullPath: '/admin/amt', query: {},
  params: {}, hash: '', name: 'amt', meta: {}, matched: [] })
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
  route.path = '/admin/amt'
  route.query = {}
  ask.mockResolvedValue('')
  api.codes.mockResolvedValue(CODES)
  api.patchCode.mockResolvedValue(CODES[0]!)
  api.bands.mockResolvedValue(MARKET_BANDS)
  api.positionsList.mockResolvedValue(POSITIONS)
  api.companyBands.mockResolvedValue(COMPANY_BANDS)
  api.qualifications.mockResolvedValue(['Инженер-разработчик', 'Руководитель группы'])
  api.createLevel.mockResolvedValue({ id: 73, amt_code: '79.315', level_code: 'с4',
    level_title: 'Ведущий', description: '' })
  api.patchLevel.mockResolvedValue({ ...CODES[0]!.levels[0]!, level_title: 'Старший профессионал' })
  api.removeLevel.mockResolvedValue(undefined)
  api.createBand.mockResolvedValue({ id: 33, amt_code: '79.315', amt_grade: 'с4',
    qualification: 'Новая квалификация', min_rub: 300000, avg_rub: 350000, max_rub: 400000,
    bonus_pct: 25, effective_from: '2026-12-23' })
  api.patchBand.mockResolvedValue({ ...MARKET_BANDS[0]!, min_rub: 120000 })
  api.removeBand.mockResolvedValue(undefined)
  // замена адреса (вкладка в query) — как настоящий роутер меняет адрес страницы
  replaceMock.mockImplementation(({ query }: { query: Record<string, string> }) => { route.query = query })
  signIn(['ROLE_V_EMPLOYEE_ANY'])
})

describe('«Должности АМТ» — список', () => {
  it('строки справочника: код, направление, краткое описание, число уровней; без права — действий нет',
    async () => {
      const w = mount(AmtTab, MOUNT)
      await settle()
      expect(api.codes).toHaveBeenCalledTimes(1)
      const table = w.find('[data-testid="amt-table"]').text()
      expect(table).toContain('79.315')
      expect(table).toContain('Управление разработкой')
      expect(table).toContain('Разработка')
      // пустое краткое описание — прочерком
      expect(table).toContain('—')
      // уровни считаются по коду: два у 79.315, ни одного у 81.001
      expect(table).toContain('2')
      expect(table).toContain('0')
      expect(button(w, 'amt-code-edit-7').exists()).toBe(false)
      // один раздел — одна таблица (заказчик 20.12)
      expect(w.findAll('.p-datatable')).toHaveLength(1)
      // название раздела — h1 страницы; дубля в панели нет (К5)
      expect(w.findAll('h2')).toHaveLength(0)
    })

  it('код — ссылка на карточку', async () => {
    const w = mount(AmtTab, MOUNT)
    await settle()
    await button(w, 'amt-open-7').trigger('click')
    expect(pushMock).toHaveBeenCalledWith('/admin/amt/7')
    expect(pushMock).toHaveBeenCalledTimes(1)
  })

  it('«Должностей» — число-ссылка на список должностей с фильтром АМТ (Т5, Н5, Q2)',
    async () => {
      const w = mount(AmtTab, MOUNT)
      await settle()
      const link = w.find('[data-testid="amt-positions-7"]')
      expect(link.exists()).toBe(true)
      expect(link.attributes('data-to')).toBe('/admin/positions?amt=7')
      expect(link.text()).toBe('1') // код 79.315 опирает одну должность
      // код без должностей — 0 тоже ссылка: список покажет пустую выборку с фильтром
      expect(w.find('[data-testid="amt-positions-8"]').text()).toBe('0')
    })

  it('поиск по коду, направлению и краткому описанию — на клиенте (Т2)', async () => {
    // у 81.001 краткое описание есть только здесь: игла встречается лишь в этой колонке
    api.codes.mockResolvedValue([CODES[0]!, { ...CODES[1]!, description_short: 'Проектные офисы' }])
    const w = mount(AmtTab, MOUNT)
    await settle()
    const rows = () => w.findAll('[data-testid^="amt-open-"]').map((x) => x.attributes('data-testid'))
    expect(rows()).toEqual(['amt-open-7', 'amt-open-8'])
    await w.find('input[data-testid="filter-amt-q"]').setValue('79')
    expect(rows()).toEqual(['amt-open-7'])
    await w.find('input[data-testid="filter-amt-q"]').setValue('АНАЛИЗ')
    expect(rows()).toEqual(['amt-open-8'])
    await w.find('input[data-testid="filter-amt-q"]').setValue('проектн')
    expect(rows()).toEqual(['amt-open-8'])
    await w.find('input[data-testid="filter-amt-q"]').setValue('')
    expect(rows()).toEqual(['amt-open-7', 'amt-open-8'])
  })

  it('«Изменить» — диалог с полями кода → patchCode(7, …) → список перечитан', async () => {
    signIn(['ROLE_C_IMPORT'])
    const w = mount(AmtTab, MOUNT)
    await settle()
    await button(w, 'amt-code-edit-7').trigger('click')
    await settle()
    const dialog = w.find('[data-testid="amt-code-dialog"]')
    expect(dialog.exists()).toBe(true)
    expect(dialog.text()).toContain('79.315')
    // поля собраны с правимого кода
    expect((w.find('input[data-testid="amt-code-activity-input"]').element as HTMLInputElement).value)
      .toBe('Управление разработкой')
    await w.find('input[data-testid="amt-code-activity-input"]').setValue('Управление разработкой ПО')
    await w.find('[data-testid="amt-code-submit"]').trigger('click')
    await settle()
    expect(api.patchCode).toHaveBeenCalledTimes(1)
    expect(api.patchCode).toHaveBeenCalledWith(7, {
      activity: 'Управление разработкой ПО', description_short: 'Разработка',
      description: 'Управление командами разработки продуктовых команд',
    })
    expect(api.codes).toHaveBeenCalledTimes(2)
  })

  it('пояснение ведёт на загрузку файла-справочника', async () => {
    const w = mount(AmtTab, MOUNT)
    await settle()
    expect(button(w, 'amt-import-link').attributes('data-to')).toBe('/imports/amt')
  })
})

describe('«Должности АМТ» — карточка кода', () => {
  it('уровни без расшифровок: колонки «Уровень · Название · Описание · Действия», действия «Расшифровка» нет',
    async () => {
      signIn(['ROLE_C_IMPORT'])
      route.path = '/admin/amt/7'
      const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
      await settle()
      expect(api.codes).toHaveBeenCalled()
      expect(w.find('[data-testid="amt-card-title"]').text()).toBe('79.315 · Управление разработкой')
      // страница зовёт себя «код — направление» — подпись последней крошки (П.6)
      expect(pageLabel.value).toEqual({ path: '/admin/amt/7', label: '79.315 — Управление разработкой' })
      expect(w.find('[data-testid="amt-card-short"]').text()).toContain('Разработка')
      expect(w.find('[data-testid="amt-card-description"]').text())
        .toContain('Управление командами разработки')
      const levels = w.find('[data-testid="amt-levels"]').text()
      expect(levels).toContain('с3')
      expect(levels).toContain('Профессионал')
      expect(levels).toContain('Ведёт разработку ядра')
      expect(levels).toContain('р2')
      // пояснение вкладки: уровни правятся здесь, следующий импорт назовёт ручные правки
      // (заказчик 23.12: «написано, что только через импорт») — ссылкой на тип импорта
      const note = w.find('[data-testid="amt-levels-note"]')
      expect(note.text()).toContain('следующий импорт покажет')
      expect(note.find('[data-testid="amt-levels-import-link"]').attributes('data-to')).toBe('/imports/amt')
      // расшифровки удалены по приказу 21.12 (В.6): ни действия «Расшифровка», ни колонки
      // «Тип»; уровни правятся вручную (change amt-manual-edit) — «Изменить» / «Удалить»
      // в колонке «Действия» (Т4), окно закрыто
      expect(w.find('[data-testid="amt-levels"]').text()).not.toContain('Расшифровка')
      expect(button(w, 'amt-level-edit-71').exists()).toBe(true)
      expect(button(w, 'amt-level-remove-71').exists()).toBe(true)
      expect(button(w, 'amt-level-add').exists()).toBe(true)
      expect(w.find('[data-testid="amt-level-dialog"]').exists()).toBe(false)
      const heads = w.findAll('[data-testid="amt-levels"] thead th').map((th) => th.text().trim())
      expect(heads).toEqual(['Уровень', 'Название', 'Описание', 'Действия'])
    })

  it('поиск уровней — по коду уровня, названию и описанию (Т2)', async () => {
    signIn(['ROLE_C_IMPORT'])
    route.path = '/admin/amt/7'
    const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
    await settle()
    const table = () => w.find('[data-testid="amt-levels"]').text()
    const search = w.find('input[data-testid="filter-amt-level-q"]')
    expect(table()).toContain('Профессионал')
    expect(table()).toContain('Руководитель направления')
    await search.setValue('ядра') // описание
    expect(table()).toContain('Профессионал')
    expect(table()).not.toContain('Руководитель направления')
    await search.setValue('р2') // код уровня
    expect(table()).not.toContain('Профессионал')
    expect(table()).toContain('Руководитель направления')
    await search.setValue('') // снятие — оба уровня
    expect(table()).toContain('Профессионал')
    expect(table()).toContain('Руководитель направления')
  })

  it('вкладка «Рыночные вилки»: вилки кода таблицей, пояснение про импорт; вкладка в адресе',
    async () => {
      signIn(['ROLE_C_IMPORT', 'ROLE_V_AMT_BANDS'])
      route.path = '/admin/amt/7'
      const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
      await settle()
      // вилки запрошены по коду (зарплатное право есть)
      expect(api.bands).toHaveBeenCalledWith('79.315')
      // по умолчанию открыты уровни; рыночная таблица скрыта (Т1: одна видимая таблица)
      expect(w.find('[data-testid="amt-market-bands"]').isVisible()).toBe(false)
      // пояснение «Вилки загружаются импортом» — ссылкой на направление импорта
      expect(w.find('[data-testid="amt-market-import-link"]').attributes('data-to'))
        .toBe('/imports/amt-bands')
      // переключение на вкладку «Рыночные вилки»
      await button(w, 'amt-tab-market').trigger('click')
      await nextTick()
      // вкладка в адресе — переживает обновление
      expect(replaceMock).toHaveBeenCalledWith({ query: { tab: 'market' } })
      const market = w.find('[data-testid="amt-market-bands"]')
      expect(market.isVisible()).toBe(true)
      expect(w.find('[data-testid="amt-levels"]').isVisible()).toBe(false)
      // вилки: уровень · квалификация · вилка · премия · дата
      expect(market.text()).toContain('с3')
      expect(market.text()).toContain('Инженер-разработчик')
      const sep = (150000).toLocaleString('ru-RU').match(/\D/)![0]
      expect(w.find('[data-testid="amt-market-range-31"]').text())
        .toBe(`150${sep}000 – 260${sep}000`)
      expect(market.text()).toContain('25%')
      expect(market.text()).toContain('07.09.2026')
      // на экране одна таблица (Т1: вторая — вкладкой, не рядом)
      expect(w.findAll('.p-datatable').filter((d) => d.isVisible())).toHaveLength(1)
      // возврат на уровни — адрес очищен
      await button(w, 'amt-tab-levels').trigger('click')
      await nextTick()
      expect(replaceMock).toHaveBeenLastCalledWith({ query: {} })
    })

  it('открытая карточка: ссылка с ?tab=market переключает вкладку (адрес ведёт вкладку)', async () => {
    // ссылка гида открытой карточкой меняет только query — компонент не перемонтируется;
    // без слежки за адресом вкладка оставалась «Уровни должности» (проход по гайду 23.12)
    signIn(['ROLE_C_IMPORT', 'ROLE_V_AMT_BANDS'])
    route.path = '/admin/amt/7'
    const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
    await settle()
    expect(w.find('[data-testid="amt-levels"]').isVisible()).toBe(true)
    route.query = { tab: 'market' } // пришли по ссылке, карточка уже открыта
    await nextTick()
    expect(w.find('[data-testid="amt-market-bands"]').isVisible()).toBe(true)
    expect(w.find('[data-testid="amt-levels"]').isVisible()).toBe(false)
    route.query = {} // и обратно — адрес без tab
    await nextTick()
    expect(w.find('[data-testid="amt-levels"]').isVisible()).toBe(true)
    expect(w.find('[data-testid="amt-market-bands"]').isVisible()).toBe(false)
  })

  it('вкладка «Рыночные вилки»: фильтр уровня и поиск по квалификации (Т2)', async () => {
    signIn(['ROLE_C_IMPORT', 'ROLE_V_AMT_BANDS'])
    route.path = '/admin/amt/7'
    const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
    await settle()
    await button(w, 'amt-tab-market').trigger('click')
    await nextTick()
    const rows = () => w.findAll('[data-testid^="amt-market-range-"]').length
    expect(rows()).toBe(2)
    // уровень — перечислимое: выбор значений, снятие крестиком
    expect(comp(w, 'filter-amt-market-grade').props('options')).toEqual(['р2', 'с3'])
    comp(w, 'filter-amt-market-grade').vm.$emit('update:modelValue', 'с3')
    await nextTick()
    expect(rows()).toBe(1)
    expect(w.find('[data-testid="amt-market-range-31"]').exists()).toBe(true)
    comp(w, 'filter-amt-market-grade').vm.$emit('update:modelValue', null)
    await nextTick()
    expect(rows()).toBe(2)
    // квалификация — поиск
    await w.find('input[data-testid="filter-amt-market-q"]').setValue('руководитель')
    await nextTick()
    expect(rows()).toBe(1)
    expect(w.find('[data-testid="amt-market-range-32"]').exists()).toBe(true)
    w.unmount()
  })

  it('без зарплатного права рыночные вилки не запрашиваются: вкладка честно называет условие',
    async () => {
      // класс из проверки №2: право импорта без зарплатного — запрос дал бы 403-тост
      signIn(['ROLE_C_IMPORT'])
      route.path = '/admin/amt/7'
      const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
      await settle()
      expect(api.bands).not.toHaveBeenCalled()
      expect(api.companyBands).not.toHaveBeenCalled()
      expect(w.find('[data-testid="amt-card-bands"]').exists()).toBe(false)
      // вкладка вилок видна, но без права — пояснение вместо таблицы
      await button(w, 'amt-tab-market').trigger('click')
      await nextTick()
      expect(w.find('[data-testid="amt-bands-no-rights"]').text())
        .toContain('зарплатные данные')
      expect(w.find('[data-testid="amt-market-bands"]').exists()).toBe(false)
      // уровни при этом на месте
      expect(w.find('[data-testid="amt-levels"]').text()).toContain('Профессионал')
    })

  it('«Должности со ставками этого кода»: запрос уходит с amt_code, должности-ссылки с грейдами, сумм вилки нет',
    async () => {
      signIn(['ROLE_C_IMPORT', 'ROLE_V_AMT_BANDS'])
      route.path = '/admin/amt/7'
      const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
      await settle()
      // фильтр по коду — на сервере (приказ 22.12, долг 3): код карточки — параметр запроса
      expect(api.companyBands).toHaveBeenCalledTimes(1)
      expect(api.companyBands).toHaveBeenCalledWith(undefined, '79.315')
      const note = w.find('[data-testid="amt-card-bands"]')
      expect(note.exists()).toBe(true)
      expect(note.text()).toContain('Должности со ставками этого кода')
      // должность из справочника — названием-ссылкой на карточку
      const links = note.findAll('[data-testid^="amt-band-position-"]')
      expect(links.map((l) => l.attributes('data-to'))).toEqual(['/admin/positions/3'])
      // грейды должности названы рядом со ссылкой
      expect(note.text()).toContain('грейды Основной 2, Основной 3')
      // сумм вилки в строке нет (спека)
      expect(note.text()).not.toContain('150')
      // вторая видимая таблица в карточку не добавлена (Т1)
      expect(w.findAll('.p-datatable').filter((d) => d.isVisible())).toHaveLength(1)
    })

  it('ставок у кода нет — «Ставок с этим кодом нет»', async () => {
    signIn(['ROLE_C_IMPORT', 'ROLE_V_AMT_BANDS'])
    api.companyBands.mockResolvedValue([])
    const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
    await settle()
    expect(w.find('[data-testid="amt-card-bands"]').text()).toContain('Ставок с этим кодом нет')
  })

  it('описание правится из карточки диалогом → patchCode(7, …)', async () => {
    signIn(['ROLE_C_IMPORT'])
    const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
    await settle()
    await button(w, 'amt-card-edit').trigger('click')
    await settle()
    await w.find('input[data-testid="amt-code-short-input"]').setValue('Разработка продуктов')
    await w.find('[data-testid="amt-code-submit"]').trigger('click')
    await settle()
    expect(api.patchCode).toHaveBeenCalledTimes(1)
    expect(api.patchCode).toHaveBeenCalledWith(7, {
      activity: 'Управление разработкой', description_short: 'Разработка продуктов',
      description: 'Управление командами разработки продуктовых команд',
    })
  })

  // --- ручная правка уровней и рыночных вилок (change amt-manual-edit): клик → запрос с id ---

  /** поле числа: InputNumber держит значение в модели — подаём как выбор пользователя */
  function setNumber(w: ReturnType<typeof mount>, testid: string, value: number | null) {
    comp(w, testid).vm.$emit('update:modelValue', value)
  }
  function setSelect(w: ReturnType<typeof mount>, testid: string, value: unknown) {
    comp(w, testid).vm.$emit('update:modelValue', value)
  }

  it('«Добавить уровень» → окно → createLevel с кодом должности; без кода уровня запрос не уходит',
    async () => {
      signIn(['ROLE_C_IMPORT'])
      route.path = '/admin/amt/7'
      const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
      await settle()
      await button(w, 'amt-level-add').trigger('click')
      await settle()
      expect(w.find('[data-testid="amt-level-dialog"]').exists()).toBe(true)
      // код уровня обязателен (та же проверка, что на сервере — Ф1): ошибка у поля, запроса нет
      await w.find('input[data-testid="amt-level-title-input"]').setValue('Ведущий')
      await button(w, 'amt-level-submit').trigger('click')
      await settle()
      expect(api.createLevel).not.toHaveBeenCalled()
      expect(w.find('[data-testid="amt-level-errors"]').text()).toContain('Ошибок: 1')
      await w.find('input[data-testid="amt-level-code-input"]').setValue(' с4 ')
      await button(w, 'amt-level-submit').trigger('click')
      await settle()
      expect(api.createLevel).toHaveBeenCalledTimes(1)
      expect(api.createLevel).toHaveBeenCalledWith({
        amt_code: '79.315', level_code: 'с4', level_title: 'Ведущий', description: '',
      })
      expect(api.codes).toHaveBeenCalledTimes(2) // уровни карточки перечитаны
    })

  it('«Изменить» уровень → patchLevel(71, название и описание); код уровня не редактируется',
    async () => {
      signIn(['ROLE_C_IMPORT'])
      route.path = '/admin/amt/7'
      const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
      await settle()
      await button(w, 'amt-level-edit-71').trigger('click')
      await settle()
      const codeInput = w.find('input[data-testid="amt-level-code-input"]')
      expect((codeInput.element as HTMLInputElement).value).toBe('с3')
      expect(codeInput.attributes('disabled')).toBeDefined()
      await w.find('input[data-testid="amt-level-title-input"]').setValue('Старший профессионал')
      await button(w, 'amt-level-submit').trigger('click')
      await settle()
      expect(api.patchLevel).toHaveBeenCalledTimes(1)
      expect(api.patchLevel).toHaveBeenCalledWith(71, {
        level_title: 'Старший профессионал', description: 'Ведёт разработку ядра',
      })
    })

  it('«Удалить» уровень — модалка называет «Что»; подтверждение → removeLevel(71), отмена — запроса нет',
    async () => {
      signIn(['ROLE_C_IMPORT'])
      route.path = '/admin/amt/7'
      const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
      await settle()
      ask.mockResolvedValueOnce(null) // первая модалка — отмена
      await button(w, 'amt-level-remove-71').trigger('click')
      await settle()
      expect(ask.mock.calls[0]![0].message).toContain('79.315 · с3 — Профессионал')
      expect(api.removeLevel).not.toHaveBeenCalled()
      await button(w, 'amt-level-remove-71').trigger('click')
      await settle()
      expect(api.removeLevel).toHaveBeenCalledWith(71)
      expect(api.codes).toHaveBeenCalledTimes(2)
    })

  it('«Добавить вилку» → createBand(код, уровень, квалификация, суммы); вилка не растёт — запрос не уходит',
    async () => {
      signIn(['ROLE_C_IMPORT', 'ROLE_V_AMT_BANDS'])
      route.path = '/admin/amt/7'
      const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
      await settle()
      await button(w, 'amt-tab-market').trigger('click')
      await nextTick()
      await button(w, 'amt-market-add').trigger('click')
      await settle()
      expect(w.find('[data-testid="market-band-dialog"]').exists()).toBe(true)
      expect(api.qualifications).toHaveBeenCalledTimes(1) // известные значения — подсказка ввода
      await setSelect(w, 'market-band-grade-select', 'с3')
      await setSelect(w, 'market-band-qualification-select', 'Новая квалификация') // новое значение
      setNumber(w, 'market-band-min-input', 300000)
      setNumber(w, 'market-band-avg-input', 200000) // Min > Avg
      setNumber(w, 'market-band-max-input', 400000)
      setNumber(w, 'market-band-bonus-input', 25)
      await nextTick()
      await button(w, 'market-band-submit').trigger('click')
      await settle()
      expect(api.createBand).not.toHaveBeenCalled()
      expect(w.find('#market-band-err-min_rub').text()).toContain('Min ≤ Avg ≤ Max')
      setNumber(w, 'market-band-avg-input', 350000)
      await nextTick()
      await button(w, 'market-band-submit').trigger('click')
      await settle()
      expect(api.createBand).toHaveBeenCalledWith({
        amt_code: '79.315', amt_grade: 'с3', qualification: 'Новая квалификация',
        min_rub: 300000, avg_rub: 350000, max_rub: 400000, bonus_pct: 25, effective_from: null,
      })
      expect(api.bands).toHaveBeenCalledTimes(2) // вкладка перечитана
    })

  it('«Изменить» вилку → patchBand(31, суммы и премия) — ключ и дата не уходят; «Удалить» → removeBand(32)',
    async () => {
      signIn(['ROLE_C_IMPORT', 'ROLE_V_AMT_BANDS'])
      route.path = '/admin/amt/7'
      const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
      await settle()
      await button(w, 'amt-tab-market').trigger('click')
      await nextTick()
      await button(w, 'amt-market-edit-31').trigger('click')
      await settle()
      expect(comp(w, 'market-band-grade-select').props('disabled')).toBe(true)
      expect(comp(w, 'market-band-qualification-select').props('disabled')).toBe(true)
      expect(comp(w, 'market-band-min-input').props('modelValue')).toBe(150000)
      expect(w.find('[data-testid="market-band-from-input"]').exists()).toBe(false) // дата не правится
      setNumber(w, 'market-band-min-input', 120000)
      await nextTick()
      await button(w, 'market-band-submit').trigger('click')
      await settle()
      expect(api.patchBand).toHaveBeenCalledTimes(1)
      expect(api.patchBand).toHaveBeenCalledWith(31, {
        min_rub: 120000, avg_rub: 200000, max_rub: 260000, bonus_pct: 25,
      })
      // удаление — модалка с «Что», подтверждение → запрос с id вилки
      await button(w, 'amt-market-remove-32').trigger('click')
      await settle()
      expect(ask.mock.calls[0]![0].message).toContain('79.315 · р2 · Руководитель группы')
      expect(api.removeBand).toHaveBeenCalledWith(32)
    })

  it('должность не найдена — понятное пустое состояние', async () => {
    const w = mount(AmtTab, { props: { codeId: 99 }, ...MOUNT })
    await settle()
    expect(api.codes).toHaveBeenCalled()
    expect(w.find('[data-testid="amt-not-found"]').text()).toContain('не найдена')
    // стрелки «← К должностям АМТ» нет — возврат крошкой-родителем
    expect(button(w, 'amt-back').exists()).toBe(false)
  })

  it('без права импорта — правок нет: ни описания, ни уровней, ни вилок (право раньше кнопки, Ф2)',
    async () => {
      signIn(['ROLE_V_AMT_BANDS']) // вилки читаются, править нельзя
      const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
      await settle()
      expect(button(w, 'amt-card-edit').exists()).toBe(false)
      // уровни — на месте (чтение без права записи); кнопки и колонки действий нет
      const levels = w.find('[data-testid="amt-levels"]')
      expect(levels.text()).toContain('Профессионал')
      expect(button(w, 'amt-level-add').exists()).toBe(false)
      expect(w.find('[data-testid^="amt-level-edit-"]').exists()).toBe(false)
      expect(levels.text()).not.toContain('Действия')
      await button(w, 'amt-tab-market').trigger('click')
      await nextTick()
      expect(w.find('[data-testid="amt-market-bands"]').text()).toContain('Инженер-разработчик')
      expect(button(w, 'amt-market-add').exists()).toBe(false)
      expect(w.find('[data-testid^="amt-market-edit-"]').exists()).toBe(false)
    })
})
