/** Контрактный HTTP-клиент: пути и типы строго из сгенерированной схемы.
 *  Ручных URL в прикладном коде быть не должно (docs/standards).
 *  Базовый URL: по умолчанию /api/v1 (префикс снимается из схемы codegen-скриптом;
 *  nginx/vite проксируют /api → бэкенд). При переносе за гейтвей достаточно
 *  VITE_API_BASE, код не меняется. */
import createClient from 'openapi-fetch'
import type { Middleware } from 'openapi-fetch'
import type { paths } from './types'

export const API_BASE: string = (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api/v1'

export const client = createClient<paths>({ baseUrl: API_BASE })

// auth: токен из localStorage + мгновенная реакция на протухание
let onUnauthorized: (() => void) | null = null
export function setUnauthorizedHandler(fn: () => void): void {
  onUnauthorized = fn
}

function dropSession(): void {
  localStorage.removeItem('token')
  localStorage.removeItem('me')
  onUnauthorized?.()
}

function tokenExpired(token: string): boolean {
  try {
    const payload = JSON.parse(atob(token.split('.')[1]))
    return payload.exp != null && payload.exp * 1000 < Date.now()
  } catch {
    return false
  }
}

// экспортирован для теста механики «401 → дроп сессии» (регрессия редиректа на логин)
export const authMiddleware: Middleware = {
  onRequest({ request }) {
    const token = localStorage.getItem('token')
    if (token) {
      if (tokenExpired(token)) {
        dropSession()
        throw new Error('сессия истекла')
      }
      request.headers.set('Authorization', `Bearer ${token}`)
    }
    return request
  },
  async onResponse({ response }) {
    // 401 от любого эндпоинта — сессия протухла на сервере (external-режим и т.п.)
    if (response.status === 401 && !location.hash.includes('login')) {
      dropSession()
    }
    // HTTP-код ошибки — в тело (openspec: error-journal, колонка «Код ответа»):
    // openapi-fetch отдаёт raise() только тело ошибки, а тела FastAPI кода статуса
    // не несут — добавляем его в копию JSON-тела. Не-JSON (страница прокси) остаётся
    // как есть — у такой записи журнала кода не будет
    if (!response.ok) {
      try {
        const body = JSON.parse(await response.clone().text()) as Record<string, unknown>
        if (body && typeof body === 'object' && body.status === undefined) {
          body.status = response.status
          return new Response(JSON.stringify(body), {
            status: response.status, statusText: response.statusText,
            headers: { 'content-type': 'application/json' },
          })
        }
      } catch { /* не-JSON — отдаём как есть */ }
    }
    return response
  },
}

client.use(authMiddleware)
