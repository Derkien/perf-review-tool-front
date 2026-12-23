<template>
  <!-- «Не включены» чистого черновика (заказчик 16.12: «таких сотрудников нельзя давать в
       списке… подсвечиваем таких людей, и тогда принимаем административное решение:
       всё равно включить или исключить»). Строки, которым система не создаст сессию,
       стоят не в таблице, а здесь: счётчик по причинам и окно «кто и почему» — с путём
       решения (открытая сессия прежнего запуска → закрыть её администратором с причиной) -->
  <div class="skipped" data-testid="draft-skipped">
    <i class="pi pi-info-circle" aria-hidden="true" />
    <span class="skipped-text">
      <b>{{ label }}</b> — система их не запустит сейчас: <b data-testid="draft-skipped-count">{{ rows.length }}</b>
      <span class="skipped-muted"> · {{ summary }}</span>
      <!-- внутри другого окна (добавление сотрудников) второй модалки не заводим:
           имена не показанных — прямо в подсветке, той же фразой -->
      <span v-if="inline" class="skipped-muted" data-testid="draft-skipped-names">: {{ names }}</span>
    </span>
    <Button v-if="!inline" label="Кто и почему" link size="small" severity="secondary"
            data-testid="draft-skipped-open" @click="visible = true" />
    <Button v-if="recalc" icon="pi pi-refresh" label="Пересчитать" link size="small" severity="secondary"
            :loading="busy" data-testid="draft-skipped-recalc" @click="$emit('recalc')" />
    <Dialog v-if="!inline" header="Кто не включён в черновик" modal :visible="visible"
            :style="{ width: 'min(880px, 94vw)' }" data-testid="draft-skipped-dialog"
            @update:visible="visible = $event">
      <p class="skipped-muted small">
        Не включённые в запуск не входят. С открытой сессией прежнего запуска сотрудник вернётся
        в черновик, когда администратор закроет ту сессию с причиной — аннулированием или
        принудительным закрытием (карточка запуска откроется в соседней вкладке); если по типу
        некому оценивать — назначьте ответственного (реестр версии откроется в соседней
        вкладке). После решения нажмите «Пересчитать».
      </p>
      <!-- фильтры в блоке таблицы (Т2/Т3): Сотрудник — текст, поиск по ФИО;
           Причина — составная (LaunchBlockInfo), фильтра по матрице не имеет -->
      <AppTable attention-exempt="состав: не попавшие в подбор сотрудники — список причин, работают с тем, кто в составе"
                :value="filteredRows" row-key="employee_id" size="small" :rows="8" :page-sizes="null"
                table-testid="draft-skipped-rows">
        <template #filters>
          <span class="f-search">
            <i class="pi pi-search" />
            <InputText v-model="q" placeholder="Поиск по ФИО" size="small" class="w100"
                       data-testid="draft-skipped-q" />
          </span>
        </template>
        <Column header="Сотрудник" style="width: 240px">
          <template #body="{ data: r }">
            <b>{{ r.name }}</b>
            <div class="skipped-muted small">{{ r.org_unit || '—' }} · {{ r.grade || '—' }}</div>
          </template>
        </Column>
        <!-- причина — одна фраза с сервера, правда о реестре: кто стоит в нём и почему
             не оценивает (сам сотрудник, без права, деактивирован) — заказчик 17.12:
             «причина — нет ответственного, нажимаю ссылку — а ответственные есть» -->
        <Column header="Причина" style="min-width: 320px">
          <template #body="{ data: r }">
            <LaunchBlockInfo v-if="r.block" :block="r.block" />
            <span v-else>{{ skipReason(r) }}</span>
          </template>
        </Column>
      </AppTable>
      <template #footer>
        <Button label="Готово" severity="secondary" data-testid="draft-skipped-done" @click="visible = false" />
      </template>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import LaunchBlockInfo from './LaunchBlockInfo.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import { computed, ref } from 'vue'
import type { LaunchPreviewRow } from '../api/endpoints'
import { skipGroups, skipReason } from '../domain/launchDraft'

const props = withDefaults(defineProps<{
  rows: LaunchPreviewRow[]
  /** «Не включены» в мастере, «Не показаны» в окне добавления */
  label?: string
  /** именами в строке, без окна «кто и почему» — внутри другой модалки */
  inline?: boolean
  /** кнопка пересчёта — когда рядом нет строки причины обхода периода (у неё своя) */
  recalc?: boolean
  busy?: boolean
}>(), { label: 'Не включены', inline: false, recalc: false, busy: false })
const INLINE_NAMES = 8
defineEmits<{ recalc: [] }>()

const visible = ref(false)
const names = computed(() => {
  const shown = props.rows.slice(0, INLINE_NAMES).map((r) => r.name)
  const rest = props.rows.length - INLINE_NAMES
  return shown.join(', ') + (rest > 0 ? ` и ещё ${rest}` : '')
})
const summary = computed(() =>
  skipGroups(props.rows).map((g) => `${g.label} — ${g.count}`).join(' · '))

// --- фильтр таблицы (Т2): поиск по ФИО, клиентский по загруженным строкам ---
const q = ref('')
const filteredRows = computed(() => {
  const s = q.value.trim().toLowerCase()
  return s ? props.rows.filter((r) => r.name.toLowerCase().includes(s)) : props.rows
})
</script>

<style scoped>
.skipped { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; margin: 0 0 10px;
  padding: 8px 12px; border: 1px solid var(--t-warn-band-2); border-radius: 8px; background: var(--t-warn-tint); color: var(--t-warn-strong); font-size: .9rem; }
.skipped-text { flex: 1; min-width: 260px; }
.skipped-muted { color: var(--t-warn); }
.small { font-size: .82rem; }
</style>
