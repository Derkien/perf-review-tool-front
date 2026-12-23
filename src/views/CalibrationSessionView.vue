<template>
  <div class="page">
    <div v-if="!session && loading" class="muted" data-testid="calibration-session-loading">
      Загрузка сессии…</div>
    <!-- битая или чужая ссылка (404/403): причина уже в общем канале ошибок, здесь —
         что делать дальше (К5: пустое состояние называет выход) -->
    <Message v-else-if="!session" severity="warn" :closable="false" data-testid="calibration-session-missing">
      Сессия не найдена или вы не её участник.
      <RouterLink to="/calibration" class="ulink">К списку калибровок</RouterLink>
    </Message>
    <template v-if="session">
      <!-- шапка: статус, дата, ведущий, состав; «Переходы» — окном за правом аудита -->
      <div class="head">
        <h1 style="margin:0">{{ session.title }}</h1>
        <Tag :value="CALIB_STATUS_LABELS[session.status] || session.status"
             :severity="CALIB_STATUS_SEVERITY[session.status] || 'secondary'"
             data-testid="calibration-session-status" />
        <EntityTransitionsLink small testid="calibration-session-transitions-link"
                               :to="{ entityType: 'calibration_session', entityId: session.id }" />
        <div style="flex:1"></div>
        <!-- действия роли значками с подписью (4.1); право/роль раньше запроса (Ф2) -->
        <template v-if="isHost">
          <Button v-if="session.status === 'in_progress'" icon="pi pi-hourglass"
                  label="Завершить обсуждение" severity="secondary" size="small"
                  data-testid="calibration-end-discussion" @click="endDiscussion" />
          <Button v-if="session.status === 'finalizing'" icon="pi pi-check"
                  label="Завершить" severity="success" size="small"
                  v-tooltip.top="'Завершить можно, когда все финалы зафиксированы'"
                  data-testid="calibration-close" @click="closeDlg = true" />
          <Button v-if="session.status !== 'closed' && session.status !== 'cancelled'"
                  icon="pi pi-ban" label="Отменить" severity="danger" size="small" outlined
                  data-testid="calibration-cancel" @click="cancelDlg = true" />
          <Select v-model="newHost" :options="participantOptions" option-label="name"
                  option-value="user_id" placeholder="Передать ведущему" size="small"
                  data-testid="calibration-transfer-host" @change="transferHost" />
        </template>
      </div>
      <div class="meta muted small" data-testid="calibration-session-meta">
        <span v-if="session.scheduled_at">Дата: <b>{{ scheduledAtLabel(session.scheduled_at) }}</b></span>
        <span>Ведущий: <b>{{ session.host || '—' }}</b></span>
        <span>Цикл: <b>#{{ session.cycle_id }}</b></span>
        <span v-if="session.draft_id">Черновик: <b>#{{ session.draft_id }}</b></span>
        <!-- состав со ссылками (К.5): известен employee_id — карточка сотрудника
             в соседней вкладке, из работы не уводит -->
        <span>Участники ({{ session.participants.length }}):
          <template v-for="(p, i) in session.participants" :key="p.user_id">
            <a v-if="p.employee_id" :href="staffHref(router, p.employee_id)" target="_blank"
               rel="noopener" class="ulink"
               :data-testid="`calibration-part-staff-${p.user_id}`">{{ p.name || `#${p.user_id}` }}</a>
            <b v-else>{{ p.name || `#${p.user_id}` }}</b><span v-if="i < session.participants.length - 1">, </span>
          </template>
        </span>
      </div>

      <Message v-if="session.status === 'scheduled'" severity="info" :sticky="true"
               data-testid="calibration-scheduled-note">
        Сессия откроется сама в назначенные дату и время — пакеты сотрудников появятся тогда.
        Сейчас видно дату и состав.
      </Message>
      <Message v-if="session.status === 'closed'" severity="success" :sticky="true"
               data-testid="calibration-closed-note">
        Сессия завершена {{ session.closed_at ? new Date(session.closed_at).toLocaleString('ru') : '' }} —
        {{ session.close_summary || 'финалы перенесены в раздел «Решения»' }}
      </Message>
      <Message v-if="session.status === 'cancelled'" severity="warn" :sticky="true">
        Сессия отменена — результаты не переносятся в решения.
      </Message>
      <Message v-if="session.status === 'finalizing' && isHost" severity="warn" :sticky="true"
               data-testid="calibration-finalizing-note">
        Идут «Итоги»: финалы фиксируют line-руководители сотрудников
        (чужие — держатель права фиксации). Незафиксировано: <b>{{ unfixed.length }}</b>.
      </Message>

      <!-- вкладки в адресе (?tab=): сессия / результаты / аналитика — Т1:
           одна таблица на вкладку -->
      <Tabs :value="activeTab" lazy data-testid="calibration-session-tabs" @update:value="goTab">
        <TabList>
          <Tab value="session" data-testid="tab-session">Сессия</Tab>
          <Tab v-if="canResults" value="results" data-testid="tab-results">Результаты</Tab>
          <Tab v-if="canAnalytics" value="analytics" data-testid="tab-analytics">Аналитика</Tab>
        </TabList>
        <TabPanels>
          <TabPanel value="session">
            <!-- «Запланирована»: только дата и состав (решение заказчика) — очереди
                 и пакетов до открытия нет -->
            <template v-if="session.status === 'scheduled'">
              <AppTable :value="session.items" size="small" row-key="item_id"
                        table-testid="calibration-scheduled-items" striped-rows
                        filters-exempt="состав запланированной сессии: только сотрудник и грейд, фильтровать не о чем"
                        attention-exempt="состав: список участников запланированной сессии, работы в нём нет"
                        empty-text="В сессии нет сотрудников">
                <Column field="employee" header="Сотрудник" style="min-width: 220px">
                  <template #body="{ data: it }">
                    <RouterLink :to="`/staff/${it.employee_id}`" class="ulink">{{ it.employee }}</RouterLink>
                  </template>
                </Column>
                <Column field="grade" header="Грейд" style="width: 140px" />
              </AppTable>
            </template>

            <!-- master-detail (редизайн по приказу 22.12 «упаковывай всё»): слева
                 узкая очередь без горизонтальной ловушки, справа — пакет с табами
                 по сотруднику; навигация «← →» сверху. Референс — Outlook:
                 список сообщений + область чтения с вкладками. -->
            <template v-else>
              <div class="md-grid">
                <aside class="queue-col">
                  <!-- фильтры очереди — над списком (Т3: у списка свой блок);
                       поиск и голос уходят параметрами запроса (долг 2) -->
                  <div class="queue-filters">
                    <span class="f-search">
                      <i class="pi pi-search" />
                      <InputText v-model="fEmployee" placeholder="Поиск: сотрудник" size="small"
                                 class="w100" data-testid="calibration-queue-q"
                                 @input="debouncedQueue" />
                    </span>
                    <!-- перечислимое A–E — выбором (Т2/Ф3): мой голос по пункту -->
                    <Select v-model="fMyVote" :options="myVoteOptions" option-label="label"
                            option-value="value" placeholder="Мой голос" size="small" show-clear
                            class="f-field" data-testid="calibration-queue-my-vote"
                            @update:model-value="reloadQueue" />
                    <Select v-model="queueSort" :options="queueSortOptions" option-label="label"
                            option-value="value" placeholder="Порядок" size="small" show-clear
                            class="f-field" data-testid="calibration-queue-sort"
                            @update:model-value="reloadQueue" />
                  </div>
                  <!-- «Итоги»: незафиксированные — плашкой с числом (Т9) -->
                  <FilterChips v-model="queueChips" :options="queueChipOptions" multiple
                               aria-label="Быстрые фильтры очереди"
                               testid="calibration-queue-chip"
                               @update:model-value="reloadQueue" />
                  <ul class="queue-list" data-testid="calibration-queue">
                    <li v-for="it in queueRows" :key="it.item_id"
                        :class="{ active: currentItem?.item_id === it.item_id }">
                      <button type="button" class="q-row"
                              @click="openPack(it)">
                        <span class="q-line1">
                          <b class="q-name">{{ it.employee }}</b>
                          <b v-if="it.my_vote" class="q-vote"
                             :style="{ color: letterColor(it.my_vote) }">{{ it.my_vote }}</b>
                          <span v-else class="q-vote muted">—</span>
                        </span>
                        <span class="q-line2 muted small">
                          {{ it.grade || '—' }}
                          <Tag :value="CALIB_ITEM_STATUS_LABELS[it.status] || it.status"
                               :severity="ITEM_SEVERITY[it.status] || 'secondary'"
                               :data-testid="`calibration-item-status-${it.item_id}`" />
                        </span>
                      </button>
                      <!-- строка выбирает сотрудника (master-detail), действие —
                           значком (Т4): оба открывают пакет -->
                      <Button icon="pi pi-folder-open" text rounded size="small"
                              severity="secondary" aria-label="Открыть пакет"
                              v-tooltip.top="'Открыть пакет сотрудника'"
                              :data-testid="`calibration-open-pack-${it.item_id}`"
                              @click="openPack(it)" />
                    </li>
                    <li v-if="!queueRows.length && !queueLoading" class="muted small q-empty">
                      {{ fEmployee || fMyVote
                        ? 'Никого не нашлось — смягчите фильтры очереди.'
                        : queueChips.includes('unfixed')
                          ? 'Незафиксированных пунктов нет — снятие плашки «Без финала» покажет зафиксированные.'
                          : 'В сессии нет сотрудников' }}
                    </li>
                  </ul>
                  <div class="queue-foot muted small">
                    показано {{ queueRows.length }} из {{ queueTotal }}
                    <Button v-if="queueRows.length < queueTotal" label="Показать ещё"
                            text size="small" :loading="queueLoading"
                            data-testid="calibration-queue-more" @click="moreQueue" />
                  </div>
                </aside>

                <div class="detail-col">
                  <!-- навигация по очереди: «← →» и прогресс просмотра -->
                  <div class="queue-nav" data-testid="calibration-pack-nav">
                    <Button icon="pi pi-arrow-left" text rounded size="small" severity="secondary"
                            aria-label="Предыдущий" :disabled="packIndex <= 0"
                            data-testid="calibration-pack-prev" @click="nav(-1)" />
                    <span class="muted small">{{ packIndex + 1 }} из {{ queueRows.length }}</span>
                    <Button icon="pi pi-arrow-right" text rounded size="small" severity="secondary"
                            aria-label="Следующий"
                            :disabled="packIndex >= queueTotal - 1 || packIndex < 0"
                            data-testid="calibration-pack-next" @click="nav(1)" />
                    <span v-if="progressInfo" class="muted small" data-testid="calibration-progress">
                      просмотрено {{ progressInfo.viewed }} из {{ progressInfo.total }}</span>
                  </div>
                  <CalibrationSessionPack v-if="pack" :pack="pack" />
                  <div v-else class="pack muted">
                    Выберите сотрудника в очереди — справа откроется пакет.</div>

                  <!-- голос участника / вскрытие и предложение финала ведущему /
                       фиксация лидера — по статусу сессии и пункта -->
                  <Card data-testid="calibration-vote-card">
                    <template #title>Мой голос</template>
                    <template #content>
                      <!-- голосование — только в идущей сессии (сервер 409 на остальное) -->
                      <div v-if="canVoteNow" class="vote-row">
                        <SelectButton v-model="myVote" :options="LETTERS" :allow-empty="false"
                                      data-testid="calibration-vote-letter" />
                        <Textarea v-model="myComment" rows="2" auto-resize class="vote-comment"
                                  placeholder="Комментарий (опционально)"
                                  data-testid="calibration-vote-comment" />
                        <Button label="Проголосовать" :disabled="!myVote" :loading="busy"
                                data-testid="calibration-vote" @click="vote" />
                      </div>
                      <Message v-else-if="currentItem?.status === 'revealed'">
                        <!-- B4: вскрытые голоса с именами приходят всем участникам
                             в item.votes; смена голоса — с причиной, история в «Результатах» -->
                        <template v-if="currentItem.votes?.length">
                          <div v-for="v in currentItem.votes" :key="v.voter_user_id" class="kv">
                            <span>{{ v.voter }}</span><b :style="{ color: letterColor(v.letter) }">{{ v.letter }}</b>
                            <span class="muted">{{ v.comment }}</span>
                          </div>
                        </template>
                        <p v-else class="muted small" style="margin:0">Голоса вскрыты ведущим.</p>
                        <div v-if="session.status === 'in_progress' && isParticipant" class="revote-row">
                          <span class="muted">Передумали после вскрытия?</span>
                          <SelectButton v-model="revoteLetter" :options="LETTERS" :allow-empty="false"
                                        data-testid="calibration-revote-letter" />
                          <Textarea v-model="revoteComment" rows="2" auto-resize class="vote-comment"
                                    placeholder="Почему меняете решение (обязательно)"
                                    data-testid="calibration-revote-comment" />
                          <Button label="Изменить голос" size="small" severity="warn"
                                  :disabled="!revoteLetter || !revoteComment.trim()" :loading="busy"
                                  data-testid="calibration-revote" @click="revote" />
                        </div>
                      </Message>
                      <Message v-else-if="currentItem?.status === 'final'" severity="success">
                        Предложение ведущего:
                        <b>{{ letterWithFlag(currentItem.final_letter, currentItem.borderline_flag) }}</b>
                        — {{ currentItem.comment }}
                      </Message>
                      <Message v-else-if="currentItem?.status === 'fixed'" severity="success"
                               data-testid="calibration-fixed-note">
                        Финал зафиксирован: <b>{{ letterWithFlag(currentItem.fixed_letter, currentItem.fixed_flag) }}</b>
                        <template v-if="currentItem.fixed_by"> — {{ currentItem.fixed_by }}</template>
                        <template v-if="currentItem.fixed_comment"> — {{ currentItem.fixed_comment }}</template>
                      </Message>
                      <p v-else-if="session.status === 'scheduled'" class="muted small" style="margin:0">
                        Голосование откроется вместе с сессией.</p>

                      <!-- действия ведущего на пакете: вскрытие и предложение финала -->
                      <div v-if="isHost && canDiscuss" class="host-actions">
                        <Button v-if="currentItem?.status === 'pending'" icon="pi pi-eye"
                                label="Вскрыть голоса" severity="warn" size="small" :loading="busy"
                                data-testid="calibration-reveal" @click="reveal()" />
                        <template v-if="currentItem && currentItem.status !== 'fixed'">
                          <SelectButton v-model="finalLetter" :options="LETTERS" :allow-empty="false"
                                        data-testid="calibration-final-letter" />
                          <InputText v-model="finalBorderline" placeholder="Погран. метка: B-, C+…" size="small"
                                     data-testid="calibration-final-borderline" />
                          <Textarea v-model="finalComment" rows="2" auto-resize class="vote-comment"
                                    placeholder="Комментарий калибровки"
                                    data-testid="calibration-final-comment" />
                          <Button label="Предложить финал" :disabled="!finalLetter" :loading="busy"
                                  data-testid="calibration-finalize" @click="finalize" />
                        </template>
                      </div>

                      <!-- «Итоги»: фиксация лидером / держателем права — модалкой (4.2) -->
                      <div v-if="canFixHere" class="host-actions">
                        <Button icon="pi pi-lock" label="Зафиксировать финал" severity="success"
                                size="small" data-testid="calibration-fix-open" @click="openFix" />
                      </div>
                    </template>
                  </Card>
                </div>
              </div>
            </template>
          </TabPanel>

          <!-- результаты: голоса с именами и историей, фиксации с именем/временем (4.3) -->
          <TabPanel value="results">
            <AppTable v-if="results" :value="resultRows" size="small" row-key="item_id"
                      table-testid="calibration-results" striped-rows scrollable
                      attention-exempt="журнал: голоса и фиксации сессии — история, а не работа с нерешённым"
                      empty-text="Голосов ещё нет">
              <template #filters>
                <span class="f-search">
                  <i class="pi pi-search" />
                  <InputText v-model="fResultEmployee" placeholder="Поиск: сотрудник" size="small"
                             class="w100" data-testid="calibration-results-q" />
                </span>
                <Select v-model="fResultStatus" :options="itemStatusOptions" option-label="label"
                        option-value="value" placeholder="Статус пункта" size="small" show-clear
                        class="f-field" data-testid="calibration-results-status" />
              </template>
              <Column field="employee" header="Сотрудник" sortable style="min-width: 170px">
                <template #body="{ data: r }">
                  <RouterLink :to="`/staff/${r.employee_id}`" class="ulink">{{ r.employee }}</RouterLink>
                </template>
              </Column>
              <Column field="status" header="Статус" sortable style="width: 130px">
                <template #body="{ data: r }">
                  <Tag :value="CALIB_ITEM_STATUS_LABELS[r.status] || r.status"
                       :severity="ITEM_SEVERITY[r.status] || 'secondary'" />
                </template>
              </Column>
              <Column header="Предложение ведущего" style="width: 170px">
                <template #body="{ data: r }">
                  <template v-if="r.proposal.letter">
                    <b :style="{ color: letterColor(r.proposal.letter) }">{{ letterWithFlag(r.proposal.letter, r.proposal.flag) }}</b>
                    <div class="muted small wrap">{{ r.proposal.comment }}</div>
                  </template>
                  <span v-else class="muted">—</span>
                </template>
              </Column>
              <!-- составные колонки — без фильтра и сортировки (матрица Т2) -->
              <Column header="Голоса" style="min-width: 220px">
                <template #body="{ data: r }">
                  <div v-for="v in r.votes" :key="v.voter_user_id" class="votes-line">
                    <b :style="{ color: letterColor(v.letter) }">{{ v.letter }}</b>
                    {{ v.voter }} <span class="muted small">{{ v.comment }}</span>
                  </div>
                  <span v-if="!r.votes.length" class="muted">—</span>
                </template>
              </Column>
              <Column header="Смены после вскрытия" style="min-width: 200px">
                <template #body="{ data: r }">
                  <div v-for="(f, i) in flipsOf(r)" :key="i" class="votes-line">
                    {{ f.from }} → <b>{{ f.letter }}</b> {{ f.voter }}
                    <span class="muted small">{{ f.comment }} · {{ when(f.at) }}</span>
                  </div>
                  <span v-if="!flipsOf(r).length" class="muted">—</span>
                </template>
              </Column>
              <Column header="Фиксация" style="min-width: 200px">
                <template #body="{ data: r }">
                  <template v-if="r.fix.letter">
                    <b :style="{ color: letterColor(r.fix.letter) }">{{ letterWithFlag(r.fix.letter, r.fix.flag) }}</b>
                    <div class="muted small">{{ r.fix.by }} · {{ when(r.fix.at) }}</div>
                    <div class="muted small wrap">{{ r.fix.comment }}</div>
                  </template>
                  <span v-else class="muted">—</span>
                </template>
              </Column>
              <!-- история итоговой оценки (спека «Результаты и корректировки»):
                   предложения финала, фиксации и корректировки с причинами — из журнала
                   переходов; составная колонка — без фильтра и сортировки (матрица Т2) -->
              <Column header="История финала" style="min-width: 260px">
                <template #body="{ data: r }">
                  <div v-for="(h, i) in historyOf(r)" :key="h.key" class="votes-line wrap"
                       :data-testid="`calibration-history-${r.item_id}-${i}`">
                    {{ h.label }}:
                    <b :style="{ color: letterColor(h.letter) }">{{ h.letter }}</b>
                    {{ h.actor }}
                    <span class="muted small">· {{ when(h.at) }}<template v-if="h.reason"> · {{ h.reason }}</template></span>
                  </div>
                  <span v-if="!historyOf(r).length" class="muted">—</span>
                </template>
              </Column>
            </AppTable>
          </TabPanel>

          <!-- аналитика: как работала (П2), за правом, таблицей с фильтрами (Т2) -->
          <TabPanel value="analytics">
            <AppTable v-if="analytics" :value="filteredVoters" size="small"
                      table-testid="calibration-analytics" scrollable
                      attention-exempt="агрегат: сводка по голосующим сессии, действия по строкам не требуются">
              <template #filters>
                <span class="f-search">
                  <i class="pi pi-search" />
                  <InputText v-model="fVoter" placeholder="Поиск по голосующему" size="small" class="w100"
                             data-testid="calibration-voter-q" />
                </span>
                <Select v-if="groupOptions.length" v-model="fGroup" :options="groupOptions" show-clear
                        placeholder="Направление" size="small" class="f-field"
                        data-testid="calibration-group-filter" />
              </template>
              <Column field="voter" header="Голосующий" sortable />
              <Column field="voter_group" header="Направление" sortable />
              <Column field="votes" header="Голосов" sortable />
              <Column field="flips" header="Смен после вскрытия" sortable>
                <template #body="{ data: v }">
                  <Tag :value="String(v.flips)" :severity="v.flips > 0 ? 'warn' : 'success'" />
                </template>
              </Column>
              <Column field="own_avg" header="Средняя «своим»" sortable>
                <template #body="{ data: v }">{{ v.own_avg ?? '—' }}</template>
              </Column>
              <Column field="others_avg" header="Средняя «чужим»" sortable>
                <template #body="{ data: v }">{{ v.others_avg ?? '—' }}</template>
              </Column>
              <Column field="bias" header="Перекос" sortable>
                <template #body="{ data: v }">
                  <Tag v-if="v.bias != null" :value="(v.bias > 0 ? '+' : '') + v.bias"
                       :severity="Math.abs(v.bias) >= 0.8 ? 'danger' : Math.abs(v.bias) >= 0.4 ? 'warn' : 'success'"
                       v-tooltip.top="'Положительный перекос: своим ставит выше, чем чужим'" />
                  <span v-else class="muted">—</span>
                </template>
              </Column>
            </AppTable>
            <p class="muted small">Перекос ≥ 0.8 — подозрение на занижение «чужим» относительно «своих».</p>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </template>

    <!-- фиксация финала — модалка: буква, флаг, комментарий (4.2) -->
    <Dialog v-model:visible="fixDialog" modal header="Зафиксировать финал"
            :style="{ width: '460px', maxWidth: '94vw' }" data-testid="calibration-fix-dialog">
      <p v-if="currentItem" class="muted small" style="margin-top:0">
        {{ currentItem.employee }} · предложение ведущего:
        {{ letterWithFlag(currentItem.final_letter || '—', currentItem.borderline_flag) }}</p>
      <div class="fix-form">
        <label class="field">
          <span class="field-label">Итоговая буква</span>
          <SelectButton v-model="fixLetter" :options="LETTERS" :allow-empty="false"
                        data-testid="calibration-fix-letter" />
        </label>
        <label class="field">
          <span class="field-label">Пограничная метка</span>
          <InputText v-model="fixFlag" placeholder="например, B-" size="small"
                     data-testid="calibration-fix-flag" />
        </label>
        <label class="field">
          <span class="field-label">Комментарий</span>
          <Textarea v-model="fixComment" rows="2" auto-resize class="w100"
                    placeholder="обоснование итоговой оценки"
                    data-testid="calibration-fix-comment" />
        </label>
      </div>
      <template #footer>
        <Button label="Отмена" text severity="secondary" data-testid="calibration-fix-cancel"
                @click="fixDialog = false" />
        <Button icon="pi pi-lock" label="Зафиксировать" :disabled="!fixLetter" :loading="busy"
                data-testid="calibration-fix-apply" @click="applyFix" />
      </template>
    </Dialog>

    <!-- отмена и завершение сессии — с причиной (приказ 22.12, Ф6): пресет из
         справочника + комментарий, единое окно ReasonDialog -->
    <ReasonDialog v-model:visible="cancelDlg" dict-code="calibration-cancel-reason"
                  header="Отменить сессию?" confirm-label="Отменить сессию" :busy="busy"
                  test-id="calibration-cancel-reason-dialog" @confirm="doCancel">
      Сессия закроется без переноса финалов в решения: результаты не появятся в разделе
      «Решения». Причина останется в журнале сессии.
    </ReasonDialog>
    <ReasonDialog v-model:visible="closeDlg" dict-code="calibration-cancel-reason"
                  header="Завершить сессию?" confirm-label="Завершить" :busy="busy"
                  test-id="calibration-close-reason-dialog" @confirm="doClose">
      Финалы перенесутся в решения цикла, голосование и правки закроются. Причина
      останется в журнале сессии.
    </ReasonDialog>
  </div>
</template>

<script setup lang="ts">
import AppTable from '../components/AppTable.vue'
import CalibrationSessionPack from '../components/CalibrationSessionPack.vue'
import EntityTransitionsLink from '../components/EntityTransitionsLink.vue'
import FilterChips from '../components/FilterChips.vue'
import ReasonDialog from '../components/ReasonDialog.vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import Tab from 'primevue/tab'
import Tabs from 'primevue/tabs'
import TabList from 'primevue/tablist'
import TabPanel from 'primevue/tabpanel'
import TabPanels from 'primevue/tabpanels'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import { computed, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { calibrationApi } from '../api/endpoints'
import { useAuth } from '../stores/auth'
import { useToast } from 'primevue/usetoast'
import { usePageLabel } from '../composables/usePageLabel'
import { letterColor } from '../domain/gradeColors'
import { CALIB_ITEM_STATUS_LABELS, CALIB_STATUS_LABELS, CALIB_STATUS_SEVERITY,
         letterWithFlag, packView, scheduledAtLabel, staffHref } from '../domain/calibration'
import type { CalibAnalytics, CalibItemRow, CalibPackView, CalibProgress, CalibResults,
               CalibResultRow, CalibSessionDetail, CalibVoterStat } from '../domain/calibration'

const LETTERS = ['A', 'B', 'C', 'D', 'E']
const ITEM_SEVERITY: Record<string, string> = {
  pending: 'info', revealed: 'warn', final: 'success', fixed: 'success',
}

const route = useRoute()
const router = useRouter()
const auth = useAuth()
const toast = useToast()
const pageLabel = usePageLabel()

const session = ref<CalibSessionDetail | null>(null)
const loading = ref(true)
const pack = ref<CalibPackView | null>(null)
const currentItem = ref<CalibItemRow | null>(null)
const progressInfo = ref<CalibProgress | null>(null)
const myVote = ref<string | null>(null)
const myComment = ref('')
const revoteLetter = ref<string | null>(null)
const revoteComment = ref('')
const finalLetter = ref<string | null>(null)
const finalBorderline = ref('')
const finalComment = ref('')
const newHost = ref<number | null>(null)
const busy = ref(false)
const analytics = ref<CalibAnalytics | null>(null)
const results = ref<CalibResults | null>(null)

// --- вкладка в адресе (?tab=) ---
const activeTab = computed(() => {
  const t = route.query.tab
  return typeof t === 'string' ? t : 'session'
})
function goTab(tab: string | number) {
  void router.replace({ query: { ...route.query, tab: tab === 'session' ? undefined : tab } })
}

const isHost = computed(() =>
  auth.me?.id === session.value?.host_user_id || auth.can('ROLE_U_CALIBRATION_HOST_ANY'))
const isParticipant = computed(() =>
  !!session.value && session.value.participants.some((p) => p.user_id === auth.me?.id))
const canResults = computed(() =>
  isHost.value || auth.can('ROLE_V_CALIBRATION_ANY'))
const canAnalytics = computed(() => auth.can('ROLE_R_CALIBRATION_ANALYTICS'))
/** голос/вскрытие — пока идёт обсуждение */
const canDiscuss = computed(() =>
  session.value?.status === 'in_progress' || session.value?.status === 'finalizing')
const canVoteNow = computed(() =>
  session.value?.status === 'in_progress' && currentItem.value?.status === 'pending')
/** фиксация — только там, где сервер разрешил (item.can_fix: line-руководитель —
 *  участник или держатель права; Ф2: сервер знает точно, клиент не угадывает) */
const canFixHere = computed(() =>
  session.value?.status === 'finalizing'
  && currentItem.value?.status !== 'fixed'
  && currentItem.value?.can_fix === true)

const participantOptions = computed(() =>
  (session.value?.participants || []).map((p) => ({ user_id: p.user_id, name: p.name || `#${p.user_id}` })))

// --- очередь: серверная пагинация (долг 2, tasks 5.2) — фильтры и сортировка
//     уходят параметрами запроса, страница копится кнопкой «Показать ещё» ---
const QUEUE_PAGE_SIZE = 30
const queueRows = ref<CalibItemRow[]>([])
const queueTotal = ref(0)
const queuePage = ref(1)
const queueLoading = ref(false)
const fEmployee = ref('')
const fMyVote = ref<string | null>(null)
// Т12: «Без финала» нажата по умолчанию — зафиксированные пункты работы не требуют,
// видны по снятию плашки; порядок сессии не трогаем (повестка встречи, D1 — исключение)
const queueChips = ref<string[]>(['unfixed'])
const queueSort = ref<string | null>(null)
const queueSortOptions = [
  { value: null, label: 'По порядку сессии' },
  { value: 'employee', label: 'По сотруднику' },
  { value: 'grade', label: 'По грейду' },
  { value: 'status', label: 'По статусу' },
  { value: 'votes_count', label: 'По голосам' },
]

/** «Мой голос» — перечислимое: буква или «ещё не голосовал» (None → 'none') */
const myVoteOptions = [
  ...LETTERS.map((letter) => ({ value: letter, label: letter })),
  { value: 'none', label: 'Ещё не голосовал' },
]

async function fetchQueuePage(p: number) {
  return calibrationApi.detail(String(route.params.id), {
    page: p, page_size: QUEUE_PAGE_SIZE,
    q: fEmployee.value.trim() || undefined,
    my_vote: fMyVote.value || undefined,
    unfixed: queueChips.value.includes('unfixed') || undefined,
    sort_by: queueSort.value || undefined,
  })
}

/** перечитать накопленную очередь: страницы 1..queuePage одним махом — правка
 *  пункта (голос, вскрытие) обновляет уже показанные строки */
async function loadQueue(keepPage = false) {
  if (!keepPage) queuePage.value = 1
  queueLoading.value = true
  try {
    const pages = Array.from({ length: queuePage.value }, (_, i) => i + 1)
    const res = await Promise.all(pages.map((p) => fetchQueuePage(p)))
    queueRows.value = res.flatMap((r) => r.items)
    queueTotal.value = res[0]?.items_total ?? 0
  } finally {
    queueLoading.value = false
  }
}

function reloadQueue() { void loadQueue() }
async function moreQueue() {
  queuePage.value += 1
  await loadQueue(true)
}

let queueDebounce: ReturnType<typeof setTimeout> | undefined
function debouncedQueue() {
  clearTimeout(queueDebounce)
  queueDebounce = setTimeout(reloadQueue, 300)
}

const unfixed = computed(() =>
  (session.value?.items || []).filter((it) => it.status !== 'fixed'))
const queueChipOptions = computed(() => [
  { value: 'unfixed', label: 'Без финала', count: unfixed.value.length },
])
const packIndex = computed(() =>
  currentItem.value
    ? queueRows.value.findIndex((it) => it.item_id === currentItem.value?.item_id)
    : -1)

const itemStatusOptions = Object.entries(CALIB_ITEM_STATUS_LABELS)
  .map(([value, label]) => ({ value, label }))

// переход между сессиями по ссылке реиспользует компонент — перезагружаем данные
watch(() => route.params.id, (id) => { if (id) void load() }, { immediate: true })

// --- «Запланирована»: сессию открывает джоба по времени — перечитываем деталь
//     раз в 10 секунд, чтобы участник видел открытие сам (без 409 «ещё не началась»);
//     таймер снимается на размонтировании и при смене статуса ---
let pollTimer: ReturnType<typeof setInterval> | undefined
function stopScheduledPoll() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = undefined }
}
watch(() => session.value?.status, (st) => { if (st && st !== 'scheduled') stopScheduledPoll() })
onUnmounted(() => {
  stopScheduledPoll()
  clearTimeout(queueDebounce)
})

async function pollScheduled() {
  const fresh = await calibrationApi.detail(String(route.params.id)).catch(() => null)
  if (!fresh) return
  session.value = fresh
  if (fresh.status !== 'scheduled') {
    stopScheduledPoll()
    // сессия открылась при уже открытой странице: очередь — отдельный запрос
    // (грузится только для открытой), без него участник видел бы «Идёт» с пустой
    // очередью до обновления страницы; первый пакет открывается как при входе
    await loadQueue()
    const first = queueRows.value.find((i) => i.status !== 'fixed')
    if (first) await openPack(first)
  }
}

function startScheduledPoll() {
  stopScheduledPoll()
  pollTimer = setInterval(() => { void pollScheduled() }, 10_000)
}

async function load() {
  loading.value = true
  try {
    session.value = await calibrationApi.detail(String(route.params.id))
    pageLabel.set(session.value.title)
    // прогресс «просмотрено N из M» — про себя; эндпоинт участницский (Ф2:
    // без участия запроса нет)
    progressInfo.value = isParticipant.value
      ? await calibrationApi.progress(String(route.params.id)).catch(() => null)
      : null
    if (session.value.status === 'scheduled') {
      startScheduledPoll()
    } else {
      stopScheduledPoll()
      await loadQueue()
      const first = queueRows.value.find((i) => i.status !== 'fixed')
      if (first) await openPack(first)
    }
  } catch {
    // ошибка уже показана общим каналом (404 «не найдена» / 403 «не участник»);
    // прежней сессии на странице не оставляем — показываем выход к списку
    session.value = null
  } finally {
    loading.value = false
  }
}

const packLoadSeq = ref(0)
async function openPack(it: CalibItemRow) {
  const seq = ++packLoadSeq.value
  currentItem.value = it
  myVote.value = null; myComment.value = ''
  revoteLetter.value = null; revoteComment.value = ''
  finalLetter.value = null; finalBorderline.value = ''; finalComment.value = ''
  // голоса после вскрытия приходят всем участникам в item.votes (B4) — отдельного
  // запроса вскрытия для просмотра не нужно; reveal — только действие ведущего
  pack.value = packView(await calibrationApi.pack(String(route.params.id), it.employee_id))
  if (seq !== packLoadSeq.value) return
  // прогресс просмотра (4.1): свой просмотр отмечается сразу после открытия
  if (isParticipant.value) {
    await calibrationApi.markViewed(String(route.params.id), it.item_id).catch(() => undefined)
    it.viewed = true
    progressInfo.value = await calibrationApi.progress(String(route.params.id)).catch(() => null)
  }
}

async function nav(delta: number) {
  const idx = packIndex.value + delta
  // «→» за накопленные строки — дотянуть следующую страницу очереди (долг 2)
  if (idx >= queueRows.value.length && queueRows.value.length < queueTotal.value) {
    await moreQueue()
  }
  const next = queueRows.value[idx]
  if (next) void openPack(next)
}

async function vote() {
  if (!currentItem.value || !myVote.value) return
  busy.value = true
  try {
    await calibrationApi.vote(String(route.params.id),
      { item_id: currentItem.value.item_id, letter: myVote.value, comment: myComment.value })
    await refreshItem(currentItem.value.item_id)
    toast.add({ severity: 'success', summary: 'Голос принят', life: 4000 })
  } finally { busy.value = false }
}

async function refreshItem(itemId: number) {
  // очередь перечитывается (накопленные страницы — чтобы строки не мигали),
  // пункт — переоткрывается свежим
  await loadQueue(true)
  const fresh = queueRows.value.find((i) => i.item_id === itemId)
  if (fresh) await openPack(fresh)
}

async function reveal() {
  if (!currentItem.value) return
  await calibrationApi.reveal(String(route.params.id), currentItem.value.item_id)
  await refreshItem(currentItem.value.item_id)
}

async function revote() {
  if (!currentItem.value) return
  busy.value = true
  try {
    const r = await calibrationApi.revote(String(route.params.id), {
      item_id: currentItem.value.item_id, letter: revoteLetter.value as string,
      comment: revoteComment.value,
    })
    toast.add({
      severity: 'warn', summary: `Голос изменён: ${r.changed_from} → ${r.letter}`,
      detail: 'Смена зафиксирована в истории', life: 6000,
    })
    await refreshItem(currentItem.value.item_id)
  } finally { busy.value = false }
}

async function finalize() {
  if (!currentItem.value || !finalLetter.value) return
  busy.value = true
  try {
    await calibrationApi.finalizeItem(String(route.params.id), {
      item_id: currentItem.value.item_id, final_letter: finalLetter.value,
      borderline_flag: finalBorderline.value || null, comment: finalComment.value,
    })
    toast.add({ severity: 'success', summary: 'Финал предложен', life: 4000 })
    await refreshItem(currentItem.value.item_id)
  } finally { busy.value = false }
}

// --- фиксация финала модалкой (4.2): буква по умолчанию — предложение ведущего ---
const fixDialog = ref(false)
const fixLetter = ref<string | null>(null)
const fixFlag = ref('')
const fixComment = ref('')

function openFix() {
  fixLetter.value = currentItem.value?.final_letter || null
  fixFlag.value = currentItem.value?.borderline_flag || ''
  fixComment.value = currentItem.value?.fixed_comment || ''
  fixDialog.value = true
}

async function applyFix() {
  if (!currentItem.value || !fixLetter.value) return
  busy.value = true
  try {
    const r = await calibrationApi.fixItem(String(route.params.id), currentItem.value.item_id,
      { letter: fixLetter.value, borderline_flag: fixFlag.value || null, comment: fixComment.value })
    fixDialog.value = false
    toast.add({ severity: 'success', summary: 'Финал зафиксирован', life: 4000 })
    if (r.session_status === 'closed') {
      toast.add({ severity: 'success', summary: 'Сессия завершена — финалы в решениях', life: 6000 })
    }
    await load()
  } finally { busy.value = false }
}

// --- управление сессией ---
async function endDiscussion() {
  busy.value = true
  try {
    await calibrationApi.endDiscussion(String(route.params.id))
    toast.add({ severity: 'success', summary: 'Обсуждение завершено — «Итоги»', life: 4000 })
    await load()
  } finally { busy.value = false }
}

// отмена и завершение — с причиной (приказ 22.12, Ф6): окно ReasonDialog шлёт
// пресет + комментарий; окно закрываем только при успехе — отказ уже тостит канал
const cancelDlg = ref(false)
const closeDlg = ref(false)

async function doCancel({ reason, comment }: { reason: string; comment: string }) {
  busy.value = true
  try {
    await calibrationApi.cancel(String(route.params.id), { reason, comment })
    cancelDlg.value = false
    toast.add({ severity: 'warn', summary: 'Сессия отменена', life: 6000 })
    await load()
  } finally { busy.value = false }
}

async function doClose({ reason, comment }: { reason: string; comment: string }) {
  busy.value = true
  try {
    const r = await calibrationApi.close(String(route.params.id), { reason, comment })
    closeDlg.value = false
    toast.add({
      severity: 'success', summary: 'Сессия завершена',
      detail: String(r.summary || ''), life: 8000,
    })
    await load()
  } finally { busy.value = false }
}

async function transferHost() {
  if (!newHost.value) return
  await calibrationApi.transferHost(String(route.params.id), newHost.value)
  await load()
  toast.add({ severity: 'success', summary: 'Ведущий передан', life: 4000 })
}

// --- результаты (вкладка, лениво при открытии) ---
const fResultEmployee = ref('')
const fResultStatus = ref<string | null>(null)
const resultRows = computed(() => {
  const q = fResultEmployee.value.trim().toLowerCase()
  return (results.value?.items || [])
    .filter((r) => (!q || r.employee.toLowerCase().includes(q))
      && (!fResultStatus.value || r.status === fResultStatus.value))
})

function flipsOf(r: CalibResultRow) {
  return r.votes.flatMap((v) => v.vote_log
    .filter((e) => String(e.phase) === 'revealed')
    .map((e) => ({ from: String(e.from ?? ''), letter: String(e.letter ?? ''),
                   comment: String(e.comment ?? ''), at: String(e.at ?? ''), voter: v.voter })))
}

function when(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('ru')
}

const HISTORY_LABELS: Record<string, string> =
  { finalize: 'предложение', fix: 'фиксация', correct: 'корректировка' }

/** история итоговой оценки пункта: строки журнала переходов → буква, кто, когда, причина */
function historyOf(r: CalibResultRow) {
  return (r.history || []).map((h) => {
    const ctx = (h.context || {}) as Record<string, unknown>
    const letter = ctx.final_letter ?? ctx.letter
    const flag = ctx.borderline_flag
    return {
      key: h.at,
      transition: h.transition,
      label: HISTORY_LABELS[h.transition] || h.transition,
      letter: letterWithFlag(typeof letter === 'string' ? letter : null,
                             typeof flag === 'string' ? flag : null),
      actor: h.actor, at: h.at, reason: h.reason || '',
    }
  })
}

// вкладки с правом: запрос уходит только при праве (Ф2 — раньше списка)
watch(activeTab, (tab) => {
  if (tab === 'results' && canResults.value && !results.value) void loadResults()
  if (tab === 'analytics' && canAnalytics.value && !analytics.value) void loadAnalytics()
}, { immediate: true })

async function loadResults() {
  results.value = await calibrationApi.results(String(route.params.id))
}

// --- аналитика голосований: как работала, фильтры в блоке таблицы (Т2) ---
const fVoter = ref('')
const fGroup = ref<string | null>(null)
const groupOptions = computed(() => {
  const rows: CalibVoterStat[] = analytics.value?.by_voter || []
  return [...new Set<string>(rows.map((v) => v.voter_group))]
    .sort((a, b) => a.localeCompare(b, 'ru'))
})
const filteredVoters = computed(() => {
  const rows: CalibVoterStat[] = analytics.value?.by_voter || []
  const s = fVoter.value.trim().toLowerCase()
  return rows.filter((v) =>
    (!fGroup.value || v.voter_group === fGroup.value)
    && (!s || v.voter.toLowerCase().includes(s)))
})

async function loadAnalytics() {
  analytics.value = await calibrationApi.analytics(String(route.params.id))
}
</script>

<style scoped>
.head { display: flex; gap: 12px; align-items: center; margin-bottom: 8px; flex-wrap: wrap; }
.meta { display: flex; gap: 18px; flex-wrap: wrap; margin-bottom: 12px; }
/* master-detail: слева узкая очередь (без горизонтальной ловушки), справа — пакет */
.md-grid { display: grid; grid-template-columns: 320px 1fr; gap: 14px; align-items: start; }
.queue-col { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.queue-filters { display: flex; flex-direction: column; gap: 6px; }
/* ряды — 8 px сверху/снизу: добор до 12 px от краёв блока (К2) */
.queue-list { list-style: none; margin: 0; padding: 4px 0; border: 1px solid var(--t-border);
  border-radius: 8px; overflow: hidden; max-height: 62vh; overflow-y: auto; }
.queue-list li { display: flex; align-items: stretch; gap: 2px;
  border-bottom: 1px solid var(--t-border); }
.queue-list li:last-child { border-bottom: none; }
.queue-list li.active { background: var(--t-primary-tint, var(--t-surface-alt)); }
.q-row { flex: 1; min-width: 0; background: none; border: none; text-align: left;
  padding: 8px 4px 8px 12px; cursor: pointer; font: inherit; color: inherit;
  display: flex; flex-direction: column; gap: 2px; }
.q-line1 { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
.q-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.q-vote { flex-shrink: 0; }
.q-line2 { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
.q-empty { padding: 12px; }
.queue-foot { display: flex; gap: 8px; align-items: center; padding: 0 4px; }
.detail-col { min-width: 0; }
.queue-nav { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }
.vote-row { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-start; }
.vote-comment { flex: 1; min-width: 200px; }
.revote-row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-top: 10px; padding-top: 10px; border-top: 1px dashed var(--t-border); }
.host-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; border-top: 1px dashed var(--t-border); padding-top: 10px; margin-top: 10px; }
.votes-line { padding: 2px 0; }
.wrap { white-space: normal; word-break: break-word; }
.ulink { color: var(--t-primary); text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.fix-form { display: flex; flex-direction: column; gap: 12px; }
.field { display: flex; flex-direction: column; gap: 4px; }
.field-label { font-size: .82rem; color: var(--t-text-subtle); }
.muted { color: var(--t-text-subtle); }
.small { font-size: .82rem; }
@media (max-width: 1000px) { .md-grid { grid-template-columns: 1fr; } }
</style>
