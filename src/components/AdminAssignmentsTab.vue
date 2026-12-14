<template>
  <AssignmentGuide v-if="!embedded" />
  <div class="head-row">
    <h2 style="margin:0">{{ embedded ? 'Задания запуска' : 'Реестр заданий' }}</h2>
    <Button icon="pi pi-refresh" text rounded size="small" aria-label="Обновить"
            v-tooltip.top="'Перезагрузить реестр'" @click="load" />
  </div>

  <div class="filter-bar">
    <Select v-model="kind" :options="KIND_OPTIONS" option-label="label" option-value="value"
            placeholder="Тип" size="small" show-clear class="filter-field" data-testid="filter-kind"
            @change="reload" />
    <Select v-model="status" :options="STATUS_OPTIONS" option-label="label" option-value="value"
            placeholder="Статус" size="small" show-clear class="filter-field" data-testid="filter-status"
            @change="reload" />
    <span class="filter-field grow">
      <i class="pi pi-search" />
      <InputText v-model="q" placeholder="Исполнитель (ФИО)" size="small" class="w100"
                 data-testid="filter-q" @input="debounced" />
    </span>
    <!-- в карточке запуска запуск задан карточкой — поля выбора запуска нет -->
    <InputNumber v-if="!embedded" v-model="launchId" placeholder="Запуск #" size="small" class="filter-field"
                 data-testid="filter-launch" input-id="filter-launch" @update:model-value="reload" />
    <label class="mine-toggle">
      <Checkbox v-model="overdueOnly" :binary="true" data-testid="filter-overdue" @update:model-value="reload" />
      только просроченные
    </label>
  </div>

  <AppTable :value="items" size="small" stripedRows row-key="id" table-testid="assignments"
             :selected-keys="selectedKeys" :loading="loading"
             @toggle-key="toggleKey" @toggle-all="toggleAll"
             lazy :rows="pageSize" :paginator="total > pageSize" :total-records="total"
             :first="(page - 1) * pageSize"
             @page="onPage($event.page + 1)" data-testid="assignments-table">
    <Column header="Тип">
      <template #body="{ data: a }">{{ a.kind_title }}</template>
    </Column>
    <Column :header="peer ? 'Кто оценивает' : 'Исполнитель'">
      <template #body="{ data: a }">
        {{ a.assignee?.name || `#${a.assignee?.id}` }}
        <!-- роль оценивающего в запуске оценки коллег -->
        <div v-if="peer && assessorRole(a)" class="muted small" data-testid="assignment-role">
          {{ assessorRole(a) }}
        </div>
      </template>
    </Column>
    <Column :header="peer ? 'Кого оценивают' : 'Объект'">
      <template #body="{ data: a }">
        <span v-if="a.subject?.id" class="ulink" role="link" data-testid="subject-link"
              @click="$router.push(`/staff/${a.subject.id}`)">{{ a.subject.name }}</span>
        <span v-else class="muted">—</span>
      </template>
    </Column>
    <Column header="Статус" style="min-width: 250px">
      <template #body="{ data: a }">
        <Tag :value="STATUS_LABEL[a.status] || a.status"
             :severity="a.status === 'done' ? 'success' : a.status === 'cancelled' ? 'secondary' : 'info'" />
        <!-- чего ждёт открытое задание и почему — причина бэкенда -->
        <div v-if="a.blocked_reason" class="muted small" data-testid="assignment-waiting">
          ждёт: {{ a.blocked_reason }}
        </div>
      </template>
    </Column>
    <Column header="Срок">
      <template #body="{ data: a }">
        <span>{{ a.due_date || '—' }}</span>
        <Tag v-if="a.overdue" value="просрочено" severity="danger" style="margin-left: 6px" />
      </template>
    </Column>
    <Column v-if="!embedded" header="Запуск">
      <template #body="{ data: a }">
        <router-link v-if="a.launch_id" :to="`/admin/reassessment/${a.launch_id}`" class="ulink"
                     :data-testid="`assignment-launch-${a.id}`">#{{ a.launch_id }}</router-link>
        <span v-else class="muted">—</span>
      </template>
    </Column>
    <Column header="Обновлено">
      <template #body="{ data: a }">
        <span class="wf-nowrap">
          {{ a.done_at || a.created_at ? new Date(a.done_at || a.created_at!).toLocaleString('ru') : '' }}
        </span>
      </template>
    </Column>
    <Column header="Действия" style="width: 200px">
      <template #body="{ data: a }">
        <AssignmentRowActions :assignment="a" @cancel="cancelOne(a)" @remind="remindOne(a)"
                              @force-close="(m) => forceClose(a, m)" />
      </template>
    </Column>
  </AppTable>

  <!-- масс-действия — единый MassActionBar (тёмная панель внизу); применимы только
       открытые из выбранных (lazy-страница: ключи вне страницы неактуальны) -->
  <MassActionBar :count="selectedKeys.size" :busy="busy" @clear="clearSelection">
    <span v-if="applicable.length !== selectedKeys.size" class="mass-note">
      применимы: {{ applicable.length }}
    </span>
    <Button icon="pi pi-bell" label="Напомнить" size="small" severity="info" text
            :disabled="!applicable.length" :loading="busy"
            v-tooltip.top="'Отправить напоминание выбранным'" data-testid="bulk-remind"
            @click="bulk('remind')" />
    <Button icon="pi pi-ban" label="Отменить" size="small" severity="danger" text
            :disabled="!applicable.length" :loading="busy"
            v-tooltip.top="'Отменить выбранные открытые задания'" data-testid="bulk-cancel"
            @click="bulk('cancel')" />
  </MassActionBar>
</template>

<script setup lang="ts">
// shortcut: сортировка DataTable — в пределах загруженной страницы (сервер отдаёт по id desc)
import AppTable from './AppTable.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Column from 'primevue/column'
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { useToast } from 'primevue/usetoast'
import AssignmentGuide from './AssignmentGuide.vue'
import MassActionBar from './MassActionBar.vue'
import AssignmentRowActions from './AssignmentRowActions.vue'
import { adminAssignmentsApi, reassessmentApi, type AssignmentDto,
  type AssignmentProgressMatrix } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'

/** В карточке запуска таблица встроена составом запуска оценки коллег: запуск
 *  задаёт карточка, заголовки называют «кто кого оценивает» (change assessment-launch-linkage) */
const props = defineProps<{ embedded?: boolean; launchId?: number; peer?: boolean }>()

const router = useRouter()
const route = useRoute()
const toast = useToast()
const confirmDialog = useAppConfirm()

const KIND_OPTIONS = [
  { label: 'Самооценка компетенций', value: 'competency-self' },
  { label: 'Оценка подчинённых', value: 'competency-manager' },
  { label: 'Селф-ревью', value: 'self-review' },
  { label: 'Оценка коллеги', value: 'peer-review' },
]
const STATUS_OPTIONS = [
  { label: 'открыто (ждёт)', value: 'pending' },
  { label: 'открыто (уведомлено)', value: 'notified' },
  { label: 'выполнено', value: 'done' },
  { label: 'отменено', value: 'cancelled' },
]
const STATUS_LABEL: Record<string, string> = {
  pending: 'ждёт', notified: 'уведомлено', done: 'выполнено', cancelled: 'отменено',
}

const kind = ref<string | null>(null)
const status = ref<string | null>(null)
const q = ref('')
const launchId = ref<number | null>(null)
const overdueOnly = ref(false)

/** роль оценивающего в задании оценки коллег (context.assessor_role) */
function assessorRole(a: AssignmentDto): string | null {
  const role = a.context?.assessor_role
  return ({ 'line-manager': 'линейный руководитель',
            'functional-manager': 'функциональный руководитель' } as Record<string, string>)[String(role)] || null
}
const items = ref<AssignmentDto[]>([])
/** Выбор по ключам (AppTable); lazy-режим: после загрузки страницы оставляем
 *  только ключи актуальной страницы (семантика прежнего v-model). */
const selectedKeys = ref<Set<string>>(new Set())

function toggleKey(key: string) {
  const next = new Set(selectedKeys.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  selectedKeys.value = next
}
function toggleAll(checked: boolean) {
  const next = new Set(selectedKeys.value)
  for (const a of items.value) {
    const key = String(a.id)
    if (checked) next.add(key)
    else next.delete(key)
  }
  selectedKeys.value = next
}
function clearSelection() { selectedKeys.value = new Set() }
const total = ref(0)
const page = ref(1)
const pageSize = 50
const loading = ref(false)
const busy = ref(false)

const isOpen = (a: AssignmentDto) => ['pending', 'notified'].includes(a.status)
/** сообщение об отмене называет и отменённые сессии — иначе блок сессии в карточке
 *  исчез бы без объяснения */
const sessionsNote = (ids: number[] | undefined) => !ids?.length ? ''
  : ` · ${ids.length === 1 ? 'сессия отменена' : 'сессий отменено'}: #${ids.join(', #')}`
const applicable = computed(() =>
  items.value.filter((a) => isOpen(a) && selectedKeys.value.has(String(a.id))))

let debounce: ReturnType<typeof setTimeout> | undefined
function debounced() {
  clearTimeout(debounce)
  debounce = setTimeout(reload, 300)
}

function reload() {
  page.value = 1
  load()
}

/** побеждает последний запрос: при смене фильтров и приходе по ссылке загрузки
 *  накладываются, ответ устаревшей не должен затирать свежую (гонка: реестр по
 *  ссылке запуска показывал все задания) */
let loadSeq = 0
async function load() {
  const seq = ++loadSeq
  loading.value = true
  try {
    const res = await adminAssignmentsApi.list({
      kind: kind.value || undefined, status: status.value || undefined,
      q: q.value.trim() || undefined, launch_id: launchId.value || undefined,
      overdue: overdueOnly.value || undefined, page: page.value, page_size: pageSize,
    })
    if (seq !== loadSeq) return
    items.value = res.items
    total.value = res.total
    const pageIds = new Set(res.items.map((i) => String(i.id)))
    selectedKeys.value = new Set([...selectedKeys.value].filter((k) => pageIds.has(k)))
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

function onPage(p: number) {
  page.value = p
  load()
}

const SESSION_CANCEL_NOTE = 'Сессия ассесмента, в которой не останется открытых заданий, будет отменена.'
const SESSION_FORCE_NOTE = 'Если сторона после этого полна — она закроется принудительно, без подтверждения исполнителя.'

async function cancelOne(a: AssignmentDto) {
  const ok = await confirmDialog.ask({
    header: 'Отменить задание?',
    message: `Что: отмена задания «${a.kind_title}»\nКого: исполнитель ${a.assignee?.name || '—'}`
      + `${a.subject?.name ? `, объект ${a.subject.name}` : ''}`
      + (a.session_id ? `\n${SESSION_CANCEL_NOTE}` : ''),
    okLabel: 'Отменить задание', danger: true,
  })
  if (ok === null) return
  try {
    const res = await adminAssignmentsApi.cancel(a.id)
    toast.add({ severity: 'success', life: 4000,
                summary: 'Задание отменено' + sessionsNote(res.sessions_cancelled) })
    await load()
  } catch { /* raise уже показал ошибку */ }
}

async function remindOne(a: AssignmentDto) {
  const ok = await confirmDialog.ask({
    header: 'Напомнить вне графика?',
    message: `Что: напоминание по заданию «${a.kind_title}»\nКого: ${a.assignee?.name || '—'}`
      + '\nСчётчик напоминаний задания обновится.',
    okLabel: 'Напомнить',
  })
  if (ok === null) return
  try {
    await adminAssignmentsApi.remind(a.id)
    toast.add({ severity: 'success', summary: 'Напоминание отправлено', life: 4000 })
  } catch { /* raise уже показал ошибку */ }
}

async function forceClose(a: AssignmentDto, m: AssignmentProgressMatrix) {
  const kindOf = a.kind === 'competency-self' ? 'self' : 'manager'
  const ok = await confirmDialog.ask({
    header: 'Закрыть разметку принудительно?',
    message: `Кого: ${a.subject?.name}\nСхема: ${m.type_code} ${m.specialty} (v${m.version})`
      + `\nВид: ${kindOf === 'self' ? 'самооценка' : 'руководительская'}`
      + `\nНепокрыто: ${m.total - m.covered} из ${m.total}`
      + '\nПо ним будут проставлены нормы грейда оцениваемого из версии схемы '
      + '(пункту без нормы — уровень грейда) — отметки «по норме грейда»'
      + '\nСессия попадёт в «требует разбора»: администратор разберёт системные оценки и закроет разбор.'
      + `\n${SESSION_FORCE_NOTE}`,
    okLabel: 'Закрыть принудительно', danger: true,
  })
  if (ok === null) return
  try {
    const res = await reassessmentApi.forceClose({
      employee_id: a.subject?.id as number, matrix_id: m.matrix_id, assessor_kind: kindOf,
    })
    toast.add({ severity: 'success', life: 5000, summary: `Проставлено системных отметок: ${res.system_marks}`
                + (res.side_closed ? ' · сторона закрыта принудительно' : '')
                + (res.session_status === 'pending_approval' ? ' · сессия на утверждении' : '') })
    await load()
  } catch { /* raise уже показал ошибку */ }
}

async function bulk(action: 'cancel' | 'remind') {
  const rows = applicable.value
  if (!rows.length) return
  const assignees = [...new Set(rows.map((r) => r.assignee?.name).filter(Boolean))] as string[]
  const ok = await confirmDialog.ask({
    header: action === 'cancel' ? 'Отменить выбранные задания?' : 'Напомнить выбранным?',
    message: `Что: ${action === 'cancel' ? 'отмена' : 'напоминание'} ${rows.length} заданий`
      + `\nКому: ${assignees.slice(0, 5).join(', ')}${assignees.length > 5 ? ` и ещё ${assignees.length - 5}` : ''}`
      + (action === 'cancel' ? '\nВыполненные задания не затрагиваются.' : '')
      + (action === 'cancel' && rows.some((r) => r.session_id) ? `\n${SESSION_CANCEL_NOTE}` : ''),
    okLabel: action === 'cancel' ? 'Отменить' : 'Напомнить', danger: action === 'cancel',
  })
  if (ok === null) return
  busy.value = true
  try {
    const res = await adminAssignmentsApi.bulk(action, rows.map((r) => r.id))
    toast.add({ severity: 'success',
                summary: `Применено: ${res.applied} из ${res.requested}` + sessionsNote(res.sessions_cancelled),
                life: 4000 })
    clearSelection()
    await load()
  } catch { /* raise уже показал ошибку */ } finally {
    busy.value = false
  }
}

onMounted(() => {
  // фильтр запуска: в карточке запуска — её запуск, иначе — по адресу (?launch_id=N,
  // ссылка «Заданий открыто» карточки). Вкладки админки живут в DOM одновременно:
  // компонент не перемонтируется — слушаем адрес и пропс; без изменений при
  // первом проходе реестр грузит сам (presetLoaded это отличает)
  let presetLoaded = false
  watch(() => [props.launchId, route.query.launch_id] as const, ([own, wanted]) => {
    const next = own ?? (Number(wanted) > 0 ? Number(wanted) : null)
    if (next === launchId.value) return
    launchId.value = next
    presetLoaded = true
    reload()
  }, { immediate: true })
  if (!presetLoaded) load().catch(() => undefined)
  // возврат на вкладку перечитывает реестр с теми же фильтрами: вкладки админки
  // не перемонтируются, иначе после запуска реестр заданий устаревал. Регистрируется
  // после фильтра по адресу: при приходе со ссылкой первым выставляется фильтр
  watch(() => route.path, (path) => {
    if (path === '/admin/assignments') load().catch(() => undefined)
  })
})
</script>

<style scoped>
.head-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
.filter-bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
.filter-field { min-width: 150px; }
.filter-field.grow { flex: 1; display: flex; align-items: center; gap: 6px;
  border: 1px solid #e2e8f0; border-radius: 8px; padding: 4px 8px; background: #fff; }
.mine-toggle { display: flex; gap: 6px; align-items: center; font-size: .85rem; white-space: nowrap; }
.w100 { width: 100%; }
.wf-nowrap { white-space: nowrap; }
.mass-note { font-size: 0.8rem; opacity: 0.85; margin-right: 4px; }
.ulink { color: #2563eb; cursor: pointer; }
.ulink:hover { text-decoration: underline; }
</style>
