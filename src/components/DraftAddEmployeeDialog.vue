<template>
  <!-- Добавление сотрудников в черновик запуска (заказчик 16.12: точечный поиск
       по ФИО не масштабируется на сложную оргструктуру — ищем по дереву подразделений
       с поддеревом, группе и должности; добавленная строка сразу уходит в черновик
       и исчезает из модалки). Кандидаты — только те, кого система запустит: сотрудник
       в активной переоценке в списке не предлагается, окно говорит, кого не показало -->
  <Dialog header="Добавить сотрудников в черновик" modal :visible="visible"
          :style="{ width: 'min(960px, 94vw)' }" data-testid="add-dialog" @update:visible="close">
    <DraftSkippedList v-if="skipped.length" :rows="skipped" label="Не показаны" inline />
    <AppTable :value="candidates" row-key="id" size="small" table-testid="add-dialog-rows"
              :empty-text="emptyText" :loading="loading" scrollable>
      <template #filters>
        <TreeSelect v-model="unitSelection" v-model:expanded-keys="expandedKeys" :options="unitTree"
                    selection-mode="single"
                    placeholder="Подразделение" show-clear filter filter-placeholder="Подразделение"
                    class="f-field" data-testid="add-filter-unit" />
        <Select v-model="group" :options="groupOptions" option-label="label" option-value="value"
                placeholder="Функциональная группа" show-clear size="small" class="f-field"
                data-testid="add-filter-group" />
        <Select v-model="position" :options="positionOptions" option-label="label" option-value="value"
                placeholder="Должность" show-clear size="small" class="f-field"
                data-testid="add-filter-position" />
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="q" placeholder="ФИО" size="small" class="w100"
                     data-testid="add-filter-q" />
        </span>
      </template>
      <Column header="Сотрудник" sortable sort-field="full_name" style="width: 260px">
        <template #body="{ data: e }"><b>{{ e.full_name }}</b></template>
      </Column>
      <Column header="Подразделение" sortable sort-field="unit_path" style="min-width: 220px">
        <template #body="{ data: e }">{{ e.unit_path || '—' }}</template>
      </Column>
      <Column header="Должность" sortable sort-field="position" style="min-width: 140px">
        <template #body="{ data: e }">{{ e.position || '—' }}</template>
      </Column>
      <Column header="Грейд" sortable sort-field="grade" style="width: 100px">
        <template #body="{ data: e }">{{ e.grade || '—' }}</template>
      </Column>
      <Column header="Действия" style="width: 96px" frozen align-frozen="right">
        <template #body="{ data: e }">
          <Button icon="pi pi-plus" text rounded size="small" severity="success"
                  aria-label="Добавить" v-tooltip.top="'Добавить в черновик'"
                  :disabled="busy" :data-testid="`add-dialog-add-${e.id}`"
                  @click="$emit('add', e.id)" />
        </template>
      </Column>
    </AppTable>
    <template #footer>
      <Button label="Готово" severity="secondary" data-testid="add-dialog-done" @click="close" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import DraftSkippedList from './DraftSkippedList.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import TreeSelect from 'primevue/treeselect'
import { computed, ref, watch } from 'vue'
import type { Employee, LaunchPreviewRow } from '../api/endpoints'

type OrgUnit = { id: number; parent_id: number | null; name: string; kind: string; path: string }

const props = defineProps<{
  visible: boolean
  /** активные сотрудники, которых система запустит, — источник кандидатов */
  employees: Employee[]
  orgUnits: OrgUnit[]
  /** состав черновика: кандидаты — все вне него */
  draftIds: number[]
  /** кого из вне черновика система не запустит — окно называет число и причины */
  skipped: LaunchPreviewRow[]
  /** кандидаты считаются на сервере при открытии окна */
  loading: boolean
  busy?: boolean
}>()
const emit = defineEmits<{ add: [employeeId: number]; 'update:visible': [v: boolean] }>()

const unitSelection = ref<Record<string, boolean>>({})
/** дерево раскрыто целиком: свёрнутый корень прячет структуру, ради которой окно
 *  сделано (TreeSelect держит свои expandedKeys — признак `expanded` узла игнорирует);
 *  сворачивает — пользователь */
const expandedKeys = ref<Record<string, boolean>>({})
watch(() => props.orgUnits, (units) => {
  const parents = units.map((u) => u.parent_id).filter((id): id is number => id != null)
  expandedKeys.value = Object.fromEntries(parents.map((id) => [String(id), true]))
}, { immediate: true })
const group = ref<string | null>(null)
const position = ref<string | null>(null)
const q = ref('')

// состояние сбрасывается при каждом открытии — данных от прошлого открытия нет
watch(() => props.visible, (v) => {
  if (v) {
    unitSelection.value = {}
    group.value = null
    position.value = null
    q.value = ''
  }
})

function close() { emit('update:visible', false) }

// --- дерево подразделений: подпись узла — путь (в сложной структуре имена повторяются);
//     раскрытие — управляемое (expandedKeys ниже) ---
type UnitNode = { key: string; label: string; children: UnitNode[] }
const unitTree = computed<UnitNode[]>(() => {
  const byParent = new Map<number | null, OrgUnit[]>()
  for (const u of props.orgUnits) {
    const key = u.parent_id ?? null
    byParent.set(key, [...(byParent.get(key) || []), u])
  }
  const build = (parentId: number | null): UnitNode[] =>
    (byParent.get(parentId) || [])
      .sort((a, b) => a.path.localeCompare(b.path, 'ru'))
      .map((u) => ({ key: String(u.id), label: u.path, children: build(u.id) }))
  return build(null)
})

/** поддерево выбранного подразделения: сотрудникам подразделения выбирается вся ветка */
function subtreeIds(rootId: number): Set<number> {
  const childrenOf = new Map<number, number[]>()
  for (const u of props.orgUnits) {
    if (u.parent_id != null) childrenOf.set(u.parent_id, [...(childrenOf.get(u.parent_id) || []), u.id])
  }
  const out = new Set<number>()
  const walk = (id: number) => {
    out.add(id)
    for (const c of childrenOf.get(id) || []) walk(c)
  }
  walk(rootId)
  return out
}

const unitById = computed(() => new Map(props.orgUnits.map((u) => [u.id, u] as const)))

const groupOptions = computed(() =>
  [...new Set(props.employees.map((e) => e.functional_group).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'ru')).map((g) => ({ label: g, value: g })))
const positionOptions = computed(() =>
  [...new Set(props.employees.map((e) => e.position).filter((p): p is string => Boolean(p)))]
    .sort((a, b) => a.localeCompare(b, 'ru')).map((p) => ({ label: p, value: p })))

/** кандидаты: вне черновика, под фильтрами; единица включает поддерево.
 *  Сотрудник относится к подразделению по id (имена подразделений не уникальны) */
const candidates = computed(() => {
  const selectedUnit = Number(Object.keys(unitSelection.value)[0] || 0)
  const allowed = selectedUnit ? subtreeIds(selectedUnit) : null
  const needle = q.value.trim().toLowerCase()
  return props.employees
    .filter((e) => !props.draftIds.includes(e.id))
    .filter((e) => !group.value || e.functional_group === group.value)
    .filter((e) => !position.value || e.position === position.value)
    .filter((e) => !allowed || (e.org_unit_id != null && allowed.has(e.org_unit_id)))
    .filter((e) => !needle || e.full_name.toLowerCase().includes(needle))
    .map((e) => ({ ...e, unit_path: unitById.value.get(e.org_unit_id ?? -1)?.path || e.org_unit }))
})

const emptyText = computed(() =>
  props.draftIds.length
    ? 'Сотрудников вне черновика с такими фильтрами нет'
    : 'Сотрудников с такими фильтрами нет')
</script>

<style scoped>
.w100 { width: 100%; }
</style>
