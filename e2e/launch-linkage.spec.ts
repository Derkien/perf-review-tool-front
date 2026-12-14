import { test, expect, APIRequestContext } from '@playwright/test'
import { USERS, login, adminAuth, employeeId, resetFreshSessions } from './helpers'
import { ReassessmentPage } from './pages/ReassessmentPage'
import { AssessmentSessionsPage } from './pages/AssessmentSessionsPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'
import { SessionTasksDialog } from './pages/SessionTasksDialog'

/**
 * change assessment-launch-linkage: «запуск → сессии → задания → карточка» — одна
 * связка, читаемая в обе стороны (заказчик 14.12: «сам запуск должен включать и
 * ссылаться на те ассессмент-сессии, которые стартанули… перейти вообще куда-либо
 * — нихрена не понятно»). Мир каждый тест готовит сам: свежие сессии сотрудника —
 * hard-delete, затем запуск. Сотрудники создаёт scripts/seed_demo.py.
 */

// тимлид Backend: свободен для запуска переоценки (группа backend)
const LINE_MANAGER = { email: 'loginov_p_a@itgri.ru', role: 'line-manager' }
// линейный рукль Дзюбы: его персональная сессия — из карточки, без запуска
const DZIUBA_EMAIL = 'dziuba_v_s@itgri.ru'

/** ФИО и id сотрудника по email (id в e2e-мире вычисляются, не хардкодятся). */
async function staffMember(r: APIRequestContext, auth: { Authorization: string }, email: string) {
  const rows = await (await r.get('/api/v1/staff/employees?active=true', { headers: auth })).json() as {
    id: number; email: string; full_name: string }[]
  const row = rows.find((e) => e.email === email)
  if (!row) throw new Error(`сотрудник не найден: ${email}`)
  return row
}

type RegistryRow = { id: number; launch_id: number | null; tasks: unknown[] }

/** Сессии запуска по контракту реестра: фильтр launch_id — только они. */
async function launchSessions(r: APIRequestContext, auth: { Authorization: string }, launchId: number) {
  const reg = await (await r.get('/api/v1/admin/competency-sessions', {
    headers: auth, params: { launch_id: launchId, page_size: 200 },
  })).json() as { total: number; items: RegistryRow[] }
  expect(reg.total, 'у запуска есть сессии').toBeGreaterThan(0)
  expect(reg.items.every((s) => s.launch_id === launchId), 'фильтр launch_id').toBe(true)
  return reg
}

test('запуск → сессии → задания → карточка → запуск: связка читается в обе стороны', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const emp = await staffMember(request, auth, LINE_MANAGER.email)
  await resetFreshSessions(request, auth, emp.id)

  await login(page, USERS.admin)
  const reassessment = new ReassessmentPage(page)
  await reassessment.open()
  // список открывается на переоценке — оценка коллег переключением типа
  await expect(reassessment.page.getByTestId('launch-kind-filter')).toContainText('Переоценка компетенций')

  await reassessment.selectEmployee(emp.full_name)
  await reassessment.preview()
  await expect(reassessment.previewBlock).toContainText(/Получат задания: [1-9]/)
  await reassessment.openLaunch()
  await reassessment.confirmLaunch()
  await expect(reassessment.launchSummary).toBeVisible()
  const launchId = Number((await reassessment.launchSummary.textContent())!.match(/Запуск #(\d+)/)![1])

  // новый запуск раскрыт сам: число сессий — ссылкой в реестр, ниже — состав
  const row = reassessment.launchRow(launchId)
  await expect(row).toBeVisible()
  const reg = await launchSessions(request, auth, launchId)
  await expect(row.getByTestId(`launch-sessions-${launchId}`)).toHaveText(String(reg.total))
  const sessionRow = reassessment.launchSessions.getByRole('row').filter({ hasText: emp.full_name }).first()
  await expect(sessionRow).toContainText('в работе')
  const sessionId = reg.items[0]!.id
  await expect(reassessment.launchSessions.getByTestId(`launch-session-${sessionId}`)).toBeVisible()
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/launch-linkage/01-launch-composition.png', fullPage: true })

  // задания сессии — по этапам: кому и в каком состоянии
  const tasks = new SessionTasksDialog(page)
  await reassessment.launchSessions.getByTestId(`launch-session-tasks-${sessionId}`).click()
  await tasks.dialog.waitFor()
  await expect(tasks.stage('Самооценка')).toContainText('открыто')
  await expect(tasks.stage('Самооценка')).toContainText(emp.full_name)
  // оценки по типам скоупа — открыты, исполнители названы
  const managerRows = tasks.rows.filter({ hasText: 'Оценка · ' })
  expect(await managerRows.count(), 'задания оценки по типам').toBeGreaterThan(0)
  for (const cell of await managerRows.all()) {
    await expect(cell).toContainText('открыто')
    await expect(cell.getByTestId('task-assignee')).not.toHaveText('—')
  }
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/launch-linkage/02-session-tasks.png' })
  await tasks.close()

  // строка сессии запуска — в карточку сотрудника; в блоке сессии — ссылка на запуск
  await reassessment.launchSessions.getByTestId(`launch-session-${sessionId}`).click()
  const card = new EmployeeCardPage(page)
  await expect(card.sessionCard).toContainText(`Сессия #${sessionId}`)
  await expect(card.sessionCard.getByTestId(`session-launch-${sessionId}`)).toHaveText(/запуск #\d+/)
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/launch-linkage/03-card-session-launch.png' })

  // из карточки — назад к запуску, раскрытому со своим составом (вкладки админки не перемонтируются)
  await card.sessionCard.getByTestId(`session-launch-${sessionId}`).click()
  await expect(reassessment.launchSessions).toContainText(emp.full_name)
  await expect(page).toHaveURL(new RegExp(`/admin/reassessment\\?launch=${launchId}`))
})

test('реестр сессий: запуск сессии — ссылкой, задания — из строки, диплинк на запуск; персональная — «персонально»', async ({ page, request }) => {
  const auth = await adminAuth(request)
  // мир: запуск переоценки (API) — сессия с запуском; персональная сессия (API) — без запуска
  const emp = await staffMember(request, auth, LINE_MANAGER.email)
  await resetFreshSessions(request, auth, emp.id)
  const launched = await request.post('/api/v1/admin/competency-reassessment/launch', {
    headers: auth, data: { employee_ids: [emp.id] },
  })
  expect(launched.status(), 'запуск переоценки').toBe(200)
  const launchId = (await launched.json() as { launch_id: number }).launch_id
  const reg = await launchSessions(request, auth, launchId)
  const sessionId = reg.items[0]!.id

  const subject = await staffMember(request, auth, DZIUBA_EMAIL)
  await resetFreshSessions(request, auth, subject.id)
  const personal = await request.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: subject.id, goal: 'regular', reason: 'e2e: персональная сессия' },
  })
  expect(personal.status(), 'персональная сессия').toBe(201)
  const personalId = (await personal.json() as { id: number }).id

  await login(page, USERS.admin)
  const registry = new AssessmentSessionsPage(page)
  // диплинк из списка запусков: реестр — на сессиях запуска, с чипом фильтра
  await registry.openLaunch(launchId)
  await expect(registry.launchChip()).toContainText(`запуск #${launchId}`)
  await expect(registry.sessionLaunch(sessionId)).toHaveText(`запуск #${launchId}`)
  // в реестре только сессии запуска — персональной здесь нет
  const launchCells = registry.table.locator('[data-testid^="session-launch-"]')
  await expect(launchCells).toHaveCount(reg.total)
  await expect(registry.table).not.toContainText('персонально')

  // задания сессии — из строки реестра
  const tasks = new SessionTasksDialog(page)
  await registry.rowTasks(sessionId).click()
  await tasks.dialog.waitFor()
  await expect(tasks.stage('Самооценка')).toContainText('открыто')
  await expect(tasks.dialog).toContainText(`Сессия #${sessionId}`)
  await tasks.close()
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/launch-linkage/04-registry-launch-filter.png', fullPage: true })

  // чип снимает фильтр — параметр уходит из адреса (адрес остаётся честным)
  await registry.scope.getByTestId('filter-launch-clear').click()
  await expect(registry.launchChip()).toHaveCount(0)
  await expect(page).not.toHaveURL(/launch_id=/)

  // персональная сессия — из карточки сотрудника, запуска у неё нет; задания — те же
  await expect(registry.sessionLaunch(personalId)).toHaveText('персонально')
  await registry.rowTasks(personalId).click()
  await tasks.dialog.waitFor()
  await expect(tasks.stage('Самооценка')).toContainText('открыто')
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/launch-linkage/05-registry-personal.png' })
  await tasks.close()

  // из строки реестра — к запуску, раскрытому со своим составом
  await registry.sessionLaunch(sessionId).click()
  const reassessment = new ReassessmentPage(page)
  await expect(reassessment.launchSessions).toContainText(emp.full_name)
  await expect(reassessment.launchRow(launchId)).toBeVisible()
})
