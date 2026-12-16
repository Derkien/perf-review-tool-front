import type { CorrectionKind } from '../api/endpoints'

/** Подписи типовых причин правки оценки — общие для окна разбора и отметок сессии */
export const CORRECTION_LABELS: Record<CorrectionKind, string> = {
  error: 'ошибка в оценке', skipped: 'забыл проставить',
  decision: 'смена решения', other: 'другое',
}

/**
 * Пометка исправленной оценки: «исправлено[ <кем>] · <причина>[: пояснение][ · было «<уровень>»]».
 * Прежний уровень показывается, когда он известен.
 */
export function correctionNote(
  n: { kind: CorrectionKind; reason: string | null; from?: string | null },
  who = '',
): string {
  const label = CORRECTION_LABELS[n.kind] ?? CORRECTION_LABELS.other
  const text = n.reason ? `${label}: ${n.reason}` : label
  const was = n.from ? ` · было «${n.from}»` : ''
  return `исправлено${who} · ${text}${was}`
}
