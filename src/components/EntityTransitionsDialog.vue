<template>
  <!-- Окно переходов сущности (openspec entity-state-transitions-journal, D20): та же
       таблица журнала в режиме одной сущности, поверх страницы. Заголовок собирает само
       окно по каталогу машин; закрывшееся окно освобождает сущность, другая сущность —
       новый экземпляр таблицы (ключ) -->
  <Dialog :visible="state !== null" modal :header="header"
          :style="{ width: '860px', maxWidth: '94vw' }" data-testid="entity-transitions-dialog"
          @update:visible="state = null">
    <template v-if="state">
      <TransitionsJournal :key="`${state.entityType}-${state.entityId}`" embedded
                          :entity-type="state.entityType" :entity-id="state.entityId"
                          testid="entity-journal" />
      <p class="muted small et-journal-link">
        <router-link :to="journalRoute" target="_blank" rel="noopener" class="ulink"
                     data-testid="entity-journal-link">
          Все переходы сущности в разделе «Журнал переходов» →
        </router-link>
      </p>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue'
import Dialog from 'primevue/dialog'
import TransitionsJournal from './TransitionsJournal.vue'
import { useEntityTransitions } from '../composables/useEntityTransitions'
import { useMachinesCatalog } from '../composables/useMachinesCatalog'

const { state } = useEntityTransitions()
const { types, ensure } = useMachinesCatalog()

// каталог нужен заголовку; грузится при открытии окна, не при старте приложения
watch(state, (s) => { if (s) void ensure() })

/** заголовок называет сущность: «Ассесмент-сессия #10» (название — строкой под ним) */
const header = computed(() => state.value
  ? `Переходы · ${types.value.find((t) => t.type === state.value?.entityType)?.title
      || state.value.entityType} #${state.value.entityId}`
  : '')

/** ссылка «изучить» — в соседней вкладке, окно не закрывает (03-UI-DESIGN, принцип 7) */
const journalRoute = computed(() => ({
  path: '/admin/transitions-journal',
  query: state.value
    ? { entity_type: state.value.entityType, entity_id: String(state.value.entityId) }
    : {},
}))
</script>

<style scoped>
.et-journal-link { margin: 10px 0 0; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>
