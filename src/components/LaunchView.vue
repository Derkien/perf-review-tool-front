<template>
  <!-- Карточка запуска (/admin/reassessment/:id): кто и когда запустил, дедлайн,
       сводка, пропущенные при запуске, действия. Состав — встроенный
       реестр сессий этого запуска (переоценка) или таблица заданий (оценка коллег):
       сужение состава и строковые/массовые действия — в самой таблице
       (change assessment-launch-linkage, tables-unified-format) -->
  <div class="launch-card" data-testid="launch-card">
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
        <!-- действие над запуском названо результатом, а не механизмом: отмена запуска —
             каскад (открытые задания → сессии без открытых заданий → статус запуска).
             Точечно сотрудника убирают строкой состава («Аннулировать»). У завершённого
             и отменённого вместо отмены — «Повторить запуск»: реактивации нет, это
             новый запуск через черновик с составом прежнего (заказчик 16.12) -->
        <Button v-if="launch.status === 'active'" icon="pi pi-ban" label="Отменить запуск" size="small"
                severity="danger" outlined :loading="busy" data-testid="launch-cancel"
                v-tooltip.top="{ value: 'Отменить запуск\n\nОткрытые задания отменяются\nСессии без открытых заданий переходят в «отменена»', class: 'tip-wide' }"
                @click="cancelLaunch" />
        <Button v-else icon="pi pi-copy" label="Повторить запуск" size="small" outlined
                data-testid="launch-repeat"
                v-tooltip.top="'Повторить запуск: новый запуск с составом этого — через черновик'"
                @click="repeatLaunch" />
      </div>
      <p class="muted small" data-testid="launch-meta">
        Запустил: {{ launch.created_by?.name || 'не записан' }} · {{ when(launch.created_at) }}
        · {{ LAUNCH_SOURCE_LABELS[launch.source] || launch.source }}<template v-if="launch.cycle_id"> · цикл #{{ launch.cycle_id }}</template>
        · Дедлайн: {{ launch.due_date || 'не задан' }}
        <!-- история запуска — окном переходов, карточку не уводит (D20); ссылка — только
             с правом чтения аудита, иначе окно обещает журнал, которого нет -->
        <template v-if="auth.can('ROLE_R_AUDIT')"> · <EntityTransitionsLink
                       :to="{ entityType: 'assignment_launch', entityId: launch.id }"
                       testid="launch-transitions-link" /></template>
      </p>

      <!-- сводка запуска: только цифры; сужение состава — плашками в строке фильтров
           таблицы ниже, открытые задания — ссылкой в реестр заданий этого запуска -->
      <p class="muted small summary" data-testid="launch-summary">
        Сотрудников: <b data-testid="launch-count-employees">{{ launch.counts.employees }}</b>
        · <router-link class="ulink" :to="`/admin/assignments?launch_id=${launch.id}`"
                       data-testid="launch-count-tasks">Заданий открыто: {{ launch.counts.tasks_open }} →</router-link>
      </p>

      <section v-if="launch.skipped.length" class="skipped" data-testid="launch-skipped">
        <h3>Пропущены при запуске: {{ launch.skipped.length }}</h3>
        <ul>
          <li v-for="s in launch.skipped" :key="s.employee_id" data-testid="launch-skipped-row">
            <b>{{ s.name }}</b> — <LaunchBlockInfo :block="s.block" />
          </li>
        </ul>
      </section>

      <AssessmentSessionsTab v-if="isReassessment" :key="revision" embedded :launch-id="launch.id" />
      <AdminAssignmentsTab v-else :key="revision" embedded :launch-id="launch.id" peer />
    </template>

    <!-- отмена запуска — с причиной (Ф6): пресет + комментарий, сервер хранит
         в журнале запуска; «что будет» — кого затронет -->
    <ReasonDialog v-model:visible="cancelVisible" header="Отменить запуск"
                  dict-code="reassessment-cancel-reason" confirm-label="Отменить запуск"
                  test-id="launch-card-cancel-reason-dialog" :busy="busy"
                  @confirm="confirmCancelLaunch">
      <p class="muted small" style="margin:0; white-space:pre-line">
        Запуск #{{ cancelLaunchId }} — открытые задания отменяются, сессии без
        открытых заданий переходят в «отменена». Выполненное сохранится;
        вернуть в работу нельзя.
      </p>
    </ReasonDialog>
  </div>
</template>

<script setup lang="ts">
import AssessmentSessionsTab from './AssessmentSessionsTab.vue'
import AdminAssignmentsTab from './AdminAssignmentsTab.vue'
import LaunchBlockInfo from './LaunchBlockInfo.vue'
import ReasonDialog from './ReasonDialog.vue'
import EntityTransitionsLink from './EntityTransitionsLink.vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Tag from 'primevue/tag'
import { useToast } from 'primevue/usetoast'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { reassessmentApi, type LaunchCard } from '../api/endpoints'
import { usePageLabel } from '../composables/usePageLabel'
import { useAuth } from '../stores/auth'
import {
  LAUNCH_KIND_LABELS, LAUNCH_SOURCE_LABELS, LAUNCH_STATUS_LABELS, LAUNCH_STATUS_SEVERITY,
} from '../domain/assessment'

const props = defineProps<{ launchId: number }>()

const router = useRouter()
// подпись страницы для крошек каркаса («Perf Review › Запуски › Запуск #N»); возврат
// к списку — родительская крошка каркаса (useBack), отдельной стрелки у карточки нет
const pageLabel = usePageLabel()
const toast = useToast()
const auth = useAuth()

const launch = ref<LaunchCard | null>(null)
const failed = ref(false)
const busy = ref(false)
/** после отмены заданий состав перечитывается с нуля — встраиваемые таблицы перемонтируются */
const revision = ref(0)

const isReassessment = computed(() => launch.value?.kind === 'competency-reassessment')

async function load() {
  failed.value = false
  launch.value = null
  try {
    launch.value = await reassessmentApi.launchCard(props.launchId)
    pageLabel.set(`Запуск #${launch.value.id}`)
    // черновик не имеет карточки запуска — продолжается в мастере (launch-drafts)
    if (launch.value.status === 'draft') {
      await router.replace(`/admin/reassessment/new?draft=${launch.value.id}`)
    }
  } catch {
    failed.value = true
  }
}
watch(() => props.launchId, load, { immediate: true })

/** «Повторить запуск» → серверный черновик с составом прежнего, мастер на нём */
async function repeatLaunch() {
  if (!launch.value) return
  try {
    const draft = await reassessmentApi.repeatLaunch(launch.value.id)
    await router.push(`/admin/reassessment/new?draft=${draft.id}`)
  } catch { /* raise уже показал ошибку */ }
}

function when(iso: string | null): string {
  return iso
    ? new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '—'
}

/** отмена запуска — с причиной (Ф6): окно причины, запрос после подтверждения;
 *  каскад по правилу машины состояний: открытые задания отменяются, сессии без
 *  открытых заданий — «отменена», выполненное сохраняется */
const cancelVisible = ref(false)
const cancelLaunchId = ref(0)

function cancelLaunch() {
  if (!launch.value) return
  cancelLaunchId.value = launch.value.id
  cancelVisible.value = true
}

async function confirmCancelLaunch({ reason, comment }: { reason: string; comment: string }) {
  busy.value = true
  try {
    await reassessmentApi.cancelLaunch(cancelLaunchId.value, reason, comment)
    toast.add({ severity: 'success', summary: `Запуск #${cancelLaunchId.value} отменён`, life: 4000 })
    cancelVisible.value = false
    revision.value += 1
    await load()
  } catch { /* raise уже показал ошибку */ } finally { busy.value = false }
}
</script>

<style scoped>
.launch-card { display: flex; flex-direction: column; }
.head-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 6px; }
.summary { margin: 0 0 12px; }
.skipped { border: 1px solid var(--t-warn-band); background: var(--t-warn-tint); border-radius: 10px; padding: 10px 14px; margin-bottom: 12px; }
.skipped h3 { margin: 0 0 6px; font-size: .95rem; }
.skipped ul { margin: 0; padding-left: 18px; }
.skipped li { margin: 2px 0; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>
