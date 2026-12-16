<template>
  <!-- Мастер запуска переоценки (/admin/reassessment/new): «Кого оцениваем» →
       «Черновик запуска» → карточка запуска. Черновик (заказчик 16.12) — не
       «проверка списка», а рабочий список: дедлайн в шапке, точечное исключение/
       возврат/удаление строк, добавление сотрудника, выбор действующего
       ответственного на месте; запускаются только включённые строки.
       Черновик живёт в состоянии мастера — на сервер между сессиями не пишется -->
  <div class="wizard" data-testid="launch-wizard">
    <router-link to="/admin/reassessment" class="ulink back" data-testid="launch-back">← К запускам</router-link>
    <h2 style="margin:0 0 4px">Новый запуск переоценки</h2>
    <ol class="steps" data-testid="wizard-steps">
      <li :class="{ current: step === 1, done: step === 2 }">1. Кого оцениваем</li>
      <li :class="{ current: step === 2 }">2. Черновик запуска</li>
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

    <!-- шаг 2: черновик запуска -->
    <section v-else class="card" data-testid="wizard-step-2">
      <!-- шапка: дедлайн поднят наверх (заказчик 16.12: в списке из 100 человек
           он внизу теряется) -->
      <div class="filters draft-head">
        <h3 style="margin:0">
          Черновик запуска: запустятся <b data-testid="wizard-launch-count">{{ launchableCount }}</b>
          из {{ rows.length }}
        </h3>
        <span class="grow" />
        <label class="deadline">Дедлайн запуска
          <DatePicker v-model="dueDate" date-format="yy-mm-dd" placeholder="не задан" data-testid="filter-due" />
        </label>
      </div>
      <p v-if="!rows.length" class="muted" data-testid="wizard-empty">
        По заданным фильтрам сотрудников нет. Вернитесь и измените выборку.
      </p>
      <AppTable v-else :value="rows" row-key="employee_id" size="small" table-testid="wizard-rows"
                empty-text="Черновик пуст — вернитесь и измените выборку либо добавьте сотрудника">
        <template #filters>
          <!-- точечное добавление: любой активный сотрудник, независимо от фильтров шага 1 -->
          <!-- key по составу черновика: после «Убрать» Select показывал убранного выбранной строки -->
          <Select :key="draftIds.length" :model-value="null" :options="addable" option-label="full_name" option-value="id"
                  filter filter-placeholder="Фамилия" placeholder="Добавить сотрудника"
                  :loading="busy" data-testid="draft-add" @update:model-value="addEmployee" />
          <span class="muted small">Черновик настраивается на месте: исключайте, возвращайте,
            убирайте строки и меняйте ответственных — запустятся отмеченные «Запустится».</span>
        </template>
        <Column header="Сотрудник" sortable sort-field="name" style="width: 240px">
          <template #body="{ data: r }">
            <b>{{ r.name }}</b>
            <div class="muted small">{{ r.org_unit || '—' }} · {{ r.grade || '—' }}</div>
          </template>
        </Column>
        <Column header="Ответственные" style="min-width: 320px">
          <template #body="{ data: r }">
            <template v-for="p in r.parts" :key="`${p.stage}-${p.type_code}`">
              <!-- создаётся: действующий выбирается на месте среди способных
                   реестра версии (по умолчанию — кого назначит система) -->
              <div v-if="p.stage === 'manager' && p.verdict === 'create'" class="resp">
                <span class="type-name">{{ p.type_name }}:</span>
                <Select :model-value="responsibleOf(r, p)" :options="p.executors"
                        option-label="name" option-value="id" size="small"
                        :data-testid="`draft-responsible-${r.employee_id}-${p.type_code}`"
                        @update:model-value="(v: number | null) => chooseResponsible(r, p, v)" />
              </div>
              <!-- прочие этапы — состоянием (пропущен с причиной) -->
              <span v-else class="pill" :class="{ 'pill-skip': p.verdict !== 'create' }">
                {{ p.stage === 'self' ? 'самооценка' : p.type_name }}<template v-if="p.verdict !== 'create'">: {{ verdictLabel(p.verdict) }}</template>
              </span>
            </template>
            <span v-if="!r.parts.length" class="muted">—</span>
          </template>
        </Column>
        <Column header="Состояние" style="min-width: 220px">
          <template #body="{ data: r }">
            <!-- пропущен системой: причина с датой и ссылкой на место решения -->
            <template v-if="r.block">
              <LaunchBlockInfo :block="r.block" />
              <!-- назначенные без права — поимённо, как в отказе одиночного запуска -->
              <div v-if="r.block.code === 'no_executors' && noAssessorDetail(r)" class="muted small"
                   data-testid="wizard-no-assessor">
                назначенные не могут оценивать: {{ noAssessorDetail(r) }}
              </div>
            </template>
            <template v-else-if="isExcluded(r)">
              <span class="pill pill-skip">исключён оператором</span>
            </template>
            <span v-else-if="!r.create" class="muted small">пропущен (причины — по этапам)</span>
            <span v-else class="state-ok" :data-testid="`draft-state-${r.employee_id}`">запустится</span>
          </template>
        </Column>
        <!-- действия иконками с подсказкой (заказчик 16.12); колонка закреплена справа -->
        <Column header="Действия" style="width: 122px" frozen align-frozen="right">
          <template #body="{ data: r }">
            <Button v-if="canExclude(r)" icon="pi pi-minus-circle" text rounded size="small"
                    severity="warning" aria-label="Исключить"
                    v-tooltip.top="'Исключить из запуска'"
                    :data-testid="`draft-exclude-${r.employee_id}`" @click="exclude(r)" />
            <Button v-if="isExcluded(r)" icon="pi pi-undo" text rounded size="small"
                    aria-label="Вернуть" v-tooltip.top="'Вернуть в запуск'"
                    :data-testid="`draft-return-${r.employee_id}`" @click="include(r)" />
            <Button icon="pi pi-trash" text rounded size="small" severity="danger"
                    aria-label="Убрать" v-tooltip.top="'Убрать из черновика'"
                    :data-testid="`draft-remove-${r.employee_id}`" @click="removeRow(r)" />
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

      <!-- минимальный период обходит только администратор — причиной исключения;
           пересчёт идёт по текущему составу черновика -->
      <div v-if="hasMinPeriod" class="filters bypass-row" data-testid="bypass-row">
        <InputText v-model="bypassReason" class="grow" data-testid="bypass-reason"
                   placeholder="Причина запуска до срока (минимальный период не истёк)" />
        <Button icon="pi pi-refresh" label="Пересчитать" :loading="busy" data-testid="bypass-preview"
                @click="recalc" />
      </div>

      <div class="filters footer">
        <Button icon="pi pi-arrow-left" label="Назад" text data-testid="btn-back" @click="step = 1" />
        <span class="grow" />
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
import { useRoute, useRouter } from 'vue-router'
import { reassessmentApi, staffApi, type LaunchPreviewRow } from '../api/endpoints'
import { localIsoDate } from '../domain/date'
import { useAppConfirm } from '../composables/useAppConfirm'

const router = useRouter()
const route = useRoute()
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
/** все активные сотрудники — источник «Добавить сотрудника» (грузятся и для групп) */
const employees = ref<{ id: number; full_name: string }[]>([])

const preview = ref<Awaited<ReturnType<typeof reassessmentApi.preview>> | null>(null)
/** полный состав черновика: пересчёт, добавление и запуск идут по нему —
 *  фильтры шага 1 после «Показать» больше не участвуют (иначе вернули бы
 *  убранные строки) */
const draftIds = ref<number[]>([])
/** исключённые оператором строки черновика */
const excluded = ref<Set<string>>(new Set())
/** выбранные действующие: сотрудник × тип → ответственный; не выбранный тип
 *  получает того, кого назначит система */
const choices = ref<Record<string, Record<string, number>>>({})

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
/** расшифровка причины «нет ответственного»: кто из назначенных по каким типам
 *  оценить не может — тот же список, что называет отказ одиночного запуска */
function noAssessorDetail(r: LaunchPreviewRow): string {
  return (preview.value?.no_assessor_details || {})[r.name] || ''
}

const rows = computed<LaunchPreviewRow[]>(() => preview.value?.rows || [])
const isExcluded = (r: LaunchPreviewRow) => excluded.value.has(String(r.employee_id))
/** исключить из запуска может только строка, которую система запустила бы;
 *  заблокированная системой и так не идёт — у неё только «Убрать» */
const canExclude = (r: LaunchPreviewRow) => !r.block && r.create && !isExcluded(r)
const launchableCount = computed(() => rows.value.filter(canExclude).length)
const hasMinPeriod = computed(() => rows.value.some((r) => r.block?.code === 'min_period'))
/** кандидаты в «Добавить сотрудника» — активные, ещё не в черновике */
const addable = computed(() => employees.value.filter((e) => !draftIds.value.includes(e.id)))

/** действующий по умолчанию — кого назначит система (первый способный реестра) */
function responsibleOf(r: LaunchPreviewRow, p: LaunchPreviewRow['parts'][number]): number | null {
  return choices.value[String(r.employee_id)]?.[p.type_code as string]
    ?? p.executors[0]?.id ?? null
}
function chooseResponsible(r: LaunchPreviewRow, p: LaunchPreviewRow['parts'][number],
                           id: number | null) {
  if (!id) return
  const key = String(r.employee_id)
  choices.value = { ...choices.value,
                    [key]: { ...(choices.value[key] || {}), [p.type_code as string]: id } }
}

function step1Selection(employeeIds?: number[]) {
  return {
    functional_group: functionalGroup.value,
    org_unit_id: orgUnitId.value,
    q: q.value.trim() || null,
    employee_ids: employeeIds,
    due_date: dueDate.value ? localIsoDate(dueDate.value) : null,
    reason: bypassReason.value.trim() || null,
  }
}
/** тело для пересчёта/добавления/запуска: черновик задаётся самим списком,
 *  фильтры шага 1 выключены — иначе они вернули бы убранные строки */
function draftSelection(employeeIds: number[]) {
  return {
    functional_group: null,
    org_unit_id: null,
    q: null,
    employee_ids: employeeIds,
    due_date: dueDate.value ? localIsoDate(dueDate.value) : null,
    reason: bypassReason.value.trim() || null,
  }
}

async function runPreview(body: ReturnType<typeof step1Selection>) {
  busy.value = true
  try {
    preview.value = await reassessmentApi.preview(body)
  } catch { /* raise уже показал ошибку */ } finally {
    busy.value = false
  }
}

/** «Показать»: выбрать кандидатов по фильтрам и открыть черновик; все строки —
 *  состав черновика, включены те, кого система запустит */
async function show() {
  excluded.value = new Set()
  choices.value = {}
  await runPreview(step1Selection())
  if (preview.value) {
    draftIds.value = rows.value.map((r) => r.employee_id)
    step.value = 2
  }
}

/** добавление точечным поиском: превью по одному сотруднику, строка — в черновик */
async function addEmployee(id: unknown) {
  const eid = Number(id)
  if (!eid || draftIds.value.includes(eid)) return
  busy.value = true
  try {
    const res = await reassessmentApi.preview(draftSelection([eid]))
    draftIds.value = [...draftIds.value, eid]
    preview.value = { ...(preview.value as NonNullable<typeof preview.value>),
                      rows: [...rows.value, ...(res.rows || [])] }
  } catch { /* raise уже показал ошибку */ } finally {
    busy.value = false
  }
}

/** «Убрать» — из черновика вовсе; план строки независим, пересчёт не нужен */
function removeRow(r: LaunchPreviewRow) {
  draftIds.value = draftIds.value.filter((x) => x !== r.employee_id)
  preview.value = preview.value
    ? { ...preview.value, rows: rows.value.filter((x) => x.employee_id !== r.employee_id) }
    : null
}
function exclude(r: LaunchPreviewRow) {
  excluded.value = new Set([...excluded.value, String(r.employee_id)])
}
function include(r: LaunchPreviewRow) {
  const next = new Set(excluded.value)
  next.delete(String(r.employee_id))
  excluded.value = next
}

/** «Пересчитать»: полный пересчёт по текущему составу черновика (причина
 *  административного обхода периода уходит на сервер) */
function recalc() {
  return runPreview(draftSelection(draftIds.value))
}

/** тело запуска: включённые строки — каждая с выбранным действующим по каждому
 *  типу (выбор — в params запуска и аудит); заблокированные системой строки тоже
 *  уходят — сервер пересчитает план и сохранит их пропуск в сводке запуска
 *  (карточка: «пропущенные при запуске»); «Исключить» и «Убрать» — убирают */
function launchBody() {
  const included = new Set(rows.value.filter(canExclude).map((r) => String(r.employee_id)))
  const ids = rows.value.filter((r) => r.block || included.has(String(r.employee_id)))
    .map((r) => r.employee_id)
  return {
    ...draftSelection(ids),
    responsibles: rows.value.filter((r) => included.has(String(r.employee_id)))
      .flatMap((r) => r.parts
        .filter((p) => p.stage === 'manager' && p.verdict === 'create')
        .map((p) => ({ employee_id: r.employee_id, type_code: p.type_code as string,
                       responsible_id: responsibleOf(r, p) as number }))),
  }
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
    const summary = await reassessmentApi.launch(launchBody())
    toast.add({ severity: 'success', summary: `Запуск #${summary.launch_id} создан`, life: 4000 })
    if (summary.launch_id) await router.replace(`/admin/reassessment/${summary.launch_id}`)
  } catch { /* raise уже показал ошибку */ } finally {
    busy.value = false
  }
}

onMounted(async () => {
  try {
    const [emps, units] = await Promise.all([
      staffApi.listEmployees({ active: true }),
      staffApi.orgUnits(),
    ])
    employees.value = emps.map((e) => ({ id: e.id, full_name: e.full_name }))
    functionalGroups.value = [...new Set(emps.map((e) => e.functional_group).filter(Boolean))]
      .map((g) => ({ label: g as string, value: g as string }))
    orgOptions.value = units.map((u) => ({ label: u.name, value: u.id }))
  } catch {
    toast.add({ severity: 'warn', summary: 'Не загрузились списки фильтров', life: 6000 })
  }
  // «Повторить запуск»: черновик — сотрудники прежнего запуска, без дедлайна и
  // обойдённых причин; дальше обычный путь до «Запустить» (реактивации нет)
  const repeatId = Number(route.query.repeat)
  if (repeatId) {
    busy.value = true
    try {
      const card = await reassessmentApi.launchCard(repeatId)
      draftIds.value = card.employee_ids
      await runPreview(draftSelection(draftIds.value))
      if (preview.value) step.value = 2
    } catch { /* raise уже показал ошибку; остаёмся на шаге 1 */ } finally {
      busy.value = false
    }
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
.draft-head .grow { min-width: 40px; }
.filter-field.grow { display: flex; align-items: center; gap: 6px;
  border: 1px solid #e2e8f0; border-radius: 8px; padding: 4px 8px; }
.w100 { width: 100%; }
.bypass-row { margin-top: 10px; }
.footer { margin: 12px 0 0; }
.deadline { display: flex; gap: 8px; align-items: center; font-size: .85rem; white-space: nowrap; }
.resp { display: flex; gap: 6px; align-items: center; margin: 2px 0; }
.type-name { min-width: 90px; font-size: .85rem; }
.pill { display: inline-block; background: #eef2ff; border-radius: 999px; padding: 2px 8px; margin: 1px 4px 1px 0; }
.pill-skip { background: #f1f5f9; color: #475569; }
.state-ok { color: #15803d; font-weight: 600; }
.ulink { color: #2563eb; text-decoration: none; margin-right: 8px; }
.ulink:hover { text-decoration: underline; }
.muted { color: #64748b; }
.small { font-size: 0.82rem; }
</style>
