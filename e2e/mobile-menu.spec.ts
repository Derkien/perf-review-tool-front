import { expect, test } from '@playwright/test'
import { activeSoftMatrix, adminAuth, login, USERS } from './helpers'
import { LayoutPage } from './pages/LayoutPage'

/**
 * Меню на узком экране (openspec: adaptive-layout): колонка скрыта, «Меню» выдвигает
 * панель, выбор пункта ведёт в раздел и закрывает панель — в общем меню и в админке.
 * Диалог реестра ответственных версии целиком помещается в окно телефона.
 */
test.use({ viewport: { width: 390, height: 844 } })

test.describe('меню на телефоне', () => {
  test('общее меню: панель ведёт по разделам и закрывается', async ({ page }) => {
    await login(page, USERS.admin)
    const layout = new LayoutPage(page)
    await layout.goto('/dashboard')
    await page.waitForLoadState('networkidle')

    // меню закрыто, кнопка «Меню» есть
    await expect(layout.menuToggle).toBeVisible()
    expect(await layout.menuVisible()).toBe(false)

    // «Меню» → панель открыта поверх контента
    await layout.openMenu()
    expect(await layout.menuVisible()).toBe(true)
    await expect(layout.overlay).toBeVisible()

    // пункт ведёт в раздел, панель закрыта (единое меню сгруппировано: группа
    // «Организация» свёрнута — раскрываем кликом по её заголовку; exact — иначе
    // матчится и «Организационная структура» зоны «Администрирование»)
    await page.getByRole('button', { name: 'Организация', exact: true }).click()
    await page.getByRole('link', { name: 'Сотрудники' }).click()
    await expect(page).toHaveURL(/#\/staff/)
    expect(await layout.menuVisible()).toBe(false)
  })

  test('меню админки: пункт группы ведёт в раздел, панель закрыта', async ({ page }) => {
    await login(page, USERS.admin)
    const layout = new LayoutPage(page)
    // первый пункт первой группы — виден без прокрутки колонки на 844
    await layout.goto('/admin/users')
    await page.waitForLoadState('networkidle')
    await layout.openMenu()
    expect(await layout.menuVisible()).toBe(true)
    await page.getByRole('treeitem', { name: 'Пользователи и роли', exact: true }).click()
    await expect(page).toHaveURL(/#\/admin\/users/)
    expect(await layout.menuVisible()).toBe(false)

    // затемнение закрывает панель
    await layout.openMenu()
    await layout.closeMenu()
    expect(await layout.menuVisible()).toBe(false)
  })

  test('диалог реестра ответственных помещается в окно', async ({ page, request }) => {
    await login(page, USERS.admin)
    const auth = await adminAuth(request)
    const matrixId = await activeSoftMatrix(request, auth)
    await page.goto(`/#/admin/schemas/${matrixId}`)
    await page.waitForLoadState('networkidle')

    // строка активной версии → «Ответственные» (иконка с подсказкой)
    const versionRow = page.getByTestId('matrix-versions').getByRole('row')
      .filter({ has: page.getByTestId('schema-status') }).first()
    await versionRow.getByTestId('version-assessors').click()
    const dialog = page.getByTestId('assessors-dialog')
    await dialog.waitFor()

    // bbox диалога целиком внутри вьюпорта 390x844
    const box = await page.locator('.p-dialog').first().boundingBox()
    expect(box, 'диалог есть').not.toBeNull()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.y).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(390)
    expect(box!.y + box!.height).toBeLessThanOrEqual(844)
    await page.screenshot({ path: 'e2e/screenshots/mobile/07-dialog.png' })
  })
})
