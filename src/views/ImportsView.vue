<template>
  <div class="page">
    <h1>Импорт данных</h1>
    <Card>
      <template #content>
        <div class="upload-row">
          <Select v-model="type" :options="types" option-label="label" option-value="value"
                  placeholder="Тип импорта" size="small" />
          <!-- файл удерживается: до предпросмотра нужны тип и месяц (дизайн-схема §4),
               поэтому явная кнопка «Предпросмотр» остаётся -->
          <FileControls :key="uploadKey" upload-label="Выбрать файл…" :accept="'.xlsx'"
                        :hold="true" upload-testid="import-upload"
                        @select="onSelect" @clear="file = null" />
          <Button icon="pi pi-eye" label="Предпросмотр" size="small" :disabled="!file || !type"
                  :loading="busy" @click="preview" />
          <InputText v-if="type === 'traffic' || type === 'efficiency'" v-model="month"
                     placeholder="YYYY-MM (если не в имени файла)" size="small" />
          <div v-if="type === 'staff'" class="deactivate">
            <Checkbox v-model="deactivateMissing" :binary="true" input-id="deactivate-missing"
                      data-testid="deactivate-missing" />
            <label for="deactivate-missing">Деактивировать отсутствующих в файле</label>
          </div>
        </div>
        <div v-if="previewData" class="preview">
          <h2>{{ previewData.rows_total }} строк распознано, конфликтов: {{ previewData.conflicts.length }} · в предпросмотре {{ previewData.preview.length }}</h2>
          <div v-for="(c, i) in previewData.conflicts.slice(0, 10)" :key="i" class="muted">! {{ c.error }}</div>
          <Tag v-if="type === 'staff' && absent.length" class="absent" data-testid="to-deactivate"
               :value="(deactivateMissing ? 'Будут деактивированы: ' : 'Нет в файле (останутся активными): ') + absentNames"
               :severity="deactivateMissing ? 'warn' : 'secondary'" />
          <AppTable :value="previewData.preview" size="small">
            <Column v-for="f of previewFields" :key="f" :field="f" :header="f" />
          </AppTable>
          <Button label="Применить" severity="success" :loading="busy" @click="apply"
                  :disabled="!previewData" />
        </div>
      </template>
    </Card>
    <h2 style="margin-top:18px">История импортов</h2>
    <AppTable :value="filteredBatches" size="small">
      <template #filters>
        <Select v-model="fType" :options="typeOptions" option-label="label" option-value="value"
                placeholder="Тип" size="small" show-clear class="f-field"
                data-testid="imports-history-type-filter" />
        <Select v-model="fStatus" :options="statusOptions" option-label="label" option-value="value"
                placeholder="Статус" size="small" show-clear class="f-field"
                data-testid="imports-history-status-filter" />
      </template>
      <Column field="id" header="#" sortable />
      <Column field="type" header="Тип" sortable />
      <Column field="filename" header="Файл" sortable />
      <Column field="status" header="Статус" sortable>
        <template #body="{ data: b }">
          <Tag :value="b.status" :severity="b.status === 'applied' ? 'success' : 'info'" />
        </template>
      </Column>
      <Column header="Строк" sortable sort-field="rows_ok">
        <template #body="{ data: b }">{{ b.rows_ok }}/{{ b.rows_total }}</template>
      </Column>
      <Column field="summary" header="Итог" style="max-width: 400px" sortable />
    </AppTable>
  </div>
</template>

<script setup lang="ts">
import AppTable from '../components/AppTable.vue'
import FileControls from '../components/FileControls.vue'
import { computed, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Checkbox from 'primevue/checkbox'
import Column from 'primevue/column'
import Select from 'primevue/select'
import InputText from 'primevue/inputtext'
import Tag from 'primevue/tag'
import { importsApi } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useToast } from 'primevue/usetoast'

const toast = useToast()
const confirmDialog = useAppConfirm()
const types = [
  { value: 'amt', label: 'АМТ-справочник (4 листа)' },
  { value: 'staff', label: 'Кадровая матрица' },
  { value: 'traffic', label: 'Светофор (месячный)' },
  { value: 'efficiency', label: 'Эффективность (месячный)' },
  { value: 'history', label: 'MasterFile final (история ревью)' },
  { value: 'competency', label: 'Матрица компетенций' },
]
const type = ref<string | null>(null)
const file = ref<File | null>(null)
const month = ref('')
/** кадровая матрица: применять с деактивацией сотрудников, которых нет в файле */
const deactivateMissing = ref(false)
const previewData = ref<any>(null)
const batches = ref<any[]>([])
const busy = ref(false)
/** перемонтировать FileControls после применения: чип прежнего файла не висит */
const uploadKey = ref(0)
/** фильтры истории — в блоке фильтров таблицы, клиентские */
const fType = ref<string | null>(null)
const fStatus = ref<string | null>(null)
const typeOptions = types.map((t) => ({ value: t.value, label: t.label }))
const statusOptions = computed(() =>
  [...new Set(batches.value.map((b: any) => b.status))].map((s: string) => ({ value: s, label: s })))
const filteredBatches = computed(() => batches.value.filter((b: any) =>
  (!fType.value || b.type === fType.value) && (!fStatus.value || b.status === fStatus.value)))
const previewFields = computed(() =>
  Object.keys(previewData.value?.preview?.[0] || {}).slice(0, 8))
/** кого деактивирует флаг — называет предпросмотр (тип «Кадровая матрица») */
const absent = computed<string[]>(() =>
  (previewData.value?.to_deactivate || []).map((x: { full_name: string }) => x.full_name))
const absentNames = computed(() => {
  const names = absent.value
  return `${names.slice(0, 5).join(', ')}${names.length > 5 ? ` и ещё ${names.length - 5}` : ''}`
})

onMounted(load)
async function load() { batches.value = await importsApi.list() }

function onSelect(f: File) { file.value = f }

async function preview() {
  if (!file.value || !type.value) return
  busy.value = true
  try {
    const params: Record<string, unknown> = {}
    if (month.value && ['traffic', 'efficiency'].includes(type.value)) params.month = month.value
    previewData.value = await importsApi.preview(type.value, file.value, params)
  } catch (e) { toast.add({ severity: 'error', summary: 'Ошибка разбора', detail: errMsg(e), life: 10000 }) }
  finally { busy.value = false }
}

async function apply() {
  const deactivate = type.value === 'staff' && deactivateMissing.value
  if (deactivate && absent.value.length) {
    // подтверждение модалкой с объектом действия («Кого»)
    const ok = await confirmDialog.ask({
      header: 'Деактивировать отсутствующих?',
      message: `Кого: ${absentNames.value}\n\n`
        + 'Доступ к системе приостанавливается, открытые задания отменяются. '
        + 'Вернуть — повторным импортом кадровой матрицы с ними.',
      okLabel: 'Деактивировать', danger: true,
    })
    if (ok === null) return
  }
  busy.value = true
  try {
    const params: Record<string, unknown> = {}
    if (month.value && ['traffic', 'efficiency'].includes(type.value!)) params.month = month.value
    if (deactivate) params.deactivate_missing = true
    const r = await importsApi.apply(previewData.value.batch_id, params)
    toast.add({ severity: 'success', summary: 'Применено', detail: String(r.summary || ''), life: 8000 })
    previewData.value = null
    file.value = null
    uploadKey.value += 1
    await load()
  } catch (e) { toast.add({ severity: 'error', summary: 'Ошибка применения', detail: errMsg(e), life: 10000 }) }
  finally { busy.value = false }
}
</script>

<style scoped>
.upload-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.deactivate { display: flex; gap: 6px; align-items: center; }
.absent { margin-bottom: 8px; }
.preview { margin-top: 16px; }
</style>
