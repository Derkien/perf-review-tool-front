import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'

// Раздел админки «Оргструктура» (change org-structure-configurable): уровни —
// упорядоченный список (добавить, переименовать, переставить, удалить пустой последний),
// правка — сразу в общие настройки; дерево подразделений — таблица с уровнем, путём
// и числом сотрудников. Мокается только API-слой и модалка подтверждения.
const { UNITS, ask } = vi.hoisted(() => ({
  ask: vi.fn(),
  UNITS: [
    { id: 1, parent_id: null, name: 'Компания', kind: 'company', path: 'Компания',
      level: 1, employees: 0, employees_total: 4 },
    { id: 2, parent_id: 1, name: 'Разработка', kind: 'dept', path: 'Компания / Разработка',
      level: 2, employees: 1, employees_total: 3 },
    { id: 3, parent_id: 2, name: 'Платформа', kind: 'group', path: 'Компания / Разработка / Платформа',
      level: 3, employees: 2, employees_total: 2 },
    { id: 4, parent_id: 1, name: 'Android', kind: 'dept', path: 'Компания / Android',
      level: 2, employees: 1, employees_total: 1 },
  ],
}))
vi.mock('../src/api/endpoints', () => ({
  adminApi: { settings: vi.fn(), putSettings: vi.fn() },
  staffApi: { orgUnits: vi.fn(async () => UNITS) },
}))
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask }),
}))

import { adminApi } from '../src/api/endpoints'
import OrgStructureTab from '../src/components/OrgStructureTab.vue'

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
