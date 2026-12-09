import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import { adminAuth, employeeId, login, resetFreshSessions, sessions, USERS } from './helpers'
import { AssignmentsPage } from './pages/AssignmentsPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'
import { StaffListPage } from './pages/StaffListPage'

/**
 * Машина состояний «сессия ↔ стороны ↔ задания» (change assessment-session-state-machine).
 * Сцена приёмки 08.12: заказчик запустил ассесмент, отменил в реестре все задания —
 * сессия осталась «в работе» без единого действия. Мир — сид scripts/seed_demo.py:
 * Дзюба (android, employee); оценки — Ковалёв и Логинов (soft), Гриценко (hard).
 */

const SHOTS = 'e2e/screenshots/session-state-machine'
const DZIUBA_EMAIL = 'dziuba_v_s@itgri.ru'

let DZIUBA = 0

test.beforeAll(async ({ request }) => {
  DZIUBA = await employeeId(request, DZIUBA_EMAIL)
})

/** свежая сессия Дзюбы с открытыми заданиями исполнителей */
async function freshSession(r: APIRequestContext): Promise<number> {
  const auth = await adminAuth(r)
  await resetFreshSessions(r, auth, DZIUBA)
  const resp = await r.post('/api/v1/competencies/assessment-sessions', {
    headers: auth,
    data: { employee_id: DZIUBA, goal: 'regular', reason: 'e2e: машина состояний' },
  })
  expect(resp.status(), `запуск сессии: ${await resp.text()}`).toBe(201)
  return ((await resp.json()) as { id: number }).id
}

async function openTaskIds(r: APIRequestContext, sessionId: number): Promise<number[]> {
  const reg = (await (await r.get('/api/v1/admin/assignments', {
    headers: await adminAuth(r), params: { page_size: 500 } })).json()) as {
      items: { id: number; session_id: number | null; status: string }[] }
  return reg.items
    .filter((a) => a.session_id === sessionId && ['pending', 'notified'].includes(a.status))
    .map((a) => a.id)
}

async function sessionStatus(r: APIRequestContext, sessionId: number): Promise<string | undefined> {
  return (await sessions(r, await adminAuth(r), DZIUBA)).find((s) => s.id === sessionId)?.status
}

/** сессия «на утверждении»: все стороны закрыты принудительно (действие реестра) */
async function pendingSession(r: APIRequestContext): Promise<number> {
  const sessionId = await freshSession(r)
  const auth = await adminAuth(r)
  const reg = (await (await r.get('/api/v1/admin/assignments', {
    headers: auth, params: { page_size: 500 } })).json()) as {
    items: { session_id: number | null; kind: string
             progress: { matrices: { matrix_id: number }[] } }[] }
  const kinds = new Map<string, number[]>()
  for (const a of reg.items.filter((x) => x.session_id === sessionId)) {
    const kind = a.kind === 'competency-self' ? 'self' : 'manager'
    // у стороны может быть несколько исполнителей (soft — двое): схему закрываем один раз
    const seen = new Set(kinds.get(kind) ?? [])
    for (const m of a.progress.matrices) seen.add(m.matrix_id)
    kinds.set(kind, [...seen])
  }
  for (const [kind, matrixIds] of kinds) for (const matrix_id of matrixIds) {
    const resp = await r.post('/api/v1/admin/competency-reassessment/force-close', {
      headers: auth, data: { employee_id: DZIUBA, matrix_id, assessor_kind: kind } })
    expect(resp.status(), `force-close ${kind} ${matrix_id}: ${await resp.text()}`).toBe(200)
  }
  expect(await sessionStatus(r, sessionId)).toBe('pending_approval')
  return sessionId
}

/** строка реестра — задание оценки hard: исполнитель Гриценко, объект Дзюба */
function hardRow(page: Page) {
  return page.getByTestId('assignments-table').getByRole('row')
    .filter({ hasText: 'Дзюба' }).filter({ hasText: 'Гриценко' }).first()
}

test('отмена всех заданий сессии из реестра отменяет сессию: карточка без «в работе», запуск доступен', async ({ page, request }) => {
  const sessionId = await freshSession(request)
  const ids = await openTaskIds(request, sessionId)
  expect(ids.length, 'у сессии есть открытые задания').toBeGreaterThan(0)

  await login(page, USERS.admin)
  const assignments = new AssignmentsPage(page)
  await assignments.open()
  // таблица перерисовывается после каждого выбора — чекбокс каждый раз ищем заново
  for (const id of ids) await page.getByTestId(`assignments-check-${id}`).click()
  await page.getByTestId('bulk-cancel').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Сессия ассесмента, в которой не останется открытых заданий, будет отменена.')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/01-bulk-cancel-modal.png` })
  await dialog.getByRole('button', { name: 'Отменить', exact: true }).click()
  await expect(page.getByText(`Применено: ${ids.length} из ${ids.length} · сессия отменена: #${sessionId}`))
    .toBeVisible()

  const card = new EmployeeCardPage(page)
  await card.open(DZIUBA)
  await expect(page.getByText('Сессии ассесмента нет')).toBeVisible()
  await expect(card.sessionStatus).toHaveCount(0)
  await expect(card.historyRow(`#${sessionId}`)).toContainText('отменена')
  await expect(card.startAssessmentBtn).toBeVisible()
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/02-session-cancelled.png`, fullPage: true })
  expect(await sessionStatus(request, sessionId)).toBe('cancelled')
  expect(await openTaskIds(request, sessionId)).toHaveLength(0)
})

test('отмена одного задания отклоняется до изменения данных: сторона не остаётся без исполнителя', async ({ page, request }) => {
  const sessionId = await freshSession(request)
  const before = await openTaskIds(request, sessionId)

  await login(page, USERS.admin)
  const assignments = new AssignmentsPage(page)
  await assignments.open()
  await hardRow(page).locator('[data-testid="row-cancel"]').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Что: отмена задания')
  await dialog.getByRole('button', { name: 'Отменить задание' }).click()
  await expect(page.locator('.p-toast')
    .getByText(/отмена оставит без исполнителя стороны .*сессии #\d+ .*оценка hard/).first()).toBeVisible()
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/03-partial-cancel-refused.png` })

  expect(await openTaskIds(request, sessionId)).toEqual(before)
  expect(await sessionStatus(request, sessionId)).toBe('open')
})

test('принудительное закрытие из реестра закрывает сторону системой — «Закрыта принудительно», а не ожидает исполнителя', async ({ page, request }) => {
  await freshSession(request)
  await login(page, USERS.admin)
  const assignments = new AssignmentsPage(page)
  await assignments.open()
  await hardRow(page).locator('[data-testid="row-force-close"]').first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Если сторона после этого полна — она закроется принудительно')
  await dialog.getByRole('button', { name: 'Закрыть принудительно' }).click()
  await expect(page.getByText(/Проставлено системных отметок: \d+ · сторона закрыта принудительно/)).toBeVisible()

  const card = new EmployeeCardPage(page)
  await card.open(DZIUBA)
  await expect(page.getByTestId('manager-forced-hard')).toHaveText('Закрыта принудительно')
  // самооценка и soft ещё в работе — сессия не ушла на утверждение
  await expect(card.sessionStatus).toHaveText('в работе')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/04-forced-side.png` })
})

test('сессия «на утверждении» — активная: в карточке нет запуска, в списке сотрудник выпадает из «можно запустить», запуск отклоняется', async ({ page, request }) => {
  await pendingSession(request)

  await login(page, USERS.admin)
  const card = new EmployeeCardPage(page)
  await card.open(DZIUBA)
  await expect(card.sessionStatus).toHaveText('на утверждении')
  await expect(card.startAssessmentBtn).toHaveCount(0)
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/05-pending-active.png`, fullPage: true })

  const staff = new StaffListPage(page)
  await staff.open()
  await expect(staff.rows('Дзюба').first()).toBeVisible()
  await staff.onlyStartable()
  await expect(staff.rows('Дзюба')).toHaveCount(0)
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/06-pending-not-startable.png` })

  // одна активная сессия на сотрудника: запуск отклоняется тем же текстом, что и блокировка
  const refused = await request.post('/api/v1/competencies/assessment-sessions', {
    headers: await adminAuth(request), data: { employee_id: DZIUBA, goal: 'regular' } })
  expect(refused.status()).toBe(409)
  expect(((await refused.json()) as { detail: string }).detail).toContain('сессия на утверждении уже есть')
})
