<template>
  <!-- строки пакета в списках: применено (у черновика — применится) из скольких;
       строки с ошибками названы рядом — пакет применяется только целиком (quality gate) -->
  <span class="rows-cell">
    {{ batch.rows_ok }}/{{ batch.rows_total }}
    <span v-if="batch.rows_errors" class="warn" data-testid="rows-errors">
      · {{ isDraft ? 'с ошибками' : 'было с ошибками' }} {{ batch.rows_errors }}</span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { RowsCounters } from '../domain/importBatch'

const props = defineProps<{ batch: RowsCounters }>()
const isDraft = computed(() => props.batch.status === 'draft')
</script>

<style scoped>
.rows-cell { white-space: nowrap; }
.warn { color: var(--t-warn); }
</style>
