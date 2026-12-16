import { expect, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'
import { adminAuth, employeeId, login, resetFreshSessions, userAuth, USERS } from './helpers'
import { ReassessmentPage } from './pages/ReassessmentPage'

/**
 * Массовый запуск = n единичных (заказчик, 07.12): назначенный без права разметки —
 * не исполнитель. Шаг «Проверьте список» называет его по имени рядом с причиной
 * пропуска («Нет ответственного…») — та же расшифровка, что в отказе одиночного
 * запуска. Оба оценщика soft демо-мира входят с ролью «сотрудник» (права разметки
 * нет); их роли возвращаются в finally — мир не мусорим.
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

test('мастер запуска называет назначенных без права рядом с причиной пропуска', async ({ page, request }) => {
  const auth = await adminAuth(request)
  await resetFreshSessions(request, auth, await employeeId(request, SUBJECT.email))
  try {
    for (const a of ASSESSORS) await enterAs(request, { email: a.email, role: 'employee' })

    await login(page, USERS.admin)
    const launches = new ReassessmentPage(page)
    await launches.openWizard()
    // выборку задаёт фильтр группы, поиск по фамилии её сужает (контракт выборки)
    await launches.selectGroup('backend')
    await launches.search(SUBJECT.name.split(' ')[0]!)
    await launches.show()
    const row = launches.wizardRow(SUBJECT.name)
    await expect(row).toBeVisible()
    // пропущен целиком: причина блокировки, «Исключить» нет (не включён), «Запустить» недоступна
    await expect(row).toContainText('Нет ответственного')
    await expect(row.getByRole('button', { name: 'Исключить', exact: true })).toHaveCount(0)
    await expect(page.getByTestId('wizard-launch-count')).toHaveText('0')
    await expect(page.getByTestId('btn-launch')).toBeDisabled()
    // назначенные без права — поимённо рядом с причиной (та же расшифровка, что
    // в отказе одиночного запуска)
    const detail = row.getByTestId('wizard-no-assessor')
    await expect(detail).toContainText('назначенные не могут оценивать')
    await expect(detail).toContainText(
      `soft: ${ASSESSORS[0].name} (без права разметки), ${ASSESSORS[1].name} (без права разметки)`)
    // причина решается в реестре версии схемы — ссылка ведёт туда
    await expect(row.getByTestId('launch-block-assign-soft')).toBeVisible()
    await page.screenshot({
      animations: 'disabled', path: 'e2e/screenshots/reassessment/08-wizard-no-assessor.png',
    })
  } finally {
    for (const a of ASSESSORS) await enterAs(request, a)
  }
})
