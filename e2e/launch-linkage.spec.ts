import { test, expect, APIRequestContext } from '@playwright/test'
import { USERS, login, adminAuth, resetFreshSessions, REASON } from './helpers'
import { ReassessmentPage } from './pages/ReassessmentPage'
import { LayoutPage } from './pages/LayoutPage'
import { LaunchWizardPage } from './pages/LaunchWizardPage'
import { AssessmentSessionsPage } from './pages/AssessmentSessionsPage'
import { AssignmentsPage } from './pages/AssignmentsPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'
import { SessionTasksDialog } from './pages/SessionTasksDialog'

/**
 * change assessment-launch-linkage (редакция 2): запуск — сущность. Мастер →
 * карточка запуска → состав (встроенный реестр сессий) → задания сессии →
 * карточка сотрудника → назад в запуск; запуск из карточки сотрудника — запуск
 * на одного; причина пропуска ведёт в карточку запуска; отмена из карточки.
 * Единый формат таблиц (tables-unified-format, заказчик 16.12): строка списка —
 * не кнопка, действие колонкой «Действия», массовая отмена выбранных запусков;
 * задания сессии ведут в реестр заданий на строку задания; фильтры реестра — по
 * колонкам, сортировка — заголовком.
 * Мир каждый тест готовит сам: свежие сессии сотрудника — hard-delete, затем запуск.
 * Сотрудников создаёт scripts/seed_demo.py.
 */

// тимлид Backend: свободен для запуска переоценки (группа backend)
const LINE_MANAGER = { email: 'loginov_p_a@itgri.ru', role: 'line-manager' }
const LINE_MANAGER_NAME = 'Логинов Пётр'
// линейный рукль Дзюбы: запуск из карточки — запуск на одного
const DZIUBA_EMAIL = 'dziuba_v_s@itgri.ru'
// сотрудник с двумя способными soft-оценщиками (Ковалёв, Логинов) — сценарий
// черновика выбирает действующего не по умолчанию
const DRAFT_SUBJECT_EMAIL = 'backendov_b_b@itgri.ru'
// у Ковалёва минимальный период — окно добавления его не предлагает (чистый черновик)
const KOVALEV_NAME = 'Ковалёв Тимур'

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
  const launches = new LaunchWizardPage(page)
  await launches.openWizard()

  // шаг 1 → шаг 2: поиск по фамилии один задаёт выборку (группа и подразделение
  // не обязательны); «Показать»
  await launches.search(surnameOf(emp.full_name))
  // запрос создания черновика ждём заранее — он уходит через ~0,6 с после «Показать»
  const draftCreated = launches.draftCreated()
  await launches.show()
  const row = launches.wizardRow(emp.full_name)
  await expect(row).toContainText('самооценка')
  // черновик (заказчик 16.12): включённая строка — состоянием «запустится», не галочкой
  await expect(row).toContainText('запустится')
  await expect(page.getByTestId('wizard-launch-count')).toHaveText('1')
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/launch-linkage/01-wizard-check-list.png' })

  // правка с содержимым создала черновик на сервере (launch-drafts) — крошка называет его
  const draftId = await draftCreated
  await expect(launches.crumbDraft).toContainText(`Черновик #${draftId}`)

  // совсем без условий выборки — пустая: случайный запуск по всем не собирается.
  // «Показать» у существующего черновика — пересборка с подтверждением
  await page.getByTestId('btn-back').click()
  await launches.search('')
  await launches.rebuild()
  await expect(page.getByTestId('wizard-empty')).toContainText('сотрудников нет')
  await page.getByTestId('btn-back').click()
  await launches.search(surnameOf(emp.full_name))
  await launches.rebuild()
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

  // крошка-родитель «Запуски» — возврат к списку по цепочке входа (ui-rules-guard):
  // пришли из карточки сотрудника — переход к списку; список перечитан, созданный
  // запуск уже в строках (KeepAlive, обновляется по возврату — без перезагрузки)
  await new LayoutPage(page).goBackToParent()
  await expect(launches.launchRow(launchId)).toContainText('в работе')

  // строка — не кнопка: клик по ней ничего не открывает; в карточку ведёт «Открыть»
  // в колонке «Действия» (заказчик 16.12: все таблицы — действия колонкой)
  await launches.launchRow(launchId).click()
  await expect(page).toHaveURL(/\/admin\/reassessment$/)
  await expect(launches.card).toHaveCount(0)
  await launches.openLaunchFromList(launchId)

  // сводка карточки — только цифры, счётчиков-фильтров над таблицей нет: сужение
  // состава — плашками строки фильтров самого реестра (единый формат таблиц)
  await expect(launches.summary()).toContainText('Сотрудников: 1')
  await expect(launches.counter('tasks')).toContainText('Заданий открыто')
  await expect(launches.card.getByTestId('launch-counters')).toHaveCount(0)
  const narrowed = page.waitForResponse((res) => res.url().includes('/competency-sessions?')
    && res.url().includes('filled=true'))
  await launches.cardChip('filled').click()
  await narrowed
  await expect(launches.cardChip('filled')).toHaveAttribute('aria-pressed', 'true')
  const widened = page.waitForResponse((res) => res.url().includes('/competency-sessions?')
    && !res.url().includes('filled='))
  await launches.cardChip('filled').click()
  await widened
  await expect(launches.cardChip('filled')).toHaveAttribute('aria-pressed', 'false')
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/launch-linkage/04-launch-card-summary.png', fullPage: true })
})

test('список запусков: сортировка заголовком, массовая отмена выбранных активных', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const emp = await staffMember(request, auth, LINE_MANAGER.email)
  await resetFreshSessions(request, auth, emp.id)
  const launchId = await launchFor(request, auth, emp.id)

  await login(page, USERS.admin)
  const launches = new LaunchWizardPage(page)
  await launches.open()
  await expect(launches.launchRow(launchId)).toContainText('в работе')

  // сортировка — кликом по заголовку: номер запуска по возрастанию, затем по убыванию;
  // список — целиком на одной странице (иначе сравниваются первые страницы разных порядков)
  await launches.showAllLaunches()
  const ids = await launches.launchIds()
  if (ids.length > 1) {
    await launches.header('Запуск').click()
    expect(await launches.launchIds(), 'по номеру — по возрастанию')
      .toEqual([...ids].sort((a, b) => a - b))
    await launches.header('Запуск').click()
    expect(await launches.launchIds(), 'по номеру — по убыванию')
      .toEqual([...ids].sort((a, b) => b - a))
  }
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/launch-linkage/05-launches-list.png', fullPage: true })

  // галочка — у активного запуска; «Отменить» на массовой панели: окно причины
  // называет запуск и объём до нажатия, подтверждение — пресет + запрос с ним
  await launches.checkLaunch(launchId).click()
  await expect(launches.bulkCancel()).toBeVisible()
  await launches.bulkCancel().click()
  await expect(launches.dialog()).toContainText(`Что: запуск #${launchId}`)
  await expect(launches.dialog()).toContainText('Выполненные задания и оценки сохранятся')
  await expect(launches.dialog()).toContainText('сотрудников в запусках — 1')
  const cancelling = launches.cancelRequest(launchId)
  await launches.confirmCancel(REASON.launchCancel)
  expect((await cancelling).body.reason, 'запрос отмены несёт выбранный пресет (Ф6)')
    .toBe(REASON.launchCancel)
  // отменённый запуск закрыт — по умолчанию спрятан (Т12): смотрим в «Все»
  await launches.showAllStatuses()
  await expect(launches.launchRow(launchId)).toContainText('отменён')
  // выбор снят, панели нет; у отменённого запуска галочки нет
  await expect(launches.bulkCancel()).toHaveCount(0)
  await expect(launches.checkLaunch(launchId)).toHaveCount(0)
  const reg = await launchSessions(request, auth, launchId)
  expect(reg.items[0]!.status, 'сессия после массовой отмены').toBe('cancelled')
})

test('из заданий сессии — в реестр заданий на строку этого задания; фильтры реестра — по колонкам, сортировка — заголовком', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const emp = await staffMember(request, auth, LINE_MANAGER.email)
  await resetFreshSessions(request, auth, emp.id)
  const launchId = await launchFor(request, auth, emp.id)
  const reg = await launchSessions(request, auth, launchId)
  const sessionId = reg.items[0]!.id
  const selfTask = (reg.items[0]!.tasks as { id: number; role: string }[]).find((t) => t.role === 'self')!
  expect(selfTask, 'у сессии есть задание самооценки').toBeTruthy()

  await login(page, USERS.admin)
  const sessions = new AssessmentSessionsPage(page)
  await sessions.open()
  await sessions.rowTasks(sessionId).click()
  const tasks = new SessionTasksDialog(page)
  await tasks.dialog.waitFor()
  // из окна — ко всем заданиям сессии (заказчик 17.12: из запуска такой выход был,
  // из сессии — нет): реестр, суженный до неё, фильтр виден и снимается
  await tasks.allLink().click()
  await tasks.dialog.waitFor({ state: 'hidden' })
  await expect(page).toHaveURL(new RegExp(`/admin/assignments\\?session_ids=${sessionId}`))
  await expect(page.getByTestId('filter-sessions-chip')).toContainText(`сессия #${sessionId}`)
  await page.getByTestId('filter-sessions-clear').click()
  await expect(page.getByTestId('filter-sessions-chip')).toHaveCount(0)
  // этап — ссылкой ровно на задание этой сессии (заказчик 16.12: перекрёстные ссылки)
  await sessions.open()
  await sessions.rowTasks(sessionId).click()
  await tasks.dialog.waitFor()
  expect(await tasks.stageTaskId('Самооценка'), 'ссылка этапа — на задание самооценки').toBe(selfTask.id)
  await tasks.stageLink('Самооценка').click()
  await tasks.dialog.waitFor({ state: 'hidden' })
  await expect(page).toHaveURL(new RegExp(`/admin/assignments\\?assignment_id=${selfTask.id}`))
  const assignments = new AssignmentsPage(page)
  await expect(assignments.chip).toContainText(`задание #${selfTask.id}`)
  await expect(assignments.table.locator('tbody tr')).toHaveCount(1)
  await expect(assignments.table).toContainText('Самооценка компетенций')
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/launch-linkage/06-assignment-row.png', fullPage: true })

  // снятие чипа — честный адрес без параметра, реестр снова показывает все задания
  await assignments.chipClear.click()
  await expect(assignments.chip).toHaveCount(0)
  await expect(page).not.toHaveURL(/assignment_id=/)
  await expect(assignments.table.locator('tbody tr').first()).toBeVisible()

  // фильтры по колонкам: исполнитель — списком сотрудников, уходит assignee_id
  const byAssignee = page.waitForResponse((res) => res.url().includes('/admin/assignments?')
    && res.url().includes(`assignee_id=${emp.id}`))
  await assignments.pick(assignments.filterAssignee, emp.full_name)
  await byAssignee
  await expect(assignments.table.locator('tbody tr').first()).toContainText(emp.full_name)

  // сортировка — серверная: заголовок «Срок» шлёт sort_by=due_date, обратный порядок — desc
  const sorted = page.waitForResponse((res) => res.url().includes('/admin/assignments?')
    && res.url().includes('sort_by=due_date') && res.url().includes('sort_order=asc'))
  await assignments.header('Срок').click()
  await sorted
  const sortedDesc = page.waitForResponse((res) => res.url().includes('/admin/assignments?')
    && res.url().includes('sort_by=due_date') && res.url().includes('sort_order=desc'))
  await assignments.header('Срок').click()
  await sortedDesc
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/launch-linkage/07-assignments-filters.png', fullPage: true })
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

test('сотрудник с открытой сессией подсвечен в «Не включены», ссылка ведёт в карточку её запуска', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const emp = await staffMember(request, auth, LINE_MANAGER.email)
  await resetFreshSessions(request, auth, emp.id)
  const launchId = await launchFor(request, auth, emp.id)

  await login(page, USERS.admin)
  const launches = new LaunchWizardPage(page)
  await launches.openWizard()
  // выборку задаёт фильтр группы, поиск по фамилии её сужает (контракт выборки)
  await launches.selectGroup('backend')
  await launches.search(surnameOf(emp.full_name))
  await launches.show()
  // чистый черновик (заказчик 16.12: «нельзя включать сотрудников, которые находятся в
  // стадии активного»): сотрудник не в таблице, а подсвечен в «Не включены»
  await expect(page.getByTestId('wizard-launch-count')).toHaveText('0')
  await expect(page.getByTestId('btn-launch')).toBeDisabled()
  await expect(page.getByTestId('wizard-rows')).not.toContainText(emp.full_name)
  await expect(page.getByTestId('draft-skipped')).toContainText('открытая сессия ассесмента — 1')
  // окно «кто и почему»: причина называет сессию
  await page.getByTestId('draft-skipped-open').click()
  const skipped = page.getByTestId('draft-skipped-dialog')
  await expect(skipped).toContainText(emp.full_name)
  await expect(skipped).toContainText('Открыта сессия')
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/launch-linkage/03-wizard-blocked-row.png' })

  // ссылка причины — в соседней вкладке: мастер с черновиком остаётся на месте
  // (заказчик 16.12: из черновика ссылками не уводим)
  const blockLink = skipped.getByRole('link', { name: /к запуску #/ })
  await expect(blockLink).toHaveAttribute('target', '_blank')
  const [popup] = await Promise.all([page.waitForEvent('popup'), blockLink.click()])
  await expect(popup).toHaveURL(new RegExp(`/admin/reassessment/${launchId}$`))
  await expect(popup.getByTestId('launch-card')).toBeVisible()
  await popup.close()
  await expect(page.getByTestId('wizard-step-2')).toBeVisible()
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
  // действие названо результатом; окно причины объясняет каскад и называет объём
  await expect(launches.dialog()).toContainText('Отменить запуск')
  await expect(launches.dialog()).toContainText(`Запуск #${launchId} — открытые задания отменяются`)
  await expect(launches.dialog()).toContainText('вернуть в работу нельзя')
  const cancelling = launches.cancelRequest(launchId)
  await launches.confirmCancel(REASON.launchCancel)
  expect((await cancelling).body.reason, 'запрос отмены несёт выбранный пресет (Ф6)')
    .toBe(REASON.launchCancel)
  await expect(launches.card.getByTestId('launch-status')).toHaveText('отменён')
  // у отменённого запуска действия нет
  await expect(launches.card.getByTestId('launch-cancel')).toHaveCount(0)
  // сессия без открытых заданий перешла в «отменена»
  const reg = await launchSessions(request, auth, launchId)
  expect(reg.items[0]!.status, 'статус сессии после отмены запуска').toBe('cancelled')
})

test('отмена запуска строкой списка: иконка с подсказкой, то же окно и тот же каскад, что из карточки', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const emp = await staffMember(request, auth, LINE_MANAGER.email)
  await resetFreshSessions(request, auth, emp.id)
  const launchId = await launchFor(request, auth, emp.id)

  await login(page, USERS.admin)
  const launches = new ReassessmentPage(page)
  await launches.open()
  // действие — только у запуска в работе; слово действия — в доступном имени
  await expect(launches.rowCancel(launchId)).toHaveAttribute('aria-label', 'Отменить запуск')
  await launches.openRowCancel(launchId)
  await expect(launches.dialog()).toContainText('Отменить запуск')
  await expect(launches.dialog()).toContainText(`Что: запуск #${launchId}`)
  await expect(launches.dialog()).toContainText('Вернуть запуски в работу нельзя')
  const cancelling = launches.cancelRequest(launchId)
  await launches.confirmCancel(REASON.launchCancel)
  expect((await cancelling).body.reason, 'запрос отмены несёт выбранный пресет (Ф6)')
    .toBe(REASON.launchCancel)
  // отменённый запуск закрыт — по умолчанию спрятан (Т12): смотрим в «Все»
  await launches.showAllStatuses()
  await expect(launches.launchRow(launchId)).toContainText('отменён')
  // у отменённого запуска действия в строке нет
  await expect(launches.rowCancel(launchId)).toHaveCount(0)
  const reg = await launchSessions(request, auth, launchId)
  expect(reg.items[0]!.status, 'статус сессии после отмены строкой').toBe('cancelled')
})

// ---- черновик запуска (заказчик 16.12): настройка на месте, «Повторить запуск» ----

test('черновик: исключить, добавить, выбрать ответственного → запуск с точным телом', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const subject = await staffMember(request, auth, DRAFT_SUBJECT_EMAIL)
  await resetFreshSessions(request, auth, subject.id)
  const assessor = await staffMember(request, auth, LINE_MANAGER.email)

  await login(page, USERS.admin)
  const wizard = new LaunchWizardPage(page)
  await wizard.openWizard()
  await wizard.selectGroup('backend')
  await wizard.search(subject.full_name.split(' ')[0]!)
  await wizard.show()

  const row = wizard.wizardRow(subject.full_name)
  await expect(row).toContainText('запустится')
  await expect(page.getByTestId('wizard-launch-count')).toHaveText('1')
  // дедлайн — в шапке черновика, до таблицы (заказчик 16.12: внизу списка терялся)
  await expect(wizard.deadline).toBeVisible()

  // исключить → счётчик 0 и «Запустить» недоступна; вернуть → снова 1
  await wizard.draftAction(subject.full_name, 'Исключить').click()
  await expect(page.getByTestId('wizard-launch-count')).toHaveText('0')
  await expect(page.getByTestId('btn-launch')).toBeDisabled()
  await wizard.draftAction(subject.full_name, 'Вернуть').click()
  await expect(page.getByTestId('wizard-launch-count')).toHaveText('1')

  // окно добавления предлагает только тех, кого система запустит (заказчик 16.12:
  // «нельзя включать сотрудников, которые находятся в стадии активного»): Ковалёв
  // упирается в минимальный период — в списке его нет, окно называет его среди
  // не показанных; добавление точки вне фильтров шага 1 — первым кандидатом
  await wizard.openAddDialog()
  await expect(wizard.addDialog).toContainText('Ковалёв Тимур')
  await expect(wizard.addDialogRow(KOVALEV_NAME)).toHaveCount(0)
  const candidate = wizard.addDialog.getByRole('row').nth(1)
  const candidateName = (await candidate.getByRole('cell').first().innerText())
    .split('\n')[0]!.trim()
  await candidate.getByRole('button', { name: 'Добавить', exact: true }).click()
  const added = wizard.wizardRow(candidateName)
  await expect(added).toContainText('запустится')
  // окно остаётся открытым (можно добавить ещё) — закрываем «Готово»
  await wizard.closeAddDialog()
  await wizard.draftAction(candidateName, 'Убрать').click()
  await expect(added).toHaveCount(0)

  // действующий soft — выбирается на месте, не тот, кого назначит система по умолчанию
  const picked = await wizard.pickResponsible(subject.id, 'soft', LINE_MANAGER_NAME)
  expect(picked).toBe(LINE_MANAGER_NAME)

  await wizard.setDeadline('2030-06-15')

  // точное тело запуска: только включённые строки, выбранный действующий, дедлайн;
  // черновик конвертируется — в теле его draft_id (запрос уходит подтверждением
  // модалки — ждём его вместе с кликом)
  await wizard.openLaunchConfirm()
  const { body } = await Promise.all([wizard.launchRequest(), wizard.confirmLaunch()]).then(([req]) => req)
  expect(body.employee_ids).toEqual([subject.id])
  expect(body.draft_id, 'запуск конвертирует черновик мастера').toBeGreaterThan(0)
  const responsibles = body.responsibles as
    { employee_id: number; type_code: string; responsible_id: number }[]
  expect(responsibles).toContainEqual(
    { employee_id: subject.id, type_code: 'soft', responsible_id: assessor.id })
  expect(responsibles.some((r) => r.type_code === 'hard'), 'hard-оценка — с действующим по умолчанию').toBe(true)
  expect(body.due_date).toBe('2030-06-15')
  await expect(page).toHaveURL(/\/admin\/reassessment\/\d+$/)
})

test('повторить запуск: строкой списка и из карточки — черновик с составом прежнего', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const emp = await staffMember(request, auth, LINE_MANAGER.email)
  await resetFreshSessions(request, auth, emp.id)
  const launchId = await launchFor(request, auth, emp.id)
  // реактивации нет (заказчик 16.12): отмена — исход для «Повторить запуск»
  // (Ф6: без причины и с чужим пресетом сервер отказывает — регресс одной строкой)
  const noReason = await request.post(`/api/v1/admin/launches/${launchId}/cancel`, { headers: auth })
  expect(noReason.status(), 'отмена запуска без причины — 422 (Ф6)').toBe(422)
  const wrongPreset = await request.post(`/api/v1/admin/launches/${launchId}/cancel`,
    { headers: auth, data: { reason: 'Цикл создан по ошибке' } })
  expect(wrongPreset.status(), 'отмена запуска чужим пресетом — 422 (Ф6)').toBe(422)
  const cancelled = await request.post(`/api/v1/admin/launches/${launchId}/cancel`,
    { headers: auth, data: { reason: REASON.launchCancel } })
  expect(cancelled.status(), 'отмена запуска миром').toBe(200)

  await login(page, USERS.admin)
  const launches = new ReassessmentPage(page)
  await launches.open()
  // отменённый запуск закрыт — по умолчанию спрятан (Т12): «Повторить запуск» — в «Все»
  await launches.showAllStatuses()
  // у отменённого — «Повторить запуск» строкой
  await expect(launches.rowCancel(launchId)).toHaveCount(0)
  await launches.rowRepeat(launchId).click()
  await expect(page.getByTestId('wizard-step-2')).toBeVisible()
  await expect(page.getByTestId('wizard-launch-count')).toHaveText('1')
  await expect(launches.wizardRow(emp.full_name)).toContainText('запустится')

  // тот же путь из карточки отменённого запуска
  await launches.openLaunch(launchId)
  await expect(launches.card.getByTestId('launch-status')).toHaveText('отменён')
  await expect(launches.cardRepeat).toBeVisible()
  await launches.cardRepeat.click()
  await expect(page.getByTestId('wizard-step-2')).toBeVisible()
  await expect(launches.wizardRow(emp.full_name)).toContainText('запустится')
})

test('черновик живёт на сервере: автосохранение, восстановление после перезагрузки, продолжение из списка, удаление', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const subject = await staffMember(request, auth, DRAFT_SUBJECT_EMAIL)
  await resetFreshSessions(request, auth, subject.id)

  await login(page, USERS.admin)
  const wizard = new LaunchWizardPage(page)
  await wizard.openWizard()
  await wizard.selectGroup('backend')
  await wizard.search(subject.full_name.split(' ')[0]!)
  // запрос создания черновика ждём заранее — он уходит через ~0,6 с после «Показать»
  const draftCreated = wizard.draftCreated()
  await wizard.show()
  await expect(wizard.wizardRow(subject.full_name)).toContainText('запустится')
  // автосохранение: черновик создан, состояние — «Сохранено в HH:MM»
  const draftId = await draftCreated
  await expect(wizard.crumbDraft).toContainText(`Черновик #${draftId}`)
  await expect(wizard.saveState).toContainText('Сохранено')
  // срок — вторая правка после создания: уходит обновлением черновика; ответ ждём
  // заранее — под нагрузкой PUT успевает уйти раньше, чем тест начнёт его ждать
  const saved = wizard.draftSaved(draftId)
  await wizard.setDeadline('2030-06-15')
  await saved

  // перезагрузка страницы: черновик восстановлен с сервера (заказчик 16.12:
  // «вернуться к нему в любой момент»)
  await page.reload()
  await expect(page.getByTestId('wizard-step-2')).toBeVisible()
  await expect(wizard.wizardRow(subject.full_name)).toContainText('запустится')
  await expect(wizard.deadline).toHaveValue('2030-06-15')
  await expect(wizard.crumbDraft).toContainText(`Черновик #${draftId}`)
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/launch-linkage/08-draft-resumed.png' })

  // список: строка «Черновик #N» со статусом «черновик», без галочки и отмены
  await wizard.open()
  await expect(wizard.draftRow(draftId)).toContainText('черновик')
  await expect(wizard.draftRow(draftId)).toContainText('2030-06-15')
  await expect(wizard.checkLaunch(draftId)).toHaveCount(0)
  await expect(wizard.rowCancel(draftId)).toHaveCount(0)
  // «Продолжить» — мастер с сохранённым составом
  await wizard.rowContinue(draftId).click()
  await expect(page.getByTestId('wizard-step-2')).toBeVisible()
  await expect(wizard.wizardRow(subject.full_name)).toBeVisible()

  // удаление черновика: подтверждение называет номер и необратимость
  await wizard.open()
  await wizard.rowDelete(draftId).click()
  await wizard.dialog().waitFor()
  await expect(wizard.dialog()).toContainText(`Удалить черновик #${draftId}?`)
  await expect(wizard.dialog()).toContainText('Настройки нельзя будет восстановить')
  await wizard.confirmDeleteDraft()
  await expect(wizard.draftRow(draftId)).toHaveCount(0)
})
