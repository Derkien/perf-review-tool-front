import { expect, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'
import { adminAuth, apiAuth, employeeId, resetFreshSessions, sessions, sideComment, sideExecutor, userAuth, USERS } from './helpers'
import { EmployeeCardPage } from './pages/EmployeeCardPage'

/**
 * Плашка assessment-сессии (change 3 v3) — путь заказчика целиком, через UI
 * на эфемерном e2e-стеке. Мир спек готовит себе сам через API (более ранние спеки
 * меняют сид): свежие сессии subj-а сносятся, поднимается новая.
 * этапы с галочками → «Завершить» неполной стороны называет этап и пункты
 * (баг «покрыто 9 из 13»: самооценка одна на все типы схем) → три исполнителя
 * подтверждают стороны (с комментарием к каждому этапу — v5) → утверждающий
 * возвращает анкету и утверждает; утверждающий всегда определён и виден в блоке.
 */
const DZUBA = { email: 'dziuba_v_s@itgri.ru', role: 'employee' }
const GRITSENKO = { email: 'gritsenko_o_v@itgri.ru', role: 'functional-manager' } // hard
const HEAD = { email: 'samorodskiy_i_v@itgri.ru', role: 'functional-manager' } // утверждающий
const BACKENDOV = { email: 'backendov_b_b@itgri.ru', role: 'employee' }

/** Поднять сотруднику новую пустую сессию (админ; reason обходит мин-период). */
async function newSession(r: APIRequestContext, auth: { Authorization: string }, employeeId: number,
                          extra: Record<string, unknown> = {}) {
  const resp = await r.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: employeeId, goal: 'baseline', reason: 'e2e: session-flow', ...extra } })
  expect(resp.status(), `сессия сотруднику ${employeeId}: ${await resp.text()}`).toBe(201)
  const open = (await sessions(r, auth, employeeId)).find((s) => s.status === 'open')
  expect(open, 'открытая сессия после запуска').toBeTruthy()
  return open!
}

/** Разметка исполнителем всех пунктов типов схем (кроме skipLast последних своего типа). */
async function markAll(r: APIRequestContext, who: { email: string; role: string }, employeeId: number,
                       sessionId: number, types: string[], kind: 'self' | 'manager', skipLast = 0) {
  const headers = await userAuth(r, who)
  const grade = ((await (await r.get(`/api/v1/staff/employees/${employeeId}`, { headers })).json()) as { grade: string }).grade
  for (const type of types) {
    const rows = (await (await r.get(`/api/v1/competencies/employees/${employeeId}/matrix`,
      { headers, params: { type_code: type } })).json()) as { item_id: number }[]
    for (const row of rows.slice(0, Math.max(rows.length - skipLast, 0))) {
      const mark = await r.post('/api/v1/competencies/marks', { headers, data: {
        employee_id: employeeId, item_id: row.item_id, level: grade, session_id: sessionId,
        assessed_on: new Date().toISOString().slice(0, 10), assessor_kind: kind } })
      expect(mark.status(), `отметка ${type}/${row.item_id}`).toBeLessThan(300)
    }
  }
}

const toast = (page: import('@playwright/test').Page) => page.locator('.p-toast')

test.describe('Сессия ассесмента: плашка с этапами (change 3 v3)', () => {
  test('сотрудник размечает только hard → «Завершить» называет soft-этап; три исполнителя → возврат → утверждение', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const dzuba = await employeeId(request, DZUBA.email)
    await resetFreshSessions(request, auth, dzuba)
    const headId = ((await (await request.get('/api/v1/auth/me',
      { headers: await userAuth(request, HEAD) })).json()) as { id: number }).id
    const sess = await newSession(request, auth, dzuba, { approver_user_id: headId })
    const total = (type: string) => sess.completeness!.self!.stages.find((s) => s.type_code === type)!.total
    const [hardN, softN] = [total('hard'), total('soft')]
    // работает действующий стороны (change assessment-session-responsibles):
    // состав реестра активной soft-версии меняют прежние спеки — читаем из payload
    const soft = await sideExecutor(request, auth, dzuba, sess.id, 'soft')
    const card = new EmployeeCardPage(page)

    // 1. самооценка: этапы раздельны, ничего не размечено; утверждающий (назначен
    //    при запуске) виден участникам в блоке сессии
    await card.openCompAs(DZUBA, dzuba)
    await expect(card.sessionCard).toContainText(`Сессия #${sess.id}`)
    await expect(page.getByTestId('session-approver')).toContainText('Самородский')
    await expect(card.selfStage('hard')).toContainText(`0 из ${hardN}`)
    await expect(card.selfStage('soft')).toContainText(`0 из ${softN}`)
    // счётчик «N из M» — клик открывает модальное окно полноты
    await card.openCompleteness(card.selfStage('hard'))
    await expect(page.getByTestId('completeness-missing')).toContainText(/\S/)
    await page.waitForTimeout(400)  // анимация открытия диалога
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/session-flow/01b-completeness-modal.png' })
    await page.keyboard.press('Escape')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/session-flow/01-stages-empty.png', fullPage: true })

    // черновик только hard-этапа → hard с галочкой, soft — со счётчиком непокрытых
    await card.saveDraftPrefilled()
    await expect(card.selfStage('hard')).toContainText(`${hardN} из ${hardN}`)
    await expect(card.selfStage('hard').locator('.pi-check-circle')).toHaveCount(1)
    // перечня неразмеченных пунктов в блоке нет — только счётчик «N из M»
    await expect(card.selfStage('soft')).toContainText(`0 из ${softN}`)
    await expect(card.selfStage('soft')).not.toContainText('не размечено')

    // «Завершить» неполной стороны: ошибка объясняет, какой этап не покрыт
    await card.finishBtn.click()
    // мягкое предупреждение (не ошибка сервера) + окно полноты непокрытого этапа
    await expect(toast(page)).toContainText('Нельзя завершить, пока не размечены')
    await expect(toast(page)).toContainText(`soft: покрыто 0 из ${softN}`)
    await expect(page.getByTestId('completeness-missing')).toContainText(/\S/)
    await page.waitForTimeout(400)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/session-flow/02b-completeness-modal.png' })
    await page.keyboard.press('Escape')
    await expect(card.sessionStatus).toContainText('в работе')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/session-flow/02-incomplete-side-error.png' })

    // soft-этап → сторона подтверждена
    await card.selectType('Софты')
    await card.saveDraftPrefilled()
    await card.finishBtn.click()
    await expect(card.selfStage('soft').locator('.pi-check-circle')).toHaveCount(1)
    await expect(page.getByTestId('self-confirmed')).toBeVisible()
    await expect(card.sessionStatus).toContainText('в работе')

    // 2. действующий soft: на hard-вкладке кнопок разметки нет
    await card.openCompAs({ email: soft.email, role: soft.role }, dzuba)
    await expect(card.continueBtn).toHaveCount(0)
    // пояснение «не ваша роль» — внутри блока сессии
    await expect(card.sessionCard.getByTestId('role-notice')).toBeVisible()
    await card.selectType('Софты')
    await expect(card.managerStage('soft')).toContainText(`0 из ${softN}`)
    await card.saveDraftPrefilled()
    await card.finishBtn.click()
    // подтверждённая сторона — статус «Подтверждена» (не только галочка заполненности)
    await expect(page.getByTestId('manager-confirmed-soft')).toBeVisible()
    await expect(card.sessionStatus).toContainText('в работе') // одна сторона не завершает

    // 3. функц. рукль: hard-этап — последняя сторона, сессия уходит на утверждение
    await card.openCompAs(GRITSENKO, dzuba)
    await expect(card.managerStage('hard')).toContainText(`0 из ${hardN}`)
    await card.saveDraftPrefilled()
    await card.finishBtn.click()
    await expect(card.sessionStatus).toContainText('на утверждении')

    // утверждающему (назначен при запуске) ушло задание утверждения
    await card.openCompAs(HEAD, dzuba)
    const mine = (await (await request.get('/api/v1/assignments/mine', { headers: apiAuth() })).json()) as
      { kind: string; status: string; subject?: { id: number } }[]
    expect(mine.some((a) => a.kind === 'assessment-approval' && a.subject?.id === dzuba)).toBe(true)

    // 4. утверждающий: возврат анкеты с комментарием — сторона снова черновик
    await expect(card.approveBtn).toBeVisible()
    await expect(card.returnBtn).toBeVisible()
    await expect(card.sessionCard).not.toContainText(soft.name) // имена оценивающих — admin/CTO
    await card.returnOnRework(/Самооценка/, 'Уточните самооценку по наставничеству')
    await expect(card.sessionStatus).toContainText('в работе')
    await expect(card.historyRow('в работе')).toBeVisible()

    // сотруднику виден факт возврата его самооценки (комментарий — в тултипе)
    await card.openCompAs(DZUBA, dzuba)
    await expect(page.getByTestId('self-returned')).toContainText('возвращена')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/session-flow/03-returned.png' })

    // сотрудник завершает снова (разметка и комментарии целы) — сессия возвращается на утверждение
    await card.finishBtn.click()
    await expect(card.sessionStatus).toContainText('на утверждении')

    // 5. утверждение: результат заморожен — сессия уходит из плашки в историю
    await card.openCompAs(HEAD, dzuba)
    await card.approveBtn.click()
    await expect(page.getByText('Сессия утверждена')).toBeVisible()
    await expect(card.historyRow('утверждена')).toBeVisible()
    await expect(card.approveBtn).toHaveCount(0)
    await expect(card.continueBtn).toHaveCount(0)
    await expect(card.sessionStatus).toHaveCount(0)
    // история статусов: запуск → на утверждении → возврат → снова на утверждении → утверждена
    const approved = (await sessions(request, auth, dzuba)).find((s) => s.id === sess.id)!
    expect(approved.status_history.map((h) => h.status)).toEqual(
      ['open', 'pending_approval', 'open', 'pending_approval', 'approved'])
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/session-flow/04-approved.png', fullPage: true })
  })

  test('неполный этап: маркеры «в сессии», дометить → три стороны → утверждающий по правилу; утверждает админ', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const backendov = await employeeId(request, BACKENDOV.email)
    await resetFreshSessions(request, auth, backendov)
    // утверждающий не назначен явно: бэк определяет его по правилу «рукль линейного
    // рукля» (тимлид Бэкендова Логинов подчинён Ванкову) — сессия не «подвисает»
    const sess = await newSession(request, auth, backendov)
    const approver = (await sessions(request, auth, backendov)).find((s) => s.id === sess.id)!.approver
    expect(approver?.full_name).toBe('Ванков Сергей')
    const stage = (side: 'self' | 'manager', type: string) =>
      side === 'self'
        ? sess.completeness!.self!.stages.find((s) => s.type_code === type)!
        : sess.completeness!.manager![type]
    const [hardN, softN] = [stage('self', 'hard').total, stage('self', 'soft').total]
    // работает действующий стороны (change assessment-session-responsibles)
    const soft = await sideExecutor(request, auth, backendov, sess.id, 'soft')
    // мир теста: самооценка заполнена (черновик), hard-этап менеджера — без последнего пункта
    await markAll(request, BACKENDOV, backendov, sess.id, ['hard', 'soft'], 'self')
    await markAll(request, GRITSENKO, backendov, sess.id, ['hard'], 'manager', 1)
    const card = new EmployeeCardPage(page)

    await card.openCompAs(GRITSENKO, backendov)
    await expect(card.managerStage('hard')).toContainText(`${hardN - 1} из ${hardN}`)
    await card.openMarkForm()
    // форма разметки — внутри блока сессии, над графиком
    await expect(card.sessionCard.locator('[data-testid="mark-form"]')).toBeVisible()
    await expect(card.markRows).toHaveCount(hardN)
    // маркеры заполненности: пункты уже в сессии, один — только предзаполнение
    await expect(page.locator('.mark-saved.pi-check-circle')).toHaveCount(hardN - 1)
    await expect(page.locator('.mark-saved.pi-circle')).toHaveCount(1)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/session-flow/05-saved-markers.png' })
    // комментарий к этапу — в форме, со счётчиком; уходит тем же черновиком
    const hardComment = 'E2E: hard подтверждён функциональным руководителем'
    await page.getByTestId('side-comment').fill(hardComment)
    await expect(page.getByTestId('side-comment-counter')).toHaveText(`${hardComment.length} / 500`)
    await card.saveMarks()
    await expect(card.managerStage('hard')).toContainText(`${hardN} из ${hardN}`)
    await card.finishBtn.click()
    await expect(page.getByTestId('manager-confirmed-hard')).toBeVisible()

    // soft ведёт действующий стороны
    await card.openCompAs({ email: soft.email, role: soft.role }, backendov)
    await expect(page.getByTestId('session-approver')).toContainText('Ванков') // правилу виден и исполнителю
    await card.selectType('Софты')
    await card.saveDraftPrefilled()
    await card.finishBtn.click()
    await expect(page.getByTestId('manager-confirmed-soft')).toBeVisible()

    // администратор: состав сторон (действующий и запасные) и кто ещё не подтвердил
    await card.openCompAs(USERS.admin, backendov)
    await expect(page.getByTestId('unconfirmed-list')).toContainText('самооценка')
    await expect(card.managerStage('hard').locator('..')).toContainText('Гриценко Ольга')
    await expect(card.managerStage('soft').locator('..')).toContainText(soft.name)
    await expect(card.managerStage('soft').locator('..')).toContainText('действующий')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/session-flow/06-admin-view.png' })
    await card.openCompAs(BACKENDOV, backendov)
    // самооценка размечена по обоим этапам API-ом — комментарии к этапам ставим тоже API
    await sideComment(request, BACKENDOV, sess.id, 'self', 'hard')
    await sideComment(request, BACKENDOV, sess.id, 'self', 'soft')
    await card.finishBtn.click()
    await expect(card.sessionStatus).toContainText('на утверждении')

    // задание утверждения ушло утверждающему по правилу (Ванкову); админ вправе
    // утвердить любую сессию — кнопки видит он, ему же видны оценивающие этапов
    await card.openCompAs(USERS.admin, backendov)
    await expect(card.sessionCard).toContainText('Гриценко Ольга')
    await expect(card.sessionCard).toContainText(soft.name)
    await expect(card.approveBtn).toBeVisible()
    await card.approveBtn.click()
    await expect(page.getByText('Сессия утверждена')).toBeVisible()
    await expect(card.historyRow('утверждена')).toBeVisible()
  })

  test('истёкшая сессия закрывается «по норме»; руководитель запускает из карточки и выбирает утверждающего; результат — xlsx', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const backendov = await employeeId(request, BACKENDOV.email)
    await resetFreshSessions(request, auth, backendov)
    const card = new EmployeeCardPage(page)

    // 1. истёкшая сессия: дедлайн в прошлом → при открытии карточки закрывается
    //    автоматически, незаполненное — системными отметками «по норме грейда»
    const created = await request.post('/api/v1/competencies/assessment-sessions', {
      headers: auth, data: { employee_id: backendov, goal: 'regular', reason: 'e2e: истёкшая сессия',
                             deadline: '2026-01-01' } })
    expect(created.status(), await created.text()).toBe(201)
    const expiredId = (await created.json()).id as number
    await card.openCompAs(BACKENDOV, backendov)
    const expired = card.historyRow('истекла')
    await expect(expired).toBeVisible()
    await expect(expired).toContainText(`#${expiredId}`)
    await expect(expired).toContainText('по норме грейда')
    // активной сессии нет; самому сотруднику запуск недоступен — запускает руководитель
    await expect(page.getByText('Сессии ассесмента нет')).toBeVisible()
    await expect(page.getByTestId('start-assessment-btn')).toHaveCount(0)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/session-flow/07-expired-by-norm.png', fullPage: true })

    // 2. руководитель запускает кнопкой из карточки: в диалоге — утверждающий по
    //    правилу (вышестоящий руководитель запускающего), можно назначить другого
    await card.openCompAs(USERS.lineManager, backendov)
    await expect(page.getByTestId('start-assessment-btn')).toBeVisible()
    await page.getByTestId('start-assessment-btn').click()
    const dialog = page.getByTestId('start-assessment-dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByTestId('start-block-reason')).toHaveCount(0)  // запуск открыт
    await expect(dialog.getByTestId('start-approver-hint'))
      .toContainText('По умолчанию — Ванков Сергей — ваш вышестоящий руководитель')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/session-flow/08-launch-dialog.png' })
    await dialog.getByTestId('start-approver-select').click()
    await page.locator('.p-select-overlay').last()
      .getByRole('option', { name: 'Логинов Пётр — линейный руководитель сотрудника' }).click()
    await page.getByTestId('start-confirm-btn').click()
    await expect(page.getByText(/Сессия #\d+ запущена — задания разосланы/)).toBeVisible()
    await expect(page.getByTestId('session-approver')).toContainText('Логинов Пётр')
    const open = (await sessions(request, auth, backendov)).find((s) => s.status === 'open')!
    expect(open.approver?.full_name, 'утверждающий — выбранный в диалоге').toBe('Логинов Пётр')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/session-flow/09-launched-by-manager.png', fullPage: true })

    // 3. результат сессии — xlsx из строки истории. У только что запущенной сессии
    //    отметок нет — выгружать нечего, действия в строке нет (был бы тост ошибки);
    //    у истёкшей отметки есть (системные «по норме»)
    await expect(card.historyRow(`#${open.id}`).getByTestId('session-xlsx')).toHaveCount(0)
    const download = page.waitForEvent('download')
    await card.historyRow(`#${expiredId}`).getByTestId('session-xlsx').click()
    expect((await download).suggestedFilename()).toBe(`session-${expiredId}.xlsx`)
  })

  test('история: «Итог» по сторонам; сравнение — обе стороны на паутинке; скрыть → показать скрытые → восстановить', async ({ page, request }) => {
    // change competency-wave-followups (группа 4): итог — тот же расчёт, что в
    // матрице соответствий; сравнение несёт самооценку и оценку руководителя каждой
    // сессии; скрытая исчезает из истории и возвращается администратором
    const auth = await adminAuth(request)
    const backendov = await employeeId(request, BACKENDOV.email)
    await resetFreshSessions(request, auth, backendov)
    // две завершённые «по норме» сессии с отметками обеих сторон: вторая запускается
    // с закрытием первой (force_close), а истёкший дедлайн закрывает её при открытии карточки
    const first = await request.post('/api/v1/competencies/assessment-sessions', {
      headers: auth, data: { employee_id: backendov, goal: 'baseline', reason: 'e2e: история',
                             deadline: '2026-01-01' } })
    expect(first.status(), await first.text()).toBe(201)
    const second = await request.post('/api/v1/competencies/assessment-sessions', {
      headers: auth, data: { employee_id: backendov, goal: 'regular', reason: 'e2e: история',
                             deadline: '2026-01-02', conflict_resolution: 'force_close' } })
    expect(second.status(), await second.text()).toBe(201)
    const [oldId, newId] = [(await first.json() as { id: number }).id,
                            (await second.json() as { id: number }).id]
    type Side = { met: number; total: number } | null
    const results = async () => {
      const rows = await sessions(request, auth, backendov) as unknown as
        { id: number; result: { self: Side; manager: Side } | null }[]
      return Object.fromEntries(rows.map((s) => [s.id, s.result])) as Record<number, typeof rows[number]['result']>
    }
    const card = new EmployeeCardPage(page)
    await card.openCompAs(USERS.admin, backendov)
    await expect(card.historyRowExact(newId)).toContainText('истекла')
    await expect(card.historyRowExact(oldId)).toContainText('завершена')

    // итог соответствия — зачёт нормы грейда по пунктам, по каждой стороне
    const byId = await results()
    for (const id of [oldId, newId]) {
      expect(byId[id]!.self!.met, `итог self сессии #${id}`).toBeGreaterThan(0)
      const cell = card.sessionResult(id)
      await expect(cell).toContainText(`самооценка: ${byId[id]!.self!.met} из ${byId[id]!.self!.total}`)
      await expect(cell).toContainText(`руководитель: ${byId[id]!.manager!.met} из ${byId[id]!.manager!.total}`)
    }
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/session-flow/10-result-column.png', fullPage: true })

    // сравнение двух сессий: четыре контура — руководитель (пунктир) и самооценка каждой
    const series = await card.comparePair(oldId, newId)
    for (const key of ['session_1', 'session_1_self', 'session_2', 'session_2_self']) {
      expect(Array.isArray(series[key]) && (series[key] as unknown[]).length, key).toBeGreaterThan(0)
    }
    await expect(card.radarCanvas).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/session-flow/11-compare-both-sides.png', fullPage: true })

    // скрыть (soft): строки нет, обычная выгрузка истории её не отдаёт; запрос
    // скрытия несёт выбранный пресет причины (Ф6)
    expect(await card.hideSession(oldId), 'причина скрытия — пресет справочника').toBe('Тестовые данные')
    await expect(card.historyRowExact(oldId)).toHaveCount(0)
    expect(Object.keys(await results())).not.toContain(String(oldId))
    // «Показать скрытые»: история читается со скрытыми; у скрытой одно действие
    await card.setShowHidden()
    const hidden = card.historyRowExact(oldId)
    await expect(card.hiddenTag(oldId)).toHaveText('скрыта')
    await expect(hidden.getByTestId(`session-restore-${oldId}`)).toBeVisible()
    for (const prefix of ['session-compare-', 'session-xlsx', 'session-view', 'session-delete']) {
      await expect(hidden.locator(`[data-testid^="${prefix}"]`), prefix).toHaveCount(0)
    }
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/session-flow/12-hidden.png', fullPage: true })
    // восстановить: модалка называет сессию → restore; строка вернулась без пометки
    await card.restoreSession(oldId)
    await expect(card.hiddenTag(oldId)).toHaveCount(0)
    await expect(card.historyRowExact(oldId).getByTestId(`session-restore-${oldId}`)).toHaveCount(0)
    expect(Object.keys(await results())).toContain(String(oldId))
  })
})
