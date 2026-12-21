<template>
  <!-- Наша ставка должности (приказ 21.12): маппинг на АМТ (код · уровень ·
       квалификация) + НАША вилка, по умолчанию «совпадает один в один» с рыночной
       (кнопка «Взять рыночную») и правится независимо. Справочные поля — выбором из
       словарей, не текстом (Ф3); проверка — на «Сохранить», ошибки у полей и сводкой,
       запрос не уходит, ввод сохранён; ошибки сервера (422, detail-список) встают к
       своим полям (Ф1). Ошибки API — глобальным каналом, успех — тостом -->
  <Dialog v-model:visible="visible" modal
          :style="{ width: '640px', maxWidth: '94vw' }" data-testid="band-dialog">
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
        <Select v-model="grade" :options="gradeOptions" option-label="label"
                option-value="value" placeholder="Грейд" :disabled="loadingDicts"
                :aria-invalid="hasError('grade') || undefined"
                :aria-describedby="hasError('grade') ? 'band-err-grade' : undefined"
                data-testid="band-grade-select" />
        <small v-if="hasError('grade')" id="band-err-grade" class="f-err">{{ errors.get('grade') }}</small>
      </label>
      <label>Вид специальности
        <SelectButton v-model="kind" :options="SPEC_KINDS" option-label="label" option-value="value"
                      size="small" :allow-empty="false" data-testid="band-kind-select" />
      </label>
      <label>Специализация
        <!-- словарь «Специализация» (приказ 21.12: «специалитет — это отдельный словарь») -->
        <Select v-model="track" :options="trackOptions" option-label="value" option-value="value"
                placeholder="— без специализации —" show-clear :disabled="loadingDicts"
                :aria-invalid="hasError('spec_track') || undefined"
                :aria-describedby="hasError('spec_track') ? 'band-err-spec_track' : undefined"
                data-testid="band-track-select" />
        <small v-if="hasError('spec_track')" id="band-err-spec_track" class="f-err">
          {{ errors.get('spec_track') }}</small>
      </label>
      <label>Технология
        <!-- словарь «Технология» — значения ставки, не свободный текст (Ф3) -->
        <Select v-model="tech" :options="techOptions" option-label="value" option-value="value"
                placeholder="— без технологии —" show-clear :disabled="loadingDicts"
                :aria-invalid="hasError('spec_tech') || undefined"
                :aria-describedby="hasError('spec_tech') ? 'band-err-spec_tech' : undefined"
                data-testid="band-tech-select" />
        <small v-if="hasError('spec_tech')" id="band-err-spec_tech" class="f-err">
          {{ errors.get('spec_tech') }}</small>
      </label>
      <div class="amt-head">Маппинг на АМТ <span class="muted small">— тройкой или все три пусты («нет маппинга»)</span></div>
      <label>Код АМТ
        <Select v-model="amtCode" :options="codeOptions" option-label="label" option-value="value"
                filter placeholder="нет маппинга" :disabled="loadingDicts" show-clear
                :aria-invalid="hasError('amt_code') || undefined"
                :aria-describedby="hasError('amt_code') ? 'band-err-amt_code' : undefined"
                data-testid="band-amt-code-select" @update:model-value="onCodeChange" />
        <small v-if="hasError('amt_code')" id="band-err-amt_code" class="f-err">{{ errors.get('amt_code') }}</small>
      </label>
      <label>Уровень АМТ
        <Select v-model="amtGrade" :options="levelOptions" option-label="label" option-value="value"
                filter placeholder="уровень выбранного кода" :disabled="!amtCode" show-clear
                :aria-invalid="hasError('amt_grade') || undefined"
                :aria-describedby="hasError('amt_grade') ? 'band-err-amt_grade' : undefined"
                data-testid="band-amt-grade-select" @update:model-value="onGradeChange" />
        <small v-if="hasError('amt_grade')" id="band-err-amt_grade" class="f-err">{{ errors.get('amt_grade') }}</small>
      </label>
      <label>Квалификация
        <!-- квалификации рыночных вилок выбранного кода и уровня (сервер бракует пару,
             для которой рыночной вилки нет) -->
        <Select v-model="qualification" :options="qualOptions" filter
                placeholder="квалификация рыночной вилки" :disabled="!amtCode || !amtGrade" show-clear
                :aria-invalid="hasError('qualification') || undefined"
                :aria-describedby="hasError('qualification') ? 'band-err-qualification' : undefined"
                data-testid="band-qualification-select" @update:model-value="onQualChange" />
        <small v-if="hasError('qualification')" id="band-err-qualification" class="f-err">
          {{ errors.get('qualification') }}</small>
      </label>
      <!-- рыночная вилка выбранной тройки + «совпадает один в один» одним нажатием -->
      <div v-if="market" class="market-line" data-testid="band-market-line">
        <span data-testid="band-market-range">
          Рынок: {{ fmt(market.min_rub) }} – {{ fmt(market.max_rub) }},
          среднее {{ fmt(market.avg_rub) }}<template v-if="market.bonus_pct != null">, премия {{ market.bonus_pct }}%</template>
        </span>
        <Button label="Взять рыночную" icon="pi pi-download" text size="small"
                aria-label="Взять рыночную вилку" v-tooltip.top="'Заполнить нашу вилку рыночной «один в один»'"
                data-testid="band-take-market" @click="takeMarket" />
      </div>
      <div v-else-if="amtCode && amtGrade" class="market-line muted small" data-testid="band-market-missing">
        Для этой тройки рыночной вилки нет — загрузите её импортом «Вилки АМТ».
      </div>
      <div class="our-head">Наша вилка <span class="muted small">— может отличаться от рыночной</span></div>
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
import Message from 'primevue/message'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import {
  amtApi, dictionariesApi, positionsApi,
  type AmtBandOut, type CompanyBandIn, type CompanyBandOut, type CompanyBandPatch,
} from '../api/endpoints'
import { ApiError } from '../api/errors'
import { useToast } from 'primevue/usetoast'
import { SPEC_KINDS, type SpecKind } from '../domain/positionSpec'
import { localIsoDate } from '../domain/date'

const props = defineProps<{ positionId: number; positionName: string; band: CompanyBandOut | null }>()
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ saved: [] }>()

const toast = useToast()

// справочные поля — из справочников; грузятся на каждое открытие (стандарт диалога:
// никаких данных от прошлого открытия)
const gradeOptions = ref<{ label: string; value: string }[]>([])
const trackOptions = ref<{ value: string }[]>([])
const techOptions = ref<{ value: string }[]>([])
const codeOptions = ref<{ label: string; value: string; levels: { label: string; value: string }[] }[]>([])
/** рыночные вилки выбранного кода АМТ: квалификации тройки и «Взять рыночную» */
const marketBands = ref<AmtBandOut[]>([])
const loadingDicts = ref(false)

const title = computed(() =>
  props.band ? `Ставка: ${props.band.grade} · ${props.positionName}` : `Новая ставка — ${props.positionName}`)

const grade = ref('')
const kind = ref<SpecKind>('specialist')
const track = ref<string | null>(null)
const tech = ref<string | null>(null)
const amtCode = ref<string | null>(null)
const amtGrade = ref<string | null>(null)
const qualification = ref<string | null>(null)
const min = ref<number | null>(null)
const avg = ref<number | null>(null)
const max = ref<number | null>(null)
const bonus = ref<number | null>(null)
const from = ref<Date | null>(null)
const busy = ref(false)

/** ошибки полей: ключ — имя поля CompanyBandIn/CompanyBandPatch (как в loc сервера) */
const errors = ref(new Map<string, string>())
const hasError = (field: string) => errors.value.has(field)

const levelOptions = computed(() =>
  codeOptions.value.find((c) => c.value === amtCode.value)?.levels ?? [])

/** квалификации рыночных вилок выбранного кода и уровня — варианты селекта */
const qualOptions = computed(() => {
  const quals = marketBands.value
    .filter((b) => b.amt_grade === amtGrade.value && b.qualification)
    .map((b) => b.qualification)
  return [...new Set(quals)].sort((a, b) => a.localeCompare(b))
})

/** рыночная вилка выбранной тройки — «Взять рыночную» и подпись над нашей вилкой */
const market = computed<AmtBandOut | null>(() =>
  marketBands.value.find((b) => b.amt_grade === amtGrade.value
    && b.qualification === (qualification.value || '')) ?? null)

/** смена или очистка кода сбрасывает уровень и квалификацию: тройка всегда согласована */
function onCodeChange() {
  amtGrade.value = null
  qualification.value = null
  void loadMarket()
}

function onGradeChange() {
  qualification.value = null
}

function onQualChange() { /* рынок пересчитается сам */ }

/** рыночные вилки кода — за деньгами-правами; окно ставки открывается только
 *  с ними (кнопка «Добавить ставку» гейтится в карточке должности) */
async function loadMarket() {
  if (!amtCode.value) {
    marketBands.value = []
    return
  }
  try {
    marketBands.value = await amtApi.bands(amtCode.value)
  } catch { /* текст — в глобальном канале; тройку можно выбрать без подсказки */ }
}

async function loadDicts() {
  loadingDicts.value = true
  try {
    const [gradeItems, trackItems, techItems, codes] = await Promise.all([
      dictionariesApi.items('grade'),
      dictionariesApi.items('specialty'),
      dictionariesApi.items('specialty-tech'),
      amtApi.codes(),
    ])
    // грейд — двумя названиями, как в остальных списках грейдов («Основной 1 (Middle)»)
    gradeOptions.value = gradeItems.map((g) => ({
      label: g.title ? `${g.value} (${g.title})` : g.value,
      value: g.value,
    }))
    trackOptions.value = trackItems.map((g) => ({ value: g.value }))
    techOptions.value = techItems.map((g) => ({ value: g.value }))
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
  kind.value = (b?.spec_kind as SpecKind) ?? 'specialist'
  track.value = b?.spec_track || null
  tech.value = b?.spec_tech || null
  amtCode.value = b?.amt_code || null
  amtGrade.value = b?.amt_grade || null
  qualification.value = b?.qualification || null
  min.value = b ? b.min_rub : null
  avg.value = b ? b.avg_rub : null
  max.value = b ? b.max_rub : null
  bonus.value = b?.bonus_pct == null ? null : b.bonus_pct
  from.value = null // дата действия не правится (CompanyBandPatch её не содержит)
  errors.value = new Map()
  busy.value = false
  marketBands.value = []
  void loadDicts()
  if (amtCode.value) void loadMarket()
}, { immediate: true })

/** «совпадает один в один»: наша вилка = рыночная (правится потом независимо) */
function takeMarket() {
  if (!market.value) return
  min.value = market.value.min_rub
  avg.value = market.value.avg_rub
  max.value = market.value.max_rub
  bonus.value = market.value.bonus_pct ?? null
}

function fmt(v: number): string {
  return Math.round(v).toLocaleString('ru-RU')
}

const TRIPLE_MSG = 'заполните код, уровень и квалификацию АМТ — или очистите все три'
const RANGE_MSG = 'вилка должна расти: Min ≤ Avg ≤ Max'

/** проверка на отправке (те же правила, что на сервере): ошибки у полей, запрос не уходит */
function validate(): boolean {
  const map = new Map<string, string>()
  if (!grade.value) map.set('grade', 'выберите грейд — грейды задаёт справочник')
  const code = amtCode.value?.trim() ?? ''
  const amtGradeVal = amtGrade.value?.trim() ?? ''
  const qual = qualification.value?.trim() ?? ''
  if (code || amtGradeVal || qual) {
    // маппинг — только тройкой: первую пустую называем
    const empty = !code ? 'amt_code' : !amtGradeVal ? 'amt_grade' : !qual ? 'qualification' : null
    if (empty) map.set(empty, TRIPLE_MSG)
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
    if (props.band) {
      const patch: CompanyBandPatch = {
        grade: grade.value,
        spec_kind: kind.value,
        spec_track: track.value ?? '',
        spec_tech: tech.value ?? '',
        amt_code: amtCode.value ?? '',
        amt_grade: amtGrade.value ?? '',
        qualification: qualification.value ?? '',
        min_rub: min.value!,
        avg_rub: avg.value!,
        max_rub: max.value!,
        bonus_pct: bonus.value,
      }
      await positionsApi.patchCompanyBand(props.band.id, patch)
      toast.add({ severity: 'success', life: 4000, summary: 'Ставка сохранена',
        detail: `${grade.value} · ${props.positionName}` })
    } else {
      const body: CompanyBandIn = {
        position_id: props.positionId,
        grade: grade.value,
        spec_kind: kind.value,
        spec_track: track.value ?? '',
        spec_tech: tech.value ?? '',
        amt_code: amtCode.value ?? '',
        amt_grade: amtGrade.value ?? '',
        qualification: qualification.value ?? '',
        min_rub: min.value!,
        avg_rub: avg.value!,
        max_rub: max.value!,
        bonus_pct: bonus.value,
        effective_from: from.value ? localIsoDate(from.value) : null,
      }
      await positionsApi.createCompanyBand(body)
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
.band-form :deep(.p-selectbutton),
.band-form :deep(.p-inputtext) { width: 100%; }
/* секционные заголовки и рыночная подсказка — во всю сетку */
.amt-head, .our-head, .market-line { grid-column: 1 / -1; display: flex; align-items: baseline;
  gap: var(--sp-2); flex-wrap: wrap; }
.amt-head, .our-head { font-weight: 600; font-size: 0.85rem; margin-top: var(--sp-1);
  border-top: 1px dashed var(--t-border); padding-top: var(--sp-2); }
.market-line { justify-content: space-between; font-size: 0.85rem;
  background: var(--t-surface-sunken); border-radius: 8px; padding: var(--sp-3); }
.f-err { color: var(--t-danger); }
.muted { color: var(--t-text-subtle); }
.small { font-size: 0.78rem; }
/* пары полей складываются в колонку на узком экране (окно целиком в границах экрана) */
@media (max-width: 640px) {
  .band-form { grid-template-columns: 1fr; }
}
</style>
