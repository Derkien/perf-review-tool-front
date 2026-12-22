import { expect, test } from '@playwright/test'
import { adminAuth, employeeId, login, resetFreshSessions, USERS } from './helpers'
import { CycleLaunchPage } from './pages/CycleLaunchPage'

type StaleVersion = { matrix_id: number; type_code: string; role: string
                      version: number; status: string }
type PreflightRow = { employee_id: number; name: string; suggested: string
                      open_sessions: { session_id: number; stale_versions: StaleVersion[]
                                      urgent: boolean }[]
                      duplicates_outside_cycle: number }

/**
 * Находки preflight в окне до-джойна (change competency-wave-followups + Н10):
 * у участника с открытым хвостом отчёт называет дубли — открытые задания вне
 * цикла — отдельной находкой с количеством, «Оповестить» — решение по умолчанию,
 * «Запустить» при открытой сессии не предлагают. Окно открывается С КАРТОЧКИ
 * цикла (Н10: управление циклом — из карточки, дашборд только смотрит).
 *
 * Мир спеки — свой запуск (createLaunchViaApi): карточка есть только у
 * запущенного цикла, а сидовые циклы запусков не имеют, и Ванков без
 * руководителя (блокирующая no_manager) в состав запуска не попадает. Хвост
 * участнику состава создаём сами (свежий снапшот, без устаревших версий);
 * поимённое название устаревших версий снапшота в ОТЧЁТЕ (payload) проверяем
 * на сидовом цикле «self-review» — его хвост живёт только в API-данных.
 * Кадры — e2e/screenshots/preflight/.
 */
test('preflight (до-джойн с карточки): хвост назван с дублями вне цикла; при открытой сессии — «Включить в цикл» по умолчанию, «Оповестить» доступно',
  async ({ page, request }) => {
    const auth = await adminAuth(request)
    // сидовый мир: хвост Ванкова (устаревшая hard v1) назван в отчёте поимённо —
    // данные change competency-wave-followups на месте (UI-рендер версий — окно
    // preflight, компонент тот же; в этот мир Ванков запуском не входит)
    const seedCycles = (await (await request.get('/api/v1/reviews/cycles', { headers: auth })).json()) as
      { id: number; name: string; stage: string }[]
    // по имени, а не «первый на стадии»: цикл раннего спека подменял сидовый мир
    const seedCycle = seedCycles.find((c) => c.name === 'Тестовый цикл · self-review')!
    const vankov = await employeeId(request, 'cto_v@itgri.ru')
    const seedReport = (await (await request.get(
      `/api/v1/admin/cycles/${seedCycle.id}/competency-preflight`, { headers: auth })).json()) as
      { rows: PreflightRow[] }
    const vankovRow = seedReport.rows.find((r) => r.employee_id === vankov)!
    expect(vankovRow.open_sessions, 'хвост Ванкова из сида на месте (спека идёт первой в стеке)')
      .toHaveLength(1)
    expect(vankovRow.open_sessions[0]!.stale_versions).toEqual([
      expect.objectContaining({ type_code: 'hard', role: 'functional-manager',
                                version: 1, status: 'deprecated' })])
    expect(vankovRow.duplicates_outside_cycle).toBeGreaterThan(0)
    // order:35: «…даже открытый асессмент, который проходит, его нужно уже как бы
    // включать в цикл, чтобы он был результатом цикла» — по умолчанию «Включить в
    // цикл»; «Оповестить» остаётся доступным решением, «Запустить» не предлагают
    expect(vankovRow.suggested).toBe('adopt')

    // мир спеки: свой запуск (все активные без блокирующих), старт с картой
    // «Оповестить» по каждому — без создания сессий и отложенных
    const launcher = new CycleLaunchPage(page)
    const { launchId, cycleId } = await launcher.createLaunchViaApi(
      request, auth, `preflight findings ${Date.now()}`)
    const report = (await (await request.get(
      `/api/v1/admin/cycles/${cycleId}/competency-preflight`, { headers: auth })).json()) as
      { rows: PreflightRow[] }
    const target = report.rows.find((r) => r.open_sessions.length === 0 && r.suggested === 'run')!
    // старт с картой решений: сервер принимает только возможные решения (order:35:
    // «не выводить те действия, которые нельзя сделать») — с открытой сессией
    // «Оповестить», остальным «Не включать» (цикл теста отменяется в finally;
    // «Запустить» создал бы сессии участникам — мусор в общем мире стека)
    const started = await request.post(`/api/v1/reviews/cycles/${cycleId}/transition/start_self_review`,
      { headers: auth,
        data: { preflight_decisions: report.rows.map((r) =>
          ({ employee_id: r.employee_id, decision: r.open_sessions.length ? 'notify' : 'exclude' })) } })
    expect(started.status(), `старт: ${await started.text()}`).toBeLessThan(300)

    // хвост цели: открытая сессия вне цикла — дубль, запуск закрыт
    const created = await request.post('/api/v1/competencies/assessment-sessions',
      { headers: auth, data: { employee_id: target.employee_id, goal: 'regular',
                               reason: 'e2e: хвост для находок preflight' } })
    expect(created.status(), `сессия: ${await created.text()}`).toBe(201)
    const tailId = ((await created.json()) as { id: number }).id
    const reportNow = (await (await request.get(
      `/api/v1/admin/cycles/${cycleId}/competency-preflight`, { headers: auth })).json()) as
      { rows: PreflightRow[] }
    const row = reportNow.rows.find((r) => r.employee_id === target.employee_id)!
    expect(row.open_sessions.some((s) => s.session_id === tailId)).toBe(true)
    expect(row.duplicates_outside_cycle).toBeGreaterThan(0)

    try {
      await login(page, USERS.admin)
      await launcher.openCard(launchId)
      await launcher.openDoJoinFromCard()
      const rowLoc = launcher.preflightRow(target.employee_id)
      await expect(rowLoc).toContainText(target.name)
      await expect(rowLoc).toContainText('открыта: regular')
      await expect(rowLoc.getByTestId('duplicates-outside-cycle'))
        .toHaveText(`дублей вне цикла: ${row.duplicates_outside_cycle}`)
      // при открытой сессии запуск не предлагают; по умолчанию — «Включить в цикл»
      // (order:35), «Оповестить» — доступное решение с пояснением «что произойдёт»
      const decision = launcher.preflightDialog.getByTestId(`preflight-decision-${target.employee_id}`)
      // варианта-строки «Запустить» нет (слова нет и среди подписей решений)
      await expect(decision.getByText(/^Запустить/)).toHaveCount(0)
      await expect(decision).toContainText('Оповестить')
      await expect(launcher.preflightDialog.getByTestId(`preflight-effect-${target.employee_id}-adopt`))
        .toContainText('Включить в цикл')
      await expect(decision.locator('label', { hasText: 'Включить в цикл' })).toContainText('— предложено')
      await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/preflight/00-findings.png',
                              fullPage: true })

      // без применений: отчёт закрыт «Отменой», хвост не тронут
      await launcher.preflightDialog.getByRole('button', { name: 'Отмена', exact: true }).click()
      await launcher.preflightDialog.waitFor({ state: 'hidden' })
      const sessions = (await (await request.get(
        `/api/v1/competencies/employees/${target.employee_id}/assessment-sessions`,
        { headers: auth })).json()) as { id: number; status: string }[]
      expect(sessions.find((s) => s.id === tailId)!.status).toBe('open')
    } finally {
      // мир: хвост цели закрывается как у остальных спек (сидовые хвосты других
      // сотрудников не трогаются), цикл отменяется — не остаётся «первым активным»
      await resetFreshSessions(request, auth, target.employee_id)
      const cancelled = await request.post(`/api/v1/reviews/cycles/${cycleId}/cancel`, { headers: auth, data: { reason: 'Цикл создан по ошибке' } })
      expect(cancelled.status(), `цикл #${cycleId} отменён после теста`).toBeLessThan(300)
    }
  })
