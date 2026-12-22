import { expect, test, type APIRequestContext } from '@playwright/test'
import { adminAuth, confirmSide, employeeId, login, markAll, resetFreshSessions,
  sideExecutor, USERS } from './helpers'
import { AssessmentSessionsPage } from './pages/AssessmentSessionsPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'
import { SessionHistoryPage } from './pages/SessionHistoryPage'

/**
 * Правило Н12 (гвард e2e:session-history.spec.ts): у сессии ассесмента — одна
 * страница-агрегат всех действий (кто оценил, завершил, заменил, переназначил) с
 * типом события, актором и переходом к сущности; из карточки сессии — «История →»;
 * в реестре сессий — значок истории в строке. Мир — сид scripts/seed_demo.py:
 * свежая сессия Бэкендова + отметка и подтверждение стороны дают ленте события
 * разных типов. Доступ — право управления матрицами (Ф2): без права страницы нет.
 */

const SUBJECT = { email: 'backendov_b_b@itgri.ru', name: 'Бэкендов Борис' }

/** свежая сессия с жизнью: запуск, отметка и подтверждение manager-стороны —
 *  её действующим ИЗ СТОРОНЫ сессии: в сиде soft-стороны Бэкендова это Ковалёв, а более
 *  ранние спеки меняют активную soft-версию и её реестр — «Логинов = действующий»
 *  держался только на чужом остатке (22.12: на стеке без тех спек — 403 на отметке) */
async function livedSession(r: APIRequestContext, eid: number): Promise<number> {
  const auth = await adminAuth(r)
  await resetFreshSessions(r, auth, eid)
  const resp = await r.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: eid, goal: 'regular' },
  })
  expect(resp.status(), `запуск сессии: ${await resp.text()}`).toBe(201)
  const { id } = (await resp.json()) as { id: number }
  const executor = await sideExecutor(r, auth, eid, id, 'soft')
  await markAll(r, executor, eid, id, ['soft'], 'manager')
  expect(await confirmSide(r, executor, eid, id, 'manager', 'soft'),
    `подтверждение soft исполнителем ${executor.email}`).toBe(200)
  return id
}

test('Н12: «История →» с карточки сессии открывает страницу-агрегат; лента — события разных типов с типом, актором и переходом', async ({ page, request }) => {
  const eid = await employeeId(request, SUBJECT.email)
  const sessionId = await livedSession(request, eid)

  await login(page, USERS.admin)
  const card = new EmployeeCardPage(page)
  await card.openComp(eid)
  const historyResp = page.waitForResponse((r) =>
    r.url().includes(`/api/v1/competencies/assessment-sessions/${sessionId}/history`))
  await card.sessionCard.getByTestId('session-transitions-link').click()
  expect((await historyResp).status()).toBe(200)

  const history = new SessionHistoryPage(page)
  await history.expectUrl(sessionId)
  await expect(history.subject).toContainText(SUBJECT.name)
  // события разных типов: запуск сессии, сторона, отметки
  await expect(history.table).toContainText('Сессия запущена')
  await expect(history.table).toContainText('Сторона «soft»')
  await expect(history.table).toContainText('Отметка')
  // у события есть тип и переход к сущности (значок «открыть карточку»)
  expect(await history.rows().count()).toBeGreaterThan(2)
  await expect(history.openCard('mark').first()).toBeVisible()
  // фильтры по типу и актору — в блоке таблицы (Т2/Т3)
  await expect(history.typeFilter).toBeVisible()
  await expect(history.actorFilter).toBeVisible()
})

test('Н12: в реестре сессий у строки есть значок истории — ведёт на страницу этой сессии', async ({ page, request }) => {
  const eid = await employeeId(request, SUBJECT.email)
  const sessionId = await livedSession(request, eid)

  await login(page, USERS.admin)
  const sessionsPage = new AssessmentSessionsPage(page)
  await sessionsPage.open()
  await sessionsPage.scope.getByTestId(`row-history-${sessionId}`).click()
  const history = new SessionHistoryPage(page)
  await history.expectUrl(sessionId)
  await expect(history.table).toContainText('Сессия запущена')
})

test('Ф2: без права управления матрицами страницы нет и запроса нет (guard уводит на свою домашнюю)', async ({ page, request }) => {
  const eid = await employeeId(request, SUBJECT.email)
  const sessionId = await livedSession(request, eid)

  await login(page, USERS.employee)
  await page.goto(`/#/sessions/${sessionId}`)
  // право раньше запроса: лента не открывается, остались на своей стартовой
  await expect(page).not.toHaveURL(new RegExp('#/sessions/'))
})
