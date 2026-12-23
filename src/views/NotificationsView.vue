<template>
  <!-- Уведомления пользователя — журнал по общему каркасу (openspec:
       notifications-journal-table): таблица (время, вид с иконкой, текст, прочтение,
       действия), фильтры в блоке таблицы, плашка «Непрочитанные · N» нажата по
       умолчанию (Т12/D9). Строка — не кнопка: «Открыть» и «Прочитать» — действиями
       в колонке. Массово: галочки (только у непрочитанных) → «Прочитать выбранные»
       одним запросом; «Прочитать все» — кнопка с подписью (заказчик 20.12: значок
       не находили) -->
  <div class="page">
    <section class="journal" data-testid="notifications-journal">
      <div class="journal-head">
        <div>
          <h1 class="journal-title">Уведомления</h1>
          <p class="muted small journal-note">
            Мои уведомления системы: вид, текст, время, прочтение. «Открыть» отмечает
            прочитанным и ведёт по адресу уведомления.
          </p>
        </div>
      </div>
      <!-- реестр — lazy: страницы грузит сервер (openspec: notifications-journal-table);
           сортировки на сервере нет — колонки без sortable, порядок «свежие сверху» -->
      <AppTable :value="rows" :loading="loading" size="small" row-key="id" scrollable
                table-testid="notifications-table" attention="queue" :empty-text="emptyText"
                :row-class="(d: NotificationItem) => (d.is_read ? null : 'row-unread')"
                lazy :rows="PAGE_SIZE" :paginator="total > PAGE_SIZE"
                :total-records="total" :total="total" :load-all="loadAllRows"
                :first="(page - 1) * PAGE_SIZE"
                :selected-keys="selectedKeys" :selectable="unreadRow"
                @page="onPage($event.page + 1)" @toggle-key="toggleKey" @toggle-all="toggleAll">
        <template #filters>
          <span class="f-search">
            <i class="pi pi-search" />
            <InputText v-model="fQ" placeholder="Поиск: название или текст" size="small" class="w100"
                       data-testid="filter-nq" @input="debounced" />
          </span>
          <!-- варианты — facets ответа «название (число)»; смена поиска перечитывает их -->
          <Select v-model="fEvent" :options="eventOptions" option-label="label" option-value="value"
                  placeholder="Вид" size="small" show-clear class="f-field"
                  data-testid="filter-nevent" @update:model-value="reload" />
        </template>
        <template #quick>
          <!-- число — по всем уведомлениям пользователя (unread_total), фильтр не влияет -->
          <FilterChips :model-value="unreadOnly ? ['unread'] : []" :multiple="false"
                       testid="unread" aria-label="Прочтение"
                       :options="[{ value: 'unread', label: 'Непрочитанные', count: unreadTotal }]"
                       @update:model-value="setUnread($event.includes('unread'))" />
        </template>
        <template #actions>
          <Button label="Прочитать все" icon="pi pi-check-double" size="small" severity="secondary"
                  text data-testid="notifications-read-all" :disabled="!unreadTotal" @click="readAll" />
          <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                  aria-label="Обновить" data-testid="notifications-refresh"
                  v-tooltip.top="'Обновить'" @click="reload" />
        </template>
        <!-- телефон: время и вид — строкой под текстом (список уведомлений, как в почтовых
             и мобильных приложениях); отдельные колонки скрыты: на 390 px они прятали текст
             за горизонтальной прокруткой (заказчик 20.12: «журнал читаем») -->
        <Column v-if="!narrow" field="created_at" header="Время" style="width: 160px">
          <template #body="{ data: n }">{{ when(n.created_at) }}</template>
        </Column>
        <!-- код вида — только в подсказке (как коды прав в матрице: код — не основной текст);
             kind-cell держит зазор иконки и названия: перенос строки в шаблоне Vue
             схлопывает, без flex они клеятся вплотную -->
        <Column v-if="!narrow" header="Вид" style="width: 200px">
          <template #body="{ data: n }">
            <div v-tooltip.top="`${kindTitle(n.event)} (${n.event})`" class="kind-cell">
              <i :class="icons[n.event] || 'pi pi-bell'" class="kind-icon" />
              <span class="kind-title">{{ kindTitle(n.event) }}</span>
            </div>
          </template>
        </Column>
        <Column header="Текст">
          <template #body="{ data: n }">
            <!-- блок держит текст не уже 240 px: min-width на ячейке таблица игнорирует,
                 на телефоне текст сжимался до четырёх слов в строке -->
            <div class="n-text" :class="{ 'n-text-phone': narrow }">
              <div class="n-title">{{ n.title }}</div>
              <div v-if="n.body" class="muted small n-body">{{ n.body }}</div>
              <div v-if="narrow" class="muted small n-meta" data-testid="notification-meta">
                {{ when(n.created_at, true) }} ·
                <span class="kind-cell"><i :class="icons[n.event] || 'pi pi-bell'" class="kind-icon" /> {{ kindTitle(n.event) }}</span>
              </div>
            </div>
          </template>
        </Column>
        <Column v-if="!narrow" header="Прочитано" style="width: 120px" header-class="col-read" body-class="col-read">
          <template #body="{ data: n }">
            <Tag :value="n.is_read ? 'прочитано' : 'не прочитано'" style="white-space: nowrap"
                 :severity="n.is_read ? 'secondary' : 'warn'"
                 :data-testid="`notification-read-${n.id}`" />
          </template>
        </Column>
        <!-- действия — в колонке, строка не кнопка; «Открыть» есть только с адресом.
             Колонка закреплена справа на любом экране (заказчик 20.12), на телефоне
             уплотняется до значков (AppTable) -->
        <Column header="Действия" style="width: 110px" frozen align-frozen="right"
                 header-class="col-actions" body-class="col-actions">
          <template #body="{ data: n }">
            <Button v-if="n.url" icon="pi pi-eye" text rounded size="small" severity="secondary"
                    aria-label="Открыть" :data-testid="`notification-open-${n.id}`"
                    v-tooltip.top="n.url || undefined" @click="open(n)" />
            <Button v-if="!n.is_read" icon="pi pi-check" text rounded size="small" severity="secondary"
                    aria-label="Прочитать" :data-testid="`notification-mark-${n.id}`"
                    v-tooltip.top="'Прочитать'" @click="mark(n)" />
          </template>
        </Column>
      </AppTable>
      <MassActionBar :count="selectedKeys.size" :busy="marking" @clear="clearSelection">
        <Button label="Прочитать выбранные" size="small" severity="info" text :loading="marking"
                data-testid="notifications-read-selected" @click="readSelected" />
      </MassActionBar>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import AppTable from '../components/AppTable.vue'
import FilterChips from '../components/FilterChips.vue'
import MassActionBar from '../components/MassActionBar.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { notificationsApi, type NotificationItem } from '../api/endpoints'
import { fetchAll } from '../domain/fetchAll'
import { useNarrowScreen } from '../composables/useNarrowScreen'

const router = useRouter()

const PAGE_SIZE = 30
const rows = ref<NotificationItem[]>([])
const total = ref(0)
const unreadTotal = ref(0)
const events = ref<Record<string, number>>({})
const kinds = ref<Record<string, string>>({})
const page = ref(1)
const loading = ref(false)
const fQ = ref('')
const fEvent = ref<string | null>(null)
// Т12/D9: «Непрочитанные» нажата по умолчанию — непрочитанные первым запросом
// (unread=true), свежие сверху; прочитанные — по снятию плашки
const unreadOnly = ref(true)

/** пустое состояние (К5): под «Непрочитанными» называет, где прочитанные */
const emptyText = computed(() => unreadOnly.value
  ? 'Непрочитанных нет — прочитанные показаны снятием плашки «Непрочитанные»'
  : 'Уведомлений нет')

/** карта «прикольных» иконок видов (из карточек; неизвестный вид — колокольчик) */
const icons: Record<string, string> = {
  'stage-started': 'pi pi-flag', 'peer-assignment': 'pi pi-star',
  'deadline-reminder': 'pi pi-clock', 'calibration-started': 'pi pi-sliders-h',
  'host-assigned': 'pi pi-crown', 'nomination-decision': 'pi pi-arrow-circle-up',
  'leader-assessment-started': 'pi pi-pencil', 'cycle-broadcast': 'pi pi-megaphone', 'cycle-cancelled': 'pi pi-ban',
  'cycle-closed': 'pi pi-check-circle', 'self-edit-request': 'pi pi-file-edit',
  'self-edit-decision': 'pi pi-file-check',
}

const eventOptions = computed(() =>
  Object.entries(events.value).map(([value, count]) => ({
    value, label: `${kinds.value[value] ?? value} (${count})`,
  })))
const kindTitle = (code: string) => kinds.value[code] ?? code

/** «дд.ММ.гггг ЧЧ:мм» — как в журналах системы; на узком экране — без года */
function when(iso: string | null, short = false): string {
  if (!iso) return '—'
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  const date = short ? `${pad(d.getDate())}.${pad(d.getMonth() + 1)}`
    : `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`
  return `${date} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** одна страница журнала текущими фильтрами — та же для таблицы и для выгрузки */
function listPage(page: number) {
  return notificationsApi.mine({
    unread: unreadOnly.value || undefined,
    event: fEvent.value || undefined,
    q: fQ.value.trim() || undefined,
    page, page_size: PAGE_SIZE,
  })
}

async function load() {
  loading.value = true
  try {
    const res = await listPage(page.value)
    rows.value = res.items
    total.value = res.total
    unreadTotal.value = res.unread_total
    events.value = res.events
    kinds.value = res.kinds
    // колокольчик шапки — в ногу с листом: первый запрос листа заводит приветствие
    // первого входа, а счётчик шапки успел сойти раньше и остался бы нулём
    window.dispatchEvent(new CustomEvent('prtool:refresh-unread'))
  } finally {
    loading.value = false
  }
}

/** «Скачать таблицу»: все уведомления под фильтрами, страница за страницей */
const loadAllRows = () => fetchAll(listPage, PAGE_SIZE)

function reload() {
  page.value = 1
  void load()
}

function onPage(p: number) {
  page.value = p
  void load()
}

function setUnread(on: boolean) {
  unreadOnly.value = on
  reload()
}

let debounce: ReturnType<typeof setTimeout> | undefined
function debounced() {
  clearTimeout(debounce)
  debounce = setTimeout(reload, 300)
}

/** счётчики после отметки: строка, плашка, колокольчик шапки */
function afterMark(n: NotificationItem) {
  n.is_read = true
  unreadTotal.value = Math.max(0, unreadTotal.value - 1)
  window.dispatchEvent(new CustomEvent('prtool:refresh-unread'))
}

async function open(n: NotificationItem) {
  if (!n.is_read) {
    await notificationsApi.markRead(n.id)
    afterMark(n)
  }
  // диплинк: клик по уведомлению с url ведёт по адресу (9.1);
  // старые записи хранят "/#/path" — роутеру нужен путь без hash-префикса
  void router.push(n.url!.replace(/^\/#/, ''))
}

async function mark(n: NotificationItem) {
  await notificationsApi.markRead(n.id)
  afterMark(n)
}

// --- массовая отметка (заказчик 20.12): выбор по ключам — переживает смену страницы;
//     галочка — только у непрочитанных (у прочитанных отмечать нечего)
const narrow = useNarrowScreen()
const selectedKeys = ref(new Set<string>())
const marking = ref(false)
/** галочка — только у непрочитанной строки: прочитанное отмечать нечего */
const unreadRow = (row: object) => !(row as NotificationItem).is_read
function toggleKey(key: string) {
  const next = new Set(selectedKeys.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  selectedKeys.value = next
}
/** «все» — непрочитанные строки текущей страницы */
function toggleAll(checked: boolean) {
  const unread = rows.value.filter((n) => !n.is_read).map((n) => String(n.id))
  selectedKeys.value = checked ? new Set([...selectedKeys.value, ...unread])
    : new Set([...selectedKeys.value].filter((k) => !unread.includes(k)))
}
function clearSelection() { selectedKeys.value = new Set() }

/** один запрос с id выбранных; строки и счётчик — по числу непрочитанных из ответа */
async function readSelected() {
  marking.value = true
  try {
    const ids = [...selectedKeys.value].map(Number)
    const { updated } = await notificationsApi.read(ids)
    for (const n of rows.value) if (selectedKeys.value.has(String(n.id))) n.is_read = true
    unreadTotal.value = Math.max(0, unreadTotal.value - updated)
    window.dispatchEvent(new CustomEvent('prtool:refresh-unread'))
    clearSelection()
    // при фильтре «Непрочитанные» отмеченные уходят из списка — состав знает сервер
    if (unreadOnly.value) void load()
  } catch { /* raise уже показал ошибку — вторым каналом не дублируем */ } finally {
    marking.value = false
  }
}

async function readAll() {
  await notificationsApi.readAll()
  unreadTotal.value = 0
  window.dispatchEvent(new CustomEvent('prtool:refresh-unread'))
  reload()
}

onMounted(reload)
</script>

<style scoped>
.kind-icon { color: var(--t-primary); }
/* иконка вида и название — с зазором (inline-flex: и в колонке «Вид», и строкой в
   телефонной мете, где flex-блок уехал бы на новую строку) */
.kind-cell { display: inline-flex; align-items: center; gap: 6px; }
.n-text { min-width: 240px; }
.n-text-phone { min-width: 0; }
.n-title { font-weight: 600; overflow-wrap: anywhere; }
.n-body { overflow-wrap: anywhere; }
/* непрочитанная строка выделяется, как выделялась в карточках (голубой фон) */
:deep(tr.row-unread > td) { background: var(--t-primary-tint); }
@media (max-width: 800px) {
  /* телефон: время и вид — строкой под текстом, колонки «Время», «Вид» и «Прочитано»
     скрыты (узкий экран — композабл; непрочитанное видно подсветкой строки и плашкой
     «Непрочитанные»); текст занимает остаток ширины без прокрутки; колонка действий —
     значками, прибита всегда (заказчик 20.12) */
  :deep(.col-actions) { width: 76px !important; min-width: 76px !important; }
}
</style>
