import { test, expect, APIRequestContext } from '@playwright/test'
import { USERS, login, adminAuth, resetFreshSessions } from './helpers'
import { ReassessmentPage } from './pages/ReassessmentPage'
import { AssessmentSessionsPage } from './pages/AssessmentSessionsPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'
import { SessionTasksDialog } from './pages/SessionTasksDialog'

/**
 * change assessment-launch-linkage (редакция 2): запуск — сущность. Мастер →
 * карточка запуска → состав (встроенный реестр сессий) → задания сессии →
 * карточка сотрудника → назад в запуск; запуск из карточки сотрудника — запуск
 * на одного; причина пропуска ведёт в карточку запуска; отмена из карточки.
 * Мир каждый тест готовит сам: свежие сессии сотрудника — hard-delete, затем запуск.
 * Сотрудников создаёт scripts/seed_demo.py.
 */

// тимлид Backend: свободен для запуска переоценки (группа backend)
const LINE_MANAGER = { email: 'loginov_p_a@itgri.ru', role: 'line-manager' }
// линейный рукль Дзюбы: запуск из карточки — запуск на одного
const DZIUBA_EMAIL = 'dziuba_v_s@itgri.ru'

/** ФИО и id сотрудника по email (id в e2e-мире вычисляются, не хардкодятся). */
async function staffMember(r: APIRequestContext, auth: { Authorization: string }, email: string) {
  const rows = await (await r.get('/api/v1/staff/employees?active=true', { headers: auth })).json() as {
    id: number; email: string; full_name: string }[]
  const row = rows.find((e) => e.email === email)
  if (!row) throw new Error(`сотрудник не найден: ${email}`)
  return row
}

type RegistryRow = { id: number; launch_id: number; status: string; tasks: unknown[] }

/** Сессии запуска по контракту реестра: фильтр launch_id — только они. */
async function launchSessions(r: APIRequestContext, auth: { Authorization: string }, launchId: number) {
  const reg = await (await r.get('/api/v1/admin/competency-sessions', {
    headers: auth, params: { launch_id: launchId, page_size: 200 },
  })).json() as { total: number; items: RegistryRow[] }
  expect(reg.total, 'у запуска есть сессии').toBeGreaterThan(0)
  expect(reg.items.every((s) => s.launch_id === launchId), 'фильтр launch_id').toBe(true)
  return reg
}

/** Массовый запуск переоценки одному сотруднику через API (подготовка мира). */
async function launchFor(r: APIRequestContext, auth: { Authorization: string }, employeeId: number) {
  const res = await r.post('/api/v1/admin/competency-reassessment/launch', {
    headers: auth, data: { employee_ids: [employeeId] },
  })
  expect(res.status(), 'запуск переоценки').toBe(200)
  return (await res.json() as { launch_id: number }).launch_id
}

const surnameOf = (fullName: string) => fullName.split(' ')[0]!

test('мастер → карточка запуска → состав → задания сессии → карточка сотрудника → назад в запуск', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const emp = await staffMember(request, auth, LINE_MANAGER.email)
  await resetFreshSessions(request, auth, emp.id)

  await login(page, USERS.admin)
  const launches = new ReassessmentPage(page)
  await launches.openWizard()

  // шаг 1 → шаг 2: поиск по фамилии один задаёт выборку (группа и подразделение
  // не обязательны); «Показать»
  await launches.search(surnameOf(emp.full_name))
  await launches.show()
  const row = launches.wizardRow(emp.full_name)
  await expect(row).toContainText('самооценка')
  await expect(row.getByRole('checkbox')).toBeChecked()
  await expect(page.getByTestId('wizard-launch-count')).toHaveText('1')
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/launch-linkage/01-wizard-check-list.png' })

  // совсем без условий выборки — пустая: случайный запуск по всем не собирается
  await page.getByTestId('btn-back').click()
  await launches.search('')
  await launches.show()
  await expect(page.getByTestId('wizard-empty')).toContainText('сотрудников нет')
  await page.getByTestId('btn-back').click()
  await launches.search(surnameOf(emp.full_name))
  await launches.show()
  await expect(launches.wizardRow(emp.full_name)).toBeVisible()

  // шаг 3: запуск открывает карточку созданного запуска
  await launches.openLaunchConfirm()
  await launches.confirmLaunch()
  await expect(page).toHaveURL(/\/admin\/reassessment\/\d+$/)
  await launches.card.waitFor()
  const launchId = Number((await page.evaluate(() => location.hash)).match(/reassessment\/(\d+)/)![1])
  await expect(launches.card.getByTestId('launch-title')).toContainText(`Запуск #${launchId}`)
  await expect(launches.card.getByTestId('launch-status')).toHaveText('в работе')
  await expect(launches.counter('employees')).toContainText('1')

  // состав запуска — встроенный реестр сессий: сотрудник, состояние, этапы
  const reg = await launchSessions(request, auth, launchId)
  const sessionId = reg.items[0]!.id
  await expect(launches.cardRow(emp.full_name)).toContainText('в работе')
  await expect(launches.cardProgress(sessionId, 'self', '')).toContainText('самооценка 0/')
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/launch-linkage/02-launch-card.png' })

  // задания сессии — по этапам: кому и в каком состоянии (действие строки реестра)
  const tasks = new SessionTasksDialog(page)
  await launches.cardRowTasks(sessionId).click()
  await tasks.dialog.waitFor()
  await expect(tasks.stage('Самооценка')).toContainText(emp.full_name)
  await expect(tasks.stage('Самооценка')).toContainText('открыто')
  const managerRows = tasks.rows.filter({ hasText: 'Оценка · ' })
  expect(await managerRows.count(), 'задания оценки по типам').toBeGreaterThan(0)
  await tasks.close()

  // строка сессии — в карточку сотрудника; в блоке сессии — ссылка на карточку запуска
  await launches.cardSessions.getByRole('link', { name: `#${sessionId}`, exact: true }).click()
  const card = new EmployeeCardPage(page)
  await expect(card.sessionCard).toContainText(`Сессия #${sessionId}`)
  // ссылка «· запуск #N» в шапке сессии — в карточку запуска
  await expect(card.sessionCard.getByTestId(`session-launch-${sessionId}`)).toContainText(`запуск #${launchId}`)
  await card.sessionCard.getByTestId(`session-launch-${sessionId}`).click()
  await expect(page).toHaveURL(new RegExp(`/admin/reassessment/${launchId}$`))
  await expect(launches.cardRow(emp.full_name)).toContainText('в работе')

  // «← К запускам» — список перечитан: созданный запуск уже в строках (список
  // живёт в KeepAlive, обновляется по возврату — без перезагрузки страницы)
  await launches.card.getByTestId('launch-back').click()
  await expect(launches.launchRow(launchId)).toContainText('в работе')
})

test('запуск из карточки сотрудника — запуск на одного; реестр ведёт в его карточку', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const subject = await staffMember(request, auth, DZIUBA_EMAIL)
  await resetFreshSessions(request, auth, subject.id)
  const created = await request.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: subject.id, goal: 'regular', reason: 'e2e: запуск из карточки' },
  })
  expect(created.status(), 'сессия из карточки').toBe(201)
  const body = await created.json() as { id: number; launch_id: number }
  expect(body.launch_id, 'запуск из карточки создаёт запуск на одного').toBeGreaterThan(0)

  await login(page, USERS.admin)
  // запуск на одного — строка общего списка
  const launches = new ReassessmentPage(page)
  await launches.open()
  await expect(launches.launchRow(body.launch_id)).toBeVisible()

  // колонка «Запуск» реестра — в карточку запуска; состав — одна строка этого сотрудника
  const registry = new AssessmentSessionsPage(page)
  await registry.open()
  await expect(registry.sessionLaunch(body.id)).toHaveText(`запуск #${body.launch_id}`)
  await registry.sessionLaunch(body.id).click()
  await expect(page).toHaveURL(new RegExp(`/admin/reassessment/${body.launch_id}$`))
  await expect(launches.cardRow(subject.full_name)).toContainText('в работе')
  await expect(launches.counter('employees')).toContainText('1')
})

test('причина пропуска называет сессию, галочки нет, ссылка ведёт в карточку её запуска', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const emp = await staffMember(request, auth, LINE_MANAGER.email)
  await resetFreshSessions(request, auth, emp.id)
  const launchId = await launchFor(request, auth, emp.id)

  await login(page, USERS.admin)
  const launches = new ReassessmentPage(page)
  await launches.openWizard()
  // выборку задаёт фильтр группы, поиск по фамилии её сужает (контракт выборки)
  await launches.selectGroup('backend')
  await launches.search(surnameOf(emp.full_name))
  await launches.show()
  const row = launches.wizardRow(emp.full_name)
  await expect(row).toContainText('Открыта сессия')
  await expect(row.getByRole('checkbox')).toHaveCount(0)
  await expect(page.getByTestId('wizard-launch-count')).toHaveText('0')
  await expect(page.getByTestId('btn-launch')).toBeDisabled()
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/launch-linkage/03-wizard-blocked-row.png' })

  await row.getByRole('link').click()
  await expect(page).toHaveURL(new RegExp(`/admin/reassessment/${launchId}$`))
  await expect(launches.cardRow(emp.full_name)).toBeVisible()
})

test('отмена запуска из карточки: модалка называет воздействие, задания отменены, сессия отменена', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const emp = await staffMember(request, auth, LINE_MANAGER.email)
  await resetFreshSessions(request, auth, emp.id)
  const launchId = await launchFor(request, auth, emp.id)

  await login(page, USERS.admin)
  const launches = new ReassessmentPage(page)
  await launches.openLaunch(launchId)
  await expect(launches.card.getByTestId('launch-status')).toHaveText('в работе')
  await launches.openCancel()
  await expect(launches.dialog()).toContainText('Что: отмена')
  await expect(launches.dialog()).toContainText(emp.full_name)
  await launches.confirmCancel()
  await expect(launches.card.getByTestId('launch-status')).toHaveText('отменён')
  // у отменённого запуска действия нет
  await expect(launches.card.getByTestId('launch-cancel')).toHaveCount(0)
  // сессия без открытых заданий перешла в «отменена»
  const reg = await launchSessions(request, auth, launchId)
  expect(reg.items[0]!.status, 'статус сессии после отмены запуска').toBe('cancelled')
})
