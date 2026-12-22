/** Домен калибровок (change calibration-session-management): типы — алиасы на
 *  сгенерированные схемы OpenAPI (src/api/types.ts, 45 схем Calibration*) +
 *  подписи статусов/этапов и дефолты параметров. Контракт — app/calibration. */
import type { components } from '../api/types'

type S = components['schemas']

/** Бакет черновика = будущая сессия; participants несёт источник (proposed/added). */
export type CalibBucket = S['CalibrationDraftBucketOut']
export type CalibBucketParticipant = S['CalibrationBucketParticipantOut']
export type CalibExcluded = S['CalibrationExcludedOut']
/** Находка шага «Проверка»; employee_ids/bucket_keys — при наличии (индексная
 *  часть схемы — unknown: сервер кладёт их только когда есть). */
export type CalibProblem = S['CalibrationProblemOut']
export type CalibCheck = S['CalibrationCheckOut']
/** Черновик с check (GET /drafts/{id}). */
export type CalibDraft = S['CalibrationDraftOut']
/** Черновик после создания/PATCH/пересборки — без check (считается на GET). */
export type CalibDraftSaved = S['CalibrationDraftSavedOut']
export type CalibDraftPatch = S['CalibrationDraftPatchIn']
export type CalibListRow = S['CalibrationListRowOut']
export type CalibSessionPage = S['CalibrationSessionPageOut']
export type CalibItemRow = S['CalibrationItemOut']
export type CalibParticipant = S['CalibrationParticipantOut']
export type CalibSessionDetail = S['CalibrationSessionDetailOut']
export type CalibProgress = S['CalibrationProgressOut']
export type CalibResults = S['CalibrationResultsOut']
export type CalibResultRow = S['CalibrationResultItemOut']
export type CalibVoteRow = S['CalibrationResultVoteOut']
export type CalibRevealOut = S['CalibrationRevealOut']
export type CalibAnalytics = S['CalibrationAnalyticsOut']
export type CalibVoterStat = S['CalibrationVoterStatOut']
export type CalibCloseOut = S['CalibrationCloseOut']
export type CalibOk = S['CalibrationOkOut']
export type CalibStatusOut = S['CalibrationStatusOut']
export type CalibFixOut = S['CalibrationFixOut']
export type CalibTransferOut = S['CalibrationTransferHostOut']
export type CalibLaunch = S['CalibrationDraftLaunchOut']
export type CalibPack = S['CalibrationPackOut']
export type CalibRevoteOut = S['CalibrationRevoteOut']

/** Страница списка «Калибровки»: черновики и сессии + facets статусов (Т9). */
export type CalibPage = CalibSessionPage

/** Этапы мастера «Состав → Параметры → Проверка → Запуск» — те же ключи, что
 *  на сервере (drafts.STEPS, валидация confirmed_step). */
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
export const CALIB_STATUSES = ['draft', 'scheduled', 'in_progress', 'finalizing',
  'closed', 'cancelled'] as const

export const CALIB_STATUS_LABELS: Record<string, string> = {
  draft: 'Черновик',
  scheduled: 'Запланирована',
  in_progress: 'Идёт',
  finalizing: 'Итоги',
  closed: 'Завершена',
  cancelled: 'Отменена',
}

/** Severity плашек статусов — только хроматические варианты Tag: «contrast»
 *  красит фон цветом текста темы (белое в dark / чёрное в light) — гвард тем
 *  (color-scheme) ловит это как поверхность чужой темы. */
export const CALIB_STATUS_SEVERITY: Record<string, string> = {
  draft: 'secondary',
  scheduled: 'info',
  in_progress: 'warn',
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

/** Подпись источника участника (калибровка: предложен системой / добавлен админом). */
export const PARTICIPANT_SOURCE_LABELS: Record<string, string> = {
  proposed: 'предложен',
  added: 'добавлен',
}

/** Плашки даты списка калибровок (колонка «Дата и время» — быстрая плашка по
 *  смыслу): когда откроется запланированная сессия; ключи — значения фильтра API. */
export const CALIB_DATE_BUCKETS: { value: string; label: string }[] = [
  { value: 'week', label: 'Ближайшие 7 дней' },
  { value: 'month', label: 'До месяца' },
  { value: 'later', label: 'Дальше' },
]

/** Итоговая буква с пограничной меткой — для показа. Метка приходит уже с буквой
 *  («B-», «C+»: так её формирует система и так предлагает поле ввода), поэтому
 *  вторая буква не печатается — «B-», а не «BB-». Метка в свободной форме —
 *  рядом в скобках: «B (на границе)». */
export function letterWithFlag(letter: string | null | undefined,
                               flag: string | null | undefined): string {
  const text = (flag || '').trim()
  if (!letter) return text
  if (!text) return letter
  const sign = /^[A-Ea-e]?\s*([+-]+)$/.exec(text)
  return sign ? letter + sign[1] : `${letter} (${text})`
}

/** Сотрудники находки — в схеме это индексные ключи (unknown): один разбор. */
export function problemEmployees(p: CalibProblem): number[] {
  const raw = (p as Record<string, unknown>).employee_ids
  return Array.isArray(raw) ? raw.filter((x): x is number => typeof x === 'number') : []
}

/** Бакеты находки — тот же разбор. */
export function problemBuckets(p: CalibProblem): string[] {
  const raw = (p as Record<string, unknown>).bucket_keys
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []
}

/** Пользователь из каталога участников мастера (participants-catalog): id и имя.
 *  Email каталог не отдаёт — поиск и подписи только по имени. */
export type CalibUser = { id: number; full_name: string }

/** Ссылка на карточку сотрудника для участника с известным employee_id (К.5). */
export function staffHref(router: { resolve: (to: string) => { href: string } },
                          employeeId: number): string {
  return router.resolve(`/staff/${employeeId}`).href
}

/** Вариант типа анкет для MultiSelect: id + подпись (записи реестра несут id,
 *  но операции /competencies/types* в схеме не типизированы — разбор на границе). */
export type CalibTypeOption = { id: number; title: string }

/** Локальные дата-время → ISO со сдвигом пояса. Сессию открывает джоба сервера,
 *  сравнивая время с UTC: наивное «T10:00» она поняла бы как 10:00 UTC — сессия
 *  открылась бы на три часа позже выбранного. */
export function localIso(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const off = -d.getTimezoneOffset()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:00` +
    `${off >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`
}

/** Дефолт даты сессии (К.4: «есть дефолтные значения — выставь их»): завтра в 10:00
 *  по локальному времени, ISO со сдвигом пояса. */
export function defaultScheduledAt(): string {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  d.setHours(10, 0, 0, 0)
  return localIso(d)
}

/** Дата/время сессии для людей («21.12.2026 10:00») или — если не назначена. */
export function scheduledAtLabel(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric',
                                     hour: '2-digit', minute: '2-digit' })
}

// --- пакет сотрудника: схема endpoints возвращает словари — один разбор на виде ---

/** Строка детализации компетенции (competency_radar.categories[].items). */
export type CalibRadarItem = { name: string; self: number | null;
                                manager: number | null; norm: number }

/** Вид пакета для рендера (CalibrationPackOut с развёрнутыми словарями). */
export type CalibPackView = {
  employee: S['CalibrationPackEmployeeOut']
  achievements: { text: string }[]
  peerStats: { answers: number; peers: number; avg: string; avgNum: string } | null
  managerReviews: { role: string; letter: string; submitted: boolean }[]
  radar: { axis: string[]; self: (number | null)[]; manager: (number | null)[];
           norm: (number | null)[];
           categories?: { name: string; items: CalibRadarItem[] }[] }
  assessedTypeCodes: string[]
  efficiency: { month: string; value: number }[]
  traffic: { month: string; value: number; label: string | null }[]
  recommendation: { letter: string; borderline: string;
                    components: { name: string; value: number | null }[] }
  aiPredictions: S['CalibrationPackAiPredictionOut'][]
  /** сессия ассесмента сотрудника — цель перехода из калибровки; null — ссылки нет */
  assessmentSession: { id: number; status: string } | null
}

/** CalibrationPackOut → CalibPackView: словари endpoints читаются один раз здесь. */
export function packView(pack: S['CalibrationPackOut']): CalibPackView {
  const rec = pack.rule_recommendation as {
    letter?: string; borderline?: string; components?: { name: string; value: number | null }[]
  }
  const peers = pack.peer_stats as {
    num_of_answers?: number; num_of_peers?: number
    avg_rating?: string; avg_rating_num?: string
  } | null
  return {
    employee: pack.employee,
    achievements: ((pack.achievements ?? []) as { text?: string }[])
      .map((a) => ({ text: a.text ?? '' })),
    peerStats: peers ? {
      answers: peers.num_of_answers ?? 0,
      peers: peers.num_of_peers ?? 0,
      avg: peers.avg_rating ?? '—',
      avgNum: peers.avg_rating_num ?? '',
    } : null,
    managerReviews: ((pack.manager_reviews ?? []) as {
      role?: string; ratings?: { letter: string }[]; submitted?: boolean
    }[]).map((m) => ({
      role: m.role ?? '',
      letter: m.ratings?.length
        ? gradeOf(m.ratings.map((r) => 'ABCDE'.indexOf(r.letter) + 1)) : '—',
      submitted: m.submitted ?? false,
    })),
    radar: (pack.competency_radar ?? {}) as CalibPackView['radar'],
    assessedTypeCodes: pack.assessed_type_codes ?? [],
    efficiency: pack.efficiency ?? [],
    traffic: pack.traffic ?? [],
    recommendation: {
      letter: rec.letter ?? '—',
      borderline: rec.borderline ?? '',
      components: rec.components ?? [],
    },
    aiPredictions: pack.ai_predictions ?? [],
    assessmentSession: (pack.assessment_session as { id: number; status: string } | null)
      ?? null,
  }
}

/** Средняя оценок 1–5 → буква (как считали в карточке ранее). */
function gradeOf(vals: number[]): string {
  const avg = vals.reduce((a, b) => a + b, 0) / (vals.length || 1)
  return avg >= 4.5 ? 'A' : avg >= 3.5 ? 'B' : avg >= 2.5 ? 'C' : avg >= 1.5 ? 'D' : 'E'
}
