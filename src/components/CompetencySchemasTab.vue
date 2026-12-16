<template>
  <div data-testid="competency-schemas">
    <div class="schemas-toolbar">
      <div>
        <h2 style="margin:0 0 4px">Матрицы компетенций</h2>
        <p class="muted small" style="margin:0">
          Схема роли — конфигурация с версиями: черновик → активная → архивная.
          Загрузка файла создаёт черновик; активная версия меняется только явной активацией.
        </p>
      </div>
      <!-- два действия: взять пустой шаблон → заполнить → загрузить; выбор файла
           сразу открывает предпросмотр загрузки (design реш. D13) -->
      <div class="toolbar-actions">
        <Button icon="pi pi-download" label="Шаблон схемы" size="small" severity="secondary"
                v-tooltip.top="'Скачать пустой шаблон схемы — заполните и загрузите обратно'"
                :loading="busy" data-testid="schema-template" @click="downloadTemplate" />
        <FileUpload mode="basic" custom-upload choose-icon="pi pi-upload"
                    choose-label="Загрузить схему…" :accept="'.xlsx'" data-testid="schema-upload"
                    @select="onFileSelected" />
      </div>
    </div>

    <!-- путь настройки системы: типы → схемы ролей → ответственные → запуск. У шага —
         состояние числом и действие, которое его закрывает; незакрытый шаг ведёт
         прямо к месту работы (change competency-setup-path) -->
    <ol v-if="setupLoaded && !setupFailed" class="setup-path" data-testid="setup-path">
      <li class="step" :class="{ done: registryTypes.length > 0 }" data-testid="setup-step-types">
        <span class="step-name">1. Типы компетенций</span>
        <span class="step-state" data-testid="setup-types-count">типов: {{ registryTypes.length }}</span>
        <button type="button" class="ulink" data-testid="setup-types-edit" @click="openTypes">Изменить</button>
      </li>
      <li class="step" :class="{ done: !coverageFailed && !rolesWithoutSchema }" data-testid="setup-step-schemas">
        <span class="step-name">2. Схемы ролей</span>
        <span v-if="coverageFailed" class="step-state bad" data-testid="setup-schemas-failed">
          покрытие не загрузилось — обновите страницу</span>
        <span v-else class="step-state" data-testid="setup-schemas-count">ролей без схемы: {{ rolesWithoutSchema }}</span>
        <router-link v-if="coverageFailed || rolesWithoutSchema" :to="{ path: '/admin/schemas-coverage', query: { missing: '1' } }"
                     class="ulink" data-testid="setup-schemas-coverage">Покрытие схем</router-link>
      </li>
      <li class="step" :class="{ done: !versionsWithoutAssessors.length }" data-testid="setup-step-assessors">
        <span class="step-name">3. Ответственные</span>
        <span class="step-state" data-testid="setup-assessors-count">
          версий без ответственных: {{ versionsWithoutAssessors.length }}</span>
        <button v-if="versionsWithoutAssessors.length" type="button" class="ulink"
                data-testid="setup-assessors-rows" @click="onlyWithoutAssessors = true">К строкам</button>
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

    <!-- все версии — строками одной таблицы, роль — группой строк (design реш. D13):
         статус и ответственные видны без раскрытия, пункты версии — панелью по выбору строки -->
    <p v-if="onlyWithoutAssessors" class="filter-chip" data-testid="assessors-filter-chip">
      только активные версии без способного ответственного
      <i class="pi pi-times" aria-label="Показать все версии" role="button"
         data-testid="assessors-filter-clear" @click="onlyWithoutAssessors = false" />
    </p>
    <AppTable :value="shownVersions" row-key="id" size="small" :rows="100" table-testid="schemas-table"
              row-group-mode="subheader" group-rows-by="group_key" @row-click="openPanel($event.data)"
              :pt="{ rowGroupHeaderCell: { colspan: VERSION_COLUMNS } }">
      <template #groupheader="{ data: r }">
        <div class="group-head" :data-testid="`schema-group-${r.type_code}-${r.specialty}`">
          <b>{{ r.specialty }}</b>
          <Tag :value="r.type_code" :severity="typeSeverity(r.type_code)" />
          <span v-if="groupActive(r.group_key)" class="muted small" data-testid="group-active">
            активная v{{ groupActive(r.group_key)!.version }} · пунктов {{ groupActive(r.group_key)!.items_count }}
          </span>
          <span v-else class="muted small" data-testid="group-active">нет активной</span>
          <Tag v-if="groupOf(r.group_key)?.has_draft" value="есть черновик" severity="warn"
               data-testid="draft-badge" />
          <!-- «Скачать текущую схему»: активная версия пары в формате импорта -->
          <Button v-if="groupActive(r.group_key)" icon="pi pi-file-export" text rounded size="small"
                  aria-label="Скачать текущую схему"
                  v-tooltip.top="'Выгрузить активную версию в формате импорта — правь и загружай обратно'"
                  :data-testid="`schema-export-${r.type_code}-${r.specialty}`"
                  @click="downloadActiveSchema(groupOf(r.group_key)!)" />
        </div>
      </template>
      <Column header="Версия" style="width: 90px">
        <template #body="{ data: v }"><b>v{{ v.version }}</b></template>
      </Column>
      <Column header="Статус" style="width: 120px">
        <template #body="{ data: v }">
          <Tag :value="statusLabel(v.status)" :severity="statusSeverity(v.status)"
               data-testid="schema-status" />
        </template>
      </Column>
      <Column header="Пунктов" style="width: 90px">
        <template #body="{ data: v }">{{ v.items_count }}</template>
      </Column>
      <!-- ответственные версии — в порядке назначения; первый способный — действующий
           в новых сессиях, остальные запасные, без права роли — с пометкой -->
      <Column header="Ответственные за оценку">
        <template #body="{ data: v }">
          <div v-if="v.assessors?.length" class="resp-list">
            <div v-for="(a, i) in v.assessors" :key="a.employee_id" class="resp"
                 :data-testid="`schema-assessor-${v.id}-${a.employee_id}`">
              <span>{{ (i as number) + 1 }}. {{ a.full_name }}</span>
              <span v-if="!a.capable" class="resp-role bad">нет права разметки</span>
              <span v-else-if="firstCapable(v) === a.employee_id" class="resp-role acting">действующий</span>
              <span v-else class="resp-role">запасной</span>
            </div>
          </div>
          <span v-else class="muted small" data-testid="schema-assessors-empty">не назначены</span>
        </template>
      </Column>
      <Column header="Создана" style="width: 130px">
        <template #body="{ data: v }">
          <span class="small">{{ v.created_at ? new Date(v.created_at).toLocaleString('ru') : '—' }}</span>
        </template>
      </Column>
      <Column header="Действия" style="width: 190px">
        <template #body="{ data: v }">
          <span class="acts">
            <!-- реестр открыт у версии любого статуса: у активной — заменить
                 «требует замены» и дозначать ответственных; архивная — на чтение -->
            <Button icon="pi pi-users" text rounded size="small"
                    aria-label="Ответственные"
                    v-tooltip.top="'Ответственные за оценку: назначение, перенос, готовность версии'"
                    data-testid="version-assessors" @click.stop="openAssessors(v)" />
            <!-- активация — только из «готова» (новая версия проходит
                 «Готова к активации» в диалоге ответственных); устаревшую и
                 архивную возвращают повторной активацией. Чек-лист проверяется
                 при каждой активации: неготовая версия — действие недоступно
                 с причиной (regression: ready-версия застревала без кнопки) -->
            <Button v-if="v.status === 'ready'" icon="pi pi-check-circle" text rounded
                    size="small" severity="success" aria-label="Активировать"
                    :disabled="!v.ready" v-tooltip.top="activateHint(v)"
                    data-testid="version-activate" @click.stop="confirmActivate(v)" />
            <Button v-if="['deprecated', 'archived'].includes(v.status)" icon="pi pi-undo" text rounded
                    size="small" severity="secondary" aria-label="Вернуть активной"
                    :disabled="!v.ready" v-tooltip.top="activateHint(v, true)"
                    data-testid="version-reactivate" @click.stop="confirmActivate(v)" />
            <Button v-if="v.status === 'deprecated'" icon="pi pi-box" text rounded
                    size="small" severity="secondary" aria-label="В архив"
                    v-tooltip.top="'Перенести в архив (руками)'"
                    data-testid="version-archive" @click.stop="confirmArchive(v)" />
            <Button v-if="v.status === 'draft'" icon="pi pi-trash" text rounded
                    size="small" severity="danger" aria-label="Удалить черновик"
                    v-tooltip.top="'Удалить черновик'"
                    data-testid="version-delete" @click.stop="confirmDelete(v)" />
          </span>
        </template>
      </Column>
    </AppTable>

    <!-- пункты версии — панель по выбору строки: категория, название, порядок и
         описания по грейдам (только чтение); у черновика — демо-предпросмотр заполнения -->
    <Drawer v-model:visible="panelVisible" position="right" modal
            :style="{ width: '620px', maxWidth: '94vw' }" data-testid="version-panel">
      <template v-if="panelVersion" #header>
        <div class="panel-title">
          <b>v{{ panelVersion.version }} · {{ panelVersion.specialty }}</b>
          <Tag :value="panelVersion.type_code" :severity="typeSeverity(panelVersion.type_code)" />
          <Tag :value="statusLabel(panelVersion.status)" :severity="statusSeverity(panelVersion.status)" />
          <span class="muted small">пунктов: {{ panelVersion.items_count }}</span>
        </div>
      </template>
      <p v-if="panelLoading" class="muted small" data-testid="version-panel-loading">
        Пункты версии загружаются…</p>
      <template v-else>
        <div v-if="versionItems.length" class="items-list">
          <details v-for="(it, i) in versionItems" :key="it.id" class="item-row">
            <summary>
              <span class="ord">{{ i + 1 }}.</span>
              <span class="item-name">{{ it.name }}</span>
              <span v-if="it.category" class="muted small">{{ it.category }}</span>
            </summary>
            <dl class="levels">
              <template v-for="[grade, text] in levelDescriptions(it)" :key="grade">
                <dt>{{ grade }}</dt>
                <dd>{{ text }}</dd>
              </template>
            </dl>
            <p v-if="!levelDescriptions(it).length" class="muted small">описания по грейдам не заданы</p>
          </details>
        </div>
        <p v-else class="muted small" data-testid="version-panel-empty">В версии нет пунктов</p>

        <template v-if="panelVersion?.status === 'draft'">
          <h3 style="margin:16px 0 4px">Предпросмотр примера заполнения</h3>
          <Message severity="warn" :sticky="true">
            <b>демо-данные</b> — автозаполнение для оценки схемы, не сохраняются как оценки.
            Схема ещё не опубликована.
          </Message>
          <div v-if="demo" class="demo-grid">
            <RadarChart :axis="demo.axis" :self="demo.self" :manager="demo.manager"
                        :norm="demo.norm" height="480px" />
            <div class="demo-table">
              <div v-for="(name, i) in demo.axis" :key="name" class="demo-row">
                <span class="item-name" v-tooltip.top="demoTip(i)">{{ name }}</span>
                <span class="muted small">самооценка {{ demo.self[i] }} · рукля {{ demo.manager[i] }}</span>
              </div>
            </div>
          </div>
        </template>
      </template>
    </Drawer>

    <!-- реестр типов: вкладки профиля и валидация импорта строятся по нему (change 2) -->
    <h3 id="competency-types" style="margin:18px 0 6px">Типы компетенций</h3>
    <p class="muted small" style="margin:0 0 6px">
      Реестр типов: вкладки профиля сотрудников и валидация импорта строятся по нему.
      Деактивация скрывает тип из интерфейсов, схемы и разметки сохраняются; удаление не предусмотрено.
    </p>
    <div style="margin-bottom:6px">
      <Button label="Добавить тип" icon="pi pi-plus" size="small" data-testid="type-create-btn"
              @click="openTypeCreate" />
    </div>
    <AppTable :value="registryTypes" size="small" data-testid="types-table" style="max-width: 720px">
      <Column field="code" header="Код" />
      <Column field="title" header="Название" />
      <Column field="order_no" header="Порядок" />
      <Column header="Статус">
        <template #body="{ data: t }">
          <Tag :value="t.is_active ? 'активен' : 'деактивирован'"
               :severity="t.is_active ? 'success' : 'secondary'" data-testid="type-status" />
        </template>
      </Column>
      <Column header="Действия">
        <template #body="{ data: t }">
          <Button icon="pi pi-pencil" text rounded size="small"
                  v-tooltip.top="'Править тип'"
                  :data-testid="`type-edit-${t.code}`" @click="openTypeEdit(t)" />
        </template>
      </Column>
    </AppTable>

    <!-- модалка предпросмотра импорта: дифф по парам из API + явный override -->
    <Dialog v-model:visible="previewVisible" modal header="Предпросмотр загрузки схемы"
            style="width: 720px">
      <p v-if="uploadPreview" class="muted small" style="margin-top:0">
        Распознано строк: {{ uploadPreview.rows_total }}. Применение создаст
        <b>черновики</b> изменившихся пар — активные матрицы не изменятся до активации.
      </p>
      <AppTable v-if="uploadPreview" :value="uploadPreview.pairs || []" size="small"
                 data-testid="upload-pairs">
        <Column header="Тип">
          <template #body="{ data: p }">
            <Tag :value="p.type_code"
                 :severity="p.type_code === 'hard' ? 'warn' : p.type_code === 'soft' ? 'info' : 'secondary'" />
          </template>
        </Column>
        <Column field="specialty" header="Роль" />
        <Column field="items_count" header="Пунктов" />
        <Column header="Статус">
          <template #body="{ data: p }">
            <Tag :value="pairStatusLabel(p.status)" :severity="pairStatusSeverity(p.status)"
                 :data-testid="`pair-status-${p.specialty}`" />
            <span v-if="p.status === 'changed' && p.diff" class="muted small diff-counts"
                  data-testid="pair-diff-counts">
              +{{ p.diff.added.length }} −{{ p.diff.removed.length }} ~{{ p.diff.changed.length }}
            </span>
          </template>
        </Column>
        <Column header="Итог">
          <template #body="{ data: p }">
            <span v-if="p.status === 'unchanged'" class="muted small">без изменений — версия не поднимется</span>
            <span v-else>черновик v{{ p.next_version }}</span>
          </template>
        </Column>
      </AppTable>
      <!-- структурные детали изменившихся пар: добавлено/удалено/изменено по пунктам -->
      <details v-for="p in changedPairs" :key="p.type_code + p.specialty"
               class="diff-details" :data-testid="`pair-diff-${p.specialty}`">
        <summary>{{ p.type_code }}: {{ p.specialty }}</summary>
        <p v-if="p.diff?.added.length" class="small" style="margin:4px 0">
          Добавлены: {{ p.diff.added.map((i) => diffItem(i)).join('; ') }}
        </p>
        <p v-if="p.diff?.removed.length" class="small" style="margin:4px 0">
          Удалены: {{ p.diff.removed.map((i) => diffItem(i)).join('; ') }}
        </p>
        <p v-for="c in p.diff?.changed || []" :key="c.name" class="small" style="margin:4px 0">
          Изменён «{{ diffItem(c) }}»: {{ c.changes.join('; ') }}
        </p>
      </details>
      <div v-if="hasUnchangedPairs" class="force-row" data-testid="force-row">
        <Checkbox v-model="forceUpload" :binary="true" input-id="force-upload" />
        <label for="force-upload" class="small">
          Создать версии и для неизменившихся пар (явный override администратора)
        </label>
      </div>
      <Message v-for="w in uploadPreview?.warnings || []" :key="w.specialty" severity="warn"
               :sticky="true" style="margin-top:8px">
        «{{ w.specialty }}» ({{ w.type_code }}): {{ w.warning }}
      </Message>
      <Message v-for="c in uploadPreview?.conflicts || []" :key="c.row" severity="error"
               :sticky="true" style="margin-top:8px">
        Строка {{ c.row }}: {{ c.error }} — строка пропущена
      </Message>
      <template #footer>
        <Button label="Отмена" severity="secondary" text @click="previewVisible = false" />
        <Button label="Применить (создать черновики)" :loading="busy" data-testid="apply-import"
                @click="applyUpload" />
      </template>
    </Dialog>

    <!-- диалог создания/правки типа реестра -->
    <Dialog v-model:visible="typeDialogVisible" modal
            :header="typeIsNew ? 'Новый тип компетенций' : `Тип «${typeForm.code}»`"
            style="width: 480px">
      <div class="type-form">
        <label>Код (строчные латиница/цифры/дефис, неизменяем)
          <InputText v-model="typeForm.code" :disabled="!typeIsNew" data-testid="type-code-input" />
        </label>
        <label>Название (заголовок вкладки)
          <InputText v-model="typeForm.title" data-testid="type-title-input" />
        </label>
        <label>Порядок во вкладках
          <InputText v-model="typeOrderStr" type="number" data-testid="type-order-input" />
        </label>
        <label v-if="!typeIsNew" class="switch-row">
          <Checkbox v-model="typeForm.is_active" :binary="true" input-id="type-active" />
          Активен (деактивация скрывает тип, данные сохраняются)
        </label>
      </div>
      <template #footer>
        <Button label="Отмена" severity="secondary" text @click="typeDialogVisible = false" />
        <Button :label="typeIsNew ? 'Создать' : 'Сохранить'" :loading="busy"
                data-testid="type-submit" @click="saveType" />
      </template>
    </Dialog>

    <!-- блокирующие ошибки импорта: персистентный список + файл ошибок (приёмка 12.11) -->
    <ImportErrorsDialog v-model:visible="importErrorsVisible"
                        :message="importErrors?.message || ''"
                        :errors="importErrors?.errors || []" />

    <!-- реестр ответственных версии: готовность одной строкой, кого затронет правка
         (открытые сессии), назначение — только из способных (design реш. D13) -->
    <Dialog v-model:visible="assessorsVisible" modal
            :header="`Ответственные · ${assessorsVersion?.specialty || ''} · v${assessorsVersion?.version ?? ''}`"
            style="width: 760px" data-testid="assessors-dialog">
      <p v-if="readinessLoading" class="muted small" data-testid="registry-loading">
        Готовность версии и реестр загружаются…</p>
      <Message v-else-if="readinessError" severity="error" :closable="false" data-testid="registry-error">
        Не удалось загрузить реестр версии — закройте окно и откройте снова.</Message>
      <div v-else-if="readiness" class="assessors-body">
        <!-- архивная версия: бэк даёт 409 на assign/remove/copy — форму скрываем -->
        <div v-if="assessorsReadonly" class="muted small" data-testid="assessors-readonly-note">
          Архивная версия — ответственные доступны только для чтения
        </div>
        <!-- готовность — одной строкой: незакрытые пункты названы, закрытые места не занимают -->
        <Message :severity="readiness.ready ? 'success' : 'warn'" :closable="false"
                 data-testid="readiness-checks">
          <div v-if="readiness.ready" data-testid="readiness-line">
            Чек-лист готовности к активации закрыт — версия готова.
          </div>
          <div v-else data-testid="readiness-line">
            Чек-лист готовности к активации не закрыт:
            <ul class="failed-list">
              <li v-for="f in failedChecks" :key="f.check">{{ f.text }}</li>
            </ul>
          </div>
          <div class="muted small">
            Задания оценки получает первый способный — действующий, остальные —
            запасные; без назначенных по типу версия не активируется, а сессии
            сотрудникам не запускаются.
          </div>
        </Message>
        <!-- кого затронет правка реестра: открытые сессии версии — счётчик-ссылкой в
             реестр сессий (заказчик 14.12: «делай ссылку на фильтр, не выводи их в модалке»).
             Окно закрываем сами: вкладки админки не перемонтируются, диалог иначе
             остаётся поверх реестра, куда ведёт ссылка -->
        <p class="open-sessions" data-testid="registry-open-sessions">
          <router-link v-if="openSessions.length" class="ulink"
                       :to="`/admin/assessment-sessions?matrix_id=${assessorsVersion?.id}&status=open`"
                       data-testid="registry-open-sessions-link" @click="assessorsVisible = false">
            Открытых сессий по версии: {{ openSessions.length }} →
          </router-link>
          <span v-else class="muted small" data-testid="registry-open-sessions-none">
            Открытых сессий по версии нет — правка коснётся только новых сессий.
          </span>
        </p>
        <!-- назначение по типу: список — только способные (кандидаты готовности версии) -->
        <div v-if="!assessorsReadonly" class="assign-row">
          <Select v-model="assessorsType" :options="readiness.types" size="small"
                  data-testid="assessors-type" class="grow" />
          <MultiSelect v-model="assessorsPick" :options="candidateOptions" size="small"
                       option-label="label" option-value="value" filter
                       :placeholder="candidateOptions.length ? 'Добавить сотрудников' : 'Нет кандидатов'"
                       class="grow" data-testid="assessors-pick" />
          <Button label="Назначить" size="small" :loading="assessorsBusy"
                  :disabled="!assessorsPick.length" data-testid="assessors-assign"
                  @click="assignPicked" />
        </div>
        <p v-if="!assessorsReadonly && !candidateOptions.length" class="muted small"
           data-testid="assessors-no-candidates">
          По типу «{{ assessorsType }}» нет сотрудников с правом роли — назначьте роль в «Пользователи и роли».
        </p>
        <!-- список назначенных — порядок назначения (приоритет, design реш. D8):
             первый способный станет действующим в новых сессиях, остальные — запасные -->
        <AppTable :value="assessorRows" size="small">
          <Column header="№" style="width: 2.5rem">
            <template #body="{ data: a }">
              <span class="ord">{{ orderOf(a) }}.</span>
            </template>
          </Column>
          <Column header="Оценщик">
            <template #body="{ data: a }">
              {{ a.name }}
              <div v-if="actingId === a.employee_id" class="ord-role acting"
                   data-testid="assessor-acting">
                действующий в новых сессиях</div>
              <div v-else class="ord-role">запасной</div>
            </template>
          </Column>
          <Column field="email" header="Email" />
          <Column header="Статус">
            <template #body="{ data: a }">
              <Tag v-if="a.needs_replacement" value="требует замены" severity="danger"
                   v-tooltip.top="'Уволен/деактивирован — замените до активации'" />
              <!-- единое правило исполнителя: роль учётной записи не позволяет
                   оценивать этот тип — задания оценки ему не назначаются -->
              <Tag v-else-if="a.no_right" value="нет права разметки" severity="warn"
                   data-testid="assessor-no-right"
                   v-tooltip.top="'Роль учётной записи не позволяет оценивать этот тип: задания оценки ему не назначаются, сессии по типу не запускаются'" />
              <Tag v-else value="активен" severity="success" />
            </template>
          </Column>
          <!-- недоступное действие не показывается: последнего способного, чью оценку
               ждут открытые сессии, убрать нельзя — вместо кнопки причина и следующий
               шаг здесь же: сначала добавить ответственного, затем назначать замену.
               Ссылки на сессии строка не несёт — с карточки ответственных не уводим -->
          <Column header="">
            <template #body="{ data: a }">
              <Button v-if="!assessorsReadonly && a.removable" icon="pi pi-ban" text rounded
                      size="small" severity="danger" aria-label="Убрать" v-tooltip.top="'Убрать из оценщиков'"
                      :disabled="assessorsBusy" @click="removeAssessorRow(a)" />
              <span v-else-if="!assessorsReadonly && !a.removable" class="muted small stuck"
                    data-testid="assessor-stuck">
                убрать нельзя: {{ stuckText(a.stuck_sessions) }} — заменить не на кого:
                сначала добавьте ответственного этим типом, затем назначайте замену
              </span>
            </template>
          </Column>
        </AppTable>
        <div v-if="!assessorsReadonly" class="dialog-actions">
          <Button label="Скопировать с предыдущей версии" size="small" text
                  :loading="assessorsBusy" @click="copyFromPrevious" />
          <Button v-if="assessorsVersion?.status === 'draft'" label="Готова к активации"
                  size="small" severity="success" :disabled="!readiness.ready"
                  v-tooltip.top="readiness.ready ? '' : 'Закройте пункты чек-листа'"
                  data-testid="mark-ready" @click="markReady" />
        </div>
        <!-- результат правки реестра — строкой в самом окне (оно остаётся открытым):
             тосты поверх открытого окна складываются стопкой и перекрывают его шапку -->
        <Message v-if="registryNotice" :severity="registryNotice.severity" :closable="false"
                 data-testid="registry-notice">
          {{ registryNotice.text }}
        </Message>
      </div>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import Drawer from 'primevue/drawer'
import FileUpload from 'primevue/fileupload'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import MultiSelect from 'primevue/multiselect'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import RadarChart from './RadarChart.vue'
import { competenciesApi, competencyTypesApi, type SchemasCoverageRow } from '../api/endpoints'
import ImportErrorsDialog from './ImportErrorsDialog.vue'
import type { ImportErrorRow } from './ImportErrorsDialog.vue'
import type { CompetencyTypeAllRow, RadarData, RegistryEffects, SchemasOverview, SchemaDiffPair, SchemaGroup, SchemaVersion } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { useAppConfirm } from '../composables/useAppConfirm'
import { sessionsWord } from '../domain/plural'
import { trackAction } from '../api/endpoints'
import { useToast } from 'primevue/usetoast'

const toast = useToast()
const confirmDialog = useAppConfirm()

const CHECK_LABELS: Record<string, string> = {
  items_imported: 'Пункты импортированы', norms_filled: 'Нормы заполнены',
  assessors_assigned: 'Ответственные назначены по типам',
  no_fired_assessors: 'Уволенных оценщиков нет',
}

/** подсказка действия активации: причина недоступности — незакрытые пункты чек-листа */
function activateHint(v: SchemaVersion, reactivate = false): string {
  const what = reactivate ? 'Вернуть активной' : 'Активировать версию'
  if (v.ready === false) {
    return `${what} недоступно: не закрыто — ${(v.failed_checks || [])
      .map((k) => (CHECK_LABELS[k] || k).toLowerCase()).join(', ')}`
  }
  return `${what}: прежняя активная уйдёт в устаревшие`
}

function checkLabel(key: string): string {
  return CHECK_LABELS[key] || key
}

const overview = ref<SchemasOverview | null>(null)
const route = useRoute()
const router = useRouter()
const registryTypes = ref<CompetencyTypeAllRow[]>([])
const busy = ref(false)

type MatrixItemRow = Awaited<ReturnType<typeof competenciesApi.matrixItems>>[number]

type GroupRow = SchemaGroup & { key: string }
/** в группе роли активная версия — первой (номер роли не играет), остальные — в
 *  порядке сервера, по возрастанию номера (openspec: tables-unified-format) */
const groups = computed<GroupRow[]>(() => (overview.value?.groups || []).map((g) => ({
  ...g,
  key: `${g.type_code}|${g.specialty}`,
  versions: [...g.versions].sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active')),
})))
const groupOf = (key: string): GroupRow | undefined => groups.value.find((g) => g.key === key)
const groupActive = (key: string): SchemaVersion | undefined =>
  groupOf(key)?.versions.find((v) => v.status === 'active')

/** строка общей таблицы — версия со своей группой: роль задаёт группу строк */
type VersionRow = SchemaVersion & { group_key: string; specialty: string; type_code: string }
const versionRows = computed<VersionRow[]>(() => groups.value.flatMap((g) =>
  g.versions.map((v) => ({ ...v, group_key: g.key, specialty: g.specialty, type_code: g.type_code }))))
/** колонок в таблице версий. PrimeVue даёт ячейке заголовка группы colspan на одну
 *  меньше — полоса роли обрывалась до «Действия»; через pass-through ставим своё
 *  (тест сверяет с числом колонок шапки). */
const VERSION_COLUMNS = 6

// --- путь настройки системы: состояния шагов считаются из данных страницы ---
/** покрытие схем — роли без схемы (шаг 2); грузится вместе с обзором. Отказ —
 *  явное состояние шага, а не «ноль ролей без схемы» */
const coverage = ref<SchemasCoverageRow[]>([])
const coverageFailed = ref(false)
const rolesWithoutSchema = computed(() => coverage.value.filter((r) => r.status === 'missing').length)
/** активные версии без способного действующего (шаг 3): черновики закрывает чек-лист
 *  активации, устаревшие и архивные не запускаются */
const versionsWithoutAssessors = computed(() =>
  versionRows.value.filter((v) => v.status === 'active' && !v.assessors?.some((a) => a.capable)))
/** «К строкам» шага 3: таблица показывает только незакрытые версии, снятие — явное */
const onlyWithoutAssessors = ref(false)
const shownVersions = computed(() =>
  onlyWithoutAssessors.value ? versionsWithoutAssessors.value : versionRows.value)
const openSteps = computed(() =>
  Number(coverageFailed.value || rolesWithoutSchema.value > 0)
  + Number(versionsWithoutAssessors.value.length > 0))
const setupReady = computed(() => openSteps.value === 0)
/** шаги строятся из трёх загрузок: до их конца и при отказе обзора панель не показывается */
const setupLoaded = ref(false)
const setupFailed = ref(false)
/** шаг 1: реестр типов живёт ниже на этой же странице */
function openTypes() {
  document.getElementById('competency-types')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
/** первый способный по порядку назначения — действующий в новых сессиях */
const firstCapable = (v: SchemaVersion): number | undefined =>
  v.assessors?.find((a) => a.capable)?.employee_id
function typeSeverity(code: string): 'warn' | 'info' | 'secondary' {
  return code === 'hard' ? 'warn' : code === 'soft' ? 'info' : 'secondary'
}

onMounted(load)

async function load() {
  try {
    overview.value = await competenciesApi.schemas()
    openLinkedRegistry()
  } catch (e) {
    setupFailed.value = true
    toast.add({ severity: 'error', summary: 'Не удалось загрузить схемы', detail: errMsg(e), life: 8000 })
  }
  try {
    registryTypes.value = await competencyTypesApi.all()
  } catch { registryTypes.value = [] }
  try {
    coverage.value = await competenciesApi.schemasCoverage()
  } catch { coverageFailed.value = true }
  setupLoaded.value = true
}

/** ссылка на реестр ответственных версии (?registry=<id версии>): сюда ведут
 *  причины запуска «нет ответственного». Вкладки админки не перемонтируются —
 *  слушаем адрес; параметр расходуется (адрес остаётся честным) */
function openLinkedRegistry() {
  const id = Number(route.query.registry)
  if (!(id > 0)) return
  const v = versionRows.value.find((x) => x.id === id)
  if (!v) return
  openAssessors(v)
  void router.replace({ query: { ...route.query, registry: undefined } })
}
watch(() => route.query.registry, openLinkedRegistry)

function statusLabel(status: string): string {
  return ({ draft: 'черновик', ready: 'готова', active: 'активная',
            deprecated: 'устаревшая', archived: 'архивная' } as Record<string, string>)[status] || status
}
function statusSeverity(status: string): 'warn' | 'success' | 'secondary' | 'info' {
  return ({ draft: 'warn', ready: 'info', active: 'success',
            deprecated: 'secondary', archived: 'secondary' } as const)[status as 'draft'] || 'secondary'
}

// --- панель пунктов версии: открывается выбором строки таблицы; содержимое грузится
//     запросом — на каждое открытие новое состояние, без данных прежней версии ---
const panelVisible = ref(false)
const panelVersion = ref<VersionRow | null>(null)
const panelLoading = ref(false)
const versionItems = ref<MatrixItemRow[]>([])
const demo = ref<RadarData | null>(null)
/** номер открытия: ответ прежнего открытия не должен попасть в новую панель */
let panelReq = 0

async function openPanel(v: VersionRow) {
  const req = ++panelReq
  panelVersion.value = v
  panelVisible.value = true
  versionItems.value = []
  demo.value = null
  panelLoading.value = true
  try {
    const items = await competenciesApi.matrixItems(v.id)
    if (req === panelReq) versionItems.value = items
  } catch (e) {
    if (req === panelReq) {
      toast.add({ severity: 'error', summary: 'Не удалось загрузить пункты', detail: errMsg(e), life: 8000 })
    }
  } finally {
    if (req === panelReq) panelLoading.value = false
  }
  if (v.status === 'draft') {
    try {
      const d = await competenciesApi.schemaDemo(v.id)
      if (req === panelReq) demo.value = d
    } catch { /* демо недоступно — блок просто не покажется */ }
  }
}

/** описания пункта по грейдам — «грейд: текст» (не заданы — пусто) */
function levelDescriptions(it: Record<string, unknown>): [string, string][] {
  return Object.entries((it.level_descriptions as Record<string, string> | undefined) || {})
}
function demoTip(i: number): string {
  const it = versionItems.value[i]
  return it ? levelDescriptions(it).map(([g, t]) => `${g}: ${t}`).join('\n') : ''
}

async function downloadTemplate() {
  busy.value = true
  try {
    const blob = await competenciesApi.schemaTemplate()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'competency-schema-template.xlsx'
    a.click()
    URL.revokeObjectURL(url)
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Не удалось скачать шаблон', detail: errMsg(e), life: 8000 })
  } finally { busy.value = false }
}

// --- загрузка схемы: выбор файла → предпросмотр с диффом → apply (с опциональным force) ---

const previewVisible = ref(false)
const uploadPreview = ref<Awaited<ReturnType<typeof competenciesApi.previewSchemaImport>> | null>(null)
/** явный override администратора: черновики и для неизменившихся пар */
const forceUpload = ref(false)

/** выбранный файл сразу уходит в предпросмотр — отдельной кнопки «Загрузить» нет */
async function onFileSelected(e: { files: File[] }) {
  const file = e.files?.[0]
  if (!file) return
  busy.value = true
  try {
    uploadPreview.value = await competenciesApi.previewSchemaImport(file)
    forceUpload.value = false
    previewVisible.value = true
  } catch (e) {
    showImportErrors(e, 'Ошибка разбора файла')
  } finally { busy.value = false }
}

/** изменившиеся пары — для структурных деталей под таблицей */
const changedPairs = computed(() =>
  (uploadPreview.value?.pairs || []).filter((p) => p.status === 'changed'))
const hasUnchangedPairs = computed(() =>
  (uploadPreview.value?.pairs || []).some((p) => p.status === 'unchanged'))

function pairStatusLabel(s: SchemaDiffPair['status']): string {
  return ({ new: 'новая', changed: 'изменилось', unchanged: 'без изменений' } as const)[s]
}
function pairStatusSeverity(s: SchemaDiffPair['status']): 'info' | 'warn' | 'secondary' {
  return ({ new: 'info', changed: 'warn', unchanged: 'secondary' } as const)[s]
}
/** пункт диффа — «категория/имя» (категория может быть пустой) */
function diffItem(i: { category: string; name: string }): string {
  return i.category ? `${i.category}/${i.name}` : i.name
}

/** Блокирующие ошибки импорта — персистентная модалка со списком + файл ошибок
 * (приёмка 12.11), не исчезающий тост. Строчный detail (словарные импорты) — текстом. */
const importErrorsVisible = ref(false)
const importErrors = ref<{ message: string; errors: ImportErrorRow[] } | null>(null)

function showImportErrors(e: unknown, fallbackSummary: string) {
  const detail = (e as { detail?: unknown })?.detail
  if (detail && typeof detail === 'object' && 'errors' in detail) {
    const d = detail as { message?: string; errors: ImportErrorRow[] }
    importErrors.value = { message: d.message || fallbackSummary, errors: d.errors || [] }
    importErrorsVisible.value = true
    return
  }
  toast.add({ severity: 'error', summary: fallbackSummary, detail: errMsg(e), life: 10000 })
}

async function applyUpload() {
  if (!uploadPreview.value) return
  busy.value = true
  try {
    await competenciesApi.applySchemaImport(uploadPreview.value.batch_id, forceUpload.value)
    trackAction('admin.competency-schemas', { action: 'apply-import', batch_id: uploadPreview.value.batch_id })
    toast.add({ severity: 'success',
                summary: 'Схемы загружены: созданы черновики. Активация — вручную в этом разделе.', life: 8000 })
    previewVisible.value = false
    await load()
  } catch (e) {
    showImportErrors(e, 'Не удалось применить')
  } finally { busy.value = false }
}

/** «Скачать текущую схему» (приёмка 12.11): активная версия пары (тип, роль)
 * в формате импорта — правь и загружай обратно; повторный импорт без правок
 * не поднимает версию. */
async function downloadActiveSchema(g: GroupRow) {
  const v = groupActive(g.key)
  if (!v) return
  busy.value = true
  try {
    const blob = await competenciesApi.schemaExport(v.id)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `schema-${g.type_code}-${g.specialty}-v${v.version}.xlsx`
    a.click()
    URL.revokeObjectURL(url)
    trackAction('admin.competency-schemas', { action: 'export-schema', matrix_id: v.id })
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Не удалось выгрузить схему', detail: errMsg(e), life: 8000 })
  } finally { busy.value = false }
}

// --- реестр типов: создание/правка/деактивация ---

const typeDialogVisible = ref(false)
const typeIsNew = ref(true)
const typeWasActive = ref(true)
const typeForm = ref<CompetencyTypeAllRow>({ code: '', title: '', order_no: 0, is_active: true })
/** InputText держит строку — число разбираем на запись */
const typeOrderStr = computed({
  get: () => String(typeForm.value.order_no),
  set: (v: string) => { typeForm.value.order_no = Number(v) || 0 },
})

function openTypeCreate() {
  typeIsNew.value = true
  typeForm.value = { code: '', title: '', order_no: (registryTypes.value.length + 1) * 10, is_active: true }
  typeDialogVisible.value = true
}
function openTypeEdit(t: CompetencyTypeAllRow) {
  typeIsNew.value = false
  typeWasActive.value = t.is_active
  typeForm.value = { ...t }
  typeDialogVisible.value = true
}

async function saveType() {
  busy.value = true
  try {
    if (typeIsNew.value) {
      await competencyTypesApi.create({
        code: typeForm.value.code, title: typeForm.value.title, order_no: typeForm.value.order_no,
      })
      toast.add({ severity: 'success', summary: `Тип «${typeForm.value.code}» создан`, life: 4000 })
    } else {
      if (typeWasActive.value && !typeForm.value.is_active) {
        const ok = await confirmDialog.ask({
          header: `Деактивировать тип «${typeForm.value.code}»?`,
          message: 'Вкладка типа скроется из профилей; схемы, разметки и история сохранятся.',
          okLabel: 'Деактивировать', danger: true,
        })
        if (ok === null) return
      }
      await competencyTypesApi.patch(typeForm.value.code, {
        title: typeForm.value.title, order_no: typeForm.value.order_no,
        is_active: typeForm.value.is_active,
      })
      toast.add({ severity: 'success', summary: 'Тип сохранён', life: 4000 })
    }
    trackAction('admin.competency-types', { action: typeIsNew.value ? 'create' : 'update', code: typeForm.value.code })
    typeDialogVisible.value = false
    await load()
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Не удалось сохранить тип', detail: errMsg(e), life: 8000 })
  } finally { busy.value = false }
}

// --- активация и удаление черновика (модалки подтверждений) ---

async function confirmActivate(v: VersionRow) {
  const active = groupActive(v.group_key)
  // незавершённые задания скоупа — до подтверждения (число — из чек-листа
  // готовности; ошибку уже показал endpoints): открытая сессия остаётся на
  // снапшоте прежней версии, по новой идут новые запуски
  let unfinished: number
  try {
    unfinished = (await competenciesApi.schemaReadiness(v.id)).unfinished_assignments
  } catch { return }
  const ok = await confirmDialog.ask({
    header: `Активировать схему «${v.specialty}» (${v.type_code})?`,
    message:
      'Заполнение перейдёт на эту версию; прежняя активная уйдёт в устаревшие, история сохранится.\n\n'
      + `Активировать версию: v${v.version}\n`
      + `Сейчас активна: ${active ? `v${active.version}` : 'нет'}\n`
      + (unfinished
        ? `Незавершённых заданий по схеме: ${unfinished} — останутся открытыми по прежней версии и будут закрываться по ней; новые запуски — по новой версии\n`
        : 'Незавершённых заданий по схеме нет\n')
      + 'Автозапуск переоценки при активации отключён — запускайте вручную',
    okLabel: 'Активировать',
  })
  if (ok === null) return
  try {
    await competenciesApi.activateSchema(v.id)
    trackAction('admin.competency-schemas', { action: 'activate', matrix_id: v.id })
    toast.add({ severity: 'success', summary: `Версия v${v.version} активна`, life: 4000 })
    await load()
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Не удалось активировать', detail: errMsg(e), life: 8000 })
  }
}

async function confirmArchive(v: SchemaVersion) {
  const ok = await confirmDialog.ask({
    header: `Перенести v${v.version} в архив?`,
    message: `Версия: v${v.version} (устаревшая)\nАрхивная версия неизменяема; вернуть можно повторной активацией.`,
    okLabel: 'В архив',
  })
  if (ok === null) return
  try {
    await competenciesApi.archiveSchema(v.id)
    toast.add({ severity: 'success', summary: `Версия v${v.version} в архиве`, life: 4000 })
    await load()
  } catch { /* raise уже показал ошибку */ }
}

// --- реестр ответственных за оценку (change 4) ---

type Readiness = Awaited<ReturnType<typeof competenciesApi.schemaReadiness>>

const assessorsVisible = ref(false)
const assessorsVersion = ref<VersionRow | null>(null)
const readiness = ref<Readiness | null>(null)
const readinessLoading = ref(false)
const readinessError = ref(false)
const assessorsBusy = ref(false)
const assessorsType = ref('')
const assessorsPick = ref<number[]>([])
/** архивная версия — реестр только на чтение (бэк даёт 409 на изменения) */
const assessorsReadonly = computed(() => assessorsVersion.value?.status === 'archived')

function openAssessors(v: VersionRow) {
  assessorsVersion.value = v
  assessorsVisible.value = true
  // в диалоге — только загруженное: чек-лист и тип прежней версии не показываются
  readiness.value = null
  assessorsType.value = ''
  registryNotice.value = null
  void loadReadiness(v.id)
}

/** незакрытые пункты чек-листа — только они занимают место; по ответственным —
 *  какие типы без них */
const failedChecks = computed(() => {
  const r = readiness.value
  if (!r) return []
  const out: { check: string; text: string }[] = []
  for (const [key, ok] of Object.entries(r.checks)) {
    if (ok) continue
    const bare = key === 'assessors_assigned'
      ? r.types.filter((t) => !(r.assessors[t] || []).length) : []
    out.push({ check: key, text: checkLabel(key) + (bare.length ? ` — ${bare.join(', ')}` : '') })
  }
  return out
})
/** открытые сессии версии — кого затронет правка реестра: показаны счётчиком-ссылкой
 *  в реестр сессий (сами сессии с действующими остаются в ответе готовности) */
const openSessions = computed(() => readiness.value?.open_sessions || [])
/** кого можно назначить по выбранному типу: способные, не входящие в реестр —
 *  список выбора не предлагает того, кого нельзя записать (capability-before-list) */
const candidateOptions = computed(() =>
  (readiness.value?.candidates?.[assessorsType.value] || [])
    .map((c) => ({ label: c.full_name, value: c.employee_id })))

/** строки списка типа — в порядке назначения (сортировка реестра — бэк, D8) */
const assessorRows = computed(() => readiness.value?.assessors[assessorsType.value] || [])
function orderOf(a: { employee_id: number }): number {
  return assessorRows.value.findIndex((x) => x.employee_id === a.employee_id) + 1
}
/** причина у того, кого убрать нельзя: сколько сессий ждут его оценку */
function stuckText(n: number): string {
  return n === 1 ? 'оценку ждёт 1 сессия' : `оценку ждут ${n} ${sessionsWord(n)}`
}
/** действующий в новых сессиях — первый способный (задания уходят ему; неспособный
 *  первый в запуске отфильтровывается) */
const actingId = computed(() =>
  assessorRows.value.find((a) => !a.needs_replacement && !a.no_right)?.employee_id)

async function loadReadiness(matrixId: number) {
  readinessLoading.value = true
  readinessError.value = false
  try {
    const data = await competenciesApi.schemaReadiness(matrixId)
    readiness.value = data
    // тип оценщика — из загруженного чек-листа: другой версии там нет (пустой
    // селектор и «Нет данных» при первом открытии после иной версии)
    if (data.types.length && !data.types.includes(assessorsType.value)) {
      assessorsType.value = data.types[0]
    }
  } catch {
    readinessError.value = true
  } finally {
    readinessLoading.value = false
  }
}

async function refreshAssessors() {
  if (assessorsVersion.value) await loadReadiness(assessorsVersion.value.id)
}

/** результат правки реестра — строкой в самом (открытом) окне, без тостов:
 *  тосты поверх окна складываются стопкой и перекрывают его шапку */
const registryNotice = ref<{ severity: 'success' | 'info' | 'warn'; text: string } | null>(null)
// следствие относится к типу, который правили: при смене типа строка сбрасывается
watch(assessorsType, () => { registryNotice.value = null })

/** Последствия правки реестра для открытых сессий — по следствию из ответа
 *  (имена — с бэка): где сменился действующий, кому вошли запасные; ничего не
 *  поменялось — сказать это явно (заказчик 11.12: правка реестра выглядела так,
 *  будто в системе ничего не произошло). Сменившийся действующий —
 *  предупреждением: задания пересозданы. */
function showEffects(r: RegistryEffects): void {
  registryNotice.value = {
    severity: r.acting_changed.length ? 'warn' : 'info',
    text: effectsText(r),
  }
}

function effectsText(r: RegistryEffects): string {
  if (r.acting_changed.length) {
    return 'Действующий сменился: ' + r.acting_changed.map((c) =>
      `сессия #${c.session_id} (${c.employee_name}), ${c.type_code}: `
      + `${c.former_employee_name ?? '—'} → ${c.acting_employee_name}`).join('; ')
      + '. Задания пересозданы, уведомления отправлены.'
  }
  return r.spares_added
    ? 'Действующие не менялись: новые ответственные вошли запасными '
      + `(открытых сессий: ${r.spares_added}).`
    : 'Действующие на открытых сессиях не менялись.'
}

async function assignPicked() {
  if (!assessorsVersion.value || !assessorsPick.value.length) return
  assessorsBusy.value = true
  try {
    const r = await competenciesApi.assignAssessors(assessorsVersion.value.id,
      assessorsType.value, assessorsPick.value)
    assessorsPick.value = []
    // окно остаётся открытым: результат виден сразу, без повторного открытия
    // (заказчик 11.12); список и чек-лист перечитаны на месте
    await refreshAssessors()
    await load()
    showEffects(r)
  } catch { /* raise уже показал */ } finally { assessorsBusy.value = false }
}

async function removeAssessorRow(a: { employee_id: number; name: string;
  needs_replacement?: boolean; no_right?: boolean }) {
  if (!assessorsVersion.value) return
  // последствия до нажатия — по месту в списке: действующий (первый способный),
  // неспособный (на открытых сессиях может числиться действующим «под угрозой»
  // срыва — живой показ 11.12 это поймал) или запасной
  const effect = actingId.value === a.employee_id
    ? 'Он действующий: на открытых сессиях этой версии действующим станет следующий '
      + 'способный ответственный. Его задание отменится, новому будут созданы задание '
      + 'и уведомление, ему уйдёт уведомление о переназначении.'
    : a.needs_replacement || a.no_right
      ? 'Он не может оценивать этот тип. Если на открытых сессиях он числится '
        + 'действующим (сторона «под угрозой срыва»), после удаления действующим '
        + 'станет следующий способный — ему будут созданы задание и уведомление.'
      : 'Он запасной: заданий нет, действующие на открытых сессиях не меняются.'
  // подтверждение модалкой с объектом действия («Кого»)
  const ok = await confirmDialog.ask({
    header: 'Убрать из оценщиков',
    message: `Кого: ${a.name}\nТип: ${assessorsType.value}, версия v${assessorsVersion.value.version}\n\n`
      + effect + '\nПодтверждённые им стороны не меняются.',
    okLabel: 'Убрать', danger: true,
  })
  if (ok === null) return
  assessorsBusy.value = true
  try {
    const r = await competenciesApi.removeAssessor(assessorsVersion.value.id,
      assessorsType.value, a.employee_id)
    await refreshAssessors()
    await load()
    showEffects(r)
  } catch { /* raise уже показал */ } finally { assessorsBusy.value = false }
}

async function copyFromPrevious() {
  const v = assessorsVersion.value
  const group = v && groupOf(v.group_key)
  if (!v || !group) return
  const prev = group.versions
    .filter((x) => x.id !== v.id)
    .sort((a, b) => b.version - a.version)[0]
  if (!prev) {
    registryNotice.value = { severity: 'warn', text: 'Предыдущей версии нет' }
    return
  }
  assessorsBusy.value = true
  try {
    const r = await competenciesApi.copyAssessors(v.id, prev.id)
    // окно остаётся открытым — перенесённый список виден на месте
    await refreshAssessors()
    // «0» — не успех: объясняем, почему ничего не перенесено
    if (r.copied > 0) {
      // переносится только способный — сколько пропущено без права, сказано явно
      registryNotice.value = { severity: r.skipped_no_right ? 'warn' : 'success',
        text: `Скопировано ответственных: ${r.copied}`
          + (r.skipped_no_right ? `. Пропущено без права оценки: ${r.skipped_no_right}` : '') }
      await load()
    } else if (r.already > 0) {
      registryNotice.value = { severity: 'info',
        text: `Уже скопировано: все ответственные предыдущей версии (${r.already}) уже перенесены` }
    } else {
      registryNotice.value = { severity: 'warn',
        text: 'Нечего копировать: в предыдущей версии нет назначенных ответственных — назначите вручную' }
    }
  } catch { /* raise уже показал */ } finally { assessorsBusy.value = false }
}

async function markReady() {
  if (!assessorsVersion.value) return
  assessorsBusy.value = true
  try {
    await competenciesApi.markSchemaReady(assessorsVersion.value.id)
    toast.add({ severity: 'success', summary: 'Версия готова к активации', life: 4000 })
    // целевое действие выполнено — окно закрывается, «Активировать» уже на месте
    assessorsVisible.value = false
    await load()
  } catch { /* raise уже показал */ } finally { assessorsBusy.value = false }
}

async function confirmDelete(v: VersionRow) {
  const ok = await confirmDialog.ask({
    header: `Удалить черновик схемы «${v.specialty}» (${v.type_code})?`,
    message: `Роль: ${v.specialty} (${v.type_code})\nУдалить черновик: v${v.version} (${v.items_count} пунктов)\n\n`
      + 'Черновик можно перезалить повторным импортом; опубликованные версии затронуты не будут.',
    okLabel: 'Удалить черновик',
    danger: true,
  })
  if (ok === null) return
  try {
    await competenciesApi.deleteSchemaDraft(v.id)
    trackAction('admin.competency-schemas', { action: 'delete-draft', matrix_id: v.id })
    toast.add({ severity: 'success', summary: `Черновик v${v.version} удалён`, life: 4000 })
    await load()
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Не удалось удалить', detail: errMsg(e), life: 8000 })
  }
}
</script>

<style scoped>
.schemas-toolbar { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
.toolbar-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
/* заголовок группы (роль) — полоса над строками версий этой роли */
:deep(.p-datatable-row-group-header) { background: #f1f5f9 !important; }
:deep(.p-datatable-row-group-header td) { padding: 10px 12px !important; }
.group-head { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.group-head b { font-size: 1rem; }
.acts { display: flex; gap: 8px; }
.resp-list { display: flex; flex-direction: column; gap: 2px; }
.resp { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.resp-role { font-size: 0.78rem; color: #64748b; }
.resp-role.acting { color: #0f172a; font-weight: 600; }
.resp-role.bad { color: #b45309; }
.panel-title { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.items-list { border: 1px solid #e2e8f0; border-radius: 8px; padding: 4px 12px; }
/* пункт — раскрытие описаний по грейдам (только чтение) */
.item-row summary { display: flex; gap: 12px; align-items: baseline; padding: 6px 0; cursor: pointer; list-style: none; }
.item-row summary::-webkit-details-marker { display: none; }
.item-row summary::after { content: '▾'; color: #94a3b8; margin-left: auto; }
.item-row[open] summary::after { content: '▴'; }
.item-name { max-width: 360px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ord { color: #64748b; }
.levels { margin: 0 0 8px 22px; display: grid; grid-template-columns: max-content 1fr; gap: 2px 10px;
  font-size: 0.85rem; }
.levels dt { font-weight: 600; }
.levels dd { margin: 0; color: #334155; }
.demo-grid { display: grid; grid-template-columns: 1fr; gap: 14px; margin-top: 8px; }
.demo-table { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 12px; align-self: start; }
.demo-row { display: flex; justify-content: space-between; gap: 12px; padding: 3px 0; }
.diff-counts { margin-left: 6px; }
.diff-details { margin: 6px 0; font-size: 0.85rem; }
.diff-details summary { cursor: pointer; color: #2563eb; }
.force-row { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
.type-form { display: flex; flex-direction: column; gap: 10px; }
.type-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
.type-form .switch-row { flex-direction: row; align-items: center; }
.assessors-body { display: flex; flex-direction: column; gap: 12px; }
.failed-list { margin: 4px 0 0 18px; padding: 0; }
.open-sessions { display: flex; flex-direction: column; gap: 4px; }
.open-session { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.assign-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.assign-row .grow { flex: 1; min-width: 180px; }
.ord-role { font-size: 0.78rem; color: #64748b; }
.ord-role.acting { color: #0f172a; font-weight: 600; }
.dialog-actions { display: flex; gap: 10px; justify-content: flex-end; }
.ulink { color: #2563eb; text-decoration: none; }
.ulink:hover { text-decoration: underline; }
button.ulink { background: none; border: 0; padding: 0; cursor: pointer; font: inherit; text-align: left; }
.small { font-size: 0.78rem; }
/* путь настройки: четыре шага в ряд; закрытый — зелёный, незакрытый — с числом и действием */
.setup-path { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; list-style: none; padding: 0; margin: 0 0 12px; }
.setup-path .step { display: flex; flex-direction: column; gap: 4px; border: 1px solid #fde68a; background: #fffbeb; border-radius: 10px; padding: 10px 12px; font-size: .85rem; }
.setup-path .step.done { border-color: #bbf7d0; background: #f0fdf4; }
.step-name { font-weight: 600; color: #1e293b; }
.step-state { color: #475569; }
.step-state.bad { color: #b91c1c; }
.filter-chip { display: inline-flex; align-items: center; gap: 6px; margin: 0 0 8px; background: #eef2ff; border-radius: 999px; padding: 3px 10px; font-size: .85rem; }
.filter-chip .pi-times { cursor: pointer; }
.stuck { display: inline; }
</style>
