<template>
  <!-- Задания сессии — администратору (change assessment-launch-linkage): связь
       «запуск → сессии → задания» читается и по конкретной сессии — кто какое
       задание получил и в каком оно состоянии. Данные — из строки реестра. -->
  <Dialog v-model:visible="visible" modal :header="header"
          :style="{ width: '640px', maxWidth: '94vw' }" data-testid="session-tasks-dialog">
    <p v-if="sessionId" class="muted small head" data-testid="session-tasks-caption">
      Сессия #{{ sessionId }} — задания по этапам: кому назначены и в каком состоянии.
    </p>
    <AppTable :value="tasks" size="small" :rows="50" table-testid="session-tasks"
              empty-text="Заданий нет">
      <Column header="Этап" style="width: 190px">
        <template #body="{ data: t }">{{ taskStageLabel(t) }}</template>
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
import { computed } from 'vue'
import AppTable from './AppTable.vue'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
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
</script>

<style scoped>
.head { margin: 0 0 8px; }
.ulink { color: #1d4ed8; text-decoration: underline; }
.muted { color: #64748b; }
.small { font-size: 0.82rem; }
</style>
