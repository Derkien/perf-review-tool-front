<template>
  <!-- Журнал — единый паттерн журналов (02-TABLES §«Журналы»): заголовок панели
       слева, описание под заголовком, ниже — таблица со своим блоком фильтров;
       «Обновить» — в прибитом блоке фильтров (слот #actions) -->
  <section class="journal">
    <div class="journal-head">
      <div>
        <h2 class="journal-title">Журнал рассылки</h2>
        <p class="muted small journal-note">
          Все доставки уведомлений (in-app и email): канал, событие, адресат, статус, попытки, ошибка.
        </p>
      </div>
    </div>
    <AppTable :value="items" size="small" :loading="loading" table-testid="outbox-table"
             lazy :rows="PAGE_SIZE" :paginator="total > PAGE_SIZE" :total-records="total" :total="total"
             :load-all="loadAllRows"
             :first="(page - 1) * PAGE_SIZE" @page="onPage($event.page + 1)"
             removable-sort :sort-field="sort.field.value" :sort-order="sort.order.value"
             @sort="sort.onSort">
    <template #filters>
      <Select v-model="channel" :options="CHANNELS" placeholder="Канал" show-clear size="small"
              class="f-field" data-testid="filter-channel" @change="reload" />
      <!-- вид — из каталога видов (тот же источник, что рассылка): название вида, код — в строке -->
      <Select v-model="event" :options="kindOptions" option-label="label" option-value="value"
              placeholder="Вид" show-clear filter size="small" class="f-field wide"
              data-testid="filter-event" @change="reload" />
      <Select v-model="status" :options="STATUSES" placeholder="Статус" show-clear size="small"
              class="f-field" data-testid="filter-status" @change="reload" />
    </template>
    <template #actions>
      <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
              aria-label="Обновить" v-tooltip.top="'Обновить'" @click="load" />
    </template>
    <Column field="at" header="Время" sortable>
      <template #body="{ data: m }">{{ m.created_at ? new Date(m.created_at).toLocaleString('ru') : '' }}</template>
    </Column>
    <Column field="channel" header="Канал" sortable>
      <template #body="{ data: m }">
        <Tag :value="m.channel"
             :severity="m.channel === 'email' || m.channel === 'mattermost' ? 'warn' : 'info'" />
      </template>
    </Column>
    <Column field="event" header="Событие" sortable>
      <template #body="{ data: m }">
        <div>{{ kindTitle(m.event) }}</div>
        <div class="muted small">{{ m.event }}</div>
      </template>
    </Column>
    <Column field="recipient" header="Адресат" sortable />
    <Column field="status" header="Статус" sortable>
      <template #body="{ data: m }">
        <Tag :value="m.status" :severity="STATUS_SEVERITY[m.status] || 'secondary'"
             v-tooltip.top="m.last_error || undefined" />
      </template>
    </Column>
    <Column field="attempts" header="Попытки" sortable />
    <Column header="Ошибка">
      <template #body="{ data: m }">
        <span class="small muted">{{ m.last_error || '—' }}</span>
      </template>
    </Column>
    </AppTable>
  </section>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { deliveryApi } from '../api/endpoints'
import type { NotificationKind } from '../api/endpoints'
import { fetchAll } from '../domain/fetchAll'
import { useServerSort } from '../composables/useServerSort'

const CHANNELS = ['inapp', 'log', 'email', 'mattermost']
const STATUSES = ['sent', 'pending', 'failed', 'skipped']
const STATUS_SEVERITY: Record<string, string> = {
  sent: 'success', pending: 'info', failed: 'danger', skipped: 'warn',
}

/** presetStatus — фильтр статуса при встраивании (раздел «Журнал ошибок» → вкладка
 *  «Сбои доставки»: сразу «не отправлено»); статус из адреса (?status=) остаётся сильнее */
const props = defineProps<{ presetStatus?: string }>()

const PAGE_SIZE = 50
const channel = ref<string | null>(null)
const status = ref<string | null>(props.presetStatus ?? null)
const event = ref<string | null>(null)
const kinds = ref<NotificationKind[]>([])
const kindOptions = computed(() => kinds.value.map((k) => ({ value: k.code, label: k.title })))
/** событие в строке — названием вида; вида нет в каталоге (не бывает) — кодом */
const kindTitle = (code: string) => kinds.value.find((k) => k.code === code)?.title ?? code
const items = ref<Awaited<ReturnType<typeof deliveryApi.outbox>>['items']>([])
const total = ref(0)
const page = ref(1)
const loading = ref(false)

/** сортировка — серверная по колонкам журнала; третий клик снимает */
const sort = useServerSort(load)

function reload() {
  page.value = 1
  load()
}

function onPage(p: number) {
  page.value = p
  load()
}

/** одна страница реестра текущими фильтрами — та же для таблицы и для выгрузки */
function listPage(page: number) {
  return deliveryApi.outbox({ channel: channel.value || undefined,
                              status: status.value || undefined,
                              event: event.value || undefined,
                              page, page_size: PAGE_SIZE,
                              ...sort.query() })
}

async function load() {
  loading.value = true
  try {
    const res = await listPage(page.value)
    items.value = res.items
    total.value = res.total
  } finally {
    loading.value = false
  }
}

/** «Скачать таблицу»: все доставки под фильтрами, страница за страницей */
const loadAllRows = () => fetchAll(listPage, PAGE_SIZE)

// ссылка со статусом (раздел «Журнал ошибок» → «Сбои доставки» /admin/outbox?status=failed):
// статус берётся из адреса один раз и расходуется — дальше им управляет поле фильтра;
// адрес очищается. Слушается, а не читается при монтировании: вкладка админки может
// быть уже смонтирована, и переход по ссылке при открытой админке тоже фильтрует.
let presetLoaded = false
const route = useRoute()
const router = useRouter()
watch(
  () => String(route.query.status || ''),
  (wanted) => {
    if (!wanted) return
    presetLoaded = true
    if (wanted !== status.value) {
      status.value = wanted
      page.value = 1
      load().catch(() => undefined)
    }
    void router.replace({ query: { ...route.query, status: undefined } })
  },
  { immediate: true })

onMounted(() => {
  deliveryApi.kinds().then((r) => { kinds.value = r.kinds }).catch(() => undefined)
  if (!presetLoaded) load().catch(() => undefined)
})
</script>
