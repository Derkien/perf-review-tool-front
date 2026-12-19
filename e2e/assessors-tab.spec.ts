import { expect, test } from '@playwright/test'
import { activeSoftMatrix, adminAuth, employeeId, login, resetFreshSessions, setRoleAdmin,
         setSoftRegistry, USERS } from './helpers'
import { AssessorsPage } from './pages/AssessorsPage'
import { SchemasPage } from './pages/SchemasPage'

/**
 * Вкладка «Оценивающие» (change competency-wave-followups): перечень назначений
 * «сотрудник × версия × тип», плашки-счётчики как в данных сервера, фильтр по
 * оценивающему, действие строки — реестр версии на нужном типе, ссылка «открытых
 * сессий» — реестр сессий по версии. Мир готовит себе сам (назначенный без права
 * роли, открытая сессия по версии), сессию убирает, роль и реестр возвращает в finally.
 * Кадры — e2e/screenshots/assessors/.
 */
/** Назначенный без права роли — запасной стороны (Логинов): в реестр без права не
 *  добавить (422 — «сначала назначьте роль»), роль снимают после назначения. Запасной
 *  нигде не действующий, поэтому пересчёт сторон чужие сессии не трогает. Роль
 *  действующего (Ковалёва) спека не снимает: пересчёт переводил бы открытые сессии
 *  сида (Дзюба, Ванков) на запасного, и возврат роли действующего не возвращал —
 *  соседи считают действующим Ковалёва (assignments, reconfirmation). Роль меняется
 *  административно (setRoleAdmin): с пересчётом сторон, как кнопка «Роль и доступ». */
const NO_RIGHT = { email: 'loginov_p_a@itgri.ru', name: 'Логинов Пётр', role: 'line-manager' }
const SHOTS = 'e2e/screenshots/assessors'

type RegistryRow = { employee_id: number; matrix_id: number; type_code: string; version: number
                     open_sessions: number; status: string }

test('«Оценивающие»: счётчики правдивы, фильтр по сотруднику, строка ведёт в реестр версии на типе', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const matrixId = await activeSoftMatrix(request, auth)
  const kovalev = await employeeId(request, 'kovalev_t_p@itgri.ru')
  const backendov = await employeeId(request, 'backendov_b_b@itgri.ru')
  const noRight = await employeeId(request, NO_RIGHT.email)
  // смена роли — по учётке: id пользователя из реестра «Пользователи и роли»
  const noRightUser = ((await (await request.get('/api/v1/admin/users', { headers: auth })).json()) as
    { id: number; employee_id: number | null }[]).find((u) => u.employee_id === noRight)!.id
  const registry = async (params: string) => (await (await request.get(
    `/api/v1/admin/competency-assessors${params}`, { headers: auth })).json()) as
    { total: number; items: RegistryRow[]
      counts: { needs_replacement: number; no_right: number; with_open: number } }
  // мир: реестр сида [Ковалёв, Логинов]; Логинов назначен, но учётка без права роли;
  // по версии открыта своя сессия — у действующего Ковалёва
  await setRoleAdmin(request, auth, noRightUser, NO_RIGHT.role)
  await setSoftRegistry(request, auth, matrixId, [kovalev, noRight])
  await setRoleAdmin(request, auth, noRightUser, 'employee')
  await resetFreshSessions(request, auth, backendov)
  const launched = await request.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: backendov, goal: 'regular', reason: 'e2e: оценивающие' } })
  expect(launched.status(), await launched.text()).toBe(201)
  try {
    const noRightRows = (await registry(`?employee_id=${noRight}`)).items
    const softRow = noRightRows.find((r) => r.matrix_id === matrixId)!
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
      && r.url().includes(`employee_id=${noRight}`))
    await assessors.filterEmployee(NO_RIGHT.name)
    expect((await (await filtered).json() as { total: number }).total).toBe(noRightRows.length)
    await expect(assessors.rows()).toHaveCount(noRightRows.length)
    for (const row of await assessors.rows().all()) await expect(row).toContainText(NO_RIGHT.name)
    await expect(assessors.row(NO_RIGHT.name, softRow.version)).toContainText('soft')
    // «оценивает: …» — роль, которой оценивается тип (кто годится), не роль учётки
    await expect(assessors.row(NO_RIGHT.name, softRow.version)).toContainText('линейный руководитель')
    await expect(assessors.status(noRight, matrixId)).toHaveText('нет права разметки')
    await expect(assessors.openSessionsLink(NO_RIGHT.name, softRow.version))
      .toHaveText(String(softRow.open_sessions))
    await page.screenshot({ animations: 'disabled', path: `${SHOTS}/01-filtered.png`, fullPage: true })

    // действие строки → карточка версии, реестр открыт на типе назначения
    await assessors.registryAction(noRight, matrixId).click()
    await expect(page).toHaveURL(new RegExp(`#/admin/schemas/${matrixId}\\?registry=${matrixId}&type=soft$`))
    const schemas = new SchemasPage(page)
    await schemas.assessorsDialog.waitFor()
    await expect(schemas.assessorsDialog.getByTestId('assessors-type')).toContainText('soft')
    await expect(schemas.assessorRow(NO_RIGHT.name)).toContainText('нет права')
    await page.screenshot({ animations: 'disabled', path: `${SHOTS}/02-registry.png` })

    // ссылка «открытых сессий» → реестр сессий, суженный до версии
    // (ссылка расходуется — правило реестра сессий: фильтры версии и статуса берутся
    // из адреса один раз, адрес очищается; проверяем ушедший запрос)
    await assessors.open()
    await assessors.filterEmployee(NO_RIGHT.name)
    const byVersion = page.waitForResponse((r) => r.request().method() === 'GET'
      && r.url().includes('/admin/competency-sessions?')
      && r.url().includes(`matrix_id=${matrixId}`) && r.url().includes('status=open'))
    await assessors.openSessionsLink(NO_RIGHT.name, softRow.version).click()
    expect((await byVersion).status()).toBe(200)
    await expect(page).toHaveURL(/#\/admin\/assessment-sessions$/)
    await expect(page.getByTestId('assessment-sessions')).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: `${SHOTS}/03-sessions.png`, fullPage: true })
  } finally {
    // за собой: своя сессия (задание в хабе действующего), роль запасного, реестр — сида
    await resetFreshSessions(request, auth, backendov)
    await setRoleAdmin(request, auth, noRightUser, NO_RIGHT.role)
    await setSoftRegistry(request, auth, matrixId, [kovalev, noRight])
  }
})
