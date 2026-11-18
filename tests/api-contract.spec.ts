import { describe, expect, it, vi } from 'vitest'

type GetCall = [string, { params?: { query?: Record<string, string>; path?: Record<string, unknown> } }]
const getMock = vi.fn(async (..._a: unknown[]) => ({ data: {} }))
vi.mock('../src/api/client', () => ({
  client: { GET: (...a: unknown[]) => getMock(...a), POST: vi.fn() },
}))
vi.mock('../src/api/errors', () => ({
  ApiError: class extends Error {},
  errMsg: (e: unknown) => String(e),
  logError: vi.fn(),
  getErrorLog: () => [],
  notifyApiError: vi.fn(),
}))

import { competenciesApi } from '../src/api/endpoints'

describe('API-контракт: competencies', () => {
  it('compare_session_ids шлёт id сессий через | (v2)', async () => {
    await competenciesApi.radar(33, 'hard', [7, 12])
    const [url, config] = getMock.mock.calls[0] as unknown as GetCall
    expect(url).toBe('/competencies/employees/{employee_id}/radar')
    expect(config.params?.query).toMatchObject({
      type_code: 'hard', compare_session_ids: '7|12',
    })
    expect(config.params?.path).toEqual({ employee_id: 33 })
  })

  it('без сравнения compare_sessions не отправляется вовсе', async () => {
    getMock.mockClear()
    await competenciesApi.radar(33, 'soft')
    const call = getMock.mock.calls[0] as unknown as GetCall
    expect(call[1].params?.query).toEqual({ type_code: 'soft', compare_sessions: undefined })
  })
})
