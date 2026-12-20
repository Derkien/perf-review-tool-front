<template>
  <!-- Карточка пакета импорта (/admin/incoming/:id, change external-hr-events): кто и
       когда собрал пакет, что в нём было, какие кадровые события нашла процедура и что
       сделала по местам, решения по пакету; всё, что пакет изменил, — переходами и
       аудитом по ссылке на пакет (те же журналы, суженные фильтром; сущность записи —
       ссылкой на окно её переходов). Информация пакета — по вкладкам (заказчик 20.12:
       один раздел — одна таблица): «События и решения», «Журнал переходов», «Аудит»;
       активная вкладка — в адресе (?tab=), переживает рефреш -->
  <div class="batch-card" data-testid="incoming-card">
    <Message v-if="failed" severity="error" :closable="false" data-testid="incoming-card-error">
      Пакет #{{ batchId }} не загрузился
    </Message>
    <p v-else-if="!card" class="muted small">Пакет загружается…</p>
    <template v-else>
      <h2 style="margin:0" data-testid="incoming-card-title">
        Пакет #{{ card.id }} — {{ importTypeLabel(card.type) }}
        <Tag :value="card.status_label" :severity="IMPORT_STATUS_SEVERITY[card.status as ImportStatus]"
             data-testid="incoming-card-status" />
        <Tag v-if="card.pending" :value="`ждёт решений: ${card.pending}`" severity="warn"
             data-testid="incoming-card-pending" />
      </h2>
      <p class="muted small" data-testid="incoming-card-meta">
        Файл: {{ card.filename || '—' }} · Собрал: {{ card.author_email || 'не записан' }}
        · {{ when(card.created_at) }}<template v-if="card.applied_at"> · применён {{ when(card.applied_at) }}</template>
        · строк <ImportRowsCell :batch="card" />
        · изменено записей: переходы {{ card.transitions }}, аудит {{ card.audit }}
      </p>
      <!-- сводка — запись на момент применения (история импорта): «ждёт решений» в ней
           относится к тому моменту, текущее состояние — на вкладке, по решениям -->
      <p v-if="card.summary" class="muted small summary" data-testid="incoming-card-summary">
        Сводка на момент применения: {{ card.summary }}
      </p>
      <!-- черновик и истёкший в реестре пакетов: применения не было — сказано прямо, и работа
           с пакетом (мастер импорта) — одной кнопкой, а не пустыми вкладками журналов -->
      <Message v-if="card.status === 'draft' || card.status === 'expired'" severity="info" :closable="false"
               data-testid="incoming-card-draft">
        <template v-if="card.status === 'draft'">
          Пакет ещё черновик — применение не запускалось: события, переходы и аудит появятся после
          применения.
        </template>
        <template v-else>Срок черновика истёк — применить его нельзя; файл загружается заново.</template>
        <button v-if="auth.can('ROLE_C_IMPORT')" type="button" class="ulink"
                data-testid="incoming-card-continue" @click="continueDraft">
          {{ card.status === 'draft' ? 'Продолжить черновик' : 'Открыть пакет в мастере' }}</button>
      </Message>

      <!-- lazy: панель журнала и аудита собирается при первом открытии своей вкладки —
           не спрашивает данные, пока их не открыли. Черновику и истёкшему журналы не о чём:
           вкладки — только ошибки проверки, если они есть -->
      <Tabs v-if="!unapplied || card.conflicts.length" :value="tab" class="batch-tabs" lazy
            @update:value="setTab">
        <TabList>
          <Tab value="events">{{ unapplied ? `Ошибки проверки: ${card.conflicts.length}` : 'События и решения' }}</Tab>
          <Tab v-if="!unapplied" value="journal">Журнал переходов · {{ card.transitions }}</Tab>
          <Tab v-if="!unapplied" value="audit">Аудит · {{ card.audit }}</Tab>
        </TabList>
        <TabPanels>
          <TabPanel value="events">
            <section v-if="card.hr_events" class="journal" data-testid="incoming-card-events">
              <!-- «ждёт решений» — по текущим решениям пакета (снимок событий хранит число
                   на момент применения и после решения не меняется) -->
              <HrEventsBlock :events="card.hr_events.events" :pending="card.pending" applied
                             :decisions="card.decisions" testid="batch-hr-events" />
            </section>
            <p v-else-if="card.status === 'applied'" class="muted small" data-testid="incoming-card-untracked">
              Пакет применён до отслеживания кадровых событий — последствия не записаны.
            </p>

            <section v-if="card.decisions.length" class="journal" data-testid="incoming-card-decisions">
              <div class="journal-head">
                <div>
                  <h3 class="journal-title">Решения по пакету</h3>
                  <p class="muted small journal-note">
                    Места в ручном приводе: примените или пропустите ждущие.
                  </p>
                </div>
              </div>
              <HrDecisionsTable :decisions="card.decisions" :show-batch="false"
                                testid="batch-decisions" @changed="load" />
            </section>

            <section v-if="card.conflicts.length" class="journal" data-testid="incoming-card-conflicts">
              <div class="journal-head">
                <div><h3 class="journal-title">Конфликты строк: {{ card.conflicts.length }}</h3></div>
              </div>
              <ul class="conflicts">
                <li v-for="(c, i) in card.conflicts" :key="i">
                  <template v-if="c.row !== undefined && c.row !== null">строка {{ c.row }}: </template>
                  {{ c.error || c.email || JSON.stringify(c) }}
                </li>
              </ul>
            </section>
          </TabPanel>

          <!-- переходы и аудит пакета грузятся при первом открытии своей вкладки -->
          <TabPanel v-if="!unapplied" value="journal">
            <section class="journal" data-testid="incoming-card-journal">
              <p class="muted small journal-note">
                Смены состояний, сделанные применением пакета и его решениями.
              </p>
              <TransitionsJournal embedded :import-batch-id="batchId" testid="batch-journal" />
            </section>
          </TabPanel>

          <TabPanel v-if="!unapplied" value="audit">
            <section class="journal" data-testid="incoming-card-audit">
              <p class="muted small journal-note">
                Записи аудита со ссылкой на пакет: кто, что и что изменилось.
              </p>
              <Message v-if="auditFailed" severity="error" :closable="false" data-testid="batch-audit-error">
                Аудит пакета не загрузился.
              </Message>
              <!-- фильтры в блоке таблицы (Т2): Действие — выбором, Кто/Сущность — поиск;
                   Время — запись журнала (без осмысленной плашки), Изменение — составная -->
              <AppTable v-else :value="filteredAudit" size="small" row-key="id" :loading="auditLoading"
                        table-testid="batch-audit" empty-text="Записей аудита по пакету нет">
                <template #filters>
                  <Select v-if="actionOptions.length" v-model="fAction" :options="actionOptions" show-clear
                          placeholder="Действие" size="small" class="f-field" data-testid="batch-audit-action-filter" />
                  <span class="f-search">
                    <i class="pi pi-search" />
                    <InputText v-model="fQ" placeholder="Поиск: кто, сущность" size="small" class="w100"
                               data-testid="batch-audit-q" />
                  </span>
                </template>
                <Column field="at" header="Время" style="width: 150px">
                  <template #body="{ data: a }">{{ when(a.at) }}</template>
                </Column>
                <Column field="user" header="Кто" style="min-width: 150px" />
                <Column header="Сущность" style="min-width: 220px">
                  <template #body="{ data: a }">
                    <button v-if="machineOf(a.entity)" type="button" class="ulink"
                            :data-testid="`batch-audit-entity-${a.id}`"
                            @click="openTransitions({ entityType: machineOf(a.entity)!, entityId: Number(a.entity_id) })">
                      {{ a.entity }}#{{ a.entity_id }}
                    </button>
                    <span v-else>{{ a.entity }}#{{ a.entity_id }}</span>
                  </template>
                </Column>
                <Column field="action" header="Действие" style="width: 170px" />
                <Column header="Изменение" style="min-width: 320px">
                  <template #body="{ data: a }">
                    <details v-if="a.before || a.after">
                      <summary class="muted small">показать</summary>
                      <pre class="diff">{{ JSON.stringify(a.before, null, 1) }} → {{ JSON.stringify(a.after, null, 1) }}</pre>
                    </details>
                    <span v-else class="muted">—</span>
                  </template>
                </Column>
              </AppTable>
            </section>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppTable from './AppTable.vue'
import HrDecisionsTable from './HrDecisionsTable.vue'
import HrEventsBlock from './HrEventsBlock.vue'
import TransitionsJournal from './TransitionsJournal.vue'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Tab from 'primevue/tab'
import TabList from 'primevue/tablist'
import TabPanel from 'primevue/tabpanel'
import TabPanels from 'primevue/tabpanels'
import Tabs from 'primevue/tabs'
import Tag from 'primevue/tag'
import { adminApi, incomingApi, type AuditRow, type IncomingCard } from '../api/endpoints'
import { useEntityTransitions } from '../composables/useEntityTransitions'
import { usePageLabel } from '../composables/usePageLabel'
import { useMachinesCatalog } from '../composables/useMachinesCatalog'
import { IMPORT_STATUS_SEVERITY, type ImportBatchRow } from '../domain/importBatch'
import { importTypeLabel } from '../domain/importTypes'
import { useAuth } from '../stores/auth'
import ImportRowsCell from './ImportRowsCell.vue'

type ImportStatus = ImportBatchRow['status']

const props = defineProps<{ batchId: number }>()

const route = useRoute()
const router = useRouter()
const { open: openTransitions } = useEntityTransitions()
const { types, ensure } = useMachinesCatalog()

const card = ref<IncomingCard | null>(null)
const failed = ref(false)
const audit = ref<AuditRow[]>([])
const auditLoading = ref(false)
// --- фильтры аудита (Т2, клиентские): действие — выбором из имеющихся,
//     кто и сущность — поиск ---
const fAction = ref<string | null>(null)
const fQ = ref('')
const actionOptions = computed(() =>
  [...new Set(audit.value.map((a) => a.action))].sort((a, b) => a.localeCompare(b, 'ru')))
const filteredAudit = computed(() => {
  const s = fQ.value.trim().toLowerCase()
  return audit.value.filter((a) =>
    (!fAction.value || a.action === fAction.value)
    && (!s || a.user.toLowerCase().includes(s)
      || `${a.entity}#${a.entity_id}`.toLowerCase().includes(s)))
})
const auditFailed = ref(false)

// --- вкладки карточки: активная — в адресе (?tab=), смена — заменой записи истории
//     (возврат из карточки ведёт к списку, а не перебирает вкладки)
const TABS = ['events', 'journal', 'audit'] as const
const tab = computed(() => {
  const t = String(route.query.tab || '')
  return (TABS as readonly string[]).includes(t) ? t : 'events'
})
function setTab(value: string | number) {
  const t = String(value)
  if (t === tab.value) return
  void router.replace({ query: { ...route.query, tab: t === 'events' ? undefined : t } })
}

/** подпись страницы для крошек каркаса («Perf Review › Пакеты импорта › Пакет #N»);
 *  возврат к списку — родительская крошка каркаса, отдельной стрелки у карточки нет */
const pageLabel = usePageLabel()

const auth = useAuth()

/** применения не было — черновик или истёкший: карточка не показывает пустые журналы */
const unapplied = computed(() => card.value?.status === 'draft' || card.value?.status === 'expired')

/** черновик продолжается на странице пакета своего направления — там, где он живёт */
function continueDraft() {
  const c = card.value
  if (c) void router.push(`/imports/${c.type}/${c.id}`)
}

/** «дд.ММ.гггг ЧЧ:мм» — локальное время */
function when(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** сущность аудита — машина журнала (в аудите тип пишется через дефис, в журнале —
 *  через подчёркивание); не машина (например, «import») — текстом */
function machineOf(entity: string): string | null {
  const underscored = entity.replace(/-/g, '_')
  return types.value.find((t) => t.type === entity || t.type === underscored)?.type ?? null
}

/** карточка перечитывается по адресу и после решения; аудит пакета — тем же фильтром
 *  журнала аудита, при каждом открытии вкладки «Аудит» (решения меняют записи) */
async function load() {
  failed.value = false
  try {
    card.value = await incomingApi.card(props.batchId)
    pageLabel.set(`Пакет #${card.value.id}`)
  } catch {
    failed.value = true
  }
}

async function loadAudit() {
  auditLoading.value = true
  auditFailed.value = false
  try {
    audit.value = (await adminApi.audit({ import_batch_id: props.batchId, page_size: 200 })).items
  } catch {
    auditFailed.value = true
  } finally {
    auditLoading.value = false
  }
}

watch(tab, (t) => { if (t === 'audit') void loadAudit() }, { immediate: true })
watch(() => props.batchId, load)
onMounted(() => { void ensure(); void load() })
</script>

<style scoped>
.batch-tabs { margin-top: 12px; }
.ulink { background: none; border: 0; padding: 0; cursor: pointer; font: inherit; text-align: left;
  color: var(--t-primary); text-decoration: none; }
a.ulink { color: var(--t-primary); }
.ulink:hover { text-decoration: underline; }
.summary { white-space: pre-line; margin: 4px 0 0; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.78rem; }
.conflicts { margin: 0; padding-left: 20px; font-size: 0.85rem; }
.diff { font-size: 0.72rem; max-width: 480px; overflow: auto; background: var(--t-surface-alt-2); padding: 6px;
  border-radius: 6px; }
</style>
