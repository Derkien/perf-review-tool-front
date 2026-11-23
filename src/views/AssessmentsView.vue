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

    <!-- единый список моих заданий: тип задания и состояние — отдельные колонки -->
    <h2>Мои задания <Badge v-if="openCount" :value="openCount" /></h2>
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

    <AppTable :value="tableRows" data-testid="assignments-table" :row-class="rowClass">
      <Column header="ФИО">
        <template #body="{ data: a }">{{ person(a) }}</template>
      </Column>
      <Column header="Специализация">
        <template #body="{ data: a }">{{ a.subject?.functional_group || '—' }}</template>
      </Column>
      <Column header="Грейд">
        <template #body="{ data: a }">{{ a.subject?.grade || '—' }}</template>
      </Column>
      <Column header="Команда">
        <template #body="{ data: a }">{{ a.subject?.org_unit || '—' }}</template>
      </Column>
      <Column header="Тип задания">
        <template #body="{ data: a }">{{ typeTitle(a) }}</template>
      </Column>
      <!-- состояние отдельно от типа: «требует действия» / «неактивно» с причиной
           (ждёт условия, действий нет) / «готово» с положением сессии -->
      <Column header="Состояние">
        <template #body="{ data: a }">
          <Tag v-if="isActive(a)" value="требует действия" severity="warn" data-testid="state-active" />
          <Tag v-else-if="isOpen(a)" value="неактивно" severity="secondary" data-testid="state-inactive" />
          <Tag v-else-if="isWaitingForOthers(a)" value="неактивно" severity="secondary"
                data-testid="state-waiting" />
          <Tag v-else value="готово" severity="success" data-testid="state-done" />
          <span v-if="a.overdue && isOpen(a)" class="muted small state-note">просрочено</span>
          <span v-if="isActive(a) && progressText(a)" class="muted small state-note">
            {{ progressText(a) }}
          </span>
          <span v-else-if="a.blocked_reason && isOpen(a)" class="muted small state-note"
                data-testid="state-reason">ждёт: {{ a.blocked_reason }}</span>
          <span v-else-if="!isOpen(a) && sessionNote(a)" class="muted small state-note">
            {{ sessionNote(a) }}
          </span>
        </template>
      </Column>
      <Column header="Действие">
        <template #body="{ data: a }">
          <!-- активно — с действием; неактивное и готовое — без действий -->
          <Button v-if="isActive(a)" icon="pi pi-pencil" text rounded severity="primary"
                  v-tooltip="a.kind === 'peer-review' ? 'Оценить' : 'Заполнить'"
                  :aria-label="a.kind === 'peer-review' ? 'Оценить' : 'Заполнить'"
                  @click="openAssignment(a)" />
          <span v-else class="muted">—</span>
        </template>
      </Column>
    </AppTable>

    <Message v-if="loaded && stateFilter === 'open' && !taskRows.some(isActive)" severity="info"
             data-testid="empty-queue">
      Ничего не ждёт: всё заполнено или переоценка ещё не запускалась
    </Message>
    <Message v-else-if="loaded && !tableRows.length" severity="secondary" data-testid="empty-filter">
      По выбранным фильтрам заданий нет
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
import type { ApprovalQueueRow, AssignmentDto } from '../api/endpoints'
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
const loaded = ref(false)

const OPEN = ['pending', 'notified']
const isOpen = (a: AssignmentDto) => OPEN.includes(a.status)
/** активно — требует моих действий; ждёт условия — неактивно, без действий */
const isActive = (a: AssignmentDto) => isOpen(a) && !a.blocked_reason
const openCount = computed(() => mineRows.value.filter((a) => isListed(a) && isActive(a)).length)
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
 *  задание остаётся в «Открытых» неактивной строкой (действий нет) */
const isWaitingForOthers = (a: AssignmentDto) =>
  !isOpen(a) && (a.session_status === 'open' || a.session_status === 'pending_approval')

/** «моя часть готова, сессия ещё в работе» — промежуточное состояние на виду */
function sessionNote(a: AssignmentDto): string {
  const labels: Record<string, string> = {
    open: 'моя часть готова · сессия в работе',
    pending_approval: 'моя часть готова · сессия на утверждении',
    approved: 'сессия утверждена', completed: 'сессия завершена', expired: 'сессия истекла',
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
const tableRows = computed(() => {
  // «Открытые»: ожидающие действия и неактивные, чья сессия ещё не закрыта;
  // полностью завершённые — в «Решённых»
  let rows = taskRows.value.filter((a) => (stateFilter.value === 'done'
    ? !isOpen(a) : isOpen(a) || isWaitingForOthers(a)))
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
const rowClass = (a: AssignmentDto) => (isActive(a) ? '' : 'row-inactive')

function openAssignment(a: AssignmentDto) {
  if (a.kind === 'self-review') {
    router.push('/my-review')
  } else if (a.kind === 'peer-review') {
    openPeer(a)
  } else {
    // competency-self/manager — карточка сотрудника (блок сессии)
    router.push(a.subject?.id ? `/staff/${a.subject.id}/comp` : '/assessments')
  }
}

// ---- утверждение из хаба ----
const GOAL_LABELS: Record<string, string> = {
  probation: 'испытательный срок', baseline: 'задать базу', regular: 'плановый',
  promotion: 'на повышение', review: 'перф-ревью',
}
function goalLabel(goal: string): string { return GOAL_LABELS[goal] || goal }

async function approveFromHub(r: ApprovalQueueRow) {
  const ok = await confirmDialog.ask({
    header: 'Утвердить сессию',
    message: `Кого: ${r.employee.name}\nСессия #${r.session_id} · цель «${goalLabel(r.goal)}»\n\n`
      + 'Результат всех участников вступает в силу; правки — только администратору.',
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
  const [mine, subs, queue] = await Promise.all([
    assignmentsApi.mine(),
    // фильтр «по моим подчинённым»: subjects из зоны ответственности
    hasSubordinates.value
      ? staffApi.listEmployees({ scope: 'mine' }).catch(() => []) : Promise.resolve([]),
    // очередь утверждения: утверждающему — его, админу — все
    competenciesApi.approvalQueue().catch(() => []),
  ])
  mineRows.value = mine
  subordinateIds.value = new Set(subs.map((e: any) => e.id as number))
  approvalRows.value = queue
  loaded.value = true
}

onMounted(load)
</script>

<style scoped>
.approval-block { margin-bottom: 18px; }
.approval-block h2, h2 { margin: 12px 0 8px; }
.filters { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
.filters .grow { min-width: 150px; }
.filter-toggle { display: flex; align-items: center; gap: 6px; font-size: 0.88rem;
  cursor: pointer; white-space: nowrap; }
.state-note { margin-left: 6px; }
.acts { display: flex; gap: 8px; flex-wrap: wrap; }
.ach { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; margin-bottom: 10px; }
.ach-text { margin: 0 0 8px; white-space: pre-wrap; }
.rate-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.w100 { width: 100%; box-sizing: border-box; }
.actions { display: flex; gap: 10px; margin-top: 10px; }
/* неактивные и готовые задания — приглушены, действий нет */
:deep(.row-inactive) { color: #94a3b8; }
</style>
