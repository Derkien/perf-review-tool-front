import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { login, USERS } from './helpers'
import { ErrorLogPage } from './pages/ErrorLogPage'

/**
 * Раздел «Журнал ошибок» (openspec error-journal): ошибка запроса (несуществующая
 * карточка сотрудника → 404) попадает в журнал, счётчик у кнопки шапки растёт,
 * кнопка ведёт в раздел с записью; администратору виден блок «Сбои доставки».
 * GET /staff/99999999 — чтение, мир стенда не меняет.
 */

const SHOT_DIR = 'e2e/screenshots/error-journal'

test('ошибка запроса попадает в журнал: счётчик → раздел → запись с 404 и экраном', async ({ page }) => {
  mkdirSync(SHOT_DIR, { recursive: true })
  await login(page, USERS.admin)
  const errors = new ErrorLogPage(page)

  // несуществующая карточка: 404 от staff-эндпоинта — журнал и счётчик пополняются
  const notFound = page.waitForResponse(
    (r) => r.url().includes('/api/v1/staff/employees/99999999') && r.status() === 404)
  await page.goto('/#/staff/99999999')
  expect((await notFound).status()).toBe(404)

  // у кнопки шапки — значок с числом ≥ 1
  await expect(errors.headerBadge()).toContainText(/[1-9]/)

  // кнопка ведёт в раздел; запись — вид «запрос к серверу», код 404, экран
  await errors.headerButton.click()
  await expect(page).toHaveURL(/#\/errors$/)
  await expect(errors.table).toBeVisible()
  const row = errors.row('404')
  await expect(row).toContainText('запрос к серверу')
  await expect(row).toContainText('/staff/99999999')
  await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/01-page.png` })
})

test('администратору виден блок «Сбои доставки» (данные стенда могут быть пусты)', async ({ page }) => {
  await login(page, USERS.admin)
  const errors = new ErrorLogPage(page)
  await errors.open()
  await expect(errors.panel).toBeVisible()
  await expect(errors.delivery).toBeVisible()
  await expect(errors.delivery).toContainText('Сбои доставки')
})
