<template>
  <div class="page">
    <div class="head-row">
      <h1 style="margin:0">Дашборд цикла</h1>
      <div class="head-actions">
        <Select v-model="cycleId" :options="cycles" option-label="label" option-value="id"
                  placeholder="Цикл" style="min-width: 260px" />
        <!-- цикл создаётся только мастером раздела «Запуски циклов» (change cycle-launch):
             состав → проверка → настройка → запуск; модалки создания на дашборде нет -->
        <Button v-if="auth.can('ROLE_C_CYCLE')" label="Новый цикл" size="small"
                data-testid="btn-new-cycle" @click="$router.push('/admin/cycle-launch/new')" />
      </div>
    </div>

    <div v-if="cycle" class="cards">
      <Card>
        <template #title>{{ cycle.name }}</template>
        <template #content>
          <Tag :value="stageLabel" :severity="cycle.stage === 'cancelled' ? 'danger' : cycle.stage === 'closed' ? 'success' : 'info'" />
          <!-- машина цикла — в разделе «Схемы переходов» (D9), ссылка — управляющим циклами
               (D26); история — окном переходов, дашборд не уводит (D20) -->
          <!-- nowrap: в узкой карточке «Стейт-машина →» рвалась по дефису на две ссылки -->
          <router-link v-if="auth.canAny('ROLE_C_CYCLE', 'ROLE_U_CYCLE_STAGE')"
                       to="/admin/state-machines/review_cycle" class="ulink small"
                       data-testid="cycle-machine-link" style="margin-left: 8px; white-space: nowrap">Стейт-машина →</router-link>
          <EntityTransitionsLink v-if="auth.can('ROLE_R_AUDIT')" small label="Переходы цикла →" style="margin-left: 8px; white-space: nowrap"
                                 testid="cycle-transitions-link"
                                 :to="{ entityType: 'review_cycle', entityId: cycle.id }" />
          <div v-for="(d, s) in cycle.stage_deadlines" :key="s" class="muted" style="margin-top:4px">
            {{ CYCLE_STAGE_NAMES[s] || s }}: до {{ String(d).slice(0, 10) }}
          </div>
          <div v-if="cycle.period_start || cycle.period_end" class="muted" style="margin-top:4px">
            период: {{ cycle.period_start || '…' }} — {{ cycle.period_end || '…' }}
          </div>
          <!-- до-джойн: применить решение preflight отложенному участнику
               в начатый цикл (change 5) -->
          <Button v-if="cycle.stage !== 'preparation' && cycle.stage !== 'cancelled'
                        && auth.can('ROLE_U_CYCLE_STAGE')"
                  label="Ассесменты цикла (до-джойн)" size="small" text
                  icon="pi pi-user-plus" data-testid="dojoin-btn"
                  v-tooltip.top="'Preflight-отчёт по участникам; применить решение одному — включить в начатый цикл'"
                  @click="openDoJoin" />
          <!-- переходы стейт-машины: кнопки из каталога, причины блокировки — в тултипе -->
          <div class="transitions">
            <template v-for="trItem in transitions" :key="trItem.name">
              <Button v-if="trItem.allowed" :label="trItem.label" size="small"
                      :loading="busy && busyTransition === trItem.name"
                      :severity="trItem.name === 'cancel' ? 'danger' : trItem.name === 'finish' ? 'success' : undefined"
                      :text="trItem.name === 'cancel'" @click="applyTransition(trItem)" />
              <Button v-else :label="trItem.label" size="small" severity="secondary" text disabled
                      v-tooltip.top="trItem.reasons.join('; ') || 'недостаточно прав'" />
            </template>
          </div>
        </template>
      </Card>
      <Card><template #title>Селф-ревью</template><template #content>
        <big>{{ t.self_done }} / {{ t.employees }}</big>
      </template></Card>
      <Card><template #title>Ответы пиров</template><template #content>
        <big>{{ t.peer_answers }} / {{ t.peer_assignments }}</big>
      </template></Card>
      <Card><template #title>Предоценки руклей</template><template #content>
        <big>{{ t.leader_done }} / {{ t.employees }}</big>
      </template></Card>
      <Card class="actions-card">
        <template #title>Доступно действий</template>
        <template #content>
          <big :class="{ zero: !actions.length }">{{ actions.length }}</big>
          <div v-for="a in actions.slice(0, 3)" :key="a.code" class="action-row">
            <span class="action-title">{{ a.title }}</span>
            <Button v-if="a.template && canBroadcast" label="Напомнить" size="small" text
                    :loading="busy && busyAction === a.code"
                    v-tooltip.top="`Масс-уведомление ${a.count} сотрудникам`"
                    @click="runAction(a)" />
            <Button v-else-if="a.href" label="Перейти" size="small" text
                    @click="$router.push(a.href!)" />
          </div>
          <p v-if="!actions.length" class="muted small" style="margin:6px 0 0">
            Всё под контролем — блокировок нет.
          </p>
        </template>
      </Card>
      <Card v-if="tailRows.length" class="tails-card" data-testid="subordinate-tails">
        <template #title>Хвосты ассесментов подчинённых</template>
        <template #content>
          <div v-for="t in tailRows" :key="t.session_id" class="tail-row">
            <span class="tail-name">{{ t.name }}</span>
            <Tag :value="`цель: ${goalName(t.goal)}`" severity="secondary" />
            <span class="muted small">{{ t.age_days }} дн.</span>
            <Tag v-if="t.urgent" value="завершить как можно скорее" severity="danger"
                 data-testid="tail-urgent" />
          </div>
          <p class="muted small" style="margin:6px 0 0">
            Открытые сессии ассесментов ваших подчинённых; «как можно скорее» —
            сессия по устаревшей версии схемы.
          </p>
        </template>
      </Card>
    </div>
    <div class="grid-2">
      <Card>
        <template #title>Распределение оценок</template>
        <template #content>
          <SelectButton v-model="distKind" :options="distKinds" option-label="label"
                        option-value="value" size="small" style="margin-bottom:10px" />
          <div class="dist">
            <div v-for="L in ['A','B','C','D','E']" :key="L" class="dist-row">
              <b>{{ L }}</b>
              <div class="dist-bar"><div :style="{ width: pct(L) + '%', background: colors[L] }" /></div>
              <span class="muted">{{ currentDist[L] || 0 }}</span>
            </div>
          </div>
          <p class="muted small" style="margin:8px 0 0">{{ distHint }}</p>
        </template>
      </Card>
      <Card>
        <template #title>Прогресс по отделам</template>
        <template #content>
          <!-- фильтры в блоке таблицы (Т2): Отдел — выбором; остальные — числа -->
          <AppTable :value="filteredDeptRows" size="small" scrollable scroll-height="260px"
                    table-testid="cycle-depts">
            <template #filters>
              <Select v-if="deptOptions.length" v-model="fDept" :options="deptOptions" show-clear
                      placeholder="Отдел" size="small" class="f-field" data-testid="cycle-depts-filter" />
            </template>
            <Column field="dept" header="Отдел" sortable />
            <Column field="total" header="Чел." sortable />
            <Column field="self_done" header="Селф" sortable />
            <Column field="peer_answers" header="Ответы" sortable />
            <Column field="peer_total" header="Задания" sortable />
          </AppTable>
        </template>
      </Card>
    </div>
    <!-- preflight-отчёт ассесментов перед стартом сбора ачивок (change 5); ширина —
         под колонку находок с поимёнными версиями и пять решений -->
    <Dialog v-model:visible="preflightVisible" modal header="Ассесменты перед стартом ревью"
            :style="{ width: 'min(1060px, 96vw)' }" data-testid="preflight-dialog">
      <p class="muted small" style="margin-top:0">
        По каждому участнику — находки (хвосты, свежие результаты, дубли) и ваше
        решение. «Зачесть» — свежий результат используется без переоценки;
        «Запустить» — сессия с целью «перф-ревью»; «Не включать» — сотрудник не
        входит в стартный состав (остаётся в отчёте с пометкой «отложен» —
        до-джойном возвращается решением «Зачесть» или «Запустить»);
        «Оповестить» — уведомление о хвосте.
      </p>
      <!-- фильтры в блоке таблицы (Т2): Участник — поиск по ФИО; «Находки» — составная,
           «Решение» — управление строкой, без фильтра -->
      <AppTable :value="filteredPreflightRows" size="small" data-testid="preflight-table"
                table-testid="preflight">
        <template #filters>
          <span class="f-search">
            <i class="pi pi-search" />
            <InputText v-model="fPreflight" placeholder="Поиск по участнику" size="small" class="w100"
                       data-testid="preflight-q" />
          </span>
        </template>
        <!-- «Находки» и «Решение» — составная/действия, без сортировки -->
        <Column header="Участник" sortable sort-field="name">
          <template #body="{ data: r }">
            <b>{{ r.name }}</b>
            <span v-if="r.grade" class="muted small"> · {{ r.grade }}</span>
            <Tag v-if="r.deferred" value="отложен" severity="secondary" class="deferred-tag"
                 v-tooltip.top="'«Не включать сейчас»: вне состава цикла; решение до-джойном возвращает его в цикл'" />
          </template>
        </Column>
        <Column header="Находки" style="min-width: 340px">
          <template #body="{ data: r }">
            <Tag v-for="s in r.open_sessions" :key="s.session_id"
                 :value="`${s.status === 'pending_approval' ? 'на утверждении' : 'открыта'}: ${s.goal}${s.age_days != null ? `, ${s.age_days} дн.` : ''}`"
                 :severity="s.urgent ? 'danger' : 'warn'"
                 v-tooltip.top="s.urgent ? 'Снапшот сессии — устаревшая версия схемы'
                   : (s.status === 'pending_approval'
                     ? 'Ждёт утверждения — новая сессия не запускается, пока эта не закрыта'
                     : 'Незавершённый ассесмент — хвост')" />
            <!-- «завершить как можно скорее» — на виду, а не только в тултипе -->
            <Tag v-if="r.open_sessions.some((s: { urgent?: boolean }) => s.urgent)"
                 value="завершить как можно скорее" severity="danger" data-testid="tail-urgent-hint" />
            <!-- устаревшие версии снапшота хвоста — поимённо: тип · роль · номер
                 (change competency-wave-followups), а не только их количество;
                 текстом, а не плашкой — длинное имя плашка рвёт по буквам -->
            <div v-for="s in r.open_sessions.filter((x: { stale_versions: unknown[] }) => x.stale_versions?.length)"
                 :key="`stale-${s.session_id}`" class="stale-versions"
                 :data-testid="`tail-stale-${s.session_id}`">
              <span class="muted small">устарели в снапшоте:</span>
              <span v-for="v in s.stale_versions" :key="v.matrix_id" class="stale-version">
                {{ v.type_code }} · {{ roleLabel(v.role) }} · v{{ v.version }}
              </span>
            </div>
            <!-- дубли — открытые задания ассесмента ВНЕ этого цикла (задания самого цикла
                 дублями не считаются) — названы отдельно и с количеством -->
            <Tag v-if="r.duplicates_outside_cycle"
                 :value="`дублей вне цикла: ${r.duplicates_outside_cycle}`"
                 severity="secondary" data-testid="duplicates-outside-cycle"
                 v-tooltip.top="'Открытые задания ассесмента, созданные вне этого цикла: закройте хвосты или запустите сессию в цикле; задания этого цикла дублями не считаются'" />
            <Tag v-for="f in r.fresh_sessions" :key="f.session_id"
                 :value="`свежая: ${f.goal} (${f.closed_at})`" severity="success"
                 v-tooltip.top="freshTip(f)" />
            <span v-if="r.min_period_blocked || r.no_assessor_types?.length"
                  class="muted small" data-testid="launch-blocked-reason">
              запуск недоступен: {{ launchBlockReason(r) }}
            </span>
            <span v-if="!r.open_sessions.length && !r.fresh_sessions.length
                         && !r.min_period_blocked && !r.no_assessor_types?.length"
                  class="muted small">ассесментов нет</span>
          </template>
        </Column>
        <Column header="Решение">
          <template #body="{ data: r }">
            <SelectButton v-model="preflightDecisions[r.employee_id]"
                          :options="decisionOptions(r)" option-label="label"
                          option-value="value" size="small"
                          :data-testid="`preflight-decision-${r.employee_id}`" />
            <Button v-if="doJoinMode" icon="pi pi-user-plus" text rounded size="small"
                    severity="success" aria-label="Применить решение"
                    v-tooltip.top="'До-джойн: применить решение сотруднику и включить его в цикл'"
                    :data-testid="`preflight-apply-${r.employee_id}`"
                    :loading="busy && applyTarget === r.employee_id"
                    :disabled="!preflightDecisions[r.employee_id]"
                    @click="applyDoJoin(r)" />
          </template>
        </Column>
      </AppTable>
      <div class="dialog-actions" style="margin-top:10px">
        <Button label="Отмена" text @click="preflightVisible = false" />
        <Button v-if="!doJoinMode" :label="`Начать сбор ачивок (${appliedCount})`"
                severity="success"
                :loading="busy" data-testid="preflight-start"
                :disabled="Object.keys(preflightDecisions).length < preflightRows.length"
                v-tooltip.top="Object.keys(preflightDecisions).length < preflightRows.length
                  ? 'Выберите решение по каждому участнику' : ''"
                @click="applyPreflightAndTransition" />
      </div>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import AppTable from '../components/AppTable.vue'
import { computed, onMounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import EntityTransitionsLink from '../components/EntityTransitionsLink.vue'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import Tag from 'primevue/tag'
import { competenciesApi, reviewsApi } from '../api/endpoints'
import type { Cycle, CycleAction, CycleTransition } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { useAuth } from '../stores/auth'
import { CYCLE_STAGE_NAMES, isActiveCycle, isSendWindow } from '../domain/cycle'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useSessionGoals } from '../composables/useSessionGoals'
import { roleLabel } from '../domain/roles'
import { useToast } from 'primevue/usetoast'
import { GRADE_COLOR } from '../domain/gradeColors'

const auth = useAuth()
const toast = useToast()
const confirmDialog = useAppConfirm()
const data = ref<any>(null)
const cycles = ref<(Cycle & { label?: string })[]>([])
const cycleId = ref<number | null>(null)
const transitions = ref<CycleTransition[]>([])
const actions = ref<CycleAction[]>([])
const busyAction = ref('')
const busy = ref(false)
const busyTransition = ref('')

const cycle = computed(() => cycles.value.find((c) => c.id === cycleId.value) || null)
const t = computed(() => data.value?.totals || {})
const distKinds = [
  { label: 'Пиры (по ачивкам)', value: 'peers' },
  { label: 'Лин. рукль', value: 'line' },
  { label: 'Функц. рукль', value: 'functional' },
  { label: 'После калибровки', value: 'calibrated' },
]
const distKind = ref('peers')
const currentDist = computed(() =>
  (data.value?.distribution_variants || {})[distKind.value] || {})
const distHint = computed(() => ({
  peers: 'Усреднение пайр-оценок по достижениям (как в мастер-файле)',
  line: 'Предварительные оценки линейных руководителей',
  functional: 'Предварительные оценки функциональных руководителей',
  calibrated: 'Подтверждённые буквы калибровочных сессий',
}[distKind.value] || ''))
const canBroadcast = computed(() => auth.can('ROLE_C_CYCLE_BROADCAST'))

// --- хвосты ассесментов подчинённых (change 5) ---
const tailRows = ref<Awaited<ReturnType<typeof competenciesApi.subordinateOpenSessions>>>([])
/** названия целей — из API: интерфейс своего словаря не хранит (change
 *  competency-wave-followups) */
const { goalLabel: goalName, ensure: loadGoals } = useSessionGoals()
void loadGoals()

// --- preflight перед стартом сбора ачивок (change 5) ---
const preflightVisible = ref(false)
const preflightRows = ref<Awaited<ReturnType<typeof reviewsApi.competencyPreflight>>['rows']>([])
const preflightDecisions = ref<Record<number, string>>({})
const pendingTransition = ref('')
/** режим до-джойна: цикл уже стартовал, решения применяются по одному */
const doJoinMode = ref(false)
const applyTarget = ref(0)

function decisionOptions(r: { suggested: string; open_sessions: unknown[]
                                min_period_blocked?: boolean; no_assessor_types?: string[] }) {
  const opts = [
    { label: 'Зачесть', value: 'accept' },
    { label: 'Не включать', value: 'exclude' },
    { label: 'Оповестить', value: 'notify' },
  ]
  // «Запустить» недоступен при открытой сессии (гейт: одна открытая на
  // сотрудника — сначала force_close), при неистёкшем мин-периоде и когда по
  // типу нет исполнителя оценки (гейт покрытия — 422): ответственный не назначен,
  // не может оценивать или это сам сотрудник
  if (!r.open_sessions.length && !r.min_period_blocked && !r.no_assessor_types?.length) {
    opts.splice(1, 0, { label: 'Запустить', value: 'run' })
  }
  if (auth.me?.role === 'admin') opts.push({ label: 'Закрыть хвост', value: 'force_close' })
  return opts
}
/** почему «Запустить» нет в решениях строки — те же гейты, что на бэке */
function launchBlockReason(r: { min_period_blocked?: boolean; no_assessor_types?: string[] }): string {
  return [
    r.min_period_blocked ? 'не истёк минимальный период между запусками' : '',
    r.no_assessor_types?.length
      ? `нет исполнителя оценки по типу: ${r.no_assessor_types.join(', ')}` : '',
  ].filter(Boolean).join('; ')
}
/** свежий результат: чем подтверждена полнота сторон */
function freshTip(f: { sides?: Record<string, { covered: number; total: number }> }): string {
  const side = (name: string, s?: { covered: number; total: number }) =>
    s ? `${name} ${s.covered} из ${s.total}` : ''
  return [
    'Обе стороны закрыты реальной оценкой в пределах окна свежести — кандидат на зачёт без переоценки',
    side('самооценка', f.sides?.self), side('руководитель', f.sides?.manager),
  ].filter(Boolean).join(' · ')
}
const appliedCount = computed(() => Object.keys(preflightDecisions.value).length)

async function openPreflight() {
  if (!cycleId.value) return
  const report = await reviewsApi.competencyPreflight(cycleId.value)
  const prev = preflightDecisions.value
  preflightRows.value = report.rows
  // решения — предложения отчёта; в до-джойне выбранное пользователем по строке
  // переживает перечитку после применения другой (иначе выбор, сделанный пока отчёт
  // обновлялся, молча сбрасывался и применялось предложение), пока он доступен строке
  preflightDecisions.value = Object.fromEntries(report.rows.map((r) => {
    const kept = prev[r.employee_id]
    return [r.employee_id,
      doJoinMode.value && kept && decisionOptions(r).some((o) => o.value === kept) ? kept : r.suggested]
  }))
  preflightVisible.value = true
}

/** до-джойн: тот же отчёт, но решения применяются по одному в начатый цикл */
async function openDoJoin() {
  doJoinMode.value = true
  preflightDecisions.value = {}  // предложения отчёта, а не выбор из диалога старта
  await openPreflight()
}

async function applyDoJoin(r: { employee_id: number }) {
  if (!cycleId.value) return
  const decision = preflightDecisions.value[r.employee_id]
  if (!decision) return
  applyTarget.value = r.employee_id
  busy.value = true
  try {
    await reviewsApi.preflightApply(cycleId.value, r.employee_id, decision)
    toast.add({ severity: 'success',
                summary: `Решение применено (${decision})`, life: 4000 })
    // по применённой строке — новое предложение отчёта
    delete preflightDecisions.value[r.employee_id]
    await openPreflight()  // отчёт обновился (сессия создана/участник включён)
  } catch { /* raise уже показал ошибку */ } finally {
    busy.value = false
    applyTarget.value = 0
  }
}

async function applyPreflightAndTransition() {
  if (!cycleId.value) return
  busy.value = true
  try {
    const decisions = Object.entries(preflightDecisions.value)
      .map(([employee_id, decision]) =>
        ({ employee_id: Number(employee_id), decision }))
    await reviewsApi.applyTransition(cycleId.value, pendingTransition.value, decisions)
    preflightVisible.value = false
    toast.add({ severity: 'success',
                summary: `Стадия: ${CYCLE_STAGE_NAMES['self-review']}`, life: 4000 })
    await refreshCycles()
    await load()
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Переход не выполнен',
                detail: errMsg(e), life: 10000 })
    await load()
  } finally { busy.value = false }
}

watch(preflightVisible, (v) => { if (!v) doJoinMode.value = false })
const stageLabel = computed(() => CYCLE_STAGE_NAMES[cycle.value?.stage || ''] || cycle.value?.stage)
const colors: Record<string, string> = GRADE_COLOR

const deptRows = computed(() =>
  Object.entries(data.value?.by_department || {}).map(([dept, v]: [string, any]) => ({ dept, ...v })))

// --- фильтры (Т2, клиентские): Отдел — выбором из имеющихся; числа — только сортировка ---
const fDept = ref<string | null>(null)
const deptOptions = computed(() =>
  deptRows.value.map((r) => r.dept).sort((a, b) => a.localeCompare(b, 'ru')))
const filteredDeptRows = computed(() =>
  fDept.value ? deptRows.value.filter((r) => r.dept === fDept.value) : deptRows.value)

// поиск по участнику preflight (Т2): Участник — текст
const fPreflight = ref('')
const filteredPreflightRows = computed(() => {
  const s = fPreflight.value.trim().toLowerCase()
  return s
    ? preflightRows.value.filter((r) => r.name.toLowerCase().includes(s))
    : preflightRows.value
})

function cycleLabel(c: Cycle): string {
  const stage = CYCLE_STAGE_NAMES[c.stage] || c.stage
  const period = c.period_end ? ` · до ${c.period_end.slice(0, 10)}` : ''
  return `${c.name}${period} · ${stage}`
}

function pct(L: string) {
  const total = Object.values(currentDist.value).reduce((a: number, b: any) => a + (b as number), 0) || 1
  return Math.round(((currentDist.value[L] || 0) / total) * 100)
}

onMounted(async () => {
  await refreshCycles()
  // выбор цикла запускает load() через watcher
  cycleId.value = (cycles.value.find((c) => isActiveCycle(c.stage))
    || cycles.value[0])?.id || null
})

watch(cycleId, load)

async function refreshCycles() {
  cycles.value = await reviewsApi.cycles()
  cycles.value.forEach((c) => { c.label = cycleLabel(c) })
}

/** побеждает последний запрос: при смене цикла загрузки накладываются, ответ прежнего
 *  цикла не должен затирать данные нового (та же гонка, что в AssessmentSessionsTab) */
let loadSeq = 0

async function load() {
  if (!cycleId.value) return
  const seq = ++loadSeq
  const [dash, tr] = await Promise.all([
    reviewsApi.dashboard(cycleId.value),
    reviewsApi.transitions(cycleId.value),
  ])
  if (seq !== loadSeq) return
  data.value = dash
  transitions.value = tr.transitions
  actions.value = (dash as any).actions || []
  competenciesApi.subordinateOpenSessions()
    .then((rows) => { tailRows.value = rows })
    .catch(() => { tailRows.value = [] })
}

async function applyTransition(trItem: CycleTransition) {
  if (!cycleId.value) return
  // старт сбора ачивок идёт через preflight-диалог: решения по ассесментам
  // обязательны (change 5) — слепого автозапуска больше нет
  if (trItem.name === 'start_self_review') {
    pendingTransition.value = trItem.name
    try {
      await openPreflight()
    } catch (e) {
      toast.add({ severity: 'warn', summary: 'Preflight недоступен',
                  detail: errMsg(e), life: 8000 })
    }
    return
  }
  if (trItem.name === 'cancel') {
    const okCancel = await confirmDialog.ask({
      header: 'Отменить цикл',
      message: `Отменить цикл «${cycle.value?.name}»? Всем придёт уведомление; ` +
        'ошибку можно откатить переходом «Вернуть в подготовку».',
      okLabel: 'Отменить цикл',
      danger: true,
    })
    if (okCancel === null) return
  }
  busy.value = true
  busyTransition.value = trItem.name
  try {
    await reviewsApi.applyTransition(cycleId.value, trItem.name)
    toast.add({ severity: 'success', summary: `Стадия: ${CYCLE_STAGE_NAMES[trItem.to] || trItem.to}`, life: 4000 })
    await refreshCycles()
    await load()
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Переход не выполнен', detail: errMsg(e), life: 10000 })
    await load()
  } finally { busy.value = false; busyTransition.value = '' }
}

async function runAction(a: CycleAction) {
  if (!cycleId.value || !a.template || !a.employee_ids?.length) return
  busyAction.value = a.code
  try {
    const r = await reviewsApi.broadcast(cycleId.value, {
      employee_ids: a.employee_ids, template: a.template,
    })
    toast.add({ severity: 'success', summary: `Напоминание отправлено (${r.sent})`, life: 4000 })
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Ошибка', detail: errMsg(e), life: 8000 })
  } finally { busyAction.value = '' }
}
</script>

<style scoped>
.head-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; }
.head-actions { display: flex; gap: 10px; align-items: center; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
.actions-card { border-color: var(--t-warn-band-2); }
.actions-card big.zero { color: var(--t-success); }
.action-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 6px; }
.action-title { font-size: 0.84rem; }
/* minmax(0, …): карточки (таблица «Прогресс по отделам» с 5+ колонками) могут
   сжиматься ниже своего min-content — иначе на узкой панели страница распирается */
.grid-2 { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); gap: 12px; margin-top: 16px; }
.dist-row { display: flex; align-items: center; gap: 10px; margin: 6px 0; }
.dist-row b { width: 16px; }
.dist-bar { flex: 1; background: var(--t-surface-alt); border-radius: 4px; height: 14px; }
.dist-bar > div { height: 100%; border-radius: 4px; }
.transitions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.tails-card { border-color: var(--t-danger-tint); }
.tail-row { display: flex; align-items: center; gap: 8px; padding: 3px 0; flex-wrap: wrap; }
.tail-name { min-width: 160px; }
/* устаревшие версии снапшота хвоста — поимённо, каждая своей строкой */
.stale-versions { margin-top: 4px; font-size: 0.82rem; line-height: 1.35; }
.stale-version { display: block; font-weight: 600; }
.dialog-actions { display: flex; gap: 10px; justify-content: flex-end; }
@media (max-width: 900px) { .grid-2 { grid-template-columns: minmax(0, 1fr); } }
/* узкий экран (openspec: adaptive-layout): селект цикла занимает доступную ширину,
   а не фиксированные 260 px (инлайн min-width перебивается важно) */
@media (max-width: 800px) {
  /* длинное имя цикла в подписи селекта растягивало его шире экрана (e2e 20.12): селект —
     не шире строки, подпись усекается многоточием */
  .head-actions { flex-wrap: wrap; min-width: 0; max-width: 100%; }
  .head-actions :deep(.p-select) { min-width: min(100%, 260px) !important; max-width: 100%; }
  /* переключатель видов распределения («Пиры», «Лин. рукль»…) — кнопки переносятся */
  .grid-2 :deep(.p-selectbutton) { flex-wrap: wrap; }
}
</style>
