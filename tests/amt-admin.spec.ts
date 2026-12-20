import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount, config, enableAutoUnmount } from '@vue/test-utils'
import { reactive } from 'vue'
import { routeLocationKey } from 'vue-router'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import type { AmtCodeOut, AmtLevelOut } from '../src/api/endpoints'
import { pageLabel } from '../src/composables/usePageLabel'
import type { ConfirmOptions } from '../src/composables/useAppConfirm'

// Раздел «Должности АМТ» (change position-dictionaries): внешняя рамка должностей
// (список → карточка с уровнями), расшифровка уровней — общий глоссарий. Мокается
// только API-слой и модалка подтверждения; действия проверяются
// «клик → уходящий запрос с конкретными аргументами».
const { ask, api, pushMock, replaceMock, backMock } = vi.hoisted(() => ({
  ask: vi.fn<(options: ConfirmOptions) => Promise<string | null>>(async () => ''),
  pushMock: vi.fn(), replaceMock: vi.fn(), backMock: vi.fn(),
  api: { codes: vi.fn(), levels: vi.fn(), patchCode: vi.fn(), patchLevel: vi.fn(),
    createLevel: vi.fn(), bands: vi.fn(), positionsList: vi.fn() },
}))

vi.mock('../src/api/endpoints', () => ({
  amtApi: { codes: api.codes, levels: api.levels, patchCode: api.patchCode,
    patchLevel: api.patchLevel, createLevel: api.createLevel, bands: api.bands },
  positionsApi: { list: api.positionsList },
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
// глоссарий уровней: строка есть только у «с3» — «Расшифровка» правит её, «р2»
// получает действие «Добавить расшифровку» (приёмка 20.12)
const LEVELS: AmtLevelOut[] = [
  { id: 5, code: 'с3', kind: 'specialist', title: 'Профессионал',
    description: 'Самостоятельно решает задачи', comment: 'основной уровень команды',
    example: 'Спроектировал и разработал модуль расчёта' },
]
const POSITIONS = [
  { id: 3, name: 'Разработчик бэкенд', employees: 12, rates: 3 },
]
const CODE_BANDS = [
  { id: 21, position_name: 'Разработчик бэкенд', grade: 'Основной 3' },
  { id: 22, position_name: 'Разработчик бэкенд', grade: 'Основной 2' },
  { id: 23, position_name: 'Аналитик', grade: 'Основной 2' },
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
  api.levels.mockResolvedValue(LEVELS)
  api.patchCode.mockResolvedValue(CODES[0]!)
  api.patchLevel.mockResolvedValue(LEVELS[0]!)
  api.createLevel.mockResolvedValue(LEVELS[0]!)
  api.bands.mockResolvedValue(CODE_BANDS)
  api.positionsList.mockResolvedValue(POSITIONS)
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
  it('описания и уровни; «Расшифровка» у уровня со строкой глоссария, «Добавить расшифровку» — без неё',
    async () => {
      signIn(['ROLE_C_IMPORT'])
      route.path = '/admin/amt/7'
      const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
      await settle()
      expect(api.codes).toHaveBeenCalled()
      expect(api.levels).toHaveBeenCalledTimes(1) // глоссарий — для пометки «Расшифровка»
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
      // «Расшифровка» — у «с3» (строка глоссария)…
      expect(button(w, 'amt-level-edit-71').exists()).toBe(true)
      // …«Добавить расшифровку» — у «р2» (строки глоссария нет; приёмка 20.12)
      expect(button(w, 'amt-level-add-72').exists()).toBe(true)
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

  it('«Должности со ставками этого кода»: должности-ссылки с грейдами, сумм вилки нет (П.6)',
    async () => {
      signIn(['ROLE_C_IMPORT', 'ROLE_V_AMT_BANDS'])
      route.path = '/admin/amt/7'
      const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
      await settle()
      // ставки кода запрошены по коду (зарплатное право есть)
      expect(api.bands).toHaveBeenCalledWith(undefined, '79.315')
      const note = w.find('[data-testid="amt-card-bands"]')
      expect(note.exists()).toBe(true)
      expect(note.text()).toContain('Должности со ставками этого кода')
      // должность из справочника — названием-ссылкой на карточку
      const links = note.findAll('[data-testid^="amt-band-position-"]')
      expect(links.map((l) => l.attributes('data-to'))).toEqual(['/admin/positions/3'])
      // грейды должности названы рядом со ссылкой; должность вне справочника — текстом
      expect(note.text()).toContain('грейды Основной 3, Основной 2')
      expect(note.text()).toContain('Аналитик')
      // сумм вилки в строке нет (спека)
      expect(note.text()).not.toContain('150')
      // вторая таблица в карточку не добавлена
      expect(w.findAll('.p-datatable')).toHaveLength(1)
    })

  it('ставок у кода нет — «Ставок с этим кодом нет»', async () => {
    signIn(['ROLE_C_IMPORT', 'ROLE_V_AMT_BANDS'])
    api.bands.mockResolvedValue([])
    const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
    await settle()
    expect(w.find('[data-testid="amt-card-bands"]').text()).toContain('Ставок с этим кодом нет')
  })

  it('без зарплатного права запросов ставок нет и блока нет (проверка №2)', async () => {
    // класс из проверки №2: право импорта без зарплатного — запрос дал бы 403-тост
    signIn(['ROLE_C_IMPORT'])
    const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
    await settle()
    expect(api.bands).not.toHaveBeenCalled()
    expect(api.positionsList).not.toHaveBeenCalled()
    expect(w.find('[data-testid="amt-card-bands"]').exists()).toBe(false)
    // уровни при этом на месте
    expect(w.find('[data-testid="amt-levels"]').text()).toContain('Профессионал')
  })

  it('«Расшифровка» — диалог строки глоссария → patchLevel(5, …) → карточка перечитана',
    async () => {
      signIn(['ROLE_C_IMPORT'])
      const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
      await settle()
      await button(w, 'amt-level-edit-71').trigger('click')
      await settle()
      const dialog = w.find('[data-testid="amt-level-dialog"]')
      expect(dialog.exists()).toBe(true)
      expect(dialog.text()).toContain('с3')
      // поля собраны со строки глоссария
      expect((w.find('input[data-testid="amt-level-title-input"]').element as HTMLInputElement).value)
        .toBe('Профессионал')
      await w.find('input[data-testid="amt-level-title-input"]').setValue('Старший профессионал')
      await w.find('textarea[data-testid="amt-level-example-input"]').setValue('Разработал сервис Y')
      await w.find('[data-testid="amt-level-submit"]').trigger('click')
      await settle()
      expect(api.patchLevel).toHaveBeenCalledTimes(1)
      expect(api.patchLevel).toHaveBeenCalledWith(5, {
        title: 'Старший профессионал',
        description: 'Самостоятельно решает задачи',
        comment: 'основной уровень команды',
        example: 'Разработал сервис Y',
      })
      expect(api.codes).toHaveBeenCalledTimes(2)
      expect(api.levels).toHaveBeenCalledTimes(2)
    })

  it('«Добавить расшифровку» — тип из существующих, POST /staff/amt/levels с кодом уровня (П.9)',
    async () => {
      signIn(['ROLE_C_IMPORT'])
      api.createLevel.mockResolvedValue({ ...LEVELS[0]!, id: 6, code: 'р2' })
      const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
      await settle()
      await button(w, 'amt-level-add-72').trigger('click')
      await settle()
      const dialog = w.find('[data-testid="amt-level-dialog"]')
      expect(dialog.exists()).toBe(true)
      expect(dialog.text()).toContain('р2')
      // тип — выбором из типов существующих расшифровок
      const kindSelect = w.findComponent('[data-testid="amt-level-kind-select"]') as unknown as
        { vm: { $emit: (event: string, ...args: unknown[]) => void }; props: (key: string) => unknown }
      expect(kindSelect.props('options')).toEqual(['specialist'])
      // пустой тип — запрос не уходит, ошибка у поля и сводка с числом ошибок (№6)
      await w.find('[data-testid="amt-level-submit"]').trigger('click')
      await settle()
      expect(api.createLevel).not.toHaveBeenCalled()
      expect(w.find('.f-err').text()).toContain('выберите тип')
      expect(w.find('[data-testid="amt-level-errors"]').text()).toContain('Ошибок: 1')
      await kindSelect.vm.$emit('update:modelValue', 'specialist')
      await w.find('input[data-testid="amt-level-title-input"]').setValue('Руководитель направления')
      await w.find('[data-testid="amt-level-submit"]').trigger('click')
      await settle()
      expect(api.createLevel).toHaveBeenCalledTimes(1)
      expect(api.createLevel).toHaveBeenCalledWith({
        code: 'р2', kind: 'specialist', title: 'Руководитель направления',
        description: '', comment: '', example: '',
      })
      // после сохранения карточка перечитана — строка получает «Расшифровку»
      expect(api.levels).toHaveBeenCalledTimes(2)
      expect(api.codes).toHaveBeenCalledTimes(2)
    })

  it('описание правится из карточки тем же диалогом → patchCode(7, …)', async () => {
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

  it('должность не найдена — понятное пустое состояние', async () => {
    const w = mount(AmtTab, { props: { codeId: 99 }, ...MOUNT })
    await settle()
    expect(api.codes).toHaveBeenCalled()
    expect(w.find('[data-testid="amt-not-found"]').text()).toContain('не найдена')
    // стрелки «← К должностям АМТ» нет — возврат крошкой-родителем
    expect(button(w, 'amt-back').exists()).toBe(false)
  })

  it('без права импорта — правок нет: ни описания, ни расшифровки', async () => {
    const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
    await settle()
    expect(button(w, 'amt-card-edit').exists()).toBe(false)
    expect(button(w, 'amt-level-edit-71').exists()).toBe(false)
    expect(button(w, 'amt-level-add-72').exists()).toBe(false)
    // уровни и описания — на месте (чтение без права записи)
    expect(w.find('[data-testid="amt-levels"]').text()).toContain('Профессионал')
  })
})
