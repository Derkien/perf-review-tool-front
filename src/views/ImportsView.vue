<template>
  <div class="page">
    <h1>Импорт данных</h1>
    <Card>
      <template #content>
        <div class="upload-row">
          <Select v-model="type" :options="types" option-label="label" option-value="value"
                  placeholder="Тип импорта" size="small" />
          <!-- файл удерживается: до предпросмотра нужны тип и месяц (дизайн-схема §4),
               поэтому явная кнопка «Предпросмотр» остаётся -->
          <FileControls :key="uploadKey" upload-label="Выбрать файл…" :accept="'.xlsx'"
                        :hold="true" upload-testid="import-upload"
                        @select="onSelect" @clear="file = null" />
          <Button icon="pi pi-eye" label="Предпросмотр" size="small" :disabled="!file || !type"
                  :loading="busy" @click="preview" />
          <InputText v-if="type === 'traffic' || type === 'efficiency'" v-model="month"
                     placeholder="YYYY-MM (если не в имени файла)" size="small" />
          <div v-if="type === 'staff'" class="deactivate">
            <Checkbox v-model="deactivateMissing" :binary="true" input-id="deactivate-missing"
                      data-testid="deactivate-missing" />
            <label for="deactivate-missing">Деактивировать отсутствующих в файле</label>
          </div>
        </div>
        <div v-if="previewData" class="preview">
          <h2>{{ previewData.rows_total }} строк распознано, конфликтов: {{ previewData.conflicts.length }} · в предпросмотре {{ previewData.preview.length }}</h2>
          <div v-for="(c, i) in previewData.conflicts.slice(0, 10)" :key="i" class="muted">! {{ c.error }}</div>
          <Tag v-if="type === 'staff' && absent.length" class="absent" data-testid="to-deactivate"
               :value="(deactivateMissing ? 'Будут деактивированы: ' : 'Нет в файле (останутся активными): ') + absentNames"
               :severity="deactivateMissing ? 'warn' : 'secondary'" />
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
                <router-link to="/admin/org-structure">«Оргструктуре»</router-link>.</p>
            </template>
            <p v-if="unitHeads.managers_filled.length" data-testid="unit-heads-filled">
              Линейный руководитель достроится по подразделению: {{ unitHeads.managers_filled.length }}
              {{ unitHeads.managers_filled.length === 1 ? 'сотруднику' : 'сотрудникам' }}.
            </p>
          </div>
          <!-- кадровые события (change external-hr-events): деактивации и смены
               руководителя — что процедура сделает по каждому месту, до применения.
               Считаны для применения с деактивацией отсутствующих: события деактивации
               показываются при включённом флаге; без событий блока нет -->
          <HrEventsBlock v-if="hrEvents.length" :events="hrEvents" :pending="hrPending"
                         testid="hr-preview" />
          <p v-if="hrEvents.length && canSeeIncoming" class="muted hr-note">
            После применения пакет и его последствия — в
            <router-link to="/admin/incoming" class="ulink" data-testid="hr-incoming-link">«Входящих изменениях»</router-link>.
          </p>
          <AppTable :value="previewData.preview" size="small">
            <Column v-for="f of previewFields" :key="f" :field="f" :header="f" />
          </AppTable>
          <Button label="Применить" severity="success" :loading="busy" @click="apply"
                  :disabled="!previewData" />
        </div>
      </template>
    </Card>
    <h2 style="margin-top:18px">История импортов</h2>
    <AppTable :value="filteredBatches" size="small">
      <template #filters>
        <Select v-model="fType" :options="typeOptions" option-label="label" option-value="value"
                placeholder="Тип" size="small" show-clear class="f-field"
                data-testid="imports-history-type-filter" />
        <Select v-model="fStatus" :options="statusOptions" option-label="label" option-value="value"
                placeholder="Статус" size="small" show-clear class="f-field"
                data-testid="imports-history-status-filter" />
      </template>
      <Column field="id" header="#" sortable />
      <Column field="type" header="Тип" sortable />
      <Column field="filename" header="Файл" sortable />
      <Column field="status" header="Статус" sortable>
        <template #body="{ data: b }">
          <Tag :value="b.status" :severity="b.status === 'applied' ? 'success' : 'info'" />
        </template>
      </Column>
      <Column header="Строк" sortable sort-field="rows_ok">
        <template #body="{ data: b }">{{ b.rows_ok }}/{{ b.rows_total }}</template>
      </Column>
      <Column field="summary" header="Итог" style="max-width: 400px" sortable />
    </AppTable>
  </div>
</template>

<script setup lang="ts">
import AppTable from '../components/AppTable.vue'
import FileControls from '../components/FileControls.vue'
import { computed, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Checkbox from 'primevue/checkbox'
import Column from 'primevue/column'
import Select from 'primevue/select'
import InputText from 'primevue/inputtext'
import Tag from 'primevue/tag'
import HrEventsBlock from '../components/HrEventsBlock.vue'
import { importsApi, ORG_UNIT_HEAD_SOURCE, type HrEvent, type HrEvents,
  type UnitHeadsPreview } from '../api/endpoints'
import { errMsg } from '../api/errors'
import { useAppConfirm } from '../composables/useAppConfirm'
import { staffDetails, staffIdsLink } from '../domain/confirmDetails'
import { useToast } from 'primevue/usetoast'
import { useAuth } from '../stores/auth'

const toast = useToast()
const confirmDialog = useAppConfirm()
const auth = useAuth()
/** ссылка на раздел «Входящие изменения» — только тому, кто его видит */
const canSeeIncoming = auth.can('ROLE_R_AUDIT')
const types = [
  { value: 'amt', label: 'АМТ-справочник (4 листа)' },
  { value: 'staff', label: 'Кадровая матрица' },
  { value: 'traffic', label: 'Светофор (месячный)' },
  { value: 'efficiency', label: 'Эффективность (месячный)' },
  { value: 'history', label: 'MasterFile final (история ревью)' },
  { value: 'competency', label: 'Матрица компетенций' },
]
const type = ref<string | null>(null)
const file = ref<File | null>(null)
const month = ref('')
/** кадровая матрица: применять с деактивацией сотрудников, которых нет в файле */
const deactivateMissing = ref(false)
const previewData = ref<any>(null)
const batches = ref<any[]>([])
const busy = ref(false)
/** перемонтировать FileControls после применения: чип прежнего файла не висит */
const uploadKey = ref(0)
/** фильтры истории — в блоке фильтров таблицы, клиентские */
const fType = ref<string | null>(null)
const fStatus = ref<string | null>(null)
const typeOptions = types.map((t) => ({ value: t.value, label: t.label }))
const statusOptions = computed(() =>
  [...new Set(batches.value.map((b: any) => b.status))].map((s: string) => ({ value: s, label: s })))
const filteredBatches = computed(() => batches.value.filter((b: any) =>
  (!fType.value || b.type === fType.value) && (!fStatus.value || b.status === fStatus.value)))
const previewFields = computed(() =>
  Object.keys(previewData.value?.preview?.[0] || {}).slice(0, 8))
/** кого деактивирует флаг — называет предпросмотр (тип «Кадровая матрица») */
const absent = computed<string[]>(() =>
  (previewData.value?.to_deactivate || []).map((x: { full_name: string }) => x.full_name))
const absentNames = computed(() => {
  const names = absent.value
  return `${names.slice(0, 5).join(', ')}${names.length > 5 ? ` и ещё ${names.length - 5}` : ''}`
})
/** воздействие деактивации на оценку (change competency-assessor-reconfirmation):
 *  кто из деактивируемых — ответственный за оценку и что будет с его сторонами и
 *  заданиями. Сотрудники затронутых сессий — идентификаторами (имена откроются
 *  читающему с его обычными правами) */
type Deactivation = { id: number; full_name: string
  assessor?: { types: string[]; confirmed_sides: number; confirmed_sides_employees: number[]
    open_assignments: number; open_assignments_employees: number[] } }
const toDeactivate = computed<Deactivation[]>(() => previewData.value?.to_deactivate || [])
const assessorImpact = computed(() => toDeactivate.value.filter((x) => x.assessor))
/** последствия пакета для руководителей подразделений (change org-unit-heads):
 *  поставленные с источником, снимаемые назначения у нас, невыведенные с причиной,
 *  достройки линейного руководителя. Блок — только когда есть что сказать */
const unitHeads = computed<UnitHeadsPreview | null>(() => {
  const h = previewData.value?.unit_heads as UnitHeadsPreview | null | undefined
  if (!h) return null
  return h.set.length || h.clears_manual.length || h.unresolved.length || h.managers_filled.length
    ? h : null
})
/** кадровые события предпросмотра: смены руководителя — всегда; деактивации — только
 *  когда пакет пойдёт с деактивацией отсутствующих (так их считает сервер) */
const hrEvents = computed<HrEvent[]>(() => {
  const h = previewData.value?.hr_events as HrEvents | null | undefined
  if (!h) return []
  return h.events.filter((e) => e.kind !== 'deactivated' || deactivateMissing.value)
})
const hrPending = computed(() => hrEvents.value
  .flatMap((e) => e.effects).filter((x) => x.status === 'decision').length)

onMounted(load)
async function load() { batches.value = await importsApi.list() }

function onSelect(f: File) { file.value = f }

async function preview() {
  if (!file.value || !type.value) return
  busy.value = true
  try {
    const params: Record<string, unknown> = {}
    if (month.value && ['traffic', 'efficiency'].includes(type.value)) params.month = month.value
    previewData.value = await importsApi.preview(type.value, file.value, params)
  } catch (e) { toast.add({ severity: 'error', summary: 'Ошибка разбора', detail: errMsg(e), life: 10000 }) }
  finally { busy.value = false }
}

async function apply() {
  const deactivate = type.value === 'staff' && deactivateMissing.value
  if (deactivate && toDeactivate.value.length) {
    // подтверждение модалкой: объект действия — списком со ссылками (общий блок
    // «детали» диалога); среди деактивируемых есть ответственный за оценку —
    // модалка говорит, что будет с его сторонами и заданиями, до нажатия
    const assessors = assessorImpact.value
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
        + 'Вернуть — повторным импортом кадровой матрицы с ними.',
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
  }
  busy.value = true
  try {
    const params: Record<string, unknown> = {}
    if (month.value && ['traffic', 'efficiency'].includes(type.value!)) params.month = month.value
    if (deactivate) params.deactivate_missing = true
    const r = await importsApi.apply(previewData.value.batch_id, params)
    toast.add({ severity: 'success', summary: 'Применено', detail: String(r.summary || ''), life: 8000 })
    previewData.value = null
    file.value = null
    uploadKey.value += 1
    await load()
  } catch (e) { toast.add({ severity: 'error', summary: 'Ошибка применения', detail: errMsg(e), life: 10000 }) }
  finally { busy.value = false }
}
</script>

<style scoped>
.upload-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.deactivate { display: flex; gap: 6px; align-items: center; }
.absent { margin-bottom: 8px; }
.unit-heads { margin-bottom: 12px; font-size: 0.9rem; }
.unit-heads p { margin: 6px 0 2px; }
.unit-heads ul { margin: 0; padding-left: 22px; }
.unit-heads .warn { color: var(--t-warn); }
.hr-note { margin: 0 0 8px; font-size: 0.82rem; }
.hr-note .ulink { color: var(--t-primary); text-decoration: none; }
.preview { margin-top: 16px; }
</style>
