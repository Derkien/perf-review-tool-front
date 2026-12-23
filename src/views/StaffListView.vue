<template>
  <div class="page" :class="{ 'has-mass-bar': selectedKeys.size > 0 }">
    <h1 style="margin:0">Сотрудники</h1>

    <AppTable attention-exempt="справочник: сотрудники — кадровый реестр, у строки нет «закрыто»"
              :value="rows" size="small" row-key="id" table-testid="staff"
              :selected-keys="selectedKeys" scrollable stripedRows
              @toggle-key="toggleKey" @toggle-all="toggleAll">
      <!-- фильтры — в блоке фильтров своей таблицы, и только там (docs/standards/02-TABLES):
           по всем кадровым параметрам списка (приёмка 20.12: пометок и «Показать всех»
           над таблицей не делать — заказчик: «Выведи эти фильтры именно туда, в таблицу
           к фильтрам») -->
      <template #filters>
        <!-- список по ссылке из модалки (?ids=…): значение, пришедшее ссылкой, — чипом
             со снятием в блоке фильтров, а не строкой над таблицей -->
        <span v-if="linkIds.size" class="value-chip" data-testid="staff-link-note">
          По ссылке — показано {{ rows.length }} из {{ linkIds.size }}
          <i class="pi pi-times" role="button" tabindex="0" aria-label="Показать всех"
             v-tooltip.top="'Показать всех сотрудников'" data-testid="staff-link-clear"
             @click="clearLinkIds" @keydown.enter="clearLinkIds" />
        </span>
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="q" placeholder="Поиск по ФИО / email" size="small"
                     class="w100" data-testid="staff-q" @input="debounced" />
        </span>
        <!-- цикл: фильтр участников, а не предвыбранный контекст (приёмка 23.12:
             переход из справочника не должен включать цикл) -->
        <Select v-if="canManageCycle" v-model="cycleId" :options="cycleOptions"
                option-label="label" option-value="id" placeholder="Цикл" size="small"
                show-clear class="f-field wide" data-testid="staff-cycle-filter"
                @change="onCycleChange" />
        <SelectButton v-if="cycleId && canSeeParticipants" v-model="participantFilter"
                      :options="pfOptions" option-label="label" option-value="value" size="small"
                      data-testid="participant-filter" @change="applyParticipantFilter" />
        <!-- должность (?position=<id> из колонки «Сотрудников») и должность АМТ
             (?amt=<id>): значение приходит из адреса и живёт в нём — переживает
             обновление, снимается крестиком селекта (Т5); перечитывает список
             watcher адреса — здесь без @change, иначе запрос уходит дважды -->
        <Select v-model="positionFilter" :options="positionOptions" option-label="name"
                option-value="id" placeholder="Должность" size="small" show-clear
                class="f-field wide" data-testid="staff-position-filter" />
        <Select v-model="amtFilter" :options="amtOptions" option-label="label"
                option-value="id" placeholder="Должность АМТ" size="small" show-clear
                class="f-field" data-testid="staff-amt-filter" />
        <Select v-model="managerId" :options="managerOptions" option-label="label"
                option-value="value" placeholder="Руководитель" size="small" show-clear
                class="f-field" data-testid="staff-manager-filter" @change="load" />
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
               v-tooltip.top="{ value: 'Только те, кому доступен запуск ассесмента\n\nНет сессии в работе или на утверждении\nИстёк мин-период', class: 'tip-wide' }">
          <Checkbox v-model="startableOnly" :binary="true" data-testid="startable-filter"
                    @update:model-value="load" /> можно запустить
        </label>
        <label class="mine-toggle"
               v-tooltip.top="{ value: 'Только те, у кого ассесмент запущен\n\nСессия в работе или на утверждении', class: 'tip-wide' }">
          <Checkbox v-model="openAssessmentOnly" :binary="true" data-testid="open-assessment-filter"
                    @update:model-value="load" /> есть запущенный ассесмент
        </label>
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

    <!-- плавающая панель: кнопки по составу выбранных (исключённым не предлагают
         исключиться, участникам — вернуться) — меню непротиворечиво -->
    <MassActionBar :count="selectedKeys.size" :busy="busy"
                   :can-exclude="auth.can('ROLE_U_CYCLE_PARTICIPANTS') && hasIncludedInSelection"
                   :can-include="auth.can('ROLE_U_CYCLE_PARTICIPANTS') && hasExcludedInSelection"
                   :can-broadcast="auth.can('ROLE_C_CYCLE_BROADCAST') && hasIncludedInSelection"
                   :can-send="auth.can('ROLE_C_PEER_ASSIGNMENT') && hasIncludedInSelection"
                   :send-window="sendWindow" :stage="activeStage"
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

    <!-- исключение из цикла — с причиной (Ф6): тот же справочник и окно, что
         на карточке цикла, один путь на обе точки входа -->
    <ReasonDialog v-model:visible="excludeVisible" header="Исключить из цикла"
                  dict-code="cycle-exclude-reason" confirm-label="Исключить"
                  test-id="staff-exclude-reason-dialog" :busy="busyExclude"
                  @confirm="confirmExclude">
      <p class="muted small" style="margin:0">
        Кого: {{ excludeNames || '—' }}. Исключённые не будут участвовать в ревью,
        пока их не вернут.
      </p>
    </ReasonDialog>
  </div>
</template>

<script setup lang="ts">
import AppTable from '../components/AppTable.vue'
import OrgUnitTreeSelect from '../components/OrgUnitTreeSelect.vue'
import { computed, onMounted, ref, watch } from 'vue'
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
import ReasonDialog from '../components/ReasonDialog.vue'
import StaffRowActions from '../components/StaffRowActions.vue'
import { amtApi, positionsApi, reviewsApi, staffApi, trackAction } from '../api/endpoints'
import type { PositionOut } from '../api/endpoints'
import { useAuth } from '../stores/auth'
import { CYCLE_STAGE_NAMES, isActiveCycle, isSendWindow, sendWindowClosedReason } from '../domain/cycle'
import { useAppConfirm } from '../composables/useAppConfirm'
import { staffDetails } from '../domain/confirmDetails'
import ConfirmDetailsList from '../components/ConfirmDetailsList.vue'
import { useOrgUnits } from '../composables/useOrgUnits'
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
/** Фильтры должности (?position=<id> — из колонки «Сотрудников» таблицы должностей)
 *  и должности АМТ (?amt=<id> — из колонки «Должностей» таблицы АМТ): живут в адресе
 *  — переживают обновление, снимаются крестиком селекта; уходит в API параметрами
 *  position_id / amt_code_id; сервер отвечает 422, если значения нет. */
function filterFromQuery(key: string) {
  const id = Number(route.query[key])
  return Number.isInteger(id) && id > 0 ? id : null
}
function setQueryFilter(key: string, value: number | null) {
  const { [key]: _dropped, ...query } = route.query
  if (value !== null) query[key] = String(value)
  void router.replace({ path: route.path, query })
}
const positionFilter = computed<number | null>({
  get: () => filterFromQuery('position'),
  set: (v) => setQueryFilter('position', v),
})
const amtFilter = computed<number | null>({
  get: () => filterFromQuery('amt'),
  set: (v) => setQueryFilter('amt', v),
})
// фильтры пришедшие ссылкой применяются и при смене адреса без перемонтирования
watch(() => route.query.position, () => { void load() })
watch(() => route.query.amt, () => { void load() })

/** варианты «Должность» — справочник должностей; «Должность АМТ» — справочник АМТ */
const positionsList = ref<PositionOut[]>([])
const amtCodes = ref<{ id: number; code: string; activity: string }[]>([])
const positionOptions = computed(() => positionsList.value)
const amtOptions = computed(() =>
  amtCodes.value.map((c) => ({ label: `${c.code} — ${c.activity}`, id: c.id })))
/** варианты «Руководитель» — руководители подразделений (кадровая книга) */
const managerId = ref<number | null>(null)
const { units } = useOrgUnits()
const managerOptions = computed(() => {
  const seen = new Set<number>()
  return units.value
    .filter((u) => u.head_employee_id != null && u.head_name
             && !seen.has(u.head_employee_id) && seen.add(u.head_employee_id))
    .sort((a, b) => (a.head_name || '').localeCompare(b.head_name || '', 'ru'))
    .map((u) => ({ label: u.head_name || '', value: u.head_employee_id as number }))
})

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
// своих»); переключатель в фильтрах возвращает всех; по ссылке с фильтром должности
// или АМТ — без «моих»: иначе связанные сотрудники скрыты фильтром
const mineOnly = ref(false)
// фильтр «можно запустить» (change 3, 3.5): только непротиворечащие правилам
const startableOnly = ref(false)
// фильтр «есть запущенный ассесмент» (приёмка 23.12): сессия в работе или на утверждении
const openAssessmentOnly = ref(false)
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

// --- контекст цикла: фильтр, а не предвыбранный контекст (приёмка 23.12) ---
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

/** цикл массовых действий и окна рассылки — выбранный в фильтре; без фильтра (рукль без
 *  права управления циклом) — первый активный. 22.12: окно считалось от первого активного
 *  и при выбранном цикле — подсказка и отправка говорили про другой цикл */
const actionCycle = computed(() =>
  cycles.value.find((c) => c.id === cycleId.value) ?? cycles.value.find((c) => isActiveCycle(c.stage)))
const activeStage = computed(() => actionCycle.value?.stage || '')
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
  if (auth.me?.has_subordinates && !linkIds.value.size
      && !positionFilter.value && !amtFilter.value) mineOnly.value = true
  loadCycles(); void load()
  void positionsApi.list().then((all) => { positionsList.value = all }).catch(() => undefined)
  void amtApi.codes().then((codes) => { amtCodes.value = codes }).catch(() => undefined)
})

/** цикл — только фильтр по выбору пользователя; без предвыбранного активного
 *  (приёмка 23.12: «предвыбран цикл — это неверно») */
async function loadCycles() {
  cycles.value = await reviewsApi.cycles()
}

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
  if (cycleId.value) void reloadParticipants()
  else applyParticipantFilter()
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
  if (positionFilter.value) params.position_id = positionFilter.value
  if (amtFilter.value) params.amt_code_id = amtFilter.value
  if (managerId.value) params.manager_id = managerId.value
  if (openAssessmentOnly.value) params.has_open_assessment = true
  if (mineOnly.value) params.scope = 'mine'
  if (startableOnly.value) params.can_start_assessment = true
  baseRows.value = await staffApi.listEmployees(
    canManageCycle.value ? { ...params, scope: 'all' } : params)
  applyParticipantFilter()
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

/** исключение из цикла — с причиной (Ф6): модалка причины на подготовке,
 *  запрос уходит только с пресетом; кого затронет — в слоте окна */
const excludeVisible = ref(false)
const busyExclude = ref(false)
const excludeIds = ref<number[]>([])
const excludeNames = computed(() =>
  peopleOf(excludeIds.value).map((p) => p.name).join(', '))

function excludeFrom(ids: number[]) {
  if (!cycleId.value || !ids.length) return
  excludeIds.value = ids
  excludeVisible.value = true
}

async function confirmExclude({ reason, comment }: { reason: string; comment: string }) {
  if (!cycleId.value || !excludeIds.value.length) return
  busyExclude.value = true
  try {
    await reviewsApi.excludeParticipants(cycleId.value, excludeIds.value, reason, comment)
    trackAction('/staff', { action: 'cycle-exclude', cycle_id: cycleId.value,
                            count: excludeIds.value.length })
    toast.add({ severity: 'success', summary: `Исключено: ${excludeIds.value.length}`, life: 4000 })
    excludeVisible.value = false
    clearSelection()
    await reloadParticipants()
  } catch { /* отказ API тостит глобальный канал */ } finally { busyExclude.value = false }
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
  const cycle = actionCycle.value
  if (!cycle) {
    toast.add({ severity: 'warn', summary: 'Нет активного цикла', life: 6000 })
    return
  }
  if (!isSendWindow(cycle.stage)) {
    toast.add({
      severity: 'warn', life: 8000,
      summary: `Отправить не вышло: ${sendWindowClosedReason(cycle.stage)}`,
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
  } catch {
    // raise уже показал ошибку — вторым каналом не дублируем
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
  } catch {
    // raise уже показал ошибку — вторым каналом не дублируем
  } finally { busy.value = false }
}
</script>

<style scoped>
.mine-toggle { display: flex; align-items: center; gap: 6px; font-size: 0.88rem; cursor: pointer; white-space: nowrap; }
/* fixes9: панель масс-действий не перекрывает пагинацию */
.has-mass-bar { padding-bottom: 120px; }
.notify-form { display: flex; flex-direction: column; gap: 10px; }
.notify-who { display: flex; flex-direction: column; gap: 2px; }
.notify-details { flex: 1; min-width: 0; }
.notify-form label { display: flex; flex-direction: column; gap: 5px; font-size: 0.85rem; }
.w100 { width: 100%; box-sizing: border-box; }
</style>
