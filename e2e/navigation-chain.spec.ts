import { expect, test } from '@playwright/test'
import { adminAuth, importStaffBook, login, USERS } from './helpers'

/**
 * «Возврат — по цепочке входа» (openspec: ui-rules-guard; заказчик 20.12: «откуда ушёл,
 * туда и пришёл»): возврат из карточки к списку идёт назад по истории, а не новой
 * записью — цепочка не зарастает; «Назад» из админки возвращает туда, откуда пришли
 * (из раздела вне админки и из другого раздела админки).
 *
 * Списки приходят после адреса — строку ждём, а не считаем: подсчёт сразу после goto
 * читал пустую таблицу, и четыре сцены молча уходили в skip (проверки не было вовсе).
 */
const PACKAGES = '/#/admin/incoming'
const OPEN_PACKAGE = '[data-testid^="incoming-open-"]'

type RegistryPage = { items: { id: number; url: string | null }[] }

test.describe('возврат по цепочке входа', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, USERS.admin)
    await page.goto('/#/dashboard')
    await page.waitForLoadState('networkidle').catch(() => {})
  })

  test('из списка в карточку и обратно: возврат — назад по истории, браузерный «назад» уходит из списка, а не в карточку', async ({ page }) => {
    await page.goto(PACKAGES)
    const link = page.locator(OPEN_PACKAGE).first()
    await link.waitFor()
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
    await page.goto(PACKAGES)
    const link = page.locator(OPEN_PACKAGE).first()
    await link.waitFor()
    // название пакета — кнопка перехода (строка не кнопка): адрес карточки — из её testid
    const id = (await link.getAttribute('data-testid'))!.slice('incoming-open-'.length)
    // прямая ссылка: приложение открыто заново сразу на карточке (как из письма или
    // чужой ссылки) — под ней в истории нет списка
    await page.goto('about:blank')
    await page.goto(`${PACKAGES}/${id}`)
    await page.getByTestId('incoming-card').waitFor()
    await page.getByTestId('incoming-back').click()
    await expect(page).toHaveURL(/\/admin\/incoming$/)
  })

  test('из журнала уведомлений — в карточку пакета и обратно: «Назад» админки ведёт к журналу, кнопка карточки — к списку пакетов',
    async ({ page, request }) => {
      // сцена заказчика: «из-за уведомления попал во входящие изменения… не смог попасть
      // назад к уведомлениям, откуда перешёл». Уведомление со ссылкой на карточку пакета —
      // своё: тестовая ветка приходит и уходит книгами (за собой — мир сида), уход ветки —
      // кадровое событие пакета
      const auth = await adminAuth(request)
      await importStaffBook(request, auth, 'staff-hr-world.xlsx')
      const gone = await importStaffBook(request, auth, 'staff-org-seed.xlsx', true)
      expect(gone.hr_events?.events.length).toBeGreaterThan(0)
      const cardPath = `/admin/incoming/${gone.batch_id}`
      const registry = await request.get('/api/v1/admin/notifications',
        { headers: auth, params: { event: 'hr_events_processed' } })
      expect(registry.status(), 'реестр уведомлений').toBe(200)
      const target = ((await registry.json()) as RegistryPage).items.find((n) => n.url === cardPath)!
      expect(target, 'уведомление о пакете в реестре').toBeTruthy()

      await page.goto('/#/admin/notifications')
      const open = page.getByTestId(`notification-open-${target.id}`)
      await open.waitFor()
      const here = page.url()
      await open.click()
      await expect(page).toHaveURL(new RegExp(`${cardPath}$`))
      // две кнопки возврата — два места, каждая называет своё (ui-rules-guard)
      const adminBack = page.getByTestId('admin-back')
      await expect(adminBack).toContainText('К журналу уведомлений')
      await expect(page.getByTestId('incoming-back')).toContainText('К пакетам импорта')
      await adminBack.click()
      await expect(page).toHaveURL(here)
      await expect(page.getByTestId('notifications')).toBeVisible()

      // кнопка карточки — к родительскому списку, не к журналу
      await page.goForward()
      await page.getByTestId('incoming-card').waitFor()
      await page.getByTestId('incoming-back').click()
      await expect(page).toHaveURL(/\/admin\/incoming$/)
      await expect(page.locator(OPEN_PACKAGE).first()).toBeVisible()
    })

  test('вкладка карточки — заменой записи истории: браузерный «назад» уходит из карточки, а не перебирает вкладки', async ({ page }) => {
    await page.goto(PACKAGES)
    const link = page.locator(OPEN_PACKAGE).first()
    await link.waitFor()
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
