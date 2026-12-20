/** Домен калибровок (change calibration-session-management): типы черновика,
 *  сессии и её пункта, подписи статусов и этапов мастера, дефолты параметров.
 *  Контракт — app/calibration (router.py, drafts.py); ответы списка и черновика
 *  на бэке не типизированы (словари) — типы живут здесь, endpoints кастует. */

/** Бакет черновика = будущая сессия: состав хранит сервер (drafts.params). */
export type CalibBucket = {
  key: string
  title: string
  zone: string
  employee_ids: number[]
  participant_ids: number[]
  host_user_id: number | null
  /** ISO datetime-local («YYYY-MM-DDTHH:mm») или null до назначения */
  scheduled_at: string | null
  assessed_type_ids: number[]
}

/** Явно исключённый администратором сотрудник (вне бакетов). */
export type CalibExcluded = { employee_id: number; reason: string }

/** Находка шага «Проверка»: блокирующая или предупреждение (drafts.check_draft). */
export type CalibProblem = {
  code: string
  text: string
  count: number
  employee_ids?: number[]
  bucket_keys?: string[]
}

export type CalibCheck = { blockers: CalibProblem[]; warnings: CalibProblem[] }

export type CalibDraftSessionRef = { id: number; title: string; status: string }

/** Черновик калибровки (GET/PATCH /calibration/drafts/{id}); check приходит всегда. */
export type CalibDraft = {
  id: number
  cycle_id: number
  title: string
  author_user_id: number
  /** подтверждённый этап мастера (К.1): открывается на нём, назад — явным действием */
  confirmed_step: string
  launched_at: string | null
  buckets: CalibBucket[]
  excluded: CalibExcluded[]
  sessions: CalibDraftSessionRef[]
  check?: CalibCheck
}

/** Этапы мастера «Состав → Параметры → Проверка → Запуск» — те же ключи, что на сервере
 *  (drafts.STEPS, валидация confirmed_step). */
export const CALIB_STEPS = ['composition', 'params', 'check', 'launch'] as const
export type CalibStep = (typeof CALIB_STEPS)[number]

export const STEP_LABELS: Record<CalibStep, string> = {
  composition: 'Состав',
  params: 'Параметры',
  check: 'Проверка',
  launch: 'Запуск',
}

export function isCalibStep(v: string | undefined | null): v is CalibStep {
  return !!v && (CALIB_STEPS as readonly string[]).includes(v)
}

export function stepIndex(step: string): number {
  return CALIB_STEPS.indexOf(step as CalibStep)
}

/** Подтверждённый этап → этап, на котором открывать мастер (К.1). */
export function confirmedStep(step: string | null | undefined): CalibStep {
  return isCalibStep(step) ? step : 'composition'
}

/** Статусы одной таблицы «Калибровки»: черновики — отдельным значением (К.2). */
export const CALIB_STATUS_LABELS: Record<string, string> = {
  draft: 'Черновик',
  scheduled: 'Запланирована',
  in_progress: 'Идёт',
  finalizing: 'Итоги',
  closed: 'Завершена',
  cancelled: 'Отменена',
}

export const CALIB_STATUS_SEVERITY: Record<string, string> = {
  draft: 'secondary',
  scheduled: 'info',
  in_progress: 'contrast',
  finalizing: 'warn',
  closed: 'success',
  cancelled: 'danger',
}

/** Подпись статуса пункта сессии (машина calibration_item). */
export const CALIB_ITEM_STATUS_LABELS: Record<string, string> = {
  pending: 'голосуют',
  revealed: 'вскрыт',
  final: 'предложен финал',
  fixed: 'финал зафиксирован',
}

/** Строка таблицы «Калибровки» (GET /calibration/sessions — черновики и сессии вместе). */
export type CalibListRow = {
  id: number
  kind: 'draft' | 'session'
  status: string
  title: string
  cycle_id: number
  group: string
  host_user_id: number | null
  host: string
  scheduled_at: string | null
  buckets: number
  employees: number
  participants: number
  items_total: number
  items_fixed: number
  confirmed_step: string | null
  launched: boolean
}

export type CalibPage<T> = { items: T[]; total: number }

/** Пункт сессии в карточке (GET /calibration/sessions/{id}). */
export type CalibItemRow = {
  item_id: number
  employee_id: number
  employee: string
  grade: string
  order_no: number
  status: string
  my_vote: string | null
  votes_count: number
  final_letter: string | null
  borderline_flag: string | null
  comment: string | null
  fixed_letter: string | null
  fixed_flag: string | null
  fixed_comment: string | null
  fixed_by_user_id: number | null
  fixed_by: string
  fixed_at: string | null
  viewed: boolean
}

/** Участник сессии — строка таблицы calibration_participants (состав со ссылками, К.5). */
export type CalibParticipant = { user_id: number; name: string; source: string }

/** Карточка сессии — единый интерфейс для всех ролей (participant_ids больше нет). */
export type CalibSessionDetail = {
  id: number
  cycle_id: number
  group: string
  title: string
  status: string
  host_user_id: number
  host: string
  scheduled_at: string | null
  assessed_type_ids: number[]
  finalizing_since_at: string | null
  draft_id: number | null
  participants: CalibParticipant[]
  items: CalibItemRow[]
  closed_at: string | null
  close_summary: string | null
}

/** Результаты (GET …/results): голоса с именами и историей, фиксации — ведущему
 *  и праву просмотра любых калибровок. */
export type CalibVoteRow = {
  voter_user_id: number
  voter: string
  letter: string
  comment: string
  vote_log: { phase: string; from?: string; letter?: string; comment?: string; at: string }[]
}

export type CalibResultRow = {
  item_id: number
  employee_id: number
  employee: string
  grade: string
  status: string
  votes: CalibVoteRow[]
  proposal: { letter: string | null; flag: string | null; comment: string | null }
  fix: { letter: string | null; flag: string | null; comment: string | null
         at: string | null; by_user_id: number | null; by: string }
  history: { transition: string; at: string; actor: string; reason: string | null }[]
}

export type CalibResults = { session_id: number; items: CalibResultRow[] }

/** Дефолт даты сессии (К.4: «есть дефолтные значения — выставь их»): завтра в 10:00
 *  по локальному времени, в формате datetime-local. */
export function defaultScheduledAt(): string {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:00`
}

/** Пользователь с учётной записью — для ведущих и участников (Ф2: в состав
 *  предлагаются только способные; строки без id не предлагаются). */
export type CalibUser = { id: number; email: string; full_name: string }

/** Вариант типа анкет для MultiSelect: id + подпись. «нужно от API» —
 *  /competencies/types/all отдаёт {code,title,order_no,is_active} без id,
 *  а assessed_type_ids бакета — числовые id (отчёт R2-C-front). */
export type CalibTypeOption = { id: number; title: string }

/** Дата/время сессии для людей («21.12.2026 10:00») или — если не назначена. */
export function scheduledAtLabel(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric',
                                     hour: '2-digit', minute: '2-digit' })
}
