<template>
  <!-- Быстрые фильтры таблицы — плашки с числом (docs/standards/02-TABLES): нажатая
       плашка — активный фильтр, повторный клик снимает; число — сколько строк отвечает
       фильтру под остальными условиями (считает сервер) -->
  <div class="filter-chips" role="group" :aria-label="ariaLabel">
    <button v-for="o in options" :key="o.value" type="button" class="fchip"
            :class="{ on: model.includes(o.value), off: o.disabled }"
            :disabled="o.disabled" :aria-disabled="o.disabled || undefined"
            :aria-pressed="o.disabled ? undefined : model.includes(o.value)"
            :data-testid="`${testid}-${o.value}`" @click="toggle(o.value)">
      {{ o.label }}<b v-if="o.count != null"> · {{ o.count }}</b>
    </button>
  </div>
</template>

<script setup lang="ts">
/**
 * Быстрые фильтры таблицы: значения колонки, на которые таблицу сужают в один клик.
 * multiple=false — одна нажатая плашка или ни одной; true — любые сочетания.
 * disabled — значение пусто: плашка видна, но приглушена и не нажимается.
 * Слот #quick у AppTable — их место (второй ряд строки фильтров).
 */
const props = withDefaults(defineProps<{
  options: { value: string; label: string; count?: number | null; disabled?: boolean }[]
  multiple?: boolean
  ariaLabel?: string
  /** префикс data-testid плашек: `${testid}-${value}` */
  testid?: string
}>(), { multiple: true, ariaLabel: 'Быстрые фильтры', testid: 'fchip' })
const model = defineModel<string[]>({ default: () => [] })

function toggle(value: string) {
  const on = model.value.includes(value)
  if (!props.multiple) {
    model.value = on ? [] : [value]
    return
  }
  model.value = on ? model.value.filter((v) => v !== value) : [...model.value, value]
}
</script>

<style scoped>
.filter-chips { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.fchip { display: inline-flex; gap: 6px; align-items: center; white-space: nowrap; cursor: pointer;
  border: 1px solid var(--t-border); border-radius: 999px; background: var(--t-surface); color: var(--t-text-2);
  padding: 4px 12px; font-size: .85rem; font-family: inherit; }
.fchip:hover { border-color: var(--t-border-strong); }
.fchip.on { background: var(--t-primary-tint); border-color: var(--t-violet); color: var(--t-primary-deep); }
.fchip.off, .fchip:disabled { color: var(--t-text-faint); cursor: default; }
.fchip.off:hover, .fchip:disabled:hover { border-color: var(--t-border); }
.fchip b { font-weight: 600; }
</style>
