<template>
  <div class="page">
    <h1>Внецикловые номинации на повышение</h1>
    <div class="head">
      <Button v-if="canNominate" label="+ Номинация" @click="dialog = true" />
      <Button icon="pi pi-file-excel" text rounded severity="secondary" aria-label="Экспорт XLSX"
            v-tooltip.top="'Выгрузить номинации в Excel'" @click="exportXlsx" />
      <span class="muted">Список к подаче до 4 сентября</span>
    </div>
    <AppTable :value="filtered" size="small" stripedRows table-testid="nominations"
              data-testid="nominations-table" attention="queue"
              :empty-text="emptyText">
      <!-- статус — быстрый фильтр плашками; число считает клиент по загруженным строкам -->
      <template #quick>
        <FilterChips v-model="statusFilter" testid="nomination-fchip"
                     aria-label="Быстрые фильтры номинаций" :options="statusChips" />
      </template>
      <Column field="employee" header="Сотрудник" sortable />
      <Column field="grade" header="Грейд" sortable />
      <Column field="salary" header="Оклад" sortable>
        <template #body="{ data: n }">{{ (n.salary || 0).toLocaleString('ru') }}</template>
      </Column>
      <!-- составная — без сортировки -->
      <Column header="Предложение">
        <template #body="{ data: n }">
          {{ n.proposed_pct ? n.proposed_pct + '%' : (n.proposed_salary || 0).toLocaleString('ru') + ' ₽' }}
          <Tag v-if="n.target_grade" :value="n.target_grade" severity="info" style="margin-left:6px" />
        </template>
      </Column>
      <!-- свободный текст — без сортировки (02-TABLES) -->
      <Column field="rationale" header="Обоснование" style="max-width: 320px">
        <template #body="{ data: n }"><span class="small">{{ n.rationale }}</span></template>
      </Column>
      <Column field="nominator" header="Номинатор" sortable />
      <Column sortable sort-field="warnings_count">
        <template #header>
          <span v-tooltip.top="'Предупреждения проверки номинации'">Риск</span>
        </template>
        <template #body="{ data: n }">
          <i v-for="(w, i) in n.warnings" :key="i" class="pi pi-exclamation-triangle"
             style="color:var(--t-warn-bright); margin-right:4px" v-tooltip.top="w as string" />
        </template>
      </Column>
      <Column field="status" header="Статус" sortable sort-field="status">
        <template #body="{ data: n }">
          <Tag :value="statusLabel(n)" :severity="sev(n.status)" />
        </template>
      </Column>
      <Column v-if="canDecide" header="Действия" style="width: 124px">
        <template #body="{ data: n }">
          <Button v-if="n.status !== 'approved'" icon="pi pi-check" text rounded size="small"
                  severity="success" aria-label="Одобрить"
                  v-tooltip.top="'Одобрить номинацию'"
                  :data-testid="`nomination-approve-${n.id}`" @click="decide(n, 'approved')" />
          <Button v-if="n.status !== 'rejected'" icon="pi pi-times" text rounded size="small"
                  severity="danger" aria-label="Отклонить"
                  v-tooltip.top="'Отклонить номинацию'"
                  :data-testid="`nomination-reject-${n.id}`" @click="decide(n, 'rejected')" />
          <!-- «Отложена» остаётся достижимой: прежде её ставил скрытый цикл по тегу статуса -->
          <Button v-if="n.status !== 'deferred'" icon="pi pi-clock" text rounded size="small"
                  severity="warn" aria-label="Отложить"
                  v-tooltip.top="'Отложить решение по номинации'"
                  :data-testid="`nomination-defer-${n.id}`" @click="decide(n, 'deferred')" />
        </template>
      </Column>
    </AppTable>

    <Dialog v-model:visible="dialog" modal header="Новая номинация">
      <div class="form">
        <Select v-model="form.employee_id" :options="employees" option-label="full_name"
                  option-value="id" filter placeholder="Сотрудник" />
        <InputText v-model.number="form.proposed_pct" placeholder="Предлагаемый % повышения" />
        <InputText v-model.number="form.proposed_salary" placeholder="Или целевая ЗП (₽)" />
        <Select v-model="form.target_grade" :options="grades" placeholder="Целевой грейд (опционально)" showClear filter />
        <Textarea v-model="form.rationale" rows="4" placeholder="Обоснование: за что конкретно" class="w100" />
        <Button label="Подать" :loading="busy" @click="submit" />
      </div>
    </Dialog>

    <!-- отклонение/отложение — с причиной (Ф6): пресет из справочника обязателен;
         одобрение — не прерывание, уходит без окна -->
    <ReasonDialog v-model:visible="decideVisible" :header="decideLabel"
                  dict-code="nomination-decision-reason" :confirm-label="decideLabel"
                  test-id="nomination-reason-dialog" :busy="busyDecide"
                  @confirm="confirmDecide">
      <p class="muted small" style="margin:0">
        {{ decideTarget?.employee }}: кандидат не пройдёт в решения этого цикла,
        номинанту уйдёт уведомление с причиной.
      </p>
    </ReasonDialog>
  </div>
</template>

<script setup lang="ts">
import AppTable from '../components/AppTable.vue'
import FilterChips from '../components/FilterChips.vue'
import ReasonDialog from '../components/ReasonDialog.vue'
import { computed, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import Select from 'primevue/select'
import InputText from 'primevue/inputtext'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import { decisionsApi, reviewsApi, staffApi, type Nomination } from '../api/endpoints'
import { useAuth } from '../stores/auth'
import { useToast } from 'primevue/usetoast'

const auth = useAuth()
const toast = useToast()
const nominations = ref<Nomination[]>([])
const employees = ref<any[]>([])
const dialog = ref(false)
const busy = ref(false)
const form = ref<any>({ employee_id: null, proposed_pct: null, proposed_salary: null, target_grade: null, rationale: '' })
const grades = ref<string[]>([])
const statusLabels: Record<string, string> = {
  submitted: 'подана', approved: 'одобрена', rejected: 'отклонена', deferred: 'отложена',
}
const canNominate = computed(() => auth.can('ROLE_C_NOMINATION'))
const canDecide = computed(() => auth.can('ROLE_U_NOMINATION'))

function statusLabel(n: any): string {
  return statusLabels[String(n?.status)] || String(n?.status ?? '')
}

function sev(s: string) {
  return { approved: 'success', rejected: 'danger', deferred: 'warn', submitted: 'info' }[s] || 'info'
}

// --- фильтры таблицы: статус — плашками с числом по загруженным строкам.
// Т12: по умолчанию нажата «Подана» — открытые состояния; решения (одобрена,
// отклонена, отложена) — по своим плашкам. Порядок строк — сервер (поданные первыми) ---
const statusFilter = ref<string[]>(['submitted'])
const statusChips = computed(() =>
  Object.entries(statusLabels).map(([value, label]) => ({
    value, label, count: nominations.value.filter((n) => n.status === value).length,
  })))
const filtered = computed(() =>
  !statusFilter.value.length
    ? nominations.value
    : nominations.value.filter((n) => statusFilter.value.includes(n.status)))
/** пустое состояние (К5) — про нажатые плашки и где взять новую */
const emptyText = computed(() => canNominate.value
  ? 'Поданных номинаций нет — подайте новой кнопкой «+ Номинация»'
  : 'Поданных номинаций нет')

onMounted(async () => {
  grades.value = (await reviewsApi.publicSettings()).grades || []
  nominations.value = await decisionsApi.listNominations()
  if (auth.can('ROLE_R_STAFF')) employees.value = await staffApi.listEmployees()
})

async function submit() {
  busy.value = true
  try {
    await decisionsApi.createNomination(form.value)
    dialog.value = false
    nominations.value = await decisionsApi.listNominations()
    toast.add({ severity: 'success', summary: 'Номинация подана', life: 4000 })
    // raise уже показал ошибку — вторым каналом не дублируем (К14)
  } catch { /* отказ API тостит глобальный канал */ } finally { busy.value = false }
}

// решение по номинации — из колонки «Действия»; отклонение/отложение — через
// окно причины (Ф6), одобрение — сразу
const decideVisible = ref(false)
const busyDecide = ref(false)
const decideStatus = ref<'rejected' | 'deferred'>('rejected')
const decideTarget = ref<Nomination | null>(null)
const DECIDE_LABELS = { rejected: 'Отклонить номинацию', deferred: 'Отложить решение' } as const
const decideLabel = computed(() => DECIDE_LABELS[decideStatus.value])

function decide(n: Nomination, status: 'approved' | 'rejected' | 'deferred') {
  if (status === 'approved') void confirmApprove(n)
  else { decideTarget.value = n; decideStatus.value = status; decideVisible.value = true }
}

async function confirmApprove(n: Nomination) {
  busyDecide.value = true
  try {
    await decisionsApi.patchNomination(n.id, { status: 'approved', reason: '', comment: '' })
    nominations.value = await decisionsApi.listNominations()
    toast.add({ severity: 'success', summary: 'Номинация одобрена', life: 4000 })
  } catch { /* отказ API тостит глобальный канал */ } finally { busyDecide.value = false }
}

async function confirmDecide({ reason, comment }: { reason: string; comment: string }) {
  if (!decideTarget.value) return
  busyDecide.value = true
  try {
    await decisionsApi.patchNomination(decideTarget.value.id,
                                       { status: decideStatus.value, reason, comment })
    decideVisible.value = false
    nominations.value = await decisionsApi.listNominations()
    toast.add({ severity: 'success', summary: `Готово: ${decideLabel.value}`, life: 4000 })
    // raise уже показал ошибку — вторым каналом не дублируем (К14)
  } catch { /* отказ API тостит глобальный канал */ } finally { busyDecide.value = false }
}

async function exportXlsx() {
  const blob = await decisionsApi.exportNominations()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = 'nominations.xlsx'; a.click()
  URL.revokeObjectURL(url)
}
</script>

<style scoped>
.head { display: flex; gap: 10px; align-items: center; margin-bottom: 12px; flex-wrap: wrap; }
.form { display: flex; flex-direction: column; gap: 10px; min-width: 340px; }
.w100 { width: 100%; box-sizing: border-box; }
.small { font-size: 0.82rem; }
</style>
