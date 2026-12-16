import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import Select from 'primevue/select'
import TreeSelect from 'primevue/treeselect'
import type { Employee, LaunchPreviewRow } from '../src/api/endpoints'

// Модалка «Добавить сотрудников в черновик» (заказчик 16.12: точечный поиск по
// ФИО не масштабируется на сложную оргструктуру — ищем по дереву подразделений
// с поддеревом, группе и должности; добавленная строка сразу уходит в черновик).
// Кандидатов считает мастер (предпросмотр при открытии окна): модалка получает только
// запускаемых и список тех, кого не показало, — с причиной (заказчик 16.12: сотрудник в
// активной переоценке в списке не предлагается).
// Мокается только API-слой (в модалке запросов нет — данные приходят из мастера).
vi.mock('../src/api/endpoints', () => ({}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import DraftAddEmployeeDialog from '../src/components/DraftAddEmployeeDialog.vue'

const UNITS = [
  { id: 1, parent_id: null, name: 'Компания', kind: 'company', path: 'Компания' },
  { id: 2, parent_id: 1, name: 'Backend', kind: 'dept', path: 'Компания / Backend' },
  { id: 3, parent_id: 2, name: 'Платформа', kind: 'dept', path: 'Компания / Backend / Платформа' },
  { id: 4, parent_id: 1, name: 'Android', kind: 'dept', path: 'Компания / Android' },
]
const EMPS = [
  { id: 101, full_name: 'Бэкендов Борис', org_unit: 'Backend', org_unit_id: 2,
    position: 'Разработчик', grade: 'Младший', functional_group: 'backend' },
  { id: 102, full_name: 'Платформов Пётр', org_unit: 'Платформа', org_unit_id: 3,
    position: 'Разработчик', grade: 'Средний', functional_group: 'backend' },
  { id: 103, full_name: 'Андроидов Андрей', org_unit: 'Android', org_unit_id: 4,
    position: 'Мобильный разработчик', grade: 'Средний', functional_group: 'android' },
] as unknown as Employee[]

function mountDialog(props: Partial<{ draftIds: number[]; visible: boolean; employees: Employee[];
                                       skipped: LaunchPreviewRow[]; loading: boolean }> = {}) {
  return mount(DraftAddEmployeeDialog, {
    props: { visible: true, employees: EMPS, orgUnits: UNITS,
             draftIds: [], skipped: [], loading: false, ...props },
    global: { stubs: { teleport: true } },
  })
}

async function settle(ms = 10) {
  await new Promise((r) => setTimeout(r, ms))
}

/** выбор узла дерева подразделений — как сделал бы пользователь */
async function pickUnit(w: ReturnType<typeof mount>, unitId: number) {
  const tree = w.findAllComponents(TreeSelect)
    .find((c) => c.attributes('data-testid') === 'add-filter-unit')!
  tree.vm.$emit('update:modelValue', { [String(unitId)]: true })
  await settle()
}

describe('DraftAddEmployeeDialog: добавление сотрудников в черновик (launch-drafts)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('кандидаты — активные вне черновика: ФИО, подразделение (путь), должность, грейд', async () => {
    const w = mountDialog()
    await settle()
    const table = w.find('[data-testid="add-dialog-rows"]')
    expect(table.text()).toContain('Бэкендов Борис')
    expect(table.text()).toContain('Компания / Backend')
    expect(table.text()).toContain('Разработчик')
    expect(table.text()).toContain('Средний')
    // сотрудник, уже сидящий в черновике, — не кандидат
    const w2 = mountDialog({ draftIds: [102] })
    await settle()
    const t2 = w2.find('[data-testid="add-dialog-rows"]')
    expect(t2.text()).toContain('Бэкендов Борис')
    expect(t2.text()).not.toContain('Платформов Пётр')
    w.unmount()
    w2.unmount()
  })

  it('подразделение включает поддерево: Backend — его сотрудники и «Платформа», не Android', async () => {
    const w = mountDialog()
    await settle()
    await pickUnit(w, 2)
    const text = w.find('[data-testid="add-dialog-rows"]').text()
    expect(text).toContain('Бэкендов Борис')
    expect(text).toContain('Платформов Пётр')
    expect(text).not.toContain('Андроидов Андрей')
    // корень «Компания» — все
    await pickUnit(w, 1)
    expect(w.find('[data-testid="add-dialog-rows"]').text()).toContain('Андроидов Андрей')
    // лист «Платформа» — только свои
    await pickUnit(w, 3)
    expect(w.find('[data-testid="add-dialog-rows"]').text()).toContain('Платформов Пётр')
    expect(w.find('[data-testid="add-dialog-rows"]').text()).not.toContain('Бэкендов Борис')
    w.unmount()
  })

  it('дерево подразделений раскрыто целиком — структура видна сразу, сворачивает пользователь', async () => {
    const w = mountDialog()
    await settle()
    const tree = w.findAllComponents(TreeSelect)
      .find((c) => c.attributes('data-testid') === 'add-filter-unit')!
    // родители раскрыты: 1 (Компания), 2 (Backend); листы 3 и 4 в ключи не попадают
    expect(tree.props('expandedKeys')).toEqual({ 1: true, 2: true })
    const roots = tree.props('options') as { label: string; children: { label: string }[] }[]
    expect(roots.map((n) => n.label)).toEqual(['Компания'])
    expect(roots[0]!.children.map((n) => n.label)).toEqual(['Компания / Android', 'Компания / Backend'])
    w.unmount()
  })

  it('одноимённые подразделения в разных отделах — разные: отбор по id подразделения, не по имени', async () => {
    const units = [...UNITS,
      { id: 5, parent_id: 4, name: 'Платформа', kind: 'dept', path: 'Компания / Android / Платформа' }]
    const emps = [...EMPS,
      { id: 104, full_name: 'Мобильный Михаил', org_unit: 'Платформа', org_unit_id: 5,
        position: 'Разработчик', grade: 'Средний', functional_group: 'android' }] as unknown as Employee[]
    const w = mount(DraftAddEmployeeDialog, {
      props: { visible: true, employees: emps, orgUnits: units, draftIds: [], skipped: [], loading: false },
      global: { stubs: { teleport: true } },
    })
    await settle()
    // выбран отдел Backend: «Платформа» внутри Android в поддерево не попадает
    await pickUnit(w, 2)
    const text = w.find('[data-testid="add-dialog-rows"]').text()
    expect(text).toContain('Платформов Пётр')
    expect(text).not.toContain('Мобильный Михаил')
    w.unmount()
  })

  it('группа, должность и поиск по ФИО сужают кандидатов', async () => {
    const w = mountDialog()
    await settle()
    const pick = async (testid: string, value: unknown) => {
      const sel = w.findAllComponents(Select)
        .find((c) => c.attributes('data-testid') === testid)!
      sel.vm.$emit('update:modelValue', value)
      await settle()
    }
    await pick('add-filter-group', 'backend')
    expect(w.find('[data-testid="add-dialog-rows"]').text()).not.toContain('Андроидов')
    await pick('add-filter-group', null)
    await pick('add-filter-position', 'Мобильный разработчик')
    const text = w.find('[data-testid="add-dialog-rows"]').text()
    expect(text).toContain('Андроидов Андрей')
    expect(text).not.toContain('Бэкендов Борис')
    await pick('add-filter-position', null)

    const q = w.find('[data-testid="add-filter-q"]')
    await q.setValue('борис')
    await settle()
    expect(w.find('[data-testid="add-dialog-rows"]').text()).toContain('Бэкендов Борис')
    expect(w.find('[data-testid="add-dialog-rows"]').text()).not.toContain('Андроидов')
    w.unmount()
  })

  it('«Добавить» в строке — наружу id сотрудника; строка исчезает; «Готово» закрывает', async () => {
    const w = mountDialog()
    await settle()
    await w.find('[data-testid="add-dialog-add-102"]').trigger('click')
    await settle()
    expect(w.emitted('add')).toEqual([[102]])
    // мастер добавил сотрудника в черновик — строка исчезает из кандидатов
    await w.setProps({ draftIds: [102] })
    await settle()
    expect(w.find('[data-testid="add-dialog-add-102"]').exists()).toBe(false)

    await w.find('[data-testid="add-dialog-done"]').trigger('click')
    await settle()
    expect(w.emitted('update:visible')).toEqual([[false]])
    w.unmount()
  })

  it('не показанные — подсвечены с числом, причиной и именами (без второй модалки)', async () => {
    const notShown: LaunchPreviewRow = {
      employee_id: 107, name: 'Активов Акт Активович', org_unit: 'Android', grade: 'Средний',
      create: false,
      block: { code: 'open_session', text: 'Открыта сессия #31', available_from: null,
               session_id: 31, launch_id: 6, missing_types: null },
      parts: [],
    }
    const w = mountDialog({ skipped: [notShown] })
    await settle()
    const dialog = w.find('[data-testid="add-dialog"]')
    expect(dialog.text()).toContain('Не показаны')
    expect(w.find('[data-testid="add-dialog"] [data-testid="draft-skipped-count"]').text()).toBe('1')
    expect(dialog.text()).toContain('открытая сессия ассесмента — 1')
    // имя — прямо в подсветке; второй модалки внутри окна нет
    expect(w.find('[data-testid="add-dialog"] [data-testid="draft-skipped-names"]').text())
      .toBe(': Активов Акт Активович')
    expect(w.find('[data-testid="draft-skipped-open"]').exists()).toBe(false)
    expect(w.find('[data-testid="draft-skipped-dialog"]').exists()).toBe(false)
    // в таблице кандидатов сотрудника нет
    expect(w.find('[data-testid="add-dialog-rows"]').text()).not.toContain('Активов Акт Активович')
    w.unmount()

    // длинный список — первые восемь имён и число остальных
    const many = Array.from({ length: 10 }, (_, i) =>
      ({ ...notShown, employee_id: 200 + i, name: 'Сотрудник ' + (i + 1) }))
    const w2 = mountDialog({ skipped: many })
    await settle()
    const names = w2.find('[data-testid="add-dialog"] [data-testid="draft-skipped-names"]').text()
    expect(names).toContain('Сотрудник 8 и ещё 2')
    expect(names).not.toContain('Сотрудник 9')
    w2.unmount()
  })

  it('пока кандидаты считаются — лоадер, а не «никого нет»', async () => {
    const w = mountDialog({ employees: [], loading: true })
    await settle()
    expect(w.find('.app-table-empty').exists()).toBe(false)
    await w.setProps({ loading: false })
    await settle()
    expect(w.find('.app-table-empty').text()).toContain('Сотрудников с такими фильтрами нет')
    w.unmount()
  })

  it('повторное открытие сбрасывает фильтры прошлого открытия', async () => {
    const w = mountDialog({ visible: false })
    await settle()
    await w.setProps({ visible: true })
    await settle()
    await pickUnit(w, 4)
    expect(w.find('[data-testid="add-dialog-rows"]').text()).not.toContain('Бэкендов Борис')
    await w.setProps({ visible: false })
    await settle()
    await w.setProps({ visible: true })
    await settle()
    // фильтры сброшены — снова все кандидаты
    expect(w.find('[data-testid="add-dialog-rows"]').text()).toContain('Бэкендов Борис')
    expect(w.find('[data-testid="add-dialog-rows"]').text()).toContain('Андроидов Андрей')
    w.unmount()
  })
})
