import { test, expect } from '@playwright/test'
import { login, USERS, employeeId, adminAuth, preselectedVersion, schemaPreview } from './helpers'
import { SchemasPage } from './pages/SchemasPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'

/**
 * Сценарий 7.3 (change configurable-competency-matrix), сквозной через nginx e2e-стенда (:8081, scripts/e2e.sh):
 * шаблон → импорт с предпросмотром → черновик → демо → активация → карточка сотрудника
 * (разметка по новой версии, история с версиями, сравнение только текущей версии).
 * Повторяемость: apply заменяет черновик той же пары, номер версии растёт —
 * ассерты по контенту и захваченному из предпросмотра номеру, не по константе.
 */
test.describe.serial('Матрицы компетенций: e2e', () => {
  let nextVersion = 0 // «будет создан черновик vN» из модалки предпросмотра

  test('админ: шаблон → импорт → черновик → демо-предпросмотр → активация', async ({ page, request }) => {
    await login(page, USERS.admin)
    const schemas = new SchemasPage(page)
    await schemas.open()

    // 1. скачивание шаблона
    expect((await schemas.downloadTemplate()).suggestedFilename()).toBe('competency-schema-template.xlsx')

    // 2. импорт с дифф-предпросмотром. Повторный прогон без пересева: активная версия уже
    // равна файлу сценария — черновика не будет (приказ 22.12: «файл уже совпадает с той
    // версией, которая есть»). Инвариант утверждениями (черновика нет), сценарий завершён
    await schemas.importSchema('e2e/fixtures/schema-e2e.xlsx')
    if (await schemas.isIdentical()) {
      await schemas.closeIdentical()
      await schemas.openCard('backend', 'hard')
      await expect(schemas.card.getByTestId('draft-badge')).toHaveCount(0)
      return
    }
    await expect(page.getByRole('dialog')).toContainText('Предпросмотр загрузки схемы')
    await expect(page.getByRole('dialog')).toContainText('backend')
    nextVersion = await schemas.draftVersion()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/01-import-preview.png' })
    await schemas.apply()

    // 3. разбор — в карточке матрицы (заказчик 16.12): бейдж черновика в её шапке
    await schemas.openCard('backend', 'hard')
    await expect(schemas.card.getByTestId('draft-badge')).toBeVisible()

    // 4. демо-предпросмотр черновика: пункты версии — действием «Пункты»
    // (строка кнопкой не является)
    const draftRow = await schemas.draftRow()
    await schemas.openItems(draftRow)
    const panel = page.getByTestId('version-panel')
    await expect(panel.getByText('демо-данные')).toBeVisible()
    await expect(panel.getByText('Схема ещё не опубликована')).toBeVisible()
    await expect(panel.getByText('E2E: пункт один').first()).toBeVisible()
    await expect(panel.getByText(/самооценка \d+ · рукля \d+/).first()).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/02-draft-demo.png' })
    // панель модальная — закрыть, прежде чем работать с таблицей
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })

    // 5. активация через модалку подтверждения
    await schemas.openActivate(draftRow)
    await expect(page.getByRole('dialog')).toContainText('уйдёт в устаревшие')
    await expect(page.getByRole('dialog')).toContainText(`Активировать версию: v${nextVersion}`)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/03-activate-confirm.png' })
    await schemas.confirmActivate()
    await expect(page.getByText(`Версия v${nextVersion} активна`)).toBeVisible()
    await expect(schemas.card.getByTestId('draft-badge')).toHaveCount(0)

    // 6. «Скачать текущую схему» (приёмка 12.11): активная версия в формате импорта
    expect((await schemas.downloadActive(await schemas.versionRow('активная'))).suggestedFilename())
      .toMatch(/^schema-hard-backend-v\d+\.xlsx$/)
  })

  test('карточка сотрудника: разметка по новой версии, история, сравнение', async ({ page, request }) => {
    test.skip(!nextVersion, 'первый тест не дошёл до активации')
    await login(page, USERS.admin)
    const card = new EmployeeCardPage(page)
    const id = await employeeId(page, USERS.employee.email)
    // change 3: сид оставляет открытую сессию со снапшотом старой версии — она
    // пинит форму разметки; закрываем, чтобы «Приступить» создал сессию новой версии
    const auth = await adminAuth(request)
    const openList = (await (await request.get(
      `/api/v1/competencies/employees/${id}/assessment-sessions`, { headers: auth })).json()) as { id: number; status: string }[]
    for (const s of openList.filter((x) => x.status === 'open')) {
      const cl = await request.patch(`/api/v1/competencies/assessment-sessions/${s.id}/close`,
        { headers: auth })
      expect(cl.status(), `close сессии ${s.id}`).toBe(200)
    }
    await card.open(id)

    // вкладки карточки — маршруты (18.11): клик вкладки ведёт на /staff/:id/comp,
    // рефреш сохраняет вкладку
    await expect(page).toHaveURL(/#\/staff\/\d+\/comp/)
    await page.reload()
    await expect(card.versionBadge).toBeVisible()

    // предвыбор версии (спека change 4): по активной vN отметок ещё нет — открывается
    // версия с последней оценкой сотрудника (переходный период); активную выбираем явно
    await expect(card.versionBadge).toHaveText(`схема v${await preselectedVersion(request, auth, id, 'hard')}`)
    await card.selectVersion(new RegExp(`\\(v${nextVersion}\\)`))

    // радар и бейдж — по активной версии с новыми пунктами
    await expect(card.versionBadge).toHaveText(`схема v${nextVersion}`)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/04-employee-new-version.png', fullPage: true })

    // change 3 v2: сначала «Приступить к ассесменту» (создаёт сессию; админ обходит
    // мин-период причиной), подтверждение запуска, затем форма черновика
    await card.startAssessmentIfNeeded()
    // v3: единая плашка сессии — шапка, этапы self с полнотой, кнопки управления
    const sessionCard = page.locator('[data-testid="session-card"]')
    await expect(sessionCard).toBeVisible()
    await expect(sessionCard).toContainText(/Сессия #\d+/)
    await expect(page.locator('[data-testid="self-stages"] .sc-stage').first()).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/04b-session-card.png', fullPage: true })
    // запуск не открывает форму сам: «Продолжить» в плашке — кликаем
    await card.openMarkForm()
    await expect(card.markRows).toHaveCount(3)
    await expect(card.markRows.filter({ hasText: 'E2E: пункт один' })).toHaveCount(1)
    await expect(card.markRows.filter({ hasText: 'E2E: пункт три' })).toHaveCount(1)
    // опции подписаны «грейд · вес»; инпута у Select нет (combobox-спан)
    const grades = ['Основной 1', 'Старший 1', 'Ключевой 1']
    for (let i = 0; i < 3; i++) {
      await card.setMarkGrade(i, grades[i])
      await expect(card.markRows.nth(i)).toContainText(grades[i])
    }
    await card.saveMarks()
    await expect(page.getByText('Черновик сохранён (3 пунктов)')).toBeVisible()

    // история пар: новая сессия несёт версию активной схемы
    const newSessionRow = card.historyRow(`v${nextVersion}`)
    await expect(newSessionRow.first()).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/05-employee-history.png', fullPage: true })

    // сравнение: клик по строке добавляет сессию на паутинку
    await card.compare(newSessionRow)

    // селектор версий: архивная — график по ней (сравнение пар — юнит 6.3)
    await expect(card.versionSelect).toBeVisible()
    await card.selectVersion(/v1 — (архивная|устаревшая)/)
    await expect(card.versionBadge).toHaveText('схема v1')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/05b-archive-version-history.png', fullPage: true })
  })

  // регрессия 18.11: ссылки руководителей в обзоре меняли URL, но карточка
  // не перечитывалась (route /staff/9 → /staff/5 реиспользует компонент)
  test('карточка: клик по руководителю открывает его карточку', async ({ page }) => {
    await login(page, USERS.lineManager)
    const id = await employeeId(page, USERS.employee.email)
    await page.goto(`/#/staff/${id}`)
    await expect(page.locator('h1')).toHaveText('Бэкендов Борис')
    // функц-рукль Бэкендова в демо-мире — Гриценко (лин-рукль = Логинов)
    await page.getByRole('link', { name: 'Гриценко Ольга' }).click()
    await expect(page.locator('h1')).toHaveText('Гриценко Ольга')
  })

  // приказ 22.12 (order:46): «не создавать черновик, а сразу в окошке после того, как загрузил
  // пользователь такой файл давать ответ что файл уже совпадает с той версией, которая есть»
  test('файл ≡ активной версии: «менять нечего» — черновик и пакет не создаются, активную можно скачать', async ({ page, request }) => {
    test.skip(!nextVersion, 'первый тест не дошёл до активации')
    await login(page, USERS.admin)
    const schemas = new SchemasPage(page)
    await schemas.open()
    await schemas.openCard('backend', 'hard')
    // совпадающий файл — выгрузка самой активной версии в формате импорта
    const file = test.info().outputPath('active-hard-backend.xlsx')
    await (await schemas.downloadActive(await schemas.versionRow('активная'))).saveAs(file)

    await schemas.open()
    await schemas.importSchema(file)
    await expect(page.getByTestId('import-identical-dialog')).toBeVisible()
    await expect(page.getByTestId('import-identical-pairs')).toContainText('backend')
    const download = page.waitForEvent('download')
    await page.getByTestId('import-identical-download-hard-backend').click()
    expect((await download).suggestedFilename()).toMatch(/^schema-hard-backend-v\d+\.xlsx$/)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/01b-identical.png' })
    await schemas.closeIdentical()

    // пакета импорта нет: тот же файл через API — identical без batch_id
    expect(await schemaPreview(request, await adminAuth(request), file))
      .toEqual({ identical: true, batch_id: null })
  })
})
