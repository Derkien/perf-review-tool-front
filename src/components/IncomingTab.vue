<template>
  <!-- Раздел «Пакеты импорта» (change external-hr-events): список кадровых пакетов —
       чем обернулся каждый. Пакет — сущность: список → карточка (/admin/incoming/:id).
       Ждущие решения — раздел «Решения по событиям», режимы мест — в настройках;
       один раздел — одна таблица (заказчик 20.12). Панель — единый вид журналов
       (02-TABLES §«Журналы»): шапка, затем таблица; список — целиком в памяти,
       фильтры и сортировка на клиенте -->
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
        <template #body="{ data: b }">{{ importWhen(b.created_at) }}</template>
      </Column>
      <Column field="filename" header="Источник" sortable style="min-width: 250px">
        <template #body="{ data: b }">{{ importTypeLabel(b.type) }} · {{ b.filename || 'без имени' }}</template>
      </Column>
      <Column field="author_email" header="Автор" sortable style="min-width: 190px" />
      <Column field="status" header="Статус" sortable style="width: 160px">
        <template #body="{ data: b }">
          <Tag :value="b.status_label" :severity="IMPORT_STATUS_SEVERITY[b.status as ImportStatus]" />
        </template>
      </Column>
      <Column field="rows_total" header="Строки" sortable style="width: 190px">
        <template #body="{ data: b }"><ImportRowsCell :batch="b" /></template>
      </Column>
      <Column field="events" header="События" sortable style="width: 100px" />
      <Column field="pending" header="Ждёт решений" sortable style="width: 168px">
        <template #body="{ data: b }">
          <Tag v-if="b.pending" :value="b.pending" severity="warn" :data-testid="`incoming-pending-${b.id}`" />
          <span v-else class="muted">—</span>
        </template>
      </Column>
      <!-- счётчики — одной строкой (кадр live 20.12: «переходы / · аудит 1» рвалось) -->
      <Column header="Изменения" style="width: 225px">
        <template #body="{ data: b }">
          <span class="nowrap">переходы {{ b.transitions }} · аудит {{ b.audit }}</span>
        </template>
      </Column>
      <Column header="Действия" frozen align-frozen="right" style="width: 64px">
        <template #body="{ data: b }">
          <Button icon="pi pi-eye" text rounded size="small" severity="secondary"
                  aria-label="Карточка пакета" v-tooltip.top="'Карточка пакета'"
                  :data-testid="`incoming-open-${b.id}`" @click="open(b.id)" />
        </template>
      </Column>
    </AppTable>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppTable from './AppTable.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { incomingApi, type IncomingBatch } from '../api/endpoints'
import { IMPORT_STATUS_SEVERITY, importWhen, type ImportBatchRow } from '../domain/importBatch'
import { importTypeLabel } from '../domain/importTypes'
import ImportRowsCell from './ImportRowsCell.vue'

type ImportStatus = ImportBatchRow['status']
/** машина пакета: черновик → применён | ошибка применения — словами */
const STATUS_OPTIONS: { value: ImportStatus; label: string }[] = [
  { value: 'draft', label: 'Черновик' }, { value: 'applied', label: 'Применён' },
  { value: 'failed', label: 'Ошибка применения' }]
const route = useRoute()
const router = useRouter()

const batches = ref<IncomingBatch[]>([])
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

function open(id: number) { void router.push(`/admin/incoming/${id}`) }

async function load() {
  loading.value = true
  failed.value = false
  try {
    batches.value = await incomingApi.list()
  } catch {
    failed.value = true // raise уже показал ошибку; панель предлагает обновить
  } finally {
    loading.value = false
  }
}

// вкладки админки не перемонтируются, список — в KeepAlive: возврат из карточки
// пакета перечитывает список, фильтры — на месте
watch(() => route.path, (path) => {
  if (path === '/admin/incoming') void load()
})

onMounted(load)
</script>

<style scoped>
.muted { color: var(--t-text-subtle); }
.nowrap { white-space: nowrap; }
</style>
