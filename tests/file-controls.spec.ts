import { describe, expect, it } from 'vitest'
import { config, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { defineComponent, h, ref } from 'vue'
import FileControls from '../src/components/FileControls.vue'

// Файловые операции одним блоком (openspec: ui-design-system, docs/standards/03-UI-DESIGN.md
// §4): «скачать → заполнить → загрузить» — две подписанные кнопки одного размера, выбор
// файла сразу запускает обработку, родной «No file chosen» не показывается.
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]
config.global.directives = { tooltip: {} }

const FILE = { name: 'schema.xlsx', size: 10 } as File

function mountControls(props: Record<string, unknown> = {}) {
  const selected = ref<File | null>(null)
  const w = mount(defineComponent({
    setup: () => () => h(FileControls, {
      template: 'Шаблон схемы', uploadLabel: 'Загрузить схему…', templateTestid: 'tpl',
      uploadTestid: 'up', onSelect: (f: File) => { selected.value = f }, ...props,
    }),
  }))
  const choose = () => {
    const input = w.find('input[type="file"]')
    const files = [FILE] as unknown as FileList
    Object.defineProperty(input.element, 'files', { value: files, configurable: true })
    return input.trigger('change')
  }
  return { w, selected, choose }
}

describe('FileControls: файловые операции одним блоком', () => {
  it('две подписанные кнопки одного размера; родной текст выбранного файла не показывается', () => {
    const { w } = mountControls()
    const download = w.find('[data-testid="tpl"]')
    const upload = w.find('[data-testid="up"] .p-button')
    expect(download.text()).toBe('Шаблон схемы')
    expect(upload.text()).toBe('Загрузить схему…')
    expect(download.classes()).toContain('p-button-sm')
    expect(upload.classes()).toContain('p-button-sm')
    expect(upload.find('.pi-upload').exists()).toBe(true)
    expect(w.text()).not.toContain('No file chosen')
  })

  // 16.12, приёмка: у «Выгрузить справочники» иконки не было — подставлялся несуществующий
  // класс pi-export (пустой элемент); иконка — только из существующих классов PrimeIcons
  it('иконка скачивания — существующий класс PrimeIcons: pi-download или pi-file-export', () => {
    expect(mountControls().w.find('[data-testid="tpl"] .pi-download').exists()).toBe(true)
    expect(mountControls({ templateIcon: 'file-export' }).w.find('[data-testid="tpl"] .pi-file-export').exists()).toBe(true)
  })

  it('без подписи скачивания кнопки скачивания нет', () => {
    const { w } = mountControls({ template: null })
    expect(w.find('[data-testid="tpl"]').exists()).toBe(false)
    expect(w.find('[data-testid="up"]').exists()).toBe(true)
  })

  it('выбор файла сразу отдаёт его наверх — без промежуточной кнопки', async () => {
    const { selected, choose } = mountControls()
    await choose()
    expect(selected.value?.name).toBe('schema.xlsx')
  })

  it('hold: файл не уходит сам — показывается чип с именем, снимается', async () => {
    const { w, selected, choose } = mountControls({ hold: true })
    await choose()
    expect(selected.value?.name).toBe('schema.xlsx')
    const chip = w.find('[data-testid="up-chip"]')
    expect(chip.exists()).toBe(true)
    expect(chip.text()).toContain('schema.xlsx')
    await chip.find('[role="button"]').trigger('click')
    expect(w.find('[data-testid="up-chip"]').exists()).toBe(false)
  })
})
