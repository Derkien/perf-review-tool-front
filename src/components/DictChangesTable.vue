<template>
  <!-- Обзор импорта справочника АМТ (change amt-manual-edit): построчный дифф —
       каждая запись файла создаётся, обновляется (изменившиеся поля «было → станет»)
       или не изменится; ручные правки, которые применение заменит значениями файла,
       — с пометкой и числом в сводке. Одна таблица на ступени (Т1); числа — плашки
       действий (Т9); поиск, часть справочника и признак ручной правки — фильтры в
       блоке таблицы (Т2, Т3); запись — ссылка в карточку должности АМТ (Н5) -->
  <div class="dict-changes">
    <p class="lead" data-testid="dict-changes-summary">{{ summary }}</p>
    <AppTable attention-exempt="выбор: предпросмотр «что изменится» в справочниках при импорте — дифф читают, строки не завершают"
              :value="visibleRows" :rows="20" row-key="key" table-testid="dict-changes-table"
              empty-text="Записей с таким фильтром нет">
      <template #filters>
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="q" placeholder="Поиск: запись, поле" size="small" class="w100"
                     data-testid="dict-changes-q" />
        </span>
        <Select v-if="partOptions.length > 1" v-model="part" :options="partOptions"
                placeholder="Часть справочника" show-clear size="small" class="f-field"
                data-testid="dict-changes-part" />
        <Select v-model="manual" :options="MANUAL_OPTIONS" option-label="label" option-value="value"
                placeholder="Правлено вручную" show-clear size="small" class="f-field"
                data-testid="dict-changes-manual" />
      </template>
      <template #quick>
        <FilterChips v-model="actionModel" :options="actionOptions" :multiple="false"
                     testid="dict-changes-chip" aria-label="Действие" />
      </template>
      <Column field="label" header="Запись" sortable style="min-width: 260px">
        <template #body="{ data: r }">
          <!-- id — карточка должности АМТ записи; у новой записи файла карточки ещё нет -->
          <RouterLink v-if="r.id" :to="`/admin/amt/${r.id}`" class="ulink"
                      :data-testid="`dict-changes-link-${r.key}`">{{ r.label }}</RouterLink>
          <span v-else>{{ r.label }}</span>
        </template>
      </Column>
      <!-- плашки в одну строку: «не изменится» (160px) и «заменится файлом» (200px) -->
      <Column field="action" header="Действие" sortable style="width: 160px">
        <template #body="{ data: r }">
          <Tag :value="ACTION_LABEL[r.action as DictChangeAction]"
               :severity="ACTION_SEVERITY[r.action as DictChangeAction]"
               :data-testid="`dict-changes-action-${r.key}`" />
        </template>
      </Column>
      <Column header="Что изменится" style="min-width: 420px">
        <template #body="{ data: r }">
          <span v-if="r.action === 'unchanged'" class="muted">совпадает с системой — менять нечего</span>
          <ul v-else class="fields">
            <li v-for="f in r.fields" :key="f.field">
              <b>{{ f.field }}</b>: <template v-if="r.action === 'update'">{{ cell(f.old) }} → </template><b>{{ cell(f.new) }}</b>
            </li>
          </ul>
        </template>
      </Column>
      <Column field="manual" header="Правлено вручную" sortable style="width: 200px">
        <template #body="{ data: r }">
          <Tag v-if="r.manual" value="заменится файлом" severity="warn"
               v-tooltip.top="{ value: 'Запись правлена вручную после импорта\n\nПрименение запишет значения файла', class: 'tip-wide' }"
               :data-testid="`dict-changes-manual-${r.key}`" />
          <span v-else class="muted">—</span>
        </template>
      </Column>
    </AppTable>
    <!-- части без строк (грейды и соответствия) — правилом применения -->
    <p v-for="g in rules" :key="g.title" class="note" data-testid="dict-changes-rule">
      {{ g.title }} ({{ g.total }}) — {{ g.rule }}.
    </p>
    <p v-if="changes.new_positions.length" class="note" data-testid="dict-new-positions">
      Новые внутренние должности ({{ changes.new_positions.length }}) создадутся в справочнике:
      {{ changes.new_positions.slice(0, 10).join(', ') }}<template v-if="changes.new_positions.length > 10"> и ещё
      {{ changes.new_positions.length - 10 }}</template>.
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppTable from './AppTable.vue'
import FilterChips from './FilterChips.vue'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import type { DictChangeAction, DictChangeRow, DictionaryChanges } from '../domain/importBatch'
import { plural } from '../domain/plural'

const props = defineProps<{ changes: DictionaryChanges }>()

const ACTION_LABEL: Record<DictChangeAction, string> = {
  create: 'создастся', update: 'обновится', unchanged: 'не изменится',
}
const ACTION_SEVERITY: Record<DictChangeAction, string> = {
  create: 'success', update: 'info', unchanged: 'secondary',
}
const MANUAL_OPTIONS = [
  { value: 'manual', label: 'Правлено вручную' },
  { value: 'file', label: 'Из файла' },
]

/** сводные числа — по строкам всех частей; ручные правки к замене названы отдельно */
const summary = computed<string>(() => {
  const c = props.changes
  const head = `Создастся записей: ${c.create} · обновится: ${c.update} · не изменится: ${c.unchanged}.`
  if (c.create + c.update === 0) return `${head} Файл совпадает с системой — применение ничего не изменит.`
  const manual = c.manual_overwritten
    // «в 1 записи», «в 2 записях», «в 5 записях»
    ? ` Применение заменит значениями файла ручные правки в ${c.manual_overwritten} `
      + `${plural(c.manual_overwritten, 'записи', 'записях', 'записях')} — они помечены в таблице.`
    : ' Ручных правок, которые заменит применение, нет.'
  return head + manual
})

/** строка обзора с частью справочника (фильтр «часть») */
type PartRow = DictChangeRow & { part: string }

/** строки всех частей справочника — в порядке сервера (правки первыми, ручные раньше прочих) */
const rows = computed<PartRow[]>(() =>
  props.changes.groups.flatMap((g) => (g.rows ?? []).map((r) => ({ ...r, part: g.title }))))

// --- фильтры — в блоке фильтров таблицы (Т2, Т3): текст — поиск, часть справочника и
//     признак ручной правки — выбором; действие — плашками с числом (Т9) ---
const q = ref('')
const part = ref<string | null>(null)
const manual = ref<string | null>(null)
const action = ref<DictChangeAction>('update')
const actionOptions = computed(() => [
  { value: 'update', label: 'Изменить', count: props.changes.update, disabled: !props.changes.update },
  { value: 'create', label: 'Создать', count: props.changes.create, disabled: !props.changes.create },
  { value: 'unchanged', label: 'Не изменится', count: props.changes.unchanged,
    disabled: !props.changes.unchanged },
])
const actionModel = computed({
  get: () => [action.value],
  set: (v: string[]) => {
    const next = v[0]
    if (next) action.value = next as DictChangeAction
  },
})
const partOptions = computed<string[]>(() =>
  props.changes.groups.filter((g) => (g.rows ?? []).length > 0).map((g) => g.title))

/** плашка — переключатель: pressed всегда живая; действие без строк (пакет без правок,
 *  без созданий) — открывается первое непустое */
watch(actionOptions, (opts) => {
  if (!opts.some((o) => o.value === action.value && !o.disabled)) {
    action.value = (opts.find((o) => !o.disabled)?.value ?? action.value) as DictChangeAction
  }
}, { immediate: true })

const visibleRows = computed<DictChangeRow[]>(() => {
  const needle = q.value.trim().toLowerCase()
  return rows.value.filter((r) => r.action === action.value
    && (!part.value || r.part === part.value)
    && (!manual.value || r.manual === (manual.value === 'manual'))
    && (!needle || `${r.label} ${r.fields.map((f) => `${f.field} ${f.old} ${f.new}`).join(' ')}`
      .toLowerCase().includes(needle)))
})

/** части без строк обзора — правило применения строкой под таблицей */
const rules = computed(() => props.changes.groups.filter((g) => g.rule))

/** значение поля в тексте: числа — с разрядами, пустое — «пусто» */
function cell(v: string | number): string {
  return typeof v === 'number' ? v.toLocaleString('ru-RU') : (v || 'пусто')
}
</script>

<style scoped>
.dict-changes { display: flex; flex-direction: column; }
.lead { margin: 0 0 var(--sp-2); }
.note { margin: var(--sp-2) 0 0; }
.fields { margin: 0; padding-left: 18px; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.muted { color: var(--t-text-subtle); }
</style>
