<template>
  <div v-if="band" class="band-block">
    <!-- рыночная полка: та же ось, что у нашей вилки (К8-референс — сравнение
         «вы против диапазона рынка» в LinkedIn/Glassdoor/Levels.fyi) -->
    <div v-if="market" class="market-wrap" data-testid="band-market">
      <div class="market-head">
        <span class="muted">Рынок: <b data-testid="band-market-key">{{ market.amt_code }} · {{ market.amt_grade }}<template v-if="market.qualification"> · {{ market.qualification }}</template></b></span>
        <Tag :value="vsLabel" :severity="vsSeverity" data-testid="band-vs-market" />
      </div>
      <div class="market-scale">
        <div v-for="m in marketBoundaries" :key="m.key" class="m-tick" :style="{ left: m.pct }" />
        <!-- рыночная вилка: MIN–AVG и AVG–MAX двумя зонами -->
        <div class="m-bar" :style="{ left: pct(market.min), width: widthBetween(market.min, market.max) }">
          <div class="m-zone" :style="{ width: widthBetween(market.min, market.avg) }" />
          <div class="m-zone m-zone-hi" style="flex: 1" />
        </div>
        <div class="m-labels">
          <div v-for="m in marketBoundaries" :key="m.key" class="m-label" :style="{ left: m.pct }">
            <b>{{ m.name }}</b>
            <span>{{ fmt(m.value) }}</span>
          </div>
        </div>
      </div>
    </div>
    <!-- без маппинга рынок не выдумывается: честная пометка, никаких цифр (спека) -->
    <p v-else class="muted small market-none" data-testid="band-market-none">
      Маппинга на АМТ нет — рынок не показываем.
    </p>

    <div class="scale-wrap">
      <!-- чёрный балун совокупного дохода -->
      <div class="balloon" :style="{ left: pinPct }">
        <div class="balloon-body">{{ shortMoney(salaryTotal) }}</div>
        <div class="balloon-tail" />
      </div>

      <!-- наша вилка: шкала с зонами -->
      <div class="track">
        <div class="zone z-under" :style="{ width: pct(band.min) }" />
        <div class="zone z-min-avg" :style="{ left: pct(band.min), width: widthBetween(band.min, band.avg) }" />
        <div class="zone z-avg-max" :style="{ left: pct(band.avg), width: widthBetween(band.avg, band.max) }" />
        <div class="zone z-over" :style="{ left: pct(band.max) }" />
        <!-- позиции границ -->
        <div v-for="m in boundaries" :key="m.key" class="tick" :style="{ left: m.pct }" />
        <!-- позиция ЗП -->
        <div class="pin" :style="{ left: pinPct }" />
      </div>

      <!-- подписи под границами -->
      <div class="labels">
        <div v-for="m in boundaries" :key="m.key" class="label" :style="{ left: m.pct }">
          <b>{{ m.name }}</b>
          <span>{{ fmt(m.value) }}</span>
        </div>
      </div>
    </div>

    <!-- ui-exempt L2: расшифровка «ключ — значение» внутри виджета вилки, не выборка строк -->
    <div class="explain">
      <table class="et">
        <tr><td>Оклад</td><td>{{ fmt(salary) }} ₽</td></tr>
        <tr><td>Премия УУ</td><td>{{ fmt(salary * premiumPct) }} ₽</td></tr>
        <tr><td>Квартальный бонус</td><td>{{ bonus ? fmt(bonus) + ' ₽' : '—' }}</td></tr>
        <tr class="et-total"><td>Совокупный доход</td><td>{{ fmt(salaryTotal) }} ₽/мес</td></tr>
      </table>
      <table class="et">
        <tr><td>До MIN</td><td>{{ pctStr(advice?.to_min_pct) }}</td></tr>
        <tr><td>До AVG</td><td>{{ pctStr(advice?.to_avg_pct) }}</td></tr>
        <tr><td>До MAX</td><td>{{ pctStr(advice?.to_max_pct) }}</td></tr>
        <tr><td>Рекомендация</td><td class="et-reco">{{ advice?.recommendation || '—' }}</td></tr>
      </table>
    </div>
  </div>
  <p v-else class="muted">Вилка для должности/грейда не найдена — обновите кадровую матрицу или АМТ-справочник.</p>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import Tag from 'primevue/tag'

/** сторона вилки (наша — EmployeeSensitiveOut.band, рыночная — .market): min/avg/max
 *  и тройка АМТ (service.employee_band_info) */
type BandView = {
  min: number; avg: number; max: number
  amt_code?: string; amt_grade?: string; qualification?: string; bonus_pct?: number
}

const props = defineProps<{
  band: BandView | null
  /** рыночная вилка АМТ по маппингу; null — «маппинга на АМТ нет», рынок не показываем */
  market?: BandView | null
  /** вердикт «мы vs рынок» — с сервера (то же правило, что vs_market ставки: по средней);
   *  null/undefined — без маппинга */
  vsMarket?: 'equal' | 'above' | 'below' | null
  position: number | null
  salary: number
  premiumPct: number
  bonus: number
  salaryTotal: number
  advice?: { zone: string; recommendation: string; to_min_pct: number | null; to_avg_pct: number | null; to_max_pct: number | null } | null
}>()

const VS_LABEL: Record<string, string> = { equal: 'Мы в рынке', above: 'Мы выше рынка', below: 'Мы ниже рынка' }
const VS_SEVERITY: Record<string, string> = { equal: 'success', above: 'warn', below: 'info' }
// один источник правила — сервер (vs_market); клиент только подписывает
const vsLabel = computed(() => VS_LABEL[props.vsMarket ?? ''] ?? '')
const vsSeverity = computed(() => VS_SEVERITY[props.vsMarket ?? ''] ?? 'secondary')

// шкала — одна на обе вилки: покрывает их объединение и шире на 30% с каждой
// стороны, чтобы видно недоплаченных и переплаченных
const MARGIN = computed(() => {
  const lo = Math.min(props.band!.min, props.market?.min ?? props.band!.min)
  const hi = Math.max(props.band!.max, props.market?.max ?? props.band!.max)
  return Math.max((hi - lo) * 0.3, 20000)
})
const lo = computed(() => Math.min(props.band!.min, props.market?.min ?? props.band!.min) - MARGIN.value)
const hi = computed(() => Math.max(props.band!.max, props.market?.max ?? props.band!.max) + MARGIN.value)

function pct(v: number): string {
  return `${((v - lo.value) / (hi.value - lo.value)) * 100}%`
}
function widthBetween(a: number, b: number): string {
  return `${((b - a) / (hi.value - lo.value)) * 100}%`
}

const boundaries = computed(() => [
  { key: 'min', name: 'MIN', value: props.band!.min },
  { key: 'avg', name: 'AVG', value: props.band!.avg },
  { key: 'max', name: 'MAX', value: props.band!.max },
].map((m) => ({ ...m, pct: pct(m.value) })))

const marketBoundaries = computed(() => props.market ? [
  { key: 'min', name: 'MIN', value: props.market.min },
  { key: 'avg', name: 'AVG', value: props.market.avg },
  { key: 'max', name: 'MAX', value: props.market.max },
].map((m) => ({ ...m, pct: pct(m.value) })) : [])

const pinPct = computed(() =>
  `${Math.max(2, Math.min(98, ((props.salaryTotal - lo.value) / (hi.value - lo.value)) * 100))}%`)

function fmt(v?: number) { return Math.round(v || 0).toLocaleString('ru-RU') }
function shortMoney(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v % 1_000_000 === 0 ? 0 : 1).replace('.', ',')}м`
  if (v >= 1000) return `${Math.round(v / 1000)}к`
  return String(Math.round(v))
}
function pctStr(v: number | null | undefined): string {
  if (v == null) return '—'
  return v > 0 ? `+${v}%` : `${v}%`
}
</script>

<style scoped>
.band-block { max-width: 760px; }

/* рыночная полка над нашей шкалой — та же ось (проценты считаются от одного диапазона) */
/* горизонтальные поля — токен у обеих полок: рынок и наша шкала на одной оси */
.market-wrap { margin: 0 var(--sp-3) var(--sp-2); }
.market-head { display: flex; align-items: baseline; gap: var(--sp-2); margin-bottom: var(--sp-1); font-size: 0.85rem; }
.market-scale { position: relative; height: 44px; }
.m-tick {
  position: absolute; top: 0; height: 12px; width: 2px;
  background: var(--t-text-muted); transform: translateX(-50%); z-index: 2;
}
.m-bar { position: absolute; top: 0; height: 12px; display: flex; border-radius: 6px;
  overflow: hidden; box-shadow: 0 0 0 1px var(--t-border-strong); }
.m-zone { background: var(--t-warn-band-3); }
.m-zone-hi { background: var(--t-danger-tint); }
.m-labels { position: absolute; top: 16px; left: 0; right: 0; height: 28px; }
.m-label {
  position: absolute; top: 0; transform: translateX(-50%);
  display: flex; flex-direction: column; align-items: center; line-height: 1.2;
}
.m-label b { font-size: 0.64rem; color: var(--t-text-muted); letter-spacing: .03em; }
.m-label span { font-size: 0.7rem; color: var(--t-text-subtle); font-variant-numeric: tabular-nums; white-space: nowrap; }
.market-none { margin: 0 0 var(--sp-2); }

.scale-wrap { position: relative; margin: 46px var(--sp-3) var(--sp-2); }

/* чёрный балун с суммой */
.balloon {
  position: absolute; bottom: calc(100% + 6px); transform: translateX(-50%);
  display: flex; flex-direction: column; align-items: center; z-index: 3;
}
.balloon-body {
  background: var(--t-ink-2); color: var(--t-on-color); font-weight: 700; font-size: 0.86rem;
  padding: 5px 12px; border-radius: 14px; white-space: nowrap;
  box-shadow: 0 2px 6px rgba(var(--t-shadow-rgb), .35);
}
.balloon-tail {
  width: 0; height: 0; border-left: 6px solid transparent; border-right: 6px solid transparent;
  border-top: 7px solid var(--t-ink-2); margin-top: -1px;
}

/* шкала */
.track { position: relative; height: 16px; }
.zone { position: absolute; top: 0; bottom: 0; }
.z-under  { left: 0; background: var(--t-surface-sunken); border-radius: 8px 0 0 8px; }
.z-min-avg { background: var(--t-success-band); }
.z-avg-max { background: var(--t-warn-band-3); }
.z-over   { right: 0; background: var(--t-danger-tint); border-radius: 0 8px 8px 0; }

/* границы диапазонов */
.tick {
  position: absolute; top: -4px; bottom: -4px; width: 2px;
  background: var(--t-text-muted); transform: translateX(-50%); z-index: 2;
}

/* позиция ЗП */
.pin {
  position: absolute; top: -6px; bottom: -6px; width: 3px;
  background: var(--t-ink); border-radius: 2px; transform: translateX(-50%);
  box-shadow: 0 0 0 1.5px var(--t-surface); z-index: 4;
}

/* подписи под границами */
.labels { position: relative; height: 34px; }
.label {
  position: absolute; top: 6px; transform: translateX(-50%);
  display: flex; flex-direction: column; align-items: center; line-height: 1.25;
}
.label b { font-size: 0.68rem; color: var(--t-text-muted); letter-spacing: .03em; }
.label span { font-size: 0.72rem; color: var(--t-text-subtle); font-variant-numeric: tabular-nums; white-space: nowrap; }

.explain { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 10px; }
.et { border-collapse: collapse; font-size: 0.86rem; }
.et td { padding: 4px 12px 4px 0; border-bottom: 1px dashed var(--t-border); }
.et td:first-child { color: var(--t-text-subtle); white-space: nowrap; }
.et td:last-child { text-align: right; font-weight: 600; }
.et-total td { border-top: 1px solid var(--t-border-strong); font-weight: 700; }
.et-reco { text-align: right !important; font-weight: 500; }
@media (max-width: 700px) { .explain { grid-template-columns: 1fr; } }
</style>
