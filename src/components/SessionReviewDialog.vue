<template>
  <!-- Разбор сессии администратором (change assessment-review-correction):
       правка оценок закрытой сессии (каждая правка уходит createMark'ом сразу) и
       закрытие разбора с результатом — системные оценки верны или исправлены. -->
  <Dialog v-model:visible="visible" modal :header="`Разбор сессии #${sessionId} — ${employeeName}`"
          :style="{ width: '940px', maxWidth: '94vw' }" data-testid="session-review-dialog">
    <p v-if="subtitle" class="muted small subtitle">{{ subtitle }}</p>
    <div v-if="loading" class="muted small" data-testid="review-loading">Загрузка отметок…</div>
    <div v-else-if="failed" class="muted small" data-testid="review-error">
      Отметки не загрузились — закройте окно и откройте снова.
    </div>
    <template v-else>
      <!-- правка отметок: Select на каждую оценку, системная помечена «по норме грейда»;
           смена значения сохраняется сразу, ячейка перечитывается (тег уходит). Таблица —
           с внутренней прокруткой: результат и комментарий остаются на экране у длинной
           сессии -->
      <AppTable :value="marks?.items || []" size="small" table-testid="session-review-marks"
                scrollable scroll-height="300px" empty-text="Отметок нет">
        <Column header="Пункт">
          <template #body="{ data: r }">{{ r.item }}</template>
        </Column>
        <Column header="Тип" style="width: 90px">
          <template #body="{ data: r }"><Tag :value="r.type_code" severity="secondary" /></template>
        </Column>
        <Column header="Самооценка">
          <template #body="{ data: r }">
            <div v-if="gradeOptions.length" class="mark-cell">
              <Select :model-value="r.self?.level ?? null" :options="gradeOptions"
                      option-label="label" option-value="value" placeholder="—" size="small"
                      class="mark-select" :aria-label="`Самооценка: ${r.item}`"
                      :data-testid="`review-self-${r.item_id}`"
                      @update:model-value="(v) => setLevel(r, 'self', v)" />
              <Tag v-if="r.self?.system" value="по норме грейда" severity="warn"
                   :data-testid="`review-sys-self-${r.item_id}`" />
            </div>
            <span v-else class="muted">—</span>
          </template>
        </Column>
        <Column header="Руководитель">
          <template #body="{ data: r }">
            <div v-if="gradeOptions.length" class="mark-cell">
              <Select :model-value="r.manager?.level ?? null" :options="gradeOptions"
                      option-label="label" option-value="value" placeholder="—" size="small"
                      class="mark-select" :aria-label="`Оценка руководителя: ${r.item}`"
                      :data-testid="`review-manager-${r.item_id}`"
                      @update:model-value="(v) => setLevel(r, 'manager', v)" />
              <Tag v-if="r.manager?.system" value="по норме грейда" severity="warn"
                   :data-testid="`review-sys-manager-${r.item_id}`" />
            </div>
            <span v-else class="muted">—</span>
          </template>
        </Column>
      </AppTable>
      <p v-if="correctedCount" class="muted small" data-testid="review-corrected-count">
        Исправлено отметок: {{ correctedCount }}
      </p>

      <section class="form">
        <div class="field">
          <span class="field-label">Результат разбора</span>
          <SelectButton v-model="resolution" :options="RESOLUTION_OPTIONS" option-label="label"
                        option-value="value" :allow-empty="false" data-testid="review-resolution" />
        </div>
        <label class="field">
          <span class="field-label">
            Комментарий <span v-if="resolution === 'confirmed'" class="muted">— необязательно</span>
            <span class="muted small counter">{{ comment.length }} / {{ COMMENT_MAX }}</span>
          </span>
          <Textarea v-model="comment" rows="2" :maxlength="COMMENT_MAX" class="w100"
                    data-testid="review-comment" aria-label="Комментарий к разбору"
                    placeholder="Что выяснили в рамках разбора" />
        </label>
      </section>
    </template>

    <template #footer>
      <Button label="Отмена" text @click="visible = false" />
      <Button label="Закрыть разбор" :loading="busy" :disabled="!canClose"
              data-testid="review-close" @click="closeReview" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import { useToast } from 'primevue/usetoast'
import AppTable from './AppTable.vue'
import { adminSessionsApi, competenciesApi, reviewsApi, type AdminSessionMarks } from '../api/endpoints'

const props = defineProps<{ sessionId: number; employeeId: number; employeeName: string
  subtitle?: string }>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ reviewed: [] }>()

const toast = useToast()
const COMMENT_MAX = 500
type MarkKind = 'self' | 'manager'
type MarkItem = AdminSessionMarks['items'][number]

const RESOLUTION_OPTIONS: { value: 'confirmed' | 'corrected'; label: string }[] = [
  { value: 'confirmed', label: 'Подтверждено — системные оценки верны' },
  { value: 'corrected', label: 'Скорректировано — оценки исправлены' },
]

const loading = ref(false)
const failed = ref(false)
const busy = ref(false)
const marks = ref<AdminSessionMarks | null>(null)
/** уровни — тот же источник, что в карточке сотрудника (порядок справочника грейдов) */
const gradeOptions = ref<{ label: string; value: string }[]>([])
/** число отметок, исправленных в этом диалоге */
const correctedCount = ref(0)
const resolution = ref<'confirmed' | 'corrected'>('confirmed')
const comment = ref('')

/** комментарий обязателен, если разбор закрывается как «скорректировано» */
const canClose = computed(() =>
  !busy.value && (resolution.value === 'confirmed' || !!comment.value.trim()))

// immediate: окно может быть смонтировано уже открытым — ждать смены нечего
watch(visible, (open) => {
  if (!open) return
  // сброс прошлого открытия, загрузка вместо «Нет данных»; отказ — состояние окна,
  // а не пустая таблица (ошибку уже показал raise)
  marks.value = null
  failed.value = false
  correctedCount.value = 0
  resolution.value = 'confirmed'
  comment.value = ''
  loading.value = true
  Promise.all([adminSessionsApi.marks(props.sessionId), reviewsApi.publicSettings()])
    .then(([m, pub]) => {
      marks.value = m
      gradeOptions.value = (pub.grades || []).map((g, i) => ({ label: `${g} · ${i + 1}`, value: g }))
    })
    .catch(() => { failed.value = true })
    .finally(() => { loading.value = false })
}, { immediate: true })

/** правка одной оценки закрытой сессии: сохраняется сразу; неудача возвращает
 *  прежнее значение в ячейке (ошибку уже показал raise). Тоста на правку нет —
 *  ответ ячейке даёт её значение и счётчик, как маркер «сохранено» в карточке */
async function setLevel(item: MarkItem, kind: MarkKind, level: string | null) {
  if (!level) return
  const prev = item[kind]
  try {
    await competenciesApi.createMark({
      employee_id: props.employeeId, item_id: item.item_id, level,
      session_id: props.sessionId, assessor_kind: kind,
    })
    // ячейка перечитывается на месте: системный тег уходит, счётчик исправлений растёт
    item[kind] = { level, comment: prev?.comment || '', system: false }
    correctedCount.value++
    // правка в этом диалоге — разбор по умолчанию закрывается как «скорректировано»
    resolution.value = 'corrected'
  } catch {
    if (prev) item[kind] = prev
  }
}

async function closeReview() {
  if (!canClose.value) return
  busy.value = true
  try {
    await adminSessionsApi.reviewed({
      ids: [props.sessionId], resolution: resolution.value,
      comment: comment.value.trim() || undefined,
    })
    toast.add({ severity: 'success', life: 5000,
      summary: resolution.value === 'confirmed'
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
.mark-cell { display: flex; align-items: center; gap: 8px; }
/* ширина селекта — под подпись уровня целиком («Старший 2 · 4» не обрезается) */
.mark-select { min-width: 210px; }
.form { display: flex; flex-direction: column; gap: 14px; padding-top: 14px;
  margin-top: 6px; border-top: 1px solid #e2e8f0; }
.field { display: flex; flex-direction: column; gap: 6px; }
.field-label { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px;
  font-size: 0.85rem; font-weight: 600; color: #334155; }
.field-label .muted { font-weight: 400; }
.counter { margin-left: auto; }
.w100 { width: 100%; }
.small { font-size: 0.78rem; }
.muted { color: #64748b; }
</style>
