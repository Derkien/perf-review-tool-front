<template>
  <!-- Продление дедлайна (change assessment-session-deadline-extension): одна
       модалка для реестра ({ids} выбранных / {filter}) и карточки ({ids: [id]}).
       Продление — не разрушительное действие: второго «точно?» нет; цена решения —
       в превью до нажатия (как у аннулирования). -->
  <Dialog v-model:visible="visible" modal header="Продлить дедлайн"
          :style="{ width: '560px', maxWidth: '94vw' }" data-testid="extend-deadline-dialog">
    <section>
      <p class="eyebrow">Дата</p>
      <DatePicker v-model="date" date-format="yy-mm-dd" :min-date="minDate" show-icon
                  placeholder="Новая дата дедлайна" input-id="extend-deadline-date"
                  class="w100" aria-label="Новая дата дедлайна" />
    </section>

    <section>
      <p class="eyebrow">Кого затронет</p>
      <div data-testid="extend-deadline-preview">
        <p v-if="!date" class="state muted">Выберите дату — покажем, сколько сессий продлится</p>
        <p v-else-if="previewLoading" class="state muted" data-testid="extend-deadline-loading">
          Считаем…</p>
        <p v-else-if="nothingToExtend" class="state state-warn" data-testid="extend-deadline-empty">
          Продлевать нечего: все сессии выборки закрыты, отменены или их дедлайн уже позже</p>
        <p v-else-if="previewError" class="state state-error" data-testid="extend-deadline-error">
          Состав не посчитался — смените дату или закройте окно и откройте снова.</p>
        <template v-else-if="preview">
          <p class="impact">
            Продлится: <b>{{ preview.extendable.count }} {{ sessionsWord(preview.extendable.count) }}</b>
            · {{ preview.employees }} {{ employeesWord(preview.employees) }}
          </p>
          <p v-if="preview.extendable.names.length" class="who">
            {{ preview.extendable.names.join(', ') }}</p>
          <p v-if="skippedText" class="who skipped">{{ skippedText }}</p>
        </template>
      </div>
    </section>

    <section>
      <p class="eyebrow">Что будет</p>
      <ul class="effects">
        <li v-if="isSingle" data-testid="extend-deadline-range">
          Дедлайн: {{ currentDeadline }}<template v-if="deadlineIso"> → {{ deadlineIso }}</template></li>
        <li v-else-if="deadlineIso">Всем выбранным — до {{ deadlineIso }}; сессии с более поздним дедлайном пропускаются</li>
        <li>открытые задания сессии переезжают на новый срок;</li>
        <li>сотрудник, исполнители и утверждающий получат уведомление с причиной;</li>
        <li>статус сессии не меняется, смена сохраняется в истории сессии.</li>
      </ul>
    </section>

    <section class="form">
      <p class="eyebrow">Почему</p>
      <label class="field">
        <span class="field-label">Причина <b class="req">*</b>
          <span class="muted small counter">{{ reason.length }} / {{ REASON_MAX }}</span></span>
        <Textarea v-model="reason" rows="2" :maxlength="REASON_MAX" class="w100"
                  data-testid="extend-deadline-reason" aria-label="Причина продления"
                  placeholder="Например: сотрудник в отпуске, оценивающие не успевают" />
      </label>
    </section>

    <template #footer>
      <Button label="Отмена" text @click="visible = false" />
      <Button label="Продлить" severity="primary" :loading="busy"
              :disabled="!canConfirm" data-testid="extend-deadline-confirm" @click="submit" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import DatePicker from 'primevue/datepicker'
import Dialog from 'primevue/dialog'
import Textarea from 'primevue/textarea'
import { useToast } from 'primevue/usetoast'
import { adminSessionsApi, type AnnulSelection, type DeadlinePreview } from '../api/endpoints'
import { localIsoDate } from '../domain/date'
import { employeesWord, sessionsWord } from '../domain/plural'

const props = defineProps<{ selection: AnnulSelection; currentDeadline?: string }>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ extended: [] }>()

const toast = useToast()

const REASON_MAX = 500

/** нижняя граница календаря — на момент открытия: завтра (валидация бэка
 *  продублирована), а если известен нынешний дедлайн позже — день после него:
 *  раньше него продлевать нечего (баг приёмки 10.12 — такие даты предлагались) */
function calendarFloor(): Date {
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  if (!props.currentDeadline) return tomorrow
  const [y, m, d] = props.currentDeadline.split('-').map(Number)
  const afterDeadline = new Date(y, m - 1, d + 1)
  return afterDeadline > tomorrow ? afterDeadline : tomorrow
}
const minDate = ref(new Date())

const date = ref<Date | null>(null)
const preview = ref<DeadlinePreview | null>(null)
const previewLoading = ref(false)
/** превью вернуло ноль — штатное «продлевать нечего», а не ошибка */
const nothingToExtend = computed(() => preview.value?.extendable.count === 0)
const previewError = ref(false)
const reason = ref('')
const busy = ref(false)

const deadlineIso = computed(() => (date.value ? localIsoDate(date.value) : ''))
/** одиночное продление из карточки/реестра знает прежний дедлайн: он виден сразу
 *  (объясняет недоступные даты календаря), после выбора даты — переход */
const isSingle = computed(() => !!props.currentDeadline)

const canConfirm = computed(() =>
  !!date.value && !!preview.value && !nothingToExtend.value && !!reason.value.trim())

/** пропущенные — двумя причинами бэка; линия только если есть что показать */
const skippedText = computed(() => {
  if (!preview.value) return ''
  const parts: string[] = []
  if (preview.value.skipped_closed) parts.push(`уже закрыта или отменена — ${preview.value.skipped_closed}`)
  if (preview.value.skipped_later) parts.push(`дедлайн уже позже — ${preview.value.skipped_later}`)
  return parts.length ? `Пропущено: ${parts.join(' · ')}` : ''
})

watch(visible, (open) => {
  if (!open) return
  // сброс прошлого открытия до запросов — никаких старых чисел и причин
  date.value = null
  preview.value = null
  previewError.value = false
  reason.value = ''
  busy.value = false
  minDate.value = calendarFloor()
})

let seq = 0
/** превью на каждую смену даты; ответ устаревшей даты не рисуем */
function loadPreview() {
  if (!date.value) {
    preview.value = null
    previewError.value = false
    return
  }
  const id = ++seq
  preview.value = null
  previewError.value = false
  previewLoading.value = true
  adminSessionsApi.deadlinePreview(props.selection, localIsoDate(date.value))
    .then((p) => {
      if (id !== seq) return
      preview.value = p
    })
    .catch(() => {
      // любая ошибка превью — не ошибка действия: сказано на месте, «Продлить» закрыт
      if (id !== seq) return
      previewError.value = true
    })
    .finally(() => {
      if (id === seq) previewLoading.value = false
    })
}
watch(date, loadPreview)

async function submit() {
  if (!canConfirm.value || !date.value) return
  busy.value = true
  try {
    const res = await adminSessionsApi.extendDeadline(
      props.selection, localIsoDate(date.value), reason.value.trim())
    toast.add({ severity: 'success', life: 5000,
      summary: `Продлено: ${res.extended.length} · пропущено: ${res.skipped.length}` })
    visible.value = false
    emit('extended')
  } catch { /* raise уже показал ошибку — вторым каналом не дублируем */ } finally {
    busy.value = false
  }
}
</script>

<style scoped>
section { margin-bottom: 14px; }
.eyebrow { margin: 0 0 8px; font-size: 0.72rem; font-weight: 600; letter-spacing: 0.06em;
  text-transform: uppercase; color: var(--t-text-subtle); }
.impact { margin: 0; font-size: 0.95rem; color: var(--t-text); }
.impact b { font-variant-numeric: tabular-nums; }
.who { margin: 6px 0 0; font-size: 0.85rem; color: var(--t-text-3); line-height: 1.5; }
.skipped { color: var(--t-text-subtle); }
.effects { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column;
  gap: 6px; font-size: 0.875rem; color: var(--t-text-2); }
.effects li { line-height: 1.45; }
.form { display: flex; flex-direction: column; gap: 16px; padding-top: 14px;
  border-top: 1px solid var(--t-border); }
.field { display: flex; flex-direction: column; gap: 6px; }
.field-label { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px;
  font-size: 0.85rem; font-weight: 600; color: var(--t-text-3); }
.counter { margin-left: auto; font-weight: 400; }
.req { color: var(--t-danger); }
.w100 { width: 100%; box-sizing: border-box; }
.state { margin: 0; font-size: 0.85rem; }
.state-warn { color: var(--t-warn); }
.state-error { color: var(--t-warn); }
.small { font-size: 0.78rem; }
.muted { color: var(--t-text-subtle); }
</style>
