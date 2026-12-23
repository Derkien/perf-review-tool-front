import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { defineComponent, h } from 'vue'

// Матрица «право × роль» (change access-rights-matrix, приёмка 20.12): вкладки-разделы
// с адресом ?group=…, глобальный поиск по всем разделам с меткой раздела, валидаторы
// (право без ролей, роль без пользователей, «Только проблемы»), состояния ячеек из
// base/effective, черновик и одно сохранение полным словарём. Подтверждение —
// РЕАЛЬНАЯ модалка useAppConfirm; мокается только API-слой.

const CATALOG = {
  roles: [
    { code: 'employee', description: 'Сотрудник: самооценка и задания', users_count: 12 },
    { code: 'line-manager', description: 'Линейный руководитель: оценки подчинённых', users_count: 0 },
  ],
  superuser_role: 'admin',
  permissions: [
    { code: 'ROLE_R_STAFF', title: 'Список сотрудников', group: 'Кадры',
      description: 'Просмотр кадрового справочника',
      base: { employee: true, 'line-manager': true },
      effective: { employee: true, 'line-manager': true } },
    { code: 'ROLE_V_SALARY_ANY', title: 'Зарплаты всех сотрудников', group: 'Кадры',
      description: 'Просмотр зарплат без ограничений подразделения',
      base: { employee: false, 'line-manager': false },
      effective: { employee: true, 'line-manager': false } },
    { code: 'ROLE_R_DASHBOARD', title: 'Дашборд цикла', group: 'Цикл',
      description: 'Показатели цикла ревью',
      base: { employee: false, 'line-manager': true },
      effective: { employee: false, 'line-manager': false } },
  ],
  matrix: { employee: { ROLE_V_SALARY_ANY: true }, 'line-manager': { ROLE_R_DASHBOARD: false } },
}

const { pushMock, replaceMock, routeState } = vi.hoisted(() => ({
  pushMock: vi.fn(), replaceMock: vi.fn(async () => undefined),
  routeState: { query: {} as Record<string, string> } }))

vi.mock('../src/api/endpoints', () => ({
  adminApi: {
    permissionsCatalog: vi.fn(async () => CATALOG),
    putSettings: vi.fn(async () => ({})),
  },
}))
// guard-хуки компонента — вне роутера регистрация опускается; адреса ссылок проверяем
// по RouterLink-стабу; query — мутабельный стенд: тест «раздел из адреса» кладёт group
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
  useRoute: () => ({ path: '/admin/rights', params: { section: 'rights' }, query: routeState.query }),
  onBeforeRouteUpdate: () => undefined,
  onBeforeRouteLeave: () => undefined,
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

// захват значений v-tooltip: код права, состояния ячейки и пояснения проблем живут
// только в подсказках
const tips = new Map<Element, unknown>()
const tooltip = {
  mounted(el: Element, binding: { value: unknown }) { tips.set(el, binding.value) },
  updated(el: Element, binding: { value: unknown }) { tips.set(el, binding.value) },
}

config.global.stubs = { ...config.global.stubs,
  RouterLink: { template: '<a :href="to"><slot /></a>', props: ['to'] } }
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]
config.global.config.warnHandler = () => undefined

import RightsMatrix from '../src/components/RightsMatrix.vue'
import AppConfirmDialog from '../src/components/AppConfirmDialog.vue'
import { adminApi } from '../src/api/endpoints'
import { useAppConfirm } from '../src/composables/useAppConfirm'

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

const MatrixWithDialog = defineComponent({
  render: () => h('div', [h(RightsMatrix), h(AppConfirmDialog)]),
})

const mountMatrix = () => mount(MatrixWithDialog, {
  global: { stubs: { teleport: true }, directives: { tooltip } } })

/** ячейка: testid ложится на корень ToggleSwitch (fallthrough), вход — его input;
 *  метка состояния и подсказка — на родительском div.cell */
const cell = (w: ReturnType<typeof mount>, role: string, code: string) =>
  w.find(`[data-testid="cell-${role}-${code}"]`)
const cellBox = (w: ReturnType<typeof mount>, role: string, code: string) =>
  cell(w, role, code).element.parentElement as HTMLElement
const switchInput = (w: ReturnType<typeof mount>, role: string, code: string) =>
  cell(w, role, code).find('[role="switch"]')

/** подсказка v-tooltip: значение захватывает стаб-директива */
const tipValue = (el: Element) => tips.get(el)

const permRowTitles = (w: ReturnType<typeof mount>) =>
  w.findAll('tbody tr').map((r) => r.find('.perm-title').exists() ? r.find('.perm-title').text() : '')
    .filter((t) => t)

/** вкладка раздела: клик по Tab (testid = метка раздела без пробелов) */
const tabClick = (w: ReturnType<typeof mount>, group: string) =>
  w.find(`[data-testid="rights-tab-${group.replaceAll(' ', '-')}"]`).trigger('click')

describe('RightsMatrix: вкладки-разделы и адрес', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeState.query = {}
    useAppConfirm().state.value = null
  })

  it('вкладка — раздел каталога: на вкладке только его права, клик пишет group в адрес', async () => {
    const w = mountMatrix()
    await settle()
    // первая вкладка «Кадры»: права кадров — цикловых нет
    expect(permRowTitles(w)).toEqual(['Список сотрудников', 'Зарплаты всех сотрудников'])
    await tabClick(w, 'Цикл')
    await settle()
    expect(permRowTitles(w)).toEqual(['Дашборд цикла'])
    expect(replaceMock).toHaveBeenCalledWith({ query: { group: 'Цикл' } })
    await w.unmount()
  })

  it('раздел из адреса (?group=) открывается при загрузке — рефреш вкладку сохраняет', async () => {
    routeState.query = { group: 'Цикл' }
    const w = mountMatrix()
    await settle()
    expect(permRowTitles(w)).toEqual(['Дашборд цикла'])
    await w.unmount()
  })

  it('три состояния из base/effective: базовое (обычный вид), добавлено и снято — с метками', async () => {
    const w = mountMatrix()
    await settle()
    // базовое: включено, без метки, подсказка «Базовое право роли»
    expect((switchInput(w, 'employee', 'ROLE_R_STAFF').element as HTMLInputElement).checked).toBe(true)
    expect(cellBox(w, 'employee', 'ROLE_R_STAFF').textContent).not.toContain('добавлено')
    expect(tipValue(cellBox(w, 'employee', 'ROLE_R_STAFF'))).toBe('Базовое право роли')
    // добавлено: включено сверх базового набора — метка «добавлено»
    expect((switchInput(w, 'employee', 'ROLE_V_SALARY_ANY').element as HTMLInputElement).checked).toBe(true)
    expect(cellBox(w, 'employee', 'ROLE_V_SALARY_ANY').textContent).toContain('добавлено')
    // снятое базовое — на своей вкладке «Цикл»
    await tabClick(w, 'Цикл')
    await settle()
    expect((switchInput(w, 'line-manager', 'ROLE_R_DASHBOARD').element as HTMLInputElement).checked).toBe(false)
    expect(cellBox(w, 'line-manager', 'ROLE_R_DASHBOARD').textContent).toContain('снято')
    await w.unmount()
  })
})

describe('RightsMatrix: глобальный поиск и валидаторы', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeState.query = {}
    useAppConfirm().state.value = null
  })

  it('поиск — по всем разделам: право другой группы найдено с вкладки «Кадры», у строки метка раздела', async () => {
    const w = mountMatrix()
    await settle()
    await w.find('[data-testid="filter-rights-q"]').setValue('дашборд')
    await settle()
    expect(permRowTitles(w)).toEqual(['Дашборд цикла'])
    // метка раздела у строки + состояния по каждой роли (ячейки живые)
    const marks = w.findAll('[data-testid="rights-row-group"]')
    expect(marks.map((m) => m.text())).toContain('Цикл')
    expect(cell(w, 'line-manager', 'ROLE_R_DASHBOARD').exists()).toBe(true)
    // вкладка «Результаты поиска» активна, адрес не менялся (group прежней вкладки не тронут)
    expect(w.find('[data-testid="rights-tab-Цикл"]').exists()).toBe(true)
    expect(replaceMock).not.toHaveBeenCalled()
    // очистка — возврат к правам активной вкладки
    await w.find('[data-testid="filter-rights-q"]').setValue('')
    await settle()
    expect(permRowTitles(w)).toEqual(['Список сотрудников', 'Зарплаты всех сотрудников'])
    await w.unmount()
  })

  it('право без ролей (кроме администратора) — значок с подсказкой; выдача черновиком снимает значок', async () => {
    const w = mountMatrix()
    await settle()
    await tabClick(w, 'Цикл')
    await settle()
    const warn = w.find('[data-testid="rights-perm-warn-ROLE_R_DASHBOARD"]')
    expect(warn.exists()).toBe(true)
    expect(tipValue(warn.element)).toBe('Кроме администратора этим правом не обладает ни одна роль')
    // валидатор живой: выдали право черновиком — проблемы нет
    await switchInput(w, 'line-manager', 'ROLE_R_DASHBOARD').trigger('change')
    await settle()
    expect(w.find('[data-testid="rights-perm-warn-ROLE_R_DASHBOARD"]').exists()).toBe(false)
    await w.unmount()
  })

  it('право с ролями — без значка', async () => {
    const w = mountMatrix()
    await settle()
    expect(w.find('[data-testid="rights-perm-warn-ROLE_R_STAFF"]').exists()).toBe(false)
    expect(w.find('[data-testid="rights-perm-warn-ROLE_V_SALARY_ANY"]').exists()).toBe(false)
    await w.unmount()
  })

  it('роль без пользователей — значок в заголовке колонки с подсказкой; у роли с людьми значка нет', async () => {
    const w = mountMatrix()
    await settle()
    const warn = w.find('[data-testid="rights-role-warn-line-manager"]')
    expect(warn.exists()).toBe(true) // users_count: 0
    // два факта — строками, блоки через пустую строку (К18); широкая подсказка — строки не рвутся
    expect(tipValue(warn.element))
      .toEqual({ value: 'Роль ни на ком не висит\n\nНе назначена ни одному пользователю', class: 'tip-wide' })
    expect(w.find('[data-testid="rights-role-warn-employee"]').exists()).toBe(false)
    await w.unmount()
  })

  it('«Только проблемы» оставляет права без ролей; с поиском работает вместе', async () => {
    const w = mountMatrix()
    await settle()
    await w.find('[data-testid="rights-chip-problems"]').trigger('click')
    await settle()
    // на «Кадрах» проблемных прав нет
    expect(permRowTitles(w)).toEqual([])
    // поиск находит проблемное право из другого раздела — с меткой раздела
    await w.find('[data-testid="filter-rights-q"]').setValue('дашборд')
    await settle()
    expect(permRowTitles(w)).toEqual(['Дашборд цикла'])
    expect(w.findAll('[data-testid="rights-row-group"]').map((m) => m.text())).toContain('Цикл')
    await w.find('[data-testid="rights-chip-problems"]').trigger('click')
    await w.find('[data-testid="filter-rights-q"]').setValue('')
    await settle()
    expect(permRowTitles(w)).toEqual(['Список сотрудников', 'Зарплаты всех сотрудников'])
    await w.unmount()
  })

  it('поиск сужает права по названию; «Только отличия» — в пределах вкладки, по вкладкам — переходом', async () => {
    const w = mountMatrix()
    await settle()
    await w.find('[data-testid="filter-rights-q"]').setValue('зарплат')
    expect(permRowTitles(w)).toEqual(['Зарплаты всех сотрудников'])
    await w.find('[data-testid="filter-rights-q"]').setValue('')

    await w.find('[data-testid="rights-chip-diff"]').trigger('click')
    await settle()
    // «Зарплаты…» — добавленное право кадровой вкладки
    expect(permRowTitles(w)).toEqual(['Зарплаты всех сотрудников'])
    // отличия цикла — на своей вкладке, плашка переживает смену вкладки
    await tabClick(w, 'Цикл')
    await settle()
    expect(permRowTitles(w)).toEqual(['Дашборд цикла'])
    await w.find('[data-testid="rights-chip-diff"]').trigger('click')
    await settle()
    expect(permRowTitles(w)).toEqual(['Дашборд цикла'])
    await w.unmount()
  })

  it('программные коды — только в подсказках: в тексте страницы сырых кодов нет', async () => {
    const w = mountMatrix()
    await settle()
    expect(w.find('[data-testid="rights-matrix"]').text()).not.toContain('ROLE_')
    // код живёт в подсказке у названия права
    const title = w.find('.perm-title')
    expect(title.text()).toBe('Список сотрудников')
    expect(tipValue(title.element)).toBe('ROLE_R_STAFF')
    await w.unmount()
  })

  it('«Где действует» — ссылки производной меню; право без раздела — честная подпись', async () => {
    const w = mountMatrix()
    await settle()
    const staff = w.find('[data-testid="right-where-ROLE_R_STAFF"]')
    expect(staff.attributes('href')).toBe('/staff')
    // путь называет группу меню — как до раздела дойти кликами (Н6)
    expect(staff.text()).toBe('Организация → Сотрудники')
    const salary = w.find('[data-testid="right-where-ROLE_V_SALARY_ANY"]')
    expect(salary.exists()).toBe(false)
    expect(w.find('[data-testid="rights-matrix"]').text())
      .toContain('Своего раздела нет — действует внутри других экранов')
    await w.unmount()
  })

  it('колонка роли: название, число пользователей — ссылкой в «Пользователи и роли» с фильтром', async () => {
    const w = mountMatrix()
    await settle()
    const link = w.find('[data-testid="role-users-employee"]')
    expect(link.text()).toBe('12')
    expect(link.attributes('href')).toBe('/admin/users?role=employee')
    expect(w.find('[data-testid="role-users-line-manager"]').text()).toBe('0')
    expect(w.find('[data-testid="rights-matrix"]').text()).toContain('Список сотрудников')
    // суперпользователь в колонках не участвует
    expect(w.find('[data-testid="role-users-admin"]').exists()).toBe(false)
    await w.unmount()
  })

  it('узкий экран: выбор роли над таблицей, колонка только выбранной роли', async () => {
    const media = window.matchMedia
    window.matchMedia = ((q: string) => ({
      matches: q === '(max-width: 800px)', media: q, onchange: null,
      addListener: () => undefined, removeListener: () => undefined,
      addEventListener: () => undefined, removeEventListener: () => undefined,
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
    try {
      const w = mountMatrix()
      await settle()
      expect(w.find('[data-testid="rights-role-picker"]').exists()).toBe(true)
      expect(cell(w, 'employee', 'ROLE_R_STAFF').exists()).toBe(true)
      expect(cell(w, 'line-manager', 'ROLE_R_STAFF').exists()).toBe(false)
      await w.unmount()
    } finally {
      window.matchMedia = media
    }
  })
})

describe('RightsMatrix: пересечения ролей и выгрузка (change access-role-cards)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeState.query = {}
    useAppConfirm().state.value = null
  })

  const exportPerm = (effective: Record<string, boolean>) => ({
    code: 'ROLE_EXPORT_STAFF', title: 'Экспорт кадровых данных', group: 'Экспорт',
    description: 'Выгрузка кадровых данных сотрудников',
    base: { employee: false, 'line-manager': false }, effective,
  })
  const catalogWith = (exportPermEffective: Record<string, boolean>) => ({
    ...CATALOG,
    intersections: [{ key: 'manager-export-scope', trigger_roles: ['line-manager'],
                      restriction: 'Выгрузка ограничена подчинёнными руководителя.',
                      applies_to: 'GET /exports/*' }],
    permissions: [...CATALOG.permissions, exportPerm(exportPermEffective)],
  })

  it('у роли-триггера с EXPORT-правом — подсказка ограничения пересечения', async () => {
    vi.mocked(adminApi.permissionsCatalog)
      .mockResolvedValue(catalogWith({ employee: false, 'line-manager': true }))
    const w = mountMatrix()
    await settle()
    const hint = w.find('[data-testid="rights-intersection-hint"]')
    expect(hint.exists()).toBe(true)
    expect(w.find('[data-testid="rights-no-scope-hint"]').exists()).toBe(false)
    // словами матрицы: какие роли-колонки касаются, текст правила из каталога, пример,
    // «Касается» (заказчик 23.12: «Матрица прав — подсказка пересечения. Если честно, не понял»)
    expect(hint.text()).toContain('Роли «линейный руководитель»: выгрузка — только по своим подчинённым')
    expect(hint.text()).toContain('Выгрузка ограничена подчинёнными руководителя.')
    expect(hint.text()).toContain('Пример: у пользователя роли «линейный руководитель» и «сотрудник»')
    expect(hint.text()).toContain('Где действует: GET /exports/*')
    await w.unmount()
  })

  it('EXPORT-право у роли без руководящей — «вся компания», ограничения нет', async () => {
    vi.mocked(adminApi.permissionsCatalog)
      .mockResolvedValue(catalogWith({ employee: true, 'line-manager': false }))
    const w = mountMatrix()
    await settle()
    const hint = w.find('[data-testid="rights-no-scope-hint"]')
    expect(hint.exists()).toBe(true)
    expect(w.find('[data-testid="rights-intersection-hint"]').exists()).toBe(false)
    expect(hint.text()).toContain('Роли «сотрудник» без подчинённых: выгрузка — по всей компании')
    await w.unmount()
  })

  it('без действующих EXPORT-прав подсказок нет', async () => {
    vi.mocked(adminApi.permissionsCatalog)
      .mockResolvedValue(catalogWith({ employee: false, 'line-manager': false }))
    const w = mountMatrix()
    await settle()
    expect(w.find('[data-testid="rights-no-scope-hint"]').exists()).toBe(false)
    expect(w.find('[data-testid="rights-intersection-hint"]').exists()).toBe(false)
    await w.unmount()
  })
})

describe('RightsMatrix: черновик, сохранение и отмена', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeState.query = {}
    useAppConfirm().state.value = null
  })

  it('клик по ячейке меняет черновик на странице: трей «Изменения: 1», запросов нет', async () => {
    const w = mountMatrix()
    await settle()
    expect(w.find('[data-testid="rights-tray"]').exists()).toBe(false)
    await switchInput(w, 'employee', 'ROLE_R_STAFF').trigger('change')
    await settle()
    expect(w.find('[data-testid="rights-tray-count"]').text()).toBe('Изменения: 1')
    expect(w.find('[data-testid="rights-tray"]').text()).toContain('сотрудник: −Список сотрудников')
    expect(adminApi.putSettings).not.toHaveBeenCalled()
    await w.unmount()
  })

  it('«Сохранить»: модалка называет роли и воздействия; после подтверждения — один PUT полным словарём', async () => {
    const w = mountMatrix()
    await settle()
    await switchInput(w, 'employee', 'ROLE_R_STAFF').trigger('change')
    await settle()
    await w.find('[data-testid="rights-tray-save"]').trigger('click')
    await settle()

    const modal = w.find('.p-dialog')
    expect(modal.exists()).toBe(true)
    const text = modal.text()
    expect(text).toContain('сотрудник (12 пользователей):')
    expect(text).toContain('потеряют: Список сотрудников')
    expect(text).toContain('пропадут: Организация → Сотрудники')
    expect(text).not.toContain('ROLE_')

    const ok = modal.findAll('button').find((b) => b.text() === 'Сохранить')!
    expect(ok, 'кнопка «Сохранить» модалки').toBeTruthy()
    await ok.trigger('click')
    await settle()

    expect(adminApi.putSettings).toHaveBeenCalledTimes(1)
    expect(adminApi.putSettings).toHaveBeenCalledWith({
      role_permissions: {
        employee: { ROLE_R_STAFF: false, ROLE_V_SALARY_ANY: true, ROLE_R_DASHBOARD: false },
        'line-manager': { ROLE_R_STAFF: true, ROLE_V_SALARY_ANY: false, ROLE_R_DASHBOARD: false },
      },
    })
    // трей закрыт, каталог перечитан
    expect(w.find('[data-testid="rights-tray"]').exists()).toBe(false)
    expect(adminApi.permissionsCatalog).toHaveBeenCalledTimes(2)
    await w.unmount()
  })

  it('отмена черновика возвращает сохранённое: запросов нет', async () => {
    const w = mountMatrix()
    await settle()
    await switchInput(w, 'employee', 'ROLE_R_STAFF').trigger('change')
    await switchInput(w, 'line-manager', 'ROLE_R_STAFF').trigger('change')
    await settle()
    expect(w.find('[data-testid="rights-tray-count"]').text()).toBe('Изменения: 2')
    await w.find('[data-testid="rights-tray-cancel"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="rights-tray"]').exists()).toBe(false)
    expect((switchInput(w, 'employee', 'ROLE_R_STAFF').element as HTMLInputElement).checked).toBe(true)
    expect(adminApi.putSettings).not.toHaveBeenCalled()
    await w.unmount()
  })

  it('в модалке «Отмена» — PUT не уходит, трей остаётся', async () => {
    const w = mountMatrix()
    await settle()
    await switchInput(w, 'employee', 'ROLE_R_STAFF').trigger('change')
    await settle()
    await w.find('[data-testid="rights-tray-save"]').trigger('click')
    await settle()
    const modal = w.find('.p-dialog')
    const cancel = modal.findAll('button').find((b) => b.text() === 'Отмена')!
    await cancel.trigger('click')
    await settle()
    expect(adminApi.putSettings).not.toHaveBeenCalled()
    expect(w.find('[data-testid="rights-tray"]').exists()).toBe(true)
    await w.unmount()
  })
})
