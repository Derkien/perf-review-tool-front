<template>
  <div>
    <div class="comp-head">
      <div class="kind-row">
        <!-- селектор версий постоянен: одна версия — неактивен, компоновка
             вкладки не «пляшет» при смене этапа (v3) -->
        <Select v-model="selectedMatrixId" :options="versionSelectOptions"
                option-label="label" option-value="value" size="small"
                :disabled="versionSelectOptions.length < 2"
                data-testid="version-select" @update:model-value="onVersionChange" />
        <SelectButton v-model="kind" :options="types" option-label="title" option-value="code"
                      data-testid="type-tabs" />
        <Tag v-if="currentVersionBadge" :value="currentVersionBadge" severity="secondary"
             data-testid="schema-version-badge" />
      </div>
      <div class="comp-actions">
        <Tag v-if="(perms.edit_marks || perms.is_self) && canMarkThisType && !activeSession" value="сессии нет — запустите ассесмент"
             severity="secondary" />
        <Tag v-else-if="(props.perms.edit_marks || props.perms.is_self) && !canMarkThisType" value="разметка этого типа — не ваша роль"
             severity="secondary" v-tooltip.top="orgMarkHint" />
      </div>
    </div>

    <!-- единая плашка сессии (v3): шапка с кнопками / самооценка по этапам /
         менеджеры по этапам с оценивающими; без сессии — запуск -->
    <div class="session-card" data-testid="session-card">
      <div v-if="activeSession" class="sc-row sc-head">
        <b>Session #{{ activeSession.id }}</b> · цель «{{ goalLabel(activeSession.goal) }}» ·
        дедлайн {{ activeSession.deadline }}
        <Tag :value="sessionStatusLabel(activeSession.status)"
             :severity="activeSession.status === 'pending_approval' ? 'warn'
                        : activeSession.status === 'approved' ? 'success' : 'info'"
             data-testid="session-status-tag" />
        <span class="sc-actions">
          <!-- стейт-машина стороны: не начато → черновик («Продолжить») →
               «Завершить» (подтверждение, полнота обязательна) -->
          <Button v-if="canMarkThisType && mySideDraft && (perms.edit_marks || perms.is_self)"
                  label="Продолжить" severity="primary" size="small"
                  data-testid="open-mark-form-btn" @click="openMarkForm" />
          <Button v-if="canMarkThisType && mySideDraft" label="Завершить"
                  severity="success" size="small" outlined data-testid="confirm-side-btn"
                  v-tooltip.top="'Полнота обязательна: завершить можно только заполненную сторону — этапы с галочками'"
                  @click="confirmMySide" />
          <!-- утверждающий — по заданию утверждения; админ — на любой сессии
               (паритет с бэком: без утверждающего — запуск админом, сид — задание
               не создаётся, сессия иначе висла бы «на утверждении») -->
          <Button v-if="canApprove && activeSession.status === 'pending_approval'"
                  label="Утвердить сессию" severity="success" size="small"
                  data-testid="approve-session-btn" @click="approveSession" />
          <Button v-if="canApprove && activeSession.status === 'pending_approval'"
                  label="Вернуть анкету" severity="warn" size="small" outlined
                  data-testid="return-side-btn" @click="returnVisible = true" />
        </span>
      </div>
      <div v-else class="sc-row sc-head">
        <span class="muted">Сессии ассесмента нет</span>
        <span class="sc-actions">
          <!-- разметка — только внутри сессии (change 3); подтверждённая сторона
               заморожена (v2: подтверждение вместо автозакрытия) -->
          <Button v-if="canMarkThisType && perms.edit_marks && !activeSession"
                  label="Приступить к ассесменту" severity="primary" size="small"
                  data-testid="start-assessment-btn" @click="startAssessment" />
          <Tag v-else-if="perms.is_self && !perms.edit_marks"
               value="нет открытой сессии — запуск у руководителя" severity="secondary" />
        </span>
      </div>
      <!-- самооценка по этапам: галочка = этап полон или вся сторона подтверждена -->
      <div v-if="activeSession" class="sc-row" data-testid="self-stages">
        <span class="sc-label">Самооценка:</span>
        <!-- чип этапа компактен (счётчик непокрытых): перечень пунктов — в тултипе,
             иначе чип с длинным списком разъезжается на всю строку -->
        <span v-for="st in selfStages" :key="st.type_code" class="sc-stage"
              :data-testid="`self-stage-${st.type_code}`"
              v-tooltip.top="`покрыто ${st.covered} из ${st.total} пунктов этапа`"
              :title="st.missing?.length ? `Не размечено: ${st.missing.join(', ')}` : undefined">
          <i class="pi" :class="selfStageDone(st) ? 'pi-check-circle sc-ok' : 'pi-circle muted'" />
          {{ st.type_code }} <b>{{ st.covered }}/{{ st.total }}</b>
          <span v-if="st.missing?.length" class="sc-missing">не размечено: {{ st.missing.length }}</span>
        </span>
        <span v-if="selfSide?.return_comment" class="sc-missing" data-testid="self-returned"
              v-tooltip.top="`Возврат: ${selfSide.return_comment}`">возвращена</span>
        <Tag v-if="selfSide?.status === 'submitted'" value="подтверждена ✓" severity="success" />
      </div>
      <!-- менеджеры по этапам: галочка + оценивающий (имя — утверждающим ролям) -->
      <div v-if="activeSession" class="sc-row" data-testid="manager-stages">
        <span class="sc-label">Менеджер:</span>
        <span v-for="sd in managerSides" :key="sd.type_code || '—'" class="sc-stage"
              :data-testid="`manager-stage-${sd.type_code}`">
          <i class="pi" :class="managerStageDone(sd) ? 'pi-check-circle sc-ok' : 'pi-circle muted'" />
          {{ sd.type_code }}
          <b v-if="managerComp(sd)">{{ managerComp(sd)!.covered }}/{{ managerComp(sd)!.total }}</b>
          <span v-if="sd.return_comment" class="sc-missing"
                v-tooltip.top="`Возврат: ${sd.return_comment}`">возвращена</span>
          <template v-if="managerNames(sd.type_code).length">
            <template v-for="m in managerNames(sd.type_code)" :key="m.id || Math.random()">
              <router-link v-if="m.id" :to="`/staff/${m.id}`" class="sc-mgr">
                <i class="pi pi-user" /> {{ m.full_name }}
              </router-link>
              <span v-else class="muted small sc-mgr"
                    v-tooltip.top="'Оценивающий скрыт: имена видят утверждающие роли'">
                <i class="pi pi-user" /> оценивающий
              </span>
            </template>
          </template>
        </span>
      </div>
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
            <!-- маркер заполненности: сохранено в сессии или предзаполнение (v3) -->
            <i class="pi mark-saved"
               :class="markSavedIds.has(row.item_id) ? 'pi-check-circle sc-ok' : 'pi-circle muted'"
               :data-testid="`mark-saved-${row.item_id}`"
               v-tooltip.top="markSavedIds.has(row.item_id)
                 ? 'Отметка уже сохранена в сессии' : 'Ещё не сохранялось — значение предзаполнено'" />
            <span class="mark-current-wrap" data-testid="mark-current-level"
                  v-tooltip.top="`Текущий уровень (последняя разметка): ${currentLevel(row)}${currentWeight(row) ? ` · вес ${currentWeight(row)}` : ''}; норма: вес ${row.norm}`">
              <span class="current-bar" data-testid="current-bar">
                <i v-for="i in 10" :key="i" class="tick"
                   :class="{ on: i <= (currentWeight(row) || 0), norm: i === row.norm }" />
              </span>
              <span class="muted small">{{ currentLevel(row) }}</span>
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

    <!-- история разметок: сессии-пары (v2) -->
    <h2 style="display:inline-block">История ассесментов</h2>
    <p class="muted" style="margin-top:0">
      Клик по строке — добавить/убрать сессию на паутинку (до двух сравнений).
    </p>
    <div v-if="compareKeys.length === 2" style="margin-bottom: 8px">
      <Button label="Сравнение пар (xlsx)" icon="pi pi-download" size="small" outlined
              data-testid="compare-xlsx-btn" @click="downloadCompare" />
    </div>
    <AppTable :value="sessions" size="small" class="history-table"
               :row-class="sessionRowClass" @row-click="toggleCompare($event.data)">
      <Column header="">
        <template #body="{ data: s }">
          <i class="pi" :style="{ color: seriesColor(s), cursor: 'pointer' }"
             :class="compareKeys.includes(sessionKey(s)) ? 'pi-check-circle' : 'pi-circle'" />
        </template>
      </Column>
      <Column header="Сессия">
        <template #body="{ data: s }">
          <b>#{{ s.id }}</b> · {{ goalLabel(s.goal) }}
        </template>
      </Column>
      <Column header="Статус">
        <template #body="{ data: s }">
          <Tag :value="sessionStatusLabel(s.status)"
               :severity="s.status === 'approved' ? 'success'
                          : s.status === 'pending_approval' ? 'warn'
                          : s.status === 'open' ? 'info' : 'secondary'" />
          <!-- системные отметки: признак живёт у статуса (колонка полноты удалена v3) -->
          <Tag v-if="s.defaults" value="по норме грейда" severity="warn"
               style="margin-left: 6px" data-testid="norm-grade-tag"
               v-tooltip.top="'часть пунктов закрыта системными значениями — принудительное закрытие/истечение срока'" />
        </template>
      </Column>
      <Column header="Версии">
        <template #body="{ data: s }">
          <Tag v-for="v in sessionVersions(s)" :key="v" :value="v" severity="secondary" />
        </template>
      </Column>
      <Column field="deadline" header="Дедлайн" />
      <Column header="Действия">
        <template #body="{ data: s }">
          <span class="acts">
            <i class="pi pi-download act" v-tooltip.top="'Результат сессии (xlsx)'"
               @click.stop="downloadSession(s)" />
            <i class="pi pi-eye act" data-testid="session-view"
               v-tooltip.top="'Матрица соответствий (нормы, зачёты)'"
               @click.stop="openSessionView(s)" />
            <i v-if="perms.edit_marks || canHardDelete" class="pi pi-trash act danger"
               v-tooltip.top="canHardDelete ? 'Удалить (soft/hard)' : 'Удалить (soft)'"
               @click.stop="deleteSessionRow(s)" />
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
                  :session1-label="compareKeys[0]"
                  :session2-label="compareKeys[1]"
                  height="84vh" />
    </Dialog>

    <!-- просмотр сессии: матрица соответствий (обе стороны против норм) -->
    <Dialog v-model:visible="sessionViewVisible" modal
            :header="`Сессия #${sessionView?.id} · ${goalLabel(sessionView?.goal || '')} · ${sessionStatusLabel(sessionView?.status || '')}`"
            style="width: 720px">
      <div class="view-table">
        <div class="view-row view-head muted small">
          <span>Пункт</span><span>Self</span><span>Manager</span><span>Норма</span>
        </div>
        <div v-for="row in sessionViewRows" :key="row.item_id" class="view-row">
          <span class="mark-name" :title="row.category">{{ row.item }}</span>
          <span :class="{ ok: row.self_meets, bad: row.self_meets === false }">
            {{ row.self_level || '—' }}{{ row.self_default ? ' (норма)' : '' }}
          </span>
          <span :class="{ ok: row.manager_meets, bad: row.manager_meets === false }">
            {{ row.manager_level || '—' }}{{ row.manager_default ? ' (норма)' : '' }}
          </span>
          <span class="muted">{{ row.norm }}</span>
        </div>
      </div>
      <!-- сводка незачётов по категориям (матрица соответствий) -->
      <div v-if="sessionViewCategories.length" data-testid="norm-summary" style="margin-top:8px">
        <Message v-for="c in sessionViewCategories" :key="`${c.side}-${c.category}`"
                 severity="warn">
          [{{ c.side === 'self' ? 'самооценка' : 'руководитель' }}] {{ c.category }}:
          не зачтено {{ c.failed }} из {{ c.items }} пунктов, дефицит {{ c.diff }} ур.
        </Message>
      </div>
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
 *  разметка только внутри неё; стороны с подтверждением, утверждающий.
 *  v3: полнота по этапам, оценивающие этапов, история статусов. */
type SessionSide = { role: string; type_code: string | null; status: string
  return_comment?: string }
type StageComp = { type_code: string; covered: number; total: number; missing: string[] }
type ManagerRef = { id: number | null; full_name: string | null }
const activeSession = ref<{ id: number; goal: string; deadline: string
  status: string; sides: SessionSide[]; approver_user_id?: number | null
  completeness?: { self: { covered: number; total: number; stages: StageComp[] } | null
    manager: Record<string, { covered: number; total: number; stages: StageComp[] } | undefined> } | null
  managers?: Record<string, ManagerRef[]>
  status_history?: { status: string; at: string }[] } | null>(null)

async function loadActiveSession() {
  try {
    const pairs: any[] = await competenciesApi.assessmentSessions(Number(props.employeeId))
    const open = pairs.find((p) => p.status === 'open' || p.status === 'pending_approval')
    activeSession.value = open
      ? { id: open.id, goal: open.goal, deadline: open.deadline,
          status: open.status, sides: open.sides || [],
          approver_user_id: open.approver_user_id,
          completeness: open.completeness ?? null,
          managers: open.managers ?? {},
          status_history: open.status_history || [] }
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

/** этапы плашки (v3): самооценка — все типы снапшота, менеджер — по сторонам;
 *  галочка этапа = полнота или вся сторона подтверждена */
const selfSide = computed<SessionSide | null>(() =>
  (activeSession.value?.sides || []).find((x) => x.role === 'self') || null)
const selfStages = computed<StageComp[]>(() =>
  activeSession.value?.completeness?.self?.stages || [])
function selfStageDone(st: StageComp): boolean {
  return selfSide.value?.status === 'submitted' || st.covered >= st.total
}
const managerSides = computed<SessionSide[]>(() =>
  (activeSession.value?.sides || []).filter((x) => x.role === 'manager'))
function managerComp(sd: SessionSide) {
  return activeSession.value?.completeness?.manager?.[sd.type_code || ''] || null
}
function managerStageDone(sd: SessionSide): boolean {
  const comp = managerComp(sd)
  return sd.status === 'submitted' || (!!comp && comp.covered >= comp.total)
}
function managerNames(tc: string | null): ManagerRef[] {
  return (tc && activeSession.value?.managers?.[tc]) || []
}

/** открыть форму разметки; маркеры «уже в сессии» — какие пункты стороны
 *  реально сохранены (v3), предзаполнение видно как незаполненное */
const markSavedIds = ref<Set<number>>(new Set())
async function openMarkForm() {
  markMode.value = true
  markSavedIds.value = new Set()
  if (!activeSession.value) return
  try {
    const body = await competenciesApi.sessionDetail(activeSession.value.id)
    const key = props.perms.is_self && !props.perms.edit_marks ? 'self_level' : 'manager_level'
    markSavedIds.value = new Set((body.rows || [])
      .filter((r: any) => r[key]).map((r: any) => r.item_id as number))
  } catch { /* маркеры не критичны — форма работает и без них */ }
}

async function confirmMySide() {
  const side = mySide.value
  if (!activeSession.value || !side) return
  busy.value = true
  try {
    await competenciesApi.confirmSessionSide(activeSession.value.id, side.role, side.type_code)
    toast.add({ severity: 'success', summary: 'Сторона подтверждена', life: 4000 })
    window.dispatchEvent(new Event('prtool:refresh-unread'))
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
/** утверждающий по заданию либо админ (бэк: «утвердить вправе утверждающий
 *  или администратор»; без утверждающего задание не создаётся) */
const canApprove = computed(() => approvalHere.value || auth.me?.role === 'admin')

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
    const sess = await startOrResolve(reason)
    activeSession.value = { id: sess.id, goal: sess.goal, deadline: sess.deadline,
      status: 'open', sides: (sess as any).sides || [], approver_user_id: null }
    startVisible.value = false
    // перечитываем и сессию: ответ создания не несёт полноту по этапам (v3)
    await Promise.all([loadActiveSession(), load()])
    toast.add({ severity: 'success', summary: `Сессия #${sess.id} запущена — задания разосланы`, life: 4000 })
    window.dispatchEvent(new Event('prtool:refresh-unread'))
  } catch { /* raise уже показал ошибку */ } finally { busy.value = false }
}

/** запуск с разрешением конфликта открытой сессии (change 5): админ выбирает
 *  оповестить о хвосте / принудительно завершить прежнюю; не-админ — отказ */
async function startOrResolve(reason: string) {
  try {
    return await competenciesApi.createSession(Number(props.employeeId),
      startGoal.value, reason)
  } catch (e) {
    const msg = errMsg(e)
    if (!msg.includes('conflict_resolution') || auth.me?.role !== 'admin') throw e
    const choice = await confirmDialog.ask({
      header: 'Открытая сессия уже есть',
      message: `${msg.split(';')[0]}\n\nСотруднику и руководителю уйдёт уведомление, `
        + 'либо прежняя сессия закроется по нормам грейда и запустится новая.',
      choices: [
        { label: 'Оповестить о хвосте', value: 'notify' },
        { label: 'Завершить прежнюю и запустить', value: 'force_close' },
      ],
      okLabel: 'Применить',
    })
    if (choice === null) throw e
    return await competenciesApi.createSession(Number(props.employeeId),
      startGoal.value, reason, choice as 'notify' | 'force_close')
  }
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
/** история — сессии-пары (v2) */
const sessions = ref<any[]>([])
const markMode = ref(false)
const markDraft = ref<Record<number, string>>({})
const radarBig = ref(false)
const compareKeys = ref<string[]>([])
const sessionSeries = ref<any[]>([null, null])
/** системные значения сравниваемых сессий — полые точки на паутинке */
const sessionDefaults = ref<(boolean[] | null)[]>([null, null])
/** просмотр сессии: матрица соответствий */
const sessionViewVisible = ref(false)
const sessionView = ref<any>(null)
const sessionViewRows = ref<any[]>([])
const sessionViewCategories = ref<{ side: string; category: string; items: number
  failed: number; diff: number }[]>([])
const busy = ref(false)
/** выбранная категория детализации (чипы под радаром) */
const detailCat = ref<string | null>(null)
/** режим «требования следующей степени» — полигон нормы грейда N+1 */
const nextNormMode = ref(false)

const canHardDelete = computed(() => auth.can('ROLE_D_COMPETENCY_SESSION'))

/** опции селектора версий: 0 — текущая (последняя актуальная), далее — с меткой статуса */
const versionSelectOptions = computed(() => {
  const active = versionOptions.value.find((v) => v.status === 'active')
  return [
    { label: active ? `Текущая (v${active.version})` : 'Текущая', value: 0 },
    ...versionOptions.value.filter((v) => v.status !== 'active')
      .map((v) => ({ label: `v${v.version} — ${STATUS_LABELS[v.status] || v.status}`, value: v.matrix_id })),
  ]
})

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
      // предзаполнение: последняя разметка, при её отсутствии — уровень нормы
      // пункта (минимальный грейд, покрывающий норму; при отсутствии нормы в
      // матрице — уровень грейда сотрудника, как у системных отметок)
      const last = (props.perms.edit_marks ? r.manager?.level : r.self?.level) || ''
      const normLevel = (r as any).norm_level && props.gradeOptions.some((g) => g.value === (r as any).norm_level)
        ? (r as any).norm_level : ''
      const fallbackGrade = props.grade && props.gradeOptions.some((g) => g.value === props.grade)
        ? props.grade : ''
      markDraft.value[r.item_id] = last || normLevel || fallbackGrade
    })
  } catch { matrixRows.value = [] }
  try {
    sessions.value = await competenciesApi.sessions(props.employeeId)
  } catch { sessions.value = [] }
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

function sessionKey(s: any): string { return String(s.id) }
/** версии схем снапшота сессии (для истории пар) */
function sessionVersions(s: any): string[] {
  const byId = new Map(versionOptions.value.map((v) => [v.matrix_id, v.version]))
  const vs: number[] = []
  for (const mid of (s.matrix_ids || []) as number[]) {
    const v = byId.get(mid)
    if (v !== undefined && !vs.includes(v)) vs.push(v)
  }
  return vs.sort((a, b) => a - b).map((v) => `v${v}`)
}
function seriesColor(s: any): string {
  const idx = compareKeys.value.indexOf(sessionKey(s))
  return idx === 0 ? '#9333ea' : idx === 1 ? '#0d9488' : '#94a3b8'
}
function sessionRowClass(data: any) {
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

/** вес текущего уровня пункта (для мини-шкалы 1–10) */
function currentWeight(row: any): number {
  return (props.perms.edit_marks
    ? (row.manager?.weight ?? row.self?.weight)
    : (row.self?.weight ?? row.manager?.weight)) ?? 0
}

async function toggleCompare(s: any) {
  const key = sessionKey(s)
  if (compareKeys.value.includes(key)) {
    compareKeys.value = compareKeys.value.filter((k) => k !== key)
  } else {
    if (compareKeys.value.length >= 2) return  // третья пара не выбирается
    compareKeys.value = [...compareKeys.value, key]
  }
  await refreshCompareSeries()
}

async function refreshCompareSeries() {
  if (!compareKeys.value.length) {
    sessionSeries.value = [null, null]
    sessionDefaults.value = [null, null]
    return
  }
  const ids = compareKeys.value.map(Number)
  const r = await competenciesApi.radar(props.employeeId, kind.value, ids, normGradeParam(),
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
    const blob = await competenciesApi.sessionXlsx(s.id)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `session-${s.id}.xlsx`
    a.click()
    URL.revokeObjectURL(url)
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Не удалось выгрузить', detail: errMsg(e), life: 8000 })
  }
}

/** сравнение выбранных пар одним файлом (1–2 сессии) */
async function downloadCompare() {
  const ids = compareKeys.value.map(Number)
  if (!ids.length) return
  try {
    const blob = await competenciesApi.xlsxCompare(ids)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'sessions-compare.xlsx'
    a.click()
    URL.revokeObjectURL(url)
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Не удалось выгрузить', detail: errMsg(e), life: 8000 })
  }
}

/** просмотр сессии: матрица соответствий (обе стороны против норм) */
async function openSessionView(s: any) {
  const body = await competenciesApi.sessionDetail(s.id)
  sessionView.value = s
  sessionViewRows.value = body.rows || []
  sessionViewCategories.value = Object.entries(body.categories || {})
    .flatMap(([side, list]) => (list as any[]).map((c) => ({ side, ...c })))
  sessionViewVisible.value = true
}

async function deleteSessionRow(s: any) {
  const mode = await confirmDialog.ask({
    header: `Удалить сессию #${s.id} (${goalLabel(s.goal)})?`,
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
    await competenciesApi.deleteSession(s.id, mode === 'hard')
    toast.add({ severity: 'success', summary: mode === 'hard' ? 'Удалено навсегда' : 'Скрыто (soft delete)', life: 4000 })
    await load()
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Ошибка', detail: errMsg(e), life: 8000 })
  }
}
</script>

<style scoped>
.session-card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 8px 12px;
  margin: 10px 0; background: #f8fafc; display: flex; flex-direction: column; gap: 6px; }
.sc-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.sc-head { font-size: 0.92rem; }
.sc-actions { margin-left: auto; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.sc-label { min-width: 96px; color: #64748b; font-size: 0.85rem; }
.sc-stage { display: inline-flex; align-items: center; gap: 5px; padding: 2px 10px;
  border: 1px solid #cbd5e1; border-radius: 14px; background: #fff; font-size: 0.82rem; }
.sc-ok { color: #16a34a; }
.sc-mgr { display: inline-flex; align-items: center; gap: 3px; color: #2563eb;
  text-decoration: none; font-size: 0.8rem; }
.sc-mgr:hover { color: #1d4ed8; }
.sc-missing { color: #b45309; font-size: 0.72rem; }
.mark-saved { flex-shrink: 0; font-size: 0.85rem; }
.mark-actions { display: flex; gap: 10px; margin-top: 10px; }
.return-form { display: flex; flex-direction: column; gap: 10px; }
.return-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
.kv { display: flex; justify-content: space-between; gap: 10px; font-size: 0.9rem; }
.mark-current-wrap { min-width: 150px; display: inline-flex; align-items: center; gap: 6px; }
.current-bar { display: inline-flex; gap: 1px; }
.current-bar .tick { width: 5px; height: 12px; border-radius: 1px;
  background: #e2e8f0; display: inline-block; }
.current-bar .tick.on { background: #2563eb; }
.current-bar .tick.norm { outline: 2px solid #f59e0b; outline-offset: 0; }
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
.view-table { max-height: 420px; overflow-y: auto; }
.view-row { display: grid; grid-template-columns: 1fr 130px 130px 60px; gap: 10px;
  align-items: center; padding: 3px 0; border-bottom: 1px solid #f1f5f9; }
.view-head { border-bottom: 1px solid #e2e8f0; }
.ok { color: #16a34a; }
.bad { color: #dc2626; }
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
