import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { defineComponent, h } from 'vue'

// Матрица «право × роль» (change access-rights-matrix): состояния ячеек из
// base/effective, коды — только в подсказках, поиск и «Только отличия», ссылки
// «Где действует», черновик и одно сохранение полным словарём. Подтверждение —
// РЕАЛЬНАЯ модалка useAppConfirm; мокается только API-слой.

const CATALOG = {
  roles: [
    { code: 'employee', description: 'Сотрудник: самооценка и задания', users_count: 12 },
    { code: 'line-manager', description: 'Линейный руководитель: оценки подчинённых', users_count: 3 },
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

const { pushMock, replaceMock } = vi.hoisted(() => ({
  pushMock: vi.fn(), replaceMock: vi.fn(async () => undefined) }))

vi.mock('../src/api/endpoints', () => ({
  adminApi: {
    permissionsCatalog: vi.fn(async () => CATALOG),
    putSettings: vi.fn(async () => ({})),
  },
}))
// guard-хуки компонента — вне роутера регистрация опускается; адреса ссылок проверяем
// по RouterLink-стабу
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
  useRoute: () => ({ path: '/admin/rights', params: { section: 'rights' }, query: {} }),
  onBeforeRouteUpdate: () => undefined,
  onBeforeRouteLeave: () => undefined,
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

// захват значений v-tooltip: код права и состояния ячейки живут только в подсказках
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

describe('RightsMatrix: состояния ячеек и фильтры', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAppConfirm().state.value = null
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
    // снято: базовое право выключено — метка «снято»
    expect((switchInput(w, 'line-manager', 'ROLE_R_DASHBOARD').element as HTMLInputElement).checked).toBe(false)
    expect(cellBox(w, 'line-manager', 'ROLE_R_DASHBOARD').textContent).toContain('снято')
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
    expect(staff.text()).toBe('Сотрудники')
    const salary = w.find('[data-testid="right-where-ROLE_V_SALARY_ANY"]')
    expect(salary.exists()).toBe(false)
    expect(w.find('[data-testid="rights-matrix"]').text())
      .toContain('Своего раздела нет — действует внутри других экранов')
    await w.unmount()
  })

  it('поиск сужает права по названию; «Только отличия» оставляет добавленные и снятые', async () => {
    const w = mountMatrix()
    await settle()
    await w.find('[data-testid="filter-rights-q"]').setValue('зарплат')
    expect(permRowTitles(w)).toEqual(['Зарплаты всех сотрудников'])
    await w.find('[data-testid="filter-rights-q"]').setValue('')

    await w.find('[data-testid="rights-chip-diff"]').trigger('click')
    expect(permRowTitles(w)).toEqual(['Зарплаты всех сотрудников', 'Дашборд цикла'])
    await w.find('[data-testid="rights-chip-diff"]').trigger('click')
    expect(permRowTitles(w)).toHaveLength(3)
    await w.unmount()
  })

  it('колонка роли: название, число пользователей — ссылкой в «Пользователи и роли» с фильтром', async () => {
    const w = mountMatrix()
    await settle()
    const link = w.find('[data-testid="role-users-employee"]')
    expect(link.text()).toBe('12')
    expect(link.attributes('href')).toBe('/admin/users?role=employee')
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

describe('RightsMatrix: черновик, сохранение и отмена', () => {
  beforeEach(() => {
    vi.clearAllMocks()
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
    expect(text).toContain('пропадут: Сотрудники')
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
