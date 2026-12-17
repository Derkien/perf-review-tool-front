<template>
  <!-- Подробности перехода из каталога стейт-машины: кто вправе, условия, последствия,
       где в интерфейсе. Одна на таблицу (раскрытие строки) и график (попап у линии) -->
  <div class="tr-details" :data-testid="`sm-transition-${transition.name}`">
    <div><b>Кто</b><ul><li>{{ transition.actors }}</li></ul></div>
    <div><b>Условия</b><ul><li v-for="c in transition.preconditions" :key="c">{{ c }}</li></ul></div>
    <div><b>Что произойдёт</b><ul><li v-for="e in transition.effects" :key="e">{{ e }}</li></ul></div>
    <div><b>Где в интерфейсе</b><ul><li>{{ transition.ui }}</li></ul></div>
  </div>
</template>

<script setup lang="ts">
import type { StateMachine } from '../api/endpoints'

defineProps<{ transition: StateMachine['transitions'][number] }>()
</script>

<style scoped>
.tr-details { display: grid; grid-template-columns: 1fr 1.3fr 1.6fr 1.2fr; gap: 14px; font-size: .82rem; }
.tr-details ul { margin: 4px 0 0; padding-left: 16px; }
</style>
