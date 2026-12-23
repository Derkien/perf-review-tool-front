<template>
  <!-- Вкладка «Запуски»: список запусков — переоценка компетенций и оценка коллег.
       Запуск — сущность: строка списка несёт сводку, действие «Открыть» ведёт в
       карточку запуска, создание — мастером; выбранные активные запуски
       отменяются массово (change assessment-launch-linkage, tables-unified-format) -->
  <div class="head-row" style="justify-content:flex-end">
    <Button icon="pi pi-plus" label="Создать запуск" data-testid="btn-new-launch"
            @click="router.push('/admin/reassessment/new')" />
  </div>
  <AppTable :value="launches" row-key="id" size="small" table-testid="launches-table"
            :loading="loading" :empty-text="emptyText" scrollable compact attention="queue"
            :selected-keys="selectedKeys" :selectable="(row: object) => isActive(row as LaunchRow)"
            @toggle-key="toggleKey" @toggle-all="toggleAll"
            removable-sort>
    <!-- состояние рабочего списка (Т12) — первым рядом быстрых фильтров -->
    <template #quick>
      <AttentionChips :model="state" :counts="counts" testid="launches-table"
                      aria-label="Состояние запусков" @update:model="setAttention" />
    </template>
    <template #filters>
      <Select v-model="f.kind" :options="KIND_OPTIONS" option-label="label" option-value="value"
              size="small" class="f-field" data-testid="launch-kind-filter"
              @update:model-value="reload" />
      <Select v-model="f.status" :options="STATUS_OPTIONS" option-label="label" option-value="value"
              placeholder="Статус" size="small" show-clear class="f-field"
              data-testid="launch-status-filter" @update:model-value="onStatusChange" />
      <OrgUnitTreeSelect v-model="f.orgUnitId" size="small" class="f-field" testid="launch-unit-filter"
                         @update:model-value="reload" />
      <!-- «Запустил» — списком пользователей; он читается по праву ROLE_R_USERS -->
      <Select v-if="auth.can('ROLE_R_USERS')" v-model="f.createdBy" :options="authors"
              option-label="label" option-value="value" placeholder="Запустил" size="small" show-clear
              filter class="f-field" data-testid="launch-author-filter"
              @update:model-value="reload" />
      <span class="f-search">
        <i class="pi pi-search" />
        <InputText v-model="f.q" placeholder="Сотрудник (ФИО)" size="small" class="w100"
                   data-testid="launch-q" @input="debounced" />
      </span>
    </template>
    <!-- минимум ширины колонок задаёт содержимое (десять колонок, панель на 1440 —
         1134px): таблица компактная, уже — горизонтальная прокрутка. «Заполнено» —
         сессии с подтверждёнными сторонами, та же цифра, что плашка состава и сводка
         карточки. Источник запуска — под типом: иначе строка даты с источником
         растягивает первую колонку. Сортировка — по каждой колонке с данными -->
    <Column header="Запуск" style="width: 118px" sortable sort-field="id">
      <template #body="{ data: l }">
        <b class="wf-nowrap">{{ l.status === 'draft' ? `Черновик #${l.id}` : `Запуск #${l.id}` }}</b>
        <div class="muted small wf-nowrap">{{ when(l.created_at) }}</div>
      </template>
    </Column>
    <Column header="Тип" style="width: 184px" sortable sort-field="kind">
      <template #body="{ data: l }">
        <div class="wf-nowrap">{{ LAUNCH_KIND_LABELS[l.kind] || l.kind }}</div>
        <div class="muted small wf-nowrap">
          {{ sourceLabel(l.source) }}<template v-if="l.cycle_id"> · цикл #{{ l.cycle_id }}</template>
        </div>
      </template>
    </Column>
    <Column header="Статус" style="width: 96px" sortable sort-field="status">
      <template #body="{ data: l }">
        <Tag :value="LAUNCH_STATUS_LABELS[l.status]" :severity="LAUNCH_STATUS_SEVERITY[l.status]"
             class="wf-nowrap" :data-testid="`launch-status-${l.id}`" />
      </template>
    </Column>
    <Column header="Сотрудников" style="width: 136px" sortable sort-field="counts.employees">
      <template #body="{ data: l }">{{ l.counts.employees }}</template>
    </Column>
    <Column header="Заполнено" style="width: 106px" sortable sort-field="counts.sessions_filled">
      <template #body="{ data: l }">
        <!-- оценка коллег сессий не создаёт; у черновика сессий ещё нет -->
        <span v-if="l.kind === 'competency-reassessment' && l.status !== 'draft'"
              :data-testid="`launch-filled-${l.id}`">{{ l.counts.sessions_filled }} из {{ l.counts.sessions }}</span>
        <span v-else class="muted" :data-testid="`launch-filled-${l.id}`">—</span>
      </template>
    </Column>
    <Column header="Задания" style="width: 141px" sortable sort-field="counts.tasks_open">
      <template #body="{ data: l }">
        <!-- двумя строками: открытые и выполненные — в одну колонку не влезают;
             у черновика заданий ещё нет -->
        <span v-if="l.status !== 'draft'" class="wf-nowrap" :data-testid="`launch-tasks-${l.id}`">
          открытых {{ l.counts.tasks_open }}<br>
          выполнено {{ l.counts.tasks_done }} из {{ l.counts.tasks_total }}
        </span>
        <span v-else class="muted" :data-testid="`launch-tasks-${l.id}`">—</span>
      </template>
    </Column>
    <Column header="Дедлайн" style="width: 98px" sortable sort-field="due_date">
      <template #body="{ data: l }"><span class="wf-nowrap">{{ l.due_date || '—' }}</span></template>
    </Column>
    <Column header="Запустил" style="min-width: 110px" sortable sort-field="created_by.name">
      <template #body="{ data: l }">{{ l.created_by?.name || '—' }}</template>
    </Column>
    <!-- действие — иконкой с подсказкой, как в остальных таблицах админки: ширины
         колонок — под 1440, подпись на кнопке таблицу не влезает; колонка закреплена
         справа: на панели уже 1440 таблица прокручивается, действие — на экране.
         Отмена запуска — строкой (у запуска в работе) и массой: каскад по правилу
         машины состояний, тот же эндпоинт, что кнопка карточки. «Повторить запуск» —
         у завершённого и отменённого: реактивации нет, это новый черновик на сервере
         с составом прежнего (заказчик 16.12). У черновика — «Продолжить» (мастер с
         составом) и «Удалить» с подтверждением: сессий и заданий у него ещё нет -->
    <Column header="Действия" style="width: 122px" frozen align-frozen="right">
      <template #body="{ data: l }">
        <Button v-if="l.status === 'draft'" icon="pi pi-pencil" text rounded size="small"
                aria-label="Продолжить" v-tooltip.top="'Продолжить черновик'"
                :data-testid="`launch-continue-${l.id}`"
                @click="router.push(`/admin/reassessment/new?draft=${l.id}`)" />
        <Button v-if="l.status === 'draft'" icon="pi pi-trash" text rounded size="small"
                severity="danger" aria-label="Удалить черновик"
                v-tooltip.top="`Удалить черновик #${l.id}`"
                :data-testid="`launch-delete-${l.id}`" @click="deleteDraft(l)" />
        <template v-else>
          <Button icon="pi pi-eye" text rounded size="small" aria-label="Открыть"
                  v-tooltip.top="'Открыть карточку запуска'"
                  :data-testid="`launch-open-${l.id}`" @click="router.push(`/admin/reassessment/${l.id}`)" />
          <Button v-if="isActive(l)" icon="pi pi-ban" text rounded size="small" severity="danger"
                  aria-label="Отменить запуск"
                  v-tooltip.top="{ value: `Отменить запуск #${l.id}\n\nОткрытые задания отменяются\nСессии без открытых заданий переходят в «отменена»`, class: 'tip-wide' }"
                  :data-testid="`launch-cancel-${l.id}`" @click="cancelLaunches([l])" />
          <Button v-else icon="pi pi-copy" text rounded size="small" aria-label="Повторить запуск"
                  v-tooltip.top="'Повторить запуск: новый запуск с составом этого — через черновик'"
                  :data-testid="`launch-repeat-${l.id}`" @click="repeat(l)" />
        </template>
      </template>
    </Column>
  </AppTable>

  <!-- массовое действие: отмена выбранных активных запусков — каскад по правилу машины
       состояний, тем же эндпоинтом, что кнопка карточки и действие строки -->
  <MassActionBar :count="selectedKeys.size" :busy="busy" @clear="clearSelection">
    <Button icon="pi pi-ban" label="Отменить" size="small" severity="danger" text
            :loading="busy" data-testid="bulk-cancel-launches"
            v-tooltip.top="{ value: 'Отменить запуски\n\nОткрытые задания отменяются\nСессии без открытых заданий переходят в «отменена»', class: 'tip-wide' }"
            @click="cancelLaunches(selectedLaunches)" />
  </MassActionBar>

  <!-- отмена запуска — с причиной (Ф6): пресет + комментарий, сервер хранит
       в журнале запуска; «что будет» — числа открытых заданий и сотрудников -->
  <ReasonDialog v-model:visible="cancelVisible" header="Отменить запуск"
                dict-code="reassessment-cancel-reason" confirm-label="Отменить запуск"
                test-id="launch-cancel-reason-dialog" :busy="busy"
                @confirm="confirmCancelLaunch">
    <p class="muted small" style="margin:0; white-space:pre-line">{{ cancelWhat }}</p>
  </ReasonDialog>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import OrgUnitTreeSelect from './OrgUnitTreeSelect.vue'
import AttentionChips from './AttentionChips.vue'
import MassActionBar from './MassActionBar.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import ReasonDialog from './ReasonDialog.vue'
import { useToast } from 'primevue/usetoast'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { adminApi, reassessmentApi, type LaunchRow } from '../api/endpoints'
import { type AttentionState } from '../domain/attention'
import { useAuth } from '../stores/auth'
import { useAppConfirm } from '../composables/useAppConfirm'
import { plural } from '../domain/plural'
import {
  LAUNCH_KIND_LABELS, LAUNCH_SOURCE_LABELS, LAUNCH_STATUS_LABELS, LAUNCH_STATUS_SEVERITY,
} from '../domain/assessment'

const router = useRouter()
const route = useRoute()
const auth = useAuth()
const toast = useToast()
const confirmDialog = useAppConfirm()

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
const authors = ref<{ label: string; value: number }[]>([])

/** состояние рабочего списка (Т12): по умолчанию «Открытые» (черновики и в работе).
 *  Статус из закрытых держит «Все», пока фильтр стоит, — снятие возвращает «Открытые» (D5) */
const CLOSED_STATUSES = ['completed', 'cancelled']
const attention = ref<AttentionState>('open')
const counts = ref<{ open: number; closed: number }>({ open: 0, closed: 0 })
const state = computed({
  get: () => (CLOSED_STATUSES.includes(f.value.status || '') ? 'all' as const : attention.value),
  set: (v: AttentionState) => { attention.value = v },
})
function setAttention(v: AttentionState) {
  if (attention.value === v) return
  attention.value = v
  reload()
}
/** выбор статуса: закрытый держит «Все» (D5), очистка и открытый возвращают «Открытые» */
function onStatusChange() {
  if (!CLOSED_STATUSES.includes(f.value.status || '')) attention.value = 'open'
  reload()
}

const emptyText = computed(() =>
  state.value === 'open' && !loading.value && !launches.value.length
    ? 'Открытых нет — закрытые запуски под плашкой «Закрытые»'
    : `Запусков «${LAUNCH_KIND_LABELS[f.value.kind]}» с такими фильтрами нет`)

// --- выбор и массовая отмена: отметить можно только активный запуск ---
const selectedKeys = ref<Set<string>>(new Set())
const busy = ref(false)
const isActive = (l: LaunchRow) => l.status === 'active'
const selectedLaunches = computed(() =>
  launches.value.filter((l) => selectedKeys.value.has(String(l.id))))

function toggleKey(key: string) {
  const next = new Set(selectedKeys.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  selectedKeys.value = next
}
function toggleAll(checked: boolean) {
  const next = new Set(selectedKeys.value)
  for (const l of launches.value.filter(isActive)) {
    const key = String(l.id)
    if (checked) next.add(key)
    else next.delete(key)
  }
  selectedKeys.value = next
}
function clearSelection() { selectedKeys.value = new Set() }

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
      q: f.value.q.trim() || undefined, state: state.value,
    })
    if (seq !== loadSeq) return
    launches.value = res.items
    counts.value = res.counts
    selectedKeys.value = new Set(
      [...selectedKeys.value].filter((k) => res.items.some((l) => String(l.id) === k)))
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

/** «Повторить запуск»: сервер создаёт черновик с составом прежнего запуска —
 *  мастер открывается на нём (заказчик 16.12) */
async function repeat(l: LaunchRow) {
  try {
    const draft = await reassessmentApi.repeatLaunch(l.id)
    await router.push(`/admin/reassessment/new?draft=${draft.id}`)
  } catch { /* raise уже показал ошибку */ }
}

/** «Удалить черновик»: сессий и заданий у черновика нет — пропадают только
 *  настройки состава; подтверждение называет номер и необратимость */
async function deleteDraft(l: LaunchRow) {
  const ok = await confirmDialog.ask({
    header: `Удалить черновик #${l.id}?`,
    message: `Что: черновик запуска «${LAUNCH_KIND_LABELS[l.kind] || l.kind}» — `
      + `сотрудников в составе: ${l.counts.employees}`
      + '\nСессий и заданий у черновика ещё нет — удаляются только настройки состава.'
      + '\nНастройки нельзя будет восстановить.',
    okLabel: 'Удалить черновик', danger: true,
  })
  if (ok === null) return
  busy.value = true
  try {
    await reassessmentApi.deleteDraft(l.id)
    toast.add({ severity: 'success', summary: `Черновик #${l.id} удалён`, life: 4000 })
  } catch { /* raise уже показал ошибку */ } finally {
    busy.value = false
    await load()
  }
}

/** отмена запусков — с причиной (Ф6): одно окно на одиночную и массовую отмену;
 *  каскад по правилу машины состояний: открытые задания отменяются, сессии без
 *  открытых заданий переходят в «отменена», выполненное сохраняется */
const cancelVisible = ref(false)
const cancelRows = ref<LaunchRow[]>([])
const cancelWhat = computed(() => {
  const rows = cancelRows.value
  const tasksOpen = rows.reduce((s, r) => s + r.counts.tasks_open, 0)
  const employees = rows.reduce((s, r) => s + r.counts.employees, 0)
  return `Что: ${rows.length === 1 ? `запуск #${rows[0]?.id}` : `запуски #${rows.map((r) => r.id).join(', #')}`}`
    + `\nСколько: ${tasksOpen} ${plural(tasksOpen, 'открытое задание', 'открытых задания', 'открытых заданий')}, сотрудников в запусках — ${employees}`
    + '\nВыполненные задания и оценки сохранятся. Вернуть запуски в работу нельзя.'
})

function cancelLaunches(rows: LaunchRow[]) {
  if (!rows.length) return
  cancelRows.value = rows
  cancelVisible.value = true
}

async function confirmCancelLaunch({ reason, comment }: { reason: string; comment: string }) {
  const rows = cancelRows.value
  busy.value = true
  let done = 0
  let cancelled = 0
  try {
    for (const l of rows) {
      cancelled += (await reassessmentApi.cancelLaunch(l.id, reason, comment)).cancelled
      done += 1
    }
  } catch { /* raise уже показал ошибку; список ниже перечитывается — часть запусков могла отмениться */ }
  finally {
    busy.value = false
    cancelVisible.value = false
    clearSelection()
    await load()
  }
  if (done) {
    toast.add({ severity: 'success', life: 4000,
                summary: `Запусков отменено: ${done} из ${rows.length} · заданий отменено: ${cancelled}` })
  }
}

// вкладки админки не перемонтируются, список — в KeepAlive: возврат из карточки
// или мастера и возврат на вкладку перечитывают данные, фильтры — на месте
watch(() => route.path, (path) => {
  if (path === '/admin/reassessment') reload()
})

onMounted(async () => {
  reload()
  try {
    const users = auth.can('ROLE_R_USERS') ? await adminApi.users() : null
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
.wf-nowrap { white-space: nowrap; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>
