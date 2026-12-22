import { test, expect } from '@playwright/test'
import { login, USERS, employeeId } from './helpers'
import { SchemasPage } from './pages/SchemasPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'

/**
 * Сценарий change competency-type-registry (4.1), через nginx e2e-стенда (scripts/e2e.sh):
 * создание типа в админке → импорт схемы нового типа → вкладка у сотрудника;
 * реимпорт без изменений не поднимает версию; селектор версий переключает графики.
 * Перезапускаемость: активная product-схема живёт в БД — повторный прогон
 * проверяет тот же инвариант с другой стороны (реимпорт не поднимает версию) и
 * завершается после него утверждениями, не пропуском.
 */
test.describe.serial('Реестр типов: e2e', () => {
  test('админ: тип product → импорт схемы нового типа → активация', async ({ page }) => {
    await login(page, USERS.admin)
    const schemas = new SchemasPage(page)
    await schemas.open()

    // 1. типы компетенций — отдельный раздел /admin/types (заказчик 16.12):
    // product уже есть (повторный прогон) или создаётся. Ждём строку сида (hard) —
    // реестр загружен, иначе гонка с пустой таблицей
    await schemas.openTypes()
    await expect(schemas.typesTable.getByRole('row').filter({ hasText: 'hard' })).toBeVisible()
    if (!(await schemas.hasType('product'))) {
      await schemas.createType('product', 'Продуктовые')
      await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/type-registry/01-type-create.png' })
    }
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/type-registry/01-types-section.png', fullPage: true })

    // 2. импорт схемы product/android с дифф-предпросмотром — в реестре матриц
    await schemas.open()
    await schemas.importSchema('e2e/fixtures/schema-product-e2e.xlsx')
    await expect(page.getByRole('dialog')).toContainText('product')
    // повторный прогон без пересева: реимпорт того же содержимого — «менять нечего»
    // (приказ 22.12), черновик-дубль не создаётся; микс пар — отмена БЕЗ apply.
    // Это и есть проверка повторного входа: версия не выросла — инвариант утверждениями,
    // сценарий завершается здесь (активация и разметка исполнены первым прогоном)
    if (await schemas.isIdentical()) {
      await schemas.closeIdentical()
      await schemas.openCard('backend', 'product')
      await expect(schemas.versionRows()).toHaveCount(1)
      return
    }
    if (await schemas.isUnchanged()) {
      await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/type-registry/02-unchanged.png' })
      await schemas.cancel()
      await schemas.openCard('backend', 'product')
      await expect(schemas.versionRows()).toHaveCount(1)
      return
    }
    await expect(page.getByRole('dialog')).toContainText('новая') // пара (product, backend) без активной версии
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/type-registry/02-import-preview.png' })
    await schemas.apply()

    // 3. активация черновика в карточке матрицы (пара product × backend)
    await schemas.openCard('backend', 'product')
    const draftRow = await schemas.draftRow()
    await schemas.openActivate(draftRow)
    await expect(page.getByRole('dialog')).toContainText('уйдёт в устаревшие')
    await schemas.confirmActivate()
    await expect(page.getByText(/Версия v\d+ активна/)).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/type-registry/03-product-active.png', fullPage: true })

    // 4. самодостаточность: manager-разметка product-схемы у Дзюбы (45 дней назад —
    // вне окна чистки сессий assignments-e2e) — даёт истории v1 строку «руководитель»
    // для селектора версий второго теста. Сторону ведёт только её действующий
    // ответственный (единое правило исполнителя): по product это функц. руководитель,
    // которого реестру назначил шаг активации; любой другой функц. рукль — 403
    const fmUser = { email: 'gritsenko_o_v@itgri.ru', role: 'functional-manager' }
    const fm = await page.request.post('/api/v1/auth/dev-token', { data: fmUser })
    const fmToken = ((await fm.json()) as { access_token: string }).access_token
    const fmHeaders = { Authorization: `Bearer ${fmToken}` }
    const dzuba = await employeeId(page, USERS.employee.email)
    const rows = await (await page.request.get(
      `/api/v1/competencies/employees/${dzuba}/matrix`,
      { headers: fmHeaders, params: { type_code: 'product' } })).json()
    const day = new Date(Date.now() - 45 * 86_400_000).toISOString().slice(0, 10)
    // change 3: создать сессию для product-разметки (bypass мин.периода)
    const adminHeaders = {
      Authorization: `Bearer ${(await (await page.request.post('/api/v1/auth/dev-token',
        { data: { email: USERS.admin.email, role: 'admin' } })).json()).access_token}`,
    }
    // закрыть открытые сессии (сид оставляет v2-сессию с −1 пунктом)
    const existing = await (await page.request.get(
      `/api/v1/competencies/employees/${dzuba}/assessment-sessions`, { headers: adminHeaders })).json()
    for (const sess of existing as { id: number; status: string }[]) {
      if (sess.status === 'open') {
        await page.request.patch(
          `/api/v1/competencies/assessment-sessions/${sess.id}/close`, { headers: adminHeaders })
      }
    }
    const sessResp = await page.request.post('/api/v1/competencies/assessment-sessions', {
      headers: adminHeaders,
      data: { employee_id: dzuba, goal: 'baseline', reason: 'e2e: product-разметка' },
    })
    const sess = await sessResp.json()
    expect(sessResp.status(), `session creation: ${JSON.stringify(sess)}`).toBe(201)
    // действующий по product — назначенный в реестр при активации (первый способный)
    const ofDzuba = await (await page.request.get(
      `/api/v1/competencies/employees/${dzuba}/assessment-sessions`, { headers: adminHeaders })).json() as
      { id: number; sides: { role: string; type_code: string | null; acting_employee_id: number | null }[] }[]
    const productSide = ofDzuba.find((s) => s.id === sess.id)!.sides
      .find((s) => s.role === 'manager' && s.type_code === 'product')
    expect(productSide?.acting_employee_id, 'действующий по product').toBe(await employeeId(page, fmUser.email))
    for (const row of rows as { item_id: number }[]) {
      const mark = await page.request.post('/api/v1/competencies/marks', {
        headers: fmHeaders,
        data: { employee_id: dzuba, item_id: row.item_id, level: 'Основной 1',
                session_id: sess.id, assessed_on: day, assessor_kind: 'manager' } })
      expect(mark.status(), `product-разметка ${day}`).toBeLessThan(300)
    }
  })

  test('сотрудник: вкладка нового типа; селектор версий переключает графики', async ({ page }) => {
    await login(page, USERS.admin)
    const card = new EmployeeCardPage(page)
    const id = await employeeId(page, USERS.employee.email)
    await card.open(id)

    // вкладки строятся по реестру: новый тип виден с названием из реестра
    const tabs = page.getByTestId('type-tabs')
    await expect(tabs.getByRole('button', { name: 'Продуктовые' })).toBeVisible()
    await tabs.getByRole('button', { name: 'Продуктовые' }).click()
    await expect(card.versionBadge).toHaveText('схема v1')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/type-registry/04-employee-product-tab.png', fullPage: true })

    // селектор версий: у Бэкендова hard/backend несколько версий (сид v1+e2e-черновик)
    await tabs.getByRole('button', { name: 'Харды' }).click()
    await expect(card.versionSelect).toBeVisible()
    // дефолт — последняя актуальная; история показывает только текущую версию
    await expect(card.versionSelect).toContainText('Текущая')
    // выбор архивной версии v1 (боевой состав 25 пунктов): бейдж и график — по ней
    await card.selectVersion(/v1 — (архивная|устаревшая)/)
    await expect(card.versionBadge).toHaveText('схема v1')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/type-registry/05-version-selector.png', fullPage: true })
  })
})
