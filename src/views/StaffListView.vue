<template>
  <div class="page" :class="{ 'has-mass-bar': selectedKeys.size > 0 }">
    <div class="head-row">
      <h1 style="margin:0">Сотрудники</h1>
      <Select v-if="canManageCycle" v-model="cycleId" :options="cycleOptions"
                option-label="label" option-value="id" placeholder="Цикл"
                style="min-width: 230px" show-clear @change="onCycleChange" />
      <!-- анкеты подчинённых живут здесь (не в хабе «Оценки»): руководителю —
           подчинённые, админу — все -->
      <SelectButton v-if="canSeeQuestionnaires" v-model="view" :options="viewOptions"
                    option-label="label" option-value="value" size="small" :allow-empty="false"
                    data-testid="staff-view" @update:model-value="onViewChange" />
    </div>

    <!-- список по ссылке из модалки (?ids=…): видно, что он неполный, и как снять -->
    <p v-if="linkIds.size" class="link-note" data-testid="staff-link-note">
      Список ограничен по ссылкой — показано {{ rows.length }} из {{ linkIds.size }}
      <Button label="Показать всех" size="small" text data-testid="staff-link-clear"
              @click="clearLinkIds" />
    </p>

    <!-- фильтр должности из таблицы «Должности» (?position=<id>): живёт в адресе —
         переживает обновление; снимается вместе с «Показать всех» (ui-rules-guard) -->
    <p v-if="positionId" class="link-note" data-testid="staff-position-note">
      Должность: <b>{{ positionName || `#${positionId}` }}</b>
      <Button label="Показать всех" size="small" text data-testid="staff-position-clear"
              @click="clearPosition" />
    </p>

    <AppTable v-if="view === 'staff'" :value="rows" size="small" row-key="id" table-testid="staff"
               :selected-keys="selectedKeys" scrollable stripedRows
               @toggle-key="toggleKey" @toggle-all="toggleAll">
      <!-- фильтры — в блоке фильтров своей таблицы, и только там (docs/standards/02-TABLES) -->
      <template #filters>
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="q" placeholder="Поиск по ФИО / email" size="small"
                     class="w100" data-testid="staff-q" @input="debounced" />
        </span>
        <Select v-model="group" :options="groups" placeholder="Специализация" size="small"
                show-clear class="f-field" data-testid="staff-group-filter" @change="load" />
        <Select v-model="grade" :options="grades" placeholder="Грейд" size="small"
                show-clear class="f-field" data-testid="staff-grade-filter" @change="load" />
        <!-- подразделение — дерево любой глубины; узел означает узел со всеми вложенными -->
        <OrgUnitTreeSelect v-model="unitId" size="small" class="f-field" testid="staff-unit-filter"
                           @update:model-value="load" />
        <label v-if="auth.me?.has_subordinates" class="mine-toggle">
          <Checkbox v-model="mineOnly" :binary="true" @update:model-value="load" /> мои
        </label>
        <label v-if="canLaunchAssessment" class="mine-toggle"
               v-tooltip.top="'Только те, кому доступен запуск ассесмента: нет сессии в работе или на утверждении и истёк мин-период'">
          <Checkbox v-model="startableOnly" :binary="true" data-testid="startable-filter"
                    @update:model-value="load" /> можно запустить
        </label>
        <SelectButton v-if="cycleId" v-model="participantFilter" :options="pfOptions"
                      option-label="label" option-value="value" size="small"
                      data-testid="participant-filter" @change="applyParticipantFilter" />
      </template>
      <Column field="full_name" header="ФИО" sortable>
        <template #body="{ data: e }">
          <!-- fixes9: ФИО — текст без ссылки; переход в профиль только иконкой в «Действиях» -->
          <span>{{ e.full_name }}</span>
        </template>
      </Column>
      <Column field="functional_group" header="Специализация" sortable>
        <template #body="{ data: e }">
          <Tag v-if="e.functional_group" :value="groupLabel(e.functional_group)"
               severity="secondary" />
          <span v-else class="muted">—</span>
        </template>
      </Column>
      <Column field="grade" header="Грейд" sortable />
      <Column field="org_unit" header="Подразделение" sortable />
      <Column field="manager" header="Рукль" sortable />
      <Column header="Действия" style="width: 190px">
        <template #body="{ data: e }">
          <StaffRowActions :excluded="excludedIds.has(e.id)"
                           :can-toggle-cycle="!!cycleId && auth.can('ROLE_U_CYCLE_PARTICIPANTS')"
                           :can-broadcast="!!cycleId && auth.can('ROLE_C_CYCLE_BROADCAST')"
                           :can-send="auth.can('ROLE_C_PEER_ASSIGNMENT')"
                           :send-window="sendWindow" :stage-label="activeStageLabel"
                           :can-view-profile="!!e.can_view_profile"
                           @profile="openCard(e)" @peers="peersFor = e"
                           @notify="notifyTargets = [e.id]"
                           @send="sendTo([e.id])"
                           @toggle-cycle="toggleCycleFor(e)" />
        </template>
      </Column>
    </AppTable>

    <!-- анкеты ассесментов: по сессии — полнота и подтверждение сторон по типам.
         scrollable: колонки по типам оценок нарастают — на 1280 таблица шире панели,
         прокрутка внутри контейнера, страница не едет вбок -->
    <AppTable v-else :value="anketaRows" size="small" row-key="session_id" stripedRows scrollable
              table-testid="questionnaires" data-testid="questionnaires-table">
      <template #filters>
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="q" placeholder="Поиск по ФИО / email" size="small"
                     class="w100" data-testid="staff-q" @input="debounced" />
        </span>
        <Select v-model="group" :options="groups" placeholder="Специализация" size="small"
                show-clear class="f-field" data-testid="staff-group-filter" @change="load" />
        <Select v-model="grade" :options="grades" placeholder="Грейд" size="small"
                show-clear class="f-field" data-testid="staff-grade-filter" @change="load" />
        <!-- подразделение — дерево любой глубины; узел означает узел со всеми вложенными -->
        <OrgUnitTreeSelect v-model="unitId" size="small" class="f-field" testid="staff-unit-filter"
                           @update:model-value="load" />
        <Select v-model="anketaState" :options="anketaStateOptions" option-label="label"
                option-value="value" size="small" class="f-field" data-testid="anketa-state" />
      </template>
      <!-- сортировка по вложенным полям сотрудника и числу закрытых пунктов стороны -->
      <Column header="ФИО" sortable sort-field="employee.name">
        <template #body="{ data: r }">{{ r.employee.name }}</template>
      </Column>
      <Column header="Специализация" sortable sort-field="employee.functional_group">
        <template #body="{ data: r }">
          <Tag v-if="r.employee.functional_group" :value="groupLabel(r.employee.functional_group)"
               severity="secondary" />
          <span v-else class="muted">—</span>
        </template>
      </Column>
      <Column header="Грейд" sortable sort-field="employee.grade">
        <template #body="{ data: r }">{{ r.employee.grade || '—' }}</template>
      </Column>
      <Column header="Подразделение" sortable sort-field="employee.org_unit">
        <template #body="{ data: r }">{{ r.employee.org_unit || '—' }}</template>
      </Column>
      <Column header="Ассесмент" sortable sort-field="session_id">
        <template #body="{ data: r }">
          <b>#{{ r.session_id }}</b> · {{ goalLabel(r.goal) }} · до {{ r.deadline }}
          <Tag :value="r.status === 'pending_approval' ? 'на утверждении' : 'в работе'"
               :severity="r.status === 'pending_approval' ? 'warn' : 'info'" class="tag-gap" />
        </template>
      </Column>
      <Column header="Самооценка" sortable sort-field="self_covered">
        <template #body="{ data: r }">
          <AnketaSideCell :side="r.sides.find((x: any) => x.role === 'self')" />
        </template>
      </Column>
      <Column v-for="t in anketaTypes" :key="t" :header="`Оценка · ${t}`"
              sortable :sort-field="`covered_${t}`">
        <template #body="{ data: r }">
          <AnketaSideCell :side="r.sides.find((x: any) => x.role === 'manager' && x.type_code === t)" />
        </template>
      </Column>
      <Column header="Действия" style="width: 70px">
        <template #body="{ data: r }">
          <Button icon="pi pi-arrow-up-left" text rounded severity="secondary"
                  v-tooltip="'К блоку сессии сотрудника'" aria-label="К блоку сессии сотрудника"
                  @click="router.push(`/staff/${r.employee.id}/comp`)" />
        </template>
      </Column>
    </AppTable>

    <!-- плавающая панель: кнопки по составу выбранных (исключённым не предлагают
         исключиться, участникам — вернуться) — меню непротиворечиво -->
    <MassActionBar v-if="view === 'staff'" :count="selectedKeys.size" :busy="busy"
                   :can-exclude="auth.can('ROLE_U_CYCLE_PARTICIPANTS') && hasIncludedInSelection"
                   :can-include="auth.can('ROLE_U_CYCLE_PARTICIPANTS') && hasExcludedInSelection"
                   :can-broadcast="auth.can('ROLE_C_CYCLE_BROADCAST') && hasIncludedInSelection"
                   :can-send="auth.can('ROLE_C_PEER_ASSIGNMENT') && hasIncludedInSelection"
                   :send-window="sendWindow" :stage-label="activeStageLabel"
                   @exclude="excludeFrom(selectedIds)"
                   @include="includeBack(excludedSelection)"
                   @notify="notifyTargets = [...selectedIds]"
                   @send="sendTo(selectedIds)"
                   @clear="clearSelection" />

    <!-- масс-уведомление: пресет по стадии или свой текст -->
    <Dialog :visible="notifyTargets !== null" modal
            :header="`Уведомить (${notifyTargets?.length || 0}) — цикл «${cycleLabelOf(cycleId)}»`"
            style="width: 560px" @update:visible="notifyTargets = null">
      <div class="notify-form">
        <div class="notify-who">
          <span class="muted small">Кому:</span>
          <!-- до пяти записей ссылками на карточки, остальное — «Посмотреть все (N)»
               на «Сотрудники» ровно по этим сотрудникам; переход закрывает диалог -->
          <ConfirmDetailsList v-if="notifyTargets" class="notify-details"
                              :details="[staffDetails('', peopleOf(notifyTargets))]"
                              @leave="notifyTargets = null" />
        </div>
        <label>Пресет (по стадии цикла)
          <Select v-model="notifyTemplate" :options="templateOptions"
                    option-label="label" option-value="value" class="w100"
                    placeholder="Выберите шаблон" />
        </label>
        <label v-if="notifyTemplate === 'custom'">Текст
          <Textarea v-model="notifyText" rows="3" class="w100"
                    placeholder="Что сообщить сотрудникам" />
        </label>
        <Button label="Отправить" size="small" :loading="busy"
                :disabled="!notifyTemplate || (notifyTemplate === 'custom' && !notifyText.trim())"
                @click="sendNotify" />
      </div>
    </Dialog>

    <PeerEditDialog v-if="peersFor" :employee-id="peersFor.id"
                    :employee-name="peersFor.full_name" :team="peersFor.org_unit"
                    @close="peersFor = null" />
  </div>
</template>

<script setup lang="ts">
import AppTable from '../components/AppTable.vue'
import OrgUnitTreeSelect from '../components/OrgUnitTreeSelect.vue'
import { computed, h, onMounted, ref, watch, type FunctionalComponent } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import Select from 'primevue/select'
import InputText from 'primevue/inputtext'
import SelectButton from 'primevue/selectbutton'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import MassActionBar from '../components/MassActionBar.vue'
import PeerEditDialog from '../components/PeerEditDialog.vue'
import StaffRowActions from '../components/StaffRowActions.vue'
import { competenciesApi, positionsApi, reviewsApi, staffApi, trackAction } from '../api/endpoints'
import type { QuestionnaireRow } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { useAuth } from '../stores/auth'
import { CYCLE_STAGE_NAMES, isActiveCycle, isSendWindow } from '../domain/cycle'
import { useAppConfirm } from '../composables/useAppConfirm'
import { staffDetails } from '../domain/confirmDetails'
import ConfirmDetailsList from '../components/ConfirmDetailsList.vue'
import { orgSubtreeNames, useOrgUnits } from '../composables/useOrgUnits'
import { useSessionGoals } from '../composables/useSessionGoals'
import { useToast } from 'primevue/usetoast'

const auth = useAuth()
const router = useRouter()
const route = useRoute()
const toast = useToast()
const confirmDialog = useAppConfirm()
const rows = ref<any[]>([])
const baseRows = ref<any[]>([])
/** Список по ссылке (?ids=1,2,3 — из модалок, где полный список скрыт за
    ссылкой): ограничивает таблицу, остальные фильтры не трогает; снимается
    «Показать всех». Состояние живёт в адресе — переживает обновление. */
const linkIds = computed<Set<number>>(() => new Set(
  String(route.query.ids || '').split(',').map(Number).filter((n) => n > 0)))
function clearLinkIds() {
  const { ids: _dropped, ...query } = route.query
  void router.replace({ path: route.path, query })
}
/** Фильтр должности (?position=<id> — из колонки «Сотрудников» таблицы должностей):
 *  уходит в API параметром position_id; сервер отвечает 422, если должности нет. */
const positionId = computed(() => {
  const id = Number(route.query.position)
  return Number.isInteger(id) && id > 0 ? id : 0
})
const positionName = ref('')
async function loadPositionName() {
  try {
    const all = await positionsApi.list()
    positionName.value = all.find((p) => p.id === positionId.value)?.name ?? ''
  } catch { positionName.value = '' } // имя может не читаться — пометка назовёт #id
}
/** снятие фильтра: адрес без ?position=, затем перечитанный список (уже без параметра) */
async function clearPosition() {
  const { position: _dropped, ...query } = route.query
  await router.replace({ path: route.path, query })
  positionName.value = ''
  await load()
}
/** Выбор по ключам (AppTable): переживает фильтр поиска/специализации/грейда. */
const selectedKeys = ref<Set<string>>(new Set())
const selectedIds = computed(() => [...selectedKeys.value].map(Number))

function toggleKey(key: string) {
  const next = new Set(selectedKeys.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  selectedKeys.value = next
}
function toggleAll(checked: boolean) {
  const next = new Set(selectedKeys.value)
  for (const e of rows.value) {
    const key = String(e.id)
    if (checked) next.add(key)
    else next.delete(key)
  }
  selectedKeys.value = next
}
function clearSelection() { selectedKeys.value = new Set() }
const q = ref('')
const group = ref<string | null>(null)
const grade = ref<string | null>(null)
const unitId = ref<number | null>(null)
// руководителю сразу показываем ПОДЧИНЁННЫХ (боль заказчика 17.11: «как найти
// своих»); переключатель в фильтрах возвращает всех
const mineOnly = ref(false)
// фильтр «можно запустить» (change 3, 3.5): только непротиворечащие правилам
const startableOnly = ref(false)
const peersFor = ref<any>(null)
const busy = ref(false)
const notifyTargets = ref<number[] | null>(null)
const notifyTemplate = ref('')
const notifyText = ref('')
const groups = ['backend', 'frontend', 'qa', 'ios', 'android', 'devops', 'management', 'other']
const grades = ['Стажёр', 'Младший', 'Основной 1', 'Основной 2', 'Старший 1', 'Старший 2', 'Ведущий 1', 'Ведущий 2', 'Ключевой 1', 'Ключевой 2']

const groupLabels: Record<string, string> = {
  backend: 'бэкенд', frontend: 'фронтенд', qa: 'QA', ios: 'iOS', android: 'Android',
  devops: 'DevOps', management: 'менеджмент', other: 'другое',
}
function groupLabel(g: string): string { return groupLabels[g] || g }

// --- контекст цикла ---
const canManageCycle = computed(() =>
  auth.can('ROLE_U_CYCLE_PARTICIPANTS') || auth.can('ROLE_C_CYCLE'))
/** фильтр запуска — руклям/админам (кто вправе запускать ассесменты) */
const canLaunchAssessment = computed(() =>
  auth.me?.has_subordinates || auth.can('ROLE_U_COMPETENCY_REASSESSMENT'))
const cycles = ref<any[]>([])
const cycleId = ref<number | null>(null)
const excludedIds = ref<Set<number>>(new Set())
const participantFilter = ref<'included' | 'excluded' | 'all'>('included')
const pfOptions = [
  { label: 'В цикле', value: 'included' },
  { label: 'Исключены', value: 'excluded' },
  { label: 'Все', value: 'all' },
]
const cycleOptions = computed(() =>
  cycles.value.map((c) => ({ id: c.id, label: `${c.name} · ${CYCLE_STAGE_NAMES[c.stage] || c.stage}` })))
const cycleLabelOf = (id: number | null) =>
  cycles.value.find((c) => c.id === id)?.name || ''
/** сотрудники для модалки: имя — из кадрового списка страницы (общий блок
 *  «детали»: карточка — переходом, полный список — ссылкой на «Сотрудники») */
function peopleOf(ids: number[]): { id: number; name: string | undefined }[] {
  return ids.map((id) => ({ id, name: baseRows.value.find((e: any) => e.id === id)?.full_name }))
}

const templateOptions = computed(() => {
  const stage = cycles.value.find((c) => c.id === cycleId.value)?.stage
  const byStage: Record<string, string> = {
    'self-review': 'self-review-reminder',
    'peer-review': 'peer-review-reminder',
    'leader-assessment': 'leader-assessment-reminder',
    calibration: 'calibration-reminder',
    decision: 'decision-reminder',
  }
  const preset = byStage[stage || '']
  return [
    ...(preset ? [{ label: `Умный пресет стадии (${CYCLE_STAGE_NAMES[stage || ''] || stage})`, value: preset }] : []),
    { label: 'Свой текст', value: 'custom' },
  ]
})

const activeStage = ref('')
const activeStageLabel = computed(() => CYCLE_STAGE_NAMES[activeStage.value] || activeStage.value || '—')
const sendWindow = computed(() => isSendWindow(activeStage.value))


// для масс-возврата берём только реально исключённых из выбранных
const excludedSelection = computed(() =>
  selectedIds.value.filter((id) => excludedIds.value.has(id)))

// контекст панели: состав выбора (факт) развязан с правами (каждое действие — своё право)
const hasIncludedInSelection = computed(() =>
  !!cycleId.value && selectedIds.value.some((id) => !excludedIds.value.has(id)))
const hasExcludedInSelection = computed(() =>
  !!cycleId.value && selectedIds.value.some((id) => excludedIds.value.has(id)))

let timer: number | undefined
function debounced() { clearTimeout(timer); timer = window.setTimeout(load, 300) }

onMounted(async () => {
  // по ссылке (ids и должность) — без режима «моих»: иначе связанные сотрудники
  // скрыты фильтром, а при position_id сервер охват и вовсе игнорирует — чекбокс врал бы
  if (auth.me?.has_subordinates && !linkIds.value.size && !positionId.value) mineOnly.value = true
  if (positionId.value) void loadPositionName()
  refreshActiveStage(); loadCycles(); load()
})

async function refreshActiveStage() {
  const cs = await reviewsApi.cycles()
  const c = cs.find((x) => isActiveCycle(x.stage))
  activeStage.value = c?.stage || ''
}

async function loadCycles() {
  cycles.value = await reviewsApi.cycles()
  cycleId.value = cycles.value.find(
    (c) => isActiveCycle(c.stage))?.id || null
  if (cycleId.value) await reloadParticipants()
}

// --- режим «Анкеты ассесментов» (перенесён из хаба «Оценки»): руководитель видит
//     подчинённых, админ — всех; фильтры общие с разделом + команда и состояние ---
type SideState = QuestionnaireRow['sides'][number]
const view = ref<'staff' | 'anketas'>('staff')
const viewOptions = [{ label: 'Сотрудники', value: 'staff' },
                     { label: 'Анкеты ассесментов', value: 'anketas' }]
const canSeeQuestionnaires = computed(() =>
  !!auth.me?.has_subordinates || auth.can('ROLE_U_COMPETENCY_REASSESSMENT'))
const anketas = ref<QuestionnaireRow[]>([])
const anketaState = ref<'todo' | 'approval' | 'all'>('all')
const anketaStateOptions = [
  { label: 'Требует действий', value: 'todo' },
  { label: 'На утверждении', value: 'approval' },
  { label: 'Все состояния', value: 'all' },
]
/** названия целей — из API: интерфейс своего словаря не хранит (change
 *  competency-wave-followups) */
const { goalLabel, ensure: loadGoals } = useSessionGoals()
void loadGoals()
/** колонки типов оценок — по данным (hard, soft, … в порядке появления) */
const anketaTypes = computed(() => {
  const out: string[] = []
  for (const r of anketas.value) {
    for (const sd of r.sides) {
      if (sd.role === 'manager' && sd.type_code && !out.includes(sd.type_code)) out.push(sd.type_code)
    }
  }
  return out
})
/** анкеты приходят без id подразделения — выбранный узел действует по названиям
 *  поддерева (строка любой командой внутри него) */
const { units } = useOrgUnits()
const unitNames = computed(() => orgSubtreeNames(units.value, unitId.value))
const anketaRows = computed(() => {
  const needle = q.value.trim().toLowerCase()
  return anketas.value.filter((r) => {
    if (needle && !r.employee.name.toLowerCase().includes(needle)) return false
    if (group.value && r.employee.functional_group !== group.value) return false
    if (grade.value && r.employee.grade !== grade.value) return false
    if (unitNames.value && !unitNames.value.has(r.employee.org_unit || '')) return false
    if (anketaState.value === 'todo' && r.status !== 'open') return false
    if (anketaState.value === 'approval' && r.status !== 'pending_approval') return false
    return true
  // поля для сортировки сторон («N из M» — по закрытым пунктам; нет стороны — вперёд)
  }).map((r) => ({
    ...r,
    self_covered: sideCovered(r.sides.find((x) => x.role === 'self')),
    ...Object.fromEntries(r.sides
      .filter((x) => x.role === 'manager' && x.type_code)
      .map((x) => [`covered_${x.type_code}`, sideCovered(x)])),
  }))
})
function sideCovered(sd?: SideState): number { return sd ? sd.covered : -1 }
/** сторона анкеты: «Подтверждена» либо «N из M» (ноль — подсвечен) и «возвращена» */
const AnketaSideCell: FunctionalComponent<{ side?: SideState }> = (props) => {
  const sd = props.side
  if (!sd) return h('span', { class: 'muted' }, '—')
  if (sd.status === 'submitted') return h(Tag, { value: 'Подтверждена', severity: 'success' })
  return h('span', { class: sd.covered ? '' : 'side-empty', 'data-testid': 'anketa-progress' }, [
    `${sd.covered} из ${sd.total}`,
    sd.returned ? h('span', { class: 'muted side-note' }, ' · возвращена') : null,
  ])
}
function onViewChange() { clearSelection() }

const canSeeParticipants = computed(() =>
  auth.can('ROLE_U_CYCLE_PARTICIPANTS') || auth.can('ROLE_C_CYCLE_BROADCAST'))

async function reloadParticipants() {
  if (!cycleId.value || !canSeeParticipants.value) return
  const info = await reviewsApi.participants(cycleId.value)
  excludedIds.value = new Set(info.excluded.map((x) => x.employee_id))
  applyParticipantFilter()
}

function onCycleChange() {
  clearSelection()
  excludedIds.value = new Set()
  participantFilter.value = 'included'
  reloadParticipants()
}

function applyParticipantFilter() {
  let list = baseRows.value
  if (cycleId.value && participantFilter.value !== 'all') {
    list = list.filter((e: any) =>
      participantFilter.value === 'excluded'
        ? excludedIds.value.has(e.id)
        : !excludedIds.value.has(e.id))
  }
  // ограничение по ссылке — поверх остальных фильтров, их не меняет
  rows.value = linkIds.value.size ? list.filter((e: any) => linkIds.value.has(e.id)) : list
}
watch(linkIds, applyParticipantFilter)

async function load() {
  const params: any = {}
  if (q.value) params.q = q.value
  if (group.value) params.functional_group = group.value
  if (grade.value) params.grade = grade.value
  if (unitId.value) params.org_unit_id = unitId.value
  if (positionId.value) params.position_id = positionId.value
  if (mineOnly.value) params.scope = 'mine'
  if (startableOnly.value) params.can_start_assessment = true
  baseRows.value = await staffApi.listEmployees(
    canManageCycle.value ? { ...params, scope: 'all' } : params)
  applyParticipantFilter()
  anketas.value = canSeeQuestionnaires.value
    ? await competenciesApi.questionnaires().catch(() => []) : []
}

function openCard(e: any) {
  router.push(`/staff/${e.id}`)
}

// --- действия: единые для одиночного и массового (fixes8) ---
async function toggleCycleFor(e: any) {
  if (!cycleId.value) return
  if (excludedIds.value.has(e.id)) await includeBack([e.id])
  else await excludeFrom([e.id])
}

async function excludeFrom(ids: number[]) {
  if (!cycleId.value || !ids.length) return
  // подтверждение в модалке: ОК — причина (можно пустую), Отмена — ничего не делаем
  const note = await confirmDialog.ask({
    header: `Исключить из цикла «${cycleLabelOf(cycleId.value)}»`,
    message: 'Исключённые не будут участвовать в ревью, пока их не вернут.',
    details: [staffDetails('Кого:', peopleOf(ids))],
    inputLabel: 'Причина (необязательно)',
    inputPlaceholder: 'Например: новичок, вне цикла',
    okLabel: 'Исключить',
    danger: true,
  })
  if (note === null) return
  await reviewsApi.excludeParticipants(cycleId.value, ids, note)
  trackAction('/staff', { action: 'cycle-exclude', cycle_id: cycleId.value, count: ids.length })
  toast.add({ severity: 'success', summary: `Исключено: ${ids.length}`, life: 4000 })
  clearSelection()
  await reloadParticipants()
}

async function includeBack(ids: number[]) {
  if (!cycleId.value || !ids.length) return
  const r = await reviewsApi.includeParticipants(cycleId.value, ids)
  trackAction('/staff', { action: 'cycle-include', cycle_id: cycleId.value, count: ids.length })
  toast.add({ severity: 'success', summary: `Возвращено: ${r.included}`, life: 4000 })
  clearSelection()
  await reloadParticipants()
}

async function sendTo(ids: number[]) {
  // окно стадий проверяем ДО подтверждения: не предлагаем невозможное
  const cycle = cycles.value.find(
    (c) => isActiveCycle(c.stage))
  if (!cycle) {
    toast.add({ severity: 'warn', summary: 'Нет активного цикла', life: 6000 })
    return
  }
  if (!isSendWindow(cycle.stage)) {
    toast.add({
      severity: 'warn', life: 8000,
      summary: `Отправка закрыта стадией «${CYCLE_STAGE_NAMES[cycle.stage] || cycle.stage}»`,
      detail: 'Задания рассылаются на стадиях сбора ачивок / оценок пиров / предоценок',
    })
    return
  }
  const ok = await confirmDialog.ask({
    header: 'Отправить задания на оценку',
    message: 'По итоговому набору пиров каждого: новые пиры получат задания, ' +
      'несдавшим придёт повторное уведомление; уже отправленные оценки не затрагиваются.',
    details: [staffDetails('Кому (оцениваемые):', peopleOf(ids))],
    okLabel: 'Отправить',
  })
  if (ok === null) return
  busy.value = true
  try {
    const r = await reviewsApi.sendAssignments({
      cycle_id: cycle.id, employee_ids: ids,
    })
    window.dispatchEvent(new Event('prtool:refresh-unread'))
    trackAction('/staff', { action: 'send-assignments', cycle_id: cycle.id, count: ids.length })
    toast.add({
      severity: 'success', life: 6000,
      summary: `Заданий создано: ${r.created}, уведомлено: ${r.notified} (цикл «${cycle.name}»)`,
    })
    clearSelection()
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Ошибка', detail: errMsg(e), life: 8000 })
  } finally { busy.value = false }
}

async function sendNotify() {
  if (!cycleId.value || !notifyTemplate.value || !notifyTargets.value?.length) return
  busy.value = true
  try {
    const r = await reviewsApi.broadcast(cycleId.value, {
      employee_ids: notifyTargets.value,
      template: notifyTemplate.value,
      text: notifyText.value,
    })
    trackAction('/staff', { action: 'broadcast', cycle_id: cycleId.value,
      template: notifyTemplate.value, sent: r.sent })
    window.dispatchEvent(new Event('prtool:refresh-unread'))
    toast.add({ severity: 'success', summary: `Уведомление отправлено (${r.sent})`, life: 4000 })
    notifyTargets.value = null
    notifyText.value = ''
    notifyTemplate.value = ''
    clearSelection()
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Ошибка', detail: errMsg(e), life: 8000 })
  } finally { busy.value = false }
}
</script>

<style scoped>
.head-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 10px; flex-wrap: wrap; }
/* пометка «список по ссылке» — как фильтр-шапка, но без рамки: одна строка */
.link-note { display: flex; align-items: center; gap: 6px; margin: -4px 0 10px;
  font-size: 0.85rem; color: var(--t-text-muted); }
.side-empty { color: var(--t-warn); font-weight: 600; }
.side-note { font-weight: 400; }
.tag-gap { margin-left: 6px; }
.mine-toggle { display: flex; align-items: center; gap: 6px; font-size: 0.88rem; cursor: pointer; white-space: nowrap; }
/* fixes9: панель масс-действий не перекрывает пагинацию */
.has-mass-bar { padding-bottom: 120px; }
.notify-form { display: flex; flex-direction: column; gap: 10px; }
.notify-who { display: flex; flex-direction: column; gap: 2px; }
.notify-details { flex: 1; min-width: 0; }
.notify-form label { display: flex; flex-direction: column; gap: 5px; font-size: 0.85rem; }
.w100 { width: 100%; box-sizing: border-box; }
/* узкий экран (openspec: adaptive-layout): селект цикла занимает доступную ширину,
   а не фиксированные 230 px (инлайн min-width перебивается важно) */
@media (max-width: 800px) {
  .head-row :deep(.p-select) { min-width: min(100%, 230px) !important; }
}
</style>
