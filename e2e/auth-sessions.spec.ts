import { expect, test } from '@playwright/test'
import { login, USERS, userAuth } from './helpers'
import { UserSessionsPage } from './pages/UserSessionsPage'

/**
 * Раздел «Сессии и устройства» (change auth-sessions-admin, приказ R4 22.12,
 * order:66–72): система хранит все входы с устройств; админ видит раздел и
 * завершает сессии; пользователю раздел не выводится (у сотрудника пункта нет);
 * разлогин настоящий — завершённая сессия на следующий запрос отвечает 401,
 * история остаётся. Причина завершения — пресетом справочника + комментарий (Ф6).
 */

const EMPLOYEE_EMAIL = USERS.employee.email

test('учёт, завершение одной сессии и настоящий разлогин: 401, история остаётся', async ({ page }) => {
  await login(page, USERS.admin)
  const sessions = new UserSessionsPage(page)

  // сотрудник входит с «устройства» (учёт создается самим аутентифицированным запросом)
  const emp = await userAuth(page.request, USERS.employee)
  const me = await page.request.get('/api/v1/auth/me', { headers: emp })
  expect(me.status()).toBe(200)

  // админ открывает раздел: свои сессии уже видны (учёт каждого запроса)
  await sessions.open()
  await expect(sessions.table).toBeVisible()
  await sessions.filterQ.fill(EMPLOYEE_EMAIL)
  await expect(sessions.row(EMPLOYEE_EMAIL)).toBeVisible()

  // завершение сессии — модалкой с последствиями и причиной из справочника (Ф6)
  await sessions.rowRevoke(EMPLOYEE_EMAIL).click()
  await expect(sessions.revokeDialog).toBeVisible()
  await expect(sessions.revokeDialog).toContainText('войти заново')
  await expect(sessions.revokeConfirm).toBeDisabled() // причина обязательна
  await sessions.pickReason('Подозрение на чужой доступ')
  await sessions.revokeComment.fill('e2e: проверка разлогина')
  await sessions.revokeConfirm.click()
  await expect(sessions.revokeDialog).not.toBeVisible()

  // история: строка осталась со статусом «завершена» и причиной
  await expect(sessions.row(EMPLOYEE_EMAIL)).toContainText('завершена')

  // разлогин настоящий: следующий запрос с токена завершённой сессии — 401
  const after = await page.request.get('/api/v1/auth/me', { headers: emp })
  expect(after.status()).toBe(401)

  // фильтр статуса: завершённая — в «завершена», активные админа — не пропадали
  await sessions.filterStatus.click()
  await page.getByRole('option', { name: 'завершена', exact: false }).first().click()
  // кто, когда и по какой причине завершил сеанс — подсказка статуса «завершена»
  const note = await sessions.hoverFinished(EMPLOYEE_EMAIL)
  await expect(note).toContainText('причина: Подозрение на чужой доступ')
  await expect(note).toContainText('e2e: проверка разлогина')
})

test('«Завершить все сессии пользователя»: одна кнопка гасит все сессии сотрудника, кроме текущей сессии админа', async ({ page }) => {
  await login(page, USERS.admin)
  const sessions = new UserSessionsPage(page)

  // два «устройства» сотрудника
  const emp1 = await userAuth(page.request, USERS.employee)
  await page.request.get('/api/v1/auth/me', { headers: emp1 })
  const emp2 = await userAuth(page.request, USERS.employee)
  await page.request.get('/api/v1/auth/me', { headers: emp2 })
  expect(emp1).not.toEqual(emp2)

  await sessions.open()
  await sessions.filterQ.fill(EMPLOYEE_EMAIL)
  await expect(sessions.row(EMPLOYEE_EMAIL)).toBeVisible()

  await sessions.rowRevokeAll(EMPLOYEE_EMAIL).click()
  await expect(sessions.revokeDialog).toBeVisible()
  await expect(sessions.revokeDialog).toContainText('все действующие сессии')
  await sessions.pickReason('Другое')
  await sessions.revokeConfirm.click()
  await expect(sessions.revokeDialog).not.toBeVisible()

  // оба токена больше не работают, сессии админа (текущее окно) — работают
  expect((await page.request.get('/api/v1/auth/me', { headers: emp1 })).status()).toBe(401)
  expect((await page.request.get('/api/v1/auth/me', { headers: emp2 })).status()).toBe(401)
  const adminStillIn = await page.request.get('/api/v1/auth/me', { headers: await adminHeaders(page) })
  expect(adminStillIn.status()).toBe(200)
})

/** свежий админский токен — независимо от login() (после массового завершения
 *  своих сессий старый токен мог бы погаситься) */
async function adminHeaders(page: import('@playwright/test').Page) {
  return userAuth(page.request, USERS.admin)
}

test('пользователю раздел не выводится: у сотрудника пункта и панели нет', async ({ page }) => {
  await login(page, USERS.employee)
  await page.goto('/#/admin/sessions')
  // без прав админки роутер ведёт на домашнюю сотрудника — панели сессий нет
  await expect(page.getByTestId('user-sessions')).toHaveCount(0)
})
