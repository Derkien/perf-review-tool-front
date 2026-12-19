/** Форма слова по числу: 1, 21, 101 — one; 2–4, 22–24 — few; иначе many (11–14 — many). */
export function plural(n: number, one: string, few: string, many: string): string {
  const ten = n % 10, hundred = n % 100
  if (ten === 1 && hundred !== 11) return one
  return ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14) ? few : many
}
/** 1 сессия / 2 сессии / 5 сессий / 21 сессия */
export function sessionsWord(n: number): string {
  return plural(n, 'сессия', 'сессии', 'сессий')
}
/** 1 сотрудник / 2 сотрудника / 5 сотрудников */
export function employeesWord(n: number): string {
  return plural(n, 'сотрудник', 'сотрудника', 'сотрудников')
}
/** 1 сторона / 2 стороны / 5 сторон (стороны сессии ассесмента) */
export function sidesWord(n: number): string {
  return plural(n, 'сторона', 'стороны', 'сторон')
}
/** 1 день / 2 дня / 5 дней / 21 день */
export function daysWord(n: number): string {
  return plural(n, 'день', 'дня', 'дней')
}
/** 1 раз / 2 раза / 5 раз */
export function timesWord(n: number): string {
  return plural(n, 'раз', 'раза', 'раз')
}
