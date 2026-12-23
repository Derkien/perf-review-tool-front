<template>
  <div class="app-table" :class="{ 'app-table-compact': compact, 'app-table-flow': flows }"
       :style="{ '--filters-h': `${filtersH}px` }" :data-testid="tableTestid"
       :data-filters="$slots.filters || $slots.quick ? 'on' : filtersExempt ? 'exempt' : 'none'"
       :data-filters-exempt="filtersExempt || undefined"
       :data-attention="attention || (attentionExempt ? 'exempt' : 'none')"
       :data-attention-exempt="attentionExempt || undefined">
    <!-- корень один: комментарий перед корневым элементом делает шаблон фрагментом (падает
         wrapper.classes() в tests/app-table.spec.ts) — комментарии только внутри корня -->
    <!-- data-filters: on — есть блок фильтров; exempt — фильтров нет по объявленной причине
         (filters-exempt, причина — в data-filters-exempt); none — нарушение, гон e2e [G13] -->
    <!-- data-attention: queue — рабочий список (по умолчанию только требующие действия);
         flags — реестр с признаками внимания; exempt — вне правила с причиной
         (data-attention-exempt); none — нарушение, гон e2e [G19] (UI-RULES Т12) -->
    <!-- --filters-h: высота блока фильтров замером — под неё прибиваются заголовки колонок;
         app-table-flow — таблица «течёт» со страницей: шапка прибита к странице (см. скрипт) -->
    <!-- фильтры — одним блоком над таблицей, и только здесь: поля первым рядом, быстрые
         фильтры (плашки с числом, слот #quick) — вторым; счётчик строк — всегда; действия
         над таблицей (слот #actions, например «Обновить») — рядом со счётчиком: прибиты
         вместе с блоком, а не пропадают при прокрутке (заказчик 17.12) -->
    <!-- exportable: «Скачать таблицу» — у каждой таблицы (ui-rules-guard), даже без
         блока фильтров — тогда он состоит из одной строки со счётчиком и выгрузкой -->
    <div v-if="$slots.filters || $slots.quick || exportable" ref="filtersEl" class="app-table-filters">
      <div v-if="$slots.filters" class="app-table-row">
        <slot name="filters" />
        <template v-if="!$slots.quick">
          <span class="app-table-count muted small">строк: {{ total ?? value.length }}</span>
          <Button v-if="exportable" icon="pi pi-download" label="Скачать таблицу" size="small"
                  severity="secondary" text :loading="exporting" data-testid="table-export"
                  v-tooltip.top="{ value: exportTip, class: 'tip-wide' }" @click="exportCsv" />
          <slot name="actions" />
        </template>
      </div>
      <div v-if="$slots.quick" class="app-table-row">
        <slot name="quick" />
        <span class="app-table-count muted small">строк: {{ total ?? value.length }}</span>
        <Button v-if="exportable" icon="pi pi-download" label="Скачать таблицу" size="small"
                severity="secondary" text :loading="exporting" data-testid="table-export"
                v-tooltip.top="{ value: exportTip, class: 'tip-wide' }" @click="exportCsv" />
        <slot name="actions" />
      </div>
      <div v-if="!$slots.filters && !$slots.quick" class="app-table-row">
        <span class="app-table-count muted small">строк: {{ total ?? value.length }}</span>
        <Button v-if="exportable" icon="pi pi-download" label="Скачать таблицу" size="small"
                severity="secondary" text :loading="exporting" data-testid="table-export"
                v-tooltip.top="{ value: exportTip, class: 'tip-wide' }" @click="exportCsv" />
        <slot name="actions" />
      </div>
    </div>

    <!-- пагинатор: авто-правило «строк больше rows»; lazy-таблица (страницы грузит
         сервер, total знает он) передаёт paginator явно — явное побеждает, иначе
         полная страница оставалась без пагинатора -->
    <!-- :scrollable после $attrs побеждает атрибут вызова: прокрутка внутри — по умолчанию -->
    <DataTable ref="dt" v-bind="$attrs" :value="value" :scrollable="scrollableOn"
               :data-key="($attrs['data-key'] as string) || rowKey" :loading="loading"
               :paginator="($attrs.paginator as boolean | undefined) ?? value.length > rows"
               :rows="rows"
               :rows-per-page-options="pageSizes ?? undefined"
               :paginator-template="pageSizes
                 ? 'FirstPageLink PrevPageLink CurrentPageReport NextPageLink LastPageLink RowsPerPageDropdown'
                 : 'FirstPageLink PrevPageLink CurrentPageReport NextPageLink LastPageLink'"
               :current-page-report-template="'{first}–{last} из {totalRecords}'">
      <!-- выбор по ключам: переживает фильтр/страницу (события DataTable-селекции
           unreliable при смене :value — инцидент 17.11, см. docs/standards/02-TABLES).
           Строк с галочкой нет — колонки выбора нет: пустая шапка-галочка лишь вызывает
           недоумевание (заказчик 23.12, Т7) -->
      <Column v-if="selectedKeys && keys.size > 0" :style="{ width: '3rem' }">
        <template #header>
          <Checkbox :model-value="allChecked" binary
                    :indeterminate="someChecked && !allChecked"
                    :data-testid="`${tableTestid}-check-all`"
                    @update:model-value="(v: boolean) => $emit('toggle-all', v)" />
        </template>
        <template #body="{ data: row }">
          <!-- строка без права выбора (например, пропущенная запуском) галочки не имеет -->
          <Checkbox v-if="isSelectable(row)" :model-value="selectedKeys.has(String(row[rowKey]))" binary
                    :data-testid="`${tableTestid}-check-${keyOf(row)}`"
                    @update:model-value="$emit('toggle-key', keyOf(row))" />
        </template>
      </Column>
      <slot />
      <template v-if="$slots.expansion" #expansion="scope">
        <slot name="expansion" v-bind="scope" />
      </template>
      <template v-if="$slots.groupheader" #groupheader="scope">
        <slot name="groupheader" v-bind="scope" />
      </template>

    </DataTable>

    <div v-if="!value.length && !loading" class="app-table-empty muted small"
         :data-testid="`${tableTestid}-empty`">
      {{ emptyText }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useAttrs, watch } from 'vue'
import type { VNode } from 'vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Column from 'primevue/column'
import DataTable from 'primevue/datatable'
import { localIsoDate } from '../domain/date'
import { rowCell, saveBlob } from '../domain/importBatch'

/**
 * Единственный системный компонент таблиц (docs/standards/02-TABLES.md).
 * Внутри — готовый PrimeVue DataTable; обёртка фиксирует поведение системы:
 * авто-пагинация (>rows — показ, ≤rows — скрыта), выбор по ключам (переживает
 * фильтр/страницу), блок фильтров со счётчиком (поля — слот #filters, быстрые
 * фильтры плашками — слот #quick), пустое состояние, loading, плавающая шапка,
 * «Скачать таблицу» (CSV видимого набора; lazy-таблица — через loadAll целиком).
 * Колонки передаются слотом; сортировка —sortable у колонок; прочие пропсы
 * DataTable — через v-bind="$attrs".
 */
const props = withDefaults(defineProps<{
  value: object[]
  rowKey?: string
  rows?: number
  /** варианты «строк на страницу»; null — без выбора (число строк задаёт экран — окно разбора) */
  pageSizes?: number[] | null
  loading?: boolean
  emptyText?: string
  /** Set ключей выбранных строк; отсутствие пропа = без колонки выбора */
  selectedKeys?: Set<string> | null
  /** кому строка даёт галочку выбора; отсутствие пропа = все строки */
  selectable?: ((row: object) => boolean) | null
  /** строк под фильтром всего (lazy-таблица грузит страницу); без — число строк в таблице */
  total?: number | null
  /** все строки под текущими фильтрами — для lazy-таблицы (страницы грузит сервер);
   *  нет — lazy-таблица выгружает только загруженную страницу (имя файла с «-page») */
  loadAll?: () => Promise<object[]>
  /** скрыть дефолтную «Скачать таблицу» (таблица — виджет выбора без данных) */
  exportable?: boolean
  /** плотные ячейки — для широких таблиц (много колонок в ширине панели на 1440):
   *  отступы ячеек меньше, данные и действия остаются на экране без прокрутки */
  compact?: boolean
  tableTestid?: string
  /** почему у таблицы нет блока фильтров (#filters / #quick) — по матрице стандарта таблиц
   *  (02-TABLES «Колонка = фильтр + сортировка»): причина обязательна и видна в DOM
   *  (data-filters-exempt) — гон e2e [G13] и линт L1 снимают таблицу без фильтров и без
   *  причины; с фильтрами и с причиной — устаревшее исключение, линт L1 падает */
  filtersExempt?: string | null
  /** объявление по правилу Т12 (рабочие списки — сначала внимание): queue — рабочий список,
   *  по умолчанию только требующие действия, закрытое за плашкой; flags — реестр с признаками
   *  внимания (требующие внимания сверху, ничего не спрятано). Видно в DOM (data-attention);
   *  линт L13 требует объявление или причину, гон e2e [G19] проверяет дефолт очереди */
  attention?: 'queue' | 'flags' | null
  /** почему таблица вне правила Т12 — «<категория>: <пояснение>», категории: журнал,
   *  справочник, выбор, состав, агрегат. Видно в DOM (data-attention-exempt) */
  attentionExempt?: string | null
}>(), {
  rowKey: 'id', rows: 20, pageSizes: () => [20, 50, 100], loading: false,
  emptyText: 'Нет данных', selectedKeys: null, selectable: null, total: null,
  exportable: true, compact: false, tableTestid: 'app-table', filtersExempt: null,
  attention: null, attentionExempt: null,
})

defineEmits<{ (e: 'toggle-key', key: string): void; (e: 'toggle-all', checked: boolean): void }>()
defineOptions({ inheritAttrs: false })

function isSelectable(row: object): boolean {
  return !props.selectable || props.selectable(row)
}
/** ключи строк, имеющих галочку: «выбраны все» считается по ним, и по ним же решается,
 *  выводить ли колонку выбора; выбранных строк нет — выбранного не бывает (every по пустому
 *  набору давал true: шапка выглядела отмеченной, клик чистил пустой выбор — заказчик 23.12, Т7) */
const keys = computed(() =>
  new Set(props.value.filter(isSelectable)
    .map((r) => String((r as Record<string, unknown>)[props.rowKey]))))
const allChecked = computed(() =>
  keys.value.size > 0 && [...keys.value].every((k) => props.selectedKeys?.has(k)))
function keyOf(row: object): string {
  return String((row as Record<string, unknown>)[props.rowKey])
}

const someChecked = computed(() =>
  [...keys.value].some((k) => props.selectedKeys?.has(k)) && !allChecked.value)

// --- плавающая шапка (заказчик 17.12): высота блока фильтров — замером, поля
// переносятся рядом и на узкой панели блок выше; заголовки колонок прибиты под ним ---
const filtersEl = ref<HTMLElement | null>(null)
const filtersH = ref(0)
const resizeObserve = new ResizeObserver(() => {
  filtersH.value = filtersEl.value?.offsetHeight ?? 0
})
watch(filtersEl, (el, prev) => {
  if (prev) resizeObserve.unobserve(prev)
  if (el) resizeObserve.observe(el)
}, { flush: 'post' })
onBeforeUnmount(() => resizeObserve.disconnect())

// --- «течёт» со страницей: шапка прибита к странице. Прокрутка внутри — по умолчанию
// у каждой таблицы (страница не должна распираться вбок): вписывается в панель (замер)
// — течёт, шире панели — прокрутка внутри (шапку прибивает уже нечего прибивать к
// странице); со scroll-height — никогда: у неё свой вертикальный скролл, шапку
// прибивает PrimeVue. Выключение прокрутки — только явным :scrollable="false" ---
const attrs = useAttrs()
/** атрибут может прийти кебабом (шаблон) или верблюжьей (h () в тестах) */
const hasAttr = (kebab: string, camel: string): boolean => kebab in attrs || camel in attrs
const scrollableOn = computed(() => (attrs.scrollable ?? true) !== false)
const wide = ref(false)
const flows = computed(() => !hasAttr('scroll-height', 'scrollHeight') && (!scrollableOn.value || !wide.value))

const dt = ref<{ $el: HTMLElement | null } | null>(null)
function measureWide() {
  const c = dt.value?.$el?.querySelector('.p-datatable-table-container')
  wide.value = !!c && scrollableOn.value && c.scrollWidth > c.clientWidth + 1
}
const widthObserve = new ResizeObserver(measureWide)
// панель меняет ширину — корень; содержимое шире — сама таблица
watch(dt, (el, prev) => {
  if (prev?.$el) widthObserve.unobserve(prev.$el)
  if (el?.$el) widthObserve.observe(el.$el)
}, { flush: 'post' })
onMounted(() => nextTick(() => {
  measureWide()
  const table = dt.value?.$el?.querySelector('.p-datatable-table')
  if (table) widthObserve.observe(table)
}))
watch(() => [props.value, props.loading], () => nextTick(measureWide))
onBeforeUnmount(() => widthObserve.disconnect())

// --- «Скачать таблицу» (ui-rules-guard): CSV видимого набора строк для Excel ---
// сбой сборки/сохранения локального файла здесь не тостится: это не API-ошибка,
// поверхность сбоя — ноль (строки и saveBlob), а тост уводил бы AppTable в зависимость
// от сервиса тостов (ломает тесты без провайдера). Ошибка loadAll (API) уходит в
// глобальный канал raise() как обычно
const exporting = ref(false)
const exportTip = computed(() => props.total != null && !props.loadAll
  ? 'Выгрузить строки таблицы в CSV\n\nВыгружена только загруженная страница'
  : 'Выгрузить строки таблицы в CSV')
/** колонки выгрузки — из определений PrimeVue (dt.columns): колонки без header (выбор,
 *  раскрытие) не выгружаются; у колонки без field значений нет — пустые ячейки.
 *  shortcut: составная колонка с одним #body без field в CSV пуста — задавать field,
 *  когда её содержимое нужно в выгрузке */
function exportColumns(): { header: string; field: string }[] {
  const cols: VNode[] = (dt.value as unknown as { columns?: VNode[] } | null)?.columns ?? []
  const out: { header: string; field: string }[] = []
  for (const col of cols) {
    const p = (col.props ?? {}) as Record<string, unknown>
    if (p.header == null) continue
    out.push({ header: String(p.header), field: String(p.field ?? p.header) })
  }
  return out
}
/** ячейка как текст (rowCell — как в картах пакетов: массив « / », объект «ключ: значение»);
 *  спецсимволы CSV — в кавычках с удвоением кавычек */
function csvCell(value: unknown): string {
  const text = rowCell(value)
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}
async function exportCsv() {
  exporting.value = true
  try {
    const lazy = props.total != null
    // lazy-таблица выгружает всё под фильтрами через loadAll
    const rows = lazy && props.loadAll ? await props.loadAll() : props.value
    const cols = exportColumns()
    const csv = '\uFEFF' + [cols.map((c) => c.header),
      ...rows.map((r) => cols.map((c) => csvCell((r as Record<string, unknown>)[c.field]))),
    ].map((line) => line.join(';')).join('\r\n')
    // только загруженная страница (lazy без loadAll) помечена в имени файла
    saveBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `${props.tableTestid}${lazy && !props.loadAll ? '-page' : ''}-${localIsoDate(new Date())}.csv`)
  } finally {
    exporting.value = false
  }
}
</script>

<style scoped>
/* плавающая шапка (ui-design-system «Шапка таблицы — плавающая»): блок фильтров и
   заголовки колонок прибиты к верху прокручиваемой области — страницы или
   содержимого окна. PrimeVue ставит контейнеру таблицы overflow: auto инлайн-стилем
   (и у таблиц без прокрутки) — sticky цеплялся бы за него, а не за страницу, поэтому
   перебиваем важно; заголовки прибивает сам thead (его же PrimeVue объявляет
   position: sticky инлайн — для th он содержащий блок, th из своей строки не выедет).
   Правило — только «текущим» таблицам (app-table-flow, см. скрипт): у таблиц с
   прокруткой внутри заголовки прибиты самим PrimeVue */
/* блок с рамкой и подложкой — содержимое не ближе 12 px к границе (03-UI-DESIGN §6) */
.app-table-filters { display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px;
  background: var(--t-surface-alt-2); border: 1px solid var(--t-border); border-radius: 10px; padding: var(--sp-3);
  position: sticky; top: 0; z-index: 5; }
/* страховка «таблица не распирает страницу» (ui-rules-guard): пока замер не перевернул
   широкую таблицу в прокрутку внутри, её край обрезается по границе блока, а не толкает
   страницу вбок. clip (не hidden) не создаёт скролл-контейнер — прибитые шапки и
   закреплённые колонки остаются привязаны к странице */
.app-table-flow { overflow-x: clip; }
.app-table-flow :deep(.p-datatable > .p-datatable-table-container) { overflow: visible !important; }
.app-table-flow :deep(.p-datatable-thead) {
  position: sticky; top: var(--filters-h, 0px); z-index: 2; }
.app-table-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.app-table-count { margin-left: auto; white-space: nowrap; }
.app-table-empty { padding: 18px 4px; text-align: left; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
/* компактная плотность: минимум ширины колонки задаёт содержимое — отступы ячейки
   плотнее, чтобы все колонки (и «Действия») влезли в панель на 1440. Селектор с двумя
   классами корня: перебивает правило PrimeVue для size="small" */
.app-table.app-table-compact :deep(.p-datatable-thead > tr > th),
.app-table.app-table-compact :deep(.p-datatable-tbody > tr > td) {
  padding-left: .3rem; padding-right: .3rem; }
/* поля фильтров — общий вид для всех таблиц (классы f-field / f-search / value-chip):
   селекты одной ширины, поиск — рамка с лупой, значение из ссылки — плашка со снятием.
   Ширины фиксированные у всех таблиц (приёмка 16.12: «дизайн гуляет от фильтра к
   фильтру»): селект 180px, поиск 280px (min 210px — тесный ряд переносится, а не режет
   поле); поиск не растягивается. Полю, которому оправданно нужно больше, —
   модификатор .wide (320px), инлайн-ширины не делать */
.app-table-filters :deep(.f-field) { width: 180px; }
.app-table-filters :deep(.f-field.wide),
.app-table-filters :deep(.f-search.wide) { width: 320px; }
.app-table-filters :deep(.f-search) { width: 280px; min-width: 210px; display: flex;
  align-items: center; gap: 6px; border: 1px solid var(--t-border); border-radius: 8px;
  padding: 4px 8px; background: var(--t-surface); }
.app-table-filters :deep(.w100) { width: 100%; }
.app-table-filters :deep(.value-chip) { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
  background: var(--t-primary-tint); border-radius: 999px; padding: 3px 10px; font-size: .85rem; }
.app-table-filters :deep(.value-chip .pi-times) { cursor: pointer; font-size: .75rem; }
@media (max-width: 800px) {
  /* узкий экран (openspec: adaptive-layout): широкая таблица прокручивается внутри
     своего блока — страница не распирается. «Текущая» таблица (app-table-flow) получает
     собственную прокрутку в обе стороны, и заголовки колонок прибиты внутри неё
     (ui-design-system «Шапка таблицы — плавающая»: в таблице с собственной прокруткой
     заголовки прибиты внутри неё) — top: 0, потому что блок фильтров остался вне
     контейнера прокрутки. Высота — экран минус шапка приложения и блок фильтров.
     Таблицы с scrollable прокручиваются сами, правило им не мешает */
  .app-table :deep(.p-datatable) { overflow-x: auto; }
  .app-table-flow :deep(.p-datatable) { overflow: auto; max-height: calc(100dvh - 220px); }
  .app-table-flow :deep(.p-datatable-thead) { top: 0; }
  /* закреплённая колонка (обычно «Действия») остаётся закреплённой и на узком экране
     (заказчик 20.12; ui-design-system «Таблицы не распирают страницу») и уплотняется до
     значков: отступы — как у компактной плотности, меньше ширины съедает из телефона */
  .app-table :deep(.p-datatable-tbody > tr > td.p-datatable-frozen-column),
  .app-table :deep(.p-datatable-thead > tr > th.p-datatable-frozen-column) { padding-left: .3rem; padding-right: .3rem; }
  /* поля фильтров переносятся и занимают доступную ширину, за край не выходят */
  .app-table-filters :deep(.f-field) { width: min(100%, 180px); min-width: 0; }
  .app-table-filters :deep(.f-field.wide),
  .app-table-filters :deep(.f-search.wide) { width: min(100%, 320px); }
  .app-table-filters :deep(.f-search) { width: min(100%, 280px); min-width: 0; }
}
</style>
