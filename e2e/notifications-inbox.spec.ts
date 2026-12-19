import { mkdirSync } from 'node:fs'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { login } from './helpers'
import { NotificationsPage } from './pages/NotificationsPage'

/**
 * Входящие уведомления (openspec notifications-journal-table): колокольчик ведёт в
 * журнал-таблицу; плашка «Непрочитанные · N» с числом unread_total ответа; включение
 * плашки — запрос unread=true; фильтр вида — запрос event; «Прочитать все» обнуляет
 * счётчик колокольчика. Тест самодостаточен: работает от свежего пользователя —
 * первый запрос его листа заводит приветствие первого входа, ровно одно непрочитанное
 * (не зависит от того, что прочли соседние спеки у сидового админа).
 */

const SHOT_DIR = 'e2e/screenshots/notifications-inbox'

type Mine = { total: number; unread_total: number
  items: { id: number; event: string; title: string; is_read: boolean }[] }

/** свежий пользователь: учётка создаётся первым входом (dev-режим) */
async function freshUser(request: APIRequestContext, name: string) {
  const who = { email: `${name}@example.com`, role: 'employee' }
  const resp = await request.post('/api/v1/auth/dev-token', { data: who })
  expect(resp.status(), await resp.text()).toBe(200)
  return who
}

test('колокольчик → таблица; плашка с числом ответа; плашка и вид — запросами', async ({ page, request }) => {
  mkdirSync(SHOT_DIR, { recursive: true })
  await login(page, await freshUser(request, 'inbox-e2e-1'))
  const inbox = new NotificationsPage(page)

  // колокольчик ведёт на /#/notifications, где таблица по каркасу
  const mineResp = page.waitForResponse((r) => r.url().includes('/notifications/mine'))
  await inbox.openFromBell()
  await expect(inbox.table).toBeVisible()
  const mine = (await (await mineResp).json()) as Mine
  // приветствие первого входа — единственное, и оно непрочитанное
  expect(mine.unread_total).toBe(1)
  await expect(inbox.chipUnread).toHaveText('Непрочитанные · 1')
  await expect(inbox.bellCount).toHaveText('1')
  await expect(inbox.rows()).toHaveCount(1)
  await expect(inbox.table).toContainText('Первый вход')
  await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/01-table.png` })

  // включение плашки — уходящий запрос с unread=true
  const withUnread = inbox.waitForMineParam('unread', 'true')
  await inbox.chipUnread.click()
  expect((await withUnread).status()).toBe(200)
  await expect(inbox.rows()).toHaveCount(1)

  // фильтр вида — вариант из ответа (название вида с числом), запрос с event
  const withKind = inbox.waitForMineParam('event', 'first-login-self')
  await inbox.pickKind('Первый вход')
  expect((await withKind).status()).toBe(200)
  await expect(inbox.rows()).toHaveCount(1)
})

test('«Прочитать все» обнуляет счётчик колокольчика', async ({ page, request }) => {
  await login(page, await freshUser(request, 'inbox-e2e-2'))
  const inbox = new NotificationsPage(page)
  const mineResp = page.waitForResponse((r) => r.url().includes('/notifications/mine'))
  await inbox.open()
  await expect(inbox.table).toBeVisible()
  expect(((await (await mineResp).json()) as Mine).unread_total).toBe(1)
  await expect(inbox.bellCount).toHaveText('1')

  // действие — запрос read-all; событие refresh-unread → шапка перечитала счётчик
  const read = page.waitForResponse((r) => r.url().includes('/notifications/read-all'))
  await inbox.readAll.click()
  expect((await read).status()).toBe(200)
  await expect(inbox.bellCount).toHaveCount(0)
  await expect(inbox.chipUnread).toHaveText('Непрочитанные · 0')
})
