<template>
  <!-- Вкладка «Запуски»: список запусков — переоценка компетенций и оценка коллег.
       Запуск — сущность: строка списка несёт сводку, клик открывает карточку
       запуска, создание — мастером (change assessment-launch-linkage) -->
  <div class="head-row">
    <h2 style="margin:0">Запуски</h2>
    <Button icon="pi pi-plus" label="Создать запуск" data-testid="btn-new-launch"
            @click="router.push('/admin/reassessment/new')" />
  </div>
  <p class="muted small head-note">
    Клик по строке — карточка запуска: состав, прогресс по сотрудникам, действия.
  </p>
  <AppTable :value="launches" row-key="id" size="small" table-testid="launches-table"
            :loading="loading" :empty-text="emptyText" @row-click="openLaunch">
    <template #filters>
      <Select v-model="f.kind" :options="KIND_OPTIONS" option-label="label" option-value="value"
              size="small" class="filter-field" data-testid="launch-kind-filter"
              @update:model-value="reload" />
      <Select v-model="f.status" :options="STATUS_OPTIONS" option-label="label" option-value="value"
              placeholder="Статус" size="small" show-clear class="filter-field"
              data-testid="launch-status-filter" @update:model-value="reload" />
      <Select v-model="f.orgUnitId" :options="orgUnits" option-label="name" option-value="id"
              placeholder="Подразделение" size="small" show-clear class="filter-field"
              data-testid="launch-unit-filter" @update:model-value="reload" />
      <!-- «Запустил» — списком пользователей; он читается по праву ROLE_R_USERS -->
      <Select v-if="auth.can('ROLE_R_USERS')" v-model="f.createdBy" :options="authors"
              option-label="label" option-value="value" placeholder="Запустил" size="small" show-clear
              filter class="filter-field" data-testid="launch-author-filter"
              @update:model-value="reload" />
      <span class="filter-field grow">
        <i class="pi pi-search" />
        <InputText v-model="f.q" placeholder="Сотрудник (ФИО)" size="small" class="w100"
                   data-testid="launch-q" @input="debounced" />
      </span>
    </template>
    <!-- ширины подобраны под 1440: строки без переносов, «Запустил» на экране.
         Источник запуска — под типом: иначе строка даты с источником растягивает
         первую колонку и ужимает последнюю -->
    <Column header="Запуск" style="width: 150px">
      <template #body="{ data: l }">
        <b>Запуск #{{ l.id }}</b>
        <div class="muted small wf-nowrap">{{ when(l.created_at) }}</div>
      </template>
    </Column>
    <Column header="Тип" style="width: 215px">
      <template #body="{ data: l }">
        <div class="wf-nowrap">{{ LAUNCH_KIND_LABELS[l.kind] || l.kind }}</div>
        <div class="muted small wf-nowrap">
          {{ sourceLabel(l.source) }}<template v-if="l.cycle_id"> · цикл #{{ l.cycle_id }}</template>
        </div>
      </template>
    </Column>
    <Column header="Статус" style="width: 110px">
      <template #body="{ data: l }">
        <Tag :value="LAUNCH_STATUS_LABELS[l.status]" :severity="LAUNCH_STATUS_SEVERITY[l.status]"
             class="wf-nowrap" :data-testid="`launch-status-${l.id}`" />
      </template>
    </Column>
    <Column header="Сотрудников" style="width: 115px">
      <template #body="{ data: l }">{{ l.counts.employees }}</template>
    </Column>
    <Column header="Сессий заполнено" style="width: 105px">
      <template #body="{ data: l }">
        <!-- оценка коллег сессий не создаёт -->
        <span v-if="l.kind === 'competency-reassessment'"
              :data-testid="`launch-filled-${l.id}`">{{ l.counts.sessions_filled }} из {{ l.counts.sessions }}</span>
        <span v-else class="muted" :data-testid="`launch-filled-${l.id}`">—</span>
      </template>
    </Column>
    <Column header="Задания" style="width: 140px">
      <template #body="{ data: l }">
        <!-- двумя строками: открытые и выполненные — в одну колонку не влезают -->
        <span class="wf-nowrap" :data-testid="`launch-tasks-${l.id}`">
          открытых {{ l.counts.tasks_open }} ·<br>
          выполнено {{ l.counts.tasks_done }} из {{ l.counts.tasks_total }}
        </span>
      </template>
    </Column>
    <Column header="Дедлайн" style="width: 100px">
      <template #body="{ data: l }"><span class="wf-nowrap">{{ l.due_date || '—' }}</span></template>
    </Column>
    <Column header="Запустил" style="min-width: 150px">
      <template #body="{ data: l }">{{ l.created_by?.name || '—' }}</template>
    </Column>
  </AppTable>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { adminApi, reassessmentApi, staffApi, type LaunchRow } from '../api/endpoints'
import { useAuth } from '../stores/auth'
import {
  LAUNCH_KIND_LABELS, LAUNCH_SOURCE_LABELS, LAUNCH_STATUS_LABELS, LAUNCH_STATUS_SEVERITY,
} from '../domain/assessment'

const router = useRouter()
const route = useRoute()
const auth = useAuth()

/** список открывается на переоценке; оценка коллег — тем же фильтром типа */
const KIND_OPTIONS = [
  { label: LAUNCH_KIND_LABELS['competency-reassessment'], value: 'competency-reassessment' },
  { label: LAUNCH_KIND_LABELS['peer-review'], value: 'peer-review' },
]
const STATUS_OPTIONS = Object.entries(LAUNCH_STATUS_LABELS)
  .map(([value, label]) => ({ value, label }))

const launches = ref<LaunchRow[]>([])
const loading = ref(false)
/** состояние фильтров; в параметры запроса переводится в load() */
const f = ref<{ kind: string; status: string | null; orgUnitId: number | null; createdBy: number | null; q: string }>({
  kind: 'competency-reassessment', status: null, orgUnitId: null, createdBy: null, q: '',
})
const orgUnits = ref<{ id: number; name: string }[]>([])
const authors = ref<{ label: string; value: number }[]>([])

const emptyText = computed(() => `Запусков «${LAUNCH_KIND_LABELS[f.value.kind]}» с такими фильтрами нет`)

function sourceLabel(source: string): string {
  return LAUNCH_SOURCE_LABELS[source] || source
}

function when(iso: string | null): string {
  return iso
    ? new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '—'
}

/** побеждает последний запрос: поиск с дебаунсом и возврат на вкладку накладывают
 *  загрузки, ответ устаревшей не должен затирать свежую (та же гонка, что в
 *  AdminAssignmentsTab) */
let loadSeq = 0
async function load() {
  const seq = ++loadSeq
  loading.value = true
  try {
    const res = await reassessmentApi.launches({
      kind: f.value.kind || undefined, status: f.value.status || undefined,
      org_unit_id: f.value.orgUnitId || undefined, created_by: f.value.createdBy || undefined,
      q: f.value.q.trim() || undefined,
    })
    if (seq !== loadSeq) return
    launches.value = res
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

function reload() {
  void load().catch(() => undefined)
}

let debounce: ReturnType<typeof setTimeout> | undefined
function debounced() {
  clearTimeout(debounce)
  debounce = setTimeout(reload, 300)
}

function openLaunch(e: { data: LaunchRow }) {
  void router.push(`/admin/reassessment/${e.data.id}`)
}

// вкладки админки не перемонтируются, список — в KeepAlive: возврат из карточки
// или мастера и возврат на вкладку перечитывают данные, фильтры — на месте
watch(() => route.path, (path) => {
  if (path === '/admin/reassessment') reload()
})

onMounted(async () => {
  reload()
  try {
    const [units, users] = await Promise.all([
      staffApi.orgUnits(),
      auth.can('ROLE_R_USERS') ? adminApi.users() : Promise.resolve(null),
    ])
    orgUnits.value = units
    // авторы запуска — пользователи с учёткой (id null — ещё не входили, запустить не могли)
    authors.value = (users || [])
      .filter((u) => u.id !== null)
      .map((u) => ({ label: u.full_name || u.email, value: u.id as number }))
      .sort((a, b) => a.label.localeCompare(b.label, 'ru'))
  } catch { /* без справочников фильтры выбора недоступны, список работает */ }
})
</script>

<style scoped>
.head-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
.head-note { margin: 0 0 10px; }
.filter-field { min-width: 150px; }
.filter-field.grow { flex: 1; display: flex; align-items: center; gap: 6px;
  border: 1px solid #e2e8f0; border-radius: 8px; padding: 4px 8px; background: #fff; }
.w100 { width: 100%; }
.wf-nowrap { white-space: nowrap; }
.muted { color: #64748b; }
.small { font-size: 0.82rem; }
</style>
