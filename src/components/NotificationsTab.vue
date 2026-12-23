<template>
  <!-- Раздел «Журнал уведомлений» (change notifications-admin-registry): реестр
       уведомлений всех пользователей в приложении — получатель, вид, тема, время,
       прочтение; только чтение. Каталог видов — раздел «Виды уведомлений»; один раздел —
       одна таблица (заказчик 20.12). Панель — единый вид журналов (02-TABLES §«Журналы») -->
  <section class="journal">
    <div class="journal-head">
      <div>
        <h2 class="journal-title">Уведомления пользователей</h2>
        <p class="muted small journal-note">
          Уведомления всех пользователей в приложении: получатель, вид, тема, время, прочтение.
          Только чтение.
        </p>
      </div>
    </div>
    <!-- реестр — lazy: страницы и сортировка на сервере; фильтры — по колонкам -->
    <AppTable attention-exempt="журнал: журнал уведомлений — доставки читают, по записям не работают"
              :value="rows" :loading="loading" size="small" stripedRows scrollable
              table-testid="notifications" empty-text="Уведомлений по фильтру нет"
              lazy :rows="PAGE_SIZE" :paginator="total > PAGE_SIZE" :total-records="total" :total="total"
              :load-all="loadAllRows"
              :first="(page - 1) * PAGE_SIZE"
              @page="onPage($event.page + 1)"
              removable-sort :sort-field="sort.field.value" :sort-order="sort.order.value"
              @sort="sort.onSort">
      <template #filters>
        <Select v-model="fKind" :options="kindOptions" option-label="label" option-value="value"
                placeholder="Вид" size="small" show-clear filter class="f-field wide"
                data-testid="filter-notification-kind" @update:model-value="reload" />
        <Select v-model="fUser" :options="recipients" option-label="name" option-value="user_id"
                placeholder="Получатель" size="small" show-clear filter class="f-field"
                data-testid="filter-recipient" @update:model-value="reload" />
        <!-- формат — как у остальных пикеров системы («yy-mm-dd»: год четырёхзначный;
             «yyyy» в режиме диапазона PrimeVue печатает год дважды) -->
        <DatePicker v-model="period" selection-mode="range" date-format="yy-mm-dd" show-icon show-clear
                    hide-on-range-selection size="small" class="f-field wide" placeholder="Период"
                    input-id="notification-period" data-testid="filter-period"
                    @update:model-value="reload" />
      </template>
      <template #quick>
        <FilterChips :model-value="unreadOnly ? ['unread'] : []" :multiple="false"
                     testid="filter-notification" aria-label="Прочтение"
                     :options="[{ value: 'unread', label: 'Непрочитанные', count: counts.unread }]"
                     @update:model-value="setUnread($event.includes('unread'))" />
      </template>
      <template #actions>
        <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                aria-label="Обновить" v-tooltip.top="'Обновить'"
                @click="load().catch(() => undefined)" />
      </template>
      <Column header="Время" sortable sort-field="at" style="width: 150px">
        <template #body="{ data: n }">{{ when(n.created_at, true) }}</template>
      </Column>
      <Column field="recipient" header="Получатель" sortable style="width: 180px" />
      <Column header="Вид" sortable sort-field="event" style="width: 230px">
        <template #body="{ data: n }">
          <div>{{ kindTitle(n.event) }}</div>
          <div class="muted small">{{ n.event }}</div>
        </template>
      </Column>
      <Column field="title" header="Тема" />
      <Column header="Прочитано" sortable sort-field="read" style="width: 116px">
        <template #body="{ data: n }">
          <Tag :value="n.is_read ? 'прочитано' : 'не прочитано'"
               :severity="n.is_read ? 'secondary' : 'warn'"
               :data-testid="`notification-read-${n.id}`" />
        </template>
      </Column>
      <!-- куда ведёт уведомление — действием-значком в закреплённой колонке; строка не кнопка -->
      <Column header="Ссылка" style="width: 72px" frozen align-frozen="right">
        <template #body="{ data: n }">
          <Button v-if="n.url" icon="pi pi-external-link" text rounded size="small" severity="secondary"
                  aria-label="Открыть" v-tooltip.top="n.url"
                  :data-testid="`notification-open-${n.id}`" @click="open(n)" />
          <span v-else class="muted">—</span>
        </template>
      </Column>
    </AppTable>
  </section>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import FilterChips from './FilterChips.vue'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import Button from 'primevue/button'
import Column from 'primevue/column'
import DatePicker from 'primevue/datepicker'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { deliveryApi } from '../api/endpoints'
import type { NotificationRow } from '../api/endpoints'
import { fetchAll } from '../domain/fetchAll'
import { useServerSort } from '../composables/useServerSort'

const router = useRouter()
const PAGE_SIZE = 50
const rows = ref<NotificationRow[]>([])
const total = ref(0)
const counts = ref({ unread: 0 })
const page = ref(1)
const loading = ref(false)
const fKind = ref<string | null>(null)
const fUser = ref<number | null>(null)
const period = ref<(Date | null)[] | null>(null)
const unreadOnly = ref(false)
const recipients = ref<{ user_id: number; name: string }[]>([])

// каталог видов — названия в фильтре и колонке «Вид»
const kinds = ref<{ code: string; title: string }[]>([])
const kindOptions = computed(() => kinds.value.map((k) => ({ value: k.code, label: k.title })))
const kindTitle = (code: string) => kinds.value.find((k) => k.code === code)?.title ?? code

/** сортировка — серверная по колонкам реестра; третий клик снимает */
const sort = useServerSort(load)

function isoDate(d: Date | null | undefined): string | undefined {
  if (!d) return undefined
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function when(iso: string | null, time = false) {
  if (!iso) return '—'
  const d = new Date(iso)
  return time ? d.toLocaleString('ru') : d.toLocaleDateString('ru')
}

/** ссылка уведомления ведёт внутрь приложения — переход роутером, без перезагрузки */
function open(n: NotificationRow) {
  if (n.url) void router.push(n.url)
}

/** одна страница реестра текущими фильтрами — та же для таблицы и для выгрузки */
function listPage(page: number) {
  return deliveryApi.notifications({
    event: fKind.value || undefined,
    user_id: fUser.value ?? undefined,
    date_from: isoDate(period.value?.[0]),
    date_to: isoDate(period.value?.[1]),
    unread: unreadOnly.value || undefined,
    page, page_size: PAGE_SIZE, ...sort.query(),
  })
}

async function load() {
  loading.value = true
  try {
    const res = await listPage(page.value)
    rows.value = res.items
    total.value = res.total
    counts.value = res.counts
  } finally {
    loading.value = false
  }
}

/** «Скачать таблицу»: все уведомления под фильтрами, страница за страницей */
const loadAllRows = () => fetchAll(listPage, PAGE_SIZE)

function reload() {
  page.value = 1
  load().catch(() => undefined)
}

function onPage(p: number) {
  page.value = p
  load().catch(() => undefined)
}

function setUnread(on: boolean) {
  unreadOnly.value = on
  reload()
}

async function loadRecipients() {
  recipients.value = await deliveryApi.notificationRecipients()
}

async function loadKinds() {
  kinds.value = (await deliveryApi.kinds()).kinds
}

onMounted(() => {
  loadKinds().catch(() => undefined)
  loadRecipients().catch(() => undefined)
  load().catch(() => undefined)
})
</script>
