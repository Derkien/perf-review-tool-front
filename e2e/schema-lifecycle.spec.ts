import { expect, test } from '@playwright/test'
import { adminAuth, apiAuth, employeeId, hardDeleteSession, login, resetFreshSessions, schemaVersions,
         USERS, type SchemaPair } from './helpers'
import { SchemasPage } from './pages/SchemasPage'

/**
 * Реестр оценщиков и жизненный цикл версии (change 4) — через UI админки.
 * Мир сида: черновик soft v2 на руках, активные версии без реестра (переходный
 * режим — маршрутизация по орг-структуре). Регрессия: после «Готова к активации»
 * кнопка «Активировать» пропадала — ready-версия застревала.
 * Разбор версий — в карточке матрицы (заказчик 16.12): реестр → «Открыть».
 * Самодостаточен: сессию проверки маршрута удаляет за собой, действующей возвращает
 * версию сида (в finally); ассерты мира — в конце спеки.
 */
const PAIR: SchemaPair = { type_code: 'soft', specialty: 'Backend-разработчик' }

test('change 4: черновик → ответственные → готова → активация → архив; маршрут по реестру', async ({ page, request }) => {
  // мир сида до сценария: какая версия действующая и какая черновик — их и возвращаем
  const auth = await adminAuth(request)
  const seed = await schemaVersions(request, auth, PAIR)
  const seedActive = seed.find((v) => v.status === 'active')!
  const seedDraft = seed.find((v) => v.status === 'draft')!
  let sessionId = 0
  try {
    await login(page, USERS.admin)
    const schemas = new SchemasPage(page)
    await schemas.open()
    await schemas.openCard('Backend-разработчик', 'soft')
    // версии пары — в карточке: активная первой, остальные — по возрастанию номера
    const rows = schemas.versionRows()
    const texts = await rows.allTextContents()
    expect(texts[0], 'активная версия — первой в карточке').toContain('активная')
    const numbers = texts.map((t) => Number((t.match(/v(\d+)/) || [])[1])).filter((n) => n > 0)
    expect(numbers.slice(1), 'остальные версии — по возрастанию номера')
      .toEqual([...numbers.slice(1)].sort((a, b) => a - b))

    const row = (status: string) => schemas.versionRow(status)

    await expect(await row('черновик')).toContainText('v2')
    await expect(await row('активная')).toContainText('v1')
    // в реестре — базовая информация матрицы: активная версия и черновик видны без открытия
    await schemas.open()
    await expect(schemas.matrixRow('Backend-разработчик', 'soft').getByTestId('matrix-active'))
      .toContainText(/v\d+ · пунктов \d+/)
    await expect(schemas.matrixRow('Backend-разработчик', 'soft').getByTestId('draft-badge'))
      .toBeVisible()
    await schemas.openCard('Backend-разработчик', 'soft')

    // черновик без «Активировать»: новая версия проходит «Готова к активации» (ЖЦ change 4)
    await expect(await row('черновик')).toHaveCount(1)
    await expect((await row('черновик')).getByRole('button', { name: 'Активировать' })).toHaveCount(0)

    // «Ответственные»: непокрытый тип — незакрытый пункт чек-листа (готовность — одной
    // строкой); реестр — единственный источник исполнителей, «переходного режима» нет
    await (await row('черновик')).getByTestId('version-assessors').click()
    const registry = page.getByTestId('assessors-dialog')
    await expect(registry).toContainText('Чек-лист готовности к активации')
    await expect(registry.getByTestId('readiness-line')).toContainText('не закрыт')
    await expect(registry.getByTestId('readiness-line')).toContainText('Ответственные назначены по типам')
    await expect(registry.getByTestId('mark-ready')).toBeDisabled()

    // назначить оценщика soft — окно остаётся открытым: результат виден сразу
    // (заказчик 11.12), список перечитан на месте; закрывает сценарий
    await registry.getByTestId('assessors-pick').click()
    await page.getByRole('option', { name: 'Логинов Пётр' }).click()
    await page.keyboard.press('Escape')
    await registry.getByTestId('assessors-assign').click()
    await expect(registry.getByRole('row').filter({ hasText: 'Логинов Пётр' }))
      .toContainText('действующий в новых сессиях')
    await page.keyboard.press('Escape')
    await registry.waitFor({ state: 'hidden' })

    // «Готова к активации» → статус «готова»; «Активировать» на месте (окно закрылось)
    await (await row('черновик')).getByTestId('version-assessors').click()
    await registry.getByTestId('mark-ready').click()
    await registry.waitFor({ state: 'hidden' })
    await expect(await row('готова')).toContainText('v2')
    await (await row('готова')).getByRole('button', { name: 'Активировать' }).click()
    // до нажатия видно, сколько незавершённых заданий скоупа перейдёт на новую версию
    await expect(schemas.dialog()).toContainText(/Незавершённых заданий по схеме(: \d+| нет)/)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/schema-lifecycle/03-activate-unfinished.png' })
    await schemas.confirmActivate()
    await expect(await row('активная')).toContainText('v2')
    await expect(await row('устаревшая')).toContainText('v1')

    // прежняя версия — в архив; из архива можно вернуть активной
    await (await row('устаревшая')).getByRole('button', { name: 'В архив' }).click()
    await schemas.dialog().getByRole('button', { name: 'В архив' }).click()
    await expect(await row('архивная')).toContainText('v1')
    await expect((await row('архивная')).getByRole('button', { name: 'Вернуть активной' })).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/schema-lifecycle/02-lifecycle.png', fullPage: true })

    // маршрутизация только по реестру: новая сессия Самородского (не состоит ни в одном
    // реестре) шлёт hard-оценку назначенной Гриценко, soft — назначенному Логинову
    const samorodskiy = await employeeId(request, 'samorodskiy_i_v@itgri.ru')
    await resetFreshSessions(request, auth, samorodskiy) // preflight-спек мог открыть ему сессию
    const launched = await request.post('/api/v1/competencies/assessment-sessions', {
      headers: auth, data: { employee_id: samorodskiy, goal: 'regular', reason: 'e2e: маршрут по реестру' } })
    expect(launched.status()).toBe(201)
    sessionId = (await launched.json() as { id: number }).id
    const tasksOf = async (who: { email: string; role: string }) => {
      await login(page, who)
      return (await (await request.get('/api/v1/assignments/mine', { headers: apiAuth() })).json()) as
        { kind: string; subject?: { id: number }; context?: { assessment_session_id?: number; matrix_kind?: string } }[]
    }
    const softTasks= (await tasksOf({ email: 'loginov_p_a@itgri.ru', role: 'line-manager' })).filter((a) =>
      a.kind === 'competency-manager' && a.context?.assessment_session_id === sessionId
      && a.context?.matrix_kind === 'soft')
    expect(softTasks).toHaveLength(1)
    expect(softTasks[0].subject?.id).toBe(samorodskiy)
    const hardTasks = (await tasksOf({ email: 'gritsenko_o_v@itgri.ru', role: 'functional-manager' })).filter((a) =>
      a.kind === 'competency-manager' && a.context?.assessment_session_id === sessionId
      && a.context?.matrix_kind === 'hard')
    expect(hardTasks).toHaveLength(1)
    // гейт запуска: Гриценко — единственный ответственный за hard, задание оценки на
    // себя не создаётся → сессия ей не запускается с причиной
    const grischenko = await employeeId(request, 'gritsenko_o_v@itgri.ru')
    await resetFreshSessions(request, auth, grischenko)
    const blocked = await request.post('/api/v1/competencies/assessment-sessions', {
      headers: auth, data: { employee_id: grischenko, goal: 'regular', reason: 'e2e: гейт' } })
    expect(blocked.status()).toBe(422)
    // причина — правда о реестре: ответственный есть, но это она сама
    expect((await blocked.json()).detail).toContain(
      'некому оценивать: hard: единственный ответственный — сам сотрудник — назначьте второго')
  } finally {
    // сессия проверки маршрута — за собой
    if (sessionId) await hardDeleteSession(request, auth, sessionId)
    // мир сида — запросами продукта: черновик вернуть нельзя (в архив — только из устаревших),
    // прежняя снова активная, новая — в архив (скрыта у сотрудников). Действуем только там,
    // где мир отличается: падение до активации не даст второй ошибки (409 «уже активна»)
    const statusOf = async (id: number) =>
      (await schemaVersions(request, auth, PAIR)).find((v) => v.id === id)!.status
    if (await statusOf(seedActive.id) !== 'active') {
      const back = await request.post(`/api/v1/competencies/schemas/${seedActive.id}/activate`, { headers: auth })
      expect(back.status(), `вернуть действующей версию сида: ${await back.text()}`).toBeLessThan(300)
    }
    if (await statusOf(seedDraft.id) === 'deprecated') {
      const gone = await request.post(`/api/v1/competencies/schemas/${seedDraft.id}/archive`, { headers: auth })
      expect(gone.status(), `новую версию — в архив: ${await gone.text()}`).toBeLessThan(300)
    }
  }
  // мир сида после спеки: действующая — версия сида, новая — в архиве (скрыта у сотрудников);
  // без возврата действующей поздние спеки получали действующим одного Логинова (22.12)
  const after = await schemaVersions(request, auth, PAIR)
  expect(after.find((v) => v.id === seedActive.id)!.status, 'действующая — версия сида').toBe('active')
  expect(after.find((v) => v.id === seedDraft.id)!.status, 'новая версия — в архиве').toBe('archived')
})
