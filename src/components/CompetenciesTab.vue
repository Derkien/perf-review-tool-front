<template>
  <div>
    <div class="comp-head">
      <div class="kind-row">
        <!-- селектор версий постоянен: одна версия — неактивен, компоновка
             вкладки не «пляшет» при смене этапа (v3); ширина фиксирована —
             «Текущая (v2)» и «Текущая» не раздвигают строку при смене типа -->
        <Select v-model="selectedMatrixId" :options="versionSelectOptions"
                option-label="label" option-value="value" size="small" class="version-select"
                :disabled="versionSelectOptions.length < 2"
                data-testid="version-select" @update:model-value="onVersionChange" />
        <!-- табы типов: ровно один активен — повторный клик не сбрасывает выбор (v4) -->
        <SelectButton v-model="kind" :options="types" option-label="title" option-value="code"
                      :allow-empty="false" data-testid="type-tabs" />
        <Tag v-if="currentVersionBadge" :value="currentVersionBadge" severity="secondary"
             data-testid="schema-version-badge" />
      </div>
    </div>

    <!-- ЕДИНЫЙ БЛОК СЕССИИ (v4): статус, полнота по этапам, управление, разметка
         и уведомления о роли — всё здесь, над графиком; без сессии — запуск.
         Две колонки (приёмка 09.12): слева строки блока, справа — узкая колонка
         действий: кнопки столбиком, разрушительная — последней, за отделителем -->
    <section class="session-card" data-testid="session-card">
      <template v-if="activeSession">
        <div class="sc-body">
          <div class="sc-row sc-head">
            <b>Сессия #{{ activeSession.id }}</b> · цель «{{ goalLabel(activeSession.goal) }}» ·
            дедлайн {{ activeSession.deadline }}
            <!-- каким запуском создана: администратору — в карточку запуска
                 (состав, прогресс, действия); у каждой сессии запуск есть -->
            <router-link v-if="isAdmin && activeSession.launch_id"
                         :to="`/admin/reassessment/${activeSession.launch_id}`" class="ulink"
                         :data-testid="`session-launch-${activeSession.id}`"
                         v-tooltip.top="'Сессия создана запуском — открыть карточку запуска: состав, прогресс, действия'">
              · запуск #{{ activeSession.launch_id }}</router-link>
            <!-- история сессии — страница-агрегат всех действий (приказ 22.12,
                 order:21, Н12): типы, актёры, переходы к сущности; без права страницы
                 ссылки нет (Ф2) -->
            <router-link v-if="auth.can('ROLE_U_COMPETENCY_MATRIX')"
                         :to="`/sessions/${activeSession.id}`" class="ulink small"
                         data-testid="session-transitions-link">· История →</router-link>
            <!-- продлевали — пометка с историей в подсказке (change deadline-extension) -->
            <span v-if="activeSession.deadline_history?.length" class="muted small"
                  :data-testid="`session-extended-${activeSession.id}`"
                  v-tooltip.top="{ value: extensionTip(), class: 'tip-wide' }">· продлён:
              {{ activeSession.deadline_history.length }} {{ timesWord(activeSession.deadline_history.length) }}</span>
            <Tag :value="sessionStatusLabel(activeSession.status)"
                 :severity="activeSession.status === 'pending_approval' ? 'warn'
                          : activeSession.status === 'approved' ? 'success' : 'info'"
                 data-testid="session-status-tag" />
            <!-- действующий не может оценивать тип (change assessment-session-responsibles):
                 замена — на сессии, админом; в теге только типы, без имён. Сторона без
                 права роли ждёт решения (change competency-assessor-exception) -->
            <Tag v-if="activeSession.needs_replacement_types?.length" severity="warn"
                 :value="`под угрозой срыва: ${awaitingOnly ? 'нужно решение' : 'замените ответственного'} — ${atRiskTitles}`"
                 data-testid="session-at-risk"
                 v-tooltip.top="'Действующий ответственный не может оценивать тип — администратору: оставьте его на этой сессии или назначьте другого действующим'" />
            <!-- головная «Заменить…» — только когда решение ещё не ждёт ни одна сторона
                 (change competency-assessor-exception): иначе выбор в блоке решения,
                 чтобы две «Заменить…» не показывались вместе -->
            <Button v-if="isAdmin && activeSession.status === 'open'
                          && activeSession.needs_replacement_types?.length
                          && !decisionSides.length"
                    label="Заменить…" severity="warn" size="small" outlined
                    data-testid="replace-responsible-btn" @click="openResponsibles" />
            <!-- утверждающий определён всегда (None — утверждает администратор):
                 сессия «на утверждении» не висит без адресата -->
            <span class="muted small" data-testid="session-approver"
                  v-tooltip.top="'Кто утверждает сессию, когда все стороны подтверждены: вышестоящий руководитель по цепочке либо администратор'">
              Утверждающий: <b>{{ approverName }}</b>
            </span>
            <!-- назад в хаб «Оценки»: участнику сессии, у которого есть или было в ней
                 задание (change assessments-hub-single-table) -->
            <router-link v-if="activeSession.my_task" :to="`/assessments?employee=${route.params.id}`"
                         class="ulink small" data-testid="session-my-tasks">← К моим заданиям</router-link>
          </div>

          <!-- сессия «на утверждении» с системными оценками или принудительной
               стороной: утверждающий видит неполноценность до утверждения -->
          <div v-if="reviewWarning" class="sc-row sc-note" data-testid="session-review-warning">
            <i class="pi pi-exclamation-triangle" />
            Оценки выставлены не оценивающими: по норме грейда — {{ activeSession.defaults
            }}<template v-if="activeSession.forced"> · сторона закрыта принудительно</template>.
            После утверждения сессия попадёт в «Требует разбора».
          </div>

          <!-- самооценка: счётчик «N из M» по типу — клик открывает окно полноты;
               подсказка у галочки — что она значит для завершения стороны -->
          <div class="sc-row" data-testid="self-stages">
            <span class="sc-label">Самооценка:</span>
            <button v-for="st in selfStages" :key="st.type_code" type="button"
                    class="sc-stage sc-click" :data-testid="`self-stage-${st.type_code}`"
                    v-tooltip.top="stageTip(st, 'self')"
                    @click="openCompleteness('self', st)">
              <i class="pi" :class="st.covered >= st.total ? 'pi-check-circle sc-ok' : 'pi-circle muted'" />
              {{ st.type_code }} <b>{{ st.covered }} из {{ st.total }}</b>
            </button>
            <!-- статус подтверждения — отдельно от признака заполненности; закрытая
                 принудительно сторона помечается так, а не «подтверждена» -->
            <Tag v-if="selfSide?.status === 'submitted'"
                 :value="selfSide.forced ? 'Закрыта принудительно' : 'Подтверждена'"
                 :severity="selfSide.forced ? 'warn' : 'success'"
                 :data-testid="selfSide.forced ? 'self-forced' : 'self-confirmed'" />
            <span v-else-if="selfSide?.return_comment" class="sc-missing" data-testid="self-returned"
                  v-tooltip.top="`Возврат: ${selfSide.return_comment}`">возвращена</span>
          </div>

          <!-- менеджеры: по типу — заполненность, статус «Подтверждена» и (только
               администратору) назначенные исполнители этапа -->
          <div class="sc-row" data-testid="manager-stages">
            <span class="sc-label">Менеджер:</span>
            <span v-for="sd in managerSides" :key="sd.type_code || '—'" class="sc-group"
                  :data-testid="`manager-group-${sd.type_code}`">
              <button type="button" class="sc-stage sc-click"
                      :data-testid="`manager-stage-${sd.type_code}`"
                      v-tooltip.top="managerTip(sd)"
                      @click="openCompleteness('manager', managerStageOf(sd))">
                <i class="pi" :class="managerStageDone(sd) ? 'pi-check-circle sc-ok' : 'pi-circle muted'" />
                {{ sd.type_code }}
                <b v-if="managerStageOf(sd).total">{{ managerStageOf(sd).covered }} из {{ managerStageOf(sd).total }}</b>
              </button>
              <Tag v-if="sd.status === 'submitted'"
                   :value="sd.forced ? 'Закрыта принудительно' : 'Подтверждена'"
                   :severity="sd.forced ? 'warn' : 'success'"
                   :data-testid="sd.forced ? `manager-forced-${sd.type_code}` : `manager-confirmed-${sd.type_code}`" />
              <!-- сторона на повторном подтверждении: подтверждение сняли, когда
                   исполнителя исключали из оценки — кто, когда и почему словами
                   и датами; «исключён» без контекста читался как текущее
                   состояние и противоречил «действующему» рядом (приказ 22.12,
                   order:15–20; change competency-assessor-reconfirmation) -->
              <span v-else-if="sd.reconfirmation" class="sc-missing"
                    :data-testid="`manager-reconfirmation-${sd.type_code}`"
                    v-tooltip.top="{ value: reconfirmationTip(sd), class: 'tip-wide' }">требует повторного подтверждения</span>
              <span v-else-if="sd.return_comment" class="sc-missing"
                    :data-testid="`manager-returned-${sd.type_code}`"
                    v-tooltip.top="`Возврат: ${sd.return_comment}`">возвращена</span>
              <!-- состав стороны (change assessment-session-responsibles): имена и
                   состояние — только администратору (payload без responsibles —
                   не-админу ничего не рисуем); первый — действующий -->
              <router-link v-for="(r, i) in sideResponsibles(sd)" :key="r.employee_id"
                           :to="`/staff/${r.employee_id}`" class="sc-mgr">
                <i class="pi pi-user" /> {{ r.full_name }}
                <span class="mgr-role">{{ i === 0 ? 'действующий' : 'запасной' }}</span>
                <Tag v-if="!r.is_active" value="деактивирован" severity="danger"
                     v-tooltip.top="'Деактивирован в кадрах — работать со стороной не может'" />
                <!-- у стороны с разрешением «нет права разметки» не повторяем:
                     рядом стоит метка «на эту сессию» с именем разрешившего -->
                <Tag v-else-if="!r.can_assess && !(i === 0 && sd.permission)"
                     value="нет права разметки" severity="warn"
                     v-tooltip.top="'Роль учётной записи не позволяет оценивать этот тип'" />
              </router-link>
              <!-- работает по разрешению администратора (change
                   competency-assessor-exception): кто и когда разрешил — после имени
                   исполнителя; отменить — держателю права матриц у открытой сессии -->
              <template v-if="sd.permission">
                <Tag severity="warn"
                     :value="`без права роли — на эту сессию (${sd.permission.granted_by_name}, ${permDate(sd.permission.granted_at)})`"
                     :data-testid="`permission-mark-${sd.type_code}`"
                     v-tooltip.top="`Право роли снято: разрешение администратора ${sd.permission.granted_by_name} на эту сессию · ${permDate(sd.permission.granted_at)}`" />
                <Button v-if="canDecide && activeSession.status === 'open'"
                        label="Отменить разрешение…" size="small" text
                        :data-testid="`revoke-permission-btn-${sd.type_code}`" @click="openRevoke(sd)" />
              </template>
            </span>
          </div>

          <!-- решение по стороне под угрозой (change competency-assessor-exception):
               исполнитель без права роли, разрешения нет — оставить или заменить;
               показывается держателю права матриц у открытой сессии -->
          <div v-if="canDecide && activeSession.status === 'open' && decisionSides.length"
               class="sc-row decision-block" data-testid="decision-block">
            <div v-for="sd in decisionSides" :key="sd.type_code || '—'" class="decision-row"
                 :class="{ 'decision-highlight': route.query.decision === sd.type_code }"
                 :data-testid="`decision-row-${sd.type_code}`">
              <i class="pi pi-exclamation-triangle" />
              <span>Оценка «{{ typeTitle(sd.type_code || '') }}»: исполнитель
                {{ actingNameOf(sd) }} остался без права роли — сторона под угрозой
                срыва. Оставить его на этой сессии или заменить?</span>
              <Button label="Оставить на этой сессии…" severity="warn" size="small"
                      :data-testid="`keep-on-session-btn-${sd.type_code}`" @click="openGrant(sd)" />
              <Button v-if="isAdmin" label="Заменить…" severity="warn" size="small" outlined
                      :data-testid="`replace-responsible-btn-${sd.type_code}`" @click="openResponsibles" />
              <i class="pi pi-info-circle muted" data-testid="decision-info"
                 v-tooltip.top="{ value: RULE, class: 'tip-wide' }" />
            </div>
          </div>

          <!-- уведомление о роли — внутри блока сессии -->
          <div v-if="roleNotice" class="sc-row" data-testid="role-notice">
            <Tag :value="roleNotice" severity="secondary" v-tooltip.top="roleNoticeHint" />
          </div>

          <!-- администратору: кто из участников какую сторону не подтвердил -->
          <div v-if="unconfirmed.length" class="sc-row sc-note" data-testid="unconfirmed-list">
            <span class="sc-label">Не подтвердили:</span>
            <span>{{ unconfirmed.join(' · ') }}</span>
          </div>
        </div>

        <div class="sc-side" data-testid="session-actions">
          <!-- стейт-машина стороны: не начато → черновик («Продолжить») →
               «Завершить» (подтверждение, полнота обязательна); кнопки — только
               исполнителю стороны (вердикт бэка can_confirm) -->
          <Button v-if="mySideDraft" label="Продолжить" severity="primary" size="small"
                  data-testid="open-mark-form-btn" @click="toggleMarkForm" />
          <Button v-if="mySideDraft" label="Завершить" :disabled="busy"
                  severity="success" size="small" outlined data-testid="confirm-side-btn"
                  v-tooltip.top="'Завершить можно полностью размеченную сторону с комментарием к каждому этапу'"
                  @click="confirmMySide" />
          <!-- утверждающий — по заданию утверждения; админ — на любой сессии
               (без утверждающего — запуск админом, сид — задание не создаётся) -->
          <Button v-if="canApprove && activeSession.status === 'pending_approval'"
                  label="Утвердить" severity="success" size="small"
                  data-testid="approve-session-btn" @click="approveSession" />
          <Button v-if="canApprove && activeSession.status === 'pending_approval'"
                  label="Вернуть на доработку" severity="warn" size="small" outlined
                  data-testid="return-side-btn" @click="returnVisible = true" />
          <!-- состав ответственных сессии — действие администратора у открытой
               сессии: та же модалка, что в реестре сессий -->
          <Button v-if="isAdmin && activeSession.status === 'open'"
                  label="Ответственные…" severity="primary" size="small" outlined
                  data-testid="session-responsibles-btn" @click="openResponsibles" />
          <!-- продление дедлайна администратором: та же модалка, что в реестре;
               выше разрушительных действий, до отделителя -->
          <Button v-if="isAdmin && ['open', 'pending_approval'].includes(activeSession.status)"
                  label="Продлить дедлайн…" severity="primary" size="small" outlined
                  data-testid="extend-deadline-btn" @click="openExtendDeadline" />
          <!-- аннулирование активной сессии администратором: та же модалка, что в
               реестре; отдельно от остальных действий — внизу за отделителем -->
          <div v-if="isAdmin && ['open', 'pending_approval'].includes(activeSession.status)"
               class="sc-side-danger">
            <Button label="Аннулировать…" severity="danger" size="small" outlined
                    data-testid="annul-session-btn" @click="openAnnulSession" />
          </div>
        </div>

        <!-- форма разметки — внутри блока сессии (дата не выбирается: отметки
             относятся к сессии) -->
        <div v-if="markMode" class="mark-form" data-testid="mark-form">
          <div class="mark-form-head">
            <b>Разметка · {{ perms.is_self ? 'самооценка' : 'руководитель' }} · {{ typeTitle(kind) }}</b>
            <span class="muted small">
              Черновик сессии #{{ activeSession.id }}: «Сохранить черновик» фиксирует внесённое,
              «Завершить» — подтверждает сторону окончательно.
            </span>
          </div>
          <!-- исполнитель работает по разрешению администратора (change
               competency-assessor-exception): что это значит — до начала разметки -->
          <Message v-if="mySide?.permission" severity="info" :sticky="true"
                   data-testid="permission-banner">
            Право роли снято — вы работаете по разрешению администратора
            ({{ mySide.permission.granted_by_name }},
            {{ permDate(mySide.permission.granted_at) }}) и только на эту сессию.
            Отметки и подтверждение стороны засчитываются как обычные.
            <i class="pi pi-info-circle muted" data-testid="permission-banner-info"
               v-tooltip.top="{ value: RULE, class: 'tip-wide' }" />
          </Message>
          <div class="mark-table">
            <!-- после смены вкладки типа здесь до ответа матрицы строки прежнего типа:
                 под новой вкладкой они не показываются и не сохраняются -->
            <p v-if="matrixType !== kind" class="muted small" data-testid="marks-loading">
              Загрузка пунктов…
            </p>
            <template v-else>
              <div v-for="row in matrixRows" :key="row.item_id" class="mark-row">
                <span class="mark-name" v-tooltip.top="rowLevel(row)">{{ row.item }}</span>
                <!-- маркер заполненности: сохранено в сессии или предзаполнение (v3) -->
                <i class="pi mark-saved"
                   :class="markSavedIds.has(row.item_id) ? 'pi-check-circle sc-ok' : 'pi-circle muted'"
                   :data-testid="`mark-saved-${row.item_id}`"
                   v-tooltip.top="markSavedIds.has(row.item_id)
                     ? 'Отметка уже сохранена в сессии' : 'Ещё не сохранялось — значение предзаполнено'" />
                <span class="mark-current-wrap" data-testid="mark-current-level"
                      v-tooltip.top="`Текущий уровень (последняя разметка): ${currentLevel(row)}${currentWeight(row) ? ` · вес ${currentWeight(row)}` : ''}; норма: вес ${row.norm}`">
                  <span class="current-bar" data-testid="current-bar">
                    <i v-for="i in 10" :key="i" class="tick"
                       :class="{ on: i <= (currentWeight(row) || 0), norm: i === row.norm }" />
                  </span>
                  <span class="muted small">{{ currentLevel(row) }}</span>
                </span>
                <Select v-model="markDraft[row.item_id]" :options="gradeOptions"
                        option-label="label" option-value="value" filter placeholder="—"
                        size="small" class="mark-select" />
              </div>
            </template>
          </div>
          <!-- комментарий к этапу: обязательный к завершению стороны, до 500
               символов; отдельный на каждый тип от каждого оценивающего -->
          <label class="mark-comment">
            <span class="mark-comment-label">
              Комментарий к этапу <b class="req">*</b>
              <span class="muted small">обязателен, чтобы завершить сторону</span>
            </span>
            <Textarea v-model="commentDraft" :maxlength="COMMENT_MAX" :rows="3" class="w100"
                      data-testid="side-comment" aria-label="Комментарий к этапу"
                      placeholder="Чем обоснована оценка: сильные стороны, зоны роста" />
            <span class="muted small" data-testid="side-comment-counter">
              {{ commentDraft.length }} / {{ COMMENT_MAX }}
            </span>
          </label>
          <div class="mark-actions">
            <Button label="Сохранить черновик" size="small" :loading="busy"
                    :disabled="matrixType !== kind" @click="saveMarks" />
            <Button label="Закрыть" size="small" text @click="markMode = false" />
          </div>
        </div>
      </template>
      <div v-else-if="sessionsLoaded" class="sc-row sc-head">
        <span class="muted">Сессии ассесмента нет</span>
        <span class="sc-actions">
          <!-- разметка — только внутри сессии (change 3) -->
          <Button v-if="canStartAssessment" label="Приступить к ассесменту" severity="primary" size="small"
                  data-testid="start-assessment-btn" @click="startAssessment" />
          <Tag v-else-if="perms.is_self"
               value="нет открытой сессии — запуск у руководителя" severity="secondary" />
        </span>
      </div>
    </section>
    <!-- построчная сетка: типы → заметка о весах/степени → чипы → графики в одну
         строку (холсты на одном уровне, легенды в линию) → комментарии → история -->
    <div class="radar-toolbar">
      <span class="muted small">веса 1–10 · норма{{ radar?.norm_grade ? ` «${radar.norm_grade}»` : ' грейда' }} — серая{{ currentVersionBadge ? ` · ${currentVersionBadge}` : '' }}</span>
      <div class="radar-tools">
        <SelectButton v-if="nextGrade" v-model="nextNormMode" :options="normModes"
                      option-label="label" option-value="value" size="small"
                      data-testid="norm-grade-toggle" @update:model-value="loadRadar" />
        <Button icon="pi pi-search-plus" severity="secondary" size="small" outlined
                v-tooltip.bottom="'Увеличить'" @click="radarBig = true" />
      </div>
    </div>
    <!-- детализация категории: чипы + клик по подписи оси на радаре; тумблер как у
         легенды — ткнул чип/ось, появилась, отжал, пропала (заголовок не нужен) -->
    <div v-if="chipCats.length" class="cat-chips" data-testid="cat-chips">
      <span class="muted small chips-hint">Разбивка категории:</span>
      <button v-for="c in chipCats" :key="c.name" class="cat-chip"
              :class="{ active: c.name === detailCat }" :data-testid="`cat-chip-${c.name}`"
              @click="toggleDetail(c.name)">
        {{ c.name }}<span class="chip-count">{{ c.items.length }}</span>
      </button>
    </div>
    <div class="charts-row">
      <div class="comp-radar">
        <RadarChart v-if="radar && radar.axis?.length" :axis="radar.axis" :self="radar.self"
                    :manager="radar.manager" :norm="radar.norm"
                    :session1="sessionSeries[0]" :session2="sessionSeries[1]"
                    :session1-default="sessionDefaults[0]" :session2-default="sessionDefaults[1]"
                    :session1-self="sessionSelfSeries[0]" :session2-self="sessionSelfSeries[1]"
                    :session1-self-default="sessionSelfDefaults[0]" :session2-self-default="sessionSelfDefaults[1]"
                    :session1-label="sessionLabel(compareKeys[0])"
                    :session2-label="sessionLabel(compareKeys[1])"
                    height="520px" @axis-click="onAxisClick" />
        <p v-else class="muted">Разметок по этому типу пока нет{{
          markMode || !mySideDraft ? '' : ' — нажмите «Продолжить»' }}.</p>
      </div>
      <div v-if="detail" class="comp-detail" data-testid="cat-detail">
        <RadarChart :axis="detail.items.map((i) => i.name)"
                    :self="detail.items.map((i) => i.self)"
                    :manager="detail.items.map((i) => i.manager)"
                    :norm="detail.items.map((i) => i.norm)"
                    :session1="detailSession(1)" :session2="detailSession(2)"
                    height="520px" />
      </div>
    </div>
    <!-- сводка по радару — под графиком, всю ширину (была правой колонкой: сжимала
         радар и прыгала при открытии детализации) -->
    <div class="comp-insights">
      <h2>Комментарии и инсайты</h2>
      <Message v-if="radar?.summary" severity="info" :sticky="true">
        Средние веса (1–10): самооценка <b>{{ radar.summary.avg_self }}</b>,
        руководитель <b>{{ radar.summary.avg_manager }}</b>, норма грейда <b>{{ avgNorm }}</b>
      </Message>
      <Message v-if="radar?.summary?.overestimated?.length" severity="warn" :sticky="true">
        Переоценка (себе выше, чем рукль): {{ radar.summary.overestimated.join(', ') }}
      </Message>
      <Message v-if="radar?.summary?.growth_zones?.length" severity="success" :sticky="true">
        Зоны роста (рукль выше самооценки): {{ radar.summary.growth_zones.join(', ') }}
      </Message>
    </div>

    <!-- запуск ассесмента: выбор цели (объект действия + дедлайн по цели) -->
    <Dialog v-model:visible="startVisible" modal header="Запуск ассесмента"
            style="width: 480px" data-testid="start-assessment-dialog">
      <div class="return-form">
        <div class="kv"><span>Кого</span><b>{{ props.empName || 'сотрудник' }}</b></div>
        <!-- причина блокировки — сразу, а не тостом после клика (то же правило,
             что в фильтре «можно запустить») -->
        <Message v-if="launchBlock" severity="warn" :closable="false" data-testid="start-block-reason">
          {{ launchBlock.message }}
        </Message>
        <label v-if="isAdmin && launchBlock?.kind === 'min_period'">Причина исключения
          <Textarea v-model="startReason" :rows="2" :maxlength="500" class="w100"
                    data-testid="start-reason"
                    placeholder="Почему ассесмент нужен раньше срока — попадёт в аудит" />
        </label>
        <label>Цель запуска
          <Select v-model="startGoal" :options="GOAL_OPTIONS" option-label="label"
                  option-value="value" placeholder="Цель" class="w100"
                  data-testid="start-goal-select" />
        </label>
        <!-- утверждающий: по умолчанию — первый кандидат правила бэка (цепочка
             руководителей); можно назначить другого из цепочки -->
        <template v-if="approverOptions.length">
          <label>Утверждающий
            <Select v-model="startApprover" :options="approverOptions" option-label="label"
                    option-value="value" class="w100" data-testid="start-approver-select" />
          </label>
          <span class="muted small" data-testid="start-approver-hint">
            По умолчанию — {{ defaultApproverLabel }}. После подтверждения всех сторон
            сессия уйдёт ему на утверждение.
          </span>
        </template>
        <p v-else-if="startApproverChecked" class="muted small" style="margin: 0"
           data-testid="start-approver-admin">
          Утверждающий — администратор: у сотрудника нет вышестоящих руководителей.
        </p>
        <p class="muted small" style="margin: 0">
          Дедлайн: {{ goalDeadlineHint }}. Исполнителям уйдут задания парой:
          самооценка сотруднику, оценки руководителям по типам схем.
        </p>
        <!-- памятка о правиле (change competency-assessor-exception, 4.1):
             исполнители обязаны иметь право роли на весь срок оценки -->
        <p class="muted small" style="margin: 0" data-testid="launch-permission-info">
          Исполнители обязаны иметь право роли на весь срок оценки; если право пропадёт
          после запуска — сессия под угрозой срыва, администратор решает по каждой сессии
          <i class="pi pi-info-circle muted" v-tooltip.top="{ value: RULE, class: 'tip-wide' }" />
        </p>
        <Button label="Запустить" severity="primary" size="small" :loading="busy"
                :disabled="launchBlocked" v-tooltip.top="launchBlocked ? launchBlock?.message : ''"
                data-testid="start-confirm-btn" @click="confirmStart" />
      </div>
    </Dialog>

    <!-- история разметок: сессии-пары (v2); сравнение — действием в «Действиях»,
         строка кнопкой не является (02-TABLES) -->
    <h2 style="display:inline-block">История ассесментов</h2>
    <p class="muted" style="margin-top:0">
      Иконка в «Действиях» — добавить/убрать сессию на паутинку (до двух сравнений).
    </p>
    <div v-if="compareKeys.length === 2" style="margin-bottom: 8px">
      <Button label="Сравнение пар (xlsx)" icon="pi pi-download" size="small" outlined
              data-testid="compare-xlsx-btn" @click="downloadCompare" />
    </div>
    <AppTable :value="sessions" size="small" class="history-table"
              table-testid="sessions-history" :row-class="sessionRowClass">
      <!-- «показать скрытые» — режим администратора с правом удаления сессий (change
           competency-wave-followups): скрытые возвращаются в историю с действием
           «Восстановить»; без права переключателя нет -->
      <template v-if="canHardDelete" #filters>
        <label class="show-hidden">
          <ToggleSwitch v-model="showHidden" input-id="history-show-hidden"
                        data-testid="history-show-hidden" @update:model-value="loadHistory" />
          Показать скрытые
        </label>
      </template>
      <Column header="Сессия" sortable sort-field="id">
        <template #body="{ data: s }">
          <b>#{{ s.id }}</b> · {{ goalLabel(s.goal) }}
        </template>
      </Column>
      <Column header="Статус" sortable sort-field="status">
        <template #body="{ data: s }">
          <Tag :value="sessionStatusLabel(s.status)"
               :severity="s.status === 'approved' ? 'success'
                          : s.status === 'pending_approval' ? 'warn'
                          : s.status === 'open' ? 'info' : 'secondary'" />
          <!-- системные отметки: признак живёт у статуса (колонка полноты удалена v3) -->
          <Tag v-if="s.defaults" value="по норме грейда" severity="warn"
               style="margin-left: 6px" data-testid="norm-grade-tag"
               v-tooltip.top="'часть пунктов закрыта системными значениями — принудительное закрытие/истечение срока'" />
          <!-- аннулированная называет причину — значение справочника, его же видит админ в реестре -->
          <span v-if="s.annul_reason" class="muted small annul-reason"
                :data-testid="`history-annul-reason-${s.id}`">{{ s.annul_reason }}</span>
          <Tag v-if="s.hidden" value="скрыта" severity="secondary" style="margin-left: 6px"
               data-testid="session-hidden-tag" />
        </template>
      </Column>
      <!-- итог соответствия (change competency-wave-followups): зачёт нормы грейда по
           пунктам — тот же расчёт, что в матрице соответствий; без результата — прочерк -->
      <Column header="Итог">
        <template #header>
          <span class="col-head">Итог
            <i class="pi pi-info-circle muted" data-testid="session-result-info"
               v-tooltip.top="{ value: RESULT_HINT, class: 'tip-wide' }" />
          </span>
        </template>
        <template #body="{ data: s }">
          <div v-if="s.result" class="result" :data-testid="`session-result-${s.id}`">
            <div v-if="s.result.self">самооценка: {{ s.result.self.met }} из {{ s.result.self.total }}</div>
            <div v-else class="muted small">самооценка: —</div>
            <div v-if="s.result.manager">руководитель: {{ s.result.manager.met }} из {{ s.result.manager.total }}</div>
            <div v-else class="muted small">руководитель: —</div>
          </div>
          <span v-else class="muted" :data-testid="`session-result-${s.id}`">—</span>
        </template>
      </Column>
      <Column header="Версии" sortable sort-field="matrix_ids">
        <template #body="{ data: s }">
          <Tag v-for="v in sessionVersions(s)" :key="v" :value="v" severity="secondary" />
        </template>
      </Column>
      <Column field="deadline" header="Дедлайн" sortable />
      <Column header="Действия">
        <template #body="{ data: s }">
          <span class="acts">
            <!-- скрытая сессия (из режима «показать скрытые»): одно действие — восстановить;
                 сравнивать, выгружать и смотреть скрытую не предлагаем -->
            <Button v-if="s.hidden" icon="pi pi-undo" text rounded size="small" severity="success"
                    aria-label="Восстановить" :data-testid="`session-restore-${s.id}`"
                    v-tooltip.top="'Вернуть сессию в историю: исполнители неподтверждённых сторон получат задания'"
                    @click="restoreSessionRow(s)" />
            <template v-else>
            <!-- сравнение — иконкой с состоянием aria-pressed; цвет — серия на паутинке -->
            <Button icon="pi pi-objects-column" text rounded size="small"
                    :aria-label="compareKeys.includes(sessionKey(s)) ? 'Убрать из сравнения' : 'Сравнить в радаре'"
                    :aria-pressed="compareKeys.includes(sessionKey(s))"
                    v-tooltip.top="compareKeys.includes(sessionKey(s))
                      ? 'Убрать сессию с паутинки' : 'Добавить сессию на паутинку'"
                    :style="{ color: seriesColor(s) }"
                    :data-testid="`session-compare-${s.id}`" @click="toggleCompare(s)" />
            <!-- результата без отметок не бывает: выгрузка пустой сессии — ошибка -->
            <Button v-if="s.self_marks || s.manager_marks" icon="pi pi-download" text rounded size="small"
                    aria-label="Выгрузить результат" data-testid="session-xlsx"
                    v-tooltip.top="'Результат сессии xlsx'"
                    @click="downloadSession(s)" />
            <Button icon="pi pi-eye" text rounded size="small" aria-label="Просмотр"
                    data-testid="session-view"
                    v-tooltip.top="'Матрица соответствий: нормы и зачёты'"
                    @click="openSessionView(s)" />
            <Button v-if="perms.edit_marks || canHardDelete" icon="pi pi-trash" text rounded size="small"
                    severity="danger" aria-label="Удалить" data-testid="session-delete"
                    v-tooltip.top="canHardDelete ? 'Удалить: скрыть или стереть навсегда' : 'Скрыть сессию'"
                    @click="deleteSessionRow(s)" />
            </template>
          </span>
        </template>
      </Column>
    </AppTable>

    <!-- большая паутинка -->
    <Dialog v-model:visible="radarBig" modal :header="`Паутинка: ${typeTitle(kind)}`"
            :style="{ width: '96vw' }" :content-style="{ height: '88vh' }" :maximizable="true">
      <RadarChart v-if="radar && radar.axis?.length" :axis="radar.axis" :self="radar.self"
                  :manager="radar.manager" :norm="radar.norm"
                  :session1="sessionSeries[0]" :session2="sessionSeries[1]"
                  :session1-default="sessionDefaults[0]" :session2-default="sessionDefaults[1]"
                  :session1-self="sessionSelfSeries[0]" :session2-self="sessionSelfSeries[1]"
                  :session1-self-default="sessionSelfDefaults[0]" :session2-self-default="sessionSelfDefaults[1]"
                  :session1-label="sessionLabel(compareKeys[0])"
                  :session2-label="sessionLabel(compareKeys[1])"
                  height="84vh" />
    </Dialog>

    <!-- просмотр сессии: матрица соответствий (обе стороны против норм) -->
    <Dialog v-model:visible="sessionViewVisible" modal
            :header="`Сессия #${sessionView?.id} · ${goalLabel(sessionView?.goal || '')} · ${sessionStatusLabel(sessionView?.status || '')}`"
            style="width: 720px">
      <!-- полнота сторон: «15/20 пользователем, 5/20 по норме» (счётчики API) -->
      <p v-if="sessionViewCounts" class="muted small" style="margin-top: 0" data-testid="session-counts">
        Самооценка: {{ countsText('self') }} · Руководитель: {{ countsText('manager') }}
      </p>
      <div class="view-table">
        <div class="view-row view-head muted small">
          <span>Пункт</span><span>Self</span><span>Manager</span><span>Норма</span>
        </div>
        <div v-for="row in sessionViewRows" :key="row.item_id" class="view-row">
          <span class="mark-name" :title="row.category">{{ row.item }}</span>
          <span :class="{ ok: row.self_meets, bad: row.self_meets === false }">
            {{ row.self_level || '—' }}
            <!-- системная отметка: единая подпись «по норме грейда» — второй строкой,
                 в узкой колонке не рвётся посередине -->
            <small v-if="row.self_default" class="sys-mark" data-testid="sys-mark">по норме грейда</small>
          </span>
          <span :class="{ ok: row.manager_meets, bad: row.manager_meets === false }">
            {{ row.manager_level || '—' }}
            <small v-if="row.manager_default" class="sys-mark" data-testid="sys-mark">по норме грейда</small>
          </span>
          <span class="muted">{{ row.norm }}</span>
        </div>
      </div>
      <!-- сводка незачётов по категориям (матрица соответствий) -->
      <div v-if="sessionViewCategories.length" data-testid="norm-summary" style="margin-top:8px">
        <Message v-for="c in sessionViewCategories" :key="`${c.side}-${c.category}`"
                 severity="warn">
          [{{ c.side === 'self' ? 'самооценка' : 'руководитель' }}] {{ c.category }}:
          не зачтено {{ c.failed }} из {{ c.items }} пунктов, дефицит {{ c.diff }} ур.
        </Message>
      </div>
    </Dialog>

    <!-- модальное окно полноты этапа: что отмечено / не отмечено (v4) -->
    <Dialog v-model:visible="completenessVisible" modal :header="completenessHeader"
            style="width: 700px" data-testid="completeness-dialog">
      <div v-if="completeness" class="cmp">
        <div class="cmp-cols">
          <div data-testid="completeness-done">
            <h4>Отмечено ({{ completeness.stage.done.length }})</h4>
            <ul>
              <li v-for="d in completeness.stage.done" :key="d.name">
                {{ d.name }} <span class="muted">· {{ d.level }}</span>
              </li>
            </ul>
            <p v-if="!completeness.stage.done.length" class="muted">Пока ничего не отмечено</p>
          </div>
          <div data-testid="completeness-missing">
            <h4>Не отмечено ({{ completeness.stage.missing.length }})</h4>
            <ul class="cmp-missing">
              <li v-for="n in completeness.stage.missing" :key="n">{{ n }}</li>
            </ul>
            <p v-if="!completeness.stage.missing.length" class="sc-ok">Все пункты отмечены</p>
          </div>
        </div>
        <!-- комментарии к этапу: свой — «мой», чужие — по имени (имена авторов
             бэк отдаёт только администратору) -->
        <template v-if="stageComments.length">
          <h4 data-testid="stage-comments-title">Комментарии к этапу</h4>
          <ul class="cmp-comments" data-testid="stage-comments">
            <li v-for="(c, i) in stageComments" :key="i">
              <b>{{ commentAuthor(c) }}</b> {{ c.comment }}
            </li>
          </ul>
        </template>
        <!-- администратору: кто назначен, кто фактически внёс/завершил, статус -->
        <template v-if="showParticipants">
          <h4>Участники и подтверждения</h4>
          <div class="view-table" data-testid="participants-table">
            <div class="view-row view-head muted small">
              <span>Сторона</span><span>Кому назначена</span><span>Кто внёс / завершил</span><span>Статус</span>
            </div>
            <div v-for="(p, i) in activeSession?.participants || []" :key="i" class="view-row">
              <span>{{ p.role === 'self' ? 'Самооценка' : `Оценка · ${p.type_code}` }}</span>
              <span>{{ p.assigned.map((a) => a.full_name).join(', ') || '—' }}</span>
              <span>
                <span v-if="p.proxy_saves.length">внёс не назначенный: {{ p.proxy_saves.map((a) => a.full_name).join(', ') }}</span>
                <span v-if="p.confirmed_by">завершил {{ p.confirmed_by }}</span>
                <span v-if="!p.proxy_saves.length && !p.confirmed_by" class="muted">—</span>
              </span>
              <span>{{ p.status === 'submitted' ? 'Подтверждена' : 'в работе' }}</span>
            </div>
          </div>
        </template>
      </div>
    </Dialog>

    <!-- возврат на доработку: общий диалог (стороны + комментарий) -->
    <SessionReturnDialog v-model:visible="returnVisible" :session-id="activeSession?.id || 0"
                         :sides="activeSession?.sides || []" :executors="returnExecutors"
                         :employee-name="props.empName" @done="onReturned" />
    <!-- аннулирование активной сессии администратором — общая с реестром модалка -->
    <AnnulSessionDialog v-model:visible="annulVisible" :selection="annulSelection"
                        data-testid="card-annul-dialog" @annulled="onAnnulled" />
    <!-- продление дедлайна активной сессии администратором — общая с реестром модалка -->
    <ExtendDeadlineDialog v-model:visible="extendVisible" :selection="extendSelection"
                          :current-deadline="activeSession?.deadline" @extended="onExtended" />
    <!-- ответственные сессии администратором — общая с реестром модалка -->
    <SessionResponsiblesDialog v-model:visible="respVisible" :session-id="activeSession?.id || 0"
                               :employee-name="props.empName"
                               :editable="activeSession?.status === 'open'"
                               @changed="onResponsiblesChanged" />
    <!-- решение «Оставить на этой сессии» / отмена разрешения (change
         competency-assessor-exception) — одна модалка в двух режимах -->
    <SidePermissionDialog v-model:visible="permVisible" :mode="permMode"
                          :session-id="activeSession?.id || 0"
                          :type-code="permSide?.type_code || ''"
                          :type-title="typeTitle(permSide?.type_code || '')"
                          :acting-name="actingNameOf(permSide)"
                          :employee-name="props.empName || 'сотрудник'"
                          :granted-by-name="permSide?.permission?.granted_by_name"
                          :granted-at="permSide?.permission?.granted_at"
                          @decided="onPermissionDecided" />

    <!-- скрытие/удаление сессии — с причиной (Ф6): пресет обязателен; причина —
         в end_comment сессии (soft) и аудите; одно окно на soft и hard -->
    <ReasonDialog v-model:visible="deleteVisible" header="Скрыть/удалить сессию"
                  dict-code="session-delete-reason" :confirm-label="deleteHard ? 'Удалить навсегда' : 'Скрыть'"
                  test-id="session-delete-reason-dialog" :busy="busy"
                  @confirm="confirmDeleteSession">
      <p class="muted small" style="margin:0">
        Сессия #{{ deleteTarget?.id }}: скрытая сессия исчезает из истории и сравнений;
        восстановить может админ{{ deleteHard ? ' (удаление — навсегда, с отметками)' : '' }}.
      </p>
    </ReasonDialog>
  </div>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import ReasonDialog from './ReasonDialog.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import Message from 'primevue/message'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import ToggleSwitch from 'primevue/toggleswitch'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import RadarChart from './RadarChart.vue'
import SessionReturnDialog from './SessionReturnDialog.vue'
import AnnulSessionDialog from './AnnulSessionDialog.vue'
import ExtendDeadlineDialog from './ExtendDeadlineDialog.vue'
import SessionResponsiblesDialog from './SessionResponsiblesDialog.vue'
import SidePermissionDialog from './SidePermissionDialog.vue'
import { competenciesApi, assignmentsApi, reassessmentApi, staffApi } from '../api/endpoints'
import type { ApproverRef, CompetencyTypeRow, MatrixRow, ParticipantRow, RadarData, RadarVersion,
  ResponsibleRef, SessionSide as SessionSideDto, SideComment, StageRow } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { ASSESSOR_PERMISSION_RULE as RULE, permDate } from '../domain/assessorPermission'
import { daysWord, timesWord } from '../domain/plural'
import { useAuth } from '../stores/auth'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useSessionGoals } from '../composables/useSessionGoals'
import { useToast } from 'primevue/usetoast'

const props = defineProps<{ employeeId: string | number
  perms: Record<string, boolean>
  gradeOptions: { label: string; value: string }[]
  grade?: string
  empName?: string }>()

const toast = useToast()
const confirmDialog = useAppConfirm()
const auth = useAuth()

/** вкладки типов — из реестра (порядок order_no), дефолт — первый активный */
const types = ref<CompetencyTypeRow[]>([])
const kind = ref('')
/** Активная сессия ассесмента (change 3): open или pending_approval — разметка
 *  только внутри неё. sides несут вердикт бэка can_confirm (кто вправе подтвердить
 *  сторону), полноту по этапам и атрибуцию; participants (кто назначен / кто
 *  фактически выполнил) приходят только администратору. */
type SessionSide = SessionSideDto
type StageComp = StageRow
const activeSession = ref<{ id: number; goal: string; deadline: string
  status: string; sides: SessionSide[]
  /** живые системные оценки и признак принудительного закрытия стороны
   *  (change assessment-session-review: предупреждение утверждающему) */
  defaults: number; forced: boolean
  /** версии снапшота сессии: по ним идёт разметка (предвыбор версии в карточке) */
  matrix_ids?: number[]
  /** типы, чей действующий не может оценивать (замена — на сессии администратором) */
  needs_replacement_types?: string[]
  /** запуск, создавший сессию (у каждой сессии есть; null — не пришёл в ответе) */
  launch_id?: number | null
  /** у смотрящего есть или было в этой сессии задание — ссылка «← К моим заданиям» */
  my_task?: boolean
  /** утверждающий (null — администратор) и комментарии к этапам сторон; имена
   *  авторов комментариев приходят только администратору */
  approver?: ApproverRef; comments?: SideComment[]
  approver_user_id?: number | null
  completeness?: { self: { covered: number; total: number; stages: StageComp[] } | null
    manager: Record<string, { covered: number; total: number; stages: StageComp[] } | undefined> } | null
  participants?: ParticipantRow[] | null
  status_history?: { status: string; at: string }[]
  /** история продлений дедлайна (change assessment-session-deadline-extension) */
  deadline_history?: { from: string; to: string; reason: string; by: string; at: string }[] } | null>(null)

/** выполненная загрузка сессии — предвыбор версии ждёт её (правило смотрит на сессию) */
let sessionLoad: Promise<void> = Promise.resolve()

function loadActiveSession() {
  sessionLoad = (async () => {
    try {
      const pairs: any[] = await competenciesApi.assessmentSessions(Number(props.employeeId))
      const open = pairs.find((p) => p.status === 'open' || p.status === 'pending_approval')
      activeSession.value = open
        ? { id: open.id, goal: open.goal, deadline: open.deadline,
            status: open.status, sides: open.sides || [],
            defaults: open.defaults ?? 0, forced: open.forced ?? false,
            matrix_ids: open.matrix_ids ?? [],
            needs_replacement_types: open.needs_replacement_types ?? [],
            launch_id: open.launch_id ?? null,
            my_task: open.my_task ?? false,
            approver: open.approver ?? null, comments: open.comments ?? [],
            approver_user_id: open.approver_user_id,
            completeness: open.completeness ?? null,
            participants: open.participants ?? null,
            status_history: open.status_history || [],
            deadline_history: open.deadline_history ?? [] }
        : null
    } catch { activeSession.value = null }
  })()
  return sessionLoad
}

/** названия целей — из API: интерфейс своего словаря не хранит (change
 *  competency-wave-followups) */
const { goalLabel, ensure: loadGoals } = useSessionGoals()
void loadGoals()
function sessionStatusLabel(status: string): string {
  return ({ open: 'в работе', pending_approval: 'на утверждении', approved: 'утверждена',
            completed: 'завершена', expired: 'истекла', cancelled: 'отменена',
            annulled: 'аннулирована',
          } as Record<string, string>)[status] || status
}

const isAdmin = computed(() => auth.me?.role === 'admin')
/** утверждающий сессии всегда определён: имя либо «администратор» */
const approverName = computed(() => activeSession.value?.approver?.full_name || 'администратор')
/** этапы «под угрозой срыва» — названия типов, без персональных данных */
const atRiskTitles = computed(() =>
  (activeSession.value?.needs_replacement_types || []).map((c) => typeTitle(c)).join(', '))

/** моя сторона для действий — только та, которую бэк разрешает мне подтвердить
 *  (can_confirm): оцениваемый — самооценка (кем бы он ни был по роли), иначе —
 *  сторона оценки текущего типа. Кнопок, заведомо дающих 403, не показываем. */
const mySide = computed<SessionSide | null>(() => {
  const s = activeSession.value
  if (!s) return null
  if (props.perms.is_self) return (s.sides || []).find((x) => x.role === 'self') || null
  return (s.sides || []).find((x) =>
    x.role === 'manager' && x.type_code === kind.value && x.can_confirm === true) || null
})
const mySideDraft = computed(() =>
  activeSession.value?.status === 'open' && mySide.value?.status === 'draft')

/** сторона текущего типа, которую смотрящий не подтверждает (вердикт бэка) */
const notMySide = computed<SessionSide | null>(() => {
  const s = activeSession.value
  if (!s || props.perms.is_self || !props.perms.edit_marks || mySide.value) return null
  const side = (s.sides || []).find((x) => x.role === 'manager' && x.type_code === kind.value)
  return side && side.status !== 'submitted' ? side : null
})
/** уведомление о блокировке — внутри блока сессии: держатель права разметки смотрит
 *  сторону оценки, которую подтверждает не он. Причину называет бэк: не его роль
 *  (например, функц. рукль — soft) либо не действующий (запасной) — confirm_block */
const roleNotice = computed(() =>
  notMySide.value?.confirm_block === 'not_acting'
    ? `оценку ${kind.value} ведёт действующий ответственный`
    : notMySide.value ? `разметка ${kind.value} — не ваша роль` : '')
const roleNoticeHint = computed(() =>
  notMySide.value?.confirm_block === 'not_acting'
    ? 'Продолжить и завершить сторону может только действующий ответственный. '
      + 'Запасной подключится, когда администратор назначит его действующим, — '
      + 'придут задание и уведомление.'
    : orgMarkHint.value)

/** этапы моей стороны (все) и те, что пока нельзя завершить (полнота обязательна) */
const sideStages = computed<StageComp[]>(() => {
  const s = activeSession.value
  const side = mySide.value
  if (!s || !side) return []
  const comp = side.role === 'self'
    ? s.completeness?.self
    : s.completeness?.manager?.[side.type_code || '']
  return comp?.stages || []
})
const incompleteStages = computed<StageComp[]>(() => sideStages.value.filter((st) => st.covered < st.total))

/** комментарий к этапу (change 3 v5): обязательный к завершению, до 500 символов,
 *  отдельный на каждый тип; хранится по (сессия, сторона, тип, автор) */
const COMMENT_MAX = 500
const commentDraft = ref('')
/** что уже сохранено на сервере — по разнице видно несохранённые правки */
const commentSaved = ref('')
const myRole = () => (props.perms.is_self ? 'self' : 'manager')
/** этап, к которому пишется комментарий в открытой форме: таб типа — самооценка,
 *  сторона оценки текущего типа — руководитель */
const commentType = computed(() => (props.perms.is_self ? kind.value : mySide.value?.type_code || kind.value))
/** мой комментарий к этапу — из payload сессии (свой опознаём по author_user_id) */
function myComment(typeCode: string): string {
  return (activeSession.value?.comments || []).find((c) =>
    c.role === myRole() && c.type_code === typeCode && c.author_user_id === auth.me?.id)?.comment || ''
}
function loadCommentDraft() {
  commentDraft.value = myComment(commentType.value)
  commentSaved.value = commentDraft.value
}
/** сохранить комментарий, если правили; false — запрос не прошёл (ошибку уже
 *  показал глобальный канал endpoints) */
async function saveComment(): Promise<boolean> {
  const s = activeSession.value
  if (!s || commentDraft.value === commentSaved.value) return true
  try {
    await competenciesApi.saveSideComment(s.id, myRole(), commentType.value, commentDraft.value)
    commentSaved.value = commentDraft.value
    return true
  } catch { return false }
}
/** что значит галочка этапа: полнота разметки; для своего этапа — добавлен ли
 *  комментарий (без него завершить нельзя) */
function stageTip(st: StageComp, role: 'self' | 'manager'): string {
  const mine = role === 'self' ? props.perms.is_self : mySide.value?.type_code === st.type_code
  if (st.covered < st.total) {
    return `Размечено ${st.covered} из ${st.total} — нажмите, чтобы увидеть незаполненные пункты`
  }
  if (!mine || !mySideDraft.value) return 'Этап размечен полностью'
  return myComment(st.type_code)
    ? 'Размечен полностью, комментарий добавлен — можно завершать'
    : 'Размечен полностью, но без комментария завершить нельзя'
}
function managerTip(sd: SessionSide): string {
  const st = managerStageOf(sd)
  return st.total ? stageTip(st, 'manager') : `Этап ${sd.type_code}: разметки в сессии нет`
}
/** комментарии этапа для окна полноты: свой — «мой», чужие — по имени (имена
 *  авторов приходят только администратору) */
const stageComments = computed<SideComment[]>(() => {
  const c = completeness.value
  if (!c) return []
  return (activeSession.value?.comments || []).filter((x) =>
    x.role === c.role && x.type_code === c.stage.type_code)
})
function commentAuthor(c: SideComment): string {
  if (c.author_user_id === auth.me?.id) return 'Мой комментарий:'
  return c.author_name ? `${c.author_name}:` : 'Комментарий оценивающего:'
}

/** администратору: кто из участников какую сторону ещё не подтвердил; сторону
 *  подтверждает только действующий (первый в списке) — запасных не называем */
const unconfirmed = computed(() => (activeSession.value?.participants || [])
  .filter((p) => p.status !== 'submitted')
  .map((p) => p.role === 'self'
    ? `${p.assigned[0]?.full_name || 'сотрудник'} — самооценка`
    : `${p.type_code} — ${p.assigned[0]?.full_name || 'исполнитель не назначен'}`))

/** модальное окно полноты этапа: что отмечено / не отмечено (клик по счётчику) */
const completenessVisible = ref(false)
const completeness = ref<{ role: 'self' | 'manager'; stage: StageComp } | null>(null)
function openCompleteness(role: 'self' | 'manager', st: StageComp) {
  completeness.value = { role, stage: st }
  completenessVisible.value = true
}
const completenessHeader = computed(() => {
  const c = completeness.value
  return c ? `${c.role === 'self' ? 'Самооценка' : 'Оценка'} · ${c.stage.type_code}: `
    + `${c.stage.covered} из ${c.stage.total}` : ''
})
const showParticipants = computed(() =>
  isAdmin.value && !!activeSession.value?.participants?.length)

/** этапы плашки (v3): самооценка — все типы снапшота, менеджер — по сторонам;
 *  галочка этапа = полнота или вся сторона подтверждена */
const selfSide = computed<SessionSide | null>(() =>
  (activeSession.value?.sides || []).find((x) => x.role === 'self') || null)
const selfStages = computed<StageComp[]>(() =>
  activeSession.value?.completeness?.self?.stages || [])
const managerSides = computed<SessionSide[]>(() =>
  (activeSession.value?.sides || []).filter((x) => x.role === 'manager'))
function managerComp(sd: SessionSide) {
  return activeSession.value?.completeness?.manager?.[sd.type_code || ''] || null
}
/** этап стороны оценки одного типа (в окне полноты — те же пункты, что в счётчике) */
function managerStageOf(sd: SessionSide): StageComp {
  return managerComp(sd)?.stages?.[0]
    || { type_code: sd.type_code || '', covered: 0, total: 0, done: [], missing: [] }
}
/** этап заполнен (признак заполненности; статус «Подтверждена» — отдельный) */
function managerStageDone(sd: SessionSide): boolean {
  const comp = managerComp(sd)
  return !!comp && comp.covered >= comp.total
}
/** состав стороны — только администратору (бэк отдаёт responsibles лишь ему; фронт
 *  не рендерит имена остальным даже если данные пришли) */
function sideResponsibles(sd: SessionSide): ResponsibleRef[] {
  if (!isAdmin.value) return []
  return sd.responsibles || []
}

/** открыть форму разметки; маркеры «уже в сессии» — какие пункты стороны
 *  реально сохранены (v3), предзаполнение видно как незаполненное */
const markSavedIds = ref<Set<number>>(new Set())
/** «Продолжить» открывает форму внутри блока (повторный клик — сворачивает) */
async function toggleMarkForm() {
  if (markMode.value) { markMode.value = false; return }
  await openMarkForm()
}

async function openMarkForm() {
  markMode.value = true
  markSavedIds.value = new Set()
  // мой комментарий к этапу — из payload сессии (показан при повторном открытии)
  loadCommentDraft()
  if (!activeSession.value) return
  try {
    const body = await competenciesApi.sessionDetail(activeSession.value.id)
    const key = props.perms.is_self ? 'self_level' : 'manager_level'
    markSavedIds.value = new Set((body.rows || [])
      .filter((r: any) => r[key]).map((r: any) => r.item_id as number))
  } catch { /* маркеры не критичны — форма работает и без них */ }
}

async function confirmMySide() {
  const side = mySide.value
  if (!activeSession.value || !side || busy.value) return
  busy.value = true
  try {
    // несохранённый комментарий открытой формы уходит вместе с завершением
    if (markMode.value && !(await saveComment())) return
    await loadActiveSession()
    // сторону тем временем подтвердили/вернули или сессия ушла из «в работе»
    if (mySideDraft.value !== true) return
    // мягкая проверка до запроса: «Завершить» неполной стороны — предупреждение
    // с этапами и пунктами, а не ошибка сервера (защита бэка остаётся на месте).
    // Полнота берётся со свежим payload: сразу после «Сохранить черновик»
    // данные в блоке могли ещё не обновиться
    const gaps = incompleteStages.value
    if (gaps.length) {
      toast.add({
        severity: 'warn', life: 9000,
        summary: 'Нельзя завершить, пока не размечены',
        detail: gaps.map((st) => `${st.type_code}: покрыто ${st.covered} из ${st.total}`
          + (st.missing.length
            ? ` — ${st.missing.slice(0, 5).join(', ')}${st.missing.length > 5 ? '…' : ''}` : '')).join('; '),
      })
      openCompleteness(side.role === 'self' ? 'self' : 'manager', gaps[0])
      return
    }
    // комментарий к каждому этапу обязателен — предлагаем заполнить, а не
    // показываем ошибку сервера: форма открывается на этапе без комментария
    const noComment = sideStages.value.filter((st) => !myComment(st.type_code))
    if (noComment.length) {
      toast.add({
        severity: 'warn', life: 9000,
        summary: 'Нужен комментарий к этапу',
        detail: 'Без комментария сторона не завершается. Этапы без комментария: '
          + noComment.map((st) => st.type_code).join(', '),
      })
      kind.value = noComment[0]!.type_code
      await openMarkForm()
      return
    }
    await competenciesApi.confirmSessionSide(activeSession.value.id, side.role, side.type_code)
    toast.add({ severity: 'success', summary: 'Сторона подтверждена', life: 4000 })
    window.dispatchEvent(new Event('prtool:refresh-unread'))
    markMode.value = false
  } catch { /* raise уже показал ошибку */ } finally { busy.value = false }
  await Promise.all([loadActiveSession(), load()])
}

/** сессия «на утверждении» с системными оценками или принудительной стороной:
 *  предупреждение на плашке и подтверждение при утверждении */
const reviewWarning = computed(() => {
  const s = activeSession.value
  return !!s && s.status === 'pending_approval' && (s.defaults > 0 || s.forced)
})

async function approveSession() {
  const s = activeSession.value
  if (!s) return
  // подтверждение — только у сессии с признаками; без них утверждение без вопросов
  if (s.defaults > 0 || s.forced) {
    const ok = await confirmDialog.ask({
      header: 'Утвердить сессию',
      okLabel: 'Утвердить',
      message: `Кого: ${props.empName || '—'}\nСессия #${s.id} · цель «${goalLabel(s.goal)}»\n\n`
        + `Оценки выставлены не оценивающими: по норме грейда — ${s.defaults}`
        + (s.forced ? ' · сторона закрыта принудительно' : '') + '.\n'
        + 'Результат вступит в силу, а сессия попадёт в «Требует разбора» — '
        + 'администратор найдёт её в реестре и закроет разбор.\n\n'
        + 'Правки — только администратору.',
    })
    if (ok === null) return
  }
  busy.value = true
  try {
    await competenciesApi.approveSession(s.id)
    toast.add({ severity: 'success', summary: 'Сессия утверждена', life: 4000 })
    await Promise.all([loadActiveSession(), load()])
  } catch { /* raise уже показал ошибку */ } finally { busy.value = false }
}

/** возврат на доработку утверждающим/админом — общий диалог (стороны + комментарий);
 *  администратору рядом со стороной видны назначенные исполнители */
const returnVisible = ref(false)
const returnExecutors = computed<Record<string, string[]>>(() => {
  const out: Record<string, string[]> = {}
  if (!isAdmin.value) return out
  for (const p of activeSession.value?.participants || []) {
    out[p.role === 'self' ? 'self' : `manager-${p.type_code}`] = p.assigned.map((a) => a.full_name)
  }
  return out
})
async function onReturned() { await Promise.all([loadActiveSession(), load()]) }

/** аннулирование активной сессии: выборка — ровно эта сессия; после — карточка и
 *  история перечитываются (активная исчезает, в истории появляется «аннулирована») */
const annulVisible = ref(false)
const annulSelection = ref<{ ids: number[] }>({ ids: [] })
function openAnnulSession() {
  if (!activeSession.value) return
  annulSelection.value = { ids: [activeSession.value.id] }
  annulVisible.value = true
}
async function onAnnulled() {
  await Promise.all([loadActiveSession(), load()])
}

/** продление дедлайна активной сессии: выборка — ровно эта сессия; после —
 *  плашка и дедлайн перечитываются */
const extendVisible = ref(false)
const extendSelection = ref<{ ids: number[] }>({ ids: [] })
function openExtendDeadline() {
  if (!activeSession.value) return
  extendSelection.value = { ids: [activeSession.value.id] }
  extendVisible.value = true
}
async function onExtended() {
  // как у аннулирования: плашка (сессия) и таблица истории (там колонка дедлайна)
  await Promise.all([loadActiveSession(), load()])
}

/** ответственные сессии (change assessment-session-responsibles): та же модалка,
 *  что в реестре; после правки состава плашка и история перечитываются */
const respVisible = ref(false)
function openResponsibles() {
  if (!activeSession.value) return
  respVisible.value = true
}
async function onResponsiblesChanged() {
  await Promise.all([loadActiveSession(), load()])
}

/** решение по стороне под угрозой (change competency-assessor-exception): право —
 *  управление матрицами (шире роли админа); awaiting_decision приходит только
 *  держателю этого права — исполнитель активен, но право роли потерял, разрешения нет */
const canDecide = computed(() => auth.can('ROLE_U_COMPETENCY_MATRIX'))
const decisionSides = computed<SessionSide[]>(() =>
  managerSides.value.filter((sd) => sd.awaiting_decision === true))
/** все стороны под угрозой ждут решения — тег называет решение, а не замену */
const awaitingOnly = computed(() =>
  decisionSides.value.length > 0
  && decisionSides.value.length === (activeSession.value?.needs_replacement_types?.length || 0))
/** имя исполнителя стороны: держателю права матриц приходит acting_name, админу
 *  дублируем из responsibles (первый — действующий) */
function actingNameOf(sd: SessionSide | null): string {
  return sd?.acting_name || sd?.responsibles?.[0]?.full_name || '—'
}
const permVisible = ref(false)
const permMode = ref<'grant' | 'revoke'>('grant')
const permSide = ref<SessionSide | null>(null)
function openGrant(sd: SessionSide) {
  permMode.value = 'grant'
  permSide.value = sd
  permVisible.value = true
}
function openRevoke(sd: SessionSide) {
  permMode.value = 'revoke'
  permSide.value = sd
  permVisible.value = true
}
async function onPermissionDecided() {
  await Promise.all([loadActiveSession(), load()])
  window.dispatchEvent(new Event('prtool:refresh-unread'))
}

/** история продлений в подсказке плашки: запись — дата → дата, причина, кто и когда;
 *  короткие строки — даты не рвутся посередине */
function extensionTip(): string {
  return (activeSession.value?.deadline_history || []).map((h) =>
    `${h.from} → ${h.to}\n${h.reason}\n${h.by} · ${h.at.slice(0, 10).split('-').reverse().join('.')}`
  ).join('\n\n')
}

/** подсказка метки повторного подтверждения (приказ 22.12, order:15–20): кто, когда
 *  и по какой причине снято подтверждение — прошедшим временем, а не «исключён» без
 *  контекста; у старых записей актёра и причины нет — дата и имя остаются. Каждая
 *  строка «метка: значение», блоки — через пустую строку (заказчик 23.12: «это должно
 *  быть по идее с новой строки… желательно даже через одну строку»); переносы
 *  показывает .p-tooltip (white-space: pre-line, App.vue) */
function reconfirmationTip(sd: SessionSide): string {
  const rec = sd.reconfirmation!
  const when = new Date(rec.at).toLocaleString('ru')
  const lines = [
    'Требует повторного подтверждения',
    '',
    `Кто: ${rec.employee_name} — подтверждение этой стороны снято`,
    `Когда и кем: ${when}${rec.by_name ? ` · ${rec.by_name}` : ''}`,
  ]
  if (rec.reason_text) lines.push(`Причина: ${rec.reason_text}`)
  lines.push('', 'Оценки сохранены — сторону нужно подтвердить заново')
  return lines.join('\n')
}

/** назначенное мне утверждение по этому сотруднику (kind assessment-approval) */
const approvalHere = ref(false)
/** утверждающий по заданию либо админ (бэк: «утвердить вправе утверждающий
 *  или администратор»; без утверждающего задание не создаётся) */
const canApprove = computed(() => approvalHere.value || auth.me?.role === 'admin')

/** запуск ассесмента: модалка выбора цели (объект действия + дедлайн по цели) */
const startVisible = ref(false)
const startGoal = ref('regular')
/** варианты цели и срок — из словаря API (тот же список, которым валидируется запуск):
 *  срок короче планового — в подписи варианта */
const { goals: sessionGoals } = useSessionGoals()
const GOAL_OPTIONS = computed(() => sessionGoals.value.map((g) => ({
  label: capFirst(g.label)
    + (g.deadline_days < plannedDays.value ? ` (${g.deadline_days} ${daysWord(g.deadline_days)})` : ''),
  value: g.code,
})))
const plannedDays = computed(() =>
  sessionGoals.value.find((g) => g.code === 'regular')?.deadline_days ?? 90)
const goalDeadlineHint = computed(() => {
  const days = sessionGoals.value.find((g) => g.code === startGoal.value)?.deadline_days
  return days != null ? `${days} ${daysWord(days)}` : 'по умолчанию'
})
function capFirst(text: string): string {
  return text ? text[0]!.toUpperCase() + text.slice(1) : text
}

/** диалог запуска: почему запуск недоступен (одно правило с фильтром
 *  списка сотрудников) и *  причина исключения администратора при минимальном периоде */
const launchBlock = ref<{ kind: string; message: string } | null>(null)
const startReason = ref('')
/** «Запустить» недоступна: не админу — при любой причине; админу — если некому
 *  оценивать или мин-период не объяснён причиной (активную сессию — в работе или
 *  на утверждении — админ решает через конфликт: оповестить / закрыть) */
const launchBlocked = computed(() => {
  const kind = launchBlock.value?.kind
  if (!kind) return false
  if (!isAdmin.value) return true
  if (kind === 'no_executors') return true
  return kind === 'min_period' && !startReason.value.trim()
})

/** утверждающий в диалоге запуска: кандидаты — цепочка руководителей по правилу
 *  бэка, первый стоит по умолчанию; цепочка пуста — утверждает администратор */
const approverOptions = ref<{ label: string; value: number }[]>([])
const defaultApprover = ref<number | null>(null)
const startApprover = ref<number | null>(null)
/** кандидаты запрошены (пустой список ≠ «ещё не загрузилось») */
const startApproverChecked = ref(false)
const defaultApproverLabel = computed(() =>
  approverOptions.value.find((o) => o.value === defaultApprover.value)?.label || '')

async function startAssessment() {
  startGoal.value = 'regular'
  approverOptions.value = []
  startApprover.value = defaultApprover.value = null
  startApproverChecked.value = false
  startReason.value = ''
  launchBlock.value = null
  startVisible.value = true
  try {
    const c = await competenciesApi.launchInfo(Number(props.employeeId))
    launchBlock.value = c.block
    approverOptions.value = c.candidates.map((x) => (
      { label: `${x.full_name} — ${x.reason}`, value: x.user_id }))
    startApprover.value = defaultApprover.value = c.default_user_id
  } catch { /* сведения не критичны: гейты и утверждающего применит бэк */ }
  startApproverChecked.value = true
}

async function confirmStart() {
  busy.value = true
  try {
    // администратор обходит мин-период с причиной исключения (гейт запуска):
    // её вводит сам — причина попадает в аудит запуска
    const reason = auth.me?.role === 'admin' ? startReason.value.trim() : ''
    const sess = await startOrResolve(reason)
    if ((sess as { launched?: boolean }).launched === false) {
      // «оповестить» — выполненное действие без запуска, не ошибка
      const onApproval = (sess as { status?: string }).status === 'pending_approval'
      startVisible.value = false
      toast.add({ severity: 'success', life: 6000,
        summary: onApproval ? 'Утверждающий оповещён: сессия ждёт утверждения'
                            : 'Сотрудник и руководитель оповещены о незавершённом ассесменте',
        detail: `Новая сессия не запущена — прежняя остаётся ${onApproval ? 'на утверждении' : 'в работе'}` })
      window.dispatchEvent(new Event('prtool:refresh-unread'))
      return
    }
    activeSession.value = { id: sess.id, goal: sess.goal, deadline: sess.deadline,
      status: 'open', sides: (sess as any).sides || [],
      defaults: 0, forced: false, approver_user_id: null }
    startVisible.value = false
    // перечитываем и сессию: ответ создания не несёт полноту по этапам (v3)
    await Promise.all([loadActiveSession(), load()])
    toast.add({ severity: 'success', summary: `Сессия #${sess.id} запущена — задания разосланы`, life: 4000 })
    window.dispatchEvent(new Event('prtool:refresh-unread'))
  } catch { /* raise уже показал ошибку */ } finally { busy.value = false }
}

/** запуск с разрешением конфликта активной сессии (change 5): админ выбирает
 *  оповестить (в работе — сотрудника и рукля, на утверждении — утверждающего) /
 *  принудительно завершить прежнюю; не-админ — отказ */
async function startOrResolve(reason: string) {
  // утверждающий из диалога (null — не задан: бэк применит правило)
  const launch = (conflictResolution?: 'notify' | 'force_close') =>
    competenciesApi.createSession(Number(props.employeeId), startGoal.value, reason,
      { approverUserId: startApprover.value, conflictResolution })
  try {
    return await launch()
  } catch (e) {
    const msg = errMsg(e)
    if (!msg.includes('conflict_resolution') || auth.me?.role !== 'admin') throw e
    const onApproval = msg.includes('на утверждении')
    const choice = await confirmDialog.ask({
      header: onApproval ? 'Сессия на утверждении уже есть' : 'Открытая сессия уже есть',
      message: `${msg.split(';')[0]}\n\n` + (onApproval
        ? 'Утверждающему уйдёт напоминание, либо прежняя сессия будет закрыта без '
          + 'утверждения и запустится новая.'
        : 'Сотруднику и руководителю уйдёт уведомление, '
          + 'либо прежняя сессия закроется по нормам грейда и запустится новая.'),
      choices: [
        { label: onApproval ? 'Напомнить утверждающему' : 'Оповестить о хвосте', value: 'notify' },
        { label: 'Завершить прежнюю и запустить', value: 'force_close' },
      ],
      okLabel: 'Применить',
    })
    if (choice === null) throw e
    return await launch(choice as 'notify' | 'force_close')
  }
}

/** запуск доступен держателям права разметки (не самому сотруднику): гейты —
 *  открытая сессия, мин-период, назначенные ответственные — решает бэк */
const canStartAssessment = computed(() => !!props.perms.edit_marks && !props.perms.is_self)
const orgMarkHint = computed(() =>
  auth.me?.role === 'line-manager'
    ? 'Линейный руководитель размечает только soft-компетенции'
    : auth.me?.role === 'functional-manager'
      ? 'Функциональный руководитель размечает только hard-компетенции'
      : 'Подтвердить сторону вправе только её исполнитель')
/** селектор версий: 0 = последняя актуальная, иначе matrix_id версии */
const selectedMatrixId = ref(0)
/** предвыбор версии (спека «Предвыбор схемы в интерфейсах»): один раз за открытие
 *  сотрудника, после первой загрузки радара; ручной выбор отменяет — перезагрузки
 *  радара (сохранения формы) выбор пользователя не перекрывают */
const pendingPreselect = ref(true)
const versionOptions = ref<RadarVersion[]>([])
const STATUS_LABELS: Record<string, string> = {
  active: 'текущая', draft: 'черновик', ready: 'готова', deprecated: 'устаревшая', archived: 'архивная',
}
const radar = ref<RadarData | null>(null)
const matrixRows = ref<MatrixRow[]>([])
/** тип загруженных matrixRows: после смены вкладки строки прежнего типа в форме не
 *  показываются и не сохраняются, пока не придёт матрица выбранного */
const matrixType = ref('')
/** история — сессии-пары (v2) */
const sessions = ref<any[]>([])
/** сессии прочитаны хотя бы раз: до этого пустое состояние не рисуется — иначе при
 *  открытии карточки мелькает «Сессии ассесмента нет» с кнопкой запуска */
const sessionsLoaded = ref(false)
const markMode = ref(false)
const markDraft = ref<Record<number, string>>({})
const radarBig = ref(false)
const compareKeys = ref<string[]>([])
const sessionSeries = ref<any[]>([null, null])
/** системные значения сравниваемых сессий — полые точки на паутинке */
const sessionDefaults = ref<(boolean[] | null)[]>([null, null])
/** самооценка сравниваемых сессий — обе стороны каждой пары, до четырёх контуров
 *  (change competency-wave-followups) */
const sessionSelfSeries = ref<any[]>([null, null])
const sessionSelfDefaults = ref<(boolean[] | null)[]>([null, null])
/** итог соответствия в строке истории — подсказка колонки */
const RESULT_HINT = 'Итог соответствия — зачёт нормы грейда по пунктам: сколько пунктов '
  + 'зачтено из всех, по каждой стороне. Тот же расчёт, что в матрице соответствий сессии; '
  + 'у сессии без отметок итога нет.'
/** просмотр сессии: матрица соответствий */
const sessionViewVisible = ref(false)
const sessionView = ref<any>(null)
const sessionViewRows = ref<any[]>([])
const sessionViewCategories = ref<{ side: string; category: string; items: number
  failed: number; diff: number }[]>([])
const busy = ref(false)
/** выбранная категория детализации (чипы под радаром) */
const detailCat = ref<string | null>(null)
/** режим «требования следующей степени» — полигон нормы грейда N+1 */
const nextNormMode = ref(false)

const canHardDelete = computed(() => auth.can('ROLE_D_COMPETENCY_SESSION'))

/** опции селектора версий: 0 — текущая (последняя актуальная), далее — с меткой статуса */
const versionSelectOptions = computed(() => {
  const active = versionOptions.value.find((v) => v.status === 'active')
  return [
    { label: active ? `Текущая (v${active.version})` : 'Текущая', value: 0 },
    ...versionOptions.value.filter((v) => v.status !== 'active')
      .map((v) => ({ label: `v${v.version} — ${STATUS_LABELS[v.status] || v.status}`, value: v.matrix_id })),
  ]
})

/** бейдж выбранной версии схемы у вкладок и в подписи радара */
const currentVersionBadge = computed(() => {
  if (selectedMatrixId.value) {
    const v = versionOptions.value.find((x) => x.matrix_id === selectedMatrixId.value)
    return v ? `схема v${v.version}` : ''
  }
  const act = versionOptions.value.find((v) => v.status === 'active')
  return act ? `схема v${act.version}` : ''
})

/** человекочитаемое имя типа — заголовок вкладки реестра */
function typeTitle(code: string): string {
  return types.value.find((t) => t.code === code)?.title || code
}

/** средняя норма полигона (для сводки «Комментарии и инсайты») */
const avgNorm = computed(() => {
  const n = radar.value?.norm
  const vals = (Array.isArray(n) ? n : [n]).filter((v): v is number => v != null)
  return vals.length ? (vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(1) : '—'
})

/** категории с >1 пунктом — только им предлагается детализация (реш. спеки) */
const chipCats = computed(() => (radar.value?.categories || []).filter((c) => c.items.length > 1))
const detail = computed(() => radar.value?.categories?.find((c) => c.name === detailCat.value) || null)

/** серии сравниваемых сессий внутри детализации (по пунктам категории) */
function detailSession(n: 1 | 2): (number | null)[] | null {
  if (!detail.value || !sessionSeries.value[n - 1]) return null
  return detail.value.items.map((i) => ((i as Record<string, unknown>)[`session_${n}`] as number | null) ?? null)
}

function toggleDetail(name: string) {
  detailCat.value = detailCat.value === name ? null : name
}

/** клик по зоне подписи оси на самом радаре — тот же вход, что и чип; ось шлёт
 * каноническое имя, не-категории (одно-пунктовые оси) игнорируются */
function onAxisClick(name: string) {
  if (chipCats.value.some((c) => c.name === name)) toggleDetail(name)
}

/** следующая степень: грейд N+1 для просмотра норм без запуска ассесмента */
const nextGrade = computed(() => {
  if (!props.grade) return undefined
  const idx = props.gradeOptions.findIndex((g) => g.value === props.grade)
  return idx >= 0 ? props.gradeOptions[idx + 1]?.value : undefined
})
const normModes = computed(() => [
  { label: 'Моя степень', value: false },
  { label: `Следующая (${nextGrade.value})`, value: true },
])

const route = useRoute()
loadActiveSession()
onMounted(async () => {
  try { types.value = await competenciesApi.types() } catch { types.value = [] }
  // диплинк из задания/уведомления: ?type=<этап> выбирает вкладку типа;
  // уведомление об угрозе приходит с ?decision=<этап> (change
  // competency-assessor-exception) — им же и предвыбираем
  const deep = String(route.query.type || route.query.decision || '')
  kind.value = types.value.some((t) => t.code === deep) ? deep : (types.value[0]?.code || '')
  if (kind.value) await load()
  await applyRouteEdit()
})
watch(kind, (k) => {
  // ровно один активен: пустого состояния нет, дефолт — первый тип
  if (!k) { kind.value = types.value[0]?.code || ''; return }
  selectedMatrixId.value = 0
  // открытая форма перешла на другой этап — комментарий этого этапа в поле
  if (markMode.value) loadCommentDraft()
  load()
})
/** ?edit=1 — открыть форму разметки, но только если моя сторона в работе
 *  (иначе клик по ссылке ничего бы не делал, а блок сессии и так всё объясняет) */
async function applyRouteEdit() {
  if (route.query.edit === '1' && !markMode.value && mySideDraft.value) await openMarkForm()
}
// карточка реиспользуется при переходе /staff/9/comp → /staff/5/comp и по
// повторной ссылке с другим ?type: данные и deep link применяются заново
watch(() => [props.employeeId, route.query.type, route.query.edit], async (cur, old) => {
  if (old && cur[0] !== old[0]) {
    // смена сотрудника: селектор на актуальную, предвыбор считаем заново по его версиям
    selectedMatrixId.value = 0
    pendingPreselect.value = true
    await Promise.all([loadActiveSession(), load()])
  }
  const type = String(route.query.type || '')
  if (type && types.value.some((t) => t.code === type) && type !== kind.value) kind.value = type
  await applyRouteEdit()
})

/** норма чьего грейда рисуется полигоном (режим «следующая степень» — грейд N+1) */
function normGradeParam(): string | undefined {
  return nextNormMode.value && nextGrade.value ? nextGrade.value : undefined
}

/** смена версии в селекторе: график по выбранной версии, сравнения сбрасываются */
async function onVersionChange() {
  pendingPreselect.value = false
  compareKeys.value = []
  sessionSeries.value = [null, null]
  sessionDefaults.value = [null, null]
  sessionSelfSeries.value = [null, null]
  sessionSelfDefaults.value = [null, null]
  await loadRadar()
}

/** правило предвыбора (спека change 4): версия, по которой идёт разметка, —
 *  снапшот открытой сессии этого типа (в т.ч. устаревшая: хвост дозакрывают там);
 *  иначе у активной есть разметки — остаёмся на ней; иначе версия с последней
 *  завершённой оценкой (переходный период); разметок нет — активная */
function applyVersionPreselect(versions: typeof versionOptions.value) {
  const active = versions.find((v) => v.status === 'active')
  const inSession = versions.find((v) => activeSession.value?.matrix_ids?.includes(v.matrix_id))
  if (inSession && inSession.status !== 'active') {
    selectedMatrixId.value = inSession.matrix_id
    return
  }
  if (inSession || !active || active.latest_mark_date) {
    selectedMatrixId.value = 0
    return
  }
  const marked = versions
    .filter((v) => v.status !== 'active' && v.latest_mark_date)
    .sort((a, b) => (a.latest_mark_date! < b.latest_mark_date! ? 1 : -1))[0]
  selectedMatrixId.value = marked?.matrix_id || 0
}

async function loadRadar() {
  if (!kind.value) { radar.value = null; versionOptions.value = []; return }
  const type = kind.value
  // версии именно этого ответа: параллельная перезагрузка (watch типа) не подменит их
  let versions: typeof versionOptions.value = []
  try {
    const data = await competenciesApi.radar(props.employeeId, type,
      undefined, normGradeParam(), selectedMatrixId.value || undefined)
    // вкладка уже другая: опоздавший ответ прежнего типа не должен её затирать
    if (type !== kind.value) return
    radar.value = data
    // селектор и предвыбор — только по видимым сотрудникам версиям (активная
    // видна всегда; скрытые администратору отдаёт бэк — он правит ими в «Матрицах»):
    // change competency-wave-followups, спека «Флаг видимости версии»
    versionOptions.value = versions = (data?.versions || [])
      .filter((v) => v.is_visible || v.status === 'active')
  } catch {
    if (type !== kind.value) return
    radar.value = null; versionOptions.value = []
  }
  // предвыбор — только после первой загрузки радара сотрудника и его сессии
  if (pendingPreselect.value) {
    pendingPreselect.value = false
    await sessionLoad
    applyVersionPreselect(versions)
    // предвыбрана не активная: перечитываем её радар тем же путём, что ручной выбор
    if (selectedMatrixId.value) await onVersionChange()
  }
}

async function load() {
  const type = kind.value
  detailCat.value = null
  await loadRadar()
  // вкладка сменилась, пока грузился радар: её загружает уже другой вызов load()
  if (type !== kind.value) return
  try {
    const rows = await competenciesApi.matrix(props.employeeId, type)
    // вкладка сменилась, пока шла матрица: строки прежнего типа не подменяют новую
    if (type !== kind.value) return
    matrixRows.value = rows
    matrixType.value = type
    matrixRows.value.forEach((r) => {
      // предзаполнение: последняя разметка, при её отсутствии — уровень нормы
      // пункта (минимальный грейд, покрывающий норму; при отсутствии нормы в
      // матрице — уровень грейда сотрудника, как у системных отметок)
      const last = (props.perms.is_self ? r.self?.level : r.manager?.level) || ''
      const normLevel = (r as any).norm_level && props.gradeOptions.some((g) => g.value === (r as any).norm_level)
        ? (r as any).norm_level : ''
      const fallbackGrade = props.grade && props.gradeOptions.some((g) => g.value === props.grade)
        ? props.grade : ''
      markDraft.value[r.item_id] = last || normLevel || fallbackGrade
    })
  } catch { matrixRows.value = []; matrixType.value = type }
  await loadHistory()
  sessionsLoaded.value = true
  compareKeys.value = []
  sessionSeries.value = [null, null]
  sessionDefaults.value = [null, null]
  sessionSelfSeries.value = [null, null]
  sessionSelfDefaults.value = [null, null]
  // назначено ли мне утверждение сессии этого сотрудника (kind assessment-approval)
  try {
    const mine = await assignmentsApi.mine()
    approvalHere.value = mine.some((a) =>
      ['pending', 'notified'].includes(a.status)
      && a.kind === 'assessment-approval'
      && a.subject?.id === Number(props.employeeId))
  } catch { approvalHere.value = false }
}

function sessionKey(s: any): string { return String(s.id) }
/** подпись сравниваемой сессии в легенде — цель и дедлайн: ключ — просто id,
 *  номер в легенде ни о чём не говорит (было «Сессия 1 / 2») */
function sessionLabel(key?: string): string {
  if (!key) return ''
  const s = sessions.value.find((x) => sessionKey(x) === key)
  return s ? `${goalLabel(s.goal)} · до ${s.deadline}` : key
}
/** версии схем снапшота сессии (для истории пар) */
function sessionVersions(s: any): string[] {
  const byId = new Map(versionOptions.value.map((v) => [v.matrix_id, v.version]))
  const vs: number[] = []
  for (const mid of (s.matrix_ids || []) as number[]) {
    const v = byId.get(mid)
    if (v !== undefined && !vs.includes(v)) vs.push(v)
  }
  return vs.sort((a, b) => a - b).map((v) => `v${v}`)
}
function seriesColor(s: any): string {
  const idx = compareKeys.value.indexOf(sessionKey(s))
  return idx === 0 ? 'var(--t-violet)' : idx === 1 ? 'var(--t-teal)' : 'var(--t-text-faint)'
}
function sessionRowClass(data: any) {
  if (data.hidden) return 'row-hidden'
  return compareKeys.value.includes(sessionKey(data)) ? 'row-selected' : ''
}
function rowLevel(row: any): string {
  const lvl = row.manager?.level || row.self?.level
  return (lvl && row.descriptions?.[lvl]) || 'описания нет'
}

/** текущий уровень пункта (последняя разметка) — контекст у формы оценки */
function currentLevel(row: any): string {
  const lvl = props.perms.is_self
    ? (row.self?.level || row.manager?.level) : (row.manager?.level || row.self?.level)
  return lvl || '—'
}

/** вес текущего уровня пункта (для мини-шкалы 1–10) */
function currentWeight(row: any): number {
  return (props.perms.is_self
    ? (row.self?.weight ?? row.manager?.weight)
    : (row.manager?.weight ?? row.self?.weight)) ?? 0
}

async function toggleCompare(s: any) {
  const key = sessionKey(s)
  if (compareKeys.value.includes(key)) {
    compareKeys.value = compareKeys.value.filter((k) => k !== key)
  } else {
    if (compareKeys.value.length >= 2) return  // третья пара не выбирается
    compareKeys.value = [...compareKeys.value, key]
  }
  await refreshCompareSeries()
}

async function refreshCompareSeries() {
  if (!compareKeys.value.length) {
    sessionSeries.value = [null, null]
    sessionDefaults.value = [null, null]
    sessionSelfSeries.value = [null, null]
    sessionSelfDefaults.value = [null, null]
    return
  }
  const ids = compareKeys.value.map(Number)
  const r = await competenciesApi.radar(props.employeeId, kind.value, ids, normGradeParam(),
    selectedMatrixId.value || undefined)
  sessionSeries.value = [r.session_1 || null, r.session_2 || null]
  sessionDefaults.value = [r.session_1_default || null, r.session_2_default || null]
  // обе стороны каждой пары: самооценка — тем же цветом сессии, сплошной линией
  sessionSelfSeries.value = [r.session_1_self || null, r.session_2_self || null]
  sessionSelfDefaults.value = [r.session_1_self_default || null, r.session_2_self_default || null]
}

/** история сессий сотрудника; скрытые — только администратору с правом удаления сессий
 *  и только при включённом «показать скрытые» (бэк без права даёт 403) */
const showHidden = ref(false)
async function loadHistory() {
  try {
    sessions.value = await competenciesApi.sessions(props.employeeId, showHidden.value && canHardDelete.value)
  } catch { sessions.value = [] }
}

/** «Восстановить» у скрытой сессии: модалка с объектом действия → restore; сессия
 *  возвращается в историю, исполнители неподтверждённых сторон получают задания */
async function restoreSessionRow(s: any) {
  const ok = await confirmDialog.ask({
    header: `Восстановить сессию #${s.id}?`,
    message: `Кого: ${props.empName || '—'}\nСессия #${s.id} · цель «${goalLabel(s.goal)}»\n\n`
      + 'Сессия снова видна в истории и сравнениях; исполнители неподтверждённых сторон получат задания.',
    okLabel: 'Восстановить',
  })
  // ОК без выбора возвращает пустую строку, отмена — null (контракт useAppConfirm)
  if (ok === null) return
  try {
    await competenciesApi.restoreSession(s.id)
    toast.add({ severity: 'success', summary: `Сессия #${s.id} восстановлена`, life: 4000 })
    await loadHistory()
  } catch { /* raise уже показал ошибку */ }
}

async function saveMarks() {
  busy.value = true
  const assessorKind = props.perms.is_self ? 'self' : 'manager'
  try {
    let saved = 0
    for (const row of matrixRows.value) {
      const level = markDraft.value[row.item_id]
      if (!level) continue
      await competenciesApi.createMark({
        session_id: activeSession.value?.id,
        employee_id: Number(props.employeeId), item_id: row.item_id, level,
        assessor_kind: assessorKind,
      })
      saved++
    }
    // комментарий — тем же черновиком (пустой допустим: сторона ещё в работе)
    const commentOk = await saveComment()
    toast.add({ severity: 'success', life: 4000,
      summary: `Черновик сохранён (${saved} пунктов${commentOk && commentSaved.value ? ', комментарий' : ''})` })
    markMode.value = false
    await Promise.all([loadActiveSession(), load()])
  } catch {
    // raise уже показал ошибку — вторым каналом не дублируем (К14)
  } finally { busy.value = false }
}

async function downloadSession(s: any) {
  try {
    const blob = await competenciesApi.sessionXlsx(s.id)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `session-${s.id}.xlsx`
    a.click()
    URL.revokeObjectURL(url)
  } catch {
    // raise уже показал ошибку — вторым каналом не дублируем (К14)
  }
}

/** сравнение выбранных пар одним файлом (1–2 сессии) */
async function downloadCompare() {
  const ids = compareKeys.value.map(Number)
  if (!ids.length) return
  try {
    const blob = await competenciesApi.xlsxCompare(ids)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'sessions-compare.xlsx'
    a.click()
    URL.revokeObjectURL(url)
  } catch {
    // raise уже показал ошибку — вторым каналом не дублируем (К14)
  }
}

/** просмотр сессии: матрица соответствий (обе стороны против норм) */
async function openSessionView(s: any) {
  const body = await competenciesApi.sessionDetail(s.id)
  sessionView.value = s
  sessionViewRows.value = body.rows || []
  sessionViewCounts.value = body.counts ?? null
  sessionViewCategories.value = Object.entries(body.categories || {})
    .flatMap(([side, list]) => (list as any[]).map((c) => ({ side, ...c })))
  sessionViewVisible.value = true
}

/** счётчики полноты сторон сессии (API counts): «15/20 пользователем, 5/20 по норме» */
const sessionViewCounts = ref<Awaited<ReturnType<typeof competenciesApi.sessionDetail>>['counts'] | null>(null)
function countsText(side: 'self' | 'manager'): string {
  const c = sessionViewCounts.value?.[side]
  if (!c) return '—'
  return `${c.user}/${c.total} пользователем` + (c.system ? `, ${c.system}/${c.total} по норме` : '')
}

/** скрытие/удаление — с причиной (Ф6): выбор soft/hard прежним confirm, причина —
 *  в окне ReasonDialog; raise уже тостит ошибки — вторым каналом не дублируем (К14) */
const deleteVisible = ref(false)
const deleteTarget = ref<any>(null)
const deleteHard = ref(false)

async function deleteSessionRow(s: any) {
  const mode = await confirmDialog.ask({
    header: `Удалить сессию #${s.id} (${goalLabel(s.goal)})?`,
    message: 'Скрытая сессия исчезает из истории и сравнений; восстановить может админ.',
    choices: [
      { label: 'Скрыть (soft)', value: 'soft' },
      ...(canHardDelete.value ? [{ label: 'Удалить навсегда', value: 'hard' }] : []),
    ],
    okLabel: 'Дальше — причина',
    danger: true,
  })
  if (mode === null) return
  deleteTarget.value = s
  deleteHard.value = mode === 'hard'
  deleteVisible.value = true
}

async function confirmDeleteSession({ reason, comment }: { reason: string; comment: string }) {
  if (!deleteTarget.value) return
  busy.value = true
  try {
    await competenciesApi.deleteSession(deleteTarget.value.id, deleteHard.value, reason, comment)
    deleteVisible.value = false
    toast.add({ severity: 'success', summary: deleteHard.value ? 'Удалено навсегда' : 'Скрыто (soft delete)', life: 4000 })
    await load()
  } finally { busy.value = false }
}
</script>

<style scoped>
.show-hidden { display: inline-flex; gap: 8px; align-items: center; font-size: 0.85rem; }
/* скрытая сессия (режим «показать скрытые») — приглушена, одно действие «Восстановить» */
:deep(tr.row-hidden) { opacity: 0.55; }
.result { font-size: 0.82rem; line-height: 1.35; }
.col-head { display: inline-flex; align-items: center; gap: 6px; }
.session-card { border: 1px solid var(--t-border); border-radius: 10px; padding: 8px 12px;
  margin: 10px 0; background: var(--t-surface-alt-2); display: grid;
  grid-template-columns: minmax(0, 1fr) auto; column-gap: 20px; row-gap: 8px;
  align-items: start; }
/* строки блока — слева; на узком экране (ниже) колонка действий уходит под них */
.sc-body { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
/* действия — узкой колонкой справа, столбиком во всю её ширину: мисклик по
   «Аннулировать» отсечён и расстоянием, и отделителем */
.sc-side { display: flex; flex-direction: column; gap: 8px; align-self: stretch;
  min-width: 156px; padding-left: 16px; border-left: 1px solid var(--t-border); }
.sc-side :deep(.p-button) { width: 100%; justify-content: center; margin: 0; }
.sc-side-danger { margin-top: 6px; padding-top: 10px; border-top: 1px dashed var(--t-border-strong); }
.mark-form { grid-column: 1 / -1; }
.sc-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.sc-head { font-size: 0.92rem; }
.sc-actions { margin-left: auto; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.sc-label { min-width: 96px; color: var(--t-text-subtle); font-size: 0.85rem; }
.sc-stage { display: inline-flex; align-items: center; gap: 5px; padding: 2px 10px;
  border: 1px solid var(--t-border-strong); border-radius: 14px; background: var(--t-surface); font-size: 0.82rem;
  color: inherit; font-family: inherit; line-height: inherit; }
.sc-stage b { font-weight: 600; }
.sc-click { cursor: pointer; }
.sc-click:hover { border-color: var(--t-primary); }
.sc-group { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.sc-note { font-size: 0.82rem; color: var(--t-warn); }
/* блок решения (change competency-assessor-exception): строка на каждую сторону
   под угрозой; подсветка по диплинку из уведомления — вспышка и лёгкий тёплый фон */
.decision-block { flex-direction: column; align-items: stretch; gap: 6px; }
.decision-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  padding: 4px 8px; border-radius: 8px; }
.decision-highlight { animation: decision-flash 2.5s ease-out; background: var(--t-warn-tint-2); }
@keyframes decision-flash {
  0% { background: var(--t-warn-band); }
  55% { background: var(--t-warn-band); }
  100% { background: var(--t-warn-tint-2); }
}
/* форма разметки — внутри блока сессии */
.mark-form { border-top: 1px solid var(--t-border); margin-top: 4px; padding: 10px 12px;
  background: var(--t-surface); border-radius: 8px; }
.mark-form-head { display: flex; flex-direction: column; gap: 2px; margin-bottom: 8px; }
/* модальное окно полноты */
.cmp h4 { margin: 8px 0 4px; }
.cmp ul { margin: 0; padding-left: 18px; }
.cmp-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.cmp-missing li { color: var(--t-warn); }
.sc-ok { color: var(--t-success); }
.sc-mgr { display: inline-flex; align-items: center; gap: 3px; color: var(--t-primary);
  text-decoration: none; font-size: 0.8rem; }
.sc-mgr:hover { color: var(--t-primary-strong); }
.sc-mgr .mgr-role { color: var(--t-text-subtle); }
.sc-missing { color: var(--t-warn); font-size: 0.72rem; }
.mark-saved { flex-shrink: 0; font-size: 0.85rem; }
.mark-actions { display: flex; gap: 10px; margin-top: 10px; }
/* комментарий к этапу в форме разметки */
.mark-comment { display: flex; flex-direction: column; gap: 4px; max-width: 620px;
  margin-top: 10px; font-size: 0.85rem; }
.mark-comment-label { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.req { color: var(--t-danger); }
.cmp-comments { margin: 0; padding-left: 18px; }
.cmp-comments li { margin-bottom: 4px; white-space: pre-wrap; }
.return-form { display: flex; flex-direction: column; gap: 10px; }
.return-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
.kv { display: flex; justify-content: space-between; gap: 10px; font-size: 0.9rem; }
.mark-current-wrap { min-width: 150px; display: inline-flex; align-items: center; gap: 6px; }
.current-bar { display: inline-flex; gap: 1px; }
.current-bar .tick { width: 5px; height: 12px; border-radius: 1px;
  background: var(--t-surface-sunken); display: inline-block; }
.current-bar .tick.on { background: var(--t-primary-solid); }
.current-bar .tick.norm { outline: 2px solid var(--t-warn-bright); outline-offset: 0; }
.w100 { width: 100%; box-sizing: border-box; }
.comp-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; flex-wrap: wrap; gap: 10px; }
.kind-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.version-select { min-width: 12rem; }
.info-ico { cursor: help; margin-left: 8px; font-size: 0.9rem; }
/* построчная сетка; графики в одну строку: холсты одинаковой высоты, стартуют
   на одном Y → легенды внизу в одну линию, ничего не прыгает при кликах */
.charts-row { display: flex; gap: 14px; align-items: stretch; }
.comp-radar { position: relative; flex: 0 0 44%; min-width: 440px; }
.comp-detail { min-width: 0; flex: 1 1 0; }
.radar-toolbar { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; flex-wrap: wrap; }
.radar-tools { display: flex; align-items: center; gap: 8px; }
.cat-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 4px 0 8px; }
.chips-hint { margin-right: 2px; }
.cat-chip { border: 1px solid var(--t-border-strong); background: var(--t-surface);
  border-radius: 14px; padding: 2px 10px; font-size: 0.8rem; cursor: pointer; }
.cat-chip:hover { border-color: var(--t-primary); }
.cat-chip.active { background: var(--t-primary-solid); border-color: var(--t-primary); color: var(--t-on-color); }
.chip-count { opacity: 0.7; margin-left: 5px; font-size: 0.72rem; }
.comp-insights { margin-top: 4px; }
.comp-insights h2 { margin: 6px 0; }
.mark-form-head { display: flex; gap: 12px; margin-bottom: 8px; }
.mark-table { max-width: 620px; }
.mark-row { display: flex; align-items: center; gap: 12px; padding: 4px 0; }
.mark-name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mark-select { width: 200px; flex-shrink: 0; }
.view-table { max-height: 420px; overflow-y: auto; }
.view-row { display: grid; grid-template-columns: 1fr 130px 130px 60px; gap: 10px;
  align-items: center; padding: 3px 0; border-bottom: 1px solid var(--t-border); }
.view-head { border-bottom: 1px solid var(--t-border); }
.sys-mark { display: block; color: var(--t-warn); font-size: 11px; line-height: 1.3; white-space: nowrap; }
.ok { color: var(--t-success); }
.bad { color: var(--t-danger); }
.acts { display: flex; gap: 10px; }
.act { cursor: pointer; color: var(--t-primary); }
.act:hover { color: var(--t-primary-strong); }
.act.danger { color: var(--t-danger); }
.small { font-size: 0.78rem; }
/* строки истории — в одну строку: версии, даты и статусы не переносятся */
.history-table :deep(td) { white-space: nowrap; }
.annul-reason { margin-left: 6px; }
@media (max-width: 1000px) {
  .charts-row { flex-direction: column; }
  .comp-radar { min-width: 0; }
}
/* узкий экран: блок сессии в одну колонку, действия — строкой под строками
   блока; «Аннулировать» держится отдельно, у правого края */
@media (max-width: 760px) {
  .session-card { grid-template-columns: minmax(0, 1fr); }
  .sc-side { flex-direction: row; flex-wrap: wrap; padding-left: 0; border-left: 0; }
  .sc-side :deep(.p-button) { width: auto; }
  .sc-side-danger { margin: 0 0 0 auto; padding-top: 0; border-top: 0; }
}
/* узкий экран (openspec: adaptive-layout): «вид» сессии — колонки уровней уже,
   пункт сжимается с обрезкой; строка не распирает диалог и страницу */
@media (max-width: 800px) {
  .view-row { grid-template-columns: minmax(0, 1fr) 76px 76px 44px; }
}
</style>
