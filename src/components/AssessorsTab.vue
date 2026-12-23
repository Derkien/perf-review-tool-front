<template>
  <!-- Перечень «Оценивающие» (change competency-wave-followups): назначения
       «сотрудник × версия схемы × тип» — кто где отвечает за оценку, что требует
       замены и где открыты сессии. Действие строки ведёт в реестр версии на нужном
       типе (строка кнопкой не является). Заголовок — как у журналов (02-TABLES) -->
  <section class="journal" data-testid="assessors-tab">
    <div class="journal-head">
      <div>
        <h2 class="journal-title">Оценивающие</h2>
        <p class="muted small journal-note">
          Назначения «сотрудник × версия схемы × тип»: кто отвечает за оценку, чьё назначение
          требует замены и где по версии открыты сессии. Реестр версии правится в «Матрицах».
        </p>
      </div>
    </div>
    <AppTable :value="items" size="small" :loading="loading" table-testid="assessors-table"
              attention="flags"
              lazy :rows="PAGE_SIZE" :paginator="total > PAGE_SIZE" :total-records="total" :total="total"
              :load-all="loadAllRows"
              :first="(page - 1) * PAGE_SIZE" scrollable empty-text="Назначений нет"
              removable-sort :sort-field="sort.field.value" :sort-order="sort.order.value"
              @page="onPage($event.page + 1)" @sort="sort.onSort">
      <template #filters>
        <Select v-model="fEmployee" :options="employeeOptions" option-label="label" option-value="value"
                placeholder="Оценивающий" show-clear filter size="small" class="f-field wide"
                data-testid="assessors-filter-employee" @change="reload" />
        <Select v-model="fMatrix" :options="matrixOptions" option-label="label" option-value="value"
                placeholder="Версия схемы" show-clear filter size="small" class="f-field wide"
                data-testid="assessors-filter-matrix" @change="reload" />
        <Select v-model="fStatus" :options="STATUS_OPTIONS" option-label="label" option-value="value"
                placeholder="Статус назначения" show-clear size="small" class="f-field wide"
                data-testid="assessors-filter-status" @change="reload" />
      </template>
      <template #quick>
        <!-- плашки статусов — те же значения фильтра статуса (одна нажатая или ни одной);
             «есть открытые сессии» — отдельное сужение по версии -->
        <FilterChips :model-value="fStatus && fStatus !== 'active' ? [fStatus] : []" :multiple="false"
                     testid="assessors-chip" aria-label="Назначения, требующие внимания"
                     :options="[{ value: 'needs_replacement', label: 'Требует замены', count: counts.needs_replacement },
                                { value: 'no_right', label: 'Без права разметки', count: counts.no_right }]"
                     @update:model-value="setStatus($event[0])" />
        <FilterChips :model-value="fOpen ? ['with-open'] : []" :multiple="false"
                     testid="assessors-chip" aria-label="Наличие открытых сессий"
                     :options="[{ value: 'with-open', label: 'Есть открытые сессии', count: counts.with_open }]"
                     @update:model-value="setOpen($event.includes('with-open'))" />
      </template>
      <template #actions>
        <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                aria-label="Обновить" v-tooltip.top="'Обновить'" data-testid="assessors-refresh" @click="load" />
      </template>
      <Column field="employee" header="Оценивающий" sortable>
        <template #body="{ data: r }">
          <div>{{ r.employee_name }}</div>
          <div class="muted small">{{ r.email }}</div>
        </template>
      </Column>
      <Column field="version" header="Версия схемы" sortable>
        <template #body="{ data: r }">
          <div>{{ r.type_code }} · v{{ r.version }}
            <Tag :value="matrixStatusLabel(r.matrix_status)" :severity="matrixStatusSeverity(r.matrix_status)"
                 class="tag-nowrap" />
          </div>
          <!-- роль учётки, которой оценивается тип, — кто годится на это место -->
          <div class="muted small">оценивает: {{ roleLabel(r.role) }}</div>
        </template>
      </Column>
      <Column field="status" header="Статус назначения" sortable>
        <template #body="{ data: r }">
          <Tag :value="statusLabel(r)" :severity="STATUS_SEVERITY[statusOf(r)]" class="tag-nowrap"
               :data-testid="`assessor-status-${r.employee_id}-${r.matrix_id}`"
               v-tooltip.top="{ value: STATUS_HINTS[statusOf(r)], class: 'tip-wide' }" />
        </template>
      </Column>
      <Column field="open_sessions" header="Открытых сессий" sortable style="width: 150px">
        <template #body="{ data: r }">
          <router-link v-if="r.open_sessions" class="ulink"
                       :to="`/admin/assessment-sessions?matrix_id=${r.matrix_id}&status=open`"
                       data-testid="assessor-open-sessions-link">
            {{ r.open_sessions }}
          </router-link>
          <span v-else class="muted">0</span>
        </template>
      </Column>
      <Column header="Действия" style="width: 60px" frozen align-frozen="right">
        <template #body="{ data: r }">
          <Button icon="pi pi-users" text rounded size="small" aria-label="Реестр версии"
                  v-tooltip.top="{ value: `Реестр ответственных\n\nТип: ${r.type_code}\nВерсия: v${r.version}`, class: 'tip-wide' }"
                  :data-testid="`assessor-registry-${r.employee_id}-${r.matrix_id}`"
                  @click="openRegistry(r)" />
        </template>
      </Column>
    </AppTable>
  </section>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import FilterChips from './FilterChips.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { adminAssessorsApi, type AssessorAssignmentRow } from '../api/endpoints'
import { fetchAll } from '../domain/fetchAll'
import { useServerSort } from '../composables/useServerSort'
import { roleLabel } from '../domain/roles'

const PAGE_SIZE = 50
type Status = AssessorAssignmentRow['status']
const STATUS_OPTIONS: { value: Status; label: string }[] = [
  { value: 'active', label: 'активно' },
  { value: 'needs_replacement', label: 'требует замены' },
  { value: 'no_right', label: 'нет права разметки' },
]
const STATUS_LABELS: Record<Status, string> = {
  active: 'активно', needs_replacement: 'требует замены', no_right: 'нет права разметки',
}
const STATUS_SEVERITY: Record<Status, 'success' | 'danger' | 'warn'> = {
  active: 'success', needs_replacement: 'danger', no_right: 'warn',
}
const STATUS_HINTS: Record<Status, string> = {
  active: 'Действующий сотрудник с правом оценки этого типа',
  needs_replacement: 'Сотрудник деактивирован — замените его в реестре версии',
  no_right: 'Роль учётной записи не позволяет оценивать этот тип\n\nЗадания ему не назначаются',
}
const MATRIX_STATUS: Record<string, { label: string; severity: 'success' | 'warn' | 'info' | 'secondary' }> = {
  active: { label: 'активная', severity: 'success' },
  ready: { label: 'готова', severity: 'info' },
  draft: { label: 'черновик', severity: 'warn' },
  deprecated: { label: 'устаревшая', severity: 'secondary' },
}
const matrixStatusLabel = (s: string) => MATRIX_STATUS[s]?.label || s
const matrixStatusSeverity = (s: string) => MATRIX_STATUS[s]?.severity || 'secondary'
/** статус назначения строки: бэк отдаёт active | needs_replacement | no_right */
const statusOf = (r: AssessorAssignmentRow): Status =>
  (['active', 'needs_replacement', 'no_right'] as Status[]).includes(r.status)
    ? r.status : 'needs_replacement'
const statusLabel = (r: AssessorAssignmentRow) => STATUS_LABELS[statusOf(r)]

const route = useRoute()
const router = useRouter()

const items = ref<AssessorAssignmentRow[]>([])
const total = ref(0)
const page = ref(1)
const loading = ref(false)
const counts = ref<{ needs_replacement: number; no_right: number; with_open: number }>({
  needs_replacement: 0, no_right: 0, with_open: 0 })
/** варианты фильтров — из ответа (по всему перечню, не по странице) */
const employeeOptions = ref<{ value: number; label: string }[]>([])
const matrixOptions = ref<{ value: number; label: string }[]>([])

const fEmployee = ref<number | null>(null)
const fMatrix = ref<number | null>(null)
const fStatus = ref<Status | null>(null)
const fOpen = ref(false)

/** сортировка — серверная (сотрудник, версия, статус, открытые сессии); третий клик снимает */
const sort = useServerSort(load)

function reload() {
  page.value = 1
  void load()
}
function onPage(p: number) {
  page.value = p
  void load()
}
function setStatus(value: string | undefined) {
  fStatus.value = (value as Status | undefined) || null
  reload()
}
function setOpen(value: boolean) {
  fOpen.value = value
  reload()
}

/** одна страница реестра текущими фильтрами — та же для таблицы и для выгрузки */
function listPage(page: number) {
  return adminAssessorsApi.registry({
    employee_id: fEmployee.value || undefined,
    matrix_id: fMatrix.value || undefined,
    status: fStatus.value || undefined,
    open_sessions: fOpen.value || undefined,
    page, page_size: PAGE_SIZE,
    ...sort.query(),
  })
}

async function load() {
  loading.value = true
  try {
    const res = await listPage(page.value)
    items.value = res.items
    total.value = res.total
    counts.value = res.counts
    employeeOptions.value = res.options.employees.map((e) => ({ value: e.employee_id, label: e.employee_name }))
    matrixOptions.value = res.options.matrices.map((m) => ({
      value: m.id, label: `${m.type_code} · v${m.version} — ${matrixStatusLabel(m.status)}` }))
  } catch {
    // raise уже показал ошибку; пустое состояние не подменяет данные прежней страницы
  } finally {
    loading.value = false
  }
}

/** «Скачать таблицу»: все назначения под фильтрами, страница за страницей */
const loadAllRows = () => fetchAll(listPage, PAGE_SIZE)

/** действие строки — реестр этой версии на нужном типе: карточка матрицы открывает
 *  диалог ответственных по ?registry=<версия>&type=<тип> и расходует параметры */
function openRegistry(r: AssessorAssignmentRow) {
  void router.push({ path: `/admin/schemas/${r.matrix_id}`,
    query: { registry: String(r.matrix_id), type: r.type_code } })
}

onMounted(() => {
  // ?employee_id=N (остаток смены роли, change access-rights-matrix): фильтр берётся
  // из адреса один раз и расходуется — адрес очищается, дальше им управляет селект
  // «Оценивающий». Адрес слушается, а не читается при монтировании: вкладка
  // монтируется заранее. shortcut: сотрудник вне вариантов селекта (деактивирован)
  // — поле пусто, но фильтр действует; апгрейдить, если ссылки окажутся частыми
  let presetLoaded = false
  watch(() => Number(route.query.employee_id), (id) => {
    if (!(id > 0) || fEmployee.value === id) return
    fEmployee.value = id
    presetLoaded = true
    void router.replace({ query: { ...route.query, employee_id: undefined } })
    reload()
  }, { immediate: true })
  if (!presetLoaded) reload()
})
// вкладки админки не перемонтируются: возврат из карточки матрицы (реестр правили
// там же) перечитывает перечень
watch(() => route.path, (p) => { if (p === '/admin/assessors') reload() })
</script>

<style scoped>
.tag-nowrap { white-space: nowrap; }
</style>
