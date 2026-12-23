<template>
  <AssignmentGuide v-if="!embedded" />
  <div v-if="embedded" class="head-row">
    <h2 style="margin:0">Задания запуска</h2>
  </div>

  <!-- scrollable: на 1280 таблица шире панели — прокрутка внутри контейнера, как у реестров
       запусков и сессий; прежде её давал инлайн overflow контейнера PrimeVue, снятый
       ради плавающей шапки таблиц без прокрутки (AppTable) -->
  <AppTable :value="items" size="small" stripedRows row-key="id" table-testid="assignments"
             scrollable attention="queue" :empty-text="emptyText"
             :selected-keys="selectedKeys" :loading="loading"
             @toggle-key="toggleKey" @toggle-all="toggleAll"
             lazy :rows="pageSize" :paginator="total > pageSize" :total-records="total" :total="total"
             :load-all="loadAllRows"
             :first="(page - 1) * pageSize"
             @page="onPage($event.page + 1)" data-testid="assignments-table"
             removable-sort :sort-field="sort.field.value" :sort-order="sort.order.value"
             @sort="sort.onSort">
    <!-- фильтры — по колонкам таблицы (тип, статус, исполнитель, объект, запуск);
         в карточке запуска запуск задан карточкой — поля выбора запуска нет -->
    <template #filters>
      <Select v-model="kind" :options="KIND_OPTIONS" option-label="label" option-value="value"
              placeholder="Тип" size="small" show-clear class="f-field" data-testid="filter-kind"
              @change="reload" />
      <Select v-model="status" :options="STATUS_OPTIONS" option-label="label" option-value="value"
              placeholder="Статус" size="small" show-clear class="f-field" data-testid="filter-status"
              @change="onStatusChange" />
      <Select v-model="assigneeId" :options="employeeOptions" option-label="label" option-value="value"
              filter show-clear size="small" class="f-field" data-testid="filter-assignee"
              :placeholder="peer ? 'Кто оценивает' : 'Исполнитель'" @change="reload" />
      <Select v-model="subjectId" :options="employeeOptions" option-label="label" option-value="value"
              filter show-clear size="small" class="f-field" data-testid="filter-subject"
              :placeholder="peer ? 'Кого оценивают' : 'Объект'" @change="reload" />
      <!-- подразделение объекта — дерево, узел со всеми вложенными -->
      <OrgUnitTreeSelect v-model="orgUnitId" size="small" class="f-field" testid="filter-org-unit"
                         placeholder="Подразделение объекта" @update:model-value="reload" />
      <Select v-if="!embedded" v-model="launchId" :options="launchOptions" option-label="label"
              option-value="value" filter show-clear size="small" class="f-field"
              placeholder="Запуск" data-testid="filter-launch" @change="reload" />
      <!-- цикл — фильтр, пришедший ссылкой-числом гайда стадии (?cycle_id=N): поле
           предвыбирается из адреса, снимается очисткой (Т5) -->
      <Select v-if="!embedded" v-model="cycleId" :options="cycleOptions" option-label="label"
              option-value="value" filter show-clear size="small" class="f-field"
              placeholder="Цикл" data-testid="filter-cycle" @change="onCycleChange" />
      <span class="f-search">
        <i class="pi pi-search" />
        <InputText v-model="q" placeholder="Поиск: исполнитель, объект" size="small" class="w100"
                   data-testid="filter-q" @input="debounced" />
      </span>
      <!-- реестр открыт на строке одного задания (ссылка из заданий сессии,
           ?assignment_id=N): фильтр виден и снимается на месте -->
      <span v-if="assignmentId" class="value-chip" data-testid="filter-assignment-chip">
        задание #{{ assignmentId }}
        <i class="pi pi-times" aria-label="Показать все задания" role="button"
           data-testid="filter-assignment-clear" @click="clearAssignment" />
      </span>
      <!-- задания сессий (?session_ids=1,2 — ссылка-«изучить» из диалога
           аннулирования): фильтр виден и снимается на месте -->
      <span v-if="sessionIds.length" class="value-chip" data-testid="filter-sessions-chip">
        {{ sessionIds.length === 1 ? 'сессия' : 'сессии' }} #{{ sessionIds.join(', #') }}
        <i class="pi pi-times" aria-label="Показать все задания" role="button"
           data-testid="filter-sessions-clear" @click="clearSessions" />
      </span>
      <!-- исполнитель (?assignee_id=N — остаток смены роли, change access-rights-matrix):
           значение попадает в селекты «Тип»/«Исполнитель» выше -->
    </template>
    <!-- состояние рабочего списка (Т12) — первым рядом быстрых фильтров, перед «Просрочено»:
         по умолчанию «Открытые» — закрытое спрятано за плашкой с числом -->
    <template #quick>
      <AttentionChips :model="state" :counts="counts" testid="assignments"
                      aria-label="Состояние заданий" @update:model="setAttention" />
      <FilterChips :model-value="overdueOnly ? ['overdue'] : []" testid="filter"
                   aria-label="Быстрые фильтры заданий"
                   :options="[{ value: 'overdue', label: 'Просрочено', count: counts.overdue }]"
                   @update:model-value="setOverdue($event.includes('overdue'))" />
    </template>
    <!-- «Обновить» — в прибитом блоке фильтров (слот #actions): на виду при любой прокрутке -->
    <template #actions>
      <Button icon="pi pi-refresh" text rounded size="small" aria-label="Обновить"
              v-tooltip.top="'Перезагрузить реестр'" @click="load" />
    </template>
    <!-- сортировка — серверная по каждой колонке (кроме составной «Действия») -->
    <Column header="Тип" sortable sort-field="kind">
      <template #body="{ data: a }">{{ a.kind_title }}</template>
    </Column>
    <Column :header="peer ? 'Кто оценивает' : 'Исполнитель'" sortable sort-field="assignee">
      <template #body="{ data: a }">
        {{ a.assignee?.name || `#${a.assignee?.id}` }}
        <!-- роль оценивающего в запуске оценки коллег -->
        <div v-if="peer && assessorRole(a)" class="muted small" data-testid="assignment-role">
          {{ assessorRole(a) }}
        </div>
      </template>
    </Column>
    <Column :header="peer ? 'Кого оценивают' : 'Объект'" sortable sort-field="subject">
      <template #body="{ data: a }">
        <!-- оцениваемый — на сессии задания, а не на обзоре профиля
             (change assessment-deep-links-scope) -->
        <span v-if="a.subject?.id" class="ulink" role="link" data-testid="subject-link"
              @click="router.push(a.session_id
                ? `/staff/${a.subject.id}?session=${a.session_id}` : `/staff/${a.subject.id}`)"
        >{{ a.subject.name }}</span>
        <span v-else class="muted">—</span>
      </template>
    </Column>
    <Column header="Статус" style="min-width: 250px" sortable sort-field="status">
      <template #body="{ data: a }">
        <Tag :value="STATUS_LABEL[a.status] || a.status"
             :severity="a.status === 'done' ? 'success' : a.status === 'cancelled' ? 'secondary' : 'info'" />
        <!-- чего ждёт открытое задание и почему — причина бэкенда -->
        <div v-if="a.blocked_reason" class="muted small" data-testid="assignment-waiting">
          ждёт: {{ a.blocked_reason }}
        </div>
      </template>
    </Column>
    <Column header="Срок" sortable sort-field="due_date">
      <template #body="{ data: a }">
        <span class="wf-nowrap">{{ a.due_date || '—' }}</span>
        <Tag v-if="a.overdue" value="просрочено" severity="danger" style="margin-left: 6px" />
      </template>
    </Column>
    <Column v-if="!embedded" header="Запуск" sortable sort-field="launch">
      <template #body="{ data: a }">
        <router-link v-if="a.launch_id" :to="`/admin/reassessment/${a.launch_id}`" class="ulink"
                     :data-testid="`assignment-launch-${a.id}`">#{{ a.launch_id }}</router-link>
        <span v-else class="muted">—</span>
      </template>
    </Column>
    <Column header="Обновлено" sortable sort-field="updated">
      <template #body="{ data: a }">
        <span class="wf-nowrap">
          {{ a.done_at || a.created_at ? new Date(a.done_at || a.created_at!).toLocaleString('ru') : '' }}
        </span>
      </template>
    </Column>
    <Column header="Действия" style="width: 200px">
      <template #body="{ data: a }">
        <AssignmentRowActions :assignment="a" @cancel="cancelOne(a)" @remind="remindOne(a)"
                              @force-close="(m) => forceClose(a, m)" />
        <!-- переходы задания — окном переходов, реестр не уводит (D20); за правом ROLE_R_AUDIT.
             Действие строки — значком (заказчик 20.12); подпись — именем окна (Н12) -->
        <Button v-if="auth.can('ROLE_R_AUDIT')" icon="pi pi-share-alt" text rounded size="small"
                severity="secondary" aria-label="Переходы" v-tooltip.top="'Переходы задания: кто, когда и почему менял состояние'"
                :data-testid="`assignment-transitions-link-${a.id}`"
                @click="openTransitions({ entityType: 'assignment', entityId: a.id })" />
      </template>
    </Column>
  </AppTable>

  <!-- масс-действия — единый MassActionBar (тёмная панель внизу); применимы только
       открытые из выбранных (lazy-страница: ключи вне страницы неактуальны) -->
  <MassActionBar :count="selectedKeys.size" :busy="busy" @clear="clearSelection">
    <span v-if="applicable.length !== selectedKeys.size" class="mass-note">
      применимы: {{ applicable.length }}
    </span>
    <Button icon="pi pi-bell" label="Напомнить" size="small" severity="info" text
            :disabled="!applicable.length" :loading="busy"
            v-tooltip.top="'Отправить напоминание выбранным'" data-testid="bulk-remind"
            @click="bulk('remind')" />
    <Button icon="pi pi-ban" label="Отменить" size="small" severity="danger" text
            :disabled="!applicable.length" :loading="busy"
            v-tooltip.top="'Отменить выбранные открытые задания'" data-testid="bulk-cancel"
            @click="bulk('cancel')" />
  </MassActionBar>

  <!-- отмена задания (одиночная и массовая) — с причиной (Ф6): пресет из
       справочника обязателен; «что будет» — кого затронет -->
  <ReasonDialog v-model:visible="cancelVisible" header="Отменить задание"
                dict-code="assignment-cancel-reason" confirm-label="Отменить задание"
                test-id="assignment-cancel-reason-dialog" :busy="busy"
                @confirm="confirmCancel">
    <p class="muted small" style="margin:0; white-space:pre-line">{{ cancelWhat }}</p>
  </ReasonDialog>

  <!-- принудительное закрытие разметки — с причиной (Ф6): непокрытые пункты
       получают нормы грейда; причина — в end_comment сессии и журнале -->
  <ReasonDialog v-model:visible="forceVisible" header="Закрыть разметку принудительно"
                dict-code="markup-force-close-reason" confirm-label="Закрыть принудительно"
                test-id="force-close-reason-dialog" :busy="busyForce"
                @confirm="confirmForceClose">
    <p class="muted small" style="margin:0; white-space:pre-line">{{ forceWhat }}</p>
  </ReasonDialog>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import OrgUnitTreeSelect from './OrgUnitTreeSelect.vue'
import AttentionChips from './AttentionChips.vue'
import FilterChips from './FilterChips.vue'
import ReasonDialog from './ReasonDialog.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { useToast } from 'primevue/usetoast'
import AssignmentGuide from './AssignmentGuide.vue'
import MassActionBar from './MassActionBar.vue'
import AssignmentRowActions from './AssignmentRowActions.vue'
import { adminAssignmentsApi, reassessmentApi, reviewsApi, staffApi, type AssignmentDto,
  type AssignmentProgressMatrix, type LaunchRow } from '../api/endpoints'
import { type AttentionState } from '../domain/attention'
import { fetchAll } from '../domain/fetchAll'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useEntityTransitions } from '../composables/useEntityTransitions'
import { staffDetails } from '../domain/confirmDetails'
import { useServerSort } from '../composables/useServerSort'
import { LAUNCH_KIND_LABELS } from '../domain/assessment'
import { useAuth } from '../stores/auth'

/** В карточке запуска таблица встроена составом запуска оценки коллег: запуск
 *  задаёт карточка, заголовки называют «кто кого оценивает» (change assessment-launch-linkage) */
const props = defineProps<{ embedded?: boolean; launchId?: number; peer?: boolean }>()

const router = useRouter()
const route = useRoute()
const toast = useToast()
const confirmDialog = useAppConfirm()
const auth = useAuth()
const { open: openTransitions } = useEntityTransitions()

const KIND_OPTIONS = [
  { label: 'Самооценка компетенций', value: 'competency-self' },
  { label: 'Оценка подчинённых', value: 'competency-manager' },
  { label: 'Селф-ревью', value: 'self-review' },
  { label: 'Оценка коллеги', value: 'peer-review' },
]
const STATUS_OPTIONS = [
  { label: 'открыто (ждёт)', value: 'pending' },
  { label: 'открыто (уведомлено)', value: 'notified' },
  { label: 'выполнено', value: 'done' },
  { label: 'отменено', value: 'cancelled' },
]
const STATUS_LABEL: Record<string, string> = {
  pending: 'ждёт', notified: 'уведомлено', done: 'выполнено', cancelled: 'отменено',
}

const kind = ref<string | null>(null)
const status = ref<string | null>(null)
const assigneeId = ref<number | null>(null)
const subjectId = ref<number | null>(null)
const orgUnitId = ref<number | null>(null)
const q = ref('')
const launchId = ref<number | null>(null)
/** цикл заданий — ссылкой-числом гайда стадии карточки цикла (?cycle_id=N) */
const cycleId = ref<number | null>(null)
const overdueOnly = ref(false)
/** строка одного задания — реестр открывается на ней ссылкой из заданий сессии */
const assignmentId = ref<number | null>(null)
/** задания сессий — ссылкой из диалога аннулирования (?session_ids=1,2) */
const sessionIds = ref<number[]>([])
/** числа плашек: «Просрочено» и состояния (Т9) — сервер считает под остальными фильтрами */
const counts = ref<{ overdue: number; open: number; closed: number }>({
  overdue: 0, open: 0, closed: 0,
})

/** состояние рабочего списка (Т12): по умолчанию «Открытые». Явный выбор открывает
 *  всё (D5): адрес на строку задания и статус из закрытых держат «Все», пока
 *  держатся, — снятие возвращает «Открытые» */
const CLOSED_STATUSES = ['done', 'cancelled']
const attention = ref<AttentionState>('open')
const state = computed({
  get: () => (stateForced.value ? 'all' as const : attention.value),
  set: (v: AttentionState) => { attention.value = v },
})
const stateForced = computed(() =>
  !!assignmentId.value || CLOSED_STATUSES.includes(status.value || ''))
function setAttention(v: AttentionState) {
  if (attention.value === v) return
  attention.value = v
  reload()
}
/** пустое состояние говорит, где закрытое (К5) */
const emptyText = computed(() =>
  state.value === 'open' && !loading.value && !total.value
    ? 'Открытых нет — закрытые задания под плашкой «Закрытые»'
    : undefined)

/** справочники фильтров: сотрудники (исполнитель и объект), запуски */
const employeeOptions = ref<{ label: string; value: number }[]>([])
const launchOptions = ref<{ label: string; value: number }[]>([])
const cycleOptions = ref<{ label: string; value: number }[]>([])

/** роль оценивающего в задании оценки коллег (context.assessor_role) */
function assessorRole(a: AssignmentDto): string | null {
  const role = a.context?.assessor_role
  return ({ 'line-manager': 'линейный руководитель',
            'functional-manager': 'функциональный руководитель' } as Record<string, string>)[String(role)] || null
}
const items = ref<AssignmentDto[]>([])
/** Выбор по ключам (AppTable); lazy-режим: после загрузки страницы оставляем
 *  только ключи актуальной страницы (семантика прежнего v-model). */
const selectedKeys = ref<Set<string>>(new Set())

function toggleKey(key: string) {
  const next = new Set(selectedKeys.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  selectedKeys.value = next
}
function toggleAll(checked: boolean) {
  const next = new Set(selectedKeys.value)
  for (const a of items.value) {
    const key = String(a.id)
    if (checked) next.add(key)
    else next.delete(key)
  }
  selectedKeys.value = next
}
function clearSelection() { selectedKeys.value = new Set() }
const total = ref(0)
const page = ref(1)
const pageSize = 50
const loading = ref(false)
const busy = ref(false)

const isOpen = (a: AssignmentDto) => ['pending', 'notified'].includes(a.status)
/** сообщение об отмене называет и отменённые сессии — иначе блок сессии в карточке
 *  исчез бы без объяснения */
const sessionsNote = (ids: number[] | undefined) => !ids?.length ? ''
  : ` · ${ids.length === 1 ? 'сессия отменена' : 'сессий отменено'}: #${ids.join(', #')}`
const applicable = computed(() =>
  items.value.filter((a) => isOpen(a) && selectedKeys.value.has(String(a.id))))

let debounce: ReturnType<typeof setTimeout> | undefined
function debounced() {
  clearTimeout(debounce)
  debounce = setTimeout(reload, 300)
}

function reload() {
  page.value = 1
  load()
}

/** выбор статуса: закрытый статус держит состояние «Все» (D5), очистка и выбор
 *  открытого возвращают «Открытые» */
function onStatusChange() {
  if (!CLOSED_STATUSES.includes(status.value || '')) attention.value = 'open'
  reload()
}

/** сортировка — серверная по колонкам; порядок по умолчанию — внимания (Т12):
 *  открытые раньше закрытых, справа налево по машине, самая ранняя работа первой */
const sort = useServerSort(reload)

function setOverdue(on: boolean) {
  overdueOnly.value = on
  reload()
}

/** снять фильтр по заданию — параметр убирается из адреса (адрес остаётся честным),
 *  состояние возвращается к «Открытым» (D5); реестр перечитывает слежение за адресом */
function clearAssignment() {
  attention.value = 'open'
  void router.replace({ query: { ...route.query, assignment_id: undefined } })
}

/** снять фильтр по сессиям — тем же правилом, что и фильтр по заданию */
function clearSessions() {
  void router.replace({ query: { ...route.query, session_ids: undefined } })
}

/** цикл выбран или снят в поле: фильтр живёт в адресе (Т5) — адрес и поле не расходятся;
 *  слежение за адресом видит то же значение и не перечитывает — перечитка здесь */
function onCycleChange() {
  void router.replace({ query: { ...route.query, cycle_id: cycleId.value || undefined } })
  reload()
}

/** «1,2,3» из адреса → [1, 2, 3]; пустой и некорректный параметр — без фильтра */
function parseSessionIds(raw: unknown): number[] {
  return typeof raw === 'string'
    ? raw.split(',').map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0)
    : []
}

/** побеждает последний запрос: при смене фильтров и приходе по ссылке загрузки
 *  накладываются, ответ устаревшей не должен затирать свежую (гонка: реестр по
 *  ссылке запуска показывал все задания) */
let loadSeq = 0
async function load() {
  const seq = ++loadSeq
  loading.value = true
  try {
    const res = await listPage(page.value)
    if (seq !== loadSeq) return
    items.value = res.items
    total.value = res.total
    counts.value = res.counts
    const pageIds = new Set(res.items.map((i) => String(i.id)))
    selectedKeys.value = new Set([...selectedKeys.value].filter((k) => pageIds.has(k)))
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

/** одна страница реестра текущими фильтрами — та же для таблицы и для выгрузки;
 *  состояние уходит в запрос: выгрузка — по строкам текущего состояния (Т12) */
function listPage(page: number) {
  return adminAssignmentsApi.list({
    kind: kind.value || undefined, status: status.value || undefined,
    assignee_id: assigneeId.value || undefined, subject_id: subjectId.value || undefined,
    org_unit_id: orgUnitId.value || undefined,
    q: q.value.trim() || undefined, launch_id: launchId.value || undefined,
    cycle_id: cycleId.value || undefined,
    assignment_id: assignmentId.value || undefined,
    session_ids: sessionIds.value.length ? sessionIds.value.join(',') : undefined,
    overdue: overdueOnly.value || undefined, state: state.value,
    page, page_size: pageSize,
    ...sort.query(),
  })
}

/** «Скачать таблицу»: все задания под фильтрами, страница за страницей */
const loadAllRows = () => fetchAll(listPage, pageSize)

function onPage(p: number) {
  page.value = p
  load()
}

const SESSION_CANCEL_NOTE = 'Сессия ассесмента, в которой не останется открытых заданий, будет отменена.'
const SESSION_FORCE_NOTE = 'Если сторона после этого полна — она закроется принудительно, без подтверждения исполнителя.'

/** отмена задания (строка и масса — одно окно, Ф6): кого затронет — в слоте */
const cancelVisible = ref(false)
const cancelRows = ref<AssignmentDto[]>([])
const cancelWhat = computed(() => cancelRows.value.map((a) =>
  `«${a.kind_title}» — исполнитель ${a.assignee?.name || '—'}`
  + (a.subject?.name ? `, объект ${a.subject.name}` : '')).join('\n')
  + (cancelRows.value.some((r) => r.session_id) ? `\n${SESSION_CANCEL_NOTE}` : ''))

function cancelOne(a: AssignmentDto) {
  cancelRows.value = [a]
  cancelVisible.value = true
}

async function confirmCancel({ reason, comment }: { reason: string; comment: string }) {
  const rows = cancelRows.value
  busy.value = true
  try {
    if (rows.length === 1) {
      const res = await adminAssignmentsApi.cancel(rows[0].id, reason, comment)
      toast.add({ severity: 'success', life: 4000,
                  summary: 'Задание отменено' + sessionsNote(res.sessions_cancelled) })
    } else {
      const res = await adminAssignmentsApi.bulk('cancel', rows.map((r) => r.id), reason, comment)
      toast.add({ severity: 'success',
                  summary: `Применено: ${res.applied} из ${res.requested}` + sessionsNote(res.sessions_cancelled),
                  life: 4000 })
      clearSelection()
    }
    await load()
    cancelVisible.value = false
  } catch { /* raise уже показал ошибку */ } finally { busy.value = false }
}

async function remindOne(a: AssignmentDto) {
  const ok = await confirmDialog.ask({
    header: 'Напомнить вне графика?',
    message: `Что: напоминание по заданию «${a.kind_title}»\nКого: ${a.assignee?.name || '—'}`
      + '\nСчётчик напоминаний задания обновится.',
    okLabel: 'Напомнить',
  })
  if (ok === null) return
  try {
    await adminAssignmentsApi.remind(a.id)
    toast.add({ severity: 'success', summary: 'Напоминание отправлено', life: 4000 })
  } catch { /* raise уже показал ошибку */ }
}

/** принудительное закрытие разметки — с причиной (Ф6): что будет — числа в слоте */
const forceVisible = ref(false)
const busyForce = ref(false)
const forceTarget = ref<{ a: AssignmentDto; m: AssignmentProgressMatrix } | null>(null)
const forceWhat = computed(() => {
  const t = forceTarget.value
  if (!t) return ''
  const kindOf = t.a.kind === 'competency-self' ? 'самооценка' : 'руководительская'
  return `Кого: ${t.a.subject?.name}\nСхема: ${t.m.type_code} ${t.m.specialty} (v${t.m.version})`
    + `\nВид: ${kindOf}\nНепокрыто: ${t.m.total - t.m.covered} из ${t.m.total}`
    + '\nПо ним будут проставлены нормы грейда оцениваемого (пункту без нормы — уровень грейда)'
    + '\nСессия попадёт в «требует разбора».' + `\n${SESSION_FORCE_NOTE}`
})

function forceClose(a: AssignmentDto, m: AssignmentProgressMatrix) {
  forceTarget.value = { a, m }
  forceVisible.value = true
}

async function confirmForceClose({ reason, comment }: { reason: string; comment: string }) {
  const t = forceTarget.value
  if (!t) return
  busyForce.value = true
  try {
    const res = await reassessmentApi.forceClose({
      employee_id: t.a.subject?.id as number, matrix_id: t.m.matrix_id,
      assessor_kind: t.a.kind === 'competency-self' ? 'self' : 'manager',
      reason, comment,
    })
    toast.add({ severity: 'success', life: 5000, summary: `Проставлено системных отметок: ${res.system_marks}`
                + (res.side_closed ? ' · сторона закрыта принудительно' : '')
                + (res.session_status === 'pending_approval' ? ' · сессия на утверждении' : '') })
    forceVisible.value = false
    await load()
  } catch { /* raise уже показал ошибку */ } finally { busyForce.value = false }
}

async function bulk(action: 'cancel' | 'remind') {
  const rows = applicable.value
  if (!rows.length) return
  if (action === 'cancel') {
    cancelRows.value = rows
    cancelVisible.value = true
    return
  }
  // кому — общим блоком «детали»: до пяти карточек исполнителей ссылками,
  // остальное — «Посмотреть все (N)» на «Сотрудники»
  const assignees = rows.map((r) => ({ id: r.assignee?.id as number, name: r.assignee?.name }))
  const ok = await confirmDialog.ask({
    header: 'Напомнить выбранным?',
    message: `Что: напоминание ${rows.length} заданий`,
    details: [staffDetails('Кому:', assignees)],
    okLabel: 'Напомнить',
  })
  if (ok === null) return
  busy.value = true
  try {
    const res = await adminAssignmentsApi.bulk('remind', rows.map((r) => r.id))
    toast.add({ severity: 'success',
                summary: `Применено: ${res.applied} из ${res.requested}` + sessionsNote(res.sessions_cancelled),
                life: 4000 })
    clearSelection()
    await load()
  } catch { /* raise уже показал ошибку */ } finally {
    busy.value = false
  }
}

onMounted(() => {
  // фильтры по адресу: запуск — в карточке запуска её запуск, иначе ?launch_id=N
  // (ссылка «Заданий открыто» карточки); задание — ?assignment_id=N (ссылка из
  // заданий сессии); сессии — ?session_ids=1,2 (ссылка из диалога аннулирования);
  // исполнитель/тип — ?assignee_id=&kind= (остаток смены роли, change
  // access-rights-matrix; id сотрудника — те же селекты). Вкладки админки живут в
  // DOM одновременно: компонент не перемонтируется — слушаем адрес и пропс; без
  // изменений при первом проходе реестр грузит сам (presetLoaded это отличает)
  let presetLoaded = false
  watch(() => [props.launchId, route.query.launch_id, Number(route.query.assignment_id),
               route.query.session_ids, Number(route.query.assignee_id),
               route.query.kind, Number(route.query.cycle_id)] as const,
    ([own, wanted, wantedTask, wantedSessions, wantedAssignee, wantedKind, wantedCycle]) => {
      const next = own ?? (Number(wanted) > 0 ? Number(wanted) : null)
      const nextTask = wantedTask > 0 ? wantedTask : null
      const nextSessions = parseSessionIds(wantedSessions)
      const nextAssignee = wantedAssignee > 0 ? wantedAssignee : null
      const nextKind = typeof wantedKind === 'string'
        && KIND_OPTIONS.some((o) => o.value === wantedKind) ? wantedKind : null
      const nextCycle = wantedCycle > 0 ? wantedCycle : null
      if (next === launchId.value && nextTask === assignmentId.value
          && nextSessions.join(',') === sessionIds.value.join(',')
          && nextAssignee === assigneeId.value && nextKind === kind.value
          && nextCycle === cycleId.value) return
      launchId.value = next
      assignmentId.value = nextTask
      sessionIds.value = nextSessions
      assigneeId.value = nextAssignee
      kind.value = nextKind
      cycleId.value = nextCycle
      presetLoaded = true
      reload()
      // адрес расходуется — остаются только управляемые полями фильтры; цикл в адресе
      // живёт (Т5: фильтр в адресе) — его снимает очистка поля (onCycleChange)
      if (nextAssignee !== null || nextKind !== null) {
        void router.replace({ query: { ...route.query, assignee_id: undefined, kind: undefined } })
      }
  }, { immediate: true })
  if (!presetLoaded) load().catch(() => undefined)
  // возврат на вкладку перечитывает реестр с теми же фильтрами: вкладки админки
  // не перемонтируются, иначе после запуска реестр заданий устаревал. Регистрируется
  // после фильтра по адресу: при приходе со ссылкой первым выставляется фильтр
  watch(() => route.path, (path) => {
    if (path === '/admin/assignments') load().catch(() => undefined)
  })
  // справочники фильтров; запуски — только вне карточки запуска (там запуск задан);
  // справочник фильтра «Запуск» — все запуски, без состояния рабочего списка (Т12)
  const launchesOf = (): Promise<LaunchRow[]> => props.embedded ? Promise.resolve([])
    : reassessmentApi.launches({ state: 'all' }).then((r) => r.items)
  void Promise.all([
    staffApi.listEmployees(),
    launchesOf(),
  ]).then(([employees, launches]) => {
    employeeOptions.value = employees
      .map((e) => ({ label: e.full_name, value: e.id }))
      .sort((a, b) => a.label.localeCompare(b.label, 'ru'))
    launchOptions.value = launches.map((l) => ({
      label: `#${l.id} · ${LAUNCH_KIND_LABELS[l.kind] || l.kind}`
        + (l.created_at ? ` · ${new Date(l.created_at).toLocaleDateString('ru-RU')}` : ''),
      value: l.id,
    }))
  }).catch(() => undefined) // ошибка показана глобально; без справочников фильтры выбора пусты, реестр работает
  // циклы — справочник фильтра по ссылке-числу гайда стадии (в карточке запуска фильтра нет)
  if (!props.embedded) {
    reviewsApi.cycles()
      .then((list) => { cycleOptions.value = list.map((c) => ({ label: c.name, value: c.id })) })
      .catch(() => undefined) // ошибка показана глобально; без справочника поле пусто, реестр работает
  }
})
</script>

<style scoped>
.head-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
.wf-nowrap { white-space: nowrap; }
.mass-note { font-size: 0.8rem; opacity: 0.85; margin-right: 4px; }
.ulink { color: var(--t-primary); cursor: pointer; }
.ulink:hover { text-decoration: underline; }
</style>
