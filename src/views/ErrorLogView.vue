<template>
  <!-- Журнал ошибок сессии (openspec: error-journal): записи живёт в памяти браузера
       (src/api/errors.ts) до обновления страницы; «Скопировать всё» — путь в поддержку.
       Держателю права журнала рассылки внизу видны сбои доставки — неотправленные
       системные уведомления (GET /admin/notifications/outbox?status=failed) -->
  <div class="page">
    <section class="journal" data-testid="error-log">
      <div class="journal-head">
        <div>
          <h1 class="journal-title">Журнал ошибок</h1>
          <p class="muted small journal-note">{{ EXPLAIN }}</p>
        </div>
      </div>
      <!-- журнал целиком в памяти: фильтры и сортировка на клиенте -->
      <AppTable :value="shown" size="small" scrollable table-testid="error-log-table"
                :empty-text="EXPLAIN">
        <template #filters>
          <span class="f-search">
            <i class="pi pi-search" />
            <InputText v-model="q" placeholder="Поиск: сообщение или экран" size="small" class="w100"
                       data-testid="error-log-q" />
          </span>
          <Select v-model="kind" :options="kindOptions" option-label="label" option-value="value"
                  placeholder="Вид" size="small" show-clear class="f-field"
                  data-testid="error-log-kind" />
        </template>
        <template #actions>
          <Button icon="pi pi-copy" text rounded size="small" severity="secondary"
                  aria-label="Скопировать всё" data-testid="error-log-copy-all"
                  v-tooltip.top="'Скопировать всё'" @click="copyAll" />
          <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                  aria-label="Обновить" data-testid="error-log-refresh"
                  v-tooltip.top="'Обновить'" @click="refresh" />
        </template>
        <Column field="at" header="Время" sortable style="width: 150px">
          <template #body="{ data: e }">{{ when(e.at) }}</template>
        </Column>
        <Column field="kind" header="Вид" sortable style="width: 150px">
          <template #body="{ data: e }">{{ KINDS[e.kind] || e.kind }}</template>
        </Column>
        <Column header="Сообщение" style="min-width: 220px">
          <template #body="{ data: e }">
            <span class="wrap">{{ e.message }}</span>
          </template>
        </Column>
        <!-- ширина под заголовок с сортировкой: в 110 px «Код ответа» рвался на две строки -->
        <Column field="status" header="Код ответа" sortable style="width: 140px">
          <template #body="{ data: e }">{{ e.status ?? '—' }}</template>
        </Column>
        <Column header="Экран" style="width: 180px">
          <template #body="{ data: e }">
            <span v-if="e.route" class="wrap" v-tooltip.top="e.url || undefined">{{ screen(e.route) }}</span>
            <span v-else class="muted">—</span>
          </template>
        </Column>
        <Column header="Действия" style="width: 96px">
          <template #body="{ data: e }">
            <Button icon="pi pi-copy" text rounded size="small" severity="secondary"
                    aria-label="Скопировать запись" :data-testid="`error-log-copy-${e.at}`"
                    v-tooltip.top="'Скопировать'" @click="copyOne(e)" />
          </template>
        </Column>
      </AppTable>
    </section>

    <!-- сбои доставки — только с правом журнала рассылки: без права ни блока, ни запроса -->
    <section v-if="canDeliveryLog" class="journal" data-testid="delivery-failures">
      <div class="journal-head">
        <div>
          <h2 class="journal-title">Сбои доставки</h2>
          <p class="muted small journal-note">
            Системные уведомления, которые не удалось доставить. Полный журнал —
            «Лог рассылки» в админке.
          </p>
        </div>
      </div>
      <AppTable :value="failed" :loading="failedLoading" size="small" row-key="id" scrollable
                table-testid="delivery-table" empty-text="Неотправленных уведомлений нет">
        <Column field="created_at" header="Время" style="width: 150px">
          <template #body="{ data: m }">{{ m.created_at ? when(m.created_at) : '—' }}</template>
        </Column>
        <Column field="channel" header="Канал" style="width: 110px">
          <template #body="{ data: m }">
            <Tag :value="m.channel"
                 :severity="m.channel === 'email' || m.channel === 'mattermost' ? 'warn' : 'info'" />
          </template>
        </Column>
        <Column field="recipient" header="Получатель" style="width: 200px">
          <template #body="{ data: m }"><span class="wrap">{{ m.recipient }}</span></template>
        </Column>
        <Column header="Вид" style="width: 200px">
          <template #body="{ data: m }">
            <div>{{ kindTitle(m.event) }}</div>
            <div class="muted small">{{ m.event }}</div>
          </template>
        </Column>
        <Column header="Причина" style="min-width: 200px">
          <template #body="{ data: m }"><span class="wrap">{{ m.last_error || '—' }}</span></template>
        </Column>
        <Column header="Действие" style="width: 140px">
          <template #body>
            <router-link to="/admin/outbox?status=failed" class="ulink">Лог рассылки</router-link>
          </template>
        </Column>
      </AppTable>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import AppTable from '../components/AppTable.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { useToast } from 'primevue/usetoast'
import { getErrorLog, type ErrorEntry } from '../api/errors'
import { deliveryApi } from '../api/endpoints'
import { useAuth } from '../stores/auth'

const toast = useToast()
const auth = useAuth()
const canDeliveryLog = computed(() => auth.can('ROLE_R_DELIVERY_LOG'))

const EXPLAIN = 'Сюда попадают ошибки действий в этой сессии браузера: ошибка запроса '
  + 'к серверу, сбой отрисовки, необработанное исключение. Записи хранятся в памяти '
  + 'до обновления страницы. Что-то сломалось — «Скопировать всё» и передайте в поддержку.'

const KINDS: Record<string, string> = {
  api: 'запрос к серверу', render: 'сбой отрисовки', unhandled: 'исключение',
}

// --- журнал сессии
const all = ref<ErrorEntry[]>([])
const q = ref('')
const kind = ref<string | null>(null)

const kindOptions = computed(() =>
  Object.keys(KINDS).map((k) => ({
    value: k,
    label: `${KINDS[k]} · ${all.value.filter((e) => e.kind === k).length}`,
  })))

/** журнал в памяти: поиск и вид сужают на клиенте, таблица показывает суженный список */
const shown = computed(() => {
  const text = q.value.trim().toLowerCase()
  return all.value.filter((e) =>
    (!kind.value || e.kind === kind.value)
    && (!text || [e.message, e.route, e.url].some((s) => (s || '').toLowerCase().includes(text))))
})

function refresh() {
  all.value = [...getErrorLog()]
}

/** «дд.ММ.гггг ЧЧ:мм» — локальное время записи, как в журнале переходов */
function when(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** маршрут экрана — location.hash без решётки; полный адрес в подсказке */
function screen(route: string): string {
  return route.replace(/^#/, '') || route
}

async function copyText(text: string) {
  await navigator.clipboard.writeText(text)
  toast.add({ severity: 'success', summary: 'Скопировано', life: 3000 })
}

function copyAll() {
  void copyText(JSON.stringify(getErrorLog(), null, 1))
}

function copyOne(e: ErrorEntry) {
  void copyText(JSON.stringify(e, null, 1))
}

// новая запись журнала — таблица перечитывается (счётчик шапки слушает то же событие)
function onLogged() { refresh() }
onMounted(() => {
  refresh()
  window.addEventListener('prtool:error-logged', onLogged)
})
onBeforeUnmount(() => window.removeEventListener('prtool:error-logged', onLogged))

// --- сбои доставки (только с правом ROLE_R_DELIVERY_LOG)
const PAGE_SIZE = 50
const failed = ref<Awaited<ReturnType<typeof deliveryApi.outbox>>['items']>([])
const failedLoading = ref(false)
const kinds = ref<{ code: string; title: string }[]>([])
const kindTitle = (code: string) => kinds.value.find((k) => k.code === code)?.title ?? code

onMounted(() => {
  if (!canDeliveryLog.value) return
  failedLoading.value = true
  // последние неудачи одним листом (50 хватает: блок — обзор, полный журнал в админке)
  // shortcut: фиксированные 50 без пагинации | сбоев стабильно больше — пагинация
  deliveryApi.outbox({ status: 'failed', page: 1, page_size: PAGE_SIZE })
    .then((r) => { failed.value = r.items })
    .catch(() => undefined) // raise уже показал
    .finally(() => { failedLoading.value = false })
  deliveryApi.kinds().then((r) => { kinds.value = r.kinds }).catch(() => undefined)
})
</script>

<style scoped>
.wrap { overflow-wrap: anywhere; white-space: normal; }
</style>
