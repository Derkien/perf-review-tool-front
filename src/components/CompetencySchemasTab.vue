<template>
  <!-- Реестр матриц компетенций (заказчик 16.12): строка = матрица (роль × тип) с
       базовой информацией; разбор версии — в карточке по действию «Открыть»
       (/admin/schemas/:id). Панель «путь настройки» и импорт схемы — над таблицей -->
  <div data-testid="competency-schemas">
    <div class="schemas-toolbar">
      <div>
        <p class="muted small" style="margin:0">
          Схема роли — конфигурация с версиями: черновик → активная → архивная.
          Загрузка файла создаёт черновики; активация — в карточке матрицы.
        </p>
      </div>
      <!-- два действия: взять пустой шаблон → заполнить → загрузить; выбор файла
           сразу открывает предпросмотр загрузки (design реш. D13) -->
      <div class="toolbar-actions">
        <SchemaUpload @applied="load" />
      </div>
    </div>

    <!-- путь настройки системы: типы → схемы ролей → ответственные → запуск. У шага —
         состояние числом и действие, которое его закрывает; незакрытый шаг ведёт
         прямо к месту работы (change competency-setup-path) -->
    <ol v-if="setupLoaded && !setupFailed" class="setup-path" data-testid="setup-path">
      <li class="step" :class="{ done: registryTypes.length > 0 }" data-testid="setup-step-types">
        <span class="step-name">1. Типы компетенций</span>
        <span class="step-state" data-testid="setup-types-count">типов: {{ registryTypes.length }}</span>
        <!-- типы — отдельный раздел (заказчик 16.12) -->
        <router-link to="/admin/types" class="ulink" data-testid="setup-types-edit">Изменить</router-link>
      </li>
      <li class="step" :class="{ done: !coverageFailed && !rolesWithoutSchema }" data-testid="setup-step-schemas">
        <span class="step-name">2. Схемы ролей</span>
        <span v-if="coverageFailed" class="step-state bad" data-testid="setup-schemas-failed">
          покрытие не загрузилось — обновите страницу</span>
        <span v-else class="step-state" data-testid="setup-schemas-count">ролей без схемы: {{ rolesWithoutSchema }}</span>
        <router-link v-if="coverageFailed || rolesWithoutSchema" :to="{ path: '/admin/schemas-coverage', query: { missing: '1' } }"
                     class="ulink" data-testid="setup-schemas-coverage">Покрытие схем</router-link>
      </li>
      <li class="step" :class="{ done: !withoutCapable.length }" data-testid="setup-step-assessors">
        <span class="step-name">3. Ответственные</span>
        <span class="step-state" data-testid="setup-assessors-count">
          версий без ответственных: {{ withoutCapable.length }}</span>
        <!-- «К строкам» — фильтр реестра «без способного ответственного» (плашка в
             блоке фильтров таблицы; снятие — повторным кликом по плашке) -->
        <button v-if="withoutCapable.length" type="button" class="ulink"
                data-testid="setup-assessors-rows" @click="quick = ['no-capable']">К строкам</button>
      </li>
      <li class="step" :class="{ done: setupReady }" data-testid="setup-step-ready">
        <span class="step-name">4. Готово</span>
        <span class="step-state" data-testid="setup-ready-state">
          {{ setupReady ? 'можно запускать' : `не закрыто шагов: ${openSteps}` }}</span>
        <!-- запуск возможен и при незакрытых шагах: мастер пропустит кого нельзя, с причиной -->
        <router-link to="/admin/reassessment" class="ulink" data-testid="setup-to-launches">Перейти к запускам</router-link>
      </li>
    </ol>
    <!-- пока данные едут, шаги не показываются: нули и «можно запускать» до загрузки — ложь -->
    <p v-else-if="setupFailed" class="muted small" data-testid="setup-failed">
      Путь настройки не построен: схемы не загрузились — обновите страницу.
    </p>
    <p v-else class="muted small" data-testid="setup-loading">Путь настройки: загружается…</p>

    <!-- реестр матриц: роль — строкой, разбор — в карточке. Строка кнопкой не
         является (tables-unified-format 5.3): действия — колонкой «Действия».
         Реестр с признаками внимания (Т12/D6): «требует внимания» первыми —
         порядок сервера, клиент строк не переставляет и ничего не прячет -->
    <AppTable :value="shownMatrices" row-key="key" size="small" :rows="100"
              table-testid="schemas-table" attention="flags"
              scrollable :loading="!overview && !setupFailed"
              :row-class="(m: MatrixRowView) => (m.attention ? 'row-attention' : null)"
              empty-text="Матриц нет — загрузите схему">
      <template #filters>
        <Select v-model="fType" :options="typeOptions" placeholder="Тип" size="small"
                show-clear class="f-field" data-testid="filter-matrix-type" />
        <Select v-model="fActive" :options="ACTIVE_OPTIONS" option-label="label" option-value="value"
                placeholder="Активная версия" size="small" show-clear class="f-field"
                data-testid="filter-matrix-active" />
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="fQ" placeholder="Поиск по роли" size="small" class="w100"
                     data-testid="filter-matrix-q" />
        </span>
      </template>
      <!-- быстрые фильтры: «без способного ответственного» — тот же срез, что шаг 3
           пути настройки («К строкам»); «реестр требует внимания» — сюда ведёт значок
           админки и уведомление «требует замены» (?attention=1, подсветка строк);
           число — под остальными фильтрами -->
      <template #quick>
        <FilterChips v-model="quick" :multiple="false" testid="fchip" aria-label="Быстрые фильтры матриц"
                     :options="[{ value: 'no-capable', label: 'без способного ответственного',
                                  count: noCapableUnderFilters },
                                { value: 'attention', label: 'реестр требует внимания',
                                  count: attentionUnderFilters }]" />
      </template>
      <Column field="specialty" header="Роль" sortable>
        <template #body="{ data: m }"><b>{{ m.specialty }}</b></template>
      </Column>
      <Column field="type_code" header="Тип" sortable>
        <template #body="{ data: m }">
          <Tag :value="m.type_code" :severity="typeSeverity(m.type_code)" />
        </template>
      </Column>
      <!-- активная версия — базовая информация пары: номер, пунктов, дата активации
           («активна с ДД.ММ.ГГГГ»); даты активации нет — честная дата создания версии -->
      <Column header="Активная версия" sortable sort-field="active_version">
        <template #body="{ data: m }">
          <template v-if="m.active">
            <span data-testid="matrix-active">v{{ m.active.version }} · пунктов {{ m.active.items_count }}</span>
            <div class="muted small">{{ versionDate(m.active) }}</div>
          </template>
          <span v-else class="muted small" data-testid="matrix-active">нет активной</span>
        </template>
      </Column>
      <!-- действующий — первый способный (ему идут задания новых сессий); остальные
           числом; способного нет — «под угрозой» -->
      <Column header="Действующий ответственный">
        <template #body="{ data: m }">
          <template v-if="m.actingName">
            <span class="wf-nowrap" data-testid="matrix-responsible">{{ m.actingName }}</span>
            <span v-if="m.othersCount" class="muted small resp-more">ещё {{ m.othersCount }}</span>
            <Tag v-if="m.atRisk" value="под угрозой" severity="danger" data-testid="matrix-at-risk"
                 v-tooltip.top="{ value: 'Способного ответственного нет\n\nНазначенные не вправе оценивать этот тип', class: 'tip-wide' }" />
          </template>
          <!-- в одной из версий матрицы реестр требует внимания: типу некому
               оценивать — «Открыть» ведёт в карточку этой версии (change
               competency-assessor-reconfirmation, design реш. 5) -->
          <Tag v-if="m.attention" value="реестр требует внимания" severity="danger" class="wf-nowrap"
               data-testid="matrix-attention" />
          <span v-else-if="m.active" class="muted small" data-testid="matrix-responsible">не назначены</span>
          <span v-else class="muted small" data-testid="matrix-responsible">—</span>
        </template>
      </Column>
      <Column header="Черновик" sortable sort-field="has_draft">
        <template #body="{ data: m }">
          <Tag v-if="m.draft" :value="`черновик v${m.draft.version}`" severity="warn" data-testid="draft-badge" />
          <span v-else class="muted small">—</span>
        </template>
      </Column>
      <Column header="Действия" style="width: 120px" frozen align-frozen="right">
        <template #body="{ data: m }">
          <!-- «Скачать текущую схему» — в строке реестра, рядом с загрузкой (заказчик 23.12:
               «Не увидел, где есть кнопка скачать текущую схему»): значок был только в карточке
               матрицы, в строке версии, и подсказка звалась иначе -->
          <Button v-if="m.active" icon="pi pi-file-export" text rounded size="small" severity="success"
                  aria-label="Скачать текущую схему"
                  v-tooltip.top="{ value: 'Скачать текущую схему — активную версию в формате импорта\n\nПравь и загружай обратно', class: 'tip-wide' }"
                  :data-testid="`matrix-export-${m.type_code}-${m.specialty}`"
                  @click="downloadSchema(m)" />
          <Button icon="pi pi-eye" text rounded size="small" aria-label="Открыть"
                  v-tooltip.top="'Карточка матрицы: версии, пункты, ответственные'"
                  :data-testid="`matrix-open-${m.type_code}-${m.specialty}`"
                  @click="openCard(m)" />
        </template>
      </Column>
    </AppTable>
  </div>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import SchemaUpload from './SchemaUpload.vue'
import FilterChips from './FilterChips.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { competenciesApi, competencyTypesApi, trackAction, type SchemasCoverageRow,
         type SchemasOverview, type SchemaVersion } from '../api/endpoints'
import { saveBlob, schemaExportFilename } from '../domain/importBatch'

const router = useRouter()
const route = useRoute()

const overview = ref<SchemasOverview | null>(null)
const registryTypes = ref<Awaited<ReturnType<typeof competencyTypesApi.all>>>([])

/** «Скачать текущую схему» строкой реестра: активная версия в формате импорта — правь и
 *  загружай обратно; то же действие, что значок в строке версии карточки матрицы (имя файла одно) */
async function downloadSchema(m: MatrixRowView) {
  if (!m.active) return
  try {
    const blob = await competenciesApi.schemaExport(m.active.id)
    saveBlob(blob, schemaExportFilename(m.type_code, m.specialty, m.active.version))
    trackAction('admin.competency-schemas', { action: 'export-schema', matrix_id: m.active.id })
  } catch { /* raise уже показал ошибку — вторым каналом не дублируем */ }
}

function typeSeverity(code: string): 'warn' | 'info' | 'secondary' {
  return code === 'hard' ? 'warn' : code === 'soft' ? 'info' : 'secondary'
}
const firstCapable = (v: SchemaVersion) => v.assessors?.find((a) => a.capable)

/** дата под активной версией: «активна с ДД.ММ.ГГГГ» (приёмка 16.12); активация не
 *  проставлена — прежняя «создана …» (дата и время создания версии) */
function versionDate(v: SchemaVersion): string {
  if (v.activated_at) return `активна с ${new Date(v.activated_at).toLocaleDateString('ru-RU')}`
  return v.created_at ? `создана ${new Date(v.created_at).toLocaleString('ru')}` : '—'
}

// --- реестр: строка = матрица (роль × тип) с базовой информацией ---

type MatrixRowView = {
  key: string; specialty: string; type_code: string
  versions: SchemaVersion[]; has_draft: boolean; draft: SchemaVersion | undefined
  active: SchemaVersion | undefined; active_version: number
  actingName: string; othersCount: number; atRisk: boolean
  /** без способного ответственного — активная версия, у назначенных права нет */
  noCapable: boolean
  /** в одной из версий пары реестр требует внимания (типу некому оценивать) */
  attention: boolean
  /** id для открытия карточки: версии, требующей внимания, иначе активной, иначе
   *  старшей (пар без активных карточка тоже касается — черновик/архив) */
  openId: number
}

const matrices = computed<MatrixRowView[]>(() => (overview.value?.groups || []).map((g) => {
  const active = g.versions.find((v) => v.status === 'active')
  const draft = g.versions.find((v) => v.status === 'draft')
  const acting = active ? firstCapable(active) : undefined
  const noCapable = Boolean(active && !active.assessors?.some((a) => a.capable))
  // «под угрозой» — действующий (первый в порядке назначения) не способен, но есть
  // назначенные: на открытых сессиях он может числиться действующим
  const atRisk = Boolean(active && !acting && active.assessors?.length)
  return {
    key: `${g.type_code}|${g.specialty}`,
    specialty: g.specialty, type_code: g.type_code,
    versions: g.versions, has_draft: g.has_draft, draft,
    active, active_version: active?.version ?? 0,
    actingName: acting ? acting.full_name : atRisk ? active!.assessors![0]!.full_name : '',
    othersCount: Math.max(0, (active?.assessors?.length ?? 0) - 1),
    atRisk, noCapable,
    attention: Boolean(g.attention),
    openId: g.versions.find((v) => v.attention)?.id
      ?? active?.id ?? g.versions[g.versions.length - 1]!.id,
  }
}))

function openCard(m: MatrixRowView) {
  // строка с проблемным реестром ведёт в карточку этой версии с подсветкой и
  // открытым реестром; параметр расходуется карточкой — адрес честный
  void router.push(m.attention
    ? { path: `/admin/schemas/${m.openId}`, query: { attention: '1' } }
    : `/admin/schemas/${m.openId}`)
}

// --- фильтры реестра: тип, активная, поиск по роли + плашка «без способного» ---

const fType = ref<string | null>(null)
const fActive = ref<'yes' | 'no' | null>(null)
const fQ = ref('')
const quick = ref<string[]>([])
const ACTIVE_OPTIONS = [
  { label: 'есть активная', value: 'yes' },
  { label: 'нет активной', value: 'no' },
]
const typeOptions = computed(() =>
  [...new Set(matrices.value.map((m) => m.type_code))].sort())

const underOtherFilters = computed(() => matrices.value.filter((m) => {
  if (fType.value && m.type_code !== fType.value) return false
  if (fActive.value && (fActive.value === 'yes') !== Boolean(m.active)) return false
  const q = fQ.value.trim().toLowerCase()
  return !q || m.specialty.toLowerCase().includes(q)
}))
const shownMatrices = computed(() => underOtherFilters.value.filter((m) =>
  (!quick.value.includes('no-capable') || m.noCapable)
  && (!quick.value.includes('attention') || m.attention)))
/** число плашки — сколько строк отвечает фильтру под остальными фильтрами */
const noCapableUnderFilters = computed(() =>
  underOtherFilters.value.filter((m) => m.noCapable).length)
const attentionUnderFilters = computed(() =>
  underOtherFilters.value.filter((m) => m.attention).length)
// ?attention=1 (значок админки, уведомление «требует замены»): реестр сразу
// показан проблемными строками; снятие плашки убирает параметр — обновление
// страницы не возвращает фильтр, который уже сняли
if (route.query.attention === '1') quick.value = ['attention']
watch(quick, (q) => {
  if (route.query.attention === '1' && !q.includes('attention')) {
    void router.replace({ path: route.path, query: { ...route.query, attention: undefined } })
  }
})

// --- путь настройки системы: состояния шагов считаются из данных страницы ---
/** покрытие схем — роли без схемы (шаг 2); грузится вместе с обзором. Отказ —
 *  явное состояние шага, а не «ноль ролей без схемы» */
const coverage = ref<SchemasCoverageRow[]>([])
const coverageFailed = ref(false)
const rolesWithoutSchema = computed(() => coverage.value.filter((r) => r.status === 'missing').length)
/** активные версии без способного действующего (шаг 3): черновики закрывает чек-лист
 *  активации, устаревшие и архивные не запускаются */
const withoutCapable = computed(() => matrices.value.filter((m) => m.noCapable))
const openSteps = computed(() =>
  Number(coverageFailed.value || rolesWithoutSchema.value > 0)
  + Number(withoutCapable.value.length > 0))
const setupReady = computed(() => openSteps.value === 0)
/** шаги строятся из трёх загрузок: до их конца и при отказе обзора панель не показывается */
const setupLoaded = ref(false)
const setupFailed = ref(false)

onMounted(load)

async function load() {
  try {
    overview.value = await competenciesApi.schemas()
  } catch { /* raise уже показал ошибку — вторым каналом не дублируем */
    setupFailed.value = true
  }
  try {
    registryTypes.value = await competencyTypesApi.all()
  } catch { registryTypes.value = [] }
  try {
    coverage.value = await competenciesApi.schemasCoverage()
  } catch { coverageFailed.value = true }
  setupLoaded.value = true
}
</script>

<style scoped>
.schemas-toolbar { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
.toolbar-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.wf-nowrap { white-space: nowrap; }
.resp-more { margin-left: 6px; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.78rem; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
button.ulink { background: none; border: 0; padding: 0; cursor: pointer; font: inherit; text-align: left; }
/* путь настройки: четыре шага в ряд; закрытый — зелёный, незакрытый — с числом и действием.
   auto-fit: на узком экране шаги переносятся, а не сжимаются в узкую полосу */
.setup-path { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(210px, 100%), 1fr)); gap: 10px; list-style: none; padding: 0; margin: 0 0 12px; }
.setup-path .step { display: flex; flex-direction: column; gap: 4px; border: 1px solid var(--t-warn-band); background: var(--t-warn-tint); border-radius: 10px; padding: 10px 12px; font-size: .85rem; }
.setup-path .step.done { border-color: var(--t-success-band); background: var(--t-success-tint); }
.step-name { font-weight: 600; color: var(--t-text-2); }
.step-state { color: var(--t-text-muted); }
.step-state.bad { color: var(--t-danger-strong); }
</style>
