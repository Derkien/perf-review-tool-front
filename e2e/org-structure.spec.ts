import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { adminAuth, login, setStatuses, USERS } from './helpers'
import { AdminPage } from './pages/AdminPage'
import { AssessmentSessionsPage } from './pages/AssessmentSessionsPage'
import { LaunchWizardPage } from './pages/LaunchWizardPage'
import { orgUnitLabels, orgUnitPanel, pickOrgUnit } from './pages/OrgUnitPicker'
import { StaffListPage } from './pages/StaffListPage'

/**
 * Оргструктура любой глубины (change org-structure-configurable). Мир сида — три уровня:
 * направление «Разработка» → отдел «IT» → команды (Android, Backend, Management).
 * Уровни — справочник-цепочка в разделе «Схема оргструктуры» (правка на схеме),
 * подразделения — отдельный раздел «Подразделения»; выбор
 * подразделения везде — одно дерево, узел означает узел вместе со всеми вложенными
 * (поддерево считает сервер; где строка несёт только название — список по названиям
 * поддерева). Эталон списков — тот же API с id подразделения.
 */
const SHOT_DIR = 'e2e/screenshots/org-structure'
const LEVELS = ['Направление', 'Отдел', 'Команда']

type Unit = { id: number; parent_id: number | null; name: string; path: string; level: number
  employees: number; employees_total: number }

async function units(r: APIRequestContext, auth: Auth): Promise<Unit[]> {
  const res = await r.get('/api/v1/staff/org-units', { headers: auth })
  expect(res.status(), 'справочник подразделений').toBe(200)
  return (await res.json()) as Unit[]
}
type Auth = { Authorization: string }
/** JSON ответа GET — эталон для списка в интерфейсе */
async function getJson(r: APIRequestContext, auth: Auth, url: string,
                       params?: Record<string, number | string>): Promise<unknown> {
  return (await r.get(url, { headers: auth, params })).json()
}
/** порядок дерева: родитель раньше детей (путь — префикс), соседи — в русской локали */
const byPath = (all: Unit[]) => [...all].sort((a, b) => a.path.localeCompare(b.path, 'ru'))
const label = (u: Unit) => `${u.name} (${u.employees_total})`
const shot = (page: Page, name: string) =>
  page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/${name}.png`, fullPage: true })
/** «строк: N» — точное число: иначе «строк: 3» находило бы и «строк: 30» */
const countIs = (table: Locator, n: number) =>
  expect(table.getByText(new RegExp(`^строк: ${n}$`))).toBeVisible()
/** номер колонки по заголовку — только когда строки уже пришли: колонка выбора (AppTable) выводится
 *  лишь при выбираемых строках и сдвигает ячейки, по шапке пустой таблицы индекс врёт на единицу */
async function columnIndex(table: Locator, header: string): Promise<number> {
  const names = await table.locator('thead th').allInnerTexts()
  const idx = names.findIndex((t) => t.trim() === header)
  expect(idx, `колонка «${header}»`).toBeGreaterThanOrEqual(0)
  return idx
}
/** каждая строка таблицы в колонке — этот текст (строка — целиком, регулярка — часть) */
async function columnIs(rows: Locator, col: number, text: string | RegExp) {
  for (const row of await rows.all()) {
    await expect(row.getByRole('cell').nth(col)).toHaveText(text, { useInnerText: true })
  }
}
/** запрос списка с фильтром по подразделению — уходит выбором узла */
const listByUnit = (page: Page, urlPart: string, unitId: number) => page.waitForRequest((r) =>
  r.url().includes(urlPart) && r.url().includes(`org_unit_id=${unitId}`))

test.describe('Оргструктура любой глубины (change org-structure-configurable)', () => {
  test.beforeAll(() => { mkdirSync(SHOT_DIR, { recursive: true }) })

  test('раздел «Подразделения»: дерево с уровнем из схемы и числом сотрудников; поиск — по названию и пути; одна таблица', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const all = byPath(await units(request, auth))
    const dev = all.find((u) => u.level === 1)!
    const it = all.find((u) => u.name === 'IT')!
    await login(page, USERS.admin)
    const admin = new AdminPage(page)
    await admin.gotoSection('/admin/org-structure')
    const panel = admin.panel('Подразделения')
    // один раздел — одна таблица (заказчик 20.12): схемы уровней здесь нет — она в
    // разделе «Схема оргструктуры»
    await expect(panel.getByTestId('org-levels')).toHaveCount(0)
    await expect(panel.locator('.p-datatable')).toHaveCount(1)
    // дерево целиком — по пути; у узла — названный уровень, свои сотрудники и с вложенными
    const tree = panel.getByTestId('org-units')
    const rowOf = (u: Unit) => tree.locator('tbody tr')
      .filter({ has: page.getByTestId(`org-unit-${u.id}`) })
    await expect(tree.locator('tbody tr')).toHaveCount(all.length)
    expect((await tree.locator('tbody tr td:first-child').allInnerTexts()).map((t) => t.trim()))
      .toEqual(all.map((u) => u.name))
    await expect(rowOf(dev)).toContainText('Направление')
    await expect(rowOf(it)).toContainText('Отдел')
    await expect(rowOf(it)).toContainText(`${it.employees} · с вложенными ${it.employees_total}`)
    await shot(page, '01-org-structure')
    // поиск по пути: отдел и его команды; само направление (путь короче) не показано.
    // Ожидание — по путям из API, а не «все минус один»: соседние по стеку спеки
    // приносят свои ветки с собственным корнем (раскладка по времени — любая)
    await panel.getByTestId('org-unit-q').fill('разработка / it')
    const inPath = all.filter((u) => u.path.toLowerCase().includes('разработка / it')).length
    expect(inPath, 'отдел с командами в справочнике').toBeGreaterThan(0)
    await expect(tree.locator('tbody tr')).toHaveCount(inPath)
    await expect(rowOf(dev)).toHaveCount(0)
    await shot(page, '02-org-structure-search')
  })

  test('«Схема оргструктуры»: наглядная схема уровней, правка на схеме — запросы с id уровня; подразделения не меняются', async ({ page, request }) => {
    const auth = await adminAuth(request)
    type Level = { id: number; name: string; parent_id: number | null; units: number }
    const levels = async () => {
      const res = await request.get('/api/v1/staff/org-levels', { headers: auth })
      expect(res.status(), 'справочник уровней').toBe(200)
      return (await res.json()) as Level[]
    }
    const before = await units(request, auth)
    const backend = before.find((u) => u.name === 'Backend')!
    const start = await levels()
    expect(start.map((l) => l.name)).toEqual(LEVELS)
    const call = (method: string, path: string) => page.waitForRequest((r) =>
      r.method() === method && r.url().includes(path))
    await login(page, USERS.admin)
    const admin = new AdminPage(page)
    await admin.gotoSection('/admin/org-scheme')
    const scheme = page.getByTestId('org-scheme')
    // цепочка сверху вниз: номер, название и число подразделений уровня
    for (const [i, level] of start.entries()) {
      await expect(scheme.getByTestId(`org-level-${i}`)).toContainText(level.name)
      await expect(scheme.getByTestId(`org-level-units-${i}`))
        .toHaveText(new RegExp(`^${level.units} подразделени`))
    }
    // рядом — схема на реальных подразделениях: у узла — название его уровня
    const sample = page.getByTestId('org-scheme-units')
    await expect(sample).toContainText('IT · Отдел')
    await expect(sample).toContainText('Backend · Команда')
    await shot(page, '03-scheme')

    // переименование на схеме: карандаш → поле → Enter — запрос с id уровня и новым именем
    const team = start.find((l) => l.name === 'Команда')!
    await scheme.getByTestId('org-level-edit-2').click()
    const renaming = call('PATCH', `/api/v1/staff/org-levels/${team.id}`)
    await scheme.getByTestId('org-level-name-2').fill('Группа')
    await scheme.getByTestId('org-level-name-2').press('Enter')
    expect((await renaming).postDataJSON()).toEqual({ name: 'Группа' })
    await expect(scheme.getByTestId('org-level-2')).toContainText('Группа')
    await expect(sample).toContainText('Backend · Группа')
    expect((await levels()).map((l) => l.name)).toEqual(['Направление', 'Отдел', 'Группа'])
    // сами подразделения и их сотрудники не изменились
    expect(await units(request, auth)).toEqual(before)
    // подпись уровня — в разделе «Подразделения»
    await admin.gotoSection('/admin/org-structure')
    const row = admin.panel('Подразделения').getByTestId('org-units').locator('tbody tr')
      .filter({ has: page.getByTestId(`org-unit-${backend.id}`) })
    await expect(row).toContainText('Группа')
    await shot(page, '04-scheme-renamed')

    // вернуть название — тем же путём
    await admin.gotoSection('/admin/org-scheme')
    await scheme.getByTestId('org-level-edit-2').click()
    const back = call('PATCH', `/api/v1/staff/org-levels/${team.id}`)
    await scheme.getByTestId('org-level-name-2').fill('Команда')
    await scheme.getByTestId('org-level-name-2').press('Enter')
    await back
    await expect(sample).toContainText('Backend · Команда')

    // порядок: стрелка вниз — запрос move с id и направлением; обратная стрелка возвращает
    const top = start[0]!
    const down = call('POST', `/api/v1/staff/org-levels/${top.id}/move`)
    await scheme.getByTestId('org-level-down-0').click()
    expect((await down).postDataJSON()).toEqual({ direction: 'down' })
    await expect(scheme.getByTestId('org-level-1')).toContainText('Направление')
    expect((await levels()).map((l) => l.id)).toEqual([start[1]!.id, top.id, team.id])
    const up = call('POST', `/api/v1/staff/org-levels/${top.id}/move`)
    await scheme.getByTestId('org-level-up-1').click()
    expect((await up).postDataJSON()).toEqual({ direction: 'up' })
    await expect(scheme.getByTestId('org-level-0')).toContainText('Направление')
    expect((await levels()).map((l) => l.name)).toEqual(LEVELS)

    // новый уровень — последний и пустой: снимается после подтверждения модалкой
    const adding = call('POST', '/api/v1/staff/org-levels')
    await scheme.getByTestId('org-level-new').fill('Бригада')
    await scheme.getByTestId('org-level-add').click()
    expect((await adding).postDataJSON()).toEqual({ name: 'Бригада' })
    await expect(scheme.getByTestId('org-level-3')).toContainText('Бригада')
    await expect(scheme.getByTestId('org-level-remove-3')).toBeEnabled()
    await scheme.getByTestId('org-level-remove-3').click()
    await expect(admin.dialog()).toContainText('Бригада')
    const added = (await levels()).find((l) => l.name === 'Бригада')!
    const removing = call('DELETE', `/api/v1/staff/org-levels/${added.id}`)
    await admin.dialog().getByRole('button', { name: 'Удалить', exact: true }).click()
    await removing
    await expect(scheme.getByTestId('org-level-3')).toHaveCount(0)
    expect((await levels()).map((l) => l.name)).toEqual(LEVELS)
  })


  test('списки админки: узел уходит в запрос и означает поддерево — сессии, задания, запуски', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const all = await units(request, auth)
    const it = all.find((u) => u.name === 'IT')!
    const backend = all.find((u) => u.name === 'Backend')!
    // эталон — тот же API: сессии сотрудников поддерева
    const sessionIds = async (unitId: number) => {
      const body = (await getJson(request, auth, '/api/v1/admin/competency-sessions',
        { org_unit_id: unitId, page_size: 200 })) as { items: { id: number }[]; total: number }
      expect(body.items.length, 'строки реестра уместились на страницу').toBe(body.total)
      return body.items.map((x) => x.id)
    }
    const deptIds = await sessionIds(it.id)
    const teamIds = await sessionIds(backend.id)
    expect(deptIds.length, 'в мире есть сессии').toBeGreaterThan(0)
    expect(deptIds).toEqual(expect.arrayContaining(teamIds))

    await login(page, USERS.admin)
    const admin = new AdminPage(page)
    // реестр сессий: отдел — сессии всех команд, команда — только свои
    const registry = new AssessmentSessionsPage(page)
    await registry.open()
    // эталон — сессии всех состояний (Т12): счётчик сравнивается с полным ответом API
    await registry.showAllStatuses()
    const byDept = listByUnit(page, '/api/v1/admin/competency-sessions', it.id)
    await registry.pickOrgUnit(it.name)
    await byDept
    await countIs(registry.table, deptIds.length)
    const byTeam = listByUnit(page, '/api/v1/admin/competency-sessions', backend.id)
    await registry.pickOrgUnit(backend.name)
    await byTeam
    await countIs(registry.table, teamIds.length)
    await shot(page, '04-sessions-by-team')

    // реестр заданий
    const assignmentTotal = ((await getJson(request, auth, '/api/v1/admin/assignments',
      { org_unit_id: backend.id, page_size: 1 })) as { total: number }).total
    await admin.gotoSection('/admin/assignments')
    const assignments = admin.panel('Задания')
    // эталон — все задания API: счётчик против списка без выбора статусов (Т12)
    await setStatuses(page, assignments.getByTestId('filter-status'), [], '/admin/assignments')
    const assignmentsByTeam = listByUnit(page, '/api/v1/admin/assignments', backend.id)
    await pickOrgUnit(page, assignments.getByTestId('filter-org-unit'), backend.name)
    await assignmentsByTeam
    await countIs(assignments.getByTestId('assignments'), assignmentTotal)

    // список запусков
    // список запусков (в интерфейсе — по умолчанию только переоценки)
    const launchTotal = ((await getJson(request, auth,
      '/api/v1/admin/competency-reassessment/launches',
      { kind: 'competency-reassessment', org_unit_id: backend.id })) as
      { items: unknown[] }).items.length
    await admin.gotoSection('/admin/reassessment')
    const launches = admin.panel('Запуски')
    // эталон — все запуски API: счётчик против списка без выбора статусов (Т12)
    await setStatuses(page, launches.getByTestId('launch-status-filter'), [],
      '/competency-reassessment/launches')
    const launchesByTeam = listByUnit(page, '/competency-reassessment/launches', backend.id)
    await pickOrgUnit(page, launches.getByTestId('launch-unit-filter'), backend.name)
    await launchesByTeam
    await countIs(launches.getByTestId('launches-table'), launchTotal)
    await shot(page, '05-launches-by-team')
  })

  test('«Сотрудники» и «Анкеты»: узел — со всеми вложенными; в строках — только его подразделения; поиск в дереве', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const all = byPath(await units(request, auth))
    const it = all.find((u) => u.name === 'IT')!
    const backend = all.find((u) => u.name === 'Backend')!
    const android = all.find((u) => u.name === 'Android')!
    const employeeIds = async (unitId: number) => {
      return ((await getJson(request, auth, '/api/v1/staff/employees',
        { scope: 'all', org_unit_id: unitId })) as { id: number }[]).map((e) => e.id).sort((a, b) => a - b)
    }
    const deptIds = await employeeIds(it.id)
    const teamIds = await employeeIds(backend.id)
    expect(deptIds.length, 'отдел шире команды').toBeGreaterThan(teamIds.length)

    await login(page, USERS.admin)
    const staff = new StaffListPage(page)
    // список — с задержкой на каждый ответ: шапка таблицы отрисована раньше строк (под нагрузкой
    // 23.12 так и было — гонка), индекс колонки поэтому считается после строк (см. columnIndex);
    // на каждый — иначе поздний ответ без фильтра пришёл бы за ответом по отделу и затёр его
    await page.route(/\/api\/v1\/staff\/employees\?/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      await route.continue()
    })
    await staff.open()
    const field = page.getByTestId('staff-unit-filter')

    // отдел: запрос с id отдела, строки — сотрудники всех его команд
    const byDept = listByUnit(page, '/api/v1/staff/employees', it.id)
    await pickOrgUnit(page, field, it.name)
    await byDept
    await countIs(staff.table, deptIds.length)
    // команда: только её сотрудники, в колонке «Подразделение» — она сама
    const byTeam = listByUnit(page, '/api/v1/staff/employees', backend.id)
    await pickOrgUnit(page, field, backend.name)
    await byTeam
    await countIs(staff.table, teamIds.length)
    const rows = staff.table.locator('tbody tr')
    await expect(rows).toHaveCount(teamIds.length)
    await columnIs(rows, await columnIndex(staff.table, 'Подразделение'), backend.name)
    await shot(page, '06-staff-by-team')

    // поиск в дереве — по названию и по пути: «backend» оставляет команду и путь к ней
    await field.click()
    await orgUnitPanel(page).locator('.p-tree-filter-input').fill('backend')
    await expect(orgUnitLabels(page)).toHaveText(all
      .filter((u) => u === backend || backend.path.startsWith(`${u.path} / `)).map(label))
    await page.keyboard.press('Escape')
    await expect(orgUnitPanel(page)).toBeHidden()

    // вид «Анкеты ассесментов»: строка несёт только название подразделения — узел
    // действует по названиям поддерева
    const anketas = (await getJson(request, auth,
      '/api/v1/competencies/questionnaires')) as { employee: { org_unit: string | null } }[]
    const inAndroid = all.filter((u) => u === android || u.path.startsWith(`${android.path} / `))
      .map((u) => u.name)
    const expected = anketas.filter((r) => !!r.employee.org_unit && inAndroid.includes(r.employee.org_unit))
      .length
    await page.goto('/#/questionnaires')
    const table = page.getByTestId('questionnaires')
    await pickOrgUnit(page, page.getByTestId('staff-unit-filter'), android.name)
    // число строк — по счётчику таблицы: пустое состояние тоже рисует строку «Нет данных»
    await countIs(table, expected)
    if (expected) {
      await columnIs(table.locator('tbody tr'), await columnIndex(table, 'Подразделение'), android.name)
    }
    await shot(page, '07-anketas-by-team')
  })

  test('окно добавления сотрудников — то же дерево трёх уровней; узел сужает кандидатов до своей ветки', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const all = byPath(await units(request, auth))
    const backend = all.find((u) => u.name === 'Backend')!
    const backendNames = all.filter((u) => u === backend || backend.path.startsWith(`${u.path} / `))
      .map((u) => u.name)
    // эталон кандидатов — предпросмотр мастера: строка идёт в окно, когда система создаст сессию
    type Row = { employee_id: number; org_unit: string | null; create: boolean; block: unknown }
    const launchable = (rows: Row[]) => rows.filter((r) => !r.block && r.create)
    const inTeam = (rows: Row[]) =>
      launchable(rows).filter((r) => !!r.org_unit && backendNames.includes(r.org_unit))
    const active = (await getJson(request, auth, '/api/v1/staff/employees',
      { scope: 'all', active: 'true' })) as { id: number; full_name: string; org_unit_id: number | null }[]
    const previewOf = async (employeeIds: number[]) => ((await (await request.post(
      '/api/v1/admin/competency-reassessment/preview',
      { headers: auth, data: { employee_ids: employeeIds } })).json()) as { rows: Row[] }).rows
    const launchableIds = new Set(launchable(await previewOf(active.map((e) => e.id)))
      .map((r) => r.employee_id))
    // узкий черновик: один запускаемый сотрудник из другой команды — окно предлагает
    // остальных запускаемых; черновик уберём за собой
    const subject = active.find((e) => launchableIds.has(e.id) && e.org_unit_id !== backend.id)
    expect(subject, 'в мире есть запускаемый сотрудник вне Backend').toBeTruthy()

    await login(page, USERS.admin)
    const wizard = new LaunchWizardPage(page)
    await wizard.openWizard()
    const draftCreated = wizard.draftCreated()
    await wizard.search(subject!.full_name.split(' ')[0]!)
    await wizard.show()
    const draftId = await draftCreated
    const dialogPreview = page.waitForResponse((r) => r.request().method() === 'POST'
      && r.url().includes('/competency-reassessment/preview'))
    await wizard.openAddDialog()
    const outside = (await (await dialogPreview).json() as { rows: Row[] }).rows
    const field = wizard.addDialog.getByTestId('add-filter-unit')
    const table = wizard.addDialog.getByTestId('add-dialog-rows')
    const unitCol = await columnIndex(table, 'Подразделение')
    await countIs(table, launchable(outside).length)

    // Escape при открытом дереве закрывает только дерево — окно остаётся (как с готовым Select)
    await field.click()
    await expect(orgUnitLabels(page)).toHaveCount(all.length)
    await page.keyboard.press('Escape')
    await expect(orgUnitPanel(page)).toBeHidden()
    await expect(wizard.addDialog).toBeVisible()

    // дерево — все три уровня с числом сотрудников с вложенными
    await field.click()
    await expect(orgUnitLabels(page)).toHaveText(all.map(label))
    await shot(page, '08-add-dialog-tree')
    await orgUnitLabels(page).filter({ hasText: /^Backend \(/ }).click()
    await countIs(table, inTeam(outside).length)
    if (inTeam(outside).length) await columnIs(table.locator('tbody tr'), unitCol, /Backend/)
    await shot(page, '09-add-dialog-by-team')
    await wizard.closeAddDialog()
    const del = await request.delete(`/api/v1/admin/competency-reassessment/draft/${draftId}`,
      { headers: auth })
    expect(del.status(), 'черновик убран за собой').toBeLessThan(300)
  })
})
