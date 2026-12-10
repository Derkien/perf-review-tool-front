import { expect, test, type APIRequestContext } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { adminAuth, employeeId, login, resetFreshSessions, USERS } from './helpers'
import { AssessmentSessionsPage } from './pages/AssessmentSessionsPage'
import { AssessmentsHubPage } from './pages/AssessmentsHubPage'

/**
 * Сессии «требуют разбора» (change assessment-session-review): принудительное
 * закрытие ставит системные оценки — утверждающий видит это до утверждения и
 * подтверждает осознанно; администратор находит такие сессии одним фильтром,
 * выгружает по фильтру и закрывает разбор действием «Разобрано».
 * Мир — сид scripts/seed_demo.py: Дзюба (dziuba_v_s@itgri.ru), утверждающий — Самородский.
 */

const SHOTS = 'e2e/screenshots/session-review'
const DZIUBA_EMAIL = 'dziuba_v_s@itgri.ru'
const HEAD = { email: 'samorodskiy_i_v@itgri.ru', role: 'functional-manager' } // утверждающий

/** строка реестра — только поля, которые проверяют сценарии */
type RegistryRow = { id: number; status: string; forced: boolean; defaults_at_close: number
                     needs_review: boolean; reviewed_at: string | null }

let DZIUBA = 0

test.beforeAll(async ({ request }) => {
  DZIUBA = await employeeId(request, DZIUBA_EMAIL)
})

/** строка сессии в реестре админа — статус и признаки */
async function registryRow(r: APIRequestContext, sessionId: number): Promise<RegistryRow> {
  const data = (await (await r.get('/api/v1/admin/competency-sessions', {
    headers: await adminAuth(r), params: { q: 'Дзюба', page_size: 200 } })).json()) as {
    items: RegistryRow[] }
  const row = data.items.find((x) => x.id === sessionId)
  expect(row, `сессия #${sessionId} в реестре`).toBeDefined()
  return row!
}

/** свежая сессия Дзюбы, все стороны закрыты принудительно → на утверждении с системными оценками */
async function forcedSession(r: APIRequestContext): Promise<number> {
  const auth = await adminAuth(r)
  await resetFreshSessions(r, auth, DZIUBA)
  const launched = await r.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: DZIUBA, goal: 'regular', reason: 'e2e: требует разбора' },
  })
  expect(launched.status(), `запуск сессии: ${await launched.text()}`).toBe(201)
  const sessionId = ((await launched.json()) as { id: number }).id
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
  const row = await registryRow(r, sessionId)
  expect(row.status).toBe('pending_approval')
  expect(row.forced).toBe(true)
  expect(row.defaults_at_close).toBeGreaterThan(0)
  return sessionId
}

test('утверждающий: неполноценная сессия видна до утверждения, подтверждение поясняет последствия; раздел «Требует разбора»', async ({ page, request }) => {
  const sessionId = await forcedSession(request)
  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page, HEAD)
  const hub = new AssessmentsHubPage(page)
  await hub.open()
  const row = hub.approvalTable.getByRole('row').filter({ hasText: `#${sessionId}` })
  await expect(row).toBeVisible()
  // метка неполноценности в строке очереди: системные оценки и принудительное закрытие
  await expect(hub.approvalMarks(sessionId)).toContainText('по норме:')
  await expect(hub.approvalMarks(sessionId)).toContainText('принудительно')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/01-hub-approval-marks.png` })

  // подтверждение называет признаки и то, что сессия попадёт в «Требует разбора»
  await row.getByRole('button', { name: `Утвердить сессию #${sessionId}` }).click()
  const confirm = page.getByRole('dialog').filter({ hasText: 'Требует разбора' })
  await expect(confirm).toContainText('по норме грейда')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/02-approve-confirm.png` })
  await confirm.getByRole('button', { name: 'Утвердить', exact: true }).click()
  await expect(page.getByText('Сессия утверждена')).toBeVisible()

  // у утвердившего — раздел «Требует разбора» с этой сессией и ссылкой на карточку
  await page.reload()
  await expect(hub.reviewBlock).toBeVisible()
  await expect(hub.reviewTable).toContainText(`#${sessionId}`)
  await expect(hub.reviewTable).toContainText('Дзюба Владимир')
  await expect(hub.reviewBlock.getByRole('link', { name: 'Открыть карточку' })).toHaveAttribute(
    'href', expect.stringContaining(`/staff/${DZIUBA}`))
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/03-hub-review-block.png` })
  expect((await registryRow(request, sessionId)).status).toBe('approved')
})

test('администратор: фильтр «требует разбора» находит, выгрузка по фильтру, «Разобрано» закрывает разбор', async ({ page, request }) => {
  // сессия утверждена (админ утверждает через API) — результат применён, разбор не закрыт
  const sessionId = await forcedSession(request)
  const approved = await request.post(`/api/v1/competencies/assessment-sessions/${sessionId}/approve`, {
    headers: await adminAuth(request) })
  expect(approved.status(), `approve: ${await approved.text()}`).toBe(200)
  expect((await registryRow(request, sessionId)).needs_review).toBe(true)

  await login(page, USERS.admin)
  const sessionsPage = new AssessmentSessionsPage(page)
  await sessionsPage.open()
  await sessionsPage.searchQ('Дзюба')
  await sessionsPage.setNeedsReview(true)
  await expect(sessionsPage.row(`#${sessionId}`)).toBeVisible()
  await expect(sessionsPage.needsReviewTag(sessionId)).toHaveText('требует разбора')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/04-registry-needs-review.png` })

  // выгрузка — xlsx строк текущего фильтра
  const [download] = await Promise.all([page.waitForEvent('download'), sessionsPage.exportBtn.click()])
  expect(download.suggestedFilename()).toMatch(/^assessment-sessions-\d{4}-\d{2}-\d{2}\.xlsx$/)
  expect((await readFile((await download.path())!)).byteLength).toBeGreaterThan(1000)

  // разбор закрывается с подтверждением; сессия уходит из фильтра
  await sessionsPage.rowReviewed(sessionId).click()
  const confirm = page.getByRole('dialog').filter({ hasText: 'Отметить «Разобрано»?' })
  await expect(confirm).toContainText('Дзюба Владимир')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/05-reviewed-confirm.png` })
  await confirm.getByRole('button', { name: 'Разобрано', exact: true }).click()
  await expect(page.getByText('Разобрано: 1 · пропущено: 0')).toBeVisible()
  await expect(sessionsPage.row(`#${sessionId}`)).toHaveCount(0)
  await expect(sessionsPage.table.getByText('строк: 0')).toBeVisible()

  // без фильтра — та же сессия с пометкой «разобрано», без красной метки
  await sessionsPage.setNeedsReview(false)
  await expect(sessionsPage.needsReviewTag(sessionId)).toHaveCount(0)
  await expect(sessionsPage.reviewedNote(sessionId)).toContainText('разобрано')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/06-registry-reviewed.png` })
  const after = await registryRow(request, sessionId)
  expect(after.needs_review).toBe(false)
  expect(after.reviewed_at).toBeTruthy()

  // у утвердившего этой сессии в «Требует разбора» её больше нет. Смена роли —
  // через перезагрузку: init-скрипт логина срабатывает только при загрузке
  // документа, hash-переход на тот же адрес его не перезагружает
  const hub = new AssessmentsHubPage(page)
  await login(page, HEAD)
  await hub.open()
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/competencies/review-queue')),
    page.reload(),
  ])
  await expect(page.getByRole('heading', { name: 'Оценки', level: 1 })).toBeVisible()
  // раздела с этой сессией нет — сам раздел может и остаться (другие сессии утверждающего)
  await expect(hub.reviewBlock.filter({ hasText: new RegExp(`#${sessionId}\\b`) }))
    .toHaveCount(0)
})
