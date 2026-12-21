<template>
  <!-- импорт схемы одним блоком (реестр матриц и карточка матрицы — два места
       одной цепочки «шаблон → загрузка → черновик»): FileControls + модалка
       предпросмотра с диффом + персистентные ошибки разбора -->
  <FileControls template="Шаблон схемы" template-icon="download"
                template-tip="Скачать пустой шаблон схемы — заполните и загрузите обратно"
                :loading="busy" template-testid="schema-template"
                filled-label="Шаблон с данными" filled-testid="schema-template-filled"
                filled-tip="Файл с тем, что уже загружено в систему: правьте и загружайте обратно"
                upload-label="Загрузить схему…" :accept="'.xlsx'"
                upload-testid="schema-upload"
                @template="download()" @filled="download(true)"
                @select="onFileSelected" />

  <!-- модалка предпросмотра импорта: дифф по парам из API + явный override -->
  <Dialog v-model:visible="previewVisible" modal header="Предпросмотр загрузки схемы"
          style="width: 720px">
    <p v-if="uploadPreview" class="muted small" style="margin-top:0">
      Распознано строк: {{ uploadPreview.rows_total }}. Применение создаст
      <b>черновики</b> изменившихся пар — активные матрицы не изменятся до активации.
    </p>
    <!-- фильтры в блоке таблицы (Т2): Тип и Статус — выбором, Роль — поиск;
         Пунктов — число, «Итог» — составная -->
    <AppTable v-if="uploadPreview" :value="filteredPairs" size="small"
              data-testid="upload-pairs">
      <template #filters>
        <Select v-if="typeOptions.length" v-model="fType" :options="typeOptions" show-clear
                placeholder="Тип" size="small" class="f-field" data-testid="upload-pairs-type-filter" />
        <Select v-if="statusOptions.length" v-model="fStatus" :options="statusOptions" show-clear
                placeholder="Статус" size="small" class="f-field" data-testid="upload-pairs-status-filter" />
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="fRole" placeholder="Поиск по роли" size="small" class="w100"
                     data-testid="upload-pairs-q" />
        </span>
      </template>
      <Column header="Тип">
        <template #body="{ data: p }">
          <Tag :value="p.type_code"
               :severity="p.type_code === 'hard' ? 'warn' : p.type_code === 'soft' ? 'info' : 'secondary'" />
        </template>
      </Column>
      <Column field="specialty" header="Роль" />
      <Column field="items_count" header="Пунктов" />
      <Column header="Статус">
        <template #body="{ data: p }">
          <Tag :value="pairStatusLabel(p.status)" :severity="pairStatusSeverity(p.status)"
               :data-testid="`pair-status-${p.specialty}`" />
          <span v-if="p.status === 'changed' && p.diff" class="muted small diff-counts"
                data-testid="pair-diff-counts">
            +{{ p.diff.added.length }} −{{ p.diff.removed.length }} ~{{ p.diff.changed.length }}
          </span>
        </template>
      </Column>
      <Column header="Итог">
        <template #body="{ data: p }">
          <span v-if="p.status === 'unchanged'" class="muted small">без изменений — версия не поднимется</span>
          <span v-else>черновик v{{ p.next_version }}</span>
        </template>
      </Column>
    </AppTable>
    <!-- структурные детали изменившихся пар: добавлено/удалено/изменено по пунктам -->
    <details v-for="p in changedPairs" :key="p.type_code + p.specialty"
             class="diff-details" :data-testid="`pair-diff-${p.specialty}`">
      <summary>{{ p.type_code }}: {{ p.specialty }}</summary>
      <p v-if="p.diff?.added.length" class="small" style="margin:4px 0">
        Добавлены: {{ p.diff.added.map((i) => diffItem(i)).join('; ') }}
      </p>
      <p v-if="p.diff?.removed.length" class="small" style="margin:4px 0">
        Удалены: {{ p.diff.removed.map((i) => diffItem(i)).join('; ') }}
      </p>
      <p v-for="c in p.diff?.changed || []" :key="c.name" class="small" style="margin:4px 0">
        Изменён «{{ diffItem(c) }}»: {{ c.changes.join('; ') }}
      </p>
    </details>
    <div v-if="hasUnchangedPairs" class="force-row" data-testid="force-row">
      <Checkbox v-model="forceUpload" :binary="true" input-id="force-upload" />
      <label for="force-upload" class="small">
        Создать версии и для неизменившихся пар (явный override администратора)
      </label>
    </div>
    <Message v-for="w in uploadPreview?.warnings || []" :key="w.specialty" severity="warn"
             :sticky="true" style="margin-top:8px">
      «{{ w.specialty }}» ({{ w.type_code }}): {{ w.warning }}
    </Message>
    <Message v-for="c in uploadPreview?.conflicts || []" :key="c.row" severity="error"
             :sticky="true" style="margin-top:8px">
      Строка {{ c.row }}: {{ c.error }} — строка пропущена
    </Message>
    <template #footer>
      <Button label="Отмена" severity="secondary" text @click="previewVisible = false" />
      <Button label="Применить (создать черновики)" :loading="busy" data-testid="apply-import"
              @click="applyUpload" />
    </template>
  </Dialog>

  <!-- блокирующие ошибки импорта: персистентный список + файл ошибок (приёмка 12.11) -->
  <ImportErrorsDialog v-model:visible="importErrorsVisible"
                      :message="importErrors?.message || ''"
                      :errors="importErrors?.errors || []" />
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import FileControls from './FileControls.vue'
import ImportErrorsDialog from './ImportErrorsDialog.vue'
import type { ImportErrorRow } from './ImportErrorsDialog.vue'
import { computed, ref } from 'vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { competenciesApi, trackAction } from '../api/endpoints'
import type { SchemaDiffPair } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { useToast } from 'primevue/usetoast'

const emit = defineEmits<{ (e: 'applied'): void }>()

const toast = useToast()
const busy = ref(false)

async function download(filled = false) {
  busy.value = true
  try {
    const blob = await competenciesApi.schemaTemplate({ filled })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filled ? 'competency-schema-filled.xlsx' : 'competency-schema-template.xlsx'
    a.click()
    URL.revokeObjectURL(url)
  } catch { /* ошибку API уже показал глобальный канал */ } finally { busy.value = false }
}

// --- загрузка схемы: выбор файла → предпросмотр с диффом → apply (с опциональным force) ---

const previewVisible = ref(false)
const uploadPreview = ref<Awaited<ReturnType<typeof competenciesApi.previewSchemaImport>> | null>(null)
/** явный override администратора: черновики и для неизменившихся пар */
const forceUpload = ref(false)

/** выбранный файл сразу уходит в предпросмотр — отдельной кнопки «Загрузить» нет */
async function onFileSelected(file: File) {
  busy.value = true
  try {
    const preview = await competenciesApi.previewSchemaImport(file)
    // гейт импорта (change external-hr-events, Д.2): ошибки строк не роняют запрос —
    // сервер создаёт неготовый черновик. Схемы принимаются только целиком: черновик с
    // ошибками ни к чему — показать ошибки и убрать его, файл загружают заново
    if (preview.ready === false) {
      importErrors.value = { message: 'файл не принят целиком — исправьте ошибки и загрузите заново',
                             errors: preview.conflicts as ImportErrorRow[] }
      importErrorsVisible.value = true
      competenciesApi.discardSchemaImport(preview.batch_id).catch(() => undefined)
      return
    }
    uploadPreview.value = preview
    forceUpload.value = false
    previewVisible.value = true
  } catch (e) {
    showImportErrors(e, 'Ошибка разбора файла')
  } finally { busy.value = false }
}

/** изменившиеся пары — для структурных деталей под таблицей */
const changedPairs = computed(() =>
  (uploadPreview.value?.pairs || []).filter((p) => p.status === 'changed'))
const hasUnchangedPairs = computed(() =>
  (uploadPreview.value?.pairs || []).some((p) => p.status === 'unchanged'))

// --- фильтры предпросмотра (Т2, клиентские): тип и статус — выбором, роль — поиск ---
const fType = ref<string | null>(null)
const fStatus = ref<string | null>(null)
const fRole = ref('')
const pairs = computed(() => uploadPreview.value?.pairs || [])
const typeOptions = computed(() => [...new Set(pairs.value.map((p) => p.type_code))].sort())
const statusOptions = computed(() =>
  [...new Set(pairs.value.map((p) => p.status))].map((s) => ({ value: s, label: pairStatusLabel(s) })))
const filteredPairs = computed(() => {
  const s = fRole.value.trim().toLowerCase()
  return pairs.value.filter((p) =>
    (!fType.value || p.type_code === fType.value)
    && (!fStatus.value || p.status === fStatus.value)
    && (!s || p.specialty.toLowerCase().includes(s)))
})

function pairStatusLabel(s: SchemaDiffPair['status']): string {
  return ({ new: 'новая', changed: 'изменилось', unchanged: 'без изменений' } as const)[s]
}
function pairStatusSeverity(s: SchemaDiffPair['status']): 'info' | 'warn' | 'secondary' {
  return ({ new: 'info', changed: 'warn', unchanged: 'secondary' } as const)[s]
}
/** пункт диффа — «категория/имя» (категория может быть пустой) */
function diffItem(i: { category: string; name: string }): string {
  return i.category ? `${i.category}/${i.name}` : i.name
}

/** Блокирующие ошибки импорта — персистентная модалка со списком + файл ошибок
 * (приёмка 12.11), не исчезающий тост. Строчный detail (словарные импорты) — текстом. */
const importErrorsVisible = ref(false)
const importErrors = ref<{ message: string; errors: ImportErrorRow[] } | null>(null)

function showImportErrors(e: unknown, fallbackSummary: string) {
  const detail = (e as { detail?: unknown })?.detail
  if (detail && typeof detail === 'object' && 'errors' in detail) {
    const d = detail as { message?: string; errors: ImportErrorRow[] }
    importErrors.value = { message: d.message || fallbackSummary, errors: d.errors || [] }
    importErrorsVisible.value = true
    return
  }
  toast.add({ severity: 'error', summary: fallbackSummary, detail: errMsg(e), life: 10000 })
}

async function applyUpload() {
  if (!uploadPreview.value) return
  busy.value = true
  try {
    await competenciesApi.applySchemaImport(uploadPreview.value.batch_id, forceUpload.value)
    trackAction('admin.competency-schemas', { action: 'apply-import', batch_id: uploadPreview.value.batch_id })
    toast.add({ severity: 'success',
                summary: 'Схемы загружены: созданы черновики. Активация — вручную в разделе матриц.', life: 8000 })
    previewVisible.value = false
    emit('applied')
  } catch (e) {
    showImportErrors(e, 'Не удалось применить')
  } finally { busy.value = false }
}
</script>

<style scoped>
.diff-counts { margin-left: 6px; }
.diff-details { margin: 6px 0; font-size: 0.85rem; }
.diff-details summary { cursor: pointer; color: var(--t-primary); }
.force-row { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
.small { font-size: 0.78rem; }
</style>
