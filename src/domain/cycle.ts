/** Домен цикла перф-ревью: единый источник названий стадий и правил для фронта
 *  (устраняет дублирование в StaffList / PeerEditDialog / Dashboard / EmployeeCard). */

export const CYCLE_STAGE_NAMES: Record<string, string> = {
  'self-review': 'сбор ачивок',
  'peer-review': 'оценки пиров',
  'leader-assessment': 'предоценки',
  calibration: 'калибровки',
  decision: 'решения',
  closed: 'закрыт',
  preparation: 'подготовка',
  cancelled: 'отменён',
  imported: 'импорт',
}

/** Стадии, в которых разрешена ручная рассылка заданий на оценку (досылка после
 *  перехода «Начать оценки пиров»): на сборе ачивок рассылает сам переход, ручная
 *  отправка до него — конфликт (order:80; сервер отвечает тем же текстом). */
export const SEND_ASSIGNMENT_STAGES = ['peer-review', 'leader-assessment']

/** Стадии, на которых цикл считается активным. */
export const INACTIVE_STAGES = ['closed', 'imported', 'cancelled']

export function stageLabel(stage: string | null | undefined): string {
  return CYCLE_STAGE_NAMES[stage || ''] || stage || '—'
}

export function isActiveCycle(stage: string | null | undefined): boolean {
  return !!stage && !INACTIVE_STAGES.includes(stage)
}

export function isSendWindow(stage: string | null | undefined): boolean {
  return !!stage && SEND_ASSIGNMENT_STAGES.includes(stage)
}

/** Почему ручная рассылка закрыта — словами: на сборе ачивок рассылает сам переход
 *  (order:33 — «закрыто» без «что делать» не читалось). */
export function sendWindowClosedReason(stage: string | null | undefined): string {
  return stage === 'self-review'
    ? 'Задания рассылает сам переход «Начать оценки пиров».\n\nОн приходит после приёма всех анкет цикла'
    : `Рассылка заданий закрыта на стадии «${stageLabel(stage)}»`
}
