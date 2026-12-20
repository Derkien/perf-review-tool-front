<template>
  <div class="page">
    <h1>Импорт данных</h1>
    <!-- импорт как quality gate (change external-hr-events, доработка 20.12): загрузка
         создаёт черновик — его проверяют и применяют кнопкой с подтверждением. Страница —
         вкладками («раздел — одна таблица»): загрузка с черновиком и история импортов;
         активная вкладка — в адресе (?tab=), открытый пакет — ?draft=N -->
    <Tabs :value="tab" lazy @update:value="setTab">
      <TabList>
        <Tab value="upload">Загрузка</Tab>
        <Tab value="history">История импортов</Tab>
      </TabList>
      <TabPanels>
        <TabPanel value="upload">
          <Card>
            <template #content>
              <div class="upload-row">
                <Select v-model="type" :options="TYPE_OPTIONS" option-label="label" option-value="value"
                        placeholder="Тип импорта" size="small" data-testid="import-type" />
                <!-- файл удерживается чипом, если проверка не удалась (нет месяца, файл не
                     разобран): тогда его повторяет кнопка «Проверить файл» -->
                <FileControls :key="uploadKey" :template="type === 'staff' ? 'Шаблон кадровой книги' : null"
                              template-tip="Колонки уровней — по схеме оргструктуры"
                              template-testid="import-staff-template"
                              upload-label="Выбрать файл…" :accept="'.xlsx'" :hold="true"
                              :disabled="!type" :loading="busy" upload-testid="import-upload"
                              @template="downloadTemplate" @select="onSelect" @clear="file = null" />
                <InputText v-if="monthNeeded" v-model="month" placeholder="YYYY-MM (если не в имени файла)"
                           size="small" data-testid="import-month" />
                <Button v-if="file && type" icon="pi pi-eye" label="Проверить файл" size="small"
                        :loading="busy" data-testid="import-check" @click="checkSelected" />
              </div>
              <p class="muted small note">
                Выбранный файл только проверяется: результат — черновик, данные не меняются.
                Применяет черновик кнопка «Применить» в нём — после подтверждения.
              </p>
            </template>
          </Card>
          <ImportDraftPanel v-if="draft" :key="draft.id" :draft="draft" @changed="loadDraft"
                              @removed="backToList" @replace="replaceDraft" />
        </TabPanel>

        <TabPanel value="history">
          <AppTable :value="filteredBatches" size="small" row-key="id" table-testid="imports-history"
                    empty-text="Пакетов с такими фильтрами нет">
            <template #filters>
              <Select v-model="fType" :options="TYPE_OPTIONS" option-label="label" option-value="value"
                      placeholder="Тип" size="small" show-clear class="f-field"
                      data-testid="imports-history-type-filter" />
              <Select v-model="fStatus" :options="STATUS_OPTIONS" option-label="label" option-value="value"
                      placeholder="Статус" size="small" show-clear class="f-field"
                      data-testid="imports-history-status-filter" />
            </template>
            <Column field="id" header="#" sortable style="width: 70px" />
            <Column field="created_at" header="Загружен" sortable style="width: 150px">
              <template #body="{ data: b }">{{ importWhen(b.created_at) }}</template>
            </Column>
            <Column field="type" header="Тип" sortable style="width: 190px">
              <template #body="{ data: b }">{{ importTypeLabel(b.type) }}</template>
            </Column>
            <Column field="filename" header="Файл" sortable style="min-width: 220px" />
            <Column field="status" header="Статус" sortable style="width: 170px">
              <template #body="{ data: b }">
                <Tag :value="b.status_label" :severity="IMPORT_STATUS_SEVERITY[(b as ImportBatchRow).status]" />
              </template>
            </Column>
            <Column field="rows_total" header="Строки" sortable sort-field="rows_total" style="width: 190px">
              <template #body="{ data: b }"><ImportRowsCell :batch="b as ImportBatchRow" /></template>
            </Column>
            <Column field="conflicts_count" header="Ошибки" sortable style="width: 90px">
              <template #body="{ data: b }">{{ b.conflicts_count || '—' }}</template>
            </Column>
            <Column field="summary" header="Итог" sortable style="min-width: 260px" />
            <Column header="Действия" frozen align-frozen="right" style="width: 64px">
              <template #body="{ data: b }">
                <Button :icon="b.status === 'draft' ? 'pi pi-pencil' : 'pi pi-eye'" text rounded size="small"
                        severity="secondary" :aria-label="b.status === 'draft' ? 'Открыть черновик' : 'Открыть пакет'"
                        v-tooltip.top="b.status === 'draft' ? 'Открыть черновик' : 'Открыть пакет'"
                        :data-testid="`import-open-${b.id}`" @click="open(b.id)" />
              </template>
            </Column>
          </AppTable>
        </TabPanel>
      </TabPanels>
    </Tabs>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppTable from '../components/AppTable.vue'
import FileControls from '../components/FileControls.vue'
import ImportDraftPanel from '../components/ImportDraft.vue'
import ImportRowsCell from '../components/ImportRowsCell.vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tab from 'primevue/tab'
import TabList from 'primevue/tablist'
import TabPanel from 'primevue/tabpanel'
import TabPanels from 'primevue/tabpanels'
import Tabs from 'primevue/tabs'
import Tag from 'primevue/tag'
import { importsApi } from '../api/endpoints'
import { IMPORT_STATUS_SEVERITY, importWhen, saveBlob, type ImportBatchRow,
  type ImportDraft } from '../domain/importBatch'
import { IMPORT_TYPE_LABELS, importTypeLabel } from '../domain/importTypes'
import { useBack } from '../composables/useBack'

/** типы страницы импорта; схемы матриц и справочники — своими разделами */
const IMPORTABLE = ['staff', 'amt', 'traffic', 'efficiency', 'history', 'competency']
const TYPE_OPTIONS = IMPORTABLE.map((value) => ({ value, label: IMPORT_TYPE_LABELS[value] ?? value }))
/** машина пакета: черновик → применён | ошибка применения */
const STATUS_OPTIONS: { value: ImportBatchRow['status']; label: string }[] = [
  { value: 'draft', label: 'Черновик' }, { value: 'applied', label: 'Применён' },
  { value: 'failed', label: 'Ошибка применения' }]

const route = useRoute()
const router = useRouter()
const backToList = useBack('/imports')

// --- вкладки страницы: активная — в адресе (?tab=), смена — заменой записи истории ---
const tab = computed(() => (route.query.tab === 'history' ? 'history' : 'upload'))
function setTab(value: string | number) {
  const t = String(value)
  if (t === tab.value) return
  void router.replace({ query: t === 'history' ? { tab: 'history' } : {} })
}

const type = ref<string | null>(null)
const file = ref<File | null>(null)
const month = ref('')
const busy = ref(false)
/** перемонтировать FileControls после успешной проверки: чип проверенного файла снят */
const uploadKey = ref(0)
/** светофор и эффективность — месячные снимки: месяц нужен, если его нет в имени файла */
const SNAPSHOT_TYPES = ['traffic', 'efficiency']
const monthNeeded = computed(() => SNAPSHOT_TYPES.includes(type.value ?? ''))

const batches = ref<ImportBatchRow[]>([])
/** фильтры истории — в блоке фильтров таблицы, клиентские */
const fType = ref<string | null>(null)
const fStatus = ref<ImportBatchRow['status'] | null>(null)
const filteredBatches = computed(() => batches.value.filter((b) =>
  (!fType.value || b.type === fType.value) && (!fStatus.value || b.status === fStatus.value)))

onMounted(load)
async function load() { batches.value = await importsApi.list() }

// --- открытый пакет: ?draft=N — черновик, применённый пакет или ошибка применения ---
const draftId = computed(() => {
  const n = Number(route.query.draft)
  return Number.isInteger(n) && n > 0 ? n : null
})
const draft = ref<ImportDraft | null>(null)
watch(draftId, (id) => { if (id) void loadDraft(); else draft.value = null }, { immediate: true })

/** панель снимается до чтения: мёртвая ссылка (пакет удалён) не показывает прежний пакет —
 *  остаётся список, причину называет единый канал ошибок */
async function loadDraft() {
  if (!draftId.value) return
  draft.value = null
  const id = draftId.value
  const loaded = await importsApi.get(id)
  if (draftId.value === id) draft.value = loaded  // адрес успел уйти — ответ не показываем
  void load() // статус пакета мог смениться — история за ним
}

/** открыть пакет; замена черновика — заменой записи истории: заменённый пакет удалён,
 *  «назад» из нового ведёт к списку, а не к мёртвой ссылке на него */
function open(id: number, replace = false) {
  const location = { query: { draft: String(id) } }
  if (replace) void router.replace(location)
  else void router.push(location)
}

/** выбранный файл проверяется сразу; тот же тип, что у открытого черновика, — замена
 *  этого черновика исправленным файлом */
function onSelect(f: File) {
  file.value = f
  checkSelected()
}

function checkSelected() {
  if (!file.value || !type.value) return
  const old = draft.value
  void runCheck(type.value, old?.status === 'draft' && old.type === type.value ? old.id : undefined)
}

/** проверка файла: черновик создаётся на сервере и открывается; месячные типы берут
 *  месяц параметром, когда его нет в имени файла */
async function runCheck(importType: string, replaceOf?: number) {
  if (!file.value) return
  busy.value = true
  try {
    const params: { month?: string; replace_of?: number } = {}
    if (SNAPSHOT_TYPES.includes(importType) && month.value) params.month = month.value
    if (replaceOf) params.replace_of = replaceOf
    const { batch_id: id } = await importsApi.preview(importType, file.value, params)
    file.value = null
    uploadKey.value += 1
    open(id, replaceOf !== undefined)
  } catch { /* raise показал причину; чип файла остаётся — проверку можно повторить */ }
  finally { busy.value = false }
}

/** исправленный файл из панели черновика — замена этого черновика */
function replaceDraft(f: File) {
  if (!draft.value) return
  file.value = f
  void runCheck(draft.value.type, draft.value.id)
}

async function downloadTemplate() {
  try { saveBlob(await importsApi.staffTemplate(), 'staff-template.xlsx') }
  catch { /* raise уже показал причину */ }
}
</script>

<style scoped>
.upload-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.note { margin: 10px 0 0; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>
