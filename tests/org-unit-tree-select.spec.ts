import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount, config, type DOMWrapper } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import TreeSelect from 'primevue/treeselect'
import { staffApi } from '../src/api/endpoints'
import OrgUnitTreeSelect from '../src/components/OrgUnitTreeSelect.vue'
import { orgSubtreeIds, orgUnitTree } from '../src/composables/useOrgUnits'

// Общий выбор подразделения (change org-structure-configurable): дерево любой глубины
// из «Оргструктуры», у узла — название и число сотрудников с вложенными; выбранный узел
// означает узел со всеми вложенными; поиск — по названию и пути. Мокается только API-слой.
const { UNITS } = vi.hoisted(() => ({
  // руководитель подразделения выбору не нужен — в фикстуре пустой
  UNITS: [
    { id: 1, parent_id: null, name: 'Компания', kind: 'company', path: 'Компания',
      level: 1, employees: 0, employees_total: 4 },
    { id: 2, parent_id: 1, name: 'Разработка', kind: 'dept', path: 'Компания / Разработка',
      level: 2, employees: 1, employees_total: 3 },
    { id: 3, parent_id: 2, name: 'Платформа', kind: 'dept', path: 'Компания / Разработка / Платформа',
      level: 3, employees: 2, employees_total: 2 },
    { id: 4, parent_id: 1, name: 'Android', kind: 'dept', path: 'Компания / Android',
      level: 2, employees: 1, employees_total: 1 },
  ].map((u) => ({ ...u, head_employee_id: null, head_name: null, head_source: null })),
}))
vi.mock('../src/api/endpoints', () => ({
  staffApi: { orgUnits: vi.fn(async () => UNITS) },
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

function mountSelect(props: { modelValue?: number | null; testid?: string } = {}) {
  return mount(OrgUnitTreeSelect, {
    props: { modelValue: null, testid: 'unit', ...props },
    attachTo: document.body,
    global: { stubs: { teleport: true } },
  })
}

/** открыть выпадающее дерево — кликом по полю, как пользователь */
async function openPanel(w: ReturnType<typeof mount>) {
  await w.find('[data-pc-name="treeselect"]').trigger('click')
  await flushPromises()
  const panel = w.find('[data-pc-section="panel"]')
  expect(panel.exists(), 'панель дерева открыта').toBe(true)
  return panel
}

/** подписи видимых узлов панели */
function labels(panel: DOMWrapper<Element>) {
  return panel.findAll('.p-tree-node-label').map((l) => l.text())
}

describe('дерево подразделений: построение и поддерево', () => {
  it('узел — название и число сотрудников с вложенными; соседи — по пути; путь — в data', () => {
    const roots = orgUnitTree(UNITS)
    expect(roots.map((n) => n.label)).toEqual(['Компания (4)'])
    // соседи — по пути в русской локали: кириллица раньше латиницы
    expect(roots[0]!.children.map((n) => n.label)).toEqual(['Разработка (3)', 'Android (1)'])
    expect(roots[0]!.children[0]!.children.map((n) => n.label)).toEqual(['Платформа (2)'])
    expect(roots[0]!.children[0]!.children[0]!.data.path)
      .toBe('Компания / Разработка / Платформа')
  })

  it('узел вместе со всеми вложенными', () => {
    expect([...orgSubtreeIds(UNITS, 2)].sort()).toEqual([2, 3])
    expect([...orgSubtreeIds(UNITS, 3)].sort()).toEqual([3])
    expect([...orgSubtreeIds(UNITS, 1)].sort()).toEqual([1, 2, 3, 4])
  })
})

describe('OrgUnitTreeSelect: один выбор подразделения везде', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('справочник читается при монтировании; дерево раскрыто целиком', async () => {
    const w = mountSelect()
    await flushPromises()
    expect(staffApi.orgUnits).toHaveBeenCalledTimes(1)
    const inner = w.findComponent(TreeSelect)
    expect((inner.props('options') as { label: string }[]).map((n) => n.label)).toEqual(['Компания (4)'])
    // родители 1 и 2 раскрыты — структура видна сразу; сворачивает пользователь
    expect(inner.props('expandedKeys')).toEqual({ 1: true, 2: true })
    w.unmount()
  })

  it('клик по узлу — наружу id подразделения; очистка — null', async () => {
    const w = mountSelect()
    await flushPromises()
    const panel = await openPanel(w)
    expect(labels(panel)).toEqual(['Компания (4)', 'Разработка (3)', 'Платформа (2)', 'Android (1)'])
    const node = panel.findAll('.p-tree-node-label').find((l) => l.text() === 'Платформа (2)')!
    await node.trigger('click')
    await flushPromises()
    expect(w.emitted('update:modelValue')).toEqual([[3]])
    w.unmount()
  })

  it('модель снаружи подсвечивает узел', async () => {
    const w = mountSelect({ modelValue: 2 })
    await flushPromises()
    expect(w.findComponent(TreeSelect).props('modelValue')).toEqual({ 2: true })
    await w.setProps({ modelValue: null })
    expect(w.findComponent(TreeSelect).props('modelValue')).toEqual({})
    w.unmount()
  })

  it('поиск — по названию и по пути: «разработка» находит отдел и его группу, не Android', async () => {
    const w = mountSelect()
    await flushPromises()
    const panel = await openPanel(w)
    await panel.find('.p-tree-filter-input').setValue('разработка')
    await flushPromises()
    // при поиске показаны совпавшие узлы; ветки без совпадений скрыты
    const shown = labels(w.find('[data-pc-section="panel"]'))
    expect(shown).toContain('Разработка (3)')
    expect(shown).toContain('Платформа (2)')
    expect(shown).not.toContain('Android (1)')
    w.unmount()
  })

  it('Escape при открытом дереве закрывает только дерево: событие не доходит до document — модалка с полем остаётся', async () => {
    // поле в документе (модалка — как в окне добавления сотрудников); она закрывается
    // по Escape, слушая document, — как готовый Select, дерево не должно доносить до неё
    const w = mount(OrgUnitTreeSelect, {
      props: { modelValue: null, testid: 'unit' }, attachTo: document.body,
      global: { stubs: { teleport: true } },
    })
    await flushPromises()
    const panel = await openPanel(w)
    const reached = vi.fn()
    document.addEventListener('keydown', reached)
    try {
      await panel.find('.p-tree-filter-input').trigger('keydown', { key: 'Escape', code: 'Escape' })
      await flushPromises()
      expect(w.find('[data-pc-section="panel"]').exists(), 'дерево закрылось').toBe(false)
      expect(reached, 'модалку Escape не закрывал').not.toHaveBeenCalled()
    } finally {
      document.removeEventListener('keydown', reached)
    }
    w.unmount()
  })
})
