import { test, expect } from '@playwright/test'
import { login, USERS, employeeId, adminAuth, preselectedVersion } from './helpers'
import { SchemasPage } from './pages/SchemasPage'
import { EmployeeCardPage } from './pages/EmployeeCardPage'

/**
 * Нормы грейда (change competency-grade-norms), сквозной через nginx e2e-стенда (:8081, scripts/e2e.sh):
 * импорт схемы с листом «Нормы» → активация → карточка сотрудника: радар
 * по категориям → детализация категории (чипы) → следующая степень (norm_grade).
 * Повторяемость: apply заменяет черновик той же пары, номер версии растёт —
 * ассерты по захваченному из предпросмотра номеру.
 */
test.describe.serial('Нормы грейда: e2e', () => {
  let nextVersion = 0 // «будет создан черновик vN» из модалки предпросмотра

  test('админ: импорт схемы с нормами → черновик → активация', async ({ page }) => {
    await login(page, USERS.admin)
    const schemas = new SchemasPage(page)
    await schemas.open()

    await schemas.importSchema('e2e/fixtures/schema-norms-e2e.xlsx')
    await expect(page.getByRole('dialog')).toContainText('Предпросмотр загрузки схемы')
    await expect(page.getByRole('dialog')).toContainText('backend')
    // повторный прогон: контент совпадает с активной версией — override администратора
    if (await schemas.isUnchanged()) await schemas.forceUpload()
    nextVersion = await schemas.draftVersion()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/norms/01-import-preview.png' })
    await schemas.apply()

    const groupRow = schemas.groupRow('backend')
    await schemas.expandGroup(groupRow)
    const draftRow = schemas.draftRow()
    await schemas.openActivate(draftRow)
    await expect(page.getByRole('dialog')).toContainText(`Активировать версию: v${nextVersion}`)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/norms/02-activate-confirm.png' })
    await schemas.confirmActivate()
    await expect(page.getByText(`Версия v${nextVersion} активна`)).toBeVisible()
  })

  test('сотрудник: радар по категориям → детализация → следующая степень', async ({ page, request }) => {
    test.skip(!nextVersion, 'первый тест не дошёл до активации')
    await login(page, USERS.admin)
    const card = new EmployeeCardPage(page)
    const id = await employeeId(page, USERS.employee.email)
    await card.open(id)

    // предвыбор версии (спека change 4): открывается версия, по которой идёт разметка
    // сотрудника (снапшот его открытой сессии), а не «свежая активная»; активную
    // с новыми категориями выбираем явно
    const expected = await preselectedVersion(request, await adminAuth(request), id, 'hard')
    await expect(card.versionBadge).toHaveText(`схема v${expected}`)
    await card.selectVersion(new RegExp(`\\(v${nextVersion}\\)`))

    // радар по категориям: оси и полигон нормы видны и без разметок
    await expect(card.versionBadge).toHaveText(`схема v${nextVersion}`)
    await expect(card.radarCanvas).toBeVisible()
    // чипы — только у категории из 2 пунктов; одиночный пункт — сам ось, без чипа
    await expect(card.catChips).toHaveCount(1)
    await expect(card.catChips.first()).toContainText('E2E Категория А')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/norms/03-radar-categories.png', fullPage: true })

    // клик по зоне подписи оси на самом радаре (верхняя ось = «E2E Категория А»):
    // подписи осей silent — фронт выбирает ось геометрически, углом клика от центра
    const box = (await card.radarCanvas.boundingBox())!
    await card.clickAxis()
    await expect(card.catDetail).toBeVisible()
    // радар не прыгает: bbox холста не изменился после открытия детализации
    const boxAfter = (await card.radarCanvas.boundingBox())!
    expect(Math.abs(boxAfter.x - box.x)).toBeLessThan(1)
    expect(Math.abs(boxAfter.y - box.y)).toBeLessThan(1)
    expect(Math.abs(boxAfter.width - box.width)).toBeLessThan(1)
    expect(Math.abs(boxAfter.height - box.height)).toBeLessThan(1)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/norms/04-axis-click.png', fullPage: true })
    await card.clickAxis() // повторный клик по той же оси — закрывает
    await expect(card.catDetail).toBeHidden()

    // детализация категории: второй радар по пунктам с теми же сериями и нормами
    await card.catChips.first().click()
    await expect(card.catDetail).toBeVisible()
    await expect(card.catDetail.locator('canvas').first()).toBeVisible()
    // холсты на одном уровне: верх основного и детального совпадает
    const mainBox = (await card.radarCanvas.boundingBox())!
    const detailBox = (await card.catDetail.locator('canvas').first().boundingBox())!
    expect(Math.abs(mainBox.y - detailBox.y)).toBeLessThan(1)
    expect(Math.abs(mainBox.height - detailBox.height)).toBeLessThan(1)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/norms/04-category-detail.png', fullPage: true })

    // следующая степень: переключатель шлёт radar с norm_grade грейда N+1
    await expect(card.normGradeToggle).toBeVisible()
    const [normReq] = await Promise.all([
      page.waitForRequest((r) => r.url().includes('/radar') && r.url().includes('norm_grade=')),
      page.waitForResponse((r) => r.url().includes('/radar') && r.url().includes('norm_grade=')
        && r.status() === 200),
      card.normGradeToggle.getByRole('button').nth(1).click(),
    ])
    expect(normReq.url()).toMatch(/norm_grade=[^&]+/)
    await expect(page.locator('.radar-toolbar').first())
      .toContainText('норма «', { useInnerText: false })
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/norms/05-next-grade.png', fullPage: true })
  })
})
