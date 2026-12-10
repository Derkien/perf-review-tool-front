<template>
  <div class="page">
    <h1>Оценки</h1>
    <AssignmentGuide />

    <!-- очередь утверждения: утверждающему — его сессии, админу — все «на
         утверждении» (самооценка завершена, стороны подтверждены) -->
    <section v-if="approvalRows.length" class="approval-block" data-testid="approval-block">
      <h2>На утверждении <Badge :value="approvalRows.length" /></h2>
      <AppTable :value="approvalRows" data-testid="approval-table">
        <Column header="ФИО">
          <template #body="{ data: r }">{{ r.employee.name }}</template>
        </Column>
        <Column header="Специализация">
          <template #body="{ data: r }">{{ r.employee.functional_group || '—' }}</template>
        </Column>
        <Column header="Грейд">
          <template #body="{ data: r }">{{ r.employee.grade || '—' }}</template>
        </Column>
        <Column header="Команда">
          <template #body="{ data: r }">{{ r.employee.org_unit || '—' }}</template>
        </Column>
        <Column header="Сессия">
          <template #body="{ data: r }">
            <b>#{{ r.session_id }}</b> · {{ goalLabel(r.goal) }} · до {{ r.deadline }}
          </template>
        </Column>
        <!-- неполноценность сессии видна до утверждения (change assessment-session-review) -->
        <Column header="Пометки">
          <template #body="{ data: r }">
            <span v-if="r.defaults > 0 || r.forced" class="acts"
                  :data-testid="`approval-marks-${r.session_id}`">
              <Tag v-if="r.defaults > 0" :value="`по норме: ${r.defaults}`" severity="warn" />
              <Tag v-if="r.forced" value="закрыта принудительно" severity="warn" />
            </span>
          </template>
        </Column>
        <Column header="Действия">
          <template #body="{ data: r }">
            <span class="acts">
              <Button label="Утвердить" size="small" severity="success"
                      :aria-label="`Утвердить сессию #${r.session_id}`"
                      @click="approveFromHub(r)" />
              <Button label="Вернуть на доработку" size="small" severity="warn" outlined
                      :aria-label="`Вернуть на доработку сессию #${r.session_id}`"
                      @click="openReturn(r)" />
            </span>
          </template>
        </Column>
      </AppTable>
    </section>

    <!-- «Требует разбора»: сессии с системными оценками или принудительно закрытой
         стороной, разбор которых не закрыт (change assessment-session-review);
         правка оценок — администратору, разбор закрывается в реестре сессий -->
    <section v-if="reviewRows.length" class="approval-block" data-testid="review-block">
      <h2>Требует разбора <Badge :value="reviewRows.length" /></h2>
      <p class="muted small review-note">
        Сессии с системными оценками или принудительно закрытой стороной. Оценки правит администратор;
        разбор закрывается в реестре сессий действием «Разобрано».
      </p>
      <AppTable :value="reviewRows" data-testid="review-table">
        <Column header="ФИО">
          <template #body="{ data: r }">{{ r.employee.name }}</template>
        </Column>
        <Column header="Сессия">
          <template #body="{ data: r }"><b>#{{ r.session_id }}</b> · {{ goalLabel(r.goal) }}</template>
        </Column>
        <Column header="Статус">
          <template #body="{ data: r }">{{ sessionStatusLabel(r.status) }}</template>
        </Column>
        <Column header="Пометки">
          <template #body="{ data: r }">
            <span class="acts">
              <Tag v-if="r.defaults_at_close > 0" :value="`по норме грейда: ${r.defaults_at_close}`" severity="warn" />
              <Tag v-if="r.forced" value="закрыта принудительно" severity="warn" />
            </span>
          </template>
        </Column>
        <Column header="Действия">
          <template #body="{ data: r }">
            <router-link :to="`/staff/${r.employee.id}?session=${r.session_id}`" class="ulink">
              Открыть карточку
            </router-link>
          </template>
        </Column>
      </AppTable>
    </section>

    <!-- счётчики страницы = то, что ждёт именно вас (совпадает с бейджем пункта меню) -->
    <p class="muted small counters-note" data-testid="counters-note">
      <i class="pi pi-info-circle" />
      Счётчики — только то, что ждёт вашего шага: задания ниже и сессии на утверждении
      (в сумме — бейдж у пункта меню). Задания из «Ожидают» действий не требуют.
    </p>

    <div class="filters">
      <SelectButton v-model="stateFilter" :options="stateOptions" option-label="label"
                    option-value="value" :allow-empty="false" size="small"
                    data-testid="state-filter" />
      <label v-if="hasSubordinates" class="filter-toggle">
        <Checkbox v-model="subordinatesOnly" binary input-id="f-sub" data-testid="subordinates-filter" />
        по моим подчинённым
      </label>
      <InputText v-model="q" placeholder="Поиск: ФИО, тип задания" size="small" />
      <Select v-model="fType" :options="typeOptions" option-label="label" option-value="value"
              placeholder="Тип задания" show-clear size="small" class="grow" />
      <Select v-model="fEmployee" :options="employeeOptions" option-label="label"
              option-value="value" placeholder="Сотрудник" show-clear size="small"
              class="grow" />
      <Select v-model="fUnit" :options="unitOptions" placeholder="Подразделение"
              show-clear size="small" class="grow" />
    </div>

    <!-- ТРЕБУЮТ ДЕЙСТВИЯ: только задания, где нужен шаг пользователя -->
    <template v-if="stateFilter === 'open'">
      <h2>Требуют действия
        <Badge v-if="activeRows.length" :value="activeRows.length" data-testid="active-count"
               v-tooltip.top="'Задания, требующие вашего действия'" />
      </h2>

      <AppTable :value="activeRows" data-testid="assignments-table">
        <Column header="ФИО">
          <template #body="{ data: a }">{{ person(a) }}</template>
        </Column>
        <Column header="Специализация">
          <template #body="{ data: a }">{{ a.subject?.functional_group || '—' }}</template>
        </Column>
        <Column header="Грейд">
          <template #body="{ data: a }"><span class="nowrap">{{ a.subject?.grade || '—' }}</span></template>
        </Column>
        <Column header="Команда">
          <template #body="{ data: a }">{{ a.subject?.org_unit || '—' }}</template>
        </Column>
        <Column header="Тип задания">
          <template #body="{ data: a }">
            {{ typeTitle(a) }}
            <!-- цель и дедлайн сессии — под видом задания (спека: цель видна в заданиях сессии) -->
            <span v-if="a.session_goal" data-testid="session-goal" class="muted small session-goal">
              цель: {{ goalLabel(a.session_goal) }}<template v-if="a.session_deadline"> · до {{ sessionDeadline(a.session_deadline) }}</template>
            </span>
            <!-- комментарий утверждающего к возврату — в карточке задания -->
            <div v-if="a.return_comment" class="returned" data-testid="return-comment">
              Возвращено на доработку: «{{ a.return_comment }}»
            </div>
          </template>
        </Column>
        <Column header="Состояние">
          <template #body="{ data: a }">
            <Tag value="требует действия" severity="warn" data-testid="state-active" />
            <span v-if="a.overdue" class="muted small state-note">просрочено</span>
            <span v-if="progressText(a)" class="muted small state-note">{{ progressText(a) }}</span>
          </template>
        </Column>
        <Column header="Действие">
          <template #body="{ data: a }">
            <!-- действие ведёт прямо к разметке нужного типа (deep link) -->
            <Button icon="pi pi-pencil" text rounded severity="primary"
                    v-tooltip="a.kind === 'peer-review' ? 'Оценить' : 'Заполнить'"
                    :aria-label="a.kind === 'peer-review' ? 'Оценить' : 'Заполнить'"
                    @click="openAssignment(a)" />
          </template>
        </Column>
      </AppTable>

      <Message v-if="loaded && !activeRows.length" severity="info" data-testid="empty-queue">
        Ничего не ждёт: всё заполнено или переоценка ещё не запускалась
      </Message>
    </template>

    <!-- ОЖИДАЮТ / РЕШЁННЫЕ: действий не требуют — у каждой строки причина и
         ожидаемый следующий шаг; без слова «заблокировано» -->
    <section v-if="otherRows.length" class="other-block" :data-testid="otherTestId">
      <h2>{{ otherTitle }}
        <Badge :value="otherRows.length" data-testid="other-count" v-tooltip.top="otherTip" />
      </h2>
      <AppTable :value="otherRows" data-testid="waiting-table">
        <Column header="ФИО">
          <template #body="{ data: a }">{{ person(a) }}</template>
        </Column>
        <Column header="Специализация">
          <template #body="{ data: a }">{{ a.subject?.functional_group || '—' }}</template>
        </Column>
        <Column header="Грейд">
          <template #body="{ data: a }"><span class="nowrap">{{ a.subject?.grade || '—' }}</span></template>
        </Column>
        <Column header="Команда">
          <template #body="{ data: a }">{{ a.subject?.org_unit || '—' }}</template>
        </Column>
        <Column header="Тип задания">
          <template #body="{ data: a }">
            {{ typeTitle(a) }}
            <span v-if="a.session_goal" data-testid="session-goal" class="muted small session-goal">
              цель: {{ goalLabel(a.session_goal) }}<template v-if="a.session_deadline"> · до {{ sessionDeadline(a.session_deadline) }}</template>
            </span>
          </template>
        </Column>
        <Column header="Состояние">
          <template #body="{ data: a }">
            <Tag v-if="isOpen(a)" value="неактивно" severity="secondary" data-testid="state-inactive" />
            <Tag v-else-if="isWaitingForOthers(a)" value="неактивно" severity="secondary"
                  data-testid="state-waiting" />
            <Tag v-else value="готово" severity="success" data-testid="state-done" />
            <span v-if="isOpen(a) && a.blocked_reason" class="muted small state-note"
                  data-testid="state-reason">
              ждёт: {{ a.blocked_reason }} — появится в «Требуют действия», когда коллега отправит селф-ревью
            </span>
            <span v-else-if="sessionNote(a)" class="muted small state-note" data-testid="state-session">
              {{ sessionNote(a) }}
            </span>
          </template>
        </Column>
      </AppTable>
    </section>
    <Message v-else-if="loaded && stateFilter === 'done'" severity="secondary" data-testid="empty-filter">
      Решённых заданий нет
    </Message>

    <!-- возврат на доработку из хаба: тот же диалог, что и в блоке сессии -->
    <SessionReturnDialog v-model:visible="returnVisible" :session-id="returnRow?.session_id || 0"
                         :sides="returnRow?.sides || []" :executors="returnExecutors"
                         :employee-name="returnRow?.employee.name" @done="load" />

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
import SessionReturnDialog from '../components/SessionReturnDialog.vue'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import Badge from 'primevue/badge'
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
import type { ApprovalQueueRow, AssignmentDto, ReviewQueueRow } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { useAuth } from '../stores/auth'
import { useAppConfirm } from '../composables/useAppConfirm'

const router = useRouter()
const toast = useToast()
const auth = useAuth()
const confirmDialog = useAppConfirm()
const mineRows = ref<AssignmentDto[]>([])
const subordinateIds = ref<Set<number>>(new Set())
const approvalRows = ref<ApprovalQueueRow[]>([])
const reviewRows = ref<ReviewQueueRow[]>([])
const loaded = ref(false)

const OPEN = ['pending', 'notified']
const isOpen = (a: AssignmentDto) => OPEN.includes(a.status)
/** активно — требует моих действий (с ним же считает бейдж меню бэк); ждёт
 *  условия — «Ожидают», без действий */
const isActive = (a: AssignmentDto) => isOpen(a) && !a.blocked_reason
/** задания списка: утверждение сессий живёт в очереди выше — здесь не дублируется */
const isListed = (a: AssignmentDto) => a.kind !== 'assessment-approval'
const isAdmin = computed(() => auth.me?.role === 'admin')
const hasSubordinates = computed(() => !!auth.me?.has_subordinates)

function person(a: AssignmentDto): string {
  return a.subject?.name || a.assignee?.name || '—'
}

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

function progressText(a: AssignmentDto): string {
  const ms = a.progress?.matrices || []
  if (!ms.length) return ''
  const covered = ms.reduce((s, m) => s + (m as any).covered, 0)
  const total = ms.reduce((s, m) => s + (m as any).total, 0)
  return total ? `${covered} из ${total}` : ''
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

// фильтры — варианты по текущим строкам
const stateFilter = ref<'open' | 'done'>('open')
const stateOptions = [{ label: 'Открытые', value: 'open' }, { label: 'Решённые', value: 'done' }]
const subordinatesOnly = ref(false)
const q = ref('')
const fType = ref<string | null>(null)
const fEmployee = ref<number | null>(null)
const fUnit = ref<string | null>(null)

const typeOptions = computed(() => {
  const seen = new Map<string, string>()
  for (const a of mineRows.value) seen.set(typeKey(a), typeTitle(a))
  return [...seen.entries()].map(([value, label]) => ({ label, value }))
})
const employeeOptions = computed(() => {
  const seen = new Map<number, string>()
  for (const a of mineRows.value) {
    if (a.subject?.id) seen.set(a.subject.id, a.subject.name || '')
  }
  return [...seen.entries()].map(([value, label]) => ({ label, value }))
})
const unitOptions = computed(() => {
  const units = new Set<string>()
  for (const a of mineRows.value) {
    if (a.subject?.org_unit) units.add(a.subject.org_unit)
  }
  return [...units]
})

/** задания на выполнение: утверждение сессий живёт в очереди выше — здесь не дублируется */
const taskRows = computed(() => mineRows.value.filter(isListed))
/** строки под общими фильтрами (подчинённые, поиск, тип, сотрудник, подразделение) */
const filteredRows = computed(() => {
  let rows = taskRows.value
  if (subordinatesOnly.value) rows = rows.filter((a) => a.subject?.id != null && subordinateIds.value.has(a.subject.id))
  if (q.value.trim()) {
    const needle = q.value.trim().toLowerCase()
    rows = rows.filter((a) =>
      person(a).toLowerCase().includes(needle) || typeTitle(a).toLowerCase().includes(needle))
  }
  if (fType.value) rows = rows.filter((a) => typeKey(a) === fType.value)
  if (fEmployee.value) rows = rows.filter((a) => a.subject?.id === fEmployee.value)
  if (fUnit.value) rows = rows.filter((a) => a.subject?.org_unit === fUnit.value)
  return rows
})
const activeRows = computed(() => filteredRows.value.filter(isActive))
/** «Ожидают»: ждёт условия, либо моя часть готова, а сессия ещё не закрыта */
const isWaiting = (a: AssignmentDto) => !isActive(a) && (isOpen(a) || isWaitingForOthers(a))
/** второй блок: в «Открытых» — ожидающие, в «Решённых» — полностью завершённые */
const otherRows = computed(() => filteredRows.value.filter((a) => (stateFilter.value === 'open'
  ? isWaiting(a) : !isOpen(a) && !isWaitingForOthers(a))))
const otherTitle = computed(() => (stateFilter.value === 'open' ? 'Ожидают' : 'Решённые'))
const otherTip = computed(() => (stateFilter.value === 'open'
  ? 'Действий от вас не требуют: ждут условия или других участников сессии'
  : 'Ваша часть выполнена, сессия закрыта или утверждена'))
const otherTestId = computed(() => (stateFilter.value === 'open' ? 'waiting-block' : 'done-block'))

function openAssignment(a: AssignmentDto) {
  if (a.kind === 'self-review') {
    router.push('/my-review')
  } else if (a.kind === 'peer-review') {
    openPeer(a)
  } else if (a.subject?.id) {
    // сразу к форме разметки нужного типа (deep link: ?type= выбирает вкладку,
    // ?edit=1 открывает форму) — без поиска сотрудника в списке
    const type = String(a.context?.matrix_kind || '')
    router.push({ path: `/staff/${a.subject.id}/comp`, query: { edit: '1', ...(type ? { type } : {}) } })
  }
}

// ---- утверждение из хаба ----
const GOAL_LABELS: Record<string, string> = {
  probation: 'испытательный срок', baseline: 'задать базу', regular: 'плановый',
  promotion: 'на повышение', review: 'перф-ревью',
}
function goalLabel(goal: string): string { return GOAL_LABELS[goal] || goal }

/** человеческая подпись статуса в разделе «Требует разбора» (там только закрытые с результатом) */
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
const returnRow = ref<ApprovalQueueRow | null>(null)
/** админу рядом со стороной — назначенные исполнители */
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
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Ошибка', detail: errMsg(e), life: 8000 })
  } finally {
    peerBusy.value = false
  }
}

async function load() {
  const [mine, subs, queue, review] = await Promise.all([
    assignmentsApi.mine(),
    // фильтр «по моим подчинённым»: subjects из зоны ответственности
    hasSubordinates.value
      ? staffApi.listEmployees({ scope: 'mine' }).catch(() => []) : Promise.resolve([]),
    // очередь утверждения: утверждающему — его, админу — все
    competenciesApi.approvalQueue().catch(() => []),
    // «требует разбора»: раздел показывается, только когда есть строки
    competenciesApi.reviewQueue().catch(() => []),
  ])
  mineRows.value = mine
  subordinateIds.value = new Set(subs.map((e: any) => e.id as number))
  approvalRows.value = queue
  reviewRows.value = review
  loaded.value = true
}

onMounted(load)
</script>

<style scoped>
.approval-block { margin-bottom: 18px; }
.approval-block h2, h2 { margin: 12px 0 8px; }
.review-note { margin: 0 0 8px; }
.ulink { color: #2563eb; text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.counters-note { margin: 0 0 10px; display: flex; gap: 6px; align-items: center; }
.other-block { margin-top: 20px; }
.filters { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
.filters .grow { min-width: 150px; }
.filter-toggle { display: flex; align-items: center; gap: 6px; font-size: 0.88rem;
  cursor: pointer; white-space: nowrap; }
.state-note { margin-left: 6px; }
.nowrap { white-space: nowrap; }
/* комментарий возврата — под типом задания */
.returned { color: #b45309; font-size: 0.8rem; margin-top: 2px; white-space: normal; }
/* цель и дедлайн сессии — строкой под видом задания */
.session-goal { display: block; margin-top: 2px; white-space: normal; }
.acts { display: flex; gap: 8px; flex-wrap: wrap; }
.ach { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; margin-bottom: 10px; }
.ach-text { margin: 0 0 8px; white-space: pre-wrap; }
.rate-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.w100 { width: 100%; box-sizing: border-box; }
.actions { display: flex; gap: 10px; margin-top: 10px; }
</style>
