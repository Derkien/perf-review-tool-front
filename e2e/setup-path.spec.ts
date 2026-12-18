import { test, expect, APIRequestContext, Page } from '@playwright/test'
import { USERS, login, adminAuth, userAuth } from './helpers'
import { AdminPage } from './pages/AdminPage'
import { CoveragePage } from './pages/CoveragePage'

/** единственный ответственный активной версии hard Backend (демо-мир) */
const ASSESSOR = { email: 'gritsenko_o_v@itgri.ru', role: 'functional-manager' }

/** роль учётной записи синхронизируется первым же запросом с dev-токеном */
async function enterAs(r: APIRequestContext, user: { email: string; role: string }) {
  const resp = await r.get('/api/v1/auth/me', { headers: await userAuth(r, user) })
  expect(resp.status(), `вход ${user.email}: ${await resp.text()}`).toBe(200)
}

/**
 * Путь настройки системы (change competency-setup-path): четыре шага над списком
 * схем показывают состояние числом и ведут прямо к месту работы — шаг 2 в
 * покрытие «нет схемы», шаг 3 к строкам версий без ответственного и в реестр
 * ответственных, шаг 4 к запускам; у закрытого шага действия нет. Числа спека
 * сверяются с данными API (мир накапливает изменения прежних спеков). Для шага 3
 * спек сам готовит незакрытое состояние: ответственный активной версии входит без
 * права разметки (роль «сотрудник»); роль возвращается в finally.
 */
test('путь настройки: шаги — числами из данных, действия ведут к месту работы, закрытый шаг — без действия', async ({ page }) => {
  await enterAs(page.request, { email: ASSESSOR.email, role: 'employee' })
  try {
    await run(page)
  } finally {
    await enterAs(page.request, ASSESSOR)
  }
})

async function run(page: Page) {
  const auth = await adminAuth(page.request)
  const get = async <T>(path: string): Promise<T> =>
    (await page.request.get(`/api/v1${path}`, { headers: auth })).json() as Promise<T>
  const types = await get<{ code: string }[]>('/competencies/types/all')
  const coverage = await get<{ status: string }[]>('/competencies/schemas/coverage')
  const { groups } = await get<{ groups: { type_code: string; versions: {
    id: number; version: number; status: string; assessors: { capable: boolean }[] | null }[] }[] }>(
    '/competencies/schemas')
  // шаг 2: роли без схемы; шаг 3: активные версии без способного ответственного
  const missing = coverage.filter((r) => r.status === 'missing').length
  const withoutAssessors = groups.flatMap((g) => g.versions)
    .filter((v) => v.status === 'active' && !v.assessors?.some((a) => a.capable))

  await login(page, USERS.admin)
  const admin = new AdminPage(page)
  await admin.gotoSection('/admin/schemas')

  // панель строится из данных: пока они едут — заглушка, нулей и «можно запускать» нет
  await expect(page.getByTestId('setup-path')).toBeVisible()
  await expect(page.getByTestId('setup-loading')).toHaveCount(0)
  await expect(page.getByTestId('setup-step-types')).toContainText(`типов: ${types.length}`)
  await expect(page.getByTestId('setup-step-schemas')).toContainText(`ролей без схемы: ${missing}`)
  await expect(page.getByTestId('setup-step-assessors')).toContainText(`версий без ответственных: ${withoutAssessors.length}`)
  const openSteps = Number(missing > 0) + Number(withoutAssessors.length > 0)
  await expect(page.getByTestId('setup-ready-state')).toHaveText(
    openSteps ? `не закрыто шагов: ${openSteps}` : 'можно запускать')
  // роутер — hash-режим: у ссылки адрес с «#»
  await expect(page.getByTestId('setup-to-launches')).toHaveAttribute('href', '#/admin/reassessment')
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/setup-path/01-steps.png' })

  // шаг 2: незакрытый — ссылкой в покрытие с фильтром «нет схемы» (видны только
  // роли без схемы); закрытый — без действия
  const coverageLink = page.getByTestId('setup-schemas-coverage')
  if (missing > 0) {
    await coverageLink.click()
    await expect(page).toHaveURL(/\/admin\/schemas-coverage/)
    const panel = new CoveragePage(page)
    await panel.table.waitFor()
    const statuses = panel.table.locator('[data-testid^="coverage-status-"]')
    await expect(statuses).toHaveCount(missing)
    for (const s of await statuses.all()) await expect(s).toContainText('нет схемы')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/setup-path/02-coverage-missing.png' })
  } else {
    await expect(coverageLink).toHaveCount(0)
  }

  // шаг 3: «К строкам» — плашка реестра «без способного ответственного» сужает
  // реестр матриц (строка = пара роль × тип). Спек сам готовит одну такую
  // (ответственный активной версии без права) — ветка обязательна: в нетронутом
  // мире шаг закрыт и действия нет
  expect(withoutAssessors.length, 'спек готовил версию без способного ответственного').toBeGreaterThan(0)
  await admin.gotoSection('/admin/schemas')
  await expect(page.getByTestId('setup-path')).toBeVisible()
  await page.getByTestId('setup-assessors-rows').click()
  await expect(page.getByTestId('fchip-no-capable')).toHaveAttribute('aria-pressed', 'true')
  const rows = page.getByTestId('schemas-table').locator('tr').filter({
    has: page.getByTestId('matrix-responsible'),
  })
  await expect(rows).toHaveCount(withoutAssessors.length)
  await expect(rows.first().getByTestId('matrix-active')).toContainText(/v\d+/)
  await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/setup-path/03-versions-without-assessors.png' })

  // строка → «Открыть» → карточка матрицы → реестр ответственных активной версии
  // (место назначения); ссылка-счётчик открытых сессий ведёт в реестр сессий с
  // фильтрами версии и открытых — и закрывает окно: вкладки админки не
  // перемонтируются, диалог иначе остаётся поверх реестра. Открытых сессий у
  // версии может не быть — тогда ссылки нет
  await rows.first().getByRole('button', { name: 'Открыть' }).click()
  await page.getByTestId('matrix-card').waitFor()
  const cardRows = page.getByTestId('matrix-versions').locator('tr').filter({
    has: page.getByTestId('schema-status'),
  })
  // строка «без способного ответственного» — проблемная: карточка открывает реестр
  // такой версии сама («Открыть» идёт с ?attention=1, change
  // competency-assessor-reconfirmation) — кнопкой строки не нужно
  const dialog = page.getByTestId('assessors-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Ответственные')
  const link = dialog.getByTestId('registry-open-sessions-link')
  await expect(link.or(dialog.getByTestId('registry-open-sessions-none'))).toHaveCount(1)
  if (await link.count()) {
    // какой версии реестр: id версии — из строки ответственного активной версии
    // (testid «schema-assessor-<версия>-<сотрудник>»)
    const assessorCell = cardRows.first().locator('[data-testid^="schema-assessor-"]').first()
    await expect(assessorCell).toBeAttached()
    const versionId = Number((await assessorCell.getAttribute('data-testid'))!.split('-')[2])
    const filtered = await get<{ total: number }>(`/admin/competency-sessions?matrix_id=${versionId}&status=open&page_size=200`)
    const all = await get<{ total: number }>('/admin/competency-sessions?page_size=200')
    expect(filtered.total, 'фильтр версии и открытых сужает реестр').toBeGreaterThan(0)
    expect(filtered.total).toBeLessThan(all.total)
    await link.click()
    // параметры фильтра расходуются из адреса сразу — адрес остаётся честным
    await expect(page).toHaveURL(/\/admin\/assessment-sessions/)
    await expect(dialog).toHaveCount(0)
    const sessions = page.getByTestId('assessment-sessions').locator('.p-datatable-tbody > tr')
    // строк столько, сколько отдаёт фильтр: реестр действительно сужен (адрес
    // слушается и при заранее смонтированной вкладке), а не показан целиком
    await expect(sessions).toHaveCount(filtered.total)
    for (const s of await sessions.all()) await expect(s).toContainText(/в работе|на утверждении/)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/setup-path/04-registry-open-sessions.png' })
  } else {
    // открытых сессий у версии нет (зависит от того, какие спеки бежали раньше на
    // этом стеке) — ссылки нет и окно само не закрывается: шаг 4 за модальным окном
    // недоступен, закрываем сами
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  }

  // шаг 4 → список запусков (ссылка всегда: запуск возможен и при незакрытых
  // шагах — мастер пропустит кого нельзя, с причиной)
  await admin.gotoSection('/admin/schemas')
  await page.getByTestId('setup-to-launches').click()
  await expect(page).toHaveURL(/\/admin\/reassessment$/)
  await expect(page.getByTestId('launches-table')).toBeVisible()
}
