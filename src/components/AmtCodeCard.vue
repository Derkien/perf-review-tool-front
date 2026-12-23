<template>
  <!-- Карточка должности АМТ (/admin/amt/:id, change position-dictionaries, приказ
       21.12): код и направление, краткое и полное описание (правятся диалогом),
       уровни должности — по каждой должности свои (лист «Справочник» файла).
       «Расшифровка для руководителей» удалена по приказу (FYI-история заказчика,
       в системе не нужна). Вторая информация — вкладкой (Т1 «раздел — одна
       таблица»): «Уровни должности» и «Рыночные вилки». Уровни и вилки заносятся
       импортом и правятся вручную (change amt-manual-edit): следующее применение
       файла покажет в обзоре, какие ручные правки заменит значениями файла.
       Перекрёстная ссылка: должности со ставками этого кода — по зарплатному праву,
       сумм вилки в строке нет -->
  <div class="amt-card" data-testid="amt-card">
    <p v-if="loading" class="muted small">Должность загружается…</p>
    <Message v-else-if="failed" severity="error" :closable="false" data-testid="amt-card-error">
      Должность #{{ codeId }} не загрузилась.
    </Message>
    <Message v-else-if="!code" severity="info" :closable="false" data-testid="amt-not-found">
      Должность #{{ codeId }} не найдена — возможно, файл-справочник загружался без неё.
    </Message>
    <template v-else>
      <h2 style="margin:0" data-testid="amt-card-title">{{ code.code }} · {{ code.activity }}</h2>
      <div class="desc">
        <p v-if="code.description_short" class="short" data-testid="amt-card-short">
          {{ code.description_short }}
        </p>
        <p v-if="code.description" class="muted small" data-testid="amt-card-description">
          {{ code.description }}
        </p>
        <p v-if="!code.description_short && !code.description" class="muted small">
          Описания нет — заполните файлом-справочником или правьте здесь.
        </p>
        <Button v-if="auth.can('ROLE_C_IMPORT')" icon="pi pi-pencil" label="Изменить описание"
                text size="small" severity="secondary" aria-label="Изменить описание"
                v-tooltip.top="'Изменить описание'" data-testid="amt-card-edit" @click="editCode" />
      </div>

      <!-- обратная ссылка из карточки должности АМТ: наши ставки читаются только по
           зарплатным правам — блок рендерится по праву; вторая таблица запрещена
           («раздел — одна таблица»), поэтому строкой ссылок -->
      <p v-if="canSalary" class="bands-note" data-testid="amt-card-bands">
        <b>Должности со ставками этого кода:</b>
        <template v-if="bandPositions.length">
          <span v-for="(p, i) in bandPositions" :key="p.name" class="band-position">
            <RouterLink :to="`/admin/positions/${p.id}`" class="ulink"
                        :data-testid="`amt-band-position-${p.id}`">{{ p.name }}</RouterLink>
            <span class="muted small"> — грейды {{ p.grades }}</span><span v-if="i < bandPositions.length - 1">;</span>
          </span>
        </template>
        <span v-else data-testid="amt-card-no-bands">Ставок с этим кодом нет</span>
      </p>

      <!-- вторая информация — вкладкой (Т1): активная вкладка в адресе (?tab=) -->
      <Tabs :value="tab" class="card-tabs" @update:value="goTab">
        <TabList>
          <Tab value="levels" data-testid="amt-tab-levels"><i class="pi pi-list" />&nbsp; Уровни должности</Tab>
          <Tab value="market" data-testid="amt-tab-market"><i class="pi pi-chart-bar" />&nbsp; Рыночные вилки</Tab>
        </TabList>
        <TabPanels>
          <TabPanel value="levels">
            <!-- уровни приносит файл-справочник или добавляют здесь; расшифровок
                 уровней больше нет (приказ 21.12) -->
            <div class="tab-note muted small" data-testid="amt-levels-note">
              Уровни загружаются импортом —
              <RouterLink class="ulink" to="/imports/amt" data-testid="amt-levels-import-link">
                Импорт данных → Справочник должностей АМТ</RouterLink>
              — или правятся здесь: следующий импорт покажет в обзоре, какие ручные
              правки он заменит значениями файла.
            </div>
            <AppTable attention-exempt="справочник: уровни должности АМТ — правят и добавляют, у строки нет «закрыто»"
                      :value="levelRows" size="small" row-key="id" :rows="50"
                      table-testid="amt-levels" empty-text="Уровней у должности нет — добавьте первый">
              <template #filters>
                <span class="f-search">
                  <i class="pi pi-search" />
                  <InputText v-model="levelQ" placeholder="Поиск: уровень, название, описание" size="small"
                             class="w100" data-testid="filter-amt-level-q" />
                </span>
              </template>
              <!-- действие над справочником — рядом со счётчиком; по праву импорта (Ф2) -->
              <template #actions>
                <Button v-if="canEdit" icon="pi pi-plus" text rounded size="small" severity="secondary"
                        aria-label="Добавить уровень" v-tooltip.top="'Добавить уровень вручную'"
                        data-testid="amt-level-add" @click="openCreateLevel" />
              </template>
              <Column field="level_code" header="Уровень" sortable style="width: 110px" />
              <Column field="level_title" header="Название" sortable style="min-width: 220px" />
              <Column field="description" header="Описание" style="min-width: 340px" />
              <Column v-if="canEdit" header="Действия" frozen align-frozen="right" style="width: 96px">
                <template #body="{ data: l }">
                  <Button icon="pi pi-pencil" text rounded size="small" severity="secondary"
                          aria-label="Изменить" v-tooltip.top="'Изменить уровень'"
                          :data-testid="`amt-level-edit-${l.id}`" @click="openEditLevel(l)" />
                  <Button icon="pi pi-trash" text rounded size="small" severity="danger"
                          aria-label="Удалить" v-tooltip.top="'Удалить уровень'"
                          :data-testid="`amt-level-remove-${l.id}`" @click="removeLevel(l)" />
                </template>
              </Column>
            </AppTable>
          </TabPanel>
          <TabPanel value="market">
            <div class="tab-note muted small" data-testid="amt-market-note">
              Вилки загружаются импортом —
              <RouterLink class="ulink" to="/imports/amt-bands" data-testid="amt-market-import-link">
                Импорт данных → Вилки АМТ</RouterLink>
              — или правятся здесь: следующий импорт покажет в обзоре, какие ручные
              правки он заменит значениями файла.
              Настроить нашу вилку и маппинг — в карточках должностей.
            </div>
            <!-- рыночные вилки — зарплатные данные: без права честно называем (право раньше списка) -->
            <p v-if="!canSalary" class="muted small" data-testid="amt-bands-no-rights">
              Рыночные вилки — зарплатные данные: видны только с правом на зарплатные данные.
            </p>
            <AppTable v-else attention-exempt="справочник: рыночные вилки АМТ — зарплатные данные справочника, «закрыто» нет"
                      :value="marketRows" size="small" row-key="id" :loading="marketLoading" :rows="50"
                      table-testid="amt-market-bands"
                      empty-text="Рыночных вилок у кода нет — добавьте первую или загрузите импортом «Вилки АМТ»">
              <template #filters>
                <span class="f-search">
                  <i class="pi pi-search" />
                  <InputText v-model="marketQ" placeholder="Поиск: квалификация" size="small"
                             class="w100" data-testid="filter-amt-market-q" />
                </span>
                <Select v-model="marketGrade" :options="marketGradeOptions" placeholder="Уровень" size="small"
                        show-clear class="f-field" data-testid="filter-amt-market-grade" />
              </template>
              <template #actions>
                <Button v-if="canEdit" icon="pi pi-plus" text rounded size="small" severity="secondary"
                        aria-label="Добавить рыночную вилку" v-tooltip.top="'Добавить рыночную вилку вручную'"
                        data-testid="amt-market-add" @click="openCreateMarket" />
              </template>
              <Column field="amt_grade" header="Уровень" sortable style="width: 110px" />
              <Column field="qualification" header="Квалификация" sortable style="min-width: 200px">
                <template #body="{ data: b }">{{ b.qualification || '—' }}</template>
              </Column>
              <!-- вилка — составная колонка (мин–макс со средним второй строкой) -->
              <Column header="Вилка" style="min-width: 160px">
                <template #body="{ data: b }">
                  <span class="range" :data-testid="`amt-market-range-${b.id}`">
                    {{ fmt(b.min_rub) }} – {{ fmt(b.max_rub) }}
                  </span>
                  <span class="muted small">среднее {{ fmt(b.avg_rub) }}</span>
                </template>
              </Column>
              <Column field="bonus_pct" header="Премия %" sortable style="width: 100px">
                <template #body="{ data: b }">{{ b.bonus_pct == null ? '—' : `${b.bonus_pct}%` }}</template>
              </Column>
              <Column field="effective_from" header="Действует с" sortable style="width: 115px">
                <template #body="{ data: b }">{{ dmy(b.effective_from) }}</template>
              </Column>
              <Column v-if="canEdit" header="Действия" frozen align-frozen="right" style="width: 96px">
                <template #body="{ data: b }">
                  <Button icon="pi pi-pencil" text rounded size="small" severity="secondary"
                          aria-label="Изменить" v-tooltip.top="'Изменить рыночную вилку'"
                          :data-testid="`amt-market-edit-${b.id}`" @click="openEditMarket(b)" />
                  <Button icon="pi pi-trash" text rounded size="small" severity="danger"
                          aria-label="Удалить" v-tooltip.top="'Удалить рыночную вилку'"
                          :data-testid="`amt-market-remove-${b.id}`" @click="removeMarket(b)" />
                </template>
              </Column>
            </AppTable>
          </TabPanel>
        </TabPanels>
      </Tabs>

      <AmtCodeDialog v-model:visible="codeDialogVisible" :code="code" @saved="load" />
      <AmtLevelDialog v-model:visible="levelDialogVisible" :code="code" :level="editedLevel" @saved="load" />
      <MarketBandDialog v-model:visible="marketDialogVisible" :code="code" :band="editedMarket"
                        @saved="loadMarket" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppTable from './AppTable.vue'
import AmtCodeDialog from './AmtCodeDialog.vue'
import AmtLevelDialog from './AmtLevelDialog.vue'
import MarketBandDialog from './MarketBandDialog.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Tab from 'primevue/tab'
import TabList from 'primevue/tablist'
import Tabs from 'primevue/tabs'
import TabPanel from 'primevue/tabpanel'
import TabPanels from 'primevue/tabpanels'
import {
  amtApi, positionsApi, type AmtBandOut, type AmtCodeLevelOut, type AmtCodeOut,
} from '../api/endpoints'
import { useAppConfirm } from '../composables/useAppConfirm'
import { usePageLabel } from '../composables/usePageLabel'
import { useAuth } from '../stores/auth'
import { useToast } from 'primevue/usetoast'

const props = defineProps<{ codeId: number }>()

const route = useRoute()
const router = useRouter()
const auth = useAuth()
const pageLabel = usePageLabel()
const { ask } = useAppConfirm()
const toast = useToast()

const code = ref<AmtCodeOut | null>(null)
const loading = ref(false)
const failed = ref(false)

/** наши ставки и рыночные вилки — зарплатные данные (права /staff/company-bands и
 *  /staff/amt/bands): право раньше списка — без права запросов нет и таблиц нет */
const canSalary = computed(() =>
  auth.canAny('ROLE_V_AMT_BANDS', 'ROLE_V_SALARY_ANY', 'ROLE_V_SALARY_SUBORDINATE'))
const marketBands = ref<AmtBandOut[]>([])
const marketLoading = ref(false)
/** наши ставки кода: сервер фильтрует по amt_code (приказ 22.12, долг 3 — карточке
 *  не нужна вся книга ставок); клиентский фильтр ниже — на случай гонки загрузки кода */
const companyBands = ref<{ position_id: number; position: string; grade: string; amt_code: string }[]>([])

const codeDialogVisible = ref(false)

/** правка уровней и рыночных вилок — право импорта (те же люди, что правят описания
 *  кода); без права кнопок и запросов нет (Ф2, Ф8) */
const canEdit = computed(() => auth.can('ROLE_C_IMPORT'))
const levelDialogVisible = ref(false)
const editedLevel = ref<AmtCodeLevelOut | null>(null)
const marketDialogVisible = ref(false)
const editedMarket = ref<AmtBandOut | null>(null)

/** вкладка карточки — в адресе (?tab=market), переживает обновление страницы; ссылка
 *  гайда открытой карточкой меняет только ?tab= — компонент не перемонтируется, вкладку
 *  переключает адрес (тот же идиом, что CycleLaunchCard; 23.12: шаг гида с ?tab=market
 *  оставлял открытыми «Уровни должности») */
const tab = ref<string>((route.query.tab as string) === 'market' ? 'market' : 'levels')
watch(() => route.query.tab, (v) => { tab.value = v === 'market' ? 'market' : 'levels' })
function goTab(v: string | number) {
  const next = String(v)
  const query = { ...route.query }
  if (next === 'levels') delete query.tab
  else query.tab = next
  void router.replace({ query })
}

/** фильтры уровней — в блоке фильтров своей таблицы (Т2, Т3): поиск по текстовым колонкам */
const levelQ = ref('')
const levelRows = computed(() => (code.value?.levels ?? []).filter((l) => {
  const needle = levelQ.value.trim().toLowerCase()
  return !needle || l.level_code.toLowerCase().includes(needle)
    || l.level_title.toLowerCase().includes(needle)
    || l.description.toLowerCase().includes(needle)
}))

/** фильтры рыночных вилок: уровень — выбором (перечислимое, Т2), квалификация — поиск */
const marketQ = ref('')
const marketGrade = ref<string | null>(null)
const marketGradeOptions = computed(() =>
  [...new Set(marketBands.value.map((b) => b.amt_grade))].sort((a, b) => a.localeCompare(b)))
const marketRows = computed(() => marketBands.value.filter((b) => {
  const needle = marketQ.value.trim().toLowerCase()
  return (!marketGrade.value || b.amt_grade === marketGrade.value)
    && (!needle || b.qualification.toLowerCase().includes(needle))
}))

/** должности со ставками этого кода: название-ссылка и грейды (без сумм вилки) */
const bandPositions = computed(() => {
  const byId = new Map<number, { id: number; name: string; grades: Set<string> }>()
  for (const b of companyBands.value) {
    if (b.amt_code !== code.value?.code) continue
    const row = byId.get(b.position_id) ?? { id: b.position_id, name: b.position, grades: new Set<string>() }
    row.grades.add(b.grade)
    byId.set(b.position_id, row)
  }
  return [...byId.values()].map((p) => ({ ...p, grades: [...p.grades].sort().join(', ') }))
    .sort((a, b) => a.name.localeCompare(b.name))
})

async function load() {
  loading.value = true
  failed.value = false
  try {
    code.value = (await amtApi.codes()).find((c) => c.id === props.codeId) ?? null
    if (code.value) {
      pageLabel.set(`${code.value.code} — ${code.value.activity}`)
      await Promise.all([loadMarket(), loadCompanyBands()])
    }
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}

/** рыночные вилки кода; нет зарплатного права — запроса нет (иначе 403-тост на
 *  каждом входе), вкладка честно называет условие */
async function loadMarket() {
  if (!code.value || !canSalary.value) return
  marketLoading.value = true
  try {
    marketBands.value = await amtApi.bands(code.value.code)
  } catch {
    marketBands.value = []
  } finally {
    marketLoading.value = false
  }
}

/** наши ставки — обратная ссылка «Должности со ставками этого кода»; фильтр по коду
 *  несёт запрос (amt_code), тем же деньгам-правом */
async function loadCompanyBands() {
  if (!canSalary.value || !code.value) return
  try {
    companyBands.value = await positionsApi.companyBands(undefined, code.value.code)
  } catch {
    companyBands.value = []
  }
}

function editCode() {
  codeDialogVisible.value = true
}

// --- уровни должности: добавить / изменить / удалить (change amt-manual-edit); удаление —
//     модалкой с воздействием (Ф5), отказ сервера («в работе») показывает глобальный канал
function openCreateLevel() {
  editedLevel.value = null
  levelDialogVisible.value = true
}

function openEditLevel(level: AmtCodeLevelOut) {
  editedLevel.value = level
  levelDialogVisible.value = true
}

async function removeLevel(level: AmtCodeLevelOut) {
  const c = code.value
  if (!c) return
  const ok = await ask({
    header: 'Удалить уровень?',
    // объект подтверждения — «Что»: код · уровень — название; чем занят уровень
    message: `Что: ${c.code} · ${level.level_code} — ${level.level_title || 'без названия'}. `
      + 'Название и описание уровня будут удалены. Уровень, на который опираются рыночные '
      + 'вилки или наши ставки, система удалить не даст.',
    okLabel: 'Удалить',
    danger: true,
  })
  if (ok === null) return
  try {
    await amtApi.removeLevel(level.id)
    toast.add({ severity: 'success', life: 4000, summary: 'Уровень удалён',
      detail: `${c.code} · ${level.level_code}` })
    await load()
  } catch { /* отказ («в работе») показал глобальный канал */ }
}

// --- рыночные вилки: добавить / изменить / удалить; окно открывается только с правами
function openCreateMarket() {
  editedMarket.value = null
  marketDialogVisible.value = true
}

function openEditMarket(band: AmtBandOut) {
  editedMarket.value = band
  marketDialogVisible.value = true
}

async function removeMarket(band: AmtBandOut) {
  const c = code.value
  if (!c) return
  const ok = await ask({
    header: 'Удалить рыночную вилку?',
    message: `Что: ${c.code} · ${band.amt_grade} · ${band.qualification || 'без квалификации'} — `
      + `${fmt(band.min_rub)} – ${fmt(band.max_rub)}. Вилка будет удалена. Вилку, на которую `
      + 'опираются наши ставки, система удалить не даст.',
    okLabel: 'Удалить',
    danger: true,
  })
  if (ok === null) return
  try {
    await amtApi.removeBand(band.id)
    toast.add({ severity: 'success', life: 4000, summary: 'Рыночная вилка удалена',
      detail: `${c.code} · ${band.amt_grade} · ${band.qualification}` })
    await loadMarket()
  } catch { /* отказ («в работе») показал глобальный канал */ }
}

function fmt(v: number): string {
  return Math.round(v).toLocaleString('ru-RU')
}

/** 'YYYY-MM-DD' → 'дд.мм.гггг' (дата из API — строка дня, без часовых поясов) */
function dmy(iso: string): string {
  return iso ? iso.split('-').reverse().join('.') : '—'
}

onMounted(load)
</script>

<style scoped>
.amt-card { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.amt-card h2 { font-size: 1.3rem; }
.card-tabs { width: 100%; }
.desc { display: flex; flex-direction: column; gap: 2px; align-items: flex-start; max-width: 860px; }
.desc .short { margin: 0; }
.desc p { margin: 0; }
.tab-note { margin: 0 0 var(--sp-2); }
.bands-note { margin: 0; font-size: 0.85rem; display: flex; flex-wrap: wrap; gap: 2px 6px;
  align-items: baseline; }
.bands-note .band-position { white-space: nowrap; }
.range { font-variant-numeric: tabular-nums; white-space: nowrap; display: block; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>
