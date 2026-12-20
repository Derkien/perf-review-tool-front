import type { CycleLaunchRow } from '../api/endpoints'

/** Запуск цикла (change cycle-launch): подписи и правила, общие для списка,
 *  карточки и мастера — одна сущность, одни слова во всех списках. */

/** Статус производный (design §2): черновик — не запущен, запущен — цикл жив,
 *  завершён — цикл закрыт или отменён. */
export const CYCLE_LAUNCH_STATUS_LABELS: Record<string, string> = {
  draft: 'Черновик', active: 'Запущен', completed: 'Завершён',
}
export const CYCLE_LAUNCH_STATUS_SEVERITY: Record<string, 'secondary' | 'info' | 'success'> = {
  draft: 'secondary', active: 'info', completed: 'success',
}

/** Название черновика: сервер без имени в настройках отдаёт «Черновик №N» —
 *  номер сущности на фронте единый, через «#» (как в списках). */
export function launchTitle(row: Pick<CycleLaunchRow, 'id' | 'name'>): string {
  return /^Черновик №/.test(row.name) ? `Черновик #${row.id}` : row.name
}

/** Стадии с дедлайном в настройках черновика — живая цепочка цикла (без
 *  закрытого/отменённого и импорта: им дедлайн не назначают). */
export const DEADLINE_STAGES: { key: string; label: string }[] = [
  { key: 'preparation', label: 'Подготовка' },
  { key: 'self-review', label: 'Сбор ачивок' },
  { key: 'peer-review', label: 'Оценки пиров' },
  { key: 'leader-assessment', label: 'Предоценки' },
  { key: 'calibration', label: 'Калибровки' },
  { key: 'decision', label: 'Решения' },
]

/** дата ISO-строкой или «—» — колонки списка и мета карточки */
export function launchWhen(iso: string | null): string {
  return iso
    ? new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '—'
}
