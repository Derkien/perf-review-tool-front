/** Цвет буквы итога (A–E) — токены темы: значения обеих тем в src/theme.css (--t-grade-*). */
export const GRADE_COLOR: Record<string, string> = {
  A: 'var(--t-grade-a)', B: 'var(--t-grade-b)', C: 'var(--t-grade-c)',
  D: 'var(--t-grade-d)', E: 'var(--t-grade-e)',
}

export function letterColor(letter?: string | null): string {
  return GRADE_COLOR[(letter ?? ' ')[0]] ?? 'var(--t-text-3)'
}
