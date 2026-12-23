<template>
  <!-- Шаг «Состав» мастера калибровки: вкладки «Сотрудники»/«Участники» (Т1 —
       одна таблица на вкладку), правка на месте, массовый перенос, объединение,
       добавление бакета и участников; каждая правка — автосохранение (Ф4).
       Таблица сотрудников — страницами с сервера (долг 2, tasks 5.2): фильтры и
       сортировка — параметрами запроса, фасеты плашек — с сервера (Т9). -->
  <Tabs :value="activeTab" lazy data-testid="draft-composition-tabs" @update:value="goTab">
    <TabList>
      <Tab value="employees" data-testid="draft-tab-employees">Сотрудники</Tab>
      <Tab value="participants" data-testid="draft-tab-participants">Участники</Tab>
    </TabList>
    <TabPanels>
      <TabPanel value="employees">
        <!-- явно исключённые — над таблицей, как «Не включены» у запусков (DraftSkippedList):
             кто и почему, с возвратом на месте -->
        <div v-if="excluded.length" class="excluded" data-testid="draft-excluded">
          <span class="excluded-title">Исключены ({{ excluded.length }}):</span>
          <span v-for="x in excluded" :key="x.employee_id" class="excluded-row">
            {{ nameOf(x.employee_id) }} — {{ x.reason }}
            <Button icon="pi pi-undo" text rounded size="small" severity="secondary"
                    aria-label="Вернуть" v-tooltip.top="'Вернуть в состав'"
                    :data-testid="`draft-excluded-return-${x.employee_id}`" @click="include(x)" />
          </span>
        </div>

        <AppTable attention-exempt="состав: состав черновика калибровки по бакетам — собирают до старта, у строки нет «закрыто»"
                  :value="rows" size="small" row-key="rowKey"
                  table-testid="draft-employees" striped-rows :loading="loadingRows"
                  empty-text="В бакетах нет сотрудников — пересоберите предложение или добавьте бакет"
                  lazy :rows="pageSize" :paginator="total > pageSize" :total-records="total"
                  :total="total" :first="(page - 1) * pageSize"
                  @page="onPage($event.page + 1)"
                  removable-sort :sort-field="sort.field.value" :sort-order="sort.order.value"
                  @sort="sort.onSort"
                  :selected-keys="selectedKeys" @toggle-key="toggleKey" @toggle-all="toggleAll">
          <template #filters>
            <!-- свободный текст — поиск (Т2), уходит параметром запроса -->
            <span class="f-search">
              <i class="pi pi-search" />
              <InputText v-model="fName" placeholder="Поиск: сотрудник" size="small" class="w100"
                         data-testid="draft-emp-q" @input="debouncedReload" />
            </span>
            <Select v-model="fBucket" :options="bucketOptions" option-label="title" option-value="key"
                    placeholder="Бакет" size="small" show-clear class="f-field"
                    data-testid="draft-emp-bucket" @update:model-value="reloadRows" />
            <Select v-model="fZone" :options="zoneOptions" placeholder="Зона" size="small"
                    show-clear class="f-field" data-testid="draft-emp-zone"
                    @update:model-value="reloadRows" />
            <Select v-model="fGrade" :options="gradeOptions" placeholder="Грейд" size="small"
                    show-clear class="f-field" data-testid="draft-emp-grade"
                    @update:model-value="reloadRows" />
            <!-- сотрудник из находки проверки (?emp_ids=1,2): фильтр виден и снимается -->
            <span v-if="empChip.length" class="value-chip" data-testid="draft-emp-chip">
              из проверки: {{ empChip.length }}
              <i class="pi pi-times" aria-label="Показать всех сотрудников" role="button"
                 data-testid="draft-emp-chip-clear" @click="clearEmpChip" />
            </span>
          </template>
          <template #quick>
            <!-- плашки бакетов: счётчик = фильтр (Т5/Т9), число — фасет сервера
                 под остальными фильтрами; одна плашка (фильтр бакета один) -->
            <FilterChips v-model="bucketChips" :options="bucketChipOptions" :multiple="false"
                         aria-label="Быстрый фильтр по бакетам" testid="draft-bucket-chip"
                         @update:model-value="reloadRows" />
          </template>
          <template #actions>
            <Button icon="pi pi-plus" label="Добавить бакет" outlined size="small"
                    severity="secondary" data-testid="draft-add-bucket" @click="addBucket" />
            <Button icon="pi pi-compress" label="Объединить" outlined size="small"
                    severity="secondary" :disabled="buckets.length < 2"
                    data-testid="draft-merge" @click="mergeDialog = true" />
            <Button icon="pi pi-refresh" label="Пересобрать" outlined size="small"
                    severity="secondary" aria-label="Пересобрать предложение"
                    v-tooltip.top="{ value: 'Собрать состав заново по зонам цикла\n\nРучные правки сбросятся', class: 'tip-wide' }"
                    data-testid="draft-recompute" @click="$emit('recompute')" />
          </template>

          <Column field="name" header="Сотрудник" sortable style="min-width: 220px">
            <template #body="{ data: r }">
              <b>{{ r.name }}</b>
              <div class="muted small">{{ r.grade || '—' }}</div>
            </template>
          </Column>
          <Column field="zone" header="Зона" sortable style="width: 140px" />
          <!-- колонка = фильтр (Select выше) + сортировка (Т2) -->
          <Column field="bucket_title" header="Бакет" sortable style="min-width: 200px">
            <template #body="{ data: r }">
              <Select :model-value="r.bucket_key" :options="bucketOptions" option-label="title"
                      option-value="key" size="small" class="w100"
                      :data-testid="`draft-emp-bucket-${r.employee_id}`"
                      @update:model-value="(v: string) => moveEmployee(r, v)" />
            </template>
          </Column>
          <!-- строка — не кнопка: действия значками, закреплены справа (Т4) -->
          <Column header="Действия" style="width: 96px" frozen align-frozen="right">
            <template #body="{ data: r }">
              <RouterLink :to="`/staff/${r.employee_id}`" class="rowlink"
                          :aria-label="`Карточка ${r.name}`" v-tooltip.top="'Открыть карточку'"
                          :data-testid="`draft-emp-card-${r.employee_id}`">
                <Button icon="pi pi-user" text rounded size="small" severity="secondary"
                        aria-label="Открыть карточку" />
              </RouterLink>
              <Button icon="pi pi-minus-circle" text rounded size="small" severity="warning"
                      aria-label="Исключить" v-tooltip.top="'Исключить из черновика'"
                      :data-testid="`draft-emp-exclude-${r.employee_id}`" @click="exclude(r)" />
            </template>
          </Column>
        </AppTable>
        <MassActionBar :count="selectedRows.length" :busy="false" @clear="clearSelection">
          <!-- массовое «Перенести в новый бакет» = разделение зоны (спека 3.2);
               один запрос: правка уходит автосохранением одним PATCH -->
          <Button icon="pi pi-share-alt" label="Перенести в новый бакет" size="small"
                  severity="secondary" data-testid="draft-split" @click="splitSelected" />
        </MassActionBar>
      </TabPanel>

      <TabPanel value="participants">
        <!-- фильтры — в блоке таблицы (Т3), строки приходят уже отфильтрованными -->
        <AppTable attention-exempt="состав: оценивающие черновика калибровки — участники одной калибровки"
                  :value="shownParticipants" size="small" row-key="rowKey"
                  table-testid="draft-participants" striped-rows
                  empty-text="Участников нет — добавьте оценивающих (только с учётной записью)">
          <template #filters>
            <span class="f-search">
              <i class="pi pi-search" />
              <InputText v-model="fParticipant" placeholder="Поиск: участник" size="small" class="w100"
                         data-testid="draft-part-q" />
            </span>
            <Select v-model="fPartBucket" :options="bucketOptions" option-label="title"
                    option-value="key" placeholder="Бакет" size="small" show-clear class="f-field"
                    data-testid="draft-part-bucket" />
            <!-- перечислимое — выбором (Ф3/Т2): предложен системой / добавлен -->
            <Select v-model="fPartSource" :options="sourceOptions" option-label="label"
                    option-value="value" placeholder="Источник" size="small" show-clear
                    class="f-field" data-testid="draft-part-source" />
          </template>
          <template #actions>
            <!-- окно добавления — только с учётками (Ф2): право на список пользователей -->
            <Button v-if="canAddUsers" icon="pi pi-user-plus" label="Добавить участников"
                    outlined size="small" severity="secondary" data-testid="draft-add-participants"
                    @click="openAddParticipants" />
          </template>
          <Column header="Участник" sortable sort-field="name" style="min-width: 220px">
            <template #body="{ data: r }">
              <!-- К.5: известен employee_id — карточка сотрудника в соседней вкладке -->
              <a v-if="r.employeeId" :href="staffHref(router, r.employeeId)" target="_blank"
                 rel="noopener" class="ulink"
                 :data-testid="`draft-part-staff-${r.userId}`">{{ r.name }}</a>
              <b v-else>{{ r.name }}</b>
            </template>
          </Column>
          <!-- предложен системой / добавлен администратором (спека: вкладка «Участники») -->
          <Column field="source" header="Источник" sortable style="width: 140px">
            <template #body="{ data: r }">
              <Tag :value="PARTICIPANT_SOURCE_LABELS[r.source] || r.source"
                   :severity="r.source === 'added' ? 'info' : 'secondary'"
                   :data-testid="`draft-part-source-${r.userId}-${r.bucketKey}`" />
            </template>
          </Column>
          <Column header="Бакет" sortable sort-field="bucketTitle" style="min-width: 200px">
            <template #body="{ data: r }">
              <Select :model-value="r.bucketKey" :options="bucketOptions" option-label="title"
                      option-value="key" size="small" class="w100"
                      :data-testid="`draft-part-bucket-${r.userId}-${r.bucketKey}`"
                      @update:model-value="(v: string) => moveParticipant(r, v)" />
            </template>
          </Column>
          <Column header="Действия" style="width: 72px" frozen align-frozen="right">
            <template #body="{ data: r }">
              <Button icon="pi pi-minus-circle" text rounded size="small" severity="warning"
                      aria-label="Убрать" v-tooltip.top="'Убрать участника'"
                      :data-testid="`draft-part-remove-${r.userId}-${r.bucketKey}`"
                      @click="removeParticipant(r)" />
            </template>
          </Column>
        </AppTable>
      </TabPanel>
    </TabPanels>
  </Tabs>

  <!-- объединение бакетов: источник(и) → приёмник, пустые исчезают -->
  <Dialog v-model:visible="mergeDialog" modal header="Объединить бакеты"
          :style="{ width: '480px', maxWidth: '94vw' }" data-testid="draft-merge-dialog">
    <p class="muted small" style="margin-top: 0">Сотрудники и участники выбранных бакетов
      переедут в бакет-приёмник; пустые бакеты исчезнут.</p>
    <div class="merge-form">
      <label class="field">
        <span class="field-label">Бакет-приёмник</span>
        <Select v-model="mergeTarget" :options="bucketOptions" option-label="title"
                option-value="key" placeholder="Куда объединяем" size="small" class="w100"
                data-testid="draft-merge-target" />
      </label>
      <div class="field">
        <span class="field-label">Что объединяем</span>
        <div v-for="b in buckets.filter((x) => x.key !== mergeTarget)" :key="b.key" class="check-row">
          <Checkbox v-model="mergeSources" :value="b.key" :input-id="`merge-${b.key}`" />
          <label :for="`merge-${b.key}`">{{ b.title }}
            <span class="muted small">({{ b.employee_ids.length }} сотрудн.)</span></label>
        </div>
      </div>
    </div>
    <template #footer>
      <Button label="Отмена" text severity="secondary" data-testid="draft-merge-cancel"
              @click="mergeDialog = false" />
      <Button icon="pi pi-compress" label="Объединить" :disabled="!mergeTarget || !mergeSources.length"
              data-testid="draft-merge-apply" @click="applyMerge" />
    </template>
  </Dialog>

  <!-- добавление участников: пользователи с учёткой, ещё не в выбранном бакете -->
  <Dialog v-model:visible="addPartDialog" modal header="Добавить участников"
          :style="{ width: '560px', maxWidth: '94vw' }" data-testid="draft-add-participants-dialog">
    <div class="merge-form">
      <label class="field">
        <span class="field-label">В бакет</span>
        <Select v-model="addPartBucket" :options="bucketOptions" option-label="title"
                option-value="key" placeholder="Куда добавляем" size="small" class="w100"
                data-testid="draft-add-part-bucket" />
      </label>
      <span class="f-search add-search">
        <i class="pi pi-search" />
        <InputText v-model="addPartQ" placeholder="Поиск: фамилия" size="small" class="w100"
                   data-testid="draft-add-part-q" />
      </span>
    </div>
    <div class="add-list" data-testid="draft-add-part-list">
      <p v-if="!addCandidates.length" class="muted small">Нет кандидатов: все подходящие
        пользователи уже в бакете.</p>
      <div v-for="u in addCandidates" :key="u.id" class="add-row">
        <span><b>{{ u.full_name }}</b></span>
        <Button icon="pi pi-plus" label="Добавить" size="small" text
                :data-testid="`draft-add-part-user-${u.id}`" @click="addParticipant(u)" />
      </div>
    </div>
    <template #footer>
      <Button label="Готово" data-testid="draft-add-part-done" @click="addPartDialog = false" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import FilterChips from './FilterChips.vue'
import MassActionBar from './MassActionBar.vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tab from 'primevue/tab'
import Tabs from 'primevue/tabs'
import Tag from 'primevue/tag'
import TabList from 'primevue/tablist'
import TabPanel from 'primevue/tabpanel'
import TabPanels from 'primevue/tabpanels'
import { computed, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { calibrationApi } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useServerSort } from '../composables/useServerSort'
import { fetchAll } from '../domain/fetchAll'
import type { Employee } from '../api/endpoints'
import { PARTICIPANT_SOURCE_LABELS, staffHref } from '../domain/calibration'
import type { CalibBucket, CalibBucketParticipant, CalibExcluded, CalibUser } from '../domain/calibration'

type ServerRow = { employee_id: number; name: string; grade: string; zone: string;
                   bucket_key: string; bucket_title: string }

const props = defineProps<{
  /** черновик: страницу состава читает его эндпоинт (долг 2) */
  draftId: number
  buckets: CalibBucket[]
  excluded: CalibExcluded[]
  /** сотрудники кадрами: имена исключённых и зоны возврата (полный список —
   *  у мастера, он же кормит опции фильтров) */
  employees: Employee[]
  /** пользователи с учёткой (для ведущих и участников); пусто — без права ROLE_R_USERS */
  users: CalibUser[]
}>()

const emit = defineEmits<{
  /** пересобрать предложение (подтверждение — у мастера, он перечитывает сервер) */
  (e: 'recompute'): void
}>()

const buckets = defineModel<CalibBucket[]>('buckets', { required: true })
const excluded = defineModel<CalibExcluded[]>('excluded', { required: true })

const route = useRoute()
const router = useRouter()
const confirmDialog = useAppConfirm()

const empById = computed(() => new Map(props.employees.map((e) => [e.id, e])))
const userById = computed(() => new Map(props.users.map((u) => [u.id, u])))
const canAddUsers = computed(() => props.users.length > 0)

function nameOf(employeeId: number): string {
  return empById.value.get(employeeId)?.full_name || `Сотрудник #${employeeId}`
}
function userName(userId: number): string {
  return userById.value.get(userId)?.full_name || `Участник #${userId}`
}

// --- вкладка в адресе (?tab=participants): рефреш и ссылка её сохраняют ---
const activeTab = computed(() => (route.query.tab === 'participants' ? 'participants' : 'employees'))
function goTab(tab: string | number) {
  void router.replace({ query: { ...route.query, tab: tab === 'employees' ? undefined : tab } })
}

// --- таблица сотрудников: страница с сервера (долг 2) ---
const rows = ref<(ServerRow & { rowKey: string })[]>([])
const total = ref(0)
const facets = ref<Record<string, number>>({})
const loadingRows = ref(false)
const page = ref(1)
const pageSize = 50

/** сортировка — серверная (useServerSort); третий клик снимает. Объявлена до
 *  loadRows: immediate-watcher ?emp_ids читает состав при монтировании */
const sort = useServerSort(reloadRows)

const fName = ref('')
const fBucket = ref<string | null>(null)
const fZone = ref<string | null>(null)
const fGrade = ref<string | null>(null)
/** плашки бакетов: одна = фильтр «Бакет» (счётчик — фасет сервера, Т9) */
const bucketChips = ref<string[]>([])

const bucketOptions = computed(() =>
  buckets.value.map((b) => ({ key: b.key, title: b.title })))
const zoneOptions = computed(() =>
  [...new Set(buckets.value.map((b) => b.zone).filter(Boolean))].sort())
const gradeOptions = computed(() =>
  [...new Set(props.employees.map((e) => e.grade).filter(Boolean))].sort())
const bucketChipOptions = computed(() => buckets.value.map((b) => ({
  value: b.key, label: b.title, count: facets.value[b.key] ?? 0,
})))

// сотрудники из находки проверки (?emp_ids=1,2) — плашка со снятием (Т5)
const empChip = ref<number[]>([])

let loadSeq = 0
async function loadRows() {
  const seq = ++loadSeq
  loadingRows.value = true
  try {
    const res = await calibrationApi.draftEmployees(props.draftId, {
      q: fName.value.trim() || undefined,
      bucket: fBucket.value || bucketChips.value[0] || undefined,
      zone: fZone.value || undefined,
      grade: fGrade.value || undefined,
      emp_ids: empChip.value.join(',') || undefined,
      page: page.value, page_size: pageSize,
      ...sort.query(),
    })
    if (seq !== loadSeq) return
    rows.value = res.items.map((r) => ({ ...r, rowKey: `${r.bucket_key}:${r.employee_id}` }))
    total.value = res.total
    facets.value = res.facets || {}
  } finally {
    if (seq === loadSeq) loadingRows.value = false
  }
}

function reloadRows() {
  page.value = 1
  void loadRows()
}

// watcher после loadRows: immediate-запуск читает состав при монтировании (?emp_ids=…)
watch(() => route.query.emp_ids, (v) => {
  empChip.value = typeof v === 'string'
    ? v.split(',').map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0)
    : []
  reloadRows()
}, { immediate: true })

function clearEmpChip() {
  empChip.value = []
  const rest = { ...route.query }
  delete (rest as Record<string, unknown>).emp_ids
  void router.replace({ query: rest })
}

let reloadTimer: ReturnType<typeof setTimeout> | undefined
function debouncedReload() {
  clearTimeout(reloadTimer)
  reloadTimer = setTimeout(reloadRows, 300)
}

function onPage(p: number) {
  page.value = p
  void loadRows()
}

/** одна страница реестра текущими фильтрами — та же для выгрузки (Т6) */
function listPage(p: number) {
  return calibrationApi.draftEmployees(props.draftId, {
    q: fName.value.trim() || undefined,
    bucket: fBucket.value || bucketChips.value[0] || undefined,
    zone: fZone.value || undefined,
    grade: fGrade.value || undefined,
    emp_ids: empChip.value.join(',') || undefined,
    page: p, page_size: pageSize,
    ...sort.query(),
  })
}
const loadAllRows = () => fetchAll(listPage, pageSize)

// правки состава (перенос, исключение, разделение) меняют buckets — автосохранение
// мастера уходит через 600 мс, страница перечитывается после него
watch(buckets, () => {
  clearTimeout(reloadTimer)
  reloadTimer = setTimeout(reloadRows, 900)
}, { deep: true })
onUnmounted(() => clearTimeout(reloadTimer))

// --- массовый выбор и разделение (в пределах страницы — shortcut: серверные
//     страницы, выбор через страницы не копится) ---
const selectedKeys = ref(new Set<string>())
const selectedRows = computed(() =>
  rows.value.filter((r) => selectedKeys.value.has(r.rowKey)))
function toggleKey(key: string) {
  const next = new Set(selectedKeys.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  selectedKeys.value = next
}
function toggleAll(checked: boolean) {
  const next = new Set<string>()
  if (checked) for (const r of rows.value) next.add(r.rowKey)
  selectedKeys.value = next
}
function clearSelection() { selectedKeys.value = new Set() }

/** разделение: выбранные сотрудники — в новый бакет «<зона> · N»; одна запись в
 * модель (второй записи в том же тике — не быть: перетёрла бы устаревшим снапшотом) */
function splitSelected() {
  const picked = selectedRows.value
  if (!picked.length) return
  let n = buckets.value.length + 1
  const taken = new Set(buckets.value.map((b) => b.key))
  while (taken.has(`bucket-${n}`)) n++
  const zone = picked[0].zone || buckets.value.find((b) => b.key === picked[0].bucket_key)?.zone || ''
  const fresh: CalibBucket = {
    key: `bucket-${n}`, title: `${zone || 'Группа'} · ${n}`, zone,
    employee_ids: picked.map((r) => r.employee_id),
    participants: [], participant_ids: [], participant_sources: {},
    host_user_id: null, scheduled_at: null, assessed_type_ids:
      [...(buckets.value.find((b) => b.key === picked[0].bucket_key)?.assessed_type_ids || [])],
  }
  const ids = new Set(picked.map((r) => r.employee_id))
  buckets.value = [
    ...buckets.value.map((b) => ({
      ...b, employee_ids: b.employee_ids.filter((id) => !ids.has(id)),
    })),
    fresh,
  ]
  clearSelection()
}

function removeFromBuckets(employeeIds: number[]) {
  const set = new Set(employeeIds)
  buckets.value = buckets.value.map((b) => ({
    ...b, employee_ids: b.employee_ids.filter((id) => !set.has(id)),
  }))
}

/** участники бакета — одна запись: participants, participant_ids и
 * participant_sources синхронны (сервер читает ids, источник — участники) */
function withParts(b: CalibBucket, parts: CalibBucketParticipant[]): CalibBucket {
  return {
    ...b,
    participants: parts,
    participant_ids: [...new Set(parts.map((p) => p.user_id))],
    participant_sources: Object.fromEntries(parts.map((p) => [String(p.user_id), p.source])),
  }
}

/** исключить из черновика: из бакета — в список исключённых с причиной */
function exclude(r: ServerRow) {
  removeFromBuckets([r.employee_id])
  excluded.value = [...excluded.value.filter((x) => x.employee_id !== r.employee_id),
                    { employee_id: r.employee_id, reason: 'исключён администратором' }]
}

/** вернуть исключённого: в бакет его зоны, иначе — в первый */
function include(x: CalibExcluded) {
  excluded.value = excluded.value.filter((e) => e.employee_id !== x.employee_id)
  const zone = empById.value.get(x.employee_id)?.functional_group || ''
  const target = buckets.value.find((b) => b.zone === zone) || buckets.value[0]
  if (!target) return
  target.employee_ids = [...target.employee_ids, x.employee_id]
}

function moveEmployee(r: ServerRow, targetKey: string) {
  if (!targetKey || targetKey === r.bucket_key) return
  buckets.value = buckets.value.map((b) => {
    if (b.key === r.bucket_key) return { ...b, employee_ids: b.employee_ids.filter((id) => id !== r.employee_id) }
    if (b.key === targetKey) return { ...b, employee_ids: [...b.employee_ids, r.employee_id] }
    return b
  })
}

// --- бакеты: добавить / объединить ---
async function addBucket() {
  const title = await confirmDialog.ask({
    header: 'Новый бакет',
    message: 'Бакет станет отдельной калибровочной сессией при запуске.',
    inputLabel: 'Название бакета',
    inputPlaceholder: 'Например: Backend · 2',
    okLabel: 'Добавить',
  })
  if (title === null || !title.trim()) return
  let n = buckets.value.length + 1
  const taken = new Set(buckets.value.map((b) => b.key))
  while (taken.has(`bucket-${n}`)) n++
  buckets.value = [...buckets.value, {
    key: `bucket-${n}`, title: title.trim(), zone: '', employee_ids: [],
    participants: [], participant_ids: [], participant_sources: {},
    host_user_id: null, scheduled_at: null, assessed_type_ids: [],
  }]
}

const mergeDialog = ref(false)
const mergeTarget = ref<string | null>(null)
const mergeSources = ref<string[]>([])
function applyMerge() {
  if (!mergeTarget.value || !mergeSources.value.length) return
  const sources = new Set(mergeSources.value)
  const target = buckets.value.find((b) => b.key === mergeTarget.value)
  if (!target) return
  const mergedIds = [...target.employee_ids]
  const mergedParts = [...(target.participants || [])]
  for (const b of buckets.value) {
    if (!sources.has(b.key)) continue
    mergedIds.push(...b.employee_ids)
    mergedParts.push(...(b.participants || []))
  }
  // дубликаты: источник сохраняется у первого вхождения
  const byId = new Map(mergedParts.map((p) => [p.user_id, p]))
  buckets.value = buckets.value
    .filter((b) => !sources.has(b.key))
    .map((b) => b.key === mergeTarget.value
      ? withParts({ ...b, employee_ids: [...new Set(mergedIds)] }, [...byId.values()])
      : b)
  mergeDialog.value = false
  mergeTarget.value = null
  mergeSources.value = []
}

// --- участники: participants[{user_id, source}] — источник виден колонкой ---
const fParticipant = ref('')
const fPartBucket = ref<string | null>(null)
const fPartSource = ref<string | null>(null)
const sourceOptions = Object.entries(PARTICIPANT_SOURCE_LABELS)
  .map(([value, label]) => ({ value, label }))

type PartRow = { userId: number; name: string; employeeId: number | null; source: string;
                 bucketKey: string; bucketTitle: string; rowKey: string }

const participantRows = computed<PartRow[]>(() => {
  const rows: PartRow[] = []
  const seen = new Set<string>()
  for (const b of buckets.value) {
    for (const p of b.participants || []) {
      const rowKey = `${b.key}:${p.user_id}`
      if (seen.has(rowKey)) continue
      seen.add(rowKey)
      rows.push({ userId: p.user_id, name: userName(p.user_id),
                  employeeId: p.employee_id ?? null, source: p.source,
                  bucketKey: b.key, bucketTitle: b.title, rowKey })
    }
  }
  return rows
})

const shownParticipants = computed(() => {
  const q = fParticipant.value.trim().toLowerCase()
  return participantRows.value.filter((r) =>
    (!q || r.name.toLowerCase().includes(q))
    && (!fPartBucket.value || r.bucketKey === fPartBucket.value)
    && (!fPartSource.value || r.source === fPartSource.value))
})

function moveParticipant(r: PartRow, targetKey: string) {
  if (!targetKey || targetKey === r.bucketKey) return
  buckets.value = buckets.value.map((b) => {
    if (b.key === r.bucketKey) {
      return withParts(b, (b.participants || []).filter((p) => p.user_id !== r.userId))
    }
    if (b.key === targetKey) {
      return withParts(b, [...(b.participants || []),
                           { user_id: r.userId, employee_id: r.employeeId,
                             source: r.source as 'proposed' | 'added' }])
    }
    return b
  })
}

function removeParticipant(r: PartRow) {
  buckets.value = buckets.value.map((b) => b.key === r.bucketKey
    ? withParts(b, (b.participants || []).filter((p) => p.user_id !== r.userId))
    : b)
}

// --- добавление участников (окно с поиском по пользователям с учёткой) ---
const addPartDialog = ref(false)
const addPartBucket = ref<string | null>(null)
const addPartQ = ref('')
const addCandidates = computed(() => {
  const target = addPartBucket.value || bucketOptions.value[0]?.key
  if (!target) return []
  const inBucket = new Set(
    (buckets.value.find((b) => b.key === target)?.participants || []).map((p) => p.user_id))
  const q = addPartQ.value.trim().toLowerCase()
  return props.users.filter((u) =>
    !inBucket.has(u.id)
    && (!q || u.full_name.toLowerCase().includes(q)))
    .slice(0, 50)
})
function openAddParticipants() {
  addPartBucket.value = bucketOptions.value[0]?.key || null
  addPartQ.value = ''
  addPartDialog.value = true
}
function addParticipant(u: CalibUser) {
  const target = addPartBucket.value || bucketOptions.value[0]?.key
  if (!target) return
  buckets.value = buckets.value.map((b) => b.key === target
    ? withParts(b, [...(b.participants || []), { user_id: u.id, source: 'added' as const }])
    : b)
}
</script>

<style scoped>
.excluded { display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: center;
  border: 1px solid var(--t-warn-bright); background: var(--t-warn-tint-2);
  border-radius: 8px; padding: 8px 12px; margin-bottom: 10px; }
.excluded-title { font-weight: 600; }
.excluded-row { display: inline-flex; gap: 4px; align-items: center; }
.merge-form { display: flex; flex-direction: column; gap: 12px; }
.field { display: flex; flex-direction: column; gap: 4px; }
.field-label { font-size: .82rem; color: var(--t-text-subtle); }
.check-row { display: flex; gap: 8px; align-items: center; padding: 3px 0; }
.add-search { max-width: 260px; }
.add-list { max-height: 320px; overflow: auto; margin-top: 10px;
  border: 1px solid var(--t-border); border-radius: 8px; }
.add-row { display: flex; justify-content: space-between; align-items: center; gap: 8px;
  padding: 6px 10px; border-bottom: 1px solid var(--t-border); }
.add-row:last-child { border-bottom: none; }
.rowlink { text-decoration: none; }
.muted { color: var(--t-text-subtle); }
.small { font-size: .82rem; }
.w100 { width: 100%; }
</style>
