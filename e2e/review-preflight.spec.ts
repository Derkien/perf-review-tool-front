import { expect, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'
import { USERS, activeSoftMatrix, adminAuth, confirmSide, employeeId, login, markAll,
  resetFreshSessions, sessions, setSoftRegistry, syncRole } from './helpers'
import { CycleLaunchPage } from './pages/CycleLaunchPage'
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

test.describe('Гейты ревью по ассесментам (change 5; старт — карточка цикла, приказ 21.12)', () => {
  test('старт ревью через preflight с карточки цикла: находки, решения, сессии review', async ({ page, request }) => {
    const auth = await adminAuth(request)
    // мир спека: свой цикл-запуск (переходы стадии и preflight-старт — на карточке
    // цикла /admin/cycle-launch/:id). Состав — все активные без блокирующих:
    // сотрудники с blocking-находками исключаются миром, как это делает пользователь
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

    const cycleName = `preflight e2e ${Date.now()}`
    const launcher = new CycleLaunchPage(page)
    const { launchId, cycleId } = await launcher.createLaunchViaApi(request, auth, cycleName)
    try {
      const participantsPath = `/api/v1/reviews/cycles/${cycleId}/participants`
      const reportPath = `/api/v1/admin/cycles/${cycleId}/competency-preflight`
      const report = (await (await request.get(reportPath, { headers: auth })).json()) as { rows: PreflightRow[] }
      const rowOf = (id: number) => report.rows.find((r) => r.employee_id === id)!
      expect(rowOf(loginov)).toMatchObject({ suggested: 'accept', deferred: false })
      expect(rowOf(loginov).fresh_sessions.length).toBeGreaterThan(0)
      expect(rowOf(backendov)).toMatchObject({ suggested: 'exclude', min_period_blocked: true })
      const runRows = report.rows.filter((r) => r.suggested === 'run')
      expect(runRows.length, 'в отчёте есть кому запустить ассесмент цикла').toBeGreaterThan(0)

      await login(page, USERS.admin)
      // живая проверка состава (вкладка «Проверка»): сид заводит базу пиров каждому
      // (order:90/102) — находки «нет пиров» в запуске на всех активных нет; путь
      // «нет пиров → Пиры… на месте» (приказ 21.12, строка 13) покрыт unit-тестами
      // карточки (tests/cycle-launch.spec.ts): на сиде состояние недостижимо — набор
      // меньше минимума из нормы не выходит
      const liveCheck = launcher.liveCheckResponded()
      await launcher.openCard(launchId)
      await launcher.openCardCheck()
      const check = await liveCheck
      expect(check.warnings.map((w) => w.code), 'живая проверка сидового запуска').not.toContain('no_peers')
      await expect(launcher.cardLiveCheck).toBeVisible()
      // назад на «Управление»: тот же адрес — компонент не перемонтируется, вкладка
      // осталась бы «Проверкой», кнопки старта на ней нет
      await launcher.scope.getByTestId('cl-tab-manage').click()
      // «Начать сбор ачивок» на вкладке «Управление» → preflight-диалог с находками
      await launcher.openPreflightFromCard()
      const dialog = page.getByTestId('preflight-dialog')
      // хвост Дзюбы подсвечен; свежая пара и причина блокировки — в строках
      await expect(dialog.getByText(/открыта: regular/).first()).toBeVisible()
      await expect(dialog.getByText(/свежая: regular/).first()).toBeVisible()
      const blockedRow = dialog.getByTestId('preflight-decision-' + backendov)
      await expect(blockedRow).toContainText('Не включать')
      await expect(blockedRow).not.toContainText('Запустить')
      await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/preflight/01-dialog.png', fullPage: true })

      // старт с предзаполненными решениями (suggested): строки прогрузились —
      // кнопка активна (до применения отчёта она disabled и клик — noop)
      const start = launcher.preflightStart
      await expect(start).toContainText(`(${report.rows.length})`)
      await expect(start).toBeEnabled()
      // Логинова со свежей парой — намеренно «Не включать» (отложенный): вернём в
      // состав до-джойном решением «Зачесть»; у Бэкендова зачесть нечего (закрыт по
      // нормам, минимальный период не истёк) — сервер предлагает ему только «Не включать»
      await page.getByTestId(`preflight-option-${loginov}-exclude`).click()
      const sent = report.rows.map((r) => ({ employee_id: r.employee_id,
        decision: r.employee_id === loginov ? 'exclude' : r.suggested }))
      const transitionResp = page.waitForResponse(
        (r) => r.url().includes('/transition/'))
      await start.click()
      const tr = await transitionResp
      expect(tr.status(), `transition: ${await tr.text()}`).toBe(200)
      // карта = предложенные решения по каждой строке отчёта, кроме выбранного вручную
      expect(tr.request().postDataJSON().preflight_decisions).toEqual(sent)
      // цикл перешёл: плашка стадии на карточке сменилась на «сбор ачивок»
      await expect(launcher.cardStage).toHaveText(/сбор ачивок/i)
      await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/preflight/02-started.png', fullPage: true })

      // отложенный («не включать») — вне стартного состава: сессия цикла ему не создавалась
      const ofCycle = async (id: number) => (await sessions(request, auth, id))
        .filter((s) => s.goal === 'review')
      expect(await ofCycle(loginov)).toHaveLength(0)
      // «не включать»: каждый с этим решением — вне стартного состава, «зачесть» и
      // «запустить» — в нём. Ровенства нет: состав запуска исключает и блокирующие
      // находки проверки (createLaunchViaApi), их в отчёте preflight нет
      const excluded = ((await (await request.get(participantsPath, { headers: auth })).json()) as
        { excluded: { employee_id: number }[] }).excluded.map((e) => e.employee_id)
      const decisionOf = new Map(sent.map((d) => [d.employee_id, d.decision]))
      for (const r of report.rows) {
        const decision = decisionOf.get(r.employee_id)!
        if (decision === 'exclude') expect(excluded, `не включать: ${r.name}`).toContain(r.employee_id)
        else expect(excluded, `${decision}: ${r.name}`).not.toContain(r.employee_id)
      }
      // «запустить»: сессия цель review каждому run-участнику
      for (const r of runRows) expect(await ofCycle(r.employee_id), r.name).toHaveLength(1)
      // автозапуск виден в «Запусках»: пометка цикла, источник — старт цикла
      const launches = ((await (await request.get('/api/v1/admin/competency-reassessment/launches',
        { headers: auth })).json()) as { items: { id: number; source: string;
          cycle_id: number | null }[] }).items
      const auto = launches.find((l) => l.source === 'cycle_start' && l.cycle_id === cycleId)
      expect(auto, 'запуск решений preflight — в списке запусков').toBeDefined()

      // до-джойн — с карточки цикла (Н10, приказ 21.12: «все, что касается цикла,
      // делается из карточки циклов»; дашборд только смотрит): вкладка «Проверка» →
      // «Ассесменты цикла (до-джойн)»; Дзюбе меняем решение на force_close (админ)
      // и применяем — хвост закрывается, сессия review создаётся
      await launcher.openCard(launchId)
      await launcher.openDoJoinFromCard()
      const doJoinDialog = launcher.preflightDialog
      await expect(page.getByTestId('preflight-start')).toHaveCount(0)  // режима старта нет
      // решение Дзюбы → «Закрыть хвост» (force_close, доступно админу)
      const dzubaDecision = page.getByTestId(`preflight-decision-${dzuba}`)
      // выбор — радиокнопкой решения: пояснение «что произойдёт» начинается теми же словами
      await page.getByTestId(`preflight-option-${dzuba}-force_close`).click()
      const applyResp = page.waitForResponse((r) => r.url().includes('/apply'))
      await page.getByTestId(`preflight-apply-${dzuba}`).click()
      expect((await applyResp).status()).toBe(200)
      await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/preflight/03-dojoin.png', fullPage: true })
      expect(await ofCycle(dzuba)).toHaveLength(1)

      // отложенные («не включать») остаются строками отчёта с пометкой — иначе вернуть
      // их в цикл не из чего. Бэкендову (закрыт по нормам, минимальный период не истёк)
      // сервер предлагает только «Не включать» — «Зачесть» и «Запустить» не предлагаются
      // (order:35 «нельзя давать выбирать то, что нельзя сделать»)
      const blockedDeferred = doJoinDialog.getByTestId(`preflight-decision-${backendov}`)
      await expect(blockedDeferred.locator('xpath=ancestor::tr')).toContainText('не включён')
      await expect(page.getByTestId(`preflight-option-${backendov}-accept`)).toHaveCount(0)
      await expect(page.getByTestId(`preflight-option-${backendov}-run`)).toHaveCount(0)
      // Логинов (отложен при старте, свежая пара на месте): «Зачесть» до-джойном
      // возвращает его в состав
      const deferredRow = doJoinDialog.getByTestId(`preflight-decision-${loginov}`)
      await expect(deferredRow.locator('xpath=ancestor::tr')).toContainText('не включён')
      await page.getByTestId(`preflight-option-${loginov}-accept`).click()
      const rejoin = page.waitForResponse((r) => r.url().includes('/apply')
        && r.request().postDataJSON()?.employee_id === loginov)
      await page.getByTestId(`preflight-apply-${loginov}`).click()
      expect((await rejoin).status(), 'до-джойн: зачесть отложенному').toBe(200)
      expect((await rejoin).request().postDataJSON()).toEqual({ employee_id: loginov, decision: 'accept' })
      await expect(page.getByTestId(`preflight-decision-${loginov}`)
        .locator('xpath=ancestor::tr')).not.toContainText('не включён')
      const after = (await (await request.get(participantsPath, { headers: auth })).json()) as
        { excluded: { employee_id: number }[] }
      expect(after.excluded.map((e) => e.employee_id)).not.toContain(loginov)
      await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/preflight/04-dojoin-deferred.png', fullPage: true })

      // автозапуск виден в «Запусках» админки: пометка «автоматически, старт цикла» и номер цикла
      const reassessment = new ReassessmentPage(page)
      await reassessment.open()
      const autoRow = reassessment.launchRow(auto!.id)
      await expect(autoRow).toContainText('автоматически, старт цикла')
      await expect(autoRow).toContainText(`цикл #${cycleId}`)

    } finally {
      // мир: свой цикл отменяется — не остаётся «первым активным» для поздних спек
      const cancelled = await request.post(`/api/v1/reviews/cycles/${cycleId}/cancel`, { headers: auth, data: { reason: 'Цикл создан по ошибке' } })
      expect(cancelled.status(), `цикл #${cycleId} отменён после теста`).toBeLessThan(300)
    }
  })

  test('конфликт ручного запуска: 409 → force_close закрывает прежнюю и запускает новую', async ({ request }) => {
    const auth = await adminAuth(request)
    const dzuba = await employeeId(request, 'dziuba_v_s@itgri.ru')
    // свой мир: открытая сессия Дзюбы — на ней ручной запуск даёт конфликт. Раньше
    // тест держался на хвосте, оставленном первым тестом; теперь тот отменяет
    // свой цикл, и отмена закрывает сессии цикла. Мир чистится и до, и после:
    // упавший первый тест оставляет свой хвост Дзюбы открытым
    await resetFreshSessions(request, auth, dzuba)
    const tail = await request.post(LAUNCHES, { headers: auth,
      data: { employee_id: dzuba, goal: 'regular', reason: 'e2e: хвост для конфликта запуска' } })
    expect(tail.status(), `хвост: ${await tail.text()}`).toBe(201)
    try {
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
    } finally {
      await resetFreshSessions(request, auth, dzuba)
    }
  })
})
