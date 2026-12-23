<template>
  <div class="page">
    <div class="head-row">
      <div>
        <h1 style="margin:0">Калибровки</h1>
        <p class="muted small" style="margin:4px 0 0">
          Черновики и сессии одной таблицей. Черновик — мастер «Состав → Параметры →
          Проверка → Запуск»; сессия открывается сама в назначенные дату и время.
        </p>
      </div>
      <div class="head-actions">
        <!-- право раньше списка (Ф2): без права калибровок ни кнопки создания, ни запроса -->
        <Button v-if="auth.can('ROLE_C_CALIBRATION')" icon="pi pi-plus" label="Создать сессию"
                :loading="creating" data-testid="calibration-create" @click="createDraft" />
        <!-- импорт ответов AI — блок «скачать → заполнить → загрузить» (К11), как у всех
             импортов: пустой шаблон с примерами, AI-пакет выбранного цикла («Шаблон с
             данными»; без выбранного цикла кнопки нет — Ф8) и выбор файла. За правом
             AI-пакета (Ф2): без права ни кнопок, ни запроса -->
        <FileControls v-if="auth.can('ROLE_U_AI_PACK')"
                      template="Шаблон ответов AI"
                      :template-tip="'Пустой шаблон с примерами\n\nЛист «Как заполнять» — правила и допустимые значения\n\nДанные цикла — «Шаблон с данными»: выберите цикл в фильтре'"
                      template-testid="calibration-ai-template"
                      :filled-label="cycleId ? 'Шаблон с данными' : null"
                      :filled-tip="'AI-пакет выбранного цикла\n\nДанные сотрудников и инструкция для модели\n\nОтдайте файл модели, её ответы загрузите обратно'"
                      filled-testid="calibration-ai-export"
                      upload-label="Импорт AI-ответов…" :accept="'.xlsx'"
                      upload-testid="calibration-ai-import"
                      @template="downloadAiTemplate" @filled="exportAi" @select="importAi" />
      </div>
    </div>

    <!-- одна таблица черновиков и сессий (К.2): lazy — страницы и сортировку грузит
         сервер; порядок по умолчанию — внимания (Т12: черновик — самый ранний статус —
         ниже запущенных) -->
    <AppTable :value="rows" size="small" row-key="key" table-testid="calibration"
              attention="queue"
              scrollable striped-rows :loading="loading"
              :empty-text="emptyText"
              lazy :rows="pageSize" :paginator="total > pageSize" :total-records="total" :total="total"
              :load-all="loadAllRows" :first="(page - 1) * pageSize"
              @page="onPage($event.page + 1)"
              removable-sort :sort-field="sort.field.value" :sort-order="sort.order.value"
              @sort="sort.onSort">
      <template #filters>
        <Select v-model="cycleId" :options="cycles" option-label="name" option-value="id"
                placeholder="Цикл" size="small" show-clear class="f-field"
                data-testid="calibration-cycle-filter" @change="reload" />
        <!-- ведущий — выбором из хостов ответа (Т2); сортировка колонки — сервером -->
        <Select v-model="hostUserId" :options="hosts" option-label="name" option-value="user_id"
                placeholder="Ведущий" size="small" show-clear class="f-field"
                data-testid="calibration-host-filter" @change="reload" />
        <!-- свободный текст — поиск по названию/номеру (Т2) -->
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="q" placeholder="Поиск: название, номер" size="small" class="w100"
                     data-testid="calibration-q" @input="debounced" />
        </span>
        <!-- «Обновить» — в блоке фильтров рядом со счётчиком (Т3), прибит при прокрутке -->
        <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                aria-label="Обновить" v-tooltip.top="'Обновить'" data-testid="calibration-refresh"
                @click="reload" />
      </template>
      <template #quick>
        <!-- Т12: состояние списка — «Открытые» нажата по умолчанию, закрытые за
             плашкой с числом сервера (Т9); первым в ряду быстрых фильтров -->
        <AttentionChips :model="effState" :counts="counts" testid="calibration"
                        @update:model="state = $event" />
        <!-- B2/Т9: статусы — одна плашка «фильтр = счётчик»; число считает сервер
             под остальными фильтрами (facets), статус один — multiple=false -->
        <FilterChips v-model="statusChips" :options="statusChipOptions" :multiple="false"
                     aria-label="Быстрый фильтр по статусам" testid="calibration-status-chip" />
        <!-- дата — плашка по смыслу (матрица Т2): когда откроется запланированная -->
        <FilterChips v-model="dateChips" :options="dateChipOptions" :multiple="false"
                     aria-label="Быстрый фильтр по дате" testid="calibration-date-chip" />
      </template>


      <Column field="title" header="Калибровка" sortable style="min-width: 220px">
        <template #body="{ data: r }">
          <b>{{ r.title }}</b>
          <div v-if="r.kind === 'draft'" class="muted small">черновик · {{ r.buckets }} бакет(ов)</div>
          <div v-else-if="r.group" class="muted small">{{ r.group }}</div>
        </template>
      </Column>
      <Column field="status" header="Статус" sortable style="width: 150px">
        <template #body="{ data: r }">
          <!-- у черновиков и сессий отдельные нумерации: testid — с типом строки,
               иначе черновик №3 и сессия №3 дают два элемента с одним testid -->
          <Tag :value="CALIB_STATUS_LABELS[r.status] || r.status"
               :severity="CALIB_STATUS_SEVERITY[r.status] || 'secondary'"
               :data-testid="`calibration-status-${r.kind}-${r.id}`" />
        </template>
      </Column>
      <!-- число-состава — ссылка на список (Т5): черновик — шаг «Состав» мастера,
           сессия — очередь карточки; сортировка — сервером (счётчик: только сортировка) -->
      <Column field="employees" header="Сотрудников" sortable style="width: 120px">
        <template #body="{ data: r }">
          <RouterLink :to="r.kind === 'draft'
            ? `/calibration/drafts/${r.id}/composition` : `/calibration/${r.id}`"
                      class="ulink" :data-testid="`calibration-employees-${r.kind}-${r.id}`">
            {{ r.employees }}
          </RouterLink>
        </template>
      </Column>
      <!-- составная «фиксации из фиксаций» — без сортировки/фильтра (матрица Т2) -->
      <Column header="Фиксаций" style="width: 110px">
        <template #body="{ data: r }">
          <span v-if="r.kind === 'session' && r.items_total">{{ r.items_fixed }} из {{ r.items_total }}</span>
          <span v-else class="muted">—</span>
        </template>
      </Column>
      <Column field="host" header="Ведущий" sortable style="width: 180px" />
      <!-- серверная сортировка: id/title/scheduled_at/status/host/employees -->
      <Column field="scheduled_at" header="Дата и время" sortable style="width: 170px">
        <template #body="{ data: r }">{{ scheduledAtLabel(r.scheduled_at) }}</template>
      </Column>
      <!-- строка — не кнопка (Т4): действия значками, закреплены справа; право
           раньше списка (Ф2): черновичные действия — только с правом калибровок -->
      <Column header="Действия" style="width: 110px" frozen align-frozen="right">
        <template #body="{ data: r }">
          <!-- черновик: продолжить с подтверждённого этапа (К.1) -->
          <Button v-if="r.kind === 'draft' && auth.can('ROLE_C_CALIBRATION')"
                  icon="pi pi-play" text rounded size="small"
                  severity="secondary" aria-label="Продолжить"
                  v-tooltip.top="'Продолжить черновик'"
                  :data-testid="`calibration-resume-${r.id}`"
                  @click="router.push(`/calibration/drafts/${r.id}/${confirmedStep(r.confirmed_step)}`)" />
          <!-- «Открыть» — только участнику или праву (can_open считает сервер, Ф2):
               чужая сессия — строка без действия и без запроса -->
          <Button v-else-if="r.can_open" icon="pi pi-eye" text rounded size="small"
                  severity="secondary" aria-label="Открыть" v-tooltip.top="'Открыть карточку сессии'"
                  :data-testid="`calibration-open-${r.id}`"
                  @click="router.push(`/calibration/${r.id}`)" />
          <span v-else class="muted small" :data-testid="`calibration-no-open-${r.id}`">—</span>
          <!-- запущенный черновик не удаляется (и в списке больше не появляется) -->
          <Button v-if="r.kind === 'draft' && !r.launched && auth.can('ROLE_C_CALIBRATION')"
                  icon="pi pi-trash" text rounded size="small"
                  severity="danger" aria-label="Удалить"
                  v-tooltip.top="'Удалить черновик'"
                  :data-testid="`calibration-delete-${r.id}`" @click="removeDraft(r)" />
        </template>
      </Column>
    </AppTable>
  </div>
</template>

<script setup lang="ts">
import AppTable from '../components/AppTable.vue'
import AttentionChips from '../components/AttentionChips.vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Column from 'primevue/column'
import FileControls from '../components/FileControls.vue'
import FilterChips from '../components/FilterChips.vue'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { adminApi, calibrationApi, reviewsApi } from '../api/endpoints'
import { useAuth } from '../stores/auth'
import { useToast } from 'primevue/usetoast'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useServerSort } from '../composables/useServerSort'
import { fetchAll } from '../domain/fetchAll'
import { CALIB_DATE_BUCKETS, CALIB_STATUSES, CALIB_STATUS_LABELS, CALIB_STATUS_SEVERITY,
         confirmedStep, scheduledAtLabel } from '../domain/calibration'
import type { AttentionState, StateCounts } from '../domain/attention'
import type { CalibListRow } from '../domain/calibration'
import type { Cycle } from '../api/endpoints'

const auth = useAuth()
const toast = useToast()
const router = useRouter()
const route = useRoute()
const confirmDialog = useAppConfirm()

const rows = ref<CalibListRow[]>([])
const cycles = ref<Cycle[]>([])
/** состояние рабочего списка (Т12): старт «Открытые» — закрытые (завершена, отменена)
 *  спрятаны за плашкой; числа плашек — сервер под прочими фильтрами */
const state = ref<AttentionState>('open')
const counts = ref<StateCounts | null>(null)
// D5 (явный выбор открывает всё): плашка статуса — и спрятанных состояний тоже
// («Завершена», «Отменена») — обязана показывать свои строки, поэтому пока держится,
// список во всех состояниях. Действующее состояние — то, что уходит в запрос и что
// показывают плашки: нажатие «Открытые» при зажатом статусе ничего не меняет
const effState = computed<AttentionState>(() => (statusChips.value[0] ? 'all' : state.value))
/** статусы — плашки-счётчики (Т9): модель FilterChips; один статус или ни одного */
const statusChips = ref<string[]>([])
const facets = ref<Record<string, number>>({})
/** дата — плашки по смыслу (неделя / до месяца / дальше): одна или ни одной */
const dateChips = ref<string[]>([])
const dateFacets = ref<Record<string, number>>({})
const hosts = ref<{ user_id: number; name: string }[]>([])
const hostUserId = ref<number | null>(null)
const cycleId = ref<number | null>(null)
const q = ref('')
const loading = ref(false)
const creating = ref(false)
const page = ref(1)
const pageSize = 50
const total = ref(0)

/** пустое состояние (К5): при «Открытых» называет, где закрытые и как создать */
const emptyText = computed(() => effState.value === 'open'
  ? 'Открытых калибровок нет — завершённые и отменённые под плашкой «Закрытые»; '
    + 'нажмите «Создать сессию», система предложит состав по зонам цикла'
  : 'Калибровок нет — нажмите «Создать сессию», система предложит состав по зонам цикла')

/** плашка «фильтр = счётчик»: число — facets сервера под остальными фильтрами (Т9) */
const statusChipOptions = computed(() => CALIB_STATUSES.map((value) => ({
  value, label: CALIB_STATUS_LABELS[value], count: facets.value[value] ?? 0,
})))
const dateChipOptions = computed(() => CALIB_DATE_BUCKETS.map((b) => ({
  ...b, count: dateFacets.value[b.value] ?? 0,
})))

// снятие плашки статуса возвращает состояние по умолчанию (спека: «Снятие фильтра
// возвращает состояние по умолчанию»); перечитывание — в следующем ватче, через
// действующее состояние. Порядок создания обязателен: сброс должен отработать
// раньше перечитывания того же кадра
watch(statusChips, (v) => {
  if (!v[0] && state.value !== 'open') state.value = 'open'
})
// перечитывание — по смене набора статусов или действующего состояния
watch([statusChips, effState], () => reload())
watch(dateChips, () => reload())

let debounce: ReturnType<typeof setTimeout> | undefined
function debounced() {
  clearTimeout(debounce)
  debounce = setTimeout(reload, 300)
}

function reload() {
  page.value = 1
  void load()
}

/** сортировка — серверная (useServerSort); третий клик снимает */
const sort = useServerSort(reload)

let loadSeq = 0
async function load() {
  const seq = ++loadSeq
  loading.value = true
  try {
    const res = await calibrationApi.sessions({
      status: statusChips.value[0] || undefined,
      cycle_id: cycleId.value || undefined,
      host_user_id: hostUserId.value || undefined,
      date: dateChips.value[0] || undefined,
      q: q.value.trim() || undefined,
      state: effState.value,
      page: page.value, page_size: pageSize,
      ...sort.query(),
    })
    if (seq !== loadSeq) return
    rows.value = res.items
    total.value = res.total
    counts.value = (res.counts as StateCounts) || null
    facets.value = res.facets || {}
    dateFacets.value = res.date_facets || {}
    hosts.value = res.hosts || []
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

/** одна страница реестра текущими фильтрами — та же для таблицы и для выгрузки */
function listPage(p: number) {
  return calibrationApi.sessions({
    status: statusChips.value[0] || undefined,
    cycle_id: cycleId.value || undefined,
    host_user_id: hostUserId.value || undefined,
    date: dateChips.value[0] || undefined,
    q: q.value.trim() || undefined,
    state: effState.value,
    page: p, page_size: pageSize,
    ...sort.query(),
  })
}
const loadAllRows = () => fetchAll(listPage, pageSize)

function onPage(p: number) {
  page.value = p
  void load()
}

onMounted(async () => {
  cycles.value = await reviewsApi.cycles()
  // фильтр цикла пустой по умолчанию (заказчик: предвыбранный цикл в разделе —
  // «это неверно»): таблица показывает все циклы; исключение — ссылка-число
  // гайда стадии (?cycle_id=N): селект предвыбран (Т5)
  cycleId.value = cycleFromAddress()
  await load()
})
onUnmounted(() => clearTimeout(debounce))

/** цикл из адреса — только существующий в справочнике; иначе нет фильтра */
function cycleFromAddress(): number | null {
  const wanted = Number(route.query.cycle_id)
  return cycles.value.find((c) => c.id === wanted)?.id ?? null
}

// фильтр цикла живёт в адресе (Т5): поле → адрес; адрес → поле — при приходе по
// другой ссылке того же раздела (query меняется без ремонтирования)
watch(cycleId, () => {
  void router.replace({ query: { ...route.query, cycle_id: cycleId.value || undefined } })
})
watch(() => route.query.cycle_id, () => {
  const next = cycleFromAddress()
  if (next === cycleId.value) return
  cycleId.value = next
  void load()
})

/** «Создать сессию»: цикл из фильтра либо выбор активного — черновик рождается
 *  с предложением состава, мастер открывается на шаге «Состав» */
async function createDraft() {
  let cycle = cycleId.value
  if (!cycle) {
    const active = cycles.value.filter((c) => !['closed', 'imported'].includes(c.stage))
    if (!active.length) {
      toast.add({ severity: 'warn', summary: 'Нет активного цикла — создать сессию нельзя', life: 6000 })
      return
    }
    const picked = await confirmDialog.ask({
      header: 'Цикл для калибровки',
      message: 'Черновик собирает состав из участников цикла — выберите цикл.',
      choices: active.map((c) => ({ label: c.name, value: String(c.id) })),
      okLabel: 'Создать черновик',
    })
    if (picked === null) return
    cycle = Number(picked)
  }
  creating.value = true
  try {
    const draft = await calibrationApi.createDraft(cycle)
    await router.push(`/calibration/drafts/${draft.id}/composition`)
  } finally {
    creating.value = false
  }
}

/** удаление черновика — обычное подтверждение (Ф4), без причины: черновик
 *  внешнего эффекта не имеет, во всех мастерах удаляется одинаково — один путь;
 *  запущенный сервер не отдаёт (409) */
async function removeDraft(r: CalibListRow) {
  const ok = await confirmDialog.ask({
    header: `Удалить черновик #${r.id}?`,
    message: `«${r.title}» и его состав (${r.employees} сотрудн.) будут удалены. `
      + 'Запись останется в журнале переходов.',
    okLabel: 'Удалить',
    danger: true,
  })
  if (ok === null) return
  await calibrationApi.deleteDraft(r.id)
  toast.add({ severity: 'success', summary: 'Черновик удалён', life: 4000 })
  await load()
}

// --- импорт ответов AI: блок «скачать → заполнить → загрузить» (К11). Ошибку API
//     тостит один канал — raise в endpoints; здесь только результат ---

async function downloadAiTemplate() {
  downloadBlob(await calibrationApi.aiTemplate(), 'ai-answers-template.xlsx')
}

/** «Шаблон с данными» — AI-пакет цикла из фильтра; кнопка есть только при выбранном цикле */
async function exportAi() {
  if (!cycleId.value) return
  downloadBlob(await calibrationApi.aiExport(cycleId.value), `ai-pack-cycle${cycleId.value}.xlsx`)
}

async function importAi(file: File) {
  const r = await calibrationApi.aiImport(file)
  const conflicts = (r.conflicts as unknown[])?.length || 0
  toast.add({ severity: conflicts ? 'warn' : 'success',
    summary: `AI-ответы: ${r.imported} импортировано, конфликтов ${conflicts}`, life: 4000 })
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  URL.revokeObjectURL(url)
}
</script>

<style scoped>
.head-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 10px; flex-wrap: wrap; }
.head-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
</style>
