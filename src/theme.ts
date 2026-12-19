import type { ComputedRef } from 'vue'

/** Палитра диаграмм для скриптов: ECharts строит SVG сам и не читает CSS-переменные,
 *  поэтому цвета задаются значениями — по действующей теме. Те же значения, что у
 *  акцентных токенов theme.css; единственное место с цветами-литералами в скриптах
 *  (гон — tests/theme-tokens.spec.ts). */
export const CHART_COLORS = {
  light: {
    primary: '#2563eb', warn: '#f59e0b', violet: '#9333ea', teal: '#0d9488', faint: '#94a3b8',
    axisLine: '#e2e8f0', label: '#475569',
    area: ['rgba(15,23,42,.02)', 'rgba(15,23,42,.045)'],
  },
  dark: {
    primary: '#60a5fa', warn: '#fbbf24', violet: '#c084fc', teal: '#2dd4bf', faint: '#64748b',
    axisLine: '#3f3f46', label: '#94a3b8',
    area: ['rgba(255,255,255,.02)', 'rgba(255,255,255,.045)'],
  },
} as const

/** палитра диаграммы по действующей теме — реактивная: пересчёт при смене темы */
export function chartColors(isDark: ComputedRef<boolean>) {
  return () => CHART_COLORS[isDark.value ? 'dark' : 'light']
}