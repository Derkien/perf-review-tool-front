<template>
  <!-- Карточка запуска (/admin/reassessment/:id): кто и когда запустил, дедлайн,
       счётчики-ссылки, пропущенные при запуске, действия. Состав — встроенный
       реестр сессий этого запуска (переоценка) или таблица заданий (оценка коллег):
       строковые и массовые действия приходят из них (change assessment-launch-linkage) -->
  <div class="launch-card" data-testid="launch-card">
    <router-link to="/admin/reassessment" class="ulink back" data-testid="launch-back">← К запускам</router-link>
    <Message v-if="failed" severity="error" :closable="false" data-testid="launch-error">
      Запуск #{{ launchId }} не загрузился
    </Message>
    <p v-else-if="!launch" class="muted small">Запуск загружается…</p>
    <template v-else>
      <div class="head-row">
        <h2 style="margin:0" data-testid="launch-title">
          Запуск #{{ launch.id }}
          <Tag :value="LAUNCH_KIND_LABELS[launch.kind] || launch.kind" severity="secondary" />
          <Tag :value="LAUNCH_STATUS_LABELS[launch.status] || launch.status"
               :severity="LAUNCH_STATUS_SEVERITY[launch.status] || 'secondary'" data-testid="launch-status" />
        </h2>
        <!-- отмена — только пока есть что отменять; отменённый и завершённый запуски действий не имеют -->
        <Button v-if="launch.status === 'active'" icon="pi pi-ban" label="Отменить открытые задания"
                severity="danger" text :loading="busy" data-testid="launch-cancel" @click="cancelLaunch" />
      </div>
      <p class="muted small" data-testid="launch-meta">
        Запустил: {{ launch.created_by?.name || 'не записан' }} · {{ when(launch.created_at) }}
        · {{ LAUNCH_SOURCE_LABELS[launch.source] || launch.source }}<template v-if="launch.cycle_id"> · цикл #{{ launch.cycle_id }}</template>
        · Дедлайн: {{ launch.due_date || 'не задан' }}
      </p>

      <!-- счётчики-ссылки: сужают состав запуска; открытые задания — в таблицу заданий -->
      <div class="counters" data-testid="launch-counters">
        <button type="button" class="counter" :class="{ on: !narrowed }"
                data-testid="launch-count-employees" @click="resetNarrowing">
          Сотрудников <b>{{ launch.counts.employees }}</b>
        </button>
        <template v-if="isReassessment">
          <button type="button" class="counter" :class="{ on: filledPreset }"
                  data-testid="launch-count-filled" @click="narrow(false, true)">
            Заполнено <b>{{ launch.counts.sessions_filled }}</b>
          </button>
          <button type="button" class="counter" :class="{ on: onApprovalOnly }"
                  data-testid="launch-count-approval" @click="narrow(true, false)">
            На утверждении <b>{{ launch.counts.on_approval }}</b>
          </button>
        </template>
        <router-link class="counter" :to="`/admin/assignments?launch_id=${launch.id}`"
                     data-testid="launch-count-tasks">
          Заданий открыто <b>{{ launch.counts.tasks_open }}</b> →
        </router-link>
      </div>

      <section v-if="launch.skipped.length" class="skipped" data-testid="launch-skipped">
        <h3>Пропущены при запуске: {{ launch.skipped.length }}</h3>
        <ul>
          <li v-for="s in launch.skipped" :key="s.employee_id" data-testid="launch-skipped-row">
            <b>{{ s.name }}</b> — <LaunchBlockInfo :block="s.block" />
          </li>
        </ul>
      </section>

      <AssessmentSessionsTab v-if="isReassessment" :key="revision" embedded :launch-id="launch.id"
                             v-model:status-preset="statusPreset" v-model:filled-preset="filledPreset" />
      <AdminAssignmentsTab v-else :key="revision" embedded :launch-id="launch.id" peer />
    </template>
  </div>
</template>

<script setup lang="ts">
import AssessmentSessionsTab from './AssessmentSessionsTab.vue'
import AdminAssignmentsTab from './AdminAssignmentsTab.vue'
import LaunchBlockInfo from './LaunchBlockInfo.vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Tag from 'primevue/tag'
import { useToast } from 'primevue/usetoast'
import { computed, ref, watch } from 'vue'
import { adminAssignmentsApi, reassessmentApi, type LaunchCard } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'
import {
  LAUNCH_KIND_LABELS, LAUNCH_SOURCE_LABELS, LAUNCH_STATUS_LABELS, LAUNCH_STATUS_SEVERITY,
} from '../domain/assessment'

const props = defineProps<{ launchId: number }>()

const toast = useToast()
const confirmDialog = useAppConfirm()

const launch = ref<LaunchCard | null>(null)
const failed = ref(false)
const busy = ref(false)
/** после отмены заданий состав перечитывается с нуля — встраиваемые таблицы перемонтируются */
const revision = ref(0)

const isReassessment = computed(() => launch.value?.kind === 'competency-reassessment')

// --- сужение состава счётчиками: те же фильтры, что у встроенного реестра ---
const statusPreset = ref<string[]>([])
const filledPreset = ref(false)
const narrowed = computed(() => statusPreset.value.length > 0 || filledPreset.value)
const onApprovalOnly = computed(() =>
  statusPreset.value.join(',') === 'pending_approval' && !filledPreset.value)
function narrow(onApproval: boolean, filled: boolean) {
  statusPreset.value = onApproval ? ['pending_approval'] : []
  filledPreset.value = filled
}
function resetNarrowing() {
  statusPreset.value = []
  filledPreset.value = false
}

async function load() {
  failed.value = false
  launch.value = null
  try {
    launch.value = await reassessmentApi.launchCard(props.launchId)
  } catch {
    failed.value = true
  }
}
watch(() => props.launchId, load, { immediate: true })

function when(iso: string | null): string {
  return iso
    ? new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '—'
}

/** отмена запуска — существующее правило: открытые задания отменяются, сессии без
 *  открытых заданий переходят в «отменена», выполненные сохраняются */
async function cancelLaunch() {
  if (!launch.value) return
  busy.value = true
  let names: string[] = []
  try {
    const res = await adminAssignmentsApi.list({ launch_id: launch.value.id, page_size: 200 })
    names = [...new Set(res.items
      .filter((a) => ['pending', 'notified'].includes(a.status))
      .map((a) => a.subject?.name || a.assignee?.name || '').filter(Boolean))] as string[]
  } finally {
    busy.value = false
  }
  const ok = await confirmDialog.ask({
    header: 'Отменить открытые задания?',
    message: `Что: отмена ${launch.value.counts.tasks_open} открытых заданий запуска #${launch.value.id}`
      + `\nКого: ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` и ещё ${names.length - 5}` : ''}`
      + '\nСессии без открытых заданий перейдут в «отменена». Выполненные задания и оценки сохранятся.',
    okLabel: 'Отменить', danger: true,
  })
  if (ok === null) return
  try {
    await reassessmentApi.cancelLaunch(launch.value.id)
    toast.add({ severity: 'success', summary: 'Открытые задания запуска отменены', life: 4000 })
    revision.value += 1
    resetNarrowing()
    await load()
  } catch { /* raise уже показал ошибку */ }
}
</script>

<style scoped>
.launch-card { display: flex; flex-direction: column; }
.back { align-self: flex-start; margin-bottom: 8px; }
.head-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 6px; }
.counters { display: flex; gap: 8px; flex-wrap: wrap; margin: 4px 0 12px; }
.counter { display: inline-flex; gap: 6px; align-items: center; border: 1px solid #e2e8f0; border-radius: 999px;
  background: #fff; padding: 4px 12px; font-size: .85rem; cursor: pointer; color: #1e293b; text-decoration: none; }
.counter:hover { border-color: #94a3b8; }
.counter.on { background: #eef2ff; border-color: #6366f1; color: #3730a3; }
.skipped { border: 1px solid #fde68a; background: #fffbeb; border-radius: 10px; padding: 10px 14px; margin-bottom: 12px; }
.skipped h3 { margin: 0 0 6px; font-size: .95rem; }
.skipped ul { margin: 0; padding-left: 18px; }
.skipped li { margin: 2px 0; }
.ulink { color: #2563eb; text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.muted { color: #64748b; }
.small { font-size: 0.82rem; }
</style>
