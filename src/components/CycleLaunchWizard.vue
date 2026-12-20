<template>
  <!-- Мастер запуска цикла (/admin/cycle-launch/new?draft=N): «Состав» → «Проверка» →
       «Настройка» → «Запуск». Черновик создаётся при входе и живёт на сервере:
       автосохранение каждой правки (дебаунс + сброс перед уходом), состояние видно,
       возврат по /new?draft=ID и «Продолжить» из списка. Кнопки ступеней называют
       цель; вперёд нельзя, пока не выполнено условие ступени. Ссылки из черновика —
       в соседней вкладке: контекст не теряется -->
  <div class="wizard" data-testid="cycle-launch-wizard">
    <h2 style="margin:0 0 4px">Новый цикл ревью</h2>
    <div class="draft-state" data-testid="cl-save-state" :class="{ 'save-error': saveState === 'error' }">
      {{ saveLabel }}
    </div>

    <!-- номер ступени — value (PrimeVue печатает его в бейдже, память
         primevue-stepper-gotchas): служебный ключ живёт рядом, не в value -->
    <Stepper :value="stepNum" class="wizard-steps" data-testid="cl-steps" @update:value="goTo">
      <StepList>
        <Step :value="1" :disabled="!canOpen('composition')">Состав</Step>
        <Step :value="2" :disabled="!canOpen('check')">Проверка</Step>
        <Step :value="3" :disabled="!canOpen('settings')">Настройка</Step>
        <Step :value="4" :disabled="!canOpen('launch')">Запуск</Step>
      </StepList>
      <StepPanels>
        <!-- 1. Состав: фильтры (пересекаются; подразделение — с потомками), поиск по
             ФИО — по таблице; состав и «Не включены» — подвкладками (одна таблица
             на экране), вкладка — в адресе страницы -->
        <StepPanel :value="1">
          <section class="card" data-testid="cl-step-composition">
            <div class="filters">
              <OrgUnitTreeSelect v-model="orgUnitId" testid="cl-filter-unit" />
              <Select v-model="functionalGroup" :options="groupOptions" option-label="label"
                      option-value="value" placeholder="Функциональная группа" show-clear
                      size="small" class="f-field" data-testid="cl-filter-group" />
              <Select v-model="grade" :options="gradeOptions" option-label="label"
                      option-value="value" placeholder="Грейд" show-clear size="small"
                      class="f-field" data-testid="cl-filter-grade" />
              <Select v-model="positionId" :options="positionOptions" option-label="label"
                      option-value="value" placeholder="Должность" show-clear size="small"
                      class="f-field" data-testid="cl-filter-position" />
            </div>
            <p class="muted small" style="margin:6px 0 10px">
              Без фильтров в состав входят все активные сотрудники; условия пересекаются,
              подразделение — вместе с вложенными. Состав меняется фильтрами и поимённым
              добавлением; исключённые — на вкладке «Не включены».
            </p>
            <!-- справочники не загрузились — состояние честное: фильтры пусты, имена
                 без справочника номером; тоста нет — ошибку API уже тостит канал -->
            <p v-if="filtersFailed" class="muted small" data-testid="cl-filters-failed" style="margin:0 0 10px">
              Справочники фильтров не загрузились — фильтры недоступны, состав показан целиком.
            </p>
            <Tabs :value="compTab" @update:value="switchTab">
              <TabList>
                <Tab value="composition" data-testid="cl-tab-composition">
                  Состав{{ preview ? ` (${preview.total})` : '' }}</Tab>
                <Tab value="excluded" data-testid="cl-tab-excluded">
                  Не включены ({{ excluded.length }})</Tab>
              </TabList>
              <TabPanels>
                <TabPanel value="composition">
                  <AppTable :value="preview?.rows || []" row-key="employee_id" size="small"
                            table-testid="cl-rows" :loading="busy" lazy :rows="PAGE"
                            :paginator="(preview?.total ?? 0) > PAGE"
                            :total-records="preview?.total ?? 0" :total="preview?.total ?? 0"
                            :first="(page - 1) * PAGE" :load-all="loadAll" @page="onPage"
                            empty-text="Состав пуст — измените фильтры или добавьте сотрудника поимённо">
                    <template #filters>
                      <span class="f-search">
                        <i class="pi pi-search" />
                        <InputText v-model="q" placeholder="Поиск по ФИО" size="small" class="w100"
                                   data-testid="cl-q" />
                      </span>
                      <Button icon="pi pi-plus" label="Добавить сотрудника" outlined size="small"
                              severity="secondary" data-testid="cl-add" @click="openAddDialog" />
                    </template>
                    <Column header="Сотрудник" style="min-width: 220px">
                      <template #body="{ data: r }">
                        <!-- ссылки из черновика — в соседней вкладке: контекст не теряется;
                             адрес строит роутер (hash-режим): строка «/staff/<id>» делала полную
                             перезагрузку без hash и уводила на дашборд (линт L6) -->
                        <RouterLink :to="`/staff/${r.employee_id}`" target="_blank" rel="noopener" class="ulink">
                          <b>{{ r.name }}</b></RouterLink>
                      </template>
                    </Column>
                    <Column header="Подразделение" style="min-width: 160px">
                      <template #body="{ data: r }">{{ r.org_unit || '—' }}</template>
                    </Column>
                    <Column header="Грейд" style="width: 100px">
                      <template #body="{ data: r }">{{ r.grade || '—' }}</template>
                    </Column>
                    <Column header="Должность" style="min-width: 140px">
                      <template #body="{ data: r }">{{ r.position || '—' }}</template>
                    </Column>
                    <Column header="Линейный руководитель" style="min-width: 170px">
                      <template #body="{ data: r }">
                        <span v-if="r.manager" class="ulink-plain">{{ r.manager.name }}</span>
                        <span v-else class="missing" v-tooltip.top="'Нет линейного руководителя — проверка подскажет'">нет роли</span>
                      </template>
                    </Column>
                    <Column header="Функциональный руководитель" style="min-width: 170px">
                      <template #body="{ data: r }">{{ r.functional_manager?.name || '—' }}</template>
                    </Column>
                    <Column header="Пиры" style="width: 80px">
                      <template #body="{ data: r }">
                        <span :class="{ 'missing': r.peer_count === 0 }"
                              v-tooltip.top="r.peer_count === 0 ? 'Пиров в команде нет — предупреждение проверки' : ''">{{ r.peer_count }}</span>
                      </template>
                    </Column>
                    <Column header="Оценивающие по типам" style="min-width: 240px">
                      <template #body="{ data: r }">
                        <div v-for="t in r.executors" :key="t.type_code" class="exec-line">
                          <span class="type-name">{{ t.type_code }}:</span>
                          <template v-if="t.executors.length">{{ t.executors.map((e: { id: number; name: string }) => e.name).join(', ') }}</template>
                          <span v-else class="missing" v-tooltip.top="'Нет ответственного по типу — проверка подскажет'">нет роли</span>
                        </div>
                        <span v-if="!r.executors.length" class="muted">—</span>
                      </template>
                    </Column>
                    <Column header="Действия" style="width: 96px" frozen align-frozen="right">
                      <template #body="{ data: r }">
                        <Button icon="pi pi-minus-circle" text rounded size="small" severity="warning"
                                aria-label="Исключить" v-tooltip.top="'Исключить из состава с причиной'"
                                :data-testid="`cl-exclude-${r.employee_id}`" @click="exclude(r)" />
                      </template>
                    </Column>
                  </AppTable>
                </TabPanel>
                <!-- «Не включены»: исключённые с причинами; «Вернуть» снимает причину -->
                <TabPanel value="excluded">
                  <p class="muted small" style="margin:0 0 10px">
                    Исключённые из состава с причиной. «Вернуть» возвращает сотрудника
                    в состав — фильтры при этом не меняются.
                  </p>
                  <!-- фильтры в блоке таблицы (Т2): Сотрудник — поиск, Причина — выбором -->
                  <AppTable :value="filteredExcluded" row-key="employee_id" size="small"
                            table-testid="cl-excluded-rows"
                            empty-text="Исключённых нет — вся выборка в составе">
                    <template #filters>
                      <span class="f-search">
                        <i class="pi pi-search" />
                        <InputText v-model="exQ" placeholder="Поиск по ФИО" size="small" class="w100"
                                   data-testid="cl-excluded-q" />
                      </span>
                      <Select v-if="exReasonOptions.length" v-model="exReason" :options="exReasonOptions" show-clear
                              placeholder="Причина" size="small" class="f-field"
                              data-testid="cl-excluded-reason-filter" />
                    </template>
                    <Column header="Сотрудник" style="min-width: 220px">
                      <template #body="{ data: r }"><b>{{ r.name }}</b></template>
                    </Column>
                    <Column header="Причина" style="min-width: 240px">
                      <template #body="{ data: r }">{{ r.reason || '—' }}</template>
                    </Column>
                    <Column header="Действия" style="width: 96px" frozen align-frozen="right">
                      <template #body="{ data: r }">
                        <Button icon="pi pi-undo" text rounded size="small" aria-label="Вернуть"
                                v-tooltip.top="'Вернуть в состав'" :data-testid="`cl-return-${r.employee_id}`"
                                @click="includeBack(r)" />
                      </template>
                    </Column>
                  </AppTable>
                </TabPanel>
              </TabPanels>
            </Tabs>
            <div class="filters footer">
              <span class="grow" />
              <Button icon="pi pi-arrow-right" label="К проверке" :disabled="compositionCount === 0"
                      data-testid="cl-to-check" @click="goToKey('check')" />
            </div>
            <p v-if="compositionCount === 0" class="muted small" style="margin:4px 0 0">
              Состав пуст — к проверке перейти нельзя: добавьте сотрудника или измените фильтры.
            </p>
          </section>
        </StepPanel>

        <!-- 2. Проверка: блокирующие — красными блоками (число, поимённо, куда идти
             чинить), предупреждения — отдельными блоками со свёрнутым списком -->
        <StepPanel :value="2">
          <section class="card" data-testid="cl-step-check">
            <p v-if="checkBusy && !checkReport" class="muted small">Проверяем состав…</p>
            <template v-else-if="checkReport">
              <div v-for="issue in checkReport.blocking" :key="issue.code + issue.employee_ids.join()"
                   class="issue issue-blocking" data-testid="cl-blocking">
                <div class="issue-text">{{ issue.text }}</div>
                <div class="issue-people">
                  <template v-for="id in issue.employee_ids" :key="id">
                    <RouterLink :to="`/staff/${id}`" target="_blank" rel="noopener" class="ulink">{{ nameOf(id) }}</RouterLink>{{ ' ' }}
                  </template>
                </div>
                <div class="muted small">
                  <template v-if="issue.code === 'no_manager'">Чинить в карточке сотрудника: назначить руководителя.</template>
                  <template v-else-if="issue.code === 'no_executors'">
                    Чинить в реестре ответственных:
                    <RouterLink to="/admin/assessors" target="_blank" rel="noopener" class="ulink">Оценивающие →</RouterLink>
                  </template>
                </div>
              </div>
              <div v-for="issue in checkReport.warnings" :key="issue.code"
                   class="issue issue-warning" data-testid="cl-warning">
                <div class="issue-text">{{ issue.text }}</div>
                <details class="issue-details">
                  <summary class="muted small">Сотрудники ({{ issue.count }})</summary>
                  <div class="issue-people">
                    <template v-for="id in issue.employee_ids" :key="id">
                      <RouterLink :to="`/staff/${id}`" target="_blank" rel="noopener" class="ulink">{{ nameOf(id) }}</RouterLink>{{ ' ' }}
                    </template>
                  </div>
                </details>
              </div>
              <p v-if="!checkReport.blocking.length && !checkReport.warnings.length"
                 class="state-ok" data-testid="cl-check-clean">
                Проблем нет: у каждого есть руководитель, оценивающие по типам и пиры.
              </p>
            </template>
            <div class="filters footer">
              <Button icon="pi pi-arrow-left" label="К составу" text data-testid="cl-to-composition"
                      @click="goToKey('composition')" />
              <span class="grow" />
              <Button icon="pi pi-arrow-right" label="К настройке"
                      :disabled="blockingCount > 0 || !checkReport" data-testid="cl-to-settings"
                      @click="goToKey('settings')" />
            </div>
            <p v-if="blockingCount > 0" class="muted small" style="margin:4px 0 0" data-testid="cl-blocking-note">
              К настройке нельзя перейти, пока есть блокирующие проблемы: {{ blockingCount }}.
              Сотрудника либо чинят (данные), либо исключают с причиной на ступени «Состав».
            </p>
          </section>
        </StepPanel>

        <!-- 3. Настройка: имя (уникальность проверяет сервер — 409 у поля), период,
             дедлайны стадий, предыдущий цикл; проверка формы — на отправке -->
        <StepPanel :value="3">
          <section class="card" data-testid="cl-step-settings">
            <div class="form">
              <label class="form-label" for="cl-name">Название цикла
                <InputText id="cl-name" v-model="settings.name" placeholder="Например: H1 2027"
                           class="w100" data-testid="cl-name" />
                <span v-if="errors.name" class="field-error" data-testid="cl-name-error">{{ errors.name }}</span>
              </label>
              <div class="form-row">
                <label class="form-label" for="cl-period-start">Период — начало
                  <DatePicker input-id="cl-period-start" v-model="periodStart" date-format="yy-mm-dd"
                              placeholder="не задан" data-testid="cl-period-start" />
                </label>
                <label class="form-label" for="cl-period-end">Период — конец
                  <DatePicker input-id="cl-period-end" v-model="periodEnd" date-format="yy-mm-dd"
                              placeholder="не задан" data-testid="cl-period-end" />
                </label>
                <span v-if="errors.period" class="field-error" data-testid="cl-period-error">{{ errors.period }}</span>
              </div>
              <div class="form-row">
                <label v-for="s in DEADLINE_STAGES" :key="s.key" class="form-label" :for="`cl-deadline-${s.key}`">
                  Дедлайн: {{ s.label }}
                  <DatePicker :input-id="`cl-deadline-${s.key}`" v-model="deadlines[s.key]"
                              date-format="yy-mm-dd" placeholder="не задан"
                              :data-testid="`cl-deadline-${s.key}`" />
                </label>
              </div>
              <label class="form-label" for="cl-prev">Предыдущий цикл
                <Select id="cl-prev" v-model="settings.prevCycleId" :options="cycleOptions"
                        option-label="label" option-value="value" placeholder="нет" show-clear
                        filter data-testid="cl-prev" />
              </label>
            </div>
            <!-- отказ запуска, кроме 409 (там своё место у полей): причина сервера —
                 у блока настроек, тост причина уже показала глобальным каналом -->
            <p v-if="launchError" class="field-error" data-testid="cl-launch-error">{{ launchError }}</p>
            <div class="filters footer">
              <Button icon="pi pi-arrow-left" label="К проверке" text data-testid="cl-back-check"
                      @click="goToKey('check')" />
              <span class="grow" />
              <Button icon="pi pi-arrow-right" label="К обзору запуска" data-testid="cl-to-launch"
                      @click="submitSettings" />
            </div>
          </section>
        </StepPanel>

        <!-- 4. Запуск: обзор настроек и состава, результат проверки; главная кнопка —
             модалка с именем и числами, затем карточка запуска -->
        <StepPanel :value="4">
          <section class="card" data-testid="cl-step-launch">
            <div class="settings-grid">
              <div><span class="label">Название</span><b data-testid="cl-review-name">{{ settings.name.trim() || '—' }}</b></div>
              <div><span class="label">Период</span>{{ periodText }}</div>
              <div><span class="label">Состав</span>
                <span data-testid="cl-review-composition">{{ compositionCount }} (вне состава — {{ preview?.out_of_scope ?? 0 }},
                  исключено — {{ excluded.length }})</span></div>
              <div><span class="label">Проверка</span>
                <span data-testid="cl-review-check">блокирующих — {{ blockingCount }}, предупреждений — {{ warningCount }}</span></div>
            </div>
            <div class="deadlines">
              <div v-for="(d, s) in deadlineIso" :key="s" class="muted small">
                {{ DEADLINE_STAGES.find((x) => x.key === s)?.label || s }}: до {{ d }}
              </div>
              <span v-if="!Object.keys(deadlineIso).length" class="muted small">дедлайны стадий не заданы</span>
            </div>
            <div class="filters footer">
              <Button icon="pi pi-arrow-left" label="К настройке" text data-testid="cl-back-settings"
                      @click="goToKey('settings')" />
              <span class="grow" />
              <Button icon="pi pi-play" label="Запустить цикл" severity="success" :loading="busy"
                      :disabled="blockingCount > 0" data-testid="cl-launch" @click="doLaunch" />
            </div>
          </section>
        </StepPanel>
      </StepPanels>
    </Stepper>

    <!-- добавление поимённо вне фильтров: кандидаты — активные вне состава -->
    <DraftAddEmployeeDialog v-model:visible="addDialogVisible" :employees="employees"
                            :draft-ids="draftKnownIds" :skipped="[]" :loading="false"
                            :busy="busy" @add="addEmployee" />
  </div>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import DraftAddEmployeeDialog from './DraftAddEmployeeDialog.vue'
import OrgUnitTreeSelect from './OrgUnitTreeSelect.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import DatePicker from 'primevue/datepicker'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Step from 'primevue/step'
import StepList from 'primevue/steplist'
import StepPanel from 'primevue/steppanel'
import StepPanels from 'primevue/steppanels'
import Stepper from 'primevue/stepper'
import Tab from 'primevue/tab'
import TabList from 'primevue/tablist'
import TabPanel from 'primevue/tabpanel'
import TabPanels from 'primevue/tabpanels'
import Tabs from 'primevue/tabs'
import { useToast } from 'primevue/usetoast'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { ApiError, errMsg } from '../api/errors'
import { cycleLaunchApi, positionsApi, reviewsApi, staffApi,
         type CycleLaunchCheck, type CycleLaunchDraftBody, type CycleLaunchExcluded,
         type CycleLaunchPreview, type CycleLaunchPreviewRow, type CycleLaunchSettings, type Employee } from '../api/endpoints'
import { localDate, localIsoDate } from '../domain/date'
import { DEADLINE_STAGES, launchTitle } from '../domain/cycleLaunch'
import { employeesWord } from '../domain/plural'
import { useAppConfirm } from '../composables/useAppConfirm'
import { usePageLabel } from '../composables/usePageLabel'

const router = useRouter()
const route = useRoute()
const toast = useToast()
const confirmDialog = useAppConfirm()
const pageLabel = usePageLabel()

// --- ступени: value Stepper — номер, ключ — состояние мастера ---
type StepKey = 'composition' | 'check' | 'settings' | 'launch'
const STEP_ORDER: StepKey[] = ['composition', 'check', 'settings', 'launch']
const step = ref<StepKey>('composition')
const stepNum = computed(() => STEP_ORDER.indexOf(step.value) + 1)
const indexOf = (key: StepKey) => STEP_ORDER.indexOf(key)

/** условие ступени выполнено? вперёд — только по цепочке: состав непуст →
 *  проверка без блокирующих → настройки заданы */
const canOpen = (key: StepKey) => indexOf(key) <= maxIndex.value
const maxIndex = computed(() => {
  if (compositionCount.value === 0) return indexOf('composition')
  if (!checkReport.value || blockingCount.value > 0) return indexOf('check')
  if (!settingsValid.value) return indexOf('settings')
  return indexOf('launch')
})
function goToKey(key: StepKey) {
  if (canOpen(key)) step.value = key
}
/** клик по заголовку ступени: нумерация — value Stepper (память stepper-gotchas) */
function goTo(value: string | number) {
  const key = STEP_ORDER[Number(value) - 1]
  if (key) goToKey(key)
}

// --- черновик: id и состояние автосохранения (как у мастера переоценки) ---
const draftId = ref<number | null>(null)
watch(draftId, (id) => pageLabel.set(id !== null ? `Черновик #${id}` : 'Новый цикл'),
      { immediate: true })
const saveState = ref<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle')
const savedAt = ref<Date | null>(null)
const saveLabel = computed(() => {
  if (saveState.value === 'dirty' || saveState.value === 'saving') return 'Сохранение…'
  if (saveState.value === 'error') return 'Не сохранено'
  if (saveState.value === 'saved' && savedAt.value) {
    return `Сохранено в ${savedAt.value.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
  }
  return '—'
})

// --- состав: фильтры, поимённые, исключённые ---
const orgUnitId = ref<number | null>(null)
const functionalGroup = ref<string | null>(null)
const grade = ref<string | null>(null)
const positionId = ref<number | null>(null)
const q = ref('')
/** поимённые — вне фильтров; хранятся в selection.employee_ids */
const employeeIds = ref<number[]>([])
/** исключённые с причинами — источник: ответ preview (excluded_rows) */
const excluded = ref<CycleLaunchExcluded[]>([])

const preview = ref<CycleLaunchPreview | null>(null)
const busy = ref(false)
const page = ref(1)
const PAGE = 50

const compositionCount = computed(() => preview.value?.total ?? 0)
const excludedRows = computed(() => (preview.value?.excluded_rows || [])
  .map((r) => ({ ...r, name: nameOf(r.employee_id) })))

// --- фильтры «Не включены» (Т2, клиентские): поиск по ФИО, причина — выбором ---
const exQ = ref('')
const exReason = ref<string | null>(null)
const exReasonOptions = computed(() =>
  [...new Set(excludedRows.value.map((r) => r.reason).filter((v): v is string => !!v))]
    .sort((a, b) => a.localeCompare(b, 'ru')))
const filteredExcluded = computed(() => {
  const s = exQ.value.trim().toLowerCase()
  return excludedRows.value.filter((r) =>
    (!exReason.value || r.reason === exReason.value)
    && (!s || r.name.toLowerCase().includes(s)))
})

// --- настройки будущего цикла ---
const settings = ref<{ name: string; prevCycleId: number | null }>({ name: '', prevCycleId: null })
const periodStart = ref<Date | null>(null)
const periodEnd = ref<Date | null>(null)
const deadlines = ref<Record<string, Date | null>>(
  Object.fromEntries(DEADLINE_STAGES.map((s) => [s.key, null])))
const deadlineIso = computed(() => Object.fromEntries(Object.entries(deadlines.value)
  .filter(([, d]) => d).map(([k, d]) => [k, d ? localIsoDate(d) : ''])))
const errors = ref<{ name: string; period: string }>({ name: '', period: '' })
/** отказ запуска (кроме 409) — причина сервера у блока настроек */
const launchError = ref('')
/** период либо не задан, либо задан целиком и конец не раньше начала:
 *  полу-период и перевёрнутый — ступень «Запуск» закрыта */
const periodInvalid = computed(() => {
  const partial = (periodStart.value == null) !== (periodEnd.value == null)
  const inverted = Boolean(periodStart.value && periodEnd.value && periodStart.value > periodEnd.value)
  return partial || inverted
})
/** условие ступени «Запуск»: имя задано и период корректен (ошибки формы
 *  показывает отправка и запуск — на вводе их не печатаем) */
const settingsValid = computed(() => Boolean(settings.value.name.trim()) && !periodInvalid.value)

const periodText = computed(() => {
  const s = periodStart.value ? localIsoDate(periodStart.value) : null
  const e = periodEnd.value ? localIsoDate(periodEnd.value) : null
  if (s && e) return `${s} — ${e}`
  if (s) return `с ${s}`
  if (e) return `по ${e}`
  return 'не задан'
})

// --- проверка состава ---
const checkReport = ref<CycleLaunchCheck | null>(null)
const checkBusy = ref(false)
const blockingCount = computed(() => checkReport.value?.blocking.reduce((s, b) => s + b.count, 0) ?? 0)
const warningCount = computed(() => checkReport.value?.warnings.reduce((s, w) => s + w.count, 0) ?? 0)

/** имена сотрудников — из списка активных (для «Не включены» и отчёта проверки);
 *  не нашёлся — номером: id честнее придуманного имени */
const employees = ref<Employee[]>([])
const nameById = computed(() => new Map(employees.value.map((e) => [e.id, e.full_name])))
const nameOf = (id: number) => nameById.value.get(id) || `#${id}`

// --- справочники фильтров и «Предыдущий цикл» ---
const groupOptions = ref<{ label: string; value: string }[]>([])
const gradeOptions = ref<{ label: string; value: string }[]>([])
const positionOptions = ref<{ label: string; value: number }[]>([])
const cycleOptions = ref<{ label: string; value: number }[]>([])
/** справочники не загрузились — подсказка строкой вместо тоста (канон: ошибку API
 *  тостит только глобальный канал) */
const filtersFailed = ref(false)

/** тело черновика — целиком при каждой правке; даты — локальные ISO */
function draftBody(): CycleLaunchDraftBody {
  const sd: CycleLaunchSettings = {
    name: settings.value.name,
    period_start: periodStart.value ? localIsoDate(periodStart.value) : null,
    period_end: periodEnd.value ? localIsoDate(periodEnd.value) : null,
    stage_deadlines: Object.fromEntries(Object.entries(deadlineIso.value)) as Record<string, string>,
    prev_cycle_id: settings.value.prevCycleId,
  }
  return {
    selection: {
      org_unit_ids: orgUnitId.value ? [orgUnitId.value] : [],
      functional_groups: functionalGroup.value ? [functionalGroup.value] : [],
      grades: grade.value ? [grade.value] : [],
      position_ids: positionId.value ? [positionId.value] : [],
      employee_ids: [...employeeIds.value],
    },
    excluded: excluded.value.map((x) => ({ employee_id: x.employee_id, reason: x.reason })),
    settings: sd,
  }
}

/** предпросмотр состава: страница таблицы; исключённые перечитываются ответом */
async function runPreview() {
  busy.value = true
  try {
    const body = draftBody()
    preview.value = await cycleLaunchApi.preview({
      selection: body.selection, excluded: body.excluded,
      q: q.value.trim() || null, offset: (page.value - 1) * PAGE, limit: PAGE,
    })
    // сервер — источник списка исключённых: правки двух составителей не спорят
    excluded.value = [...preview.value.excluded_rows].sort((a, b) => a.employee_id - b.employee_id)
  } catch { /* raise уже показал ошибку */ } finally {
    busy.value = false
  }
}

/** «Скачать таблицу»: весь состав под фильтрами, страница за страницей */
async function loadAll(): Promise<object[]> {
  const body = draftBody()
  const first = await cycleLaunchApi.preview({ selection: body.selection, excluded: body.excluded,
                                               offset: 0, limit: 200 })
  const out: object[] = [...first.rows]
  for (let offset = 200; offset < first.total; offset += 200) {
    const next = await cycleLaunchApi.preview({ selection: body.selection, excluded: body.excluded,
                                               offset, limit: 200 })
    out.push(...next.rows)
  }
  return out
}

function onPage(e: { page: number }) {
  page.value = e.page + 1
  void runPreview()
}

// --- автосохранение: дебаунс правок, уход дожидается (по образцу мастера переоценки) ---
let saveTimer: ReturnType<typeof setTimeout> | undefined
let saveChain: Promise<void> = Promise.resolve()
const dirty = ref(false)
let restoring = false

function scheduleSave() {
  if (restoring) return
  dirty.value = true
  saveState.value = 'dirty'
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => { void flushSave() }, 600)
}

async function flushSave(): Promise<void> {
  clearTimeout(saveTimer)
  const run = async () => {
    if (!dirty.value) return
    saveState.value = 'saving'
    const body = draftBody()
    try {
      if (draftId.value === null) {
        const id = (await cycleLaunchApi.createDraft(body)).id
        draftId.value = id
        // адрес называет черновик: перезагрузка открывает его же
        await router.replace({ query: { ...route.query, draft: String(id) } })
      } else {
        await cycleLaunchApi.saveDraft(draftId.value, body)
      }
      dirty.value = false
      saveState.value = 'saved'
      savedAt.value = new Date()
    } catch {
      // raise уже показал ошибку; индикатор честно говорит «Не сохранено»
      saveState.value = 'error'
    }
  }
  saveChain = saveChain.then(run, run)
  await saveChain
}

// уход из мастера (включая крошку «Запуски циклов») дожидается сохранения
onBeforeRouteLeave(async () => { await flushSave() })
function onBeforeUnload() { void flushSave() }
onMounted(() => window.addEventListener('beforeunload', onBeforeUnload))
onUnmounted(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  clearTimeout(saveTimer)
  clearTimeout(qDebounce)
})

// правки состава/настроек — сохранение и свежий предпросмотр (поиск — без записи,
// только таблица): условия пересекаются, счётчик состава обновляется сразу.
// Состав изменился — прежний отчёт проверки устарел: ступень «Настройка»
// закрывается, пока проверка не пройдена заново
watch([orgUnitId, functionalGroup, grade, positionId, employeeIds], () => {
  if (restoring) return
  page.value = 1
  checkReport.value = null
  scheduleSave()
  void runPreview()
})
watch([settings, periodStart, periodEnd, deadlines], () => {
  scheduleSave()
}, { deep: true })
watch(settings, () => { errors.value = { name: '', period: '' } }, { deep: true })

// поиск по ФИО — по таблице, состав не меняет: без сохранения
let qDebounce: ReturnType<typeof setTimeout> | undefined
watch(q, () => {
  clearTimeout(qDebounce)
  qDebounce = setTimeout(() => { page.value = 1; void runPreview() }, 300)
})

// подвкладка состава — в адресе страницы (?tab=)
const compTab = ref<'composition' | 'excluded'>('composition')
watch(() => route.query.tab, (t) => {
  compTab.value = t === 'excluded' ? 'excluded' : 'composition'
}, { immediate: true })
function switchTab(v: string | number) {
  const next = v === 'excluded' ? 'excluded' : 'composition'
  if (compTab.value !== next) {
    compTab.value = next
    void router.replace({ query: { ...route.query, tab: next === 'composition' ? undefined : next } })
  }
}

// проверка состава — на входе в ступень и перед обзором запуска (свежие числа)
watch(step, (s) => {
  if (s === 'check' || s === 'launch') void runCheck()
})

async function runCheck() {
  checkBusy.value = true
  try {
    const body = draftBody()
    checkReport.value = await cycleLaunchApi.check({ selection: body.selection, excluded: body.excluded })
  } catch { /* raise уже показал ошибку */ } finally {
    checkBusy.value = false
  }
}

// --- исключить / вернуть / добавить ---
async function exclude(r: CycleLaunchPreviewRow) {
  const reason = await confirmDialog.ask({
    header: `Исключить ${r.name} из состава?`,
    message: 'Кого: сотрудник не войдёт в состав цикла и не получит заданий'
      + '\nПричина останется видимой на вкладке «Не включены».',
    inputLabel: 'Причина', inputPlaceholder: 'например: новичок, меньше трёх месяцев',
    okLabel: 'Исключить',
  })
  if (reason === null) return
  excluded.value = [...excluded.value, { employee_id: r.employee_id, reason }]
  page.value = 1
  scheduleSave()
  await runPreview()
}

function includeBack(x: { employee_id: number }) {
  excluded.value = excluded.value.filter((e) => e.employee_id !== x.employee_id)
  page.value = 1
  scheduleSave()
  void runPreview()
}

const addDialogVisible = ref(false)
/** кандидаты — вне состава: id всего состава из предпросмотра (composition_ids,
 *  поиск их не сужает) — «уже в составе» не предлагается и на дальнейших страницах */
const draftKnownIds = computed(() => preview.value?.composition_ids ?? [])
function openAddDialog() { addDialogVisible.value = true }
function addEmployee(id: number) {
  if (!id || employeeIds.value.includes(id)) return
  employeeIds.value = [...employeeIds.value, id]
}

// --- настройка: проверка формы на отправке; ошибки — у полей ---
function submitSettings() {
  const name = settings.value.name.trim()
  if (!name) {
    errors.value = { name: 'Задайте название цикла', period: '' }
    return
  }
  if (periodInvalid.value) {
    errors.value = { name: '', period: 'Период задан наполовину или окончание раньше начала — исправьте период' }
    return
  }
  errors.value = { name: '', period: '' }
  launchError.value = ''
  goToKey('launch')
}

// --- запуск ---
async function doLaunch() {
  if (draftId.value === null) return
  // страховка перед отправкой: гейт ступени мог уступить устаревшему состоянию
  if (!settingsValid.value) {
    errors.value = { name: settings.value.name.trim() ? '' : 'Задайте название цикла',
                     period: periodInvalid.value ? 'Период задан наполовину или окончание раньше начала — исправьте период' : '' }
    step.value = 'settings'
    return
  }
  const count = compositionCount.value
  const out = preview.value?.out_of_scope ?? 0
  const ok = await confirmDialog.ask({
    header: 'Запустить цикл?',
    message: `Что: цикл «${settings.value.name.trim()}»`
      + `\nКого: ${count} ${employeesWord(count)} в составе получат уведомление о запущенном цикле`
      + `\nВне состава: ${out} — будут исключены из цикла с пометкой «вне состава запуска»`
      + '\nЗапущенный черновик редактировать нельзя.',
    okLabel: 'Запустить цикл',
  })
  if (ok === null) return
  busy.value = true
  launchError.value = ''
  try {
    // последняя правка уходит до запуска: конвертируется актуальный черновик
    await flushSave()
    if (saveState.value === 'error') return
    const res = await cycleLaunchApi.launch(draftId.value)
    toast.add({ severity: 'success', summary: `Цикл «${settings.value.name.trim()}» запущен`, life: 4000 })
    // черновик сконвертирован — незачем сохранять его при уходе на карточку
    clearTimeout(saveTimer)
    dirty.value = false
    draftId.value = null
    await router.replace(`/admin/cycle-launch/${res.launch_id}`)
  } catch (e) {
    // 409 — либо дубль имени (у поля имени, на «Настройке»), либо состав перестал
    // проходить проверку (сервер повторяет её) — ступень «Проверка» со свежим отчётом
    if (e instanceof ApiError && e.status === 409) {
      await runCheck()
      if (blockingCount.value > 0) step.value = 'check'
      else {
        errors.value = { name: errMsg(e), period: '' }
        step.value = 'settings'
      }
    } else if (e instanceof ApiError) {
      // прочий отказ запуска (например, перепроверка периода на сервере):
      // причина — у блока настроек, тост уже показал глобальный канал
      launchError.value = errMsg(e)
      step.value = 'settings'
    }
  } finally {
    busy.value = false
  }
}

// --- возобновление черновика (?draft=ID): поля из сохранённого, правки на месте
//     не помечаются; состав пересчитывается по актуальным данным ---
async function resumeDraft(id: number) {
  busy.value = true
  restoring = true
  try {
    const card = await cycleLaunchApi.card(id)
    if (card.status !== 'draft') {
      // уже запущен — мастер не правит запуски, открываем карточку
      await router.replace(`/admin/cycle-launch/${id}`)
      return
    }
    draftId.value = id
    const sel = card.params.selection
    orgUnitId.value = sel.org_unit_ids[0] ?? null
    functionalGroup.value = sel.functional_groups[0] ?? null
    grade.value = sel.grades[0] ?? null
    positionId.value = sel.position_ids[0] ?? null
    employeeIds.value = [...sel.employee_ids]
    excluded.value = [...card.params.excluded].sort((a, b) => a.employee_id - b.employee_id)
    settings.value = { name: card.params.settings.name || '', prevCycleId: card.params.settings.prev_cycle_id }
    periodStart.value = card.params.settings.period_start ? localDate(card.params.settings.period_start) : null
    periodEnd.value = card.params.settings.period_end ? localDate(card.params.settings.period_end) : null
    const savedDeadlines = card.params.settings.stage_deadlines || {}
    deadlines.value = Object.fromEntries(DEADLINE_STAGES.map((s) =>
      [s.key, savedDeadlines[s.key] ? localDate(String(savedDeadlines[s.key])) : null]))
    page.value = 1
    await runPreview()
  } catch { /* raise уже показал ошибку; остаёмся на пустом составе */ } finally {
    restoring = false
    busy.value = false
  }
}

// --- новый черновик при входе на /new без ?draft: адрес сразу называет его ---
async function createNewDraft() {
  try {
    saveState.value = 'saving'
    const id = (await cycleLaunchApi.createDraft(draftBody())).id
    draftId.value = id
    dirty.value = false
    saveState.value = 'saved'
    savedAt.value = new Date()
    await router.replace({ query: { ...route.query, draft: String(id) } })
  } catch {
    // не создался — следующая правка повторит создание (draftId остаётся null)
    saveState.value = 'error'
  }
  // без фильтров состав — все активные: он виден сразу, счётчик и таблица честные
  await runPreview()
}

// --- смена черновика без перемонтирования (панели админки не размонтируются):
//     «Продолжить» другого черновика и повторный «Создать цикл» по адресу ?draft=…
//     сбрасывают мастера; отложенные правки прежде ухода дожидается ПРЕЖНИЙ черновик,
//     в новый они не уходят
let entered = false
watch(() => route.query.draft, async (next) => {
  if (!entered) return
  const id = Number(next) || null
  if (id === draftId.value) return // собственный replace после создания/возобновления
  clearTimeout(saveTimer)
  await flushSave() // накопленное — прежнему черновику, тело собрано до сброса
  dirty.value = false
  draftId.value = null
  saveState.value = 'idle'
  savedAt.value = null
  launchError.value = ''
  errors.value = { name: '', period: '' }
  step.value = 'composition'
  checkReport.value = null
  preview.value = null
  page.value = 1
  orgUnitId.value = null
  functionalGroup.value = null
  grade.value = null
  positionId.value = null
  q.value = ''
  employeeIds.value = []
  excluded.value = []
  settings.value = { name: '', prevCycleId: null }
  periodStart.value = null
  periodEnd.value = null
  deadlines.value = Object.fromEntries(DEADLINE_STAGES.map((s) => [s.key, null]))
  if (id) await resumeDraft(id)
  else await createNewDraft()
})

onMounted(async () => {
  try {
    const [emps, positions, cycles] = await Promise.all([
      staffApi.listEmployees({ active: true }),
      positionsApi.list().catch(() => []),
      reviewsApi.cycles().catch(() => []),
    ])
    employees.value = emps
    groupOptions.value = [...new Set(emps.map((e) => e.functional_group).filter(Boolean))]
      .sort((a, b) => (a as string).localeCompare(b as string, 'ru'))
      .map((g) => ({ label: g as string, value: g as string }))
    gradeOptions.value = [...new Set(emps.map((e) => e.grade).filter(Boolean))]
      .sort((a, b) => (a as string).localeCompare(b as string, 'ru'))
      .map((g) => ({ label: g as string, value: g as string }))
    positionOptions.value = positions
      .map((p) => ({ label: p.name, value: p.id }))
      .sort((a, b) => a.label.localeCompare(b.label, 'ru'))
    cycleOptions.value = cycles.map((c) => ({ label: c.name, value: c.id }))
  } catch {
    // тоста нет: отказ API уже тостит глобальный канал; состояние честное —
    // фильтры пусты, имена без справочника — номером
    filtersFailed.value = true
  }
  const resumeId = Number(route.query.draft)
  if (resumeId) await resumeDraft(resumeId)
  else await createNewDraft()
  entered = true
})
</script>

<style scoped>
.wizard-steps { margin-bottom: 12px; }
.draft-state { font-size: 0.82rem; color: var(--t-text-subtle); margin: -2px 0 8px; }
.save-error { color: var(--t-danger-strong); font-weight: 600; }
.card { border: 1px solid var(--t-border); border-radius: 10px; padding: var(--sp-3); background: var(--t-surface); }
.filters { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 10px; }
.filters .grow { min-width: 240px; flex: 1; }
.footer { margin: 12px 0 0; }
.w100 { width: 100%; }
.form { display: flex; flex-direction: column; gap: 14px; max-width: 720px; }
.form-label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
.form-row { display: flex; gap: 14px; flex-wrap: wrap; align-items: flex-start; }
.field-error { color: var(--t-danger-strong); font-size: 0.82rem; }
.settings-grid { display: flex; gap: 28px; flex-wrap: wrap; }
.settings-grid > div { display: flex; flex-direction: column; gap: 2px; font-size: 0.9rem; }
.label { font-size: 0.78rem; color: var(--t-text-subtle); }
.deadlines { display: flex; gap: 14px; flex-wrap: wrap; margin-top: 8px; }
.issue { border-radius: 10px; padding: var(--sp-3); margin-bottom: 10px; }
.issue-blocking { border: 1px solid var(--t-danger-tint); background: var(--t-danger-tint, var(--t-surface-alt)); }
.issue-warning { border: 1px solid var(--t-warn-band-2); background: var(--t-warn-tint); }
.issue-text { font-weight: 600; margin-bottom: 4px; }
.issue-warning .issue-text { font-weight: 500; }
.issue-people { margin: 2px 0; }
.issue-details { margin-top: 4px; }
.exec-line { display: flex; gap: 6px; align-items: baseline; margin: 2px 0; }
.type-name { min-width: 60px; font-size: 0.85rem; color: var(--t-text-subtle); }
.missing { color: var(--t-warn-strong); font-style: italic; }
.state-ok { color: var(--t-success-strong); font-weight: 600; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.ulink-plain { color: var(--t-text-2); }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>
