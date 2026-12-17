import type { LaunchBlock, LaunchPreviewRow } from '../api/endpoints'

/** Чистый черновик (заказчик 16.12: «нельзя включать сотрудников, которые находятся в
 *  стадии активного») — одна граница для «Показать», добавления, возобновления и повтора:
 *  строка предпросмотра идёт в таблицу черновика, когда система создаст ей сессию;
 *  прочие — в список «Не включены» и в запуск не входят. */
export function isLaunchable(r: LaunchPreviewRow): boolean {
  return !r.block && r.create
}

/** подпись причины «нет исполнителя» — общая для трёх состояний реестра (никто не
 *  назначен; назначенный без права или деактивирован; единственный — сам сотрудник):
 *  «нет назначенного ответственного» при непустом реестре — враньё (заказчик 17.12),
 *  суть каждой строки называет текст причины с сервера */
const NO_EXECUTOR_LABEL = 'нет исполнителя оценки по типу'

export const VERDICT_LABELS: Record<string, string> = {
  'свежая оценка': 'свежая оценка',
  'уже открытое задание': 'уже открытое задание',
  'нет активной схемы': 'нет активной схемы скоупа',
  'оценщик не назначен': NO_EXECUTOR_LABEL,
}

const BLOCK_LABELS: Record<LaunchBlock['code'], string> = {
  open_session: 'открытая сессия ассесмента',
  min_period: 'не истёк минимальный период',
  no_executors: NO_EXECUTOR_LABEL,
}

/** причина «не включён» — короткая, для счётчика по причинам */
export function skipLabel(r: LaunchPreviewRow): string {
  if (r.block) return BLOCK_LABELS[r.block.code]
  const verdict = r.parts.map((p) => p.verdict).find((v) => v !== 'create')
  return verdict ? (VERDICT_LABELS[verdict] ?? verdict) : 'не запустится'
}

/** причина строкой — для списка «кто и почему»: суть с датой и номером либо причины этапов */
export function skipReason(r: LaunchPreviewRow): string {
  if (r.block) return r.block.text
  return [...new Set(r.parts.map((p) => p.verdict)
    .filter((v) => v !== 'create').map((v) => VERDICT_LABELS[v] ?? v))].join('; ')
}

/** счётчик по причинам — от частой к редкой */
export function skipGroups(rows: LaunchPreviewRow[]): { label: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const r of rows) counts.set(skipLabel(r), (counts.get(skipLabel(r)) ?? 0) + 1)
  return [...counts].map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
}
