<template>
  <!-- Задания сессии — администратору (change assessment-launch-linkage): связь
       «запуск → сессии → задания» читается и по конкретной сессии — кто какое
       задание получил и в каком оно состоянии. Данные — из строки реестра.
       Каждая строка ведёт дальше: этап — в реестр заданий на это задание,
       исполнитель — в карточку сотрудника (tables-unified-format) -->
  <Dialog v-model:visible="visible" modal :header="header"
          :style="{ width: '640px', maxWidth: '94vw' }" data-testid="session-tasks-dialog">
    <p v-if="sessionId" class="muted small head" data-testid="session-tasks-caption">
      Сессия #{{ sessionId }} — задания по этапам: кому назначены и в каком состоянии.
      Этап — ссылка на задание в реестре заданий.
      <!-- все задания сессии — в реестре заданий, суженные до неё (заказчик 17.12:
           из запуска такой выход был, из сессии — нет); переход закрывает окно -->
      <router-link :to="`/admin/assignments?session_ids=${sessionId}`" class="ulink"
                   data-testid="session-tasks-all-link"
                   @click="visible = false">Все задания сессии →</router-link>
    </p>
    <!-- фильтры в блоке таблицы (Т2/Т3): Этап и Состояние — выбором, Кому — поиск по ФИО -->
    <AppTable attention-exempt="состав: задания одной сессии в окне — состав сессии, полный разбор ведёт в раздел заданий"
              :value="filteredTasks" size="small" :rows="50" table-testid="session-tasks"
              empty-text="Заданий нет">
      <template #filters>
        <Select v-if="stageOptions.length" v-model="fStage" :options="stageOptions" show-clear
                placeholder="Этап" size="small" class="f-field" data-testid="session-tasks-stage-filter" />
        <Select v-if="statusOptions.length" v-model="fStatus" :options="statusOptions" show-clear
                placeholder="Состояние" size="small" class="f-field" data-testid="session-tasks-status-filter" />
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="fWho" placeholder="Поиск: кому" size="small" class="w100"
                     data-testid="session-tasks-who-filter" />
        </span>
      </template>
      <Column header="Этап" style="width: 190px">
        <template #body="{ data: t }">
          <router-link :to="`/admin/assignments?assignment_id=${t.id}`" class="ulink"
                       :data-testid="`task-link-${t.id}`"
                       v-tooltip.top="'Открыть задание в реестре заданий'"
                       @click="visible = false">{{ taskStageLabel(t) }}</router-link>
        </template>
      </Column>
      <Column header="Кому">
        <template #body="{ data: t }">
          <router-link v-if="t.assignee_employee_id" :to="`/staff/${t.assignee_employee_id}`"
                       class="ulink" data-testid="task-assignee">{{ t.assignee_name || '—' }}</router-link>
          <span v-else>{{ t.assignee_name || '—' }}</span>
        </template>
      </Column>
      <Column header="Состояние" style="width: 210px">
        <template #body="{ data: t }">
          <Tag :value="taskStatusLabel(t.status)" :severity="taskStatusSeverity(t.status)"
               :data-testid="`task-status-${t.id}`" />
        </template>
      </Column>
    </AppTable>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import AppTable from './AppTable.vue'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import type { SessionTaskRow } from '../api/endpoints'
import { taskStageLabel, taskStatusLabel, taskStatusSeverity } from '../domain/assessment'

const props = defineProps<{
  sessionId: number
  employeeName?: string
  /** задания сессии — из строки реестра (этап, исполнитель, состояние) */
  tasks: SessionTaskRow[]
}>()
const visible = defineModel<boolean>('visible', { default: false })

const header = computed(() =>
  `Задания сессии${props.employeeName ? ` · ${props.employeeName}` : ''}`)

// --- фильтры таблицы (Т2): Этап и Состояние — выбором из имеющихся значений,
//     исполнитель — поиск по ФИО; клиентские, по загруженным строкам ---
const fStage = ref<string | null>(null)
const fStatus = ref<string | null>(null)
const fWho = ref('')
const uniq = (values: (string | null)[]): string[] =>
  [...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, 'ru'))
const stageOptions = computed(() => uniq(props.tasks.map((t) => taskStageLabel(t))))
const statusOptions = computed(() => uniq(props.tasks.map((t) => taskStatusLabel(t.status))))
const filteredTasks = computed(() => {
  const s = fWho.value.trim().toLowerCase()
  return props.tasks.filter((t) =>
    (!fStage.value || taskStageLabel(t) === fStage.value)
    && (!fStatus.value || taskStatusLabel(t.status) === fStatus.value)
    && (!s || (t.assignee_name || '').toLowerCase().includes(s)))
})
</script>

<style scoped>
.head { margin: 0 0 8px; }
.ulink { color: var(--t-primary-strong); text-decoration: underline; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>
