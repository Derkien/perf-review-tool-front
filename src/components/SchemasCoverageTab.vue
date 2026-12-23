<template>
  <div data-testid="schemas-coverage">
    <div class="toolbar">
      <div>
        <p class="muted small" style="margin:0">
          Полная картина: у какой роли какая схема (активная версия, черновик, нет схемы,
          исключена из квалификации). Выбери строки и выгрузи файл разметки — пары без
          схемы уйдут заготовками с проставленными ролью и типом, существующие — своими
          версиями; дозаполни и загрузи штатным импортом.
        </p>
      </div>
    </div>

    <!-- единый фреймворк таблиц: фильтры очищаются точкой в селекте (= «все»)
         и кнопкой полного сброса; число активных фильтров видно -->

    <!-- единый фреймворк таблиц: масс-действия — MassActionBar (попап внизу) -->
    <MassActionBar :count="selected.size" @clear="clearSelection">
      <span v-if="hiddenSelected > 0" class="mass-note">в т.ч. скрыто фильтром: {{ hiddenSelected }}</span>
      <Button icon="pi pi-download" label="Выгрузить" size="small"
              text data-testid="coverage-export-btn" @click="exportSelected" />
      <Button v-if="canExclude" icon="pi pi-ban" label="Исключить"
              size="small" severity="danger" text data-testid="coverage-exclude-btn"
              @click="excludeSelected" />
      <Button v-if="canInclude" icon="pi pi-undo" label="Вернуть"
              size="small" severity="secondary" text data-testid="coverage-include-btn"
              @click="includeSelected" />
    </MassActionBar>

    <!-- системный компонент таблиц: авто-пагинация (>20), выбор по ключам
         (переживает фильтр/страницу — AppTable), счётчик строк -->
    <AppTable attention-exempt="агрегат: покрытие схем по ролям — сводка состояний пар, разбор идёт выгрузкой файла разметки"
              :value="filtered" row-key="key" :selected-keys="selectedKeys"
              data-testid="coverage-table" style="max-width: 1080px"
              table-testid="coverage" size="small"
              @toggle-key="toggleKey" @toggle-all="toggleAllVisible">
      <template #filters>
        <Select v-model="statusFilter" :options="statusOptions" option-label="label"
                option-value="value" placeholder="все статусы" show-clear size="small"
                class="f-field" data-testid="coverage-status-filter" />
        <MultiSelect v-model="typeFilter" :options="typeOptions" placeholder="все типы"
                     show-clear :max-selected-labels="2" size="small"
                     data-testid="coverage-type-filter" class="f-field" />
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="search" size="small" placeholder="поиск по роли"
                     class="w100" data-testid="coverage-search" />
        </span>
        <Button v-if="hasFilters" label="Сбросить фильтры" icon="pi pi-filter-slash"
                size="small" text severity="secondary" data-testid="coverage-reset-filters"
                @click="statusFilter = null; typeFilter = []; search = ''" />
      </template>
      <Column header="Тип" sortable sort-field="type_code">
        <template #body="{ data: r }">
          <Tag :value="r.type_code"
               :severity="r.type_code === 'hard' ? 'warn' : r.type_code === 'soft' ? 'info' : 'secondary'" />
        </template>
      </Column>
      <Column field="specialty" header="Роль" sortable />
      <Column header="Статус" sortable sort-field="status">
        <template #body="{ data: r }">
          <Tag :value="statusLabel(r.status)" :severity="statusSeverity(r.status)"
               :data-testid="`coverage-status-${r.type_code}-${r.specialty}`" />
        </template>
      </Column>
      <Column header="Активная" sortable sort-field="active_version">
        <template #body="{ data: r }">
          <template v-if="r.active_version">v{{ r.active_version }}</template>
          <span v-else class="muted small">—</span>
        </template>
      </Column>
      <Column field="versions_count" header="Версий" sortable />
      <Column header="Пунктов" sortable sort-field="items_count">
        <template #body="{ data: r }">{{ r.items_count || '—' }}</template>
      </Column>
      <Column header="Обновлена" sortable sort-field="updated_at">
        <template #body="{ data: r }">{{ formatDate(r.updated_at) }}</template>
      </Column>
      <Column header="Действия">
        <template #body="{ data: r }">
          <!-- иконки-действия с тултипами: pi-download/pi-ban/pi-undo (PrimeIcons) -->
          <Button icon="pi pi-download" text rounded size="small" aria-label="Выгрузить для разметки"
                  v-tooltip.top="'Выгрузить файл разметки пары'"
                  :data-testid="`coverage-row-export-${r.key}`" @click="exportOne(r.key)" />
          <Button v-if="!r.excluded" icon="pi pi-ban" text rounded size="small" severity="danger"
                  aria-label="Исключить из квалификации"
                  v-tooltip.top="{ value: 'Исключить из квалификации\n\nЗадания разметки не потребуют', class: 'tip-wide' }"
                  :data-testid="`coverage-row-exclude-${r.key}`" @click="excludeOne(r)" />
          <Button v-if="r.excluded" icon="pi pi-undo" text rounded size="small" severity="secondary"
                  aria-label="Вернуть в квалификацию"
                  v-tooltip.top="'Вернуть в квалификацию'"
                  :data-testid="`coverage-row-include-${r.key}`" @click="includeOne(r)" />
        </template>
      </Column>
    </AppTable>

    <!-- исключение пар из квалификации — с причиной (Ф6): пресет обязателен,
         причина хранится в настройках рядом с исключённой парой -->
    <ReasonDialog v-model:visible="excludeVisible" header="Исключить из квалификации"
                  dict-code="coverage-exclude-reason" confirm-label="Исключить"
                  test-id="coverage-exclude-reason-dialog" :busy="busyExclude"
                  @confirm="confirmExclude">
      <p class="muted small" style="margin:0; white-space:pre-line">{{ excludeWhat }}</p>
    </ReasonDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import AppTable from './AppTable.vue'
import ReasonDialog from './ReasonDialog.vue'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import MultiSelect from 'primevue/multiselect'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { competenciesApi, trackAction } from '../api/endpoints'
import type { SchemasCoverageRow } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useToast } from 'primevue/usetoast'
import MassActionBar from './MassActionBar.vue'

const toast = useToast()
const confirmDialog = useAppConfirm()

const rows = ref<SchemasCoverageRow[]>([])
const statusFilter = ref<string | null>(null)
const typeFilter = ref<string[]>([])
const search = ref('')
const route = useRoute()
const router = useRouter()
/** вход с шага 2 пути настройки (?missing=1): панель открывается на ролях без
 *  схемы; параметр расходуется — дальше фильтром управляет его поле. Вкладки
 *  админки не перемонтируются, поэтому слушаем адрес */
watch(() => route.query.missing, (wanted) => {
  if (!wanted) return
  statusFilter.value = 'missing'
  void router.replace({ query: { ...route.query, missing: undefined } })
}, { immediate: true })
/** Выбор живёт по ключам пар: переживает смену фильтра/страницы (PrimeVue
 *  DataTable выкидывает из v-model строки вне текущего :value — инцидент 17.11:
 *  выбор тихо терялся, выгрузка уходила усечённой). */
const selectedKeys = ref<Set<string>>(new Set())

const withKeys = computed(() =>
  rows.value.map((r) => ({ ...r, key: `${r.type_code}:${r.specialty}` })))
const statusOptions = [
  { label: 'активна', value: 'active' },
  { label: 'черновик', value: 'draft' },
  { label: 'нет схемы', value: 'missing' },
  { label: 'исключена', value: 'excluded' },
]
const typeOptions = computed(() => [...new Set(rows.value.map((r) => r.type_code))])

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return withKeys.value.filter((r) =>
    (!statusFilter.value || r.status === statusFilter.value)
    && (!typeFilter.value.length || typeFilter.value.includes(r.type_code))
    && (!q || r.specialty.toLowerCase().includes(q)))
})
const selected = computed(() => selectedKeys.value)
const selectedPairs = computed(() => [...selectedKeys.value])
const selectedRows = computed(() =>
  withKeys.value.filter((r) => selectedKeys.value.has(r.key)))
const visibleChecked = computed(() =>
  filtered.value.filter((r) => selectedKeys.value.has(r.key)))
const hiddenSelected = computed(() =>
  selectedRows.value.length - visibleChecked.value.length)
const canExclude = computed(() => selectedRows.value.some((r) => !r.excluded))
const canInclude = computed(() => selectedRows.value.some((r) => r.excluded))

const allVisibleChecked = computed(() =>
  filtered.value.length > 0 && filtered.value.every((r) => selectedKeys.value.has(r.key)))
function toggleKey(key: string) {
  const next = new Set(selectedKeys.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  selectedKeys.value = next
}
function toggleAllVisible(checked: boolean) {
  const next = new Set(selectedKeys.value)
  for (const r of filtered.value) {
    if (checked) next.add(r.key)
    else next.delete(r.key)
  }
  selectedKeys.value = next
}
function selectKey(key: string) { toggleKey(key) }
function clearSelection() {
  selectedKeys.value = new Set()
}
const hasFilters = computed(() =>
  statusFilter.value !== null || typeFilter.value.length > 0 || search.value.trim() !== '')

function statusLabel(s: string): string {
  return ({ active: 'активна', draft: 'черновик', missing: 'нет схемы',
            excluded: 'исключена' } as const)[s] || s
}
function statusSeverity(s: string): 'success' | 'warn' | 'secondary' | 'danger' {
  return ({ active: 'success', draft: 'warn', missing: 'secondary',
            excluded: 'danger' } as const)[s] || 'secondary'
}
function formatDate(iso: string | null): string {
  return iso ? iso.slice(0, 10) : '—'
}

async function load() {
  rows.value = await competenciesApi.schemasCoverage()
}

onMounted(load)

async function exportSelected() {
  const blob = await competenciesApi.coverageExport(selectedPairs.value)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'schemas-coverage.xlsx'
  a.click()
  URL.revokeObjectURL(url)
  trackAction('admin.schemas-coverage', { action: 'export', pairs: selectedPairs.value.length })
}

/** Подтверждение с объектом действия: пары до 5 имён, дальше счётчик. */
async function confirmPairs(header: string, actionLabel: string): Promise<boolean> {
  const names = selectedRows.value.map((r) => `${r.type_code}: ${r.specialty}`)
  const list = names.slice(0, 5).join(', ') + (names.length > 5 ? ` … (всего ${names.length})` : '')
  const ok = await confirmDialog.ask({
    header,
    message: `${actionLabel}: ${list}. ${header.includes('Исключить')
      ? 'Пары перестанут требоваться в заданиях разметки; схемы и история сохранятся.'
      : 'Пары снова будут требоваться в заданиях разметки.'}`,
    okLabel: header.includes('Исключить') ? 'Исключить' : 'Вернуть',
    danger: header.includes('Исключить'),
  })
  return ok !== null
}

/** исключение — с причиной (Ф6): одно окно на одиночную и массовую; возврат —
 *  обычный confirm (восстановление, причина не нужна) */
const excludeVisible = ref(false)
const busyExclude = ref(false)
const excludePairs = ref<string[]>([])
const excludeWhat = computed(() => {
  const rows = selectedRows.value.filter((r) => excludePairs.value.includes(r.key))
  const list = rows.slice(0, 5).map((r) => `${r.type_code}: ${r.specialty}`).join(', ')
  return `Кого: ${list}${rows.length > 5 ? ` … (всего ${rows.length})` : ''}.`
    + ' Пары перестанут требоваться в заданиях разметки; схемы и история сохранятся.'
})

function excludeOne(r: SchemasCoverageRow & { key: string }) {
  excludePairs.value = [r.key]
  excludeVisible.value = true
}

async function confirmExclude({ reason, comment }: { reason: string; comment: string }) {
  busyExclude.value = true
  try {
    await competenciesApi.coverageExclude(excludePairs.value, reason, comment)
    excludeVisible.value = false
    toast.add({ severity: 'success', summary: 'Исключено из квалификации', life: 4000 })
    if (excludePairs.value.length > 1) clearSelection()
    await load()
  } finally { busyExclude.value = false }
}
async function includeOne(r: SchemasCoverageRow & { key: string }) {
  const ok = await confirmDialog.ask({
    header: 'Вернуть в квалификацию?',
    message: `Кого: ${r.type_code}: ${r.specialty}. Пара снова будет требоваться `
      + 'в заданиях разметки.',
    okLabel: 'Вернуть',
  })
  if (ok === null) return
  await competenciesApi.coverageInclude([r.key])
  toast.add({ severity: 'success', summary: 'Возвращено в квалификацию', life: 4000 })
  await load()
}
async function exportOne(key: string) {
  const blob = await competenciesApi.coverageExport([key])
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'schemas-coverage.xlsx'
  a.click()
  URL.revokeObjectURL(url)
  trackAction('admin.schemas-coverage', { action: 'export', pairs: 1 })
}

async function excludeSelected() {
  const rows = selectedRows.value.filter((r) => !r.excluded)
  if (!rows.length) return
  excludePairs.value = rows.map((r) => r.key)
  excludeVisible.value = true
}

async function includeSelected() {
  if (!(await confirmPairs('Вернуть в квалификацию?', 'Кого'))) return
  await competenciesApi.coverageInclude(
    selectedRows.value.filter((r) => r.excluded).map((r) => r.key))
  toast.add({ severity: 'success', summary: 'Возвращено в квалификацию', life: 4000 })
  clearSelection()
  await load()
}
</script>

<style scoped>
.toolbar { margin-bottom: 10px; }
.muted { color: var(--t-text-subtle); }
.mass-note { font-size: 0.8rem; opacity: 0.85; margin-right: 4px; }
.small { font-size: 0.82rem; }
</style>
