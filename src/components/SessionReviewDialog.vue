<template>
  <!-- Разбор сессии администратором: решение (результат + комментарий) — первым
       блоком, сводка и пагинированная таблица вместо внутренней прокрутки
       (заказчик 16.12: «подкат» строк не замечали). Каждая правка оценки — через
       окно с типовой причиной (пояснение — для «смены решения» и «другого»);
       результат не предвыбран и сам не переключается; закрытие — через
       подтверждение с воздействием словами. -->
  <Dialog v-model:visible="visible" modal :header="`Разбор сессии #${sessionId} — ${employeeName}`"
          :style="{ width: '1100px', maxWidth: '94vw' }" class="review-dialog"
          data-testid="session-review-dialog">
    <p v-if="subtitle" class="muted small subtitle">{{ subtitle }}</p>
    <div v-if="loading" class="muted small" data-testid="review-loading">Загрузка отметок…</div>
    <div v-else-if="failed" class="muted small" data-testid="review-error">
      Отметки не загрузились — закройте окно и откройте снова.
    </div>
    <template v-else>
      <!-- решение видно первым, до таблицы -->
      <section class="form">
        <div class="field">
          <span class="field-label">Результат разбора</span>
          <div class="res-options" data-testid="review-resolution">
            <label v-for="opt in RESOLUTION_OPTIONS" :key="opt.value" class="res-option"
                   :for="`review-res-${opt.value}`">
              <RadioButton v-model="resolution" :input-id="`review-res-${opt.value}`"
                           name="review-resolution" :value="opt.value"
                           :data-testid="`review-resolution-${opt.value}`" />
              <span class="res-text">
                <span class="res-label">{{ opt.label }}</span>
                <span class="muted small">{{ opt.hint }}</span>
              </span>
            </label>
          </div>
          <span v-if="conflictHint" class="warn small" data-testid="review-resolution-conflict">
            Есть исправления — выберите «Скорректировано»
          </span>
        </div>
        <label class="field">
          <span class="field-label">
            Комментарий
            <span v-if="resolution === 'confirmed'" class="muted">— необязательно</span>
            <span v-if="resolution === 'corrected'" class="req">*</span>
            <span class="muted small counter">{{ comment.length }} / {{ COMMENT_MAX }}</span>
          </span>
          <Textarea v-model="comment" rows="2" :maxlength="COMMENT_MAX" class="w100"
                    data-testid="review-comment" aria-label="Комментарий к разбору"
                    placeholder="Что выяснили в рамках разбора" />
        </label>
      </section>

      <!-- сводка одной строкой: ничего не спрятано «подкатом», всё видно без прокрутки -->
      <p class="summary muted small" data-testid="review-summary">
        Пунктов: {{ totalItems }} · системных оценок: {{ systemAtLoad }} ·
        исправлено: {{ correctedCount }} · осталось системных: {{ systemLeft }}
      </p>

      <!-- правка отметок: смена значения в селекте открывает окно причины,
           сохранение — только после «Исправить»; системная помечена «по норме грейда».
           Фильтры (Т2): Пункт — поиск, Тип — выбором; оценки — составные ячейки селектов -->
      <AppTable attention-exempt="состав: отметки пунктов одной сессии в окне разбора — правят значения, у строки нет «закрыто»"
                :value="filteredMarks" size="small" table-testid="session-review-marks"
                paginator :rows="pageSize" :page-sizes="null" empty-text="Отметок нет">
        <template #filters>
          <span class="f-search">
            <i class="pi pi-search" />
            <InputText v-model="fItem" placeholder="Поиск по пункту" size="small" class="w100"
                       data-testid="session-review-q" />
          </span>
          <Select v-if="typeOptions.length" v-model="fType" :options="typeOptions" show-clear
                  placeholder="Тип" size="small" class="f-field" data-testid="session-review-type-filter" />
        </template>
        <Column header="Пункт" style="min-width: 280px">
          <template #body="{ data: r }"><span class="item-name">{{ r.item }}</span></template>
        </Column>
        <Column header="Тип" style="width: 90px">
          <template #body="{ data: r }"><Tag :value="r.type_code" severity="secondary" /></template>
        </Column>
        <Column header="Самооценка">
          <template #body="{ data: r }">
            <div v-if="gradeOptions.length" class="mark-cell">
              <div class="mark-row">
                <!-- revertTick: отмена окна причины перемонтирует селект — он держит
                     выбранное внутренне и без remount показывал бы неотменённое -->
                <Select :key="`self-${revertTick}-${r.item_id}`"
                        :model-value="r.self?.level ?? null" :options="gradeOptions"
                        option-label="label" option-value="value" placeholder="—" size="small"
                        class="mark-select" :aria-label="`Самооценка: ${r.item}`"
                        :data-testid="`review-self-${r.item_id}`"
                        @update:model-value="(v) => askEdit(r, 'self', v)" />
                <Tag v-if="r.self?.system" value="по норме грейда" severity="warn"
                     :data-testid="`review-sys-self-${r.item_id}`" />
              </div>
              <span v-if="note(r, 'self')" class="note muted small"
                    :data-testid="`review-note-self-${r.item_id}`">
                {{ noteText(note(r, 'self')) }}
              </span>
            </div>
            <span v-else class="muted">—</span>
          </template>
        </Column>
        <Column header="Руководитель">
          <template #body="{ data: r }">
            <div v-if="gradeOptions.length" class="mark-cell">
              <div class="mark-row">
                <Select :key="`manager-${revertTick}-${r.item_id}`"
                        :model-value="r.manager?.level ?? null" :options="gradeOptions"
                        option-label="label" option-value="value" placeholder="—" size="small"
                        class="mark-select" :aria-label="`Оценка руководителя: ${r.item}`"
                        :data-testid="`review-manager-${r.item_id}`"
                        @update:model-value="(v) => askEdit(r, 'manager', v)" />
                <Tag v-if="r.manager?.system" value="по норме грейда" severity="warn"
                     :data-testid="`review-sys-manager-${r.item_id}`" />
              </div>
              <span v-if="note(r, 'manager')" class="note muted small"
                    :data-testid="`review-note-manager-${r.item_id}`">
                {{ noteText(note(r, 'manager')) }}
              </span>
            </div>
            <span v-else class="muted">—</span>
          </template>
        </Column>
      </AppTable>
    </template>

    <template #footer>
      <Button label="Отмена" text @click="visible = false" />
      <Button label="Закрыть разбор" :loading="busy" :disabled="!canClose"
              data-testid="review-close" @click="closeReview" />
    </template>
  </Dialog>

  <!-- окно причины правки: что меняется — фактами; причина — типовой вид
       (пояснение обязательно для «смены решения» и «другого»); «Отмена» возвращает ячейку -->
  <Dialog v-model:visible="editOpen" modal header="Исправить оценку"
          :style="{ width: '520px', maxWidth: '94vw' }" data-testid="review-edit-dialog">
    <template v-if="edit">
      <div class="edit-facts" data-testid="review-edit-facts">
        <div><span>Пункт</span><b>{{ edit.item.item }}</b></div>
        <div><span>Сторона</span><b>{{ edit.kind === 'self' ? 'Самооценка' : 'Оценка руководителя' }}</b></div>
        <div><span>Было</span><b>{{ edit.was ?? '—' }}</b></div>
        <div><span>Станет</span><b>{{ edit.level }}</b></div>
      </div>
      <p v-if="edit.kind === 'self'" class="warn small" data-testid="review-edit-self-warn">
        Самооценку сотрудника правит только администратор — по запросу сотрудника
      </p>
      <div class="field">
        <span class="field-label">Причина правки <span class="req">*</span></span>
        <div class="res-options" data-testid="review-edit-kind">
          <label v-for="opt in KIND_OPTIONS" :key="opt.value" class="res-option"
                 :for="`review-kind-${opt.value}`">
            <RadioButton v-model="editKind" :input-id="`review-kind-${opt.value}`"
                         name="review-edit-kind" :value="opt.value"
                         :data-testid="`review-kind-${opt.value}`" />
            <span class="res-text">
              <span class="res-label">{{ opt.label }}</span>
              <span class="muted small">{{ opt.hint }}</span>
            </span>
          </label>
        </div>
      </div>
      <label v-if="needsText" class="field">
        <span class="field-label">Пояснение <span class="req">*</span>
          <span class="muted small counter">{{ editReason.length }} / {{ COMMENT_MAX }}</span>
        </span>
        <Textarea v-model="editReason" rows="3" :maxlength="COMMENT_MAX" class="w100"
                  data-testid="review-edit-reason" aria-label="Пояснение к правке"
                  placeholder="Поясните решение — увидят при просмотре отметок" />
      </label>
    </template>
    <template #footer>
      <Button label="Отмена" text data-testid="review-edit-cancel" @click="cancelEdit" />
      <Button label="Исправить" :loading="editBusy" :disabled="!canEdit"
              data-testid="review-edit-ok" @click="applyEdit" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import RadioButton from 'primevue/radiobutton'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import { useToast } from 'primevue/usetoast'
import AppTable from './AppTable.vue'
import { adminSessionsApi, competenciesApi, reviewsApi,
  type AdminSessionMarks, type CorrectionKind } from '../api/endpoints'
import { correctionNote } from '../domain/correction'
import { useAppConfirm } from '../composables/useAppConfirm'

const props = defineProps<{ sessionId: number; employeeId: number; employeeName: string
  subtitle?: string }>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ reviewed: [] }>()

const toast = useToast()
const confirm = useAppConfirm()
// лимит комментария и пояснения правки — один, как на беке (аудит несёт оба)
const COMMENT_MAX = 500
type MarkKind = 'self' | 'manager'
type MarkItem = AdminSessionMarks['items'][number]
type CorrectedNote = { kind: CorrectionKind; reason: string; from: string | null }

const RESOLUTION_OPTIONS: { value: 'confirmed' | 'corrected'; label: string; hint: string }[] = [
  { value: 'confirmed', label: 'Подтверждено',
    hint: 'системные оценки верны, ничего не исправлено' },
  { value: 'corrected', label: 'Скорректировано',
    hint: 'оценки исправлены — нужен комментарий' },
]

// типовые причины правки (заказчик 16.12): «ошибка» и «забыл» — вида достаточно,
// «смена решения» и «другое» — с обязательным пояснением; без предвыбора
const KIND_OPTIONS: { value: CorrectionKind; label: string; hint: string }[] = [
  { value: 'error', label: 'Ошибка в оценке', hint: 'проставлен не тот уровень' },
  { value: 'skipped', label: 'Забыл проставить', hint: 'пункт пропущен' },
  { value: 'decision', label: 'Смена решения',
    hint: 'оценка была верной по правилам, решение изменилось — поясните' },
  { value: 'other', label: 'Другое', hint: 'поясните' },
]
/** пометка в строке — общим форматом причин правки: «исправлено · вид[: пояснение] · было «…»» */
function noteText(n: CorrectedNote | null): string {
  return n ? correctionNote(n) : ''
}

const loading = ref(false)
const failed = ref(false)
const busy = ref(false)
const marks = ref<AdminSessionMarks | null>(null)
/** уровни — тот же источник, что в карточке сотрудника (порядок справочника грейдов) */
const gradeOptions = ref<{ label: string; value: string }[]>([])
/** системных оценок было к открытию окна — в сводке и подтверждении закрытия */
const systemAtLoad = ref(0)
/** число отметок, исправленных в этом диалоге */
const correctedCount = ref(0)
/** ничего не предвыбрано: администратор решает сам, автопереключения нет (заказчик 16.12) */
const resolution = ref<'confirmed' | 'corrected' | null>(null)
const comment = ref('')
/** правки этого диалога: «было» и причина для пометки в строке */
const edits = ref<Record<string, CorrectedNote>>({})
/** перемонтирование селектов: Select держит выбранное внутренне, отмена окна
 *  причины сбрасывает показ только через remount */
const revertTick = ref(0)
/** клише окна (решение, сводка, шапки, футер, пагинатор) ≈ 440px, строка ≈ 50px —
 *  замерено глазами на 1440×900 и 1280×720 */
const pageSize = ref(8)
function fitPage() {
  pageSize.value = Math.max(3, Math.min(12, Math.floor((window.innerHeight * 0.9 - 440) / 50)))
}
onBeforeUnmount(() => window.removeEventListener('resize', fitPage))

// --- фильтры отметок (Т2, клиентские): поиск по пункту, тип — выбором из имеющихся ---
const fItem = ref('')
const fType = ref<string | null>(null)
const typeOptions = computed(() =>
  [...new Set((marks.value?.items || []).map((r) => r.type_code))].sort())
const filteredMarks = computed(() => {
  const rows = marks.value?.items || []
  const s = fItem.value.trim().toLowerCase()
  return rows.filter((r) =>
    (!fType.value || r.type_code === fType.value)
    && (!s || r.item.toLowerCase().includes(s)))
})

// окно причины правки
const editOpen = ref(false)
const editBusy = ref(false)
const editReason = ref('')
const editKind = ref<CorrectionKind | null>(null)
const edit = ref<{ item: MarkItem; kind: MarkKind; level: string; was: string | null } | null>(null)
/** «смена решения» и «другое» требуют пояснения, «ошибка»/«забыл» — нет */
const needsText = computed(() => editKind.value === 'decision' || editKind.value === 'other')
const canEdit = computed(() => editKind.value !== null &&
  (!needsText.value || !!editReason.value.trim()))

const totalItems = computed(() => marks.value?.items.length ?? 0)
const systemLeft = computed(() => (marks.value?.items ?? [])
  .filter((r) => r.self?.system || r.manager?.system).length)
/** «подтверждено» с неисправленными правками не закрывается — проверкой,
 *  а не подменой выбора (заказчик 16.12) */
const conflictHint = computed(() =>
  resolution.value === 'confirmed' && correctedCount.value > 0)
const canClose = computed(() => !busy.value && resolution.value !== null &&
  (resolution.value === 'confirmed'
    ? correctedCount.value === 0
    : !!comment.value.trim()))

// immediate: окно может быть смонтировано уже открытым — ждать смены нечего
watch(visible, (open) => {
  if (!open) return
  // строк на страницу — по высоте экрана: пагинатор всегда на виду, таблица не уходит
  // во внутреннюю прокрутку окна (заказчик 16.12: «подкат» строк не замечали);
  // пересчитывается при смене размера окна
  window.removeEventListener('resize', fitPage)
  fitPage()
  window.addEventListener('resize', fitPage)
  // сброс прошлого открытия, загрузка вместо «Нет данных»; отказ — состояние окна,
  // а не пустая таблица (ошибку уже показал raise)
  marks.value = null
  failed.value = false
  correctedCount.value = 0
  systemAtLoad.value = 0
  resolution.value = null
  comment.value = ''
  edits.value = {}
  revertTick.value++
  loading.value = true
  Promise.all([adminSessionsApi.marks(props.sessionId), reviewsApi.publicSettings()])
    .then(([m, pub]) => {
      marks.value = m
      gradeOptions.value = (pub.grades || []).map((g, i) => ({ label: `${g} · ${i + 1}`, value: g }))
      systemAtLoad.value = m.items.filter((r) => r.self?.system || r.manager?.system).length
    })
    .catch(() => { failed.value = true })
    .finally(() => { loading.value = false })
}, { immediate: true })

function noteKey(r: MarkItem, kind: MarkKind): string {
  return `${r.item_id}:${kind}`
}
/** пометка «исправлено · …»: сначала правки этого диалога,
 *  затем история из бека (corrected прошлых разборов) */
function note(r: MarkItem, kind: MarkKind): CorrectedNote | null {
  const local = edits.value[noteKey(r, kind)]
  if (local) return local
  const c = r[kind]?.corrected
  return c ? { kind: c.kind, reason: c.reason, from: c.from } : null
}

/** смена значения в ячейке ничего не сохраняет: сначала окно причины */
function askEdit(item: MarkItem, kind: MarkKind, level: string | null) {
  if (!level || level === (item[kind]?.level ?? null)) return
  edit.value = { item, kind, level, was: item[kind]?.level ?? null }
  editKind.value = null
  editReason.value = ''
  editOpen.value = true
}

function cancelEdit() {
  editOpen.value = false
  edit.value = null
  // ячейка возвращается к прежнему значению — селект перемонтируется
  revertTick.value++
}

async function applyEdit() {
  const target = edit.value
  const kind = editKind.value
  const reason = editReason.value.trim()
  if (!target || !kind || !canEdit.value || editBusy.value) return
  editBusy.value = true
  const prev = target.item[target.kind]
  try {
    await competenciesApi.createMark({
      employee_id: props.employeeId, item_id: target.item.item_id, level: target.level,
      session_id: props.sessionId, assessor_kind: target.kind, correction_kind: kind,
      correction_reason: reason || undefined,
    })
    // ячейка перечитывается на месте: системный тег уходит, счётчик и пометка растут
    target.item[target.kind] = { level: target.level, comment: prev?.comment || '', system: false }
    edits.value[noteKey(target.item, target.kind)] = { kind, reason, from: target.was }
    correctedCount.value++
    cancelEdit()
  } catch {
    // raise уже показал ошибку — окно остаётся открытым, ячейка со старым значением
  } finally {
    editBusy.value = false
  }
}

async function closeReview() {
  const res = resolution.value
  if (!canClose.value || !res) return
  // подтверждение с воздействием словами — защита от «не докрутил и закрыл»;
  // «подтверждено» с оставшимися системными выделено предупреждением
  const uncheckedLeft = res === 'confirmed' && systemLeft.value > 0
  const ok = await confirm.ask({
    header: 'Закрыть разбор?',
    message: `Результат: ${res === 'confirmed' ? 'подтверждено' : 'скорректировано'}. `
      + `Системных оценок было: ${systemAtLoad.value}, исправлено: ${correctedCount.value}, `
      + `останутся системными: ${systemLeft.value}.`
      + (uncheckedLeft
        ? '\nСистемные оценки останутся без ручной проверки — уйдут в результат как «по норме грейда».'
        : ''),
    okLabel: 'Закрыть разбор',
    danger: uncheckedLeft,
  })
  if (ok === null) return
  busy.value = true
  try {
    await adminSessionsApi.reviewed({
      ids: [props.sessionId], resolution: res,
      comment: comment.value.trim() || undefined,
    })
    toast.add({ severity: 'success', life: 5000,
      summary: res === 'confirmed'
        ? 'Разбор закрыт: подтверждено'
        : `Разбор закрыт: скорректировано (исправлено отметок: ${correctedCount.value})` })
    visible.value = false
    emit('reviewed')
  } catch { /* raise уже показал ошибку — вторым каналом не дублируем */ } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.subtitle { margin: 0 0 8px; }
/* окно растёт, но не выше экрана: контент скроллится, футер с «Закрыть разбор» липкий */
.review-dialog { max-height: 90vh; }
.review-dialog :deep(.p-dialog-content) { overflow-y: auto; }
/* решение — первым блоком, до сводки и таблицы; оба результата — в один ряд,
   чтобы таблице осталось больше высоты */
.form { display: flex; flex-direction: column; gap: 12px; margin-bottom: 10px; }
.res-options { display: flex; flex-wrap: wrap; gap: 8px 28px; }
.res-option { display: flex; align-items: flex-start; gap: 10px; cursor: pointer; }
.res-option :deep(.p-radiobutton) { margin-top: 2px; }
.res-text { display: flex; flex-direction: column; }
.res-label { font-weight: 600; color: var(--t-text-3); }
.summary { margin: 0 0 10px; }
.mark-cell { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
.mark-row { display: flex; align-items: center; gap: 8px; }
/* «по норме грейда» — одной строкой: строка таблицы остаётся низкой */
.mark-row :deep(.p-tag) { white-space: nowrap; }
/* ширина селекта — под подпись уровня целиком («Старший 2 · 4» не обрезается);
   селект + «по норме грейда» одной строкой = две колонки умещаются в окно 1100px */
.mark-select { min-width: 170px; }
.note { line-height: 1.35; text-align: left; }
.field { display: flex; flex-direction: column; gap: 6px; }
.field-label { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px;
  font-size: 0.85rem; font-weight: 600; color: var(--t-text-3); }
.field-label .muted { font-weight: 400; }
.counter { margin-left: auto; }
.req { color: var(--t-danger); }
.warn { color: var(--t-warn); }
.edit-facts { display: flex; flex-direction: column; gap: 4px; margin: 0 0 12px; }
.edit-facts > div { display: flex; gap: 12px; font-size: 0.875rem; }
.edit-facts span { flex-shrink: 0; width: 70px; color: var(--t-text-subtle); }
.edit-facts b { color: var(--t-text); }
.w100 { width: 100%; }
.small { font-size: 0.78rem; }
.muted { color: var(--t-text-subtle); }
</style>
