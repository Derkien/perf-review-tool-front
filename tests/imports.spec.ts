import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { createPinia, setActivePinia } from 'pinia'
import type { ConfirmOptions } from '../src/composables/useAppConfirm'

// мок API-слоя импортов (vi.hoisted: фабрика vi.mock поднимается вверх файла)
const { importsMock, ask } = vi.hoisted(() => ({
  importsMock: {
    list: vi.fn(async () => []),
    // кадровая матрица без Ковалёва: предпросмотр называет, кого деактивирует флаг
    preview: vi.fn(async (): Promise<Record<string, unknown>> => ({ batch_id: 5, type: 'staff', rows_total: 6, conflicts: [], preview: [],
                                 to_deactivate: [{ id: 4, full_name: 'Ковалёв Тимур' }] })),
    apply: vi.fn(async () => ({ summary: 'Кадровая матрица: upsert 6, деактивировано 1', conflicts: [] })),
  },
  ask: vi.fn<(options: ConfirmOptions) => Promise<string | null>>(async () => 'ok'),
}))

vi.mock('../src/api/endpoints', () => ({
  importsApi: importsMock,
  errMsg: (e: unknown) => String((e as Error)?.message || e),
  ORG_UNIT_HEAD_SOURCE: { package: 'из книги', derived: 'выведен', manual: 'назначен у нас' },
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))
// память: мок confirm-композабла — отдельно от тестов модалки (тесты «клик → уходящий запрос»)
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]
// экран читает право на раздел «Входящие изменения» (ссылка под блоком кадровых событий)
beforeEach(() => { setActivePinia(createPinia()) })

import ImportsView from '../src/views/ImportsView.vue'
import Checkbox from 'primevue/checkbox'
import FileControls from '../src/components/FileControls.vue'
import Select from 'primevue/select'

const FILE = new File(['x'], 'staffing.xlsx')

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

function button(w: ReturnType<typeof mount>, label: string) {
  return w.findAll('button').find((b) => b.text().includes(label))!
}

/** Экран импорта с выбранной кадровой матрицей и распарсенным предпросмотром */
async function importScreen() {
  const w = mount(ImportsView)
  w.findComponent(Select).vm.$emit('update:modelValue', 'staff')
  w.findComponent(FileControls).vm.$emit('select', FILE)
  await settle()
  return w
}

async function tickDeactivation(w: ReturnType<typeof mount>) {
  w.findComponent(Checkbox).vm.$emit('update:modelValue', true)
  await settle()
}

describe('Импорт данных — деактивация отсутствующих в кадровой матрице', () => {
  beforeEach(() => { importsMock.preview.mockClear(); importsMock.apply.mockClear(); ask.mockClear() })

  it('флаг есть только у кадровой матрицы; предпросмотр называет отсутствующих', async () => {
    const w = mount(ImportsView)
    expect(w.find('[data-testid="deactivate-missing"]').exists()).toBe(false)
    w.findComponent(Select).vm.$emit('update:modelValue', 'staff')
    await settle()
    expect(w.find('[data-testid="deactivate-missing"]').exists()).toBe(true)

    w.findComponent(FileControls).vm.$emit('select', FILE)
    await settle()
    await button(w, 'Предпросмотр').trigger('click')
    await settle()
    expect(importsMock.preview).toHaveBeenCalledWith('staff', FILE, {})
    const line = w.get('[data-testid="to-deactivate"]')
    // флаг выключен — отсутствующие названы, но останутся активными
    expect(line.text()).toContain('останутся активными')
    expect(line.text()).toContain('Ковалёв Тимур')

    await tickDeactivation(w)
    expect(line.text()).toContain('Будут деактивированы: Ковалёв Тимур')
  })

  it('применение с флагом — модалка с объектом действия, запрос уходит с deactivate_missing', async () => {
    const w = await importScreen()
    await button(w, 'Предпросмотр').trigger('click')
    await settle()
    await tickDeactivation(w)
    await button(w, 'Применить').trigger('click')
    await settle()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask.mock.calls[0][0]).toMatchObject({ header: 'Деактивировать отсутствующих?', danger: true })
    // объект действия — общим блоком «детали»: карточка сотрудника — переходом
    expect(ask.mock.calls[0][0].details).toEqual([{ label: 'Деактивируются (1):',
      allTo: '/staff?ids=4', items: [{ label: 'Ковалёв Тимур', to: '/staff/4' }] }])
    expect(importsMock.apply).toHaveBeenCalledWith(5, { deactivate_missing: true })
  })

  it('среди деактивируемых ответственный за оценку — модалка объясняет, что будет с его сторонами и заданиями', async () => {
    // change competency-assessor-reconfirmation: подтверждённые им стороны уходят на
    // повторное подтверждение, открытые задания отменяются — до нажатия, со ссылками
    importsMock.preview.mockResolvedValueOnce({ batch_id: 5, type: 'staff', rows_total: 6,
      conflicts: [], preview: [], to_deactivate: [
        { id: 4, full_name: 'Ковалёв Тимур' },
        { id: 6, full_name: 'Логинов Пётр', assessor: { types: ['soft'], confirmed_sides: 2,
          confirmed_sides_employees: [7, 8], open_assignments: 1, open_assignments_employees: [9] } }] })
    const w = await importScreen()
    await button(w, 'Предпросмотр').trigger('click')
    await settle()
    await tickDeactivation(w)
    await button(w, 'Применить').trigger('click')
    await settle()
    const question = ask.mock.calls[0]![0]
    expect(question.message).toContain('Ответственные за оценку: Логинов Пётр — '
      + 'подтверждённые им стороны (2) уйдут на повторное подтверждение, оценки сохранены; '
      + 'открытые задания оценки (1) отменятся.')
    expect(question.details).toEqual([
      { label: 'Деактивируются (2):', allTo: '/staff?ids=4,6',
        items: [{ label: 'Ковалёв Тимур', to: '/staff/4' }, { label: 'Логинов Пётр', to: '/staff/6' }] },
      { label: 'Ответственные за оценку:', allTo: undefined,
        items: [{ label: 'Логинов Пётр — soft: сторон на повторное подтверждение 2, заданий 1',
          to: '/staff/6' }] },
      { label: 'Сотрудники сессий, которых затронет (3):', allTo: undefined,
        items: [{ label: 'открыть этих сотрудников →', to: '/staff?ids=7,8,9' }] },
    ])
    expect(importsMock.apply).toHaveBeenCalledWith(5, { deactivate_missing: true })
  })

  it('несколько ответственных — «ими»; без сторон и заданий — сказано прямо, «у них нет»', async () => {
    importsMock.preview.mockResolvedValueOnce({ batch_id: 5, type: 'staff', rows_total: 6,
      conflicts: [], preview: [], to_deactivate: [
        { id: 4, full_name: 'Ковалёв Тимур', assessor: { types: ['hard'], confirmed_sides: 0,
          confirmed_sides_employees: [], open_assignments: 0, open_assignments_employees: [] } },
        { id: 6, full_name: 'Логинов Пётр', assessor: { types: ['soft'], confirmed_sides: 0,
          confirmed_sides_employees: [], open_assignments: 0, open_assignments_employees: [] } }] })
    const w = await importScreen()
    await button(w, 'Предпросмотр').trigger('click')
    await settle()
    await tickDeactivation(w)
    await button(w, 'Применить').trigger('click')
    await settle()
    expect(ask.mock.calls[0]![0].message).toContain('Ответственные за оценку: Ковалёв Тимур, Логинов Пётр — '
      + 'подтверждённых ими сторон в открытых сессиях нет; открытых заданий оценки у них нет.')
  })

  it('отмена в модалке — импорт не применяется', async () => {
    const w = await importScreen()
    await button(w, 'Предпросмотр').trigger('click')
    await settle()
    await tickDeactivation(w)
    ask.mockResolvedValueOnce(null)
    await button(w, 'Применить').trigger('click')
    await settle()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(importsMock.apply).not.toHaveBeenCalled()
  })

  it('без флага — ни модалки, ни параметра: отсутствующие остаются активными', async () => {
    const w = await importScreen()
    await button(w, 'Предпросмотр').trigger('click')
    await settle()
    await button(w, 'Применить').trigger('click')
    await settle()
    expect(ask).not.toHaveBeenCalled()
    expect(importsMock.apply).toHaveBeenCalledWith(5, {})
  })
})

// change org-unit-heads: предпросмотр называет последствия для руководителей
// подразделений до применения — как с деактивацией
describe('Импорт данных — руководители подразделений в предпросмотре', () => {
  beforeEach(() => { importsMock.preview.mockClear(); importsMock.apply.mockClear(); ask.mockClear() })

  const previewWith = (unitHeads: unknown) => importsMock.preview.mockResolvedValueOnce({
    batch_id: 9, type: 'staff', rows_total: 12, conflicts: [], preview: [], unit_heads: unitHeads })

  it('пакет меняет руководителей — блок называет поставленных, снятие назначений, невыведенные с причиной и достройки', async () => {
    previewWith({
      set: [{ path: 'Разработка / Backend', source: 'package', employee_id: 11, employee_name: 'Сидоров Сидор' },
        { path: 'Разработка / QA', source: 'derived', employee_id: 12, employee_name: 'Петров Пётр' }],
      clears_manual: [{ path: 'Разработка / Mobile', former_employee_name: 'Иванов Иван',
        new_employee_name: 'Логинов Пётр', new_source: 'derived' }],
      unresolved: [{ path: 'Разработка / Data', reason: 'разные линейные руководители сотрудников: А, Б' }],
      managers_filled: [{ employee_id: 21, employee_name: 'Один', manager_id: 11, manager_name: 'Сидоров Сидор' },
        { employee_id: 22, employee_name: 'Два', manager_id: 12, manager_name: 'Петров Пётр' },
        { employee_id: 23, employee_name: 'Три', manager_id: 12, manager_name: 'Петров Пётр' }],
    })
    const w = await importScreen()
    await button(w, 'Предпросмотр').trigger('click')
    await settle()
    const block = w.get('[data-testid="unit-heads-preview"]')
    expect(block.text()).toContain('Руководители подразделений')
    expect(w.get('[data-testid="unit-heads-set"]').text()).toBe('Станут руководителями (2):')
    expect([...block.findAll('[data-testid="unit-heads-set"] + ul li')].map((li) => li.text()))
      .toEqual(['Разработка / Backend — Сидоров Сидор (из книги)', 'Разработка / QA — Петров Пётр (выведен)'])
    expect(block.text()).toContain('Назначения у нас снимутся (1):')
    expect(block.text()).toContain('Разработка / Mobile: Иванов Иван → Логинов Пётр (выведен)')
    expect(block.text()).toContain('Руководителя не будет (1):')
    expect(block.text()).toContain('Разработка / Data — разные линейные руководители сотрудников: А, Б')
    expect(w.get('[data-testid="unit-heads-filled"]').text())
      .toBe('Линейный руководитель достроится по подразделению: 3 сотрудникам.')
  })

  it('одна достройка — «сотруднику»; нечего менять и другой тип импорта — блока нет', async () => {
    previewWith({ set: [], clears_manual: [], unresolved: [], managers_filled: [
      { employee_id: 21, employee_name: 'Один', manager_id: 11, manager_name: 'Сидоров Сидор' }] })
    const w = await importScreen()
    await button(w, 'Предпросмотр').trigger('click')
    await settle()
    expect(w.get('[data-testid="unit-heads-filled"]').text())
      .toBe('Линейный руководитель достроится по подразделению: 1 сотруднику.')
    expect(w.find('[data-testid="unit-heads-set"]').exists()).toBe(false)

    previewWith({ set: [], clears_manual: [], unresolved: [], managers_filled: [] })
    await button(w, 'Предпросмотр').trigger('click')
    await settle()
    expect(w.find('[data-testid="unit-heads-preview"]').exists()).toBe(false)

    previewWith(null)  // другой тип импорта — последствий нет
    await button(w, 'Предпросмотр').trigger('click')
    await settle()
    expect(w.find('[data-testid="unit-heads-preview"]').exists()).toBe(false)
  })
})
