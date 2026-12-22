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
 *  закрытого/отменённого и импорта: им дедлайн не назначают). Порядок —
 *  порядок стадий; сервер проверяет его же (DEADLINE_STAGES в cycle_launch.py). */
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

// --- ступени мастера и подтверждённый этап (CL2) ---------------------------------

export type StepKey = 'composition' | 'check' | 'settings' | 'launch'
export const STEP_ORDER: StepKey[] = ['composition', 'check', 'settings', 'launch']

/** Подтверждённая ступень (params.confirmed_step, хранит сервер): последняя
 *  ступень, которую админ прошёл кнопкой «К …». Правка состава сбрасывает. */
export const CONFIRMED_STEPS: Exclude<StepKey, 'launch'>[] = ['composition', 'check', 'settings']

/** Ступень возобновления: черновик «продвинулся дальше» подтверждённой ступени
 *  (заказчик 20.12: «этап сменился, он был подтвержден… мы продвинулись дальше»),
 *  без подтверждённых — «Состав». */
export function resumeStep(confirmed: string | null | undefined): StepKey {
  if (confirmed === null || confirmed === undefined) return 'composition'
  const i = STEP_ORDER.indexOf(confirmed as StepKey)
  return i >= 0 && i < STEP_ORDER.length - 1 ? STEP_ORDER[i + 1]! : 'launch'
}

// --- дефолты и правила настроек запуска (CL4) ------------------------------------

/** Дефолтные дедлайны — сдвиги в днях от начала периода (равномерно внутри
 *  полугодия); тот же порядок, что DEADLINE_STAGES. */
const DEADLINE_OFFSET_DAYS: Record<string, number> = {
  preparation: 14, 'self-review': 30, 'peer-review': 45,
  'leader-assessment': 60, calibration: 75, decision: 90,
}

const addDays = (d: Date, days: number) => {
  const next = new Date(d)
  next.setDate(next.getDate() + days)
  return next
}

/** Дефолты настроек (заказчик 20.12: «Если есть дефолтные значения, значит
 *  выставь эти дефолтные значения… что это за цикл такой без дедлайнов»):
 *  период — полгода от сегодняшнего дня, дедлайны — внутри периода, имя —
 *  из периода («Ревью H1 2027»). Выставляются при первом входе на «Настройку». */
export function settingsDefaults(today = new Date()): {
  name: string; periodStart: Date; periodEnd: Date; deadlines: Record<string, Date>
} {
  const periodStart = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const periodEnd = addDays(periodStart, 180)
  const deadlines = Object.fromEntries(DEADLINE_STAGES.map((s) =>
    [s.key, addDays(periodStart, DEADLINE_OFFSET_DAYS[s.key] ?? 30)]))
  const half = periodStart.getMonth() < 6 ? 'H1' : 'H2'
  return { name: `Ревью ${half} ${periodStart.getFullYear()}`, periodStart, periodEnd, deadlines }
}

/** Правила настроек запуска (Ф1) — те же, что сервер перепроверяет при запуске:
 *  имя задано; период целиком и конец не раньше начала; дедлайны — все заданы,
 *  по порядку стадий и внутри периода. Ответ — «ключ поля — причина». */
export function settingsIssues(s: {
  name: string; periodStart: Date | null; periodEnd: Date | null
  deadlines: Record<string, Date | null>
}): Record<string, string> {
  const issues: Record<string, string> = {}
  if (!s.name.trim()) issues.name = 'Название — задайте название цикла'
  if (!s.periodStart || !s.periodEnd) {
    issues.period = 'Период — задайте начало и окончание'
  } else if (s.periodStart > s.periodEnd) {
    issues.period = 'Период — окончание раньше начала'
  } else {
    let prev = s.periodStart
    for (const stage of DEADLINE_STAGES) {
      const d = s.deadlines[stage.key]
      const field = `deadline-${stage.key}`
      if (!d) issues[field] = `Дедлайн «${stage.label}» — не задан`
      else if (d < prev) issues[field] = `Дедлайн «${stage.label}» — раньше предыдущей стадии или начала периода`
      else if (d > s.periodEnd) issues[field] = `Дедлайн «${stage.label}» — вне периода цикла`
      else prev = d
    }
  }
  return issues
}

// --- слова о состоянии цикла (К5) ------------------------------------------------

/** Что происходит на стадии цикла — карточка запуска объясняет состояние
 *  словами, а не только меткой стадии (Н10: цикл ведут с карточки,
 *  дашборд только смотрит). */
export const CYCLE_STAGE_HINTS: Record<string, string> = {
  preparation: 'Состав ещё правится: добавляйте и исключайте участников во вкладке «Состав». Действия стадии — на вкладке «Управление».',
  'self-review': 'Участники заполняют свои ачивки.',
  'peer-review': 'Идёт сбор оценок пиров.',
  'leader-assessment': 'Руководители выставляют предоценки.',
  calibration: 'Калибровки: лидеры согласуют оценки.',
  decision: 'Решения по итогам ревью.',
  closed: 'Цикл закрыт.',
  cancelled: 'Цикл отменён.',
  imported: 'Состав импортирован.',
}
