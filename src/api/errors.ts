/** Ошибки API и журнал ошибок (кнопка «Журнал ошибок» в шапке → раздел /errors).
 *  Работает и с контрактным клиентом (ApiError), и с нативными ошибками fetch. */

export class ApiError extends Error {
  status?: number
  url?: string
  detail?: unknown

  constructor(message: string, opts: { status?: number; url?: string; detail?: unknown } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = opts.status
    this.url = opts.url
    this.detail = opts.detail
  }

  get isNetwork(): boolean {
    return this.status === undefined || this.status >= 500
  }
}

/** отказ сервера списком «поле — причина» (detail: [{loc: ["body", поле], msg}]) — ошибки
 *  по полям формы (ключ — имя поля тела, как в loc сервера); не список — карта пуста.
 *  Сами ошибки API показывает глобальный канал, перечень встаёт к полям окна (Ф1) */
export function fieldErrors(e: unknown): Map<string, string> {
  const map = new Map<string, string>()
  const detail = e instanceof ApiError ? e.detail : undefined
  if (!Array.isArray(detail)) return map
  for (const item of detail as { loc?: unknown[]; msg?: string }[]) {
    const field = Array.isArray(item.loc) ? String(item.loc[1]) : ''
    if (field && item.msg && !map.has(field)) map.set(field, item.msg)
  }
  return map
}

// Журнал ошибок: с контекстом (для копирования в поддержку/дебаг).
// PII-правило: путь, статус, код, сообщение — токены и персональные данные не пишутся
// (токен живёт в заголовке запроса, сюда не попадает; user_id — обезличенный идентификатор).
export interface ErrorEntry {
  at: string
  kind: 'api' | 'render' | 'unhandled'
  message: string
  url?: string
  status?: number
  /** обезличенный идентификатор пользователя: журнал уходит в консоль и при
   *  подключении — во внешние системы, email туда писать нельзя (PII-правило) */
  user_id?: number
  route?: string
  context?: Record<string, unknown>
}

/** Хранение — localStorage (change error-journal, приёмка 20.12): записи переживают
 *  обновление страницы, живут 48 часов, не больше 500 последних, ключ — по пользователю
 *  (localStorage['me'].id): журнал одного пользователя не виден другому. Недоступный
 *  localStorage приложение не роняет — записи живут только в памяти до обновления. */
const MAX_ENTRIES = 500
const TTL_MS = 48 * 60 * 60 * 1000

/** идентификатор пользователя из хранилища входа; недоступный localStorage не бросает */
function currentUserId(): number | undefined {
  try {
    return JSON.parse(localStorage.getItem('me') || 'null')?.id
  } catch { return undefined }
}

function storageKey(): string {
  const id = currentUserId()
  return id === undefined || id === null ? 'prtool:error-log' : `prtool:error-log:${id}`
}

/** протухшие (старше 48 часов) и записи сверх 500 последних — долой */
function purge(entries: ErrorEntry[]): ErrorEntry[] {
  const staleBefore = Date.now() - TTL_MS
  return entries
    .filter((e) => Date.parse(e.at) > staleBefore)
    .slice(0, MAX_ENTRIES)
}

function readStorage(): ErrorEntry[] {
  try {
    const raw = localStorage.getItem(storageKey())
    return raw ? JSON.parse(raw) as ErrorEntry[] : []
  } catch { /* недоступный localStorage или битый JSON — журнал пуст */ return [] }
}

function writeStorage(entries: ErrorEntry[]) {
  try {
    localStorage.setItem(storageKey(), JSON.stringify(entries))
  } catch { /* недоступный localStorage — не пишем, не роняем */ }
}

let errorLog: ErrorEntry[] = readStorage()
let loadedKey = storageKey()

/** вход под другим пользователем без перезагрузки страницы — журнал другого не показываем */
function ensureUser() {
  const key = storageKey()
  if (key !== loadedKey) {
    loadedKey = key
    errorLog = readStorage()
  }
}

export function logError(entry: Omit<ErrorEntry, 'at'>) {
  ensureUser()
  const full: ErrorEntry = {
    at: new Date().toISOString(),
    user_id: currentUserId(),
    route: location.hash,
    ...entry,
  }
  errorLog = purge([full, ...errorLog])
  writeStorage(errorLog)
  window.dispatchEvent(new CustomEvent('prtool:error-logged', { detail: full }))
  // контекст в консоль — корсмы для кибаны/сентри при подключении
  console.error('[prtool-error]', JSON.stringify(full))
}

export function getErrorLog(): ErrorEntry[] {
  ensureUser()
  const fresh = purge(errorLog)
  if (fresh.length !== errorLog.length) {
    errorLog = fresh
    writeStorage(fresh) // протухшие вычищаются и из хранилища, не только с экрана
  }
  return errorLog
}

export function clearErrorLog() {
  ensureUser()
  errorLog = []
  try {
    localStorage.removeItem(storageKey())
  } catch { /* недоступный localStorage */ }
  // счётчик шапки и раздел слушают то же событие, что при новой записи
  window.dispatchEvent(new CustomEvent('prtool:error-logged'))
}

export function notifyApiError(message: string, url?: string, status?: number) {
  logError({ kind: 'api', message, url, status })
  window.dispatchEvent(new CustomEvent('prtool:api-error', { detail: { message, url } }))
}

export function errMsg(e: unknown): string {
  if (e instanceof ApiError) return e.message
  const any = e as { response?: { data?: { detail?: unknown } }; message?: string }
  const d = any?.response?.data as { detail?: unknown } | undefined
  if (typeof d?.detail === 'string') return d.detail
  if (Array.isArray(d?.detail)) return JSON.stringify(d.detail)
  if (e instanceof Error) return e.message
  return String(e)
}
