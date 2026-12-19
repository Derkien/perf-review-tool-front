import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { login, USERS } from './helpers'
import { NotificationsPage } from './pages/NotificationsPage'

/**
 * Входящие уведомления (openspec notifications-journal-table): колокольчик ведёт в
 * журнал-таблицу; плашка «Непрочитанные · N» с числом unread_total ответа; включение
 * плашки — запрос unread=true; «Прочитать все» обнуляет счётчик колокольчика.
 * Мир — сид: у свежего админа есть честное непрочитанное («Первый вход» приходит
 * пользователю при первом входе, читается только вручную). read-all меняет
 * только чтения уведомлений.
 */

const SHOT_DIR = 'e2e/screenshots/notifications-inbox'

type Mine = { total: number; unread_total: number
  items: { id: number; event: string; title: string; is_read: boolean }[] }

test('колокольчик → таблица; плашка с числом ответа; плашка — запросом unread=true', async ({ page }) => {
  mkdirSync(SHOT_DIR, { recursive: true })
  await login(page, USERS.admin)
  const inbox = new NotificationsPage(page)

  // колокольчик ведёт на /#/notifications, где таблица по каркасу
  const mineResp = inbox.waitForMineParam('page', '1')
  await inbox.openFromBell()
  await expect(inbox.table).toBeVisible()
  const mine = (await (await mineResp).json()) as Mine

  // плашка «Непрочитанные · N» — число unread_total ответа (по всем уведомлениям
  // пользователя, не по странице). У сидового админа непрочитанное есть — «Первый вход»
  expect(mine.unread_total).toBeGreaterThanOrEqual(1)
  await expect(inbox.chipUnread).toHaveText(`Непрочитанные · ${mine.unread_total}`)

  // включение плашки — уходящий запрос с unread=true
  const withUnread = inbox.waitForMineParam('unread', 'true')
  await inbox.chipUnread.click()
  expect((await withUnread).status()).toBe(200)
  await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/01-table.png` })
})

test('«Прочитать все» обнуляет счётчик колокольчика', async ({ page }) => {
  await login(page, USERS.admin)
  const inbox = new NotificationsPage(page)
  await inbox.open()
  await expect(inbox.table).toBeVisible()
  // непрочитанные у сидового админа есть (см. первый тест) — значок у колокольчика виден
  await expect(inbox.bellBadge).toBeVisible()

  await inbox.readAll.click()
  // событие prtool:refresh-unread → шапка перечитала счётчик: значок исчез
  await expect(inbox.bellBadge).toHaveCount(0)
})
