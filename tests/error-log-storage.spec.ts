import { describe, expect, it, beforeEach, vi } from 'vitest'

// Хранение журнала ошибок (src/api/errors, приёмка 20.12, openspec: error-journal):
// localStorage вместо памяти — записи переживают обновление страницы, живут 48 часов,
// не больше 500 последних, ключ по пользователю. Модуль с состоянием — «перезагрузка
// страницы» в тесте это vi.resetModules + свежий динамический import.

type ErrorEntry = { at: string; kind: string; message: string; status?: number }

const me = (id: number) => localStorage.setItem('me', JSON.stringify({ id }))

async function fresh(): Promise<typeof import('../src/api/errors')> {
  vi.resetModules()
  return await import('../src/api/errors')
}

function stored(key: string): ErrorEntry[] {
  return JSON.parse(localStorage.getItem(key) || '[]') as ErrorEntry[]
}

beforeEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined) // журнал дублирует в консоль
})

describe('журнал ошибок: localStorage (48 часов, ключ по пользователю, 500 записей)', () => {
  it('запись переживает «перезагрузку» — чтение свежим экземпляром модуля', async () => {
    me(7)
    let log = await fresh()
    log.logError({ kind: 'api', message: 'бэкенд 500', status: 500 })
    log = await fresh()
    const entries = log.getErrorLog()
    expect(entries).toHaveLength(1)
    expect(entries[0]!.message).toBe('бэкенд 500')
    expect(entries[0]!.status).toBe(500)
  })

  it('запись старше 48 часов удалена при чтении — и на экране, и в хранилище', async () => {
    me(7)
    const stale = { at: new Date(Date.now() - 49 * 60 * 60 * 1000).toISOString(),
                     kind: 'api', message: 'старая' }
    const freshEntry = { at: new Date().toISOString(), kind: 'api', message: 'свежая' }
    localStorage.setItem('prtool:error-log:7', JSON.stringify([stale, freshEntry]))
    const log = await fresh()
    expect(log.getErrorLog().map((e) => e.message)).toEqual(['свежая'])
    expect(stored('prtool:error-log:7').map((e) => e.message)).toEqual(['свежая'])
  })

  it('лимит 500: старые вытесняются, в хранилище столько же', async () => {
    me(7)
    const log = await fresh()
    for (let i = 1; i <= 501; i++) log.logError({ kind: 'api', message: `ошибка ${i}` })
    const entries = log.getErrorLog()
    expect(entries).toHaveLength(500)
    expect(entries[0]!.message).toBe('ошибка 501') // свежие впереди
    expect(entries[entries.length - 1]!.message).toBe('ошибка 2') // «ошибка 1» вытеснена
    expect(stored('prtool:error-log:7')).toHaveLength(500)
  })

  it('ключ зависит от пользователя: журнал другого не виден и не перезаписывается', async () => {
    me(7)
    const log = await fresh()
    log.logError({ kind: 'api', message: 'моё' })
    me(8) // другой пользователь в том же браузере
    expect(log.getErrorLog()).toHaveLength(0)
    log.logError({ kind: 'api', message: 'его' })
    expect(stored('prtool:error-log:7').map((e) => e.message)).toEqual(['моё'])
    expect(stored('prtool:error-log:8').map((e) => e.message)).toEqual(['его'])
    me(7)
    expect(log.getErrorLog().map((e) => e.message)).toEqual(['моё'])
  })

  it('недоступный localStorage не бросает: журнал живёт в памяти сессии', async () => {
    me(7)
    // проектный localStorage-мок (tests/setup.ts) — свойство globalThis, спай на него
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new Error('denied') })
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('denied') })
    const log = await fresh()
    expect(() => log.logError({ kind: 'api', message: 'упало' })).not.toThrow()
    expect(() => log.getErrorLog()).not.toThrow()
    expect(log.getErrorLog().map((e) => e.message)).toEqual(['упало'])
  })

  it('«Очистить журнал» опустошает и память, и хранилище', async () => {
    me(7)
    const log = await fresh()
    log.logError({ kind: 'api', message: 'раз' })
    log.clearErrorLog()
    expect(log.getErrorLog()).toHaveLength(0)
    expect(localStorage.getItem('prtool:error-log:7')).toBeNull()
  })
})
