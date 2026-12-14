<template>
  <!-- Мастер запуска переоценки (/admin/reassessment/new): «Кого оцениваем» →
       «Проверьте список» → карточка запуска. Шаг проверки показывает каждому
       кандидату, что произойдёт, — состав сессии либо причину с датой и ссылкой
       на место решения (change assessment-launch-linkage) -->
  <div class="wizard" data-testid="launch-wizard">
    <router-link to="/admin/reassessment" class="ulink back" data-testid="launch-back">← К запускам</router-link>
    <h2 style="margin:0 0 4px">Новый запуск переоценки</h2>
    <ol class="steps" data-testid="wizard-steps">
      <li :class="{ current: step === 1, done: step === 2 }">1. Кого оцениваем</li>
      <li :class="{ current: step === 2 }">2. Проверьте список</li>
      <li>3. Запуск создан</li>
    </ol>

    <!-- шаг 1: фильтры выборки -->
    <section v-if="step === 1" class="card" data-testid="wizard-step-1">
      <div class="filters">
        <Select v-model="functionalGroup" :options="functionalGroups" option-label="label"
                option-value="value" placeholder="Функциональная группа" show-clear
                data-testid="filter-group" />
        <Select v-model="orgUnitId" :options="orgOptions" option-label="label"
                option-value="value" placeholder="Подразделение" show-clear
                data-testid="filter-unit" />
        <span class="filter-field grow">
          <i class="pi pi-search" />
          <InputText v-model="q" placeholder="Сотрудник (фамилия)" class="w100" data-testid="filter-q"
                     @keyup.enter="show" />
        </span>
        <Button icon="pi pi-eye" label="Показать" :loading="busy" data-testid="btn-show" @click="show" />
      </div>
      <p class="muted small" style="margin: 6px 0 0">
        Выборка — активные сотрудники: укажите хотя бы одно условие (группа, подразделение, фамилия);
        условия пересекаются, фамилия ищется по подстроке.
      </p>
    </section>

    <!-- шаг 2: кандидаты и что произойдёт -->
    <section v-else class="card" data-testid="wizard-step-2">
      <h3 style="margin:0 0 8px">
        Проверьте список: запустятся <b data-testid="wizard-launch-count">{{ launchableCount }}</b>
        из {{ rows.length }}
      </h3>
      <p v-if="!rows.length" class="muted" data-testid="wizard-empty">
        По заданным фильтрам сотрудников нет. Вернитесь и измените выборку.
      </p>
      <AppTable v-else :value="rows" row-key="employee_id" size="small" :selectable="isSelectable"
                table-testid="wizard-rows" :selected-keys="selected" @toggle-key="toggleKey" @toggle-all="toggleAll">
        <Column header="Сотрудник" style="width: 220px">
          <template #body="{ data: r }">
            <b>{{ r.name }}</b>
            <div class="muted small">{{ r.org_unit || '—' }}</div>
          </template>
        </Column>
        <Column header="Что произойдёт">
          <template #body="{ data: r }">
            <!-- пропущен: причина с датой и ссылкой на место решения; галочки нет -->
            <template v-if="r.block">
              <LaunchBlockInfo :block="r.block" />
              <!-- назначенные без права — поимённо, как в отказе одиночного запуска -->
              <div v-if="r.block.code === 'no_executors' && noAssessorDetail(r)" class="muted small"
                   data-testid="wizard-no-assessor">
                назначенные не могут оценивать: {{ noAssessorDetail(r) }}
              </div>
            </template>
            <!-- создаётся сессия: самооценка и оценка по типам — кто оценивает -->
            <template v-else>
              <span v-for="p in r.parts" :key="`${p.stage}-${p.type_code}`" class="pill"
                    :class="{ 'pill-skip': p.verdict !== 'create' }">
                <template v-if="p.verdict === 'create'">
                  {{ p.stage === 'self' ? 'самооценка' : p.type_name }}
                  <span v-if="p.executors.length" class="muted"> · {{ executorNames(p.executors) }}</span>
                </template>
                <template v-else>{{ p.stage === 'self' ? 'самооценка' : p.type_name }}: {{ verdictLabel(p.verdict) }}</template>
              </span>
            </template>
          </template>
        </Column>
      </AppTable>

      <!-- незавершённые прежние запуски по этому скоупу — предупреждение со ссылками -->
      <Message v-if="preview?.previous_unfinished?.length" severity="warn" data-testid="previous-unfinished"
               style="margin-top: 10px">
        Незавершённые прежние запуски по этому скоупу (не блокируют):
        <router-link v-for="p in preview.previous_unfinished" :key="p.launch_id"
                     :to="`/admin/reassessment/${p.launch_id}`" class="ulink">
          запуск #{{ p.launch_id }} — открытых: {{ p.open_count }}
        </router-link>
      </Message>

      <!-- минимальный период обходит только администратор — причиной исключения -->
      <div v-if="hasMinPeriod" class="filters bypass-row" data-testid="bypass-row">
        <InputText v-model="bypassReason" class="grow" data-testid="bypass-reason"
                   placeholder="Причина запуска до срока (минимальный период не истёк)" />
        <Button icon="pi pi-refresh" label="Пересчитать" :loading="busy" data-testid="bypass-preview"
                @click="runPreview()" />
      </div>

      <div class="filters footer">
        <label class="deadline">Дедлайн запуска
          <DatePicker v-model="dueDate" date-format="yy-mm-dd" placeholder="не задан" data-testid="filter-due" />
        </label>
        <span class="grow" />
        <Button icon="pi pi-arrow-left" label="Назад" text data-testid="btn-back" @click="step = 1" />
        <Button icon="pi pi-play" :label="`Запустить ${launchableCount}`" :disabled="!launchableCount"
                :loading="busy" data-testid="btn-launch" @click="doLaunch" />
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import LaunchBlockInfo from './LaunchBlockInfo.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import DatePicker from 'primevue/datepicker'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import { useToast } from 'primevue/usetoast'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { reassessmentApi, staffApi, type LaunchPreviewRow } from '../api/endpoints'
import { localIsoDate } from '../domain/date'
import { useAppConfirm } from '../composables/useAppConfirm'

const router = useRouter()
const toast = useToast()
const confirmDialog = useAppConfirm()

const step = ref<1 | 2>(1)
const functionalGroup = ref<string | null>(null)
const orgUnitId = ref<number | null>(null)
const q = ref('')
const dueDate = ref<Date | null>(null)
/** причина административного исключения минимального периода: обходит период
 *  только администратору и остаётся следом на созданных сессиях */
const bypassReason = ref('')
const busy = ref(false)

const functionalGroups = ref<{ label: string; value: string }[]>([])
const orgOptions = ref<{ label: string; value: number }[]>([])

const preview = ref<Awaited<ReturnType<typeof reassessmentApi.preview>> | null>(null)
/** снятые оператором строки: у запускаемых есть галочка, у пропущенных её нет */
const unchecked = ref<Set<string>>(new Set())

/** подписи причин этапа — те же, что называла прежняя форма предпросмотра */
const VERDICT_LABELS: Record<string, string> = {
  'свежая оценка': 'свежая оценка',
  'уже открытое задание': 'уже открытое задание',
  'нет активной схемы': 'нет активной схемы скоупа',
  'оценщик не назначен': 'нет назначенного ответственного по типу',
}
function verdictLabel(verdict: string): string {
  return VERDICT_LABELS[verdict] || verdict
}
function executorNames(executors: { id: number; name: string }[]): string {
  return executors.map((e) => e.name).join(', ')
}
/** расшифровка причины «нет ответственного»: кто из назначенных по каким типам
 *  оценить не может — тот же список, что называет отказ одиночного запуска */
function noAssessorDetail(r: LaunchPreviewRow): string {
  return (preview.value?.no_assessor_details || {})[r.name] || ''
}

const rows = computed<LaunchPreviewRow[]>(() => preview.value?.rows || [])
/** выбраны запускаемые строки, кроме снятых оператором; пропущенные системой
 *  галочки не имеют (selectable) — в unchecked они не попадают */
const selected = computed(() => new Set(
  rows.value.filter((r) => r.create && !unchecked.value.has(String(r.employee_id)))
    .map((r) => String(r.employee_id))))
const isSelectable = (r: object) => (r as LaunchPreviewRow).create
function toggleKey(key: string) {
  const next = new Set(unchecked.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  unchecked.value = next
}
function toggleAll(checked: boolean) {
  unchecked.value = new Set(rows.value.filter((r) => r.create && !checked).map((r) => String(r.employee_id)))
}
const launchableCount = computed(() => selected.value.size)
const hasMinPeriod = computed(() => rows.value.some((r) => r.block?.code === 'min_period'))

function selection(employeeIds?: number[]) {
  return {
    functional_group: functionalGroup.value,
    org_unit_id: orgUnitId.value,
    q: q.value.trim() || null,
    employee_ids: employeeIds,
    due_date: dueDate.value ? localIsoDate(dueDate.value) : null,
    reason: bypassReason.value.trim() || null,
  }
}

async function runPreview(employeeIds?: number[]) {
  busy.value = true
  try {
    preview.value = await reassessmentApi.preview(selection(employeeIds))
  } catch { /* raise уже показал ошибку */ } finally {
    busy.value = false
  }
}

/** «Показать»: выбрать кандидатов по фильтрам и перейти к проверке списка */
async function show() {
  unchecked.value = new Set()
  await runPreview()
  if (preview.value) step.value = 2
}

async function doLaunch() {
  if (!preview.value) return
  const reason = bypassReason.value.trim()
  const ok = await confirmDialog.ask({
    header: 'Запустить переоценку?',
    message: `Кого: ${launchableCount.value} сотрудников получат сессии`
      + ` (пропущено: ${rows.value.length - launchableCount.value})`
      + `\nДедлайн: ${dueDate.value ? localIsoDate(dueDate.value) : 'без срока'}`
      + (reason ? `\nЗапуск до срока, причина: ${reason}` : ''),
    okLabel: 'Запустить',
  })
  if (ok === null) return
  busy.value = true
  try {
    // в запрос уходят все строки проверки, кроме снятых: пропущенные системой —
    // тоже, сервер пересчитает план и сохранит их пропуск в сводке запуска
    const ids = rows.value
      .filter((r) => r.block || selected.value.has(String(r.employee_id)))
      .map((r) => r.employee_id)
    const summary = await reassessmentApi.launch(selection(ids))
    toast.add({ severity: 'success', summary: `Запуск #${summary.launch_id} создан`, life: 4000 })
    if (summary.launch_id) await router.replace(`/admin/reassessment/${summary.launch_id}`)
  } catch { /* raise уже показал ошибку */ } finally {
    busy.value = false
  }
}

onMounted(async () => {
  try {
    const [employees, units] = await Promise.all([
      staffApi.listEmployees({ active: true }),
      staffApi.orgUnits(),
    ])
    functionalGroups.value = [...new Set(employees.map((e) => e.functional_group).filter(Boolean))]
      .map((g) => ({ label: g as string, value: g as string }))
    orgOptions.value = units.map((u) => ({ label: u.name, value: u.id }))
  } catch {
    toast.add({ severity: 'warn', summary: 'Не загрузились списки фильтров', life: 6000 })
  }
})
</script>

<style scoped>
.back { display: inline-block; margin-bottom: 8px; }
.steps { display: flex; gap: 18px; list-style: none; padding: 0; margin: 0 0 12px; font-size: .9rem; color: #64748b; }
.steps li.current { color: #1e293b; font-weight: 600; }
.steps li.done { color: #15803d; }
.steps li.done::after { content: ' ✓'; }
.card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px; background: #fff; }
.filters { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 10px; }
.filters .grow { min-width: 240px; flex: 1; }
.filter-field.grow { display: flex; align-items: center; gap: 6px;
  border: 1px solid #e2e8f0; border-radius: 8px; padding: 4px 8px; }
.w100 { width: 100%; }
.bypass-row { margin-top: 10px; }
.footer { margin: 12px 0 0; }
.deadline { display: flex; gap: 8px; align-items: center; font-size: .85rem; white-space: nowrap; }
.pill { display: inline-block; background: #eef2ff; border-radius: 999px; padding: 2px 8px; margin: 1px 4px 1px 0; }
.pill-skip { background: #f1f5f9; color: #475569; }
.ulink { color: #2563eb; text-decoration: none; margin-right: 8px; }
.ulink:hover { text-decoration: underline; }
.muted { color: #64748b; }
.small { font-size: 0.82rem; }
</style>
