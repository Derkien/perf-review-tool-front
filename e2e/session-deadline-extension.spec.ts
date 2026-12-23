import { expect, test, type APIRequestContext } from '@playwright/test'
import { adminAuth, employeeId, login, resetFreshSessions, USERS } from './helpers'
import { AssessmentSessionsPage } from './pages/AssessmentSessionsPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'
import { ExtendDeadlineDialog } from './pages/ExtendDeadlineDialog'

/**
 * Продление дедлайна (change assessment-session-deadline-extension): администратор
 * задаёт новую дату и причину — одной сессии в карточке и массой по фильтру
 * реестра; каждая смена сохраняется на сессии. Фильтр «Подразделение» охватывает
 * подчинённые группы. Мир — сид scripts/seed_demo.py: департамент IT с группами
 * Android / Backend / Management; Дзюба (dziuba_v_s@itgri.ru).
 */

const SHOTS = 'e2e/screenshots/session-deadline'
const DZIUBA_EMAIL = 'dziuba_v_s@itgri.ru'
const NEW = '2030-06-15'
const REASON = 'e2e: отпуск оценивающего'
const PREVIEW = '/api/v1/admin/competency-sessions/deadline/preview'
const ACTIVE = ['open', 'pending_approval']

type Row = { id: number; status: string; deadline: string; employee: { id: number }
             deadline_changes: number; last_extension: { to: string; reason: string } | null }

let DZIUBA = 0

test.beforeAll(async ({ request }) => {
  DZIUBA = await employeeId(request, DZIUBA_EMAIL)
})

/** строки реестра по параметрам фильтра (без пагинации — мир e2e небольшой) */
async function rows(r: APIRequestContext, auth: { Authorization: string }, params: string): Promise<Row[]> {
  const data = (await (await r.get(`/api/v1/admin/competency-sessions?${params}&page_size=200`,
    { headers: auth })).json()) as { items: Row[] }
  return data.items
}

test('карточка: «Продлить дедлайн» — новая дата и причина, запись о продлении на плашке', async ({ page, request }) => {
  const auth = await adminAuth(request)
  await resetFreshSessions(request, auth, DZIUBA)
  const launched = await request.post('/api/v1/competencies/assessment-sessions', {
    headers: auth, data: { employee_id: DZIUBA, goal: 'regular', reason: 'e2e: продление' },
  })
  expect(launched.status(), `запуск сессии: ${await launched.text()}`).toBe(201)
  const sessionId = ((await launched.json()) as { id: number }).id
  const old = (await rows(request, auth, 'q=Дзюба')).find((x) => x.id === sessionId)!.deadline

  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page, USERS.admin)
  const card = new EmployeeCardPage(page)
  await card.openComp(DZIUBA)
  const dlg = new ExtendDeadlineDialog(page)
  await card.extendDeadlineBtn.click()
  // прежний дедлайн виден до выбора даты — объясняет недоступные даты календаря
  await expect(dlg.range).toHaveText(`Дедлайн: ${old}`)
  // баг приёмки 10.12: дата не позже нынешнего дедлайна — пикер её не принимает:
  // превью не уходит, ошибки нет
  const previews: string[] = []
  page.on('request', (r) => {
    if (r.url().includes(PREVIEW)) previews.push(r.postData() ?? '')
  })
  await dlg.refuseDate(old)
  expect(previews).toEqual([])
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/00-card-calendar-floor.png` })
  await dlg.pickDate(NEW)
  await dlg.reason.fill(REASON)
  // цена видна до нажатия: с какой даты на какую
  await expect(dlg.dialog).toContainText(`${old} → ${NEW}`)
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/01-card-extend-dialog.png` })
  await dlg.confirm.click()
  await expect(page.getByText('Продлено: 1 · пропущено: 0')).toBeVisible()

  // плашка: новая дата и «продлён: 1 раз»
  await expect(card.sessionCard).toContainText(NEW)
  await expect(card.sessionExtended(sessionId)).toContainText('продлён: 1 раз')
  await card.sessionCard.scrollIntoViewIfNeeded()
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/02-card-extended.png` })

  // на сессии сохранены новая дата и запись истории
  const row = (await rows(request, auth, 'q=Дзюба')).find((x) => x.id === sessionId)!
  expect(row.deadline).toBe(NEW)
  expect(row.deadline_changes).toBe(1)
  expect(row.last_extension).toMatchObject({ to: NEW, reason: REASON })
})

test('реестр: департамент охватывает подчинённые группы; массовое продление всем по фильтру', async ({ page, request }) => {
  const auth = await adminAuth(request)
  // мир теста — сам: открытая сессия в каждой из двух групп. Сидовые не годятся:
  // соседи по стеку (bulk-launch, launch-linkage) чистят сессии своих сотрудников
  for (const email of ['backendov_b_b@itgri.ru', DZIUBA_EMAIL]) {
    const employee = await employeeId(request, email)
    await resetFreshSessions(request, auth, employee)
    const launched = await request.post('/api/v1/competencies/assessment-sessions', {
      headers: auth, data: { employee_id: employee, goal: 'regular', reason: 'e2e: продление по департаменту' },
    })
    expect(launched.status(), `сессия ${email}: ${await launched.text()}`).toBe(201)
  }
  const units = (await (await request.get('/api/v1/staff/org-units', { headers: auth })).json()) as
    { id: number; parent_id: number | null; name: string }[]
  const dept = units.find((u) => u.parent_id === null)!
  const groups = units.filter((u) => u.parent_id === dept.id)
  expect(groups.length, 'у департамента есть группы').toBeGreaterThan(0)

  // фильтр по департаменту = сессии сотрудников всех его групп
  const byDept = (await rows(request, auth, `org_unit_id=${dept.id}`)).map((x) => x.id).sort()
  const byGroups = new Set<number>()
  for (const g of groups) for (const x of await rows(request, auth, `org_unit_id=${g.id}`)) byGroups.add(x.id)
  expect(byDept.length).toBeGreaterThan(0)
  expect(new Set(byDept)).toEqual(byGroups)

  const preview = (await (await request.post(PREVIEW, { headers: auth, data: {
    filter: { org_unit_id: dept.id }, deadline: NEW } })).json()) as
    { extendable: { count: number }; skipped_closed: number; skipped_later: number }
  expect(preview.extendable.count, 'есть что продлевать').toBeGreaterThan(0)

  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page, USERS.admin)
  const sessionsPage = new AssessmentSessionsPage(page)
  await sessionsPage.open()
  // счётчик сравнивается со всеми сессиями департамента — состояние «Все» (Т12)
  await sessionsPage.showAllStatuses()
  await sessionsPage.pickOrgUnit(dept.name)
  await expect(sessionsPage.table.getByText(`строк: ${byDept.length}`)).toBeVisible()
  // массовая панель появляется после отметки строки; «все по фильтру» шире выборки
  await sessionsPage.checkRow(byDept[0]!)
  await sessionsPage.bulkExtendFiltered.click()
  const dlg = new ExtendDeadlineDialog(page)
  await dlg.pickDate(NEW)
  await dlg.reason.fill(REASON)
  // превью сервера — сколько продлится, до нажатия
  await expect(dlg.preview).toContainText(`${preview.extendable.count}`)
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/03-registry-mass-dialog.png` })
  await dlg.confirm.click()
  const skipped = preview.skipped_closed + preview.skipped_later
  await expect(page.getByText(`Продлено: ${preview.extendable.count} · пропущено: ${skipped}`)).toBeVisible()

  // все активные сессии фильтра — с новой датой и признаком продления
  for (const s of await rows(request, auth, `org_unit_id=${dept.id}`)) {
    if (ACTIVE.includes(s.status)) {
      expect(s.deadline, `сессия #${s.id}`).toBe(NEW)
      expect(s.deadline_changes, `сессия #${s.id}`).toBeGreaterThan(0)
    }
  }
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/04-registry-after.png` })
})

test('реестр: продлевать нечего — инлайн, без тоста ошибки; «Продлить» закрыт', async ({ page, request }) => {
  // баг приёмки 10.12: штатный ответ превью показывался ошибкой запроса. В UI он
  // достижим через «все по фильтру» — на дату, когда ни одна сессия не продлится
  // (не позже самого раннего дедлайна активных); мир не зависит от сидa
  const auth = await adminAuth(request)
  const all = await rows(request, auth, '')
  const earliest = all.filter((x) => ACTIVE.includes(x.status)).map((x) => x.deadline).sort()[0]!
  const check = await request.post(PREVIEW, { headers: auth, data: { filter: {}, deadline: earliest } })
  expect(check.status(), 'самый ранний дедлайн активных позже сегодня').toBe(200)
  expect(((await check.json()) as { extendable: { count: number } }).extendable.count).toBe(0)

  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page, USERS.admin)
  const sessionsPage = new AssessmentSessionsPage(page)
  await sessionsPage.open()
  // строка выборки может быть закрытой — отмечаем в «Все» (Т12)
  await sessionsPage.showAllStatuses()
  await sessionsPage.checkRow(all[0]!.id)
  // фильтров нет — «все по фильтру» покрывает всю выборку
  await sessionsPage.bulkExtendFiltered.click()
  const dlg = new ExtendDeadlineDialog(page)
  await dlg.pickDate(earliest)
  await expect(dlg.empty).toContainText(
    'Продлевать нечего: все сессии выборки закрыты, отменены или их дедлайн уже позже')
  await expect(dlg.error).toHaveCount(0)
  await expect(page.getByText('Ошибка запроса')).toHaveCount(0)
  await dlg.reason.fill(REASON)
  await expect(dlg.confirm).toBeDisabled()
  await page.screenshot({ animations: 'disabled', path: `${SHOTS}/05-registry-nothing-to-extend.png` })
})
