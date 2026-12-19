<template>
  <!-- Подробности перехода из каталога стейт-машины: кто вправе, условия, последствия,
       где в интерфейсе; у перехода за гейтом — включён ли гейт сейчас (по настройкам
       домена). Одна на таблицу (раскрытие строки — четыре колонки) и график
       (попап у линии — 2×2: попап узкий) -->
  <div class="tr-details" :class="{ stacked }" :data-testid="`sm-transition-${transition.name}`">
    <div><b>Кто</b><ul><li>{{ transition.actors }}</li></ul></div>
    <div><b>Условия</b><ul><li v-for="c in transition.preconditions" :key="c">{{ c }}</li></ul></div>
    <div><b>Что произойдёт</b><ul><li v-for="e in transition.effects" :key="e">{{ e }}</li></ul></div>
    <div><b>Где в интерфейсе</b><ul><li>{{ transition.ui }}</li></ul></div>
    <div v-if="transition.gate" :data-testid="`sm-gate-${transition.name}`" :data-on="transition.gate_enabled">
      <b>Гейт «{{ transition.gate }}»</b>
      <ul>
        <li>{{ transition.gate_enabled
          ? 'включён: переход заблокирован, пока условие не выполнено'
          : 'выключен: условие не проверяется' }}</li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { StateMachine } from '../api/endpoints'

withDefaults(defineProps<{
  transition: StateMachine['transitions'][number]
  /** две колонки в два ряда — для узкого попапа */
  stacked?: boolean
}>(), { stacked: false })
</script>

<style scoped>
.tr-details { display: grid; grid-template-columns: 1fr 1.3fr 1.6fr 1.2fr; gap: 14px; font-size: .82rem; }
.tr-details.stacked { grid-template-columns: 1fr 1fr; gap: 10px 14px; }
.tr-details ul { margin: 4px 0 0; padding-left: 16px; }
/* узкий экран (openspec: adaptive-layout): детали перехода — одной колонкой */
@media (max-width: 800px) {
  .tr-details, .tr-details.stacked { grid-template-columns: 1fr; }
}
</style>
