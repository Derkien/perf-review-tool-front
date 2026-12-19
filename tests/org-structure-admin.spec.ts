import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import type { Employee, OrgUnit } from '../src/api/endpoints'

// Раздел админки «Оргструктура» (change org-structure-configurable): уровни —
// упорядоченный список (добавить, переименовать, переставить, удалить пустой последний),
// правка — сразу в общие настройки; дерево подразделений — таблица с уровнем, путём
// и числом сотрудников; у подразделения — руководитель и источник, назначение у нас
// и снятие (change org-unit-heads). Мокается только API-слой и модалка подтверждения.
const { UNITS, ask, EMPLOYEES } = vi.hoisted(() => ({
  ask: vi.fn(),
  UNITS: [
    { id: 1, parent_id: null, name: 'Компания', kind: 'company', path: 'Компания',
      level: 1, employees: 0, employees_total: 4, head_employee_id: null, head_name: null, head_source: null },
    { id: 2, parent_id: 1, name: 'Разработка', kind: 'dept', path: 'Компания / Разработка',
      level: 2, employees: 1, employees_total: 3, head_employee_id: 21, head_name: 'Иванов Иван', head_source: 'manual' },
    { id: 3, parent_id: 2, name: 'Платформа', kind: 'group', path: 'Компания / Разработка / Платформа',
      level: 3, employees: 2, employees_total: 2, head_employee_id: 22, head_name: 'Петров Пётр', head_source: 'package' },
    { id: 4, parent_id: 1, name: 'Android', kind: 'dept', path: 'Компания / Android',
      level: 2, employees: 1, employees_total: 1, head_employee_id: null, head_name: null, head_source: null },
  ] as OrgUnit[],
  // сотрудники для окна назначения: 31 — в «Компании», 32 — в подчинённой «Платформе»,
  // 33 — без подразделения (остальные поля ответа окну не нужны)
  EMPLOYEES: [
    { id: 31, full_name: 'Сидоров Сидор', org_unit_id: 1, org_unit: 'Компания' },
    { id: 32, full_name: 'Логинов Пётр', org_unit_id: 3, org_unit: 'Платформа' },
    { id: 33, full_name: 'Безподделов Борис', org_unit_id: null, org_unit: null },
  ] as Employee[],
}))
vi.mock('../src/api/endpoints', () => ({
  adminApi: { settings: vi.fn(), putSettings: vi.fn() },
  staffApi: {
    orgUnits: vi.fn(async () => UNITS),
    listEmployees: vi.fn(),
    setOrgUnitHead: vi.fn(),
  },
  ORG_UNIT_HEAD_SOURCE: { package: 'из книги', derived: 'выведен', manual: 'назначен у нас' },
}))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

import { adminApi, staffApi } from '../src/api/endpoints'
import OrgStructureTab from '../src/components/OrgStructureTab.vue'
import OrgUnitHeadDialog from '../src/components/OrgUnitHeadDialog.vue'
import Select from 'primevue/select'

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

function mountTab() {
  return mount(OrgStructureTab, {
    global: { stubs: { teleport: true }, directives: { tooltip: {} } },
  })
}

async function settle() { await flushPromises() }

/** названия уровней — значения полей правки в порядке строк */
function levelNames(w: ReturnType<typeof mount>) {
  return w.findAll('[data-testid^="org-level-name-"]').map((i) => (i.element as HTMLInputElement).value)
}

function texts(w: ReturnType<typeof mount>, table: string) {
  return w.find(`[data-testid="${table}"]`).findAll('tbody tr').map((r) => r.text())
}

const THREE = ['Направление', 'Отдел', 'Группа']

describe('OrgStructureTab: раздел админки «Оргструктура»', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ask.mockResolvedValue(null)
    vi.mocked(adminApi.settings).mockResolvedValue({ org_levels: ['Отдел', 'Команда'] })
    vi.mocked(adminApi.putSettings).mockImplementation(async (values) =>
      ({ org_levels: values.org_levels }))
  })

  it('уровни по умолчанию с числом подразделений; дерево — с уровнем, путём и числом сотрудников', async () => {
    const w = mountTab()
    await settle()
    // названия — в полях правки; рядом — число подразделений уровня
    expect(levelNames(w)).toEqual(['Отдел', 'Команда'])
    expect(w.find('[data-testid="org-level-units-0"]').text()).toBe('1')
    expect(w.find('[data-testid="org-level-units-1"]').text()).toBe('2')
    // дерево: отступ по глубине (3-й уровень глубже 2-го), уровень назван, сотрудники в узле и с вложенными
    expect(w.find('[data-testid="org-unit-3"]').attributes('style')).toContain('padding-left: 40px')
    expect(w.find('[data-testid="org-unit-2"]').attributes('style')).toContain('padding-left: 20px')
    expect(texts(w, 'org-units')[0]).toContain('Компания')
    expect(texts(w, 'org-units')[1]).toContain('Разработка')
    expect(w.find('[data-testid="org-unit-count-2"]').text()).toBe('1')
    expect(texts(w, 'org-units')[1]).toContain('с вложенными 3')
    // в уровнях два названия — третий уровень показан порядковым
    expect(texts(w, 'org-units')[2]).toContain('уровень 3')
    w.unmount()
  })

  it('переименование — запрос с точным списком; подписи уровней в дереве поменяются', async () => {
    const w = mountTab()
    await settle()
    await w.find('[data-testid="org-level-name-1"]').setValue('Группа')
    expect(w.find('[data-testid="org-level-save"]').attributes('disabled')).toBeUndefined()
    await w.find('[data-testid="org-level-save"]').trigger('click')
    await settle()
    expect(adminApi.putSettings).toHaveBeenCalledWith({ org_levels: ['Отдел', 'Группа'] })
    expect(texts(w, 'org-units')[1]).toContain('Группа')
    w.unmount()
  })

  it('перестановка и добавление уровня — точным списком', async () => {
    vi.mocked(adminApi.settings).mockResolvedValue({ org_levels: THREE })
    const w = mountTab()
    await settle()
    await w.find('[data-testid="org-level-down-0"]').trigger('click')
    await settle()
    expect(adminApi.putSettings).toHaveBeenLastCalledWith({ org_levels: ['Отдел', 'Направление', 'Группа'] })
    await w.find('[data-testid="org-level-new"]').setValue('Бригада')
    await w.find('[data-testid="org-level-add"]').trigger('click')
    await settle()
    expect(adminApi.putSettings).toHaveBeenLastCalledWith(
      { org_levels: ['Отдел', 'Направление', 'Группа', 'Бригада'] })
    w.unmount()
  })

  it('удалить можно только пустой последний уровень — после подтверждения', async () => {
    vi.mocked(adminApi.settings).mockResolvedValue({ org_levels: THREE })
    const w = mountTab()
    await settle()
    // в третьем уровне («Группа») есть подразделение — действия нет
    expect(w.find('[data-testid="org-level-remove-2"]').exists()).toBe(false)
    // непоследний уровень не удаляется
    expect(w.find('[data-testid="org-level-remove-0"]').exists()).toBe(false)
    w.unmount()

    vi.mocked(adminApi.settings).mockResolvedValue(
      { org_levels: [...THREE, 'Бригада'] })
    const w2 = mountTab()
    await settle()
    expect(w2.find('[data-testid="org-level-remove-3"]').exists()).toBe(true)
    await w2.find('[data-testid="org-level-remove-3"]').trigger('click')
    await settle()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(adminApi.putSettings).not.toHaveBeenCalled() // подтверждение ещё не дано
    ask.mockResolvedValueOnce('Удалить')
    await w2.find('[data-testid="org-level-remove-3"]').trigger('click')
    await settle()
    expect(adminApi.putSettings).toHaveBeenCalledWith({ org_levels: THREE })
    w2.unmount()
  })

  it('отказ сервера (уровень, где есть подразделения) — названия остаются прежними', async () => {
    vi.mocked(adminApi.putSettings).mockRejectedValueOnce(new Error('422'))
    const w = mountTab()
    await settle()
    await w.find('[data-testid="org-level-name-1"]').setValue(' ')
    await w.find('[data-testid="org-level-save"]').trigger('click')
    await settle()
    expect(adminApi.putSettings).toHaveBeenCalledTimes(1)
    // сохранённые уровни не изменились, дерево на месте
    expect(texts(w, 'org-units')).toHaveLength(4)
    expect(w.find('[data-testid="org-unit-count-2"]').text()).toBe('1')
    w.unmount()
  })

  it('поиск — по названию и пути подразделения', async () => {
    const w = mountTab()
    await settle()
    await w.find('[data-testid="org-unit-q"]').setValue('разработка')
    expect(texts(w, 'org-units')).toHaveLength(2) // отдел и его группа (путь содержит «Разработка»)
    expect(w.find('[data-testid="org-unit-4"]').exists()).toBe(false)
    w.unmount()
  })
})

// change org-unit-heads: руководитель подразделения, назначение у нас и снятие
describe('OrgStructureTab: руководители подразделений', () => {
  const headOf = (w: ReturnType<typeof mount>, id: number) => w.find(`[data-testid="org-unit-head-${id}"]`)
  const disabled = (el: { attributes: (n: string) => string | undefined }) =>
    el.attributes('disabled') !== undefined

  beforeEach(() => {
    vi.clearAllMocks()
    ask.mockResolvedValue(null)
    vi.mocked(adminApi.settings).mockResolvedValue({ org_levels: ['Отдел', 'Команда'] })
    vi.mocked(staffApi.orgUnits).mockImplementation(async () => UNITS)
    vi.mocked(staffApi.listEmployees).mockImplementation(async () => EMPLOYEES)
    vi.mocked(staffApi.setOrgUnitHead).mockReset()
  })

  it('у подразделения — руководитель и источник; без руководителя сказано; действия — только применимые', async () => {
    const w = mountTab()
    await settle()
    expect(headOf(w, 3).text()).toContain('Петров Пётр')
    expect(headOf(w, 3).text()).toContain('из книги')
    expect(headOf(w, 2).text()).toContain('Иванов Иван')
    expect(headOf(w, 2).text()).toContain('назначен у нас')  // пометка назначения у нас
    expect(headOf(w, 4).text()).toBe('нет руководителя')
    expect(headOf(w, 1).text()).toBe('нет руководителя')
    // назначить — только подразделению без руководителя (ИО до прихода кадра);
    // снять — только назначенному у нас: у руководителя из книги источник — кадровый пакет
    for (const id of [1, 4]) expect(w.find(`[data-testid="org-unit-assign-${id}"]`).exists()).toBe(true)
    for (const id of [2, 3]) expect(w.find(`[data-testid="org-unit-assign-${id}"]`).exists()).toBe(false)
    expect(w.find('[data-testid="org-unit-clear-2"]').exists()).toBe(true)
    for (const id of [1, 3, 4]) expect(w.find(`[data-testid="org-unit-clear-${id}"]`).exists()).toBe(false)
    w.unmount()
  })

  it('назначение: окно грузит всех активных сотрудников (лоадер, не «назначать некого»); из подчинённых — не кандидат; «Назначить» — запрос с id подразделения и сотрудника', async () => {
    // после назначения справочник перечитан: подразделение показывает руководителя с пометкой
    const updated = UNITS.map((u): OrgUnit => u.id === 1
      ? { ...u, head_employee_id: 31, head_name: 'Сидоров Сидор', head_source: 'manual' } : u)
    vi.mocked(staffApi.orgUnits).mockResolvedValueOnce(UNITS).mockResolvedValueOnce(updated)
    vi.mocked(staffApi.setOrgUnitHead).mockImplementation(async (unitId, employeeId) =>
      ({ id: unitId, head_employee_id: employeeId, head_name: 'Сидоров Сидор', head_source: 'manual' }))
    let resolve!: (v: typeof EMPLOYEES) => void
    vi.mocked(staffApi.listEmployees).mockReturnValueOnce(new Promise((r) => { resolve = r }))
    const w = mountTab()
    await settle()
    await w.find('[data-testid="org-unit-assign-1"]').trigger('click')
    await settle()
    // открытие «Компании»: все активные сотрудники (не только подчинённые текущему),
    // содержимое — лоадер; пустого состояния и доступной кнопки нет
    expect(staffApi.listEmployees).toHaveBeenCalledWith({ active: true, scope: 'all' })
    expect(w.find('[data-testid="unit-head-loading"]').exists()).toBe(true)
    expect(w.find('[data-testid="unit-head-empty"]').exists()).toBe(false)
    expect(disabled(w.find('[data-testid="unit-head-confirm"]'))).toBe(true)
    resolve(EMPLOYEES)
    await settle()
    expect(w.find('[data-testid="unit-head-loading"]').exists()).toBe(false)
    // кандидаты — вне поддерева подразделения (само подразделение и без подразделения — можно)
    const options = w.findComponent(OrgUnitHeadDialog).findComponent(Select).props('options') as { value: number }[]
    expect(options.map((o) => o.value)).toEqual([31, 33])
    expect(disabled(w.find('[data-testid="unit-head-confirm"]'))).toBe(true) // сотрудник не выбран
    w.findComponent(OrgUnitHeadDialog).findComponent(Select).vm.$emit('update:modelValue', 31)
    await settle()
    expect(disabled(w.find('[data-testid="unit-head-confirm"]'))).toBe(false)
    await w.find('[data-testid="unit-head-confirm"]').trigger('click')
    await settle()
    expect(staffApi.setOrgUnitHead).toHaveBeenCalledTimes(1)
    expect(staffApi.setOrgUnitHead).toHaveBeenCalledWith(1, 31)
    expect(staffApi.orgUnits).toHaveBeenCalledTimes(2) // справочник перечитан после запроса
    expect(headOf(w, 1).text()).toContain('Сидоров Сидор')
    expect(headOf(w, 1).text()).toContain('назначен у нас')
    expect(w.find('[data-testid="org-unit-assign-1"]').exists()).toBe(false)
    w.unmount()
  })

  it('отказ сервера — текст ошибки инлайн в окне, справочник не тронут; отмена окна — без нового запроса', async () => {
    vi.mocked(staffApi.setOrgUnitHead).mockRejectedValueOnce(new Error('сотрудник не найден или деактивирован'))
    const w = mountTab()
    await settle()
    await w.find('[data-testid="org-unit-assign-4"]').trigger('click')
    await settle()
    w.findComponent(OrgUnitHeadDialog).findComponent(Select).vm.$emit('update:modelValue', 32)
    await settle()
    // лист-подразделению «Android» подчинённых нет — сотрудник «Платформы» кандидат
    const options = w.findComponent(OrgUnitHeadDialog).findComponent(Select).props('options') as { value: number }[]
    expect(options.map((o) => o.value)).toEqual([31, 32, 33])
    await w.find('[data-testid="unit-head-confirm"]').trigger('click')
    await settle()
    expect(staffApi.setOrgUnitHead).toHaveBeenCalledWith(4, 32)
    expect(w.find('[data-testid="unit-head-action-error"]').text()).toContain('деактивирован')
    expect(staffApi.orgUnits).toHaveBeenCalledTimes(1) // отказа — справочник не перечитан

    await new Promise((r) => setTimeout(r, 20)) // окно перерисовалось после ошибки
    await w.find('[data-testid="unit-head-cancel"]').trigger('click')
    await settle()
    expect(staffApi.setOrgUnitHead).toHaveBeenCalledTimes(1)
    w.unmount()
  })

  it('повторное открытие — новый запрос и никакого прежнего выбора; пустой ответ и ошибка загрузки — понятные состояния', async () => {
    const w = mountTab()
    await settle()
    await w.find('[data-testid="org-unit-assign-1"]').trigger('click')
    await settle()
    w.findComponent(OrgUnitHeadDialog).findComponent(Select).vm.$emit('update:modelValue', 31)
    await settle()
    expect(disabled(w.find('[data-testid="unit-head-confirm"]'))).toBe(false)
    await w.find('[data-testid="unit-head-cancel"]').trigger('click')
    await settle()

    // другое подразделение — свой запрос; выбор прежнего не остался
    await w.find('[data-testid="org-unit-assign-4"]').trigger('click')
    await settle()
    expect(staffApi.listEmployees).toHaveBeenCalledTimes(2)
    expect(disabled(w.find('[data-testid="unit-head-confirm"]'))).toBe(true)
    await w.find('[data-testid="unit-head-cancel"]').trigger('click')
    await settle()

    // некого назначать — сказано прямо, кнопка выключена
    vi.mocked(staffApi.listEmployees).mockResolvedValueOnce([])
    await w.find('[data-testid="org-unit-assign-4"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="unit-head-empty"]').text()).toContain('назначать некого')
    expect(disabled(w.find('[data-testid="unit-head-confirm"]'))).toBe(true)
    await w.find('[data-testid="unit-head-cancel"]').trigger('click')
    await settle()

    // ошибка запроса — состояние ошибки, не «назначать некого»
    vi.mocked(staffApi.listEmployees).mockRejectedValueOnce(new Error('500'))
    await w.find('[data-testid="org-unit-assign-4"]').trigger('click')
    await settle()
    expect(w.find('[data-testid="unit-head-error"]').text()).toContain('не загрузились')
    expect(w.find('[data-testid="unit-head-empty"]').exists()).toBe(false)
    expect(disabled(w.find('[data-testid="unit-head-confirm"]'))).toBe(true)
    w.unmount()
  })

  it('снять назначение — модалка: отмена не шлёт запрос; подтверждение — запрос с null, строка без руководителя', async () => {
    const cleared = UNITS.map((u) => u.id === 2
      ? { ...u, head_employee_id: null, head_name: null, head_source: null } : u)
    vi.mocked(staffApi.orgUnits).mockResolvedValueOnce(UNITS).mockResolvedValueOnce(cleared)
    vi.mocked(staffApi.setOrgUnitHead).mockImplementation(async (unitId) =>
      ({ id: unitId, head_employee_id: null, head_name: null, head_source: null }))
    const w = mountTab()
    await settle()
    await w.find('[data-testid="org-unit-clear-2"]').trigger('click')
    await settle()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask.mock.calls[0]![0]).toMatchObject({ header: 'Снять назначение?', okLabel: 'Снять', danger: true })
    expect(ask.mock.calls[0]![0].message).toContain('«Компания / Разработка»: Иванов Иван перестанет быть '
      + 'руководителем подразделения.')
    expect(staffApi.setOrgUnitHead).not.toHaveBeenCalled() // подтверждение ещё не дано
    ask.mockResolvedValueOnce('') // ОК без выбора возвращает пустую строку
    await w.find('[data-testid="org-unit-clear-2"]').trigger('click')
    await settle()
    expect(staffApi.setOrgUnitHead).toHaveBeenCalledWith(2, null)
    expect(headOf(w, 2).text()).toBe('нет руководителя')
    expect(w.find('[data-testid="org-unit-clear-2"]').exists()).toBe(false)
    expect(w.find('[data-testid="org-unit-assign-2"]').exists()).toBe(true)
    w.unmount()
  })
})
