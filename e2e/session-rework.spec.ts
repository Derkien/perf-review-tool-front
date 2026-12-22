import { expect, test } from '@playwright/test'
import { adminAuth, confirmSide, employeeId, login, markAll, resetFreshSessions,
  sessions, sideComment, staffEmail, userAuth } from './helpers'
import { AssessmentsHubPage } from './pages/AssessmentsHubPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'
import { NotificationsPage } from './pages/NotificationsPage'

/**
 * Возврат на доработку, задания, комментарии — приёмочный ТЗ 23.11 (change 3 v5),
 * путь исполнителя целиком через UI на эфемерном e2e-стеке:
 * утверждающий (определён по правилу, без явного назначения) возвращает сторону
 * из хаба → исполнителю «требует действия» с комментарием возврата и deep link'ом
 * прямо на разметку нужного типа → комментарий к этапу обязателен к завершению →
 * уведомление с комментарием ведёт туда же → повторное завершение возвращает
 * утверждение. Действия «Утвердить» / «Вернуть на доработку» не тронуты.
 *
 * Исполнитель soft берётся ИЗ СТОРОНЫ СЕССИИ: более ранние спеки меняют активную
 * soft-версию и её реестр ответственных — «сид-Ковалёв» в общем сюите не гарантия.
 */
const DZUBA = { email: 'dziuba_v_s@itgri.ru', role: 'employee' }
const GRITSENKO = { email: 'gritsenko_o_v@itgri.ru', role: 'functional-manager' } // hard
const HEAD = { email: 'samorodskiy_i_v@itgri.ru', role: 'functional-manager' } // рукль тимлида Дзюбы
const REWORK = 'Уточните оценку по коммуникации'
const toast = (page: import('@playwright/test').Page) => page.locator('.p-toast')

/** открытые задания утверждения по сотруднику у пользователя */
async function approvalOpen(request: import('@playwright/test').APIRequestContext,
                            who: { email: string; role: string }, employeeId: number) {
  const mine = (await (await request.get('/api/v1/assignments/mine', {
    headers: await userAuth(request, who) })).json()) as
    { kind: string; status: string; subject?: { id: number } }[]
  return mine.filter((a) => a.kind === 'assessment-approval' && a.subject?.id === employeeId
    && ['pending', 'notified'].includes(a.status))
}

test('возврат: задание исполнителю с комментарием и deep link; комментарий обязателен; уведомление', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const dzuba = await employeeId(request, DZUBA.email)
  await resetFreshSessions(request, auth, dzuba)
  const launched = await request.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: dzuba, goal: 'regular', reason: 'e2e: возврат на доработку' } })
  expect(launched.status(), `сессия: ${await launched.text()}`).toBe(201)
  const sessionId = (await launched.json() as { id: number }).id
  const headId = ((await (await request.get('/api/v1/auth/me',
    { headers: await userAuth(request, HEAD) })).json()) as { id: number }).id

  // 1. утверждающий определён без явного назначения: рукль линейного рукля Дзюбы
  let sess = (await sessions(request, auth, dzuba)).find((s) => s.id === sessionId)!
  expect(sess.approver?.full_name).toBe('Самородский Иван')
  const softSide = sess.sides.find((s) => s.role === 'manager' && s.type_code === 'soft')!
  // работает действующий стороны (change assessment-session-responsibles)
  const acting = softSide.acting_employee_id!
  expect(acting, 'у soft-стороны есть действующий').toBeTruthy()
  expect(acting, 'утверждающий не участвует в оценке: действующий не он').not.toBe(headId)
  const executor = {
    email: await staffEmail(request, auth, acting),
    role: 'line-manager',  // права подтверждения soft — по роли
  }

  // 2. все стороны размечены, прокомментированы и подтверждены → на утверждении
  await markAll(request, DZUBA, dzuba, sessionId, ['hard', 'soft'], 'self')
  await markAll(request, GRITSENKO, dzuba, sessionId, ['hard'], 'manager')
  await markAll(request, executor, dzuba, sessionId, ['soft'], 'manager')
  expect(await confirmSide(request, DZUBA, dzuba, sessionId, 'self')).toBe(200)
  expect(await confirmSide(request, GRITSENKO, dzuba, sessionId, 'manager', 'hard')).toBe(200)
  expect(await confirmSide(request, executor, dzuba, sessionId, 'manager', 'soft')).toBe(200)

  // 3. утверждающий возвращает soft из хаба: выбрать только soft, комментарий обязателен
  await login(page, HEAD)
  const hub = new AssessmentsHubPage(page)
  await hub.open()
  const approvalRow = hub.approvalRow('Дзюба')
  await expect(approvalRow).toBeVisible()
  await expect(approvalRow.getByRole('button', { name: `Утвердить сессию #${sessionId}` })).toBeVisible()
  await approvalRow.getByRole('button', { name: `Вернуть на доработку сессию #${sessionId}` }).click()
  const dialog = page.getByTestId('return-dialog')
  await dialog.locator('[data-testid="return-side-self"]').click()  // по умолчанию выбраны все — снять лишние
  await dialog.locator('[data-testid="return-side-manager-hard"]').click()
  await dialog.locator('textarea').fill(REWORK)
  await dialog.getByTestId('return-confirm').click()
  await expect(page.getByText('Сессия возвращена на доработку')).toBeVisible()
  await expect(hub.approvalRow('Дзюба')).toHaveCount(0)
  // задание утверждения снято вместе со статусом: утверждающему нечего утверждать
  expect(await approvalOpen(request, HEAD, dzuba)).toHaveLength(0)

  // 4. исполнителю — «требует действия» с комментарием возврата; счётчики = списку
  await login(page, executor)
  // login() кладёт токен init-скриптом — срабатывает только при загрузке документа,
  // а хаб уже открыт под утверждающим (goto на тот же адрес сменил бы лишь хэш)
  await page.goto('about:blank')
  await hub.open()
  const row = hub.taskRow('Дзюба', 'Оценка · soft')
  await expect(row.getByTestId('state-active')).toBeVisible()
  await expect(row.getByTestId('return-comment')).toHaveText(`Возвращено на доработку: «${REWORK}»`)
  // цель и срок сессии — прямо в строке задания (спека change 3)
  await expect(row.getByTestId('session-goal')).toContainText('цель: плановый · до ')
  // прежнее закрытое задание этой стороны не «моя часть готова»: в «Ожидают» Дзюбы нет
  await hub.selectState('Ожидают')
  await expect(hub.row('Дзюба')).toHaveCount(0)
  await hub.selectState('Требует действия')
  const activeN = String(await hub.table.locator('tbody tr').count())
  expect(Number(activeN), 'возвращённое задание активно').toBeGreaterThanOrEqual(1)
  await expect(hub.chip('Требует действия')).toContainText(`· ${activeN}`)
  // бейдж меню считает только задания (подсказка раздела): «Анкета сотрудника» — решение
  // руководителя, не задание; в списке действующего она есть, пока сидовая анкета его
  // подчинённого ждёт решения (22.12: 4 строки, бейдж 3)
  const tasks = Number(activeN)
    - await hub.table.locator('tbody tr').filter({ hasText: 'Анкета сотрудника' }).count()
  expect(tasks, 'возвращённое задание — в счётчике меню').toBeGreaterThanOrEqual(1)
  await expect(hub.menuBadge.first()).toHaveText(String(tasks))
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/rework/01-hub-returned.png', fullPage: true })

  // 5. deep link: сразу разметка soft этого сотрудника, форма открыта — без поиска в списке
  await row.getByRole('button', { name: 'Заполнить' }).click()
  const deepLink = new RegExp(`#/staff/${dzuba}/comp\\?edit=1&type=soft$`)
  await expect(page).toHaveURL(deepLink)
  const card = new EmployeeCardPage(page)
  await expect(card.markForm).toBeVisible()
  await expect(card.markForm).toContainText('Софты')
  await expect(card.sessionStatus).toContainText('в работе')
  await expect(page.getByTestId('manager-returned-soft')).toContainText('возвращена')
  await expect(page.getByTestId('session-approver')).toContainText('Самородский')
  await expect(page.getByTestId('side-comment')).toBeVisible()
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/rework/02-deeplink-form.png', fullPage: true })

  // 6. комментарий обязателен: прежний снят (оценку переписали) — «Завершить»
  //    предлагает заполнить и открывает форму на этапе без комментария
  await sideComment(request, executor, sessionId, 'manager', 'soft', '')
  await card.openCompAs(executor, dzuba)
  await card.selectType('Софты')
  await card.finishBtn.click()  // форма закрыта, разметка целая
  await expect(toast(page)).toContainText('Нужен комментарий к этапу')
  await expect(card.markForm).toBeVisible()
  await expect(card.sessionStatus).toContainText('в работе')
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/rework/03-comment-required.png', fullPage: true })
  const text = 'Коммуникация подтверждена: провёл ретро команды'
  await page.getByTestId('side-comment').fill(text)
  await expect(page.getByTestId('side-comment-counter')).toHaveText(`${text.length} / 500`)
  // «Завершить» с несохранённым комментарием: комментарий уходит первым, затем подтверждение
  await card.finishBtn.click()
  await expect(page.getByText('Сторона подтверждена')).toBeVisible()
  await expect(card.sessionStatus).toContainText('на утверждении')
  sess = (await sessions(request, auth, dzuba)).find((s) => s.id === sessionId)!
  expect(sess.status).toBe('pending_approval')
  expect(sess.sides.find((s) => s.role === 'manager' && s.type_code === 'soft')!.status).toBe('submitted')

  // 7. уведомление исполнителю — с комментарием утверждающего; «Открыть» — тот же deep link
  const notifications = new NotificationsPage(page)
  await notifications.open()
  const note = notifications.item('возвращена на доработку')
  await expect(note).toContainText(REWORK)
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/rework/04-notification.png' })
  // строка не кнопка (notifications-journal-table): переход — действием «Открыть»
  await notifications.openItem('возвращена на доработку')
  await expect(page).toHaveURL(deepLink)

  // 8. у исполнителя действий нет: задание — в «Ожидают» (сессия на утверждении);
  //    утверждающему вернулось задание утверждения
  await hub.open()
  await expect(hub.row('Дзюба')).toHaveCount(0)
  await hub.selectState('Ожидают')
  const waiting = hub.row('Дзюба').first()
  await expect(waiting).toBeVisible()
  await expect(waiting.getByTestId('waiting-reason'))
    .toContainText('моя часть готова · сессия на утверждении')
  await hub.selectState('Требует действия')
  expect(await approvalOpen(request, HEAD, dzuba)).toHaveLength(1)
})
