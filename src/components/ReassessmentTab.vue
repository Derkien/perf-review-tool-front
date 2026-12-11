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
  <!-- общий список запусков (спека assignments-admin): переоценка и оценка
       коллег — наравне, с типом запуска -->
  <p v-if="!launches.length" class="muted" data-testid="empty-launches">Запусков ещё не было</p>
  <div v-for="l in launches" :key="l.launch_id" class="card launch">
    <div class="launch-head" @click="openIds.has(l.launch_id)
      ? openIds.delete(l.launch_id) : openIds.add(l.launch_id)">
      <i class="pi pi-play-circle" />
      <div class="launch-title">
        <b>Запуск #{{ l.launch_id }}</b>
        <Tag :value="kindLabel(l.kind)" severity="info" :data-testid="`launch-kind-${l.launch_id}`" />
        <Tag :value="sourceLabel(l.source)" severity="secondary" />
        <Tag v-if="l.cycle_id" :value="`цикл #${l.cycle_id}`" severity="secondary" />
        <Tag v-if="l.cancelled_at" value="отменён" severity="warning" />
      </div>
      <div class="muted small">
        выполнено {{ l.counts.done }} из {{ l.counts.done + l.counts.open + l.counts.cancelled }}
        <template v-if="l.counts.open">· открытых: {{ l.counts.open }}</template>
      </div>
      <i :class="openIds.has(l.launch_id) ? 'pi pi-chevron-up' : 'pi pi-chevron-down'"
         class="chev" />
    </div>
    <div v-if="openIds.has(l.launch_id)" class="launch-body">
      <div v-for="u in l.unfinished" :key="u.assignment_id" class="group-row">
        <span class="row-name">{{ u.subject?.name || u.assignee?.name }}</span>
        <span class="muted small">{{ taskLabel(u) }}</span>
        <span class="muted small">исполнитель: {{ u.assignee?.name }}</span>
        <Tag v-if="u.overdue" value="просрочено" severity="danger" />
        <template v-if="u.progress?.matrices?.length">
          <span v-for="m in u.progress.matrices" :key="m.matrix_id" class="pill small">
            {{ m.type_code }} {{ m.specialty }}: {{ m.complete ? '✓' : `${m.covered}/${m.total}` }}
          </span>
          <Button v-for="m in u.progress.matrices.filter((x) => !x.complete)"
                  :key="`fc-${m.matrix_id}`" label="Закрыть принудительно" size="small"
                  severity="warn" text data-testid="btn-force-close"
                  @click.stop="forceClose(u, m)" />
        </template>
      </div>
      <p v-if="!l.unfinished.length" class="muted small">Незаполненных нет</p>
      <div class="actions" v-if="l.counts.open">
        <Button icon="pi pi-ban" label="Отменить незаполненные" size="small" severity="danger" text
                :loading="busy" data-testid="btn-cancel-launch"
                @click.stop="cancelLaunch(l)" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import Button from 'primevue/button'
import DatePicker from 'primevue/datepicker'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import MultiSelect from 'primevue/multiselect'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { useToast } from 'primevue/usetoast'
import { staffApi, reassessmentApi, type ReassessmentSummary, type LaunchProgress,
  type AssignmentProgressMatrix } from '../api/endpoints'
import { localIsoDate } from '../domain/date'
import { useAppConfirm } from '../composables/useAppConfirm'

const toast = useToast()
const confirmDialog = useAppConfirm()

const functionalGroup = ref<string | null>(null)
const orgUnitId = ref<number | null>(null)
const employeeIds = ref<number[]>([])
const dueDate = ref<Date | null>(null)
const busy = ref(false)
const preview = ref<ReassessmentSummary | null>(null)
const summary = ref<ReassessmentSummary | null>(null)
const launches = ref<LaunchProgress[]>([])
const openIds = reactive(new Set<number>())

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

/** тип запуска в общем списке — наравне с источником */
function kindLabel(kind: string): string {
  return ({ 'competency-reassessment': 'Переоценка компетенций',
            'peer-review': 'Оценка коллег' } as Record<string, string>)[kind] || kind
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
    await loadLaunches()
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

async function loadLaunches() {
  launches.value = await reassessmentApi.launches()
}

onMounted(async () => {
  loadLaunches().catch(() => undefined)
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
.launch-head { display: flex; gap: 10px; align-items: center; cursor: pointer; }
.launch-title { flex: 1; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.launch-body { margin-top: 10px; border-top: 1px solid #f1f5f9; padding-top: 8px; }
.group-row { display: flex; gap: 10px; align-items: center; padding: 4px 0; flex-wrap: wrap; }
.row-name { min-width: 180px; }
.pill { display: inline-block; background: #eef2ff; border-radius: 999px; padding: 2px 8px; margin-right: 4px; }
.actions { display: flex; gap: 10px; margin-top: 8px; }
.chev { color: #94a3b8; }
</style>
