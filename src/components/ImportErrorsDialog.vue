<template>
  <Dialog :visible="visible" modal header="Файл не принят — ошибки импорта" style="width: 720px"
          data-testid="import-errors-dialog" @update:visible="$emit('update:visible', $event)">
    <p style="margin:0 0 8px">{{ message }}</p>
    <!-- фильтры в блоке таблицы (Т2): Лист — выбором, Причина — поиск; Строка — число -->
    <AppTable v-if="errors.length" attention-exempt="выбор: ошибки разбора файла в диалоге импорта — читают и правят файл, строки не завершают"
              :value="filteredErrors" size="small" scrollable
               scroll-height="320px" data-testid="import-errors-table">
      <template #filters>
        <Select v-if="sheetOptions.length" v-model="fSheet" :options="sheetOptions" show-clear
                placeholder="Лист" size="small" class="f-field" data-testid="import-errors-sheet-filter" />
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="fReason" placeholder="Поиск по причине" size="small" class="w100"
                     data-testid="import-errors-q" />
        </span>
      </template>
      <Column field="sheet" header="Лист" />
      <Column field="row" header="Строка">
        <template #body="{ data: e }">{{ e.row ?? '—' }}</template>
      </Column>
      <Column field="reason" header="Причина" />
    </AppTable>
    <p class="muted small" style="margin-top:8px">
      Список остаётся на экране до закрытия. Исправьте строки в файле и загрузите заново —
      частичного применения не происходит.
    </p>
    <template #footer>
      <Button label="Скачать ошибки (CSV)" icon="pi pi-download" severity="secondary"
              data-testid="import-errors-download" @click="download" />
      <Button label="Закрыть" data-testid="import-errors-close" @click="$emit('update:visible', false)" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import { computed, ref } from 'vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'

export interface ImportErrorRow { sheet?: string; row?: number | null; reason: string }

const props = withDefaults(
  defineProps<{ visible: boolean; message: string; errors?: ImportErrorRow[] }>(),
  { errors: () => [] },
)
defineEmits<{ 'update:visible': [value: boolean] }>()

// --- фильтры (Т2, клиентские): лист — выбором из имеющихся, причина — поиск ---
const fSheet = ref<string | null>(null)
const fReason = ref('')
const sheetOptions = computed(() =>
  [...new Set(props.errors.map((e) => e.sheet).filter((s): s is string => !!s))].sort())
const filteredErrors = computed(() => {
  const s = fReason.value.trim().toLowerCase()
  return props.errors.filter((e) =>
    (!fSheet.value || e.sheet === fSheet.value)
    && (!s || e.reason.toLowerCase().includes(s)))
})

/** CSV с BOM (открывается Excel с кириллицей) — файл ошибок для обработки админом. */
function download() {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = ['Лист;Строка;Причина',
    ...props.errors.map((e) => [e.sheet || '', e.row ?? '', e.reason].map(esc).join(';'))]
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'import-errors.csv'
  a.click()
  URL.revokeObjectURL(url)
}
</script>

<style scoped>
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>
