<template>
  <!-- Черновик пакета импорта — проверочный барьер (change external-hr-events, quality
       gate): что распознано, что будет пропущено и что изменит применение. Применение —
       только отсюда и только через подтверждение; применённый пакет и пакет с ошибкой
       применения — тот же вид без действий -->
  <section class="draft" :data-testid="`import-panel-${draft.id}`">
    <div class="draft-head">
      <div>
        <h2 class="draft-title" data-testid="import-draft-title">
          {{ draft.status === 'draft' ? 'Черновик' : 'Пакет' }} #{{ draft.id }}
          <span class="muted">· {{ importTypeLabel(draft.type) }} — {{ draft.filename || 'без имени' }}</span>
        </h2>
        <p class="muted small draft-meta" data-testid="import-draft-meta">
          {{ importWhen(draft.created_at) }} · загрузил {{ draft.author_email || '—' }}
          <template v-if="draft.month"> · месяц {{ draft.month }}</template>
          <template v-if="draft.replace_of"> · заменил черновик #{{ draft.replace_of }}</template>
          <template v-if="draft.applied_at"> · применён {{ importWhen(draft.applied_at) }}</template>
        </p>
      </div>
      <div class="draft-head-actions">
        <Tag :value="draft.status_label" :severity="IMPORT_STATUS_SEVERITY[draft.status]"
             data-testid="import-status" />
        <Button icon="pi pi-times" text rounded size="small" severity="secondary"
                aria-label="Закрыть" v-tooltip.top="'Закрыть'" data-testid="import-draft-close"
                @click="close" />
      </div>
    </div>

    <Message v-if="draft.status === 'failed'" severity="error" :closable="false" data-testid="import-verdict">
      Применение не удалось — изменения откатаны целиком, данные не изменились, администраторы
      уведомлены. Причина: {{ draft.fail_reason }}. Исправьте причину и загрузите файл заново.
    </Message>
    <Message v-else :severity="verdict.severity" :closable="false" data-testid="import-verdict">
      {{ verdict.text }}
    </Message>

    <Tabs :value="tab" class="draft-tabs" lazy @update:value="setTab">
      <TabList>
        <Tab value="check">Проверка<span v-if="draft.conflicts.length" class="tab-count">{{ draft.conflicts.length }}</span></Tab>
        <Tab value="impact">Что изменится</Tab>
        <Tab value="data">Данные</Tab>
      </TabList>
      <TabPanels>
        <TabPanel value="check">
          <AppTable v-if="draft.conflicts.length" :value="filteredConflicts" size="small" :rows="20"
                    scrollable table-testid="import-conflicts" empty-text="Ошибок с такими фильтрами нет">
            <template #filters>
              <span class="f-search">
                <i class="pi pi-search" />
                <InputText v-model="fQ" placeholder="Поиск: сотрудник, причина" size="small" class="w100"
                           data-testid="import-conflicts-q" />
              </span>
            </template>
            <template #actions>
              <Button icon="pi pi-download" label="Выгрузить ошибки" size="small" severity="secondary"
                      :loading="downloading" data-testid="import-errors-file" @click="downloadErrors" />
            </template>
            <Column field="row" header="Строка" sortable style="width: 90px" />
            <Column field="subject" header="Кого касается" style="min-width: 260px" />
            <Column field="reason" header="Причина" style="min-width: 360px" />
          </AppTable>
          <Message v-else :severity="isDraft && draft.ready ? 'success' : 'warn'" :closable="false"
                   data-testid="import-check-clean">
            <template v-if="!draft.rows_total">В файле не распознано ни одной строки.</template>
            <template v-else>Ошибок проверки нет{{ isDraft ? ' — все строки будут применены' : '' }}.</template>
          </Message>
        </TabPanel>

        <TabPanel value="impact">
          <Message severity="secondary" :closable="false" data-testid="import-impact-note">
            {{ impactNote }}
          </Message>
          <template v-if="draft.type === 'staff'">
            <!-- расчёт «что будет» — только у черновика: у применённого пакета показано сделанное -->
            <template v-if="isDraft">
            <div v-if="toDeactivate.length" class="deactivate">
              <Checkbox v-model="deactivate" binary input-id="deactivate-missing" :disabled="!isDraft"
                        data-testid="deactivate-missing" />
              <label for="deactivate-missing">Деактивировать отсутствующих в файле ({{ toDeactivate.length }})</label>
            </div>
            <Tag v-if="toDeactivate.length" class="absent" data-testid="to-deactivate"
                 :value="(deactivate ? 'Будут деактивированы: ' : 'Нет в файле (останутся активными): ') + absentNames"
                 :severity="deactivate ? 'warn' : 'secondary'" />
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
            </template>
            <!-- кадровые события: что процедура сделает по каждому месту, до применения;
                 события деактивации — только когда пакет пойдёт с деактивацией отсутствующих -->
            <HrEventsBlock v-if="hrEvents.length" :events="hrEvents" :pending="hrPending"
                           :applied="!isDraft" testid="hr-preview" />
            <p v-if="hrEvents.length && (canSeeDecisions || canSeeIncoming)" class="muted hr-note">
              <template v-if="canSeeDecisions">Места в режиме «На утверждении» применение не трогает —
                их решения в
                <router-link to="/admin/hr-decisions" class="ulink" data-testid="hr-decisions-link">«Решениях по событиям»</router-link>; </template>
              <template v-if="canSeeIncoming">что сделано применением — в
                <router-link to="/admin/incoming" class="ulink" data-testid="hr-incoming-link">«Пакетах импорта»</router-link>.</template>
            </p>
          </template>
        </TabPanel>

        <TabPanel value="data">
          <!-- распознанные строки: колонки с подписями с сервера; строки, названные
               в проверке, помечены — пропущенная и строка с замечанием -->
          <AppTable :value="draft.preview" size="small" :rows="20" scrollable
                    table-testid="import-rows" empty-text="Строк не распознано">
            <Column v-for="(f, i) of draft.preview_fields" :key="f.key" :field="f.key" :header="f.label"
                    :style="i === 0 ? 'width: 150px' : undefined" sortable>
              <template #body="{ data }">
                {{ rowCell(data[f.key]) }}
                <Tag v-if="i === 0 && skippedRowNos.has(data.row as number)" class="row-mark"
                     value="пропущена" severity="warn" />
                <Tag v-else-if="i === 0 && remarkEmails.has(String(data.email))" class="row-mark"
                     value="замечание" severity="warn" />
              </template>
            </Column>
          </AppTable>
          <p v-if="draft.rows_total > draft.preview.length" class="muted small">
            Показаны первые {{ draft.preview.length }} из {{ draft.rows_total }} строк.
          </p>
        </TabPanel>
      </TabPanels>
    </Tabs>

    <div v-if="isDraft" class="draft-actions">
      <FileControls upload-label="Загрузить исправленный файл" :accept="'.xlsx'"
                    upload-testid="import-replace" @select="replace" />
      <Button icon="pi pi-trash" label="Удалить черновик" size="small" severity="danger" text
              data-testid="import-delete" @click="remove" />
      <Button icon="pi pi-check" label="Применить" size="small" severity="success" :loading="busy"
              :disabled="!draft.ready" data-testid="import-apply" @click="apply" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import AppTable from './AppTable.vue'
import FileControls from './FileControls.vue'
import HrEventsBlock from './HrEventsBlock.vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import InputText from 'primevue/inputtext'
import Column from 'primevue/column'
import Message from 'primevue/message'
import Tab from 'primevue/tab'
import TabList from 'primevue/tablist'
import TabPanel from 'primevue/tabpanel'
import TabPanels from 'primevue/tabpanels'
import Tabs from 'primevue/tabs'
import Tag from 'primevue/tag'
import { importsApi, ORG_UNIT_HEAD_SOURCE, type HrEvent, type HrEvents,
  type ImportApplyParams, type UnitHeadsPreview } from '../api/endpoints'
import { IMPORT_STATUS_SEVERITY, draftVerdict, importWhen, rowCell, rowsTally, saveBlob,
  type Deactivation, type ImportConflict, type ImportDraft } from '../domain/importBatch'
import { importTypeLabel } from '../domain/importTypes'
import { staffDetails, staffIdsLink } from '../domain/confirmDetails'
import { useAppConfirm } from '../composables/useAppConfirm'
import { useBack } from '../composables/useBack'
import { useToast } from 'primevue/usetoast'
import { useAuth } from '../stores/auth'

const props = defineProps<{ draft: ImportDraft }>()
/** changed — пакет перечитать (применён или отказ); removed — черновик удалён;
 *  replace — загружен исправленный файл (замена этого черновика) */
const emit = defineEmits<{ (e: 'changed'): void; (e: 'removed'): void; (e: 'replace', file: File): void }>()

const toast = useToast()
const confirmDialog = useAppConfirm()
const auth = useAuth()
const canSeeIncoming = auth.can('ROLE_R_AUDIT')
const canSeeDecisions = auth.can('ROLE_U_SETTINGS')
const close = useBack('/imports')

const isDraft = computed(() => props.draft.status === 'draft')
const busy = ref(false)
const downloading = ref(false)
/** не готовый черновик открывается на ошибках; готовый — на последствиях */
const tab = ref(props.draft.ready && !props.draft.conflicts.length ? 'impact' : 'check')
function setTab(value: string | number) { tab.value = String(value) }

const verdict = computed(() => draftVerdict(props.draft))

/** почта сотрудника, которого касается замечание (конфликт без номера строки файла):
 *  сервер называет её полем email либо самой строкой «row»; пусто — не про сотрудника */
function conflictEmail(c: ImportConflict): string {
  if (typeof c.row === 'number') return ''
  return String(c.email || (typeof c.row === 'string' && c.row.includes('@') ? c.row : '')).toLowerCase()
}

/** ошибки проверки — строка файла, кого касается (человек · почта), причина (форма
 *  записи зависит от типа импорта и места проверки) */
const conflictRows = computed(() => props.draft.conflicts.map((c) => {
  const person = [c.fio, c.email || conflictEmail(c)].filter(Boolean).join(' · ')
  return {
    row: typeof c.row === 'number' ? c.row : null,
    subject: person || (Array.isArray(c.values) ? c.values.join(' · ') : '') || c.sheet || '—',
    reason: c.error || c.reason || '—',
  }
}))

/** что сделает применение — по типу пакета; месяц и числа — из черновика */
const impactNote = computed<string>(() => {
  const d = props.draft
  if (d.status === 'failed') {
    return 'Применение не удалось: изменения откатаны, данные по этому файлу не изменились.'
  }
  if (d.status === 'applied') {
    return d.type === 'staff'
      ? 'Пакет применён. Что сделано применением по каждому месту — ниже; записи переходов и аудита — в карточке пакета.'
      : `Пакет применён — данные обновлены по этому файлу. Итог: ${d.summary}`
  }
  switch (d.type) {
    case 'staff':
      return 'Применение создаст и обновит сотрудников по файлу: подразделение, должность, грейд, '
        + 'руководители. По каждому кадровому изменению система пройдёт места, где стоит '
        + 'сотрудник: места в режиме «Автоматика» обработаются сразу, места в режиме «На '
        + 'утверждении» — через «Решения по событиям».'
    case 'amt':
      return 'Справочники АМТ обновятся по листам файла: коды, уровни, соответствия грейдов '
        + '(заменяется целиком) и зарплатные вилки.'
    case 'traffic':
      return `Светофор за ${d.month || 'месяц'}: оценка каждого сопоставленного сотрудника `
        + 'сохранится или обновится за месяц.'
    case 'efficiency':
      return `Эффективность за ${d.month || 'месяц'}: результат и критерии каждого `
        + 'сопоставленного сотрудника сохранятся или обновятся за месяц.'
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

/** кого деактивирует флаг — называет черновик (тип «Кадровая матрица») */
const toDeactivate = computed<Deactivation[]>(() => props.draft.report?.to_deactivate || [])
const absentNames = computed(() => {
  const names = toDeactivate.value.map((x) => x.full_name)
  return `${names.slice(0, 5).join(', ')}${names.length > 5 ? ` и ещё ${names.length - 5}` : ''}`
})
const deactivate = ref(false)
/** поиск по ошибкам проверки — кем касается и причиной (колонка = фильтр) */
const fQ = ref('')
const filteredConflicts = computed(() => {
  const q = fQ.value.trim().toLowerCase()
  return q ? conflictRows.value.filter((r) => `${r.subject} ${r.reason}`.toLowerCase().includes(q))
    : conflictRows.value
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
  return h.events.filter((e) => e.kind !== 'deactivated' || deactivate.value || !isDraft.value)
})
const hrPending = computed(() => hrEvents.value
  .flatMap((e) => e.effects).filter((x) => x.status === 'decision').length)
/** строки файла, которые применение пропустит (конфликт назвал номером строки), и
 *  сотрудники строк с замечанием (строка применяется, конфликт назвал почтой) */
const skippedRowNos = computed(() => new Set(
  props.draft.conflicts.filter((c) => typeof c.row === 'number').map((c) => c.row as number)))
const remarkEmails = computed(() => new Set(
  props.draft.conflicts.map(conflictEmail).filter(Boolean)))

async function downloadErrors() {
  downloading.value = true
  try {
    saveBlob(await importsApi.errorsFile(props.draft.id), `errors-${props.draft.id}.xlsx`)
  } catch { /* raise уже показал причину */ } finally { downloading.value = false }
}

function replace(file: File) { emit('replace', file) }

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
 *  что применится, что будет пропущено и что изменится */
async function apply() {
  const d = props.draft
  const withDeactivation = deactivate.value && toDeactivate.value.length > 0
  const assessors = toDeactivate.value.filter((x) => x.assessor)
  if (withDeactivation) {
    // объект действия — списком со ссылками (общий блок «детали» диалога); среди
    // деактивируемых есть ответственный за оценку — модалка говорит, что будет с его
    // сторонами и заданиями, до нажатия (change competency-assessor-reconfirmation)
    const sides = assessors.reduce((n, x) => n + x.assessor!.confirmed_sides, 0)
    const tasks = assessors.reduce((n, x) => n + x.assessor!.open_assignments, 0)
    const them = assessors.length === 1 ? 'им' : 'ими'  // один ответственный — «им»
    const touched = [...new Set(assessors.flatMap((x) => [
      ...x.assessor!.confirmed_sides_employees, ...x.assessor!.open_assignments_employees]))]
    const ok = await confirmDialog.ask({
      header: 'Деактивировать отсутствующих?',
      message: (assessors.length
        ? `Ответственные за оценку: ${assessors.map((x) => x.full_name).join(', ')} — `
          + (sides
            ? `подтверждённые ${them} стороны (${sides}) уйдут на повторное подтверждение, оценки сохранены; `
            : `подтверждённых ${them} сторон в открытых сессиях нет; `)
          + (tasks ? `открытые задания оценки (${tasks}) отменятся.`
            : `открытых заданий оценки ${assessors.length === 1 ? 'у него' : 'у них'} нет.`)
          + '\n\n'
        : '')
        + 'Доступ к системе приостанавливается, открытые задания отменяются. '
        + 'Вернуть — повторным импортом кадровой матрицы с ними.\n\n'
        + `Строки пакета: ${rowsTally(d, 'будет применено')}. После применения пакет `
        + 'не откатывается — исправления новым импортом.',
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
    const params: ImportApplyParams = {}
    if (withDeactivation) params.deactivate_missing = true
    const r = await importsApi.apply(d.id, params)
    toast.add({ severity: 'success', summary: 'Пакет применён', detail: String(r.summary ?? ''), life: 8000 })
  } catch { /* отказ (409: откат, пакет в «Ошибка применения») показал глобальный канал */ }
  finally { busy.value = false }
  emit('changed')
}
</script>

<style scoped>
/* minmax(0, 1fr): трек не распирается до min-content таблицы — иначе широкая таблица
   «Данных» выносила панель (и страницу) за край, а прокрутка внутри не включалась */
.draft { margin-top: 16px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
.draft-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.draft-title { margin: 0; font-size: 1.1rem; }
.draft-meta { margin: 2px 0 0; }
.draft-head-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.tab-count { margin-left: 6px; background: var(--t-primary-tint); border-radius: 999px;
  padding: 0 7px; font-size: .8rem; }
.deactivate { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }
.absent { margin-bottom: 8px; }
.unit-heads { margin-bottom: 12px; font-size: 0.9rem; }
.unit-heads p { margin: 6px 0 2px; }
.unit-heads ul { margin: 0; padding-left: 22px; }
.unit-heads .warn { color: var(--t-warn); }
.hr-note { margin: 0; font-size: 0.82rem; }
.hr-note .ulink { color: var(--t-primary); text-decoration: none; }
.draft-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.82rem; }
</style>
