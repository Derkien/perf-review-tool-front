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
            <p class="muted small" style="margin:0 0 10px">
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
                  <AppTable attention-exempt="состав: состав черновика цикла — правят до запуска, у строки нет состояния «закрыто»"
                            :value="preview?.rows || []" row-key="employee_id" size="small"
                            table-testid="cl-rows" :loading="busy" lazy :rows="PAGE"
                            :paginator="(preview?.total ?? 0) > PAGE"
                            :total-records="preview?.total ?? 0" :total="preview?.total ?? 0"
                            :first="(page - 1) * PAGE" :load-all="loadAll" @page="onPage"
                            empty-text="Состав пуст — измените фильтры или добавьте сотрудника поимённо">
                    <!-- фильтры состава живут в блоке фильтров своей таблицы и только
                         там (Т3): те же контролы, та же семантика — условия отбора
                         пишутся в черновик -->
                    <template #filters>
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
                        <!-- люди в строке — ссылки на карточки (Н5), соседняя вкладка -->
                        <RouterLink v-if="r.manager" :to="`/staff/${r.manager.id}`" target="_blank"
                                    rel="noopener" class="ulink">{{ r.manager.name }}</RouterLink>
                        <span v-else class="missing" v-tooltip.top="'Нет линейного руководителя — проверка подскажет'">нет роли</span>
                      </template>
                    </Column>
                    <Column header="Функциональный руководитель" style="min-width: 170px">
                      <template #body="{ data: r }">
                        <RouterLink v-if="r.functional_manager" :to="`/staff/${r.functional_manager.id}`"
                                    target="_blank" rel="noopener" class="ulink">
                          {{ r.functional_manager.name }}</RouterLink>
                        <span v-else>—</span>
                      </template>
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
                          <template v-if="t.executors.length">
                            <RouterLink v-for="e in t.executors" :key="e.id"
                                        :to="`/staff/${e.id}`" target="_blank" rel="noopener"
                                        class="ulink">{{ e.name }}</RouterLink>
                          </template>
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
                  <AppTable attention-exempt="состав: исключённые из черновика — список причин, строка в состав не входит и не завершается"
                            :value="filteredExcluded" row-key="employee_id" size="small"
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
                      <template #body="{ data: r }">{{ reasonLine(r) }}</template>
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
                      data-testid="cl-to-check" @click="goToKey('check', 'composition')" />
            </div>
            <p v-if="compositionCount === 0" class="muted small" style="margin:4px 0 0">
              Состав пуст — к проверке перейти нельзя: добавьте сотрудника или измените фильтры.
            </p>
          </section>
        </StepPanel>

        <!-- 2. Проверка: блокирующие — красными блоками (число, поимённо, куда идти
             чинить), у каждого имени — «Исключить» на месте: находка уходит без смены
             ступени (приказ 20.12: «быстрые экшены напротив этих проблем»).
             Предупреждение «нет пиров» — таблицей с «Сотрудники»/«Исключить»;
             «Пиры…» здесь нет — диалог пиров пишет в цикл, а цикла у черновика
             ещё нет: пиры правятся после запуска на карточке (приказ 21.12) -->
        <StepPanel :value="2">
          <section class="card" data-testid="cl-step-check">
            <p v-if="checkBusy && !checkReport" class="muted small">Проверяем состав…</p>
            <template v-else-if="checkReport">
              <div v-for="issue in checkReport.blocking" :key="issue.code + issue.employee_ids.join()"
                   class="issue issue-blocking" data-testid="cl-blocking">
                <div class="issue-text">{{ issue.text }}</div>
                <div class="issue-people">
                  <span v-for="id in issue.employee_ids" :key="id" class="person-line">
                    <RouterLink :to="`/staff/${id}`" target="_blank" rel="noopener" class="ulink">{{ nameOf(id) }}</RouterLink>
                    <Button icon="pi pi-minus-circle" text rounded size="small" severity="warning"
                            aria-label="Исключить из состава"
                            v-tooltip.top="'Исключить из состава с причиной — находка уйдёт без смены ступени'"
                            :data-testid="`cl-exclude-issue-${id}`" @click="excludeFromCheck(id)" />
                  </span>
                </div>
                <div class="muted small">
                  <template v-if="issue.code === 'no_manager'">Чинить в карточке сотрудника: назначить руководителя.</template>
                  <template v-else-if="issue.code === 'no_executors'">
                    Чинить в реестре ответственных:
                    <RouterLink to="/admin/assessors" target="_blank" rel="noopener" class="ulink">Оценивающие →</RouterLink>
                  </template>
                </div>
              </div>
              <!-- предупреждение «нет пиров» — поимённо с «Сотрудники» и «Исключить
                   из состава»; модалки пиров здесь нет: диалог пишет в цикл, а цикла
                   у черновика ещё нет (приказ 21.12: пиры — после запуска, карточка
                   цикла → «Проверка» → «Пиры…»). Строки — таблицей AppTable,
                   строка — не кнопка (Т4) -->
              <div v-for="issue in checkReport.warnings" :key="issue.code"
                   class="issue issue-warning" data-testid="cl-warning">
                <div class="issue-text">{{ issue.text }}</div>
                <!-- пояснение называет цену, когда править и цену бездействия -->
                <p v-if="issue.code === 'no_peers'" class="muted small"
                   style="margin:0 0 8px" data-testid="cl-peers-hint">
                  Анкете некому будет прийти на оценку. Пиры правятся после запуска —
                  карточка цикла, вкладка «Проверка». До отправки заданий.
                  На запуск не влияет.
                </p>
                <AppTable attention-exempt="выбор: находки предзапуска в мастере — поимённый список исправлений, читают и идут дальше"
                          :value="warningRows(issue)" row-key="id" size="small"
                          table-testid="cl-warning-rows"
                          filters-exempt="находка — короткий поимённый список исправлений, не реестр"
                          empty-text="Сотрудников в находке нет">
                  <Column header="Сотрудник" style="min-width: 220px">
                    <template #body="{ data: p }">
                      <RouterLink :to="`/staff/${p.id}`" target="_blank" rel="noopener" class="ulink">
                        <b>{{ p.name }}</b>
                      </RouterLink>
                    </template>
                  </Column>
                  <Column header="Действия" style="width: 130px" frozen align-frozen="right">
                    <template #body="{ data: p }">
                      <Button icon="pi pi-external-link" text rounded size="small"
                              aria-label="Сотрудники" v-tooltip.top="'Открыть карточку в разделе «Сотрудники» — в соседней вкладке'"
                              :data-testid="`cl-staff-${p.id}`" @click="openStaff(p)" />
                      <Button icon="pi pi-minus-circle" text rounded size="small" severity="warning"
                              aria-label="Исключить из состава"
                              v-tooltip.top="'Исключить из состава с причиной — находка уйдёт без смены ступени'"
                              :data-testid="`cl-exclude-issue-${p.id}`" @click="excludeFromCheck(p.id)" />
                    </template>
                  </Column>
                </AppTable>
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
                      @click="goToKey('settings', 'check')" />
            </div>
            <p v-if="blockingCount > 0" class="muted small" style="margin:4px 0 0" data-testid="cl-blocking-note">
              К настройке нельзя перейти, пока есть блокирующие проблемы: {{ blockingCount }}.
              Сотрудника чинят по ссылке или исключают кнопкой «Исключить» прямо здесь.
            </p>
          </section>
        </StepPanel>

        <!-- 3. Настройка: имя (уникальность проверяет сервер — 409 у поля), период,
             дедлайны стадий — все с дефолтами и валидатором (Ф1: ошибка «поле —
             причина» у поля, ввод сохраняется); «Предыдущий цикл» из формы убран
             (приказ 20.12) -->
        <StepPanel :value="3">
          <section class="card" data-testid="cl-step-settings">
            <div class="form">
              <label class="form-label" for="cl-name">Название цикла
                <InputText id="cl-name" v-model="settings.name" placeholder="Например: Ревью H1 2027"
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
                  <span v-if="errors.deadlines[s.key]" class="field-error"
                        :data-testid="`cl-deadline-${s.key}-error`">{{ errors.deadlines[s.key] }}</span>
                </label>
              </div>
              <p class="muted small" style="margin:0">
                Дедлайны идут по порядку стадий внутри периода; сервер перепроверяет
                те же правила при запуске.
              </p>
            </div>
            <!-- отказ запуска, кроме 409 (там своё место у полей): причина сервера —
                 у блока настроек списком «поле — причина», тост причина уже показала
                 глобальным каналом -->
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

    <!-- исключение (строка «Состава» и находка «Проверки») — единое окно причины (Ф6):
         пресет справочника cycle-exclude-reason обязателен, комментарий необязателен;
         то же окно, что правка состава на карточке цикла -->
    <ReasonDialog v-model:visible="excludeVisible"
                  :header="`Исключить ${excludeTarget?.name ?? ''} из состава?`"
                  dict-code="cycle-exclude-reason" confirm-label="Исключить"
                  test-id="cl-exclude-reason" @confirm="confirmExclude">
      <p class="muted" style="margin:0">
        Кого: сотрудник не войдёт в состав цикла и не получит заданий.
        Причина останется видимой на вкладке «Не включены».
      </p>
    </ReasonDialog>
  </div>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import DraftAddEmployeeDialog from './DraftAddEmployeeDialog.vue'
import ReasonDialog from './ReasonDialog.vue'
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
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter,
         type RouteLocationNormalized } from 'vue-router'
import { ApiError, errMsg } from '../api/errors'
import { cycleLaunchApi, positionsApi, staffApi,
         type CycleLaunchCheck, type CycleLaunchDraftBody, type CycleLaunchExcluded,
         type CycleLaunchPreview, type CycleLaunchPreviewRow, type CycleLaunchSettings, type Employee } from '../api/endpoints'
import { localDate, localIsoDate } from '../domain/date'
import { CONFIRMED_STEPS, DEADLINE_STAGES, launchTitle, resumeStep, settingsDefaults,
         settingsIssues, STEP_ORDER, type StepKey } from '../domain/cycleLaunch'
import { employeesWord } from '../domain/plural'
import { useAppConfirm } from '../composables/useAppConfirm'
import { usePageLabel } from '../composables/usePageLabel'

const router = useRouter()
const route = useRoute()
const toast = useToast()
const confirmDialog = useAppConfirm()
const pageLabel = usePageLabel()

// --- ступени: value Stepper — номер, ключ — состояние мастера ---
const step = ref<StepKey>('composition')
const stepNum = computed(() => STEP_ORDER.indexOf(step.value) + 1)
const indexOf = (key: StepKey) => STEP_ORDER.indexOf(key)

/** подтверждённая ступень (CL2): хранится на сервере params.confirmed_step,
 *  возобновление черновика открывает ступень после неё; правка состава
 *  откатывает подтверждение и проверку (demoteCheck) */
const confirmedStep = ref<string | null>(null)
/** сервер подтвердил проверку черновика (confirmed_step ≥ check) — действует
 *  до правки состава: возобновление открывает ступень дальше «Проверки» сразу */
const checkFloor = ref(false)

/** условие ступени выполнено? вперёд — только по цепочке: состав непуст →
 *  проверка без блокирующих (свежая или серверно подтверждённая) → настройки заданы */
const canOpen = (key: StepKey) => indexOf(key) <= maxIndex.value
const maxIndex = computed(() => {
  if (compositionCount.value === 0) return indexOf('composition')
  const checkOk = (checkReport.value !== null && blockingCount.value === 0) || checkFloor.value
  if (!checkOk) return indexOf('check')
  if (!settingsValid.value) return indexOf('settings')
  return indexOf('launch')
})
/** переход: confirmed — ступень, которую админ прошёл кнопкой «К …» (CL2) */
function goToKey(key: StepKey, confirmed?: (typeof CONFIRMED_STEPS)[number]) {
  if (!canOpen(key)) return
  step.value = key
  if (confirmed) {
    confirmedStep.value = confirmed
    scheduleSave()
  }
}
/** правка состава откатывает факт проверки и подтверждение (CL2, заказчик:
 *  «после правки состава проверка сбрасывается, этап снова „Состав“») */
function demoteCheck() {
  checkReport.value = null
  checkFloor.value = false
  confirmedStep.value = null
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
/** строка причины «Не включены»: пресет и комментарий одной строкой — как на участнике */
const reasonLine = (x: { reason: string; comment?: string }) =>
  x.comment ? `${x.reason} — ${x.comment}` : (x.reason || '—')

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

// --- настройки будущего цикла («Предыдущий цикл» из формы убран — CL5) ---
const settings = ref<{ name: string }>({ name: '' })
const periodStart = ref<Date | null>(null)
const periodEnd = ref<Date | null>(null)
const deadlines = ref<Record<string, Date | null>>(
  Object.fromEntries(DEADLINE_STAGES.map((s) => [s.key, null])))
const deadlineIso = computed(() => Object.fromEntries(Object.entries(deadlines.value)
  .filter(([, d]) => d).map(([k, d]) => [k, d ? localIsoDate(d) : ''])))
const errors = ref<{ name: string; period: string; deadlines: Record<string, string> }>(
  { name: '', period: '', deadlines: {} })
/** отказ запуска (кроме 409) — причина сервера у блока настроек */
const launchError = ref('')
/** правила настроек (Ф1) — те же, что сервер перепроверяет при запуске */
const issues = computed(() => settingsIssues({
  name: settings.value.name, periodStart: periodStart.value, periodEnd: periodEnd.value,
  deadlines: deadlines.value,
}))
/** условие ступени «Запуск»: все правила настроек выполнены (ошибки формы
 *  показывает отправка и запуск — на вводе их не печатаем) */
const settingsValid = computed(() => Object.keys(issues.value).length === 0)

/** ошибки формы из правил: «поле — причина» у каждого поля, ввод сохранён */
function showErrors() {
  errors.value = {
    name: issues.value.name ?? '',
    period: issues.value.period ?? '',
    deadlines: Object.fromEntries(DEADLINE_STAGES
      .map((s) => [s.key, issues.value[`deadline-${s.key}`] ?? ''])
      .filter(([, v]) => v !== '')),
  }
}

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

/** находка с будущим полем employees — [{id, name}] (контракт Г, поток API-R);
 *  types.ts — codegen, поле появится в нём после генерации */
type IssueWithPeople = CycleLaunchCheck['warnings'][number] & { employees?: { id: number; name: string }[] }

/** строки находки: серверные employees (имя на момент отчёта), без поля —
 *  employee_ids с именами из списка активных; без людей таблицы нет — только текст */
function warningRows(issue: CycleLaunchCheck['warnings'][number]): { id: number; name: string }[] {
  const employees = (issue as IssueWithPeople).employees
  if (employees?.length) return employees
  return issue.employee_ids.map((id) => ({ id, name: nameOf(id) }))
}

/** «Сотрудники» — карточка сотрудника в соседней вкладке; адрес строит роутер */
function openStaff(p: { id: number }) {
  const { href } = router.resolve({ path: '/staff', query: { ids: String(p.id) } })
  window.open(href, '_blank', 'noopener')
}

/** имена сотрудников — из списка активных (для «Не включены» и отчёта проверки);
 *  не нашёлся — номером: id честнее придуманного имени */
const employees = ref<Employee[]>([])
const nameById = computed(() => new Map(employees.value.map((e) => [e.id, e.full_name])))
const nameOf = (id: number) => nameById.value.get(id) || `#${id}`

// --- справочники фильтров ---
const groupOptions = ref<{ label: string; value: string }[]>([])
const gradeOptions = ref<{ label: string; value: string }[]>([])
const positionOptions = ref<{ label: string; value: number }[]>([])
/** справочники не загрузились — подсказка строкой вместо тоста (канон: ошибку API
 *  тостит только глобальный канал) */
const filtersFailed = ref(false)

/** тело черновика — целиком при каждой правке; даты — локальные ISO;
 *  confirmed_step едет вместе с черновиком (CL2) */
function draftBody(): CycleLaunchDraftBody {
  const sd: CycleLaunchSettings = {
    name: settings.value.name,
    period_start: periodStart.value ? localIsoDate(periodStart.value) : null,
    period_end: periodEnd.value ? localIsoDate(periodEnd.value) : null,
    stage_deadlines: Object.fromEntries(Object.entries(deadlineIso.value)) as Record<string, string>,
  }
  return {
    selection: {
      org_unit_ids: orgUnitId.value ? [orgUnitId.value] : [],
      functional_groups: functionalGroup.value ? [functionalGroup.value] : [],
      grades: grade.value ? [grade.value] : [],
      position_ids: positionId.value ? [positionId.value] : [],
      employee_ids: [...employeeIds.value],
    },
    excluded: excluded.value.map((x) => ({ employee_id: x.employee_id, reason: x.reason, comment: x.comment ?? '' })),
    settings: sd,
    confirmed_step: confirmedStep.value,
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
        await nameDraftInAddress(id)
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

// --- мастер закрыт — адрес не его: поздний ответ сервера не делает router.replace.
//     Иначе replace в полёте ухода отменял его («вернулся в мастер», тур под нагрузкой),
//     а после ухода вписывал ?draft=N в чужой адрес. Закрытие — с началом ухода (другой
//     раздел приложения — leave; соседняя вкладка или список админки — update того же
//     роут-рекорда) либо размонтирование; уход не состоялся — мастер снова открыт ---
let closed = false
let awayTo: RouteLocationNormalized | null = null
const namesWizard = (r: RouteLocationNormalized) =>
  r.params.section === 'cycle-launch' && r.params.id === 'new'
/** уход не состоялся — отменён гвардом (afterEach с неудачей) или упал исключением в
 *  нём (onError): по той же навигации, иначе отменённый уход соседней навигацией
 *  открыл бы мастера, пока та ещё в полёте */
function reopen(to: RouteLocationNormalized) {
  if (to === awayTo) { closed = false; awayTo = null }
}
const offAfterEach = router.afterEach((to, _from, failure) => { if (failure) reopen(to) })
const offOnError = router.onError((_error, to) => reopen(to))

/** адрес называет черновик (перезагрузка открывает его же) — пока мастер открыт */
function nameDraftInAddress(id: number) {
  return closed ? undefined : router.replace({ query: { ...route.query, draft: String(id) } })
}

// уход из мастера (включая крошку «Запуски циклов») дожидается сохранения
onBeforeRouteLeave(async (to) => { closed = true; awayTo = to; await flushSave() })
onBeforeRouteUpdate((to) => { closed = !namesWizard(to); awayTo = closed ? to : null })
function onBeforeUnload() { void flushSave() }
onMounted(() => window.addEventListener('beforeunload', onBeforeUnload))
onUnmounted(() => {
  offAfterEach()
  offOnError()
  closed = true
  window.removeEventListener('beforeunload', onBeforeUnload)
  clearTimeout(saveTimer)
  clearTimeout(qDebounce)
})

// правки состава/настроек — сохранение и свежий предпросмотр (поиск — без записи,
// только таблица): условия пересекаются, счётчик состава обновляется сразу.
// Состав изменился — прежний отчёт проверки устарел: подтверждение и проверка
// откатываются (demoteCheck), ступень «Настройка» закрывается до новой проверки
watch([orgUnitId, functionalGroup, grade, positionId, employeeIds], () => {
  if (restoring) return
  page.value = 1
  demoteCheck()
  scheduleSave()
  void runPreview()
})
watch([settings, periodStart, periodEnd, deadlines], () => {
  scheduleSave()
}, { deep: true })
watch(settings, () => {
  errors.value = { name: '', period: '', deadlines: {} }
}, { deep: true })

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

// проверка состава — на входе в ступень и перед обзором запуска (свежие числа);
// первый вход на «Настройку»: дефолты в пустые поля (CL4) — «что это за цикл
// такой без дедлайнов»
watch(step, (s) => {
  if (s === 'check' || s === 'launch') void runCheck()
  if (s === 'settings' && !restoring && periodStart.value === null
      && periodEnd.value === null
      && DEADLINE_STAGES.every((st) => deadlines.value[st.key] === null)) {
    const d = settingsDefaults()
    if (!settings.value.name.trim()) settings.value.name = d.name
    periodStart.value = d.periodStart
    periodEnd.value = d.periodEnd
    deadlines.value = { ...d.deadlines }
    scheduleSave()
  }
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
/** цель окна причины: строка «Состава» либо сотрудник из находки проверки */
const excludeVisible = ref(false)
const excludeTarget = ref<{ id: number; name: string; fromCheck: boolean } | null>(null)

function exclude(r: CycleLaunchPreviewRow) { askExclude(r.employee_id, r.name, false) }

/** Исключение прямо из находки проверки (CL3, заказчик: «если выкинуть,
 *  отменить, значит можно сразу выкинуть, отменить эту проблему»): та же
 *  модалка с причиной, что на «Составе»; после действия проверка
 *  перезапускается свежим составом — ступень не меняется */
function excludeFromCheck(id: number) { askExclude(id, nameOf(id), true) }

function askExclude(id: number, name: string, fromCheck: boolean) {
  excludeTarget.value = { id, name, fromCheck }
  excludeVisible.value = true
}

/** причина — пресет справочника и комментарий раздельно (единая форма Ф6): так они
 *  уходят в черновик и при запуске ложатся на строку участника как есть */
async function confirmExclude({ reason, comment }: { reason: string; comment: string }) {
  const t = excludeTarget.value
  if (!t) return
  excludeVisible.value = false
  excluded.value = [...excluded.value, { employee_id: t.id, reason, comment }]
  page.value = 1
  if (t.fromCheck) {
    checkFloor.value = false
    confirmedStep.value = null
    scheduleSave()
    await runPreview()
    await runCheck()
  } else {
    demoteCheck()
    scheduleSave()
    await runPreview()
  }
}

function includeBack(x: { employee_id: number }) {
  excluded.value = excluded.value.filter((e) => e.employee_id !== x.employee_id)
  page.value = 1
  demoteCheck()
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

// --- настройка: правила формы — на отправке; ошибки «поле — причина» у полей ---
function submitSettings() {
  if (!settingsValid.value) {
    showErrors()
    return
  }
  launchError.value = ''
  goToKey('launch', 'settings')
}

// --- запуск ---
async function doLaunch() {
  if (draftId.value === null) return
  // страховка перед отправкой: гейт ступени мог уступить устаревшему состоянию
  if (!settingsValid.value) {
    showErrors()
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
    if (!closed) await router.replace(`/admin/cycle-launch/${res.launch_id}`)
  } catch (e) {
    // 409 — либо дубль имени (у поля имени, на «Настройке»), либо состав перестал
    // проходить проверку (сервер повторяет её) — ступень «Проверка» со свежим отчётом
    if (e instanceof ApiError && e.status === 409) {
      await runCheck()
      if (blockingCount.value > 0) step.value = 'check'
      else {
        errors.value = { name: errMsg(e), period: '', deadlines: {} }
        step.value = 'settings'
      }
    } else if (e instanceof ApiError) {
      // прочий отказ запуска (например, перепроверка настроек на сервере):
      // причина — у блока настроек, тост уже показал глобальный канал
      launchError.value = errMsg(e)
      step.value = 'settings'
    }
  } finally {
    busy.value = false
  }
}

// --- возобновление черновика (?draft=ID): поля из сохранённого, правки на месте
//     не помечаются; состав пересчитывается по актуальным данным; ступень —
//     после последней подтверждённой (CL2: «мы продвинулись дальше по циклу») ---
async function resumeDraft(id: number) {
  busy.value = true
  restoring = true
  try {
    const card = await cycleLaunchApi.card(id)
    if (card.status !== 'draft') {
      // уже запущен — мастер не правит запуски, открываем карточку
      if (!closed) await router.replace(`/admin/cycle-launch/${id}`)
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
    settings.value = { name: card.params.settings.name || '' }
    periodStart.value = card.params.settings.period_start ? localDate(card.params.settings.period_start) : null
    periodEnd.value = card.params.settings.period_end ? localDate(card.params.settings.period_end) : null
    const savedDeadlines = card.params.settings.stage_deadlines || {}
    deadlines.value = Object.fromEntries(DEADLINE_STAGES.map((s) =>
      [s.key, savedDeadlines[s.key] ? localDate(String(savedDeadlines[s.key])) : null]))
    const confirmed = card.params.confirmed_step ?? null
    confirmedStep.value = confirmed
    checkFloor.value = confirmed === 'check' || confirmed === 'settings'
    page.value = 1
    await runPreview()
    const target = resumeStep(confirmed)
    if (canOpen(target)) step.value = target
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
    await nameDraftInAddress(id)
    if (closed) return // закрытому мастеру предпросмотр не нужен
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
  errors.value = { name: '', period: '', deadlines: {} }
  step.value = 'composition'
  confirmedStep.value = null
  checkFloor.value = false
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
  settings.value = { name: '' }
  periodStart.value = null
  periodEnd.value = null
  deadlines.value = Object.fromEntries(DEADLINE_STAGES.map((s) => [s.key, null]))
  if (id) await resumeDraft(id)
  else await createNewDraft()
})

onMounted(async () => {
  try {
    const [emps, positions] = await Promise.all([
      staffApi.listEmployees({ active: true }),
      positionsApi.list().catch(() => []),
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
/* текст ступени не прижат к границе серой панели (К2, приказ 22.12: «прижаты… без
   отступов»): горизонтальный Stepper рендерит контент прямо в .p-steppanel,
   элемента .p-steppanel-content в DOM нет; паддинг темы стоит на .p-steppanels
   СНАРУЖИ панели — обнуляю его, панель несёт отступы сама (как в ImportWizard) */
.wizard-steps :deep(.p-steppanels) { padding: 0; }
.wizard-steps :deep(.p-steppanel) { padding: var(--sp-3) var(--sp-4); }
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
.issue-people { margin: 2px 0; display: flex; flex-wrap: wrap; gap: 2px 12px; align-items: center; }
.person-line { display: inline-flex; gap: 2px; align-items: center; }
.issue-details { margin-top: 4px; }
.exec-line { display: flex; gap: 6px; align-items: baseline; margin: 2px 0; flex-wrap: wrap; }
/* запятая между соседними ссылками оценивающих — без индексного разделителя */
.exec-line .ulink ~ .ulink::before { content: ', '; }
.type-name { min-width: 60px; font-size: 0.85rem; color: var(--t-text-subtle); }
.missing { color: var(--t-warn-strong); font-style: italic; }
.state-ok { color: var(--t-success-strong); font-weight: 600; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>
