<template>
  <!-- Мастер запуска переоценки (/admin/reassessment/new): «Кого оцениваем» →
       «Черновик запуска» → карточка запуска. Черновик (заказчик 16.12) — рабочий
       список, который живёт на сервере: автосохранение каждой правки (дебаунс +
       сброс перед уходом), возобновление по /new?draft=ID, «Черновик #N» в списке
       запусков. Ссылки из черновика — в соседней вкладке: контекст не теряется -->
  <div class="wizard" data-testid="launch-wizard">
    <!-- тропа страницы — в каркасе («Perf Review › Запуски › <подпись>»), подпись
         черновика ниже (watch draftId) -->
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
        <OrgUnitTreeSelect v-model="orgUnitId" testid="filter-unit" />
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
      <!-- параметры запуска под заголовком (заказчик 16.12: срок — labelled-поле,
           не затерянная подпись; счётчик и состояние черновика рядом) -->
      <div class="draft-params" data-testid="draft-params">
        <div class="param">
          <label class="param-label" for="wizard-due-input">Срок выполнения</label>
          <DatePicker input-id="wizard-due-input" v-model="dueDate" date-format="yy-mm-dd"
                      placeholder="не задан" data-testid="filter-due" />
          <div class="muted small">проставляется всем заданиям запуска; необязателен</div>
        </div>
        <div class="param">
          <span class="param-label">Запустятся</span>
          <div class="param-value"><b data-testid="wizard-launch-count">{{ launchableCount }}</b> из {{ rows.length }}</div>
        </div>
        <div class="param">
          <span class="param-label">Черновик</span>
          <div class="param-value" :class="{ 'save-error': saveState === 'error' }"
               data-testid="draft-save-state">{{ saveLabel }}</div>
        </div>
      </div>
      <!-- не включённые системой (заказчик 16.12: чистый черновик) — подсвечены над
           таблицей: кто и почему, с путём административного решения -->
      <DraftSkippedList v-if="skipped.length" :rows="skipped" :busy="busy" :recalc="!hasMinPeriod"
                        @recalc="recalc" />
      <p v-if="!rows.length && !skipped.length" class="muted" data-testid="wizard-empty">
        По заданным фильтрам сотрудников нет. Вернитесь и измените выборку.
      </p>
      <AppTable v-else attention-exempt="состав: состав черновика запуска — сотрудников добавляют и убирают до запуска, у строки нет «закрыто»"
                :value="rows" row-key="employee_id" size="small" table-testid="wizard-rows"
                empty-text="Черновик пуст — вернитесь и измените выборку либо добавьте сотрудника">
        <template #filters>
          <!-- добавление сотрудников — модалкой с фильтрами по оргструктуре; действие
               подписано: голый «+» в ряду фильтров непонятен и на 1280 переносился один -->
          <Button icon="pi pi-plus" label="Добавить сотрудников" outlined size="small"
                  severity="secondary" data-testid="draft-add" @click="openAddDialog" />
          <span class="muted small draft-hint">Исключайте, возвращайте, убирайте строки
            и меняйте ответственных — запустятся строки «запустится».</span>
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
        <Column header="Состояние" style="min-width: 160px">
          <template #body="{ data: r }">
            <!-- в таблице только те, кого система запустит (чистый черновик): состояние
                 одно — запустится либо исключён оператором -->
            <span v-if="isExcluded(r)" class="pill pill-skip">исключён оператором</span>
            <span v-else class="state-ok" :data-testid="`draft-state-${r.employee_id}`">запустится</span>
          </template>
        </Column>
        <!-- действия иконками с подсказкой (заказчик 16.12); колонка закреплена справа -->
        <Column header="Действия" style="width: 122px" frozen align-frozen="right">
          <template #body="{ data: r }">
            <Button v-if="!isExcluded(r)" icon="pi pi-minus-circle" text rounded size="small"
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

      <!-- незавершённые прежние запуски по этому скоупу — предупреждение (запуск не
           блокирует) с именами сотрудников черновика, у которых там незавершённая
           работа; ссылки — в соседней вкладке, из черновика не уводят (заказчик 16.12) -->
      <Message v-if="preview?.previous_unfinished?.length" severity="warn" data-testid="previous-unfinished"
               style="margin-top: 10px">
        Незавершённые прежние запуски по этому скоупу (не блокируют):
        <span v-for="p in preview.previous_unfinished" :key="p.launch_id" class="unfinished">
          <a :href="launchHref(p.launch_id)" target="_blank" rel="noopener" class="ulink">
            запуск #{{ p.launch_id }} — открытых: {{ p.open_count }}</a>
          <span v-if="namesOf(p).length" class="unfinished-names">· {{ namesOf(p).join(', ') }}</span>
        </span>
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

    <!-- добавление сотрудников: по оргструктуре, группе, должности, ФИО; кандидаты —
         только те, кого система запустит (заказчик 16.12) -->
    <DraftAddEmployeeDialog v-model:visible="addDialogVisible" :employees="addEmployees"
                            :draft-ids="draftIds" :busy="busy"
                            :skipped="addSkipped" :loading="addLoading"
                            @add="addEmployee" />
  </div>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import OrgUnitTreeSelect from './OrgUnitTreeSelect.vue'
import DraftAddEmployeeDialog from './DraftAddEmployeeDialog.vue'
import DraftSkippedList from './DraftSkippedList.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import DatePicker from 'primevue/datepicker'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import { useToast } from 'primevue/usetoast'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter,
         type RouteLocationNormalized } from 'vue-router'
import { reassessmentApi, staffApi, type Employee, type LaunchDraftBody,
         type LaunchPreviewRow } from '../api/endpoints'
import { VERDICT_LABELS, isLaunchable } from '../domain/launchDraft'
import { localDate, localIsoDate } from '../domain/date'
import { useAppConfirm } from '../composables/useAppConfirm'
import { usePageLabel } from '../composables/usePageLabel'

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
/** подразделения деревом — для модалки добавления; опции шага 1 — плоский список */
/** все активные сотрудники со всеми полями — источник модалки добавления */
const employees = ref<Employee[]>([])

const preview = ref<Awaited<ReturnType<typeof reassessmentApi.preview>> | null>(null)
/** исключённые оператором строки черновика */
const excluded = ref<Set<string>>(new Set())
/** выбранные действующие: сотрудник × тип → ответственный; не выбранный тип
 *  получает того, кого назначит система */
const choices = ref<Record<string, Record<string, number>>>({})

// --- черновик на сервере: id и состояние автосохранения (заказчик 16.12:
//     «черновик должен иметь возможность сохраняться») ---
const draftId = ref<number | null>(null)
// подпись страницы для крошек каркаса: «Черновик #N» после создания/возобновления,
// «Новый запуск» — пока черновика нет
const pageLabel = usePageLabel()
watch(draftId, (id) => pageLabel.set(id !== null ? `Черновик #${id}` : 'Новый запуск'),
      { immediate: true })
const addDialogVisible = ref(false)
/** окно добавления: кандидаты — только те, кого система запустит; список считается
 *  предпросмотром при каждом открытии (запускаемость меняется: сессии закрываются,
 *  ответственные назначаются) */
const addLoading = ref(false)
const addLaunchable = ref(new Set<number>())
const addSkipped = ref<LaunchPreviewRow[]>([])
const addEmployees = computed(() => employees.value.filter((e) => addLaunchable.value.has(e.id)))
const saveState = ref<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle')
const savedAt = ref<Date | null>(null)

const saveLabel = computed(() => {
  if (saveState.value === 'dirty' || saveState.value === 'saving') return 'Сохранение…'
  if (saveState.value === 'error') return 'Не сохранено'
  if (saveState.value === 'saved' && savedAt.value) {
    return `Сохранено в ${savedAt.value.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
  }
  return '—'
})

const launchHref = (id: number) => router.resolve(`/admin/reassessment/${id}`).href

/** чистый черновик (заказчик 16.12): таблица — только те, кого система запустит;
 *  прочие строки предпросмотра — «Не включены» (DraftSkippedList) */
const allRows = computed<LaunchPreviewRow[]>(() => preview.value?.rows || [])
const rows = computed<LaunchPreviewRow[]>(() => allRows.value.filter(isLaunchable))
const skipped = computed<LaunchPreviewRow[]>(() => allRows.value.filter((r) => !isLaunchable(r)))
/** состав черновика двумя списками — так он и хранится на сервере: строки таблицы
 *  (сервер проверяет, что каждого запустит) и не включённые (для показа причин и
 *  пересчёта); пересчёт, добавление и запуск идут по ним, фильтры шага 1 после
 *  «Показать» не участвуют (иначе вернули бы убранные строки) */
const draftIds = computed(() => rows.value.map((r) => r.employee_id))
const skippedIds = computed(() => skipped.value.map((r) => r.employee_id))
const isExcluded = (r: LaunchPreviewRow) => excluded.value.has(String(r.employee_id))
const launchableCount = computed(() => rows.value.filter((r) => !isExcluded(r)).length)
const hasMinPeriod = computed(() => skipped.value.some((r) => r.block?.code === 'min_period'))

/** сотрудник с незавершённой работой в прежнем запуске — по имени строки черновика */
type Unfinished = NonNullable<Awaited<ReturnType<typeof reassessmentApi.preview>>['previous_unfinished']>[number]
function namesOf(p: Unfinished): string[] {
  return p.employee_ids.map((id) => allRows.value.find((r) => r.employee_id === id)?.name || '')
}
/** подписи причин этапа — те же, что называла прежняя форма предпросмотра */
function verdictLabel(verdict: string): string {
  return VERDICT_LABELS[verdict] || verdict
}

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
  scheduleSave()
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

// --- автосохранение черновика: дебаунс правок, сброс перед уходом (заказчик
//     16.12: «в любой момент всё, что я натыкал, может сброситься») ---
let saveTimer: ReturnType<typeof setTimeout> | undefined
let saveChain: Promise<void> = Promise.resolve()
/** есть правки, которых сервер ещё не видел */
const dirty = ref(false)

/** тело сохранения: выборка шага 1 + настройки строк (черновик возобновляется
 *  ровно в том виде, в каком оставлен) */
function draftBody(): LaunchDraftBody {
  return {
    selection: {
      functional_group: functionalGroup.value,
      org_unit_id: orgUnitId.value,
      q: q.value.trim() || null,
      employee_ids: [...draftIds.value],
      due_date: dueDate.value ? localIsoDate(dueDate.value) : null,
      reason: bypassReason.value.trim() || null,
    },
    skipped_ids: [...skippedIds.value],
    excluded: [...excluded.value].map(Number).sort((a, b) => a - b),
    responsibles: Object.entries(choices.value).flatMap(([eid, byType]) =>
      Object.entries(byType).map(([typeCode, rid]) =>
        ({ employee_id: Number(eid), type_code: typeCode, responsible_id: rid }))),
  }
}

/** восстановление черновика: выставление сохранённых полей — не правка,
 *  сохранение не запускает */
let restoring = false

/** правка с содержимым создаёт черновик; у существующего сохраняется и правка
 *  без состава (срок/причина у пустого черновика) */
function scheduleSave() {
  if (restoring || (!draftIds.value.length && draftId.value === null)) return
  dirty.value = true
  saveState.value = 'dirty'
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => { void flushSave() }, 600)
}

/** немедленное сохранение накопленного: последовательные вызовы не гоняются */
async function flushSave(): Promise<void> {
  clearTimeout(saveTimer)
  const run = async () => {
    if (!dirty.value || (!draftIds.value.length && draftId.value === null)) return
    saveState.value = 'saving'
    const body = draftBody()
    try {
      if (draftId.value === null) {
        const id = (await reassessmentApi.createDraft(body)).id
        draftId.value = id
        // адрес называет черновик: перезагрузка страницы открывает его же,
        // а не пустой мастер (заказчик 16.12: «всё может сброситься»)
        await nameDraftInAddress(id)
      } else {
        await reassessmentApi.saveDraft(draftId.value, body)
      }
      dirty.value = false
      saveState.value = 'saved'
      savedAt.value = new Date()
    } catch {
      // raise уже показал ошибку; индикатор честно говорит «Не сохранено» —
      // следующая правка повторит попытку, правки не теряются молча
      saveState.value = 'error'
    }
  }
  saveChain = saveChain.then(run, run)
  await saveChain
}

// --- мастер закрыт — адрес не его: поздний ответ сервера не делает router.replace.
//     Иначе replace внутри leave-guard'а (здесь его вызывает уход с несохранённой первой
//     правкой) отменял уход — уходить приходилось дважды, а после ухода replace вписывал
//     ?draft=N в чужой адрес либо уводил на карточку запуска. Закрытие — с началом ухода
//     (другой раздел приложения — leave; соседняя вкладка или список админки — update
//     того же роут-рекорда) либо размонтирование; уход не состоялся — мастер снова открыт ---
let closed = false
let awayTo: RouteLocationNormalized | null = null
const namesWizard = (r: RouteLocationNormalized) =>
  r.params.section === 'reassessment' && r.params.id === 'new'
/** уход не состоялся — отменён гвардом (afterEach с неудачей) или упал исключением в
 *  нём (onError): по той же навигации, иначе отменённый уход соседней навигацией
 *  открыл бы мастера, пока та ещё в полёте */
function reopen(to: RouteLocationNormalized) {
  if (to === awayTo) { closed = false; awayTo = null }
}
const offAfterEach = router.afterEach((to, _from, failure) => { if (failure) reopen(to) })
const offOnError = router.onError((_error, to) => reopen(to))

/** адрес называет черновик (перезагрузка открывает его же) — пока мастер открыт */
function nameDraftInAddress(id: number) {
  return closed ? undefined : router.replace({ query: { ...route.query, draft: String(id) } })
}

// уход из мастера (включая крошку «Запуски») дожидается сохранения
onBeforeRouteLeave(async (to) => { closed = true; awayTo = to; await flushSave() })
onBeforeRouteUpdate((to) => { closed = !namesWizard(to); awayTo = closed ? to : null })
function onBeforeUnload() { void flushSave() }
onMounted(() => window.addEventListener('beforeunload', onBeforeUnload))
onUnmounted(() => {
  offAfterEach()
  offOnError()
  closed = true
  window.removeEventListener('beforeunload', onBeforeUnload)
  clearTimeout(saveTimer)
})

// срок и причина — сохраняются каждой правкой, как и состав
watch(dueDate, () => scheduleSave())
watch(bypassReason, () => scheduleSave())

/** «Показать»: выбрать кандидатов по фильтрам и открыть черновик; все строки —
 *  состав черновика, включены те, кого система запустит. У существующего
 *  черновика пересборка роняет настройки строк — подтверждается явно */
async function show() {
  if (draftId.value !== null) {
    const ok = await confirmDialog.ask({
      header: 'Пересобрать черновик по фильтрам?',
      message: 'Состав будет собран заново по фильтрам выборки. '
        + 'Настройки строк будут сброшены: исключения и выбранные ответственные очистятся.',
      okLabel: 'Пересобрать',
    })
    if (ok === null) return
  }
  excluded.value = new Set()
  choices.value = {}
  await runPreview(step1Selection())
  if (preview.value) {
    step.value = 2
    scheduleSave()
  }
}

/** окно добавления: перед показом — кого из активных вне черновика система запустит
 *  (запускаемость меняется: сессии закрываются, ответственные назначаются) */
async function openAddDialog() {
  addDialogVisible.value = true
  addLoading.value = true
  const outside = employees.value.map((e) => e.id)
    .filter((id) => !allRows.value.some((r) => r.employee_id === id))
  try {
    const res = await reassessmentApi.preview(draftSelection(outside))
    addLaunchable.value = new Set((res.rows || []).filter(isLaunchable).map((r) => r.employee_id))
    addSkipped.value = (res.rows || []).filter((r) => !isLaunchable(r))
  } catch { /* raise уже показал ошибку */ } finally {
    addLoading.value = false
  }
}

/** добавление из модалки: превью по одному сотруднику, строка — в черновик. Окно
 *  предлагает только запускаемых; ставшего незапускаемым между списком и кликом
 *  строка покажет «Не включены», а не молча исчезнет */
async function addEmployee(id: number) {
  if (!id || allRows.value.some((r) => r.employee_id === id)) return
  busy.value = true
  try {
    const res = await reassessmentApi.preview(draftSelection([id]))
    preview.value = preview.value
      ? { ...preview.value, rows: [...allRows.value, ...(res.rows || [])] }
      : res
    scheduleSave()
  } catch { /* raise уже показал ошибку */ } finally {
    busy.value = false
  }
}

/** «Убрать» — из черновика вовсе; план строки независим, пересчёт не нужен */
function removeRow(r: LaunchPreviewRow) {
  preview.value = preview.value
    ? { ...preview.value, rows: allRows.value.filter((x) => x.employee_id !== r.employee_id) }
    : null
  scheduleSave()
}
function exclude(r: LaunchPreviewRow) {
  excluded.value = new Set([...excluded.value, String(r.employee_id)])
  scheduleSave()
}
function include(r: LaunchPreviewRow) {
  const next = new Set(excluded.value)
  next.delete(String(r.employee_id))
  excluded.value = next
  scheduleSave()
}

/** «Пересчитать»: полный пересчёт по обоим спискам черновика — строкам и не
 *  включённым (ставший запускаемым вернётся в таблицу); причина административного
 *  обхода периода уходит на сервер */
function recalc() {
  return runPreview(draftSelection([...draftIds.value, ...skippedIds.value]))
}

/** тело запуска: включённые строки — каждая с выбранным действующим по каждому
 *  типу (выбор — в params запуска и аудит); исключённые оператором и не включённые
 *  системой не уходят; существующий черновик конвертируется (draft_id — тот же
 *  launch_id) */
function launchBody() {
  const included = rows.value.filter((r) => !isExcluded(r))
  return {
    ...draftSelection(included.map((r) => r.employee_id)),
    ...(draftId.value !== null && { draft_id: draftId.value }),
    responsibles: included.flatMap((r) => r.parts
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
      + ` (исключено оператором: ${rows.value.length - launchableCount.value})`
      + `\nДедлайн: ${dueDate.value ? localIsoDate(dueDate.value) : 'без срока'}`
      + (reason ? `\nЗапуск до срока, причина: ${reason}` : ''),
    okLabel: 'Запустить',
  })
  if (ok === null) return
  busy.value = true
  try {
    // последняя правка уходит до запуска: конвертируется актуальный черновик;
    // не сохранился — запуск не идёт (ошибка уже показана, черновик не потерян)
    await flushSave()
    if (saveState.value === 'error') return
    const summary = await reassessmentApi.launch(launchBody())
    toast.add({ severity: 'success', summary: `Запуск #${summary.launch_id} создан`, life: 4000 })
    // черновик сконвертирован — незачем сохранять его при уходе с карточки
    clearTimeout(saveTimer)
    dirty.value = false
    draftId.value = null
    if (!closed) await router.replace(`/admin/reassessment/${summary.launch_id}`)
  } catch { /* raise уже показал ошибку */ } finally {
    busy.value = false
  }
}

/** возобновление черновика (/new?draft=ID): поля шага 1 из выборки, строки —
 *  из состава, настройки строк — из сохранённого; правки на месте не помечаются.
 *  Состав пересчитывается по актуальным данным: ставший запускаемым вернётся в
 *  таблицу, переставший — уйдёт в «Не включены»; изменившееся деление сохраняется */
async function resumeDraft(id: number) {
  busy.value = true
  restoring = true
  let resplit = false
  const sameSet = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x))
  try {
    const card = await reassessmentApi.launchCard(id)
    if (card.status !== 'draft') return // уже запущен — открываем пустой шаг 1
    draftId.value = card.id
    functionalGroup.value = card.selection?.functional_group ?? null
    orgUnitId.value = card.selection?.org_unit_id ?? null
    q.value = card.selection?.q ?? ''
    dueDate.value = card.selection?.due_date ? localDate(card.selection.due_date) : null
    bypassReason.value = card.selection?.reason ?? ''
    // оба списка черновика: строки таблицы (с исключёнными — их можно вернуть)
    // и не включённые системой
    const saved = [...(card.selection?.employee_ids ?? card.employee_ids),
                   ...(card.skipped_ids || [])]
    await runPreview(draftSelection(saved))
    excluded.value = new Set((card.excluded || []).filter((x) => draftIds.value.includes(x)).map(String))
    // выбранные действующие — только для живых строк состава
    const live = new Set(rows.value.map((r) => String(r.employee_id)))
    const restored: Record<string, Record<string, number>> = {}
    for (const r of card.responsibles || []) {
      if (!live.has(String(r.employee_id))) continue
      restored[String(r.employee_id)] = { ...(restored[String(r.employee_id)] || {}),
                                          [r.type_code]: r.responsible_id }
    }
    choices.value = restored
    if (preview.value) {
      step.value = 2
      resplit = !sameSet(card.selection?.employee_ids ?? card.employee_ids, draftIds.value)
    }
  } catch { /* raise уже показал ошибку; остаёмся на шаге 1 */ } finally {
    restoring = false
    busy.value = false
  }
  if (resplit) scheduleSave()
}

onMounted(async () => {
  try {
    const emps = await staffApi.listEmployees({ active: true })
    employees.value = emps
    functionalGroups.value = [...new Set(emps.map((e) => e.functional_group).filter(Boolean))]
      .map((g) => ({ label: g as string, value: g as string }))
  } catch { /* raise уже показал ошибку — вторым каналом не дублируем */ }
  const resumeId = Number(route.query.draft)
  if (resumeId) await resumeDraft(resumeId)
})
</script>

<style scoped>
.draft-hint { flex: 1; min-width: 260px; }
.steps { display: flex; gap: 18px; list-style: none; padding: 0; margin: 0 0 12px; font-size: .9rem; color: var(--t-text-subtle); }
.steps li.current { color: var(--t-text-2); font-weight: 600; }
.steps li.done { color: var(--t-success-strong); }
.steps li.done::after { content: ' ✓'; }
.card { border: 1px solid var(--t-border); border-radius: 10px; padding: 12px; background: var(--t-surface); }
.draft-params { display: flex; gap: 28px; flex-wrap: wrap; align-items: flex-start; margin-bottom: 12px; }
.param { display: flex; flex-direction: column; gap: 3px; }
.param-label { font-size: .78rem; color: var(--t-text-subtle); }
.param-value { font-size: 1rem; min-height: 2.2rem; display: flex; align-items: center; }
.save-error { color: var(--t-danger-strong); font-weight: 600; }
.filters { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 10px; }
.filters .grow { min-width: 240px; flex: 1; }
.filter-field.grow { display: flex; align-items: center; gap: 6px;
  border: 1px solid var(--t-border); border-radius: 8px; padding: 4px 8px; }
.w100 { width: 100%; }
.bypass-row { margin-top: 10px; }
.footer { margin: 12px 0 0; }
.resp { display: flex; gap: 6px; align-items: center; margin: 2px 0; }
.type-name { min-width: 90px; font-size: .85rem; }
.pill { display: inline-block; background: var(--t-primary-tint); border-radius: 999px; padding: 2px 8px; margin: 1px 4px 1px 0; }
.pill-skip { background: var(--t-surface-alt); color: var(--t-text-muted); }
.state-ok { color: var(--t-success-strong); font-weight: 600; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.previous-unfinished .ulink { margin-right: 4px; }
.unfinished { margin-right: 12px; }
.unfinished-names { color: var(--t-warn-strong); }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>
