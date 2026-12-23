import { test, expect, type APIRequestContext } from '@playwright/test'
import { adminAuth, employeeId, login, resetFreshSessions, sessions, USERS } from './helpers'
import { AssessmentSessionsPage } from './pages/AssessmentSessionsPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'
import { StateMachinesPage } from './pages/StateMachinesPage'
import { StaffListPage } from './pages/StaffListPage'

/**
 * Реестр сессий администратора (change assessment-session-admin-registry).
 * Сцена приёмки 09.12: ошибочная сессия останавливается с причиной из справочника —
 * точечно из реестра, массово; одно действие снимает и результат завершённой:
 * цена показана до нажатия, затем повторное «точно?». Список больше пяти — ссылкой
 * на «Сотрудников»; в карточке действия с сессией — колонкой справа.
 * Мир — сид scripts/seed_demo.py: Дзюба (dziuba_v_s@itgri.ru, employee).
 */

const SHOTS = 'e2e/screenshots/session-admin-registry'
const DZIUBA_EMAIL = 'dziuba_v_s@itgri.ru'
const BACKENDOV_EMAIL = 'backendov_b_b@itgri.ru'
const REASON = 'Схема разметки изменилась'
const OTHER_REASON = 'Ошибка запуска'
const COMMENT = 'e2e: запущена по устаревшей схеме'

let DZIUBA = 0

test.beforeAll(async ({ request }) => {
  DZIUBA = await employeeId(request, DZIUBA_EMAIL)
})

/** свежая открытая сессия Дзюбы */
async function freshSession(r: APIRequestContext): Promise<number> {
  const auth = await adminAuth(r)
  await resetFreshSessions(r, auth, DZIUBA)
  const resp = await r.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: DZIUBA, goal: 'regular', reason: 'e2e: реестр' },
  })
  expect(resp.status(), `запуск сессии: ${await resp.text()}`).toBe(201)
  return ((await resp.json()) as { id: number }).id
}

/** завершённая сессия с результатом: свежезапущенную закрывает админ (применён результат) */
async function completedSession(r: APIRequestContext): Promise<number> {
  const sessionId = await freshSession(r)
  const resp = await r.patch(`/api/v1/competencies/assessment-sessions/${sessionId}/close`, {
    headers: await adminAuth(r),
  })
  expect(resp.status(), `закрытие сессии: ${await resp.text()}`).toBe(200)
  expect(await sessionStatus(r, sessionId)).toBe('completed')
  return sessionId
}

async function sessionStatus(r: APIRequestContext, sessionId: number): Promise<string | undefined> {
  return (await sessions(r, await adminAuth(r), DZIUBA)).find((s) => s.id === sessionId)?.status
}

test('матрица переходов: аннулирование — одно действие из пяти состояний, строки «результаты» нет', async ({ page }) => {
  await login(page, USERS.admin)
  // матрица — на странице машины раздела «Схемы переходов», за переключателем «Таблица»
  // (по умолчанию страница открывается на графике)
  const sm = new StateMachinesPage(page)
  await sm.openType('assessment_session')
  await sm.pickView('Таблица')

  const annulRow = sm.workflowRow('annul')
  await expect(annulRow).toContainText('Аннулировать сессию')
  // одно действие: из активных состояний и из состояний с результатом
  await expect(annulRow.getByText('→ аннулирована')).toHaveCount(5)
  await expect(annulRow.getByText('без смены')).toHaveCount(0)
  // отдельного «аннулировать результаты» нет — результат снимается тем же действием
  await expect(sm.matrix.getByTestId('sm-row-annul_results')).toHaveCount(0)
  // подробности перехода в раскрытии строки
  await annulRow.locator('.p-datatable-row-toggle-button').click()
  await expect(page.getByText(/причина обязательна/i).first()).toBeVisible()
  // таблица с внутренней прокруткой — раскрытая строка целиком в кадре
  await annulRow.locator('xpath=following-sibling::tr[1]').scrollIntoViewIfNeeded()
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/01-workflow-matrix.png` })
})

test('аннулирование активной сессии из реестра: причина из справочника, ссылки-«изучить» в соседней вкладке, «аннулирована» в реестре и в карточке', async ({ page, request }) => {
  const sessionId = await freshSession(request)
  // модалка выше 720px: скриншоты — на высоте, где она видна целиком
  await page.setViewportSize({ width: 1280, height: 900 })

  await login(page, USERS.admin)
  const sessionsPage = new AssessmentSessionsPage(page)
  await sessionsPage.open()
  await sessionsPage.searchQ('Дзюба')
  const row = sessionsPage.row(`#${sessionId}`)
  await expect(row).toBeVisible()
  await expect(sessionsPage.sessionStatus(sessionId)).toHaveText('в работе')

  await sessionsPage.rowAnnul(sessionId).click()
  await sessionsPage.openAnnulDialog()
  // одна сессия названа в заголовке — номер, сотрудник, дата; состава «кого» в теле нет;
  // кнопка недоступна без причины из справочника
  await expect(sessionsPage.annulDialog).toContainText(`Аннулировать сессию #${sessionId} — Дзюба`)
  await expect(sessionsPage.annulDialog).toContainText(/, от \d{2}\.\d{2}\.\d{4}/)
  await expect(sessionsPage.annulImpact).toHaveCount(0)
  await expect(sessionsPage.annulResultsNote).toHaveCount(0)
  await expect(sessionsPage.annulConfirm).toBeDisabled()

  // ссылки-«изучить» до решения — в соседней вкладке, окно остаётся открытым
  await expect(sessionsPage.annulVersionLink).toHaveAttribute('target', '_blank')
  await expect(sessionsPage.annulVersionLink).toHaveAttribute('href', /\/admin\/schemas$/)
  await expect(sessionsPage.annulNotifiedLink).toHaveAttribute('href', /\/staff\?ids=/)
  await expect(sessionsPage.annulMarksLink).toHaveAttribute('href', new RegExp(`/staff/\\d+\\?session=${sessionId}$`))
  await expect(sessionsPage.annulTasksLink).toBeVisible()
  const [tasksTab] = await Promise.all([
    page.waitForEvent('popup'),
    sessionsPage.annulTasksLink.click(),
  ])
  // в соседней вкладке — реестр заданий этой сессии с чипом-снятием
  await expect(tasksTab.getByTestId('filter-sessions-chip')).toContainText(`сессия #${sessionId}`)
  await tasksTab.close()
  await expect(sessionsPage.annulDialog).toBeVisible()

  // комментарий сам по себе кнопку не включает
  await sessionsPage.annulComment.fill(COMMENT)
  await expect(sessionsPage.annulConfirm).toBeDisabled()
  await sessionsPage.pickReason(OTHER_REASON)
  await expect(sessionsPage.annulConfirm).toBeEnabled()
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/02-annul-dialog.png` })
  await sessionsPage.annulConfirm.click()
  // активная сессия — без второго «точно?»: результата ещё нет
  await expect(page.getByText(/Аннулировано: 1 · пропущено: 0/)).toBeVisible()
  // аннулированная закрыта — по умолчанию спрятана (Т12), строку смотрим в «Все»
  await sessionsPage.showAllStatuses()
  await expect(sessionsPage.sessionStatus(sessionId)).toHaveText('аннулирована')
  await expect(sessionsPage.sessionEndReason(sessionId)).toHaveText(OTHER_REASON)
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/03-annulled-row.png` })

  // карточка: активной сессии нет, в истории — «аннулирована» с причиной
  const card = new EmployeeCardPage(page)
  await card.open(DZIUBA)
  await expect(page.getByText('Сессии ассесмента нет')).toBeVisible()
  await expect(card.historyRow(`#${sessionId}`)).toContainText('аннулирована')
  await expect(card.historyRow(`#${sessionId}`)).toContainText(OTHER_REASON)
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/04-card-annulled.png`, fullPage: true })
  expect(await sessionStatus(request, sessionId)).toBe('annulled')
})

test('аннулирование завершённой сессии: цена до нажатия, повторное «точно?», причина — фильтр реестра', async ({ page, request }) => {
  const sessionId = await completedSession(request)
  await page.setViewportSize({ width: 1280, height: 900 })

  await login(page, USERS.admin)
  const sessionsPage = new AssessmentSessionsPage(page)
  await sessionsPage.open()
  // завершённая закрыта — по умолчанию спрятана (Т12): ищем её в «Все»
  await sessionsPage.showAllStatuses()
  await sessionsPage.searchQ('Дзюба')
  await expect(sessionsPage.row(`#${sessionId}`)).toBeVisible()
  await sessionsPage.checkRow(sessionId)
  await sessionsPage.bulkAnnul.click()
  await sessionsPage.openAnnulDialog()
  // цена аннулирования — в «Что будет» до нажатия; режима-галочки нет
  await expect(sessionsPage.annulResultsNote)
    .toContainText('1 сотруднику понадобится переоценка')
  await expect(page.getByTestId('annul-with-results')).toHaveCount(0)
  await sessionsPage.pickReason(REASON)
  await sessionsPage.annulComment.fill(COMMENT)
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/05-results-dialog.png` })

  await sessionsPage.annulConfirm.click()

  // повторное подтверждение (useAppConfirm — отдельная модалка) называет цену;
  // отмена в нём не шлёт запрос — окно аннулирования открыто, сессия не тронута
  const confirmDialog = page.getByRole('dialog').filter({ hasText: 'Точно аннулировать?' })
  await expect(confirmDialog).toBeVisible()
  await expect(confirmDialog).toContainText('1 сотруднику понадобится переоценка')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/06-results-confirm.png` })
  await confirmDialog.getByRole('button', { name: 'Отмена' }).click()
  await expect(confirmDialog).toBeHidden()
  await expect(sessionsPage.annulConfirm).toBeVisible()
  expect(await sessionStatus(request, sessionId)).toBe('completed')

  await sessionsPage.annulConfirm.click()
  await expect(confirmDialog).toBeVisible()
  await confirmDialog.getByRole('button', { name: 'Аннулировать' }).click()
  await expect(page.getByText(/Аннулировано: 1 · пропущено: 0/)).toBeVisible()
  // после аннулирования сессия закрыта: состояние уже «Все» (нажато выше) — строка на месте
  await expect(sessionsPage.sessionStatus(sessionId)).toHaveText('аннулирована')
  await expect(sessionsPage.sessionEndReason(sessionId)).toHaveText(REASON)
  // результат завершённой снят — пометка в строке
  await expect(sessionsPage.table.getByTestId(`session-result-withdrawn-${sessionId}`))
    .toHaveText('результат снят')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/07-results-annulled.png` })
  expect(await sessionStatus(request, sessionId)).toBe('annulled')

  // причина из справочника — фильтр реестра: находит по значению
  await sessionsPage.pickEndReason(REASON)
  await expect(sessionsPage.row(`#${sessionId}`)).toBeVisible()
  await sessionsPage.pickEndReason(OTHER_REASON)
  await expect(sessionsPage.row(`#${sessionId}`)).toHaveCount(0)
  await expect(sessionsPage.table.getByText('строк: 0')).toBeVisible()
})

test('карточка: действия с сессией — колонкой справа, «Аннулировать» внизу за отделителем; узкий экран — под строками', async ({ page, request }) => {
  await freshSession(request)
  await login(page, USERS.admin)
  const card = new EmployeeCardPage(page)
  await card.open(DZIUBA)
  const annul = page.getByTestId('annul-session-btn')
  const actions = page.getByTestId('session-actions')
  await expect(annul).toBeVisible()

  // широкий экран: колонка действий правее заголовка сессии, не в его строке
  const [col, head] = await Promise.all([actions.boundingBox(), card.sessionStatus.boundingBox()])
  expect(col!.x).toBeGreaterThanOrEqual(head!.x + head!.width)
  // разрушительное — ниже любой другой кнопки колонки
  const annulBox = (await annul.boundingBox())!
  for (const other of await actions.locator('.p-button:not([data-testid="annul-session-btn"])').all()) {
    const box = (await other.boundingBox())!
    expect(annulBox.y).toBeGreaterThanOrEqual(box.y + box.height)
  }
  await card.sessionCard.scrollIntoViewIfNeeded()
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/08-card-actions.png` })

  // узкий экран: колонка уходит под строки блока — кнопки строкой, ничего не заезжает
  await page.setViewportSize({ width: 700, height: 900 })
  const [colN, headN] = await Promise.all([actions.boundingBox(), card.sessionStatus.boundingBox()])
  expect(colN!.y).toBeGreaterThanOrEqual(headN!.y + headN!.height)
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/09-card-actions-narrow.png` })
  await page.setViewportSize({ width: 1280, height: 720 })
})

test('«Сотрудники» по ссылке: только сотрудники из ссылки с пометкой; «Показать всех» снимает ограничение', async ({ page, request }) => {
  const backendov = await employeeId(request, BACKENDOV_EMAIL)
  await login(page, USERS.admin)
  await page.goto(`/#/staff?ids=${DZIUBA},${backendov}`)
  const staff = new StaffListPage(page)
  await staff.table.waitFor()
  // колонка «ФИО» (вторая после чекбокса): «Ковалёв» — ещё и руководитель Дзюбы в колонке «Рукль»
  const nameCell = (name: string) => staff.table.locator('tbody td:nth-child(2)')
    .filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) })
  await expect(nameCell('Дзюба Владимир')).toHaveCount(1)
  await expect(nameCell('Бэкендов Борис')).toHaveCount(1)
  await expect(nameCell('Ковалёв Тимур')).toHaveCount(0)
  const note = page.getByTestId('staff-link-note')
  await expect(note).toContainText('показано 2 из 2')
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/10-staff-by-link.png` })

  await page.getByTestId('staff-link-clear').click()
  await expect(note).toBeHidden()
  await expect(nameCell('Ковалёв Тимур')).toHaveCount(1)
  expect(page.url()).not.toContain('ids=')
})
