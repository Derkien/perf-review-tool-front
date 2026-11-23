import { expect, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'
import { adminAuth, employeeId, login, resetFreshSessions, sessions, userAuth } from './helpers'
import { AssessmentsHubPage } from './pages/AssessmentsHubPage'

/**
 * Хаб «Оценки» после правок 23.11: очередь «На утверждении» — утверждающий
 * действует из хаба («Утвердить», «Вернуть на доработку»). Состояния заданий
 * (неактивное ждёт условия без действий) — в начале assignments.spec.ts: там
 * мир сида ещё не изменён и пайр-задания Логинова ждут селф-ревью.
 */
const BACKENDOV = { email: 'backendov_b_b@itgri.ru', role: 'employee' }
const GRITSENKO = { email: 'gritsenko_o_v@itgri.ru', role: 'functional-manager' } // hard
const LOGINOV = { email: 'loginov_p_a@itgri.ru', role: 'line-manager' } // soft
const HEAD = { email: 'samorodskiy_i_v@itgri.ru', role: 'functional-manager' } // утверждающий

/** Подтвердить сторону исполнителем (API): полнота обязательна. */
async function confirmSide(r: APIRequestContext, who: { email: string; role: string },
                           sessionId: number, role: 'self' | 'manager', typeCode: string | null) {
  const resp = await r.post(`/api/v1/competencies/assessment-sessions/${sessionId}/confirm`, {
    headers: await userAuth(r, who), data: { role, type_code: typeCode } })
  expect(resp.status(), `confirm ${role}/${typeCode}`).toBe(200)
}

/** Разметить все пункты типов исполнителем (API) — предзаполнение уровнем грейда. */
async function markAll(r: APIRequestContext, who: { email: string; role: string },
                       employeeId: number, sessionId: number, types: string[],
                       kind: 'self' | 'manager') {
  const headers = await userAuth(r, who)
  const grade = ((await (await r.get(`/api/v1/staff/employees/${employeeId}`, { headers })).json()) as { grade: string }).grade
  for (const type of types) {
    const rows = (await (await r.get(`/api/v1/competencies/employees/${employeeId}/matrix`,
      { headers, params: { type_code: type } })).json()) as { item_id: number }[]
    for (const row of rows) {
      const mark = await r.post('/api/v1/competencies/marks', { headers, data: {
        employee_id: employeeId, item_id: row.item_id, level: grade, session_id: sessionId,
        assessed_on: new Date().toISOString().slice(0, 10), assessor_kind: kind } })
      expect(mark.status()).toBeLessThan(300)
    }
  }
}

test.describe('Хаб «Оценки»: состояния заданий и утверждение (23.11)', () => {
  test('утверждающий действует из хаба: вернуть на доработку выбранные стороны, затем утвердить', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const backendov = await employeeId(request, BACKENDOV.email)
    await resetFreshSessions(request, auth, backendov)
    const headId = ((await (await request.get('/api/v1/auth/me',
      { headers: await userAuth(request, HEAD) })).json()) as { id: number }).id
    const launched = await request.post('/api/v1/competencies/assessment-sessions', {
      headers: auth, data: { employee_id: backendov, goal: 'regular', reason: 'e2e: хаб',
                             approver_user_id: headId } })
    expect(launched.status()).toBe(201)
    const sessionId = (await launched.json() as { id: number }).id
    const fillAllSides = async () => {
      await markAll(request, BACKENDOV, backendov, sessionId, ['hard', 'soft'], 'self')
      await markAll(request, GRITSENKO, backendov, sessionId, ['hard'], 'manager')
      await markAll(request, LOGINOV, backendov, sessionId, ['soft'], 'manager')
    }
    const confirmAll = async () => {
      await confirmSide(request, BACKENDOV, sessionId, 'self', null)
      await confirmSide(request, GRITSENKO, sessionId, 'manager', 'hard')
      await confirmSide(request, LOGINOV, sessionId, 'manager', 'soft')
    }
    await fillAllSides()
    await confirmAll()

    // утверждающему сессия пришла в «Оценки» — без задания вручную и без карточки
    await login(page, HEAD)
    const hub = new AssessmentsHubPage(page)
    await hub.open()
    const row = hub.approvalTable.locator('tr').filter({ hasText: 'Бэкендов' })
    await expect(row).toBeVisible()
    await expect(row.getByTestId('state-active')).toHaveCount(0) // в списке заданий не дублируется
    await page.screenshot({ path: 'e2e/screenshots/hub/02-approval-queue.png', fullPage: true })

    // вернуть на доработку: самооценку и soft (hard остаётся подтверждённой)
    await row.getByRole('button', { name: `Вернуть на доработку сессию #${sessionId}` }).click()
    const dialog = page.getByTestId('return-dialog')
    await expect(dialog).toBeVisible()
    await dialog.locator('[data-testid="return-side-manager-hard"]').click()  // снять выбор
    await dialog.locator('textarea').fill('Уточните самооценку и soft')
    await dialog.getByTestId('return-confirm').click()
    await expect(page.getByText('Сессия возвращена на доработку')).toBeVisible()
    await expect(hub.approvalTable).toHaveCount(0)  // сессия снова в работе
    let side = (await sessions(request, auth, backendov)).find((s) => s.id === sessionId)!
    const statusOf = (role: string, typeCode: string | null) =>
      (side.sides as { role: string; type_code: string | null; status: string }[])
        .find((s) => s.role === role && s.type_code === typeCode)!.status
    expect(side.status).toBe('open')
    expect(statusOf('self', null)).toBe('draft')
    expect(statusOf('manager', 'soft')).toBe('draft')
    expect(statusOf('manager', 'hard')).toBe('submitted')

    // исполнитель видит «возвращена» и завершает снова (API) → «Утвердить» из хаба
    await confirmSide(request, BACKENDOV, sessionId, 'self', null)
    await confirmSide(request, LOGINOV, sessionId, 'manager', 'soft')
    await page.reload()
    await row.getByRole('button', { name: `Утвердить сессию #${sessionId}` }).click()
    // подтверждение модалкой с объектом действия
    const confirm = page.getByRole('dialog')
    await expect(confirm).toContainText('Кого: Бэкендов Борис')
    await confirm.getByRole('button', { name: 'Утвердить', exact: true }).click()
    await expect(page.getByText('Сессия утверждена')).toBeVisible()
    await expect(hub.approvalTable).toHaveCount(0)
    side = (await sessions(request, auth, backendov)).find((s) => s.id === sessionId)!
    expect(side.status).toBe('approved')
  })
})
