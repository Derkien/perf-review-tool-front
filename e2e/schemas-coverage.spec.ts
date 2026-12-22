import { test, expect } from '@playwright/test'
import { login, USERS } from './helpers'
import { CoveragePage } from './pages/CoveragePage'

/**
 * Панель «Покрытие схем» (change competency-schemas-coverage) через nginx
 * e2e-стенда: прямой URL + рефреш; единый фреймворк таблиц (пагинатор, фильтры
 * со сбросом, масс-действия плавающей панелью MassActionBar); масс-выгрузка
 * файла разметки по РАЗНОТИПНОЙ выборке (hard + soft — регресс жалобы 17.11);
 * исключение/возврат пары. Roundtrip дозаполненного скелета — в pytest.
 */
test.describe.serial('Покрытие схем', () => {
  test('панель: URL/рефреш → фильтры/пагинация → разнотипная выгрузка → исключение → возврат', async ({ page }) => {
    await login(page, USERS.admin)
    const coverage = new CoveragePage(page)
    await coverage.open()
    await page.reload() // URL-роут сохраняет раздел
    await expect(coverage.table).toBeVisible()

    // единый фреймворк AppTable: демо-мир ≤20 строк — пагинатор СКРЫТ (правило >20)
    await expect(page.locator('[data-testid="coverage-table"] .p-paginator')).toHaveCount(0)
    await expect(page.getByTestId('coverage-status-hard-backend')).toHaveText('активна')
    await coverage.selectStatus('нет схемы')
    expect(await coverage.table.locator('tbody tr').count()).toBeGreaterThan(0)
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/coverage/02-filter-missing.png', fullPage: true })
    await expect(coverage.resetFilters).toBeVisible()
    await coverage.resetFilters.click()
    await expect(page.getByTestId('coverage-status-hard-backend')).toBeVisible() // сброс вернул все

    // РАЗНОТИПНАЯ выборка (hard + soft) своим чекбокс-слоем → масс-выгрузка.
    // Регресс инцидента 17.11: выбор обязан переживать смену фильтра, а POST-
    // выгрузка длинных выборок — 200 (раньше GET ловил 414 на длинном URI).
    const hardRow = coverage.row(/^hard/)
    const softRow = coverage.row(/^soft/)
    await coverage.check(hardRow)
    await coverage.check(softRow)
    await expect(coverage.massBar).toContainText('выбрано: 2')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/coverage/01b-mass-bar.png', fullPage: true })

    // живучесть: поиск по несуществующему тексту прячет обе строки — выбор живёт
    await coverage.search.fill('СОВСЕМ НЕ СУЩЕСТВУЕТ')
    await expect(coverage.massBar).toContainText('выбрано: 2')
    await expect(coverage.massBar).toContainText('в т.ч. скрыто фильтром: 2')
    await coverage.resetFilters.click()
    await expect(coverage.massBar).toContainText('выбрано: 2')

    const { status, filename } = await coverage.exportSelected()
    expect(status).toBe(200) // контракт выгрузки
    expect(filename).toBe('schemas-coverage.xlsx')

    // исключение выбранной пары — окно причины (Ф6): пресет обязателен,
    // confirm неактивен без выбора → статус excluded → возврат
    await coverage.excludeSelected()
    await expect(page.getByRole('dialog')).toContainText('Исключить из квалификации')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/coverage/03-exclude-confirm.png' })
    const excluding = page.waitForRequest((r) => r.method() === 'POST'
      && r.url().includes('/schemas/coverage/exclude'))
    await coverage.pickExcludeReason('Пара не подтверждена матрицей')
    await page.getByRole('dialog').getByRole('button', { name: 'Исключить' }).click()
    expect(((await excluding).postDataJSON() as { reason: string }).reason,
      'запрос исключения несёт выбранный пресет (Ф6)').toBe('Пара не подтверждена матрицей')
    await expect(page.getByText('Исключено из квалификации')).toBeVisible()

    await coverage.selectStatus('исключена')
    const excludedRow = coverage.table.locator('tbody tr').first()
    await expect(excludedRow).toContainText('исключена')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/coverage/04-excluded.png', fullPage: true })
    await coverage.check(excludedRow)
    await coverage.includeSelected()
    await page.getByRole('dialog').getByRole('button', { name: 'Вернуть' }).click()
    await expect(page.getByText('Возвращено в квалификацию')).toBeVisible()
  })
})
