/** подсказка метки повторного подтверждения (приказ 22.12, order:15–20): кто, когда
 *  и по какой причине снято подтверждение — прошедшим временем, а не «исключён» без
 *  контекста; у старых записей актёра и причины нет — дата и имя остаются. Каждая
 *  строка «метка: значение», блоки — через пустую строку (заказчик 23.12: «это должно
 *  быть по идее с новой строки… желательно даже через одну строку»); переносы
 *  показывает .p-tooltip (white-space: pre-line, App.vue).
 *  Одна на блок сессии и строку задания реестра — обе метки называют одни факты
 *  (change tooltip-lines, К18). */
export interface ReconfirmationFact {
  employee_name: string | null
  at: string
  by_name?: string | null
  reason_text?: string
}

export function reconfirmationTip(rec: ReconfirmationFact): string {
  const when = new Date(rec.at).toLocaleString('ru')
  const lines = [
    'Требует повторного подтверждения',
    '',
    `Кто: ${rec.employee_name} — подтверждение этой стороны снято`,
    `Когда и кем: ${when}${rec.by_name ? ` · ${rec.by_name}` : ''}`,
  ]
  if (rec.reason_text) lines.push(`Причина: ${rec.reason_text}`)
  lines.push('', 'Оценки сохранены — сторону нужно подтвердить заново')
  return lines.join('\n')
}
