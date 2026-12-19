<template>
  <!-- Значок перехода на линии графика стейт-машины (D28): замок — переход за гейтом
       (янтарный — гейт включён, серый — выключен), галочка — переход создаёт задания.
       Тот же рисунок — в легенде над графиком (раздел «Схемы переходов»). Наведение —
       подсказка браузером (title) -->
  <svg :width="size" :height="size" viewBox="-7 -7 14 14" class="sm-badge" :class="kind"
       :data-on="kind === 'gate' ? on : undefined" aria-hidden="true">
    <title>{{ title }}</title>
    <circle r="6" />
    <template v-if="kind === 'gate'">
      <rect x="-3.2" y="-1.2" width="6.4" height="5.2" rx="1" class="sm-badge-body" />
      <path d="M -2 -1.2 v -1.6 a 2 2 0 0 1 4 0 v 1.6" class="sm-badge-shackle" />
    </template>
    <text v-else y="3" text-anchor="middle" class="sm-badge-i">✓</text>
  </svg>
</template>

<script setup lang="ts">
/** сторона значка в px: на схеме 14 (= viewBox, круг 12 px), в легенде крупнее */
withDefaults(defineProps<{
  kind: 'gate' | 'assignments'
  /** гейт включён по настройкам домена (для gate) */
  on?: boolean
  size?: number
  /** подсказка при наведении: теми же словами, что легенда */
  title?: string
}>(), { on: false, size: 14, title: '' })
</script>

<style scoped>
/* янтарные — гейт включён и задания; серый замок — гейт выключен */
.sm-badge circle { fill: var(--t-warn-tint-2); stroke: var(--t-warn-bright); stroke-width: 1; }
.sm-badge-body { fill: var(--t-warn-strong); }
.sm-badge-shackle { fill: none; stroke: var(--t-warn-strong); stroke-width: 1.3; }
.sm-badge-i { font-size: 8px; font-weight: 700; fill: var(--t-warn-strong); }
.sm-badge.gate[data-on="false"] circle { fill: var(--t-surface-alt); stroke: var(--t-text-faint); }
.sm-badge.gate[data-on="false"] .sm-badge-body { fill: var(--t-text-subtle); }
.sm-badge.gate[data-on="false"] .sm-badge-shackle { stroke: var(--t-text-subtle); }
</style>
