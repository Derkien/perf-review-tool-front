<template>
  <!-- Решения ручного привода внешних кадровых событий (change external-hr-events):
       очередь раздела «Решения по событиям» и решения карточки пакета. «Применить» /
       «Пропустить» — значками, только у ждущих и только с подтверждением модалкой;
       результат — тем же запросом с id решения, состав перечитывает вызвавший -->
  <!-- фильтры в блоке таблицы (Т2): Место и Статус — выбором, Сотрудник — поиск;
       «Что сделать» и «Пакет» — составные, без фильтра -->
  <!-- рабочий список (Т12): раздел «Решения по событиям» передаёт только ждущие решения
       (открытое состояние закреплено самим разделом, плашки не нужны), сервер отдаёт их
       по возрастанию номера — самое раннее сверху -->
  <AppTable :value="filteredDecisions" size="small" row-key="id" :table-testid="testid"
            attention="queue" :empty-text="emptyText">
    <template #filters>
      <Select v-if="placeOptions.length" v-model="fPlace" :options="placeOptions" show-clear
              placeholder="Место" size="small" class="f-field" data-testid="hr-decisions-place-filter" />
      <Select v-model="fStatus" :options="STATUS_OPTIONS" option-label="label" option-value="value"
              placeholder="Статус" size="small" show-clear class="f-field"
              data-testid="hr-decisions-status-filter" />
      <span class="f-search">
        <i class="pi pi-search" />
        <InputText v-model="fWho" placeholder="Поиск по сотруднику" size="small" class="w100"
                   data-testid="hr-decisions-q" />
      </span>
    </template>
    <Column field="place_title" header="Место" sortable style="min-width: 190px" />
    <Column field="employee_name" header="Сотрудник" sortable style="min-width: 170px">
      <template #body="{ data: d }">
        <router-link :to="`/staff/${d.employee_id}`" class="ulink">{{ d.employee_name }}</router-link>
      </template>
    </Column>
    <Column field="summary" header="Что сделать" style="min-width: 340px" />
    <Column v-if="showBatch" field="import_batch_id" header="Пакет" style="width: 120px">
      <template #body="{ data: d }">
        <!-- пакет — страницей своего направления (/imports/<тип>/<id>) -->
        <router-link v-if="d.import_batch_id && d.batch_type" class="ulink"
                     :to="`/imports/${d.batch_type}/${d.import_batch_id}`"
                     data-testid="hr-decision-batch">#{{ d.import_batch_id }}</router-link>
        <span v-else-if="d.import_batch_id" class="muted">#{{ d.import_batch_id }}</span>
        <span v-else class="muted">вне пакета</span>
      </template>
    </Column>
    <Column field="status" header="Статус" sortable style="width: 210px">
      <template #body="{ data: d }">
        <Tag :value="STATUS_LABELS[d.status]" :severity="d.status === 'pending' ? 'warn'
          : d.status === 'applied' ? 'success' : 'secondary'"
             :data-testid="`hr-decision-status-${d.id}`" />
        <div v-if="d.decided_by" class="muted small">{{ d.decided_by }} · {{ when(d.decided_at) }}</div>
      </template>
    </Column>
    <!-- действия — только у ждущих; закреплены справа -->
    <Column header="Действия" style="width: 96px" frozen align-frozen="right">
      <template #body="{ data: d }">
        <div v-if="d.status === 'pending'" class="row-actions">
          <Button icon="pi pi-check" text rounded size="small" severity="success"
                  aria-label="Применить" v-tooltip.top="'Применить'"
                  :data-testid="`hr-decision-apply-${d.id}`" @click="decide(d, 'apply')" />
          <Button icon="pi pi-forward" text rounded size="small" severity="secondary"
                  aria-label="Пропустить" v-tooltip.top="'Пропустить'"
                  :data-testid="`hr-decision-skip-${d.id}`" @click="decide(d, 'skip')" />
        </div>
      </template>
    </Column>
  </AppTable>

  <!-- пропустить решение — с причиной (Ф6): пресет обязателен, причина — в
       журнале перехода решения; ничего не меняется, в аудите — кто и почему -->
  <ReasonDialog v-model:visible="skipVisible" header="Пропустить решение"
                dict-code="hr-decision-skip-reason" confirm-label="Пропустить"
                test-id="hr-decision-skip-reason-dialog" :busy="busy"
                @confirm="confirmSkip">
    <p class="muted small" style="margin:0">
      {{ skipTarget?.place_title }} — {{ skipTarget?.summary }}. Ничего не изменится,
      решение закроется; в аудите останется, кто пропустил и почему.
    </p>
  </ReasonDialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import AppTable from './AppTable.vue'
import ReasonDialog from './ReasonDialog.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { useToast } from 'primevue/usetoast'
import { hrEventsApi, type HrDecision } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'

const props = withDefaults(defineProps<{
  decisions: HrDecision[]
  /** колонка пакета — в общей очереди; в карточке пакета все решения его */
  showBatch?: boolean
  emptyText?: string
  testid?: string
}>(), { showBatch: true, emptyText: 'Решений нет', testid: 'hr-decisions' })

const emit = defineEmits<{ (e: 'changed'): void }>()

const confirmDialog = useAppConfirm()
const toast = useToast()
/** действие в полёте: повторный клик по той же строке не уходит вторым запросом */
const busy = ref(false)

// --- фильтры (Т2, клиентские): место и статус — выбором, сотрудник — поиск по ФИО ---
const fPlace = ref<string | null>(null)
const fStatus = ref<string | null>(null)
const fWho = ref('')
const STATUS_LABELS: Record<string, string> = { pending: 'ждёт', applied: 'применено', skipped: 'пропущено' }
const STATUS_OPTIONS = Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))
const placeOptions = computed(() =>
  [...new Set(props.decisions.map((d) => d.place_title))].sort((a, b) => a.localeCompare(b, 'ru')))
const filteredDecisions = computed(() => {
  const s = fWho.value.trim().toLowerCase()
  return props.decisions.filter((d) =>
    (!fPlace.value || d.place_title === fPlace.value)
    && (!fStatus.value || d.status === fStatus.value)
    && (!s || d.employee_name.toLowerCase().includes(s)))
})

/** «дд.ММ.гггг ЧЧ:мм» — локальное время */
function when(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** пропустить — с причиной (Ф6): окно вместо confirm; применить — как было */
const skipVisible = ref(false)
const skipTarget = ref<HrDecision | null>(null)

async function decide(d: HrDecision, action: 'apply' | 'skip') {
  if (action === 'skip') { skipTarget.value = d; skipVisible.value = true; return }
  if (busy.value) return
  busy.value = true
  try {
    const ok = await confirmDialog.ask({
      header: 'Применить решение?',
      message: `${d.place_title} — ${d.summary}.\n\nПоследствие исполнится так же, `
        + 'как его исполнил бы кадровый пакет; изменения попадут в журнал и аудит.',
      okLabel: 'Применить',
    })
    // ОК без инпута возвращает пустую строку, отмена — null (контракт useAppConfirm)
    if (ok === null) return
    await hrEventsApi.decide(d.id, action)
    toast.add({ severity: 'success', life: 5000,
      summary: 'Решение применено',
      detail: `${d.place_title}: ${d.employee_name}` })
    emit('changed')
  } catch { /* raise уже показал ошибку — вторым каналом не дублируем */ } finally { busy.value = false }
}

async function confirmSkip({ reason, comment }: { reason: string; comment: string }) {
  const d = skipTarget.value
  if (!d || busy.value) return
  busy.value = true
  try {
    await hrEventsApi.decide(d.id, 'skip', reason, comment)
    skipVisible.value = false
    toast.add({ severity: 'success', life: 5000,
      summary: 'Решение пропущено',
      detail: `${d.place_title}: ${d.employee_name}` })
    emit('changed')
  } catch { /* raise уже показал ошибку — вторым каналом не дублируем */ } finally { busy.value = false }
}
</script>

<style scoped>
.row-actions { display: flex; gap: 6px; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.78rem; }
</style>
