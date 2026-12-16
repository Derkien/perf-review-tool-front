<template>
  <div class="page">
    <h1>Админ</h1>
    <!-- подразделы — URL-роуты (/admin/dictionaries и т.д.): рефреш и ссылки
         сохраняют раздел (единое правило навигации, приёмка 16.11) -->
    <!-- меню — группы по цели с подписями (03-UI-DESIGN §7): группа целиком
         переносится на новый ряд, группа без доступных разделов скрыта -->
    <nav class="admin-menu" data-testid="admin-menu" aria-label="Разделы админки">
      <div v-for="g in menuGroups" :key="g.title" class="admin-group">
        <span class="admin-group-title">{{ g.title }}</span>
        <button v-for="sec in g.sections" :key="sec" type="button" role="tab"
                class="admin-tab" :aria-selected="sec === activeSection"
                :data-testid="`admin-tab-${sec}`" @click="goSection(sec)">
          {{ SECTION_LABELS[sec] }}
        </button>
      </div>
    </nav>
    <Tabs :value="activeSection">
      <TabPanels>
        <TabPanel value="users" aria-label="Пользователи и роли">
          <div class="assign-row">
            <InputText v-model="assignEmail" placeholder="email сотрудника" size="small" />
            <Select v-model="assignRole" :options="roles" size="small" />
            <Button label="Назначить роль" size="small" @click="assignByEmail" />
            <span class="muted">Пользователь создаётся заранее — при первом входе по SSO/email роль уже ждёт его.</span>
          </div>
          <AppTable :value="filteredUsers" size="small" edit-mode="cell"
                     scrollable scroll-height="560px" table-testid="users">
            <!-- список пользователей приходит целиком — фильтры применяются на клиенте -->
            <template #filters>
              <Select v-model="userRole" :options="roleOptions" option-label="label" option-value="value"
                      placeholder="Роль" size="small" show-clear class="f-field" data-testid="filter-user-role" />
              <Select v-model="userTeam" :options="teamOptions" placeholder="Команда" size="small"
                      show-clear class="f-field" data-testid="filter-user-team" />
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
            <Column field="team" header="Команда" sortable />
            <Column field="has_logged_in" header="Входил" sortable>
              <template #body="{ data: u }">
                <Tag :value="u.has_logged_in ? 'да' : 'ещё нет'"
                     :severity="u.has_logged_in ? 'success' : 'secondary'" />
              </template>
            </Column>
            <Column field="role" header="Роль" sortable>
              <template #editor="{ data: u }">
                <Select v-model="u.role" :options="roles" @change="patchUser(u)" />
              </template>
              <template #body="{ data: u }"><Tag :value="u.role" severity="secondary" /></template>
            </Column>
            <Column field="is_active" header="Активен" sortable>
              <template #body="{ data: u }">
                <Tag :value="u.is_active ? 'да' : 'нет'" :severity="u.is_active ? 'success' : 'danger'" />
              </template>
            </Column>
          </AppTable>
        </TabPanel>
        <TabPanel value="settings" aria-label="Настройки цикла">
          <h2 style="margin:0 0 6px">Схема цикла перф-ревью</h2>
          <p class="muted" style="font-size:.82rem; margin:0 0 8px">
            Стадии и переходы стейт-машины. Значок <b>i</b> у стадии — что на ней
            происходит и условия перехода дальше; гейты включаются блоком
            «Валидаторы переходов» ниже.
          </p>
          <WorkflowSchema />
          <h2 style="margin:18px 0 8px">Параметры форм</h2>
          <div class="settings">
            <label>Мин. достижений <InputNumber v-model="s.self_min_ach" @update:model-value="save(s)" /></label>
            <label>Макс. достижений <InputNumber v-model="s.self_max_ach" @update:model-value="save(s)" /></label>
            <label>Длина достижения <InputNumber v-model="s.self_max_chars" @update:model-value="save(s)" /></label>
            <label>Мин. пиров <InputNumber v-model="s.peers_min" @update:model-value="save(s)" /></label>
            <label>Макс. пиров <InputNumber v-model="s.peers_max" @update:model-value="save(s)" /></label>
            <label>Веса: пиры <InputNumber v-model="w.peers" :min-fraction-digits="2" :max-fraction-digits="2" @update:model-value="saveWeights" /></label>
            <label>лин. <InputNumber v-model="w.line" :min-fraction-digits="2" :max-fraction-digits="2" @update:model-value="saveWeights" /></label>
            <label>функц. <InputNumber v-model="w.functional" :min-fraction-digits="2" :max-fraction-digits="2" @update:model-value="saveWeights" /></label>
            <label>матрица <InputNumber v-model="w.matrix" :min-fraction-digits="2" :max-fraction-digits="2" @update:model-value="saveWeights" /></label>
            <label>эффективность <InputNumber v-model="w.efficiency" :min-fraction-digits="2" :max-fraction-digits="2" @update:model-value="saveWeights" /></label>
          </div>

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
            <label v-tooltip.top="'Минимальный период между запусками сессии сотруднику; администратор обходит с причиной'">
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
        </TabPanel>
        <TabPanel value="schemas" aria-label="Матрицы компетенций">
          <CompetencySchemasTab />
        </TabPanel>
        <TabPanel value="dictionaries" aria-label="Справочники">
          <DictionariesTab />
        </TabPanel>
      <TabPanel value="schemas-coverage" aria-label="Покрытие схем">
        <SchemasCoverageTab />
      </TabPanel>
        <!-- вкладка «Запуски» — сущность: список (/admin/reassessment), мастер
             (…/new), карточка (…/:id). Список живёт в KeepAlive — возврат из
             карточки показывает его с прежними фильтрами -->
        <TabPanel value="reassessment" aria-label="Запуски">
          <KeepAlive include="ReassessmentTab">
            <LaunchWizardView v-if="launchEntity === 'new'" />
            <LaunchView v-else-if="launchId" :key="launchId" :launch-id="launchId" />
            <ReassessmentTab v-else />
          </KeepAlive>
        </TabPanel>
        <TabPanel value="assessment-sessions" aria-label="Ассесмент-сессии">
          <AssessmentSessionsTab />
        </TabPanel>
        <TabPanel value="assignments" aria-label="Задания">
          <AdminAssignmentsTab />
        </TabPanel>
        <TabPanel value="activity" aria-label="Активность и аудит">
          <div class="head-row">
            <h2 style="margin:0">Действия пользователей (навигация)</h2>
            <Button icon="pi pi-refresh" text rounded size="small" aria-label="Обновить"
                    v-tooltip.top="'Перечитать журналы'" @click="refreshJournals" />
          </div>
          <AppTable :value="activity" size="small" table-testid="activity" :loading="actLoading" row-key="id"
                     lazy :rows="JOURNAL_PAGE_SIZE" :paginator="actTotal > JOURNAL_PAGE_SIZE"
                     :total-records="actTotal" :total="actTotal" :first="(actPage - 1) * JOURNAL_PAGE_SIZE"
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
          <h2>Аудит изменений (с diff)</h2>
          <AppTable :value="audit" size="small" table-testid="audit" :loading="audLoading" row-key="id"
                     lazy :rows="JOURNAL_PAGE_SIZE" :paginator="audTotal > JOURNAL_PAGE_SIZE"
                     :total-records="audTotal" :total="audTotal" :first="(audPage - 1) * JOURNAL_PAGE_SIZE"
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
        </TabPanel>
        <TabPanel value="outbox" aria-label="Лог рассылки">
          <OutboxLogTab />
        </TabPanel>
        <TabPanel value="rights" aria-label="Права доступа">
          <p class="muted">
            Матрица прав: роли × пермишены (fixes5). Роль <b>{{ superuserRole }}</b> — неявный
            суперпользователь (все права всегда) и в матрице не нуждается. Изменения применяются
            сразу и действуют со следующего входа пользователя.
          </p>
          <p v-if="!catalog" class="muted">Загрузка каталога прав…</p>
          <div v-for="group in permissionGroups" :key="group.name" class="rights-group">
            <h3 class="rights-title">{{ group.name }}</h3>
            <AppTable :value="matrixRows" size="small" scrollable>
              <Column field="role" header="Роль" class="role-col">
                <template #body="{ data: r }">
                  <Tag :value="roleLabels[r.role] || r.role" severity="secondary" />
                </template>
              </Column>
              <Column v-for="p in group.perms" :key="p.code" style="min-width:130px">
                <template #header>
                  <span v-tooltip.top="p.code">{{ p.title }}</span>
                </template>
                <template #body="{ data: r }">
                  <Checkbox :model-value="(matrix[r.role] || []).includes(p.code)" binary
                            :disabled="r.role === superuserRole"
                            @update:model-value="toggleRight(r.role, p.code)" />
                </template>
              </Column>
            </AppTable>
          </div>
        </TabPanel>
        <TabPanel value="rules" aria-label="Правила повышений">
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
import { computed, onMounted, ref, watch } from 'vue'
import Checkbox from 'primevue/checkbox'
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
import WorkflowSchema from '../components/WorkflowSchema.vue'
import CompetencySchemasTab from '../components/CompetencySchemasTab.vue'
import DictionariesTab from '../components/DictionariesTab.vue'
import SchemasCoverageTab from '../components/SchemasCoverageTab.vue'
import ReassessmentTab from '../components/ReassessmentTab.vue'
import LaunchView from '../components/LaunchView.vue'
import LaunchWizardView from '../components/LaunchWizardView.vue'
import AssessmentSessionsTab from '../components/AssessmentSessionsTab.vue'
import AdminAssignmentsTab from '../components/AdminAssignmentsTab.vue'
import OutboxLogTab from '../components/OutboxLogTab.vue'
import { adminApi } from '../api/endpoints'
import type { ActivityPage, ActivityRow, AuditPage, AuditRow, PermissionsCatalog } from '../api/endpoints'
import { useServerSort } from '../composables/useServerSort'
import { errMsg } from '../api/errors'
import { useAuth } from '../stores/auth'
import { useRoute, useRouter } from 'vue-router'
import { useToast } from 'primevue/usetoast'

const toast = useToast()
const auth = useAuth()

// --- URL-роутинг подразделов админки: раздел = параметр пути, рефреш сохраняет ---
const SECTION_LABELS: Record<string, string> = {
  users: 'Пользователи и роли', rights: 'Права доступа',
  settings: 'Настройки цикла', rules: 'Правила повышений',
  schemas: 'Матрицы компетенций', dictionaries: 'Справочники',
  'schemas-coverage': 'Покрытие схем',
  reassessment: 'Запуски', 'assessment-sessions': 'Ассесмент-сессии', assignments: 'Задания',
  activity: 'Активность и аудит', outbox: 'Лог рассылки',
}
const SECTION_PERMS: Record<string, string | undefined> = {
  users: undefined, settings: undefined, schemas: 'ROLE_U_COMPETENCY_MATRIX',
  dictionaries: 'ROLE_U_COMPETENCY_MATRIX',
  'schemas-coverage': 'ROLE_U_COMPETENCY_MATRIX',
  reassessment: 'ROLE_U_COMPETENCY_REASSESSMENT',
  'assessment-sessions': 'ROLE_U_COMPETENCY_REASSESSMENT',
  assignments: 'ROLE_U_ASSIGNMENTS', rules: undefined, activity: undefined,
  outbox: 'ROLE_R_DELIVERY_LOG', rights: undefined,
}
// группы меню по цели (03-UI-DESIGN §7); порядок разделов — по группам
const MENU_GROUPS: { title: string; sections: string[] }[] = [
  { title: 'Доступ', sections: ['users', 'rights'] },
  { title: 'Цикл ревью', sections: ['settings', 'rules'] },
  { title: 'Компетенции', sections: ['schemas', 'dictionaries', 'schemas-coverage'] },
  { title: 'Оценки', sections: ['reassessment', 'assessment-sessions', 'assignments'] },
  { title: 'Контроль', sections: ['activity', 'outbox'] },
]
const availableSections = computed(() =>
  Object.keys(SECTION_PERMS).filter((s) => {
    const perm = SECTION_PERMS[s]
    return !perm || auth.can(perm)
  }))
// группа без доступных пользователю разделов не показывается
const menuGroups = computed(() =>
  MENU_GROUPS
    .map((g) => ({ title: g.title,
                   sections: g.sections.filter((sec) => availableSections.value.includes(sec)) }))
    .filter((g) => g.sections.length))
const route = useRoute()
const router = useRouter()
const activeSection = computed(() => {
  const section = String(route.params?.section || '')
  return availableSections.value.includes(section) ? section : availableSections.value[0]
})
function goSection(section: string | number | undefined) {
  if (!section) return
  void router.push(`/admin/${section}`)
}
/** что открыто во вкладке «Запуски»: '' — список, 'new' — мастер, иначе id запуска */
const launchEntity = computed(() => String(route.params?.id || ''))
const launchId = computed(() => launchEntity.value !== 'new' && /^\d+$/.test(launchEntity.value)
  ? Number(launchEntity.value) : 0)
// недоступный/чужой раздел в URL — замена на первый доступный (URL остаётся честным)
watch(activeSection, (s) => {
  if (String(route.params?.section || 'users') !== s) void router.replace(`/admin/${s}`)
}, { immediate: true })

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
const userTeam = ref<string | null>(null)
const roleOptions = roles.map((role) => ({ label: roleLabels[role] || role, value: role }))
const teamOptions = computed(() =>
  [...new Set(users.value.map((u: any) => u.team).filter(Boolean))]
    .sort((a: string, b: string) => a.localeCompare(b, 'ru')))
const filteredUsers = computed(() => users.value.filter((u: any) => {
  if (userRole.value && u.role !== userRole.value) return false
  if (userTeam.value && u.team !== userTeam.value) return false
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

// --- матрица прав (fixes5): каталог приезжает с бэкенда, никакие коды не хардкодятся ---
const catalog = ref<PermissionsCatalog | null>(null)
const matrix = ref<Record<string, string[]>>({})
const superuserRole = computed(() => catalog.value?.superuser_role || 'admin')
const matrixRows = computed(() =>
  (catalog.value?.roles || [])
    .filter((role) => role !== superuserRole.value)
    .map((role) => ({ role })))
const permissionGroups = computed(() => {
  const byGroup = new Map<string, { code: string; title: string }[]>()
  for (const p of catalog.value?.permissions || []) {
    if (!byGroup.has(p.group)) byGroup.set(p.group, [])
    byGroup.get(p.group)!.push({ code: p.code, title: p.title })
  }
  return [...byGroup.entries()].map(([name, perms]) => ({ name, perms }))
})

onMounted(async () => {
  users.value = await adminApi.users()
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
  await loadRights()
  loadActivity()
  loadAudit()
})

async function loadRights() {
  catalog.value = await adminApi.permissionsCatalog()
  matrix.value = { ...catalog.value.matrix }
}

async function toggleRight(role: string, perm: string) {
  const cur = new Set(matrix.value[role] || [])
  const enabled = !cur.has(perm)
  if (enabled) cur.add(perm)
  else cur.delete(perm)
  matrix.value = { ...matrix.value, [role]: Array.from(cur) }
  try {
    await adminApi.putSettings({ role_permissions: matrix.value })
    toast.add({  severity: 'success',
      summary: `${roleLabels[role] || role}: ${perm} ${enabled ? 'включено' : 'выключено'}`, life: 4000 })
  } catch (e) {
    toast.add({  severity: 'error', summary: 'Не сохранено', detail: errMsg(e), life: 8000 })
    await loadRights()
  }
}

async function loadActivity() {
  actLoading.value = true
  try {
    const res = await adminApi.activity({
      section: actSection.value || undefined, type: actType.value || undefined,
      q: actQ.value.trim() || undefined,
      page: actPage.value, page_size: JOURNAL_PAGE_SIZE, ...actSort.query(),
    })
    activity.value = res.items
    actTotal.value = res.total
    actFacets.value = res.facets
  } catch { /* недоступно */ } finally { actLoading.value = false }
}

function reloadActivity() { actPage.value = 1; loadActivity() }
function onActPage(p: number) { actPage.value = p; loadActivity() }
let actDebounce: ReturnType<typeof setTimeout> | undefined
function onActSearch() {
  clearTimeout(actDebounce)
  actDebounce = setTimeout(reloadActivity, 300)
}

async function loadAudit() {
  audLoading.value = true
  try {
    const res = await adminApi.audit({
      entity: audEntity.value || undefined, action: audAction.value || undefined,
      q: audQ.value.trim() || undefined,
      page: audPage.value, page_size: JOURNAL_PAGE_SIZE, ...audSort.query(),
    })
    audit.value = res.items
    audTotal.value = res.total
    audFacets.value = res.facets
  } catch { /* недоступно */ } finally { audLoading.value = false }
}

function reloadAudit() { audPage.value = 1; loadAudit() }
function onAudPage(p: number) { audPage.value = p; loadAudit() }
let audDebounce: ReturnType<typeof setTimeout> | undefined
function onAudSearch() {
  clearTimeout(audDebounce)
  audDebounce = setTimeout(reloadAudit, 300)
}

/** «Обновить» над журналами — перечитать оба на текущих фильтрах */
function refreshJournals() { loadActivity(); loadAudit() }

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
  } catch (e) {
    toast.add({  severity: 'error', summary: 'Ошибка', detail: errMsg(e), life: 8000 })
  }
}

async function patchUser(u: any) {
  await adminApi.patchUser(u.id, { role: u.role })
  toast.add({  severity: 'success', summary: `${u.email} → ${u.role}`, life: 4000 })
}
async function save(cur: any) {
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
/* меню админки: группы с подписями переносятся на новый ряд целиком (§7 дизайн-схемы) */
.admin-menu { display: flex; flex-wrap: wrap; gap: 0 26px; margin-bottom: 6px; }
.admin-group { display: flex; align-items: center; gap: 2px; }
.admin-group-title { font-size: 0.78rem; color: #64748b; margin-right: 8px; white-space: nowrap; }
.admin-tab { border: 0; background: none; cursor: pointer; font-family: inherit; font-size: 0.9rem;
  color: #334155; padding: 8px 12px; border-bottom: 2px solid transparent; white-space: nowrap; }
.admin-tab:hover { color: #0f172a; }
.admin-tab[aria-selected="true"] { color: #0f172a; font-weight: 600; border-bottom-color: #6366f1; }
.assign-row { display: flex; gap: 10px; align-items: center; margin-bottom: 10px; flex-wrap: wrap; }
.ulink { color: #2563eb; text-decoration: none; }
.ulink:hover { text-decoration: underline; }
.settings { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; }
.settings label { display: flex; flex-direction: column; gap: 6px; font-size: 0.85rem; }
.head-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.small { font-size: 0.78rem; }
.diff { font-size: 0.72rem; max-width: 480px; overflow: auto; background: #f8fafc; padding: 6px; border-radius: 6px; }
.rights-group { margin-bottom: 18px; }
.delegate-block { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px; }
.delegate-block label { display: flex; flex-direction: column; gap: 6px; font-size: 0.85rem; }
.rights-title { margin: 10px 0 6px; font-size: 0.95rem; }
.role-col { min-width: 120px; }
</style>
