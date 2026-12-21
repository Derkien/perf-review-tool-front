<template>
  <!-- Мастер импорта (change external-hr-events, доработка 20.12): тело страницы пакета
       (/imports/<тип>/<id>): ступени Проверка → Настройки → Что изменится → Применение →
       Результат. Дальняя открытая ступень — та, на которой стоит пакет (считает сервер):
       дальше не пройти, пока не устранены ошибки и не подтверждены настройки; назад можно
       всегда. Применение — только с обзора последствий и через подтверждение. Заголовок
       страницы, подпись и статус-строка — у страницы пакета; крестика закрытия нет —
       страницу закрывают хлебные крошки и ссылка «К импорту данных» -->
  <section class="wizard" :data-testid="`import-panel-${draft.id}`">
    <!-- шапка мастера: статус и действие над черновиком — доступно с любой ступени
         (удаление — действие над черновиком, не над ступенью; панель действий ступени
         «Проверка» видна только на ней) -->
    <div class="wizard-head">
      <Tag :value="draft.status_label" :severity="IMPORT_STATUS_SEVERITY[draft.status]"
           data-testid="import-status" />
      <span class="spacer" />
      <Button v-if="isDraft" icon="pi pi-trash" label="Удалить черновик" size="small" severity="danger" text
              data-testid="import-delete" @click="remove" />
    </div>

    <Message v-if="draft.status === 'failed'" severity="error" :closable="false" data-testid="import-verdict">
      Применение не удалось — изменения откатаны целиком, данные не изменились, администраторы
      уведомлены. Причина: {{ draft.fail_reason }}. Загрузите файл заново в «Импорте данных».
    </Message>
    <Message v-else :severity="verdict.severity" :closable="false" data-testid="import-verdict">
      {{ verdict.text }}
    </Message>

    <!-- номер ступени — value (PrimeVue печатает его в бейдже): служебный ключ в
         бейдж не попадает; число ошибок — на вкладке «Ошибки» -->
    <Stepper :value="stepNum" class="wizard-steps" @update:value="goTo">
      <StepList>
        <Step v-for="s in steps" :key="s.key" :value="s.num" :disabled="!canOpen(s.key)"
              :data-testid="`import-step-${s.key}`">{{ s.label }}</Step>
      </StepList>
      <StepPanels>
        <!-- 1. Проверка: ошибки файла — строкой, значением и причиной; исправление — в файле
             (загружается взамен черновика) или в справочнике (кнопка в строке, затем
             перепроверка без файла); распознанные строки — рядом -->
        <StepPanel v-if="has('check')" :value="num('check')">
          <p class="step-lead" data-testid="import-check-summary">
            Распознано строк файла: <b>{{ draft.rows_total }}</b> · проходят проверку: <b>{{ draft.rows_ok }}</b>
            <span v-if="draft.rows_errors"> · строк с ошибками: <b class="warn">{{ draft.rows_errors }}</b></span>
          </p>
          <Tabs v-model:value="checkTab">
            <TabList>
              <Tab value="errors">Ошибки{{ draft.conflicts.length ? ` (${draft.conflicts.length})` : '' }}</Tab>
              <Tab value="data">Распознанные строки</Tab>
            </TabList>
            <TabPanels>
              <TabPanel value="errors">
                <AppTable v-if="draft.conflicts.length" :value="filteredConflicts" :rows="20"
                          table-testid="import-conflicts" empty-text="Ошибок с таким поиском нет">
                  <template #filters>
                    <span class="f-search">
                      <i class="pi pi-search" />
                      <InputText v-model="fQ" placeholder="Поиск: сотрудник, значение, причина" size="small" class="w100"
                                 data-testid="import-conflicts-q" />
                    </span>
                  </template>
                  <Column field="row" header="Строка" sortable style="width: 90px" />
                  <Column field="subject" header="Кого касается" style="min-width: 220px" />
                  <Column field="value" header="Значение" style="min-width: 160px">
                    <template #body="{ data: c }">{{ c.value || '—' }}</template>
                  </Column>
                  <Column field="reason" header="Причина" style="min-width: 320px" />
                  <Column v-if="canEditDictionaries" header="Действия" frozen align-frozen="right" style="width: 90px">
                    <template #body="{ data: c }">
                      <Button v-if="c.kind === 'position' && c.value" icon="pi pi-plus" text rounded
                              size="small" severity="secondary" aria-label="Добавить в справочник должностей"
                              :loading="adding === c.idx"
                              v-tooltip.top="'Добавить в справочник должностей — пакет перепроверится без файла'"
                              :data-testid="`import-conflict-add-position-${c.idx}`" @click="addPosition(c.idx)" />
                      <Button v-else-if="c.kind === 'grade'" icon="pi pi-external-link" text rounded as="router-link"
                              to="/admin/dictionaries" size="small" severity="secondary"
                              aria-label="Открыть справочник грейдов" v-tooltip.top="'Открыть справочник грейдов'"
                              data-testid="import-conflict-grades-link" />
                    </template>
                  </Column>
                </AppTable>
                <Message v-else-if="isDraft" severity="success" :closable="false" data-testid="import-check-clean">
                  Ошибок проверки нет — все строки будут применены.
                </Message>
                <Message v-else severity="success" :closable="false" data-testid="import-check-clean">
                  Ошибок проверки не было.
                </Message>
                <p v-if="draft.conflicts.length" class="muted small step-note">
                  Пакет применяется только целиком. Значение вне справочника добавьте кнопкой в строке —
                  пакет перепроверяется без файла; остальное исправьте в файле и загрузите его взамен
                  черновика.
                </p>
              </TabPanel>
              <TabPanel value="data">
                <!-- фильтр в блоке таблицы (Т2): колонки произвольного файла — текст,
                     один поиск по всем колонкам строки -->
                <AppTable :value="filteredPreview" :rows="20" table-testid="import-rows"
                          empty-text="Строк не распознано">
                  <template #filters>
                    <span class="f-search">
                      <i class="pi pi-search" />
                      <InputText v-model="previewQ" placeholder="Поиск по строкам файла" size="small" class="w100"
                                 data-testid="import-rows-q" />
                    </span>
                  </template>
                  <Column v-for="(f, i) of draft.preview_fields" :key="f.key" :field="f.key" :header="f.label"
                          :style="i === 0 ? 'width: 150px' : undefined" sortable>
                    <template #body="{ data }">
                      {{ rowCell(data[f.key]) }}
                      <Tag v-if="i === 0 && errorRowNos.has(data.row as number)" class="row-mark"
                           value="ошибка" severity="danger" />
                    </template>
                  </Column>
                </AppTable>
                <p v-if="draft.rows_total > draft.preview.length" class="muted small">
                  Показаны первые {{ draft.preview.length }} из {{ draft.rows_total }} строк.
                </p>
              </TabPanel>
            </TabPanels>
          </Tabs>
          <div v-if="isDraft" class="step-actions">
            <FileControls upload-label="Загрузить исправленный файл" :accept="'.xlsx'"
                          upload-testid="import-replace" @select="replace" />
            <Button v-if="draft.conflicts.length" icon="pi pi-download" label="Скачать ошибки" size="small"
                    severity="secondary" :loading="downloading" data-testid="import-errors-file"
                    @click="downloadErrors" />
            <span class="spacer" />
            <Button icon="pi pi-arrow-right" :label="nextLabel" size="small" :disabled="maxIndex === 0"
                    data-testid="import-check-next" @click="goTo(num(maxStep))" />
          </div>
        </StepPanel>

        <!-- 2. Настройки: параметры применения хранятся на пакете; подтверждение открывает
             обзор последствий -->
        <StepPanel v-if="has('settings')" :value="num('settings')">
          <p class="step-lead">Настройте, как применить пакет, и подтвердите — откроется обзор последствий.</p>
          <template v-if="draft.type === 'staff'">
            <div v-if="toDeactivate.length" class="setting">
              <Checkbox v-model="deactivate" binary input-id="deactivate-missing" :disabled="!isDraft"
                        data-testid="deactivate-missing" />
              <label for="deactivate-missing">Деактивировать сотрудников, которых нет в файле ({{ toDeactivate.length }})</label>
            </div>
            <Tag v-if="toDeactivate.length" class="absent" data-testid="to-deactivate"
                 :value="(deactivate ? 'Будут деактивированы: ' : 'Нет в файле (останутся активными): ') + absentNames"
                 :severity="deactivate ? 'warn' : 'secondary'" />
            <p v-else class="muted small">В файле есть все активные сотрудники — деактивировать некого.</p>
          </template>
          <label v-else-if="draft.type === 'history'" class="setting">
            Название цикла истории
            <InputText v-model="cycleName" placeholder="например: Осень 2025" size="small" data-testid="import-cycle-name" />
          </label>
          <div v-if="isDraft" class="step-actions">
            <Button icon="pi pi-arrow-left" label="К проверке" size="small" severity="secondary" text
                    data-testid="import-settings-back" @click="goTo(num('check'))" />
            <span class="spacer" />
            <Button icon="pi pi-check" label="Подтвердить настройки" size="small" :loading="saving"
                    :disabled="draft.type === 'history' && !cycleName.trim()" data-testid="import-settings-confirm"
                    @click="confirmSettings" />
          </div>
        </StepPanel>

          <!-- 3. Что изменится: у каждого типа импорта — своя модель изменений от сервера
             (Н.2): схема компетенций — пары «создастся / изменится / не изменится» со
             ссылками на активные версии; справочник АМТ — части справочника с числами;
             светофор и эффективность — записи месяца по сотрудникам; история — загрузка
             в цикл. У кадровой матрицы — плитки-сводки по типам действий с числами,
             выбор плитки открывает одну таблицу этого типа (пагинация 20/50/100, поиск
             по ФИО, фильтр по подразделению); руководители подразделений и кадровые
             события — своими таблицами на вкладках: на экране одна таблица.
             Применение — отсюда, после подтверждения -->
        <StepPanel v-if="has('review')" :value="num('review')">
          <Message severity="secondary" :closable="false" data-testid="import-impact-note">
            {{ impactNote }}
          </Message>

          <!-- схема компетенций: force — настройка самой ступени обзора (отдельной
               ступени настроек у схем нет — Н.4: черновик открывается сразу с обзором) -->
          <template v-if="schemaChanges">
            <div class="setting">
              <Checkbox v-model="schemaForce" binary input-id="schema-force" :disabled="!isDraft"
                        data-testid="schema-force" />
              <label for="schema-force">Создать версии и для пар, которые не изменились</label>
            </div>
            <AppTable :value="filteredSchemaRows" :rows="20" row-key="key" table-testid="schema-changes-table"
                      empty-text="Пар с таким фильтром нет">
              <template #filters>
                <Select v-if="schemaKindOptions.length > 1" v-model="schemaKind" :options="schemaKindOptions"
                        show-clear placeholder="Тип компетенции" size="small" class="f-field"
                        data-testid="schema-changes-kind" />
              </template>
              <template #quick>
                <FilterChips v-model="schemaTypeModel" :options="schemaTypeOptions" :multiple="false"
                             testid="schema-changes-chip" aria-label="Тип действий" />
              </template>
              <Column field="type_code" header="Тип" sortable style="width: 130px" />
              <Column field="specialty" header="Роль" sortable style="min-width: 200px" />
              <Column field="items_count" header="Пунктов" sortable style="width: 110px" />
              <Column field="next_version" header="Черновик" sortable style="width: 120px">
                <template #body="{ data: r }">{{ r.next_version ? `v${r.next_version}` : '—' }}</template>
              </Column>
              <Column field="active_version" header="Активная" sortable style="width: 130px">
                <template #body="{ data: r }">
                  <router-link v-if="r.active_id" :to="`/admin/schemas/${r.active_id}`" class="ulink"
                               data-testid="schema-active-link">v{{ r.active_version }}</router-link>
                  <span v-else class="muted">нет</span>
                </template>
              </Column>
              <Column header="Что изменится" style="min-width: 360px">
                <template #body="{ data: r }">
                  <span v-if="r.kind === 'create'">создастся черновик схемы — активная не меняется, публикация в
                    «Матрицах компетенций»</span>
                  <span v-else-if="r.kind === 'unchanged'">активная версия совпадает с файлом — версия не поднимется<span
                    v-if="schemaForce">, с флагом поднимется</span></span>
                  <details v-else>
                    <summary class="muted small" data-testid="schema-diff-summary">
                      {{ r.added }} добавится · {{ r.removed }} снимется · {{ r.changedCount }} изменится
                    </summary>
                    <ul class="diff-list">
                      <li v-for="a in r.diff.added" :key="`a-${a.name}`">добавится: <b>{{ a.name }}</b></li>
                      <li v-for="x in r.diff.removed" :key="`r-${x.name}`">снимется: <b>{{ x.name }}</b></li>
                      <li v-for="c in r.diff.changed" :key="`c-${c.name}`">изменится: <b>{{ c.name }}</b> —
                        {{ c.changes.join(', ') }}</li>
                    </ul>
                  </details>
                </template>
              </Column>
            </AppTable>
          </template>

          <!-- справочник АМТ: части справочника — создаётся или обновится каждая -->
          <template v-else-if="dictChanges">
            <AppTable :value="dictGroups" :rows="20" row-key="title" table-testid="dict-changes-table"
                      empty-text="Частей справочника с таким поиском нет">
              <template #filters>
                <span class="f-search">
                  <i class="pi pi-search" />
                  <InputText v-model="dictQ" placeholder="Поиск: часть справочника" size="small" class="w100"
                             data-testid="dict-changes-q" />
                </span>
              </template>
              <Column field="title" header="Часть справочника" sortable style="min-width: 260px" />
              <Column field="total" header="В файле" sortable style="width: 120px" />
              <Column field="create" header="Создастся" sortable style="width: 130px" />
              <Column field="update" header="Обновится" sortable style="width: 130px" />
              <Column field="rule" header="Правило" style="min-width: 300px">
                <template #body="{ data: g }">
                  {{ g.rule || 'новые записи создаются, существующие обновляются по ключу' }}</template>
              </Column>
            </AppTable>
            <p v-if="dictChanges.new_positions.length" class="muted small step-note"
               data-testid="dict-new-positions">
              Новые внутренние должности ({{ dictChanges.new_positions.length }}) создадутся в справочнике:
              {{ dictChanges.new_positions.slice(0, 10).join(', ')
              }}<template v-if="dictChanges.new_positions.length > 10"> и ещё
                {{ dictChanges.new_positions.length - 10 }}</template>.
            </p>
          </template>

          <!-- светофор и эффективность: записи месяца — создаётся или обновится -->
          <template v-else-if="snapshotChanges">
            <AppTable :value="filteredSnapshotRows" :rows="20" row-key="employee_id"
                      table-testid="snapshot-changes-table" empty-text="Сотрудников с таким поиском нет">
              <template #filters>
                <span class="f-search">
                  <i class="pi pi-search" />
                  <InputText v-model="snapshotQ" placeholder="Поиск: ФИО" size="small" class="w100"
                             data-testid="snapshot-changes-q" />
                </span>
                <Select v-model="snapshotAction" :options="SNAPSHOT_ACTIONS" option-label="label"
                        option-value="value" show-clear placeholder="Действие" size="small" class="f-field"
                        data-testid="snapshot-changes-action" />
              </template>
              <Column field="fio" header="Сотрудник" sortable style="min-width: 220px">
                <template #body="{ data: r }">
                  <router-link :to="`/staff/${r.employee_id}`" class="ulink">{{ r.fio }}</router-link>
                </template>
              </Column>
              <Column field="value" header="Значение" sortable style="width: 140px" />
              <Column field="action" header="Действие" sortable style="width: 160px">
                <template #body="{ data: r }">
                  <Tag :value="r.action === 'create' ? 'создастся' : 'обновится'"
                       :severity="r.action === 'create' ? 'success' : 'info'" />
                </template>
              </Column>
            </AppTable>
          </template>

          <!-- история: по сотруднику — селф-ревью цикла и перенос грейда и оклада -->
          <template v-else-if="historyChanges">
            <AppTable :value="filteredHistoryRows" :rows="20" row-key="employee_id"
                      table-testid="history-changes-table" empty-text="Сотрудников с таким поиском нет">
              <template #filters>
                <span class="f-search">
                  <i class="pi pi-search" />
                  <InputText v-model="historyQ" placeholder="Поиск: ФИО" size="small" class="w100"
                             data-testid="history-changes-q" />
                </span>
              </template>
              <Column field="fio" header="Сотрудник" sortable style="min-width: 220px">
                <template #body="{ data: r }">
                  <router-link :to="`/staff/${r.employee_id}`" class="ulink">{{ r.fio }}</router-link>
                </template>
              </Column>
              <Column field="fields" header="Что загрузится" style="min-width: 420px">
                <template #body="{ data: r }">
                  <span v-if="r.fields.length">{{ r.fields.join(' · ') }}</span>
                  <span v-else>селф-ревью цикла — без переноса грейда и оклада</span>
                </template>
              </Column>
            </AppTable>
          </template>

          <Tabs v-else-if="reviewGroups.length" :value="reviewTab" class="review-tabs" lazy
                @update:value="reviewTab = String($event ?? '')">
            <TabList v-if="reviewGroups.length > 1">
              <Tab v-for="g in reviewGroups" :key="g.key" :value="g.key">{{ g.label }}</Tab>
            </TabList>
            <TabPanels>
              <TabPanel v-if="hasPeople" value="people">
                <p v-if="changesType === 'deactivate'" class="muted small">
                  Доступ приостанавливается, открытые задания отменяются.
                </p>
                <AppTable :value="peopleRows" :rows="20" row-key="key" table-testid="import-changes-table"
                          empty-text="Строк с таким поиском нет">
                  <template #filters>
                    <span v-if="changesType !== 'new_units'" class="f-search">
                      <i class="pi pi-search" />
                      <InputText v-model="fioQ" placeholder="Поиск: ФИО" size="small" class="w100"
                                 data-testid="changes-q" />
                    </span>
                    <!-- колонка = фильтр + сортировка (Т2): перечислимые — выбором значений колонки -->
                    <Select v-if="positionOptions.length" v-model="fPosition" :options="positionOptions"
                            placeholder="Должность" size="small" show-clear class="f-field"
                            data-testid="changes-position" />
                    <Select v-if="gradeOptions.length" v-model="fGrade" :options="gradeOptions"
                            placeholder="Грейд" size="small" show-clear class="f-field"
                            data-testid="changes-grade" />
                    <Select v-if="unitOptions.length" v-model="fUnit" :options="unitOptions"
                            placeholder="Подразделение" size="small" show-clear class="f-field"
                            data-testid="changes-unit" />
                  </template>
                  <template #quick>
                    <FilterChips v-model="typeModel" :options="changeTypeOptions" :multiple="false"
                                 testid="changes-chip" aria-label="Тип действий" />
                  </template>
                  <!-- создать: сотрудник, должность, грейд, подразделение -->
                  <Column v-if="changesType === 'create'" field="fio" header="Сотрудник" sortable style="min-width: 220px">
                    <template #body="{ data: c }">{{ c.fio || '—' }} <span class="muted">· {{ c.email }}</span></template>
                  </Column>
                  <Column v-if="changesType === 'create'" field="position" header="Должность" sortable style="min-width: 180px">
                    <template #body="{ data: c }">{{ c.position || '—' }}</template>
                  </Column>
                  <Column v-if="changesType === 'create'" field="grade" header="Грейд" sortable style="width: 140px" />
                  <Column v-if="changesType === 'create'" field="unit" header="Подразделение" sortable style="min-width: 220px">
                    <template #body="{ data: c }">{{ c.unit || '—' }}</template>
                  </Column>
                  <!-- изменить: сотрудник (карточка), какими станут должность/грейд/подразделение,
                       что изменится -->
                  <Column v-if="changesType === 'update'" field="fio" header="Сотрудник" sortable style="min-width: 220px">
                    <template #body="{ data: c }">
                      <router-link :to="`/staff/${c.id}`" class="ulink" data-testid="changes-update-link">{{ c.fio || c.email }}</router-link>
                    </template>
                  </Column>
                  <Column v-if="changesType === 'update'" field="position" header="Должность" sortable style="min-width: 180px">
                    <template #body="{ data: c }">{{ c.position || '—' }}</template>
                  </Column>
                  <Column v-if="changesType === 'update'" field="grade" header="Грейд" sortable style="width: 140px" />
                  <Column v-if="changesType === 'update'" field="unit" header="Подразделение" sortable style="min-width: 220px">
                    <template #body="{ data: c }">{{ c.unit || '—' }}</template>
                  </Column>
                  <Column v-if="changesType === 'update'" field="fields" header="Что изменится" style="min-width: 420px">
                    <template #body="{ data: c }">
                      <ul class="fields">
                        <li v-for="f in c.fields" :key="f.field">
                          <b>{{ f.field }}</b>: {{ f.old }} → <b>{{ f.new }}</b>
                        </li>
                      </ul>
                    </template>
                  </Column>
                  <!-- деактивировать: сотрудник (карточка), кем он сейчас значится,
                       воздействие на сессии и задания -->
                  <Column v-if="changesType === 'deactivate'" field="fio" header="Сотрудник" sortable style="min-width: 220px">
                    <template #body="{ data: c }">
                      <router-link v-if="c.id" :to="`/staff/${c.id}`" class="ulink">{{ c.fio || c.email }}</router-link>
                    </template>
                  </Column>
                  <Column v-if="changesType === 'deactivate'" field="position" header="Должность" sortable style="min-width: 180px">
                    <template #body="{ data: c }">{{ c.position || '—' }}</template>
                  </Column>
                  <Column v-if="changesType === 'deactivate'" field="grade" header="Грейд" sortable style="width: 140px" />
                  <Column v-if="changesType === 'deactivate'" field="unit" header="Подразделение" sortable style="min-width: 220px">
                    <template #body="{ data: c }">{{ c.unit || '—' }}</template>
                  </Column>
                  <Column v-if="changesType === 'deactivate'" field="impact" header="Сессии и задания" style="min-width: 360px">
                    <template #body="{ data: c }">{{ c.impact || '—' }}</template>
                  </Column>
                  <!-- новые подразделения: подразделение, родитель, руководитель -->
                  <Column v-if="changesType === 'new_units'" field="path" header="Подразделение" sortable style="min-width: 220px">
                    <template #body="{ data: c }">{{ unitName(c.path) }}</template>
                  </Column>
                  <Column v-if="changesType === 'new_units'" field="parent" header="Родитель" sortable style="min-width: 220px">
                    <template #body="{ data: c }">{{ c.parent || '—' }}</template>
                  </Column>
                  <Column v-if="changesType === 'new_units'" field="head" header="Руководитель" sortable style="min-width: 200px">
                    <template #body="{ data: c }">{{ c.head || '—' }}</template>
                  </Column>
                </AppTable>
              </TabPanel>
              <!-- руководители подразделений (change org-unit-heads): поставленные — таблицей
                   «Подразделение — Руководитель — Источник»; снятия назначений и невыведенное —
                   рядом строками (исключения из общего правила) -->
              <TabPanel v-if="unitHeads" value="heads">
                <div class="unit-heads" data-testid="unit-heads-preview">
                  <template v-if="unitHeads.set.length">
                    <p data-testid="unit-heads-set">Станут руководителями ({{ unitHeads.set.length }}):</p>
                    <!-- фильтры в блоке таблицы (Т2): поиск по подразделению/руководителю,
                         Источник — выбором -->
                    <AppTable :value="filteredHeadRows" :rows="20" row-key="path" table-testid="unit-heads-set-table"
                              empty-text="Руководителей нет">
                      <template #filters>
                        <span class="f-search">
                          <i class="pi pi-search" />
                          <InputText v-model="headQ" placeholder="Поиск: подразделение, руководитель" size="small"
                                     class="w100" data-testid="unit-heads-q" />
                        </span>
                        <Select v-if="headSourceOptions.length" v-model="headSource" :options="headSourceOptions"
                                show-clear placeholder="Источник" size="small" class="f-field"
                                data-testid="unit-heads-source-filter" />
                      </template>
                      <Column field="path" header="Подразделение" sortable style="min-width: 220px" />
                      <Column field="employee_name" header="Руководитель" sortable style="min-width: 200px">
                        <template #body="{ data: r }">
                          <!-- руководитель — карточка сотрудника (Н5): открывается соседней
                               вкладкой, работа с пакетом не теряется; без id — текстом -->
                          <router-link v-if="r.employee_id" class="ulink"
                                       :to="`/staff/${r.employee_id}`" target="_blank" rel="noopener"
                                       data-testid="unit-heads-employee">{{ r.employee_name }}</router-link>
                          <span v-else>{{ r.employee_name }}</span>
                        </template>
                      </Column>
                      <Column field="source" header="Источник" sortable style="width: 160px" />
                    </AppTable>
                  </template>
                  <template v-if="unitHeads.clears_manual.length">
                    <p class="warn" data-testid="unit-heads-clears">
                      Назначения у нас снимутся ({{ unitHeads.clears_manual.length }}):</p>
                    <ul>
                      <li v-for="c in unitHeads.clears_manual" :key="c.path">
                        {{ c.path }}: {{ c.former_employee_name }} → {{ c.new_employee_name }}
                        ({{ ORG_UNIT_HEAD_SOURCE[c.new_source] }})
                      </li>
                    </ul>
                  </template>
                  <template v-if="unitHeads.unresolved.length">
                    <p data-testid="unit-heads-unresolved">
                      Руководителя не будет ({{ unitHeads.unresolved.length }}):</p>
                    <ul>
                      <li v-for="u in unitHeads.unresolved" :key="u.path">{{ u.path }} — {{ u.reason }}</li>
                    </ul>
                    <p class="muted">Назначить руководителя у нас можно в
                      <router-link to="/admin/org-structure">«Подразделениях»</router-link>.</p>
                  </template>
                  <p v-if="unitHeads.managers_filled.length" data-testid="unit-heads-filled">
                    Линейный руководитель достроится по подразделению: {{ unitHeads.managers_filled.length }}
                    {{ unitHeads.managers_filled.length === 1 ? 'сотруднику' : 'сотрудникам' }}.
                  </p>
                </div>
              </TabPanel>
              <!-- кадровые события: таблица «Сотрудник — Событие — Что произойдёт»;
                   события деактивации — только когда настройка включена -->
              <TabPanel v-if="hrEvents.length" value="events">
                <section class="hr-events" data-testid="hr-preview">
                  <p class="hr-heading" data-testid="hr-events-heading">
                    Кадровые события: <b>{{ hrEvents.length }}</b>
                    <Tag v-if="hrPending" :value="`ждёт решений: ${hrPending}`" severity="warn"
                         data-testid="hr-events-pending" />
                  </p>
                  <!-- фильтры в блоке таблицы (Т2): Сотрудник — поиск, Событие — выбором;
                       «Что произойдёт» — составная, без фильтра -->
                  <AppTable :value="filteredEvents" :rows="20" row-key="key" table-testid="hr-events-table"
                            empty-text="Кадровых событий нет">
                    <template #filters>
                      <span class="f-search">
                        <i class="pi pi-search" />
                        <InputText v-model="eventQ" placeholder="Поиск по ФИО" size="small" class="w100"
                                   data-testid="hr-events-q" />
                      </span>
                      <Select v-model="eventKind" :options="EVENT_KIND_OPTIONS" option-label="label"
                              option-value="value" show-clear placeholder="Событие" size="small" class="f-field"
                              data-testid="hr-events-kind-filter" />
                    </template>
                    <Column field="employee_name" header="Сотрудник" sortable style="min-width: 200px">
                      <template #body="{ data: e }"><b>{{ e.employee_name }}</b></template>
                    </Column>
                    <Column header="Событие" style="min-width: 240px">
                      <template #body="{ data: e }">
                        <span class="event-kind">
                          <Tag :value="e.kind === 'deactivated' ? 'Деактивация' : 'Смена руководителя'"
                               :severity="e.kind === 'deactivated' ? 'warn' : 'info'"
                               :data-testid="`hr-event-${e.kind}`" />
                          <span v-if="e.kind === 'manager_changed'" class="muted" data-testid="hr-event-managers">
                            : {{ e.old_manager_name || 'без руководителя' }} → {{ e.new_manager_name || 'без руководителя' }}
                          </span>
                        </span>
                      </template>
                    </Column>
                    <Column header="Что произойдёт" style="min-width: 420px">
                      <template #body="{ data: e }">
                        <ul class="hr-effects">
                          <li v-for="x in e.effects" :key="x.place" :class="{ none: x.status === 'none' }"
                              :data-testid="`hr-effect-${x.place}`">
                            <Tag :value="effectStatus(x).label" :severity="effectStatus(x).severity"
                                 :data-testid="`hr-effect-${x.place}-status`" />
                            <b>{{ x.place_title }}</b> — {{ x.summary }}
                            <span v-if="x.refs.length" class="hr-refs">
                              <template v-for="r in x.refs" :key="r.entity_id">
                                <router-link v-if="r.employee_id && canOpenCard" class="ulink"
                                             :to="{ path: `/staff/${r.employee_id}`, query: { session: r.entity_id } }">{{ r.title }}</router-link>
                                <span v-else>{{ r.title }}</span>
                              </template>
                            </span>
                          </li>
                        </ul>
                      </template>
                    </Column>
                  </AppTable>
                  <p v-if="isDraft && canSeeDecisions" class="muted hr-note">
                    Места в режиме «На утверждении» применение не трогает — их решения в
                    <router-link to="/admin/hr-decisions" class="ulink" data-testid="hr-decisions-link">«Решениях по событиям»</router-link>.
                  </p>
                </section>
              </TabPanel>
            </TabPanels>
          </Tabs>
          <div v-if="isDraft" class="step-actions">
            <Button icon="pi pi-arrow-left" :label="has('settings') ? 'К настройкам' : 'К проверке'" size="small"
                    severity="secondary" text data-testid="import-review-back"
                    @click="goTo(num(has('settings') ? 'settings' : 'check'))" />
            <span class="spacer" />
            <Button icon="pi pi-check" label="Применить" size="small" severity="success" :loading="busy"
                    :disabled="!draft.ready" data-testid="import-apply" @click="apply" />
          </div>
        </StepPanel>

        <!-- 4. Применение → Результат: применённый пакет — итог, что сделано, где посмотреть,
             и тот же журнал переходов и аудит пакета, что собирал админский реестр (Н.1),
             — вкладками ниже итога. Главную работу продолжают «Решения по событиям»
             (только у пакетов с кадровыми событиями; имя — как у раздела, без синонимов)
             и «К импорту данных»;
             кнопки завершения («Готово») нет — применение само по себе конец работы -->
        <StepPanel v-if="has('result')" :value="num('result')">
          <template v-if="draft.status === 'applied'">
            <p class="step-lead" data-testid="import-result-summary">
              Применён {{ importWhen(draft.applied_at) }}: {{ rowsTally(draft, 'применено') }}.
              <span v-if="draft.summary">Итог: {{ draft.summary }}</span>
            </p>
            <HrEventsBlock v-if="appliedEvents.length" :events="appliedEvents" :pending="hrAppliedPending"
                           applied testid="hr-applied" />
            <!-- «Где посмотреть» — только где есть что решать: кадровые события есть
                 только у кадровой матрицы (заказчик 21.12: «что за решение по событиям?
                 что нужно там сделать? почему мы ведём туда?») -->
            <div v-if="canSeeDecisions && appliedEvents.length" class="result-links"
                 data-testid="import-result-where">
              <h3>Где посмотреть</h3>
              <ul>
                <li>
                  <router-link to="/admin/hr-decisions" class="ulink"
                               data-testid="import-result-decisions">Решения по событиям</router-link>
                  <p class="muted small">Что сделать: подтвердить, заменить или пропустить изменения,
                    которые система не применила сама.</p>
                </li>
              </ul>
            </div>
            <!-- журнал переходов и аудит пакета — читателю аудита (право ROLE_R_AUDIT) -->
            <ImportBatchTracking v-if="canSeeJournal" :batch-id="draft.id" />
          </template>
          <p v-else-if="draft.status === 'expired'" class="step-lead">
            Срок черновика истёк. Чтобы продолжить, загрузите файл в «Импорте данных» —
            настройки черновика перенесутся.
          </p>
          <p v-else class="muted">Применение ещё не запускалось.</p>
          <div class="step-actions">
            <!-- назад — на исходную страницу раздела (заказчик 21.12: «не к пакетам
                 направления, а все-таки назад к импорту данных, на исходную страницу») -->
            <router-link to="/imports" class="ulink" data-testid="import-result-back">К импорту данных</router-link>
          </div>
        </StepPanel>
      </StepPanels>
    </Stepper>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppTable from './AppTable.vue'
import FileControls from './FileControls.vue'
import FilterChips from './FilterChips.vue'
import HrEventsBlock, { effectStatus } from './HrEventsBlock.vue'
import ImportBatchTracking from './ImportBatchTracking.vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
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
import Tag from 'primevue/tag'
import { importsApi, positionsApi, ORG_UNIT_HEAD_SOURCE, type HrEvent, type HrEvents,
  type UnitHeadsPreview } from '../api/endpoints'
import { IMPORT_STEPS, IMPORT_STATUS_SEVERITY, asStaffChanges, draftVerdict, importWhen, rowCell,
  rowsTally, saveBlob,
  type Deactivation, type DictionaryChanges, type HistoryChanges, type ImportChanges,
  type ImportChangesPayload, type ImportDraft, type ImportStep, type SchemaChanges,
  type SnapshotChanges } from '../domain/importBatch'
import { importTypeLabel } from '../domain/importTypes'
import { staffDetails, staffIdsLink } from '../domain/confirmDetails'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useToast } from 'primevue/usetoast'
import { useAuth } from '../stores/auth'

const props = defineProps<{ draft: ImportDraft }>()
/** changed — пакет перечитать (перепроверен, подтверждены настройки, применён или отказ);
 *  removed — черновик удалён; replace — загружен исправленный файл (замена или пересборка) */
const emit = defineEmits<{ (e: 'changed', draft?: ImportDraft): void; (e: 'removed'): void;
  (e: 'replace', file: File): void }>()

const toast = useToast()
const confirmDialog = useAppConfirm()
const auth = useAuth()
const canSeeDecisions = auth.can('ROLE_U_SETTINGS')
/** журнал переходов и аудит пакета — читателю аудита (та же роль, что у админского реестра) */
const canSeeJournal = auth.can('ROLE_R_AUDIT')
const canEditDictionaries = auth.can('ROLE_C_IMPORT')
/** ссылка на сессию ведёт в карточку сотрудника — открывать её может не каждый читатель */
const canOpenCard = auth.can('ROLE_V_EMPLOYEE_ANY')

const isDraft = computed(() => props.draft.status === 'draft')
const busy = ref(false)
const saving = ref(false)
const downloading = ref(false)
const adding = ref<number | null>(null)
/** вкладка ступени «Проверка»: ошибки файла (по умолчанию) или распознанные строки */
const checkTab = ref('errors')

// --- ступени: «Настройки» есть только у типов импорта с обязательным настраиваемым
//     (схемы настраиваются флагом прямо на ступени обзора — Н.4); дальняя открытая
//     ступень — та, где стоит пакет (сервер): применённый — результат, отказавший — обзор,
//     истёкший — проверка
const SETTINGS_TYPES = ['staff', 'history']
const steps = computed(() => IMPORT_STEPS
  .filter((s) => s.key !== 'settings' || SETTINGS_TYPES.includes(props.draft.type))
  .map((s, i) => ({ ...s, num: String(i + 1),
                     label: s.key === 'result' && isDraft.value ? 'Применение' : s.label })))
const has = (key: ImportStep) => steps.value.some((s) => s.key === key)
/** номер ступени по порядку — value Stepper/Step/StepPanel */
const num = (key: ImportStep) => steps.value.find((s) => s.key === key)?.num ?? '1'
const stepNum = computed(() => num(step.value))
const indexOf = (key: ImportStep) => steps.value.findIndex((s) => s.key === key)
const maxStep = computed<ImportStep>(() => {
  const d = props.draft
  if (d.status === 'applied') return 'result'
  if (d.status === 'failed') return has('review') ? 'review' : 'check'
  if (d.status === 'expired') return 'check'
  return d.step && ['check', 'settings', 'review'].includes(d.step) ? d.step : 'check'
})
const maxIndex = computed(() => indexOf(maxStep.value))
const canOpen = (key: ImportStep) => indexOf(key) <= maxIndex.value
const step = ref<ImportStep>(maxStep.value)
/** пакет перечитан другим (перепроверен, подтверждены настройки, применён) — мастер стоит
 *  на дальнейшей открытой ступени: работа продолжается с того места */
watch(maxStep, (m) => { step.value = m })
watch(() => props.draft.id, () => { step.value = maxStep.value })
function goTo(value: string | number) {
  const s = steps.value.find((x) => x.num === String(value))
  if (s && canOpen(s.key)) step.value = s.key
}
const nextLabel = computed(() => {
  if (maxStep.value === 'settings') return 'К настройкам'
  if (maxStep.value === 'review') return 'К обзору последствий'
  return 'Дальше — после исправления ошибок'
})

const verdict = computed(() => draftVerdict(props.draft))

// --- 1. Проверка: строка ошибки — кто, что не прошло (значение), причина; кнопка в строке
//     добавляет должность в справочник и перепроверяет пакет без файла
type ConflictRow = { idx: number; row: number | string; subject: string; value: string;
  reason: string; kind: string | null }
const conflictRows = computed<ConflictRow[]>(() => props.draft.conflicts.map((c, idx) => {
  const person = [c.fio, c.email].filter(Boolean).join(' · ')
  return {
    idx, row: c.row ?? '—',
    subject: person || (Array.isArray(c.values) ? c.values.join(' · ') : '') || c.sheet || '—',
    value: c.value ?? '',
    reason: c.error || c.reason || '—',
    kind: c.kind ?? null,
  }
}))
const fQ = ref('')
const filteredConflicts = computed(() => {
  const q = fQ.value.trim().toLowerCase()
  return q ? conflictRows.value.filter((r) => `${r.subject} ${r.value} ${r.reason}`.toLowerCase().includes(q))
    : conflictRows.value
})
// --- фильтр распознанных строк (Т2): колонки произвольного файла — текст,
//     один поиск по всем колонкам строки; клиентский по загруженному превью ---
const previewQ = ref('')
const filteredPreview = computed(() => {
  const q = previewQ.value.trim().toLowerCase()
  if (!q) return props.draft.preview
  return props.draft.preview.filter((row) =>
    props.draft.preview_fields.some((f) => String(rowCell(row[f.key])).toLowerCase().includes(q)))
})
/** строки файла с ошибками — помечены в распознанных строках */
const errorRowNos = computed(() => new Set(
  props.draft.conflicts.filter((c) => typeof c.row === 'number').map((c) => c.row as number)))

async function addPosition(idx: number) {
  const conflict = props.draft.conflicts[idx]
  if (!conflict?.value) return
  adding.value = idx
  try {
    await positionsApi.create(conflict.value)
    toast.add({ severity: 'success', summary: 'Должность добавлена в справочник',
      detail: conflict.value, life: 5000 })
    emit('changed', await importsApi.recheck(props.draft.id))
  } catch { /* отказ показал глобальный канал (например, должность уже есть) */ }
  finally { adding.value = null }
}

async function downloadErrors() {
  downloading.value = true
  try {
    saveBlob(await importsApi.errorsFile(props.draft.id), `errors-${props.draft.id}.xlsx`)
  } catch { /* raise уже показал причину */ } finally { downloading.value = false }
}

function replace(file: File) { emit('replace', file) }

// --- 2. Настройки: форма из настроек пакета; подтверждение сохраняет их на сервере
const deactivate = ref(false)
const cycleName = ref('')
/** форма настроек — из настроек пакета (перечитанный пакет обновляет форму) */
watch(() => props.draft.settings, (s) => {
  deactivate.value = Boolean(s?.deactivate_missing)
  cycleName.value = s?.cycle_name ?? ''
}, { immediate: true })
/** деактивация включена в сохранённых настройках — их исполняет применение; обзор и
 *  модалка показывают последствия по ним, а не по ещё не подтверждённой форме */
const deactivateOn = computed(() => Boolean(props.draft.settings?.deactivate_missing))
async function confirmSettings() {
  const type = props.draft.type
  const values: Record<string, unknown> = type === 'staff' ? { deactivate_missing: deactivate.value }
    : { cycle_name: cycleName.value.trim() }
  saving.value = true
  try {
    const updated = await importsApi.saveSettings(props.draft.id, values, true)
    step.value = 'review'
    emit('changed', updated)
  } catch { /* отказ (пакет стал неготовым) показал глобальный канал */ }
  finally { saving.value = false }
}

/** что сделает применение — по типу пакета; месяц и числа — из черновика */
const impactNote = computed<string>(() => {
  const d = props.draft
  if (d.status === 'failed') {
    return 'Применение не удалось: изменения откатаны, данные по этому файлу не изменились.'
  }
  if (d.status === 'applied') {
    return d.type === 'staff'
      ? 'Пакет применён. Что сделано применением по каждому месту — на ступени «Результат»; записи переходов и аудита — вкладками ниже.'
      : `Пакет применён — данные обновлены по этому файлу. Итог: ${d.summary}`
  }
  if (d.status === 'expired') {
    return 'Срок черновика истёк: применить его нельзя. Загрузите файл в «Импорте данных» — настройки перенесутся.'
  }
  switch (d.type) {
    case 'staff':
      return 'Применение создаст и обновит сотрудников по файлу: подразделение, должность, грейд, '
        + 'руководители. По каждому кадровому изменению система пройдёт места, где стоит '
        + 'сотрудник: места в режиме «Автоматика» обработаются сразу, места в режиме «На '
        + 'утверждении» — через «Решения по событиям».'
    case 'amt':
      return 'Справочники должностей обновятся по файлу-источнику: должности АМТ с уровнями, грейды '
        + '(ру/англ), внутренние должности и ставки с вилками и премией.'
    case 'traffic':
      return `Светофор за ${d.month || 'месяц'}: оценка каждого сотрудника файла сохранится или обновится за месяц.`
    case 'efficiency':
      return `Эффективность за ${d.month || 'месяц'}: результат и критерии каждого сотрудника файла `
        + 'сохранятся или обновятся за месяц.'
    case 'history':
      return 'История прошлого ревью: создастся или дополнится цикл истории — селф-ревью, '
        + 'оценки руководителей, решения и история зарплат сотрудников.'
    case 'competency-schema':
      return 'Применение создаст черновые версии схем: новые пары (тип, роль) и пары, чья активная '
        + 'версия отличается от файла. Неизменившиеся пары получат версию только с флагом. '
        + 'Активные схемы не меняются — публикация в разделе «Матрицы компетенций».'
    case 'competency':
      return 'По файлу создадутся черновые версии схем матриц (soft и hard). Активные схемы не '
        + 'изменятся — публикация в разделе «Матрицы компетенций».'
    default:
      return ''
  }
})

// --- 3а. Обзор схем компетенций (Н.2): пары файла — создать / изменить (с диффом) /
//     не изменится; плитки-сводка как у кадровой матрицы; активная версия — ссылкой
const schemaChanges = computed<SchemaChanges | null>(() => {
  const c: ImportChangesPayload | null = props.draft.changes
  return c && 'unchanged' in c ? c : null
})
/** строка таблицы обзора схем — пара одного из трёх действий (колонки общие) */
type SchemaRow = {
  key: string
  kind: 'create' | 'update' | 'unchanged'
  type_code: string
  specialty: string
  items_count: number
  next_version?: number
  active_id?: number
  active_version?: number
  diff?: SchemaChanges['update'][number]['diff']
  added?: number
  removed?: number
  changedCount?: number
}
const schemaRows = computed<SchemaRow[]>(() => {
  const c = schemaChanges.value
  if (!c) return []
  return [
    ...c.create.map((r) => ({ ...r, key: `c-${r.type_code}-${r.specialty}`, kind: 'create' as const })),
    ...c.update.map((r) => ({ ...r, key: `u-${r.type_code}-${r.specialty}`, kind: 'update' as const,
      added: r.diff.added.length, removed: r.diff.removed.length, changedCount: r.diff.changed.length })),
    ...c.unchanged.map((r) => ({ ...r, key: `n-${r.type_code}-${r.specialty}`, kind: 'unchanged' as const })),
  ]
})
const schemaType = ref('create')
const schemaTypeOptions = computed(() => {
  const c = schemaChanges.value
  if (!c) return []
  return [
    { value: 'create', label: 'Создать', count: c.create.length, disabled: !c.create.length },
    { value: 'update', label: 'Изменить', count: c.update.length, disabled: !c.update.length },
    { value: 'unchanged', label: 'Не изменится', count: c.unchanged.length, disabled: !c.unchanged.length },
  ]
})
/** плитка — переключатель: одна нажата всегда; пропала (пакет перечитан) — сброс на живую */
watch(schemaTypeOptions, (opts) => {
  if (!opts.length) return
  if (!opts.some((o) => o.value === schemaType.value && !o.disabled)) {
    schemaType.value = opts.find((o) => !o.disabled)?.value ?? schemaType.value
  }
}, { immediate: true })
const schemaTypeModel = computed({
  get: () => [schemaType.value],
  set: (v: string[]) => {
    const next = v[0]
    if (next && next !== schemaType.value) schemaType.value = next
  },
})
/** тип компетенции — фильтр колонки «Тип» (Т2: перечислимое — выбором значений);
 *  плитки действий остаются счётчиками по массиву (Т9) */
const schemaKind = ref<string | null>(null)
const schemaKindOptions = computed<string[]>(() =>
  columnOptions(schemaRows.value.map((r) => r.type_code)))
const filteredSchemaRows = computed(() => schemaRows.value
  .filter((r) => r.kind === schemaType.value
    && (!schemaKind.value || r.type_code === schemaKind.value)))

/** force — настройка ступени обзора (сохранение на пакете — сразу при переключении) */
const schemaForce = computed({
  get: () => Boolean(props.draft.settings?.force),
  set: (v: boolean) => {
    void importsApi.saveSettings(props.draft.id, { force: v }, true)
      .then((updated) => emit('changed', updated))
      .catch(() => { /* отказ (пакет стал неготовым) показал глобальный канал */ })
  },
})

// --- 3б. Обзор справочника АМТ: части справочника — создаётся или обновится ---
const dictChanges = computed<DictionaryChanges | null>(() => {
  const c: ImportChangesPayload | null = props.draft.changes
  return c && 'groups' in c ? c : null
})
const dictQ = ref('')
const dictGroups = computed(() => {
  const q = dictQ.value.trim().toLowerCase()
  return dictChanges.value
    ? dictChanges.value.groups.filter((g) => !q || g.title.toLowerCase().includes(q))
    : []
})

// --- 3в. Обзор светофора и эффективности: записи месяца по сотрудникам ---
const snapshotChanges = computed<SnapshotChanges | null>(() => {
  const c: ImportChangesPayload | null = props.draft.changes
  return c && 'rows' in c && 'month' in c ? c : null
})
const snapshotQ = ref('')
const snapshotAction = ref<string | null>(null)
const SNAPSHOT_ACTIONS = [
  { value: 'create', label: 'Создаётся' }, { value: 'update', label: 'Обновится' },
]
const filteredSnapshotRows = computed(() => {
  const c = snapshotChanges.value
  if (!c) return []
  const q = snapshotQ.value.trim().toLowerCase()
  return c.rows.filter((r) =>
    (!snapshotAction.value || r.action === snapshotAction.value)
    && (!q || r.fio.toLowerCase().includes(q)))
})

// --- 3г. Обзор истории: по сотруднику — селф-ревью цикла и перенос грейда и оклада ---
const historyChanges = computed<HistoryChanges | null>(() => {
  const c: ImportChangesPayload | null = props.draft.changes
  return c && 'matched' in c ? c : null
})
const historyQ = ref('')
const filteredHistoryRows = computed(() => {
  const c = historyChanges.value
  if (!c) return []
  const q = historyQ.value.trim().toLowerCase()
  return c.rows.filter((r) => !q || r.fio.toLowerCase().includes(q))
})

// --- 3. Что изменится: обзор последствий — плитки-сводки по типам действий с числами;
//     выбор плитки открывает одну таблицу этого типа. changes приходит из API целиком —
//     страницы на клиенте // shortcut: когда пакет станет больше нескольких тысяч строк —
//     пагинация на сервере
const changes = computed<ImportChanges | null>(() => asStaffChanges(props.draft.changes))
/** кого деактивирует настройка — называет черновик (тип «Кадровая матрица») */
const toDeactivate = computed<Deactivation[]>(() => props.draft.report?.to_deactivate || [])
/** деактивация показывается только при включённой настройке (её исполняет применение) */
const visibleChanges = computed(() => {
  const c = changes.value
  if (!c) return null
  return { ...c, deactivate: deactivateOn.value ? c.deactivate : [] }
})
const hasPeople = computed(() => {
  const c = visibleChanges.value
  return !!c && (c.create.length > 0 || c.update.length > 0 || c.deactivate.length > 0
    || c.new_units.length > 0)
})
const absentNames = computed(() => {
  const names = toDeactivate.value.map((x) => x.full_name)
  return `${names.slice(0, 5).join(', ')}${names.length > 5 ? ` и ещё ${names.length - 5}` : ''}`
})
const unitHeads = computed<UnitHeadsPreview | null>(() => {
  const h = props.draft.report?.unit_heads
  if (!h) return null
  return h.set.length || h.clears_manual.length || h.unresolved.length || h.managers_filled.length
    ? h : null
})
/** поставленные руководители — строками таблицы «Подразделение — Руководитель — Источник» */
const headRows = computed(() => (unitHeads.value?.set ?? []).map((s) => ({
  path: s.path, employee_id: s.employee_id, employee_name: s.employee_name,
  source: ORG_UNIT_HEAD_SOURCE[s.source] ?? s.source })))
// --- фильтры таблицы руководителей (Т2, клиентские): поиск по подразделению
//     и руководителю, источник — выбором из имеющихся ---
const headQ = ref('')
const headSource = ref<string | null>(null)
const headSourceOptions = computed(() =>
  [...new Set(headRows.value.map((r) => r.source))].sort((a, b) => a.localeCompare(b, 'ru')))
const filteredHeadRows = computed(() => {
  const q = headQ.value.trim().toLowerCase()
  return headRows.value.filter((r) =>
    (!headSource.value || r.source === headSource.value)
    && (!q || `${r.path} ${r.employee_name}`.toLowerCase().includes(q)))
})
/** применённый пакет показывает события, которые прошли; черновик — расчёт предпросмотра */
const hrEvents = computed<HrEvent[]>(() => {
  const h: HrEvents | null = isDraft.value ? props.draft.report?.hr_events ?? null : props.draft.hr_events
  if (!h) return []
  return h.events.filter((e) => e.kind !== 'deactivated' || deactivateOn.value || !isDraft.value)
})
const hrPending = computed(() => hrEvents.value
  .flatMap((e) => e.effects).filter((x) => x.status === 'decision').length)
const appliedEvents = computed<HrEvent[]>(() => props.draft.hr_events?.events ?? [])
const hrAppliedPending = computed(() => appliedEvents.value
  .flatMap((e) => e.effects).filter((x) => x.status === 'decision').length)

/** вкладки обзора (одна таблица на вкладке) — по данным пакета; одна группа живёт без списка
 *  вкладок, потому список вкладок показывается только когда их две и больше */
const reviewTab = ref('people')
const reviewGroups = computed(() => {
  if (props.draft.type !== 'staff') return []
  const groups: { key: string; label: string }[] = []
  if (hasPeople.value) groups.push({ key: 'people', label: 'Действия' })
  if (unitHeads.value) groups.push({ key: 'heads', label: 'Руководители подразделений' })
  if (hrEvents.value.length) groups.push({ key: 'events', label: 'Кадровые события' })
  return groups
})
watch(reviewGroups, (gs) => {
  if (gs.length && !gs.some((g) => g.key === reviewTab.value)) reviewTab.value = gs[0]!.key
}, { immediate: true })

/** строка таблицы обзора — своя форма у каждого типа действий (колонки меняются с плиткой) */
type PeopleRow = {
  key: string
  id?: number
  fio?: string | null
  email?: string | null
  position?: string | null
  grade?: string | null
  /** подразделение — «каким станет»: из книги либо текущее (с API у всех типов) */
  unit?: string | null
  fields?: { field: string; old: string; new: string }[]
  /** воздействие деактивации на оценку (ответственный за оценку) */
  impact?: string
  /** новое подразделение: полный путь, родитель, руководитель из книги */
  path?: string
  parent?: string | null
  head?: string | null
}
const changesType = ref('create')
const fioQ = ref('')
const fPosition = ref<string | null>(null)
const fGrade = ref<string | null>(null)
const fUnit = ref<string | null>(null)
/** тип «Деактивировать» — только когда настройка включена (иначе деактивации не будет) */
const changeTypeOptions = computed(() => {
  const c = visibleChanges.value
  if (!c) return []
  return [
    { value: 'create', label: 'Создать', count: c.create.length, disabled: !c.create.length },
    { value: 'update', label: 'Изменить', count: c.update.length, disabled: !c.update.length },
    ...(deactivateOn.value
      ? [{ value: 'deactivate', label: 'Деактивировать', count: c.deactivate.length,
           disabled: !c.deactivate.length }]
      : []),
    { value: 'new_units', label: 'Новые подразделения', count: c.new_units.length,
      disabled: !c.new_units.length },
  ]
})
/** плитки — переключатель: одна нажата всегда; отжим активной не оставляет таблицу пустой */
const typeModel = computed({
  get: () => [changesType.value],
  set: (v: string[]) => {
    const next = v[0]
    if (next && next !== changesType.value) {
      changesType.value = next
      fioQ.value = ''
      fPosition.value = null
      fGrade.value = null
      fUnit.value = null
    }
  },
})
/** выбранная плитка всегда нажимаемая: пропала (пакет перечитан) — сброс на первую живую */
watch(changeTypeOptions, (opts) => {
  if (!opts.length) return
  if (!opts.some((o) => o.value === changesType.value && !o.disabled)) {
    changesType.value = opts.find((o) => !o.disabled)?.value ?? changesType.value
  }
})
/** руководитель нового подразделения — если книга назначает (последствия руководителей) */
const headOfUnit = (path: string): string | null =>
  unitHeads.value?.set.find((s) => s.path === path)?.employee_name ?? null
const unitName = (path: string): string => path.includes(' / ') ? path.slice(path.lastIndexOf(' / ') + 3) : path
const parentOf = (path: string): string | null =>
  path.includes(' / ') ? path.slice(0, path.lastIndexOf(' / ')) : null
/** воздействие деактивации: стороны оценки и задания — у ответственных за оценку */
const deactivationImpact = (id: number): string => {
  const a = toDeactivate.value.find((x) => x.id === id)?.assessor
  if (!a) return ''
  const parts: string[] = []
  if (a.confirmed_sides) parts.push(`подтверждённых сторон на повторное подтверждение: ${a.confirmed_sides}`)
  if (a.open_assignments) parts.push(`открытых заданий оценки отменится: ${a.open_assignments}`)
  return parts.join(' · ')
}
/** подразделение-фильтр: варианты — по полю unit активного типа (у сотрудников —
 *  «каким станет») */
const unitOptions = computed<string[]>(() => {
  const c = changes.value
  if (!c) return []
  const units = changesType.value === 'create' ? c.create.map((r) => r.unit)
    : changesType.value === 'update' ? c.update.map((r) => r.unit)
    : changesType.value === 'deactivate' ? c.deactivate.map((r) => r.unit)
    : []
  return [...new Set(units.filter((u): u is string => !!u))].sort()
})
/** варианты фильтров должности и грейда — значения колонки активного типа (Т2:
 *  перечислимое — выбором) */
const columnOptions = (values: (string | null | undefined)[]): string[] =>
  [...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, 'ru'))
const positionOptions = computed<string[]>(() => {
  const c = changes.value
  if (!c) return []
  return columnOptions(changesType.value === 'create' ? c.create.map((r) => r.position)
    : changesType.value === 'update' ? c.update.map((r) => r.position)
    : changesType.value === 'deactivate' ? c.deactivate.map((r) => r.position)
    : [])
})
const gradeOptions = computed<string[]>(() => {
  const c = changes.value
  if (!c) return []
  return columnOptions(changesType.value === 'create' ? c.create.map((r) => r.grade)
    : changesType.value === 'update' ? c.update.map((r) => r.grade)
    : changesType.value === 'deactivate' ? c.deactivate.map((r) => r.grade)
    : [])
})
const peopleRows = computed<PeopleRow[]>(() => {
  const c = visibleChanges.value
  if (!c) return []
  const q = fioQ.value.trim().toLowerCase()
  const position = fPosition.value
  const grade = fGrade.value
  const unit = fUnit.value
  const ok = (fio: string | null, p: string | null | undefined, g: string | null | undefined,
              u: string | null | undefined) =>
    (!q || (fio ?? '').toLowerCase().includes(q))
    && (!position || p === position) && (!grade || g === grade) && (!unit || u === unit)
  if (changesType.value === 'create') {
    return c.create.filter((r) => ok(r.fio, r.position, r.grade, r.unit)).map((r) => ({
      key: `c-${r.email}`, fio: r.fio, email: r.email, position: r.position, grade: r.grade, unit: r.unit }))
  }
  if (changesType.value === 'update') {
    return c.update.filter((r) => ok(r.fio, r.position, r.grade, r.unit)).map((r) => ({
      key: `u-${r.id}`, id: r.id, fio: r.fio, email: r.email, position: r.position, grade: r.grade,
      unit: r.unit, fields: r.fields }))
  }
  if (changesType.value === 'deactivate') {
    return c.deactivate.filter((r) => ok(r.fio, r.position, r.grade, r.unit)).map((r) => ({
      key: `d-${r.id}`, id: r.id, fio: r.fio, email: r.email, position: r.position, grade: r.grade,
      unit: r.unit, impact: deactivationImpact(r.id) }))
  }
  return c.new_units.map((p) => ({ key: `n-${p}`, path: p, parent: parentOf(p), head: headOfUnit(p) }))
})
/** строки таблицы кадровых событий: ключ — событие одного сотрудника */
const eventRows = computed(() => hrEvents.value.map((e) => ({ ...e, key: `${e.kind}-${e.employee_id}` })))
// --- фильтры кадровых событий (Т2, клиентские): поиск по ФИО, событие — выбором ---
const eventQ = ref('')
const eventKind = ref<string | null>(null)
const EVENT_KIND_OPTIONS = [
  { value: 'deactivated', label: 'Деактивация' },
  { value: 'manager_changed', label: 'Смена руководителя' },
]
const filteredEvents = computed(() => {
  const q = eventQ.value.trim().toLowerCase()
  return eventRows.value.filter((e) =>
    (!eventKind.value || e.kind === eventKind.value)
    && (!q || e.employee_name.toLowerCase().includes(q)))
})

async function remove() {
  const d = props.draft
  const ok = await confirmDialog.ask({
    header: `Удалить черновик #${d.id}?`,
    message: `Файл «${d.filename || 'без имени'}»: проверка и распознанные строки удалятся. `
      + 'В систему из этого черновика ничего не попадало.',
    okLabel: 'Удалить', danger: true,
  })
  if (ok === null) return
  try {
    await importsApi.remove(d.id)
    toast.add({ severity: 'success', summary: 'Черновик удалён', detail: `Пакет #${d.id}`, life: 5000 })
    emit('removed')
  } catch { /* raise уже показал причину */ }
}

/** проверочный барьер: применение — только после подтверждения; модалка называет,
 *  что применится и что изменится; после применения пакет не откатывается */
async function apply() {
  const d = props.draft
  const withDeactivation = deactivateOn.value && toDeactivate.value.length > 0
  const assessors = toDeactivate.value.filter((x) => x.assessor)
  const created = changes.value?.create.length ?? 0
  const updated = changes.value?.update.length ?? 0
  if (withDeactivation) {
    // объект действия — списком со ссылками; среди деактивируемых есть ответственный за
    // оценку — модалка говорит, что будет с его сторонами и заданиями
    const sides = assessors.reduce((n, x) => n + x.assessor!.confirmed_sides, 0)
    const tasks = assessors.reduce((n, x) => n + x.assessor!.open_assignments, 0)
    const them = assessors.length === 1 ? 'им' : 'ими'
    const touched = [...new Set(assessors.flatMap((x) => [
      ...x.assessor!.confirmed_sides_employees, ...x.assessor!.open_assignments_employees]))]
    const ok = await confirmDialog.ask({
      header: 'Применить пакет с деактивацией отсутствующих?',
      message: (assessors.length
        ? `Ответственные за оценку: ${assessors.map((x) => x.full_name).join(', ')} — `
          + (sides
            ? `подтверждённые ${them} стороны (${sides}) уйдут на повторное подтверждение, оценки сохранены; `
            : `подтверждённых ${them} сторон в открытых сессиях нет; `)
          + (tasks ? `открытые задания оценки (${tasks}) отменятся.` : `открытых заданий оценки нет.`)
          + '\n\n'
        : '')
        + `Строки пакета: ${rowsTally(d, 'будет применено')}. `
        + `Будет деактивировано: ${toDeactivate.value.length}.`
        + '\n\nПосле применения пакет не откатывается — исправления новым импортом.',
      details: [
        staffDetails(`Деактивируются (${toDeactivate.value.length}):`,
          toDeactivate.value.map((x) => ({ id: x.id, name: x.full_name }))),
        ...(assessors.length ? [{
          label: 'Ответственные за оценку:',
          allTo: undefined,
          items: assessors.map((x) => ({
            label: `${x.full_name} — ${x.assessor!.types.join(', ')}: сторон на повторное `
              + `подтверждение ${x.assessor!.confirmed_sides}, заданий ${x.assessor!.open_assignments}`,
            to: `/staff/${x.id}` })),
        }] : []),
        ...(touched.length ? [{
          label: `Сотрудники сессий, которых затронет (${touched.length}):`,
          allTo: undefined,
          items: [{ label: 'открыть этих сотрудников →', to: staffIdsLink(touched) }],
        }] : []),
      ],
      okLabel: 'Деактивировать', danger: true,
    })
    if (ok === null) return
  } else {
    const auto = hrEvents.value.flatMap((e) => e.effects).filter((x) => x.status === 'auto').length
    const sc = schemaChanges.value
    const forced = sc && schemaForce.value ? sc.unchanged.length : 0
    const ok = await confirmDialog.ask({
      header: `Применить пакет — ${importTypeLabel(d.type)}?`,
      message: `Строки пакета: ${rowsTally(d, 'будет применено')}.`
        + (d.type === 'staff' ? ` Создать сотрудников: ${created}, изменить: ${updated}.` : '')
        + (sc
          ? ` Пары схем: создать версии ${sc.create.length + forced}, изменить ${sc.update.length}`
            + (forced ? ` (и у неизменившихся: ${forced})` : '') + '.'
          : '')
        + (unitHeads.value?.set.length ? ` Руководителями подразделений станут: ${unitHeads.value.set.length}.` : '')
        + (unitHeads.value?.clears_manual.length
          ? ` Назначения у нас снимутся: ${unitHeads.value.clears_manual.length}.` : '')
        + (hrEvents.value.length
          ? ` Кадровых событий: ${hrEvents.value.length}, из них мест обрабатываются автоматически: ${auto},`
            + ` ждут решения: ${hrPending.value}.` : '')
        + '\n\nПосле применения пакет не откатывается — исправления новым импортом.',
      okLabel: 'Применить',
    })
    if (ok === null) return
  }
  busy.value = true
  try {
    const r = await importsApi.apply(d.id)
    toast.add({ severity: 'success', summary: 'Пакет применён', detail: String(r.summary ?? ''), life: 8000 })
  } catch { /* отказ (409: откат или ошибки при применении) показал глобальный канал */ }
  finally { busy.value = false }
  emit('changed')
}
</script>

<style scoped>
/* minmax(0, 1fr): трек не распирается до min-content таблицы — иначе широкая таблица
   выносила панель (и страницу) за край */
.wizard { margin-top: var(--sp-4); display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-3); }
/* шапка мастера — статус и действие черновика; название страницы («Черновик #N») — у
   страницы пакета, крестика закрытия нет: страницу закрывают крошки и «К импорту данных» */
.wizard-head { display: flex; align-items: center; gap: var(--sp-2); }
.wizard-head .spacer { flex: 1; }
/* перечень диффа пары схем внутри ячейки таблицы обзора */
.diff-list { margin: var(--sp-1) 0 0; padding-left: var(--sp-4); font-size: 0.82rem; }
/* текст ступени не прижат к границе панели (ui-rules-guard «Блоки с текстом —
   с внутренними отступами»): минимум 12 px до края */
.wizard :deep(.p-steppanel-content) { padding: var(--sp-3) var(--sp-4); }
.step-lead { margin: 0 0 var(--sp-2); }
.step-note { margin: var(--sp-2) 0 0; }
.step-actions { display: flex; gap: var(--sp-2); align-items: center; flex-wrap: wrap; margin-top: var(--sp-3); }
.spacer { flex: 1; }
.setting { display: flex; gap: var(--sp-2); align-items: center; margin-bottom: var(--sp-2); }
.absent { margin-bottom: var(--sp-2); }
.fields { margin: 0; padding-left: 18px; }
.unit-heads p { margin: var(--sp-2) 0 var(--sp-1); }
.unit-heads ul { margin: 0; padding-left: 18px; }
.unit-heads .warn { color: var(--t-warn); }
.hr-heading { margin: 0 0 var(--sp-1); display: flex; gap: var(--sp-2); align-items: center; }
.hr-effects { margin: 0; padding-left: var(--sp-1); list-style: none; }
.hr-effects li { display: flex; gap: var(--sp-2); align-items: baseline; flex-wrap: wrap; padding: var(--sp-1) 0; }
.hr-effects li.none { color: var(--t-text-subtle); }
.hr-effects li.none b { color: var(--t-text-subtle); font-weight: 500; }
.hr-refs { display: inline-flex; gap: var(--sp-2); flex-wrap: wrap; }
.hr-note { margin: var(--sp-2) 0 0; font-size: 0.82rem; }
.hr-note .ulink { color: var(--t-primary); text-decoration: none; }
.event-kind { display: inline-flex; gap: var(--sp-2); align-items: center; flex-wrap: wrap; }
.result-links ul { margin: 0; padding-left: 18px; }
.result-links h3 { margin: var(--sp-3) 0 var(--sp-2); font-size: 0.95rem; }
.warn { color: var(--t-warn); }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>
