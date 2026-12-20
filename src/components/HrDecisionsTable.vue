<template>
  <!-- Решения ручного привода внешних кадровых событий (change external-hr-events):
       очередь раздела «Решения по событиям» и решения карточки пакета. «Применить» /
       «Пропустить» — значками, только у ждущих и только с подтверждением модалкой;
       результат — тем же запросом с id решения, состав перечитывает вызвавший -->
  <AppTable :value="decisions" size="small" row-key="id" :table-testid="testid"
            :empty-text="emptyText">
    <Column field="place_title" header="Место" sortable style="min-width: 190px" />
    <Column field="employee_name" header="Сотрудник" sortable style="min-width: 170px">
      <template #body="{ data: d }">
        <router-link :to="`/staff/${d.employee_id}`" class="ulink">{{ d.employee_name }}</router-link>
      </template>
    </Column>
    <Column field="summary" header="Что сделать" style="min-width: 340px" />
    <Column v-if="showBatch" field="import_batch_id" header="Пакет" style="width: 120px">
      <template #body="{ data: d }">
        <router-link v-if="d.import_batch_id" :to="`/admin/incoming/${d.import_batch_id}`" class="ulink"
                     data-testid="hr-decision-batch">#{{ d.import_batch_id }}</router-link>
        <span v-else class="muted">вне пакета</span>
      </template>
    </Column>
    <Column field="status" header="Статус" sortable style="width: 210px">
      <template #body="{ data: d }">
        <Tag :value="STATUS_LABELS[d.status]" :severity="d.status === 'pending' ? 'warn'
          : d.status === 'applied' ? 'success' : 'secondary'"
             :data-testid="`hr-decision-status-${d.id}`" />
        <div v-if="d.decided_by" class="muted small">{{ d.decided_by }} · {{ when(d.decided_at) }}</div>
      </template>
    </Column>
    <!-- действия — только у ждущих; закреплены справа -->
    <Column header="Действия" style="width: 96px" frozen align-frozen="right">
      <template #body="{ data: d }">
        <div v-if="d.status === 'pending'" class="row-actions">
          <Button icon="pi pi-check" text rounded size="small" severity="success"
                  aria-label="Применить" v-tooltip.top="'Применить'"
                  :data-testid="`hr-decision-apply-${d.id}`" @click="decide(d, 'apply')" />
          <Button icon="pi pi-forward" text rounded size="small" severity="secondary"
                  aria-label="Пропустить" v-tooltip.top="'Пропустить'"
                  :data-testid="`hr-decision-skip-${d.id}`" @click="decide(d, 'skip')" />
        </div>
      </template>
    </Column>
  </AppTable>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import AppTable from './AppTable.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Tag from 'primevue/tag'
import { useToast } from 'primevue/usetoast'
import { hrEventsApi, type HrDecision } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'

withDefaults(defineProps<{
  decisions: HrDecision[]
  /** колонка пакета — в общей очереди; в карточке пакета все решения его */
  showBatch?: boolean
  emptyText?: string
  testid?: string
}>(), { showBatch: true, emptyText: 'Решений нет', testid: 'hr-decisions' })

const emit = defineEmits<{ (e: 'changed'): void }>()

const confirmDialog = useAppConfirm()
const toast = useToast()
/** действие в полёте: повторный клик по той же строке не уходит вторым запросом */
const busy = ref(false)

const STATUS_LABELS: Record<string, string> = { pending: 'ждёт', applied: 'применено', skipped: 'пропущено' }

/** «дд.ММ.гггг ЧЧ:мм» — локальное время */
function when(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

async function decide(d: HrDecision, action: 'apply' | 'skip') {
  if (busy.value) return
  busy.value = true
  try {
    const ok = await confirmDialog.ask(action === 'apply' ? {
      header: 'Применить решение?',
      message: `${d.place_title} — ${d.summary}.\n\nПоследствие исполнится так же, `
        + 'как его исполнил бы кадровый пакет; изменения попадут в журнал и аудит.',
      okLabel: 'Применить',
    } : {
      header: 'Пропустить решение?',
      message: `${d.place_title} — ${d.summary}.\n\nНичего не изменится, решение закроется; `
        + 'в аудите останется, кто пропустил.',
      okLabel: 'Пропустить', danger: true,
    })
    // ОК без инпута возвращает пустую строку, отмена — null (контракт useAppConfirm)
    if (ok === null) return
    await hrEventsApi.decide(d.id, action)
    toast.add({ severity: 'success', life: 5000,
      summary: action === 'apply' ? 'Решение применено' : 'Решение пропущено',
      detail: `${d.place_title}: ${d.employee_name}` })
    emit('changed')
  } catch { /* raise уже показал ошибку — вторым каналом не дублируем */ } finally { busy.value = false }
}
</script>

<style scoped>
.row-actions { display: flex; gap: 6px; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.78rem; }
</style>
