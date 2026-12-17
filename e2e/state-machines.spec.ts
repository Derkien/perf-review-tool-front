import { expect, test, type APIRequestContext } from '@playwright/test'
import { adminAuth, employeeId, login, resetFreshSessions, USERS } from './helpers'
import { AssessmentSessionsPage } from './pages/AssessmentSessionsPage'
import { CycleSettingsPage } from './pages/CycleSettingsPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'
import { StateMachinesPage } from './pages/StateMachinesPage'

/**
 * Раздел «Стейт-машины» (openspec entity-state-transitions-journal): журнал переходов
 * с фильтрами-запросами, страницы типов с матрицей каталога (у цикла — схема стадий),
 * ссылки из интерфейсов (D9). Мир — сид scripts/seed_demo.py; переходы спек создаёт сам:
 * свежая сессия Бэкендова (backendov_b_b@itgri.ru, employee) даёт журнал реальный переход.
 */

const SHOTS = 'e2e/screenshots/state-machines'
const SUBJECT = { email: 'backendov_b_b@itgri.ru', name: 'Бэкендов Борис' }

/** свежая сессия сотрудника — источник реального перехода «Запустить сессию» в журнале */
async function freshSession(r: APIRequestContext, employeeIdNum: number): Promise<number> {
  const auth = await adminAuth(r)
  await resetFreshSessions(r, auth, employeeIdNum)
  const resp = await r.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: employeeIdNum, goal: 'regular' },
  })
  expect(resp.status(), `запуск сессии: ${await resp.text()}`).toBe(201)
  return ((await resp.json()) as { id: number }).id
}

test('журнал показывает реальные переходы; фильтр по типу, поиск и плашки уходят запросами', async ({ page, request }) => {
  const eid = await employeeId(request, SUBJECT.email)
  await freshSession(request, eid)

  await login(page, USERS.admin)
  const sm = new StateMachinesPage(page)
  await sm.open()
  // переход запуска сессии: сущность названа и действие подписано из каталога
  await expect(sm.journal).toContainText(SUBJECT.name)
  await expect(sm.journal).toContainText('Запустить сессию')

  // фильтр по типу — уходящий запрос entity_type=assessment_session
  const typeResp = sm.waitForJournalParam('entity_type', 'assessment_session')
  await sm.pickType('Ассесмент-сессия')
  expect((await typeResp).status()).toBe(200)
  // поиск по фамилии — параметр q (подстрока названия и номер сущности)
  const qResp = sm.waitForJournalParam('q', 'Бэкендов')
  await sm.filterQ.fill('Бэкендов')
  expect((await qResp).status()).toBe(200)
  // быстрые плашки — period_days=7 параметром
  const periodResp = sm.waitForJournalParam('period_days', '7')
  await sm.chip('period-7').click()
  expect((await periodResp).status()).toBe(200)
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/01-journal.png` })
})

test('страница типа: матрица из каталога и журнал типа; у цикла — схема над матрицей', async ({ page }) => {
  await login(page, USERS.admin)
  const sm = new StateMachinesPage(page)
  await sm.open()
  // страница типа через пункт меню группы «Стейт-машины»
  await sm.openViaMenu('Ассесмент-сессия', 'assessment_session')
  await expect(sm.matrix).toBeVisible()
  await expect(sm.workflowRow('annul')).toContainText('Аннулировать сессию')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/02-type-session.png` })

  await sm.openViaMenu('Цикл ревью', 'review_cycle')
  await expect(sm.matrix).toBeVisible()
  // у цикла над матрицей — знакомая схема стадий со значками заданий
  const badge = sm.assignmentBadge()
  await expect(badge).toBeVisible()
  const schemaBox = await page.locator('.wf-schema').boundingBox()
  const matrixBox = await sm.matrix.boundingBox()
  expect(schemaBox!.y, 'схема стоит выше матрицы').toBeLessThan(matrixBox!.y)
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/03-type-cycle.png` })
})

test('ссылки из интерфейсов ведут в раздел; «Переходы» сужает журнал до сущности', async ({ page, request }) => {
  const eid = await employeeId(request, SUBJECT.email)
  const sessionId = await freshSession(request, eid)

  await login(page, USERS.admin)
  const sm = new StateMachinesPage(page)
  const sessionsPage = new AssessmentSessionsPage(page)
  // из реестра сессий — на страницу типа сессии
  await sessionsPage.open()
  await sessionsPage.scope.getByTestId('sessions-state-machine-link').click()
  await sm.matrix.waitFor()
  expect(page.url()).toContain('/admin/state-machines/assessment_session')

  // из настроек цикла — на страницу цикла (схема переехала из настроек)
  const settings = new CycleSettingsPage(page)
  await settings.open()
  await page.getByTestId('cycle-state-machine-link').click()
  await sm.matrix.waitFor()
  expect(page.url()).toContain('/admin/state-machines/review_cycle')

  // из карточки сотрудника — «Переходы» с чипом «Сущность #N»
  const card = new EmployeeCardPage(page)
  await card.openComp(eid)
  await card.sessionCard.getByTestId('session-transitions-link').click()
  await sm.matrix.waitFor()
  expect(page.url()).toContain(`entity_id=${sessionId}`)
  await expect(sm.entityChip).toContainText(`Сущность #${sessionId}`)
})
