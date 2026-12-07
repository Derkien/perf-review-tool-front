import { expect, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'
import { adminAuth, employeeId, login, resetFreshSessions, userAuth, USERS } from './helpers'
import { ReassessmentPage } from './pages/ReassessmentPage'

/**
 * Массовый запуск = n единичных (заказчик, 07.12): назначенный без права разметки —
 * не исполнитель. Предпросмотр называет его по имени рядом с причиной «нет
 * назначенного ответственного по типу» — та же расшифровка, что в отказе
 * одиночного запуска. Оба оценщика soft демо-мира входят с ролью «сотрудник»
 * (права разметки нет); их роли возвращаются в finally — мир не мусорим.
 */
const ASSESSORS = [
  { email: 'kovalev_t_p@itgri.ru', role: 'line-manager', name: 'Ковалёв Тимур' },
  { email: 'loginov_p_a@itgri.ru', role: 'line-manager', name: 'Логинов Пётр' },
]
// soft-оценку ему обеспечивали только эти двое; сессий у него нет — спек сам
// готовит мир (открытая сессия отсеивает раньше нехватки исполнителя)
const SUBJECT = { email: 'backendov_b_b@itgri.ru', name: 'Бэкендов Борис' }

/** роль учётной записи синхронизируется первым же запросом с dev-токеном */
async function enterAs(r: APIRequestContext, user: { email: string; role: string }) {
  const resp = await r.get('/api/v1/auth/me', { headers: await userAuth(r, user) })
  expect(resp.status(), `вход ${user.email}: ${await resp.text()}`).toBe(200)
}

test('предпросмотр массового запуска называет назначенных без права рядом с причиной', async ({ page, request }) => {
  const auth = await adminAuth(request)
  await resetFreshSessions(request, auth, await employeeId(request, SUBJECT.email))
  try {
    for (const a of ASSESSORS) await enterAs(request, { email: a.email, role: 'employee' })

    await login(page, USERS.admin)
    const reassessment = new ReassessmentPage(page)
    await reassessment.open()
    await reassessment.selectEmployee(SUBJECT.name)
    await reassessment.preview()
    await expect(reassessment.previewBlock).toContainText('Предпросмотр: 1 в выборке')
    await expect(reassessment.previewBlock).toContainText('нет назначенного ответственного по типу')
    const detail = reassessment.previewBlock.getByTestId('preview-no-assessor')
    await expect(detail).toContainText('назначенные не могут оценивать')
    await expect(detail).toContainText(`${SUBJECT.name} — `)
    await expect(detail).toContainText(
      `soft: ${ASSESSORS[0].name} (без права разметки), ${ASSESSORS[1].name} (без права разметки)`)
    await page.screenshot({
      animations: 'disabled', path: 'e2e/screenshots/reassessment/08-preview-no-assessor.png',
    })
  } finally {
    for (const a of ASSESSORS) await enterAs(request, a)
  }
})
