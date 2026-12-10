/** Локальная дата в ISO (YYYY-MM-DD): toISOString() переводит мгновение в UTC,
 *  и полночь выбранного дня в поясах восточнее UTC уезжает на предыдущий день. */
export function localIsoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
