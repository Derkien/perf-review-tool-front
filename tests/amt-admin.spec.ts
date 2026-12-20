import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount, config, enableAutoUnmount } from '@vue/test-utils'
import { reactive } from 'vue'
import { routeLocationKey } from 'vue-router'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import type { AmtCodeOut, AmtLevelOut } from '../src/api/endpoints'
import type { ConfirmOptions } from '../src/composables/useAppConfirm'

// Раздел «Должности АМТ» (change position-dictionaries): внешняя рамка должностей
// (список → карточка с уровнями), расшифровка уровней — общий глоссарий. Мокается
// только API-слой и модалка подтверждения; действия проверяются
// «клик → уходящий запрос с конкретными аргументами».
const { ask, api, pushMock, replaceMock, backMock } = vi.hoisted(() => ({
  ask: vi.fn<(options: ConfirmOptions) => Promise<string | null>>(async () => ''),
  pushMock: vi.fn(), replaceMock: vi.fn(), backMock: vi.fn(),
  api: { codes: vi.fn(), levels: vi.fn(), patchCode: vi.fn(), patchLevel: vi.fn() },
}))

vi.mock('../src/api/endpoints', () => ({
  amtApi: { codes: api.codes, levels: api.levels, patchCode: api.patchCode,
    patchLevel: api.patchLevel },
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
    description_short: 'Разработка',
    levels: [
      { id: 71, amt_code: '79.315', level_code: 'с3', level_title: 'Профессионал',
        description: 'Ведёт разработку ядра' },
      { id: 72, amt_code: '79.315', level_code: 'р2', level_title: 'Руководитель направления',
        description: 'Отвечает за направление разработки' },
    ] },
  { id: 8, code: '81.001', activity: 'Системный анализ', description: '', description_short: '',
    levels: [] },
]
// глоссарий уровней: строка есть только у «с3» — расшифровка правится только у него
const LEVELS: AmtLevelOut[] = [
  { id: 5, code: 'с3', kind: 'specialist', title: 'Профессионал',
    description: 'Самостоятельно решает задачи', comment: 'основной уровень команды',
    example: 'Спроектировал и разработал модуль расчёта' },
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
  route.path = '/admin/amt'
  route.query = {}
  ask.mockResolvedValue('')
  api.codes.mockResolvedValue(CODES)
  api.levels.mockResolvedValue(LEVELS)
  api.patchCode.mockResolvedValue(CODES[0]!)
  api.patchLevel.mockResolvedValue(LEVELS[0]!)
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
    })

  it('код — ссылка на карточку', async () => {
    const w = mount(AmtTab, MOUNT)
    await settle()
    await button(w, 'amt-open-7').trigger('click')
    expect(pushMock).toHaveBeenCalledWith('/admin/amt/7')
    expect(pushMock).toHaveBeenCalledTimes(1)
  })

  it('поиск по коду и направлению — на клиенте', async () => {
    const w = mount(AmtTab, MOUNT)
    await settle()
    const rows = () => w.findAll('[data-testid^="amt-open-"]').map((x) => x.attributes('data-testid'))
    expect(rows()).toEqual(['amt-open-7', 'amt-open-8'])
    await w.find('input[data-testid="filter-amt-q"]').setValue('79')
    expect(rows()).toEqual(['amt-open-7'])
    await w.find('input[data-testid="filter-amt-q"]').setValue('АНАЛИЗ')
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
  it('описания и уровни должности; «Расшифровка» только у уровня со строкой глоссария',
    async () => {
      signIn(['ROLE_C_IMPORT'])
      const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
      await settle()
      expect(api.codes).toHaveBeenCalled()
      expect(api.levels).toHaveBeenCalledTimes(1) // глоссарий — для пометки «Расшифровка»
      expect(w.find('[data-testid="amt-card-title"]').text()).toBe('79.315 · Управление разработкой')
      expect(w.find('[data-testid="amt-card-short"]').text()).toContain('Разработка')
      expect(w.find('[data-testid="amt-card-description"]').text())
        .toContain('Управление командами разработки')
      const levels = w.find('[data-testid="amt-levels"]').text()
      expect(levels).toContain('с3')
      expect(levels).toContain('Профессионал')
      expect(levels).toContain('Ведёт разработку ядра')
      expect(levels).toContain('р2')
      // расшифровка есть у «с3» (строка глоссария) и нет у «р2»
      expect(button(w, 'amt-level-edit-71').exists()).toBe(true)
      expect(button(w, 'amt-level-edit-72').exists()).toBe(false)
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

  it('должность не найдена — понятное пустое состояние и возврат к списку', async () => {
    const w = mount(AmtTab, { props: { codeId: 99 }, ...MOUNT })
    await settle()
    expect(api.codes).toHaveBeenCalled()
    expect(w.find('[data-testid="amt-not-found"]').text()).toContain('не найдена')
    expect(button(w, 'amt-back').text()).toContain('К должностям АМТ')
  })

  it('без права импорта — правок нет: ни описания, ни расшифровки', async () => {
    const w = mount(AmtTab, { props: { codeId: 7 }, ...MOUNT })
    await settle()
    expect(button(w, 'amt-card-edit').exists()).toBe(false)
    expect(button(w, 'amt-level-edit-71').exists()).toBe(false)
    // уровни и описания — на месте (чтение без права записи)
    expect(w.find('[data-testid="amt-levels"]').text()).toContain('Профессионал')
  })
})
