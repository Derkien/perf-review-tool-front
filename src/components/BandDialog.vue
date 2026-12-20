<template>
  <!-- Ставка должности (change position-dictionaries): создание (BandIn, должность
       подставлена) и правка (BandPatch — грейд и дата действия не меняются).
       Справочные поля — выбором (Select из справочников), не текстом (приёмка 20.12):
       проверка — на «Сохранить», ошибки у полей и сводкой, запрос не уходит, ввод
       сохранён; ошибки сервера (422, detail-список) встают к своим полям. Специальность
       собирается из вида, направления и технологии в строку spec (split_spec сервера).
       Ошибки API — глобальным каналом, успех — тостом -->
  <Dialog v-model:visible="visible" modal
          :style="{ width: '560px', maxWidth: '94vw' }" data-testid="band-dialog">
    <template #header>
      <!-- длинный заголовок усекается, полное название — в подсказке (окно в границах экрана) -->
      <span class="band-title" v-tooltip.top="{ value: title, class: 'tip-wide' }">{{ title }}</span>
    </template>
    <p v-if="loadingDicts" class="muted small" data-testid="band-dicts-loading">Справочники загружаются…</p>
    <Message v-else-if="errors.size" severity="error" :closable="false" data-testid="band-errors">
      Ошибок: {{ errors.size }} — запрос не отправлен, исправьте поля ниже.
    </Message>
    <div class="band-form">
      <label>Грейд
        <Select v-if="!band" v-model="grade" :options="gradeOptions" option-label="label"
                option-value="value" placeholder="Грейд" :disabled="loadingDicts"
                :aria-invalid="hasError('grade') || undefined"
                :aria-describedby="hasError('grade') ? 'band-err-grade' : undefined"
                data-testid="band-grade-select" />
        <!-- при правке грейд не меняется (BandPatch): показываем значение как есть,
             в том числе легаси-грейд, которого пока нет в справочнике -->
        <InputText v-else v-model="grade" :disabled="true" data-testid="band-grade-input" />
        <small v-if="hasError('grade')" id="band-err-grade" class="f-err">{{ errors.get('grade') }}</small>
      </label>
      <label>Вид специальности
        <Select v-model="kind" :options="SPEC_KINDS" option-label="label" option-value="value"
                placeholder="специалист" data-testid="band-kind-select" />
      </label>
      <label>Направление
        <InputText v-model="track" placeholder="Backend" :aria-invalid="hasError('spec') || undefined"
                   data-testid="band-track-input" />
        <small v-if="hasError('spec')" class="f-err">{{ errors.get('spec') }}</small>
      </label>
      <label>Технология
        <InputText v-model="tech" placeholder="Python" data-testid="band-tech-input" />
      </label>
      <label>Код АМТ
        <!-- ставка без соответствия АМТ допустима: оба поля очищаются (show-clear) -->
        <Select v-model="amtCode" :options="codeOptions" option-label="label" option-value="value"
                filter placeholder="без соответствия АМТ" :disabled="loadingDicts" show-clear
                :aria-invalid="hasError('amt_code') || undefined"
                :aria-describedby="hasError('amt_code') ? 'band-err-amt_code' : undefined"
                data-testid="band-amt-code-select" @update:model-value="onCodeChange" />
        <small v-if="hasError('amt_code')" id="band-err-amt_code" class="f-err">{{ errors.get('amt_code') }}</small>
      </label>
      <label>Грейд АМТ
        <Select v-model="amtGrade" :options="levelOptions" option-label="label" option-value="value"
                filter placeholder="уровень выбранного кода" :disabled="!amtCode" show-clear
                :aria-invalid="hasError('amt_grade') || undefined"
                :aria-describedby="hasError('amt_grade') ? 'band-err-amt_grade' : undefined"
                data-testid="band-amt-grade-select" />
        <small v-if="hasError('amt_grade')" id="band-err-amt_grade" class="f-err">{{ errors.get('amt_grade') }}</small>
      </label>
      <label>Квалификация
        <InputText v-model="qualification" :aria-invalid="hasError('qualification') || undefined"
                   data-testid="band-qualification-input" />
        <small v-if="hasError('qualification')" class="f-err">{{ errors.get('qualification') }}</small>
      </label>
      <label>Min, ₽
        <InputNumber v-model="min" :min="0" :max-fraction-digits="0"
                     :aria-invalid="hasError('min_rub') || undefined"
                     :aria-describedby="hasError('min_rub') ? 'band-err-min_rub' : undefined"
                     data-testid="band-min-input" />
        <small v-if="hasError('min_rub')" id="band-err-min_rub" class="f-err">{{ errors.get('min_rub') }}</small>
      </label>
      <label>Avg, ₽
        <InputNumber v-model="avg" :min="0" :max-fraction-digits="0"
                     :aria-invalid="hasError('avg_rub') || undefined"
                     :aria-describedby="hasError('avg_rub') ? 'band-err-avg_rub' : undefined"
                     data-testid="band-avg-input" />
        <small v-if="hasError('avg_rub')" id="band-err-avg_rub" class="f-err">{{ errors.get('avg_rub') }}</small>
      </label>
      <label>Max, ₽
        <InputNumber v-model="max" :min="0" :max-fraction-digits="0"
                     :aria-invalid="hasError('max_rub') || undefined"
                     :aria-describedby="hasError('max_rub') ? 'band-err-max_rub' : undefined"
                     data-testid="band-max-input" />
        <small v-if="hasError('max_rub')" id="band-err-max_rub" class="f-err">{{ errors.get('max_rub') }}</small>
      </label>
      <label>Премия, %
        <InputNumber v-model="bonus" :min="0" :max="100" :max-fraction-digits="2"
                     placeholder="пусто — нет"
                     :aria-invalid="hasError('bonus_pct') || undefined"
                     :aria-describedby="hasError('bonus_pct') ? 'band-err-bonus_pct' : undefined"
                     data-testid="band-bonus-input" />
        <small v-if="hasError('bonus_pct')" id="band-err-bonus_pct" class="f-err">{{ errors.get('bonus_pct') }}</small>
      </label>
      <label v-if="!band">Действует с
        <!-- календарём PrimeVue (панель открывается на фокусе; после fill — Escape,
             память primevue-tooltip-datepicker-gotchas) -->
        <DatePicker v-model="from" date-format="yy-mm-dd" :manual-input="true"
                    :aria-invalid="hasError('effective_from') || undefined"
                    data-testid="band-from-input" />
        <small v-if="hasError('effective_from')" class="f-err">{{ errors.get('effective_from') }}</small>
      </label>
    </div>
    <template #footer>
      <Button label="Отмена" severity="secondary" text data-testid="band-cancel"
              @click="visible = false" />
      <!-- кнопка доступна всегда: ошибки показывает отправка, не ввод (приёмка 20.12) -->
      <Button :label="band ? 'Сохранить' : 'Добавить'" :loading="busy"
              data-testid="band-submit" @click="submit" />
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import DatePicker from 'primevue/datepicker'
import Dialog from 'primevue/dialog'
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import { amtApi, dictionariesApi, type AmtBandOut, type BandIn, type BandPatch } from '../api/endpoints'
import { ApiError } from '../api/errors'
import { useToast } from 'primevue/usetoast'
import { joinSpec, SPEC_KINDS, splitSpec, type SpecKind } from '../domain/positionSpec'
import { localDate, localIsoDate } from '../domain/date'

const props = defineProps<{ positionName: string; band: AmtBandOut | null }>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ saved: [] }>()

const toast = useToast()

// справочные поля — из справочников; грузятся на каждое открытие (стандарт диалога:
// никаких данных от прошлого открытия)
const gradeOptions = ref<{ label: string; value: string }[]>([])
const codeOptions = ref<{ label: string; value: string; levels: { label: string; value: string }[] }[]>([])
const loadingDicts = ref(false)

const title = computed(() =>
  props.band ? `Ставка: ${props.band.grade} · ${props.positionName}` : `Новая ставка — ${props.positionName}`)

const grade = ref('')
const kind = ref<SpecKind>('specialist')
const track = ref('')
const tech = ref('')
const amtCode = ref<string | null>('')
const amtGrade = ref<string | null>('')
const qualification = ref('')
const min = ref<number | null>(null)
const avg = ref<number | null>(null)
const max = ref<number | null>(null)
const bonus = ref<number | null>(null)
const from = ref<Date | null>(null)
const busy = ref(false)

/** ошибки полей: ключ — имя поля BandIn/BandPatch (как в loc серверного отказа) */
const errors = ref(new Map<string, string>())
const hasError = (field: string) => errors.value.has(field)

const levelOptions = computed(() =>
  codeOptions.value.find((c) => c.value === amtCode.value)?.levels ?? [])

/** смена или очистка кода сбрасывает уровень: уровень всегда из уровней этого кода */
function onCodeChange() {
  amtGrade.value = ''
}

async function loadDicts() {
  loadingDicts.value = true
  try {
    const [gradeItems, codes] = await Promise.all([
      dictionariesApi.items('grade'),
      amtApi.codes(),
    ])
    // грейд — двумя названиями, как в остальных списках грейдов («Основной 1 (Middle)»)
    gradeOptions.value = gradeItems.map((g) => ({
      label: g.title ? `${g.value} (${g.title})` : g.value,
      value: g.value,
    }))
    codeOptions.value = codes.map((c) => ({
      label: `${c.code} — ${c.activity}`,
      value: c.code,
      levels: c.levels.map((l) => ({ label: `${l.level_code} — ${l.level_title}`, value: l.level_code })),
    }))
  } catch { /* справочники не загрузились — ошибка показана глобальным каналом */ } finally {
    loadingDicts.value = false
  }
}

// каждое открытие — с чистого состояния: поля собраны с той ставки, которую правят
watch(visible, (open) => {
  if (!open) return
  const b = props.band
  grade.value = b?.grade ?? ''
  const spec = splitSpec(b?.spec)
  kind.value = spec.kind
  track.value = spec.track
  tech.value = spec.tech
  amtCode.value = b?.amt_code || ''
  amtGrade.value = b?.amt_grade || ''
  qualification.value = b?.qualification ?? ''
  min.value = b ? b.min_rub : null
  avg.value = b ? b.avg_rub : null
  max.value = b ? b.max_rub : null
  bonus.value = b?.bonus_pct == null ? null : b.bonus_pct
  from.value = null // дата действия не правится (BandPatch её не содержит), при создании — по выбору
  errors.value = new Map()
  busy.value = false
  void loadDicts()
}, { immediate: true })

const AMT_PAIR_MSG = 'заполните и код, и уровень АМТ — или очистите оба'
const RANGE_MSG = 'вилка должна расти: Min ≤ Avg ≤ Max'

/** проверка на отправке (те же правила, что на сервере): ошибки у полей, запрос не уходит */
function validate(): boolean {
  const map = new Map<string, string>()
  if (!grade.value) map.set('grade', 'выберите грейд — грейды задаёт справочник')
  if (!amtCode.value && !amtGrade.value) {
    // ставка без соответствия АМТ допустима — оба пусты
  } else if (!amtCode.value || !amtGrade.value) {
    map.set(amtCode.value ? 'amt_grade' : 'amt_code', AMT_PAIR_MSG)
  }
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

/** отказ сервера 422 — перечень «поле — причина» ставится к тем же полям (detail из
 *  ApiError; по e.status не ветвим — он не заполнен) */
function collectServerErrors(e: unknown): boolean {
  const detail = e instanceof ApiError ? e.detail : undefined
  if (!Array.isArray(detail)) return false
  const map = new Map<string, string>()
  for (const item of detail as { loc?: unknown[]; msg?: string }[]) {
    const field = Array.isArray(item.loc) ? String(item.loc[1]) : ''
    if (field && item.msg && !map.has(field)) map.set(field, item.msg)
  }
  if (!map.size) return false
  errors.value = map
  return true
}

async function submit() {
  if (!validate()) return
  busy.value = true
  try {
    const spec = joinSpec(kind.value, track.value, tech.value)
    if (props.band) {
      const patch: BandPatch = {
        spec: spec || null,
        amt_code: amtCode.value ?? '',
        amt_grade: amtGrade.value ?? '',
        qualification: qualification.value.trim() || null,
        min_rub: min.value!,
        avg_rub: avg.value!,
        max_rub: max.value!,
        bonus_pct: bonus.value,
      }
      await amtApi.patchBand(props.band.id, patch)
      toast.add({ severity: 'success', life: 4000, summary: 'Ставка сохранена',
        detail: `${props.band.grade} · ${props.positionName}` })
    } else {
      const body: BandIn = {
        position_name: props.positionName,
        grade: grade.value,
        spec: spec || null,
        amt_code: amtCode.value ?? '',
        amt_grade: amtGrade.value ?? '',
        qualification: qualification.value.trim() || null,
        min_rub: min.value!,
        avg_rub: avg.value!,
        max_rub: max.value!,
        bonus_pct: bonus.value,
        effective_from: from.value ? localIsoDate(from.value) : null,
      }
      await amtApi.createBand(body)
      toast.add({ severity: 'success', life: 4000, summary: 'Ставка добавлена',
        detail: `${body.grade} · ${props.positionName}` })
    }
    visible.value = false
    emit('saved')
  } catch (e) {
    if (!collectServerErrors(e)) errors.value = new Map()
    /* сам текст ошибки показан глобальным каналом; перечень — у полей */
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
/* заголовок усекается в границах окна, полное название — в подсказке */
.band-title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  min-width: 0; }
.band-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; }
.band-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; min-width: 0; }
.band-form :deep(.p-select),
.band-form :deep(.p-inputnumber),
.band-form :deep(.p-datepicker),
.band-form :deep(.p-inputtext) { width: 100%; }
.f-err { color: var(--t-danger); }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.78rem; }
/* пары полей складываются в колонку на узком экране (окно целиком в границах экрана) */
@media (max-width: 640px) {
  .band-form { grid-template-columns: 1fr; }
}
</style>
