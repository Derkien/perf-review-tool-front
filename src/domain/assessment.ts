/** Подписи состояний сессии ассесмента и её заданий — общие для реестра сессий,
 *  состава запуска, модалки заданий и карточки (change assessment-launch-linkage):
 *  одна сущность — одни слова во всех списках. */
export const SESSION_STATUS_LABELS: Record<string, string> = {
  open: 'в работе', pending_approval: 'на утверждении', approved: 'утверждена',
  completed: 'завершена', expired: 'истекла', cancelled: 'отменена', annulled: 'аннулирована',
}

export function sessionStatusLabel(status: string): string {
  return SESSION_STATUS_LABELS[status] || status
}

export function sessionStatusSeverity(status: string): 'info' | 'warn' | 'success' | 'secondary' {
  if (status === 'open') return 'info'
  if (status === 'pending_approval') return 'warn'
  return ['approved', 'completed'].includes(status) ? 'success' : 'secondary'
}

const TASK_STATUS_LABELS: Record<string, string> = {
  pending: 'открыто', notified: 'открыто · уведомлён', done: 'выполнено', cancelled: 'отменено',
}

export function taskStatusLabel(status: string): string {
  return TASK_STATUS_LABELS[status] || status
}

export function taskStatusSeverity(status: string): 'info' | 'success' | 'secondary' {
  if (status === 'done') return 'success'
  return ['pending', 'notified'].includes(status) ? 'info' : 'secondary'
}

/** этап задания сессии: самооценка, оценка по типу, утверждение */
export function taskStageLabel(task: { role: string; type_code: string | null }): string {
  if (task.role === 'self') return 'Самооценка'
  if (task.role === 'approval') return 'Утверждение'
  return `Оценка · ${task.type_code}`
}

// --- запуск (переоценка компетенций / оценка коллег): подписи общие для списка,
//     карточки и мастера (change assessment-launch-linkage) ---

export const LAUNCH_KIND_LABELS: Record<string, string> = {
  'competency-reassessment': 'Переоценка компетенций', 'peer-review': 'Оценка коллег',
}
export const LAUNCH_STATUS_LABELS: Record<string, string> = {
  draft: 'черновик', active: 'в работе', completed: 'завершён', cancelled: 'отменён',
}
export const LAUNCH_STATUS_SEVERITY: Record<string, 'info' | 'success' | 'secondary'> = {
  draft: 'secondary', active: 'info', completed: 'success', cancelled: 'secondary',
}
export const LAUNCH_SOURCE_LABELS: Record<string, string> = {
  single: 'из карточки сотрудника', manual: 'вручную',
  schema_activation: 'активация схемы', cycle_start: 'автоматически, старт цикла',
}
