<template>
  <div>
    <div class="comp-head">
      <div class="kind-row">
        <Select v-if="versionOptions.length > 1" v-model="selectedMatrixId"
                :options="versionSelectOptions" option-label="label" option-value="value"
                size="small" data-testid="version-select" @update:model-value="onVersionChange" />
        <SelectButton v-model="kind" :options="types" option-label="title" option-value="code"
                      data-testid="type-tabs" />
        <Tag v-if="currentVersionBadge" :value="currentVersionBadge" severity="secondary"
             data-testid="schema-version-badge" />
      </div>
      <div class="comp-actions">
        <!-- change 3: разметка — только внутри сессии; без открытой сессии
             руководителю/админу доступен запуск «Приступить к ассесменту»;
             подтверждённая сторона заморожена (v2: подтверждение вместо автозакрытия) -->
        <Button v-if="canMarkThisType && perms.edit_marks && !activeSession"
                label="Приступить к ассесменту" severity="primary" size="small"
                data-testid="start-assessment-btn" @click="startAssessment" />
        <Button v-else-if="canMarkThisType && mySideDraft && (perms.edit_marks || perms.is_self)"
                label="Внести разметку" severity="primary" size="small"
                data-testid="open-mark-form-btn" @click="markMode = true" />
        <Button v-if="canMarkThisType && mySideDraft" label="Подтвердить мою сторону"
                severity="success" size="small" outlined data-testid="confirm-side-btn"
                v-tooltip.top="'Полнота обязательна: подтвердить можно только заполненную сторону'"
                @click="confirmMySide" />
        <Button v-if="approvalHere && activeSession?.status === 'pending_approval'"
                label="Утвердить сессию" severity="success" size="small"
                data-testid="approve-session-btn" @click="approveSession" />
        <Button v-if="approvalHere && activeSession?.status === 'pending_approval'"
                label="Вернуть анкету" severity="warn" size="small" outlined
                data-testid="return-side-btn" @click="returnVisible = true" />
        <Tag v-else-if="(props.perms.edit_marks || props.perms.is_self) && !canMarkThisType" value="разметка этого типа — не ваша роль"
             severity="secondary" v-tooltip.top="orgMarkHint" />
        <Tag v-else-if="perms.is_self && !perms.edit_marks && !activeSession"
             value="нет открытой сессии — запуск у руководителя" severity="secondary" />
      </div>
    </div>

    <!-- панель активной сессии: статус, стороны, утверждающий (v2) -->
    <div v-if="activeSession" class="session-panel" data-testid="session-panel">
      <b>Сессия #{{ activeSession.id }}</b> · цель «{{ goalLabel(activeSession.goal) }}» ·
      дедлайн {{ activeSession.deadline }} ·
      <Tag :value="sessionStatusLabel(activeSession.status)"
           :severity="activeSession.status === 'pending_approval' ? 'warn'
                      : activeSession.status === 'approved' ? 'success' : 'info'" />
      <span v-for="(s, i) in activeSession.sides || []" :key="i" class="side-chip"
            v-tooltip.top="s.return_comment ? `Возврат: ${s.return_comment}` : undefined">
        <Tag :value="sideLabel(s)" :severity="s.status === 'submitted' ? 'success' : 'secondary'" />
      </span>
    </div>
    <!-- построчная сетка: типы → заметка о весах/степени → чипы → графики в одну
         строку (холсты на одном уровне, легенды в линию) → комментарии → история -->
    <div class="radar-toolbar">
      <span class="muted small">веса 1–10 · норма{{ radar?.norm_grade ? ` «${radar.norm_grade}»` : ' грейда' }} — серая{{ currentVersionBadge ? ` · ${currentVersionBadge}` : '' }}</span>
      <div class="radar-tools">
        <SelectButton v-if="nextGrade" v-model="nextNormMode" :options="normModes"
                      option-label="label" option-value="value" size="small"
                      data-testid="norm-grade-toggle" @update:model-value="loadRadar" />
        <Button icon="pi pi-search-plus" severity="secondary" size="small" outlined
                v-tooltip.bottom="'Увеличить'" @click="radarBig = true" />
      </div>
    </div>
    <!-- детализация категории: чипы + клик по подписи оси на радаре; тумблер как у
         легенды — ткнул чип/ось, появилась, отжал, пропала (заголовок не нужен) -->
    <div v-if="chipCats.length" class="cat-chips" data-testid="cat-chips">
      <span class="muted small chips-hint">Разбивка категории:</span>
      <button v-for="c in chipCats" :key="c.name" class="cat-chip"
              :class="{ active: c.name === detailCat }" :data-testid="`cat-chip-${c.name}`"
              @click="toggleDetail(c.name)">
        {{ c.name }}<span class="chip-count">{{ c.items.length }}</span>
      </button>
    </div>
    <div class="charts-row">
      <div class="comp-radar">
        <RadarChart v-if="radar && radar.axis?.length" :axis="radar.axis" :self="radar.self"
                    :manager="radar.manager" :norm="radar.norm"
                    :session1="sessionSeries[0]" :session2="sessionSeries[1]"
                    :session1-default="sessionDefaults[0]" :session2-default="sessionDefaults[1]"
                    :session1-label="compareKeys[0]?.split('|')[1]"
                    :session2-label="compareKeys[1]?.split('|')[1]"
                    height="520px" @axis-click="onAxisClick" />
        <p v-else class="muted">Разметок по этому типу пока нет{{
          markMode ? '' : ' — нажмите «Внести разметку»' }}.</p>
      </div>
      <div v-if="detail" class="comp-detail" data-testid="cat-detail">
        <RadarChart :axis="detail.items.map((i) => i.name)"
                    :self="detail.items.map((i) => i.self)"
                    :manager="detail.items.map((i) => i.manager)"
                    :norm="detail.items.map((i) => i.norm)"
                    :session1="detailSession(1)" :session2="detailSession(2)"
                    height="520px" />
      </div>
    </div>
    <!-- сводка по радару — под графиком, всю ширину (была правой колонкой: сжимала
         радар и прыгала при открытии детализации) -->
    <div class="comp-insights">
      <h2>Комментарии и инсайты</h2>
      <Message v-if="radar?.summary" severity="info" :sticky="true">
        Средние веса (1–10): самооценка <b>{{ radar.summary.avg_self }}</b>,
        руководитель <b>{{ radar.summary.avg_manager }}</b>, норма грейда <b>{{ avgNorm }}</b>
      </Message>
      <Message v-if="radar?.summary?.overestimated?.length" severity="warn" :sticky="true">
        Переоценка (себе выше, чем рукль): {{ radar.summary.overestimated.join(', ') }}
      </Message>
      <Message v-if="radar?.summary?.growth_zones?.length" severity="success" :sticky="true">
        Зоны роста (рукль выше самооценки): {{ radar.summary.growth_zones.join(', ') }}
      </Message>
    </div>

    <!-- форма разметки: дата не выбирается — отметки относятся к сессии (v2) -->
    <Card v-if="markMode" style="margin-top: 12px">
      <template #title>Разметка ({{ perms.is_self && !perms.edit_marks ? 'самооценка' : 'руководитель' }})</template>
      <template #content>
        <p class="muted small" style="margin-top:0">
          Отметки сохраняются в сессию #{{ activeSession?.id }} как черновик; после
          «Подтвердить мою сторону» правка закрывается до возврата утверждающим.
        </p>
        <div class="mark-table">
          <div v-for="row in matrixRows" :key="row.item_id" class="mark-row">
            <span class="mark-name" v-tooltip.top="rowLevel(row)">{{ row.item }}</span>
            <span class="muted small mark-current" data-testid="mark-current-level"
                  v-tooltip.top="'Текущий уровень (последняя разметка)'">
              {{ currentLevel(row) }}
            </span>
            <Select v-model="markDraft[row.item_id]" :options="gradeOptions"
                    option-label="label" option-value="value" filter placeholder="—"
                    size="small" class="mark-select" />
          </div>
        </div>
        <div class="mark-actions">
          <Button label="Сохранить черновик" size="small" :loading="busy" @click="saveMarks" />
          <Button label="Закрыть" size="small" text @click="markMode = false" />
        </div>
      </template>
    </Card>

    <!-- возврат анкеты утверждающим: сторона + комментарий -->
    <Dialog v-model:visible="returnVisible" modal header="Вернуть анкету в работу"
            style="width: 480px">
      <div class="return-form">
        <label>Анкета
          <Select v-model="returnSide" :options="returnOptions" option-label="label"
                  option-value="value" placeholder="Сторона" size="small" class="w100" />
        </label>
        <label>Комментарий (обязателен)
          <Textarea v-model="returnComment" rows="3" class="w100"
                    placeholder="Что нужно перепроверить — увидит исполнитель анкеты" />
        </label>
        <Button label="Вернуть" severity="warn" size="small" :loading="busy"
                @click="submitReturn" />
      </div>
    </Dialog>

    <!-- запуск ассесмента: выбор цели (объект действия + дедлайн по цели) -->
    <Dialog v-model:visible="startVisible" modal header="Запуск ассесмента"
            style="width: 480px" data-testid="start-assessment-dialog">
      <div class="return-form">
        <div class="kv"><span>Кого</span><b>{{ props.empName || 'сотрудник' }}</b></div>
        <label>Цель запуска
          <Select v-model="startGoal" :options="GOAL_OPTIONS" option-label="label"
                  option-value="value" placeholder="Цель" class="w100"
                  data-testid="start-goal-select" />
        </label>
        <p class="muted small" style="margin: 0">
          Дедлайн: {{ goalDeadlineHint }}. Исполнителям уйдут задания парой:
          самооценка сотруднику, оценки руководителям по типам схем; утверждающий —
          вышестоящий руководитель.
        </p>
        <Button label="Запустить" severity="primary" size="small" :loading="busy"
                data-testid="start-confirm-btn" @click="confirmStart" />
      </div>
    </Dialog>

    <!-- история разметок -->
    <h2 style="display:inline-block">История разметок</h2>
    <i class="pi pi-info-circle muted info-ico" data-testid="compare-info"
       v-tooltip.top="'Почему сравниваются не все сессии'"
       @click="compareInfoVisible = !compareInfoVisible" />
    <Message v-if="compareInfoVisible" severity="info" :sticky="true" style="margin-top:8px"
             data-testid="compare-info-text">
      Сравнение возможно только в рамках одной версии схемы: список истории показывает сессии
      выбранной версии, на паутинку добавляются они же. Чтобы сравнить разметки архивной
      версии — выберите её в селекторе версий.
    </Message>
    <p class="muted" style="margin-top:0">
      Клик по строке — добавить/убрать сессию на паутинку (до двух сравнений).
    </p>
    <AppTable :value="visibleSessions" size="small" class="history-table"
               :row-class="sessionRowClass" @row-click="toggleCompare($event.data)">
      <Column header="">
        <template #body="{ data: s }">
          <i v-if="s.assessor_kind === 'manager'" class="pi"
             :style="{ color: seriesColor(s), cursor: 'pointer' }"
             :class="compareKeys.includes(sessionKey(s)) ? 'pi-check-circle' : 'pi-circle'" />
          <span v-else class="muted small">self</span>
        </template>
      </Column>
      <Column field="date" header="Дата" />
      <Column header="Тип">
        <template #body="{ data: s }">
          <Tag :value="typeTitle(s.type_code)"
               :severity="s.type_code === 'hard' ? 'warn' : s.type_code === 'soft' ? 'info' : 'secondary'" />
        </template>
      </Column>
      <Column header="Версия">
        <template #body="{ data: s }">
          <template v-if="s.version">
            <Tag :value="`v${s.version}`" severity="secondary" />
            <span v-if="s.is_current === false" class="muted small"> архив</span>
          </template>
        </template>
      </Column>
      <Column field="assessor_kind" header="Чья">
        <template #body="{ data: s }">{{ s.assessor_kind === 'self' ? 'самооценка' : 'руководитель' }}</template>
      </Column>
      <Column field="assessor" header="Кто заполнял" />
      <Column header="Пунктов">
        <template #body="{ data: s }">
          <span data-testid="session-completeness">{{ completenessText(s) }}</span>
          <Tag v-if="s.system_marks" value="по норме грейда" severity="warn"
               style="margin-left: 6px" data-testid="norm-grade-tag"
               v-tooltip.top="'незаполненные пункты закрыты системными значениями — принудительное закрытие'" />
        </template>
      </Column>
      <Column header="Действия">
        <template #body="{ data: s }">
          <span class="acts">
            <i class="pi pi-download act" v-tooltip.top="'Скачать XLSX'"
               @click.stop="downloadSession(s)" />
            <!-- закрытая сессия архивной версии — только просмотр по своим пунктам -->
            <i v-if="isClosedSession(s)" class="pi pi-eye act" data-testid="session-view"
               v-tooltip.top="'Просмотр (закрытая сессия архивной версии)'"
               @click.stop="openSessionEdit(s)" />
            <i v-else-if="perms.edit_marks" class="pi pi-pencil act" v-tooltip.top="'Редактировать'"
               @click.stop="openSessionEdit(s)" />
            <!-- принудительное закрытие — только у незакрытой сессии, по праву оператора -->
            <i v-if="canForceCloseSession(s)" class="pi pi-lock act danger"
               data-testid="session-force-close"
               v-tooltip.top="'Закрыть принудительно (пробелы — уровнем грейда)'"
               @click.stop="forceCloseSession(s)" />
            <i v-if="!isClosedSession(s) && (perms.edit_marks || canHardDelete)"
               class="pi pi-trash act danger"
               v-tooltip.top="canHardDelete ? 'Удалить (soft/hard)' : 'Удалить (soft)'"
               @click.stop="deleteSession(s)" />
          </span>
        </template>
      </Column>
    </AppTable>

    <!-- большая паутинка -->
    <Dialog v-model:visible="radarBig" modal :header="`Паутинка: ${typeTitle(kind)}`"
            :style="{ width: '96vw' }" :content-style="{ height: '88vh' }" :maximizable="true">
      <RadarChart v-if="radar && radar.axis?.length" :axis="radar.axis" :self="radar.self"
                  :manager="radar.manager" :norm="radar.norm"
                  :session1="sessionSeries[0]" :session2="sessionSeries[1]"
                  :session1-default="sessionDefaults[0]" :session2-default="sessionDefaults[1]"
                  :session1-label="compareKeys[0]?.split('|')[1]"
                  :session2-label="compareKeys[1]?.split('|')[1]"
                  height="84vh" />
    </Dialog>

    <!-- редактирование/просмотр сессии (по пунктам её версии схемы) -->
    <Dialog v-model:visible="sessionEditVisible" modal :header="sessionEditReadonly
      ? `Просмотр разметки (${sessionEditSession?.version ? `v${sessionEditSession.version}, архив` : 'историческая'})`
      : 'Редактирование разметки'" style="width: 640px">
      <div class="mark-table" style="max-height: 420px">
        <div v-for="row in sessionEditRows" :key="row.item_id" class="mark-row">
          <span class="mark-name" v-tooltip.top="sessionRowTip(row)">{{ row.item }}</span>
          <Select v-if="!sessionEditReadonly" v-model="sessionEditDraft[row.item_id]"
                  :options="gradeOptions" option-label="label" option-value="value" filter size="small" />
          <span v-else class="muted small">{{ row.level }} (вес {{ row.weight }}, норма {{ row.norm }}{{ row.meets ? '' : ' — не зачёт' }})</span>
          <!-- системные значения видны и в редактировании — иначе их можно молча перезаписать -->
          <Tag v-if="row.is_default" value="по умолчанию" severity="warn"
               data-testid="default-mark-badge" />
        </div>
      </div>
      <!-- сводка соответствия норме по категориям (вид разметки открытой сессии) -->
      <div v-if="sessionEditSummary.length" data-testid="norm-summary" style="margin-top:8px">
        <Message v-for="c in sessionEditSummary" :key="c.category" severity="warn">
          {{ c.category }}: не зачтено {{ c.failed }} из {{ c.items }} пунктов, дефицит {{ c.diff }} ур.
        </Message>
      </div>
      <Message v-if="sessionEditReadonly" severity="info" :sticky="true" style="margin-top:8px">
        Закрытая сессия архивной версии схемы — только просмотр по пунктам своей версии.
      </Message>
      <Button v-if="!sessionEditReadonly" label="Сохранить изменения" size="small"
              :loading="busy" @click="saveSessionEdit" />
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import { computed, onMounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import Message from 'primevue/message'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import RadarChart from './RadarChart.vue'
import { competenciesApi, assignmentsApi, reassessmentApi, staffApi } from '../api/endpoints'
import type { CompetencyTypeRow, MatrixRow, RadarData, RadarVersion } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { useAuth } from '../stores/auth'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useToast } from 'primevue/usetoast'

const props = defineProps<{ employeeId: string | number
  perms: Record<string, boolean>
  gradeOptions: { label: string; value: string }[]
  grade?: string
  empName?: string }>()

const toast = useToast()
const confirmDialog = useAppConfirm()
const auth = useAuth()

/** вкладки типов — из реестра (порядок order_no), дефолт — первый активный */
const types = ref<CompetencyTypeRow[]>([])
const kind = ref('')
/** Активная сессия ассесмента (change 3 v2): open или pending_approval —
 *  разметка только внутри неё; стороны с подтверждением, утверждающий. */
type SessionSide = { role: string; type_code: string | null; status: string
  return_comment?: string }
const activeSession = ref<{ id: number; goal: string; deadline: string
  status: string; sides: SessionSide[]; approver_user_id?: number | null } | null>(null)

async function loadActiveSession() {
  try {
    const pairs: any[] = await competenciesApi.assessmentSessions(Number(props.employeeId))
    const open = pairs.find((p) => p.status === 'open' || p.status === 'pending_approval')
    activeSession.value = open
      ? { id: open.id, goal: open.goal, deadline: open.deadline,
          status: open.status, sides: open.sides || [],
          approver_user_id: open.approver_user_id }
      : null
  } catch { activeSession.value = null }
}

const GOAL_LABELS: Record<string, string> = {
  probation: 'испытательный срок', baseline: 'задать базу', regular: 'плановый',
  promotion: 'на повышение', review: 'перф-ревью',
}
function goalLabel(goal: string): string { return GOAL_LABELS[goal] || goal }

function sessionStatusLabel(status: string): string {
  return ({ open: 'в работе', pending_approval: 'на утверждении', approved: 'утверждена',
            completed: 'завершена', expired: 'истекла' } as Record<string, string>)[status] || status
}

function sideLabel(s: SessionSide): string {
  return s.role === 'self' ? 'Самооценка'
    : `Оценка (${s.type_code || ''})${s.status === 'submitted' ? ' ✓' : ''}`
}

/** моя сторона в активной сессии: self — у сотрудника, manager — по текущему типу */
const mySide = computed<SessionSide | null>(() => {
  const s = activeSession.value
  if (!s) return null
  const role = props.perms.is_self && !props.perms.edit_marks ? 'self' : 'manager'
  return (s.sides || []).find((x) =>
    x.role === role && (role === 'self' || x.type_code === kind.value)) || null
})
const mySideDraft = computed(() =>
  activeSession.value?.status === 'open' && mySide.value?.status === 'draft')

async function confirmMySide() {
  const side = mySide.value
  if (!activeSession.value || !side) return
  busy.value = true
  try {
    await competenciesApi.confirmSessionSide(activeSession.value.id, side.role, side.type_code)
    toast.add({ severity: 'success', summary: 'Сторона подтверждена', life: 4000 })
    markMode.value = false
    await Promise.all([loadActiveSession(), load()])
  } catch { /* raise уже показал ошибку */ } finally { busy.value = false }
}

async function approveSession() {
  if (!activeSession.value) return
  busy.value = true
  try {
    await competenciesApi.approveSession(activeSession.value.id)
    toast.add({ severity: 'success', summary: 'Сессия утверждена', life: 4000 })
    await Promise.all([loadActiveSession(), load()])
  } catch { /* raise уже показал ошибку */ } finally { busy.value = false }
}

/** возврат анкеты утверждающим */
const returnVisible = ref(false)
const returnSide = ref<{ role: string; type_code: string | null } | null>(null)
const returnComment = ref('')
const returnOptions = computed(() =>
  ((activeSession.value?.sides || []) as SessionSide[]).map((s) => ({
    label: sideLabel(s), value: { role: s.role, type_code: s.type_code },
  })))

async function submitReturn() {
  if (!activeSession.value || !returnSide.value || !returnComment.value.trim()) return
  busy.value = true
  try {
    await competenciesApi.returnSessionSide(activeSession.value.id,
      returnSide.value.role, returnSide.value.type_code, returnComment.value.trim())
    toast.add({ severity: 'success', summary: 'Анкета возвращена в работу', life: 4000 })
    returnVisible.value = false
    returnComment.value = ''
    await Promise.all([loadActiveSession(), load()])
  } catch { /* raise уже показал ошибку */ } finally { busy.value = false }
}

/** назначенное мне утверждение по этому сотруднику (kind assessment-approval) */
const approvalHere = ref(false)

/** запуск ассесмента: модалка выбора цели (объект действия + дедлайн по цели) */
const startVisible = ref(false)
const startGoal = ref('regular')
const GOAL_OPTIONS = [
  { label: 'Плановый', value: 'regular' },
  { label: 'Задать базу (30 дней)', value: 'baseline' },
  { label: 'Испытательный срок (30 дней)', value: 'probation' },
  { label: 'На повышение', value: 'promotion' },
  { label: 'Перф-ревью', value: 'review' },
]
const goalDeadlineHint = computed(() =>
  ['baseline', 'probation'].includes(startGoal.value) ? '30 дней' : '90 дней (по умолчанию)')

async function startAssessment() {
  startGoal.value = 'regular'
  startVisible.value = true
}

async function confirmStart() {
  busy.value = true
  try {
    // админ обходит мин-период с причиной (гейт запуска): фиксируем цель запуска
    const reason = auth.me?.role === 'admin'
      ? `цель: ${goalLabel(startGoal.value)} (обход мин-периода)` : ''
    const sess = await competenciesApi.createSession(Number(props.employeeId),
      startGoal.value, reason)
    activeSession.value = { id: sess.id, goal: sess.goal, deadline: sess.deadline,
      status: 'open', sides: (sess as any).sides || [], approver_user_id: null }
    startVisible.value = false
    await load()  // сессия пинит версии — строки под её снапшот
    toast.add({ severity: 'success', summary: `Сессия #${sess.id} запущена — задания разосланы`, life: 4000 })
  } catch { /* raise уже показал ошибку */ } finally { busy.value = false }
}

/** Орг-семантика разметки (правило бэка save_mark): line-manager — только soft,
 *  functional-manager — только hard; прочие держатели ROLE_U_COMPETENCY_MARKS —
 *  любые типы; self-разметка — сам сотрудник по любому типу. Кнопка недоступного
 *  типа не предлагается (инцидент 17.11: активная кнопка → 403 на сохранении). */
const canMarkThisType = computed(() => {
  if (props.perms.is_self && !props.perms.edit_marks) return true
  if (!props.perms.edit_marks) return false
  const role = auth.me?.role
  if (role === 'line-manager') return kind.value === 'soft'
  if (role === 'functional-manager') return kind.value === 'hard'
  return true
})
const orgMarkHint = computed(() =>
  auth.me?.role === 'line-manager'
    ? 'Линейный руководитель размечает только soft-компетенции'
    : 'Функциональный руководитель размечает только hard-компетенции')
/** селектор версий: 0 = последняя актуальная, иначе matrix_id версии */
const selectedMatrixId = ref(0)
const versionOptions = ref<RadarVersion[]>([])
const STATUS_LABELS: Record<string, string> = {
  active: 'текущая', deprecated: 'устаревшая', archived: 'архивная',
}
const radar = ref<RadarData | null>(null)
const matrixRows = ref<MatrixRow[]>([])
const sessions = ref<any[]>([])
const compareInfoVisible = ref(false)
const markMode = ref(false)
const markDraft = ref<Record<number, string>>({})
const radarBig = ref(false)
const compareKeys = ref<string[]>([])
const sessionSeries = ref<any[]>([null, null])
/** системные значения сравниваемых сессий — полые точки на паутинке */
const sessionDefaults = ref<(boolean[] | null)[]>([null, null])
const sessionEditVisible = ref(false)
const sessionEditRows = ref<SessionDetailRow[]>([])
const sessionEditDraft = ref<Record<number, string>>({})
const sessionEditReadonly = ref(false)
const sessionEditSession = ref<any>(null)
/** сводка незачётов норм по категориям для открытой сессии */
const sessionEditCategories = ref<Record<string, { category: string; items: number; failed: number; diff: number }[]>>({})
/** число пунктов версий схем — для признака «закрыта» у сессий архивных версий */
const versionItemsCount = ref<Record<number, number>>({})
const busy = ref(false)
/** выбранная категория детализации (чипы под радаром) */
const detailCat = ref<string | null>(null)
/** режим «требования следующей степени» — полигон нормы грейда N+1 */
const nextNormMode = ref(false)

const canHardDelete = computed(() => auth.can('ROLE_D_COMPETENCY_SESSION'))
const canReassess = computed(() => auth.can('ROLE_U_COMPETENCY_REASSESSMENT'))

/** счётчик полноты сессии: «X/Y» — покрыто пунктов версии (X ≤ Y), без лишних слов */
function completenessText(s: any): string {
  const total = versionItemsCount.value[s.matrix_id]
  if (total === undefined) return String(s.marks)
  return `${Math.min(s.marks, total)}/${total}`
}

/** опции селектора версий: 0 — текущая (последняя актуальная), далее — с меткой статуса */
const versionSelectOptions = computed(() => {
  const active = versionOptions.value.find((v) => v.status === 'active')
  return [
    { label: active ? `Текущая (v${active.version})` : 'Текущая', value: 0 },
    ...versionOptions.value.filter((v) => v.status !== 'active')
      .map((v) => ({ label: `v${v.version} — ${STATUS_LABELS[v.status] || v.status}`, value: v.matrix_id })),
  ]
})

/** история — разметки выбранной версии (дефолт: только текущей версии) */
const visibleSessions = computed(() => sessions.value.filter((s: any) => selectedMatrixId.value
  ? s.matrix_id === selectedMatrixId.value : s.is_current !== false))

/** бейдж выбранной версии схемы у вкладок и в подписи радара */
const currentVersionBadge = computed(() => {
  if (selectedMatrixId.value) {
    const v = versionOptions.value.find((x) => x.matrix_id === selectedMatrixId.value)
    return v ? `схема v${v.version}` : ''
  }
  const act = versionOptions.value.find((v) => v.status === 'active')
  return act ? `схема v${act.version}` : ''
})

/** человекочитаемое имя типа — заголовок вкладки реестра */
function typeTitle(code: string): string {
  return types.value.find((t) => t.code === code)?.title || code
}

/** средняя норма полигона (для сводки «Комментарии и инсайты») */
const avgNorm = computed(() => {
  const n = radar.value?.norm
  const vals = (Array.isArray(n) ? n : [n]).filter((v): v is number => v != null)
  return vals.length ? (vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(1) : '—'
})

/** категории с >1 пунктом — только им предлагается детализация (реш. спеки) */
const chipCats = computed(() => (radar.value?.categories || []).filter((c) => c.items.length > 1))
const detail = computed(() => radar.value?.categories?.find((c) => c.name === detailCat.value) || null)

/** серии сравниваемых сессий внутри детализации (по пунктам категории) */
function detailSession(n: 1 | 2): (number | null)[] | null {
  if (!detail.value || !sessionSeries.value[n - 1]) return null
  return detail.value.items.map((i) => ((i as Record<string, unknown>)[`session_${n}`] as number | null) ?? null)
}

function toggleDetail(name: string) {
  detailCat.value = detailCat.value === name ? null : name
}

/** клик по зоне подписи оси на самом радаре — тот же вход, что и чип; ось шлёт
 * каноническое имя, не-категории (одно-пунктовые оси) игнорируются */
function onAxisClick(name: string) {
  if (chipCats.value.some((c) => c.name === name)) toggleDetail(name)
}

/** следующая степень: грейд N+1 для просмотра норм без запуска ассесмента */
const nextGrade = computed(() => {
  if (!props.grade) return undefined
  const idx = props.gradeOptions.findIndex((g) => g.value === props.grade)
  return idx >= 0 ? props.gradeOptions[idx + 1]?.value : undefined
})
const normModes = computed(() => [
  { label: 'Моя степень', value: false },
  { label: `Следующая (${nextGrade.value})`, value: true },
])

/** сводка норм вида разметки открытой сессии */
const sessionEditSummary = computed(() => {
  const ak = sessionEditSession.value?.assessor_kind as string
  return (ak && sessionEditCategories.value[ak]) || []
})

/** закрытая сессия архивной версии: все пункты версии покрыты — read-only (реш. 6) */
function isClosedSession(s: any): boolean {
  if (s.is_current !== false || !s.matrix_id) return false
  const total = versionItemsCount.value[s.matrix_id]
  return total !== undefined && s.marks >= total
}

loadActiveSession()
onMounted(async () => {
  try { types.value = await competenciesApi.types() } catch { types.value = [] }
  kind.value = types.value[0]?.code || ''
  if (kind.value) await load()
})
watch(kind, () => { selectedMatrixId.value = 0; load() })

/** норма чьего грейда рисуется полигоном (режим «следующая степень» — грейд N+1) */
function normGradeParam(): string | undefined {
  return nextNormMode.value && nextGrade.value ? nextGrade.value : undefined
}

/** смена версии в селекторе: график по выбранной версии, сравнения сбрасываются */
async function onVersionChange() {
  compareKeys.value = []
  sessionSeries.value = [null, null]
  sessionDefaults.value = [null, null]
  await loadRadar()
}

async function loadRadar() {
  if (!kind.value) { radar.value = null; versionOptions.value = []; return }
  try {
    radar.value = await competenciesApi.radar(props.employeeId, kind.value,
      undefined, normGradeParam(), selectedMatrixId.value || undefined)
    versionOptions.value = radar.value?.versions || []
  } catch { radar.value = null; versionOptions.value = [] }
}

async function load() {
  detailCat.value = null
  await loadRadar()
  try {
    matrixRows.value = await competenciesApi.matrix(props.employeeId, kind.value)
    matrixRows.value.forEach((r) => {
      // предзаполнение: последняя разметка, при её отсутствии — уровень грейда
      // сотрудника (норма грейда, как у системных отметок)
      const last = (props.perms.edit_marks ? r.manager?.level : r.self?.level) || ''
      const normGrade = props.grade && props.gradeOptions.some((g) => g.value === props.grade)
        ? props.grade : ''
      markDraft.value[r.item_id] = last || normGrade
    })
  } catch { matrixRows.value = [] }
  try {
    sessions.value = await competenciesApi.sessions(props.employeeId, kind.value)
  } catch { sessions.value = [] }
  // пункты версий сессий — признак «закрыта» (read-only) и счётчик полноты «X/Y»
  const counts: Record<number, number> = {}
  for (const mid of [...new Set(sessions.value
    .filter((s: any) => s.matrix_id)
    .map((s: any) => s.matrix_id as number))]) {
    try { counts[mid] = (await competenciesApi.matrixItems(mid)).length
    } catch { /* нет доступа — считаем сессию незакрытой */ }
  }
  versionItemsCount.value = counts
  compareKeys.value = []
  sessionSeries.value = [null, null]
  sessionDefaults.value = [null, null]
  // назначено ли мне утверждение сессии этого сотрудника (kind assessment-approval)
  try {
    const mine = await assignmentsApi.mine()
    approvalHere.value = mine.some((a) =>
      ['pending', 'notified'].includes(a.status)
      && a.kind === 'assessment-approval'
      && a.subject?.id === Number(props.employeeId))
  } catch { approvalHere.value = false }
}

function sessionKey(s: any): string { return `${s.type_code}|${s.date}` }
function seriesColor(s: any): string {
  const idx = compareKeys.value.indexOf(sessionKey(s))
  return idx === 0 ? '#9333ea' : idx === 1 ? '#0d9488' : '#94a3b8'
}
function sessionRowClass(data: any) {
  // сравнение — только manager-сессии; список уже отфильтрован по выбранной версии
  if (data.assessor_kind !== 'manager') return 'row-disabled'
  return compareKeys.value.includes(sessionKey(data)) ? 'row-selected' : ''
}
function rowLevel(row: any): string {
  const lvl = row.manager?.level || row.self?.level
  return (lvl && row.descriptions?.[lvl]) || 'описания нет'
}

/** текущий уровень пункта (последняя разметка) — контекст у формы оценки */
function currentLevel(row: any): string {
  const lvl = props.perms.edit_marks
    ? (row.manager?.level || row.self?.level) : (row.self?.level || row.manager?.level)
  return lvl || '—'
}

async function toggleCompare(s: any) {
  // в списке только сессии выбранной версии — сравнение всегда внутри одной версии
  if (s.assessor_kind !== 'manager') return
  const key = sessionKey(s)
  if (compareKeys.value.includes(key)) {
    compareKeys.value = compareKeys.value.filter((k) => k !== key)
  } else {
    compareKeys.value = [...compareKeys.value, key].slice(-2)
  }
  await refreshCompareSeries()
}

async function refreshCompareSeries() {
  if (!compareKeys.value.length) {
    sessionSeries.value = [null, null]
    sessionDefaults.value = [null, null]
    return
  }
  const dates = compareKeys.value.map((k) => k.split('|')[1])
  const r = await competenciesApi.radar(props.employeeId, kind.value, dates, normGradeParam(),
    selectedMatrixId.value || undefined)
  sessionSeries.value = [r.session_1 || null, r.session_2 || null]
  sessionDefaults.value = [r.session_1_default || null, r.session_2_default || null]
}

async function saveMarks() {
  busy.value = true
  const assessorKind = props.perms.is_self && !props.perms.edit_marks ? 'self' : 'manager'
  try {
    let saved = 0
    for (const row of matrixRows.value) {
      const level = markDraft.value[row.item_id]
      if (!level) continue
      await competenciesApi.createMark({
        session_id: activeSession.value?.id,
        employee_id: Number(props.employeeId), item_id: row.item_id, level,
        assessor_kind: assessorKind,
      })
      saved++
    }
    toast.add({ severity: 'success', summary: `Черновик сохранён (${saved} пунктов)`, life: 4000 })
    markMode.value = false
    await Promise.all([loadActiveSession(), load()])
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Ошибка', detail: errMsg(e), life: 8000 })
  } finally { busy.value = false }
}

async function downloadSession(s: any) {
  try {
    const blob = await competenciesApi.sessionXlsx(props.employeeId, s.type_code, s.date)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `marking-${props.employeeId}-${s.type_code}-${s.date}.xlsx`
    a.click()
    URL.revokeObjectURL(url)
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Не удалось выгрузить', detail: errMsg(e), life: 8000 })
  }
}

/** строка просмотра сессии: пункты версии сессии + выставленные уровни + норма/зачёт */
type SessionDetailRow = {
  item_id: number; item: string; category: string
  descriptions: Record<string, string>
  assessor_kind: 'self' | 'manager'; level: string; weight: number
  norm: number; meets: boolean
  is_default?: boolean
}

function sessionRowTip(row: SessionDetailRow): string {
  return row.descriptions?.[row.level] || 'описания нет'
}

async function openSessionEdit(s: any) {
  sessionEditSession.value = s
  sessionEditReadonly.value = isClosedSession(s)
  sessionEditDraft.value = {}
  // сессия показывается по пунктам своей версии схемы (у архивной — свои пункты);
  // дедуп по item_id — date-based выборка может вернуть строку пункта дважды
  const body = await competenciesApi.sessionDetail(props.employeeId, s.type_code, s.date)
  sessionEditCategories.value = body.categories || {}
  const seen = new Set<number>()
  sessionEditRows.value = body.rows
    .filter((r: SessionDetailRow) => r.assessor_kind === s.assessor_kind)
    .filter((r: SessionDetailRow) => (seen.has(r.item_id) ? false : seen.add(r.item_id)))
  sessionEditRows.value.forEach((r: SessionDetailRow) => {
    sessionEditDraft.value[r.item_id] = r.level
  })
  sessionEditVisible.value = true
}

async function saveSessionEdit() {
  const s = visibleSessions.value.find((x) => sessionKey(x) === compareKeys.value[0]) || visibleSessions.value[0]
  if (!s) return
  busy.value = true
  try {
    const r = await competenciesApi.editSession(props.employeeId, s.type_code, s.date, sessionEditDraft.value)
    toast.add({ severity: 'success', summary: `Изменено пунктов: ${Object.keys(r.changed || {}).length} (аудит записан)`, life: 4000 })
    sessionEditVisible.value = false
    await load()
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Ошибка', detail: errMsg(e), life: 8000 })
  } finally { busy.value = false }
}

/** принудительное закрытие доступно оператору у незакрытой сессии (для закрытых кнопки нет) */
function canForceCloseSession(s: any): boolean {
  if (!canReassess.value || !s.matrix_id) return false
  const total = versionItemsCount.value[s.matrix_id]
  return total !== undefined && s.marks < total
}

async function forceCloseSession(s: any) {
  const total = versionItemsCount.value[s.matrix_id]
  if (!total) return
  let name = ''
  let grade = ''
  try {
    const card = await staffApi.card(props.employeeId)
    name = card.full_name
    grade = card.grade || ''
  } catch { /* имя/грейд в подтверждении не критичны */ }
  const ok = await confirmDialog.ask({
    header: 'Закрыть разметку принудительно?',
    message: `Кого: ${name || `сотрудник #${props.employeeId}`}`
      + `\nСхема: ${typeTitle(s.type_code)} (v${s.version || '—'}, #${s.matrix_id})`
      + `\nВид: ${s.assessor_kind === 'self' ? 'самооценка' : 'руководительская'}`
      + `\nНепокрыто: ${total - s.marks} из ${total}`
      + (grade ? `\nБудет проставлен грейд: ${grade}` : ''),
    okLabel: 'Закрыть принудительно', danger: true,
  })
  if (ok === null) return
  try {
    const res = await reassessmentApi.forceClose({
      employee_id: Number(props.employeeId), matrix_id: s.matrix_id,
      assessor_kind: s.assessor_kind,
    })
    toast.add({ severity: 'success',
                summary: `Проставлено системных отметок: ${res.system_marks}`, life: 5000 })
    await load()
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Ошибка', detail: errMsg(e), life: 8000 })
  }
}

async function deleteSession(s: any) {
  const mode = await confirmDialog.ask({
    header: `Удалить разметку ${typeTitle(s.type_code)} от ${s.date}?`,
    message: 'Скрытая сессия исчезает из истории и сравнений; восстановить может админ.',
    choices: [
      { label: 'Скрыть (soft)', value: 'soft' },
      ...(canHardDelete.value ? [{ label: 'Удалить навсегда', value: 'hard' }] : []),
    ],
    okLabel: 'Удалить',
    danger: true,
  })
  if (mode === null) return
  try {
    await competenciesApi.deleteSession(props.employeeId, s.type_code, s.date, mode === 'hard')
    toast.add({ severity: 'success', summary: mode === 'hard' ? 'Удалено навсегда' : 'Скрыто (soft delete)', life: 4000 })
    await load()
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Ошибка', detail: errMsg(e), life: 8000 })
  }
}
</script>

<style scoped>
.session-panel { display: flex; gap: 8px; align-items: center; flex-wrap: wrap;
  border: 1px solid #e2e8f0; border-radius: 10px; padding: 8px 12px; margin: 10px 0;
  background: #f8fafc; }
.side-chip { display: inline-flex; }
.mark-actions { display: flex; gap: 10px; margin-top: 10px; }
.return-form { display: flex; flex-direction: column; gap: 10px; }
.return-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
.kv { display: flex; justify-content: space-between; gap: 10px; font-size: 0.9rem; }
.mark-current { min-width: 90px; text-align: right; }
.w100 { width: 100%; box-sizing: border-box; }
.comp-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; flex-wrap: wrap; gap: 10px; }
.kind-row { display: flex; align-items: center; gap: 10px; }
.info-ico { cursor: help; margin-left: 8px; font-size: 0.9rem; }
/* построчная сетка; графики в одну строку: холсты одинаковой высоты, стартуют
   на одном Y → легенды внизу в одну линию, ничего не прыгает при кликах */
.charts-row { display: flex; gap: 14px; align-items: stretch; }
.comp-radar { position: relative; flex: 0 0 44%; min-width: 440px; }
.comp-detail { min-width: 0; flex: 1 1 0; }
.radar-toolbar { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; flex-wrap: wrap; }
.radar-tools { display: flex; align-items: center; gap: 8px; }
.cat-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 4px 0 8px; }
.chips-hint { margin-right: 2px; }
.cat-chip { border: 1px solid var(--p-surface-300, #cbd5e1); background: var(--p-surface-0, #fff);
  border-radius: 14px; padding: 2px 10px; font-size: 0.8rem; cursor: pointer; }
.cat-chip:hover { border-color: #2563eb; }
.cat-chip.active { background: #2563eb; border-color: #2563eb; color: #fff; }
.chip-count { opacity: 0.7; margin-left: 5px; font-size: 0.72rem; }
.comp-insights { margin-top: 4px; }
.comp-insights h2 { margin: 6px 0; }
.mark-form-head { display: flex; gap: 12px; margin-bottom: 8px; }
.mark-table { max-width: 620px; }
.mark-row { display: flex; align-items: center; gap: 12px; padding: 4px 0; }
.mark-name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mark-select { width: 200px; flex-shrink: 0; }
.acts { display: flex; gap: 10px; }
.act { cursor: pointer; color: #2563eb; }
.act:hover { color: #1d4ed8; }
.act.danger { color: #dc2626; }
.small { font-size: 0.78rem; }
/* строки истории — в одну строку: версии, даты и статусы не переносятся */
.history-table :deep(td) { white-space: nowrap; }
@media (max-width: 1000px) {
  .charts-row { flex-direction: column; }
  .comp-radar { min-width: 0; }
}
</style>
