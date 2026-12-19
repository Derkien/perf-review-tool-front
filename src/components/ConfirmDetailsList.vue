<template>
  <!-- списки объектов действия в модалке: до пяти записей, каждая может быть
       переходом; больше пяти — ссылка «Посмотреть все (N)» на полный
       отфильтрованный список. Общий блок диалога подтверждения и диалогов,
       которые не через useAppConfirm (change competency-assessor-reconfirmation,
       design реш. 6). Переход по ссылке — модалке закрыться самой (leave): иначе
       остаётся поверх страницы, куда ведёт ссылка -->
  <div v-if="details.length" class="confirm-details" data-testid="confirm-details">
    <div v-for="(g, gi) in details" :key="gi" class="confirm-details-group">
      <div v-if="g.label" class="confirm-details-label">{{ g.label }}</div>
      <ul class="confirm-details-list">
        <li v-for="(d, i) in g.items.slice(0, 5)" :key="i">
          <router-link v-if="d.to" :to="d.to" class="confirm-link" @click="$emit('leave')">{{ d.label }}</router-link>
          <span v-else>{{ d.label }}</span>
        </li>
      </ul>
      <router-link v-if="g.items.length > 5 && g.allTo" :to="g.allTo" class="confirm-link"
                   data-testid="confirm-details-all" @click="$emit('leave')">
        Посмотреть все ({{ g.items.length }})
      </router-link>
      <span v-else-if="g.items.length > 5" class="muted small">и ещё {{ g.items.length - 5 }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { ConfirmDetails } from '../composables/useAppConfirm'

defineProps<{ details: ConfirmDetails[] }>()
defineEmits<{ (e: 'leave'): void }>()
</script>

<style scoped>
.confirm-details { display: flex; flex-direction: column; gap: 10px; }
.confirm-details-group { display: flex; flex-direction: column; gap: 4px; }
.confirm-details-label { font-size: 0.85rem; font-weight: 600; }
.confirm-details-list { margin: 0; padding-left: 18px; font-size: 0.85rem; display: flex;
  flex-direction: column; gap: 2px; }
.confirm-link { color: var(--t-primary); text-decoration: none; font-size: 0.85rem; align-self: flex-start; }
.confirm-link:hover { text-decoration: underline; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.78rem; }
</style>
