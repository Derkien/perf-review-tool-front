import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import type { ConfirmOptions } from '../src/composables/useAppConfirm'

// мок API-слоя импортов (vi.hoisted: фабрика vi.mock поднимается вверх файла)
const { importsMock, ask } = vi.hoisted(() => ({
  importsMock: {
    list: vi.fn(async () => []),
    // кадровая матрица без Ковалёва: предпросмотр называет, кого деактивирует флаг
    preview: vi.fn(async () => ({ batch_id: 5, type: 'staff', rows_total: 6, conflicts: [], preview: [],
                                 to_deactivate: [{ id: 4, full_name: 'Ковалёв Тимур' }] })),
    apply: vi.fn(async () => ({ summary: 'Кадровая матрица: upsert 6, деактивировано 1', conflicts: [] })),
  },
  ask: vi.fn<(options: ConfirmOptions) => Promise<string | null>>(async () => 'ok'),
}))

vi.mock('../src/api/endpoints', () => ({
  importsApi: importsMock,
  errMsg: (e: unknown) => String((e as Error)?.message || e),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))
// память: мок confirm-композабла — отдельно от тестов модалки (тесты «клик → уходящий запрос»)
vi.mock('../src/composables/useAppConfirm', () => ({
  useAppConfirm: () => ({ state: { value: null }, ask }),
}))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import ImportsView from '../src/views/ImportsView.vue'
import Checkbox from 'primevue/checkbox'
import FileUpload from 'primevue/fileupload'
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
  w.findComponent(FileUpload).vm.$emit('select', { files: [FILE] })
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

    w.findComponent(FileUpload).vm.$emit('select', { files: [FILE] })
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
    expect(ask.mock.calls[0][0].message).toContain('Кого: Ковалёв Тимур')
    expect(importsMock.apply).toHaveBeenCalledWith(5, { deactivate_missing: true })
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
