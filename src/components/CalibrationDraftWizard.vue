<template>
  <!-- Мастер калибровки «Состав → Параметры → Проверка → Запуск» (change
       calibration-session-management). Черновик — сохраняемая сущность (Ф4):
       автосохранение каждой правки, черновик открывается на подтверждённом
       этапе (К.1), возврат назад — явным действием (клик по пройденному шагу
       тропы). Маршрут — /calibration/drafts/:id/:step (в отчёте контроллеру). -->
  <div class="wizard" data-testid="calibration-draft-wizard">
    <div class="wizard-head">
      <h2 style="margin:0">{{ draft ? draft.title : 'Черновик калибровки' }}</h2>
      <!-- индикатор автосохранения (Ф4) — состояние честное: правки не теряются молча -->
      <span class="save-state" :class="{ 'save-error': saveState === 'error' }"
            data-testid="draft-save-state">{{ saveLabel }}</span>
    </div>

    <!-- тропа этапов — только у загруженного черновика: пройденный кликабелен
         (возврат назад — явное действие), непройденный — вперёд только
         кнопками-подтверждениями (К.1) -->
    <ol v-if="draft" class="steps" data-testid="draft-steps">
      <li v-for="(s, i) in CALIB_STEPS" :key="s"
          :class="{ current: step === s, done: stepIndex(step) > i }"
          :data-testid="`draft-step-${s}`">
        <button v-if="stepIndex(step) > i" type="button" class="step-link"
                :aria-label="`Вернуться к этапу «${STEP_LABELS[s]}»`"
                @click="goBack(s)">
          {{ i + 1 }}. {{ STEP_LABELS[s] }}
        </button>
        <template v-else>{{ i + 1 }}. {{ STEP_LABELS[s] }}</template>
      </li>
    </ol>

    <div v-if="loading" class="muted" data-testid="draft-loading">Загрузка черновика…</div>
    <!-- черновик не найден или недоступен: причина уже в общем канале ошибок,
         здесь — выход (К5: пустое состояние называет действие) -->
    <Message v-else-if="!draft" severity="warn" :closable="false" data-testid="draft-missing">
      Черновик не найден или у вас нет права калибровок на него.
      <RouterLink to="/calibration" class="ulink">К списку калибровок</RouterLink>
    </Message>
    <template v-else-if="draft">
      <!-- запущенный черновик правки не принимает: ступень «Запуск» показывает сессии -->
      <CalibrationDraftComposition v-if="step === 'composition' && !draft.launched_at"
                                   :draft-id="draft.id"
                                   v-model:buckets="buckets" v-model:excluded="excluded"
                                   :employees="employees" :users="users"
                                   @recompute="recompute" />
      <CalibrationDraftParams v-else-if="step === 'params' && !draft.launched_at"
                              ref="paramsEl" v-model:buckets="buckets"
                              :users="users" :type-options="typeOptions" />
      <CalibrationDraftCheck v-else-if="step === 'check'"
                             :check="check"
                             @show-employees="showEmployees"
                             @exclude-employees="excludeEmployees"
                             @goto-params="goForward('params')" />

      <!-- ступень «Запуск»: подтверждение называет «кого и сколько» (спека 3.3);
           после запуска — созданные сессии ссылками (К.5) -->
      <div v-else class="launch-step" data-testid="draft-launch">
        <template v-if="!draft.launched_at">
          <Message severity="info" :sticky="true" data-testid="draft-launch-preview">
            К запуску: <b>{{ buckets.length }}</b> сессий,
            <b>{{ employeeCount }}</b> сотрудников,
            <b>{{ participantCount }}</b> участников — им уйдут приглашения с датой.
            Сессии откроются сами в назначенные дату и время.
          </Message>
        </template>
        <template v-else>
          <Message severity="success" :sticky="true">
            Черновик запущен — бакеты стали сессиями «Запланирована».
          </Message>
          <ul class="session-links" data-testid="draft-launch-sessions">
            <li v-for="s in draft.sessions" :key="s.id">
              <RouterLink :to="`/calibration/${s.id}`" class="ulink">
                {{ s.title || `Сессия #${s.id}` }}
              </RouterLink>
            </li>
          </ul>
        </template>
      </div>

      <!-- кнопки-цели (К.4): вперёд только через подтверждение этапа -->
      <div class="footer">
        <Button v-if="step === 'composition' && !draft.launched_at" icon="pi pi-arrow-right"
                label="К параметрам" data-testid="draft-next-params" @click="goForward('params')" />
        <Button v-if="step === 'params' && !draft.launched_at" icon="pi pi-arrow-right"
                label="К проверке" data-testid="draft-next-check" @click="goForward('check')" />
        <Button v-if="step === 'check' && !draft.launched_at" icon="pi pi-play"
                label="Запустить" :disabled="check.blockers.length > 0"
                v-tooltip.top="check.blockers.length
                  ? `Запуск закрыт: блокирующих проблем ${check.blockers.length}`
                  : { value: 'Бакеты станут сессиями\n\nУчастники получат приглашения', class: 'tip-wide' }"
                data-testid="draft-launch-btn" @click="launch" />
        <Button v-if="draft.launched_at" icon="pi pi-list" label="К списку калибровок"
                severity="secondary" data-testid="draft-to-list"
                @click="router.push('/calibration')" />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import CalibrationDraftComposition from './CalibrationDraftComposition.vue'
import CalibrationDraftParams from './CalibrationDraftParams.vue'
import CalibrationDraftCheck from './CalibrationDraftCheck.vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { calibrationApi, staffApi } from '../api/endpoints'
import type { Employee } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'
import { usePageLabel } from '../composables/usePageLabel'
import { CALIB_STEPS, STEP_LABELS, confirmedStep, isCalibStep, stepIndex } from '../domain/calibration'
import type { CalibBucket, CalibCheck, CalibDraft, CalibExcluded,
               CalibTypeOption, CalibUser } from '../domain/calibration'

const route = useRoute()
const router = useRouter()
const confirmDialog = useAppConfirm()
const pageLabel = usePageLabel()

const draft = ref<CalibDraft | null>(null)
const loading = ref(true)
const buckets = ref<CalibBucket[]>([])
const excluded = ref<CalibExcluded[]>([])
const employees = ref<Employee[]>([])
const users = ref<CalibUser[]>([])
const typeOptions = ref<CalibTypeOption[]>([])

const employeeCount = computed(() =>
  buckets.value.reduce((acc, b) => acc + b.employee_ids.length, 0))
const participantCount = computed(() =>
  buckets.value.reduce((acc, b) =>
    acc + b.participant_ids.filter((id) => id !== b.host_user_id).length, 0))

/** этап мастера: из адреса; адрес вперёд подтверждённого — К.1, открываем
 *  подтверждённый (после загрузки replace на честный адрес) */
const step = computed(() =>
  isCalibStep(route.params.step as string) ? route.params.step as string : 'composition')

const check = computed<CalibCheck>(() => draft.value?.check || { blockers: [], warnings: [] })

watch(draft, (d) => pageLabel.set(d ? `Черновик #${d.id}` : 'Черновик калибровки'), { immediate: true })

onMounted(async () => {
  const id = Number(route.params.id)
  try {
    draft.value = await calibrationApi.draft(id)
  } catch {
    loading.value = false
    return // raise уже показал ошибку (404/403 — глобальный канал)
  }
  // восстановление полей — не правка: автосохранение не запускается; watch
  // срабатывает в nextTick — снимаем флаг после него
  restoring = true
  buckets.value = draft.value.buckets.map((b) => ({ ...b }))
  excluded.value = draft.value.excluded.map((x) => ({ ...x }))
  await nextTick()
  restoring = false
  lastSavedStep.value = draft.value.confirmed_step
  loading.value = false
  // К.1: черновик открывается на подтверждённом этапе
  const target = draft.value.launched_at
    ? 'launch'
    : confirmedStep(draft.value.confirmed_step)
  if (step.value !== target) {
    await router.replace(`/calibration/drafts/${id}/${target}`)
  }
  if (target === 'params') {
    // дефолт дат (К.4) — после рендера шага: ref шага появляется с ним
    await nextTick()
    paramsEl.value?.fillDefaultDates()
  }
  // справочники мастера: сотрудники (имена/грейды), пользователи (ведущие,
  // участники), типы анкет; каждый — по своему праву (Ф2: без права запроса нет)
  try {
    employees.value = await staffApi.listEmployees({ active: true })
  } catch { /* глобальный канал уже показал; имена останутся «#id» */ }
  try {
    // Ф2: каталог участников — свой эндпоинт под право калибровок; adminApi.users
    // недоступен держателям без ROLE_R_USERS (cto) — селекты оставались пустые
    users.value = await calibrationApi.participantsCatalog()
  } catch { /* глобальный канал */ }
  try {
    // реестр типов с id (B1): активные — в MultiSelect анкет бакета
    typeOptions.value = await calibrationApi.typeOptions()
  } catch { /* глобальный канал */ }
})

const paramsEl = ref<InstanceType<typeof CalibrationDraftParams> | null>(null)

// --- автосохранение (Ф4): дебаунс правок, флеш перед уходом; тело — состав и
//     подтверждённый этап (К.1: PATCH несёт его же) ---
let saveTimer: ReturnType<typeof setTimeout> | undefined
let saveChain: Promise<void> = Promise.resolve()
const dirty = ref(false)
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

let restoring = false
/** подтверждённый этап, который сервер уже знает: переход этапа — сохранение,
 *  даже если состав не менялся (К.1: «этап сменился — он был подтверждён») */
const lastSavedStep = ref<string | null>(null)

function scheduleSave() {
  if (restoring || !draft.value || draft.value.launched_at) return
  dirty.value = true
  saveState.value = 'dirty'
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => { void flushSave() }, 600)
}

watch([buckets, excluded], () => scheduleSave(), { deep: true })

/** сохранить накопленное; stepOverride — явный переход по этапам (К.1) */
async function flushSave(stepOverride?: string): Promise<void> {
  clearTimeout(saveTimer)
  const run = async () => {
    const stepToSave = stepOverride || step.value
    const needsStepSave = !!draft.value && !draft.value.launched_at
      && lastSavedStep.value !== stepToSave
    if ((!dirty.value && !needsStepSave) || !draft.value || draft.value.launched_at) return
    saveState.value = 'saving'
    try {
      await calibrationApi.patchDraft(draft.value.id, {
        buckets: buckets.value,
        excluded: excluded.value,
        confirmed_step: stepToSave,
      })
      dirty.value = false
      lastSavedStep.value = stepToSave
      saveState.value = 'saved'
      savedAt.value = new Date()
    } catch {
      saveState.value = 'error' // причина — в глобальном канале; правки не потеряны
    }
  }
  saveChain = saveChain.then(run, run)
  await saveChain
}

onBeforeRouteLeave(async () => { await flushSave() })
function onBeforeUnload() { void flushSave() }
onMounted(() => window.addEventListener('beforeunload', onBeforeUnload))
onUnmounted(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  clearTimeout(saveTimer)
})

/** вперёд — только подтверждением этапа: сохранили, этап подтвердился адресом;
 *  с параметров на проверку пускает лишь валидный черновик (К.4: даты обязательны,
 *  пустые подсвечены на месте) */
async function goForward(target: 'params' | 'check') {
  if (target === 'params') {
    await flushSave('params')
    if (saveState.value === 'error') return
    await router.push(`/calibration/drafts/${draft.value?.id}/params`)
    // дефолт дат (К.4) — после рендера шага
    await nextTick()
    paramsEl.value?.fillDefaultDates()
    return
  }
  if (buckets.value.some((b) => !b.scheduled_at)) return // подсветка стоит на месте
  await flushSave('check')
  if (saveState.value === 'error') return
  await router.push(`/calibration/drafts/${draft.value?.id}/check`)
  await reloadCheck()
}

/** назад по тропе — явное действие: тот же PATCH поля назад (К.1) */
async function goBack(target: string) {
  await flushSave(target)
  if (saveState.value === 'error') return
  await router.push(`/calibration/drafts/${draft.value?.id}/${target}`)
}

/** проверка после правок: GET черновика несёт свежий check */
async function reloadCheck() {
  if (!draft.value) return
  try {
    draft.value = await calibrationApi.draft(draft.value.id)
  } catch { /* глобальный канал */ }
}

async function recompute() {
  if (!draft.value) return
  const ok = await confirmDialog.ask({
    header: 'Пересобрать состав?',
    message: 'Состав будет собран заново по зонам цикла. Ручные правки — переносы, '
      + 'участники, ведущие — сбросятся. Явно исключённые останутся исключёнными.',
    okLabel: 'Пересобрать',
  })
  if (ok === null) return
  const fresh = await calibrationApi.recomputeDraft(draft.value.id)
  restoring = true
  buckets.value = fresh.buckets.map((b) => ({ ...b }))
  excluded.value = fresh.excluded.map((x) => ({ ...x }))
  await nextTick()
  restoring = false
  dirty.value = false
  saveState.value = 'saved'
  savedAt.value = new Date()
}

/** из находки: показать сотрудников на шаге «Состав» с фильтром в адресе (Т5) */
function showEmployees(ids: number[]) {
  void router.push({
    path: `/calibration/drafts/${draft.value?.id}/composition`,
    query: { emp_ids: ids.join(',') },
  })
}

/** из находки: убрать сотрудников из черновика (К.3) — в исключённые, из бакетов */
function excludeEmployees(ids: number[]) {
  const set = new Set(ids)
  buckets.value = buckets.value.map((b) => ({
    ...b, employee_ids: b.employee_ids.filter((id) => !set.has(id)),
  }))
  const known = new Set(excluded.value.map((x) => x.employee_id))
  const fresh = ids.filter((id) => !known.has(id))
    .map((employee_id) => ({ employee_id, reason: 'исключён с шага «Проверка»' }))
  excluded.value = [...excluded.value, ...fresh]
}

/** запуск: подтверждение называет «кого и сколько»; после — сессии ссылками */
async function launch() {
  if (!draft.value) return
  const ok = await confirmDialog.ask({
    header: 'Запустить калибровку?',
    message: `Создадутся ${buckets.value.length} сессий для ${employeeCount.value} сотрудников; `
      + `приглашения получат ${participantCount.value} участников. `
      + 'Сессии откроются сами в назначенные дату и время.',
    okLabel: 'Запустить',
  })
  if (ok === null) return
  // последняя правка уходит до запуска: сервер проверяет актуальный черновик
  await flushSave()
  if (saveState.value === 'error') return
  const res = await calibrationApi.launchDraft(draft.value.id)
  dirty.value = false
  clearTimeout(saveTimer)
  // сессии из запуска не несут статус — он известен: «Запланирована»
  draft.value = { ...draft.value, launched_at: new Date().toISOString(),
                  sessions: res.sessions.map((s) => ({ ...s, status: 'scheduled' })) }
  await router.push(`/calibration/drafts/${draft.value.id}/launch`)
}
</script>

<style scoped>
.wizard-head { display: flex; gap: 16px; align-items: baseline; flex-wrap: wrap; }
.save-state { color: var(--t-text-subtle); font-size: .85rem; }
.save-error { color: var(--t-danger-strong); font-weight: 600; }
.steps { display: flex; gap: 18px; list-style: none; padding: 0; margin: 10px 0 14px;
  font-size: .9rem; color: var(--t-text-subtle); flex-wrap: wrap; }
.steps li.current { color: var(--t-text-2); font-weight: 600; }
.steps li.done { color: var(--t-success-strong); }
.step-link { background: none; border: none; padding: 0; font: inherit; cursor: pointer;
  color: inherit; text-decoration: underline dotted; }
.launch-step { display: flex; flex-direction: column; gap: 10px; }
.session-links { margin: 6px 0 0; padding-left: 20px; }
.footer { display: flex; gap: 8px; margin-top: 14px; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.muted { color: var(--t-text-subtle); }
</style>
