<template>
  <div class="page">
    <h1>Оценки</h1>
    <AssignmentGuide />

    <!-- счётчик у пункта меню = то, что ждёт именно вас (совпадает с числом «Требует действия») -->
    <p class="muted small counters-note" data-testid="counters-note">
      <i class="pi pi-info-circle" />
      «Требует действия» — ваш шаг: задания, анкеты подчинённых, сессии на утверждении и разбор.
      Бейдж у пункта меню считает только задания. «Ожидают» — действий не требуют:
      у каждой строки названо, чего ждёт и кто сделает.
    </p>

    <!-- ОДНА ТАБЛИЦА: задания, утверждение сессий и разбор — строками; состояние
         выбирает, какие строки показаны («Все» снимает фильтр состояния — поиск
         и прочие фильтры тогда по всем оценкам). У ожидающих — причина и следующий шаг -->
    <section :data-testid="`hub-${stateFilter}`">
      <AppTable :value="stateRows" row-key="key" data-testid="assignments-table" removable-sort
                attention="queue">
        <template #filters>
          <!-- поиск — общий вид всех таблиц: рамка с лупой (f-search); текст «Поиск:» в
               подсказке не нужен — и в ряду четырёх полей он обрезался -->
          <span class="f-search">
            <i class="pi pi-search" />
            <InputText v-model="q" placeholder="ФИО, тип задания" size="small" class="w100"
                       data-testid="hub-q" />
          </span>
          <Select v-model="fType" :options="typeOptions" option-label="label" option-value="value"
                  placeholder="Тип задания" show-clear size="small" class="f-field" data-testid="hub-type" />

          <Select v-model="fEmployee" :options="employeeOptions" option-label="label"
                  option-value="value" placeholder="Сотрудник" show-clear size="small"
                  class="f-field" data-testid="hub-employee" />
          <OrgUnitTreeSelect v-model="unitId" size="small" class="f-field" testid="hub-unit" />
          <label v-if="hasSubordinates" class="filter-toggle">
            <Checkbox v-model="subordinatesOnly" binary input-id="f-sub" data-testid="subordinates-filter" />
            по моим подчинённым
          </label>
        </template>
        <template #quick>
          <!-- состояние — быстрым фильтром с числами; по умолчанию «Требует действия» -->
          <FilterChips v-model="stateModel" :multiple="false" testid="hub-state" aria-label="Состояние"
                       :options="stateOptions" />
        </template>
        <Column header="ФИО" sortable sort-field="name">
          <template #body="{ data: r }">{{ r.name }}</template>
        </Column>
        <Column header="Специализация · грейд · команда">
          <template #body="{ data: r }">
            <!-- части не рвутся внутри («Старший 1»), перенос — по разделителю -->
            <span v-if="!profileParts(r).length">—</span>
            <template v-for="(part, i) in profileParts(r)" :key="i">
              <span v-if="i"> · </span><span class="nowrap">{{ part }}</span>
            </template>
          </template>
        </Column>
        <Column header="Тип задания" sortable sort-field="typeTitle">
          <template #body="{ data: r }">
            {{ r.typeTitle }}
            <!-- сторона самооценки из контекста задания («харды» / «софты»): два задания
                 одного вида различаются подписью, а не только числом пунктов -->
            <Tag v-if="r.sideLabel" :value="r.sideLabel" severity="info" class="nowrap"
                 data-testid="task-side"
                 v-tooltip.top="`Сторона самооценки: ${r.sideLabel}`" />
            <!-- задание выполняется по разрешению администратора (change
                 competency-assessor-exception): право роли снято, только эта сессия;
                 тег короткий и одной строкой — полный текст в подсказке: длинный
                 распирал колонку на 1280 и ломил соседние заголовки -->
            <!-- сторона на повторном подтверждении (change
                 competency-assessor-reconfirmation): кто, когда, кем и почему исключили
                 из оценки — та же подсказка, что у стороны сессии (change tooltip-lines) -->
            <Tag v-if="r.reconfirmation" value="повторное подтверждение" severity="warn" class="nowrap"
                 data-testid="task-reconfirmation"
                 v-tooltip.top="{ value: reconfirmationTip(r.reconfirmation), class: 'tip-wide' }" />
            <Tag v-if="r.byPermission" value="по разрешению" severity="info" class="nowrap"
                 data-testid="task-by-permission"
                 v-tooltip.top="{ value: 'Право роли снято\n\nЗадание выполняется по разрешению администратора\nТолько на эту сессию', class: 'tip-wide' }" />
            <!-- цель и дедлайн сессии — под видом задания (спека: цель видна в заданиях сессии) -->
            <span v-if="r.typeNote" data-testid="session-goal" class="muted small session-goal">{{ r.typeNote }}</span>
            <!-- комментарий утверждающего к возврату — в карточке задания -->
            <div v-if="r.returnComment" class="returned" data-testid="return-comment">
              Возвращено на доработку: «{{ r.returnComment }}»
            </div>
          </template>
        </Column>
        <Column header="Состояние" style="width: 170px" sortable sort-field="state">
          <template #body="{ data: r }">
            <Tag :value="r.stateTag" :severity="r.stateSeverity" class="nowrap"
                 :data-testid="r.state === 'action' ? 'state-active' : `state-${r.state}`" />
            <span v-if="r.stateNote" class="muted small state-note">{{ r.stateNote }}</span>
            <!-- неполноценность сессии видна до утверждения и до разбора:
                 системные оценки, принудительное закрытие стороны -->
            <span v-if="r.marks.length" class="acts marks"
                  :data-testid="r.approval ? `approval-marks-${r.approval.session_id}` : undefined">
              <Tag v-for="m in r.marks" :key="m" :value="m" severity="warn" />
            </span>
          </template>
        </Column>
        <Column header="Что ждёт / почему">
          <template #body="{ data: r }">
            <span v-if="r.waiting" class="small" data-testid="waiting-reason">{{ r.waiting }}</span>
            <!-- причина видна в сессии сотрудника — туда и ведём -->
            <router-link v-if="r.sessionLink" :to="r.sessionLink" class="ulink small session-link"
                         data-testid="waiting-session-link">к сессии сотрудника →</router-link>
          </template>
        </Column>
        <!-- действия — иконками с подсказкой (дизайн-схема §2): слово действия — в подсказке и aria-label -->
        <Column header="Действия" style="width: 110px">
          <template #body="{ data: r }">
            <span class="acts">
              <!-- действие прямо на исполнение -->
              <Button v-if="r.actionTitle" :icon="ACTION_ICONS[r.action as keyof typeof ACTION_ICONS]" text rounded size="small"
                      severity="primary" :aria-label="r.actionTitle" v-tooltip.top="r.actionTitle"
                      :data-testid="`act-${r.action}`" @click="act(r)" />
              <template v-if="r.action === 'approve'">
                <Button icon="pi pi-check" text rounded size="small" severity="success"
                        :aria-label="`Утвердить сессию #${r.approval!.session_id}`"
                        v-tooltip.top="`Утвердить сессию #${r.approval!.session_id}`"
                        data-testid="act-approve" @click="approveFromHub(r.approval!)" />
                <Button icon="pi pi-undo" text rounded size="small" severity="warn"
                        :aria-label="`Вернуть на доработку сессию #${r.approval!.session_id}`"
                        v-tooltip.top="`Вернуть на доработку сессию #${r.approval!.session_id}`"
                        data-testid="act-return" @click="openReturn(r.approval!)" />
              </template>
              <!-- анкета подчинённого ждёт решения (change self-review-acceptance):
                   принять / вернуть с комментарием / пиры на месте. Права действий —
                   серверные can_* (Ф2: право раньше списка). Значки и severity —
                   как в реестре «Анкеты цикла» (принцип 1: одна роль — один вид) -->
              <template v-if="r.selfAccept?.can_accept || r.selfAccept?.can_return">
                <Button v-if="r.selfAccept!.can_accept" icon="pi pi-check-circle" text rounded size="small"
                        severity="success" aria-label="Принять анкету"
                        v-tooltip.top="'Принять анкету'"
                        data-testid="hub-act-self-accept" @click="acceptSelf(r.selfAccept!)" />
                <Button v-if="r.selfAccept!.can_return" icon="pi pi-undo" text rounded size="small"
                        severity="secondary" aria-label="Вернуть на доработку"
                        v-tooltip.top="'Вернуть на доработку'"
                        data-testid="hub-act-self-return" @click="openSelfReturn(r.selfAccept!)" />
                <Button v-if="r.selfAccept!.can_accept" icon="pi pi-users" text rounded size="small"
                        severity="primary" aria-label="Пиры сотрудника"
                        v-tooltip.top="'Пиры сотрудника'"
                        data-testid="hub-act-self-peers" @click="openSelfPeers(r.selfAccept!)" />
              </template>
              <!-- разбор — действие администратора: проверяет и правит оценки, закрывает.
                   Утверждающему строка даёт ссылку в карточку сотрудника (оценки правит
                   только администратор — действия, ведущего в отказ, не показываем) -->
              <Button v-if="r.action === 'review' && isAdmin" icon="pi pi-check-circle" text rounded size="small"
                      severity="primary" aria-label="Разобрать сессию"
                      v-tooltip.top="'Разобрать сессию: проверить и поправить оценки, закрыть разбор'"
                      data-testid="act-review" @click="openReview(r)" />
              <Button v-else-if="r.action === 'review' && r.sessionLink" icon="pi pi-eye" text rounded size="small"
                      severity="primary" aria-label="Открыть карточку сотрудника"
                      v-tooltip.top="'Открыть карточку сотрудника'" data-testid="act-review-link"
                      @click="router.push(r.sessionLink)" />
            </span>
          </template>
        </Column>
      </AppTable>

      <Message v-if="loaded && !stateRows.length" :severity="stateFilter === 'action' ? 'info' : 'secondary'"
               :data-testid="stateFilter === 'action' ? 'empty-queue' : 'empty-filter'">
        {{ EMPTY_TEXT[stateFilter] }}
      </Message>
    </section>

    <!-- возврат на доработку из хаба: тот же диалог, что и в блоке сессии -->
    <SessionReturnDialog v-model:visible="returnVisible" :session-id="returnRow?.session_id || 0"
                         :sides="returnRow?.sides || []" :executors="returnExecutors"
                         :employee-name="returnRow?.employee.name" @done="load" />

    <!-- возврат анкеты на доработку (change self-review-acceptance): комментарий
         обязателен — сотрудник увидит его в «Моём ревью»; Esc и крестик закрывают
         без действия. Вид — как в реестре: заголовок с ФИО, возврат — secondary,
         опасное действие решается подтверждением -->
    <Dialog v-model:visible="selfReturnVisible" modal
            :header="`Вернуть анкету на доработку — ${selfReturnRow?.employee_name ?? ''}`"
            style="width: 540px" data-testid="self-return-dialog">
      <div class="return-form">
        <label class="comment-label">
          Комментарий — что доработать
          <Textarea v-model="selfReturnComment" rows="3" class="w100"
                    data-testid="self-return-comment"
                    placeholder="Например: добавьте измеримый результат по второму достижению" />
        </label>
        <small v-if="selfReturnError" class="p-error" data-testid="self-return-error">
          {{ selfReturnError }}
        </small>
        <p class="muted small" style="margin:0">
          Анкета снова черновик: сотрудник правит и отправляет снова, комментарий виден в «Моём ревью».
        </p>
        <Button label="Вернуть" severity="secondary" :loading="selfReturnBusy"
                data-testid="self-return-ok" @click="submitSelfReturn" />
      </div>
    </Dialog>

    <!-- пиры анкеты на месте: существующий диалог (change self-review-acceptance) -->
    <PeerEditDialog v-if="selfPeersRow" :employee-id="selfPeersRow.employee_id"
                    :employee-name="selfPeersRow.employee_name" :team="selfPeersRow.department"
                    :cycle-id="selfPeersRow.cycle_id"
                    @close="selfPeersRow = null" />

    <!-- разбор сессии из очереди разбора: правка оценок и закрытие разбора -->
    <SessionReviewDialog v-if="reviewTarget" v-model:visible="reviewVisible"
                         :session-id="reviewTarget.sessionId" :employee-id="reviewTarget.employeeId"
                         :employee-name="reviewTarget.employeeName" :subtitle="reviewTarget.subtitle"
                         @reviewed="load" />

    <!-- форма оценки коллеги -->
    <Dialog v-model:visible="peerVisible" modal :header="peerCurrent?.subject?.name || 'Оценка коллеги'"
            style="width: 640px">
      <div v-for="(ach, i) in peerDetail?.achievements || []" :key="i" class="ach">
        <p class="ach-text">{{ ach.text }}</p>
        <div class="rate-row">
          <span class="muted">Оценка:</span>
          <SelectButton v-model="peerRatings[i]" :options="letterOptions" option-label="label"
                        option-value="value" :allow-empty="true" />
          <span v-if="peerRatings[i]" class="muted">{{ letterWords[peerRatings[i] as string] }}</span>
        </div>
      </div>
      <p v-if="!peerDetail?.achievements?.length" class="muted">
        Селф-ревью коллеги ещё не отправлено — оценка станет доступна после.
      </p>
      <h3>Свободная обратная связь</h3>
      <Textarea v-model="peerFreeText" :rows="4" class="w100"
                placeholder="Чем помог, что стоит продолжать, что улучшить…" />
      <div class="actions">
        <Button label="Закрыть" text @click="peerVisible = false" />
        <div style="flex: 1"></div>
        <Button label="Отправить оценку" :loading="peerBusy" :disabled="!peerDetail?.achievements?.length"
                @click="submitPeer" />
      </div>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import AppTable from '../components/AppTable.vue'
import OrgUnitTreeSelect from '../components/OrgUnitTreeSelect.vue'
import { orgSubtreeNames, useOrgUnits } from '../composables/useOrgUnits'
import { useSessionGoals } from '../composables/useSessionGoals'
import FilterChips from '../components/FilterChips.vue'
import PeerEditDialog from '../components/PeerEditDialog.vue'
import SessionReturnDialog from '../components/SessionReturnDialog.vue'
import SessionReviewDialog from '../components/SessionReviewDialog.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import { useToast } from 'primevue/usetoast'
import AssignmentGuide from '../components/AssignmentGuide.vue'
import { assignmentsApi, competenciesApi, reviewsApi, staffApi } from '../api/endpoints'
import type { ApprovalQueueRow, AssignmentDto, ReviewQueueRow, SelfReviewRow } from '../api/endpoints'
import { isActiveCycle } from '../domain/cycle'
import { fetchAll } from '../domain/fetchAll'
import { reconfirmationTip } from '../domain/reconfirmation'
import { useAuth } from '../stores/auth'
import { useAppConfirm } from '../composables/useAppConfirm'

const route = useRoute()
const router = useRouter()
const toast = useToast()
const auth = useAuth()
const confirmDialog = useAppConfirm()
const mineRows = ref<AssignmentDto[]>([])
const subordinateIds = ref<Set<number>>(new Set())
const approvalRows = ref<ApprovalQueueRow[]>([])
const reviewRows = ref<ReviewQueueRow[]>([])
/** анкеты подчинённых, ждущие решения руководителя (change self-review-acceptance) */
const toAcceptRows = ref<SelfReviewRow[]>([])
/** циклы очереди анкет на принятие — id → название (строка называет цикл) */
const cycleNames = ref<Record<number, string>>({})
const loaded = ref(false)

const isAdmin = computed(() => auth.me?.role === 'admin')
const hasSubordinates = computed(() => !!auth.me?.has_subordinates)

const OPEN = ['pending', 'notified']
const isOpen = (a: AssignmentDto) => OPEN.includes(a.status)
/** активно — требует моих действий (с ним же считает бейдж меню бэк); ждёт
 *  условия — «Ожидают», без действий */
const isActive = (a: AssignmentDto) => isOpen(a) && !a.blocked_reason
/** задания списка: утверждение сессий живёт строкой утверждения — здесь не дублируется */
const isListed = (a: AssignmentDto) => a.kind !== 'assessment-approval'

/** тип задания — что требуется пройти (hard/soft/коллега/селф-ревью) */
function typeKey(a: AssignmentDto): string {
  if (a.kind === 'competency-manager') return `manager:${String(a.context?.matrix_kind || '')}`
  return a.kind
}
const TYPE_TITLES: Record<string, string> = {
  'competency-self': 'Самооценка компетенций',
  'peer-review': 'Оценка коллеги', 'self-review': 'Карточка селф-ревью',
}
function typeTitle(a: AssignmentDto): string {
  if (a.kind === 'competency-manager') return `Оценка · ${String(a.context?.matrix_kind || 'компетенции')}`
  if (a.kind === 'peer-review') {
    const role = String(a.context?.assessor_role || '')
    const label = ({ 'line-manager': 'как лин. рукль', 'functional-manager': 'как функц. рукль',
      peer: 'как пир' } as Record<string, string>)[role]
    return label ? `Оценка коллеги · ${label}` : 'Оценка коллеги'
  }
  return TYPE_TITLES[a.kind] || a.kind_title
}

function progressOf(a: AssignmentDto): { covered: number; total: number } {
  const ms = (a.progress?.matrices || []) as { covered: number; total: number }[]
  return {
    covered: ms.reduce((s, m) => s + m.covered, 0),
    total: ms.reduce((s, m) => s + m.total, 0),
  }
}
function progressText(a: AssignmentDto): string {
  const { covered, total } = progressOf(a)
  // «N из M» с расшифровкой: что это за числа (заполнено/всего)
  return total ? `заполнено ${covered} из ${total} пунктов` : ''
}

/** моя часть выполнена, а сессия ещё не закрыта — промежуточное состояние:
 *  задание остаётся в «Ожидают» (действий нет). Возвращённая сторона — не тут:
 *  подтверждённое прежде задание устарело, исполнителю выдано новое активное */
const isWaitingForOthers = (a: AssignmentDto) =>
  !isOpen(a) && !a.side_returned
  && (a.session_status === 'open' || a.session_status === 'pending_approval')

/** «моя часть готова» — чего ждём дальше: незавершённые стороны сессии (роли и
 *  типы, без имён — их бэк отдаёт только администратору), затем утверждение */
function sessionNote(a: AssignmentDto): string {
  if (a.session_status === 'open') {
    const waiting = (a.session_waiting || []).map((w) =>
      w.role === 'self' ? 'самооценку' : `оценку ${w.type_code}`)
    return waiting.length
      ? `моя часть готова · ждём: ${waiting.join(', ')} — затем сессия уйдёт на утверждение`
      : 'моя часть готова · сессия в работе'
  }
  const labels: Record<string, string> = {
    pending_approval: 'моя часть готова · сессия на утверждении',
    approved: 'сессия утверждена', completed: 'сессия завершена', expired: 'сессия истекла',
    annulled: 'сессия аннулирована',
  }
  return labels[a.session_status || ''] || ''
}

// ---- единая строка хаба: задание, утверждение сессии или разбор ----
type HubState = 'action' | 'waiting' | 'done'
type HubRow = {
  key: string
  state: HubState
  employeeId: number | null
  name: string; spec: string; grade: string; unit: string
  typeKey: string; typeTitle: string
  /** стадия строки в машине своей сущности и момент требования — порядок внимания
   *  (Т12): источники отдают их строкой, хаб мерджит четыре источника у себя */
  stage: number | null
  moment: string | null
  /** сторона самооценки из контекста задания («харды» / «софты»); у прочих строк пусто */
  sideLabel: string
  /** задание исполняется по разрешению администратора (change
   *  competency-assessor-exception): право роли снято, только эта сессия */
  byPermission: boolean
  /** сторона задания ждёт повторного подтверждения — подтвердившего исключили из оценки */
  reconfirmation: AssignmentDto['reconfirmation']
  /** строка под типом задания: цель и срок сессии */
  typeNote: string
  returnComment: string | null
  stateTag: string; stateSeverity: 'warn' | 'secondary' | 'success'; stateNote: string
  /** метки неполноценности сессии (системные оценки, принудительное закрытие стороны) */
  marks: string[]
  /** «Что ждёт / почему»: причина ожидания текстом бэкенда, у строк с действием — пусто */
  waiting: string | null
  /** сессия сотрудника с этой строкой — куда ведёт ссылка причины */
  sessionLink: string | null
  action: 'self' | 'manager' | 'self-review' | 'peer' | 'approve' | 'review' | null
  actionTitle: string | null
  task?: AssignmentDto
  approval?: ApprovalQueueRow
  /** id сессии к разбору — строкам очереди разбора (диалог «Разобрать сессию») */
  reviewSessionId?: number
  /** анкета подчинённого на принятие — строкам очереди to_accept (принять/вернуть/пиры) */
  selfAccept?: SelfReviewRow
}

/** текст действия словами: ведёт прямо на исполнение */
function taskAction(a: AssignmentDto): HubRow['action'] {
  if (a.kind === 'competency-self') return 'self'
  if (a.kind === 'competency-manager') return 'manager'
  if (a.kind === 'self-review') return 'self-review'
  if (a.kind === 'peer-review') return 'peer'
  return null
}
function actionTitle(action: HubRow['action'], a?: AssignmentDto): string | null {
  if (action === 'self') return a && progressOf(a).covered > 0 ? 'Продолжить самооценку' : 'Начать самооценку'
  if (action === 'manager') return 'Заполнить оценку'
  if (action === 'self-review') return 'Заполнить селф-ревью'
  if (action === 'peer') return 'Оценить коллегу'
  return null
}
/** иконки действий строки — словарь дизайн-схемы (03-UI-DESIGN §2); слово действия — в подсказке */
const ACTION_ICONS: Record<NonNullable<HubRow['action']>, string> = {
  self: 'pi pi-user', manager: 'pi pi-pencil', 'self-review': 'pi pi-file-edit',
  peer: 'pi pi-users', approve: 'pi pi-check', review: 'pi pi-eye',
}

function sessionLinkOf(employeeId: number | null, sessionId: number | null | undefined): string | null {
  return employeeId && sessionId ? `/staff/${employeeId}?session=${sessionId}` : null
}

function taskRow(a: AssignmentDto): HubRow {
  const state: HubState = isActive(a) ? 'action' : (isOpen(a) || isWaitingForOthers(a)) ? 'waiting' : 'done'
  const action = state === 'action' ? taskAction(a) : null
  const sessionLink = a.subject?.id && a.session_id && state !== 'action'
    ? sessionLinkOf(a.subject.id, a.session_id) : null
  return {
    key: `t-${a.id}`,
    state,
    employeeId: a.subject?.id ?? null,
    name: a.subject?.name || a.assignee?.name || '—',
    spec: a.subject?.functional_group || '', grade: a.subject?.grade || '', unit: a.subject?.org_unit || '',
    typeKey: typeKey(a), typeTitle: typeTitle(a),
    stage: a.stage ?? null,
    moment: a.moment ?? null,
    sideLabel: String(a.context?.side_label || ''),
    byPermission: a.by_permission === true,
    reconfirmation: a.reconfirmation ?? null,
    typeNote: a.session_goal
      ? `цель: ${goalLabel(a.session_goal)}${a.session_deadline ? ` · до ${sessionDeadline(a.session_deadline)}` : ''}`
      : '',
    returnComment: a.return_comment || null,
    stateTag: state === 'action' ? 'требует действия' : state === 'waiting' ? 'неактивно' : 'готово',
    stateSeverity: state === 'action' ? 'warn' : state === 'waiting' ? 'secondary' : 'success',
    // причина ожидания — текст бэкенда: у пайр-задания он называет состояние селф-ревью коллеги
    waiting: state === 'waiting'
      ? (a.blocked_reason || sessionNote(a) || 'ждёт условия') : null,
    sessionLink,
    action,
    actionTitle: actionTitle(action, a),
    // просроченное задание видно и без фильтра «просроченные»
    stateNote: [a.overdue ? 'просрочено' : '', progressText(a)].filter(Boolean).join(' · '),
    marks: [],
    task: a,
  }
}

function approvalRow(r: ApprovalQueueRow): HubRow {
  return {
    key: `a-${r.session_id}`,
    state: 'action',
    employeeId: r.employee.id,
    name: r.employee.name,
    spec: r.employee.functional_group || '', grade: r.employee.grade || '', unit: r.employee.org_unit || '',
    typeKey: 'approval', typeTitle: 'Утверждение сессии',
    stage: r.stage ?? null,
    moment: r.moment ?? null,
    sideLabel: '',
    byPermission: false,
    reconfirmation: null,
    typeNote: `сессия #${r.session_id} · цель: ${goalLabel(r.goal)} · до ${r.deadline}`,
    returnComment: null,
    stateTag: 'требует действия', stateSeverity: 'warn', stateNote: '',
    marks: [
      r.defaults > 0 ? `по норме: ${r.defaults}` : '',
      r.forced ? 'закрыта принудительно' : '',
    ].filter(Boolean),
    waiting: 'все стороны подтвердили свои оценки — сессия ждёт утверждения',
    sessionLink: sessionLinkOf(r.employee.id, r.session_id),
    action: 'approve', actionTitle: null,
    approval: r,
  }
}

function reviewRow(r: ReviewQueueRow): HubRow {
  const marks = [
    r.defaults_at_close > 0 ? `по норме грейда: ${r.defaults_at_close}` : '',
    r.forced ? 'закрыта принудительно' : '',
  ].filter(Boolean)
  return {
    key: `r-${r.session_id}`,
    state: 'action',
    employeeId: r.employee.id,
    name: r.employee.name,
    spec: r.employee.functional_group || '', grade: r.employee.grade || '', unit: r.employee.org_unit || '',
    typeKey: 'review', typeTitle: 'Разбор сессии',
    stage: r.stage ?? null,
    moment: r.moment ?? null,
    sideLabel: '',
    byPermission: false,
    reconfirmation: null,
    typeNote: `сессия #${r.session_id} · цель: ${goalLabel(r.goal)} · ${sessionStatusLabel(r.status)}`,
    returnComment: null,
    stateTag: 'требует разбора', stateSeverity: 'warn', stateNote: '', marks,
    // администратору — где закрыть; утверждающему — кто закрывает
    waiting: `разбор не закрыт: ${marks.join(', ')}. ` + (isAdmin.value
      ? 'Разбор закрывается здесь действием «Разобрать сессию»: администратор проверяет и правит оценки'
      : 'Оценки проверяет и правит администратор, он же закрывает разбор'),
    sessionLink: sessionLinkOf(r.employee.id, r.session_id),
    action: 'review', actionTitle: null,
    reviewSessionId: r.session_id,
  }
}

/** строка хаба: анкета подчинённого, ждущая решения руководителя (change
 *  self-review-acceptance) — принять, вернуть с комментарием, поправить пиров */
function selfAcceptRow(r: SelfReviewRow): HubRow {
  return {
    key: `sr-${r.id}`,
    state: 'action',
    employeeId: r.employee_id,
    name: r.employee_name,
    // те же поля, что у строк заданий: сервер отдаёт функц-группу и грейд
    spec: r.spec || '', grade: r.grade || '', unit: r.department || '',
    typeKey: 'self-accept', typeTitle: 'Анкета сотрудника',
    stage: r.stage ?? null,
    moment: r.moment ?? null,
    sideLabel: '',
    byPermission: false,
    reconfirmation: null,
    // очередь — по всем живым циклам: строка называет цикл анкеты
    typeNote: [
      r.submitted_at
        ? `отправлена ${new Date(r.submitted_at).toLocaleDateString('ru-RU')}` : '',
      cycleNames.value[r.cycle_id] ?? '',
    ].filter(Boolean).join(' · '),
    returnComment: null,
    stateTag: 'требует действия', stateSeverity: 'warn', stateNote: '', marks: [],
    waiting: 'Анкета подчинённого ждёт вашего решения',
    sessionLink: null,
    action: null, actionTitle: null,
    selfAccept: r,
  }
}

// ---- фильтры ----
/** all — фильтр состояния снят: таблица показывает все оценки под общими фильтрами,
 *  требующие действия — первыми */
type StateFilter = 'all' | 'action' | 'waiting' | 'done'
const STATE_ORDER: HubState[] = ['action', 'waiting', 'done']
const STATE_TITLES: Record<StateFilter, string> = {
  all: 'Все оценки', action: 'Требует действия', waiting: 'Ожидают', done: 'Завершено',
}
const EMPTY_TEXT: Record<StateFilter, string> = {
  all: 'Оценок с такими фильтрами нет',
  action: 'Ничего не ждёт: всё заполнено или переоценка ещё не запускалась',
  waiting: 'Ожидающих заданий нет',
  done: 'Завершённых заданий нет',
}
const stateFilter = ref<StateFilter>('action')
const subordinatesOnly = ref(false)
const q = ref('')
const fType = ref<string | null>(null)
const fEmployee = ref<number | null>(null)
const unitId = ref<number | null>(null)

/** все строки хаба под общими фильтрами (подчинённые, поиск, тип, сотрудник,
 *  подразделение); состояние поверх них выбирает фильтр состояния */
const commonRows = computed<HubRow[]>(() => {
  const rows: HubRow[] = [
    ...approvalRows.value.map(approvalRow),
    ...reviewRows.value.map(reviewRow),
    ...toAcceptRows.value.map(selfAcceptRow),
    ...mineRows.value.filter(isListed).map(taskRow),
  ]
  return rows.filter((r) => {
    if (subordinatesOnly.value && !(r.employeeId && subordinateIds.value.has(r.employeeId))) return false
    const needle = q.value.trim().toLowerCase()
    if (needle && !(r.name.toLowerCase().includes(needle)
      || r.typeTitle.toLowerCase().includes(needle))) return false
    if (fType.value && r.typeKey !== fType.value) return false
    if (fEmployee.value && r.employeeId !== fEmployee.value) return false
    if (unitNames.value && !unitNames.value.has(r.unit)) return false
    return true
  })
})
const countOf = (state: HubState) => commonRows.value.filter((r) => r.state === state).length
/** плашки состояния — с числом строк в каждом */
const stateOptions = computed(() => [
  { value: 'all', label: STATE_TITLES.all, count: commonRows.value.length },
  ...STATE_ORDER.map((value) => ({ value, label: STATE_TITLES[value], count: countOf(value) })),
])
/** одна нажатая плашка; отжатая — «Все» */
const stateModel = computed({
  get: () => [stateFilter.value],
  set: (values: string[]) => { stateFilter.value = (values[0] || 'all') as StateFilter },
})
/** порядок внимания (Т12): стадия по убыванию (справа налево по местам машины),
 *  при одной стадии — самая ранняя работа первой (момент по возрастанию), равные —
 *  по ключу; строка без стадии — после стадийных, дальше по моменту */
const byAttention = (a: HubRow, b: HubRow): number => {
  if (a.stage != null && b.stage != null && a.stage !== b.stage) return b.stage - a.stage
  // строка без стадии — после строк со стадией; при равных стадиях — дальше по моменту
  if (a.stage != null && b.stage == null) return -1
  if (a.stage == null && b.stage != null) return 1
  if (a.moment && b.moment && a.moment !== b.moment) return a.moment < b.moment ? -1 : 1
  if (a.moment) return -1
  if (b.moment) return 1
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0
}
const stateRows = computed<HubRow[]>(() => {
  const rows = commonRows.value
  if (stateFilter.value !== 'all') {
    return rows.filter((r) => r.state === stateFilter.value).sort(byAttention)
  }
  const rank = (r: HubRow) => STATE_ORDER.indexOf(r.state)
  return [...rows].sort((a, b) => rank(a) - rank(b) || byAttention(a, b))
})
/** колонка «Специализация · грейд · команда»: заполненные части через разделитель */
const profileParts = (r: HubRow): string[] => [r.spec, r.grade, r.unit].filter(Boolean)

const typeOptions = computed(() => {
  const seen = new Map<string, string>()
  for (const r of commonRows.value) seen.set(r.typeKey, r.typeTitle)
  return [...seen.entries()].map(([value, label]) => ({ label, value }))
})
const employeeOptions = computed(() => {
  const seen = new Map<number, string>()
  for (const a of mineRows.value) {
    if (a.subject?.id) seen.set(a.subject.id, a.subject.name || '')
  }
  return [...seen.entries()].map(([value, label]) => ({ label, value }))
})
/** выбранный узел — вместе со всеми вложенными: строка любой командой внутри него */
const { units } = useOrgUnits()
const unitNames = computed(() => orgSubtreeNames(units.value, unitId.value))

/** ссылка «← К моим заданиям» из блока сессии карточки (?employee=N): хаб
 *  открывается на заданиях этого сотрудника во всех состояниях; параметр расходуется */
watch(() => route.query.employee, (wanted) => {
  const id = Number(wanted)
  if (!(id > 0)) return
  fEmployee.value = id
  stateFilter.value = 'all'
  void router.replace({ query: { ...route.query, employee: undefined } })
}, { immediate: true })

function act(r: HubRow) {
  const a = r.task
  if (!a) return
  if (a.kind === 'self-review') {
    // анкета именно того цикла, чьё задание (после возврата — возвращённая), а не
    // первый открытый цикл; без цикла в контексте — как прежде
    const cycleId = a.context?.cycle_id
    void router.push(cycleId
      ? { path: '/my-review', query: { cycle_id: String(cycleId) } } : '/my-review')
  } else if (a.kind === 'peer-review') {
    void openPeer(a)
  } else if (a.subject?.id) {
    // сразу к форме разметки нужного типа (deep link: ?type= выбирает вкладку,
    // ?edit=1 открывает форму) — без поиска сотрудника в списке
    const type = String(a.context?.matrix_kind || '')
    void router.push({ path: `/staff/${a.subject.id}/comp`, query: { edit: '1', ...(type ? { type } : {}) } })
  }
}

// ---- утверждение из хаба ----
/** названия целей — из API: интерфейс своего словаря не хранит (change
 *  competency-wave-followups) */
const { goalLabel, ensure: loadGoals } = useSessionGoals()
void loadGoals()

/** человеческая подпись статуса в строке разбора (там только закрытые с результатом) */
const REVIEW_STATUS_LABELS: Record<string, string> = {
  completed: 'завершена', approved: 'утверждена', expired: 'истекла',
}
function sessionStatusLabel(status: string): string {
  return REVIEW_STATUS_LABELS[status] || status
}

/** ISO-дата дедлайна сессии в короткий формат (05.12.2026); 'T00:00:00' — дата
 *  читается как локальная, а не UTC-полночь (в отрицательной зоне уезжала на день) */
function sessionDeadline(d: string | null | undefined): string {
  return d ? new Date(`${d}T00:00:00`).toLocaleDateString('ru-RU') : ''
}

/** у сессии с признаками (системные оценки или принудительное закрытие) утверждение —
 *  осознанное: в подтверждение добавляется пояснение последствий */
function approvalMessage(r: ApprovalQueueRow): string {
  const head = `Кого: ${r.employee.name}\nСессия #${r.session_id} · цель «${goalLabel(r.goal)}»\n\n`
  if (r.defaults > 0 || r.forced) {
    return head
      + `Оценки выставлены не оценивающими: по норме грейда — ${r.defaults}`
        + (r.forced ? ' · сторона закрыта принудительно' : '') + '.\n'
      + 'Результат вступит в силу, а сессия попадёт в «Требует разбора» — '
      + 'администратор найдёт её в реестре и закроет разбор.\n\n'
      + 'Правки — только администратору.'
  }
  return head + 'Результат всех участников вступает в силу; правки — только администратору.'
}

async function approveFromHub(r: ApprovalQueueRow) {
  const ok = await confirmDialog.ask({
    header: 'Утвердить сессию',
    message: approvalMessage(r),
    okLabel: 'Утвердить',
  })
  if (ok === null) return
  try {
    await competenciesApi.approveSession(r.session_id)
    toast.add({ severity: 'success', summary: 'Сессия утверждена', life: 4000 })
    window.dispatchEvent(new Event('prtool:refresh-unread'))
    await load()
  } catch { /* raise уже показал ошибку */ }
}

const returnVisible = ref(false)
const returnRow = ref<ApprovalQueueRow | null>(null)/** админу рядом со стороной — назначенные исполнители */
const returnExecutors = computed<Record<string, string[]>>(() => {
  const out: Record<string, string[]> = {}
  if (!isAdmin.value) return out
  for (const p of returnRow.value?.participants || []) {
    out[p.role === 'self' ? 'self' : `manager-${p.type_code}`] = p.assigned.map((a) => a.full_name)
  }
  return out
})
function openReturn(r: ApprovalQueueRow) {
  returnRow.value = r
  returnVisible.value = true
}

// ---- анкеты подчинённых на принятие (change self-review-acceptance) ----

/** принять анкету: подтверждение с объектом действия («Кого: ФИО») — мисклик
 *  опознаётся до ОК; текста у действия нет — решение очевидно из него самого */
async function acceptSelf(r: SelfReviewRow) {
  const ok = await confirmDialog.ask({
    header: 'Принять анкету',
    message: `Кого: ${r.employee_name}\n\n`
      + 'Анкета попадёт в реестр «Анкеты цикла»; на оценки пиров её разошлёт сам переход '
      + '«Начать оценки пиров» — когда все анкеты цикла приняты.',
    okLabel: 'Принять',
  })
  if (ok === null) return
  try {
    await reviewsApi.acceptSelfReview(r.id)
    toast.add({ severity: 'success', summary: 'Анкета принята', life: 4000 })
    window.dispatchEvent(new Event('prtool:refresh-unread'))
    await load()
  } catch { /* raise уже показал ошибку */ }
}

const selfReturnVisible = ref(false)
const selfReturnRow = ref<SelfReviewRow | null>(null)
const selfReturnComment = ref('')
const selfReturnError = ref('')
const selfReturnBusy = ref(false)
// при каждом открытии — чистое поле: данных от прошлого открытия не остаётся
watch(selfReturnVisible, (open) => {
  if (open) { selfReturnComment.value = ''; selfReturnError.value = '' }
})

function openSelfReturn(r: SelfReviewRow) {
  selfReturnRow.value = r
  selfReturnVisible.value = true
}

async function submitSelfReturn() {
  if (!selfReturnRow.value) return
  if (!selfReturnComment.value.trim()) {
    // Ф1: ошибка у поля, запрос не уходит, введённый текст сохраняется
    selfReturnError.value = 'Комментарий обязателен: укажите, что доработать'
    return
  }
  selfReturnBusy.value = true
  try {
    await reviewsApi.returnSelfReview(selfReturnRow.value.id, selfReturnComment.value.trim())
    toast.add({ severity: 'success', summary: 'Анкета возвращена на доработку', life: 4000 })
    window.dispatchEvent(new Event('prtool:refresh-unread'))
    selfReturnVisible.value = false
    await load()
  } catch { /* raise уже показал ошибку */ } finally { selfReturnBusy.value = false }
}

/** пиры анкеты — правятся на месте существующим диалогом */
const selfPeersRow = ref<SelfReviewRow | null>(null)
function openSelfPeers(r: SelfReviewRow) {
  selfPeersRow.value = r
}

/** разбор сессии из очереди разбора: тот же диалог, что в реестре админки
 *  (change assessment-review-correction); после закрытия разбора — перечитать */
const reviewVisible = ref(false)
const reviewTarget = ref<{ sessionId: number; employeeId: number; employeeName: string
  subtitle: string } | null>(null)
function openReview(r: HubRow) {
  reviewTarget.value = {
    sessionId: r.reviewSessionId || 0, employeeId: r.employeeId || 0,
    employeeName: r.name, subtitle: r.marks.join(' · '),
  }
  reviewVisible.value = true
}

// ---- форма оценки коллеги ----
const peerVisible = ref(false)
const peerCurrent = ref<AssignmentDto | null>(null)
const peerDetail = ref<AssignmentDto | null>(null)
const peerRatings = ref<Record<number, string>>({})
const peerFreeText = ref('')
const peerBusy = ref(false)
const letterWords: Record<string, string> = {
  A: 'Превосходит ожидания', B: 'Выше ожиданий', C: 'Соответствует ожиданиям',
  D: 'Ниже ожиданий', E: 'Не соответствует ожиданиям',
}
const letterOptions = Object.entries(letterWords).map(([value, label]) => ({ value, label }))

async function openPeer(a: AssignmentDto) {
  peerCurrent.value = a
  peerRatings.value = {}
  peerFreeText.value = ''
  peerDetail.value = await assignmentsApi.detail(a.id)
  peerVisible.value = true
}

async function submitPeer() {
  if (!peerCurrent.value || !peerDetail.value?.achievements) return
  const expected = peerDetail.value.achievements.map((_: unknown, i: number) => i + 1)
  const payload = expected.filter((i: number) => peerRatings.value[i])
  if (payload.length !== expected.length) {
    toast.add({ severity: 'warn', summary: 'Оцените каждое достижение', life: 6000 })
    return
  }
  peerBusy.value = true
  try {
    await reviewsApi.submitPeerReview(peerCurrent.value.id, {
      ratings: payload.map((i: number) => ({ ach_index: i, letter: peerRatings.value[i] })),
      free_text: peerFreeText.value,
    })
    toast.add({ severity: 'success', summary: 'Оценка отправлена · задание выполнено', life: 4000 })
    peerVisible.value = false
    await load()
  } catch {
    // raise уже показал ошибку — вторым каналом не дублируем
  } finally {
    peerBusy.value = false
  }
}

/** submitted-анкеты моих подчинённых — по всем живым циклам (change
 *  self-review-acceptance): очередь хаба, как и задания, не привязана к одному
 *  «активному» циклу — анкета ждёт решения руководителя, в каком бы цикле ни
 *  была (21.12: «первый живой цикл» в мире с несколькими циклами прятал очередь).
 *  Очередь целиком (П1): у руководителя может быть >50 подчинённых — страница
 *  по умолчанию молча обрезала бы и очередь, и счётчик плашки; тот же fetchAll,
 *  что у «Скачать таблицы» */
async function selfAcceptQueue(): Promise<SelfReviewRow[]> {
  const cycles = await reviewsApi.cycles()
  const live = cycles.filter((c: { stage: string }) => isActiveCycle(c.stage))
  cycleNames.value = Object.fromEntries(
    live.map((c: { id: number; name: string }) => [c.id, c.name]))
  return (await Promise.all(live.map((c: { id: number }) => fetchAll(
    (page: number) => reviewsApi.selfReviews(c.id, { scope: 'to_accept', page, page_size: 200 }),
    200)))).flat()
}

async function load() {
  const [mine, subs, queue, review, toAccept] = await Promise.all([
    assignmentsApi.mine(),
    // фильтр «по моим подчинённым»: subjects из зоны ответственности
    hasSubordinates.value
      ? staffApi.listEmployees({ scope: 'mine' }).catch(() => []) : Promise.resolve([]),
    // очередь утверждения: утверждающему — его, админу — все
    competenciesApi.approvalQueue().catch(() => []),
    // «требует разбора»: строки показываются, только когда они есть
    competenciesApi.reviewQueue().catch(() => []),
    // очередь анкет на принятие — только руководителю с подчинёнными (Ф2:
    // без подчинённых у to_accept нет строк, сервер ответил бы 403 сотруднику)
    hasSubordinates.value ? selfAcceptQueue().catch(() => []) : Promise.resolve([]),
  ])
  mineRows.value = mine
  subordinateIds.value = new Set(subs.map((e: { id: number }) => e.id))
  approvalRows.value = queue
  reviewRows.value = review
  toAcceptRows.value = toAccept
  loaded.value = true
}

onMounted(load)
</script>

<style scoped>
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.counters-note { margin: 0 0 10px; display: flex; gap: 6px; align-items: center; }
.filter-toggle { display: flex; align-items: center; gap: 6px; font-size: 0.88rem;
  cursor: pointer; white-space: nowrap; }
.state-note { margin-left: 6px; }
.nowrap { white-space: nowrap; }
.session-link { display: block; }
/* комментарий возврата — под типом задания */
.returned { color: var(--t-warn); font-size: 0.8rem; margin-top: 2px; white-space: normal; }
/* цель и дедлайн сессии — строкой под видом задания */
.session-goal { display: block; margin-top: 2px; white-space: normal; }
.acts { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
/* действие — словами в одну строку: «Заполнить оценку» не переносится */
.acts:not(.marks) { white-space: nowrap; }
.acts.marks { margin-top: 4px; }
.ach { border: 1px solid var(--t-border); border-radius: 8px; padding: 12px; margin-bottom: 10px; }
/* окно возврата анкеты — по шаблону SessionReturnDialog */
.return-form { display: flex; flex-direction: column; gap: 10px; }
.return-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
.ach-text { margin: 0 0 8px; white-space: pre-wrap; }
.rate-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.w100 { width: 100%; box-sizing: border-box; }
.actions { display: flex; gap: 10px; margin-top: 10px; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>
