<template>
  <!-- Импорт данных — единый раздел (change external-hr-events, четвёртая приёмка Н.1):
       «Пакет и черновик — это одна и та же история… таблицей, с фильтрами по состояниям».
       Блок загрузки (право импорта) и одна таблица пакетов всех типов импорта:
       рабочий список (Т12) — открытые по умолчанию, порядок внимания задаёт сервер.
       /imports/<тип> — та же страница с предвыбранным типом импорта (старые
       ссылки живы); пакеты открываются страницей /imports/<тип>/<id> -->
  <div class="page">
    <div class="head">
      <h1 data-testid="imports-title">Импорт данных</h1>
      <p class="muted lead" data-testid="imports-lead">
        Файл проверяется и открывается мастером: проверка → настройки → что изменится →
        применение. Загрузка ничего не меняет; пакет применяется только целиком и не откатывается.
      </p>
    </div>

    <!-- загрузка — тем, кто вправе импортировать; аудит видит только таблицу -->
    <Card v-if="canImport">
      <template #content>
        <div class="upload-row">
          <Select v-model="type" :options="typeOptions" option-label="label" option-value="value"
                  placeholder="Тип импорта" size="small" class="f-field wide"
                  data-testid="imports-type-select" />
          <!-- файл удерживается чипом, если проверка не удалась (нет месяца, файл не
               разобран): тогда его повторяет кнопка «Проверить файл» -->
          <FileControls :key="uploadKey" :template="templateLabel"
                        :template-tip="'Листы «Как заполнять» и «Справочники»\n\nИнструкция и допустимые значения из системы'"
                        template-testid="import-staff-template"
                        :filled-label="filledLabel" :filled-testid="filledTestid"
                        :filled-tip="'Файл с тем, что уже загружено в систему\n\nПравьте и загружайте обратно'"
                        upload-label="Выбрать файл…" :accept="'.xlsx'" :hold="true"
                        :disabled="!type" :loading="busy" upload-testid="import-upload"
                        @template="downloadTemplate" @filled="downloadFilled"
                        @select="onSelect" @clear="file = null" />
          <InputText v-if="monthNeeded" v-model="month" placeholder="YYYY-MM (если не в имени файла)"
                     size="small" data-testid="import-month" />
          <Button v-if="file && type" icon="pi pi-eye" label="Проверить файл" size="small"
                  :loading="busy" data-testid="import-check" @click="checkSelected" />
        </div>
        <p class="muted small note">
          Черновик хранится {{ ttl }} дней без изменений, потом истекает — работу продолжают
          новой загрузкой файла, настройки переносятся.
        </p>
      </template>
    </Card>

    <Message v-if="failed" severity="error" :closable="false" data-testid="imports-error">
      Пакеты не загрузились —
      <button type="button" class="ulink" @click="load">обновить</button>.
    </Message>
    <AppTable v-else :value="filtered" :loading="loading" size="small" row-key="id" :rows="50"
              table-testid="imports-table" attention="queue"
              :empty-text="emptyText">
      <template #quick>
        <!-- Т12: состояние рабочего списка — «Открытые» (черновик, ошибка, истёк)
             нажато по умолчанию, применённые — под «Закрытые»; числа — сервер (Т9) -->
        <AttentionChips :model="state" :counts="counts" testid="imports-table"
                        @update:model="state = $event" />
      </template>
      <template #filters>
        <Select v-model="fType" :options="filterTypeOptions" option-label="label" option-value="value"
                placeholder="Тип импорта" size="small" show-clear class="f-field"
                data-testid="imports-type-filter" />
        <!-- конкретный статус сужает запрос на сервере (D8: состояние и статус — до limit);
             пока держится — открыты все состояния (D5), снятие возвращает «Открытые» -->
        <Select v-model="fStatus" :options="STATUS_OPTIONS" option-label="label" option-value="value"
                placeholder="Состояние" size="small" show-clear class="f-field"
                data-testid="imports-status-filter" @update:model-value="reload" />
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="fQ" placeholder="Поиск: файл, автор" size="small" class="w100"
                     data-testid="imports-q" />
        </span>
      </template>
      <template #actions>
        <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                aria-label="Обновить" v-tooltip.top="'Обновить'" data-testid="imports-refresh"
                @click="load" />
      </template>
      <Column field="id" header="#" sortable style="width: 70px" />
      <Column field="filename" header="Пакет — файл" sortable style="min-width: 220px" />
      <Column field="type" header="Тип импорта" sortable style="width: 190px">
        <template #body="{ data: b }">{{ importTypeLabel(b.type) }}</template>
      </Column>
      <Column field="status" header="Состояние" sortable style="width: 170px">
        <template #body="{ data: b }">
          <Tag :value="b.status_label" :severity="IMPORT_STATUS_SEVERITY[(b as ImportBatchRow).status]" />
        </template>
      </Column>
      <Column field="rows_total" header="Строки" sortable style="width: 170px">
        <template #body="{ data: b }"><ImportRowsCell :batch="b" /></template>
      </Column>
      <Column field="updated_at" header="Изменён" sortable style="width: 150px">
        <template #body="{ data: b }">{{ importWhen(b.updated_at || b.created_at) }}</template>
      </Column>
      <Column field="author_email" header="Автор" sortable style="min-width: 180px" />
      <Column header="Действия" frozen align-frozen="right" style="width: 90px">
        <template #body="{ data: b }">
          <!-- черновик — работа, а не итог: продолжается в мастере страницы пакета
               (только с правом импорта); применённый открывает карточку -->
          <Button v-if="b.status === 'draft' && canImport" icon="pi pi-pencil" size="small"
                  severity="secondary" text rounded aria-label="Продолжить"
                  v-tooltip.top="'Продолжить черновик'"
                  :data-testid="`import-open-${b.id}`" @click="open(b.id, b.type)" />
          <Button v-else-if="b.status !== 'draft'" icon="pi pi-eye" size="small"
                  severity="secondary" text rounded aria-label="Открыть"
                  v-tooltip.top="'Открыть пакет'"
                  :data-testid="`import-open-${b.id}`" @click="open(b.id, b.type)" />
          <Button v-if="b.status === 'expired' && canImport" icon="pi pi-refresh" size="small"
                  severity="secondary" text rounded aria-label="Пересобрать"
                  v-tooltip.top="{ value: 'Пересобрать: загрузить файл заново\n\nНастройки истёкшего черновика перенесутся', class: 'tip-wide' }"
                  :data-testid="`import-rebuild-${b.id}`" @click="rebuild(b.id)" />
        </template>
      </Column>
    </AppTable>
    <!-- смежные разделы, куда уходят результаты и где живут справочники (Н5) -->
    <p class="muted small note" data-testid="imports-related">
      Шаблоны схем матриц загружаются в разделе
      <router-link to="/admin/schemas" class="ulink">«Матрицы компетенций»</router-link>;
      справочники должностей и ставок правятся в разделах
      <router-link to="/admin/positions" class="ulink">«Должности»</router-link> и
      <router-link to="/admin/amt" class="ulink">«Должности АМТ»</router-link>.
      <template v-if="auth.can('ROLE_U_SETTINGS')">Места в режиме «На утверждении» —
        <router-link to="/admin/hr-decisions" class="ulink">«Решения по событиям»</router-link>.</template>
    </p>
    <!-- ui-exempt L14: пересборка черновика — тот же файл того же типа, шаблон — в блоке
         загрузки этой страницы; выбор файла ведёт кнопка «Пересобрать» строки пакета -->
    <input ref="rebuildInput" type="file" accept=".xlsx" class="hidden-input" data-testid="import-rebuild-input"
           @change="onRebuildFile" />
    <!-- файл схем совпал с активными версиями (приказ 22.12): черновик-дубль не
         создаётся — ответ «менять нечего» вместо перехода в мастер -->
    <ImportIdenticalDialog v-model:visible="identicalVisible" :pairs="identicalPairs" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppTable from '../components/AppTable.vue'
import AttentionChips from '../components/AttentionChips.vue'
import FileControls from '../components/FileControls.vue'
import ImportIdenticalDialog from '../components/ImportIdenticalDialog.vue'
import ImportRowsCell from '../components/ImportRowsCell.vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { importsApi, type SchemaDiffPair } from '../api/endpoints'
import { usePageLabel } from '../composables/usePageLabel'
import type { AttentionState, StateCounts } from '../domain/attention'
import { IMPORT_STATUS_SEVERITY, importWhen, saveBlob, type ImportBatchRow,
  type ImportDirection, type ImportStatus } from '../domain/importBatch'
import { importTypeLabel } from '../domain/importTypes'
import { useAuth } from '../stores/auth'

const route = useRoute()
const router = useRouter()
const auth = useAuth()
/** право импорта: загрузка, «Продолжить» и «Пересобрать»; таблица — право импорта или аудита */
const canImport = computed(() => auth.can('ROLE_C_IMPORT'))

// --- предвыбранный тип импорта: адрес /imports/<тип> (старые ссылки живы); переход между
//     типами реиспользует компонент — читаем по адресу и следим. Предвыбор — это
//     применённый фильтр таблицы (G07 «список → сущность»): /imports/staff показывает
//     пакеты staff, Select типа стоит на нём и снимается; хаб — все пакеты
const type = ref(String(route.params.type || ''))
const fType = ref<string | null>(route.params.type ? String(route.params.type) : null)
watch(() => route.params.type, (t) => {
  type.value = String(t || '')
  fType.value = t ? String(t) : null
})

const pageLabel = usePageLabel()
const directions = ref<ImportDirection[]>([])
const direction = computed(() => directions.value.find((d) => d.type === type.value) ?? null)
const ttl = computed(() => direction.value?.draft_ttl_days ?? 30)
watch([type, directions], () => pageLabel.set(direction.value?.title ?? 'Импорт данных'),
      { immediate: true })

const typeOptions = computed(() => directions.value.map((d) => ({ value: d.type, label: d.title })))

// --- одна таблица всех пакетов; состояние и порядок — сервер (Т12/D8: до limit),
//     клиентскую сортировку «черновики сверху» сняли — порядок задаёт сервер ---
const batches = ref<ImportBatchRow[]>([])
const loading = ref(true)
const failed = ref(false)
/** Т12: старт «Открытые» — черновики, ошибки применения, истёкшие; применённые
 *  (закрытые) — под плашкой «Закрытые» */
const state = ref<AttentionState>('open')
const counts = ref<StateCounts | null>(null)
const fStatus = ref<ImportStatus | null>(null)
const fQ = ref('')
// D5: фильтр конкретного статуса (в том числе спрятанных — «Применён») обязан
// показывать свои строки — пока держится, открыты все состояния
const effState = computed<AttentionState>(() => (fStatus.value ? 'all' : state.value))
/** типы фильтра — из фактических пакетов (схемы грузятся в «Матрицах», пакет виден
 *  здесь) плюс предвыбранный адресом и справочник типов у кого есть право: под
 *  «Открытыми» закрытых пакетов в ответе нет, но фильтр готовится заранее */
const filterTypeOptions = computed(() =>
  [...new Set([type.value, ...batches.value.map((b) => b.type),
    ...directions.value.map((d) => d.type)].filter(Boolean))]
    .map((t) => ({ value: t, label: importTypeLabel(t) })))
const STATUS_OPTIONS: { value: ImportStatus; label: string }[] = [
  { value: 'draft', label: 'Черновик' }, { value: 'applied', label: 'Применён' },
  { value: 'failed', label: 'Ошибка применения' }, { value: 'expired', label: 'Истёк' }]
const filtered = computed(() => batches.value.filter((b) =>
  (!fType.value || b.type === fType.value)
  && (!fQ.value.trim() || `${b.filename} ${b.author_email ?? ''}`.toLowerCase()
    .includes(fQ.value.trim().toLowerCase()))))
/** пустое состояние (К5): под «Открытыми» называет, где закрытые */
const emptyText = computed(() => effState.value === 'open' && !fType.value && !fQ.value.trim()
  ? 'Открытых пакетов нет — черновиков, ошибок и истёкших нет; применённые — под плашкой «Закрытые»'
  : 'Пакетов с такими фильтрами нет — загрузите файл выше')

/** возврат из карточки пакета — черновики и последний пакет свежие; вкладки не перемонтируются */
watch(() => route.fullPath, (p, prev) => {
  if (prev && prev !== p && prev.startsWith('/imports/') && route.path === '/imports') void load()
})

// прежний адрес мастера (/imports?draft=N) — редирект на страницу этого пакета
watch(() => route.query.draft, async (raw) => {
  const id = Number(raw)
  if (!Number.isInteger(id) || id <= 0) return
  try {
    const batch = await importsApi.get(id)
    await router.replace({ path: `/imports/${batch.type}/${id}` })
  } catch { /* пакет удалён: причина — глобальным каналом; остаёмся на таблице */
    await router.replace({ path: '/imports' })
  }
}, { immediate: true })

function reload() { void load() }
// смена плашек состояния («Открытые»/«Закрытые»/«Все») — перечитывание
watch(state, () => { if (!fStatus.value) reload() })

async function load() {
  loading.value = true
  failed.value = false
  try {
    const res = await importsApi.list(null, fStatus.value, effState.value)
    batches.value = res.items
    counts.value = res.counts
    if (canImport.value) directions.value = await importsApi.directions()
  } catch { failed.value = true } /* raise показал причину */
  finally { loading.value = false }
}
onMounted(load)

// --- пакеты открываются страницами /imports/<тип>/<id> — и черновик (мастер), и пакет ---
function open(id: number, batchType: string) {
  void router.push(`/imports/${batchType}/${id}`)
}

// --- загрузка файла по выбранному типу импорта ---
const file = ref<File | null>(null)
const month = ref('')
const busy = ref(false)
/** перемонтировать FileControls после успешной проверки: чип проверенного файла снят */
const uploadKey = ref(0)
/** светофор и эффективность — месячные снимки: месяц нужен, если его нет в имени файла */
const SNAPSHOT_TYPES = ['traffic', 'efficiency']
const monthNeeded = computed(() => SNAPSHOT_TYPES.includes(type.value))
const templateLabel = computed(() => {
  if (type.value === 'staff') return 'Шаблон кадровой книги'
  if (type.value === 'amt') return 'Шаблон справочника АМТ'
  if (type.value === 'amt-bands') return 'Шаблон вилок АМТ'
  return null
})
/** «Шаблон с данными» — только тем, кто вправе выкачать эти данные (право раньше
 *  списка): кадровая книга несёт оклад и премию — право экспорта кадров, рыночные
 *  вилки — деньги-право; справочник АМТ — по праву импорта */
const MONEY_RIGHTS = ['ROLE_V_AMT_BANDS', 'ROLE_V_SALARY_ANY', 'ROLE_V_SALARY_SUBORDINATE']
const filledLabel = computed(() => {
  const t = type.value
  const allowed = t === 'amt' || (t === 'staff' && auth.can('ROLE_EXPORT_STAFF'))
    || (t === 'amt-bands' && MONEY_RIGHTS.some((p) => auth.can(p)))
  return allowed ? 'Шаблон с данными' : null
})
const filledTestid = computed(() => (type.value ? `import-${type.value}-template-filled` : undefined))

/** выбранный файл проверяется сразу; замена черновика исправленным файлом — со страницы
 *  самого черновика (загрузка здесь создаёт новый пакет) */
function onSelect(f: File) {
  file.value = f
  checkSelected()
}

function checkSelected() {
  if (!file.value || !type.value) return
  void runCheck(type.value, file.value)
}

/** проверка файла: черновик создаётся на сервере и открывается; месячные типы берут
 *  месяц параметром, когда его нет в имени файла. Исключение — файл схем, совпавший
 *  с активными версиями всех пар (приказ 22.12): черновика нет, показываем «менять
 *  нечего» вместо мастера */
const identicalVisible = ref(false)
const identicalPairs = ref<SchemaDiffPair[]>([])
async function runCheck(importType: string, f: File, replaceOf?: number) {
  busy.value = true
  try {
    const params: { month?: string; replace_of?: number } = {}
    if (SNAPSHOT_TYPES.includes(importType) && month.value) params.month = month.value
    if (replaceOf) params.replace_of = replaceOf
    const r = await importsApi.preview(importType, f, params)
    file.value = null
    uploadKey.value += 1
    if (r.identical) {
      identicalPairs.value = (r.pairs as SchemaDiffPair[]) ?? []
      identicalVisible.value = true
      return
    }
    void router.push(`/imports/${importType}/${r.batch_id}`)
  } catch { /* raise показал причину; чип файла остаётся — проверку можно повторить */ }
  finally { busy.value = false }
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
  const batch = id ? batches.value.find((b) => b.id === id) : undefined
  if (f && batch) void runCheck(batch.type, f, batch.id)
}

async function downloadTemplate() {
  try {
    if (type.value === 'amt') saveBlob(await importsApi.amtTemplate(), 'amt-template.xlsx')
    else if (type.value === 'amt-bands') saveBlob(await importsApi.amtBandsTemplate(), 'amt-bands-template.xlsx')
    else saveBlob(await importsApi.staffTemplate(), 'staff-template.xlsx')
  } catch { /* raise уже показал причину */ }
}

async function downloadFilled() {
  try {
    if (type.value === 'amt') saveBlob(await importsApi.amtTemplate({ filled: true }), 'amt-template-filled.xlsx')
    else if (type.value === 'amt-bands') saveBlob(await importsApi.amtBandsTemplate({ filled: true }), 'amt-bands-template-filled.xlsx')
    else saveBlob(await importsApi.staffTemplate({ filled: true }), 'staff-template-filled.xlsx')
  } catch { /* raise уже показал причину */ }
}
</script>

<style scoped>
.head { margin-bottom: 6px; }
.head h1 { margin: 6px 0 2px; }
.lead { margin: 0; max-width: 900px; }
.upload-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.note { margin: 10px 0 0; }
.hidden-input { display: none; }
.ulink { color: var(--t-primary); text-decoration: none; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>
