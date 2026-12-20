import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { login, USERS } from './helpers'
import { ErrorLogPage } from './pages/ErrorLogPage'

/**
 * Раздел «Журнал ошибок» (openspec error-journal, приёмка 20.12): ошибка запроса
 * (несуществующая карточка сотрудника → 404) попадает в журнал и ПЕРЕЖИВАЕТ обновление
 * страницы (localStorage, 48 часов); счётчик у кнопки шапки; вкладка «Сбои доставки»
 * у держателя права ROLE_R_DELIVERY_LOG — журнал рассылки с фильтром «не отправлено»,
 * без права вкладки нет; «Очистить журнал» — с подтверждением.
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

test('держателю права доступна вкладка «Сбои доставки»: адрес ?tab=delivery, журнал рассылки с фильтром «не отправлено»', async ({ page }) => {
  await login(page, USERS.admin)
  const errors = new ErrorLogPage(page)
  await errors.open()

  await expect(errors.tabDelivery).toBeVisible()
  await errors.tabDelivery.click()
  await expect(page).toHaveURL(/tab=delivery/)
  // тот же журнал, что «Лог рассылки», с предустановленным фильтром failed
  // (данные стенда могут быть пусты — каркас таблицы и фильтр проверяем, не строки)
  await expect(errors.outboxTable).toBeVisible()
  await expect(errors.outboxStatusFilter).toContainText('failed')
  // вкладка в адресе: рефреш её сохраняет
  await page.reload()
  await expect(errors.outboxTable).toBeVisible()
  await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/02-delivery-tab.png` })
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

test('без права журнала рассылки вкладки «Сбои доставки» нет и URL чужой вкладки не открывает её', async ({ page }) => {
  await login(page, USERS.employee)
  const errors = new ErrorLogPage(page)

  await page.goto('/#/errors?tab=delivery')
  // раздел остаётся на журнале ошибок: ни вкладки, ни таблицы сбоев
  await expect(errors.table).toBeVisible()
  await expect(errors.tabDelivery).toHaveCount(0)
  await expect(errors.outboxTable).toHaveCount(0)
})
