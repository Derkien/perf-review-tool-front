import { expect, test } from '@playwright/test'
import { adminAuth, createDraft, importStaffBook, login, USERS } from './helpers'
import { LayoutPage } from './pages/LayoutPage'

/**
 * Единая навигация (openspec: ui-rules-guard; заказчик 20.12): тропа — хлебные крошки
 * («Perf Review › раздел › страница», последняя — не ссылка), клик по родительской
 * крошке — прежний возврат к списку (из списка — назад по истории, по прямой ссылке —
 * переход к списку). Каждая крошка-ссылка — пункт единого меню (Н6, change
 * ui-rules-guard): «подвисших» страниц нет — старый адрес реестра пакетов
 * (/admin/incoming…) — редирект в единый раздел «Импорт данных» (/imports), карточка
 * пакета — по адресу с типом; отдельной админ-зоны с «Назад» больше нет, возврат —
 * крошкой-родителя.
 *
 * Списки приходят после адреса — строку ждём, а не считаем: подсчёт сразу после goto
 * читал пустую таблицу, и сцены молча уходили в skip (проверки не было вовсе).
 */
const REGISTRY = '/#/imports'
const OPEN_PACKAGE = '[data-testid^="import-open-"]'
const CARD_URL = /\/imports\/[a-z-]+\/\d+$/

type RegistryPage = { items: { id: number; url: string | null }[] }

test.describe('возврат по цепочке входа', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, USERS.admin)
    await page.goto('/#/dashboard')
    await page.waitForLoadState('networkidle').catch(() => {})
  })

  test('из реестра в карточку и обратно: возврат — крошкой раздела «Импорт данных», браузерный «назад» из реестра не возвращает в карточку', async ({ page }) => {
    const layout = new LayoutPage(page)
    await page.goto(REGISTRY)
    const link = page.locator(OPEN_PACKAGE).first()
    await link.waitFor()
    await link.click()
    // push асинхронен: ждём адрес, не читаем сразу после клика
    await expect(page).toHaveURL(CARD_URL)
    // раздел в крошке — пункт меню «Импорт данных» (Н6): клик возвращает к реестру,
    // пришли из него — назад по истории (та же запись таблицы)
    await expect(layout.crumb(1)).toHaveText('Импорт данных')
    await layout.goBackToParent()
    await expect(page).toHaveURL(/\/imports$/)
    // записи «список → карточка → список» не стало: браузерный «назад» из реестра ведёт
    // туда, где были до него, — не в карточку
    await page.goBack()
    await expect(page).not.toHaveURL(CARD_URL)
    await expect(page).toHaveURL(/\/dashboard$/)
  })

  test('по прямой ссылке (истории под карточкой нет): родительская крошка открывает реестр', async ({ page }) => {
    const layout = new LayoutPage(page)
    await page.goto(REGISTRY)
    const link = page.locator(OPEN_PACKAGE).first()
    await link.waitFor()
    // адрес карточки пакета — из testid действия строки (тип пакета — реальный)
    const id = (await link.getAttribute('data-testid'))!.slice('import-open-'.length)
    await link.click()
    await expect(page).toHaveURL(new RegExp(`/imports/[a-z-]+/${id}$`))
    // прямая ссылка: приложение открыто заново сразу на карточке (как из письма или
    // чужой ссылки) — под ней в истории нет реестра
    const cardHash = page.url().split('#')[1]!
    await page.goto('about:blank')
    await page.goto(`/#${cardHash}`)
    await page.getByTestId('import-draft-title').waitFor()
    await layout.goBackToParent()
    await expect(page).toHaveURL(/\/imports$/)
  })

  test('из журнала уведомлений — в карточку пакета: браузерный «назад» возвращает к журналу; старый адрес карточки — редирект в «Импорт данных»',
    async ({ page, request }) => {
      const layout = new LayoutPage(page)
      // сцена заказчика: «из-за уведомления попал во входящие изменения… не смог попасть
      // назад к уведомлениям, откуда перешёл». Уведомление со ссылкой на карточку пакета —
      // своё: тестовая ветка приходит и уходит книгами (за собой — мир сида), уход ветки —
      // кадровое событие пакета
      const auth = await adminAuth(request)
      await importStaffBook(request, auth, 'staff-hr-world.xlsx')
      const gone = await importStaffBook(request, auth, 'staff-org-seed.xlsx', true)
      expect(gone.hr_events?.events.length).toBeGreaterThan(0)
      // ссылка в уведомлении — адрес карточки пакета в едином разделе
      // (app/hr_events/service.py: url = /imports/<тип>/<id>); старый адрес
      // /admin/incoming/<id> — редирект, покрыт тестом «старые адреса» ниже
      const cardPath = `/imports/staff/${gone.batch_id}`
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
      await expect(page).toHaveURL(new RegExp(`/imports/staff/${gone.batch_id}$`))
      // тропа карточки — иерархия раздела, не история (NN/g): раздел — пункт меню
      // «Импорт данных» (ссылка), название пакета — последняя крошка без ссылки
      await expect(layout.crumb(0)).toHaveText('Perf Review')
      await expect(layout.crumb(1)).toHaveText('Импорт данных')
      await expect(layout.crumb(2)).toHaveText(`Пакет #${gone.batch_id}`)
      expect(await layout.crumb(2).getAttribute('href'), 'последняя крошка — не ссылка').toBeNull()
      // назад браузером — к журналу, откуда пришли
      await page.goBack()
      await expect(page).toHaveURL(here)
      await expect(page.getByTestId('notifications')).toBeVisible()
    })

  test('старые адреса реестра пакетов — редиректы: список в «Импорт данных», карточка — по адресу с типом пакета',
    async ({ page, request }) => {
      const auth = await adminAuth(request)
      const draftId = await createDraft(request, auth, 'staff', 'staff-org-seed.xlsx')
      // список: /admin/incoming — реестр единого раздела
      await page.goto('/#/admin/incoming')
      await expect(page).toHaveURL(/\/imports$/)
      await page.locator(OPEN_PACKAGE).first().waitFor()
      // карточка черновика: тип резолвится одним запросом — открывается мастер
      await page.goto(`/#/admin/incoming/${draftId}`)
      await expect(page).toHaveURL(new RegExp(`/imports/staff/${draftId}$`))
      await expect(page.getByTestId(`import-panel-${draftId}`)).toBeVisible()
    })

  test('черновик из единого реестра — сразу в мастер; закрытие крошкой-родителем ведёт к реестру, а не снова на страницу пакета',
    async ({ page, request }) => {
      // петля (20.12, вечер): страница мастера считалась страницей перечня — «К импорту
      // данных» возвращала в закрытый мастер
      const auth = await adminAuth(request)
      const draftId = await createDraft(request, auth, 'staff', 'staff-org-seed.xlsx')
      await page.goto(REGISTRY)
      await page.getByTestId(`import-open-${draftId}`).waitFor()
      await page.getByTestId(`import-open-${draftId}`).click()
      await expect(page).toHaveURL(new RegExp(`/imports/staff/${draftId}$`))
      await expect(page.getByTestId(`import-panel-${draftId}`)).toBeVisible()
      // закрыть — крошкой-родителем «Импорт данных» (кнопки закрытия и стрелок нет)
      const layout = new LayoutPage(page)
      await layout.goBackToParent()
      await expect(page).toHaveURL(/\/imports$/)
      await expect(page.getByTestId('imports-table')).toBeVisible()
      // записи закрытой страницы под реестром нет: браузерный «назад» уходит из реестра
      await page.goBack()
      await expect(page).not.toHaveURL(new RegExp(`/imports/staff/${draftId}`))
    })
})
