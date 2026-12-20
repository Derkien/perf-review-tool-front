import { mkdirSync, readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { adminAuth, employeeId, login, USERS, type Auth } from './helpers'
import { AdminPage } from './pages/AdminPage'
import { ImportsPage } from './pages/ImportsPage'
import { OrgStructurePage } from './pages/OrgStructurePage'

/**
 * Руководители подразделений (change org-unit-heads) — путь заказчика. Книга без
 * колонки → руководители выведены из линейных, «Оргструктура» показывает имя и
 * источник; невыводимое подразделение названо в предпросмотре. Администратор
 * назначает руководителя у нас (ИО до прихода кадра): окно выбора → запрос с id
 * подразделения и сотрудника → пометка «назначен у нас»; импорт без руководителя
 * назначение не трогает; снятие — модалкой. Книга с колонкой → предпросмотр
 * называет снятие назначения и достройку линейного руководителя, применение
 * ставит руководителя из книги.
 *
 * Мир спек готовит себе сам: отдельная тестовая ветка (дирекция → отдел → команда
 * и группа с разными линейными руководителями), сотрудники с тестовыми именами.
 */
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const SHOT_DIR = 'e2e/screenshots/org-unit-heads'
const DIR = 'Тестовая дирекция'
const DEPT = `${DIR} / Отдел Тестовый`
const TEAM = `${DEPT} / Команда Тестовая`
const GROUP = `${DEPT} / Группа Невыводимая`
const DERIVED = 'staff-heads-derived.xlsx'
const COLUMN = 'staff-heads-column.xlsx'

type Unit = { id: number; path: string; head_employee_id: number | null
  head_name: string | null; head_source: string | null }
type UnitHeads = { set: { path: string; source: string; employee_id: number | null; employee_name: string }[]
  clears_manual: { path: string; former_employee_name: string; new_employee_name: string
    new_source: string }[]
  unresolved: { path: string; reason: string }[]
  managers_filled: { employee_name: string; manager_name: string }[] }
type Preview = { batch_id: number; unit_heads: UnitHeads }

async function units(r: APIRequestContext, auth: Auth): Promise<Unit[]> {
  const res = await r.get('/api/v1/staff/org-units', { headers: auth })
  expect(res.status(), 'справочник подразделений').toBe(200)
  return (await res.json()) as Unit[]
}
/** руководитель подразделения по пути — [имя, источник] либо [null, null] */
async function headOf(r: APIRequestContext, auth: Auth, path: string) {
  const u = (await units(r, auth)).find((x) => x.path === path)
  expect(u, `подразделение «${path}»`).toBeTruthy()
  return [u!.head_name, u!.head_source]
}
/** штатный импорт кадровой матрицы через API (деактивация — по флагу); ответ предпросмотра */
async function importStaff(r: APIRequestContext, auth: Auth, file: string,
                           deactivateMissing = false): Promise<Preview> {
  const preview = await r.post('/api/v1/imports/staff/preview', { headers: auth,
    multipart: { file: { name: file, mimeType: XLSX,
                         buffer: readFileSync(`e2e/fixtures/${file}`) } } })
  expect(preview.status(), `staff preview: ${await preview.text()}`).toBe(200)
  const body = (await preview.json()) as Preview
  if (deactivateMissing) {  // деактивация — настройка пакета: apply параметров не принимает
    const saved = await r.patch(`/api/v1/imports/${body.batch_id}/settings`, { headers: auth,
      data: { values: { deactivate_missing: true }, confirmed: true } })
    expect(saved.status(), `staff settings: ${await saved.text()}`).toBe(200)
  }
  const applied = await r.post(`/api/v1/imports/${body.batch_id}/apply`, { headers: auth })
  expect(applied.status(), `staff apply: ${await applied.text()}`).toBe(200)
  return body
}
const shot = (page: Page, name: string) =>
  page.screenshot({ animations: 'disabled', path: `${SHOT_DIR}/${name}.png`, fullPage: true })
/** запрос назначения/снятия руководителя подразделения */
const headPut = (page: Page, unitId: number) => page.waitForRequest((r) => r.method() === 'PUT'
  && r.url().includes(`/api/v1/staff/org-units/${unitId}/head`))
/** строка подразделения: руководитель (имя + источник) и действия — только применимые */
async function expectRow(org: OrgStructurePage, unitId: number, head: [string, string] | [null, null]) {
  const cell: Locator = org.headOf(unitId)
  if (head[0] === null) {
    await expect(cell).toHaveText('нет руководителя')
  } else {
    await expect(cell).toContainText(head[0])
    await expect(cell).toContainText({ package: 'из книги', derived: 'выведен', manual: 'назначен у нас' }[head[1]]!)
  }
  const manual = head[1] === 'manual'
  await expect(org.assign(unitId)).toHaveCount(head[0] === null ? 1 : 0)
  await expect(org.clear(unitId)).toHaveCount(manual ? 1 : 0)
}

test.describe('Руководители подразделений (change org-unit-heads)', () => {
  test.beforeAll(() => { mkdirSync(SHOT_DIR, { recursive: true }) })

  // за собой: тестовая ветка деактивируется книгой сида — соседние по стеку спеки
  // считают деактивируемых только по действующим (книга «без Логинова» ждёт ровно
  // одного); проявлялось лишь при общей раскладке по стекам — «Деактивируются (9)»
  test.afterAll(async ({ request }) => {
    await importStaff(request, await adminAuth(request), 'staff-org-seed.xlsx', true)
  })

  test('книга без колонки: руководители выведены из линейных, «Оргструктура» показывает; невыводимое названо в предпросмотре', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const preview = await importStaff(request, auth, DERIVED)
    // выведены снизу вверх: команда — по руководителю инженеров, отдел — по руководителю
    // тимлида, дирекция — по руководителю начальника отдела; группа с разными
    // линейными руководителями — не выведена, причина названа. Сотрудники приходят
    // этим же пакетом — в предпросмотре их ещё нет в кадрах (employee_id: null)
    expect(preview.unit_heads.set).toEqual([
      { path: DIR, source: 'derived', employee_id: null, employee_name: 'Руководителев Тест' },
      { path: DEPT, source: 'derived', employee_id: null, employee_name: 'Отделовский Тест' },
      { path: TEAM, source: 'derived', employee_id: null, employee_name: 'Тестлидов Тимур' }])
    expect(preview.unit_heads.unresolved).toEqual([{ path: GROUP,
      reason: 'разные линейные руководители сотрудников: Отделовский Тест, Тестлидов Тимур' }])
    expect(preview.unit_heads.clears_manual).toEqual([])
    expect(await headOf(request, auth, DIR)).toEqual(['Руководителев Тест', 'derived'])
    expect(await headOf(request, auth, DEPT)).toEqual(['Отделовский Тест', 'derived'])
    expect(await headOf(request, auth, TEAM)).toEqual(['Тестлидов Тимур', 'derived'])
    expect(await headOf(request, auth, GROUP)).toEqual([null, null])

    await login(page, USERS.admin)
    const org = new OrgStructurePage(page)
    await org.open()
    const all = await units(request, auth)
    const id = (path: string) => all.find((u) => u.path === path)!.id
    await expectRow(org, id(DIR), ['Руководителев Тест', 'derived'])
    await expectRow(org, id(DEPT), ['Отделовский Тест', 'derived'])
    await expectRow(org, id(TEAM), ['Тестлидов Тимур', 'derived'])
    await expectRow(org, id(GROUP), [null, null])
    await shot(page, '01-heads-derived')

    // та же книга повторно: менять нечего — предпросмотр называет только невыводимое
    // и куда идти назначать; блока «станут руководителями» и снятий нет
    const imports = new ImportsPage(page)
    await imports.open()
    await imports.previewStaff(DERIVED)
    await expect(imports.unitHeads).toContainText('Руководителя не будет (1):')
    await expect(imports.unitHeads).toContainText(
      `${GROUP} — разные линейные руководители сотрудников: Отделовский Тест, Тестлидов Тимур`)
    await expect(imports.unitHeads.getByRole('link', { name: '«Подразделениях»' }))
      .toHaveAttribute('href', '#/admin/org-structure')
    await expect(page.getByTestId('unit-heads-set')).toHaveCount(0)
    await expect(page.getByTestId('unit-heads-clears')).toHaveCount(0)
    await expect(page.getByTestId('unit-heads-filled')).toHaveCount(0)
    await shot(page, '02-preview-unresolved')
  })

  test('назначение у нас: окно выбора → запрос с id → пометка; импорт без руководителя назначение не трогает; снятие — модалкой', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const group = (await units(request, auth)).find((u) => u.path === GROUP)!
    const eng1 = await employeeId(request, 'test-eng1@itgri.ru')
    let headPuts = 0
    page.on('request', (r) => {
      if (r.method() === 'PUT' && r.url().includes(`/staff/org-units/${group.id}/head`)) headPuts++
    })

    await login(page, USERS.admin)
    const org = new OrgStructurePage(page)
    await org.open()
    await expectRow(org, group.id, [null, null])
    const assigning = headPut(page, group.id)
    await org.assign(group.id).click()
    await org.dialog.waitFor()
    // кандидат — активный сотрудник не из подчинённых (у группы подчинённых нет)
    await org.pick('Тестенгинеров Первый')
    await expect(org.dialog.getByTestId('unit-head-pick')).toContainText('Тестенгинеров Первый')
    await expect(org.dialog).toContainText('Что будет')
    await expect(org.dialog).toContainText('назначение снимется, когда кадровый пакет принесёт руководителя')
    await shot(page, '03-assign-dialog')
    await org.confirm()
    expect((await assigning).postDataJSON()).toEqual({ employee_id: eng1 })
    await expect(org.dialog).toBeHidden()
    await expectRow(org, group.id, ['Тестенгинеров Первый', 'manual'])
    await expect(page.locator('.p-toast')).toContainText('Руководитель подразделения назначен')
    await shot(page, '04-head-assigned')
    expect(await headOf(request, auth, GROUP)).toEqual(['Тестенгинеров Первый', 'manual'])

    // импорт без руководителя этого подразделения — назначение у нас остаётся
    const again = await importStaff(request, auth, DERIVED)
    expect(again.unit_heads.set).toEqual([])
    expect(again.unit_heads.clears_manual).toEqual([])
    expect(await headOf(request, auth, GROUP)).toEqual(['Тестенгинеров Первый', 'manual'])
    const imports = new ImportsPage(page)
    await imports.open()
    await imports.previewStaff(DERIVED)
    await expect(imports.unitHeads).toContainText('Руководителя не будет (1):')
    await expect(page.getByTestId('unit-heads-clears')).toHaveCount(0)

    // снятие — модалкой с воздействием; отмена — без запроса, подтверждение — employee_id: null
    await org.open()
    await expectRow(org, group.id, ['Тестенгинеров Первый', 'manual'])
    await org.clear(group.id).click()
    const admin = new AdminPage(page)
    await expect(admin.dialog()).toContainText('Снять назначение?')
    await expect(admin.dialog()).toContainText('«' + GROUP + '»: Тестенгинеров Первый перестанет быть '
      + 'руководителем подразделения.')
    await shot(page, '05-clear-modal')
    await admin.dialog().getByRole('button', { name: 'Отмена', exact: true }).click()
    await expect(admin.dialog()).toBeHidden()
    expect(headPuts, 'отмена — запроса нет').toBe(1)
    expect(await headOf(request, auth, GROUP)).toEqual(['Тестенгинеров Первый', 'manual'])
    await org.clear(group.id).click()
    const clearing = headPut(page, group.id)
    await admin.dialog().getByRole('button', { name: 'Снять', exact: true }).click()
    expect((await clearing).postDataJSON()).toEqual({ employee_id: null })
    await expectRow(org, group.id, [null, null])
    await expect(page.locator('.p-toast')).toContainText('Назначение снято')
    await shot(page, '06-head-cleared')
    expect(await headOf(request, auth, GROUP)).toEqual([null, null])
  })

  test('книга с колонкой: предпросмотр называет снятие назначения и достройку, применение ставит из книги', async ({ page, request }) => {
    const auth = await adminAuth(request)
    const group = (await units(request, auth)).find((u) => u.path === GROUP)!
    const eng1 = await employeeId(request, 'test-eng1@itgri.ru')
    // назначение у нас стоит с прошлого сценария — вернём его тем же маршрутом
    expect((await request.put(`/api/v1/staff/org-units/${group.id}/head`,
      { headers: auth, data: { employee_id: eng1 } })).status()).toBe(200)

    await login(page, USERS.admin)
    const imports = new ImportsPage(page)
    await imports.open()
    await imports.previewStaff(COLUMN)
    // обзор последствий — вкладками: руководители подразделений — своей вкладкой
    await imports.openHeads()
    // последствия до применения: руководитель группы из книги, чьё назначение
    // снимается и кем заменяется; новичку без руководителя в книге — руководитель команды
    await expect(page.getByTestId('unit-heads-set')).toHaveText('Станут руководителями (1):')
    const setRow = imports.unitHeadsSetTable.locator('tbody tr').filter({ hasText: GROUP })
    await expect(setRow).toContainText('Отделовский Тест')
    await expect(setRow).toContainText('из книги')
    await expect(page.getByTestId('unit-heads-clears')).toHaveText('Назначения у нас снимутся (1):')
    await expect(imports.unitHeads).toContainText(
      `${GROUP}: Тестенгинеров Первый → Отделовский Тест (из книги)`)
    await expect(page.getByTestId('unit-heads-filled'))
      .toHaveText('Линейный руководитель достроится по подразделению: 1 сотруднику.')
    await expect(page.getByTestId('unit-heads-unresolved')).toHaveCount(0)
    await shot(page, '07-preview-column')

    // применение без деактивации — модалка-барьер (подтверждение «Применить»); у применённого
    // пакета расчёт последствий «что будет» скрыт — показано сделанное
    const applying = await imports.apply()
    expect((await (await applying).response())!.status()).toBe(200)
    await expect(imports.unitHeads).toHaveCount(0)
    expect(await headOf(request, auth, GROUP)).toEqual(['Отделовский Тест', 'package'])
    const staff = (await (await request.get('/api/v1/staff/employees?q=test-nomgr&active=true',
      { headers: auth })).json()) as { full_name: string; manager: string | null }[]
    expect(staff.map((e) => [e.full_name, e.manager])).toEqual([['Безруков Борис', 'Тестлидов Тимур']])

    const org = new OrgStructurePage(page)
    await org.open()
    // руководитель из книги: пометки «назначен у нас» нет, снять нельзя, назначить некому
    await expectRow(org, group.id, ['Отделовский Тест', 'package'])
    await shot(page, '08-head-from-package')
  })
})
