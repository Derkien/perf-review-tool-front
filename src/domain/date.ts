/** Локальная дата в ISO (YYYY-MM-DD): toISOString() переводит мгновение в UTC,
 *  и полночь выбранного дня в поясах восточнее UTC уезжает на предыдущий день. */
export function localIsoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** ISO (YYYY-MM-DD) → локальная полночь: new Date(iso) даёт UTC-полночь,
 *  в поясах западнее UTC это предыдущий день (обратная к localIsoDate). */
export function localDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y || 1970, (m || 1) - 1, d || 1)
}
