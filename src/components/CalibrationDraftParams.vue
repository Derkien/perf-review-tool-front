<template>
  <!-- Шаг «Параметры» мастера калибровки: таблица бакетов — дата/время, ведущий,
       типы анкет; дефолты выставлены (К.4), пустая дата подсвечена и не пускает
       вперёд (валидация на клиенте, сервер проверяет своего — Ф1). -->
  <AppTable :value="shown" size="small" row-key="key" table-testid="draft-params"
            striped-rows
            empty-text="Бакетов нет — вернитесь на шаг «Состав» и добавьте">
    <template #filters>
      <span class="f-search">
        <i class="pi pi-search" />
        <InputText v-model="fTitle" placeholder="Поиск: бакет" size="small" class="w100"
                   data-testid="draft-params-q" />
      </span>
    </template>
    <template #quick>
      <!-- быстрые фильтры по смыслу: проблемные бакеты в один клик (Т9) -->
      <FilterChips v-model="problemChips" :options="problemChipOptions" multiple
                   aria-label="Быстрые фильтры: проблемные бакеты" testid="draft-params-chip" />
    </template>

    <Column field="title" header="Бакет" sortable style="min-width: 200px">
      <template #body="{ data: b }">
        <b>{{ b.title }}</b>
        <div class="muted small">{{ b.employee_ids.length }} сотрудн. ·
          {{ b.participant_ids.length }} участн.</div>
      </template>
    </Column>
    <!-- дата обязательна (К.4): пустая — подсветка, вперёд не пустим. Поле показывает
         дату и время (PrimeVue дописывает время сам при show-time); ввод с клавиатуры —
         «yyyy-mm-dd ЧЧ:ММ» (см. onDateType) -->
    <Column header="Дата и время" style="width: 230px">
      <template #body="{ data: b }">
        <DatePicker :model-value="dateOf(b)" date-format="yy-mm-dd" show-time hour-format="24"
                    show-icon :invalid="!b.scheduled_at" placeholder="дата и время сессии"
                    :data-testid="`draft-params-date-${b.key}`"
                    @update:model-value="(d: Date | Date[] | (Date | null)[] | null | undefined) => setDate(b, d)"
                    @input="(e: Event) => onDateType(b, e)" />
      </template>
    </Column>
    <Column header="Ведущий" style="min-width: 220px">
      <template #body="{ data: b }">
        <Select :model-value="b.host_user_id" :options="users" option-label="full_name"
                option-value="id" placeholder="ведущий сессии" size="small" filter show-clear
                class="w100" :data-testid="`draft-params-host-${b.key}`"
                @update:model-value="(v: number | null) => { b.host_user_id = v }" />
      </template>
    </Column>
    <Column header="Типы анкет">
      <template #header>
        <span class="types-head">
          Типы анкет
          <!-- «Применить ко всем»: типы первой строки — всем бакетам (спека 3.3) -->
          <Button icon="pi pi-clone" text rounded size="small" severity="secondary"
                  aria-label="Применить ко всем"
                  v-tooltip.top="'Применить типы первой строки ко всем бакетам'"
                  data-testid="draft-params-types-all" @click="applyTypesToAll" />
        </span>
      </template>
      <template #body="{ data: b }">
        <!-- справочник — выбором (Ф3); «нужно от API»: /competencies/types/all не
             отдаёт id, опции появятся, когда API отдаст id типов (отчёт R2-C-front) -->
        <MultiSelect :model-value="b.assessed_type_ids" :options="typeOptions"
                     option-label="title" option-value="id" display="chip" size="small"
                     class="w100" placeholder="что оценивается"
                     :data-testid="`draft-params-types-${b.key}`"
                     @update:model-value="(v: number[]) => { b.assessed_type_ids = v }" />
      </template>
    </Column>
    <Column header="Действия" style="width: 72px" frozen align-frozen="right">
      <template #body="{ data: b }">
        <!-- пустой бакет запуск не пройдёт — убрать можно сразу -->
        <Button icon="pi pi-trash" text rounded size="small" severity="danger"
                aria-label="Удалить бакет" v-tooltip.top="'Удалить пустой бакет'"
                :disabled="b.employee_ids.length > 0"
                :data-testid="`draft-params-remove-${b.key}`" @click="removeBucket(b)" />
      </template>
    </Column>
  </AppTable>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import FilterChips from './FilterChips.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import DatePicker from 'primevue/datepicker'
import InputText from 'primevue/inputtext'
import MultiSelect from 'primevue/multiselect'
import Select from 'primevue/select'
import { computed, ref } from 'vue'
import type { CalibBucket, CalibTypeOption, CalibUser } from '../domain/calibration'
import { defaultScheduledAt } from '../domain/calibration'

defineProps<{
  users: CalibUser[]
  typeOptions: CalibTypeOption[]
}>()

const buckets = defineModel<CalibBucket[]>('buckets', { required: true })

const fTitle = ref('')
const problemChips = ref<string[]>([])

const shown = computed(() => {
  const q = fTitle.value.trim().toLowerCase()
  return buckets.value.filter((b) =>
    (!q || b.title.toLowerCase().includes(q))
    && (!problemChips.value.includes('nodate') || !b.scheduled_at)
    && (!problemChips.value.includes('nohost') || !b.host_user_id))
})

const problemChipOptions = computed(() => {
  const q = fTitle.value.trim().toLowerCase()
  const pool = buckets.value.filter((b) => !q || b.title.toLowerCase().includes(q))
  return [
    { value: 'nodate', label: 'Без даты', count: pool.filter((b) => !b.scheduled_at).length },
    { value: 'nohost', label: 'Без ведущего', count: pool.filter((b) => !b.host_user_id).length },
  ]
})

/** ISO-строка ↔ Date для DatePicker: datepicker работает Date, сервер — ISO */
function dateOf(b: CalibBucket): Date | null {
  if (!b.scheduled_at) return null
  const d = new Date(b.scheduled_at)
  return Number.isNaN(d.getTime()) ? null : d
}

function setDate(b: CalibBucket, value: Date | Date[] | (Date | null)[] | null | undefined) {
  const d = Array.isArray(value) ? (value[0] as Date | null) : value ?? null
  if (!d) { b.scheduled_at = null; return }
  const pad = (n: number) => String(n).padStart(2, '0')
  b.scheduled_at = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Ввод с клавиатуры в поле даты-времени: PrimeVue 4.5.5 при hourFormat="24"
 *  напечатанный текст сам не применяет — populateTime падает на отсутствии am/pm,
 *  а onInput глотает ошибку (поле молча откатывается к прежнему значению); событие
 *  input при этом бросает. Разбираем «yyyy-mm-dd ЧЧ:ММ» здесь; выбор в панели
 *  идёт штатным update:model-value. */
// shortcut: обход ошибки PrimeVue 4.5.5 (ввод времени в 24-часовом поле) — снять
// при апгрейде primevue выше 4.5.5 вместе с onDateType и @input
function onDateType(b: CalibBucket, ev: Event) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec((ev.target as HTMLInputElement).value.trim())
  if (!m) return // неполный или чужой формат — не трогаем модель
  const [, y, mo, d, h, mi] = m
  if (Number(h) > 23 || Number(mi) > 59) return
  const date = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi))
  if (date.getMonth() !== Number(mo) - 1 || date.getDate() !== Number(d)) return // 31 февраля
  b.scheduled_at = `${y}-${mo}-${d}T${h}:${mi}`
}

function removeBucket(b: CalibBucket) {
  buckets.value = buckets.value.filter((x) => x.key !== b.key)
}

function applyTypesToAll() {
  const first = buckets.value[0]
  if (!first) return
  for (const b of buckets.value) b.assessed_type_ids = [...first.assessed_type_ids]
}

/** выставить дефолтные даты бакетам без даты (К.4: «есть дефолтные значения —
 *  выставь эти дефолтные значения»); вызывает мастер при входе на шаг */
function fillDefaultDates() {
  const fallback = defaultScheduledAt()
  for (const b of buckets.value) if (!b.scheduled_at) b.scheduled_at = fallback
}

defineExpose({ fillDefaultDates })
</script>

<style scoped>
.types-head { display: inline-flex; gap: 4px; align-items: center; }
.muted { color: var(--t-text-subtle); }
.small { font-size: .82rem; }
.w100 { width: 100%; }
</style>
