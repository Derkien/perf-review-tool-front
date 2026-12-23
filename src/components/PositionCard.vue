<template>
  <!-- Карточка должности (/admin/positions/:id, change position-dictionaries, приказ
       21.12): название и счётчики опоры (сотрудники, ставки), СТАВКИ ДОЛЖНОСТИ —
       наша вилка (должность × грейд × специальность) с маппингом на АМТ и рыночная
       вилка рядом («мы vs рынок» по средней). У пары должность × грейд может быть
       несколько ставок — вилку сотрудника даёт первая по порядку (специальность,
       уровень АМТ, порядок считает сервер) — она помечена тегом. Переименование и
       удаление — в шапке -->
  <div class="position-card" data-testid="position-card">
    <p v-if="loading" class="muted small">Должность загружается…</p>
    <Message v-else-if="failed" severity="error" :closable="false" data-testid="position-card-error">
      Должность #{{ positionId }} не загрузилась.
    </Message>
    <Message v-else-if="!position" severity="info" :closable="false" data-testid="position-not-found">
      Должность #{{ positionId }} не найдена — возможно, она удалена.
    </Message>
    <template v-else>
      <h2 style="margin:0" data-testid="position-card-title">{{ position.name }}</h2>
      <p class="muted small" data-testid="position-card-meta">
        <!-- число-сводка — ссылка на отфильтрованный список (Т5): «Сотрудники» с фильтром
             должности в адресе — селект «Должность» там предвыбран, снимается крестиком -->
        Сотрудников: <RouterLink :to="`/staff?position=${position.id}`" class="ulink"
                                 data-testid="position-card-employees">{{ position.employees }}</RouterLink>
        · Ставок: {{ position.rates }}
      </p>
      <div v-if="auth.can('ROLE_C_IMPORT')" class="card-actions">
        <Button icon="pi pi-pencil" label="Переименовать" text size="small" severity="secondary"
                aria-label="Переименовать" v-tooltip.top="'Переименовать'"
                data-testid="position-card-rename" @click="rename" />
        <Button icon="pi pi-trash" label="Удалить" text size="small" severity="danger"
                aria-label="Удалить" v-tooltip.top="'Удалить'"
                data-testid="position-card-remove" @click="remove" />
      </div>

      <section class="journal bands">
        <div class="journal-head">
          <div>
            <h3 class="journal-title">Ставки должности</h3>
            <p v-if="canSalary" class="muted small journal-note">
              <i class="pi pi-info-circle" style="font-size:.9em; margin-right:4px" />
              Наша вилка по должности × грейду × специальности с маппингом на АМТ;
              рыночная вилка АМТ — рекомендация рынка. У пары должность × грейд может
              быть несколько ставок — вилку сотрудника даёт первая по порядку, она
              помечена «Вилка сотрудника».
            </p>
            <!-- вилки — зарплатные данные: без права честно называем, а не показываем пустую таблицу -->
            <p v-else class="muted small journal-note" data-testid="position-bands-no-rights">
              Ставки — зарплатные данные: видны только с правом на зарплатные данные.
            </p>
          </div>
          <Button v-if="canSalary && auth.can('ROLE_C_IMPORT')" icon="pi pi-plus" label="Добавить ставку"
                  size="small" aria-label="Добавить ставку" v-tooltip.top="'Добавить ставку'"
                  data-testid="band-add" @click="openCreate" />
        </div>
        <AppTable v-if="canSalary" attention-exempt="справочник: вилки АМТ должности — правят и добавляют, у строки нет «закрыто»"
                  :value="bandRows" size="small" row-key="id" :loading="bandsLoading" :rows="50"
                  table-testid="position-bands" empty-text="Ставок у должности нет — добавьте первую">
          <!-- фильтры — в блоке фильтров своей таблицы (Т2, Т3): перечислимое — выбор
               значений, show-clear = все; текст — поиск; дата — плашка по смыслу -->
          <template #filters>
            <span class="f-search">
              <i class="pi pi-search" />
              <InputText v-model="fText" placeholder="Поиск: специальность, АМТ" size="small"
                         class="w100" data-testid="filter-band-q" />
            </span>
            <Select v-model="fGrade" :options="gradeOptions" placeholder="Грейд" size="small"
                    show-clear class="f-field" data-testid="filter-band-grade" />
            <Select v-model="fKind" :options="SPEC_KINDS" option-label="label" option-value="value"
                    placeholder="Вид" size="small" show-clear class="f-field" data-testid="filter-band-kind" />
            <Select v-model="fAmt" :options="bandAmtOptions" placeholder="Код АМТ" size="small"
                    show-clear class="f-field" data-testid="filter-band-amt" />
            <Select v-model="fVs" :options="VS_OPTIONS" placeholder="Мы vs рынок" size="small"
                    show-clear class="f-field" data-testid="filter-band-vs" />
          </template>
          <!-- «Действует с»: действует уже или вступит позже — плашка с числом (Т9); список
               ставок в памяти, число считается под остальными фильтрами -->
          <template #quick>
            <FilterChips :model-value="fWhen ? [fWhen] : []" :multiple="false"
                         testid="band-chip-effective" aria-label="Действует с"
                         :options="effectiveOptions" @update:model-value="setWhen" />
          </template>
          <Column field="grade" header="Грейд" sortable style="min-width: 130px" />
          <!-- специальность — составная колонка (вид · специализация · технология):
               сортировка по строке специальности, поиск в блоке фильтров -->
          <Column field="spec" header="Специальность" sortable style="min-width: 210px">
            <template #body="{ data: b }">
              <Tag :value="SPEC_KIND_LABEL[b.spec_kind as SpecKind] || b.spec_kind"
                   :severity="SPEC_KIND_SEVERITY[b.spec_kind as SpecKind] || 'secondary'" />
              <span class="spec-rest">{{ b.spec_track || '—' }}<template v-if="b.spec_tech"> · {{ b.spec_tech }}</template></span>
            </template>
          </Column>
          <Column field="amt_code" header="АМТ" sortable style="min-width: 220px">
            <template #body="{ data: b }">
              <!-- маппинг — тройка целиком; пустой — честное состояние «нет маппинга» (спека) -->
              <template v-if="b.amt_code">
                <!-- перекрёстная ссылка (Н5): код АМТ ведёт в карточку должности АМТ -->
                <RouterLink v-if="amtCodeId(b.amt_code)" :to="`/admin/amt/${amtCodeId(b.amt_code)}`"
                            class="ulink" :data-testid="`band-amt-code-${b.id}`">{{ b.amt_code }}</RouterLink>
                <span v-else>{{ b.amt_code }}</span>
                <span v-if="b.amt_grade" class="muted"> · {{ b.amt_grade }}</span>
                <span v-if="b.qualification" class="muted"> · {{ b.qualification }}</span>
              </template>
              <Tag v-else value="нет маппинга" severity="secondary"
                   :data-testid="`band-no-mapping-${b.id}`" />
            </template>
          </Column>
          <!-- наша вилка — составная колонка (MIN–AVG–MAX + премия): без сортировки -->
          <Column header="Наша вилка" style="min-width: 170px">
            <template #body="{ data: b }">
              <span class="range" :data-testid="`band-range-${b.id}`">
                {{ fmt(b.min_rub) }} – {{ fmt(b.max_rub) }}
              </span>
              <span class="muted small avg" :data-testid="`band-avg-${b.id}`">
                среднее {{ fmt(b.avg_rub) }}<template v-if="b.bonus_pct != null"> · премия {{ b.bonus_pct }}%</template>
              </span>
            </template>
          </Column>
          <!-- рыночная вилка АМТ по маппингу: null — «—» (маппинга нет или вилка не загружена) -->
          <Column header="Рынок АМТ" style="min-width: 150px">
            <template #body="{ data: b }">
              <span v-if="marketView(b)" class="range" :data-testid="`band-market-${b.id}`">
                {{ fmt(marketView(b)!.min_rub) }} – {{ fmt(marketView(b)!.max_rub) }}
              </span>
              <span v-else class="muted" :data-testid="`band-market-none-${b.id}`">—</span>
            </template>
          </Column>
          <!-- «мы vs рынок» — по средней нашей против рыночной (считает сервер) -->
          <Column field="vs_market" header="Мы vs рынок" sortable style="width: 130px">
            <template #body="{ data: b }">
              <Tag v-if="b.vs_market" :value="VS_LABEL[b.vs_market] || b.vs_market"
                   :severity="VS_SEVERITY[b.vs_market] || 'secondary'"
                   :data-testid="`band-vs-${b.id}`" />
              <span v-else class="muted">—</span>
            </template>
          </Column>
          <Column field="effective_from" header="Действует с" sortable style="width: 105px">
            <template #body="{ data: b }">{{ dmy(b.effective_from) }}</template>
          </Column>
          <Column header="Вилка сотрудника" style="width: 140px">
            <template #body="{ data: b }">
              <Tag v-if="b.in_use" value="Вилка сотрудника" severity="success"
                   v-tooltip.top="'Эту вилку получают сотрудники должности этого грейда'"
                   :data-testid="`band-in-use-${b.id}`" />
              <span v-else class="muted">—</span>
            </template>
          </Column>
          <Column v-if="auth.can('ROLE_C_IMPORT')" header="Действия" frozen align-frozen="right" style="width: 96px">
            <template #body="{ data: b }">
              <Button icon="pi pi-pencil" text rounded size="small" severity="secondary"
                      aria-label="Изменить" v-tooltip.top="'Изменить ставку'"
                      :data-testid="`band-edit-${b.id}`" @click="openEdit(b)" />
              <Button icon="pi pi-trash" text rounded size="small" severity="danger"
                      aria-label="Удалить" v-tooltip.top="'Удалить ставку'"
                      :data-testid="`band-remove-${b.id}`" @click="removeBand(b)" />
            </template>
          </Column>
        </AppTable>
      </section>

      <BandDialog v-model:visible="bandDialogVisible" :position-id="position.id"
                  :position-name="position.name" :band="editedBand" @saved="loadBands" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import AppTable from './AppTable.vue'
import BandDialog from './BandDialog.vue'
import FilterChips from './FilterChips.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import {
  amtApi, positionsApi, type AmtCodeOut, type CompanyBandOut, type PositionOut,
} from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'
import { usePageLabel } from '../composables/usePageLabel'
import { useAuth } from '../stores/auth'
import { useToast } from 'primevue/usetoast'
import { SPEC_KINDS, type SpecKind } from '../domain/positionSpec'

/** вид ставки словами (design: приставка специальности из файла) */
const SPEC_KIND_LABEL: Record<SpecKind, string> = {
  specialist: 'специалист', flead: 'функц. руководитель', lead: 'руководитель направления',
}
const SPEC_KIND_SEVERITY: Record<string, string> = {
  specialist: 'secondary', flead: 'info', lead: 'warn',
}
/** «мы vs рынок» — по средней нашей против рыночной (считает сервер) */
const VS_LABEL: Record<string, string> = {
  equal: 'в рынке', above: 'выше рынка', below: 'ниже рынка',
}
const VS_SEVERITY: Record<string, string> = {
  equal: 'success', above: 'warn', below: 'info',
}
const VS_OPTIONS = Object.entries(VS_LABEL).map(([value, label]) => ({ value, label }))

/** рыночная вилка в market нашей ставки (router._company_band_out) */
type MarketView = { min_rub: number; avg_rub: number; max_rub: number }
function marketView(b: CompanyBandOut): MarketView | null {
  return (b.market as MarketView | null) ?? null
}

const props = defineProps<{ positionId: number }>()

const router = useRouter()
const auth = useAuth()
const { ask } = useAppConfirm()
const toast = useToast()
const pageLabel = usePageLabel()

const position = ref<PositionOut | null>(null)
const loading = ref(false)
const failed = ref(false)
const bands = ref<CompanyBandOut[]>([])
const bandsLoading = ref(false)
/** справочник должностей АМТ: id по коду ставки — для перекрёстной ссылки */
const amtCodes = ref<AmtCodeOut[]>([])
/** вилки — зарплатные данные (права эндпоинта /staff/company-bands): право раньше списка */
const canSalary = computed(() =>
  auth.canAny('ROLE_V_AMT_BANDS', 'ROLE_V_SALARY_ANY', 'ROLE_V_SALARY_SUBORDINATE'))
/** коды АМТ читаются за кадровое чтение — без него сразу текст без запроса */
const canStaffRead = computed(() => auth.can('ROLE_R_STAFF'))

/** фильтры ставок — в блоке фильтров своей таблицы (Т2, Т3): перечислимое — выбор,
 *  текст — поиск, дата — плашка «действует / будущая» */
const fGrade = ref<string | null>(null)
const fKind = ref<SpecKind | null>(null)
const fAmt = ref<string | null>(null)
const fVs = ref<string | null>(null)
const fText = ref('')
const fWhen = ref<'now' | 'future' | null>(null)
const gradeOptions = computed(() =>
  [...new Set(bands.value.map((b) => b.grade))].sort((a, b) => a.localeCompare(b)))
const bandAmtOptions = computed(() =>
  [...new Set(bands.value.map((b) => b.amt_code).filter(Boolean))].sort((a, b) => a.localeCompare(b)))
function matchesRest(b: CompanyBandOut): boolean {
  const needle = fText.value.trim().toLowerCase()
  return (!fGrade.value || b.grade === fGrade.value)
    && (!fKind.value || b.spec_kind === fKind.value)
    && (!fAmt.value || b.amt_code === fAmt.value)
    && (!fVs.value || b.vs_market === fVs.value)
    && (!needle || [b.spec, b.amt_code, b.qualification].some((v) => (v || '').toLowerCase().includes(needle)))
}
/** сегодня строкой 'YYYY-MM-DD' — как effective_from из API (день, без часовых поясов) */
const TODAY = new Date().toLocaleDateString('sv-SE')
/** ставка без даты вступает сразу; будущая — та, у которой дата позже сегодня */
const isFuture = (b: CompanyBandOut) => !!b.effective_from && b.effective_from > TODAY
const effectiveOptions = computed(() => {
  const rest = bands.value.filter(matchesRest)
  const future = rest.filter(isFuture).length
  return [
    { value: 'now', label: 'Действуют', count: rest.length - future },
    { value: 'future', label: 'Будущие', count: future },
  ]
})
function setWhen(v: string[]) { fWhen.value = v.length ? (v[0] as 'now' | 'future') : null }
const bandRows = computed(() => bands.value.filter((b) => matchesRest(b)
  && (!fWhen.value || (fWhen.value === 'future') === isFuture(b))))

const bandDialogVisible = ref(false)
const editedBand = ref<CompanyBandOut | null>(null)

/** id должности АМТ по коду; кода нет в справочнике или чтение недоступно — ссылки нет */
function amtCodeId(code: string): number | null {
  return amtCodes.value.find((c) => c.code === code)?.id ?? null
}

function fmt(v: number): string {
  return Math.round(v).toLocaleString('ru-RU')
}

/** 'YYYY-MM-DD' → 'дд.мм.гггг' (дата из API — строка дня, без часовых поясов) */
function dmy(iso: string): string {
  return iso ? iso.split('-').reverse().join('.') : '—'
}

async function load() {
  loading.value = true
  failed.value = false
  try {
    const [all, codes] = await Promise.all([
      positionsApi.list(),
      // коды АМТ — только для ссылок; нет права чтения — запроса нет, код остаётся текстом
      canStaffRead.value ? amtApi.codes() : Promise.resolve([] as AmtCodeOut[]),
    ])
    position.value = all.find((p) => p.id === props.positionId) ?? null
    amtCodes.value = codes
    if (position.value) {
      pageLabel.set(position.value.name)
      await loadBands()
    }
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}

/** наши ставки — по должности (id): их держит справочник должностей; нет зарплатного
 *  права — запроса нет (иначе каждый вход в карточку давал бы 403-тост). catch —
 *  сбой сервера при имеющемся праве, не про допуск: текст уже в глобальном канале */
async function loadBands() {
  if (!position.value || !canSalary.value) return
  bandsLoading.value = true
  try {
    bands.value = await positionsApi.companyBands(position.value.id)
  } catch {
    bands.value = []
  } finally {
    bandsLoading.value = false
  }
}

async function rename() {
  const p = position.value
  if (!p) return
  const name = await ask({
    header: 'Переименовать должность?',
    inputLabel: 'Название должности',
    inputValue: p.name,
    okLabel: 'Переименовать',
  })
  if (name === null) return
  const value = name.trim()
  if (!value || value === p.name) return
  try {
    await positionsApi.rename(p.id, value)
    toast.add({ severity: 'success', life: 4000, summary: 'Должность переименована', detail: value })
    await load()
  } catch { /* ошибка показана глобальным каналом */ }
}

async function remove() {
  const p = position.value
  if (!p) return
  const ok = await ask({
    header: 'Удалить должность?',
    message: `Должность «${p.name}»: на неё ссылаются ${p.employees} сотрудников `
      + `и ${p.rates} ставок. Пока есть ссылки, сервер удаление отклонит.`,
    okLabel: 'Удалить',
    danger: true,
  })
  if (ok === null) return
  try {
    await positionsApi.remove(p.id)
    toast.add({ severity: 'success', life: 4000, summary: 'Должность удалена', detail: p.name })
    void router.push('/admin/positions')
  } catch { /* ошибка показана глобальным каналом */ }
}

function openCreate() {
  editedBand.value = null
  bandDialogVisible.value = true
}

function openEdit(b: CompanyBandOut) {
  editedBand.value = b
  bandDialogVisible.value = true
}

async function removeBand(b: CompanyBandOut) {
  const ok = await ask({
    header: 'Удалить ставку?',
    // объект подтверждения — «Что»: должность · грейд · специальность
    message: `Что: ${b.position} · ${b.grade} · ${b.spec || 'специалист'}. `
      + 'Наша вилка, премия и маппинг на АМТ будут удалены. Действие необратимо.',
    okLabel: 'Удалить',
    danger: true,
  })
  if (ok === null) return
  try {
    await positionsApi.removeCompanyBand(b.id)
    toast.add({ severity: 'success', life: 4000, summary: 'Ставка удалена', detail: b.grade })
    await loadBands()
  } catch { /* ошибка показана глобальным каналом */ }
}

onMounted(load)
</script>

<style scoped>
.position-card { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.position-card h2 { font-size: 1.3rem; }
.card-actions { display: flex; gap: 6px; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: none; }
.bands { width: 100%; }
.bands .journal-head { align-items: flex-end; }
.range { font-variant-numeric: tabular-nums; white-space: nowrap; display: block; }
.avg { white-space: nowrap; }
.spec-rest { margin-left: 6px; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>
