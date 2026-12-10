import { describe, expect, it, vi } from 'vitest'

type GetCall = [string, { params?: { query?: Record<string, string>; path?: Record<string, unknown> } }]
type PostCall = [string, { params?: { path?: Record<string, unknown> }; body?: Record<string, unknown> }]
const getMock = vi.fn(async (..._a: unknown[]) => ({ data: {} }))
const postMock = vi.fn(async (..._a: unknown[]) => ({ data: {} }))
vi.mock('../src/api/client', () => ({
  client: { GET: (...a: unknown[]) => getMock(...a), POST: (...a: unknown[]) => postMock(...a) },
}))
vi.mock('../src/api/errors', () => ({
  ApiError: class extends Error {},
  errMsg: (e: unknown) => String(e),
  logError: vi.fn(),
  getErrorLog: () => [],
  notifyApiError: vi.fn(),
}))

import { adminSessionsApi, competenciesApi } from '../src/api/endpoints'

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

describe('API-контракт: ответственные сессии (change assessment-session-responsibles)', () => {
  it('responsibles: чтение состава — GET по id сессии', async () => {
    getMock.mockClear()
    await adminSessionsApi.responsibles(21)
    const [url, config] = getMock.mock.calls[0] as unknown as GetCall
    expect(url).toBe('/admin/competency-sessions/{session_id}/responsibles')
    expect(config.params?.path).toEqual({ session_id: 21 })
  })

  it.each([
    ['act', { type_code: 'soft', action: 'act', employee_id: 7, reason: 'уходит в отпуск' }],
    ['add', { type_code: 'soft', action: 'add', employee_id: 9, reason: '' }],
    ['remove', { type_code: 'hard', action: 'remove', employee_id: 9, reason: '' }],
  ] as const)('setResponsible (%s): POST с точным телом действия', async (_act, body) => {
    postMock.mockClear()
    await adminSessionsApi.setResponsible(21, body)
    const [url, config] = postMock.mock.calls[0] as unknown as PostCall
    expect(url).toBe('/admin/competency-sessions/{session_id}/responsibles')
    expect(config.params?.path).toEqual({ session_id: 21 })
    expect(config.body).toEqual(body)
  })
})
