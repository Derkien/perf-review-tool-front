import { expect, test } from '@playwright/test'
import { login, USERS } from './helpers'

/**
 * «Возврат — по цепочке входа» (openspec: ui-rules-guard; заказчик 20.12: «откуда ушёл,
 * туда и пришёл»): возврат из карточки к списку идёт назад по истории, а не новой
 * записью — цепочка не зарастает; «Назад» из админки возвращает туда, откуда пришли.
 */

test.describe('возврат по цепочке входа', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, USERS.admin)
    await page.goto('/#/dashboard')
    await page.waitForLoadState('networkidle').catch(() => {})
  })

  test('из списка в карточку и обратно: возврат — назад по истории, браузерный «назад» уходит из списка, а не в карточку', async ({ page }) => {
    await page.goto('/#/admin/incoming')
    const link = page.locator('[data-testid^="incoming-open-"]').first()
    test.skip((await link.count()) === 0, 'пакетов импорта нет — карточка не на чем открыть')
    await link.click()
    const cardUrl = page.url()
    expect(cardUrl).toMatch(/\/admin\/incoming\/\d+$/)
    await page.getByTestId('incoming-back').click()
    await expect(page).toHaveURL(/\/admin\/incoming$/)
    // записи «список → карточка → список» не стало: браузерный «назад» из списка ведёт
    // туда, где были до списка, — не в карточку
    await page.goBack()
    await expect(page).not.toHaveURL(/\/admin\/incoming/)
    await expect(page).toHaveURL(/\/dashboard$/)
  })

  test('по прямой ссылке (истории под карточкой нет): возврат открывает список', async ({ page }) => {
    await page.goto('/#/admin/incoming')
    const link = page.locator('[data-testid^="incoming-open-"]').first()
    test.skip((await link.count()) === 0, 'пакетов импорта нет')
    const href = (await link.getAttribute('href'))!
    // прямая ссылка: приложение открыто заново сразу на карточке (как из письма или
    // чужой ссылки) — под ней в истории нет списка
    await page.goto('about:blank')
    await page.goto(`/${href}`)
    await page.getByTestId('incoming-back').click()
    await expect(page).toHaveURL(/\/admin\/incoming$/)
  })

  test('из уведомления — обратно к уведомлению: «Назад» админки возвращает по истории', async ({ page }) => {
    // сцена заказчика: «из-за уведомления попал во входящие изменения… не смог попасть
    // назад к уведомлениям, откуда перешёл»
    await page.goto('/#/admin/notifications')
    const open = page.locator('[data-testid^="notification-open-"]').first()
    test.skip((await open.count()) === 0, 'уведомлений со ссылкой нет')
    const here = page.url()
    await open.click()
    await expect(page).not.toHaveURL(here)
    await page.getByTestId('admin-back').click()
    await expect(page).toHaveURL(here)
    await expect(page.getByTestId('notifications')).toBeVisible()
  })

  test('вкладка карточки — заменой записи истории: браузерный «назад» уходит из карточки, а не перебирает вкладки', async ({ page }) => {
    await page.goto('/#/admin/incoming')
    const link = page.locator('[data-testid^="incoming-open-"]').first()
    test.skip((await link.count()) === 0, 'пакетов импорта нет')
    await link.click()
    const card = page.getByTestId('incoming-card')
    for (const title of ['Журнал переходов', 'Аудит']) {
      await card.getByRole('tab').filter({ hasText: new RegExp(`^${title}`) }).click()
      await expect(page).toHaveURL(/tab=/)
    }
    await page.reload()
    await expect(page).toHaveURL(/tab=audit/) // вкладка переживает рефреш
    await page.goBack()
    await expect(page).not.toHaveURL(/\/admin\/incoming\/\d+/)
  })

  test('«Назад» из админки, куда пришли по меню, — последний маршрут вне админки', async ({ page }) => {
    await page.goto('/#/staff')
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.getByRole('link', { name: 'Админ' }).click()
    // раздел по умолчанию в адрес не дописывается — /admin без хвоста
    await expect(page).toHaveURL(/\/admin(\/|$)/)
    await page.getByTestId('admin-back').click()
    await expect(page).toHaveURL(/\/staff$/)
  })
})
