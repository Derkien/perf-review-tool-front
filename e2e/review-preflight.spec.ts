import { expect, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'
import { USERS, activeSoftMatrix, adminAuth, confirmSide, employeeId, login, markAll,
  resetFreshSessions, sessions, setSoftRegistry, syncRole } from './helpers'
import { ReassessmentPage } from './pages/ReassessmentPage'

type Auth = { Authorization: string }
type PreflightRow = { employee_id: number; name: string; suggested: string; deferred?: boolean
                      open_sessions: { session_id: number }[]
                      fresh_sessions: unknown[] }
const LAUNCHES = '/api/v1/competencies/assessment-sessions'

/** Свежий результат: открытая сессия закрывается по нормам (ничего не размечено) —
 *  не «свежая», а минимальный период ещё не истёк → предложение «не включать». */
async function closedTodayByNorms(r: APIRequestContext, auth: Auth, employee: number) {
  await resetFreshSessions(r, auth, employee)
  const created = await r.post(LAUNCHES, { headers: auth,
    data: { employee_id: employee, goal: 'regular', reason: 'e2e: хвост, закрытый по норме' } })
  expect(created.status(), `сессия: ${await created.text()}`).toBe(201)
  const closed = await r.patch(`${LAUNCHES}/${(await created.json() as { id: number }).id}/close`, { headers: auth })
  expect(closed.status(), `закрытие: ${await closed.text()}`).toBe(200)
}

/** Свежий результат: обе стороны размечены реальными отметками сегодня и подтверждены,
 *  сессия утверждена — в отчёте preflight «свежая» (кандидат на зачёт). */
async function freshApprovedPair(r: APIRequestContext, auth: Auth, employee: number) {
  await resetFreshSessions(r, auth, employee)
  const created = await r.post(LAUNCHES, { headers: auth,
    data: { employee_id: employee, goal: 'regular', reason: 'e2e: свежая пара для зачёта' } })
  expect(created.status(), `сессия: ${await created.text()}`).toBe(201)
  const sess = (await sessions(r, auth, employee)).find((s) => s.status === 'open')!
  const staff = await (await r.get('/api/v1/staff/employees?active=true', { headers: auth }))
    .json() as { id: number; email: string }[]
  const who = (id: number, role: string) => ({ email: staff.find((e) => e.id === id)!.email, role })
  // самооценка роли не требует, а dev-вход «сотрудником» перекидывает роль учётки:
  // назначенный оценщик теряет право разметки (единое правило исполнителя) —
  // тестовый аккаунт входит своей ролью
  const selfEmail = staff.find((e) => e.id === employee)!.email
  const self = Object.values(USERS).find((u) => u.email === selfEmail) ?? who(employee, 'employee')
  await markAll(r, self, employee, sess.id, sess.completeness!.self!.stages.map((s) => s.type_code), 'self')
  expect(await confirmSide(r, self, employee, sess.id, 'self'), 'подтверждение self').toBe(200)
  for (const side of sess.sides.filter((s) => s.role === 'manager')) {
    // работает действующий (change assessment-session-responsibles); права разметки —
    // по системной роли: line — soft, functional — hard
    const executor = who(side.acting_employee_id!, side.type_code === 'hard' ? 'functional-manager' : 'line-manager')
    await markAll(r, executor, employee, sess.id, [side.type_code!], 'manager')
    expect(await confirmSide(r, executor, employee, sess.id, 'manager', side.type_code),
      `подтверждение manager/${side.type_code}`).toBe(200)
  }
  const approved = await r.post(`${LAUNCHES}/${sess.id}/approve`, { headers: auth })
  expect(approved.status(), `утверждение: ${await approved.text()}`).toBe(200)
}

test.describe('Гейты ревью по ассесментам (change 5)', () => {
  test('старт ревью через preflight: находки, решения, цикл стартует сессиями review', async ({ page, request }) => {
    const auth = await adminAuth(request)
    // цикл в подготовке — тот, что ниже выбирает дашборд («Тестовый цикл · preparation»):
    // не `[0]` (новее — циклы, оставленные другими спеками) и не «первый активный»
    // (в мире сида есть циклы и на поздних стадиях)
    const cycleId = ((await (await request.get('/api/v1/reviews/cycles', { headers: auth })).json()) as
      { id: number; name: string; stage: string }[]).find((c) => c.stage === 'preparation')!.id
    const participantsPath = `/api/v1/reviews/cycles/${cycleId}/participants`
    const reportPath = `/api/v1/admin/cycles/${cycleId}/competency-preflight`

    // мир спека (не зависящий от того, что оставили ранние спеки):
    // Логинов — свежая утверждённая пара (зачёт); Бэкендов — закрытый по норме
    // хвост (запуск закрыт мин-периодом → «не включать сейчас»).
    // Логинов — сам в реестре soft: без второго способного его сессию не запустить
    // («единственный ответственный — сам сотрудник») — реестр и роль Ковалёва в силе
    const loginov = await employeeId(request, 'loginov_p_a@itgri.ru')
    const backendov = await employeeId(request, 'backendov_b_b@itgri.ru')
    const kovalev = { email: 'kovalev_t_p@itgri.ru', role: 'line-manager' }
    await syncRole(request, kovalev)
    await setSoftRegistry(request, auth, await activeSoftMatrix(request, auth),
      [await employeeId(request, kovalev.email), loginov])
    // хвост Дзюбы — открытая сессия (в сиде есть; ранние спеки могли убрать)
    const dzuba = await employeeId(request, 'dziuba_v_s@itgri.ru')
    await resetFreshSessions(request, auth, dzuba)
    const tail = await request.post(LAUNCHES, { headers: auth,
      data: { employee_id: dzuba, goal: 'regular', reason: 'e2e: хвост — открытая сессия' } })
    expect(tail.status(), `сессия Дзюбы: ${await tail.text()}`).toBe(201)
    await freshApprovedPair(request, auth, loginov)
    await closedTodayByNorms(request, auth, backendov)
    const report = (await (await request.get(reportPath, { headers: auth })).json()) as { rows: PreflightRow[] }
    const rowOf = (id: number) => report.rows.find((r) => r.employee_id === id)!
    expect(rowOf(loginov)).toMatchObject({ suggested: 'accept', deferred: false })
    expect(rowOf(loginov).fresh_sessions.length).toBeGreaterThan(0)
    expect(rowOf(backendov)).toMatchObject({ suggested: 'exclude', min_period_blocked: true })
    const runRows = report.rows.filter((r) => r.suggested === 'run')
    expect(runRows.length, 'в отчёте есть кому запустить ассесмент цикла').toBeGreaterThan(0)

    await login(page, USERS.admin)
    await page.goto('/#/dashboard')
    await page.getByRole('combobox').first().click()
    await page.getByRole('option', { name: /Тестовый цикл · preparation/ }).click()

    // клик «Начать сбор ачивок» → preflight-диалог с находками
    // (GET preflight — маркер, что фронт реально запросил отчёт)
    const preflightResp = page.waitForResponse(
      (r) => r.url().includes('competency-preflight') && !r.url().includes('apply'))
    await page.getByRole('button', { name: 'Начать сбор ачивок' }).click()
    expect((await preflightResp).status()).toBe(200)
    const dialog = page.getByTestId('preflight-dialog')
    await expect(dialog).toBeVisible()
    // хвост Дзюбы (открытая сессия сида) подсвечен; свежая пара и причина блокировки — в строках
    await expect(dialog.getByText(/открыта:/).first()).toBeVisible()
    await expect(dialog.getByText(/свежая: regular/).first()).toBeVisible()
    const blockedRow = dialog.getByTestId('preflight-decision-' + backendov)
    await expect(blockedRow).toContainText('Не включать')
    await expect(blockedRow).not.toContainText('Запустить')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/preflight/01-dialog.png', fullPage: true })

    // старт с предзаполненными решениями (suggested): строки прогрузились —
    // кнопка активна (до применения отчёта она disabled и клик — noop)
    const start = page.getByTestId('preflight-start')
    await expect(start).toContainText(`(${report.rows.length})`)
    await expect(start).toBeEnabled()
    const transitionResp = page.waitForResponse(
      (r) => r.url().includes('/transition/'))
    await start.click()
    const tr = await transitionResp
    expect(tr.status(), `transition: ${await tr.text()}`).toBe(200)
    // карта = предложенные решения по каждой строке отчёта
    expect(tr.request().postDataJSON().preflight_decisions).toEqual(
      report.rows.map((r) => ({ employee_id: r.employee_id, decision: r.suggested })))
    // цикл перешёл: тег стадии в карточке цикла сменился на «сбор ачивок»
    await expect(page.locator('.cards .p-tag').first()).toHaveText(/сбор ачивок/i)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/preflight/02-started.png', fullPage: true })

    // зачёт: свежая пара Логинова зачтена — сессии цикла ему не создавалось
    const ofCycle = async (id: number) => (await sessions(request, auth, id))
      .filter((s) => s.goal === 'review')
    expect(await ofCycle(loginov)).toHaveLength(0)
    // «не включать»: Бэкендов вне стартного состава — ровно строки с этим решением
    const excluded = ((await (await request.get(participantsPath, { headers: auth })).json()) as
      { excluded: { employee_id: number }[] }).excluded.map((e) => e.employee_id).sort()
    expect(excluded).toEqual(report.rows.filter((r) => r.suggested === 'exclude')
      .map((r) => r.employee_id).sort())
    // «запустить»: сессия цель review каждому run-участнику
    for (const r of runRows) expect(await ofCycle(r.employee_id), r.name).toHaveLength(1)
    // автозапуск виден в «Запусках»: пометка цикла, источник — старт цикла
    const launches = (await (await request.get('/api/v1/admin/competency-reassessment/launches',
      { headers: auth })).json()) as { id: number; source: string; cycle_id: number | null }[]
    const auto = launches.find((l) => l.source === 'cycle_start' && l.cycle_id === cycleId)
    expect(auto, 'запуск решений preflight — в списке запусков').toBeDefined()
    // до-джойн кнопкой: цикл стартовал — «Ассесменты цикла (до-джойн)» открывает
    // отчёт с per-row применением; Дзюбе меняем решение на force_close (админ)
    // и применяем — хвост закрывается, сессия review создаётся
    await page.getByTestId('dojoin-btn').click()
    const doJoinDialog = page.getByTestId('preflight-dialog')
    await expect(doJoinDialog).toBeVisible()
    await expect(page.getByTestId('preflight-start')).toHaveCount(0)  // режима старта нет
    // решение Дзюбы → «Закрыть хвост» (force_close, доступно админу)
    const dzubaDecision = page.getByTestId(`preflight-decision-${dzuba}`)
    await dzubaDecision.getByText('Закрыть хвост').click()
    const applyResp = page.waitForResponse((r) => r.url().includes('/apply'))
    await page.getByTestId(`preflight-apply-${dzuba}`).click()
    expect((await applyResp).status()).toBe(200)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/preflight/03-dojoin.png', fullPage: true })
    expect(await ofCycle(dzuba)).toHaveLength(1)

    // отложенный («не включать сейчас») остаётся строкой отчёта с пометкой — иначе
    // вернуть его в цикл не из чего; «Зачесть» до-джойном возвращает его в состав
    const deferredRow = doJoinDialog.getByTestId(`preflight-decision-${backendov}`)
    await expect(deferredRow.locator('xpath=ancestor::tr')).toContainText('отложен')
    await deferredRow.getByText('Зачесть').click()
    const rejoin = page.waitForResponse((r) => r.url().includes('/apply')
      && r.request().postDataJSON()?.employee_id === backendov)
    await page.getByTestId(`preflight-apply-${backendov}`).click()
    expect((await rejoin).status(), 'до-джойн: зачесть отложенному').toBe(200)
    expect((await rejoin).request().postDataJSON()).toEqual({ employee_id: backendov, decision: 'accept' })
    await expect(page.getByTestId(`preflight-decision-${backendov}`)
      .locator('xpath=ancestor::tr')).not.toContainText('отложен')
    const after = (await (await request.get(participantsPath, { headers: auth })).json()) as
      { excluded: { employee_id: number }[] }
    expect(after.excluded.map((e) => e.employee_id)).not.toContain(backendov)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/preflight/04-dojoin-deferred.png', fullPage: true })

    // автозапуск виден в «Запусках» админки: пометка «автоматически, старт цикла» и номер цикла
    const reassessment = new ReassessmentPage(page)
    await reassessment.open()
    const autoRow = reassessment.launchRow(auto!.id)
    await expect(autoRow).toContainText('автоматически, старт цикла')
    await expect(autoRow).toContainText(`цикл #${cycleId}`)
  })

  test('конфликт ручного запуска: 409 → force_close закрывает прежнюю и запускает новую', async ({ request }) => {
    const auth = await adminAuth(request)
    const dzuba = await employeeId(request, 'dziuba_v_s@itgri.ru')
    const r1 = await request.post('/api/v1/competencies/assessment-sessions', {
      headers: auth, data: { employee_id: dzuba, goal: 'regular' },
    })
    expect(r1.status()).toBe(409)
    expect(((await r1.json()) as { detail: string }).detail).toContain('conflict_resolution')
    const r2 = await request.post('/api/v1/competencies/assessment-sessions', {
      headers: auth,
      data: { employee_id: dzuba, goal: 'regular', reason: 'e2e',
              conflict_resolution: 'force_close' },
    })
    expect(r2.status()).toBe(201)
  })
})
