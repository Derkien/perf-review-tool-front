<template>
  <!-- contain: inline-size: холст ECharts получает инлайн px-ширину и без этого
       вкладывает её в min-content предков — трек 1fr/flex растёт при расширении окна
       и не сжимается назад (ResizeObserver молчит), блоки пакета «залипают» -->
  <div ref="el" :style="{ width: width, height: height, contain: 'inline-size' }" />
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as echarts from 'echarts'
import { isDark } from '../composables/useTheme'
import { chartColors } from '../theme'

const props = withDefaults(defineProps<{
  axis: string[]
  self?: (number | null)[] | number[]
  manager?: (number | null)[] | number[]
  /** полигон нормы по осям; скаляр — плоская окружность (все оси одной нормой) */
  norm?: number | (number | null)[] | null
  session1?: (number | null)[] | null
  session2?: (number | null)[] | null
  /** системные («по норме грейда») значения сравниваемых сессий — пустые точки */
  session1Default?: boolean[] | null
  session2Default?: boolean[] | null
  /** легенда серий сравнения — датами сессий (спека), а не «Сессия N» */
  session1Label?: string
  session2Label?: string
  /** самооценка сравниваемых сессий — обе стороны каждой пары (change
   *  competency-wave-followups): до четырёх контуров, сторона — в подписи легенды;
   *  легенда echarts — включатель: клик по подписи скрывает контур до обратного клика */
  session1Self?: (number | null)[] | null
  session2Self?: (number | null)[] | null
  session1SelfDefault?: boolean[] | null
  session2SelfDefault?: boolean[] | null
  current?: number[]  // legacy
  prev?: (number | null)[] | null
  width?: string
  height?: string
}>(), { width: '100%', height: '340px' })

const emit = defineEmits<{ (e: 'axis-click', label: string): void }>()

const RADIUS = 55  // % от min(w,h)/2 при широком холсте: запас под подписи у краёв
const RADIUS_NARROW = 48  // узкий холст — звезду поджимаем, подписям нужно больше поля
// шрифт подписей 11px: при 12px строка в 15 симв (~108px) не влезает в поле
// между вершиной оси и краем холста даже на широком экране
const LABEL_FONT = 11
// узкий экран — порог каркаса (как в useTooltipTouch): подсказка подгоняется в окно только здесь,
// широкий экран — как прежде (К19)
const NARROW = '(max-width: 800px)'
const isNarrow = () => window.matchMedia(NARROW).matches

const el = ref<HTMLElement>()
let chart: echarts.ECharts | null = null
let ro: ResizeObserver | null = null
let narrow = false  // для какой ширины считалась подсказка в последнем render
const palette = chartColors(isDark)

/** радиус в % от min(w,h)/2 — один источник для опции радара и геометрии клика */
function radiusPct(): number {
  const min = el.value ? Math.min(el.value.clientWidth, el.value.clientHeight) : 0
  return min && min < 500 ? RADIUS_NARROW : RADIUS
}

/** подпись оси в 1–3 строки ≤15 симв (перенос по словам, «/» клеится к слову,
 *  длинное слово не рвём, хвост за 3 строки — «…») — иначе боковые подписи
 *  вылезают за края холста */
function wrapLabel(name: string): string {
  const MAX = 15
  if (name.length <= MAX) return name
  const words: string[] = []
  let pendingSlash = false
  for (const w of name.split(/\s+/)) {
    if (w === '/') { pendingSlash = true; continue }  // «/» — префикс следующего слова
    words.push(pendingSlash ? `/ ${w}` : w)
    pendingSlash = false
  }
  if (pendingSlash && words.length) words[words.length - 1] += ' /'  // хвостовой слэш
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const cand = cur ? `${cur} ${w}` : w
    if (!cur || cand.length <= MAX) cur = cand
    else { lines.push(cur); cur = w }
  }
  if (cur) lines.push(cur)
  if (lines.length > 3) {
    const rest = lines.slice(2).join(' ')
    lines.length = 2
    lines.push(rest.length > MAX ? rest.slice(0, MAX - 1) + '…' : rest)
  }
  return lines.join('\n')
}

function render() {
  if (!el.value) return
  if (!chart) {
    if (!el.value.clientWidth) return  // контейнер ещё скрыт вкладкой — придёт ResizeObserver
    chart = echarts.init(el.value)
    // клик по подписи оси: подписи радара silent и не «серия» — chart.on('click') их не
    // отдаёт и target пуст; выбираем ось геометрически — угол клика от центра → ближайшая
    chart.getZr().on('click', (e: { target?: unknown; offsetX?: number; offsetY?: number }) => {
      if (e.target != null || e.offsetX == null || e.offsetY == null || !el.value) return
      const w = el.value.clientWidth, h = el.value.clientHeight
      if (!w || !h) return
      const dx = e.offsetX - w / 2, dy = e.offsetY - h / 2
      const rMax = radiusPct() / 100 * Math.min(w, h) / 2
      if (Math.hypot(dx, dy) < rMax * 0.9) return  // клик по зоне данных — не выбор категории
      // направление оси i — формула echarts (Radar.js resize(): startAngle 90°,
      // clockwise:false → ПРОТИВ часовой, math-конвенция y вверх): экранная ось i
      // (n осей) = (-sin(i·2π/n), -cos(i·2π/n)); ищем максимальную косинусную близость
      const n = props.axis.length
      const step = Math.PI * 2 / n
      let best = 0, bestDot = -2
      for (let i = 0; i < n; i++) {
        const dot = dx * -Math.sin(i * step) + dy * -Math.cos(i * step)
        if (dot > bestDot) { bestDot = dot; best = i }
      }
      emit('axis-click', props.axis[best])
    })
  }
  // цвета рядов и осей — по действующей теме: ECharts рисует сам, CSS-переменных не читает
  const c = palette()
  const series: any[] = []
  const push = (name: string, data: any, color: string, dashed = false, area = false,
                hollow = false) =>
    series.push({
      name, type: 'radar', data: [{ value: data, name }],
      lineStyle: dashed ? { type: 'dashed', color } : { color },
      itemStyle: hollow ? { color: 'transparent', borderColor: color } : { color },
      areaStyle: area ? { color, opacity: 0.15 } : undefined,
    })
  if (props.manager?.length) push('Руководитель', props.manager, c.primary, false, true)
  if (props.self?.length) push('Самооценка', props.self, c.warn)
  // сравниваемая сессия: системные пункты — отдельной полой линией (подпись «по норме
  // грейда»); легенда называет сессию и сторону; оценка руководителя — пунктир той же
  // сессии, самооценка — сплошная (цвет — цвет сессии)
  const SIDE = { manager: 'руководитель', self: 'самооценка' } as const
  const pushSession = (idx: number, data: (number | null)[] | null | undefined,
                       defaults: boolean[] | null | undefined, color: string,
                       label: string | undefined, side: 'manager' | 'self') => {
    if (!data?.length) return
    const name = `${label || `Сессия ${idx}`} · ${SIDE[side]}`
    push(name, data.map((v, i) => (defaults?.[i] ? null : v)), color, side === 'manager')
    if (defaults?.some(Boolean)) {
      push(`${name} (по норме грейда)`, data.map((v, i) => (defaults[i] ? v : null)),
           color, side === 'manager', false, true)
    }
  }
  pushSession(1, props.session1, props.session1Default, c.violet, props.session1Label, 'manager')
  pushSession(1, props.session1Self, props.session1SelfDefault, c.violet, props.session1Label, 'self')
  pushSession(2, props.session2, props.session2Default, c.teal, props.session2Label, 'manager')
  pushSession(2, props.session2Self, props.session2SelfDefault, c.teal, props.session2Label, 'self')
  if (props.current?.length) push('Текущий', props.current, c.primary, false, true)
  if (props.prev?.length) push('Прошлый', props.prev, c.faint, true)
  if (props.norm != null && props.axis.length) {
    // норма грейда — полигон по осям (категориям); скаляр разворачивается в окружность
    const normData = Array.isArray(props.norm)
      ? props.norm
      : props.axis.map(() => props.norm as number)
    push('Норма грейда', normData, c.faint)
  }
  narrow = isNarrow()
  chart.setOption({
    // узкий экран (К19): подсказка в границах холста — без confine ECharts ставит её на 20 px от пальца,
    // не влезла вправо — уезжает влево за край экрана; длинная строка переносится, ширина — не шире холста
    tooltip: {
      trigger: 'item', confine: narrow,
      extraCssText: narrow ? 'white-space:normal;max-width:100%' : undefined,
    },
    legend: { bottom: 0, textStyle: { color: c.label } },
    radar: {
      indicator: props.axis.map((a) => ({ name: wrapLabel(a), max: 10 })),
      axisName: { fontSize: LABEL_FONT, color: c.label },
      radius: `${radiusPct()}%`,
      axisLine: { lineStyle: { color: c.axisLine } },
      splitLine: { lineStyle: { color: c.axisLine } },
      splitArea: { areaStyle: { color: [...c.area] } },
    },
    series,
  } as never, true)
}

/** касание гасит подсказку (К19: «тап мимо убирает»): ECharts слушает только свой холст, тапом по
 *  странице подсказка не закрывалась; тап по точке тот же жест тут же показывает снова */
function hideTipOnTouch(e: PointerEvent) {
  if (e.pointerType === 'touch') chart?.dispatchAction({ type: 'hideTip' })
}

onMounted(() => {
  render()
  document.addEventListener('pointerdown', hideTipOnTouch, true)
  // перерисовка при появлении контейнера (вкладка стала активной) и при ресайзе
  ro = new ResizeObserver(() => {
    if (el.value?.clientWidth) {
      if (!chart || isNarrow() !== narrow) render()  // пересекли порог каркаса — подсказка меняет режим
      else chart.resize()
    }
  })
  if (el.value) ro.observe(el.value)
})
watch(() => [props.axis, props.self, props.manager, props.norm, props.session1, props.session2,
  props.session1Default, props.session2Default, props.session1Label, props.session2Label,
  props.session1Self, props.session2Self, props.session1SelfDefault, props.session2SelfDefault], render)
watch(isDark, render)  // смена темы — перерисовать ряды и оси
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', hideTipOnTouch, true)
  ro?.disconnect()
  chart?.dispose()
})
</script>
