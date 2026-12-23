<template>
  <!-- Что пакет повлёк (change external-hr-events, Н.1): журнал переходов и аудит
       пакета — те же журналы, суженные ссылкой на пакет; вкладками рядом с итогом
       ступени «Результат» страницы пакета. Аудит — по праву ROLE_R_AUDIT (показывает
       вызывающий: право на журналы — у читателя аудита) -->
  <Tabs value="journal" lazy class="tracking-tabs" data-testid="import-tracking">
    <TabList>
      <Tab value="journal">Журнал переходов</Tab>
      <Tab value="audit">Аудит</Tab>
    </TabList>
    <TabPanels>
      <TabPanel value="journal">
        <section class="journal" data-testid="import-tracking-journal">
          <p class="muted small journal-note">
            Смены состояний, сделанные применением пакета и его решениями.
          </p>
          <TransitionsJournal embedded :import-batch-id="batchId" testid="batch-journal" />
        </section>
      </TabPanel>
      <TabPanel value="audit">
        <section class="journal" data-testid="import-tracking-audit">
          <p class="muted small journal-note">
            Записи аудита со ссылкой на пакет: кто, что и что изменилось.
          </p>
          <Message v-if="auditFailed" severity="error" :closable="false" data-testid="batch-audit-error">
            Аудит пакета не загрузился.
          </Message>
          <!-- фильтры в блоке таблицы (Т2): Действие — выбором, Кто/Сущность — поиск;
               Время — запись журнала (без осмысленной плашки), Изменение — составная -->
          <AppTable v-else attention-exempt="журнал: аудит действий по пакету импорта — записи читают, по ним не работают"
                    :value="filteredAudit" size="small" row-key="id" :loading="auditLoading"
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

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import AppTable from './AppTable.vue'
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
import { adminApi, type AuditRow } from '../api/endpoints'
import { useEntityTransitions } from '../composables/useEntityTransitions'
import { useMachinesCatalog } from '../composables/useMachinesCatalog'

const props = defineProps<{ batchId: number }>()

const { open: openTransitions } = useEntityTransitions()
const { types, ensure } = useMachinesCatalog()

const audit = ref<AuditRow[]>([])
const auditLoading = ref(false)
const auditFailed = ref(false)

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

/** аудит пакета — тем же фильтром журнала аудита */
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

onMounted(() => { void ensure(); void loadAudit() })
</script>

<style scoped>
.tracking-tabs { margin-top: var(--sp-2); }
.ulink { background: none; border: 0; padding: 0; cursor: pointer; font: inherit; text-align: left;
  color: var(--t-primary); text-decoration: none; }
a.ulink { color: var(--t-primary); }
.ulink:hover { text-decoration: underline; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.78rem; }
.diff { font-size: 0.72rem; max-width: 480px; overflow: auto; background: var(--t-surface-alt-2); padding: 6px;
  border-radius: 6px; }
</style>
