<template>
  <!-- Карточка запуска = карточка цикла, центр управления (приказ 21.12: «управление
       циклом должно быть из карточки циклов», дашборд — просмотр). Вкладка
       «Управление» (по умолчанию): гайд стадии (что происходит / кто что делает —
       контракт Г), «С чем работает администратор» (ссылки разделов по стадии,
       числа-ссылки — Т5), «Действия» (переходы стейт-машины с preflight-диалогом
       на старте и пресеты напоминаний — перенесены с дашборда). Состав людьми и
       разбивками (каждое число — ссылка на отфильтрованный список, Т5),
       исключённые и вне состава — поимённо с причинами, настройки, проверка
       (живая по циклу + снимок на момент запуска) — вкладками (?tab=). Списки —
       постранично с сервера (масштаб 500–1000). Черновик карточки не имеет —
       продолжается в мастере; возврат к списку — крошка-родитель каркаса -->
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

      <!-- шапка состояния: стадия плашкой + что она означает словами (К5),
           период и дедлайны — как на дашборде -->
      <div class="stage-line" data-testid="cycle-launch-cycle">
        <Tag :value="stageLabel"
             :severity="cycleStage === 'cancelled' ? 'danger' : cycleStage === 'closed' ? 'success' : 'info'"
             data-testid="cycle-launch-stage" />
        <span class="muted small" data-testid="cycle-launch-stage-hint">{{ stageHint }}</span>
        <span v-if="cycle" class="muted small" data-testid="cycle-launch-period">период: {{ periodText }}</span>
      </div>
      <div v-if="Object.keys(deadlines).length" class="deadlines" data-testid="cycle-launch-deadlines">
        <div v-for="(d, s) in deadlines" :key="s" class="muted small">
          {{ CYCLE_STAGE_NAMES[s] || s }}: до {{ String(d).slice(0, 10) }}
        </div>
      </div>

      <!-- списки и управление — вкладкой в адресе (?tab=); «Управление» — по умолчанию -->
      <Tabs :value="tab" lazy @update:value="switchTab">
        <TabList>
          <Tab value="manage" data-testid="cl-tab-manage">Управление</Tab>
          <Tab value="composition" data-testid="cl-people-composition">
            Состав ({{ totals.composition }})</Tab>
          <Tab value="excluded" data-testid="cl-people-excluded">
            Исключены ({{ totals.excluded }})</Tab>
          <Tab value="out" data-testid="cl-people-out">
            Вне состава ({{ totals.out }})</Tab>
          <Tab value="settings" data-testid="cl-tab-settings">Настройки</Tab>
          <Tab value="check" data-testid="cl-tab-check">Проверка</Tab>
        </TabList>
        <TabPanels>
          <!-- «Управление»: гайд стадии, разделы по стадии, действия стадии -->
          <TabPanel value="manage">
            <CycleGuideCard :guide="guide" :failed="guideFailed" @retry="loadGuide" />

            <!-- (2) разделы, с которыми администратор работает на стадии — из гайда
                 сервера (один источник — приказ 21.12); адрес строит роутер (строка
                 с query из ответа), видны по праву — «право раньше списка» (Ф2) -->
            <section class="block" data-testid="cycle-launch-workbench">
              <h3>С чем работает администратор</h3>
              <div class="wb-links">
                <span v-for="(l, i) in workbench" :key="l.title" class="wb-link">
                  <RouterLink :to="l.to" class="ulink" :data-testid="`cl-wb-${i}`">{{ l.title }}</RouterLink>
                  <template v-if="l.count != null"> — {{ l.count }}</template>
                </span>
              </div>
              <p v-if="!workbench.length" class="muted small" style="margin:0">
                На этой стадии отдельных разделов нет.
              </p>
            </section>

            <!-- (3) действия стадии: переходы (доступность — ответ сервера) и
                 напоминания по пресетам; перенесено с дашборда как есть -->
            <section class="block" data-testid="cycle-launch-actions">
              <h3>Действия</h3>
              <!-- переходы стейт-машины: кнопки из каталога, причины блокировки — в тултипе -->
              <div class="transitions">
                <template v-for="trItem in transitions" :key="trItem.name">
                  <Button v-if="trItem.allowed" :label="trItem.label" size="small"
                          :loading="busy && busyTransition === trItem.name"
                          :severity="trItem.name === 'cancel' ? 'danger' : trItem.name === 'finish' ? 'success' : undefined"
                          :text="trItem.name === 'cancel'"
                          :data-testid="`cl-transition-${trItem.name}`" @click="applyTransition(trItem)" />
                  <Button v-else :label="trItem.label" size="small" severity="secondary" text disabled
                          :data-testid="`cl-transition-${trItem.name}`"
                          v-tooltip.top="{ value: trItem.reasons.join('\n') || 'недостаточно прав', class: 'tip-wide' }" />
                </template>
                <!-- переходы цикла — рядом с действиями (Н12): в журнале цикла живёт и
                     причина отмены (журнал запуска в шапке — о другом) -->
                <EntityTransitionsLink v-if="auth.can('ROLE_R_AUDIT') && cycleId"
                                       label="Переходы цикла →" small
                                       testid="cycle-cancel-transitions-link"
                                       :to="{ entityType: 'review_cycle', entityId: cycleId }" />
                <span v-if="!transitions.length" class="muted small">переходов у стадии нет</span>
              </div>
              <!-- напоминания: пресеты стадии от сервера; «Перейти» — действие-ссылка -->
              <div v-for="a in actions" :key="a.code" class="action-row">
                <span class="action-title">{{ a.title }}</span>
                <Button v-if="a.template && canBroadcast" label="Напомнить" size="small" text
                        :loading="busyAction === a.code"
                        v-tooltip.top="`Масс-уведомление ${a.count} сотрудникам`"
                        :data-testid="`cl-remind-${a.code}`" @click="runAction(a)" />
                <Button v-else-if="a.href" label="Перейти" size="small" text
                        @click="router.push(a.href!)" />
              </div>
              <p v-if="!actions.length" class="muted small" style="margin:6px 0 0">
                Напоминаний для стадии нет.
              </p>
            </section>
          </TabPanel>

          <!-- состав запуска: числа-ссылки (Т5) на вкладки списков; разбивки —
               «значение — число», клик открывает состав с фильтром в адресе.
               На подготовке состав правится с карточки (order:25): добавить
               участников, исключить с причиной, вернуть исключённых -->
          <TabPanel value="composition">
            <div data-testid="cycle-launch-composition">
            <div class="comp-head">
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
              <Button v-if="canEditComposition" icon="pi pi-user-plus" label="Добавить участников"
                      size="small" data-testid="cl-add-participants"
                      v-tooltip.top="{ value: 'Выбрать исключённых и вне состава\n\nВключить в цикл одним запросом', class: 'tip-wide' }"
                      @click="addVisible = true" />
            </div>
            <div v-if="overview?.facets" class="facets">
              <span v-for="f in overview.facets.org_units" :key="`u${f.id}`" class="facet">
                <RouterLink :to="filterLink('org_unit', f.id)" class="ulink">{{ f.name }}</RouterLink>
                — {{ f.count }}</span>
              <span v-for="f in overview.facets.grades" :key="`g${f.grade}`" class="facet">
                <RouterLink :to="filterLink('grade', f.grade)" class="ulink">{{ f.grade }}</RouterLink>
                — {{ f.count }}</span>
            </div>
            <AppTable attention-exempt="состав: состав запуска — правят до старта (исключают и добавляют), у строки нет «закрыто»"
                      class="people-table" :value="people.rows" row-key="employee_id" size="small"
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
              <!-- действия — только на подготовке и только держателю права (Ф2);
                   после старта состав правят до-джойном на вкладке «Проверка» -->
              <Column v-if="canEditComposition" header="Действия" style="width: 90px"
                      frozen align-frozen="right">
                <template #body="{ data: r }">
                  <Button icon="pi pi-user-minus" text rounded size="small" severity="danger"
                          aria-label="Исключить"
                          v-tooltip.top="'Исключить из цикла — с причиной (пресет + комментарий)'"
                          :data-testid="`cl-exclude-${r.employee_id}`" @click="openExclude(r)" />
                </template>
              </Column>
            </AppTable>
            </div>
          </TabPanel>
          <TabPanel value="excluded">
            <p class="muted small" style="margin:0 0 10px">
              Исключены из состава с причиной: не получат заданий цикла.
            </p>
            <AppTable attention-exempt="состав: исключённые из запуска с причинами — поимённый список, возвращают отдельным действием"
                      :value="people.rows" row-key="employee_id" size="small"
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
              <Column v-if="canEditComposition" header="Действия" style="width: 90px"
                      frozen align-frozen="right">
                <template #body="{ data: r }">
                  <Button icon="pi pi-replay" text rounded size="small" severity="success"
                          aria-label="Вернуть в цикл"
                          v-tooltip.top="{ value: 'Снять исключение\n\nСотрудник снова участник цикла', class: 'tip-wide' }"
                          :data-testid="`cl-include-${r.employee_id}`"
                          @click="includeParticipants([r.employee_id])" />
                </template>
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
            <AppTable attention-exempt="состав: вне состава запуска — сотрудники цикла с пометкой, списка работы не образует"
                      :value="people.rows" row-key="employee_id" size="small"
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
              <Column v-if="canEditComposition" header="Действия" style="width: 90px"
                      frozen align-frozen="right">
                <template #body="{ data: r }">
                  <Button icon="pi pi-replay" text rounded size="small" severity="success"
                          aria-label="Вернуть в состав"
                          v-tooltip.top="'Вернуть в состав запуска — из пометки «вне состава запуска»'"
                          :data-testid="`cl-include-${r.employee_id}`"
                          @click="includeParticipants([r.employee_id])" />
                </template>
              </Column>
            </AppTable>
          </TabPanel>

          <!-- настройки, применённые запуском; «Предыдущий цикл» из настроек убран
               (приказ 20.12) — карточка его больше не показывает -->
          <TabPanel value="settings">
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
          </TabPanel>

          <!-- проверка: живая — по составу цикла сейчас (находка называет сотрудников,
               пиры правятся на месте для ЭТОГО цикла — приказ 21.12). Снимок «при
               запуске» убран (order:37 «проверка состава дублирует блок проверка при
               запуске — не дублируй»): одна информация — один блок, актуальные
               находки живой проверки их покрывают -->
          <TabPanel value="check">
            <section class="block" data-testid="cycle-launch-live-check">
              <h3>Проверка состава</h3>
              <p v-if="liveCheckBusy && !liveCheck" class="muted small" style="margin:0">
                Проверяем состав…
              </p>
              <template v-else-if="liveCheck">
                <div v-for="issue in liveCheck.blocking" :key="`lb${issue.code}`"
                     class="issue issue-blocking" data-testid="cycle-live-check-blocking">
                  <div class="issue-text">{{ issue.text }}</div>
                  <AppTable attention-exempt="выбор: находка живой проверки — поимённый список исправлений, читают и идут дальше"
                            :value="issue.employees" row-key="id" size="small"
                            table-testid="cl-live-blocking-rows"
                            filters-exempt="находка — короткий поимённый список исправлений, не реестр"
                            empty-text="Сотрудников в находке нет">
                    <Column header="Сотрудник" style="min-width: 220px">
                      <template #body="{ data: p }">
                        <RouterLink :to="`/staff/${p.id}`" target="_blank" rel="noopener" class="ulink">
                          <b>{{ p.name }}</b>
                        </RouterLink>
                      </template>
                    </Column>
                  </AppTable>
                </div>
                <div v-for="issue in liveCheck.warnings" :key="`lw${issue.code}`"
                     class="issue issue-warning" data-testid="cycle-live-check-warning">
                  <div class="issue-text">{{ issue.text }}</div>
                  <AppTable attention-exempt="выбор: предупреждение живой проверки — поимённый список, читают и идут дальше"
                            :value="issue.employees" row-key="id" size="small"
                            table-testid="cl-live-warning-rows"
                            filters-exempt="находка — короткий поимённый список исправлений, не реестр"
                            empty-text="Сотрудников в находке нет">
                    <Column header="Сотрудник" style="min-width: 220px">
                      <template #body="{ data: p }">
                        <RouterLink :to="`/staff/${p.id}`" target="_blank" rel="noopener" class="ulink">
                          <b>{{ p.name }}</b>
                        </RouterLink>
                      </template>
                    </Column>
                    <!-- действия — только там, где применимы (нет пиров) -->
                    <Column v-if="issue.code === 'no_peers'" header="Действия" style="width: 130px"
                            frozen align-frozen="right">
                      <template #body="{ data: p }">
                        <Button icon="pi pi-users" text rounded size="small" severity="success"
                                aria-label="Пиры…"
                                v-tooltip.top="'Пиры сотрудника — добавить на месте, в этом цикле'"
                                :data-testid="`cl-live-peers-${p.id}`" @click="openPeers(p)" />
                        <Button icon="pi pi-external-link" text rounded size="small"
                                aria-label="Сотрудники"
                                v-tooltip.top="'Открыть карточку в разделе «Сотрудники» — в соседней вкладке'"
                                :data-testid="`cl-live-staff-${p.id}`" @click="openStaff(p)" />
                      </template>
                    </Column>
                  </AppTable>
                </div>
                <p v-if="!liveCheck.blocking.length && !liveCheck.warnings.length"
                   class="state-ok" data-testid="cycle-live-check-clean">
                  Проблем нет: у каждого есть руководитель, оценивающие по типам и пиры.
                </p>
              </template>
              <div v-else-if="liveCheckFailed" class="muted small">
                Проверка не загрузилась — посмотрите позже или повторите сейчас.
                <Button label="Повторить" size="small" text icon="pi pi-refresh"
                        data-testid="cycle-live-check-retry" @click="loadLiveCheck" />
              </div>
            </section>

            <!-- ассесменты участников — состав ассесментов цикла ведут отсюда, с
                 карточки (Н10), с подготовки до закрытия (order:36): отчёт
                 показывает только решения, возможные в состоянии сотрудника -->
            <section v-if="canDoJoin" class="block" data-testid="cycle-launch-dojoin">
              <h3>Ассесменты участников</h3>
              <p class="muted small" style="margin:0 0 8px">
                Хвосты, свежие результаты и дубли по каждому участнику — с решением,
                которое сейчас можно сделать, и пояснением, что произойдёт.
              </p>
              <Button icon="pi pi-user-plus" label="Открыть ассесменты участников" size="small" text
                      data-testid="cl-dojoin-btn"
                      v-tooltip.top="{ value: 'Решение по каждому участнику\n\nВключить открытую сессию в цикл\nЗачесть свежий результат\nЗапустить новый\nОповестить о хвосте\nИли не включать', class: 'tip-wide' }"
                      @click="dojoinVisible = true" />
            </section>
          </TabPanel>
        </TabPanels>
      </Tabs>

      <!-- старт сбора ачивок — только через preflight-отчёт (change 5); решение
           и переход внутри диалога, после успеха карточка перечитывает стадию -->
      <CyclePreflightDialog v-if="cycleId" mode="start" transition-name="start_self_review"
                            :cycle-id="cycleId" :visible="preflightVisible"
                            @update:visible="preflightVisible = $event" @started="onStageChanged" />

      <!-- до-джойн (Н10): решение по строке в начатый цикл — перенесено с дашборда;
           после применения карточка перечитывает состав и живую проверку -->
      <CyclePreflightDialog v-if="cycleId" mode="dojoin" :cycle-id="cycleId"
                            :visible="dojoinVisible"
                            @update:visible="dojoinVisible = $event" @applied="onParticipantsChanged" />

      <!-- пиры находки «нет пиров» — ЭТОГО цикла (приказ 21.12); после сохранения
           живая проверка перечитывается, строка уходит -->
      <PeerEditDialog v-if="peersTarget && cycleId" :employee-id="peersTarget.id"
                      :employee-name="peersTarget.name" :cycle-id="cycleId"
                      @close="peersTarget = null" @saved="void loadLiveCheck()" />

      <!-- отмена цикла — с причиной (order:79/Ф6): пресет из справочника +
           комментарий; причину требует и хранит сервер (журнал переходов) -->
      <ReasonDialog v-model:visible="cancelVisible" header="Отменить цикл"
                    dict-code="cycle-cancel-reason" confirm-label="Отменить цикл"
                    test-id="cycle-cancel-reason-dialog" :busy="busy && busyTransition === 'cancel'"
                    @confirm="confirmCancel">
        <!-- модалка называет последствия (решение 12, ночь-3; гайд-схема — в FAQ) -->
        <p style="margin:0" data-testid="cycle-cancel-effects">
          Открытые задания цикла — анкеты, возвраты, оценки пиров — будут отменены, запуски
          ассесментов отменяются (сессии без открытых заданий — целиком). Выполненное остаётся
          в истории. Калибровочные сессии отмена не трогает — их закрывает ведущий. Повторное
          открытие и новый старт поставят задания заново.
        </p>
      </ReasonDialog>

      <!-- исключение участника на подготовке — с причиной (order:25/Ф6) -->
      <ReasonDialog v-model:visible="excludeVisible" header="Исключить из цикла"
                    dict-code="cycle-exclude-reason" confirm-label="Исключить"
                    test-id="cycle-exclude-reason-dialog" :busy="busyExclude"
                    @confirm="confirmExclude" />

      <!-- добавить участников (order:25): выбор из исключённых и вне состава,
           включение одним запросом (Т7) -->
      <Dialog v-model:visible="addVisible" modal header="Добавить участников"
              :style="{ width: 'min(760px, 94vw)' }" data-testid="cl-add-dialog">
        <p class="muted small" style="margin:0 0 8px">
          Сотрудники вне состава цикла: исключённые вручную и вне состава запуска.
          Выбранные вернутся в состав одним действием.
        </p>
        <p v-if="addBusy && !addRows.length" class="muted small" data-testid="cl-add-loading">
          Загружаем список…
        </p>
        <AppTable v-else attention-exempt="выбор: выбор сотрудников для возврата в состав в модалке — отмечают и включают одним действием"
                  :value="addRows" row-key="employee_id" size="small"
                  table-testid="cl-add-rows" :exportable="false"
                  :selected-keys="addSelectedSet" @toggle-key="toggleAdd"
                  filters-exempt="выбор в модалке — короткий список вне состава, не реестр"
                  empty-text="Вне состава никого нет — все активные уже в составе">
          <Column header="Сотрудник" style="min-width: 220px">
            <template #body="{ data: r }">
              <RouterLink :to="`/staff/${r.employee_id}`" target="_blank" rel="noopener" class="ulink">
                <b>{{ r.name }}</b>
              </RouterLink>
            </template>
          </Column>
          <Column header="Группа" style="width: 180px">
            <template #body="{ data: r }">{{ r.group === 'excluded' ? 'исключён' : 'вне состава запуска' }}</template>
          </Column>
          <Column header="Причина" style="min-width: 180px">
            <template #body="{ data: r }">{{ r.reason || '—' }}</template>
          </Column>
        </AppTable>
        <template #footer>
          <Button label="Отмена" text @click="addVisible = false" />
          <Button :label="`Включить выбранных (${addSelected.length})`" severity="success"
                  :disabled="!addSelected.length" :loading="busyInclude"
                  data-testid="cl-add-ok" @click="confirmAdd" />
        </template>
      </Dialog>
    </template>
  </div>
</template>

<script setup lang="ts">
import EntityTransitionsLink from './EntityTransitionsLink.vue'
import AppTable from './AppTable.vue'
import CycleGuideCard from './CycleGuideCard.vue'
import type { CycleGuide } from './CycleGuideCard.vue'
import CyclePreflightDialog from './CyclePreflightDialog.vue'
import PeerEditDialog from './PeerEditDialog.vue'
import ReasonDialog from './ReasonDialog.vue'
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
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { useToast } from 'primevue/usetoast'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { cycleLaunchApi, positionsApi, reviewsApi,
         type CycleAction, type CycleLaunchCard as Card, type CycleLaunchPeople,
         type CycleTransition, type PositionOut } from '../api/endpoints'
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
const toast = useToast()

const launch = ref<Card | null>(null)
const failed = ref(false)

const title = computed(() => launch.value ? launchTitle(launch.value) : '')
const cycleName = computed(() => launch.value?.cycle?.name || launch.value?.params.settings.name || '—')
const cycle = computed(() => launch.value?.cycle || null)
const cycleId = computed(() => cycle.value?.id ?? null)
const cycleStage = computed(() => cycle.value?.stage || '')
const deadlines = computed(() => (launch.value?.cycle?.stage_deadlines || {}) as Record<string, string>)
const periodText = computed(() => {
  const c = cycle.value
  if (!c) return '—'
  if (c.period_start && c.period_end) return `${c.period_start.slice(0, 10)} — ${c.period_end.slice(0, 10)}`
  if (c.period_start) return `с ${c.period_start.slice(0, 10)}`
  if (c.period_end) return `по ${c.period_end.slice(0, 10)}`
  return 'не задан'
})
const stageLabel = computed(() => {
  const stage = cycleStage.value
  return stage ? (CYCLE_STAGE_NAMES[stage] || stage) : '—'
})
const stageHint = computed(() => CYCLE_STAGE_HINTS[cycleStage.value] || '—')
/** право правки состава на подготовке (Ф2): после старта состав ведут
 *  ассесментами участников на вкладке «Проверка» */
const canEditComposition = computed(() =>
  cycleStage.value === 'preparation' && auth.can('ROLE_U_CYCLE_PARTICIPANTS'))

// --- вкладки карточки: управление / состав / исключены / вне состава / настройки / проверка
type TabKey = 'manage' | 'composition' | 'excluded' | 'out' | 'settings' | 'check'
const PEOPLE_TABS: TabKey[] = ['composition', 'excluded', 'out']
const TABS: TabKey[] = ['manage', ...PEOPLE_TABS, 'settings', 'check']
type PeopleTab = Exclude<TabKey, 'manage' | 'settings' | 'check'>
const GROUPS: Record<PeopleTab, 'composition' | 'excluded' | 'out_of_scope'> = {
  composition: 'composition', excluded: 'excluded', out: 'out_of_scope',
}
const PAGE = 50
const tab = ref<TabKey>('manage')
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
  const next = (TABS as string[]).includes(String(v)) ? String(v) as TabKey : 'manage'
  if (tab.value !== next) {
    tab.value = next
    void router.replace(tabLink(next))
  }
}
// ссылки гайда («Состав», «Настройки») меняют только ?tab= (order:24: «ссылки …
// не открывают соответствующие табы») — компонент не перемонтируется, вкладку
// переключает адрес
watch(() => route.query.tab, (v) => {
  const key = String(v || '')
  if (!key || key === tab.value || !(TABS as string[]).includes(key)) return
  tab.value = key as TabKey
})

function peopleParams(): Parameters<typeof cycleLaunchApi.people>[1] {
  return {
    group: GROUPS[tab.value as PeopleTab], q: q.value.trim() || null,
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
    totals.value[tab.value as PeopleTab] = people.value.total
  } catch { /* raise уже показал ошибку */ } finally {
    loading.value = false
  }
}
function onPage(e: { page: number }) {
  page.value = e.page + 1
  void loadPeople()
}
// вкладка и пришедшие ссылкой фильтры меняются без перемонтирования; люди
// загружаются только на вкладках списков — «Управление» их не тянет;
// «Проверка» перечитывает живой отчёт при каждом входе
watch(tab, (next) => {
  page.value = 1; q.value = ''; functionalGroup.value = null
  position.value = null; reason.value = null
  if (isPeopleTab(next)) void loadPeople()
  else if (next === 'check') void loadLiveCheck()
})
watch(linkUnit, () => { if (isPeopleTab(tab.value)) { page.value = 1; void loadPeople() } })
watch(linkGrade, () => { if (isPeopleTab(tab.value)) { page.value = 1; void loadPeople() } })
let qDebounce: ReturnType<typeof setTimeout> | undefined
watch(q, () => {
  clearTimeout(qDebounce)
  qDebounce = setTimeout(() => {
    if (isPeopleTab(tab.value)) { page.value = 1; void loadPeople() }
  }, 300)
})

watch([functionalGroup, position, reason], () => {
  if (isPeopleTab(tab.value)) { page.value = 1; void loadPeople() }
})

function isPeopleTab(t: TabKey): t is PeopleTab {
  return (PEOPLE_TABS as string[]).includes(t)
}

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

// --- «Управление»: гайд стадии, разделы стадии, действия стадии -------------------
/** гайд стадии с сервера (контракт Г: что происходит / кто что делает / workbench);
 *  ошибка — блок состояния с «Повторить», карточка без гайда не пустая */
const guide = ref<CycleGuide | null>(null)
const guideFailed = ref(false)

async function loadGuide() {
  if (!cycleId.value) return
  try {
    guide.value = await reviewsApi.cycleGuide(cycleId.value)
    guideFailed.value = false
  } catch { guideFailed.value = true } // raise уже показал ошибку
}

/** «С чем работает администратор»: из гайда сервера (один источник для карточки —
 *  приказ 21.12); адрес строит роутер (строка с query из ответа — не <a href>),
 *  пункт виден по праву из ответа (Ф2), число — рядом со ссылкой (Т5) */
const workbench = computed(() => {
  if (!guide.value) return []
  return guide.value.workbench
    .filter((w) => !w.perm || auth.can(w.perm))
    .map((w) => ({ title: w.title, to: w.route, count: w.count }))
})

// --- действия стадии: переходы и напоминания (перенесены с дашборда) --------------
const transitions = ref<CycleTransition[]>([])
const actions = ref<CycleAction[]>([])
const busy = ref(false)
const busyTransition = ref('')
const busyAction = ref('')
const canBroadcast = computed(() => auth.can('ROLE_C_CYCLE_BROADCAST'))

async function loadControl() {
  if (!cycleId.value) {
    transitions.value = []; actions.value = []
    guide.value = null; guideFailed.value = false
    return
  }
  try {
    const [tr, acts] = await Promise.all([
      reviewsApi.transitions(cycleId.value),
      reviewsApi.cycleActions(cycleId.value),
      loadGuide(), // своей ошибки не бросает: гайд не валит переходы и пресеты
    ])
    transitions.value = tr.transitions
    actions.value = acts
  } catch { /* raise уже показал ошибку */ }
}

async function onStageChanged() {
  // стадия сменилась: перечитываем запуск (стадия/подпись/состав), переходы и пресеты
  try {
    launch.value = await cycleLaunchApi.card(props.launchId)
  } catch { /* raise уже показал ошибку */ }
  await loadControl()
}

async function applyTransition(trItem: CycleTransition) {
  if (!cycleId.value) return
  // старт сбора ачивок идёт через preflight-диалог: решения по ассесментам
  // обязательны (change 5) — слепого автозапуска больше нет
  if (trItem.name === 'start_self_review') {
    preflightVisible.value = true
    return
  }
  // отмена — только через модалку причины (order:79/Ф6: «если отмена, то почему»)
  if (trItem.name === 'cancel') {
    cancelVisible.value = true
    return
  }
  await doApplyTransition(trItem.name, trItem.to)
}

/** применение перехода после модалки: причина уходит в журнал сущности */
async function doApplyTransition(name: string, to: string,
                                 reason?: string, comment?: string) {
  if (!cycleId.value) return
  busy.value = true
  busyTransition.value = name
  try {
    await reviewsApi.applyTransition(cycleId.value, name, undefined, reason, comment)
    toast.add({ severity: 'success', summary: `Стадия: ${CYCLE_STAGE_NAMES[to] || to}`, life: 4000 })
    await onStageChanged()
  } catch {
    // причину отказа показывает глобальный канал (raise); карточка лишь перечитывает
    // доступность переходов — кнопка гаснет вместе со свежим отчётом
    await loadControl()
  } finally { busy.value = false; busyTransition.value = '' }
}

/** подтверждённая в ReasonDialog отмена: пресет + комментарий — на сервер */
async function confirmCancel({ reason, comment }: { reason: string; comment: string }) {
  await doApplyTransition('cancel', 'cancelled', reason, comment)
  cancelVisible.value = false
}

async function runAction(a: CycleAction) {
  if (!cycleId.value || !a.template || !a.employee_ids?.length) return
  busyAction.value = a.code
  try {
    const r = await reviewsApi.broadcast(cycleId.value, {
      employee_ids: a.employee_ids, template: a.template,
    })
    toast.add({ severity: 'success', summary: `Напоминание отправлено (${r.sent})`, life: 4000 })
  } catch { /* отказ API тостит глобальный канал */ } finally { busyAction.value = '' }
}

// --- preflight перед стартом сбора ачивок (change 5): решения в диалоге -----------
const preflightVisible = ref(false)

// --- отмена и правка состава ------------------------------------------------------
/** модалки причины: отмена цикла (order:79) и исключение участника (order:25) */
const cancelVisible = ref(false)
const excludeVisible = ref(false)
const busyExclude = ref(false)
const excludeTarget = ref<{ id: number; name: string } | null>(null)
function openExclude(r: { employee_id: number; name: string }) {
  excludeTarget.value = { id: r.employee_id, name: r.name }
  excludeVisible.value = true
}

/** исключение с причиной: пресет и комментарий — одной строкой note (сервер
 *  хранит её на строке исключения и в журнале) */
async function confirmExclude({ reason, comment }: { reason: string; comment: string }) {
  if (!excludeTarget.value || !cycleId.value) return
  busyExclude.value = true
  try {
    // единая форма причины (Ф6): пресет и комментарий уходят раздельно —
    // сверку со справочником и хранение делает сервер
    await reviewsApi.excludeParticipants(cycleId.value, [excludeTarget.value.id], reason, comment)
    toast.add({ severity: 'success',
                summary: `${excludeTarget.value.name} исключён из цикла`, life: 4000 })
    excludeVisible.value = false
    void loadPeople()
    void loadOverview()
    void loadLiveCheck()
  } catch { /* отказ API тостит глобальный канал */ } finally { busyExclude.value = false }
}

/** включение выбранных — один запрос (Т7); после — перечитываем списки и числа */
async function includeParticipants(ids: number[]) {
  if (!cycleId.value || !ids.length) return
  try {
    const r = await reviewsApi.includeParticipants(cycleId.value, ids)
    toast.add({ severity: 'success', summary: `В цикл возвращено: ${r.included}`, life: 4000 })
    addSelected.value = []
    void loadPeople()
    void loadOverview()
    void loadLiveCheck()
  } catch { /* отказ API тостит глобальный канал */ }
}

// --- добавить участников (order:25): выбор из исключённых и вне состава -----------
const addVisible = ref(false)
const addRows = ref<{ employee_id: number; name: string; group: 'excluded' | 'out';
                      reason: string | null }[]>([])
const addSelected = ref<number[]>([])
const busyInclude = ref(false)
const addBusy = ref(false)
/** выбор — встроенный выбор AppTable (Set ключей строк) */
const addSelectedSet = computed(() =>
  new Set(addSelected.value.map(String)))
function toggleAdd(key: string) {
  const id = Number(key)
  addSelected.value = addSelected.value.includes(id)
    ? addSelected.value.filter((x) => x !== id) : [...addSelected.value, id]
}

async function confirmAdd() {
  if (!cycleId.value || !addSelected.value.length) return
  busyInclude.value = true
  try {
    await includeParticipants([...addSelected.value])
    addVisible.value = false
  } finally { busyInclude.value = false }
}

// окно открылось — составляем список вне состава (оба списка целиком: страницы по 200)
watch(addVisible, (open) => {
  if (!open) { addRows.value = []; addSelected.value = []; return }
  addBusy.value = true
  Promise.all([
    cycleLaunchApi.people(props.launchId, { group: 'excluded', offset: 0, limit: 200 }),
    cycleLaunchApi.people(props.launchId, { group: 'out_of_scope', offset: 0, limit: 200 }),
  ]).then(([excluded, out]) => {
    addRows.value = [
      ...excluded.rows.map((r) => ({ ...r, group: 'excluded' as const })),
      ...out.rows.map((r) => ({ ...r, group: 'out' as const })),
    ]
  }).catch(() => { /* raise уже показал ошибку */ }).finally(() => { addBusy.value = false })
})

// --- до-джойн (Н10): управление ассесментами участников — с карточки --------------
// видимость: право и живой цикл — с подготовки (order:36) до закрытия; отменённый
// и закрытый только читаются (тот же список стадий держит сервер)
const canDoJoin = computed(() =>
  !!cycleStage.value && !['cancelled', 'closed'].includes(cycleStage.value)
  && auth.can('ROLE_U_CYCLE_STAGE'))
const dojoinVisible = ref(false)

/** решение применено: участник мог войти/выйти из состава — перечитываем запуск
 *  (числа вкладок), разбивку и живую проверку; диалог свой отчёт обновляет сам */
async function onParticipantsChanged() {
  try {
    launch.value = await cycleLaunchApi.card(props.launchId)
  } catch { /* raise уже показал ошибку */ }
  void loadOverview()
  void loadLiveCheck()
}

// --- живая проверка состава запущенного цикла (приказ 21.12): вкладка «Проверка» ---
/** находка живой проверки: поимённый список — из ответа сервера (тот же отчёт,
 *  что у мастера: check_composition). types.ts — codegen; локальный тип до него */
type LiveFinding = { code: string; text: string; count: number; employee_ids: number[]
                     employees: { id: number; name: string }[] }
type LiveCheck = { blocking: LiveFinding[]; warnings: LiveFinding[] }
const liveCheck = ref<LiveCheck | null>(null)
const liveCheckBusy = ref(false)
const liveCheckFailed = ref(false)

async function loadLiveCheck() {
  if (!cycleId.value) return
  liveCheckBusy.value = true
  liveCheckFailed.value = false
  try {
    liveCheck.value = await reviewsApi.cycleCheck(cycleId.value) as unknown as LiveCheck
  } catch { liveCheckFailed.value = true } // raise уже показал ошибку
  finally { liveCheckBusy.value = false }
}

/** «Пиры…» из находки: модалка ЭТОГО цикла, после сохранения проверка перечитана */
const peersTarget = ref<{ id: number; name: string } | null>(null)
function openPeers(p: { id: number; name: string }) { peersTarget.value = p }

/** «Сотрудники» — карточка сотрудника в соседней вкладке; адрес строит роутер */
function openStaff(p: { id: number }) {
  const { href } = router.resolve({ path: '/staff', query: { ids: String(p.id) } })
  window.open(href, '_blank', 'noopener')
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
    tab.value = (TABS as string[]).includes(fromQuery) ? fromQuery as TabKey : 'manage'
    if (isPeopleTab(tab.value)) void loadPeople()
    else if (tab.value === 'check') void loadLiveCheck()
    positionsApi.list().then((ps) => { positionOptions.value = ps })
      .catch(() => { /* без справочника фильтр должности пуст, список работает */ })
    void loadOverview()
    void loadControl()
  } catch {
    failed.value = true
  }
}
watch(() => props.launchId, load, { immediate: true })
</script>

<style scoped>
.launch-card { display: flex; flex-direction: column; gap: 12px; }
.head-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 0; }
.stage-line { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.deadlines { display: flex; gap: 14px; flex-wrap: wrap; margin-top: -6px; }
.block { border: 1px solid var(--t-border); border-radius: 10px; padding: var(--sp-3); background: var(--t-surface); }
/* блоки не склеены: между собой ≥ 16 px (order:37, К2) */
.block + .block { margin-top: 16px; }
.block h3 { margin: 0 0 8px; font-size: 1rem; }
.comp-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.settings-grid { display: flex; gap: 28px; flex-wrap: wrap; margin-bottom: 12px; }
.settings-grid > div { display: flex; flex-direction: column; gap: 2px; font-size: 0.9rem; }
.label { font-size: 0.78rem; color: var(--t-text-subtle); }
.wb-links { display: flex; gap: 6px 16px; flex-wrap: wrap; }
.wb-link { white-space: nowrap; }
.transitions { display: flex; flex-wrap: wrap; gap: 6px; }
.action-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 6px; }
.action-title { font-size: 0.84rem; }
.people-table { margin-top: 12px; }
.facets { display: flex; gap: 6px 16px; flex-wrap: wrap; margin: 10px 0; font-size: 0.85rem; }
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
