import { expect, test } from '@playwright/test'
import { adminAuth, employeeId, login, resetFreshSessions, setSoftRegistry, syncRole,
         activeSoftMatrix, userAuth, USERS } from './helpers'
import { AdminRightsPage } from './pages/AdminRightsPage'

/**
 * Права доступа и смена роли (change access-rights-matrix):
 * 1. Матрица «право × роль» — названия вместо кодов; снятие базового права
 *    сотруднику с одним сохранением полным словарём; сотрудник теряет «Сотрудников»
 *    (403 на кадровый справочник), возврат права в finally — 200.
 * 2. «Пользователи и роли» — смена роли через окно последствий: остатки на человеке
 *    до применения, после — «Что осталось решить»; восстановление в finally (syncRole).
 * Кадры — e2e/screenshots/access-rights/01-matrix.png, 02-impact.png.
 */
const SHOTS = 'e2e/screenshots/access-rights'
const LOGINOV = { email: 'loginov_p_a@itgri.ru', role: 'line-manager' }

type Catalog = {
  roles: { code: string; users_count: number }[]
  superuser_role: string
  permissions: { code: string; title: string; base: Record<string, boolean>;
                 effective: Record<string, boolean> }[]
  matrix: Record<string, Record<string, boolean>>
}

test('матрица прав: снятие базового права — PUT полным словарём, у сотрудника 403, возврат — 200', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const catalog = (await (await request.get('/api/v1/admin/permissions', { headers: auth })).json()) as Catalog
  const savedMatrix = JSON.parse(JSON.stringify(catalog.matrix)) as Catalog['matrix']
  const staffPermission = catalog.permissions.find((p) => p.code === 'ROLE_R_STAFF')!
  expect(staffPermission, 'базовое право сотрудников по сиду включено').toBeTruthy()

  await login(page, USERS.admin)
  const rights = new AdminRightsPage(page)
  await rights.gotoRights()

  // коды — только в подсказках: в тексте матрицы их нет
  await expect(rights.matrix).toContainText('Список сотрудников')
  await expect(rights.matrix).not.toContainText('ROLE_R_')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/01-matrix.png`, fullPage: true })

  // у роли «Сотрудник» выключить базовое «Список сотрудников» → трей «Изменения: 1»
  await rights.cell('employee', 'ROLE_R_STAFF').click()
  await expect(rights.tray()).toBeVisible()
  await expect(rights.trayCount()).toHaveText('Изменения: 1')

  // «Сохранить» → окно воздействия называет роль и право; подтверждение → один PUT
  await rights.traySave().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('сотрудник (')
  await expect(dialog).toContainText('потеряют: Список сотрудников')
  const putPromise = page.waitForResponse((r) => r.request().method() === 'PUT'
    && r.url().includes('/admin/settings'))
  await dialog.getByRole('button', { name: 'Сохранить' }).click()
  const put = await putPromise
  expect(put.status(), await put.text()).toBeLessThan(300)
  const body = (await put.request().postDataJSON()) as
    { values: { role_permissions: Record<string, Record<string, boolean>> } }
  const employeeRow = body.values.role_permissions.employee
  // полный словарь: явное значение у каждого кода каталога, снятое — false
  expect(employeeRow.ROLE_R_STAFF).toBe(false)
  expect(Object.keys(employeeRow).length).toBe(catalog.permissions.length)
  for (const [role, row] of Object.entries(body.values.role_permissions)) {
    expect(Object.keys(row).length, `полный словарь роли ${role}`).toBe(catalog.permissions.length)
  }
  // трей закрыт, каталог перечитан
  await expect(rights.tray()).not.toBeVisible()

  // сотрудник теряет «Сотрудников»: кадровый справочник — 403
  const employee = await userAuth(request, USERS.employee)
  const denied = await request.get('/api/v1/staff/employees', { headers: employee })
  expect(denied.status()).toBe(403)

  // возврат права тем же путём — полный словарь прежней матрицы
  const restore = await request.put('/api/v1/admin/settings', {
    headers: auth, data: { values: { role_permissions: savedMatrix } } })
  expect(restore.status(), await restore.text()).toBeLessThan(300)
  const allowed = await request.get('/api/v1/staff/employees', { headers: employee })
  expect(allowed.status()).toBe(200)
})

test('смена роли с последствиями: остатки до применения, «Что осталось решить» после', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const matrixId = await activeSoftMatrix(request, auth)
  const loginov = await employeeId(request, LOGINOV.email)
  const backendov = await employeeId(request, USERS.employee.email)
  // мир: Логинов — действующий оценивающий soft-стороны открытой сессии (задание у него)
  await syncRole(request, LOGINOV)
  // реестр до теста — состав и порядок вернутся в finally (порядок — приоритет:
  // первый способный действует; соседи по стеку на нём считают)
  const registryPath = `/api/v1/competencies/schemas/${matrixId}/assessors`
  const registryOf = async () => ((await (await request.get(
    `/api/v1/competencies/schemas/${matrixId}/readiness`, { headers: auth })).json()) as
    { assessors: Record<string, { employee_id: number }[]> }).assessors?.soft ?? []
  const original = (await registryOf()).map((a) => a.employee_id)
  await setSoftRegistry(request, auth, matrixId, [loginov])
  await resetFreshSessions(request, auth, backendov)
  const launched = await request.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: backendov, goal: 'regular', reason: 'e2e: права' } })
  expect(launched.status(), await launched.text()).toBe(201)

  // id учётки Логинова — из списка пользователей
  const users = (await (await request.get('/api/v1/admin/users', { headers: auth })).json()) as
    { id: number; email: string }[]
  const loginovId = users.find((u) => u.email === LOGINOV.email)!.id

  try {
    await login(page, USERS.admin)
    const rights = new AdminRightsPage(page)
    await rights.gotoUsers()
    await rights.userRoleAction(loginovId).click()

    // окно последствий: открытие → impact под текущую роль; смена цели — перечитан
    const impact = rights.impactDialog()
    await expect(impact).toBeVisible()
    const impactGet = page.waitForResponse((r) => r.request().method() === 'GET'
      && r.url().includes(`/admin/users/${loginovId}/impact`) && r.url().includes('role=employee'))
    await rights.pickTargetRole('сотрудник')
    const impactResp = await impactGet
    expect(impactResp.status()).toBe(200)
    // до применения: потерянные права и остатки с числами
    await expect(impact).toContainText('Потеряет')
    await expect(impact).toContainText('Останется на нём')
    await expect(impact).toContainText('Открытые задания, где он исполнитель: 1')
    await page.screenshot({ animations: 'disabled', path: `${SHOTS}/02-impact.png` })

    // подтверждение → PATCH; остатки из ответа — «Что осталось решить»
    const patch = page.waitForResponse((r) => r.request().method() === 'PATCH'
      && r.url().includes(`/admin/users/${loginovId}`))
    await rights.impactConfirm().click()
    const patchResp = await patch
    expect(patchResp.status()).toBe(200)
    const patchBody = (await patchResp.json()) as { ok: boolean; leftovers: { count: number }[] }
    expect(patchBody.ok).toBe(true)
    expect(patchBody.leftovers.length).toBeGreaterThan(0)
    await expect(rights.leftovers()).toBeVisible()
    await expect(rights.leftovers()).toContainText('Открытые задания, где он исполнитель')
  } finally {
    // роль и реестр — обратно (syncRole синхронизирует роль первым GET /auth/me).
    // Реестр пересобирается в прежнем порядке: добавление возвращает только состав.
    // Снять не дали (409 — застрявшая сессия соседа держит ответственного) — он
    // останется на месте, состав доводит setSoftRegistry
    await syncRole(request, LOGINOV)
    await resetFreshSessions(request, auth, backendov)
    for (const a of await registryOf()) {
      await request.delete(`${registryPath}/soft/${a.employee_id}`, { headers: auth })
    }
    await setSoftRegistry(request, auth, matrixId, original)
  }
})
