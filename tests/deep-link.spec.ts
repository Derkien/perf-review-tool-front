import { describe, expect, it } from 'vitest'
import { DEV_ROLES, parseDeepLink, resolveDeepLink } from '../src/router/deepLink'
import type { DeepLinkAuth, DeepLinkLocation } from '../src/router/deepLink'
import type { Me } from '../src/api/endpoints'

// диплинк приёмки (правило П6): `?as=<email>&role=<роль>` — вход под нужным
// пользователем и переход на раздел ссылки

const EMPLOYEE = 'backendov_b_b@itgri.ru'

function at(path: string, query: DeepLinkLocation['query'] = {}, hash = ''): DeepLinkLocation {
  return { path, query, hash }
}

function user(email: string, role: string): Me {
  return {
    id: 1, email, full_name: 'Тест', role, roles: [role],
    permissions: [], has_subordinates: false,
  } as Me
}

/** фейковый стор: запоминает вызовы входа, умеет падать (dev-режим выключен и т.п.) */
function fakeAuth(me: Me | null, opts: { mode?: string; fail?: boolean } = {}) {
  const calls: [string, string][] = []
  const auth: DeepLinkAuth & { calls: [string, string][] } = {
    me,
    calls,
    loadAuthMode: async () => opts.mode ?? 'dev',
    devLogin: async (email, role) => {
      calls.push([email, role])
      if (opts.fail) throw new Error('403')
      auth.me = user(email, role)
    },
  }
  return auth
}

describe('parseDeepLink', () => {
  it('почта + роль из адреса → диплинк; почта нормализуется', () => {
    expect(parseDeepLink(at('/login', { as: ' Backendov_B_B@itgri.ru ', role: 'line-manager' })))
      .toEqual({ email: EMPLOYEE, role: 'line-manager' })
  })

  it('без роли — employee; ролей вне dev-списка и кривой почты не бывает', () => {
    expect(parseDeepLink(at('/login', { as: EMPLOYEE }))).toEqual({ email: EMPLOYEE, role: 'employee' })
    expect(parseDeepLink(at('/login', { as: EMPLOYEE, role: 'superuser' }))).toBeNull()
    expect(parseDeepLink(at('/login', { as: 'not-an-email', role: 'admin' }))).toBeNull()
    expect(parseDeepLink(at('/login', {}))).toBeNull()
    expect([...DEV_ROLES]).toContain('functional-manager')
  })
})

describe('resolveDeepLink', () => {
  it('без диплинка ничего не делает', async () => {
    const auth = fakeAuth(null)
    expect(await resolveDeepLink(at('/assessments'), auth, () => '/dashboard')).toBeNull()
    expect(auth.calls).toEqual([])
  })

  it('вход по ссылке: /login?as=&role=&redirect= → вход под пользователем и раздел ссылки', async () => {
    const auth = fakeAuth(null)
    const to = at('/login', { as: EMPLOYEE, role: 'employee', redirect: '/staff/8/comp?session=6' })
    expect(await resolveDeepLink(to, auth, () => '/dashboard'))
      .toBe('/staff/8/comp?session=6')
    expect(auth.calls).toEqual([[EMPLOYEE, 'employee']])
  })

  it('ссылка на раздел напрямую: вход и тот же адрес без параметров входа', async () => {
    const auth = fakeAuth(null)
    const to = at('/assessments', { as: 'admin@itgri.ru', role: 'admin', tab: 'x' }, '#q')
    expect(await resolveDeepLink(to, auth, () => '/dashboard'))
      .toEqual({ path: '/assessments', query: { tab: 'x' }, hash: '#q' })
    expect(auth.calls).toEqual([['admin@itgri.ru', 'admin']])
  })

  it('тот же пользователь — без повторного входа; другой — вход заново', async () => {
    const same = fakeAuth(user(EMPLOYEE, 'employee'))
    expect(await resolveDeepLink(at('/login', { as: EMPLOYEE, redirect: '/assessments' }), same, () => '/dashboard'))
      .toBe('/assessments')
    expect(same.calls).toEqual([])

    const other = fakeAuth(user(EMPLOYEE, 'employee'))
    await resolveDeepLink(at('/login', { as: 'admin@itgri.ru', role: 'admin', redirect: '/admin' }), other, () => '/dashboard')
    expect(other.calls).toEqual([['admin@itgri.ru', 'admin']])
  })

  it('тот же пользователь, другая роль — вход заново (роль применяется при выдаче токена)', async () => {
    const auth = fakeAuth(user(EMPLOYEE, 'employee'))
    await resolveDeepLink(at('/login', { as: EMPLOYEE, role: 'admin', redirect: '/admin' }), auth, () => '/dashboard')
    expect(auth.calls).toEqual([[EMPLOYEE, 'admin']])
  })

  it('/login без redirect → домашняя страница вошедшего', async () => {
    const auth = fakeAuth(null)
    expect(await resolveDeepLink(at('/login', { as: EMPLOYEE, role: 'employee' }), auth, () => '/dashboard'))
      .toBe('/dashboard')
  })

  it('не dev-режим: вход не вызывается, параметры входа из адреса убираются', async () => {
    const auth = fakeAuth(null, { mode: 'keycloak' })
    expect(await resolveDeepLink(at('/login', { as: EMPLOYEE, role: 'employee', redirect: '/assessments' }), auth, () => '/dashboard'))
      .toBe('/assessments')
    expect(auth.calls).toEqual([])
  })

  it('вход не удался — экран входа с сохранённым возвратом, без параметров входа (нет цикла)', async () => {
    const auth = fakeAuth(null, { fail: true })
    expect(await resolveDeepLink(at('/login', { as: EMPLOYEE, role: 'employee', redirect: '/assessments' }), auth, () => '/dashboard'))
      .toEqual({ path: '/login', query: { redirect: '/assessments' } })
    expect(await resolveDeepLink(at('/assessments', { as: EMPLOYEE, role: 'employee' }), auth, () => '/dashboard'))
      .toEqual({ path: '/login', query: { redirect: '/assessments' } })
  })

  it('неверная роль в ссылке — входа нет, параметры входа убираются', async () => {
    const auth = fakeAuth(null)
    expect(await resolveDeepLink(at('/assessments', { as: EMPLOYEE, role: 'root' }), auth, () => '/dashboard'))
      .toEqual({ path: '/assessments', query: {} })
    expect(auth.calls).toEqual([])
  })
})
