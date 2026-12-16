import { computed, ref } from 'vue'
import type { DataTableSortEvent } from 'primevue/datatable'

/** Параметры сортировки, уходящие в API списка (типовая обвязка списков бэка). */
export type SortQuery = { sort_by?: string; sort_order?: 'asc' | 'desc' }

/**
 * Серверная сортировка lazy-таблицы (docs/standards/02-TABLES): колонка с `sortable`
 * и `sort-field="<ключ>"` шлёт в API sort_by / sort_order; третий клик по заголовку
 * снимает сортировку (removable-sort) — список возвращается к порядку по умолчанию.
 *
 *   const sort = useServerSort(reload)
 *   <AppTable removable-sort :sort-field="sort.field.value" :sort-order="sort.order.value"
 *             @sort="sort.onSort">
 */
export function useServerSort(onChange: () => void) {
  const sortBy = ref<string | null>(null)
  const sortOrder = ref<'asc' | 'desc'>('asc')

  function onSort(e: DataTableSortEvent) {
    // sort-field у колонок реестров — строковый ключ; третий клик снимает сортировку
    sortBy.value = typeof e.sortField === 'string' ? e.sortField : null
    sortOrder.value = e.sortOrder === -1 ? 'desc' : 'asc'
    onChange()
  }

  /** индикатор в заголовке таблицы: без сортировки ни один столбец не нажат */
  const field = computed(() => sortBy.value ?? undefined)
  const order = computed<1 | -1 | null>(() =>
    sortBy.value ? (sortOrder.value === 'desc' ? -1 : 1) : null)

  /** параметры запроса: без сортировки — пустые, список в порядке по умолчанию */
  function query(): SortQuery {
    return {
      sort_by: sortBy.value ?? undefined,
      sort_order: sortBy.value ? sortOrder.value : undefined,
    }
  }

  return { sortBy, sortOrder, onSort, field, order, query }
}
