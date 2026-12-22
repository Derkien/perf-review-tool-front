import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { login, USERS } from './helpers'
import { ErrorLogPage } from './pages/ErrorLogPage'
import { OutboxPage } from './pages/OutboxPage'

/**
 * Раздел «Журнал ошибок» (openspec error-journal, приёмка 20.12): ошибка запроса
 * (несуществующая карточка сотрудника → 404) попадает в журнал и ПЕРЕЖИВАЕТ обновление
 * страницы (localStorage, 48 часов); счётчик у кнопки шапки; «Очистить журнал» —
 * с подтверждением. Сбои доставки — не здесь, а в «Логе рассылки» админки (приказ 22.12,
 * Н11: «Сбои доставки это наверное больше административная вкладка»): в журнале ошибок
 * одна таблица, без вкладок; адрес ?tab=delivery ничего не открывает.
 * GET /staff/99999999 — чтение, мир стенда не меняет.
 */

const SHOT_DIR = 'e2e/screenshots/error-journal'

test('ошибка запроса попадает в журнал: счётчик → раздел → запись с 404; переживает обновление страницы', async ({ page }) => {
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

  // записи хранятся в localStorage 48 часов — обновление страницы их сохраняет
  await page.reload()
  await expect(errors.table).toBeVisible()
  await expect(errors.row('404')).toContainText('/staff/99999999')
  await expect(errors.headerBadge()).toContainText(/[1-9]/)
})

test('сбои доставки — в «Логе рассылки» админки, не в журнале ошибок: на /errors одна таблица, адрес ?tab=delivery вкладку не открывает', async ({ page }) => {
  await login(page, USERS.admin)
  const errors = new ErrorLogPage(page)

  await page.goto('/#/errors?tab=delivery')
  await expect(errors.table).toBeVisible()
  // вкладок в журнале нет — старый адрес чужой вкладки просто показывает ошибки
  await expect(errors.tabs).toHaveCount(0)
  await expect(errors.outboxTable).toHaveCount(0)

  // один дом сбоев доставки — административный «Лог рассылки» с фильтром по статусу
  const outbox = new OutboxPage(page)
  await outbox.open()
  await expect(outbox.table).toBeVisible()
  // панели разделов админки в DOM одновременно — фильтр ищем в своём разделе
  await expect(outbox.table.getByTestId('filter-status')).toBeVisible()
  await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/02-outbox-admin.png` })
})

test('«Очистить журнал» — подтверждение, после ОК журнал пуст и счётчик погас', async ({ page }) => {
  await login(page, USERS.admin)
  const errors = new ErrorLogPage(page)

  // гарантируем запись в журнале: несуществующая карточка → 404
  const notFound = page.waitForResponse(
    (r) => r.url().includes('/api/v1/staff/employees/99999999') && r.status() === 404)
  await page.goto('/#/staff/99999999')
  expect((await notFound).status()).toBe(404)

  await errors.open()
  await errors.clear.click()
  const confirm = errors.clearConfirm()
  await expect(confirm).toBeVisible()
  await expect(confirm).toContainText('необратимо')
  await confirm.getByRole('button', { name: 'Очистить', exact: true }).click()
  await expect(errors.empty).toBeVisible()
  await expect(errors.headerBadge()).toHaveCount(0)
  await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/03-cleared.png` })
})

test('без админ-прав: в журнале ошибок только ошибки — ни вкладок, ни таблицы рассылки, даже по старому адресу вкладки', async ({ page }) => {
  await login(page, USERS.employee)
  const errors = new ErrorLogPage(page)

  await page.goto('/#/errors?tab=delivery')
  await expect(errors.table).toBeVisible()
  await expect(errors.tabs).toHaveCount(0)
  await expect(errors.outboxTable).toHaveCount(0)
})
