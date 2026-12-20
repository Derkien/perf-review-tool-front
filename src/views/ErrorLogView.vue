<template>
  <!-- Журнал ошибок (openspec: error-journal, приёмка 20.12): записи живут в
       localStorage 48 часов, ключ по пользователю (src/api/errors.ts); «Скопировать всё»
       — путь в поддержку. Вкладка «Сбои доставки» (право ROLE_R_DELIVERY_LOG) — тот же
       журнал рассылки, что в админке, с фильтром «не отправлено». -->
  <div class="page">
    <h1>Журнал ошибок</h1>
    <!-- lazy: содержимое вкладки монтируется при открытии — сбои запрашиваются
         только когда вкладку открыли -->
    <Tabs :value="activeTab" lazy data-testid="error-log-tabs" @update:value="goTab">
      <TabList>
        <Tab value="errors" data-testid="tab-errors">Ошибки</Tab>
        <!-- вкладка только с правом журнала рассылки: без права ни вкладки, ни запроса -->
        <Tab v-if="canDeliveryLog" value="delivery" data-testid="tab-delivery">Сбои доставки</Tab>
      </TabList>
      <TabPanels>
        <TabPanel value="errors">
          <section class="journal" data-testid="error-log">
            <div class="journal-head">
              <p class="muted small journal-note">{{ EXPLAIN }}</p>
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
                <Button icon="pi pi-trash" text rounded size="small" severity="secondary"
                        aria-label="Очистить журнал" data-testid="error-log-clear"
                        v-tooltip.top="'Очистить журнал'" @click="clearJournal" />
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
        </TabPanel>
        <!-- тот же журнал, что «Лог рассылки», сразу с фильтром «не отправлено»;
             TabPanel рендерит только активную вкладку — без открытия вкладки запроса нет -->
        <TabPanel v-if="canDeliveryLog" value="delivery">
          <OutboxLogTab preset-status="failed" />
        </TabPanel>
      </TabPanels>
    </Tabs>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import OutboxLogTab from '../components/OutboxLogTab.vue'
import AppTable from '../components/AppTable.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tab from 'primevue/tab'
import TabList from 'primevue/tablist'
import TabPanel from 'primevue/tabpanel'
import TabPanels from 'primevue/tabpanels'
import Tabs from 'primevue/tabs'
import { useToast } from 'primevue/usetoast'
import { clearErrorLog, getErrorLog, type ErrorEntry } from '../api/errors'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useAuth } from '../stores/auth'

const toast = useToast()
const auth = useAuth()
const confirm = useAppConfirm()
const route = useRoute()
const router = useRouter()
const canDeliveryLog = computed(() => auth.can('ROLE_R_DELIVERY_LOG'))

const EXPLAIN = 'Сюда попадают ошибки действий в этом браузере: ошибка запроса '
  + 'к серверу, сбой отрисовки, необработанное исключение. Записи хранятся 48 часов, '
  + 'сверх 500 последних — удаляются. Что-то сломалось — «Скопировать всё» '
  + 'и передайте в поддержку.'

const KINDS: Record<string, string> = {
  api: 'запрос к серверу', render: 'сбой отрисовки', unhandled: 'исключение',
}

// --- вкладки: активная — в адресе (?tab=delivery), рефреш и ссылка её сохраняют;
// чужая вкладка в адресе без права не открывается (раздел остаётся на «Ошибках»)
const activeTab = computed(() =>
  route.query.tab === 'delivery' && canDeliveryLog.value ? 'delivery' : 'errors')

function goTab(v: string | number) {
  const tab = String(v)
  if (tab === activeTab.value) return
  void router.replace({ query: { ...route.query, tab: tab === 'errors' ? undefined : tab } })
}

// --- журнал ошибок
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
function screen(routeHash: string): string {
  return routeHash.replace(/^#/, '') || routeHash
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

async function clearJournal() {
  const n = getErrorLog().length
  const answer = await confirm.ask({
    header: 'Очистить журнал ошибок',
    message: `Что: все записи журнала этого браузера (${n}). Действие необратимо.`,
    okLabel: 'Очистить',
    danger: true,
  })
  if (answer === null) return
  clearErrorLog()
}

// новая запись или очистка — таблица перечитывается (счётчик шапки слушает то же событие)
function onLogged() { refresh() }
onMounted(() => {
  refresh()
  window.addEventListener('prtool:error-logged', onLogged)
})
onBeforeUnmount(() => window.removeEventListener('prtool:error-logged', onLogged))
</script>

<style scoped>
.wrap { overflow-wrap: anywhere; white-space: normal; }
</style>
