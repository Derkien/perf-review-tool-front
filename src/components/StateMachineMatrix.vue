<template>
  <!-- Матрица «действие × состояние → что будет» из каталога стейт-машины — одна
       на все машины (openspec entity-state-transitions-journal, D8); на странице машины
       — за переключателем «Таблица». Строка раскрывается: кто вправе, условия,
       последствия, где в интерфейсе -->
  <div data-testid="sm-matrix">
    <div class="muted small" style="margin-bottom: 6px">
      Места машины: <template v-for="(p, i) in machine.places" :key="p.name">
        <Tag :value="p.label" severity="secondary"
             v-tooltip.top="p.description" />
        <span v-if="i < machine.places.length - 1"> · </span>
      </template>
    </div>
    <!-- фильтр в блоке таблицы (Т2/Т3): Действие — текст, поиск; колонки-состояния —
         матрица переходов (составные ячейки), фильтра по матрице не имеют -->
    <AppTable attention-exempt="агрегат: матрица переходов процедуры — справочная, действий по строке нет"
              :value="filteredTransitions" size="small" row-key="name"
              table-testid="sm-matrix-table" v-model:expanded-rows="expandedRows" scrollable
              scroll-height="600px" empty-text="Каталог пуст">
      <template #filters>
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="q" placeholder="Поиск по действию" size="small" class="w100"
                     data-testid="sm-matrix-q" />
        </span>
      </template>
      <Column expander style="width: 3rem" />
      <Column header="Действие" style="width: 220px">
        <template #body="{ data: t }">
          <span :data-testid="`sm-row-${t.name}`">{{ t.label }}</span>
        </template>
      </Column>
      <!-- псевдоколонка «нет …» первая — для создания: from пуст, действие создаёт
           сущность. «Кто» — в раскрытии строки: в сетке главное «состояние → куда» -->
      <Column v-for="p in MATRIX_COLS" :key="p ?? 'no-state'" :header="p === null ? 'нет сессии' : placeLabel(p)"
              header-class="wf-nowrap">
        <template #body="{ data: t }">
          <span v-if="cell(t, p) !== '—'" class="wf-nowrap"
                :class="{ 'cell-nochange': cell(t, p) === 'без смены' }">{{ cell(t, p) }}</span>
          <span v-else class="muted">—</span>
        </template>
      </Column>
      <template #expansion="{ data: t }">
        <TransitionDetails :transition="t" />
      </template>
    </AppTable>
  </div>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Tag from 'primevue/tag'
import TransitionDetails from './TransitionDetails.vue'
import { computed, ref } from 'vue'
import type { StateMachine } from '../api/endpoints'

const props = defineProps<{ machine: StateMachine }>()

// --- фильтр (Т2): поиск по действию, клиентский по загруженным строкам ---
const q = ref('')
const filteredTransitions = computed(() => {
  const s = q.value.trim().toLowerCase()
  return s
    ? props.machine.transitions.filter((t) => t.label.toLowerCase().includes(s))
    : props.machine.transitions
})

/** раскрытые строки подробностей (uncontrolled у DataTable не работает — v4) */
const expandedRows = ref<object[]>([])
/** колонки состояний + псевдоколонка «нет сессии» (создание: from пуст) */
const MATRIX_COLS = computed<(string | null)[]>(() =>
  [null, ...props.machine.places.map((p) => p.name)])
function placeLabel(place: string): string {
  return props.machine.places.find((p) => p.name === place)?.label || place
}
function cell(t: StateMachine['transitions'][number], place: string | null): string {
  const applies = place === null ? t.from.length === 0 : t.from.includes(place)
  if (!applies) return '—'
  if (t.to === null) return 'без смены'
  // переход создания, где стартовое состояние выбирает создатель (цикл: стадия):
  // to — состояние по умолчанию, варианты — в birth_places
  return t.birth_places.length > 1
    ? `→ ${placeLabel(t.to)} или иное стартовое состояние`
    : `→ ${placeLabel(t.to)}`
}
</script>

<style scoped>
.wf-nowrap { white-space: nowrap; }
:deep(.wf-nowrap) { white-space: nowrap; }
.cell-nochange { color: var(--t-text-subtle); font-style: italic; }
</style>
