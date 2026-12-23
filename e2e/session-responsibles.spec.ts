import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'
import { activeSoftMatrix, adminAuth, allAssignments, employeeId, login, markAll,
  notifications, registryIds, resetFreshSessions, sessions, restoreSoftRegistry,
  setSoftRegistry, syncRole, userAuth } from './helpers'
import { AssessmentSessionsPage } from './pages/AssessmentSessionsPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'
import { ImportsPage } from './pages/ImportsPage'
import { SchemasPage } from './pages/SchemasPage'
import { SessionResponsiblesDialog } from './pages/SessionResponsiblesDialog'

/**
 * Ответственные стороны сессии (change assessment-session-responsibles) — путь
 * заказчика на эфемерном e2e-стеке: пара «действующий + запасный» (задание
 * первому, запасный без кнопок) → замена в карточке администратором с причиной
 * (задание и уведомление новому, отметки на месте) → действие строки в реестре
 * сессий → реестр версии (порядок-приоритет, добавление запасным, удаление
 * действующего — запасный с заданием) → деактивация действующего кадровой
 * матрицей — запасный становится действующим.
 *
 * Мир спек готовит себе сам через API: реестр soft-версии переключается на пару
 * [Логинов, Ванков] (Ковалёв исключается; Ванков получает роль оценивающего), свежие
 * сессии Дзюбы сносятся; в конце мир сида возвращается — реестр [Ковалёв, Логинов] в
 * порядке сида с подтверждениями и роль Ванкова сида (штатный импорт кадровой матрицы
 * восстанавливает кадры).
 */
const ADMIN = { email: 'admin@itgri.ru', role: 'admin' }
const LOGINOV = { email: 'loginov_p_a@itgri.ru', role: 'line-manager' }  // действующий пары
const KOVALEV = { email: 'kovalev_t_p@itgri.ru', role: 'line-manager' }  // запасный / сид
const VANKOV = { email: 'cto_v@itgri.ru', role: 'line-manager' }         // запасный пары
const VANKOV_SEED = { email: VANKOV.email, role: 'cto' }                 // роль сида
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const SHOT_DIR = 'e2e/screenshots/session-responsibles'
const REASON = 'E2E: действующий уходит на другой проект'

/** открытые задания оценки сотрудника у пользователя (acting даёт задания) */
async function openManagerTasks(r: APIRequestContext, who: { email: string; role: string },
                                subjectId: number) {
  const mine = (await (await r.get('/api/v1/assignments/mine', {
    headers: await userAuth(r, who) })).json()) as
    { kind: string; status: string; subject?: { id: number }; session_goal?: string | null }[]
  return mine.filter((a) => a.kind === 'competency-manager' && a.subject?.id === subjectId
    && ['pending', 'notified'].includes(a.status))
}

/** Открытые задания оценки сотрудника — по админскому реестру (с фильтром
 *  исполнителя): деактивированный сам в систему не входит, его
 *  /assignments/mine недоступен. */
async function openManagerTasksAdmin(r: APIRequestContext, auth: { Authorization: string },
                                     assigneeId: number, subjectId: number) {
  return (await allAssignments(r, auth, { assignee_id: assigneeId }))
    .filter((a) => a.kind === 'competency-manager'
    && a.subject?.id === subjectId && ['pending', 'notified'].includes(a.status))
}

/** Штатный импорт кадровой матрицы (деактивация отсутствующих — по флагу). */
async function importStaff(r: APIRequestContext, auth: { Authorization: string },
                           file: string, deactivateMissing = false) {
  const preview = await r.post('/api/v1/imports/staff/preview', { headers: auth,
    multipart: { file: { name: file, mimeType: XLSX,
                         buffer: readFileSync(`e2e/fixtures/${file}`) } } })
  expect(preview.status(), `staff preview: ${await preview.text()}`).toBe(200)
  const { batch_id } = (await preview.json()) as { batch_id: number }
  if (deactivateMissing) {  // деактивация — настройка пакета: apply параметров не принимает
    const saved = await r.patch(`/api/v1/imports/${batch_id}/settings`, { headers: auth,
      data: { values: { deactivate_missing: true }, confirmed: true } })
    expect(saved.status(), `staff settings: ${await saved.text()}`).toBe(200)
  }
  const applied = await r.post(`/api/v1/imports/${batch_id}/apply`, { headers: auth })
  expect(applied.status(), `staff apply: ${await applied.text()}`).toBe(200)
}

/** Уходящие из реестра: их подтверждённые стороны в открытых сессиях других сотрудников
 *  снятие переводит на повторное подтверждение — и назначение этого человека спекой
 *  спросит «Вернуть прежние подтверждения?», а она ждёт сразу запрос. Полный прогон одним
 *  стеком 23.12: след спек reconfirmation (Ковалёв — в реестре) и session-history (его
 *  подтверждённая сторона в открытой сессии Бэкендова). Такие сессии сносятся — как в
 *  reconfirmation.spec.ts, по impact уходящего. */
async function clearSidesOfLeaving(r: APIRequestContext, auth: { Authorization: string },
                                   matrixId: number, leaving: number[], keep: number) {
  for (const id of leaving) {
    const impact = (await (await r.get(`/api/v1/competencies/schemas/${matrixId}/assessors/impact`,
      { headers: auth, params: { employee_id: id, type_code: 'soft' } })).json()) as
      { types: Record<string, { open_assignments: { employee_id: number }[]
                               confirmed_sides: { employee_id: number }[] }> }
    const soft = impact.types.soft ?? { open_assignments: [], confirmed_sides: [] }
    for (const eid of new Set([...soft.open_assignments, ...soft.confirmed_sides]
      .map((x) => x.employee_id))) {
      if (eid !== keep) await resetFreshSessions(r, auth, eid)
    }
  }
}

/** Мир теста: пара [Логинов, Ванков] в реестре активной soft-версии, чистая
 *  открытая сессия Дзюбы. Возвращает id сессии и стороны. */
async function world(r: APIRequestContext, auth: { Authorization: string }, dzuba: number) {
  // роль учётки запасных — до назначения: состав исполнителей считается по ней
  await syncRole(r, VANKOV)
  await syncRole(r, KOVALEV)
  await resetFreshSessions(r, auth, dzuba)
  const matrixId = await activeSoftMatrix(r, auth)
  const pair = [await employeeId(r, LOGINOV.email), await employeeId(r, VANKOV.email)]
  await clearSidesOfLeaving(r, auth, matrixId,
    (await registryIds(r, auth, matrixId)).filter((id) => !pair.includes(id)), dzuba)
  await setSoftRegistry(r, auth, matrixId, pair)
  const launched = await r.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: dzuba, goal: 'regular',
                           reason: 'e2e: пара ответственных' } })
  expect(launched.status(), `сессия: ${await launched.text()}`).toBe(201)
  const sessionId = (await launched.json() as { id: number }).id
  const sess = (await sessions(r, auth, dzuba)).find((s) => s.id === sessionId)!
  const soft = sess.sides.find((s) => s.role === 'manager' && s.type_code === 'soft')!
  expect(soft.responsibles!.map((x) => x.employee_id)).toHaveLength(2)
  return { sessionId, soft }
}

test.describe('Ответственные стороны сессии (change assessment-session-responsibles)', () => {
  // спек переключает реестр soft-версии на свою пару — мир сида возвращается
  // после всех тестов (последующие спеки запускают сессии по сид-реестру):
  // состав, порядок (первым — действующий сида), подтверждения исключённого, роль Ванкова
  test.afterAll(async ({ request }) => {
    const auth = await adminAuth(request)
    const matrixId = await activeSoftMatrix(request, auth)
    const kovalev = await employeeId(request, KOVALEV.email)
    const loginov = await employeeId(request, LOGINOV.email)
    await restoreSoftRegistry(request, auth, matrixId, [kovalev, loginov])
    expect(await registryIds(request, auth, matrixId)).toEqual([kovalev, loginov])
    await syncRole(request, VANKOV_SEED)
  })

  test('пара ответственных: задание первому, запасный без кнопок; замена в карточке — задание и уведомление новому, отметки на месте', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const dzuba = await employeeId(request, 'dziuba_v_s@itgri.ru')
    const loginov = await employeeId(request, LOGINOV.email)
    const vankov = await employeeId(request, VANKOV.email)
    const { sessionId, soft } = await world(request, auth, dzuba)
    // снапшот запуска: порядок реестра, Логинов — действующий
    expect(soft.responsibles!.map((x) => x.employee_id)).toEqual([loginov, vankov])
    expect(soft.acting_employee_id).toBe(loginov)
    // задание — только действующему
    expect(await openManagerTasks(request, LOGINOV, dzuba)).toHaveLength(1)
    expect(await openManagerTasks(request, VANKOV, dzuba)).toHaveLength(0)

    // запасный открывает карточку: кнопок стороны нет, работу ведёт действующий
    const card = new EmployeeCardPage(page)
    await card.openCompAs(VANKOV, dzuba)
    await expect(card.continueBtn).toHaveCount(0)
    await expect(card.finishBtn).toHaveCount(0)
    // на soft (его роль) пояснение называет причину — ведёт действующий, а не «не ваша роль»
    await card.selectType('Софты')
    await expect(card.continueBtn).toHaveCount(0)
    const notice = card.sessionCard.getByTestId('role-notice')
    await expect(notice).toContainText('ведёт действующий ответственный')
    await expect(notice).not.toContainText('не ваша роль')
    await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/01-spare-no-buttons.png`, fullPage: true })

    // черновые отметки действующего — после замены должны остаться на месте
    await markAll(request, LOGINOV, dzuba, sessionId, ['soft'], 'manager')

    // админ: плашка показывает состав стороны с ролями
    await card.openCompAs(ADMIN, dzuba)
    const softGroup = card.mgrGroup('soft')
    await expect(softGroup).toContainText('Логинов Пётр')
    await expect(softGroup).toContainText('действующий')
    await expect(softGroup).toContainText('Ванков Сергей')
    await expect(softGroup).toContainText('запасной')
    await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/02-plate-side-list.png`, fullPage: true })

    // замена в карточке: модалка состава, причина обязательна, последствия до нажатия
    await card.openResponsibles()
    const dlg = new SessionResponsiblesDialog(page)
    await expect(dlg.side('soft')).toContainText('Логинов Пётр')
    await expect(dlg.row(loginov)).toContainText('действующий')
    await expect(dlg.row(vankov)).toContainText('запасной')
    // заказчик 14.12: только состав стороны — без «Кандидатов» и действий над запасными;
    // вместо них одна строка, где меняется состав
    await expect(dlg.root).not.toContainText('Кандидат')
    await expect(dlg.root.getByTestId('composition-hint'))
      .toContainText('Состав меняется в реестре версии схемы')
    await dlg.actStart(vankov).click()
    await expect(dlg.actReason).toBeVisible()
    await expect(dlg.actConfirm).toBeDisabled()      // без причины действие недоступно
    await dlg.actReason.fill(REASON)
    await expect(dlg.actConfirm).toBeEnabled()
    await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/03-act-form.png` })
    await dlg.actConfirm.click()
    // результат — строкой в самой модалке (тосты открытое окно перекрывали)
    await expect(dlg.notice).toContainText('Действующим назначен: Ванков Сергей')
    // состав перечитан: Ванков — действующий, Логинов — запасной
    await expect(dlg.row(vankov)).toContainText('действующий')
    await expect(dlg.row(loginov)).toContainText('запасной')
    await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/04-modal-after-act.png` })
    await page.keyboard.press('Escape')
    await expect(dlg.root).toBeHidden()

    // последействия: прежнее задание отменено, новому — задание и уведомление с причиной
    const task = await openManagerTasks(request, VANKOV, dzuba)
    expect(task, 'задание у нового действующего').toHaveLength(1)
    expect(task[0]!.session_goal).toBe('regular')
    expect(await openManagerTasks(request, LOGINOV, dzuba)).toHaveLength(0)
    const note = (await notifications(request, VANKOV)).items
      .find((n) => n.event === 'assessment-responsible-assigned')
    expect(note, 'уведомление новому действующему').toBeTruthy()
    // отметки стороны не изменились
    const matrixRows = (await (await request.get(`/api/v1/competencies/employees/${dzuba}/matrix`,
      { headers: auth, params: { type_code: 'soft' } })).json()) as
      { item_id: number; manager?: { level: string | null } }[]
    expect(matrixRows.filter((r) => r.manager?.level).length).toBeGreaterThan(0)
    // плашка — новый состав: Ванков действующий
    await expect(card.mgrGroup('soft')).toContainText('Ванков Сергей')
    await expect(card.mgrGroup('soft')).toContainText('действующий')
    await expect(page.getByTestId('unconfirmed-list')).toContainText('soft — Ванков Сергей')
    await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/05-plate-after-act.png`, fullPage: true })

    // обратная замена: новый действующий с бóльшим id — «Не подтвердили» называет
    // его, а не прежнего (регрессия 11.12: участники стороны шли в порядке id)
    await card.openResponsibles()
    await dlg.actStart(loginov).click()
    await dlg.actReason.fill(REASON)
    await dlg.actConfirm.click()
    await expect(dlg.row(loginov)).toContainText('действующий')
    await page.keyboard.press('Escape')
    await expect(dlg.root).toBeHidden()
    await expect(page.getByTestId('unconfirmed-list')).toContainText('soft — Логинов Пётр')
    await expect(page.getByTestId('unconfirmed-list')).not.toContainText('soft — Ванков Сергей')
  })

  test('реестр сессий: действие строки «Ответственные…» — только открытой сессии', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const dzuba = await employeeId(request, 'dziuba_v_s@itgri.ru')
    const { sessionId } = await world(request, auth, dzuba)

    await login(page, ADMIN)
    const registry = new AssessmentSessionsPage(page)
    await registry.open()
    await registry.searchQ('Дзюба')
    await registry.rowResponsibles(sessionId).click()
    const dlg = new SessionResponsiblesDialog(page)
    await expect(dlg.side('soft')).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/06-registry-row-modal.png` })
    await page.keyboard.press('Escape')

    // закрытой сессии действия нет: состав не меняется (бэк отвечает 409)
    const closed = ((await (await request.get(
      '/api/v1/admin/competency-sessions?status=completed&page_size=1', { headers: auth })).json()) as
      { items: { id: number }[] }).items[0]
      ?? ((await (await request.get(
        '/api/v1/admin/competency-sessions?status=annulled&page_size=1', { headers: auth })).json()) as
        { items: { id: number }[] }).items[0]
    expect(closed, 'в мире есть завершённая сессия').toBeTruthy()
    // проверка не «зелёная случайно»: закрытая строка видна в «Все» (Т12),
    // и действия «Ответственные» у неё нет
    await registry.searchQ('')
    await registry.showAllStatuses()
    await expect(registry.table.getByTestId(`session-status-${closed!.id}`)).toBeVisible()
    await expect(registry.rowResponsibles(closed!.id)).toHaveCount(0)
  })

  test('реестр версии: порядок — приоритет; добавление запасным; убрали действующего — запасный с заданием', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const dzuba = await employeeId(request, 'dziuba_v_s@itgri.ru')
    const loginov = await employeeId(request, LOGINOV.email)
    const vankov = await employeeId(request, VANKOV.email)
    const kovalev = await employeeId(request, KOVALEV.email)
    const matrixId = await activeSoftMatrix(request, auth)
    await runRegistryFlow(page, request, { auth, dzuba, loginov, vankov, kovalev, matrixId })
  })

/** Сценарий реестра версии — вынесен из теста (восстановление реестра — в afterAll описателя). */
async function runRegistryFlow(
    page: import('@playwright/test').Page,
    request: APIRequestContext,
    m: { auth: { Authorization: string }; dzuba: number; loginov: number; vankov: number;
         kovalev: number; matrixId: number },
  ) {
    const { auth, dzuba, loginov, vankov, kovalev } = m
    const { sessionId, soft } = await world(request, auth, dzuba)
    expect(soft.acting_employee_id).toBe(loginov)

    await login(page, ADMIN)
    const schemas = new SchemasPage(page)
    await schemas.open()
    // реестр ответственных версии — в карточке матрицы (заказчик 16.12)
    await schemas.openCard('Backend-разработчик', 'soft')
    const versionRow = await schemas.versionRow('активная')
    await schemas.openAssessorsRegistry(versionRow)
    // порядок назначения — приоритет: номера и подписи ролей
    const loginovRow = schemas.assessorRow('Логинов Пётр')
    const vankovRow = schemas.assessorRow('Ванков Сергей')
    await expect(loginovRow).toContainText('1.')
    await expect(loginovRow).toContainText('действующий в новых сессиях')
    await expect(vankovRow).toContainText('2.')
    await expect(vankovRow).toContainText('запасной')
    await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/07-registry-order.png` })

    // добавить запасным (новый ответственный версии): в конец списка стороны, без задания.
    // Ковалёва исключил мир спеки: остались бы у него нетронутые подтверждения в чужих
    // сессиях — продукт до запроса спросил бы о них (POM отвечает «Оставить преемнику»);
    // мир спеки такие сессии сносит (clearSidesOfLeaving), подтверждения вернёт afterAll
    await schemas.assignAssessor('Ковалёв Тимур')
    await schemas.openAssessorsRegistry(versionRow)
    const kovalevRow = schemas.assessorRow('Ковалёв Тимур')
    await expect(kovalevRow).toContainText('3.')
    await expect(kovalevRow).toContainText('запасной')
    let sess = (await sessions(request, auth, dzuba)).find((s) => s.id === sessionId)!
    let softSide = sess.sides.find((s) => s.role === 'manager' && s.type_code === 'soft')!
    expect(softSide.responsibles!.map((x) => x.employee_id)).toEqual([loginov, vankov, kovalev])
    expect(softSide.acting_employee_id).toBe(loginov)
    expect(await openManagerTasks(request, KOVALEV, dzuba)).toHaveLength(0)

    // убрать запасного — список стороны сжимается, задания не меняются
    await schemas.removeAssessor('Ванков Сергей')
    await expect(schemas.assessorRow('Ванков Сергей')).toHaveCount(0)
    sess = (await sessions(request, auth, dzuba)).find((s) => s.id === sessionId)!
    softSide = sess.sides.find((s) => s.role === 'manager' && s.type_code === 'soft')!
    expect(softSide.responsibles!.map((x) => x.employee_id)).toEqual([loginov, kovalev])

    // убрали действующего — запасный становится действующим с заданием и уведомлением
    await schemas.removeAssessor('Логинов Пётр')
    sess = (await sessions(request, auth, dzuba)).find((s) => s.id === sessionId)!
    softSide = sess.sides.find((s) => s.role === 'manager' && s.type_code === 'soft')!
    expect(softSide.responsibles!.map((x) => x.employee_id)).toEqual([kovalev])
    expect(softSide.acting_employee_id).toBe(kovalev)
    expect(sess.needs_replacement_types).toEqual([])
    const task = await openManagerTasks(request, KOVALEV, dzuba)
    expect(task, 'задание оценки — новому действующему').toHaveLength(1)
    expect(task[0]!.session_goal).toBe('regular')
    // результат серии правок — строкой в самом окне (заказчик 11.12: видно сразу,
    // без переоткрытия); тосты поверх окна его не перекрывают — регрессия на стек
    // тостов, закрывавший шапку: крестик принимает клик и после «назначить, убрать, убрать»
    const registry = schemas.assessorsDialog
    await expect(registry.getByTestId('registry-notice')).toContainText('Действующий сменился')
    await expect(registry.getByTestId('registry-notice')).toContainText(`сессия #${sessionId}`)
    await registry.locator('.p-dialog-close-button').click({ trial: true })
    await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/08-acting-promoted.png` })
  }

  test('деактивация действующего кадровой матрицей — запасный становится действующим с заданием', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const dzuba = await employeeId(request, 'dziuba_v_s@itgri.ru')
    const loginov = await employeeId(request, LOGINOV.email)
    const vankov = await employeeId(request, VANKOV.email)
    // тот же мир: пара [Логинов, Ванков] — действующий Логинов, запасный Ванков
    const { sessionId } = await world(request, auth, dzuba)
    expect(await openManagerTasks(request, LOGINOV, dzuba)).toHaveLength(1)

    try {
      // экран «Импорт»: штатная кадровая матрица без Логинова, деактивация включена
      await login(page, ADMIN)
      const imports = new ImportsPage(page)
      await imports.open()
      await imports.previewStaff('staff-org-seed-without-loginov.xlsx')
      await expect(imports.toDeactivate).toContainText('Логинов Пётр')
      await imports.enableDeactivation()
      await imports.openApply()
      const confirm = page.getByRole('dialog')
      // кого — общим блоком «детали» (change competency-assessor-reconfirmation)
      await expect(confirm).toContainText('Деактивируются (1):')
      await expect(confirm.getByTestId('confirm-details')).toContainText('Логинов Пётр')
      await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/09-import-deactivate.png` })
      const applying = page.waitForResponse((r) => r.request().method() === 'POST'
        && r.url().includes('/api/v1/imports/') && r.url().includes('/apply'))
      await confirm.getByRole('button', { name: 'Деактивировать' }).click()
      expect((await applying).status()).toBe(200)

      // кадровый гейт: запасный стал действующим — задание ему, угрозы нет
      const sess = (await sessions(request, auth, dzuba)).find((s) => s.id === sessionId)!
      const softSide = sess.sides.find((s) => s.role === 'manager' && s.type_code === 'soft')!
      expect(softSide.responsibles!.map((x) => x.employee_id)).toEqual([vankov, loginov])
      expect(softSide.acting_employee_id).toBe(vankov)
      expect(sess.needs_replacement_types).toEqual([])
      expect(await openManagerTasks(request, VANKOV, dzuba)).toHaveLength(1)
      // деактивированный сам не входит — его задания смотрим админским реестром
      expect(await openManagerTasksAdmin(request, auth, loginov, dzuba)).toHaveLength(0)

      // плашка админу: состав с пометкой деактивированного, «под угрозой» нет
      const card = new EmployeeCardPage(page)
      await card.openComp(dzuba)
      await expect(card.mgrGroup('soft')).toContainText('Ванков Сергей')
      await expect(card.mgrGroup('soft')).toContainText('деактивирован')
      await expect(card.atRiskTag).toHaveCount(0)
      await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/10-spare-promoted-plate.png`, fullPage: true })
    } finally {
      // мир обратно: полная матрица снова активирует Логинова
      await importStaff(request, auth, 'staff-org-seed.xlsx')
    }
  })
})
