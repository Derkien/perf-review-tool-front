import type { HrEvents, UnitHeadsPreview } from '../api/endpoints'
import { plural } from './plural'

/** статус пакета — машина пакета: черновик → применён | ошибка применения | истёк.
 *  Подпись статуса приходит с сервера (status_label) — словами, не кодом. */
export type ImportStatus = 'draft' | 'applied' | 'failed' | 'expired'

/** ступень мастера импорта, на которой стоит пакет (считает сервер):
 *  check — есть ошибки проверки; settings — настройки не подтверждены; review — что
 *  изменится; result — применён; closed — истёк или ошибка применения */
export type ImportStep = 'check' | 'settings' | 'review' | 'result' | 'closed'

/** настройки ступени «Настройки» — хранятся на пакете (мастер продолжается с того же
 *  места); состав — по типу импорта. force схем удалён (приказ 22.12): файл,
 *  совпадающий с активной версией, черновика не создаёт — настраивать нечего */
export type ImportSettings = { deactivate_missing?: boolean; cycle_name?: string }

/** Пакет импорта — запись истории (change external-hr-events, импорт как quality gate) */
export type ImportBatchRow = {
  id: number
  type: string
  filename: string
  status: ImportStatus
  status_label: string
  /** готов к применению: ошибок нет и есть что применять */
  ready: boolean
  rows_total: number
  /** проходит проверку (у черновика) или применено (у применённого пакета) */
  rows_ok: number
  /** с ошибками проверки — строки названы в конфликтах номером строки файла. Пакет
   *  применяется только целиком: строка с ошибкой не пропускается, пакет не готов */
  rows_errors: number
  summary: string
  conflicts_count: number
  created_at: string | null
  updated_at?: string | null
  author_email?: string | null
  settings?: ImportSettings
  settings_confirmed?: boolean
  step?: ImportStep
}

/** ошибка проверки строки файла: номер строки, причина и исходные значения (форма
 *  зависит от типа импорта и места проверки — лишние ключи таблица не показывает);
 *  kind/value — поле и значение, которые не прошли (ошибка маппинга) */
export type ImportConflict = {
  row?: number | string | null
  error?: string
  reason?: string
  kind?: string | null
  value?: string | null
  email?: string | null
  fio?: string | null
  values?: unknown[]
  sheet?: string
  [key: string]: unknown
}

/** воздействие деактивации на оценку (change competency-assessor-reconfirmation):
 *  кто из деактивируемых — ответственный за оценку и что будет с его сторонами и
 *  заданиями; сотрудники затронутых сессий — идентификаторами */
export type Deactivation = {
  id: number
  full_name: string
  assessor?: { types: string[]; confirmed_sides: number; confirmed_sides_employees: number[]
    open_assignments: number; open_assignments_employees: number[] }
}

/** перечень предстоящих действий кадровой книги (ступень «Что изменится»): по
 *  сотруднику — создать / изменить (какие поля, старое → новое; id — ссылка на карточку)
 *  / деактивировать, и новые подразделения. У «изменить» и «деактивировать» должность,
 *  грейд и подразделение — «какими станут» (книга либо текущие) — колонки таблицы обзора
 *  и фильтр по подразделению */
export type ImportChanges = {
  create: { row: number | null; email: string; fio: string | null; position: string | null
    grade: string; unit: string }[]
  update: { row: number | null; id: number; email: string; fio: string | null
    position: string | null; grade: string | null; unit: string | null
    fields: { field: string; old: string; new: string }[] }[]
  deactivate: { id: number; fio: string | null; email: string | null
    position: string | null; grade: string | null; unit: string | null }[]
  new_units: string[]
}

/** пара (тип, роль) файла схем: создать (нет активной), изменить (активная отличается —
 *  с диффом пунктов) или «не изменится» (совпадает — версии не будет; файл, где все
 *  пары такие, черновика не создаёт вовсе — приказ 22.12);
 *  activeId — ссылка на карточку активной версии в «Матрицах компетенций» */
export type SchemaChanges = {
  create: { type_code: string; specialty: string; items_count: number; next_version: number }[]
  update: { type_code: string; specialty: string; items_count: number; next_version: number
    active_version: number; active_id: number
    diff: { added: { category: string; name: string }[]; removed: { category: string; name: string }[]
      changed: { category: string; name: string; changes: string[] }[] } }[]
  unchanged: { type_code: string; specialty: string; items_count: number
    active_version: number; active_id: number }[]
}

/** действие записи файла в обзоре импорта справочника: создастся | обновится | не изменится */
export type DictChangeAction = 'create' | 'update' | 'unchanged'

/** запись файла в обзоре импорта справочника АМТ (change amt-manual-edit): действие
 *  и изменившиеся поля «было → станет» (у «создастся» — все значения файла, old пуст;
 *  у «не изменится» — пусто); manual — запись правлена руками, применение заменит её
 *  значениями файла; id — карточка должности АМТ (ссылка из обзора), null — карточки нет */
export type DictChangeRow = {
  key: string
  id: number | null
  label: string
  action: DictChangeAction
  manual: boolean
  fields: { field: string; old: string | number; new: string | number }[]
}

/** обзор импорта справочника должностей АМТ и вилок АМТ — построчный дифф: сводные
 *  числа и части справочника со строками; «грейды и соответствия» заменяются файлом
 *  целиком и строк не имеют (rule называет правило); manual_overwritten — число ручных
 *  правок, которые применение заменит значениями файла */
export type DictionaryChanges = {
  create: number
  update: number
  unchanged: number
  manual_overwritten: number
  new_positions: string[]
  groups: { title: string; total: number; create?: number; update?: number; unchanged?: number
    manual_overwritten?: number; rows?: DictChangeRow[]; rule?: string }[]
}

/** показатели месяца по сотрудникам (светофор, эффективность): запись создаётся или обновляется */
export type SnapshotChanges = {
  month: string
  create: number
  update: number
  rows: { employee_id: number; fio: string; value: unknown; action: 'create' | 'update' }[]
}

/** история: по сотруднику — селф-ревью цикла и перенос грейда и оклада из файла */
export type HistoryChanges = {
  matched: number
  rows: { employee_id: number; fio: string; fields: string[] }[]
}

/** перечень предстоящих действий — своя модель у каждого типа импорта (Н.2) */
export type ImportChangesPayload =
  | ImportChanges
  | SchemaChanges
  | DictionaryChanges
  | SnapshotChanges
  | HistoryChanges

/** сужение до модели кадровой книги (обзор с плитками действий по сотрудникам) */
export function asStaffChanges(c: ImportChangesPayload | null | undefined): ImportChanges | null {
  return c && 'new_units' in c ? c : null
}

/** Черновик — то, что проверяют перед применением (ответ загрузки и повторное чтение
 *  одного пакета — одна форма). report — снимок расчёта предпросмотра: что изменится. */
export type ImportDraft = ImportBatchRow & {
  conflicts: ImportConflict[]
  author_email: string | null
  applied_at: string | null
  /** этим файлом заменён прежний черновик (исправленный файл) или пересобран истёкший */
  replace_of: number | null
  fail_reason: string | null
  month: string | null
  /** распознанные строки — срез (первые строки) */
  preview: Record<string, unknown>[]
  /** колонки распознанных строк с подписями — с сервера (вкладка «Распознанные строки») */
  preview_fields: { key: string; label: string }[]
  report: {
    pairs: unknown
    to_deactivate: Deactivation[]
    unit_heads: UnitHeadsPreview | null
    hr_events: HrEvents | null
  } | null
  /** перечень предстоящих действий — как в ответе загрузки; своя модель у типа импорта */
  changes: ImportChangesPayload | null
  hr_events: HrEvents | null
}

/** тип импорта (страница «Импорт данных»): что загружает и меняет, число
 *  черновиков в работе и последний пакет */
export type ImportDirection = {
  type: string
  title: string
  /** у типа есть шаблон системы для скачивания */
  template: boolean
  loads: string
  changes: string
  draft_ttl_days: number
  drafts: number
  last: { id: number; filename: string; ready: boolean; status: ImportStatus
    status_label: string; created_at: string | null; summary: string | null } | null
}

/** вид статуса пакета в списках */
export const IMPORT_STATUS_SEVERITY: Record<ImportStatus, 'info' | 'success' | 'danger' | 'secondary'> = {
  draft: 'info', applied: 'success', failed: 'danger', expired: 'secondary',
}

/** ступень пакета словами — в списках черновиков */
export const IMPORT_STEP_LABELS: Record<ImportStep, string> = {
  check: 'Проверка', settings: 'Настройки', review: 'Что изменится', result: 'Применён',
  closed: 'Закрыт',
}

/** ступени мастера по порядку: проверка файла → настройки → что изменится → применение;
 *  результат — применённый пакет */
export const IMPORT_STEPS: { key: 'check' | 'settings' | 'review' | 'result'; label: string }[] = [
  { key: 'check', label: 'Проверка' },
  { key: 'settings', label: 'Настройки' },
  { key: 'review', label: 'Что изменится' },
  { key: 'result', label: 'Результат' },
]

/** счётчики строк пакета — у записи истории, карточки пакета и черновика */
export type RowsCounters = {
  status: string
  rows_total: number
  rows_ok: number
  rows_errors: number
  conflicts_count: number
}

/** строки пакета одной фразой: «будет применено 5 строк», «применено 4 из 5 строк» */
export function rowsTally(batch: RowsCounters, verb: 'будет применено' | 'применено'): string {
  const { rows_ok: ok, rows_total: total } = batch
  return ok === total
    ? `${verb} ${ok} ${plural(ok, 'строка', 'строки', 'строк')}`
    : `${verb} ${ok} из ${total} ${plural(total, 'строки', 'строк', 'строк')}`
}

/** приговор проверки — одно предложение над ступенями мастера */
export function draftVerdict(draft: ImportDraft): { severity: 'success' | 'warn' | 'error'; text: string } {
  if (draft.status === 'applied') {
    return { severity: 'success', text: `Пакет применён: ${rowsTally(draft, 'применено')}.` }
  }
  if (draft.status === 'failed') return { severity: 'error', text: '' }
  if (draft.status === 'expired') {
    return { severity: 'warn', text: 'Срок черновика истёк — применить его нельзя. '
      + 'Загрузите файл заново в «Импорте данных»: настройки черновика перенесутся.' }
  }
  if (!draft.rows_total) {
    return { severity: 'error', text: 'В файле нет строк для загрузки — проверьте, что выбран нужный файл и лист.' }
  }
  if (!draft.ready) {
    return { severity: 'error', text: `Не готов к применению: строк файла с ошибками — ${draft.rows_errors}. `
      + 'Пакет применяется только целиком: исправьте ошибки ниже — в файле или в справочниках — и продолжите.' }
  }
  return { severity: 'success', text: `Проверка пройдена: распознано строк файла — ${draft.rows_total}, ошибок нет.` }
}

/** текст ячейки распознанной строки «Данных»: путь подразделения — через « / »,
 *  словарь (нормы по грейдам, описания по грейдам) — «ключ: значение · …» */
export function rowCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (Array.isArray(value)) return value.map((v) => String(v ?? '')).join(' / ')
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => `${k}: ${rowCell(v)}`).join(' · ')
  }
  return String(value)
}

/** «дд.ММ.гггг ЧЧ:мм» — локальное время меток пакета */
export function importWhen(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** сохранить файл (выгрузка сервера) загрузкой в браузере */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

/** Имя файла выгрузки версии схемы — одно на все входы («Скачать текущую схему»
 *  в карточке матрицы, «Скачать активную версию» в окне «менять нечего»):
 *  один файл — одно имя (досборка №2). */
export function schemaExportFilename(typeCode: string, specialty: string, version: number): string {
  return `schema-${typeCode}-${specialty}-v${version}.xlsx`
}
