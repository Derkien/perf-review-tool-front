<template>
  <div class="page">
    <h1>Оценки</h1>
    <AssignmentGuide />

    <Tabs value="mine">
      <TabList>
        <Tab value="mine">Мои задания <Badge v-if="openCount" :value="openCount" /></Tab>
        <Tab v-if="subRows.length" value="subordinates">Анкеты подчинённых</Tab>
      </TabList>
      <TabPanels>
        <TabPanel value="mine">
          <!-- фильтры: дефолт — требующее действий; история/сотрудник/подразделение/поиск -->
          <div class="filters">
            <ToggleSwitch v-model="showHistory" input-id="hist" />
            <label for="hist" class="muted">история выполненных</label>
            <InputText v-model="q" placeholder="Поиск: ФИО, тип задания" size="small" />
            <Select v-model="fEmployee" :options="employeeOptions" option-label="label"
                    option-value="value" placeholder="Сотрудник" show-clear size="small"
                    class="grow" />
            <Select v-model="fUnit" :options="unitOptions" placeholder="Подразделение"
                    show-clear size="small" class="grow" />
          </div>

          <AppTable :value="tableRows" data-testid="assignments-table">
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
              <template #body="{ data: a }">
                {{ typeTitle(a) }}
                <Tag v-if="a.blocked_reason" value="заблокировано" severity="warn"
                     class="tag-gap" v-tooltip="`Причина: ${a.blocked_reason}`" />
                <Tag v-else-if="a.overdue" value="просрочено" severity="danger" class="tag-gap" />
                <span v-if="progressText(a)" class="muted small"> · {{ progressText(a) }}</span>
              </template>
            </Column>
            <Column header="Действие">
              <template #body="{ data: a }">
                <template v-if="isOpen(a)">
                  <Button v-if="a.blocked_reason" icon="pi pi-lock" text rounded
                          severity="secondary" disabled
                          v-tooltip="a.blocked_reason" aria-label="Заблокировано" />
                  <Button v-else icon="pi pi-pencil" text rounded severity="primary"
                          v-tooltip="a.kind === 'peer-review' ? 'Оценить' : 'Заполнить'"
                          :aria-label="a.kind === 'peer-review' ? 'Оценить' : 'Заполнить'"
                          @click="openAssignment(a)" />
                </template>
                <span v-else class="muted small">
                  {{ a.status === 'done' ? 'выполнено' : a.status }}
                </span>
              </template>
            </Column>
          </AppTable>

          <Message v-if="loaded && !showHistory && !openCount" severity="info"
                   data-testid="empty-queue">
            Ничего не ждёт: всё заполнено или переоценка ещё не запускалась
          </Message>
        </TabPanel>

        <TabPanel v-if="subRows.length" value="subordinates">
          <AppTable :value="subTableRows" data-testid="subordinates-table">
            <Column header="ФИО">
              <template #body="{ data: a }">{{ a.subject?.name || a.assignee?.name }}</template>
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
              <template #body="{ data: a }">
                {{ typeTitle(a) }}
                <Tag v-if="a.overdue" value="просрочено" severity="danger" class="tag-gap" />
              </template>
            </Column>
            <Column header="Действие">
              <template #body="{ data: a }">
                <Button v-if="a.subject?.id" icon="pi pi-arrow-up-left" text rounded
                        v-tooltip="'К анкете сотрудника'" aria-label="К анкете сотрудника"
                        @click="goEmployee(a.subject?.id)" />
              </template>
            </Column>
          </AppTable>
        </TabPanel>
      </TabPanels>
    </Tabs>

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
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import Badge from 'primevue/badge'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import Tab from 'primevue/tab'
import TabList from 'primevue/tablist'
import TabPanel from 'primevue/tabpanel'
import TabPanels from 'primevue/tabpanels'
import Tabs from 'primevue/tabs'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import ToggleSwitch from 'primevue/toggleswitch'
import { useToast } from 'primevue/usetoast'
import AssignmentGuide from '../components/AssignmentGuide.vue'
import { assignmentsApi, type AssignmentDto } from '../api/endpoints'
import { reviewsApi } from '../api/endpoints'
import { errMsg } from '../api/errors'

const router = useRouter()
const toast = useToast()
const mineRows = ref<AssignmentDto[]>([])
const subRows = ref<AssignmentDto[]>([])
const showHistory = ref(false)
const q = ref('')
const fEmployee = ref<number | null>(null)
const fUnit = ref<string | null>(null)
const loaded = ref(false)

const OPEN = ['pending', 'notified']
const isOpen = (a: AssignmentDto) => OPEN.includes(a.status)
const openCount = computed(() => mineRows.value.filter(isOpen).length)

function person(a: AssignmentDto): string {
  return a.subject?.name || a.assignee?.name || '—'
}

function typeTitle(a: AssignmentDto): string {
  if (a.kind === 'competency-manager' && a.context?.matrix_kind) {
    return `${a.kind_title} · ${a.context.matrix_kind}`
  }
  if (a.kind === 'peer-review') {
    const role = String(a.context?.assessor_role || '')
    return roleLabel(role) ? `Оценка коллеги · ${roleLabel(role)}` : 'Оценка коллеги'
  }
  return a.kind_title
}

function roleLabel(role: string): string {
  return ({ 'line-manager': 'как лин. рукль', 'functional-manager': 'как функц. рукль', peer: 'как пир' } as Record<string, string>)[role] || ''
}

function progressText(a: AssignmentDto): string {
  if (a.status === 'done') return ''
  const ms = a.progress?.matrices || []
  if (!ms.length) return ''
  const covered = ms.reduce((s, m) => s + (m as any).covered, 0)
  const total = ms.reduce((s, m) => s + (m as any).total, 0)
  return total ? `${covered}/${total}` : ''
}

// варианты фильтров — по текущим строкам (мои + история)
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

const tableRows = computed(() => {
  let rows = mineRows.value.filter((a) => (showHistory.value ? true : isOpen(a)))
  if (q.value.trim()) {
    const needle = q.value.trim().toLowerCase()
    rows = rows.filter((a) =>
      person(a).toLowerCase().includes(needle)
      || typeTitle(a).toLowerCase().includes(needle))
  }
  if (fEmployee.value) rows = rows.filter((a) => a.subject?.id === fEmployee.value)
  if (fUnit.value) rows = rows.filter((a) => a.subject?.org_unit === fUnit.value)
  return rows
})
const subTableRows = computed(() => subRows.value.filter(isOpen))

function goEmployee(id?: number | null) {
  if (id) router.push(`/staff/${id}`)
}

function openAssignment(a: AssignmentDto) {
  if (a.kind === 'self-review') {
    router.push('/my-review')
  } else if (a.kind === 'peer-review') {
    openPeer(a)
  } else {
    // competency-self/manager и утверждение сессии — карточка сотрудника
    goEmployee(a.subject?.id)
  }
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
  const [mine, subs] = await Promise.all([
    assignmentsApi.mine(),
    assignmentsApi.subordinates().catch(() => []),
  ])
  mineRows.value = mine
  subRows.value = subs
  loaded.value = true
}

onMounted(load)
</script>

<style scoped>
.filters { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
.filters .grow { min-width: 160px; }
.tag-gap { margin-left: 6px; }
.ach { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; margin-bottom: 10px; }
.ach-text { margin: 0 0 8px; white-space: pre-wrap; }
.rate-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.w100 { width: 100%; box-sizing: border-box; }
.actions { display: flex; gap: 10px; margin-top: 10px; }
</style>
