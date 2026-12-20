import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount, config, enableAutoUnmount } from '@vue/test-utils'
import { reactive } from 'vue'
import { routeLocationKey } from 'vue-router'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import type { AmtBandOut, PositionOut } from '../src/api/endpoints'
import type { ConfirmOptions } from '../src/composables/useAppConfirm'

// Раздел «Должности» (change position-dictionaries): справочник внутренних должностей
// (список → карточка со ставками). Мокается только API-слой и модалка подтверждения;
// действия проверяются «клик → уходящий запрос с конкретными аргументами».
const { ask, api, pushMock, replaceMock, backMock } = vi.hoisted(() => ({
  ask: vi.fn<(options: ConfirmOptions) => Promise<string | null>>(async () => ''),
  pushMock: vi.fn(), replaceMock: vi.fn(), backMock: vi.fn(),
  api: {
    list: vi.fn(), create: vi.fn(), rename: vi.fn(), remove: vi.fn(),
    bands: vi.fn(), createBand: vi.fn(), patchBand: vi.fn(), removeBand: vi.fn(),
  },
}))

vi.mock('../src/api/endpoints', () => ({
  positionsApi: { list: api.list, create: api.create, rename: api.rename, remove: api.remove },
  amtApi: { bands: api.bands, createBand: api.createBand, patchBand: api.patchBand,
    removeBand: api.removeBand },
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
  { id: 3, name: 'Разработчик бэкенд', employees: 12, rates: 3 },
  { id: 4, name: 'Аналитик', employees: 5, rates: 1 },
]
const BANDS: AmtBandOut[] = [
  { id: 21, position_name: 'Разработчик бэкенд', grade: 'Основной 3', spec: 'Backend, Python',
    amt_code: '79.315', amt_grade: 'с3', qualification: null, min_rub: 150000, avg_rub: 200000,
    max_rub: 260000, bonus_pct: 25, comment: null, effective_from: '2026-09-07',
    spec_kind: 'specialist', spec_track: 'Backend', spec_tech: 'Python', in_use: true },
  // вторая ставка той же пары должность × грейд — по уровню АМТ; вилку сотрудника даёт первая
  { id: 22, position_name: 'Разработчик бэкенд', grade: 'Основной 3', spec: 'flead, Backend',
    amt_code: '79.315', amt_grade: 'р2', qualification: 'Ведущий инженер', min_rub: 180000,
    avg_rub: 230000, max_rub: 300000, bonus_pct: null, comment: null, effective_from: '',
    spec_kind: 'flead', spec_track: 'Backend', spec_tech: '', in_use: false },
]

/** адрес админки теста: вкладка «Должности»; в тестах меняется как при переходе */
const route = reactive({ path: '/admin/positions', fullPath: '/admin/positions', query: {},
  params: {}, hash: '', name: 'positions', meta: {}, matched: [] })
const MOUNT = {
  global: {
    stubs: { teleport: true, renderStubDefaultSlot: true },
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
  route.path = '/admin/positions'
  route.query = {}
  ask.mockResolvedValue('')
  api.list.mockResolvedValue(POSITIONS)
  api.bands.mockResolvedValue(BANDS)
  api.create.mockResolvedValue({ id: 9, name: 'X', employees: 0, rates: 0 })
  api.rename.mockResolvedValue({ ...POSITIONS[0]!, name: 'Y' })
  api.createBand.mockResolvedValue(BANDS[0])
  api.patchBand.mockResolvedValue(BANDS[0]!)
  // замена адреса (вкладка в query) — как настоящий роутер меняет адрес страницы
  replaceMock.mockImplementation(({ query }: { query: Record<string, string> }) => { route.query = query })
  signIn(['ROLE_V_EMPLOYEE_ANY'])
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

  it('«Добавить должность» — модалка с полем → create ровно с введённым именем → список перечитан',
    async () => {
      signIn(['ROLE_C_IMPORT'])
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
    signIn(['ROLE_C_IMPORT'])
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
      signIn(['ROLE_C_IMPORT'])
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
      signIn(['ROLE_C_IMPORT'])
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

  it('ставки читаются по имени должности; вилка — с разделителями; тег «Вилка сотрудника» только у in_use',
    async () => {
      const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
      await settle()
      // должность найдена в справочнике, ставки запрошены её именем
      expect(api.list).toHaveBeenCalled()
      expect(api.bands).toHaveBeenCalledTimes(1)
      expect(api.bands).toHaveBeenCalledWith('Разработчик бэкенд')
      expect(w.find('[data-testid="position-card-title"]').text()).toBe('Разработчик бэкенд')
      expect(w.find('[data-testid="position-card-meta"]').text()).toContain('Сотрудников: 12')
      expect(w.find('[data-testid="position-card-meta"]').text()).toContain('Ставок: 3')
      // вилка min – avg – max, рубли с разделителями (как в BandBar)
      expect(w.find('[data-testid="band-range-21"]').text())
        .toBe(`150${sep}000 – 200${sep}000 – 260${sep}000`)
      // премия и пустые значения — прочерком
      expect(w.find('[data-testid="position-bands"]').text()).toContain('25%')
      // вид ставки — пилюлей по spec_kind
      expect(w.find('[data-testid="position-bands"]').text()).toContain('специалист')
      expect(w.find('[data-testid="position-bands"]').text()).toContain('функц. руководитель')
      // дата — дд.мм.гггг
      expect(w.find('[data-testid="position-bands"]').text()).toContain('07.09.2026')
      // помечена ровно одна ставка — первая по порядку (специальность, уровень АМТ)
      expect(button(w, 'band-in-use-21').exists()).toBe(true)
      expect(button(w, 'band-in-use-22').exists()).toBe(false)
    })

  it('«Добавить ставку» — диалог с полями BandIn, должность подставлена → createBand с объектом',
    async () => {
      signIn(['ROLE_C_IMPORT'])
      const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
      await settle()
      await button(w, 'band-add').trigger('click')
      await settle()
      const dialog = w.find('[data-testid="band-dialog"]')
      expect(dialog.exists()).toBe(true)
      expect(dialog.text()).toContain('Разработчик бэкенд')
      await w.find('input[data-testid="band-grade-input"]').setValue('Основной 2')
      await w.find('input[data-testid="band-spec-input"]').setValue('Backend, Go')
      await w.find('input[data-testid="band-amt-code-input"]').setValue('79.315')
      await w.find('input[data-testid="band-amt-grade-input"]').setValue('с2')
      await w.find('input[data-testid="band-min-input"]').setValue('120000')
      await w.find('input[data-testid="band-avg-input"]').setValue('150000')
      await w.find('input[data-testid="band-max-input"]').setValue('190000')
      await w.find('input[data-testid="band-bonus-input"]').setValue('20')
      await w.find('input[data-testid="band-from-input"]').setValue('2026-12-01')
      await w.find('[data-testid="band-submit"]').trigger('click')
      await settle()
      expect(api.createBand).toHaveBeenCalledTimes(1)
      expect(api.createBand).toHaveBeenCalledWith({
        position_name: 'Разработчик бэкенд', grade: 'Основной 2', spec: 'Backend, Go',
        amt_code: '79.315', amt_grade: 'с2', qualification: null,
        min_rub: 120000, avg_rub: 150000, max_rub: 190000,
        bonus_pct: 20, effective_from: '2026-12-01',
      })
      // после сохранения ставки перечитаны
      expect(api.bands).toHaveBeenCalledTimes(2)
    })

  it('«Изменить» — поля собраны со ставки → patchBand(21, BandPatch)', async () => {
    signIn(['ROLE_C_IMPORT'])
    const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
    await settle()
    await button(w, 'band-edit-21').trigger('click')
    await settle()
    // поля — с правимой ставки (грейд при правке не меняется)
    expect((w.find('input[data-testid="band-grade-input"]').element as HTMLInputElement).value)
      .toBe('Основной 3')
    expect(w.find('input[data-testid="band-grade-input"]').attributes('disabled')).toBeDefined()
    await w.find('input[data-testid="band-avg-input"]').setValue('210000')
    await w.find('input[data-testid="band-bonus-input"]').setValue('')
    await w.find('[data-testid="band-submit"]').trigger('click')
    await settle()
    expect(api.patchBand).toHaveBeenCalledTimes(1)
    expect(api.patchBand).toHaveBeenCalledWith(21, {
      spec: 'Backend, Python', amt_code: '79.315', amt_grade: 'с3', qualification: null,
      min_rub: 150000, avg_rub: 210000, max_rub: 260000, bonus_pct: null,
    })
  })

  it('«Удалить» ставки — подтверждение → removeBand(21) → ставки перечитаны', async () => {
    signIn(['ROLE_C_IMPORT'])
    const w = mount(PositionsTab, { props: { positionId: 3 }, ...MOUNT })
    await settle()
    ask.mockResolvedValueOnce('')
    await button(w, 'band-remove-21').trigger('click')
    await settle()
    expect(ask.mock.calls[0]![0].header).toBe('Удалить ставку?')
    expect(api.removeBand).toHaveBeenCalledTimes(1)
    expect(api.removeBand).toHaveBeenCalledWith(21)
    expect(api.bands).toHaveBeenCalledTimes(2)
    // отмена — без запроса
    ask.mockResolvedValueOnce(null)
    await button(w, 'band-remove-22').trigger('click')
    await settle()
    expect(api.removeBand).toHaveBeenCalledTimes(1)
  })

  it('должность не найдена — понятное пустое состояние, ставки не запрашиваются', async () => {
    const w = mount(PositionsTab, { props: { positionId: 99 }, ...MOUNT })
    await settle()
    expect(api.list).toHaveBeenCalled()
    expect(api.bands).not.toHaveBeenCalled()
    expect(w.find('[data-testid="position-not-found"]').text()).toContain('не найдена')
    expect(button(w, 'position-back').text()).toContain('К должностям')
  })
})
