import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount, config } from '@vue/test-utils'
import { reactive } from 'vue'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import type { Employee, OrgLevel, OrgUnit } from '../src/api/endpoints'

// Разделы админки «Схема оргструктуры» и «Подразделения» (change org-structure-configurable,
// доработка 20.12): уровни — справочник-цепочка со своей схемой (добавить, переименовать
// на схеме, переставить, удалить пустой последний — каждый действием с id уровня);
// рядом — схема на реальных подразделениях. Подразделения — отдельный раздел: дерево
// таблицей с уровнем, путём и числом сотрудников; у подразделения — руководитель и
// источник, назначение у нас и снятие (change org-unit-heads). Мокается только API-слой
// и модалка подтверждения; действия — «клик → уходящий запрос с id».
const { UNITS, ask, EMPLOYEES, LEVELS } = vi.hoisted(() => ({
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
  // справочник-цепочка: первый без родителя, каждый следующий — ребёнок предыдущего
  LEVELS: [
    { id: 11, name: 'Отдел', parent_id: null, units: 1 },
    { id: 12, name: 'Команда', parent_id: 11, units: 2 },
  ] as OrgLevel[],
}))
vi.mock('../src/api/endpoints', () => ({
  staffApi: {
    orgUnits: vi.fn(async () => UNITS),
    orgLevels: vi.fn(async () => LEVELS),
    addOrgLevel: vi.fn(),
    renameOrgLevel: vi.fn(),
    moveOrgLevel: vi.fn(),
    deleteOrgLevel: vi.fn(),
    listEmployees: vi.fn(),
    setOrgUnitHead: vi.fn(),
  },
  ORG_UNIT_HEAD_SOURCE: { package: 'из книги', derived: 'выведен', manual: 'назначен у нас' },
}))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask }),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))
// адрес раздела: панель перечитывает названия уровней при возврате в раздел — вкладки
// админки не перемонтируются, а уровень могли переименовать в «Схеме оргструктуры»
const route = reactive({ path: '/admin/org-structure' })
vi.mock('vue-router', async (original) => ({
  ...await original<typeof import('vue-router')>(),
  useRoute: () => route,
}))

import { staffApi } from '../src/api/endpoints'
import OrgStructureTab from '../src/components/OrgStructureTab.vue'
import OrgSchemeTab from '../src/components/OrgSchemeTab.vue'
import OrgUnitHeadDialog from '../src/components/OrgUnitHeadDialog.vue'
import Select from 'primevue/select'

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

const MOUNT = { global: { stubs: { teleport: true }, directives: { tooltip: {} } } }

function mountTab() {
  return mount(OrgStructureTab, MOUNT)
}
function mountScheme() {
  return mount(OrgSchemeTab, MOUNT)
}

async function settle() { await flushPromises() }

/** названия уровней на схеме — в порядке цепочки */
function levelNames(w: ReturnType<typeof mount>) {
  return w.findAll('[data-testid^="org-level-"]').filter((li) => /^org-level-\d+$/.test(li.attributes('data-testid')!))
    .map((li) => li.find('.level-name').text())
}

function texts(w: ReturnType<typeof mount>, table: string) {
  return w.find(`[data-testid="${table}"]`).findAll('tbody tr').map((r) => r.text())
}

const THREE: OrgLevel[] = [
  { id: 11, name: 'Направление', parent_id: null, units: 0 },
  { id: 12, name: 'Отдел', parent_id: 11, units: 2 },
  { id: 13, name: 'Группа', parent_id: 12, units: 1 },
]

describe('OrgSchemeTab: раздел админки «Схема оргструктуры»', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ask.mockResolvedValue(null)
    vi.mocked(staffApi.orgLevels).mockImplementation(async () => LEVELS)
    vi.mocked(staffApi.renameOrgLevel).mockImplementation(async (id, name) => ({ ...LEVELS[1]!, id, name }))
    vi.mocked(staffApi.addOrgLevel).mockImplementation(async (name) => ({ id: 13, name, parent_id: 12, units: 0 }))
    vi.mocked(staffApi.moveOrgLevel).mockImplementation(async () => LEVELS)
    vi.mocked(staffApi.deleteOrgLevel).mockResolvedValue(undefined)
  })

  it('схема сверху вниз: номер, название и число подразделений; рядом — реальные подразделения с названиями уровней',
    async () => {
      const w = mountScheme()
      await settle()
      expect(staffApi.orgLevels).toHaveBeenCalledTimes(1)
      expect(levelNames(w)).toEqual(['Отдел', 'Команда'])
      expect(w.find('[data-testid="org-level-0"] .level-no').text()).toBe('1')
      expect(w.find('[data-testid="org-level-0"]').text()).toContain('1 подразделение')
      expect(w.find('[data-testid="org-level-units-1"]').text()).toBe('2 подразделения')
      // образец на реальных подразделениях: дерево по пути, у каждого — уровень схемы;
      // подразделение глубже схемы — с порядковым
      const sample = w.find('[data-testid="org-scheme-units"]')
      expect(sample.text()).toContain('Компания · Отдел')
      expect(sample.text()).toContain('Разработка · Команда')
      expect(sample.text()).toContain('Платформа · уровень 3')
      expect(sample.find('[data-testid="org-scheme-deeper"]').text()).toContain('1 подразделение')
      expect(sample.find('[data-testid="org-scheme-deeper"]').text()).toContain('добавьте уровень')
      // сама схема — не таблица: раздел несёт схему и образец
      expect(w.find('.p-datatable').exists()).toBe(false)
      w.unmount()
    })

  it('переименование на схеме: карандаш открывает поле с прежним именем; Enter — запрос с id уровня; Esc и прежнее имя — без запроса',
    async () => {
      const w = mountScheme()
      await settle()
      // после правки схема перечитывается с сервера — там уже новое название
      vi.mocked(staffApi.orgLevels).mockResolvedValue([LEVELS[0]!, { ...LEVELS[1]!, name: 'Группа' }])
      await w.find('[data-testid="org-level-edit-1"]').trigger('click')
      const input = w.find('[data-testid="org-level-name-1"]')
      expect((input.element as HTMLInputElement).value).toBe('Команда')
      await input.setValue('Группа')
      await input.trigger('keyup.enter')
      await settle()
      expect(staffApi.renameOrgLevel).toHaveBeenCalledTimes(1)
      expect(staffApi.renameOrgLevel).toHaveBeenCalledWith(12, 'Группа')
      // поле закрыто, схема перечитана, образец — с новым названием уровня
      expect(w.find('[data-testid="org-level-name-1"]').exists()).toBe(false)
      expect(staffApi.orgLevels).toHaveBeenCalledTimes(2)
      expect(levelNames(w)).toEqual(['Отдел', 'Группа'])
      expect(w.find('[data-testid="org-scheme-units"]').text()).toContain('Разработка · Группа')

      // Esc — правка отменена; прежнее имя — без запроса
      vi.mocked(staffApi.orgLevels).mockResolvedValue([LEVELS[0]!, { ...LEVELS[1]!, name: 'Группа' }])
      await w.find('[data-testid="org-level-edit-0"]').trigger('click')
      await w.find('[data-testid="org-level-name-0"]').setValue('Иное')
      await w.find('[data-testid="org-level-name-0"]').trigger('keyup.esc')
      await settle()
      expect(w.find('[data-testid="org-level-name-0"]').exists()).toBe(false)
      await w.find('[data-testid="org-level-edit-0"]').trigger('click')
      await w.find('[data-testid="org-level-name-0"]').trigger('keyup.enter')
      await settle()
      expect(staffApi.renameOrgLevel).toHaveBeenCalledTimes(1)
      expect(levelNames(w)).toEqual(['Отдел', 'Группа'])
      w.unmount()
    })

  it('перестановка — запрос с id уровня и направлением; добавление — в конец цепочки; крайние стрелки выключены',
    async () => {
      const w = mountScheme()
      await settle()
      expect(w.find('[data-testid="org-level-up-0"]').attributes('disabled')).toBeDefined()
      expect(w.find('[data-testid="org-level-down-1"]').attributes('disabled')).toBeDefined()
      // сервер отвечает цепочкой в новом порядке — схема показывает её
      vi.mocked(staffApi.orgLevels).mockResolvedValue([LEVELS[1]!, LEVELS[0]!])
      await w.find('[data-testid="org-level-down-0"]').trigger('click')
      await settle()
      expect(staffApi.moveOrgLevel).toHaveBeenCalledTimes(1)
      expect(staffApi.moveOrgLevel).toHaveBeenCalledWith(11, 'down')
      expect(levelNames(w)).toEqual(['Команда', 'Отдел'])
      vi.mocked(staffApi.orgLevels).mockResolvedValue(LEVELS)
      await w.find('[data-testid="org-level-up-1"]').trigger('click')
      await settle()
      expect(staffApi.moveOrgLevel).toHaveBeenLastCalledWith(11, 'up')
      expect(levelNames(w)).toEqual(['Отдел', 'Команда'])

      // добавить: пустое имя — кнопка недоступна; имя — один запрос, поле очищено
      vi.mocked(staffApi.orgLevels).mockResolvedValue([...LEVELS, { id: 13, name: 'Бригада', parent_id: 12, units: 0 }])
      expect(w.find('[data-testid="org-level-add"]').attributes('disabled')).toBeDefined()
      await w.find('[data-testid="org-level-new"]').setValue('Бригада')
      await w.find('[data-testid="org-level-add"]').trigger('click')
      await settle()
      expect(staffApi.addOrgLevel).toHaveBeenCalledTimes(1)
      expect(staffApi.addOrgLevel).toHaveBeenCalledWith('Бригада')
      expect((w.find('[data-testid="org-level-new"]').element as HTMLInputElement).value).toBe('')
      expect(levelNames(w)).toEqual(['Отдел', 'Команда', 'Бригада'])
      w.unmount()
    })

  it('удалить можно только пустой последний уровень — после подтверждения', async () => {
    vi.mocked(staffApi.orgLevels).mockResolvedValue(THREE)
    const w = mountScheme()
    await settle()
    // действие есть только у последнего уровня; в нём есть подразделение — выключено
    expect(w.find('[data-testid="org-level-remove-0"]').exists()).toBe(false)
    expect(w.find('[data-testid="org-level-remove-1"]').exists()).toBe(false)
    expect(w.find('[data-testid="org-level-remove-2"]').attributes('disabled')).toBeDefined()
    w.unmount()

    const four = [...THREE, { id: 14, name: 'Бригада', parent_id: 13, units: 0 }]
    vi.mocked(staffApi.orgLevels).mockResolvedValue(four)
    const w2 = mountScheme()
    await settle()
    expect(w2.find('[data-testid="org-level-remove-3"]').attributes('disabled')).toBeUndefined()
    await w2.find('[data-testid="org-level-remove-3"]').trigger('click')
    await settle()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask.mock.calls[0]![0]).toMatchObject({ header: 'Удалить уровень?', okLabel: 'Удалить' })
    expect(staffApi.deleteOrgLevel).not.toHaveBeenCalled() // подтверждение ещё не дано
    ask.mockResolvedValueOnce('')
    await w2.find('[data-testid="org-level-remove-3"]').trigger('click')
    await settle()
    expect(staffApi.deleteOrgLevel).toHaveBeenCalledWith(14)
    w2.unmount()
  })

  it('отказ сервера — схема остаётся прежней', async () => {
    vi.mocked(staffApi.renameOrgLevel).mockRejectedValueOnce(new Error('409'))
    const w = mountScheme()
    await settle()
    await w.find('[data-testid="org-level-edit-1"]').trigger('click')
    await w.find('[data-testid="org-level-name-1"]').setValue(' ')
    await w.find('[data-testid="org-level-name-1"]').trigger('keyup.enter')
    await settle()
    // пустое имя — не запрос
    expect(staffApi.renameOrgLevel).not.toHaveBeenCalled()
    await w.find('[data-testid="org-level-edit-1"]').trigger('click')
    await w.find('[data-testid="org-level-name-1"]').setValue('Отдел')
    await w.find('[data-testid="org-level-name-1"]').trigger('keyup.enter')
    await settle()
    expect(staffApi.renameOrgLevel).toHaveBeenCalledTimes(1)
    expect(levelNames(w)).toEqual(['Отдел', 'Команда'])
    w.unmount()
  })
})

describe('OrgStructureTab: раздел админки «Подразделения»', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ask.mockResolvedValue(null)
    vi.mocked(staffApi.orgLevels).mockImplementation(async () => LEVELS)
    vi.mocked(staffApi.orgUnits).mockImplementation(async () => UNITS)
  })

  it('дерево — с названием уровня из схемы, путём и числом сотрудников; один раздел — одна таблица', async () => {
    const w = mountTab()
    await settle()
    // отступ по глубине (3-й уровень глубже 2-го), уровень назван из схемы, сотрудники в узле и с вложенными
    expect(w.find('[data-testid="org-unit-3"]').attributes('style')).toContain('padding-left: 40px')
    expect(w.find('[data-testid="org-unit-2"]').attributes('style')).toContain('padding-left: 20px')
    expect(texts(w, 'org-units')[0]).toContain('Компания')
    expect(texts(w, 'org-units')[1]).toContain('Разработка')
    expect(texts(w, 'org-units')[1]).toContain('Команда')
    expect(w.find('[data-testid="org-unit-count-2"]').text()).toBe('1')
    expect(texts(w, 'org-units')[1]).toContain('с вложенными 3')
    // в схеме два уровня — третий уровень показан порядковым
    expect(texts(w, 'org-units')[2]).toContain('уровень 3')
    // схемы уровней здесь нет — она в своём разделе
    expect(w.findAll('.p-datatable')).toHaveLength(1)
    expect(w.find('[data-testid^="org-level-"]').exists()).toBe(false)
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
    vi.mocked(staffApi.orgLevels).mockImplementation(async () => LEVELS)
    vi.mocked(staffApi.orgUnits).mockImplementation(async () => UNITS)
    vi.mocked(staffApi.listEmployees).mockImplementation(async () => EMPLOYEES)
    vi.mocked(staffApi.setOrgUnitHead).mockReset()
  })

  it('у подразделения — руководитель и источник; без руководителя сказано; действия — только применимые, значками',
    async () => {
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
      // в колонке действий — значки с доступным именем, не текст (заказчик 20.12)
      expect(w.find('[data-testid="org-unit-assign-1"]').text()).toBe('')
      expect(w.find('[data-testid="org-unit-assign-1"]').attributes('aria-label')).toBe('Назначить')
      expect(w.find('[data-testid="org-unit-clear-2"]').text()).toBe('')
      expect(w.find('[data-testid="org-unit-clear-2"]').attributes('aria-label')).toBe('Снять назначение')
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

describe('«Подразделения»: названия уровней — по факту справочника', () => {
  it('возврат в раздел перечитывает названия уровней — их могли переименовать в «Схеме оргструктуры»',
    async () => {
      const w = mountTab()
      await settle()
      expect(w.text()).toContain('Команда')
      vi.mocked(staffApi.orgLevels).mockResolvedValueOnce([
        { id: 11, name: 'Отдел', parent_id: null, units: 1 },
        { id: 12, name: 'Группа', parent_id: 11, units: 2 }])
      // ушли в «Схему оргструктуры» (там переименовали уровень) и вернулись — панель та же
      route.path = '/admin/org-scheme'
      await settle()
      route.path = '/admin/org-structure'
      await settle()
      expect(staffApi.orgLevels).toHaveBeenCalledTimes(2)
      expect(w.text()).toContain('Группа')
      w.unmount()
    })
})

