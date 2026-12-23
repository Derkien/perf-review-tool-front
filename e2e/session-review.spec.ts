import { expect, test, type APIRequestContext } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { adminAuth, allAssignments, employeeId, login, resetFreshSessions, USERS } from './helpers'
import { AssessmentSessionsPage } from './pages/AssessmentSessionsPage'
import { AssessmentsHubPage } from './pages/AssessmentsHubPage'

/**
 * Сессии «требуют разбора» (change assessment-session-review): принудительное
 * закрытие ставит системные оценки — утверждающий видит это до утверждения и
 * подтверждает осознанно; администратор находит такие сессии одним фильтром,
 * выгружает по фильтру и закрывает разбор диалогом «Разобрать сессию» — с правкой
 * оценок и результатом разбора (change assessment-review-correction).
 * Мир — сид scripts/seed_demo.py: Дзюба (dziuba_v_s@itgri.ru), утверждающий — Самородский.
 */

const SHOTS = 'e2e/screenshots/session-review'
const DZIUBA_EMAIL = 'dziuba_v_s@itgri.ru'
const HEAD = { email: 'samorodskiy_i_v@itgri.ru', role: 'functional-manager' } // утверждающий

/** строка реестра — только поля, которые проверяют сценарии */
type RegistryRow = { id: number; status: string; forced: boolean; defaults_at_close: number
                     needs_review: boolean; reviewed_at: string | null
                     review_resolution: string | null }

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
  const kinds = new Map<string, number[]>()
  for (const a of (await allAssignments(r, auth)).filter((x) => x.session_id === sessionId)) {
    const kind = a.kind === 'competency-self' ? 'self' : 'manager'
    // у стороны может быть несколько исполнителей (soft — двое): схему закрываем один раз
    const seen = new Set(kinds.get(kind) ?? [])
    for (const m of a.progress?.matrices ?? []) seen.add(m.matrix_id)
    kinds.set(kind, [...seen])
  }
  for (const [kind, matrixIds] of kinds) for (const matrix_id of matrixIds) {
    const resp = await r.post('/api/v1/admin/competency-reassessment/force-close', {
      headers: auth,
      data: { employee_id: DZIUBA, matrix_id, assessor_kind: kind, reason: 'Истёк срок разметки' } })
    expect(resp.status(), `force-close ${kind} ${matrix_id}: ${await resp.text()}`).toBe(200)
  }
  const row = await registryRow(r, sessionId)
  expect(row.status).toBe('pending_approval')
  expect(row.forced).toBe(true)
  expect(row.defaults_at_close).toBeGreaterThan(0)
  return sessionId
}

test('утверждающий: неполноценная сессия видна до утверждения, подтверждение поясняет последствия; строка «Требует разбора»', async ({ page, request }) => {
  const sessionId = await forcedSession(request)
  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page, HEAD)
  const hub = new AssessmentsHubPage(page)
  await hub.open()
  const row = hub.approvalRow(`#${sessionId}`)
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

  // у утвердившего — строка «Разбор сессии» в «Требует действия», с ссылкой на карточку
  await page.reload()
  const review = hub.reviewRow(`#${sessionId}`)
  await expect(review).toBeVisible()
  await expect(review).toContainText('Дзюба Владимир')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/03-hub-review-block.png` })
  // разбор — действие администратора: утверждающему строка даёт ссылку в карточку
  // сотрудника, а не действие, ведущее в отказ
  await expect(review.getByTestId('act-review')).toHaveCount(0)
  await expect(review.getByTestId('act-review-link'))
    .toHaveAttribute('aria-label', 'Открыть карточку сотрудника')
  await expect(review).toContainText('Оценки проверяет и правит администратор')
  expect((await registryRow(request, sessionId)).status).toBe('approved')
})

test('администратор: фильтр «требует разбора» находит, выгрузка по фильтру, разбор закрывается с правкой оценки', async ({ page, request }) => {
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

  // разбор: действие строки открывает диалог с отметками (системная самооценка —
  // «по норме грейда»); правка оценки — через окно с типовой причиной
  // (заказчик 16.12), результат — радиокнопками без предвыбора, закрытие —
  // через подтверждение
  const auth = await adminAuth(request)
  const grade = ((await (await request.get(`/api/v1/staff/employees/${DZIUBA}`,
    { headers: auth })).json()) as { grade: string }).grade
  const { grades } = await (await request.get('/api/v1/admin/settings/public',
    { headers: auth })).json() as { grades: string[] }
  const other = grades[(grades.indexOf(grade) + 1) % grades.length]
  await sessionsPage.rowReview(sessionId).click()
  await sessionsPage.openReviewDialog()
  const reviewDialog = sessionsPage.reviewDialog
  await expect(reviewDialog).toContainText(`Разбор сессии #${sessionId} — Дзюба Владимир`)
  await expect(reviewDialog.locator('[data-testid^="review-sys-self-"]').first()).toBeVisible()
  // сводка одной строкой над таблицей — «подката» больше нет
  await expect(reviewDialog.getByTestId('review-summary')).toContainText('системных оценок:')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/05-review-dialog.png` })
  // правка первой самооценки: смена значения открывает окно причины; вид не
  // предвыбран — без него «Исправить» недоступна; «смена решения» требует
  // пояснения, «ошибка в оценке» уходит без текста
  const firstRow = reviewDialog.locator('tbody tr').first()
  await sessionsPage.pickReviewMark('self', 0, other)
  const editDialog = sessionsPage.reviewEditDialog
  await expect(editDialog).toContainText('Самооценку сотрудника правит только администратор')
  await expect(editDialog).toContainText(other)
  await expect(sessionsPage.reviewEditOk).toBeDisabled()
  await sessionsPage.pickReviewEditKind('decision')
  await expect(sessionsPage.reviewEditExplanation()).toBeVisible()
  await expect(sessionsPage.reviewEditOk).toBeDisabled()
  await sessionsPage.pickReviewEditKind('error')
  await expect(sessionsPage.reviewEditExplanation()).toHaveCount(0)
  await expect(sessionsPage.reviewEditOk).toBeEnabled()
  await sessionsPage.reviewEditOk.click()
  await expect(editDialog).toBeHidden()
  // ячейка перечитана: системный тег ушёл только у этой строки, пометка по виду
  await expect(firstRow.locator('[data-testid^="review-sys-self-"]')).toHaveCount(0)
  await expect(firstRow.locator('[data-testid^="review-self-"]')).toContainText(other)
  await expect(firstRow).toContainText('исправлено · ошибка в оценке')
  await expect(reviewDialog.getByTestId('review-summary')).toContainText('исправлено: 1')
  // результат не предвыбран и сам не переключился: пока не выбрали — закрыть нельзя
  await expect(reviewDialog.locator('input[name="review-resolution"]:checked')).toHaveCount(0)
  await expect(sessionsPage.reviewClose).toBeDisabled()
  // выбрали «Скорректировано» — без комментария закрыть ещё нельзя
  await sessionsPage.pickReviewResolution('corrected')
  await expect(sessionsPage.reviewClose).toBeDisabled()
  await sessionsPage.reviewComment.fill('норма грейда не подтверждена — самооценка поправлена')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/06-review-corrected.png` })
  // закрытие — через подтверждение с воздействием словами
  await sessionsPage.reviewClose.click()
  const reviewConfirm = sessionsPage.reviewConfirm()
  await expect(reviewConfirm).toContainText('Системных оценок было:')
  await expect(reviewConfirm).toContainText('исправлено: 1')
  await reviewConfirm.getByRole('button', { name: 'Закрыть разбор' }).click()
  await expect(page.getByText('Разбор закрыт: скорректировано')).toBeVisible()
  await expect(reviewDialog).toBeHidden()
  // сессия уходит из фильтра «требует разбора»
  await expect(sessionsPage.row(`#${sessionId}`)).toHaveCount(0)
  await expect(sessionsPage.table.getByText('строк: 0')).toBeVisible()

  // без фильтра — та же сессия с пометкой «скорректировано · кто», без красной метки;
  // разбор закрыт — сессия закрыта, по умолчанию спрятана (Т12): смотрим в «Все»
  await sessionsPage.setNeedsReview(false)
  await sessionsPage.showAllStatuses()
  await expect(sessionsPage.needsReviewTag(sessionId)).toHaveCount(0)
  await expect(sessionsPage.reviewedNote(sessionId)).toContainText('скорректировано')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/07-registry-corrected.png` })
  const after = await registryRow(request, sessionId)
  expect(after.needs_review).toBe(false)
  expect(after.reviewed_at).toBeTruthy()
  expect(after.review_resolution).toBe('corrected')

  // у утвердившего этой сессии строки разбора больше нет. Смена роли —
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
  // строки разбора — в той же таблице; этой сессии там больше нет (другие могут остаться)
  await expect(hub.reviewRow(`#${sessionId}`)).toHaveCount(0)
})
