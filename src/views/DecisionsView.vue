<template>
  <div class="page">
    <h1>Решения и бюджет</h1>
    <div class="head">
      <Button icon="pi pi-file-excel" text rounded severity="secondary" aria-label="Экспорт XLSX"
            v-tooltip.top="'Выгрузить решения цикла в Excel'" :disabled="!cycleId" @click="exportXlsx" />
      <Button label="Создать решение по…" text :disabled="!cycleId" @click="createDialog = true" />
    </div>
    <Card v-if="budget" style="margin: 12px 0">
      <template #title>Бюджет ФОТ</template>
      <template #content>
        <div class="budget">
          <div>ФОТ: <b>{{ fmt(budget.total_fot) }}</b> ₽/мес</div>
          <div>Планируемый прирост: <b :style="{ color: budget.within_budget ? 'var(--t-success)' : 'var(--t-danger)' }">
            +{{ fmt(budget.planned_increase) }}</b> ₽/мес</div>
          <div>Лимит: <b>{{ fmt(budget.limit) }}</b> ₽/мес</div>
          <ProgressBar :value="budgetPct" :class="{ over: !budget.within_budget }" />
          <span class="muted">{{ budget.within_budget ? 'в бюджете' : 'ПРЕВЫШЕНИЕ' }}
            (запас {{ fmt(budget.headroom ?? 0) }})</span>
        </div>
      </template>
    </Card>
    <AppTable :value="decisions" size="small" scrollable edit-mode="cell" stripedRows
              table-testid="decisions" data-testid="decisions-table">
      <!-- селектор цикла — фильтр этой таблицы; перечитка — watcher по cycleId -->
      <template #filters>
        <Select v-model="cycleId" :options="cycles" option-label="name" option-value="id"
                placeholder="Цикл" size="small" class="f-field"
                data-testid="decisions-cycle-filter" />
      </template>
      <Column field="employee" header="Сотрудник" sortable />
      <Column field="grade" header="Грейд" sortable />
      <Column field="salary" header="Оклад" sortable>
        <template #body="{ data: d }">{{ fmt(d.salary) }}</template>
      </Column>
      <Column field="final_rating" header="Оценка" sortable>
        <template #editor="{ data: d }">
          <InputText v-model="d.final_rating" @change="patch(d)" />
        </template>
        <template #body="{ data: d }">
          <b :style="{ color: letterColor(d.final_rating) }">{{ d.final_rating }}</b>
        </template>
      </Column>
      <Column field="decision" header="Решение" sortable>
        <template #editor="{ data: d }">
          <Select v-model="d.decision" :options="decisionKinds" @change="patch(d)" />
        </template>
        <template #body="{ data: d }">{{ decisionLabels[d.decision] || d.decision }}</template>
      </Column>
      <Column field="target_grade" header="Целевой грейд" sortable>
        <template #editor="{ data: d }">
          <Select v-model="d.target_grade" :options="grades" @change="patch(d)" />
        </template>
      </Column>
      <Column field="target_salary" header="Целевая ЗП" sortable>
        <template #editor="{ data: d }">
          <InputText v-model.number="d.target_salary" @change="patch(d)" />
        </template>
        <template #body="{ data: d }">{{ d.target_salary ? fmt(d.target_salary) : '' }}</template>
      </Column>
      <Column field="raise_pct" header="Рейз %" sortable>
        <template #editor="{ data: d }">
          <InputText v-model.number="d.raise_pct" @change="patch(d)" />
        </template>
      </Column>
      <Column sortable sort-field="warnings_count">
        <template #header>
          <span v-tooltip.top="'Предупреждения проверки решения'">Риск</span>
        </template>
        <template #body="{ data: d }">
          <i v-for="(w, i) in d.warnings" :key="i" class="pi pi-exclamation-triangle"
             style="color:var(--t-warn-bright); margin-right:4px" v-tooltip.top="w" />
        </template>
      </Column>
    </AppTable>

    <Dialog v-model:visible="createDialog" modal header="Новое решение">
      <div class="create-form">
        <Select v-model="newDecision.employee_id" :options="employees" option-label="full_name"
                  option-value="id" filter placeholder="Сотрудник" />
        <Select v-model="newDecision.decision" :options="decisionKinds" placeholder="Решение" />
        <InputText v-model.number="newDecision.raise_pct" placeholder="Рейз %" />
        <InputText v-model.number="newDecision.target_salary" placeholder="Целевая ЗП" />
        <Button label="Создать (оценка подтянется из калибровки)" :loading="busy" @click="create" />
      </div>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import AppTable from '../components/AppTable.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import Select from 'primevue/select'
import InputText from 'primevue/inputtext'
import ProgressBar from 'primevue/progressbar'
import { decisionsApi, reviewsApi, staffApi } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { useToast } from 'primevue/usetoast'
import { letterColor } from '../domain/gradeColors'

const toast = useToast()
const route = useRoute()
const router = useRouter()
const cycles = ref<any[]>([])
const cycleId = ref<number | null>(null)
const decisions = ref<any[]>([])
const budget = ref<any>(null)
const employees = ref<any[]>([])
const createDialog = ref(false)
const busy = ref(false)
const newDecision = ref<any>({ employee_id: null, decision: 'raise-now', raise_pct: null, target_salary: null })
const decisionKinds = ['keep', 'next-cycle', 'grade-nomination', 'raise-now', 'raise-later']
const grades = ref<string[]>([])
const decisionLabels: Record<string, string> = {
  keep: 'оставить', 'next-cycle': 'следующий цикл', 'grade-nomination': 'номинация на грейд',
  'raise-now': 'дать сейчас', 'raise-later': 'дать потом',
}

const budgetPct = computed(() =>
  budget.value?.limit ? Math.min(150, Math.round((budget.value.planned_increase / budget.value.limit) * 100)) : 0)

function fmt(v: number) { return (v || 0).toLocaleString('ru-RU') }

onMounted(async () => {
  grades.value = (await reviewsApi.publicSettings()).grades || []
  cycles.value = await reviewsApi.cycles()
  // цикл из адреса — ссылка-число гайда стадии (?cycle_id=N, Т5); иначе — активный
  const wanted = Number(route.query.cycle_id)
  cycleId.value = cycles.value.find((c: any) => c.id === wanted)?.id
    || cycles.value.find((c: any) => !['closed', 'imported'].includes(c.stage))?.id || null
  employees.value = await staffApi.listEmployees()
})
watch(cycleId, load)
// выбранный цикл живёт в адресе (Т5); адрес → поле — при приходе по другой ссылке
// того же раздела (query меняется без ремонтирования)
watch(cycleId, (id) => {
  void router.replace({ query: { ...route.query, cycle_id: id ? String(id) : undefined } })
})
watch(() => route.query.cycle_id, (raw) => {
  const wanted = Number(raw)
  const hit = cycles.value.find((c: any) => c.id === wanted)?.id
  if (hit && hit !== cycleId.value) cycleId.value = hit
})
async function load() {
  if (!cycleId.value) return
  // warnings_count — поле для сортировки колонки «Риск» (число находок)
  decisions.value = (await decisionsApi.list(cycleId.value))
    .map((d: any) => ({ ...d, warnings_count: d.warnings?.length || 0 }))
  budget.value = await decisionsApi.budget(cycleId.value)
}

async function patch(d: any) {
  try {
    const r = await decisionsApi.patch(d.id, {
      final_rating: d.final_rating, decision: d.decision, target_grade: d.target_grade,
      target_salary: d.target_salary, raise_pct: d.raise_pct,
    })
    d.warnings = r.warnings || d.warnings
    await load()
  } catch (e) { toast.add({  severity: 'error', summary: 'Ошибка', detail: errMsg(e), life: 8000 }) }
}

async function create() {
  busy.value = true
  try {
    await decisionsApi.create(cycleId.value!, newDecision.value)
    createDialog.value = false
    await load()
  } catch (e) { toast.add({  severity: 'error', summary: 'Ошибка', detail: errMsg(e), life: 8000 }) }
  finally { busy.value = false }
}

async function exportXlsx() {
  if (!cycleId.value) return
  const blob = await decisionsApi.exportDecisions(cycleId.value)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = `decisions-${cycleId.value}.xlsx`; a.click()
  URL.revokeObjectURL(url)
}
</script>

<style scoped>
.head { display: flex; gap: 10px; flex-wrap: wrap; }
.budget { display: flex; flex-wrap: wrap; gap: 16px; align-items: center; }
.budget .over :deep(.p-progressbar-value) { background: var(--t-danger-solid); }
.create-form { display: flex; flex-direction: column; gap: 10px; min-width: 320px; }
</style>
