import { expect, test } from '@playwright/test'
import { adminAuth, employeeId, login, resetFreshSessions, sessions, userAuth } from './helpers'
import { confirmSide, markAll } from './helpers'
import { AssessmentsHubPage } from './pages/AssessmentsHubPage'

/**
 * Хаб «Оценки» после правок 23.11: утверждение — строкой «Утверждение сессии»
 * в «Требует действия» одной таблицы, утверждающий действует из хаба
 * («Утвердить», «Вернуть на доработку»). Состояния заданий (неактивное ждёт
 * условия без действий) — в начале assignments.spec.ts: там мир сида ещё не
 * изменён и задания оценки Логинова ждут селф-ревью.
 * Подтверждение стороны (helpers.confirmSide) комментирует каждый этап —
 * комментарий обязателен к завершению (change 3 v5).
 */
const BACKENDOV = { email: 'backendov_b_b@itgri.ru', role: 'employee' }
const GRITSENKO = { email: 'gritsenko_o_v@itgri.ru', role: 'functional-manager' } // hard
// change assessment-session-responsibles: работает действующий стороны — по
// сид-реестру soft это Ковалёв (Логинов — запасной, заданий и права у него нет)
const KOVALEV = { email: 'kovalev_t_p@itgri.ru', role: 'line-manager' } // acting soft
const HEAD = { email: 'samorodskiy_i_v@itgri.ru', role: 'functional-manager' } // утверждающий

test.describe('Хаб «Оценки»: утверждение из хаба (23.11)', () => {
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
      await markAll(request, KOVALEV, backendov, sessionId, ['soft'], 'manager')
    }
    const confirmAll = async () => {
      expect(await confirmSide(request, BACKENDOV, backendov, sessionId, 'self')).toBe(200)
      expect(await confirmSide(request, GRITSENKO, backendov, sessionId, 'manager', 'hard')).toBe(200)
      expect(await confirmSide(request, KOVALEV, backendov, sessionId, 'manager', 'soft')).toBe(200)
    }
    await fillAllSides()
    await confirmAll()

    // утверждающему сессия пришла строкой «Утверждение сессии» — с номером сессии;
    // активного задания по Бэкендову нет: стороны подтверждены, строка в разделе одна
    await login(page, HEAD)
    const hub = new AssessmentsHubPage(page)
    await hub.open()
    const row = hub.approvalRow('Бэкендов')
    await expect(row).toBeVisible()
    await expect(row).toContainText(`сессия #${sessionId}`)
    // строк заданий по Бэкендову — одна; анкета подчинённого (change
    // self-review-acceptance: руководитель с подчинёнными видит её в этом же разделе)
    // в счёт не входит
    await expect(hub.table.getByRole('row').filter({ hasText: 'Бэкендов' })
      .filter({ hasNotText: 'Анкета сотрудника' })).toHaveCount(1)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/hub/02-approval-queue.png', fullPage: true })

    // вернуть на доработку: самооценку и soft (hard остаётся подтверждённой)
    await row.getByRole('button', { name: `Вернуть на доработку сессию #${sessionId}` }).click()
    const dialog = page.getByTestId('return-dialog')
    await expect(dialog).toBeVisible()
    await dialog.locator('[data-testid="return-side-manager-hard"]').click()  // снять выбор
    await dialog.locator('textarea').fill('Уточните самооценку и soft')
    await dialog.getByTestId('return-confirm').click()
    await expect(page.getByText('Сессия возвращена на доработку')).toBeVisible()
    await expect(hub.approvalRow('Бэкендов')).toHaveCount(0)  // сессия снова в работе
    let side = (await sessions(request, auth, backendov)).find((s) => s.id === sessionId)!
    const statusOf = (role: string, typeCode: string | null) =>
      (side.sides as { role: string; type_code: string | null; status: string }[])
        .find((s) => s.role === role && s.type_code === typeCode)!.status
    expect(side.status).toBe('open')
    expect(statusOf('self', null)).toBe('draft')
    expect(statusOf('manager', 'soft')).toBe('draft')
    expect(statusOf('manager', 'hard')).toBe('submitted')

    // исполнитель видит «возвращена» и завершает снова (API) → «Утвердить» из хаба
    expect(await confirmSide(request, BACKENDOV, backendov, sessionId, 'self')).toBe(200)
    expect(await confirmSide(request, KOVALEV, backendov, sessionId, 'manager', 'soft')).toBe(200)
    await page.reload()
    await row.getByRole('button', { name: `Утвердить сессию #${sessionId}` }).click()
    // подтверждение модалкой с объектом действия
    const confirm = page.getByRole('dialog')
    await expect(confirm).toContainText('Кого: Бэкендов Борис')
    await confirm.getByRole('button', { name: 'Утвердить', exact: true }).click()
    await expect(page.getByText('Сессия утверждена')).toBeVisible()
    await expect(hub.approvalRow('Бэкендов')).toHaveCount(0)
    side = (await sessions(request, auth, backendov)).find((s) => s.id === sessionId)!
    expect(side.status).toBe('approved')
  })
})
