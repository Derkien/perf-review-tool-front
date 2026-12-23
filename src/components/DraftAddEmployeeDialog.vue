<template>
  <!-- Добавление сотрудников в черновик запуска (заказчик 16.12: точечный поиск
       по ФИО не масштабируется на сложную оргструктуру — ищем по дереву подразделений
       с поддеревом, группе и должности; добавленная строка сразу уходит в черновик
       и исчезает из модалки). Кандидаты — только те, кого система запустит: сотрудник
       в активной переоценке в списке не предлагается, окно говорит, кого не показало -->
  <Dialog header="Добавить сотрудников в черновик" modal :visible="visible"
          :style="{ width: 'min(960px, 94vw)' }" data-testid="add-dialog" @update:visible="close">
    <DraftSkippedList v-if="skipped.length" :rows="skipped" label="Не показаны" inline />
    <AppTable attention-exempt="выбор: кандидаты для добавления в черновик — диалог выбора, отмечают и добавляют"
              :value="candidates" row-key="id" size="small" table-testid="add-dialog-rows"
              :empty-text="emptyText" :loading="loading" scrollable>
      <template #filters>
        <OrgUnitTreeSelect v-model="unitId" size="small" class="f-field" testid="add-filter-unit" />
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
import OrgUnitTreeSelect from './OrgUnitTreeSelect.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import { computed, ref, watch } from 'vue'
import type { Employee, LaunchPreviewRow } from '../api/endpoints'
import { orgSubtreeIds, useOrgUnits } from '../composables/useOrgUnits'

const props = defineProps<{
  visible: boolean
  /** активные сотрудники, которых система запустит, — источник кандидатов */
  employees: Employee[]
  /** состав черновика: кандидаты — все вне него */
  draftIds: number[]
  /** кого из вне черновика система не запустит — окно называет число и причины */
  skipped: LaunchPreviewRow[]
  /** кандидаты считаются на сервере при открытии окна */
  loading: boolean
  busy?: boolean
}>()
const emit = defineEmits<{ add: [employeeId: number]; 'update:visible': [v: boolean] }>()

const unitId = ref<number | null>(null)
/** справочник подразделений — тот же источник, что у общего выбора подразделения */
const { units } = useOrgUnits()
const group = ref<string | null>(null)
const position = ref<string | null>(null)
const q = ref('')

// состояние сбрасывается при каждом открытии — данных от прошлого открытия нет
watch(() => props.visible, (v) => {
  if (v) {
    unitId.value = null
    group.value = null
    position.value = null
    q.value = ''
  }
})

function close() { emit('update:visible', false) }

const unitById = computed(() => new Map(units.value.map((u) => [u.id, u] as const)))

const groupOptions = computed(() =>
  [...new Set(props.employees.map((e) => e.functional_group).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'ru')).map((g) => ({ label: g, value: g })))
const positionOptions = computed(() =>
  [...new Set(props.employees.map((e) => e.position).filter((p): p is string => Boolean(p)))]
    .sort((a, b) => a.localeCompare(b, 'ru')).map((p) => ({ label: p, value: p })))

/** кандидаты: вне черновика, под фильтрами; единица включает поддерево.
 *  Сотрудник относится к подразделению по id (имена подразделений не уникальны) */
const candidates = computed(() => {
  // выбранный узел — вместе со всеми вложенными (кандидаты отобраны на сервере,
  // поддерево здесь считает окно)
  const allowed = unitId.value != null ? orgSubtreeIds(units.value, unitId.value) : null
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
