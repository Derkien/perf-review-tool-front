import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import AttentionChips from '../src/components/AttentionChips.vue'
import type { AttentionState } from '../src/domain/attention'

// Плашки состояния рабочего списка (UI-RULES Т12): «Открытые» нажата по умолчанию, закрытое
// спрятано за плашкой с числом. Заказчик 23.12: «дефолтное состояние на клиенте определяет
// тот запрос, который пошлется» — выбор здесь решает, какой state уйдёт в API списка.
function mountChips(initial: AttentionState = 'open', counts: { open?: number; closed?: number } | null = { open: 7, closed: 3 }) {
  const model = ref<AttentionState>(initial)
  const w = mount(defineComponent({
    setup: () => () => h(AttentionChips, {
      model: model.value, counts,
      'onUpdate:model': (v: AttentionState) => { model.value = v },
      testid: 'assignments',
    }),
  }))
  return { model, w, chip: (v: string) => w.find(`[data-testid="assignments-${v}"]`) }
}

describe('AttentionChips: состояние рабочего списка (Т12)', () => {
  it('старт — «Открытые» нажата; числа на плашках, у «Все» числа нет', () => {
    const { w, chip } = mountChips()
    expect(chip('open').attributes('aria-pressed')).toBe('true')
    expect(chip('closed').attributes('aria-pressed')).toBe('false')
    expect(chip('open').text()).toBe('Открытые · 7')
    expect(chip('closed').text()).toBe('Закрытые · 3')
    expect(chip('all').text()).toBe('Все')
    expect(w.find('[role="group"]').attributes('aria-label')).toBe('Состояние строк')
  })

  it('без чисел — плашки без числа, старт тот же', () => {
    const { chip } = mountChips('open', null)
    expect(chip('open').text()).toBe('Открытые')
    expect(chip('open').attributes('aria-pressed')).toBe('true')
  })

  it('выбор ровно один: «Закрытые», затем «Все»; повторный клик по нажатой ничего не снимает', async () => {
    const { model, chip } = mountChips()
    await chip('closed').trigger('click')
    expect(model.value).toBe('closed')
    expect(chip('open').attributes('aria-pressed')).toBe('false')
    expect(chip('closed').attributes('aria-pressed')).toBe('true')
    await chip('all').trigger('click')
    expect(model.value).toBe('all')
    expect(chip('all').attributes('aria-pressed')).toBe('true')
    await chip('all').trigger('click')
    expect(model.value).toBe('all')
  })
})
