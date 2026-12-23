<template>
  <div class="page">
    <div class="head-row">
      <h1 style="margin:0">Дашборд цикла</h1>
      <div class="head-actions">
        <Select v-model="cycleId" :options="cycles" option-label="label" option-value="id"
                  placeholder="Цикл" style="min-width: 260px" />
        <!-- управление циклом — из карточки цикла (приказ 21.12: «управление циклом
             должно быть из карточки циклов»); ведём в карточку ЭТОГО цикла, если у
             него есть запуск, иначе в список запусков; цикл создаётся только мастером
             раздела «Запуски циклов», модалки создания на дашборде нет -->
        <router-link v-if="auth.can('ROLE_C_CYCLE')" :to="manageTo" class="ulink"
                     data-testid="manage-cycle-link">Управлять циклом →</router-link>
      </div>
    </div>

    <div v-if="cycle" class="cards">
      <Card>
        <template #title>{{ cycle.name }}</template>
        <template #content>
          <Tag :value="stageLabel" :severity="cycle.stage === 'cancelled' ? 'danger' : cycle.stage === 'closed' ? 'success' : 'info'" />
          <!-- машина цикла — в разделе «Схемы переходов» (D9), ссылка — управляющим
               циклами (D26); история — окном переходов, дашборд не уводит (D20) -->
          <!-- nowrap: в узкой карточке «Стейт-машина →» рвалась по дефису на две ссылки -->
          <router-link v-if="auth.canAny('ROLE_C_CYCLE', 'ROLE_U_CYCLE_STAGE')"
                       to="/admin/state-machines/review_cycle" class="ulink small"
                       data-testid="cycle-machine-link" style="margin-left: 8px; white-space: nowrap">Стейт-машина →</router-link>
          <EntityTransitionsLink v-if="auth.can('ROLE_R_AUDIT')" small label="Переходы цикла →" style="margin-left: 8px; white-space: nowrap"
                                 testid="cycle-transitions-link"
                                 :to="{ entityType: 'review_cycle', entityId: cycle.id }" />
          <div v-for="(d, s) in cycle.stage_deadlines" :key="s" class="muted" style="margin-top:4px">
            {{ CYCLE_STAGE_NAMES[s] || s }}: до {{ String(d).slice(0, 10) }}
          </div>
          <div v-if="cycle.period_start || cycle.period_end" class="muted" style="margin-top:4px">
            период: {{ cycle.period_start || '…' }} — {{ cycle.period_end || '…' }}
          </div>
          <!-- управления циклом здесь нет (Н10): до-джойн и переходы стадии — на
               карточке цикла (/admin/cycle-launch/:id); остаются только переходы-ссылки -->
        </template>
      </Card>
      <Card><template #title>Селф-ревью</template><template #content>
        <big>{{ t.self_done }} / {{ t.employees }}</big>
      </template></Card>
      <Card><template #title>Ответы пиров</template><template #content>
        <big>{{ t.peer_answers }} / {{ t.peer_assignments }}</big>
      </template></Card>
      <Card><template #title>Предоценки руклей</template><template #content>
        <big>{{ t.leader_done }} / {{ t.employees }}</big>
      </template></Card>
      <Card class="actions-card">
        <template #title>Доступно действий</template>
        <template #content>
          <big :class="{ zero: !actions.length }">{{ actions.length }}</big>
          <div v-for="a in actions.slice(0, 3)" :key="a.code" class="action-row">
            <span class="action-title">{{ a.title }}</span>
            <!-- напоминания и переходы — на карточке цикла; здесь остаётся
                 только просмотр и ссылка в раздел находки -->
            <Button v-if="a.href" label="Перейти" size="small" text
                    @click="$router.push(a.href!)" />
          </div>
          <p v-if="!actions.length" class="muted small" style="margin:6px 0 0">
            Всё под контролем — блокировок нет.
          </p>
        </template>
      </Card>
      <Card v-if="tailRows.length" class="tails-card" data-testid="subordinate-tails">
        <template #title>Хвосты ассесментов подчинённых</template>
        <template #content>
          <div v-for="t in tailRows" :key="t.session_id" class="tail-row">
            <span class="tail-name">{{ t.name }}</span>
            <Tag :value="`цель: ${goalName(t.goal)}`" severity="secondary" />
            <span class="muted small">{{ t.age_days }} дн.</span>
            <Tag v-if="t.urgent" value="завершить как можно скорее" severity="danger"
                 data-testid="tail-urgent" />
          </div>
          <p class="muted small" style="margin:6px 0 0">
            Открытые сессии ассесментов ваших подчинённых; «как можно скорее» —
            сессия по устаревшей версии схемы.
          </p>
        </template>
      </Card>
    </div>
    <div class="grid-2">
      <Card>
        <template #title>Распределение оценок</template>
        <template #content>
          <SelectButton v-model="distKind" :options="distKinds" option-label="label"
                        option-value="value" size="small" style="margin-bottom:10px" />
          <div class="dist">
            <div v-for="L in ['A','B','C','D','E']" :key="L" class="dist-row">
              <b>{{ L }}</b>
              <div class="dist-bar"><div :style="{ width: pct(L) + '%', background: colors[L] }" /></div>
              <span class="muted">{{ currentDist[L] || 0 }}</span>
            </div>
          </div>
          <p class="muted small" style="margin:8px 0 0">{{ distHint }}</p>
        </template>
      </Card>
      <Card>
        <template #title>Прогресс по отделам</template>
        <template #content>
          <!-- фильтры в блоке таблицы (Т2): Отдел — выбором; остальные — числа -->
          <AppTable attention-exempt="агрегат: прогресс по отделам — числа сводки цикла, действий по строке нет"
                    :value="filteredDeptRows" size="small" scrollable scroll-height="260px"
                    table-testid="cycle-depts">
            <template #filters>
              <Select v-if="deptOptions.length" v-model="fDept" :options="deptOptions" show-clear
                      placeholder="Отдел" size="small" class="f-field" data-testid="cycle-depts-filter" />
            </template>
            <Column field="dept" header="Отдел" sortable />
            <Column field="total" header="Чел." sortable />
            <Column field="self_done" header="Селф" sortable />
            <Column field="peer_answers" header="Ответы" sortable />
            <Column field="peer_total" header="Задания" sortable />
          </AppTable>
        </template>
      </Card>
    </div>
    <!-- preflight-отчёта здесь нет (Н10): старт — и до-джойн — на карточке цикла
         (/admin/cycle-launch/:id, вкладка «Проверка») -->
  </div>
</template>

<script setup lang="ts">
import AppTable from '../components/AppTable.vue'
import { computed, onMounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Column from 'primevue/column'
import EntityTransitionsLink from '../components/EntityTransitionsLink.vue'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import Tag from 'primevue/tag'
import { competenciesApi, cycleLaunchApi, reviewsApi } from '../api/endpoints'
import type { Cycle, CycleAction, CycleLaunchRow } from '../api/endpoints'
import { useAuth } from '../stores/auth'
import { CYCLE_STAGE_NAMES, isActiveCycle } from '../domain/cycle'
import { useSessionGoals } from '../composables/useSessionGoals'
import { GRADE_COLOR } from '../domain/gradeColors'

const auth = useAuth()
const data = ref<any>(null)
const cycles = ref<(Cycle & { label?: string })[]>([])
const cycleId = ref<number | null>(null)
const actions = ref<CycleAction[]>([])

const cycle = computed(() => cycles.value.find((c) => c.id === cycleId.value) || null)

// --- «Управлять циклом» → карточка ЭТОГО цикла (приказ 21.12): строки запусков
//     несут cycle_id — находим запуск выбранного цикла; нет строки — список запусков
const launches = ref<CycleLaunchRow[]>([])
const manageTo = computed(() => {
  const row = launches.value.find((l) => l.cycle_id === cycleId.value)
  return row ? `/admin/cycle-launch/${row.id}` : '/admin/cycle-launch'
})
const t = computed(() => data.value?.totals || {})
const distKinds = [
  { label: 'Пиры (по ачивкам)', value: 'peers' },
  { label: 'Лин. рукль', value: 'line' },
  { label: 'Функц. рукль', value: 'functional' },
  { label: 'После калибровки', value: 'calibrated' },
]
const distKind = ref('peers')
const currentDist = computed(() =>
  (data.value?.distribution_variants || {})[distKind.value] || {})
const distHint = computed(() => ({
  peers: 'Усреднение пайр-оценок по достижениям (как в мастер-файле)',
  line: 'Предварительные оценки линейных руководителей',
  functional: 'Предварительные оценки функциональных руководителей',
  calibrated: 'Подтверждённые буквы калибровочных сессий',
}[distKind.value] || ''))

// --- хвосты ассесментов подчинённых (change 5) ---
const tailRows = ref<Awaited<ReturnType<typeof competenciesApi.subordinateOpenSessions>>>([])
/** названия целей — из API: интерфейс своего словаря не хранит (change
 *  competency-wave-followups) */
const { goalLabel: goalName, ensure: loadGoals } = useSessionGoals()
void loadGoals()

const stageLabel = computed(() => CYCLE_STAGE_NAMES[cycle.value?.stage || ''] || cycle.value?.stage)
const colors: Record<string, string> = GRADE_COLOR

const deptRows = computed(() =>
  Object.entries(data.value?.by_department || {}).map(([dept, v]: [string, any]) => ({ dept, ...v })))

// --- фильтры (Т2, клиентские): Отдел — выбором из имеющихся; числа — только сортировка ---
const fDept = ref<string | null>(null)
const deptOptions = computed(() =>
  deptRows.value.map((r) => r.dept).sort((a, b) => a.localeCompare(b, 'ru')))
const filteredDeptRows = computed(() =>
  fDept.value ? deptRows.value.filter((r) => r.dept === fDept.value) : deptRows.value)

function cycleLabel(c: Cycle): string {
  const stage = CYCLE_STAGE_NAMES[c.stage] || c.stage
  const period = c.period_end ? ` · до ${c.period_end.slice(0, 10)}` : ''
  return `${c.name}${period} · ${stage}`
}

function pct(L: string) {
  const total = Object.values(currentDist.value).reduce((a: number, b: any) => a + (b as number), 0) || 1
  return Math.round(((currentDist.value[L] || 0) / total) * 100)
}

onMounted(async () => {
  await refreshCycles()
  // строки запусков — для ссылки «Управлять циклом» на карточку своего цикла;
  // не загрузились — ссылка ведёт в список (правило «нет строки — список»).
  // Ссылка — только с ROLE_C_CYCLE, значит и запрос — только с ним (Ф2: право
  // раньше запроса; без права список запусков отвечает 403 — тост ошибки на
  // каждом открытии дашборда у руководителя без админ-прав)
  if (auth.can('ROLE_C_CYCLE')) {
    // все запуски, без состояния рабочего списка (Т12): дашборд показывает и завершённые циклы
    cycleLaunchApi.list('all')
      .then(({ items }) => { launches.value = items })
      .catch(() => { launches.value = [] })
  }
  // выбор цикла запускает load() через watcher
  cycleId.value = (cycles.value.find((c) => isActiveCycle(c.stage))
    || cycles.value[0])?.id || null
})

watch(cycleId, load)

async function refreshCycles() {
  cycles.value = await reviewsApi.cycles()
  cycles.value.forEach((c) => { c.label = cycleLabel(c) })
}

/** побеждает последний запрос: при смене цикла загрузки накладываются, ответ прежнего
 *  цикла не должен затирать данные нового (та же гонка, что в AssessmentSessionsTab) */
let loadSeq = 0

async function load() {
  if (!cycleId.value) return
  const seq = ++loadSeq
  const dash = await reviewsApi.dashboard(cycleId.value)
  if (seq !== loadSeq) return
  data.value = dash
  actions.value = (dash as any).actions || []
  competenciesApi.subordinateOpenSessions()
    .then((rows) => { tailRows.value = rows })
    .catch(() => { tailRows.value = [] })
}
</script>

<style scoped>
.head-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; }
.head-actions { display: flex; gap: 10px; align-items: center; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
.actions-card { border-color: var(--t-warn-band-2); }
.actions-card big.zero { color: var(--t-success); }
.action-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 6px; }
.action-title { font-size: 0.84rem; }
/* minmax(0, …): карточки (таблица «Прогресс по отделам» с 5+ колонками) могут
   сжиматься ниже своего min-content — иначе на узкой панели страница распирается */
.grid-2 { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); gap: 12px; margin-top: 16px; }
/* порог раскладки — по ширине самой области контента (окно минус боковое меню), а не по окну:
   при окне 901–1200 px область 670–970 px, и переключатель видов распределения вылезал из
   левой карточки под соседнюю на 4–104 px (заказчик 23.12, встроенный браузер). Двум столбцам
   нужно ≥ 940 px области: тело левой карточки ≥ 387 px при минимуме переключателя 376 px */
.page { container-type: inline-size; }
@container (max-width: 939px) {
  .grid-2 { grid-template-columns: minmax(0, 1fr); }
  /* переключатель видов («Пиры», «Лин. рукль»…) — кнопки переносятся */
  .grid-2 :deep(.p-selectbutton) { flex-wrap: wrap; }
}
.dist-row { display: flex; align-items: center; gap: 10px; margin: 6px 0; }
.dist-row b { width: 16px; }
.dist-bar { flex: 1; background: var(--t-surface-alt); border-radius: 4px; height: 14px; }
.dist-bar > div { height: 100%; border-radius: 4px; }
/* «Хвосты» — шестая карточка сетки: в пять колонок не встаёт и переносилась одна
   узким столбиком (руководитель с подчинёнными) — занимает строку целиком */
.tails-card { border-color: var(--t-danger-tint); grid-column: 1 / -1; }
.tail-row { display: flex; align-items: center; gap: 8px; padding: 3px 0; flex-wrap: wrap; }
.tail-name { min-width: 160px; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
/* узкий экран (openspec: adaptive-layout): селект цикла занимает доступную ширину,
   а не фиксированные 260 px (инлайн min-width перебивается важно) */
@media (max-width: 800px) {
  /* длинное имя цикла в подписи селекта растягивало его шире экрана (e2e 20.12): селект —
     не шире строки, подпись усекается многоточием */
  .head-actions { flex-wrap: wrap; min-width: 0; max-width: 100%; }
  .head-actions :deep(.p-select) { min-width: min(100%, 260px) !important; max-width: 100%; }
}
</style>
