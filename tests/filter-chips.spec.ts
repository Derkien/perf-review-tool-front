import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import FilterChips from '../src/components/FilterChips.vue'

// Быстрые фильтры таблицы — плашки с числом (openspec: tables-unified-format,
// docs/standards/02-TABLES): клик по плашке = нажать или отжать фильтр.
const OPTIONS = [
  { value: 'overdue', label: 'Просрочено', count: 3 },
  { value: 'filled', label: 'Заполнено', count: 0 },
  { value: 'no-count', label: 'Без числа' },
]

function mountChips(multiple = true, initial: string[] = []) {
  const model = ref<string[]>(initial)
  const w = mount(defineComponent({
    setup: () => () => h(FilterChips, {
      modelValue: model.value,
      'onUpdate:modelValue': (v: string[]) => { model.value = v },
      options: OPTIONS, multiple, testid: 'f', ariaLabel: 'Состояние',
    }),
  }))
  return { model, w, chip: (v: string) => w.find(`[data-testid="f-${v}"]`) }
}

describe('FilterChips: быстрые фильтры таблицы', () => {
  it('плашки с числом строк; без числа в варианте — только подпись; подпись группы — aria-label', () => {
    const { w, chip } = mountChips()
    expect(w.find('[role="group"]').attributes('aria-label')).toBe('Состояние')
    expect(chip('overdue').text()).toBe('Просрочено · 3')
    expect(chip('filled').text()).toBe('Заполнено · 0')
    expect(chip('no-count').text()).toBe('Без числа')
    expect(w.findAll('button')).toHaveLength(3)
  })

  it('multiple: плашки сочетаются, повторный клик отжимает только свою', async () => {
    const { model, chip } = mountChips(true)
    expect(chip('overdue').attributes('aria-pressed')).toBe('false')
    await chip('overdue').trigger('click')
    expect(model.value).toEqual(['overdue'])
    expect(chip('overdue').attributes('aria-pressed')).toBe('true')
    await chip('filled').trigger('click')
    expect(model.value).toEqual(['overdue', 'filled'])
    await chip('overdue').trigger('click')
    expect(model.value).toEqual(['filled'])
    expect(chip('overdue').classes()).not.toContain('on')
    expect(chip('filled').classes()).toContain('on')
  })

  it('single: одна нажатая или ни одной — другая плашка заменяет, повторный клик отжимает', async () => {
    const { model, chip } = mountChips(false, ['filled'])
    expect(chip('filled').attributes('aria-pressed')).toBe('true')
    await chip('overdue').trigger('click')
    expect(model.value).toEqual(['overdue'])
    await chip('overdue').trigger('click')
    expect(model.value).toEqual([])
  })
})
