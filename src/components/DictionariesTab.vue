<template>
  <div data-testid="dictionaries">
    <div class="schemas-toolbar">
      <div v-if="!selected">
        <p class="muted small" style="margin:0">
          Управление списками значений: грейды (порядок = вес — влияет на расчёты
          калибровки и норм), категории и пункты компетенций, любые новые справочники.
          Валидация шаблона схем идёт по ним. Наполнение — двумя путями одного формата:
          руками здесь или файлом (импорт добавляет новое и создаёт новые справочники;
          существующее не удаляется и не переименовывается).
        </p>
      </div>
      <div v-else>
        <!-- возврат к списку — родительская крошка каркаса («Perf Review › Справочники»):
             выбранный справочник живёт в адресе, отдельной стрелки нет (openspec ui-rules-guard) -->
        <h2 style="margin:2px 0 4px">{{ selected.title }} <Tag class="dict-code-tag" v-if="selected.code_managed" severity="secondary" value="в коде" v-tooltip.top="{ value: 'Слаг изменить нельзя\n\nСправочник зарегистрирован в коде константой', class: 'tip-wide' }" /></h2>
        <p class="muted small" style="margin:0">
          <code>{{ selected.slug }}</code><span v-if="selected.description"> — {{ selected.description }}</span>
        </p>
      </div>
      <!-- порядок един в обоих режимах: [выгрузка] [файл] [создание] — создающее
           действие всегда крайнее правое (консистентность, приёмка 17.11); выбор файла
           сразу открывает дифф-предпросмотр — отдельной кнопки импорта нет -->
      <FileControls v-if="!selected"
                    template="Выгрузить справочники"
                    template-tip="Выгрузить все справочники одним файлом"
                    template-testid="dict-export-btn"
                    upload-label="Загрузить справочники…" :accept="'.xlsx'"
                    upload-testid="dict-upload" :loading="busy"
                    @template="downloadExport()" @select="onFileSelected">
        <Button icon="pi pi-plus" text rounded size="small" severity="secondary"
                aria-label="Новый справочник" v-tooltip.top="'Создать справочник'"
                data-testid="dict-create-btn" @click="openDictCreate" />
      </FileControls>
      <FileControls v-else
                    template="Выгрузить справочник"
                    template-tip="Выгрузить один справочник — источник диффа"
                    template-testid="dict-export-one-btn"
                    upload-label="Загрузить справочники…" :accept="'.xlsx'"
                    upload-testid="dict-upload" :loading="busy"
                    @template="downloadExport(selected ? selected.slug : undefined)"
                    @select="onFileSelected">
        <Button icon="pi pi-plus" text rounded size="small"
                aria-label="Добавить значение" v-tooltip.top="'Добавить значение в справочник'"
                data-testid="dict-item-create-btn" @click="openCreate" />
      </FileControls>
    </div>

    <!-- список справочников; поиск — в блоке фильтров таблицы. С запросом та же таблица
         показывает совпадения и по справочникам, и по значениям всех справочников
         (колонка «Тип») — один раздел, одна таблица (заказчик 20.12) -->
    <template v-if="!selected">
      <AppTable attention-exempt="справочник: реестр словарей — настройки без завершаемого состояния строки"
                :value="listRows" size="small" row-key="key" data-testid="dict-list-table"
                style="max-width: 860px" :empty-text="searching ? 'Ничего не найдено' : 'Нет данных'">
        <template #filters>
          <span class="f-search">
            <i class="pi pi-search" />
            <InputText v-model="search" size="small" class="w100" data-testid="dict-search-input"
                       placeholder="Поиск по справочникам и всем значениям (название / слаг)" />
          </span>
          <span v-if="searching && globalMatches.length" class="muted small">
            Найдено значений во всех справочниках: {{ globalMatches.length }}
          </span>
        </template>
        <Column v-if="searching" field="kind" header="Тип" style="width: 130px">
          <template #body="{ data: r }">
            <Tag :value="r.kind === 'dict' ? 'Справочник' : 'Значение'"
                 :severity="r.kind === 'dict' ? 'secondary' : 'info'"
                 :data-testid="`dict-row-${r.kind}`" />
          </template>
        </Column>
        <!-- «в коде» — влита в название: безымянных колонок нет -->
        <Column field="name" header="Название" sortable>
          <template #body="{ data: r }">
            <b>{{ r.name }}</b>
            <Tag v-if="r.codeManaged" severity="secondary" value="в коде"
                 v-tooltip.top="{ value: 'Изменение недоступно\n\nСлаг справочника и слаги значений используются системой', class: 'tip-wide' }" />
          </template>
        </Column>
        <Column field="slug" header="Слаг" sortable>
          <template #body="{ data: r }"><code>{{ r.slug }}</code></template>
        </Column>
        <Column v-if="!searching" field="count" header="Значений" sortable />
        <Column v-else field="where" header="Где" sortable />
        <Column header="Действия">
          <template #body="{ data: r }">
            <template v-if="r.kind === 'dict'">
              <Button icon="pi pi-list" text rounded size="small" aria-label="Значения"
                      v-tooltip.top="'Открыть значения справочника'"
                      :data-testid="`dict-open-${r.slug}`" @click.stop="openDict({ data: r.dict })" />
              <Button icon="pi pi-pencil" text rounded size="small" aria-label="Править"
                      v-tooltip.top="'Править справочник'"
                      :data-testid="`dict-edit-${r.slug}`" @click.stop="openDictEdit(r.dict)" />
            </template>
            <Button v-else icon="pi pi-arrow-up-left" text rounded size="small"
                    aria-label="К справочнику"
                    v-tooltip.top="`Открыть справочник «${r.dictSlug}»`"
                    :data-testid="`dict-goto-${r.slug}`" @click.stop="gotoDict(r.dictSlug)" />
          </template>
        </Column>
      </AppTable>
      <p class="muted small">
        Справочники только растут: переименование значения и удаление недоступны — история
        версий схем и разметки ссылается на строки. Слаги могут использоваться в коде:
        смена слага — только после консультации с разработчиком.
      </p>
    </template>

    <!-- значения выбранного справочника -->
    <template v-else>
      <AppTable attention-exempt="справочник: значения выбранного словаря — правят напрямую, у строки нет «закрыто»"
                :value="filteredItems" size="small" data-testid="dict-items-table" style="max-width: 960px">
        <template #filters>
          <span class="f-search">
            <i class="pi pi-search" />
            <InputText v-model="search" size="small" class="w100" data-testid="dict-search-input"
                       placeholder="Поиск значений (значение / слаг / тайтл)" />
          </span>
        </template>
        <Column field="slug" header="Слаг" sortable sort-field="slug">
          <template #body="{ data: it }"><code>{{ it.slug }}</code></template>
        </Column>
        <Column field="value" header="Значение" sortable sort-field="value">
          <template #body="{ data: it }"><b>{{ it.value }}</b></template>
        </Column>
        <Column v-if="selected.has_categories" field="category" header="Категория" sortable>
          <template #body="{ data: it }">{{ it.category || '—' }}</template>
        </Column>
        <Column field="title" header="Тайтл" sortable />
        <Column field="order_no" header="Порядок" sortable>
          <template #body="{ data: it }">
            <span v-if="isGrades" v-tooltip.top="' порядок = вес грейда (расчёты калибровки и норм)'">
              {{ it.order_no }}
            </span>
            <span v-else>{{ it.order_no }}</span>
          </template>
        </Column>
        <Column header="Действия">
          <template #body="{ data: it }">
            <Button icon="pi pi-pencil" text rounded size="small" aria-label="Править"
                    v-tooltip.top="'Править значение'"
                    :data-testid="`dict-item-edit-${it.id}`" @click="openEdit(it)" />
          </template>
        </Column>
      </AppTable>
      <p class="muted small">
        Справочники только растут: переименование значения и удаление недоступны — история
        версий схем и разметки ссылается на строки.
      </p>
    </template>

    <!-- модалка импорта справочников (апсерт: новые справочники + добавления/правки) -->
    <Dialog v-model:visible="diffVisible" modal header="Импорт справочников — предпросмотр"
            style="width: 720px">
      <Message v-if="diff && diff.no_changes" severity="info" :sticky="true">
        Без изменений: значения и порядок совпадают с текущими справочниками.
      </Message>
      <template v-if="diff && !diff.no_changes">
        <div v-for="(sheet, slug) in diff.sheets" :key="slug" class="diff-sheet">
          <h4 style="margin:8px 0 4px">
            <template v-if="sheet.new">
              <i class="pi pi-plus-circle" style="font-size:.8em" /> НОВЫЙ справочник
              <code>{{ slug }}</code> — будет создан целиком ({{ sheet.added.length }} знач.)
            </template>
            <template v-else>{{ dictTitle(slug as string) }}</template>
          </h4>
          <p v-if="!sheet.added.length && !sheet.edited.length" class="muted small">без изменений</p>
          <ul v-if="sheet.added.length" class="small">
            <li v-for="a in sheet.added" :key="a.value" data-testid="dict-diff-added">
              + {{ a.value }}<span v-if="a.category"> ({{ a.category }})</span>
            </li>
          </ul>
          <ul v-if="sheet.edited.length" class="small">
            <li v-for="e in sheet.edited" :key="e.value">
              ~ {{ e.value }}<span v-if="e.title">: тайтл → «{{ e.title }}»</span><span v-if="e.order_no">: порядок → {{ e.order_no }}</span>
            </li>
          </ul>
        </div>
      </template>
      <template #footer>
        <Button label="Отмена" severity="secondary" text @click="diffVisible = false" />
        <Button label="Применить импорт" :disabled="!diff || diff.no_changes" :loading="busy"
                data-testid="dict-diff-apply" @click="applyImport" />
      </template>
    </Dialog>

    <!-- блокирующие ошибки импорта: персистентный список + файл ошибок (приёмка 12.11) -->
    <ImportErrorsDialog v-model:visible="importErrorsVisible"
                        :message="importErrors?.message || ''"
                        :errors="importErrors?.errors || []" />

    <!-- модалка справочника (создание/правка) -->
    <Dialog v-model:visible="dictDialogVisible" modal
            :header="dictIsNew ? 'Новый справочник' : 'Правка справочника'" style="width: 520px">
      <div class="type-form">
        <label v-if="dictIsNew">Слаг
          <InputText v-model="dictForm.slug" placeholder="пусто — сгенерируем из названия"
                     data-testid="dict-slug-input" />
          <span class="muted small">
            Латиница/цифры/дефис, до 32 символов; по нему листы выгрузки. Можно оставить
            пустым — сгенерируем транслитерацией названия.
          </span>
        </label>
        <label v-else>Слаг
          <InputText v-model="dictForm.slug" :disabled="dictForm.codeManaged"
                     data-testid="dict-slug-input" />
          <span v-if="dictForm.codeManaged" class="muted small">
            Используется системой (константа в коде) — изменение недоступно.
          </span>
          <span v-else-if="dictForm.slug !== dictForm.origSlug" class="muted small warn-text">
            Слаг может использоваться в коде: смена может сломать систему — обратитесь к разработчику.
          </span>
        </label>
        <label>Название
          <InputText v-model="dictForm.title" data-testid="dict-title-input" />
        </label>
        <label>Описание
          <InputText v-model="dictForm.description" data-testid="dict-desc-input" />
        </label>
      </div>
      <template #footer>
        <Button label="Отмена" severity="secondary" text @click="dictDialogVisible = false" />
        <Button :label="dictIsNew ? 'Создать' : 'Сохранить'" :loading="busy"
                data-testid="dict-dict-submit" @click="saveDict" />
      </template>
    </Dialog>

    <!-- модалка добавления/правки значения -->
    <Dialog v-model:visible="itemDialogVisible" modal :header="itemIsNew ? 'Новое значение' : 'Правка значения'"
            style="width: 520px">
      <div class="type-form">
        <label v-if="itemIsNew">Значение (неизменяемо после создания)
          <InputText v-model="itemForm.value" data-testid="dict-item-value-input" />
        </label>
        <label v-else>Значение
          <InputText :model-value="itemForm.value" disabled />
        </label>
        <label>Слаг
          <InputText v-model="itemForm.slug" :disabled="isCodeManaged"
                     data-testid="dict-item-slug-input" />
          <span v-if="itemIsNew" class="muted small">
            Пусто — сгенерируется автоматически (транслитерация значения).
          </span>
          <span v-else-if="isCodeManaged" class="muted small">
            Используется системой (константа в коде) — изменение недоступно.
          </span>
          <span v-else-if="itemForm.slug !== itemForm.origSlug" class="muted small warn-text">
            Слаг может использоваться в коде: смена может сломать систему — обратитесь к разработчику.
          </span>
        </label>
        <label>Тайтл
          <InputText v-model="itemForm.title" data-testid="dict-item-title-input" />
        </label>
        <label>Порядок
          <InputText v-model="itemOrderStr" type="number" data-testid="dict-item-order-input" />
        </label>
        <label v-if="hasCategories">Категория{{ itemIsNew && isItemDict ? ' (обязательна для пунктов)' : '' }}
          <Select v-model="itemForm.category" :options="categoryOptions" size="small"
                  data-testid="dict-item-category-input" />
          <span class="muted small">
            Значение родительского справочника «{{ parentTitle }}»; вложенность — один уровень.
          </span>
        </label>
      </div>
      <p v-if="!itemIsNew && isGrades" class="muted small">
        Правка порядка грейда = правка веса: влияет на расчёты калибровки и норм.
      </p>
      <template #footer>
        <Button label="Отмена" severity="secondary" text @click="itemDialogVisible = false" />
        <Button :label="itemIsNew ? 'Добавить' : 'Сохранить'" :loading="busy"
                data-testid="dict-item-submit" @click="saveItem" />
      </template>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import FileControls from './FileControls.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { dictionariesApi, trackAction } from '../api/endpoints'
import ImportErrorsDialog from './ImportErrorsDialog.vue'
import type { ImportErrorRow } from './ImportErrorsDialog.vue'
import type { DictionaryItemRow, DictionaryRow, DictDiffSheet } from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'
import { usePageLabel } from '../composables/usePageLabel'
import { useToast } from 'primevue/usetoast'

const toast = useToast()
const confirmDialog = useAppConfirm()

const route = useRoute()
const router = useRouter()
const dictionaries = ref<DictionaryRow[]>([])
const items = ref<DictionaryItemRow[]>([])
const busy = ref(false)
const file = ref<File | null>(null)
const search = ref('')
const diff = ref<{ sheets: Record<string, DictDiffSheet>; no_changes: boolean } | null>(null)
const diffVisible = ref(false)
/** ленивый кэш значений всех справочников для глобального поиска */
const globalItems = ref<(DictionaryItemRow & { dictSlug: string; dictTitle: string })[]>([])
const globalLoaded = ref(false)

const dictDialogVisible = ref(false)
const dictIsNew = ref(true)
const dictForm = ref({ slug: '', title: '', description: '', origSlug: '', codeManaged: false })

const itemDialogVisible = ref(false)
const itemIsNew = ref(true)
const itemForm = ref<{ id: number; value: string; slug: string; origSlug: string; title: string; order: number | null; category: string }>(
  { id: 0, value: '', slug: '', origSlug: '', title: '', order: null, category: '' })
const itemOrderStr = ref('')

const selected = computed(() => dictionaries.value.find((d) => d.slug === selectedSlug.value) || null)
const isGrades = computed(() => selectedSlug.value === 'grade')
const isItemDict = computed(() => selectedSlug.value === 'competency-item')
const isCodeManaged = computed(() => selected.value?.code_managed ?? false)
const hasCategories = computed(() => selected.value?.has_categories ?? false)
const parentSlug = computed(() => selected.value?.parent_slug || '')
const parentTitle = computed(() =>
  dictionaries.value.find((d) => d.slug === parentSlug.value)?.title || parentSlug.value)
const categoryValues = ref<string[]>([])
const categoryOptions = computed(() =>
  hasCategories.value ? categoryValues.value : [])

const filteredDictionaries = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return dictionaries.value
  return dictionaries.value.filter((d) =>
    d.title.toLowerCase().includes(q) || d.slug.toLowerCase().includes(q))
})

const filteredItems = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return items.value
  return items.value.filter((it) =>
    it.value.toLowerCase().includes(q) || it.slug.toLowerCase().includes(q)
    || it.title.toLowerCase().includes(q))
})

/** Глобальный поиск по значениям всех справочников (в режиме списка справочников). */
const globalMatches = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q || !globalLoaded.value) return []
  return globalItems.value.filter((it) =>
    it.value.toLowerCase().includes(q) || it.slug.toLowerCase().includes(q)
    || it.title.toLowerCase().includes(q)).slice(0, 50)
})

/** строка списка: справочник — всегда; с поисковым запросом к нему добавляются
 *  совпадения по значениям всех справочников (одна таблица вместо второй с результатами) */
type ListRow =
  | { key: string; kind: 'dict'; name: string; slug: string; codeManaged: boolean; count: number; where: string; dict: DictionaryRow }
  | { key: string; kind: 'value'; name: string; slug: string; codeManaged: boolean; count: number; where: string; dictSlug: string }
const searching = computed(() => !!search.value.trim())
const listRows = computed<ListRow[]>(() => {
  const dicts: ListRow[] = filteredDictionaries.value.map((d) => ({
    key: `dict:${d.slug}`, kind: 'dict', name: d.title, slug: d.slug, codeManaged: d.code_managed,
    count: d.items_count, where: '', dict: d,
  }))
  if (!searching.value) return dicts
  return [...dicts, ...globalMatches.value.map((it): ListRow => ({
    key: `value:${it.dictSlug}:${it.id}`, kind: 'value', name: it.value, slug: it.slug,
    codeManaged: false, count: 0, where: it.dictTitle, dictSlug: it.dictSlug,
  }))]
})

function dictTitle(slug: string): string {
  return dictionaries.value.find((d) => d.slug === slug)?.title || slug
}

onMounted(load)

async function load() {
  try {
    dictionaries.value = await dictionariesApi.list()
  } catch (e) {
  }
}

async function loadGlobalItems() {
  if (globalLoaded.value) return
  const all = await Promise.all(dictionaries.value.map(async (d) => {
    try {
      const rows = await dictionariesApi.items(d.slug)
      return rows.map((r) => ({ ...r, dictSlug: d.slug, dictTitle: d.title }))
    } catch { return [] }
  }))
  globalItems.value = all.flat()
  globalLoaded.value = true
}

// глобальный поиск лениво тянет значения всех справочников (один раз)
watch(search, (v) => { if (v.trim()) void loadGlobalItems() })

/** выбранный справочник — в адресе (/admin/dictionaries/<слаг>): рефреш и прямая ссылка
 *  сохраняют выбор (правило «подразделы = URL-роуты»), возврат к списку — родительская
 *  крошка каркаса (useBack). Слаг читаем только своего раздела: чужой id в адресе
 *  (/admin/incoming/12) панели других разделов не поднимают */
const selectedSlug = computed(() =>
  String(route.params?.section || '') === 'dictionaries' ? String(route.params?.id || '') : '')

function openDict(ev: { data: DictionaryRow }) {
  void router.push(`/admin/dictionaries/${ev.data.slug}`)
  search.value = ''
}

async function gotoDict(slug: string) {
  await router.push(`/admin/dictionaries/${slug}`)
}

// выбор сменился адресом — значения перечитываются; вернулись к списку — чистим
// (immediate: прямой ссылкой на /admin/dictionaries/<слаг> — без смены адреса)
watch(selectedSlug, () => {
  items.value = []
  void loadItems()
}, { immediate: true })

// подпись страницы для крошек каркаса: открытый справочник называет себя («Perf Review ›
// Справочники › Грейды»), список — без подписи
const pageLabel = usePageLabel()
watch([selectedSlug, () => dictionaries.value], ([slug, dicts]) => {
  const d = dicts.find((x) => x.slug === slug)
  if (d) pageLabel.set(d.title)
  else pageLabel.clear()
})

async function loadItems() {
  if (!selectedSlug.value) return
  try {
    items.value = await dictionariesApi.items(selectedSlug.value)
    if (parentSlug.value) {
      categoryValues.value = await dictionariesApi.items(parentSlug.value)
        .then((rows) => rows.map((r) => r.value))
    }
  } catch (e) {
  }
}

async function downloadExport(slug?: string) {
  busy.value = true
  try {
    const blob = await dictionariesApi.export(slug)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = slug ? `dictionary-${slug}.xlsx` : 'dictionaries.xlsx'
    a.click()
    URL.revokeObjectURL(url)
    trackAction('dictionaries', { action: 'export', slug: slug || 'all' })
  } catch (e) {
  } finally {
    busy.value = false
  }
}

/** выбор файла сразу открывает дифф-предпросмотр (дизайн-схема §4) */
function onFileSelected(f: File) {
  file.value = f
  void previewImport()
}

/** Блокирующие ошибки импорта справочников — персистентная модалка (приёмка 12.11):
 *  структурный detail {message, errors[]} таблицей + файл ошибок; строчный — текстом. */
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
}

async function previewImport() {
  if (!file.value) return
  busy.value = true
  try {
    diff.value = await dictionariesApi.importPreview(file.value)
    diffVisible.value = true
  } catch (e) {
    showImportErrors(e, 'Файл не принят')
  } finally {
    busy.value = false
  }
}

async function applyImport() {
  if (!file.value || !diff.value) return
  busy.value = true
  try {
    const res = await dictionariesApi.importApply(file.value)
    toast.add({ severity: 'success',
                summary: `Справочники обновлены: создано ${res.created || 0}, `
                          + `добавлено ${res.added}, правок ${res.edited}`, life: 5000 })
    diffVisible.value = false
    file.value = null
    globalLoaded.value = false
    await load()
    await loadItems()
  } catch (e) {
    showImportErrors(e, 'Не применено')
  } finally {
    busy.value = false
  }
}

function openDictCreate() {
  dictIsNew.value = true
  dictForm.value = { slug: '', title: '', description: '', origSlug: '', codeManaged: false }
  dictDialogVisible.value = true
}

function openDictEdit(d: DictionaryRow) {
  dictIsNew.value = false
  dictForm.value = { slug: d.slug, title: d.title, description: d.description || '',
                     origSlug: d.slug, codeManaged: d.code_managed }
  dictDialogVisible.value = true
}

async function saveDict() {
  const form = dictForm.value
  busy.value = true
  try {
    if (dictIsNew.value) {
      await dictionariesApi.createDictionary({
        slug: form.slug.trim(), title: form.title.trim(), description: form.description.trim(),
      })
      toast.add({ severity: 'success', summary: `Справочник создан: ${form.title}`, life: 4000 })
      trackAction('dictionaries', { action: 'create-dictionary', slug: form.slug })
    } else {
      const slugChanged = form.slug.trim() !== form.origSlug && !form.codeManaged
      if (slugChanged) {
        const ok = await confirmDialog.ask({
          header: 'Изменить слаг справочника?',
          message: `Слаг «${form.origSlug}» → «${form.slug.trim()}». Слаг может использоваться `
            + 'в коде системы — смена может её сломать. За изменением нужно обратиться '
            + 'к разработчику.',
          okLabel: 'Изменить слаг',
          danger: true,
        })
        if (ok === null) { busy.value = false; return }
      }
      await dictionariesApi.patchDictionary(form.origSlug, {
        title: form.title.trim(),
        description: form.description,
        ...(slugChanged ? { slug: form.slug.trim() } : {}),
      })
      toast.add({ severity: 'success', summary: `Справочник сохранён: ${form.title}`, life: 4000 })
      trackAction('dictionaries', { action: 'patch-dictionary', slug: form.origSlug })
    }
    dictDialogVisible.value = false
    globalLoaded.value = false
    await load()
    if (selectedSlug.value) await loadItems()
  } catch (e) {
  } finally {
    busy.value = false
  }
}

function openCreate() {
  itemIsNew.value = true
  itemForm.value = { id: 0, value: '', slug: '', origSlug: '', title: '', order: null, category: '' }
  itemOrderStr.value = ''
  itemDialogVisible.value = true
}

function openEdit(it: DictionaryItemRow) {
  itemIsNew.value = false
  itemForm.value = { id: it.id, value: it.value, slug: it.slug, origSlug: it.slug,
                     title: it.title, order: it.order_no, category: it.category }
  itemOrderStr.value = String(it.order_no)
  itemDialogVisible.value = true
}

async function saveItem() {
  const form = itemForm.value
  const order = itemOrderStr.value === '' ? null : Number(itemOrderStr.value)
  busy.value = true
  try {
    if (itemIsNew.value) {
      await dictionariesApi.createItem(selectedSlug.value, {
        value: form.value.trim(), title: form.title.trim() || form.value.trim(),
        order_no: order,
        category: hasCategories.value ? form.category : '',
        slug: form.slug.trim(),
      })
      toast.add({ severity: 'success', summary: `Значение добавлено: ${form.value}`, life: 4000 })
      trackAction('dictionaries', { action: 'create-item', dictionary: selectedSlug.value })
    } else {
      // правка порядка грейда = правка веса: предупреждение до сохранения
      if (isGrades.value && order !== null && order !== form.order) {
        const ok = await confirmDialog.ask({
          header: 'Изменить вес грейда?',
          message: `Порядок грейда «${form.value}»: ${form.order} → ${order}. Вес грейда участвует `
            + 'в расчётах калибровки и норм — числа на живых данных изменятся.',
          okLabel: 'Изменить вес',
          danger: true,
        })
        if (ok === null) { busy.value = false; return }
      }
      const slugChanged = !isCodeManaged.value && form.slug.trim() !== form.origSlug
      if (slugChanged) {
        const ok = await confirmDialog.ask({
          header: 'Изменить слаг значения?',
          message: `Слаг «${form.origSlug}» → «${form.slug.trim()}» у значения «${form.value}». `
            + 'Слаг может использоваться в коде системы — смена может её сломать. '
            + 'За изменением нужно обратиться к разработчику.',
          okLabel: 'Изменить слаг',
          danger: true,
        })
        if (ok === null) { busy.value = false; return }
      }
      await dictionariesApi.patchItem(selectedSlug.value, form.id, {
        title: form.title.trim() || form.value,
        ...(order !== null ? { order_no: order } : {}),
        ...(slugChanged ? { slug: form.slug.trim() } : {}),
        ...(hasCategories.value ? { category: form.category } : {}),
      })
      toast.add({ severity: 'success', summary: `Сохранено: ${form.value}`, life: 4000 })
      trackAction('dictionaries', { action: 'patch-item', dictionary: selectedSlug.value })
    }
    itemDialogVisible.value = false
    globalLoaded.value = false
    await loadItems()
  } catch (e) {
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.schemas-toolbar { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; flex-wrap: wrap; margin-bottom: 12px; }
.toolbar-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
.warn-text { color: var(--t-warn); }
.dict-code-tag { margin-left: 6px; }
.diff-sheet { margin-bottom: 10px; }
.type-form { display: flex; flex-direction: column; gap: 10px; }
.type-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
</style>
