<template>
  <!-- Карточка запуска цикла (/admin/cycle-launch/:id): состояние цикла, состав
       людьми и разбивками (каждое число — ссылка на отфильтрованный список, Т5),
       исключённые и вне состава — поимённо с причинами, настройки, снимок
       проверки на момент запуска (приказ 20.12: «ни на что не ссылается» —
       пересмотрено по референсам run-summary, отчёт называет их). Списки —
       вкладками (Т1: одна таблица на экране), страницы и фасеты — сервер
       (масштаб 500–1000). Черновик карточки не имеет — продолжается в мастере;
       возврат к списку — крошка-родитель каркаса -->
  <div class="launch-card" data-testid="cycle-launch-card">
    <Message v-if="failed" severity="error" :closable="false" data-testid="cycle-launch-error">
      Запуск #{{ launchId }} не загрузился
    </Message>
    <p v-else-if="!launch" class="muted small">Запуск загружается…</p>
    <template v-else>
      <div class="head-row">
        <h2 style="margin:0" data-testid="cycle-launch-title">
          {{ title }}
          <Tag :value="CYCLE_LAUNCH_STATUS_LABELS[launch.status] || launch.status"
               :severity="CYCLE_LAUNCH_STATUS_SEVERITY[launch.status] || 'secondary'"
               data-testid="cycle-launch-status" />
        </h2>
        <!-- дашборд ведёт циклы, созданные этим разделом; дашборд принимает цикл
             выбором в шапке (в адресе его нет) — ссылка на раздел -->
        <router-link to="/dashboard" class="ulink" data-testid="cycle-launch-dashboard">
          Открыть дашборд цикла →</router-link>
      </div>
      <p class="muted small" data-testid="cycle-launch-meta">
        Запустил: {{ launch.author?.name || 'не записан' }}
        · {{ launchWhen(launch.launched_at) }}
        · создан {{ launchWhen(launch.created_at) }}
        <!-- история запуска — окном переходов, карточку не уводит; ссылка — только
             с правом чтения аудита, иначе окно обещает журнал, которого нет -->
        <template v-if="auth.can('ROLE_R_AUDIT')"> · <EntityTransitionsLink
                       :to="{ entityType: 'cycle_launch', entityId: launch.id }"
                       testid="cycle-launch-transitions-link" /></template>
      </p>

      <!-- состояние цикла: стадия и что она означает словами (К5) -->
      <section class="block" data-testid="cycle-launch-cycle">
        <h3>Цикл</h3>
        <div class="settings-grid">
          <div><span class="label">Название</span><b>{{ cycleName }}</b></div>
          <div><span class="label">Стадия</span>
            <b data-testid="cycle-launch-stage">{{ stageLabel }}</b></div>
          <div><span class="label">Период</span>{{ periodText }}</div>
        </div>
        <p class="muted small" style="margin:6px 0 0" data-testid="cycle-launch-stage-hint">
          {{ stageHint }}
        </p>
      </section>

      <!-- состав запуска: числа-ссылки (Т5) на вкладки списков; разбивки —
           «значение — число», клик открывает состав с фильтром в адресе -->
      <section class="block" data-testid="cycle-launch-composition">
        <h3>Состав</h3>
        <div class="settings-grid">
          <div><span class="label">В составе</span>
            <RouterLink :to="tabLink('composition')" class="ulink"
                        data-testid="cycle-launch-employees">{{ totals.composition }}</RouterLink></div>
          <div><span class="label">Вне состава (исключены запуском)</span>
            <RouterLink :to="tabLink('out')" class="ulink"
                        data-testid="cycle-launch-out">{{ totals.out }}</RouterLink></div>
          <div><span class="label">Исключены вручную</span>
            <RouterLink :to="tabLink('excluded')" class="ulink"
                        data-testid="cycle-launch-excluded-count">{{ totals.excluded }}</RouterLink></div>
        </div>
        <!-- разбивка по подразделениям и грейдам (числа-ссылки, Т5) -->
        <div v-if="overview?.facets" class="facets">
          <span v-for="f in overview.facets.org_units" :key="`u${f.id}`" class="facet">
            <RouterLink :to="filterLink('org_unit', f.id)" class="ulink">{{ f.name }}</RouterLink>
            — {{ f.count }}</span>
          <span v-for="f in overview.facets.grades" :key="`g${f.grade}`" class="facet">
            <RouterLink :to="filterLink('grade', f.grade)" class="ulink">{{ f.grade }}</RouterLink>
            — {{ f.count }}</span>
        </div>
      </section>

      <!-- списки запуска — вкладкой в адресе (?tab=); одна таблица на экране -->
      <section class="block" data-testid="cycle-launch-people">
        <Tabs :value="tab" lazy @update:value="switchTab">
          <TabList>
            <Tab value="composition" data-testid="cl-people-composition">
              Состав ({{ totals.composition }})</Tab>
            <Tab value="excluded" data-testid="cl-people-excluded">
              Исключены ({{ totals.excluded }})</Tab>
            <Tab value="out" data-testid="cl-people-out">
              Вне состава ({{ totals.out }})</Tab>
          </TabList>
          <TabPanels>
            <TabPanel value="composition">
              <AppTable :value="people.rows" row-key="employee_id" size="small"
                        table-testid="cl-composition-rows" :loading="loading" lazy
                        :rows="PAGE" :paginator="people.total > PAGE"
                        :total-records="people.total" :total="people.total"
                        :first="first" removable-sort
                        :sort-field="sort.field.value" :sort-order="sort.order.value"
                        @page="onPage" @sort="sort.onSort"
                        empty-text="В составе никого нет">
                <template #filters>
                  <span class="f-search">
                    <i class="pi pi-search" />
                    <InputText v-model="q" placeholder="Поиск по ФИО" size="small" class="w100"
                               data-testid="cl-people-q" />
                  </span>
                  <Select v-model="linkUnit" :options="facetOptions.org_units" option-label="name"
                          option-value="id" placeholder="Подразделение" show-clear size="small"
                          class="f-field" data-testid="cl-people-unit" />
                  <Select v-model="linkGrade" :options="facetOptions.grades" option-label="grade"
                          option-value="grade" placeholder="Грейд" show-clear size="small"
                          class="f-field" data-testid="cl-people-grade" />
                  <Select v-model="functionalGroup" :options="facetOptions.functional_groups"
                          option-label="name" option-value="name" placeholder="Функц-группа"
                          show-clear size="small" class="f-field" data-testid="cl-people-group" />
                  <Select v-model="position" :options="positionOptions" option-label="name"
                          option-value="name" placeholder="Должность" show-clear size="small"
                          filter class="f-field" data-testid="cl-people-position" />
                </template>
                <Column header="Сотрудник" style="min-width: 220px">
                  <template #body="{ data: r }">
                    <RouterLink :to="`/staff/${r.employee_id}`" target="_blank" rel="noopener"
                                class="ulink"><b>{{ r.name }}</b></RouterLink>
                  </template>
                </Column>
                <Column header="Подразделение" field="org_unit" sortable style="min-width: 160px">
                  <template #body="{ data: r }">{{ r.org_unit || '—' }}</template>
                </Column>
                <Column header="Грейд" field="grade" sortable style="width: 110px">
                  <template #body="{ data: r }">{{ r.grade || '—' }}</template>
                </Column>
                <Column header="Должность" field="position" sortable style="min-width: 150px">
                  <template #body="{ data: r }">{{ r.position || '—' }}</template>
                </Column>
              </AppTable>
            </TabPanel>
            <!-- исключённые вручную — поимённо с причинами; «Вернуть» — в цикле,
                 на странице сотрудников (карточка запуска состав не правит) -->
            <TabPanel value="excluded">
              <p class="muted small" style="margin:0 0 10px">
                Исключены из состава с причиной: не получат заданий цикла.
              </p>
              <AppTable :value="people.rows" row-key="employee_id" size="small"
                        table-testid="cl-excluded-rows" :loading="loading" lazy
                        :rows="PAGE" :paginator="people.total > PAGE"
                        :total-records="people.total" :total="people.total"
                        :first="first" removable-sort
                        :sort-field="sort.field.value" :sort-order="sort.order.value"
                        @page="onPage" @sort="sort.onSort"
                        empty-text="Исключённых вручную нет">
                <template #filters>
                  <span class="f-search">
                    <i class="pi pi-search" />
                    <InputText v-model="q" placeholder="Поиск по ФИО" size="small" class="w100"
                               data-testid="cl-people-q" />
                  </span>
                  <Select v-if="people.facets.reasons.length" v-model="reason"
                          :options="people.facets.reasons" option-label="reason"
                          option-value="reason" placeholder="Причина" show-clear size="small"
                          class="f-field" data-testid="cl-people-reason" />
                  <Select v-model="linkUnit" :options="facetOptions.org_units" option-label="name"
                          option-value="id" placeholder="Подразделение" show-clear size="small"
                          class="f-field" data-testid="cl-people-unit" />
                </template>
                <Column header="Сотрудник" style="min-width: 220px">
                  <template #body="{ data: r }">
                    <RouterLink :to="`/staff/${r.employee_id}`" target="_blank" rel="noopener"
                                class="ulink"><b>{{ r.name }}</b></RouterLink>
                  </template>
                </Column>
                <Column header="Причина" style="min-width: 240px">
                  <template #body="{ data: r }">{{ r.reason || '—' }}</template>
                </Column>
                <Column header="Подразделение" field="org_unit" sortable style="min-width: 160px">
                  <template #body="{ data: r }">{{ r.org_unit || '—' }}</template>
                </Column>
              </AppTable>
            </TabPanel>
            <!-- вне состава: активные сотрудники, не попавшие в запуск, —
                 исключены запуском с единой пометкой -->
            <TabPanel value="out">
              <p class="muted small" style="margin:0 0 10px">
                Активные сотрудники вне состава запуска — в цикле с пометкой
                «вне состава запуска».
              </p>
              <AppTable :value="people.rows" row-key="employee_id" size="small"
                        table-testid="cl-out-rows" :loading="loading" lazy
                        :rows="PAGE" :paginator="people.total > PAGE"
                        :total-records="people.total" :total="people.total"
                        :first="first" removable-sort
                        :sort-field="sort.field.value" :sort-order="sort.order.value"
                        @page="onPage" @sort="sort.onSort"
                        empty-text="Вне состава никого нет — все активные в составе">
                <template #filters>
                  <span class="f-search">
                    <i class="pi pi-search" />
                    <InputText v-model="q" placeholder="Поиск по ФИО" size="small" class="w100"
                               data-testid="cl-people-q" />
                  </span>
                  <Select v-model="linkUnit" :options="facetOptions.org_units" option-label="name"
                          option-value="id" placeholder="Подразделение" show-clear size="small"
                          class="f-field" data-testid="cl-people-unit" />
                </template>
                <Column header="Сотрудник" style="min-width: 220px">
                  <template #body="{ data: r }">
                    <RouterLink :to="`/staff/${r.employee_id}`" target="_blank" rel="noopener"
                                class="ulink"><b>{{ r.name }}</b></RouterLink>
                  </template>
                </Column>
                <Column header="Подразделение" field="org_unit" sortable style="min-width: 160px">
                  <template #body="{ data: r }">{{ r.org_unit || '—' }}</template>
                </Column>
                <Column header="Грейд" field="grade" sortable style="width: 110px">
                  <template #body="{ data: r }">{{ r.grade || '—' }}</template>
                </Column>
                <Column header="Причина" style="width: 200px">
                  <template #body="{ data: r }">{{ r.reason || '—' }}</template>
                </Column>
              </AppTable>
            </TabPanel>
          </TabPanels>
        </Tabs>
      </section>

      <!-- настройки, применённые запуском; «Предыдущий цикл» из настроек убран
           (приказ 20.12) — карточка его больше не показывает -->
      <section class="block" data-testid="cycle-launch-settings">
        <h3>Настройки запуска</h3>
        <div class="settings-grid">
          <div><span class="label">Название цикла</span><b>{{ cycleName }}</b></div>
          <div><span class="label">Период</span>{{ periodText }}</div>
        </div>
        <div class="deadlines">
          <div v-for="(d, s) in deadlines" :key="s" class="muted small">
            {{ CYCLE_STAGE_NAMES[s] || s }}: до {{ String(d).slice(0, 10) }}
          </div>
          <span v-if="!Object.keys(deadlines).length" class="muted small">дедлайны стадий не заданы</span>
        </div>
      </section>

      <!-- снимок отчёта проверки на момент запуска: поимённо, имена — на тот
           момент (хранится в summary.check); у запусков до 21.12 снимка нет —
           осталась гарантия сервера -->
      <section class="block" data-testid="cycle-launch-check">
        <h3>Проверка при запуске</h3>
        <template v-if="checkSnapshot">
          <div v-for="issue in checkSnapshot.blocking" :key="`b${issue.code}`"
               class="issue issue-blocking" data-testid="cycle-launch-check-blocking">
            <div class="issue-text">{{ issue.text }}</div>
            <div class="issue-people">
              <template v-for="p in issue.employees" :key="p.id">
                <RouterLink :to="`/staff/${p.id}`" target="_blank" rel="noopener" class="ulink">{{ p.name }}</RouterLink>{{ ' ' }}
              </template>
            </div>
          </div>
          <div v-for="issue in checkSnapshot.warnings" :key="`w${issue.code}`"
               class="issue issue-warning" data-testid="cycle-launch-check-warning">
            <div class="issue-text">{{ issue.text }}</div>
            <div class="issue-people">
              <template v-for="p in issue.employees" :key="p.id">
                <RouterLink :to="`/staff/${p.id}`" target="_blank" rel="noopener" class="ulink">{{ p.name }}</RouterLink>{{ ' ' }}
              </template>
            </div>
          </div>
          <p v-if="!checkSnapshot.blocking.length && !checkSnapshot.warnings.length"
             class="state-ok" data-testid="cycle-launch-check-clean">
            Проблем не было: у каждого в составе есть руководитель, оценивающие по типам и пиры.
          </p>
        </template>
        <p v-else class="muted small" data-testid="cycle-launch-check-legacy">
          Отчёт проверки на момент запуска не сохранялся (запуски до 21.12):
          сервер не выпускает цикл с блокирующими проблемами — их было 0.
        </p>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import EntityTransitionsLink from './EntityTransitionsLink.vue'
import AppTable from './AppTable.vue'
import Message from 'primevue/message'
import Tab from 'primevue/tab'
import TabList from 'primevue/tablist'
import TabPanel from 'primevue/tabpanel'
import TabPanels from 'primevue/tabpanels'
import Tabs from 'primevue/tabs'
import Select from 'primevue/select'
import InputText from 'primevue/inputtext'
import Column from 'primevue/column'
import Tag from 'primevue/tag'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { cycleLaunchApi, positionsApi,
         type CycleLaunchCard as Card, type CycleLaunchPeople,
         type PositionOut } from '../api/endpoints'
import { useAuth } from '../stores/auth'
import { usePageLabel } from '../composables/usePageLabel'
import { CYCLE_LAUNCH_STATUS_LABELS, CYCLE_LAUNCH_STATUS_SEVERITY, CYCLE_STAGE_HINTS,
         launchTitle, launchWhen } from '../domain/cycleLaunch'
import { CYCLE_STAGE_NAMES } from '../domain/cycle'
import { useServerSort } from '../composables/useServerSort'

const props = defineProps<{ launchId: number }>()

const router = useRouter()
const route = useRoute()
// подпись страницы для крошек каркаса («Perf Review › Запуски циклов › <имя цикла>»);
// возврат к списку — родительская крошка каркаса, отдельной стрелки у карточки нет
const pageLabel = usePageLabel()
const auth = useAuth()

const launch = ref<Card | null>(null)
const failed = ref(false)

const title = computed(() => launch.value ? launchTitle(launch.value) : '')
const cycleName = computed(() => launch.value?.cycle?.name || launch.value?.params.settings.name || '—')
const deadlines = computed(() => (launch.value?.cycle?.stage_deadlines || {}) as Record<string, string>)
const periodText = computed(() => {
  const c = launch.value?.cycle
  if (!c) return '—'
  if (c.period_start && c.period_end) return `${c.period_start.slice(0, 10)} — ${c.period_end.slice(0, 10)}`
  if (c.period_start) return `с ${c.period_start.slice(0, 10)}`
  if (c.period_end) return `по ${c.period_end.slice(0, 10)}`
  return 'не задан'
})
const stageLabel = computed(() => {
  const stage = launch.value?.cycle?.stage
  return stage ? (CYCLE_STAGE_NAMES[stage] || stage) : '—'
})
const stageHint = computed(() => CYCLE_STAGE_HINTS[launch.value?.cycle?.stage || ''] || '—')
/** снимок проверки на момент запуска (старые запуски — без него) */
const checkSnapshot = computed(() => launch.value?.summary?.check ?? null)

// --- списки запуска: вкладка в адресе, страницы и фасеты — сервер (CL7) ----------
type TabKey = 'composition' | 'excluded' | 'out'
const GROUPS: Record<TabKey, 'composition' | 'excluded' | 'out_of_scope'> = {
  composition: 'composition', excluded: 'excluded', out: 'out_of_scope',
}
const TABS: TabKey[] = ['composition', 'excluded', 'out']
const PAGE = 50
const tab = ref<TabKey>('composition')
const people = ref<CycleLaunchPeople>({ total: 0, rows: [], facets: {
  org_units: [], grades: [], functional_groups: [], reasons: [] } })
const loading = ref(false)
const page = ref(1)
const first = computed(() => (page.value - 1) * PAGE)
const sort = useServerSort(() => { page.value = 1; void loadPeople() })
/** числа вкладок и разбивка состава — лёгкими ответами при открытии карточки */
const totals = ref({ composition: 0, excluded: 0, out: 0 })
const overview = ref<CycleLaunchPeople | null>(null)
const positionOptions = ref<PositionOut[]>([])

// фильтры: пришедшие ссылкой живут в адресе (Т5: пометка и снятие), поиск — локально
const q = ref('')
const functionalGroup = ref<string | null>(null)
const position = ref<string | null>(null)
const reason = ref<string | null>(null)
function queryFilter(key: string): string | number | null {
  const v = route.query[key]
  if (typeof v !== 'string' || v === '') return null
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : v
}
function setQueryFilter(key: string, value: string | number | null) {
  const { [key]: _dropped, ...query } = route.query
  if (value !== null) query[key] = String(value)
  void router.replace({ path: route.path, query })
}
const linkUnit = computed<number | string | null>({
  get: () => queryFilter('org_unit'),
  set: (v) => setQueryFilter('org_unit', v),
})
const linkGrade = computed<string | null>({
  get: () => (queryFilter('grade') as string | null),
  set: (v) => setQueryFilter('grade', v),
})
/** варианты фильтров — фасеты своей группы (сервер, под остальными фильтрами) */
const facetOptions = computed(() => people.value.facets)

/** вкладка в адресе (?tab=): ссылка на вкладку без смены страницы */
function tabLink(key: TabKey) {
  const { tab: _dropped, org_unit: _u, grade: _g, ...query } = route.query
  return { path: route.path, query: { ...query, tab: key } }
}
/** число-разбивка → состав, отфильтрованный значением (фильтр в адресе, Т5) */
function filterLink(key: 'org_unit' | 'grade', value: string | number) {
  const { tab: _dropped, org_unit: _u, grade: _g, ...query } = route.query
  return { path: route.path, query: { ...query, tab: 'composition', [key]: String(value) } }
}
function switchTab(v: string | number) {
  const next = (TABS as string[]).includes(String(v)) ? String(v) as TabKey : 'composition'
  if (tab.value !== next) {
    tab.value = next
    void router.replace(tabLink(next))
  }
}

function peopleParams(): Parameters<typeof cycleLaunchApi.people>[1] {
  return {
    group: GROUPS[tab.value], q: q.value.trim() || null,
    org_unit_id: typeof linkUnit.value === 'number' ? linkUnit.value : null,
    grade: linkGrade.value, functional_group: functionalGroup.value,
    position: position.value, reason: reason.value,
    sort_by: (sort.query().sort_by as 'name' | undefined) ?? 'name',
    sort_order: sort.query().sort_order ?? 'asc',
    offset: (page.value - 1) * PAGE, limit: PAGE,
  }
}

async function loadPeople() {
  loading.value = true
  try {
    people.value = await cycleLaunchApi.people(props.launchId, peopleParams())
    totals.value[tab.value] = people.value.total
  } catch { /* raise уже показал ошибку */ } finally {
    loading.value = false
  }
}
function onPage(e: { page: number }) {
  page.value = e.page + 1
  void loadPeople()
}
// вкладка и пришедшие ссылкой фильтры меняются без перемонтирования
watch(tab, () => { page.value = 1; q.value = ''; functionalGroup.value = null
                   position.value = null; reason.value = null; void loadPeople() })
watch(linkUnit, () => { page.value = 1; void loadPeople() })
watch(linkGrade, () => { page.value = 1; void loadPeople() })
let qDebounce: ReturnType<typeof setTimeout> | undefined
watch(q, () => {
  clearTimeout(qDebounce)
  qDebounce = setTimeout(() => { page.value = 1; void loadPeople() }, 300)
})
watch([functionalGroup, position, reason], () => { page.value = 1; void loadPeople() })

async function loadOverview() {
  try {
    const [composition, excluded, out] = await Promise.all([
      cycleLaunchApi.people(props.launchId, { group: 'composition', offset: 0, limit: 1 }),
      cycleLaunchApi.people(props.launchId, { group: 'excluded', offset: 0, limit: 1 }),
      cycleLaunchApi.people(props.launchId, { group: 'out_of_scope', offset: 0, limit: 1 }),
    ])
    overview.value = composition
    totals.value = { composition: composition.total, excluded: excluded.total, out: out.total }
  } catch { /* raise уже показал ошибку: числа останутся нулями до перезагрузки */ }
}

async function load() {
  failed.value = false
  launch.value = null
  try {
    launch.value = await cycleLaunchApi.card(props.launchId)
    // крошка называет имя цикла, а без имени — номер черновика
    pageLabel.set(launchTitle(launch.value))
    // черновик не имеет карточки запуска — продолжается в мастере (cycle-launch)
    if (launch.value.status === 'draft') {
      await router.replace(`/admin/cycle-launch/new?draft=${launch.value.id}`)
      return
    }
    const fromQuery = String(route.query.tab || '')
    tab.value = (TABS as string[]).includes(fromQuery) ? fromQuery as TabKey : 'composition'
    positionsApi.list().then((ps) => { positionOptions.value = ps })
      .catch(() => { /* без справочника фильтр должности пуст, список работает */ })
    void loadOverview()
    void loadPeople()
  } catch {
    failed.value = true
  }
}
watch(() => props.launchId, load, { immediate: true })
</script>

<style scoped>
.launch-card { display: flex; flex-direction: column; gap: 12px; }
.head-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 0; }
.block { border: 1px solid var(--t-border); border-radius: 10px; padding: var(--sp-3); background: var(--t-surface); }
.block h3 { margin: 0 0 8px; font-size: 1rem; }
.settings-grid { display: flex; gap: 28px; flex-wrap: wrap; }
.settings-grid > div { display: flex; flex-direction: column; gap: 2px; font-size: 0.9rem; }
.label { font-size: 0.78rem; color: var(--t-text-subtle); }
.deadlines { display: flex; gap: 14px; flex-wrap: wrap; margin-top: 8px; }
.facets { display: flex; gap: 6px 16px; flex-wrap: wrap; margin-top: 10px; font-size: 0.85rem; }
.facet { white-space: nowrap; }
.issue { border-radius: 10px; padding: var(--sp-3); margin-bottom: 10px; }
.issue-blocking { border: 1px solid var(--t-danger-tint); background: var(--t-danger-tint, var(--t-surface-alt)); }
.issue-warning { border: 1px solid var(--t-warn-band-2); background: var(--t-warn-tint); }
.issue-text { font-weight: 600; margin-bottom: 4px; }
.issue-warning .issue-text { font-weight: 500; }
.issue-people { margin: 2px 0; }
.state-ok { color: var(--t-success-strong); font-weight: 600; margin: 0; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
.w100 { width: 100%; }
</style>
