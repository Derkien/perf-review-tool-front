<template>
  <!-- Карточка матрицы (роль × тип), /admin/schemas/:id — id любой версии пары
       (заказчик 16.12: реестр — базовая информация, разбор — в карточке, по
       аналогии с запусками). Версии пары — таблицей (активная первой); пункты
       версии и реестр ответственных — действиями, строка кнопкой не является -->
  <div class="matrix-card" data-testid="matrix-card">
    <Message v-if="failed" severity="error" :closable="false" data-testid="matrix-error">
      Матрица #{{ matrixId }} не найдена — вернитесь к реестру матриц.
    </Message>
    <p v-else-if="!group" class="muted small">Матрица загружается…</p>
    <template v-else>
      <div class="card-toolbar">
        <h2 style="margin:0" data-testid="matrix-title">
          {{ group.specialty }}
          <Tag :value="group.type_code" :severity="typeSeverity(group.type_code)" data-testid="matrix-type" />
          <Tag v-if="active" :value="`активная v${active.version}`" severity="success"
               data-testid="matrix-active-tag" />
          <Tag v-else value="нет активной" severity="secondary" data-testid="matrix-active-tag" />
          <Tag v-if="group.has_draft" value="есть черновик" severity="warn" data-testid="draft-badge" />
        </h2>
        <!-- та же цепочка «шаблон → загрузка → черновик», что в реестре; apply
             создаёт черновики пар — здесь и в реестре данные перечитываются -->
        <SchemaUpload @applied="load" />
      </div>
      <p class="muted small" style="margin:0 0 10px">
        Схема роли — конфигурация с версиями: черновик → активная → архивная.
        Загрузка файла создаёт черновик; активная версия меняется только явной активацией.
      </p>

      <!-- версии этой матрицы: активная — первой независимо от номера, остальные —
           по возрастанию номера (заказчик 16.12). Пункты и ответственные — действиями.
           Фильтры (Т2): Статус — выбором; Версия/Пунктов — числа, «Видна сотрудникам»
           и «Ответственные» — составные, «Создана» — запись без осмысленной плашки -->
      <AppTable attention-exempt="справочник: версии матрицы в карточке — активная и черновики, у строки нет «закрыто»"
                :value="filteredVersions" row-key="id" size="small" :rows="100" table-testid="matrix-versions"
                :row-class="versionRowClass">
        <template #filters>
          <Select v-model="fStatus" :options="versionStatusOptions" option-label="label" option-value="value"
                  placeholder="Статус" size="small" show-clear class="f-field"
                  data-testid="matrix-versions-status-filter" />
        </template>
        <Column header="Версия" style="width: 90px" sortable sort-field="version">
          <template #body="{ data: v }"><b>v{{ v.version }}</b></template>
        </Column>
        <Column header="Статус" style="width: 120px" sortable sort-field="status">
          <template #body="{ data: v }">
            <Tag :value="statusLabel(v.status)" :severity="statusSeverity(v.status)"
                 data-testid="schema-status" />
            <!-- реестр требует внимания (типу некому оценивать): сюда ведёт значок
                 админки и уведомление «требует замены» (change
                 competency-assessor-reconfirmation, design реш. 5) -->
            <Tag v-if="v.attention" value="реестр требует внимания" severity="danger" class="tag-nowrap"
                 data-testid="version-attention"
                 v-tooltip.top="{ value: 'По какому-то типу версии некому оценивать\n\nОтветственный деактивирован или без права разметки\n\nОткройте ответственных версии', class: 'tip-wide' }" />
          </template>
        </Column>
        <!-- видимость версии в интерфейсах сотрудников (change
             competency-wave-followups): активная видна всегда, архивная скрыта
             всегда, черновик сотрудникам не показывается — переключатель у «готова»
             и устаревшей; ознакомление до активации включает администратор,
             устаревшие он же скрывает -->
        <Column header="Видна сотрудникам" style="width: 160px">
          <template #body="{ data: v }">
            <ToggleSwitch v-if="['ready', 'deprecated'].includes(v.status)"
                          :key="`${v.id}:${askTick}`" :model-value="v.is_visible"
                          :disabled="visibilityBusy === v.id"
                          :aria-label="v.is_visible ? 'Скрыть версию у сотрудников' : 'Показать версию сотрудникам'"
                          v-tooltip.top="v.is_visible ? { value: 'Скрыть у сотрудников\n\nИсчезнет из селектора версий\nИстория разметок сохранится', class: 'tip-wide' }
                            : { value: 'Показать сотрудникам\n\nОзнакомление с пунктами и нормами в режиме чтения\nДо активации', class: 'tip-wide' }"
                          :data-testid="`version-visibility-${v.id}`"
                          @update:model-value="(visible: boolean) => confirmVisibility(v, visible)" />
            <span v-else class="muted small" :data-testid="`version-visibility-${v.id}`"
                  v-tooltip.top="v.status === 'active' ? 'Активная версия видна всегда'
                    : v.status === 'archived' ? { value: 'Архивная версия скрыта всегда\n\nВернуть можно повторной активацией', class: 'tip-wide' }
                    : { value: 'Черновик сотрудникам не показывается\n\nВключите видимость после «Готова к активации»', class: 'tip-wide' }">
              {{ v.status === 'active' ? 'всегда' : v.status === 'archived' ? 'нет — в архиве' : 'нет — черновик' }}</span>
          </template>
        </Column>
        <Column header="Пунктов" style="width: 90px" sortable sort-field="items_count">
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
        <Column header="Создана" style="width: 150px" sortable sort-field="created_at">
          <template #body="{ data: v }">
            <span class="small">{{ v.created_at ? new Date(v.created_at).toLocaleString('ru') : '—' }}</span>
            <!-- последняя активация версии — второй строкой (приёмка 16.12: день создания
                 не говорит, с чего версия действует); у никогда не активированной строки нет -->
            <div v-if="activatedAt(v)" class="muted small" data-testid="version-activated">
              активирована {{ activatedAt(v) }}
            </div>
          </template>
        </Column>
        <Column header="Действия" style="width: 250px" frozen align-frozen="right">
          <template #body="{ data: v }">
            <span class="acts">
              <!-- пункты версии — действием (строка кнопкой не является, 5.3) -->
              <Button icon="pi pi-list" text rounded size="small" aria-label="Пункты"
                      v-tooltip.top="'Пункты версии: категория, название, описания по грейдам'"
                      data-testid="version-items" @click="openPanel(v)" />
              <!-- история версии — окном переходов (D20); только с правом чтения
                   аудита, иначе окно обещает журнал, которого нет -->
              <Button v-if="auth.can('ROLE_R_AUDIT')" icon="pi pi-list" text rounded size="small"
                      aria-label="Переходы" v-tooltip.top="'Переходы версии'"
                      :data-testid="`version-transitions-${v.id}`"
                      @click="openTransitions({ entityType: 'schema_version', entityId: v.id })" />
              <!-- реестр открыт у версии любого статуса: у активной — заменить
                   «требует замены» и дозначать ответственных; архивная — на чтение -->
              <Button icon="pi pi-users" text rounded size="small"
                      aria-label="Ответственные"
                      v-tooltip.top="'Ответственные за оценку: назначение, перенос, готовность версии'"
                      data-testid="version-assessors" @click="openAssessors(v)" />
              <!-- активация — только из «готова» (новая версия проходит
                   «Готова к активации» в диалоге ответственных); устаревшую и
                   архивную возвращают повторной активацией. Чек-лист проверяется
                   при каждой активации: неготовая версия — действие недоступно
                   с причиной (regression: ready-версия застревала без кнопки) -->
              <Button v-if="v.status === 'ready'" icon="pi pi-check-circle" text rounded
                      size="small" severity="success" aria-label="Активировать"
                      :disabled="!v.ready" v-tooltip.top="{ value: activateHint(v), class: 'tip-wide' }"
                      data-testid="version-activate" @click="confirmActivate(v)" />
              <Button v-if="['deprecated', 'archived'].includes(v.status)" icon="pi pi-undo" text rounded
                      size="small" severity="secondary" aria-label="Вернуть активной"
                      :disabled="!v.ready" v-tooltip.top="{ value: activateHint(v, true), class: 'tip-wide' }"
                      data-testid="version-reactivate" @click="confirmActivate(v)" />
              <Button v-if="v.status === 'deprecated'" icon="pi pi-box" text rounded
                      size="small" severity="secondary" aria-label="В архив"
                      v-tooltip.top="'Перенести в архив (руками)'"
                      data-testid="version-archive" @click="confirmArchive(v)" />
              <Button v-if="v.status === 'draft'" icon="pi pi-trash" text rounded
                      size="small" severity="danger" aria-label="Удалить черновик"
                      v-tooltip.top="'Удалить черновик'"
                      data-testid="version-delete" @click="confirmDelete(v)" />
              <!-- «Скачать текущую схему»: активная версия в формате импорта; подсказка называет
                   действие теми же словами, что гайд и строка реестра (заказчик 23.12: «не увидел,
                   где есть кнопка») -->
              <Button v-if="v.status === 'active'" icon="pi pi-file-export" text rounded size="small"
                      aria-label="Скачать текущую схему"
                      v-tooltip.top="{ value: 'Скачать текущую схему — активную версию в формате импорта\n\nПравь и загружай обратно', class: 'tip-wide' }"
                      data-testid="version-export" @click="downloadActiveSchema(v)" />
            </span>
          </template>
        </Column>
      </AppTable>
    </template>

    <!-- пункты версии — панель по действию «Пункты»: категория, название, порядок и
         описания по грейдам (только чтение); у черновика — демо-предпросмотр заполнения -->
    <Drawer v-model:visible="panelVisible" position="right" modal
            :style="{ width: '620px', maxWidth: '94vw' }" data-testid="version-panel">
      <template v-if="panelVersion" #header>
        <div class="panel-title">
          <b>v{{ panelVersion.version }} · {{ group?.specialty }}</b>
          <Tag :value="group?.type_code" :severity="typeSeverity(group?.type_code || '')" />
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

    <!-- реестр ответственных версии: готовность одной строкой, кого затронет правка
         (открытые сессии), назначение — только из способных (design реш. D13) -->
    <Dialog v-model:visible="assessorsVisible" modal
            :header="`Ответственные · ${group?.specialty || ''} · v${assessorsVersion?.version ?? ''}`"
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
        <!-- кого затронет правка реестра: открытые сессии версии — счётчиком-ссылкой в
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
          <template v-if="!replaceMode">
            <MultiSelect ref="pickRef" v-model="assessorsPick" :options="candidateOptions" size="small"
                         option-label="label" option-value="value" filter
                         :placeholder="candidateOptions.length ? 'Добавить сотрудников' : 'Нет кандидатов'"
                         class="grow" data-testid="assessors-pick" />
            <Button label="Назначить" size="small" :loading="assessorsBusy"
                    :disabled="!assessorsPick.length" data-testid="assessors-assign"
                    @click="assignPicked" />
          </template>
          <!-- замена списка целиком (change competency-wave-followups): поле предзаполнено
               текущим составом типа, «Сохранить список» применяет разницу одним действием -->
          <template v-else>
            <MultiSelect v-model="replacePick" :options="replaceOptions" size="small"
                         option-label="label" option-value="value" filter
                         :placeholder="replaceOptions.length ? 'Состав списка' : 'Нет кандидатов'"
                         class="grow" data-testid="assessors-replace-pick" />
            <Button label="Сохранить список" size="small" :loading="assessorsBusy"
                    :disabled="!replaceDiff.added.length && !replaceDiff.removed.length"
                    v-tooltip.top="replaceDiff.added.length || replaceDiff.removed.length ? '' : 'Состав не меняется'"
                    data-testid="assessors-replace-save" @click="saveReplaceList" />
          </template>
        </div>
        <!-- фильтры выбора: роль, должность, отдел, команда и поиск по ФИО (в самом поле)
             сужают варианты на месте; в реестр фиксируются только отмеченные —
             выбранные фильтры нигде не сохраняются (change competency-wave-followups) -->
        <div v-if="!assessorsReadonly && candidates.length" class="assign-filters"
             data-testid="assessors-filters">
          <Select v-model="candidateFilter.role" :options="roleOptions" option-label="label" option-value="value"
                  size="small" show-clear placeholder="Роль" class="f"
                  data-testid="assessors-filter-role" />
          <Select v-model="candidateFilter.position" :options="filterOptions.position" size="small"
                  show-clear placeholder="Должность" class="f" data-testid="assessors-filter-position" />
          <Select v-model="candidateFilter.department" :options="filterOptions.department" size="small"
                  show-clear placeholder="Отдел" class="f" data-testid="assessors-filter-department" />
          <Select v-model="candidateFilter.team" :options="filterOptions.team" size="small"
                  show-clear placeholder="Команда" class="f" data-testid="assessors-filter-team" />
          <Button v-if="filtersActive" label="Сбросить фильтры" text size="small"
                  data-testid="assessors-filter-reset" @click="resetCandidateFilter" />
          <Button :label="replaceMode ? 'Добавлять по одному' : 'Заменить список'" text size="small"
                  icon="pi pi-pencil" data-testid="assessors-replace-mode" @click="toggleReplaceMode" />
        </div>
        <!-- кандидатов нет по одной из двух причин — называем настоящую: способные по типу
             есть, но все уже в реестре (так бывает, когда один из них потерял право роли),
             или права роли по типу нет ни у кого -->
        <p v-if="!assessorsReadonly && !candidates.length" class="muted small"
           data-testid="assessors-no-candidates">
          <template v-if="assessorRows.some((a) => !a.no_right && !a.needs_replacement)">
            Все сотрудники с правом роли по типу «{{ assessorsType }}» уже в реестре.
          </template>
          <template v-else>
            По типу «{{ assessorsType }}» нет сотрудников с правом роли — назначьте роль в «Пользователи и роли».
          </template>
        </p>
        <p v-else-if="!assessorsReadonly && !candidateOptions.length" class="muted small"
           data-testid="assessors-filter-empty">
          Под фильтр никто не подходит — сбросьте фильтры.
        </p>
        <!-- список назначенных — порядок назначения (приоритет, design реш. D8):
             первый способный станет действующим в новых сессиях, остальные — запасные.
             Фильтры (Т2): поиск по ФИО/email, Статус — выбором; № и «Оценщик»
             (составная с памяткой и ждущими сессиями) — без фильтра -->
        <AppTable attention-exempt="справочник: реестр ответственных матрицы — назначают и снимают, у строки нет «закрыто»"
                  :value="filteredAssessorRows" size="small" :row-class="assessorRowClass">
          <template #filters>
            <span class="f-search">
              <i class="pi pi-search" />
              <InputText v-model="fAssessor" placeholder="Поиск: ФИО, email" size="small" class="w100"
                         data-testid="assessors-rows-q" />
            </span>
            <Select v-model="fAssessorStatus" :options="ASSESSOR_STATUS_OPTIONS" option-label="label"
                    option-value="value" placeholder="Статус" size="small" show-clear class="f-field"
                    data-testid="assessors-rows-status-filter" />
          </template>
          <Column header="№" style="width: 2.5rem">
            <template #body="{ data: a }">
              <span class="ord">{{ orderOf(a) }}.</span>
            </template>
          </Column>
          <!-- заголовок — слотом (с памяткой): проп header не дублируем, иначе «Оценщик Оценщик» -->
          <Column>
            <template #header>
              <span class="col-head">Оценщик
                <!-- правило исключения из ролевого права (change
                     competency-assessor-exception): ждущие решения сессии — ниже -->
                <i class="pi pi-info-circle muted" data-testid="registry-permission-info"
                   v-tooltip.top="{ value: RULE, class: 'tip-wide' }" />
              </span>
            </template>
            <template #body="{ data: a }">
              {{ a.name }}
              <div v-if="actingId === a.employee_id" class="ord-role acting"
                   data-testid="assessor-acting">
                действующий в новых сессиях</div>
              <div v-else class="ord-role">запасной</div>
              <!-- открытые сессии, где он действует без права роли и без решения
                   (change competency-assessor-exception): ссылки на блок сессии
                   сотрудника — решение принимается там; дальше пяти — в «Сотрудники» -->
              <div v-if="a.awaiting_decision?.length" class="awaiting"
                   :data-testid="`assessor-awaiting-${a.employee_id}`">
                Сессий ждут решения: {{ a.awaiting_decision.length }}
                <div v-for="s in a.awaiting_decision.slice(0, 5)" :key="s.session_id">
                  <router-link :to="`/staff/${s.employee_id}/comp?decision=${assessorsType}`">
                    {{ s.employee_name }}</router-link>
                </div>
                <div v-if="a.awaiting_decision.length > 5">
                  <router-link :to="staffIdsLink(a.awaiting_decision.map((s: { employee_id: number }) => s.employee_id))">ещё {{ a.awaiting_decision.length - 5 }} в «Сотрудники»</router-link>
                </div>
              </div>
            </template>
          </Column>
          <Column field="email" header="Email" />
          <!-- статусы — одной строкой: блок «сессий ждут решения» у оценки расширил
               первую колонку, тег «нет права разметки» ломился на две -->
          <Column header="Статус">
            <template #body="{ data: a }">
              <Tag v-if="a.needs_replacement" value="требует замены" severity="danger" class="tag-nowrap"
                   v-tooltip.top="'Уволен/деактивирован — замените до активации'" />
              <!-- единое правило исполнителя: роль учётной записи не позволяет
                   оценивать этот тип — задания оценки ему не назначаются -->
              <Tag v-else-if="a.no_right" value="нет права разметки" severity="warn" class="tag-nowrap"
                   data-testid="assessor-no-right"
                   v-tooltip.top="{ value: 'Роль учётной записи не позволяет оценивать этот тип\n\nЗадания оценки ему не назначаются\nСессии по типу не запускаются', class: 'tip-wide' }" />
              <Tag v-else value="активен" severity="success" class="tag-nowrap" />
            </template>
          </Column>
          <!-- снятие — у каждого способного к нему строки; последствия показываются
               до нажатия (change competency-assessor-reconfirmation, design реш. 3):
               превью воздействия, а «некому» — модалка с предложением назначить замену -->
          <Column header="Действия">
            <template #body="{ data: a }">
              <Button v-if="!assessorsReadonly" icon="pi pi-ban" text rounded
                      size="small" severity="danger" aria-label="Убрать" v-tooltip.top="'Убрать из оценщиков'"
                      :disabled="assessorsBusy" @click="removeAssessorRow(a)" />
              <!-- есть нетронутые стороны на повторном подтверждении после его
                   исключения — подтверждения можно вернуть «как было»; только
                   способному: деактивированному и без права восстановление
                   недоступно (409) — неприменимое действие не показываем -->
              <Button v-if="!assessorsReadonly && a.restorable && !a.needs_replacement && !a.no_right"
                      icon="pi pi-undo" text rounded size="small" severity="help"
                      :disabled="assessorsBusy"
                      :aria-label="`Вернуть подтверждения: ${a.restorable}`"
                      :data-testid="`assessor-restore-${a.employee_id}`"
                      v-tooltip.top="{ value: `Вернуть подтверждения · ${a.restorable}\n\nЕго исключали из оценки\n\nСтороны, которые с тех пор никто не менял,\nснова будут подтверждены им (с прежней датой)`, class: 'tip-wide' }"
                      @click="restoreAssessorRow(a)" />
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
import SchemaUpload from './SchemaUpload.vue'
import RadarChart from './RadarChart.vue'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import Drawer from 'primevue/drawer'
import Message from 'primevue/message'
import MultiSelect from 'primevue/multiselect'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import ToggleSwitch from 'primevue/toggleswitch'
import { competenciesApi, trackAction, type AssessorImpactType, type RadarData,
         type RegistryEffects, type SchemaGroup, type SchemaVersion } from '../api/endpoints'
import { ASSESSOR_PERMISSION_RULE as RULE } from '../domain/assessorPermission'
import { roleLabel } from '../domain/roles'
import { useAppConfirm, type ConfirmOptions } from '../composables/useAppConfirm'
import { useEntityTransitions } from '../composables/useEntityTransitions'
import { usePageLabel } from '../composables/usePageLabel'
import { useAuth } from '../stores/auth'
import { sessionsWord, sidesWord } from '../domain/plural'
import { sessionDetails, staffIdsLink } from '../domain/confirmDetails'
import { schemaExportFilename } from '../domain/importBatch'
import { useToast } from 'primevue/usetoast'

const props = defineProps<{ matrixId: number }>()

const toast = useToast()
const confirmDialog = useAppConfirm()
const { open: openTransitions } = useEntityTransitions()
const route = useRoute()
const router = useRouter()
const auth = useAuth()
const pageLabel = usePageLabel()

const CHECK_LABELS: Record<string, string> = {
  items_imported: 'Пункты импортированы', norms_filled: 'Нормы заполнены',
  assessors_assigned: 'Ответственные назначены по типам',
  no_fired_assessors: 'Уволенных оценщиков нет',
}

/** день последней активации версии или пусто — версия не активировалась */
function activatedAt(v: SchemaVersion): string {
  return v.activated_at ? new Date(v.activated_at).toLocaleDateString('ru-RU') : ''
}

/** подсказка действия активации: причина недоступности — незакрытые пункты чек-листа */
function activateHint(v: SchemaVersion, reactivate = false): string {
  const what = reactivate ? 'Вернуть активной' : 'Активировать версию'
  if (v.ready === false) {
    return `${what} недоступно\n\nНе закрыто: ${(v.failed_checks || [])
      .map((k) => (CHECK_LABELS[k] || k).toLowerCase()).join(', ')}`
  }
  return `${what}\n\nПрежняя активная уйдёт в устаревшие`
}

function checkLabel(key: string): string {
  return CHECK_LABELS[key] || key
}

const failed = ref(false)
const group = ref<SchemaGroup | null>(null)

/** в паре активная версия — первой (номер роли не играет), остальные — по
 *  возрастанию номера (заказчик 16.12: «активная всегда сверху») */
const versions = computed(() =>
  [...group.value?.versions || []].sort((a, b) =>
    Number(b.status === 'active') - Number(a.status === 'active') || a.version - b.version))
const active = computed(() => versions.value.find((v) => v.status === 'active'))

// --- фильтр версий (Т2, клиентский): статус — выбором из имеющихся ---
const fStatus = ref<string | null>(null)
const versionStatusOptions = computed(() =>
  [...new Set(versions.value.map((v) => v.status))]
    .map((s) => ({ value: s, label: statusLabel(s) })))
const filteredVersions = computed(() =>
  fStatus.value ? versions.value.filter((v) => v.status === fStatus.value) : versions.value)

function typeSeverity(code: string): 'warn' | 'info' | 'secondary' {
  return code === 'hard' ? 'warn' : code === 'soft' ? 'info' : 'secondary'
}
function statusLabel(status: string): string {
  return ({ draft: 'черновик', ready: 'готова', active: 'активная',
            deprecated: 'устаревшая', archived: 'архивная' } as Record<string, string>)[status] || status
}
function statusSeverity(status: string): 'warn' | 'success' | 'secondary' | 'info' {
  return ({ draft: 'warn', ready: 'info', active: 'success',
            deprecated: 'secondary', archived: 'secondary' } as const)[status as 'draft'] || 'secondary'
}
/** первый способный по порядку назначения — действующий в новых сессиях */
const firstCapable = (v: SchemaVersion): number | undefined =>
  v.assessors?.find((a) => a.capable)?.employee_id

async function load() {
  try {
    const overview = await competenciesApi.schemas()
    group.value = overview.groups.find((g) => g.versions.some((v) => v.id === props.matrixId)) || null
    failed.value = !group.value
    // карточка зовёт себя для крошки («Perf Review › Матрицы компетенций › <роль> · <тип>»)
    if (group.value) pageLabel.set(`${group.value.specialty} · ${group.value.type_code}`)
    openLinkedRegistry()
  } catch {
    failed.value = true
  }
}
watch(() => props.matrixId, load, { immediate: true })

/** ссылка на реестр ответственных версии (?registry=<id версии>): сюда ведут
 *  причины запуска «нет ответственного»; ?attention=1 — значок админки и уведомление
 *  «требует замены»: открывается реестр первой версии, требующей внимания;
 *  ?type=<тип> — из перечня «Оценивающие»: реестр открывается на нужном типе.
 *  Параметры расходуются — адрес честный */
function openLinkedRegistry() {
  const id = Number(route.query.registry)
  const v = (id > 0 && versions.value.find((x) => x.id === id))
    || (route.query.attention === '1' && versions.value.find((x) => x.attention))
  if (!v) return
  openAssessors(v)
  // тип из ссылки: готовность оставит его, если он есть у версии, иначе — первый
  const type = String(route.query.type || '')
  if (type) assessorsType.value = type
  void router.replace({ query: { ...route.query, registry: undefined, attention: undefined, type: undefined } })
}
watch(() => [route.query.registry, route.query.attention, route.query.type],
  () => { if (group.value) openLinkedRegistry() })

// --- панель пунктов версии: открывается действием «Пункты»; содержимое грузится
//     запросом — на каждое открытие новое состояние, без данных прежней версии ---
const panelVisible = ref(false)
const panelVersion = ref<SchemaVersion | null>(null)
const panelLoading = ref(false)
type MatrixItemRow = Awaited<ReturnType<typeof competenciesApi.matrixItems>>[number]
const versionItems = ref<MatrixItemRow[]>([])
const demo = ref<RadarData | null>(null)
/** номер открытия: ответ прежнего открытия не должен попасть в новую панель */
let panelReq = 0

async function openPanel(v: SchemaVersion) {
  const req = ++panelReq
  panelVersion.value = v
  panelVisible.value = true
  versionItems.value = []
  demo.value = null
  panelLoading.value = true
  try {
    const items = await competenciesApi.matrixItems(v.id)
    if (req === panelReq) versionItems.value = items
  } catch { /* raise уже показал ошибку — вторым каналом не дублируем */ } finally {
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

/** «Скачать текущую схему» (приёмка 12.11): активная версия в формате импорта —
 *  правь и загружай обратно; повторный импорт без правок не поднимает версию.
 *  Имя файла — общая функция: одно имя у одного файла во всех входах (досборка №2). */
async function downloadActiveSchema(v: SchemaVersion) {
  try {
    const blob = await competenciesApi.schemaExport(v.id)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = schemaExportFilename(group.value?.type_code ?? '', group.value?.specialty ?? '', v.version)
    a.click()
    URL.revokeObjectURL(url)
    trackAction('admin.competency-schemas', { action: 'export-schema', matrix_id: v.id })
  } catch { /* raise уже показал ошибку — вторым каналом не дублируем */ }
}

// --- активация, архив и удаление черновика (модалки подтверждений) ---

async function confirmActivate(v: SchemaVersion) {
  // незавершённые задания скоупа — до подтверждения (число — из чек-листа
  // готовности; ошибку уже показал endpoints): открытая сессия остаётся на
  // снапшоте прежней версии, по новой идут новые запуски
  let unfinished: number
  try {
    unfinished = (await competenciesApi.schemaReadiness(v.id)).unfinished_assignments
  } catch { return }
  const ok = await confirmDialog.ask({
    header: `Активировать схему «${group.value?.specialty}» (${group.value?.type_code})?`,
    message:
      'Заполнение перейдёт на эту версию; прежняя активная уйдёт в устаревшие, история сохранится.\n\n'
      + `Активировать версию: v${v.version}\n`
      + `Сейчас активна: ${active.value ? `v${active.value.version}` : 'нет'}\n`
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
  } catch { /* raise уже показал ошибку — вторым каналом не дублируем */ }
}

async function confirmArchive(v: SchemaVersion) {
  // подсказка о разметке (change competency-wave-followups): по активной версии
  // пары уже есть разметка — архивация безопасна для истории; ещё нет — предупреждение
  const act = active.value
  const hint = !act || act.id === v.id ? ''
    : act.marks_count > 0
      ? `По активной версии v${act.version} уже есть разметка (${act.marks_count}) — история сохранена, архивация безопасна.`
      : `Разметки по активной версии v${act.version} ещё нет — сотрудники по ней пока не оценивались.`
  const ok = await confirmDialog.ask({
    header: `Перенести v${v.version} в архив?`,
    message: `Версия: v${v.version} (устаревшая)\nАрхивная версия неизменяема и скрыта у сотрудников; вернуть можно повторной активацией.`
      + (hint ? `\n\n${hint}` : ''),
    okLabel: 'В архив',
  })
  if (ok === null) return
  try {
    await competenciesApi.archiveSchema(v.id)
    toast.add({ severity: 'success', summary: `Версия v${v.version} в архиве`, life: 4000 })
    await load()
  } catch { /* raise уже показал ошибку */ }
}

// --- видимость версии в интерфейсах сотрудников (change competency-wave-followups) ---

const visibilityBusy = ref(0)
/** метка пересборки переключателей: PrimeVue ToggleSwitch меняет собственное состояние
 *  до подтверждения — после клика компонент собирается заново с флагом версии */
const askTick = ref(0)

/** показать (ознакомление до активации) или скрыть (устаревшую) — модалкой с объектом
 *  действия; активная видна всегда, архивная скрыта всегда — им переключателя нет */
async function confirmVisibility(v: SchemaVersion, visible: boolean) {
  askTick.value++
  const ok = await confirmDialog.ask({
    header: visible ? `Показать версию v${v.version} сотрудникам?` : `Скрыть версию v${v.version} у сотрудников?`,
    message: visible
      ? `Версия: v${v.version} (${statusLabel(v.status)}), ${group.value?.specialty} (${group.value?.type_code})\n\n`
        + 'Версия появится в селекторе версий сотрудников — можно ознакомиться с пунктами и нормами в режиме чтения; '
        + 'заполнение по ней откроется только после активации.'
      : `Версия: v${v.version} (${statusLabel(v.status)}), ${group.value?.specialty} (${group.value?.type_code})\n\n`
        + 'Версия исчезнет из селектора версий сотрудников; история разметок по ней сохраняется и доступна администратору.',
    okLabel: visible ? 'Показать сотрудникам' : 'Скрыть у сотрудников',
  })
  // ОК без инпута возвращает пустую строку, отмена — null (контракт useAppConfirm)
  if (ok === null) return
  visibilityBusy.value = v.id
  try {
    await competenciesApi.setSchemaVisibility(v.id, visible)
    toast.add({ severity: 'success', life: 4000,
      summary: visible ? `Версия v${v.version} видна сотрудникам` : `Версия v${v.version} скрыта у сотрудников` })
    await load()
  } catch { /* raise уже показал ошибку */ } finally { visibilityBusy.value = 0 }
}

async function confirmDelete(v: SchemaVersion) {
  const ok = await confirmDialog.ask({
    header: `Удалить черновик схемы «${group.value?.specialty}» (${group.value?.type_code})?`,
    message: `Роль: ${group.value?.specialty} (${group.value?.type_code})\nУдалить черновик: v${v.version} (${v.items_count} пунктов)\n\n`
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
  } catch { /* raise уже показал ошибку — вторым каналом не дублируем */ }
}

// --- реестр ответственных за оценку (change 4) ---

type Readiness = Awaited<ReturnType<typeof competenciesApi.schemaReadiness>>

const assessorsVisible = ref(false)
const assessorsVersion = ref<SchemaVersion | null>(null)
const readiness = ref<Readiness | null>(null)
const readinessLoading = ref(false)
const readinessError = ref(false)
const assessorsBusy = ref(false)
const assessorsType = ref('')
const assessorsPick = ref<number[]>([])
/** архивная версия — реестр только на чтение (бэк даёт 409 на изменения) */
const assessorsReadonly = computed(() => assessorsVersion.value?.status === 'archived')

function openAssessors(v: SchemaVersion) {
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
// --- выбор сотрудников: фильтры по кадрам и замена списка (change
//     competency-wave-followups). Фильтры — только выбор: сужают варианты на месте,
//     в реестр фиксируются персонально отмеченные, правило нигде не сохраняется ---

/** кого можно назначить по выбранному типу: способные, не входящие в реестр —
 *  список выбора не предлагает того, кого нельзя записать (capability-before-list);
 *  кадровые поля строки — варианты фильтров */
type Candidate = Readiness['candidates'][string][number]
const candidates = computed<Candidate[]>(() =>
  readiness.value?.candidates?.[assessorsType.value] || [])
const emptyFilter = () => ({ role: null as string | null, position: null as string | null,
  department: null as string | null, team: null as string | null })
const candidateFilter = ref(emptyFilter())
const filtersActive = computed(() => Object.values(candidateFilter.value).some(Boolean))
function uniq(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'))
}
/** варианты фильтров — из кандидатов типа: предложено только то, что есть в списке */
const filterOptions = computed(() => ({
  position: uniq(candidates.value.map((c) => c.position)),
  department: uniq(candidates.value.map((c) => c.department)),
  team: uniq(candidates.value.map((c) => c.team)),
}))
const roleOptions = computed(() =>
  uniq(candidates.value.map((c) => c.role))
    .map((code) => ({ label: roleLabel(code), value: code }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ru')))
function resetCandidateFilter() { candidateFilter.value = emptyFilter() }
const filteredCandidates = computed(() => candidates.value.filter((c) => {
  const f = candidateFilter.value
  return (!f.role || c.role === f.role)
    && (!f.position || c.position === f.position)
    && (!f.department || c.department === f.department)
    && (!f.team || c.team === f.team)
}))
const candidateOptions = computed(() =>
  filteredCandidates.value.map((c) => ({ label: c.full_name, value: c.employee_id })))

/** режим строки назначения: добавлять по одному (обычный) или заменять список типа
 *  целиком — поле предзаполнено текущим составом, «Сохранить список» применяет
 *  разницу одним действием */
const replaceMode = ref(false)
const replacePick = ref<number[]>([])
/** варианты поля замены: текущий состав типа (в порядке назначения) + кандидаты */
const replaceOptions = computed(() => {
  const options = new Map<number, string>(assessorRows.value.map((a) => [a.employee_id, a.name]))
  for (const c of filteredCandidates.value) if (!options.has(c.employee_id)) options.set(c.employee_id, c.full_name)
  return [...options].map(([value, label]) => ({ label, value }))
})
const replaceName = (id: number) =>
  replaceOptions.value.find((o) => o.value === id)?.label || `Сотрудник #${id}`
/** разница введённого списка с текущим составом — то, что применит сохранение */
const replaceDiff = computed(() => {
  const current = new Set(assessorRows.value.map((a) => a.employee_id))
  const next = new Set(replacePick.value)
  return { added: [...next].filter((id) => !current.has(id)),
    removed: [...current].filter((id) => !next.has(id)) }
})
function syncReplacePick() {
  if (replaceMode.value) replacePick.value = assessorRows.value.map((a) => a.employee_id)
}
function toggleReplaceMode() {
  replaceMode.value = !replaceMode.value
  syncReplacePick()
}

/** строки списка типа — в порядке назначения (сортировка реестра — бэк, D8) */
const assessorRows = computed(() => readiness.value?.assessors[assessorsType.value] || [])
// --- фильтры реестра (Т2, клиентские): поиск по ФИО/email, статус строки — выбором;
//     значения статуса — те же, что в колонке ---
const fAssessor = ref('')
const fAssessorStatus = ref<string | null>(null)
const ASSESSOR_STATUS_OPTIONS = [
  { value: 'active', label: 'активен' },
  { value: 'needs_replacement', label: 'требует замены' },
  { value: 'no_right', label: 'нет права разметки' },
]
const assessorStatus = (a: AssessorRow): string =>
  a.needs_replacement ? 'needs_replacement' : a.no_right ? 'no_right' : 'active'
const filteredAssessorRows = computed(() => {
  const s = fAssessor.value.trim().toLowerCase()
  return assessorRows.value.filter((a) =>
    (!fAssessorStatus.value || assessorStatus(a) === fAssessorStatus.value)
    && (!s || a.name.toLowerCase().includes(s) || (a.email || '').toLowerCase().includes(s)))
})
function orderOf(a: { employee_id: number }): number {
  return assessorRows.value.findIndex((x) => x.employee_id === a.employee_id) + 1
}
/** строка назначения — «Назначить замену» из модалки «некому» открывает выбор */
const pickRef = ref<{ show?: () => void } | null>(null)
function focusPick() {
  pickRef.value?.show?.()
}

/** версия и строки её реестра, требующие внимания, подсвечены (значок админки и
 *  ссылка «требует замены» ведут сюда): строки — причина внимания, требует замены
 *  или без права разметки */
const versionRowClass = (v: SchemaVersion) => (v.attention ? 'row-attention' : null)
function assessorRowClass(a: { employee_id: number }): string | null {
  const att = readiness.value?.attention
  return att?.needs_replacement.includes(a.employee_id) || att?.no_right.includes(a.employee_id)
    ? 'row-attention' : null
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
    syncReplacePick()  // состав в поле замены — всегда текущий реестр
    // тип оценщика — из загруженного чек-листа: другой версии там нет (пустой
    // селектор и «Нет данных» при первом открытии после иной версии)
    if (data.types.length && !data.types.includes(assessorsType.value)) {
      assessorsType.value = data.types[0]!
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
// следствие относится к типу, который правили: при смене типа строка сбрасывается;
// фильтры выбора — тоже (варианты другого типа иные), поле замены — новый состав
watch(assessorsType, () => { registryNotice.value = null; resetCandidateFilter(); syncReplacePick() })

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
  // повторное подтверждение — следствие и при смене действующего (снимают обычно
  // его): фраза шла только веткой «не менялись», поймано e2e
  const reconfirmed = r.reconfirmed_sides?.length
    ? ` Подтверждённые им стороны ушли на повторное подтверждение: ${r.reconfirmed_sides.length}.` : ''
  if (r.acting_changed.length) {
    return 'Действующий сменился: ' + r.acting_changed.map((c) =>
      `сессия #${c.session_id} (${c.employee_name}), ${c.type_code}: `
      + `${c.former_employee_name ?? '—'} → ${c.acting_employee_name}`).join('; ')
      + '. Задания пересозданы, уведомления отправлены.' + reconfirmed
  }
  return (r.spares_added
    ? 'Действующие не менялись: новые ответственные вошли запасными '
      + `(открытых сессий: ${r.spares_added}).`
    : 'Действующие на открытых сессиях не менялись.') + reconfirmed
}

type AssessorRow = { employee_id: number; name: string; needs_replacement?: boolean
  no_right?: boolean; restorable?: number }

type Returning = { id: number; name: string; t: AssessorImpactType }

/** превью по каждому добавляемому: у исключённого ранее исполнителя могут быть
 *  нетронутые стороны на повторном подтверждении — вернуть их «как было» или
 *  оставить преемнику решает администратор до запроса (design реш. 3).
 *  null — превью недоступно (ошибку уже показал endpoints) */
async function previewReturning(v: SchemaVersion, type: string, ids: number[],
                                nameOf: (id: number) => string): Promise<Returning[] | null> {
  assessorsBusy.value = true
  try {
    return (await Promise.all(ids.map(async (id) => ({
      id, name: nameOf(id),
      t: (await competenciesApi.assessorImpact(v.id, id, type)).types[type] }))))
      .filter((x): x is Returning => Boolean(x.t?.restorable.length))
  } catch { return null } finally { assessorsBusy.value = false }
}

/** вопрос о возврате подтверждений — общая часть модалки назначения и замены списка */
function returningQuestion(type: string, returning: Returning[]):
  Pick<ConfirmOptions, 'details' | 'choices'> & { note: string } {
  const back = returning.flatMap((x) => x.t.restorable)
  const lost = returning.flatMap((x) => x.t.not_restorable)
  return {
    note: `${returning.length === 1 ? 'Его исключали' : 'Их исключали'} из оценки: ${back.length} `
      + `${sidesWord(back.length)} открытых сессий ждут повторного подтверждения, и с тех пор никто их не менял. `
      + 'Вернуть «как было» — стороны снова подтверждены прежним исполнителем с прежней датой, '
      + 'задания преемника по ним закроются; или оставить преемнику.'
      + (lost.length ? `\nНе вернутся: ${lost.length} ${sidesWord(lost.length)} — изменены или подтверждены преемником.` : ''),
    details: [
      sessionDetails(`Можно вернуть (${back.length}):`, back, () => type),
      ...(lost.length ? [sessionDetails(`Не вернутся (${lost.length}):`, lost, (r) => r.reason)] : []),
    ],
    choices: [{ label: `Вернуть как было (${back.length})`, value: 'return' },
      { label: 'Оставить преемнику', value: 'keep' }],
  }
}

/** подтверждения возвращаются, только если администратор выбрал «как было» */
async function restoreReturning(v: SchemaVersion, type: string, returning: Returning[],
                                choice: string | null): Promise<number> {
  if (choice !== 'return') return 0
  return (await Promise.all(returning.map((x) => competenciesApi.restoreConfirmations(v.id, type, x.id))))
    .reduce((n, res) => n + res.restored.length, 0)
}

async function assignPicked() {
  const v = assessorsVersion.value
  const type = assessorsType.value
  if (!v || !assessorsPick.value.length) return
  const picked = [...assessorsPick.value]
  const returning = await previewReturning(v, type, picked,
    (id) => candidateOptions.value.find((c) => c.value === id)?.label || `Сотрудник #${id}`)
  if (returning === null) return
  let choice: string | null = null
  if (returning.length) {
    const q = returningQuestion(type, returning)
    choice = await confirmDialog.ask({
      header: 'Вернуть прежние подтверждения?',
      message: `Кого: ${returning.map((x) => x.name).join(', ')}\nТип: ${type}, версия v${v.version}\n\n` + q.note,
      details: q.details, choices: q.choices, okLabel: 'Назначить',
    })
    if (choice === null) return
  }
  assessorsBusy.value = true
  try {
    const r = await competenciesApi.assignAssessors(v.id, type, picked)
    assessorsPick.value = []
    const returned = await restoreReturning(v, type, returning, choice)
    // окно остаётся открытым: результат виден сразу, без повторного открытия
    // (заказчик 11.12); список и чек-лист перечитаны на месте
    await refreshAssessors()
    await load()
    showEffects(r)
    if (returned) {
      registryNotice.value = { severity: 'success',
        text: `Возвращено подтверждений: ${returned} — стороны снова подтверждены прежним исполнителем.` }
    }
  } catch { /* raise уже показал */ } finally { assessorsBusy.value = false }
}

/** «Сохранить список»: состав типа становится равен введённому — добавление новых и
 *  удаление отсутствующих одним действием, открытые сессии пересчитываются один раз
 *  (change competency-wave-followups). Модалка называет объект действия и разницу */
async function saveReplaceList() {
  const v = assessorsVersion.value
  const type = assessorsType.value
  if (!v) return
  const { added, removed } = replaceDiff.value
  if (!added.length && !removed.length) return
  const returning = await previewReturning(v, type, added, replaceName)
  if (returning === null) return
  const object = `Версия: v${v.version} (${statusLabel(v.status)}), ${group.value?.specialty} (${group.value?.type_code})\nТип: ${type}\n\n`
  const changes = (added.length ? `Добавляются: ${added.map(replaceName).join(', ')}\n` : 'Новые не добавляются\n')
    + (removed.length ? `Убираются: ${removed.map(replaceName).join(', ')}\n` : 'Никто не убирается\n')
  const effect = 'Открытые задания убранных будут отменены; действующий на открытых сессиях пересчитается по общему правилу — новые получат задания и уведомления.'
  const q = returning.length ? returningQuestion(type, returning) : null
  const choice = await confirmDialog.ask({
    header: 'Заменить список ответственных?',
    message: object + changes + effect + (q ? `\n\n${q.note}` : ''),
    details: q?.details, choices: q?.choices, okLabel: 'Сохранить список',
  })
  // ОК без выбора возвращает пустую строку, отмена — null (контракт useAppConfirm)
  if (choice === null) return
  assessorsBusy.value = true
  try {
    const r = await competenciesApi.replaceAssessors(v.id, type, [...replacePick.value])
    const returned = await restoreReturning(v, type, returning, choice)
    await refreshAssessors()
    await load()
    registryNotice.value = {
      severity: r.acting_changed.length ? 'warn' : 'success',
      text: `Список заменён: добавлено ${r.added.length}, убрано ${r.removed.length}. ` + effectsText(r)
        + (returned ? ` Возвращено подтверждений: ${returned}.` : ''),
    }
  } catch { /* raise уже показал: состав не изменился, поле остаётся как было */ }
  finally { assessorsBusy.value = false }
}

/** превью воздействия по строке реестра — до подтверждения (design реш. 3) */
async function impactOf(a: Pick<AssessorRow, 'employee_id'>): Promise<AssessorImpactType | undefined> {
  const v = assessorsVersion.value
  if (!v) return undefined
  assessorsBusy.value = true
  try {
    return (await competenciesApi.assessorImpact(v.id, a.employee_id, assessorsType.value))
      .types[assessorsType.value]
  } catch { return undefined }  // raise уже показал ошибку
  finally { assessorsBusy.value = false }
}

async function removeAssessorRow(a: AssessorRow) {
  const v = assessorsVersion.value
  if (!v) return
  const type = assessorsType.value
  const t = await impactOf(a)
  if (!t) return
  const who = `Кого: ${a.name}\nТип: ${type}, версия v${v.version}\n\n`
  if (t.no_one_left) {
    // принять оценку некому: снять нельзя, пока не назначат замену. Имена ждущих
    // сессий — без переходов: с карточки ответственных не уводим (заказчик 16.12),
    // следующий шаг — здесь же
    const stuck = t.stuck_sessions.length
    const ok = await confirmDialog.ask({
      header: 'Перекинуться некому',
      message: who + `По типу «${type}» он — единственный способный ответственный, а его оценку ждут `
        + `${stuck} ${sessionsWord(stuck)}. Снять можно после назначения замены.`,
      details: [sessionDetails(`Ждут оценку (${stuck}):`, t.stuck_sessions, () => type, false)],
      okLabel: 'Назначить замену',
    })
    if (ok === null) return
    focusPick()
    return
  }
  // что уйдёт на повторное подтверждение, какие задания закроются, кто останется
  // оценивать — ссылками; подтверждение выполняет ровно это
  const sides = t.confirmed_sides.length
  const tasks = t.open_assignments.length
  const ok = await confirmDialog.ask({
    header: 'Убрать из оценщиков',
    message: who
      + (sides
        ? `Уйдут на повторное подтверждение: ${sides} ${sidesWord(sides)} — оценки сохранены, `
          + 'подтвердит следующий способный.\n'
        : 'Подтверждённых им сторон в открытых сессиях нет.\n')
      + (tasks ? `Закроются задания оценки: ${tasks}.\n` : 'Открытых заданий оценки у него нет.\n')
      + (t.capable_left.length
        ? `Останутся оценивать: ${t.capable_left.map((p) => p.full_name).join(', ')}.`
        : 'Другого способного по типу нет — на ждущих сессиях сторона останется без исполнителя.'),
    details: [
      ...(sides ? [sessionDetails(`Стороны на повторном подтверждении (${sides}):`, t.confirmed_sides,
        (r) => r.type_code)] : []),
      ...(tasks ? [sessionDetails(`Закроются задания (${tasks}):`, t.open_assignments, () => type)] : []),
    ],
    okLabel: 'Убрать', danger: true,
  })
  if (ok === null) return
  assessorsBusy.value = true
  try {
    const r = await competenciesApi.removeAssessor(v.id, type, a.employee_id)
    await refreshAssessors()
    await load()
    showEffects(r)
  } catch { /* raise уже показал */ } finally { assessorsBusy.value = false }
}

/** «Вернуть подтверждения · N» (строка реестра): возврат доступен позже назначения —
 *  после реактивации импортом или решения «потом»; возвращаются только нетронутые
 *  стороны, изменённые и подтверждённые преемником остаются за ним */
async function restoreAssessorRow(a: AssessorRow) {
  const v = assessorsVersion.value
  if (!v) return
  const type = assessorsType.value
  const t = await impactOf(a)
  if (!t?.restorable.length) return
  const back = t.restorable.length
  const lost = t.not_restorable.length
  const ok = await confirmDialog.ask({
    header: 'Вернуть подтверждения',
    message: `Кого: ${a.name}\nТип: ${type}, версия v${v.version}\n\n`
      + `Вернутся как было: ${back} ${sidesWord(back)} — снова подтверждены им с прежней датой; `
      + 'задания преемника по ним закроются, сессия со всеми подтверждёнными сторонами уйдёт на утверждение.'
      + (lost ? `\nНе вернутся: ${lost} ${sidesWord(lost)} — изменены или подтверждены преемником.` : ''),
    details: [
      sessionDetails(`Вернутся как было (${back}):`, t.restorable, () => type),
      ...(lost ? [sessionDetails(`Не вернутся (${lost}):`, t.not_restorable, (r) => r.reason)] : []),
    ],
    okLabel: 'Вернуть',
  })
  if (ok === null) return
  assessorsBusy.value = true
  try {
    const r = await competenciesApi.restoreConfirmations(v.id, type, a.employee_id)
    await refreshAssessors()
    await load()
    // поле ответа — not_restored (не not_restorable, как в превью): чтение не того
    // поля роняло строку результата молча — поймано e2e, мок vitest был «подогнан»
    registryNotice.value = { severity: 'success',
      text: `Возвращено подтверждений: ${r.restored.length}`
        + (r.not_restored.length ? ` · осталось за преемником: ${r.not_restored.length}` : '') }
  } catch { /* raise уже показал */ } finally { assessorsBusy.value = false }
}

async function copyFromPrevious() {
  const v = assessorsVersion.value
  if (!v) return
  // «предыдущая» — соседняя по номеру ниже (в карточке одной пары это однозначно)
  const prev = [...group.value?.versions || []]
    .filter((x) => x.id !== v.id)
    .sort((a, b) => b.version - a.version)[0] || null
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
</script>

<style scoped>
.matrix-card { display: flex; flex-direction: column; }
.card-toolbar { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
.acts { display: flex; gap: 8px; }
.resp-list { display: flex; flex-direction: column; gap: 2px; }
.resp { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.resp-role { font-size: 0.78rem; color: var(--t-text-subtle); }
.resp-role.acting { color: var(--t-text); font-weight: 600; }
.resp-role.bad { color: var(--t-warn); }
.panel-title { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.items-list { border: 1px solid var(--t-border); border-radius: 8px; padding: 4px 12px; }
/* пункт — раскрытие описаний по грейдам (только чтение) */
.item-row summary { display: flex; gap: 12px; align-items: baseline; padding: 6px 0; cursor: pointer; list-style: none; }
.item-row summary::-webkit-details-marker { display: none; }
.item-row summary::after { content: '▾'; color: var(--t-text-faint); margin-left: auto; }
.item-row[open] summary::after { content: '▴'; }
.item-name { max-width: 360px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ord { color: var(--t-text-subtle); }
.levels { margin: 0 0 8px 22px; display: grid; grid-template-columns: max-content 1fr; gap: 2px 10px;
  font-size: 0.85rem; }
.levels dt { font-weight: 600; }
.levels dd { margin: 0; color: var(--t-text-3); }
.demo-grid { display: grid; grid-template-columns: 1fr; gap: 14px; margin-top: 8px; }
.demo-table { border: 1px solid var(--t-border); border-radius: 8px; padding: 8px 12px; align-self: start; }
.demo-row { display: flex; justify-content: space-between; gap: 12px; padding: 3px 0; }
.assessors-body { display: flex; flex-direction: column; gap: 12px; }
.failed-list { margin: 4px 0 0 18px; padding: 0; }
.open-sessions { display: flex; flex-direction: column; gap: 4px; }
.assign-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.assign-row .grow { flex: 1; min-width: 180px; }
.assign-filters { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.assign-filters .f { width: 170px; }
.ord-role { font-size: 0.78rem; color: var(--t-text-subtle); }
.ord-role.acting { color: var(--t-text); font-weight: 600; }
.col-head { display: inline-flex; align-items: center; gap: 6px; }
.tag-nowrap { white-space: nowrap; }
.awaiting { margin-top: 4px; font-size: 0.8rem; color: var(--t-warn);
  display: flex; flex-direction: column; gap: 2px; }
.awaiting a { color: var(--t-primary); text-decoration: none; }
.awaiting a:hover { text-decoration: underline; }
.dialog-actions { display: flex; gap: 10px; justify-content: flex-end; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.78rem; }
</style>
