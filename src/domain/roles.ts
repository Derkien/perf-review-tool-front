/** Название системной роли учётки — полным словом: фильтры выбора и таблицы,
 *  где роль объясняет, кто оценивает тип или назначен ответственным. */
const LABELS: Record<string, string> = {
  admin: 'администратор', cto: 'технический директор',
  'line-manager': 'линейный руководитель',
  'functional-manager': 'функциональный руководитель',
  employee: 'сотрудник',
}

export function roleLabel(code: string): string {
  return LABELS[code] || code
}
