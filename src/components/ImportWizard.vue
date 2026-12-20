<template>
  <!-- Мастер импорта (change external-hr-events, доработка 20.12): пакет проходит ступени
       Проверка → Настройки → Что изменится → Применение → Результат. Дальняя открытая
       ступень — та, на которой стоит пакет (считает сервер): дальше не пройти, пока не
       устранены ошибки и не подтверждены настройки; назад можно всегда. Применение —
       только с обзора последствий и через подтверждение; применённый, отказавший и
       истёкший пакет — тот же вид без действий -->
  <section class="wizard" :data-testid="`import-panel-${draft.id}`">
    <div class="wizard-head">
      <div>
        <h2 class="wizard-title" data-testid="import-draft-title">
          {{ draft.status === 'draft' ? 'Черновик' : 'Пакет' }} #{{ draft.id }}
          <span class="muted">· {{ importTypeLabel(draft.type) }} — {{ draft.filename || 'без имени' }}</span>
        </h2>
        <p class="muted small wizard-meta" data-testid="import-draft-meta">
          {{ importWhen(draft.created_at) }} · загрузил {{ draft.author_email || '—' }}
          <template v-if="draft.month"> · месяц {{ draft.month }}</template>
          <template v-if="draft.replace_of"> · заменил черновик #{{ draft.replace_of }}</template>
          <template v-if="draft.applied_at"> · применён {{ importWhen(draft.applied_at) }}</template>
        </p>
      </div>
      <div class="wizard-head-actions">
        <Tag :value="draft.status_label" :severity="IMPORT_STATUS_SEVERITY[draft.status]"
             data-testid="import-status" />
        <Button v-if="isDraft" icon="pi pi-trash" label="Удалить черновик" size="small" severity="danger" text
                data-testid="import-delete" @click="remove" />
        <Button icon="pi pi-times" text rounded size="small" severity="secondary"
                :aria-label="closeLabel" v-tooltip.top="closeLabel" data-testid="import-draft-close"
                @click="close" />
      </div>
    </div>

    <Message v-if="draft.status === 'failed'" severity="error" :closable="false" data-testid="import-verdict">
      Применение не удалось — изменения откатаны целиком, данные не изменились, администраторы
      уведомлены. Причина: {{ draft.fail_reason }}. Загрузите файл заново на странице направления.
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
            Строк в файле: <b>{{ draft.rows_total }}</b> · проходит проверку: <b>{{ draft.rows_ok }}</b>
            <span v-if="draft.rows_errors"> · с ошибками: <b class="warn">{{ draft.rows_errors }}</b></span>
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
                <AppTable :value="draft.preview" :rows="20" table-testid="import-rows"
                          empty-text="Строк не распознано">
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
          <div v-else-if="draft.type === 'competency-schema'" class="setting">
            <Checkbox v-model="force" binary input-id="schema-force" :disabled="!isDraft" data-testid="schema-force" />
            <label for="schema-force">Создать версии и для пар, которые не изменились</label>
          </div>
          <div v-if="isDraft" class="step-actions">
            <Button icon="pi pi-arrow-left" label="К проверке" size="small" severity="secondary" text
                    data-testid="import-settings-back" @click="goTo(num('check'))" />
            <span class="spacer" />
            <Button icon="pi pi-check" label="Подтвердить настройки" size="small" :loading="saving"
                    :disabled="draft.type === 'history' && !cycleName.trim()" data-testid="import-settings-confirm"
                    @click="confirmSettings" />
          </div>
        </StepPanel>

        <!-- 3. Что изменится: перечень предстоящих действий — по группам, со списками и
             ссылками на карточки; применение — отсюда, после подтверждения -->
        <StepPanel v-if="has('review')" :value="num('review')">
          <Message severity="secondary" :closable="false" data-testid="import-impact-note">
            {{ impactNote }}
          </Message>
          <template v-if="draft.type === 'staff'">
            <div v-if="changes" class="changes">
              <section v-if="changes.create.length" class="group" data-testid="changes-create">
                <h3>{{ isDraft ? 'Создать сотрудников' : 'Создано сотрудников' }} ({{ changes.create.length }})</h3>
                <AppTable :value="changes.create" :rows="10" table-testid="changes-create-table">
                  <Column field="fio" header="Сотрудник" style="min-width: 220px">
                    <template #body="{ data: c }">{{ c.fio || '—' }} <span class="muted">· {{ c.email }}</span></template>
                  </Column>
                  <Column field="position" header="Должность" style="min-width: 180px">
                    <template #body="{ data: c }">{{ c.position || '—' }}</template>
                  </Column>
                  <Column field="grade" header="Грейд" style="width: 120px" />
                  <Column field="unit" header="Подразделение" style="min-width: 220px">
                    <template #body="{ data: c }">{{ c.unit || '—' }}</template>
                  </Column>
                </AppTable>
              </section>
              <section v-if="changes.update.length" class="group" data-testid="changes-update">
                <h3>{{ isDraft ? 'Изменить сотрудников' : 'Изменено сотрудников' }} ({{ changes.update.length }})</h3>
                <AppTable :value="changes.update" :rows="10" table-testid="changes-update-table">
                  <Column field="fio" header="Сотрудник" style="min-width: 220px">
                    <template #body="{ data: c }">
                      <router-link :to="`/staff/${c.id}`" class="ulink" data-testid="changes-update-link">{{ c.fio || c.email }}</router-link>
                    </template>
                  </Column>
                  <Column header="Что изменится" style="min-width: 420px">
                    <template #body="{ data: c }">
                      <ul class="fields">
                        <li v-for="f in c.fields" :key="f.field">
                          <b>{{ f.field }}</b>: {{ f.old }} → <b>{{ f.new }}</b>
                        </li>
                      </ul>
                    </template>
                  </Column>
                </AppTable>
              </section>
              <section v-if="deactivateOn && changes.deactivate.length" class="group" data-testid="changes-deactivate">
                <h3>{{ isDraft ? 'Деактивировать' : 'Деактивировано' }} ({{ changes.deactivate.length }})</h3>
                <p class="muted small">Доступ к системе приостанавливается, открытые задания отменяются.</p>
                <ul class="people">
                  <li v-for="d in changes.deactivate" :key="d.id">
                    <router-link :to="`/staff/${d.id}`" class="ulink">{{ d.fio || d.email }}</router-link>
                  </li>
                </ul>
              </section>
              <section v-if="changes.new_units.length" class="group" data-testid="changes-new-units">
                <h3>{{ isDraft ? 'Создать подразделения' : 'Создано подразделений' }} ({{ changes.new_units.length }})</h3>
                <ul class="people">
                  <li v-for="u in changes.new_units" :key="u">{{ u }}</li>
                </ul>
              </section>
            </div>
            <!-- руководители подразделений (change org-unit-heads): последствия пакета —
                 до применения; нечего менять — блока нет -->
            <div v-if="unitHeads" class="unit-heads" data-testid="unit-heads-preview">
              <b>Руководители подразделений</b>
              <template v-if="unitHeads.set.length">
                <p data-testid="unit-heads-set">Станут руководителями ({{ unitHeads.set.length }}):</p>
                <ul>
                  <li v-for="s in unitHeads.set" :key="s.path">
                    {{ s.path }} — {{ s.employee_name }} ({{ ORG_UNIT_HEAD_SOURCE[s.source] }})
                  </li>
                </ul>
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
            <!-- кадровые события: что процедура сделает по каждому месту, до применения;
                 события деактивации — только когда настройка включена -->
            <HrEventsBlock v-if="hrEvents.length" :events="hrEvents" :pending="hrPending"
                           :applied="!isDraft" testid="hr-preview" />
            <p v-if="hrEvents.length && isDraft && (canSeeDecisions || canSeeIncoming)" class="muted hr-note">
              <template v-if="canSeeDecisions">Места в режиме «На утверждении» применение не трогает —
                их решения в
                <router-link to="/admin/hr-decisions" class="ulink" data-testid="hr-decisions-link">«Решениях по событиям»</router-link>; </template>
              <template v-if="canSeeIncoming">что сделано применением — в
                <router-link to="/admin/incoming" class="ulink" data-testid="hr-incoming-link">«Пакетах импорта»</router-link>.</template>
            </p>
          </template>
          <div v-if="isDraft" class="step-actions">
            <Button icon="pi pi-arrow-left" :label="has('settings') ? 'К настройкам' : 'К проверке'" size="small"
                    severity="secondary" text data-testid="import-review-back"
                    @click="goTo(num(has('settings') ? 'settings' : 'check'))" />
            <span class="spacer" />
            <Button icon="pi pi-check" label="Применить" size="small" severity="success" :loading="busy"
                    :disabled="!draft.ready" data-testid="import-apply" @click="apply" />
          </div>
        </StepPanel>

        <!-- 4. Применение → Результат: применённый пакет — итог, что сделано, где посмотреть -->
        <StepPanel v-if="has('result')" :value="num('result')">
          <template v-if="draft.status === 'applied'">
            <p class="step-lead" data-testid="import-result-summary">
              Применён {{ importWhen(draft.applied_at) }}: {{ rowsTally(draft, 'применено') }}.
              <span v-if="draft.summary">Итог: {{ draft.summary }}</span>
            </p>
            <HrEventsBlock v-if="appliedEvents.length" :events="appliedEvents" :pending="hrAppliedPending"
                           applied testid="hr-applied" />
            <div class="result-links">
              <h3>Где посмотреть</h3>
              <ul>
                <li v-if="canSeeIncoming">
                  <router-link :to="`/admin/incoming/${draft.id}`" class="ulink" data-testid="import-result-card">
                    Карточка пакета — переходы и аудит по этому файлу</router-link>
                </li>
                <li v-if="canSeeJournal"><router-link to="/admin/transitions-journal" class="ulink">Журнал переходов</router-link></li>
                <li v-if="canSeeDecisions"><router-link to="/admin/hr-decisions" class="ulink">Решения по событиям</router-link></li>
                <li><router-link :to="typeHome" class="ulink">{{ closeLabel }}</router-link></li>
              </ul>
            </div>
          </template>
          <p v-else-if="draft.status === 'expired'" class="step-lead">
            Срок черновика истёк. Чтобы продолжить, загрузите файл на странице направления —
            настройки черновика перенесутся в новый.
          </p>
          <p v-else class="muted">Применение ещё не запускалось.</p>
          <div class="step-actions">
            <Button icon="pi pi-arrow-right" label="Готово" size="small" data-testid="import-result-done" @click="close" />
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
import HrEventsBlock from './HrEventsBlock.vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Column from 'primevue/column'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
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
import { IMPORT_STEPS, IMPORT_STATUS_SEVERITY, draftVerdict, importWhen, rowCell, rowsTally, saveBlob,
  type Deactivation, type ImportChanges, type ImportDraft, type ImportStep } from '../domain/importBatch'
import { importTypeLabel } from '../domain/importTypes'
import { staffDetails, staffIdsLink } from '../domain/confirmDetails'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useBack } from '../composables/useBack'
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
const canSeeIncoming = auth.can('ROLE_R_AUDIT')
const canSeeDecisions = auth.can('ROLE_U_SETTINGS')
const canSeeJournal = auth.can('ROLE_R_AUDIT')
const canEditDictionaries = auth.can('ROLE_C_IMPORT')
/** закрыть мастер — к странице направления импорта */
const typeHome = computed(() => `/imports/${props.draft.type}`)
const close = useBack(typeHome.value)
const closeLabel = `К импорту: ${importTypeLabel(props.draft.type)}`

const isDraft = computed(() => props.draft.status === 'draft')
const busy = ref(false)
const saving = ref(false)
const downloading = ref(false)
const adding = ref<number | null>(null)
/** вкладка ступени «Проверка»: ошибки файла (по умолчанию) или распознанные строки */
const checkTab = ref('errors')

// --- ступени: «Настройки» есть только у направлений с настраиваемым; дальняя открытая
//     ступень — та, где стоит пакет (сервер): применённый — результат, отказавший — обзор,
//     истёкший — проверка
const SETTINGS_TYPES = ['staff', 'history', 'competency-schema']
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
const force = ref(false)
/** форма настроек — из настроек пакета (перечитанный пакет обновляет форму) */
watch(() => props.draft.settings, (s) => {
  deactivate.value = Boolean(s?.deactivate_missing)
  cycleName.value = s?.cycle_name ?? ''
  force.value = Boolean(s?.force)
}, { immediate: true })
/** деактивация включена в сохранённых настройках — их исполняет применение; обзор и
 *  модалка показывают последствия по ним, а не по ещё не подтверждённой форме */
const deactivateOn = computed(() => Boolean(props.draft.settings?.deactivate_missing))
async function confirmSettings() {
  const type = props.draft.type
  const values: Record<string, unknown> = type === 'staff' ? { deactivate_missing: deactivate.value }
    : type === 'history' ? { cycle_name: cycleName.value.trim() }
    : { force: force.value }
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
      ? 'Пакет применён. Что сделано применением по каждому месту — на ступени «Результат»; записи переходов и аудита — в карточке пакета.'
      : `Пакет применён — данные обновлены по этому файлу. Итог: ${d.summary}`
  }
  if (d.status === 'expired') {
    return 'Срок черновика истёк: применить его нельзя. Загрузите файл на странице направления — настройки перенесутся.'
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
    case 'competency':
      return 'По файлу создадутся черновые версии схем матриц (soft и hard). Активные схемы не '
        + 'изменятся — публикация в разделе «Матрицы компетенций».'
    default:
      return ''
  }
})

// --- 3. Что изменится: перечень действий — группы со списками и ссылками
const changes = computed<ImportChanges | null>(() => props.draft.changes ?? null)
/** кого деактивирует настройка — называет черновик (тип «Кадровая матрица») */
const toDeactivate = computed<Deactivation[]>(() => props.draft.report?.to_deactivate || [])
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
    const ok = await confirmDialog.ask({
      header: `Применить пакет — ${importTypeLabel(d.type)}?`,
      message: `Строки пакета: ${rowsTally(d, 'будет применено')}.`
        + (d.type === 'staff' ? ` Создать сотрудников: ${created}, изменить: ${updated}.` : '')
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
.wizard { margin-top: 16px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
.wizard-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.wizard-title { margin: 0; font-size: 1.1rem; }
.wizard-meta { margin: 2px 0 0; }
.wizard-head-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.step-lead { margin: 0 0 10px; }
.step-note { margin: 8px 0 0; }
.step-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 12px; }
.spacer { flex: 1; }
.setting { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }
.absent { margin-bottom: 8px; }
.changes { display: grid; gap: 12px; }
.group h3 { margin: 0 0 6px; font-size: 0.95rem; }
.group p { margin: 0 0 4px; }
.fields, .people, .group ul { margin: 0; padding-left: 22px; }
.unit-heads { margin: 12px 0; font-size: 0.9rem; }
.unit-heads p { margin: 6px 0 2px; }
.unit-heads ul { margin: 0; padding-left: 22px; }
.unit-heads .warn { color: var(--t-warn); }
.hr-note { margin: 0; font-size: 0.82rem; }
.hr-note .ulink { color: var(--t-primary); text-decoration: none; }
.result-links ul { margin: 0; padding-left: 22px; }
.result-links h3 { margin: 12px 0 6px; font-size: 0.95rem; }
.warn { color: var(--t-warn); }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>
