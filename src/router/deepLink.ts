import type { RouteLocationNormalizedLoaded, RouteLocationRaw } from 'vue-router'
import type { Me } from '../api/endpoints'

// диплинк приёмки (правило П6): `?as=<email>&role=<роль>` в адресе — вход под нужным
// пользователем и переход на раздел ссылки; описание формата — docs/ACCEPTANCE-DEEP-LINKS.md

/** Роли dev-режима — как список «Роль (локальный режим)» экрана входа. */
export const DEV_ROLES = ['admin', 'cto', 'line-manager', 'functional-manager', 'employee'] as const

export interface DeepLink { email: string; role: string }

/** Часть адреса маршрута, нужная диплинку (RouteLocationNormalizedLoaded подходит структурно). */
export interface DeepLinkLocation {
  path: string
  query: RouteLocationNormalizedLoaded['query']
  hash: string
}

export interface DeepLinkAuth {
  me: Me | null
  loadAuthMode: () => Promise<string>
  devLogin: (email: string, role: string) => Promise<void>
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** `?as=<email>&role=<роль>` → диплинк; почта вне формата или роль вне dev-списка — не диплинк. */
export function parseDeepLink(to: DeepLinkLocation): DeepLink | null {
  const email = typeof to.query.as === 'string' ? to.query.as.trim().toLowerCase() : ''
  if (!EMAIL_RE.test(email)) return null
  const role = typeof to.query.role === 'string' ? to.query.role : 'employee'
  if (!(DEV_ROLES as readonly string[]).includes(role)) return null
  return { email, role }
}

/** Экран входа: возврат по `redirect` (только внутренние пути), иначе — пусто. */
function redirectOf(to: DeepLinkLocation): string | null {
  const redirect = to.query.redirect
  return typeof redirect === 'string' && redirect.startsWith('/') ? redirect : null
}

/** Адрес ссылки без параметров входа — повторный проход guard по нему уже не диплинк. */
function targetOf(to: DeepLinkLocation, loginFailed: boolean): RouteLocationRaw | string | null {
  const redirect = redirectOf(to)
  if (to.path === '/login') {
    if (loginFailed) return redirect ? { path: '/login', query: { redirect } } : { path: '/login', query: {} }
    return redirect
  }
  // прямой заход в раздел: параметров входа в адресе страницы не остаётся
  const fullPath = routerPath(to)
  if (loginFailed) return { path: '/login', query: { redirect: fullPath } }
  const query = { ...to.query }
  delete query.as
  delete query.role
  return to.hash ? { path: to.path, query, hash: to.hash } : { path: to.path, query }
}

/** Адрес ссылки без параметров входа (для `redirect`) — строка пути с запросом. */
function routerPath(to: DeepLinkLocation): string {
  const query = new URLSearchParams()
  for (const [k, v] of Object.entries(to.query)) {
    if (k === 'as' || k === 'role') continue
    for (const x of Array.isArray(v) ? v : [v]) {
      if (x !== null) query.append(k, x)
    }
  }
  const qs = query.toString()
  return to.path + (qs ? `?${qs}` : '') + to.hash
}

/**
 * Вход по диплинку. Guard возвращает результат как редирект; null — диплинка нет.
 * Уже тот же пользователь (почта и роль) — вход не повторяется. Ошибка входа уже
 * показана глобальным тостом (raise в endpoints) — остаётся экран ручного входа
 * с сохранённым возвратом, параметров входа в адресе нет (нет цикла редиректов).
 */
export async function resolveDeepLink(
  to: DeepLinkLocation,
  auth: DeepLinkAuth,
  home: () => string,
): Promise<RouteLocationRaw | string | null> {
  const link = parseDeepLink(to)
  if (!link) return 'as' in to.query ? targetOf(to, false) : null
  const sameUser = auth.me?.email === link.email && auth.me?.role === link.role
  let loginFailed = false
  if (!sameUser && (await auth.loadAuthMode()) === 'dev') {
    try {
      await auth.devLogin(link.email, link.role)
    } catch {
      loginFailed = true
    }
  }
  return targetOf(to, loginFailed) ?? home()
}
