import { expect, test } from '@playwright/test'
import { activeSoftMatrix, adminAuth, employeeId, login, resetFreshSessions, setSoftRegistry,
         syncRole, USERS } from './helpers'
import { AssessorsPage } from './pages/AssessorsPage'
import { SchemasPage } from './pages/SchemasPage'

/**
 * Вкладка «Оценивающие» (change competency-wave-followups): перечень назначений
 * «сотрудник × версия × тип», плашки-счётчики как в данных сервера, фильтр по
 * оценивающему, действие строки — реестр версии на нужном типе, ссылка «открытых
 * сессий» — реестр сессий по версии. Мир готовит себе сам (назначенный без права
 * роли, открытая сессия по версии), реестр и роль возвращает в finally.
 * Кадры — e2e/screenshots/assessors/.
 */
const KOVALEV = { email: 'kovalev_t_p@itgri.ru', role: 'line-manager' }
const SHOTS = 'e2e/screenshots/assessors'

type RegistryRow = { employee_id: number; matrix_id: number; type_code: string; version: number
                     open_sessions: number; status: string }

test('«Оценивающие»: счётчики правдивы, фильтр по сотруднику, строка ведёт в реестр версии на типе', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const matrixId = await activeSoftMatrix(request, auth)
  const kovalev = await employeeId(request, KOVALEV.email)
  const loginov = await employeeId(request, 'loginov_p_a@itgri.ru')
  const backendov = await employeeId(request, 'backendov_b_b@itgri.ru')
  const registry = async (params: string) => (await (await request.get(
    `/api/v1/admin/competency-assessors${params}`, { headers: auth })).json()) as
    { total: number; items: RegistryRow[]
      counts: { needs_replacement: number; no_right: number; with_open: number } }
  // мир: Ковалёв назначен, но учётка без права роли; по версии открыта сессия
  await syncRole(request, KOVALEV)
  await setSoftRegistry(request, auth, matrixId, [kovalev, loginov])
  await syncRole(request, { email: KOVALEV.email, role: 'employee' })
  await resetFreshSessions(request, auth, backendov)
  const launched = await request.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: backendov, goal: 'regular', reason: 'e2e: оценивающие' } })
  expect(launched.status(), await launched.text()).toBe(201)
  try {
    const kovalevRows = (await registry(`?employee_id=${kovalev}`)).items
    const softRow = kovalevRows.find((r) => r.matrix_id === matrixId)!
    // открытые сессии считаются по версии (в мире сида свои) — не меньше запущенной
    expect(softRow, 'назначенный без права роли — строка перечня').toMatchObject(
      { type_code: 'soft', status: 'no_right' })
    expect(softRow.open_sessions, 'открытая сессия по версии учтена').toBeGreaterThan(0)
    const counts = (await registry('')).counts

    await login(page, USERS.admin)
    const assessors = new AssessorsPage(page)
    await assessors.open()
    // пункт меню — в группе «Компетенции», за тем же правом, что реестр ответственных
    await expect(page.getByRole('treeitem', { name: 'Оценивающие', exact: true })).toBeVisible()
    // плашки — те же числа, что в данных сервера
    await expect(assessors.chip('needs_replacement')).toHaveText(`Требует замены · ${counts.needs_replacement}`)
    await expect(assessors.chip('no_right')).toHaveText(`Без права разметки · ${counts.no_right}`)
    await expect(assessors.chip('with-open')).toHaveText(`Есть открытые сессии · ${counts.with_open}`)

    // фильтр по оценивающему: строки только его; статус и роль — как назначено
    const filtered = page.waitForResponse((r) => r.url().includes('/admin/competency-assessors')
      && r.url().includes(`employee_id=${kovalev}`))
    await assessors.filterEmployee('Ковалёв Тимур')
    expect((await (await filtered).json() as { total: number }).total).toBe(kovalevRows.length)
    await expect(assessors.rows()).toHaveCount(kovalevRows.length)
    for (const row of await assessors.rows().all()) await expect(row).toContainText('Ковалёв Тимур')
    await expect(assessors.row('Ковалёв Тимур', softRow.version)).toContainText('soft')
    await expect(assessors.row('Ковалёв Тимур', softRow.version)).toContainText('линейный руководитель')
    await expect(assessors.status(kovalev, matrixId)).toHaveText('нет права разметки')
    await expect(assessors.openSessionsLink('Ковалёв Тимур', softRow.version))
      .toHaveText(String(softRow.open_sessions))
    await page.screenshot({ animations: 'disabled', path: `${SHOTS}/01-filtered.png`, fullPage: true })

    // действие строки → карточка версии, реестр открыт на типе назначения
    await assessors.registryAction(kovalev, matrixId).click()
    await expect(page).toHaveURL(new RegExp(`#/admin/schemas/${matrixId}\\?registry=${matrixId}&type=soft$`))
    const schemas = new SchemasPage(page)
    await schemas.assessorsDialog.waitFor()
    await expect(schemas.assessorsDialog.getByTestId('assessors-type')).toContainText('soft')
    await expect(schemas.assessorRow('Ковалёв Тимур')).toContainText('нет права')
    await page.screenshot({ animations: 'disabled', path: `${SHOTS}/02-registry.png` })

    // ссылка «открытых сессий» → реестр сессий, суженный до версии
    const loginovRow = (await registry(`?employee_id=${loginov}`)).items.find((r) => r.matrix_id === matrixId)!
    await assessors.open()
    await assessors.filterEmployee('Логинов Пётр')
    await expect(assessors.openSessionsLink('Логинов Пётр', loginovRow.version))
      .toHaveText(String(loginovRow.open_sessions))
    // ссылка расходуется (правило реестра сессий): фильтры версии и статуса берутся
    // из адреса один раз, адрес очищается — проверяем ушедший запрос
    const byVersion = page.waitForResponse((r) => r.request().method() === 'GET'
      && r.url().includes('/admin/competency-sessions?')
      && r.url().includes(`matrix_id=${matrixId}`) && r.url().includes('status=open'))
    await assessors.openSessionsLink('Логинов Пётр', loginovRow.version).click()
    expect((await byVersion).status()).toBe(200)
    await expect(page).toHaveURL(/#\/admin\/assessment-sessions$/)
    await expect(page.getByTestId('assessment-sessions')).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: `${SHOTS}/03-sessions.png`, fullPage: true })
  } finally {
    await syncRole(request, KOVALEV)
    await setSoftRegistry(request, auth, matrixId, [kovalev, loginov])
  }
})
