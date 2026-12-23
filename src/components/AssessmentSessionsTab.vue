<template>
  <!-- Вкладка «Ассесмент-сессии»: реестр сессий. Матрица переходов переехала в раздел
       «Стейт-машины» (openspec entity-state-transitions-journal, D9) — вместо неё ссылка;
       в карточке запуска тот же реестр встроен составом одного запуска -->
  <div class="head-row" :style="embedded ? undefined : 'justify-content:flex-end'">
    <h2 v-if="embedded" style="margin:0">Состав запуска</h2>
    <!-- матрица переехала в раздел — здесь осталась ссылка на страницу типа -->
    <router-link v-if="!embedded" to="/admin/state-machines/assessment_session" class="ulink"
                 data-testid="sessions-state-machine-link">Стейт-машина сессии →</router-link>
    <span class="head-acts">
      <Button icon="pi pi-download" text rounded size="small" :loading="exporting"
              aria-label="Выгрузить реестр" data-testid="sessions-export"
              v-tooltip.top="'Выгрузить строки реестра по текущему фильтру в xlsx'"
              @click="downloadExport" />
    </span>
  </div>
    <AppTable :value="items" size="small" row-key="id" table-testid="assessment-sessions"
              attention="queue" :empty-text="emptyText"
              :selected-keys="selectedKeys" :loading="loading" stripedRows scrollable
              @toggle-key="toggleKey" @toggle-all="toggleAll"
              lazy :rows="pageSize" :paginator="total > pageSize" :total-records="total" :total="total"
              :load-all="loadAllRows"
              :first="(page - 1) * pageSize"
              @page="onPage($event.page + 1)"
              removable-sort :sort-field="sort.field.value" :sort-order="sort.order.value"
              @sort="sort.onSort">
      <template #filters>
        <MultiSelect v-model="fStatus" :options="STATUS_OPTIONS" option-label="label" option-value="value"
                     placeholder="Статус" size="small" show-clear class="f-field"
                     data-testid="filter-status" @update:model-value="onStatusChange" />
        <OrgUnitTreeSelect v-model="fOrgUnit" size="small" class="f-field" testid="filter-org-unit"
                           @update:model-value="reload" />
        <Select v-model="fMatrix" :options="matrixOptions" option-label="label" option-value="value"
                placeholder="Версия схемы" size="small" show-clear class="f-field"
                data-testid="filter-matrix" @update:model-value="reload" />
        <!-- «Причина»: чем закончилась сессия — коды завершения и причины
             аннулирования из справочника (значение вида annul:<причина>) -->
        <Select v-model="fEndReason" :options="reasonGroups" option-group-label="label"
                option-group-children="items" option-label="label" option-value="value"
                placeholder="Причина" size="small" show-clear class="f-field"
                data-testid="filter-end-reason" @update:model-value="reload" />
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="fQ" placeholder="Поиск по сотруднику" size="small" class="w100"
                     data-testid="filter-q" @input="debounced" />
        </span>
        <!-- реестр открыт на сессиях одного запуска (ссылка из списка запусков):
             фильтр виден и снимается на месте; в карточке запуска запуск задан самой карточкой -->
        <span v-if="fLaunch && !embedded" class="value-chip" data-testid="filter-launch-chip">
          запуск #{{ fLaunch }}
          <i class="pi pi-times" aria-label="Снять фильтр по запуску" role="button"
             data-testid="filter-launch-clear" @click="clearLaunch" />
        </span>
        <!-- утверждающий — ссылкой остатков смены роли (change access-rights-matrix):
             фильтр виден и снимается на месте -->
        <span v-if="fApprover && !embedded" class="value-chip" data-testid="filter-approver-chip">
          утверждающий #{{ fApprover }}
          <i class="pi pi-times" aria-label="Снять фильтр по утверждающему" role="button"
             data-testid="filter-approver-clear" @click="clearApprover" />
        </span>
      </template>
      <!-- быстрые фильтры — плашки с числами (числа — под остальными фильтрами, без
           статуса): состояние (Т12) — первым рядом, три признака сочетаются,
           «на утверждении» — выбор статуса одной плашкой -->
      <template #quick>
        <AttentionChips :model="state" :counts="counts" testid="assessment-sessions"
                        aria-label="Состояние сессий" @update:model="setAttention" />
        <FilterChips v-model="quickFlags" testid="filter" aria-label="Быстрые фильтры сессий"
                     :options="[
                       { value: 'overdue', label: 'Просрочено', count: counts.overdue },
                       { value: 'needs-review', label: 'Требует разбора', count: counts.needs_review },
                       { value: 'filled', label: 'Заполнено', count: counts.filled }]" />
        <FilterChips :model-value="onApproval ? ['on-approval'] : []" :multiple="false" testid="filter"
                     aria-label="На утверждении"
                     :options="[{ value: 'on-approval', label: 'На утверждении', count: counts.on_approval }]"
                     @update:model-value="setOnApproval($event.includes('on-approval'))" />
      </template>
      <!-- «Обновить» — в прибитом блоке фильтров (слот #actions): на виду при любой прокрутке -->
      <template #actions>
        <Button icon="pi pi-refresh" text rounded size="small" aria-label="Обновить"
                v-tooltip.top="'Перезагрузить реестр'" @click="load" />
      </template>
      <!-- колонки — под экран без горизонтальной прокрутки: цель у номера сессии,
           подразделение — под сотрудником, причина — под статусом. Сортировка — серверная
           (сессия, сотрудник, статус, дедлайн); составные колонки не сортируются -->
      <Column header="Сессия" style="width: 124px" sortable sort-field="id">
        <template #body="{ data: s }">
          <router-link :to="`/staff/${s.employee.id}?session=${s.id}`" class="ulink">#{{ s.id }}</router-link>
          <span class="muted small"> · {{ goalLabel(s.goal) }}</span>
          <!-- каким запуском создана: ссылка в карточку запуска (в составе запуска
               строка не повторяется) -->
          <div v-if="!embedded" class="small wf-nowrap">
            <router-link :to="`/admin/reassessment/${s.launch_id}`" class="ulink"
                         :data-testid="`session-launch-${s.id}`">запуск #{{ s.launch_id}}</router-link>
          </div>
        </template>
      </Column>
      <Column header="Сотрудник" style="width: 180px" sortable sort-field="employee">
        <template #body="{ data: s }">{{ s.employee.full_name }}
          <div class="muted small">{{ s.org_unit?.name || '—' }}</div>
        </template>
      </Column>
      <Column header="Статус" style="width: 140px" sortable sort-field="status">
        <template #body="{ data: s }">
          <Tag :value="sessionStatusLabel(s.status)" :severity="sessionStatusSeverity(s.status)"
               class="wf-nowrap" :data-testid="`session-status-${s.id}`" />
          <!-- аннулированная называет причину из справочника; комментарий — в подсказке -->
          <div v-if="s.end_reason" class="muted small" v-tooltip.top="s.end_comment || ''"
               :data-testid="`session-end-reason-${s.id}`">
            {{ endReasonLabel(s) }}</div>
        </template>
      </Column>
      <Column header="Дедлайн" style="width: 100px" sortable sort-field="deadline">
        <template #body="{ data: s }">
          <span class="wf-nowrap" :class="{ 'dl-overdue': s.overdue }">{{ s.deadline || '—' }}
            <i v-if="s.overdue" class="pi pi-exclamation-triangle" aria-label="просрочено"
               v-tooltip.top="'Дедлайн истёк'" />
            <!-- продлевали — пометка с последней сменой в подсказке -->
            <i v-if="s.deadline_changes > 0" class="pi pi-calendar-plus ext"
               :data-testid="`session-extended-${s.id}`" aria-label="дедлайн продлён"
               v-tooltip.top="{ value: extendedTip(s), class: 'tip-wide' }" /></span>
        </template>
      </Column>
      <Column header="Схемы" style="width: 122px">
        <template #body="{ data: s }"><span class="wf-nowrap">{{ matricesText(s) }}</span></template>
      </Column>
      <Column header="Заполнено" style="width: 200px">
        <template #body="{ data: s }">
          <!-- по этапам и типам: «самооценка 7/7», «Харды 3/7 · кто оценивает» — из заданий строки -->
          <template v-if="progressLines(s).length">
            <div v-for="line in progressLines(s)" :key="line.key" class="wf-nowrap"
                 :data-testid="`session-progress-${s.id}-${line.key}`">
              {{ line.label }} {{ line.filled }}/{{ line.total }}<span v-if="line.who" class="muted"> · {{ line.who }}</span>
            </div>
          </template>
          <span v-else class="muted">—</span>
        </template>
      </Column>
      <Column header="Пометки" style="width: 150px">
        <template #body="{ data: s }">
          <Tag v-if="s.needs_review" value="требует разбора" severity="danger"
               :data-testid="`session-needs-review-${s.id}`"
               v-tooltip.top="{ value: 'Системные оценки или принудительно закрытая сторона\n\nАдминистратор проверяет и правит оценки,\nзатем закрывает разбор действием «Разобрать сессию»', class: 'tip-wide' }" />
          <!-- разбор закрыт: признак был, но сессия уже вне «требует разбора» —
               результат и кто закрыл, дата и комментарий в подсказке -->
          <span v-else-if="isReviewed(s)" class="muted small wf-nowrap"
                :data-testid="`session-reviewed-${s.id}`"
                v-tooltip.top="{ value: reviewedAtTip(s), class: 'tip-wide' }">{{ reviewResolutionLabel(s) }} · {{ s.reviewed_by }}</span>
          <!-- действующий ответственный не может оценивать тип: в теге без имён,
               этапы и выход — в подсказке (change assessment-session-responsibles) -->
          <Tag v-if="s.needs_replacement_types?.length" value="под угрозой срыва" severity="warn"
               class="wf-nowrap" :data-testid="`session-at-risk-${s.id}`"
               v-tooltip.top="{ value: atRiskTip(s), class: 'tip-wide' }" />
          <Tag v-if="s.defaults > 0" :value="`по норме: ${s.defaults}`" severity="warn"
               v-tooltip.top="'Часть пунктов закрыта системными отметками по норме грейда'" />
          <Tag v-if="s.forced" value="закрыта принудительно" severity="warn" />
          <Tag v-if="s.end_reason === 'annulled_results'" value="результат снят" severity="danger"
               class="wf-nowrap" :data-testid="`session-result-withdrawn-${s.id}`"
               v-tooltip.top="{ value: 'Сессия была завершена\n\nПосле аннулирования её оценки не учитываются\nСотруднику нужна переоценка', class: 'tip-wide' }" />
        </template>
      </Column>
      <!-- точечные действия — только администратору (эндпоинты admin-only, бэк отдаёт 403) -->
      <Column v-if="isAdmin" header="Действия" style="width: 180px">
        <template #body="{ data: s }">
          <span class="acts">
            <!-- карточка — на сессии строки, а не на обзоре профиля
                 (change assessment-deep-links-scope) -->
            <i class="pi pi-user act" aria-label="Открыть карточку"
               v-tooltip.top="'Открыть карточку сотрудника'"
               @click="router.push(`/staff/${s.employee.id}?session=${s.id}`)" />
            <!-- история сессии — страница-агрегат всех действий (приказ 22.12,
                 order:21); право страницы проверяет роутер (Ф2) -->
            <i class="pi pi-history act" :data-testid="`row-history-${s.id}`"
               aria-label="История" v-tooltip.top="'История сессии: все действия в одном месте'"
               @click="router.push(`/sessions/${s.id}`)" />
            <!-- задания сессии: кто какое задание получил и в каком оно состоянии -->
            <i class="pi pi-list act" :data-testid="`row-tasks-${s.id}`" aria-label="Задания"
               v-tooltip.top="'Задания сессии: этапы, исполнители, состояния'"
               @click="openTasks(s)" />
            <i class="pi pi-eye act" :data-testid="`row-marks-${s.id}`" aria-label="Отметки"
               v-tooltip.top="'Отметки сессии — только просмотр'" @click="openMarks(s)" />
            <!-- состав ответственных — у открытой сессии: та же модалка, что в карточке -->
            <i v-if="s.status === 'open'" class="pi pi-users act"
               :data-testid="`row-responsibles-${s.id}`" aria-label="Ответственные"
               v-tooltip.top="'Ответственные сессии: действующий и запасные, замена с причиной'"
               @click="openResponsibles(s)" />
            <i v-if="!['cancelled', 'annulled'].includes(s.status)" class="pi pi-ban act danger"
               :data-testid="`row-annul-${s.id}`" aria-label="Аннулировать"
               v-tooltip.top="'Аннулировать сессию с причиной'" @click="openAnnul({ ids: [s.id] })" />
            <!-- продление — только активным сессиям (бэк классифицирует те же статусы) -->
            <i v-if="['open', 'pending_approval'].includes(s.status)" class="pi pi-calendar-plus act"
               :data-testid="`row-extend-${s.id}`" aria-label="Продлить дедлайн"
               v-tooltip.top="'Продлить дедлайн с причиной'"
               @click="openExtend({ ids: [s.id] }, s.deadline)" />
            <i v-if="s.needs_review" class="pi pi-check-circle act"
               :data-testid="`row-review-${s.id}`" aria-label="Разобрать сессию"
               v-tooltip.top="'Разобрать сессию: проверить и поправить оценки, закрыть разбор'"
               @click="openReview(s)" />
          </span>
        </template>
      </Column>
    </AppTable>

    <!-- масс-действия: выбранные либо все по текущему фильтру (когда фильтр шире выборки);
         каждая кнопка называет своё действие — одинаковых «все по фильтру» не оставлять -->
    <MassActionBar :count="selectedKeys.size" :busy="busy" @clear="clearSelection">
      <Button icon="pi pi-ban" :label="`Аннулировать выбранные (${selectedKeys.size})…`" size="small"
              severity="danger" text :loading="busy" data-testid="bulk-annul"
              v-tooltip.top="'Аннулировать выбранные сессии — причина обязательна'"
              @click="openAnnul({ ids: [...selectedKeys].map(Number) })" />
      <Button v-if="total > selectedKeys.size" icon="pi pi-ban"
              :label="`Аннулировать все по фильтру (${total})…`" size="small" severity="danger" text
              :loading="busy" data-testid="bulk-annul-filtered"
              v-tooltip.top="'Аннулировать все сессии текущего фильтра, включая невыбранные'"
              @click="openAnnul({ filter: currentFilter() })" />
      <!-- «Разобрано»: только отмеченные строки «требует разбора»; «все по фильтру» —
           лишь при включённом фильтре «требует разбора» и когда выборка уже -->
      <!-- продление дедлайна: активным из отмеченных; «все по фильтру» — когда
           фильтр шире выборки (признак продления у строк не проверяем — решает бэк) -->
      <Button v-if="activeSelection.length" icon="pi pi-calendar-plus"
              :label="`Продлить выбранные (${activeSelection.length})…`" size="small" text
              :loading="busy" data-testid="bulk-extend"
              v-tooltip.top="'Продлить дедлайн выбранных активных сессий с причиной'"
              @click="openExtend({ ids: activeSelection.map((s) => s.id) })" />
      <Button v-if="total > selectedKeys.size" icon="pi pi-calendar-plus"
              :label="`Продлить все по фильтру (${total})…`" size="small" text
              :loading="busy" data-testid="bulk-extend-filtered"
              v-tooltip.top="'Продлить дедлайн всем сессиям текущего фильтра, включая невыбранные'"
              @click="openExtend({ filter: currentFilter() })" />
      <Button v-if="reviewSelection.length" icon="pi pi-check-circle"
              :label="`Разобрано (${reviewSelection.length})…`" size="small" text :loading="busy"
              data-testid="bulk-reviewed"
              v-tooltip.top="'Закрыть разбор отмеченных сессий «требует разбора»'"
              @click="askReviewedIds(reviewSelection.map((s) => s.id))" />
      <Button v-if="fNeedsReview && total > reviewSelection.length" icon="pi pi-check-circle"
              :label="`Разобрано: все по фильтру (${total})…`" size="small" text :loading="busy"
              data-testid="bulk-reviewed-filtered"
              v-tooltip.top="{ value: 'Закрыть разбор всем сессиям «требует разбора» текущего фильтра\n\nВключая невыбранные', class: 'tip-wide' }"
              @click="askReviewedFilter()" />
    </MassActionBar>

  <AnnulSessionDialog v-model:visible="annulVisible" :selection="annulSelection"
                      @annulled="onAnnulled" />
  <ExtendDeadlineDialog v-model:visible="extendVisible" :selection="extendSelection"
                        :current-deadline="extendCurrentDeadline" @extended="onExtended" />
  <SessionMarksDialog v-model:visible="marksVisible" :session-id="marksSessionId" />
  <SessionReviewDialog v-if="reviewTarget" v-model:visible="reviewVisible"
                       :session-id="reviewTarget.id" :employee-id="reviewTarget.employeeId"
                       :employee-name="reviewTarget.employeeName" :subtitle="reviewTarget.subtitle"
                       @reviewed="load" />
  <SessionTasksDialog v-model:visible="tasksVisible" :session-id="tasksSessionId"
                      :employee-name="tasksEmployeeName" :tasks="tasksRows" />
  <SessionResponsiblesDialog v-model:visible="respVisible" :session-id="respSessionId"
                             :employee-name="respEmployeeName" :editable="respEditable"
                             @changed="onResponsiblesChanged" />
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import OrgUnitTreeSelect from './OrgUnitTreeSelect.vue'
import AnnulSessionDialog from './AnnulSessionDialog.vue'
import ExtendDeadlineDialog from './ExtendDeadlineDialog.vue'
import AttentionChips from './AttentionChips.vue'
import FilterChips from './FilterChips.vue'
import SessionMarksDialog from './SessionMarksDialog.vue'
import SessionReviewDialog from './SessionReviewDialog.vue'
import SessionResponsiblesDialog from './SessionResponsiblesDialog.vue'
import SessionTasksDialog from './SessionTasksDialog.vue'
import MassActionBar from './MassActionBar.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import MultiSelect from 'primevue/multiselect'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { adminSessionsApi, competenciesApi, dictionariesApi, type AdminSessionRow,
  type AnnulSelection, type SessionRegistryFilter } from '../api/endpoints'
import { type AttentionState } from '../domain/attention'
import { useAuth } from '../stores/auth'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useServerSort } from '../composables/useServerSort'
import { useSessionGoals } from '../composables/useSessionGoals'
import { SESSION_STATUS_LABELS, sessionStatusLabel, sessionStatusSeverity } from '../domain/assessment'
import { fetchAll } from '../domain/fetchAll'
import { localIsoDate } from '../domain/date'
import { timesWord } from '../domain/plural'
import { useToast } from 'primevue/usetoast'

/** подписи состояний — общие для всех списков сессий (domain/assessment) */
const STATUS_OPTIONS = Object.entries(SESSION_STATUS_LABELS)
  .map(([value, label]) => ({ value, label }))
const END_REASONS: Record<string, string> = {
  tasks_cancelled: 'отменены все задания', deadline: 'истёк дедлайн', closed: 'закрыта',
  approved: 'утверждена', annulled_active: 'аннулирована', annulled_results: 'аннулирована — результат снят',
}
/** фильтр «Причина»: коды завершения — как есть, причины аннулирования — из
    справочника с префиксом (превращается в параметр annul_reason) */
const ANNUL_PREFIX = 'annul:'
const annulReasons = ref<string[]>([])
const reasonGroups = computed(() => [
  { label: 'Завершение', items: Object.entries(END_REASONS)
      .filter(([code]) => !code.startsWith('annulled_'))
      .map(([value, label]) => ({ value, label })) },
  { label: 'Аннулирована — причина', items: annulReasons.value.map((v) => ({ value: ANNUL_PREFIX + v, label: v })) },
])
/** названия целей — из API: интерфейс своего словаря не хранит (change
 *  competency-wave-followups) */
const { goalLabel, ensure: loadGoals } = useSessionGoals()
const auth = useAuth()
const route = useRoute()
const router = useRouter()
const isAdmin = computed(() => auth.me?.role === 'admin')
const confirmDialog = useAppConfirm()
const toast = useToast()

/** В карточке запуска реестр встроен составом одного запуска: запуск задаёт карточка */
const props = defineProps<{ embedded?: boolean; launchId?: number }>()

// --- реестр: серверная пагинация и сортировка, выбор по ключам ---
const items = ref<AdminSessionRow[]>([])
const total = ref(0)
/** числа быстрых фильтров и состояния (Т9) — сервер считает их под остальными
 *  фильтрами, без статуса и без самих плашек */
const counts = ref<{ overdue: number; needs_review: number; filled: number; on_approval: number;
                     open: number; closed: number }>({
  overdue: 0, needs_review: 0, filled: 0, on_approval: 0, open: 0, closed: 0,
})
const page = ref(1)
const pageSize = 50
const loading = ref(false)
const busy = ref(false)
const selectedKeys = ref<Set<string>>(new Set())

function toggleKey(key: string) {
  const next = new Set(selectedKeys.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  selectedKeys.value = next
}
function toggleAll(checked: boolean) {
  const next = new Set(selectedKeys.value)
  for (const s of items.value) {
    const key = String(s.id)
    if (checked) next.add(key)
    else next.delete(key)
  }
  selectedKeys.value = next
}
function clearSelection() { selectedKeys.value = new Set() }

const fStatus = ref<string[]>([])
const fOrgUnit = ref<number | null>(null)
const fMatrix = ref<number | null>(null)
const fEndReason = ref<string | null>(null)
const fQ = ref('')
const fOverdue = ref(false)
const fNeedsReview = ref(false)
/** заполненные — самооценка и все оценки подтверждены */
const fFilled = ref(false)
/** сессии одного запуска — реестр открывается на них ссылкой из списка запусков
 *  (?launch_id=N); тот же фильтр уходит и в массовое «все по фильтру» */
const fLaunch = ref<number | null>(null)
/** утверждающий — ссылкой остатков смены роли (?approver_id=N, change
 *  access-rights-matrix); тот же фильтр уходит и в массовое «все по фильтру» */
const fApprover = ref<number | null>(null)
/** снять фильтр запуска — параметр убирается из адреса (адрес остаётся честным);
 *  реестр перечитывает слежение за адресом ниже */
function clearLaunch() {
  void router.replace({ query: { ...route.query, launch_id: undefined } })
}
function clearApprover() {
  void router.replace({ query: { ...route.query, approver_id: undefined } })
}

/** состояние рабочего списка (Т12): по умолчанию «Открытые» — активные + «требует
 *  разбора», состав решает сервер. Статус из закрытых держит «Все», пока фильтр
 *  стоит; статус из адреса (ссылка «Открытых сессий N») — тоже; снятие и ручной
 *  выбор статуса возвращают «Открытые» (D5) */
const attention = ref<AttentionState>('open')
const stateForcedByLink = ref(false)
const state = computed({
  get: () => (stateForced.value ? 'all' as const : attention.value),
  set: (v: AttentionState) => { attention.value = v },
})
const stateForced = computed(() =>
  stateForcedByLink.value || fStatus.value.some((s) => !ACTIVE_STATUSES.includes(s)))
function setAttention(v: AttentionState) {
  if (attention.value === v) return
  attention.value = v
  reload()
}
/** выбор статуса полем — ручной: действие адресной ссылки снято; закрытый статус
 *  держит «Все», очистка и открытый возвращают «Открытые» (D5) */
function onStatusChange() {
  stateForcedByLink.value = false
  if (!stateForced.value) attention.value = 'open'
  reload()
}
/** пустое состояние говорит, где закрытое (К5) */
const emptyText = computed(() =>
  state.value === 'open' && !loading.value && !total.value
    ? 'Открытых нет — закрытые сессии под плашкой «Закрытые»'
    : undefined)

/** быстрые фильтры: три признака — любым сочетанием */
const quickFlags = computed({
  get: () => [
    ...(fOverdue.value ? ['overdue'] : []),
    ...(fNeedsReview.value ? ['needs-review'] : []),
    ...(fFilled.value ? ['filled'] : []),
  ],
  set: (values: string[]) => {
    fOverdue.value = values.includes('overdue')
    fNeedsReview.value = values.includes('needs-review')
    fFilled.value = values.includes('filled')
    reload()
  },
})
/** «на утверждении» — тот же фильтр статуса, нажатый одной плашкой; ручной выбор —
 *  действие адресной ссылки снято, очистка возвращает «Открытые» (D5) */
const onApproval = computed(() =>
  fStatus.value.length === 1 && fStatus.value[0] === 'pending_approval')
function setOnApproval(on: boolean) {
  fStatus.value = on ? ['pending_approval'] : []
  stateForcedByLink.value = false
  if (!on) attention.value = 'open'
  reload()
}

/** тело {filter} массового «по фильтру» — те же поля, что в запросе реестра;
 *  состояние уходит параметром: выгрузка и масса — по строкам текущего состояния (Т12) */
function currentFilter(): SessionRegistryFilter {
  const reason = fEndReason.value
  return {
    status: fStatus.value.join(',') || undefined,
    org_unit_id: fOrgUnit.value || undefined,
    matrix_id: fMatrix.value || undefined,
    q: fQ.value.trim() || undefined,
    overdue: fOverdue.value || undefined,
    // ненажатая плашка поле не шлёт — фильтра нет, а не «needs_review=false»
    needs_review: fNeedsReview.value || undefined,
    filled: fFilled.value || undefined,
    end_reason: reason && !reason.startsWith(ANNUL_PREFIX) ? reason : undefined,
    annul_reason: reason?.startsWith(ANNUL_PREFIX) ? reason.slice(ANNUL_PREFIX.length) : undefined,
    launch_id: fLaunch.value || undefined,
    approver_id: fApprover.value || undefined,
    state: state.value,
  }
}

let debounce: ReturnType<typeof setTimeout> | undefined
function debounced() {
  clearTimeout(debounce)
  debounce = setTimeout(reload, 300)
}

function reload() {
  page.value = 1
  load()
}

/** сортировка — серверная: колонка шлёт ключ, порядок по умолчанию — новый id первым */
const sort = useServerSort(reload)

/** побеждает последний запрос: при смене фильтров и приходе по ссылке загрузки
 *  накладываются, ответ устаревшей не должен затирать свежую (та же гонка, что
 *  в AdminAssignmentsTab) */
let loadSeq = 0

async function load() {
  const seq = ++loadSeq
  loading.value = true
  try {
    const res = await listPage(page.value)
    if (seq !== loadSeq) return
    items.value = res.items
    total.value = res.total
    counts.value = res.counts
    // lazy-страница: ключи вне страницы неактуальны (семантика AdminAssignmentsTab)
    const pageIds = new Set(res.items.map((i) => String(i.id)))
    selectedKeys.value = new Set([...selectedKeys.value].filter((k) => pageIds.has(k)))
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

/** одна страница реестра текущими фильтрами — та же для таблицы и для выгрузки */
function listPage(page: number) {
  return adminSessionsApi.list({
    ...currentFilter(), page, page_size: pageSize, ...sort.query() })
}

/** «Скачать таблицу»: все сессии под фильтрами, страница за страницей */
const loadAllRows = () => fetchAll(listPage, pageSize)

function onPage(p: number) {
  page.value = p
  load()
}

// справочники фильтров: орг-единицы и версии схем из существующих API,
// причины аннулирования — из справочника session-annul-reason
/** «hard v2, soft v1» — все версии схем: снапшоты ссылаются и на устаревшие */
const matrixOptions = ref<{ label: string; value: number }[]>([])

onMounted(async () => {
  // фильтр запуска. Вкладки админки живут в DOM одновременно: компонент не
  // перемонтируется — слушаем адрес и пропс, а не читаем их один раз при
  // монтировании. Без изменений при первом проходе реестр грузит сам
  // (presetLoaded это отличает)
  let presetLoaded = false
  watch(
    () => [props.launchId, route.query.launch_id] as const,
    ([own, wanted]) => {
      const nextLaunch = own ?? (Number(wanted) > 0 ? Number(wanted) : null)
      if (nextLaunch === fLaunch.value) return
      fLaunch.value = nextLaunch
      page.value = 1
      presetLoaded = true
      load().catch(() => undefined)
    },
    { immediate: true })
  if (!presetLoaded) load().catch(() => undefined)
  // ссылка на сессии утверждающего (?approver_id=N — остаток смены роли, change
  // access-rights-matrix): берётся из адреса один раз и расходуется — адрес
  // очищается, дальше фильтром управляет чип. Адрес слушается, а не читается при
  // монтировании: вкладка монтируется заранее
  let consumedApprover = ''
  watch(() => Number(route.query.approver_id), (id) => {
    if (!(id > 0)) { consumedApprover = ''; return }
    if (String(id) === consumedApprover) return
    consumedApprover = String(id)
    fApprover.value = id
    page.value = 1
    void router.replace({ query: { ...route.query, approver_id: undefined } })
    load().catch(() => undefined)
  }, { immediate: true })
  // ссылка на сессии версии (диалог реестра: «Открытых сессий по версии: N»):
  // фильтры версии и статуса берутся из адреса один раз и расходуются — дальше
  // ими управляют поля фильтров. Адрес слушается, а не читается при монтировании:
  // вкладка монтируется заранее, и ссылка при уже открытой админке не фильтровала
  let consumedLink = ''
  watch(
    () => [Number(route.query.matrix_id), String(route.query.status || '')] as const,
    ([matrix, status]) => {
      // Number(undefined) — NaN, сравнение с ним ложно: проверка через «не больше нуля»
      if (!(matrix > 0) && !status) {
        consumedLink = ''
        return
      }
      const key = `${matrix}|${status}`
      if (key === consumedLink) return
      consumedLink = key
      if (matrix > 0) fMatrix.value = matrix
      // статус из адреса — указание на конкретное состояние: держит «Все» (D5),
      // пока фильтр не снят или не заменён ручным выбором
      if (status) {
        fStatus.value = status.split(',')
        stateForcedByLink.value = true
      }
      page.value = 1
      void router.replace({ query: { ...route.query, matrix_id: undefined, status: undefined } })
      load().catch(() => undefined)
    },
    { immediate: true })
  // возврат на вкладку перечитывает реестр с теми же фильтрами: вкладки админки
  // не перемонтируются, иначе после запуска из карточки сотрудника реестр устаревал.
  // Регистрируется последним: при приходе со ссылкой фильтры выставляются раньше
  watch(() => route.path, (path) => {
    if (path === '/admin/assessment-sessions') load().catch(() => undefined)
  })
  try {
    const [schemas, reasons] = await Promise.all([
      competenciesApi.schemas(), dictionariesApi.items('session-annul-reason')])
    matrixOptions.value = schemas.groups.flatMap((g) =>
      g.versions.map((v) => ({ label: `${g.type_code} v${v.version}`, value: v.id })))
    annulReasons.value = reasons.map((r) => r.value)
  } catch { /* фильтры без справочников — выбор вручную недоступен, реестр работает */ }
})

/** строка причины под статусом: у аннулированной — причина из справочника
    (у аннулированных до справочника — код причины) */
function endReasonLabel(s: AdminSessionRow): string {
  return s.annul_reason || END_REASONS[s.end_reason || ''] || s.end_reason || ''
}
function matricesText(s: AdminSessionRow): string {
  return s.matrices.map((m) => `${m.type_code} v${m.version}`).join(', ') || '—'
}
/** заполненность стороны по этапам и типам из заданий строки — «самооценка 7/7»,
 *  «Харды 3/7 · Гриценко»: прогресс по типам и действующий оценивающий */
function progressLines(s: AdminSessionRow): {
  key: string; label: string; filled: number; total: number; who: string | null
}[] {
  return s.tasks
    .filter((t) => t.filled !== null && t.total !== null)
    .map((t) => ({
      key: `${t.role}-${t.type_code ?? ''}`,
      label: t.role === 'self' ? 'самооценка' : (t.type_name || t.type_code || 'оценка'),
      filled: t.filled as number,
      total: t.total as number,
      who: t.role === 'manager' ? t.assignee_name : null,
    }))
}

// --- продление дедлайна (change assessment-session-deadline-extension) ---
const ACTIVE_STATUSES = ['open', 'pending_approval']
/** подсказка пометки в колонке «Дедлайн»: сколько раз и последний, ниже — его причина */
function extendedTip(s: AdminSessionRow): string {
  const last = s.last_extension
  return [
    `Продлён: ${s.deadline_changes} ${timesWord(s.deadline_changes)}`,
    '',
    `Последний: до ${last?.to}`,
    `Причина: ${last?.reason}`,
  ].join('\n')
}
/** отмеченные строки текущей страницы, применимые к продлению */
const activeSelection = computed(() =>
  items.value.filter((s) => selectedKeys.value.has(String(s.id)) && ACTIVE_STATUSES.includes(s.status)))

const extendVisible = ref(false)
const extendSelection = ref<{ ids?: number[]; filter?: SessionRegistryFilter }>({})
/** прежний дедлайн — только одиночному продлению (строка реестра) */
const extendCurrentDeadline = ref<string | undefined>(undefined)
function openExtend(selection: { ids?: number[]; filter?: SessionRegistryFilter },
                    currentDeadline?: string) {
  extendSelection.value = selection
  extendCurrentDeadline.value = currentDeadline
  extendVisible.value = true
}
function onExtended() {
  clearSelection()
  void load()
}

// --- «требует разбора» (change assessment-session-review) ---
/** сессия с признаками (принудительное закрытие или системные оценки при закрытии),
 *  у которой разбор уже закрыт — пометка с результатом вместо красной метки */
function isReviewed(s: AdminSessionRow): boolean {
  return !s.needs_review && ['completed', 'approved', 'expired'].includes(s.status)
    && (s.forced || s.defaults_at_close > 0)
}
/** результат разбора словами: подтверждено/скорректировано · кто */
function reviewResolutionLabel(s: AdminSessionRow): string {
  return s.review_resolution === 'corrected' ? 'скорректировано' : 'подтверждено'
}
function reviewedAtTip(s: AdminSessionRow): string {
  const when = s.reviewed_at
    ? `Разобрано: ${new Date(s.reviewed_at).toLocaleString('ru-RU')}` : 'Разобрано'
  return s.review_comment ? `${when}\nКомментарий: ${s.review_comment}` : when
}
/** «под угрозой срыва»: этапы без способного действующего и выход из угрозы */
function atRiskTip(s: AdminSessionRow): string {
  return `Действующий ответственный не может оценивать: ${s.needs_replacement_types?.join(', ')}\n\n`
    + 'Администратору: действие «Ответственные» — назначите другого действующим'
}

/** отмеченные строки текущей страницы, применимые к «Разобрано» */
const reviewSelection = computed(() =>
  items.value.filter((s) => selectedKeys.value.has(String(s.id)) && s.needs_review))

/** разбор одной сессии — диалог с правкой оценок и результатом разбора
 *  (change assessment-review-correction); масса — мгновенное «подтверждено» */
const reviewVisible = ref(false)
const reviewTarget = ref<{ id: number; employeeId: number; employeeName: string
  subtitle: string } | null>(null)
function openReview(s: AdminSessionRow) {
  reviewTarget.value = {
    id: s.id, employeeId: s.employee.id, employeeName: s.employee.full_name,
    subtitle: `${sessionStatusLabel(s.status)} · ${matricesText(s)}`,
  }
  reviewVisible.value = true
}

const REVIEW_TAIL = '\nРазбор закрывается как подтверждённый — системные оценки верны; '
  + 'чтобы исправить оценки, разберите сессию по одной — действием строки. '
  + 'Сессия уйдёт из «требует разбора» у утверждающего и администратора. '
  + 'Отменить будет нельзя — новые системные оценки откроют разбор снова.'

/** подтверждение «Разобрано» с ценой до нажатия; отказ — запрос не уходит */
async function askReviewed(selection: AnnulSelection, message: string): Promise<boolean> {
  const ok = await confirmDialog.ask({
    header: 'Отметить «Разобрано»?',
    message: message + REVIEW_TAIL,
    okLabel: 'Разобрано',
  })
  if (ok === null) return false
  busy.value = true
  try {
    const res = await adminSessionsApi.reviewed(selection)
    toast.add({ severity: 'success', life: 4000,
                summary: `Разобрано: ${res.reviewed.length} · пропущено: ${res.skipped.length}` })
    clearSelection()
    await load()
  } catch { /* raise уже показал ошибку */ } finally { busy.value = false }
  return true
}

/** отмеченные строки (массовое): «Сессий: K» и до пяти ФИО, свыше — «и ещё X»;
 *  одиночная сессия разбирается диалогом «Разобрать сессию», не массовым действием */
async function askReviewedIds(ids: number[]) {
  const rows = items.value.filter((s) => ids.includes(s.id))
  const names = rows.map((s) => s.employee.full_name)
  const message = `Сессий: ${ids.length} — ${names.slice(0, 5).join(', ')}`
    + (names.length > 5 ? ` и ещё ${names.length - 5}` : '')
  await askReviewed({ ids }, message)
}

/** «все по фильтру»: выборку опишет сам фильтр — список имён в реестре */
async function askReviewedFilter() {
  await askReviewed({ filter: currentFilter() },
    `Сессий: ${total.value} — все строки текущего фильтра «требует разбора» (список — в реестре)`)
}

// --- выгрузка реестра ---
const exporting = ref(false)
async function downloadExport() {
  exporting.value = true
  try {
    const blob = await adminSessionsApi.export(currentFilter())
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    // дата в имени — локальная (тот же хелпер, что у дат дедлайнов)
    a.download = `assessment-sessions-${localIsoDate(new Date())}.xlsx`
    a.click()
    URL.revokeObjectURL(url)
  } catch { /* raise уже показал ошибку */ } finally { exporting.value = false }
}

// --- точечные и массовые действия ---
const annulVisible = ref(false)
const annulSelection = ref<{ ids?: number[]; filter?: SessionRegistryFilter }>({})
function openAnnul(selection: { ids?: number[]; filter?: SessionRegistryFilter }) {
  annulSelection.value = selection
  annulVisible.value = true
}
function onAnnulled() {
  clearSelection()
  void load()
}

const marksVisible = ref(false)
const marksSessionId = ref(0)
function openMarks(s: AdminSessionRow) {
  marksSessionId.value = s.id
  marksVisible.value = true
}

// --- ответственные сессии (change assessment-session-responsibles) ---
const respVisible = ref(false)
const respSessionId = ref(0)
const respEmployeeName = ref('')
const respEditable = ref(false)
function openResponsibles(s: AdminSessionRow) {
  respSessionId.value = s.id
  respEmployeeName.value = s.employee.full_name
  respEditable.value = s.status === 'open'
  respVisible.value = true
}
function onResponsiblesChanged() {
  void load()
}

// --- задания сессии (change assessment-launch-linkage): данные — из строки реестра ---
const tasksVisible = ref(false)
const tasksSessionId = ref(0)
const tasksEmployeeName = ref('')
const tasksRows = ref<AdminSessionRow['tasks']>([])
function openTasks(s: AdminSessionRow) {
  tasksSessionId.value = s.id
  tasksEmployeeName.value = s.employee.full_name
  tasksRows.value = s.tasks
  tasksVisible.value = true
}
</script>

<style scoped>
.head-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
.head-acts { display: flex; align-items: center; gap: 4px; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.acts { display: flex; gap: 10px; }
.act { cursor: pointer; color: var(--t-primary); }
.act:hover { color: var(--t-primary-strong); }
.act.danger { color: var(--t-danger); }
.ext { color: var(--t-primary); margin-left: 4px; }
.dl-overdue { color: var(--t-danger); font-weight: 600; }
.wf-nowrap { white-space: nowrap; }
:deep(.wf-nowrap) { white-space: nowrap; }
</style>
