import { expect, test } from '@playwright/test'
import type { APIRequestContext, Request } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { activeSoftMatrix, adminAuth, employeeId, login, setSoftRegistry, syncRole, userAuth,
         USERS, type Auth } from './helpers'
import { EmployeeCardPage } from './pages/EmployeeCardPage'
import { SchemasPage } from './pages/SchemasPage'

/**
 * Диалог реестра и видимость версии (change competency-wave-followups): фильтры
 * кандидатов сужают список на месте; «Заменить список» применяет разницу одним
 * запросом с точным составом; «Видна сотрудникам» — ознакомление до активации и
 * скрытие устаревшей — сотрудники видят результат в своём селекторе версий.
 * Самодостаточен: реестр, роли и видимость возвращаются в finally.
 * Кадры — e2e/screenshots/registry-followups/.
 */
const KOVALEV = 'Ковалёв Тимур'
const LOGINOV = 'Логинов Пётр'
const VANKOV = 'Ванков Сергей'
const VANKOV_SEED = { email: 'cto_v@itgri.ru', role: 'cto' }
const DZIUBA_SEED = { email: 'dziuba_v_s@itgri.ru', role: 'employee' }
const BACKENDOV = { email: 'backendov_b_b@itgri.ru', role: 'employee' }
const SHOTS = 'e2e/screenshots/registry-followups'
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

type Candidate = { employee_id: number; full_name: string; role: string
                   position: string; team: string; department: string }
type Group = { type_code: string
               versions: { id: number; version: number; status: string; is_visible: boolean }[] }

/** Кандидаты версии по типу — способные вне реестра, с кадровой атрибутикой. */
async function candidates(r: APIRequestContext, auth: Auth, matrixId: number, type = 'soft') {
  const readiness = (await (await r.get(`/api/v1/competencies/schemas/${matrixId}/readiness`,
    { headers: auth })).json()) as { assessors: Record<string, { employee_id: number }[]>
                                     candidates: Record<string, Candidate[]> }
  return { list: readiness.candidates[type] ?? [],
           registry: (readiness.assessors[type] ?? []).map((a) => a.employee_id) }
}

test('реестр: фильтры сужают кандидатов на месте; «Заменить список» — один запрос с точным составом', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const matrixId = await activeSoftMatrix(request, auth)
  const kovalev = await employeeId(request, 'kovalev_t_p@itgri.ru')
  const loginov = await employeeId(request, 'loginov_p_a@itgri.ru')
  const vankov = await employeeId(request, VANKOV_SEED.email)
  // мир: в реестре двое; вне реестра — ещё двое способных по soft с разной атрибутикой
  // (Ванков — CTO команды Management, Дзюба — Android-разработчик команды Android)
  await syncRole(request, { email: VANKOV_SEED.email, role: 'line-manager' })
  await syncRole(request, { email: DZIUBA_SEED.email, role: 'line-manager' })
  await setSoftRegistry(request, auth, matrixId, [kovalev, loginov])
  try {
    const { list } = await candidates(request, auth, matrixId)
    const names = (c: Candidate[]) => c.map((x) => x.full_name).sort()
    const withTeam = (team: string) => list.filter((c) => c.team === team)
    const withPosition = (position: string) => list.filter((c) => c.position === position)
    const vankovRow = list.find((c) => c.full_name === VANKOV)!
    const dzubaRow = list.find((c) => c.full_name === 'Дзюба Владимир')!
    expect(list.length, 'кандидаты вне реестра').toBeGreaterThanOrEqual(2)
    expect(vankovRow.team, 'фильтр по команде различает кандидатов').not.toBe(dzubaRow.team)

    await login(page, USERS.admin)
    const schemas = new SchemasPage(page)
    await schemas.openCardById(matrixId)
    await schemas.openAssessorsRegistry(await schemas.versionRow('активная'))
    let reads = 0
    const onRead = (r: Request) => { if (r.url().includes('/readiness')) reads++ }
    page.on('request', onRead)

    // без фильтра — все способные вне реестра
    expect((await schemas.pickOptions('assessors-pick')).sort()).toEqual(names(list))
    // фильтры — на месте: команда сужает до своей, должность — до одного
    await schemas.filterCandidates('team', dzubaRow.team)
    expect((await schemas.pickOptions('assessors-pick')).sort()).toEqual(names(withTeam(dzubaRow.team)))
    await schemas.filterCandidates('position', vankovRow.position)
    expect((await schemas.pickOptions('assessors-pick')).sort()).toEqual(
      names(withTeam(dzubaRow.team).filter((c) => c.position === vankovRow.position)))
    // пересечение пусто — названа настоящая причина, «Назначить» недоступна
    await expect(schemas.assessorsDialog.getByTestId('assessors-filter-empty'))
      .toContainText('Под фильтр никто не подходит')
    await expect(schemas.assessorsDialog.getByTestId('assessors-assign')).toBeDisabled()
    await page.screenshot({ animations: 'disabled', path: `${SHOTS}/01-filters-empty.png` })
    await schemas.resetCandidateFilter()
    expect((await schemas.pickOptions('assessors-pick')).sort()).toEqual(names(list))
    await schemas.filterCandidates('position', vankovRow.position)
    expect((await schemas.pickOptions('assessors-pick')).sort()).toEqual(names(withPosition(vankovRow.position)))
    await schemas.resetCandidateFilter()
    page.off('request', onRead)
    expect(reads, 'фильтры сужают на месте — реестр не перечитывается').toBe(0)

    // замена списка: поле предзаполнено текущим составом + кандидаты
    await schemas.toggleReplaceMode()
    const current = (await candidates(request, auth, matrixId)).registry
    // состав важен, порядок — нет: сосед по стеку (смена роли) мог перевести
    // действующего, а восстановление состава порядок не возвращает
    expect([...current].sort((a, b) => a - b)).toEqual([kovalev, loginov].sort((a, b) => a - b))
    expect((await schemas.pickOptions('assessors-replace-pick')).sort())
      .toEqual(names(list).concat([KOVALEV, LOGINOV]).sort())
    await expect(schemas.replaceSave(), 'состав не меняется').toBeDisabled()
    await schemas.togglePick('assessors-replace-pick', KOVALEV)  // снять
    await schemas.togglePick('assessors-replace-pick', VANKOV)   // добавить
    await schemas.assessorsDialog.getByTestId('assessors-replace-save').click()
    const confirm = schemas.replaceConfirm()
    await expect(confirm).toContainText('Добавляются: Ванков Сергей')
    await expect(confirm).toContainText('Убираются: Ковалёв Тимур')
    await page.screenshot({ animations: 'disabled', path: `${SHOTS}/02-replace-confirm.png` })
    const sent = await schemas.confirmReplaceList()
    // один запрос — точный состав в порядке поля
    expect(sent.url).toContain(`/schemas/${matrixId}/assessors/soft`)
    expect(sent.body).toEqual({ employee_ids: [loginov, vankov] })
    await expect(page.getByText(/Список заменён: добавлено 1, убрано 1/)).toBeVisible()
    await expect(schemas.assessorRow(LOGINOV)).toContainText('действующий')
    await expect(schemas.assessorsDialog.getByRole('row').filter({ hasText: KOVALEV })).toHaveCount(0)
    await expect(schemas.replaceSave()).toBeDisabled()
    await page.screenshot({ animations: 'disabled', path: `${SHOTS}/03-replaced.png` })
    expect((await candidates(request, auth, matrixId)).registry).toEqual([loginov, vankov])
  } finally {
    await setSoftRegistry(request, auth, matrixId, [kovalev, loginov])
    await syncRole(request, VANKOV_SEED)
    await syncRole(request, DZIUBA_SEED)
  }
})

/** Новая версия hard-пары «backend» до статуса «готова»: импорт файла с заменой
 *  существующего черновика пары → реестр → «Готова к активации». */
async function readyHardVersion(r: APIRequestContext, auth: Auth,
                                assessor: number): Promise<{ id: number; version: number }> {
  const preview = await r.post('/api/v1/imports/competency-schema/preview', {
    headers: auth, multipart: { file: { name: 'schema-backend-hard-e2e.xlsx', mimeType: XLSX,
                                        buffer: readFileSync('e2e/fixtures/schema-backend-hard-e2e.xlsx') } } })
  expect(preview.status(), await preview.text()).toBe(200)
  const batch = (await preview.json() as { batch_id: number }).batch_id
  // дифф-импорт (версии и неизменившимся парам) — настройка пакета, у apply параметров нет
  const saved = await r.patch(`/api/v1/imports/${batch}/settings`, { headers: auth,
    data: { values: { force: true }, confirmed: true } })
  expect(saved.status(), await saved.text()).toBe(200)
  const applied = await r.post(`/api/v1/imports/${batch}/apply`, { headers: auth })
  expect(applied.status(), await applied.text()).toBe(200)
  const groups = ((await (await r.get('/api/v1/competencies/schemas', { headers: auth })).json()) as
    { groups: Group[] }).groups
  const draft = groups.find((g) => g.type_code === 'hard' && g.specialty === 'backend')!
    .versions.find((v) => v.status === 'draft')!
  const assigned = await r.post(`/api/v1/competencies/schemas/${draft.id}/assessors`,
    { headers: auth, data: { type_code: 'hard', employee_ids: [assessor] } })
  expect(assigned.status(), await assigned.text()).toBe(200)
  const readied = await r.post(`/api/v1/competencies/schemas/${draft.id}/ready`, { headers: auth })
  expect(readied.status(), await readied.text()).toBe(200)
  return { id: draft.id, version: draft.version }
}

test('видимость версии: «готова» показать — сотруднику в селекторе; устаревшую скрыть — пропадает; черновик — без переключателя', async ({ page, request }) => {
  const auth = await adminAuth(request)
  const backendov = await employeeId(request, BACKENDOV.email)
  const grischenko = await employeeId(request, 'gritsenko_o_v@itgri.ru')
  const groups = async () => ((await (await request.get('/api/v1/competencies/schemas',
    { headers: auth })).json()) as { groups: Group[] }).groups
  const ready = await readyHardVersion(request, auth, grischenko)
  const hard = (await groups()).find((g) => g.type_code === 'hard')!
  const stale = hard.versions.find((v) => v.status === 'deprecated')!
  const activeHard = hard.versions.find((v) => v.status === 'active')!
  const softDraft = (await groups()).find((g) => g.type_code === 'soft')!
    .versions.find((v) => v.status === 'draft')
  expect(stale, 'устаревшая hard в мире сида').toBeTruthy()

  const empAuth = await userAuth(request, BACKENDOV)
  const versionsOf = async (type: string) =>
    ((await (await request.get(`/api/v1/competencies/employees/${backendov}/radar`,
      { headers: empAuth, params: { type_code: type } })).json()) as
      { versions: { matrix_id: number; version: number }[] }).versions.map((v) => v.matrix_id)
  expect(await versionsOf('hard'), 'новая «готова» скрыта по умолчанию').not.toContain(ready.id)
  expect(await versionsOf('hard'), 'устаревшая видна, пока была активной').toContain(stale.id)
  try {
    await login(page, USERS.admin)
    const schemas = new SchemasPage(page)
    // показать «готова»: модалка называет версию и эффект → запрос
    await schemas.openCardById(ready.id)
    await expect(schemas.visibilityToggle(activeHard.id)).toHaveText('всегда')
    const shown = await schemas.confirmVisibility(ready.id, 'Показать сотрудникам')
    expect(shown).toEqual({ is_visible: true })
    await expect(schemas.visibilityToggle(ready.id).locator('input')).toBeChecked()
    await expect(page.getByText(`Версия v${ready.version} видна сотрудникам`)).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: `${SHOTS}/04-shown.png`, fullPage: true })
    // сотруднику — в селекторе версий своего типа
    const card = new EmployeeCardPage(page)
    await card.openCompAs(BACKENDOV, backendov)
    await card.selectType('Харды')
    await card.versionSelect.click()
    await expect(page.getByRole('option', { name: new RegExp(`^v${ready.version} — готова`) })).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: `${SHOTS}/05-employee-selector.png` })

    // скрыть устаревшую: из селектора сотрудника пропадает, прямая ссылка — 404
    await login(page, USERS.admin)
    await page.goto('about:blank')
    await schemas.openCardById(stale.id)
    const hidden = await schemas.confirmVisibility(stale.id, 'Скрыть у сотрудников')
    expect(hidden).toEqual({ is_visible: false })
    await expect(page.getByText(`Версия v${stale.version} скрыта у сотрудников`)).toBeVisible()
    expect(await versionsOf('hard')).not.toContain(stale.id)
    expect((await request.get(`/api/v1/competencies/employees/${backendov}/radar`,
      { headers: empAuth, params: { matrix_id: stale.id } })).status(), 'скрытая по прямой ссылке').toBe(404)
    await page.screenshot({ animations: 'disabled', path: `${SHOTS}/06-hidden.png`, fullPage: true })
    // черновик сотрудникам не показывается (селектор его не отдаёт): переключателя нет
    if (softDraft) {
      await schemas.openCardById(softDraft.id)
      await expect(schemas.visibilityToggle(softDraft.id)).toHaveText('нет — черновик')
    }
  } finally {
    for (const [matrixId, isVisible] of [[ready.id, false], [stale.id, true]] as [number, boolean][]) {
      const resp = await request.post(`/api/v1/competencies/schemas/${matrixId}/visibility`,
        { headers: auth, data: { is_visible: isVisible } })
      expect(resp.status(), `вернуть видимость ${matrixId}`).toBeLessThan(300)
    }
  }
})
