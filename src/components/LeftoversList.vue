<template>
  <!-- остатки на человеке после смены роли/блокировки (change access-rights-matrix):
       что и сколько осталось, где решается — ссылкой в раздел с фильтром по пользователю;
       auto — пересчитается автоматически, ссылки не требует -->
  <ul class="leftovers" data-testid="leftovers-list">
    <li v-for="item in items" :key="item.key">
      <span>{{ item.label }}: {{ item.count }}</span>
      <span v-if="item.auto" class="muted small"> · пересчитается автоматически</span>
      <router-link v-else-if="item.to" :to="item.to" class="ulink"
                   :data-testid="`leftover-open-${item.key}`" @click="$emit('open', item)">открыть</router-link>
    </li>
  </ul>
</template>

<script setup lang="ts">
import type { UserImpactLeftover } from '../api/endpoints'

defineProps<{ items: UserImpactLeftover[] }>()
defineEmits<{ (e: 'open', item: UserImpactLeftover): void }>()
</script>

<style scoped>
.leftovers { margin: 0; padding-left: 18px; font-size: 0.85rem; display: flex;
  flex-direction: column; gap: 2px; }
/* отступ, а не пробел в разметке: Vue (whitespace: condense) выбрасывает перенос
   строки между элементами — ссылка приклеивалась к числу («1открыть») */
.ulink { color: var(--t-primary); text-decoration: none; margin-left: 6px; }
.ulink:hover { text-decoration: underline; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.78rem; }
</style>
