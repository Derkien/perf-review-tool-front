<template>
  <!-- строки пакета в списках: применено (у черновика — применится) из скольких;
       пропущенные строки и замечания названы рядом (quality gate импорта) -->
  <span class="rows-cell">
    {{ batch.rows_ok }}/{{ batch.rows_total }}
    <span v-if="batch.rows_skipped" class="warn" data-testid="rows-skipped">
      · {{ isDraft ? 'будет пропущено' : 'пропущено' }} {{ batch.rows_skipped }}</span>
    <span v-if="remarks" class="warn" data-testid="rows-remarks">· замечания {{ remarks }}</span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { rowRemarks, type RowsCounters } from '../domain/importBatch'

const props = defineProps<{ batch: RowsCounters }>()
const isDraft = computed(() => props.batch.status === 'draft')
const remarks = computed(() => rowRemarks(props.batch))
</script>

<style scoped>
.rows-cell { white-space: nowrap; }
.warn { color: var(--t-warn); }
</style>
