<template>
  <!-- Состояние рабочего списка (UI-RULES Т12): «Открытые» нажата по умолчанию — закрытое
       спрятано за плашкой с числом; выбранное состояние всегда одно -->
  <FilterChips :model-value="[model]" :options="options" :multiple="false" :aria-label="ariaLabel"
               :testid="testid" @update:model-value="onPick($event)" />
</template>

<script setup lang="ts">
import { computed } from 'vue'
import FilterChips from './FilterChips.vue'
import { ATTENTION_LABELS, type AttentionState } from '../domain/attention'

/**
 * Плашки состояния рабочего списка — общие для всех списков правила Т12: «Открытые · N» /
 * «Закрытые · N» / «Все». Числа — сервер под прочими фильтрами, без учёта самого состояния
 * (Т9); плашка без числа — подпись. Слот #quick у AppTable — их место, первыми в ряду.
 * Где в каноне свой термин открытого состояния («Требует действия», «Без финала»), эти
 * плашки не ставятся — у канонической плашки дефолт нажат.
 */
const props = withDefaults(defineProps<{
  model: AttentionState
  /** числа строк по состояниям; нет числа — плашка без числа */
  counts?: { open?: number | null; closed?: number | null } | null
  /** префикс data-testid плашек: `${testid}-open|closed|all` */
  testid: string
  ariaLabel?: string
}>(), { counts: null, ariaLabel: 'Состояние строк' })
const emit = defineEmits<{ (e: 'update:model', value: AttentionState): void }>()

const options = computed(() => (['open', 'closed', 'all'] as const).map((value) => ({
  value, label: ATTENTION_LABELS[value],
  count: value === 'all' ? undefined : props.counts?.[value] ?? undefined,
})))

function onPick(picked: string[]) {
  // повторный клик по нажатой плашке состояние не снимает: всегда выбрано ровно одно
  const next = picked[0]
  if (next && next !== props.model) emit('update:model', next as AttentionState)
}
</script>
