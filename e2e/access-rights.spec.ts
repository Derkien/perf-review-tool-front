import { expect, test } from '@playwright/test'
import { adminAuth, employeeId, login, resetFreshSessions, sessions, setRoleAdmin,
         userAuth, USERS } from './helpers'
import { AdminRightsPage } from './pages/AdminRightsPage'

/**
 * Права доступа и смена роли (change access-rights-matrix):
 * 1. Матрица «право × роль» — названия вместо кодов; вкладки-разделы с адресом
 *    ?group=… (переживает рефреш), глобальный поиск по всем разделам с меткой
 *    раздела, сводка «Только проблемы»; снятие базового права сотруднику с одним
 *    сохранением полным словарём; сотрудник теряет «Сотрудников» (403 на кадровый
 *    справочник), возврат права — 200.
 * 2. «Пользователи и роли» — смена роли через окно последствий: остатки на человеке
 *    до применения, после — «Что осталось решить»; мир — сидовый реестр без правок,
 *    роли возвращаются в finally.
 * Кадры — e2e/screenshots/access-rights/01-matrix.png, 02-impact.png.
 */
const SHOTS = 'e2e/screenshots/access-rights'

type Catalog = {
  roles: { code: string; users_count: number }[]
  superuser_role: string
  permissions: { code: string; title: string; group: string; base: Record<string, boolean>;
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

  // валидатор на виду: сводка-плашка «Только проблемы» с числом
  await expect(rights.problemsChip()).toBeVisible()

  // вкладки-разделы: клик — раздел в адресе; рефреш вкладку сохраняет
  const firstGroup = staffPermission.group
  const other = catalog.permissions.find((p) => p.group !== firstGroup)!
  expect(other, 'в каталоге прав не одна группа').toBeTruthy()
  await rights.tab(other.group).click()
  await expect(page).toHaveURL(/group=/)
  await expect(rights.matrix).toContainText(other.title)
  await page.reload()
  await expect(rights.matrix).toContainText(other.title)
  await rights.tab(firstGroup).click()
  await expect(rights.matrix).toContainText('Список сотрудников')

  // глобальный поиск: право другого раздела найдено с этой вкладки — с меткой раздела
  await rights.search(other.title)
  await expect(rights.rowGroups().filter({ hasText: other.group })).toBeVisible()
  await expect(rights.matrix).toContainText(other.title)
  await rights.search('')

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
  const employee = await userAuth(request, USERS.employee)
  try {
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
    const denied = await request.get('/api/v1/staff/employees', { headers: employee })
    expect(denied.status()).toBe(403)
  } finally {
    // матрица — прежняя полным словарём, каким бы ни был исход проверки (соседи по
    // стеку работают с правами роли «сотрудник»)
    const restore = await request.put('/api/v1/admin/settings', {
      headers: auth, data: { values: { role_permissions: savedMatrix } } })
    expect(restore.status(), await restore.text()).toBeLessThan(300)
  }
  // право вернулось: кадровый справочник — 200
  const allowed = await request.get('/api/v1/staff/employees', { headers: employee })
  expect(allowed.status()).toBe(200)
})

// строка «Пользователи и роли»: учётка с её ролью и сотрудником
type UserRow = { id: number; email: string; role: string; employee_id: number | null }

test('смена роли с последствиями: остатки до применения, «Что осталось решить» после', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const backendov = await employeeId(request, USERS.employee.email)
  const users = ((await (await request.get('/api/v1/admin/users', { headers: auth })).json()) as UserRow[])
  const byEmployee = (employeeId: number) => users.find((u) => u.employee_id === employeeId)!

  // мир — сидовый реестр, тест его не трогает (порядок в нём — приоритет действующего,
  // на нём считают соседи по стеку): открытая сессия Бэкендова ставит soft-сторону
  // на действующего реестра — задание у него; меняет роль действующий, запасной
  // способный принимает стороны
  await resetFreshSessions(request, auth, backendov)
  const launched = await request.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: backendov, goal: 'regular', reason: 'e2e: права' } })
  expect(launched.status(), await launched.text()).toBe(201)
  const sessionId = (await launched.json() as { id: number }).id
  const session = (await sessions(request, auth, backendov)).find((s) => s.id === sessionId)!
  const side = session.sides.find((s) => s.role === 'manager' && s.type_code === 'soft')!
  const acting = byEmployee(side.acting_employee_id!)
  const spareRow = side.responsibles!.find((r) => r.employee_id !== acting.employee_id && r.can_assess)
  expect(spareRow, 'в реестре нужен запасной способный — ему уйдут стороны').toBeTruthy()
  const spare = byEmployee(spareRow!.employee_id)

  try {
    await login(page, USERS.admin)
    const rights = new AdminRightsPage(page)
    await rights.gotoUsers()
    await rights.userRoleAction(acting.id).click()

    // окно последствий: открытие → impact под текущую роль; смена цели — перечитан
    const impact = rights.impactDialog()
    await expect(impact).toBeVisible()
    const impactGet = page.waitForResponse((r) => r.request().method() === 'GET'
      && r.url().includes(`/admin/users/${acting.id}/impact`) && r.url().includes('role=employee'))
    await rights.pickTargetRole('сотрудник')
    const impactResp = await impactGet
    expect(impactResp.status()).toBe(200)
    const preview = (await impactResp.json()) as {
      permissions_lost: unknown[]
      leftovers: { key: string; count: number; auto: boolean }[]
    }
    expect(preview.permissions_lost.length).toBeGreaterThan(0)
    // стороны, где он действующий, пересчитает само применение (задания этих сторон
    // пересчёт отменит — в «открытых заданиях» предпросмотра их нет); строки его
    // реестра оценивающих останутся «требует замены» — решает администратор
    const sides = preview.leftovers.find((l) => l.key === 'session_sides')!
    expect(sides?.auto, 'стороны — с пометкой «пересчитается автоматически»').toBe(true)
    expect(sides.count).toBeGreaterThanOrEqual(1)
    const registryRows = preview.leftovers.find((l) => l.key === 'assessor_rows')!.count
    expect(registryRows).toBeGreaterThanOrEqual(1)
    await expect(impact).toContainText('Потеряет')
    await expect(impact).toContainText('Останется на нём')
    await expect(impact).toContainText('Стороны сессий разметки')
    await expect(impact).toContainText('пересчитается автоматически')
    await expect(impact).toContainText(`Строки реестра оценивающих, требующие решения: ${registryRows}`)
    await page.screenshot({ animations: 'disabled', path: `${SHOTS}/02-impact.png` })

    // подтверждение → PATCH; остатки из ответа — «Что осталось решить»
    const patch = page.waitForResponse((r) => r.request().method() === 'PATCH'
      && r.url().includes(`/admin/users/${acting.id}`))
    await rights.impactConfirm().click()
    const patchResp = await patch
    expect(patchResp.status()).toBe(200)
    const patchBody = (await patchResp.json()) as { ok: boolean; leftovers: { key: string; count: number }[] }
    expect(patchBody.ok).toBe(true)
    // строки его реестра оценивающих стали «требует замены» — решает администратор
    expect(patchBody.leftovers.find((l) => l.key === 'assessor_rows')?.count).toBeGreaterThanOrEqual(1)
    await expect(rights.leftovers()).toBeVisible()
    await expect(rights.leftovers()).toContainText('Строки реестра оценивающих')
  } finally {
    // мир — обратно ТЕМ же путём, каким меняли: административная смена роли пересчитывает
    // стороны открытых сессий, dev-вход (syncRole) — нет (так чужие сессии сида — Дзюба,
    // Ванков — оставались на запасном, и соседи считали действующим не того). Тестовая
    // сессия удалена; действующий снова первый способный: запасной на миг теряет право —
    // пересчёт отдаёт стороны первому способному, затем его роль возвращается
    await resetFreshSessions(request, auth, backendov)
    await setRoleAdmin(request, auth, acting.id, acting.role)
    await setRoleAdmin(request, auth, spare.id, 'employee')
    await setRoleAdmin(request, auth, spare.id, spare.role)
  }
})
