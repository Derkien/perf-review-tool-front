import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import { activeSoftMatrix, adminAuth, confirmSide, employeeId, login, markAll,
         resetFreshSessions, sessions, syncRole, userAuth, type SessionRow } from './helpers'
import { AssessmentsHubPage } from './pages/AssessmentsHubPage'
import { SchemasPage } from './pages/SchemasPage'

/**
 * Повторное подтверждение и возврат исполнителя (change
 * competency-assessor-reconfirmation) на эфемерном e2e-стеке — путь администратора:
 * снятие ответственного — модалка воздействия до нажатия (записи — переходами в блок
 * сессии), после снятия сторона «требует повторного подтверждения» (блок сессии,
 * задание в хабе); назначение исключённого — выбор «вернуть / оставить преемнику»;
 * действие строки «Вернуть подтверждения · N» возвращает сторону как было;
 * «перекинуться некому» — модалка до нажатия; значок нерешённых вопросов на входе в
 * админку и переход по ?attention=1. Кадры — e2e/screenshots/reconfirmation/.
 *
 * Самодостаточен: реестр, сессию и подтверждение стороны готовит сам, роли и
 * реестр возвращает в finally.
 */
const KOVALEV = 'Ковалёв Тимур'
const LOGINOV = 'Логинов Пётр'
const SOFT = { kovalev: { email: 'kovalev_t_p@itgri.ru', role: 'line-manager' },
               loginov: { email: 'loginov_p_a@itgri.ru', role: 'line-manager' } }
const ADMIN = { email: 'admin@itgri.ru', role: 'admin' }
const SHOTS = 'e2e/screenshots/reconfirmation'

type Group = { type_code: string; specialty: string
               versions: { id: number; version: number; status: string }[] }

/** Строка версии в карточке — по номеру (первая ячейка строки — «vN»). */
async function versionRowOf(schemas: SchemasPage, version: number) {
  const rows = schemas.versionRows()
  return rows.filter({ has: schemas.page.locator('td:first-child', { hasText: new RegExp(`^v${version}$`) }) })
}

/** Подсказка элемента полностью проявилась (кадр). Под нагрузкой блок успевает
 *  перерисоваться между наведением и проверкой — подсказка снимается; наводим заново,
 *  пока не устоится (ловилось на полном прогоне в четыре шарда). Перед повторным
 *  наведением указатель уводится: hover() в ту же точку не даёт нового mouseenter
 *  перерисованному узлу — 19.12 так и не дождались подсказки за 15 с. */
async function tooltipShown(target: Locator, match: string, ...expected: string[]) {
  const tip = target.page().locator('.p-tooltip').filter({ hasText: match })
  await expect(async () => {
    await target.page().mouse.move(0, 0)
    await target.hover()
    for (const text of expected) await expect(tip).toContainText(text)
    await expect(tip).toHaveCSS('opacity', '1')
  }).toPass({ timeout: 15_000 })
}

test('снятие → повторное подтверждение → возврат как было; «некому», значок и ?attention=1', async ({ page, request }) => {
  test.setTimeout(180_000)
  const auth = await adminAuth(request)
  const dzuba = await employeeId(request, 'dziuba_v_s@itgri.ru')
  const kovalev = await employeeId(request, SOFT.kovalev.email)
  const loginov = await employeeId(request, SOFT.loginov.email)
  const softMatrixId = await activeSoftMatrix(request, auth)
  const groups = ((await (await request.get('/api/v1/competencies/schemas', { headers: auth }))
    .json()) as { groups: Group[] }).groups
  const softGroup = groups.find((g) => g.versions.some((v) => v.id === softMatrixId))!
  const softVersion = softGroup.versions.find((v) => v.id === softMatrixId)!
  const registryPath = `/api/v1/competencies/schemas/${softMatrixId}/assessors`
  const sessionOf = async (): Promise<SessionRow> =>
    (await sessions(request, auth, dzuba)).find((s) => s.id === sessionId)!
  const sideOf = (s: SessionRow) =>
    s.sides.find((x) => x.role === 'manager' && x.type_code === 'soft')!
  const shot = async (name: string) => {
    await page.mouse.move(640, 30)  // тултип под курсором не попадает в кадр
    await page.screenshot({ animations: 'disabled', path: `${SHOTS}/${name}.png` })
  }

  // мир: оба способны (роль сида) и стоят в реестре soft; свежая сессия Дзюбы —
  // Ковалёв (первый в реестре) действующий, Логинов запасной; Ковалёв подтвердил soft
  await syncRole(request, SOFT.kovalev)
  await syncRole(request, SOFT.loginov)
  // порядок в реестре = приоритет: запасного снимаем и ставим после Ковалёва — иначе
  // после прошлого прогона (упавшего на снятии) первый в реестре Логинов и сессия
  // достаётся ему
  await request.delete(`${registryPath}/soft/${loginov}`, { headers: auth })
  const added = await request.post(registryPath, { headers: auth,
    data: { type_code: 'soft', employee_ids: [kovalev, loginov] } })
  expect(added.status(), `реестр: ${await added.text()}`).toBe(200)
  // единственная живая soft-сессия мира — та, что создаст спек: чужие сессии,
  // где Ковалёв за оценкой, убраны (иначе они же «ждут его оценку»)
  const stale = (await (await request.get(`${registryPath}/impact`, {
    headers: auth, params: { employee_id: kovalev, type_code: 'soft' } })).json()) as
    { types: { soft: { open_assignments: { employee_id: number }[]
                       confirmed_sides: { employee_id: number }[] } } }
  for (const eid of new Set([...stale.types.soft.open_assignments, ...stale.types.soft.confirmed_sides]
    .map((x) => x.employee_id))) {
    if (eid !== dzuba) await resetFreshSessions(request, auth, eid)
  }
  await resetFreshSessions(request, auth, dzuba)
  const launched = await request.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: dzuba, goal: 'regular', reason: 'e2e: повторное подтверждение' } })
  expect(launched.status(), `сессия: ${await launched.text()}`).toBe(201)
  const sessionId = (await launched.json() as { id: number }).id
  expect(sideOf(await sessionOf()).acting_employee_id, 'действующий soft — Ковалёв').toBe(kovalev)
  await markAll(request, SOFT.kovalev, dzuba, sessionId, ['soft'], 'manager')
  expect(await confirmSide(request, SOFT.kovalev, dzuba, sessionId, 'manager', 'soft')).toBe(200)
  const confirmedAt = sideOf(await sessionOf()).confirmed_at!
  // ни один запрос снятия не должен уйти мимо подтверждения
  let deletes = 0
  page.on('request', (r) => {
    if (r.method() === 'DELETE' && r.url().includes('/assessors/')) deletes += 1
  })

  try {
    await login(page, ADMIN)
    const schemas = new SchemasPage(page)
    const openRegistry = async () => {
      await schemas.open()
      await schemas.openCard(softGroup.specialty, 'soft')
      await (await versionRowOf(schemas, softVersion.version)).getByTestId('version-assessors').click()
      await schemas.assessorsDialog.waitFor()
    }

    // 1. снятие: модалка воздействия до нажатия — что уйдёт на повторное
    //    подтверждение, кто останется; записи — переходами в блок сессии
    await openRegistry()
    await schemas.openRemove(KOVALEV)
    const confirm = schemas.removeConfirm()
    await expect(confirm).toContainText('Кого: Ковалёв Тимур')
    await expect(confirm).toContainText('Уйдут на повторное подтверждение: 1 сторона — оценки сохранены')
    await expect(confirm).toContainText('Останутся оценивать: Логинов Пётр')
    const link = confirm.locator('[data-testid="confirm-details"] a').first()
    await expect(link).toHaveText('Дзюба Владимир — soft')
    await expect(link).toHaveAttribute('href', `#/staff/${dzuba}?session=${sessionId}`)
    await shot('01-remove-impact')

    // 2. переход по ссылке модалки — в блок сессии карточки; модалка закрылась,
    //    действие не выполнилось (сторона по-прежнему подтверждена)
    await link.click()
    // карточка открывает ссылку сессии на вкладке «Компетенции» — там блок сессии
    await expect(page).toHaveURL(new RegExp(`/#/staff/${dzuba}/comp\\?session=${sessionId}$`))
    await expect(page.getByTestId('session-card')).toBeVisible()
    await expect(page.locator('[role="dialog"]')).toHaveCount(0)
    expect(sideOf(await sessionOf()).status).toBe('submitted')
    expect(deletes).toBe(0)
    await shot('02-link-to-session')

    // 3. снятие подтверждено — тот же запрос снятия; следствие — строкой в окне
    await openRegistry()
    await schemas.openRemove(KOVALEV)
    const removing = page.waitForResponse((r) => r.request().method() === 'DELETE'
      && r.url().includes('/assessors/'))
    await confirm.getByRole('button', { name: 'Убрать' }).click()
    expect((await removing).status(), 'снятие').toBe(200)
    await expect(schemas.assessorRow(KOVALEV)).toHaveCount(0)
    await expect(schemas.assessorsDialog.getByTestId('registry-notice'))
      .toContainText('Подтверждённые им стороны ушли на повторное подтверждение: 1')
    await shot('03-after-remove')
    let side = sideOf(await sessionOf())
    expect(side.status).toBe('draft')
    expect(side.reconfirmation?.employee_id).toBe(kovalev)
    expect(side.acting_employee_id).toBe(loginov)
    // задание преемнику — с целью сессии и признаком повторного подтверждения
    const mine = (await (await request.get('/api/v1/assignments/mine', {
      headers: await userAuth(request, SOFT.loginov) })).json()) as
      { kind: string; status: string; subject?: { id: number }; session_goal?: string | null
        reconfirmation?: { employee_name: string | null; by_name?: string | null
          reason_text?: string } | null }[]
    const task = mine.find((a) => a.kind === 'competency-manager' && a.subject?.id === dzuba)!
    expect(['pending', 'notified']).toContain(task.status)
    expect(task.session_goal).toBe('regular')
    expect(task.reconfirmation?.employee_name).toBe(KOVALEV)
    // кем и почему — те же факты, что у стороны сессии (change tooltip-lines, К18)
    expect(side.reconfirmation?.by_name).toBeTruthy()
    expect(task.reconfirmation?.by_name).toBe(side.reconfirmation?.by_name)
    expect(task.reconfirmation?.reason_text).toBe(side.reconfirmation?.reason_text)
    expect(task.reconfirmation?.reason_text).toBeTruthy()

    // 4. метки: блок сессии и хаб исполнителя
    await page.goto(`/#/staff/${dzuba}?session=${sessionId}`)
    const label = page.getByTestId('manager-reconfirmation-soft')
    await expect(label).toHaveText('требует повторного подтверждения')
    // причина — в подсказке метки (приказ 22.12, order:15–20: «Логинов Петр исключен
    // из оценки-его оценки сохранены», но он «действующий» — снявший назван прошедшим
    // временем: кто, когда; оценки сохранены); кадр — с подсказкой
    const tip = page.locator('.p-tooltip').filter({ hasText: 'Требует повторного подтверждения' })
    await tooltipShown(label, 'Требует повторного подтверждения',
      `Кто: ${KOVALEV} — подтверждение этой стороны снято`, 'Оценки сохранены')
    // строками «метка: значение», блоки — через пустую строку (К18, заказчик 23.12:
    // «это должно быть по идее с новой строки… желательно даже через одну строку»)
    const lines = (await tip.innerText()).split('\n')
    expect(lines.slice(0, 2)).toEqual(['Требует повторного подтверждения', ''])
    expect(lines.slice(2, 4).join('\n'))
      .toMatch(new RegExp(`^Кто: ${KOVALEV} — подтверждение этой стороны снято\nКогда и кем: .+`))
    expect(lines.slice(-2)).toEqual(['', 'Оценки сохранены — сторону нужно подтвердить заново'])
    await page.screenshot({ animations: 'disabled', path: `${SHOTS}/04-session-label.png` })
    await page.mouse.move(640, 30)
    await page.goto('about:blank')
    await login(page, SOFT.loginov)
    const hub = new AssessmentsHubPage(page)
    await hub.open()
    const row = hub.table.locator('tr').filter({ hasText: 'Дзюба' }).filter({ hasText: 'Оценка · soft' }).first()
    const tag = row.getByTestId('task-reconfirmation')
    await expect(tag).toHaveText('повторное подтверждение')
    await expect(row.getByTestId('session-goal')).toContainText('цель: плановый')
    // подсказка метки — та же, что у стороны сессии: кто, когда, кем и почему — строками
    // (заказчик 23.12: «когда все это слитно, не очень понятно»; К18); кадр — с подсказкой
    await tooltipShown(tag, 'Требует повторного подтверждения',
      `Кто: ${KOVALEV} — подтверждение этой стороны снято`, 'Когда и кем:', 'Причина:',
      'Оценки сохранены — сторону нужно подтвердить заново')
    await page.screenshot({ animations: 'disabled', path: `${SHOTS}/05-hub-label.png` })
    await page.mouse.move(640, 30)

    // 5. назначение исключённого: выбор до запроса — «оставить преемнику» шлёт только
    //    назначение; в строке реестра появляется «Вернуть подтверждения · 1»
    await page.goto('about:blank')
    await login(page, ADMIN)
    await openRegistry()
    await schemas.pickAssessor(KOVALEV)
    await schemas.assessorsDialog.getByTestId('assessors-assign').click()
    const choice = page.getByRole('dialog').filter({ hasText: 'Вернуть прежние подтверждения?' })
    await choice.waitFor()
    await expect(choice).toContainText('Кого: Ковалёв Тимур')
    await expect(choice).toContainText('1 сторона открытых сессий ждут повторного подтверждения')
    await shot('06-choice')
    const assigning = page.waitForResponse((r) => r.request().method() === 'POST'
      && r.url().endsWith(registryPath))
    await choice.getByRole('button', { name: 'Оставить преемнику' }).click()
    await choice.getByRole('button', { name: 'Назначить' }).click()
    expect((await assigning).status(), 'назначение').toBe(200)
    await choice.waitFor({ state: 'hidden' })
    const restore = schemas.restoreAction(KOVALEV)
    // действие строки — значком: число вернённых — в доступном имени
    await expect(restore).toHaveAttribute('aria-label', 'Вернуть подтверждения: 1')
    await shot('07-row-action')

    // 6. «Вернуть подтверждения · 1»: сторона снова подтверждена им с прежней датой
    await restore.click()
    const restoreModal = page.getByRole('dialog').filter({ hasText: 'Вернутся как было' })
    await restoreModal.waitFor()
    await expect(restoreModal).toContainText('Вернутся как было: 1 сторона — снова подтверждены им с прежней датой')
    await shot('08-restore-modal')
    const restoring = page.waitForResponse((r) => r.request().method() === 'POST'
      && r.url().includes('/restore-confirmations'))
    await restoreModal.getByRole('button', { name: 'Вернуть' }).click()
    const restored = await restoring
    expect(restored.status(), `возврат: ${await restored.text()}`).toBe(200)
    expect(restored.url()).toContain(`/assessors/soft/${kovalev}/restore-confirmations`)
    await expect(schemas.assessorsDialog.getByTestId('registry-notice')).toContainText('Возвращено подтверждений: 1')
    await expect(schemas.restoreAction(KOVALEV)).toHaveCount(0)
    await shot('09-restored')
    side = sideOf(await sessionOf())
    expect(side.status).toBe('submitted')
    expect(side.confirmed_employee_id).toBe(kovalev)
    expect(side.confirmed_at).toBe(confirmedAt)
    expect(side.reconfirmation ?? null).toBeNull()

    // 7. «перекинуться некому»: Ковалёв — единственный способный, и его оценку ждёт
    //    сессия (подтверждённая им сторона ушла бы на повторное подтверждение) —
    //    модалка до нажатия, снятия нет, «Назначить замену» открывает выбор
    const removedSpare = await request.delete(`${registryPath}/soft/${loginov}`, { headers: auth })
    expect(removedSpare.status(), `убрать запасного: ${await removedSpare.text()}`).toBe(200)
    await openRegistry()
    await schemas.openRemove(KOVALEV)
    const noOne = page.getByRole('dialog').filter({ hasText: 'Перекинуться некому' })
    await noOne.waitFor()
    await expect(noOne).toContainText('его оценку ждут 1 сессия. Снять можно после назначения замены.')
    await expect(noOne).toContainText('Дзюба Владимир — soft')
    await shot('10-no-one-left')
    await noOne.getByRole('button', { name: 'Назначить замену' }).click()
    await noOne.waitFor({ state: 'hidden' })
    await expect(page.locator('.p-multiselect-overlay').last()).toBeVisible()
    expect(deletes, 'снятия не было').toBe(1)

    // 8. значок нерешённых вопросов: по soft некому оценивать (права роли сняты) —
    //    у «Админа» число, вход ведёт к проблемным матрицам с подсветкой, карточка
    //    открывается реестром требующей внимания версии
    await syncRole(request, { email: SOFT.kovalev.email, role: 'employee' })
    await page.goto('/#/dashboard')
    const attention = ((await (await request.get('/api/v1/notifications/unread-count',
      { headers: auth })).json()) as { registry_attention?: number }).registry_attention
    expect(attention, 'soft-версия без способного — на значке').toBeGreaterThanOrEqual(1)
    // единое меню (change ui-rules-guard): значок — на пункте «Матрицы компетенций»
    // группы «Компетенции». Раскрываем группу по состоянию (aria-expanded):
    // тест был на /admin/schemas — watch активной группы ключи только добавляет, группа
    // могла остаться раскрытой, и слепой клик по заголовку свернул бы её (поймано
    // прогоном 21.12: бейдж успел показаться в окне сворачивания, клик завис)
    const competencyGroup = page.getByRole('button', { name: 'Компетенции', exact: true })
    if ((await competencyGroup.getAttribute('aria-expanded')) !== 'true') {
      await competencyGroup.click()
    }
    const matrixItem = page.getByRole('treeitem', { name: 'Матрицы компетенций', exact: true })
    await expect(matrixItem.locator('.menu-badge')).toHaveText(String(attention))
    await shot('11-badge')
    await matrixItem.click()
    await expect(page).toHaveURL(/#\/admin\/schemas\?attention=1$/)
    const problemRow = schemas.matrixRow(softGroup.specialty, 'soft')
    await expect(problemRow).toHaveClass(/row-attention/)
    await expect(problemRow.getByTestId('matrix-attention')).toBeVisible()
    await shot('12-attention')
    await problemRow.getByRole('button', { name: 'Открыть' }).click()
    await schemas.card.waitFor()
    await expect(schemas.assessorsDialog).toBeVisible()
    await expect(schemas.assessorsDialog.getByTestId('assessors-readonly-note')).toHaveCount(0)
    await expect(await versionRowOf(schemas, softVersion.version)).toHaveClass(/row-attention/)
    // строка «нет права» в реестре — подсвечена фактически: диалог телепортирован в body,
    // подсветку даёт глобальное правило (scoped-стиль карточки его не доставал)
    const rowCell = schemas.assessorRow(KOVALEV).locator('td').first()
    // подсветку даёт токен темы (--t-warn-tint): ожидание — из корня, а не hardcoded-цвет
    const tint = await rowCell.evaluate((el) => {
      const probe = document.createElement('span')
      probe.style.background = 'var(--t-warn-tint)'
      el.appendChild(probe)
      const color = getComputedStyle(probe).backgroundColor
      probe.remove()
      return color
    })
    await expect.poll(() => rowCell.evaluate((el) => getComputedStyle(el).backgroundColor))
      .toBe(tint)
    await shot('13-card-attention')
  } finally {
    // мир обратно: роли сида, запасной в реестре, сессия убрана
    await syncRole(request, SOFT.kovalev)
    await syncRole(request, SOFT.loginov)
    await request.post(registryPath, { headers: auth, data: { type_code: 'soft', employee_ids: [loginov] } })
    await resetFreshSessions(request, auth, dzuba)
  }
})
