<template>
  <div>
    <div class="comp-head">
      <SelectButton v-if="effKinds.length > 1" v-model="effKind" :options="effKinds"
                    option-label="label" option-value="value" />
    </div>
    <template v-if="effKind === 'efficiency'">
      <Card style="max-width: 820px">
        <template #title>Эффективность — помесячно</template>
        <template #content>
          <SparkLine v-if="effRows.length" :width="700" :height="100"
                     :points="effRows.map((e: any) => ({ label: e.month, value: e.value }))" />
          <div class="trend-line" v-if="effTrend">
            Тренд: <b :style="{ color: effTrend.color }">{{ effTrend.arrow }} {{ effTrend.text }}</b>
            ({{ effTrend.from }} → {{ effTrend.to }}, {{ effTrend.delta > 0 ? '+' : '' }}{{ effTrend.delta }})
          </div>
          <!-- фильтры в блоке таблицы (Т2): Месяц — выбором, Результат — число (только сортировка) -->
          <AppTable attention-exempt="агрегат: результаты сотрудника по месяцам — числа для чтения, действий по строке нет"
                    :value="filteredEffRows" size="small" style="max-width: 360px">
            <template #filters>
              <Select v-if="monthOptions.length" v-model="fMonth" :options="monthOptions" show-clear
                      placeholder="Месяц" size="small" class="f-field" data-testid="eff-month-filter" />
            </template>
            <Column field="month" header="Месяц" sortable />
            <Column field="value" header="Результат" sortable />
          </AppTable>
          <p v-if="!effRows.length" class="muted">нет данных</p>
        </template>
      </Card>
      <Card v-if="effParams.length" style="margin-top: 12px; max-width: 820px">
        <template #title>Аналитика параметров</template>
        <template #content>
          <!-- фильтры (Т2): Параметр — выбором; Динамика и Тренд — составные, без фильтра -->
          <AppTable attention-exempt="агрегат: аналитика параметров сотрудника — числа и тренды, действий по строке нет"
                    :value="filteredParams" size="small">
            <template #filters>
              <Select v-if="paramOptions.length" v-model="fParam" :options="paramOptions" show-clear
                      placeholder="Параметр" size="small" class="f-field" data-testid="eff-param-filter" />
            </template>
            <Column header="Параметр" sortable sort-field="code">
              <template #body="{ data: p }">{{ paramLabel(p.code) }}</template>
            </Column>
            <Column header="Динамика">
              <template #body="{ data: p }">
                <SparkLine v-if="p.series.length > 1" :width="160" :height="36"
                           :color="p.dir === 'спад' ? 'var(--t-danger)' : 'var(--t-success)'"
                           :points="p.series.map((v: number, i: number) => ({ label: effRows[i]?.month || '', value: v }))" />
                <span v-else class="muted">одно значение</span>
              </template>
            </Column>
            <Column header="Тренд">
              <template #body="{ data: p }">
                <span :style="{ color: p.dir === 'рост' ? 'var(--t-success)' : p.dir === 'спад' ? 'var(--t-danger)' : 'var(--t-text-subtle)', fontSize: '1.1rem' }">
                  {{ p.dir === 'рост' ? '↑' : p.dir === 'спад' ? '↓' : '=' }}
                </span>
              </template>
            </Column>
          </AppTable>
          <div class="reco">
            <b>Рекомендации:</b>
            <ul>
              <li v-for="(r, i) in effRecommendations" :key="i">{{ r }}</li>
              <li v-if="!effRecommendations.length">в целом всё стабильно — значимых отклонений нет</li>
            </ul>
          </div>
        </template>
      </Card>
    </template>
    <template v-else>
      <Card style="max-width: 640px">
        <template #title>Светофор</template>
        <template #content>
          <!-- фильтры (Т2): Дата (месяц) и Значение (светофор) — выбором -->
          <AppTable attention-exempt="агрегат: история светофора по месяцам — числа для чтения, действий по строке нет"
                    :value="filteredTrafficRows" size="small" style="max-width: 320px">
            <template #filters>
              <Select v-if="trafficMonthOptions.length" v-model="fTrafficMonth" :options="trafficMonthOptions" show-clear
                      placeholder="Дата" size="small" class="f-field" data-testid="traffic-month-filter" />
              <Select v-if="trafficValueOptions.length" v-model="fTrafficValue" :options="trafficValueOptions" show-clear
                      placeholder="Значение" size="small" class="f-field" data-testid="traffic-value-filter" />
            </template>
            <Column field="month" header="Дата" sortable />
            <Column header="Значение" sortable sort-field="value">
              <template #body="{ data: t }">
                <span class="traffic-dot" :class="trafficClass(t)" />
                {{ trafficLabel(t) }}
                <i v-if="t.source === 'manual'" class="pi pi-user-edit muted" style="font-size:.65rem;margin-left:4px"
                   v-tooltip.top="t.comment" />
              </template>
            </Column>
          </AppTable>
          <p v-if="!trafficRows.length" class="muted">нет данных — импортируйте файл светофора</p>
        </template>
      </Card>
    </template>
  </div>
</template>

<script setup lang="ts">
import AppTable from './AppTable.vue'
import { computed, ref } from 'vue'
import Card from 'primevue/card'
import Column from 'primevue/column'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import SparkLine from './SparkLine.vue'
import type { EmployeeCard, PublicSettings } from '../api/endpoints'

const props = defineProps<{ card: EmployeeCard; perms: Record<string, boolean>
  effLabels: Record<string, string> }>()

const effKind = ref('efficiency')
// подвкладка «Светофор» — только при праве просмотра светофора
const effKinds = computed(() => props.perms.traffic
  ? [{ label: 'Эффективность', value: 'efficiency' }, { label: 'Светофор', value: 'traffic' }]
  : [{ label: 'Эффективность', value: 'efficiency' }])

const effRows = computed(() => (props.card as any).efficiency || [])
const trafficRows = computed(() => (props.card as any).traffic || [])

// --- фильтры таблиц (Т2, клиентские по загруженным строкам): месяц и параметр —
//     выбором из имеющихся значений; числа и составные — только сортировка ---
const fMonth = ref<string | null>(null)
const monthOptions = computed(() => [...new Set(effRows.value.map((e: any) => e.month))].sort())
const filteredEffRows = computed(() => {
  const rows = [...effRows.value].reverse()
  return fMonth.value ? rows.filter((e: any) => e.month === fMonth.value) : rows
})

const fParam = ref<string | null>(null)
const paramOptions = computed(() =>
  effParams.value.map((p) => paramLabel(p.code)).sort((a, b) => a.localeCompare(b, 'ru')))
const filteredParams = computed(() =>
  fParam.value
    ? effParams.value.filter((p) => paramLabel(p.code) === fParam.value)
    : effParams.value)

const fTrafficMonth = ref<string | null>(null)
const fTrafficValue = ref<string | null>(null)
const trafficMonthOptions = computed(() => [...new Set(trafficRows.value.map((t: any) => t.month))].sort())
const trafficValueOptions = computed(() =>
  [...new Set<string>(trafficRows.value.map((t: any) => trafficLabel(t) as string))]
    .sort((a, b) => a.localeCompare(b, 'ru')))
const filteredTrafficRows = computed(() => {
  const rows = [...trafficRows.value].reverse()
  return rows.filter((t: any) =>
    (!fTrafficMonth.value || t.month === fTrafficMonth.value)
    && (!fTrafficValue.value || trafficLabel(t) === fTrafficValue.value))
})

const effTrend = computed(() => {
  const rows = effRows.value
  if (rows.length < 2) return null
  const from = rows[0].value, to = rows[rows.length - 1].value
  const delta = Math.round((to - from) * 100) / 100
  return {
    from, to, delta,
    text: delta > 0.3 ? 'рост' : delta < -0.3 ? 'спад' : 'стабильно',
    arrow: delta > 0.3 ? '↑' : delta < -0.3 ? '↓' : '=',
    color: delta > 0.3 ? 'var(--t-success)' : delta < -0.3 ? 'var(--t-danger)' : 'var(--t-text-muted)',
  }
})

const effParams = computed(() => {
  const rows = effRows.value
  if (!rows.length) return []
  const codes = new Set<string>()
  rows.forEach((r: any) => Object.keys(r.params || {}).forEach((c) => codes.add(c)))
  return Array.from(codes).map((code) => {
    const series = rows.map((r: any) => r.params?.[code]).filter((v: number | null) => v != null)
    const last = series[series.length - 1], prev = series[series.length - 2] ?? last
    const d = last - prev
    return { code, series, dir: d > 0.05 ? 'рост' : d < -0.05 ? 'спад' : 'ровно' }
  })
})

const effRecommendations = computed(() => {
  const out: string[] = []
  const downs = effParams.value.filter((p) => p.dir === 'спад')
  const ups = effParams.value.filter((p) => p.dir === 'рост')
  if (downs.length) out.push(`Подтянуть параметры со спадом: ${downs.map((p) => paramLabel(p.code)).join(', ')} — обсудить причины на 1-1`)
  if (ups.length) out.push(`Растущие параметры (${ups.map((p) => paramLabel(p.code)).join(', ')}) — закрепить успех`)
  if (effTrend.value?.text === 'спад') out.push('Общий тренд эффективности снижается — корректировка нагрузки/задач')
  if (effTrend.value?.text === 'рост') out.push('Общий тренд положительный — кандидат на повышенную сложность задач')
  return out
})

function paramLabel(code: string): string {
  return props.effLabels[code] || `код ${code}`
}

function trafficClass(t: any): string {
  return trafficLabel(t).startsWith('зел') ? 't-green' : trafficLabel(t).startsWith('жёл') ? 't-yellow' : 't-red'
}
function trafficLabel(t: any): string {
  if (t.label) return t.label
  return t.value >= 5.2 ? 'зелёный' : t.value >= 4.2 ? 'жёлтый' : 'красный'
}
</script>

<style scoped>
.comp-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; flex-wrap: wrap; gap: 10px; }
.trend-line { margin: 8px 0; }
.reco { margin-top: 10px; }
.reco ul { margin: 6px 0 0 18px; padding: 0; }
.traffic-dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 6px; }
.t-green { background: var(--t-success-solid); } .t-yellow { background: var(--t-warn-band-3); } .t-red { background: var(--t-danger-solid); }
</style>
