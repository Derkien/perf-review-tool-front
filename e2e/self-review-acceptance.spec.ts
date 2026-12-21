import { expect, test, type APIRequestContext } from '@playwright/test'
import { adminAuth, allAssignments, employeeId, login, USERS, userAuth } from './helpers'
import { AssessmentsHubPage } from './pages/AssessmentsHubPage'
import { MyReviewPage } from './pages/MyReviewPage'
import { SelfReviewsPage } from './pages/SelfReviewsPage'

/**
 * Полный цикл анкеты (change self-review-acceptance): сотрудник отправил селф-ревью →
 * руководитель вернул из хаба «Оценки» с комментарием → сотрудник видит комментарий,
 * правит и отправляет снова → руководитель принял из хаба → админ в реестре «Анкеты
 * цикла» отменяет принятие (причина-пресет), принимает снова, исправляет текст с
 * причиной → «Отправить на оценку» без пиров — модалка отказа → «Пиры…» добавил пира
 * на месте → отправка: тост «Отправлено: 1».
 *
 * Мир — сид: Бэкендов (backendov_b_b, employee) — backend-разработчик, его линейный
 * руководитель Логинов (loginov_p_a, line-manager) — обе учётки сидовые (seed_demo.py:
 * команда Backend, Логинов — тимлид). Обязательные пиры — команда, но руководители
 * парами не бывают: у Бэкендова итоговый набор пуст — сценарий «некому рассылать»
 * воспроизводится естественным миром. Пир для успешной отправки — Дзюба (Android,
 * не рукль) — добавляется значком «Пиры…» и убирается за собой.
 *
 * Первый отправка сотрудника — через API (параллельный актёр, как принято в спеках):
 * выбор цикла «Моего ревью» — зона F-SR-B; UI-шаги сотрудника начинаются с комментария
 * возврата и my-review-resubmit, анкета — цикл возврата (?cycle_id= диплинка задания).
 * Каждый шаг — статус анкеты через API в expect.poll (возвращает значение) и экранная
 * проверка. За собой: пировый выбор Дзюбы снимается, созданные пайр-задания отменяются;
 * анкету сбрасываем в черновик в начале — прогон идемпотентен.
 */

const EMPLOYEE = USERS.employee
const MANAGER = USERS.lineManager
/** комментарий возврата — его сотрудник увидит баннером и тест сверит дословно */
const RETURN_COMMENT = 'Допиши измеримый результат — что ускорил и на сколько'
const PEER_NAME = 'Дзюба Владимир'

type Cycle = { id: number; name: string; stage: string }
type RegistryRow = { id: number; employee_id: number; status: string; employee_name: string;
  peers_count?: number }

/** цикл стадии сбора ачивок: рассылка пиров открыта (send: self-review/peer-review/…).
 *  Сидовый — по имени, а не «первый на стадии»: цикл, оставленный ранним спеком,
 *  подменял сцену (анкеты сида в его реестре нет). */
async function selfReviewCycle(r: APIRequestContext, auth: { Authorization: string }): Promise<Cycle> {
  const resp = await r.get('/api/v1/reviews/cycles', { headers: auth })
  expect(resp.status(), 'список циклов').toBeLessThan(300)
  const cycles = (await resp.json()) as Cycle[]
  const cycle = cycles.find((c) => c.name === 'Тестовый цикл · self-review')
  expect(cycle, 'цикл «Тестовый цикл · self-review» в мире сида').toBeTruthy()
  return cycle!
}

/** анкета сотрудника в цикле реестром (админ видит все) */
async function registryRow(r: APIRequestContext, auth: { Authorization: string },
                           cycleId: number, empId: number): Promise<RegistryRow | null> {
  const resp = await r.get('/api/v1/reviews/self-reviews',
    { headers: auth, params: { cycle_id: cycleId, employee_id: empId, page_size: 200 } })
  expect(resp.status(), 'реестр анкет').toBeLessThan(300)
  const body = (await resp.json()) as { items: RegistryRow[] }
  return body.items.find((i) => i.employee_id === empId) ?? null
}

/** статус анкеты для expect.poll (возвращает значение) */
async function selfStatus(r: APIRequestContext, auth: { Authorization: string },
                          cycleId: number, empId: number): Promise<string> {
  const row = await registryRow(r, auth, cycleId, empId)
  expect(row, 'анкета в реестре цикла').toBeTruthy()
  return row!.status
}

/** чистая сцена: анкета — в черновике (accepted → reopen админом, submitted → return руклём) */
async function resetToDraft(r: APIRequestContext, admin: { Authorization: string },
                            manager: { Authorization: string }, cycleId: number, empId: number) {
  const row = await registryRow(r, admin, cycleId, empId)
  if (!row) return null
  if (row.status === 'accepted') {
    const reopen = await r.post(`/api/v1/reviews/self-reviews/${row.id}/reopen`,
      { headers: admin, data: { comment: 'e2e: сброс сцены' } })
    expect(reopen.status(), `reopen: ${await reopen.text()}`).toBeLessThan(300)
  }
  if (row.status === 'submitted') {
    const ret = await r.post(`/api/v1/reviews/self-reviews/${row.id}/return`,
      { headers: manager, data: { comment: 'e2e: сброс сцены' } })
    expect(ret.status(), `return: ${await ret.text()}`).toBeLessThan(300)
  }
  return (await registryRow(r, admin, cycleId, empId))!
}

/** отправка селф-ревью сотрудником через API (параллельный актёр) */
async function submitSelf(r: APIRequestContext, empAuth: { Authorization: string },
                          cycleId: number, text: string) {
  const resp = await r.post('/api/v1/reviews/self', { headers: empAuth, data: {
    cycle_id: cycleId, submit: true,
    achievements: [{ text, self_rating: 'A' }, { text: 'E2E: провёл ревью очередей', self_rating: 'B' }],
  } })
  expect(resp.status(), `отправка селф-ревью: ${await resp.text()}`).toBeLessThan(300)
}

/** пировый выбор руклём — снимает добавленного спеком пира */
async function clearPeer(r: APIRequestContext, manager: { Authorization: string },
                         empId: number, cycleId: number, peerId: number) {
  const resp = await r.put(`/api/v1/reviews/peer-selections/${empId}`,
    { headers: manager, data: { cycle_id: cycleId, add_ids: [], remove_ids: [peerId] } })
  expect(resp.status(), `снятие пира: ${await resp.text()}`).toBeLessThan(300)
}

/** созданные рассылкой пайр-задания конкретно Дзюбе — отменяются админом
 *  (сидовые задания другим оценщикам не трогаем: фильтр по исполнителю) */
async function cancelPeerAssignments(r: APIRequestContext, admin: { Authorization: string },
                                     subjectId: number, peerId: number) {
  const all = await allAssignments(r, admin, { subject_id: subjectId })
  const ids = all.filter((a) => a.kind === 'peer-review'
    && ['pending', 'notified'].includes(a.status)
    && a.assignee?.id === peerId).map((a) => a.id)
  if (ids.length) {
    const res = await r.post('/api/v1/admin/assignments/bulk',
      { headers: admin, data: { action: 'cancel', ids } })
    expect(res.status(), `отмена заданий: ${await res.text()}`).toBeLessThan(300)
  }
}

test.describe('Анкеты цикла: приём и рассылка (change self-review-acceptance)', () => {
  test('возврат и повторная отправка через хаб; админ правит в реестре и рассылает', async ({ page, request }) => {
    test.setTimeout(240_000)
    const admin = await adminAuth(request)
    const manager = await userAuth(request, MANAGER)
    const employee = await userAuth(request, EMPLOYEE)
    const cycle = await selfReviewCycle(request, admin)
    const empId = await employeeId(request, EMPLOYEE.email)
    const peerId = await employeeId(request, 'dziuba_v_s@itgri.ru')
    const row = await resetToDraft(request, admin, manager, cycle.id, empId)
    expect(row, 'анкета Бэкендова в цикле сбора ачивок').toBeTruthy()

    // 1. сотрудник отправил (API — параллельный актёр)
    await submitSelf(request, employee, cycle.id, 'E2E: ускорил прогоны с 75 до 15 минут')
    await expect.poll(() => selfStatus(request, admin, cycle.id, empId)).toBe('submitted')

    // 2. руководитель вернул из хаба «Оценки» с комментарием (строка — по циклу:
    //    очередь хаба идёт по всем живым циклам, в сиде у Бэкендова «отправлено» и там)
    await login(page, MANAGER)
    const hub = new AssessmentsHubPage(page)
    await hub.open()
    await hub.returnSelf('Бэкендов', cycle.name, RETURN_COMMENT)
    await expect.poll(() => selfStatus(request, admin, cycle.id, empId)).toBe('draft')

    // 3. сотрудник видит комментарий возврата, правит, отправляет снова
    //    (цикл — диплинк задания ?cycle_id=). Смена пользователя — с уходом со
    //    страницы: login() только кладёт токен, а hash-переход документ не
    //    перезагружает — приложение оставалось в сеансе руководителя
    await page.goto('about:blank')
    await login(page, EMPLOYEE)
    await page.goto(`/#/my-review?cycle_id=${cycle.id}`)
    const myReview = new MyReviewPage(page)
    await myReview.achievementFields.first().waitFor()
    await myReview.expectReturned(RETURN_COMMENT)
    await myReview.fillAchievement(0, 'E2E: ускорил прогоны в 5 раз — с 75 до 15 минут')
    expect((await myReview.resubmit()).ok(), 'повторная отправка').toBe(true)
    await expect.poll(() => selfStatus(request, admin, cycle.id, empId)).toBe('submitted')

    // 4. руководитель принял из хаба
    await page.goto('about:blank')
    await login(page, MANAGER)
    await hub.open()
    await hub.acceptSelf('Бэкендов', cycle.name)
    await expect.poll(() => selfStatus(request, admin, cycle.id, empId)).toBe('accepted')

    // 5. админ в реестре «Анкеты цикла» (цикл — из адреса гайда карточки)
    await page.goto('about:blank')
    await login(page, USERS.admin)
    const registry = new SelfReviewsPage(page)
    await registry.open(cycle.id)
    await registry.expectStatus('Бэкендов Борис', /Принята/i)
    // строка называет отсутствие пиров прямо: «некому рассылать»
    await expect(registry.noPeersTag('Бэкендов Борис')).toBeVisible()

    // К3 (окно в границах экрана): диалог решения — не шире 94 % вьюпорта
    // (окно отмены принятия теперь и в общем реестре окон [G10])
    await registry.rowAction('Бэкендов Борис', 'Отменить принятие').click()
    const reopenDlg = registry.reopenDialog()
    await reopenDlg.waitFor()
    const box = await reopenDlg.boundingBox()
    expect(box, 'геометрия окна отмены принятия').toBeTruthy()
    expect(box!.width).toBeLessThanOrEqual(0.94 * page.viewportSize()!.width)
    await page.keyboard.press('Escape')
    await registry.waitDialogClosed()

    // отменить принятие с причиной-пресетом
    await registry.reopenWithPreset('Бэкендов Борис', 'Принято по ошибке')
    await expect.poll(() => selfStatus(request, admin, cycle.id, empId)).toBe('submitted')
    await registry.expectStatus('Бэкендов Борис', /отправлено/i)

    // принять снова — подтверждение с «Кого: ФИО»
    await registry.accept('Бэкендов Борис')
    await expect.poll(() => selfStatus(request, admin, cycle.id, empId)).toBe('accepted')

    // исправить текст принятой анкеты с причиной — состояние не меняется
    await registry.correctText('Бэкендов Борис',
      'E2E: ускорил прогоны в 5 раз, исправлено админом', 'Опечатка')
    await expect.poll(() => selfStatus(request, admin, cycle.id, empId)).toBe('accepted')

    // 6. отправка без пиров — отказ модалкой, анкета осталась принятой
    const blockedSend = await registry.sendForReview('Бэкендов Борис')
    expect(blockedSend.sent).toBe(0)
    expect(blockedSend.blocked.map((b) => b.employee_name)).toContain('Бэкендов Борис')
    await registry.expectBlockedModal(['Бэкендов Борис'])
    await expect.poll(() => selfStatus(request, admin, cycle.id, empId)).toBe('accepted')

    // 7. «Пиры…» — добавить пира на месте, сохранение перечитывает строку
    await registry.addPeer('Бэкендов Борис', PEER_NAME)
    await expect.poll(async () => (await registryRow(request, admin, cycle.id, empId))!.peers_count ?? 0,
      { message: 'пир сохранён' }).toBeGreaterThan(0)

    // 8. отправка: тост «Отправлено: 1»
    const okSend = await registry.sendForReview('Бэкендов Борис')
    expect(okSend.sent).toBe(1)
    await expect(page.getByText('Отправлено: 1')).toBeVisible()
    await expect.poll(() => selfStatus(request, admin, cycle.id, empId)).toBe('accepted')

    // за собой: пировый выбор снят, задания Дзюбы отменены (анкета остаётся принятой —
    // сброс в начало прогона делает resetToDraft)
    await clearPeer(request, manager, empId, cycle.id, peerId)
    await cancelPeerAssignments(request, admin, empId, peerId)
  })
})
