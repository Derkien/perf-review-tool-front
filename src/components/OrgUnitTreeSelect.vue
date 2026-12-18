<template>
  <TreeSelect v-model="selection" v-model:expanded-keys="expandedKeys" :options="tree"
              selection-mode="single" :placeholder="hint" show-clear filter
              :filter-placeholder="hint" :filter-by="searchText" :loading="loading"
              :disabled="disabled" :size="size" :data-testid="testid"
              :pt="{ panel: { onKeydown: panelKeydown } }" />
</template>

<script setup lang="ts">
/** Единый выбор подразделения (change org-structure-configurable): дерево всей глубины
 *  из «Оргструктуры», у узла — название и число сотрудников с вложенными. Выбранный узел
 *  означает узел вместе со всеми вложенными (поддерево считает сервер). Поиск — по
 *  названию и пути. Дерево раскрыто целиком: свёрнутый корень прячет структуру, ради
 *  которой выбор сделан; сворачивает пользователь. Комментарий — здесь, не в шаблоне:
 *  комментарий первого уровня шаблона делает корень фрагментом, и атрибуты (testid,
 *  класс) перестают быть атрибутами корня для тестовой обёртки. */
import TreeSelect from 'primevue/treeselect'
import type { TreeNode } from 'primevue/treenode'
import { computed, ref, watch } from 'vue'
import { orgUnitTree, useOrgUnits } from '../composables/useOrgUnits'

const props = defineProps<{
  modelValue: number | null
  placeholder?: string
  testid?: string
  disabled?: boolean
  /** без размера — обычная высота, в фильтрах таблиц — small */
  size?: 'small' | 'large'
}>()
const emit = defineEmits<{ 'update:modelValue': [value: number | null] }>()

/** пустое поле называет себя — как соседние фильтры ряда */
const hint = computed(() => props.placeholder ?? 'Подразделение')

const { units, loading } = useOrgUnits()
const tree = computed(() => orgUnitTree(units.value))

/** TreeSelect держит выбор записью «ключ → true»; наружу — id подразделения */
const selection = ref<Record<string, boolean>>({})
watch(() => props.modelValue, (id) => {
  selection.value = id != null ? { [String(id)]: true } : {}
}, { immediate: true })
watch(selection, (value) => {
  const next = Number(Object.keys(value)[0] || 0) || null
  if (next !== props.modelValue) emit('update:modelValue', next)
})

const expandedKeys = ref<Record<string, boolean>>({})
watch(units, (list) => {
  expandedKeys.value = Object.fromEntries(
    list.filter((u) => u.parent_id != null).map((u) => [String(u.parent_id), true]))
}, { immediate: true })

/** поиск — по названию и по пути */
function searchText(node: TreeNode): string {
  const path = (node.data as { path?: string } | undefined)?.path || ''
  return `${node.label || ''} ${path}`
}

/** Escape закрывает только дерево, событие не доходит до document: иначе закрывалась
 *  и модалка, в которой поле открыто (она слушает Escape на document; готовый Select
 *  событие останавливает — TreeSelect нет) */
function panelKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') event.stopPropagation()
}
</script>
