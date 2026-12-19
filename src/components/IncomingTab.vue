<template>
  <!-- Раздел «Входящие изменения» (change external-hr-events): очередь решений ручного
       привода, режимы мест и список кадровых пакетов — чем обернулся каждый. Пакет —
       сущность: список → карточка (/admin/incoming/:id). Панели — единый вид журналов
       (02-TABLES §«Журналы»): у каждой своя шапка; список — целиком в памяти,
       фильтры и сортировка на клиенте -->
  <div data-testid="incoming-tab">
    <section v-if="pending.length" class="journal" data-testid="incoming-pending">
      <div class="journal-head">
        <div>
          <h2 class="journal-title">Ждут решения: {{ pending.length }}</h2>
          <p class="muted small journal-note">
            Последствия мест в ручном приводе: пакет их не выполнил — примените или пропустите.
          </p>
        </div>
      </div>
      <HrDecisionsTable :decisions="pending" closable testid="pending-decisions" @changed="reload" />
    </section>

    <HrModesTable />

    <section class="journal" data-testid="incoming-batches">
      <div class="journal-head">
        <div>
          <h2 class="journal-title">Пакеты импорта</h2>
          <p class="muted small journal-note">
            Последние пакеты: кто собрал, что нашла процедура кадровых событий и что
            изменило применение — переходами и записями аудита.
          </p>
        </div>
      </div>
      <Message v-if="failed" severity="error" :closable="false" data-testid="incoming-error">
        Пакеты не загрузились — <button type="button" class="ulink" @click="load">обновить</button>.
      </Message>
      <AppTable v-else :value="rows" size="small" row-key="id" :loading="loading" :rows="50"
                table-testid="incoming-batches-table" empty-text="Пакетов с такими фильтрами нет">
        <template #filters>
          <Select v-model="fType" :options="typeOptions" option-label="label" option-value="value"
                  placeholder="Тип" size="small" show-clear class="f-field" data-testid="filter-incoming-type" />
          <Select v-model="fStatus" :options="STATUS_OPTIONS" option-label="label" option-value="value"
                  placeholder="Статус" size="small" show-clear class="f-field" data-testid="filter-incoming-status" />
          <span class="f-search">
            <i class="pi pi-search" />
            <InputText v-model="fQ" placeholder="Поиск: файл, автор" size="small" class="w100"
                       data-testid="filter-incoming-q" />
          </span>
        </template>
        <template #actions>
          <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                  aria-label="Обновить" v-tooltip.top="'Обновить'" data-testid="incoming-refresh"
                  @click="load" />
        </template>
        <Column field="created_at" header="Время" sortable style="width: 150px">
          <template #body="{ data: b }">{{ when(b.created_at) }}</template>
        </Column>
        <Column field="filename" header="Источник" sortable style="min-width: 250px">
          <template #body="{ data: b }">
            <router-link :to="`/admin/incoming/${b.id}`" class="ulink" :data-testid="`incoming-open-${b.id}`">
              {{ importTypeLabel(b.type) }} · {{ b.filename || 'без имени' }}
            </router-link>
          </template>
        </Column>
        <Column field="author_email" header="Автор" sortable style="min-width: 190px" />
        <Column field="status" header="Статус" sortable style="width: 120px">
          <template #body="{ data: b }">
            <Tag :value="b.status" :severity="b.status === 'applied' ? 'success' : 'info'" />
          </template>
        </Column>
        <Column field="rows_total" header="Строки" sortable style="width: 130px">
          <template #body="{ data: b }">
            {{ b.rows_ok }}/{{ b.rows_total }}<span v-if="b.conflicts_count" class="warn">
              · конфликтов {{ b.conflicts_count }}</span>
          </template>
        </Column>
        <Column field="events" header="События" sortable style="width: 100px" />
        <Column field="pending" header="Ждёт решений" sortable style="width: 150px">
          <template #body="{ data: b }">
            <Tag v-if="b.pending" :value="b.pending" severity="warn" :data-testid="`incoming-pending-${b.id}`" />
            <span v-else class="muted">—</span>
          </template>
        </Column>
        <Column header="Изменения" style="width: 200px">
          <template #body="{ data: b }">переходы {{ b.transitions }} · аудит {{ b.audit }}</template>
        </Column>
      </AppTable>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import AppTable from './AppTable.vue'
import HrDecisionsTable from './HrDecisionsTable.vue'
import HrModesTable from './HrModesTable.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { hrEventsApi, incomingApi, type HrDecision, type IncomingBatch } from '../api/endpoints'
import { importTypeLabel } from '../domain/importTypes'

const STATUS_OPTIONS = [{ value: 'applied', label: 'applied' }, { value: 'preview', label: 'preview' },
  { value: 'failed', label: 'failed' }]
const route = useRoute()

const batches = ref<IncomingBatch[]>([])
const pending = ref<HrDecision[]>([])
const loading = ref(false)
const failed = ref(false)
const fType = ref<string | null>(null)
const fStatus = ref<string | null>(null)
const fQ = ref('')

const typeOptions = computed(() => [...new Set(batches.value.map((b) => b.type))]
  .map((type) => ({ value: type, label: importTypeLabel(type) })))
const rows = computed(() => batches.value.filter((b) =>
  (!fType.value || b.type === fType.value)
  && (!fStatus.value || b.status === fStatus.value)
  && (!fQ.value.trim() || [b.filename, b.author_email]
    .some((s) => (s || '').toLowerCase().includes(fQ.value.trim().toLowerCase())))))

/** «дд.ММ.гггг ЧЧ:мм» — локальное время */
function when(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

async function load() {
  loading.value = true
  failed.value = false
  try {
    batches.value = await incomingApi.list()
    pending.value = await hrEventsApi.decisions()
  } catch {
    failed.value = true // raise уже показал ошибку; панель предлагает обновить
  } finally {
    loading.value = false
  }
}

/** после решения: очередь и число ждущих в списке перечитываются */
function reload() { void load() }

// вкладки админки не перемонтируются, список — в KeepAlive: возврат из карточки
// пакета и возврат на вкладку перечитывают очередь и список, фильтры — на месте
// (на live 19.12 очередь «Ждут решения» не появлялась у того, у кого вкладка
// уже была открыта)
watch(() => route.path, (path) => {
  if (path === '/admin/incoming') reload()
})

onMounted(load)
</script>

<style scoped>
.ulink { background: none; border: 0; padding: 0; cursor: pointer; font: inherit;
  text-align: left; color: var(--t-primary); text-decoration: none; }
a.ulink { color: var(--t-primary); }
.ulink:hover { text-decoration: underline; }
.warn { color: var(--t-warn); }
.muted { color: var(--t-text-subtle); }
</style>
