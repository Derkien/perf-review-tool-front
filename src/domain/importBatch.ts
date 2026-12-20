import type { HrEvents, UnitHeadsPreview } from '../api/endpoints'
import { plural } from './plural'

/** Пакет импорта — запись истории (change external-hr-events, импорт как quality gate):
 *  статус — машина пакета: черновик → применён | ошибка применения. Подпись статуса
 *  приходят с сервера (status_label) — словами, не кодом. */
export type ImportBatchRow = {
  id: number
  type: string
  filename: string
  status: 'draft' | 'applied' | 'failed'
  status_label: string
  /** готов к применению: блокирующих ошибок нет и есть что применять */
  ready: boolean
  rows_total: number
  /** применится (у готового черновика) или применено (у применённого пакета) */
  rows_ok: number
  /** будет пропущено или пропущено — строки, названные в конфликтах номером строки
   *  файла; конфликт без номера строки — замечание, строка применяется */
  rows_skipped: number
  summary: string
  conflicts_count: number
  created_at: string | null
}

/** ошибка проверки строки файла: номер строки, причина и исходные значения (форма
 *  зависит от типа импорта и места проверки — лишние ключи таблица не показывает) */
export type ImportConflict = {
  row?: number | string | null
  error?: string
  reason?: string
  email?: string
  fio?: string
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

/** Черновик — то, что проверяют перед применением (ответ загрузки и повторное чтение
 *  одного пакета — одна форма). report — снимок расчёта предпросмотра: что изменится. */
export type ImportDraft = ImportBatchRow & {
  conflicts: ImportConflict[]
  author_email: string | null
  applied_at: string | null
  /** этим файлом заменён прежний черновик (исправленный файл) */
  replace_of: number | null
  fail_reason: string | null
  month: string | null
  /** распознанные строки — срез (первые строки) */
  preview: Record<string, unknown>[]
  /** колонки распознанных строк с подписями — с сервера (вкладка «Данные») */
  preview_fields: { key: string; label: string }[]
  report: {
    pairs: unknown
    to_deactivate: Deactivation[]
    unit_heads: UnitHeadsPreview | null
    hr_events: HrEvents | null
  } | null
  hr_events: HrEvents | null
}

/** вид статуса пакета в списках */
export const IMPORT_STATUS_SEVERITY: Record<ImportBatchRow['status'], 'info' | 'success' | 'danger'> = {
  draft: 'info', applied: 'success', failed: 'danger',
}

/** счётчики строк пакета — у записи истории, карточки пакета и черновика */
export type RowsCounters = {
  status: string
  rows_total: number
  rows_ok: number
  rows_skipped: number
  conflicts_count: number
}

/** замечания пакета — конфликты без номера строки файла (строка применяется с ними) */
export function rowRemarks(batch: Pick<RowsCounters, 'conflicts_count' | 'rows_skipped'>): number {
  return batch.conflicts_count - batch.rows_skipped
}

/** строки пакета одной фразой: «будет применено 5 из 6 строк, пропущено 1, с замечаниями — 1» */
export function rowsTally(batch: RowsCounters, verb: 'будет применено' | 'применено'): string {
  const { rows_ok: ok, rows_total: total, rows_skipped: skipped } = batch
  let text = ok === total
    ? `${verb} ${ok} ${plural(ok, 'строка', 'строки', 'строк')}`
    : `${verb} ${ok} из ${total} ${plural(total, 'строки', 'строк', 'строк')}`
  if (skipped) text += `, пропущено ${skipped}`
  const remarks = rowRemarks(batch)
  if (remarks) text += `, с замечаниями — ${remarks}`
  return text
}

/** приговор проверки — одно предложение над вкладками черновика */
export function draftVerdict(draft: ImportDraft): { severity: 'success' | 'warn' | 'error'; text: string } {
  const issues = draft.conflicts_count > 0
  if (draft.status === 'applied') {
    if (!issues) {
      return { severity: 'success', text: `Пакет применён: ${draft.rows_ok} ${plural(draft.rows_ok, 'строка', 'строки', 'строк')}, ничего не пропущено.` }
    }
    return { severity: 'warn', text: `Пакет применён: ${rowsTally(draft, 'применено')} `
      + '— причины на вкладке «Проверка», файл ошибок — кнопкой там же.' }
  }
  if (draft.status === 'failed') return { severity: 'error', text: '' }
  if (!draft.ready) {
    if (!draft.rows_total) {
      return { severity: 'error', text: 'В файле нет строк для загрузки — проверьте, что выбран нужный файл и лист.' }
    }
    return { severity: 'error', text: `Не готов к применению: ошибок проверки — ${draft.conflicts_count}. `
      + 'Исправьте файл и загрузите заново — этот черновик заменится.' }
  }
  return issues
    ? { severity: 'warn', text: `Готов к применению: ${rowsTally(draft, 'будет применено')} `
      + '— причины на вкладке «Проверка».' }
    : { severity: 'success', text: `Проверка пройдена: строк — ${draft.rows_total}, ошибок нет.` }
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
