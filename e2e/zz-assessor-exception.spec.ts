import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'
import { activeSoftMatrix, adminAuth, employeeId, login, markAll, notifications,
  resetFreshSessions, sessions, setSoftRegistry, sideComment, syncRole, userAuth } from './helpers'
import { AssessmentsHubPage } from './pages/AssessmentsHubPage'
import { AssessmentSessionsPage } from './pages/AssessmentSessionsPage'
import { AssignmentsPage } from './pages/AssignmentsPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'
import { NotificationsPage } from './pages/NotificationsPage'
import { SchemasPage } from './pages/SchemasPage'
import { StaffListPage } from './pages/StaffListPage'
import { SessionResponsiblesDialog } from './pages/SessionResponsiblesDialog'
import { SidePermissionDialog } from './pages/SidePermissionDialog'

/**
 * Исполнитель по разрешению администратора (change competency-assessor-exception) —
 * путь заказчика на эфемерном e2e-стеке.
 *
 * 5.1: исполнителю снята роль (вход с ролью employee и флагом external — эмуляция
 * смены роли внешним IdP: строка users меняется, синхронизации сторон нет) → сторона
 * «под угрозой срыва»
 * и ждёт решения → блок сессий открыт — администратору уведомление → ссылка ведёт
 * в карточку на подсвеченное решение → «Оставить на этой сессии» с причиной →
 * в хабе исполнителя метка «по разрешению», в разметке плашка → отметки и
 * подтверждение стороны → возврат стороны и отмена разрешения → сторона снова под
 * угрозой, исполнителю уведомление.
 * 5.3 (assessment-deep-links-scope): исполнителю открыта только работа по его
 * сессии — карточка без «Обзора», в «Сотрудниках» чужой профиль не предлагается;
 * ссылки админских реестров и уведомления о назначении (смена действующего на
 * одной сессии) ведут в карточку на сессию.
 * 5.2: «Заменить…» из блока решения открывает ответственные стороны, назначение
 * запасного снимает угрозу; строка реестра версии называет сессии, ждущие решения.
 *
 * Мир спек готовит себе сам через API: реестр soft-версии — ровно [Логинов] (5.1)
 * или [Логинов, Ванков] (5.2), свежие сессии Дзюбы сносятся; в конце реестр и роль
 * Логинова возвращаются (спек «zz-» — в конце прогона своего стека).
 */
const ADMIN = { email: 'admin@itgri.ru', role: 'admin' }
const LOGINOV = { email: 'loginov_p_a@itgri.ru', role: 'line-manager' }
/** роль учётки снялась извне: тот же человек входит с ролью employee (external —
 *  смена роли без пересчёта сторон, как из внешнего IdP) */
const NO_RIGHT = { email: 'loginov_p_a@itgri.ru', role: 'employee', external: true }
const VANKOV = { email: 'cto_v@itgri.ru', role: 'line-manager' }  // способный запасной
const KOVALEV = { email: 'kovalev_t_p@itgri.ru', role: 'line-manager' }  // сид реестра
/** ответственный hard демо-мира: сессии Дзюбы идут по hard и soft — роль hard-
 *  ответственного возвращается перед запуском (соседние спеки входят ею с другой
 *  ролью — «тесты самодостаточны», в полной раскладке ловилось 422 «некому») */
const HARD_ASSESSOR = { email: 'gritsenko_o_v@itgri.ru', role: 'functional-manager' }
const SUBJECT = 'dziuba_v_s@itgri.ru'
const SHOT_DIR = 'e2e/screenshots/assessor-exception'
const REASON = 'E2E: право роли сняли до конца оценки'
const THREAT_EVENT = 'competency_assessor_needs_decision'

type Side = { at_risk?: boolean; awaiting_decision?: boolean }

const permissionUrl = (sessionId: number, revoke = false) =>
  `/api/v1/competencies/assessment-sessions/${sessionId}/permission${revoke ? '/revoke' : ''}`

/** ответ сервера на решение по стороне (дать — путь без /revoke, отменить — с ним) */
const permissionResponse = (page: Page, sessionId: number, revoke = false) =>
  page.waitForResponse((res) => res.request().method() === 'POST'
    && res.url().includes(permissionUrl(sessionId, revoke))
    && res.url().includes('/revoke') === revoke)

async function shot(page: Page, name: string) {
  await page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/${name}.png`, fullPage: true })
}

async function softSide(r: APIRequestContext, auth: { Authorization: string },
                        subject: number, sessionId: number): Promise<Side> {
  const sess = (await sessions(r, auth, subject)).find((s) => s.id === sessionId)!
  return sess.sides.find((s) => s.role === 'manager' && s.type_code === 'soft')!
}

/** Мир теста: реестр soft-версии — ровно заданный, чистая открытая сессия Дзюбы
 *  (действующий — Логинов), затем его роль снята извне. */
async function world(r: APIRequestContext, auth: { Authorization: string },
                     subject: number, registry: 'solo' | 'pair') {
  await syncRole(r, LOGINOV)  // роль на месте до запуска: действующий способен
  await syncRole(r, HARD_ASSESSOR)
  if (registry === 'pair') await syncRole(r, VANKOV)
  await resetFreshSessions(r, auth, subject)
  const ids = [await employeeId(r, LOGINOV.email)]
  if (registry === 'pair') ids.push(await employeeId(r, VANKOV.email))
  await setSoftRegistry(r, auth, await activeSoftMatrix(r, auth), ids)
  const launched = await r.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: subject, goal: 'regular',
                           reason: 'e2e: исполнитель без права роли' } })
  expect(launched.status(), `сессия: ${await launched.text()}`).toBe(201)
  await syncRole(r, NO_RIGHT)
  return (await launched.json() as { id: number }).id
}

test.describe('Исполнитель по разрешению администратора (change competency-assessor-exception)', () => {
  test.beforeAll(async ({ request }) => {
    mkdirSync(SHOT_DIR, { recursive: true })
    // роль Логинова и состав реестра — от предыдущих спеков; возвращаем как в сиде
    await syncRole(request, LOGINOV)
    await syncRole(request, KOVALEV)
  })

  test.afterAll(async ({ request }) => {
    const auth = await adminAuth(request)
    await syncRole(request, LOGINOV)  // роль Логинова — как в сиде
    await setSoftRegistry(request, auth, await activeSoftMatrix(request, auth),
      [await employeeId(request, KOVALEV.email), await employeeId(request, LOGINOV.email)])
    await resetFreshSessions(request, auth, await employeeId(request, SUBJECT))
  })

  test('5.1 угроза → уведомление администратору → «Оставить» с причиной → работа по разрешению → отмена → угроза снова', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const subject = await employeeId(request, SUBJECT)
    const sessionId = await world(request, auth, subject, 'solo')

    // роль снята извне; уведомления по этому сотруднику ещё нет (чтение блока
    // сессий — тот же ленивый обход: до открытия карточки список не читаем)
    const threatNotes = async () => (await notifications(request, ADMIN)).items
      .filter((n) => n.event === THREAT_EVENT && n.url.includes(`/staff/${subject}/`)).length
    const before = await threatNotes()

    const card = new EmployeeCardPage(page)
    await login(page, ADMIN)
    // открыли блок сессий — угроза ушла администратору, не ждать часового обхода
    await card.openComp(subject)
    await expect(card.atRiskTag).toContainText('под угрозой срыва: нужно решение')
    await expect(card.decisionBlock).toContainText('остался без права роли')
    await expect(card.keepOnSessionBtn('soft')).toBeVisible()
    expect(await threatNotes()).toBe(before + 1)
    const side = await softSide(request, auth, subject, sessionId)
    expect(side.at_risk).toBe(true)
    expect(side.awaiting_decision).toBe(true)
    await shot(page, '01-decision-block')

    // уведомление → карточка сотрудника с подсвеченным решением
    const notes = new NotificationsPage(page)
    await notes.open()
    const note = notes.item('потерял право роли')
    await expect(note).toBeVisible()
    await shot(page, '02-admin-notification')
    // строка не кнопка (notifications-journal-table): переход — действием «Открыть»
    await notes.openItem('потерял право роли')
    await expect(page).toHaveURL(new RegExp(`/staff/${subject}/comp\\?decision=soft`))
    await expect(card.decisionRow('soft')).toHaveClass(/decision-highlight/)
    await shot(page, '03-decision-highlighted')

    // «Оставить на этой сессии»: причина обязательна, запрос уходит с ней
    await card.keepOnSessionBtn('soft').click()
    const grant = new SidePermissionDialog(page, 'grant')
    await grant.root.waitFor()
    await expect(grant.confirm).toBeDisabled()
    await shot(page, '04-keep-on-session-dialog')
    await grant.reason.fill(REASON)
    const granting = permissionResponse(page, sessionId)
    await grant.confirm.click()
    expect((await granting).status()).toBe(200)
    await expect(grant.root).toBeHidden()
    await expect(card.atRiskTag).toHaveCount(0)
    await expect(card.decisionBlock).toHaveCount(0)
    await expect(card.permissionMark('soft')).toContainText('без права роли — на эту сессию')
    await expect(card.revokePermissionBtn('soft')).toBeVisible()
    await shot(page, '05-permission-granted')

    // исполнитель без права роли: карточка оцениваемого открыта, в хабе метка,
    // в разметке плашка — по вердикту сервера, а не по роли
    await login(page, NO_RIGHT)
    // init-скрипт логина срабатывает только при загрузке документа — hash-переход
    // с карточки документ не перезагружает (тот же приём, что openCompAs)
    await page.goto('about:blank')
    const hub = new AssessmentsHubPage(page)
    await hub.open()
    await hub.selectState('Все оценки')
    // разрешение выдано soft-стороне — метка у «Оценка · soft»; фильтр по виду,
    // иначе первым совпадёт другая строка Дзюбы (порядок внимания, Т12)
    const taskRow = hub.taskRow('Дзюба', 'Оценка · soft')
    await expect(taskRow.getByTestId('task-by-permission')).toBeVisible()
    await shot(page, '06-hub-by-permission')

    await card.openComp(subject)
    // итог ревью ему закрыт — вкладки «Ревью» нет (и результата карточка не запрашивает)
    await expect(page.getByRole('tab', { name: /Ревью/ })).toHaveCount(0)
    await card.selectType('Софты')
    await expect(card.continueBtn).toBeVisible()
    await card.openMarkForm()
    await expect(card.permissionBanner).toContainText('по разрешению администратора')
    await shot(page, '07-marking-banner')
    // отметки и комментарий — от имени того же входа (роль employee): пускает разрешение
    await markAll(request, NO_RIGHT, subject, sessionId, ['soft'], 'manager')
    await sideComment(request, NO_RIGHT, sessionId, 'manager', 'soft')
    await page.reload()
    await card.sessionCard.waitFor()
    await card.selectType('Софты')
    await expect(card.finishBtn).toBeEnabled()
    const confirming = page.waitForResponse((res) => res.request().method() === 'POST'
      && res.url().includes(`/assessment-sessions/${sessionId}/confirm`))
    await card.finishBtn.click()
    expect((await confirming).status()).toBe(200)
    await expect(card.mgrGroup('soft').getByTestId('manager-confirmed-soft')).toBeVisible()
    await expect(card.permissionMark('soft')).toBeVisible()
    await shot(page, '08-confirmed-by-permission')

    // админ: возврат стороны (чтобы отменить разрешение на черновике) и отмена разрешения
    const returned = await request.post(`/api/v1/competencies/assessment-sessions/${sessionId}/return`, {
      headers: auth, data: { role: 'manager', type_code: 'soft', comment: 'E2E: доработать оценку' } })
    expect(returned.status(), `возврат стороны: ${await returned.text()}`).toBe(200)
    await card.openCompAs(ADMIN, subject)
    await expect(card.revokePermissionBtn('soft')).toBeVisible()
    await card.revokePermissionBtn('soft').click()
    const revoke = new SidePermissionDialog(page, 'revoke')
    await revoke.root.waitFor()
    await expect(revoke.root).toContainText('Отменить разрешение')
    await shot(page, '09-revoke-dialog')
    // «Отменить разрешение» диалога решения лишь открывает окно причины (Ф6):
    // пресет side-permission-revoke-reason обязателен, запрос уходит из него
    await revoke.confirm.click()
    await revoke.revokeReasonDialog.waitFor()
    const revoking = permissionResponse(page, sessionId, true)
    await revoke.pickRevokeReason('Оценщик вернулся к работе')
    await revoke.confirmRevoke()
    const revokeResp = await revoking
    expect(revokeResp.status()).toBe(200)
    expect((revokeResp.request()).postDataJSON() as { reason: string },
      'запрос отзыва несёт выбранный пресет (Ф6)').toMatchObject({ reason: 'Оценщик вернулся к работе' })
    await expect(card.atRiskTag).toBeVisible()
    await expect(card.decisionBlock).toBeVisible()
    await expect(card.permissionMark('soft')).toHaveCount(0)
    await shot(page, '10-threat-again')
    // исполнитель уведомлён; его задание стороны отменено
    const revoked = (await notifications(request, NO_RIGHT)).items
      .find((n) => n.event === 'assessment-permission-revoked')
    expect(revoked, 'уведомление исполнителю об отзыве').toBeTruthy()
    const mine = (await (await request.get('/api/v1/assignments/mine', {
      headers: await userAuth(request, NO_RIGHT) })).json()) as
      { kind: string; status: string; subject?: { id: number } }[]
    expect(mine.filter((a) => a.kind === 'competency-manager' && a.subject?.id === subject
      && ['pending', 'notified'].includes(a.status))).toHaveLength(0)
  })

  test('5.2 «Заменить» из блока решения открывает ответственные стороны, назначение действующего снимает угрозу; строка реестра — сессии, ждут решения', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const subject = await employeeId(request, SUBJECT)
    const loginov = await employeeId(request, LOGINOV.email)
    const vankov = await employeeId(request, VANKOV.email)
    const sessionId = await world(request, auth, subject, 'pair')

    // строка реестра версии называет сессии, ждущие решения, и ведёт в карточку; число
    // не фиксируем — открытые сессии с тем же действующим остаются от других спеков
    await login(page, ADMIN)
    const schemas = new SchemasPage(page)
    const openRegistry = async () => {
      await schemas.open()
      await schemas.openCard('Backend-разработчик', 'soft')
      await schemas.openAssessorsRegistry(await schemas.versionRow('активная'))
    }
    await openRegistry()
    const dzubaLink = () => schemas.assessorAwaiting(loginov).getByRole('link', { name: 'Дзюба' })
    await expect(schemas.assessorAwaiting(loginov)).toContainText(/Сессий ждут решения: [1-9]\d*/)
    await expect(dzubaLink()).toHaveAttribute('href', `#/staff/${subject}/comp?decision=soft`)
    await shot(page, '11-registry-awaiting')

    // ссылка → карточка с подсвеченным решением; «Заменить…» — в ответственные стороны
    await dzubaLink().click()
    const card = new EmployeeCardPage(page)
    await expect(card.decisionBlock).toBeVisible()
    await expect(card.decisionRow('soft')).toHaveClass(/decision-highlight/)
    await page.getByTestId('replace-responsible-btn-soft').click()
    const dlg = new SessionResponsiblesDialog(page)
    await dlg.root.waitFor()
    await expect(dlg.side('soft')).toContainText('под угрозой срыва')
    await expect(dlg.row(vankov)).toContainText('запасной')
    await shot(page, '12-replace-from-decision')
    await dlg.replaceActing(vankov, REASON)
    await expect(dlg.notice).toContainText('Действующим назначен: Ванков Сергей')
    await page.keyboard.press('Escape')
    await expect(dlg.root).toBeHidden()

    // назначение запасного сняло угрозу: решения больше не ждут — ни в карточке,
    // ни в реестре (вторая сессия сида осталась — её в этом тесте не трогали)
    await expect(card.atRiskTag).toHaveCount(0)
    await expect(card.decisionBlock).toHaveCount(0)
    const side = await softSide(request, auth, subject, sessionId)
    expect(side.at_risk).toBe(false)
    expect(side.awaiting_decision).toBe(false)
    await openRegistry()
    await expect(dzubaLink()).toHaveCount(0)
    await shot(page, '13-registry-after-replace')
  })
  test('5.3 исполнителю по разрешению открыта только работа по его сессии: ссылки ведут на сессию, обзор профиля закрыт (assessment-deep-links-scope)', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const subject = await employeeId(request, SUBJECT)
    const vankov = await employeeId(request, VANKOV.email)
    const sessionId = await world(request, auth, subject, 'pair')
    const target = `/staff/${subject}?session=${sessionId}`
    // до решения администратора карточка исполнителю закрыта (403) — даём разрешение
    const granted = await request.post(`/api/v1/competencies/assessment-sessions/${sessionId}/permission`,
      { headers: auth, data: { type_code: 'soft', reason: REASON } })
    expect(granted.status(), `разрешение: ${await granted.text()}`).toBe(200)
    const noRight = await userAuth(request, NO_RIGHT)
    const mine = (await (await request.get('/api/v1/assignments/mine', { headers: noRight })).json()) as
      { id: number; kind: string; status: string; subject?: { id: number } }[]
    const taskId = mine.find((a) => a.kind === 'competency-manager' && a.subject?.id === subject
      && ['pending', 'notified'].includes(a.status))!.id

    // карточка без параметра сессии — не обзор профиля, а «Компетенции»
    const card = new EmployeeCardPage(page)
    await login(page, NO_RIGHT)
    await page.goto('about:blank')
    await page.goto(`/#/staff/${subject}`)
    await expect(page).toHaveURL(new RegExp(`/staff/${subject}/comp$`))
    await expect(page.getByRole('tab', { name: /Обзор/ })).toHaveCount(0)
    await expect(page.getByRole('tab', { name: /Компетенции/ })).toBeVisible()
    // его сессия на месте, «Обзора» и «Ревью» нет
    await expect(card.sessionCard).toContainText(`Сессия #${sessionId}`)
    await shot(page, '14-executor-card-without-overview')

    // ссылка с сессией — в карточку на его сессию
    await page.goto(`/#${target}`)
    await expect(page).toHaveURL(new RegExp(`/staff/${subject}/comp\\?session=${sessionId}$`))
    await expect(card.sessionCard).toContainText(`Сессия #${sessionId}`)
    await shot(page, '15-executor-session-link')

    // «Сотрудники»: у чужой строки (подчинённый по оргструктуре) профиля нет, у своей — есть
    const staff = new StaffListPage(page)
    await staff.open()
    const dataRows = staff.table.locator('tbody tr')
    await expect(dataRows).toHaveCount(2)
    // чужая строка (рукль — он сам): другие действия на месте, профиля нет
    const foreign = staff.rows('Бэкендов')
    await expect(foreign).toHaveCount(1)
    await expect(foreign.getByTestId('staff-act-peers')).toBeVisible()
    await expect(foreign.getByTestId('staff-act-profile')).toHaveCount(0)
    // свой профиль — единственное действие «Профиль» в таблице, и оно в другой строке
    await expect(staff.table.getByTestId('staff-act-profile')).toHaveCount(1)
    await expect(dataRows.filter({ hasNotText: 'Бэкендов' }).getByTestId('staff-act-profile')).toBeVisible()
    await shot(page, '16-executor-staff-list')

    // администратор: ссылки реестров — в карточку на сессию строки, не на обзор
    await login(page, ADMIN)
    await page.goto('about:blank')
    const registry = new AssessmentSessionsPage(page)
    await registry.open()
    await registry.row(`#${sessionId}`).locator('[aria-label="Открыть карточку"]').click()
    await expect(page).toHaveURL(new RegExp(`/staff/${subject}/comp\\?session=${sessionId}$`))
    await expect(card.sessionCard).toContainText(`Сессия #${sessionId}`)
    await shot(page, '17-sessions-registry-card-link')

    const assignments = new AssignmentsPage(page)
    await assignments.openAssignment(taskId)
    await assignments.table.getByTestId('subject-link').click()
    await expect(page).toHaveURL(new RegExp(`/staff/${subject}/comp\\?session=${sessionId}$`))
    await expect(card.sessionCard).toContainText(`Сессия #${sessionId}`)
    await shot(page, '18-assignments-registry-card-link')

    // смена действующего на одной сессии: новому — уведомление со ссылкой на сессию
    await card.openComp(subject)
    await card.openResponsibles()
    const dlg = new SessionResponsiblesDialog(page)
    await dlg.replaceActing(vankov, REASON)
    await expect(dlg.notice).toContainText('Действующим назначен: Ванков Сергей')
    await page.keyboard.press('Escape')
    await expect(dlg.root).toBeHidden()
    const fresh = (await notifications(request, VANKOV)).items[0]!
    expect(fresh.event === 'assessment-responsible-assigned' && fresh.url === target,
      `уведомление новому действующему: ${fresh.event} → ${fresh.url}`).toBe(true)
    await login(page, VANKOV)
    await page.goto('about:blank')
    const notes = new NotificationsPage(page)
    await notes.open()
    // строка не кнопка (notifications-journal-table): переход — действием «Открыть»
    await notes.openItem('Вы — действующий ответственный за оценку сотрудника')
    await expect(page).toHaveURL(new RegExp(`/staff/${subject}/comp\\?session=${sessionId}$`))
    await expect(card.sessionCard).toContainText(`Сессия #${sessionId}`)
    await shot(page, '19-assigned-notification-target')
  })
})
