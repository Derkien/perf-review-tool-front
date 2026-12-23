<template>
  <!-- Реестр «Анкеты цикла» (change self-review-acceptance): полный цикл управления
       селф-ревью — принять / вернуть с комментарием / отменить принятие / исправить
       текст / пиры на месте / отправить принятые на оценки. Раздел верхнего уровня
       (не /admin/…): им пользуются руководители без админ-прав — срез строк делает
       сервер (свои подчинённые; держателю права — все). Паттерн (К8) — референс
       CalibrationListView: lazy-таблица, фильтры в блоке таблицы, плашки-фасеты (Т9),
       серверная сортировка, масса одним запросом; диалоги — по шаблону BandDialog. -->
  <div class="page">
    <div class="head">
      <h1 style="margin:0">Анкеты цикла</h1>
      <p class="muted lead">
        Селф-ревью сотрудников: руководитель принимает анкету или возвращает на доработку
        с комментарием, принятые уходят на оценки пиров. Правки текста и отмена принятия —
        с причиной, она видна в журнале переходов.
      </p>
      <!-- «Без пиров» — не плашка: сервер не фильтрует реестр по пиру (см. отчёт потока),
           число даёт пояснение над таблицей -->
      <p v-if="noPeers > 0" class="muted lead" data-testid="self-reviews-no-peers">
        Анкет без пиров: {{ noPeers }} — на оценки их отправить нельзя: оценки собирать
        некому. Добавьте пиров значком «Пиры…» в строке анкеты.
      </p>
    </div>

    <AppTable :value="rows" size="small" row-key="id" table-testid="self-reviews"
              data-testid="self-reviews-table" attention="queue"
              scrollable striped-rows :loading="loading"
              :empty-text="emptyText"
              lazy :rows="pageSize" :paginator="total > pageSize" :total-records="total"
              :total="total" :load-all="loadAllRows" :first="(page - 1) * pageSize"
              @page="onPage($event.page + 1)"
              removable-sort :sort-field="sort.field.value" :sort-order="sort.order.value"
              @sort="sort.onSort"
              :selected-keys="selectedKeys" :selectable="rowSelectable"
              @toggle-key="toggleKey" @toggle-all="toggleAll">
      <template #filters>
        <!-- цикл — обязательный параметр API: селектор вместо «всех циклов»;
             выбор из гайда карточки цикла приходит ?cycle_id= и живёт в адресе -->
        <Select v-model="cycleId" :options="cycles" option-label="name" option-value="id"
                placeholder="Цикл" size="small" class="f-field"
                data-testid="self-reviews-cycle" />
        <!-- подразделение — узел со всеми вложенными, как у «Сотрудников» (Т2):
             дерево выбора, сервер фильтрует по поддереву -->
        <OrgUnitTreeSelect v-model="departmentId" size="small" class="f-field"
                           testid="self-reviews-department" @update:model-value="reload" />
        <!-- руководитель — справочная сущность (Ф3): варианты — фасет сервера,
             число варианта = число строк под ним (Т9) -->
        <Select v-model="managerId" :options="managerOptions" option-label="label"
                option-value="id" placeholder="Руководитель" show-clear size="small"
                class="f-field" data-testid="self-reviews-manager" @update:model-value="reload" />
        <!-- свободный текст — поиск по ФИО (Т2) -->
        <span class="f-search">
          <i class="pi pi-search" />
          <InputText v-model="q" placeholder="Поиск по ФИО" size="small" class="w100"
                     data-testid="self-reviews-q" @input="debounced" />
        </span>
        <!-- «Обновить» — в блоке фильтров рядом со счётчиком (Т3) -->
        <Button icon="pi pi-refresh" text rounded size="small" severity="secondary"
                aria-label="Обновить" v-tooltip.top="'Обновить'"
                data-testid="self-reviews-refresh" @click="reload" />
      </template>
      <template #quick>
        <!-- Т12: состояние списка — «Открытые» нажата по умолчанию: анкеты «Отправлена»
             и «Запрошена правка» ждут решения, остальные спрятаны; числа плашек —
             сервер под остальными фильтрами (Т9); первым в ряду быстрых фильтров -->
        <AttentionChips :model="effState" :counts="counts" testid="self-reviews"
                        @update:model="state = $event" />
        <!-- статусы — плашки-счётчики (Т9): число считает сервер под остальными
             фильтрами; статус один — multiple=false; отжатые плашки — все статусы -->
        <FilterChips v-model="statusChips" :options="statusChipOptions" :multiple="false"
                     aria-label="Быстрый фильтр по статусам" testid="self-reviews-status" />
      </template>

      <!-- ФИО — текст без ссылки (клик по строке ничего не открывает, Т4); карточка —
           значком в «Действиях» (право чтения персонала, Ф2) -->
      <Column field="employee_name" header="Сотрудник" sortable style="min-width: 200px" />
      <Column field="department" header="Подразделение" sortable style="min-width: 150px">
        <template #body="{ data: r }">{{ r.department || '—' }}</template>
      </Column>
      <Column field="manager_name" header="Руководитель" sortable style="min-width: 160px">
        <template #body="{ data: r }">{{ r.manager_name || '—' }}</template>
      </Column>
      <Column field="status_label" header="Статус" sortable sort-field="status" style="width: 160px">
        <template #body="{ data: r }">
          <Tag :value="r.status_label" :severity="STATUS_SEVERITY[r.status] || 'secondary'"
               :data-testid="`self-reviews-status-${r.id}`" />
        </template>
      </Column>
      <Column field="submitted_at" header="Отправлена" sortable style="width: 160px">
        <template #body="{ data: r }">
          <span v-if="r.submitted_at">{{ new Date(r.submitted_at).toLocaleString('ru') }}</span>
          <span v-else class="muted">—</span>
        </template>
      </Column>
      <!-- у дат нет осмысленного перечня значений для плашек — только сортировка
           (причина в design.md D3a); счётчик пиров — тоже только сортировка (Т2) -->
      <Column field="accepted_at" header="Принята" sortable style="width: 160px">
        <template #body="{ data: r }">
          <span v-if="r.accepted_at">{{ new Date(r.accepted_at).toLocaleString('ru') }}</span>
          <span v-else class="muted">—</span>
        </template>
      </Column>
      <!-- счётчик пиров: 0 — причина отказа рассылки видна в самой строке -->
      <Column field="peers_count" header="Пиры" sortable style="width: 150px">
        <template #body="{ data: r }">
          <Tag v-if="!r.has_peers" severity="danger" value="некому рассылать"
               :data-testid="`self-reviews-no-peers-${r.id}`" v-tooltip.top="{ value: 'Пиров нет\n\nНа оценки отправить нельзя\n\nДобавьте значком «Пиры…»', class: 'tip-wide' }" />
          <span v-else :data-testid="`self-reviews-peers-${r.id}`">{{ r.peers_count }}</span>
        </template>
      </Column>
      <!-- строка — не кнопка (Т4): действия значками, только применимые к состоянию
           (can_* считает сервер, Ф2); колонка закреплена справа -->
      <Column header="Действия" style="width: 220px" frozen align-frozen="right">
        <template #body="{ data: r }">
          <Button v-if="r.can_accept" icon="pi pi-check-circle" text rounded size="small"
                  severity="success" aria-label="Принять" v-tooltip.top="'Принять анкету'"
                  :data-testid="`self-rev-accept-${r.id}`" @click="acceptRow(r)" />
          <Button v-if="r.can_return" icon="pi pi-undo" text rounded size="small"
                  severity="secondary" aria-label="Вернуть на доработку"
                  v-tooltip.top="{ value: 'Вернуть на доработку\n\nСотрудник увидит комментарий', class: 'tip-wide' }"
                  :data-testid="`self-rev-return-${r.id}`" @click="openReturn(r)" />
          <Button v-if="r.can_reopen" icon="pi pi-ban" text rounded size="small"
                  severity="danger" aria-label="Отменить принятие"
                  v-tooltip.top="'Отменить принятие с причиной'"
                  :data-testid="`self-rev-reopen-${r.id}`" @click="openReopen(r)" />
          <Button v-if="r.can_correct" icon="pi pi-pencil" text rounded size="small"
                  severity="secondary" aria-label="Исправить текст"
                  v-tooltip.top="{ value: 'Исправить текст анкеты с причиной\n\nСостояние не меняется', class: 'tip-wide' }"
                  :data-testid="`self-rev-correct-${r.id}`" @click="openCorrect(r)" />
          <!-- пиры правят у отправленной анкеты; черновик ещё не в реестре решений -->
          <Button v-if="r.status !== 'draft'" icon="pi pi-users" text rounded size="small"
                  severity="secondary" aria-label="Пиры" v-tooltip.top="'Пиры сотрудника в цикле'"
                  :data-testid="`self-rev-peers-${r.id}`" @click="peersRow = r" />
          <!-- рассылка — только из цикла при переходе на ревью пиров (сервер включает
               can_send после перехода; до него кнопки нет и запроса нет — Ф2),
               у принятой вместо кнопки — что с ней будет -->
          <Button v-if="r.can_send && r.status === 'accepted'" icon="pi pi-send" text rounded
                  size="small" severity="success" aria-label="Отправить на оценку"
                  v-tooltip.top="'Отправить анкету на оценки пиров'"
                  :data-testid="`self-rev-send-${r.id}`" @click="sendIds([r.id])" />
          <span v-else-if="r.status === 'accepted'" class="muted small send-note"
                :data-testid="`self-rev-send-note-${r.id}`"
                v-tooltip.top="{ value: 'Рассылку делает цикл\n\nПри переходе на ревью пиров принятые анкеты уйдут пирам', class: 'tip-wide' }">
            Принята · уйдёт пирам при переходе цикла на ревью пиров
          </span>
          <Button v-if="auth.can('ROLE_R_STAFF')" icon="pi pi-external-link" text rounded
                  size="small" severity="secondary" aria-label="Профиль"
                  v-tooltip.top="'Открыть профиль сотрудника'"
                  :data-testid="`self-rev-profile-${r.id}`"
                  @click="router.push(`/staff/${r.employee_id}`)" />
          <!-- переходы анкеты — из строки в окно журнала (приказ 22.12: «из сущностей должны
               быть туда ссылки»); действие строки — значком (Т4; текстовая ссылка ловилась
               гоном G02, пока реестр не открылся на цикле со строками), право — ROLE_R_AUDIT (Ф2) -->
          <Button v-if="auth.can('ROLE_R_AUDIT')" icon="pi pi-share-alt" text rounded size="small"
                  severity="secondary" aria-label="Переходы"
                  v-tooltip.top="'Переходы анкеты: кто, когда и почему менял состояние'"
                  :data-testid="`self-rev-history-${r.id}`"
                  @click="openTransitions({ entityType: 'self_review', entityId: r.id })" />
        </template>
      </Column>
    </AppTable>

    <!-- масса — галочки только у применимых строк (accepted и can_send), один запрос
         со всеми id (Т7) -->
    <MassActionBar :count="selectedKeys.size" :busy="busy" @clear="clearSelection">
      <Button label="Отправить на оценку" size="small" severity="success" :loading="busy"
              data-testid="self-rev-mass-send" @click="sendIds(selectedIds)" />
    </MassActionBar>

    <!-- вернуть на доработку: текст увидит сотрудник (placeholder называет это);
         пустой комментарий — ошибка у поля, запрос не уходит (Ф1) -->
    <Dialog v-model:visible="returnDlg.open" modal :style="{ width: '520px', maxWidth: '94vw' }"
            data-testid="self-rev-return-dialog">
      <template #header>
        <span class="dlg-title">Вернуть на доработку — {{ returnDlg.row?.employee_name }}</span>
      </template>
      <p class="muted small dlg-note">
        Анкета вернётся в черновик «Моего ревью» сотрудника с вашим комментарием.
      </p>
      <label class="dlg-field">Что доработать
        <Textarea v-model="returnDlg.comment" :rows="4" class="w100"
                  placeholder="Что доработать — увидит сотрудник"
                  :aria-invalid="!!returnDlg.error || undefined"
                  data-testid="self-rev-return-comment" />
        <small v-if="returnDlg.error" class="f-err">{{ returnDlg.error }}</small>
      </label>
      <template #footer>
        <Button label="Отмена" severity="secondary" text data-testid="self-rev-return-cancel"
                @click="returnDlg.open = false" />
        <Button label="Вернуть" :loading="busy" severity="danger"
                data-testid="self-rev-return-ok" @click="submitReturn" />
      </template>
    </Dialog>

    <!-- отменить принятие — с причиной (Ф6): единое окно, пресет из справочника
         self-review-reopen-reason обязателен, сервер сверяет и хранит в журнале -->
    <ReasonDialog v-model:visible="reopenDlg.open" header="Отменить принятие"
                  dict-code="self-review-reopen-reason" confirm-label="Отменить принятие"
                  test-id="self-rev-reason-dialog" :busy="busy"
                  @confirm="submitReopen">
      <p class="muted small" style="margin:0">
        {{ reopenDlg.row?.employee_name }}: анкета снова станет «отправленной» —
        решение по ней принимают заново.
      </p>
    </ReasonDialog>

    <!-- исправить текст принятой анкеты: достижения грузятся на открытии (каждое
         открытие — с данными именно этой анкеты), комментарий обязателен -->
    <Dialog v-model:visible="correctDlg.open" modal :style="{ width: '680px', maxWidth: '94vw' }"
            data-testid="self-rev-correct-dialog">
      <template #header>
        <span class="dlg-title">Исправить текст анкеты — {{ correctDlg.row?.employee_name }}</span>
      </template>
      <p class="muted small dlg-note">
        Текст достижений заменяется без смены состояния анкеты; причина — в журнале переходов.
      </p>
      <p v-if="correctDlg.loading" class="muted small" data-testid="self-rev-correct-loading">
        Достижения загружаются…
      </p>
      <Message v-else-if="correctDlg.loadError" severity="error" :closable="false"
               data-testid="self-rev-correct-load-error">
        Не удалось загрузить достижения анкеты — текст пустой. Проверьте право на итог ревью
        и попробуйте ещё раз: открытие заново повторит загрузку.
      </Message>
      <AchievementEditor v-else v-model="correctDlg.achievements" :limits="limits" />
      <label class="dlg-field" style="margin-top: 12px">Причина исправления
        <Textarea v-model="correctDlg.comment" :rows="3" class="w100"
                  placeholder="Причина — попадёт в журнал переходов"
                  :aria-invalid="!!correctDlg.error || undefined"
                  data-testid="self-rev-correct-comment" />
        <small v-if="correctDlg.error" class="f-err">{{ correctDlg.error }}</small>
      </label>
      <div class="presets" data-testid="self-rev-correct-presets">
        <Button v-for="p in CORRECT_PRESETS" :key="p" :label="p" size="small" text
                severity="secondary" @click="correctDlg.comment = p" />
      </div>
      <template #footer>
        <Button label="Отмена" severity="secondary" text data-testid="self-rev-correct-cancel"
                @click="correctDlg.open = false" />
        <Button label="Исправить" :loading="busy" :disabled="correctDlg.loading"
                data-testid="self-rev-correct-ok" @click="submitCorrect" />
      </template>
    </Dialog>

    <!-- пиры на месте — готовый диалог (change self-review-acceptance: только
         использовать, не править) цикла ЭТОГО реестра — без явного цикла диалог
         взял бы «первый живой»; после сохранения перечитываем строку -->
    <PeerEditDialog v-if="peersRow" :employee-id="peersRow.employee_id"
                    :employee-name="peersRow.employee_name" :team="peersRow.department"
                    :cycle-id="peersRow.cycle_id"
                    @close="peersRow = null" @saved="reload" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppTable from '../components/AppTable.vue'
import AchievementEditor from '../components/AchievementEditor.vue'
import AttentionChips from '../components/AttentionChips.vue'
import FilterChips from '../components/FilterChips.vue'
import MassActionBar from '../components/MassActionBar.vue'
import PeerEditDialog from '../components/PeerEditDialog.vue'
import ReasonDialog from '../components/ReasonDialog.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import { reviewsApi, type Cycle, type SelfReviewRegistry, type SelfReviewRow } from '../api/endpoints'
import { useAuth } from '../stores/auth'
import { useToast } from 'primevue/usetoast'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useServerSort } from '../composables/useServerSort'
import { usePageLabel } from '../composables/usePageLabel'
import { fetchAll } from '../domain/fetchAll'
import { isActiveCycle } from '../domain/cycle'
import type { AttentionState, StateCounts } from '../domain/attention'
import { staffDetails } from '../domain/confirmDetails'
import OrgUnitTreeSelect from '../components/OrgUnitTreeSelect.vue'
import { useEntityTransitions } from '../composables/useEntityTransitions'

const auth = useAuth()
const toast = useToast()
const router = useRouter()
const route = useRoute()
const confirmDialog = useAppConfirm()
const pageLabel = usePageLabel()
const { open: openTransitions } = useEntityTransitions()

const rows = ref<SelfReviewRow[]>([])
const cycles = ref<Cycle[]>([])
const cycleId = ref<number | null>(null)
const departmentId = ref<number | null>(null)
const managerId = ref<number | null>(null)
const q = ref('')
// Т12: состояние рабочего списка — старт «Открытые»: анкеты «Отправлена» и «Запрошена
// правка» ждут решения руководителя, прочие (черновик, открытая правка, принятая)
// спрятаны за плашкой; числа плашек — сервер под прочими фильтрами
const state = ref<AttentionState>('open')
const counts = ref<StateCounts | null>(null)
/** статусы — плашки-счётчики (Т9): модель FilterChips; один статус или ни одной */
const statusChips = ref<string[]>([])
// D5 (явный выбор открывает всё): плашка статуса — и спрятанных состояний тоже
// («Принята», «Черновик») — обязана показывать свои строки (канон: под плашкой
// «Принята» — одна строка), поэтому пока держится, список во всех состояниях.
// Действующее состояние уходит в запрос и показывают плашки: нажатие «Открытые»
// при зажатом статусе ничего не меняет
const effState = computed<AttentionState>(() => (statusChips.value[0] ? 'all' : state.value))
const facets = ref<SelfReviewRegistry['facets']>({ status: {}, manager: [] })
const noPeers = ref(0)
// до первого ответа — загрузка: иначе на первом кадре мигает «ещё нет анкет» (заказчик
// 23.12 на приёмке: «пусто, не могу проверить»); снимается первым же load() или ниже,
// когда грузить нечего (нет права или циклов)
const loading = ref(true)
const busy = ref(false)
const page = ref(1)
const pageSize = 50
const total = ref(0)

/** пусто — с именем выбранного цикла и куда идти: циклы зовутся похоже, «пусто» без
 *  имени цикла читается как «реестр не работает»; на «Открытых» пусто значит
 *  «работы для руководителя нет» (К5) */
const emptyText = computed(() => {
  const name = cycles.value.find((c) => c.id === cycleId.value)?.name
  const inCycle = `В цикле${name ? ` «${name}»` : ''}`
  const advice = cycles.value.length > 1 ? '; выберите другой цикл в фильтре «Цикл»' : ''
  if (effState.value === 'open') {
    return `${inCycle} нет анкет, требующих решения, — принять или вернуть нечего; `
      + `остальные — под плашками «Закрытые» и «Все»${advice}`
  }
  return `${inCycle} ещё нет анкет — сотрудники отправляют их из «Моё ревью»${advice}`
})

// пределы редактора достижений — настройки процесса (как на «Моём ревью»)
const limits = ref({ self_min_ach: 2, self_max_ach: 4, self_max_chars: 300 })

/** плашки статусов (Т9): «Все» — без фильтра, число — сумма фасетов сервера;
 *  статусы правки видны отдельными плашками, как отдаёт сервер */
const STATUS_CHIPS: { value: string; label: string }[] = [
  { value: 'draft', label: 'Черновик' },
  { value: 'submitted', label: 'Отправлена' },
  { value: 'accepted', label: 'Принята' },
  { value: 'edit-requested', label: 'Запрошена правка' },
  { value: 'edit-open', label: 'Правка открыта' },
]
const STATUS_SEVERITY: Record<string, string> = {
  draft: 'secondary', submitted: 'warn', accepted: 'success',
  'edit-requested': 'info', 'edit-open': 'info',
}
const statusChipOptions = computed(() => {
  const statusFacets = facets.value.status
  const sum = Object.values(statusFacets).reduce((a, b) => a + b, 0)
  return [{ value: 'all', label: 'Все', count: sum },
    ...STATUS_CHIPS.map((s) => ({ ...s, count: statusFacets[s.value] ?? 0 }))]
})
// снятие плашки статуса возвращает состояние по умолчанию (спека: «Снятие фильтра
// возвращает состояние по умолчанию»); перечитывание — в следующем ватче, через
// действующее состояние. Порядок создания обязателен: сброс должен отработать
// раньше перечитывания того же кадра
watch(statusChips, (v) => {
  if (!v[0] && state.value !== 'open') state.value = 'open'
})
// перечитывание — по смене набора статусов или действующего состояния
watch([statusChips, effState], () => reload())

/** статус запроса: «Все» или ни одной плашки — без фильтра */
const statusParam = computed(() => {
  const s = statusChips.value[0]
  return s && s !== 'all' ? s : undefined
})

/** варианты фильтра руководителя — фасет сервера, число варианта = число строк
 *  под ним (Т9); частые первыми — порядок сервера */
const managerOptions = computed(() =>
  facets.value.manager.map((m) => ({ id: m.id, label: `${m.name} · ${m.count}` })))

/** пресеты правки текста (re-open переехал на справочник self-review-reopen-reason,
 *  Ф6); отмена принятия и правка текста — разные действия, свой список у каждого */
const CORRECT_PRESETS = [
  'Опечатка',
  'Ошибка в цифре',
  'Уточнение формулировки',
]

// — фильтры и загрузка —

let debounce: ReturnType<typeof setTimeout> | undefined
function debounced() {
  clearTimeout(debounce)
  debounce = setTimeout(reload, 300)
}
onUnmounted(() => clearTimeout(debounce))

function reload() {
  page.value = 1
  void load()
}

/** сортировка — серверная (useServerSort); белый список: employee_name, status,
 *  submitted_at, department, manager_name, accepted_at, peers_count; третий клик
 *  снимает */
const sort = useServerSort(reload)

let loadSeq = 0
async function load() {
  if (cycleId.value == null) return
  const seq = ++loadSeq
  loading.value = true
  try {
    const res = await reviewsApi.selfReviews(cycleId.value, {
      status: statusParam.value,
      state: effState.value,
      department_id: departmentId.value || undefined,
      manager_id: managerId.value || undefined,
      q: q.value.trim() || undefined,
      page: page.value, page_size: pageSize,
      ...sort.query(),
    })
    if (seq !== loadSeq) return
    rows.value = res.items
    total.value = res.total
    counts.value = res.counts ?? null
    facets.value = { status: res.facets?.status ?? {}, manager: res.facets?.manager ?? [] }
    noPeers.value = res.no_peers
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

/** одна страница реестра текущими фильтрами — та же для таблицы и «Скачать таблицу» */
function listPage(p: number) {
  return reviewsApi.selfReviews(cycleId.value!, {
    status: statusParam.value,
    state: effState.value,
    department_id: departmentId.value || undefined,
    manager_id: managerId.value || undefined,
    q: q.value.trim() || undefined,
    page: p, page_size: pageSize,
    ...sort.query(),
  })
}
const loadAllRows = () => fetchAll(listPage, pageSize)

function onPage(p: number) {
  page.value = p
  void load()
}

// цикл — обязательный параметр: из адреса (?cycle_id= гайда карточки цикла), иначе
// активный, у которого анкеты уже могут быть (на подготовке их нет — сбор ачивок
// открывает запуск), иначе первый активный, иначе первый; выбор живёт в адресе
watch(cycleId, (v) => {
  if (v == null) return
  router.replace({ query: { ...route.query, cycle_id: String(v) } })
  reload()
})

/** обзор анкет: держатель права — все, руководитель с подчинёнными — своих (срез
 *  делает сервер); рядовому сотруднику анкеты не видны — запроса нет (Ф2) */
const canSee = computed(() => !!auth.me?.has_subordinates || auth.can('ROLE_R_SELF_REVIEWS'))

onMounted(async () => {
  pageLabel.set('Анкеты цикла')
  if (!canSee.value) {
    loading.value = false
    return
  }
  cycles.value = await reviewsApi.cycles()
  limits.value = await reviewsApi.publicSettings().catch(() => limits.value)
  const fromQuery = Number(route.query.cycle_id)
  const active = cycles.value.filter((c) => isActiveCycle(c.stage))
  cycleId.value = cycles.value.some((c) => c.id === fromQuery)
    ? fromQuery
    : (active.find((c) => c.stage !== 'preparation')?.id
      ?? active[0]?.id ?? cycles.value[0]?.id ?? null)
  if (cycleId.value == null) loading.value = false
})

// — выбор и масса (Т7) —

const selectedKeys = ref(new Set<string>())
/** галочка — только у строк, к которым применима рассылка: принята и есть право */
function rowSelectable(row: object): boolean {
  const r = row as SelfReviewRow
  return r.status === 'accepted' && r.can_send
}
function toggleKey(key: string) {
  const next = new Set(selectedKeys.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  selectedKeys.value = next
}
function toggleAll(checked: boolean) {
  if (!checked) {
    selectedKeys.value = new Set()
    return
  }
  const next = new Set(selectedKeys.value)
  for (const r of rows.value) {
    if (rowSelectable(r)) next.add(String(r.id))
  }
  selectedKeys.value = next
}
function clearSelection() {
  selectedKeys.value = new Set()
}
const selectedIds = computed(() => [...selectedKeys.value].map(Number))

// — действия строки и масса: отправка на оценки —

/** один запрос со всеми id (Т7); подтверждение называет объект действия («Кого»);
 *  blocked — анкеты без пиров: модалка со списком (до 5 имён, дальше «и ещё K») */
async function sendIds(ids: number[]) {
  if (!ids.length || busy.value) return
  const people = rows.value.filter((r) => ids.includes(r.id))
    .map((r) => ({ id: r.employee_id, name: r.employee_name }))
  const ok = await confirmDialog.ask({
    header: 'Отправить на оценку',
    message: 'По итоговому набору пиров каждого: новые пиры получат задания, '
      + 'несдавшим придёт повторное уведомление.',
    details: [staffDetails('Кого (оцениваемые):', people)],
    okLabel: 'Отправить',
  })
  if (ok === null) return
  busy.value = true
  try {
    const r = await reviewsApi.sendSelfReviews(ids)
    toast.add({ severity: 'success', summary: `Отправлено: ${r.sent}`, life: 4000 })
    if (r.blocked.length) {
      await confirmDialog.ask({
        header: 'Не отправлено — нет пиров',
        message: 'Анкеты без пиров не отправлены: оценки собирать некому. '
          + 'Добавьте пиров значком «Пиры…» в строке анкеты.',
        details: [{ label: 'Не отправлены:',
          items: r.blocked.map((b) => ({ label: b.employee_name })) }],
        okLabel: 'Понятно',
      })
    }
    clearSelection()
    await load()
  } finally {
    busy.value = false
  }
}

// — принять / вернуть / отменить принятие / исправить —

async function acceptRow(r: SelfReviewRow) {
  const ok = await confirmDialog.ask({
    header: 'Принять анкету?',
    message: `Кого: ${r.employee_name}. Анкета попадёт в реестр «Анкеты цикла»; на оценки пиров `
      + 'её разошлёт переход «Начать оценки пиров» — когда все анкеты цикла приняты.',
    okLabel: 'Принять',
  })
  if (ok === null) return
  busy.value = true
  try {
    await reviewsApi.acceptSelfReview(r.id)
    toast.add({ severity: 'success', summary: 'Анкета принята', life: 4000 })
    await load()
  } finally {
    busy.value = false
  }
}

/** общая форма «комментарий обязателен»: пустой — ошибка у поля, запрос не уходит (Ф1) */
function commentError(comment: string): string {
  return comment.trim() ? '' : 'укажите причину — без неё поле можно не сохранять'
}

const returnDlg = reactive({ open: false, row: null as SelfReviewRow | null, comment: '', error: '' })
function openReturn(r: SelfReviewRow) {
  returnDlg.row = r
  returnDlg.comment = ''
  returnDlg.error = ''
  returnDlg.open = true
}
async function submitReturn() {
  const err = commentError(returnDlg.comment)
  returnDlg.error = err
  if (err || !returnDlg.row) return
  busy.value = true
  try {
    await reviewsApi.returnSelfReview(returnDlg.row.id, returnDlg.comment.trim())
    returnDlg.open = false
    toast.add({ severity: 'success', summary: 'Анкета возвращена на доработку', life: 4000 })
    await load()
  } finally {
    busy.value = false
  }
}

const reopenDlg = reactive({ open: false, row: null as SelfReviewRow | null })
function openReopen(r: SelfReviewRow) {
  reopenDlg.row = r
  reopenDlg.open = true
}
async function submitReopen({ reason, comment }: { reason: string; comment: string }) {
  if (!reopenDlg.row) return
  busy.value = true
  try {
    await reviewsApi.reopenSelfReview(reopenDlg.row.id, reason, comment)
    reopenDlg.open = false
    toast.add({ severity: 'success', summary: 'Принятие отменено — анкета снова «отправлена»', life: 4000 })
    await load()
  } finally {
    busy.value = false
  }
}

const peersRow = ref<SelfReviewRow | null>(null)

const correctDlg = reactive({
  open: false, row: null as SelfReviewRow | null, comment: '', error: '',
  achievements: [] as { text: string; self_rating?: string | null }[],
  loading: false, loadError: false,
})
/** каждое открытие — с чистого состояния и загрузкой достижений этой анкеты
 *  (стандарт диалога с загрузкой: никаких данных от прошлого открытия) */
async function openCorrect(r: SelfReviewRow) {
  correctDlg.row = r
  correctDlg.comment = ''
  correctDlg.error = ''
  correctDlg.achievements = []
  correctDlg.loadError = false
  correctDlg.loading = true
  correctDlg.open = true
  try {
    const card = await reviewsApi.selfReview(r.id)
    // открытую диалогу анкету мог сменить retry — льём только в её форму
    if (correctDlg.row?.id === r.id) {
      correctDlg.achievements = card.achievements
        .map((a) => ({ text: a.text, self_rating: a.self_rating ?? null }))
    }
  } catch {
    if (correctDlg.row?.id === r.id) correctDlg.loadError = true
  } finally {
    if (correctDlg.row?.id === r.id) correctDlg.loading = false
  }
}
async function submitCorrect() {
  const err = commentError(correctDlg.comment)
  correctDlg.error = err
  if (err || !correctDlg.row) return
  busy.value = true
  try {
    await reviewsApi.correctSelfReview(correctDlg.row.id, {
      achievements: correctDlg.achievements.map((a) => ({
        text: a.text, self_rating: a.self_rating || null })),
      comment: correctDlg.comment.trim(),
    })
    correctDlg.open = false
    toast.add({ severity: 'success', summary: 'Текст анкеты исправлен', life: 4000 })
    await load()
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.head { margin-bottom: 10px; }
.lead { font-size: 0.95rem; margin: 4px 0 0; }
.muted { color: var(--t-text-subtle); }
.dlg-title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.dlg-note { margin: 0 0 10px; }
.dlg-field { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
.dlg-field :deep(.w100) { width: 100%; box-sizing: border-box; }
.presets { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 10px; }
.f-err { color: var(--t-danger); }
.small { font-size: 0.82rem; }
/* пояснение у принятой анкеты без рассылки — своей строкой под значками, фикс-
   ширина: таблица автоширины сжимала колонку «Действия» (просили 220, давали 130),
   текст рвался на пять строк и вытягивал строку таблицы */
.send-note { display: block; width: 13rem; white-space: normal; line-height: 1.3; }
</style>
