<template>
  <!-- Рыночная вилка АМТ — создание и правка (change amt-manual-edit): при создании
       уровень (из уровней этой должности АМТ), квалификация (известные значения с
       вводом нового — квалификацию приносит файл, это не справочник), суммы, премия и
       дата действия; при правке — суммы и премия. Проверка на «Сохранить» — те же
       правила, что на сервере (Ф1): ошибки у поля и сводкой, запрос не уходит, ввод
       сохранён; отказ сервера — к полям. Окно в границах экрана (К3). Ошибки API —
       глобальным каналом, успех — тостом -->
  <Dialog v-model:visible="visible" modal :header="band ? 'Рыночная вилка АМТ' : `Новая рыночная вилка — ${code?.code || ''}`"
          :style="{ width: '520px', maxWidth: '94vw' }" data-testid="market-band-dialog">
    <p v-if="loadingDicts" class="muted small" data-testid="market-band-dicts-loading">Справочники загружаются…</p>
    <Message v-else-if="errors.size" severity="error" :closable="false" data-testid="market-band-errors">
      Ошибок: {{ errors.size }} — запрос не отправлен, исправьте поля ниже.
    </Message>
    <div class="band-form">
      <label>Уровень
        <Select v-model="amtGrade" :options="levelOptions" option-label="label" option-value="value"
                placeholder="уровень должности" :disabled="!!band || loadingDicts"
                :aria-invalid="hasError('amt_grade') || undefined"
                :aria-describedby="hasError('amt_grade') ? 'market-band-err-amt_grade' : undefined"
                data-testid="market-band-grade-select" />
        <small v-if="hasError('amt_grade')" id="market-band-err-amt_grade" class="f-err">
          {{ errors.get('amt_grade') }}</small>
      </label>
      <label>Квалификация
        <!-- известные значения — выбором, новое — с клавиатуры (Ф3: справочник выбором;
             квалификация — свободное значение файла вилок) -->
        <Select v-model="qualification" :options="qualificationOptions" filter editable
                :disabled="!!band || loadingDicts" placeholder="например, Стандартная квалификация"
                :aria-invalid="hasError('qualification') || undefined"
                :aria-describedby="hasError('qualification') ? 'market-band-err-qualification' : undefined"
                data-testid="market-band-qualification-select" />
        <small v-if="hasError('qualification')" id="market-band-err-qualification" class="f-err">
          {{ errors.get('qualification') }}</small>
      </label>
      <div class="head">Рыночная вилка</div>
      <label>Min, ₽
        <InputNumber v-model="min" :min="0" :max-fraction-digits="0"
                     :aria-invalid="hasError('min_rub') || undefined"
                     :aria-describedby="hasError('min_rub') ? 'market-band-err-min_rub' : undefined"
                     data-testid="market-band-min-input" />
        <small v-if="hasError('min_rub')" id="market-band-err-min_rub" class="f-err">
          {{ errors.get('min_rub') }}</small>
      </label>
      <label>Avg, ₽
        <InputNumber v-model="avg" :min="0" :max-fraction-digits="0"
                     :aria-invalid="hasError('avg_rub') || undefined"
                     :aria-describedby="hasError('avg_rub') ? 'market-band-err-avg_rub' : undefined"
                     data-testid="market-band-avg-input" />
        <small v-if="hasError('avg_rub')" id="market-band-err-avg_rub" class="f-err">
          {{ errors.get('avg_rub') }}</small>
      </label>
      <label>Max, ₽
        <InputNumber v-model="max" :min="0" :max-fraction-digits="0"
                     :aria-invalid="hasError('max_rub') || undefined"
                     :aria-describedby="hasError('max_rub') ? 'market-band-err-max_rub' : undefined"
                     data-testid="market-band-max-input" />
        <small v-if="hasError('max_rub')" id="market-band-err-max_rub" class="f-err">
          {{ errors.get('max_rub') }}</small>
      </label>
      <label>Премия, %
        <InputNumber v-model="bonus" :min="0" :max="100" :max-fraction-digits="2"
                     placeholder="пусто — нет"
                     :aria-invalid="hasError('bonus_pct') || undefined"
                     :aria-describedby="hasError('bonus_pct') ? 'market-band-err-bonus_pct' : undefined"
                     data-testid="market-band-bonus-input" />
        <small v-if="hasError('bonus_pct')" id="market-band-err-bonus_pct" class="f-err">
          {{ errors.get('bonus_pct') }}</small>
      </label>
      <label v-if="!band">Действует с
        <!-- календарём PrimeVue (панель открывается на фокусе; после fill — Escape,
             память primevue-tooltip-datepicker-gotchas) -->
        <DatePicker v-model="from" date-format="yy-mm-dd" :manual-input="true"
                    data-testid="market-band-from-input" />
      </label>
    </div>
    <template #footer>
      <Button label="Отмена" severity="secondary" text data-testid="market-band-cancel"
              @click="visible = false" />
      <!-- кнопка доступна всегда: ошибки показывает отправка, не ввод -->
      <Button :label="band ? 'Сохранить' : 'Добавить'" :loading="busy"
              data-testid="market-band-submit" @click="submit" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import DatePicker from 'primevue/datepicker'
import Dialog from 'primevue/dialog'
import InputNumber from 'primevue/inputnumber'
import Message from 'primevue/message'
import Select from 'primevue/select'
import { amtApi, type AmtBandOut, type AmtCodeOut } from '../api/endpoints'
import { fieldErrors } from '../api/errors'
import { localIsoDate } from '../domain/date'
import { useToast } from 'primevue/usetoast'

const props = defineProps<{ code: AmtCodeOut | null; band: AmtBandOut | null }>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ saved: [] }>()

const toast = useToast()

const amtGrade = ref<string | null>(null)
const qualification = ref<string | null>(null)
const min = ref<number | null>(null)
const avg = ref<number | null>(null)
const max = ref<number | null>(null)
const bonus = ref<number | null>(null)
const from = ref<Date | null>(null)
const busy = ref(false)

// уровни должности — из карточки; квалификации — перечень значений рыночных вилок системы,
// грузится на каждое открытие (стандарт диалога: никаких данных от прошлого открытия)
const levelOptions = computed(() =>
  (props.code?.levels ?? []).map((l) => ({ label: `${l.level_code} — ${l.level_title}`, value: l.level_code })))
const qualificationOptions = ref<string[]>([])
const loadingDicts = ref(false)

/** ошибки полей: ключ — имя поля AmtBandIn / AmtBandPatch (как в loc сервера) */
const errors = ref(new Map<string, string>())
const hasError = (field: string) => errors.value.has(field)

watch(visible, async (open) => {
  if (!open) return
  const b = props.band
  amtGrade.value = b?.amt_grade ?? null
  qualification.value = b?.qualification || null
  min.value = b ? b.min_rub : null
  avg.value = b ? b.avg_rub : null
  max.value = b ? b.max_rub : null
  bonus.value = b?.bonus_pct == null ? null : b.bonus_pct
  from.value = null // дата действия не правится
  errors.value = new Map()
  busy.value = false
  loadingDicts.value = true
  try {
    // названия квалификаций — не зарплатные данные; окно открывается только с правом
    // импорта, а раздел «Должности АМТ» — с чтением персонала
    qualificationOptions.value = await amtApi.qualifications()
  } catch { /* справочник не загрузился — ошибка показана глобальным каналом */ } finally {
    loadingDicts.value = false
  }
}, { immediate: true })

const RANGE_MSG = 'вилка должна расти: Min ≤ Avg ≤ Max'

/** проверка на отправке (те же правила, что на сервере): ошибки у полей, запрос не уходит */
function validate(): boolean {
  const map = new Map<string, string>()
  if (!amtGrade.value) map.set('amt_grade', 'выберите уровень — уровни этой должности АМТ')
  if (!(qualification.value || '').trim()) map.set('qualification', 'укажите квалификацию')
  if (min.value == null) map.set('min_rub', 'укажите минимум вилки')
  if (avg.value == null) map.set('avg_rub', 'укажите среднее вилки')
  if (max.value == null) map.set('max_rub', 'укажите максимум вилки')
  if (min.value != null && min.value < 0) map.set('min_rub', 'вилка — неотрицательные суммы')
  if (min.value != null && avg.value != null && min.value > avg.value) map.set('min_rub', RANGE_MSG)
  if (avg.value != null && max.value != null && avg.value > max.value) map.set('avg_rub', RANGE_MSG)
  if (bonus.value != null && !(0 <= bonus.value && bonus.value <= 100)) {
    map.set('bonus_pct', 'коэффициент премии — от 0 до 100 %')
  }
  errors.value = map
  return map.size === 0
}

async function submit() {
  const c = props.code
  const grade = amtGrade.value
  const qual = (qualification.value || '').trim()
  if (!c || !grade || !validate()) return
  busy.value = true
  try {
    if (props.band) {
      await amtApi.patchBand(props.band.id, {
        min_rub: min.value!, avg_rub: avg.value!, max_rub: max.value!, bonus_pct: bonus.value,
      })
      toast.add({ severity: 'success', life: 4000, summary: 'Рыночная вилка сохранена',
        detail: `${c.code} · ${grade} · ${qual}` })
    } else {
      await amtApi.createBand({
        amt_code: c.code, amt_grade: grade, qualification: qual,
        min_rub: min.value!, avg_rub: avg.value!, max_rub: max.value!, bonus_pct: bonus.value,
        effective_from: from.value ? localIsoDate(from.value) : null,
      })
      toast.add({ severity: 'success', life: 4000, summary: 'Рыночная вилка добавлена',
        detail: `${c.code} · ${grade} · ${qual}` })
    }
    visible.value = false
    emit('saved')
  } catch (e) {
    // отказ сервера 422 — перечень «поле — причина» к тем же полям; текст — глобальный канал
    const server = fieldErrors(e)
    errors.value = server.size ? server : new Map()
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.band-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; }
.band-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; min-width: 0; }
.band-form :deep(.p-select),
.band-form :deep(.p-inputnumber),
.band-form :deep(.p-datepicker) { width: 100%; }
/* уровень и квалификация — ключ вилки, во всю сетку; заголовок вилки — тоже */
.band-form label:first-child, .band-form label:nth-child(2), .head { grid-column: 1 / -1; }
.head { font-weight: 600; font-size: 0.85rem; margin-top: var(--sp-1);
  border-top: 1px dashed var(--t-border); padding-top: var(--sp-2); }
.f-err { color: var(--t-danger); }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.78rem; }
/* пары полей складываются в колонку на узком экране (окно целиком в границах экрана) */
@media (max-width: 640px) {
  .band-form { grid-template-columns: 1fr; }
}
</style>
