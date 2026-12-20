<template>
  <!-- Карточка запуска (/admin/reassessment/:id): кто и когда запустил, дедлайн,
       сводка, пропущенные при запуске, действия. Состав — встроенный
       реестр сессий этого запуска (переоценка) или таблица заданий (оценка коллег):
       сужение состава и строковые/массовые действия — в самой таблице
       (change assessment-launch-linkage, tables-unified-format) -->
  <div class="launch-card" data-testid="launch-card">
    <!-- «откуда ушёл — туда и пришёл»: из списка запусков — назад по истории, иначе — к списку;
         стрелка с подписью (openspec ui-rules-guard): возврат называет место, куда ведёт -->
    <Button icon="pi pi-arrow-left" label="К запускам" text rounded size="small" class="back"
            aria-label="К запускам" v-tooltip.top="'К запускам'" data-testid="launch-back" @click="back" />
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
                v-tooltip.top="'Отменить запуск — открытые задания отменяются, сессии без открытых заданий переходят в отменена'"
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
  </div>
</template>

<script setup lang="ts">
import AssessmentSessionsTab from './AssessmentSessionsTab.vue'
import AdminAssignmentsTab from './AdminAssignmentsTab.vue'
import LaunchBlockInfo from './LaunchBlockInfo.vue'
import EntityTransitionsLink from './EntityTransitionsLink.vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Tag from 'primevue/tag'
import { useToast } from 'primevue/usetoast'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { adminAssignmentsApi, reassessmentApi, type LaunchCard } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useBack } from '../composables/useBack'
import { staffDetails } from '../domain/confirmDetails'
import { useAuth } from '../stores/auth'
import {
  LAUNCH_KIND_LABELS, LAUNCH_SOURCE_LABELS, LAUNCH_STATUS_LABELS, LAUNCH_STATUS_SEVERITY,
} from '../domain/assessment'

const props = defineProps<{ launchId: number }>()

const router = useRouter()
const back = useBack('/admin/reassessment')
const toast = useToast()
const confirmDialog = useAppConfirm()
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

/** отмена запуска — каскад по правилу машины состояний: открытые задания запуска
 *  отменяются, сессии без открытых заданий переходят в «отменена», запуск получает
 *  статус «отменён»; выполненные задания и оценки сохраняются */
async function cancelLaunch() {
  if (!launch.value) return
  const current = launch.value
  busy.value = true
  // кого затронет — сотрудник задания (объект), без него — исполнитель; выполненные
  // задания не в счёт. Список — общим блоком «детали» (карточки ссылками)
  let people: { id: number; name: string }[] = []
  try {
    const res = await adminAssignmentsApi.list({ launch_id: current.id, page_size: 200 })
    people = [...new Map(res.items
      .filter((a) => ['pending', 'notified'].includes(a.status))
      .map((a) => ({ id: a.subject?.id ?? a.assignee?.id, name: a.subject?.name || a.assignee?.name }))
      .filter((p): p is { id: number; name: string } => Boolean(p.id && p.name))
      .map((p) => [p.id, p] as [number, { id: number; name: string }])).values()]
  } finally {
    busy.value = false
  }
  const ok = await confirmDialog.ask({
    header: `Отменить запуск #${current.id}?`,
    message: `Что: запуск #${current.id} — ${LAUNCH_KIND_LABELS[current.kind] || current.kind}`
      + `, сотрудников: ${current.counts.employees}`
      + `\nОткрытые задания (${current.counts.tasks_open}) отменяются; сессии без открытых заданий`
      + ' переходят в «отменена» — их оценки не учитываются'
      + '\nВыполненные задания и оценки сохранятся. Запуск получит статус «отменён».'
      + '\nВернуть запуск в работу нельзя.',
    details: [staffDetails('Кого затронет:', people)],
    okLabel: 'Отменить запуск', danger: true,
  })
  if (ok === null) return
  try {
    await reassessmentApi.cancelLaunch(current.id)
    toast.add({ severity: 'success', summary: `Запуск #${current.id} отменён`, life: 4000 })
    revision.value += 1
    await load()
  } catch { /* raise уже показал ошибку */ }
}
</script>

<style scoped>
.launch-card { display: flex; flex-direction: column; }
.back { align-self: flex-start; margin-bottom: 8px; }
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
