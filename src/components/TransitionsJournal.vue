<template>
  <!-- Журнал переходов стейт-машин (openspec entity-state-transitions-journal, D8/D19/D20):
       одна таблица в трёх местах — раздел «Журнал переходов» (title — null: заголовок
       несёт страница админки), окно переходов сущности (embedded: без шапки панели,
       колонки «Сущность», фильтра типа и чипа) и раньше на страницах машин.
       Шапка — единый вид журналов (02-TABLES §«Журналы»). Рендерится только с правом
       чтения аудита (ROLE_R_AUDIT) — иначе ни строки -->
  <section class="journal" :data-testid="testid">
    <div v-if="!embedded" class="journal-head">
      <div>
        <h2 v-if="title" class="journal-title">{{ title }}</h2>
        <p class="muted small journal-note">
          Смены статусов всех стейт-машин: время, сущность, переход, кто и причина.
        </p>
      </div>
    </div>
    <!-- в окне одной сущности колонки «Сущность» нет — кто это, сказано строкой над таблицей -->
    <p v-if="embedded && !importBatchId && items[0]" class="muted small journal-note" data-testid="sm-entity-caption">
      {{ items[0].entity_title }} · #{{ items[0].entity_id }}
    </p>
    <AppTable attention-exempt="журнал: журнал переходов сущностей по процедурам — записи читают, по ним не работают"
              :value="items" size="small" row-key="id" :table-testid="`${testid}-table`" :loading="loading"
             lazy :rows="PAGE_SIZE" :paginator="total > PAGE_SIZE"
             :total-records="total" :total="total" :load-all="loadAllRows"
             :first="(page - 1) * PAGE_SIZE"
             @page="onPage($event.page + 1)"
             removable-sort :sort-field="sort.field.value" :sort-order="sort.order.value"
             @sort="sort.onSort" empty-text="Переходов с такими фильтрами нет">
      <template #filters>
        <!-- тип: только на обзоре; на странице типа он задан самой страницей -->
        <Select v-if="!entityType" v-model="fType" :options="typeOptions" option-label="label"
                option-value="value" placeholder="Тип" size="small" show-clear class="f-field"
                data-testid="sm-filter-type" @update:model-value="pickType" />
        <!-- переход: варианты — статусные переходы выбранного/заданного типа; на обзоре
             без типа переход не выбрать — «сначала тип» -->
        <Select v-model="fTransition" :options="transitionOptions" option-label="label"
                option-value="value" :placeholder="typeMachine ? 'Переход' : 'сначала тип'"
                :disabled="!typeMachine" size="small" show-clear class="f-field"
                data-testid="sm-filter-transition" @update:model-value="reload" />
        <Select v-model="fState" :options="stateOptions" option-label="label"
                option-value="value" placeholder="Куда" size="small" show-clear class="f-field"
                data-testid="sm-filter-state" @update:model-value="reload" />
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="fQ" placeholder="Поиск: название или номер" size="small" class="w100"
                     data-testid="sm-filter-q" @input="debounced" />
        </span>
        <!-- сущность из адреса раздела (окно переходов даёт такую ссылку) — чипом
             со снятием; в окне одной сущности чипа нет: сущность — суть окна -->
        <span v-if="entityId && !embedded" class="value-chip" data-testid="sm-entity-chip">
          Сущность #{{ entityId }}
          <i class="pi pi-times" aria-label="Снять фильтр по сущности" role="button"
                 data-testid="sm-entity-chip-clear" @click="clearEntity" />
        </span>
      </template>
      <!-- быстрые фильтры: кто и когда — одной плашкой каждая -->
      <template #quick>
        <FilterChips :model-value="fActor ? [fActor] : []" :multiple="false"
                     testid="sm-chip-actor" aria-label="Кто совершил переход"
                     :options="[
                       { value: 'system', label: 'Системные', count: actorCounts.system },
                       { value: 'user', label: 'Пользователи', count: actorCounts.user }]"
                     @update:model-value="setActor($event.includes('system') ? 'system'
                       : $event.includes('user') ? 'user' : null)" />
        <FilterChips :model-value="fPeriod ? [String(fPeriod)] : []" :multiple="false"
                     testid="sm-chip-period" aria-label="Период переходов"
                     :options="[
                       { value: '7', label: 'За 7 дней', count: periodCounts['7'] },
                       { value: '30', label: 'За 30 дней', count: periodCounts['30'] }]"
                     @update:model-value="setPeriod($event.length ? Number($event[0]) : null)" />
      </template>
      <!-- «Обновить» — в прибитом блоке фильтров (слот #actions): на виду при любой прокрутке -->
      <template #actions>
        <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                aria-label="Обновить" data-testid="sm-journal-refresh" v-tooltip.top="'Обновить'"
                @click="reload" />
      </template>
      <!-- коды строк подписываются из каталога (D10); from пуст — создание, «—».
           «Кто» — второй строкой под временем (как тип под сущностью): на 1280 журнал
           остаётся без горизонтальной прокрутки, «Причина» — в таблице -->
      <Column field="created_at" header="Когда · кто" sortable style="width: 160px">
        <template #body="{ data: r }">
          <span class="wf-nowrap" :data-testid="`${testid}-row-${r.id}`">{{ when(r.created_at) }}</span>
          <div class="muted small">{{ r.actor_name || 'система' }}</div>
        </template>
      </Column>
      <!-- в карточке пакета сущностей много — колонка «Сущность» остаётся; её название —
           ссылкой на окно переходов сущности (каждая запись пакета — переходом к сущности) -->
      <Column v-if="!embedded || importBatchId" field="entity_title" header="Сущность" sortable style="min-width: 240px">
        <template #body="{ data: r }">
          <div class="muted small">{{ typeLabel(r.entity_type) }}</div>
          <button v-if="importBatchId" type="button" class="ulink" :data-testid="`${testid}-entity-${r.id}`"
                  @click="openTransitions({ entityType: r.entity_type, entityId: r.entity_id })">
            {{ r.entity_title }} · #{{ r.entity_id }}
          </button>
          <span v-else>{{ r.entity_title }} · #{{ r.entity_id }}</span>
        </template>
      </Column>
      <Column field="transition" header="Переход" sortable style="width: 140px">
        <template #body="{ data: r }">{{ transitionLabel(r) }}</template>
      </Column>
      <Column header="Из → В" style="width: 160px">
        <template #body="{ data: r }">
          <span class="wf-nowrap">{{ fromLabel(r) }} → {{ stateLabel(r.entity_type, r.to_state) }}</span>
        </template>
      </Column>
      <Column header="Причина" style="min-width: 120px">
        <template #body="{ data: r }">{{ r.reason_text || r.reason_code || '—' }}</template>
      </Column>
    </AppTable>
  </section>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import FilterChips from './FilterChips.vue'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import { computed, onMounted, ref, watch } from 'vue'
import { statesApi, type StateTransitionPage, type StateTransitionRow } from '../api/endpoints'
import { fetchAll } from '../domain/fetchAll'
import { useEntityTransitions } from '../composables/useEntityTransitions'
import { useMachinesCatalog } from '../composables/useMachinesCatalog'
import { useServerSort } from '../composables/useServerSort'

const { open: openTransitions } = useEntityTransitions()

const props = withDefaults(defineProps<{
  /** заголовок панели; null — несёт страница раздела (без второго такого же) */
  title?: string | null
  /** тип, заданный страницей или ссылкой; нет — выбирается фильтром «Тип» */
  entityType?: string
  /** сущность из адреса раздела (?entity_id=N) — журнал сужен до неё */
  entityId?: number | null
  /** окно переходов одной сущности: без шапки панели, колонки «Сущность», фильтра типа и чипа */
  embedded?: boolean
  /** пакет импорта (карточка пакета): переходы, сделанные применением пакета */
  importBatchId?: number | null
  testid?: string
}>(), { title: 'Журнал переходов', entityType: undefined, entityId: null, embedded: false,
  importBatchId: null, testid: 'sm-journal' })

const emit = defineEmits<{ (e: 'clear-entity'): void }>()

// подписи кодов строк и варианты фильтров — общий каталог машин (один запрос на визит)
const { types, ensure } = useMachinesCatalog()

const PAGE_SIZE = 50
const items = ref<StateTransitionRow[]>([])
const total = ref(0)
const facets = ref<StateTransitionPage['facets']>({})
const page = ref(1)
const loading = ref(false)
// журнал по умолчанию — новые переходы первыми (сортировка уходит в запрос)
const sort = useServerSort(reload)
sort.sortBy.value = 'created_at'
sort.sortOrder.value = 'desc'

const fType = ref<string | null>(null)
const fTransition = ref<string | null>(null)
const fState = ref<string | null>(null)
const fActor = ref<'system' | 'user' | null>(null)
const fPeriod = ref<number | null>(null)
const fQ = ref('')

/** тип, заданный страницей или выбранный фильтром: источник вариантов переходов и состояний */
const typeMachine = computed(() =>
  types.value.find((t) => t.type === (props.entityType || fType.value || '')))

const typeOptions = computed(() =>
  Object.entries(facets.value.entity_type || {}).map(([value, count]) =>
    ({ label: `${typeLabel(value)} · ${count}`, value })))
const transitionOptions = computed(() => (typeMachine.value?.transitions || [])
  .filter((t) => t.to !== null)
  .map((t) => ({ label: `${t.label} · ${facets.value.transition?.[t.name] ?? 0}`, value: t.name })))
const stateOptions = computed(() => (typeMachine.value?.places || [])
  .map((p) => ({ label: p.label, value: p.name })))
const actorCounts = computed(() =>
  ({ system: facets.value.actor?.system ?? 0, user: facets.value.actor?.user ?? 0 }))
const periodCounts = computed(() =>
  ({ 7: facets.value.period?.['7'] ?? 0, 30: facets.value.period?.['30'] ?? 0 }))

/** подписи кодов — из каталога; неизвестный код — как есть (строки не рендерятся пустотой) */
function typeLabel(code: string): string {
  return types.value.find((t) => t.type === code)?.title || code
}
function stateLabel(typeCode: string, state: string): string {
  return types.value.find((t) => t.type === typeCode)?.places.find((p) => p.name === state)?.label
    || state
}
function transitionLabel(r: StateTransitionRow): string {
  return types.value.find((t) => t.type === r.entity_type)
    ?.transitions.find((t) => t.name === r.transition)?.label || r.transition
}
function fromLabel(r: StateTransitionRow): string {
  return r.from_state === null ? '—' : stateLabel(r.entity_type, r.from_state)
}

/** «дд.ММ.гггг ЧЧ:мм» — локальное время строки журнала */
function when(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** одна страница журнала текущими фильтрами — та же для таблицы и для выгрузки */
function listPage(page: number) {
  return statesApi.transitions({
    entity_type: props.entityType || fType.value || undefined,
    entity_id: props.entityId || undefined,
    transition: fTransition.value || undefined,
    to_state: fState.value || undefined,
    actor: fActor.value || undefined,
    period_days: fPeriod.value || undefined,
    q: fQ.value.trim() || undefined,
    import_batch_id: props.importBatchId || undefined,
    page, page_size: PAGE_SIZE, ...sort.query(),
  })
}

async function load() {
  loading.value = true
  try {
    const res = await listPage(page.value)
    items.value = res.items
    total.value = res.total
    facets.value = res.facets
  } catch { /* raise уже показал ошибку */ } finally { loading.value = false }
}

/** «Скачать таблицу»: все переходы под фильтрами, страница за страницей */
const loadAllRows = () => fetchAll(listPage, PAGE_SIZE)

function reload() { page.value = 1; void load() }
function onPage(p: number) { page.value = p; void load() }

/** смена типа (или уход со страницы типа) сбрасывает все фильтры: страница типа —
 *  новый контекст, поиск и плашки прежней страницы не переносятся */
function resetScoped() {
  fTransition.value = null
  fState.value = null
  fActor.value = null
  fPeriod.value = null
  fQ.value = ''
}
function pickType() { resetScoped(); reload() }
function setActor(v: 'system' | 'user' | null) { fActor.value = v; reload() }
function setPeriod(v: number | null) { fPeriod.value = v; reload() }

let debounce: ReturnType<typeof setTimeout> | undefined
function debounced() {
  clearTimeout(debounce)
  debounce = setTimeout(reload, 300)
}

// страница сменила сущность — журнал перечитывается под новый скоуп
watch(() => props.entityId, reload)

/** снять чип «Сущность #N»: сущность уходит из адреса раздела, её тип остаётся
 *  выбранным фильтром — снятие возвращает журнал типа, а не всех типов */
function clearEntity() {
  if (props.entityType) fType.value = props.entityType
  emit('clear-entity')
}

// каталог (подписи кодов) и первая страница — вместе; подписи дорисуются с каталогом
onMounted(() => { void ensure(); void load() })
</script>

<style scoped>
.wf-nowrap { white-space: nowrap; }
:deep(.wf-nowrap) { white-space: nowrap; }
button.ulink { background: none; border: 0; padding: 0; cursor: pointer; font: inherit;
  text-align: left; color: var(--t-primary); text-decoration: none; }
button.ulink:hover { text-decoration: underline; }
</style>
