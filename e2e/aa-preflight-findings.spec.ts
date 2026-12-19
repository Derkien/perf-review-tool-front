import { expect, test } from '@playwright/test'
import { adminAuth, employeeId, login, USERS } from './helpers'
import { CycleDashboardPage } from './pages/CycleDashboardPage'

type StaleVersion = { matrix_id: number; type_code: string; role: string
                      version: number; status: string }
type PreflightRow = { employee_id: number; name: string; suggested: string
                      open_sessions: { session_id: number; stale_versions: StaleVersion[]
                                      urgent: boolean }[]
                      duplicates_outside_cycle: number }

/**
 * Находки preflight на девственном демо-мире (change competency-wave-followups):
 * у участника с хвостом по устаревшей версии отчёт называет устаревшие версии
 * снапшота поимённо (тип · роль · номер, «завершить как можно скорее»), дубли —
 * открытые задания вне цикла — отдельной находкой с количеством.
 *
 * Идёт ПЕРВОЙ в своём стеке (префикс «aa-»; порядок спек внутри стека алфавитный —
 * тот же контракт раннера, на котором стоят «zz-…»): сид открывает Ванкову сессию на
 * hard v1 до активации v2, а прочие спеки сносят сессии сотрудников
 * (resetFreshSessions). Ничего не мутирует: отчёт закрывается без старта.
 * Кадры — e2e/screenshots/preflight/.
 */
test('preflight: хвост по устаревшей версии назван поимённо, дубли вне цикла — отдельной находкой', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const cycles = (await (await request.get('/api/v1/reviews/cycles', { headers: auth })).json()) as
    { id: number; stage: string }[]
  const cycleId = cycles.find((c) => c.stage === 'preparation')!.id
  const vankov = await employeeId(request, 'cto_v@itgri.ru')
  const report = (await (await request.get(`/api/v1/admin/cycles/${cycleId}/competency-preflight`,
    { headers: auth })).json()) as { rows: PreflightRow[] }
  const row = report.rows.find((r) => r.employee_id === vankov)!
  // мир сида: у Ванкова одна открытая сессия, её снапшот — устаревшая hard v1
  expect(row.open_sessions, 'хвост Ванкова из сида на месте (спека идёт первой в стеке)')
    .toHaveLength(1)
  const tail = row.open_sessions[0]!
  expect(tail.stale_versions).toEqual([
    expect.objectContaining({ type_code: 'hard', role: 'functional-manager',
                              version: 1, status: 'deprecated' })])
  expect(tail.urgent).toBe(true)
  // задания сессии запущены вне цикла — дубли; предложение — оповестить о хвосте
  expect(row.duplicates_outside_cycle).toBeGreaterThan(0)
  expect(row.suggested).toBe('notify')

  await login(page, USERS.admin)
  const dashboard = new CycleDashboardPage(page)
  await dashboard.open(/Тестовый цикл · preparation/)
  await dashboard.openPreflight()
  const rowLoc = dashboard.row(vankov)
  await expect(rowLoc).toContainText('Ванков Сергей')
  await expect(dashboard.staleVersions(tail.session_id))
    .toContainText('hard · функциональный руководитель · v1')
  await expect(rowLoc.getByTestId('tail-urgent-hint')).toHaveText('завершить как можно скорее')
  await expect(rowLoc.getByTestId('duplicates-outside-cycle'))
    .toHaveText(`дублей вне цикла: ${row.duplicates_outside_cycle}`)
  // решение по умолчанию — «Оповестить»: запуск при открытой сессии не предлагают
  await expect(dashboard.dialog.getByTestId(`preflight-decision-${vankov}`))
    .toContainText('Оповестить')
  await expect(dashboard.dialog.getByTestId(`preflight-decision-${vankov}`)).not.toContainText('Запустить')
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/preflight/00-findings.png',
                          fullPage: true })

  // без старта: цикл остался в подготовке, сессия-хвост не тронута
  await dashboard.closePreflight()
  const after = (await (await request.get('/api/v1/reviews/cycles', { headers: auth })).json()) as
    { id: number; stage: string }[]
  expect(after.find((c) => c.id === cycleId)!.stage).toBe('preparation')
  const sessions = (await (await request.get(
    `/api/v1/competencies/employees/${vankov}/assessment-sessions`, { headers: auth })).json()) as
    { id: number; status: string }[]
  expect(sessions.find((s) => s.id === tail.session_id)!.status).toBe('open')
})
