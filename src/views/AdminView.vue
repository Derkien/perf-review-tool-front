<template>
  <div class="page">
    <!-- подразделы — URL-роуты (/admin/dictionaries и т.д.): рефреш и ссылки
         сохраняют раздел (единое правило навигации, приёмка 16.11);
         меню разделов — группы в боковой колонке (AppLayout) -->
    <!-- у мастера запуска тропа в каркасе («Perf Review › Запуски › Черновик #N»),
         свой заголовок h2; заголовок раздела рядом с крошкой «Запуски» печатался бы дважды -->
    <h1 v-if="launchEntity !== 'new' && cycleLaunchEntity !== 'new'">{{ SECTION_LABELS[activeSection] }}</h1>
    <Tabs :value="activeSection">
      <TabPanels>
        <TabPanel v-if="open('users')" value="users" aria-label="Пользователи и роли">
          <div class="assign-row">
            <InputText v-model="assignEmail" placeholder="email сотрудника" size="small" />
            <Select v-model="assignRole" :options="roles" size="small" />
            <Button label="Назначить роль" size="small" @click="assignByEmail" />
            <span class="muted">Пользователь создаётся заранее — при первом входе по SSO/email роль уже ждёт его.</span>
          </div>
          <AppTable attention-exempt="справочник: пользователи и их роли — реестр, у строки нет «закрыто»"
                    :value="filteredUsers" size="small" edit-mode="cell"
                     scrollable scroll-height="560px" table-testid="users">
            <!-- список пользователей приходит целиком — фильтры применяются на клиенте -->
            <template #filters>
              <Select v-model="userRole" :options="roleOptions" option-label="label" option-value="value"
                      placeholder="Роль" size="small" show-clear class="f-field" data-testid="filter-user-role" />
              <OrgUnitTreeSelect v-model="userUnitId" size="small" class="f-field"
                                 testid="filter-user-unit" />
              <span class="f-search">
                <i class="pi pi-search" />
                <InputText v-model="userQ" placeholder="Поиск: ФИО, email, должность" size="small" class="w100"
                           data-testid="filter-user-q" />
              </span>
            </template>
            <Column field="full_name" header="Сотрудник" sortable>
              <template #body="{ data: u }">
                <router-link v-if="u.employee_id" :to="`/staff/${u.employee_id}`" class="ulink">{{ u.full_name }}</router-link>
                <span v-else>{{ u.full_name }}</span>
              </template>
            </Column>
            <Column field="email" header="Email" sortable />
            <Column field="position" header="Должность" sortable />
            <Column field="team" header="Подразделение" sortable />
            <Column field="has_logged_in" header="Входил" sortable>
              <template #body="{ data: u }">
                <Tag :value="u.has_logged_in ? 'да' : 'ещё нет'"
                     :severity="u.has_logged_in ? 'success' : 'secondary'" />
              </template>
            </Column>
            <Column field="role" header="Роль" sortable>
              <template #body="{ data: u }">
                <Tag :value="roleLabels[u.role] || u.role" severity="secondary" style="white-space: nowrap" />
              </template>
            </Column>
            <Column field="is_active" header="Активен" sortable>
              <template #body="{ data: u }">
                <Tag :value="u.is_active ? 'да' : 'нет'" :severity="u.is_active ? 'success' : 'danger'" />
              </template>
            </Column>
            <!-- смена роли и блокировка — окно последствий (change access-rights-matrix):
                 себе не предлагаем ни снятие роли администратора, ни блокировку -->
            <Column header="Действия" style="width: 110px" frozen align-frozen="right">
              <template #body="{ data: u }">
                <template v-if="u.id && u.id !== auth.me?.id">
                  <Button icon="pi pi-pencil" text rounded size="small" aria-label="Роль и доступ"
                          v-tooltip.top="'Сменить роль или доступ — с предпросмотром последствий'"
                          :data-testid="`user-role-${u.id}`" @click="openRoleDialog(u)" />
                  <Button :icon="u.is_active ? 'pi pi-ban' : 'pi pi-check-circle'" text rounded size="small"
                          :aria-label="u.is_active ? 'Заблокировать' : 'Разблокировать'"
                          v-tooltip.top="u.is_active ? 'Заблокировать учётку' : 'Разблокировать учётку'"
                          :data-testid="`user-block-${u.id}`"
                          @click="openRoleDialog(u, !u.is_active)" />
                </template>
                <!-- пустая ячейка в своей строке читалась бы как ошибка — названа причина -->
                <span v-else-if="u.id && u.id === auth.me?.id" class="muted small" data-testid="user-self-note"
                      v-tooltip.top="{ value: 'Свою роль и доступ здесь не меняют\n\nЗащита от ошибки', class: 'tip-wide' }">это вы</span>
              </template>
            </Column>
          </AppTable>
          <RoleChangeDialog v-model:visible="roleDialogVisible" :user="roleDialogUser"
                            :roles="roles" :preset-active="roleDialogPreset" @done="reloadUsers" />
        </TabPanel>
        <TabPanel v-if="open('settings')" value="settings" aria-label="Настройки цикла">
          <!-- схема стадий переехала в раздел «Стейт-машины» (D9): здесь — ссылка на неё;
               валидаторы переходов остаются настройками. Схема цикла — только управляющим
               циклами (D26) -->
          <p v-if="auth.canAny('ROLE_C_CYCLE', 'ROLE_U_CYCLE_STAGE')" style="margin:0 0 8px">
            <router-link to="/admin/state-machines/review_cycle" class="ulink"
                         data-testid="cycle-state-machine-link">Стейт-машина цикла ревью — схема и переходы →</router-link>
          </p>
          <h2 style="margin:18px 0 8px">Параметры форм</h2>
          <div class="settings">
            <label>Мин. достижений <InputNumber v-model="s.self_min_ach" @update:model-value="save(s)" /></label>
            <label>Макс. достижений <InputNumber v-model="s.self_max_ach" @update:model-value="save(s)" /></label>
            <label>Длина достижения <InputNumber v-model="s.self_max_chars" @update:model-value="save(s)" /></label>
            <!-- лимиты пиров конфигурируемы (приказ 22.12: «лимит вводить не нужно
                 в целом»): 0 ≤ min ≤ max проверяет клиент, сервер — при сохранении и
                 при каждом выборе пиров -->
            <label>Мин. пиров <InputNumber v-model="s.peers_min" :min="0"
                                           data-testid="settings-peers-min"
                                           @update:model-value="savePeerLimits" /></label>
            <label>Макс. пиров <InputNumber v-model="s.peers_max" :min="0"
                                            data-testid="settings-peers-max"
                                            @update:model-value="savePeerLimits" /></label>
            <label>Веса: пиры <InputNumber v-model="w.peers" :min-fraction-digits="2" :max-fraction-digits="2" @update:model-value="saveWeights" /></label>
            <label>лин. <InputNumber v-model="w.line" :min-fraction-digits="2" :max-fraction-digits="2" @update:model-value="saveWeights" /></label>
            <label>функц. <InputNumber v-model="w.functional" :min-fraction-digits="2" :max-fraction-digits="2" @update:model-value="saveWeights" /></label>
            <label>матрица <InputNumber v-model="w.matrix" :min-fraction-digits="2" :max-fraction-digits="2" @update:model-value="saveWeights" /></label>
            <label>эффективность <InputNumber v-model="w.efficiency" :min-fraction-digits="2" :max-fraction-digits="2" @update:model-value="saveWeights" /></label>
          </div>
          <p class="muted" style="font-size:.82rem; margin:6px 0 0" data-testid="settings-peers-hint">
            Лимиты пиров: нижняя граница — без неё анкету отправить нельзя, верхняя —
            сколько дополнительных пиров можно добавить. Нижняя не больше верхней.
          </p>
          <small v-if="peersLimitsError" class="peers-error" data-testid="settings-peers-error">
            {{ peersLimitsError }}
          </small>

          <h2 style="margin:18px 0 8px">Предоценки руководителей</h2>
          <div class="settings">
            <label>Оценка обязательна
              <ToggleSwitch :model-value="la.require_rating"
                            @update:model-value="la.require_rating = $event; saveLeaderAssessment()" />
            </label>
            <label>Отзыв обязателен
              <ToggleSwitch :model-value="la.require_feedback"
                            @update:model-value="la.require_feedback = $event; saveLeaderAssessment()" />
            </label>
          </div>
          <p class="muted" style="font-size:.82rem; margin:6px 0 0">
            Обязательность проверяется при отправке предоценки; заполнить может руководитель
            сотрудника, вышестоящий руководитель, админ или делегат (ниже).
          </p>

          <h2 style="margin:18px 0 8px">Валидаторы переходов цикла (стейт-машина)</h2>
          <div class="settings">
            <label>Ачивки у всех → пиры
              <ToggleSwitch :model-value="gates.self_review_gate"
                            @update:model-value="gates.self_review_gate = $event; saveGates()" />
            </label>
            <label>Предоценки у всех → калибровки
              <ToggleSwitch :model-value="gates.leader_assessment_gate"
                            @update:model-value="gates.leader_assessment_gate = $event; saveGates()" />
            </label>
            <label>Калибровки закрыты → решения
              <ToggleSwitch :model-value="gates.calibration_finished_gate"
                            @update:model-value="gates.calibration_finished_gate = $event; saveGates()" />
            </label>
          </div>

          <h2 style="margin:18px 0 8px">Делегирование</h2>
          <div class="delegate-block">
            <label>Заполнение предоценок за руководителей
              <MultiSelect v-model="delegation.leader_assessment_user_ids" :options="userOptions"
                           option-label="label" option-value="id" filter placeholder="Выбрать сотрудников"
                           class="w100" @change="saveDelegation" />
            </label>
            <label>Правка пиров сотрудников
              <MultiSelect v-model="delegation.peer_edit_user_ids" :options="userOptions"
                           option-label="label" option-value="id" filter placeholder="Выбрать сотрудников"
                           class="w100" @change="saveDelegation" />
            </label>
          </div>
          <p class="muted" style="font-size:.82rem; margin:6px 0 0">
            Делегаты работают вне матрицы подчинения: могут выполнять действие за любых
            руководителей. Роли при этом не меняются.
          </p>

          <h2 style="margin:18px 0 8px">Переоценка компетенций</h2>
          <div class="settings" data-testid="reassessment-settings">
            <label>Окно свежести, дней
              <InputNumber v-model="cr.freshness_days" @update:model-value="saveReassessment" />
            </label>
            <!-- сроки и период сессий ассесментов: читаются запуском (общий срок и по целям) -->
            <label v-tooltip.top="{ value: 'Минимальный период между запусками сессии сотруднику\n\nАдминистратор обходит с причиной', class: 'tip-wide' }">
              Мин. период между запусками, дней
              <InputNumber v-model="cr.min_period_days" @update:model-value="saveReassessment" />
            </label>
            <label v-tooltip.top="'Срок сессии в днях для целей без собственного срока'">
              Срок сессии, дней
              <InputNumber v-model="cr.deadline_days" @update:model-value="saveReassessment" />
            </label>
            <label v-tooltip.top="'Срок сессии с целью «задать базу»'">
              Срок «задать базу», дней
              <InputNumber v-model="cr.deadline_days_baseline" @update:model-value="saveReassessment" />
            </label>
            <label v-tooltip.top="'Срок сессии с целью «испытательный срок»'">
              Срок «испытательный срок», дней
              <InputNumber v-model="cr.deadline_days_probation" @update:model-value="saveReassessment" />
            </label>
            <label>Автозапуск на старте ревью
              <ToggleSwitch :model-value="cr.cycle_start_enabled"
                            @update:model-value="cr.cycle_start_enabled = $event; saveReassessment()" />
            </label>
            <label>Напоминания включены
              <ToggleSwitch :model-value="cr.reminders.enabled"
                            @update:model-value="cr.reminders.enabled = $event; saveReassessment()" />
            </label>
            <label>Время напоминаний (МСК)
              <InputText v-model="cr.reminders.time" placeholder="10:00" @change="saveReassessment" />
            </label>
            <label>Интервал напоминаний, дней
              <InputNumber v-model="cr.reminders.interval_days" @update:model-value="saveReassessment" />
            </label>
            <label>Напоминаний на задание, макс
              <InputNumber v-model="cr.reminders.max_per_assignment" @update:model-value="saveReassessment" />
            </label>
          </div>

          <!-- режимы мест внешних кадровых событий (change external-hr-events): таблица
               режимов живёт в настройках системы; сама настройка — hr_event_modes -->
          <HrModesTable />
        </TabPanel>
        <!-- сущность: реестр (/admin/schemas) → карточка матрицы (…/:id — id любой
             версии пары); реестр живёт в KeepAlive — возврат из карточки сохраняет фильтры -->
        <TabPanel v-if="open('schemas')" value="schemas" aria-label="Матрицы компетенций">
          <KeepAlive include="CompetencySchemasTab">
            <CompetencyMatrixCard v-if="schemasMatrixId" :key="schemasMatrixId" :matrix-id="schemasMatrixId" />
            <CompetencySchemasTab v-else />
          </KeepAlive>
        </TabPanel>
        <TabPanel v-if="open('types')" value="types" aria-label="Типы компетенций">
          <CompetencyTypesTab />
        </TabPanel>
        <TabPanel v-if="open('dictionaries')" value="dictionaries" aria-label="Справочники">
          <DictionariesTab />
        </TabPanel>
        <!-- уровни оргструктуры — справочник со своей схемой; подразделения — отдельный
             раздел (один раздел — одна таблица, заказчик 20.12) -->
        <TabPanel v-if="open('org-scheme')" value="org-scheme" aria-label="Схема оргструктуры">
          <OrgSchemeTab />
        </TabPanel>
        <TabPanel v-if="open('org-structure')" value="org-structure" aria-label="Подразделения">
          <OrgStructureTab />
        </TabPanel>
      <TabPanel v-if="open('schemas-coverage')" value="schemas-coverage" aria-label="Покрытие схем">
        <SchemasCoverageTab />
      </TabPanel>
        <!-- перечень «Оценивающие» (change competency-wave-followups): назначения
             сотрудник × версия × тип; действие строки — реестр версии на нужном типе -->
        <TabPanel v-if="open('assessors')" value="assessors" aria-label="Оценивающие">
          <AssessorsTab />
        </TabPanel>
        <!-- вкладка «Запуски» — сущность: список (/admin/reassessment), мастер
             (…/new), карточка (…/:id). Список живёт в KeepAlive — возврат из
             карточки показывает его с прежними фильтрами -->
        <TabPanel v-if="open('reassessment')" value="reassessment" aria-label="Запуски">
          <KeepAlive include="ReassessmentTab">
            <LaunchWizardView v-if="launchEntity === 'new'" />
            <LaunchView v-else-if="launchId" :key="launchId" :launch-id="launchId" />
            <ReassessmentTab v-else />
          </KeepAlive>
        </TabPanel>
        <!-- вкладка «Запуски циклов» — сущность: список (/admin/cycle-launch), мастер
             черновика (…/new), карточка запуска (…/:id; черновик редиректится в мастер).
             Список живёт в KeepAlive — возврат из карточки сохраняет фильтры -->
        <TabPanel v-if="open('cycle-launch')" value="cycle-launch" aria-label="Запуски циклов">
          <KeepAlive include="CycleLaunchTab">
            <CycleLaunchWizard v-if="cycleLaunchEntity === 'new'" />
            <CycleLaunchCard v-else-if="cycleLaunchId" :key="cycleLaunchId" :launch-id="cycleLaunchId" />
            <CycleLaunchTab v-else />
          </KeepAlive>
        </TabPanel>
        <TabPanel v-if="open('assessment-sessions')" value="assessment-sessions" aria-label="Ассесмент-сессии">
          <AssessmentSessionsTab />
        </TabPanel>
        <TabPanel v-if="open('assignments')" value="assignments" aria-label="Задания">
          <AdminAssignmentsTab />
        </TabPanel>
        <!-- схемы стейт-машин и журнал переходов — два раздела (D7, D19): схемы несут
             свой заголовок (страница машины — с крошкой назад); заголовок журнала —
             как у всех разделов -->
        <TabPanel v-if="open('state-machines')" value="state-machines" aria-label="Схемы переходов">
          <StateMachinesSection />
        </TabPanel>
        <TabPanel v-if="open('transitions-journal')" value="transitions-journal" aria-label="Журнал переходов">
          <TransitionsJournalSection />
        </TabPanel>
        <!-- журналы — единый паттерн (02-TABLES §«Журналы»): у каждой таблицы своя шапка —
             название и описание; «Обновить» — в прибитом блоке фильтров таблицы.
             Один раздел — одна таблица (заказчик 20.12): бывший раздел «Активность и аудит»
             разведён на два журнала за двумя правами -->
        <TabPanel v-if="open('activity')" value="activity" aria-label="Действия пользователей">
          <section class="journal">
            <div class="journal-head">
              <div>
                <h2 class="journal-title">Действия пользователей</h2>
                <p class="muted small journal-note">
                  Переходы пользователей по разделам: время, кто, раздел, тип, детали.
                </p>
              </div>
            </div>
            <AppTable attention-exempt="журнал: действия пользователей по разделам — записи читают, по ним не работают"
                      :value="activity" size="small" table-testid="activity" :loading="actLoading" row-key="id"
                     lazy :rows="JOURNAL_PAGE_SIZE" :paginator="actTotal > JOURNAL_PAGE_SIZE"
                     :total-records="actTotal" :total="actTotal" :load-all="loadAllActivity"
                     :first="(actPage - 1) * JOURNAL_PAGE_SIZE"
                     @page="onActPage($event.page + 1)"
                     removable-sort :sort-field="actSort.field.value" :sort-order="actSort.order.value"
                     @sort="actSort.onSort">
            <template #filters>
              <Select v-model="actSection" :options="sectionOptions" option-label="label" option-value="value"
                      placeholder="Раздел" size="small" show-clear class="f-field" data-testid="filter-act-section"
                      @change="reloadActivity" />
              <Select v-model="actType" :options="typeOptions" option-label="label" option-value="value"
                      placeholder="Тип" size="small" show-clear class="f-field" data-testid="filter-act-type"
                      @change="reloadActivity" />
              <span class="f-search">
                <i class="pi pi-search" />
                <InputText v-model="actQ" placeholder="Поиск" size="small" class="w100" data-testid="filter-act-q"
                           @input="onActSearch" />
              </span>
            </template>
            <template #actions>
              <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                      aria-label="Обновить" v-tooltip.top="'Обновить'" @click="loadActivity" />
            </template>
            <Column field="at" header="Время" sortable>
              <template #body="{ data: a }">{{ a.at ? new Date(a.at).toLocaleString('ru') : '' }}</template>
            </Column>
            <Column field="user" header="Кто" sortable />
            <Column field="section" header="Раздел" sortable />
            <Column field="type" header="Тип" sortable />
            <Column header="Детали">
              <template #body="{ data: a }">
                <div class="small">
                  <div v-for="(v, k) in a.detail" :key="k">{{ k }}: {{ v }}</div>
                </div>
              </template>
            </Column>
            <Column field="user_agent" header="Устройство">
              <template #body="{ data: a }">
                <span class="small" v-tooltip.top="a.user_agent">{{ deviceLabel(a.user_agent) }}</span>
              </template>
            </Column>
          </AppTable>
          </section>
        </TabPanel>
        <TabPanel v-if="open('audit')" value="audit" aria-label="Аудит изменений">
          <section class="journal">
            <div class="journal-head">
              <div>
                <h2 class="journal-title">Аудит изменений</h2>
                <p class="muted small journal-note">
                  Правки сущностей администрирования: время, кто, сущность, действие, diff.
                </p>
              </div>
            </div>
            <AppTable attention-exempt="журнал: аудит правок сущностей администрирования с diff — записи читают, по ним не работают"
                      :value="audit" size="small" table-testid="audit" :loading="audLoading" row-key="id"
                     lazy :rows="JOURNAL_PAGE_SIZE" :paginator="audTotal > JOURNAL_PAGE_SIZE"
                     :total-records="audTotal" :total="audTotal" :load-all="loadAllAudit"
                     :first="(audPage - 1) * JOURNAL_PAGE_SIZE"
                     @page="onAudPage($event.page + 1)"
                     removable-sort :sort-field="audSort.field.value" :sort-order="audSort.order.value"
                     @sort="audSort.onSort">
            <template #filters>
              <Select v-model="audEntity" :options="entityOptions" option-label="label" option-value="value"
                      placeholder="Сущность" size="small" show-clear class="f-field" data-testid="filter-aud-entity"
                      @change="reloadAudit" />
              <Select v-model="audAction" :options="actionOptions" option-label="label" option-value="value"
                      placeholder="Действие" size="small" show-clear class="f-field" data-testid="filter-aud-action"
                      @change="reloadAudit" />
              <span class="f-search">
                <i class="pi pi-search" />
                <InputText v-model="audQ" placeholder="Поиск" size="small" class="w100" data-testid="filter-aud-q"
                           @input="onAudSearch" />
              </span>
            </template>
            <template #actions>
              <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                      aria-label="Обновить" v-tooltip.top="'Обновить'" @click="loadAudit" />
            </template>
            <Column field="at" header="Время" sortable>
              <template #body="{ data: a }">{{ a.at ? new Date(a.at).toLocaleString('ru') : '' }}</template>
            </Column>
            <Column field="user" header="Кто" sortable />
            <Column field="entity" header="Сущность" sortable>
              <template #body="{ data: a }">{{ a.entity }}#{{ a.entity_id }}</template>
            </Column>
            <Column field="action" header="Действие" sortable />
            <Column header="Diff (было → стало)">
              <template #body="{ data: a }">
                <details v-if="a.before || a.after">
                  <summary class="muted small">показать</summary>
                  <pre class="diff">{{ JSON.stringify(a.before, null, 1) }} → {{ JSON.stringify(a.after, null, 1) }}</pre>
                </details>
                <span v-else class="muted">—</span>
              </template>
            </Column>
          </AppTable>
          </section>
        </TabPanel>
        <!-- уведомления — три раздела одной группы (заказчик 20.12): реестр, каталог видов,
             журнал рассылки; один раздел — одна таблица -->
        <TabPanel v-if="open('notifications')" value="notifications" aria-label="Журнал уведомлений">
          <NotificationsTab />
        </TabPanel>
        <TabPanel v-if="open('notification-kinds')" value="notification-kinds" aria-label="Виды уведомлений">
          <NotificationKindsTab />
        </TabPanel>
        <TabPanel v-if="open('outbox')" value="outbox" aria-label="Лог рассылки">
          <OutboxLogTab />
        </TabPanel>
        <!-- «Пакеты импорта» переехали в единый раздел «Импорт данных» (/imports,
             change ui-rules-guard): старые адреса /admin/incoming[/id] — редиректы
             (роутер), панель в каркасе больше нет. Файл IncomingTab.vue удаляет
             контроллер после R2-IM. -->
        <!-- «Должности» и «Должности АМТ» — справочники (change position-dictionaries):
             сущности, список → карточка (/admin/positions/12, /admin/amt/12) -->
        <TabPanel v-if="open('positions')" value="positions" aria-label="Должности">
          <KeepAlive include="PositionsTab">
            <PositionsTab :key="positionsEntity || 'list'" :position-id="positionsId" />
          </KeepAlive>
        </TabPanel>
        <TabPanel v-if="open('amt')" value="amt" aria-label="Должности АМТ">
          <KeepAlive include="AmtTab">
            <AmtTab :key="amtEntity || 'list'" :code-id="amtId" />
          </KeepAlive>
        </TabPanel>
        <!-- «Решения по событиям»: очередь ручного привода кадровых событий — отдельный
             раздел (заказчик 20.12), одна таблица -->
        <TabPanel v-if="open('hr-decisions')" value="hr-decisions" aria-label="Решения по событиям">
          <HrDecisionsTab />
        </TabPanel>
        <!-- матрица «право × роль» (change access-rights-matrix): каталог, черновик
             и сохранение — целиком в RightsMatrix -->
        <TabPanel v-if="open('rights')" value="rights" aria-label="Права доступа">
          <RightsMatrix />
        </TabPanel>
        <!-- вкладка «Роли» (change access-role-cards): сущность — список → карточка
             роли (/admin/roles/<код>); состав роли и пересечения считает сервер -->
        <TabPanel v-if="open('roles')" value="roles" aria-label="Роли">
          <KeepAlive include="RolesTab">
            <RolesTab :key="rolesEntity || 'list'" :role-code="rolesEntity" />
          </KeepAlive>
        </TabPanel>
        <!-- сессии и устройства (change auth-sessions-admin): входы с устройств и
             завершение сессий (разлогин); пользователю не показывается — за правом -->
        <TabPanel v-if="open('sessions')" value="sessions" aria-label="Сессии и устройства">
          <UserSessionsTab />
        </TabPanel>
        <TabPanel v-if="open('rules')" value="rules" aria-label="Правила повышений">
          <div class="settings">
            <label>Кулдаун повышений (мес) <InputNumber v-model="r.raise_cooldown_months" @update:model-value="saveRules" /></label>
            <label>Запрет двух подряд
              <ToggleSwitch :model-value="r.no_two_in_row" @update:model-value="r.no_two_in_row = $event; saveRules()" />
            </label>
            <label>Кап % C <InputNumber v-model="r.max_raise_pct.C" @update:model-value="saveRules" /></label>
            <label>Кап % B <InputNumber v-model="r.max_raise_pct.B" @update:model-value="saveRules" /></label>
            <label>Кап % A <InputNumber v-model="r.max_raise_pct.A" @update:model-value="saveRules" /></label>
            <label>Лимит бюджета ФОТ % <InputNumber v-model="r.budget_fot_limit_pct" :min-fraction-digits="1" :max-fraction-digits="1" @update:model-value="saveRules" /></label>
            <label>Запрещённые к повышению оценки
              <span class="muted">{{ (r.forbidden_letters || []).join(', ') }}</span>
            </label>
          </div>
        </TabPanel>
      </TabPanels>
    </Tabs>
  </div>
</template>

<script setup lang="ts">
import AppTable from '../components/AppTable.vue'
import RoleChangeDialog from '../components/RoleChangeDialog.vue'
import RightsMatrix from '../components/RightsMatrix.vue'
import RolesTab from '../components/RolesTab.vue'
import UserSessionsTab from '../components/UserSessionsTab.vue'
import { computed, onMounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Select from 'primevue/select'
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import TabPanel from 'primevue/tabpanel'
import TabPanels from 'primevue/tabpanels'
import Tabs from 'primevue/tabs'
import Tag from 'primevue/tag'
import MultiSelect from 'primevue/multiselect'
import ToggleSwitch from 'primevue/toggleswitch'
import StateMachinesSection from '../components/StateMachinesSection.vue'
import TransitionsJournalSection from '../components/TransitionsJournalSection.vue'
import CompetencySchemasTab from '../components/CompetencySchemasTab.vue'
import CompetencyTypesTab from '../components/CompetencyTypesTab.vue'
import CompetencyMatrixCard from '../components/CompetencyMatrixCard.vue'
import DictionariesTab from '../components/DictionariesTab.vue'
import OrgStructureTab from '../components/OrgStructureTab.vue'
import OrgSchemeTab from '../components/OrgSchemeTab.vue'
import OrgUnitTreeSelect from '../components/OrgUnitTreeSelect.vue'
import SchemasCoverageTab from '../components/SchemasCoverageTab.vue'
import ReassessmentTab from '../components/ReassessmentTab.vue'
import LaunchView from '../components/LaunchView.vue'
import LaunchWizardView from '../components/LaunchWizardView.vue'
import CycleLaunchTab from '../components/CycleLaunchTab.vue'
import CycleLaunchCard from '../components/CycleLaunchCard.vue'
import CycleLaunchWizard from '../components/CycleLaunchWizard.vue'
import AssessmentSessionsTab from '../components/AssessmentSessionsTab.vue'
import AdminAssignmentsTab from '../components/AdminAssignmentsTab.vue'
import OutboxLogTab from '../components/OutboxLogTab.vue'
import AssessorsTab from '../components/AssessorsTab.vue'
import NotificationsTab from '../components/NotificationsTab.vue'
import NotificationKindsTab from '../components/NotificationKindsTab.vue'
import HrDecisionsTab from '../components/HrDecisionsTab.vue'
import HrModesTable from '../components/HrModesTable.vue'
import PositionsTab from '../components/PositionsTab.vue'
import AmtTab from '../components/AmtTab.vue'
import { adminApi } from '../api/endpoints'
import type { ActivityPage, ActivityRow, AdminUserRow, AuditPage, AuditRow } from '../api/endpoints'
import { fetchAll } from '../domain/fetchAll'
import { useServerSort } from '../composables/useServerSort'
import { useMachinesCatalog } from '../composables/useMachinesCatalog'
import { orgSubtreeNames, useOrgUnits } from '../composables/useOrgUnits'
import { SECTION_LABELS, useAdminMenu } from '../layouts/adminMenu'
import { useRoute, useRouter } from 'vue-router'
import { useToast } from 'primevue/usetoast'
import { useAuth } from '../stores/auth'

const toast = useToast()
const auth = useAuth()

// --- URL-роутинг подразделов админки: раздел = параметр пути, рефреш сохраняет ---
const { sections: openSections, section: activeSection } = useAdminMenu()
/** панель без права не монтируется: не грузит запретное и не бьётся об отказы — вход в
 *  админку ограниченными правами (например, одним правом журнала рассылки) чист */
const open = (key: string) => openSections.value.includes(key)
const route = useRoute()
const router = useRouter()
/** id сущности из адреса — только когда адрес стоит на этом разделе: панели разделов
 *  живут в DOM одновременно, чужой id иначе грузил бы чужую карточку (на
 *  /admin/incoming/11 скрытая панель «Запуски» грузила запуск №11 — тост «запуск
 *  не найден» поверх карточки пакета; то же было у карточки матрицы) */
const entityId = (section: string) => (String(route.params?.section || '') === section
  ? String(route.params?.id || '') : '')
const asId = (value: string) => (/^\d+$/.test(value) ? Number(value) : 0)
/** сущность раздела «Матрицы»: id любой версии пары → карточка (/admin/schemas/12) */
const schemasMatrixId = computed(() => asId(entityId('schemas')))
/** что открыто во вкладке «Запуски»: '' — список, 'new' — мастер, иначе id запуска */
const launchEntity = computed(() => entityId('reassessment'))
const launchId = computed(() => asId(launchEntity.value))
/** «Запуски циклов»: '' — список, 'new' — мастер черновика, иначе id запуска */
const cycleLaunchEntity = computed(() => entityId('cycle-launch'))
const cycleLaunchId = computed(() => asId(cycleLaunchEntity.value))
/** карточки справочников должностей: /admin/positions/12, /admin/amt/12 */
const positionsEntity = computed(() => entityId('positions'))
const positionsId = computed(() => asId(positionsEntity.value))
const amtEntity = computed(() => entityId('amt'))
const amtId = computed(() => asId(amtEntity.value))
/** карточка роли: /admin/roles/<код> — код роли вместо числового id */
const rolesEntity = computed(() => entityId('roles'))
// раздел админки визита: каждый открытый /admin/<section> запоминается в sessionStorage,
// «Админ» и голый /admin открывают запомненный — если он доступен по праву, иначе первый
// доступный (openspec ui-rules-guard «Возврат в админку»); недоступный/чужой раздел в URL
// заменяется — адрес остаётся честным
const LAST_ADMIN_SECTION = 'prtool.admin.lastSection'
const targetSection = computed(() => {
  const cur = String(route.params?.section || '')
  if (cur && openSections.value.includes(cur)) return cur
  const saved = sessionStorage.getItem(LAST_ADMIN_SECTION)
  return saved && openSections.value.includes(saved) ? saved : activeSection.value
})
watch(targetSection, (s) => {
  // голый /admin тоже переписывается — адрес всегда называет открытый раздел
  if (String(route.params?.section ?? '') !== s) void router.replace(`/admin/${s}`)
}, { immediate: true })
// открытый раздел — память визита (immediate: прямой заход на /admin/<section> — тоже заход)
watch(targetSection, (s) => { sessionStorage.setItem(LAST_ADMIN_SECTION, s) }, { immediate: true })

const users = ref<any[]>([])
const assignEmail = ref('')
const assignRole = ref('employee')
const roles = ['admin', 'cto', 'line-manager', 'functional-manager', 'employee']
const roleLabels: Record<string, string> = {
  admin: 'админ', cto: 'СТО', 'line-manager': 'лин. рукль',
  'functional-manager': 'функц. рукль', employee: 'сотрудник',
}
// --- фильтры «Пользователей и ролей»: список приходит целиком — фильтруем на клиенте ---
const userQ = ref('')
const userRole = ref<string | null>(null)
const userUnitId = ref<number | null>(null)
const roleOptions = roles.map((role) => ({ label: roleLabels[role] || role, value: role }))
// строка пользователя несёт только название подразделения — узел дерева действует
// по названиям поддерева
const { units } = useOrgUnits()
const userUnitNames = computed(() => orgSubtreeNames(units.value, userUnitId.value))
const filteredUsers = computed(() => users.value.filter((u: any) => {
  if (userRole.value && u.role !== userRole.value) return false
  if (userUnitNames.value && !userUnitNames.value.has(u.team || '')) return false
  const q = userQ.value.trim().toLowerCase()
  return !q || [u.full_name, u.email, u.position, u.team]
    .some((v: string) => v && v.toLowerCase().includes(q))
}))
const s = ref<any>({})
const w = ref<any>({})
// дефолты сразу: шаблон рендерится до загрузки настроек с сервера
const r = ref<any>({
  raise_cooldown_months: 12, no_two_in_row: true,
  max_raise_pct: { C: 10, B: 20, A: 30 }, budget_fot_limit_pct: 5,
  forbidden_letters: ['D', 'E'],
})
// --- журналы «Активность» и «Аудит»: lazy-таблицы, facets — варианты фильтров с числами ---
const JOURNAL_PAGE_SIZE = 50
const activity = ref<ActivityRow[]>([])
const actTotal = ref(0)
const actFacets = ref<ActivityPage['facets']>({ section: {}, type: {} })
const actSection = ref<string | null>(null)
const actType = ref<string | null>(null)
const actQ = ref('')
const actPage = ref(1)
const actLoading = ref(false)
const actSort = useServerSort(loadActivity)
const sectionOptions = computed(() => facetOptions(actFacets.value.section))
const typeOptions = computed(() => facetOptions(actFacets.value.type))

const audit = ref<AuditRow[]>([])
const audTotal = ref(0)
const audFacets = ref<AuditPage['facets']>({ entity: {}, action: {} })
const audEntity = ref<string | null>(null)
const audAction = ref<string | null>(null)
const audQ = ref('')
const audPage = ref(1)
const audLoading = ref(false)
const audSort = useServerSort(loadAudit)
const entityOptions = computed(() => facetOptions(audFacets.value.entity))
const actionOptions = computed(() => facetOptions(audFacets.value.action))

/** подписи селектов фильтров — «значение · N» (число строк считает сервер) */
function facetOptions(facets: Record<string, number>) {
  return Object.entries(facets).map(([value, count]) => ({ label: `${value} · ${count}`, value }))
}
// fixes6: предоценки/гейты/делегирование
const la = ref<{ require_rating: boolean; require_feedback: boolean }>(
  { require_rating: true, require_feedback: true })
const gates = ref<{ self_review_gate: boolean; leader_assessment_gate: boolean; calibration_finished_gate: boolean }>(
  { self_review_gate: false, leader_assessment_gate: true, calibration_finished_gate: true })
const delegation = ref<{ leader_assessment_user_ids: number[]; peer_edit_user_ids: number[] }>(
  { leader_assessment_user_ids: [], peer_edit_user_ids: [] })
const cr = ref<{ freshness_days: number; cycle_start_enabled: boolean
                 min_period_days: number; deadline_days: number
                 deadline_days_baseline: number; deadline_days_probation: number
                 reminders: { enabled: boolean; time: string; interval_days: number
                              max_per_assignment: number } }>(
  { freshness_days: 30, cycle_start_enabled: true,
    min_period_days: 90, deadline_days: 90, deadline_days_baseline: 30, deadline_days_probation: 30,
    reminders: { enabled: true, time: '10:00', interval_days: 1, max_per_assignment: 5 } })
const userOptions = computed(() =>
  users.value.filter((u: any) => u.id).map((u: any) => ({ id: u.id, label: `${u.full_name} (${u.email})` })))

// --- «Пользователи и роли»: смена роли и блокировка — окно последствий (change
// access-rights-matrix); диалог грузит impact сам, вкладка только перечитывает список ---
const roleDialogVisible = ref(false)
const roleDialogUser = ref<AdminUserRow | null>(null)
const roleDialogPreset = ref<boolean | null>(null)
function openRoleDialog(u: AdminUserRow, presetActive: boolean | null = null) {
  roleDialogUser.value = u
  roleDialogPreset.value = presetActive
  roleDialogVisible.value = true
}
async function reloadUsers() {
  users.value = await adminApi.users()
}
// ?role= из адреса (ссылка «пользователей роли» из матрицы прав): применяется один
// раз, адрес очищается — правило реестров (как у ссылок запуска/версии)
watch(() => route.query.role, (wanted) => {
  if (typeof wanted !== 'string' || !roles.includes(wanted)) return
  userRole.value = wanted
  void router.replace({ query: { ...route.query, role: undefined } })
}, { immediate: true })

onMounted(async () => {
  // грузит своё только открытая панель (панель без права не монтируется)
  if (open('users')) users.value = await adminApi.users()
  if (open('settings')) await loadSettings()
  loadActivity()
  loadAudit()
})

/** настройки цикла, правила и матрица прав — панели «Настройки цикла», «Правила
 *  повышений», «Права доступа» и «Оргструктура» (одно право настроек) */
async function loadSettings() {
  const st = await adminApi.settings()
  s.value = { self_min_ach: st.self_min_ach, self_max_ach: st.self_max_ach,
    self_max_chars: st.self_max_chars, peers_min: st.peers_min, peers_max: st.peers_max }
  w.value = st.autocalibration_weights as Record<string, number>
  r.value = {
    ...st.raise_rules as Record<string, unknown>,
    max_raise_pct: { C: 10, B: 20, A: 30, ...((st.raise_rules as any)?.max_raise_pct || {}) },
  } as any
  la.value = { require_rating: true, require_feedback: true, ...(st.leader_assessment as any) }
  gates.value = { self_review_gate: false, leader_assessment_gate: true, calibration_finished_gate: true,
                  ...(st.workflow_gates as any) }
  delegation.value = { leader_assessment_user_ids: [], peer_edit_user_ids: [],
                       ...(st.delegation as any) }
  cr.value = { freshness_days: 30, cycle_start_enabled: true,
               min_period_days: 90, deadline_days: 90, deadline_days_baseline: 30,
               deadline_days_probation: 30,
               reminders: { enabled: true, time: '10:00', interval_days: 1,
                            max_per_assignment: 5 },
               ...(st.competency_reassessment as any) }
}

/** одна страница журнала текущими фильтрами — та же для таблицы и для выгрузки */
function listActivity(page: number) {
  return adminApi.activity({
    section: actSection.value || undefined, type: actType.value || undefined,
    q: actQ.value.trim() || undefined,
    page, page_size: JOURNAL_PAGE_SIZE, ...actSort.query(),
  })
}

async function loadActivity() {
  if (!auth.can('ROLE_R_ACTIVITY')) return
  actLoading.value = true
  try {
    const res = await listActivity(actPage.value)
    activity.value = res.items
    actTotal.value = res.total
    actFacets.value = res.facets
  } catch { /* недоступно */ } finally { actLoading.value = false }
}

/** «Скачать таблицу»: все записи под фильтрами, страница за страницей */
const loadAllActivity = () => fetchAll(listActivity, JOURNAL_PAGE_SIZE)

function reloadActivity() { actPage.value = 1; loadActivity() }
function onActPage(p: number) { actPage.value = p; loadActivity() }
let actDebounce: ReturnType<typeof setTimeout> | undefined
function onActSearch() {
  clearTimeout(actDebounce)
  actDebounce = setTimeout(reloadActivity, 300)
}

/** одна страница журнала текущими фильтрами — та же для таблицы и для выгрузки */
function listAudit(page: number) {
  return adminApi.audit({
    entity: audEntity.value || undefined, action: audAction.value || undefined,
    q: audQ.value.trim() || undefined,
    page, page_size: JOURNAL_PAGE_SIZE, ...audSort.query(),
  })
}

async function loadAudit() {
  if (!auth.can('ROLE_R_AUDIT')) return
  audLoading.value = true
  try {
    const res = await listAudit(audPage.value)
    audit.value = res.items
    audTotal.value = res.total
    audFacets.value = res.facets
  } catch { /* недоступно */ } finally { audLoading.value = false }
}

/** «Скачать таблицу»: все записи под фильтрами, страница за страницей */
const loadAllAudit = () => fetchAll(listAudit, JOURNAL_PAGE_SIZE)

function reloadAudit() { audPage.value = 1; loadAudit() }
function onAudPage(p: number) { audPage.value = p; loadAudit() }
let audDebounce: ReturnType<typeof setTimeout> | undefined
function onAudSearch() {
  clearTimeout(audDebounce)
  audDebounce = setTimeout(reloadAudit, 300)
}

function deviceLabel(ua: string): string {
  if (!ua) return '—'
  if (/iPhone|iPad|Android|Mobile/i.test(ua)) return 'мобильное'
  if (/Macintosh|Mac OS/i.test(ua)) return 'macOS'
  if (/Windows/i.test(ua)) return 'Windows'
  if (/Linux/i.test(ua)) return 'Linux'
  return ua.slice(0, 40)
}

async function assignByEmail() {
  if (!assignEmail.value.trim()) return
  try {
    await adminApi.ensureUser(assignEmail.value.trim().toLowerCase(), assignRole.value)
    toast.add({  severity: 'success', summary: `Роль назначена: ${assignEmail.value}`, life: 4000 })
    assignEmail.value = ''
    users.value = await adminApi.users()
  } catch { /* raise уже тостит ошибку глобально — второй канал не дублируем */ }
}

/** лимиты пиров: 0 ≤ min ≤ max на клиенте (Ф1) — сервер проверит то же при
 *  сохранении настроек и при каждом выборе пиров сотрудником; пустое поле — не
 *  ноль, а незаполненный предел, такой набор запрос не покидает */
const peersLimitsError = computed(() => {
  const min = s.value.peers_min
  const max = s.value.peers_max
  if (typeof min !== 'number' || typeof max !== 'number' || min < 0 || max < 0) {
    return 'Пределы — числа от нуля.'
  }
  if (min > max) return 'Минимум пиров не может быть больше максимума.'
  return ''
})

/** поля лимитов сохраняются отдельным запросом: ошибочный набор запрос не
 *  покидает форму — причина видна у полей */
async function savePeerLimits() {
  if (peersLimitsError.value) return
  await adminApi.putSettings({ peers_min: s.value.peers_min, peers_max: s.value.peers_max })
}

async function save(cur: any) {
  // прочие поля сохраняют всё разом: при ошибочных лимитах пиров уходим —
  // причина уже показана у их полей, невалидный набор на сервер не уходит
  if (peersLimitsError.value) return
  await adminApi.putSettings({
    self_min_ach: cur.self_min_ach, self_max_ach: cur.self_max_ach,
    self_max_chars: cur.self_max_chars, peers_min: cur.peers_min, peers_max: cur.peers_max })
}
async function saveWeights() {
  await adminApi.putSettings({ autocalibration_weights: w.value })
}
async function saveLeaderAssessment() {
  await adminApi.putSettings({ leader_assessment: la.value })
}
async function saveGates() {
  await adminApi.putSettings({ workflow_gates: gates.value })
  // состояние гейтов — в каталоге машин (значки на графике): при следующем входе в раздел
  // «Схемы переходов» каталог перечитается
  useMachinesCatalog().invalidate()
}
async function saveDelegation() {
  await adminApi.putSettings({ delegation: delegation.value })
}
async function saveReassessment() {
  await adminApi.putSettings({ competency_reassessment: cr.value })
}
async function saveRules() {
  await adminApi.putSettings({ raise_rules: r.value })
}
</script>

<style scoped>
.assign-row { display: flex; gap: 10px; align-items: center; margin-bottom: 10px; flex-wrap: wrap; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.settings { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; }
.settings label { display: flex; flex-direction: column; gap: 6px; font-size: 0.85rem; }
.small { font-size: 0.78rem; }
.diff { font-size: 0.72rem; max-width: 480px; overflow: auto; background: var(--t-surface-alt-2); padding: 6px; border-radius: 6px; }
.delegate-block { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px; }
.delegate-block label { display: flex; flex-direction: column; gap: 6px; font-size: 0.85rem; }
.peers-error { color: var(--t-danger); font-size: 0.82rem; }
</style>
