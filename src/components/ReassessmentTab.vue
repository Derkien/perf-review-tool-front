<template>
  <h2 style="margin: 12px 0 8px">Запуск переоценки компетенций</h2>
  <div class="filters">
    <Select v-model="functionalGroup" :options="functionalGroups" option-label="label"
            option-value="value" placeholder="Функциональная группа" show-clear
            data-testid="filter-group" />
    <Select v-model="orgUnitId" :options="orgOptions" option-label="label"
            option-value="value" placeholder="Подразделение" show-clear
            data-testid="filter-unit" />
    <MultiSelect v-model="employeeIds" :options="employeeOptions" option-label="label"
                 option-value="value" filter placeholder="Сотрудники (пересечение фильтров)"
                 :max-selected-labels="3" class="grow" data-testid="filter-employees" />
    <DatePicker v-model="dueDate" date-format="yy-mm-dd" placeholder="Дедлайн"
                data-testid="filter-due" />
    <Button icon="pi pi-eye" label="Предпросмотр" :loading="busy" data-testid="btn-preview" @click="doPreview" />
  </div>

  <!-- предпросмотр: получат / отсеиваются / незавершённые прежние -->
  <div v-if="preview" class="preview card" data-testid="preview-block">
    <h3 style="margin: 0 0 8px">Предпросмотр: {{ preview.selected }} в выборке</h3>
    <p v-if="totalCreated" style="margin: 4px 0">
      <b>Получат задания: {{ totalCreated }}</b>
      <span class="muted small">({{ createdBreakdown(preview.created) }})</span>
    </p>
    <p v-else-if="!preview.selected" class="muted" data-testid="preview-empty-selection">
      В выборке нет сотрудников — задайте фильтр (группа, подразделение) или выберите сотрудников.
    </p>
    <p v-else class="muted">Новых заданий не будет — у всех свежая оценка, дубли или пропуски.</p>
    <div v-for="(names, skipReason) in preview.skipped" :key="skipReason" class="skip-row">
      <Tag :value="SKIP_LABELS[skipReason] || skipReason" severity="secondary" />
      <span class="small">{{ names.slice(0, 8).join(', ') }}{{ names.length > 8 ? ` и ещё ${names.length - 8}` : '' }}</span>
      <!-- назначенные без права — поимённо, как в отказе одиночного запуска -->
      <span v-if="noAssessorLines(skipReason, names).length" class="small skip-detail"
            data-testid="preview-no-assessor">
        назначенные не могут оценивать: {{ noAssessorLines(skipReason, names).join('; ') }}
      </span>
    </div>
    <!-- минимальный период отсеивает: администратор обходит причиной исключения
         (она уходит и в повторный предпросмотр, и в запуск и остаётся на сессиях) -->
    <div v-if="preview.skipped['не истёк минимальный период']" class="filters bypass-row"
         data-testid="bypass-row">
      <InputText v-model="bypassReason" class="grow" data-testid="bypass-reason"
                 placeholder="Причина исключения минимального периода (только администратор)" />
      <Button icon="pi pi-refresh" label="Пересчитать" :loading="busy" data-testid="bypass-preview"
              @click="doPreview" />
    </div>
    <Message v-if="preview.previous_unfinished?.length" severity="warn" data-testid="previous-unfinished" style="margin-top: 8px">
      Незавершённые прежние запуски по этому скоупу (не блокируют):
      <span v-for="p in preview.previous_unfinished" :key="p.launch_id" class="pill">
        запуск #{{ p.launch_id }} — открытых: {{ p.open_count }} ({{ sourceLabel(p.source) }})
      </span>
    </Message>
    <div class="actions">
      <Button icon="pi pi-play" label="Запустить" :disabled="!totalCreated" data-testid="btn-launch"
              @click="doLaunch" />
    </div>
  </div>

  <!-- сводка после запуска -->
  <Message v-if="summary" severity="success" data-testid="launch-summary" style="margin-top: 10px">
    Запуск #{{ summary.launch_id }}: создано заданий — {{ summaryTotal(summary) }};
    уже открыто ранее — {{ summary.preexisting_open ?? 0 }}; отсеяно — {{ skippedTotal(summary) }}.
    Незавершённые прежние: {{ summary.previous_unfinished?.length || 0 }}.
  </Message>

  <h2 style="margin: 18px 0 8px">Запуски</h2>
  <!-- общий список запусков (спека assignments-admin): переоценка и оценка коллег.
       Вкладка — о переоценке, поэтому список открывается на ней; оценка коллег
       (сессий не создаёт) — переключением типа. Запуск показывает, что создал:
       сессии → задания (change assessment-launch-linkage) -->
  <div class="launch-toolbar">
    <Select v-model="launchKind" :options="KIND_OPTIONS" option-label="label" option-value="value"
            size="small" data-testid="launch-kind-filter" @change="expanded = {}" />
    <span class="muted small">Запуск раскрывается в свои сессии и задания</span>
  </div>
  <p v-if="!visibleLaunches.length" class="muted" data-testid="empty-launches">{{ emptyLaunchesText }}</p>
  <AppTable v-else :value="visibleLaunches" row-key="launch_id" size="small" table-testid="launches-table"
            v-model:expanded-rows="expanded" @row-click="onLaunchRowClick">
    <Column expander style="width: 2.5rem" />
    <Column header="Запуск" style="width: 150px">
      <template #body="{ data: l }">
        <b>Запуск #{{ l.launch_id }}</b>
        <Tag v-if="l.cancelled_at" value="отменён" severity="warning" />
      </template>
    </Column>
    <Column header="Сессий" style="width: 110px">
      <template #body="{ data: l }">
        <!-- сессии запуска — здесь же, в раскрытии; ссылка ведёт в реестр сессий запуска -->
        <router-link v-if="isReassessment(l)" :to="`/admin/assessment-sessions?launch_id=${l.launch_id}`"
                     class="ulink" :data-testid="`launch-sessions-${l.launch_id}`"
                     v-tooltip.top="'Сессии запуска в реестре сессий'">{{ l.session_count }}</router-link>
        <span v-else class="muted" v-tooltip.top="'Запуск оценки коллег сессий не создаёт'">—</span>
      </template>
    </Column>
    <Column header="Задания" style="width: 230px">
      <template #body="{ data: l }">
        <span class="wf-nowrap">выполнено {{ l.counts.done }} из {{ tasksTotal(l) }}</span>
        <span v-if="l.counts.open" class="muted small"> · открытых {{ l.counts.open }}</span>
      </template>
    </Column>
    <Column header="Когда" style="width: 120px">
      <template #body="{ data: l }"><span class="small wf-nowrap">{{ when(l) }}</span></template>
    </Column>
    <Column header="Источник">
      <template #body="{ data: l }">
        {{ sourceLabel(l.source) }}<span v-if="l.cycle_id" class="muted small"> · цикл #{{ l.cycle_id }}</span>
      </template>
    </Column>
    <Column header="Действия" style="width: 230px">
      <template #body="{ data: l }">
        <Button v-if="l.counts.open" icon="pi pi-ban" label="Отменить незаполненные" size="small"
                severity="danger" text :loading="busy" data-testid="btn-cancel-launch"
                @click.stop="cancelLaunch(l)" />
      </template>
    </Column>

    <template #expansion="{ data: l }">
      <div class="launch-body">
        <!-- состав запуска переоценки: сессии со ссылками в карточку и заданиями -->
        <template v-if="isReassessment(l)">
          <p class="cap small">Сессии запуска</p>
          <p v-if="sessionsLoading.has(l.launch_id)" class="muted small">Сессии запуска загружаются…</p>
          <AppTable v-else-if="sessionsOf(l).length" :value="sessionsOf(l)" size="small"
                    table-testid="launch-sessions" class="launch-sessions">
            <Column header="Сессия" style="width: 90px">
              <template #body="{ data: s }">
                <router-link :to="`/staff/${s.employee.id}?session=${s.id}`" class="ulink"
                             :data-testid="`launch-session-${s.id}`">#{{ s.id }}</router-link>
              </template>
            </Column>
            <Column header="Сотрудник" style="width: 170px">
              <template #body="{ data: s }">
                <router-link :to="`/staff/${s.employee.id}`" class="ulink">{{ s.employee.full_name }}</router-link>
              </template>
            </Column>
            <Column header="Статус" style="width: 170px">
              <template #body="{ data: s }">
                <Tag :value="sessionStatusLabel(s.status)" :severity="sessionStatusSeverity(s.status)" />
                <Tag v-if="s.needs_replacement_types?.length" value="под угрозой срыва" severity="warn" />
              </template>
            </Column>
            <Column header="Дедлайн" style="width: 100px">
              <template #body="{ data: s }">
                <span class="wf-nowrap" :class="{ 'dl-overdue': s.overdue }">{{ s.deadline || '—' }}</span>
              </template>
            </Column>
            <Column header="Заполнено" style="width: 150px">
              <template #body="{ data: s }">
                <template v-if="s.items_count">
                  <div class="wf-nowrap">самооценка {{ s.self_marks }}/{{ s.items_count }}</div>
                  <div class="wf-nowrap">руководители {{ s.manager_marks }}/{{ s.items_count }}</div>
                </template>
                <span v-else class="muted">—</span>
              </template>
            </Column>
            <Column header="Открытые задания">
              <template #body="{ data: s }">
                <span v-for="t in openTasksOf(s)" :key="t.id" class="pill small">
                  {{ taskStageLabel(t) }}: {{ t.assignee_name || '—' }}</span>
                <span v-if="!openTasksOf(s).length" class="muted small">открытых нет</span>
              </template>
            </Column>
            <Column header="Действия" style="width: 100px">
              <template #body="{ data: s }">
                <Button label="Задания" size="small" text :data-testid="`launch-session-tasks-${s.id}`"
                        v-tooltip.top="'Все задания сессии: этапы, исполнители, состояния'"
                        @click.stop="openTasks(s)" />
              </template>
            </Column>
          </AppTable>
          <p v-else class="muted small">У запуска нет сессий</p>
        </template>

        <!-- задания запуска: открытые, с принудительным закрытием разметки -->
        <p v-if="l.unfinished.length" class="cap small">
          {{ isReassessment(l) ? 'Открытые задания запуска' : 'Задания запуска — кто кого оценивает' }}
        </p>
        <div v-for="u in l.unfinished" :key="u.assignment_id" class="group-row">
          <router-link v-if="u.subject?.id" :to="`/staff/${u.subject.id}`" class="row-name ulink">
            {{ u.subject.name || '—' }}</router-link>
          <span v-else class="row-name">{{ u.assignee?.name || '—' }}</span>
          <span class="muted small">{{ taskLabel(u) }}</span>
          <!-- кто оценивает кого: и оцениваемый, и оценщик — в карточку сотрудника -->
          <span class="muted small">исполнитель:
            <router-link :to="`/staff/${u.assignee.id}`" class="ulink">{{ u.assignee.name || '—' }}</router-link></span>
          <Tag v-if="u.overdue" value="просрочено" severity="danger" />
          <template v-if="u.progress?.matrices?.length">
            <span v-for="m in u.progress.matrices" :key="m.matrix_id" class="pill small">
              {{ m.type_code }} {{ m.specialty }}: {{ m.complete ? '✓' : `${m.covered}/${m.total}` }}
            </span>
            <Button v-for="m in u.progress.matrices.filter((x: AssignmentProgressMatrix) => !x.complete)"
                    :key="`fc-${m.matrix_id}`" label="Закрыть принудительно" size="small"
                    severity="warn" text data-testid="btn-force-close"
                    @click.stop="forceClose(u, m)" />
          </template>
        </div>
        <p v-if="!l.unfinished.length" class="muted small">Незаполненных заданий нет</p>
      </div>
    </template>
  </AppTable>

  <SessionTasksDialog v-model:visible="tasksVisible" :session-id="tasksSessionId"
                      :employee-name="tasksEmployeeName" :tasks="tasksRows" />
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import AppTable from './AppTable.vue'
import SessionTasksDialog from './SessionTasksDialog.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import DatePicker from 'primevue/datepicker'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import MultiSelect from 'primevue/multiselect'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { useToast } from 'primevue/usetoast'
import { adminSessionsApi, staffApi, reassessmentApi, type AdminSessionRow,
  type ReassessmentSummary, type LaunchProgress,
  type AssignmentProgressMatrix } from '../api/endpoints'
import { sessionStatusLabel, sessionStatusSeverity, taskStageLabel } from '../domain/assessment'
import { localIsoDate } from '../domain/date'
import { useAppConfirm } from '../composables/useAppConfirm'

const toast = useToast()
const confirmDialog = useAppConfirm()
const route = useRoute()

const functionalGroup = ref<string | null>(null)
const orgUnitId = ref<number | null>(null)
const employeeIds = ref<number[]>([])
const dueDate = ref<Date | null>(null)
const busy = ref(false)
const preview = ref<ReassessmentSummary | null>(null)
const summary = ref<ReassessmentSummary | null>(null)
const launches = ref<LaunchProgress[]>([])

const functionalGroups = ref<{ label: string; value: string }[]>([])
const orgOptions = ref<{ label: string; value: number }[]>([])
const employeeOptions = ref<{ label: string; value: number }[]>([])
/** причина административного исключения минимального периода (спека change 3):
 *  обходит период только администратору и остаётся следом на созданных сессиях */
const bypassReason = ref('')

const SKIP_LABELS: Record<string, string> = {
  'свежая оценка': 'свежая оценка',
  'уже открытое задание': 'уже открытое задание',
  'нет активной схемы': 'нет активной схемы скоупа',
  'нет руководителя': 'нет руководителя вида',
  'нет права у руководителя': 'у руководителя нет права разметки',
  // назначенный без права разметки — не исполнитель: причина та же, что у одиночного запуска
  'оценщик не назначен': 'нет назначенного ответственного по типу',
  'открытая сессия ассесмента': 'открытая сессия ассесмента',
  'не истёк минимальный период': 'не истёк минимальный период',
}

const totalCreated = computed(() => preview.value
  ? Object.values(preview.value.created).reduce((s, n) => s + n, 0) : 0)

/** разбивка «получат задания» по видам — оценки по каждому типу скоупа
 *  (soft, hard и типы из реестра), а не только по soft/hard */
function createdBreakdown(created: Record<string, number>): string {
  return Object.entries(created)
    .map(([kind, n]) => `${kind === 'competency-self' ? 'селф'
      : `рук-ли ${kind.replace('competency-manager-', '')}`}: ${n}`)
    .join('; ')
}

/** тело запуска/предпросмотра: фильтры + срок + причина исключения */
function selection(): Parameters<typeof reassessmentApi.launch>[0] {
  return {
    functional_group: functionalGroup.value,
    org_unit_id: orgUnitId.value,
    employee_ids: employeeIds.value,
    due_date: dueDate.value ? localIsoDate(dueDate.value) : null,
    reason: bypassReason.value.trim() || null,
  }
}

function sourceLabel(source: string): string {
  return ({ manual: 'вручную', schema_activation: 'активация схемы (устар.)',
            cycle_start: 'автоматический, цикл' } as Record<string, string>)[source] || source
}

/** подпись задания запуска по его типу: пир-задание — не «руководителю» */
function taskLabel(u: { kind: string; matrix_kind?: string | null }): string {
  if (u.kind === 'competency-self') return 'самооценка'
  if (u.kind === 'competency-manager') return `руководителю (${u.matrix_kind})`
  return ({ 'peer-review': 'оценка коллеги', 'self-review': 'карточка селф-ревью',
            'assessment-approval': 'утверждение ассесмента' } as Record<string, string>)[u.kind]
    || u.kind
}

function summaryTotal(s: ReassessmentSummary): number {
  return Object.values(s.created).reduce((acc, n) => acc + n, 0)
}

function skippedTotal(s: ReassessmentSummary): number {
  return Object.values(s.skipped).reduce((acc, names) => acc + names.length, 0)
}

/** расшифровка причины «нет назначенного ответственного по типу»: кто из
 *  назначенных по каким типам оценить не может — тот же список, что называет
 *  отказ одиночного запуска */
function noAssessorLines(skipReason: string, names: string[]): string[] {
  if (skipReason !== 'оценщик не назначен') return []
  const details = preview.value?.no_assessor_details || {}
  return names.filter((n) => details[n]).map((n) => `${n} — ${details[n]}`)
}

function filtersText(): string {
  const parts: string[] = []
  if (functionalGroup.value) parts.push(`группа: ${functionalGroup.value}`)
  if (orgUnitId.value) {
    parts.push(`подразделение: ${orgOptions.value.find((o) => o.value === orgUnitId.value)?.label || orgUnitId.value}`)
  }
  if (employeeIds.value.length) parts.push(`сотрудников: ${employeeIds.value.length}`)
  return parts.join('; ') || 'без фильтров — никто не выбран'
}

async function doPreview() {
  busy.value = true
  try {
    preview.value = await reassessmentApi.preview(selection())
  } catch { /* raise уже показал ошибку */ } finally {
    busy.value = false
  }
}

async function doLaunch() {
  if (!preview.value) return
  const reason = bypassReason.value.trim()
  const ok = await confirmDialog.ask({
    header: 'Запустить переоценку?',
    message: `Кого: ${preview.value.selected} в выборке (${totalCreated.value} получат задания)`
      + `\nФильтры: ${filtersText()}`
      + `\nДедлайн: ${dueDate.value ? localIsoDate(dueDate.value) : 'без срока'}`
      + `\nОкно свежести: ${preview.value.freshness_days ?? '—'} дн.`
      + (reason ? `\nИсключение минимального периода: ${reason}` : ''),
    okLabel: 'Запустить',
  })
  if (ok === null) return
  busy.value = true
  try {
    summary.value = await reassessmentApi.launch(selection())
    preview.value = null
    toast.add({ severity: 'success', summary: 'Переоценка запущена', life: 4000 })
    // новый запуск раскрыт: его сессии и задания — сразу на экране
    launchKind.value = 'competency-reassessment'
    expanded.value = {}
    await loadLaunches()
    if (summary.value.launch_id) expanded.value = { [summary.value.launch_id]: true }
  } catch { /* raise уже показал ошибку */ } finally {
    busy.value = false
  }
}

async function cancelLaunch(l: LaunchProgress) {
  const names = l.unfinished.map((u) => u.subject?.name || u.assignee?.name || '—')
  const ok = await confirmDialog.ask({
    header: 'Отменить незаполненные задания?',
    message: `Что: отмена ${l.counts.open} открытых заданий запуска #${l.launch_id} (${sourceLabel(l.source)})`
      + `\nКого: ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` и ещё ${names.length - 5}` : ''}`
      + '\nВыполненные не затрагиваются.',
    okLabel: 'Отменить', danger: true,
  })
  if (ok === null) return
  try {
    await reassessmentApi.cancelLaunch(l.launch_id)
    toast.add({ severity: 'success', summary: 'Задания отменены', life: 4000 })
    await loadLaunches()
  } catch { /* raise уже показал ошибку */ }
}

async function forceClose(
  u: LaunchProgress['unfinished'][number], m: AssignmentProgressMatrix,
) {
  const kind = u.kind === 'competency-self' ? 'self' : 'manager'
  const kindLabel = kind === 'self' ? 'самооценка' : `руководительская (${u.matrix_kind})`
  const ok = await confirmDialog.ask({
    header: 'Закрыть разметку принудительно?',
    message: `Кого: ${u.subject?.name}\nСхема: ${m.type_code} ${m.specialty} (v${m.version})`
      + `\nВид: ${kindLabel}`
      + `\nНепокрыто: ${m.total - m.covered} из ${m.total}`
      + `\nПо ним будут проставлены нормы грейда «${u.grade || '—'}» из версии схемы `
      + '(пункту без нормы — уровень грейда) — отметки «по норме грейда»'
      + '\nЕсли сторона после этого полна — она закроется принудительно, без подтверждения исполнителя.',
    okLabel: 'Закрыть принудительно', danger: true,
  })
  if (ok === null) return
  try {
    const res = await reassessmentApi.forceClose({
      employee_id: u.subject?.id as number, matrix_id: m.matrix_id, assessor_kind: kind,
    })
    toast.add({ severity: 'success', life: 5000,
                summary: `Проставлено системных отметок: ${res.system_marks}`
                  + (res.side_closed ? ' · сторона закрыта принудительно' : '')
                  + (res.session_status === 'pending_approval' ? ' · сессия на утверждении' : '') })
    await loadLaunches()
  } catch { /* raise уже показал ошибку */ }
}

// --- список запусков: тип, раскрытие, состав «сессии → задания» ---

/** тип запусков в списке: вкладка — о переоценке, список открывается на ней;
 *  запуск оценки коллег сессий не создаёт — показывается переключением */
const KIND_OPTIONS = [
  { label: 'Переоценка компетенций', value: 'competency-reassessment' },
  { label: 'Оценка коллег', value: 'peer-review' },
]
const launchKind = ref('competency-reassessment')
const isReassessment = (l: LaunchProgress) => l.kind === 'competency-reassessment'
const visibleLaunches = computed(() => launches.value.filter((l) => l.kind === launchKind.value))
const emptyLaunchesText = computed(() => {
  if (!launches.value.length) return 'Запусков ещё не было'
  const mine = launchKind.value === 'competency-reassessment' ? 'переоценки компетенций' : 'оценки коллег'
  const other = launches.value.length - visibleLaunches.value.length
  const theirs = launchKind.value === 'competency-reassessment' ? 'оценки коллег' : 'переоценки компетенций'
  return `Запусков ${mine} ещё не было${other ? ` · запусков ${theirs}: ${other} — переключите тип` : ''}`
})

function tasksTotal(l: LaunchProgress): number {
  return l.counts.done + l.counts.open + l.counts.cancelled
}

function when(l: LaunchProgress): string {
  return l.created_at
    ? new Date(l.created_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '—'
}

/** раскрытые запуски — карта «id запуска → true»: так их хранит DataTable при data-key */
const expanded = ref<Record<string, boolean>>({})
function onLaunchRowClick(e: { data: LaunchProgress; originalEvent: MouseEvent }) {
  // клик по шеврону таблица раскрывает сама — второй переключатель не нужен
  if ((e.originalEvent.target as HTMLElement).closest('.p-datatable-row-toggle-button')) return
  const key = String(e.data.launch_id)
  const next = { ...expanded.value }
  if (next[key]) delete next[key]
  else next[key] = true
  expanded.value = next
}

/** сессии раскрытого запуска — тот же реестр сессий с фильтром по запуску */
const launchSessions = reactive(new Map<number, AdminSessionRow[]>())
const sessionsLoading = reactive(new Set<number>())
function sessionsOf(l: LaunchProgress): AdminSessionRow[] {
  return launchSessions.get(l.launch_id) || []
}
async function ensureSessions(launchId: number) {
  if (launchSessions.has(launchId)) return
  sessionsLoading.add(launchId)
  try {
    const res = await adminSessionsApi.list({ launch_id: launchId, page_size: 200 })
    launchSessions.set(launchId, res.items)
  } catch { /* raise уже показал ошибку */ } finally {
    sessionsLoading.delete(launchId)
  }
}
/** состав раскрытых запусков — и при раскрытии, и при перечитывании списка */
function syncOpenSessions() {
  return Promise.all(Object.keys(expanded.value).map(Number).map(ensureSessions))
}
watch(expanded, syncOpenSessions)

const OPEN_TASK_STATUSES = ['pending', 'notified']
function openTasksOf(s: AdminSessionRow) {
  return s.tasks.filter((t) => OPEN_TASK_STATUSES.includes(t.status))
}

// --- задания сессии: модалка, данные — из строки реестра ---
const tasksVisible = ref(false)
const tasksSessionId = ref(0)
const tasksEmployeeName = ref('')
const tasksRows = ref<AdminSessionRow['tasks']>([])
function openTasks(s: AdminSessionRow) {
  tasksSessionId.value = s.id
  tasksEmployeeName.value = s.employee.full_name
  tasksRows.value = s.tasks
  tasksVisible.value = true
}

async function loadLaunches() {
  launches.value = await reassessmentApi.launches()
  // состав раскрытых запусков перечитывается вместе со списком
  launchSessions.clear()
  await syncOpenSessions()
}

/** ссылка на запуск (?launch=N — из строки реестра сессий, из блока сессии карточки):
 *  список перечитан, открыт на типе этого запуска, запуск раскрыт. Вкладки админки
 *  живут в DOM одновременно — компонент не перемонтируется, слушаем адрес */
async function openLinkedLaunch() {
  await loadLaunches().catch(() => undefined)
  const l = launches.value.find((x) => x.launch_id === Number(route.query.launch))
  if (!l) return
  launchKind.value = l.kind
  expanded.value = { [l.launch_id]: true }
}
watch(() => route.query.launch, openLinkedLaunch)

onMounted(async () => {
  await openLinkedLaunch()
  try {
    const [employees, units] = await Promise.all([
      staffApi.listEmployees({ active: true }),
      staffApi.orgUnits(),
    ])
    employeeOptions.value = employees.map((e) => ({ label: e.full_name, value: e.id }))
    functionalGroups.value = [...new Set(employees.map((e) => e.functional_group).filter(Boolean))]
      .map((g) => ({ label: g as string, value: g as string }))
    orgOptions.value = units.map((u) => ({ label: u.name, value: u.id }))
  } catch {
    toast.add({ severity: 'warn', summary: 'Не загрузились списки фильтров', life: 6000 })
  }
})
</script>

<style scoped>
.filters { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 10px; }
.filters .grow { min-width: 260px; flex: 1; }
.card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px; margin-bottom: 10px; background: #fff; }
.preview { background: #f8fafc; }
.skip-row { display: flex; gap: 8px; align-items: baseline; margin: 2px 0; flex-wrap: wrap; }
.skip-detail { flex-basis: 100%; color: #b45309; }
.launch-toolbar { display: flex; gap: 10px; align-items: center; margin-bottom: 8px; }
.launch-body { padding: 4px 0 4px 12px; }
.launch-sessions { margin-bottom: 8px; }
.cap { margin: 4px 0 4px; color: #475569; font-weight: 600; }
.group-row { display: flex; gap: 10px; align-items: center; padding: 4px 0; flex-wrap: wrap; }
.row-name { min-width: 180px; }
.ulink { color: #2563eb; text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.pill { display: inline-block; background: #eef2ff; border-radius: 999px; padding: 2px 8px; margin-right: 4px; }
.actions { display: flex; gap: 10px; margin-top: 8px; }
.wf-nowrap { white-space: nowrap; }
.dl-overdue { color: #dc2626; font-weight: 600; }
</style>
