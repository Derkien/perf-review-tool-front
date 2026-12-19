/** Словарь целей запуска — как его отдаёт API (GET /competencies/session-goals):
 *  интерфейсы берут названия отсюда (change competency-wave-followups), моки
 *  компетенций в спеках возвращают этот список. */
import type { SessionGoal } from '../src/api/endpoints'

export const SESSION_GOALS: SessionGoal[] = [
  { code: 'regular', label: 'плановый', deadline_days: 90 },
  { code: 'baseline', label: 'задать базу', deadline_days: 30 },
  { code: 'probation', label: 'испытательный срок', deadline_days: 30 },
  { code: 'promotion', label: 'на повышение', deadline_days: 90 },
  { code: 'review', label: 'перф-ревью', deadline_days: 90 },
]
