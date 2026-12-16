<template>
  <div class="app-table" :class="{ 'app-table-compact': compact }" :data-testid="tableTestid">
    <!-- фильтры — одним блоком над таблицей, и только здесь: поля первым рядом, быстрые
         фильтры (плашки с числом, слот #quick) — вторым; счётчик строк — всегда -->
    <div v-if="$slots.filters || $slots.quick" class="app-table-filters">
      <div v-if="$slots.filters" class="app-table-row">
        <slot name="filters" />
        <span v-if="!$slots.quick" class="app-table-count muted small">строк: {{ total ?? value.length }}</span>
      </div>
      <div v-if="$slots.quick" class="app-table-row">
        <slot name="quick" />
        <span class="app-table-count muted small">строк: {{ total ?? value.length }}</span>
      </div>
    </div>

    <!-- пагинатор: авто-правило «строк больше rows»; lazy-таблица (страницы грузит
         сервер, total знает он) передаёт paginator явно — явное побеждает, иначе
         полная страница оставалась без пагинатора -->
    <DataTable ref="dt" v-bind="$attrs" :value="value"
               :data-key="($attrs['data-key'] as string) || rowKey" :loading="loading"
               :paginator="($attrs.paginator as boolean | undefined) ?? value.length > rows"
               :rows="rows"
               :rows-per-page-options="pageSizes ?? undefined"
               :paginator-template="pageSizes
                 ? 'FirstPageLink PrevPageLink CurrentPageReport NextPageLink LastPageLink RowsPerPageDropdown'
                 : 'FirstPageLink PrevPageLink CurrentPageReport NextPageLink LastPageLink'"
               :current-page-report-template="'{first}–{last} из {totalRecords}'">
      <!-- выбор по ключам: переживает фильтр/страницу (события DataTable-селекции
           unreliable при смене :value — инцидент 17.11, см. docs/standards/02-TABLES) -->
      <Column v-if="selectedKeys" :style="{ width: '3rem' }">
        <template #header>
          <Checkbox :model-value="allChecked" binary
                    :indeterminate="someChecked && !allChecked"
                    :data-testid="`${tableTestid}-check-all`"
                    @update:model-value="(v: boolean) => $emit('toggle-all', v)" />
        </template>
        <template #body="{ data: row }">
          <!-- строка без права выбора (например, пропущенная запуском) галочки не имеет -->
          <Checkbox v-if="isSelectable(row)" :model-value="selectedKeys.has(String(row[rowKey]))" binary
                    :data-testid="`${tableTestid}-check-${keyOf(row)}`"
                    @update:model-value="$emit('toggle-key', keyOf(row))" />
        </template>
      </Column>
      <slot />
      <template v-if="$slots.expansion" #expansion="scope">
        <slot name="expansion" v-bind="scope" />
      </template>
      <template v-if="$slots.groupheader" #groupheader="scope">
        <slot name="groupheader" v-bind="scope" />
      </template>

    </DataTable>

    <div v-if="!value.length && !loading" class="app-table-empty muted small"
         :data-testid="`${tableTestid}-empty`">
      {{ emptyText }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import Checkbox from 'primevue/checkbox'
import Column from 'primevue/column'
import DataTable from 'primevue/datatable'

/**
 * Единственный системный компонент таблиц (docs/standards/02-TABLES.md).
 * Внутри — готовый PrimeVue DataTable; обёртка фиксирует поведение системы:
 * авто-пагинация (>rows — показ, ≤rows — скрыта), выбор по ключам (переживает
 * фильтр/страницу), блок фильтров со счётчиком (поля — слот #filters, быстрые
 * фильтры плашками — слот #quick), пустое состояние, loading.
 * Колонки передаются слотом; сортировка —sortable у колонок; прочие пропсы
 * DataTable — через v-bind="$attrs".
 */
const props = withDefaults(defineProps<{
  value: object[]
  rowKey?: string
  rows?: number
  /** варианты «строк на страницу»; null — без выбора (число строк задаёт экран — окно разбора) */
  pageSizes?: number[] | null
  loading?: boolean
  emptyText?: string
  /** Set ключей выбранных строк; отсутствие пропа = без колонки выбора */
  selectedKeys?: Set<string> | null
  /** кому строка даёт галочку выбора; отсутствие пропа = все строки */
  selectable?: ((row: object) => boolean) | null
  /** строк под фильтром всего (lazy-таблица грузит страницу); без — число строк в таблице */
  total?: number | null
  /** плотные ячейки — для широких таблиц (много колонок в ширине панели на 1440):
   *  отступы ячеек меньше, данные и действия остаются на экране без прокрутки */
  compact?: boolean
  tableTestid?: string
}>(), {
  rowKey: 'id', rows: 20, pageSizes: () => [20, 50, 100], loading: false,
  emptyText: 'Нет данных', selectedKeys: null, selectable: null, total: null, compact: false,
  tableTestid: 'app-table',
})

defineEmits<{ (e: 'toggle-key', key: string): void; (e: 'toggle-all', checked: boolean): void }>()
defineOptions({ inheritAttrs: false })

function isSelectable(row: object): boolean {
  return !props.selectable || props.selectable(row)
}
/** ключи строк, имеющих галочку: «выбраны все» считается по ним */
const keys = computed(() =>
  new Set(props.value.filter(isSelectable)
    .map((r) => String((r as Record<string, unknown>)[props.rowKey]))))
const allChecked = computed(() =>
  props.value.length > 0 && [...keys.value].every((k) => props.selectedKeys?.has(k)))
function keyOf(row: object): string {
  return String((row as Record<string, unknown>)[props.rowKey])
}

const someChecked = computed(() =>
  [...keys.value].some((k) => props.selectedKeys?.has(k)) && !allChecked.value)
</script>

<style scoped>
.app-table-filters { display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px;
  background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 8px 10px; }
.app-table-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.app-table-count { margin-left: auto; white-space: nowrap; }
.app-table-empty { padding: 18px 4px; text-align: left; }
.muted { color: #64748b; }
.small { font-size: 0.82rem; }
/* компактная плотность: минимум ширины колонки задаёт содержимое — отступы ячейки
   плотнее, чтобы все колонки (и «Действия») влезли в панель на 1440. Селектор с двумя
   классами корня: перебивает правило PrimeVue для size="small" */
.app-table.app-table-compact :deep(.p-datatable-thead > tr > th),
.app-table.app-table-compact :deep(.p-datatable-tbody > tr > td) {
  padding-left: .3rem; padding-right: .3rem; }
/* поля фильтров — общий вид для всех таблиц (классы f-field / f-search / value-chip):
   селекты одной ширины, поиск — рамка с лупой, значение из ссылки — плашка со снятием.
   Ширины фиксированные у всех таблиц (приёмка 16.12: «дизайн гуляет от фильтра к
   фильтру»): селект 180px, поиск 280px (min 210px — тесный ряд переносится, а не режет
   поле); поиск не растягивается. Полю, которому оправданно нужно больше, —
   модификатор .wide (320px), инлайн-ширины не делать */
.app-table-filters :deep(.f-field) { width: 180px; }
.app-table-filters :deep(.f-field.wide),
.app-table-filters :deep(.f-search.wide) { width: 320px; }
.app-table-filters :deep(.f-search) { width: 280px; min-width: 210px; display: flex;
  align-items: center; gap: 6px; border: 1px solid #e2e8f0; border-radius: 8px;
  padding: 4px 8px; background: #fff; }
.app-table-filters :deep(.w100) { width: 100%; }
.app-table-filters :deep(.value-chip) { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
  background: #eef2ff; border-radius: 999px; padding: 3px 10px; font-size: .85rem; }
.app-table-filters :deep(.value-chip .pi-times) { cursor: pointer; font-size: .75rem; }
</style>
