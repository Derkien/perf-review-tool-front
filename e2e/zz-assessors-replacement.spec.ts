import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { APIRequestContext, Locator } from '@playwright/test'
import { adminAuth, employeeId, login, resetFreshSessions, sessions, userAuth } from './helpers'
import { AssessmentSessionsPage } from './pages/AssessmentSessionsPage'
import { AssessmentsHubPage } from './pages/AssessmentsHubPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'
import { ImportsPage } from './pages/ImportsPage'
import { SchemasPage } from './pages/SchemasPage'

/**
 * Кадровый гейт и замена ответственного (change 4/assessment-session-responsibles),
 * путь администратора на эфемерном e2e-стеке: экран «Импорт» — штатный импорт
 * кадровой матрицы с деактивацией отсутствующих деактивировал единственного
 * ответственного по soft → администраторам «требует замены», открытая сессия
 * «под угрозой срыва» → в реестре версии он «требует замены» → назначить другого
 * запасным и убрать помеченного → сторона сессии переведена, новому ушло задание
 * с целью сессии. Архивная версия — реестр только на чтение.
 *
 * Самодостаточен — проходит один на свежем стеке и в любой компании: роль замены и
 * сессии стека готовит сам, а не прежние спеки. Идёт последней (zz-): импорт
 * деактивирует всех, кого нет в файле, подготовка мира удаляет сессии сотрудников;
 * кадры возвращаются повторным импортом полной матрицы, роль замены — из сида (finally).
 */
const KOVALEV = 'kovalev_t_p@itgri.ru'
// замена — не утверждающий сессии (Самородский): утверждающий по возможности не участвует
// в оценке. Входит линейным руководителем: софты оценивает только роль line — назначенный
// без права заданий не получает (единое правило исполнителя)
const VANKOV = { email: 'cto_v@itgri.ru', role: 'line-manager' }
// роль Ванкова в демо-мире — возвращается в finally
const VANKOV_SEED = { email: 'cto_v@itgri.ru', role: 'cto' }
const ADMIN = { email: 'admin@itgri.ru', role: 'admin' }
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Штатный импорт кадровой матрицы без деактивации: предпросмотр → применение. */
async function importStaff(r: APIRequestContext, auth: { Authorization: string }, file: string) {
  const preview = await r.post('/api/v1/imports/staff/preview', { headers: auth,
    multipart: { file: { name: file, mimeType: XLSX,
                         buffer: readFileSync(`e2e/fixtures/${file}`) } } })
  expect(preview.status(), `staff preview: ${await preview.text()}`).toBe(200)
  const { batch_id } = (await preview.json()) as { batch_id: number }
  const applied = await r.post(`/api/v1/imports/${batch_id}/apply`, { headers: auth })
  expect(applied.status(), `staff apply: ${await applied.text()}`).toBe(200)
}

type Group = { type_code: string; specialty: string
               versions: { id: number; version: number; status: string }[] }

/** Строка группы в таблице схем: тип (тег) + роль — однозначно
 *  («backend» — подстрока «Backend-разработчик», одного текста роли мало). */
function groupRowOf(schemas: SchemasPage, g: Group) {
  return schemas.page.getByRole('row')
    .filter({ has: schemas.page.locator('td .p-tag', { hasText: new RegExp(`^\\s*${g.type_code}\\s*$`) }) })
    .filter({ hasText: g.specialty }).first()
}

/** Строка версии в группе роли — по номеру (первая ячейка строки — «vN»). */
async function versionRowOf(schemas: SchemasPage, groupRow: Locator, version: number) {
  const rows = await schemas.versionsOfRow(groupRow)
  return rows.filter({ has: schemas.page.locator('td:first-child', { hasText: new RegExp(`^v${version}$`) }) })
}

test('деактивация ответственного: сессия под угрозой → замена в реестре → задание уходит новому', async ({ page, request }) => {
  test.setTimeout(120_000) // полный путь: импорт кадров, карточка, реестр, хаб, архив
  const auth = await adminAuth(request)
  const dzuba = await employeeId(request, 'dziuba_v_s@itgri.ru')
  const kovalev = await employeeId(request, KOVALEV)
  const vankov = await employeeId(request, VANKOV.email)

  // мир спека: сессии стека убраны, затем свежая открытая сессия Дзюбы; ответственный по
  // soft её версии — Ковалёв. Чужие открытые сессии на активной soft (их создают соседи
  // по стеку) держат Ковалёва последним ответственным — после замены убрать его было бы
  // нельзя (409, верно по правилу); спек идёт последним, чужие сессии после него не нужны
  const everyone = (await (await request.get('/api/v1/staff/employees?active=true', { headers: auth })).json()) as { id: number }[]
  for (const e of everyone) await resetFreshSessions(request, auth, e.id)
  // роль замены — до открытия диалога: список способных загружается при открытии,
  // а dev-токен синхронизирует роль учётки первым же запросом
  await request.get('/api/v1/auth/me', { headers: await userAuth(request, VANKOV) })
  const launched = await request.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: dzuba, goal: 'regular', reason: 'e2e: замена ответственного' } })
  expect(launched.status(), `сессия: ${await launched.text()}`).toBe(201)
  const sessionId = (await launched.json() as { id: number }).id
  let sess = (await sessions(request, auth, dzuba)).find((s) => s.id === sessionId)!
  const groups = ((await (await request.get('/api/v1/competencies/schemas', { headers: auth }))
    .json()) as { groups: Group[] }).groups
  const softMatrixId = sess.matrix_ids!.find((id) => groups
    .some((g) => g.type_code === 'soft' && g.versions.some((v) => v.id === id)))!
  const softGroup = groups.find((g) => g.versions.some((v) => v.id === softMatrixId))!
  const softVersion = softGroup.versions.find((v) => v.id === softMatrixId)!
  const registryPath = `/api/v1/competencies/schemas/${softMatrixId}/assessors`
  const added = await request.post(registryPath, {
    headers: auth, data: { type_code: 'soft', employee_ids: [kovalev] } })
  expect(added.status(), `реестр: ${await added.text()}`).toBe(200)
  const registryIds = ((await added.json()) as { assessors: Record<string, { employee_id: number }[]> })
    .assessors.soft.map((a) => a.employee_id)
  expect(registryIds).toContain(kovalev)
  expect(registryIds, 'замена ещё не в реестре — иначе назначение ничего не меняет').not.toContain(vankov)
  // мир спека: Ковалёв — ЕДИНСТВЕННЫЙ ответственный soft: при способном запасном
  // кадровый гейт сразу перевёл бы сторону на него (задание и уведомление
  // запасному), а сценарий проверяет путь «под угрозой срыва → замена в реестре»
  const loginov = await employeeId(request, 'loginov_p_a@itgri.ru')
  const removedLoginov = await request.delete(`${registryPath}/soft/${loginov}`, { headers: auth })
  expect(removedLoginov.status(), `убрать Логинова: ${await removedLoginov.text()}`).toBeLessThan(300)
  sess = (await sessions(request, auth, dzuba)).find((s) => s.id === sessionId)!
  const softSideOf = (s: typeof sess) =>
    s.sides.find((x) => x.role === 'manager' && x.type_code === 'soft')!
  // список стороны — снапшот реестра: Ковалёв единственный и он действующий
  const idsOf = (side: ReturnType<typeof softSideOf>) =>
    (side.responsibles ?? []).map((r) => r.employee_id)
  expect(idsOf(softSideOf(sess))).toEqual([kovalev])
  expect(softSideOf(sess).acting_employee_id).toBe(kovalev)
  expect(sess.needs_replacement_types).toEqual([])

  try {
    // 1. штатный импорт без Ковалёва — путь администратора: экран «Импорт», флаг
    //    деактивации; предпросмотр называет, кого заденет, применение — модалкой
    await login(page, ADMIN)
    const imports = new ImportsPage(page)
    await imports.open()
    await imports.previewStaff('staff-org-seed-without-kovalev.xlsx')
    await expect(imports.toDeactivate).toContainText('Нет в файле')
    await expect(imports.toDeactivate).toContainText('Ковалёв Тимур')
    await imports.enableDeactivation()
    await expect(imports.toDeactivate).toContainText('Будут деактивированы: Ковалёв Тимур')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/assessors/00-import-absent.png' })
    await imports.openApply()
    const deactivateDialog = page.getByRole('dialog')
    await expect(deactivateDialog).toContainText('Кого: Ковалёв Тимур')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/assessors/00b-import-confirm.png' })
    const applying = page.waitForResponse((r) => r.request().method() === 'POST'
      && r.url().includes('/api/v1/imports/') && r.url().includes('/apply'))
    await deactivateDialog.getByRole('button', { name: 'Деактивировать' }).click()
    const appliedResp = await applying
    expect(appliedResp.status(), `staff apply: ${await appliedResp.text()}`).toBe(200)
    expect(appliedResp.url()).toContain('deactivate_missing=true')
    const applied = (await appliedResp.json()) as { summary: string; conflicts: unknown[] }
    expect(applied.summary).toContain('деактивировано 1')
    expect(applied.conflicts, JSON.stringify(applied.conflicts)).toHaveLength(0)
    await expect(deactivateDialog).toBeHidden()
    sess = (await sessions(request, auth, dzuba)).find((s) => s.id === sessionId)!
    expect(sess.status).toBe('open')
    expect(sess.needs_replacement_types).toEqual(['soft'])
    // администраторам ушло «требует замены» с именем
    const notes = (await (await request.get('/api/v1/notifications/mine?limit=100', { headers: auth }))
      .json()) as { items: { event: string; body: string; url: string }[] }
    const alarm = notes.items.find((n) => n.event === 'competency_assessor_needs_replacement')!
    expect(alarm.body).toContain('Ковалёв Тимур')
    expect(alarm.url).toBe('/admin')

    // 2. карточка сотрудника: плашка открытой сессии с предупреждением
    const card = new EmployeeCardPage(page)
    await card.openComp(dzuba)
    const atRisk = card.sessionCard.getByTestId('session-at-risk')
    await expect(atRisk).toContainText('под угрозой срыва')
    await expect(atRisk).toContainText('Софты')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/assessors/01-at-risk.png', fullPage: true })

    // 2a. реестр сессий админки: та же пометка в строке — выход из угрозы
    //     действием строки «Ответственные» или заменой в реестре версии
    const sessionsPage = new AssessmentSessionsPage(page)
    await sessionsPage.open()
    await sessionsPage.searchQ('Дзюба')
    await expect(sessionsPage.table.getByTestId(`session-at-risk-${sessionId}`))
      .toHaveText('под угрозой срыва')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/assessors/01b-registry-at-risk.png' })

    // 3. реестр версии сессии: Ковалёв «требует замены»; сначала назначаем замену —
    //    последнего способного ответственного не убрать, пока сессии ждут оценку
    const schemas = new SchemasPage(page)
    await schemas.open()
    const groupRow = groupRowOf(schemas, softGroup)
    await (await versionRowOf(schemas, groupRow, softVersion.version)).getByTestId('version-assessors').click()
    const registry = page.getByTestId('assessors-dialog')
    await registry.waitFor()
    const kovalevRow = registry.getByRole('row').filter({ hasText: 'Ковалёв' })
    await expect(kovalevRow).toContainText('требует замены')
    await expect(registry.getByTestId('readiness-checks')).toContainText('Уволенных оценщиков нет')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/assessors/02-registry-needs-replacement.png' })
    //    запрос с типом soft и id нового; диалог остаётся открытым
    await registry.getByTestId('assessors-pick').click()
    const assigning = page.waitForResponse((r) => r.request().method() === 'POST'
      && r.url().endsWith(registryPath))
    await page.getByRole('option', { name: 'Ванков Сергей' }).click()
    await page.keyboard.press('Escape')
    await registry.getByTestId('assessors-assign').click()
    const assignResp = await assigning
    expect(assignResp.status(), await assignResp.text()).toBe(200)
    expect(assignResp.request().postDataJSON()).toMatchObject({ type_code: 'soft', employee_ids: [vankov] })
    // окно остаётся открытым; следствие правки — строкой в самом окне (тосты поверх
    // окна складывались стопкой и перекрывали его шапку): называет смену действующего
    // (заказчик 11.12: правка реестра не должна выглядеть так, будто ничего не произошло)
    const notice = registry.getByTestId('registry-notice')
    await expect(notice).toBeVisible()
    await expect(notice).toContainText('Действующий сменился')
    await expect(notice).toContainText(`сессия #${sessionId}`)
    // имена — с бэка: деактивированный прежде действующий в кадровом списке
    // (только активные) не находится, строка показывала «#4 → …»
    await expect(notice).not.toContainText(/#\d+ →/)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/assessors/02b-registry-acting-changed.png' })
    await page.keyboard.press('Escape')
    await registry.waitFor({ state: 'hidden' })
    // новый входит в список стороны: пересчёт «способные впереди» события реестра
    // немедленно делает способного Ванкова действующим — угроза снята, задание и
    // уведомление уходят ему от события, отметки стороны не меняются
    const withSpare = (await sessions(request, auth, dzuba)).find((s) => s.id === sessionId)!
    const side = softSideOf(withSpare)
    expect(idsOf(side)).toEqual([vankov, kovalev])
    expect(side.acting_employee_id).toBe(vankov)
    expect(withSpare.needs_replacement_types).toEqual([])

    // 4. убрать помеченного — он покидает и реестр, и список стороны; работу
    //    ведёт назначенный действующим Ванков (таблица на месте, диалог закрылся
    //    после назначения — reopen без ре-навигации)
    await (await versionRowOf(schemas, groupRow, softVersion.version)).getByTestId('version-assessors').click()
    await registry.waitFor()
    await kovalevRow.getByRole('button', { name: 'Убрать' }).click()
    const confirm = page.getByRole('dialog').filter({ hasText: 'Убрать из оценщиков' })
    await expect(confirm).toContainText('Ковалёв Тимур')
    const removed = page.waitForResponse((r) => r.request().method() === 'DELETE'
      && r.url().includes(`${registryPath}/`))
    await confirm.getByRole('button', { name: 'Убрать' }).click()
    expect((await removed).status(), 'удаление из реестра').toBe(200)
    await expect(kovalevRow).toHaveCount(0)

    // 5. состав стороны — только новый действующий; задание с целью сессии у него
    sess = (await sessions(request, auth, dzuba)).find((s) => s.id === sessionId)!
    expect(sess.needs_replacement_types).toEqual([])
    const afterRemove = softSideOf(sess)
    expect(idsOf(afterRemove)).toEqual([vankov])
    expect(afterRemove.acting_employee_id).toBe(vankov)
    const mine = (await (await request.get('/api/v1/assignments/mine', {
      headers: await userAuth(request, VANKOV) })).json()) as
      { kind: string; status: string; subject?: { id: number }; session_goal?: string | null }[]
    const task = mine.find((a) => a.kind === 'competency-manager' && a.subject?.id === dzuba)!
    expect(['pending', 'notified']).toContain(task.status)
    expect(task.session_goal).toBe('regular')

    // 6. новый исполнитель видит задание в хабе — с целью и сроком сессии в строке
    await page.goto('about:blank')
    await login(page, VANKOV)
    const hub = new AssessmentsHubPage(page)
    await hub.open()
    const row = hub.table.locator('tr').filter({ hasText: 'Дзюба' }).filter({ hasText: 'Оценка · soft' }).first()
    await expect(row).toBeVisible()
    await expect(row.getByTestId('session-goal')).toContainText('цель: плановый · до')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/assessors/03-hub-new-executor.png', fullPage: true })

    // 7. архивная версия: реестр на чтение — ни назначения, ни удаления.
    //    Самодостаточно: архивная в мире есть только после прежних спеков полного
    //    прогона — в изолированном создаём её сами (устаревшая → архив через API)
    const allVersions = groups.flatMap((g) => g.versions.map((v) => ({ g, v })))
    const archived = allVersions.find((x) => x.v.status === 'archived')
      ?? allVersions.find((x) => x.v.status === 'deprecated')!
    if (archived.v.status !== 'archived') {
      const resp = await request.post(`/api/v1/competencies/schemas/${archived.v.id}/archive`,
        { headers: auth })
      expect(resp.status(), `архив: ${await resp.text()}`).toBeLessThan(300)
    }
    await page.goto('about:blank')
    await login(page, ADMIN)
    await schemas.open()
    const archivedRow = groupRowOf(schemas, archived.g)
    await (await versionRowOf(schemas, archivedRow, archived.v.version)).getByTestId('version-assessors').click()
    await registry.waitFor()
    await expect(registry.getByTestId('assessors-readonly-note')).toBeVisible()
    await expect(registry.getByTestId('assessors-assign')).toHaveCount(0)
    await expect(registry.getByRole('button', { name: 'Убрать' })).toHaveCount(0)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/assessors/04-archived-readonly.png' })

    // 8. в реестре сессий пометка «под угрозой срыва» снята заменой
    await sessionsPage.open()
    await sessionsPage.searchQ('Дзюба')
    await expect(sessionsPage.table.getByTestId(`session-at-risk-${sessionId}`)).toHaveCount(0)
  } finally {
    // мир обратно: полная матрица снова активирует Ковалёва, Ванков — снова CTO
    await importStaff(request, auth, 'staff-org-seed.xlsx')
    await request.get('/api/v1/auth/me', { headers: await userAuth(request, VANKOV_SEED) })
  }
})
