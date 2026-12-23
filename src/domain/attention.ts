/**
 * Состояние рабочего списка (UI-RULES Т12, docs/standards/02-TABLES «Рабочие списки — сначала
 * внимание»): по умолчанию показаны только строки, требующие действия читателя; закрытые —
 * за плашкой с числом. Дефолт определяет запрос клиента: параметр `state` уходит в API
 * списка, без него API отдаёт все состояния, как прежде.
 */
export type AttentionState = 'open' | 'closed' | 'all'

export const ATTENTION_LABELS: Record<AttentionState, string> = {
  open: 'Открытые', closed: 'Закрытые', all: 'Все',
}

/** числа строк по состояниям — сервер под прочими фильтрами, без учёта самого state (Т9) */
export type StateCounts = { open: number; closed: number }
