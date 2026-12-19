<template>
  <!-- Карточка пакета импорта (/admin/incoming/:id, change external-hr-events): кто и
       когда собрал пакет, что в нём было, какие кадровые события нашла процедура и что
       сделала по местам, решения по пакету; всё, что пакет изменил, — переходами и
       аудитом по ссылке на пакет (те же журналы, суженные фильтром; сущность записи —
       ссылкой на окно её переходов) -->
  <div class="batch-card" data-testid="incoming-card">
    <router-link to="/admin/incoming" class="ulink back" data-testid="incoming-back">
      ← К входящим изменениям
    </router-link>
    <Message v-if="failed" severity="error" :closable="false" data-testid="incoming-card-error">
      Пакет #{{ batchId }} не загрузился
    </Message>
    <p v-else-if="!card" class="muted small">Пакет загружается…</p>
    <template v-else>
      <h2 style="margin:0" data-testid="incoming-card-title">
        Пакет #{{ card.id }} — {{ importTypeLabel(card.type) }}
        <Tag :value="card.status" :severity="card.status === 'applied' ? 'success' : 'info'"
             data-testid="incoming-card-status" />
        <Tag v-if="card.pending" :value="`ждёт решений: ${card.pending}`" severity="warn"
             data-testid="incoming-card-pending" />
      </h2>
      <p class="muted small" data-testid="incoming-card-meta">
        Файл: {{ card.filename || '—' }} · Собрал: {{ card.author_email || 'не записан' }}
        · {{ when(card.created_at) }}<template v-if="card.applied_at"> · применён {{ when(card.applied_at) }}</template>
        · строк {{ card.rows_ok }}/{{ card.rows_total }}<template v-if="card.conflicts_count">
          · конфликтов {{ card.conflicts_count }}</template>
        · изменено записей: переходы {{ card.transitions }}, аудит {{ card.audit }}
      </p>
      <!-- сводка — запись на момент применения (история импорта): «ждёт решений» в ней
           относится к тому моменту, текущее состояние — ниже, по решениям -->
      <p v-if="card.summary" class="muted small summary" data-testid="incoming-card-summary">
        Сводка на момент применения: {{ card.summary }}
      </p>

      <section v-if="card.hr_events" class="journal" data-testid="incoming-card-events">
        <div class="journal-head">
          <div>
            <h2 class="journal-title">Кадровые события</h2>
            <p class="muted small journal-note">
              Что нашла процедура в кадрах пакета и что сделала по каждому месту.
            </p>
          </div>
        </div>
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
            <h2 class="journal-title">Решения по пакету</h2>
            <p class="muted small journal-note">
              Места в ручном приводе: примените или пропустите ждущие.
            </p>
          </div>
        </div>
        <HrDecisionsTable :decisions="card.decisions" :show-batch="false" closable
                          testid="batch-decisions" @changed="load" />
      </section>

      <section v-if="card.conflicts.length" class="journal" data-testid="incoming-card-conflicts">
        <div class="journal-head">
          <div><h2 class="journal-title">Конфликты строк: {{ card.conflicts.length }}</h2></div>
        </div>
        <ul class="conflicts">
          <li v-for="(c, i) in card.conflicts" :key="i">
            <template v-if="c.row !== undefined && c.row !== null">строка {{ c.row }}: </template>
            {{ c.error || c.email || JSON.stringify(c) }}
          </li>
        </ul>
      </section>

      <section class="journal" data-testid="incoming-card-journal">
        <div class="journal-head">
          <div>
            <h2 class="journal-title">Переходы</h2>
            <p class="muted small journal-note">
              Смены состояний, сделанные применением пакета и его решениями.
            </p>
          </div>
        </div>
        <TransitionsJournal embedded :import-batch-id="batchId" testid="batch-journal" />
      </section>

      <section class="journal" data-testid="incoming-card-audit">
        <div class="journal-head">
          <div>
            <h2 class="journal-title">Аудит</h2>
            <p class="muted small journal-note">
              Записи аудита со ссылкой на пакет: кто, что и что изменилось.
            </p>
          </div>
        </div>
        <Message v-if="auditFailed" severity="error" :closable="false" data-testid="batch-audit-error">
          Аудит пакета не загрузился.
        </Message>
        <AppTable v-else :value="audit" size="small" row-key="id" :loading="auditLoading"
                  table-testid="batch-audit" empty-text="Записей аудита по пакету нет">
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
    </template>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import AppTable from './AppTable.vue'
import HrDecisionsTable from './HrDecisionsTable.vue'
import HrEventsBlock from './HrEventsBlock.vue'
import TransitionsJournal from './TransitionsJournal.vue'
import Column from 'primevue/column'
import Message from 'primevue/message'
import Tag from 'primevue/tag'
import { adminApi, incomingApi, type AuditRow, type IncomingCard } from '../api/endpoints'
import { useEntityTransitions } from '../composables/useEntityTransitions'
import { useMachinesCatalog } from '../composables/useMachinesCatalog'
import { importTypeLabel } from '../domain/importTypes'

const props = defineProps<{ batchId: number }>()

const { open: openTransitions } = useEntityTransitions()
const { types, ensure } = useMachinesCatalog()

const card = ref<IncomingCard | null>(null)
const failed = ref(false)
const audit = ref<AuditRow[]>([])
const auditLoading = ref(false)
const auditFailed = ref(false)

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

/** карточка перечитывается по адресу; аудит пакета — тем же фильтром журнала аудита */
async function load() {
  failed.value = false
  try {
    card.value = await incomingApi.card(props.batchId)
  } catch {
    failed.value = true
    return
  }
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

watch(() => props.batchId, load)
onMounted(() => { void ensure(); void load() })
</script>

<style scoped>
.back { display: inline-block; margin-bottom: 8px; }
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
