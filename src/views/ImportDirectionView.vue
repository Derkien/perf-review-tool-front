<template>
  <!-- Страница направления импорта (change external-hr-events, доработка 20.12): «одно
       направление — одна страница» — что загружает и меняет, загрузка файла, черновики
       (работа продолжается отсюда) и пакеты (история). Открытый пакет — мастер импорта
       (?draft=N): проверка → настройки → что изменится → применение → результат -->
  <div class="page">
    <div class="head">
      <Button icon="pi pi-arrow-left" label="К импорту данных" size="small" severity="secondary" text
              data-testid="import-direction-back" @click="back" />
      <h1 data-testid="import-direction-title">{{ title }}</h1>
      <p v-if="direction" class="muted lead" data-testid="import-direction-lead">
        {{ direction.loads }}. {{ direction.changes }}.
      </p>
    </div>

    <div ref="wizardHost">
      <ImportWizard v-if="draft" :key="draft.id" :draft="draft"
                    @changed="onChanged" @removed="closeDraft" @replace="replaceDraft" />
    </div>

    <Card>
      <template #content>
        <div class="upload-row">
          <!-- файл удерживается чипом, если проверка не удалась (нет месяца, файл не
               разобран): тогда его повторяет кнопка «Проверить файл» -->
          <FileControls :key="uploadKey" :template="type === 'staff' ? 'Шаблон кадровой книги' : null"
                        template-tip="Листы «Как заполнять» и «Справочники»: инструкция и допустимые значения из системы"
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
          Выбранный файл проверяется и открывается мастером: проверка → настройки → что изменится →
          применение (необратимо). Загрузка ничего не меняет.
          Черновик хранится {{ ttl }} дней без изменений, потом истекает — работу продолжают новой
          загрузкой файла, настройки переносятся.
        </p>
      </template>
    </Card>

    <Tabs :value="tab" lazy @update:value="setTab">
      <TabList>
        <Tab value="drafts">Черновики{{ drafts.length ? ` (${drafts.length})` : '' }}</Tab>
        <Tab value="packages">Пакеты</Tab>
      </TabList>
      <TabPanels>
        <!-- черновики — работа, которую продолжают: ступень, где стоит каждый -->
        <TabPanel value="drafts">
          <AppTable :value="drafts" size="small" row-key="id" table-testid="imports-drafts"
                    empty-text="Черновиков нет — загрузите файл выше">
            <Column field="updated_at" header="Изменён" sortable style="width: 150px">
              <template #body="{ data: b }">{{ importWhen(b.updated_at || b.created_at) }}</template>
            </Column>
            <Column field="filename" header="Файл" sortable style="min-width: 220px" />
            <Column field="author_email" header="Загрузил" sortable style="min-width: 180px" />
            <Column field="rows_total" header="Строки" sortable style="width: 170px">
              <template #body="{ data: b }"><ImportRowsCell :batch="b" /></template>
            </Column>
            <Column field="step" header="Ступень" sortable style="width: 170px">
              <template #body="{ data: b }">{{ IMPORT_STEP_LABELS[(b as ImportBatchRow).step ?? 'check'] }}</template>
            </Column>
            <Column header="Действия" frozen align-frozen="right" style="width: 90px">
              <template #body="{ data: b }">
                <Button icon="pi pi-pencil" size="small" severity="secondary" text rounded
                        aria-label="Продолжить" v-tooltip.top="'Продолжить черновик'"
                        :data-testid="`import-open-${b.id}`" @click="open(b.id)" />
              </template>
            </Column>
          </AppTable>
        </TabPanel>

        <!-- пакеты — история направления: применённые, с ошибкой применения, истёкшие;
             истёкший пересобирается файлом (настройки переносятся) -->
        <TabPanel value="packages">
          <AppTable :value="filteredPackages" size="small" row-key="id" table-testid="imports-history"
                    empty-text="Пакетов с такими фильтрами нет">
            <template #filters>
              <Select v-model="fStatus" :options="STATUS_OPTIONS" option-label="label" option-value="value"
                      placeholder="Статус" size="small" show-clear class="f-field"
                      data-testid="imports-history-status-filter" />
              <span class="f-search">
                <i class="pi pi-search" />
                <InputText v-model="fQ" placeholder="Поиск: файл, автор" size="small" class="w100"
                           data-testid="imports-history-q" />
              </span>
            </template>
            <Column field="id" header="#" sortable style="width: 70px" />
            <Column field="created_at" header="Загружен" sortable style="width: 150px">
              <template #body="{ data: b }">{{ importWhen(b.created_at) }}</template>
            </Column>
            <Column field="filename" header="Файл" sortable style="min-width: 220px" />
            <Column field="author_email" header="Автор" sortable style="min-width: 180px" />
            <Column field="status" header="Статус" sortable style="width: 170px">
              <template #body="{ data: b }">
                <Tag :value="b.status_label" :severity="IMPORT_STATUS_SEVERITY[(b as ImportBatchRow).status]" />
              </template>
            </Column>
            <Column field="rows_total" header="Строки" sortable sort-field="rows_total" style="width: 170px">
              <template #body="{ data: b }"><ImportRowsCell :batch="b" /></template>
            </Column>
            <Column field="summary" header="Итог" sortable style="min-width: 260px" />
            <Column header="Действия" frozen align-frozen="right" style="width: 90px">
              <template #body="{ data: b }">
                <Button icon="pi pi-eye" size="small" severity="secondary" text rounded
                        aria-label="Открыть" v-tooltip.top="'Открыть пакет'"
                        :data-testid="`import-open-${b.id}`" @click="open(b.id)" />
                <Button v-if="b.status === 'expired'" icon="pi pi-refresh" size="small"
                        severity="secondary" text rounded aria-label="Пересобрать"
                        v-tooltip.top="'Пересобрать: загрузить файл заново, настройки истёкшего черновика перенесутся'"
                        :data-testid="`import-rebuild-${b.id}`" @click="rebuild(b.id)" />
              </template>
            </Column>
          </AppTable>
        </TabPanel>
      </TabPanels>
    </Tabs>
    <input ref="rebuildInput" type="file" accept=".xlsx" class="hidden-input" data-testid="import-rebuild-input"
           @change="onRebuildFile" />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppTable from '../components/AppTable.vue'
import FileControls from '../components/FileControls.vue'
import ImportRowsCell from '../components/ImportRowsCell.vue'
import ImportWizard from '../components/ImportWizard.vue'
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
import { useBack } from '../composables/useBack'
import { IMPORT_STATUS_SEVERITY, IMPORT_STEP_LABELS, importWhen, saveBlob, type ImportBatchRow,
  type ImportDirection, type ImportDraft, type ImportStatus } from '../domain/importBatch'
import { importTypeLabel } from '../domain/importTypes'

const route = useRoute()
const router = useRouter()
// «откуда ушёл — туда и пришёл»: из перечня направлений — назад по истории (поиск
// перечня на месте), по прямой ссылке — к перечню
const back = useBack('/imports')

// --- вкладки страницы: активная — в адресе (?tab=), смена — заменой записи истории ---
const tab = computed(() => (route.query.tab === 'packages' ? 'packages' : 'drafts'))
function setTab(value: string | number) {
  const t = String(value)
  if (t === tab.value) return
  void router.replace({ query: { ...route.query, tab: t === 'packages' ? 'packages' : undefined } })
}

// --- направление: тип — параметр пути (переход между направлениями реиспользует
//     компонент — читаем по адресу, память «роутер не перемонтирует»)
const type = computed(() => String(route.params.type || ''))
const directions = ref<ImportDirection[]>([])
const direction = computed(() => directions.value.find((d) => d.type === type.value) ?? null)
const title = computed(() => direction.value?.title ?? importTypeLabel(type.value))
const ttl = computed(() => direction.value?.draft_ttl_days ?? 30)

const batches = ref<ImportBatchRow[]>([])
const drafts = computed(() => batches.value.filter((b) => b.status === 'draft'))
const packages = computed(() => batches.value.filter((b) => b.status !== 'draft'))
const STATUS_OPTIONS: { value: ImportStatus; label: string }[] = [
  { value: 'applied', label: 'Применён' }, { value: 'failed', label: 'Ошибка применения' },
  { value: 'expired', label: 'Истёк' }]
const fStatus = ref<ImportStatus | null>(null)
const fQ = ref('')
const filteredPackages = computed(() => packages.value.filter((b) =>
  (!fStatus.value || b.status === fStatus.value)
  && (!fQ.value.trim()
    || `${b.filename} ${b.author_email ?? ''}`.toLowerCase().includes(fQ.value.trim().toLowerCase()))))

watch(type, () => {
  batches.value = []
  directions.value = []
  void load()
}, { immediate: true })

async function load() {
  if (!type.value) return
  const t = type.value
  const [list, all] = await Promise.all([importsApi.list(t), importsApi.directions()])
  if (t !== type.value) return  // адрес успел уйти — ответ не показываем
  batches.value = list
  directions.value = all
}

// --- открытый пакет: ?draft=N — черновик (мастер), применённый, отказавший или истёкший ---
const wizardHost = ref<HTMLElement | null>(null)
const draftId = computed(() => {
  const n = Number(route.query.draft)
  return Number.isInteger(n) && n > 0 ? n : null
})
const draft = ref<ImportDraft | null>(null)
watch([draftId, type], () => { if (draftId.value) void loadDraft(); else draft.value = null },
  { immediate: true })

/** панель снимается до чтения: мёртвая ссылка (пакет удалён) не показывает прежний пакет —
 *  остаётся страница направления, причину называет единый канал ошибок */
async function loadDraft() {
  if (!draftId.value) return
  draft.value = null
  const id = draftId.value
  const loaded = await importsApi.get(id)
  if (draftId.value === id) {
    draft.value = loaded
    // мастер открывается на дальнейшей ступени — он и есть работа страницы
    await nextTick()
    wizardHost.value?.scrollIntoView({ block: 'start' })
  }
  void load() // статус пакета мог смениться — списки за ним
}

/** пакет изменён (перепроверен, подтверждены настройки, применён, отказ): перечитать —
 *  списки тоже; ответ действия уже несёт пакет — без лишнего чтения */
function onChanged(updated?: ImportDraft) {
  if (updated) draft.value = updated
  else void loadDraft()
  void load()
}

function closeDraft() {
  void router.replace({ query: { ...route.query, draft: undefined } })
}

/** открыть пакет; замена черновика — заменой записи истории: заменённый пакет удалён,
 *  «назад» из нового ведёт к странице направления, а не к мёртвой ссылке на него */
function open(id: number, replace = false) {
  const location = { query: { ...route.query, draft: String(id) } }
  if (replace) void router.replace(location)
  else void router.push(location)
}

// --- загрузка файла ---
const file = ref<File | null>(null)
const month = ref('')
const busy = ref(false)
/** перемонтировать FileControls после успешной проверки: чип проверенного файла снят */
const uploadKey = ref(0)
/** светофор и эффективность — месячные снимки: месяц нужен, если его нет в имени файла */
const SNAPSHOT_TYPES = ['traffic', 'efficiency']
const monthNeeded = computed(() => SNAPSHOT_TYPES.includes(type.value))

/** выбранный файл проверяется сразу; открытый черновик (или истёкший пакет) этого
 *  направления — заменяется этим файлом: черновик поглощается, истёкший пересобирается */
function onSelect(f: File) {
  file.value = f
  checkSelected()
}

function replaceTarget(): number | undefined {
  const d = draft.value
  return d && d.type === type.value && (d.status === 'draft' || d.status === 'expired') ? d.id : undefined
}

function checkSelected() {
  if (!file.value || !type.value) return
  void runCheck(type.value, file.value, replaceTarget())
}

/** проверка файла: черновик создаётся на сервере и открывается; месячные типы берут
 *  месяц параметром, когда его нет в имени файла */
async function runCheck(importType: string, f: File, replaceOf?: number) {
  busy.value = true
  try {
    const params: { month?: string; replace_of?: number } = {}
    if (SNAPSHOT_TYPES.includes(importType) && month.value) params.month = month.value
    if (replaceOf) params.replace_of = replaceOf
    const { batch_id: id } = await importsApi.preview(importType, f, params)
    file.value = null
    uploadKey.value += 1
    open(id, replaceOf !== undefined)
  } catch { /* raise показал причину; чип файла остаётся — проверку можно повторить */ }
  finally { busy.value = false }
}

/** исправленный файл из мастера — замена (или пересборка) открытого пакета */
function replaceDraft(f: File) {
  if (!draft.value) return
  void runCheck(draft.value.type, f, draft.value.id)
}

/** пересобрать истёкший пакет: файл выбирается скрытым полем, настройки переносятся */
const rebuildInput = ref<HTMLInputElement | null>(null)
const rebuildOf = ref<number | null>(null)
function rebuild(id: number) {
  rebuildOf.value = id
  if (rebuildInput.value) rebuildInput.value.value = ''
  rebuildInput.value?.click()
}
function onRebuildFile(ev: Event) {
  const f = (ev.target as HTMLInputElement).files?.[0]
  const id = rebuildOf.value
  rebuildOf.value = null
  if (f && id) void runCheck(type.value, f, id)
}

async function downloadTemplate() {
  try { saveBlob(await importsApi.staffTemplate(), 'staff-template.xlsx') }
  catch { /* raise уже показал причину */ }
}
</script>

<style scoped>
.head { margin-bottom: 6px; }
.head h1 { margin: 6px 0 2px; }
.lead { margin: 0; max-width: 900px; }
.upload-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.note { margin: 10px 0 0; }
.hidden-input { display: none; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>
