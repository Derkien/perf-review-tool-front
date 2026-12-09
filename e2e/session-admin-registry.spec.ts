import { test, expect, type APIRequestContext } from '@playwright/test'
import { adminAuth, employeeId, login, resetFreshSessions, sessions, USERS } from './helpers'
import { AssessmentSessionsPage } from './pages/AssessmentSessionsPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'

/**
 * Реестр сессий администратора (change assessment-session-admin-registry).
 * Сцена приёмки 09.12: ошибочная сессия останавливается с причиной — точечно
 * из реестра, массово с изъятием результатов; матрица показывает «что будет».
 * Мир — сид scripts/seed_demo.py: Дзюба (dziuba_v_s@itgri.ru, employee).
 */

const SHOTS = 'e2e/screenshots/session-admin-registry'
const DZIUBA_EMAIL = 'dziuba_v_s@itgri.ru'
const ANNUL_REASON = 'e2e: схема разметки изменилась, результат недействителен'

let DZIUBA = 0

test.beforeAll(async ({ request }) => {
  DZIUBA = await employeeId(request, DZIUBA_EMAIL)
})

/** свежая открытая сессия Дзюбы */
async function freshSession(r: APIRequestContext): Promise<number> {
  const auth = await adminAuth(r)
  await resetFreshSessions(r, auth, DZIUBA)
  const resp = await r.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: DZIUBA, goal: 'regular', reason: 'e2e: реестр' },
  })
  expect(resp.status(), `запуск сессии: ${await resp.text()}`).toBe(201)
  return ((await resp.json()) as { id: number }).id
}

/** завершённая сессия с результатом: свежезапущенную закрывает админ (prименён результат) */
async function completedSession(r: APIRequestContext): Promise<number> {
  const sessionId = await freshSession(r)
  const resp = await r.patch(`/api/v1/competencies/assessment-sessions/${sessionId}/close`, {
    headers: await adminAuth(r),
  })
  expect(resp.status(), `закрытие сессии: ${await resp.text()}`).toBe(200)
  expect(await sessionStatus(r, sessionId)).toBe('completed')
  return sessionId
}

async function sessionStatus(r: APIRequestContext, sessionId: number): Promise<string | undefined> {
  return (await sessions(r, await adminAuth(r), DZIUBA)).find((s) => s.id === sessionId)?.status
}

test('матрица переходов показывает, куда ведёт аннулирование из активных состояний', async ({ page }) => {
  await login(page, USERS.admin)
  const sessionsPage = new AssessmentSessionsPage(page)
  await sessionsPage.openMatrix()

  const annulRow = sessionsPage.workflowRow('annul')
  await expect(annulRow).toContainText('Аннулировать сессию')
  await expect(annulRow.getByText('→ аннулирована')).toHaveCount(2)
  // строка «аннулировать результаты» — из трёх состояний с результатом
  const resultsRow = sessionsPage.workflowRow('annul_results')
  await expect(resultsRow.getByText('→ аннулирована')).toHaveCount(3)
  await expect(resultsRow.getByText('без смены')).toHaveCount(0)
  // подробности перехода в раскрытии строки
  await annulRow.locator('.p-datatable-row-toggle-button').click()
  await expect(page.getByText(/причина обязательна/i).first()).toBeVisible()
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/01-workflow-matrix.png`, fullPage: true })
})

test('аннулирование активной сессии из реестра: причина обязательна, «аннулирована» в реестре и в карточке', async ({ page, request }) => {
  const sessionId = await freshSession(request)

  await login(page, USERS.admin)
  const sessionsPage = new AssessmentSessionsPage(page)
  await sessionsPage.open()
  await sessionsPage.searchQ('Дзюба')
  const row = sessionsPage.row(`#${sessionId}`)
  await expect(row).toBeVisible()
  await expect(sessionsPage.sessionStatus(sessionId)).toHaveText('в работе')

  await sessionsPage.rowAnnul(sessionId).click()
  await sessionsPage.openAnnulDialog()
  // состав до нажатия: имена из превью; кнопка недоступна без причины
  await expect(sessionsPage.annulWho).toContainText('Дзюба')
  await expect(sessionsPage.annulConfirm).toBeDisabled()
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/02-annul-dialog.png` })
  await sessionsPage.annulReason.fill(ANNUL_REASON)
  await sessionsPage.annulConfirm.click()
  await expect(page.getByText(/Аннулировано: 1 · пропущено: 0/)).toBeVisible()
  await expect(sessionsPage.sessionStatus(sessionId)).toHaveText('аннулирована')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/03-annulled-row.png` })

  // карточка: активной сессии нет, в истории — «аннулирована»
  const card = new EmployeeCardPage(page)
  await card.open(DZIUBA)
  await expect(page.getByText('Сессии ассесмента нет')).toBeVisible()
  await expect(card.historyRow(`#${sessionId}`)).toContainText('аннулирована')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/04-card-annulled.png`, fullPage: true })
  expect(await sessionStatus(request, sessionId)).toBe('annulled')
})

test('аннулирование результатов: массовое действие по выбранной завершённой сессии — галочка и повторное подтверждение', async ({ page, request }) => {
  const sessionId = await completedSession(request)

  await login(page, USERS.admin)
  const sessionsPage = new AssessmentSessionsPage(page)
  await sessionsPage.open()
  await sessionsPage.searchQ('Дзюба')
  await expect(sessionsPage.row(`#${sessionId}`)).toBeVisible()
  await sessionsPage.checkRow(sessionId)
  await sessionsPage.bulkAnnul.click()
  await sessionsPage.openAnnulDialog()
  // предупреждение о результатах, галочка снята по умолчанию
  await expect(sessionsPage.annulResultsWarn).toBeVisible()
  await expect(sessionsPage.annulWithResults.locator('input')).not.toBeChecked()

  // причина есть, но без галочки кнопка недоступна (в выборке одни результаты)
  await sessionsPage.annulReason.fill(ANNUL_REASON)
  await expect(sessionsPage.annulConfirm).toBeDisabled()
  await sessionsPage.annulWithResults.click()
  await expect(sessionsPage.annulWithResults.locator('input')).toBeChecked()
  await expect(sessionsPage.annulConfirm).toBeEnabled()
  await sessionsPage.annulConfirm.click()

  // повторное подтверждение изъятия результатов (useAppConfirm — отдельная модалка)
  const confirmDialog = page.getByRole('dialog')
    .filter({ hasText: 'Точно аннулировать результаты?' })
  await expect(confirmDialog).toBeVisible()
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/05-results-confirm.png` })
  await page.getByRole('button', { name: 'Аннулировать результаты' }).click()
  await expect(page.getByText(/Аннулировано: 1 · пропущено: 0/)).toBeVisible()
  await expect(sessionsPage.sessionStatus(sessionId)).toHaveText('аннулирована')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/06-results-annulled.png` })
  expect(await sessionStatus(request, sessionId)).toBe('annulled')
})
